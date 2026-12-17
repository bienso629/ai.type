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

  const topic = await col.findOne({ _key: 'topic:316' });
  if (!topic || !topic.mainPid) {
    throw new Error('Topic 316 or mainPid not found');
  }
  const mainPid = topic.mainPid;
  const newContent = fs.readFileSync('/tmp/article_316_v2.md', 'utf8');

  await col.updateOne(
    { _key: `post:${mainPid}` },
    {
      $set: {
        content: newContent,
        edited: Date.now(),
        editor: 1,
      },
    }
  );

  // Also clear any Redis post cache keys if present, and restart tab6-nodebb cleanly
  console.log(JSON.stringify({ updated: true, tid: 316, mainPid, newLength: newContent.length }));
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
