#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"
cd /home/yenai/projects/type

./nodebb build --series "plugin static dirs" "requirejs modules" "client js bundle"
pm2 restart tab6-nodebb
sleep 4
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:4567/ >/dev/null 2>&1; then
    echo "NodeBB ONLINE"
    break
  fi
  sleep 1
done
