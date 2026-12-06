#!/usr/bin/env bash
export PATH="$HOME/.nvm/versions/node/v22.22.3/bin:$PATH"
OUT="/tmp/www_fix.txt"

echo "=== 1. RESTART NODEBB & TEST LOCAL WWW 301 ===" > "$OUT"
pm2 restart tab6-nodebb >> "$OUT" 2>&1
for i in $(seq 1 45); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:4567/ || true)
  if [ "$CODE" = "200" ]; then
    echo "LOCAL_TYPE_HTTP=200 after ${i}s" >> "$OUT"
    break
  fi
  sleep 1
done

echo "--- TEST Host: www.type.vn / ---" >> "$OUT"
WWW_CODE=$(curl -sI -H "Host: www.type.vn" http://127.0.0.1:4567/ | tee -a "$OUT" | awk 'NR==1{print $2}')
echo "--- TEST Host: www.type.vn /topic/302 ---" >> "$OUT"
curl -sI -H "Host: www.type.vn" http://127.0.0.1:4567/topic/302 | grep -iE "HTTP/|location:" >> "$OUT" 2>&1

if [ "$WWW_CODE" != "301" ]; then
  echo "STOPPING: Local www.type.vn did not return 301 (got $WWW_CODE)" >> "$OUT"
  exit 0
fi

echo "=== 2. UPDATE CLOUDFLARED CONFIG.YML ===" >> "$OUT"
cp -n /home/yenai/.cloudflared/config.yml /home/yenai/.cloudflared/config.yml.bak_www_20261206 2>/dev/null || true
python3 - <<'PY' >> "$OUT" 2>&1
p = "/home/yenai/.cloudflared/config.yml"
txt = open(p).read()
if "hostname: www.type.vn" not in txt:
    if "\r\n" in txt:
        txt = txt.replace(
            "  - hostname: type.vn\r\n    service: http://127.0.0.1:4567",
            "  - hostname: type.vn\r\n    service: http://127.0.0.1:4567\r\n\r\n  - hostname: www.type.vn\r\n    service: http://127.0.0.1:4567"
        )
    else:
        txt = txt.replace(
            "  - hostname: type.vn\n    service: http://127.0.0.1:4567",
            "  - hostname: type.vn\n    service: http://127.0.0.1:4567\n\n  - hostname: www.type.vn\n    service: http://127.0.0.1:4567"
        )
    open(p, "w").write(txt)
    print("ADDED www.type.vn to config.yml")
else:
    print("www.type.vn already in config.yml")
PY

grep -n -A 1 "type.vn" /home/yenai/.cloudflared/config.yml >> "$OUT" 2>&1
pm2 restart tab7-cloudflared >> "$OUT" 2>&1
sleep 3

echo "=== 3. ROUTE DNS www.type.vn TO TUNNEL ===" >> "$OUT"
cloudflared tunnel route dns --overwrite-dns e53bc49f-f99c-4a8a-a690-db1aa0027335 www.type.vn >> "$OUT" 2>&1
echo "ROUTE_RC=$?" >> "$OUT"
