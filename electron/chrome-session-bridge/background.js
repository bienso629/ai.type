(() => {
  const DEFAULT_PORT = 19876;
  const MULTI_PART_TLDS = new Set([
    "com.vn", "net.vn", "org.vn", "edu.vn", "gov.vn", "info.vn", "biz.vn",
    "co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.jp", "ne.jp",
    "com.sg", "com.tw", "com.hk", "com.cn", "co.kr", "com.br", "com.mx"
  ]);

  let pollRunning = false;

  function getRootDomain(hostname) {
    const clean = String(hostname || "").toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!clean || /^\d+\.\d+\.\d+\.\d+$/.test(clean) || clean === "localhost") return clean;
    const parts = clean.split(".");
    if (parts.length <= 2) return clean;
    const lastTwo = parts.slice(-2).join(".");
    if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  }

  function getRelatedDomains(hostname) {
    const domains = new Set();
    const host = String(hostname || "").toLowerCase();
    if (!host) return [];
    domains.add(host);
    const root = getRootDomain(host);
    if (root) domains.add(root);

    if (
      root === "google.com" ||
      root === "google.com.vn" ||
      root === "youtube.com" ||
      root === "youtu.be" ||
      root === "labs.google" ||
      root === "withgoogle.com" ||
      root === "gstatic.com" ||
      root === "googleusercontent.com" ||
      host.endsWith(".google.com") ||
      host.endsWith(".labs.google")
    ) {
      [
        "google.com",
        "accounts.google.com",
        "myaccount.google.com",
        "apis.google.com",
        "flow.google.com",
        "labs.google",
        "google.com.vn",
        "youtube.com",
        "gstatic.com",
        "googleusercontent.com"
      ].forEach((d) => domains.add(d));
    } else if (
      root === "facebook.com" ||
      root === "messenger.com" ||
      root === "fb.com" ||
      root === "instagram.com" ||
      root === "meta.com"
    ) {
      ["facebook.com", "messenger.com", "instagram.com", "meta.com"].forEach((d) => domains.add(d));
    } else if (
      root === "tiktok.com" ||
      root === "capcut.com" ||
      root === "bytedance.com"
    ) {
      ["tiktok.com", "capcut.com", "bytedance.com"].forEach((d) => domains.add(d));
    }
    return Array.from(domains);
  }

  async function loadBridgeConfig() {
    let port = DEFAULT_PORT;
    let token = "";
    try {
      const cfgUrl = chrome.runtime.getURL("bridge-config.json");
      const res = await fetch(cfgUrl, { cache: "no-store" });
      if (res.ok) {
        const cfg = await res.json();
        if (cfg && cfg.port) port = parseInt(cfg.port, 10) || DEFAULT_PORT;
        if (cfg && cfg.token) token = String(cfg.token).trim();
      }
    } catch (_) {}

    try {
      const saved = await chrome.storage.local.get(["bridgePort", "bridgeToken"]);
      if (!token && saved.bridgeToken) token = String(saved.bridgeToken).trim();
      if (saved.bridgePort && !token) port = parseInt(saved.bridgePort, 10) || port;
    } catch (_) {}

    return { port, token };
  }

  async function collectBundleForUrl(targetUrl) {
    const parsedUrl = new URL(targetUrl);
    const domains = getRelatedDomains(parsedUrl.hostname);
    const cookieMap = new Map();

    const addList = (list) => {
      if (!Array.isArray(list)) return;
      for (const c of list) {
        if (!c || !c.name) continue;
        const key = `${c.domain || ""}|${c.path || "/"}|${c.name}`;
        cookieMap.set(key, {
          name: c.name,
          value: c.value,
          domain: c.domain,
          path: c.path || "/",
          secure: Boolean(c.secure),
          httpOnly: Boolean(c.httpOnly),
          sameSite: c.sameSite || "unspecified",
          hostOnly: Boolean(c.hostOnly),
          session: Boolean(c.session),
          expirationDate: typeof c.expirationDate === "number" ? c.expirationDate : undefined
        });
      }
    };

    try {
      addList(await chrome.cookies.getAll({ url: targetUrl }));
    } catch (_) {}
    if (parsedUrl.hostname.toLowerCase() === "flow.google.com") {
      try { addList(await chrome.cookies.getAll({ url: "https://flow.google.com/" })); } catch (_) {}
      try { addList(await chrome.cookies.getAll({ url: "https://accounts.google.com/" })); } catch (_) {}
    }
    for (const dom of domains) {
      try {
        addList(await chrome.cookies.getAll({ domain: dom }));
      } catch (_) {}
    }

    let localStorageObj = {};
    let sessionStorageObj = {};
    let title = parsedUrl.hostname;
    let favicon = "";
    let userAgent = navigator.userAgent || "";

    // Nếu đang có tab mở đúng trang đó trong Chrome thì lấy luôn localStorage/sessionStorage
    try {
      const allTabs = await chrome.tabs.query({});
      const targetHost = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
      const matchedTab = allTabs.find((t) => {
        if (!t.url || !/^https?:\/\//i.test(t.url)) return false;
        try {
          return new URL(t.url).hostname.toLowerCase().replace(/^www\./, "") === targetHost;
        } catch (_) {
          return false;
        }
      });
      if (matchedTab && matchedTab.id) {
        title = matchedTab.title || title;
        favicon = matchedTab.favIconUrl || "";
        const injected = await chrome.scripting.executeScript({
          target: { tabId: matchedTab.id },
          func: () => {
            const MAX_VAL = 512 * 1024;
            const ls = {};
            const ss = {};
            try {
              for (let i = 0; i < window.localStorage.length; i++) {
                const k = window.localStorage.key(i);
                if (k == null) continue;
                const v = window.localStorage.getItem(k);
                if (v != null && v.length <= MAX_VAL) ls[k] = v;
              }
            } catch (_) {}
            try {
              for (let i = 0; i < window.sessionStorage.length; i++) {
                const k = window.sessionStorage.key(i);
                if (k == null) continue;
                const v = window.sessionStorage.getItem(k);
                if (v != null && v.length <= MAX_VAL) ss[k] = v;
              }
            } catch (_) {}
            return {
              localStorage: ls,
              sessionStorage: ss,
              userAgent: navigator.userAgent || "",
              title: document.title || ""
            };
          }
        });
        if (Array.isArray(injected) && injected[0] && injected[0].result) {
          const r = injected[0].result;
          localStorageObj = r.localStorage || {};
          sessionStorageObj = r.sessionStorage || {};
          if (r.userAgent) userAgent = r.userAgent;
          if (r.title) title = r.title;
        }
      }
    } catch (_) {}

    return {
      format: "aitype-session-v1",
      exportedAt: new Date().toISOString(),
      url: targetUrl,
      origin: parsedUrl.origin,
      hostname: parsedUrl.hostname,
      title,
      favicon,
      userAgent,
      cookies: Array.from(cookieMap.values()),
      localStorage: localStorageObj,
      sessionStorage: sessionStorageObj
    };
  }

  let repollTimer = null;

  function scheduleNextPoll(delayMs) {
    if (repollTimer) {
      clearTimeout(repollTimer);
      repollTimer = null;
    }
    repollTimer = setTimeout(() => {
      repollTimer = null;
      pollOnce();
    }, delayMs);
  }

  async function pollOnce() {
    if (pollRunning) return;
    pollRunning = true;
    let connectedOk = false;
    try {
      const { port, token } = await loadBridgeConfig();
      if (!token) return;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 24000);
      const res = await fetch(`http://127.0.0.1:${port}/wait-sync-job`, {
        method: "GET",
        headers: { "X-AIType-Token": token },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) return;
      connectedOk = true;
      const data = await res.json().catch(() => null);
      const job = data && data.job ? data.job : null;
      if (!job || !job.url || !/^https?:\/\//i.test(job.url)) return;

      const bundle = await collectBundleForUrl(job.url);
      bundle.jobId = job.jobId;
      bundle.targetPartition = job.partition || "";
      bundle.targetToolId = job.toolId || "";

      await fetch(`http://127.0.0.1:${port}/sync-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-AIType-Token": token
        },
        body: JSON.stringify(bundle)
      });
    } catch (_) {
      // AI.Type chưa chạy hoặc hết thời gian chờ long-poll — tự nối lại ở nhịp tiếp theo
    } finally {
      pollRunning = false;
      scheduleNextPoll(connectedOk ? 250 : 3500);
    }
  }

  async function ensurePollingLoop() {
    chrome.alarms.create("aitype-bridge-keepalive", { periodInMinutes: 0.5 });
    pollOnce();
  }

  chrome.runtime.onInstalled.addListener(ensurePollingLoop);
  chrome.runtime.onStartup.addListener(ensurePollingLoop);
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === "aitype-bridge-keepalive") {
      pollOnce();
    }
  });

  ensurePollingLoop();
})();
