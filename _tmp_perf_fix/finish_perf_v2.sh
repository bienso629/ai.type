#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"

# Stop old slow CDN compression loop cleanly if still running
pkill -f "compress_all_feed_images.js" 2>/dev/null || true
pkill -f "deploy_perf_v2.sh" 2>/dev/null || true
sleep 1
rm -f /home/yenai/projects/apps/cdn/uploads/*.opt.tmp /home/yenai/projects/type/public/uploads/files/*.opt.tmp 2>/dev/null || true

echo "=== 1. RUN FAST HOMEPAGE CDN + VIDEO-THUMBS FINISH ==="
node /tmp/finish_perf_v2.js

echo "=== 2. REBUILD NODEBB TEMPLATES ==="
cd /home/yenai/projects/type
./nodebb build --series "templates"

echo "=== 3. RESTART PM2 tab6-nodebb ==="
pm2 restart tab6-nodebb
sleep 4
pm2 status tab6-nodebb tab2-cdn

echo "=== 4. CLEANUP REMOTE /tmp ==="
rm -f /tmp/p2_library.js /tmp/p2_header.tpl /tmp/p2_topics_list.tpl /tmp/update_customhtml_v2.js /tmp/compress_all_feed_images.js /tmp/deploy_perf_v2.sh /tmp/deploy_perf_v2.log /tmp/finish_perf_v2.js /tmp/finish_perf_v2.sh
echo "=== ALL DONE ==="
