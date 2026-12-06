#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1):$PATH"
cd /home/yenai/projects/type

node -e '
const fs = require("fs");
const faVar = "build/public/fontawesome/scss/_variables.scss";
if (fs.existsSync(faVar)) {
  const s = fs.readFileSync(faVar, "utf8");
  const n = s.replace(/(\$font-display\s*:\s*)block(\s*!default;)/g, "$1swap$2");
  if (n !== s) {
    fs.writeFileSync(faVar, n, "utf8");
    console.log("Patched", faVar);
  }
}
for (const f of ["build/public/client-darkly.css", "build/public/client.css"]) {
  if (fs.existsSync(f)) {
    const s = fs.readFileSync(f, "utf8");
    const n = s.replace(/font-display\s*:\s*block/g, "font-display:swap");
    fs.writeFileSync(f, n, "utf8");
    console.log("Patched", f, "remaining block:", (n.match(/font-display\s*:\s*block/g) || []).length);
  }
}
const cbPath = "build/cache-buster";
if (fs.existsSync(cbPath)) {
  const cur = fs.readFileSync(cbPath, "utf8").trim();
  const next = cur.slice(0, -1) + (cur.endsWith("4") ? "5" : "4");
  fs.writeFileSync(cbPath, next, "utf8");
  console.log("Cache-buster:", cur, "->", next);
}
'

pm2 restart tab6-nodebb
sleep 4
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:4567/ >/dev/null 2>&1; then
    echo "NodeBB ONLINE"
    break
  fi
  sleep 1
done
