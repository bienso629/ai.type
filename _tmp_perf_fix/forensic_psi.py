import urllib.request
import re
import gzip

UA = "Mozilla/5.0 (Linux; Android 11; Moto G Power) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36"
req = urllib.request.Request("https://type.vn/", headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
resp = urllib.request.urlopen(req, timeout=15)
raw = resp.read()
html = gzip.decompress(raw).decode("utf-8", "replace") if resp.headers.get("Content-Encoding") == "gzip" else raw.decode("utf-8", "replace")

print("=== 1. PRELOAD TAGS IN <head> ===")
for m in re.findall(r'<link[^>]+preload[^>]*>', html, re.I):
    print(" ", m)

print("\n=== 2. FIRST 8 CONTENT IMAGES IN <ul> FEED ===")
ul_m = re.search(r'<ul component="category"[^>]*>(.*?)</ul>', html, re.S)
ul = ul_m.group(1) if ul_m else html
imgs = re.findall(r'<img\b[^>]*>', ul, re.I)
content_imgs = [i for i in imgs if 'avatar' not in i.lower() and 'emoji' not in i.lower()]
print(f"Total content <img> in feed <ul>: {len(content_imgs)}")
for idx, tag in enumerate(content_imgs[:12]):
    src_m = re.search(r'src=["\']([^"\']+)', tag)
    src = src_m.group(1).replace("&amp;", "&") if src_m else ""
    full = ("https://type.vn" + src) if src.startswith("/") else src
    sz = "?"
    cc = ""
    if full.startswith("http") and idx < 10:
        try:
            r2 = urllib.request.urlopen(urllib.request.Request(full, method="HEAD", headers={"User-Agent": UA}), timeout=8)
            cl = r2.headers.get("Content-Length") or "?"
            sz = f"{int(cl)/1024:.1f}KB" if cl.isdigit() else cl
            cc = r2.headers.get("Cache-Control") or ""
        except Exception as e:
            sz = str(e)[:25]
    has_lazy = 'loading="lazy"' in tag.lower()
    has_fp = 'fetchpriority="high"' in tag.lower()
    has_wh = ('width=' in tag.lower() and 'height=' in tag.lower())
    print(f"  [{idx:2d}] sz={sz:>9s} lazy={str(has_lazy):5s} fpHigh={str(has_fp):5s} w/h={str(has_wh):5s} cc={cc[:28]:28s} | {full[:72]}")

print("\n=== 3. REMAINING IFRAMES IN FEED <ul> ===")
iframes = re.findall(r'<iframe\b[^>]*>', ul, re.I)
print(f"Remaining <iframe> in feed <ul>: {len(iframes)}")
for idx, f in enumerate(iframes):
    print(f"  [{idx}]", f[:180])

print("\n=== 4. CHECK ROCKET LOADER STILL ACTIVE? ===")
print("rocket-loader occurrences:", html.count("rocket-loader"))

print("\n=== 5. CHECK FIRST TOPIC CARD FULL HTML (Card #0) ===")
c0 = re.search(r'<li component="category/topic"[^>]*>(.*?)</li>', ul, re.S)
if c0:
    print(c0.group(1)[:1800])
