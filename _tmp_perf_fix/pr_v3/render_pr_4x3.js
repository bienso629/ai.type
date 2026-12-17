const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const WORK_DIR = '/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/pr_v3';
const BG_PATH = path.join(WORK_DIR, 'hero_bg_4x3.jpg');
const HTML_PATH = path.join(WORK_DIR, 'promo_pr_4x3.html');
const OUT_JPG = path.join(WORK_DIR, 'ai-type-pr-viet-nhanh-video-nhanh-4x3.jpg');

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
    width: 1200px;
    height: 900px;
    overflow: hidden;
    background: #0d121b;
    font-family: "Be Vietnam Pro", "Noto Sans", sans-serif;
    color: #f8fafc;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1200px;
    height: 900px;
    overflow: hidden;
  }
  .bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 80% 54%;
    transform: scale(1.03) translateX(105px);
    filter: contrast(1.06) saturate(1.1);
  }
  .scrim {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(95deg, rgba(11,16,25,0.96) 0%, rgba(11,16,25,0.88) 38%, rgba(11,16,25,0.42) 60%, rgba(11,16,25,0.08) 100%),
      radial-gradient(circle at 12% 18%, rgba(245,158,11,0.12), transparent 44%),
      radial-gradient(circle at 82% 80%, rgba(16,185,129,0.12), transparent 45%);
  }
  .frame-border {
    position: absolute;
    inset: 22px;
    border-radius: 22px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    pointer-events: none;
  }
  .content {
    position: relative;
    z-index: 2;
    width: 635px;
    height: 100%;
    padding: 64px 0 60px 66px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .top-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 9px 18px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: #f8fafc;
  }
  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: linear-gradient(135deg, #fbbf24, #10b981);
    box-shadow: 0 0 12px rgba(251, 191, 36, 0.75);
  }
  .version-tag {
    padding: 8px 14px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.14);
    border: 1px solid rgba(16, 185, 129, 0.35);
    color: #6ee7b7;
    font-size: 13.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  .hero-block {
    margin-top: 8px;
  }
  h1 {
    font-size: 62px;
    line-height: 1.12;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #ffffff;
  }
  .accent-line {
    display: block;
    margin-top: 4px;
    background: linear-gradient(92deg, #fbbf24 0%, #f59e0b 45%, #34d399 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .subtitle {
    margin-top: 20px;
    font-size: 20px;
    line-height: 1.5;
    font-weight: 400;
    color: #cbd5e1;
    max-width: 505px;
  }
  .features {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 28px;
  }
  .feat-item {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 15px 18px;
    border-radius: 14px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.11);
    backdrop-filter: blur(12px);
    max-width: 515px;
  }
  .feat-bar {
    width: 5px;
    height: 36px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .bar-amber { background: linear-gradient(180deg, #fbbf24, #f59e0b); }
  .bar-teal { background: linear-gradient(180deg, #34d399, #10b981); }
  .bar-cyan { background: linear-gradient(180deg, #38bdf8, #818cf8); }
  .feat-text strong {
    display: block;
    font-size: 17.5px;
    font-weight: 700;
    color: #f8fafc;
    margin-bottom: 2px;
  }
  .feat-text span {
    display: block;
    font-size: 14px;
    color: #94a3b8;
    font-weight: 400;
  }
  .cta-row {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .cta-btn {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 16px 28px;
    border-radius: 14px;
    background: linear-gradient(95deg, #f59e0b 0%, #fbbf24 100%);
    color: #0b1019;
    font-size: 18px;
    font-weight: 800;
    letter-spacing: -0.01em;
    white-space: nowrap;
    box-shadow: 0 12px 30px rgba(245, 158, 11, 0.34);
  }
  .cta-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .cta-meta strong {
    font-size: 16px;
    font-weight: 700;
    color: #e2e8f0;
  }
  .cta-meta span {
    font-size: 13.5px;
    color: #94a3b8;
  }
  .bottom-right-badge {
    position: absolute;
    right: 48px;
    bottom: 46px;
    z-index: 3;
    padding: 10px 18px;
    border-radius: 12px;
    background: rgba(11, 16, 25, 0.74);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
    font-size: 15px;
    font-weight: 600;
    color: #e2e8f0;
    letter-spacing: 0.02em;
  }
  .bottom-right-badge b {
    color: #fbbf24;
  }
</style>
</head>
<body>
  <div class="canvas">
    <img class="bg-art" src="data:image/jpeg;base64,${bgB64}" alt="" />
    <div class="scrim"></div>
    <div class="frame-border"></div>

    <div class="content">
      <div class="top-row">
        <div class="brand-pill"><span class="brand-dot"></span>AI TYPE</div>
        <div class="version-tag">TRỢ LÝ SÁNG TẠO NỘI DUNG</div>
      </div>

      <div class="hero-block">
        <h1>
          Viết nhanh
          <span class="accent-line">Làm video nhanh</span>
        </h1>
        <p class="subtitle">
          Biến ý tưởng thành bài viết cuốn hút và video hoàn chỉnh chỉ trong một không gian làm việc.
        </p>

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
      </div>

      <div class="cta-row">
        <div class="cta-btn">Tải miễn phí · ai.type.vn</div>
        <div class="cta-meta">
          <strong>Windows · macOS · Linux</strong>
          <span>Đăng nhập bằng tài khoản type.vn</span>
        </div>
      </div>
    </div>

    <div class="bottom-right-badge">Trải nghiệm từ <b>0đ</b> · Riêng tư ngay trên máy</div>
  </div>
</body>
</html>`;

fs.writeFileSync(HTML_PATH, html, 'utf8');

(async () => {
  const dir = path.join(WORK_DIR, 'cp_pr3');
  fs.rmSync(dir, { recursive: true, force: true });
  const proc = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--remote-debugging-port=9248', '--user-data-dir=' + dir, 'about:blank'
  ], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1400));
  const tabs = await (await fetch('http://127.0.0.1:9248/json')).json();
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file://' + HTML_PATH });
  await new Promise(r => setTimeout(r, 2500));

  const jpg = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
  fs.writeFileSync(OUT_JPG, Buffer.from(jpg.data, 'base64'));

  ws.close();
  proc.kill();
  await new Promise(r => setTimeout(r, 600));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  console.log('RENDERED_PR_4X3:', OUT_JPG, fs.statSync(OUT_JPG).size, 'bytes');
})();
