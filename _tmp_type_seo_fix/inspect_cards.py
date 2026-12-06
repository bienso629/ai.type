import urllib.request
import re

UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
html = urllib.request.urlopen(urllib.request.Request("https://type.vn/", headers={"User-Agent": UA}), timeout=15).read().decode("utf-8", "replace")

cards = re.findall(r'<li component="category/topic"[^>]*data-tid="(\d+)"[^>]*>(.*?)</li>', html, re.S)
print(f"Total feed cards on /: {len(cards)}")
for idx, (tid, body) in enumerate(cards[:6]):
    pc = re.search(r'<div class="post-content[^>]*>(.*?)</div>\s*<div class="post-actions', body, re.S)
    content = pc.group(1) if pc else ""
    plain = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', content)).strip()
    imgs = re.findall(r'<img\b[^>]*>', content)
    has_more = 'weibo-excerpt-more' in content
    has_fb = 'weibo-fb-embed' in content
    has_yt = 'weibo-yt-embed' in content
    has_fphigh = 'fetchpriority="high"' in body
    print(f"Card #{idx} tid={tid}: chars={len(plain)}, imgs={len(imgs)}, more={has_more}, fb={has_fb}, yt={has_yt}, fpHigh={has_fphigh}")
    print(f"   preview: {plain[:160]}")

print("\n--- Check excerptMore count inside <ul component=\"category\"> vs entire HTML ---")
ul_m = re.search(r'<ul component="category"[^>]*>(.*?)</ul>', html, re.S)
ul_html = ul_m.group(1) if ul_m else ""
print("excerptMore inside <ul>:", ul_html.count("weibo-excerpt-more"))
print("excerptMore in whole HTML:", html.count("weibo-excerpt-more"))

print("\n--- Check the 1 remaining /user/ href on /topic/309 ---")
t_html = urllib.request.urlopen(urllib.request.Request("https://type.vn/topic/309/t%E1%BB%95-ch%E1%BB%A9c-tr%C3%B2-ch%C6%A1i-v%E1%BA%ADn-%C4%91%E1%BB%99ng-c%C3%B9ng-con-t%E1%BA%A1i-nh%C3%A0-gi%C3%BAp-r%C3%A8n-luy%E1%BB%87n-ph%E1%BA%A3n-x%E1%BA%A1-v%C3%A0-g%E1%BA%AFn-k%E1%BA%BFt-gia-%C4%91%C3%ACnh", headers={"User-Agent": UA}), timeout=15).read().decode("utf-8", "replace")
for m in re.finditer(r'.{0,80}/user/[^"\'\s<>]+.{0,60}', t_html):
    print("  MATCH:", m.group(0).strip())
