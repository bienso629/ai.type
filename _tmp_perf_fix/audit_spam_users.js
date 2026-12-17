const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');

(async () => {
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

  const users = await col.find({ _key: /^user:\d+$/ }).toArray();
  const noEmail = users.filter(u => !u.email || !String(u.email).trim());

  const safeKeep = [];
  const purgeCandidates = [];
  for (const u of noEmail) {
    const uid = String(u.uid);
    const hasActivity = (u.postcount || 0) > 0 || (u.topiccount || 0) > 0 || (u.reputation || 0) > 0 || !!u.uploadedpicture || !!u.gplusid || !!u.googleid || adminUids.has(uid) || modUids.has(uid);
    if (hasActivity) {
      safeKeep.push({ uid: u.uid, username: u.username, postcount: u.postcount || 0, topiccount: u.topiccount || 0, rep: u.reputation || 0, pic: !!u.uploadedpicture, google: !!(u.gplusid || u.googleid), admin: adminUids.has(uid) });
    } else {
      purgeCandidates.push({ uid: u.uid, username: u.username, joindate: u.joindate ? new Date(u.joindate).toISOString() : null });
    }
  }

  // Check confirm:* tokens
  const now = Date.now();
  const confirms = await col.find({ _key: /^confirm:/ }).toArray();
  const expiredConfirms = confirms.filter(c => !c.expires || c.expires < now);
  const activeConfirms = confirms.filter(c => c.expires && c.expires >= now);

  // Top domains in confirm:*
  const domCounts = {};
  for (const c of confirms) {
    const dom = String(c.email || '').split('@')[1] || 'unknown';
    domCounts[dom] = (domCounts[dom] || 0) + 1;
  }
  const topDomains = Object.entries(domCounts).sort((a, b) => b[1] - a[1]).slice(0, 20);

  // Check installed plugins
  const activePlugins = await col.find({ _key: 'plugins:active' }).toArray();

  console.log(JSON.stringify({
    totalUsers: users.length,
    noEmailTotal: noEmail.length,
    safeKeepCount: safeKeep.length,
    safeKeep,
    purgeCandidateCount: purgeCandidates.length,
    oldestPurge: purgeCandidates.sort((a, b) => String(a.joindate).localeCompare(String(b.joindate))).slice(0, 5),
    newestPurge: purgeCandidates.slice(-10),
    confirmsTotal: confirms.length,
    expiredConfirms: expiredConfirms.length,
    activeConfirms: activeConfirms.map(c => ({ uid: c.uid, email: c.email, expires: new Date(c.expires).toISOString() })),
    topDomains,
    activePlugins: activePlugins.map(p => p.value)
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
