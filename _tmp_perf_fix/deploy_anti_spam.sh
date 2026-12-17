#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"
cd /home/yenai/projects/type

THEME=/home/yenai/projects/type/custom-themes/nodebb-theme-weibo

# 0. Backup theme files
for f in plugin.json library.js templates/register.tpl public/weibo.js; do
  if [ -f "$THEME/$f" ] && [ ! -f "$THEME/$f.bak_antispam_20261208" ]; then
    cp "$THEME/$f" "$THEME/$f.bak_antispam_20261208"
  fi
done

cp /tmp/as_plugin.json "$THEME/plugin.json"
cp /tmp/as_library.js "$THEME/library.js"
cp /tmp/as_register.tpl "$THEME/templates/register.tpl"
cp /tmp/as_weibo.js "$THEME/public/weibo.js"

echo "=== STEP 2: UPDATE REGISTRATION POLICY ==="
node /tmp/update_reg_policy.js

echo "=== STEP 3: BACKUP & PURGE ZOMBIE SPAM USERS ==="
node /tmp/purge_spam_users.js

echo "=== REBUILD TEMPLATES + CLIENT JS ==="
./nodebb build --series "templates" "client js bundle"

echo "=== RESTART NODEBB ==="
pm2 restart tab6-nodebb
sleep 5
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:4567/ >/dev/null 2>&1; then
    echo "NODEBB_ONLINE"
    break
  fi
  sleep 1
done
