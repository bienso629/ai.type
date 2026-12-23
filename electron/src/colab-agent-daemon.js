'use strict';

/**
 * Built-in Node.js Colab GPU Agent Daemon (http://127.0.0.1:7868).
 * Thay thế hoàn toàn dependency vào binary PyInstaller colab-agent-* rời (47MB)
 * để chạy ổn định trên mọi bản cài đặt Linux / macOS / Windows (CI, local, DEV).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const cp = require('child_process');

const DAEMON_VERSION = '1.1.0';

const DATA_DIR = path.join(os.homedir(), 'Documents', 'ai.type', 'data', 'colab');
const CONFIG_FILE = path.join(DATA_DIR, 'agent_config.json');
const COLAB_CLI_DIR = path.join(os.homedir(), '.config', 'colab-cli');
const ACCOUNTS_DIR = path.join(COLAB_CLI_DIR, 'accounts');
const ACCOUNTS_INDEX_FILE = path.join(ACCOUNTS_DIR, 'accounts.json');
const MAIN_TOKEN_FILE = path.join(COLAB_CLI_DIR, 'token.json');

const GOOGLE_OAUTH_CLIENT_ID =
    '764086051850-6qr4p6gpi6hn506pt8ejuq83di341hur.apps.googleusercontent.com';
const GOOGLE_OAUTH_CLIENT_SECRET = 'd-FL95Q19q7MQmFpd7hHD0Ty';
const GOOGLE_OAUTH_REDIRECT_URI =
    'https://sdk.cloud.google.com/applicationdefaultauthcode.html';
const PUBLIC_OAUTH_SCOPES = [
    'openid',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/cloud-platform',
    'https://www.googleapis.com/auth/colaboratory',
    'https://www.googleapis.com/auth/drive.file',
];

let _server = null;
let _serverPort = 7868;
let _serverHost = '127.0.0.1';
let _vaultLoader = null;
let _mcpClient = null;
let _activeStartPromise = null;
let _startGeneration = 0;
let _pendingOAuth = null; // { codeVerifier, state, createdAt }

const state = {
    version: DAEMON_VERSION,
    colabUrl: '',
    isConnected: false,
    gpuInfo: '',
    availableTools: [],
    lastHeartbeat: 0,
    sessionLogs: [],
};

function ensureDir(dirPath) {
    try {
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }
    } catch (_) {}
}

function addLog(msg) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const ts = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const entry = `[${ts}] ${msg}`;
    console.log(`[Colab Agent Daemon] ${entry}`);
    state.sessionLogs.push(entry);
    if (state.sessionLogs.length > 200) {
        state.sessionLogs.shift();
    }
}

function loadConfig() {
    ensureDir(DATA_DIR);
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
        }
    } catch (_) {}
    return {
        colab_url: '',
        last_connected: '',
        gpu_info: '',
        auto_connect: false,
    };
}

function saveConfig(cfg) {
    ensureDir(DATA_DIR);
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
    } catch (e) {
        console.error('[Colab Agent Daemon] Lỗi lưu agent_config.json:', e.message);
    }
}

function loadAccountsIndex() {
    ensureDir(ACCOUNTS_DIR);
    try {
        if (fs.existsSync(ACCOUNTS_INDEX_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_INDEX_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                return {
                    active_email: String(parsed.active_email || ''),
                    accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
                };
            }
        }
    } catch (_) {}
    return { active_email: '', accounts: [] };
}

function saveAccountsIndex(idx) {
    ensureDir(ACCOUNTS_DIR);
    try {
        fs.writeFileSync(ACCOUNTS_INDEX_FILE, JSON.stringify(idx, null, 2), 'utf8');
    } catch (e) {
        console.error('[Colab Agent Daemon] Lỗi lưu accounts.json:', e.message);
    }
}

function buildEnrichedPath() {
    const home = os.homedir();
    const sep = process.platform === 'win32' ? ';' : ':';
    const existing = String(process.env.PATH || '').split(sep).filter(Boolean);
    const extra = [];

    if (process.platform === 'win32') {
        const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
        const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        extra.push(
            path.join(home, '.local', 'bin'),
            path.join(localAppData, 'Programs', 'Python', 'Python312', 'Scripts'),
            path.join(localAppData, 'Programs', 'Python', 'Python311', 'Scripts'),
            path.join(localAppData, 'Programs', 'Python', 'Python310', 'Scripts'),
            path.join(appData, 'Python', 'Python312', 'Scripts'),
            path.join(appData, 'Python', 'Python311', 'Scripts'),
            path.join(appData, 'Python', 'Python310', 'Scripts'),
            path.join(home, 'miniconda3', 'Scripts'),
            path.join(home, 'anaconda3', 'Scripts'),
        );
    } else {
        extra.push(
            path.join(home, '.local', 'bin'),
            '/opt/homebrew/bin',
            '/usr/local/bin',
            '/usr/bin',
            '/bin',
            path.join(home, 'miniconda3', 'bin'),
            path.join(home, 'anaconda3', 'bin'),
        );
        // Quét thêm Python user bin trên macOS (~/Library/Python/*/bin)
        if (process.platform === 'darwin') {
            try {
                const pyLibDir = path.join(home, 'Library', 'Python');
                if (fs.existsSync(pyLibDir)) {
                    for (const ver of fs.readdirSync(pyLibDir)) {
                        const b = path.join(pyLibDir, ver, 'bin');
                        if (fs.existsSync(b)) extra.push(b);
                    }
                }
            } catch (_) {}
        }
    }

    const merged = [];
    const seen = new Set();
    for (const p of [...extra, ...existing]) {
        if (!p || seen.has(p)) continue;
        seen.add(p);
        merged.push(p);
    }
    return merged.join(sep);
}

