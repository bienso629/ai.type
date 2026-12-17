const fs = require('fs');
const { spawn } = require('child_process');

(async () => {
  const dir = '/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/cp_flt2';
  fs.rmSync(dir, { recursive: true, force: true });
  const proc = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--remote-debugging-port=9242', '--user-data-dir=' + dir, 'about:blank'
  ], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  const tabs = await (await fetch('http://127.0.0.1:9242/json')).json();
  const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 1;
  const send = (method, params = {}) => new Promise((res, rej) => {
    const cid = id++;
    const h = e => {
      const m = JSON.parse(e.data);
      if (m.id === cid) {
        ws.removeEventListener('message', h);
        m.error ? rej(m.error) : res(m.result);
      }
    };
    ws.addEventListener('message', h);
    ws.send(JSON.stringify({ id: cid, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');

  // 1. Desktop Feed
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 950, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 3500));
  await send('Runtime.evaluate', {
    expression: `document.querySelector('li[data-tid="311"]')?.scrollIntoView({ behavior: 'instant', block: 'start' })`
  });
  await new Promise(r => setTimeout(r, 1500));

  const check = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const out = {};
      for (const tid of ['312', '311', '310', '307']) {
        const li = document.querySelector('li[data-tid="' + tid + '"]');
        if (!li) continue;
        const pc = li.querySelector('.post-content');
        const img = pc && pc.querySelector('img:not(.emoji):not(.avatar):not(.weibo-facade-img)');
        const grid = pc && pc.querySelector('.weibo-img-grid.grid-1');
        const target = grid || img;
        const st = target ? getComputedStyle(target) : null;
        const r = target ? target.getBoundingClientRect() : null;
        out[tid] = {
          hasGrid: !!grid,
          hasFloatClass: target ? target.classList.contains('weibo-media-float') : false,
          cssFloat: st ? st.float : null,
          w: r ? Math.round(r.width) : 0,
          h: r ? Math.round(r.height) : 0,
          nat: img ? (img.naturalWidth + 'x' + img.naturalHeight) : null
        };
      }
      return out;
    })()`
  });
  console.log('DESKTOP FEED CHECK:', JSON.stringify(check.result.value, null, 2));
  const shot1 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/after_float_feed_311.png', Buffer.from(shot1.data, 'base64'));

  // 2. Desktop Topic 311
  await send('Page.navigate', { url: 'https://type.vn/topic/311' });
  await new Promise(r => setTimeout(r, 3500));
  const checkTopic = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const pc = document.querySelector('[component="post/content"]');
      const img = pc && pc.querySelector('img:not(.emoji):not(.avatar)');
      const fl = pc && pc.querySelector('.weibo-media-float');
      const target = fl || img;
      const st = target ? getComputedStyle(target) : null;
      const r = target ? target.getBoundingClientRect() : null;
      return {
        hasFloat: !!fl,
        floatTag: fl ? fl.tagName : null,
        cssFloat: st ? st.float : null,
        w: r ? Math.round(r.width) : 0,
        h: r ? Math.round(r.height) : 0
      };
    })()`
  });
  console.log('DESKTOP TOPIC 311 CHECK:', JSON.stringify(checkTopic.result.value));
  const shot2 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/after_float_topic_311.png', Buffer.from(shot2.data, 'base64'));

  // 3. Mobile Feed TID 311
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 2.625, mobile: true });
  await send('Page.navigate', { url: 'https://type.vn/' });
  await new Promise(r => setTimeout(r, 3000));
  await send('Runtime.evaluate', {
    expression: `document.querySelector('li[data-tid="311"]')?.scrollIntoView({ behavior: 'instant', block: 'start' })`
  });
  await new Promise(r => setTimeout(r, 1500));
  const shot3 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/home/yenai/Documents/Projects/Typing/ai.type/_tmp_perf_fix/after_float_mobile_311.png', Buffer.from(shot3.data, 'base64'));

  ws.close();
  proc.kill();
  await new Promise(r => setTimeout(r, 500));
  fs.rmSync(dir, { recursive: true, force: true });
})();
