const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();

  // 1. Inspect NodeBB (type.vn)
  const db = client.db(m.database);
  const col = db.collection('objects');
  const nbCfg = await col.findOne({ _key: 'config' });
  const cfgSummary = {};
  for (const k of ['requireEmailAddress', 'emailPrompt', 'emailConfirmInterval', 'registrationType', 'allowRegistration', 'registrationApprovalType', 'sendValidationEmail', 'requireEmailConfirmation', 'disableEmail', 'sso-google:autoconfirm']) {
    if (nbCfg && k in nbCfg) cfgSummary[k] = nbCfg[k];
  }
  const emailKeys = nbCfg ? Object.keys(nbCfg).filter(k => /email|regist|sso|auth|confirm/i.test(k)).reduce((a, k) => { a[k] = nbCfg[k]; return a; }, {}) : {};

  const users = await col.find({ _key: /^user:\d+$/ }).project({ _key: 1, uid: 1, username: 1, email: 1, 'email:confirmed': 1, joindate: 1, gplusid: 1, googleid: 1, sso: 1, postcount: 1 }).toArray();
  const totalUsers = users.length;
  const noEmail = users.filter(u => !u.email || !String(u.email).trim());
  const unconfirmed = users.filter(u => u.email && !u['email:confirmed']);
  const recentNoEmail = noEmail.sort((a, b) => (b.joindate || 0) - (a.joindate || 0)).slice(0, 15).map(u => ({
    uid: u.uid,
    username: u.username,
    joindate: u.joindate ? new Date(u.joindate).toISOString() : null,
    postcount: u.postcount || 0,
    hasGoogle: !!(u.gplusid || u.googleid)
  }));
  const recentWithEmail = users.filter(u => u.email && String(u.email).trim()).sort((a, b) => (b.joindate || 0) - (a.joindate || 0)).slice(0, 5).map(u => ({
    uid: u.uid,
    username: u.username,
    confirmed: !!u['email:confirmed'],
    joindate: u.joindate ? new Date(u.joindate).toISOString() : null,
    hasGoogle: !!(u.gplusid || u.googleid)
  }));

  // 2. Also list other MongoDB databases on Server 3 (read-only check if ai.type users live here too)
  const adminDb = client.db().admin();
  let dbs = [];
  try {
    const list = await adminDb.listDatabases();
    dbs = list.databases.map(d => d.name);
  } catch {}

  console.log(JSON.stringify({
    nodebbDb: m.database,
    emailAndRegConfig: emailKeys,
    totalUsers,
    withEmail: totalUsers - noEmail.length,
    withoutEmail: noEmail.length,
    withEmailUnconfirmed: unconfirmed.length,
    recentNoEmail,
    recentWithEmail,
    allMongoDbs: dbs
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
