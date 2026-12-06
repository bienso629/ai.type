const { spawn } = require('child_process');
const http = require('http');

const PORT = 9245;
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_cpu', 'about:blank'
  ], { stdio: 'ignore' });
  let wsUrl;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try { const t = await getJson(`http://127.0.0.1:${PORT}/json`); const p = t.find(x => x.type === 'page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch (e) {}
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  };
  const send = (method, params) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params: params || {} })); return new Promise((resolve, reject) => pend.set(id, { resolve, reject })); };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Profiler.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Profiler.start');

  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 7000));

  const { profile } = await send('Profiler.stop');

  // Aggregate self-time by script URL + function name
  const nodes = new Map();
  for (const n of profile.nodes) nodes.set(n.id, n);
  const byUrl = {};
  const byFn = {};
  const samples = profile.samples || [];
  const deltas = profile.timeDeltas || [];
  for (let i = 0; i < samples.length; i++) {
    const n = nodes.get(samples[i]);
    const dt = (deltas[i] || 0) / 1000; // ms
    if (!n || !n.callFrame) continue;
    const cf = n.callFrame;
    const url = cf.url || '(native/idle)';
    if (cf.functionName === '(idle)' || cf.functionName === '(program)') continue;
    byUrl[url] = (byUrl[url] || 0) + dt;
    const key = `${cf.functionName || '(anon)'} @ ${(url.split('/').pop() || url).slice(0, 40)}:${cf.lineNumber}`;
    byFn[key] = (byFn[key] || 0) + dt;
  }

  console.log('=== TOP CPU TIME BY SCRIPT (4x Mobile CPU) ===');
  for (const [u, ms] of Object.entries(byUrl).sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`  ${ms.toFixed(0).padStart(6)} ms | ${u.slice(0, 100)}`);
  }
  console.log('\n=== TOP 15 HOT FUNCTIONS ===');
  for (const [fn, ms] of Object.entries(byFn).sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    console.log(`  ${ms.toFixed(0).padStart(6)} ms | ${fn}`);
  }

  // Also check imgs without width/height AND which element uses fa-brands!
  const domRes = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      imgsMissingWH: Array.from(document.querySelectorAll('img')).filter(i => !i.getAttribute('width') || !i.getAttribute('height')).map(i => ({ cls: i.className.slice(0,30), src: (i.src||'').slice(0,70) })).slice(0, 10),
      faBrandsEls: Array.from(document.querySelectorAll('.fab, .fa-brands, [class*="fa-"]')).filter(el => getComputedStyle(el).fontFamily.includes('Brands')).map(el => el.className).slice(0, 10),
      htmlAjaxifyBytes: (document.getElementById('ajaxify-data') || {textContent:''}).textContent.length,
      nonCompositedAnim: Array.from(document.querySelectorAll('*')).filter(el => { const cs = getComputedStyle(el); return cs.animationName && cs.animationName !== 'none'; }).map(el => ({ cls: el.className.toString().slice(0,30), anim: getComputedStyle(el).animationName })).slice(0, 12),
    })`,
    returnByValue: true,
  });
  console.log('\n=== DOM AUDIT ===');
  console.log(domRes.result.value);

  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