function isExecutableFile(filePath) {
    try {
        const st = fs.statSync(filePath);
        if (!st.isFile()) return false;
        if (process.platform === 'win32') return true;
        fs.accessSync(filePath, fs.constants.X_OK);
        return true;
    } catch (_) {
        return false;
    }
}

function resolveColabCliBinary() {
    const sep = process.platform === 'win32' ? ';' : ':';
    const dirs = buildEnrichedPath().split(sep).filter(Boolean);
    const names =
        process.platform === 'win32'
            ? ['colab.exe', 'colab.cmd', 'colab.bat', 'colab']
            : ['colab'];

    for (const dir of dirs) {
        for (const name of names) {
            const candidate = path.join(dir, name);
            if (isExecutableFile(candidate)) {
                return candidate;
            }
        }
    }
    return null;
}

/**
 * Tìm kịch bản colab_mineru_mcp.py trên đĩa hoặc giải nén tạm từ vault.bin (trong bản đóng gói).
 */
function resolveColabMcpScript() {
    const diskCandidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'scripts', 'colab_mineru_mcp.py') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'colab_mineru_mcp.py') : null,
        path.join(__dirname, '..', 'scripts', 'colab_mineru_mcp.py'),
        path.join(os.homedir(), 'Documents', 'ai.type', 'plugins', 'colab_mineru_mcp.py'),
        path.join(os.homedir(), 'Documents', 'Projects', 'Typing', 'ai.type', 'electron', 'scripts', 'colab_mineru_mcp.py'),
        path.join(__dirname, '..', '..', '..', 'apps', 'plugins', 'colab', 'colab_mineru_mcp.py'),
    ].filter(Boolean);

    for (const p of diskCandidates) {
        try {
            if (fs.existsSync(p) && fs.statSync(p).isFile()) {
                return { scriptPath: p, tempFile: null };
            }
        } catch (_) {}
    }

    // Fallback: giải mã từ vault.bin (trong app.asar đóng gói) ra file tạm ngắn hạn
    if (_vaultLoader && typeof _vaultLoader.readVaultText === 'function') {
        try {
            const content = _vaultLoader.readVaultText('__internal__/colab_mineru_mcp.py');
            if (content && content.length > 200) {
                const tempPath = path.join(
                    os.tmpdir(),
                    `aitype_colab_mineru_mcp_${process.pid}_${Date.now()}.py`,
                );
                fs.writeFileSync(tempPath, content, 'utf8');
                return { scriptPath: tempPath, tempFile: tempPath };
            }
        } catch (e) {
            console.warn('[Colab Agent Daemon] Lỗi đọc colab_mineru_mcp.py từ vault:', e.message);
        }
    }

    return { scriptPath: null, tempFile: null };
}

