#!/usr/bin/env bash
set -euo pipefail
BASE="/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix"

# Warm RAM cache
curl -sS -o /dev/null -H "User-Agent: Mozilla/5.0 Chrome/128.0" "https://type.vn/"

echo "================ 1. FORENSIC HTML & IMAGES ================"
python3 "$BASE/forensic_psi.py"

echo ""
echo "================ 2. FULL 12-SECOND MOBILE 4G + 4x CPU TRACE ================"
node "$BASE/trace_12s.js"
rm -rf "$BASE/cp12" 2>/dev/null || true

echo ""
echo "================ 3. TOP 15 HEAVIEST REQUESTS ================"
node "$BASE/list_biggest_reqs.js" | head -n 20
rm -rf "$BASE/cp_list" 2>/dev/null || true

echo ""
echo "================ 4. CLICK FACADE + PIP + INTERACTION TEST ================"
node "$BASE/test_click_facade.js"
rm -rf "$BASE/cp2" 2>/dev/null || true

echo ""
echo "================ 5. DOM AUDIT (MISSING W/H + NON-COMPOSITED ANIM) ================"
node "$BASE/cpu_profile.js" | tail -n 12
rm -rf "$BASE/cp_cpu" 2>/dev/null || true

/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --window-size=390,900 --screenshot="$BASE/after_v3_mobile.png" "https://type.vn/" 2>/dev/null || true
/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --window-size=1440,950 --screenshot="$BASE/after_v3_desktop.png" "https://type.vn/" 2>/dev/null || true
ls -lh "$BASE/after_v3_mobile.png" "$BASE/after_v3_desktop.png"
