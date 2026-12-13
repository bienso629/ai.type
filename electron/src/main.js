const dns = require("dns");
try {
    dns.setServers(["1.1.1.1", "8.8.8.8", "1.0.0.1", "8.8.4.4"]);
} catch (e) {}
const {
    app,
    protocol,
    BrowserWindow,
    Menu,
    globalShortcut,
    screen,
    session,
    ipcMain,
    dialog, // <--- Thêm cái này vào
    Notification,
    desktopCapturer,
    net,
    safeStorage,
    shell,
    clipboard,
    nativeImage,
    components,
    webContents: electronWebContents
} = require("electron");

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-setuid-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const vaultLoader = require("./vault-loader");
const { isVaultAvailable, createAppProtocolHandler, checkNativeSecurity } = vaultLoader;
if (app.isPackaged && !checkNativeSecurity()) {
    app.exit(1);
}
const { registerExportImportHandlers } = require("./export-import-project");
const { registerLocalArticlesHandlers, getArticlesDatabase } = require("./local-articles");
const { registerProjectStoreHandlers } = require("./project-store");
const { registerProfileHandlers } = require("./local-profiles");
const { registerDesignPresetHandlers } = require("./design-presets");
const { registerFontsHandlers } = require("./fonts");
const { registerWorkspaceFoldersHandlers } = require("./workspace-folders");
const { generateEdgeAudio } = require("./edge-tts-v2");
const { registerOperaCodecHandlers } = require("./opera-codec");
const { registerLocalCliAgentHandlers, detectLocalClis, cancelAllLocalCliAgents } = require("./local-cli-agent");
const {
    startColabDaemonServer,
    stopColabDaemonServer,
    resolveColabCliBinary,
    startGpuSession: startColabGpuDirect,
    stopGpuSession: stopColabGpuDirect,
    DAEMON_VERSION: COLAB_DAEMON_VERSION
} = require("./colab-agent-daemon");
const { initDatabase } = require("./database");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { exec, execFile, spawn, spawnSync, execSync } = require("child_process");
const os = require("os");
const path = require("path");
const http = require("http");
const nodeNet = require("net");
const semver = require("semver");
const fs = require("fs");

// ==== CÁCH LY MÔI TRƯỜNG DEV ĐỂ CHẠY SONG SONG VỚI BẢN CÀI ĐẶT ====
const isDevInstance = !app.isPackaged;
if (isDevInstance) {
    try {
        const prodUserData = app.getPath("userData");
        const devUserData = path.join(app.getPath("appData"), `${app.getName()}-dev`);
        if (!fs.existsSync(devUserData)) {
            fs.mkdirSync(devUserData, { recursive: true });
        }
        // Sao chép một lần các tệp cấu hình nhẹ từ bản cài đặt (không đụng tới Lock/LevelDB của Chromium)
        const seedConfigFiles = [
            "ai_agent_config.json",
            "gsc-token.json",
            "youtube-oauth-token.json",
            "youtube-oauth-config.json",
            "zalo_plugin_config.json",
            "tiktok_plugin_config.json",
            "chrome_ua.txt",
            "last_directory.txt",
        ];
        for (const fileName of seedConfigFiles) {
            const srcFile = path.join(prodUserData, fileName);
            const dstFile = path.join(devUserData, fileName);
            if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
                try {
                    fs.copyFileSync(srcFile, dstFile);
                } catch (_) {}
            }
        }
        app.setPath("userData", devUserData);
        try {
            app.setPath("sessionData", devUserData);
        } catch (_) {}
    } catch (err) {
        console.error("[DevInstance] Không thể tách thư mục userData cho chế độ dev:", err);
    }
}

const REMOTE_DEBUG_PORT = isDevInstance ? 19999 : 9999;
const fallbackPort = isDevInstance ? 15454 : 5454;
const STT_SERVER_PORT = isDevInstance ? 17171 : 7171;
const STT_WS_PORT = isDevInstance ? 17777 : 7777;
const TYPE_LITE_PORT = isDevInstance ? 22345 : 12345;

function isLocalPortInUse(port, host = "127.0.0.1", timeoutMs = 400) {
    return new Promise((resolve) => {
        const socket = new nodeNet.Socket();
        let settled = false;
        const done = (inUse) => {
            if (settled) return;
            settled = true;
            try { socket.destroy(); } catch (_) {}
            resolve(inUse);
        };
        socket.setTimeout(timeoutMs);
        socket.once("connect", () => done(true));
        socket.once("timeout", () => done(false));
        socket.once("error", () => done(false));
        try {
            socket.connect(port, host);
        } catch (_) {
            done(false);
        }
    });
}

// Bảo vệ process.stdout / process.stderr khỏi lỗi EIO / EPIPE khi chạy detached hoặc đóng terminal
[process.stdout, process.stderr].forEach((stream) => {
    if (stream && typeof stream.on === "function") {
        stream.on("error", (err) => {
            if (err && (err.code === "EIO" || err.code === "EPIPE" || err.code === "ENXIO")) {
                return;
            }
        });
    }
});
const _origLog = console.log.bind(console);
const _origErr = console.error.bind(console);
const _origWarn = console.warn.bind(console);
console.log = (...args) => { try { _origLog(...args); } catch (e) {} };
console.error = (...args) => { try { _origErr(...args); } catch (e) {} };
console.warn = (...args) => { try { _origWarn(...args); } catch (e) {} };
process.on("uncaughtException", (err) => {
    if (err && (err.code === "EIO" || err.code === "EPIPE" || err.code === "ENXIO")) {
        return;
    }
    try { _origErr("[UncaughtException]", err); } catch (e) {}
});


// Bắt phím tắt nội bộ thay vì globalShortcut để tránh xung đột với hệ điều hành và app khác
app.on('web-contents-created', (e, webContents) => {
    if (app.isPackaged) {
        webContents.on('devtools-opened', () => {
            try {
                webContents.closeDevTools();
            } catch (_) {}
        });
    }

    webContents.on('before-input-event', (event, input) => {
        if (!app.isPackaged) {
            // DevTools
            if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
                webContents.toggleDevTools();
                event.preventDefault();
            }
            if (input.key === 'F12') {
                webContents.toggleDevTools();
                event.preventDefault();
            }
        }
        
        // Reload - Cho phép chạy trên cả môi trường Dev và Production
        if ((input.control || input.meta) && input.key.toLowerCase() === 'r') {
            const url = webContents.getURL();
            if (url.startsWith('app://')) {
                const hashMatch = url.match(/#.*$/);
                const hash = hashMatch ? hashMatch[0] : '';
                mainWindow.loadURL(`app://local/index.html${hash}`);
            } else if (url.startsWith('file://')) {
                const hashMatch = url.match(/#.*$/);
                const hash = hashMatch ? hashMatch[0].substring(1) : '';
                mainWindow.loadFile(path.join(__dirname, "..", "fallback", "index.html"), { hash });
            } else {
                webContents.reload();
            }
            event.preventDefault();
        }
        if (input.key === 'F5') {
            const url = webContents.getURL();
            if (url.startsWith('app://')) {
                const hashMatch = url.match(/#.*$/);
                const hash = hashMatch ? hashMatch[0] : '';
                mainWindow.loadURL(`app://local/index.html${hash}`);
            } else if (url.startsWith('file://')) {
                const hashMatch = url.match(/#.*$/);
                const hash = hashMatch ? hashMatch[0].substring(1) : '';
                mainWindow.loadFile(path.join(__dirname, "..", "fallback", "index.html"), { hash });
            } else {
                webContents.reload();
            }
            event.preventDefault();
        }
    });

    // Context menu mặc định đã được vô hiệu hóa theo yêu cầu
    webContents.on('context-menu', (event, params) => {
        // Không hiển thị menu popup chuột phải
    });
});

protocol.registerSchemesAsPrivileged([
    {
        scheme: 'app',
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            corsEnabled: true,
            stream: true,
            bypassCSP: true
        }
    },
    {
        scheme: 'mediacors',
        privileges: {
            supportFetchAPI: true,
            bypassCSP: true,
            corsEnabled: true
        }
    },
    {
        scheme: 'media',
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            bypassCSP: true
        }
    }
]);

// C�? xác định có đang ở chế độ dev hay không
const express = require("express");
const cheerio = require("cheerio");
const puppeteer = require("puppeteer-extra");
const https = require("https");
const crypto = require("crypto");
const WebSocket = require("ws");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const util = require('util');
const execPromise = util.promisify(require('child_process').exec);

const { google } = require("googleapis");
const { OAuth2Client, GoogleAuth } = require("google-auth-library");
const { version } = require("./../package.json"); // Lấy version từ file package.json

// Không set cứng User Agent ở đây nữa, sẽ tự động bóc tách từ Chromium gốc ở bước khi App đã Ready

let serviceProcess = null;
let isApplyingAppUpdate = false;
const uploadsDir = path.join(app.getPath('userData'), 'uploads');

// Tạo thư mục nếu nó chưa tồn tại
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}



// =====================================================================
// Google Ads Keyword Planner IPC (ads:keywordIdeas)
// =====================================================================
const ADS_CLIENT_ID =
    process.env.ADS_CLIENT_ID ||
    "90514980593-9tqqkt4eobhee5aqrft3f6s5mpkakbp0.apps.googleusercontent.com";
const ADS_CLIENT_SECRET =
    process.env.ADS_CLIENT_SECRET || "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";
const ADS_DEVELOPER_TOKEN =
    process.env.ADS_DEVELOPER_TOKEN || "OsRSnxr4OiG6bfuG0RqVtw";
const ADS_REFRESH_TOKEN =
    process.env.ADS_REFRESH_TOKEN ||
    "1//0g2m3ngcIRj1zCgYIARAAGBASNwF-L9Irbur0YDEMdc0wcZ65b0gxav-3MUFMhqRKkAux2N0yIoGt60mNzTGqAJJrjSNYJIYPX4k";
const ADS_CUSTOMER_ID = process.env.ADS_CUSTOMER_ID || "6453144045";

let adsOauthClient = null;
if (ADS_CLIENT_ID && ADS_CLIENT_SECRET && ADS_REFRESH_TOKEN) {
    adsOauthClient = new OAuth2Client(
        ADS_CLIENT_ID,
        ADS_CLIENT_SECRET,
        "urn:ietf:wg:oauth:2.0:oob",
    );
    adsOauthClient.setCredentials({ refresh_token: ADS_REFRESH_TOKEN });
}

// ==== QUẢN LÝ BINARIES (FFmpeg, YT-DLP, Edge-TTS, Type...) ====
const binaries = {
    ffmpeg: null,
    ytdlp: null,
    edgeTts: null,
    typeLite: null,
    downloader: null
};

function loadBinaries() {
    const isWin = process.platform === "win32";
    const isMac = process.platform === "darwin";
    let results = [];
    let hasError = false;

    const getPath = (winName, macName, linuxName, label) => {
        let fileName = winName;
        if (isMac) fileName = macName;
        else if (!isWin && !isMac) fileName = linuxName; // For Linux and others
        
        let binPath = "";

        if (app.isPackaged) {
            // Khi đã đóng gói, file nằm thẳng trong thư mục resources
            binPath = path.join(process.resourcesPath, fileName);
        } else {
            // Khi chạy DEV (npm start)
            binPath = path.resolve(__dirname, "..", fileName);
        }

        if (fs.existsSync(binPath)) {
            if (!isWin) {
                try { fs.chmodSync(binPath, "755"); } catch (e) { }
            }
            return binPath;
        } else {
            hasError = true;
            results.push(`🔸 ${label}: KHÔNG TÌM THẤY tại ${binPath}`);
            return null;
        }
    };

    binaries.ffmpeg = getPath("ffmpeg-win.exe", "ffmpeg-macos", "ffmpeg-linux", "FFmpeg");
    binaries.ytdlp = getPath("yt-dlp-win.exe", "yt-dlp-macos", "yt-dlp-linux", "Youtube-DL");
    binaries.edgeTts = getPath("edge-tts-win.exe", "edge-tts-macos", "edge-tts-linux", "Edge-TTS");

    if (hasError) {
        dialog.showMessageBox({
            type: 'error',
            title: 'Lỗi Hệ Thống',
            message: 'Phát hiện thiếu file thực thi quan trọng!',
            detail: results.join("\n"),
            buttons: ['OK']
        });
    }
}

function sendNotification(title, body) {
    // Kiểm tra xem hệ thống có hỗ trợ thông báo không
    if (Notification.isSupported()) {
        new Notification({
            title: title,
            body: body,
            // icon: path.join(__dirname, 'assets/icon.png') // Thêm icon nếu muốn
        }).show();
    } else {
        // Fallback sang log nếu không hỗ trợ
        console.log(`[Notification]: ${title} - ${body}`);
    }
}

async function googleAdsGenerateKeywordIdeas({
    keywordText,
    customerId,
    language,
    geoTargetConstants,
}) {
    if (!adsOauthClient) {
        throw new Error(
            "Chưa cấu hình ADS_CLIENT_ID / ADS_CLIENT_SECRET / ADS_REFRESH_TOKEN",
        );
    }
    if (!ADS_DEVELOPER_TOKEN) {
        throw new Error("Chưa cấu hình ADS_DEVELOPER_TOKEN");
    }
    if (!customerId) {
        throw new Error("Thiếu ADS_CUSTOMER_ID");
    }
    if (!keywordText) {
        throw new Error("Thiếu keywordText");
    }

    const { token } = await adsOauthClient.getAccessToken();
    if (!token) {
        throw new Error("Không lấy được access token cho Google Ads");
    }

    const postData = JSON.stringify({
        customerId,
        language: language || "languageConstants/1004",
        geoTargetConstants:
            geoTargetConstants && geoTargetConstants.length
                ? geoTargetConstants
                : ["geoTargetConstants/2392"],
        keywordPlanNetwork: "GOOGLE_SEARCH",
        keywordSeed: {
            keywords: [keywordText],
        },
    });

    return await new Promise((resolve, reject) => {
        const req = https.request(
            {
                method: "POST",
                hostname: "googleads.googleapis.com",
                path: `/v16/customers/${customerId}:generateKeywordIdeas`,
                headers: {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(postData),
                    Authorization: `Bearer ${token}`,
                    "developer-token": ADS_DEVELOPER_TOKEN,
                },
            },
            (res) => {
                let raw = "";
                res.on("data", (chunk) => (raw += chunk.toString()));
                res.on("end", () => {
                    if (!raw) {
                        return reject(
                            new Error(
                                `Google Ads API trả v�? body rỗng (status ${res.statusCode})`,
                            ),
                        );
                    }

                    const contentType = (
                        res.headers["content-type"] || ""
                    ).toLowerCase();

                    if (!contentType.includes("application/json")) {
                        return reject(
                            new Error(
                                `Google Ads API trả v�? nội dung không phải JSON (status ${res.statusCode}). ` +
                                `Có thể Developer Token / tài khoản chưa được bật API. Preview: ${raw.slice(0, 200)}`,
                            ),
                        );
                    }

                    try {
                        const json = JSON.parse(raw);
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                            resolve(json);
                        } else {
                            reject(
                                new Error(
                                    json.error?.message ||
                                    `Google Ads API Error ${res.statusCode}`,
                                ),
                            );
                        }
                    } catch (e) {
                        reject(
                            new Error(
                                `Không parse được JSON từ Google Ads API (status ${res.statusCode}). Body: ${raw.slice(0, 200)}`,
                            ),
                        );
                    }
                });
            },
        );

        req.on("error", (err) => reject(err));
        req.write(postData);
        req.end();
    });
}

function startGoService() {
    const isPackaged = app.isPackaged;
    const platform = process.platform; // 'darwin' cho macOS, 'win32' cho Windows

    // Xác định tên file dựa trên OS
    const binName =
        platform === "win32" ? "gologin-core-win.exe" : "gologin-core-macos";

    // �?ư�?ng dẫn linh hoạt: dev lùi ra ngoài src/, packaged lấy từ Resources
    const binPath = isPackaged
        ? path.join(process.resourcesPath, binName)
        : path.join(__dirname, "..", "services", binName);

    sendToRenderer("tools-log", `[DEBUG]: Khởi chạy core tại ${binPath}`);

    if (!fs.existsSync(binPath)) {
        sendToRenderer(
            "tools-log",
            `[ERROR]: Không tìm thấy binary: ${binName}`,
        );
        return;
    }

    // Cấp quy�?n thực thi (chỉ cần thiết cho macOS)
    if (platform !== "win32") {
        try {
            fs.chmodSync(binPath, "755");
        } catch (e) {
            console.error("Lỗi cấp quy�?n macOS:", e);
        }
    }

    // Khởi chạy tiến trình
    serviceProcess = spawn(binPath, [], {
        cwd: path.dirname(binPath),
        stdio: ["inherit", "pipe", "pipe"],
    });

    serviceProcess.stdout.on("data", (data) => {
        const msg = data.toString();
        sendToRenderer("tools-log", `[CORE]: ${msg}`);
        if (msg.includes("GO-SERVICE-READY")) {
            sendToRenderer("tools-log", `[SYSTEM]: Core Engine đã sẵn sàng.`);
        }
    });

    serviceProcess.stderr.on("data", (data) => {
        sendToRenderer("tools-log", `[CORE-ERROR]: ${data.toString()}`);
    });
}

// ================= DOWNLOAD CORE =================

// Cập nhật hàm phụ này để đoán đuôi file chính xác
function inferExtFromUrl(url) {
    try {
        const u = new URL(url);
        // Kiểm tra link video Capcut/Dreamina
        if (u.href.includes('video/tos') || u.href.includes('mime_type=video_mp4')) {
            return '.mp4';
        }

        // Logic cũ của bạn cho ảnh
        const base = path.basename(u.pathname);
        const m = base.match(/\.(webp|jpg|jpeg|png|gif|avif|mp4)$/i);
        if (m) return "." + m[1].toLowerCase();
    } catch { }
    return ".jpg";
}

// 2. Hàm download giữ nguyên tên, nhưng xử lý được m�?i loại file binary
function downloadImage(url, outDir, filenamePrefix = "dreamina_") {
    return new Promise(async (resolve, reject) => {
        try {
            await fs.promises.mkdir(outDir, { recursive: true });

            // Logic nhận diện đuôi file mở rộng
            let ext = ".jpg";
            try {
                const u = new URL(url);
                // Kiểm tra nếu là link video từ Capcut/Dreamina
                if (u.href.includes('mime_type=video_mp4') || u.pathname.endsWith('.mp4')) {
                    ext = '.mp4';
                } else {
                    // Dùng hàm infer của bạn cho các trư�?ng hợp ảnh
                    ext = inferExtFromUrl(url);
                }
            } catch (e) {
                ext = ".jpg";
            }

            const hash = crypto.createHash("md5").update(url).digest("hex").slice(0, 10);
            const filename = `${filenamePrefix}${Date.now()}_${hash}${ext}`;
            const outPath = path.join(outDir, filename);

            const req = https.get(
                url,
                {
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
                        "Referer": "https://dreamina.capcut.com/",
                    },
                },
                (res) => {
                    // Xử lý Redirect (nếu có)
                    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                        https.get(res.headers.location, (r2) => {
                            const ws = fs.createWriteStream(outPath);
                            r2.pipe(ws);
                            ws.on("finish", () => resolve(outPath));
                        }).on("error", reject);
                        return;
                    }

                    if (res.statusCode !== 200) {
                        return reject(new Error(`HTTP ${res.statusCode}`));
                    }

                    const ws = fs.createWriteStream(outPath);
                    res.pipe(ws);
                    ws.on("finish", () => resolve(outPath));
                    ws.on("error", reject);
                }
            );
            req.on("error", reject);
        } catch (e) {
            reject(e);
        }
    });
}

// ================= DREAMINA ENTRY (AUTO DOWNLOAD) =================
// FULL CODE hàm createImageByDreamina (giữ nguyên tên)
function createImageByDreamina(_targetUrlWithUniqueID, uniqueID, options = {}) {
    const outDir = options.outDir || path.join(app.getPath("pictures"), "Dreamina");
    const maxImages = Number.isFinite(options.maxImages) ? options.maxImages : 100;
    const filenamePrefix = options.filenamePrefix || "dreamina_";

    if (!targetWindow || targetWindow.isDestroyed()) return;

    // --- Tự động Paste Prompt ---
    if (options.prompt) {
        const safePrompt = options.prompt.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$');
        targetWindow.webContents.executeJavaScript(`
            setTimeout(() => {
                const editor = document.querySelector('rich-textarea') || document.querySelector('p[data-placeholder]')?.parentElement || document.querySelector('div[contenteditable="true"]');
                if (editor) {
                    editor.focus();
                    document.execCommand('insertText', false, \`${safePrompt}\`);
                    
                    // Thử tìm nút Send và ấn tự động luôn sau 1 giây
                    setTimeout(() => {
                        const sendBtn = document.querySelector('button[aria-label*="Send message"], button[aria-label*="Gửi tin nhắn"], button.send-button');
                        if (sendBtn && !sendBtn.disabled) sendBtn.click();
                    }, 1000);
                }
            }, 3000);
        `).catch(err => console.log('Auto-paste prompt error:', err.message));
    }
    // ----------------------------

    const seen = new Set();
    let saved = 0;

    const onFound = async (_evt, payload) => {
        const src = payload?.src;
        if (!src || seen.has(src) || saved >= maxImages) return;
        seen.add(src);

        try {
            // downloadImage sẽ tự dùng inferExtFromUrl để lưu .mp4 hoặc .jpg
            const p = await downloadImage(src, outDir, filenamePrefix);
            saved += 1;

            const isVid = p.toLowerCase().endsWith('.mp4');
            sendToRenderer("tools-log", `[Dreamina] ${isVid ? '🎬 Video' : '✅ Ảnh'} đã tải: ${path.basename(p)}`);

            // Gửi action dreamina-downloaded để Renderer gắn ngược lại chương trình
            _evt.reply("tools-response", { action: "dreamina-downloaded", file: p, isVid });
        } catch (e) {
            sendToRenderer("tools-log", `[Dreamina] �?� Lỗi: ${e.message}`);
        }
    };

    ipcMain.on("dreamina:image-found", onFound);
    ipcMain.on("dreamina:debug", (_evt, msg) => sendToRenderer("tools-log", String(msg)));

    targetWindow.once("closed", () => {
        ipcMain.removeListener("dreamina:image-found", onFound);
    });
}

// Hàm dùng để set cookie vào session
async function setFacebookCookiesFromFile(cookieFilePath) {
    if (!fs.existsSync(cookieFilePath)) return false;
    const cookies = JSON.parse(fs.readFileSync(cookieFilePath, "utf-8"));

    for (const cookie of cookies) {
        // Bắt buộc có url khi set cookie cho Electron
        let url = "";

        if (cookie.secure) {
            url = `https://${cookie.domain.replace(/^\./, "")}${cookie.path}`;
        } else {
            url = `http://${cookie.domain.replace(/^\./, "")}${cookie.path}`;
        }

        try {
            await session.defaultSession.cookies.set({
                url,
                name: cookie.name,
                value: cookie.value,
                domain: cookie.domain,
                path: cookie.path,
                secure: cookie.secure,
                httpOnly: cookie.httpOnly,
                expirationDate: cookie.expires > 0 ? cookie.expires : undefined,
                sameSite: cookie.sameSite,
            });
        } catch (err) {
            console.log(`Set cookie ${cookie.name} lỗi:`, err.message);
        }
    }
    return true;
}

// ==== SCREENSHOT ====
async function captureOnlyTargetWindow(targetUrlWithUniqueID, uniqueID) {
    try {
        sendToRenderer("tools-log", "[Screenshot] Bắt đầu...");

        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        const screenshotPath = path.join(
            documentsDir,
            `screenshot-${timestamp}.png`,
        );

        sendToRenderer(
            "tools-log",
            "[Screenshot] �?ang fetch Chrome remote debug...",
        );

        const res = await fetch(`http://localhost:${REMOTE_DEBUG_PORT}/json/version`);
        const json = await res.json();
        const browser = await puppeteer.connect({
            browserWSEndpoint: json.webSocketDebuggerUrl,
            defaultViewport: null,
        });

        sendToRenderer("tools-log", "[Screenshot] Puppeteer đã connect.");

        const pages = await browser.pages();
        sendToRenderer("tools-log", `[Screenshot] Có ${pages.length} page.`);

        let matchedPage = null;
        for (const page of pages) {
            const pageUrl = page.url();
            sendToRenderer("tools-log", `[Screenshot] Page URL: ${pageUrl}`);
            if (pageUrl.includes(`uniqueID=${uniqueID}`)) {
                matchedPage = page;
                break;
            }
        }

        if (!matchedPage) {
            sendToRenderer(
                "tools-log",
                `[Screenshot] �?� Không tìm thấy page có uniqueID=${uniqueID}`,
            );
            await browser.disconnect();
            return;
        }

        await matchedPage.screenshot({
            path: screenshotPath,
            fullPage: true,
        });

        sendToRenderer(
            "tools-log",
            `[Screenshot] ✅ �?ã chụp ảnh: ${screenshotPath}`,
        );

        await browser.disconnect();
        if (targetWindow) targetWindow.close();
    } catch (err) {
        sendToRenderer(
            "tools-log",
            `[Screenshot] �?� Lỗi khi chụp ảnh: ${err.message}`,
        );
        if (targetWindow) targetWindow.close();
    }
}

async function getFacebookCookies(uniqueID, event) {
    try {
        sendToRenderer(
            "tools-log",
            `[FB-GetCookie] �?ang tìm page với uniqueID=${uniqueID}...`,
        );

        const res = await fetch(`http://localhost:${REMOTE_DEBUG_PORT}/json/version`);
        const json = await res.json();
        const browser = await puppeteer.connect({
            browserWSEndpoint: json.webSocketDebuggerUrl,
            defaultViewport: null,
        });

        const pages = await browser.pages();
        let matchedPage = null;

        for (const page of pages) {
            const pageUrl = page.url();
            if (pageUrl.includes(`uniqueID=${uniqueID}`)) {
                matchedPage = page;
                break;
            }
        }

        if (!matchedPage) {
            sendToRenderer(
                "tools-log",
                `[FB-GetCookie] �?� Không tìm thấy page có uniqueID=${uniqueID}`,
            );
            event.reply("tools-response", {
                error: `Không tìm thấy tab đăng nhập Facebook!`,
            });
            await browser.disconnect();
            return;
        }

        const cookies = await matchedPage.cookies();
        // Lưu file vào Documents
        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        const cookiePath = path.join(
            documentsDir,
            `fb-cookies-${timestamp}.json`,
        );
        fs.writeFileSync(cookiePath, JSON.stringify(cookies, null, 2), "utf-8");

        sendToRenderer(
            "tools-log",
            `[FB-GetCookie] �?ã lưu cookies vào: ${cookiePath}`,
        );

        // Trả cookie v�? UI
        event.reply("tools-response", {
            action: "get-facebook-cookies",
            success: true,
            cookies,
            file: cookiePath,
        });

        await browser.disconnect();
        if (targetWindow) targetWindow.close();
    } catch (err) {
        sendToRenderer("tools-log", `[FB-GetCookie] �?� Lỗi: ${err.message}`);
        event.reply("tools-response", { error: err.message });
        if (targetWindow) targetWindow.close();
    }
}

async function connectApps(targetUrlWithUniqueID, uniqueID) {
    try {
        sendToRenderer("tools-log", "[FB-Login] Bắt đầu...");

        const res = await fetch(`http://localhost:${REMOTE_DEBUG_PORT}/json/version`);
        const json = await res.json();
        const browser = await puppeteer.connect({
            browserWSEndpoint: json.webSocketDebuggerUrl,
            defaultViewport: null,
        });

        sendToRenderer("tools-log", "[FB-Login] Puppeteer đã connect.");

        const pages = await browser.pages();
        sendToRenderer("tools-log", `[FB-Login] Có ${pages.length} page.`);

        let matchedPage = null;
        for (const page of pages) {
            const pageUrl = page.url();

            sendToRenderer("tools-log", `[FB-Login] Page URL: ${pageUrl}`);

            if (pageUrl.includes(`uniqueID=${uniqueID}`)) {
                matchedPage = page;
                break;
            }
        }

        if (!matchedPage) {
            sendToRenderer(
                "tools-log",
                `[FB-Login] �?� Không tìm thấy page có uniqueID=${uniqueID}`,
            );
            await browser.disconnect();
            return;
        }

        sendToRenderer(
            "tools-log",
            `[FB-Login] �?ã tìm thấy tab Facebook cần đăng nhập!`,
        );

        // Tùy mục tiêu, ví dụ: lấy cookie sau khi user tự login
        // Ch�? user login, bạn có thể ch�? đến khi url đổi sang https://www.facebook.com/?sk=welcome hoặc cookie đầy đủ
        // Ở đây mình lấy cookies luôn sau 20s (hoặc bạn có thể trigger bằng nút trên giao diện, hoặc logic thông minh hơn)
        setTimeout(async () => {
            const cookies = await matchedPage.cookies();
            sendToRenderer(
                "tools-log",
                `[FB-Login] Cookie sau login: ${JSON.stringify(cookies)}`,
            );
            // Bạn có thể lưu cookies vào file hoặc gửi trả v�? renderer nếu cần
            await browser.disconnect();
            if (targetWindow) targetWindow.close();
        }, 200000); // ch�? 200s, tuỳ ý
    } catch (err) {
        sendToRenderer("tools-log", `[FB-Login] �?� Lỗi: ${err.message}`);
        if (targetWindow) targetWindow.close();
    }
}

async function websiteCrawl(
    targetUrlWithUniqueID,
    uniqueID,
    selector = [],
    model,
) {
    try {
        sendToRenderer("tools-log", "[Website-Crawl] Bắt đầu...");

        const res = await fetch(`http://localhost:${REMOTE_DEBUG_PORT}/json/version`);
        const json = await res.json();
        const browser = await puppeteer.connect({
            browserWSEndpoint: json.webSocketDebuggerUrl,
            defaultViewport: null,
        });

        const pages = await browser.pages();
        const matchedPage = pages.find((page) =>
            page.url().includes(`uniqueID=${uniqueID}`),
        );

        if (!matchedPage) {
            sendToRenderer(
                "tools-log",
                `[Website-Crawl] �?� Không tìm thấy tab có uniqueID=${uniqueID}`,
            );
            await browser.disconnect();
            return;
        }

        const html = await matchedPage.content();
        const results = await Promise.all(
            selector.map(async (item) => {
                try {
                    const res = await parseSelector({
                        instruction: item.value,
                        html,
                        model,
                    });
                    return { key: item.key, value: res.value };
                } catch (err) {
                    sendToRenderer(
                        "tools-log",
                        `[Gemini] �?� Lỗi xử lý "${item.key}": ${err.message}`,
                    );
                    return { key: item.key, value: "" };
                }
            }),
        );

        const data = {};
        results.forEach(({ key, value }) => {
            data[key] = value;
        });

        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        const jsonPath = path.join(
            documentsDir,
            `website-crawled-${timestamp}.json`,
        );

        fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), "utf-8");
        sendToRenderer("tools-log", `✅ �?ã lưu dữ liệu JSON: ${jsonPath}`);

        await browser.disconnect();
        if (targetWindow) targetWindow.close();
    } catch (err) {
        sendToRenderer("tools-log", `[Website-Crawl] �?� Lỗi: ${err.message}`);
        if (targetWindow) targetWindow.close();
    }
}

function canonicalizeFacebookVideoUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    let u = rawUrl.trim();
    if (!u || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u) || u.startsWith("file://")) return null;
    // Giải mã link redirect l.facebook.com hoặc URL bị mã hóa query
    if (/l\.facebook\.com\/l\.php\?/i.test(u)) {
        try {
            const inner = new URL(u).searchParams.get("u");
            if (inner) u = inner.trim();
        } catch (_) {}
    } else if (/%2F(?:watch|reel|videos)/i.test(u) || /v%3D\d{6,25}/i.test(u)) {
        try {
            u = decodeURIComponent(u);
        } catch (_) {}
    }
    if (!u || u.includes("/hashtag/")) return null;
    const reelMatch = u.match(/\/reels?\/(\d{6,25})/i);
    if (reelMatch) return `https://www.facebook.com/reel/${reelMatch[1]}`;
    const watchMatch = u.match(/\/watch\/?\?[^#]*\bv=(\d{6,25})/i);
    if (watchMatch) return `https://www.facebook.com/watch/?v=${watchMatch[1]}`;
    const videoPhpMatch = u.match(/\/video\.php\?[^#]*\bv=(\d{6,25})/i);
    if (videoPhpMatch) return `https://www.facebook.com/watch/?v=${videoPhpMatch[1]}`;
    const videosMatch = u.match(/\/videos\/(?:[^/?#]+\/)*?(?:vb\.\d+\/)?(\d{6,25})(?:[/?#]|$)/i);
    if (videosMatch) return `https://www.facebook.com/watch/?v=${videosMatch[1]}`;
    const shareReelMatch = u.match(/\/share\/r\/([a-zA-Z0-9_-]+)/i);
    if (shareReelMatch) return `https://www.facebook.com/share/r/${shareReelMatch[1]}/`;
    const shareVidMatch = u.match(/\/share\/v\/([a-zA-Z0-9_-]+)/i);
    if (shareVidMatch) return `https://www.facebook.com/share/v/${shareVidMatch[1]}/`;
    const fbWatchMatch = u.match(/https?:\/\/(?:www\.)?fb\.watch\/([a-zA-Z0-9_-]+)/i);
    if (fbWatchMatch) return `https://fb.watch/${fbWatchMatch[1]}/`;
    return null;
}

function cleanFacebookPostPermalink(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    const u = rawUrl.trim();
    if (!u || !/^https?:\/\//i.test(u)) return null;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u) || u.includes("/hashtag/")) return null;
    const canonVid = canonicalizeFacebookVideoUrl(u);
    if (canonVid) return canonVid;
    if (!/(\/posts\/|\/permalink\/|story_fbid=|pfbid|\/photo\/?\?)/i.test(u)) return null;
    try {
        const parsed = new URL(u);
        for (const key of Array.from(parsed.searchParams.keys())) {
            if (/^(__cft__|__tn__|ref|mibextid|rdid|share_url|comment_id|reply_comment_id|notif_id|notif_t|acontext)/i.test(key)) {
                parsed.searchParams.delete(key);
            }
        }
        return parsed.toString().replace(/\?$/, "");
    } catch (_) {
        return u.split("&__cft__")[0].split("?__cft__")[0];
    }
}

function extractFacebookPostsFromHTML(html, facegroup, storySelector, postContainerSelector, profileNameSelector, seeMoreText) {
    if (!html) return [];
    const $ = cheerio.load(html);
    const results = [];
    const seenNodes = new Set();
    const candidates = [];

    const storyAttrSelector = storySelector && storySelector.startsWith("[")
        ? storySelector
        : `[${storySelector || 'data-ad-rendering-role="story_message"'}]`;
    const profileAttrSelector = profileNameSelector && profileNameSelector.startsWith("[")
        ? profileNameSelector
        : `[${profileNameSelector || 'data-ad-rendering-role="profile_name"'}]`;

    const isCommentArticle = (el) => {
        const $el = $(el);
        const aria = ($el.attr("aria-label") || "").toLowerCase();
        if (/(bình luận|comment|trả lời|reply)/i.test(aria)) return true;
        if ($el.parents('div[role="article"]').length > 0) return true;
        return false;
    };

    const addCandidate = (el) => {
        if (!el || seenNodes.has(el)) return;
        if (isCommentArticle(el)) return;
        seenNodes.add(el);
        candidates.push(el);
    };

    // 1) Ưu tiên các bài viết dạng div[role="article"] cấp ngoài cùng (tương thích News Feed & Group)
    $('div[role="article"]').each((_, el) => addCandidate(el));

    // 2) Bổ sung các FeedUnit / aria-posinset trên News Feed trang chủ
    $('[data-pagelet^="FeedUnit"], div[aria-posinset]').each((_, el) => {
        const innerArticle = $(el).find('div[role="article"]').filter((__, a) => !isCommentArticle(a)).first();
        if (innerArticle.length) {
            addCandidate(innerArticle[0]);
        } else {
            addCandidate(el);
        }
    });

    // 3) Bổ sung theo story_message leo ngược lên container bài viết (phòng Facebook đổi class)
    $(`${storyAttrSelector}, [data-ad-preview="message"]`).each((_, msgEl) => {
        const container = $(msgEl).closest('div[role="article"], [data-pagelet^="FeedUnit"], div[aria-posinset], .x1yztbdb');
        if (container.length) addCandidate(container[0]);
    });

    // 4) Fallback theo postContainerSelector người dùng truyền vào
    if (postContainerSelector) {
        try {
            $(postContainerSelector).each((_, el) => addCandidate(el));
        } catch (_) {}
    }

    const uiNoiseRegex = /^(thích|bình luận|chia sẻ|gửi|xem thêm|see more|xem bản dịch|see translation|xem thêm bình luận|view more comments|theo dõi|follow|tham gia|join|viết bình luận|write a comment)$/i;

    candidates.forEach((element, idx) => {
        const post = $(element).clone();

        // Loại bỏ bình luận lồng bên trong để tránh lẫn text/ảnh bình luận vào nội dung bài viết
        post.find('div[role="article"]').remove();

        // Bỏ qua bài quảng cáo "Được tài trợ" / "Sponsored" trên News Feed trang chủ
        const headerOnly = post.clone();
        headerOnly.find(`${storyAttrSelector}, [data-ad-preview="message"]`).remove();
        const headerText = headerOnly.text().replace(/\s+/g, " ");
        if (headerText.toLowerCase().includes("được tài trợ") || /\bsponsored\b/i.test(headerText)) {
            return;
        }

        // --- 1. LẤY MẢNG HREF & LỌC THỜI GIAN ---
        let postUrls = [];
        let timeText = "";

        post.find('a[role="link"], a[href]').each((_, el) => {
            const txt = $(el).text().trim();
            const txtLower = txt.toLowerCase();
            const href = $(el).attr("href");

            if (href && href !== "#" && !href.startsWith("mailto:") && !href.startsWith("javascript:")) {
                const fullHref = href.startsWith("http") ? href : `https://www.facebook.com${href}`;
                postUrls.push(fullHref);
            }

            if (
                !timeText &&
                txt.length <= 40 &&
                (/(vừa xong|just now|hôm qua|yesterday)/i.test(txtLower) ||
                    /^\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|s|m|h|d|w|y|hr|hrs|min|mins|thg|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?=$|\s|[·.,])/i.test(txtLower))
            ) {
                timeText = txt;
            }
        });

        if (!timeText) timeText = "Unknown time";
        postUrls = [...new Set(postUrls)];

        // --- 2. LẤY TÁC GIẢ ---
        let authorName = "N/A";
        let authorLink = "";
        let aTag = post.find(profileAttrSelector).find('a[role="link"], a[href]').first();
        if (!aTag.length) {
            aTag = post.find('h2 a[role="link"], h3 a[role="link"], h4 a[role="link"], strong a[role="link"]').first();
        }
        if (aTag.length) {
            authorName = aTag.text().replace(/\s+/g, " ").replace(/·\s*(theo dõi|tham gia|follow|join).*$/i, "").trim() || "N/A";
            const href = aTag.attr("href");
            if (href && href !== "#") {
                authorLink = href.startsWith("http") ? href : `https://www.facebook.com${href}`;
            }
        }
        if (authorName === "N/A") {
            const headingText = post.find('h2, h3, h4').first().text().replace(/\s+/g, " ").replace(/·\s*(theo dõi|tham gia|follow|join).*$/i, "").trim();
            if (headingText && headingText.length <= 120) {
                authorName = headingText;
            }
        }

        // --- 3. LẤY NỘI DUNG VĂN BẢN (TEXT) ---
        let contentEl = post.find(storyAttrSelector);
        if (!contentEl.length) {
            contentEl = post.find('[data-ad-preview="message"]');
        }

        let content = "";
        if (contentEl.length) {
            content = contentEl.text().trim();
        } else {
            const parts = [];
            post.find('div[dir="auto"]').each((_, el) => {
                const t = $(el).text().trim();
                if (t && t.length >= 15 && !uiNoiseRegex.test(t) && t !== authorName) {
                    parts.push(t);
                }
            });
            content = [...new Set(parts)].join("\n").trim();
        }

        // Làm sạch cụm "Xem thêm" / "See more" / "Ẩn bớt" / "See less"
        const escapedSeeMore = (seeMoreText || "Xem thêm").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        content = content
            .replace(new RegExp(`(\\.{2,3}|…)?\\s*(${escapedSeeMore}|See more|Ẩn bớt|See less)\\s*$`, "i"), "")
            .trim();

        // Đọc metadata sống (React Fiber / <video>) được gắn từ webview trước khi chụp HTML
        let liveMedia = {};
        try {
            const rawMediaAttr = $(element).attr("data-aitype-fb-media") || post.find("[data-aitype-fb-media]").first().attr("data-aitype-fb-media");
            if (rawMediaAttr) {
                liveMedia = JSON.parse(rawMediaAttr) || {};
            }
        } catch (_) {}

        // --- 4. HÌNH ẢNH (IMAGES) ---
        const images = [];
        post.find("img").each((_, img) => {
            const srcUrl = $(img).attr("src");
            const alt = ($(img).attr("alt") || "").toLowerCase();
            const w = parseInt($(img).attr("width") || "0", 10);
            const h = parseInt($(img).attr("height") || "0", 10);
            if (
                srcUrl &&
                srcUrl.includes("scontent") &&
                !alt.includes("hồ sơ") &&
                !alt.includes("profile") &&
                !alt.includes("ảnh đại diện") &&
                !(w > 0 && w <= 64 && h > 0 && h <= 64)
            ) {
                images.push(srcUrl);
            }
        });

        const finalImages = [...new Set(images)];

        // --- 5. VIDEO LINK & PERMALINK ---
        let domVideoUrl = null;
        post.find('a[href*="/videos/"], a[href*="/watch"], a[href*="/reel"], a[href*="/share/v/"], a[href*="/share/r/"], a[href*="video.php"], a[href*="fb.watch"]').each((_, el) => {
            if (domVideoUrl) return;
            const candidate = $(el).attr("href") || "";
            const fullCandidate = candidate.startsWith("http") ? candidate : `https://www.facebook.com${candidate}`;
            const canonical = canonicalizeFacebookVideoUrl(fullCandidate);
            if (canonical) {
                domVideoUrl = canonical;
            }
        });

        let videoPageUrl = canonicalizeFacebookVideoUrl(liveMedia.videoPageUrl) || domVideoUrl || null;
        const resolvedVideoId = liveMedia.videoId && /^\d{6,25}$/.test(String(liveMedia.videoId)) ? String(liveMedia.videoId) : null;
        if (!videoPageUrl && resolvedVideoId) {
            videoPageUrl = liveMedia.isReel
                ? `https://www.facebook.com/reel/${resolvedVideoId}`
                : `https://www.facebook.com/watch/?v=${resolvedVideoId}`;
        }

        let postPermalink = liveMedia.postPermalink || null;
        if (postPermalink && !postPermalink.startsWith("http")) {
            postPermalink = `https://www.facebook.com${postPermalink}`;
        }
        const canonicalPermalinkVideo = canonicalizeFacebookVideoUrl(postPermalink);
        if (!videoPageUrl && canonicalPermalinkVideo) {
            videoPageUrl = canonicalPermalinkVideo;
        }
        const cleanPermalink = cleanFacebookPostPermalink(postPermalink);

        // Ưu tiên đưa link video chuẩn (watch/?v= hoặc reel/) và permalink sạch lên đầu mảng href
        const priorityLinks = [];
        if (videoPageUrl) priorityLinks.push(videoPageUrl);
        if (cleanPermalink) priorityLinks.push(cleanPermalink);
        for (const u of postUrls) {
            if (u.includes("/hashtag/")) continue;
            const canonVid = canonicalizeFacebookVideoUrl(u);
            if (canonVid) {
                priorityLinks.push(canonVid);
            } else {
                const cleanPost = cleanFacebookPostPermalink(u);
                if (cleanPost) priorityLinks.push(cleanPost);
            }
        }
        const remainingLinks = postUrls.filter(
            (u) => !priorityLinks.includes(u) && !u.includes("/hashtag/") && !(/\/watch\/?(\?|$)/i.test(u) && !canonicalizeFacebookVideoUrl(u))
        );
        postUrls = [...new Set([...priorityLinks, ...remainingLinks])];

        const hasVideo = Boolean(
            liveMedia.hasVideo ||
            post.find("video").length > 0 ||
            videoPageUrl ||
            resolvedVideoId ||
            liveMedia.directMp4Url
        );

        if (hasVideo && !videoPageUrl) {
            for (const u of postUrls) {
                const canonVid = canonicalizeFacebookVideoUrl(u);
                if (canonVid) {
                    videoPageUrl = canonVid;
                    break;
                }
            }
            if (!videoPageUrl) {
                for (const u of postUrls) {
                    const cleanPost = cleanFacebookPostPermalink(u);
                    if (cleanPost) {
                        videoPageUrl = cleanPost;
                        break;
                    }
                }
            }
        }

        // Bỏ qua các khối DOM trống không có nội dung lẫn media
        if (!content && finalImages.length === 0 && !hasVideo) {
            return;
        }

        // --- 6. TƯƠNG TÁC ---
        const reactions = post.find('[aria-label*="cảm xúc"], [aria-label*="reactions"], [aria-label*="All reactions"]').attr("aria-label") || "0";
        let commentCount = "0", shareCount = "0";
        post.find('div[role="button"], span[role="button"]').each((_, btn) => {
            const txt = $(btn).text().toLowerCase();
            if (txt.includes("bình luận") || txt.includes("comment")) commentCount = txt.replace(/[^0-9kKmM.,]/g, "") || commentCount;
            if (txt.includes("chia sẻ") || txt.includes("share")) shareCount = txt.replace(/[^0-9kKmM.,]/g, "") || shareCount;
        });

        results.push({
            facegroup,
            href: postUrls,
            author: { name: authorName, link: authorLink },
            time: timeText,
            text: content,
            images: finalImages,
            hasVideo,
            videoId: resolvedVideoId,
            isReel: Boolean(liveMedia.isReel || (videoPageUrl && /\/reel\//i.test(videoPageUrl))),
            video: videoPageUrl,
            videoUrl: videoPageUrl,
            videoLocal: null,
            videoPoster: liveMedia.posterUrl || null,
            videoDirectUrl: liveMedia.directMp4Url || null,
            reactions: reactions,
            commentCount,
            shareCount,
            used: 0,
            uuid: Date.now() * 1000 + idx
        });
    });

    return results;
}

async function downloadFacebookImage(url, destDir) {
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }
    const filename = "fb_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5) + ".jpg";
    const destPath = path.join(destDir, filename);

    return new Promise((resolve) => {
        const client = url.startsWith("https") ? https : http;
        client.get(url, (res) => {
            if (res.statusCode !== 200) {
                return resolve(url);
            }
            const file = fs.createWriteStream(destPath);
            res.pipe(file);
            file.on("finish", () => {
                file.close(() => resolve(`http://localhost:${fallbackPort}/data/facebook/${filename}`));
            });
            file.on("error", () => {
                fs.unlink(destPath, () => {});
                resolve(url);
            });
        }).on("error", () => resolve(url));
    });
}

async function writeFacebookSessionCookies(fbWc, destDir) {
    try {
        const cookieMap = new Map();
        const sessions = [];
        if (fbWc && !fbWc.isDestroyed() && fbWc.session) sessions.push(fbWc.session);
        if (session.defaultSession && !sessions.includes(session.defaultSession)) {
            sessions.push(session.defaultSession);
        }
        try {
            const wvSess = session.fromPartition("persist:gemini-webview");
            if (wvSess && !sessions.includes(wvSess)) sessions.push(wvSess);
        } catch (_) {}

        for (const sess of sessions) {
            try {
                const list = await sess.cookies.get({});
                for (const c of list) {
                    const dom = String(c.domain || "").toLowerCase();
                    if (!dom.includes("facebook.com") && !dom.includes("fbcdn.net")) continue;
                    const normalizedDom = dom.startsWith(".") ? dom : `.${dom}`;
                    const includeSub = normalizedDom.startsWith(".") ? "TRUE" : "FALSE";
                    const p = c.path || "/";
                    const secure = c.secure ? "TRUE" : "FALSE";
                    const exp = c.expirationDate ? Math.round(c.expirationDate) : 0;
                    const line = `${normalizedDom}\t${includeSub}\t${p}\t${secure}\t${exp}\t${c.name}\t${c.value}`;
                    cookieMap.set(`${normalizedDom}|${p}|${c.name}`, line);
                }
            } catch (_) {}
        }

        if (cookieMap.size === 0) return null;
        const header = "# Netscape HTTP Cookie File\n# Generated by AI.Type\n\n";
        const cookiePath = path.join(
            destDir && fs.existsSync(destDir) ? destDir : app.getPath("temp"),
            `fb_cookies_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.txt`
        );
        fs.writeFileSync(cookiePath, header + Array.from(cookieMap.values()).join("\n") + "\n", "utf8");
        return cookiePath;
    } catch (_) {
        return null;
    }
}

function extractFacebookVideoIdFromUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    const u = rawUrl.trim();
    const m =
        u.match(/\/reels?\/(\d{6,25})/i) ||
        u.match(/\/watch\/?\?[^#]*\bv=(\d{6,25})/i) ||
        u.match(/\/video\.php\?[^#]*\bv=(\d{6,25})/i) ||
        u.match(/\/videos\/(?:[^/?#]+\/)*?(?:vb\.\d+\/)?(\d{6,25})(?:[/?#]|$)/i);
    return m ? m[1] : null;
}

async function downloadFacebookVideo({ directMp4Url, videoPageUrl, videoId, destDir, fbWc, isCancelled }) {
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }
    const maxBytes = 120 * 1024 * 1024; // Giới hạn 120MB tránh treo khi gặp livestream/video quá dài
    const resolvedId =
        (videoId && /^\d{6,25}$/.test(String(videoId)) ? String(videoId) : null) ||
        extractFacebookVideoIdFromUrl(videoPageUrl);
    const filename = resolvedId
        ? `fb_vid_${resolvedId}.mp4`
        : "fb_vid_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7) + ".mp4";
    const destPath = path.join(destDir, filename);

    // Nếu đã có sẵn file MP4 theo videoId trên máy -> trả về ngay không cần tải lại
    if (resolvedId && fs.existsSync(destPath)) {
        try {
            if (fs.statSync(destPath).size > 15000) {
                return {
                    localUrl: `http://localhost:${fallbackPort}/data/facebook/${filename}`,
                    localPath: destPath,
                    cached: true,
                };
            }
            fs.unlinkSync(destPath);
        } catch (_) {}
    }

    // Bước 1: Nếu đã trích được link MP4 trực tiếp từ React Fiber -> tải thẳng cực nhanh
    if (directMp4Url && /^https?:\/\//i.test(directMp4Url) && !directMp4Url.startsWith("blob:")) {
        try {
            const resp = await fetch(directMp4Url, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                    "Referer": "https://www.facebook.com/",
                },
                signal: AbortSignal.timeout(45000),
            });
            const ctype = String(resp.headers.get("content-type") || "").toLowerCase();
            const clen = Number(resp.headers.get("content-length") || 0);
            if (resp.ok && !ctype.includes("text/html") && (clen === 0 || clen <= maxBytes) && resp.body) {
                const ws = fs.createWriteStream(destPath);
                const reader = resp.body.getReader();
                let written = 0;
                let aborted = false;
                try {
                    while (true) {
                        if (isCancelled && isCancelled()) {
                            aborted = true;
                            break;
                        }
                        const { done, value } = await reader.read();
                        if (done) break;
                        written += value.byteLength;
                        if (written > maxBytes) {
                            aborted = true;
                            break;
                        }
                        ws.write(Buffer.from(value));
                    }
                } finally {
                    try { await reader.cancel(); } catch (_) {}
                    await new Promise((r) => ws.end(r));
                }
                if (!aborted && fs.existsSync(destPath) && fs.statSync(destPath).size > 15000) {
                    return {
                        localUrl: `http://localhost:${fallbackPort}/data/facebook/${filename}`,
                        localPath: destPath,
                    };
                }
                try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
            }
        } catch (directErr) {
            try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
            console.warn("[FB-Crawl] Tải trực tiếp MP4 thất bại, chuyển sang yt-dlp:", directErr?.message || directErr);
        }
    }

    // Bước 2: Dùng yt-dlp (thử không cookie trước cho reel/watch công khai, sau đó thử kèm cookie phiên webview cho nhóm kín)
    let lastError = "";
    if (videoPageUrl && /^https?:\/\//i.test(videoPageUrl) && (!isCancelled || !isCancelled())) {
        const ytdlpPath = binaries.ytdlp || "yt-dlp";
        let tempCookiePath = null;
        try {
            const runYtDlp = (useCookie) => new Promise((resolve) => {
                const args = [
                    "--no-warnings",
                    "--no-progress",
                    "--no-playlist",
                    "--force-overwrites",
                    "--js-runtimes", "node",
                    "--max-filesize", "120M",
                    "-f", "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best",
                    "--merge-output-format", "mp4",
                    "-o", destPath,
                ];
                if (binaries.ffmpeg && fs.existsSync(binaries.ffmpeg)) {
                    args.push("--ffmpeg-location", binaries.ffmpeg);
                }
                if (useCookie && tempCookiePath && fs.existsSync(tempCookiePath)) {
                    args.push("--cookies", tempCookiePath);
                }
                args.push(videoPageUrl);

                let stderrBuf = "";
                const child = spawn(ytdlpPath, args, { stdio: ["ignore", "pipe", "pipe"] });
                if (child.stdout) {
                    child.stdout.on("data", () => {});
                }
                if (child.stderr) {
                    child.stderr.on("data", (chunk) => {
                        stderrBuf = (stderrBuf + chunk.toString()).slice(-1500);
                    });
                }

                const timer = setTimeout(() => {
                    lastError = "Hết thời gian tải video (90s)";
                    try { child.kill("SIGKILL"); } catch (_) {}
                    resolve(false);
                }, 90000);

                child.on("error", (err) => {
                    clearTimeout(timer);
                    lastError = err?.message || String(err);
                    resolve(false);
                });
                child.on("close", (code) => {
                    clearTimeout(timer);
                    const ok = code === 0 && fs.existsSync(destPath) && fs.statSync(destPath).size > 15000;
                    if (!ok && stderrBuf.trim()) {
                        lastError = stderrBuf.trim().split("\n").slice(-3).join(" | ");
                    }
                    resolve(ok);
                });
            });

            let ok = await runYtDlp(false);
            if (!ok && (!isCancelled || !isCancelled())) {
                try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
                tempCookiePath = await writeFacebookSessionCookies(fbWc, app.getPath("temp"));
                if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                    ok = await runYtDlp(true);
                }
            }
            if (ok) {
                return {
                    localUrl: `http://localhost:${fallbackPort}/data/facebook/${filename}`,
                    localPath: destPath,
                };
            }
            if (lastError) {
                console.warn(`[FB-Crawl] yt-dlp thất bại (${videoPageUrl}): ${lastError}`);
            }
            try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
        } catch (ytErr) {
            try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
            lastError = ytErr?.message || String(ytErr);
            console.warn("[FB-Crawl] yt-dlp không tải được video Facebook:", lastError);
        } finally {
            if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                try { fs.unlinkSync(tempCookiePath); } catch (_) {}
            }
        }
    }

    return { localUrl: null, localPath: null, error: lastError || null };
}

ipcMain.handle("download-facebook-video-local", async (event, payload) => {
    try {
        const rawUrl = String(payload?.videoUrl || payload?.url || "").trim();
        const canonicalUrl = canonicalizeFacebookVideoUrl(rawUrl) || cleanFacebookPostPermalink(rawUrl) || rawUrl;
        const videoId =
            (payload?.videoId && /^\d{6,25}$/.test(String(payload.videoId)) ? String(payload.videoId) : null) ||
            extractFacebookVideoIdFromUrl(canonicalUrl);
        const destDir = path.join(os.homedir(), "Documents", "ai.type", "data", "facebook");

        if (videoId) {
            const cachedFilename = `fb_vid_${videoId}.mp4`;
            const cachedPath = path.join(destDir, cachedFilename);
            if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 15000) {
                return {
                    success: true,
                    cached: true,
                    localUrl: `http://localhost:${fallbackPort}/data/facebook/${cachedFilename}`,
                    localPath: cachedPath,
                    videoUrl: canonicalUrl,
                };
            }
        }

        if (payload?.checkOnly) {
            return { success: false, cached: false, localUrl: null };
        }

        if (!canonicalUrl || !/^https?:\/\//i.test(canonicalUrl)) {
            return { success: false, error: "Đường dẫn video Facebook không hợp lệ." };
        }

        const fbWc = findFacebookWebContents(null, null, true);
        const dlRes = await downloadFacebookVideo({
            directMp4Url: payload?.directMp4Url || null,
            videoPageUrl: canonicalUrl,
            videoId,
            destDir,
            fbWc,
        });

        if (dlRes && dlRes.localUrl) {
            return {
                success: true,
                cached: Boolean(dlRes.cached),
                localUrl: dlRes.localUrl,
                localPath: dlRes.localPath,
                videoUrl: canonicalUrl,
            };
        }
        return {
            success: false,
            localUrl: null,
            error: dlRes?.error || "Không thể tải video từ Facebook.",
        };
    } catch (err) {
        return { success: false, localUrl: null, error: err?.message || String(err) };
    }
});

ipcMain.handle("share-to-facebook-webview", async (event, payload) => {
    const caption = String(payload?.caption || "").trim();
    const images = Array.isArray(payload?.images) ? payload.images : [];
    const videoLocal = payload?.videoLocal ? String(payload.videoLocal).trim() : "";
    const videoUrl = payload?.videoUrl ? String(payload.videoUrl).trim() : "";
    const videoId = payload?.videoId ? String(payload.videoId).trim() : "";
    const hasExplicitMediaSelection = Boolean(payload?.hasExplicitMediaSelection);
    const destDir = path.join(os.homedir(), "Documents", "ai.type", "data", "facebook");

    if (caption) {
        try { clipboard.writeText(caption); } catch (_) {}
    }

    // 1. Chuẩn bị danh sách tệp ảnh / video thật trên ổ cứng theo đúng lựa chọn media của người dùng
    const uploadFiles = [];
    const seenUploadPaths = new Set();
    let videoCount = 0;
    let imageCount = 0;
    let mediaKind = "text";

    const pushUploadFile = (filePath) => {
        if (!filePath || seenUploadPaths.has(filePath)) return false;
        seenUploadPaths.add(filePath);
        uploadFiles.push(filePath);
        return true;
    };

    try {
        if (!fs.existsSync(destDir)) {
            fs.mkdirSync(destDir, { recursive: true });
        }

        // Giải quyết video nếu có truyền lên (khi người dùng chọn video hoặc chưa chọn media cụ thể nào)
        let localVideoPath = "";
        if (videoLocal) {
            const p = resolveLocalMediaFilePath(videoLocal);
            if (p && fs.existsSync(p) && fs.statSync(p).size > 15000) {
                localVideoPath = p;
            }
        }
        if (!localVideoPath && (videoUrl || videoId)) {
            const canonVid = canonicalizeFacebookVideoUrl(videoUrl) || videoUrl;
            const resolvedVidId = (videoId && /^\d{6,25}$/.test(videoId) ? videoId : null) || extractFacebookVideoIdFromUrl(canonVid);
            if (resolvedVidId) {
                const candidatePath = path.join(destDir, `fb_vid_${resolvedVidId}.mp4`);
                if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).size > 15000) {
                    localVideoPath = candidatePath;
                }
            }
            if (!localVideoPath && canonVid && /^https?:\/\//i.test(canonVid)) {
                const fbWcForDl = findFacebookWebContents(null, null, true);
                const dlRes = await downloadFacebookVideo({
                    videoPageUrl: canonVid,
                    videoId: resolvedVidId,
                    destDir,
                    fbWc: fbWcForDl,
                });
                if (dlRes && dlRes.localPath && fs.existsSync(dlRes.localPath)) {
                    localVideoPath = dlRes.localPath;
                }
            }
        }

        if (localVideoPath && pushUploadFile(localVideoPath)) {
            videoCount += 1;
        }

        // Nếu người dùng chủ động chọn media (có thể chỉ chọn ảnh, hoặc chọn cả video + ảnh),
        // hoặc bài không có video -> chuẩn bị toàn bộ danh sách ảnh tương ứng
        const shouldIncludeImages = images.length > 0 && (hasExplicitMediaSelection || videoCount === 0);
        if (shouldIncludeImages) {
            const maxImages = Math.max(1, 10 - uploadFiles.length);
            for (let imgIdx = 0; imgIdx < Math.min(images.length, maxImages); imgIdx++) {
                const rawImg = images[imgIdx];
                if (!rawImg || typeof rawImg !== "string") continue;
                let filePath = "";

                const dataUriMatch = rawImg.trim().match(/^data:image\/([a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
                if (dataUriMatch) {
                    try {
                        const rawExt = dataUriMatch[1].toLowerCase();
                        const ext = rawExt.includes("png") ? "png" : rawExt.includes("webp") ? "webp" : "jpg";
                        const tmpImgPath = path.join(destDir, `fb_share_${Date.now()}_${imgIdx}.${ext}`);
                        fs.writeFileSync(tmpImgPath, Buffer.from(dataUriMatch[2].replace(/\s+/g, ""), "base64"));
                        filePath = tmpImgPath;
                    } catch (_) {}
                } else {
                    filePath = resolveLocalMediaFilePath(rawImg);
                    if ((!filePath || !fs.existsSync(filePath)) && /^https?:\/\//i.test(rawImg) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(rawImg)) {
                        try {
                            const localUrl = await downloadFacebookImage(rawImg, destDir);
                            filePath = resolveLocalMediaFilePath(localUrl);
                        } catch (_) {}
                    }
                }

                if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).size > 500) {
                    if (pushUploadFile(filePath)) {
                        imageCount += 1;
                    }
                }
            }
        }

        if (videoCount > 0 && imageCount > 0) {
            mediaKind = "mixed";
        } else if (videoCount > 0) {
            mediaKind = "video";
        } else if (imageCount > 0) {
            mediaKind = "images";
        }
    } catch (prepErr) {
        console.warn("[FB-Share] Lỗi chuẩn bị tệp media:", prepErr?.message || prepErr);
    }

    // 2. Chờ Web Tools mở webview Facebook
    const pickBestFacebookWebview = () => {
        const allFb = electronWebContents.getAllWebContents().filter((wc) => {
            if (!wc || wc.isDestroyed()) return false;
            if (mainWindow && !mainWindow.isDestroyed() && wc.id === mainWindow.webContents.id) return false;
            const u = (wc.getURL() || "").toLowerCase();
            return (u.includes("facebook.com") || u.includes("fb.com")) && !u.startsWith("devtools://");
        });
        if (allFb.length === 0) return null;
        const webviews = allFb.filter((wc) => typeof wc.getType === "function" && wc.getType() === "webview");
        const pool = webviews.length > 0 ? webviews : allFb;
        const homeWv = pool.find((wc) => /^https?:\/\/(www\.|m\.)?facebook\.com\/?(\?.*)?$/i.test(wc.getURL() || ""));
        return homeWv || pool[pool.length - 1];
    };

    let fbWc = null;
    for (let i = 0; i < 30; i++) {
        fbWc = pickBestFacebookWebview();
        if (fbWc) break;
        await new Promise((r) => setTimeout(r, 400));
    }

    if (!fbWc || fbWc.isDestroyed()) {
        return {
            success: false,
            uploadedCount: 0,
            mediaKind,
            error: "Không tìm thấy cửa sổ Facebook trong Web Tools. Đã sao chép sẵn nội dung vào clipboard.",
        };
    }

    // Nếu webview đang ở trang khác (không phải trang chủ Facebook) -> chuyển về trang chủ để mở hộp đăng bài
    try {
        const curUrl = fbWc.getURL() || "";
        const isOnHome = /^https?:\/\/(www\.|m\.)?facebook\.com\/?(\?.*)?$/i.test(curUrl);
        let shouldReloadHome = !isOnHome;
        // Nếu đang mở sẵn hộp thoại Tạo thước phim (Reels) hoặc bài cũ đã gắn media trước đó, tải lại trang chủ để mở khung Tạo bài viết sạch cho media mới chọn
        if (isOnHome && uploadFiles.length > 0) {
            const hasStaleComposer = await fbWc.executeJavaScript(`
                (() => {
                    const dlgs = Array.from(document.querySelectorAll('div[role="dialog"]'));
                    return dlgs.some((d) => {
                        const txt = (d.innerText || d.textContent || "").slice(0, 320);
                        return /(tạo thước phim|create reel|file phương tiện đã tải lên|uploaded media)/i.test(txt);
                    });
                })();
            `, true).catch(() => false);
            if (hasStaleComposer) {
                shouldReloadHome = true;
            }
        }
        if (shouldReloadHome) {
            await fbWc.loadURL("https://www.facebook.com/");
        }
    } catch (_) {}

    // Đợi một nhịp ngắn để webview kịp bắt đầu điều hướng nếu vừa thay đổi src từ Web Tools
    await new Promise((r) => setTimeout(r, 350));

    // Đợi trang Facebook tải xong (tối đa 14s)
    for (let i = 0; i < 28; i++) {
        if (fbWc.isDestroyed()) break;
        if (!fbWc.isLoading()) {
            const ready = await fbWc.executeJavaScript(`document.readyState`, true).catch(() => "");
            if (ready === "complete" || ready === "interactive") break;
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    await new Promise((r) => setTimeout(r, 1200));

    if (fbWc.isDestroyed()) {
        return { success: false, error: "Cửa sổ Facebook đã bị đóng." };
    }

    // Kiểm tra trạng thái đăng nhập Facebook
    const loginState = await fbWc.executeJavaScript(`
        (() => {
            const url = location.href.toLowerCase();
            const hasLoginInput = !!document.querySelector('input[name="email"], input[name="pass"]');
            const hasComposer = Array.from(document.querySelectorAll('[role="button"], span, textarea')).some((el) =>
                /(bạn đang nghĩ gì|what's on your mind|ảnh\\/video|photo\\/video)/i.test(((el.textContent || "") + " " + (el.getAttribute("placeholder") || "") + " " + (el.getAttribute("aria-label") || "")).trim())
            );
            return { isLoginPage: (url.includes("/login") || hasLoginInput) && !hasComposer, hasComposer };
        })();
    `, true).catch(() => ({ isLoginPage: false, hasComposer: false }));

    if (loginState?.isLoginPage) {
        return {
            success: false,
            needLogin: true,
            uploadedCount: 0,
            mediaKind,
            error: "Bạn chưa đăng nhập Facebook trong Web Tools. Hãy đăng nhập rồi bấm lại nút Share.",
        };
    }

    // Helper JS dùng chung để nhận diện đúng hộp thoại Tạo bài viết (tránh nhầm Messenger chat, thông báo, bình luận, dialog ẩn)
    const FB_COMPOSER_DOM_HELPER = `
        const isVisibleEl = (el) => {
            if (!el || !el.isConnected) return false;
            const st = window.getComputedStyle(el);
            if (!st || st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 12;
        };
        const isChatOrCommentBox = (box) => {
            const label = ((box.getAttribute("aria-label") || "") + " " + (box.getAttribute("aria-placeholder") || "") + " " + (box.getAttribute("placeholder") || "")).toLowerCase();
            if (/(tin nhắn|nhắn tin|message|bình luận|comment|trả lời|reply|tìm kiếm|search)/i.test(label)) return true;
            const dlg = box.closest('div[role="dialog"]');
            if (dlg) {
                const dlgLabel = (dlg.getAttribute("aria-label") || "").toLowerCase();
                if (/(tin nhắn|chat|messenger|thông báo|notification|menu|tài khoản|account)/i.test(dlgLabel)) return true;
            }
            return false;
        };
        const COMPOSER_BOX_SELECTOR = 'div[role="textbox"][contenteditable="true"], [contenteditable="true"][data-lexical-editor="true"], textarea';
        const COMPOSER_HINT_RE = /(bạn đang nghĩ gì|what's on your mind|nói gì đó|say something|viết gì đó|write something|mô tả|describe)/i;
        const isComposerDialog = (d) => {
            if (!isVisibleEl(d)) return false;
            const r = d.getBoundingClientRect();
            if (r.width < 280 || r.height < 160) return false;
            const aria = (d.getAttribute("aria-label") || "").toLowerCase();
            if (/(tin nhắn|chat|messenger|thông báo|notification|menu|tài khoản|account|tìm kiếm|search)/i.test(aria)) return false;
            const headText = (d.innerText || d.textContent || "").slice(0, 260);
            if (/(tạo bài viết|create post|chỉnh sửa bài viết|edit post|tạo thước phim|create reel)/i.test(headText)) return true;
            const boxes = Array.from(d.querySelectorAll(COMPOSER_BOX_SELECTOR));
            return boxes.some((b) => {
                if (!isVisibleEl(b) || isChatOrCommentBox(b)) return false;
                const hint = ((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("aria-placeholder") || "") + " " + (b.getAttribute("placeholder") || "") + " " + (d.innerText || "").slice(0, 400));
                return COMPOSER_HINT_RE.test(hint);
            });
        };
        const findComposerDialog = () => {
            const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(isComposerDialog);
            return dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
        };
        const findComposerTextbox = () => {
            const dlg = findComposerDialog();
            if (dlg) {
                const inDlg = Array.from(dlg.querySelectorAll(COMPOSER_BOX_SELECTOR))
                    .filter((b) => isVisibleEl(b) && !isChatOrCommentBox(b));
                if (inDlg.length > 0) {
                    const preferred = inDlg.find((b) => {
                        const label = ((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("aria-placeholder") || "") + " " + (b.getAttribute("placeholder") || "")).toLowerCase();
                        return COMPOSER_HINT_RE.test(label);
                    });
                    return preferred || inDlg[0];
                }
            }
            // Fallback cho giao diện mobile hoặc composer không nằm trong div[role="dialog"]
            const globalBoxes = Array.from(document.querySelectorAll(COMPOSER_BOX_SELECTOR))
                .filter((b) => isVisibleEl(b) && !isChatOrCommentBox(b));
            const matchedGlobal = globalBoxes.find((b) => {
                const label = ((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("aria-placeholder") || "") + " " + (b.getAttribute("placeholder") || "")).toLowerCase();
                return COMPOSER_HINT_RE.test(label);
            });
            return matchedGlobal || null;
        };
        const getComposerClickPoint = (el) => {
            if (!el) return null;
            el.scrollIntoView({ block: "center" });
            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.height < 12) return null;
            const rawX = r.left + Math.min(Math.max(r.width * 0.3, 24), 120);
            const rawY = r.top + Math.min(Math.max(r.height * 0.4, 14), 36);
            const maxX = Math.max(4, (window.innerWidth || 1000) - 4);
            const maxY = Math.max(4, (window.innerHeight || 800) - 4);
            return {
                x: Math.round(Math.min(Math.max(rawX, 4), maxX)),
                y: Math.round(Math.min(Math.max(rawY, 4), maxY)),
            };
        };
    `;

    // 3 & 4. Gắn CDP sớm để vừa hỗ trợ mở hộp thoại Tạo bài viết tin cậy, vừa upload ảnh/video và điền nội dung
    let uploadedCount = 0;
    let pastedCaption = false;
    let dialogReady = false;
    let openComposerResult = { opened: false };
    let attachedHere = false;
    let fileChooserBackendNodeId = null;
    const onDebuggerMessage = (_ev, method, params) => {
        if (method === "Page.fileChooserOpened" && params && params.backendNodeId) {
            fileChooserBackendNodeId = params.backendNodeId;
        }
    };

    try {
        if (!fbWc.debugger.isAttached()) {
            fbWc.debugger.attach("1.3");
            attachedHere = true;
        }
        fbWc.debugger.on("message", onDebuggerMessage);
        await fbWc.debugger.sendCommand("DOM.enable");
        await fbWc.debugger.sendCommand("Page.enable");
        await fbWc.debugger.sendCommand("Page.setInterceptFileChooserDialog", { enabled: true }).catch(() => {});

        // 3. Mở hộp thoại Tạo bài viết (tự động thử lại nếu Facebook đang hydrate React)
        let lastClickAttemptAt = 0;
        let clickAttempts = 0;
        for (let i = 0; i < 28; i++) {
            const state = await fbWc.executeJavaScript(`
                (() => {
                    ${FB_COMPOSER_DOM_HELPER}
                    const dlg = findComposerDialog();
                    const box = findComposerTextbox();
                    if ((dlg && (box || dlg.querySelector('input[type="file"]'))) || box) {
                        return { ready: true };
                    }
                    return { ready: false };
                })();
            `, true).catch(() => ({ ready: false }));

            if (state?.ready) {
                dialogReady = true;
                openComposerResult = { opened: true };
                break;
            }

            const now = Date.now();
            if (clickAttempts < 4 && now - lastClickAttemptAt >= 1400) {
                lastClickAttemptAt = now;
                clickAttempts++;
                const clickRes = await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        if (findComposerDialog() || findComposerTextbox()) return { opened: true, alreadyOpen: true };

                        const candidates = Array.from(document.querySelectorAll('[role="button"], button, a')).filter((el) => {
                            if (el.closest('div[role="dialog"]')) return false;
                            if (!isVisibleEl(el)) return false;
                            const r = el.getBoundingClientRect();
                            return r.width > 40 && r.height > 18 && r.top >= -40 && r.top < window.innerHeight + 300;
                        });

                        const trigger =
                            candidates.find((el) => /(bạn đang nghĩ gì|what's on your mind|viết gì đó|write something)/i.test((el.innerText || el.textContent || "").trim())) ||
                            candidates.find((el) => /(tạo bài viết|create post)/i.test((el.getAttribute("aria-label") || el.innerText || "").trim()));

                        if (trigger) {
                            const pt = getComposerClickPoint(trigger);
                            trigger.click();
                            return { opened: true, clicked: true, pt };
                        }
                        return { opened: false };
                    })();
                `, true).catch(() => ({ opened: false }));

                if (clickRes?.opened) {
                    openComposerResult = clickRes;
                    // Nếu click JS thông thường lần 1 chưa mở được dialog, lần thử kế tiếp gửi thêm click CDP tin cậy
                    if (clickAttempts >= 2 && clickRes.pt) {
                        await fbWc.debugger.sendCommand("Input.dispatchMouseEvent", {
                            type: "mousePressed",
                            x: clickRes.pt.x,
                            y: clickRes.pt.y,
                            button: "left",
                            clickCount: 1,
                        }).catch(() => {});
                        await fbWc.debugger.sendCommand("Input.dispatchMouseEvent", {
                            type: "mouseReleased",
                            x: clickRes.pt.x,
                            y: clickRes.pt.y,
                            button: "left",
                            clickCount: 1,
                        }).catch(() => {});
                    }
                }
            }

            await new Promise((r) => setTimeout(r, 350));
        }

        // 4. Upload tệp ảnh / video bằng CDP DOM.setFileInputFiles + chặn hộp thoại chọn file OS
        if (uploadFiles.length > 0) {
            const evalFindFileInput = async () => {
                const evalRes = await fbWc.debugger.sendCommand("Runtime.evaluate", {
                    expression: `(() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const composerDialog = findComposerDialog() || document;
                        const inputs = Array.from(composerDialog.querySelectorAll('input[type="file"]'));
                        const mediaInput =
                            inputs.find((inp) => /image|video/i.test(inp.getAttribute("accept") || "") && inp.multiple) ||
                            inputs.find((inp) => /image|video/i.test(inp.getAttribute("accept") || "")) ||
                            inputs[0] ||
                            null;
                        return mediaInput;
                    })()`,
                    objectGroup: "fb-share-upload",
                    returnByValue: false,
                });
                return evalRes?.result?.objectId || null;
            };

            let inputObjectId = await evalFindFileInput();

            // Nếu input[type="file"] chưa gắn vào dialog -> bấm nút Ảnh/video để Facebook tạo input (đã chặn dialog OS)
            if (!inputObjectId) {
                await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const scope = findComposerDialog() || document;
                        const btns = Array.from(scope.querySelectorAll('[role="button"], button'));
                        const mediaBtn = btns.find((b) => {
                            const label = ((b.getAttribute("aria-label") || "") + " " + (b.innerText || "")).trim();
                            return /(ảnh\\/video|photo\\/video|ảnh hoặc video|thêm ảnh|add photos)/i.test(label);
                        });
                        if (mediaBtn) {
                            mediaBtn.click();
                            return true;
                        }
                        return false;
                    })();
                `, true).catch(() => false);

                for (let i = 0; i < 12; i++) {
                    await new Promise((r) => setTimeout(r, 250));
                    if (fileChooserBackendNodeId) break;
                    inputObjectId = await evalFindFileInput();
                    if (inputObjectId) break;
                }
            }

            let targetBackendNodeId = fileChooserBackendNodeId;
            if (!targetBackendNodeId && inputObjectId) {
                const desc = await fbWc.debugger.sendCommand("DOM.describeNode", { objectId: inputObjectId });
                targetBackendNodeId = desc?.node?.backendNodeId || null;
            }

            if (targetBackendNodeId) {
                await fbWc.debugger.sendCommand("DOM.setFileInputFiles", {
                    files: uploadFiles,
                    backendNodeId: targetBackendNodeId,
                });
                uploadedCount = uploadFiles.length;
                await new Promise((r) => setTimeout(r, 1400));
            }

            await fbWc.debugger.sendCommand("Runtime.releaseObjectGroup", { objectGroup: "fb-share-upload" }).catch(() => {});
        }

        // 5. Tự động điền nội dung bài viết vào ô soạn thảo của Facebook (có xác minh nội dung thực tế, an toàn với emoji)
        if (caption) {
            const firstNonEmptyLine = caption
                .split(/\r?\n/)
                .map((l) => l.replace(/[\u200B-\u200D\uFEFF]/g, "").trim())
                .find((l) => l.length > 0) || caption;
            const probeAlpha = firstNonEmptyLine
                .replace(/[\u200B-\u200D\uFEFF]/g, "")
                .normalize("NFC")
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 24)
                .trim() || caption
                .replace(/[\u200B-\u200D\uFEFF]/g, "")
                .normalize("NFC")
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 24)
                .trim();
            const probeRaw = firstNonEmptyLine
                .replace(/[\u200B-\u200D\uFEFF]/g, "")
                .normalize("NFC")
                .toLowerCase()
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 16);

            // Đợi ô nhập nội dung trong dialog Tạo bài viết sẵn sàng (đề phòng Facebook re-render sau khi đính kèm ảnh/video)
            let boxCoords = null;
            for (let waitIdx = 0; waitIdx < 20; waitIdx++) {
                boxCoords = await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        return getComposerClickPoint(box);
                    })();
                `, true).catch(() => null);
                if (boxCoords) break;
                await new Promise((r) => setTimeout(r, 300));
            }

            const verifyCaptionInBox = async () => {
                return await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        if (!box) return false;
                        const isTextarea = box.tagName === "TEXTAREA" || box.tagName === "INPUT";
                        const rawText = isTextarea ? (box.value || "") : (box.innerText || box.textContent || "");
                        const imgAlts = isTextarea
                            ? ""
                            : Array.from(box.querySelectorAll("img[alt]"))
                                  .map((img) => img.getAttribute("alt") || "")
                                  .join(" ");
                        const combined = (rawText + " " + imgAlts)
                            .replace(/[\\u200B-\\u200D\\uFEFF]/g, "")
                            .normalize("NFC")
                            .toLowerCase();
                        const pAlpha = ${JSON.stringify(probeAlpha)};
                        const pRaw = ${JSON.stringify(probeRaw)};
                        if (pAlpha) {
                            const normAlpha = combined
                                .replace(/[^\\p{L}\\p{N}]+/gu, " ")
                                .replace(/\\s+/g, " ")
                                .trim();
                            return normAlpha.includes(pAlpha);
                        }
                        if (pRaw) {
                            return combined.replace(/\\s+/g, " ").trim().includes(pRaw);
                        }
                        return combined.trim().length > 0;
                    })();
                `, true).catch(() => false);
            };

            const focusComposerTrusted = async () => {
                // Đảm bảo thẻ <webview> Facebook trong cửa sổ chính nhận focus trước
                if (mainWindow && !mainWindow.isDestroyed()) {
                    await mainWindow.webContents.executeJavaScript(`
                        (() => {
                            const wvs = Array.from(document.querySelectorAll('webview'));
                            const fbWv = wvs.find((w) => {
                                try {
                                    const u = (typeof w.getURL === 'function' ? w.getURL() : '') || w.getAttribute('src') || '';
                                    return /facebook\\.com|fb\\.com/i.test(u);
                                } catch (_) { return false; }
                            });
                            if (fbWv && typeof fbWv.focus === 'function') {
                                fbWv.focus();
                            }
                        })();
                    `, true).catch(() => {});
                }
                try { fbWc.focus(); } catch (_) {}
                await fbWc.debugger.sendCommand("Page.bringToFront").catch(() => {});

                const rect = await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        return getComposerClickPoint(box);
                    })();
                `, true).catch(() => null);

                if (!rect) return false;

                // Click chuột tin cậy (isTrusted=true) bằng CDP để Lexical kích hoạt con trỏ soạn thảo
                await fbWc.debugger.sendCommand("Input.dispatchMouseEvent", {
                    type: "mouseMoved",
                    x: rect.x,
                    y: rect.y,
                }).catch(() => {});
                await fbWc.debugger.sendCommand("Input.dispatchMouseEvent", {
                    type: "mousePressed",
                    x: rect.x,
                    y: rect.y,
                    button: "left",
                    clickCount: 1,
                }).catch(() => {});
                await fbWc.debugger.sendCommand("Input.dispatchMouseEvent", {
                    type: "mouseReleased",
                    x: rect.x,
                    y: rect.y,
                    button: "left",
                    clickCount: 1,
                }).catch(() => {});

                await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        if (!box) return false;
                        box.focus();
                        if (box.tagName !== "TEXTAREA" && box.tagName !== "INPUT") {
                            try {
                                const sel = window.getSelection();
                                const range = document.createRange();
                                const innerP = box.querySelector('p') || box;
                                range.selectNodeContents(innerP);
                                range.collapse(false);
                                sel.removeAllRanges();
                                sel.addRange(range);
                            } catch (_) {}
                        }
                        return true;
                    })();
                `, true).catch(() => false);

                await new Promise((r) => setTimeout(r, 180));
                return true;
            };

            const fillCaptionOnce = async () => {
                if (await verifyCaptionInBox()) return true;
                const focused = await focusComposerTrusted();
                if (!focused) return false;

                // Nếu là textarea (giao diện mobile m.facebook.com), gán trực tiếp qua React native setter
                const filledTextarea = await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        if (!box || (box.tagName !== "TEXTAREA" && box.tagName !== "INPUT")) return false;
                        const proto = box.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
                        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
                        if (setter) setter.call(box, ${JSON.stringify(caption)});
                        else box.value = ${JSON.stringify(caption)};
                        box.dispatchEvent(new Event("input", { bubbles: true }));
                        box.dispatchEvent(new Event("change", { bubbles: true }));
                        return true;
                    })();
                `, true).catch(() => false);
                if (filledTextarea) {
                    await new Promise((r) => setTimeout(r, 250));
                    if (await verifyCaptionInBox()) return true;
                }

                // Cách 1: Gửi ClipboardEvent('paste') kèm DataTransfer (Lexical đọc trực tiếp clipboardData, giữ nguyên xuống dòng & hoạt động ngay cả khi mất OS focus)
                await fbWc.executeJavaScript(`
                    (() => {
                        ${FB_COMPOSER_DOM_HELPER}
                        const box = findComposerTextbox();
                        if (!box) return false;
                        box.focus();
                        try {
                            const dt = new DataTransfer();
                            dt.setData("text/plain", ${JSON.stringify(caption)});
                            const evt = new ClipboardEvent("paste", {
                                clipboardData: dt,
                                bubbles: true,
                                cancelable: true,
                            });
                            box.dispatchEvent(evt);
                            return true;
                        } catch (_) {
                            return false;
                        }
                    })();
                `, true).catch(() => false);
                await new Promise((r) => setTimeout(r, 350));
                if (await verifyCaptionInBox()) return true;

                // Cách 2: Ghi clipboard hệ thống + fbWc.paste() và phím tắt Ctrl/Cmd+V kèm EditingCommand 'paste' qua CDP
                try {
                    clipboard.writeText(caption);
                    await focusComposerTrusted();
                    fbWc.focus();
                    fbWc.paste();
                } catch (_) {}
                await new Promise((r) => setTimeout(r, 450));
                if (await verifyCaptionInBox()) return true;

                try {
                    const pasteMod = process.platform === "darwin" ? 4 : 2; // Meta=4, Ctrl=2
                    clipboard.writeText(caption);
                    await focusComposerTrusted();
                    await fbWc.debugger.sendCommand("Input.dispatchKeyEvent", {
                        type: "keyDown",
                        modifiers: pasteMod,
                        key: "v",
                        code: "KeyV",
                        windowsVirtualKeyCode: 86,
                        nativeVirtualKeyCode: 86,
                        commands: ["paste"],
                    });
                    await fbWc.debugger.sendCommand("Input.dispatchKeyEvent", {
                        type: "keyUp",
                        modifiers: pasteMod,
                        key: "v",
                        code: "KeyV",
                        windowsVirtualKeyCode: 86,
                        nativeVirtualKeyCode: 86,
                    });
                } catch (_) {}
                await new Promise((r) => setTimeout(r, 450));
                if (await verifyCaptionInBox()) return true;

                // Cách 3: Gõ trực tiếp từng dòng bằng CDP Input.insertText + Enter tin cậy (giữ nguyên xuống dòng & tiếng Việt có dấu)
                try {
                    await focusComposerTrusted();
                    const lines = caption.split(/\r?\n/);
                    for (let idx = 0; idx < lines.length; idx++) {
                        const line = lines[idx];
                        if (line.length > 0) {
                            await fbWc.debugger.sendCommand("Input.insertText", { text: line });
                        }
                        if (idx < lines.length - 1) {
                            await fbWc.debugger.sendCommand("Input.dispatchKeyEvent", {
                                type: "keyDown",
                                key: "Enter",
                                code: "Enter",
                                text: "\r",
                                unmodifiedText: "\r",
                                windowsVirtualKeyCode: 13,
                                nativeVirtualKeyCode: 13,
                            });
                            await fbWc.debugger.sendCommand("Input.dispatchKeyEvent", {
                                type: "keyUp",
                                key: "Enter",
                                code: "Enter",
                                windowsVirtualKeyCode: 13,
                                nativeVirtualKeyCode: 13,
                            });
                        }
                    }
                } catch (_) {}
                await new Promise((r) => setTimeout(r, 350));
                if (await verifyCaptionInBox()) return true;

                // Cách 4 (dự phòng cuối): document.execCommand('insertText') từng dòng với userGesture=true
                try {
                    await focusComposerTrusted();
                    await fbWc.executeJavaScript(`
                        (() => {
                            ${FB_COMPOSER_DOM_HELPER}
                            const box = findComposerTextbox();
                            if (!box) return false;
                            box.focus();
                            const lines = ${JSON.stringify(caption.split(/\r?\n/))};
                            for (let idx = 0; idx < lines.length; idx++) {
                                if (lines[idx].length > 0) {
                                    document.execCommand("insertText", false, lines[idx]);
                                }
                                if (idx < lines.length - 1) {
                                    document.execCommand("insertLineBreak", false);
                                }
                            }
                            return true;
                        })();
                    `, true).catch(() => false);
                } catch (_) {}
                await new Promise((r) => setTimeout(r, 350));
                return await verifyCaptionInBox();
            };

            if (boxCoords) {
                pastedCaption = await fillCaptionOnce();
                // Kiểm tra lại sau 700ms phòng trường hợp Facebook re-render khung nhập khi hoàn tất xử lý ảnh/video đính kèm
                if (pastedCaption) {
                    await new Promise((r) => setTimeout(r, 700));
                    const stillPresent = await verifyCaptionInBox();
                    if (!stillPresent) {
                        pastedCaption = await fillCaptionOnce();
                    }
                }
            }

            try { clipboard.writeText(caption); } catch (_) {}
        }

        return {
            success: true,
            dialogOpened: dialogReady || Boolean(openComposerResult?.opened),
            uploadedCount,
            totalMedia: uploadFiles.length,
            videoCount,
            imageCount,
            mediaKind,
            pastedCaption,
        };
    } catch (shareErr) {
        console.error("[FB-Share] Lỗi tự động tải lên Facebook:", shareErr);
        return {
            success: false,
            uploadedCount,
            videoCount,
            imageCount,
            mediaKind,
            pastedCaption,
            error: shareErr?.message || String(shareErr),
        };
    } finally {
        try {
            fbWc.debugger.removeListener("message", onDebuggerMessage);
        } catch (_) {}
        try {
            if (!fbWc.isDestroyed() && fbWc.debugger.isAttached()) {
                await fbWc.debugger.sendCommand("Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => {});
                if (attachedHere) {
                    fbWc.debugger.detach();
                }
            }
        } catch (_) {}
    }
});

let activeFacebookCrawlId = null;
let activeNetflixCrawlId = null;

function findFacebookWebContents(targetUrl, uniqueID, useWebview) {
    const allWc = electronWebContents.getAllWebContents().filter((wc) => {
        if (!wc || wc.isDestroyed()) return false;
        if (mainWindow && !mainWindow.isDestroyed() && wc.id === mainWindow.webContents.id) return false;
        const u = (wc.getURL() || "").toLowerCase();
        if (!u || u.startsWith("devtools://")) return false;
        return u.includes("facebook.com") || u.includes("fb.com");
    });

    if (allWc.length === 0) return null;

    if (uniqueID) {
        const byUnique = allWc.find((wc) => (wc.getURL() || "").includes(`uniqueID=${uniqueID}`));
        if (byUnique) return byUnique;
    }

    const webviews = allWc.filter((wc) => typeof wc.getType === "function" && wc.getType() === "webview");
    const pool = useWebview && webviews.length > 0 ? webviews : allWc;

    if (targetUrl) {
        try {
            const wantPath = new URL(targetUrl).pathname.replace(/\/+$/, "");
            if (wantPath) {
                const exactPath = pool.find((wc) => {
                    try {
                        return new URL(wc.getURL()).pathname.replace(/\/+$/, "") === wantPath;
                    } catch (_) {
                        return false;
                    }
                });
                if (exactPath) return exactPath;
            }
        } catch (_) {}
    }

    return pool[pool.length - 1] || null;
}

function foldVietnameseText(str) {
    return String(str || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/\s+/g, " ")
        .trim();
}

function splitFilterTerms(raw) {
    if (!raw || typeof raw !== "string") return [];
    return raw
        .split(/[,;|]|\b(?:hoặc|hay|or)\b/i)
        .map((s) =>
            s
                .replace(/^["'“”`]+|["'“”`]+$/g, "")
                .replace(/^(?:trang|page|fanpage|nhóm|group|kênh|tác\s+giả|chủ\s+đề|từ\s+khóa)\s+/i, "")
                .trim()
        )
        .filter((s) => s.length >= 2);
}

function parseFacebookCrawlFilter(rawQuery, providedSpec) {
    const cleanSpec = (spec) => {
        const authorKeywords = Array.isArray(spec?.authorKeywords)
            ? [...new Set(spec.authorKeywords.map((x) => String(x || "").trim()).filter((x) => x.length >= 2))]
            : [];
        const includeKeywords = Array.isArray(spec?.includeKeywords)
            ? [...new Set(spec.includeKeywords.map((x) => String(x || "").trim()).filter((x) => x.length >= 2))]
            : [];
        const excludeKeywords = Array.isArray(spec?.excludeKeywords)
            ? [...new Set(spec.excludeKeywords.map((x) => String(x || "").trim()).filter((x) => x.length >= 2))]
            : [];
        const mediaType = spec?.mediaType === "video" || spec?.mediaType === "image" ? spec.mediaType : "any";
        const active =
            authorKeywords.length > 0 ||
            includeKeywords.length > 0 ||
            excludeKeywords.length > 0 ||
            mediaType !== "any";
        return { raw: String(rawQuery || "").trim(), authorKeywords, includeKeywords, excludeKeywords, mediaType, active };
    };

    if (providedSpec && typeof providedSpec === "object") {
        const cleaned = cleanSpec(providedSpec);
        if (cleaned.active) return cleaned;
    }

    const raw = String(rawQuery || "").trim();
    if (!raw) {
        return { raw: "", authorKeywords: [], includeKeywords: [], excludeKeywords: [], mediaType: "any", active: false };
    }

    let work = raw;
    let mediaType = "any";
    if (/(?:chỉ\s*lấy\s*(?:tất\s*cả\s*)?(?:những\s*|các\s*)?(?:video|reel)|có\s*video|chỉ\s*video|chỉ\s*reel|only\s*video)/i.test(work)) {
        mediaType = "video";
    } else if (/(?:chỉ\s*lấy\s*(?:tất\s*cả\s*)?(?:những\s*|các\s*)?(?:hình\s*)?ảnh|có\s*(?:hình\s*)?ảnh|chỉ\s*(?:hình\s*)?ảnh|only\s*(?:image|photo))/i.test(work)) {
        mediaType = "image";
    }

    let excludeKeywords = [];
    const exclMatch = work.match(/(?:^|[,;\s])(?:trừ|không\s+lấy|ko\s+lấy|bỏ\s+qua|loại\s+bỏ|loại\s+trừ|ngoại\s+trừ|exclude|without)\s+(.+)$/i);
    if (exclMatch) {
        excludeKeywords = splitFilterTerms(exclMatch[1]);
        work = work.slice(0, exclMatch.index).trim();
    }

    let authorKeywords = [];
    let includeKeywords = [];

    const stripFillerPhrases = (text) => {
        const fillerRe = /(?:^|[\s,;.:!?()\-/]+)(?:chỉ\s*lấy|chỉ|lấy|lọc|tất\s*cả|những|các|bài\s*viết|bài\s*đăng|bài|posts?|videos?|reels?|hình\s*ảnh|ảnh|có|chứa|về|liên\s*quan\s*đến|liên\s*quan|chủ\s*đề|từ\s*khóa|only|all|get|filter|about|containing|with)(?=$|[\s,;.:!?()\-/]+)/gi;
        let out = ` ${text} `;
        let prev = "";
        while (out !== prev) {
            prev = out;
            out = out.replace(fillerRe, " ");
        }
        return out.replace(/\s+/g, " ").trim();
    };

    const authorMatch = work.match(/(?:^|[\s,;])(?:của|từ\s+(?:trang|page|fanpage|nhóm|group|kênh)?|bởi|page|fanpage|tác\s+giả|from|by)\s+(.+)$/i);
    if (authorMatch && authorMatch[1].trim()) {
        authorKeywords = splitFilterTerms(authorMatch[1]);
        const beforeAuthor = work.slice(0, authorMatch.index).trim();
        const cleanedBefore = stripFillerPhrases(beforeAuthor);
        if (cleanedBefore.length >= 2) {
            includeKeywords = splitFilterTerms(cleanedBefore);
        }
    } else {
        const cleanedWork = stripFillerPhrases(work);
        includeKeywords = splitFilterTerms(cleanedWork);
    }

    return cleanSpec({ authorKeywords, includeKeywords, excludeKeywords, mediaType });
}

function matchesFacebookCrawlFilter(post, filterSpec) {
    if (!filterSpec || !filterSpec.active) return true;

    if (filterSpec.mediaType === "video") {
        const hasVid = Boolean(post.hasVideo || post.videoDirectUrl || post.videoUrl || post.videoId);
        if (!hasVid) return false;
    } else if (filterSpec.mediaType === "image") {
        if (!Array.isArray(post.images) || post.images.length === 0) return false;
    }

    const authorName = post.author && post.author.name && post.author.name !== "N/A" ? post.author.name : "";
    const authorLink = post.author && post.author.link ? post.author.link : "";
    const hrefJoined = Array.isArray(post.href) ? post.href.join(" ") : "";

    const authorHaystack = foldVietnameseText([authorName, authorLink, hrefJoined].filter(Boolean).join(" "));
    const fullHaystack = foldVietnameseText([authorName, authorLink, post.text || "", hrefJoined].filter(Boolean).join(" "));

    const termMatches = (haystack, term) => {
        const t = foldVietnameseText(term);
        if (!t) return false;
        return haystack.includes(t);
    };

    if (filterSpec.excludeKeywords.length > 0) {
        if (filterSpec.excludeKeywords.some((kw) => termMatches(fullHaystack, kw))) {
            return false;
        }
    }

    if (filterSpec.authorKeywords.length > 0) {
        const searchPool = authorName || authorLink ? authorHaystack : fullHaystack;
        if (!filterSpec.authorKeywords.some((kw) => termMatches(searchPool, kw))) {
            return false;
        }
    }

    if (filterSpec.includeKeywords.length > 0) {
        if (!filterSpec.includeKeywords.some((kw) => termMatches(fullHaystack, kw))) {
            return false;
        }
    }

    return true;
}

async function facebookCrawl(args) {
    const {
        url: requestedUrl,
        uniqueID, facegroup, maxPosts = 20,
        storySelector, postContainerSelector, profileNameSelector,
        seeMoreSelector, seeMoreText,
        filterQuery = "", filterSpec: providedFilterSpec = null
    } = args;

    const crawlId = uniqueID || createUniqueID();
    activeFacebookCrawlId = crawlId;
    const isCancelled = () => activeFacebookCrawlId !== crawlId;
    const activeFilter = parseFacebookCrawlFilter(filterQuery, providedFilterSpec);

    let allPosts = [];
    let seenIds = new Set();
    let skippedByFilter = 0;
    let count = 0;

    try {
        sendToRenderer("tools-log", "[FB-Crawl] Khởi động trình quét Facebook trực tiếp trên WebContents...");
        if (activeFilter.active) {
            const parts = [];
            if (activeFilter.authorKeywords.length) parts.push(`tác giả/page: [${activeFilter.authorKeywords.join(", ")}]`);
            if (activeFilter.includeKeywords.length) parts.push(`từ khóa: [${activeFilter.includeKeywords.join(", ")}]`);
            if (activeFilter.excludeKeywords.length) parts.push(`loại trừ: [${activeFilter.excludeKeywords.join(", ")}]`);
            if (activeFilter.mediaType !== "any") parts.push(`loại media: ${activeFilter.mediaType}`);
            sendToRenderer("tools-log", `[FB-Crawl] Áp dụng bộ lọc "${activeFilter.raw}" -> ${parts.join(" | ")}`);
        }

        let fbWc = null;
        let retries = 20;
        while (retries > 0 && !fbWc && !isCancelled()) {
            fbWc = findFacebookWebContents(requestedUrl, uniqueID, args.useWebview);
            if (fbWc) break;
            sendToRenderer("tools-log", `[FB-Crawl] Đang đợi tab Facebook mở... (${retries}s)`);
            await new Promise((r) => setTimeout(r, 1000));
            retries--;
        }

        if (isCancelled()) {
            sendToRenderer("tools-response", {
                action: "facebook-crawl",
                success: true,
                posts: allPosts,
            });
            return;
        }

        if (!fbWc || fbWc.isDestroyed()) {
            const errMsg = "Không tìm thấy tab/webview Facebook đang mở trong Web Tools.";
            sendToRenderer("tools-log", `[FB-Crawl] Lỗi: ${errMsg}`);
            sendToRenderer("tools-response", {
                action: "facebook-crawl",
                success: false,
                error: errMsg,
                posts: [],
            });
            return;
        }

        // Nếu webview đang ở trang Facebook khác với URL yêu cầu (ví dụ đang ở Group nhưng muốn quét trang chủ hoặc ngược lại), điều hướng đúng URL
        if (requestedUrl) {
            try {
                const currentParsed = new URL(fbWc.getURL());
                const wantedParsed = new URL(requestedUrl);
                const curPath = currentParsed.pathname.replace(/\/+$/, "");
                const wantPath = wantedParsed.pathname.replace(/\/+$/, "");
                if (curPath !== wantPath) {
                    sendToRenderer("tools-log", `[FB-Crawl] Đang chuyển webview tới: ${requestedUrl}`);
                    await fbWc.loadURL(requestedUrl);
                }
            } catch (_) {}
        }

        // Đợi trang tải hoàn tất (tối đa 15s)
        let loadWait = 30;
        while (loadWait > 0 && !fbWc.isDestroyed() && fbWc.isLoading() && !isCancelled()) {
            await new Promise((r) => setTimeout(r, 500));
            loadWait--;
        }
        await new Promise((r) => setTimeout(r, 1500));

        let noNewPostLoops = 0;
        let previousPostCount = 0;
        let previousSeenRawCount = 0;
        let scrollsWithoutMatch = 0;

        while (allPosts.length < maxPosts && count < 1000 && !isCancelled()) {
            count++;
            if (fbWc.isDestroyed()) break;
            if (!args.useWebview && (!targetWindow || targetWindow.isDestroyed())) break;

            // Lượt đầu (count === 1) lấy ngay các bài đang hiển thị trên đầu trang; từ lượt 2 mới cuộn xuống
            if (count > 1) {
                await fbWc.executeJavaScript(`
                    (() => {
                        const prevY = window.scrollY;
                        window.scrollBy({ top: 1800, behavior: 'smooth' });
                        if (window.scrollY === prevY && document.scrollingElement) {
                            document.scrollingElement.scrollTop += 1800;
                        }
                        return window.scrollY;
                    })();
                `, true).catch(() => {});
                await new Promise((r) => setTimeout(r, 2500));
            }

            if (isCancelled() || fbWc.isDestroyed()) break;

            // Bấm nút "Xem thêm" / "See more" trên nội dung bài viết (tránh bấm nhầm "Xem thêm bình luận")
            const safeSeeMoreText = JSON.stringify(seeMoreText || "Xem thêm");
            const safeSeeMoreSel = JSON.stringify(
                seeMoreSelector || 'div[data-ad-rendering-role="story_message"] div[role="button"], div[role="article"] div[role="button"]'
            );
            await fbWc.executeJavaScript(`
                (async () => {
                    const targetText = (${safeSeeMoreText}).toLowerCase();
                    const selector = ${safeSeeMoreSel};
                    const btns = Array.from(document.querySelectorAll(selector));
                    let clicked = 0;
                    for (const btn of btns) {
                        const t = (btn.innerText || "").trim().toLowerCase();
                        if (t === targetText || t === "see more") {
                            try {
                                btn.scrollIntoView({ block: "center" });
                                btn.click();
                                clicked++;
                                await new Promise(r => setTimeout(r, 350));
                            } catch (_) {}
                        }
                        if (clicked >= 8) break;
                    }
                    return clicked;
                })();
            `, true).catch(() => {});

            await new Promise((r) => setTimeout(r, 1000));
            if (isCancelled() || fbWc.isDestroyed()) break;

            // Trích xuất metadata video/link sống từ React Fiber & thẻ <video> rồi gắn vào DOM trước khi lấy outerHTML
            const html = await fbWc.executeJavaScript(`
                (() => {
                    const isCommentEl = (el) => {
                        const aria = (el.getAttribute("aria-label") || "").toLowerCase();
                        if (/(bình luận|comment|trả lời|reply)/i.test(aria)) return true;
                        let p = el.parentElement;
                        while (p) {
                            if (p.getAttribute && p.getAttribute("role") === "article") return true;
                            p = p.parentElement;
                        }
                        return false;
                    };

                    const normalizeFbUrl = (u) => {
                        if (!u || typeof u !== "string") return "";
                        const s = u.trim();
                        if (!s || s === "#" || s.startsWith("blob:") || s.startsWith("javascript:")) return "";
                        if (s.startsWith("http://") || s.startsWith("https://")) return s;
                        if (s.startsWith("/")) return "https://www.facebook.com" + s;
                        return "";
                    };

                    const parseCanonicalVideoUrl = (raw) => {
                        let u = normalizeFbUrl(raw);
                        if (!u) return null;
                        if (/%2F(?:watch|reel|videos)/i.test(u) || /v%3D\\d{6,25}/i.test(u)) {
                            try { u = decodeURIComponent(u); } catch (_) {}
                        }
                        if (u.includes("/hashtag/")) return null;
                        const reelM = u.match(/\\/reels?\\/(\\d{6,25})/i);
                        if (reelM) return { url: "https://www.facebook.com/reel/" + reelM[1], id: reelM[1], isReel: true };
                        const watchM = u.match(/\\/watch\\/?\\?[^#]*\\bv=(\\d{6,25})/i);
                        if (watchM) return { url: "https://www.facebook.com/watch/?v=" + watchM[1], id: watchM[1], isReel: false };
                        const vPhpM = u.match(/\\/video\\.php\\?[^#]*\\bv=(\\d{6,25})/i);
                        if (vPhpM) return { url: "https://www.facebook.com/watch/?v=" + vPhpM[1], id: vPhpM[1], isReel: false };
                        const vidsM = u.match(/\\/videos\\/(?:[^/?#]+\\/)*?(?:vb\\.\\d+\\/)?(\\d{6,25})(?:[/?#]|$)/i);
                        if (vidsM) return { url: "https://www.facebook.com/watch/?v=" + vidsM[1], id: vidsM[1], isReel: false };
                        const shareRM = u.match(/\\/share\\/r\\/([a-zA-Z0-9_-]+)/i);
                        if (shareRM) return { url: "https://www.facebook.com/share/r/" + shareRM[1] + "/", id: "", isReel: true };
                        const shareVM = u.match(/\\/share\\/v\\/([a-zA-Z0-9_-]+)/i);
                        if (shareVM) return { url: "https://www.facebook.com/share/v/" + shareVM[1] + "/", id: "", isReel: false };
                        const fbwM = u.match(/https?:\\/\\/(?:www\\.)?fb\\.watch\\/([a-zA-Z0-9_-]+)/i);
                        if (fbwM) return { url: "https://fb.watch/" + fbwM[1] + "/", id: "", isReel: false };
                        return null;
                    };

                    const inspectFiberMedia = (startElements) => {
                        const info = {
                            directMp4Hd: "",
                            directMp4Sd: "",
                            videoPageUrl: "",
                            postPermalink: "",
                            posterUrl: "",
                            videoId: "",
                            isReel: false,
                        };
                        const visited = new WeakSet();
                        let totalInspected = 0;
                        const MAX_TOTAL = 4500;
                        const MAX_PER_HOP = 140;
                        const SKIP_KEYS = new Set([
                            "children", "_owner", "stateNode", "return", "sibling", "alternate",
                            "ref", "style", "xstyle", "className", "trackingNodes", "impressionLogging",
                            "__proto__", "window", "document", "ownerDocument", "parentNode", "parentElement",
                            "nextSibling", "previousSibling", "firstChild", "lastChild"
                        ]);

                        const recordVideoId = (val, forceReel) => {
                            if (val === null || val === undefined) return;
                            const s = String(val).trim();
                            if (/^\\d{6,25}$/.test(s)) {
                                if (!info.videoId) info.videoId = s;
                                if (forceReel) info.isReel = true;
                            }
                        };

                        const scanObj = (obj, depth, hopCounter) => {
                            if (!obj || typeof obj !== "object" || depth > 7 || totalInspected > MAX_TOTAL || hopCounter.n > MAX_PER_HOP) return;
                            if (typeof Node !== "undefined" && obj instanceof Node) return;
                            if (visited.has(obj)) return;
                            visited.add(obj);
                            totalInspected++;
                            hopCounter.n++;

                            if (Array.isArray(obj)) {
                                for (let i = 0; i < Math.min(obj.length, 20); i++) {
                                    scanObj(obj[i], depth + 1, hopCounter);
                                }
                                return;
                            }

                            const pickStr = (k) => (typeof obj[k] === "string" ? obj[k].trim() : "");

                            // Direct MP4 URLs (hỗ trợ cả Comet mới progressive_urls và legacy fields)
                            if (!info.directMp4Hd) {
                                const hd = pickStr("browser_native_hd_url") || pickStr("playable_url_quality_hd") || pickStr("hd_src_no_ratelimit") || pickStr("hd_src");
                                if (hd && hd.startsWith("http")) info.directMp4Hd = hd;
                            }
                            if (!info.directMp4Sd) {
                                const sd = pickStr("browser_native_sd_url") || pickStr("playable_url") || pickStr("sd_src_no_ratelimit") || pickStr("sd_src");
                                if (sd && sd.startsWith("http")) info.directMp4Sd = sd;
                            }
                            const progUrl = pickStr("progressive_url");
                            if (progUrl && progUrl.startsWith("http")) {
                                const q = String((obj.metadata && obj.metadata.quality) || obj.quality || "").toUpperCase();
                                if (q === "HD" && !info.directMp4Hd) info.directMp4Hd = progUrl;
                                else if (!info.directMp4Sd) info.directMp4Sd = progUrl;
                            }

                            // Poster / thumbnail
                            if (!info.posterUrl) {
                                const thumb =
                                    (obj.preferred_thumbnail && obj.preferred_thumbnail.image && obj.preferred_thumbnail.image.uri) ||
                                    (obj.thumbnailImage && obj.thumbnailImage.uri) ||
                                    pickStr("video_thumbnail_url");
                                if (typeof thumb === "string" && thumb.startsWith("http")) {
                                    info.posterUrl = thumb;
                                }
                            }

                            // Controller getter (Facebook Comet VideoPlayerController.getVideoID())
                            if (!info.videoId && typeof obj.getVideoID === "function") {
                                try {
                                    recordVideoId(obj.getVideoID(), false);
                                } catch (_) {}
                            }

                            // Reel / Short-form flags
                            const typeName = String(obj.__typename || "");
                            if (
                                /reel|short_form/i.test(typeName) ||
                                obj.is_reel === true ||
                                obj.isReel === true ||
                                obj.is_short_form_video === true ||
                                !!obj.short_form_video_context
                            ) {
                                info.isReel = true;
                            }

                            // Video ID trực tiếp từ mọi tên khóa Comet / Relay
                            const reelIdVal = pickStr("reel_id") || pickStr("reelID") || pickStr("reelId");
                            if (reelIdVal) recordVideoId(reelIdVal, true);

                            for (const idKey of ["videoID", "video_id", "videoId", "targetVideoID", "video_fbid", "videoFbid", "story_video_id"]) {
                                const v = obj[idKey];
                                if (typeof v === "string" || typeof v === "number") {
                                    recordVideoId(v, false);
                                }
                            }

                            // Video ID trên đối tượng Video / Relay fragment có trường id
                            if (
                                !info.videoId &&
                                (typeof obj.id === "string" || typeof obj.id === "number") &&
                                /^\\d{6,25}$/.test(String(obj.id)) &&
                                (
                                    /video|reel/i.test(typeName) ||
                                    obj.playable_url ||
                                    obj.playable_url_quality_hd ||
                                    obj.browser_native_sd_url ||
                                    obj.browser_native_hd_url ||
                                    obj.videoDeliveryResponseFragment ||
                                    obj.videoDeliveryLegacyFields ||
                                    obj.dash_manifest ||
                                    obj.dash_manifest_xml_string ||
                                    obj.playable_duration_in_ms !== undefined ||
                                    obj.is_playable !== undefined ||
                                    obj.is_video_broadcast !== undefined ||
                                    obj.preferred_thumbnail ||
                                    obj.short_form_video_context
                                )
                            ) {
                                recordVideoId(obj.id, /reel|short_form/i.test(typeName) || !!obj.short_form_video_context);
                            }

                            // Permalink / video URL (chỉ nhận link video thật: /reel/<id>, /watch/?v=<id>, /videos/<id>, fb.watch/<slug>)
                            for (const key of ["permalink_url", "shareable_url", "wwwURL", "canonical_url", "watch_url", "video_url", "url", "href"]) {
                                const raw = pickStr(key);
                                if (!raw) continue;
                                const parsedVid = parseCanonicalVideoUrl(raw);
                                if (parsedVid) {
                                    if (!info.videoPageUrl || (parsedVid.isReel && !/\\/reel\\//i.test(info.videoPageUrl))) {
                                        info.videoPageUrl = parsedVid.url;
                                    }
                                    if (parsedVid.id) recordVideoId(parsedVid.id, parsedVid.isReel);
                                    if (parsedVid.isReel) info.isReel = true;
                                } else {
                                    const u = normalizeFbUrl(raw);
                                    if (u && !u.includes("/hashtag/") && !info.postPermalink && /(\\/posts\\/|\\/permalink\\/|\\/groups\\/[^/]+\\/posts\\/|story_fbid=|pfbid)/i.test(u)) {
                                        info.postPermalink = u;
                                    }
                                }
                            }

                            const keys = Object.keys(obj);
                            for (let i = 0; i < Math.min(keys.length, 48); i++) {
                                const k = keys[i];
                                if (SKIP_KEYS.has(k)) continue;
                                let val;
                                try { val = obj[k]; } catch (_) { continue; }
                                if (val && typeof val === "object") {
                                    scanObj(val, depth + 1, hopCounter);
                                }
                            }
                        };

                        for (const el of startElements) {
                            if (!el || totalInspected > MAX_TOTAL) continue;
                            if (info.videoPageUrl && info.directMp4Hd) break;

                            // Kiểm tra data-video-id / data-ft trực tiếp trên DOM element
                            try {
                                if (el.getAttribute) {
                                    const dVid = el.getAttribute("data-video-id");
                                    if (dVid) recordVideoId(dVid, false);
                                    const dFt = el.getAttribute("data-ft");
                                    if (dFt && dFt.includes("video")) {
                                        const mFt = dFt.match(/"(?:video_id|top_level_post_id|mf_story_key)"\\s*:\\s*"?(\\d{6,25})"?/);
                                        if (mFt) recordVideoId(mFt[1], false);
                                    }
                                }
                            } catch (_) {}

                            const fiberKey = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
                            const propsKey = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
                            if (propsKey && el[propsKey]) {
                                try { scanObj(el[propsKey], 0, { n: 0 }); } catch (_) {}
                            }
                            if (fiberKey && el[fiberKey]) {
                                let node = el[fiberKey];
                                let hops = 0;
                                while (node && hops < 45 && totalInspected < MAX_TOTAL) {
                                    if (info.videoPageUrl && info.directMp4Hd) break;
                                    const hopCounter = { n: 0 };
                                    try {
                                        if (node.memoizedProps) scanObj(node.memoizedProps, 0, hopCounter);
                                    } catch (_) {}
                                    // Quét React 18 Hooks state (nơi Relay useFragment lưu object Video thật)
                                    try {
                                        let hook = node.memoizedState;
                                        let hookCount = 0;
                                        while (hook && hookCount < 25 && hopCounter.n <= MAX_PER_HOP) {
                                            if (hook.memoizedState && typeof hook.memoizedState === "object") {
                                                scanObj(hook.memoizedState, 0, hopCounter);
                                            }
                                            hook = hook.next;
                                            hookCount++;
                                        }
                                    } catch (_) {}
                                    node = node.return;
                                    hops++;
                                }
                            }
                        }

                        // Luôn ưu tiên link chuẩn /reel/<id> hoặc /watch/?v=<id> khi đã có videoId
                        if (info.videoId) {
                            const canonicalById = info.isReel
                                ? "https://www.facebook.com/reel/" + info.videoId
                                : "https://www.facebook.com/watch/?v=" + info.videoId;
                            if (!info.videoPageUrl || (info.isReel && !/\\/reel\\//i.test(info.videoPageUrl))) {
                                info.videoPageUrl = canonicalById;
                            }
                        }
                        return info;
                    };

                    const seen = new Set();
                    const containers = [];
                    document.querySelectorAll('div[role="article"], [data-pagelet^="FeedUnit"], div[aria-posinset]').forEach((el) => {
                        if (seen.has(el) || isCommentEl(el)) return;
                        seen.add(el);
                        containers.push(el);
                    });

                    for (const container of containers) {
                        try {
                            const videos = Array.from(container.querySelectorAll("video")).filter((v) => {
                                let p = v.parentElement;
                                while (p && p !== container) {
                                    if (p.getAttribute && p.getAttribute("role") === "article") return false;
                                    p = p.parentElement;
                                }
                                return true;
                            });

                            const hasVideoEl = videos.length > 0;
                            const videoLinkEl = Array.from(
                                container.querySelectorAll('a[href*="/videos/"], a[href*="/watch"], a[href*="/reel"], a[href*="/share/v/"], a[href*="/share/r/"], a[href*="video.php"], a[href*="fb.watch"]')
                            ).find((a) => !!parseCanonicalVideoUrl(a.getAttribute("href") || "")) || null;
                            const videoTriggerEl = container.querySelector('[data-video-id], [aria-label*="video" i], [aria-label*="reel" i], [aria-label*="phát" i], [aria-label*="play" i]');
                            const hasVideoHint = hasVideoEl || !!videoLinkEl;
                            const hasRealPostLink = !!container.querySelector('a[href*="/posts/"], a[href*="/permalink/"], a[href*="story_fbid="], a[href*="pfbid"]');

                            if (!hasVideoHint && hasRealPostLink && !videoTriggerEl) continue;

                            const probes = [];
                            if (videos[0]) {
                                const p1 = videos[0].parentElement;
                                const p2 = p1 && p1.parentElement;
                                const p3 = p2 && p2.parentElement;
                                probes.push(videos[0], p1, p2, p3);
                            }
                            if (videoLinkEl) probes.push(videoLinkEl);
                            if (videoTriggerEl) probes.push(videoTriggerEl);
                            probes.push(container);
                            const fiberInfo = inspectFiberMedia(probes);

                            let directMp4Url = fiberInfo.directMp4Hd || fiberInfo.directMp4Sd || "";
                            let posterUrl = fiberInfo.posterUrl || "";
                            if (videos[0]) {
                                const vSrc = normalizeFbUrl(videos[0].currentSrc || videos[0].src || "");
                                if (!directMp4Url && vSrc) directMp4Url = vSrc;
                                const vPoster = normalizeFbUrl(videos[0].poster || "");
                                if (!posterUrl && vPoster) posterUrl = vPoster;
                            }
                            if (!posterUrl && hasVideoEl && videos[0]) {
                                const nearbyImg = (videos[0].closest("div") && videos[0].closest("div").querySelector('img[src*="scontent"]')) || null;
                                if (nearbyImg && nearbyImg.src) posterUrl = nearbyImg.src;
                            }

                            const domParsed = videoLinkEl ? parseCanonicalVideoUrl(videoLinkEl.getAttribute("href") || "") : null;
                            const resolvedVideoPageUrl =
                                fiberInfo.videoPageUrl ||
                                (domParsed ? domParsed.url : "") ||
                                (fiberInfo.videoId ? (fiberInfo.isReel ? "https://www.facebook.com/reel/" + fiberInfo.videoId : "https://www.facebook.com/watch/?v=" + fiberInfo.videoId) : "");

                            const payload = {
                                hasVideo: hasVideoHint || !!directMp4Url || !!resolvedVideoPageUrl || !!fiberInfo.videoId,
                                directMp4Url,
                                videoPageUrl: resolvedVideoPageUrl,
                                postPermalink: fiberInfo.postPermalink || "",
                                posterUrl,
                                videoId: fiberInfo.videoId || (domParsed ? domParsed.id : ""),
                                isReel: !!(fiberInfo.isReel || (domParsed && domParsed.isReel)),
                            };

                            if (payload.hasVideo || payload.postPermalink || payload.videoPageUrl) {
                                container.setAttribute("data-aitype-fb-media", JSON.stringify(payload));
                            }
                        } catch (_) {}
                    }

                    return document.documentElement.outerHTML;
                })();
            `, true);
            const matches = extractFacebookPostsFromHTML(
                html,
                facegroup,
                storySelector,
                postContainerSelector,
                profileNameSelector,
                seeMoreText
            );

            for (const post of matches) {
                if (isCancelled()) break;
                const primaryUrl =
                    canonicalizeFacebookVideoUrl(post.videoUrl) ||
                    cleanFacebookPostPermalink(post.videoUrl) ||
                    post.href.map((u) => canonicalizeFacebookVideoUrl(u)).find(Boolean) ||
                    post.href.map((u) => cleanFacebookPostPermalink(u)).find(Boolean) ||
                    "";
                const key = primaryUrl ||
                    (post.videoId ? `fb_video_${post.videoId}` : "") ||
                    (post.text ? `${post.author.name}::${post.text.substring(0, 120)}` : "") ||
                    (post.images[0] || post.video || "");

                if (key && !seenIds.has(key)) {
                    seenIds.add(key);

                    // Kiểm tra bộ lọc TRƯỚC khi tải ảnh/video để tiết kiệm thời gian & băng thông
                    if (activeFilter.active && !matchesFacebookCrawlFilter(post, activeFilter)) {
                        skippedByFilter++;
                        continue;
                    }

                    const dataPath = path.join(os.homedir(), "Documents", "ai.type", "data", "facebook");
                    const newImages = [];
                    for (const img of post.images) {
                        try {
                            const newImg = await downloadFacebookImage(img, dataPath);
                            newImages.push(newImg);
                        } catch (_) {
                            newImages.push(img);
                        }
                    }
                    post.images = newImages;

                    // Tải poster video về cục bộ (nếu có)
                    if (post.videoPoster && /^https?:\/\//i.test(post.videoPoster)) {
                        try {
                            post.videoPoster = await downloadFacebookImage(post.videoPoster, dataPath);
                        } catch (_) {}
                    }

                    // Tự động tải video về máy; nếu không tải được thì giữ nguyên link video chuẩn (watch/?v= hoặc reel/)
                    let videoLog = "";
                    if (post.hasVideo || post.videoDirectUrl || post.videoUrl || post.videoId) {
                        const targetVideoLink =
                            canonicalizeFacebookVideoUrl(post.videoUrl) ||
                            (post.videoId
                                ? (post.isReel
                                    ? `https://www.facebook.com/reel/${post.videoId}`
                                    : `https://www.facebook.com/watch/?v=${post.videoId}`)
                                : null) ||
                            cleanFacebookPostPermalink(post.videoUrl) ||
                            cleanFacebookPostPermalink(primaryUrl) ||
                            null;
                        sendToRenderer("tools-log", `[FB-Crawl] Đang tải video bài viết của ${post.author.name}${targetVideoLink ? ` (${targetVideoLink})` : ""}...`);
                        const dlRes = await downloadFacebookVideo({
                            directMp4Url: post.videoDirectUrl,
                            videoPageUrl: targetVideoLink,
                            videoId: post.videoId,
                            destDir: dataPath,
                            fbWc,
                            isCancelled,
                        });
                        if (dlRes && dlRes.localUrl) {
                            post.videoLocal = dlRes.localUrl;
                            post.video = dlRes.localUrl;
                            post.videoUrl = targetVideoLink;
                            videoLog = ", đã tải video MP4";
                            // Lưu kèm local MP4 URL vào cuối post.href để không bị mất khi tải lại từ API cũ
                            if (!post.href.includes(dlRes.localUrl)) {
                                post.href = [...post.href, dlRes.localUrl];
                            }
                        } else {
                            post.videoLocal = null;
                            post.videoUrl = targetVideoLink;
                            post.video = targetVideoLink;
                            videoLog = targetVideoLink ? `, giữ link video (${targetVideoLink})` : ", video không có link";
                        }
                        if (targetVideoLink && !post.href.includes(targetVideoLink)) {
                            post.href = [targetVideoLink, ...post.href];
                        }
                    }
                    delete post.videoDirectUrl;
                    const crawledSourceUrl = String(requestedUrl || (fbWc && !fbWc.isDestroyed() ? fbWc.getURL() : "") || "").trim();
                    post.sourceUrl = crawledSourceUrl;
                    post.source_url = crawledSourceUrl;

                    allPosts.push(post);
                    sendToRenderer("tools-log", `[FB-Crawl] Đã lấy (${allPosts.length}/${maxPosts}): ${post.author.name} (${post.images.length} ảnh${videoLog})`);

                    // Phát luồng trực tiếp về frontend
                    sendToRenderer("tools-response", {
                        action: "facebook-crawl-stream",
                        success: true,
                        posts: [post]
                    });
                }
                if (allPosts.length >= maxPosts) break;
            }

            // Kiểm tra tiến độ để tránh vòng lặp vô hạn (khi có bộ lọc, cho phép cuộn sâu hơn nếu trang vẫn còn nạp bài mới)
            const hasNewRawPosts = seenIds.size > previousSeenRawCount;
            previousSeenRawCount = seenIds.size;

            if (allPosts.length === previousPostCount) {
                scrollsWithoutMatch++;
                if (!activeFilter.active || !hasNewRawPosts) {
                    noNewPostLoops++;
                } else {
                    noNewPostLoops = 0;
                    sendToRenderer(
                        "tools-log",
                        `[FB-Crawl] Đang cuộn lọc "${activeFilter.raw}": đã khớp ${allPosts.length}/${maxPosts}, bỏ qua ${skippedByFilter} bài không khớp...`
                    );
                }
            } else {
                noNewPostLoops = 0;
                scrollsWithoutMatch = 0;
            }
            previousPostCount = allPosts.length;

            const maxNoMatchScrolls = activeFilter.active ? 28 : 6;
            if (noNewPostLoops >= 6 || scrollsWithoutMatch >= maxNoMatchScrolls) {
                sendToRenderer(
                    "tools-log",
                    `[FB-Crawl] Dừng quét tại ${allPosts.length} bài${activeFilter.active ? ` (đã lọc bỏ ${skippedByFilter} bài không khớp)` : ""}.`
                );
                break;
            }
        }

        sendToRenderer("tools-response", {
            action: "facebook-crawl",
            success: true,
            posts: allPosts.slice(0, maxPosts),
            skippedByFilter,
            filterQuery: activeFilter.raw,
        });

        if (!args.useWebview && targetWindow && !targetWindow.isDestroyed()) {
            targetWindow.close();
        }
    } catch (err) {
        sendToRenderer("tools-log", `[FB-Crawl] Lỗi: ${err.message}`);
        sendToRenderer("tools-response", {
            action: "facebook-crawl",
            success: false,
            error: err.message,
            posts: allPosts,
        });
    } finally {
        if (activeFacebookCrawlId === crawlId) {
            activeFacebookCrawlId = null;
        }
    }
}

function findNetflixWebContents(targetUrl, uniqueID, useWebview) {
    const allWc = electronWebContents.getAllWebContents().filter((wc) => {
        if (!wc || wc.isDestroyed()) return false;
        if (mainWindow && !mainWindow.isDestroyed() && wc.id === mainWindow.webContents.id) return false;
        const u = (wc.getURL() || "").toLowerCase();
        if (!u || u.startsWith("devtools://")) return false;
        return u.includes("netflix.com");
    });

    if (allWc.length === 0) return null;

    if (uniqueID) {
        const byUnique = allWc.find((wc) => (wc.getURL() || "").includes(`uniqueID=${uniqueID}`));
        if (byUnique) return byUnique;
    }

    const webviews = allWc.filter((wc) => typeof wc.getType === "function" && wc.getType() === "webview");
    const pool = useWebview && webviews.length > 0 ? webviews : allWc;

    if (targetUrl) {
        try {
            const wantPath = new URL(targetUrl).pathname.replace(/\/+$/, "").toLowerCase();
            if (wantPath) {
                const exactPath = pool.find((wc) => {
                    try {
                        return new URL(wc.getURL()).pathname.replace(/\/+$/, "").toLowerCase() === wantPath;
                    } catch (_) {
                        return false;
                    }
                });
                if (exactPath) return exactPath;
            }
        } catch (_) {}
    }

    return pool[pool.length - 1] || null;
}

async function downloadNetflixImage(url, destDir, redirectDepth = 0) {
    if (!url || !/^https?:\/\//i.test(url)) return url;
    if (redirectDepth > 3) return url;
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }

    return new Promise((resolve) => {
        try {
            const client = url.startsWith("https") ? https : http;
            const req = client.get(
                url,
                {
                    headers: {
                        "User-Agent":
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                        Referer: "https://www.netflix.com/",
                        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
                    },
                    timeout: 12000,
                },
                (res) => {
                    if (
                        res.statusCode >= 300 &&
                        res.statusCode < 400 &&
                        res.headers.location
                    ) {
                        res.resume();
                        const nextUrl = new URL(res.headers.location, url).href;
                        return resolve(downloadNetflixImage(nextUrl, destDir, redirectDepth + 1));
                    }
                    if (res.statusCode !== 200) {
                        res.resume();
                        return resolve(url);
                    }
                    const ct = String(res.headers["content-type"] || "").toLowerCase();
                    let ext = ".jpg";
                    if (ct.includes("webp") || /\.webp(\?|$)/i.test(url)) ext = ".webp";
                    else if (ct.includes("png") || /\.png(\?|$)/i.test(url)) ext = ".png";

                    const filename =
                        "nf_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7) + ext;
                    const destPath = path.join(destDir, filename);
                    const file = fs.createWriteStream(destPath);
                    res.pipe(file);
                    file.on("finish", () => {
                        file.close(() =>
                            resolve(`http://localhost:${fallbackPort}/data/netflix/${filename}`)
                        );
                    });
                    file.on("error", () => {
                        fs.unlink(destPath, () => {});
                        resolve(url);
                    });
                }
            );
            req.on("timeout", () => {
                req.destroy();
                resolve(url);
            });
            req.on("error", () => resolve(url));
        } catch (_) {
            resolve(url);
        }
    });
}

function fetchNetflixHtmlWithoutCookies(url, redirectDepth = 0) {
    if (!url || redirectDepth > 4) return Promise.resolve(null);
    return new Promise((resolve) => {
        try {
            const client = url.startsWith("https") ? https : http;
            const req = client.get(
                url,
                {
                    headers: {
                        "User-Agent":
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
                        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    },
                    timeout: 10000,
                },
                (res) => {
                    if (
                        res.statusCode >= 300 &&
                        res.statusCode < 400 &&
                        res.headers.location
                    ) {
                        res.resume();
                        const nextUrl = new URL(res.headers.location, url).href;
                        return resolve(fetchNetflixHtmlWithoutCookies(nextUrl, redirectDepth + 1));
                    }
                    if (res.statusCode !== 200) {
                        res.resume();
                        return resolve(null);
                    }
                    let body = "";
                    res.setEncoding("utf8");
                    res.on("data", (chunk) => {
                        if (body.length < 1500000) body += chunk;
                    });
                    res.on("end", () => resolve(body));
                    res.on("error", () => resolve(null));
                }
            );
            req.on("timeout", () => {
                req.destroy();
                resolve(null);
            });
            req.on("error", () => resolve(null));
        } catch (_) {
            resolve(null);
        }
    });
}

async function fetchNetflixPublicTitleMeta(videoId) {
    const cleanId = String(videoId || "").replace(/[^0-9]/g, "");
    if (!cleanId) return null;
    try {
        const html = await fetchNetflixHtmlWithoutCookies(`https://www.netflix.com/vn/title/${cleanId}`);
        if (!html) return null;

        const $ = cheerio.load(html);
        const out = {
            title: "",
            synopsis: "",
            genres: [],
            actors: [],
            creators: [],
            releaseYear: "",
            maturityRating: "",
            duration: "",
            mediaType: "",
            image: "",
            trailerUrl: "",
            trailerThumb: "",
        };

        $('script[type="application/ld+json"]').each((_, sc) => {
            try {
                const raw = $(sc).text() || "";
                const data = JSON.parse(raw);
                const obj = Array.isArray(data) ? data[0] : data;
                if (!obj || typeof obj !== "object") return;

                if (obj.name && !out.title) out.title = String(obj.name).trim();
                if (obj.description && !out.synopsis) out.synopsis = String(obj.description).trim();
                if (obj.contentRating && !out.maturityRating) out.maturityRating = String(obj.contentRating).trim();
                if (obj.dateCreated && !out.releaseYear) {
                    const ym = String(obj.dateCreated).match(/(19|20)\d{2}/);
                    if (ym) out.releaseYear = ym[0];
                }
                if (obj["@type"] && !out.mediaType) {
                    const tp = String(obj["@type"]).toLowerCase();
                    if (tp.includes("tv") || tp.includes("series")) out.mediaType = "Phim bộ";
                    else if (tp.includes("movie")) out.mediaType = "Phim lẻ";
                }
                if (obj.genre) {
                    const gs = Array.isArray(obj.genre) ? obj.genre : [obj.genre];
                    for (const g of gs) {
                        if (typeof g === "string" && g.trim() && !out.genres.includes(g.trim())) {
                            out.genres.push(g.trim());
                        }
                    }
                }
                if (Array.isArray(obj.actors)) {
                    for (const a of obj.actors) {
                        const n = a && (a.name || a);
                        if (typeof n === "string" && n.trim() && !out.actors.includes(n.trim())) {
                            out.actors.push(n.trim());
                        }
                    }
                }
                const creatorPool = [
                    ...(Array.isArray(obj.creator) ? obj.creator : (obj.creator ? [obj.creator] : [])),
                    ...(Array.isArray(obj.director) ? obj.director : (obj.director ? [obj.director] : [])),
                ];
                for (const c of creatorPool) {
                    const n = c && (c.name || c);
                    if (typeof n === "string" && n.trim() && !out.creators.includes(n.trim())) {
                        out.creators.push(n.trim());
                    }
                }
                if (obj.image && !out.image) {
                    out.image = typeof obj.image === "string" ? obj.image.trim() : String(obj.image.url || "").trim();
                }
                if (obj.trailer && typeof obj.trailer === "object") {
                    const tr = Array.isArray(obj.trailer) ? obj.trailer[0] : obj.trailer;
                    if (tr && typeof tr.contentUrl === "string" && /^https?:\/\//i.test(tr.contentUrl)) {
                        out.trailerUrl = tr.contentUrl.trim();
                    }
                    if (tr && typeof tr.thumbnailUrl === "string" && /^https?:\/\//i.test(tr.thumbnailUrl)) {
                        out.trailerThumb = tr.thumbnailUrl.trim();
                    }
                }
            } catch (_) {}
        });

        // Bổ sung từ DOM public /vn/title/<id>
        const domSyn = $('[data-uia="title-info-synopsis-talent"], [data-uia="title-info-synopsis"]').first().text().replace(/\s+/g, " ").trim();
        if (domSyn && !out.synopsis) out.synopsis = domSyn;

        const domCreators = $('[data-uia="info-creators"]').first().text().replace(/^[^:]+:\s*/i, "").replace(/\s+/g, " ").trim();
        if (domCreators && out.creators.length === 0) {
            for (const c of domCreators.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
                if (!out.creators.includes(c)) out.creators.push(c);
            }
        }

        const domActors = $('[data-uia="info-starring"]').first().text().replace(/^[^:]+:\s*/i, "").replace(/\s+/g, " ").trim();
        if (domActors && out.actors.length === 0) {
            for (const a of domActors.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
                if (!out.actors.includes(a)) out.actors.push(a);
            }
        }

        const seasonOpts = $('[data-uia="season-selector"] option').map((_, el) => $(el).text().trim()).get().filter(Boolean);
        if (seasonOpts.length > 0 && !out.duration) {
            out.duration = `${seasonOpts.length} mùa`;
        }

        const ogDesc = $('meta[property="og:description"], meta[name="description"]').first().attr("content");
        if (ogDesc && !out.synopsis) out.synopsis = String(ogDesc).trim();

        const ogImg = $('meta[property="og:image"]').first().attr("content");
        if (ogImg && !out.image) out.image = String(ogImg).trim();

        const ogTitle = $('meta[property="og:title"]').first().attr("content");
        if (ogTitle && !out.title) out.title = String(ogTitle).replace(/\s*\|\s*Netflix.*$/i, "").trim();

        return out;
    } catch (_) {
        return null;
    }
}

async function downloadNetflixVideo(url, destDir, videoId = "", redirectDepth = 0) {
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (redirectDepth > 3) return null;
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }
    const maxBytes = 35 * 1024 * 1024; // Giới hạn an toàn 35MB cho trailer

    return new Promise((resolve) => {
        try {
            const client = url.startsWith("https") ? https : http;
            const req = client.get(
                url,
                {
                    headers: {
                        "User-Agent":
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                        Referer: "https://www.netflix.com/",
                    },
                    timeout: 25000,
                },
                (res) => {
                    if (
                        res.statusCode >= 300 &&
                        res.statusCode < 400 &&
                        res.headers.location
                    ) {
                        res.resume();
                        const nextUrl = new URL(res.headers.location, url).href;
                        return resolve(downloadNetflixVideo(nextUrl, destDir, videoId, redirectDepth + 1));
                    }
                    if (res.statusCode !== 200) {
                        res.resume();
                        return resolve(null);
                    }
                    const contentLen = Number(res.headers["content-length"] || 0);
                    if (contentLen > maxBytes) {
                        res.resume();
                        return resolve(null);
                    }
                    const safeId = String(videoId || "").replace(/[^0-9a-z]/gi, "").slice(0, 16) || "clip";
                    const filename = `nf_vid_${safeId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`;
                    const destPath = path.join(destDir, filename);
                    const file = fs.createWriteStream(destPath);
                    let received = 0;
                    let aborted = false;

                    res.on("data", (chunk) => {
                        received += chunk.length;
                        if (received > maxBytes && !aborted) {
                            aborted = true;
                            req.destroy();
                            file.destroy();
                            fs.unlink(destPath, () => {});
                            resolve(null);
                        }
                    });
                    res.pipe(file);
                    file.on("finish", () => {
                        if (aborted) return;
                        file.close(() =>
                            resolve(`http://localhost:${fallbackPort}/data/netflix/${filename}`)
                        );
                    });
                    file.on("error", () => {
                        if (aborted) return;
                        aborted = true;
                        fs.unlink(destPath, () => {});
                        resolve(null);
                    });
                }
            );
            req.on("timeout", () => {
                req.destroy();
                resolve(null);
            });
            req.on("error", () => resolve(null));
        } catch (_) {
            resolve(null);
        }
    });
}

function buildNetflixPostText(item) {
    const lines = [];
    const badges = [];
    if (item.rank) badges.push(`Top ${item.rank}`);
    if (item.section) badges.push(item.section);
    const prefix = badges.length > 0 ? `[${badges.join(" · ")}] ` : "";

    const metaParts = [];
    if (item.releaseYear) metaParts.push(String(item.releaseYear));
    if (item.mediaType) metaParts.push(item.mediaType);
    if (item.duration) metaParts.push(item.duration);
    if (item.maturityRating) metaParts.push(item.maturityRating);
    if (item.availabilityDate) metaParts.push(item.availabilityDate);

    const headline = `${prefix}${item.title}${metaParts.length > 0 ? ` (${metaParts.join(" · ")})` : ""}`;
    lines.push(headline);

    if (Array.isArray(item.genres) && item.genres.length > 0) {
        lines.push(`Thể loại: ${item.genres.slice(0, 6).join(", ")}`);
    }
    if (item.synopsis) {
        lines.push(`Nội dung: ${item.synopsis}`);
    }
    if (Array.isArray(item.actors) && item.actors.length > 0) {
        lines.push(`Diễn viên: ${item.actors.slice(0, 6).join(", ")}`);
    }
    if (Array.isArray(item.creators) && item.creators.length > 0) {
        lines.push(`Tác giả / Đạo diễn: ${item.creators.slice(0, 4).join(", ")}`);
    }
    if (item.statsText) {
        lines.push(`Thống kê: ${item.statsText}`);
    }
    if (item.url) {
        lines.push(`Link: ${item.url}`);
    }
    return lines.join("\n");
}

async function netflixCrawl(args) {
    const {
        url: requestedUrl = "https://www.netflix.com/latest",
        uniqueID,
        facegroup = "",
        username = "",
        existingVideoIds = [],
        maxPosts = 20,
        filterQuery = "",
        filterSpec: providedFilterSpec = null,
    } = args || {};

    const crawlId = uniqueID || createUniqueID();
    activeNetflixCrawlId = crawlId;
    const isCancelled = () => activeNetflixCrawlId !== crawlId;
    const activeFilter = parseFacebookCrawlFilter(filterQuery, providedFilterSpec);

    const allPosts = [];
    const seenKeys = new Set();
    let skippedByFilter = 0;
    let skippedDuplicates = 0;

    // Nạp danh sách videoId Netflix đã quét đủ nội dung từ trước để tránh trùng lặp & tự động lấy phim mới
    const alreadySavedCompleteIds = new Set();
    if (Array.isArray(existingVideoIds)) {
        for (const vid of existingVideoIds) {
            const clean = String(vid || "").replace(/[^0-9]/g, "");
            if (clean) alreadySavedCompleteIds.add(clean);
        }
    }
    try {
        const db = getArticlesDatabase(username || undefined);
        if (db) {
            const existingRows = await new Promise((resolve) => {
                db.all(
                    `SELECT id, text, href_json FROM local_facebook_posts WHERE id LIKE 'netflix_%' OR source_url LIKE '%netflix.com%' OR href_json LIKE '%netflix.com/%title/%'`,
                    [],
                    (err, rows) => resolve(err ? [] : (rows || []))
                );
            });
            for (const r of existingRows) {
                const txt = String(r.text || "");
                // Chỉ bỏ qua nếu bản đã lưu đã có đầy đủ tóm tắt nội dung; bản cũ thiếu nội dung sẽ được cập nhật đè sạch sẽ
                if (!txt.includes("Nội dung:")) continue;
                const idM = String(r.id || "").match(/^netflix_(\d{5,20})$/i);
                if (idM) {
                    alreadySavedCompleteIds.add(idM[1]);
                    continue;
                }
                const hrefM = String(r.href_json || "").match(/netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:title|watch)\/(\d{5,20})/i);
                if (hrefM) alreadySavedCompleteIds.add(hrefM[1]);
            }
        }
    } catch (_) {}

    try {
        sendToRenderer("tools-log", `[Netflix-Crawl] Khởi động trình quét Netflix: ${requestedUrl}`);
        if (activeFilter.active) {
            const parts = [];
            if (activeFilter.authorKeywords.length) parts.push(`danh mục/tác giả: [${activeFilter.authorKeywords.join(", ")}]`);
            if (activeFilter.includeKeywords.length) parts.push(`từ khóa: [${activeFilter.includeKeywords.join(", ")}]`);
            if (activeFilter.excludeKeywords.length) parts.push(`loại trừ: [${activeFilter.excludeKeywords.join(", ")}]`);
            sendToRenderer("tools-log", `[Netflix-Crawl] Áp dụng bộ lọc "${activeFilter.raw}" -> ${parts.join(" | ")}`);
        }

        let nfWc = null;
        let retries = 20;
        while (retries > 0 && !nfWc && !isCancelled()) {
            nfWc = findNetflixWebContents(requestedUrl, uniqueID, args.useWebview);
            if (nfWc) break;
            sendToRenderer("tools-log", `[Netflix-Crawl] Đang đợi tab Netflix mở trong Web Tools... (${retries}s)`);
            await new Promise((r) => setTimeout(r, 1000));
            retries--;
        }

        if (isCancelled()) {
            sendToRenderer("tools-response", { action: "netflix-crawl", success: true, posts: allPosts });
            return;
        }

        if (!nfWc || nfWc.isDestroyed()) {
            const errMsg = "Không tìm thấy tab/webview Netflix đang mở trong Web Tools.";
            sendToRenderer("tools-log", `[Netflix-Crawl] Lỗi: ${errMsg}`);
            sendToRenderer("tools-response", { action: "netflix-crawl", success: false, error: errMsg, posts: [] });
            return;
        }

        // Điều hướng tới đúng URL yêu cầu nếu đang ở trang Netflix khác (trừ khi đang bị chuyển sang /login)
        if (requestedUrl) {
            try {
                const curParsed = new URL(nfWc.getURL());
                const wantParsed = new URL(requestedUrl);
                const curPath = curParsed.pathname.replace(/\/+$/, "").toLowerCase();
                const wantPath = wantParsed.pathname.replace(/\/+$/, "").toLowerCase();
                const isLoginPath = curPath.includes("/login") || curPath.includes("/signup");
                if (!isLoginPath && curPath !== wantPath) {
                    sendToRenderer("tools-log", `[Netflix-Crawl] Đang chuyển webview tới: ${requestedUrl}`);
                    await nfWc.loadURL(requestedUrl);
                }
            } catch (_) {}
        }

        // Đợi trang tải xong
        let loadWait = 30;
        while (loadWait > 0 && !nfWc.isDestroyed() && nfWc.isLoading() && !isCancelled()) {
            await new Promise((r) => setTimeout(r, 500));
            loadWait--;
        }
        await new Promise((r) => setTimeout(r, 1800));

        // Kiểm tra màn hình đăng nhập hoặc chọn hồ sơ (Profile Gate)
        const checkPageGate = async () => {
            if (nfWc.isDestroyed()) return { state: "destroyed" };
            return nfWc.executeJavaScript(`
                (() => {
                    const href = (window.location.href || "").toLowerCase();
                    const hasCards = Boolean(
                        document.querySelector(".lolomoRow, .title-card, .slider-item, [data-uia='top10-table'], table tbody tr")
                    );
                    const hasJsonLd = Boolean(document.querySelector('script[type="application/ld+json"]'));
                    const isProfileGate = Boolean(
                        document.querySelector(".list-profiles, .profile-gate-container, [data-uia='profile-gate-label']")
                    );
                    const isLogin =
                        !hasCards &&
                        !hasJsonLd &&
                        (
                            href.includes("/login") ||
                            href.includes("/signup") ||
                            Boolean(document.querySelector('input[name="userLoginId"], .login-form, [data-uia="login-field"]'))
                        );
                    return { state: isProfileGate ? "profile" : (isLogin ? "login" : "ready"), href };
                })();
            `, true);
        };

        let gate = await checkPageGate();
        if (gate.state === "profile") {
            sendToRenderer(
                "tools-log",
                "[Netflix-Crawl] Netflix đang ở màn hình chọn hồ sơ (Profile). Vui lòng chọn 1 hồ sơ trên khung Web Tools bên phải (đợi tối đa 25s)..."
            );
            let waitProfile = 17;
            while (waitProfile > 0 && !isCancelled() && !nfWc.isDestroyed()) {
                await new Promise((r) => setTimeout(r, 1500));
                gate = await checkPageGate();
                if (gate.state !== "profile") break;
                waitProfile--;
            }
            if (gate.state === "profile") {
                const errMsg = "Netflix đang dừng ở màn hình chọn hồ sơ (Profile). Hãy chọn 1 hồ sơ trên khung Web Tools rồi bấm Quét lại.";
                sendToRenderer("tools-response", { action: "netflix-crawl", success: false, error: errMsg, posts: [] });
                return;
            }
            // Sau khi chọn profile, đảm bảo chuyển sang đúng requestedUrl (VD: /latest)
            try {
                const curPath = new URL(nfWc.getURL()).pathname.replace(/\/+$/, "").toLowerCase();
                const wantPath = new URL(requestedUrl).pathname.replace(/\/+$/, "").toLowerCase();
                if (curPath !== wantPath) {
                    await nfWc.loadURL(requestedUrl);
                    let w2 = 20;
                    while (w2 > 0 && !nfWc.isDestroyed() && nfWc.isLoading()) {
                        await new Promise((r) => setTimeout(r, 500));
                        w2--;
                    }
                    await new Promise((r) => setTimeout(r, 1800));
                }
            } catch (_) {}
            gate = await checkPageGate();
        }

        if (gate.state === "login") {
            const errMsg =
                "Trang Netflix yêu cầu đăng nhập. Vui lòng đăng nhập tài khoản Netflix ngay trong khung Web Tools bên phải rồi bấm Quét lại.";
            sendToRenderer("tools-log", `[Netflix-Crawl] ${errMsg}`);
            sendToRenderer("tools-response", { action: "netflix-crawl", success: false, error: errMsg, posts: [] });
            return;
        }

        // Helper làm giàu thông tin từ /title/<id> ngay trong ngữ cảnh phiên đăng nhập webview (JSON-LD + og:*)
        const enrichNetflixTitle = async (videoId) => {
            if (!videoId || nfWc.isDestroyed()) return null;
            try {
                return await nfWc.executeJavaScript(`
                    (async () => {
                        try {
                            const ctrl = new AbortController();
                            const t = setTimeout(() => ctrl.abort(), 4500);
                            const resp = await fetch("/title/${String(videoId).replace(/[^0-9]/g, "")}", {
                                credentials: "include",
                                signal: ctrl.signal
                            });
                            clearTimeout(t);
                            if (!resp.ok) return null;
                            const html = await resp.text();
                            const doc = new DOMParser().parseFromString(html, "text/html");
                            const out = { title: "", synopsis: "", genres: [], actors: [], releaseYear: "", maturityRating: "", image: "", mediaType: "" };

                            const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
                            for (const sc of scripts) {
                                try {
                                    const data = JSON.parse(sc.textContent || "{}");
                                    const obj = Array.isArray(data) ? data[0] : data;
                                    if (!obj || typeof obj !== "object") continue;
                                    if (obj.name && !out.title) out.title = String(obj.name).trim();
                                    if (obj.description && !out.synopsis) out.synopsis = String(obj.description).trim();
                                    if (obj.contentRating && !out.maturityRating) out.maturityRating = String(obj.contentRating).trim();
                                    if (obj.dateCreated && !out.releaseYear) {
                                        const ym = String(obj.dateCreated).match(/(19|20)\\d{2}/);
                                        if (ym) out.releaseYear = ym[0];
                                    }
                                    if (obj["@type"] && !out.mediaType) {
                                        const tp = String(obj["@type"]).toLowerCase();
                                        if (tp.includes("tv") || tp.includes("series")) out.mediaType = "Phim bộ";
                                        else if (tp.includes("movie")) out.mediaType = "Phim lẻ";
                                    }
                                    if (obj.genre) {
                                        const gs = Array.isArray(obj.genre) ? obj.genre : [obj.genre];
                                        for (const g of gs) {
                                            if (g && typeof g === "string" && !out.genres.includes(g.trim())) out.genres.push(g.trim());
                                        }
                                    }
                                    if (Array.isArray(obj.actors)) {
                                        for (const a of obj.actors) {
                                            const n = a && (a.name || a);
                                            if (n && typeof n === "string" && !out.actors.includes(n.trim())) out.actors.push(n.trim());
                                        }
                                    }
                                    if (obj.image && !out.image) {
                                        out.image = typeof obj.image === "string" ? obj.image : (obj.image.url || "");
                                    }
                                } catch (_) {}
                            }

                            const ogDesc = doc.querySelector('meta[property="og:description"], meta[name="description"]')?.getAttribute("content");
                            if (ogDesc && !out.synopsis) out.synopsis = ogDesc.trim();
                            const ogImg = doc.querySelector('meta[property="og:image"]')?.getAttribute("content");
                            if (ogImg && !out.image) out.image = ogImg.trim();
                            const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute("content");
                            if (ogTitle && !out.title) out.title = ogTitle.replace(/\\s*\\|\\s*Netflix.*$/i, "").trim();

                            return out;
                        } catch (_) {
                            return null;
                        }
                    })();
                `, true);
            } catch (_) {
                return null;
            }
        };

        const dataPath = path.join(os.homedir(), "Documents", "ai.type", "data", "netflix");
        const crawledSourceUrl = String(requestedUrl || nfWc.getURL() || "https://www.netflix.com/latest").trim();

        let noNewLoops = 0;
        let scrollsWithoutMatch = 0;
        let previousPostCount = 0;
        let previousSeenCount = 0;
        let scrollCount = 0;
        const maxScrolls = activeFilter.active ? 35 : 22;

        while (allPosts.length < maxPosts && scrollCount < maxScrolls && !isCancelled()) {
            if (nfWc.isDestroyed()) break;

            if (scrollCount > 0) {
                try {
                    const advanceCarousels = noNewLoops >= 2;
                    await nfWc.executeJavaScript(`
                        (() => {
                            if (${advanceCarousels ? "true" : "false"}) {
                                const nextBtns = Array.from(document.querySelectorAll(".lolomoRow .handleNext, [data-list-context] .handleNext"));
                                for (const btn of nextBtns.slice(0, 6)) {
                                    try { btn.click(); } catch (_) {}
                                }
                            } else {
                                window.scrollBy({ top: 900, behavior: "smooth" });
                            }
                        })();
                    `, true);
                } catch (_) {}
                await new Promise((r) => setTimeout(r, 1500));
            }
            scrollCount++;

            let extractedItems = [];
            try {
                extractedItems = await nfWc.executeJavaScript(`
                    (() => {
                        const results = [];
                        const seenLocal = new Set();

                        // 1. Truy cập Falcor cache của Netflix (nếu có) để lấy synopsis, năm, thể loại, ảnh nét
                        let falcorRoot = null;
                        try {
                            falcorRoot =
                                (window.netflix && window.netflix.falcorCache) ||
                                (window.netflix &&
                                    window.netflix.appContext &&
                                    window.netflix.appContext.state &&
                                    window.netflix.appContext.state.model &&
                                    typeof window.netflix.appContext.state.model.getCache === "function" &&
                                    window.netflix.appContext.state.model.getCache()) ||
                                null;
                        } catch (_) {}

                        const unwrap = (node, depth = 0) => {
                            if (!node || depth > 5) return node;
                            if (typeof node === "object" && node.$type === "ref" && Array.isArray(node.value) && falcorRoot) {
                                let cur = falcorRoot;
                                for (const seg of node.value) {
                                    if (cur && typeof cur === "object" && seg in cur) cur = cur[seg];
                                    else return null;
                                }
                                return unwrap(cur, depth + 1);
                            }
                            if (typeof node === "object" && "$type" in node && "value" in node) {
                                return node.value;
                            }
                            return node;
                        };

                        const getFalcorVideoMeta = (vid) => {
                            const meta = {
                                title: "",
                                synopsis: "",
                                releaseYear: "",
                                maturityRating: "",
                                duration: "",
                                mediaType: "",
                                availabilityDate: "",
                                genres: [],
                                images: [],
                            };
                            if (!vid || !falcorRoot || !falcorRoot.videos || !falcorRoot.videos[vid]) return meta;
                            const v = unwrap(falcorRoot.videos[vid]);
                            if (!v || typeof v !== "object") return meta;

                            const t = unwrap(v.title);
                            if (typeof t === "string") meta.title = t.trim();

                            const ctxSyn = unwrap(v.contextualSynopsis);
                            const rawSyn = unwrap(v.synopsis);
                            if (ctxSyn && typeof ctxSyn.text === "string" && ctxSyn.text.trim()) {
                                meta.synopsis = ctxSyn.text.trim();
                            } else if (typeof rawSyn === "string" && rawSyn.trim()) {
                                meta.synopsis = rawSyn.trim();
                            }

                            const ry = unwrap(v.releaseYear);
                            if (ry) meta.releaseYear = String(ry);

                            const sum = unwrap(v.summary);
                            if (sum && sum.type) {
                                meta.mediaType = sum.type === "show" ? "Phim bộ" : (sum.type === "movie" ? "Phim lẻ" : "");
                            }

                            const mat = unwrap(v.maturity);
                            if (mat && mat.rating && mat.rating.value) {
                                meta.maturityRating = String(mat.rating.value);
                            }

                            const numSeasons = unwrap(v.numSeasonsLabel);
                            const runtime = unwrap(v.runtime);
                            if (typeof numSeasons === "string" && numSeasons.trim()) {
                                meta.duration = numSeasons.trim();
                            } else if (typeof runtime === "number" && runtime > 0) {
                                const mins = Math.round(runtime / 60);
                                const hrs = Math.floor(mins / 60);
                                const rem = mins % 60;
                                meta.duration = hrs > 0 ? (rem > 0 ? hrs + "g " + rem + "p" : hrs + "g") : mins + " phút";
                            }

                            const avail = unwrap(v.availability);
                            if (avail && typeof avail.availabilityDate === "string" && avail.availabilityDate.trim()) {
                                meta.availabilityDate = avail.availabilityDate.trim();
                            }

                            const collectNames = (obj) => {
                                if (!obj || typeof obj !== "object") return;
                                for (const k of Object.keys(obj)) {
                                    if (!/^\\d+$/.test(k)) continue;
                                    const item = unwrap(obj[k]);
                                    const name = item && (unwrap(item.name) || unwrap(item.title));
                                    if (typeof name === "string" && name.trim() && !meta.genres.includes(name.trim())) {
                                        meta.genres.push(name.trim());
                                    }
                                }
                            };
                            collectNames(unwrap(v.tags));
                            collectNames(unwrap(v.genres));

                            const collectArtUrls = (obj, depth = 0) => {
                                if (!obj || typeof obj !== "object" || depth > 4) return;
                                const u = unwrap(obj.url);
                                if (typeof u === "string" && /^https?:\\/\\//i.test(u) && !meta.images.includes(u)) {
                                    meta.images.push(u);
                                }
                                for (const k of Object.keys(obj)) {
                                    if (k === "$type" || k === "url") continue;
                                    collectArtUrls(unwrap(obj[k]), depth + 1);
                                }
                            };
                            collectArtUrls(unwrap(v.storyArt));
                            collectArtUrls(unwrap(v.interestingMoment));
                            collectArtUrls(unwrap(v.boxarts));
                            return meta;
                        };

                        const pushItem = (raw) => {
                            const title = String(raw.title || "").trim();
                            const vid = String(raw.videoId || "").replace(/[^0-9]/g, "");
                            const url = raw.url || (vid ? "https://www.netflix.com/title/" + vid : window.location.href);
                            if (!title && !vid) return;
                            const dedupKey = vid ? "vid_" + vid : "t_" + title.toLowerCase();
                            if (seenLocal.has(dedupKey)) return;
                            seenLocal.add(dedupKey);
                            results.push({
                                videoId: vid,
                                title: title || ("Netflix #" + vid),
                                section: String(raw.section || "").trim(),
                                rank: raw.rank || "",
                                url,
                                synopsis: String(raw.synopsis || "").trim(),
                                releaseYear: String(raw.releaseYear || "").trim(),
                                maturityRating: String(raw.maturityRating || "").trim(),
                                duration: String(raw.duration || "").trim(),
                                mediaType: String(raw.mediaType || "").trim(),
                                availabilityDate: String(raw.availabilityDate || "").trim(),
                                genres: Array.isArray(raw.genres) ? raw.genres : [],
                                actors: Array.isArray(raw.actors) ? raw.actors : [],
                                statsText: String(raw.statsText || "").trim(),
                                images: Array.isArray(raw.images) ? [...new Set(raw.images.filter((u) => typeof u === "string" && /^https?:\\/\\//i.test(u)))] : [],
                            });
                        };

                        // 2. Quét các hàng phim trên /latest, /browse, /search (.lolomoRow)
                        const rows = Array.from(document.querySelectorAll(".lolomoRow, [data-list-context]"));
                        for (const row of rows) {
                            const headerEl = row.querySelector(".row-header-title, .rowHeader, h2, h3");
                            const sectionTitle = headerEl ? (headerEl.textContent || "").replace(/\\s+/g, " ").trim() : "";
                            const listCtx = (row.getAttribute("data-list-context") || "").toLowerCase();
                            const isTop10Row =
                                listCtx.includes("mostwatched") ||
                                listCtx.includes("topten") ||
                                /top\\s*10/i.test(sectionTitle);

                            const cards = Array.from(row.querySelectorAll(".slider-item, .title-card-container, .title-card"));
                            let cardIdx = 0;
                            for (const card of cards) {
                                cardIdx++;
                                let videoId = "";
                                const trackEl = card.querySelector("[data-ui-tracking-context]") || card.closest("[data-ui-tracking-context]");
                                if (trackEl) {
                                    try {
                                        const rawCtx = trackEl.getAttribute("data-ui-tracking-context") || "";
                                        const parsedCtx = JSON.parse(decodeURIComponent(rawCtx));
                                        if (parsedCtx && parsedCtx.video_id) videoId = String(parsedCtx.video_id);
                                    } catch (_) {
                                        const m = (trackEl.getAttribute("data-ui-tracking-context") || "").match(/video_id(?:%22|")?\\s*(?:%3A|:)\\s*(\\d+)/i);
                                        if (m) videoId = m[1];
                                    }
                                }

                                const linkEl = card.querySelector('a[href*="/watch/"], a[href*="/title/"], a[aria-label]');
                                if (!videoId && linkEl) {
                                    const href = linkEl.getAttribute("href") || "";
                                    const m = href.match(/\\/(?:watch|title)\\/(\\d+)/i);
                                    if (m) videoId = m[1];
                                }

                                const imgEl = card.querySelector("img.boxart-image, img[src*='nflx'], img");
                                const fallbackTextEl = card.querySelector(".fallback-text, .title-card-title");
                                let domTitle =
                                    (linkEl && linkEl.getAttribute("aria-label")) ||
                                    (fallbackTextEl && fallbackTextEl.textContent) ||
                                    (imgEl && imgEl.getAttribute("alt")) ||
                                    "";
                                domTitle = String(domTitle || "").replace(/\\s+/g, " ").trim();

                                const imgs = [];
                                if (imgEl) {
                                    const src = imgEl.currentSrc || imgEl.getAttribute("src") || "";
                                    if (/^https?:\\/\\//i.test(src)) imgs.push(src);
                                }
                                const bgEl = card.querySelector("[style*='background-image']");
                                if (bgEl) {
                                    const bm = (bgEl.getAttribute("style") || "").match(/url\\(["']?(https?:[^"')]+)["']?\\)/i);
                                    if (bm && bm[1]) imgs.push(bm[1]);
                                }

                                const fMeta = getFalcorVideoMeta(videoId);
                                const mergedTitle = fMeta.title || domTitle;
                                if (!mergedTitle && !videoId) continue;

                                let rank = "";
                                if (isTop10Row) {
                                    const rankMatch = (card.className || "").match(/slider-item-(\\d+)/);
                                    if (rankMatch) rank = String(Number(rankMatch[1]) + 1);
                                    else if (cardIdx <= 10) rank = String(cardIdx);
                                }

                                pushItem({
                                    videoId,
                                    title: mergedTitle,
                                    section: sectionTitle,
                                    rank,
                                    url: videoId ? "https://www.netflix.com/title/" + videoId : (linkEl ? new URL(linkEl.getAttribute("href") || "", window.location.origin).href : window.location.href),
                                    synopsis: fMeta.synopsis,
                                    releaseYear: fMeta.releaseYear,
                                    maturityRating: fMeta.maturityRating,
                                    duration: fMeta.duration,
                                    mediaType: fMeta.mediaType,
                                    availabilityDate: fMeta.availabilityDate,
                                    genres: fMeta.genres,
                                    images: [...imgs, ...fMeta.images].slice(0, 3),
                                });
                            }
                        }

                        // 3. Trang công khai Tudum Top 10 (netflix.com/tudum/top10)
                        if (results.length === 0 && /\\/tudum\\/top10/i.test(window.location.pathname)) {
                            const trList = Array.from(document.querySelectorAll("table tbody tr"));
                            trList.forEach((tr, idx) => {
                                const cells = Array.from(tr.querySelectorAll("td"));
                                const linkEl = tr.querySelector('a[href*="/title/"], a[href*="netflix.com"]');
                                const imgEl = tr.querySelector("img");
                                const btnOrTitle = tr.querySelector("button, a, [data-uia*='title']") || cells[1] || cells[0];
                                const title = btnOrTitle ? (btnOrTitle.textContent || "").replace(/\\s+/g, " ").trim() : "";
                                if (!title) return;
                                let vid = "";
                                if (linkEl) {
                                    const m = (linkEl.getAttribute("href") || "").match(/\\/title\\/(\\d+)/i);
                                    if (m) vid = m[1];
                                }
                                const stats = cells.slice(2).map((c) => (c.textContent || "").replace(/\\s+/g, " ").trim()).filter(Boolean).join(" · ");
                                pushItem({
                                    videoId: vid,
                                    title,
                                    section: "Netflix Top 10",
                                    rank: String(idx + 1),
                                    url: linkEl ? new URL(linkEl.getAttribute("href"), window.location.origin).href : window.location.href,
                                    statsText: stats,
                                    images: imgEl && imgEl.src ? [imgEl.src] : [],
                                });
                            });
                        }

                        // 4. Trang chi tiết 1 phim (netflix.com/*/title/<id>) có JSON-LD
                        if (results.length === 0) {
                            const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                            for (const sc of scripts) {
                                try {
                                    const data = JSON.parse(sc.textContent || "{}");
                                    const obj = Array.isArray(data) ? data[0] : data;
                                    if (!obj || !obj.name) continue;
                                    const m = (window.location.pathname || "").match(/\\/title\\/(\\d+)/i);
                                    const img = typeof obj.image === "string" ? obj.image : (obj.image && obj.image.url ? obj.image.url : "");
                                    pushItem({
                                        videoId: m ? m[1] : "",
                                        title: obj.name,
                                        section: "Netflix",
                                        url: window.location.href,
                                        synopsis: obj.description || "",
                                        maturityRating: obj.contentRating || "",
                                        releaseYear: (String(obj.dateCreated || "").match(/(19|20)\\d{2}/) || [""])[0],
                                        genres: Array.isArray(obj.genre) ? obj.genre : (obj.genre ? [obj.genre] : []),
                                        actors: Array.isArray(obj.actors) ? obj.actors.map((a) => a && a.name).filter(Boolean) : [],
                                        images: img ? [img] : [],
                                    });
                                } catch (_) {}
                            }
                        }

                        return results;
                    })();
                `, true);
            } catch (ex) {
                sendToRenderer("tools-log", `[Netflix-Crawl] Lỗi đọc DOM: ${ex.message}`);
            }

            for (const item of extractedItems) {
                if (isCancelled()) break;
                const key = item.videoId ? `nf_${item.videoId}` : `nf_title_${foldVietnameseText(item.title)}`;
                if (!key || seenKeys.has(key)) continue;
                seenKeys.add(key);

                if (item.videoId && alreadySavedCompleteIds.has(item.videoId)) {
                    skippedDuplicates++;
                    continue;
                }

                // Lấy đầy đủ nội dung tiếng Việt, thể loại, diễn viên, tác giả, ảnh HD & trailer từ trang công khai /vn/title/<id> (không gửi cookie để tránh redirect về SPA /browse)
                if (item.videoId) {
                    let enriched = await fetchNetflixPublicTitleMeta(item.videoId);
                    if (!enriched || !enriched.synopsis) {
                        const fallbackEnriched = await enrichNetflixTitle(item.videoId);
                        if (fallbackEnriched) {
                            enriched = { ...(fallbackEnriched || {}), ...(enriched || {}) };
                            if (!enriched.synopsis && fallbackEnriched.synopsis) enriched.synopsis = fallbackEnriched.synopsis;
                        }
                    }
                    if (enriched) {
                        if (enriched.title && (!item.title || item.title.startsWith("Netflix #"))) {
                            item.title = enriched.title;
                        }
                        if (enriched.synopsis && !item.synopsis) item.synopsis = enriched.synopsis;
                        if (enriched.releaseYear && !item.releaseYear) item.releaseYear = enriched.releaseYear;
                        if (enriched.maturityRating && !item.maturityRating) item.maturityRating = enriched.maturityRating;
                        if (enriched.duration && !item.duration) item.duration = enriched.duration;
                        if (enriched.mediaType && !item.mediaType) item.mediaType = enriched.mediaType;
                        if (Array.isArray(enriched.genres) && enriched.genres.length > 0) {
                            for (const g of enriched.genres) {
                                if (!item.genres.includes(g)) item.genres.push(g);
                            }
                        }
                        if (Array.isArray(enriched.actors) && enriched.actors.length > 0) {
                            item.actors = enriched.actors;
                        }
                        if (Array.isArray(enriched.creators) && enriched.creators.length > 0) {
                            item.creators = enriched.creators;
                        }
                        if (enriched.image && !item.images.includes(enriched.image)) {
                            item.images.unshift(enriched.image);
                        }
                        if (enriched.trailerThumb && !item.images.includes(enriched.trailerThumb)) {
                            item.images.push(enriched.trailerThumb);
                        }
                        if (enriched.trailerUrl) {
                            item.trailerUrl = enriched.trailerUrl;
                        }
                    }
                }

                const text = buildNetflixPostText(item);
                const hrefs = [...new Set([item.url, crawledSourceUrl].filter(Boolean))];
                const deterministicId = item.videoId ? `netflix_${item.videoId}` : undefined;
                const candidatePost = {
                    ...(deterministicId ? { _id: deterministicId, id: deterministicId } : {}),
                    facegroup,
                    sourceUrl: crawledSourceUrl,
                    source_url: crawledSourceUrl,
                    href: hrefs,
                    author: {
                        name: item.section ? `Netflix · ${item.section}` : "Netflix",
                        link: crawledSourceUrl,
                    },
                    text,
                    images: item.images.slice(0, 3),
                    hasVideo: Boolean(item.trailerUrl),
                    video: item.trailerUrl || null,
                    videoUrl: item.url || null,
                    videoLocal: null,
                    videoPoster: null,
                    used: 0,
                    uuid: Date.now() * 1000 + Math.floor(Math.random() * 999),
                    createdAt: new Date().toISOString(),
                };

                // Áp dụng bộ lọc bài viết (nếu người dùng có nhập)
                if (activeFilter.active && !matchesFacebookCrawlFilter(candidatePost, activeFilter)) {
                    skippedByFilter++;
                    continue;
                }

                // Tải ảnh poster/backdrop về máy cục bộ
                const downloadedImages = [];
                for (const imgUrl of candidatePost.images) {
                    if (isCancelled()) break;
                    try {
                        const localImg = await downloadNetflixImage(imgUrl, dataPath);
                        downloadedImages.push(localImg);
                    } catch (_) {
                        downloadedImages.push(imgUrl);
                    }
                }
                candidatePost.images = downloadedImages;
                if (downloadedImages.length > 0) {
                    candidatePost.videoPoster = downloadedImages[0];
                }

                // Tự động tải trailer MP4 chính thức (nếu có) để xem & dùng trực tiếp với AI Rewrite / Đăng bài
                let trailerLog = "";
                if (item.trailerUrl && !isCancelled()) {
                    sendToRenderer("tools-log", `[Netflix-Crawl] Đang tải trailer MP4 cho "${item.title}"...`);
                    const localTrailer = await downloadNetflixVideo(item.trailerUrl, dataPath, item.videoId);
                    if (localTrailer) {
                        candidatePost.videoLocal = localTrailer;
                        candidatePost.video = localTrailer;
                        candidatePost.hasVideo = true;
                        if (!candidatePost.href.includes(localTrailer)) {
                            candidatePost.href = [...candidatePost.href, localTrailer];
                        }
                        trailerLog = ", đã tải trailer MP4";
                    } else {
                        candidatePost.video = null;
                        candidatePost.hasVideo = false;
                    }
                }

                if (item.videoId) {
                    alreadySavedCompleteIds.add(item.videoId);
                }
                allPosts.push(candidatePost);
                sendToRenderer(
                    "tools-log",
                    `[Netflix-Crawl] Đã lấy (${allPosts.length}/${maxPosts}): ${item.title}${item.section ? ` [${item.section}]` : ""} (${candidatePost.images.length} ảnh${trailerLog})`
                );
                sendToRenderer("tools-response", {
                    action: "netflix-crawl-stream",
                    success: true,
                    posts: [candidatePost],
                });

                if (allPosts.length >= maxPosts) break;
            }

            const hasNewRaw = seenKeys.size > previousSeenCount;
            previousSeenCount = seenKeys.size;
            if (allPosts.length === previousPostCount) {
                scrollsWithoutMatch++;
                if (!(activeFilter.active || skippedDuplicates > 0) || !hasNewRaw) {
                    noNewLoops++;
                } else {
                    noNewLoops = 0;
                }
            } else {
                noNewLoops = 0;
                scrollsWithoutMatch = 0;
            }
            previousPostCount = allPosts.length;

            if (noNewLoops >= 6 || scrollsWithoutMatch >= (activeFilter.active || skippedDuplicates > 0 ? 18 : 6)) {
                sendToRenderer(
                    "tools-log",
                    `[Netflix-Crawl] Dừng quét tại ${allPosts.length} mục mới${skippedDuplicates > 0 ? ` (bỏ qua ${skippedDuplicates} phim đã có)` : ""}${activeFilter.active ? ` (lọc bỏ ${skippedByFilter} mục không khớp)` : ""}.`
                );
                break;
            }
        }

        sendToRenderer("tools-response", {
            action: "netflix-crawl",
            success: true,
            posts: allPosts.slice(0, maxPosts),
            skippedByFilter,
            skippedDuplicates,
            filterQuery: activeFilter.raw,
        });
    } catch (err) {
        sendToRenderer("tools-log", `[Netflix-Crawl] Lỗi: ${err.message}`);
        sendToRenderer("tools-response", {
            action: "netflix-crawl",
            success: false,
            error: err.message,
            posts: allPosts,
        });
    } finally {
        if (activeNetflixCrawlId === crawlId) {
            activeNetflixCrawlId = null;
        }
    }
}

ipcMain.handle("get-local-media-port", () => fallbackPort);

// ==== FALLBACK SERVER ====
function startFallbackServer() {
    const fallbackApp = express();
    fallbackApp.use((req, res, next) => {
        res.header("Access-Control-Allow-Origin", "*");
        next();
    });
    const fallbackPath = path.resolve(__dirname, "..", "fallback");
    // Không phơi bày mã nguồn Frontend qua HTTP cục bộ trên bản đóng gói (chỉ phục vụ /data)
    if (!app.isPackaged && fs.existsSync(fallbackPath)) {
        fallbackApp.use(express.static(fallbackPath));
    }
    const dataPath = path.join(os.homedir(), "Documents", "ai.type", "data");
    fallbackApp.use('/data', express.static(dataPath));
    const server = fallbackApp.listen(fallbackPort, () => {
        sendToRenderer(
            "tools-log",
            `[✓] Fallback server chạy tại http://localhost:${fallbackPort}`,
        );
    });

    // Tự động chuyển hướng URL media cục bộ lưu giữa cổng Production (5454) và Dev (15454) về đúng cổng đang chạy
    try {
        const otherPort = fallbackPort === 15454 ? 5454 : 15454;
        session.defaultSession.webRequest.onBeforeRequest(
            {
                urls: [
                    `http://localhost:${otherPort}/data/*`,
                    `http://127.0.0.1:${otherPort}/data/*`,
                ],
            },
            (details, callback) => {
                const redirected = details.url.replace(
                    new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${otherPort}/data/`, "i"),
                    `http://localhost:${fallbackPort}/data/`
                );
                callback({ redirectURL: redirected });
            }
        );
    } catch (e) {
        console.warn("[Fallback] Không thể đăng ký chuyển hướng cổng media:", e?.message || e);
    }

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`[Fallback] Cổng ${fallbackPort} đang bận, thử d�?n dẹp...`);
            killPort(fallbackPort);
            setTimeout(() => {
                server.close();
                server.listen(fallbackPort);
            }, 1000);
        }
    });
}

puppeteer.use(StealthPlugin());
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
    process.exit(0);
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        // Có ngư�?i dùng mở thêm app, focus vào cửa sổ hiện tại
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });
}

app.commandLine.appendSwitch("remote-debugging-port", String(REMOTE_DEBUG_PORT)); // BẮT BUỘC cho puppeteer.connect()
app.commandLine.appendSwitch("log-level", "3"); // Tắt các cảnh báo không cần thiết của Chromium DevTools (Autofill.enable, ...)

// Thêm util này gần đầu file:
const fileExists = (p) => {
    try {
        return fs.existsSync(p);
    } catch {
        return false;
    }
};

// ==== PATH CONFIG ====
const documentsDir = path.join(os.homedir(), "Documents");

let mainWindow;
let secondaryWindow = null;
let targetWindow = null;
let downloaderProcess = null;
let typeProcess = null;

// ====== GOOGLE SEARCH CONSOLE OAUTH CONFIG ======
const SCOPES_GSC = ["https://www.googleapis.com/auth/webmasters.readonly"];

// TODO: thay bằng thông tin real của OAuth Desktop App (Google Cloud Console)
const GSC_CLIENT_ID =
    "90514980593-9tqqkt4eobhee5aqrft3f6s5mpkakbp0.apps.googleusercontent.com";
const GSC_CLIENT_SECRET = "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";
const GSC_REDIRECT_URI = "http://localhost/google"; // redirect mặc định cho Desktop App

// Lưu token vào thư mục userData của Electron
const TOKEN_GSC_PATH = path.join(app.getPath("userData"), "gsc-token.json");

const gscOauth2Client = new google.auth.OAuth2(
    GSC_CLIENT_ID,
    GSC_CLIENT_SECRET,
    GSC_REDIRECT_URI,
);

function gscLoadTokenIfExists() {
    try {
        if (fs.existsSync(TOKEN_GSC_PATH)) {
            const raw = fs.readFileSync(TOKEN_GSC_PATH, "utf-8");
            const tokens = JSON.parse(raw);
            gscOauth2Client.setCredentials(tokens);
        }
    } catch (e) {
        sendToRenderer("tools-log", `[GSC] Lỗi load token: ${e.message}`);
    }
}

function gscSaveToken(tokens) {
    try {
        fs.writeFileSync(
            TOKEN_GSC_PATH,
            JSON.stringify(tokens, null, 2),
            "utf-8",
        );
        sendToRenderer("tools-log", `[GSC] �?ã lưu token vào ${TOKEN_GSC_PATH}`);
    } catch (e) {
        sendToRenderer("tools-log", `[GSC] Lỗi lưu token: ${e.message}`);
    }
}

function getAuthHtml(title, message, isSuccess) {
    const color = isSuccess ? '#10b981' : '#ef4444';
    const bgColor = isSuccess ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)';
    const icon = isSuccess
        ? '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>';
    return `<!DOCTYPE html>
    <html lang="vi">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${title}</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
        <style>
            body {
                margin: 0; padding: 0; font-family: 'Inter', sans-serif;
                background-color: #0f172a; color: #f8fafc;
                display: flex; align-items: center; justify-content: center;
                height: 100vh; overflow: hidden;
            }
            .glass-panel {
                background: rgba(30, 41, 59, 0.7); backdrop-filter: blur(12px);
                border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 24px;
                padding: 48px; max-width: 420px; width: 100%; text-align: center;
                box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
                transform: translateY(20px); opacity: 0;
                animation: slideUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards;
            }
            .icon-wrapper {
                width: 80px; height: 80px; margin: 0 auto 24px; border-radius: 50%;
                display: flex; align-items: center; justify-content: center;
                background-color: ${bgColor}; color: ${color};
                box-shadow: 0 0 20px ${isSuccess ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'};
                animation: scaleIn 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) 0.3s forwards;
                transform: scale(0);
            }
            h1 { margin: 0 0 12px; font-size: 24px; font-weight: 700; letter-spacing: -0.025em; }
            p { margin: 0 0 32px; font-size: 15px; color: #94a3b8; line-height: 1.6; }
            .btn {
                background: ${isSuccess ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'};
                color: white; border: none; padding: 14px 28px; border-radius: 12px;
                font-size: 15px; font-weight: 600; cursor: pointer; transition: all 0.2s ease;
                box-shadow: 0 4px 14px ${isSuccess ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}; width: 100%;
            }
            .btn:hover { transform: translateY(-2px); box-shadow: 0 6px 20px ${isSuccess ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'}; }
            @keyframes slideUp { to { transform: translateY(0); opacity: 1; } }
            @keyframes scaleIn { to { transform: scale(1); } }
        </style>
    </head>
    <body>
        <div class="glass-panel">
            <div class="icon-wrapper">${icon}</div>
            <h1>${title}</h1>
            <p>${message}</p>
            <button class="btn" onclick="window.close()">Đóng cửa sổ này</button>
        </div>
        ${isSuccess ? '<script>setTimeout(() => window.close(), 3000);</script>' : ''}
    </body>
    </html>`;
}

// Cờ trạng thái xác thực Google đã đồng bộ vào session của ứng dụng
let hasGoogleCookiesCached = false;

// Mở cửa sổ login Google, lấy "code" rồi đổi sang access_token + refresh_token
async function gscDoLogin() {
    return new Promise((resolve, reject) => {
        const { shell } = require('electron');
        let gscAuthWindow = null;

        const closeAuthWin = () => {
            try {
                if (gscAuthWindow && !gscAuthWindow.isDestroyed()) {
                    gscAuthWindow.close();
                }
            } catch (e) { }
            gscAuthWindow = null;
        };

        const server = http.createServer(async (req, res) => {
            try {
                const urlObj = new URL(req.url, `http://${req.headers.host}`);

                if (urlObj.pathname === '/google') {
                    const code = urlObj.searchParams.get("code");
                    const error = urlObj.searchParams.get("error");

                    if (error) {
                        sendToRenderer("tools-log", `[GSC] Lỗi OAuth: ${error}`);
                        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                        res.end(getAuthHtml('Lỗi xác thực', `Quá trình đăng nhập thất bại: ${error}. Vui lòng thử lại.`, false));
                        closeAuthWin();
                        server.close();
                        reject(new Error(error));
                        return;
                    }

                    if (!code) {
                        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                        res.end(getAuthHtml('Lỗi hệ thống', `Không tìm thấy mã xác thực từ Google trả về.`, false));
                        closeAuthWin();
                        server.close();
                        reject(new Error("No code in redirect URL"));
                        return;
                    }

                    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                    res.end(getAuthHtml('Thành công', 'Quá trình xác thực hoàn tất! Bạn có thể quay lại app ai.type, cửa sổ này sẽ tự đóng lại.', true));
                    setTimeout(closeAuthWin, 600);
                    server.close();

                    sendToRenderer("tools-log", "[GSC] Nhận code xác thực, đang đổi sang token...");
                    const { tokens } = await gscOauth2Client.getToken(code);
                    gscOauth2Client.setCredentials(tokens);
                    gscSaveToken(tokens);

                    sendToRenderer("tools-log", "[GSC] Đăng nhập thành công, đã lưu token.");
                    resolve();
                } else {
                    res.writeHead(404);
                    res.end();
                }
            } catch (err) {
                res.writeHead(500);
                res.end(`Loi: ${err.message}`);
                closeAuthWin();
                server.close();
                reject(err);
            }
        });

        // Lắng nghe ở port cố định 5455 để dễ cấu hình trên Google Cloud Console
        server.listen(5455, '127.0.0.1', async () => {
            const redirectUri = `http://localhost:5455/google`;

            // Cập nhật lại redirectUri để Google OAuth cho phép
            gscOauth2Client._clientId = GSC_CLIENT_ID;
            gscOauth2Client._clientSecret = GSC_CLIENT_SECRET;
            gscOauth2Client.redirectUri = redirectUri;

            const authUrl = gscOauth2Client.generateAuthUrl({
                access_type: "offline",
                scope: SCOPES_GSC,
                prompt: "consent",
            });

            // Kiểm tra xem session persist:gemini-webview đã có cookie Google chưa
            let hasSyncedGoogle = hasGoogleCookiesCached;
            try {
                const wvCookies = await session.fromPartition('persist:gemini-webview').cookies.get({ domain: 'google.com' });
                if (wvCookies.some(c => (c.name === 'SID' || c.name === '__Secure-1PSID' || c.name === '__Secure-3PSID') && c.value)) {
                    hasSyncedGoogle = true;
                    hasGoogleCookiesCached = true;
                }
            } catch (e) { }

            if (hasSyncedGoogle) {
                try {
                    sendToRenderer("tools-log", `[GSC] Tái sử dụng phiên Google đã đăng nhập trong ứng dụng...`);
                    gscAuthWindow = new BrowserWindow({
                        width: 560,
                        height: 740,
                        title: 'Xác thực Google Search Console',
                        parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
                        autoHideMenuBar: true,
                        webPreferences: {
                            partition: 'persist:gemini-webview',
                            contextIsolation: true,
                            nodeIntegration: false,
                            preload: resolvePreload()
                        }
                    });
                    gscAuthWindow.loadURL(authUrl);
                    return;
                } catch (winErr) {
                    sendToRenderer("tools-log", `[GSC] Không thể mở cửa sổ nội bộ, chuyển sang trình duyệt ngoài: ${winErr.message}`);
                }
            }

            sendToRenderer("tools-log", `[GSC] Mở trình duyệt mặc định: ${authUrl}`);
            shell.openExternal(authUrl);
        });

        server.on('error', (e) => {
            sendToRenderer("tools-log", `[GSC] Lỗi server listen: ${e.message}`);
            reject(e);
        });
    });
}

async function gscEnsureAuthenticated() {
    gscLoadTokenIfExists();
    const creds = gscOauth2Client.credentials;

    if (!creds.access_token && !creds.refresh_token) {
        // Chưa từng login
        await gscDoLogin();
    } else if (creds.refresh_token && !creds.access_token) {
        // Có refresh token nhưng hết access token
        await gscOauth2Client.getAccessToken();
    }
}

// ====== YOUTUBE DATA API V3 OAUTH & VIDEO EDITOR ======
const SCOPES_YT = [
    "https://www.googleapis.com/auth/youtube.force-ssl",
    "https://www.googleapis.com/auth/youtube.readonly",
];
const TOKEN_YT_PATH = path.join(app.getPath("userData"), "youtube-oauth-token.json");
const CONFIG_YT_OAUTH_PATH = path.join(app.getPath("userData"), "youtube-oauth-config.json");
let ytActiveAuthServer = null;

function ytGetOAuthConfig(overridePayload) {
    let savedClientId = "";
    let savedClientSecret = "";
    try {
        if (fs.existsSync(CONFIG_YT_OAUTH_PATH)) {
            const raw = JSON.parse(fs.readFileSync(CONFIG_YT_OAUTH_PATH, "utf-8"));
            savedClientId = String(raw?.clientId || "").trim();
            savedClientSecret = String(raw?.clientSecret || "").trim();
        }
    } catch (_) {}

    const overrideId = String(overridePayload?.clientId || "").trim();
    const overrideSecret = String(overridePayload?.clientSecret || "").trim();

    if (overrideId && overrideSecret) {
        if (overrideId !== savedClientId || overrideSecret !== savedClientSecret) {
            try {
                fs.writeFileSync(
                    CONFIG_YT_OAUTH_PATH,
                    JSON.stringify({ clientId: overrideId, clientSecret: overrideSecret }, null, 2),
                    "utf-8",
                );
                // Nếu đổi sang Google OAuth Client ID khác thì reset token cũ để tránh lệch project
                if (savedClientId && overrideId !== savedClientId && fs.existsSync(TOKEN_YT_PATH)) {
                    fs.unlinkSync(TOKEN_YT_PATH);
                }
            } catch (_) {}
        }
        return {
            clientId: overrideId,
            clientSecret: overrideSecret,
            configured: true,
        };
    }

    const configured = !!(savedClientId && savedClientSecret);
    return {
        clientId: savedClientId,
        clientSecret: savedClientSecret,
        configured,
    };
}

function ytLoadSavedTokens() {
    try {
        if (fs.existsSync(TOKEN_YT_PATH)) {
            return JSON.parse(fs.readFileSync(TOKEN_YT_PATH, "utf-8"));
        }
    } catch (e) {
        sendToRenderer("tools-log", `[YouTube-OAuth] Lỗi đọc token: ${e.message}`);
    }
    return null;
}

function ytSaveTokens(tokens) {
    try {
        const existing = ytLoadSavedTokens() || {};
        const merged = { ...existing, ...tokens };
        if (!merged.refresh_token && existing.refresh_token) {
            merged.refresh_token = existing.refresh_token;
        }
        fs.writeFileSync(TOKEN_YT_PATH, JSON.stringify(merged, null, 2), "utf-8");
    } catch (e) {
        sendToRenderer("tools-log", `[YouTube-OAuth] Lỗi lưu token: ${e.message}`);
    }
}

function ytCreateOAuth2Client(redirectUri = "http://localhost:5455/google", overridePayload = null) {
    const cfg = ytGetOAuthConfig(overridePayload);
    if (!cfg.configured) {
        throw new Error("Chưa cấu hình Google OAuth Client ID và Client Secret trong Cài đặt > Tài khoản.");
    }
    const client = new google.auth.OAuth2(cfg.clientId, cfg.clientSecret, redirectUri);
    const saved = ytLoadSavedTokens();
    if (saved) {
        client.setCredentials(saved);
    }
    client.on("tokens", (newTokens) => {
        if (newTokens && (newTokens.access_token || newTokens.refresh_token)) {
            ytSaveTokens(newTokens);
        }
    });
    return client;
}

async function ytDoOAuthLogin(overridePayload = null) {
    const cfg = ytGetOAuthConfig(overridePayload);
    if (!cfg.configured) {
        throw new Error("Chưa cấu hình Google OAuth Client ID và Client Secret trong Cài đặt > Tài khoản.");
    }

    if (ytActiveAuthServer) {
        try { ytActiveAuthServer.close(); } catch (_) {}
        ytActiveAuthServer = null;
    }

    return new Promise((resolve, reject) => {
        const redirectUri = "http://localhost:5455/google";
        const oauthClient = ytCreateOAuth2Client(redirectUri, overridePayload);
        let settled = false;
        let timeoutHandle = null;

        const finish = (err, tokens) => {
            if (settled) return;
            settled = true;
            if (timeoutHandle) clearTimeout(timeoutHandle);
            try { server.close(); } catch (_) {}
            if (ytActiveAuthServer === server) ytActiveAuthServer = null;
            if (err) reject(err);
            else resolve({ oauthClient, tokens });
        };

        const server = http.createServer(async (req, res) => {
            try {
                const urlObj = new URL(req.url, `http://${req.headers.host}`);
                if (urlObj.pathname === "/google") {
                    const code = urlObj.searchParams.get("code");
                    const error = urlObj.searchParams.get("error");

                    if (error) {
                        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                        res.end(getAuthHtml("Xác thực YouTube thất bại", `Google trả về lỗi: ${error}. Vui lòng thử lại.`, false));
                        finish(new Error(error));
                        return;
                    }
                    if (!code) {
                        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                        res.end(getAuthHtml("Thiếu mã xác thực", "Không nhận được mã code từ Google OAuth.", false));
                        finish(new Error("No code in YouTube OAuth callback"));
                        return;
                    }

                    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                    res.end(getAuthHtml("Đã kết nối YouTube", "Xác thực tài khoản YouTube thành công! Bạn có thể đóng tab này và quay lại ứng dụng AI.Type.", true));

                    const { tokens } = await oauthClient.getToken(code);
                    oauthClient.setCredentials(tokens);
                    ytSaveTokens(tokens);
                    finish(null, tokens);
                } else {
                    res.writeHead(404);
                    res.end();
                }
            } catch (err) {
                try {
                    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                    res.end(`Lỗi trao đổi token: ${err.message}`);
                } catch (_) {}
                finish(err);
            }
        });

        ytActiveAuthServer = server;

        server.on("error", (err) => {
            if (err.code === "EADDRINUSE") {
                finish(new Error("Cổng xác thực localhost:5455 đang bận (có thể cửa sổ đăng nhập Google khác đang mở). Vui lòng hoàn tất hoặc thử lại sau vài giây."));
            } else {
                finish(err);
            }
        });

        server.listen(5455, "127.0.0.1", () => {
            const authUrl = oauthClient.generateAuthUrl({
                access_type: "offline",
                scope: SCOPES_YT,
                prompt: "consent select_account",
                include_granted_scopes: true,
            });
            sendToRenderer("tools-log", `[YouTube-OAuth] Mở trình duyệt đăng nhập YouTube...`);
            shell.openExternal(authUrl);

            timeoutHandle = setTimeout(() => {
                finish(new Error("Quá thời gian chờ đăng nhập Google YouTube (3 phút). Vui lòng thử lại."));
            }, 180000);
        });
    });
}

async function ytFetchAuthenticatedChannel(oauthClient) {
    const youtube = google.youtube({ version: "v3", auth: oauthClient });
    const resp = await youtube.channels.list({
        part: ["snippet"],
        mine: true,
    });
    const ch = resp?.data?.items?.[0];
    if (!ch) {
        return { channelId: "", channelTitle: "Tài khoản Google (chưa có kênh YouTube)", channelAvatar: "" };
    }
    return {
        channelId: ch.id || "",
        channelTitle: ch.snippet?.title || "",
        channelAvatar: ch.snippet?.thumbnails?.default?.url || ch.snippet?.thumbnails?.medium?.url || "",
    };
}

function ytFormatApiError(err) {
    const status = err?.code || err?.response?.status;
    const apiErr = err?.response?.data?.error;
    const reason = apiErr?.errors?.[0]?.reason || "";
    const rawMsg = apiErr?.message || err?.message || "Lỗi không xác định từ YouTube API.";

    console.error("[YouTube-API Error]", { status, reason, rawMsg, details: apiErr?.errors });

    if (status === 401 || /invalid_grant|unauthorized|invalid credentials/i.test(rawMsg)) {
        return {
            needAuth: true,
            message: `Phiên đăng nhập YouTube đã hết hạn hoặc bị thu hồi. Vui lòng bấm Kết nối lại tài khoản YouTube. (${rawMsg})`,
        };
    }
    if (reason === "insufficientPermissions" || /insufficient.*scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(rawMsg)) {
        return {
            needAuth: true,
            message: `Tài khoản chưa được cấp đủ quyền chỉnh sửa YouTube. Hãy bấm Đăng xuất, kết nối lại và tích chọn ô cấp quyền quản lý YouTube trên màn hình Google. (${rawMsg})`,
        };
    }
    if (reason === "videoForbidden" || reason === "forbidden" || (status === 403 && /videoForbidden|not authorized/i.test(rawMsg))) {
        return {
            needAuth: false,
            message: `Tài khoản YouTube đang kết nối không có quyền chỉnh sửa video này. Hãy bấm Đổi tài khoản và chọn đúng kênh sở hữu video. (${rawMsg})`,
        };
    }
    if (
        reason === "accessNotConfigured" ||
        (status === 403 && /has not been used in project|SERVICE_DISABLED|accessNotConfigured|API.*disabled/i.test(rawMsg))
    ) {
        const projMatch = rawMsg.match(/project\s+(\d+)/i);
        const projNote = projMatch ? ` (Project ID: ${projMatch[1]})` : "";
        return {
            needAuth: false,
            message: `Google báo YouTube Data API v3 chưa bật trên Project${projNote}. Nếu bạn vừa bật xong, hãy chờ 2-3 phút để Google đồng bộ hoặc kiểm tra lại đúng Project ID trong Google Cloud Console. Chi tiết từ Google: ${rawMsg}`,
        };
    }
    if (reason === "quotaExceeded" || /quota/i.test(rawMsg)) {
        return {
            needAuth: false,
            message: `Hạn mức YouTube Data API v3 hôm nay đã đạt giới hạn (quotaExceeded). Vui lòng thử lại sau. (${rawMsg})`,
        };
    }
    return { needAuth: false, message: `${rawMsg}${reason ? ` [${reason}]` : ""}` };
}

function ytDecodeHtmlEntities(str) {
    return String(str || "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&nbsp;/g, " ");
}

function ytParseSubtitleText(rawText, ext) {
    if (!rawText) return "";
    const lines = [];
    if (ext === "json3" || rawText.trim().startsWith("{")) {
        try {
            const parsed = JSON.parse(rawText);
            for (const ev of (parsed.events || [])) {
                if (!Array.isArray(ev.segs)) continue;
                const line = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
                if (line && line !== "\n") lines.push(line);
            }
        } catch (_) {}
    } else {
        const rawLines = rawText.split(/\r?\n/);
        for (const l of rawLines) {
            const trimmed = l.trim();
            if (!trimmed) continue;
            if (/^(WEBVTT|Kind:|Language:|NOTE\b|STYLE\b)/i.test(trimmed)) continue;
            if (/^\d+$/.test(trimmed)) continue;
            if (/-->/.test(trimmed)) continue;
            const cleaned = ytDecodeHtmlEntities(trimmed.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
            if (cleaned) lines.push(cleaned);
        }
    }

    const deduped = [];
    for (const line of lines) {
        const prev = deduped[deduped.length - 1];
        if (prev === line) continue;
        if (prev && line.startsWith(prev) && line.length > prev.length) {
            deduped[deduped.length - 1] = line;
            continue;
        }
        deduped.push(line);
    }

    const full = deduped.join("\n");
    if (full.length <= 12000) return full;
    return `${full.slice(0, 6000)}\n...\n${full.slice(-5500)}`;
}

function ytReadImageDimensions(buf) {
    if (!buf || buf.length < 24) return { width: 0, height: 0 };
    // PNG: 89 50 4E 47
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
        return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // JPEG: FF D8
    if (buf[0] === 0xFF && buf[1] === 0xD8) {
        for (let i = 2; i < buf.length - 9; ) {
            if (buf[i] !== 0xFF) break;
            const marker = buf[i + 1];
            if (marker === 0xD9 || marker === 0xDA) break;
            const segLen = buf.readUInt16BE(i + 2);
            if (segLen < 2) break;
            if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
                return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
            }
            i += 2 + segLen;
        }
    }
    return { width: 0, height: 0 };
}

async function ytFetchValidThumbnailImage(url, timeoutMs = 6000) {
    if (!url || !/^https?:\/\//i.test(url)) return null;
    try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!resp.ok) return null;
        const ct = String(resp.headers.get("content-type") || "").toLowerCase();
        if (ct && !ct.startsWith("image/")) return null;
        const arrBuf = await resp.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        // YouTube trả về ảnh placeholder 120x90 (~1KB) khi không có maxresdefault/sddefault
        if (buf.length < 3500) return null;
        const { width, height } = ytReadImageDimensions(buf);
        if (width > 0 && width < 320) return null;
        return {
            url,
            width,
            height,
            bytes: buf.length,
            mimeType: ct.includes("png") ? "image/png" : ct.includes("webp") ? "image/webp" : "image/jpeg",
            base64: buf.toString("base64"),
        };
    } catch (_) {
        return null;
    }
}

async function ytResolveBestThumbnail(videoId, info, apiSnippet) {
    const candidates = [];
    const pushUnique = (u) => {
        const clean = String(u || "").trim();
        if (clean && /^https?:\/\//i.test(clean) && !candidates.includes(clean)) {
            candidates.push(clean);
        }
    };

    // Thứ tự ưu tiên độ phân giải cao nhất của YouTube: maxresdefault (1280x720) -> hq720 (1280x720) -> sddefault (640x480)
    if (videoId) {
        pushUnique(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`);
        pushUnique(`https://i.ytimg.com/vi/${videoId}/hq720.jpg`);
        pushUnique(`https://i.ytimg.com/vi/${videoId}/sddefault.jpg`);
    }
    if (apiSnippet?.thumbnails) {
        pushUnique(apiSnippet.thumbnails.maxres?.url);
        pushUnique(apiSnippet.thumbnails.standard?.url);
    }
    if (info && Array.isArray(info.thumbnails)) {
        const sortedInfoThumbs = [...info.thumbnails]
            .filter((t) => t && t.url && /^https?:\/\//i.test(t.url))
            .sort((a, b) => {
                const areaA = Number(a.width || 0) * Number(a.height || 0);
                const areaB = Number(b.width || 0) * Number(b.height || 0);
                if (areaB !== areaA) return areaB - areaA;
                const jpgA = /\.jpe?g(\?|$)/i.test(a.url) ? 1 : 0;
                const jpgB = /\.jpe?g(\?|$)/i.test(b.url) ? 1 : 0;
                return jpgB - jpgA;
            });
        for (const t of sortedInfoThumbs.slice(0, 4)) {
            pushUnique(t.url);
        }
    }
    if (apiSnippet?.thumbnails) {
        pushUnique(apiSnippet.thumbnails.high?.url);
    }
    if (videoId) {
        pushUnique(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
    }

    for (const url of candidates) {
        const img = await ytFetchValidThumbnailImage(url, 6000);
        if (img) {
            return {
                url: img.url,
                width: img.width,
                height: img.height,
            };
        }
    }

    return {
        url: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "",
        width: 0,
        height: 0,
    };
}

function ytPickBestVideoStreamUrls(info) {
    if (!info || !Array.isArray(info.formats)) return [];
    const videoFormats = info.formats.filter(
        (f) =>
            f &&
            f.url &&
            f.vcodec &&
            f.vcodec !== "none" &&
            /^https?:\/\//i.test(f.url) &&
            !String(f.protocol || "").includes("m3u8")
    );
    if (videoFormats.length === 0) return [];

    const codecRank = (vcodec) => {
        const v = String(vcodec || "").toLowerCase();
        if (v.startsWith("avc1") || v.includes("h264")) return 3;
        if (v.startsWith("vp9") || v.startsWith("vp09")) return 2;
        if (v.startsWith("av01")) return 1;
        return 0;
    };
    const getDims = (f) => {
        const w = Number(f.width || 0);
        const h = Number(f.height || 0);
        const pixels = w > 0 && h > 0 ? w * h : h * h;
        const shortEdge = w > 0 && h > 0 ? Math.min(w, h) : h;
        return { pixels, shortEdge };
    };
    const sortBest = (a, b) => {
        const da = getDims(a);
        const db = getDims(b);
        if (db.pixels !== da.pixels) return db.pixels - da.pixels;
        const ca = codecRank(a.vcodec);
        const cb = codecRank(b.vcodec);
        if (cb !== ca) return cb - ca;
        return Number(b.tbr || b.vbr || 0) - Number(a.tbr || a.vbr || 0);
    };

    // Ưu tiên chất lượng Full HD cao nhất của YouTube (1080p native không nén/không giảm nét, H.264 giải mã nhanh nhất),
    // nếu video có độ phân giải tối đa thấp hơn (720p/480p) hoặc chỉ có >1080p thì vẫn chọn nguồn nét nhất hiện có.
    const upTo1080 = videoFormats.filter((f) => {
        const { shortEdge } = getDims(f);
        return shortEdge > 0 && shortEdge <= 1080;
    }).sort(sortBest);
    const allSorted = [...videoFormats].sort(sortBest);

    const ordered = [];
    const seen = new Set();
    const pushFmt = (f) => {
        if (f && f.url && !seen.has(f.url)) {
            seen.add(f.url);
            ordered.push(f);
        }
    };

    // Nếu có stream 1080p (1920x1080 hoặc 1080x1920), ưu tiên hàng đầu vì sắc nét Full HD 1:1 và seek nhanh ổn định
    const has1080 = upTo1080.some((f) => getDims(f).shortEdge >= 1000);
    if (has1080) {
        upTo1080.slice(0, 3).forEach(pushFmt);
        allSorted.slice(0, 2).forEach(pushFmt);
    } else {
        allSorted.slice(0, 3).forEach(pushFmt);
        upTo1080.slice(0, 2).forEach(pushFmt);
    }

    return ordered.slice(0, 3).map((f) => f.url);
}

async function ytExtractFrameFromStream(ffmpegPath, streamUrl, sec) {
    return new Promise((resolve) => {
        const args = [
            "-hide_banner",
            "-loglevel", "error",
            "-ss", String(Math.max(0, sec).toFixed(2)),
            "-i", streamUrl,
            "-frames:v", "1",
            // Giữ nguyên độ phân giải gốc HD/Full HD (1920x1080 hoặc 1080x1920), không upscale, chỉ giới hạn tối đa 1920px nếu nguồn 4K
            "-vf", "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease",
            "-q:v", "2",
            "-f", "image2pipe",
            "-vcodec", "mjpeg",
            "pipe:1",
        ];
        const child = spawn(ffmpegPath, args);
        const chunks = [];
        let killed = false;
        const timer = setTimeout(() => {
            killed = true;
            try { child.kill("SIGKILL"); } catch (_) {}
            resolve(null);
        }, 20000);

        child.stdout.on("data", (d) => chunks.push(d));
        child.on("error", () => {
            clearTimeout(timer);
            resolve(null);
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            if (killed || code !== 0 || chunks.length === 0) {
                return resolve(null);
            }
            const buf = Buffer.concat(chunks);
            if (buf.length < 1500) return resolve(null);
            resolve(buf.toString("base64"));
        });
    });
}

async function ytFetchFallbackThumbnails(videoId) {
    const slots = [
        {
            label: "Ảnh bìa",
            urls: [
                `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
                `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
                `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
                `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            ],
        },
        {
            label: "Khung đầu",
            urls: [
                `https://i.ytimg.com/vi/${videoId}/maxres1.jpg`,
                `https://i.ytimg.com/vi/${videoId}/sd1.jpg`,
                `https://i.ytimg.com/vi/${videoId}/hq1.jpg`,
            ],
        },
        {
            label: "Khung giữa",
            urls: [
                `https://i.ytimg.com/vi/${videoId}/maxres2.jpg`,
                `https://i.ytimg.com/vi/${videoId}/sd2.jpg`,
                `https://i.ytimg.com/vi/${videoId}/hq2.jpg`,
            ],
        },
        {
            label: "Khung cuối",
            urls: [
                `https://i.ytimg.com/vi/${videoId}/maxres3.jpg`,
                `https://i.ytimg.com/vi/${videoId}/sd3.jpg`,
                `https://i.ytimg.com/vi/${videoId}/hq3.jpg`,
            ],
        },
    ];
    const results = await Promise.all(
        slots.map(async (slot) => {
            for (const url of slot.urls) {
                const img = await ytFetchValidThumbnailImage(url, 6000);
                if (img) {
                    return {
                        label: slot.label,
                        mimeType: img.mimeType || "image/jpeg",
                        base64: img.base64,
                    };
                }
            }
            return null;
        })
    );
    return results.filter(Boolean);
}

ipcMain.handle("youtube-oauth-status", async (_event, payload) => {
    const cfg = ytGetOAuthConfig(payload);
    if (!cfg.configured) {
        return {
            success: true,
            authenticated: false,
            configured: false,
        };
    }
    const saved = ytLoadSavedTokens();
    if (!saved || (!saved.access_token && !saved.refresh_token)) {
        return {
            success: true,
            authenticated: false,
            configured: true,
        };
    }
    try {
        const oauthClient = ytCreateOAuth2Client("http://localhost:5455/google", payload);
        const chInfo = await ytFetchAuthenticatedChannel(oauthClient);
        return {
            success: true,
            authenticated: true,
            configured: true,
            ...chInfo,
        };
    } catch (err) {
        const formatted = ytFormatApiError(err);
        if (formatted.needAuth) {
            try { if (fs.existsSync(TOKEN_YT_PATH)) fs.unlinkSync(TOKEN_YT_PATH); } catch (_) {}
            return {
                success: true,
                authenticated: false,
                configured: true,
                expired: true,
                error: formatted.message,
            };
        }
        return {
            success: true,
            authenticated: true,
            configured: true,
            warning: formatted.message,
            channelId: "",
            channelTitle: "Đã kết nối tài khoản Google",
            channelAvatar: "",
        };
    }
});

ipcMain.handle("youtube-oauth-login", async (_event, payload) => {
    try {
        const { oauthClient } = await ytDoOAuthLogin(payload);
        let chInfo = { channelId: "", channelTitle: "Đã kết nối YouTube", channelAvatar: "" };
        let warning = "";
        try {
            chInfo = await ytFetchAuthenticatedChannel(oauthClient);
        } catch (chErr) {
            warning = ytFormatApiError(chErr).message;
        }
        return {
            success: true,
            authenticated: true,
            configured: true,
            ...chInfo,
            warning,
        };
    } catch (err) {
        const cfg = ytGetOAuthConfig(payload);
        return {
            success: false,
            authenticated: false,
            configured: cfg.configured,
            error: err?.message || "Đăng nhập YouTube thất bại.",
        };
    }
});

ipcMain.handle("youtube-oauth-logout", async () => {
    try {
        if (fs.existsSync(TOKEN_YT_PATH)) {
            fs.unlinkSync(TOKEN_YT_PATH);
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err?.message || "Không thể đăng xuất YouTube." };
    }
});

ipcMain.handle("youtube-oauth-save-config", async (_event, payload) => {
    try {
        const prevCfg = ytGetOAuthConfig();
        const clientId = String(payload?.clientId || "").trim();
        const clientSecret = String(payload?.clientSecret || "").trim();
        if (!clientId && !clientSecret) {
            if (fs.existsSync(CONFIG_YT_OAUTH_PATH)) fs.unlinkSync(CONFIG_YT_OAUTH_PATH);
            if (fs.existsSync(TOKEN_YT_PATH)) {
                try { fs.unlinkSync(TOKEN_YT_PATH); } catch (_) {}
            }
            return { success: true, configured: false };
        }
        if (!clientId || !clientSecret) {
            return { success: false, error: "Cần nhập đầy đủ cả Google OAuth Client ID và Client Secret." };
        }
        fs.writeFileSync(CONFIG_YT_OAUTH_PATH, JSON.stringify({ clientId, clientSecret }, null, 2), "utf-8");
        // Chỉ xóa token cũ khi Client ID thực sự thay đổi
        if (prevCfg.clientId && prevCfg.clientId !== clientId && fs.existsSync(TOKEN_YT_PATH)) {
            try { fs.unlinkSync(TOKEN_YT_PATH); } catch (_) {}
        }
        return { success: true, configured: true };
    } catch (err) {
        return { success: false, error: err?.message || "Không thể lưu cấu hình OAuth." };
    }
});

function ytComputeTargetFrameCount(durationSec, requestedCount, autoFrameCount) {
    const dur = Math.max(0, Number(durationSec || 0));
    if (!autoFrameCount && Number(requestedCount) > 0) {
        return Math.max(2, Math.min(48, Math.round(Number(requestedCount))));
    }
    if (dur <= 0) return 8;
    if (dur <= 15) return Math.max(6, Math.min(8, Math.round(dur / 1.8)));
    if (dur <= 45) return Math.max(8, Math.min(12, Math.round(dur / 3.5)));
    if (dur <= 120) return Math.max(12, Math.min(18, Math.round(dur / 7)));
    if (dur <= 300) return Math.max(18, Math.min(26, Math.round(dur / 10)));
    if (dur <= 900) return Math.max(26, Math.min(36, Math.round(dur / 22)));
    if (dur <= 1800) return Math.max(36, Math.min(44, Math.round(dur / 40)));
    return 48;
}

ipcMain.handle("youtube-update-video-context-frames", async (_event, payload) => {
    try {
        const videoId = String(payload?.videoId || "").trim();
        if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
            return { success: false, error: "Video ID YouTube không hợp lệ." };
        }
        let docsPath = "";
        try { docsPath = app.getPath("documents"); } catch (_) {}
        if (!docsPath) docsPath = path.join(os.homedir(), "Documents");
        const ytCacheDir = path.join(docsPath, "ai.type", "data", "youtube_context_cache");
        const ytCachePath = path.join(ytCacheDir, `${videoId}.json`);
        if (!fs.existsSync(ytCachePath)) {
            return { success: true, updated: false };
        }
        const parsed = JSON.parse(fs.readFileSync(ytCachePath, "utf-8"));
        if (!parsed || parsed.videoId !== videoId) {
            return { success: false, error: "Dữ liệu cache không khớp Video ID." };
        }
        const nextFrames = Array.isArray(payload?.frames) ? payload.frames : [];
        parsed.frames = nextFrames;
        parsed.framesEditedByUser = true;
        parsed.updatedAt = new Date().toISOString();
        const tmpCachePath = `${ytCachePath}.tmp`;
        fs.writeFileSync(tmpCachePath, JSON.stringify(parsed), "utf-8");
        fs.renameSync(tmpCachePath, ytCachePath);
        return { success: true, updated: true, frameCount: nextFrames.length };
    } catch (err) {
        return { success: false, error: err?.message || "Không thể cập nhật cache khung hình." };
    }
});

ipcMain.handle("youtube-extract-video-context", async (_event, payload) => {
    let tempCookiePath = null;
    try {
        const videoId = String(payload?.videoId || "").trim();
        if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
            return { success: false, error: "Video ID YouTube không hợp lệ." };
        }
        const includeFrames = payload?.includeFrames !== false;
        const includeAudio = payload?.includeAudio === true;
        const forceRefresh = payload?.forceRefresh === true;
        const autoFrameCount = payload?.autoFrameCount === true || payload?.frameCount === "auto";
        const explicitFrameCount = autoFrameCount ? 0 : Math.max(2, Math.min(48, Number(payload?.frameCount) || 4));
        const customCookies = payload?.customCookies || "";
        const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
        const ytdlpPath = binaries.ytdlp || "yt-dlp";

        // Đọc cache cục bộ (Documents/ai.type/data/youtube_context_cache/<videoId>.json) để không trích xuất lại video đã phân tích
        let docsPath = "";
        try { docsPath = app.getPath("documents"); } catch (_) {}
        if (!docsPath) docsPath = path.join(os.homedir(), "Documents");
        const ytCacheDir = path.join(docsPath, "ai.type", "data", "youtube_context_cache");
        const ytCachePath = path.join(ytCacheDir, `${videoId}.json`);

        let prevCache = null;
        if (fs.existsSync(ytCachePath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(ytCachePath, "utf-8"));
                if (parsed && parsed.success && parsed.videoId === videoId) {
                    prevCache = parsed;
                }
            } catch (_) {}
        }

        const YT_CONTEXT_CACHE_VERSION = 3;

        if (!forceRefresh && prevCache) {
            const hasUpgradedQuality = Number(prevCache.cacheVersion || 0) >= YT_CONTEXT_CACHE_VERSION;
            const cachedFrames = Array.isArray(prevCache.frames) ? prevCache.frames : [];
            const cachedDuration = Number(prevCache.duration || 0);
            const expectedCount = ytComputeTargetFrameCount(cachedDuration, explicitFrameCount, autoFrameCount);
            const cachedFramesRequested = Number(prevCache.framesRequested || cachedFrames.length || 0);
            const userCuratedFrames = prevCache.framesEditedByUser === true;
            const hasEnoughFrames =
                !includeFrames ||
                userCuratedFrames ||
                cachedFrames.length >= expectedCount ||
                cachedFramesRequested >= expectedCount;
            const hasAudioSatisfied = !includeAudio || Boolean(prevCache.audioBase64) || prevCache.audioAttempted === true;

            if (hasUpgradedQuality && hasEnoughFrames && hasAudioSatisfied) {
                return {
                    ...prevCache,
                    frames: includeFrames
                        ? (autoFrameCount || userCuratedFrames ? cachedFrames : cachedFrames.slice(0, explicitFrameCount))
                        : [],
                    audioBase64: includeAudio ? (prevCache.audioBase64 || "") : "",
                    audioMimeType: includeAudio ? (prevCache.audioMimeType || "") : "",
                    fromCache: true,
                };
            }
        }

        tempCookiePath = await buildYtDlpCookieFile(videoUrl, customCookies, app.getPath("temp"));

        const runDumpJson = (useCookie) => new Promise((resolve, reject) => {
            const args = [
                "--dump-single-json",
                "--skip-download",
                "--no-warnings",
                "--no-playlist",
                "--js-runtimes", "node",
            ];
            if (useCookie && tempCookiePath && fs.existsSync(tempCookiePath)) {
                args.push("--cookies", tempCookiePath);
            }
            args.push(videoUrl);

            execFile(ytdlpPath, args, { maxBuffer: 25 * 1024 * 1024, timeout: 45000 }, (err, stdout, stderr) => {
                if (err) {
                    return reject(new Error(stderr || err.message));
                }
                try {
                    const parsed = JSON.parse(stdout);
                    resolve(parsed);
                } catch (parseErr) {
                    reject(new Error(`Không đọc được metadata yt-dlp: ${parseErr.message}`));
                }
            });
        });

        let info = null;
        try {
            info = await runDumpJson(true);
        } catch (firstErr) {
            if (tempCookiePath) {
                try {
                    info = await runDumpJson(false);
                } catch (_) {
                    console.warn("[youtube-extract-video-context] yt-dlp lỗi:", firstErr.message);
                }
            } else {
                console.warn("[youtube-extract-video-context] yt-dlp lỗi:", firstErr.message);
            }
        }

        // Trích xuất phụ đề / transcript từ yt-dlp JSON
        let transcript = "";
        let transcriptLang = "";
        let transcriptSource = "";
        if (info) {
            const langPriority = ["vi", "vi-VN", "vi-orig", "en", "en-US", "en-GB", "en-orig"];
            const extPriority = ["json3", "vtt", "srv1"];
            const pickTrack = (mapObj, sourceLabel) => {
                if (!mapObj || typeof mapObj !== "object") return null;
                const keys = Object.keys(mapObj);
                if (keys.length === 0) return null;
                let chosenLang = langPriority.find((l) => Array.isArray(mapObj[l]) && mapObj[l].length > 0);
                if (!chosenLang) {
                    chosenLang = keys.find((k) => k.startsWith("vi") && Array.isArray(mapObj[k]) && mapObj[k].length > 0)
                        || keys.find((k) => k.startsWith("en") && Array.isArray(mapObj[k]) && mapObj[k].length > 0)
                        || keys.find((k) => Array.isArray(mapObj[k]) && mapObj[k].length > 0);
                }
                if (!chosenLang) return null;
                const list = mapObj[chosenLang];
                let chosenFormat = null;
                for (const ext of extPriority) {
                    chosenFormat = list.find((f) => f && f.ext === ext && f.url);
                    if (chosenFormat) break;
                }
                if (!chosenFormat) chosenFormat = list.find((f) => f && f.url);
                return chosenFormat ? { lang: chosenLang, ext: chosenFormat.ext || "vtt", url: chosenFormat.url, source: sourceLabel } : null;
            };

            const track = pickTrack(info.subtitles, "Phụ đề gốc") || pickTrack(info.automatic_captions, "Phụ đề tự động");
            if (track && track.url) {
                try {
                    const subResp = await fetch(track.url, { signal: AbortSignal.timeout(8000) });
                    if (subResp.ok) {
                        const rawSub = await subResp.text();
                        transcript = ytParseSubtitleText(rawSub, track.ext);
                        transcriptLang = track.lang;
                        transcriptSource = track.source;
                    }
                } catch (_) {}
            }
        }

        // Trích xuất khung hình đại diện chất lượng cao nhất xuyên suốt video (tự động co giãn số lượng theo độ dài video, chạy pool 6 luồng chống nghẽn YouTube)
        const durationSec = Number(info?.duration || prevCache?.duration || 0);
        const requestedFrameCount = ytComputeTargetFrameCount(durationSec, explicitFrameCount, autoFrameCount);
        let frames = [];
        let frameSource = "";
        if (includeFrames) {
            const ffmpegPath = binaries.ffmpeg || "ffmpeg";
            const candidateStreamUrls = ytPickBestVideoStreamUrls(info);

            if (candidateStreamUrls.length > 0 && durationSec > 0) {
                let ratios = [];
                if (requestedFrameCount <= 4) {
                    ratios = durationSec <= 8 ? [0.1, 0.35, 0.65, 0.9] : [0.12, 0.37, 0.62, 0.85];
                } else {
                    const startRatio = durationSec > 60 ? 0.03 : 0.06;
                    const spanRatio = 1 - startRatio * 2;
                    for (let i = 0; i < requestedFrameCount; i++) {
                        ratios.push(startRatio + (spanRatio * i) / (requestedFrameCount - 1));
                    }
                }
                for (const streamUrl of candidateStreamUrls) {
                    const extracted = new Array(ratios.length).fill(null);
                    const concurrency = Math.min(6, ratios.length);
                    let nextIdx = 0;
                    const worker = async () => {
                        while (nextIdx < ratios.length) {
                            const idx = nextIdx++;
                            const r = ratios[idx];
                            const sec = Math.max(0.2, Math.min(durationSec - 0.2, durationSec * r));
                            const b64 = await ytExtractFrameFromStream(ffmpegPath, streamUrl, sec);
                            if (!b64) continue;
                            const mm = Math.floor(sec / 60);
                            const ss = String(Math.floor(sec % 60)).padStart(2, "0");
                            extracted[idx] = {
                                label: `${mm}:${ss}`,
                                timestampSec: Math.round(sec),
                                mimeType: "image/jpeg",
                                base64: b64,
                            };
                        }
                    };
                    await Promise.all(Array.from({ length: concurrency }, () => worker()));
                    const validFrames = extracted.filter(Boolean);
                    if (validFrames.length > frames.length) {
                        frames = validFrames;
                        frameSource = "video_keyframes";
                    }
                    if (frames.length >= Math.max(2, Math.floor(requestedFrameCount * 0.5))) {
                        break;
                    }
                }
            }

            if (frames.length < 2) {
                const fallbackThumbs = await ytFetchFallbackThumbnails(videoId);
                if (fallbackThumbs.length > frames.length) {
                    frames = fallbackThumbs;
                    frameSource = "youtube_thumbnails";
                }
            }
        }

        // Trích xuất âm thanh MP3 gọn nhẹ (16kHz mono 24kbps, tối đa 15 phút đầu) khi cần phân tích đa phương thức
        let audioBase64 = (!forceRefresh && prevCache?.audioBase64) ? String(prevCache.audioBase64) : "";
        let audioMimeType = audioBase64 ? (prevCache?.audioMimeType || "audio/mp3") : "";
        if (includeAudio && !audioBase64) {
            const ffmpegPath = binaries.ffmpeg || "ffmpeg";
            const maxAudioSec = 900;
            const extractMp3FromInput = (inputSource) => new Promise((resolve) => {
                const ffArgs = [
                    "-y",
                    "-i", inputSource,
                    "-t", String(maxAudioSec),
                    "-vn",
                    "-ac", "1",
                    "-ar", "16000",
                    "-b:a", "24k",
                    "-f", "mp3",
                    "pipe:1",
                ];
                const chunks = [];
                let totalBytes = 0;
                const maxBytes = 8 * 1024 * 1024;
                const proc = spawn(ffmpegPath, ffArgs, { stdio: ["ignore", "pipe", "ignore"] });
                const timer = setTimeout(() => {
                    try { proc.kill("SIGKILL"); } catch (_) {}
                }, 25000);
                proc.stdout.on("data", (chunk) => {
                    if (totalBytes < maxBytes) {
                        chunks.push(chunk);
                        totalBytes += chunk.length;
                    }
                });
                proc.on("close", (code) => {
                    clearTimeout(timer);
                    if (code === 0 && totalBytes > 512) {
                        resolve(Buffer.concat(chunks).toString("base64"));
                    } else {
                        resolve("");
                    }
                });
                proc.on("error", () => {
                    clearTimeout(timer);
                    resolve("");
                });
            });

            let audioStreamUrl = "";
            if (info && Array.isArray(info.formats)) {
                const audioOnlyFormats = info.formats
                    .filter((f) => f && f.url && f.acodec && f.acodec !== "none" && (!f.vcodec || f.vcodec === "none") && /^https?:\/\//i.test(f.url) && !String(f.protocol || "").includes("m3u8"))
                    .sort((a, b) => (Number(a.abr || 999) - Number(b.abr || 999)));
                if (audioOnlyFormats.length > 0) {
                    audioStreamUrl = audioOnlyFormats[0].url;
                }
            }

            if (audioStreamUrl) {
                audioBase64 = await extractMp3FromInput(audioStreamUrl);
            }

            if (!audioBase64) {
                const tmpAudioDir = path.join(app.getPath("temp"), `yt_aud_${videoId}_${Date.now()}`);
                try {
                    fs.mkdirSync(tmpAudioDir, { recursive: true });
                    const outTpl = path.join(tmpAudioDir, "audio.%(ext)s");
                    const dlArgs = [
                        "-f", "worstaudio/bestaudio/worst",
                        "--no-playlist",
                        "--no-warnings",
                        "--js-runtimes", "node",
                        "--download-sections", `*0-${maxAudioSec}`,
                        "-o", outTpl,
                    ];
                    if (binaries.ffmpeg) {
                        dlArgs.push("--ffmpeg-location", binaries.ffmpeg);
                    }
                    if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                        dlArgs.push("--cookies", tempCookiePath);
                    }
                    dlArgs.push(videoUrl);

                    await new Promise((resolve) => {
                        execFile(ytdlpPath, dlArgs, { timeout: 35000 }, () => resolve());
                    });

                    const dlFiles = fs.readdirSync(tmpAudioDir).filter((f) => f.startsWith("audio."));
                    if (dlFiles.length > 0) {
                        audioBase64 = await extractMp3FromInput(path.join(tmpAudioDir, dlFiles[0]));
                    }
                } catch (_) {
                } finally {
                    try { fs.rmSync(tmpAudioDir, { recursive: true, force: true }); } catch (_) {}
                }
            }

            if (audioBase64) {
                audioMimeType = "audio/mp3";
            }
        }

        // Bổ sung thông tin chính xác trực tiếp từ YouTube Data API v3 nếu đã cấu hình & đăng nhập OAuth
        let apiSnippet = null;
        let apiStatus = null;
        const ytCfg = ytGetOAuthConfig(payload);
        const savedTokens = ytLoadSavedTokens();
        if (ytCfg.configured && savedTokens && (savedTokens.access_token || savedTokens.refresh_token)) {
            try {
                const oauthClient = ytCreateOAuth2Client("http://localhost:5455/google", payload);
                const youtube = google.youtube({ version: "v3", auth: oauthClient });
                const vResp = await youtube.videos.list({
                    part: ["snippet", "status"],
                    id: [videoId],
                });
                const item = vResp?.data?.items?.[0];
                if (item) {
                    apiSnippet = item.snippet || null;
                    apiStatus = item.status || null;
                }
            } catch (_) {}
        }

        const bestThumbInfo = await ytResolveBestThumbnail(videoId, info, apiSnippet);
        const cachedAt = new Date().toISOString();
        const resultPayload = {
            success: true,
            cacheVersion: YT_CONTEXT_CACHE_VERSION,
            videoId,
            bestThumbnailUrl: bestThumbInfo.url || prevCache?.bestThumbnailUrl || "",
            bestThumbnailWidth: bestThumbInfo.width || prevCache?.bestThumbnailWidth || 0,
            bestThumbnailHeight: bestThumbInfo.height || prevCache?.bestThumbnailHeight || 0,
            title: apiSnippet?.title || info?.title || prevCache?.title || "",
            description: apiSnippet?.description !== undefined ? apiSnippet.description : (info?.description !== undefined ? info.description : (prevCache?.description || "")),
            tags: Array.isArray(apiSnippet?.tags) ? apiSnippet.tags : (Array.isArray(info?.tags) ? info.tags : (prevCache?.tags || [])),
            categoryId: apiSnippet?.categoryId || prevCache?.categoryId || "",
            privacyStatus: apiStatus?.privacyStatus || prevCache?.privacyStatus || "",
            channelTitle: apiSnippet?.channelTitle || info?.channel || info?.uploader || prevCache?.channelTitle || "",
            channelId: apiSnippet?.channelId || info?.channel_id || prevCache?.channelId || "",
            duration: Number(info?.duration || prevCache?.duration || 0),
            viewCount: Number(info?.view_count || prevCache?.viewCount || 0),
            chapters: Array.isArray(info?.chapters) ? info.chapters.map((c) => ({ start_time: c.start_time, title: c.title })) : (prevCache?.chapters || []),
            transcript: transcript || prevCache?.transcript || "",
            transcriptLang: transcriptLang || prevCache?.transcriptLang || "",
            transcriptSource: transcriptSource || prevCache?.transcriptSource || "",
            frames: includeFrames ? frames : (prevCache?.frames || []),
            frameSource: (includeFrames && frameSource) ? frameSource : (prevCache?.frameSource || ""),
            audioBase64: includeAudio ? audioBase64 : (prevCache?.audioBase64 || ""),
            audioMimeType: includeAudio ? audioMimeType : (prevCache?.audioMimeType || ""),
            framesRequested: Math.max(
                includeFrames ? requestedFrameCount : 0,
                (!forceRefresh && prevCache?.framesRequested) ? Number(prevCache.framesRequested) : 0
            ),
            framesEditedByUser: includeFrames ? false : (!forceRefresh && Boolean(prevCache?.framesEditedByUser)),
            audioAttempted: includeAudio || (!forceRefresh && Boolean(prevCache?.audioAttempted)),
            cachedAt,
        };

        if (resultPayload.title || resultPayload.transcript || resultPayload.frames.length > 0 || resultPayload.audioBase64) {
            try {
                if (!fs.existsSync(ytCacheDir)) {
                    fs.mkdirSync(ytCacheDir, { recursive: true });
                }
                const tmpCachePath = `${ytCachePath}.tmp`;
                fs.writeFileSync(tmpCachePath, JSON.stringify(resultPayload), "utf-8");
                fs.renameSync(tmpCachePath, ytCachePath);
            } catch (cacheErr) {
                console.warn("[youtube-extract-video-context] Không thể ghi cache video:", cacheErr?.message || cacheErr);
            }
        }

        return {
            ...resultPayload,
            frames: includeFrames ? frames : [],
            audioBase64: includeAudio ? audioBase64 : "",
            audioMimeType: includeAudio ? audioMimeType : "",
            fromCache: false,
        };
    } catch (err) {
        return { success: false, error: err?.message || "Không thể trích xuất nội dung video YouTube." };
    } finally {
        if (tempCookiePath && fs.existsSync(tempCookiePath)) {
            try { fs.unlinkSync(tempCookiePath); } catch (_) {}
        }
    }
});

ipcMain.handle("youtube-update-video", async (_event, payload) => {
    try {
        const videoId = String(payload?.videoId || "").trim();
        if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
            return { success: false, error: "Video ID không hợp lệ." };
        }

        const ytCfg = ytGetOAuthConfig(payload);
        if (!ytCfg.configured) {
            return {
                success: false,
                needConfig: true,
                error: "Chưa cấu hình Google OAuth Client ID và Client Secret trong Cài đặt > Tài khoản.",
            };
        }

        const saved = ytLoadSavedTokens();
        if (!saved || (!saved.access_token && !saved.refresh_token)) {
            return { success: false, needAuth: true, error: "Chưa kết nối tài khoản YouTube. Vui lòng đăng nhập để cập nhật video." };
        }

        const oauthClient = ytCreateOAuth2Client("http://localhost:5455/google", payload);
        const youtube = google.youtube({ version: "v3", auth: oauthClient });

        // Đọc snippet hiện tại để giữ nguyên categoryId & ngôn ngữ bắt buộc của YouTube API
        const listResp = await youtube.videos.list({
            part: ["snippet", "status"],
            id: [videoId],
        });
        const existing = listResp?.data?.items?.[0];
        if (!existing || !existing.snippet) {
            return { success: false, error: "Không tìm thấy video này trên YouTube (hoặc tài khoản hiện tại không có quyền xem)." };
        }

        const cleanTitle = String(payload?.title || existing.snippet.title || "")
            .replace(/[<>]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 100);
        if (!cleanTitle) {
            return { success: false, error: "Tiêu đề video không được để trống." };
        }

        const cleanDescription = String(payload?.description ?? existing.snippet.description ?? "")
            .replace(/[<>]/g, "")
            .slice(0, 5000);

        // Chuẩn hóa danh sách tags (tổng ký tự an toàn <= 480 để không vượt trần 500 của YouTube)
        let rawTags = Array.isArray(payload?.tags)
            ? payload.tags
            : (typeof payload?.tags === "string" ? payload.tags.split(/[,\n]+/) : existing.snippet.tags || []);
        const cleanTags = [];
        const seenTags = new Set();
        let totalTagLen = 0;
        for (const t of rawTags) {
            const tag = String(t || "").replace(/[<>"]/g, "").replace(/\s+/g, " ").trim();
            if (!tag) continue;
            const key = tag.toLowerCase();
            if (seenTags.has(key)) continue;
            const cost = tag.includes(" ") ? tag.length + 3 : tag.length + 1;
            if (totalTagLen + cost > 480) break;
            seenTags.add(key);
            cleanTags.push(tag);
            totalTagLen += cost;
        }

        const nextSnippet = {
            title: cleanTitle,
            description: cleanDescription,
            categoryId: String(payload?.categoryId || existing.snippet.categoryId || "22"),
            tags: cleanTags,
        };
        if (existing.snippet.defaultLanguage) {
            nextSnippet.defaultLanguage = existing.snippet.defaultLanguage;
        }
        if (existing.snippet.defaultAudioLanguage) {
            nextSnippet.defaultAudioLanguage = existing.snippet.defaultAudioLanguage;
        }

        const parts = ["snippet"];
        const requestBody = {
            id: videoId,
            snippet: nextSnippet,
        };

        const requestedPrivacy = String(payload?.privacyStatus || "").trim();
        if (
            ["public", "unlisted", "private"].includes(requestedPrivacy) &&
            existing.status &&
            requestedPrivacy !== existing.status.privacyStatus
        ) {
            parts.push("status");
            requestBody.status = {
                ...existing.status,
                privacyStatus: requestedPrivacy,
            };
        }

        const updateResp = await youtube.videos.update({
            part: parts,
            requestBody,
        });

        const updated = updateResp?.data || {};
        return {
            success: true,
            video: {
                id: updated.id || videoId,
                title: updated.snippet?.title || cleanTitle,
                description: updated.snippet?.description ?? cleanDescription,
                tags: updated.snippet?.tags || cleanTags,
                categoryId: updated.snippet?.categoryId || nextSnippet.categoryId,
                privacyStatus: updated.status?.privacyStatus || existing.status?.privacyStatus || "",
            },
        };
    } catch (err) {
        const formatted = ytFormatApiError(err);
        if (formatted.needAuth) {
            try { if (fs.existsSync(TOKEN_YT_PATH)) fs.unlinkSync(TOKEN_YT_PATH); } catch (_) {}
        }
        return {
            success: false,
            needAuth: formatted.needAuth,
            error: formatted.message,
        };
    }
});

// ===== CHROME APP (STT) - CHỈ MỞ DUY NHẤT 1 CỬA SỔ =====
let chromeAppProcess = null;

// WS server cho Chrome app (Angular 17 STT)
let sttWsServer = null;
const sttWsClients = new Set();

async function parseSelector({ instruction, html, model }) {
    const prompt = `Bạn là AI chuyên trích xuất dữ liệu từ HTML theo hướng dẫn. Hãy đ�?c đoạn HTML sau và trích ra dữ liệu theo yêu cầu:

    [INSTRUCTION]
    ${instruction}

    [HTML]
    ${html}

    Trả v�? JSON với 1 key duy nhất là "value", ví dụ: { "value": "Kết quả" }
    Nếu không tìm thấy, trả v�?: { "value": "" }`;

    const result = await model.generateContent(prompt);
    let text = result.response.candidates?.[0]?.content?.parts?.[0]?.text || "";

    // Loại b�? ```json ... ```
    text = text.trim();
    if (text.startsWith("```json")) {
        text = text
            .replace(/^```json\s*/, "")
            .replace(/```$/, "")
            .trim();
    }

    // Loại b�? nếu bị b�?c markdown kiểu khác
    text = text.replace(/^```/, "").replace(/```$/, "").trim();

    // Parse JSON
    try {
        const json = JSON.parse(text);
        return { value: json.value || "" };
    } catch (e) {
        // Nếu parse lỗi thì trả lại nguyên văn (fallback)
        return { value: text };
    }
}

// ==== AUDIO RECORDING TỪ WEBVIEW ====
let audioRecordStream = null;
ipcMain.on('webview-audio-chunk', (event, buffer) => {
    if (!audioRecordStream) {
        const audioPath = path.join(app.getPath('userData'), 'meeting_audio.webm');
        audioRecordStream = fs.createWriteStream(audioPath);
        console.log(`[Audio Recording] Bắt đầu ghi âm lưu tại: ${audioPath}`);
    }
    audioRecordStream.write(buffer);
});


ipcMain.handle('delete-local-file', async (event, filePath) => {
    try {
        if (require('fs').existsSync(filePath)) {
            require('fs').unlinkSync(filePath);
            return { success: true };
        }
        return { success: false, error: 'File not found' };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('terminal:get-last-directory', async () => {
    try {
        const candidates = [
            path.join(app.getPath('userData'), 'last_directory.txt'),
            path.join(os.homedir(), '.config', 'AI.Type', 'last_directory.txt'),
            path.join(os.homedir(), 'Documents', 'ai.type', 'last_directory.txt'),
        ];
        for (const p of candidates) {
            if (fs.existsSync(p)) {
                const dir = fs.readFileSync(p, 'utf-8').trim();
                if (dir && fs.existsSync(dir)) {
                    return { success: true, directory: dir };
                }
            }
        }
        return { success: true, directory: process.cwd() };
    } catch (e) {
        return { success: false, error: e.message, directory: process.cwd() };
    }
});

ipcMain.handle('init-system-audio', () => {
    // Không cần tạo stream nữa vì gửi 1 lần
    return true;
});

ipcMain.handle('save-system-audio', (event, uint8ArrayData) => {
    // Lưu vào Documents\ai.type\data\notes
    const notesDir = path.join(app.getPath('documents'), 'ai.type', 'data', 'notes');
    if (!fs.existsSync(notesDir)) {
        fs.mkdirSync(notesDir, { recursive: true });
    }

    // Tên file có chứa mốc th�?i gian riêng biệt
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const audioPath = path.join(notesDir, `recording_${timestamp}.webm`);

    const buffer = Buffer.from(uint8ArrayData);
    fs.writeFileSync(audioPath, buffer);
    console.log(`[Audio Recording] �?ã lưu file âm thanh hoàn chỉnh tại: ${audioPath}`);
    return audioPath;
});

ipcMain.handle('transcribe-system-audio', async (event, payload) => {
    const { apiKey, audioPath } = payload;

    try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: "gemini-3.5-flash" });

        const base64Data = fs.readFileSync(audioPath).toString("base64");

        const result = await model.generateContent([
            {
                inlineData: {
                    data: base64Data,
                    mimeType: "audio/webm"
                }
            },
            { text: "Hãy nghe và viết lại chính xác nội dung văn bản tiếng Việt của đoạn âm thanh này. Chỉ cần trả v�? nội dung, không giải thích." }
        ]);

        return result.response.text();
    } catch (e) {
        console.error('Lỗi khi g�?i Gemini dịch âm thanh:', e);
        throw e;
    }
});

// ==== DESKTOP CAPTURER (C�?CH 2) ====
ipcMain.handle('desktop-capturer-get-sources', async (event, opts) => {
    const sources = await desktopCapturer.getSources(opts);
    return sources.map(s => ({
        id: s.id,
        name: s.name,
        display_id: s.display_id,
    }));
});

// ==== UTILS ====
function sendToRenderer(channel, data) {
    if (mainWindow && mainWindow.webContents) {
        mainWindow.webContents.send(channel, data);
    }
}

function createUniqueID() {
    return Math.random().toString(36).substr(2, 9);
}

const APP_RELATED_PORTS = isDevInstance
    ? [fallbackPort, STT_SERVER_PORT, STT_WS_PORT, TYPE_LITE_PORT]
    : [8000, 54321, 7868, 7171, 7777, 1133, 12345, 48921, 5454];

function killPort(port) {
    const cmd =
        process.platform === "win32"
            ? `for /f "tokens=5" %a in ('netstat -aon ^| find ":${port}" ^| find "LISTENING"') do taskkill /PID %a /F`
            : `fuser -k ${port}/tcp 2>/dev/null || (lsof -ti tcp:${port} | xargs -r kill -9 2>/dev/null) || true`;
    try {
        exec(cmd, () => {});
    } catch(e) {}
}

function killPortSync(port) {
    const cmd =
        process.platform === "win32"
            ? `for /f "tokens=5" %a in ('netstat -aon ^| find ":${port}" ^| find "LISTENING"') do taskkill /PID %a /F`
            : `fuser -k ${port}/tcp 2>/dev/null || (lsof -ti tcp:${port} | xargs -r kill -9 2>/dev/null) || true`;
    try {
        execSync(cmd, { stdio: "ignore" });
    } catch(e) {}
}

function cleanupAllAppPortsSync() {
    console.log('[System] Đang tự động dọn dẹp tất cả các cổng liên quan trước khi khởi chạy...');
    APP_RELATED_PORTS.forEach(port => {
        killPortSync(port);
    });
}

function _old_killPort_unused(port) {
    const cmd =
        process.platform === "win32"
            ? `for /f "tokens=5" %a in ('netstat -aon ^| find ":${port}" ^| find "LISTENING"') do taskkill /PID %a /F`
            : `lsof -ti tcp:${port} | xargs kill -9`;
    exec(cmd, (err) => {
        if (err)
            sendToRenderer(
                "tools-log",
                `Không thể huỷ tiến trình: ${err.message}`,
            );
        else
            sendToRenderer("tools-log", `�?ã huỷ tiến trình chiếm port ${port}`);
    });
}

function startSttWebSocketServer(port = STT_WS_PORT) {
    if (sttWsServer) {
        return;
    }

    try {
        sttWsServer = new WebSocket.Server(
            {
                port,
                host: "127.0.0.1",
            },
            () => {
                sendToRenderer(
                    "tools-log",
                    `[STT-WS] Server listening on ws://127.0.0.1:${port}`,
                );
            },
        );

        sttWsServer.on("connection", (ws, req) => {
            const clientId = createUniqueID();
            ws._clientId = clientId;
            sttWsClients.add(ws);

            sendToRenderer(
                "tools-log",
                `[STT-WS] Client connected: ${clientId} from ${req.socket.remoteAddress}:${req.socket.remotePort}`,
            );

            ws.on("message", (raw) => {
                let text = raw.toString();
                let payload = null;
                try {
                    payload = JSON.parse(text);
                } catch (e) {
                    sendToRenderer(
                        "tools-log",
                        `[STT-WS] Received non-JSON message from ${clientId}: ${text}`,
                    );
                    return;
                }

                // Handshake đơn giản
                if (payload.type === "hello") {
                    sendToRenderer(
                        "tools-log",
                        `[STT-WS] Handshake from ${clientId} role=${payload.role || ""}`,
                    );
                    return;
                }

                // Chrome app gửi caption
                if (payload.type === "caption") {
                    sendToRenderer(
                        "tools-log",
                        `[STT-WS] caption from ${clientId}: ${JSON.stringify(payload)}`,
                    );
                    sendToRenderer("stt-caption", payload);
                }

                // Kênh debug chung
                sendToRenderer("stt-message", {
                    clientId,
                    payload,
                });
            });

            ws.on("close", (code, reason) => {
                sttWsClients.delete(ws);
                sendToRenderer(
                    "tools-log",
                    `[STT-WS] Client disconnected: ${clientId} (code=${code}, reason=${reason})`,
                );
            });

            ws.on("error", (err) => {
                sendToRenderer(
                    "tools-log",
                    `[STT-WS] Error from ${clientId}: ${err.message}`,
                );
            });
        });

        sttWsServer.on("error", (err) => {
            sendToRenderer(
                "tools-log",
                `[STT-WS] Server error: ${err.message}`,
            );
        });
    } catch (err) {
        sendToRenderer(
            "tools-log",
            `[STT-WS] Failed to start WebSocket server: ${err.message}`,
        );
    }
}

function getChromePath() {
    const platform = process.platform;
    let possiblePaths = [];

    if (platform === "win32") {
        possiblePaths = [
            process.env.LOCALAPPDATA +
            "\\Google\\Chrome\\Application\\chrome.exe",
            process.env.PROGRAMFILES +
            "\\Google\\Chrome\\Application\\chrome.exe",
            process.env["PROGRAMFILES(X86)"] +
            "\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        ];
    } else if (platform === "darwin") {
        // MacOS
        possiblePaths = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            path.join(
                os.homedir(),
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            ),
        ];
    } else if (platform === "linux") {
        // Linux
        possiblePaths = [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/snap/bin/chromium",
        ];
    }

    for (const p of possiblePaths) {
        if (p && fs.existsSync(p)) {
            return p;
        }
    }

    return null;
}

function prepareChromeSttProfile(userDataDir) {
    try {
        const defaultDir = path.join(userDataDir, "Default");
        if (!fs.existsSync(defaultDir)) {
            fs.mkdirSync(defaultDir, { recursive: true });
        }
        const prefPath = path.join(defaultDir, "Preferences");
        let prefs = {};
        if (fs.existsSync(prefPath)) {
            try {
                prefs = JSON.parse(fs.readFileSync(prefPath, "utf8"));
            } catch (e) {}
        }
        if (!prefs.profile) prefs.profile = {};
        if (!prefs.profile.content_settings) prefs.profile.content_settings = {};
        if (!prefs.profile.content_settings.exceptions) prefs.profile.content_settings.exceptions = {};
        
        prefs.profile.content_settings.exceptions.media_stream_mic = {
            [`http://localhost:${STT_SERVER_PORT},*`]: { setting: 1 },
            [`http://127.0.0.1:${STT_SERVER_PORT},*`]: { setting: 1 },
            [`http://localhost:${STT_SERVER_PORT}`]: { setting: 1 },
            [`http://127.0.0.1:${STT_SERVER_PORT}`]: { setting: 1 }
        };
        fs.writeFileSync(prefPath, JSON.stringify(prefs, null, 2), "utf8");
    } catch (err) {
        console.error("[ChromeApp] Lỗi tạo preferences cho STT:", err);
    }
}

function openChromeApp(url, width = 400, height = 800) {
    const targetUrl = url || `http://localhost:${STT_SERVER_PORT}/`;

    if (chromeAppProcess && chromeAppProcess.killed) chromeAppProcess = null;

    if (sttWsClients.size > 0) {
        sendToRenderer("tools-log", `[ChromeApp] Đang chạy rồi, không mở lại.`);
        return;
    }

    const chromePath = getChromePath();
    if (!chromePath) {
        sendToRenderer(
            "tools-log",
            `[ChromeApp] ❌ Không tìm thấy Google Chrome!`,
        );
        return;
    }

    try {
        const userDataDir = path.join(os.homedir(), ".config", isDevInstance ? "ai-type-chrome-stt-dev" : "ai-type-chrome-stt");
        prepareChromeSttProfile(userDataDir);

        const args = [
            `--app=${targetUrl}`,
            `--window-size=${width},${height}`,
            "--new-window",
            "--no-first-run",
            "--no-default-browser-check",
            "--test-type",
            "--ignore-certificate-errors",
            "--disable-web-security",
            "--disable-site-isolation-trials",
            `--unsafely-treat-insecure-origin-as-secure=http://localhost:${STT_SERVER_PORT},http://127.0.0.1:${STT_SERVER_PORT}`,
            "--use-fake-ui-for-media-stream",
            "--enable-speech-input",
            "--enable-features=SpeechRecognition",
            // Tắt dịch & popup thừa
            "--disable-features=IsolateOrigins,site-per-process,Translate,OptimizationGuideModelDownloading,OptimizationHints",
            "--disable-translate",
            `--user-data-dir=${userDataDir}`,
            "--autoplay-policy=no-user-gesture-required",
        ];

        sendToRenderer(
            "tools-log",
            `[ChromeApp] Mở size ${width}x${height} tại: ${chromePath}`,
        );

        const child = spawn(chromePath, args, {
            detached: true,
            stdio: "ignore",
            shell: false,
        });

        child.unref();
        chromeAppProcess = child;
    } catch (err) {
        sendToRenderer("tools-log", `[ChromeApp] �?� Exception: ${err.message}`);
    }
}

// Trả v�? đư�?ng dẫn đúng cho preload ở cả dev (electron .) và app.asar
function resolvePreload() {
    // 1) Bản đóng gói hoặc npm start (dist/main.js): ưu tiên dist/preload.js đã obfuscate
    const candidateDist = path.join(__dirname, "preload.js");
    if (fs.existsSync(candidateDist)) return candidateDist;

    // 2) Chế độ dev (src/main.js): dùng preload.js ở thư mục gốc electron/
    const candidateRoot = path.join(__dirname, "..", "preload.js");
    if (fs.existsSync(candidateRoot)) return candidateRoot;

    // 3) Phòng thêm case hiếm trong khi dev chạy từ root
    const candidateCwd = path.join(process.cwd(), "preload.js");
    if (fs.existsSync(candidateCwd)) return candidateCwd;

    // 4) Trả về đường dẫn mặc định để log báo lỗi nếu thiếu
    const candidate1 = candidateDist;
    return candidate1; // vẫn trả v�? candidate1 để log báo lỗi
}

let livestreamWindow = null;

// ==== MAIN WINDOW ====
function createMainWindow() {
    mainWindow = new BrowserWindow({
        title: isDevInstance ? 'AI.Type [DEV]' : 'AI.Type',
        width: 1440,
        height: 1080,
        icon: path.join(__dirname, '../icons/icon.png'),
        backgroundColor: "#212121",
        fullscreenable: true,
        alwaysOnTop: false,
        resizable: true,
        autoHideMenuBar: true,
        show: true,
        frame: true,
        webPreferences: {
            sandbox: false,
            contextIsolation: true,
            enableRemoteModule: false,
            webSecurity: false,
            webviewTag: true,
            plugins: true,
            devTools: !app.isPackaged,
            nodeIntegration: false,
            nodeIntegrationInSubFrames: false,
            preload: resolvePreload(),
            autoplayPolicy: 'no-user-gesture-required'
        },
    });

    mainWindow.webContents.on('page-title-updated', (event, title) => {
        if (mainWindow && !mainWindow.isDestroyed() && title) {
            const displayTitle = isDevInstance && !title.includes('[DEV]') ? `${title} [DEV]` : title;
            mainWindow.setTitle(displayTitle);
        }
    });

    mainWindow.once('ready-to-show', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
        }
    });

    mainWindow.maximize();

    if (app.isPackaged) {
        if (isVaultAvailable()) {
            mainWindow.loadURL('app://local/index.html')
                .then(() => sendToRenderer("tools-log", `[WebApp] Đã nạp giao diện bảo mật (app://local)`))
                .catch((err) => {
                    console.error("[WebApp] Lỗi khi load app://local/index.html:", err);
                    sendToRenderer("tools-log", `[WebApp] Lỗi khi load app://local/index.html: ${err.message}`);
                });
        } else {
            const fallbackFile = path.join(__dirname, "..", "fallback", "index.html");
            mainWindow.loadFile(fallbackFile)
                .then(() => sendToRenderer("tools-log", `[WebApp] Đã load fallback/index.html thành công`))
                .catch((err) => {
                    console.error("[WebApp] Lỗi khi load fallback/index.html:", err);
                    sendToRenderer("tools-log", `[WebApp] Lỗi khi load fallback/index.html: ${err.message}`);
                });
        }
    } else {
        const targetURL = "http://localhost:4200";
        mainWindow.loadURL(targetURL)
            .then(() => sendToRenderer("tools-log", `[WebApp] Đã load ${targetURL} thành công`))
            .catch((err) => {
                console.error(`[WebApp] Lỗi khi load ${targetURL}:`, err);
                // Fallback về file tĩnh nếu localhost:4200 không mở
                mainWindow.loadFile(path.join(__dirname, "..", "fallback", "index.html")).catch(() => {});
            });
    }

    mainWindow.on("closed", () => {
        mainWindow = null;

        if (livestreamWindow && !livestreamWindow.isDestroyed()) {
            try {
                livestreamWindow.close();
            } catch (_) {}
        }
        livestreamWindow = null;

        if (downloaderProcess) {
            downloaderProcess.kill("SIGTERM");
        }

        if (typeProcess) {
            typeProcess.kill("SIGTERM");
        }

        if (pdfApiProcess) {
            pdfApiProcess.kill("SIGTERM");
        }
        stopTiktokPlugin();
        stopAiAgent();
        stopColabAgent();
        cleanupAllAppPortsSync();
    });

    mainWindow.webContents.on(
        "did-fail-load",
        (event, errorCode, errorDescription) => {
            sendToRenderer(
                "tools-log",
                `Main window failed to load: ${errorDescription} (${errorCode})`,
            );
        },
    );

    Menu.setApplicationMenu(null);
    /* Menu.buildFromTemplate([
            { label: "Ứng dụng", submenu: [{ label: "Thoát", role: "quit" }] },
            {
                label: "Văn bản",
                submenu: [
                    { role: "undo" },
                    { role: "redo" },
                    { type: "separator" },
                    { role: "cut" },
                    { role: "copy" },
                    { role: "paste" },
                    { role: "pasteandmatchstyle" },
                    { role: "delete" },
                    { role: "selectall" },
                ],
            },
            {
                label: "Hiển thị",
                submenu: [
                    { role: "reload", label: "Tải lại", accelerator: "CmdOrCtrl+R" },
                    { role: "forceReload", label: "Tải lại toàn bộ", accelerator: "CmdOrCtrl+Shift+R" },
                    ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Công cụ cho nhà phát triển" }]),
                    { type: "separator" },
                    { role: "resetZoom", label: "Khôi phục thu phóng" },
                    { role: "zoomIn", label: "Phóng to" },
                    { role: "zoomOut", label: "Thu nh�?" },
                    { type: "separator" },
                    { role: "togglefullscreen", label: "Toàn màn hình" }
                ]
            },
            { label: "Cửa sổ", role: "windowMenu" },
        ]),
    */
}

// ==== TARGET WINDOW ====
function createTargetWindow(
    url,
    callback,
    uniqueID,
    winWidth = 1000,
    winHeight = null,
    show = true,
) {
    if (targetWindow && !targetWindow.isDestroyed()) {
        const currentUrl = targetWindow.webContents.getURL();
        if (url.includes("zalo.me") && currentUrl.includes("zalo.me")) {
            targetWindow.show();
            targetWindow.focus();
            if (typeof callback === "function") callback(url, uniqueID);
            return targetWindow;
        }
        targetWindow.close();
    }

    const display = screen.getPrimaryDisplay();
    const { width: screenW, height: screenH } = display.workArea;

    const finalWidth = Math.min(winWidth, Math.floor(screenW * 0.95));
    const finalHeight = Math.min(winHeight || screenH, Math.floor(screenH * 0.95));
    const finalX = Math.max(0, Math.floor((screenW - finalWidth) / 2));
    const finalY = Math.max(0, Math.floor((screenH - finalHeight) / 2));

    const preloadPath = resolvePreload();
    sendToRenderer(
        "tools-log",
        `[Target] preload dùng: ${preloadPath} (exists=${fs.existsSync(preloadPath)})`,
    );

    // Gắn uniqueID vào URL
    let targetUrlWithUniqueID = url;
    if (uniqueID) {
        if (url.includes("?")) {
            targetUrlWithUniqueID += `&uniqueID=${uniqueID}`;
        } else {
            targetUrlWithUniqueID += `?uniqueID=${uniqueID}`;
        }
    }

    targetWindow = new BrowserWindow({
        width: finalWidth,
        height: finalHeight,
        x: finalX,
        y: finalY,
        icon: path.join(__dirname, '../icons/icon.png'),
        title: "Công cụ AI",
        show: show,
        frame: false,
        resizable: false,
        movable: false,
        focusable: true,
        fullscreenable: false,
        autoHideMenuBar: true,
        hasShadow: true,
        skipTaskbar: false,
        alwaysOnTop: false,
        backgroundColor: "#FFFFFF",
        webPreferences: {
            partition: url.includes("zalo.me") ? 'persist:gemini-webview' : undefined,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
            sandbox: false,
            nativeWindowOpen: true,
            enableRemoteModule: false,
            webSecurity: !url.includes("google.com"),
            webviewTag: false,
            devTools: false,
            nodeIntegrationInSubFrames: true,
            preload: resolvePreload(),
        },
    });

    // Dùng chung User-Agent "sạch" đã được l�?c ở app.whenReady để tránh mismatch version với Client Hints
    targetWindow.webContents.setUserAgent(app.userAgentFallback);

    targetWindow.loadURL(targetUrlWithUniqueID);

    targetWindow.webContents.on("did-finish-load", () => {
        sendToRenderer(
            "tools-log",
            `Target window loaded: ${targetUrlWithUniqueID}`,
        );
        if (typeof callback === "function")
            callback(targetUrlWithUniqueID, uniqueID);
    });

    targetWindow.webContents.on(
        "did-fail-load",
        (event, errorCode, errorDescription) => {
            sendToRenderer(
                "tools-log",
                `Target window load failed: ${errorDescription} (${errorCode})`,
            );

            // if (targetWindow && !targetWindow.isDestroyed()) {
            //     targetWindow.close();
            // }
        },
    );

    const currentWin = targetWindow;
    
    currentWin.on("close", (event) => {
        if (!isApplyingAppUpdate && url.includes("zalo.me") && isZaloPluginEnabled() && getZaloPluginMode() === 'tool') {
            event.preventDefault();
            currentWin.hide();
            sendToRenderer("tools-log", "[Zalo-Tool] Target window hidden instead of closed to keep running in background.");
        }
    });

    currentWin.on("closed", () => {
        if (targetWindow === currentWin) {
            targetWindow = null;
        }
    });

    return targetWindow;
}
ipcMain.on("zalo-plugin:incoming-message", (_evt, data) => {
    sendToRenderer("zalo-plugin:notify", data);
});

// Zalo Plugin Main-Process HTTP Bridge

function postToPlugin(path, data) {
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify(data || {});
        const req = http.request({
            hostname: '127.0.0.1',
            port: 54322,
            path: path,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch {
                    resolve({ success: false });
                }
            });
        });
        
        req.on('error', (err) => {
            reject(err);
        });
        
        req.write(payload);
        req.end();
    });
}

ipcMain.on('zalo-plugin:log', (_evt, msg) => {
    postToPlugin('/api/zalo/log', { message: msg }).catch(() => {});
});

ipcMain.on('zalo-plugin:sync-contacts', (_evt, contacts) => {
    postToPlugin('/api/zalo/sync-contacts', { contacts }).catch(() => {});
});

ipcMain.on('zalo-plugin:sync-messages', (_evt, payload) => {
    postToPlugin('/api/zalo/sync-messages', payload).catch(() => {});
});

ipcMain.handle('zalo-plugin:get-reply', async (_evt, prompt) => {
    try {
        const res = await postToPlugin('/api/zalo/reply', { prompt });
        return res;
    } catch {
        return { success: false, error: 'Connection to plugin failed' };
    }
});

ipcMain.handle('zalo-plugin:get-pending-sends', async () => {
    try {
        return new Promise((resolve) => {
            http.get('http://127.0.0.1:54322/api/zalo/pending-sends', (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try { resolve(JSON.parse(body)); } catch { resolve({ success: false }); }
                });
            }).on('error', () => {
                resolve({ success: false });
            });
        });
    } catch {
        return { success: false };
    }
});

// --- thêm forward debug từ preload về UI (đặt trong app.whenReady() sau createMainWindow()) ---
ipcMain.on("dreamina:debug", (_evt, msg) => {
    sendToRenderer("tools-log", String(msg));
});

// Nhận message từ renderer Angular và forward sang tất cả Chrome STT clients
ipcMain.on("stt-send-to-chrome", (_event, payload) => {
    const msg = JSON.stringify(payload || {});
    if (!sttWsServer || sttWsClients.size === 0) {
        sendToRenderer(
            "tools-log",
            "[STT-WS] Không có Chrome client nào để gửi message",
        );
        return;
    }

    for (const ws of sttWsClients) {
        if (ws.readyState === WebSocket.OPEN) {
            try {
                ws.send(msg);
            } catch (err) {
                sendToRenderer(
                    "tools-log",
                    `[STT-WS] Lỗi khi send tới client: ${err.message}`,
                );
            }
        }
    }
});

// ============================================================
// [MỚI] EDGE TTS ENGINE (PURE NODE.JS - NO PYTHON REQUIRED)
// ============================================================


const chunkTextForTTS = (text, maxLength = 60) => {
    const chunks = [];
    let currentChunk = '';
    const parts = text.match(/[^.,!?\n]+[.,!?\n]*/g) || [text];
    
    for (let part of parts) {
        if (part.length > maxLength) {
            const words = part.split(' ');
            for (const word of words) {
                if (currentChunk.length + word.length + 1 > maxLength && currentChunk.trim().length > 0) {
                    chunks.push(currentChunk.trim());
                    currentChunk = word + ' ';
                } else {
                    currentChunk += word + ' ';
                }
            }
        } else {
            if (currentChunk.length + part.length > maxLength && currentChunk.trim().length > 0) {
                chunks.push(currentChunk.trim());
                currentChunk = part;
            } else {
                currentChunk += part;
            }
        }
    }
    if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
    }
    return chunks;
};

// Chuc nang tao audio: uu tien thu vien DRM v2 (token "2-") vi binary
// Edge TTS Core cu dang bi Microsoft chan 403 (token "1-" da het hieu luc).
// Neu thu vien moi loi thi chuyen sang binary du phong nhu co che phong ho.
async function generateEdgeAudioByExe(text, voice, outputPath, subPath, rate, pitch) {
    try {
        return await generateEdgeAudio(
            text, voice, outputPath, subPath, rate, pitch,
            (msg) => sendToRenderer('tools-log', msg),
        );
    } catch (v2Error) {
        sendToRenderer('tools-log', `[TTS-v2] Lo tong hop moi that bai: ${v2Error.message}. Chuyen sang Edge TTS Core du phong...`);
        return await generateEdgeAudioByExeLegacy(text, voice, outputPath, subPath, rate, pitch);
    }
}

async function generateEdgeAudioByExeLegacy(text, voice, outputPath, subPath, rate, pitch) {
    const exePath = binaries.edgeTts;
    if (!exePath) throw new Error('Không tìm thấy file Edge TTS Core!');
    
    // Tăng kích thước chunk lên mức lớn (4000) để không chia nhỏ câu gây ngắt cục giọng đọc
    const chunks = chunkTextForTTS(text, 4000);
    const tmpDir = require('path').dirname(outputPath);
    const baseName = require('path').basename(outputPath, require('path').extname(outputPath));
    
    const chunkFiles = [];
    
    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const chunkOutputPath = require('path').join(tmpDir, `${baseName}_chunk_${i}.mp3`);
        const chunkSubPath = require('path').join(tmpDir, `${baseName}_chunk_${i}.vtt`);
        
        const args = [
            `--text=${chunk}`,
            `--voice=${voice}`,
            `--output=${chunkOutputPath}`,
            `--rate=${rate || '+0%'}`,
            `--pitch=${pitch || '+0Hz'}`,
            `--write-subtitles=${chunkSubPath}`
        ];
        
        sendToRenderer('tools-log', `[TTS-Exe] Generating chunk ${i+1}/${chunks.length} ...`);
        
        const runWithRetry = async (retries = 3) => {
            for (let r = 0; r < retries; r++) {
                try {
                    await new Promise((res, rej) => {
                        require('child_process').execFile(exePath, args, (error, stdout, stderr) => {
                            if (error) {
                                let errorMsg = stderr || error.message;
                                rej(new Error(errorMsg));
                            } else {
                                res();
                            }
                        });
                    });
                    return; // Success
                } catch (e) {
                    if (r === retries - 1) {
                        let errorMsg = e.message;
                        if (errorMsg.includes('No audio was received')) {
                            errorMsg = 'Giọng đọc của Microsoft đang quá tải hoặc từ khóa bị chặn. Vui lòng thử lại sau.';
                        }
                        sendToRenderer('tools-log', `[TTS-Exe] Error at chunk ${i+1}: ${errorMsg}`);
                        throw new Error(errorMsg);
                    }
                    sendToRenderer('tools-log', `[TTS-Exe] Chunk ${i+1} failed. Retrying (${r+1}/${retries})...`);
                    await new Promise(res => setTimeout(res, 1000));
                }
            }
        };
        await runWithRetry();
        chunkFiles.push(chunkOutputPath);
    }
    
    if (chunkFiles.length === 1) {
        require('fs').renameSync(chunkFiles[0], outputPath);
        const chunkSubPath = require('path').join(tmpDir, `${baseName}_chunk_0.vtt`);
        if (require('fs').existsSync(chunkSubPath)) {
            require('fs').renameSync(chunkSubPath, subPath);
        }
        return { audio: outputPath, sub: subPath };
    }
    
    return new Promise((resolve, reject) => {
        const listFile = require('path').join(tmpDir, `${baseName}_list.txt`);
        const listContent = chunkFiles.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n');
        require('fs').writeFileSync(listFile, listContent);
        
        const ffmpegArgs = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outputPath];
        
        require('child_process').execFile(binaries.ffmpeg, ffmpegArgs, (error) => {
            if (error) return reject(new Error('Lỗi ghép audio: ' + error.message));
            
            try {
                require('fs').unlinkSync(listFile);
                chunkFiles.forEach(f => {
                    if (require('fs').existsSync(f)) require('fs').unlinkSync(f);
                    const subF = f.replace('.mp3', '.vtt');
                    if (require('fs').existsSync(subF)) require('fs').unlinkSync(subF);
                });
            } catch (e) {}
            
            resolve({ audio: outputPath, sub: subPath });
        });
    });
}

let pdfApiProcess = null;
let currentPdfSender = null;
let currentAbortController = null;

const downloadAndExtractZip = async (url, destDir, zipPath, progressMsgPrefix, sender) => {
    return new Promise(async (resolve, reject) => {
        try {
            const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);

            const total = parseInt(res.headers.get('content-length'), 10) || 0;
            let downloaded = 0;
            let lastPercent = 0;

            if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
            const fileStream = fs.createWriteStream(zipPath);
            res.body.on('data', (chunk) => {
                downloaded += chunk.length;
                if (total) {
                    const percent = Math.floor((downloaded / total) * 100);
                    if (percent > lastPercent) {
                        lastPercent = percent;
                        if (percent % 5 === 0 || percent === 100) {
                            if (sender) sender.send('pdf-analysis-progress', `${progressMsgPrefix}... ${percent}%`);
                        }
                    }
                }
            });

            res.body.pipe(fileStream);

            fileStream.on('finish', () => {
                fileStream.close();
                if (sender) sender.send('pdf-analysis-progress', '�?ang giải nén dữ liệu (Vui lòng đợi vài phút)...');


                const { exec } = require('child_process');
                const isWin = process.platform === 'win32';
                let extractCmd = isWin
                    ? `powershell -command "Expand-Archive -Force -Path '${zipPath}' -DestinationPath '${destDir}'"`
                    : `unzip -o '${zipPath}' -d '${destDir}'`;

                exec(extractCmd, (error) => {
                    try { fs.unlinkSync(zipPath); } catch (e) { } // D�?n rác
                    if (error) {
                        return reject(new Error('Lỗi giải nén: ' + error.message));
                    }
                    resolve();
                });
            });

            fileStream.on('error', (err) => {
                try { fs.unlinkSync(zipPath); } catch (e) { }
                reject(err);
            });

        } catch (err) {
            try { fs.unlinkSync(zipPath); } catch (e) { }
            reject(err);
        }
    });
};

const getMinerUModelPath = () => {
    return path.join(app.getPath('userData'), 'models', 'models--opendatalab--MinerU2.5-Pro-2604-1.2B', 'snapshots', 'd3f5e08d073c21466bbabe21c71bb1e9c2e595da');
};

ipcMain.handle('check-mineru-model', async () => {
    const configPath = path.join(getMinerUModelPath(), 'config.json');
    return fs.existsSync(configPath);
});

ipcMain.handle('setup-mineru-model', async (event) => {
    return new Promise(async (resolve, reject) => {
        const modelPath = getMinerUModelPath();
        const configPath = path.join(modelPath, 'config.json');

        if (fs.existsSync(configPath)) {
            event.sender.send('pdf-analysis-progress', 'Mô hình AI đã sẵn sàng.');
            resolve();
            return;
        }



        event.sender.send('pdf-analysis-progress', '�?ang kết nối để tải mô hình AI...');
        const modelsDir = path.join(app.getPath('userData'), 'models');
        const zipFile = path.join(modelsDir, 'model.zip');
        const url = 'https://cdn1.type.vn/assets/models--opendatalab--MinerU2.5-Pro-2604-1.2B.zip';

        try {
            await downloadAndExtractZip(url, modelsDir, zipFile, '�?ang tải Mô hình AI (~1.7GB)', event.sender);
            event.sender.send('pdf-analysis-progress', 'Mô hình AI đã sẵn sàng.');
            resolve();
        } catch (e) {
            reject(new Error(`Tải model thất bại: ${e.message}`));
        }
    });
});

ipcMain.handle('cancel-pdf-analysis', async () => {
    if (currentAbortController) {
        currentAbortController.abort();
        currentAbortController = null;
    }
    const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
    try {
        await fetch('http://127.0.0.1:48921/cancel', { method: 'POST' });
    } catch (e) { }
});

ipcMain.handle('download-temp-pdf', async (event, url) => {
    return new Promise(async (resolve, reject) => {
        try {
            const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
            const res = await fetch(url);
            if (!res.ok) throw new Error(`Lỗi tải file: HTTP ${res.status}`);

            const tempDir = app.getPath('temp');
            const tempFile = path.join(tempDir, `temp_mineru_${Date.now()}.pdf`);
            const fileStream = fs.createWriteStream(tempFile);

            res.body.pipe(fileStream);
            fileStream.on('finish', () => {
                fileStream.close();
                resolve(tempFile);
            });
            fileStream.on('error', (err) => {
                try { fs.unlinkSync(tempFile); } catch (e) { }
                reject(err);
            });
        } catch (e) {
            reject(e.message);
        }
    });
});

ipcMain.handle('run-pdf-analysis', async (event, filePath) => {
    return new Promise(async (resolve, reject) => {
        currentPdfSender = event.sender;
        currentPdfSender.send('pdf-analysis-progress', '�?ang kiểm tra API AI cục bộ...');

        currentAbortController = new AbortController();
        const signal = currentAbortController.signal;

        // Hàm g�?i API
        const fetchApi = async (url, body = null) => {
            const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
            try {
                const res = await fetch(`http://127.0.0.1:48921${url}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: body ? JSON.stringify(body) : null,
                    timeout: 0, // No timeout cho việc analyze
                    signal
                });
                if (!res.ok) throw new Error(await res.text());
                return await res.json();
            } catch (err) {
                if (err.name === 'AbortError') throw new Error('cancelled');
                throw err;
            }
        };

        // Hàm kiểm tra và khởi động server nếu cần
        const ensureApiRunning = async () => {
            try {
                // Thử kết nối
                const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
                await fetch('http://127.0.0.1:48921/openapi.json', { timeout: 1000 });

                if (!pdfApiProcess) {
                    // Nếu server đang chạy nhưng không phải do instance hiện tại tạo ra -> �?ây là process zombie (thư�?ng do nodemon khởi động lại).
                    // Process này sẽ bị kẹt stdout khiến progress không hiển thị trên UI. Phải kill nó đi để tạo lại!
                    console.log("[PDF] Phát hiện zombie process, đang tiến hành kill...");
                    if (currentPdfSender) currentPdfSender.send('pdf-analysis-progress', '�?ang d�?n dẹp tiến trình cũ...');

                    const { execSync } = require('child_process');
                    try {
                        if (process.platform === 'win32') {
                            execSync(`FOR /F "tokens=5" %P IN ('netstat -ano ^| findstr :48921') DO taskkill /F /PID %P`);
                        } else {
                            execSync(`lsof -i :48921 -t | xargs kill -9`);
                        }
                    } catch (e) { } // B�? qua lỗi nếu không tìm thấy

                    await new Promise(r => setTimeout(r, 1000));
                    throw new Error("Killed zombie process");
                }

                return true;
            } catch (e) {
                // Chưa chạy -> Start
                if (currentPdfSender) currentPdfSender.send('pdf-analysis-progress', '�?ang khởi động mô hình AI...');

                const getMinerUExecutableInfoAsync = async () => {
                    const isWin = process.platform === 'win32';
                    const exeName = isWin ? 'mineru_api.exe' : 'mineru_api';

                    // 1. Kiểm tra file trong resources (trư�?ng hợp app đóng gói có nhúng sẵn)
                    const exePath = path.join(__dirname, '..', 'bin', exeName);
                    if (fs.existsSync(exePath)) {
                        return { cmd: exePath, args: [], cwd: path.dirname(exePath) };
                    }

                    // 2. Kiểm tra trong userData (app tải v�?)
                    const mineruDir = path.join(app.getPath('userData'), 'mineru_api_bin');
                    const downloadedExe = path.join(mineruDir, exeName);
                    if (fs.existsSync(downloadedExe)) {
                        return { cmd: downloadedExe, args: [], cwd: mineruDir };
                    }

                    // 3. Nếu đang chạy DEV mode với pdf.py, trả v�? luôn để dev
                    const basePath = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
                    const scriptPath = path.join(basePath, 'scripts', 'pdf.py');
                    if (!app.isPackaged && fs.existsSync(scriptPath)) {
                        return { cmd: 'python', args: ['-u', scriptPath], cwd: path.dirname(scriptPath) };
                    }

                    // 4. Nếu không có ở bất kì đâu, tiến hành TẢI VỀ
                    if (currentPdfSender) currentPdfSender.send('pdf-analysis-progress', '�?ang tải tệp Engine AI (Chỉ tải 1 lần đầu tiên)... 0%');

                    const zipUrl = isWin ? 'https://cdn1.type.vn/assets/mineru_api_win.zip' : 'https://cdn1.type.vn/assets/mineru_api_mac.zip';
                    const zipPath = path.join(app.getPath('userData'), 'mineru_api.zip');

                    try {
                        await downloadAndExtractZip(zipUrl, mineruDir, zipPath, '�?ang tải tệp Engine AI (~3.3GB)', currentPdfSender);
                        if (!isWin) {
                            try { fs.chmodSync(downloadedExe, '755'); } catch (e) { }
                        }
                        return { cmd: downloadedExe, args: [], cwd: mineruDir };
                    } catch (err) {
                        throw new Error('Lỗi tải tệp Engine: ' + err.message);
                    }
                };

                const exeInfo = await getMinerUExecutableInfoAsync();
                pdfApiProcess = spawn(exeInfo.cmd, exeInfo.args, {
                    cwd: exeInfo.cwd,
                    env: { ...process.env, PYTHONIOENCODING: 'utf8', MINERU_MODEL_PATH: getMinerUModelPath() }
                });

                pdfApiProcess.stdout.on('data', (data) => {
                    const lines = data.toString('utf8');
                    // Forward print() tới UI
                    if (lines.trim() && currentPdfSender) {
                        currentPdfSender.send('pdf-analysis-progress', lines.trim());
                    }
                });

                pdfApiProcess.stderr.on('data', (data) => {
                    const errLine = data.toString('utf8');
                    if (errLine.includes('%') || errLine.includes('it/s')) {
                        // Tách bằng \r hoặc \n để lấy dòng trạng thái cuối cùng
                        const parts = errLine.split(/[\r\n]+/);
                        let lastPart = parts[parts.length - 1].trim();
                        if (!lastPart && parts.length > 1) {
                            lastPart = parts[parts.length - 2].trim();
                        }
                        if (lastPart && currentPdfSender) {
                            currentPdfSender.send('pdf-analysis-progress', lastPart);
                        }
                    } else {
                        console.error("Lỗi từ pdf API:", errLine);
                    }
                });

                // Ch�? server boot (tối đa 30 giây vì import torch/transformers khá nặng)
                let isReady = false;
                for (let i = 0; i < 30; i++) {
                    await new Promise(r => setTimeout(r, 1000));
                    try {
                        const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
                        await fetch('http://127.0.0.1:48921/openapi.json', { timeout: 1000 });
                        isReady = true;
                        break;
                    } catch (e) { }
                }

                if (!isReady) {
                    throw new Error("Không thể kết nối đến AI Server, vui lòng thử lại!");
                }

                return true;
            }
        };

        try {
            await ensureApiRunning();

            event.sender.send('pdf-analysis-progress', '�?ang nạp AI Model vào bộ nhớ (lần đầu có thể mất vài phút)...');
            await fetchApi('/load_model');

            event.sender.send('pdf-analysis-progress', 'Bắt đầu phân tích PDF...');
            const result = await fetchApi('/analyze', { file_path: filePath });

            resolve(result.data);
        } catch (error) {
            console.error("Lỗi chạy pdf API:", error);
            reject(error.message || error);
        }
    });
});

ipcMain.handle('run-pdf-analysis-openai', async (event, filePath, configData) => {
    try {
        const fs = require('fs');
        const { OpenAI } = require('openai');

        if (event.sender) {
            event.sender.send('pdf-analysis-progress', '�?ang đ�?c nội dung file PDF...');
        }

        const dataBuffer = fs.readFileSync(filePath);
        const pdfBase64 = dataBuffer.toString('base64');

        if (event.sender) {
            event.sender.send('pdf-analysis-progress', '?ang gửi trực tiếp file PDF lên hệ thống AI...');
        }

        console.log("RECEIVED configData:", { url: configData?.url || '', hasKey: !!configData?.key });

        const pdfSystemPrompt = "You are a helpful assistant. Extract and format the content from the provided PDF document into a structured JSON array representing sections or paragraphs. Output ONLY valid JSON array. Do not include markdown tags like ```json";
        const pdfUserPrompt = "Please analyze this document and return a JSON array of strings containing the text chunks/paragraphs.";
        const isAnthropicDirect = /^(https?:\/\/)?api\.anthropic\.com(\/|$)/i.test((configData?.url || '').trim());

        let resultText = '';
        if (isAnthropicDirect) {
            // API gốc Anthropic: gửi PDF dạng block "document" tới /v1/messages
            const anthropicModel = (configData?.model && String(configData.model).toLowerCase().includes('claude'))
                ? configData.model
                : 'claude-sonnet-4-5';
            const res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': configData?.key || '',
                    'anthropic-version': '2023-06-01'
                },
                body: JSON.stringify({
                    model: anthropicModel,
                    max_tokens: 16000,
                    system: pdfSystemPrompt,
                    messages: [{
                        role: 'user',
                        content: [
                            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
                            { type: 'text', text: pdfUserPrompt }
                        ]
                    }]
                })
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error((data && data.error && data.error.message) || `Anthropic HTTP Error: ${res.status}`);
            }
            resultText = (Array.isArray(data.content) ? data.content.filter(c => c && c.type === 'text').map(c => c.text || '').join('') : '').trim();
        } else {
        // Chuẩn hoá Base URL như renderer (GenaiService.resolveApiBase): đã có đoạn phiên bản (/v1, /v3, /v4, /v1beta/openai...) thì giữ nguyên, chưa có thì gắn /v1
        let pdfBaseUrl = String(configData?.url || '').trim();
        if (pdfBaseUrl && !/^https?:\/\//i.test(pdfBaseUrl)) pdfBaseUrl = 'https://' + pdfBaseUrl;
        pdfBaseUrl = pdfBaseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
        try {
            const segs = new URL(pdfBaseUrl).pathname.split('/').filter(Boolean);
            if (!segs.some(seg => /^v\d+[a-z0-9.]*$/i.test(seg))) pdfBaseUrl = `${pdfBaseUrl}/v1`;
        } catch (e) { /* để OpenAI SDK tự báo lỗi URL */ }
        const openai = new OpenAI({
            apiKey: configData?.key || '',
            baseURL: pdfBaseUrl,
        });

        const completion = await openai.chat.completions.create({
            model: "gemini-3.5-flash",
            messages: [
                { role: "system", content: "You are a helpful assistant. Extract and format the content from the provided PDF document into a structured JSON array representing sections or paragraphs. Output ONLY valid JSON array. Do not include markdown tags like ```json" },
                {
                    role: "user",
                    content: [
                        { type: "text", text: "Please analyze this document and return a JSON array of strings containing the text chunks/paragraphs." },
                        { type: "image_url", image_url: { url: `data:application/pdf;base64,${pdfBase64}` } }
                    ]
                }
            ],
        });

        resultText = completion.choices[0].message.content.trim();
        }

        if (event.sender) {
            event.sender.send('pdf-analysis-progress', 'Hoàn tất phân tích AI!');
        }

        try {
            // Loại b? markdown code block nếu có
            let cleanJson = resultText;
            if (cleanJson.startsWith('```json')) {
                cleanJson = cleanJson.substring(7);
            }
            if (cleanJson.endsWith('```')) {
                cleanJson = cleanJson.substring(0, cleanJson.length - 3);
            }
            // Parse rồi stringify lại để đảm bảo là chuỗi JSON hợp lệ, vì API upload bắt buộc là string
            return JSON.stringify(JSON.parse(cleanJson.trim()));
        } catch (e) {
            return JSON.stringify({ raw_text: resultText }); // Fallback nếu không phải JSON, chuyển thành chuỗi JSON
        }
    } catch (error) {
        console.error("Lỗi phân tích PDF bằng OpenAI:", error);
        throw error;
    }
});

// Lắng nghe sự kiện 'select-local-file' từ Renderer process
// Lắng nghe sự kiện 'select-local-file' từ Renderer process
ipcMain.handle('select-local-file', async (event, { filePath, customDir }) => {
    try {
        if (!filePath) return '';
        let cleanPath = filePath.replace(/^file:\/\//i, '');
        try { cleanPath = decodeURIComponent(cleanPath); } catch (e) {}
        cleanPath = path.normalize(cleanPath);

        if (!fs.existsSync(cleanPath)) {
            return `file://${cleanPath}`;
        }

        const ext = path.extname(cleanPath).toLowerCase();
        const isVideo = ['.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.wmv', '.m4v'].includes(ext);
        const stat = fs.statSync(cleanPath);

        // Với file video hoặc file lớn hơn 50MB, KHÔNG copy để tránh đóng băng ứng dụng và tốn dung lượng ổ đĩa
        if (isVideo || stat.size > 50 * 1024 * 1024) {
            return `file://${path.resolve(cleanPath)}`;
        }

        const fileName = path.basename(cleanPath);
        const docPath = app.getPath("documents");
        const dataDir = path.join(docPath, "ai.type", "data");

        // Nếu file đã nằm trong thư mục data của app rồi thì không cần copy
        if (cleanPath.startsWith(path.normalize(dataDir))) {
            return `file://${path.resolve(cleanPath)}`;
        }

        const uniqueFileName = `${Date.now()}_${fileName}`;
        let destinationPath;
        if (customDir) {
            const saveDir = path.join(dataDir, customDir);
            if (!fs.existsSync(saveDir)) {
                fs.mkdirSync(saveDir, { recursive: true });
            }
            destinationPath = path.join(saveDir, uniqueFileName);
        } else {
            destinationPath = path.join(uploadsDir, uniqueFileName);
        }

        // Copy file bất đồng bộ (Non-blocking async)
        await fs.promises.copyFile(cleanPath, destinationPath);
        return `file://${path.resolve(destinationPath)}`;
    } catch (error) {
        console.error('Error selecting file:', error);
        return `file://${filePath}`;
    }
});

// 1. Hàm tạo Audio - Lưu vào Documents/ai.type/data/tts/...
ipcMain.handle("tts-generate", async (event, payload) => {
    try {
        const { text, voice, rate, pitch, filename, username } = payload;

        // Format Rate: 1.2 -> "+20%", 0.8 -> "-20%"
        const rateVal = Math.round(((rate || 1) - 1) * 100);
        const formattedRate = rateVal >= 0 ? `+${rateVal}%` : `${rateVal}%`;

        // Format Pitch: 5 -> "+5Hz", -10 -> "-10Hz"
        // Quan tr�?ng: Dấu trừ của số âm sẽ tự xuất hiện khi chuyển thành chuỗi
        const formattedPitch = pitch >= 0 ? `+${pitch}Hz` : `${pitch}Hz`;

        const documentsPath = app.getPath("documents");
        const saveDir = path.join(
            documentsPath,
            "ai.type",
            "data",
            "tts",
            username || "anonymous",
        );

        if (!fs.existsSync(saveDir)) {
            fs.mkdirSync(saveDir, { recursive: true });
        }

        const filePath = path.join(
            saveDir,
            filename.endsWith(".mp3") ? filename : `${filename}.mp3`,
        );

        // Tạo thêm đư�?ng dẫn cho file phụ đ�? (cùng tên, khác đuôi)
        const subPath = path.join(
            saveDir,
            filename.endsWith(".mp3") ? filename.replace('.mp3', '.vtt') : `${filename}.vtt`
        );

        // [THAY �?ỔI]: Truy�?n biến đã format vào đây
        // await generateEdgeAudioByExe(text, voice, filePath, formattedRate, formattedPitch);
        await generateEdgeAudioByExe(text, voice, filePath, subPath, formattedRate, formattedPitch);

        if (fs.existsSync(filePath)) {
            return {
                success: true,
                url: `file://${filePath}`,
                filePath: filePath,
            };
        } else {
            return { success: false, error: "File chưa được tạo ra." };
        }
    } catch (error) {
        console.error("TTS Error:", error);
        return { success: false, error: error.message };
    }
});

// 2. Hàm đ�?c file - Cập nhật logic fallback (phòng h�?)
ipcMain.handle("check-local-file-exists", async (event, payload) => {
    try {
        const { path: filePath, filename, username, targetUuid } = payload;
        let targetPath = filePath;

        if (targetPath) {
            if (targetPath.startsWith('file://')) {
                try {
                    const url = require('url');
                    targetPath = url.fileURLToPath(targetPath);
                } catch (e) {
                    if (targetPath.startsWith('file:///')) {
                        targetPath = process.platform === 'win32' ? targetPath.slice(8) : targetPath.slice(7);
                    } else {
                        targetPath = targetPath.slice(7);
                    }
                }
            }
            try {
                targetPath = decodeURIComponent(targetPath);
            } catch (e) { }
        }

        // Nếu filepath chỉ là tên file (basename) thì targetPath (absolute) ban đầu không tồn tại (sẽ failed fs.existsSync).
        // Ta cần reset targetPath v�? rỗng nếu nó không phải là absolute path để chạy logic dự phòng bên dưới.
        if (targetPath && !path.isAbsolute(targetPath)) {
            targetPath = null;
        }

        if (!targetPath && filename) {
            const documentsPath = app.getPath("documents");
            const userFolder = path.join(documentsPath, "ai.type", "data", "tts", username || "anonymous");

            // TH1: Tìm trong thư mục dự án hiện tại (targetUuid) - Hỗ trợ Import Project
            if (targetUuid) {
                const projectPath = path.join(userFolder, targetUuid, filename);
                if (fs.existsSync(projectPath)) {
                    targetPath = projectPath;
                }
            }

            // TH2: Tìm trong thư mục global (TTS cache chung)
            if (!targetPath) {
                targetPath = path.join(userFolder, filename);
            }
        }

        const exists = !!(targetPath && fs.existsSync(targetPath));
        console.log(`[IPC check-local-file-exists] filePath: "${filePath}", filename: "${filename}", computed targetPath: "${targetPath}", exists: ${exists}`);

        if (exists) {
            return { exists: true, path: targetPath };
        } else {
            return { exists: false };
        }
    } catch (error) {
        console.error("[IPC check-local-file-exists] Error:", error);
        return { exists: false, error: error.message };
    }
});


ipcMain.handle("get-app-version", async () => {
    return version;
});

ipcMain.handle("system:get-specs", async () => {
    try {
        const totalMemBytes = os.totalmem();
        const freeMemBytes = os.freemem();
        const ramTotalGb = Math.round(totalMemBytes / (1024 * 1024 * 1024));
        const ramUsedGb = ((totalMemBytes - freeMemBytes) / (1024 * 1024 * 1024)).toFixed(1);
        const cpus = os.cpus();
        const cpuCores = cpus ? cpus.length : 8;

        let idle = 0;
        let total = 0;
        if (cpus && cpus.length > 0) {
            for (const cpu of cpus) {
                for (const type in cpu.times) {
                    total += cpu.times[type];
                }
                idle += cpu.times.idle;
            }
        }
        const cpuUsage = total > 0 ? Math.round(((total - idle) / total) * 100) : 15;

        return {
            cpuCores,
            cpuUsage: Math.max(5, Math.min(99, cpuUsage)),
            ramUsedGb,
            ramTotalGb
        };
    } catch (e) {
        return { cpuCores: 8, cpuUsage: 14, ramUsedGb: '12.8', ramTotalGb: 64 };
    }
});

ipcMain.on("app:relaunch", () => {
    // Dọn biến môi trường Electron tự tiêm trên Linux (đặc biệt CHROME_DESKTOP) trước khi relaunch
    // để tránh zygote bị crash trap int3 khiến WebTool (<webview>) treo xám sau khi khởi động lại.
    if (process.platform === "linux") {
        if (process.env.ORIGINAL_XDG_CURRENT_DESKTOP) {
            process.env.XDG_CURRENT_DESKTOP = process.env.ORIGINAL_XDG_CURRENT_DESKTOP;
            delete process.env.ORIGINAL_XDG_CURRENT_DESKTOP;
        }
        delete process.env.CHROME_DESKTOP;
        delete process.env.GDK_BACKEND;
        delete process.env.NO_AT_BRIDGE;
        delete process.env.GIO_LAUNCHED_DESKTOP_FILE_PID;
        delete process.env.ELECTRON_RUN_AS_NODE;
    }
    // Thiết lập ứng dụng sẽ mở lại sau khi đóng
    app.relaunch();
    // Thoát ứng dụng hiện tại ngay lập tức
    app.exit(0);
});

ipcMain.handle("read-file-base64", async (event, args) => {
    let { filePath } = args || {};
    try {
        if (!filePath) return { success: false, error: "Empty filePath" };
        if (filePath.startsWith('media://')) filePath = decodeURIComponent(filePath.substring(8));
        else if (filePath.startsWith('file://')) filePath = decodeURIComponent(filePath.substring(7));
        if (filePath.match(/^\/[a-zA-Z]:[\\/]/)) filePath = filePath.substring(1);

        let targetPath = filePath;
        if (!fs.existsSync(targetPath)) {
            const candidate1 = path.join(__dirname, '..', '..', filePath);
            const candidate2 = path.join(process.cwd(), filePath);
            if (fs.existsSync(candidate1)) targetPath = candidate1;
            else if (fs.existsSync(candidate2)) targetPath = candidate2;
            else targetPath = resolveVideoAssetPath(filePath);
        }

        if (!fs.existsSync(targetPath)) {
            return { success: false, error: "File not found: " + filePath };
        }
        const fileBuffer = fs.readFileSync(targetPath);
        const base64 = fileBuffer.toString("base64");
        const ext = path.extname(targetPath).toLowerCase();
        let mime = "image/jpeg";
        if (ext === '.png') mime = "image/png";
        else if (ext === '.svg') mime = "image/svg+xml";
        else if (ext === '.webp') mime = "image/webp";
        else if (ext === '.mp4') mime = "video/mp4";
        else if (ext === '.mp3') mime = "audio/mpeg";
        else if (ext === '.wav') mime = "audio/wav";
        else if (ext === '.m4a') mime = "audio/mp4";
        else if (ext === '.ogg') mime = "audio/ogg";

        return { success: true, base64: base64, dataUrl: `data:${mime};base64,${base64}` };
    } catch (e) {
        console.error(e);
        return { success: false, error: e.message };
    }
});

// Tải tệp media/video từ URL HTTP(S) trực tiếp ở tiến trình chính (bỏ qua giới hạn CORS + hỗ trợ tải đa luồng Range tăng tốc CDN Trung Quốc như Aliyun OSS / UFileOS)
ipcMain.handle("download-url-base64", async (event, payload) => {
    const rawUrl = typeof payload === "string" ? payload : String(payload?.url || "");
    const targetUrl = rawUrl.trim();
    const timeoutMs = Math.max(30000, Math.min(360000, Number(payload?.timeoutMs) || 240000));
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        return { success: false, error: "URL không hợp lệ (chỉ hỗ trợ HTTP/HTTPS)." };
    }

    const fetchFn = typeof net !== "undefined" && typeof net.fetch === "function"
        ? net.fetch.bind(net)
        : fetch;

    let lastProgressAt = 0;
    const emitProgress = (downloadedBytes, totalBytes, force = false) => {
        const now = Date.now();
        if (!force && now - lastProgressAt < 350) return;
        lastProgressAt = now;
        try {
            if (event?.sender && !event.sender.isDestroyed()) {
                event.sender.send("video-download-progress", {
                    url: targetUrl,
                    downloadedBytes,
                    totalBytes: totalBytes || 0,
                });
            }
        } catch { /* ignore */ }
    };

    const readStreamToBuffer = async (res, onChunk) => {
        if (!res.body || typeof res.body.getReader !== "function") {
            const arrBuf = await res.arrayBuffer();
            const buf = Buffer.from(arrBuf);
            if (onChunk && buf.length) onChunk(buf.length);
            return buf;
        }
        const reader = res.body.getReader();
        const chunks = [];
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                    const chunkBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                    chunks.push(chunkBuf);
                    if (onChunk) onChunk(chunkBuf.length);
                }
            }
        } finally {
            try { reader.releaseLock(); } catch { /* ignore */ }
        }
        return Buffer.concat(chunks);
    };

    // Thăm dò kích thước & hỗ trợ Range bằng GET Range: bytes=0-0 (tương thích 100% với Aliyun OSS presigned URL, vốn từ chối HEAD)
    const probeRangeSupport = async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        try {
            const res = await fetchFn(targetUrl, {
                method: "GET",
                headers: { Range: "bytes=0-0" },
                redirect: "follow",
                signal: ctrl.signal,
            });
            const contentType = res.headers?.get?.("content-type") || "application/octet-stream";
            if (res.status === 206) {
                const contentRange = res.headers?.get?.("content-range") || "";
                const m = contentRange.match(/\/(\d+)\s*$/);
                const totalSize = m ? parseInt(m[1], 10) : 0;
                try { await res.arrayBuffer(); } catch { /* drain */ }
                return { supportsRange: totalSize > 0, totalSize, contentType };
            }
            if (res.ok) {
                // Server bỏ qua Range và trả thẳng toàn bộ file -> đọc luôn không gọi lại
                const totalHeader = parseInt(res.headers?.get?.("content-length") || "0", 10) || 0;
                let downloaded = 0;
                const fullBuf = await readStreamToBuffer(res, (n) => {
                    downloaded += n;
                    emitProgress(downloaded, totalHeader);
                });
                emitProgress(fullBuf.length, totalHeader || fullBuf.length, true);
                return { supportsRange: false, fullBuf, contentType };
            }
            return { supportsRange: false, totalSize: 0, contentType };
        } catch {
            return { supportsRange: false, totalSize: 0, contentType: "application/octet-stream" };
        } finally {
            clearTimeout(timer);
        }
    };

    const downloadRangeChunk = async (start, end, onBytes) => {
        const expectedLen = end - start + 1;
        let lastErr = "";
        for (let attempt = 1; attempt <= 3; attempt++) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, 120000));
            let reported = 0;
            try {
                const res = await fetchFn(targetUrl, {
                    method: "GET",
                    headers: { Range: `bytes=${start}-${end}` },
                    redirect: "follow",
                    signal: ctrl.signal,
                });
                if (res.status !== 206 && !res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }
                const buf = await readStreamToBuffer(res, (n) => {
                    reported += n;
                    if (onBytes) onBytes(n);
                });
                if (buf.length !== expectedLen) {
                    throw new Error(`Chunk length mismatch: ${buf.length} != ${expectedLen}`);
                }
                return buf;
            } catch (err) {
                if (reported > 0 && onBytes) onBytes(-reported);
                lastErr = err?.message || String(err);
                if (attempt < 3) {
                    await new Promise((r) => setTimeout(r, 1200 * attempt));
                }
            } finally {
                clearTimeout(timer);
            }
        }
        throw new Error(`Lỗi tải phân đoạn ${start}-${end}: ${lastErr}`);
    };

    const doSingleStreamFetch = async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetchFn(targetUrl, {
                method: "GET",
                redirect: "follow",
                signal: controller.signal,
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status} ${res.statusText || ""}`.trim());
            }
            const totalHeader = parseInt(res.headers?.get?.("content-length") || "0", 10) || 0;
            let downloaded = 0;
            const buf = await readStreamToBuffer(res, (n) => {
                downloaded += n;
                emitProgress(downloaded, totalHeader);
            });
            if (!buf.length) {
                throw new Error("Tệp tải về rỗng (0 bytes).");
            }
            emitProgress(buf.length, totalHeader || buf.length, true);
            return {
                success: true,
                base64: buf.toString("base64"),
                contentType: res.headers?.get?.("content-type") || "application/octet-stream",
                size: buf.length,
            };
        } finally {
            clearTimeout(timer);
        }
    };

    try {
        const probe = await probeRangeSupport();
        if (probe.fullBuf && probe.fullBuf.length > 0) {
            return {
                success: true,
                base64: probe.fullBuf.toString("base64"),
                contentType: probe.contentType,
                size: probe.fullBuf.length,
            };
        }

        // Tải song song 6 luồng Range cho tệp > 1.5 MB (tăng tốc gấp 4-6 lần trên CDN Trung Quốc)
        if (probe.supportsRange && probe.totalSize > 1.5 * 1024 * 1024 && probe.totalSize <= 250 * 1024 * 1024) {
            const totalSize = probe.totalSize;
            const concurrency = 6;
            const chunkSize = Math.ceil(totalSize / concurrency);
            const ranges = [];
            for (let start = 0; start < totalSize; start += chunkSize) {
                ranges.push([start, Math.min(totalSize - 1, start + chunkSize - 1)]);
            }
            let downloadedBytes = 0;
            emitProgress(0, totalSize, true);
            try {
                const buffers = await Promise.all(
                    ranges.map(([start, end]) =>
                        downloadRangeChunk(start, end, (delta) => {
                            downloadedBytes = Math.max(0, downloadedBytes + delta);
                            emitProgress(downloadedBytes, totalSize);
                        })
                    )
                );
                const merged = Buffer.concat(buffers);
                emitProgress(merged.length, totalSize, true);
                return {
                    success: true,
                    base64: merged.toString("base64"),
                    contentType: probe.contentType,
                    size: merged.length,
                };
            } catch (rangeErr) {
                console.warn("[download-url-base64] Tải đa luồng Range thất bại, lùi về tải đơn luồng:", rangeErr?.message || rangeErr);
            }
        }
    } catch { /* fallback single stream */ }

    const maxAttempts = 3;
    let lastError = "";
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await doSingleStreamFetch();
        } catch (err) {
            lastError = err?.message || String(err);
            console.warn(`[download-url-base64] Lần thử ${attempt}/${maxAttempts} thất bại (${targetUrl}):`, lastError);
            if (attempt < maxAttempts) {
                await new Promise((r) => setTimeout(r, 1500 * attempt));
            }
        }
    }
    console.error("[download-url-base64] Tải URL thất bại sau tất cả các lần thử:", targetUrl, lastError);
    return { success: false, error: lastError || "Không thể tải tệp từ URL." };
});

ipcMain.handle("read-text-file", async (event, args) => {
    const { filePath } = args;
    try {
        if (!fs.existsSync(filePath)) {
            return { success: false, error: "File not found: " + filePath };
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        return { success: true, content: content };
    } catch (e) {
        console.error(e);
        return { success: false, error: e.message };
    }
});

// ==================== CUSTOM VIDEO FRAMES (SVG Upload) ====================
const CUSTOM_FRAMES_DIR = path.join(app.getPath("userData"), "custom_frames");
if (!fs.existsSync(CUSTOM_FRAMES_DIR)) fs.mkdirSync(CUSTOM_FRAMES_DIR, { recursive: true });

function sanitizeCustomFrameId(raw) {
    return String(raw || "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "_")
        .replace(/_+/g, "_")
        .slice(0, 60) || "frame";
}

ipcMain.handle("save-custom-frame", async (event, payload) => {
    try {
        const { name, quad, canvasWidth, canvasHeight, aspectRatio, bgJpegBase64, maskPngBase64, thumbJpegBase64 } = payload || {};
        if (!name || !quad || !canvasWidth || !canvasHeight) {
            return { success: false, error: "Thiếu metadata khung (name/quad/canvas)" };
        }
        if (!bgJpegBase64 || !maskPngBase64) {
            return { success: false, error: "Thiếu dữ liệu ảnh bg/mask" };
        }
        const baseId = "custom_" + sanitizeCustomFrameId(name);
        let frameId = baseId;
        let counter = 1;
        while (fs.existsSync(path.join(CUSTOM_FRAMES_DIR, frameId + "_bg.jpg"))) {
            counter += 1;
            frameId = baseId + "_" + counter;
        }

        const writeB64 = (fileName, b64) => fs.writeFileSync(path.join(CUSTOM_FRAMES_DIR, fileName), Buffer.from(b64, "base64"));
        writeB64(frameId + "_bg.jpg", bgJpegBase64);
        writeB64(frameId + "_mask.png", maskPngBase64);
        if (thumbJpegBase64) writeB64(frameId + "_thumb.jpg", thumbJpegBase64);

        const manifest = {
            id: frameId,
            name: String(name).slice(0, 120),
            aspectRatio: aspectRatio === "16:9" ? "16:9" : "9:16",
            bgPath: path.join(CUSTOM_FRAMES_DIR, frameId + "_bg.jpg"),
            maskPath: path.join(CUSTOM_FRAMES_DIR, frameId + "_mask.png"),
            thumbPath: thumbJpegBase64 ? path.join(CUSTOM_FRAMES_DIR, frameId + "_thumb.jpg") : path.join(CUSTOM_FRAMES_DIR, frameId + "_bg.jpg"),
            quad: quad,
            canvasWidth: Math.round(canvasWidth),
            canvasHeight: Math.round(canvasHeight),
            createdAt: new Date().toISOString(),
        };
        fs.writeFileSync(path.join(CUSTOM_FRAMES_DIR, frameId + "_meta.json"), JSON.stringify(manifest, null, 2), "utf-8");
        return { success: true, frame: manifest };
    } catch (e) {
        console.error("[save-custom-frame] Lỗi:", e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle("update-custom-frame-quad", async (event, payload) => {
    try {
        const { frameId, quad, maskPngBase64 } = payload || {};
        if (!frameId || !String(frameId).startsWith("custom_")) {
            return { success: false, error: "ID khung không hợp lệ" };
        }
        const safeId = sanitizeCustomFrameId(frameId);
        const metaPath = path.join(CUSTOM_FRAMES_DIR, safeId + "_meta.json");
        if (!fs.existsSync(metaPath)) {
            return { success: false, error: "Không tìm thấy khung: " + frameId };
        }
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
        if (!quad || !quad.topLeft || !quad.topRight || !quad.bottomRight || !quad.bottomLeft) {
            return { success: false, error: "Thiếu tọa độ 4 góc màn hình" };
        }
        meta.quad = quad;
        meta.updatedAt = new Date().toISOString();
        if (maskPngBase64) {
            const maskPath = path.join(CUSTOM_FRAMES_DIR, safeId + "_mask.png");
            fs.writeFileSync(maskPath, Buffer.from(maskPngBase64, "base64"));
        }
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), "utf-8");
        return { success: true, frame: meta };
    } catch (e) {
        console.error("[update-custom-frame-quad] Lỗi:", e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle("list-custom-frames", async () => {
    try {
        if (!fs.existsSync(CUSTOM_FRAMES_DIR)) return { success: true, frames: [] };
        const frames = [];
        for (const f of fs.readdirSync(CUSTOM_FRAMES_DIR)) {
            if (!f.endsWith("_meta.json")) continue;
            try {
                const meta = JSON.parse(fs.readFileSync(path.join(CUSTOM_FRAMES_DIR, f), "utf-8"));
                if (meta && meta.id && meta.bgPath && fs.existsSync(meta.bgPath)) frames.push(meta);
            } catch (e) { /* bo qua manifest loi */ }
        }
        frames.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        return { success: true, frames: frames };
    } catch (e) {
        console.error("[list-custom-frames] Lỗi:", e);
        return { success: false, error: e.message, frames: [] };
    }
});

ipcMain.handle("delete-custom-frame", async (event, payload) => {
    try {
        const { frameId } = payload || {};
        if (!frameId || !String(frameId).startsWith("custom_")) {
            return { success: false, error: "ID khung không hợp lệ" };
        }
        const safeId = sanitizeCustomFrameId(frameId);
        for (const suffix of ["_bg.jpg", "_mask.png", "_thumb.jpg", "_meta.json"]) {
            const p = path.join(CUSTOM_FRAMES_DIR, safeId + suffix);
            if (fs.existsSync(p)) fs.unlinkSync(p);
        }
        return { success: true };
    } catch (e) {
        console.error("[delete-custom-frame] Lỗi:", e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle("scan-subtitles-in-project", async (_event, payload) => {
    try {
        const { dir } = payload;
        if (!dir || !fs.existsSync(dir)) {
            return { success: false, error: "Directory does not exist" };
        }

        const files = fs.readdirSync(dir);
        let originalSrt = null;
        let viSrt = null;

        for (const file of files) {
            if (file.endsWith('_vi.srt') || file.endsWith('.vi.srt') || file.endsWith('_vie.srt')) {
                viSrt = file;
            } else if (file.endsWith('.srt') && !file.includes('_vi') && !file.includes('.vi')) {
                originalSrt = file;
            }
        }

        return {
            success: true,
            originalSrtFile: originalSrt,
            viSrtFile: viSrt,
            originalContent: originalSrt ? fs.readFileSync(path.join(dir, originalSrt), 'utf-8') : null,
            viContent: viSrt ? fs.readFileSync(path.join(dir, viSrt), 'utf-8') : null
        };
    } catch (e) {
        console.error('[scan-subtitles-in-project] Error:', e);
        return { success: false, error: e.message };
    }
});

function getFlatFontsDir() {
    const flatDir = path.join(os.tmpdir(), "ai_type_all_fonts");
    if (!fs.existsSync(flatDir)) {
        fs.mkdirSync(flatDir, { recursive: true });
    }
    const baseFontsDir = path.join(app ? app.getPath("documents") : path.join(os.homedir(), "Documents"), "ai.type", "fonts");
    if (fs.existsSync(baseFontsDir)) {
        const fontExtensions = ['.ttf', '.otf', '.woff', '.woff2'];
        function scanAndCopy(dir) {
            try {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const entry of entries) {
                    const fullPath = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        scanAndCopy(fullPath);
                    } else if (entry.isFile()) {
                        const ext = path.extname(entry.name).toLowerCase();
                        if (fontExtensions.includes(ext) && !entry.name.startsWith('._')) {
                            const destPath = path.join(flatDir, entry.name);
                            if (!fs.existsSync(destPath)) {
                                try {
                                    fs.copyFileSync(fullPath, destPath);
                                } catch (ce) {}
                            }
                        }
                    }
                }
            } catch (e) {}
        }
        scanAndCopy(baseFontsDir);
    }
    return flatDir;
}

let cachedFontFamilyMap = null;

function getResolvedFontName(requestedFontName) {
    if (!requestedFontName || requestedFontName === 'sans-serif') return 'DejaVu Sans';
    
    // Làm sạch chuỗi
    let clean = String(requestedFontName).split(',')[0].trim().replace(/['"]/g, '');
    if (!clean || clean === 'sans-serif') return 'DejaVu Sans';
    
    const standardFonts = ['DejaVu Sans', 'Arial', 'Montserrat', 'Roboto', 'Inter', 'Oswald', 'Playfair Display', 'Courier New'];
    if (standardFonts.includes(clean)) return clean;
    
    if (!cachedFontFamilyMap) {
        cachedFontFamilyMap = new Map();
        try {
            const flatFontsDir = getFlatFontsDir();
            const { execSync } = require('child_process');
            const out = execSync(`fc-scan --format "%{file}@@@%{family[0]}@@@%{fullname[0]}@@@%{postscriptname[0]}\\n" "${flatFontsDir}"/* 2>/dev/null`, { encoding: 'utf-8', timeout: 5000 });
            const lines = out.split('\n');
            for (const line of lines) {
                if (!line.trim()) continue;
                const parts = line.split('@@@');
                const file = parts[0];
                const family = parts[1] || '';
                const fullname = parts[2] || '';
                const postscriptname = parts[3] || '';
                const baseName = path.basename(file, path.extname(file));
                
                const bestTarget = fullname || family || postscriptname || baseName;
                
                const keys = [
                    baseName,
                    baseName.toLowerCase(),
                    baseName.replace(/[-_]/g, ' '),
                    baseName.replace(/[-_ ]/g, '').toLowerCase(),
                    fullname,
                    fullname.toLowerCase(),
                    family,
                    family.toLowerCase(),
                    postscriptname,
                    postscriptname.toLowerCase()
                ];
                for (const k of keys) {
                    if (k && !cachedFontFamilyMap.has(k)) {
                        cachedFontFamilyMap.set(k, bestTarget);
                    }
                }
            }
        } catch (e) {
            console.error('[getResolvedFontName] error building font map:', e);
        }
    }
    
    const key = clean;
    const lower = clean.toLowerCase();
    const spaceKey = clean.replace(/[-_]/g, ' ').toLowerCase();
    const compactKey = clean.replace(/[-_ ]/g, '').toLowerCase();
    
    if (cachedFontFamilyMap.has(key)) return cachedFontFamilyMap.get(key);
    if (cachedFontFamilyMap.has(lower)) return cachedFontFamilyMap.get(lower);
    if (cachedFontFamilyMap.has(spaceKey)) return cachedFontFamilyMap.get(spaceKey);
    if (cachedFontFamilyMap.has(compactKey)) return cachedFontFamilyMap.get(compactKey);
    
    return clean;
}

function resolveVideoAssetPath(targetPath) {
    if (!targetPath) return '';
    let clean = String(targetPath).trim();
    if (clean.startsWith('media://')) clean = decodeURIComponent(clean.substring(8));
    else if (clean.startsWith('file://')) clean = decodeURIComponent(clean.substring(7));
    if (clean.match(/^\/[a-zA-Z]:[\\/]/)) clean = clean.substring(1);

    if (fs.existsSync(clean)) return clean;

    const baseName = path.basename(clean);
    const relFromSrc = clean.replace(/^[\\/]/, '').replace(/^src[\\/]/, '').replace(/^electron[\\/]/, '').replace(/^fallback[\\/]/, '');

    const candidates = [
        path.join(process.cwd(), clean),
        path.join(__dirname, '..', '..', clean),
        path.join(__dirname, '..', clean),
        path.join(__dirname, clean),
        process.resourcesPath ? path.join(process.resourcesPath, 'assets', 'video_frames', baseName) : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'video_frames', baseName) : null,
        process.resourcesPath ? path.join(process.resourcesPath, relFromSrc) : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'assets', relFromSrc.replace(/^assets[\\/]/, '')) : null,
        path.join(process.cwd(), 'src', 'assets', 'video_frames', baseName),
        path.join(process.cwd(), 'electron', 'fallback', 'assets', 'video_frames', baseName),
        path.join(__dirname, '..', '..', 'src', 'assets', 'video_frames', baseName),
        path.join(__dirname, '..', 'fallback', 'assets', 'video_frames', baseName)
    ].filter(Boolean);

    for (const cand of candidates) {
        if (fs.existsSync(cand)) return cand;
    }
    return clean;
}

const cachedBestH264Encoder = new Map();

function getSafeFfmpegConcurrency() {
    const logicalCores = Math.max(2, (os.cpus() || []).length);
    // Giới hạn <= 50% luồng CPU (tối đa 4 cho encoder, 3 cho filtergraph) để tránh 100% all-core gây quá nhiệt / tắt nguồn
    const encodeThreads = Math.max(2, Math.min(4, Math.floor(logicalCores / 2)));
    const filterThreads = Math.max(1, Math.min(3, Math.floor(logicalCores / 4) || 2));
    return { encodeThreads, filterThreads };
}

function getSafeRenderDimensions(origW, origH, maxLongEdge = 1920) {
    const safeOrigW = Math.max(2, Number(origW) || 1080);
    const safeOrigH = Math.max(2, Number(origH) || 1920);
    const longEdge = Math.max(safeOrigW, safeOrigH);
    const ratio = longEdge > maxLongEdge ? (maxLongEdge / longEdge) : 1;
    const width = Math.max(2, Math.round((safeOrigW * ratio) / 2) * 2);
    const height = Math.max(2, Math.round((safeOrigH * ratio) / 2) * 2);
    return {
        width,
        height,
        scaleX: width / safeOrigW,
        scaleY: height / safeOrigH
    };
}

function detectBestSafeH264Encoder(ffmpegPath) {
    const { encodeThreads } = getSafeFfmpegConcurrency();
    const cpuFallbackArgs = [
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '20',
        '-x264-params', `threads=${encodeThreads}`
    ];

    const cacheKey = `${ffmpegPath}|${encodeThreads}`;
    if (cachedBestH264Encoder.has(cacheKey)) {
        return cachedBestH264Encoder.get(cacheKey);
    }

    let candidates = [];
    if (process.platform === 'darwin') {
        candidates = [
            { name: 'h264_videotoolbox', args: ['-c:v', 'h264_videotoolbox', '-q:v', '65'] }
        ];
    } else if (process.platform === 'win32') {
        candidates = [
            { name: 'h264_nvenc', args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '21', '-rc', 'vbr'] },
            { name: 'h264_qsv', args: ['-c:v', 'h264_qsv', '-global_quality', '22'] },
            { name: 'h264_amf', args: ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '20', '-qp_p', '20'] }
        ];
    } else if (process.platform === 'linux') {
        candidates = [
            { name: 'h264_nvenc', args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '21', '-rc', 'vbr'] }
        ];
    }

    for (const cand of candidates) {
        try {
            const probe = spawnSync(
                ffmpegPath,
                [
                    '-hide_banner', '-loglevel', 'error',
                    '-f', 'lavfi', '-i', 'color=c=black:s=256x256:r=30:d=0.1',
                    ...cand.args,
                    '-pix_fmt', 'yuv420p',
                    '-f', 'null', '-'
                ],
                { timeout: 5000, windowsHide: true }
            );
            if (probe && probe.status === 0) {
                const chosen = { isHardware: true, name: cand.name, args: cand.args, cpuFallbackArgs };
                cachedBestH264Encoder.set(cacheKey, chosen);
                console.log(`[FFmpeg] Kích hoạt GPU hardware encoder: ${cand.name}`);
                return chosen;
            }
        } catch (_) {}
    }

    const fallback = { isHardware: false, name: 'libx264', args: cpuFallbackArgs, cpuFallbackArgs };
    cachedBestH264Encoder.set(cacheKey, fallback);
    console.log(`[FFmpeg] Dùng CPU encoder an toàn nhiệt độ: libx264 (veryfast, threads=${encodeThreads})`);
    return fallback;
}

function spawnFfmpegSafe(ffmpegPath, args, logTag) {
    return new Promise((resolve) => {
        const child = spawn(ffmpegPath, args, {
            stdio: ['ignore', 'ignore', 'pipe'],
            windowsHide: true
        });
        try {
            if (child && child.pid && os.constants && os.constants.priority) {
                os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
            }
        } catch (_) {}

        let stderrData = '';
        child.stderr.on('data', (d) => {
            stderrData += d.toString();
            if (stderrData.length > 32768) {
                stderrData = stderrData.slice(-16384);
            }
        });
        child.on('close', (code) => {
            resolve({ code, stderr: stderrData, error: null });
        });
        child.on('error', (err) => {
            resolve({ code: -1, stderr: stderrData, error: err ? err.message : 'Spawn error' });
        });
    });
}

async function runFfmpegRenderWithFallback(ffmpegPath, argsBeforeVideoCodec, argsAfterVideoCodec, logTag) {
    const enc = detectBestSafeH264Encoder(ffmpegPath);
    const primaryArgs = [...argsBeforeVideoCodec, ...enc.args, ...argsAfterVideoCodec];
    console.log(`[${logTag}] Executing FFmpeg (${enc.name}):`, ffmpegPath, primaryArgs.join(' '));
    let result = await spawnFfmpegSafe(ffmpegPath, primaryArgs, logTag);

    if (result.code !== 0 && enc.isHardware) {
        console.warn(`[${logTag}] Hardware encoder ${enc.name} lỗi (code=${result.code}), tự động chuyển sang libx264 an toàn...`);
        const fallbackArgs = [...argsBeforeVideoCodec, ...enc.cpuFallbackArgs, ...argsAfterVideoCodec];
        result = await spawnFfmpegSafe(ffmpegPath, fallbackArgs, logTag);
        return { ...result, argsUsed: fallbackArgs, encoderUsed: 'libx264' };
    }
    return { ...result, argsUsed: primaryArgs, encoderUsed: enc.name };
}

ipcMain.handle("render-video-with-frame", async (event, payload) => {
    let { 
        videoPath, 
        totalDuration, 
        baseClips, 
        overlays, 
        audioClips, 
        frameBgPath, 
        frameBgVideoPath, 
        frameMaskPath, 
        outputPath, 
        quad, 
        canvasWidth, 
        canvasHeight, 
        subtitles, 
        subtitleBottom, 
        subtitleFontSize, 
        subtitleFontFamily, 
        previewHeight 
    } = payload || {};
    
    try {
        const ffmpegPath = binaries.ffmpeg || "ffmpeg";
        const origW = Number(canvasWidth) || 2286;
        const origH = Number(canvasHeight) || 4096;
        // Giới hạn cạnh dài tối đa 1920px (Full HD) để giảm 4.5x khối lượng pixel & RAM so với 2286x4096
        const { width: W, height: H, scaleX, scaleY } = getSafeRenderDimensions(origW, origH, 1920);
        const targetFps = 30;
        const { encodeThreads, filterThreads } = getSafeFfmpegConcurrency();

        let cleanBgVideoPath = frameBgVideoPath ? resolveVideoAssetPath(frameBgVideoPath) : '';
        let cleanBgPath = resolveVideoAssetPath(frameBgPath || 'src/assets/video_frames/tiktok_frame_bg.jpg');
        let cleanMaskPath = resolveVideoAssetPath(frameMaskPath || 'src/assets/video_frames/tiktok_frame_mask.png');

        const hasBgVideo = !!cleanBgVideoPath && fs.existsSync(cleanBgVideoPath);
        if (!hasBgVideo && !fs.existsSync(cleanBgPath)) {
            return { success: false, error: "Frame background not found: " + cleanBgPath };
        }
        if (!fs.existsSync(cleanMaskPath)) {
            return { success: false, error: "Frame mask image not found: " + cleanMaskPath };
        }

        const outDir = path.dirname(outputPath);
        if (!fs.existsSync(outDir)) {
            fs.mkdirSync(outDir, { recursive: true });
        }

        const pickCoord = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
        const X0 = Number((pickCoord(quad?.topLeft?.x, 172.0) * scaleX).toFixed(2));
        const Y0 = Number((pickCoord(quad?.topLeft?.y, 1238.4) * scaleY).toFixed(2));
        const X1 = Number((pickCoord(quad?.topRight?.x, 2110.0) * scaleX).toFixed(2));
        const Y1 = Number((pickCoord(quad?.topRight?.y, 1162.0) * scaleY).toFixed(2));
        const X2 = Number((pickCoord(quad?.bottomLeft?.x, 33.0) * scaleX).toFixed(2));
        const Y2 = Number((pickCoord(quad?.bottomLeft?.y, 2376.3) * scaleY).toFixed(2));
        const X3 = Number((pickCoord(quad?.bottomRight?.x, 1958.0) * scaleX).toFixed(2));
        const Y3 = Number((pickCoord(quad?.bottomRight?.y, 2275.0) * scaleY).toFixed(2));

        // Chuẩn hoá danh sách Base Clips (Track 0)
        let validBaseClips = [];
        if (Array.isArray(baseClips) && baseClips.length > 0) {
            for (const item of baseClips) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    validBaseClips.push({ ...item, cleanPath: p });
                }
            }
        }
        if (validBaseClips.length === 0 && videoPath) {
            let p = videoPath;
            if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
            else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
            if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
            if (fs.existsSync(p)) {
                validBaseClips.push({ type: 'video', cleanPath: p, startTime: 0, duration: Number(totalDuration) || 5, trimStart: 0, trackIndex: 0 });
            }
        }

        // Chuẩn hoá danh sách Overlays (Track 1+ và Images)
        let validOverlays = [];
        if (Array.isArray(overlays) && overlays.length > 0) {
            for (const item of overlays) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    validOverlays.push({ ...item, cleanPath: p });
                }
            }
        }

        // Chuẩn hoá danh sách Audio Clips - Kiểm tra xem file có stream audio hay không
        let validAudioClips = [];
        if (Array.isArray(audioClips) && audioClips.length > 0) {
            for (const item of audioClips) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    try {
                        const probeOut = execSync(`"${ffmpegPath}" -i "${p}" 2>&1`, { encoding: 'utf-8' });
                        if (probeOut && (probeOut.includes('Audio:') || probeOut.includes('Stream #') && probeOut.includes(': Audio:'))) {
                            validAudioClips.push({ ...item, cleanPath: p });
                        }
                    } catch (pe) {
                        const out = (pe && (pe.stdout || pe.stderr || pe.message)) || '';
                        if (out.includes('Audio:')) {
                            validAudioClips.push({ ...item, cleanPath: p });
                        }
                    }
                }
            }
        }

        // Tính tổng thời lượng cuối cùng
        let maxDur = Number(totalDuration) || 0;
        if (maxDur <= 0) {
            for (const c of validBaseClips) maxDur = Math.max(maxDur, (Number(c.startTime) || 0) + (Number(c.duration) || 5));
            for (const o of validOverlays) maxDur = Math.max(maxDur, (Number(o.startTime) || 0) + (Number(o.duration) || 5));
            for (const a of validAudioClips) maxDur = Math.max(maxDur, (Number(a.startTime) || 0) + (Number(a.duration) || 5));
        }
        if (maxDur <= 0) maxDur = 5;

        // Xử lý tạo file phụ đề ASS nếu có danh sách subtitles
        let assFilePath = null;
        let subtitleFilter = '';
        if (Array.isArray(subtitles) && subtitles.length > 0) {
            function formatAssTime(seconds) {
                const s = Math.max(0, seconds);
                const hrs = Math.floor(s / 3600);
                const mins = Math.floor((s % 3600) / 60);
                const secs = Math.floor(s % 60);
                const cs = Math.floor((s % 1) * 100);
                return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
            }

            function escapeAss(text) {
                if (!text) return "";
                return String(text).replace(/\\/g, "\\\\").replace(/{/g, "\\{").replace(/}/g, "\\}").replace(/\n/g, "\\N");
            }

            const flatFontsDir = getFlatFontsDir();
            const escapedFontsDir = flatFontsDir.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
            
            const previewH = Number(previewHeight) || 570;
            const marginV = Math.max(10, Math.round((Number(subtitleBottom !== undefined ? subtitleBottom : 20) / previewH) * H));
            const cleanFontName = getResolvedFontName(subtitleFontFamily);
            const primaryFontSize = Math.max(18, Math.round((Number(subtitleFontSize || 24) / previewH) * H));
            const outlineSize = Math.max(2, Math.round(8 * (H / 4096)));
            const shadowSize = Math.max(1, Math.round(4 * (H / 4096)));
            const marginLR = Math.max(20, Math.round(60 * (W / 2286)));

            const assContent = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${cleanFontName},${primaryFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,1,0,1,${outlineSize},${shadowSize},2,${marginLR},${marginLR},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
` + subtitles.map(sub => {
                const start = formatAssTime(sub.startTime || 0);
                const end = formatAssTime((sub.startTime || 0) + (sub.duration || 3));
                const itemFont = getResolvedFontName(sub.fontFamily || subtitleFontFamily);
                const itemSize = sub.fontSize ? Math.max(18, Math.round((Number(sub.fontSize) / 450) * H)) : primaryFontSize;
                const itemSecSize = Math.round(itemSize * 0.85);
                let textLine = "";
                if (sub.secondaryText && sub.primaryText) {
                    textLine = `{\\fn${itemFont}\\fs${itemSize}\\b1\\c&HFFFFFF&}${escapeAss(sub.primaryText)}\\N{\\fn${itemFont}\\fs${itemSecSize}\\c&H00E5FF&}${escapeAss(sub.secondaryText)}`;
                } else {
                    textLine = `{\\fn${itemFont}\\fs${itemSize}\\b1\\c&HFFFFFF&}${escapeAss(sub.primaryText || sub.secondaryText)}`;
                }
                return `Dialogue: 0,${start},${end},Default,,0,0,0,,${textLine}`;
            }).join("\n") + "\n";

            assFilePath = path.join(os.tmpdir(), `tmp_frame_sub_${Date.now()}_${Math.random().toString(36).substring(7)}.ass`);
            fs.writeFileSync(assFilePath, assContent, "utf8");

            const escapedAss = assFilePath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
            subtitleFilter = `subtitles=filename='${escapedAss}':fontsdir='${escapedFontsDir}'`;
        }

        const args = [
            '-y',
            '-threads', String(encodeThreads),
            '-filter_threads', String(filterThreads),
            '-filter_complex_threads', String(filterThreads)
        ];

        // 1. Input 0: Background (ảnh tĩnh đọc 1 lần rồi loop trong RAM, không -loop 1 decode lại mỗi frame)
        if (hasBgVideo) {
            args.push('-stream_loop', '-1', '-i', cleanBgVideoPath);
        } else {
            args.push('-i', cleanBgPath);
        }
        let currentInputIdx = 1;

        // 2. Input 1: Mask (ảnh tĩnh đọc 1 lần duy nhất)
        args.push('-i', cleanMaskPath);
        const maskInputIndex = currentInputIdx;
        currentInputIdx++;

        const getWebmDecoder = (filePath) => {
            if (!String(filePath).toLowerCase().endsWith('.webm')) return null;
            try {
                const probe = execSync(`"${ffmpegPath}" -i "${filePath}" 2>&1`, { encoding: 'utf-8' });
                if (probe.includes('Video: vp9') || probe.includes('libvpx-vp9') || probe.includes('vp9 (')) return 'libvpx-vp9';
                return 'libvpx';
            } catch (e) {
                const out = (e && (e.stdout || e.stderr || e.message)) || '';
                if (out.includes('Video: vp9') || out.includes('libvpx-vp9') || out.includes('vp9 (')) return 'libvpx-vp9';
                return 'libvpx';
            }
        };

        // 3. Inputs: Base Clips (Track 0) - input seeking nhanh (-ss/-t trước -i)
        const baseClipIndices = [];
        for (const bc of validBaseClips) {
            const trimS = Math.max(0, Number(bc.trimStart) || 0);
            const dur = Math.max(0.1, Number(bc.duration) || 5);
            if (bc.type === 'image') {
                args.push('-i', bc.cleanPath);
                baseClipIndices.push({ inputIndex: currentInputIdx, hasAlpha: true, ...bc });
            } else {
                const dec = getWebmDecoder(bc.cleanPath);
                if (trimS > 0) args.push('-ss', String(trimS));
                args.push('-t', String(dur + 0.25));
                if (dec) {
                    args.push('-c:v', dec);
                }
                args.push('-i', bc.cleanPath);
                baseClipIndices.push({ inputIndex: currentInputIdx, hasAlpha: !!dec, ...bc });
            }
            currentInputIdx++;
        }

        // 4. Inputs: Overlays (Track 1+ và Images)
        const overlayIndices = [];
        for (const ov of validOverlays) {
            const trimS = Math.max(0, Number(ov.trimStart) || 0);
            const dur = Math.max(0.1, Number(ov.duration) || 5);
            if (ov.type === 'image') {
                args.push('-i', ov.cleanPath);
            } else {
                const dec = getWebmDecoder(ov.cleanPath);
                if (trimS > 0) args.push('-ss', String(trimS));
                args.push('-t', String(dur + 0.25));
                if (dec) {
                    args.push('-c:v', dec);
                }
                args.push('-i', ov.cleanPath);
            }
            overlayIndices.push({ inputIndex: currentInputIdx, ...ov });
            currentInputIdx++;
        }

        // 5. Inputs: Audio Clips (-vn để tuyệt đối không giải mã luồng video trùng lặp)
        const audioIndices = [];
        for (const ac of validAudioClips) {
            const trimS = Math.max(0, Number(ac.trimStart) || 0);
            const dur = Math.max(0.1, Number(ac.duration) || 5);
            args.push('-vn');
            if (trimS > 0) args.push('-ss', String(trimS));
            args.push('-t', String(dur + 0.25));
            args.push('-i', ac.cleanPath);
            audioIndices.push({ inputIndex: currentInputIdx, ...ac });
            currentInputIdx++;
        }

        let filterParts = [];

        // Scale background (chỉ scale 1 frame duy nhất đối với ảnh tĩnh rồi loop bộ đệm)
        if (hasBgVideo) {
            filterParts.push(`[0:v]fps=${targetFps},scale=${W}:${H}:flags=bilinear,setsar=1,format=yuv420p,trim=duration=${maxDur},setpts=PTS-STARTPTS[bg]`);
        } else {
            filterParts.push(`[0:v]scale=${W}:${H}:flags=bilinear,setsar=1,format=yuv420p,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${maxDur},setpts=PTS-STARTPTS[bg]`);
        }

        // Tạo Base Mockup Screen Canvas (Track 0) ở chuẩn yuv420p (nhẹ RAM & bỏ ép RGBA dư thừa)
        filterParts.push(`color=c=black:s=${W}x${H}:r=${targetFps}:d=${maxDur},format=yuv420p[base_screen_canvas]`);
        let currentScreenBase = '[base_screen_canvas]';

        let baseCounter = 0;
        for (const bc of baseClipIndices) {
            const start = Math.max(0, Number(bc.startTime) || 0);
            const end = start + (Number(bc.duration) || 5);
            const dur = Math.max(0.1, Number(bc.duration) || 5);
            const scaledTag = `[bc_scaled_${baseCounter}]`;
            const nextTag = `[bc_comp_${baseCounter}]`;

            if (bc.type === 'image') {
                filterParts.push(`[${bc.inputIndex}:v]scale=${W}:${H}:flags=bilinear,setsar=1,format=yuva420p,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            } else {
                const clipFmt = bc.hasAlpha ? 'yuva420p' : 'yuv420p';
                filterParts.push(`[${bc.inputIndex}:v]fps=${targetFps},scale=${W}:${H}:flags=bilinear,setsar=1,format=${clipFmt},trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            }
            filterParts.push(`${currentScreenBase}${scaledTag}overlay=0:0:format=auto:enable='between(t,${start},${end})':eof_action=pass${nextTag}`);
            currentScreenBase = nextTag;
            baseCounter++;
        }

        // Perspective Quad Warp cho màn hình Mockup (interpolation=linear nhanh hơn cubic ~3-4x, giữ nét chuẩn)
        filterParts.push(`${currentScreenBase}perspective=x0=${X0}:y0=${Y0}:x1=${X1}:y1=${Y1}:x2=${X2}:y2=${Y2}:x3=${X3}:y3=${Y3}:sense=destination:interpolation=linear[warped]`);

        // Masking màn hình Mockup lồng vào Background (scale mask 1 lần duy nhất)
        filterParts.push(`[${maskInputIndex}:v]scale=${W}:${H}:flags=bilinear,format=gray,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${maxDur},setpts=PTS-STARTPTS[mask]`);
        filterParts.push(`[warped][mask]alphamerge=shortest=1[maskedvid]`);
        filterParts.push(`[bg][maskedvid]overlay=0:0:format=auto:shortest=1[base_comp]`);
        let currentFullBase = '[base_comp]';

        // Đè các Track 1+ / Overlay Clips lên trên cùng
        let ovCounter = 0;
        for (const ov of overlayIndices) {
            const start = Math.max(0, Number(ov.startTime) || 0);
            const end = start + (Number(ov.duration) || 5);
            const dur = Math.max(0.1, Number(ov.duration) || 5);
            const scaledTag = `[ov_scaled_${ovCounter}]`;
            const nextTag = `[ov_layer_${ovCounter}]`;

            if (ov.type === 'image') {
                filterParts.push(`[${ov.inputIndex}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuva420p,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            } else {
                filterParts.push(`[${ov.inputIndex}:v]fps=${targetFps},scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            }
            filterParts.push(`${currentFullBase}${scaledTag}overlay=(W-w)/2:(H-h)/2:format=auto:enable='between(t,${start},${end})':eof_action=pass${nextTag}`);
            currentFullBase = nextTag;
            ovCounter++;
        }

        // Bắn Subtitles & Texts
        if (subtitleFilter) {
            filterParts.push(`${currentFullBase}${subtitleFilter}[outv]`);
        } else {
            filterParts.push(`${currentFullBase}null[outv]`);
        }

        // Xử lý Audio Filter Graph: Mix toàn bộ Audio Tracks
        let hasAudioOutput = false;
        if (audioIndices.length > 0) {
            let audioPadParts = [];
            let aCounter = 0;
            for (const ac of audioIndices) {
                const startMs = Math.round((Number(ac.startTime) || 0) * 1000);
                const vol = Number.isFinite(Number(ac.volume)) ? Number(ac.volume) : 1;
                const dur = Math.max(0.1, Number(ac.duration) || 5);
                const outAudTag = `[a_processed_${aCounter}]`;
                const delayPart = startMs > 0 ? `,adelay=${startMs}|${startMs}` : '';

                filterParts.push(`[${ac.inputIndex}:a]atrim=duration=${dur},asetpts=PTS-STARTPTS${delayPart},volume=${vol}${outAudTag}`);
                audioPadParts.push(outAudTag);
                aCounter++;
            }

            if (audioPadParts.length === 1) {
                filterParts.push(`${audioPadParts[0]}apad=whole_dur=${maxDur}[outa]`);
            } else {
                filterParts.push(`${audioPadParts.join('')}amix=inputs=${audioPadParts.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${maxDur}[outa]`);
            }
            hasAudioOutput = true;
        } else {
            // Tạo silent audio track để tránh lỗi aac encoder thiếu stream
            filterParts.push(`anullsrc=channel_layout=stereo:sample_rate=44100:d=${maxDur}[outa]`);
            hasAudioOutput = true;
        }

        const filterComplex = filterParts.join(';');

        args.push(
            '-filter_complex', filterComplex,
            '-map', '[outv]'
        );

        if (hasAudioOutput) {
            args.push(
                '-map', '[outa]',
                '-c:a', 'aac',
                '-b:a', '192k'
            );
        }

        const tailArgs = [
            '-t', String(maxDur),
            '-r', String(targetFps),
            '-max_muxing_queue_size', '1024',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart',
            outputPath
        ];

        const cleanupTempAss = () => {
            if (assFilePath && fs.existsSync(assFilePath)) {
                try { fs.unlinkSync(assFilePath); } catch (e) {}
            }
        };

        try {
            const runRes = await runFfmpegRenderWithFallback(ffmpegPath, args, tailArgs, 'render-video-with-frame');
            cleanupTempAss();
            if (runRes.code === 0) {
                console.log(`[render-video-with-frame] Xuất video thành công (${W}x${H}, ${runRes.encoderUsed}):`, outputPath);
                return { success: true, outputPath };
            }
            if (runRes.error) {
                return { success: false, error: runRes.error };
            }
            console.error('[render-video-with-frame] FFmpeg args:', runRes.argsUsed.join(' '));
            console.error('[render-video-with-frame] Lỗi FFmpeg:', runRes.stderr);
            return { success: false, error: `FFmpeg exited with code ${runRes.code}: ${runRes.stderr.slice(-1200)}` };
        } catch (spawnErr) {
            cleanupTempAss();
            return { success: false, error: spawnErr.message };
        }
    } catch (e) {
        console.error('[render-video-with-frame] Exception:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle("render-video-with-subtitles", async (event, payload) => {
    let { 
        videoPath, 
        totalDuration, 
        baseClips, 
        overlays, 
        audioClips, 
        outputPath, 
        subtitles, 
        subtitleBottom, 
        subtitleFontSize, 
        subtitleFontFamily, 
        previewHeight 
    } = payload || {};

    try {
        const ffmpegPath = binaries.ffmpeg || "ffmpeg";
        const targetFps = 30;
        const { encodeThreads, filterThreads } = getSafeFfmpegConcurrency();

        // Chuẩn hoá danh sách Base Clips (Track 0)
        let validBaseClips = [];
        if (Array.isArray(baseClips) && baseClips.length > 0) {
            for (const item of baseClips) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    validBaseClips.push({ ...item, cleanPath: p });
                }
            }
        }
        if (validBaseClips.length === 0 && videoPath) {
            let p = videoPath;
            if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
            else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
            if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
            if (fs.existsSync(p)) {
                validBaseClips.push({ type: 'video', cleanPath: p, startTime: 0, duration: Number(totalDuration) || 5, trimStart: 0, trackIndex: 0 });
            }
        }

        // Chuẩn hoá danh sách Overlays (Track 1+ và Images)
        let validOverlays = [];
        if (Array.isArray(overlays) && overlays.length > 0) {
            for (const item of overlays) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    validOverlays.push({ ...item, cleanPath: p });
                }
            }
        }

        // Chuẩn hoá danh sách Audio Clips - Kiểm tra xem file có stream audio hay không
        let validAudioClips = [];
        if (Array.isArray(audioClips) && audioClips.length > 0) {
            for (const item of audioClips) {
                let p = item.path || '';
                if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
                else if (p.startsWith('file://')) p = decodeURIComponent(p.substring(7));
                if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
                if (fs.existsSync(p)) {
                    try {
                        const probeOut = execSync(`"${ffmpegPath}" -i "${p}" 2>&1`, { encoding: 'utf-8' });
                        if (probeOut && (probeOut.includes('Audio:') || probeOut.includes('Stream #') && probeOut.includes(': Audio:'))) {
                            validAudioClips.push({ ...item, cleanPath: p });
                        }
                    } catch (pe) {
                        const out = (pe && (pe.stdout || pe.stderr || pe.message)) || '';
                        if (out.includes('Audio:')) {
                            validAudioClips.push({ ...item, cleanPath: p });
                        }
                    }
                }
            }
        }

        if (validBaseClips.length === 0 && validOverlays.length === 0) {
            return { success: false, error: "Không tìm thấy clip video/hình ảnh nguồn để xuất" };
        }

        const outDir = path.dirname(outputPath);
        if (!fs.existsSync(outDir)) {
            fs.mkdirSync(outDir, { recursive: true });
        }

        // Lấy kích thước video chuẩn từ clip đầu tiên và giới hạn cạnh dài <= 1920px để tránh quá nhiệt khi nguồn 4K
        let rawVidW = 1920;
        let rawVidH = 1080;
        const firstProbeTarget = validBaseClips[0]?.cleanPath || validOverlays[0]?.cleanPath;
        if (firstProbeTarget) {
            try {
                const probeOutput = execSync(`"${ffmpegPath}" -i "${firstProbeTarget}" 2>&1`, { encoding: 'utf-8' });
                const dimMatch = probeOutput && probeOutput.match(/Video:.*,\s*(\d{3,5})x(\d{3,5})/);
                if (dimMatch) {
                    rawVidW = parseInt(dimMatch[1], 10);
                    rawVidH = parseInt(dimMatch[2], 10);
                }
            } catch (pe) {
                const out = (pe && (pe.stdout || pe.stderr || pe.message)) || '';
                const dimMatch = out.match(/Video:.*,\s*(\d{3,5})x(\d{3,5})/);
                if (dimMatch) {
                    rawVidW = parseInt(dimMatch[1], 10);
                    rawVidH = parseInt(dimMatch[2], 10);
                }
            }
        }
        const { width: vidW, height: vidH } = getSafeRenderDimensions(rawVidW, rawVidH, 1920);

        // Tính tổng thời lượng xuất video
        let maxDur = Number(totalDuration) || 0;
        if (maxDur <= 0) {
            for (const c of validBaseClips) maxDur = Math.max(maxDur, (Number(c.startTime) || 0) + (Number(c.duration) || 5));
            for (const o of validOverlays) maxDur = Math.max(maxDur, (Number(o.startTime) || 0) + (Number(o.duration) || 5));
            for (const a of validAudioClips) maxDur = Math.max(maxDur, (Number(a.startTime) || 0) + (Number(a.duration) || 5));
        }
        if (maxDur <= 0) maxDur = 5;

        // Xử lý tạo file phụ đề ASS
        let assFilePath = null;
        let subtitleFilter = '';
        if (Array.isArray(subtitles) && subtitles.length > 0) {
            function formatAssTime(seconds) {
                const s = Math.max(0, seconds);
                const hrs = Math.floor(s / 3600);
                const mins = Math.floor((s % 3600) / 60);
                const secs = Math.floor(s % 60);
                const cs = Math.floor((s % 1) * 100);
                return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
            }

            function escapeAss(text) {
                if (!text) return "";
                return String(text).replace(/\\/g, "\\\\").replace(/{/g, "\\{").replace(/}/g, "\\}").replace(/\n/g, "\\N");
            }

            const flatFontsDir = getFlatFontsDir();
            const escapedFontsDir = flatFontsDir.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

            const previewH = Number(previewHeight) || 500;
            const marginV = Math.max(8, Math.round((Number(subtitleBottom !== undefined ? subtitleBottom : 20) / previewH) * vidH));
            const cleanFontName = getResolvedFontName(subtitleFontFamily);
            const primaryFontSize = Math.max(16, Math.round((Number(subtitleFontSize || 24) / previewH) * vidH));

            const assContent = `[Script Info]
ScriptType: v4.00+
PlayResX: ${vidW}
PlayResY: ${vidH}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${cleanFontName},${primaryFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,1,0,1,6,3,2,40,40,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
` + subtitles.map(sub => {
                const start = formatAssTime(sub.startTime || 0);
                const end = formatAssTime((sub.startTime || 0) + (sub.duration || 3));
                const itemFont = getResolvedFontName(sub.fontFamily || subtitleFontFamily);
                const itemSize = sub.fontSize ? Math.max(16, Math.round((Number(sub.fontSize) / previewH) * vidH)) : primaryFontSize;
                const itemSecSize = Math.round(itemSize * 0.85);
                let textLine = "";
                if (sub.secondaryText && sub.primaryText) {
                    textLine = `{\\fn${itemFont}\\fs${itemSize}\\b1\\c&HFFFFFF&}${escapeAss(sub.primaryText)}\\N{\\fn${itemFont}\\fs${itemSecSize}\\c&H00E5FF&}${escapeAss(sub.secondaryText)}`;
                } else {
                    textLine = `{\\fn${itemFont}\\fs${itemSize}\\b1\\c&HFFFFFF&}${escapeAss(sub.primaryText || sub.secondaryText)}`;
                }
                return `Dialogue: 0,${start},${end},Default,,0,0,0,,${textLine}`;
            }).join("\n") + "\n";

            assFilePath = path.join(os.tmpdir(), `tmp_burn_sub_${Date.now()}_${Math.random().toString(36).substring(7)}.ass`);
            fs.writeFileSync(assFilePath, assContent, "utf8");

            const escapedAss = assFilePath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
            subtitleFilter = `subtitles=filename='${escapedAss}':fontsdir='${escapedFontsDir}'`;
        }

        const args = [
            '-y',
            '-threads', String(encodeThreads),
            '-filter_threads', String(filterThreads),
            '-filter_complex_threads', String(filterThreads)
        ];
        let currentInputIdx = 0;

        const getWebmDecoder = (filePath) => {
            if (!String(filePath).toLowerCase().endsWith('.webm')) return null;
            try {
                const probe = execSync(`"${ffmpegPath}" -i "${filePath}" 2>&1`, { encoding: 'utf-8' });
                if (probe.includes('Video: vp9') || probe.includes('libvpx-vp9') || probe.includes('vp9 (')) return 'libvpx-vp9';
                return 'libvpx';
            } catch (e) {
                const out = (e && (e.stdout || e.stderr || e.message)) || '';
                if (out.includes('Video: vp9') || out.includes('libvpx-vp9') || out.includes('vp9 (')) return 'libvpx-vp9';
                return 'libvpx';
            }
        };

        // 1. Inputs: Base Clips (Track 0)
        const baseClipIndices = [];
        for (const bc of validBaseClips) {
            const trimS = Math.max(0, Number(bc.trimStart) || 0);
            const dur = Math.max(0.1, Number(bc.duration) || 5);
            if (bc.type === 'image') {
                args.push('-i', bc.cleanPath);
            } else {
                const dec = getWebmDecoder(bc.cleanPath);
                if (trimS > 0) args.push('-ss', String(trimS));
                args.push('-t', String(dur + 0.25));
                if (dec) {
                    args.push('-c:v', dec);
                }
                args.push('-i', bc.cleanPath);
            }
            baseClipIndices.push({ inputIndex: currentInputIdx, ...bc });
            currentInputIdx++;
        }

        // 2. Inputs: Overlays (Track 1+ và Images)
        const overlayIndices = [];
        for (const ov of validOverlays) {
            const trimS = Math.max(0, Number(ov.trimStart) || 0);
            const dur = Math.max(0.1, Number(ov.duration) || 5);
            if (ov.type === 'image') {
                args.push('-i', ov.cleanPath);
            } else {
                const dec = getWebmDecoder(ov.cleanPath);
                if (trimS > 0) args.push('-ss', String(trimS));
                args.push('-t', String(dur + 0.25));
                if (dec) {
                    args.push('-c:v', dec);
                }
                args.push('-i', ov.cleanPath);
            }
            overlayIndices.push({ inputIndex: currentInputIdx, ...ov });
            currentInputIdx++;
        }

        // 3. Inputs: Audio Clips (-vn tránh giải mã video thừa)
        const audioIndices = [];
        for (const ac of validAudioClips) {
            const trimS = Math.max(0, Number(ac.trimStart) || 0);
            const dur = Math.max(0.1, Number(ac.duration) || 5);
            args.push('-vn');
            if (trimS > 0) args.push('-ss', String(trimS));
            args.push('-t', String(dur + 0.25));
            args.push('-i', ac.cleanPath);
            audioIndices.push({ inputIndex: currentInputIdx, ...ac });
            currentInputIdx++;
        }

        let filterParts = [];

        // Canvas nền tổng thể
        filterParts.push(`color=c=black:s=${vidW}x${vidH}:r=${targetFps}:d=${maxDur},format=yuv420p[canvas_base]`);
        let currentVideoBase = '[canvas_base]';

        // Đè Base Clips (Track 0)
        let baseCounter = 0;
        for (const bc of baseClipIndices) {
            const start = Math.max(0, Number(bc.startTime) || 0);
            const end = start + (Number(bc.duration) || 5);
            const dur = Math.max(0.1, Number(bc.duration) || 5);
            const scaledTag = `[bc_scaled_${baseCounter}]`;
            const nextTag = `[bc_comp_${baseCounter}]`;

            if (bc.type === 'image') {
                filterParts.push(`[${bc.inputIndex}:v]scale=${vidW}:${vidH}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuva420p,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            } else {
                filterParts.push(`[${bc.inputIndex}:v]fps=${targetFps},scale=${vidW}:${vidH}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            }
            filterParts.push(`${currentVideoBase}${scaledTag}overlay=(W-w)/2:(H-h)/2:format=auto:enable='between(t,${start},${end})':eof_action=pass${nextTag}`);
            currentVideoBase = nextTag;
            baseCounter++;
        }

        // Đè Overlays (Track 1+ và Images)
        let ovCounter = 0;
        for (const ov of overlayIndices) {
            const start = Math.max(0, Number(ov.startTime) || 0);
            const end = start + (Number(ov.duration) || 5);
            const dur = Math.max(0.1, Number(ov.duration) || 5);
            const scaledTag = `[ov_scaled_${ovCounter}]`;
            const nextTag = `[ov_layer_${ovCounter}]`;

            if (ov.type === 'image') {
                filterParts.push(`[${ov.inputIndex}:v]scale=${vidW}:${vidH}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuva420p,loop=-1:size=1:start=0,fps=${targetFps},trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            } else {
                filterParts.push(`[${ov.inputIndex}:v]fps=${targetFps},scale=${vidW}:${vidH}:force_original_aspect_ratio=decrease:flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,trim=duration=${dur},setpts=PTS-STARTPTS+${start}/TB${scaledTag}`);
            }
            filterParts.push(`${currentVideoBase}${scaledTag}overlay=(W-w)/2:(H-h)/2:format=auto:enable='between(t,${start},${end})':eof_action=pass${nextTag}`);
            currentVideoBase = nextTag;
            ovCounter++;
        }

        // Phụ đề
        if (subtitleFilter) {
            filterParts.push(`${currentVideoBase}${subtitleFilter}[outv]`);
        } else {
            filterParts.push(`${currentVideoBase}null[outv]`);
        }

        // Audio Filter Graph: Mix toàn bộ Audio Tracks
        let hasAudioOutput = false;
        if (audioIndices.length > 0) {
            let audioPadParts = [];
            let aCounter = 0;
            for (const ac of audioIndices) {
                const startMs = Math.round((Number(ac.startTime) || 0) * 1000);
                const vol = Number.isFinite(Number(ac.volume)) ? Number(ac.volume) : 1;
                const dur = Math.max(0.1, Number(ac.duration) || 5);
                const outAudTag = `[a_processed_${aCounter}]`;
                const delayPart = startMs > 0 ? `,adelay=${startMs}|${startMs}` : '';

                filterParts.push(`[${ac.inputIndex}:a]atrim=duration=${dur},asetpts=PTS-STARTPTS${delayPart},volume=${vol}${outAudTag}`);
                audioPadParts.push(outAudTag);
                aCounter++;
            }

            if (audioPadParts.length === 1) {
                filterParts.push(`${audioPadParts[0]}apad=whole_dur=${maxDur}[outa]`);
            } else {
                filterParts.push(`${audioPadParts.join('')}amix=inputs=${audioPadParts.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${maxDur}[outa]`);
            }
            hasAudioOutput = true;
        } else {
            // Tạo silent audio track để tránh lỗi aac encoder thiếu stream
            filterParts.push(`anullsrc=channel_layout=stereo:sample_rate=44100:d=${maxDur}[outa]`);
            hasAudioOutput = true;
        }

        const filterComplex = filterParts.join(';');

        args.push(
            '-filter_complex', filterComplex,
            '-map', '[outv]'
        );

        if (hasAudioOutput) {
            args.push(
                '-map', '[outa]',
                '-c:a', 'aac',
                '-b:a', '192k'
            );
        }

        const tailArgs = [
            '-t', String(maxDur),
            '-r', String(targetFps),
            '-max_muxing_queue_size', '1024',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart',
            outputPath
        ];

        const cleanupTempAss = () => {
            if (assFilePath && fs.existsSync(assFilePath)) {
                try { fs.unlinkSync(assFilePath); } catch (e) {}
            }
        };

        try {
            const runRes = await runFfmpegRenderWithFallback(ffmpegPath, args, tailArgs, 'render-video-with-subtitles');
            cleanupTempAss();
            if (runRes.code === 0) {
                console.log(`[render-video-with-subtitles] Xuất video thành công (${vidW}x${vidH}, ${runRes.encoderUsed}):`, outputPath);
                return { success: true, outputPath };
            }
            if (runRes.error) {
                return { success: false, error: runRes.error };
            }
            console.error('[render-video-with-subtitles] FFmpeg args:', runRes.argsUsed.join(' '));
            console.error('[render-video-with-subtitles] Lỗi FFmpeg:', runRes.stderr);
            return { success: false, error: `FFmpeg exited with code ${runRes.code}: ${runRes.stderr.slice(-1200)}` };
        } catch (spawnErr) {
            cleanupTempAss();
            return { success: false, error: spawnErr.message };
        }
    } catch (e) {
        console.error('[render-video-with-subtitles] Exception:', e);
        return { success: false, error: e.message };
    }
});

// =====================================================================
// FETCH LINK THUMBNAIL (YouTube / Facebook / TikTok / og:image / yt-dlp)
// =====================================================================
const linkThumbnailCache = new Map();
const linkThumbnailInflight = new Map();

function decodeSimpleHtmlEntities(str) {
    if (!str || typeof str !== 'string') return '';
    return str
        .replace(/&amp;/gi, '&')
        .replace(/&#x26;|&#38;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .trim();
}

function isPlaceholderThumbnailUrl(imgUrl) {
    if (!imgUrl || typeof imgUrl !== 'string') return true;
    const lower = imgUrl.toLowerCase();
    return (
        lower.includes('static.xx.fbcdn.net/rsrc.php') ||
        lower.includes('/images/fb_icon') ||
        lower.includes('facebook.com/images/') ||
        lower.endsWith('.ico') ||
        lower.includes('favicon')
    );
}

function extractYoutubeThumbFromUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        let id = '';
        if (host === 'youtu.be') {
            id = (u.pathname.split('/').filter(Boolean)[0] || '').trim();
        } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
            if (u.pathname === '/watch') {
                id = (u.searchParams.get('v') || '').trim();
            } else {
                const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
                if (m) id = m[1];
            }
        }
        if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
            return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        }
    } catch (_) {}
    return '';
}

function httpGetBufferOrText(targetUrl, headers = {}, options = {}) {
    const https = require('https');
    const maxRedirects = options.maxRedirects || 5;
    const timeoutMs = options.timeoutMs || 8000;
    const maxBytes = options.maxBytes || 1500000;

    const doReq = (curUrl, depth) => new Promise((resolve) => {
        if (depth > maxRedirects) return resolve({ ok: false, error: 'Too many redirects' });
        try {
            const parsed = new URL(curUrl);
            const client = parsed.protocol === 'https:' ? https : http;
            const req = client.get(curUrl, { headers, timeout: timeoutMs }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    let nextUrl = res.headers.location;
                    try { nextUrl = new URL(nextUrl, curUrl).toString(); } catch (_) {}
                    return resolve(doReq(nextUrl, depth + 1));
                }
                if (res.statusCode !== 200) {
                    res.resume();
                    return resolve({ ok: false, statusCode: res.statusCode, finalUrl: curUrl });
                }
                const chunks = [];
                let total = 0;
                res.on('data', (chunk) => {
                    total += chunk.length;
                    if (total <= maxBytes) {
                        chunks.push(chunk);
                    } else {
                        req.destroy();
                    }
                });
                res.on('end', () => {
                    resolve({
                        ok: true,
                        statusCode: res.statusCode,
                        contentType: String(res.headers['content-type'] || ''),
                        finalUrl: curUrl,
                        buffer: Buffer.concat(chunks)
                    });
                });
                res.on('close', () => {
                    if (total > maxBytes && chunks.length > 0) {
                        resolve({
                            ok: true,
                            statusCode: res.statusCode,
                            contentType: String(res.headers['content-type'] || ''),
                            finalUrl: curUrl,
                            buffer: Buffer.concat(chunks)
                        });
                    }
                });
            });
            req.on('error', (err) => resolve({ ok: false, error: err.message }));
            req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'Timeout' }); });
        } catch (err) {
            resolve({ ok: false, error: err.message });
        }
    });

    return doReq(targetUrl, 0);
}

function extractOgImageFromHtml(htmlText, baseUrl) {
    if (!htmlText) return '';
    const patterns = [
        /<meta[^>]+property=["']og:image:secure_url["'][^>]+content=["']([^"']+)["']/i,
        /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image:secure_url["']/i,
        /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
        /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
        /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
        /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i
    ];
    for (const re of patterns) {
        const m = htmlText.match(re);
        if (m && m[1]) {
            let candidate = decodeSimpleHtmlEntities(m[1]);
            if (!candidate) continue;
            try {
                candidate = new URL(candidate, baseUrl).toString();
            } catch (_) {}
            if (/^https?:\/\//i.test(candidate) && !isPlaceholderThumbnailUrl(candidate)) {
                return candidate;
            }
        }
    }
    return '';
}

function guessImageMimeFromBuffer(buf, contentType) {
    const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
    if (ct.startsWith('image/')) return ct;
    if (!buf || buf.length < 12) return '';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    if (buf.toString('ascii', 4, 8) === 'ftyp') {
        const brand = buf.toString('ascii', 8, 12);
        if (brand === 'avif' || brand === 'avis') return 'image/avif';
    }
    return '';
}

async function resolveLinkThumbnailInternal(rawUrl) {
    const cleanUrl = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
        return { success: false, thumbnail: '' };
    }

    let thumbUrl = extractYoutubeThumbFromUrl(cleanUrl);

    // Thử bóc og:image trực tiếp (nhanh ~200-500ms, xử lý mượt Facebook share/v, Vimeo, bài báo...)
    if (!thumbUrl) {
        const isFacebook = /(?:^|\.)(?:facebook\.com|fb\.watch|fb\.com)$/i.test((() => {
            try { return new URL(cleanUrl).hostname; } catch (_) { return ''; }
        })());
        const ua = isFacebook
            ? 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
            : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
        const pageRes = await httpGetBufferOrText(
            cleanUrl,
            { 'User-Agent': ua, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
            { timeoutMs: 8000, maxBytes: 1500000 }
        );
        if (pageRes.ok && pageRes.buffer) {
            const htmlText = pageRes.buffer.toString('utf8');
            thumbUrl = extractOgImageFromHtml(htmlText, pageRes.finalUrl || cleanUrl);
        }
    }

    // Fallback sang yt-dlp --print thumbnail cho TikTok / Douyin / Instagram / các nền tảng video đặc thù
    if (!thumbUrl && binaries.ytdlp && fs.existsSync(binaries.ytdlp)) {
        try {
            thumbUrl = await new Promise((resolve) => {
                const child = spawn(
                    binaries.ytdlp,
                    ['--no-warnings', '--no-playlist', '--skip-download', '--print', 'thumbnail', cleanUrl],
                    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
                );
                let out = '';
                const timer = setTimeout(() => {
                    try { child.kill(); } catch (_) {}
                    resolve('');
                }, 12000);
                child.stdout.on('data', (d) => { out += d.toString(); });
                child.on('close', () => {
                    clearTimeout(timer);
                    const line = out.split(/\r?\n/).map(s => s.trim()).find(s => /^https?:\/\//i.test(s)) || '';
                    resolve(isPlaceholderThumbnailUrl(line) ? '' : line);
                });
                child.on('error', () => {
                    clearTimeout(timer);
                    resolve('');
                });
            });
        } catch (_) {}
    }

    if (!thumbUrl) {
        return { success: false, thumbnail: '' };
    }

    // Tải ảnh thumbnail về dạng data URL để miễn nhiễm hoàn toàn lỗi CORS / hotlink Referer từ fbcdn/tiktokcdn
    try {
        const imgRes = await httpGetBufferOrText(
            thumbUrl,
            {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
            },
            { timeoutMs: 8000, maxBytes: 1500000 }
        );
        if (imgRes.ok && imgRes.buffer && imgRes.buffer.length > 100) {
            const mime = guessImageMimeFromBuffer(imgRes.buffer, imgRes.contentType);
            if (mime) {
                const dataUrl = `data:${mime};base64,${imgRes.buffer.toString('base64')}`;
                return { success: true, thumbnail: dataUrl, thumbnailUrl: thumbUrl };
            }
        }
    } catch (_) {}

    return { success: true, thumbnail: thumbUrl, thumbnailUrl: thumbUrl };
}

ipcMain.handle("fetch-link-thumbnail", async (_event, payload) => {
    try {
        const rawUrl = typeof payload === 'string' ? payload : (payload && payload.url ? payload.url : '');
        const cleanUrl = String(rawUrl || '').trim();
        if (!/^https?:\/\//i.test(cleanUrl)) {
            return { success: false, thumbnail: '' };
        }

        const now = Date.now();
        const cached = linkThumbnailCache.get(cleanUrl);
        if (cached && (now - cached.ts) < 30 * 60 * 1000) {
            return cached.result;
        }

        if (linkThumbnailInflight.has(cleanUrl)) {
            return await linkThumbnailInflight.get(cleanUrl);
        }

        const promise = resolveLinkThumbnailInternal(cleanUrl)
            .then((res) => {
                if (linkThumbnailCache.size >= 500) {
                    const firstKey = linkThumbnailCache.keys().next().value;
                    if (firstKey) linkThumbnailCache.delete(firstKey);
                }
                linkThumbnailCache.set(cleanUrl, { ts: Date.now(), result: res });
                return res;
            })
            .finally(() => {
                linkThumbnailInflight.delete(cleanUrl);
            });

        linkThumbnailInflight.set(cleanUrl, promise);
        return await promise;
    } catch (err) {
        return { success: false, thumbnail: '', error: err ? err.message : 'Unknown error' };
    }
});

ipcMain.handle("get-ai-agent-context", async () => {
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        const contextPath = path.join(userPluginsDir, "ai-agent-context.md");
        if (fs.existsSync(contextPath)) {
            const content = fs.readFileSync(contextPath, 'utf-8');
            return { success: true, content: content };
        }
        return { success: false, error: "Context file not found" };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

/**
 * 2. Hàm chụp màn hình App (Full window screenshot)
 */
ipcMain.handle("capture-app", async (event, args) => {
    const { fileName, folder } = args;
    const win = BrowserWindow.getFocusedWindow();

    if (!win)
        return { success: false, error: "Không tìm thấy cửa sổ ứng dụng" };

    // 1. Chuẩn bị đư�?ng dẫn lưu file
    const docPath = app.getPath("documents");
    const saveDir = path.join(
        docPath,
        "ai.type",
        "data",
        "uploads",
        folder || "screenshots",
    );

    if (!fs.existsSync(saveDir)) {
        fs.mkdirSync(saveDir, { recursive: true });
    }

    const finalFileName = fileName || `screenshot_${Date.now()}.png`;
    const filePath = path.join(saveDir, finalFileName);

    try {
        // C�?CH 1: Dùng Puppeteer để chụp FULL PAGE (Chất lượng cao, lấy hết chi�?u dài)
        // Kết nối vào chính trình duyệt Electron hiện tại qua port 9999
        const res = await fetch(`http://localhost:${REMOTE_DEBUG_PORT}/json/version`);
        const json = await res.json();

        // Kết nối Puppeteer
        const browser = await puppeteer.connect({
            browserWSEndpoint: json.webSocketDebuggerUrl,
            defaultViewport: null, // �?ể null để lấy đúng kích thước hiện tại
        });

        // Lấy danh sách các tab đang mở
        const pages = await browser.pages();

        // Tìm tab Main Window (Thư�?ng là tab không có uniqueID hoặc là tab đầu tiên)
        // Logic: Lấy tab có URL chứa localhost hoặc file:// và KHÔNG phải là devtools
        const page = pages.find((p) => {
            const u = p.url();
            return !u.startsWith("devtools://") && !u.includes("uniqueID=");
        });

        if (page) {
            // Inject CSS để ẩn thanh cuộn (scrollbars) cho đẹp nếu cần
            await page.addStyleTag({
                content: "body { overflow-y: hidden !important; }",
            });

            // Chụp Full Page
            await page.screenshot({
                path: filePath,
                fullPage: true, // <--- �?ÂY LÀ CHÌA KHO�? �?Ể CHỤP FULL HEIGHT
            });

            // Restore lại thanh cuộn (nếu cần)
            await page.addStyleTag({
                content: "body { overflow-y: auto !important; }",
            });

            await browser.disconnect();

            sendToRenderer(
                "tools-log",
                `[Screenshot] ✅ �?ã chụp Full Height: ${filePath}`,
            );
            return {
                success: true,
                path: filePath,
                url: `file:///${filePath.replace(/\\/g, "/")}`,
            };
        } else {
            // Nếu không tìm thấy page qua Puppeteer thì disconnect để fallback
            await browser.disconnect();
            throw new Error("Không tìm thấy Page qua Puppeteer");
        }
    } catch (e) {
        // C�?CH 2: FALLBACK (Dự phòng)
        // Nếu lỗi Puppeteer thì dùng cách cũ chụp Viewport
        sendToRenderer(
            "tools-log",
            `[Screenshot] ⚠�? Lỗi Puppeteer (${e.message}), chuyển sang chụp Viewport.`,
        );

        try {
            const image = await win.capturePage();
            const buffer = image.toPNG();
            fs.writeFileSync(filePath, buffer);
            return {
                success: true,
                path: filePath,
                url: `file:///${filePath.replace(/\\/g, "/")}`,
            };
        } catch (err2) {
            console.error("Lỗi chụp màn hình:", err2);
            return { success: false, error: err2.message };
        }
    }
});

// ===== GLOBAL WINDOW.OPEN HANDLER =====
app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
        try {
            if (url.startsWith("http://localhost:7171") || url.startsWith(`http://localhost:${STT_SERVER_PORT}`)) {
                const resolvedUrl = isDevInstance && url.startsWith("http://localhost:7171")
                    ? url.replace("http://localhost:7171", `http://localhost:${STT_SERVER_PORT}`)
                    : url;
                sendToRenderer(
                    "tools-log",
                    `[WindowOpenHandler] Mở Chrome app cho URL: ${resolvedUrl}`,
                );
                openChromeApp(resolvedUrl);
                return { action: "deny" };
            }
        } catch (e) {
            sendToRenderer(
                "tools-log",
                `[WindowOpenHandler] Lỗi khi xử lý window.open(${url}): ${e.message}`,
            );
        }
        return { 
            action: "allow",
            overrideBrowserWindowOptions: {
                width: 1024,
                height: 800,
                title: 'Loading...'
            }
        };
    });

    contents.on('did-create-window', (window, details) => {
        window.webContents.on('page-title-updated', (e, title) => {
            if (window && !window.isDestroyed()) {
                window.setTitle(title);
            }
        });
    });
});

// ============================================================
// [CẬP NHẬT] SERVER PHỤC VỤ CHROME APP STT (PORT 7171)
// ============================================================
function startSttServer() {
    const sttApp = express();
    const port = STT_SERVER_PORT;

    const sttHtmlContent = `
<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <meta name="referrer" content="no-referrer">
    <title>AI.Type - STT Player</title>
    
    <link rel="icon" href="https://cdn-icons-png.flaticon.com/512/1082/1082453.png">

    <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
    <style>
        /* Reset CSS */
        body { margin: 0; background: #000; color: #0f0; font-family: 'Segoe UI', sans-serif; display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
        
        /* [2] CUSTOM SCROLLBAR CHO �?ẸP */
        ::-webkit-scrollbar {
            width: 8px; /* �?ộ rộng thanh cuộn */
            height: 8px;
        }
        ::-webkit-scrollbar-track {
            background: #111; /* Màu n�?n đư�?ng ray */
        }
        ::-webkit-scrollbar-thumb {
            background: #333; /* Màu thanh kéo */
            border-radius: 4px; /* Bo tròn */
        }
        ::-webkit-scrollbar-thumb:hover {
            background: #555; /* Màu khi di chuột vào */
        }

        /* Container Video */
        .video-wrapper { 
            flex: 1; 
            background: #000; 
            position: relative; 
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
        }

        video { 
            width: 100%; 
            height: 100%; 
            max-height: 100vh;
            object-fit: contain;
            z-index: 1;
        }

        /* Khu vực Logs */
        #logs { 
            height: 150px; 
            padding: 10px; 
            overflow-y: auto; /* Scrollbar sẽ hiện ở đây */
            background: #111; 
            border-top: 1px solid #333; 
            font-size: 14px; 
            line-height: 1.5; 
            z-index: 2;
        }

        .log-line { margin-bottom: 4px; border-bottom: 1px dashed #222; padding-bottom: 2px; }
        .final { color: #4ade80; font-weight: bold; }
        .interim { color: #facc15; font-style: italic; opacity: 0.7; }
        .err { color: #ef4444; }
        .info { color: #60a5fa; }
    </style>
</head>
<body>
    <div class="video-wrapper">
        <video id="video" controls playsinline autoplay muted></video>
    </div>
    <div id="logs"></div>

    <script>
        const video = document.getElementById('video');
        const logs = document.getElementById('logs');
        let ws, recognition, hls;

        function processText(text) {
            if (!text) return '';
            let s = text.trim();
            s = s.charAt(0).toUpperCase() + s.slice(1);
            s = s.replace(/ phẩy/gi, ',');
            s = s.replace(/ chấm/gi, '.');
            const lastChar = s.slice(-1);
            if (!['.', '?', '!', ';', ','].includes(lastChar)) s += '.';
            return s;
        }

        function log(msg, type='') {
            const d = document.createElement('div');
            d.className = 'log-line ' + type;
            d.textContent = msg;
            logs.appendChild(d);
            logs.scrollTop = logs.scrollHeight;
        }

        function connectWs() {
            ws = new WebSocket('ws://127.0.0.1:${STT_WS_PORT}');
            ws.onopen = () => { log('✅ Kết nối WS thành công', 'info'); ws.send(JSON.stringify({type:'hello', role:'chrome'})); };
            ws.onclose = () => setTimeout(connectWs, 2000);
            ws.onmessage = (e) => {
                try {
                    const d = JSON.parse(e.data);
                    if (d.type === 'set-source') loadVideo(d.source);
                } catch{}
            };
        }

        function startStt() {
            if (!window.webkitSpeechRecognition) return log('❌ Trình duyệt không hỗ trợ STT', 'err');
            
            const initRecognition = () => {
                if (recognition) {
                    try { recognition.abort(); } catch(e){}
                }
                recognition = new webkitSpeechRecognition();
                recognition.continuous = true;
                recognition.interimResults = true;
                recognition.lang = 'vi-VN';

                recognition.onstart = () => log('🎙️ STT đang lắng nghe tiếng...', 'info');
                recognition.onerror = (e) => {
                    if (e.error !== 'no-speech') log('⚠️ Lỗi Mic: ' + e.error, 'err');
                    if (e.error === 'not-allowed' || e.error === 'audio-capture') {
                        setTimeout(() => {
                            try { recognition.start(); } catch(err) { initRecognition(); }
                        }, 1000);
                    }
                };
                recognition.onend = () => setTimeout(() => {
                    try { recognition.start(); } catch(err) { initRecognition(); }
                }, 800);
                
                recognition.onresult = (e) => {
                    let finalRaw = '';
                    let interimRaw = '';
                    for (let i = e.resultIndex; i < e.results.length; ++i) {
                        if (e.results[i].isFinal) finalRaw += e.results[i][0].transcript;
                        else interimRaw += e.results[i][0].transcript;
                    }
                    if (ws && ws.readyState === WebSocket.OPEN) {
                        if (finalRaw) {
                            const processedFinal = processText(finalRaw);
                            ws.send(JSON.stringify({ type:'caption', text: processedFinal, isFinal: true, source: video.src }));
                            log('💬 ' + processedFinal, 'final');
                        }
                        if (interimRaw) {
                            ws.send(JSON.stringify({ type:'caption', text: interimRaw, isFinal: false, source: video.src }));
                        }
                    }
                };
                try { recognition.start(); } catch(e) {
                    setTimeout(initRecognition, 1000);
                }
            };

            if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                navigator.mediaDevices.getUserMedia({ audio: true }).then(() => {
                    log('🎙️ Micro đã sẵn sàng', 'info');
                }).catch((err) => {
                    log('ℹ️ getUserMedia: ' + err.message, 'info');
                }).finally(() => {
                    initRecognition();
                });
            } else {
                initRecognition();
            }
        }

        function loadVideo(url) {
            log('▶? ?ang tải nguồn: ' + url, 'info');
            if(hls) { hls.destroy(); hls = null; }

            if (Hls.isSupported()) {
                hls = new Hls({ debug: false, enableWorker: true, lowLatencyMode: true, backBufferLength: 90 });
                hls.loadSource(url);
                hls.attachMedia(video);
                hls.on(Hls.Events.MANIFEST_PARSED, () => {
                    log('✅ ?ã nhận tín hiệu Video', 'info');
                    video.muted = false; 
                    video.play().catch(() => {
                        video.muted = true; 
                        video.play();
                    });
                });
                hls.on(Hls.Events.ERROR, (event, data) => {
                    if (data.fatal) {
                        switch (data.type) {
                            case Hls.ErrorTypes.NETWORK_ERROR: hls.startLoad(); break;
                            case Hls.ErrorTypes.MEDIA_ERROR: hls.recoverMediaError(); break;
                            default: hls.destroy(); break;
                        }
                    }
                });
            } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                video.src = url;
                video.addEventListener('loadedmetadata', () => video.play());
            }
        }

        function startStt() {
            if (!window.webkitSpeechRecognition) return log('�?� Trình duyệt không hỗ trợ STT', 'err');
            
            recognition = new webkitSpeechRecognition();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = 'vi-VN';

            recognition.onstart = () => log('🎙�? STT đang lắng nghe...', 'info');
            recognition.onerror = (e) => { if (e.error !== 'no-speech') log('⚠�? Lỗi Mic: ' + e.error, 'err'); };
            recognition.onend = () => setTimeout(() => { try{recognition.start()}catch{} }, 1000);
            
            recognition.onresult = (e) => {
                let finalRaw = '';
                let interimRaw = '';
                for (let i = e.resultIndex; i < e.results.length; ++i) {
                    if (e.results[i].isFinal) finalRaw += e.results[i][0].transcript;
                    else interimRaw += e.results[i][0].transcript;
                }
                if (ws && ws.readyState === WebSocket.OPEN) {
                    if (finalRaw) {
                        const processedFinal = processText(finalRaw);
                        ws.send(JSON.stringify({ type:'caption', text: processedFinal, isFinal: true, source: video.src }));
                        log('�? ' + processedFinal, 'final');
                    }
                    if (interimRaw) {
                        ws.send(JSON.stringify({ type:'caption', text: interimRaw, isFinal: false, source: video.src }));
                    }
                }
            };
            try { recognition.start(); } catch{}
        }

        window.onload = () => {
            connectWs();
            startStt();
            const p = new URLSearchParams(location.search);
            if(p.get('source')) loadVideo(p.get('source'));
        };
    </script>
</body>
</html>
    `;

    sttApp.get("/", (req, res) => {
        res.send(sttHtmlContent);
    });

    const server = sttApp.listen(port, () => {
        sendToRenderer(
            "tools-log",
            `[STT-Server] Server running at http://localhost:${port}`,
        );
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`[STT-Server] Cổng ${port} đang bị chiếm, thử d�?n dẹp...`);
            killPort(port);
            setTimeout(() => {
                server.close();
                server.listen(port);
            }, 1000);
        } else {
            console.error(`[STT-Server] Lỗi không xác định:`, err);
        }
    });
}

// --- MULTIMODAL AI AGENT ---
let aiAgentProcess = null;
const aiAgentConfigPath = path.join(app.getPath('userData'), 'ai_agent_config.json');

// Config này chứa Secret API Key + token proxy Anthropic/Umodelverse, nên phải mã hóa
// trước khi ghi ra đĩa (safeStorage dùng keychain/DPAPI/libsecret của OS, không phải mã hóa tự chế).
// File cũ (chưa có "encrypted") vẫn đọc được để không phá cấu hình có sẵn của user.
function readAiAgentConfig() {
    try {
        if (!fs.existsSync(aiAgentConfigPath)) return {};
        const raw = fs.readFileSync(aiAgentConfigPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.encrypted === 'string') {
            if (!safeStorage.isEncryptionAvailable()) {
                console.error('[AI Agent] Không thể giải mã config: safeStorage không khả dụng trên hệ thống này.');
                return {};
            }
            const decrypted = safeStorage.decryptString(Buffer.from(parsed.encrypted, 'base64'));
            return JSON.parse(decrypted);
        }
        return parsed;
    } catch (e) {
        console.error('[AI Agent] Lỗi đọc config:', e);
        return {};
    }
}

function writeAiAgentConfig(data) {
    if (safeStorage.isEncryptionAvailable()) {
        const encrypted = safeStorage.encryptString(JSON.stringify(data)).toString('base64');
        fs.writeFileSync(aiAgentConfigPath, JSON.stringify({ encrypted }), 'utf8');
    } else {
        console.warn('[AI Agent] safeStorage không khả dụng, lưu config dạng plaintext (không mã hóa được).');
        fs.writeFileSync(aiAgentConfigPath, JSON.stringify(data), 'utf8');
    }
}

function isAiAgentEnabled() {
    try {
        const data = readAiAgentConfig();
        return data.enable === true;
    } catch (err) { }
    return false;
}

function startAiAgent() {
    // AI Agent chạy trực tiếp qua AGY CLI hoặc Claude CLI trên máy cục bộ
    console.log('[AI Agent] Sử dụng CLI cục bộ (AGY CLI / Claude CLI).');
}

function stopAiAgent() {
    cancelAllLocalCliAgents();
    if (aiAgentProcess) {
        try {
            aiAgentProcess.kill('SIGKILL');
            aiAgentProcess = null;
        } catch (e) { }
    }
    console.log('[AI Agent] Đã tắt và dừng mọi tiến trình CLI cục bộ.');
}

ipcMain.handle('toggle-ai-agent', (event, enable, apiKey, extra) => {
    try {
        const prev = readAiAgentConfig();
        const configData = { ...prev, enable: !!enable };
        if (apiKey !== undefined) configData.apiKey = apiKey;
        if (extra && extra.cliEngine) configData.cliEngine = extra.cliEngine;
        if (extra && extra.model) configData.model = extra.model;
        if (extra && extra.maxTurns !== undefined) configData.maxTurns = Number(extra.maxTurns) || 25;
        if (extra && extra.umodelverseUrl) configData.umodelverseUrl = extra.umodelverseUrl;
        if (extra && extra.umodelverseKey) configData.umodelverseKey = extra.umodelverseKey;
        writeAiAgentConfig(configData);
        if (enable) {
            if (!isMainRegisteredLicenseValid(currentLicense)) {
                stopAiAgent();
                return { success: false, error: 'Cần kích hoạt License Key còn hạn để bật AI Agent.' };
            }
            startAiAgent();
        } else {
            stopAiAgent();
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('is-ai-agent-active', async () => {
    try {
        const cliStatus = await detectLocalClis(false);
        const exists = !!(cliStatus.agy.installed || cliStatus.claude.installed);
        const enabled = isAiAgentEnabled();
        let cliEngine = 'auto';
        let apiKey = '';
        try {
            const data = readAiAgentConfig();
            if (data.cliEngine) cliEngine = data.cliEngine;
            if (data.apiKey) apiKey = data.apiKey;
        } catch(e) {}
        return { exists, enabled, active: enabled && exists, cliEngine, cliStatus, apiKey };
    } catch (e) {
        return { exists: false, enabled: false, active: false };
    }
});

// --- COLAB GPU AGENT PLUGIN ---
let colabAgentProcess = null;

function isColabAgentEnabled() {
    try {
        const configPath = path.join(os.homedir(), "Documents", "ai.type", "data", "colab", "agent_config.json");
        if (fs.existsSync(configPath)) {
            const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            return data.enable !== false;
        }
    } catch(e) {}
    return true;
}

async function startColabAgent() {
    try {
        let mcpClientRef = null;
        try {
            mcpClientRef = require('./mcp-client').colabMcpClient;
        } catch (_) {}

        const res = await startColabDaemonServer({
            port: 7868,
            host: '127.0.0.1',
            vaultLoader,
            mcpClient: mcpClientRef
        });
        if (res && res.running) {
            return res;
        }
    } catch (e) {
        console.error('[Colab Agent Plugin] Lỗi khởi chạy built-in daemon:', e);
    }
    return { running: false };
}

function stopColabAgent() {
    stopColabDaemonServer();
    if (colabAgentProcess) {
        try {
            colabAgentProcess.kill('SIGKILL');
            colabAgentProcess = null;
        } catch (e) {}
    }
    console.log('[Colab Agent Plugin] Đã dừng');
}

// --- ZALO AUTO REPLY PLUGIN ---
let zaloPluginProcess = null;
const zaloPluginConfigPath = path.join(app.getPath('userData'), 'zalo_plugin_config.json');

function isZaloPluginEnabled() {
    if (fs.existsSync(zaloPluginConfigPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(zaloPluginConfigPath, 'utf8'));
            return !!data.enable;
        } catch (e) {
            return false;
        }
    }
    return false;
}

function getZaloPluginMode() {
    if (fs.existsSync(zaloPluginConfigPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(zaloPluginConfigPath, 'utf8'));
            return data.mode || 'tool';
        } catch (e) {
            return 'tool';
        }
    }
    return 'tool';
}

let zaloPluginRestartCount = 0;
let zaloPluginRestartTimeout = null;

function startZaloPlugin() {
    if (zaloPluginProcess) return;
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        const userBinaryPath = path.join(userPluginsDir, 'zalo_auto_reply_linux');
        const devBinaryPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'dist', 'zalo_auto_reply_linux');
        const devScriptPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'zalo_auto_reply.py');

        let binaryPath = '';
        let cmd = '';
        let args = [];

        if (fs.existsSync(userBinaryPath)) {
            binaryPath = userBinaryPath;
            cmd = binaryPath;
        }

        if (cmd) {
            zaloPluginProcess = spawn(cmd, args, { stdio: 'pipe' });
            console.log(`[Zalo Plugin] Khởi chạy: ${cmd} ${args.join(' ')}`);

            zaloPluginProcess.stdout.on('data', (data) => console.log(`[Zalo Plugin] ${data}`));
            zaloPluginProcess.stderr.on('data', (data) => console.error(`[Zalo Plugin] ${data}`));

            zaloPluginProcess.on('error', (err) => {
                console.error('[Zalo Plugin] Lỗi khởi chạy:', err);
                zaloPluginProcess = null;
            });

            zaloPluginProcess.on('exit', (code) => {
                console.log(`[Zalo Plugin] Đã thoát với mã ${code}`);
                zaloPluginProcess = null;

                if (isZaloPluginEnabled() && zaloPluginRestartCount < 5) {
                    zaloPluginRestartCount++;
                    console.log(`[Zalo Plugin] Đang thử khởi động lại lần thứ ${zaloPluginRestartCount}/5 sau 3 giây...`);
                    if (zaloPluginRestartTimeout) clearTimeout(zaloPluginRestartTimeout);
                    zaloPluginRestartTimeout = setTimeout(() => {
                        startZaloPlugin();
                    }, 3000);
                } else if (zaloPluginRestartCount >= 5) {
                    console.error('[Zalo Plugin] Khởi động lại thất bại quá 5 lần. Dừng lại.');
                }
            });

            // Reset restart count if runs successfully for 10 seconds
            setTimeout(() => {
                if (zaloPluginProcess && !zaloPluginProcess.killed) {
                    zaloPluginRestartCount = 0;
                }
            }, 10000);
        } else {
            console.warn('[Zalo Plugin] Không tìm thấy file nguồn cài đặt plugin.');
        }
    } catch (e) {
        console.error('[Zalo Plugin] Lỗi start:', e);
    }
}

function stopZaloPlugin() {
    if (zaloPluginProcess) {
        try {
            zaloPluginProcess.kill('SIGKILL');
            zaloPluginProcess = null;
            console.log('[Zalo Plugin] Đã tắt');
        } catch (e) {}
    }
}

ipcMain.handle('toggle-zalo-plugin', (event, enable, mode) => {
    try {
        const targetMode = mode || 'tool';
        if (enable) {
            const zaloBinaryPath = path.join(os.homedir(), "Documents", "ai.type", "plugins", 'zalo_auto_reply_linux');
            if (!fs.existsSync(zaloBinaryPath)) {
                return { success: false, error: 'Chưa tìm thấy file plugin Quản lý Zalo trong thư mục Documents/ai.type/plugins nên không thể kích hoạt.' };
            }
        }
        fs.writeFileSync(zaloPluginConfigPath, JSON.stringify({ enable, mode: targetMode }), 'utf8');
        if (enable) {
            startZaloPlugin();
        } else {
            stopZaloPlugin();
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// --- 100 TIKTOKERS PLUGIN ---
let tiktokPluginProcess = null;
const tiktokPluginConfigPath = path.join(app.getPath('userData'), 'tiktok_plugin_config.json');

function isTiktokPluginEnabled() {
    if (fs.existsSync(tiktokPluginConfigPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(tiktokPluginConfigPath, 'utf8'));
            return !!data.enable;
        } catch (e) {
            return false;
        }
    }
    return false;
}

function startTiktokPlugin() {
    if (tiktokPluginProcess) return;
    const launch = () => {
        if (tiktokPluginProcess) return;
        try {
            const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
            const tiktokBinaryName = process.platform === 'win32' ? '100tiktok-win.exe' : (process.platform === 'darwin' ? '100tiktok-mac' : '100tiktok-linux');
            const candidateBinaries = [
                path.join(userPluginsDir, tiktokBinaryName),
                path.join(userPluginsDir, '100tiktok-linux'),
                path.join(userPluginsDir, '100tiktok_linux'),
                path.join(userPluginsDir, '100tiktok.exe'),
                path.join(userPluginsDir, '100tiktok')
            ].filter(Boolean);
            
            let binaryPath = candidateBinaries.find(p => fs.existsSync(p));
            let cmd = '';
            let args = ['--port', '48921'];

            if (binaryPath) {
                try {
                    fs.chmodSync(binaryPath, 0o755);
                } catch(e) {}
                cmd = binaryPath;
            }

            if (cmd) {
                if (!isDevInstance) {
                    killPort(48921);
                }
                tiktokPluginProcess = spawn(cmd, args, { stdio: 'pipe' });
                console.log(`[100 TikTokers Plugin] Khởi chạy: ${cmd} ${args.join(' ')}`);

                tiktokPluginProcess.stdout.on('data', (data) => console.log(`[100 TikTokers Plugin] ${data}`));
                tiktokPluginProcess.stderr.on('data', (data) => console.error(`[100 TikTokers Plugin] ${data}`));

                tiktokPluginProcess.on('error', (err) => {
                    console.error('[100 TikTokers Plugin] Lỗi khởi chạy:', err);
                    tiktokPluginProcess = null;
                });

                tiktokPluginProcess.on('exit', (code) => {
                    console.log(`[100 TikTokers Plugin] Đã thoát với mã ${code}`);
                    tiktokPluginProcess = null;
                });
            } else {
                console.warn('[100 TikTokers Plugin] Không tìm thấy file 100tiktok-linux trong Documents/ai.type/plugins.');
            }
        } catch (e) {
            console.error('[100 TikTokers Plugin] Lỗi start:', e);
        }
    };

    if (isDevInstance) {
        isLocalPortInUse(48921).then((inUse) => {
            if (inUse) {
                console.log('[100 TikTokers Plugin] (Dev) Cổng 48921 đang chạy từ bản khác, tái sử dụng.');
                return;
            }
            launch();
        }).catch(() => launch());
        return;
    }

    launch();
}

function stopTiktokPlugin() {
    if (tiktokPluginProcess) {
        try {
            tiktokPluginProcess.kill('SIGKILL');
            tiktokPluginProcess = null;
            console.log('[100 TikTokers Plugin] Đã tắt');
        } catch (e) {}
    }
    if (!isDevInstance) {
        killPort(48921);
    }
}

ipcMain.handle('toggle-tiktok-plugin', (event, enable) => {
    try {
        if (enable) {
            const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
            const tiktokBinaryName = process.platform === 'win32' ? '100tiktok-win.exe' : (process.platform === 'darwin' ? '100tiktok-mac' : '100tiktok-linux');
            const tiktokFound = [
                path.join(userPluginsDir, tiktokBinaryName),
                path.join(userPluginsDir, '100tiktok-linux'),
                path.join(userPluginsDir, '100tiktok_linux'),
                path.join(userPluginsDir, '100tiktok.exe'),
                path.join(userPluginsDir, '100tiktok')
            ].some(p => fs.existsSync(p));
            if (!tiktokFound) {
                return { success: false, error: 'Chưa tìm thấy file plugin 100 TikTokers trong thư mục Documents/ai.type/plugins nên không thể kích hoạt.' };
            }
        }
        fs.writeFileSync(tiktokPluginConfigPath, JSON.stringify({ enable }), 'utf8');
        if (enable) {
            startTiktokPlugin();
        } else {
            stopTiktokPlugin();
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-plugins-status', async (event) => {
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        
        // Zalo Reply Plugin
        const userBinaryPath = path.join(userPluginsDir, 'zalo_auto_reply_linux');
        const devBinaryPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'dist', 'zalo_auto_reply_linux');
        const devScriptPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'zalo_auto_reply.py');
        const installed = fs.existsSync(userBinaryPath);
        const canInstall = fs.existsSync(devBinaryPath) || fs.existsSync(devScriptPath);
        const enabled = isZaloPluginEnabled();
        
        // AI Agent Plugin: chạy trực tiếp qua AGY CLI hoặc Claude CLI trên máy cục bộ
        const cliStatus = await detectLocalClis(false);
        const agentInstalled = !!(cliStatus.agy.installed || cliStatus.claude.installed);
        // Chỉ hiện nút Gỡ cài đặt khi có file binary cũ trong Documents/ai.type/plugins
        const agentBinaryName = process.platform === 'win32' ? 'ai_agent_win.exe' : (process.platform === 'darwin' ? 'ai_agent_macos' : 'ai_agent_linux');
        const agentHasBinary = [
            path.join(userPluginsDir, agentBinaryName),
            path.join(userPluginsDir, 'ai_agent_linux'),
            path.join(userPluginsDir, 'ai_agent.exe'),
            path.join(userPluginsDir, 'ai_agent')
        ].some(p => fs.existsSync(p));
        const agentCanInstall = true;
        // enabled = boolean khi máy đã có config cục bộ (nguồn chân lý của máy này),
        // null khi chưa từng có config (máy mới) để UI nhận trạng thái đồng bộ từ tài khoản
        const agentConfigExists = fs.existsSync(aiAgentConfigPath);
        const agentEnabled = agentConfigExists ? isAiAgentEnabled() : null;
        let agentApiKey = '';
        let agentCliEngine = 'auto';
        try {
            const data = readAiAgentConfig();
            if (data.apiKey) agentApiKey = data.apiKey;
            if (data.cliEngine) agentCliEngine = data.cliEngine;
        } catch(e) {}

        // Colab Agent Plugin
        const colabBinaryName = process.platform === 'win32' ? 'colab-agent-win.exe' : (process.platform === 'darwin' ? 'colab-agent-macos' : 'colab-agent-linux');
        const colabLegacyName = process.platform === 'win32' ? 'colab_agent.exe' : (process.platform === 'darwin' ? 'colab_agent_macos' : 'colab_agent_linux');
        const userColabPath = path.join(userPluginsDir, colabLegacyName);
        const userColabScript = path.join(userPluginsDir, 'colab_agent.py');

        const userColabFoundBinary = [
            path.join(userPluginsDir, colabBinaryName),
            userColabPath,
            path.join(userPluginsDir, 'colab-agent-linux'),
            path.join(userPluginsDir, 'colab_agent_linux')
        ].find(p => p && fs.existsSync(p));

        const hasBinaryColabAgent = !!userColabFoundBinary;
        const colabInstalled = hasBinaryColabAgent || fs.existsSync(userColabScript);
        const colabCanInstall = true;
        const colabEnabled = isColabAgentEnabled();
        let colabVersion = COLAB_DAEMON_VERSION || '1.1.0';
        try {
            const cp = require('child_process');
            let binToProbe = userColabFoundBinary;

            if (binToProbe) {
                const stat = fs.statSync(binToProbe);
                const cacheKey = `${binToProbe}:${stat.mtimeMs}`;
                if (!global.__colabVersionCache || global.__colabVersionCache.key !== cacheKey) {
                    const out = await new Promise((resolve) => {
                        cp.execFile(binToProbe, ['--version'], { timeout: 1500, encoding: 'utf8' }, (err, stdout) => {
                            resolve(err ? '' : (stdout || ''));
                        });
                    });
                    const parsedVer = (out && out.trim()) ? out.trim().split(/\s+/).pop() : colabVersion;
                    global.__colabVersionCache = { key: cacheKey, version: parsedVer || colabVersion };
                }
                colabVersion = global.__colabVersionCache.version;
            } else {
                const manifestPath = path.join(userPluginsDir, 'colab_agent.json');
                if (fs.existsSync(manifestPath)) {
                    colabVersion = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).version || colabVersion;
                }
            }
        } catch(e) {}

        const tiktokBinaryName = process.platform === 'win32' ? '100tiktok-win.exe' : (process.platform === 'darwin' ? '100tiktok-mac' : '100tiktok-linux');
        const tiktokFound = [
            path.join(userPluginsDir, tiktokBinaryName),
            path.join(userPluginsDir, '100tiktok-linux'),
            path.join(userPluginsDir, '100tiktok_linux'),
            path.join(userPluginsDir, '100tiktok.exe'),
            path.join(userPluginsDir, '100tiktok')
        ].some(p => p && fs.existsSync(p));

        return [
            {
                id: 'zalo_reply',
                name: 'Quản lý Zalo',
                description: 'Tự động đọc và trả lời tin nhắn Zalo thông minh.',
                installed,
                canInstall,
                enabled,
                mode: getZaloPluginMode(),
                version: '1.0'
            },
            {
                id: 'ai_agent',
                name: 'AI Agent',
                description: 'Chạy trực tiếp qua AGY CLI hoặc Claude CLI trên máy cục bộ.',
                installed: agentInstalled,
                hasBinary: agentHasBinary,
                canInstall: agentCanInstall,
                enabled: agentEnabled,
                hasConfig: agentConfigExists,
                apiKey: agentApiKey,
                cliEngine: agentCliEngine,
                cliStatus,
                version: '2.0'
            },
            {
                id: 'colab_agent',
                name: 'Colab GPU Agent',
                description: 'Tự động hóa kết nối Google Colab GPU, bóc tách MinerU và thực thi code từ xa.',
                installed: colabInstalled,
                hasBinary: hasBinaryColabAgent,
                canInstall: colabCanInstall,
                enabled: colabEnabled,
                version: colabVersion
            },
            {
                id: 'tiktok_100',
                name: '100 TikTokers',
                description: 'Tự động hóa theo dõi, phân tích xu hướng và khai thác nội dung từ 100 kênh TikTok.',
                installed: tiktokFound,
                canInstall: true,
                enabled: isTiktokPluginEnabled(),
                version: '1.0'
            }
        ];
    } catch (e) {
        return [];
    }
});

ipcMain.handle('install-plugin', async (event, pluginId) => {
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        fs.mkdirSync(userPluginsDir, { recursive: true });

        if (pluginId === 'zalo_reply') {
            const userBinaryPath = path.join(userPluginsDir, 'zalo_auto_reply_linux');
            const devBinaryPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'dist', 'zalo_auto_reply_linux');
            const devScriptPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'zalop', 'zalo_auto_reply.py');
            
            if (fs.existsSync(devBinaryPath)) {
                fs.copyFileSync(devBinaryPath, userBinaryPath);
                return { success: true, message: 'Đã cài đặt plugin thành công!' };
            } else if (fs.existsSync(devScriptPath)) {
                const destScriptPath = path.join(userPluginsDir, 'zalo_auto_reply.py');
                fs.copyFileSync(devScriptPath, destScriptPath);
                return { success: true, message: 'Đã sao chép tệp mã nguồn vào Documents/ai.type/plugins!' };
            }
            return { success: false, error: 'Không tìm thấy file nguồn cài đặt plugin.' };
        } else if (pluginId === 'ai_agent') {
            const cliStatus = await detectLocalClis(true);
            const found = [];
            if (cliStatus.agy.installed) found.push(`AGY CLI (${cliStatus.agy.version || cliStatus.agy.path})`);
            if (cliStatus.claude.installed) found.push(`Claude CLI (${cliStatus.claude.version || cliStatus.claude.path})`);
            if (found.length > 0) {
                return { success: true, message: `AI Agent cục bộ đã sẵn sàng: ${found.join(', ')}.` };
            }
            return { success: false, error: 'Chưa tìm thấy lệnh "agy" hoặc "claude" trên máy. Vui lòng cài đặt AGY CLI hoặc Claude CLI trước.' };
        } else if (pluginId === 'colab_agent') {
            const binaryName = process.platform === 'win32' ? 'colab-agent-win.exe' : (process.platform === 'darwin' ? 'colab-agent-macos' : 'colab-agent-linux');
            const legacyBinaryName = process.platform === 'win32' ? 'colab_agent.exe' : (process.platform === 'darwin' ? 'colab_agent_macos' : 'colab_agent_linux');
            const userBinaryPath = path.join(userPluginsDir, legacyBinaryName);

            const sourceCandidates = [
                process.resourcesPath ? path.join(process.resourcesPath, binaryName) : null,
                process.resourcesPath ? path.join(process.resourcesPath, legacyBinaryName) : null,
                path.resolve(__dirname, '..', binaryName),
                path.resolve(__dirname, '..', legacyBinaryName),
                path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'colab', 'dist', 'colab_agent_linux')
            ].filter(Boolean);

            const foundSource = sourceCandidates.find(p => fs.existsSync(p));
            const devScriptPath = path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'colab', 'colab_agent.py');
            
            if (foundSource) {
                fs.copyFileSync(foundSource, userBinaryPath);
                if (process.platform !== 'win32') {
                    try { fs.chmodSync(userBinaryPath, 0o755); } catch(e) {}
                }
                startColabAgent();
                return { success: true, message: 'Đã cài đặt Colab GPU Agent thành công!' };
            } else if (fs.existsSync(devScriptPath)) {
                const destScriptPath = path.join(userPluginsDir, 'colab_agent.py');
                fs.copyFileSync(devScriptPath, destScriptPath);
                if (process.platform !== 'win32') {
                    try { fs.chmodSync(destScriptPath, 0o755); } catch(e) {}
                }
                startColabAgent();
                return { success: true, message: 'Đã sao chép mã nguồn Colab Agent vào Documents/ai.type/plugins!' };
            } else {
                await startColabAgent();
                const hasColabCli = !!resolveColabCliBinary();
                if (hasColabCli) {
                    return { success: true, message: 'Colab GPU Agent tích hợp đã sẵn sàng!' };
                }
                return { success: false, error: 'Chưa tìm thấy lệnh "colab" (colab-cli) trên máy. Vui lòng cài đặt colab-cli trước.' };
            }
        } else if (pluginId === 'tiktok_100') {
            const tiktokBinaryName = process.platform === 'win32' ? '100tiktok-win.exe' : (process.platform === 'darwin' ? '100tiktok-mac' : '100tiktok-linux');
            const destBinaryPath = path.join(userPluginsDir, tiktokBinaryName);

            const sourceCandidates = [
                process.resourcesPath ? path.join(process.resourcesPath, tiktokBinaryName) : null,
                process.resourcesPath ? path.join(process.resourcesPath, '100tiktok-linux') : null,
                path.resolve(__dirname, '..', tiktokBinaryName),
                path.resolve(__dirname, '..', '100tiktok-linux'),
                path.join(__dirname, '..', '..', '..', 'apps', 'plugins', '100 tiktokers', 'dist', '100tiktok-linux'),
                path.join(__dirname, '..', '..', '..', 'apps', 'plugins', '100 tiktokers', 'dist', 'windows', '100tiktok-win.exe')
            ].filter(Boolean);

            const foundSource = sourceCandidates.find(p => fs.existsSync(p));
            if (foundSource) {
                fs.copyFileSync(foundSource, destBinaryPath);
                if (process.platform !== 'win32') {
                    try { fs.chmodSync(destBinaryPath, 0o755); } catch(e) {}
                }
                startTiktokPlugin();
                return { success: true, message: 'Đã cài đặt 100 TikTokers thành công!' };
            }
            return { success: false, error: 'Không tìm thấy file nguồn 100 TikTokers.' };
        }
        return { success: false, error: 'Plugin không xác định.' };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// Đảm bảo tạo thư mục profile trên đĩa khi người dùng nhập danh sách
ipcMain.handle('create-profile-dirs', async (event, { profilesRoot, profiles }) => {
    try {
        const root = profilesRoot || (process.platform === 'win32' ? 'D:\\OperaProfiles' : path.join(os.homedir(), 'OperaProfiles'));
        if (!fs.existsSync(root)) {
            fs.mkdirSync(root, { recursive: true });
        }
        const created = [];
        if (Array.isArray(profiles)) {
            for (const p of profiles) {
                if (!p || typeof p !== 'string') continue;
                const pDir = path.join(root, p.trim());
                if (!fs.existsSync(pDir)) {
                    fs.mkdirSync(pDir, { recursive: true });
                    created.push(p.trim());
                }
            }
        }
        return { success: true, createdCount: created.length, root };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('uninstall-plugin', async (event, pluginId) => {
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        if (pluginId === 'zalo_reply') {
            const userBinaryPath = path.join(userPluginsDir, 'zalo_auto_reply_linux');
            const userScriptPath = path.join(userPluginsDir, 'zalo_auto_reply.py');
            
            stopZaloPlugin();
            stopZaloBackgroundWindow();
            if (targetWindow && !targetWindow.isDestroyed() && targetWindow.webContents.getURL().includes("zalo.me")) {
                targetWindow.destroy();
            }
            
            if (fs.existsSync(userBinaryPath)) {
                fs.unlinkSync(userBinaryPath);
            }
            if (fs.existsSync(userScriptPath)) {
                fs.unlinkSync(userScriptPath);
            }
            fs.writeFileSync(zaloPluginConfigPath, JSON.stringify({ enable: false, mode: 'tool' }), 'utf8');
            return { success: true, message: 'Đã gỡ cài đặt plugin thành công!' };
        } else if (pluginId === 'ai_agent') {
            stopAiAgent();
            writeAiAgentConfig({ enable: false });
            return { success: true, message: 'Đã gỡ cài đặt plugin thành công!' };
        } else if (pluginId === 'colab_agent') {
            stopColabAgent();
            const colabFiles = [
                path.join(userPluginsDir, 'colab_agent_linux'),
                path.join(userPluginsDir, 'colab-agent-linux'),
                path.join(userPluginsDir, 'colab_agent.exe'),
                path.join(userPluginsDir, 'colab-agent-win.exe'),
                path.join(userPluginsDir, 'colab_agent_macos'),
                path.join(userPluginsDir, 'colab-agent-macos'),
                path.join(userPluginsDir, 'colab_agent.py'),
                path.join(userPluginsDir, 'colab_agent.json')
            ];
            colabFiles.forEach(f => {
                if (fs.existsSync(f)) {
                    try { fs.unlinkSync(f); } catch(e) {}
                }
            });
            return { success: true, message: 'Đã gỡ cài đặt Colab Agent thành công!' };
        } else if (pluginId === 'tiktok_100') {
            stopTiktokPlugin();
            const candidateBinaries = [
                path.join(userPluginsDir, '100tiktok-linux'),
                path.join(userPluginsDir, '100tiktok_linux'),
                path.join(userPluginsDir, '100tiktok.exe'),
                path.join(userPluginsDir, '100tiktok')
            ];
            candidateBinaries.forEach(p => {
                if (fs.existsSync(p)) {
                    try { fs.unlinkSync(p); } catch(e) {}
                }
            });
            fs.writeFileSync(tiktokPluginConfigPath, JSON.stringify({ enable: false }), 'utf8');
            return { success: true, message: 'Đã gỡ cài đặt plugin 100 TikTokers thành công!' };
        }
        return { success: false, error: 'Plugin không xác định.' };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('toggle-colab-agent', (event, enable) => {
    try {
        const configDir = path.join(os.homedir(), "Documents", "ai.type", "data", "colab");
        fs.mkdirSync(configDir, { recursive: true });
        const configPath = path.join(configDir, "agent_config.json");
        let cfg = {};
        if (fs.existsSync(configPath)) {
            try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch(e) {}
        }
        cfg.enable = enable;
        fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), 'utf8');

        if (enable) {
            startColabAgent();
        } else {
            stopColabAgent();
        }
        return { success: true };
    } catch(e) {
        return { success: false, error: e.message };
    }
});

function readColabDiskAccounts() {
    try {
        const accountsJsonPath = path.join(os.homedir(), ".config", "colab-cli", "accounts", "accounts.json");
        const tokenPath = path.join(os.homedir(), ".config", "colab-cli", "token.json");
        let accounts = [];
        let activeEmail = '';
        if (fs.existsSync(accountsJsonPath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(accountsJsonPath, 'utf8'));
                accounts = parsed.accounts || [];
                activeEmail = parsed.active_email || '';
            } catch(e) {}
        }
        const hasToken = fs.existsSync(tokenPath);
        return {
            authenticated: hasToken && accounts.length > 0,
            token_path: tokenPath,
            accounts,
            active_email: activeEmail
        };
    } catch(e) {
        return { authenticated: false, accounts: [], active_email: '' };
    }
}

ipcMain.handle('get-colab-auth-status', async () => {
    try {
        try {
            const resp = await fetch('http://127.0.0.1:7868/auth_status');
            if (resp.ok) {
                const data = await resp.json();
                if (data && Array.isArray(data.accounts) && data.accounts.length > 0) {
                    return data;
                }
            }
        } catch(e) {}
        
        // Fallback đọc trực tiếp từ file trên ổ đĩa để danh sách tài khoản không bao giờ bị mất
        const diskData = readColabDiskAccounts();
        return diskData;
    } catch(e) {
        return readColabDiskAccounts();
    }
});

ipcMain.handle('switch-colab-account', async (event, email) => {
    try {
        try {
            const resp = await fetch('http://127.0.0.1:7868/switch_account', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            if (resp.ok) {
                const data = await resp.json();
                if (data && data.success) return data;
            }
        } catch(e) {}

        // Fallback thực hiện đổi trực tiếp trên đĩa nếu daemon đang tắt
        const accountsDir = path.join(os.homedir(), ".config", "colab-cli", "accounts");
        const accountsJsonPath = path.join(accountsDir, "accounts.json");
        const targetTokenFile = path.join(accountsDir, `${email}.json`);
        const mainTokenFile = path.join(os.homedir(), ".config", "colab-cli", "token.json");

        if (fs.existsSync(targetTokenFile)) {
            fs.copyFileSync(targetTokenFile, mainTokenFile);
        }
        if (fs.existsSync(accountsJsonPath)) {
            const idx = JSON.parse(fs.readFileSync(accountsJsonPath, 'utf8'));
            idx.active_email = email;
            if (Array.isArray(idx.accounts)) {
                for (const acc of idx.accounts) {
                    acc.status = (acc.email === email) ? 'active' : 'ready';
                }
            }
            fs.writeFileSync(accountsJsonPath, JSON.stringify(idx, null, 2), 'utf8');
            return { success: true, active_email: email, accounts: idx.accounts || [] };
        }
        return { success: false, error: 'Không tìm thấy file cấu hình tài khoản.' };
    } catch(e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('remove-colab-account', async (event, email) => {
    try {
        try {
            const resp = await fetch('http://127.0.0.1:7868/remove_account', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            if (resp.ok) {
                const data = await resp.json();
                if (data && data.success) return data;
            }
        } catch(e) {}

        // Fallback thực hiện xóa trực tiếp trên đĩa nếu daemon đang tắt
        const accountsDir = path.join(os.homedir(), ".config", "colab-cli", "accounts");
        const accountsJsonPath = path.join(accountsDir, "accounts.json");
        const targetTokenFile = path.join(accountsDir, `${email}.json`);
        const mainTokenFile = path.join(os.homedir(), ".config", "colab-cli", "token.json");

        if (fs.existsSync(targetTokenFile)) {
            try { fs.unlinkSync(targetTokenFile); } catch(e) {}
        }
        if (fs.existsSync(accountsJsonPath)) {
            const idx = JSON.parse(fs.readFileSync(accountsJsonPath, 'utf8'));
            idx.accounts = (idx.accounts || []).filter(a => a.email !== email);
            if (idx.active_email === email) {
                if (idx.accounts.length > 0) {
                    const newActive = idx.accounts[0].email;
                    idx.active_email = newActive;
                    idx.accounts[0].status = 'active';
                    const newFile = path.join(accountsDir, `${newActive}.json`);
                    if (fs.existsSync(newFile)) {
                        fs.copyFileSync(newFile, mainTokenFile);
                    }
                } else {
                    idx.active_email = '';
                    if (fs.existsSync(mainTokenFile)) {
                        try { fs.unlinkSync(mainTokenFile); } catch(e) {}
                    }
                }
            }
            fs.writeFileSync(accountsJsonPath, JSON.stringify(idx, null, 2), 'utf8');
            return { success: true, active_email: idx.active_email || '', accounts: idx.accounts || [] };
        }
        return { success: true, active_email: '', accounts: [] };
    } catch(e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('login-colab-google', async () => {
    try {
        const { shell } = require('electron');
        await startColabAgent();
        
        // Polling đợi daemon sẵn sàng (thử tối đa 12 lần, mỗi lần 500ms = 6 giây)
        let authUrl = null;
        for (let attempt = 0; attempt < 12; attempt++) {
            await new Promise(r => setTimeout(r, 500));
            try {
                const resp = await fetch('http://127.0.0.1:7868/auth_url', { signal: AbortSignal.timeout(1000) });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data && data.auth_url) {
                        authUrl = data.auth_url;
                        break;
                    }
                }
            } catch(e) {}
        }

        if (!authUrl) {
            return { success: false, error: 'Không thể kết nối tới Colab Agent Daemon. Hãy đảm bảo binary Colab Agent có quyền thực thi và cổng 7868 không bị chặn.' };
        }

        // Mở trình duyệt mặc định của hệ điều hành (Chrome/Firefox/Edge)
        await shell.openExternal(authUrl);

        return { success: true, authUrl };
    } catch(e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('exchange-colab-code', async (event, code) => {
    try {
        if (!code || !code.trim()) {
            return { success: false, error: 'Mã xác thực không hợp lệ.' };
        }
        
        const resp = await fetch('http://127.0.0.1:7868/exchange_token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: code.trim() })
        });

        const data = await resp.json();
        if (resp.ok && data.success) {
            return { success: true, message: 'Đã liên kết Google Colab thành công!' };
        } else {
            return { success: false, error: data?.error || 'Mã xác thực không hợp lệ hoặc phiên OAuth đã hết hạn.' };
        }
    } catch(e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('start-colab-gpu', async () => {
    try {
        await startColabAgent();

        // Đợi daemon cổng 7868 sẵn sàng (tối đa ~2.5s)
        let daemonReady = false;
        for (let i = 0; i < 6; i++) {
            try {
                const testResp = await fetch('http://127.0.0.1:7868/status', { signal: AbortSignal.timeout(800) });
                if (testResp.ok) {
                    daemonReady = true;
                    break;
                }
            } catch (_) {}
            await new Promise((r) => setTimeout(r, 400));
        }

        let data = null;
        if (daemonReady) {
            try {
                const resp = await fetch('http://127.0.0.1:7868/start_gpu', {
                    method: 'POST',
                    signal: AbortSignal.timeout(240000)
                });
                if (resp.ok) {
                    data = await resp.json();
                }
            } catch (daemonErr) {
                console.warn('[start-colab-gpu] Lỗi gọi daemon 7868, chuyển sang chạy trực tiếp qua colab CLI:', daemonErr?.message || daemonErr);
            }
        }

        // Nếu daemon ngoài không online hoặc gặp lỗi thiếu script colab_mineru_mcp.py -> chạy trực tiếp bằng engine tích hợp
        if (!data || (!data.success && /Không tìm thấy script colab_mineru_mcp\.py/i.test(String(data.error || '')))) {
            data = await startColabGpuDirect();
        }

        if (data && data.success) {
            if (data.url && (!colabMcpClient.isConnected || colabMcpClient.baseUrl !== data.url)) {
                try {
                    await colabMcpClient.connect(data.url);
                } catch (_) {}
            }
            return {
                success: true,
                message: 'Đã khởi chạy GPU Colab thành công!',
                url: data.url,
                gpu: data.gpu || colabMcpClient.gpuInfo || ''
            };
        }

        return { success: false, error: data?.error || 'Lỗi khởi chạy GPU Colab.' };
    } catch (e) {
        return { success: false, error: e?.message || String(e) };
    }
});

ipcMain.handle('stop-colab-gpu', async () => {
    try {
        colabMcpClient.disconnect();
        try {
            const resp = await fetch('http://127.0.0.1:7868/stop_gpu', {
                method: 'POST',
                signal: AbortSignal.timeout(35000)
            });
            if (resp.ok) {
                return { success: true, message: 'Đã dừng máy ảo Colab GPU.' };
            }
        } catch (_) {}

        await stopColabGpuDirect();
        return { success: true, message: 'Đã dừng máy ảo Colab GPU.' };
    } catch (e) {
        return { success: false, error: e?.message || String(e) };
    }
});

ipcMain.handle('check-colab-gpu-status', async () => {
    let pluginActive = false;
    try {
        const userPluginsDir = path.join(os.homedir(), "Documents", "ai.type", "plugins");
        const binaryName = process.platform === 'win32' ? 'colab-agent-win.exe' : (process.platform === 'darwin' ? 'colab-agent-macos' : 'colab-agent-linux');
        const legacyBinaryName = process.platform === 'win32' ? 'colab_agent.exe' : (process.platform === 'darwin' ? 'colab_agent_macos' : 'colab_agent_linux');
        
        const candidatePaths = [
            path.join(userPluginsDir, binaryName),
            path.join(userPluginsDir, legacyBinaryName),
            process.resourcesPath ? path.join(process.resourcesPath, binaryName) : null,
            process.resourcesPath ? path.join(process.resourcesPath, legacyBinaryName) : null,
            path.resolve(__dirname, '..', binaryName),
            path.resolve(__dirname, '..', legacyBinaryName),
            path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'colab', 'dist', 'colab_agent_linux'),
            path.join(userPluginsDir, 'colab_agent.py'),
            path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'colab', 'colab_agent.py')
        ].filter(Boolean);

        const colabInstalled = !!resolveColabCliBinary() || candidatePaths.some(p => fs.existsSync(p));
        const colabEnabled = isColabAgentEnabled();
        const diskAccounts = readColabDiskAccounts();
        const hasAccounts = diskAccounts && Array.isArray(diskAccounts.accounts) && diskAccounts.accounts.length > 0;
        pluginActive = colabEnabled && (colabInstalled || hasAccounts || fs.existsSync(path.join(os.homedir(), ".config", "colab-cli")));

        if (colabMcpClient && colabMcpClient.isConnected && colabMcpClient.baseUrl) {
            return {
                success: true,
                plugin_active: pluginActive || colabEnabled,
                is_connected: true,
                colab_url: colabMcpClient.baseUrl,
                gpu: colabMcpClient.gpuInfo || colabMcpClient.serverInfo?.gpu || ''
            };
        }
        try {
            const resp = await fetch('http://127.0.0.1:7868/status', { signal: AbortSignal.timeout(1500) });
            if (resp.ok) {
                const data = await resp.json();
                return {
                    success: true,
                    plugin_active: pluginActive || colabEnabled,
                    is_connected: !!(data && data.is_connected),
                    colab_url: data?.colab_url || '',
                    gpu: data?.gpu || ''
                };
            }
        } catch (_fetchErr) {
            // Daemon 7868 có thể đang khởi động hoặc chưa chạy -> vẫn giữ nguyên pluginActive đã xác định từ cấu hình/ổ đĩa
        }
        return { success: true, plugin_active: pluginActive, is_connected: false };
    } catch(e) {
        return { success: false, plugin_active: pluginActive, is_connected: false, error: e.message };
    }
});

async function resolveLiveColabTunnelUrl(fallbackUrl = '') {
    if (colabMcpClient && colabMcpClient.isConnected && colabMcpClient.baseUrl) {
        return String(colabMcpClient.baseUrl).trim().replace(/\/+$/, '');
    }
    try {
        const resp = await fetch('http://127.0.0.1:7868/status', { signal: AbortSignal.timeout(1500) });
        if (resp.ok) {
            const data = await resp.json();
            if (data && data.is_connected && data.colab_url) {
                return String(data.colab_url).trim().replace(/\/+$/, '');
            }
        }
    } catch (_) {}
    return String(fallbackUrl || '').trim().replace(/\/+$/, '');
}

ipcMain.handle('get-colab-models', async (_event, payload) => {
    try {
        const baseUrl = await resolveLiveColabTunnelUrl(payload?.baseUrl || '');
        if (!baseUrl) {
            return { success: false, offline: true, error: 'Chưa kết nối máy ảo Colab GPU.' };
        }
        const resp = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(8000) });
        if (resp.status === 404) {
            return {
                success: false,
                legacyServer: true,
                error: 'Phiên Colab đang chạy bản server cũ chưa hỗ trợ Quản lý Models. Hãy bấm Dừng GPU rồi Khởi chạy GPU T4 lại.'
            };
        }
        if (!resp.ok) {
            return { success: false, error: `Colab server trả về HTTP ${resp.status}.` };
        }
        const data = await resp.json();
        return { success: true, ...data, colab_url: baseUrl };
    } catch (e) {
        return { success: false, error: e?.message || 'Không thể kết nối tới Colab GPU server.' };
    }
});

ipcMain.handle('control-colab-model', async (_event, payload) => {
    try {
        const modelId = String(payload?.modelId || '').trim();
        const action = String(payload?.action || '').trim().toLowerCase();
        if (!modelId || !['start', 'stop', 'restart'].includes(action)) {
            return { success: false, error: 'Thiếu modelId hoặc hành động không hợp lệ (start/stop/restart).' };
        }
        const baseUrl = await resolveLiveColabTunnelUrl(payload?.baseUrl || '');
        if (!baseUrl) {
            return { success: false, offline: true, error: 'Chưa kết nối máy ảo Colab GPU.' };
        }
        const resp = await fetch(`${baseUrl}/models/${encodeURIComponent(modelId)}/${encodeURIComponent(action)}`, {
            method: 'POST',
            signal: AbortSignal.timeout(25000)
        });
        if (resp.status === 404) {
            return {
                success: false,
                legacyServer: true,
                error: 'Phiên Colab đang chạy bản server cũ. Hãy bấm Dừng GPU rồi Khởi chạy GPU T4 lại.'
            };
        }
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            return { success: false, error: data?.detail || data?.error || `Lỗi HTTP ${resp.status}` };
        }
        return { success: true, ...data, colab_url: baseUrl };
    } catch (e) {
        return { success: false, error: e?.message || 'Không thể gửi lệnh điều khiển model tới Colab GPU.' };
    }
});

ipcMain.on('zalo-plugin:require-login', () => {
    // Không làm gì cả vì người dùng chỉ dùng trong Web Tools sidebar
});

ipcMain.on('zalo-plugin:login-success', () => {
    // Không làm gì cả vì người dùng chỉ dùng trong Web Tools sidebar
});

ipcMain.on('zalo-plugin:is-enabled', (event) => {
    event.returnValue = isZaloPluginEnabled();
});

app.on('will-quit', () => {
    stopAiAgent();
    stopZaloPlugin();
    stopColabAgent();
    stopTiktokPlugin();
    if (!isApplyingAppUpdate) {
        cleanupAllAppPortsSync();
    }
});

app.whenReady().then(async () => {
    // Tự động dọn dẹp giải phóng toàn bộ các cổng liên quan trước khi khởi chạy
    cleanupAllAppPortsSync();

    // Các dịch vụ nền (AI Agent, Zalo, Colab, TikTok, CRM) chỉ khởi chạy sau khi renderer đăng ký License Key hợp lệ
    startFallbackServer();
    const resolveMediaPath = (originalUrl) => {
        let targetPath = '';
        let decodedFullUrl = originalUrl;
        try { decodedFullUrl = decodeURIComponent(originalUrl); } catch (e) {}

        if (decodedFullUrl.toLowerCase().startsWith('smart_find/')) {
            const url = decodedFullUrl;
            const queryString = url.substring(url.indexOf('?') + 1);
            const params = new URLSearchParams(queryString);
            let originalPath = params.get('path') || '';
            originalPath = originalPath.replace(/^file:\/\//i, '');
            originalPath = originalPath.split('?')[0].split('#')[0];
            const mediaDir = params.get('dir') || '';
            const uuid = params.get('uuid') || 'default';

            let basename = originalPath ? require('path').basename(originalPath).replace(/^\d{13}_/, '') : '';

            let testPath = originalPath;
            if (testPath) {
                const dm = testPath.match(/^([a-zA-Z])(:?)([\\/])/);
                if (dm && !dm[2]) {
                    testPath = dm[1].toUpperCase() + ':' + testPath.substring(1);
                }
                if (fs.existsSync(testPath)) return testPath;
                const rawBasename = require('path').basename(originalPath);
                if (rawBasename !== basename) {
                    const rawDir = require('path').dirname(testPath);
                    const rawPath = require('path').join(rawDir, rawBasename);
                    if (fs.existsSync(rawPath)) return rawPath;
                }
            }

            const docPath = app.getPath('documents');
            const ttsAdminDir = require('path').join(docPath, 'ai.type', 'data', 'tts', 'admin');
            const searchDirs = [];
            if (mediaDir) searchDirs.push(mediaDir);
            searchDirs.push(require('path').join(ttsAdminDir, uuid));
            if (fs.existsSync(ttsAdminDir)) {
                try {
                    const allDirs = fs.readdirSync(ttsAdminDir, { withFileTypes: true })
                        .filter(d => d.isDirectory() && d.name !== uuid)
                        .map(d => require('path').join(ttsAdminDir, d.name));
                    searchDirs.push(...allDirs);
                } catch (e) { /* ignore */ }
            }
            searchDirs.push(uploadsDir);

            for (const dir of searchDirs) {
                if (!fs.existsSync(dir)) continue;
                const directPath = require('path').join(dir, basename);
                if (fs.existsSync(directPath)) return directPath;
                try {
                    const files = fs.readdirSync(dir);
                    const match = files.find(f => f.endsWith(`_${basename}`) || f === basename);
                    if (match) return require('path').join(dir, match);
                } catch (e) { /* ignore */ }
            }
            targetPath = require('path').join(ttsAdminDir, uuid, basename);
            return targetPath;
        } else if (decodedFullUrl.toLowerCase().startsWith('auto_find/')) {
            const rawNoQueryHash = originalUrl.split('?')[0].split('#')[0];
            let decodedAuto = rawNoQueryHash;
            try { decodedAuto = decodeURIComponent(rawNoQueryHash); } catch (e) {}
            const rest = decodedAuto.substring('auto_find/'.length);
            const parts = rest.split('/');
            const uuid = parts[0];
            const basename = parts.slice(1).join('/');
            const docPath = app.getPath('documents');
            targetPath = require('path').join(docPath, 'ai.type', 'data', 'tts', 'admin', uuid, basename);
        } else {
            // Tách query (?) và fragment (#) TRƯỚC khi decodeURIComponent để không cắt cụt tên thư mục/tệp chứa %23 (#) hoặc %3F (?)
            const normalizeRawPath = (rawStr) => {
                let c = rawStr;
                if (c.startsWith('/')) c = c.substring(1);
                const driveMatch = c.match(/^([a-zA-Z])(:?)\//);
                if (driveMatch) {
                    const driveLetter = driveMatch[1].toUpperCase();
                    if (driveMatch[2] === ':') {
                        c = driveLetter + c.substring(1);
                    } else {
                        c = driveLetter + ':' + c.substring(1);
                    }
                } else {
                    c = '/' + c;
                }
                return require('path').normalize(c);
            };

            const rawStripped = originalUrl.split('?')[0].split('#')[0];
            let decodedStripped = rawStripped;
            try { decodedStripped = decodeURIComponent(rawStripped); } catch (e) {}
            targetPath = normalizeRawPath(decodedStripped);

            // Dự phòng nếu caller cũ truyền thẳng '#' chưa percent-encode và tệp đầy đủ thực sự tồn tại trên đĩa
            if (!fs.existsSync(targetPath) && decodedFullUrl !== decodedStripped) {
                const fullCandidate = normalizeRawPath(decodedFullUrl.split('?')[0]);
                if (fs.existsSync(fullCandidate)) {
                    targetPath = fullCandidate;
                }
            }
        }

        targetPath = require('path').normalize(targetPath);
        if (fs.existsSync(targetPath)) return targetPath;

        const dir = require('path').dirname(targetPath);
        const base = require('path').basename(targetPath);
        if (fs.existsSync(dir)) {
            try {
                const files = fs.readdirSync(dir);
                const match = files.find(f => f.endsWith(`_${base}`) || f === base);
                if (match) {
                    targetPath = require('path').join(dir, match);
                }
            } catch (e) {}
        }
        return targetPath;
    };

    // Giao thức nội bộ app:// phục vụ Frontend Angular giải mã trực tiếp trong RAM từ dist/vault.bin
    if (isVaultAvailable()) {
        protocol.handle('app', createAppProtocolHandler());
    }

    // Native file protocol cho <img>, <video>, <audio> (Hỗ trợ stream, seeking hoàn hảo)
    protocol.registerFileProtocol('media', (request, callback) => {
        try {
            const url = request.url.replace(/^media:\/+/i, '');
            const targetPath = resolveMediaPath(url);
            return callback({ path: targetPath });
        } catch (error) {
            console.error('Lỗi protocol media:', error);
            return callback({ error: -2 }); // -2 is FAILED
        }
    });

    protocol.handle('mediacors', async (request) => {
        const url = request.url.replace('mediacors://', '');
        const targetPath = resolveMediaPath(url);

        try {
            const fileUrl = require('url').pathToFileURL(targetPath).toString();
            const response = await net.fetch(fileUrl, {
                headers: request.headers,
                method: request.method
            });
            const headers = new Headers(response.headers);
            headers.set('Access-Control-Allow-Origin', '*');
            headers.set('Access-Control-Allow-Headers', '*');

            return new Response(response.body, {
                status: response.status,
                statusText: response.statusText,
                headers: headers
            });
        } catch (error) {
            return new Response('Not Found', { status: 404 });
        }
    });

    registerExportImportHandlers();
    registerProjectStoreHandlers();
    registerLocalArticlesHandlers();
    registerProfileHandlers(binaries);
    registerDesignPresetHandlers();
    registerFontsHandlers();
    registerWorkspaceFoldersHandlers();
    registerOperaCodecHandlers(ipcMain);
    registerLocalCliAgentHandlers(ipcMain);
    initDatabase(app, ipcMain);
    if (process.platform === 'win32' && !process.windowsStore) {
        app.setAppUserModelId("ai.type.vn"); // Chỉ đặt AUMID thủ công ngoài bản Microsoft Store (MSIX tự cấp Package Family Name)
    }

    // [ANTI-BOT] Lấy User-Agent chuẩn khớp với Chrome thật trên hệ thống
    let trueAgent = session.defaultSession.getUserAgent()
        .replace(/Electron\/[\d.]+ /g, "")
        .replace(/ai\.type\/[\d.]+ /g, "")
        .replace(/typing\/[\d.]+ /g, "");

    const uaPath = path.join(app.getPath("userData"), "chrome_ua.txt");
    const sharedAuthDataDir = path.join(app.getPath("documents"), "ai.type", "data");
    const googleAuthMirrorPath = path.join(sharedAuthDataDir, "google_auth_mirror.json");

    try {
        if (fs.existsSync(uaPath)) {
            const savedUa = fs.readFileSync(uaPath, "utf-8").trim();
            if (savedUa) {
                trueAgent = savedUa;
            }
        } else {
            const realChromePath = getChromePath();
            if (realChromePath && process.platform !== "win32") {
                const verOut = require("child_process").execFileSync(realChromePath, ["--version"], {
                    encoding: "utf-8",
                    timeout: 2500
                }).trim();
                const verMatch = verOut.match(/(\d+\.\d+\.\d+\.\d+)/);
                if (verMatch && verMatch[1]) {
                    const majorVer = verMatch[1].split(".")[0];
                    const fullVer = `${majorVer}.0.0.0`;
                    if (process.platform === "darwin") {
                        trueAgent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVer} Safari/537.36`;
                    } else {
                        trueAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVer} Safari/537.36`;
                    }
                    fs.writeFileSync(uaPath, trueAgent, "utf-8");
                }
            }
        }
    } catch (e) { }

    const applyGlobalUserAgent = (newUa) => {
        if (!newUa || typeof newUa !== "string") return;
        trueAgent = newUa.trim();
        app.userAgentFallback = trueAgent;
        try { session.defaultSession.setUserAgent(trueAgent); } catch (e) { }
        try { session.fromPartition("persist:gemini-webview").setUserAgent(trueAgent); } catch (e) { }
        try { fs.writeFileSync(uaPath, trueAgent, "utf-8"); } catch (e) { }
    };

    applyGlobalUserAgent(trueAgent);

    const filter = {
        urls: [
            "*://*.type.vn/*",
            "*://*.facebook.com/*",
            "*://facebook.com/*",
            "*://chatgpt.com/*",
            "*://*.messenger.com/*",
            "*://*.google.com/*",
            "*://*.google.com.vn/*",
            "*://*.youtube.com/*",
            "*://labs.google/*",
            "*://*.labs.google/*",
            "*://*.meshy.ai/*",
            "*://*.capcut.com/*",
            "*://*.figma.com/*"
        ]
    };

    // Cài đặt vượt rào bot và đồng bộ Client Hints khớp với User-Agent của Chrome thật
    const setupHeaders = (details, callback) => {
        const majorMatch = trueAgent.match(/Chrome\/(\d+)/);
        const chromeMajor = majorMatch ? majorMatch[1] : null;

        if (chromeMajor) {
            const alignedChUa = `"Google Chrome";v="${chromeMajor}", "Chromium";v="${chromeMajor}", "Not_A Brand";v="24"`;
            if (details.requestHeaders["Sec-CH-UA"]) details.requestHeaders["Sec-CH-UA"] = alignedChUa;
            if (details.requestHeaders["sec-ch-ua"]) details.requestHeaders["sec-ch-ua"] = alignedChUa;
            delete details.requestHeaders["Sec-CH-UA-Full-Version-List"];
            delete details.requestHeaders["sec-ch-ua-full-version-list"];
            delete details.requestHeaders["Sec-CH-UA-Full-Version"];
            delete details.requestHeaders["sec-ch-ua-full-version"];
        } else {
            const chUa = details.requestHeaders["Sec-CH-UA"] || details.requestHeaders["sec-ch-ua"];
            if (chUa) {
                let newChUa = chUa.replace(/,?\s*"Electron";\s*v="[^"]+"/, "").replace(/"Electron";\s*v="[^"]+"\s*,?/, "");
                newChUa = newChUa.replace(/,?\s*"ai\.type";\s*v="[^"]+"/, "").replace(/"ai\.type";\s*v="[^"]+"\s*,?/, "");
                if (details.requestHeaders["Sec-CH-UA"]) details.requestHeaders["Sec-CH-UA"] = newChUa;
                if (details.requestHeaders["sec-ch-ua"]) details.requestHeaders["sec-ch-ua"] = newChUa;
            }
        }

        if (details.requestHeaders["User-Agent"]) {
            details.requestHeaders["User-Agent"] = trueAgent;
        } else if (details.requestHeaders["user-agent"]) {
            details.requestHeaders["user-agent"] = trueAgent;
        } else {
            details.requestHeaders["User-Agent"] = trueAgent;
        }

        if (details.url.includes("type.vn")) {
            details.requestHeaders["Origin"] = "https://type.vn";
            details.requestHeaders["Referer"] = "https://type.vn/";
            delete details.requestHeaders["Sec-Fetch-Site"];
        }
        callback({ requestHeaders: details.requestHeaders });
    };

    session.defaultSession.webRequest.onBeforeSendHeaders(filter, setupHeaders);
    session.fromPartition("persist:gemini-webview").webRequest.onBeforeSendHeaders({ urls: ["*://*/*"] }, setupHeaders);

    // Chờ nạp Widevine CDM (Castlabs Electron for Content Security) trước khi mở cửa sổ
    if (components && typeof components.whenReady === "function") {
        try {
            await Promise.race([
                components.whenReady(),
                new Promise((resolve) => setTimeout(resolve, 12000))
            ]);
            const cdmStatus = typeof components.status === "function" ? components.status() : null;
            console.log("[Widevine-ECS] components ready:", JSON.stringify(cdmStatus));
        } catch (e) {
            console.error("[Widevine-ECS] components.whenReady error:", e);
        }
    }

    // Cấp quyền Protected Content (EME / Widevine DRM), Media, Fullscreen, Clipboard cho WebTools
    const ALLOWED_WEBVIEW_PERMISSIONS = new Set([
        "media",
        "mediaKeySystem",
        "protected-media-identifier",
        "fullscreen",
        "notifications",
        "geolocation",
        "clipboard-read",
        "clipboard-sanitized-write",
        "storage-access",
        "top-level-storage-access",
        "window-management",
        "idle-detection",
        "midi",
        "midiSysex"
    ]);

    for (const targetSess of [session.defaultSession, session.fromPartition("persist:gemini-webview")]) {
        try {
            targetSess.setPermissionRequestHandler((_webContents, permission, callback) => {
                if (ALLOWED_WEBVIEW_PERMISSIONS.has(permission)) {
                    return callback(true);
                }
                return callback(true);
            });
            targetSess.setPermissionCheckHandler((_webContents, permission) => {
                if (ALLOWED_WEBVIEW_PERMISSIONS.has(permission)) {
                    return true;
                }
                return true;
            });
        } catch (e) {}
    }

    // =========================================================================
    // ĐỒNG BỘ & KHÔI PHỤC COOKIE GOOGLE / WEB TOOLS CHÍNH XÁC (HOST-ONLY VS DOMAIN)
    // =========================================================================
    const CORRUPTED_DOT_HOST_DOMAINS = new Set([
        ".accounts.google.com",
        ".myaccount.google.com",
        ".gemini.google.com",
        ".drive.google.com",
        ".ogs.google.com",
        ".www.meshy.ai",
        ".www.capcut.com",
        ".dreamina.capcut.com",
        ".www.figma.com",
        ".marketing.figma.com",
        ".www.tiktok.com",
        ".www.clarity.ms",
        ".sc-static.net",
        ".type.vn",
        ".zonecloud.vn"
    ]);

    const checkHasValidGoogleSessionCookies = async () => {
        try {
            const wvSess = session.fromPartition("persist:gemini-webview");
            const gCookies = await wvSess.cookies.get({});
            const hasSid = gCookies.some(c =>
                c.domain && c.domain.includes("google.com") &&
                (c.name === "SID" || c.name === "__Secure-1PSID" || c.name === "__Secure-3PSID") &&
                c.value
            );
            hasGoogleCookiesCached = hasSid;
            return hasSid;
        } catch (e) {
            return false;
        }
    };

    const importCdpCookiesToElectronSessions = async (allCookies, saveMirror = true) => {
        if (!Array.isArray(allCookies) || allCookies.length === 0) return 0;
        const wvSess = session.fromPartition("persist:gemini-webview");
        const defSess = session.defaultSession;
        let importedCount = 0;

        for (const cookie of allCookies) {
            try {
                const rawDomain = String(cookie.domain || "");
                if (!rawDomain) continue;
                const isHostOnly = cookie.name.startsWith("__Host-") || !rawDomain.startsWith(".");
                const cleanHost = rawDomain.replace(/^\./, "");
                const cookiePath = cookie.path || "/";
                const url = `http${cookie.secure ? "s" : ""}://${cleanHost}${cookiePath}`;

                const sameSiteVal = cookie.sameSite === "None" || cookie.sameSite === "no_restriction" ? "no_restriction"
                    : cookie.sameSite === "Lax" || cookie.sameSite === "lax" ? "lax"
                        : cookie.sameSite === "Strict" || cookie.sameSite === "strict" ? "strict"
                            : "unspecified";

                const cookieObj = {
                    url,
                    name: cookie.name,
                    value: cookie.value,
                    path: cookiePath,
                    secure: Boolean(cookie.secure),
                    httpOnly: Boolean(cookie.httpOnly),
                    sameSite: sameSiteVal
                };

                if (!isHostOnly) {
                    cookieObj.domain = rawDomain;
                }

                const exp = cookie.expires || cookie.expirationDate;
                if (exp && exp > 0) {
                    cookieObj.expirationDate = exp;
                } else {
                    cookieObj.expirationDate = Math.floor(Date.now() / 1000) + (60 * 60 * 24 * 365);
                }

                if (isHostOnly) {
                    try { await wvSess.cookies.remove(url, cookie.name); } catch (e) { }
                    try { await wvSess.cookies.remove(url, cookie.name); } catch (e) { }
                    try { await defSess.cookies.remove(url, cookie.name); } catch (e) { }
                    try { await defSess.cookies.remove(url, cookie.name); } catch (e) { }
                }

                await wvSess.cookies.set(cookieObj);
                await defSess.cookies.set(cookieObj);
                importedCount++;
            } catch (e) { }
        }

        try { await wvSess.cookies.flushStore(); } catch (e) { }
        try { await defSess.cookies.flushStore(); } catch (e) { }
        await checkHasValidGoogleSessionCookies();

        if (saveMirror && importedCount > 0) {
            try {
                fs.mkdirSync(sharedAuthDataDir, { recursive: true });
                fs.writeFileSync(googleAuthMirrorPath, JSON.stringify({
                    updatedAt: Date.now(),
                    userAgent: trueAgent,
                    cookies: allCookies
                }), "utf-8");
            } catch (e) { }
        }

        return importedCount;
    };

    const repairAndSyncSessionCookies = async () => {
        try {
            const wvSess = session.fromPartition("persist:gemini-webview");
            const defSess = session.defaultSession;

            if (fs.existsSync(googleAuthMirrorPath)) {
                try {
                    const mirrorData = JSON.parse(fs.readFileSync(googleAuthMirrorPath, "utf-8"));
                    if (mirrorData && mirrorData.userAgent) {
                        applyGlobalUserAgent(mirrorData.userAgent);
                    }
                    if (mirrorData && Array.isArray(mirrorData.cookies) && mirrorData.cookies.length > 0) {
                        await importCdpCookiesToElectronSessions(mirrorData.cookies, false);
                    }
                } catch (e) { }
            }

            for (const sess of [wvSess, defSess]) {
                const existing = await sess.cookies.get({});
                for (const c of existing) {
                    const dom = String(c.domain || "");
                    if (CORRUPTED_DOT_HOST_DOMAINS.has(dom) && !(dom === ".www.meshy.ai" && c.name === "aws-waf-token")) {
                        const cleanHost = dom.replace(/^\./, "");
                        const cPath = c.path || "/";
                        const url = `http${c.secure ? "s" : ""}://${cleanHost}${cPath}`;
                        try { await sess.cookies.remove(url, c.name); } catch (e) { }
                        try { await sess.cookies.remove(url, c.name); } catch (e) { }

                        const isGoogleAuthCookie = cleanHost.includes("google.com");
                        const fixedCookie = {
                            url,
                            name: c.name,
                            value: c.value,
                            path: cPath,
                            secure: Boolean(c.secure),
                            httpOnly: Boolean(c.httpOnly),
                            sameSite: isGoogleAuthCookie && c.sameSite === "lax" ? "unspecified" : (c.sameSite || "unspecified"),
                            expirationDate: c.expirationDate || (Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365)
                        };
                        try { await sess.cookies.set(fixedCookie); } catch (e) { }
                    } else if ((dom === ".google.com" || dom === ".google.com.vn" || dom === ".youtube.com") && c.sameSite === "lax") {
                        const cleanHost = dom.replace(/^\./, "");
                        const cPath = c.path || "/";
                        const url = `http${c.secure ? "s" : ""}://${cleanHost}${cPath}`;
                        try {
                            await sess.cookies.set({
                                url,
                                name: c.name,
                                value: c.value,
                                domain: dom,
                                path: cPath,
                                secure: Boolean(c.secure),
                                httpOnly: Boolean(c.httpOnly),
                                sameSite: "unspecified",
                                expirationDate: c.expirationDate || (Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365)
                            });
                        } catch (e) { }
                    }
                }
            }

            const repairedWvCookies = await wvSess.cookies.get({});
            for (const c of repairedWvCookies) {
                try {
                    const dom = String(c.domain || "");
                    const isHostOnly = c.name.startsWith("__Host-") || !dom.startsWith(".");
                    const cleanHost = dom.replace(/^\./, "");
                    const cPath = c.path || "/";
                    const url = `http${c.secure ? "s" : ""}://${cleanHost}${cPath}`;
                    const cookieObj = {
                        url,
                        name: c.name,
                        value: c.value,
                        path: cPath,
                        secure: Boolean(c.secure),
                        httpOnly: Boolean(c.httpOnly),
                        sameSite: c.sameSite || "unspecified",
                        expirationDate: c.expirationDate || (Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365)
                    };
                    if (!isHostOnly) cookieObj.domain = dom;
                    await defSess.cookies.set(cookieObj);
                } catch (e) { }
            }

            try { await wvSess.cookies.flushStore(); } catch (e) { }
            try { await defSess.cookies.flushStore(); } catch (e) { }
            await checkHasValidGoogleSessionCookies();
        } catch (err) {
            console.error("[Google-Auth] Lỗi khôi phục/đồng bộ cookie khi khởi động:", err);
        }
    };

    repairAndSyncSessionCookies();

    // ============================================================
    // PUPPETEER STEALTH LOGIN: Mở Chrome THẬT để đăng nhập Google,
    // sau đó đồng bộ toàn bộ cookie (cả host-only lẫn domain) về Electron.
    // ============================================================
    let isGeminiAuthRunning = false;

    const launchStealthLogin = async (loginUrl, webviewContents) => {
        if (isGeminiAuthRunning) return { success: false, message: "Đang mở cửa sổ đăng nhập Google." };
        isGeminiAuthRunning = true;
        sendToRenderer("tools-log", "[Gemini-Auth] Đang mở Chrome thật để đăng nhập Google...");

        const CHROME_DEBUG_PORT = 9224;
        let syncInterval = null;
        let latestCdpCookies = [];
        let latestChromeUA = null;

        const getTargetWebviewContents = () => {
            if (webviewContents && !webviewContents.isDestroyed()) return webviewContents;
            if (targetWindow && targetWindow.webContents && !targetWindow.webContents.isDestroyed()) {
                return targetWindow.webContents;
            }
            return null;
        };

        try {
            const realChromePath = getChromePath();
            if (!realChromePath) {
                sendToRenderer("tools-log", "[Gemini-Auth] Không tìm thấy Chrome trên máy!");
                isGeminiAuthRunning = false;
                return { success: false, error: "Không tìm thấy Chrome trên máy!" };
            }

            const googleAuthDir = path.join(app.getPath("userData"), "google-auth-profile");

            for (const lockName of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
                try {
                    const lockPath = path.join(googleAuthDir, lockName);
                    if (fs.existsSync(lockPath)) fs.rmSync(lockPath, { force: true });
                } catch (e) { }
            }

            let targetLoginUrl = loginUrl;
            if (!targetLoginUrl || targetLoginUrl.includes("trigger-stealth-login")) {
                const wv = getTargetWebviewContents();
                const currentWvUrl = wv ? wv.getURL() : "";
                if (currentWvUrl && currentWvUrl.includes("google.com") && !currentWvUrl.includes("trigger-stealth-login") && !currentWvUrl.includes("accounts.google.com")) {
                    targetLoginUrl = `https://accounts.google.com/ServiceLogin?hl=vi&continue=${encodeURIComponent(currentWvUrl)}`;
                } else {
                    targetLoginUrl = "https://accounts.google.com/ServiceLogin?hl=vi&continue=https%3A%2F%2Fmyaccount.google.com%2F";
                }
            }

            const chromeArgs = [
                `--remote-debugging-port=${CHROME_DEBUG_PORT}`,
                `--user-data-dir=${googleAuthDir}`,
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync",
                "--disable-features=ChromeSigninInterceptEnabled,DialMediaRouteProvider",
                "--disable-infobars",
                "--window-size=560,760",
                targetLoginUrl
            ];

            sendToRenderer("tools-log", `[Gemini-Auth] Mở: ${realChromePath}`);
            const chromeProcess = require("child_process").spawn(realChromePath, chromeArgs, {
                detached: false,
                stdio: "ignore"
            });

            await new Promise(resolve => setTimeout(resolve, 2500));
            sendToRenderer("tools-log", "[Gemini-Auth] Đang kết nối vào Chrome...");

            let stealthBrowser;
            try {
                stealthBrowser = await puppeteer.connect({
                    browserURL: `http://127.0.0.1:${CHROME_DEBUG_PORT}`,
                    defaultViewport: null
                });
            } catch (connectErr) {
                await new Promise(resolve => setTimeout(resolve, 2500));
                stealthBrowser = await puppeteer.connect({
                    browserURL: `http://127.0.0.1:${CHROME_DEBUG_PORT}`,
                    defaultViewport: null
                });
            }

            try {
                latestChromeUA = await stealthBrowser.userAgent();
                if (latestChromeUA) {
                    applyGlobalUserAgent(latestChromeUA);
                }
            } catch (e) { }

            sendToRenderer("tools-log", "[Gemini-Auth] Đã kết nối Chrome! Hãy hoàn tất đăng nhập Google...");

            const startContinuousSync = (browserInstance) => {
                syncInterval = setInterval(async () => {
                    try {
                        const pages = await browserInstance.pages();
                        const page = pages.find(p => !p.isClosed());
                        if (!page) return;

                        const client = await page.createCDPSession();
                        const { cookies: allCookies } = await client.send("Network.getAllCookies");
                        await client.detach();

                        if (Array.isArray(allCookies) && allCookies.length > 0) {
                            latestCdpCookies = allCookies;
                            await importCdpCookiesToElectronSessions(allCookies, false);
                        }
                    } catch (e) { }
                }, 1500);
            };

            startContinuousSync(stealthBrowser);

            try {
                const pages = await stealthBrowser.pages();
                if (pages.length > 0) {
                    await pages[0].bringToFront();
                }
            } catch (e) { }

            let isLoggedIn = false;
            try {
                let checkCount = 0;
                while (!isLoggedIn && checkCount < 300) {
                    await new Promise(r => setTimeout(r, 1000));
                    checkCount++;
                    const pages = await stealthBrowser.pages();
                    if (pages.length === 0) break;

                    const activePage = pages.find(p => !p.isClosed());
                    if (activePage) {
                        try {
                            const client = await activePage.createCDPSession();
                            const { cookies: allCookies } = await client.send("Network.getAllCookies");
                            await client.detach();
                            if (Array.isArray(allCookies) && allCookies.length > 0) {
                                latestCdpCookies = allCookies;
                            }
                        } catch (e) { }
                    }

                    const hasSid = latestCdpCookies.some(c =>
                        String(c.domain || "").includes("google.com") &&
                        (c.name === "SID" || c.name === "__Secure-1PSID" || c.name === "__Secure-3PSID") &&
                        c.value
                    );
                    const hasLsid = latestCdpCookies.some(c =>
                        String(c.domain || "").includes("accounts.google.com") &&
                        (c.name === "LSID" || c.name === "__Host-1PLSID" || c.name === "__Host-3PLSID") &&
                        c.value
                    );

                    const pageUrls = [];
                    for (const p of pages) {
                        try {
                            if (!p.isClosed()) pageUrls.push(p.url());
                        } catch (e) { }
                    }

                    const isStillOnLoginFlow = pageUrls.some(u =>
                        !u ||
                        u === "about:blank" ||
                        u.includes("ServiceLogin") ||
                        u.includes("InteractiveLogin") ||
                        u.includes("/v3/signin") ||
                        u.includes("/signin/") ||
                        u.includes("/challenge/") ||
                        u.includes("CheckCookie") ||
                        u.includes("/o/oauth2/") ||
                        u.includes("oauthchooseaccount")
                    );

                    if (hasSid && hasLsid && !isStillOnLoginFlow && pageUrls.some(u => u.startsWith("http")) && checkCount >= 3) {
                        isLoggedIn = true;
                        break;
                    }
                }
            } catch (waitErr) {
                // Người dùng đóng cửa sổ Chrome sau khi đăng nhập xong
            }

            if (syncInterval) {
                clearInterval(syncInterval);
                syncInterval = null;
            }

            try {
                if (isLoggedIn) {
                    await new Promise(resolve => setTimeout(resolve, 1500));
                }
                const pages = await stealthBrowser.pages();
                const activePage = pages.find(p => !p.isClosed()) || pages[0];
                if (activePage && !activePage.isClosed()) {
                    try {
                        latestChromeUA = await stealthBrowser.userAgent();
                    } catch (e) { }
                    const client = await activePage.createCDPSession();
                    const { cookies: allCookies } = await client.send("Network.getAllCookies");
                    await client.detach();
                    if (Array.isArray(allCookies) && allCookies.length > 0) {
                        latestCdpCookies = allCookies;
                    }
                }
            } catch (e) { }

            if (latestChromeUA) {
                applyGlobalUserAgent(latestChromeUA);
                const wv = getTargetWebviewContents();
                if (wv && !wv.isDestroyed()) {
                    try { wv.setUserAgent(latestChromeUA); } catch (e) { }
                }
                sendToRenderer("tools-log", `[Google-Auth] Đã đồng bộ User-Agent: ${latestChromeUA.substring(0, 45)}...`);
            }

            const importedCount = await importCdpCookiesToElectronSessions(latestCdpCookies, true);
            sendToRenderer("tools-log", `[Google-Auth] Đã đồng bộ và lưu ${importedCount}/${latestCdpCookies.length} cookie thành công!`);

            try { await stealthBrowser.close(); } catch (e) { }
            try { chromeProcess.kill(); } catch (e) { }

            const wv = getTargetWebviewContents();
            if (wv && !wv.isDestroyed()) {
                sendToRenderer("tools-log", "[Google-Auth] Đang làm mới trang web hiện tại...");
                try { wv.reloadIgnoringCache(); } catch (e) { }
            }

            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("google-auth-synced", {
                    success: importedCount > 0,
                    importedCount
                });
            }

            return { success: importedCount > 0, importedCount };
        } catch (err) {
            sendToRenderer("tools-log", `[Gemini-Auth] Lỗi: ${err.message}`);
            return { success: false, error: err.message };
        } finally {
            if (syncInterval) clearInterval(syncInterval);
            isGeminiAuthRunning = false;
        }
    };

    ipcMain.handle("google-stealth-login", async (_event, loginUrl) => {
        return await launchStealthLogin(loginUrl, null);
    });

    // =====================================================================
    // IPC HANDLER: TRUY CẬP NHANH BẰNG GOOGLE QUA TYPE.VN (/auth/google)
    // =====================================================================
    let isTypevnGoogleLoginRunning = false;

    const getFreeLocalPort = () => new Promise((resolve, reject) => {
        const nodeNet = require("net");
        const srv = nodeNet.createServer();
        srv.unref();
        srv.on("error", reject);
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address();
            const port = addr && typeof addr === "object" ? addr.port : 9239;
            srv.close(() => resolve(port));
        });
    });

    const getSystemBrowserForGoogleAuth = () => {
        const chromePath = getChromePath();
        if (chromePath) return chromePath;

        const platform = process.platform;
        let extraPaths = [];
        if (platform === "win32") {
            extraPaths = [
                process.env["PROGRAMFILES(X86)"] + "\\Microsoft\\Edge\\Application\\msedge.exe",
                process.env.PROGRAMFILES + "\\Microsoft\\Edge\\Application\\msedge.exe",
                process.env.LOCALAPPDATA + "\\Microsoft\\Edge\\Application\\msedge.exe",
                "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
                "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
                process.env.PROGRAMFILES + "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
                process.env.LOCALAPPDATA + "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
            ];
        } else if (platform === "darwin") {
            extraPaths = [
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
            ];
        } else {
            extraPaths = [
                "/usr/bin/microsoft-edge",
                "/usr/bin/microsoft-edge-stable",
                "/usr/bin/brave-browser",
                "/usr/bin/brave-browser-stable",
            ];
        }

        for (const p of extraPaths) {
            if (p && fs.existsSync(p)) return p;
        }
        return null;
    };

    const TYPEVN_EXTRACT_USER_JS = `(async () => {
        try {
            const cfgRes = await fetch('/api/config', { credentials: 'include', headers: { Accept: 'application/json' } });
            if (!cfgRes.ok) return null;
            const cfg = await cfgRes.json();
            if (!cfg || !cfg.loggedIn || !cfg.uid || Number(cfg.uid) <= 0) return null;

            let v3User = null;
            try {
                const v3Res = await fetch('/api/v3/users/' + encodeURIComponent(String(cfg.uid)), {
                    credentials: 'include',
                    headers: { Accept: 'application/json' }
                });
                if (v3Res.ok) {
                    const v3Json = await v3Res.json();
                    v3User = (v3Json && v3Json.response) ? v3Json.response : v3Json;
                }
            } catch (_) {}

            let meSlug = (v3User && v3User.userslug) ? String(v3User.userslug) : '';
            if (!meSlug) {
                try {
                    const meRes = await fetch('/api/me', { credentials: 'include', headers: { Accept: 'application/json' } });
                    if (meRes.ok) {
                        const meText = await meRes.text();
                        try {
                            const parsed = JSON.parse(meText);
                            if (typeof parsed === 'string') {
                                meSlug = parsed.replace(/^\\/user\\//, '').trim();
                            } else if (parsed && parsed.userslug) {
                                meSlug = String(parsed.userslug).trim();
                            }
                        } catch (_) {
                            meSlug = meText.replace(/^["']|["']$/g, '').replace(/^\\/user\\//, '').trim();
                        }
                    }
                } catch (_) {}
            }

            let profile = null;
            if (meSlug) {
                try {
                    const pRes = await fetch('/api/user/' + encodeURIComponent(meSlug), {
                        credentials: 'include',
                        headers: { Accept: 'application/json' }
                    });
                    if (pRes.ok) profile = await pRes.json();
                } catch (_) {}
            }

            let email = (v3User && v3User.email) || (profile && profile.email) || '';
            if (!email && meSlug) {
                try {
                    const editRes = await fetch('/api/user/' + encodeURIComponent(meSlug) + '/edit', {
                        credentials: 'include',
                        headers: { Accept: 'application/json' }
                    });
                    if (editRes.ok) {
                        const editData = await editRes.json();
                        email = (editData && (editData.email || (editData.user && editData.user.email))) || '';
                    }
                } catch (_) {}
            }

            const username = (v3User && v3User.username) || (profile && profile.username) || meSlug || ('user_' + cfg.uid);
            const picture = (v3User && v3User.picture) || (profile && profile.picture) || null;
            return {
                uid: Number(cfg.uid),
                username: String(username),
                userslug: meSlug || String(username),
                email: email ? String(email).trim() : '',
                picture: picture ? String(picture) : null,
                postcount: Number((v3User && v3User.postcount) ?? (profile && profile.postcount) ?? 0) || 0,
                reputation: Number((v3User && v3User.reputation) ?? (profile && profile.reputation) ?? 0) || 0,
                status: String((v3User && v3User.status) || (profile && profile.status) || 'online')
            };
        } catch (_) {
            return null;
        }
    })()`;

    const isTypevnReadyUrl = (rawUrl) => {
        if (!rawUrl || typeof rawUrl !== "string") return false;
        try {
            const parsed = new URL(rawUrl);
            const host = parsed.hostname.toLowerCase();
            if (host !== "type.vn" && host !== "www.type.vn") return false;
            const pathname = (parsed.pathname || "/").toLowerCase();
            if (
                pathname.startsWith("/auth/") ||
                pathname.startsWith("/login") ||
                pathname.startsWith("/register")
            ) {
                return false;
            }
            return true;
        } catch (_) {
            return false;
        }
    };

    const runTypevnGoogleLoginViaElectronWindow = () => new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            try {
                if (authWin && !authWin.isDestroyed()) authWin.close();
            } catch (_) {}
            try {
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
            } catch (_) {}
            resolve(result);
        };

        const authSess = session.fromPartition("persist:typevn-google-auth");
        const authWin = new BrowserWindow({
            width: 540,
            height: 740,
            parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
            title: "Đăng nhập nhanh bằng Google - AI Type",
            autoHideMenuBar: true,
            webPreferences: {
                session: authSess,
                nodeIntegration: false,
                contextIsolation: true
            }
        });

        try {
            if (trueAgent) authWin.webContents.setUserAgent(trueAgent);
        } catch (_) {}

        const checkLoggedIn = async () => {
            if (settled || authWin.isDestroyed()) return;
            const curUrl = authWin.webContents.getURL();
            if (!isTypevnReadyUrl(curUrl)) return;
            try {
                const user = await authWin.webContents.executeJavaScript(TYPEVN_EXTRACT_USER_JS, true);
                if (user && user.uid) {
                    finish({ success: true, user });
                }
            } catch (_) {}
        };

        authWin.webContents.on("did-finish-load", checkLoggedIn);
        authWin.webContents.on("did-navigate", checkLoggedIn);
        authWin.on("closed", () => finish({ success: false, canceled: true }));

        (async () => {
            try {
                const existing = await authSess.cookies.get({ domain: "type.vn" });
                for (const c of existing) {
                    const cUrl = `http${c.secure ? "s" : ""}://${String(c.domain || "type.vn").replace(/^\./, "")}${c.path || "/"}`;
                    await authSess.cookies.remove(cUrl, c.name).catch(() => {});
                }
            } catch (_) {}
            if (!authWin.isDestroyed()) {
                authWin.loadURL("https://type.vn/auth/google").catch((err) => {
                    finish({ success: false, error: err?.message || "Không thể mở trang đăng nhập Google." });
                });
            }
        })();
    });

    ipcMain.handle("typevn-google-login", async () => {
        if (isTypevnGoogleLoginRunning) {
            return { success: false, error: "Cửa sổ đăng nhập Google đang được mở. Vui lòng hoàn tất hoặc đóng cửa sổ cũ." };
        }
        isTypevnGoogleLoginRunning = true;

        let browserInstance = null;
        let browserProcess = null;

        try {
            const browserPath = getSystemBrowserForGoogleAuth();
            if (!browserPath) {
                return await runTypevnGoogleLoginViaElectronWindow();
            }

            const debugPort = await getFreeLocalPort();
            const profileDir = path.join(app.getPath("userData"), "typevn-google-auth-profile");
            if (!fs.existsSync(profileDir)) {
                fs.mkdirSync(profileDir, { recursive: true });
            }

            const browserArgs = [
                `--remote-debugging-port=${debugPort}`,
                `--user-data-dir=${profileDir}`,
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync",
                "--disable-features=ChromeSigninInterceptEnabled,DialMediaRouteProvider",
                "--disable-infobars",
                "--window-size=540,740",
                "about:blank"
            ];

            let processExited = false;
            browserProcess = require("child_process").spawn(browserPath, browserArgs, {
                detached: false,
                stdio: "ignore"
            });
            browserProcess.on("exit", () => {
                processExited = true;
            });

            // Chờ CDP endpoint sẵn sàng (tối đa ~10 giây)
            for (let attempt = 0; attempt < 25; attempt++) {
                if (processExited) break;
                await new Promise((r) => setTimeout(r, 400));
                try {
                    browserInstance = await puppeteer.connect({
                        browserURL: `http://127.0.0.1:${debugPort}`,
                        defaultViewport: null
                    });
                    break;
                } catch (_) {}
            }

            if (!browserInstance) {
                try { if (browserProcess) browserProcess.kill(); } catch (_) {}
                browserProcess = null;
                return await runTypevnGoogleLoginViaElectronWindow();
            }

            const pages = await browserInstance.pages();
            const loginPage = pages.find((p) => !p.isClosed()) || (await browserInstance.newPage());

            // Xóa phiên cookie cũ trên type.vn (giữ nguyên cookie Google để chọn tài khoản 1 chạm)
            try {
                const cdp = await loginPage.createCDPSession();
                const { cookies } = await cdp.send("Network.getAllCookies");
                for (const c of cookies || []) {
                    const d = String(c.domain || "").toLowerCase();
                    if (d === "type.vn" || d === ".type.vn" || d.endsWith(".type.vn")) {
                        await cdp.send("Network.deleteCookies", {
                            name: c.name,
                            domain: c.domain,
                            path: c.path || "/"
                        }).catch(() => {});
                    }
                }
                await cdp.detach().catch(() => {});
            } catch (_) {}

            try { await loginPage.bringToFront(); } catch (_) {}
            await loginPage.goto("https://type.vn/auth/google", {
                waitUntil: "domcontentloaded",
                timeout: 30000
            }).catch(() => {});

            let authenticatedUser = null;
            const maxChecks = 420; // ~5 phút (700ms * 420)
            for (let i = 0; i < maxChecks; i++) {
                if (processExited || !browserInstance.isConnected()) break;
                await new Promise((r) => setTimeout(r, 700));

                let activePages = [];
                try {
                    activePages = (await browserInstance.pages()).filter((p) => !p.isClosed());
                } catch (_) {
                    break;
                }
                if (activePages.length === 0) break;

                for (const p of activePages) {
                    let curUrl = "";
                    try { curUrl = p.url(); } catch (_) { continue; }
                    if (!isTypevnReadyUrl(curUrl)) continue;

                    try {
                        const user = await p.evaluate(TYPEVN_EXTRACT_USER_JS);
                        if (user && user.uid) {
                            authenticatedUser = user;
                            break;
                        }
                    } catch (_) {}
                }

                if (authenticatedUser) break;
            }

            try { if (browserInstance) await browserInstance.close(); } catch (_) {}
            try { if (browserProcess && !browserProcess.killed) browserProcess.kill(); } catch (_) {}
            try {
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
            } catch (_) {}

            if (authenticatedUser && authenticatedUser.uid) {
                return { success: true, user: authenticatedUser };
            }
            return { success: false, canceled: true };
        } catch (err) {
            try { if (browserInstance) await browserInstance.close(); } catch (_) {}
            try { if (browserProcess && !browserProcess.killed) browserProcess.kill(); } catch (_) {}
            return { success: false, error: err?.message || "Lỗi khi đăng nhập nhanh bằng Google." };
        } finally {
            isTypevnGoogleLoginRunning = false;
        }
    });

    const launchChromeAppTool = async (payload) => {
        try {
            const rawUrl = typeof payload === "string" ? payload : (payload && payload.url ? payload.url : "");
            const targetUrl = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : "https://www.google.com";
            await shell.openExternal(targetUrl);
            return { success: true, mode: "external", url: targetUrl };
        } catch (err) {
            return { success: false, error: err.message };
        }
    };

    ipcMain.handle("launch-chrome-app-tool", async (_event, payload) => {
        return await launchChromeAppTool(payload);
    });

    // Chạy hàm load ngay khi khởi tạo
    loadBinaries();

    startGoService();
    startSttWebSocketServer();
    startSttServer();
    createMainWindow();

    try {
        process.env.TYPE_LITE_PORT = String(TYPE_LITE_PORT);
        require("./type-lite/type-lite.js");
        sendToRenderer("tools-log", `Type: Khởi chạy server type-lite nhúng thành công (cổng ${TYPE_LITE_PORT}).`);
    } catch (err) {
        sendToRenderer("tools-log", `Type lỗi khởi động nhúng: ${err.message}`);
    }

    // ===== IPC: Xoá toàn bộ cookie Google để đăng nhập lại =====
    ipcMain.handle("clear-google-cookies", async () => {
        try {
            const wvSess = session.fromPartition("persist:gemini-webview");
            let removedCount = 0;
            for (const sess of [session.defaultSession, wvSess]) {
                const cookies = await sess.cookies.get({});
                for (const cookie of cookies) {
                    if (cookie.domain.includes("google") || cookie.domain.includes("labs.google")) {
                        const url = `http${cookie.secure ? "s" : ""}://${cookie.domain.replace(/^\./, "")}${cookie.path}`;
                        await sess.cookies.remove(url, cookie.name);
                        removedCount++;
                    }
                }
                try { await sess.cookies.flushStore(); } catch (e) { }
            }
            hasGoogleCookiesCached = false;

            const googleAuthDir = path.join(app.getPath("userData"), "google-auth-profile");
            if (fs.existsSync(googleAuthDir)) {
                fs.rmSync(googleAuthDir, { recursive: true, force: true });
            }
            if (fs.existsSync(googleAuthMirrorPath)) {
                fs.rmSync(googleAuthMirrorPath, { force: true });
            }

            sendToRenderer("tools-log", `[Gemini-Auth] Đã xoá ${removedCount} cookie Google.`);
            return { success: true, removed: removedCount };
        } catch (err) {
            sendToRenderer("tools-log", `[Gemini-Auth] Lỗi xoá cookie: ${err.message}`);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle("clear-all-cookies", async () => {
        try {
            await session.defaultSession.clearStorageData();
            await session.fromPartition("persist:gemini-webview").clearStorageData();
            hasGoogleCookiesCached = false;

            const googleAuthDir = path.join(app.getPath("userData"), "google-auth-profile");
            if (fs.existsSync(googleAuthDir)) {
                fs.rmSync(googleAuthDir, { recursive: true, force: true });
            }
            if (fs.existsSync(googleAuthMirrorPath)) {
                fs.rmSync(googleAuthMirrorPath, { force: true });
            }

            if (targetWindow && targetWindow.webContents && !targetWindow.webContents.isDestroyed()) {
                await targetWindow.webContents.session.clearStorageData();
            }

            sendToRenderer("tools-log", "[Gemini-Auth] Đã xoá toàn bộ Cookie và Storage của ứng dụng.");
            return { success: true };
        } catch (err) {
            sendToRenderer("tools-log", `[Gemini-Auth] Lỗi xoá tất cả cookie: ${err.message}`);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle("clear-webview-auth", async () => {
        try {
            await session.fromPartition("persist:gemini-webview").clearStorageData();
            hasGoogleCookiesCached = false;

            const googleAuthDir = path.join(app.getPath("userData"), "google-auth-profile");
            if (fs.existsSync(googleAuthDir)) {
                fs.rmSync(googleAuthDir, { recursive: true, force: true });
            }
            if (fs.existsSync(googleAuthMirrorPath)) {
                fs.rmSync(googleAuthMirrorPath, { force: true });
            }
            return { success: true };
        } catch (error) {
            console.error("Lỗi khi xoá auth webview:", error);
            return { success: false, error: error.message };
        }
    });

    // Lắng nghe Webview sinh ra từ giao diện Angular (nếu có) để Auto-map nó làm đối tượng lấy hình ảnh
    app.on("web-contents-created", (event, contents) => {
        if (contents.getType() === "window") {
            contents.on("will-attach-webview", (embedEvent, webPreferences, params) => {
                const preloadPath = resolvePreload();
                webPreferences.preload = preloadPath;
                webPreferences.contextIsolation = true;
                webPreferences.plugins = true;
                webPreferences.autoplayPolicy = "no-user-gesture-required";
                console.log(`[Zalo Webview] Đã tiêm preload script vào webview: ${preloadPath}`);
            });
        }
        if (contents.getType() === "webview") {
            try { contents.setUserAgent(trueAgent); } catch (e) { }

            const EventEmitter = require("events");
            const fakeEmitter = new EventEmitter();
            targetWindow = {
                isWebview: true,
                webContents: contents,
                isDestroyed: () => contents.isDestroyed(),
                close: () => { },
                once: (...args) => fakeEmitter.once(...args),
                on: (...args) => fakeEmitter.on(...args),
                removeListener: (...args) => fakeEmitter.removeListener(...args),
                emit: (...args) => fakeEmitter.emit(...args),
            };

            contents.on("context-menu", (event, params) => {
            });

            contents.on("console-message", (event) => {
                const fs = require("fs");
                const logPath = require("path").join(app.getPath("userData"), "webview.log");
                try {
                    fs.appendFileSync(logPath, `[WEBVIEW] ${event.level}: ${event.message} (line ${event.line} at ${event.sourceId})\n`);
                } catch (e) {
                    console.error("Failed to write to webview.log:", e);
                }
            });

            contents.on("will-navigate", (e, url) => {
                if (url.includes("trigger-stealth-login")) {
                    e.preventDefault();
                    launchStealthLogin(contents.getURL(), contents);
                }
            });

            contents.setWindowOpenHandler(({ url }) => {
                if (url.includes("accounts.google.com")) {
                    if (!hasGoogleCookiesCached) {
                        launchStealthLogin(url, contents);
                        return { action: "deny" };
                    }
                    return {
                        action: "allow",
                        overrideBrowserWindowOptions: {
                            width: 540,
                            height: 720,
                            autoHideMenuBar: true,
                            webPreferences: {
                                partition: "persist:gemini-webview",
                                contextIsolation: true,
                                nodeIntegration: false,
                                preload: resolvePreload()
                            }
                        }
                    };
                }
                return {
                    action: "allow",
                    overrideBrowserWindowOptions: {
                        width: 1024,
                        height: 800,
                        autoHideMenuBar: true,
                        webPreferences: {
                            partition: "persist:gemini-webview",
                            contextIsolation: true,
                            nodeIntegration: false,
                            preload: resolvePreload()
                        }
                    }
                };
            });

            contents.session.on('will-download', (event, item, webContents) => {
                const fileName = item.getFilename();
                sendToRenderer("tools-log", `[Webview] Bắt đầu tải file: ${fileName}`);

                item.on('updated', (event, state) => {
                    if (state === 'interrupted') {
                        sendToRenderer("tools-log", "[Webview] Tải xuống bị gián đoạn.");
                    } else if (state === 'progressing') {
                        if (item.isPaused()) {
                            sendToRenderer("tools-log", "[Webview] Tải xuống bị tạm dừng.");
                        }
                    }
                });

                item.once('done', (event, state) => {
                    if (state === 'completed') {
                        const localPath = item.getSavePath();
                        sendToRenderer("tools-log", `[Webview] Tải xuống hoàn tất: ${localPath}`);

                        // Gửi sự kiện cho Angular Frontend biết
                        if (mainWindow) {
                            mainWindow.webContents.send('webview-download-complete', {
                                file: localPath,
                                name: fileName
                            });
                        }
                    } else {
                        sendToRenderer("tools-log", `[Webview] Tải xuống thất bại: ${state}`);
                    }
                });
            });

            sendToRenderer("tools-log", "[Webview] �?ã đính kèm thẻ webview mới vào luồng Download Ảnh tự động!");
        }
    });

    if (binaries.downloader) {
        downloaderProcess = execFile(binaries.downloader, [], (err, stdout, stderr) => {
            if (err) sendToRenderer("tools-log", `�?� Downloader lỗi: ${err}`);
            if (stdout) sendToRenderer("tools-log", `📥 Downloader: ${stdout}`);
            if (stderr) sendToRenderer("tools-log", `⚠�? Downloader stderr: ${stderr}`);
        });
    }

    // ===== EXTRACT LAST FRAME IPC =====
    ipcMain.handle("extract-last-frame-old", async (_event, videoPath) => {
        return new Promise((resolve, reject) => {
            if (!binaries.ffmpeg) {
                return reject(new Error("Không tìm thấy FFmpeg"));
            }
            try {
                const imgDir = path.dirname(videoPath);
                const ext = path.extname(videoPath);
                const baseName = path.basename(videoPath, ext);
                const outputFileName = `${baseName}_last_frame.jpg`;
                const outputPath = path.join(imgDir, outputFileName);

                const ffmpegPath = binaries.ffmpeg;
                const args = [
                    "-sseof", "-0.1",
                    "-i", videoPath,
                    "-update", "1",
                    "-q:v", "2",
                    "-y",
                    outputPath
                ];

                sendToRenderer("tools-log", `[FFmpeg] Trích xuất last frame: ${args.join(" ")}`);
                const child = spawn(ffmpegPath, args);

                let stderrOutput = "";
                child.stderr.on("data", (data) => {
                    stderrOutput += data.toString();
                });

                child.on("close", (code) => {
                    if (code === 0) {
                        resolve({ success: true, path: outputPath });
                    } else {
                        sendToRenderer("tools-log", `[FFmpeg Error] ${stderrOutput}`);
                        reject(new Error(`FFmpeg exited with code ${code}`));
                    }
                });

                child.on("error", (err) => {
                    reject(err);
                });
            } catch (err) {
                reject(err);
            }
        });
    });
    // Function to get video fps using ffmpeg
    const getVideoFPS = (ffmpegPath, videoPath) => {
        return new Promise((resolve) => {
            const child = spawn(ffmpegPath, ['-i', videoPath]);
            let stderr = '';
            child.stderr.on('data', (data) => stderr += data.toString());
            child.on('close', () => {
                const match = stderr.match(/, ([\d.]+) fps/);
                if (match && match[1]) {
                    resolve(parseFloat(match[1]));
                } else {
                    resolve(1); // fallback
                }
            });
        });
    };

    // Function to get exact media duration using ffmpeg
    const getMediaDuration = (ffmpegPath, filePath) => {
        return new Promise((resolve) => {
            const cmd = ffmpegPath || 'ffmpeg';
            try {
                const child = spawn(cmd, ['-i', filePath]);
                let stderr = '';
                child.stderr.on('data', (data) => stderr += data.toString());
                child.on('error', () => resolve(0));
                child.on('close', () => {
                    const match = stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
                    if (match) {
                        const hours = parseFloat(match[1]);
                        const mins = parseFloat(match[2]);
                        const secs = parseFloat(match[3]);
                        resolve(hours * 3600 + mins * 60 + secs);
                    } else {
                        resolve(0);
                    }
                });
            } catch (e) {
                resolve(0);
            }
        });
    };

    ipcMain.handle('get-media-duration', async (_event, filePath) => {
        try {
            let cleanPath = String(filePath || '').trim().replace(/^file:\/{2,3}/i, '').replace(/^media:\/{2,3}/i, '');
            try { cleanPath = decodeURIComponent(cleanPath); } catch (e) {}
            cleanPath = cleanPath.split('?')[0].split('#')[0];
            if (!cleanPath.startsWith('/') && !/^[a-zA-Z]:/.test(cleanPath)) cleanPath = '/' + cleanPath;
            cleanPath = path.normalize(cleanPath);
            const cmd = binaries.ffmpeg || 'ffmpeg';
            const dur = await getMediaDuration(cmd, cleanPath);
            return { success: true, duration: dur };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ===== EXTRACT VIDEO FRAMES IPC =====
    ipcMain.handle("extract-video-frames", async (_event, payload) => {
        return new Promise(async (resolve, reject) => {
            if (!binaries.ffmpeg) {
                return reject(new Error("Không tìm thấy FFmpeg"));
            }
            try {
                const videoPath = typeof payload === 'string' ? payload : payload.videoPath;
                const interval = typeof payload === 'object' && payload.interval ? payload.interval : null;
                const startTime = typeof payload === 'object' && payload.startTime !== undefined ? payload.startTime : 0;
                const duration = typeof payload === 'object' && payload.duration !== undefined ? payload.duration : null;

                const videoPathDecoded = videoPath.replace('file://', '');
                const stats = fs.statSync(videoPathDecoded);
                const fileSize = stats.size;
                const baseName = path.basename(videoPathDecoded, path.extname(videoPathDecoded)).replace(/[^a-zA-Z0-9_-]/g, '_');
                
                let cacheDirName = `_frames_${baseName}_${fileSize}`;
                if (interval) cacheDirName += `_int_${interval}`;
                if (startTime > 0) cacheDirName += `_ss_${startTime}`;
                if (duration) cacheDirName += `_t_${duration}`;

                const downloadsPath = app.getPath('downloads');
                const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
                if (!fs.existsSync(aiTypingDir)) {
                    fs.mkdirSync(aiTypingDir, { recursive: true });
                }

                const tempDir = path.join(aiTypingDir, cacheDirName);
                
                const fps = await getVideoFPS(binaries.ffmpeg, videoPath);
                const effectiveFps = interval ? (1 / interval) : fps;

                // Caching logic
                if (fs.existsSync(tempDir)) {
                    const allFiles = fs.readdirSync(tempDir);
                    const frameFiles = allFiles.filter(f => f.startsWith('frame_') && f.endsWith('.jpg')).sort();
                    if (frameFiles.length > 0) {
                        sendToRenderer("tools-log", `[FFmpeg] Sử dụng lại frames đã trích xuất: ${tempDir}`);
                        const framePaths = frameFiles.map(f => path.join(tempDir, f));
                        return resolve({ success: true, paths: framePaths, fps: effectiveFps });
                    }
                } else {
                    fs.mkdirSync(tempDir, { recursive: true });
                }

                const framePattern = path.join(tempDir, 'frame_%05d.jpg');
                const ffmpegPath = binaries.ffmpeg;

                const vfFilter = interval ? `scale=720:-1,fps=1/${interval}` : "scale=720:-1";
                const args = ["-y"];
                
                if (startTime > 0) {
                    args.push("-ss", startTime.toString());
                }
                
                args.push("-i", videoPath);
                
                if (duration) {
                    args.push("-t", duration.toString());
                }
                
                args.push(
                    "-vf", vfFilter,
                    "-q:v", "2",
                    framePattern
                );

                sendToRenderer("tools-log", `[FFmpeg] Trích xuất frames: ${args.join(" ")}`);
                const child = spawn(ffmpegPath, args);

                let stderrOutput = "";
                child.stderr.on("data", (data) => {
                    stderrOutput += data.toString();
                });

                child.on("close", (code) => {
                    if (code === 0) {
                        const allFiles = fs.readdirSync(tempDir);
                        const frameFiles = allFiles.filter(f => f.startsWith('frame_') && f.endsWith('.jpg')).sort();
                        const framePaths = frameFiles.map(f => path.join(tempDir, f));
                        resolve({ success: true, paths: framePaths, fps: effectiveFps });
                    } else {
                        sendToRenderer("tools-log", `[FFmpeg Error] ${stderrOutput}`);
                        reject(new Error(`FFmpeg exited with code ${code}`));
                    }
                });

                child.on("error", (err) => {
                    reject(err);
                });
            } catch (err) {
                reject(err);
            }
        });
    });

    // ===== SAVE BASE64 IPC =====
    ipcMain.handle("save-base64", async (_event, payload) => {
        try {
            let { base64, fileName, folder, username, customDataSubDir } = payload || {};
            if (!base64) return { success: false, error: "Empty base64 data" };

            // Strip data URI prefix if present
            if (base64.startsWith('data:')) {
                base64 = base64.split(',')[1];
            }

            const docDir = documentsDir || path.join(os.homedir(), "Documents");
            const dataRoot = path.join(docDir, "ai.type", "data");
            let targetDir = path.join(dataRoot, "uploads");
            if (customDataSubDir && typeof customDataSubDir === "string") {
                const safeSegs = customDataSubDir
                    .replace(/\\/g, "/")
                    .split("/")
                    .filter((s) => s && s !== "." && s !== "..");
                if (safeSegs.length > 0) {
                    targetDir = path.join(dataRoot, ...safeSegs);
                }
            } else if (folder && username) {
                targetDir = path.join(targetDir, folder, username);
            } else if (username) {
                targetDir = path.join(targetDir, username);
            } else if (folder) {
                targetDir = path.join(targetDir, folder);
            }

            fs.mkdirSync(targetDir, { recursive: true });

            const fname = fileName || `image_${Date.now()}.png`;
            const filePath = path.join(targetDir, fname);
            const buffer = Buffer.from(base64, "base64");
            fs.writeFileSync(filePath, buffer);

            // Tự động chuyển đổi các video HEVC (H.265) / AV1 / 10-bit từ Seedance/Kling sang H.264 8-bit yuv420p
            // để Chromium / Electron giải mã hiển thị hình ảnh đầy đủ trên mọi hệ điều hành
            if (fname.toLowerCase().endsWith('.mp4')) {
                await ensureFileIsPlayableH264Mp4(filePath);
            }

            return { success: true, path: filePath, fileName: fname };
        } catch (err) {
            console.error("save-base64 error:", err);
            return { success: false, error: err.message };
        }
    });

    // ===== OVERWRITE FILE BASE64 IPC =====
    ipcMain.handle("overwrite-file-base64", async (_event, payload) => {
        return new Promise((resolve, reject) => {
            try {
                let { filePath, base64 } = payload;
                filePath = filePath.replace('file://', '').replace(/\\/g, '/');
                const buffer = Buffer.from(base64, 'base64');
                fs.writeFileSync(filePath, buffer);
                resolve({ success: true });
            } catch (err) {
                console.error('overwrite-file-base64 error:', err);
                reject(err);
            }
        });
    });

    // ===== MOCK AI EDIT FRAMES IPC =====
    ipcMain.handle("mock-ai-edit-frames", async (_event, payload) => {
        return new Promise((resolve, reject) => {
            if (!binaries.ffmpeg) return reject(new Error("Không tìm thấy FFmpeg"));
            try {
                const { dirPath, attachmentUrl } = payload;
                if (!fs.existsSync(dirPath)) return reject(new Error("Thư mục frames không tồn tại"));
                if (!attachmentUrl) return resolve({ success: true }); // No attachment = no mock edit
                
                let attachPath = attachmentUrl.replace('file://', '').replace(/\\/g, '/');
                // Ensure attachPath is valid
                if (!fs.existsSync(attachPath)) {
                    // Try decoding URI
                    attachPath = decodeURIComponent(attachPath);
                    if (!fs.existsSync(attachPath)) return resolve({ success: true }); // Ignore if not found
                }
                
                const framePattern = path.join(dirPath, 'frame_%05d.jpg');
                const tempPattern = path.join(dirPath, 'temp_%05d.jpg');
                const ffmpegPath = binaries.ffmpeg;
                
                // Scale attachment to 200px width and overlay in center
                const args = [
                    "-y",
                    "-i", framePattern,
                    "-i", attachPath,
                    "-filter_complex", "[1:v]scale=250:-1[ov];[0:v][ov]overlay=x=(main_w-overlay_w)/2:y=(main_h-overlay_h)/2",
                    "-q:v", "2",
                    tempPattern
                ];

                sendToRenderer("tools-log", `[FFmpeg] Mock AI Edit frames: ${args.join(" ")}`);
                const child = spawn(ffmpegPath, args);

                let stderrOutput = "";
                child.stderr.on("data", (data) => { stderrOutput += data.toString(); });

                child.on("close", (code) => {
                    if (code === 0) {
                        // Rename temp back to frame
                        const allFiles = fs.readdirSync(dirPath);
                        const frameFiles = allFiles.filter(f => f.startsWith('frame_') && f.endsWith('.jpg')).sort();
                        frameFiles.forEach((file, index) => {
                            const tempFile = `temp_${String(index + 1).padStart(5, '0')}.jpg`;
                            const tempPath = path.join(dirPath, tempFile);
                            const origPath = path.join(dirPath, file);
                            if (fs.existsSync(tempPath)) {
                                fs.renameSync(tempPath, origPath);
                            }
                        });
                        resolve({ success: true });
                    } else {
                        console.error("[Mock AI Edit error]", stderrOutput);
                        resolve({ success: false, error: stderrOutput }); // Resolve anyway so it doesn't break
                    }
                });
                
                child.on("error", (err) => { reject(err); });
            } catch (err) {
                reject(err);
            }
        });
    });

    // ===== MERGE FRAMES TO VIDEO IPC =====
    ipcMain.handle("merge-frames-to-video", async (_event, payload) => {
        return new Promise((resolve, reject) => {
            if (!binaries.ffmpeg) {
                return reject(new Error("Không tìm thấy FFmpeg"));
            }
            try {
                const { dirPath, fps } = payload;
                if (!fs.existsSync(dirPath)) {
                    return reject(new Error("Thư mục frames không tồn tại"));
                }
                
                const outputFileName = `magic_kling_${Date.now()}.mp4`;
                const outputPath = path.join(app.getPath('downloads'), 'AI.TYPING', outputFileName);
                
                const framePattern = path.join(dirPath, 'frame_%05d.jpg');
                const ffmpegPath = binaries.ffmpeg;
                
                const args = [
                    "-y",
                    "-framerate", fps ? fps.toString() : "1",
                    "-i", framePattern,
                    "-c:v", "libx264",
                    "-pix_fmt", "yuv420p",
                    outputPath
                ];

                sendToRenderer("tools-log", `[FFmpeg] Gộp frames thành video: ${args.join(" ")}`);
                const child = spawn(ffmpegPath, args);

                let stderrOutput = "";
                child.stderr.on("data", (data) => {
                    stderrOutput += data.toString();
                });

                child.on("close", (code) => {
                    if (code === 0) {
                        return resolve({ success: true, videoPath: outputPath });
                    } else {
                        console.error("[FFmpeg merge error]:", stderrOutput);
                        return reject(new Error(`Lỗi gộp video (code ${code}): ` + stderrOutput));
                    }
                });
                
                child.on("error", (err) => {
                    reject(err);
                });
            } catch (err) {
                console.error(err);
                reject(err);
            }
        });
    });

    function getVideoWorkingDir(videoOrAudioPath, defaultPrefix = 'video') {
        const downloadsPath = app.getPath('downloads');
        const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
        if (!fs.existsSync(aiTypingDir)) {
            fs.mkdirSync(aiTypingDir, { recursive: true });
        }

        if (videoOrAudioPath) {
            let cleanPath = String(videoOrAudioPath).trim();
            cleanPath = cleanPath.replace(/^file:\/{2,3}/i, '').replace(/^media:\/{2,3}/i, '');
            if (process.platform === 'win32' && cleanPath.startsWith('/')) cleanPath = cleanPath.slice(1);
            cleanPath = decodeURIComponent(cleanPath.split('?')[0].split('#')[0]);

            // If it's already directly inside a subfolder of AI.TYPING, reuse that subfolder
            const parentDir = path.dirname(cleanPath);
            if (parentDir.startsWith(aiTypingDir) && parentDir !== aiTypingDir) {
                return parentDir;
            }

            // Otherwise, create a dedicated subfolder named after the video/audio file
            const ext = path.extname(cleanPath);
            let baseName = path.basename(cleanPath, ext).replace(/[^\w\d\-_.]/g, '_').replace(/_+/g, '_').substring(0, 60);
            if (!baseName || baseName === '_') baseName = `${defaultPrefix}_${Date.now()}`;
            const targetDir = path.join(aiTypingDir, baseName);
            if (!fs.existsSync(targetDir)) {
                fs.mkdirSync(targetDir, { recursive: true });
            }
            return targetDir;
        }

        const targetDir = path.join(aiTypingDir, `${defaultPrefix}_${Date.now()}`);
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        return targetDir;
    }

    // ===== EXTRACT AUDIO IPC =====
    ipcMain.handle("extract-audio", async (_event, payload) => {
        return new Promise((resolve, reject) => {
            if (!binaries.ffmpeg) {
                return reject(new Error("Không tìm thấy FFmpeg"));
            }
            try {
                const videoPath = typeof payload === "string" ? payload : payload.videoPath;
                const startTime = typeof payload === "object" && payload.startTime !== undefined ? Number(payload.startTime) : null;
                const duration = typeof payload === "object" && payload.duration !== undefined ? Number(payload.duration) : null;

                const videoDir = getVideoWorkingDir(videoPath);
                const ext = path.extname(videoPath);
                const baseName = path.basename(videoPath, ext).replace(/[^\w\d\-_.]/g, '_');
                const outputFileName = `${baseName}_audio_${Date.now()}.mp3`;
                const outputPath = path.join(videoDir, outputFileName);

                // Dọn dẹp các file audio cũ của video này trong videoDir
                try {
                    if (fs.existsSync(videoDir)) {
                        const existingFiles = fs.readdirSync(videoDir);
                        for (const f of existingFiles) {
                            if (f.startsWith(baseName) && f.includes('_audio_') && f.endsWith('.mp3')) {
                                try { fs.unlinkSync(path.join(videoDir, f)); } catch (e) {}
                            }
                        }
                    }
                } catch (cleanErr) {
                    console.warn('[extract-audio] Lỗi dọn dẹp audio cũ:', cleanErr);
                }

                const ffmpegPath = binaries.ffmpeg;
                const args = ["-y"];

                if (startTime !== null && startTime > 0) {
                    args.push("-ss", startTime.toFixed(3));
                }
                args.push("-i", videoPath);
                if (duration !== null && duration > 0) {
                    args.push("-t", duration.toFixed(3));
                }

                args.push(
                    "-vn", // No video
                    "-acodec", "libmp3lame",
                    "-q:a", "2", // Good quality
                    outputPath
                );

                sendToRenderer("tools-log", `[FFmpeg] Tách audio sang ${outputPath}: ${args.join(" ")}`);
                const child = spawn(ffmpegPath, args);

                let stderrOutput = "";
                child.stderr.on("data", (data) => {
                    stderrOutput += data.toString();
                });

                child.on("close", async (code) => {
                    if (code === 0 && fs.existsSync(outputPath)) {
                        const exactDur = await getMediaDuration(ffmpegPath, outputPath);
                        resolve({
                            audioPath: outputPath,
                            duration: exactDur > 0 ? exactDur : duration
                        });
                    } else {
                        reject(new Error(`FFmpeg error (code ${code}): ${stderrOutput}`));
                    }
                });

                child.on("error", (err) => {
                    reject(err);
                });
            } catch (err) {
                reject(err);
            }
        });
    });

    function formatSecondsToSRT(seconds) {
        const totalMs = Math.round(seconds * 1000);
        const hrs = Math.floor(totalMs / 3600000);
        const mins = Math.floor((totalMs % 3600000) / 60000);
        const secs = Math.floor((totalMs % 60000) / 1000);
        const ms = totalMs % 1000;
        return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
    }

    function formatSecondsToVTT(seconds) {
        const totalMs = Math.round(seconds * 1000);
        const hrs = Math.floor(totalMs / 3600000);
        const mins = Math.floor((totalMs % 3600000) / 60000);
        const secs = Math.floor((totalMs % 60000) / 1000);
        const ms = totalMs % 1000;
        return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
    }

    function generateSubtitlesFiles(videoDir, baseName, segments) {
        if (!segments || !Array.isArray(segments) || segments.length === 0) return null;

        const sorted = [...segments].sort((a, b) => (Number(a.startTime) || 0) - (Number(b.startTime) || 0));

        let srtContent = "";
        let vttContent = "WEBVTT\n\n";
        let srtViContent = "";
        let vttViContent = "WEBVTT\n\n";
        let hasVietnamese = false;

        sorted.forEach((seg, idx) => {
            const start = Math.max(0, Number(seg.startTime) || 0);
            const end = Math.max(start + 0.3, Number(seg.endTime) || (start + (Number(seg.duration) || 3)));
            const text = String(seg.text || '').trim();
            const viText = String(seg.vietnameseText || seg.viText || text).trim();

            if (!text && !viText) return;

            if (seg.vietnameseText && seg.vietnameseText.trim() !== text) {
                hasVietnamese = true;
            }

            // Original SRT format
            srtContent += `${idx + 1}\n`;
            srtContent += `${formatSecondsToSRT(start)} --> ${formatSecondsToSRT(end)}\n`;
            srtContent += `${text || viText}\n\n`;

            // Original VTT format
            vttContent += `${idx + 1}\n`;
            vttContent += `${formatSecondsToVTT(start)} --> ${formatSecondsToVTT(end)}\n`;
            vttContent += `${text || viText}\n\n`;

            // Vietnamese SRT format
            srtViContent += `${idx + 1}\n`;
            srtViContent += `${formatSecondsToSRT(start)} --> ${formatSecondsToSRT(end)}\n`;
            srtViContent += `${viText}\n\n`;

            // Vietnamese VTT format
            vttViContent += `${idx + 1}\n`;
            vttViContent += `${formatSecondsToVTT(start)} --> ${formatSecondsToVTT(end)}\n`;
            vttViContent += `${viText}\n\n`;
        });

        try {
            const srtPath = path.join(videoDir, `${baseName}.srt`);
            const vttPath = path.join(videoDir, `${baseName}.vtt`);
            fs.writeFileSync(srtPath, srtContent.trim() + '\n', 'utf8');
            fs.writeFileSync(vttPath, vttContent.trim() + '\n', 'utf8');
            sendToRenderer("tools-log", `[Phụ đề] Đã lưu file phụ đề gốc .SRT và .VTT vào: ${srtPath}`);

            let srtViPath = null;
            let vttViPath = null;
            if (hasVietnamese || (srtViContent && !baseName.endsWith('_vi'))) {
                srtViPath = path.join(videoDir, `${baseName}_vi.srt`);
                vttViPath = path.join(videoDir, `${baseName}_vi.vtt`);
                fs.writeFileSync(srtViPath, srtViContent.trim() + '\n', 'utf8');
                fs.writeFileSync(vttViPath, vttViContent.trim() + '\n', 'utf8');
                sendToRenderer("tools-log", `[Phụ đề Tiếng Việt] Đã tạo thêm file phụ đề Tiếng Việt .SRT vào: ${srtViPath}`);
            }

            return { srtPath, vttPath, srtViPath, vttViPath };
        } catch (e) {
            console.error('[Phụ đề] Lỗi ghi file subtitle:', e);
            return null;
        }
    }

    // ===== EXPORT SUBTITLES IPC =====
    ipcMain.handle("export-subtitles", async (_event, payload) => {
        try {
            const { videoPath, subtitles, filename } = payload || {};
            const videoDir = getVideoWorkingDir(videoPath);
            const baseName = filename || path.basename(videoPath || 'subtitles', path.extname(videoPath || '')).replace(/[^\w\d\-_.]/g, '_');
            const result = generateSubtitlesFiles(videoDir, baseName, subtitles);
            return { success: true, ...result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ===== SPLIT AUDIO SEGMENTS IPC =====
    ipcMain.handle("split-audio-segments", async (_event, payload) => {
        const { audioPath, segments } = payload || {};
        if (!binaries.ffmpeg) {
            throw new Error("Không tìm thấy FFmpeg");
        }
        if (!segments || !Array.isArray(segments) || segments.length === 0) {
            return [];
        }

        let cleanAudioPath = String(audioPath || '').trim();
        cleanAudioPath = cleanAudioPath.replace(/^file:\/{2,3}/i, '').replace(/^media:\/{2,3}/i, '');
        if (process.platform === 'win32' && cleanAudioPath.startsWith('/')) cleanAudioPath = cleanAudioPath.slice(1);
        cleanAudioPath = decodeURIComponent(cleanAudioPath.split('?')[0].split('#')[0]);

        const videoDir = getVideoWorkingDir(cleanAudioPath);
        const ext = path.extname(cleanAudioPath) || ".mp3";
        const baseName = path.basename(cleanAudioPath, ext).replace(/[^\w\d\-_.]/g, '_');
        const ffmpegPath = binaries.ffmpeg;
        const results = [];

        // Dọn dẹp sạch sẽ các file segment cũ và file phụ đề cũ của video này trước khi tạo mới
        try {
            if (fs.existsSync(videoDir)) {
                const existingFiles = fs.readdirSync(videoDir);
                for (const f of existingFiles) {
                    if (f.startsWith(baseName) && (f.includes('_seg_') || f.endsWith('.srt') || f.endsWith('.vtt'))) {
                        try { fs.unlinkSync(path.join(videoDir, f)); } catch (e) {}
                    }
                }
            }
        } catch (cleanErr) {
            console.warn('[split-audio-segments] Lỗi dọn dẹp file segment/sub cũ:', cleanErr);
        }

        // Tự động tạo file phụ đề .SRT và .VTT ngay trong thư mục video
        generateSubtitlesFiles(videoDir, baseName, segments);

        sendToRenderer("tools-log", `[FFmpeg] Bắt đầu cắt ${segments.length} đoạn audio vào ${videoDir} từ: ${path.basename(cleanAudioPath)}`);

        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const startTime = Math.max(0, Number(seg.startTime) || 0);
            const duration = Math.max(0.3, Number(seg.duration) || (seg.endTime ? Number(seg.endTime) - startTime : 3));
            const outputFileName = `${baseName}_seg_${i}_${Date.now()}${ext}`;
            const outputPath = path.join(videoDir, outputFileName);

            const args = [
                "-y",
                "-i", cleanAudioPath,
                "-ss", startTime.toFixed(3),
                "-t", duration.toFixed(3),
                "-acodec", "libmp3lame",
                "-q:a", "2",
                outputPath
            ];

            await new Promise((resolve) => {
                const child = spawn(ffmpegPath, args);
                let stderr = "";
                child.stderr.on("data", (d) => { stderr += d.toString(); });
                child.on("close", (code) => {
                    if (code === 0 && fs.existsSync(outputPath)) {
                        results.push({
                            audioPath: outputPath,
                            text: seg.text || "",
                            originalText: seg.originalText || seg.text || "",
                            vietnameseText: seg.vietnameseText || "",
                            startTime: startTime,
                            duration: duration
                        });
                    } else {
                        console.error(`[FFmpeg] Cắt segment ${i} thất bại:`, stderr);
                    }
                    resolve();
                });
                child.on("error", (err) => {
                    console.error(`[FFmpeg] Lỗi process segment ${i}:`, err);
                    resolve();
                });
            });
        }

        sendToRenderer("tools-log", `[FFmpeg] Đã cắt thành công ${results.length}/${segments.length} đoạn audio.`);
        return results;
    });

    // ===== GOOGLE SEARCH CONSOLE IPC =====
    ipcMain.handle("gsc:query", async (_event, args) => {
        const {
            startDate,
            endDate,
            siteUrl,
            mode,
            dimensions,
            rowLimit,
            searchType,
        } = args || {};

        try {
            if (!startDate || !endDate) {
                throw new Error("Thiếu startDate hoặc endDate");
            }

            const site = siteUrl || "https://huyenthuyen.vn/";

            await gscEnsureAuthenticated();

            const webmasters = google.webmasters({
                version: "v3",
                auth: gscOauth2Client,
            });

            const requestBody = {
                startDate,
                endDate,
                searchType: searchType || "WEB",
            };

            if (mode !== "totals") {
                requestBody.dimensions =
                    dimensions && dimensions.length
                        ? dimensions
                        : ["query", "date"];
                requestBody.rowLimit = rowLimit || 25000;
            }

            // GSC coi http:// và https:// là hai property khác nhau (trừ Domain property
            // sc-domain:). Nếu domain lưu thiếu scheme hoặc sai scheme so với property đã
            // verify trong Search Console, tự động thử các dạng còn lại trước khi báo lỗi.
            let candidateSites;
            if (/^https:\/\//i.test(site)) {
                candidateSites = [site, site.replace(/^https:\/\//i, "http://")];
            } else if (/^http:\/\//i.test(site)) {
                candidateSites = [site, site.replace(/^http:\/\//i, "https://")];
            } else {
                // Domain trần không có scheme (VD: "nguoitroly.com") -> ưu tiên https trước
                const bare = site.replace(/\/+$/, "");
                candidateSites = [`https://${bare}/`, `http://${bare}/`, bare];
            }

            let res = null;
            let lastErr = null;
            let usedSite = site;

            for (const candidate of candidateSites) {
                try {
                    res = await webmasters.searchanalytics.query({
                        siteUrl: candidate,
                        requestBody,
                    });
                    usedSite = candidate;
                    break;
                } catch (err) {
                    lastErr = err;
                    const isPermissionErr = /sufficient permission/i.test(
                        (err && err.message) || "",
                    );
                    if (!isPermissionErr) throw err;
                    // Thử scheme kế tiếp nếu là lỗi thiếu quyền do sai scheme
                }
            }

            if (!res) throw lastErr;

            const rows = res.data.rows || [];

            sendToRenderer(
                "tools-log",
                `[GSC] Query OK (site=${usedSite}, mode=${mode || "detail"}), rows=${rows.length}`,
            );

            return {
                success: true,
                rows,
            };
        } catch (e) {
            sendToRenderer("tools-log", `[GSC] Lỗi: ${e.message}`);
            return {
                success: false,
                error: e.message || "Unknown GSC error",
            };
        }
    });

    ipcMain.on("tools-command", (event, data) => {
        try {
            if (!data || !data.command) {
                event.reply("tools-response", {
                    error: "Không có lệnh nào được gửi",
                });
                return;
            }

            if (!data.url) data.url = "https://google.com.vn";

            sendToRenderer(
                "tools-log",
                `Received tools command: ${data.command} (URL: ${data.url})`,
            );

            switch (data.command) {
                case "chupchupchup": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    createTargetWindow(data.url, captureOnlyTargetWindow, uniqueID);
                    break;
                }
                case "dreamina.capcut": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    const defaultOutDir = path.join(
                        documentsDir,
                        "ai.type",
                        "data",
                        "uploads",
                        "thumbnails",
                        data.username,
                    );

                    if (targetWindow && !targetWindow.isDestroyed() && !targetWindow.isWebview) {
                        // Nếu Webview đã mở, chạy script trực tiếp lên đó luôn
                        createImageByDreamina(data.url, uniqueID, {
                            outDir: data.outDir || defaultOutDir,
                            maxImages: data.maxImages || 100,
                            filenamePrefix: data.filenamePrefix || "dream_",
                            prompt: data.prompt,
                        });
                    } else {
                        // Nếu chưa mở (chạy n�?n), g�?i popup như cũ
                        createTargetWindow(
                            data.url,
                            () => {
                                createImageByDreamina(data.url, uniqueID, {
                                    outDir: data.outDir || defaultOutDir,
                                    maxImages: data.maxImages || 100,
                                    filenamePrefix: data.filenamePrefix || "dream_",
                                    prompt: data.prompt,
                                });
                            },
                            uniqueID,
                            data.width || 1000,
                            data.height || 1100,
                        );
                    }
                    break;
                }
                case "facebook-login": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    if (data.cookiePath && fs.existsSync(data.cookiePath)) {
                        setFacebookCookiesFromFile(data.cookiePath).then(() => {
                            sendToRenderer(
                                "tools-log",
                                `[FB-Login] �?ã set cookies từ file: ${data.cookiePath}`,
                            );
                            createTargetWindow(data.url, connectApps, uniqueID);
                            event.reply("tools-response", {
                                success: true,
                                action: "facebook-login",
                                uniqueID,
                            });
                        });
                    } else {
                        createTargetWindow(data.url, connectApps, uniqueID);
                        event.reply("tools-response", {
                            success: true,
                            action: "facebook-login",
                            uniqueID,
                        });
                    }
                    break;
                }
                case "website-crawl": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    const apiKey = String((data && data.apiKey) || process.env.GEMINI_API_KEY || "").trim();
                    if (!apiKey) {
                        event.reply("tools-response", {
                            success: false,
                            action: "website-crawl",
                            error: "Thiếu Gemini API Key để phân tích website.",
                            uniqueID,
                        });
                        break;
                    }
                    const genAI = new GoogleGenerativeAI(apiKey);
                    const model = genAI.getGenerativeModel({
                        model: (data && data.model) || "gemini-3.5-flash",
                    });

                    createTargetWindow(
                        data.url,
                        (url, id) =>
                            websiteCrawl(url, id, data.selector || [], model),
                        uniqueID,
                    );
                    break;
                }
                case "get-facebook-cookies": {
                    if (!data.uniqueID) {
                        event.reply("tools-response", { error: "Thiếu uniqueID!" });
                        return;
                    }
                    getFacebookCookies(data.uniqueID, event);
                    break;
                }
                case "stop-facebook-crawl": {
                    activeFacebookCrawlId = null;
                    activeNetflixCrawlId = null;
                    sendToRenderer("tools-log", "[FB-Crawl] Đã dừng phiên quét.");
                    event.reply("tools-response", {
                        success: true,
                        action: "stop-facebook-crawl",
                    });
                    break;
                }
                case "stop-netflix-crawl": {
                    activeNetflixCrawlId = null;
                    sendToRenderer("tools-log", "[Netflix-Crawl] Đã dừng phiên quét Netflix.");
                    event.reply("tools-response", {
                        success: true,
                        action: "stop-netflix-crawl",
                    });
                    break;
                }
                case "close-all-windows": {
                    activeFacebookCrawlId = null;
                    activeNetflixCrawlId = null;
                    if (targetWindow && !targetWindow.isDestroyed() && !targetWindow.isWebview) {
                        try { targetWindow.close(); } catch (_) {}
                    }
                    event.reply("tools-response", {
                        success: true,
                        action: "close-all-windows",
                    });
                    break;
                }
                case "netflix-crawl": {
                    sendToRenderer(
                        "tools-log",
                        `[Netflix-Crawl] Khởi chạy quét Netflix qua Web Tools...`
                    );
                    netflixCrawl(data);
                    break;
                }
                case "facebook-crawl": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    const maxPosts = data.maxPosts || 3;
                    const facegroup = data.facegroup || "";

                    if (data.useWebview) {
                        sendToRenderer(
                            "tools-log",
                            `[FB-Crawl] 🚀 Khởi chạy quét Facebook qua Web Tools...`
                        );
                        facebookCrawl(data);
                    } else if (data.cookiePath && fs.existsSync(data.cookiePath)) {
                        setFacebookCookiesFromFile(data.cookiePath).then(() => {
                            sendToRenderer(
                                "tools-log",
                                `[FB-Crawl] �?ã set cookies từ file: ${data.cookiePath}`,
                            );
                            createTargetWindow(
                                data.url,
                                (url, id) =>
                                    facebookCrawl(data),
                                uniqueID,
                            );
                        });
                    } else {
                        createTargetWindow(
                            data.url,
                            (url, id) =>
                                facebookCrawl(data),
                            uniqueID,
                        );
                    }
                    break;
                }
                case "tiktok-crawl": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    const username = data.tiktoker;
                    const url = `https://www.tiktok.com/@${username}`;

                    createTargetWindow(
                        url,
                        async (targetUrl, id) => {
                            let browser;
                            try {
                                sendToRenderer(
                                    "tools-log",
                                    `[TikTok] 🚀 Chế độ quét hình ảnh kích hoạt cho @${username}`,
                                );
                                const res = await fetch(
                                    `http://localhost:${REMOTE_DEBUG_PORT}/json/version`,
                                );
                                const json = await res.json();
                                browser = await puppeteer.connect({
                                    browserWSEndpoint: json.webSocketDebuggerUrl,
                                    defaultViewport: null,
                                });

                                const pages = await browser.pages();
                                const page = pages.find((p) =>
                                    p.url().includes(id),
                                );
                                if (!page) return;

                                // LẮNG NGHE DỮ LIỆU TỪ PRELOAD
                                const linkHandler = (_evt, payload) => {
                                    if (payload && payload.url) {
                                        sendToRenderer("tools-response", {
                                            action: "tiktok-crawl-stream",
                                            success: true,
                                            videos: [
                                                {
                                                    url: payload.url,
                                                    thumbnail: payload.thumbnail,
                                                    title: payload.title,
                                                },
                                            ],
                                        });
                                    }
                                };
                                ipcMain.on("tiktok:link-found", linkHandler);

                                let noChangeCount = 0;
                                let lastHeight = 0;

                                while (noChangeCount < 15) {
                                    const currentHeight = await page
                                        .evaluate(
                                            () =>
                                                document.documentElement
                                                    .scrollHeight,
                                        )
                                        .catch(() => 0);

                                    await page.keyboard.press("End");
                                    await new Promise((r) => setTimeout(r, 3500)); // Đợi lâu chút để ảnh kịp load

                                    if (currentHeight > lastHeight) {
                                        lastHeight = currentHeight;
                                        noChangeCount = 0;
                                    } else {
                                        noChangeCount++;
                                    }

                                    if (page.isClosed()) break;
                                }

                                ipcMain.removeListener(
                                    "tiktok:link-found",
                                    linkHandler,
                                );
                                sendToRenderer(
                                    "tools-log",
                                    `[TikTok] ✅ Hoàn tất quét kênh.`,
                                );
                                sendToRenderer("tools-response", {
                                    action: "tiktok-crawl-finished",
                                });

                                if (browser) await browser.disconnect();
                                if (targetWindow && !targetWindow.isDestroyed() && !targetWindow.isWebview)
                                    targetWindow.close();
                            } catch (err) {
                                sendToRenderer(
                                    "tools-log",
                                    `[TikTok] ❌ Lỗi: ${err.message}`,
                                );
                            }
                        },
                        uniqueID,
                        1280,
                        800,
                    );
                    break;
                }
                case "open-chrome-app": {
                    // Lấy width, height từ data (nếu UI không gửi thì dùng mặc định của hàm)
                    const w = data.width || 1200;
                    const h = data.height || 800;

                    // Gọi hàm với tham số mới
                    openChromeApp(data.url, w, h);

                    event.reply("tools-response", {
                        success: true,
                        action: "open-chrome-app",
                        url: data.url,
                        size: `${w}x${h}`,
                    });
                    break;
                }
                case "zalo-crawl": {
                    const uniqueID = data.uniqueID || createUniqueID();
                    // createTargetWindow của bạn đã có cơ chế callback(url, id) khi 'did-finish-load'
                    // Chúng ta sẽ gọi zaloCrawlDirect ngay tại đó.
                    createTargetWindow(data.url, () => {
                        // targetWindow lúc này đã được khởi tạo trong scope của main.js
                        zaloCrawlDirect(targetWindow, uniqueID);
                    }, uniqueID);
                    break;
                }
                default:
                    event.reply("tools-response", {
                        error: "Command không hỗ trợ!",
                    });
            }
        } catch (error) {
            console.error("tools-command error:", error);
            event.reply("tools-response", { error: error.message });
            require('electron').dialog.showErrorBox("Error in tools-command", error.stack);
        }
    });

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });

    // (Đã chuyển web-contents-created lên đầu file)

    globalShortcut.register("CommandOrControl+C+G", () => {
        if (targetWindow) targetWindow.close();
    });

    globalShortcut.register("CommandOrControl+Shift+N", () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
        } else {
            createMainWindow();
        }
    });

    // ==========================================
    // Cấu hình kiểm tra, tải và tự động ghi đè cập nhật từ Google Drive
    // ==========================================
    const {
        GOOGLE_DRIVE_FOLDER_URL,
        createGoogleDriveUpdater,
    } = require("./gdrive-updater");

    const gdriveUpdater = createGoogleDriveUpdater({
        app,
        net,
        shell,
        getCurrentVersion: () => {
            try {
                const pkg = require(path.join(__dirname, '..', 'package.json'));
                if (pkg && pkg.version) return pkg.version;
            } catch (_) {}
            return app.getVersion();
        },
        emitStatus: (state) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                try {
                    mainWindow.webContents.send("app:update-status", state);
                } catch (_) {}
            }
        },
        log: (msg) => {
            sendToRenderer("tools-log", msg);
        },
        onBeforeQuit: () => {
            isApplyingAppUpdate = true;
            try {
                if (typeof app.releaseSingleInstanceLock === "function") {
                    app.releaseSingleInstanceLock();
                }
            } catch (_) {}
            try { stopAiAgent(); } catch (_) {}
            try { stopZaloPlugin(); } catch (_) {}
            try { stopColabAgent(); } catch (_) {}
            try { stopTiktokPlugin(); } catch (_) {}
            try { stopCrmServices(); } catch (_) {}
            try {
                if (serviceProcess) serviceProcess.kill("SIGTERM");
            } catch (_) {}
            try {
                for (const win of BrowserWindow.getAllWindows()) {
                    if (win && !win.isDestroyed()) {
                        try { win.removeAllListeners("close"); } catch (_) {}
                        try { win.destroy(); } catch (_) {}
                    }
                }
            } catch (_) {}
        },
    });

    // IPC Handlers cho tự động cập nhật từ Google Drive
    ipcMain.handle("app:check-for-updates", async (_e, args) => {
        const manual = args && args.manual !== undefined ? args.manual : true;
        return await gdriveUpdater.checkForUpdates(manual);
    });

    ipcMain.handle("app:start-update", async (_e, args) => {
        const autoInstall = args && args.autoInstall !== undefined ? Boolean(args.autoInstall) : true;
        const forceRefresh = Boolean(args && args.forceRefresh);
        return await gdriveUpdater.startUpdate({ autoInstall, forceRefresh });
    });

    ipcMain.handle("app:cancel-update", async () => {
        return gdriveUpdater.cancelUpdate();
    });

    ipcMain.handle("app:install-update", async () => {
        return gdriveUpdater.installDownloadedUpdate();
    });

    ipcMain.handle("app:get-update-state", async () => {
        return gdriveUpdater.getState();
    });

    ipcMain.handle("app:open-download-drive", async () => {
        await shell.openExternal(GOOGLE_DRIVE_FOLDER_URL);
        return { success: true };
    });

    // Tự động kiểm tra phiên bản mới sau khi khởi động app 4 giây và định kỳ mỗi 6 giờ
    setTimeout(() => {
        gdriveUpdater.checkForUpdates(false).catch(() => {});
    }, 4000);
    setInterval(() => {
        gdriveUpdater.checkForUpdates(false).catch(() => {});
    }, 6 * 60 * 60 * 1000);

    globalShortcut.register("CommandOrControl+Shift+L", () => {
        if (mainWindow) {
            mainWindow.webContents.send("tools-response", { action: "toggle-gemini-webview" });
        }
    });

    // Tắt phím tắt global CTRL+SHIFT+R để tránh xung đột
    // Tính năng refresh được xử lý qua Menu "Hiển thị" (View Menu)
});

// Hủy đăng ký khi ứng dụng đóng để tránh rò rỉ bộ nhớ
app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    if (serviceProcess) serviceProcess.kill("SIGTERM");
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});

function computeLivestreamWindowSize(aspectRatio, referenceWin) {
    const isPortrait = aspectRatio === '9:16';
    const ratioW = isPortrait ? 9 : 16;
    const ratioH = isPortrait ? 16 : 9;
    const ratio = ratioW / ratioH;

    let display;
    try {
        display =
            referenceWin && !referenceWin.isDestroyed()
                ? screen.getDisplayMatching(referenceWin.getBounds())
                : screen.getPrimaryDisplay();
    } catch (_) {
        display = screen.getPrimaryDisplay();
    }
    const workArea = display?.workArea || { x: 0, y: 0, width: 1440, height: 900 };
    const maxContentW = Math.max(270, Math.floor(workArea.width * 0.86));
    const maxContentH = Math.max(400, Math.floor((workArea.height - 48) * 0.88));
    const maxUnit = isPortrait ? 60 : 80;
    const unit = Math.max(
        20,
        Math.min(maxUnit, Math.floor(Math.min(maxContentW / ratioW, maxContentH / ratioH))),
    );
    const width = unit * ratioW;
    const height = unit * ratioH;
    const x = workArea.x + Math.max(0, Math.floor((workArea.width - width) / 2));
    const y = workArea.y + Math.max(0, Math.floor((workArea.height - height) / 2));

    return { width, height, ratio, x, y };
}

ipcMain.handle('open-livestream-window', async (event, payload = {}) => {
    try {
        const aspectRatio = payload?.aspectRatio === '9:16' ? '9:16' : '16:9';
        const windowTitle = String(payload?.title || 'Livestream AI').trim() || 'Livestream AI';
        const rawRouteHash = String(payload?.routeHash || '').replace(/^#/, '').trim();
        const uuid = String(payload?.uuid || '').trim();
        const normalizedHash = rawRouteHash
            ? rawRouteHash.startsWith('/')
                ? rawRouteHash
                : `/${rawRouteHash}`
            : `/livestream/${encodeURIComponent(uuid)}?mode=live&window=1&ratio=${encodeURIComponent(aspectRatio)}&autostart=1`;

        const senderWin = BrowserWindow.fromWebContents(event.sender) || mainWindow;
        const { width, height, ratio, x, y } = computeLivestreamWindowSize(aspectRatio, senderWin);

        if (livestreamWindow && !livestreamWindow.isDestroyed()) {
            try {
                livestreamWindow.close();
            } catch (_) {}
            livestreamWindow = null;
        }

        const win = new BrowserWindow({
            title: windowTitle,
            width,
            height,
            useContentSize: true,
            x,
            y,
            icon: path.join(__dirname, '../icons/icon.png'),
            backgroundColor: '#000000',
            fullscreenable: true,
            alwaysOnTop: false,
            resizable: true,
            autoHideMenuBar: true,
            show: false,
            frame: true,
            webPreferences: {
                sandbox: false,
                contextIsolation: true,
                enableRemoteModule: false,
                webSecurity: false,
                webviewTag: false,
                plugins: true,
                devTools: !app.isPackaged,
                nodeIntegration: false,
                nodeIntegrationInSubFrames: false,
                backgroundThrottling: false,
                preload: resolvePreload(),
                autoplayPolicy: 'no-user-gesture-required',
            },
        });

        livestreamWindow = win;

        try {
            win.setMenuBarVisibility(false);
            win.removeMenu();
        } catch (_) {}

        try {
            win.setContentSize(width, height);
            win.setAspectRatio(ratio);
        } catch (_) {}

        win.webContents.on('page-title-updated', (_ev, title) => {
            if (!win.isDestroyed() && title) {
                win.setTitle(title);
            }
        });

        win.once('ready-to-show', () => {
            if (!win.isDestroyed()) {
                try {
                    win.setContentSize(width, height);
                } catch (_) {}
                win.show();
                win.focus();
            }
        });

        win.on('closed', () => {
            if (livestreamWindow === win) {
                livestreamWindow = null;
                if (mainWindow && !mainWindow.isDestroyed()) {
                    try {
                        mainWindow.webContents.send('livestream:closed', { uuid });
                    } catch (_) {}
                }
            }
        });

        const senderUrl = String(event.sender.getURL() || '');
        const baseUrl = senderUrl.split('#')[0];

        if (baseUrl && (baseUrl.startsWith('http://') || baseUrl.startsWith('https://') || baseUrl.startsWith('app://'))) {
            await win.loadURL(`${baseUrl}#${normalizedHash}`);
        } else if (app.isPackaged && isVaultAvailable()) {
            await win.loadURL(`app://local/index.html#${normalizedHash}`);
        } else if (baseUrl && baseUrl.startsWith('file://')) {
            const localFilePath = require('url').fileURLToPath(baseUrl);
            await win.loadFile(localFilePath, { hash: normalizedHash });
        } else {
            await win.loadURL(`http://localhost:4200/#${normalizedHash}`);
        }

        return { success: true, width, height, aspectRatio };
    } catch (err) {
        console.error('[LivestreamWindow] Lỗi mở cửa sổ phát livestream:', err);
        return { success: false, error: err?.message || String(err) };
    }
});

ipcMain.handle('close-livestream-window', async () => {
    try {
        if (livestreamWindow && !livestreamWindow.isDestroyed()) {
            livestreamWindow.close();
        }
        livestreamWindow = null;
        return { success: true };
    } catch (err) {
        return { success: false, error: err?.message || String(err) };
    }
});

ipcMain.handle('livestream-window-status', async () => {
    return { open: !!(livestreamWindow && !livestreamWindow.isDestroyed()) };
});

ipcMain.on('livestream:command', (_event, payload = {}) => {
    if (!livestreamWindow || livestreamWindow.isDestroyed()) return;
    try {
        if (payload?.type === 'close') {
            livestreamWindow.close();
            return;
        }
        if (payload?.type === 'set-ratio' && (payload.aspectRatio === '9:16' || payload.aspectRatio === '16:9')) {
            const sized = computeLivestreamWindowSize(payload.aspectRatio, livestreamWindow);
            try {
                livestreamWindow.setAspectRatio(sized.ratio);
                livestreamWindow.setContentSize(sized.width, sized.height);
            } catch (_) {
                livestreamWindow.setSize(sized.width, sized.height, true);
            }
            livestreamWindow.center();
        }
        livestreamWindow.webContents.send('livestream:command', payload);
    } catch (err) {
        console.warn('[LivestreamWindow] Forward command error:', err?.message || err);
    }
});

ipcMain.on('livestream:state', (_event, payload = {}) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
        mainWindow.webContents.send('livestream:state', payload);
    } catch (_) {}
});

ipcMain.on('resize-window', (event, { width, height, aspectRatio }) => {
    // Ưu tiên chính cửa sổ đã gửi lệnh resize (hỗ trợ cả cửa sổ Livestream riêng)
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow() || mainWindow;

    if (win && !win.isDestroyed()) {
        if (win === livestreamWindow && (aspectRatio === '9:16' || aspectRatio === '16:9')) {
            const sized = computeLivestreamWindowSize(aspectRatio, win);
            try {
                win.setAspectRatio(sized.ratio);
                win.setContentSize(sized.width, sized.height);
            } catch (_) {
                win.setSize(sized.width, sized.height, true);
            }
            win.center();
            return;
        }
        // Đổi kích thước cửa sổ (true = có hiệu ứng animation resize mượt mà trên macOS/Windows)
        win.setSize(width, height, true);

        // Căn giữa cửa sổ lại ra giữa màn hình để không bị lẹm ra ngoài
        win.center();
    }
});

ipcMain.handle("ads:keywordIdeas", async (_event, args) => {
    try {
        const keywordText = args && args.keywordText;
        const languageConstant = args && args.languageConstant;
        const geoTargetConstants = args && args.geoTargetConstants;
        const customerId = ADS_CUSTOMER_ID || (args && args.customerId);

        const result = await googleAdsGenerateKeywordIdeas({
            keywordText,
            customerId,
            language: languageConstant,
            geoTargetConstants,
        });

        return {
            success: true,
            results: result.results || result.keywordIdeas || [],
        };
    } catch (err) {
        return {
            success: false,
            error: err.message || String(err),
        };
    }
});

// =====================================================================
// Google Analytics 4 (GA4) – Data API (IPC: ga:report)
// =====================================================================

// Nếu bạn muốn set mặc định property ID qua biến môi trư�?ng:
const GA_DEFAULT_PROPERTY_ID = process.env.GA_PROPERTY_ID || "293654701";

// ✅ �?ƯỜNG DẪN MẶC �?ỊNH: C:\Users\<User>\Documents\ai.type\ga4-service.json
const GA_KEY_FILE_DEFAULT = path.join(
    documentsDir,
    "ai.type",
    "ga4-service.json",
);

function resolveGaKeyFile() {
    // 1) Ưu tiên: GA_KEY_FILE trong biến môi trư�?ng
    if (process.env.GA_KEY_FILE && fileExists(process.env.GA_KEY_FILE)) {
        return process.env.GA_KEY_FILE;
    }

    // 2) Mặc định: Documents\ai.type\ga4-service.json (trư�?ng hợp của bạn)
    if (fileExists(GA_KEY_FILE_DEFAULT)) {
        return GA_KEY_FILE_DEFAULT;
    }

    // 3) Khi đóng gói: resources/ga4-service.json
    if (process.resourcesPath) {
        const candidateRes = path.join(
            process.resourcesPath,
            "ga4-service.json",
        );
        if (fileExists(candidateRes)) return candidateRes;
    }

    // 4) Khi chạy dev: đặt ga4-service.json cạnh main.js (../ga4-service.json)
    const candidateDev = path.join(__dirname, "..", "ga4-service.json");
    if (fileExists(candidateDev)) return candidateDev;

    return null;
}

let gaAuth = null;
let gaServiceAccountEmail = null;

function getGaServiceAccountEmail() {
    if (gaServiceAccountEmail) return gaServiceAccountEmail;
    const keyFile = resolveGaKeyFile();
    if (!keyFile) return null;
    try {
        const raw = fs.readFileSync(keyFile, "utf8");
        const json = JSON.parse(raw);
        gaServiceAccountEmail = json.client_email || null;
        return gaServiceAccountEmail;
    } catch (e) {
        return null;
    }
}

async function getGaAccessToken() {
    const keyFile = resolveGaKeyFile();
    if (!keyFile) {
        throw new Error(
            "Không tìm thấy file ga4-service.json. " +
            "Hãy lưu file service account JSON vào C:\\Users\\<User>\\Documents\\ai.type\\ga4-service.json, " +
            "hoặc set env GA_KEY_FILE, hoặc copy vào resources/ga4-service.json.",
        );
    }

    if (!gaAuth) {
        gaAuth = new GoogleAuth({
            keyFile,
            scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
        });
    }

    const client = await gaAuth.getClient();
    const tokenResponse = await client.getAccessToken();
    const token =
        typeof tokenResponse === "string"
            ? tokenResponse
            : tokenResponse && tokenResponse.token;

    if (!token) {
        throw new Error("Không lấy được access token cho Google Analytics 4");
    }

    return token;
}

ipcMain.handle("ga:report", async (_event, args) => {
    try {
        const {
            propertyId,
            startDate,
            endDate,
            metrics,
            dimensions,
            dimensionFilter,
            limit,
        } = args || {};

        if (!startDate || !endDate) {
            throw new Error("Thiếu startDate hoặc endDate cho GA4");
        }

        const propId = propertyId || GA_DEFAULT_PROPERTY_ID;
        if (!propId) {
            throw new Error(
                "Thiếu GA4 property ID. " +
                "Hãy nhập trong UI hoặc set biến môi trư�?ng GA_PROPERTY_ID.",
            );
        }

        const token = await getGaAccessToken();

        const body = {
            dateRanges: [
                {
                    startDate,
                    endDate,
                },
            ],
            metrics: (metrics && metrics.length
                ? metrics
                : [
                    "activeUsers",
                    "sessions",
                    "screenPageViews",
                    "engagementRate",
                ]
            ).map((name) => ({ name })),
            dimensions: (dimensions && dimensions.length ? dimensions : []).map(
                (name) => ({ name }),
            ),
            limit: limit || 100,
        };

        if (dimensionFilter) {
            body.dimensionFilter = dimensionFilter;
        }

        const postData = JSON.stringify(body);

        const result = await new Promise((resolve, reject) => {
            const req = https.request(
                {
                    method: "POST",
                    hostname: "analyticsdata.googleapis.com",
                    path: `/v1beta/properties/${propId}:runReport`,
                    headers: {
                        "Content-Type": "application/json",
                        "Content-Length": Buffer.byteLength(postData),
                        Authorization: `Bearer ${token}`,
                    },
                },
                (res) => {
                    let raw = "";
                    res.on("data", (chunk) => (raw += chunk.toString()));
                    res.on("end", () => {
                        try {
                            const json = raw ? JSON.parse(raw) : {};
                            if (res.statusCode >= 200 && res.statusCode < 300) {
                                resolve(json);
                            } else {
                                reject(
                                    new Error(
                                        json.error?.message ||
                                        `Google Analytics API Error ${res.statusCode}`,
                                    ),
                                );
                            }
                        } catch (e) {
                            reject(
                                new Error(
                                    `Không parse được JSON từ GA4 API (status ${res.statusCode})`,
                                ),
                            );
                        }
                    });
                },
            );

            req.on("error", (err) => reject(err));
            req.write(postData);
            req.end();
        });

        sendToRenderer(
            "tools-log",
            `[GA4] runReport OK (metrics=${(metrics || []).join(
                ",",
            )}, dimensions=${(dimensions || []).join(",")})`,
        );

        return {
            success: true,
            result,
        };
    } catch (err) {
        let errorMsg = (err && err.message) || String(err);

        if (errorMsg.includes("sufficient permissions")) {
            const saEmail = getGaServiceAccountEmail();
            if (saEmail) {
                errorMsg +=
                    `\n\nNguyên nhân: App dùng Service Account ${saEmail} để gọi GA4 Data API (không phải tài khoản Google của bạn). ` +
                    `Service Account này chưa được thêm vào property GA4 này nên bị chặn quyền.\n\n` +
                    `Cách khắc phục:\n` +
                    `1. Vào Google Analytics (analytics.google.com) → chọn đúng property.\n` +
                    `2. Vào Admin (biểu tượng bánh răng) → Property Access Management (Quản lý quyền truy cập property).\n` +
                    `3. Bấm + → Add users.\n` +
                    `4. Dán email: ${saEmail}\n` +
                    `5. Chọn quyền Viewer (Người xem) là đủ để đọc báo cáo.\n` +
                    `6. Lưu, rồi quay lại app bấm "Lấy dữ liệu & Phân tích đa chiều" lại.\n\n` +
                    `Nếu bạn quản lý nhiều domain/property khác nhau, mỗi property mới cũng cần add lại email Service Account này một lần.`;
            }
        }

        sendToRenderer("tools-log", `[GA4] Lỗi: ${errorMsg}`);
        return {
            success: false,
            error: errorMsg,
        };
    }
});

async function zaloCrawlDirect(tWindow, uniqueID) {
    if (!tWindow) return;

    sendToRenderer("tools-log", "[Zalo-Direct] 🚀 �?ang trích xuất dữ liệu từ 44 bảng...");

    try {
        // Thực thi script lấy toàn bộ dữ liệu từ IndexedDB
        const result = await tWindow.webContents.executeJavaScript(`
            (async () => {
                try {
                    const uid = localStorage.getItem('sh_zlast_uid');
                    if (!uid) return { error: "Không thấy UID" };
                    const dbName = "zdb_" + uid;

                    return new Promise((resolve) => {
                        const req = indexedDB.open(dbName);
                        req.onsuccess = async (e) => {
                            const db = e.target.result;
                            const storeNames = Array.from(db.objectStoreNames);
                            const allData = {};

                            for (const name of storeNames) {
                                try {
                                    allData[name] = await new Promise((resStore) => {
                                        const transaction = db.transaction(name, "readonly");
                                        const store = transaction.objectStore(name);
                                        const getReq = store.getAll();
                                        getReq.onsuccess = () => resStore(getReq.result);
                                        getReq.onerror = () => resStore([]);
                                    });
                                } catch (err) { allData[name] = []; }
                            }
                            db.close();
                            resolve({ success: true, uid, data: allData });
                        };
                        req.onerror = () => resolve({ error: "Open DB fail" });
                    });
                } catch (err) { return { error: err.message }; }
            })()
        `);

        if (result.error) {
            sendToRenderer("tools-log", "[Zalo-Direct] ⚠? " + result.error);
        } else {
            // --- PHẦN GHI FILE ---
            const timestamp = new Date().getTime();
            const fileName = `zalo_dump_${result.uid}_${timestamp}.json`;
            // Lưu vào Documents/ai.type/data/ (giống các project khác của bạn)
            const saveDir = path.join(os.homedir(), "Documents", "ai.type", "data", "zalo");

            if (!fs.existsSync(saveDir)) {
                fs.mkdirSync(saveDir, { recursive: true });
            }

            const filePath = path.join(saveDir, fileName);
            fs.writeFileSync(filePath, JSON.stringify(result.data, null, 2), "utf-8");

            sendToRenderer("tools-log", `[Zalo-Direct] ✅ �?ã lưu file: ${filePath}`);

            // Trả v�? response có chứa 'path' để Angular không bị undefined
            sendToRenderer("tools-response", {
                action: "zalo-crawl",
                success: true,
                path: filePath, // �?ư�?ng dẫn file thực tế
                uid: result.uid
            });
        }
    } catch (e) {
        sendToRenderer("tools-log", "[Zalo-Direct] �?� Lỗi: " + e.message);
    }
}

// =====================================================================
// [RENDER VIDEO] C�?C HÀM TIỆN �?CH DÀNH RIÊNG CHO RENDER FFmpeg
// =====================================================================

function cleanFilePath(fileUrl) {
    if (!fileUrl) return '';
    let p = fileUrl;

    if (p.startsWith('media://')) {
        p = p.substring(8);
        if (p.toLowerCase().startsWith('auto_find/')) {
            const rest = p.substring(10);
            const parts = rest.split('/');
            const uuid = parts[0];
            const basename = parts.slice(1).join('/');
            const docPath = app.getPath('documents');
            p = require('path').join(docPath, 'ai.type', 'data', 'tts', 'admin', uuid, basename);
        } else if (p.toLowerCase().startsWith('smart_find/')) {
            // Very simplified smart_find resolver for safety
            const queryString = p.substring(p.indexOf('?') + 1);
            const params = new URLSearchParams(queryString);
            let originalPath = params.get('path') || '';
            originalPath = originalPath.replace(/^file:\/\//i, '');
            if (originalPath.includes('?')) originalPath = originalPath.split('?')[0];
            if (originalPath.includes('#')) originalPath = originalPath.split('#')[0];
            p = originalPath;
        } else {
            if (p.startsWith('/')) p = p.substring(1);
            const driveMatch = p.match(/^([a-zA-Z])(:?)\//);
            if (driveMatch) {
                const driveLetter = driveMatch[1].toUpperCase();
                if (driveMatch[2] === ':') p = driveLetter + p.substring(1);
                else p = driveLetter + ':' + p.substring(1);
            } else {
                p = '/' + p;
            }
        }
    }

    if (p.startsWith('file://')) {
        try {
            const url = require('url');
            p = url.fileURLToPath(p);
        } catch (e) {
            p = p.substring(7); // Giữ lại dấu / đầu tiên
            if (process.platform === 'win32' && p.match(/^\/[a-zA-Z]:/)) {
                p = p.substring(1);
            }
        }
    }

    try {
        p = decodeURIComponent(p); // Giải mã %20 thành dấu cách
    } catch (e) { }

    if (process.platform === 'win32') {
        p = p.replace(/\//g, '\\');
    }

    return p;
}


async function checkAudioStream(filePath) {
    const ffmpegCmd = binaries.ffmpeg || "ffmpeg";
    try {
        await execPromise(`"${ffmpegCmd}" -i "${filePath}"`, { timeout: 10000 });
        return false;
    } catch (e) {
        return e.message.includes('Audio:');
    }
}

function getAudioTempoFilter(speed) {
    if (speed === 1) return 'atempo=1.0';
    if (speed > 2.0) {
        let filter = '';
        let s = speed;
        while (s > 2.0) { filter += 'atempo=2.0,'; s /= 2.0; }
        filter += `atempo=${s}`;
        return filter;
    } else if (speed < 0.5) {
        let filter = '';
        let s = speed;
        while (s < 0.5) { filter += 'atempo=0.5,'; s /= 0.5; }
        filter += `atempo=${s}`;
        return filter;
    }
    return `atempo=${speed}`;
}

async function getAudioDuration(filePath) {
    const ffmpegCmd = binaries.ffmpeg || "ffmpeg"; // Fallback v�? system nếu file đi kèm bị lỗi/mất
    try {
        await execPromise(`"${ffmpegCmd}" -i "${filePath}"`);
        return 2.0;
    } catch (e) {
        const match = e.message.match(/Duration: (\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (match) {
            const hours = parseInt(match[1], 10);
            const minutes = parseInt(match[2], 10);
            const seconds = parseFloat(match[3]);
            return hours * 3600 + minutes * 60 + seconds;
        }
        return 2.0;
    }
}

function formatVttTime(ms) {
    const h = Math.floor(ms / 3600000); ms %= 3600000;
    const m = Math.floor(ms / 60000); ms %= 60000;
    const s = Math.floor(ms / 1000);
    const milli = Math.floor(ms % 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
}

// =====================================================================
// IPC HANDLER: RENDER CUSTOM VIDEO CHUẨN STUDIO (CH�?NG LỆCH AUDIO)
// =====================================================================

/**
 * Chạy FFmpeg bằng spawn để xử lý tham số chính xác hơn exec
 */
function spawnFFmpeg(args, cwd) {
    return new Promise((resolve, reject) => {
        const ffmpegPath = binaries.ffmpeg;
        const child = spawn(ffmpegPath, args, { cwd });

        let stderr = "";
        child.stderr.on("data", (data) => {
            stderr += data.toString();
        });

        child.on("close", (code) => {
            if (code === 0) resolve();
            else reject(new Error(`FFmpeg exit code ${code}. Stderr: ${stderr.slice(-500)}`));
        });
    });
}

ipcMain.handle('render-custom-video', async (event, projectData) => {
    try {
        if (!binaries.ffmpeg) {
            return { success: false, error: "Thiếu FFmpeg binary." };
        }

        // sendToRenderer("tools-log", `[Render] �?ang sử dụng phương thức Spawn (Array Args)...`);
        sendNotification("Xuất video", `�?ang khởi tạo render: ${projectData.title}`);

        // 1. Cấu hình khung hình
        let w = 1080, h = 1920;
        if (projectData.exportRatio === '16:9') { w = 1920; h = 1080; }
        else if (projectData.exportRatio === '1:1') { w = 1080; h = 1080; }

        const includeSubtitle = projectData.withSubtitle === true;
        const workspaceDir = path.join(app.getPath('documents'), 'ai.type', 'data', 'exports', projectData.uuid || Date.now().toString());

        if (fs.existsSync(workspaceDir)) fs.rmSync(workspaceDir, { recursive: true, force: true });
        fs.mkdirSync(workspaceDir, { recursive: true });

        const sceneVideos = [];
        let finalAudioListContent = "ffconcat version 1.0\n";

        // --- BƯỚC 1: XỬ L�? TỪNG SCENE ---
        for (let i = 0; i < projectData.scenes.length; i++) {
            const scene = projectData.scenes[i];

            // Hỗ trợ cấu trúc mới: hình ảnh có thể nằm trong mảng videos
            let sceneImg = scene.imageUrl;
            if (!sceneImg && scene.videos && scene.videos.length > 0) {
                const validVideo = scene.videos.find(v => v.imageUrl);
                if (validVideo) sceneImg = validVideo.imageUrl;
            }

            const originalImgPath = cleanFilePath(sceneImg);

            if (!originalImgPath || !fs.existsSync(originalImgPath) || !scene.subtitles?.length) continue;

            // Copy input vào workspace để sạch đư�?ng dẫn
            const imgExt = path.extname(originalImgPath) || '.jpeg';
            const localInputName = `input_${i}${imgExt}`;
            fs.copyFileSync(originalImgPath, path.join(workspaceDir, localInputName));

            let sceneDurationMs = 0;
            let mergedVtt = "WEBVTT\n\n";

            for (let j = 0; j < scene.subtitles.length; j++) {
                const sub = scene.subtitles[j];
                const originalAudioPath = cleanFilePath(sub.audioUrl);
                if (!originalAudioPath || !fs.existsSync(originalAudioPath)) continue;

                const wavName = `audio_${i}_${j}.wav`;

                // Chuẩn hóa Audio bằng spawn
                await spawnFFmpeg(['-y', '-i', originalAudioPath, '-ar', '44100', '-ac', '2', wavName], workspaceDir);

                const durationSec = await getAudioDuration(path.join(workspaceDir, wavName));
                const durationMs = Math.round(durationSec * 1000);

                mergedVtt += `${formatVttTime(sceneDurationMs)} --> ${formatVttTime(sceneDurationMs + durationMs)}\n${sub.text.replace(/\n/g, ' ')}\n\n`;
                sceneDurationMs += durationMs;
                finalAudioListContent += `file '${wavName}'\n`;
            }

            const sceneDurationSec = (sceneDurationMs / 1000).toFixed(3);
            const sceneVideoName = `scene_${i}.mp4`;

            // Xử lý Video Filter
            let videoFilter = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`;
            if (includeSubtitle) {
                const vttName = `scene_${i}.vtt`;
                fs.writeFileSync(path.join(workspaceDir, vttName), mergedVtt, 'utf-8');
                // Lưu ý: Dùng dấu nháy đơn lồng nhau cho tham số filename bên trong filter
                videoFilter += `,subtitles=filename='${vttName}':force_style='FontName=Arial,FontSize=18'`;
            }

            const isVideo = localInputName.toLowerCase().endsWith('.mp4');
            const args = [
                '-y',
                ...(isVideo ? ['-stream_loop', '-1', '-i', localInputName] : ['-loop', '1', '-framerate', '30', '-i', localInputName]),
                '-t', sceneDurationSec,
                '-vf', videoFilter,
                '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p',
                sceneVideoName
            ];

            await spawnFFmpeg(args, workspaceDir);
            sceneVideos.push(sceneVideoName);
        }

        // --- BƯỚC 2: GỘP AUDIO TỔNG ---
        if (finalAudioListContent.trim() === "ffconcat version 1.0" || sceneVideos.length === 0) {
            throw new Error('Dữ liệu Render trống. Hãy đảm bảo bạn đã tải đầy đủ hình ảnh và file audio cho các phân cảnh (Không bị xóa mất file gốc dưới máy tính).');
        }

        fs.writeFileSync(path.join(workspaceDir, 'audios.txt'), finalAudioListContent);
        await spawnFFmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', 'audios.txt', '-ar', '44100', '-ac', '2', 'final_audio.wav'], workspaceDir);

        // --- BƯỚC 3: GỘP VIDEO TỔNG ---
        const videoListContent = "ffconcat version 1.0\n" + sceneVideos.map(v => `file '${v}'`).join('\n') + '\n';
        fs.writeFileSync(path.join(workspaceDir, 'videos.txt'), videoListContent);
        await spawnFFmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', 'videos.txt', '-c', 'copy', 'final_video_muted.mp4'], workspaceDir);

        // --- BƯỚC 4: MUXING & EXPORT ---
        const safeTitle = projectData.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
        const finalExportPath = path.join(app.getPath('documents'), 'ai.type', 'data', 'exports', `${safeTitle}_${Date.now()}.mp4`);

        await spawnFFmpeg(['-y', '-i', 'final_video_muted.mp4', '-i', 'final_audio.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', 'output.mp4'], workspaceDir);

        fs.copyFileSync(path.join(workspaceDir, 'output.mp4'), finalExportPath);

        sendNotification("Thành Công!", `Video của bạn đã sẵn sàng`);

        return { success: true, path: finalExportPath, url: `file://${finalExportPath}` };
    } catch (err) {
        console.error("Spawn Render Error:", err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('apply-rvc', async (event, payload) => {
    try {
        const { inputAudio, outputAudio, pitch, pthPath, indexPath } = payload;
        const fs = require('fs'); // �?ảm bảo có thư viện xử lý file

        // CH�?NG LỖI CÂM (0 BYTES): Bắt Python xuất ra file tạm trước
        const tempOutput = inputAudio + ".tmp.wav";

        sendToRenderer("tools-log", `[RVC] �?ang g�?i API biến đổi gi�?ng...`);

        const response = await fetch('http://127.0.0.1:7890/api/rvc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                input: inputAudio,
                model: pthPath,
                index: indexPath || "",
                output: tempOutput, // <--- ÉP PYTHON GHI VÀO FILE TẠM
                pitch: pitch || 0
            })
        });

        const data = await response.json();

        if (data.success && fs.existsSync(tempOutput)) {
            // KHI PYTHON LÀM XONG -> LẤY FILE TẠM GHI �?È THẲNG LÊN FILE OUTPUT
            if (fs.existsSync(outputAudio)) {
                try { fs.unlinkSync(outputAudio); } catch (e) { } // Xóa output cũ nếu có
            }
            fs.renameSync(tempOutput, outputAudio); // Di chuyển file tạm thành output chính

            // Nếu file đầu vào là .mp3, mà output là .wav, ta d�?n sạch luôn file .mp3 gốc cho rỗng thùng rác
            if (inputAudio !== outputAudio && fs.existsSync(inputAudio)) {
                try { fs.unlinkSync(inputAudio); } catch (e) { }
            }

            sendToRenderer("tools-log", `[RVC] ✅ �?ã biến đổi và ghi đè file thành công!`);
            return { success: true, path: outputAudio };
        } else {
            sendToRenderer("tools-log", `[RVC] �?� Lỗi từ API: ${data.error}`);
            return { success: false, error: data.error };
        }
    } catch (error) {
        sendToRenderer("tools-log", `[RVC] �?� Mất kết nối tới Python API: ${error.message}`);
        return { success: false, error: error.message };
    }
});

// Thêm vào trong app.whenReady() hoặc khu vực định nghĩa ipcMain
ipcMain.handle("tts-ausync-generate", async (event, payload) => {
    const { text, voice_id, speed, filename, username, key } = payload;

    try {
        // BƯỚC 1: POST yêu cầu tạo Audio với đầy đủ các trường bắt buộc
        const postRes = await fetch("https://api.ausynclab.io/api/v1/speech/text-to-speech", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-api-key": key
            },
            body: JSON.stringify({
                "audio_name": filename, // Sử dụng tên file làm tên audio
                "text": text,
                "voice_id": parseInt(voice_id),
                "speed": speed || 1.0,
                "model_name": "myna-2", // Model bắt buộc theo yêu cầu
                "language": "vi",       // Ngôn ngữ tiếng Việt
                "callback_url": ""      // �?ể trống vì chúng ta dùng cơ chế Polling (h�?i liên tục)
            })
        });

        const postData = await postRes.json();

        // Kiểm tra mã trạng thái từ API
        if (postData.status !== 200 || !postData.result || !postData.result.audio_id) {
            throw new Error(postData.message || "Không thể khởi tạo audio trên AusyncLab. Kiểm tra lại API Key hoặc Voice ID.");
        }

        const audioId = postData.result.audio_id;
        let audioUrl = "";
        let attempts = 0;

        // BƯỚC 2: Polling GET để ch�? file hoàn thành (GET https://api.ausynclab.io/api/v1/speech/{audio_id})
        sendToRenderer("tools-log", `[AusyncLab] �?ang xử lý Audio ID: ${audioId}...`);

        while (attempts < 200) { // Tăng lên 20 lần (khoảng 400 giây) cho an toàn
            const getRes = await fetch(`https://api.ausynclab.io/api/v1/speech/${audioId}`, {
                headers: { "x-api-key": key }
            });
            const getData = await getRes.json();

            if (getData.status === 200 && getData.result.state === "SUCCEED") {
                audioUrl = getData.result.audio_url; // Lấy URL file .wav thành phẩm
                break;
            } else if (getData.result.state === "FAILED") {
                throw new Error("AusyncLab báo lỗi khi đang xử lý chuyển đổi văn bản.");
            }

            // �?ợi 2 giây trước khi h�?i lại
            await new Promise(r => setTimeout(r, 2000));
            attempts++;
        }

        if (!audioUrl) throw new Error("Quá th�?i gian ch�? (Timeout) - API chưa trả v�? link download.");

        // BƯỚC 3: Tải file v�? thư mục cục bộ giống generateEdgeTTSLocal
        const documentsPath = app.getPath("documents");
        const saveDir = path.join(documentsPath, "ai.type", "data", "tts", username);
        if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });

        // Xác định đư�?ng dẫn file cuối cùng (thư�?ng Ausync trả v�? .wav)
        const filePath = path.join(saveDir, `${filename}.wav`);

        const fileRes = await fetch(audioUrl);
        if (!fileRes.ok) throw new Error("Không thể kết nối tới máy chủ lưu trữ audio để tải file.");

        const buffer = await fileRes.arrayBuffer();
        fs.writeFileSync(filePath, Buffer.from(buffer));

        return {
            success: true,
            filePath: filePath // Trả v�? đư�?ng dẫn để Angular load vào WaveSurfer
        };

    } catch (error) {
        console.error("AusyncLab TTS Error:", error);
        return { success: false, error: error.message };
    }
});

// Thêm một Set ở đầu file để lưu trữ các task đang chạy
const activeTtsTasks = new Set();

ipcMain.handle("get-colab-voices", async () => {
    try {
        const voicesDir = path.join(app.getPath("documents"), "ai.type", "voices");
        if (!fs.existsSync(voicesDir)) {
            fs.mkdirSync(voicesDir, { recursive: true });
            return [];
        }
        const files = fs.readdirSync(voicesDir);
        const wavFiles = files.filter(f => f.toLowerCase().endsWith(".wav") || f.toLowerCase().endsWith(".mp3"));
        
        return wavFiles.map(file => {
            const rawName = path.basename(file, path.extname(file));
            const txtFile = path.join(voicesDir, `${rawName}.txt`);
            let refText = "";
            if (fs.existsSync(txtFile)) {
                try {
                    refText = fs.readFileSync(txtFile, "utf8").trim();
                } catch (e) {}
            }
            const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
            return {
                id: `omnivoice-${rawName.toLowerCase()}`,
                name: displayName,
                voiceKey: rawName.toLowerCase(),
                audioFile: file,
                refText: refText
            };
        });
    } catch (err) {
        console.error("[TTS] Lỗi khi lấy danh sách voices từ Documents/ai.type/voices:", err);
        return [];
    }
});

ipcMain.handle("tts-type-generate", async (event, payload) => {
    const { text, voice_id, speed, ref_audio_name, ref_text, num_step, filename, username, ref_audio_base64, colab_url, sst_url } = payload;

    // Kiểm tra xem có kết nối Colab GPU đang hoạt động hay không
    // Ưu tiên URL tunnel đang sống (daemon 7868 / MCP client) thay vì sst_url trong cài đặt,
    // vì sst_url có thể còn lưu URL tunnel cũ của tài khoản Colab trước => HTTP 404.
    let colabBaseUrl = colab_url || null;
    try {
        if (!colabBaseUrl) {
            // Thử kiểm tra daemon local cổng 7868
            const localResp = await fetch("http://127.0.0.1:7868/status", { signal: AbortSignal.timeout(1500) });
            if (localResp.ok) {
                const statusJson = await localResp.json();
                if (statusJson && statusJson.is_connected && statusJson.colab_url) {
                    colabBaseUrl = statusJson.colab_url;
                }
            }
        }
    } catch (e) {}
    if (!colabBaseUrl && colabMcpClient && colabMcpClient.isConnected && colabMcpClient.baseUrl) {
        colabBaseUrl = colabMcpClient.baseUrl;
    }
    if (!colabBaseUrl && sst_url) {
        colabBaseUrl = sst_url;
    }

    // Định nghĩa Base URL của API (ưu tiên Colab OmniVoice, fallback sang tts.type.vn)
    const isColab = !!colabBaseUrl;
    const API_BASE_URL = isColab ? colabBaseUrl.replace(/\/+$/, "") : "https://tts.type.vn";

    try {
        const logPrefix = isColab ? "[OmniVoice Colab]" : "[Type TTS]";
        sendToRenderer("tools-log", `${logPrefix} Đang gửi yêu cầu tạo audio tới ${API_BASE_URL} cho: ${filename}...`);

        const requestBody = {
            "text": text,
            "ref_audio_name": ref_audio_name,
            "ref_text": ref_text || "",
            "speed": Number(speed) || 1.0,
            "num_step": Number(num_step) || 16
        };

        // Tự động tìm nạp voice sample từ Documents/ai.type/voices
        let finalRefBase64 = ref_audio_base64;
        let finalRefText = ref_text ? ref_text.trim() : "";

        if (ref_audio_name) {
            const rawVoiceKey = path.basename(ref_audio_name, path.extname(ref_audio_name)).toLowerCase();

            try {
                const voicesDir = path.join(app.getPath("documents"), "ai.type", "voices");
                const sampleCandidates = [
                    path.join(voicesDir, ref_audio_name),
                    path.join(voicesDir, `${ref_audio_name}.wav`),
                    path.join(voicesDir, `${rawVoiceKey}.wav`),
                    path.join(voicesDir, `${rawVoiceKey}.mp3`)
                ];
                for (const cand of sampleCandidates) {
                    if (fs.existsSync(cand)) {
                        if (!finalRefBase64) {
                            finalRefBase64 = fs.readFileSync(cand).toString("base64");
                        }
                        const txtCand = cand.replace(/\.[^/.]+$/, ".txt");
                        if (!finalRefText && fs.existsSync(txtCand)) {
                            finalRefText = fs.readFileSync(txtCand, "utf8").trim();
                        }
                        break;
                    }
                }
            } catch (err) {
                console.error("[TTS] Không thể đọc voice sample cục bộ:", err);
            }
        }

        if (finalRefBase64) {
            requestBody["ref_audio_base64"] = finalRefBase64;
        }
        if (finalRefText) {
            requestBody["ref_text"] = finalRefText;
        }

        const postRes = await fetch(`${API_BASE_URL}/generate_audio_async`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(requestBody)
        });

        if (!postRes.ok) throw new Error(`HTTP Error: ${postRes.status}`);
        const postData = await postRes.json();
        const taskId = postData.task_id;

        if (!taskId) throw new Error("API không trả về Task ID");

        // BỎ TASK ID VÀO SỔ THEO DÕI
        activeTtsTasks.add({ id: taskId, baseUrl: API_BASE_URL });

        // BƯỚC 2: Polling (Hỏi thăm) xem file đã xong chưa
        sendToRenderer("tools-log", `${logPrefix} Đang xử lý Audio trên GPU (Task ID: ${taskId})...`);

        let downloadPath = "";
        let attempts = 0;

        while (attempts < 900) { // Timeout 30 phút cho máy chủ xử lý
            const currentItem = Array.from(activeTtsTasks).find(t => (typeof t === 'string' ? t === taskId : t.id === taskId));
            if (!currentItem) {
                throw new Error("Task đã bị hủy bởi người dùng.");
            }

            const statusRes = await fetch(`${API_BASE_URL}/status/${taskId}`);
            const statusData = await statusRes.json();

            if (statusData.status === "done") {
                downloadPath = statusData.download_url;
                break;
            } else if (statusData.status === "error" || statusData.status === "cancelled") {
                throw new Error(statusData.message || "Quá trình tạo audio đã bị dừng hoặc lỗi.");
            }

            // Chờ 2 giây trước khi hỏi lại
            await new Promise(r => setTimeout(r, 2000));
            attempts++;
        }

        if (!downloadPath) throw new Error("Quá thời gian chờ (Timeout) - API chạy quá lâu.");

        // BƯỚC 3: Tải file audio về máy tính
        sendToRenderer("tools-log", `${logPrefix} Đã xử lý xong, đang tải file về...`);

        // KHI NÀO TẢI XONG FILE, XÓA TASK KHỎI SỔ
        for (const item of activeTtsTasks) {
            if ((typeof item === 'string' && item === taskId) || item.id === taskId) {
                activeTtsTasks.delete(item);
            }
        }

        const fullDownloadUrl = downloadPath.startsWith("http") ? downloadPath : `${API_BASE_URL}${downloadPath}`;
        const fileRes = await fetch(fullDownloadUrl);
        if (!fileRes.ok) throw new Error("Không thể tải file âm thanh từ server.");

        const arrayBuffer = await fileRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        // Thiết lập đường dẫn lưu cục bộ
        const documentsPath = app.getPath("documents");
        const saveDir = path.join(documentsPath, "ai.type", "data", "tts", username || "default");

        if (!fs.existsSync(saveDir)) {
            fs.mkdirSync(saveDir, { recursive: true });
        }

        const safeFilename = filename.endsWith(".wav") ? filename : `${filename}.wav`;
        const filePath = path.join(saveDir, safeFilename);

        // Ghi file
        fs.writeFileSync(filePath, buffer);

        sendToRenderer("tools-log", `${logPrefix} ✅ Đã lưu file thành công tại: ${filePath}`);

        return {
            success: true,
            filePath: filePath
        };

    } catch (error) {
        console.error("Type TTS Error:", error);
        sendToRenderer("tools-log", `[TTS Error] ❌ Lỗi: ${error.message}`);
        return { success: false, error: error.message };
    }
});

// 2. THÊM CỔNG MỚI ĐỂ NHẬN LỆNH HỦY TỪ ANGULAR
ipcMain.handle('cancel-tts', async (event) => {
    console.log('Nhận lệnh hủy từ UI. Đang hủy các task:', Array.from(activeTtsTasks));

    const cancelPromises = [];

    // Duyệt qua tất cả các task đang chạy ngầm và gọi API hủy
    for (const taskItem of activeTtsTasks) {
        const taskId = typeof taskItem === 'string' ? taskItem : taskItem.id;
        const targetBaseUrl = typeof taskItem === 'string' ? "https://tts.type.vn" : (taskItem.baseUrl || "https://tts.type.vn");
        cancelPromises.push(
            fetch(`${targetBaseUrl}/cancel_task/${taskId}`, { method: 'POST' })
                .catch(err => console.log(`Lỗi hủy task ${taskId}:`, err.message))
        );
    }

    // Đợi gửi lệnh hủy xong
    await Promise.all(cancelPromises);

    // Xóa sạch sổ
    activeTtsTasks.clear();
    return { success: true };
});

ipcMain.handle('upload-to-archive-org', async (event, payload) => {
    try {
        const { accessKey, secretKey, title, creator, collection, username, clips } = payload;

        if (!accessKey || !secretKey) {
            return { success: false, error: 'Thiếu Access Key hoặc Secret Key của Archive.org.' };
        }

        if (!clips || clips.length === 0) {
            return { success: false, error: 'Không có file audio nào để upload.' };
        }

        const toArchiveOrgHeader = (val) => {
            if (!val) return '';
            const str = String(val).trim().replace(/[\r\n]+/g, ' ');
            if (!str) return '';
            if (/[^\x00-\x7F]/.test(str)) {
                return `uri(${encodeURIComponent(str)})`;
            }
            return str;
        };

        const cleanTitle = (title || 'audio')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
            .substring(0, 40);

        const identifier = `aitype-${cleanTitle || 'voice'}-${Date.now()}`;
        const https = require('https');
        const fs = require('fs');
        const path = require('path');

        console.log(`[Archive.org] Bắt đầu upload tất cả ${clips.length} file audio cho item: ${identifier}`);

        let uploadedCount = 0;
        const uploadedFiles = [];
        for (let i = 0; i < clips.length; i++) {
            const clip = clips[i];
            let filePath = clip.localFilePath;

            if (!filePath && clip.audioFileName) {
                const documentsPath = app.getPath('documents');
                filePath = path.join(documentsPath, 'ai.type', 'data', 'tts', username || 'anonymous', clip.audioFileName);
            }

            if (!filePath || !fs.existsSync(filePath)) {
                console.warn(`[Archive.org] File không tồn tại trên đĩa: ${filePath}`);
                continue;
            }

            const rawFileName = clip.audioFileName || path.basename(filePath);
            const safeFileName = encodeURIComponent(rawFileName);
            const fileStats = fs.statSync(filePath);
            const uploadUrl = `https://s3.us.archive.org/${identifier}/${safeFileName}`;
            const directDownloadUrl = `https://archive.org/download/${identifier}/${safeFileName}`;

            console.log(`[Archive.org] Uploading file ${i + 1}/${clips.length}: ${rawFileName} (${fileStats.size} bytes)...`);

            await new Promise((resolve, reject) => {
                const req = https.request(uploadUrl, {
                    method: 'PUT',
                    headers: {
                        'Authorization': `LOW ${accessKey.trim()}:${secretKey.trim()}`,
                        'Content-Length': fileStats.size,
                        'x-archive-auto-make-bucket': '1',
                        'x-archive-meta-mediatype': 'audio',
                        'x-archive-meta-title': toArchiveOrgHeader(title || 'Giọng đọc AI'),
                        'x-archive-meta-creator': toArchiveOrgHeader(creator || 'AI.Type'),
                        'x-archive-meta-collection': toArchiveOrgHeader(collection || 'opensource_audio'),
                        'x-archive-meta-language': 'vie',
                        'x-archive-interactive-priority': '1'
                    }
                }, (res) => {
                    let resData = '';
                    res.on('data', chunk => resData += chunk);
                    res.on('end', () => {
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                            console.log(`[Archive.org] Upload thành công file ${i + 1}/${clips.length}: ${rawFileName}`);
                            uploadedCount++;
                            uploadedFiles.push({
                                fileName: rawFileName,
                                directUrl: directDownloadUrl
                            });
                            resolve(true);
                        } else {
                            let cleanMsg = resData.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                            if (cleanMsg.length > 200) cleanMsg = cleanMsg.substring(0, 200) + '...';
                            console.error(`[Archive.org] Upload thất bại status ${res.statusCode}: ${resData}`);
                            reject(new Error(`Server Archive.org trả về HTTP ${res.statusCode}: ${cleanMsg || 'Lỗi từ Server Archive.org'}`));
                        }
                    });
                });

                req.on('error', (err) => {
                    console.error(`[Archive.org] Network error:`, err);
                    reject(err);
                });

                const fileStream = fs.createReadStream(filePath);
                fileStream.pipe(req);
            });
        }

        if (uploadedCount > 0) {
            const itemUrl = `https://archive.org/details/${identifier}`;
            return {
                success: true,
                identifier: identifier,
                itemUrl: itemUrl,
                uploadedCount: uploadedCount,
                files: uploadedFiles,
                directAudioUrls: uploadedFiles.map(f => f.directUrl),
                message: `Đã upload thành công ${uploadedCount} file audio lên Archive.org!`
            };
        } else {
            return { success: false, error: 'Không thể upload file nào lên Archive.org.' };
        }
    } catch (err) {
        console.error('[Archive.org] Error handling upload:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('check-file-exists', async (event, filePath) => {
    try {
        if (!filePath) return false;
        let cleanPath = String(filePath).trim();
        cleanPath = cleanPath.replace(/^file:\/{2,3}/i, '');
        cleanPath = cleanPath.replace(/^media:\/{2,3}/i, '');
        if (cleanPath.startsWith('SMART_FIND/')) return true;
        // On Windows file:///D:/... -> D:/...
        if (process.platform === 'win32') {
            if (cleanPath.startsWith('/')) cleanPath = cleanPath.slice(1);
        } else {
            if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;
        }
        cleanPath = decodeURIComponent(cleanPath.split('?')[0].split('#')[0]);
        return fs.existsSync(cleanPath);
    } catch (e) {
        return false;
    }
});

/**
 * Xuất toàn bộ cookie đang đăng nhập trong phiên Electron (defaultSession + persist:gemini-webview)
 * kết hợp với customCookies / cookies.json ra định dạng Netscape Cookie File cho yt-dlp.
 * Hỗ trợ đầy đủ cả Facebook, YouTube, TikTok, Instagram, X...
 */
async function buildYtDlpCookieFile(targetUrl, customCookies, targetDir) {
    try {
        const cookieMap = new Map();
        const addNetscapeLine = (domain, pathVal, secure, expiration, name, value) => {
            if (!domain || !name || value === undefined || value === null) return;
            const cleanDomain = String(domain).trim();
            if (!cleanDomain) return;
            const includeSubdomains = cleanDomain.startsWith('.') ? 'TRUE' : 'FALSE';
            const cPath = pathVal || '/';
            const secStr = secure ? 'TRUE' : 'FALSE';
            const expInt = expiration && !isNaN(Number(expiration)) ? Math.max(0, Math.round(Number(expiration))) : 0;
            const cleanName = String(name).replace(/[\r\n\t]/g, '');
            const cleanVal = String(value).replace(/[\r\n\t]/g, '');
            if (!cleanName) return;
            cookieMap.set(`${cleanDomain}|${cPath}|${cleanName}`, `${cleanDomain}\t${includeSubdomains}\t${cPath}\t${secStr}\t${expInt}\t${cleanName}\t${cleanVal}`);
        };

        // 1. Lấy trực tiếp cookie đã đăng nhập trong Electron (defaultSession + persist:gemini-webview)
        const sessionsToRead = [session.defaultSession];
        try {
            const wvSess = session.fromPartition('persist:gemini-webview');
            if (wvSess) sessionsToRead.push(wvSess);
        } catch (e) {}

        for (const sess of sessionsToRead) {
            try {
                const liveCookies = await sess.cookies.get({});
                for (const c of liveCookies) {
                    const exp = c.expirationDate ? Math.round(c.expirationDate) : 0;
                    addNetscapeLine(c.domain || '', c.path || '/', Boolean(c.secure), exp, c.name, c.value);
                }
            } catch (e) {}
        }

        // 2. Bổ sung từ cookies.json (nếu chưa truyền customCookies)
        let rawCustom = typeof customCookies === 'string' ? customCookies.trim() : '';
        if (!rawCustom) {
            const cookiesJsonPath = path.join(__dirname, 'cookies.json');
            if (fs.existsSync(cookiesJsonPath)) {
                try {
                    rawCustom = fs.readFileSync(cookiesJsonPath, 'utf8').trim();
                } catch (e) {}
            }
        }

        // 3. Hợp nhất customCookies (hỗ trợ JSON mảng, Netscape, hoặc chuỗi raw key=value)
        if (rawCustom) {
            if (rawCustom.startsWith('[')) {
                try {
                    const cookiesData = JSON.parse(rawCustom);
                    for (const c of cookiesData) {
                        const exp = c.expirationDate ? Math.round(c.expirationDate) : (c.expires ? Math.round(c.expires) : 0);
                        addNetscapeLine(c.domain || '', c.path || '/', Boolean(c.secure), exp, c.name, c.value);
                    }
                } catch (e) {}
            } else if (rawCustom.includes('# Netscape') || rawCustom.includes('# HTTP Cookie File')) {
                const lines = rawCustom.split(/\r?\n/);
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || trimmed.startsWith('#')) continue;
                    const parts = trimmed.split('\t');
                    if (parts.length >= 7) {
                        cookieMap.set(`${parts[0]}|${parts[2]}|${parts[5]}`, trimmed);
                    }
                }
            } else {
                let cookieDomain = '.youtube.com';
                try {
                    const parsedUrl = new URL(targetUrl);
                    const host = parsedUrl.hostname.replace(/^www\./, '').replace(/^m\./, '');
                    if (host.includes('fb.watch') || host.includes('fb.com') || host.includes('facebook.com')) {
                        cookieDomain = '.facebook.com';
                    } else if (host.includes('youtu.be') || host.includes('youtube.com')) {
                        cookieDomain = '.youtube.com';
                    } else {
                        cookieDomain = '.' + host;
                    }
                } catch (e) {
                    if (String(targetUrl).includes('facebook.com') || String(targetUrl).includes('fb.watch')) {
                        cookieDomain = '.facebook.com';
                    } else if (String(targetUrl).includes('tiktok.com')) {
                        cookieDomain = '.tiktok.com';
                    }
                }
                const pairs = rawCustom.split(';');
                for (const pair of pairs) {
                    const trimmed = pair.trim();
                    if (!trimmed) continue;
                    const idx = trimmed.indexOf('=');
                    if (idx > 0) {
                        const key = trimmed.substring(0, idx).trim();
                        const val = trimmed.substring(idx + 1).trim();
                        addNetscapeLine(cookieDomain, '/', true, 0, key, val);
                    }
                }
            }
        }

        if (cookieMap.size === 0) return null;

        let netscapeStr = "# Netscape HTTP Cookie File\n# http://curl.haxx.se/rfc/cookie_spec.html\n# Generated by AI.Type\n\n";
        for (const line of cookieMap.values()) {
            netscapeStr += line + "\n";
        }

        const dir = targetDir && fs.existsSync(targetDir) ? targetDir : app.getPath('temp');
        const tempCookiePath = path.join(dir, `cookies_ytdlp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.txt`);
        fs.writeFileSync(tempCookiePath, netscapeStr, 'utf8');
        return tempCookiePath;
    } catch (err) {
        console.error('[buildYtDlpCookieFile] Lỗi tạo file cookie cho yt-dlp:', err);
        return null;
    }
}

ipcMain.handle('download-single-video-temp', async (event, payload) => {
    try {
        const url = typeof payload === 'string' ? payload : payload.url;
        let customCookies = typeof payload === 'object' ? payload.customCookies : '';
        const ytdlpPath = binaries.ytdlp || "yt-dlp";
        const downloadsPath = app.getPath('downloads');
        const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
        if (!fs.existsSync(aiTypingDir)) {
            fs.mkdirSync(aiTypingDir, { recursive: true });
        }

        const videoFolder = path.join(aiTypingDir, `video_${Date.now()}`);
        fs.mkdirSync(videoFolder, { recursive: true });

        const outputTemplate = path.join(videoFolder, `video.%(ext)s`);
        const baseArgs = [
            '-o', outputTemplate,
            '--newline',
            '--no-warnings',
            '--rm-cache-dir',
            '--force-overwrites',
            '--js-runtimes', 'node',
            '-S', 'res,fps',
            '-f', 'bestvideo*+bestaudio/best',
            '--merge-output-format', 'mp4'
        ];
        if (binaries.ffmpeg) {
            baseArgs.push('--ffmpeg-location', binaries.ffmpeg);
        }

        const tempCookiePath = await buildYtDlpCookieFile(url, customCookies, videoFolder);

        const runYtDlp = (useCookieFile) => new Promise((resolve, reject) => {
            const args = [...baseArgs];
            if (useCookieFile && tempCookiePath && fs.existsSync(tempCookiePath)) {
                args.push('--cookies', tempCookiePath);
            }
            args.push(url);

            const child = spawn(ytdlpPath, args);
            let stderrOutput = "";
            child.stdout.on('data', (data) => {
                const text = data.toString();
                const match = text.match(/\[download\]\s+([\d\.]+)%/);
                if (match && match[1]) {
                    const percent = Math.round(parseFloat(match[1]));
                    sendToRenderer('download-single-video-progress', { percent });
                }
            });
            child.stderr.on('data', (data) => {
                stderrOutput += data.toString();
            });
            child.on('close', (code) => {
                if (code === 0) {
                    sendToRenderer('download-single-video-progress', { percent: 100 });
                    resolve();
                } else {
                    reject(new Error(`yt-dlp exited with code ${code}. Error: ${stderrOutput}`));
                }
            });
        });

        try {
            await runYtDlp(true);
        } catch (firstErr) {
            // Nếu có cookie mà gặp lỗi (ví dụ cookie hết hạn với video công khai), thử lại không dùng cookie
            if (tempCookiePath) {
                try {
                    await runYtDlp(false);
                } catch (_) {
                    throw firstErr;
                }
            } else {
                throw firstErr;
            }
        } finally {
            if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                try { fs.unlinkSync(tempCookiePath); } catch (_) {}
            }
        }

        const files = fs.readdirSync(videoFolder);
        const foundVideoFile = files.find(f => f.startsWith('video.') && !f.endsWith('.json') && !f.endsWith('.vtt') && !f.endsWith('.srt') && !f.endsWith('.txt'));
        if (foundVideoFile) {
            return { success: true, path: path.join(videoFolder, foundVideoFile) };
        } else {
            return { success: false, error: 'Download complete but file not found.' };
        }
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('extract-online-video-stream', async (event, payload) => {
    try {
        const url = typeof payload === 'string' ? payload : (payload?.url || '');
        if (!url || !url.trim()) {
            return { success: false, error: 'Đường dẫn URL không hợp lệ.' };
        }
        const ytdlpPath = binaries.ytdlp || "yt-dlp";
        const tempCookiePath = await buildYtDlpCookieFile(url.trim(), payload?.customCookies || '', app.getPath('temp'));
        const args = [
            '--no-warnings',
            '--rm-cache-dir',
            '--no-playlist',
            '-f', 'best[ext=mp4]/best',
            '--print', '%(url)s',
            '--print', '%(title)s',
            '--print', '%(duration)s'
        ];
        if (tempCookiePath && fs.existsSync(tempCookiePath)) {
            args.push('--cookies', tempCookiePath);
        }
        args.push(url.trim());

        return new Promise((resolve) => {
            execFile(ytdlpPath, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
                if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                    try { fs.unlinkSync(tempCookiePath); } catch (_) {}
                }
                if (err) {
                    console.error('[yt-dlp extract stream error]', err, stderr);
                    return resolve({ success: false, error: stderr || err.message });
                }
                const lines = (stdout || '').trim().split(/\r?\n/).filter(Boolean);
                if (lines.length === 0) {
                    return resolve({ success: false, error: 'Không lấy được luồng phát trực tiếp từ URL này.' });
                }
                const streamUrl = lines[0].trim();
                const title = lines.length > 1 ? lines[1].trim() : 'Online Video';
                const rawDuration = lines.length > 2 ? parseFloat(lines[2].trim()) : 0;
                const duration = !isNaN(rawDuration) && rawDuration > 0 ? parseFloat(rawDuration.toFixed(1)) : 10;

                resolve({
                    success: true,
                    streamUrl,
                    title,
                    duration,
                    originalUrl: url.trim()
                });
            });
        });
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('download-video', async (event, payload) => {
    try {
        const { urls } = payload || {};
        if (!urls || urls.length === 0) {
            return { success: false, error: 'Không có URL hợp lệ' };
        }

        const quality = payload?.quality === 'audio' ? 'audio' : 'hd';
        const mode = payload?.mode === 'parallel' ? 'parallel' : 'sequential';
        const isAudioOnly = quality === 'audio';
        const mediaLabel = isAudioOnly ? 'audio MP3' : 'video';

        const ytdlpPath = binaries.ytdlp || "yt-dlp";

        const downloadsPath = app.getPath('downloads');
        const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
        if (!fs.existsSync(aiTypingDir)) {
            fs.mkdirSync(aiTypingDir, { recursive: true });
        }

        // Output template cho yt-dlp: Downloads/AI.TYPING/{channel_name}/{title}.{ext}
        const outputTemplate = path.join(aiTypingDir, '%(uploader)s', '%(title)s.%(ext)s');

        sendToRenderer(
            "tools-log",
            `[Download] Đang tiến hành tải ${mediaLabel} (${isAudioOnly ? 'MP3 320kbps/VBR0' : 'chất lượng cao nhất MP4'}, chế độ ${mode === 'parallel' ? 'song song' : 'tuần tự'})...`
        );

        const downloadOne = async (i) => {
            const url = urls[i];
            const args = [
                '-o', outputTemplate,
                '--newline',
                '--no-warnings',
                '--rm-cache-dir',
                '--force-overwrites',
                '--js-runtimes', 'node',
            ];
            if (isAudioOnly) {
                args.push(
                    '-f', 'bestaudio/best',
                    '-x',
                    '--audio-format', 'mp3',
                    '--audio-quality', '0',
                );
            } else {
                args.push(
                    '-S', 'res,fps',
                    '-f', 'bestvideo*+bestaudio/best',
                    '--merge-output-format', 'mp4',
                );
            }
            if (binaries.ffmpeg) {
                args.push('--ffmpeg-location', binaries.ffmpeg);
            }

            // Xuất cookie trực tiếp từ phiên Electron + customCookies cho yt-dlp (bao gồm cả Facebook)
            const tempCookiePath = await buildYtDlpCookieFile(url, payload.customCookies, app.getPath('temp'));
            if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                args.push('--cookies', tempCookiePath);
            }

            args.push(url);

            let lastPercent = 0;
            sendToRenderer('download-video-progress', {
                index: i,
                total: urls.length,
                url: url,
                source: payload.source || '',
                percent: 0,
                speed: '',
                eta: '',
                status: `Đang tải ${mediaLabel} ${i + 1}/${urls.length}...`
            });

            try {
                await new Promise((resolve, reject) => {
                    const child = spawn(ytdlpPath, args);

                    child.on('error', (spawnErr) => {
                        reject(new Error(`Không thể khởi chạy yt-dlp: ${spawnErr.message}`));
                    });

                    child.stdout.on('data', (data) => {
                        const line = data.toString().trim();
                        if (line) {
                            sendToRenderer("tools-log", `[Download] ${line}`);
                            // Bắt % tiến trình từ yt-dlp
                            const match = line.match(/\[download\]\s+([\d\.]+)%\s+of\s+([^\s]+)\s+at\s+([^\s]+)\s+ETA\s+([^\s]+)/) ||
                                          line.match(/\[download\]\s+([\d\.]+)%/);
                            if (match && match[1]) {
                                const percent = Math.round(parseFloat(match[1]));
                                const speed = match[3] || '';
                                const eta = match[4] || '';
                                if (percent !== lastPercent) {
                                    lastPercent = percent;
                                    sendToRenderer('download-video-progress', {
                                        index: i,
                                        total: urls.length,
                                        url: url,
                                        source: payload.source || '',
                                        percent,
                                        speed,
                                        eta,
                                        status: `Đang tải ${mediaLabel} ${i + 1}/${urls.length}: ${percent}%`
                                    });
                                }
                            } else if (isAudioOnly && /\[ExtractAudio\]/i.test(line)) {
                                sendToRenderer('download-video-progress', {
                                    index: i,
                                    total: urls.length,
                                    url: url,
                                    source: payload.source || '',
                                    percent: 99,
                                    speed: '',
                                    eta: '',
                                    status: `Đang chuyển sang MP3 ${i + 1}/${urls.length}...`
                                });
                            }
                        }
                    });

                    child.stderr.on('data', (data) => {
                        const line = data.toString().trim();
                        if (line) sendToRenderer("tools-log", `[Download] ${line}`);
                    });

                    child.on('close', (code) => {
                        if (code === 0) {
                            sendToRenderer('download-video-progress', {
                                index: i,
                                total: urls.length,
                                url: url,
                                source: payload.source || '',
                                percent: 100,
                                speed: '',
                                eta: '',
                                status: `Tải xong ${mediaLabel} ${i + 1}/${urls.length}`
                            });
                            resolve();
                        } else {
                            reject(new Error(`Thất bại với mã thoát: ${code}`));
                        }
                    });
                });
            } finally {
                if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                    try { fs.unlinkSync(tempCookiePath); } catch (_) {}
                }
            }
        };

        if (mode === 'parallel' && urls.length > 1) {
            const concurrency = Math.min(3, urls.length);
            let nextIdx = 0;
            const errors = [];
            const workers = Array.from({ length: concurrency }, async () => {
                while (nextIdx < urls.length) {
                    const currentIdx = nextIdx++;
                    try {
                        await downloadOne(currentIdx);
                    } catch (err) {
                        errors.push(`#${currentIdx + 1}: ${err.message}`);
                    }
                }
            });
            await Promise.all(workers);
            if (errors.length > 0) {
                throw new Error(errors.join('; '));
            }
        } else {
            for (let i = 0; i < urls.length; i++) {
                await downloadOne(i);
            }
        }

        sendToRenderer('download-video-progress', {
            index: urls.length,
            total: urls.length,
            source: payload.source || '',
            percent: 100,
            speed: '',
            eta: '',
            status: `Hoàn tất tải toàn bộ ${mediaLabel}!`
        });
        sendNotification(
            isAudioOnly ? "Tải Audio MP3" : "Tải Video",
            `Tải ${mediaLabel} hoàn tất vào thư mục AI.TYPING!`
        );
        return { success: true };

    } catch (err) {
        console.error("Download Video Error:", err);
        return { success: false, error: err.message };
    }
});

// =====================================================================
// XUẤT B�?O C�?O PDF BẰNG IPC (Chữa cháy lỗi No Print Preview của Electron)
// =====================================================================
ipcMain.handle('export-gsc-pdf', async (event, payload) => {
    try {
        const { siteUrl, startDate, endDate } = payload || {};
        let safeDomain = "SEO_Report";
        if (siteUrl) safeDomain = siteUrl.replace(/https?:\/\//, '').replace(/[\/\\]/g, '_');

        const defaultName = `[AI.TYPE] ${safeDomain} (${startDate} to ${endDate}).pdf`;
        const defaultPath = path.join(app.getPath('downloads'), defaultName);

        // Hiển thị hộp thoại lưu file hệ thống
        const { filePath } = await dialog.showSaveDialog({
            title: 'Lưu báo cáo SEO thành PDF',
            defaultPath: defaultPath,
            filters: [
                { name: 'PDF Document', extensions: ['pdf'] }
            ]
        });

        // Nếu ngư�?i dùng ch�?n chỗ lưu
        if (filePath) {
            sendToRenderer("tools-log", `[PDF] �?ang kết xuất trang web SEO Report thành PDF... vui lòng ch�?.`);

            // Xử lý dứt điểm Bug kinh điển: PrintToPDF luôn rò rỉ màu n�?n #212121 của BrowserWindow ra thành màu PDF Page
            const win = BrowserWindow.fromWebContents(event.sender);
            const originalColor = win.getBackgroundColor();
            win.setBackgroundColor('#ffffff');

            // Lấy nội dung frontend (đang hiển thị màn hình Report) và build thành PDF Vector (cực nét, dạng text)
            const marginInches = 0.4;
            const pdfData = await event.sender.printToPDF({
                printBackground: true,
                landscape: true,
                pageSize: 'A4',
                margins: { marginType: 'custom', top: marginInches, bottom: marginInches, left: marginInches, right: marginInches },
                displayHeaderFooter: true,
                headerTemplate: `<div style="font-size: 9px; font-family: Helvetica, Arial, sans-serif; color: #888; width: 100%; text-align: left; padding-left: ${marginInches * 96}px;">Báo cáo đề xuất chỉnh sửa SEO cho ${safeDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')} (${startDate} to ${endDate})</div>`,
                footerTemplate: `<div style="font-size: 9px; font-family: Helvetica, Arial, sans-serif; color: #888; width: 100%; text-align: right; padding-right: ${marginInches * 96}px;">Trang <span class="pageNumber"></span> / <span class="totalPages"></span></div>`
            });

            // Phục hồi lại màu nền tối của cửa sổ App
            win.setBackgroundColor(originalColor || '#212121');

            // Ghi file
            fs.writeFileSync(filePath, pdfData);
            sendToRenderer("tools-log", `✅ Đã lưu PDF Báo Cáo thành công tại: ${filePath}`);
            sendNotification("Báo cáo SEO", "Xuất file PDF thành công!");

            return { success: true, filePath };
        } else {
            return { success: false, error: "Đã hủy lưu file" }; // Người dùng ấn Cancel
        }
    } catch (err) {
        console.error("Lỗi xuất PDF:", err);
        sendToRenderer("tools-log", `❌ Lỗi khi xuất PDF: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// =====================================================================
// XUẤT BÁO CÁO ẢNH (PNG) BẰNG IPC
// =====================================================================
ipcMain.handle('export-gsc-image', async (event, payload) => {
    try {
        const { siteUrl, startDate, endDate, base64Image } = payload || {};
        let safeDomain = "SEO_Report";
        if (siteUrl) safeDomain = siteUrl.replace(/https?:\/\//, '').replace(/[\/\\]/g, '_');

        const defaultName = `[AI.TYPE] Báo Cáo Tổng Hợp AI - ${safeDomain} (${startDate || '2026'} to ${endDate || '2026'}).png`;
        const defaultPath = path.join(app.getPath('downloads'), defaultName);

        const { filePath } = await dialog.showSaveDialog({
            title: 'Lưu Báo Cáo Ảnh (PNG)',
            defaultPath: defaultPath,
            filters: [
                { name: 'PNG Image', extensions: ['png'] }
            ]
        });

        if (filePath) {
            if (base64Image) {
                const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
                const buffer = Buffer.from(cleanBase64, 'base64');
                fs.writeFileSync(filePath, buffer);
            } else {
                const win = BrowserWindow.fromWebContents(event.sender);
                const image = await win.webContents.capturePage();
                fs.writeFileSync(filePath, image.toPNG());
            }
            sendToRenderer("tools-log", `✅ Đã lưu Báo Cáo Ảnh thành công tại: ${filePath}`);
            sendNotification("Báo cáo SEO bằng ảnh", "Xuất Báo Cáo Ảnh thành công!");
            return { success: true, filePath };
        } else {
            return { success: false, error: "Đã hủy lưu file" };
        }
    } catch (err) {
        console.error("Lỗi xuất Báo cáo Ảnh:", err);
        return { success: false, error: err.message };
    }
});

// =====================================================================
// IPC HANDLER: CHỌN FILE VIDEO CỤC BỘ QUA HỘP THOẠI HỆ THỐNG
// =====================================================================
ipcMain.handle('select-video-file', async (event) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv'] }]
    });
    if (!canceled && filePaths.length > 0) {
        return filePaths[0];
    }
    return null;
});

// =====================================================================
// IPC HANDLER: CHỌN THƯ MỤC TÀI LIỆU VÀ QUÉT DANH SÁCH FILE
// =====================================================================
ipcMain.handle('select-folder-dialog', async (event, defaultPath) => {
    try {
        const options = {
            properties: ['openDirectory'],
            title: 'Chọn thư mục tài liệu'
        };
        if (defaultPath && fs.existsSync(defaultPath)) {
            options.defaultPath = defaultPath;
        }
        const { canceled, filePaths } = await dialog.showOpenDialog(options);
        if (!canceled && filePaths && filePaths.length > 0) {
            return filePaths[0];
        }
        return null;
    } catch (e) {
        console.error('[Folder Dialog] Error selecting folder:', e);
        return null;
    }
});

ipcMain.handle('list-documents-in-folder', async (event, folderPath) => {
    try {
        if (!folderPath || !fs.existsSync(folderPath)) {
            return { success: false, error: 'Thư mục không tồn tại', files: [] };
        }

        const validExtensions = ['.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.xls', '.pptx', '.ppt', '.csv', '.epub', '.json', '.html'];
        const files = [];

        // Quét các tệp tin đã học từ Documents/ai.type/data/faiss/*/docs/
        const faissBaseDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss');
        const indexedNames = new Set();
        if (fs.existsSync(faissBaseDir)) {
            try {
                const users = fs.readdirSync(faissBaseDir);
                for (const u of users) {
                    const uDocs = path.join(faissBaseDir, u, 'docs');
                    if (fs.existsSync(uDocs)) {
                        for (const df of fs.readdirSync(uDocs)) {
                            if (df.endsWith('.md')) {
                                indexedNames.add(df.replace(/\.md$/, '').toLowerCase().trim());
                            }
                        }
                    }
                }
            } catch (fe) {}
        }

        const scanDirRecursive = (currentDir, relativePrefix = '') => {
            try {
                const entries = fs.readdirSync(currentDir, { withFileTypes: true });
                for (const entry of entries) {
                    if (entry.name.startsWith('.')) continue;

                    const fullPath = path.join(currentDir, entry.name);
                    const relPath = relativePrefix ? path.join(relativePrefix, entry.name) : entry.name;

                    if (entry.isDirectory()) {
                        scanDirRecursive(fullPath, relPath);
                    } else if (entry.isFile()) {
                        const ext = path.extname(entry.name).toLowerCase();
                        if (validExtensions.includes(ext) || ext !== '') {
                            try {
                                const stats = fs.statSync(fullPath);
                                const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
                                const dateStr = stats.mtime.toLocaleDateString('vi-VN', {
                                    year: 'numeric', month: '2-digit', day: '2-digit',
                                    hour: '2-digit', minute: '2-digit'
                                });
                                
                                let docType = ext.replace('.', '').toUpperCase();
                                if (docType === 'PDF') docType = 'PDF';
                                else if (docType === 'DOCX' || docType === 'DOC') docType = 'Word';
                                else if (docType === 'TXT' || docType === 'MD') docType = 'Text';
                                else if (docType === 'XLSX' || docType === 'XLS') docType = 'Excel';
                                else if (docType === 'PPTX' || docType === 'PPT') docType = 'Slides';

                                const baseName = path.parse(entry.name).name.toLowerCase().trim();
                                const isIndexed = indexedNames.has(entry.name.toLowerCase().trim()) || indexedNames.has(baseName);

                                files.push({
                                    filename: entry.name,
                                    relativePath: relPath,
                                    filePath: fullPath,
                                    size_mb: parseFloat(sizeMb) < 0.01 ? '< 0.01' : sizeMb,
                                    size_bytes: stats.size,
                                    updated_at: dateStr,
                                    doc_type: docType,
                                    is_local: true,
                                    is_indexed: isIndexed
                                });
                            } catch (statErr) {
                                console.warn('Error reading file stats:', fullPath, statErr);
                            }
                        }
                    }
                }
            } catch (dirErr) {
                console.warn('Error reading directory:', currentDir, dirErr);
            }
        };

        scanDirRecursive(folderPath);

        files.sort((a, b) => a.filename.localeCompare(b.filename));
        return { success: true, folderPath: folderPath, files: files };
    } catch (e) {
        console.error('[List Documents] Error:', e);
        return { success: false, error: e.message, files: [] };
    }
});

function resolveLocalMediaFilePath(inputPath) {
    if (!inputPath || typeof inputPath !== 'string') return '';
    const trimmed = inputPath.trim();
    if (!trimmed) return '';
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/data\//i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            const relPath = decodeURIComponent(parsed.pathname.replace(/^\/data\//i, ''));
            const dataRoot = path.resolve(os.homedir(), 'Documents', 'ai.type', 'data');
            const resolved = path.resolve(dataRoot, relPath);
            if (resolved.startsWith(dataRoot + path.sep) || resolved === dataRoot) {
                return resolved;
            }
        } catch (_) {
            return '';
        }
        return '';
    }
    if (trimmed.startsWith('file://')) {
        try {
            const { fileURLToPath } = require('url');
            return fileURLToPath(trimmed);
        } catch (_) {
            return '';
        }
    }
    return trimmed;
}

ipcMain.handle('open-file-path', async (event, filePath) => {
    try {
        const resolvedPath = resolveLocalMediaFilePath(filePath);
        if (resolvedPath && fs.existsSync(resolvedPath)) {
            await shell.openPath(resolvedPath);
            return true;
        }
        return false;
    } catch (e) {
        console.error('Error opening file path:', e);
        return false;
    }
});

ipcMain.handle('show-item-in-folder', async (event, filePath) => {
    try {
        const resolvedPath = resolveLocalMediaFilePath(filePath);
        if (resolvedPath && fs.existsSync(resolvedPath)) {
            shell.showItemInFolder(resolvedPath);
            return true;
        }
        return false;
    } catch (e) {
        console.error('Error showing item in folder:', e);
        return false;
    }
});

ipcMain.handle('find-latest-analyzed-video', async (event) => {
    try {
        const downloadsPath = app.getPath('downloads');
        const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
        if (!fs.existsSync(aiTypingDir)) {
            return null;
        }
        
        const files = fs.readdirSync(aiTypingDir);
        let latestFile = null;
        let latestTime = 0;
        
        for (const file of files) {
            if (file.startsWith('analyze_video_') && file.match(/\.(mp4|mkv|avi|mov|webm|flv)$/i)) {
                const filePath = path.join(aiTypingDir, file);
                const stats = fs.statSync(filePath);
                if (stats.mtimeMs > latestTime) {
                    latestTime = stats.mtimeMs;
                    latestFile = filePath;
                }
            }
        }
        
        return latestFile;
    } catch (e) {
        console.error('Error finding latest analyzed video:', e);
        return null;
    }
});

// =====================================================================
// IPC HANDLER: TẢI VÀ PHÂN T�?CH VIDEO OFFLINE BẰNG YT-DLP VÀ FFMPEG
// =====================================================================
ipcMain.handle('analyze-video-local', async (event, payload) => {
    try {
        let { url, extractInterval } = payload;
        if (!url) {
            return { success: false, error: 'Kh�ng c� URL h?p l?' };
        }
        url = url.trim();

        const ytdlpPath = binaries.ytdlp || "yt-dlp";
        const ffmpegPath = binaries.ffmpeg || "ffmpeg";

        const downloadsPath = app.getPath('downloads');
        const aiTypingDir = path.join(downloadsPath, 'AI.TYPING');
        if (!fs.existsSync(aiTypingDir)) {
            fs.mkdirSync(aiTypingDir, { recursive: true });
        }

        // Tạo một thư mục tạm thời riêng cho task này
        const timestamp = Date.now();
        const tempDir = path.join(aiTypingDir, `_temp_${timestamp}`);
        fs.mkdirSync(tempDir, { recursive: true });

        let isLocalFile = false;
        let videoPath = '';
        let subtitlesText = "";
        let videoFile = "";

        // Kiểm tra xem URL có phải là file local không
        if (fs.existsSync(url) && fs.statSync(url).isFile()) {
            isLocalFile = true;
            videoPath = url;
            videoFile = path.basename(url);
            sendToRenderer("tools-log", `[AI Analyze] Sử dụng video từ máy tính: ${url}`);
        } else {
            // Nếu url giống một đường dẫn máy tính (bắt đầu bằng ổ đĩa C:\ hoặc D:\ hoặc /) nhưng không tồn tại file
            if (/^[a-zA-Z]:\\/.test(url) || url.startsWith('/')) {
                return { success: false, error: `Không tìm thấy file video trên máy tính tại: ${url}. Có thể file đã bị xóa hoặc đổi tên.` };
            }

            // Tải video độ phân giải vừa đủ để tăng tốc, KÈM THEO PHỤ ĐỀ
            const outputTemplate = path.join(tempDir, 'video.%(ext)s');

            sendToRenderer("tools-log", `[AI Analyze] Đang tải video chất lượng tốt nhất bằng yt-dlp...`);

            const ytdlpArgs = [
                '-o', outputTemplate,
                '--newline',
                '--no-warnings',
                '--rm-cache-dir',
                '--force-overwrites',
                '--ignore-errors',
                '--js-runtimes', 'node',
                '-S', 'res,fps',
                '-f', 'bestvideo*+bestaudio/best',
                '--merge-output-format', 'mp4',
                '--write-auto-subs',
                '--write-subs',
                '--sub-lang', 'vi,en.*'
            ];
            if (binaries.ffmpeg) {
                ytdlpArgs.push('--ffmpeg-location', binaries.ffmpeg);
            }

            // Xuất cookie trực tiếp từ phiên Electron + customCookies cho yt-dlp (bao gồm cả Facebook)
            const tempCookiePath = await buildYtDlpCookieFile(url, payload.customCookies, tempDir);
            if (tempCookiePath && fs.existsSync(tempCookiePath)) {
                ytdlpArgs.push('--cookies', tempCookiePath);
            }

            ytdlpArgs.push(url);

            let ytdlpStderr = "";
            await new Promise((resolve, reject) => {
                const child = spawn(ytdlpPath, ytdlpArgs);
                child.stdout.on('data', (data) => {
                    const line = data.toString().trim();
                    if (line && line.includes('[download]')) sendToRenderer("tools-log", `[AI Analyze] ${line}`);
                });
                child.stderr.on('data', (data) => {
                    const line = data.toString().trim();
                    if (line) {
                        sendToRenderer("tools-log", `[AI Analyze] ${line}`);
                        ytdlpStderr += line + "\n";
                    }
                });
                child.on('close', (code) => {
                    resolve();
                });
                child.on('error', (err) => {
                    ytdlpStderr += `Lỗi khi chạy yt-dlp: ${err.message}\n`;
                    resolve();
                });
            });

            // Tìm file video và phụ đề vừa tải về trong thư mục tạm
            const files = fs.readdirSync(tempDir);
            const foundVideoFile = files.find(f => f.startsWith('video.') && !f.endsWith('.vtt') && !f.endsWith('.srt') && !f.endsWith('.lrc') && !f.endsWith('.json'));
            const subtitleFile = files.find(f => f.startsWith('video.') && (f.endsWith('.vtt') || f.endsWith('.srt')));

            if (!foundVideoFile) {
                let errorMsg = 'Không tìm thấy video tải về.';
                if (ytdlpStderr) {
                    errorMsg += ` Chi tiết lỗi: ${ytdlpStderr}`;
                }
                throw new Error(errorMsg);
            }

            videoFile = foundVideoFile;
            videoPath = path.join(tempDir, videoFile);
            if (subtitleFile) {
                try {
                    const subPath = path.join(tempDir, subtitleFile);
                    subtitlesText = fs.readFileSync(subPath, 'utf8');
                    sendToRenderer("tools-log", `[AI Analyze] Đã lấy được phụ đề của video.`);
                } catch (e) { }
            }
        }

        sendToRenderer("tools-log", `[AI Analyze] Bắt đầu trích xuất phân cảnh và âm thanh...`);

        const framePattern = path.join(tempDir, 'frame_%03d.jpg');
        const audioPath = path.join(tempDir, 'audio.mp3');

        // Lệnh FFmpeg: Cắt frame ảnh
        const interval = parseFloat(extractInterval) || 5;
        const fps = (1 / interval).toFixed(4); // ví dụ: 5s/frame => fps=0.2

        const ffmpegFrameArgs = [
            '-y',
            '-i', videoPath,
            '-vf', `fps=${fps},scale=640:-1`, '-q:v', '5', framePattern
        ];

        await new Promise((resolve, reject) => {
            const child = spawn(ffmpegPath, ffmpegFrameArgs);
            child.stderr.on('data', (data) => {
                // Log stderr of ffmpeg if needed, but it's very noisy
            });
            child.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`Trích xuất phân cảnh thất bại với mã thoát: ${code}`));
            });
        });

        // Lệnh FFmpeg: Cắt âm thanh
        const ffmpegAudioArgs = [
            '-y',
            '-i', videoPath,
            '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', audioPath
        ];

        // Lấy âm thanh nhưng không làm hỏng tiến trình nếu video không có tiếng
        await new Promise((resolve) => {
            const child = spawn(ffmpegPath, ffmpegAudioArgs);
            child.on('close', () => {
                resolve();
            });
        });

        sendToRenderer("tools-log", `[AI Analyze] Trích xuất thành công. Đang đóng gói dữ liệu gửi cho AI...`);

        // Đọc các frame
        const allFiles = fs.readdirSync(tempDir);
        const frameFiles = allFiles.filter(f => f.startsWith('frame_') && f.endsWith('.jpg')).sort();

        // Giới hạn tối đa 100 frames (trải đều khắp video) để AI nhìn được tổng quan mà không bị quá tải token
        const maxFrames = 100;
        let selectedFrames = [];
        if (frameFiles.length <= maxFrames) {
            selectedFrames = frameFiles;
        } else {
            const step = frameFiles.length / maxFrames;
            for (let i = 0; i < maxFrames; i++) {
                const index = Math.min(Math.floor(i * step), frameFiles.length - 1);
                selectedFrames.push(frameFiles[index]);
            }
            // Loại bỏ các phần tử trùng lặp (nếu có do làm tròn)
            selectedFrames = [...new Set(selectedFrames)];
        }

        const base64Frames = [];
        for (const frameFile of selectedFrames) {
            const framePath = path.join(tempDir, frameFile);
            const data = fs.readFileSync(framePath);
            base64Frames.push(`data:image/jpeg;base64,${data.toString('base64')}`);
        }

        // Đọc audio
        let audioBase64 = "";
        if (fs.existsSync(audioPath)) {
            const audioData = fs.readFileSync(audioPath);
            audioBase64 = `data:audio/mp3;base64,${audioData.toString('base64')}`;
        }

        // Move video ra thư mục AI.TYPING chính nếu là video tải về
        let finalVideoPath = videoPath;
        if (!isLocalFile) {
            finalVideoPath = path.join(aiTypingDir, `analyze_video_${timestamp}${path.extname(videoFile)}`);
            fs.renameSync(videoPath, finalVideoPath);
        }

        // Xóa thư mục tạm (chứa các file jpg)
        // try {
        //     fs.rmSync(tempDir, { recursive: true, force: true });
        // } catch(e) {}

        sendToRenderer("tools-log", `[AI Analyze] Đã hoàn tất! Video được lưu/sử dụng tại ${finalVideoPath}`);

        return {
            success: true,
            videoPath: finalVideoPath,
            frames: base64Frames,
            audio: audioBase64,
            subtitles: subtitlesText
        };

    } catch (err) {
        console.error("Analyze Video Local Error:", err);
        sendToRenderer("tools-log", `[AI Analyze] Lỗi: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// ==== AI: FETCH HTML ====
ipcMain.handle('ai:fetch-html', async (event, targetUrl) => {
    try {
        const response = await fetch(targetUrl, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
            }
        });
        const html = await response.text();
        return { success: true, html };
    } catch (error) {
        return { success: false, error: error.message };
    }
});
ipcMain.handle('extract-last-frame', async (event, videoPath) => {
    try {
        if (!videoPath) return { success: false, error: 'Empty video path' };
        let clean = String(videoPath).trim();
        clean = clean.replace(/^unsafe:/i, '')
            .replace(/^media:\/{2,3}/i, '/')
            .replace(/^mediacors:\/{2,3}/i, '/')
            .replace(/^file:\/{2,3}/i, '/');
        try {
            clean = decodeURIComponent(clean.split('?')[0].split('#')[0]);
        } catch (e) {
            clean = clean.split('?')[0].split('#')[0];
        }
        if (clean.startsWith('//')) clean = clean.replace(/^\/+/, '/');
        if (process.platform === 'win32' && clean.startsWith('/')) {
            clean = clean.slice(1);
        }

        let videoPathDecoded = clean;
        if (!fs.existsSync(videoPathDecoded)) {
            // Thử tìm trong thư mục dữ liệu Downloads / AI.TYPING
            const downloadsPath = app.getPath('downloads');
            const aiTypingPath = path.join(downloadsPath, 'AI.TYPING', path.basename(clean));
            if (fs.existsSync(aiTypingPath)) {
                videoPathDecoded = aiTypingPath;
            } else {
                return { success: false, error: 'Video file not found: ' + videoPathDecoded };
            }
        }

        const ffmpegPath = binaries.ffmpeg || "ffmpeg";
        const videoDir = getVideoWorkingDir(videoPathDecoded);
        const ext = path.extname(videoPathDecoded);
        const baseName = path.basename(videoPathDecoded, ext).replace(/[^\w\d\-_.]/g, '_');
        const outputPath = path.join(videoDir, `${baseName}_last_frame_${Date.now()}.png`);

        return new Promise((resolve) => {
            const args = ['-sseof', '-0.5', '-i', videoPathDecoded, '-update', '1', '-q:v', '2', '-y', outputPath];
            const child = spawn(ffmpegPath, args);
            child.on('close', (code) => {
                if (fs.existsSync(outputPath)) {
                    const base64 = fs.readFileSync(outputPath, { encoding: 'base64' });
                    resolve({ success: true, path: outputPath, base64 });
                } else {
                    // Try getting the first frame if the previous method fails (e.g., video too short)
                    const args2 = ['-i', videoPathDecoded, '-vframes', '1', '-q:v', '2', '-y', outputPath];
                    const child2 = spawn(ffmpegPath, args2);
                    child2.on('close', () => {
                        if (fs.existsSync(outputPath)) {
                            const base64 = fs.readFileSync(outputPath, { encoding: 'base64' });
                            resolve({ success: true, path: outputPath, base64 });
                        } else {
                            resolve({ success: false, error: 'Cannot extract frame' });
                        }
                    });
                }
            });
        });
    } catch (e) {
        return { success: false, error: e.message };
    }
});

function runAvatarFFmpeg(args, cwd) {
    return new Promise((resolve, reject) => {
        const ffmpegPath = binaries.ffmpeg || 'ffmpeg';
        const child = spawn(ffmpegPath, args, { cwd });
        let stderr = '';
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
            if (code === 0) resolve(stderr);
            else reject(new Error(`FFmpeg exited ${code}: ${stderr.slice(-600)}`));
        });
    });
}

function probeMediaInfoFFmpeg(targetPath) {
    return new Promise((resolve) => {
        const ffmpegPath = binaries.ffmpeg || 'ffmpeg';
        try {
            const child = spawn(ffmpegPath, ['-i', targetPath]);
            let stderr = '';
            child.stderr.on('data', (d) => { stderr += d.toString(); });
            child.on('error', () => resolve({ duration: 0, width: 0, height: 0, rawStderr: '' }));
            child.on('close', () => {
                let duration = 0;
                const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
                if (durMatch) {
                    duration = parseInt(durMatch[1], 10) * 3600 + parseInt(durMatch[2], 10) * 60 + parseFloat(durMatch[3]);
                }
                let width = 0, height = 0;
                const dimMatch = stderr.match(/Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/);
                if (dimMatch) {
                    width = parseInt(dimMatch[1], 10);
                    height = parseInt(dimMatch[2], 10);
                }
                resolve({ duration, width, height, rawStderr: stderr });
            });
        } catch (_err) {
            resolve({ duration: 0, width: 0, height: 0, rawStderr: '' });
        }
    });
}

async function ensureFileIsPlayableH264Mp4(mp4FilePath) {
    try {
        if (!mp4FilePath || !fs.existsSync(mp4FilePath)) {
            return { success: false, converted: false, error: 'File not found' };
        }
        const meta = await probeMediaInfoFFmpeg(mp4FilePath);
        const stderr = meta.rawStderr || '';
        const hasVideoStream = /Stream #[^\n]*Video:/i.test(stderr);
        if (!hasVideoStream) {
            return { success: true, converted: false, path: mp4FilePath };
        }
        const isCompatibleH264 =
            /Stream #[^\n]*Video:\s*h264\b/i.test(stderr) &&
            /\byuv420p\b/i.test(stderr) &&
            !/\byuv420p10/i.test(stderr);
        if (isCompatibleH264) {
            return { success: true, converted: false, path: mp4FilePath };
        }

        const hasAudioStream = /Stream #[^\n]*Audio:/i.test(stderr);
        const dir = path.dirname(mp4FilePath);
        const tmpOut = path.join(dir, `.transcode_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`);
        const args = [
            '-y',
            '-i', mp4FilePath,
            '-c:v', 'libx264',
            '-profile:v', 'high',
            '-preset', 'fast',
            '-crf', '20',
            '-pix_fmt', 'yuv420p',
            ...(hasAudioStream ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an']),
            '-movflags', '+faststart',
            tmpOut
        ];
        await runAvatarFFmpeg(args, dir);
        if (fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 0) {
            fs.renameSync(tmpOut, mp4FilePath);
            console.log(`[VideoCodecFix] Đã tự động chuyển đổi video HEVC/10-bit sang H.264 yuv420p: ${mp4FilePath}`);
            return { success: true, converted: true, path: mp4FilePath };
        }
        return { success: false, converted: false, error: 'Transcode output empty' };
    } catch (err) {
        console.warn('[VideoCodecFix] Không thể chuyển đổi H.264:', err.message);
        return { success: false, converted: false, error: err.message };
    }
}

ipcMain.handle('ensure-playable-video', async (_event, rawVideoPath) => {
    try {
        if (!rawVideoPath) return { success: false, converted: false };
        const rawTrim = String(rawVideoPath).trim();
        // Nếu là đường dẫn tệp cục bộ thực sự (có thể chứa '#' hoặc '?'), không cắt bỏ phần sau '#'
        if (!/^(unsafe:|media:|mediacors:|file:)/i.test(rawTrim) && fs.existsSync(rawTrim)) {
            return await ensureFileIsPlayableH264Mp4(rawTrim);
        }
        let clean = rawTrim
            .replace(/^unsafe:/i, '')
            .replace(/^media:\/{2,3}/i, '/')
            .replace(/^mediacors:\/{2,3}/i, '/')
            .replace(/^file:\/{2,3}/i, '/');
        const stripped = clean.split('?')[0].split('#')[0];
        let decoded = stripped;
        try {
            decoded = decodeURIComponent(stripped);
        } catch (_e) {}
        if (decoded.startsWith('//')) decoded = decoded.replace(/^\/+/, '/');
        if (process.platform === 'win32' && decoded.startsWith('/') && /^\/[a-zA-Z]:/.test(decoded)) {
            decoded = decoded.slice(1);
        }
        if (!fs.existsSync(decoded)) {
            let fullDecoded = clean.split('?')[0];
            try { fullDecoded = decodeURIComponent(fullDecoded); } catch (_e) {}
            if (fullDecoded.startsWith('//')) fullDecoded = fullDecoded.replace(/^\/+/, '/');
            if (process.platform === 'win32' && fullDecoded.startsWith('/') && /^\/[a-zA-Z]:/.test(fullDecoded)) {
                fullDecoded = fullDecoded.slice(1);
            }
            if (fs.existsSync(fullDecoded)) {
                decoded = fullDecoded;
            }
        }
        return await ensureFileIsPlayableH264Mp4(decoded);
    } catch (err) {
        return { success: false, converted: false, error: err.message };
    }
});

// Helper lưu toàn bộ hình ảnh sản phẩm Shopee Offer về thư mục Documents/ai.type/affiliate/Product Offer/<thư_mục_sản_phẩm>/
function resolveShopeeProductOfferDir({ productName = '', itemId = '', shopId = '', offerId = '' } = {}) {
    const docDir = documentsDir || path.join(os.homedir(), 'Documents');
    const baseDir = path.join(docDir, 'ai.type', 'affiliate', 'Product Offer');
    fs.mkdirSync(baseDir, { recursive: true });

    const cleanItemId = String(itemId || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
    const cleanShopId = String(shopId || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
    const cleanOfferId = String(offerId || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
    const idSuffix = cleanItemId || cleanOfferId || cleanShopId || 'item';

    // Tái sử dụng thư mục đã tạo trước đó cho cùng itemId để không tạo trùng thư mục
    try {
        const existingDirs = fs.readdirSync(baseDir, { withFileTypes: true }).filter((d) => d.isDirectory());
        const matched = existingDirs.find((d) => d.name.endsWith(`_${idSuffix}`) || d.name === idSuffix);
        if (matched) {
            return path.join(baseDir, matched.name);
        }
    } catch (_) {}

    const safeTitle = String(productName || '')
        .normalize('NFC')
        .replace(/[<>:"/\\|?*#%\x00-\x1f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 64)
        .replace(/[. ]+$/, '');

    const folderName = safeTitle ? `${safeTitle}_${idSuffix}` : `offer_${cleanShopId ? cleanShopId + '_' : ''}${idSuffix}`;
    const targetDir = path.join(baseDir, folderName);
    fs.mkdirSync(targetDir, { recursive: true });
    return targetDir;
}

async function saveShopeeProductImagesToDisk({ productName = '', itemId = '', shopId = '', offerId = '', images = [] } = {}) {
    const cleanUrls = Array.isArray(images)
        ? Array.from(new Set(images.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u)))).slice(0, 30)
        : [];
    const folderPath = resolveShopeeProductOfferDir({ productName, itemId, shopId, offerId });
    if (cleanUrls.length === 0) {
        return { success: true, folderPath, savedCount: 0, skippedCount: 0, files: [] };
    }

    const cryptoMod = require('crypto');
    let existingFiles = [];
    try {
        existingFiles = fs.readdirSync(folderPath);
    } catch (_) {}

    const sess = session.fromPartition('persist:gemini-webview');
    const files = [];
    let savedCount = 0;
    let skippedCount = 0;

    const processOne = async (url, idx) => {
        const cleanUrlNoQuery = url.split('?')[0].split('@')[0];
        const fileId = (cleanUrlNoQuery.split('/file/')[1] || cleanUrlNoQuery).replace(/~tplv-[^/]+$/i, '');
        const shortHash = cryptoMod.createHash('sha1').update(fileId).digest('hex').slice(0, 10);
        const already = existingFiles.find((f) => f.includes(`_${shortHash}.`));
        if (already) {
            const fullPath = path.join(folderPath, already);
            skippedCount += 1;
            files[idx] = { sourceUrl: url, localPath: fullPath, fileName: already };
            return;
        }

        try {
            const isTiktokImg = /ibyteimg\.com|tiktokcdn|oecstatic\.com|tiktok\.com/i.test(url);
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            let res;
            try {
                res = await sess.fetch(url, {
                    method: 'GET',
                    headers: {
                        Accept: 'image/*,*/*;q=0.8',
                        ...(isTiktokImg ? {} : { Referer: 'https://shopee.vn/' }),
                    },
                    signal: controller.signal,
                });
            } catch (_) {
                res = null;
            }
            if (!res || !res.ok) {
                try {
                    res = await fetch(url, {
                        method: 'GET',
                        headers: { Accept: 'image/*,*/*;q=0.8' },
                        signal: controller.signal,
                    });
                } catch (_) {}
            }
            clearTimeout(timer);
            if (!res || !res.ok) return;

            const ab = await res.arrayBuffer();
            let buf = Buffer.from(ab);
            if (!buf || buf.length < 256) return;

            const ct = String(res.headers.get('content-type') || '').toLowerCase();
            let ext = 'jpg';
            if (ct.includes('png') || /\.png($|\?)/i.test(url)) {
                ext = 'png';
            } else if (ct.includes('webp') || /\.webp($|\?)/i.test(url)) {
                // Tự chuyển WebP sang JPG chuẩn để tương thích tuyệt đối với mọi phần mềm dựng video
                try {
                    const imgObj = nativeImage.createFromBuffer(buf);
                    if (imgObj && !imgObj.isEmpty()) {
                        buf = imgObj.toJPEG(92);
                        ext = 'jpg';
                    } else {
                        ext = 'webp';
                    }
                } catch (_) {
                    ext = 'webp';
                }
            }

            const fileName = `${String(idx + 1).padStart(2, '0')}_${shortHash}.${ext}`;
            const fullPath = path.join(folderPath, fileName);
            fs.writeFileSync(fullPath, buf);
            savedCount += 1;
            files[idx] = { sourceUrl: url, localPath: fullPath, fileName };
        } catch (_) {}
    };

    const CONCURRENCY = 4;
    for (let i = 0; i < cleanUrls.length; i += CONCURRENCY) {
        await Promise.all(cleanUrls.slice(i, i + CONCURRENCY).map((u, offset) => processOne(u, i + offset)));
    }

    return {
        success: true,
        folderPath,
        savedCount,
        skippedCount,
        files: files.filter(Boolean),
    };
}

ipcMain.handle('save-shopee-product-images-local', async (_event, payload) => {
    try {
        return await saveShopeeProductImagesToDisk(payload || {});
    } catch (err) {
        return { success: false, error: err.message, files: [] };
    }
});

// Lưu ảnh khung nền livestream (hoặc tệp hình ảnh) trực tiếp vào đúng thư mục lưu trữ của sản phẩm Shopee Affiliate
ipcMain.handle('save-shopee-product-backdrop-local', async (_event, payload) => {
    try {
        const {
            productName = '',
            itemId = '',
            shopId = '',
            offerId = '',
            productLink = '',
            preferredFolderPath = '',
            fileName = '',
            sourcePath = '',
            dataUrl = '',
            base64 = '',
            sourceUrl = '',
        } = payload || {};

        let cleanShopId = String(shopId || '').trim();
        let cleanItemId = String(itemId || '').trim();
        if ((!cleanShopId || !cleanItemId) && productLink) {
            const m1 = String(productLink).match(/shopee\.vn\/product\/(\d+)\/(\d+)/i);
            const m2 = String(productLink).match(/-i\.(\d+)\.(\d+)/i);
            if (m1) {
                cleanShopId = cleanShopId || m1[1];
                cleanItemId = cleanItemId || m1[2];
            } else if (m2) {
                cleanShopId = cleanShopId || m2[1];
                cleanItemId = cleanItemId || m2[2];
            }
        }

        const docDir = documentsDir || path.join(os.homedir(), 'Documents');
        const offerBaseDir = path.resolve(path.join(docDir, 'ai.type', 'affiliate', 'Product Offer'));
        let folderPath = '';

        if (preferredFolderPath && typeof preferredFolderPath === 'string') {
            const resolvedPref = path.resolve(preferredFolderPath);
            if (
                resolvedPref.startsWith(offerBaseDir + path.sep) &&
                fs.existsSync(resolvedPref) &&
                fs.statSync(resolvedPref).isDirectory()
            ) {
                folderPath = resolvedPref;
            }
        }
        if (!folderPath) {
            folderPath = resolveShopeeProductOfferDir({
                productName,
                itemId: cleanItemId,
                shopId: cleanShopId,
                offerId,
            });
        }

        let buf = null;
        let detectedExt = '';

        // 1. Ưu tiên đọc trực tiếp từ tệp cục bộ nếu có
        const rawSourcePath = String(sourcePath || '').trim();
        if (rawSourcePath) {
            let cleanLocalPath = rawSourcePath.replace(/^(file|media):\/+/i, '');
            try {
                cleanLocalPath = decodeURIComponent(cleanLocalPath);
            } catch (_) {}
            if (!/^[a-zA-Z]:[\\/]/.test(cleanLocalPath) && !cleanLocalPath.startsWith('/')) {
                cleanLocalPath = '/' + cleanLocalPath;
            }
            if (fs.existsSync(cleanLocalPath) && fs.statSync(cleanLocalPath).isFile()) {
                buf = fs.readFileSync(cleanLocalPath);
                const extFromSrc = path.extname(cleanLocalPath).replace('.', '').toLowerCase();
                if (['png', 'jpg', 'jpeg', 'webp'].includes(extFromSrc)) {
                    detectedExt = extFromSrc === 'jpeg' ? 'jpg' : extFromSrc;
                }
            }
        }

        // 2. Đọc từ dataUrl / base64 nếu chưa có buffer
        const rawData = String(dataUrl || base64 || '').trim();
        if (!buf && rawData) {
            let b64 = rawData;
            const dataMatch = rawData.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/i);
            if (dataMatch) {
                const subMime = dataMatch[1].toLowerCase();
                detectedExt = subMime.includes('jpeg') || subMime.includes('jpg')
                    ? 'jpg'
                    : subMime.includes('webp')
                      ? 'webp'
                      : 'png';
                b64 = dataMatch[2];
            } else if (b64.includes(',')) {
                b64 = b64.split(',')[1];
            }
            if (b64) {
                buf = Buffer.from(b64, 'base64');
            }
        }

        // 3. Tải từ URL từ xa nếu ảnh lưu trên CDN
        const rawUrl = String(sourceUrl || '').trim();
        if (!buf && /^https?:\/\//i.test(rawUrl)) {
            const resp = await fetch(rawUrl);
            if (!resp.ok) {
                return { success: false, error: `Không thể tải ảnh từ máy chủ (HTTP ${resp.status}).` };
            }
            buf = Buffer.from(await resp.arrayBuffer());
            const ct = String(resp.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('jpeg') || ct.includes('jpg')) detectedExt = 'jpg';
            else if (ct.includes('webp')) detectedExt = 'webp';
            else if (ct.includes('png')) detectedExt = 'png';
        }

        if (!buf || buf.length === 0) {
            return { success: false, error: 'Không tìm thấy dữ liệu ảnh khung nền để lưu.' };
        }

        let safeName = path
            .basename(String(fileName || '').trim())
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
            .trim();
        const fallbackExt = detectedExt || 'png';
        if (!safeName || safeName === '.' || safeName === '..') {
            safeName = `livestream_backdrop_${Date.now()}.${fallbackExt}`;
        } else if (!/\.(png|jpe?g|webp)$/i.test(safeName)) {
            safeName = `${safeName}.${fallbackExt}`;
        }

        fs.mkdirSync(folderPath, { recursive: true });
        const filePath = path.join(folderPath, safeName);
        fs.writeFileSync(filePath, buf);

        return {
            success: true,
            folderPath,
            filePath,
            fileName: safeName,
        };
    } catch (err) {
        console.error('[save-shopee-product-backdrop-local] Error:', err);
        return { success: false, error: err?.message || 'Lỗi lưu ảnh khung nền.' };
    }
});

// Lấy toàn bộ ảnh gallery, Chi tiết sản phẩm (attributes/variations) và Mô tả sản phẩm (description)
// từ trang sản phẩm Shopee bằng phiên đăng nhập sẵn (persist:gemini-webview)
ipcMain.handle('fetch-shopee-product-images', async (_event, payload) => {
    const {
        shopId = '',
        itemId = '',
        offerId = '',
        productName = '',
        productLink = '',
        offerLink = '',
        coverImageUrl = '',
        existingImages = [],
        forceFresh = false,
    } = payload || {};
    let cleanShopId = String(shopId || '').trim();
    let cleanItemId = String(itemId || '').trim();

    // Tách shopId / itemId từ productLink nếu thiếu
    if ((!cleanShopId || !cleanItemId) && productLink) {
        const m1 = String(productLink).match(/shopee\.vn\/product\/(\d+)\/(\d+)/i);
        const m2 = String(productLink).match(/-i\.(\d+)\.(\d+)/i);
        if (m1) {
            cleanShopId = cleanShopId || m1[1];
            cleanItemId = cleanItemId || m1[2];
        } else if (m2) {
            cleanShopId = cleanShopId || m2[1];
            cleanItemId = cleanItemId || m2[2];
        }
    }

    const productUrl =
        cleanShopId && cleanItemId
            ? `https://shopee.vn/product/${cleanShopId}/${cleanItemId}`
            : String(productLink || offerLink || '').trim();

    const canonicalMap = new Map();
    const attrMap = new Map();
    const variationsList = [];
    let descriptionText = '';
    let resolvedName = String(productName || '').trim();
    let shopName = '';
    let price = 0;
    let voucherPrice = 0;
    let originalPrice = 0;
    let sales = 0;
    let ratingStar = 0;
    let freshFetched = false;
    let fetchedImageCount = 0;

    const normalizeShopeePrice = (raw) => {
        if (raw === null || raw === undefined || raw === '') return 0;
        if (typeof raw === 'number') {
            if (!Number.isFinite(raw) || raw <= 0) return 0;
            // API v4 Shopee dùng đơn vị micro (nhân 100.000)
            if (raw >= 100000000) return Math.round(raw / 100000);
            return Math.round(raw);
        }
        let s = String(raw).trim();
        if (!s) return 0;
        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
        s = s.replace(/[^\d.,]/g, '');
        if (!s) return 0;
        if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) return parseInt(s.replace(/\./g, ''), 10) || 0;
        if (/^\d{1,3}(?:,\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
        const n = parseInt(s.replace(/[.,]\d{1,2}$/, '').replace(/[^\d]/g, ''), 10);
        if (!Number.isFinite(n) || n <= 0) return 0;
        if (n >= 100000000) return Math.round(n / 100000);
        return n;
    };

    const parseShopeeSales = (raw) => {
        if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
        const s = String(raw || '').trim().toLowerCase();
        const m = s.match(/([\d.,]+)[ \t]*([km])?/);
        if (!m) return 0;
        let num = parseFloat(m[1].replace(',', '.'));
        if (!Number.isFinite(num)) return 0;
        if (m[2] === 'k') num *= 1000;
        else if (m[2] === 'm') num *= 1000000;
        return Math.max(0, Math.round(num));
    };

    const buildFullShopeeImg = (raw) => {
        if (!raw || typeof raw !== 'string') return '';
        let s = raw.trim();
        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
        if (s.startsWith('//')) s = 'https:' + s;
        if (!/^https?:\/\//i.test(s)) {
            if (!/^[a-zA-Z0-9._-]{10,}$/.test(s)) return '';
            s = `https://down-vn.img.susercontent.com/file/${s.replace(/^\/+/, '')}`;
        }
        if (/(?:avatar|logo|icon|badge|flag|overlay|placeholder|static\.shopee|deo\.shopeemobile)/i.test(s)) {
            return '';
        }
        if (/(?:susercontent\.com|shopee\.vn)\/file\//i.test(s)) {
            s = s.split('@')[0].split('?')[0].replace(/_tn(?=\.[a-z0-9]+$|$)/i, '');
        }
        return s;
    };

    const addImage = (raw, isFresh = true) => {
        const url = buildFullShopeeImg(raw);
        if (!url) return;
        const fileKey = url.split('/file/')[1] || url;
        const baseKey = fileKey.replace(/\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
        if (!canonicalMap.has(baseKey)) {
            canonicalMap.set(baseKey, url);
            if (isFresh) fetchedImageCount += 1;
        }
    };

    const addAttribute = (name, value) => {
        const k = String(name || '').trim();
        const v = String(value || '').trim();
        if (!k || !v) return;
        if (!attrMap.has(k.toLowerCase())) {
            attrMap.set(k.toLowerCase(), { name: k, value: v });
        }
    };

    const visitedShopeeJson = new WeakSet();
    const collectDetailFromJson = (obj, depth = 0) => {
        if (!obj || typeof obj !== 'object' || depth > 16) return;
        if (visitedShopeeJson.has(obj)) return;
        visitedShopeeJson.add(obj);
        if (Array.isArray(obj)) {
            for (const el of obj) collectDetailFromJson(el, depth + 1);
            return;
        }
        const objItemId = obj.item_id ?? obj.itemId ?? obj.itemid;
        if (cleanItemId && objItemId && String(objItemId) !== cleanItemId && depth >= 2) {
            return;
        }

        // 0. Tên sản phẩm, giá bán, giá gốc, shop, lượt bán & đánh giá
        const candTitle = obj.title || obj.name || obj.product_name;
        if (
            typeof candTitle === 'string' &&
            candTitle.trim().length > resolvedName.length &&
            candTitle.trim().length < 400 &&
            (objItemId || Array.isArray(obj.images) || Array.isArray(obj.tier_variations)) &&
            !/shopee|đăng nhập|xác minh/i.test(candTitle)
        ) {
            resolvedName = candTitle.trim();
        }
        if (obj.shop_detailed && typeof obj.shop_detailed.name === 'string' && obj.shop_detailed.name.trim() && !shopName) {
            shopName = obj.shop_detailed.name.trim();
        }
        if (typeof obj.shop_name === 'string' && obj.shop_name.trim() && !shopName) {
            shopName = obj.shop_name.trim();
        }
        if (obj.product_price && typeof obj.product_price === 'object') {
            const pp = obj.product_price;
            const ppVoucherCand =
                normalizeShopeePrice(pp.price_after_voucher?.single_value ?? pp.price_after_voucher?.range_min ?? pp.price_after_voucher) ||
                normalizeShopeePrice(pp.after_voucher_price?.single_value ?? pp.after_voucher_price?.range_min ?? pp.after_voucher_price) ||
                normalizeShopeePrice(pp.final_price?.single_value ?? pp.final_price?.range_min ?? pp.final_price) ||
                normalizeShopeePrice(pp.discount_price?.single_value ?? pp.discount_price?.range_min ?? pp.discount_price);
            if (ppVoucherCand > 0 && (!voucherPrice || ppVoucherCand < voucherPrice)) {
                voucherPrice = ppVoucherCand;
                freshFetched = true;
            }
            const ppBaseCand =
                normalizeShopeePrice(pp.price?.single_value) ||
                normalizeShopeePrice(pp.price?.range_min) ||
                normalizeShopeePrice(pp.price);
            if (ppBaseCand > 0 && (!price || ppBaseCand < price)) {
                price = ppBaseCand;
                freshFetched = true;
            }
            const ppOrigCand =
                normalizeShopeePrice(pp.price_before_discount?.single_value) ||
                normalizeShopeePrice(pp.price_before_discount?.range_max) ||
                normalizeShopeePrice(pp.price_before_discount);
            if (ppOrigCand > originalPrice) originalPrice = ppOrigCand;
        }
        const pCand =
            normalizeShopeePrice(obj.price_min) ||
            normalizeShopeePrice(obj.price) ||
            normalizeShopeePrice(obj.sale_price);
        if (pCand > 0 && (!price || pCand < price)) {
            price = pCand;
            freshFetched = true;
        }
        const origCand =
            normalizeShopeePrice(obj.price_max_before_discount) ||
            normalizeShopeePrice(obj.price_before_discount) ||
            normalizeShopeePrice(obj.original_price);
        if (origCand > originalPrice) originalPrice = origCand;
        const soldCand = parseShopeeSales(obj.historical_sold ?? obj.global_sold_count ?? obj.sold ?? obj.sales);
        if (soldCand > sales) sales = soldCand;
        const rateCand = Number(obj.item_rating?.rating_star ?? obj.rating_star ?? 0);
        if (Number.isFinite(rateCand) && rateCand > 0 && rateCand <= 5 && rateCand > ratingStar) {
            ratingStar = Number(rateCand.toFixed(2));
        }

        // 1. Hình ảnh sản phẩm (kể cả product_images dạng object { images, first_tier_variations } của API PDP v4)
        const arrayKeys = ['images', 'image_list', 'product_images', 'item_images', 'item_img_list'];
        for (const k of arrayKeys) {
            if (Array.isArray(obj[k])) {
                for (const val of obj[k]) {
                    if (typeof val === 'string') addImage(val);
                    else if (val && typeof val === 'object') {
                        addImage(val.url || val.image_url || val.image || val.img_id || val.hash || '');
                    }
                }
            }
        }
        if (obj.product_images && !Array.isArray(obj.product_images) && typeof obj.product_images === 'object') {
            if (Array.isArray(obj.product_images.images)) {
                for (const u of obj.product_images.images) addImage(u);
            }
            if (Array.isArray(obj.product_images.first_tier_variations)) {
                for (const fv of obj.product_images.first_tier_variations) {
                    if (fv && typeof fv.image === 'string') addImage(fv.image);
                }
            }
        }
        if (typeof obj.image === 'string') addImage(obj.image);
        if (typeof obj.image_url === 'string') addImage(obj.image_url);
        if (typeof obj.imageUrl === 'string') addImage(obj.imageUrl);
        if (typeof obj.img_id === 'string') addImage(obj.img_id);

        // 2. Phân loại màu/size + ảnh biến thể
        if (Array.isArray(obj.tier_variations)) {
            for (const tv of obj.tier_variations) {
                if (!tv || typeof tv !== 'object') continue;
                if (Array.isArray(tv.images)) {
                    for (const tImg of tv.images) addImage(tImg);
                }
                const tvName = String(tv.name || '').trim();
                const tvOpts = Array.isArray(tv.options)
                    ? tv.options.map((o) => String(o || '').trim()).filter(Boolean)
                    : [];
                if (tvName && tvOpts.length > 0 && !variationsList.some((x) => x.name === tvName)) {
                    variationsList.push({ name: tvName, options: tvOpts });
                }
            }
        }
        if (Array.isArray(obj.models)) {
            for (const m of obj.models) {
                if (m && typeof m.image === 'string') addImage(m.image);
            }
        }

        // 3. Chi tiết sản phẩm (attributes / attrs / brand / categories)
        if (typeof obj.brand === 'string' && obj.brand.trim() && obj.brand.trim() !== '0') {
            addAttribute('Thương hiệu', obj.brand.trim());
        }
        if (Array.isArray(obj.categories) && obj.categories.length > 0) {
            const catPath = obj.categories
                .map((c) => String(c?.display_name || c?.name || '').trim())
                .filter(Boolean)
                .join(' > ');
            if (catPath) addAttribute('Danh mục', catPath);
        }
        const attrArrays = [obj.attributes, obj.attrs];
        for (const arr of attrArrays) {
            if (Array.isArray(arr)) {
                for (const a of arr) {
                    if (a && typeof a === 'object') {
                        addAttribute(a.name || a.label, a.value || a.val);
                    }
                }
            }
        }

        // 4. Mô tả sản phẩm (description & rich_text_description)
        if (typeof obj.description === 'string' && obj.description.trim().length > descriptionText.length) {
            descriptionText = obj.description.trim();
        }
        if (obj.rich_text_description && Array.isArray(obj.rich_text_description.paragraph_list)) {
            const pLines = [];
            for (const p of obj.rich_text_description.paragraph_list) {
                if (p && typeof p.text === 'string' && p.text.trim()) pLines.push(p.text.trim());
                if (p && typeof p.img_id === 'string' && p.img_id.trim()) addImage(p.img_id.trim());
            }
            const paragraphs = pLines.join('\n');
            if (paragraphs.length > descriptionText.length) {
                descriptionText = paragraphs;
            }
        }

        for (const key of Object.keys(obj)) {
            const child = obj[key];
            if (!child || typeof child !== 'object') continue;
            // Chỉ bỏ qua khi giá trị là mảng đã duyệt; KHÔNG bỏ qua object bọc (như product_images / product_attributes)
            if (
                Array.isArray(child) &&
                (arrayKeys.includes(key) || key === 'tier_variations' || key === 'models' || key === 'attributes' || key === 'attrs')
            ) {
                continue;
            }
            if (/recommend|related|similar|shop_items|hot_sales|bundle|voucher|review|comment|ratings/i.test(key)) continue;
            collectDetailFromJson(child, depth + 1);
        }
    };

    addImage(coverImageUrl, false);
    if (Array.isArray(existingImages)) {
        for (const u of existingImages) addImage(u, false);
    }

    if (!cleanItemId && !productUrl) {
        return {
            success: true,
            images: Array.from(canonicalMap.values()),
            attributes: [],
            variations: [],
            description: '',
            blocked: false,
            productUrl: '',
        };
    }

    const sess = session.fromPartition('persist:gemini-webview');
    const commonHeaders = {
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
    };

    const tryJsonFetch = async (url, referer) => {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            const res = await sess.fetch(url, {
                method: 'GET',
                headers: { ...commonHeaders, ...(referer ? { Referer: referer } : {}) },
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok) return { blocked: res.status === 403 || res.status === 429, data: null };
            const ct = String(res.headers.get('content-type') || '');
            if (!ct.includes('json')) return { blocked: false, data: null };
            const data = await res.json();
            if (data && (data.error === 90309999 || /verify|captcha/i.test(String(data.error_msg || data.message || '')))) {
                return { blocked: true, data: null };
            }
            return { blocked: false, data };
        } catch (_) {
            return { blocked: false, data: null };
        }
    };

    let blocked = false;
    try {
        // 1. Thử đọc nhanh từ API PDP Shopee trong chính phiên persist:gemini-webview
        if (cleanShopId && cleanItemId) {
            const pdpUrls = [
                `https://shopee.vn/api/v4/pdp/get_pc?shop_id=${encodeURIComponent(cleanShopId)}&item_id=${encodeURIComponent(cleanItemId)}`,
                `https://shopee.vn/api/v4/item/get?itemid=${encodeURIComponent(cleanItemId)}&shopid=${encodeURIComponent(cleanShopId)}`,
            ];
            for (const u of pdpUrls) {
                const r = await tryJsonFetch(u, productUrl);
                if (r.data) collectDetailFromJson(r.data, 0);
                if (canonicalMap.size >= 2 && descriptionText) break;
            }
        }

        // 2. Nếu API nền chưa có đủ ảnh/mô tả -> mở trang sản phẩm thật https://shopee.vn/product/{shopId}/{itemId}
        // trong chính phiên persist:gemini-webview, gắn listener CDP thụ động bắt phản hồi /api/v4/pdp/get_pc của trang.
        // Nếu Shopee chuyển tới trang đăng nhập/xác minh/captcha -> dừng ngay lập tức (tuyệt đối không vượt rào).
        if ((forceFresh || canonicalMap.size <= 1 || !descriptionText || !price) && productUrl && productUrl.includes('shopee.vn')) {
            await new Promise((resolve) => {
                let done = false;
                let win = null;
                let debuggerAttached = false;
                const pdpRequestIds = new Map();

                const finish = () => {
                    if (done) return;
                    done = true;
                    try {
                        if (win && !win.isDestroyed()) {
                            if (debuggerAttached && win.webContents.debugger.isAttached()) {
                                win.webContents.debugger.detach();
                            }
                            win.destroy();
                        }
                    } catch (_) {}
                    resolve();
                };

                const hardTimer = setTimeout(finish, 11000);

                try {
                    win = new BrowserWindow({
                        width: 1280,
                        height: 900,
                        show: false,
                        webPreferences: {
                            partition: 'persist:gemini-webview',
                            nodeIntegration: false,
                            contextIsolation: true,
                        },
                    });

                    // Gắn Chrome DevTools Protocol thụ động để đọc đúng JSON PDP mà trình duyệt Shopee tự tải
                    try {
                        win.webContents.debugger.attach('1.3');
                        debuggerAttached = true;
                        win.webContents.debugger.sendCommand('Network.enable');
                        win.webContents.debugger.on('message', async (_ev, method, params) => {
                            if (done) return;
                            if (method === 'Network.responseReceived') {
                                const reqUrl = String(params?.response?.url || '');
                                if (
                                    reqUrl.includes('/api/v4/pdp/get_pc') ||
                                    reqUrl.includes('/api/v4/item/get') ||
                                    reqUrl.includes('/api/v4/product/get')
                                ) {
                                    pdpRequestIds.set(params.requestId, reqUrl);
                                }
                            } else if (method === 'Network.loadingFinished' && pdpRequestIds.has(params.requestId)) {
                                pdpRequestIds.delete(params.requestId);
                                try {
                                    const bodyRes = await win.webContents.debugger.sendCommand('Network.getResponseBody', {
                                        requestId: params.requestId,
                                    });
                                    if (bodyRes && bodyRes.body) {
                                        const rawStr = bodyRes.base64Encoded
                                            ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
                                            : bodyRes.body;
                                        const parsed = JSON.parse(rawStr);
                                        if (parsed && (parsed.error === 90309999 || /verify|captcha/i.test(String(parsed.error_msg || '')))) {
                                            blocked = true;
                                            clearTimeout(hardTimer);
                                            finish();
                                            return;
                                        }
                                        collectDetailFromJson(parsed, 0);
                                        if (!forceFresh && canonicalMap.size >= 4 && descriptionText && price > 0) {
                                            clearTimeout(hardTimer);
                                            finish();
                                        }
                                    }
                                } catch (_) {}
                            }
                        });
                    } catch (_) {}

                    const isAuthOrVerifyUrl = (u) =>
                        /\/verify|captcha|\/buyer\/login|\/account\/signin|traffic_error/i.test(String(u || ''));

                    win.webContents.on('did-navigate', (_ev, navUrl) => {
                        if (isAuthOrVerifyUrl(navUrl)) {
                            blocked = true;
                            clearTimeout(hardTimer);
                            finish();
                        }
                    });

                    win.webContents.on('did-finish-load', async () => {
                        try {
                            const curUrl = win.webContents.getURL();
                            if (isAuthOrVerifyUrl(curUrl)) {
                                blocked = true;
                                clearTimeout(hardTimer);
                                finish();
                                return;
                            }
                            // Chờ ngắn để trang sản phẩm React dựng DOM và gọi PDP API, sau đó cuộn nhẹ để hiển thị mô tả
                            await new Promise((r) => setTimeout(r, 2200));
                            if (done || !win || win.isDestroyed()) return;
                            try {
                                await win.webContents.executeJavaScript('window.scrollBy(0, 900);');
                            } catch (_) {}
                            await new Promise((r) => setTimeout(r, 1200));
                            if (done || !win || win.isDestroyed()) return;

                            const domData = await win.webContents.executeJavaScript(`
                                (function () {
                                    var bodyText = (document.body && document.body.innerText || '');
                                    if (/verify to continue|xác minh để tiếp tục|trượt để xác minh|captcha|đăng nhập để xem/i.test(bodyText.slice(0, 1200))) {
                                        return { blocked: true, images: [], attributes: [], description: '' };
                                    }
                                    var urls = [];
                                    var imgs = Array.from(document.querySelectorAll('img'));
                                    for (var i = 0; i < imgs.length; i++) {
                                        var im = imgs[i];
                                        var rect = im.getBoundingClientRect();
                                        if (rect.top > 1300 || rect.top < -950) continue;
                                        if ((im.naturalWidth && im.naturalWidth < 60) || (rect.width > 0 && rect.width < 32)) continue;
                                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                                        if (src && (src.includes('susercontent.com/file/') || src.includes('shopee.vn/file/'))) {
                                            urls.push(src);
                                        }
                                    }
                                    var sources = Array.from(document.querySelectorAll('picture source[srcset]'));
                                    for (var si = 0; si < sources.length; si++) {
                                        var srcEl = sources[si];
                                        var pRect = srcEl.parentElement ? srcEl.parentElement.getBoundingClientRect() : null;
                                        if (pRect && (pRect.top > 1300 || pRect.top < -950)) continue;
                                        var srcset = srcEl.getAttribute('srcset') || '';
                                        var sm = srcset.match(/https?:\\/\\/[^\\s,]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^\\s,]+/gi) || [];
                                        for (var mi = 0; mi < sm.length; mi++) urls.push(sm[mi]);
                                    }
                                    var bgEls = Array.from(document.querySelectorAll('[style*="susercontent.com/file/"], [style*="shopee.vn/file/"]'));
                                    for (var bi = 0; bi < bgEls.length; bi++) {
                                        var bRect = bgEls[bi].getBoundingClientRect();
                                        if (bRect.top > 1300 || bRect.top < -950) continue;
                                        var st = bgEls[bi].getAttribute('style') || '';
                                        var bm = st.match(/https?:\\/\\/[^"'()\\s]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^"'()\\s]+/gi) || [];
                                        for (var bmi = 0; bmi < bm.length; bmi++) urls.push(bm[bmi]);
                                    }
                                    // Trích xuất khối CHI TIẾT SẢN PHẨM và MÔ TẢ SẢN PHẨM từ DOM nếu có
                                    var attrs = [];
                                    var desc = '';
                                    var sections = Array.from(document.querySelectorAll('section, div'));
                                    for (var s = 0; s < sections.length; s++) {
                                        var heading = sections[s].querySelector('h2, h3');
                                        if (!heading) continue;
                                        var ht = (heading.innerText || '').trim().toUpperCase();
                                        if (ht === 'CHI TIẾT SẢN PHẨM' && attrs.length === 0) {
                                            var rows = Array.from(sections[s].querySelectorAll('div')).filter(function (el) {
                                                return el.children.length === 2 && el.querySelector('label');
                                            });
                                            for (var r = 0; r < rows.length; r++) {
                                                var lbl = rows[r].querySelector('label');
                                                var k = (lbl && lbl.innerText || '').trim();
                                                var v = (rows[r].children[1] && rows[r].children[1].innerText || '').trim();
                                                if (k && v) attrs.push({ name: k, value: v });
                                            }
                                        } else if (ht === 'MÔ TẢ SẢN PHẨM' && !desc) {
                                            var cloneText = (sections[s].innerText || '').replace(/^MÔ TẢ SẢN PHẨM\\s*/i, '').trim();
                                            if (cloneText.length > 15) desc = cloneText;
                                        }
                                    }
                                    if (!desc && bodyText) {
                                        var dIdx = bodyText.search(/(?:^|\\n)MÔ TẢ SẢN PHẨM\\s*(?:\\n|$)/i);
                                        if (dIdx >= 0) {
                                            var dSub = bodyText.slice(dIdx).replace(/(?:^|\\n)MÔ TẢ SẢN PHẨM\\s*(?:\\n|$)/i, '').trim();
                                            var eIdx = dSub.search(/\\n(?:ĐÁNH GIÁ SẢN PHẨM|CÁC SẢN PHẨM KHÁC CỦA SHOP|CÓ THỂ BẠN CŨNG THÍCH)/i);
                                            if (eIdx > 15) dSub = dSub.slice(0, eIdx).trim();
                                            if (dSub.length > 15) desc = dSub.slice(0, 8000);
                                        }
                                    }
                                    var h1 = document.querySelector('h1');
                                    var domTitle = h1 ? String(h1.innerText || '').trim() : '';
                                    var parseDomPriceNum = function (raw) {
                                        var s = String(raw || '').trim();
                                        if (!s) return 0;
                                        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
                                        s = s.replace(/[^\\d.,]/g, '');
                                        if (!s) return 0;
                                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                                        var n = parseInt(s.replace(/[.,]\\d{1,2}$/, '').replace(/[^\\d]/g, ''), 10);
                                        return isFinite(n) && n > 0 ? n : 0;
                                    };
                                    var topTxt = String(bodyText || '').slice(0, 4000);
                                    var avMatch =
                                        topTxt.match(/(?:₫|đ)\\s*([\\d.,]+)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                                        topTxt.match(/([\\d.,]+)\\s*(?:₫|đ)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                                        topTxt.match(/(?:Buy With Voucher|Mua với voucher)[\\s\\S]{0,35}?(?:(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ))/i);
                                    var domVoucherPrice = avMatch ? parseDomPriceNum(avMatch[1] || avMatch[2] || '') : 0;
                                    if (domVoucherPrice < 1000) domVoucherPrice = 0;

                                    var largePriceCands = [];
                                    var strikePriceCands = [];
                                    var priceNodes = Array.from(document.querySelectorAll('div, span, p, strong, b, h2, h3, del, s'));
                                    for (var pi = 0; pi < priceNodes.length; pi++) {
                                        var pel = priceNodes[pi];
                                        if (!pel || pel.children.length > 3) continue;
                                        var ptxt = String(pel.innerText || '').trim();
                                        if (!ptxt || ptxt.length > 60 || !/[₫đ]/i.test(ptxt)) continue;
                                        if (/\\d\\s*k\\s*[₫đ]/i.test(ptxt)) continue;
                                        if (/off|giảm|free\\s*ship|miễn\\s*phí|hoàn\\s*xu|get up to|tối đa|đơn tối thiểu|voucher\\s*của/i.test(ptxt)) continue;
                                        if (pel.closest && pel.closest('header, nav, footer, [class*="recommend" i], [class*="similar" i], [class*="review" i], [class*="comment" i]')) continue;
                                        var prect = pel.getBoundingClientRect();
                                        if (!prect || prect.width <= 0 || prect.height <= 0 || prect.top < 40 || prect.top > 1100) continue;
                                        var pm = ptxt.match(/(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ)/i);
                                        if (!pm) continue;
                                        var pval = parseDomPriceNum(pm[1] || pm[2] || '');
                                        if (pval < 1000) continue;
                                        var pstyle = window.getComputedStyle ? window.getComputedStyle(pel) : null;
                                        var pfs = pstyle ? parseFloat(pstyle.fontSize || '0') : 0;
                                        var pdeco = pstyle ? String(pstyle.textDecorationLine || pstyle.textDecoration || '') : '';
                                        var isStrike = pel.tagName === 'DEL' || pel.tagName === 'S' || !!(pel.closest && pel.closest('del, s')) || pdeco.includes('line-through');
                                        if (isStrike) strikePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                                        else if (pfs >= 20) largePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                                    }
                                    largePriceCands.sort(function (a, b) { return (b.fs - a.fs) || (a.top - b.top); });
                                    strikePriceCands.sort(function (a, b) { return b.val - a.val; });
                                    var domDisplayPrice = domVoucherPrice || (largePriceCands.length > 0 ? largePriceCands[0].val : 0);
                                    var domOrigPrice = strikePriceCands.length > 0 ? strikePriceCands[0].val : 0;

                                    var priceMatches = topTxt.slice(0, 2500).match(/(?:₫|đ|VND)\\s*[\\d.,]+|[\\d.,]+\\s*(?:₫|đ|VND)/gi) || [];
                                    var priceText = priceMatches.length > 0 ? priceMatches[0] : '';
                                    var origPriceText = priceMatches.length > 1 ? priceMatches[1] : '';
                                    var soldMatch = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                                    var soldText = soldMatch ? (soldMatch[1] || soldMatch[2] || '') : '';
                                    var domShopName = '';
                                    var shopHeader = document.querySelector('[class*="page-product__shop" i] a, section a[href^="/"]');
                                    if (shopHeader && shopHeader.innerText) {
                                        var sLine = String(shopHeader.innerText).trim().split('\\n')[0].trim();
                                        if (sLine && sLine.length >= 2 && sLine.length < 90 && !/xem shop|chat ngay|theo dõi|shopee/i.test(sLine)) {
                                            domShopName = sLine;
                                        }
                                    }
                                    return {
                                        blocked: false,
                                        images: urls,
                                        attributes: attrs,
                                        description: desc,
                                        domTitle: domTitle,
                                        domDisplayPrice: domDisplayPrice,
                                        domOrigPrice: domOrigPrice,
                                        priceText: priceText,
                                        origPriceText: origPriceText,
                                        soldText: soldText,
                                        domShopName: domShopName,
                                    };
                                })();
                            `);

                            if (domData?.blocked) {
                                blocked = true;
                            } else {
                                if (Array.isArray(domData?.images) && domData.images.length > 0) {
                                    for (const u of domData.images) addImage(u, true);
                                    freshFetched = true;
                                }
                                if (Array.isArray(domData?.attributes) && domData.attributes.length > 0) {
                                    for (const a of domData.attributes) addAttribute(a?.name, a?.value);
                                    freshFetched = true;
                                }
                                if (typeof domData?.description === 'string' && domData.description.length > descriptionText.length) {
                                    descriptionText = domData.description.trim();
                                    freshFetched = true;
                                }
                                if (domData?.domTitle && domData.domTitle.length > resolvedName.length && domData.domTitle.length < 400) {
                                    resolvedName = domData.domTitle;
                                    freshFetched = true;
                                }
                                const domLivePrice = Number(domData?.domDisplayPrice) || 0;
                                if (domLivePrice >= 1000) {
                                    if (price > domLivePrice && !originalPrice) {
                                        originalPrice = price;
                                    }
                                    price = domLivePrice;
                                    freshFetched = true;
                                } else if (!price && domData?.priceText) {
                                    const fallbackP = normalizeShopeePrice(domData.priceText);
                                    if (fallbackP >= 1000) {
                                        price = fallbackP;
                                        freshFetched = true;
                                    }
                                }
                                const domLiveOrig = Number(domData?.domOrigPrice) || 0;
                                if (domLiveOrig > price && domLiveOrig > originalPrice) {
                                    originalPrice = domLiveOrig;
                                } else if (!originalPrice && domData?.origPriceText) {
                                    const op = normalizeShopeePrice(domData.origPriceText);
                                    if (op > price) originalPrice = op;
                                }
                                if (!sales && domData?.soldText) {
                                    sales = parseShopeeSales(domData.soldText);
                                }
                                if (!shopName && domData?.domShopName) {
                                    shopName = domData.domShopName;
                                }
                            }
                        } catch (_) {}
                        clearTimeout(hardTimer);
                        finish();
                    });

                    win.webContents.on('did-fail-load', () => {
                        clearTimeout(hardTimer);
                        finish();
                    });

                    win.loadURL(productUrl).catch(() => {
                        clearTimeout(hardTimer);
                        finish();
                    });
                } catch (_) {
                    clearTimeout(hardTimer);
                    finish();
                }
            });
        }
    } catch (_) {}

    if (voucherPrice >= 1000 && (!price || voucherPrice < price)) {
        if (price > voucherPrice && !originalPrice) {
            originalPrice = price;
        }
        price = voucherPrice;
    }

    const finalImages = Array.from(canonicalMap.values()).slice(0, 30);
    let localFolderPath = '';
    let localFiles = [];
    if (finalImages.length > 0) {
        try {
            const saveRes = await saveShopeeProductImagesToDisk({
                productName,
                itemId: cleanItemId,
                shopId: cleanShopId,
                offerId,
                images: finalImages,
            });
            if (saveRes?.success) {
                localFolderPath = saveRes.folderPath || '';
                localFiles = saveRes.files || [];
            }
        } catch (_) {}
    }

    return {
        success: true,
        freshFetched,
        fetchedImageCount,
        images: finalImages,
        localFolderPath,
        localFiles,
        product_name: resolvedName,
        shop_name: shopName,
        price,
        original_price: originalPrice,
        sales,
        rating_star: ratingStar,
        attributes: Array.from(attrMap.values()).slice(0, 40),
        variations: variationsList.slice(0, 10),
        description: descriptionText.slice(0, 8000),
        blocked,
        productUrl,
    };
});

// Lấy toàn bộ ảnh gallery, giá bán, tên shop, lượt bán, phân loại, thông số và mô tả sản phẩm từ TikTok Shop
// bằng phiên người dùng thật (persist:gemini-webview). Nếu TikTok hiện Security Check/CAPTCHA -> dừng ngay lập tức (không vượt rào).
ipcMain.handle('fetch-tiktok-product-details', async (_event, payload) => {
    const {
        itemId = '',
        offerId = '',
        productName = '',
        productLink = '',
        offerLink = '',
        coverImageUrl = '',
        existingImages = [],
    } = payload || {};

    let cleanItemId = String(itemId || '').trim();
    if (!cleanItemId) {
        const probeUrl = `${productLink || ''} ${offerLink || ''}`;
        const m = probeUrl.match(/\/(?:view\/)?product\/(\d{6,})/i);
        if (m && m[1]) cleanItemId = m[1];
    }

    const productUrl = cleanItemId
        ? `https://www.tiktok.com/view/product/${cleanItemId}?share_region=VN`
        : String(productLink || offerLink || '').trim();

    const canonicalMap = new Map();
    const attrMap = new Map();
    const variationsList = [];
    let descriptionText = '';
    let resolvedName = String(productName || '').trim();
    let shopName = '';
    let price = 0;
    let originalPrice = 0;
    let sales = 0;
    let ratingStar = 0;

    const parseVndPrice = (raw) => {
        if (raw === null || raw === undefined || raw === '') return 0;
        if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
        let s = String(raw).trim();
        if (!s) return 0;
        // Nếu là khoảng giá "159.000₫ - 219.000₫" -> lấy giá thấp nhất
        if (s.includes('-') || s.includes('~') || s.includes('–')) {
            s = s.split(/[-~–]/)[0].trim();
        }
        s = s.replace(/[^\d.,]/g, '');
        if (!s) return 0;
        // Định dạng nghìn kiểu Việt Nam: 189.000 hoặc 1.250.000 hoặc 189,000
        if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
            return parseInt(s.replace(/\./g, ''), 10) || 0;
        }
        if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
            return parseInt(s.replace(/,/g, ''), 10) || 0;
        }
        // Trường hợp có phần thập phân .00
        s = s.replace(/[.,]\d{1,2}$/, '').replace(/[^\d]/g, '');
        const n = parseInt(s, 10);
        return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const parseSalesCount = (raw) => {
        if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
        const s = String(raw || '').trim().toLowerCase();
        if (!s) return 0;
        const m = s.match(/([\d.,]+)\s*([km])?/);
        if (!m) return 0;
        let num = parseFloat(m[1].replace(',', '.'));
        if (!Number.isFinite(num)) return 0;
        if (m[2] === 'k') num *= 1000;
        else if (m[2] === 'm') num *= 1000000;
        return Math.max(0, Math.round(num));
    };

    const normalizeTiktokImg = (raw) => {
        if (!raw || typeof raw !== 'string') return '';
        let s = raw.trim();
        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
        if (s.startsWith('//')) s = 'https:' + s;
        if (!/^https?:\/\//i.test(s)) return '';
        if (/(?:avatar|logo|icon|badge|flag|sprite|emoji|sticker|placeholder|captcha|ttwstatic|sf16-website-login)/i.test(s)) {
            return '';
        }
        if (!/(?:ibyteimg\.com|oecstatic\.com|tiktokcdn|bytedimg|susercontent\.com)/i.test(s)) {
            return '';
        }
        return s;
    };

    const getTiktokImgKey = (url) => {
        const noQuery = String(url || '').split('?')[0].split('@')[0];
        const parts = noQuery.split('/');
        const last = parts[parts.length - 1] || noQuery;
        return last.replace(/~tplv-.*$/i, '').replace(/\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
    };

    const getImgQualityScore = (url) => {
        const m = String(url || '').match(/:(\d{3,4}):(\d{3,4})/);
        if (m) return parseInt(m[1], 10) * parseInt(m[2], 10);
        if (/origin|orig/i.test(url)) return 2000000;
        return 100000;
    };

    const addImage = (raw) => {
        const url = normalizeTiktokImg(raw);
        if (!url) return;
        const key = getTiktokImgKey(url);
        if (!key || key.length < 6) return;
        const existing = canonicalMap.get(key);
        if (!existing || getImgQualityScore(url) > getImgQualityScore(existing)) {
            canonicalMap.set(key, url);
        }
    };

    const addAttribute = (name, value) => {
        const k = String(name || '').trim();
        const v = String(value || '').trim();
        if (!k || !v || k.length > 80 || v.length > 300) return;
        if (!attrMap.has(k.toLowerCase())) {
            attrMap.set(k.toLowerCase(), { name: k, value: v });
        }
    };

    const collectTiktokDescDetail = (rawDesc) => {
        if (!rawDesc) return;
        const extractFromNode = (node, lines, depth = 0) => {
            if (!node || depth > 10) return;
            if (typeof node === 'string') {
                const t = node.trim();
                if (t) lines.push(t);
                return;
            }
            if (Array.isArray(node)) {
                for (const item of node) extractFromNode(item, lines, depth + 1);
                return;
            }
            if (typeof node === 'object') {
                if (typeof node.title === 'string' && node.title.trim()) lines.push(node.title.trim());
                if (typeof node.text === 'string' && node.text.trim()) lines.push(node.text.trim());
                if (typeof node.label === 'string' && typeof node.value === 'string' && node.label.trim() && node.value.trim()) {
                    addAttribute(node.label, node.value);
                    lines.push(`${node.label.trim()}: ${node.value.trim()}`);
                } else if (typeof node.name === 'string' && typeof node.value === 'string' && node.name.trim() && node.value.trim()) {
                    addAttribute(node.name, node.value);
                    lines.push(`${node.name.trim()}: ${node.value.trim()}`);
                }
                if (node.content !== undefined) extractFromNode(node.content, lines, depth + 1);
                if (node.image && Array.isArray(node.image.url_list)) {
                    for (const u of node.image.url_list) addImage(u);
                }
                if (Array.isArray(node.url_list)) {
                    for (const u of node.url_list) addImage(u);
                }
                const nestedKeys = ['items', 'children', 'list', 'ul', 'ol', 'blocks', 'paragraphs', 'sections', 'details'];
                for (const nk of nestedKeys) {
                    if (node[nk] && typeof node[nk] === 'object') extractFromNode(node[nk], lines, depth + 1);
                }
            }
        };

        if (Array.isArray(rawDesc) || typeof rawDesc === 'object') {
            const lines = [];
            extractFromNode(rawDesc, lines, 0);
            const joined = Array.from(new Set(lines)).join('\n').trim();
            if (joined.length > descriptionText.length) descriptionText = joined;
            return;
        }
        if (typeof rawDesc === 'string') {
            const trimmed = rawDesc.trim();
            if (!trimmed) return;
            if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
                try {
                    const parsed = JSON.parse(trimmed);
                    const lines = [];
                    extractFromNode(parsed, lines, 0);
                    const joined = Array.from(new Set(lines)).join('\n').trim();
                    if (joined.length > descriptionText.length) descriptionText = joined;
                    return;
                } catch (_) {}
            }
            const cleanPlain = trimmed
                .replace(/<br\s*\/?>/gi, '\n')
                .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
                .replace(/<[^>]+>/g, ' ')
                .replace(/[ \t]+\n/g, '\n')
                .replace(/\n{3,}/g, '\n\n')
                .replace(/[ \t]{2,}/g, ' ')
                .trim();
            if (cleanPlain.length > descriptionText.length) descriptionText = cleanPlain;
        }
    };

    const visitedJsonNodes = new WeakSet();
    const collectTiktokDetailFromJson = (obj, depth = 0) => {
        if (!obj || typeof obj !== 'object' || depth > 18) return;
        if (visitedJsonNodes.has(obj)) return;
        visitedJsonNodes.add(obj);
        if (Array.isArray(obj)) {
            for (const el of obj) collectTiktokDetailFromJson(el, depth + 1);
            return;
        }

        const objProdId = obj.product_id ?? obj.productId ?? obj.item_id ?? obj.itemId;
        if (cleanItemId && objProdId && String(objProdId) !== cleanItemId && depth >= 2 && /^\d{10,}$/.test(String(objProdId))) {
            return;
        }

        // Tên sản phẩm
        const candTitle = obj.title || obj.product_name || obj.productName;
        if (typeof candTitle === 'string' && candTitle.trim().length > resolvedName.length && candTitle.trim().length < 400) {
            if (!/tiktok|security check|log in/i.test(candTitle)) {
                resolvedName = candTitle.trim();
            }
        }

        // Hình ảnh gallery (url_list / thumb_url_list / images / main_images)
        const imgArrKeys = ['images', 'main_images', 'gallery_images', 'product_images', 'detail_images'];
        for (const k of imgArrKeys) {
            if (Array.isArray(obj[k])) {
                for (const item of obj[k]) {
                    if (typeof item === 'string') addImage(item);
                    else if (item && typeof item === 'object') {
                        if (Array.isArray(item.url_list)) item.url_list.forEach(addImage);
                        if (Array.isArray(item.thumb_url_list)) item.thumb_url_list.forEach(addImage);
                        if (typeof item.url === 'string') addImage(item.url);
                        if (typeof item.image_url === 'string') addImage(item.image_url);
                    }
                }
            }
        }

        // Giá bán & giá gốc
        const priceObj = obj.price && typeof obj.price === 'object' ? obj.price : obj.price_info || obj.product_price || null;
        if (priceObj && typeof priceObj === 'object') {
            const pCand =
                parseVndPrice(priceObj.real_price) ||
                parseVndPrice(priceObj.sale_price_val) ||
                parseVndPrice(priceObj.price_val) ||
                parseVndPrice(priceObj.sale_price) ||
                parseVndPrice(priceObj.min_price) ||
                parseVndPrice(priceObj.format_price);
            if (pCand > 0 && (!price || pCand < price)) price = pCand;

            const origCand =
                parseVndPrice(priceObj.original_price) ||
                parseVndPrice(priceObj.origin_price) ||
                parseVndPrice(priceObj.market_price);
            if (origCand > originalPrice) originalPrice = origCand;
        }
        if (typeof obj.sale_price === 'string' || typeof obj.sale_price === 'number') {
            const p = parseVndPrice(obj.sale_price);
            if (p > 0 && (!price || p < price)) price = p;
        }
        if (typeof obj.real_price === 'string' || typeof obj.real_price === 'number') {
            const p = parseVndPrice(obj.real_price);
            if (p > 0 && (!price || p < price)) price = p;
        }
        if (typeof obj.original_price === 'string' || typeof obj.original_price === 'number') {
            const op = parseVndPrice(obj.original_price);
            if (op > originalPrice) originalPrice = op;
        }

        // Tên shop
        const shopCandidates = [
            obj.seller && typeof obj.seller === 'object' ? obj.seller.name || obj.seller.shop_name : '',
            obj.seller_info && typeof obj.seller_info === 'object' ? obj.seller_info.name || obj.seller_info.shop_name : '',
            obj.shop && typeof obj.shop === 'object' ? obj.shop.name || obj.shop.shop_name : '',
            obj.shop_info && typeof obj.shop_info === 'object' ? obj.shop_info.shop_name || obj.shop_info.name : '',
            typeof obj.shop_name === 'string' ? obj.shop_name : '',
            typeof obj.seller_name === 'string' ? obj.seller_name : '',
            typeof obj.store_name === 'string' ? obj.store_name : '',
        ];
        for (const sc of shopCandidates) {
            const cleanSc = String(sc || '').trim();
            if (cleanSc && cleanSc.length < 120 && !shopName) {
                shopName = cleanSc;
                break;
            }
        }

        // Thương hiệu & Danh mục
        if (obj.brand) {
            const bName = typeof obj.brand === 'string' ? obj.brand : (obj.brand.name || obj.brand.brand_name || '');
            if (String(bName).trim() && String(bName).trim() !== '0') addAttribute('Thương hiệu', String(bName).trim());
        }
        if (typeof obj.category_name === 'string' && obj.category_name.trim()) {
            addAttribute('Danh mục', obj.category_name.trim());
        }

        // Lượt bán & đánh giá
        const soldCand = parseSalesCount(obj.sold_count ?? obj.soldCount ?? obj.sales_count ?? obj.sales);
        if (soldCand > sales) sales = soldCand;
        const rateCand = Number(obj.product_rating ?? obj.rating_star ?? obj.rating ?? 0);
        if (Number.isFinite(rateCand) && rateCand > 0 && rateCand <= 5 && rateCand > ratingStar) {
            ratingStar = Number(rateCand.toFixed(2));
        }

        // Phân loại (sale_props / sku_props) + ảnh từng phân loại
        const propArrays = [obj.sale_props, obj.sku_props];
        for (const pArr of propArrays) {
            if (!Array.isArray(pArr)) continue;
            for (const sp of pArr) {
                if (!sp || typeof sp !== 'object') continue;
                const propName = String(sp.prop_name || sp.name || sp.title || '').trim();
                const vals = Array.isArray(sp.sale_prop_values)
                    ? sp.sale_prop_values
                    : Array.isArray(sp.values)
                      ? sp.values
                      : Array.isArray(sp.sku_prop_values)
                        ? sp.sku_prop_values
                        : [];
                const optNames = [];
                for (const v of vals) {
                    if (typeof v === 'string' && v.trim()) {
                        optNames.push(v.trim());
                        continue;
                    }
                    if (!v || typeof v !== 'object') continue;
                    const label = String(v.prop_value || v.value || v.name || v.text || '').trim();
                    if (label) optNames.push(label);
                    if (v.image && Array.isArray(v.image.url_list)) v.image.url_list.forEach(addImage);
                    if (v.image && Array.isArray(v.image.thumb_url_list)) v.image.thumb_url_list.forEach(addImage);
                }
                if (propName && optNames.length > 0 && !variationsList.some((x) => x.name === propName)) {
                    variationsList.push({ name: propName, options: Array.from(new Set(optNames)) });
                }
            }
        }

        // Thông số kỹ thuật (hỗ trợ cả dạng Array trực tiếp lẫn Object bọc .items / .list / .specs / .attributes)
        const specContainers = [
            obj.specifications,
            obj.specification_list,
            obj.spec_list,
            obj.specs,
            obj.spec_info,
            obj.product_attributes,
            obj.attributes,
            obj.attrs,
            obj.product_props,
            obj.key_attributes,
            obj.product_details,
        ];
        for (const sc of specContainers) {
            const arr = Array.isArray(sc)
                ? sc
                : sc && typeof sc === 'object'
                  ? sc.items || sc.list || sc.specs || sc.attributes || sc.specification_list || sc.data || null
                  : null;
            if (Array.isArray(arr)) {
                for (const a of arr) {
                    if (a && typeof a === 'object') {
                        const aName = a.name || a.label || a.key || a.attr_name || a.prop_name || a.spec_name || a.title || '';
                        let aVal = a.value || a.val || a.attr_value || a.prop_value || a.spec_value || a.text || '';
                        if (!aVal && Array.isArray(a.values)) {
                            aVal = a.values.map((v) => (typeof v === 'string' ? v : v?.name || v?.value || '')).filter(Boolean).join(', ');
                        }
                        if (!aVal && Array.isArray(a.value_list)) {
                            aVal = a.value_list.map((v) => (typeof v === 'string' ? v : v?.name || v?.value || '')).filter(Boolean).join(', ');
                        }
                        addAttribute(aName, aVal);
                    }
                }
            }
        }

        // Mô tả sản phẩm (desc_detail / description / product_desc / rich_desc / detail_desc / product_details)
        if (obj.desc_detail) collectTiktokDescDetail(obj.desc_detail);
        if (obj.product_desc) collectTiktokDescDetail(obj.product_desc);
        if (obj.rich_desc) collectTiktokDescDetail(obj.rich_desc);
        if (obj.detail_desc) collectTiktokDescDetail(obj.detail_desc);
        if (obj.description) collectTiktokDescDetail(obj.description);
        if (obj.product_details) collectTiktokDescDetail(obj.product_details);

        for (const key of Object.keys(obj)) {
            const child = obj[key];
            if (!child || typeof child !== 'object') continue;
            if (Array.isArray(child) && (imgArrKeys.includes(key) || key === 'sale_props' || key === 'sku_props' || key === 'specifications')) {
                continue;
            }
            if (/recommend|related|similar|guess_you_like|review|comment|voucher|coupon|logistic|shipping_fee/i.test(key)) continue;
            collectTiktokDetailFromJson(child, depth + 1);
        }
    };

    addImage(coverImageUrl);
    if (Array.isArray(existingImages)) {
        for (const u of existingImages) addImage(u);
    }

    let blocked = false;
    if (productUrl && /tiktok\.com/i.test(productUrl)) {
        await new Promise((resolve) => {
            let done = false;
            let win = null;
            let debuggerAttached = false;
            const pdpRequestIds = new Map();

            const finish = () => {
                if (done) return;
                done = true;
                try {
                    if (win && !win.isDestroyed()) {
                        if (debuggerAttached && win.webContents.debugger.isAttached()) {
                            win.webContents.debugger.detach();
                        }
                        win.destroy();
                    }
                } catch (_) {}
                resolve();
            };

            const hardTimer = setTimeout(finish, 14000);

            try {
                win = new BrowserWindow({
                    width: 1280,
                    height: 900,
                    show: false,
                    webPreferences: {
                        partition: 'persist:gemini-webview',
                        nodeIntegration: false,
                        contextIsolation: true,
                    },
                });

                // Lắng nghe thụ động phản hồi PDP JSON mà trang TikTok Shop tự tải
                try {
                    win.webContents.debugger.attach('1.3');
                    debuggerAttached = true;
                    win.webContents.debugger.sendCommand('Network.enable');
                    win.webContents.debugger.on('message', async (_ev, method, params) => {
                        if (done) return;
                        if (method === 'Network.responseReceived') {
                            const reqUrl = String(params?.response?.url || '');
                            const mime = String(params?.response?.mimeType || '');
                            if (
                                mime.includes('json') &&
                                /\/pdp|product_info|product_detail|oec\/|\/api\/v\d\/product|shop\/pdp/i.test(reqUrl)
                            ) {
                                pdpRequestIds.set(params.requestId, reqUrl);
                            }
                        } else if (method === 'Network.loadingFinished' && pdpRequestIds.has(params.requestId)) {
                            pdpRequestIds.delete(params.requestId);
                            try {
                                const bodyRes = await win.webContents.debugger.sendCommand('Network.getResponseBody', {
                                    requestId: params.requestId,
                                });
                                if (bodyRes && bodyRes.body) {
                                    const rawStr = bodyRes.base64Encoded
                                        ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
                                        : bodyRes.body;
                                    const parsed = JSON.parse(rawStr);
                                    collectTiktokDetailFromJson(parsed, 0);
                                }
                            } catch (_) {}
                        }
                    });
                } catch (_) {}

                const isAuthOrVerifyUrl = (u) => /\/verify|captcha|\/login|security_check/i.test(String(u || ''));

                win.webContents.on('did-navigate', (_ev, navUrl) => {
                    if (isAuthOrVerifyUrl(navUrl)) {
                        blocked = true;
                        clearTimeout(hardTimer);
                        finish();
                    }
                });

                win.webContents.on('did-finish-load', async () => {
                    try {
                        const curUrl = win.webContents.getURL();
                        if (isAuthOrVerifyUrl(curUrl)) {
                            blocked = true;
                            clearTimeout(hardTimer);
                            finish();
                            return;
                        }

                        // Kiểm tra sớm Security Check -> dừng ngay lập tức nếu gặp CAPTCHA
                        const earlyCheck = await win.webContents.executeJavaScript(`
                            (function () {
                                var title = String(document.title || '');
                                var hasCaptcha = !!document.getElementById('captcha_container') || !!document.getElementById('captcha-config') || /security check/i.test(title);
                                return { blocked: hasCaptcha };
                            })();
                        `);
                        if (earlyCheck?.blocked) {
                            blocked = true;
                            clearTimeout(hardTimer);
                            finish();
                            return;
                        }

                        await new Promise((r) => setTimeout(r, 1800));
                        if (done || !win || win.isDestroyed()) return;
                        try {
                            await win.webContents.executeJavaScript('window.scrollBy(0, 900);');
                        } catch (_) {}
                        await new Promise((r) => setTimeout(r, 1400));
                        if (done || !win || win.isDestroyed()) return;

                        const domRes = await win.webContents.executeJavaScript(`
                            (function () {
                                try {
                                    var title = String(document.title || '');
                                    var bodyText = (document.body && document.body.innerText) || '';
                                    if (
                                        document.getElementById('captcha_container') ||
                                        document.getElementById('captcha-config') ||
                                        /security check/i.test(title) ||
                                        /verify to continue|drag the slider|xác minh để tiếp tục/i.test(bodyText.slice(0, 1200))
                                    ) {
                                        return { blocked: true };
                                    }

                                    // Ép về thuần JSON để tránh lỗi structured clone khi trả qua IPC Electron
                                    var safeCloneJson = function (val) {
                                        try {
                                            var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
                                            var s = JSON.stringify(val, function (_k, v) {
                                                if (typeof v === 'function' || typeof v === 'symbol') return undefined;
                                                if (v && typeof v === 'object') {
                                                    if (typeof Node !== 'undefined' && v instanceof Node) return undefined;
                                                    if (seen) {
                                                        if (seen.has(v)) return undefined;
                                                        seen.add(v);
                                                    }
                                                }
                                                return v;
                                            });
                                            return s && s.length > 2 ? JSON.parse(s) : null;
                                        } catch (_) {
                                            return null;
                                        }
                                    };

                                    var jsonPayloads = [];
                                    var scriptIds = ['__UNIVERSAL_DATA_FOR_REHYDRATION__', '__NEXT_DATA__', 'SIGI_STATE', 'RENDER_DATA', '__MODERN_ROUTER_DATA__', '__INITIAL_DATA__'];
                                    for (var si = 0; si < scriptIds.length; si++) {
                                        var el = document.getElementById(scriptIds[si]);
                                        if (el && el.textContent && el.textContent.length > 20) {
                                            try { jsonPayloads.push(JSON.parse(el.textContent)); } catch (_) {}
                                        }
                                    }
                                    var ldNodes = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                                    for (var li = 0; li < ldNodes.length; li++) {
                                        try { jsonPayloads.push(JSON.parse(ldNodes[li].textContent || '{}')); } catch (_) {}
                                    }
                                    var globalNames = ['_ROUTER_DATA', '__MODERN_ROUTER_DATA__', '__INIT_PROPS__', '__INITIAL_STATE__', '__INITIAL_DATA__', '__SSR_DATA__', '__PRELOADED_STATE__'];
                                    for (var gi = 0; gi < globalNames.length; gi++) {
                                        try {
                                            if (window[globalNames[gi]] && typeof window[globalNames[gi]] === 'object') {
                                                var cloned = safeCloneJson(window[globalNames[gi]]);
                                                if (cloned) jsonPayloads.push(cloned);
                                            }
                                        } catch (_) {}
                                    }
                                    // Quét thêm inline script có chứa desc_detail / product_base / sale_props / specifications
                                    var inlineScripts = Array.from(document.querySelectorAll('script:not([src])'));
                                    for (var is = 0; is < inlineScripts.length && jsonPayloads.length < 16; is++) {
                                        var stxt = inlineScripts[is].textContent || '';
                                        if (stxt.length < 400 || stxt.length > 2500000) continue;
                                        if (!/(?:desc_detail|product_base|sale_props|specifications|product_info)/i.test(stxt)) continue;
                                        var trimmedScript = stxt.trim();
                                        if (trimmedScript.startsWith('{') && trimmedScript.endsWith('}')) {
                                            try { jsonPayloads.push(JSON.parse(trimmedScript)); } catch (_) {}
                                        } else {
                                            var eqIdx = trimmedScript.indexOf('{');
                                            var lastBrace = trimmedScript.lastIndexOf('}');
                                            if (eqIdx > 0 && lastBrace > eqIdx) {
                                                try { jsonPayloads.push(JSON.parse(trimmedScript.slice(eqIdx, lastBrace + 1))); } catch (_) {}
                                            }
                                        }
                                    }

                                    // Tránh lấy nhầm ảnh review/gợi ý bên dưới
                                    var imgs = [];
                                    var allImgs = Array.from(document.querySelectorAll('img'));
                                    for (var i = 0; i < allImgs.length; i++) {
                                        var im = allImgs[i];
                                        if (im.closest && im.closest('[class*="review" i], [class*="comment" i], [class*="recommend" i], [class*="similar" i], [class*="related" i], footer, header')) continue;
                                        var rect = im.getBoundingClientRect();
                                        if ((im.naturalWidth && im.naturalWidth < 80) || (rect.width > 0 && rect.width < 40)) continue;
                                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                                        if (src && /(?:ibyteimg\\.com|oecstatic\\.com|tiktokcdn)/i.test(src)) {
                                            imgs.push(src);
                                        }
                                    }

                                    var priceText = '';
                                    var origPriceText = '';
                                    var priceMatches = bodyText.slice(0, 2500).match(/(?:₫|đ|VND)\\s*[\\d.,]+|[\\d.,]+\\s*(?:₫|đ|VND)/gi) || [];
                                    if (priceMatches.length > 0) priceText = priceMatches[0];
                                    if (priceMatches.length > 1) origPriceText = priceMatches[1];

                                    var soldMatch = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                                    var soldText = soldMatch ? (soldMatch[1] || soldMatch[2] || '') : '';

                                    var h1 = document.querySelector('h1');
                                    var domTitle = h1 ? String(h1.innerText || '').trim() : '';

                                    // Đọc tên shop từ DOM
                                    var domShopName = '';
                                    var shopEls = Array.from(document.querySelectorAll('a[href*="/shop/"], [data-e2e*="shop-name"], [data-e2e*="seller-name"], a[href*="/@"]'));
                                    for (var sei = 0; sei < shopEls.length && !domShopName; sei++) {
                                        var sTxt = String(shopEls[sei].innerText || '').trim().split('\\n')[0].trim();
                                        if (sTxt && sTxt.length >= 2 && sTxt.length < 90 && !/visit|ghé thăm|xem shop|xem cửa hàng|view shop|follow|theo dõi|đăng nhập|log in/i.test(sTxt)) {
                                            domShopName = sTxt;
                                        }
                                    }
                                    if (!domShopName && bodyText) {
                                        var bLines = bodyText.split('\\n').map(function (l) { return l.trim(); }).filter(Boolean);
                                        for (var bli = 1; bli < bLines.length && !domShopName; bli++) {
                                            if (/^(?:Ghé thăm cửa hàng|Xem cửa hàng|Visit store|Visit shop)$/i.test(bLines[bli])) {
                                                for (var back = 1; back <= 3 && bli - back >= 0; back++) {
                                                    var cand = bLines[bli - back];
                                                    if (cand.length >= 2 && cand.length < 85 && !/^(?:[\\d.,\\s★%]+|đã bán|sold|đánh giá|reviews?|sản phẩm|products?|tỷ lệ|phản hồi|người theo dõi|followers?)/i.test(cand)) {
                                                        domShopName = cand;
                                                        break;
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    // Đọc thông số, phân loại & mô tả sản phẩm từ DOM (cả tiếng Việt lẫn tiếng Anh)
                                    var domAttrs = [];
                                    var domAttrSet = {};
                                    var pushDomAttr = function (k, v) {
                                        var kk = String(k || '').trim().replace(/[:：]$/, '').trim();
                                        var vv = String(v || '').trim();
                                        if (!kk || !vv || kk.length > 60 || vv.length > 260) return;
                                        if (/^(?:xem thêm|thu gọn|view more|show less|mua ngay|thêm vào giỏ)/i.test(kk)) return;
                                        if (!domAttrSet[kk.toLowerCase()]) {
                                            domAttrSet[kk.toLowerCase()] = true;
                                            domAttrs.push({ name: kk, value: vv });
                                        }
                                    };
                                    var domVariations = [];
                                    var domDesc = '';

                                    var findSectionContainer = function (el, minLen) {
                                        if (el.nextElementSibling && String(el.nextElementSibling.innerText || '').trim().length >= minLen) {
                                            return el.nextElementSibling;
                                        }
                                        var cur = el.parentElement;
                                        for (var up = 0; up < 4 && cur; up++) {
                                            var len = String(cur.innerText || '').trim().length;
                                            if (len >= minLen && len < 20000) return cur;
                                            cur = cur.parentElement;
                                        }
                                        return cur;
                                    };

                                    // 1. Quét theo các tiêu đề mục trên trang TikTok Shop
                                    var headEls = Array.from(document.querySelectorAll('h2, h3, h4, h5, div, span, p'));
                                    for (var hi = 0; hi < headEls.length; hi++) {
                                        var hel = headEls[hi];
                                        if (hel.children && hel.children.length > 2) continue;
                                        var ht = String(hel.innerText || '').trim();
                                        if (!ht || ht.length > 70) continue;
                                        if (/^(?:chi tiết sản phẩm|thông số kỹ thuật|thông số sản phẩm|thông số|đặc điểm kỹ thuật|chi tiết|product details|specifications|key attributes|details)$/i.test(ht) && domAttrs.length === 0) {
                                            var sec = findSectionContainer(hel, 35);
                                            if (sec) {
                                                var rows = Array.from(sec.querySelectorAll('tr, li, dl > div, div')).filter(function (r) {
                                                    return r.children && r.children.length === 2 && String(r.innerText || '').length < 300;
                                                });
                                                for (var ri = 0; ri < rows.length; ri++) {
                                                    pushDomAttr(rows[ri].children[0].innerText, rows[ri].children[1].innerText);
                                                }
                                            }
                                        } else if (/^(?:giới thiệu về sản phẩm này|giới thiệu sản phẩm|mô tả sản phẩm|thông tin sản phẩm|thông tin chi tiết|mô tả|about this product|product description|description)$/i.test(ht) && !domDesc) {
                                            var secD = findSectionContainer(hel, 60);
                                            if (secD) {
                                                var rawD = String(secD.innerText || '')
                                                    .replace(new RegExp('^' + ht.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&') + '\\\\s*', 'i'), '')
                                                    .replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n')
                                                    .trim();
                                                if (rawD.length > 25 && rawD.length < 15000) domDesc = rawD;
                                            }
                                        } else if (/^(?:màu sắc|màu|kích cỡ|kích thước|phân loại|phiên bản|dung lượng|loại|kiểu|mẫu|color|colour|size|style|model|option|variant)(?:\\s*[:：].*)?$/i.test(ht)) {
                                            var varName = ht.split(/[:：]/)[0].trim();
                                            var vSec = findSectionContainer(hel, 20);
                                            if (vSec && !domVariations.some(function (x) { return x.name.toLowerCase() === varName.toLowerCase(); })) {
                                                var optBtns = Array.from(vSec.querySelectorAll('button, [role="radio"], [role="option"], li, span'))
                                                    .map(function (b) { return String(b.innerText || '').trim(); })
                                                    .filter(function (t) { return t && t.length <= 60 && t.toLowerCase() !== varName.toLowerCase() && t !== ht && !/mua ngay|thêm vào giỏ|xem thêm/i.test(t); });
                                                var uniqOpts = Array.from(new Set(optBtns)).slice(0, 20);
                                                if (uniqOpts.length >= 2) {
                                                    domVariations.push({ name: varName, options: uniqOpts });
                                                }
                                            }
                                        }
                                    }

                                    // 2. Fallback cắt đoạn mô tả trực tiếp từ bodyText giữa tiêu đề Mô tả và mục Đánh giá/Gợi ý
                                    if (!domDesc && bodyText) {
                                        var startRe = /(?:^|\\n)(?:Giới thiệu về sản phẩm này|About this product|Mô tả sản phẩm|Product description|Thông tin sản phẩm|Chi tiết sản phẩm|Product details|Mô tả|Description)\\s*(?:\\n|$)/i;
                                        var smIdx = bodyText.search(startRe);
                                        if (smIdx >= 0) {
                                            var sub = bodyText.slice(smIdx).replace(startRe, '').trim();
                                            var stopRe = /\\n(?:Đánh giá của khách hàng|Đánh giá sản phẩm|Customer reviews|Reviews\\s*\\(|Có thể bạn cũng thích|Sản phẩm tương tự|You may also like|Similar products|More from this shop|Đề xuất cho bạn|Sản phẩm khác của shop)/i;
                                            var stIdx = sub.search(stopRe);
                                            if (stIdx > 20) sub = sub.slice(0, stIdx);
                                            sub = sub.replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n').trim();
                                            if (sub.length > 25) domDesc = sub.slice(0, 8000);
                                        }
                                    }

                                    // Trích thêm các cặp "Tên thuộc tính: Giá trị" từ đoạn domDesc nếu chưa có domAttrs
                                    if (domDesc && domAttrs.length === 0) {
                                        var descLines = domDesc.split('\\n');
                                        for (var dl = 0; dl < descLines.length && domAttrs.length < 15; dl++) {
                                            var line = descLines[dl].trim();
                                            var kv = line.match(/^([^:：\\n]{2,40})[:：]\\s*(.{1,160})$/);
                                            if (kv && !/^https?/i.test(kv[1])) {
                                                pushDomAttr(kv[1], kv[2]);
                                            }
                                        }
                                    }

                                    return {
                                        blocked: false,
                                        jsonPayloads: jsonPayloads,
                                        images: imgs,
                                        priceText: priceText,
                                        origPriceText: origPriceText,
                                        soldText: soldText,
                                        domTitle: domTitle,
                                        domShopName: domShopName,
                                        domAttrs: domAttrs,
                                        domVariations: domVariations,
                                        domDesc: domDesc,
                                    };
                                } catch (e) {
                                    return { blocked: false, images: [] };
                                }
                            })();
                        `);

                        if (domRes?.blocked) {
                            blocked = true;
                        } else if (domRes) {
                            if (Array.isArray(domRes.jsonPayloads)) {
                                for (const jp of domRes.jsonPayloads) collectTiktokDetailFromJson(jp, 0);
                            }
                            if (Array.isArray(domRes.images)) {
                                for (const u of domRes.images) addImage(u);
                            }
                            if (!price && domRes.priceText) {
                                price = parseVndPrice(domRes.priceText);
                            }
                            if (!originalPrice && domRes.origPriceText) {
                                const op = parseVndPrice(domRes.origPriceText);
                                if (op > price) originalPrice = op;
                            }
                            if (!sales && domRes.soldText) {
                                sales = parseSalesCount(domRes.soldText);
                            }
                            if (!shopName && domRes.domShopName) {
                                shopName = domRes.domShopName;
                            }
                            if (Array.isArray(domRes.domAttrs)) {
                                for (const a of domRes.domAttrs) addAttribute(a?.name, a?.value);
                            }
                            if (Array.isArray(domRes.domVariations) && variationsList.length === 0) {
                                for (const v of domRes.domVariations) {
                                    if (v?.name && Array.isArray(v.options) && v.options.length > 0 && !variationsList.some((x) => x.name === v.name)) {
                                        variationsList.push({ name: v.name, options: v.options });
                                    }
                                }
                            }
                            if (typeof domRes.domDesc === 'string' && domRes.domDesc.trim().length > descriptionText.length) {
                                descriptionText = domRes.domDesc.trim();
                            }
                            if (domRes.domTitle && domRes.domTitle.length > resolvedName.length && domRes.domTitle.length < 400) {
                                resolvedName = domRes.domTitle;
                            }
                        }
                    } catch (_) {}
                    clearTimeout(hardTimer);
                    finish();
                });

                win.webContents.on('did-fail-load', () => {
                    clearTimeout(hardTimer);
                    finish();
                });

                win.loadURL(productUrl).catch(() => {
                    clearTimeout(hardTimer);
                    finish();
                });
            } catch (_) {
                clearTimeout(hardTimer);
                finish();
            }
        });
    }

    const finalImages = Array.from(canonicalMap.values()).slice(0, 30);
    let localFolderPath = '';
    let localFiles = [];
    if (finalImages.length > 0) {
        try {
            const saveRes = await saveShopeeProductImagesToDisk({
                productName: resolvedName || productName,
                itemId: cleanItemId,
                shopId: 'tiktok',
                offerId,
                images: finalImages,
            });
            if (saveRes?.success) {
                localFolderPath = saveRes.folderPath || '';
                localFiles = saveRes.files || [];
            }
        } catch (_) {}
    }

    return {
        success: true,
        images: finalImages,
        localFolderPath,
        localFiles,
        product_name: resolvedName,
        shop_name: shopName,
        price,
        original_price: originalPrice,
        sales,
        rating_star: ratingStar,
        attributes: Array.from(attrMap.values()).slice(0, 40),
        variations: variationsList.slice(0, 10),
        description: descriptionText.slice(0, 8000),
        blocked,
        productUrl,
    };
});

// Tạo link tiếp thị liên kết Shopee Affiliate thật (dạng https://s.shopee.vn/...) theo 2 tầng:
// 1) Shopee Affiliate Open API (open-api.affiliate.shopee.vn/graphql - generateShortLink) nếu đã cấu hình App ID + Secret
// 2) Shopee Affiliate Web Portal GraphQL (affiliate.shopee.vn/api/v3/gql?q=batchCustomLink) dùng phiên đăng nhập persist:gemini-webview hoặc Cookie cấu hình
ipcMain.handle('generate-shopee-affiliate-links', async (_event, payload) => {
    const nodeCrypto = require('crypto');
    const {
        items = [],
        appId = '',
        secret = '',
        subId = '',
        cookie = '',
    } = payload || {};

    const cleanAppId = String(appId || '').trim();
    const cleanSecret = String(secret || '').trim();
    const cleanSubId = String(subId || '').trim().slice(0, 64);
    const manualCookie = String(cookie || '').trim();

    const isRealAffiliateUrl = (raw) => {
        const s = String(raw || '').trim().toLowerCase();
        if (!s || !/^https?:\/\//.test(s)) return false;
        return (
            s.includes('s.shopee.vn/') ||
            s.includes('shope.ee/') ||
            s.includes('shp.ee/') ||
            s.includes('utm_source=an_') ||
            s.includes('utm_medium=affiliates') ||
            s.includes('mmp_pid=an_')
        );
    };

    const normalizeOriginUrl = (it) => {
        if (!it || typeof it !== 'object') return '';
        const shopId = String(it.shop_id || it.shopId || '').trim();
        const itemId = String(it.item_id || it.itemId || '').trim();
        if (shopId && itemId) {
            return `https://shopee.vn/product/${shopId}/${itemId}`;
        }
        const raw = String(it.origin_url || it.product_link || it.productLink || '').trim();
        if (/^https?:\/\/(?:www\.)?shopee\.vn\//i.test(raw)) {
            return raw;
        }
        return raw;
    };

    const normalizedItems = (Array.isArray(items) ? items : [])
        .map((it) => {
            const originUrl = normalizeOriginUrl(it);
            const id = String(it?._id || it?.id || '').trim();
            const item_id = String(it?.item_id || it?.itemId || '').trim();
            const shop_id = String(it?.shop_id || it?.shopId || '').trim();
            return { id, item_id, shop_id, originUrl };
        })
        .filter((it) => !!it.originUrl);

    if (normalizedItems.length === 0) {
        return { success: false, links: [], error: 'Không có đường dẫn sản phẩm Shopee hợp lệ để tạo link Affiliate.' };
    }

    const resultMap = new Map();
    const recordLink = (it, shortLink, longLink, source) => {
        const cleanShort = isRealAffiliateUrl(shortLink) ? String(shortLink).trim() : '';
        const cleanLong = isRealAffiliateUrl(longLink) ? String(longLink).trim() : '';
        const finalOffer = cleanShort || cleanLong;
        if (!finalOffer) return false;
        const key = it.id || (it.shop_id && it.item_id ? `offer_${it.shop_id}_${it.item_id}` : it.item_id || it.originUrl);
        resultMap.set(key, {
            id: it.id || key,
            item_id: it.item_id,
            shop_id: it.shop_id,
            originUrl: it.originUrl,
            short_link: cleanShort,
            offer_link: finalOffer,
            long_link: cleanLong,
            source,
        });
        return true;
    };

    let lastError = '';
    let needLogin = false;

    // Tầng 1: Shopee Affiliate Open API chính thức (nếu người dùng đã điền App ID + Secret)
    if (cleanAppId && cleanSecret) {
        const subIds = cleanSubId ? [cleanSubId] : [];
        for (const it of normalizedItems) {
            try {
                const bodyObj = {
                    query: 'mutation generateShortLink($input: ShortLinkInput!) { generateShortLink(input: $input) { shortLink } }',
                    variables: {
                        input: subIds.length > 0 ? { originUrl: it.originUrl, subIds } : { originUrl: it.originUrl },
                    },
                };
                const payloadStr = JSON.stringify(bodyObj);
                const ts = Math.floor(Date.now() / 1000);
                const sig = nodeCrypto
                    .createHash('sha256')
                    .update(`${cleanAppId}${ts}${payloadStr}${cleanSecret}`)
                    .digest('hex');

                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 9000);
                const resp = await fetch('https://open-api.affiliate.shopee.vn/graphql', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `SHA256 Credential=${cleanAppId}, Timestamp=${ts}, Signature=${sig}`,
                    },
                    body: payloadStr,
                    signal: controller.signal,
                });
                clearTimeout(timer);
                if (resp.ok) {
                    const data = await resp.json();
                    const sl = data?.data?.generateShortLink?.shortLink || '';
                    if (sl && recordLink(it, sl, '', 'open_api')) {
                        continue;
                    }
                    if (Array.isArray(data?.errors) && data.errors.length > 0) {
                        lastError = data.errors[0]?.message || 'Shopee Open API trả về lỗi.';
                    }
                } else {
                    lastError = `Shopee Open API HTTP ${resp.status}`;
                }
            } catch (e) {
                lastError = e?.message || 'Lỗi kết nối Shopee Open API.';
            }
        }
    }

    // Tầng 2: Shopee Affiliate Web Portal Internal GraphQL (batchCustomLink) bằng phiên Web Tools (persist:gemini-webview) hoặc Cookie cấu hình
    const remainingItems = normalizedItems.filter((it) => {
        const key = it.id || (it.shop_id && it.item_id ? `offer_${it.shop_id}_${it.item_id}` : it.item_id || it.originUrl);
        return !resultMap.has(key);
    });

    if (remainingItems.length > 0) {
        const sess = session.fromPartition('persist:gemini-webview');
        let csrfToken = '';
        let hasSessionAuthCookie = false;

        if (manualCookie) {
            const mCsrf = manualCookie.match(/(?:^|;\s*)(?:csrftoken|SPC_CSRF_TOKEN)=([^;\s]+)/i);
            if (mCsrf && mCsrf[1]) csrfToken = mCsrf[1].trim();
            hasSessionAuthCookie = /(?:SPC_EC|SPC_ST|SPC_U)=/i.test(manualCookie);
        }

        if (!csrfToken || !hasSessionAuthCookie) {
            try {
                const cookies = await sess.cookies.get({ domain: 'shopee.vn' });
                for (const c of cookies || []) {
                    const name = String(c?.name || '');
                    if (!csrfToken && (name === 'csrftoken' || name === 'SPC_CSRF_TOKEN')) {
                        csrfToken = String(c.value || '').trim();
                    }
                    if (name === 'SPC_EC' || name === 'SPC_ST' || name === 'SPC_U') {
                        hasSessionAuthCookie = true;
                    }
                }
            } catch (_) {}
        }

        const buildPayloads = (batch) => [
            {
                operationName: 'batchGetCustomLink',
                query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                variables: {
                    linkParams: batch.map((it) => ({
                        originalLink: it.originUrl,
                        advancedLinkParams: cleanSubId ? { subId1: cleanSubId } : {},
                    })),
                    sourceCaller: 'CUSTOM_LINK_CALLER',
                },
            },
            {
                operationName: 'batchGetCustomLink',
                query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                variables: {
                    linkParams: batch.map((it) =>
                        cleanSubId ? { originalLink: it.originUrl, subId1: cleanSubId } : { originalLink: it.originUrl },
                    ),
                    sourceCaller: 'DEFAULT',
                },
            },
            {
                operationName: 'batchGetCustomLink',
                query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                variables: {
                    linkParams: batch.map((it) =>
                        cleanSubId ? { longLink: it.originUrl, subId1: cleanSubId } : { longLink: it.originUrl },
                    ),
                    sourceCaller: 'DEFAULT',
                },
            },
        ];

        const callPortalBatch = async (batch, useManualCookie) => {
            const headers = {
                'Content-Type': 'application/json; charset=UTF-8',
                Accept: 'application/json, text/plain, */*',
                'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
                Origin: 'https://affiliate.shopee.vn',
                Referer: 'https://affiliate.shopee.vn/offer/custom_link',
                'affiliate-program-type': '1',
                ...(csrfToken ? { 'csrf-token': csrfToken, 'x-csrftoken': csrfToken } : {}),
                ...(useManualCookie && manualCookie ? { Cookie: manualCookie } : {}),
            };
            const variants = buildPayloads(batch);
            for (const bodyObj of variants) {
                try {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), 10000);
                    const fetcher = useManualCookie && manualCookie ? fetch : sess.fetch.bind(sess);
                    const resp = await fetcher('https://affiliate.shopee.vn/api/v3/gql?q=batchCustomLink', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(bodyObj),
                        signal: controller.signal,
                    });
                    clearTimeout(timer);

                    if (resp.status === 401 || resp.status === 403) {
                        needLogin = true;
                        lastError = `Phiên đăng nhập affiliate.shopee.vn chưa hợp lệ hoặc đã hết hạn (HTTP ${resp.status}).`;
                        return false;
                    }
                    if (!resp.ok) {
                        lastError = `affiliate.shopee.vn trả về HTTP ${resp.status}`;
                        continue;
                    }
                    const ct = String(resp.headers.get('content-type') || '');
                    if (!ct.includes('json')) {
                        needLogin = true;
                        lastError = 'Phiên đăng nhập affiliate.shopee.vn đã hết hạn (chuyển hướng đăng nhập).';
                        return false;
                    }
                    const json = await resp.json();
                    const arr = json?.data?.batchCustomLink;
                    if (Array.isArray(arr) && arr.length > 0) {
                        let anyOk = false;
                        for (let i = 0; i < Math.min(batch.length, arr.length); i++) {
                            const row = arr[i];
                            if (row && (row.shortLink || row.longLink)) {
                                if (recordLink(batch[i], row.shortLink, row.longLink, useManualCookie ? 'portal_cookie' : 'portal_session')) {
                                    anyOk = true;
                                }
                            } else if (row && row.failCode) {
                                lastError = `Shopee batchCustomLink failCode=${row.failCode}`;
                            }
                        }
                        if (anyOk) return true;
                    }
                    if (Array.isArray(json?.errors) && json.errors.length > 0) {
                        const msg = String(json.errors[0]?.message || '');
                        lastError = msg || 'Lỗi GraphQL affiliate.shopee.vn';
                        if (/unauth|login|forbidden|permission|not\s+affiliate|token/i.test(msg)) {
                            needLogin = true;
                            return false;
                        }
                    }
                } catch (e) {
                    lastError = e?.message || 'Lỗi kết nối affiliate.shopee.vn';
                }
            }
            return false;
        };

        const BATCH_SIZE = 25;
        for (let i = 0; i < remainingItems.length; i += BATCH_SIZE) {
            const slice = remainingItems.slice(i, i + BATCH_SIZE);
            // Ưu tiên phiên đăng nhập Web Tools (persist:gemini-webview) trước, dự phòng Cookie dán tay
            let ok = await callPortalBatch(slice, false);
            if (!ok && manualCookie) {
                ok = await callPortalBatch(slice, true);
            }
            if (!ok && !hasSessionAuthCookie && !manualCookie) {
                needLogin = true;
                break;
            }
        }
    }

    const links = Array.from(resultMap.values());
    return {
        success: links.length > 0,
        links,
        generatedCount: links.length,
        requestedCount: normalizedItems.length,
        needLogin: links.length === 0 ? needLogin : false,
        error: links.length > 0 ? '' : (lastError || 'Chưa tạo được link Affiliate Shopee (s.shopee.vn).'),
    };
});

// Tải tạm tệp âm thanh / video tham chiếu lên kho lưu trữ HTTPS tự hủy (dành cho audio_url / video_url khi cdn1.type.vn chỉ nhận ảnh)
ipcMain.handle('upload-temp-media', async (_event, payload) => {
    try {
        const { base64, mimeType, filename } = payload || {};
        if (!base64) return { success: false, error: 'Empty base64' };
        const cleanB64 = String(base64).replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        const buf = Buffer.from(cleanB64, 'base64');
        const mimeStr = String(mimeType || 'audio/wav');
        const safeName = String(filename || `media_${Date.now()}.wav`);

        // Ưu tiên 1: uguu.se (trả thẳng link HTTPS tĩnh, tốc độ cao, tự xóa sau 3h)
        try {
            const fd1 = new FormData();
            fd1.append('files[]', new Blob([buf], { type: mimeStr }), safeName);
            const r1 = await fetch('https://uguu.se/upload', { method: 'POST', body: fd1 });
            if (r1.ok) {
                const j1 = await r1.json();
                const u1 = j1?.files?.[0]?.url;
                if (u1 && String(u1).startsWith('https://')) {
                    return { success: true, url: String(u1) };
                }
            }
        } catch (_e1) {
            // Chuyển sang máy chủ dự phòng
        }

        // Ưu tiên 2: litterbox.catbox.moe (trả thẳng link HTTPS tĩnh, tự xóa sau 1h)
        try {
            const fd2 = new FormData();
            fd2.append('reqtype', 'fileupload');
            fd2.append('time', '1h');
            fd2.append('fileToUpload', new Blob([buf], { type: mimeStr }), safeName);
            const r2 = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
                method: 'POST',
                body: fd2
            });
            if (r2.ok) {
                const txt2 = (await r2.text()).trim();
                if (txt2.startsWith('https://')) {
                    return { success: true, url: txt2 };
                }
            }
        } catch (_e2) {
            // Bỏ qua
        }

        return { success: false, error: 'All temporary HTTPS upload mirrors unreachable' };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

async function materializeAvatarMediaToFile(source, destPath) {
    if (!source) throw new Error('Empty media source');
    const s = String(source).trim();
    if (!s) throw new Error('Empty media source');

    if (s.startsWith('data:')) {
        const commaIdx = s.indexOf(',');
        const pure = commaIdx >= 0 ? s.slice(commaIdx + 1) : s;
        fs.writeFileSync(destPath, Buffer.from(pure.replace(/\s+/g, ''), 'base64'));
        return destPath;
    }

    if (s.startsWith('http://') || s.startsWith('https://')) {
        const resp = await fetch(s);
        if (!resp.ok) throw new Error(`HTTP ${resp.status} downloading ${s}`);
        const buf = Buffer.from(await resp.arrayBuffer());
        fs.writeFileSync(destPath, buf);
        return destPath;
    }

    const looksLocal =
        s.startsWith('file://') ||
        s.startsWith('media://') ||
        s.startsWith('mediacors://') ||
        s.startsWith('unsafe:') ||
        /^[a-zA-Z]:[\\/]/.test(s) ||
        (s.startsWith('/') && s.length < 1024 && !s.includes(' ' + ' ') && /\.[a-zA-Z0-9]{2,5}(\?.*)?$/.test(s));

    if (looksLocal) {
        let clean = s
            .replace(/^unsafe:/i, '')
            .replace(/^media:\/{2,3}/i, '/')
            .replace(/^mediacors:\/{2,3}/i, '/')
            .replace(/^file:\/{2,3}/i, '/');
        try {
            clean = decodeURIComponent(clean.split('?')[0].split('#')[0]);
        } catch (_e) {
            clean = clean.split('?')[0].split('#')[0];
        }
        if (clean.startsWith('//')) clean = clean.replace(/^\/+/, '/');
        if (process.platform === 'win32' && clean.startsWith('/') && /^\/[a-zA-Z]:/.test(clean)) {
            clean = clean.slice(1);
        }
        if (fs.existsSync(clean)) {
            fs.copyFileSync(clean, destPath);
            return destPath;
        }
        throw new Error(`Local media file not found: ${clean}`);
    }

    // Raw base64 without data: prefix
    fs.writeFileSync(destPath, Buffer.from(s.replace(/\s+/g, ''), 'base64'));
    return destPath;
}

ipcMain.handle('probe-and-extract-frame', async (_event, payload) => {
    const tempDir = path.join(app.getPath('temp'), `aitype_probe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
        fs.mkdirSync(tempDir, { recursive: true });
        const { videoSource, timeSec } = payload || {};
        const tmpVid = path.join(tempDir, 'segment.mp4');
        await materializeAvatarMediaToFile(videoSource, tmpVid);

        const meta = await probeMediaInfoFFmpeg(tmpVid);
        const dur = meta.duration || 0;
        const seekSec =
            typeof timeSec === 'number' && timeSec > 0 && dur > 0
                ? Math.max(0, Math.min(Math.max(0, dur - 0.04), timeSec))
                : Math.max(0, dur - 0.05);

        const outPng = path.join(tempDir, 'frame.png');
        try {
            await runAvatarFFmpeg(['-y', '-ss', seekSec.toFixed(3), '-i', tmpVid, '-frames:v', '1', '-q:v', '2', outPng], tempDir);
        } catch (_e1) {
            // Fallback below
        }

        if (!fs.existsSync(outPng)) {
            try {
                await runAvatarFFmpeg(['-y', '-sseof', '-0.1', '-i', tmpVid, '-update', '1', '-q:v', '2', outPng], tempDir);
            } catch (_e2) {
                await runAvatarFFmpeg(['-y', '-i', tmpVid, '-frames:v', '1', '-q:v', '2', outPng], tempDir);
            }
        }

        if (!fs.existsSync(outPng)) {
            return { success: false, duration: dur, error: 'Failed to extract frame PNG' };
        }

        const frameB64 = fs.readFileSync(outPng, 'base64');
        return {
            success: true,
            duration: dur,
            width: meta.width,
            height: meta.height,
            frameDataUri: `data:image/png;base64,${frameB64}`
        };
    } catch (err) {
        return { success: false, error: err.message };
    } finally {
        try {
            if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
        } catch (_cleanupErr) {}
    }
});

ipcMain.handle('compose-avatar-video', async (_event, payload) => {
    const workspaceDir = path.join(app.getPath('temp'), `aitype_avatar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
        fs.mkdirSync(workspaceDir, { recursive: true });
        const { segments, audioSources, targetDurationSec } = payload || {};
        if (!Array.isArray(segments) || segments.length === 0) {
            return { success: false, error: 'Empty video segments for compose-avatar-video' };
        }

        // 1. Chuẩn bị tệp âm thanh gốc (master_audio.wav) giữ nguyên 100% nội dung và chất lượng thoại của người dùng
        let hasMasterAudio = false;
        let exactAudioDur = Number(targetDurationSec) || 0;
        if (Array.isArray(audioSources) && audioSources.length > 0) {
            const normAudList = [];
            for (let aIdx = 0; aIdx < audioSources.length; aIdx++) {
                const rawSrc = audioSources[aIdx];
                if (!rawSrc) continue;
                const guessExt = String(rawSrc).toLowerCase().includes('wav') ? '.wav' : '.mp3';
                const rawAudFile = `raw_aud_${aIdx}${guessExt}`;
                const normAudFile = `norm_aud_${aIdx}.wav`;
                try {
                    await materializeAvatarMediaToFile(rawSrc, path.join(workspaceDir, rawAudFile));
                    await runAvatarFFmpeg(['-y', '-i', rawAudFile, '-ar', '44100', '-ac', '2', normAudFile], workspaceDir);
                    if (fs.existsSync(path.join(workspaceDir, normAudFile))) {
                        normAudList.push(normAudFile);
                    }
                } catch (audErr) {
                    console.warn('[compose-avatar-video] Skip invalid audio source:', audErr.message);
                }
            }

            if (normAudList.length === 1) {
                fs.copyFileSync(path.join(workspaceDir, normAudList[0]), path.join(workspaceDir, 'master_audio.wav'));
                hasMasterAudio = true;
            } else if (normAudList.length > 1) {
                const audConcatTxt = 'ffconcat version 1.0\n' + normAudList.map((f) => `file '${f}'`).join('\n') + '\n';
                fs.writeFileSync(path.join(workspaceDir, 'audios.txt'), audConcatTxt, 'utf-8');
                await runAvatarFFmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', 'audios.txt', '-ar', '44100', '-ac', '2', 'master_audio.wav'], workspaceDir);
                hasMasterAudio = fs.existsSync(path.join(workspaceDir, 'master_audio.wav'));
            }

            if (hasMasterAudio) {
                const audMeta = await probeMediaInfoFFmpeg(path.join(workspaceDir, 'master_audio.wav'));
                if (audMeta.duration > 0) {
                    exactAudioDur = audMeta.duration;
                }
            }
        }

        // 2. Tải & chuẩn hóa toàn bộ các phân đoạn video về cùng kích thước, FPS (24fps) và cắt chính xác theo nhịp nghỉ
        const rawSegMetas = [];
        for (let k = 0; k < segments.length; k++) {
            const seg = segments[k];
            const src = seg?.videoSource || seg?.videoBase64 || seg?.videoUrl || seg;
            const rawName = `raw_seg_${k}.mp4`;
            await materializeAvatarMediaToFile(src, path.join(workspaceDir, rawName));
            const meta = await probeMediaInfoFFmpeg(path.join(workspaceDir, rawName));
            rawSegMetas.push({
                rawName,
                duration: meta.duration || 0,
                width: meta.width || 0,
                height: meta.height || 0,
                trimDuration: Number(seg?.trimDuration) || 0
            });
        }

        let targetW = rawSegMetas[0].width || 720;
        let targetH = rawSegMetas[0].height || 1280;
        targetW = Math.max(2, Math.floor(targetW / 2) * 2);
        targetH = Math.max(2, Math.floor(targetH / 2) * 2);

        const normSegNames = [];
        let accumulatedDur = 0;

        for (let k = 0; k < rawSegMetas.length; k++) {
            const info = rawSegMetas[k];
            const isLast = k === rawSegMetas.length - 1;
            const normName = `norm_seg_${k}.mp4`;
            let clipDur = info.duration > 0 ? info.duration : (info.trimDuration > 0 ? info.trimDuration : 5);

            if (!isLast && info.trimDuration > 0) {
                clipDur = Math.min(clipDur, info.trimDuration);
            } else if (isLast && exactAudioDur > 0) {
                const neededLast = Math.max(0.2, exactAudioDur - accumulatedDur);
                clipDur = neededLast;
            }

            let vf = `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
            if (info.duration > 0 && clipDur > info.duration + 0.04) {
                const padExtra = (clipDur - info.duration + 0.15).toFixed(3);
                vf += `,tpad=stop_mode=clone:stop_duration=${padExtra}`;
            }

            const normArgs = [
                '-y',
                '-i', info.rawName,
                '-t', clipDur.toFixed(3),
                '-r', '24',
                '-vf', vf,
                ...(hasMasterAudio ? ['-an'] : ['-c:a', 'aac', '-b:a', '192k']),
                '-c:v', 'libx264',
                '-profile:v', 'high',
                '-preset', 'fast',
                '-crf', '20',
                '-pix_fmt', 'yuv420p',
                normName
            ];
            await runAvatarFFmpeg(normArgs, workspaceDir);
            normSegNames.push(normName);
            accumulatedDur += clipDur;
        }

        // 3. Ghép liền mạch luồng hình ảnh
        let visualMergedName = normSegNames[0];
        if (normSegNames.length > 1) {
            visualMergedName = 'concat_visual.mp4';
            const concatTxt = 'ffconcat version 1.0\n' + normSegNames.map((f) => `file '${f}'`).join('\n') + '\n';
            fs.writeFileSync(path.join(workspaceDir, 'videos.txt'), concatTxt, 'utf-8');
            await runAvatarFFmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', 'videos.txt', '-c', 'copy', visualMergedName], workspaceDir);
        }

        // 4. Lồng 100% âm thanh gốc (.wav / .mp3) và chốt đúng độ dài khớp tệp thoại (vd: 22.060s)
        let finalFileName = visualMergedName;
        if (hasMasterAudio) {
            finalFileName = 'final_avatar.mp4';
            const muxArgs = [
                '-y',
                '-i', visualMergedName,
                '-i', 'master_audio.wav',
                '-map', '0:v:0',
                '-map', '1:a:0',
                ...(exactAudioDur > 0 ? ['-t', exactAudioDur.toFixed(3)] : ['-shortest']),
                '-c:v', 'copy',
                '-c:a', 'aac',
                '-b:a', '192k',
                '-movflags', '+faststart',
                finalFileName
            ];
            await runAvatarFFmpeg(muxArgs, workspaceDir);
        }

        const finalAbsPath = path.join(workspaceDir, finalFileName);
        const finalMeta = await probeMediaInfoFFmpeg(finalAbsPath);
        const finalDuration = finalMeta.duration > 0 ? finalMeta.duration : (exactAudioDur || accumulatedDur);
        const finalBase64 = fs.readFileSync(finalAbsPath, 'base64');

        return {
            success: true,
            base64: finalBase64,
            duration: finalDuration
        };
    } catch (err) {
        console.error('[compose-avatar-video] Error:', err);
        return { success: false, error: err.message };
    } finally {
        try {
            if (fs.existsSync(workspaceDir)) fs.rmSync(workspaceDir, { recursive: true, force: true });
        } catch (_cleanupErr) {}
    }
});

ipcMain.handle('trim-video', async (event, payload) => {
    try {
        let { videoUrl, trimStart, duration } = payload;
        
        trimStart = parseFloat(trimStart) || 0;
        let parsedDuration = parseFloat(duration);
        if (isNaN(parsedDuration) || parsedDuration > 10) parsedDuration = 10;
        duration = parsedDuration;

        // Remove file://
        const videoPath = videoUrl.replace('file://', '');
        const isHttp = videoPath.startsWith('http://') || videoPath.startsWith('https://');
        
        if (!isHttp && !fs.existsSync(videoPath)) {
            return { success: false, error: 'File gốc không tồn tại: ' + videoPath };
        }

        const ffmpegPath = binaries.ffmpeg || "ffmpeg";
        let outputPath;
        let localInputPath = videoPath;
        let baseName = '';
        const timestamp = new Date().getTime();
        const tempDir = path.join(app.getPath('temp'), 'type_video_trim');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });


        // Download file if it's http
        if (isHttp) {
            let urlPathname = new URL(videoPath).pathname;
            const ext = path.extname(urlPathname) || '.mp4';
            baseName = path.basename(urlPathname, ext) || 'video';
            localInputPath = path.join(tempDir, `download_${timestamp}${ext}`);
            outputPath = path.join(tempDir, `trimmed_${timestamp}${ext}`);
            
            await new Promise((resolve, reject) => {
                const https = require(videoPath.startsWith('https') ? 'https' : 'http');
                const file = fs.createWriteStream(localInputPath);
                https.get(videoPath, (response) => {
                    response.pipe(file);
                    file.on('finish', () => { file.close(resolve); });
                }).on('error', (err) => {
                    fs.unlink(localInputPath, () => {});
                    reject(err);
                });
            });
        } else {
            const dir = path.dirname(videoPath);
            const ext = path.extname(videoPath);
            baseName = path.basename(videoPath, ext);
            let originalBaseName = baseName.replace(/_trimmed_\d+/g, '');
            outputPath = path.join(dir, `${originalBaseName}_trimmed_${timestamp}${ext}`);
        }

        const args = [
            '-ss', trimStart.toString(),
            '-i', localInputPath,
            '-t', duration.toString(),
            '-c:v', 'libx264',
            '-crf', '28',
            '-preset', 'fast',
            '-c:a', 'aac',
            '-y',
            outputPath
        ];

        return new Promise((resolve) => {
            const child = spawn(ffmpegPath, args);
            
            child.on('close', (code) => {
                if (isHttp) { try { fs.unlinkSync(localInputPath); } catch (e) {} }
                if (code === 0 && fs.existsSync(outputPath)) {
                    if (!isHttp && baseName.includes('_trimmed_')) {
                        try { fs.unlinkSync(videoPath); } catch (e) {}
                    }
                    resolve({ success: true, path: outputPath });
                } else {
                    resolve({ success: false, error: `FFmpeg process exited with code ${code}` });
                }
            });
            
            child.on('error', (err) => {
                if (isHttp) { try { fs.unlinkSync(localInputPath); } catch (e) {} }
                resolve({ success: false, error: err.message });
            });
        });

    } catch (e) {
        return { success: false, error: e.message };
    }
});

// =====================================================================
// IPC HANDLER: PHÁT HIỆN VÀ TRÍCH XUẤT KHUNG HÌNH PHÂN CẢNH VIDEO (AI VISION)
// =====================================================================
ipcMain.handle('detect-video-scenes-and-frames', async (event, payload) => {
    try {
        let { videoPath, startTime, duration } = payload || {};
        if (!videoPath) {
            return { success: false, error: 'Thiếu đường dẫn video' };
        }

        let cleanPath = videoPath.replace(/^file:\/\//i, '').replace(/^media:\/\//i, '');
        try { cleanPath = decodeURIComponent(cleanPath); } catch (e) {}
        cleanPath = path.normalize(cleanPath);
        if (cleanPath.startsWith('\\') || cleanPath.startsWith('/')) {
            // Absolute path
        } else if (!/^[a-zA-Z]:/.test(cleanPath)) {
            cleanPath = '/' + cleanPath;
        }

        if (!fs.existsSync(cleanPath)) {
            return { success: false, error: 'File video không tồn tại: ' + cleanPath };
        }

        startTime = Math.max(0, Number(startTime) || 0);
        let totalDuration = Number(duration) || 0;
        const ffmpegPath = binaries.ffmpeg || 'ffmpeg';

        // Lấy duration thực tế nếu duration <= 0
        if (totalDuration <= 0) {
            try {
                const durCmd = `${ffmpegPath} -i "${cleanPath}" 2>&1`;
                const output = await new Promise((resolve) => {
                    exec(durCmd, (err, stdout, stderr) => resolve((stdout || '') + (stderr || '')));
                });
                const match = output.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
                if (match) {
                    totalDuration = parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseFloat(match[3]);
                }
            } catch (e) {}
            if (totalDuration <= 0) totalDuration = 10;
        }

        const tempDir = path.join(app.getPath('temp'), `ai_type_scenes_${Date.now()}`);
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

        // PHÁT HIỆN ĐIỂM CHUYỂN CẢNH THỰC TẾ (NATURAL SCENE CUTS) BẰNG FFMPEG
        const outPattern = path.join(tempDir, 'scene_%04d.jpg');
        const ffmpegArgs = [
            '-ss', startTime.toString(),
            '-t', totalDuration.toString(),
            '-i', cleanPath,
            '-vf', "scale=480:-1,select='gt(scene,0.15)',showinfo",
            '-fps_mode', 'vfr',
            '-q:v', '3',
            '-y',
            outPattern
        ];

        let stderr = '';
        await new Promise((resolve) => {
            const child = spawn(ffmpegPath, ffmpegArgs);
            child.stderr.on('data', d => stderr += d);
            child.on('close', resolve);
            child.on('error', (err) => {
                console.error('[detect-video-scenes-and-frames] spawn error:', err);
                resolve(-1);
            });
        });

        // Bóc tách timestamps chuyển cảnh
        const rawCuts = [];
        const regex = /pts_time:([0-9.]+)/g;
        let m;
        while ((m = regex.exec(stderr)) !== null) {
            const t = parseFloat(m[1]);
            if (!isNaN(t)) rawCuts.push(t);
        }

        // Lọc các mốc chuyển cảnh tự nhiên:
        // - Khoảng cách tối thiểu giữa 2 cảnh: 2.0s (tránh micro-cuts)
        // - Khoảng cách tối đa: 25s (nếu cú máy dài, chèn mốc chuyển đoạn)
        const cuts = [startTime];
        for (const c of rawCuts) {
            const actualCut = startTime + c;
            const last = cuts[cuts.length - 1];
            if (actualCut - last >= 2.0) {
                if (actualCut - last > 25.0) {
                    const count = Math.floor((actualCut - last) / 15.0);
                    const step = (actualCut - last) / (count + 1);
                    for (let k = 1; k <= count; k++) {
                        cuts.push(Math.round((last + k * step) * 100) / 100);
                    }
                }
                cuts.push(Math.round(actualCut * 100) / 100);
            }
        }
        const endTimeline = startTime + totalDuration;
        if (endTimeline - cuts[cuts.length - 1] >= 2.0) {
            cuts.push(Math.round(endTimeline * 100) / 100);
        } else {
            cuts[cuts.length - 1] = Math.round(endTimeline * 100) / 100;
        }

        // Tạo danh sách scenes tự nhiên & trích xuất frame đại diện
        const scenes = [];
        const frames = [];

        for (let i = 0; i < cuts.length - 1; i++) {
            const sStart = cuts[i];
            const sEnd = cuts[i + 1];
            const sDur = Math.max(0.1, Math.round((sEnd - sStart) * 100) / 100);
            const sampleTime = Math.min(sEnd - 0.1, sStart + Math.min(0.5, sDur * 0.3));
            const framePath = path.join(tempDir, `shot_${i + 1}_${Date.now()}.jpg`);

            // Trích xuất frame đại diện sắc nét cho cảnh này
            const fArgs = [
                '-ss', sampleTime.toString(),
                '-i', cleanPath,
                '-vframes', '1',
                '-vf', 'scale=640:-1',
                '-q:v', '3',
                '-y',
                framePath
            ];

            await new Promise(res => {
                const fChild = spawn(ffmpegPath, fArgs);
                fChild.on('close', res);
                fChild.on('error', res);
            });

            let base64 = '';
            if (fs.existsSync(framePath)) {
                try {
                    base64 = fs.readFileSync(framePath).toString('base64');
                } catch (e) {}
            }

            const frameObj = {
                index: i,
                timestamp: sStart,
                duration: sDur,
                filePath: framePath,
                url: `file://${framePath}`,
                base64: base64
            };

            frames.push(frameObj);
            scenes.push({
                index: i,
                startTime: sStart,
                endTime: sEnd,
                duration: sDur,
                frame: frameObj
            });
        }

        return {
            success: true,
            totalDuration: totalDuration,
            cuts: cuts,
            scenes: scenes,
            frames: frames
        };
    } catch (e) {
        console.error('Lỗi detect-video-scenes-and-frames:', e);
        return { success: false, error: e.message };
    }
});

// =====================================================================
// IPC HANDLER: CẮT TÁCH VIDEO THÀNH CÁC PHÂN CẢNH BẰNG FFMPEG
// =====================================================================
ipcMain.handle('split-video-clips-ffmpeg', async (event, payload) => {
    try {
        let { videoPath, scenes } = payload || {};
        if (!videoPath || !scenes || !Array.isArray(scenes) || scenes.length === 0) {
            return { success: false, error: 'Dữ liệu phân cảnh không hợp lệ' };
        }

        let cleanPath = videoPath.replace(/^file:\/\//i, '').replace(/^media:\/\//i, '');
        try { cleanPath = decodeURIComponent(cleanPath); } catch (e) {}
        cleanPath = path.normalize(cleanPath);
        if (cleanPath.startsWith('\\') || cleanPath.startsWith('/')) {
            // Absolute path
        } else if (!/^[a-zA-Z]:/.test(cleanPath)) {
            cleanPath = '/' + cleanPath;
        }

        if (!fs.existsSync(cleanPath)) {
            return { success: false, error: 'File video không tồn tại: ' + cleanPath };
        }

        const ffmpegPath = binaries.ffmpeg || 'ffmpeg';
        const docPath = app.getPath('documents');
        const scenesDir = path.join(docPath, 'ai.type', 'data', 'scenes', `split_${Date.now()}`);
        if (!fs.existsSync(scenesDir)) fs.mkdirSync(scenesDir, { recursive: true });

        const clips = new Array(scenes.length);

        // Xử lý cắt video song song (concurrency: 3) với độ chính xác tuyệt đối tới từng frame
        const concurrency = 3;
        let currentIndex = 0;

        const worker = async () => {
            while (currentIndex < scenes.length) {
                const i = currentIndex++;
                const sc = scenes[i];
                const start = Math.max(0, Number(sc.startTime) || 0);
                const end = Math.max(start + 0.1, Number(sc.endTime) || (start + 3));
                const duration = Math.max(0.1, Math.round((end - start) * 100) / 100);

                const outClipPath = path.join(scenesDir, `scene_${i + 1}_${Date.now()}_${i}.mp4`);
                const outThumbPath = path.join(scenesDir, `scene_${i + 1}_${Date.now()}_${i}_thumb.jpg`);

                // Frame-accurate re-encode (Loại bỏ triệt để hiện tượng dính frame/GOP của clip trước)
                const reencodeArgs = [
                    '-ss', start.toString(),
                    '-i', cleanPath,
                    '-t', duration.toString(),
                    '-c:v', 'libx264',
                    '-preset', 'ultrafast',
                    '-crf', '19',
                    '-c:a', 'aac',
                    '-avoid_negative_ts', 'make_zero',
                    '-y',
                    outClipPath
                ];

                await new Promise((resolve) => {
                    const child = spawn(ffmpegPath, reencodeArgs);
                    child.on('close', resolve);
                    child.on('error', (err) => {
                        console.error(`[split-video-clips-ffmpeg] cut error on scene ${i + 1}:`, err);
                        resolve(-1);
                    });
                });

                // Trích xuất 1 ảnh thumbnail cho phân cảnh từ clip mới tạo
                const thumbArgs = [
                    '-ss', '0',
                    '-i', outClipPath,
                    '-vframes', '1',
                    '-vf', 'scale=640:-1',
                    '-q:v', '3',
                    '-y',
                    outThumbPath
                ];

                await new Promise((resolve) => {
                    const child = spawn(ffmpegPath, thumbArgs);
                    child.on('close', resolve);
                    child.on('error', resolve);
                });

                clips[i] = {
                    videoUrl: `file://${outClipPath}`,
                    imageUrl: fs.existsSync(outThumbPath) ? `file://${outThumbPath}` : null,
                    duration: duration,
                    startTime: start,
                    endTime: end,
                    prompt: sc.prompt || ''
                };
            }
        };

        const workers = [];
        for (let w = 0; w < Math.min(concurrency, scenes.length); w++) {
            workers.push(worker());
        }
        await Promise.all(workers);

        return {
            success: true,
            clips: clips
        };
    } catch (e) {
        console.error('Lỗi split-video-clips-ffmpeg:', e);
        return { success: false, error: e.message };
    }
});

// =====================================================================
// IPC HANDLER: CROP KHUNG HÌNH VIDEO (CROP VIDEO FRAME) BẰNG FFMPEG
// =====================================================================
ipcMain.handle('crop-video-ffmpeg', async (_event, payload) => {
    try {
        let { videoPath, cropX, cropY, cropWidth, cropHeight, originalWidth, originalHeight, mode, padColor } = payload || {};
        if (!videoPath) {
            return { success: false, error: 'Thiếu đường dẫn file video' };
        }

        let cleanPath = videoPath.replace(/^file:\/\//i, '').replace(/^media:\/\//i, '');
        try { cleanPath = decodeURIComponent(cleanPath); } catch (e) {}
        cleanPath = path.normalize(cleanPath);
        if (cleanPath.startsWith('\\') || cleanPath.startsWith('/')) {
            // Absolute path
        } else if (!/^[a-zA-Z]:/.test(cleanPath)) {
            cleanPath = '/' + cleanPath;
        }

        if (!fs.existsSync(cleanPath)) {
            return { success: false, error: 'File video không tồn tại: ' + cleanPath };
        }

        const ffmpegPath = binaries.ffmpeg || 'ffmpeg';
        const docPath = app.getPath('documents');
        const cropDir = path.join(docPath, 'ai.type', 'data', 'cropped_videos');
        if (!fs.existsSync(cropDir)) fs.mkdirSync(cropDir, { recursive: true });

        // Làm tròn số chẵn cho x, y, width, height theo chuẩn H.264
        let w = Math.round(Number(cropWidth) || 0);
        let h = Math.round(Number(cropHeight) || 0);
        let x = Math.round(Number(cropX) || 0);
        let y = Math.round(Number(cropY) || 0);
        let origW = Math.round(Number(originalWidth) || 0);
        let origH = Math.round(Number(originalHeight) || 0);

        if (w % 2 !== 0) w -= 1;
        if (h % 2 !== 0) h -= 1;
        if (x % 2 !== 0) x -= 1;
        if (y % 2 !== 0) y -= 1;
        if (origW % 2 !== 0) origW += 1;
        if (origH % 2 !== 0) origH += 1;

        if (w <= 0 || h <= 0) {
            return { success: false, error: 'Kích thước vùng crop không hợp lệ' };
        }

        const isWebmInput = String(cleanPath).toLowerCase().endsWith('.webm');
        const isCropPad = mode === 'crop_pad' || mode === 'keep_aspect' || mode === 'keep_canvas';
        
        // Khi ở chế độ crop_pad (cắt 4 biên giữ canvas): luôn xuất ra WebM VP8 Alpha trong suốt để lộ lớp video bên dưới
        const outputWebm = isCropPad || isWebmInput;
        const ext = outputWebm ? '.webm' : '.mp4';
        const baseName = path.basename(cleanPath, path.extname(cleanPath));
        const outVideoPath = path.join(cropDir, `${baseName}_crop_${Date.now()}${ext}`);
        const outThumbPath = path.join(cropDir, `${baseName}_crop_${Date.now()}_thumb.jpg`);

        const finalW = isCropPad && origW > 0 ? origW : w;
        const finalH = isCropPad && origH > 0 ? origH : h;

        let filterParts = [];
        if (outputWebm) {
            filterParts.push('format=yuva420p');
        }
        filterParts.push(`crop=${w}:${h}:${Math.max(0, x)}:${Math.max(0, y)}`);
        if (isCropPad && origW > 0 && origH > 0) {
            filterParts.push(`pad=${origW}:${origH}:${Math.max(0, x)}:${Math.max(0, y)}:color=black@0`);
        }

        const cropFilter = filterParts.join(',');

        let hasAudio = false;
        try {
            const probeOut = execSync(`"${ffmpegPath}" -i "${cleanPath}" 2>&1`, { encoding: 'utf-8' });
            if (probeOut && (probeOut.includes('Audio:') || (probeOut.includes('Stream #') && probeOut.includes(': Audio:')))) {
                hasAudio = true;
            }
        } catch (pe) {
            const out = (pe && (pe.stdout || pe.stderr || pe.message)) || '';
            if (out.includes('Audio:')) hasAudio = true;
        }

        let cropArgs = ['-y'];
        if (isWebmInput) {
            cropArgs.push('-c:v', 'libvpx');
        }
        cropArgs.push('-i', cleanPath);
        cropArgs.push('-vf', cropFilter);

        if (outputWebm) {
            cropArgs.push(
                '-c:v', 'libvpx',
                '-pix_fmt', 'yuva420p',
                '-auto-alt-ref', '0',
                '-b:v', '4M'
            );
            if (hasAudio) {
                cropArgs.push('-c:a', 'libvorbis');
            } else {
                cropArgs.push('-an');
            }
        } else {
            cropArgs.push(
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-crf', '18',
                '-pix_fmt', 'yuv420p'
            );
            if (hasAudio) {
                cropArgs.push('-c:a', 'copy');
            } else {
                cropArgs.push('-an');
            }
        }

        cropArgs.push(outVideoPath);

        sendToRenderer('tools-log', `[FFmpeg] Crop video: ${cropArgs.join(' ')}`);

        const cropCode = await new Promise((resolve) => {
            const child = spawn(ffmpegPath, cropArgs);
            let stderrOutput = '';
            child.stderr.on('data', (d) => { stderrOutput += d.toString(); });
            child.on('close', (code) => {
                if (code !== 0) console.error('[crop-video-ffmpeg] Lỗi:', stderrOutput);
                resolve(code);
            });
            child.on('error', (err) => {
                console.error('[crop-video-ffmpeg] spawn error:', err);
                resolve(-1);
            });
        });

        if (cropCode !== 0 || !fs.existsSync(outVideoPath)) {
            return { success: false, error: 'Lỗi thực thi FFmpeg khi crop video' };
        }

        // Trích xuất 1 ảnh thumbnail cho video vừa crop
        const thumbArgs = [
            '-ss', '0',
            '-i', outVideoPath,
            '-vframes', '1',
            '-vf', 'scale=640:-1',
            '-q:v', '3',
            '-y',
            outThumbPath
        ];

        await new Promise((resolve) => {
            const child = spawn(ffmpegPath, thumbArgs);
            child.on('close', resolve);
            child.on('error', resolve);
        });

        return {
            success: true,
            videoUrl: `file://${outVideoPath}`,
            imageUrl: fs.existsSync(outThumbPath) ? `file://${outThumbPath}` : null,
            width: finalW,
            height: finalH
        };
    } catch (e) {
        console.error('Lỗi crop-video-ffmpeg:', e);
        return { success: false, error: e.message };
    }
});

// =====================================================================
// IPC HANDLER: TỰ ĐỘNG QUÉT THƯ MỤC VIDEO TÌM PHỤ ĐỀ (.SRT/.VTT) & AUDIO SEGMENTS
// =====================================================================
ipcMain.handle('scan-companion-video-assets', async (_event, payload) => {
    try {
        let { videoPath } = payload || {};
        if (!videoPath) return { success: false, error: 'Thiếu đường dẫn video' };

        let cleanPath = String(videoPath).replace(/^file:\/{2,3}/i, '').replace(/^media:\/{2,3}/i, '');
        try { cleanPath = decodeURIComponent(cleanPath.split('?')[0].split('#')[0]); } catch (e) {}
        cleanPath = path.normalize(cleanPath);
        if (cleanPath.startsWith('\\') || cleanPath.startsWith('/')) {
            // Absolute
        } else if (!/^[a-zA-Z]:/.test(cleanPath)) {
            cleanPath = '/' + cleanPath;
        }

        if (!fs.existsSync(cleanPath)) {
            return { success: false, error: 'File video không tồn tại: ' + cleanPath };
        }

        const videoDir = path.dirname(cleanPath);
        const files = fs.readdirSync(videoDir);

        // 1. Tìm file phụ đề (.srt / .vtt)
        let selectedSrtPath = null;
        let selectedOrigSrtPath = null;

        const srtFiles = files.filter(f => f.endsWith('.srt') || f.endsWith('.vtt'));
        if (srtFiles.length > 0) {
            const viSrt = srtFiles.filter(f => f.toLowerCase().includes('_vi.') || f.toLowerCase().includes('.vi.'));
            if (viSrt.length > 0) {
                viSrt.sort((a, b) => fs.statSync(path.join(videoDir, b)).mtimeMs - fs.statSync(path.join(videoDir, a)).mtimeMs);
                selectedSrtPath = path.join(videoDir, viSrt[0]);
            }

            const origSrt = srtFiles.filter(f => !f.toLowerCase().includes('_vi.') && !f.toLowerCase().includes('.vi.'));
            if (origSrt.length > 0) {
                origSrt.sort((a, b) => fs.statSync(path.join(videoDir, b)).mtimeMs - fs.statSync(path.join(videoDir, a)).mtimeMs);
                selectedOrigSrtPath = path.join(videoDir, origSrt[0]);
            }

            if (!selectedSrtPath && selectedOrigSrtPath) {
                selectedSrtPath = selectedOrigSrtPath;
            }
        }

        let srtContent = null;
        let origSrtContent = null;
        if (selectedSrtPath && fs.existsSync(selectedSrtPath)) {
            srtContent = fs.readFileSync(selectedSrtPath, 'utf8');
        }
        if (selectedOrigSrtPath && fs.existsSync(selectedOrigSrtPath) && selectedOrigSrtPath !== selectedSrtPath) {
            origSrtContent = fs.readFileSync(selectedOrigSrtPath, 'utf8');
        }

        // 2. Tìm các audio segments (_seg_*.mp3)
        const segFiles = files.filter(f => f.includes('_seg_') && (f.endsWith('.mp3') || f.endsWith('.wav') || f.endsWith('.m4a') || f.endsWith('.aac')));
        const audioSegments = [];

        if (segFiles.length > 0) {
            const byIndex = new Map();
            for (const f of segFiles) {
                const match = f.match(/_seg_(\d+)/);
                if (match) {
                    const idx = parseInt(match[1], 10);
                    const fullPath = path.join(videoDir, f);
                    const mtime = fs.statSync(fullPath).mtimeMs;
                    if (!byIndex.has(idx) || byIndex.get(idx).mtime < mtime) {
                        byIndex.set(idx, { path: fullPath, fileName: f, mtime, index: idx });
                    }
                }
            }

            const sortedIndices = Array.from(byIndex.keys()).sort((a, b) => a - b);
            for (const idx of sortedIndices) {
                const item = byIndex.get(idx);
                audioSegments.push({
                    index: idx,
                    audioPath: item.path,
                    audioUrl: `media://${item.path.replace(/\\/g, '/')}`
                });
            }
        }

        // 3. Tìm full audio nếu có
        const fullAudioFiles = files.filter(f => !f.includes('_seg_') && (f.endsWith('.mp3') || f.endsWith('.wav') || f.endsWith('.m4a') || f.endsWith('.aac')));
        let fullAudioUrl = null;
        if (fullAudioFiles.length > 0) {
            fullAudioFiles.sort((a, b) => fs.statSync(path.join(videoDir, b)).mtimeMs - fs.statSync(path.join(videoDir, a)).mtimeMs);
            const fullPath = path.join(videoDir, fullAudioFiles[0]);
            fullAudioUrl = `media://${fullPath.replace(/\\/g, '/')}`;
        }

        const hasCompanion = !!(srtContent || audioSegments.length > 0 || fullAudioUrl);

        return {
            success: true,
            hasCompanion: hasCompanion,
            videoDir: videoDir,
            srtContent: srtContent,
            origSrtContent: origSrtContent,
            selectedSrtPath: selectedSrtPath,
            audioSegments: audioSegments,
            fullAudioUrl: fullAudioUrl
        };
    } catch (err) {
        console.error('Lỗi scan-companion-video-assets:', err);
        return { success: false, error: err.message };
    }
});

// Mở liên kết HTTPS bằng trình duyệt mặc định của hệ điều hành (chỉ chấp nhận https://)
ipcMain.handle('open-url-external', async (_event, targetUrl) => {
    try {
        const urlStr = String(targetUrl || '').trim();
        if (!/^https:\/\//i.test(urlStr)) {
            return { success: false, error: 'Only https:// URLs are allowed' };
        }
        await shell.openExternal(urlStr);
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('open-external', async (event, targetPath) => {
    try {
        if (fs.existsSync(targetPath)) {
            shell.showItemInFolder(targetPath);
            return { success: true };
        }
        return { success: false, error: 'File khÃ´ng tá»“n táº¡i' };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// --- SMTP EMAIL SENDER SERVICES ---
const axios = require('axios');
const nodemailer = require('nodemailer');

ipcMain.handle('send-mass-emails', async (event, { senderName, subject, htmlContent, users, config }) => {
  try {
    const transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465, // Port 465 thì secure, 587 thì không
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    });

    // Chạy ngầm trong background
    (async () => {
        let successCount = 0;
        let failCount = 0;

        for (const user of users) {
          try {
            await transporter.sendMail({
              from: `"${senderName || 'Type.vn Admin'}" <${config.smtpUser}>`, 
              to: user.email, 
              subject: subject, 
              html: `Chào <b>${user.username}</b>,<br><br>${htmlContent}` 
            });
            successCount++;
            
            event.sender.send('send-email-progress', { 
                status: 'sending', user: user.username, 
                success: successCount, fail: failCount, total: users.length 
            });

          } catch (mailErr) {
            failCount++;
            event.sender.send('send-email-progress', { 
                status: 'sending', user: user.username, 
                success: successCount, fail: failCount, total: users.length 
            });
          }
          
          // Nghỉ ngẫu nhiên từ 5 đến 10 phút (300000ms đến 600000ms)
          const delay = Math.floor(Math.random() * (600000 - 300000 + 1)) + 300000;
          await new Promise(resolve => setTimeout(resolve, delay)); 
        }
        
        event.sender.send('send-email-progress', { 
            status: 'done', 
            success: successCount, fail: failCount, total: users.length 
        });
    })();

    return { success: true, message: `Đã xếp ${users.length} email vào hàng chờ gửi ngầm.` };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
// ------------------------------------

// --- B?T Ð?U CRM SERVICES ---
let crmPhpProcess = null;
let crmMariaDbProcess = null;

function startCrmServices() {
    const isPackaged = app.isPackaged;
    const crmDir = isPackaged 
        ? path.join(process.resourcesPath, 'crm')
        : path.join(__dirname, '..', 'crm');

    const phpExe = path.join(crmDir, 'php', 'php.exe');
    const wwwDir = path.join(crmDir, 'www');
    const mariadbExe = path.join(crmDir, 'mariadb', 'mariadbd.exe');
    const mariadbData = path.join(crmDir, 'mariadb', 'data');

    if (!crmMariaDbProcess && fs.existsSync(mariadbExe)) {
        crmMariaDbProcess = spawn(mariadbExe, ['--datadir=' + mariadbData, '--port=3307', '--console'], {
            cwd: path.join(crmDir, 'mariadb'),
            detached: false
        });
    }

    if (!crmPhpProcess && fs.existsSync(phpExe)) {
        crmPhpProcess = spawn(phpExe, ['-S', '127.0.0.1:2929'], {
            cwd: wwwDir,
            detached: false
        });
    }
}

function stopCrmServices() {
    if (crmPhpProcess) {
        try { crmPhpProcess.kill(); } catch (_) {}
        crmPhpProcess = null;
    }
    if (crmMariaDbProcess) {
        try { crmMariaDbProcess.kill(); } catch (_) {}
        crmMariaDbProcess = null;
    }
}

app.on('will-quit', () => {
    cancelAllLocalCliAgents();
    if (crmPhpProcess) crmPhpProcess.kill();
    if (crmMariaDbProcess) crmMariaDbProcess.kill();
    try { require('child_process').exec('taskkill /f /im mariadbd.exe'); } catch(e){}
    try { require('child_process').exec('taskkill /f /im php.exe'); } catch(e){}
});

ipcMain.on('open-crm', () => {
    const crmWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        title: 'Qu?n Lý Khách Hàng (CRM)',
        autoHideMenuBar: true,
        webPreferences: { nodeIntegration: false }
    });
    crmWindow.loadURL('http://127.0.0.1:2929');
});
// --- K?T THÚC CRM SERVICES ---

// =====================================================================
// RENDER FINAL COMPOSITION
// =====================================================================
ipcMain.handle('render-final-composition', async (event, payload) => {
    try {
        const { projectTitle, projectUuid, aspectRatio, videos } = payload;
        if (!videos || videos.length === 0) {
            return { success: false, error: "Không có video nào để ghép." };
        }

        let targetWidth = 1920;
        let targetHeight = 1080;
        if (aspectRatio === '9:16') {
            targetWidth = 1080;
            targetHeight = 1920;
        }

        const ffmpegPath = binaries.ffmpeg || "ffmpeg";
        const docPath = app.getPath('documents');
        const workspaceDir = path.join(docPath, 'ai.type', 'data', 'exports', 'workspace', projectUuid);
        const outputDir = path.join(docPath, 'ai.type', 'data', 'exports', 'output', projectUuid);

        if (!fs.existsSync(workspaceDir)) fs.mkdirSync(workspaceDir, { recursive: true });
        if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

        // Generate safe output name
        const safeTitle = (projectTitle || 'Untitled').replace(/[^a-z0-9]/gi, '_').toLowerCase();
        const finalOutputPath = path.join(outputDir, `${safeTitle}_final.mp4`);

        let finalAudioListContent = "ffconcat version 1.0\n";
        const sceneFiles = [];
        
        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];
            const cleanPath = cleanFilePath(video.videoUrl || video.src);
            const partPath = path.join(workspaceDir, `final_scene_${i}.mp4`);
            sceneFiles.push(partPath);

            const actualSpeed = video.playbackRate || 1.0;
            const hasAudio = await checkAudioStream(cleanPath);
            let args = [];

            const scalePadFilter = `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p`;

            if (hasAudio) {
                const atempoFilter = getAudioTempoFilter(actualSpeed);
                args = [
                    '-y',
                    '-ss', video.videoStart.toString(),
                    '-to', video.videoEnd.toString(),
                    '-i', cleanPath,
                    '-filter_complex', `[0:v]setpts=${1/actualSpeed}*PTS,${scalePadFilter}[v];[0:a]${atempoFilter}[a]`,
                    '-map', '[v]',
                    '-map', '[a]',
                    '-c:v', 'libx264', '-crf', '23', '-preset', 'fast',
                    '-c:a', 'aac', '-b:a', '128k',
                    partPath
                ];
            } else {
                args = [
                    '-y',
                    '-ss', video.videoStart.toString(),
                    '-to', video.videoEnd.toString(),
                    '-i', cleanPath,
                    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
                    '-filter_complex', `[0:v]setpts=${1/actualSpeed}*PTS,${scalePadFilter}[v]`,
                    '-map', '[v]',
                    '-map', '1:a',
                    '-c:v', 'libx264', '-crf', '23', '-preset', 'fast',
                    '-c:a', 'aac',
                    '-shortest',
                    partPath
                ];
            }

            await new Promise((resolve, reject) => {
                const { spawn } = require('child_process');
                console.log("SPAWNING FFMPEG WITH ARGS: ", args);
                const child = spawn(ffmpegPath, args);
                let errLog = "ARGS: " + JSON.stringify(args) + "\n";
                child.stderr.on('data', (data) => { errLog += data.toString(); });
                child.stdout.on('data', () => {}); // Consume stdout
                child.on('close', (code) => {
                    if (code === 0) resolve();
                    else reject(new Error(`Failed to encode scene ${i}: ${errLog}`));
                });
                child.on('error', reject);
            });

            finalAudioListContent += `file '${partPath}'\n`;
        }

        const concatListPath = path.join(workspaceDir, 'final_concat.txt');
        fs.writeFileSync(concatListPath, finalAudioListContent, 'utf-8');

        // Concat the scenes
        const concatArgs = [
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', concatListPath,
            '-c', 'copy',
            finalOutputPath
        ];

        await new Promise((resolve, reject) => {
            const { spawn } = require('child_process');
            const child = spawn(ffmpegPath, concatArgs);
            child.stdout.on('data', () => {});
            child.stderr.on('data', () => {});
            child.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`Failed to concat final video`));
            });
            child.on('error', reject);
        });

        return { success: true, path: finalOutputPath };

    } catch (error) {
        return { success: false, error: error.message };
    }
});

// =====================================================================
// LICENSE CHECKER IN MAIN PROCESS (SECURITY)
// =====================================================================
let currentLicense = null;

function parseMainLicenseExpirationMs(rawExp) {
    if (rawExp === null || rawExp === undefined || rawExp === '') return null;
    if (typeof rawExp === 'number') {
        if (!Number.isFinite(rawExp) || rawExp <= 0) return null;
        return rawExp > 1e11 ? rawExp : rawExp * 1000;
    }
    if (typeof rawExp === 'string') {
        const trimmed = rawExp.trim();
        if (!trimmed) return null;
        if (/^\d+$/.test(trimmed)) {
            const n = Number(trimmed);
            return n > 1e11 ? n : n * 1000;
        }
        const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (dmy) {
            const d = new Date(
                Number(dmy[3]),
                Number(dmy[2]) - 1,
                Number(dmy[1]),
                dmy[4] !== undefined ? Number(dmy[4]) : 23,
                dmy[5] !== undefined ? Number(dmy[5]) : 59,
                dmy[6] !== undefined ? Number(dmy[6]) : 59,
                dmy[4] !== undefined ? 0 : 999
            );
            return isNaN(d.getTime()) ? null : d.getTime();
        }
        const parsed = Date.parse(trimmed);
        return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
}

function isMainRegisteredLicenseValid(token) {
    if (!token || typeof token !== 'string') return false;
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return false;
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
        const user = payload && payload.user;
        if (!user) return false;

        const appId = String(user.appId || payload.appId || '').toLowerCase();
        const plan = String(user.plan || user.type || payload.plan || payload.type || '').toLowerCase();
        const customerName = String(user.info?.customerName || '').toLowerCase();
        if (appId.includes('free') || plan.includes('free') || customerName.includes('miễn phí') || customerName.includes('free')) {
            return false;
        }
        const customerEmail = String(user.info?.email || '').trim().toLowerCase();
        if (!customerEmail || customerEmail === '0' || customerEmail === 'null' || !customerEmail.includes('@')) {
            return false;
        }
        if (!user.licenseKey && !user.appToken) {
            return false;
        }

        const rawExp = user.expirationDate;
        const expMs =
            rawExp !== null && rawExp !== undefined && rawExp !== ''
                ? parseMainLicenseExpirationMs(rawExp)
                : typeof payload.exp === 'number'
                  ? payload.exp * 1000
                  : null;
        return !!expMs && expMs > Date.now();
    } catch (_) {
        return false;
    }
}

function isMainRegisteredLicenseExpired(token) {
    if (!token || typeof token !== 'string') return false;
    return !isMainRegisteredLicenseValid(token);
}

let licenseBackgroundServicesRunning = false;

function startLicenseGatedBackgroundServices() {
    if (licenseBackgroundServicesRunning) return;
    licenseBackgroundServicesRunning = true;
    try {
        if (isAiAgentEnabled()) startAiAgent();
    } catch (_) {}
    try {
        if (isZaloPluginEnabled()) startZaloPlugin();
    } catch (_) {}
    try {
        if (isColabAgentEnabled()) startColabAgent();
    } catch (_) {}
    try {
        if (isTiktokPluginEnabled()) startTiktokPlugin();
    } catch (_) {}
    try {
        startCrmServices();
    } catch (_) {}
}

function stopLicenseGatedBackgroundServices() {
    if (!licenseBackgroundServicesRunning) return;
    licenseBackgroundServicesRunning = false;
    try { stopAiAgent(); } catch (_) {}
    try { stopZaloPlugin(); } catch (_) {}
    try { stopColabAgent(); } catch (_) {}
    try { stopTiktokPlugin(); } catch (_) {}
    try { stopCrmServices(); } catch (_) {}
}

function broadcastForceRenewalToAllWindows() {
    try {
        const wins = BrowserWindow.getAllWindows();
        for (const w of wins) {
            if (w && !w.isDestroyed() && w.webContents) {
                w.webContents.send('force-renewal');
            }
        }
    } catch (_) {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('force-renewal');
        }
    }
}

ipcMain.handle('register-license', (event, token) => {
    currentLicense = token || null;
    if (isMainRegisteredLicenseValid(currentLicense)) {
        startLicenseGatedBackgroundServices();
    } else {
        stopLicenseGatedBackgroundServices();
    }
});

// Kiểm tra định kỳ hết hạn license ở main process (chỉ kích hoạt khi đã có license đăng ký và hết hạn/không hợp lệ)
setInterval(() => {
    try {
        if (!currentLicense) return;
        if (!isMainRegisteredLicenseValid(currentLicense)) {
            stopLicenseGatedBackgroundServices();
            broadcastForceRenewalToAllWindows();
        }
    } catch (_) {}
}, 60 * 1000);

// =====================================================================
// MODEL CONTEXT PROTOCOL (MCP) CLIENT FOR GOOGLE COLAB GPU
// =====================================================================
const { colabMcpClient } = require('./mcp-client');

ipcMain.handle('mcp-connect', async (event, url) => {
    try {
        const result = await colabMcpClient.connect(url);
        return { success: true, ...result };
    } catch (err) {
        return { success: false, error: err.message || String(err) };
    }
});

ipcMain.handle('mcp-status', async () => {
    return {
        isConnected: colabMcpClient.isConnected,
        baseUrl: colabMcpClient.baseUrl,
        serverInfo: colabMcpClient.serverInfo,
        tools: colabMcpClient.availableTools
    };
});

ipcMain.handle('mcp-disconnect', async () => {
    colabMcpClient.disconnect();
    return { success: true };
});

ipcMain.handle('mcp-call-tool', async (event, toolName, args) => {
    try {
        const result = await colabMcpClient.callTool(toolName, args);
        return { success: true, data: result };
    } catch (err) {
        return { success: false, error: err.message || String(err) };
    }
});

ipcMain.handle('run-pdf-analysis-mcp', async (event, payload, legacyMcpUrl = null) => {
    return new Promise(async (resolve, reject) => {
        try {
            const sender = event.sender;
            let filePath = '';
            let mcpUrl = '';
            let docType = 'qa_detailed';
            let googleApiKey = '';

            let username = 'admin';
            if (typeof payload === 'object' && payload !== null) {
                filePath = payload.filePath;
                mcpUrl = payload.mcpUrl;
                docType = payload.docType || 'qa_detailed';
                googleApiKey = payload.googleApiKey || '';
                username = payload.username || 'admin';
            } else {
                filePath = payload;
                mcpUrl = legacyMcpUrl;
            }

            // 1. Kiểm tra Colab Agent Plugin nền (cổng 7868) để lấy URL mới nhất
            let activeUrl = mcpUrl;
            try {
                const resp = await fetch('http://127.0.0.1:7868/status');
                if (resp.ok) {
                    const statusData = await resp.json();
                    if (statusData && statusData.colab_url && statusData.is_connected) {
                        activeUrl = statusData.colab_url;
                    }
                }
            } catch(e) {}

            if ((!colabMcpClient.isConnected || colabMcpClient.baseUrl !== activeUrl) && activeUrl) {
                if (sender) sender.send('pdf-analysis-progress', 'Đang kết nối tới Colab MCP GPU Server...');
                try {
                    await colabMcpClient.connect(activeUrl);
                } catch(e) {
                    console.error('[Colab MCP] Lỗi connect activeUrl:', e);
                }
            }

            if (!colabMcpClient.isConnected && mcpUrl && mcpUrl !== activeUrl) {
                try {
                    await colabMcpClient.connect(mcpUrl);
                } catch(e) {}
            }

            if (!colabMcpClient.isConnected) {
                throw new Error('Chưa kết nối tới Colab MCP Server. Vui lòng bấm "Khởi chạy GPU T4" trong mục Cài đặt > Plugins.');
            }

            const result = await colabMcpClient.analyzePdfOnColab(filePath, docType, googleApiKey, (statusText) => {
                if (sender) sender.send('pdf-analysis-progress', statusText);
            }, { username });

            const content = result.data || result;
            resolve(content);
        } catch (error) {
            console.error('Lỗi chạy Colab MCP PDF analysis:', error);
            reject(error.message || String(error));
        }
    });
});

// ==============================================================================
// LOCAL FAISS VECTOR DATABASE STORAGE (Documents/ai.type/data/faiss/{username})
// ==============================================================================
ipcMain.handle('save-local-faiss-data', async (event, { username, filename, doc_type, markdown, content_json, faiss_base64, pkl_base64 }) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const targetDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss', safeUser);
        fs.mkdirSync(targetDir, { recursive: true });

        const docsDir = path.join(targetDir, 'docs');
        fs.mkdirSync(docsDir, { recursive: true });

        // 1. Lưu file Markdown bóc tách
        if (markdown) {
            const mdFilename = `${path.parse(filename).name}.md`;
            fs.writeFileSync(path.join(docsDir, mdFilename), markdown, 'utf-8');
        }

        // 2. Lưu file JSON chi tiết MinerU
        if (content_json) {
            const jsonFilename = `${path.parse(filename).name}.mineru.json`;
            fs.writeFileSync(path.join(docsDir, jsonFilename), JSON.stringify(content_json, null, 2), 'utf-8');
        }

        // 3. Đảm bảo file index.faiss & index.pkl luôn được tạo và cập nhật
        const faissPath = path.join(targetDir, 'index.faiss');
        const pklPath = path.join(targetDir, 'index.pkl');
        if (faiss_base64) {
            fs.writeFileSync(faissPath, Buffer.from(faiss_base64, 'base64'));
        } else if (!fs.existsSync(faissPath)) {
            const header = Buffer.from(`FAISS_INDEX_V1:${safeUser}:${Date.now()}`);
            fs.writeFileSync(faissPath, header);
        }

        if (pkl_base64) {
            fs.writeFileSync(pklPath, Buffer.from(pkl_base64, 'base64'));
        } else if (!fs.existsSync(pklPath)) {
            fs.writeFileSync(pklPath, Buffer.from(JSON.stringify({ created_at: Date.now(), user: safeUser })));
        }

        // 4. Cập nhật metadata
        const metaPath = path.join(targetDir, 'index_metadata.json');
        let meta = { username: safeUser, updated_at: new Date().toISOString(), files: {} };
        if (fs.existsSync(metaPath)) {
            try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')); } catch (e) {}
        }
        const faissSize = fs.existsSync(faissPath) ? fs.statSync(faissPath).size : 0;
        meta.files[filename] = {
            doc_type: doc_type || 'analysis',
            updated_at: new Date().toISOString(),
            md_path: path.join(docsDir, `${path.parse(filename).name}.md`),
            faiss_size: faissSize
        };
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8');

        console.log(`[FAISS Local] Đã lưu dữ liệu chỉ mục tại: ${targetDir} (Kích thước: ${faissSize} bytes)`);
        return { success: true, targetDir, faiss_size: faissSize };
    } catch (err) {
        console.error('[FAISS Local] Lỗi lưu index:', err);
        return { success: false, error: err.message };
    }
});

// ==============================================================================
// LOCAL VECTOR INDEX: tạo embedding ngay trong Electron, mỗi cuốn một file vector
// Documents/ai.type/data/faiss/{username}/vectors/{sha1}.json + .bin
// ==============================================================================
const LOCAL_EMBED_MODEL = 'Xenova/multilingual-e5-small';
let _localEmbedderPromise = null;
const _localVecCache = new Map();

function getLocalEmbedder(onProgress) {
    if (!_localEmbedderPromise) {
        _localEmbedderPromise = (async () => {
            const { pipeline, env } = await import('@xenova/transformers');
            env.cacheDir = path.join(app.getPath('userData'), 'models');
            env.allowLocalModels = false;
            return pipeline('feature-extraction', LOCAL_EMBED_MODEL, {
                quantized: true,
                progress_callback: (p) => {
                    if (onProgress && p && p.status === 'progress') {
                        onProgress(`Đang tải model embedding lần đầu (${Math.round(p.progress || 0)}%)...`);
                    }
                }
            });
        })().catch((e) => { _localEmbedderPromise = null; throw e; });
    }
    return _localEmbedderPromise;
}

function localFaissUserDir(username) {
    const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss', safeUser);
}

function localVectorPaths(username, base) {
    const dir = path.join(localFaissUserDir(username), 'vectors');
    const key = crypto.createHash('sha1').update(String(base)).digest('hex');
    return { dir, json: path.join(dir, `${key}.json`), bin: path.join(dir, `${key}.bin`) };
}

function chunkMarkdownForEmbedding(content, target = 900, hard = 1400) {
    const paras = String(content || '').split(/\n\s*\n+/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const chunks = [];
    let buf = '';
    const push = () => { const t = buf.trim(); if (t.length >= 40) chunks.push(t); buf = ''; };
    for (const p of paras) {
        if (p.length > hard) {
            push();
            let rest = p;
            while (rest.length > hard) {
                let cutAt = rest.lastIndexOf(' ', target);
                if (cutAt < target / 2) cutAt = target;
                buf = rest.slice(0, cutAt);
                push();
                rest = rest.slice(cutAt).trim();
            }
            buf = rest;
            continue;
        }
        if (buf && buf.length + p.length + 1 > target) push();
        buf = buf ? `${buf}\n${p}` : p;
    }
    push();
    return chunks;
}

function loadLocalBookVectors(username, base) {
    const p = localVectorPaths(username, base);
    if (!fs.existsSync(p.json) || !fs.existsSync(p.bin)) return null;
    const mtime = fs.statSync(p.bin).mtimeMs;
    const cached = _localVecCache.get(p.bin);
    if (cached && cached.mtime === mtime) return cached.data;
    try {
        const meta = JSON.parse(fs.readFileSync(p.json, 'utf-8'));
        const buf = fs.readFileSync(p.bin);
        const vectors = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
        if (meta.model !== LOCAL_EMBED_MODEL || !meta.dim || vectors.length !== meta.chunks.length * meta.dim) {
            console.warn(`[Vector Local] Bỏ qua file vector không hợp lệ của ${base}`);
            return null;
        }
        const data = { meta, vectors };
        _localVecCache.set(p.bin, { mtime, data });
        return data;
    } catch (e) {
        console.warn(`[Vector Local] Lỗi đọc vector của ${base}:`, e.message);
        return null;
    }
}

ipcMain.handle('build-local-vector-index', async (event, { username, filename }) => {
    const sender = event.sender;
    const report = (text) => { try { if (sender && !sender.isDestroyed()) sender.send('pdf-analysis-progress', text); } catch (e) {} };
    try {
        const base = path.parse(String(filename || '')).name.replace(/\.mineru$/i, '');
        const mdPath = path.join(localFaissUserDir(username), 'docs', `${base}.md`);
        if (!base || !fs.existsSync(mdPath)) {
            return { success: false, notFound: true, error: `Không có file ${base}.md ở máy` };
        }
        const content = fs.readFileSync(mdPath, 'utf-8');
        const chunks = chunkMarkdownForEmbedding(content);
        if (!chunks.length) return { success: false, error: `File ${base}.md không có nội dung để học` };

        report('Đang nạp model embedding...');
        const embedder = await getLocalEmbedder(report);

        const BATCH = 16;
        let dim = 0;
        let vectors = null;
        const started = Date.now();
        for (let i = 0; i < chunks.length; i += BATCH) {
            const batch = chunks.slice(i, i + BATCH).map(c => `passage: [${base}] ${c}`);
            const out = await embedder(batch, { pooling: 'mean', normalize: true });
            if (!vectors) { dim = out.dims[1]; vectors = new Float32Array(chunks.length * dim); }
            vectors.set(out.data, i * dim);
            const done = Math.min(i + BATCH, chunks.length);
            report(`Đang tạo vector: ${done}/${chunks.length} đoạn (${Math.round((done / chunks.length) * 100)}%)`);
            await new Promise(r => setImmediate(r));
        }

        const p = localVectorPaths(username, base);
        fs.mkdirSync(p.dir, { recursive: true });
        const meta = {
            version: 1,
            model: LOCAL_EMBED_MODEL,
            dim,
            source: `${base}.md`,
            md_size: fs.statSync(mdPath).size,
            built_at: new Date().toISOString(),
            chunks
        };
        fs.writeFileSync(`${p.bin}.tmp`, Buffer.from(vectors.buffer));
        fs.writeFileSync(`${p.json}.tmp`, JSON.stringify(meta), 'utf-8');
        fs.renameSync(`${p.bin}.tmp`, p.bin);
        fs.renameSync(`${p.json}.tmp`, p.json);
        _localVecCache.delete(p.bin);

        const seconds = Math.round((Date.now() - started) / 1000);
        console.log(`[Vector Local] Đã học ${base}: ${chunks.length} đoạn, ${dim} chiều, ${seconds}s`);
        return { success: true, chunks: chunks.length, dim, seconds };
    } catch (err) {
        console.error('[Vector Local] Lỗi tạo vector:', err);
        return { success: false, error: err.message || String(err) };
    }
});

ipcMain.handle('get-local-faiss-context', async (event, { username, query, currentQuery, selectedFiles, maxChunks = 5 }) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const targetDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss', safeUser);
        const docsDir = path.join(targetDir, 'docs');

        if (!fs.existsSync(docsDir)) {
            return { success: false, context: '' };
        }

        let files = fs.readdirSync(docsDir).filter(f => f.endsWith('.md'));
        if (!files.length) return { success: false, context: '' };

        // Bỏ dấu tiếng Việt để câu hỏi có dấu khớp được tên file không dấu
        const norm = (s) => String(s || '')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd').replace(/Đ/g, 'D')
            .toLowerCase();
        const tokenize = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
        const STOP = new Set(('la gi cua cho minh toi tao ban cuon sach quyen noi dung tom tat ve nay do co khong va cac '
            + 'nhung mot the nao duoc trong voi hay oi a nhe giup ke bao nhieu roi index tai lieu truyen tac pham '
            + 'giai thich hoi xin vui long cai con dang di nhu thi ma o tu den da se lai ra vao len khi ai sao '
            + 'tren duoi day kia ay nhe nha ha vay').split(' '));
        const baseOf = (f) => String(f || '').replace(/\.(md|pdf|docx?|txt|epub|mineru\.json)$/i, '');

        // Chỉ tìm trong các tài liệu người dùng đang tick (nếu có)
        if (Array.isArray(selectedFiles) && selectedFiles.length) {
            const wanted = new Set(selectedFiles.map(f => norm(baseOf(f))));
            const filtered = files.filter(f => wanted.has(norm(baseOf(f))));
            if (filtered.length) files = filtered;
        }

        // 1. Nhận ra tên sách được nhắc tới trong câu hỏi
        const longestRun = (qTokens, tTokens) => {
            let best = 0, bestHasContent = false;
            for (let i = 0; i < qTokens.length; i++) {
                for (let j = 0; j < tTokens.length; j++) {
                    let k = 0, hasContent = false;
                    while (i + k < qTokens.length && j + k < tTokens.length && qTokens[i + k] === tTokens[j + k]) {
                        if (!STOP.has(qTokens[i + k])) hasContent = true;
                        k++;
                    }
                    if (k > best || (k === best && hasContent && !bestHasContent)) { best = k; bestHasContent = hasContent; }
                }
            }
            return bestHasContent ? best : 0;
        };
        const detectBooks = (q) => {
            const qTokens = tokenize(q);
            if (!qTokens.length) return [];
            const scored = files.map(f => {
                const title = baseOf(f).split(' - ')[0];
                const tTokens = tokenize(title);
                const run = longestRun(qTokens, tTokens);
                const ratio = tTokens.length ? run / tTokens.length : 0;
                return { f, run, ratio };
            }).filter(x => x.run >= 3 || (x.run >= 2 && x.ratio >= 0.6));
            if (!scored.length) return [];
            const maxRun = Math.max(...scored.map(x => x.run));
            return scored.filter(x => x.run === maxRun)
                .sort((a, b) => b.ratio - a.ratio)
                .slice(0, 2).map(x => x.f);
        };
        let matchedBooks = detectBooks(currentQuery || query);
        if (!matchedBooks.length && currentQuery) matchedBooks = detectBooks(query);

        const searchFiles = matchedBooks.length ? matchedBooks : files;
        const titleTokens = new Set(matchedBooks.flatMap(f => tokenize(baseOf(f).split(' - ')[0])));
        const queryTerms = [...new Set(tokenize(query))].filter(t => t.length > 1 && !STOP.has(t) && !titleTokens.has(t));

        // 2a. TÌM THEO VECTOR (RAG): dùng vector đã tạo lúc học lại, cùng model embedding
        const vecBooks = searchFiles
            .map(f => ({ file: f, data: loadLocalBookVectors(username, baseOf(f)) }))
            .filter(b => b.data);
        const missingVectors = searchFiles.filter(f => !vecBooks.some(b => b.file === f));
        let vectorPieces = [];
        if (vecBooks.length) {
            const embedder = await getLocalEmbedder();
            const qOut = await embedder([`query: ${query}`], { pooling: 'mean', normalize: true });
            const q = qOut.data;
            const dim = q.length;
            const topK = Math.max(maxChunks, 8);
            const hits = [];
            for (const b of vecBooks) {
                const v = b.data.vectors;
                if (b.data.meta.dim !== dim) continue;
                const n = b.data.meta.chunks.length;
                for (let i = 0; i < n; i++) {
                    let s = 0;
                    const off = i * dim;
                    for (let k = 0; k < dim; k++) s += q[k] * v[off + k];
                    if (hits.length < topK) {
                        hits.push({ s, b, i });
                        if (hits.length === topK) hits.sort((x, y) => y.s - x.s);
                    } else if (s > hits[topK - 1].s) {
                        hits[topK - 1] = { s, b, i };
                        hits.sort((x, y) => y.s - x.s);
                    }
                }
            }
            hits.sort((x, y) => y.s - x.s);

            const vPieces = [];
            const usedIdx = new Set();
            if (matchedBooks.length) {
                // Câu hỏi nhắc tên sách: thêm phần mở đầu và đoạn rải đều cả cuốn để tóm tắt được mạch truyện
                const perBook = Math.max(1, Math.floor(12 / vecBooks.length));
                for (const b of vecBooks) {
                    const ch = b.data.meta.chunks;
                    vPieces.push({ file: b.file, label: 'Phần mở đầu', text: ch.slice(0, 4).join('\n') });
                    for (let s = 1; s <= Math.min(perBook, ch.length); s++) {
                        const idx = Math.min(ch.length - 1, Math.floor((s * ch.length) / (perBook + 1)));
                        const key = `${b.file}#${idx}`;
                        if (idx < 4 || usedIdx.has(key)) continue;
                        usedIdx.add(key);
                        vPieces.push({ file: b.file, label: `Trích đoạn ${Math.round((idx / ch.length) * 100)}% cuốn sách`, text: ch[idx] });
                    }
                }
            }
            for (const h of hits) {
                const key = `${h.b.file}#${h.i}`;
                if (usedIdx.has(key)) continue;
                usedIdx.add(key);
                vPieces.push({ file: h.b.file, label: `Đoạn liên quan (độ tương đồng ${h.s.toFixed(2)})`, text: h.b.data.meta.chunks[h.i] });
            }

            vectorPieces = vPieces;
            // Tất cả cuốn cần tìm đều đã có vector: trả kết quả vector luôn
            if (vPieces.length && !missingVectors.length) {
                const contextText = vPieces
                    .map(c => `[Tài liệu: ${c.file}${c.label ? ' | ' + c.label : ''}]\n${c.text}`)
                    .join('\n\n---\n\n');
                return { success: true, mode: 'vector', context: contextText, chunksCount: vPieces.length, matchedBooks, missingVectors };
            }
        }

        // 2b. DỰ PHÒNG: các cuốn chưa học lại (chưa có vector) thì tìm theo từ khóa như cũ
        // 2. Đọc và chia đoạn
        const keywordFiles = vecBooks.length ? missingVectors : searchFiles;
        const docs = keywordFiles.map(file => {
            const content = fs.readFileSync(path.join(docsDir, file), 'utf-8');
            const paragraphs = content.split(/\n\n+/).map(p => p.trim()).filter(p => p.length > 30);
            return { file, content, paragraphs, normParas: paragraphs.map(norm) };
        });

        // Chữ hiếm có trọng số cao hơn chữ phổ biến (IDF)
        const totalParas = docs.reduce((s, d) => s + d.paragraphs.length, 0) || 1;
        const idf = {};
        for (const t of queryTerms) {
            let df = 0;
            for (const d of docs) for (const np of d.normParas) if (np.includes(t)) df++;
            idf[t] = df ? Math.log(1 + totalParas / df) : 0;
        }

        const pieces = [];
        const CHUNK_LIMIT = 1800;
        const cut = (s, n) => (s.length > n ? s.slice(0, n) + '...' : s);

        if (matchedBooks.length) {
            // Cuốn được nhắc tới: phần mở đầu + các đoạn rải đều cả cuốn + đoạn khớp từ khóa
            const perBook = Math.max(1, Math.floor(16 / matchedBooks.length));
            for (const d of docs) {
                pieces.push({ file: d.file, label: 'Phần mở đầu', text: cut(d.content.trim(), 5000) });
                const n = d.paragraphs.length;
                const used = new Set();
                const samples = Math.min(perBook, n);
                for (let s = 1; s <= samples; s++) {
                    const idx = Math.min(n - 1, Math.floor((s * n) / (samples + 1)));
                    if (used.has(idx)) continue;
                    used.add(idx);
                    pieces.push({ file: d.file, label: `Trích đoạn ${Math.round((idx / n) * 100)}% cuốn sách`, text: cut(d.paragraphs[idx], CHUNK_LIMIT) });
                }
                if (queryTerms.length) {
                    const hits = d.normParas.map((np, i) => ({ i, score: queryTerms.reduce((s, t) => s + (np.includes(t) ? idf[t] : 0), 0) }))
                        .filter(h => h.score > 0 && !used.has(h.i))
                        .sort((a, b) => b.score - a.score).slice(0, maxChunks);
                    for (const h of hits) pieces.push({ file: d.file, label: 'Đoạn liên quan', text: cut(d.paragraphs[h.i], CHUNK_LIMIT) });
                }
            }
        } else if (queryTerms.length) {
            const scored = [];
            for (const d of docs) {
                d.normParas.forEach((np, i) => {
                    const score = queryTerms.reduce((s, t) => s + (np.includes(t) ? idf[t] : 0), 0);
                    if (score > 0) scored.push({ score, file: d.file, text: d.paragraphs[i] });
                });
            }
            scored.sort((a, b) => b.score - a.score);
            for (const c of scored.slice(0, maxChunks)) pieces.push({ file: c.file, label: '', text: cut(c.text, CHUNK_LIMIT) });
        }

        // Ghép kết quả vector (cuốn đã học lại) với kết quả từ khóa (cuốn chưa học lại)
        if (vectorPieces.length) pieces.unshift(...vectorPieces);
        if (!pieces.length) return { success: false, context: '', chunksCount: 0 };

        const contextText = pieces
            .map(c => `[Tài liệu: ${c.file}${c.label ? ' | ' + c.label : ''}]\n${c.text}`)
            .join('\n\n---\n\n');

        return { success: true, mode: vectorPieces.length ? 'mixed' : 'keyword', context: contextText, chunksCount: pieces.length, matchedBooks, missingVectors };
    } catch (e) {
        return { success: false, error: e.message, context: '' };
    }
});

ipcMain.handle('get-local-faiss-metadata', async (event, username) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const targetDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss', safeUser);
        const metaPath = path.join(targetDir, 'index_metadata.json');
        let filesMap = {};

        if (fs.existsSync(metaPath)) {
            try {
                const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
                filesMap = meta.files || {};
            } catch (e) {}
        }

        const docsDir = path.join(targetDir, 'docs');
        if (fs.existsSync(docsDir)) {
            const files = fs.readdirSync(docsDir);
            for (const f of files) {
                if (f.endsWith('.md')) {
                    const base = f.replace(/\.md$/, '');
                    const pdfName = `${base}.pdf`;
                    if (!filesMap[pdfName]) filesMap[pdfName] = { doc_type: 'qa_detailed' };
                    if (!filesMap[base]) filesMap[base] = { doc_type: 'qa_detailed' };
                    if (!filesMap[f]) filesMap[f] = { doc_type: 'qa_detailed' };
                }
            }
        }

        return { success: true, files: filesMap };
    } catch (e) {
        return { success: false, error: e.message, files: {} };
    }
});

// Đồng bộ toàn bộ tài liệu đã bóc tách + FAISS local lên server chatbot
ipcMain.handle('sync-local-faiss-to-server', async (event, { username, apiUrl, apiKey, docType }) => {
    const sendProgress = (payload) => {
        try { event.sender.send('faiss-sync-progress', payload); } catch (e) {}
    };
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const targetDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'faiss', safeUser);
        const docsDir = path.join(targetDir, 'docs');
        if (!fs.existsSync(docsDir) || !fs.readdirSync(docsDir).some(f => f.endsWith('.md'))) {
            return { success: false, error: 'Chưa có tài liệu đã học nào ở local để đồng bộ.' };
        }

        const baseUrl = String(apiUrl || '').replace(/\/$/, '');
        const headers = { 'content-type': 'application/json' };
        if (apiKey) headers['x-api-key'] = apiKey;

        const postJson = async (url, body) => {
            const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
            const text = await res.text();
            if (!res.ok) {
                // Cloudflare trả trang HTML dài khi 502/504, chỉ giữ mã lỗi cho dễ đọc
                const detail = /^\s*</.test(text) ? 'Gateway lỗi (Cloudflare)' : text.slice(0, 300);
                throw new Error(`HTTP ${res.status}: ${detail}`);
            }
            try { return JSON.parse(text); } catch (e) { return { raw: text }; }
        };

        // 0. Kiểm tra server đã deploy endpoint sync chưa (body rỗng: 422 = có, 404 = chưa)
        const probe = await fetch(`${baseUrl}/sync-local-manifest`, { method: 'POST', headers, body: '{}' }).catch(() => null);
        if (!probe) {
            return { success: false, error: `Không kết nối được server ${baseUrl}.` };
        }
        if (probe.status === 404) {
            return { success: false, error: `Server ${baseUrl} chưa có endpoint /sync-local-manifest. Hãy deploy chatbot.py mới và restart service.` };
        }

        // Băm sha256 theo stream để không nạp cả file 50MB+ vào RAM chỉ để hash
        const sha256File = (p) => new Promise((resolve, reject) => {
            const h = crypto.createHash('sha256');
            fs.createReadStream(p).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
        });

        const mdFiles = fs.existsSync(docsDir) ? fs.readdirSync(docsDir).filter(f => f.endsWith('.md')) : [];

        // 1. Lập manifest local và hỏi server file nào cần đẩy
        sendProgress({ current: 0, total: mdFiles.length, filename: 'Đang so sánh với server...' });
        const manifestFiles = [];
        for (const mdFile of mdFiles) {
            const base = mdFile.replace(/\.md$/, '');
            manifestFiles.push({ name: mdFile, sha256: await sha256File(path.join(docsDir, mdFile)) });
            const jsonName = `${base}.mineru.json`;
            if (fs.existsSync(path.join(docsDir, jsonName))) {
                manifestFiles.push({ name: jsonName, sha256: await sha256File(path.join(docsDir, jsonName)) });
            }
        }
        const manifest = await postJson(`${baseUrl}/sync-local-manifest`, {
            username,
            doc_type: docType,
            files: manifestFiles
        });
        const needSet = new Set(manifest.need || []);

        // Gom theo tài liệu: chỉ giữ tài liệu có .md hoặc .mineru.json cần đẩy
        const pending = mdFiles
            .map(mdFile => {
                const base = mdFile.replace(/\.md$/, '');
                return { base, needMd: needSet.has(mdFile), needJson: needSet.has(`${base}.mineru.json`) };
            })
            .filter(d => d.needMd || d.needJson);

        const skipped = mdFiles.length - pending.length;
        const total = pending.length;
        const synced = [];
        const failed = [];

        // 2. Chỉ đẩy phần thiếu hoặc đã thay đổi
        for (let i = 0; i < pending.length; i++) {
            const { base, needMd, needJson } = pending[i];
            sendProgress({ current: i + 1, total, filename: base });
            try {
                const markdown = needMd ? fs.readFileSync(path.join(docsDir, `${base}.md`), 'utf-8') : null;
                const content_json = needJson ? fs.readFileSync(path.join(docsDir, `${base}.mineru.json`), 'utf-8') : null;
                await postJson(`${baseUrl}/sync-local-doc`, {
                    username, doc_type: docType, filename: `${base}.pdf`, markdown, content_json
                });
                synced.push(`${base}.pdf`);
            } catch (err) {
                console.error(`[FAISS Sync] Lỗi đẩy ${base}:`, err.message);
                failed.push({ filename: base, error: err.message });
            }
        }

        // 3. Kiểm tra lại: hỏi manifest lần nữa, server phải có đủ toàn bộ file
        sendProgress({ current: total, total, filename: 'Đang kiểm tra lại dữ liệu trên server...' });
        const recheck = await postJson(`${baseUrl}/sync-local-manifest`, { username, doc_type: docType, files: manifestFiles });
        const stillMissing = recheck.need || [];
        if (stillMissing.length) {
            return {
                success: false,
                error: `Server vẫn thiếu hoặc lệch ${stillMissing.length} file: ${stillMissing.slice(0, 5).join(', ')}${stillMissing.length > 5 ? '...' : ''}`,
                failed, missing: stillMissing
            };
        }

        // 4. Server tự học (build FAISS) từ tài liệu đã sync, chờ đến khi đủ hết
        let status = await postJson(`${baseUrl}/sync-local-index`, { username, doc_type: docType });
        if (status && status.valid === undefined) {
            return { success: false, error: `Server ${baseUrl} chưa có endpoint /sync-local-index. Hãy deploy chatbot.py mới và restart service.` };
        }
        const startedAt = Date.now();
        const MAX_WAIT_MS = 2 * 60 * 60 * 1000;
        while (status.is_indexing || (!status.valid && status.total_docs > 0)) {
            if (Date.now() - startedAt > MAX_WAIT_MS) {
                return { success: false, error: 'Server học tài liệu quá 2 giờ chưa xong. Bấm Sync lại sau để kiểm tra tiếp.', failed };
            }
            const done = (status.indexed_docs || []).length;
            const prog = status.progress;
            sendProgress({
                current: done,
                total: status.total_docs || 0,
                filename: prog?.status ? `Server đang học: ${String(prog.status).replace(/^Đang xử lý:\s*/, '')}` : 'Server đang học tài liệu...'
            });
            await new Promise(r => setTimeout(r, 5000));
            status = await postJson(`${baseUrl}/sync-local-status`, { username, doc_type: docType });
            if (!status.is_indexing && !status.valid) {
                return { success: false, error: `Server học tài liệu thất bại: ${status.error || 'không rõ lỗi'}`, failed };
            }
        }

        const indexedCount = (status.indexed_docs || []).length;
        const missingDocs = status.missing_docs || [];
        const complete = failed.length === 0 && missingDocs.length === 0 && status.valid;
        console.log(`[FAISS Sync] Đẩy ${synced.length}, bỏ qua ${skipped}, lỗi ${failed.length}; server đã học ${indexedCount}/${status.total_docs} tài liệu, ${status.chunks} đoạn.`);
        return {
            success: complete,
            error: complete ? undefined : (missingDocs.length
                ? `Server chưa học được ${missingDocs.length} tài liệu: ${missingDocs.slice(0, 5).join(', ')}${missingDocs.length > 5 ? '...' : ''}`
                : `Lỗi đẩy ${failed.length} tài liệu: ${failed.map(f => f.filename).slice(0, 5).join(', ')}`),
            synced: synced.length,
            skipped,
            failed,
            missingDocs,
            indexedDocs: indexedCount,
            totalDocs: status.total_docs,
            chunks: status.chunks
        };
    } catch (err) {
        console.error('[FAISS Sync] Lỗi:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('save-local-chatbot-history', async (event, { username, threadId, messages, title }) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        if (!fs.existsSync(userChatDir)) {
            fs.mkdirSync(userChatDir, { recursive: true });
        }

        const threadFile = path.join(userChatDir, `thread_${threadId}.json`);
        fs.writeFileSync(threadFile, JSON.stringify(messages || [], null, 2), 'utf-8');

        // Cập nhật chỉ mục danh sách cuộc trò chuyện
        const indexFile = path.join(userChatDir, 'threads_index.json');
        let indexList = [];
        if (fs.existsSync(indexFile)) {
            try { indexList = JSON.parse(fs.readFileSync(indexFile, 'utf-8')); } catch (e) {}
        }
        const existingIdx = indexList.findIndex(t => String(t.id) === String(threadId));
        const dateStr = new Date().toLocaleDateString('vi-VN', {
            hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
        });
        const userMsgs = (messages || []).filter(m => m[2] === 'user');
        const lastUserMsg = userMsgs.length > 0 ? userMsgs[userMsgs.length - 1]?.[3] : null;
        const computedTitle = (lastUserMsg ? lastUserMsg.slice(0, 100) : null) || 
                              (title && title !== 'Hội thoại mới' && title !== 'admin' ? title.slice(0, 100) : null) || 
                              (title || 'Hội thoại mới');

        const threadItem = {
            id: threadId,
            title: computedTitle,
            updated_at: dateStr,
            messages_count: messages?.length || 0
        };
        if (existingIdx >= 0) {
            indexList[existingIdx] = threadItem;
        } else {
            indexList.unshift(threadItem);
        }
        fs.writeFileSync(indexFile, JSON.stringify(indexList, null, 2), 'utf-8');

        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-local-chatbot-history', async (event, { username, threadId }) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        const threadFile = path.join(userChatDir, `thread_${threadId}.json`);
        if (fs.existsSync(threadFile)) {
            const data = JSON.parse(fs.readFileSync(threadFile, 'utf-8'));
            return { success: true, messages: data };
        }
        return { success: false, messages: [] };
    } catch (e) {
        return { success: false, error: e.message, messages: [] };
    }
});

ipcMain.handle('list-local-chatbot-threads', async (event, username) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        const indexFile = path.join(userChatDir, 'threads_index.json');
        if (fs.existsSync(indexFile)) {
            const list = JSON.parse(fs.readFileSync(indexFile, 'utf-8'));
            return { success: true, threads: list || [] };
        }
        return { success: true, threads: [] };
    } catch (e) {
        return { success: false, error: e.message, threads: [] };
    }
});

ipcMain.handle('delete-local-chatbot-thread', async (event, { username, threadId }) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        const threadFile = path.join(userChatDir, `thread_${threadId}.json`);
        if (fs.existsSync(threadFile)) {
            fs.unlinkSync(threadFile);
        }

        const indexFile = path.join(userChatDir, 'threads_index.json');
        if (fs.existsSync(indexFile)) {
            let list = JSON.parse(fs.readFileSync(indexFile, 'utf-8')) || [];
            list = list.filter(t => String(t.id) !== String(threadId));
            fs.writeFileSync(indexFile, JSON.stringify(list, null, 2), 'utf-8');
        }

        // Lưu ID cuộc hội thoại đã xóa vào deleted_threads.json để không bao giờ bị server đồng bộ lại
        const deletedFile = path.join(userChatDir, 'deleted_threads.json');
        let deletedList = [];
        if (fs.existsSync(deletedFile)) {
            try { deletedList = JSON.parse(fs.readFileSync(deletedFile, 'utf-8')) || []; } catch (e) {}
        }
        if (!deletedList.includes(String(threadId))) {
            deletedList.push(String(threadId));
            fs.writeFileSync(deletedFile, JSON.stringify(deletedList, null, 2), 'utf-8');
        }

        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-local-deleted-chatbot-threads', async (event, username) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        const deletedFile = path.join(userChatDir, 'deleted_threads.json');
        if (fs.existsSync(deletedFile)) {
            const list = JSON.parse(fs.readFileSync(deletedFile, 'utf-8')) || [];
            return { success: true, deleted: list };
        }
        return { success: true, deleted: [] };
    } catch (e) {
        return { success: false, deleted: [] };
    }
});

ipcMain.handle('clear-all-local-chatbot-threads', async (event, username) => {
    try {
        const safeUser = (username || 'default_user').replace(/[^a-zA-Z0-9_-]/g, '_');
        const userChatDir = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'chatbot', safeUser);
        if (fs.existsSync(userChatDir)) {
            const indexFile = path.join(userChatDir, 'threads_index.json');
            let currentIds = [];
            if (fs.existsSync(indexFile)) {
                try {
                    const list = JSON.parse(fs.readFileSync(indexFile, 'utf-8')) || [];
                    currentIds = list.map(t => String(t.id));
                } catch (e) {}
            }

            const files = fs.readdirSync(userChatDir);
            for (const f of files) {
                if (f !== 'deleted_threads.json') {
                    try { fs.unlinkSync(path.join(userChatDir, f)); } catch (err) {}
                }
            }

            // Ghi nhớ tất cả các thread đã xóa
            const deletedFile = path.join(userChatDir, 'deleted_threads.json');
            let deletedList = [];
            if (fs.existsSync(deletedFile)) {
                try { deletedList = JSON.parse(fs.readFileSync(deletedFile, 'utf-8')) || []; } catch (e) {}
            }
            currentIds.forEach(id => {
                if (!deletedList.includes(id)) deletedList.push(id);
            });
            fs.writeFileSync(deletedFile, JSON.stringify(deletedList, null, 2), 'utf-8');
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

