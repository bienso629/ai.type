const fs = require('fs');
const path = require('path');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');
const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const videoOg = require('/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/video-og');

async function optimizeDir(dir, backupDir, opts) {
  if (!fs.existsSync(dir)) return { count: 0, beforeMB: 0, afterMB: 0 };
  fs.mkdirSync(backupDir, { recursive: true });
  const files = fs.readdirSync(dir);
  let count = 0, beforeBytes = 0, afterBytes = 0;

  for (const name of files) {
    const ext = path.extname(name).toLowerCase();
    if (!['.jpg', '.jpeg', '.png'].includes(ext)) continue;
    const full = path.join(dir, name);
    let st;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (!st.isFile() || st.size < opts.minBytes) continue;

    try {
      const bak = path.join(backupDir, name);
      if (!fs.existsSync(bak)) fs.copyFileSync(full, bak);

      const srcBuf = fs.readFileSync(full);
      let pipeline = sharp(srcBuf).rotate().resize({ width: opts.maxWidth, withoutEnlargement: true });
      let outBuf;
      if (ext === '.png') {
        outBuf = await pipeline.png({ quality: 82, compressionLevel: 9, palette: true, effort: 8 }).toBuffer();
      } else {
        outBuf = await pipeline.jpeg({ quality: opts.jpgQuality || 78, progressive: true, mozjpeg: true }).toBuffer();
      }

      if (outBuf.length < st.size * 0.90) {
        const tmp = full + '.opt.tmp';
        fs.writeFileSync(tmp, outBuf);
        fs.renameSync(tmp, full);
        count++;
        beforeBytes += st.size;
        afterBytes += outBuf.length;
      }
    } catch (e) {
      // skip corrupted / animated
    }
  }
  return { count, beforeMB: (beforeBytes / 1048576).toFixed(2), afterMB: (afterBytes / 1048576).toFixed(2) };
}

(async () => {
  // 1. Compress public/uploads/files/ (> 100 KB -> max 1080px, mozjpeg q=78 / palette PNG)
  const r1 = await optimizeDir(
    '/home/yenai/projects/type/public/uploads/files',
    '/home/yenai/projects/type/backups/uploads_files_backup_20261206',
    { minBytes: 100 * 1024, maxWidth: 1080, jpgQuality: 78 }
  );
  console.log('1. public/uploads/files optimized:', r1);

  // 2. Compress ALL user avatars in public/uploads/profile/uid-*/*profileavatar* (> 18 KB -> 128x128)
  const profRoot = '/home/yenai/projects/type/public/uploads/profile';
  const profBak = '/home/yenai/projects/type/backups/ui_img_backup_20261206';
  fs.mkdirSync(profBak, { recursive: true });
  let avCount = 0, avBefore = 0, avAfter = 0;
  if (fs.existsSync(profRoot)) {
    for (const sub of fs.readdirSync(profRoot)) {
      const subDir = path.join(profRoot, sub);
      if (!fs.statSync(subDir).isDirectory()) continue;
      for (const name of fs.readdirSync(subDir)) {
        if (!/profileavatar/i.test(name)) continue;
        const ext = path.extname(name).toLowerCase();
        if (!['.jpg', '.jpeg', '.png'].includes(ext)) continue;
        const full = path.join(subDir, name);
        const st = fs.statSync(full);
        if (!st.isFile() || st.size < 18 * 1024) continue;
        try {
          const bak = path.join(profBak, name);
          if (!fs.existsSync(bak)) fs.copyFileSync(full, bak);
          let outBuf;
          const p = sharp(full).rotate().resize(128, 128, { fit: 'cover', withoutEnlargement: true });
          if (ext === '.png') outBuf = await p.png({ quality: 82, compressionLevel: 9, palette: true, effort: 9 }).toBuffer();
          else outBuf = await p.jpeg({ quality: 80, progressive: true, mozjpeg: true }).toBuffer();
          if (outBuf.length < st.size * 0.90) {
            fs.writeFileSync(full + '.tmp', outBuf);
            fs.renameSync(full + '.tmp', full);
            avCount++; avBefore += st.size; avAfter += outBuf.length;
          }
        } catch (e) {}
      }
    }
  }
  console.log(`2. User avatars optimized: ${avCount} files (${(avBefore/1024).toFixed(1)}KB -> ${(avAfter/1024).toFixed(1)}KB)`);

  // 3. Compress remaining > 200 KB images on cdn1.type.vn/uploads/ (max 1080px)
  const r3 = await optimizeDir(
    '/home/yenai/projects/apps/cdn/uploads',
    '/home/yenai/projects/apps/cdn/uploads_backup_seo_20261206',
    { minBytes: 200 * 1024, maxWidth: 1080, jpgQuality: 78 }
  );
  console.log('3. cdn1.type.vn/uploads optimized:', r3);

  // 4. Recompress video-thumbs slightly tighter (q=76) so LCP topic-309.jpg loads even faster (~40KB)
  const vDir = '/home/yenai/projects/type/public/uploads/video-thumbs';
  let vtCount = 0, vtBefore = 0, vtAfter = 0;
  if (fs.existsSync(vDir)) {
    for (const name of fs.readdirSync(vDir)) {
      if (!name.endsWith('.jpg')) continue;
      const full = path.join(vDir, name);
      const st = fs.statSync(full);
      if (st.size < 45 * 1024) continue;
      try {
        const outBuf = await sharp(full).jpeg({ quality: 76, progressive: true, mozjpeg: true }).toBuffer();
        if (outBuf.length < st.size * 0.90) {
          fs.writeFileSync(full + '.tmp', outBuf);
          fs.renameSync(full + '.tmp', full);
          vtCount++; vtBefore += st.size; vtAfter += outBuf.length;
        }
      } catch (e) {}
    }
  }
  console.log(`4. video-thumbs tightened: ${vtCount} files (${(vtBefore/1024).toFixed(1)}KB -> ${(vtAfter/1024).toFixed(1)}KB)`);

  // 5. Generate video-thumbs for ANY remaining topic with video embed (even if it also has inline images!)
  //    so Feed Video Facade reaches 0 initial iframes on Homepage!
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');
  const allTopics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const active = allTopics.filter(t => Number(t.deleted) !== 1);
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
      console.log(`   Extra video-thumb created for tid=${t.tid} (${Math.round(res.size/1024)}KB)`);
    }
  }
  console.log(`5. Extra video-thumbs for mixed image+video topics: ${extraOk}`);
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
