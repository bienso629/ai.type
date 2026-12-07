import os
import subprocess
import tempfile
from PIL import Image

OUT_DIR = "/home/yenai/Documents/Projects/Typing/ai.type/website-sync/dot-1/thumbs"

BASE_CSS = """
@import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@500;600;700;800&display=swap');
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1024px;
  height: 1024px;
  overflow: hidden;
  font-family: 'Be Vietnam Pro', 'Noto Sans', sans-serif;
  -webkit-font-smoothing: antialiased;
}
.canvas {
  width: 1024px;
  height: 1024px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 92px 72px 64px;
  position: relative;
}
.art {
  width: 620px;
  height: 500px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}
.copy {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  margin-top: 8px;
}
h1 {
  font-size: 62px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.1;
}
.sub {
  font-size: 40px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.25;
}
.footer {
  font-size: 30px;
  font-weight: 500;
  letter-spacing: 0.01em;
  margin-top: 22px;
}
"""

CARDS = [
    {
        "file": "thumb_3793_cai_dat_ai_type.jpg",
        "bg": "linear-gradient(145deg, #eef2ff 0%, #e0e7ff 52%, #ddd6fe 100%)",
        "title": "CÀI ĐẶT AI TYPE",
        "title_color": "#0f172a",
        "sub": "Windows · macOS · Ubuntu",
        "sub_color": "#4f46e5",
        "footer": "ai.type.vn",
        "footer_color": "#64748b",
        "art": """
        <svg width="580" height="460" viewBox="0 0 580 460" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <filter id="sh1" x="-20%" y="-20%" width="140%" height="150%">
              <feDropShadow dx="0" dy="22" stdDeviation="24" flood-color="#312e81" flood-opacity="0.13"/>
            </filter>
            <filter id="sh2" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#4f46e5" flood-opacity="0.22"/>
            </filter>
            <linearGradient id="gIndigo" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#6366f1"/>
              <stop offset="100%" stop-color="#4338ca"/>
            </linearGradient>
            <linearGradient id="gMint" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#10b981"/>
              <stop offset="100%" stop-color="#059669"/>
            </linearGradient>
          </defs>
          <!-- Main floating desktop card -->
          <g filter="url(#sh1)">
            <rect x="82" y="64" width="416" height="310" rx="32" fill="#ffffff"/>
            <!-- Window top bar -->
            <circle cx="122" cy="100" r="7" fill="#fca5a5"/>
            <circle cx="146" cy="100" r="7" fill="#fcd34d"/>
            <circle cx="170" cy="100" r="7" fill="#6ee7b7"/>
            <rect x="114" y="130" width="352" height="1" fill="#e2e8f0"/>
            <!-- Center download/auto-update emblem -->
            <circle cx="290" cy="236" r="66" fill="#eef2ff"/>
            <circle cx="290" cy="236" r="46" fill="url(#gIndigo)"/>
            <!-- Download arrow -->
            <path d="M290 212V252M290 252L274 236M290 252L306 236" stroke="#ffffff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M270 264H310" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round"/>
            <!-- OS pills row inside card -->
            <rect x="124" y="324" width="96" height="26" rx="13" fill="#eff6ff"/>
            <rect x="148" y="334" width="48" height="6" rx="3" fill="#60a5fa"/>
            <rect x="242" y="324" width="96" height="26" rx="13" fill="#f5f3ff"/>
            <rect x="266" y="334" width="48" height="6" rx="3" fill="#8b5cf6"/>
            <rect x="360" y="324" width="96" height="26" rx="13" fill="#ecfdf5"/>
            <rect x="384" y="334" width="48" height="6" rx="3" fill="#34d399"/>
          </g>
          <!-- Floating auto-update badge top-right -->
          <g filter="url(#sh2)">
            <circle cx="486" cy="86" r="44" fill="url(#gMint)"/>
            <path d="M472 82C474 73 482 68 491 70C498 71 503 76 504 82" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>
            <path d="M500 90C498 99 490 104 481 102C474 101 469 96 468 90" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>
            <path d="M506 74L505 84L495 82" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M466 98L467 88L477 90" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        </svg>
        """,
    },
    {
        "file": "thumb_3796_he_thong_3_tang_ai.jpg",
        "bg": "linear-gradient(145deg, #eff6ff 0%, #ede9fe 52%, #e0e7ff 100%)",
        "title": "HỆ THỐNG 3 TẦNG AI",
        "title_color": "#0f172a",
        "sub": "Mì Tôm AI · AI Agent · Gemini",
        "sub_color": "#6d28d9",
        "footer": "ai.type.vn",
        "footer_color": "#64748b",
        "art": """
        <svg width="580" height="460" viewBox="0 0 580 460" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <filter id="s3" x="-20%" y="-20%" width="140%" height="150%">
              <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#4c1d95" flood-opacity="0.14"/>
            </filter>
            <linearGradient id="tier1" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#8b5cf6"/>
              <stop offset="100%" stop-color="#6d28d9"/>
            </linearGradient>
            <linearGradient id="tier2" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#3b82f6"/>
              <stop offset="100%" stop-color="#2563eb"/>
            </linearGradient>
            <linearGradient id="tier3" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#14b8a6"/>
              <stop offset="100%" stop-color="#0d9488"/>
            </linearGradient>
          </defs>
          <!-- Vertical connector beam -->
          <line x1="290" y1="115" x2="290" y2="355" stroke="#c4b5fd" stroke-width="6" stroke-dasharray="10 10"/>
          <!-- Tier 3 (Bottom) -->
          <g filter="url(#s3)">
            <rect x="92" y="302" width="396" height="92" rx="26" fill="#ffffff"/>
            <rect x="118" y="324" width="48" height="48" rx="14" fill="url(#tier3)"/>
            <path d="M142 336L145 345L154 348L145 351L142 360L139 351L130 348L139 345L142 336Z" fill="#ffffff"/>
            <rect x="188" y="334" width="160" height="12" rx="6" fill="#0d9488" fill-opacity="0.22"/>
            <rect x="188" y="355" width="248" height="9" rx="4.5" fill="#e2e8f0"/>
          </g>
          <!-- Tier 2 (Middle) -->
          <g filter="url(#s3)">
            <rect x="112" y="182" width="356" height="92" rx="26" fill="#ffffff"/>
            <rect x="138" y="204" width="48" height="48" rx="14" fill="url(#tier2)"/>
            <circle cx="162" cy="228" r="11" stroke="#ffffff" stroke-width="4.5"/>
            <circle cx="162" cy="228" r="3.5" fill="#ffffff"/>
            <rect x="208" y="214" width="146" height="12" rx="6" fill="#2563eb" fill-opacity="0.22"/>
            <rect x="208" y="235" width="214" height="9" rx="4.5" fill="#e2e8f0"/>
          </g>
          <!-- Tier 1 (Top) -->
          <g filter="url(#s3)">
            <rect x="132" y="62" width="316" height="92" rx="26" fill="#ffffff"/>
            <rect x="158" y="84" width="48" height="48" rx="14" fill="url(#tier1)"/>
            <path d="M185 95L173 111H182L179 123L191 107H182L185 95Z" fill="#ffffff"/>
            <rect x="228" y="94" width="136" height="12" rx="6" fill="#7c3aed" fill-opacity="0.25"/>
            <rect x="228" y="115" width="176" height="9" rx="4.5" fill="#e2e8f0"/>
          </g>
        </svg>
        """,
    },
    {
        "file": "thumb_3797_luu_cuc_bo_sao_luu.jpg",
        "bg": "linear-gradient(145deg, #ecfdf5 0%, #d1fae5 50%, #ccfbf1 100%)",
        "title": "LƯU CỤC BỘ & SAO LƯU",
        "title_color": "#064e3b",
        "sub": "Chủ động dữ liệu an toàn",
        "sub_color": "#0f766e",
        "footer": "ai.type.vn",
        "footer_color": "#475569",
        "art": """
        <svg width="580" height="460" viewBox="0 0 580 460" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <filter id="st1" x="-20%" y="-20%" width="140%" height="150%">
              <feDropShadow dx="0" dy="22" stdDeviation="24" flood-color="#065f46" flood-opacity="0.14"/>
            </filter>
            <filter id="st2" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#0d9488" flood-opacity="0.24"/>
            </filter>
            <linearGradient id="gTeal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#14b8a6"/>
              <stop offset="100%" stop-color="#0f766e"/>
            </linearGradient>
            <linearGradient id="gEm" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#10b981"/>
              <stop offset="100%" stop-color="#047857"/>
            </linearGradient>
          </defs>
          <!-- Local SSD / Database card -->
          <g filter="url(#st1)">
            <rect x="96" y="76" width="388" height="304" rx="34" fill="#ffffff"/>
            <!-- Stacked database discs -->
            <ellipse cx="290" cy="176" rx="88" ry="28" fill="#ccfbf1"/>
            <path d="M202 176V224C202 239.5 241.4 252 290 252C338.6 252 378 239.5 378 224V176" fill="#14b8a6" fill-opacity="0.22"/>
            <ellipse cx="290" cy="176" rx="88" ry="28" fill="url(#gTeal)"/>
            <path d="M202 224V272C202 287.5 241.4 300 290 300C338.6 300 378 287.5 378 272V224" stroke="#0f766e" stroke-width="6" fill="#f0fdfa"/>
            <path d="M202 224C202 239.5 241.4 252 290 252C338.6 252 378 239.5 378 224" stroke="#0f766e" stroke-width="6"/>
            <!-- Status bars -->
            <rect x="176" y="330" width="228" height="12" rx="6" fill="#d1fae5"/>
            <rect x="176" y="330" width="152" height="12" rx="6" fill="#10b981"/>
          </g>
          <!-- Security shield floating badge -->
          <g filter="url(#st2)">
            <circle cx="472" cy="94" r="46" fill="url(#gEm)"/>
            <path d="M472 68L492 76V93C492 106 483.5 116.5 472 120C460.5 116.5 452 106 452 93V76L472 68Z" fill="#ffffff" fill-opacity="0.2" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"/>
            <path d="M463 94L470 101L483 87" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        </svg>
        """,
    },
]

