import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
import re
from collections import Counter

BASE = "https://type.vn"
UA_GBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
UA_NORM = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

opener = urllib.request.build_opener(NoRedirect())

def fetch(path, ua=UA_NORM):
    url = path if path.startswith("http") else BASE + path
    req = urllib.request.Request(url, headers={"User-Agent": ua})
    try:
        resp = opener.open(req, timeout=15)
        body = resp.read().decode("utf-8", errors="replace")
        return resp.status, dict(resp.headers), body
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        return e.code, dict(e.headers), body
    except Exception as e:
        return -1, {}, str(e)

print("=== 1. ROBOTS.TXT ===")
st, hdr, body = fetch("/robots.txt")
print(f"Status: {st}")
print(body)

print("=== 2. SITEMAPS ===")
st, hdr, body = fetch("/sitemap.xml")
print(f"/sitemap.xml status={st}")
print(body[:2000])

sub_sitemaps = re.findall(r"<loc>(.*?)</loc>", body)
all_sitemap_urls = []
for sm in sub_sitemaps:
    st2, _, b2 = fetch(sm)
    locs = re.findall(r"<loc>(.*?)</loc>", b2)
    lastmods = re.findall(r"<lastmod>(.*?)</lastmod>", b2)
    print(f"  {sm}: status={st2}, urls={len(locs)}, sample_lastmod={lastmods[:2]}")
    all_sitemap_urls.extend(locs)
print(f"Total sitemap URLs: {len(all_sitemap_urls)}")

print("\n=== 3. PROBE NODEBB ROUTES (Normal UA vs Googlebot UA) ===")
routes = [
    "/", "/recent", "/categories", "/popular", "/top", "/unread",
    "/users", "/groups", "/tags", "/search", "/login", "/register",
    "/world", "/composer", "/compose", "/flags", "/notifications",
    "/api/", "/api/recent", "/api/config", "/api/users", "/api/groups",
    "/recent.rss", "/categories.rss", "/popular.rss", "/top.rss",
    "/topic/307", "/topic/1", "/topic/2", "/topic/3", "/topic/10",
    "/post/1", "/post/100", "/post/300", "/post/500",
    "/category/1", "/category/2",
]

for r in routes:
    st_n, h_n, b_n = fetch(r, UA_NORM)
    st_g, h_g, b_g = fetch(r, UA_GBOT)
    loc_n = h_n.get("Location") or h_n.get("location") or ""
    xrob = h_g.get("X-Robots-Tag") or h_g.get("x-robots-tag") or ""
    meta_rob = re.findall(r'<meta[^>]+name=["\']robots["\'][^>]*>', b_g, re.I)
    canon = re.findall(r'<link[^>]+rel=["\']canonical["\'][^>]*>', b_g, re.I)
    print(f"{r:22s} | norm={st_n} gbot={st_g} | loc={loc_n[:45]} | xrob={xrob} | mrob={meta_rob[:1]} | canon={canon[:1]}")

print("\n=== 4. INSPECT LINKS ON HOMEPAGE / ===")
st, hdr, html = fetch("/", UA_GBOT)
hrefs = re.findall(r'href=["\']([^"\']+)["\']', html)
prefixes = Counter()
samples = {}
for h in hrefs:
    if h.startswith("http") and not h.startswith("https://type.vn"):
        p = "EXTERNAL"
    else:
        clean = h.replace("https://type.vn", "")
        parts = clean.strip("/").split("/")
        p = "/" + parts[0] if parts and parts[0] else "/"
    prefixes[p] += 1
    samples.setdefault(p, []).append(h)

for p, cnt in prefixes.most_common(30):
    print(f"  {p:25s}: {cnt:4d}  ex: {samples[p][:2]}")

print("\n=== 5. TEST SAMPLE USER/GROUP/TAG/POST LINKS FROM HOMEPAGE ===")
interesting = []
for key in ["/user", "/groups", "/tags", "/post", "/topic", "/category", "/uid", "/login", "/register", "/search"]:
    if key in samples:
        interesting.extend(samples[key][:2])
for url in list(dict.fromkeys(interesting)):
    st_g, h_g, b_g = fetch(url, UA_GBOT)
    loc_g = h_g.get("Location") or h_g.get("location") or ""
    canon = re.findall(r'<link[^>]+rel=["\']canonical["\'][^>]*href=["\']([^"\']+)', b_g, re.I)
    mrob = re.findall(r'<meta[^>]+name=["\']robots["\'][^>]*content=["\']([^"\']+)', b_g, re.I)
    print(f"  {url[:55]:55s} -> {st_g} loc={loc_g[:35]} canon={canon[:1]} rob={mrob[:1]}")
