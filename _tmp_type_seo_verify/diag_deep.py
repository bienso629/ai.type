import urllib.request
import urllib.error
import urllib.parse
import re
from collections import Counter

BASE = "https://type.vn"
UA_GBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

opener = urllib.request.build_opener(NoRedirect())

def fetch(path):
    if path.startswith("http"):
        parts = urllib.parse.urlsplit(path)
        url = urllib.parse.urlunsplit((parts.scheme, parts.netloc, urllib.parse.quote(parts.path, safe="/:%"), parts.query, ""))
    else:
        parts = urllib.parse.urlsplit(path)
        url = BASE + urllib.parse.quote(parts.path, safe="/:%") + (("?" + parts.query) if parts.query else "")
    req = urllib.request.Request(url, headers={"User-Agent": UA_GBOT})
    try:
        resp = opener.open(req, timeout=15)
        return resp.status, dict(resp.headers), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", errors="replace")
    except Exception as e:
        return -1, {}, str(e)

print("=== 1. SITEMAP/PAGES.XML & CATEGORIES.XML ===")
for p in ["/sitemap/pages.xml", "/sitemap/categories.xml"]:
    st, _, b = fetch(p)
    print(f"--- {p} ({st}) ---")
    print(b)

print("=== 2. CHECK SAMPLE TOPIC & CATEGORY WITH GOOGLEBOT ===")
_, _, txml = fetch("/sitemap/topics.1.xml")
topic_urls = re.findall(r"<loc>(.*?)</loc>", txml)
print(f"First 3 sitemap topic URLs: {topic_urls[:3]}")
print(f"Last 3 sitemap topic URLs: {topic_urls[-3:]}")

# Check 5 topic URLs (including ?lang=vi, /1, /2, /api/topic/...)
sample_t = topic_urls[-1]
sample_t_path = sample_t.replace(BASE, "")
for u in [
    sample_t,
    sample_t + "/1",
    sample_t + "?lang=vi",
    BASE + "/api" + sample_t_path,
    BASE + "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng",
    BASE + "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng?page=2",
    BASE + "/recent?page=2",
    BASE + "/compose?cid=1",
    BASE + "/topic/1.rss",
    BASE + "/category/1.rss",
    BASE + "/topic/999999",
]:
    st, h, b = fetch(u)
    loc = h.get("Location") or h.get("location") or ""
    canon = re.findall(r'<link[^>]+rel=["\']canonical["\'][^>]*href=["\']([^"\']+)', b, re.I)
    xrob = h.get("X-Robots-Tag") or h.get("x-robots-tag") or ""
    mrob = re.findall(r'<meta[^>]+name=["\']robots["\'][^>]*content=["\']([^"\']+)', b, re.I)
    print(f"{u.replace(BASE,'')[:55]:55s} -> {st} | loc={loc[:35]} | canon={canon[:1]} | xrob={xrob} mrob={mrob}")

print("\n=== 3. ALL INTERNAL LINKS ON A TOPIC PAGE & CATEGORY PAGE ===")
for label, url in [("TOPIC", sample_t), ("CATEGORY", BASE + "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng")]:
    st, h, html = fetch(url)
    hrefs = re.findall(r'href=["\']([^"\']+)["\']', html)
    # check compose / admin / reset / post / user / tags / rss / api / lang=
    interesting = Counter()
    ex = {}
    for hr in hrefs:
        if any(k in hr for k in ["/compose", "/admin", "/reset", "/user/", "/post/", "/tags/", ".rss", "/api/", "lang=", "/login", "/register", "?page="]):
            key = re.sub(r'\d+', ':N', hr.split('?')[0]) + ('?' + hr.split('?')[1].split('=')[0] if '?' in hr else '')
            interesting[key] += 1
            ex.setdefault(key, hr)
    print(f"--- {label} ({st}) interesting hrefs ---")
    for k, c in interesting.most_common(25):
        print(f"  {k[:55]:55s}: {c:3d}  ex: {ex[k][:70]}")
    # check <link rel="alternate">
    alts = re.findall(r'<link[^>]+rel=["\']alternate["\'][^>]*>', html, re.I)
    print(f"  rel=alternate tags: {alts[:5]}")

print("\n=== 4. FEED CONTENT LENGTH VS FULL TOPIC CONTENT LENGTH ===")
_, _, home_html = fetch("/")
# Extract weibo-post-content blocks on homepage
cards = re.findall(r'class=["\'][^"\']*weibo-post-content[^"\']*["\'][^>]*>(.*?)</div>', home_html, re.S)
print(f"Homepage weibo-post-content blocks found: {len(cards)}")
# Better: check topic/309 text length on homepage vs on /topic/309
_, _, t309_html = fetch(sample_t)
# Check how many words of sample_t title/body appear on homepage
body_m = re.search(r'<div class="content"[^>]*>(.*?)</div>', t309_html, re.S)
t309_text = re.sub(r'<[^>]+>', ' ', body_m.group(1)).strip() if body_m else ""
print(f"Sample topic ({sample_t_path[:40]}) body chars: {len(t309_text)}, words: {len(t309_text.split())}")
# Check if first 300 chars appear verbatim in homepage HTML
home_plain = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', home_html))
t309_plain = re.sub(r'\s+', ' ', t309_text)
snippet = t309_plain[:250]
print(f"First 250 chars of topic present verbatim on Homepage /: {snippet in home_plain if snippet else False}")
snippet_end = t309_plain[-200:]
print(f"Last 200 chars of topic present verbatim on Homepage /: {snippet_end in home_plain if snippet_end else False}")
print(f"Homepage total HTML size: {len(home_html)} bytes")

print("\n=== 5. CHECK IF OLD WORDPRESS/PHP OR OTHER PATHS REDIRECT/404 ===")
# Check nginx / cloudflare? Just check a few common NodeBB paths that might be blocked by robots.txt
for p in ["/compose", "/reset", "/reset/", "/admin", "/admin/", "/user/admin/posts", "/user/admin/topics", "/groups/administrators", "/tags/ai"]:
    st, h, b = fetch(p)
    print(f"  {p:25s} -> {st} loc={h.get('Location') or h.get('location') or ''}")
