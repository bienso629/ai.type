const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const WORK_DIR = '/home/yenai/Documents/Projects/Typing/ai.type/promo_assets';
const BG_PATH = path.join(WORK_DIR, 'hero_bg_9x16.jpg');
const HTML_PATH = path.join(WORK_DIR, 'promo_pr_9x16.html');
const OUT_JPG = path.join(WORK_DIR, 'ai-type-pr-viet-nhanh-video-nhanh-9x16.jpg');
const OUT_PNG = path.join(WORK_DIR, 'ai-type-pr-viet-nhanh-video-nhanh-9x16.png');

const bgB64 = fs.readFileSync(BG_PATH).toString('base64');

const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1080px;
    height: 1920px;
    overflow: hidden;
    background: #0b1019;
    font-family: "Be Vietnam Pro", "Noto Sans", sans-serif;
    color: #f8fafc;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1080px;
    height: 1920px;
    overflow: hidden;
  }
  .bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 48%;
    transform: scale(1.02) translateY(-48px);
    filter: contrast(1.06) saturate(1.1);
  }
  .scrim {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(180deg,
        rgba(11,16,25,0.92) 0%,
        rgba(11,16,25,0.72) 22%,
        rgba(11,16,25,0.06) 35%,
        rgba(11,16,25,0.04) 58%,
        rgba(11,16,25,0.82) 70%,
        rgba(11,16,25,0.97) 100%),
      radial-gradient(circle at 50% 10%, rgba(245,158,11,0.12), transparent 42%),
      radial-gradient(circle at 50% 92%, rgba(16,185,129,0.10), transparent 45%);
  }
  .frame-border {
    position: absolute;
    inset: 28px;
    border-radius: 30px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    pointer-events: none;
  }
  .layout {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 86px 76px 78px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .header-section {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .top-row {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 34px;
  }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 11px;
    padding: 11px 22px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(10px);
    font-size: 20px;
    font-weight: 800;
    letter-spacing: 0.07em;
    color: #f8fafc;
  }
  .brand-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: linear-gradient(135deg, #fbbf24, #10b981);
    box-shadow: 0 0 14px rgba(251, 191, 36, 0.8);
  }
  .tagline-pill {
    padding: 11px 20px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.14);
    border: 1px solid rgba(16, 185, 129, 0.36);
    color: #6ee7b7;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  h1 {
    font-size: 86px;
    line-height: 1.12;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #ffffff;
  }
  .accent-line {
    display: block;
    margin-top: 6px;
    background: linear-gradient(92deg, #fbbf24 0%, #f59e0b 45%, #34d399 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .subtitle {
    margin-top: 26px;
    font-size: 27px;
    line-height: 1.48;
    font-weight: 400;
    color: #cbd5e1;
    max-width: 820px;
  }
  .bottom-section {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .features {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .feat-item {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 22px 26px;
    border-radius: 20px;
    background: rgba(15, 23, 42, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(14px);
  }
  .feat-bar {
    width: 6px;
    height: 48px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .bar-amber { background: linear-gradient(180deg, #fbbf24, #f59e0b); }
  .bar-teal { background: linear-gradient(180deg, #34d399, #10b981); }
  .bar-cyan { background: linear-gradient(180deg, #38bdf8, #818cf8); }
  .feat-text strong {
    display: block;
    font-size: 25px;
    font-weight: 700;
    color: #f8fafc;
    margin-bottom: 4px;
  }
  .feat-text span {
    display: block;
    font-size: 19px;
    color: #94a3b8;
    font-weight: 400;
  }
  .cta-wrap {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  .cta-btn {
    width: 100%;
    text-align: center;
    padding: 24px 36px;
    border-radius: 18px;
    background: linear-gradient(95deg, #f59e0b 0%, #fbbf24 100%);
    color: #0b1019;
    font-size: 29px;
    font-weight: 800;
    letter-spacing: -0.01em;
    box-shadow: 0 16px 38px rgba(245, 158, 11, 0.36);
  }
  .footer-meta {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    font-size: 19px;
    color: #cbd5e1;
    font-weight: 500;
  }
  .footer-meta b {
    color: #fbbf24;
    font-weight: 700;
  }
  .footer-sub {
    font-size: 17px;
    color: #94a3b8;
  }
</style>
</head>
<body>
  <div class="canvas">
    <img class="bg-art" src="data:image/jpeg;base64,${bgB64}" alt="" />
    <div class="scrim"></div>
    <div class="frame-border"></div>

    <div class="layout">
      <div class="header-section">
        <div class="top-row">
          <div class="brand-pill"><span class="brand-dot"></span>AI TYPE</div>
          <div class="tagline-pill">TRỢ LÝ SÁNG TẠO NỘI DUNG</div>
        </div>
        <h1>
          Viết nhanh
          <span class="accent-line">Làm video nhanh</span>
        </h1>
        <p class="subtitle">
          Biến ý tưởng thành bài viết cuốn hút và video hoàn chỉnh chỉ trong một không gian làm việc.
        </p>
      </div>

      <div class="bottom-section">
        <div class="features">
          <div class="feat-item">
            <div class="feat-bar bar-amber"></div>
            <div class="feat-text">
              <strong>Viết bài nhanh đa phong cách</strong>
              <span>Từ ý tưởng, chủ đề hay hình ảnh thành bài viết chỉn chu</span>
            </div>
          </div>
          <div class="feat-item">
            <div class="feat-bar bar-teal"></div>
            <div class="feat-text">
              <strong>Làm video nhanh ngay từ bài viết</strong>
              <span>Chọn nội dung muốn dựng · Tạo nhanh nhiều cảnh liền mạch</span>
            </div>
          </div>
          <div class="feat-item">
            <div class="feat-bar bar-cyan"></div>
            <div class="feat-text">
              <strong>Lồng tiếng, ghép nhạc &amp; phụ đề trọn gói</strong>
              <span>Sẵn khung dọc TikTok, Reels, Shorts và khung ngang YouTube</span>
            </div>
          </div>
        </div>

        <div class="cta-wrap">
          <div class="cta-btn">Tải miễn phí · ai.type.vn</div>
          <div class="footer-meta">
            <span>Windows · macOS · Linux</span>
            <span>·</span>
            <span>Trải nghiệm từ <b>0đ</b></span>
          </div>
          <div class="footer-sub">Đăng nhập nhanh bằng tài khoản type.vn · Riêng tư ngay trên máy</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

fs.writeFileSync(HTML_PATH, html, 'utf8');

(async () => {
  const dir = path.join(WORK_DIR, 'cp_9x16');
  fs.rmSync(dir, { recursive: true, force: true });
  const proc = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--remote-debugging-port=9249', '--user-data-dir=' + dir, 'about:blank'
  ], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1400));
  const tabs = await (await fetch('http://127.0.0.1:9249/json')).json();
  const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 1;
  const send = (method, params = {}) => new Promise((res, rej) => {
    const cid = id++;
    const h = e => {
      const m = JSON.parse(e.data);
      if (m.id === cid) { ws.removeEventListener('message', h); m.error ? rej(m.error) : res(m.result); }
    };
    ws.addEventListener('message', h);
    ws.send(JSON.stringify({ id: cid, method, params }));
  });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file://' + HTML_PATH });
  await new Promise(r => setTimeout(r, 2500));

  const jpg = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
  fs.writeFileSync(OUT_JPG, Buffer.from(jpg.data, 'base64'));
  const png = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT_PNG, Buffer.from(png.data, 'base64'));

  ws.close();
  proc.kill();
  await new Promise(r => setTimeout(r, 600));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  console.log('RENDERED_9X16:', OUT_JPG, fs.statSync(OUT_JPG).size, 'bytes');
})();