function runCommandAsync(binPath, args, timeoutMs = 45000) {
    return new Promise((resolve) => {
        const isWinScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(binPath);
        const env = {
            ...process.env,
            PATH: buildEnrichedPath(),
            NO_COLOR: '1',
            FORCE_COLOR: '0',
            PYTHONIOENCODING: 'utf-8',
        };

        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let settled = false;

        let child;
        try {
            child = cp.spawn(binPath, args, {
                env,
                shell: isWinScript,
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (spawnErr) {
            return resolve({
                code: -1,
                stdout: '',
                stderr: spawnErr.message || String(spawnErr),
                timedOut: false,
            });
        }

        const timer = setTimeout(() => {
            if (settled) return;
            timedOut = true;
            try {
                child.kill('SIGTERM');
                setTimeout(() => {
                    try {
                        if (child && !child.killed) child.kill('SIGKILL');
                    } catch (_) {}
                }, 800);
            } catch (_) {}
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString('utf8');
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
        });

        const finish = (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ code: typeof code === 'number' ? code : -1, stdout, stderr, timedOut });
        };

        child.on('error', (err) => {
            stderr += `\n${err.message || String(err)}`;
            finish(-1);
        });
        child.on('close', (code) => finish(code));
    });
}

function formatColabCliError(rawErr) {
    const text = String(rawErr || '').trim();
    if (!text) return 'Lỗi tạo phiên Colab không xác định.';
    if (/TooManyAssignmentsError|Too many assignments|\b412\b/i.test(text)) {
        return 'Tài khoản Google đã đạt giới hạn cấp phát GPU hôm nay từ Google Colab. Vui lòng đổi sang tài khoản Google khác.';
    }
    if (/Unauthenticated|\b401\b|invalid_grant|Token has been expired|revoked/i.test(text)) {
        return 'Phiên đăng nhập Google Colab đã hết hạn. Vui lòng liên kết lại mã xác thực Google Colab.';
    }
    if (/ResourceExhausted|no accelerators|Cannot connect to GPU backend/i.test(text)) {
        return 'Google Colab hiện đang hết tài nguyên GPU T4 miễn phí. Vui lòng thử lại sau.';
    }
    if (/\b503\b|Service Unavailable/i.test(text)) {
        return 'Máy chủ Google Colab đang tạm quá tải (HTTP 503). Vui lòng thử lại sau ít phút.';
    }

    const cleanLines = text
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^[\s|│╭╮╰╯─]+|[\s|│╭╮╰╯─]+$/g, '').trim())
        .filter(
            (l) =>
                l &&
                l.length > 5 &&
                !l.startsWith('Traceback') &&
                !l.startsWith('File ') &&
                !l.includes('site-packages') &&
                !l.startsWith('[colab] A new version') &&
                !l.startsWith('[colab] Run ') &&
                !l.startsWith('[colab] To silence'),
        );
    const lastLine = cleanLines[cleanLines.length - 1];
    if (lastLine) return lastLine.slice(0, 180);
    return text.slice(0, 180);
}

async function probeColabTunnel(url) {
    const target = String(url || state.colabUrl || '').trim().replace(/\/+$/, '').replace(/\/sse$/i, '');
    if (!target) {
        return { success: false, error: 'Chưa có địa chỉ Colab URL' };
    }

    addLog(`Đang kiểm tra kết nối tới Colab: ${target}`);

    // Ưu tiên dùng colabMcpClient (có sẵn Cloudflare DoH lookup giải quyết DNS trycloudflare.com)
    if (_mcpClient && typeof _mcpClient.connect === 'function') {
        try {
            const conn = await _mcpClient.connect(target);
            if (conn && conn.success) {
                state.isConnected = true;
                state.colabUrl = target;
                state.gpuInfo = conn.gpu || 'NVIDIA GPU';
                state.availableTools = Array.isArray(conn.tools) ? conn.tools : [];
                state.lastHeartbeat = Date.now();

                const cfg = loadConfig();
                cfg.colab_url = target;
                cfg.last_connected = new Date().toISOString();
                cfg.gpu_info = state.gpuInfo;
                saveConfig(cfg);

                addLog(`Kết nối thành công! GPU: ${state.gpuInfo}`);
                return {
                    success: true,
                    colab_url: state.colabUrl,
                    gpu: state.gpuInfo,
                    tools: state.availableTools,
                };
            }
        } catch (err) {
            state.isConnected = false;
            addLog(`Kết nối qua MCP Client thất bại: ${err.message}`);
            return { success: false, error: err.message };
        }
    }

    // Fallback HTTP fetch trực tiếp
    try {
        const resp = await fetch(`${target}/status`, { signal: AbortSignal.timeout(8000) });
        if (resp.ok) {
            const data = await resp.json();
            state.isConnected = true;
            state.colabUrl = target;
            state.gpuInfo = data.gpu || 'NVIDIA GPU';
            state.availableTools = Array.isArray(data.tools) ? data.tools : [];
            state.lastHeartbeat = Date.now();

            const cfg = loadConfig();
            cfg.colab_url = target;
            cfg.last_connected = new Date().toISOString();
            cfg.gpu_info = state.gpuInfo;
            saveConfig(cfg);

            addLog(`Kết nối thành công! GPU: ${state.gpuInfo}`);
            return {
                success: true,
                colab_url: state.colabUrl,
                gpu: state.gpuInfo,
                tools: state.availableTools,
            };
        }
        state.isConnected = false;
        return { success: false, error: `Colab server trả về HTTP ${resp.status}` };
    } catch (e) {
        state.isConnected = false;
        addLog(`Kết nối thất bại: ${e.message}`);
        return { success: false, error: e.message };
    }
}

