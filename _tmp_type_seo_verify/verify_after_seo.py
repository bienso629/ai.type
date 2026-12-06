import asyncio, subprocess, json, urllib.request, ssl, re, time, websockets

ctx = ssl.create_default_context()
UA_MOB = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA_MOB, "Accept-Encoding": "identity"})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=15) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", errors="replace"), int((time.time()-t0)*1000)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", errors="replace"), int((time.time()-t0)*1000)

def check_html(label, url):
    c, h, html, dt = fetch(url)
    canon = re.search(r'<link[^>]*rel="canonical"[^>]*href="([^"]*)"', html, re.I)
    desc = re.search(r'<meta[^>]*name="description"[^>]*content="([^"]*)"', html, re.I)
    og_imgs = re.findall(r'<meta[^>]*property="og:image"[^>]*content="([^"]*)"', html, re.I)
    tw_card = re.search(r'<meta[^>]*name="twitter:card"[^>]*content="([^"]*)"', html, re.I)
    tw_img = re.search(r'<meta[^>]*name="twitter:image"[^>]*content="([^"]*)"', html, re.I)
    h1s = [re.sub(r'<[^>]+>', '', x).strip() for x in re.findall(r'<h1[^>]*>(.*?)</h1>', html, re.S)]
    h2s = re.findall(r'<h2\b', html, re.I)
    jsonlds = re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S)
    parsed_ld = []
    for j in jsonlds:
        try:
            obj = json.loads(j)
            if "@graph" in obj:
                parsed_ld.append({"graph": [g.get("@type") for g in obj["@graph"]]})
            else:
                parsed_ld.append({
                    "@type": obj.get("@type"),
                    "headline": (obj.get("headline") or "")[:50],
                    "text_len": len(obj.get("text") or ""),
                    "url": obj.get("url"),
                    "has_author": bool(obj.get("author")),
                    "images": len(obj.get("image") or []),
                })
        except Exception as e:
            parsed_ld.append({"error": str(e)})
    micro_headline = re.search(r'<meta[^>]*itemprop="headline"[^>]*content="([^"]*)"', html)
    micro_text = re.search(r'<meta[^>]*itemprop="text"[^>]*content="([^"]*)"', html)
    micro_url = re.search(r'<meta[^>]*itemprop="url"[^>]*content="([^"]*)"', html)
    print(f"=== HTML: {label} (status={c}, ttfb={dt}ms) ===")
    print(f"  canonical={canon.group(1) if canon else None}")
    print(f"  description={(desc.group(1)[:90] if desc else None)}")
    print(f"  h1_count={len(h1s)} h1={h1s[:2]} | h2_count={len(h2s)}")
    print(f"  og:image[0]={og_imgs[0] if og_imgs else None}")
    print(f"  twitter:card={tw_card.group(1) if tw_card else None} | twitter:image={tw_img.group(1) if tw_img else None}")
    print(f"  json_ld={json.dumps(parsed_ld, ensure_ascii=False)}")
    if micro_headline or micro_url:
        print(f"  microdata: headline={(micro_headline.group(1)[:45] if micro_headline else None)!r}, text_len={len(micro_text.group(1)) if micro_text else 0}, url={(micro_url.group(1) if micro_url else None)!r}")

