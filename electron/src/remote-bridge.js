'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const express = require('express');
const WebSocket = require('ws');

const DEFAULT_PROD_PORT = 17980;
const DEFAULT_DEV_PORT = 17981;

// Cac kenh chi cho phep chay cuc bo tren Desktop (cam goi tu xa vi ly do bao mat / GUI / o dia)
const DENY_REMOTE_CHANNELS = new Set([
    'remote-bridge:get-info',
    'remote-bridge:rotate-token',
    'remote-bridge:set-token',
    'remote-bridge:set-enabled',
    'remote-bridge:set-public-url',
    'capcut:export-draft',
    'remote-flow:report-progress',
    'remote-flow:report-result',
    'app:install-update',
    'app:start-update',
    'app:cancel-update',
    'install-plugin',
    'uninstall-plugin',
    'open-external',
    'open-file-path',
    'show-item-in-folder',
    'select-folder-dialog',
    'select-local-file',
    'select-video-file',
    'exports:open-folder',
    'fonts:open-dir',
    'webtools:open-extension-folder',
    'webtools:rotate-bridge-token',
    'webtools:launch-chrome-app',
    'webtools:pick-chrome-app-shortcut',
    'webtools:pick-session-file',
    'launch-chrome-app-tool',
    'send-mass-emails',
    'register-license',
    'clear-all-cookies',
    'clear-google-cookies',
    'clear-webview-auth',
    'capture-app',
    'desktop-capturer-get-sources',
    'open-livestream-window',
    'close-livestream-window',
]);

const handlerRegistry = new Map();
let registryInstalled = false;

let serverInstances = [];
let wssInstance = null;
let wsPingInterval = null;
let activeConfig = null;
let activeConfigPath = '';
let activeMeta = { version: '0.0.0', dataDir: '', isDevInstance: false, resolveMediaPath: null, getMainWindow: null };
let activePort = null;
let allowedInvokeChannels = new Set();
let allowedOnChannels = new Set();
const wsClients = new Set();

const AUTH_WINDOW_MS = 60 * 1000;
const AUTH_MAX_FAILURES = 20;
const authFailures = new Map();

const MAX_FLOW_JOBS = 50;
const flowJobs = new Map();

function generateFlowJobId() {
    if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `flow_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
}

function getPublicFlowJob(job) {
    if (!job) return null;
    return {
        jobId: job.jobId,
        mode: job.mode,
        status: job.status,
        statusText: job.statusText || '',
        projectName: job.projectName || '',
        cancelRequested: !!job.cancelRequested,
        result: job.result || null,
        error: job.error || null,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
    };
}

function pruneFlowJobs() {
    if (flowJobs.size <= MAX_FLOW_JOBS) return;
    const entries = Array.from(flowJobs.values()).sort((a, b) => a.createdAt - b.createdAt);
    for (const entry of entries) {
        if (flowJobs.size <= MAX_FLOW_JOBS) break;
        if (entry.status === 'done' || entry.status === 'error' || entry.status === 'cancelled') {
            flowJobs.delete(entry.jobId);
        }
    }
}

function sendToDesktopMainWindow(channel, payload) {
    const win = typeof activeMeta.getMainWindow === 'function' ? activeMeta.getMainWindow() : null;
    if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) {
        return false;
    }
    win.webContents.send(channel, payload);
    return true;
}

function persistFlowImageIfNeeded(jobId, mode, result) {
    if (!result || typeof result !== 'object') return result;
    const out = { ...result };
    if (mode === 'image') {
        const mime = String(out.mimeType || 'image/png').toLowerCase();
        let rawBase64 = String(out.base64 || '').trim();
        if (!rawBase64 && typeof out.dataUrl === 'string' && out.dataUrl.includes(';base64,')) {
            rawBase64 = out.dataUrl.split(';base64,')[1] || '';
        }
        if (rawBase64 && activeMeta.dataDir) {
            const ext = mime.includes('jpeg') || mime.includes('jpg')
                ? '.jpg'
                : mime.includes('webp')
                    ? '.webp'
                    : '.png';
            const outDir = path.join(activeMeta.dataDir, 'uploads', 'remote-flow');
            fs.mkdirSync(outDir, { recursive: true });
            const safeId = String(jobId).replace(/[^a-zA-Z0-9_-]/g, '');
            const filePath = path.join(outDir, `${safeId}${ext}`);
            fs.writeFileSync(filePath, Buffer.from(rawBase64, 'base64'));
            const normalizedSlash = filePath.replace(/\\/g, '/');
            out.localPath = filePath;
            out.mediaUrl = normalizedSlash.startsWith('/') ? `file://${normalizedSlash}` : `file:///${normalizedSlash}`;
            // Bo chuoi base64/dataUrl nang khoi JSON/WebSocket; iPad tu tai byte qua /data/... khi can
            delete out.base64;
            delete out.dataUrl;
        }
    }
    return out;
}

