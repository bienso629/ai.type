#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

TPL="/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/templates/partials/topics_list.tpl"
cp -p "$TPL" "${TPL}.bak_mobile_labels_20261206"
cp /tmp/new_topics_list.tpl "$TPL"

cd /home/yenai/projects/type
./nodebb build --series "templates"
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb
rm -f /tmp/new_topics_list.tpl /tmp/deploy_mobile_labels.sh
echo "=== DONE ==="
