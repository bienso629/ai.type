const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');

const PORT = 9239;
const URL_TARGET = 'https://type.vn/';
const OUT_DIR = '/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix';

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

(async () => {
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${OUT_DIR}/chrome_prof_verify`,
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 250));
    try {
      const targets = await getJson(`http://127.0.0.1:${PORT}/json`);
      const page = targets.find(t => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch (e) {}
  }
  if (!wsUrl) {
    chrome.kill('SIGKILL');
    throw new Error('Could not connect to Chrome CDP');
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  const events = [];

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  };

  function send(method, params) {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }

  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');

  // Emulate EXACT Lighthouse Mobile 4G + 4x CPU (same settings as our BEFORE audit!)
  await send('Emulation.setDeviceMetricsOverride', {
    width: 412,
    height: 823,
    deviceScaleFactor: 1.75,
    mobile: true,
  });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    connectionType: 'cellular4g',
  });
  await send('Network.setCacheDisabled', { cacheDisabled: true });

  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__perf = { fcp: null, lcp: null, lcpTag: '', lcpSrc: '', cls: 0, longTasks: [], tbt: 0 };
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.name === 'first-contentful-paint') window.__perf.fcp = e.startTime;
          }
        }).observe({ type: 'paint', buffered: true });
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          if (last) {
            window.__perf.lcp = last.startTime;
            window.__perf.lcpTag = last.element ? (last.element.tagName + '.' + (last.element.className || '').toString().slice(0, 60)) : '';
            window.__perf.lcpSrc = last.url || (last.element && last.element.innerText ? last.element.innerText.slice(0, 80) : '');
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (!e.hadRecentInput) window.__perf.cls += e.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__perf.longTasks.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) });
            if (e.duration > 50) window.__perf.tbt += (e.duration - 50);
          }
        }).observe({ type: 'longtask', buffered: true });
      } catch (err) {}
    `,
  });

  await send('Page.navigate', { url: URL_TARGET });
  // Wait 5.5s (before the 6000ms idle GA4/AdSense fallback, simulating Lighthouse window!)
  await new Promise(r => setTimeout(r, 5500));

  const perfRes = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      perf: window.__perf,
      nav: performance.getEntriesByType('navigation')[0] ? {
        ttfb: Math.round(performance.getEntriesByType('navigation')[0].responseStart),
        dcl: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
        load: Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd),
      } : null,
      facades: document.querySelectorAll('.weibo-video-facade').length,
      iframesBeforeClick: document.querySelectorAll('iframe').length,
      preloadImg: Array.from(document.querySelectorAll('link[rel="preload"][as="image"]')).map(l => l.href),
    })`,
    returnByValue: true,
  });

  const info = JSON.parse(perfRes.result.value);

  // Aggregate network BEFORE interaction
  const reqMap = new Map();
  const hostStats = {};
  let totalWire = 0;
  let totalReqs = 0;
  for (const ev of events) {
    if (ev.method === 'Network.requestWillBeSent') {
      reqMap.set(ev.params.requestId, { url: ev.params.request.url, type: ev.params.type || 'Other' });
    } else if (ev.method === 'Network.loadingFinished') {
      const r = reqMap.get(ev.params.requestId);
      if (!r) continue;
      const bytes = ev.params.encodedDataLength || 0;
      totalWire += bytes;
      totalReqs++;
      let host = 'other';
      try { host = new URL(r.url).hostname; } catch (e) {}
      if (!hostStats[host]) hostStats[host] = { reqs: 0, kb: 0, types: {} };
      hostStats[host].reqs++;
      hostStats[host].kb += bytes / 1024;
      hostStats[host].types[r.type] = (hostStats[host].types[r.type] || 0) + 1;
    }
  }

  console.log('=== AFTER OPTIMIZATION: MOBILE 4G + 4x CPU ===');
  console.log('Navigation:', info.nav);
  console.log('FCP (ms):', info.perf.fcp ? Math.round(info.perf.fcp) : null);
  console.log('LCP (ms):', info.perf.lcp ? Math.round(info.perf.lcp) : null, '| El:', info.perf.lcpTag, '| Src:', info.perf.lcpSrc);
  console.log('TBT (ms):', Math.round(info.perf.tbt), '| LongTasks:', info.perf.longTasks.length, info.perf.longTasks);
  console.log('CLS:', Number(info.perf.cls).toFixed(4));
  console.log('Preload LCP image:', info.preloadImg);
  console.log('Video facades:', info.facades, '| Initial iframes:', info.iframesBeforeClick);
  console.log(`Total network (initial): ${totalReqs} reqs, ${(totalWire / 1024).toFixed(1)} KB wire`);
  console.log('\n=== NETWORK BY HOST (INITIAL) ===');
  for (const [h, st] of Object.entries(hostStats).sort((a, b) => b[1].kb - a[1].kb)) {
    console.log(`  ${h.padEnd(42)} | reqs=${String(st.reqs).padStart(3)} | ${st.kb.toFixed(1).padStart(7)} KB | ${JSON.stringify(st.types)}`);
  }

  // Test interactive click on first Video Facade + scroll for PiP + delayed GA4/AdSense trigger!
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  const clickRes = await send('Runtime.evaluate', {
    expression: `(async () => {
      const facade = document.querySelector('.weibo-video-facade');
      if (!facade) return JSON.stringify({ error: 'no facade found' });
      facade.click();
      await new Promise(r => setTimeout(r, 300));
      const box = document.querySelector('.weibo-fb-embed, .weibo-yt-embed');
      const iframe = box ? box.querySelector('iframe') : null;
      window.scrollTo(0, 1400);
      await new Promise(r => setTimeout(r, 350));
      const floatingCount = document.querySelectorAll('.weibo-video-floating').length;
      const pipVisible = !!document.querySelector('#weibo-pip-controls.is-visible');
      const gaLoaded = !!document.querySelector('script[src*="googletagmanager.com"]');
      const adsLoaded = !!document.querySelector('script[src*="adsbygoogle.js"]');
      return JSON.stringify({
        iframeCreated: !!iframe,
        iframeSrc: iframe ? iframe.src.slice(0, 120) : '',
        floatingCount,
        pipVisible,
        gaLoadedAfterInteract: gaLoaded,
        adsLoadedAfterInteract: adsLoaded,
      });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  console.log('\n=== INTERACTION TEST (CLICK PLAY + SCROLL PIP + DELAYED GA4/ADSENSE) ===');
  console.log(clickRes.result.value);

  ws.close();
  chrome.kill('SIGKILL');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
