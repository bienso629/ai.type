const { spawn } = require('child_process');
const http = require('http');

const PORT = 9241;
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject);
  });
}

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp12', 'about:blank'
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
  let seq = 0; const pend = new Map(); const events = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method) events.push(m);
  };
  const send = (method, params) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params: params || {} })); return new Promise((resolve, reject) => pend.set(id, { resolve, reject })); };

  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, connectionType: 'cellular4g',
  });
  await send('Network.setCacheDisabled', { cacheDisabled: true });

  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__p = { fcp: null, lcps: [], cls: 0, clsEntries: [], tbt: 0, lt: [] };
      new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name==='first-contentful-paint') window.__p.fcp = Math.round(e.startTime); }).observe({type:'paint',buffered:true});
      new PerformanceObserver(l => { for (const e of l.getEntries()) window.__p.lcps.push({ t: Math.round(e.startTime), tag: e.element ? e.element.tagName+'.'+(e.element.className||'').toString().slice(0,40) : '', url: e.url||'', size: e.size }); }).observe({type:'largest-contentful-paint',buffered:true});
      new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__p.cls += e.value; window.__p.clsEntries.push({ t: Math.round(e.startTime), v: Number(e.value.toFixed(4)) }); } }).observe({type:'layout-shift',buffered:true});
      new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__p.lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); if (e.duration>50) window.__p.tbt += e.duration-50; } }).observe({type:'longtask',buffered:true});
    `,
  });

  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 12000));

  const res = await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__p)', returnByValue: true });
  const p = JSON.parse(res.result.value);

  const reqs = new Map();
  const byHost = {};
  let tot = 0, cnt = 0;
  for (const ev of events) {
    if (ev.method === 'Network.requestWillBeSent') reqs.set(ev.params.requestId, { url: ev.params.request.url, type: ev.params.type });
    else if (ev.method === 'Network.loadingFinished') {
      const r = reqs.get(ev.params.requestId);
      if (!r) continue;
      const b = ev.params.encodedDataLength || 0;
      tot += b; cnt++;
      let h = 'other'; try { h = new URL(r.url).hostname; } catch (e) {}
      if (!byHost[h]) byHost[h] = { reqs: 0, kb: 0 };
      byHost[h].reqs++; byHost[h].kb += b / 1024;
    }
  }
  console.log('=== 12-SECOND FULL MOBILE 4G + 4x CPU TRACE ===');
  console.log('FCP:', p.fcp, 'ms | TBT:', Math.round(p.tbt), 'ms | CLS:', p.cls.toFixed(4));
  console.log('LCP timeline:', JSON.stringify(p.lcps));
  console.log('CLS entries:', JSON.stringify(p.clsEntries));
  console.log('LongTasks:', JSON.stringify(p.lt));
  console.log(`Total network (12s): ${cnt} reqs, ${(tot/1024).toFixed(1)} KB`);
  for (const [h, st] of Object.entries(byHost).sort((a,b) => b[1].kb - a[1].kb)) {
    console.log(`  ${h.padEnd(40)} | reqs=${String(st.reqs).padStart(3)} | ${st.kb.toFixed(1).padStart(7)} KB`);
  }
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
