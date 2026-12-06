const { spawn } = require('child_process');
const http = require('http');

const PORT = 9240;
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject);
  });
}

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp2', 'about:blank'
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try {
      const t = await getJson(`http://127.0.0.1:${PORT}/json`);
      const p = t.find(x => x.type === 'page');
      if (p && p.webSocketDebuggerUrl) { wsUrl = p.webSocketDebuggerUrl; break; }
    } catch (e) {}
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map(); const logs = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown' || m.method === 'Console.messageAdded') logs.push(m);
  };
  const send = (method, params) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params: params || {} })); return new Promise((resolve, reject) => pend.set(id, { resolve, reject })); };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Console.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 4000));

  const res = await send('Runtime.evaluate', {
    expression: `(async () => {
      const f = document.querySelector('.weibo-video-facade');
      const hasJQ = typeof window.$ === 'function';
      const hasClickEvents = hasJQ ? Object.keys(($._data && $._data(document, 'events')) || {}) : [];
      const clickNs = hasJQ && $._data && $._data(document, 'events') && $._data(document, 'events').click
        ? $._data(document, 'events').click.map(e => e.namespace + ':' + e.selector) : [];
      if (f) f.click();
      await new Promise(r => setTimeout(r, 400));
      const box = document.querySelector('.weibo-fb-embed');
      const iframe = box ? box.querySelector('iframe') : null;
      window.scrollTo(0, 1400);
      await new Promise(r => setTimeout(r, 400));
      return JSON.stringify({
        hasJQ,
        clickNs: clickNs.filter(s => s.includes('weibo') || s.includes('Facade')),
        facadeFound: !!f,
        dataSrc: f ? f.getAttribute('data-iframe-src') : null,
        iframeCreated: !!iframe,
        iframeSrc: iframe ? iframe.src : null,
        floating: document.querySelectorAll('.weibo-video-floating').length,
        pipVisible: !!document.querySelector('#weibo-pip-controls.is-visible'),
      });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  console.log('TEST RESULT:', res.result.value);
  console.log('CONSOLE ERRORS:', JSON.stringify(logs).slice(0, 800));
  ws.close();
  chrome.kill('SIGKILL');
  process.exit(0);
})();