/**
 * Boc ipcMain.handle de ghi nhan tat ca handler da dang ky ma khong can sua tung module.
 */
function installIpcRegistry(ipcMain) {
    if (!ipcMain || registryInstalled || typeof ipcMain.handle !== 'function') {
        return;
    }
    registryInstalled = true;
    const origHandle = ipcMain.handle.bind(ipcMain);
    ipcMain.handle = function patchedHandle(channel, listener) {
        if (typeof channel === 'string' && typeof listener === 'function') {
            handlerRegistry.set(channel, listener);
        }
        return origHandle(channel, listener);
    };
}

/**
 * Doc danh sach allowlist goc tu electron/preload.js (single source of truth).
 */
function loadAllowlistsFromPreload(preloadPath, allowlistPath) {
    const invokeSet = new Set();
    const onSet = new Set();
    // 1) Ưu tiên file JSON sạch sinh lúc build (tránh lỗi regex trượt trên dist/preload.js đã obfuscate)
    const jsonCandidates = [
        allowlistPath,
        path.join(__dirname, 'remote-allowlist.json'),
    ].filter(Boolean);
    for (const jp of jsonCandidates) {
        try {
            if (!fs.existsSync(jp)) continue;
            const parsed = JSON.parse(fs.readFileSync(jp, 'utf-8'));
            if (Array.isArray(parsed?.invoke)) parsed.invoke.forEach((c) => invokeSet.add(String(c)));
            if (Array.isArray(parsed?.on)) parsed.on.forEach((c) => onSet.add(String(c)));
            if (invokeSet.size > 0) {
                return { invokeSet, onSet };
            }
        } catch (err) {
            console.warn('[RemoteBridge] Khong doc duoc remote-allowlist.json:', err.message);
        }
    }
    // 2) Chế độ dev: đọc trực tiếp từ electron/preload.js chưa obfuscate
    try {
        const src = fs.readFileSync(preloadPath, 'utf-8');
        const parseSet = (varName, target) => {
            const re = new RegExp(`const\\s+${varName}\\s*=\\s*new\\s+Set\\(\\[([\\s\\S]*?)\\]\\)`, 'm');
            const m = src.match(re);
            if (!m) return;
            const itemRe = /['"]([^'"]+)['"]/g;
            let im;
            while ((im = itemRe.exec(m[1])) !== null) {
                target.add(im[1]);
            }
        };
        parseSet('ALLOWED_INVOKE_CHANNELS', invokeSet);
        parseSet('ALLOWED_ON_CHANNELS', onSet);
    } catch (err) {
        console.warn('[RemoteBridge] Khong doc duoc allowlist tu preload.js:', err.message);
    }
    return { invokeSet, onSet };
}

function generateToken() {
    return crypto.randomBytes(24).toString('hex');
}

function normalizePublicUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (_) {
        return null;
    }
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) return null;
    return parsed.origin.toLowerCase();
}

function getClientIp(req) {
    const cfIp = req && req.headers ? req.headers['cf-connecting-ip'] : '';
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
    const xff = req && req.headers ? req.headers['x-forwarded-for'] : '';
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
    return String(req?.socket?.remoteAddress || 'unknown');
}

function isAuthRateLimited(req) {
    const ip = getClientIp(req);
    const rec = authFailures.get(ip);
    if (!rec) return false;
    if (Date.now() - rec.windowStart > AUTH_WINDOW_MS) {
        authFailures.delete(ip);
        return false;
    }
    return rec.count >= AUTH_MAX_FAILURES;
}

function recordAuthFailure(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const rec = authFailures.get(ip);
    if (!rec || now - rec.windowStart > AUTH_WINDOW_MS) {
        if (authFailures.size > 5000) {
            for (const [k, v] of authFailures.entries()) {
                if (now - v.windowStart > AUTH_WINDOW_MS) authFailures.delete(k);
            }
        }
        authFailures.set(ip, { count: 1, windowStart: now });
        return;
    }
    rec.count += 1;
}

function clearAuthFailures(req) {
    authFailures.delete(getClientIp(req));
}

