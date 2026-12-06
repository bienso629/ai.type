#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

THEME_DIR="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo"
NODEBB_DIR="/home/yenai/projects/type"

echo "=== 1. SYNTAX & CHEERIO TEST ==="
node /tmp/test_syntax.js

echo "=== 2. BACKUP EXISTING THEME FILES ==="
for f in \
  "$THEME_DIR/library.js" \
  "$THEME_DIR/plugin.json" \
  "$THEME_DIR/templates/partials/topics_list.tpl" \
  "$THEME_DIR/templates/topic.tpl" \
  "$THEME_DIR/templates/partials/topic/post.tpl"
do
  if [ ! -f "${f}.bak_gsc_20261206" ]; then
    cp -p "$f" "${f}.bak_gsc_20261206"
    echo "Backed up: ${f}.bak_gsc_20261206"
  else
    echo "Backup already exists: ${f}.bak_gsc_20261206"
  fi
done

echo "=== 3. DEPLOY NEW FILES ==="
cp /tmp/new_library.js "$THEME_DIR/library.js"
cp /tmp/new_plugin.json "$THEME_DIR/plugin.json"
cp /tmp/new_topics_list.tpl "$THEME_DIR/templates/partials/topics_list.tpl"
cp /tmp/new_topic.tpl "$THEME_DIR/templates/topic.tpl"
cp /tmp/new_post.tpl "$THEME_DIR/templates/partials/topic/post.tpl"
echo "Deployed 5 files successfully."

echo "=== 4. UPDATE ROBOTS.TXT IN MONGODB ==="
node /tmp/update_robots.js

echo "=== 5. BUILD NODEBB TEMPLATES ==="
cd "$NODEBB_DIR"
./nodebb build --series "templates"

echo "=== 6. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb

echo "=== 7. CLEAN REMOTE /tmp FILES ==="
rm -f /tmp/test_syntax.js /tmp/update_robots.js /tmp/new_library.js /tmp/new_plugin.json /tmp/new_topics_list.tpl /tmp/new_topic.tpl /tmp/new_post.tpl /tmp/deploy_gsc_fix.sh

echo "=== DEPLOY COMPLETE ==="
