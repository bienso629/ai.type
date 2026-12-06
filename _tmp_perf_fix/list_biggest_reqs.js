const { spawn } = require('child_process');
const http = require('http');
const PORT = 9242;
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_list', 'about:blank'
  ], { stdio: 'ignore' });
  let wsUrl;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try { const t = await getJson(`http://127.0.0.1:${PORT}/json`); const p = t.find(x => x.type === 'page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch (e) {}
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map(); const reqs = new Map(); const finished = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method === 'Network.requestWillBeSent') reqs.set(m.params.requestId, { url: m.params.request.url, type: m.params.type, ts: m.params.timestamp });
    else if (m.method === 'Network.loadingFinished') {
      const r = reqs.get(m.params.requestId);
      if (r) finished.push({ url: r.url, type: r.type, kb: (m.params.encodedDataLength || 0) / 1024, ts: m.params.timestamp });
    }
  };
  const send = (method, params) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params: params || {} })); return new Promise((resolve, reject) => pend.set(id, { resolve, reject })); };
  await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true });
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 9000));

  const t0 = finished.length ? finished[0].ts : 0;
  finished.sort((a, b) => b.kb - a.kb);
  console.log(`Total requests: ${finished.length}, Total KB: ${finished.reduce((s, x) => s + x.kb, 0).toFixed(1)}`);
  console.log('=== TOP 25 BIGGEST REQUESTS ON https://type.vn/ (Mobile 412px) ===');
  for (const x of finished.slice(0, 25)) {
    console.log(`  ${x.kb.toFixed(1).padStart(7)} KB | t=+${((x.ts - t0)*1000).toFixed(0).padStart(5)}ms | ${x.type.padEnd(10)} | ${x.url.slice(0, 100)}`);
  }
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