async function allocateGpuWithAccountRotation(colabBin) {
    const idx = loadAccountsIndex();
    const accounts = Array.isArray(idx.accounts) ? idx.accounts : [];
    const activeEmail = String(idx.active_email || '').trim();

    // Ưu tiên tài khoản active/ready trước, rồi mới tới các tài khoản chưa expired
    const healthy = [];
    const fallback = [];
    for (const acc of accounts) {
        const st = String(acc?.status || '').toLowerCase();
        if (st === 'ready' || st === 'active' || st === '') {
            if (acc.email === activeEmail) healthy.unshift(acc);
            else healthy.push(acc);
        } else if (st !== 'expired') {
            fallback.push(acc);
        }
    }
    const ordered = [...healthy, ...fallback];

    if (ordered.length === 0) {
        addLog('Đang tạo mới Colab VM GPU T4 (colab new -s aitype --gpu T4)...');
        const res = await runCommandAsync(colabBin, ['new', '-s', 'aitype', '--gpu', 'T4'], 60000);
        if (res.timedOut) {
            return {
                success: false,
                error: 'Google Colab phản hồi quá lâu (60s) khi cấp phát GPU T4. Vui lòng thử lại sau hoặc đổi tài khoản Google.',
            };
        }
        if (res.code !== 0) {
            return { success: false, error: formatColabCliError(`${res.stderr}\n${res.stdout}`) };
        }
        return { success: true };
    }

    let lastError = '';
    for (const acc of ordered) {
        const email = String(acc.email || '').trim();
        if (!email) continue;
        addLog(`Đang kiểm tra và kích hoạt tài khoản Colab: ${email}...`);

        const accFile = path.join(ACCOUNTS_DIR, `${email}.json`);
        if (fs.existsSync(accFile)) {
            ensureDir(COLAB_CLI_DIR);
            fs.copyFileSync(accFile, MAIN_TOKEN_FILE);
            idx.active_email = email;
            saveAccountsIndex(idx);
        }

        addLog(`Thử cấp phát Colab VM GPU T4 với tài khoản ${email}...`);
        const res = await runCommandAsync(colabBin, ['new', '-s', 'aitype', '--gpu', 'T4'], 60000);

        if (res.timedOut) {
            lastError = `Google Colab phản hồi quá lâu (60s) với tài khoản ${email}`;
            addLog(`${lastError}. Đang chuyển sang tài khoản tiếp theo...`);
            continue;
        }

        if (res.code === 0) {
            for (const a of idx.accounts) {
                if (a.email === email) a.status = 'active';
                else if (a.status === 'active') a.status = 'ready';
            }
            idx.active_email = email;
            saveAccountsIndex(idx);
            addLog(`Đã cấp phát máy ảo GPU T4 thành công với tài khoản: ${email}!`);
            return { success: true, active_email: email };
        }

        const rawOut = `${res.stderr || ''}\n${res.stdout || ''}`;
        const cleanErr = formatColabCliError(rawOut);
        lastError = cleanErr;

        if (/TooManyAssignmentsError|Too many assignments|\b412\b/i.test(rawOut)) {
            acc.status = 'limit_reached';
            saveAccountsIndex(idx);
            addLog(`Tài khoản ${email} đã đạt giới hạn quota Colab hôm nay. Đang chuyển sang tài khoản tiếp theo...`);
            continue;
        }
        if (/\b503\b|Service Unavailable|ResourceExhausted|no accelerators/i.test(rawOut)) {
            addLog(`Google Colab tạm quá tải với tài khoản ${email}. Đang thử tài khoản tiếp theo...`);
            continue;
        }
        if (/Unauthenticated|\b401\b|invalid_grant/i.test(rawOut)) {
            acc.status = 'expired';
            saveAccountsIndex(idx);
            addLog(`Tài khoản ${email} đã hết hạn phiên đăng nhập. Đang thử tài khoản tiếp theo...`);
            continue;
        }

        return { success: false, error: cleanErr };
    }

    return {
        success: false,
        error: `Không cấp phát được GPU T4 trên các tài khoản Google hiện có: ${lastError}`,
    };
}

