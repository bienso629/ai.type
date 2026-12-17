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
  const imgFileName = `${ts}-ai-type-pr-viet-nhanh-video-nhanh-4x3.jpg`;
  const dstImgPath = path.join('/home/yenai/projects/type/public/uploads/files', imgFileName);
  const dstWebpPath = path.join('/home/yenai/projects/type/public/uploads/feed-webp', `${imgFileName}.webp`);

  fs.copyFileSync('/tmp/pr_4x3.jpg', dstImgPath);
  const webpInfo = await sharp(dstImgPath)
    .resize(720, 540, { fit: 'cover' })
    .webp({ quality: 84 })
    .toFile(dstWebpPath);

  // Xóa ảnh cũ có chữ công nghệ (SQLite / Edge TTS / OmniVoice)
  for (const oldPath of [
    '/home/yenai/projects/type/public/uploads/files/1796790581484-ai-type-viet-nhanh-video-nhanh-4x3.jpg',
    '/home/yenai/projects/type/public/uploads/feed-webp/1796790581484-ai-type-viet-nhanh-video-nhanh-4x3.jpg.webp',
  ]) {
    try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch {}
  }

  const imgPublicUrl = `/assets/uploads/files/${imgFileName}`;
  const newContent = fs.readFileSync('/tmp/article_316_pr.md', 'utf8').replace('IMAGE_URL_PLACEHOLDER', imgPublicUrl);
  const newTitle = 'AI Type: Viết Nhanh Bài Chuẩn SEO, Làm Video Nhanh Từ Ý Tưởng Ngay Trên Một Phần Mềm Duy Nhất';

  const topic = await col.findOne({ _key: 'topic:316' });
  if (!topic || !topic.mainPid) throw new Error('Topic 316 not found');

  await col.updateOne(
    { _key: 'topic:316' },
    { $set: { title: newTitle, titleRaw: newTitle } }
  );
  await col.updateOne(
    { _key: `post:${topic.mainPid}` },
    { $set: { content: newContent, edited: Date.now(), editor: 1 } }
  );

  console.log(JSON.stringify({
    updated: true,
    tid: 316,
    mainPid: topic.mainPid,
    title: newTitle,
    imageUrl: `https://type.vn${imgPublicUrl}`,
    webpBytes: webpInfo.size,
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