os.makedirs(OUT_DIR, exist_ok=True)

for c in CARDS:
    html = f"""<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><style>{BASE_CSS}</style></head>
<body>
  <div class="canvas" style="background: {c['bg']};">
    <div class="art">{c['art']}</div>
    <div class="copy">
      <h1 style="color: {c['title_color']};">{c['title']}</h1>
      <div class="sub" style="color: {c['sub_color']};">{c['sub']}</div>
      <div class="footer" style="color: {c['footer_color']};">{c['footer']}</div>
    </div>
  </div>
</body>
</html>"""
    html_path = os.path.join(OUT_DIR, c["file"].replace(".jpg", ".html"))
    png_path = os.path.join(OUT_DIR, c["file"].replace(".jpg", ".png"))
    jpg_path = os.path.join(OUT_DIR, c["file"])
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html)
    subprocess.run([
        "google-chrome", "--headless=new", "--disable-gpu", "--no-sandbox",
        "--window-size=1024,1024", "--virtual-time-budget=4000",
        "--hide-scrollbars", f"--screenshot={png_path}", f"file://{html_path}"
    ], check=True)
    im = Image.open(png_path).convert("RGB")
    im = im.resize((1024, 1024), Image.LANCZOS)
    im.save(jpg_path, "JPEG", quality=94, optimize=True)
    os.remove(png_path)
    os.remove(html_path)
    print(f"Rendered {jpg_path}: {im.size}")