async def audit_cwv(label, url):
    proc = subprocess.Popen([
        "/usr/bin/google-chrome", "--headless", "--disable-gpu", "--no-sandbox",
        "--remote-debugging-port=9241", "--window-size=390,844", "about:blank"
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1.2)
    try:
        tabs = json.loads(urllib.request.urlopen("http://127.0.0.1:9241/json").read())
        async with websockets.connect(tabs[0]["webSocketDebuggerUrl"], max_size=50*1024*1024) as ws:
            msg_id = 0
            net = {"requests": 0, "totalBytes": 0, "failed": [], "font404": 0}
            async def call(m, p=None):
                nonlocal msg_id
                msg_id += 1
                await ws.send(json.dumps({"id": msg_id, "method": m, "params": p or {}}))
                while True:
                    r = json.loads(await ws.recv())
                    if r.get("id") == msg_id: return r.get("result", {})
                    track(r)
            def track(r):
                m = r.get("method")
                p = r.get("params", {})
                if m == "Network.responseReceived":
                    net["requests"] += 1
                    resp = p.get("response", {})
                    if resp.get("status", 0) >= 400:
                        u = resp.get("url", "")
                        net["failed"].append((resp.get("status"), u[:95]))
                        if p.get("type") == "Font" or ".woff" in u:
                            net["font404"] += 1
                elif m == "Network.loadingFinished":
                    net["totalBytes"] += int(p.get("encodedDataLength", 0))

            await call("Page.enable")
            await call("Network.enable")
            await call("Runtime.enable")
            await call("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True})
            await call("Network.setUserAgentOverride", {"userAgent": UA_MOB})
            await call("Page.addScriptToEvaluateOnNewDocument", {"source": """
                window.__cwv = { lcp: null, cls: 0, fcp: null, tbt: 0 };
                new PerformanceObserver(l => { for (const e of l.getEntries()) window.__cwv.lcp = Math.round(e.startTime); }).observe({type:'largest-contentful-paint', buffered:true});
                new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cwv.cls += e.value; }).observe({type:'layout-shift', buffered:true});
                new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name==='first-contentful-paint') window.__cwv.fcp = Math.round(e.startTime); }).observe({type:'paint', buffered:true});
                new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration>50) window.__cwv.tbt += (e.duration-50); }).observe({type:'longtask', buffered:true});
            """})
            await call("Page.navigate", {"url": url})
            t_end = time.time() + 5.5
            while time.time() < t_end:
                try:
                    track(json.loads(await asyncio.wait_for(ws.recv(), timeout=0.25)))
                except asyncio.TimeoutError:
                    pass
            val = (await call("Runtime.evaluate", {"expression": """
            (() => {
              const nav = performance.getEntriesByType('navigation')[0] || {};
              const bt = document.body.innerText || '';
              const blockingHeadJs = Array.from(document.querySelectorAll('head script[src]')).filter(s => !s.async && !s.defer).map(s => s.src.slice(-45));
              return {
                ttfb_ms: Math.round((nav.responseStart||0) - (nav.requestStart||0)),
                fcp_ms: window.__cwv.fcp,
                lcp_ms: window.__cwv.lcp,
                cls: Number((window.__cwv.cls||0).toFixed(4)),
                tbt_ms: Math.round(window.__cwv.tbt||0),
                renderedLoginToView: (bt.match(/Log in to view|Đăng nhập để xem/gi) || []).length,
                blockingHeadJs,
                hasSimpleLightbox: typeof window.SimpleLightbox === 'function',
                horizOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
              };
            })()
            """, "returnByValue": True})).get("result", {}).get("value")
            print(f"=== CWV MOBILE: {label} ===")
            print(" ", json.dumps(val, ensure_ascii=False))
            print("  network:", json.dumps({"requests": net["requests"], "totalKB": round(net["totalBytes"]/1024, 1), "font404": net["font404"], "failedCount": len(net["failed"]), "failedSample": net["failed"][:5]}))
    finally:
        proc.terminate()
        proc.wait()

async def main():
    c_llms, _, b_llms, _ = fetch("https://type.vn/llms.txt")
    print(f"=== /llms.txt: status={c_llms}, len={len(b_llms)} ===")
    print("\n".join(b_llms.splitlines()[:12]))
    c_font, _, _, _ = fetch("https://type.vn/assets/plugins/nodebb-theme-weibo/inter/inter-latin-400-normal.woff2")
    print(f"=== WEIBO FONT CHECK: status={c_font} ===")

    check_html("Homepage /", "https://type.vn/")
    check_html("Recent /recent", "https://type.vn/recent")
    check_html("Category 1", "https://type.vn/category/1/cafe-bu%E1%BB%95i-s%C3%A1ng")
    check_html("Topic 302", "https://type.vn/topic/302/proxy-api-key-ai-l%C3%A0-g%C3%AC-gi%E1%BA%A3i-ph%C3%A1p-t%E1%BB%91i-%C6%B0u-chi-ph%C3%AD-v%C3%A0-k%E1%BA%BFt-n%E1%BB%91i-%E1%BB%95n-%C4%91%E1%BB%8Bnh-cho-l%E1%BA%ADp-tr%C3%ACnh-vi%C3%AAn-vi%E1%BB%87t-nam")
    check_html("Topic 294 (Plato CDN)", "https://type.vn/topic/294/ch%C3%A2n-l%C3%BD-t%E1%BB%AB-l%C4%83ng-k%C3%ADnh-c%E1%BB%A7a-plato")
    check_html("Topic 307 (24 Gio)", "https://type.vn/topic/307/24-gi%E1%BB%9D-%E1%BB%9F-n%C6%A1i-hoang-d%C3%A3-th%C3%AC-ta-c%E1%BA%A7n-l%C3%A0m-g...")

    await audit_cwv("Homepage /", "https://type.vn/")
    await audit_cwv("Topic 302", "https://type.vn/topic/302/proxy-api-key-ai-l%C3%A0-g%C3%AC-gi%E1%BA%A3i-ph%C3%A1p-t%E1%BB%91i-%C6%B0u-chi-ph%C3%AD-v%C3%A0-k%E1%BA%BFt-n%E1%BB%91i-%E1%BB%95n-%C4%91%E1%BB%8Bnh-cho-l%E1%BA%ADp-tr%C3%ACnh-vi%C3%AAn-vi%E1%BB%87t-nam")
    await audit_cwv("Topic 307", "https://type.vn/topic/307/24-gi%E1%BB%9D-%E1%BB%9F-n%C6%A1i-hoang-d%C3%A3-th%C3%AC-ta-c%E1%BA%A7n-l%C3%A0m-g...")

asyncio.run(main())
