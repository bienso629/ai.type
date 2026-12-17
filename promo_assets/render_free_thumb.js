const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const WORK_DIR = '/home/yenai/Documents/Projects/Typing/ai.type/promo_assets';
const BG_PATH = path.join(WORK_DIR, 'free_thumb_bg.jpg');
const HTML_PATH = path.join(WORK_DIR, 'free_thumb.html');
const OUT_JPG = path.join(WORK_DIR, 'ai-type-free-tier-thumb.jpg');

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
    height: 675px;
    overflow: hidden;
    background: #0b1019;
    font-family: "Be Vietnam Pro", "Noto Sans", sans-serif;
    color: #f8fafc;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1200px;
    height: 675px;
    overflow: hidden;
  }
  .bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right center;
    transform: scale(1.02) translateX(28px);
    filter: contrast(1.06) saturate(1.1);
  }
  .scrim {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(95deg, rgba(11,16,25,0.96) 0%, rgba(11,16,25,0.86) 44%, rgba(11,16,25,0.22) 64%, rgba(11,16,25,0.04) 100%),
      radial-gradient(circle at 14% 20%, rgba(245,158,11,0.12), transparent 44%),
      radial-gradient(circle at 82% 82%, rgba(16,185,129,0.12), transparent 45%);
  }
  .frame-border {
    position: absolute;
    inset: 18px;
    border-radius: 18px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    pointer-events: none;
  }
  .content {
    position: relative;
    z-index: 2;
    width: 650px;
    height: 100%;
    padding: 46px 0 44px 56px;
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
    gap: 9px;
    padding: 8px 16px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(255, 255, 255, 0.15);
    backdrop-filter: blur(10px);
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: #f8fafc;
  }
  .brand-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: linear-gradient(135deg, #fbbf24, #10b981);
    box-shadow: 0 0 12px rgba(251, 191, 36, 0.8);
  }
  .free-pill {
    padding: 8px 15px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.16);
    border: 1px solid rgba(16, 185, 129, 0.4);
    color: #6ee7b7;
    font-size: 13.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  h1 {
    font-size: 52px;
    line-height: 1.14;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #ffffff;
    margin-top: 8px;
  }
  .accent-line {
    display: block;
    margin-top: 2px;
    background: linear-gradient(92deg, #fbbf24 0%, #f59e0b 45%, #34d399 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .features {
    display: flex;
    flex-direction: column;
    gap: 11px;
    margin-top: 20px;
  }
  .feat-item {
    display: flex;
    align-items: center;
    gap: 13px;
    padding: 12px 17px;
    border-radius: 13px;
    background: rgba(15, 23, 42, 0.74);
    border: 1px solid rgba(255, 255, 255, 0.11);
    backdrop-filter: blur(12px);
    max-width: 535px;
  }
  .feat-bar {
    width: 5px;
    height: 24px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .bar-amber { background: linear-gradient(180deg, #fbbf24, #f59e0b); }
  .bar-teal { background: linear-gradient(180deg, #34d399, #10b981); }
  .bar-cyan { background: linear-gradient(180deg, #38bdf8, #818cf8); }
  .feat-item span {
    font-size: 17px;
    font-weight: 600;
    color: #f1f5f9;
    white-space: nowrap;
  }
  .cta-row {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .cta-btn {
    display: inline-flex;
    align-items: center;
    padding: 14px 24px;
    border-radius: 13px;
    background: linear-gradient(95deg, #f59e0b 0%, #fbbf24 100%);
    color: #0b1019;
    font-size: 17.5px;
    font-weight: 800;
    letter-spacing: -0.01em;
    white-space: nowrap;
    box-shadow: 0 10px 26px rgba(245, 158, 11, 0.34);
  }
  .cta-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .cta-meta strong {
    font-size: 15px;
    font-weight: 700;
    color: #e2e8f0;
  }
  .cta-meta span {
    font-size: 13px;
    color: #94a3b8;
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
        <div class="free-pill">GÓI MIỄN PHÍ · 0 ĐỒNG</div>
      </div>

      <div>
        <h1>
          Tài khoản miễn phí
          <span class="accent-line">Làm được những gì?</span>
        </h1>

        <div class="features">
          <div class="feat-item">
            <div class="feat-bar bar-amber"></div>
            <span>Viết bài mượt mà &amp; Từ điển đồng nghĩa</span>
          </div>
          <div class="feat-item">
            <div class="feat-bar bar-teal"></div>
            <span>Tạo, sửa ảnh minh họa &amp; Trợ lý trò chuyện</span>
          </div>
          <div class="feat-item">
            <div class="feat-bar bar-cyan"></div>
            <span>Quản lý kho bài viết &amp; Theo dõi hiệu quả</span>
          </div>
        </div>
      </div>

      <div class="cta-row">
        <div class="cta-btn">Tải miễn phí · ai.type.vn</div>
        <div class="cta-meta">
          <strong>Windows · macOS · Linux</strong>
          <span>Dùng ngay bằng tài khoản type.vn</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

fs.writeFileSync(HTML_PATH, html, 'utf8');

(async () => {
  const dir = path.join(WORK_DIR, 'cp_ft');
  fs.rmSync(dir, { recursive: true, force: true });
  const proc = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--remote-debugging-port=9250', '--user-data-dir=' + dir, 'about:blank'
  ], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1400));
  const tabs = await (await fetch('http://127.0.0.1:9250/json')).json();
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 675, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file://' + HTML_PATH });
  await new Promise(r => setTimeout(r, 2500));

  const jpg = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
  fs.writeFileSync(OUT_JPG, Buffer.from(jpg.data, 'base64'));

  ws.close();
  proc.kill();
  await new Promise(r => setTimeout(r, 600));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  console.log('RENDERED_FREE_THUMB:', OUT_JPG, fs.statSync(OUT_JPG).size, 'bytes');
})();