function readOrCreateConfig(configPath, defaultPort) {
    try {
        if (fs.existsSync(configPath)) {
            const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
            if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string' && parsed.token.length >= 8) {
                const publicUrl = typeof parsed.publicUrl === 'string'
                    ? (normalizePublicUrl(parsed.publicUrl) || '')
                    : '';
                return {
                    enabled: parsed.enabled !== false,
                    port: Number.isInteger(parsed.port) && parsed.port > 0 ? parsed.port : defaultPort,
                    token: parsed.token,
                    publicUrl,
                };
            }
        }
    } catch (_) {}

    const cfg = {
        enabled: true,
        port: defaultPort,
        token: generateToken(),
        publicUrl: '',
    };
    saveConfig(configPath, cfg);
    return cfg;
}

function saveConfig(configPath, cfg) {
    try {
        const dir = path.dirname(configPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch (err) {
        console.warn('[RemoteBridge] Khong luu duoc cau hinh:', err.message);
    }
}

function safeTokenEquals(provided, expected) {
    if (typeof provided !== 'string' || typeof expected !== 'string') return false;
    const a = Buffer.from(provided, 'utf-8');
    const b = Buffer.from(expected, 'utf-8');
    if (a.length !== b.length || a.length === 0) return false;
    try {
        return crypto.timingSafeEqual(a, b);
    } catch (_) {
        return false;
    }
}

function extractToken(req) {
    const auth = req.headers['authorization'] || req.headers['Authorization'];
    if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
        return auth.slice(7).trim();
    }
    const headerToken = req.headers['x-bridge-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
        return headerToken.trim();
    }
    try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        const q = u.searchParams.get('token');
        if (q) return q.trim();
    } catch (_) {}
    return '';
}

function isOriginAllowed(origin) {
    if (!origin || origin === 'null') return true;
    if (
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        origin === 'ionic://localhost' ||
        origin === 'file://' ||
        /^app:\/\//i.test(origin)
    ) {
        return true;
    }
    // Cho phép mọi ứng dụng Electron/Web chạy cục bộ (kể cả có port như http://localhost:4200 hoặc http://127.0.0.1:...)
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])(:\d+)?$/i.test(origin)) {
        return true;
    }
    if (/^https?:\/\/(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[a-z0-9.-]+\.ts\.net)(:\d+)?$/i.test(origin)) {
        return true;
    }
    if (activeConfig?.publicUrl && String(origin).toLowerCase() === activeConfig.publicUrl.toLowerCase()) {
        return true;
    }
    return false;
}

function isTailscaleIp(ip) {
    const m = String(ip || '').match(/^100\.(\d+)\.\d+\.\d+$/);
    if (!m) return false;
    const second = Number(m[1]);
    return second >= 64 && second <= 127;
}

function getTailscaleIp() {
    const ifaces = os.networkInterfaces();
    for (const [ifaceName, list] of Object.entries(ifaces)) {
        if (!Array.isArray(list)) continue;
        for (const info of list) {
            if (!info || info.family !== 'IPv4' || info.internal) continue;
            if (isTailscaleIp(info.address) || /tailscale/i.test(ifaceName)) {
                return info.address;
            }
        }
    }
    return '';
}

let cachedTailscaleDns = null;
function getTailscaleDnsName() {
    if (cachedTailscaleDns !== null) return cachedTailscaleDns;
    try {
        const raw = execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 1200 });
        const parsed = JSON.parse(raw);
        const dns = String(parsed?.Self?.DNSName || '').replace(/\.$/, '');
        cachedTailscaleDns = dns || '';
    } catch (_) {
        cachedTailscaleDns = '';
    }
    return cachedTailscaleDns;
}

function getBridgeInfo() {
    const port = activePort || (activeConfig ? activeConfig.port : DEFAULT_PROD_PORT);
    const tailscaleIp = getTailscaleIp();
    const tailscaleDns = tailscaleIp ? getTailscaleDnsName() : '';
    const tailscaleUrl = tailscaleIp ? `http://${tailscaleIp}:${port}` : '';
    const publicUrl = activeConfig?.publicUrl || '';
    const preferredUrl = publicUrl || tailscaleUrl || '';
    const localUrl = serverInstances.length > 0 ? `http://127.0.0.1:${port}` : '';
    const urls = [publicUrl, tailscaleUrl].filter(Boolean);
    const wsUrl = preferredUrl ? `${preferredUrl.replace(/^http/i, 'ws')}/events` : '';
    const dataBaseUrl = preferredUrl ? `${preferredUrl}/data` : '';

    const remoteAllowedCount = Array.from(allowedInvokeChannels).filter(
        (ch) => !DENY_REMOTE_CHANNELS.has(ch)
    ).length;

    return {
        ok: true,
        app: 'ai.type',
        version: activeMeta.version,
        hostname: os.hostname(),
        enabled: !!(activeConfig && activeConfig.enabled),
        running: serverInstances.length > 0,
        port,
        token: activeConfig ? activeConfig.token : '',
        channelsCount: remoteAllowedCount,
        registeredHandlersCount: handlerRegistry.size,
        eventChannelsCount: allowedOnChannels.size,
        connectedClients: wsClients.size,
        tailscaleIp,
        tailscaleDns,
        tailscaleUrl,
        publicUrl,
        localUrl,
        preferredUrl,
        urls,
        url: preferredUrl,
        wsUrl,
        dataBaseUrl,
        error: preferredUrl
            ? ''
            : 'Chưa phát hiện Tailscale (100.64.0.0/10) và chưa cấu hình địa chỉ HTTPS công khai.',
    };
}

