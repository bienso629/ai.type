#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"
NODEBB_DIR="/home/yenai/projects/type"

echo "=== 1. BACKUP THEME FILES ==="
for f in \
  "$THEME_DIR/library.js" \
  "$THEME_DIR/public/weibo.js" \
  "$THEME_DIR/scss/weibo.scss" \
  "$THEME_DIR/theme.scss"
do
  if [ ! -f "${f}.bak_perf_20261206" ]; then
    cp -p "$f" "${f}.bak_perf_20261206"
    echo "Backed up: ${f}.bak_perf_20261206"
  fi
done

echo "=== 2. DEPLOY THEME FILES ==="
cp /tmp/perf_library.js "$THEME_DIR/library.js"
cp /tmp/perf_weibo.js "$THEME_DIR/public/weibo.js"
cp /tmp/perf_weibo.scss "$THEME_DIR/scss/weibo.scss"
cp /tmp/perf_theme.scss "$THEME_DIR/theme.scss"
node -c "$THEME_DIR/library.js"
node -c "$THEME_DIR/public/weibo.js"
echo "JS syntax OK"

echo "=== 3. DELAY GA4 & ADSENSE IN MONGODB customHTML ==="
node /tmp/update_customhtml.js

echo "=== 4. OPTIMIZE OVERSIZED AVATAR & SITE-LOGO PNGs ==="
node /tmp/optimize_ui_images.js

echo "=== 5. FULL NODEBB BUILD (updates cache-buster + CSS + JS) ==="
cd "$NODEBB_DIR"
./nodebb build

echo "=== 6. VERIFY GOOGLE FONTS REMOVED FROM client-darkly.css ==="
grep -c "fonts.googleapis.com" "$NODEBB_DIR/build/public/client-darkly.css" || true

echo "=== 7. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb

echo "=== 8. CLEAN REMOTE /tmp FILES ==="
rm -f /tmp/perf_library.js /tmp/perf_weibo.js /tmp/perf_weibo.scss /tmp/perf_theme.scss /tmp/update_customhtml.js /tmp/optimize_ui_images.js /tmp/deploy_perf_fix.sh

echo "=== DEPLOY COMPLETE ==="
