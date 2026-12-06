#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"
NODEBB_DIR="/home/yenai/projects/type"

echo "=== 1. DEPLOY library.js & header.tpl ==="
cp /tmp/p4_library.js "$THEME_DIR/library.js"
cp /tmp/p4_header.tpl "$THEME_DIR/templates/header.tpl"
node -c "$THEME_DIR/library.js"

echo "=== 2. GENERATE CDN + AVATAR FEED WEBP PREVIEWS ==="
node /tmp/gen_feed_webp_cdn.js

echo "=== 3. UPDATE customHTML v4 ==="
node /tmp/update_customhtml_v4.js

echo "=== 4. REBUILD TEMPLATES ONLY (fast ~20s!) ==="
cd "$NODEBB_DIR"
./nodebb build --series "templates"

echo "=== 5. ENSURE font-display:swap IN client-darkly.css ==="
node -e '
const fs = require("fs");
for (const f of ["build/public/client-darkly.css", "build/public/client.css"]) {
  if (!fs.existsSync(f)) continue;
  let s = fs.readFileSync(f, "utf8");
  const c = (s.match(/font-display:block/g) || []).length;
  if (c > 0) {
    fs.writeFileSync(f, s.replace(/font-display:block/g, "font-display:swap"));
    console.log("Patched font-display:swap in", f, c);
  }
}
'

echo "=== 6. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb

echo "=== 7. CLEANUP REMOTE /tmp ==="
rm -f /tmp/p4_library.js /tmp/p4_header.tpl /tmp/gen_feed_webp_cdn.js /tmp/update_customhtml_v4.js /tmp/deploy_perf_v4.sh
echo "=== DONE V4 ==="