function getPublicBridgeInfo() {
    const info = getBridgeInfo();
    const { token: _omitted, ...publicInfo } = info;
    return publicInfo;
}

function broadcastEvent(channel, data) {
    if (!wssInstance || wsClients.size === 0) return;
    if (!allowedOnChannels.has(channel)) return;
    const payload = JSON.stringify({ channel, data, ts: Date.now() });
    for (const ws of wsClients) {
        if (ws.readyState === WebSocket.OPEN) {
            try {
                ws.send(payload);
            } catch (_) {}
        }
    }
}

function createFakeEvent() {
    return {
        sender: {
            send: (channel, data) => broadcastEvent(channel, data),
            isDestroyed: () => false,
        },
        senderFrame: null,
        processId: process.pid,
        frameId: 0,
    };
}

function deserializeArgs(args) {
    if (!Array.isArray(args)) return [];
    return args.map((arg) => {
        if (arg && typeof arg === 'object' && arg.__aiTypeBinary === 'base64' && typeof arg.data === 'string') {
            return Buffer.from(arg.data, 'base64');
        }
        return arg;
    });
}

function serializeResult(val) {
    if (Buffer.isBuffer(val)) {
        return { __aiTypeBinary: 'base64', data: val.toString('base64') };
    }
    if (val instanceof Uint8Array) {
        return { __aiTypeBinary: 'base64', data: Buffer.from(val).toString('base64') };
    }
    return val;
}

function listenWithFallback(server, bindHost, startPort, maxTries = 5) {
    return new Promise((resolve, reject) => {
        let attempt = 0;
        const tryListen = (port) => {
            const onError = (err) => {
                server.removeListener('listening', onListening);
                if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && attempt < maxTries - 1) {
                    attempt += 1;
                    tryListen(port + 1);
                } else {
                    reject(err);
                }
            };
            const onListening = () => {
                server.removeListener('error', onError);
                resolve(port);
            };
            server.once('error', onError);
            server.once('listening', onListening);
            server.listen(port, bindHost);
        };
        tryListen(startPort);
    });
}

