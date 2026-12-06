const { spawn } = require('child_process');
const http = require('http');
const PORT = 9250;
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_cls', 'about:blank'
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

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  for (const vp of [{ name: 'MOBILE', w: 412, h: 823, mob: true }, { name: 'DESKTOP', w: 1440, h: 950, mob: false }]) {
    await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: vp.mob });
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__shifts = [];
        new PerformanceObserver(l => {
          for (const e of l.getEntries()) {
            if (!e.hadRecentInput && e.value > 0.0005) {
              window.__shifts.push({
                t: Math.round(e.startTime),
                v: Number(e.value.toFixed(4)),
                sources: (e.sources || []).map(s => ({
                  node: s.node ? (s.node.tagName + '#' + (s.node.id||'') + '.' + (s.node.className||'').toString().slice(0,45)) : 'null',
                  prev: s.previousRect ? [Math.round(s.previousRect.x), Math.round(s.previousRect.y), Math.round(s.previousRect.width), Math.round(s.previousRect.height)] : null,
                  curr: s.currentRect ? [Math.round(s.currentRect.x), Math.round(s.currentRect.y), Math.round(s.currentRect.width), Math.round(s.currentRect.height)] : null,
                }))
              });
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      `,
    });
    await send('Page.navigate', { url: 'https://type.vn/' });
    await new Promise(r => setTimeout(r, 3500));
    const r = await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__shifts)', returnByValue: true });
    console.log(`\n=== ${vp.name} SHIFTS ===`);
    for (const s of JSON.parse(r.result.value)) console.log(' ', JSON.stringify(s));
  }
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