async function startGpuSessionInternal() {
    const colabBin = resolveColabCliBinary();
    if (!colabBin) {
        return {
            success: false,
            error: 'Chưa tìm thấy công cụ dòng lệnh "colab" (colab-cli) trên máy. Vui lòng cài đặt colab-cli trước khi khởi chạy GPU T4.',
        };
    }

    const { scriptPath, tempFile } = resolveColabMcpScript();
    if (!scriptPath) {
        return {
            success: false,
            error: 'Không tìm thấy tệp kịch bản colab_mineru_mcp.py để khởi chạy máy chủ GPU trên Colab.',
        };
    }

    try {
        // 1. Kiểm tra phiên aitype hiện có (colab sessions sẽ tự động dọn phiên cũ đã hết hạn)
        addLog('Đang kiểm tra phiên Colab GPU hiện có...');
        const sRes = await runCommandAsync(colabBin, ['sessions'], 20000);
        const sessionsOut = `${sRes.stdout || ''}\n${sRes.stderr || ''}`;
        let hasAitype = /\baitype\b/.test(sRes.stdout || '');

        if (!hasAitype) {
            const allocRes = await allocateGpuWithAccountRotation(colabBin);
            if (!allocRes.success) {
                return allocRes;
            }
        } else {
            addLog(`Phát hiện phiên Colab 'aitype' đang hoạt động (${sessionsOut.trim().split('\n').pop() || 'ready'}).`);
        }

        // 2. Thực thi worker script trên Colab VM
        const execWorker = async () => {
            addLog('Đang khởi động MinerU GPU, OmniVoice & Cloudflare Tunnel trên Colab...');
            const eRes = await runCommandAsync(
                colabBin,
                ['exec', '-s', 'aitype', '-f', scriptPath, '--timeout', '120'],
                150000,
            );
            const out = `${eRes.stdout || ''}\n${eRes.stderr || ''}`;
            addLog(`Colab exec kết thúc (code=${eRes.code}, timedOut=${eRes.timedOut}).`);
            return { eRes, out };
        };

        let { eRes, out } = await execWorker();
        let match = out.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);

        // Nếu vừa tái sử dụng session 'aitype' cũ nhưng exec bị lỗi hết hạn/không có URL -> xóa session cũ, cấp phát mới và chạy lại 1 lần
        if (!match && hasAitype) {
            addLog('Phiên Colab cũ không phản hồi hoặc đã hết hạn. Đang giải phóng và cấp phát lại máy ảo GPU T4 mới...');
            await runCommandAsync(colabBin, ['stop', '-s', 'aitype'], 25000);
            const realloc = await allocateGpuWithAccountRotation(colabBin);
            if (!realloc.success) {
                return realloc;
            }
            const retryRes = await execWorker();
            eRes = retryRes.eRes;
            out = retryRes.out;
            match = out.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
        }

        if (!match) {
            if (eRes.timedOut) {
                return {
                    success: false,
                    error: 'Khởi chạy dịch vụ trên Colab GPU quá thời gian chờ (150s). Vui lòng thử bấm Khởi chạy GPU T4 lại.',
                };
            }
            const cleanErr = formatColabCliError(out);
            return {
                success: false,
                error: cleanErr || `Không tìm thấy URL Cloudflare trong phản hồi Colab: ${out.slice(0, 200)}`,
            };
        }

        const tunnelUrl = match[0];
        state.colabUrl = tunnelUrl;
        addLog(`Tìm thấy URL Colab Tunnel: ${tunnelUrl}. Đang kiểm tra kết nối & chờ DNS Cloudflare...`);

        // 3. Chờ DNS trycloudflare.com lan truyền (tối đa 12 phút, hủy ngay nếu người dùng bấm dừng)
        const myGen = _startGeneration;
        let lastConnRes = null;
        const earlyWaits = [2000, 3000, 4000, 5000, 6000, 8000, 10000];
        const maxWaitMs = 12 * 60 * 1000;
        const startedWaitAt = Date.now();
        let attempt = 0;
        while (Date.now() - startedWaitAt < maxWaitMs) {
            if (myGen !== _startGeneration) {
                return { success: false, error: 'Đã hủy khởi chạy Colab GPU.' };
            }
            const delayMs = attempt < earlyWaits.length ? earlyWaits[attempt] : 12000;
            await new Promise((r) => setTimeout(r, delayMs));
            if (myGen !== _startGeneration) {
                return { success: false, error: 'Đã hủy khởi chạy Colab GPU.' };
            }
            attempt++;
            lastConnRes = await probeColabTunnel(tunnelUrl);
            if (lastConnRes && lastConnRes.success) {
                return {
                    success: true,
                    url: tunnelUrl,
                    gpu: state.gpuInfo,
                    tools: state.availableTools,
                };
            }
            const elapsedSec = Math.round((Date.now() - startedWaitAt) / 1000);
            addLog(`Đang chờ DNS Cloudflare lan truyền (${elapsedSec}s/${Math.round(maxWaitMs / 1000)}s)...`);
        }

        return {
            success: false,
            url: tunnelUrl,
            gpu: state.gpuInfo,
            error: lastConnRes?.error || 'Đường hầm Cloudflare trên Colab chưa phản hồi sau 12 phút.',
        };
    } catch (e) {
        addLog(`Lỗi khởi chạy GPU: ${e.message}`);
        return { success: false, error: e.message || String(e) };
    } finally {
        if (tempFile) {
            try {
                fs.unlinkSync(tempFile);
            } catch (_) {}
        }
    }
}