async function startRemoteBridgeServer() {
    if (serverInstances.length > 0) return getBridgeInfo();
    if (!activeConfig || !activeConfig.enabled) return getBridgeInfo();

    const tailscaleIp = getTailscaleIp();
    const expressApp = express();
    expressApp.use((req, res, next) => {
        const origin = req.headers.origin;
        if (isOriginAllowed(origin)) {
            if (origin) {
                res.setHeader('Access-Control-Allow-Origin', origin);
                res.setHeader('Vary', 'Origin');
            } else {
                res.setHeader('Access-Control-Allow-Origin', 'https://localhost');
            }
            res.setHeader('Access-Control-Allow-Credentials', 'true');
            res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Bridge-Token, Range, If-Range');
            res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
        }
        if (req.method === 'OPTIONS') {
            return res.sendStatus(204);
        }
        return next();
    });

    expressApp.use(express.json({ limit: '50mb' }));

    expressApp.get('/health', (_req, res) => {
        res.json({
            ok: true,
            app: 'ai.type',
            version: activeMeta.version,
            hostname: os.hostname(),
        });
    });

    const requireAuth = (req, res, next) => {
        if (isAuthRateLimited(req)) {
            return res.status(429).json({ ok: false, error: 'Too many failed authentication attempts. Please retry later.' });
        }
        const token = extractToken(req);
        if (!safeTokenEquals(token, activeConfig.token)) {
            recordAuthFailure(req);
            return res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing pairing token' });
        }
        clearAuthFailures(req);
        return next();
    };

    expressApp.get('/bridge-info', requireAuth, (_req, res) => {
        res.json(getPublicBridgeInfo());
    });

    expressApp.get('/channels', requireAuth, (_req, res) => {
        const allowed = Array.from(allowedInvokeChannels).filter(
            (ch) => !DENY_REMOTE_CHANNELS.has(ch) && handlerRegistry.has(ch)
        );
        res.json({ ok: true, invoke: allowed.sort(), events: Array.from(allowedOnChannels).sort() });
    });

    expressApp.post('/rpc/:channel', requireAuth, async (req, res) => {
        const channel = String(req.params.channel || '').trim();
        if (!channel || !allowedInvokeChannels.has(channel) || DENY_REMOTE_CHANNELS.has(channel)) {
            return res.status(403).json({
                ok: false,
                error: `Blocked remote IPC channel: ${channel}`,
            });
        }
        const handler = handlerRegistry.get(channel);
        if (!handler) {
            return res.status(404).json({
                ok: false,
                error: `IPC handler not registered on Desktop: ${channel}`,
            });
        }
        try {
            const rawArgs = req.body && Array.isArray(req.body.args) ? req.body.args : [];
            const args = deserializeArgs(rawArgs);
            const result = await handler(createFakeEvent(), ...args);
            return res.json({ ok: true, result: serializeResult(result) });
        } catch (err) {
            return res.status(500).json({
                ok: false,
                error: err && err.message ? err.message : String(err),
            });
        }
    });

    if (activeMeta.dataDir) {
        expressApp.use(
            '/data',
            requireAuth,
            express.static(activeMeta.dataDir, { dotfiles: 'deny', fallthrough: false })
        );
    }

    // Phục vụ tệp media cục bộ (file:///...) có hỗ trợ HTTP Range (206) cho <video>/<audio>/<img> trên iPad
    const SAFE_MEDIA_EXTS = new Set([
        '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif',
        '.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi',
        '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac',
        '.glb', '.gltf', '.bin', '.hdr', '.json', '.srt', '.vtt', '.pdf', '.txt',
    ]);
    const homeDir = os.homedir();
    const aiTypeHomeRoot = path.resolve(path.join(homeDir, 'Documents', 'ai.type'));
    const allowedMediaRoots = [
        activeMeta.dataDir ? path.resolve(activeMeta.dataDir) : '',
        aiTypeHomeRoot,
        path.resolve(path.join(homeDir, 'Documents')),
        path.resolve(path.join(homeDir, 'Downloads')),
        path.resolve(path.join(homeDir, 'Pictures')),
        path.resolve(path.join(homeDir, 'Videos')),
        path.resolve(path.join(homeDir, 'Music')),
        path.resolve(os.tmpdir()),
    ].filter(Boolean);
    const sendSafeMediaFile = (rawPath, res) => {
        if (!rawPath) {
            return res.status(400).json({ ok: false, error: 'Missing file path' });
        }
        const safePath = isInsideAllowedRoot(rawPath);
        if (!safePath) {
            return res.status(403).json({ ok: false, error: 'Path outside allowed media directories' });
        }
        const relSegments = safePath.split(path.sep);
        if (relSegments.some((seg) => seg && seg.startsWith('.'))) {
            return res.status(403).json({ ok: false, error: 'Hidden files or directories are not allowed' });
        }
        const ext = path.extname(safePath).toLowerCase();
        if (!SAFE_MEDIA_EXTS.has(ext)) {
            return res.status(403).json({ ok: false, error: `Unsupported media extension: ${ext}` });
        }
        return res.sendFile(safePath, { dotfiles: 'deny' }, (err) => {
            if (err && !res.headersSent) {
                res.status(err.statusCode || 404).json({ ok: false, error: 'File not found' });
            }
        });
    };
    const isInsideAllowedRoot = (candidate) => {
        const resolved = path.resolve(candidate);
        let real = resolved;
        try {
            real = fs.realpathSync(resolved);
        } catch (_) {
            return null;
        }
        for (const root of allowedMediaRoots) {
            let realRoot = root;
            try {
                realRoot = fs.realpathSync(root);
            } catch (_) {}
            const prefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
            if (real === realRoot || real.startsWith(prefix)) {
                return real;
            }
        }
        return null;
    };
    expressApp.get('/file', requireAuth, (req, res) => {
        const rawPath = String(req.query?.path || '').trim();
        return sendSafeMediaFile(rawPath, res);
    });

    // Hỗ trợ đầy đủ media://, media://SMART_FIND/..., media://AUTO_FIND/... và mediacors:// trên iPad vệ tinh
    expressApp.get('/media', requireAuth, (req, res) => {
        const rawMediaUrl = String(req.query?.u || '').trim().replace(/^(?:media|mediacors):\/+/i, '');
        if (!rawMediaUrl) {
            return res.status(400).json({ ok: false, error: 'Missing u parameter' });
        }
        if (typeof activeMeta.resolveMediaPath !== 'function') {
            return res.status(501).json({ ok: false, error: 'resolveMediaPath unavailable on Desktop' });
        }
        try {
            const resolvedPath = activeMeta.resolveMediaPath(rawMediaUrl);
            return sendSafeMediaFile(resolvedPath, res);
        } catch (err) {
            return res.status(404).json({ ok: false, error: err?.message || 'Media not found' });
        }
    });

    const wss = new WebSocket.Server({ noServer: true });
    const attachUpgradeHandler = (srv) => {
        srv.on('upgrade', (req, socket, head) => {
            let pathname = '/';
            try {
                pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
            } catch (_) {}
            if (pathname !== '/events') {
                socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
                socket.destroy();
                return;
            }
            if (isAuthRateLimited(req)) {
                socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
                socket.destroy();
                return;
            }
            const token = extractToken(req);
            if (!safeTokenEquals(token, activeConfig.token)) {
                recordAuthFailure(req);
                socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
                socket.destroy();
                return;
            }
            clearAuthFailures(req);
            wss.handleUpgrade(req, socket, head, (ws) => {
                wss.emit('connection', ws, req);
            });
        });
    };

    wss.on('connection', (ws) => {
        wsClients.add(ws);
        try {
            ws.send(JSON.stringify({
                channel: 'remote-bridge:hello',
                data: {
                    app: 'ai.type',
                    version: activeMeta.version,
                    hostname: os.hostname(),
                    port: activePort,
                },
                ts: Date.now(),
            }));
        } catch (_) {}
        ws.on('close', () => wsClients.delete(ws));
        ws.on('error', () => wsClients.delete(ws));
    });

    const loopbackServer = http.createServer(expressApp);
    attachUpgradeHandler(loopbackServer);
    const boundPort = await listenWithFallback(loopbackServer, '127.0.0.1', activeConfig.port);
    serverInstances.push(loopbackServer);

    let boundTailscale = false;
    if (tailscaleIp && tailscaleIp !== '127.0.0.1') {
        const tsServer = http.createServer(expressApp);
        attachUpgradeHandler(tsServer);
        try {
            await listenWithFallback(tsServer, tailscaleIp, boundPort, 1);
            serverInstances.push(tsServer);
            boundTailscale = true;
        } catch (err) {
            console.warn(`[RemoteBridge] Khong bind duoc Tailscale ${tailscaleIp}:${boundPort}:`, err.message);
            try { tsServer.close(); } catch (_) {}
        }
    }

    wsPingInterval = setInterval(() => {
        for (const ws of wsClients) {
            if (ws.readyState === WebSocket.OPEN) {
                try {
                    ws.ping();
                } catch (_) {}
            }
        }
    }, 30000);
    if (typeof wsPingInterval.unref === 'function') {
        wsPingInterval.unref();
    }

    wssInstance = wss;
    activePort = boundPort;
    const binds = [`http://127.0.0.1:${boundPort}`];
    if (boundTailscale) binds.push(`http://${tailscaleIp}:${boundPort}`);
    console.log(`[RemoteBridge] Running on ${binds.join(', ')}${activeConfig.publicUrl ? ` (publicUrl=${activeConfig.publicUrl})` : ''} (${handlerRegistry.size} handlers registered)`);
    return getBridgeInfo();
}

