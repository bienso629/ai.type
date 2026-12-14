(() => {
  const DEFAULT_PORT = 19876;
  const MULTI_PART_TLDS = new Set([
    "com.vn", "net.vn", "org.vn", "edu.vn", "gov.vn", "info.vn", "biz.vn",
    "co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.jp", "ne.jp",
    "com.sg", "com.tw", "com.hk", "com.cn", "co.kr", "com.br", "com.mx"
  ]);

  const $ = (id) => document.getElementById(id);
  const connBadge = $("connBadge");
  const siteIcon = $("siteIcon");
  const siteTitle = $("siteTitle");
  const siteUrl = $("siteUrl");
  const includeEcosystem = $("includeEcosystem");
  const bridgePortInput = $("bridgePort");
  const bridgeTokenInput = $("bridgeToken");
  const exportPasswordInput = $("exportPassword");
  const btnSync = $("btnSync");
  const btnExport = $("btnExport");
  const statusBox = $("statusBox");

  let activeTab = null;

  function setStatus(type, msg) {
    statusBox.className = `status show ${type}`;
    statusBox.textContent = msg;
  }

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

  function getRelatedDomains(hostname, withEcosystem) {
    const domains = new Set();
    const host = String(hostname || "").toLowerCase();
    if (!host) return [];
    domains.add(host);
    const root = getRootDomain(host);
    if (root) domains.add(root);

    if (withEcosystem) {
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
    }
    return Array.from(domains);
  }

  async function collectSessionBundle() {
    if (!activeTab || !activeTab.url || !/^https?:\/\//i.test(activeTab.url)) {
      throw new Error("Tab hiện tại không phải trang web http/https.");
    }

    const parsedUrl = new URL(activeTab.url);
    const domains = getRelatedDomains(parsedUrl.hostname, includeEcosystem.checked);

    // Find cookie storeId matching this tab
    let storeId = undefined;
    try {
      const stores = await chrome.cookies.getAllCookieStores();
      const matched = stores.find((s) => Array.isArray(s.tabIds) && s.tabIds.includes(activeTab.id));
      if (matched) storeId = matched.id;
    } catch (_) {}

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
      const byUrl = await chrome.cookies.getAll(storeId ? { url: activeTab.url, storeId } : { url: activeTab.url });
      addList(byUrl);
    } catch (_) {}

    for (const dom of domains) {
      try {
        const list = await chrome.cookies.getAll(storeId ? { domain: dom, storeId } : { domain: dom });
        addList(list);
      } catch (_) {}
    }

    // Read localStorage, sessionStorage, UA, favicon from active tab
    let pageStorage = {
      localStorage: {},
      sessionStorage: {},
      userAgent: navigator.userAgent,
      title: activeTab.title || parsedUrl.hostname,
      favicon: activeTab.favIconUrl || ""
    };

    try {
      const injected = await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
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
          let iconHref = "";
          try {
            const link = document.querySelector('link[rel*="icon"]');
            if (link && link.href) iconHref = link.href;
          } catch (_) {}
          return {
            localStorage: ls,
            sessionStorage: ss,
            userAgent: navigator.userAgent,
            title: document.title || "",
            favicon: iconHref
          };
        }
      });
      if (Array.isArray(injected) && injected[0] && injected[0].result) {
        pageStorage = {
          ...pageStorage,
          ...injected[0].result,
          title: injected[0].result.title || pageStorage.title,
          favicon: injected[0].result.favicon || pageStorage.favicon
        };
      }
    } catch (_) {}

    return {
      format: "aitype-session-v1",
      exportedAt: new Date().toISOString(),
      url: activeTab.url,
      origin: parsedUrl.origin,
      hostname: parsedUrl.hostname,
      title: pageStorage.title || activeTab.title || parsedUrl.hostname,
      favicon: pageStorage.favicon || activeTab.favIconUrl || "",
      userAgent: pageStorage.userAgent || navigator.userAgent,
      cookies: Array.from(cookieMap.values()),
      localStorage: pageStorage.localStorage || {},
      sessionStorage: pageStorage.sessionStorage || {}
    };
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function encryptBundle(bundle, password) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const iterations = 200000;

    const baseKey = await crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    const aesKey = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"]
    );
    const plaintext = enc.encode(JSON.stringify(bundle));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      aesKey,
      plaintext
    );

    return {
      format: "aitype-session-v1",
      encrypted: true,
      kdf: "pbkdf2-sha256",
      iterations,
      cipher: "aes-256-gcm",
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf))
    };
  }

  async function checkBridgeHealth(port) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        method: "GET",
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          connBadge.className = "badge ok";
          connBadge.textContent = "Đã kết nối AI.Type";
          return true;
        }
      }
    } catch (_) {}
    connBadge.className = "badge err";
    connBadge.textContent = "Chưa mở AI.Type";
    return false;
  }

  async function saveBridgeConfig() {
    const port = parseInt(bridgePortInput.value, 10) || DEFAULT_PORT;
    const token = String(bridgeTokenInput.value || "").trim();
    await chrome.storage.local.set({ bridgePort: port, bridgeToken: token });
    return { port, token };
  }

  btnSync.addEventListener("click", async () => {
    btnSync.disabled = true;
    btnExport.disabled = true;
    setStatus("info", "Đang thu thập Cookie và Session từ tab Chrome...");
    try {
      const { port, token } = await saveBridgeConfig();
      if (!token) {
        throw new Error("Vui lòng nhập Mã ghép đôi lấy từ mục Session trong Web Tools của AI.Type.");
      }
      const bundle = await collectSessionBundle();
      const res = await fetch(`http://127.0.0.1:${port}/sync-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-AIType-Token": token
        },
        body: JSON.stringify(bundle)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `AI.Type trả về mã lỗi ${res.status}`);
      }
      const lsCount = Object.keys(bundle.localStorage || {}).length;
      const ssCount = Object.keys(bundle.sessionStorage || {}).length;
      setStatus(
        "ok",
        `Đồng bộ thành công ${data.importedCookies ?? bundle.cookies.length} cookie, ${lsCount} localStorage và ${ssCount} sessionStorage sang AI.Type!`
      );
      connBadge.className = "badge ok";
      connBadge.textContent = "Đã kết nối AI.Type";
    } catch (err) {
      setStatus("err", err && err.message ? err.message : "Không thể đồng bộ sang AI.Type.");
    } finally {
      btnSync.disabled = false;
      btnExport.disabled = false;
    }
  });

  btnExport.addEventListener("click", async () => {
    btnSync.disabled = true;
    btnExport.disabled = true;
    setStatus("info", "Đang xuất Cookie và Session...");
    try {
      const bundle = await collectSessionBundle();
      const password = String(exportPasswordInput.value || "");
      const payload = password ? await encryptBundle(bundle, password) : bundle;
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const blobUrl = URL.createObjectURL(blob);
      const safeHost = (bundle.hostname || "site").replace(/[^a-z0-9.-]/gi, "_");
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `aitype-session-${safeHost}-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      const lsCount = Object.keys(bundle.localStorage || {}).length;
      setStatus(
        "ok",
        `Đã xuất ${bundle.cookies.length} cookie và ${lsCount} localStorage${password ? " (đã mã hóa AES-256-GCM)" : ""}.`
      );
    } catch (err) {
      setStatus("err", err && err.message ? err.message : "Lỗi khi xuất file Session.");
    } finally {
      btnSync.disabled = false;
      btnExport.disabled = false;
    }
  });

  bridgePortInput.addEventListener("change", async () => {
    const { port } = await saveBridgeConfig();
    checkBridgeHealth(port);
  });

  bridgeTokenInput.addEventListener("change", saveBridgeConfig);

  async function init() {
    try {
      let port = DEFAULT_PORT;
      let token = "";
      try {
        const cfgRes = await fetch(chrome.runtime.getURL("bridge-config.json"), { cache: "no-store" });
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          if (cfg && cfg.port) port = parseInt(cfg.port, 10) || DEFAULT_PORT;
          if (cfg && cfg.token) token = String(cfg.token).trim();
        }
      } catch (_) {}

      const saved = await chrome.storage.local.get(["bridgePort", "bridgeToken"]);
      if (!token && saved.bridgeToken) token = String(saved.bridgeToken).trim();
      if (saved.bridgePort && !token) port = parseInt(saved.bridgePort, 10) || port;

      bridgePortInput.value = String(port);
      if (token) bridgeTokenInput.value = token;

      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tabs && tabs[0] ? tabs[0] : null;
      if (activeTab && activeTab.url) {
        siteTitle.textContent = activeTab.title || activeTab.url;
        siteUrl.textContent = activeTab.url;
        if (activeTab.favIconUrl) siteIcon.src = activeTab.favIconUrl;
        if (!/^https?:\/\//i.test(activeTab.url)) {
          btnSync.disabled = true;
          btnExport.disabled = true;
          setStatus("err", "Hãy mở trang web hoặc cửa sổ Chrome App (http/https) trước khi đồng bộ.");
        }
      } else {
        siteTitle.textContent = "Không đọc được tab hiện tại";
        btnSync.disabled = true;
        btnExport.disabled = true;
      }

      checkBridgeHealth(port);
    } catch (err) {
      setStatus("err", err && err.message ? err.message : "Lỗi khởi tạo Extension.");
    }
  }

  init();
})();
