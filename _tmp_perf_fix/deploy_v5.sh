#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"
cd /home/yenai/projects/type

# 1. Generate 78x78 WebP header logo (~2KB instead of 121KB PNG)
node -e '
const sharp = require("/home/yenai/projects/type/node_modules/sharp");
const fs = require("fs");
const src = "/home/yenai/projects/type/public/uploads/system/site-logo.png";
const dst = "/home/yenai/projects/type/public/uploads/feed-webp/site-logo-78.webp";
sharp(src).resize(78, 78, { fit: "cover" }).webp({ quality: 85 }).toFile(dst).then(info => {
  console.log("Generated site-logo-78.webp:", fs.statSync(src).size, "->", info.size, "bytes", info.width + "x" + info.height);
});
'

# 2. Update customHTML v5 in MongoDB
node /tmp/update_customhtml_v5.js

# 3. Rebuild templates only and restart NodeBB
./nodebb build templates
pm2 restart tab6-nodebb
sleep 4
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:4567/ >/dev/null 2>&1; then
    echo "NodeBB ONLINE"
    break
  fi
  sleep 1
done
