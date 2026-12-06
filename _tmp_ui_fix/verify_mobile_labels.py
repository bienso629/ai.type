import urllib.request
import re

req = urllib.request.Request("https://type.vn/", headers={"User-Agent": "Mozilla/5.0 Chrome/128.0"})
html = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", "replace")
m = re.search(r'<div class="post-actions.*?</div>', html, re.S)
print("d-none d-md-inline count in post-actions:", len(re.findall(r'd-none d-md-inline">\s*(?:Bình luận|Yêu thích|Đã xem)', html)))
if m:
    print("\nFirst rendered .post-actions:\n", m.group(0))
