const fs = require('fs');
const path = require('path');
const sharp = require('/home/yenai/projects/type/node_modules/sharp');

const BACKUP_DIR = '/home/yenai/projects/type/backups/ui_img_backup_20261206';
const TARGETS = [
  { file: '/home/yenai/projects/type/public/uploads/profile/uid-1/1-profileavatar-1736344301967.png', size: 128, fit: 'cover' },
  { file: '/home/yenai/projects/type/public/uploads/system/site-logo.png', size: 128, fit: 'inside' },
  { file: '/home/yenai/projects/type/public/uploads/system/avatar-default.png', size: 128, fit: 'cover' },
];

(async () => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  for (const t of TARGETS) {
    if (!fs.existsSync(t.file)) {
      console.log('SKIP (missing):', t.file);
      continue;
    }
    const before = fs.statSync(t.file).size;
    const bak = path.join(BACKUP_DIR, path.basename(t.file));
    if (!fs.existsSync(bak)) {
      fs.copyFileSync(t.file, bak);
    }
    const outBuf = await sharp(bak)
      .resize(t.size, t.size, { fit: t.fit, withoutEnlargement: true })
      .png({ quality: 85, compressionLevel: 9, palette: true, effort: 9 })
      .toBuffer();
    if (outBuf.length < before) {
      const tmp = t.file + '.tmp';
      fs.writeFileSync(tmp, outBuf);
      fs.renameSync(tmp, t.file);
      console.log(`OPTIMIZED ${path.basename(t.file)}: ${(before/1024).toFixed(1)}KB -> ${(outBuf.length/1024).toFixed(1)}KB`);
    } else {
      console.log(`KEEP ${path.basename(t.file)}: already ${(before/1024).toFixed(1)}KB`);
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
