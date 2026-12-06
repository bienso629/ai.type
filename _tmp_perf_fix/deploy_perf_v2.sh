#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"
NODEBB_DIR="/home/yenai/projects/type"
CDN_SRV="/home/yenai/projects/apps/cdn/server.js"

echo "=== 1. BACKUP & DEPLOY THEME FILES ==="
for f in "$THEME_DIR/library.js" "$THEME_DIR/templates/header.tpl" "$THEME_DIR/templates/partials/topics_list.tpl"; do
  if [ ! -f "${f}.bak_perf2_20261206" ]; then
    cp -p "$f" "${f}.bak_perf2_20261206"
  fi
done
cp /tmp/p2_library.js "$THEME_DIR/library.js"
cp /tmp/p2_header.tpl "$THEME_DIR/templates/header.tpl"
cp /tmp/p2_topics_list.tpl "$THEME_DIR/templates/partials/topics_list.tpl"
node -c "$THEME_DIR/library.js"

echo "=== 2. UPDATE CDN Cache-Control (/public -> 1 year immutable) ==="
if [ ! -f "${CDN_SRV}.bak_perf_20261206" ]; then
  cp -p "$CDN_SRV" "${CDN_SRV}.bak_perf_20261206"
fi
node -e '
const fs = require("fs");
const p = "/home/yenai/projects/apps/cdn/server.js";
let s = fs.readFileSync(p, "utf8");
const target = "app.use(\x27/public\x27, express.static(UPLOADS_ROOT, {\n  setHeaders: (res, filePath) => {\n    res.setHeader(\x27Cache-Control\x27, \x27public, max-age=86400\x27);";
const repl = "app.use(\x27/public\x27, express.static(UPLOADS_ROOT, {\n  setHeaders: (res, filePath) => {\n    res.setHeader(\x27Cache-Control\x27, \x27public, max-age=31536000, immutable\x27);";
if (s.includes(target)) {
  s = s.replace(target, repl);
  fs.writeFileSync(p, s);
  console.log("Updated CDN /public Cache-Control -> 31536000 immutable");
} else {
  console.log("CDN Cache-Control already updated or pattern differed");
}
'
node -c "$CDN_SRV"
pm2 restart tab2-cdn

echo "=== 3. UPDATE customHTML v2 (no 6s timer) ==="
node /tmp/update_customhtml_v2.js

echo "=== 4. COMPRESS ALL UPLOADS/FILES, AVATARS, CDN IMAGES & MISSING VIDEO THUMBS ==="
node /tmp/compress_all_feed_images.js

echo "=== 5. REBUILD TEMPLATES & RESTART tab6-nodebb ==="
cd "$NODEBB_DIR"
./nodebb build --series "templates"
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb tab2-cdn

echo "=== 6. CLEAN REMOTE /tmp FILES ==="
rm -f /tmp/p2_library.js /tmp/p2_header.tpl /tmp/p2_topics_list.tpl /tmp/update_customhtml_v2.js /tmp/compress_all_feed_images.js /tmp/deploy_perf_v2.sh
echo "=== DONE ==="
