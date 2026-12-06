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

  const configDoc = await col.findOne({ _key: 'config' });
  console.log('=== customHTML ===');
  console.log(configDoc && configDoc.customHTML);
  console.log('\n=== customJS ===');
  console.log(configDoc && configDoc.customJS);
  console.log('\n=== customCSS ===');
  console.log((configDoc && configDoc.customCSS || '').slice(0, 1500));
  console.log('\n=== gaId / analytics keys ===');
  for (const k of Object.keys(configDoc || {})) {
    if (/ga|google|ads|font|custom|analytics|head/i.test(k)) {
      console.log(`  ${k}:`, String(configDoc[k]).slice(0, 200));
    }
  }

  const adsDoc = await col.findOne({ _key: 'settings:adsense' });
  console.log('\n=== settings:adsense ===', adsDoc);

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
