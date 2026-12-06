import urllib.request
import urllib.parse
import json
import time
import re

UA_MOB = "Mozilla/5.0 (Linux; Android 11; Moto G Power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"

# 1. Measure HTML TTFB, size, stylesheets, scripts, iframes
t0 = time.time()
req = urllib.request.Request("https://type.vn/", headers={"User-Agent": UA_MOB, "Accept-Encoding": "gzip"})
resp = urllib.request.urlopen(req, timeout=20)
t_hdr = (time.time() - t0) * 1000
raw = resp.read()
import gzip
html = gzip.decompress(raw).decode("utf-8", "replace") if resp.headers.get("Content-Encoding") == "gzip" else raw.decode("utf-8", "replace")
t_tot = (time.time() - t0) * 1000
print(f"HTML: TTFB={t_hdr:.0f}ms, Total={t_tot:.0f}ms, GzipBytes={len(raw)}, RawBytes={len(html)}, CF={resp.headers.get('cf-cache-status')}")

css_links = re.findall(r'<link[^>]+rel=["\']stylesheet["\'][^>]*>', html, re.I)
print(f"\nStylesheets ({len(css_links)}):")
for c in css_links:
    print(" ", c[:180])

ext_scripts = re.findall(r'<script\b[^>]*\bsrc=["\'][^"\']+["\'][^>]*>', html, re.I)
print(f"\nExternal scripts ({len(ext_scripts)}):")
for s in ext_scripts:
    print(" ", s[:180])

iframes = re.findall(r'<iframe\b[^>]*>', html, re.I)
print(f"\nIframes in HTML ({len(iframes)}):")
for idx, f in enumerate(iframes):
    has_lazy = 'loading="lazy"' in f.lower()
    src_m = re.search(r'src=["\']([^"\']+)', f)
    print(f"  [{idx}] lazy={has_lazy} src={(src_m.group(1) if src_m else '')[:110]}")

# Measure exact transfer sizes of main CSS/JS assets
print("\n=== MAIN ASSET TRANSFER SIZES ===")
asset_urls = []
for c in css_links:
    m = re.search(r'href=["\']([^"\']+)', c)
    if m: asset_urls.append(m.group(1))
for s in ext_scripts:
    m = re.search(r'src=["\']([^"\']+)', s)
    if m: asset_urls.append(m.group(1))

for u in asset_urls:
    u_clean = u.replace("&#x3D;", "=")
    full = ("https://type.vn" + u_clean) if u_clean.startswith("/") else ("https:" + u_clean if u_clean.startswith("//") else u_clean)
    try:
        t1 = time.time()
        r = urllib.request.urlopen(urllib.request.Request(full, headers={"User-Agent": UA_MOB, "Accept-Encoding": "gzip"}), timeout=15)
        b = r.read()
        dt = (time.time() - t1) * 1000
        raw_len = len(gzip.decompress(b)) if r.headers.get("Content-Encoding") == "gzip" else len(b)
        print(f"  {full[:75]:75s} | {dt:5.0f}ms | wire={len(b)/1024:6.1f}KB | raw={raw_len/1024:6.1f}KB | cf={r.headers.get('cf-cache-status')}")
    except Exception as e:
        print(f"  {full[:75]:75s} | ERR: {e}")

# 2. Query official Google PageSpeed Insights API (mobile) for exact Lighthouse metrics!
print("\n=== GOOGLE PAGESPEED INSIGHTS API (MOBILE) ===")
psi_url = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=" + urllib.parse.quote("https://type.vn/") + "&strategy=mobile&category=performance"
try:
    r = urllib.request.urlopen(urllib.request.Request(psi_url, headers={"User-Agent": UA_MOB}), timeout=60)
    data = json.loads(r.read().decode("utf-8"))
    lh = data.get("lighthouseResult", {})
    score = (lh.get("categories", {}).get("performance", {}).get("score") or 0) * 100
    audits = lh.get("audits", {})
    print(f"PSI Mobile Performance Score: {score:.0f}/100")
    for k in ["first-contentful-paint", "largest-contentful-paint", "total-blocking-time", "cumulative-layout-shift", "speed-index", "interactive", "server-response-time"]:
        a = audits.get(k, {})
        print(f"  {k:28s}: {a.get('displayValue')} (score={a.get('score')})")

    print("\n--- LCP Element ---")
    lcp_el = audits.get("largest-contentful-paint-element", {})
    for item in (lcp_el.get("details", {}).get("items") or []):
        print(" ", json.dumps(item, ensure_ascii=False)[:300])

    print("\n--- Top Diagnostic Opportunities / Bottlenecks (score < 0.9) ---")
    for k, a in audits.items():
        sc = a.get("score")
        if sc is not None and sc < 0.9 and a.get("details"):
            dv = a.get("displayValue") or ""
            savings = a.get("details", {}).get("overallSavingsMs") or 0
            savings_b = a.get("details", {}).get("overallSavingsBytes") or 0
            if savings > 50 or savings_b > 30000 or k in ("third-party-summary", "bootup-time", "mainthread-work-breakdown", "render-blocking-resources", "render-blocking-insight", "network-dependency-tree-insight", "lcp-breakdown-insight", "unused-javascript", "unused-css-rules", "total-byte-weight", "dom-size"):
                print(f"  [{sc:.2f}] {k}: {a.get('title')} | {dv} | saveMs={savings} saveKB={savings_b/1024:.0f}")
                items = a.get("details", {}).get("items") or []
                for it in items[:5]:
                    if isinstance(it, dict):
                        brief = {kk: vv for kk, vv in it.items() if kk in ("url", "entity", "groupLabel", "total", "scripting", "blockingTime", "transferSize", "wastedBytes", "wastedMs", "subpart", "duration", "label")}
                        if brief:
                            print("      ", json.dumps(brief, ensure_ascii=False)[:220])
except Exception as e:
    print("PSI API error:", e)