async function startGpuSession() {
    if (_activeStartPromise) {
        return _activeStartPromise;
    }
    _activeStartPromise = startGpuSessionInternal().finally(() => {
        _activeStartPromise = null;
    });
    return _activeStartPromise;
}

async function stopGpuSession() {
    _startGeneration++;
    const colabBin = resolveColabCliBinary();
    state.isConnected = false;
    if (_mcpClient && typeof _mcpClient.disconnect === 'function') {
        try {
            _mcpClient.disconnect();
        } catch (_) {}
    }
    if (!colabBin) {
        return { success: true, stdout: '' };
    }
    addLog('Đang dừng Colab VM GPU (colab stop -s aitype)...');
    const res = await runCommandAsync(colabBin, ['stop', '-s', 'aitype'], 30000);
    return { success: true, stdout: res.stdout || '' };
}

function buildGoogleAuthUrl() {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const oauthState = crypto.randomBytes(16).toString('hex');
    _pendingOAuth = { codeVerifier: verifier, state: oauthState, createdAt: Date.now() };

    const params = new URLSearchParams({
        client_id: GOOGLE_OAUTH_CLIENT_ID,
        redirect_uri: GOOGLE_OAUTH_REDIRECT_URI,
        response_type: 'code',
        scope: PUBLIC_OAUTH_SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'select_account consent',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: oauthState,
    });
    return `https://accounts.google.com/o/oauth2/auth?${params.toString()}`;
}

async function exchangeGoogleToken(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) {
        return { success: false, error: 'Mã xác thực không hợp lệ.' };
    }

    const bodyParams = new URLSearchParams({
        code,
        client_id: GOOGLE_OAUTH_CLIENT_ID,
        client_secret: GOOGLE_OAUTH_CLIENT_SECRET,
        redirect_uri: GOOGLE_OAUTH_REDIRECT_URI,
        grant_type: 'authorization_code',
    });
    if (_pendingOAuth && _pendingOAuth.codeVerifier) {
        bodyParams.set('code_verifier', _pendingOAuth.codeVerifier);
    }

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString(),
        signal: AbortSignal.timeout(15000),
    });
    const tokenJson = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson.access_token) {
        return {
            success: false,
            error: tokenJson.error_description || tokenJson.error || 'Mã xác thực không hợp lệ hoặc đã hết hạn.',
        };
    }

    const expiryIso = tokenJson.expires_in
        ? new Date(Date.now() + Number(tokenJson.expires_in) * 1000).toISOString()
        : '';

    const savedToken = {
        token: tokenJson.access_token,
        refresh_token: tokenJson.refresh_token || '',
        token_uri: 'https://oauth2.googleapis.com/token',
        client_id: GOOGLE_OAUTH_CLIENT_ID,
        client_secret: GOOGLE_OAUTH_CLIENT_SECRET,
        scopes: PUBLIC_OAUTH_SCOPES,
        expiry: expiryIso,
    };

    let email = `user_${Math.floor(Date.now() / 1000)}@google.com`;
    let name = '';
    let picture = '';
    try {
        const uiResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
            signal: AbortSignal.timeout(10000),
        });
        if (uiResp.ok) {
            const ui = await uiResp.json();
            if (ui.email) email = ui.email;
            if (ui.name) name = ui.name;
            if (ui.picture) picture = ui.picture;
        }
    } catch (_) {}
    if (!name) name = email.split('@')[0];

    ensureDir(ACCOUNTS_DIR);
    ensureDir(COLAB_CLI_DIR);
    fs.writeFileSync(path.join(ACCOUNTS_DIR, `${email}.json`), JSON.stringify(savedToken, null, 2), 'utf8');
    fs.writeFileSync(MAIN_TOKEN_FILE, JSON.stringify(savedToken, null, 2), 'utf8');

    const idx = loadAccountsIndex();
    const existing = idx.accounts.find((a) => a.email === email);
    if (existing) {
        existing.name = name;
        existing.picture = picture;
        existing.status = 'ready';
    } else {
        idx.accounts.push({ email, name, picture, status: 'ready' });
    }
    idx.active_email = email;
    saveAccountsIndex(idx);
    _pendingOAuth = null;

    addLog(`Đã liên kết tài khoản Google Colab: ${email} (${name})`);
    return {
        success: true,
        message: `Đã liên kết tài khoản ${email} thành công!`,
        account: { email, name, picture },
        accounts: idx.accounts,
        active_email: email,
    };
}