function stopRemoteBridge() {
    if (wsPingInterval) {
        clearInterval(wsPingInterval);
        wsPingInterval = null;
    }
    for (const ws of wsClients) {
        try {
            ws.close();
        } catch (_) {}
    }
    wsClients.clear();
    if (wssInstance) {
        try {
            wssInstance.close();
        } catch (_) {}
        wssInstance = null;
    }
    for (const srv of serverInstances) {
        try {
            srv.close();
        } catch (_) {}
    }
    serverInstances = [];
    activePort = null;
}

function registerRemoteBridgeIpcHandlers(ipcMain) {
    ipcMain.handle('remote-bridge:get-info', async () => getBridgeInfo());

    ipcMain.handle('remote-bridge:rotate-token', async () => {
        if (!activeConfig) {
            return { ok: false, error: 'Remote bridge not initialized' };
        }
        activeConfig.token = generateToken();
        saveConfig(activeConfigPath, activeConfig);
        for (const ws of wsClients) {
            try {
                ws.close(4001, 'Token rotated');
            } catch (_) {}
        }
        wsClients.clear();
        return getBridgeInfo();
    });

    ipcMain.handle('remote-bridge:set-token', async (_event, payload) => {
        if (!activeConfig) {
            return { ok: false, error: 'Remote bridge not initialized' };
        }
        const rawToken = typeof payload === 'string' ? payload : String(payload?.token || '');
        const cleanToken = rawToken.trim();
        if (cleanToken.length < 8) {
            return { ok: false, error: 'Mã token phải có ít nhất 8 ký tự.' };
        }
        if (/\s/.test(cleanToken)) {
            return { ok: false, error: 'Mã token không được chứa khoảng trắng.' };
        }
        if (cleanToken.length > 256) {
            return { ok: false, error: 'Mã token tối đa 256 ký tự.' };
        }
        activeConfig.token = cleanToken;
        saveConfig(activeConfigPath, activeConfig);
        for (const ws of wsClients) {
            try {
                ws.close(4001, 'Token updated');
            } catch (_) {}
        }
        wsClients.clear();
        return getBridgeInfo();
    });

    ipcMain.handle('remote-bridge:set-public-url', async (_event, payload) => {
        if (!activeConfig) {
            return { ok: false, error: 'Remote bridge not initialized' };
        }
        const rawUrl = typeof payload === 'string' ? payload : String(payload?.publicUrl ?? payload?.url ?? '');
        const normalized = normalizePublicUrl(rawUrl);
        if (normalized === null) {
            return {
                ok: false,
                error: 'Địa chỉ công khai phải dùng HTTPS hợp lệ (VD: https://bridge.type.vn), không kèm đường dẫn con.',
            };
        }
        activeConfig.publicUrl = normalized;
        saveConfig(activeConfigPath, activeConfig);
        return getBridgeInfo();
    });

    ipcMain.handle('remote-bridge:set-enabled', async (_event, payload) => {
        if (!activeConfig) {
            return { ok: false, error: 'Remote bridge not initialized' };
        }
        const enabled = typeof payload === 'boolean' ? payload : !!(payload && payload.enabled);
        activeConfig.enabled = enabled;
        if (payload && Number.isInteger(payload.port) && payload.port > 1024 && payload.port < 65535) {
            activeConfig.port = payload.port;
        }
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'publicUrl')) {
            const normalized = normalizePublicUrl(payload.publicUrl);
            if (normalized === null) {
                return {
                    ok: false,
                    error: 'Địa chỉ công khai phải dùng HTTPS hợp lệ (VD: https://bridge.type.vn), không kèm đường dẫn con.',
                };
            }
            activeConfig.publicUrl = normalized;
        }
        saveConfig(activeConfigPath, activeConfig);
        stopRemoteBridge();
        if (enabled) {
            await startRemoteBridgeServer();
        }
        return getBridgeInfo();
    });

    // Dieu phoi tac vu Google Flow tu iPad -> cua so Desktop (su dung <webview> that tren Desktop) -> WebSocket + polling
    ipcMain.handle('remote-flow:enqueue', async (_event, payload) => {
        const mode = payload?.mode === 'video' ? 'video' : payload?.mode === 'image' ? 'image' : '';
        if (!mode) {
            throw new Error('Chế độ Google Flow không hợp lệ (chỉ nhận image hoặc video).');
        }
        const params = payload?.params && typeof payload.params === 'object' ? payload.params : {};
        const jobId = generateFlowJobId();
        const now = Date.now();
        const job = {
            jobId,
            mode,
            status: 'queued',
            statusText: 'Đang chuyển tác vụ Google Flow sang Desktop...',
            projectName: String(params.projectName || ''),
            cancelRequested: false,
            result: null,
            error: null,
            createdAt: now,
            updatedAt: now,
        };
        const sent = sendToDesktopMainWindow('remote-flow:request', { jobId, mode, params });
        if (!sent) {
            throw new Error('Cửa sổ Desktop AI.Type chưa sẵn sàng để chạy Google Flow.');
        }
        flowJobs.set(jobId, job);
        pruneFlowJobs();
        const pub = getPublicFlowJob(job);
        broadcastEvent('remote-flow:progress', pub);
        return pub;
    });

    ipcMain.handle('remote-flow:get-job', async (_event, jobIdOrPayload) => {
        const jobId = typeof jobIdOrPayload === 'string'
            ? jobIdOrPayload.trim()
            : String(jobIdOrPayload?.jobId || '').trim();
        if (!jobId) return null;
        return getPublicFlowJob(flowJobs.get(jobId));
    });

    ipcMain.handle('remote-flow:cancel', async (_event, jobIdOrPayload) => {
        const jobId = typeof jobIdOrPayload === 'string'
            ? jobIdOrPayload.trim()
            : String(jobIdOrPayload?.jobId || '').trim();
        if (!jobId || !flowJobs.has(jobId)) {
            return { ok: false, error: 'Không tìm thấy tác vụ Google Flow.' };
        }
        const job = flowJobs.get(jobId);
        if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
            return { ok: true, job: getPublicFlowJob(job) };
        }
        job.cancelRequested = true;
        job.statusText = 'Đang hủy tiến trình Google Flow trên Desktop...';
        job.updatedAt = Date.now();
        sendToDesktopMainWindow('remote-flow:cancel-request', { jobId });
        const pub = getPublicFlowJob(job);
        broadcastEvent('remote-flow:progress', pub);
        return { ok: true, job: pub };
    });

    ipcMain.handle('remote-flow:report-progress', async (_event, payload) => {
        const jobId = String(payload?.jobId || '').trim();
        if (!jobId || !flowJobs.has(jobId)) return { ok: false };
        const job = flowJobs.get(jobId);
        if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
            return { ok: false };
        }
        if (payload?.status === 'running' || payload?.status === 'queued') {
            job.status = payload.status;
        }
        if (typeof payload?.statusText === 'string') {
            job.statusText = payload.statusText;
        }
        job.updatedAt = Date.now();
        broadcastEvent('remote-flow:progress', getPublicFlowJob(job));
        return { ok: true };
    });

    ipcMain.handle('remote-flow:report-result', async (_event, payload) => {
        const jobId = String(payload?.jobId || '').trim();
        if (!jobId || !flowJobs.has(jobId)) return { ok: false };
        const job = flowJobs.get(jobId);
        job.updatedAt = Date.now();
        if (payload?.ok) {
            job.status = 'done';
            job.statusText = job.mode === 'video' ? 'Đã dựng video xong trên Desktop.' : 'Đã tạo ảnh xong trên Desktop.';
            job.result = persistFlowImageIfNeeded(jobId, job.mode, payload.result);
            job.error = null;
        } else {
            const errMsg = String(payload?.error || 'Lỗi chạy Google Flow trên Desktop.');
            job.status = payload?.cancelled || job.cancelRequested ? 'cancelled' : 'error';
            job.statusText = errMsg;
            job.error = errMsg;
            job.result = null;
        }
        broadcastEvent('remote-flow:progress', getPublicFlowJob(job));
        return { ok: true };
    });
}

