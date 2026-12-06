import urllib.request
import urllib.error
import re
import os

UA_FB = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
OUT_DIR = "/home/yenai/Documents/Projects/Typing/ai.type/_tmp_video_og"

def fetch(url, ua=UA_FB):
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Cache-Control": "no-cache"})
    resp = urllib.request.urlopen(req, timeout=15)
    return resp.status, dict(resp.headers), resp.read()

test_topics = [
    (309, "FB Reel 9:16 (user screenshot)"),
    (308, "FB Reel 9:16 (books)"),
    (145, "FB Watch"),
    (155, "YouTube 16:9"),
    (138, "YouTube 16:9"),
    (307, "Article with inline image (must keep inline image)"),
    (163, "Text-only post (must NOT show profileavatar)"),
]

for tid, desc in test_topics:
    try:
        st, hdr, raw = fetch(f"https://type.vn/topic/{tid}")
        html = raw.decode("utf-8", "replace")
        og_imgs = re.findall(r'<meta[^>]+property=["\']og:image["\'][^>]*content=["\']([^"\']+)', html, re.I)
        og_w = re.findall(r'<meta[^>]+property=["\']og:image:width["\'][^>]*content=["\']([^"\']+)', html, re.I)
        og_h = re.findall(r'<meta[^>]+property=["\']og:image:height["\'][^>]*content=["\']([^"\']+)', html, re.I)
        og_t = re.findall(r'<meta[^>]+property=["\']og:image:type["\'][^>]*content=["\']([^"\']+)', html, re.I)
        tw_img = re.findall(r'<meta[^>]+name=["\']twitter:image["\'][^>]*content=["\']([^"\']+)', html, re.I)
        has_avatar = any("profileavatar" in u for u in og_imgs + tw_img)
        print(f"=== tid={tid} ({desc}) ===")
        print(f"  og:image     : {og_imgs}")
        print(f"  og:w x h/type: {og_w} x {og_h} / {og_t}")
        print(f"  twitter:image: {tw_img}")
        print(f"  hasAvatar    : {has_avatar}")
        if og_imgs:
            img_st, img_hdr, img_bytes = fetch(og_imgs[0])
            print(f"  IMG fetch    : HTTP {img_st}, type={img_hdr.get('Content-Type')}, bytes={len(img_bytes)}")
            if tid in (309, 308, 155):
                save_path = os.path.join(OUT_DIR, f"live_og_topic_{tid}.jpg")
                with open(save_path, "wb") as fp:
                    fp.write(img_bytes)
                print(f"  Saved preview: {save_path}")
    except Exception as e:
        print(f"=== tid={tid} ERROR: {e} ===")
