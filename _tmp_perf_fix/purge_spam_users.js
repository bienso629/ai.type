'use strict';
const fs = require('fs');
const path = require('path');

process.chdir('/home/yenai/projects/type');
const nconf = require('/home/yenai/projects/type/node_modules/nconf');
nconf.argv().env({ separator: '__' });
nconf.file({ file: '/home/yenai/projects/type/config.json' });
nconf.defaults({
  base_dir: '/home/yenai/projects/type',
  views_dir: '/home/yenai/projects/type/build/public/templates',
  upload_path: 'public/uploads',
});

const db = require('/home/yenai/projects/type/src/database');
const user = require('/home/yenai/projects/type/src/user');
const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');

(async () => {
  await db.init();
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const admins = await col.find({ _key: 'group:administrators:members' }).toArray();
  const adminUids = new Set(admins.map(a => String(a.value)));
  const mods = await col.find({ _key: 'group:Global Moderators:members' }).toArray();
  const modUids = new Set(mods.map(a => String(a.value)));

  const allUsers = await col.find({ _key: /^user:\d+$/ }).toArray();
  const targets = [];
  const keptNoEmail = [];

  for (const u of allUsers) {
    const uid = parseInt(u.uid, 10);
    if (!Number.isInteger(uid) || uid <= 0 || !u.username || !String(u.username).trim()) {
      continue; // Tuyệt đối không đụng user:0 hoặc bản ghi hệ thống không có uid/username
    }
    if (u.email && String(u.email).trim()) {
      continue;
    }
    const uidStr = String(uid);
    const hasActivity =
      (parseInt(u.postcount, 10) || 0) > 0 ||
      (parseInt(u.topiccount, 10) || 0) > 0 ||
      (parseInt(u.reputation, 10) || 0) > 0 ||
      Boolean(u.uploadedpicture) ||
      Boolean(u.gplusid) ||
      Boolean(u.googleid) ||
      adminUids.has(uidStr) ||
      modUids.has(uidStr);

    if (hasActivity) {
      keptNoEmail.push({ uid, username: u.username, postcount: u.postcount || 0, topiccount: u.topiccount || 0 });
    } else {
      targets.push(u);
    }
  }

  const allConfirms = await col.find({ _key: /^confirm:/ }).toArray();
  const now = Date.now();
  const targetUidSet = new Set(targets.map(u => parseInt(u.uid, 10)));

  // Backup toàn bộ dữ liệu trước khi xóa
  const backupDir = '/home/yenai/projects/type/backups';
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'spam_users_backup_20261208.json');
  fs.writeFileSync(
    backupPath,
    JSON.stringify({
      savedAt: new Date().toISOString(),
      targetCount: targets.length,
      keptNoEmail,
      targets,
      confirmsCount: allConfirms.length,
      confirms: allConfirms,
    }, null, 2)
  );
  console.log('Saved backup to', backupPath, 'targets:', targets.length, 'confirms:', allConfirms.length);

  // Xóa chuẩn qua API chính thức của NodeBB (user.deleteAccount) để sạch toàn bộ sorted sets và bộ đếm
  let deletedOk = 0;
  let deletedFail = [];
  for (const u of targets) {
    const uid = parseInt(u.uid, 10);
    try {
      await user.deleteAccount(uid);
      deletedOk++;
    } catch (err) {
      deletedFail.push({ uid, username: u.username, error: err && err.message });
    }
  }

  // Dọn toàn bộ confirm:* đã hết hạn hoặc trỏ vào uid đã bị xóa / không tồn tại
  const remainingUserDocs = await col.find({ _key: /^user:\d+$/ }).project({ uid: 1, email: 1, username: 1 }).toArray();
  const existingUids = new Set(remainingUserDocs.map(u => parseInt(u.uid, 10)).filter(n => Number.isInteger(n) && n > 0));

  const confirmKeysToDelete = [];
  for (const c of allConfirms) {
    const cUid = parseInt(c.uid, 10);
    const isExpired = !c.expires || c.expires < now;
    const isOrphan = !existingUids.has(cUid) || targetUidSet.has(cUid);
    if (isExpired || isOrphan) {
      confirmKeysToDelete.push(c._key);
    }
  }

  let confirmsDeleted = 0;
  if (confirmKeysToDelete.length) {
    const delRes = await col.deleteMany({ _key: { $in: confirmKeysToDelete } });
    confirmsDeleted = delRes.deletedCount || 0;
  }

  // Đồng bộ lại global:userCount chính xác theo số lượng user thực trong users:joindate
  const realCount = await db.sortedSetCard('users:joindate');
  await db.setObjectField('global', 'userCount', realCount);

  const afterUsers = await col.find({ _key: /^user:\d+$/ }).project({ uid: 1, username: 1, email: 1 }).toArray();
  const realAfter = afterUsers.filter(u => Number.isInteger(parseInt(u.uid, 10)) && parseInt(u.uid, 10) > 0 && u.username);
  const afterWithEmail = realAfter.filter(u => u.email && String(u.email).trim()).length;
  const afterWithoutEmail = realAfter.length - afterWithEmail;
  const afterConfirms = await col.countDocuments({ _key: /^confirm:/ });

  console.log(JSON.stringify({
    deletedOk,
    deletedFailCount: deletedFail.length,
    deletedFail: deletedFail.slice(0, 5),
    keptNoEmail,
    confirmsDeleted,
    afterStats: {
      realUsersInDb: realAfter.length,
      usersJoindateCard: realCount,
      withEmail: afterWithEmail,
      withoutEmail: afterWithoutEmail,
      remainingConfirms: afterConfirms,
    },
  }, null, 2));

  await client.close();
  await db.close();
  process.exit(0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
