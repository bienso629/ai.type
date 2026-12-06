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

  const catNeg1 = await col.findOne({ _key: 'category:-1' });
  console.log('=== category:-1 ===', catNeg1);

  const cats = await col.find({ _key: 'categories:cid' }).toArray();
  console.log('=== categories:cid members ===', cats.map(c => c.value));

  const cfgDoc = await col.findOne({ _key: 'config' });
  console.log('=== current robots:txt ===', JSON.stringify(cfgDoc && cfgDoc['robots:txt']));
  console.log('=== activitypubEnabled ===', cfgDoc && cfgDoc.activitypubEnabled);

  const allTopics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const activeTopics = allTopics.filter(t => Number(t.deleted) !== 1);
  const mainPids = activeTopics.map(t => `post:${t.mainPid}`);
  const mainPosts = await col.find({ _key: { $in: mainPids } }).toArray();
  const postMap = {};
  for (const p of mainPosts) postMap[String(p.pid)] = p;

  const thinList = [];
  for (const t of activeTopics) {
    const p = postMap[String(t.mainPid)];
    const raw = (p && p.content) ? String(p.content) : '';
    const hasVid = /(youtube\.com|youtu\.be|facebook\.com\/(reel|watch|.*videos)|<video|<iframe|\.mp4)/i.test(raw);
    const hasImg = /(!\[.*?\]\(.*?\)|<img\s)/i.test(raw);
    const cleaned = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[#*_`>~|-]+/g, ' ')
      .trim();
    const words = cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;
    if (words <= 60) {
      thinList.push({ tid: Number(t.tid), words, postcount: Number(t.postcount) || 1, hasVid, hasImg, title: (t.title || '').slice(0, 65) });
    }
  }
  thinList.sort((a, b) => a.words - b.words);
  console.log(`\n=== ALL ${thinList.length} TOPICS WITH <= 60 WORDS ===`);
  for (const x of thinList) console.log(JSON.stringify(x));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
