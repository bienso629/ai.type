import urllib.request
import urllib.error
import urllib.parse
import re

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
    req = urllib.request.Request(url, headers={"User-Agent": UA_GBOT, "Cache-Control": "no-cache"})
    try:
        resp = opener.open(req, timeout=15)
        return resp.status, dict(resp.headers), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", errors="replace")
    except Exception as e:
        return -1, {}, str(e)

print("=== 1. ROBOTS.TXT ===")
st, h, body = fetch("/robots.txt")
print(f"Status: {st}")
print(body)

print("=== 2. SITEMAPS ===")
for sm in ["/sitemap/pages.xml", "/sitemap/categories.xml", "/sitemap/topics.1.xml"]:
    st, h, b = fetch(sm)
    locs = re.findall(r"<loc>(.*?)</loc>", b)
    print(f"{sm}: status={st}, count={len(locs)}")
    if sm != "/sitemap/topics.1.xml":
        for l in locs:
            print("  ", l)
    else:
        tids = set(re.findall(r"/topic/(\d+)/", b))
        thin_check = ["167", "166", "266", "159", "303", "164", "205"]
        keep_check = ["309", "307", "105", "93", "14", "15", "22"]
        print("  Thin tids STILL in sitemap (expect []):", [t for t in thin_check if t in tids])
        print("  Rich/reply tids in sitemap (expect all):", [t for t in keep_check if t in tids])

print("\n=== 3. META ROBOTS & X-ROBOTS-TAG CHECKS ===")
_, _, txml = fetch("/sitemap/topics.1.xml")
t_urls = re.findall(r"<loc>(.*?)</loc>", txml)
latest_t = t_urls[-1] if t_urls else BASE + "/topic/309"

# Resolve thin topic 166 and 303 slugs via 307 redirect
def resolve_topic(tid):
    st, h, _ = fetch(f"/topic/{tid}")
    loc = h.get("Location") or h.get("location") or ""
    return loc.split("?")[0] if loc else f"/topic/{tid}"

t166 = resolve_topic(166)
t303 = resolve_topic(303)
t93 = resolve_topic(93)

checks = [
    "/",
    "/recent",
    "/recent?page=2",
    "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng",
    "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng?page=2",
    "/popular",
    "/top",
    "/login",
    "/register",
    "/api/recent",
    "/api/config",
    latest_t,
    t93,
    t166,
    t303,
]
for u in checks:
    st, h, b = fetch(u)
    xrob = h.get("X-Robots-Tag") or h.get("x-robots-tag") or ""
    mrob = re.findall(r'<meta[^>]+name=["\']robots["\'][^>]*content=["\']([^"\']+)', b, re.I)
    mrob2 = re.findall(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]*name=["\']robots["\']', b, re.I)
    robots_meta = mrob or mrob2
    canon = re.findall(r'<link[^>]+rel=["\']canonical["\'][^>]*href=["\']([^"\']+)', b, re.I)
    print(f"{u.replace(BASE,'')[:48]:48s} | {st} | xrob={xrob:18s} | meta={robots_meta} | canon={[c[:35] for c in canon[:1]]}")

print("\n=== 4. 403 /USER/ LINK ELIMINATION & FEED EXCERPT CHECK ===")
for label, path in [("HOME", "/"), ("CAT1", "/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng"), ("TOPIC", latest_t)]:
    st, h, html = fetch(path)
    user_hrefs = re.findall(r'href=["\'][^"\']*/user/[^"\']*["\']', html)
    user_in_jsonld = re.findall(r'"url"\s*:\s*"https://type\.vn/user/[^"]+"', html)
    post_nofollow = re.findall(r'href=["\'][^"\']*/post/\d+["\'][^>]*rel=["\']nofollow["\']', html)
    excerpt_links = re.findall(r'weibo-excerpt-more', html)
    fb_embeds = re.findall(r'weibo-fb-embed', html)
    yt_embeds = re.findall(r'weibo-yt-embed', html)
    imgs = re.findall(r'<img\b[^>]*>', html)
    fp_high = re.findall(r'fetchpriority=["\']high["\']', html)
    print(f"{label:6s} | status={st} | bytes={len(html):6d} | /user/ hrefs={len(user_hrefs)} | jsonld /user/={len(user_in_jsonld)} | /post/ nofollow={len(post_nofollow)} | excerptMore={len(excerpt_links)} | fb={len(fb_embeds)} yt={len(yt_embeds)} imgs={len(imgs)} fpHigh={len(fp_high)}")
