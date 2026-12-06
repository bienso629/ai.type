import urllib.request
import urllib.parse
import re

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"

# 1. Fetch topic/309 and topic/308 from type.vn to get exact iframe src & current og:image
for tid in [309, 308]:
    req = urllib.request.Request(f"https://type.vn/topic/{tid}", headers={"User-Agent": UA})
    resp = urllib.request.urlopen(req, timeout=15)
    html = resp.read().decode("utf-8", "replace")
    og_imgs = re.findall(r'<meta[^>]+property=["\']og:image["\'][^>]*content=["\']([^"\']+)', html, re.I)
    iframes = re.findall(r'<iframe[^>]+src=["\']([^"\']+)', html, re.I)
    print(f"=== TOPIC {tid} ===")
    print("  Current og:image:", og_imgs)
    print("  Iframes:", iframes)

    for src in iframes:
        if "facebook.com/plugins/video.php" in src:
            src_clean = src.replace("&amp;", "&")
            print("  Testing FB plugin HTML fetch...")
            try:
                r2 = urllib.request.urlopen(urllib.request.Request(src_clean, headers={
                    "User-Agent": UA,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
                }), timeout=15)
                fb_html = r2.read().decode("utf-8", "replace")
                # Look for scontent / fbcdn image URLs in the plugin HTML
                imgs = re.findall(r'https?:\\?/\\?/scontent[^"\'\\\s<>]+\.(?:jpg|jpeg|png|webp)[^"\'\\\s<>]*', fb_html, re.I)
                imgs = [u.replace("\\/", "/").replace("&amp;", "&") for u in imgs]
                # deduplicate
                uniq = list(dict.fromkeys(imgs))
                print(f"  FB plugin status={r2.status}, html_len={len(fb_html)}, fbcdn imgs found={len(uniq)}")
                for u in uniq[:3]:
                    print("    IMG:", u[:140])
                # Also test downloading the first image to check HTTP 200 & dimensions!
                if uniq:
                    r3 = urllib.request.urlopen(urllib.request.Request(uniq[0], headers={"User-Agent": UA}), timeout=15)
                    data = r3.read()
                    print(f"    Download test: status={r3.status}, content-type={r3.headers.get('Content-Type')}, bytes={len(data)}")
            except Exception as e:
                print("  FB plugin fetch error:", e)
