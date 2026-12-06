const { spawn } = require('child_process');
const http = require('http');
const PORT = 9247;
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_css', 'about:blank'
  ], { stdio: 'ignore' });
  let wsUrl;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try { const t = await getJson(`http://127.0.0.1:${PORT}/json`); const p = t.find(x => x.type === 'page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch (e) {}
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
  const send = (method, params) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params: params || {} })); return new Promise((resolve, reject) => pend.set(id, { resolve, reject })); };

  await send('Page.enable'); await send('Runtime.enable');
  for (const vp of [{ name: 'MOBILE', w: 412, h: 823, mob: true }, { name: 'DESKTOP', w: 1440, h: 950, mob: false }]) {
    await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: vp.mob });
    await send('Page.navigate', { url: 'https://type.vn/' });
    await new Promise(r => setTimeout(r, 2500));
    const r = await send('Runtime.evaluate', {
      expression: `JSON.stringify((() => {
        const sels = ['body', '.layout-container', '.sidebar-left', '#panel', '.weibo-top-tabs', '.weibo-header-logo', '#content', '.row', '.recent .col-lg-8, .topics-list, ul.topic-list', 'li.weibo-post', '.weibo-post .card-body', '.weibo-post-author', '.weibo-post-author .avatar', '.weibo-post-author h5', '.weibo-post .post-content', '.weibo-fb-embed.fb-vertical', '.weibo-video-facade', '.post-actions', '.bottombar', '.sidebar-right, [data-widget-area="sidebar"]'];
        const out = {};
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const cs = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          out[s] = {
            rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
            disp: cs.display, pos: cs.position, bg: cs.backgroundColor, color: cs.color,
            pad: cs.padding, mar: cs.margin, font: cs.fontSize + ' ' + cs.fontWeight + ' ' + cs.lineHeight,
            maxW: cs.maxWidth, maxH: cs.maxHeight, float: cs.float, br: cs.borderRadius
          };
        }
        return out;
      })())`,
      returnByValue: true,
    });
    console.log(`\n=== ${vp.name} (${vp.w}x${vp.h}) ===`);
    const obj = JSON.parse(r.result.value);
    for (const [k, v] of Object.entries(obj)) console.log(`  ${k}: ${JSON.stringify(v)}`);
  }
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
