const fs = require('fs');
const path = require('path');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');

const FEED_WEBP_DIR = '/home/yenai/projects/type/public/uploads/feed-webp';
fs.mkdirSync(FEED_WEBP_DIR, { recursive: true });

(async () => {
  // 1. Tạo bản WebP 720px cho ảnh cdn1.type.vn/uploads/ (> 60KB) dùng trên Feed
  const cdnDir = '/home/yenai/projects/apps/cdn/uploads';
  const cdnFiles = [
    '1796345292694.png',
    '1796284433859.png',
    '1796276601134.png',
    '1796267339213.jpg',
    '1796089785252.png',
    '1795940493259.png',
    '1795940492439.png',
    '1795601088726.jpg',
  ];
  let cCnt = 0, cB = 0, cA = 0;
  for (const name of cdnFiles) {
    const src = path.join(cdnDir, name);
    if (!fs.existsSync(src)) continue;
    const st = fs.statSync(src);
    try {
      const outBuf = await sharp(src)
        .rotate()
        .resize({ width: 720, withoutEnlargement: true })
        .webp({ quality: 76, effort: 4 })
        .toBuffer();
      const dst = path.join(FEED_WEBP_DIR, `cdn-${name}.webp`);
      fs.writeFileSync(dst + '.tmp', outBuf);
      fs.renameSync(dst + '.tmp', dst);
      cCnt++; cB += st.size; cA += outBuf.length;
      console.log(`  CDN->WebP ${name}: ${(st.size/1024).toFixed(1)}KB -> ${(outBuf.length/1024).toFixed(1)}KB`);
    } catch (e) {
      console.log(`  skip ${name}:`, e.message);
    }
  }
  console.log(`1. CDN Feed WebP previews: ${cCnt} (${(cB/1024).toFixed(1)}KB -> ${(cA/1024).toFixed(1)}KB)`);

  // 2. Tạo avatar WebP 80x80 (~2KB) cho toàn bộ profileavatar trên Feed
  const profRoot = '/home/yenai/projects/type/public/uploads/profile';
  let avCnt = 0, avB = 0, avA = 0;
  if (fs.existsSync(profRoot)) {
    for (const sub of fs.readdirSync(profRoot)) {
      const subDir = path.join(profRoot, sub);
      if (!fs.statSync(subDir).isDirectory()) continue;
      for (const name of fs.readdirSync(subDir)) {
        if (!/profileavatar/i.test(name)) continue;
        const ext = path.extname(name).toLowerCase();
        if (!['.jpg', '.jpeg', '.png'].includes(ext)) continue;
        const src = path.join(subDir, name);
        const st = fs.statSync(src);
        try {
          const outBuf = await sharp(src)
            .rotate()
            .resize(80, 80, { fit: 'cover' })
            .webp({ quality: 78, effort: 4 })
            .toBuffer();
          const dst = path.join(FEED_WEBP_DIR, `av-${name}.webp`);
          fs.writeFileSync(dst + '.tmp', outBuf);
          fs.renameSync(dst + '.tmp', dst);
          avCnt++; avB += st.size; avA += outBuf.length;
        } catch (e) {}
      }
    }
  }
  console.log(`2. Avatar WebP 80x80 previews: ${avCnt} (${(avB/1024).toFixed(1)}KB -> ${(avA/1024).toFixed(1)}KB)`);
})().catch(e => { console.error(e); process.exit(1); });
