const fs = require('fs');
const path = require('path');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');

(async () => {
  // 1. Tạo ảnh WebP đúng kích thước hiển thị cho Feed Video Facade:
  //    - Dọc 9:16 (topic-<tid>-v.webp): cắt chính giữa 354x630 -> 360x640 WebP (~12-18KB!)
  //    - Ngang 16:9 (topic-<tid>-h.webp): resize 640x360 WebP (~14-22KB!)
  const ogDir = '/home/yenai/projects/type/public/uploads/video-thumbs';
  const feedThumbDir = '/home/yenai/projects/type/public/uploads/feed-thumbs';
  fs.mkdirSync(feedThumbDir, { recursive: true });

  let vCnt = 0, vBytes = 0, hBytes = 0;
  if (fs.existsSync(ogDir)) {
    for (const name of fs.readdirSync(ogDir)) {
      const m = name.match(/^topic-(\d+)\.jpg$/);
      if (!m) continue;
      const tid = m[1];
      const src = path.join(ogDir, name);
      try {
        const buf = fs.readFileSync(src);
        // Bản dọc 9:16: crop chính giữa 354x630 -> 360x640 WebP (không dính dải mờ 2 bên!)
        const vOut = await sharp(buf)
          .resize(360, 640, { fit: 'cover', position: 'centre' })
          .webp({ quality: 78, effort: 5 })
          .toBuffer();
        const vPath = path.join(feedThumbDir, `topic-${tid}-v.webp`);
        fs.writeFileSync(vPath + '.tmp', vOut);
        fs.renameSync(vPath + '.tmp', vPath);
        vBytes += vOut.length;

        // Bản ngang 16:9: 640x360 WebP
        const hOut = await sharp(buf)
          .resize(640, 360, { fit: 'cover', position: 'centre' })
          .webp({ quality: 78, effort: 5 })
          .toBuffer();
        const hPath = path.join(feedThumbDir, `topic-${tid}-h.webp`);
        fs.writeFileSync(hPath + '.tmp', hOut);
        fs.renameSync(hPath + '.tmp', hPath);
        hBytes += hOut.length;
        vCnt++;
      } catch (e) {
        console.log('skip thumb', name, e.message);
      }
    }
  }
  console.log(`1. Generated ${vCnt} feed-thumbs WebP pairs (avg V=${vCnt ? (vBytes/vCnt/1024).toFixed(1) : 0}KB, avg H=${vCnt ? (hBytes/vCnt/1024).toFixed(1) : 0}KB)`);

  // 2. Tạo ảnh WebP 720px gọn nhẹ cho ảnh bài viết trong public/uploads/files/ (> 60KB)
  //    Chỉ dùng trên Feed (bài chi tiết /topic/... vẫn giữ nguyên ảnh gốc độ phân giải cao)
  const filesDir = '/home/yenai/projects/type/public/uploads/files';
  const feedWebpDir = '/home/yenai/projects/type/public/uploads/feed-webp';
  fs.mkdirSync(feedWebpDir, { recursive: true });
  let fCnt = 0, fBefore = 0, fAfter = 0;
  if (fs.existsSync(filesDir)) {
    for (const name of fs.readdirSync(filesDir)) {
      const ext = path.extname(name).toLowerCase();
      if (!['.jpg', '.jpeg', '.png'].includes(ext)) continue;
      const src = path.join(filesDir, name);
      const st = fs.statSync(src);
      if (!st.isFile() || st.size < 60 * 1024) continue;
      try {
        const outBuf = await sharp(src)
          .rotate()
          .resize({ width: 720, withoutEnlargement: true })
          .webp({ quality: 76, effort: 4 })
          .toBuffer();
        if (outBuf.length < st.size * 0.85) {
          const dst = path.join(feedWebpDir, name + '.webp');
          fs.writeFileSync(dst + '.tmp', outBuf);
          fs.renameSync(dst + '.tmp', dst);
          fCnt++; fBefore += st.size; fAfter += outBuf.length;
        }
      } catch (e) {}
    }
  }
  console.log(`2. Generated ${fCnt} feed-webp previews (${(fBefore/1048576).toFixed(2)}MB -> ${(fAfter/1048576).toFixed(2)}MB)`);
})().catch(e => { console.error(e); process.exit(1); });
