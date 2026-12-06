import urllib.request
import re

html = urllib.request.urlopen("https://type.vn/", timeout=15).read().decode("utf-8", "replace")
print("Old 'Đọc bài' count:", html.count("Đọc bài"))
print("New 'Bình luận' count:", html.count("Bình luận"))
print("New 'fa-comment' count:", html.count("fa-comment"))
print("Old 'fa-reply' in post-actions:", len(re.findall(r'weibo-reply-action.*?fa-reply', html, re.S)))
m = re.search(r'<div class="post-actions.*?</div>', html, re.S)
if m:
    print("\nSample rendered .post-actions:\n", m.group(0))
