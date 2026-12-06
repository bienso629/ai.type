const fs = require('fs');
const path = require('path');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');
const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const videoOg = require('/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/video-og');

const HOME_CDN_FILES = [
  '1796345292694.png',
  '1796284433859.png',
  '1796276601134.png',
  '1796267339213.jpg',
  '1796089785252.png',
  '1795940493259.png',
  '1795940492439.png',
  '1795601088726.jpg',
];

(async () => {
  // 1. Optimize the 8 CDN images shown on Homepage / (fast effort: 4, maxWidth: 1080)
  const cdnDir = '/home/yenai/projects/apps/cdn/uploads';
  const cdnBak = '/home/yenai/projects/apps/cdn/uploads_backup_seo_20261206';
  fs.mkdirSync(cdnBak, { recursive: true });
  let cCnt = 0, cBefore = 0, cAfter = 0;
  for (const name of HOME_CDN_FILES) {
    const full = path.join(cdnDir, name);
    if (!fs.existsSync(full)) continue;
    const st = fs.statSync(full);
    if (st.size < 120 * 1024) continue;
    try {
      const bak = path.join(cdnBak, name);
      if (!fs.existsSync(bak)) fs.copyFileSync(full, bak);
      const ext = path.extname(name).toLowerCase();
      let p = sharp(full).rotate().resize({ width: 1080, withoutEnlargement: true });
      const outBuf = ext === '.png'
        ? await p.png({ quality: 80, compressionLevel: 8, palette: true, effort: 4 }).toBuffer()
        : await p.jpeg({ quality: 78, progressive: true, mozjpeg: true }).toBuffer();
      if (outBuf.length < st.size * 0.92) {
        fs.writeFileSync(full + '.tmp', outBuf);
        fs.renameSync(full + '.tmp', full);
        cCnt++; cBefore += st.size; cAfter += outBuf.length;
        console.log(`  CDN ${name}: ${(st.size/1024).toFixed(1)}KB -> ${(outBuf.length/1024).toFixed(1)}KB`);
      }
    } catch (e) {
      console.log(`  CDN skip ${name}:`, e.message);
    }
  }
  console.log(`1. Homepage CDN images optimized: ${cCnt} (${(cBefore/1024).toFixed(1)}KB -> ${(cAfter/1024).toFixed(1)}KB)`);

  // 2. Tighten video-thumbs > 45KB to q=76 (fast progressive mozjpeg)
  const vDir = '/home/yenai/projects/type/public/uploads/video-thumbs';
  let vtCnt = 0, vtB = 0, vtA = 0;
  if (fs.existsSync(vDir)) {
    for (const name of fs.readdirSync(vDir)) {
      if (!name.endsWith('.jpg')) continue;
      const full = path.join(vDir, name);
      const st = fs.statSync(full);
      if (st.size < 45 * 1024) continue;
      try {
        const outBuf = await sharp(full).jpeg({ quality: 76, progressive: true, mozjpeg: true }).toBuffer();
        if (outBuf.length < st.size * 0.92) {
          fs.writeFileSync(full + '.tmp', outBuf);
          fs.renameSync(full + '.tmp', full);
          vtCnt++; vtB += st.size; vtA += outBuf.length;
        }
      } catch (e) {}
    }
  }
  console.log(`2. video-thumbs tightened: ${vtCnt} (${(vtB/1024).toFixed(1)}KB -> ${(vtA/1024).toFixed(1)}KB)`);

  // 3. Generate missing video-thumbs for ALL topics with video embeds (even if they also have inline images)
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');
  const allTopics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const active = allTopics.filter(t => Number(t.deleted) !== 1).sort((a, b) => Number(b.tid) - Number(a.tid));
  const pids = active.map(t => `post:${t.mainPid}`);
  const posts = await col.find({ _key: { $in: pids } }).toArray();
  const pmap = {};
  for (const p of posts) pmap[String(p.pid)] = p;

  let extraOk = 0;
  for (const t of active) {
    if (videoOg.getExistingThumbInfo(t.tid, 'https://type.vn')) continue;
    const p = pmap[String(t.mainPid)];
    const raw = (p && p.content) ? String(p.content) : '';
    if (!raw || !videoOg.extractFirstVideo(raw)) continue;
    const res = await videoOg.generateVideoOgThumb(t.tid, raw, { siteUrl: 'https://type.vn', ignoreInlineImages: true });
    if (res) {
      extraOk++;
      console.log(`  Extra video-thumb created: tid=${t.tid} (${Math.round(res.size/1024)}KB)`);
    }
  }
  console.log(`3. Extra video-thumbs created: ${extraOk}`);
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
