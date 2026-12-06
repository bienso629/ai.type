#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"
NODEBB_DIR="/home/yenai/projects/type"

echo "=== 1. DEPLOY THEME FILES ==="
cp /tmp/p3_library.js "$THEME_DIR/library.js"
cp /tmp/p3_video_og.js "$THEME_DIR/video-og.js"
cp /tmp/p3_weibo.js "$THEME_DIR/public/weibo.js"
cp /tmp/p3_weibo.scss "$THEME_DIR/scss/weibo.scss"
cp /tmp/p3_topics_list.tpl "$THEME_DIR/templates/partials/topics_list.tpl"
node -c "$THEME_DIR/library.js"
node -c "$THEME_DIR/video-og.js"
node -c "$THEME_DIR/public/weibo.js"

echo "=== 2. GENERATE LIGHTWEIGHT FEED WEBP POSTERS & PREVIEWS ==="
node /tmp/gen_feed_webp.js

echo "=== 3. UPDATE customHTML v3 ==="
node /tmp/update_customhtml_v3.js

echo "=== 4. FULL NODEBB BUILD ==="
cd "$NODEBB_DIR"
./nodebb build

echo "=== 5. SWITCH FontAwesome font-display:block -> swap IN COMPILED CSS ==="
node -e '
const fs = require("fs");
for (const f of ["build/public/client-darkly.css", "build/public/client.css"]) {
  if (!fs.existsSync(f)) continue;
  let s = fs.readFileSync(f, "utf8");
  const cnt = (s.match(/font-display:block/g) || []).length;
  if (cnt > 0) {
    fs.writeFileSync(f, s.replace(/font-display:block/g, "font-display:swap"));
    console.log("Patched font-display:swap in", f, "occurrences:", cnt);
  }
}
'

echo "=== 6. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb

echo "=== 7. CLEANUP REMOTE /tmp ==="
rm -f /tmp/p3_library.js /tmp/p3_video_og.js /tmp/p3_weibo.js /tmp/p3_weibo.scss /tmp/p3_topics_list.tpl /tmp/gen_feed_webp.js /tmp/update_customhtml_v3.js /tmp/deploy_perf_v3.sh
echo "=== DONE V3 ==="
