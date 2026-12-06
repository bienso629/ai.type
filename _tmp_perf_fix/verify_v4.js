const { spawn } = require('child_process');
const http = require('http');
const PORT = 9249;
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_v4', 'about:blank'
  ], { stdio: 'ignore' });
  let wsUrl;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try { const t = await getJson(`http://127.0.0.1:${PORT}/json`); const p = t.find(x => x.type === 'page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch (e) {}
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

  await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');

  for (const vp of [
    { name: 'MOBILE_4G_4X', w: 412, h: 823, dpr: 1.75, mob: true, cpu: 4, slow: true, wait: 10000 },
    { name: 'DESKTOP_CLS_CHECK', w: 1440, h: 950, dpr: 1, mob: false, cpu: 1, slow: false, wait: 3500 },
  ]) {
    events.length = 0;
    await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr, mobile: vp.mob });
    await send('Emulation.setCPUThrottlingRate', { rate: vp.cpu });
    await send('Network.emulateNetworkConditions', vp.slow
      ? { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, connectionType: 'cellular4g' }
      : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
    );
    await send('Network.setCacheDisabled', { cacheDisabled: true });

    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__v4 = { fcp: null, lcp: null, lcpUrl: '', cls: 0, clsList: [], tbt: 0 };
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name==='first-contentful-paint') window.__v4.fcp = Math.round(e.startTime); }).observe({type:'paint',buffered:true});
        new PerformanceObserver(l => { const a = l.getEntries(); const last = a[a.length-1]; if (last) { window.__v4.lcp = Math.round(last.startTime); window.__v4.lcpUrl = last.url || (last.element && last.element.tagName) || ''; } }).observe({type:'largest-contentful-paint',buffered:true});
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__v4.cls += e.value; if (e.value > 0.0001) window.__v4.clsList.push({ t: Math.round(e.startTime), v: Number(e.value.toFixed(4)) }); } }).observe({type:'layout-shift',buffered:true});
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration>50) window.__v4.tbt += e.duration-50; }).observe({type:'longtask',buffered:true});
      `,
    });

    await send('Page.navigate', { url: 'https://type.vn/' });
    await new Promise(r => setTimeout(r, vp.wait));

    const res = await send('Runtime.evaluate', {
      expression: `JSON.stringify({
        m: window.__v4,
        hasCritCss: !!document.getElementById('weibo-critical-css'),
        stylesheetsLoaded: Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(l => l.href),
        adsOrGaLoaded: !!document.querySelector('script[src*="adsbygoogle"], script[src*="googletagmanager"]'),
      })`,
      returnByValue: true,
    });
    const out = JSON.parse(res.result.value);

    const reqs = new Map(); const hosts = {}; let tot = 0, cnt = 0;
    for (const ev of events) {
      if (ev.method === 'Network.requestWillBeSent') reqs.set(ev.params.requestId, ev.params.request.url);
      else if (ev.method === 'Network.loadingFinished') {
        const u = reqs.get(ev.params.requestId); if (!u) continue;
        const kb = (ev.params.encodedDataLength || 0) / 1024;
        tot += kb; cnt++;
        let h = 'other'; try { h = new URL(u).hostname; } catch (e) {}
        hosts[h] = (hosts[h] || 0) + kb;
      }
    }
    console.log(`\n=== ${vp.name} ===`);
    console.log(`FCP=${out.m.fcp}ms | LCP=${out.m.lcp}ms (${out.m.lcpUrl}) | TBT=${Math.round(out.m.tbt)}ms | CLS=${out.m.cls.toFixed(4)}`, out.m.clsList);
    console.log(`hasCritCss=${out.hasCritCss} | adsOrGaLoadedBeforeInteract=${out.adsOrGaLoaded} | total=${cnt} reqs, ${tot.toFixed(1)} KB`);
    console.log('Hosts:', Object.fromEntries(Object.entries(hosts).map(([k, v]) => [k, Number(v.toFixed(1))])));

    if (vp.name === 'DESKTOP_CLS_CHECK') {
      // Test REAL trusted mousemove (isTrusted: true) triggers GA4 + AdSense + SimpleLightbox
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 200 });
      await new Promise(r => setTimeout(r, 300));
      const tr = await send('Runtime.evaluate', {
        expression: `JSON.stringify({
          gaLoaded: !!document.querySelector('script[src*="googletagmanager"]'),
          adsLoaded: !!document.querySelector('script[src*="adsbygoogle"]'),
          slLoaded: !!document.querySelector('script[src*="simplelightbox"]'),
        })`,
        returnByValue: true,
      });
      console.log('After REAL trusted interaction:', tr.result.value);
    }
  }
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})();