function readJsonBody(req) {
    return new Promise((resolve) => {
        let raw = '';
        req.on('data', (chunk) => {
            raw += chunk.toString('utf8');
            if (raw.length > 50 * 1024 * 1024) {
                raw = raw.slice(0, 50 * 1024 * 1024);
            }
        });
        req.on('end', () => {
            if (!raw.trim()) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch (_) {
                resolve({});
            }
        });
        req.on('error', () => resolve({}));
    });
}

function sendJson(res, statusCode, data) {
    const payload = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*',
    });
    res.end(payload);
}

async function handleRequest(req, res) {
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': '*',
        });
        return res.end();
    }

    const reqUrl = new URL(req.url || '/', `http://${_serverHost}:${_serverPort}`);
    const pathname = reqUrl.pathname;

    try {
        if (req.method === 'GET' && pathname === '/') {
            return sendJson(res, 200, {
                app: 'ai.type-colab-agent',
                version: state.version,
                status: 'online',
                is_colab_connected: state.isConnected,
                colab_url: state.colabUrl,
                gpu: state.gpuInfo,
            });
        }

        if (req.method === 'GET' && pathname === '/status') {
            return sendJson(res, 200, {
                status: 'online',
                version: state.version,
                is_connected: state.isConnected,
                colab_url: state.colabUrl,
                gpu: state.gpuInfo,
                tools: state.availableTools,
                logs: state.sessionLogs.slice(-30),
            });
        }

        if (req.method === 'GET' && pathname === '/auth_status') {
            const idx = loadAccountsIndex();
            const isAuth = fs.existsSync(MAIN_TOKEN_FILE) && idx.accounts.length > 0;
            return sendJson(res, 200, {
                authenticated: isAuth,
                token_path: MAIN_TOKEN_FILE,
                active_email: idx.active_email || '',
                accounts: idx.accounts || [],
            });
        }

        if (req.method === 'GET' && pathname === '/auth_url') {
            return sendJson(res, 200, { success: true, auth_url: buildGoogleAuthUrl() });
        }

        if (req.method === 'POST' && pathname === '/exchange_token') {
            const body = await readJsonBody(req);
            const result = await exchangeGoogleToken(body.code);
            return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/switch_account') {
            const body = await readJsonBody(req);
            const targetEmail = String(body.email || '').trim();
            const accFile = path.join(ACCOUNTS_DIR, `${targetEmail}.json`);
            if (!targetEmail || !fs.existsSync(accFile)) {
                return sendJson(res, 200, {
                    success: false,
                    error: `Không tìm thấy token của tài khoản: ${targetEmail}`,
                });
            }
            ensureDir(COLAB_CLI_DIR);
            fs.copyFileSync(accFile, MAIN_TOKEN_FILE);
            const idx = loadAccountsIndex();
            idx.active_email = targetEmail;
            for (const acc of idx.accounts) {
                if (acc.email === targetEmail) acc.status = 'active';
                else if (acc.status === 'active') acc.status = 'ready';
            }
            saveAccountsIndex(idx);
            addLog(`Đã chuyển sang tài khoản Colab: ${targetEmail}`);
            return sendJson(res, 200, {
                success: true,
                active_email: targetEmail,
                accounts: idx.accounts,
            });
        }

        if (req.method === 'POST' && pathname === '/remove_account') {
            const body = await readJsonBody(req);
            const targetEmail = String(body.email || '').trim();
            const accFile = path.join(ACCOUNTS_DIR, `${targetEmail}.json`);
            try {
                if (fs.existsSync(accFile)) fs.unlinkSync(accFile);
            } catch (_) {}

            const idx = loadAccountsIndex();
            idx.accounts = idx.accounts.filter((a) => a.email !== targetEmail);
            if (idx.active_email === targetEmail) {
                if (idx.accounts.length > 0) {
                    const nextEmail = idx.accounts[0].email;
                    idx.active_email = nextEmail;
                    const nextFile = path.join(ACCOUNTS_DIR, `${nextEmail}.json`);
                    if (fs.existsSync(nextFile)) {
                        fs.copyFileSync(nextFile, MAIN_TOKEN_FILE);
                    }
                } else {
                    idx.active_email = '';
                    try {
                        if (fs.existsSync(MAIN_TOKEN_FILE)) fs.unlinkSync(MAIN_TOKEN_FILE);
                    } catch (_) {}
                }
            }
            saveAccountsIndex(idx);
            addLog(`Đã xóa tài khoản: ${targetEmail}`);
            return sendJson(res, 200, {
                success: true,
                active_email: idx.active_email,
                accounts: idx.accounts,
            });
        }

        if (req.method === 'POST' && pathname === '/start_gpu') {
            const result = await startGpuSession();
            return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/stop_gpu') {
            const result = await stopGpuSession();
            return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/connect') {
            const body = await readJsonBody(req);
            const result = await probeColabTunnel(body.url);
            return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/disconnect') {
            state.isConnected = false;
            if (_mcpClient && typeof _mcpClient.disconnect === 'function') {
                try {
                    _mcpClient.disconnect();
                } catch (_) {}
            }
            addLog('Đã ngắt kết nối với Colab');
            return sendJson(res, 200, { success: true });
        }

        if (req.method === 'POST' && pathname === '/register_tunnel') {
            const body = await readJsonBody(req);
            addLog(`Nhận webhook tự động từ Colab! URL: ${body.url}`);
            const conn = await probeColabTunnel(body.url);
            return sendJson(res, 200, { success: true, registered_url: body.url, connection: conn });
        }

        if (req.method === 'POST' && (pathname === '/execute_code' || pathname === '/parse_pdf')) {
            if (!state.colabUrl) {
                return sendJson(res, 400, { detail: 'Chưa kết nối tới máy chủ Colab' });
            }
            const body = await readJsonBody(req);
            const toolName = pathname === '/execute_code' ? 'execute_code' : 'build_faiss_from_pdf';
            const toolArgs =
                pathname === '/execute_code'
                    ? { code: body.code, language: body.language || 'python' }
                    : {
                          pdf_base64: body.pdf_base64,
                          filename: body.filename,
                          doc_type: body.doc_type || 'qa_detailed',
                          google_api_key: body.google_api_key || '',
                      };
            const resp = await fetch(`${state.colabUrl}/call_tool`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: toolName, arguments: toolArgs }),
                signal: AbortSignal.timeout(400000),
            });
            const data = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
            return sendJson(res, 200, data);
        }

        return sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
        console.error('[Colab Agent Daemon] Request error:', err);
        return sendJson(res, 500, { success: false, error: err?.message || String(err) });
    }
}

