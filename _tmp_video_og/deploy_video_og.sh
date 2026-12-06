#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"

echo "=== 1. BACKUP EXISTING FILES ==="
for f in "$THEME_DIR/library.js" "$THEME_DIR/plugin.json"; do
  if [ ! -f "${f}.bak_video_og_20261206" ]; then
    cp -p "$f" "${f}.bak_video_og_20261206"
    echo "Backed up: ${f}.bak_video_og_20261206"
  fi
done

echo "=== 2. DEPLOY video-og.js, library.js, plugin.json ==="
cp /tmp/new_video_og.js "$THEME_DIR/video-og.js"
cp /tmp/new_library.js "$THEME_DIR/library.js"
cp /tmp/new_plugin.json "$THEME_DIR/plugin.json"

node -c "$THEME_DIR/video-og.js"
node -c "$THEME_DIR/library.js"
node -e "JSON.parse(require('fs').readFileSync('$THEME_DIR/plugin.json','utf8')); console.log('JSON & JS syntax OK');"

echo "=== 3. RUN BACKFILL FOR ALL EXISTING VIDEO-ONLY TOPICS ==="
node /tmp/backfill_video_og.js

echo "=== 4. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb

echo "=== 5. CLEAN REMOTE /tmp FILES ==="
rm -f /tmp/new_video_og.js /tmp/new_library.js /tmp/new_plugin.json /tmp/backfill_video_og.js /tmp/deploy_video_og.sh

echo "=== DONE ==="
