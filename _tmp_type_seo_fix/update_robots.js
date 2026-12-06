const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');
const path = require('path');

const NEW_ROBOTS = [
  'User-agent: *',
  'Disallow: /admin/',
  'Disallow: /reset',
  'Disallow: /compose',
  'Disallow: /api/',
  'Disallow: /user/',
  'Disallow: /users',
  'Disallow: /groups',
  'Disallow: /tags',
  'Disallow: /search',
  'Disallow: /login',
  'Disallow: /register',
  'Disallow: /unread',
  'Disallow: /flags',
  'Disallow: /notifications',
  'Disallow: /world',
  'Sitemap: https://type.vn/sitemap.xml',
].join('\n');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const doc = await col.findOne({ _key: 'config' });
  const backupDir = '/home/yenai/projects/type/backups';
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'robots_backup_20261206.json');
  fs.writeFileSync(backupPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    previousRobotsTxt: doc ? doc['robots:txt'] : undefined,
  }, null, 2));
  console.log('Backed up previous robots:txt to', backupPath);

  await col.updateOne({ _key: 'config' }, { $set: { 'robots:txt': NEW_ROBOTS } });
  const verify = await col.findOne({ _key: 'config' });
  console.log('Updated robots:txt successfully. Length:', verify['robots:txt'].length);
  console.log(verify['robots:txt']);

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