async function initRemoteBridge(options) {
    const {
        userDataDir,
        preloadPath,
        allowlistPath,
        dataDir,
        resolveMediaPath,
        getMainWindow,
        version = '0.0.0',
        isDevInstance = false,
        defaultPort = isDevInstance ? DEFAULT_DEV_PORT : DEFAULT_PROD_PORT,
        ipcMain,
    } = options;

    activeMeta = {
        version,
        dataDir: dataDir || '',
        isDevInstance,
        resolveMediaPath: typeof resolveMediaPath === 'function' ? resolveMediaPath : null,
        getMainWindow: typeof getMainWindow === 'function' ? getMainWindow : null,
    };
    activeConfigPath = path.join(userDataDir, 'remote-bridge.json');
    activeConfig = readOrCreateConfig(activeConfigPath, defaultPort);

    const lists = loadAllowlistsFromPreload(preloadPath, allowlistPath);
    allowedInvokeChannels = lists.invokeSet;
    allowedOnChannels = lists.onSet;

    if (ipcMain) {
        registerRemoteBridgeIpcHandlers(ipcMain);
    }

    if (activeConfig.enabled) {
        try {
            await startRemoteBridgeServer();
        } catch (err) {
            console.error('[RemoteBridge] Khoi dong that bai:', err.message);
        }
    }
    return getBridgeInfo();
}

module.exports = {
    installIpcRegistry,
    initRemoteBridge,
    startRemoteBridgeServer,
    stopRemoteBridge,
    broadcastEvent,
    getBridgeInfo,
    getPublicBridgeInfo,
    registerRemoteBridgeIpcHandlers,
    normalizePublicUrl,
    isOriginAllowed,
    DENY_REMOTE_CHANNELS,
};