function startColabDaemonServer(options = {}) {
    if (options.vaultLoader) _vaultLoader = options.vaultLoader;
    if (options.mcpClient) _mcpClient = options.mcpClient;
    const port = Number(options.port) || 7868;
    const host = String(options.host || '127.0.0.1');

    if (_server && _server.listening) {
        return Promise.resolve({ running: true, port: _serverPort, host: _serverHost });
    }

    const cfg = loadConfig();
    if (!state.colabUrl && cfg.colab_url) {
        state.colabUrl = cfg.colab_url;
    }

    return new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
            handleRequest(req, res);
        });

        srv.on('error', (err) => {
            if (err && err.code === 'EADDRINUSE') {
                // Đã có một tiến trình daemon khác đang lắng nghe trên cổng 7868 -> tái sử dụng
                console.log(`[Colab Agent Daemon] Cổng ${port} đã có tiến trình khác đang chạy, tái sử dụng.`);
                return resolve({ running: true, reused: true, port, host });
            }
            console.error('[Colab Agent Daemon] Không thể khởi chạy HTTP server:', err.message);
            return resolve({ running: false, error: err.message });
        });

        srv.listen(port, host, () => {
            _server = srv;
            _serverPort = port;
            _serverHost = host;
            console.log(`[Colab Agent Daemon] Đã khởi chạy built-in Node.js daemon v${DAEMON_VERSION} tại http://${host}:${port}`);
            resolve({ running: true, port, host });
        });
    });
}

function stopColabDaemonServer() {
    if (_server) {
        try {
            _server.close();
        } catch (_) {}
        _server = null;
    }
    state.isConnected = false;
}

module.exports = {
    DAEMON_VERSION,
    startColabDaemonServer,
    stopColabDaemonServer,
    resolveColabCliBinary,
    resolveColabMcpScript,
    startGpuSession,
    stopGpuSession,
};
