const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');
const fs = require('fs');
const path = require('path');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const ts = Date.now();
  const imgFileName = `${ts}-ai-type-free-tier-thumb.jpg`;
  const dstImgPath = path.join('/home/yenai/projects/type/public/uploads/files', imgFileName);
  const dstWebpPath = path.join('/home/yenai/projects/type/public/uploads/feed-webp', `${imgFileName}.webp`);

  fs.copyFileSync('/tmp/free_thumb.jpg', dstImgPath);
  const webpInfo = await sharp(dstImgPath)
    .resize(720, 405, { fit: 'cover' })
    .webp({ quality: 84 })
    .toFile(dstWebpPath);

  const imgPublicUrl = `/assets/uploads/files/${imgFileName}`;
  const topic = await col.findOne({ _key: 'topic:317' });
  if (!topic || !topic.mainPid) throw new Error('Topic 317 not found');

  const post = await col.findOne({ _key: `post:${topic.mainPid}` });
  const rawBody = String((post && post.content) || '').replace(/^!\[[^\]]*\]\([^)]+\)\s*\n+/, '');
  const updatedContent = `![Tài khoản miễn phí trên AI Type làm được những gì?](${imgPublicUrl})\n\n${rawBody}`;

  await col.updateOne(
    { _key: `post:${topic.mainPid}` },
    { $set: { content: updatedContent, edited: Date.now(), editor: 1 } }
  );

  console.log(JSON.stringify({
    updated: true,
    tid: 317,
    mainPid: topic.mainPid,
    imageUrl: `https://type.vn${imgPublicUrl}`,
    webpFile: `${imgFileName}.webp`,
    webpBytes: webpInfo.size,
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
