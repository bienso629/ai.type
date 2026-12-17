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

  const u363 = await col.findOne({ _key: 'user:363' });
  const u362 = await col.findOne({ _key: 'user:362' });
  const u318 = await col.findOne({ _key: 'user:318' });
  const confirms = await col.find({ _key: /^confirm:/ }).limit(10).toArray();
  const uidConfirms = await col.find({ _key: /^uid:36[0-3]:/ }).toArray();
  const pendingEmail = await col.find({ _key: 'email:uid' }).limit(1).toArray();

  // Check if user:363 has pending confirm code
  const u363Confirm = await col.find({ _key: /^confirm:/, uid: { $in: [363, '363', 362, '362', 361, '361'] } }).toArray();
  const totalConfirms = await col.countDocuments({ _key: /^confirm:/ });

  // Also check if register.tpl in custom-themes/nodebb-theme-weibo exists!
  const regTpls = [
    '/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/templates/register.tpl',
    '/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/templates/registerComplete.tpl'
  ].filter(p => fs.existsSync(p));

  console.log(JSON.stringify({
    u363,
    u362,
    u318: u318 ? { uid: u318.uid, username: u318.username, email: u318.email, confirmed: u318['email:confirmed'], joindate: u318.joindate } : null,
    u363Confirm,
    totalConfirms,
    sampleConfirms: confirms.slice(0, 5),
    uidConfirms,
    regTpls
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
