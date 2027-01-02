'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const US_PER_SEC = 1000000;
const DEFAULT_CAPCUT_VERSION = '10.1.0';
const DEFAULT_SCHEMA_VERSION = 360000;
const DEFAULT_NEW_VERSION = '110.0.0';

function upperUuid() {
    if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID().toUpperCase();
    }
    const b = crypto.randomBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = b.toString('hex').toUpperCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function toForwardSlashes(p) {
    return String(p || '').replace(/\\/g, '/');
}

function sanitizeFileSegment(name, fallback = 'AI_Type_Project') {
    const cleaned = String(name || '')
        .normalize('NFKC')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 64)
        .replace(/[. ]+$/g, '');
    return cleaned || fallback;
}

function formatTimestampTag(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function formatSrtTime(sec) {
    const msTotal = Math.max(0, Math.round(Number(sec || 0) * 1000));
    const h = Math.floor(msTotal / 3600000);
    const m = Math.floor((msTotal % 3600000) / 60000);
    const s = Math.floor((msTotal % 60000) / 1000);
    const ms = msTotal % 1000;
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

function buildSrtContent(textItems) {
    if (!Array.isArray(textItems) || textItems.length === 0) return '';
    return textItems
        .map((item, idx) => {
            const start = formatSrtTime(item.startSec);
            const end = formatSrtTime(Math.max(item.startSec + 0.1, item.endSec));
            return `${idx + 1}\n${start} --> ${end}\n${String(item.text || '').trim()}\n`;
        })
        .join('\n');
}

function getCanvasConfig(aspectRatio) {
    const r = String(aspectRatio || '16:9').trim();
    switch (r) {
        case '9:16':
            return { width: 1080, height: 1920, ratio: '9:16' };
        case '1:1':
            return { width: 1080, height: 1080, ratio: '1:1' };
        case '4:3':
            return { width: 1440, height: 1080, ratio: '4:3' };
        case '3:4':
            return { width: 1080, height: 1440, ratio: '3:4' };
        case '21:9':
            return { width: 2520, height: 1080, ratio: '21:9' };
        case '16:9':
        default:
            return { width: 1920, height: 1080, ratio: '16:9' };
    }
}

function readCustomDraftPathFromGlobalSetting() {
    const configCandidates = [];
    if (process.platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        configCandidates.push(path.join(localAppData, 'CapCut', 'User Data', 'Config', 'globalSetting'));
        configCandidates.push(path.join(os.homedir(), 'AppData', 'Local', 'CapCut', 'User Data', 'Config', 'globalSetting'));
    } else if (process.platform === 'darwin') {
        configCandidates.push(path.join(os.homedir(), 'Movies', 'CapCut', 'User Data', 'Config', 'globalSetting'));
    }
    for (const cfgPath of configCandidates) {
        if (!cfgPath || !fs.existsSync(cfgPath)) continue;
        try {
            const raw = fs.readFileSync(cfgPath, 'utf8');
            const m = raw.match(/currentCustomDraftPath\s*=\s*(.+)/i) || raw.match(/customDraftPath\s*=\s*(.+)/i);
            if (!m) continue;
            let val = m[1].trim().replace(/^["']|["']$/g, '').replace(/\\\\/g, '\\');
            if (!val) continue;
            // Mot so ban CapCut luu thu muc cha thay vi truc tiep com.lveditor.draft
            const normalized = path.resolve(val);
            if (fs.existsSync(normalized)) return normalized;
        } catch (_) {}
    }
    return '';
}

function detectCapCutDraftRoot(customDraftRoot) {
    const candidates = [];
    if (customDraftRoot && typeof customDraftRoot === 'string') {
        candidates.push({ dir: path.resolve(customDraftRoot), source: 'custom-arg' });
    }
    const globalCustom = readCustomDraftPathFromGlobalSetting();
    if (globalCustom) {
        const nested = path.join(globalCustom, 'com.lveditor.draft');
        if (fs.existsSync(nested)) {
            candidates.push({ dir: nested, source: 'globalSetting-nested' });
        }
        candidates.push({ dir: globalCustom, source: 'globalSetting' });
    }
    if (process.platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        candidates.push({
            dir: path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
            source: 'default-localappdata',
        });
        candidates.push({
            dir: path.join(os.homedir(), 'AppData', 'Local', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
            source: 'default-userprofile',
        });
    } else if (process.platform === 'darwin') {
        candidates.push({
            dir: path.join(os.homedir(), 'Movies', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
            source: 'default-macos',
        });
    }
    for (const item of candidates) {
        if (item.dir && fs.existsSync(item.dir)) {
            return { draftRoot: item.dir, isCapCutInstalledRoot: true, draftRootSource: item.source };
        }
    }
    if ((process.platform === 'win32' || process.platform === 'darwin') && candidates.length > 0) {
        const preferred = candidates[0].dir;
        const parentCapCut = path.resolve(preferred, '..', '..', '..');
        if (fs.existsSync(parentCapCut)) {
            try {
                fs.mkdirSync(preferred, { recursive: true });
                return { draftRoot: preferred, isCapCutInstalledRoot: true, draftRootSource: 'created-default' };
            } catch (_) {}
        }
    }
    const fallbackRoot = path.join(os.homedir(), 'Documents', 'ai.type', 'capcut-exports');
    fs.mkdirSync(fallbackRoot, { recursive: true });
    return { draftRoot: fallbackRoot, isCapCutInstalledRoot: false, draftRootSource: 'fallback-documents' };
}

function inspectInstalledDraftSchema(draftRoot) {
    const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
    const fallback = {
        version: DEFAULT_SCHEMA_VERSION,
        new_version: DEFAULT_NEW_VERSION,
        app_version: DEFAULT_CAPCUT_VERSION,
        matchedFromExisting: false,
        existingDraftFound: false,
        existingDraftEncrypted: false,
        existingDraftKeys: [],
        existingHasTimelinesDir: false,
        platform: {
            app_id: 359289,
            app_source: 'cc',
            app_version: DEFAULT_CAPCUT_VERSION,
            device_id: '',
            hard_disk_id: '',
            mac_address: '',
            os: osName,
            os_version: os.release ? String(os.release()) : '',
        },
    };
    if (!draftRoot || !fs.existsSync(draftRoot)) return fallback;
    try {
        const entries = fs.readdirSync(draftRoot, { withFileTypes: true })
            .filter((e) => e.isDirectory())
            .map((e) => {
                const folder = path.join(draftRoot, e.name);
                const timelinesProject = path.join(folder, 'Timelines', 'project.json');
                let timelineContent = '';
                if (fs.existsSync(timelinesProject)) {
                    try {
                        const proj = JSON.parse(fs.readFileSync(timelinesProject, 'utf8'));
                        const mainId = proj?.main_timeline_id;
                        if (mainId) {
                            const tc = path.join(folder, 'Timelines', String(mainId), 'draft_content.json');
                            const ti = path.join(folder, 'Timelines', String(mainId), 'draft_info.json');
                            timelineContent = fs.existsSync(tc) ? tc : (fs.existsSync(ti) ? ti : '');
                        }
                    } catch (_) {}
                }
                const contentFile = path.join(folder, 'draft_content.json');
                const infoFile = path.join(folder, 'draft_info.json');
                const candidate = timelineContent || (fs.existsSync(contentFile) ? contentFile : (fs.existsSync(infoFile) ? infoFile : ''));
                if (!candidate) return null;
                let mtimeMs = 0;
                try { mtimeMs = fs.statSync(candidate).mtimeMs; } catch (_) {}
                return { candidate, mtimeMs, hasTimelinesDir: fs.existsSync(timelinesProject) };
            })
            .filter(Boolean)
            .sort((a, b) => b.mtimeMs - a.mtimeMs);

        if (entries.length > 0) {
            fallback.existingDraftFound = true;
            fallback.existingHasTimelinesDir = entries[0].hasTimelinesDir;
        }
        for (const entry of entries.slice(0, 8)) {
            try {
                const raw = fs.readFileSync(entry.candidate, 'utf8').trim();
                if (!raw.startsWith('{')) {
                    fallback.existingDraftEncrypted = true;
                    continue;
                }
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object') continue;
                const matchedPlatform = parsed.platform && typeof parsed.platform === 'object'
                    ? { ...fallback.platform, ...parsed.platform }
                    : fallback.platform;
                return {
                    version: Number.isInteger(parsed.version) ? parsed.version : fallback.version,
                    new_version: typeof parsed.new_version === 'string' && parsed.new_version.trim()
                        ? parsed.new_version.trim()
                        : fallback.new_version,
                    app_version: typeof matchedPlatform.app_version === 'string' && matchedPlatform.app_version.trim()
                        ? matchedPlatform.app_version.trim()
                        : fallback.app_version,
                    matchedFromExisting: true,
                    existingDraftFound: true,
                    existingDraftEncrypted: false,
                    existingDraftKeys: Object.keys(parsed).slice(0, 50),
                    existingHasTimelinesDir: entry.hasTimelinesDir,
                    platform: matchedPlatform,
                };
            } catch (_) {
                fallback.existingDraftEncrypted = true;
            }
        }
    } catch (_) {}
    return fallback;
}

function isCapCutRunning() {
    try {
        if (process.platform === 'win32') {
            const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq CapCut.exe', '/NH'], {
                encoding: 'utf8',
                timeout: 4000,
                stdio: ['ignore', 'pipe', 'ignore'],
            });
            return /capcut\.exe/i.test(String(out || ''));
        }
        if (process.platform === 'darwin') {
            const out = execFileSync('pgrep', ['-x', 'CapCut'], {
                encoding: 'utf8',
                timeout: 3000,
                stdio: ['ignore', 'pipe', 'ignore'],
            });
            return String(out || '').trim().length > 0;
        }
    } catch (_) {}
    return false;
}

function guessExtFromUrlOrMime(rawUrl, contentType, fallbackExt) {
    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('video/mp4')) return '.mp4';
    if (ct.includes('video/webm')) return '.webm';
    if (ct.includes('video/quicktime')) return '.mov';
    if (ct.includes('audio/mpeg') || ct.includes('audio/mp3')) return '.mp3';
    if (ct.includes('audio/wav') || ct.includes('audio/x-wav')) return '.wav';
    if (ct.includes('audio/mp4') || ct.includes('audio/m4a')) return '.m4a';
    if (ct.includes('audio/ogg')) return '.ogg';
    if (ct.includes('audio/aac')) return '.aac';
    if (ct.includes('image/png')) return '.png';
    if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';
    if (ct.includes('image/webp')) return '.webp';
    if (ct.includes('image/gif')) return '.gif';
    try {
        const clean = String(rawUrl || '').split(/[?#]/)[0];
        const decoded = decodeURIComponent(clean);
        const u = decoded.includes('path=') ? new URL(rawUrl).searchParams.get('path') || decoded : decoded;
        const ext = path.extname(u).toLowerCase();
        if (/^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
    } catch (_) {}
    return fallbackExt;
}

function sanitizeErrorText(err, token) {
    let msg = err && err.message ? String(err.message) : String(err || 'Unknown error');
    if (token && String(token).length >= 6) {
        msg = msg.split(String(token)).join('[REDACTED]');
    }
    msg = msg.replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]');
    return msg;
}

function downloadHttpToFile(targetUrl, destBasePath, fallbackExt, headers = {}, redirectsLeft = 5) {
    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new URL(targetUrl);
        } catch (err) {
            return reject(new Error(`URL khong hop le: ${targetUrl.split('?')[0]}`));
        }
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.request(
            {
                hostname: parsed.hostname,
                port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
                path: `${parsed.pathname}${parsed.search}`,
                method: 'GET',
                family: 4,
                headers: {
                    'User-Agent': 'AI.Type-CapCut-Exporter/1.0',
                    ...headers,
                },
                timeout: 45000,
            },
            (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
                    res.resume();
                    const nextUrl = new URL(res.headers.location, targetUrl).toString();
                    return downloadHttpToFile(nextUrl, destBasePath, fallbackExt, {}, redirectsLeft - 1)
                        .then(resolve)
                        .catch(reject);
                }
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    return reject(new Error(`HTTP ${res.statusCode}`));
                }
                const ext = guessExtFromUrlOrMime(targetUrl, res.headers['content-type'], fallbackExt);
                const finalPath = `${destBasePath}${ext}`;
                const ws = fs.createWriteStream(finalPath);
                res.pipe(ws);
                ws.on('finish', () => ws.close(() => resolve(finalPath)));
                ws.on('error', (err) => {
                    try { fs.unlinkSync(finalPath); } catch (_) {}
                    reject(err);
                });
            },
        );
        req.on('timeout', () => req.destroy(new Error('Timeout tai tai nguyen')));
        req.on('error', reject);
        req.end();
    });
}

function resolveRemoteBridgeAssetUrl(rawUrl, bridgeUrl, bridgeToken) {
    const cleanBridge = String(bridgeUrl || '').trim().replace(/\/+$/, '');
    const s = String(rawUrl || '').trim();
    if (!s || !cleanBridge || !bridgeToken) return null;

    if (s.startsWith(cleanBridge + '/')) {
        return { url: s, headers: { Authorization: `Bearer ${bridgeToken}` } };
    }
    if (/^(?:media|mediacors):\/+/i.test(s)) {
        const rest = s.replace(/^(?:media|mediacors):\/+/i, '');
        return {
            url: `${cleanBridge}/media?u=${encodeURIComponent(rest)}`,
            headers: { Authorization: `Bearer ${bridgeToken}` },
        };
    }
    const localHttpMatch = s.match(/^https?:\/\/(?:localhost|127\.0\.0\.1):(?:5454|15454)(\/data\/.+)$/i);
    if (localHttpMatch) {
        return {
            url: `${cleanBridge}${localHttpMatch[1]}`,
            headers: { Authorization: `Bearer ${bridgeToken}` },
        };
    }
    if (/^file:\/\//i.test(s)) {
        const qIdx = s.search(/[?#]/);
        const rawPathPart = qIdx >= 0 ? s.slice(0, qIdx) : s;
        const suffixPart = qIdx >= 0 ? s.slice(qIdx) : '';
        let fsPath = rawPathPart.replace(/^file:\/\//i, '');
        try { fsPath = decodeURIComponent(fsPath); } catch (_) {}
        if (/^\/[a-zA-Z]:[\\/]/.test(fsPath)) fsPath = fsPath.slice(1);
        const normSlash = fsPath.replace(/\\/g, '/');
        const marker = '/ai.type/data/';
        const markerIdx = normSlash.toLowerCase().indexOf(marker);
        if (markerIdx >= 0) {
            const rel = normSlash.slice(markerIdx + marker.length);
            const encodedRel = rel.split('/').map((seg) => encodeURIComponent(seg)).join('/');
            return {
                url: `${cleanBridge}/data/${encodedRel}${suffixPart}`,
                headers: { Authorization: `Bearer ${bridgeToken}` },
            };
        }
        return {
            url: `${cleanBridge}/file?path=${encodeURIComponent(fsPath)}`,
            headers: { Authorization: `Bearer ${bridgeToken}` },
        };
    }
    return null;
}

function fileUrlToLocalPath(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!/^file:\/\//i.test(s)) return s;
    let fsPath = s.split(/[?#]/)[0].replace(/^file:\/\//i, '');
    try { fsPath = decodeURIComponent(fsPath); } catch (_) {}
    if (/^\/[a-zA-Z]:[\\/]/.test(fsPath)) fsPath = fsPath.slice(1);
    return path.normalize(fsPath);
}

async function fetchAssetToLocal(rawUrl, destBasePath, fallbackExt, opts = {}) {
    const s = String(rawUrl || '').trim();
    if (!s) throw new Error('Duong dan trong');
    const bridgeUrl = String(opts.bridgeUrl || '').trim().replace(/\/+$/, '');
    const bridgeToken = String(opts.bridgeToken || '').trim();

    // 1. data:...;base64,...
    if (s.startsWith('data:')) {
        const commaIdx = s.indexOf(',');
        if (commaIdx < 0) throw new Error('Data URL khong hop le');
        const meta = s.slice(5, commaIdx);
        const mime = meta.split(';')[0];
        const b64 = s.slice(commaIdx + 1);
        const ext = guessExtFromUrlOrMime('', mime, fallbackExt);
        const finalPath = `${destBasePath}${ext}`;
        fs.writeFileSync(finalPath, Buffer.from(b64, 'base64'));
        return finalPath;
    }

    // 2. Remote bridge URL mapping (khi app phu Windows tai file tu app chinh Linux)
    if (bridgeUrl && bridgeToken) {
        const remote = resolveRemoteBridgeAssetUrl(s, bridgeUrl, bridgeToken);
        if (remote) {
            return downloadHttpToFile(remote.url, destBasePath, fallbackExt, remote.headers);
        }
    }

    // 3. HTTP/HTTPS truc tiep (bo qua localhost neu co remote bridge da bat o buoc 2)
    if (/^https?:\/\//i.test(s)) {
        return downloadHttpToFile(s, destBasePath, fallbackExt);
    }

    // 4. Duong dan cuc bo hoac file://
    if (typeof opts.resolveMediaPath === 'function' && /^(?:media|mediacors):\/+/i.test(s)) {
        const resolved = opts.resolveMediaPath(s.replace(/^(?:media|mediacors):\/+/i, ''));
        if (resolved && fs.existsSync(resolved)) {
            const ext = guessExtFromUrlOrMime(resolved, '', fallbackExt);
            const finalPath = `${destBasePath}${ext}`;
            fs.copyFileSync(resolved, finalPath);
            return finalPath;
        }
    }

    const localCandidate = fileUrlToLocalPath(s);
    if (localCandidate && fs.existsSync(localCandidate) && fs.statSync(localCandidate).isFile()) {
        const ext = guessExtFromUrlOrMime(localCandidate, '', fallbackExt);
        const finalPath = `${destBasePath}${ext}`;
        fs.copyFileSync(localCandidate, finalPath);
        return finalPath;
    }

    throw new Error(`Khong tim thay tep nguon: ${s.split('?')[0].slice(0, 120)}`);
}

function probeMediaDurationSec(filePath, ffprobePath) {
    if (!ffprobePath || !filePath || !fs.existsSync(filePath)) return 0;
    try {
        const out = execFileSync(
            ffprobePath,
            ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
            { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        const val = parseFloat(String(out || '').trim());
        return Number.isFinite(val) && val > 0 ? val : 0;
    } catch (_) {
        return 0;
    }
}

function probeMediaDimensions(filePath, ffprobePath) {
    if (!ffprobePath || !filePath || !fs.existsSync(filePath)) return null;
    try {
        const out = execFileSync(
            ffprobePath,
            ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', filePath],
            { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        const m = String(out || '').trim().match(/^(\d+)x(\d+)$/);
        if (!m) return null;
        return { width: Number(m[1]), height: Number(m[2]) };
    } catch (_) {
        return null;
    }
}

function makeDefaultClip(transformY = 0) {
    return {
        alpha: 1.0,
        flip: { horizontal: false, vertical: false },
        rotation: 0.0,
        scale: { x: 1.0, y: 1.0 },
        transform: { x: 0.0, y: transformY },
    };
}

function makeSpeedMaterial(id) {
    return { curve_speed: null, id, mode: 0, speed: 1.0, type: 'speed' };
}

function makeCanvasMaterial(id) {
    return {
        album_image: '',
        blur: 0.0,
        color: '',
        id,
        image: '',
        image_id: '',
        image_name: '',
        source_platform: 0,
        team_id: '',
        type: 'canvas_color',
    };
}

function makeSoundChannelMapping(id) {
    return {
        audio_channel_mapping: 0,
        id,
        is_config_open: false,
        type: 'none',
    };
}

function makeVideoMaterial({ id, filePath, materialName, isPhoto, durationUs, width, height }) {
    return {
        audio_fade: null,
        category_id: '',
        category_name: 'local',
        check_flag: 63487,
        crop: {
            lower_left_x: 0.0,
            lower_left_y: 1.0,
            lower_right_x: 1.0,
            lower_right_y: 1.0,
            upper_left_x: 0.0,
            upper_left_y: 0.0,
            upper_right_x: 1.0,
            upper_right_y: 0.0,
        },
        crop_ratio: 'free',
        crop_scale: 1.0,
        duration: durationUs,
        extra_type_option: 0,
        formula_id: '',
        freeze: null,
        gameplay: null,
        has_audio: !isPhoto,
        height,
        id,
        intensifies_audio_path: '',
        intensifies_path: '',
        is_ai_generate_content: false,
        is_copyright: false,
        is_text_edit_overdub: false,
        is_unified_beauty_mode: false,
        local_id: '',
        local_material_id: id,
        material_id: '',
        material_name: materialName,
        material_url: '',
        matting: {
            flag: 0,
            has_use_quick_brush: false,
            has_use_quick_eraser: false,
            interactiveTime: [],
            path: '',
            strokes: [],
        },
        media_path: '',
        object_locked: null,
        origin_material_id: '',
        path: toForwardSlashes(filePath),
        picture_from: 'none',
        picture_set_category_id: '',
        picture_set_category_name: '',
        request_id: '',
        reverse_intensifies_path: '',
        reverse_path: '',
        smart_motion: null,
        source: 0,
        source_platform: 0,
        stable: { matrix_path: '', stable_level: 0, time_range: { duration: 0, start: 0 } },
        team_id: '',
        type: isPhoto ? 'photo' : 'video',
        unique_id: upperUuid(),
        video_algorithm: {
            algorithms: [],
            deflicker: null,
            motion_blur_config: null,
            noise_reduction: null,
            path: '',
            quality_enhance: null,
            time_range: null,
        },
        width,
    };
}

function makeAudioMaterial({ id, filePath, name, durationUs }) {
    return {
        app_id: 0,
        category_id: '',
        category_name: 'local',
        check_flag: 1,
        duration: durationUs,
        effect_id: '',
        formula_id: '',
        id,
        intensifies_path: '',
        is_ai_clone_tone: false,
        is_text_edit_overdub: false,
        is_ugc: false,
        local_material_id: id,
        music_id: '',
        name,
        path: toForwardSlashes(filePath),
        query: '',
        request_id: '',
        resource_id: '',
        search_id: '',
        source_from: '',
        source_platform: 0,
        team_id: '',
        text_id: '',
        tone_category_id: '',
        tone_category_name: '',
        tone_effect_id: '',
        tone_effect_name: '',
        tone_platform: '',
        tone_second_category_id: '',
        tone_second_category_name: '',
        tone_speaker: '',
        tone_type: '',
        type: 'extract_music',
        video_id: '',
        wave_points: [],
    };
}

function makeTextMaterial({ id, text }) {
    const cleanText = String(text || '').trim();
    const contentObj = {
        styles: [
            {
                bold: false,
                fill: {
                    alpha: 1.0,
                    content: {
                        render_type: 'solid',
                        solid: { alpha: 1.0, color: [1.0, 1.0, 1.0] },
                    },
                },
                font: { id: '', path: '' },
                italic: false,
                range: [0, cleanText.length],
                size: 7.0,
                strokes: [
                    {
                        alpha: 1.0,
                        content: {
                            render_type: 'solid',
                            solid: { alpha: 1.0, color: [0.0, 0.0, 0.0] },
                        },
                        width: 0.08,
                    },
                ],
                underline: false,
            },
        ],
        text: cleanText,
    };
    return {
        add_type: 0,
        alignment: 1,
        background_alpha: 0.0,
        background_color: '',
        background_fill: '',
        background_height: 0.14,
        background_horizontal_offset: 0.0,
        background_round_radius: 0.0,
        background_style: 0,
        background_vertical_offset: 0.0,
        background_width: 0.14,
        base_content: '',
        bold_width: 0.0,
        border_alpha: 1.0,
        border_color: '#000000',
        border_width: 0.08,
        caption_template_info: {
            category_id: '',
            category_name: '',
            effect_id: '',
            is_new: false,
            path: '',
            request_id: '',
            resource_id: '',
            resource_name: '',
            source_platform: 0,
        },
        check_flag: 7,
        combo_info: { text_templates: [] },
        content: JSON.stringify(contentObj),
        fixed_height: -1.0,
        fixed_width: -1.0,
        font_category_id: '',
        font_category_name: '',
        font_id: '',
        font_name: '',
        font_path: '',
        font_resource_id: '',
        font_size: 7.0,
        font_source_platform: 0,
        font_team_id: '',
        font_title: 'none',
        font_url: '',
        fonts: [],
        force_apply_line_max_width: false,
        global_alpha: 1.0,
        group_id: '',
        has_shadow: false,
        id,
        initial_scale: 1.0,
        inner_padding: -1.0,
        is_lyric_effect: false,
        is_rich_text: false,
        italic_degree: 0,
        ktv_color: '',
        language: '',
        layer_weight: 1,
        letter_spacing: 0.0,
        line_feed: 1,
        line_max_width: 0.82,
        line_spacing: 0.02,
        lyric_group_id: '',
        lyrics_template: { category_id: '', category_name: '', effect_id: '', path: '', request_id: '', resource_id: '', resource_name: '' },
        multi_language_current: 'none',
        name: '',
        original_size: [],
        preset_category: '',
        preset_category_id: '',
        preset_has_set_alignment: false,
        preset_id: '',
        preset_index: 0,
        preset_name: '',
        recognize_task_id: '',
        recognize_type: 0,
        relevance_segment: [],
        shadow_alpha: 0.9,
        shadow_angle: -45.0,
        shadow_color: '#000000',
        shadow_distance: 5.0,
        shadow_point: { x: 0.636, y: -0.636 },
        shadow_smoothing: 0.45,
        shape_clip_x: false,
        shape_clip_y: false,
        source_from: '',
        style_name: '',
        sub_type: 0,
        subtitle_keywords: null,
        subtitle_template_original_fontsize: 0.0,
        text_alpha: 1.0,
        text_color: '#FFFFFF',
        text_curve: null,
        text_preset_resource_id: '',
        text_size: 30,
        text_to_audio_ids: [],
        tts_auto_update: false,
        type: 'text',
        typesetting: 0,
        underline: false,
        underline_offset: 0.22,
        underline_width: 0.05,
        use_effect_default_color: true,
        words: { end_time: [], start_time: [], text: [] },
    };
}

function makeSegment({ id, materialId, targetStartUs, targetDurationUs, sourceDurationUs, extraMaterialRefs, clip, renderIndex, trackRenderIndex, isAudio = false, isText = false }) {
    return {
        caption_info: null,
        cartoon: false,
        clip: isAudio ? null : clip,
        common_keyframes: [],
        enable_adjust: !isAudio && !isText,
        enable_color_correct_adjust: false,
        enable_color_curves: true,
        enable_color_match_adjust: false,
        enable_color_wheels: true,
        enable_lut: !isAudio && !isText,
        enable_smart_color_adjust: false,
        extra_material_refs: extraMaterialRefs || [],
        group_id: '',
        hdr_settings: isAudio || isText ? null : { intensity: 1.0, mode: 1, nits: 1000 },
        id,
        intensifies_audio: false,
        is_placeholder: false,
        is_tone_modify: false,
        keyframe_refs: [],
        last_nonzero_volume: 1.0,
        material_id: materialId,
        render_index: renderIndex,
        responsive_layout: { enable: false, horizontal_pos_layout: 0, size_layout: 0, target_follow: '', vertical_pos_layout: 0 },
        reverse: false,
        source_timerange: isText ? null : { duration: sourceDurationUs, start: 0 },
        speed: 1.0,
        target_timerange: { duration: targetDurationUs, start: targetStartUs },
        template_id: '',
        template_scene: 'default',
        track_attribute: 0,
        track_render_index: trackRenderIndex,
        uniform_scale: isAudio ? null : { on: true, value: 1.0 },
        visible: true,
        volume: isText ? 0.0 : 1.0,
    };
}

function makeMetaMaterialEntry({ id, filePath, metetype, durationUs, width, height, nowSec, nowUs }) {
    return {
        create_time: nowSec,
        duration: durationUs,
        extra_info: path.basename(filePath),
        file_Path: toForwardSlashes(filePath),
        height: height || 0,
        id,
        import_time: nowSec,
        import_time_ms: nowUs,
        item_source: 1,
        md5: '',
        metetype,
        roughcut_time_range: { duration: -1, start: -1 },
        sub_time_range: { duration: -1, start: -1 },
        type: 0,
        width: width || 0,
    };
}

function registerInRootMetaInfo(draftRoot, defaultEntry) {
    const rootMetaPath = path.join(draftRoot, 'root_meta_info.json');
    let rootMeta = { all_draft_store: [], draft_ids: 0, root_path: toForwardSlashes(draftRoot) };
    let rootMetaExisted = false;
    if (fs.existsSync(rootMetaPath)) {
        rootMetaExisted = true;
        try {
            const bakPath = `${rootMetaPath}.bak_aitype`;
            if (!fs.existsSync(bakPath)) {
                fs.copyFileSync(rootMetaPath, bakPath);
            }
            const parsed = JSON.parse(fs.readFileSync(rootMetaPath, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                rootMeta = parsed;
            }
        } catch (err) {
            return { ok: false, error: `Khong doc duoc root_meta_info.json: ${err.message}`, rootMetaExisted };
        }
    }
    if (!Array.isArray(rootMeta.all_draft_store)) {
        rootMeta.all_draft_store = [];
    }

    // Clone chinh xac cau truc va kieu dau gach cheo (\ hay /) tu muc draft moi nhat do chinh CapCut tao
    const templateEntry = rootMeta.all_draft_store.find((d) => d && typeof d === 'object' && d.draft_fold_path);
    const useBackslash = !!(templateEntry && String(templateEntry.draft_fold_path).includes('\\') && !String(templateEntry.draft_fold_path).includes('/'));
    const fmtPath = (p) => (useBackslash ? path.normalize(p) : toForwardSlashes(p));
    const entry = templateEntry
        ? {
              ...templateEntry,
              ...defaultEntry,
              draft_cover: fmtPath(defaultEntry.draft_cover),
              draft_fold_path: fmtPath(defaultEntry.draft_fold_path),
              draft_json_file: fmtPath(defaultEntry.draft_json_file),
              draft_root_path: fmtPath(defaultEntry.draft_root_path),
              draft_is_invisible: false,
              tm_draft_removed: 0,
              draft_is_cloud_temp_draft: false,
              cloud_draft_sync: false,
          }
        : defaultEntry;

    if (templateEntry && templateEntry.draft_json_file && /draft_info\.json$/i.test(String(templateEntry.draft_json_file))) {
        const infoCandidate = path.join(path.normalize(defaultEntry.draft_fold_path), 'draft_info.json');
        entry.draft_json_file = fmtPath(infoCandidate);
    }

    rootMeta.all_draft_store = rootMeta.all_draft_store.filter((d) => d?.draft_id !== entry.draft_id && d?.draft_fold_path !== entry.draft_fold_path);
    rootMeta.all_draft_store.unshift(entry);
    rootMeta.draft_ids = Math.max(Number(rootMeta.draft_ids) || 0, rootMeta.all_draft_store.length);
    if (!rootMeta.root_path) rootMeta.root_path = fmtPath(draftRoot);

    const tmpPath = `${rootMetaPath}.tmp_${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(rootMeta, null, 2), 'utf8');
    fs.renameSync(tmpPath, rootMetaPath);
    return {
        ok: true,
        rootMetaExisted,
        totalDrafts: rootMeta.all_draft_store.length,
        usedTemplateKeys: templateEntry ? Object.keys(templateEntry) : [],
        usedBackslash: useBackslash,
    };
}

function findCapCutExecutable() {
    if (process.platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        const directCandidates = [
            path.join(localAppData, 'CapCut', 'Apps', 'CapCut.exe'),
            path.join(localAppData, 'CapCut', 'CapCut.exe'),
            'C:\\Program Files\\CapCut\\CapCut.exe',
            'C:\\Program Files (x86)\\CapCut\\CapCut.exe',
        ];
        for (const p of directCandidates) {
            if (fs.existsSync(p)) return p;
        }
        const appsDir = path.join(localAppData, 'CapCut', 'Apps');
        if (fs.existsSync(appsDir)) {
            try {
                const subdirs = fs.readdirSync(appsDir, { withFileTypes: true })
                    .filter((d) => d.isDirectory())
                    .map((d) => d.name)
                    .sort()
                    .reverse();
                for (const sub of subdirs) {
                    const exe = path.join(appsDir, sub, 'CapCut.exe');
                    if (fs.existsSync(exe)) return exe;
                }
            } catch (_) {}
        }
    } else if (process.platform === 'darwin') {
        if (fs.existsSync('/Applications/CapCut.app')) return '/Applications/CapCut.app';
    }
    return '';
}

function launchCapCutExecutable(exePath) {
    if (!exePath) return false;
    try {
        if (process.platform === 'darwin' && exePath.endsWith('.app')) {
            const child = spawn('open', ['-a', exePath], { detached: true, stdio: 'ignore' });
            child.unref();
            return true;
        }
        const child = spawn(exePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
        return true;
    } catch (_) {
        return false;
    }
}

async function exportCapCutDraft(payload = {}, options = {}) {
    const projectNameRaw = String(payload.projectName || 'AI.Type Video').trim() || 'AI.Type Video';
    const safeBase = sanitizeFileSegment(projectNameRaw, 'AI_Type_Video');
    const folderName = `${safeBase}_${formatTimestampTag()}`;
    const { draftRoot, isCapCutInstalledRoot, draftRootSource } = detectCapCutDraftRoot(payload.customDraftRoot);
    const schema = inspectInstalledDraftSchema(isCapCutInstalledRoot ? draftRoot : '');
    const capcutAlreadyRunning = isCapCutInstalledRoot ? isCapCutRunning() : false;
    const draftDir = path.join(draftRoot, folderName);
    const assetsDir = path.join(draftDir, 'assets');
    const imagesDir = path.join(assetsDir, 'images');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(imagesDir, { recursive: true });

    const canvasConfig = getCanvasConfig(payload.aspectRatio);
    const fps = Number(payload.fps) > 0 ? Number(payload.fps) : 30;
    const bridgeUrl = String(payload.bridgeUrl || '').trim().replace(/\/+$/, '');
    const bridgeToken = String(payload.bridgeToken || '').trim();
    const fetchOpts = {
        bridgeUrl,
        bridgeToken,
        resolveMediaPath: typeof options.resolveMediaPath === 'function' ? options.resolveMediaPath : null,
    };
    const ffprobePath = options.ffprobePath || '';

    const scenes = Array.isArray(payload.scenes) ? payload.scenes : [];
    const audios = Array.isArray(payload.audios) ? payload.audios : [];
    const texts = Array.isArray(payload.texts) ? payload.texts : [];
    const extraImages = Array.isArray(payload.images) ? payload.images : [];

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const nowUs = nowMs * 1000;
    const draftId = upperUuid();

    const warnings = [];
    const counts = { videos: 0, images: 0, audios: 0, texts: 0, failed: 0 };

    const materials = {
        audio_balances: [],
        audio_effects: [],
        audio_fades: [],
        audio_track_indexes: [],
        audios: [],
        beats: [],
        canvases: [],
        chromas: [],
        color_curves: [],
        digital_humans: [],
        drafts: [],
        effects: [],
        flowers: [],
        green_screens: [],
        handwrites: [],
        hsl: [],
        images: [],
        log_color_wheels: [],
        loudnesses: [],
        manual_deformations: [],
        masks: [],
        material_animations: [],
        material_colors: [],
        multi_language_refs: [],
        placeholders: [],
        plugin_effects: [],
        primary_color_wheels: [],
        realtime_denoises: [],
        shapes: [],
        smart_crops: [],
        smart_relights: [],
        sound_channel_mappings: [],
        speeds: [],
        stickers: [],
        tail_leaders: [],
        text_templates: [],
        texts: [],
        time_marks: [],
        transitions: [],
        video_effects: [],
        video_trackings: [],
        videos: [],
        vocal_beautifys: [],
        vocal_separations: [],
    };
    const metaMaterials = [];

    // 1. Video / Scene track
    const videoSegments = [];
    let sceneCursorSec = 0;
    for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i] || {};
        const targetDurSec = Math.max(0.5, Number(sc.durationSec) || 5);
        const startSec = Number.isFinite(Number(sc.startSec)) && Number(sc.startSec) >= 0 ? Number(sc.startSec) : sceneCursorSec;
        const padIdx = String(i + 1).padStart(2, '0');
        const label = sanitizeFileSegment(sc.title || `scene_${i + 1}`, `scene_${i + 1}`).replace(/\s+/g, '_').slice(0, 32);

        const videoUrl = String(sc.videoUrl || '').trim();
        const imageUrl = String(sc.imageUrl || '').trim();
        const chosenUrl = videoUrl || imageUrl;
        const isPhoto = !videoUrl && !!imageUrl;

        if (!chosenUrl) {
            sceneCursorSec = Math.max(sceneCursorSec, startSec + targetDurSec);
            continue;
        }

        try {
            const localPath = await fetchAssetToLocal(
                chosenUrl,
                path.join(assetsDir, `${padIdx}_${label}`),
                isPhoto ? '.png' : '.mp4',
                fetchOpts,
            );
            const probedDur = isPhoto ? 0 : probeMediaDurationSec(localPath, ffprobePath);
            const actualDurSec = !isPhoto && probedDur > 0 ? probedDur : targetDurSec;
            const dims = probeMediaDimensions(localPath, ffprobePath) || { width: canvasConfig.width, height: canvasConfig.height };
            const matId = upperUuid();
            const speedId = upperUuid();
            const canvasId = upperUuid();
            const scmId = upperUuid();
            const durationUs = Math.round(actualDurSec * US_PER_SEC);
            const startUs = Math.round(startSec * US_PER_SEC);

            materials.videos.push(
                makeVideoMaterial({
                    id: matId,
                    filePath: localPath,
                    materialName: path.basename(localPath),
                    isPhoto,
                    durationUs,
                    width: dims.width,
                    height: dims.height,
                }),
            );
            materials.speeds.push(makeSpeedMaterial(speedId));
            materials.canvases.push(makeCanvasMaterial(canvasId));
            materials.sound_channel_mappings.push(makeSoundChannelMapping(scmId));
            metaMaterials.push(
                makeMetaMaterialEntry({
                    id: matId,
                    filePath: localPath,
                    metetype: isPhoto ? 'photo' : 'video',
                    durationUs,
                    width: dims.width,
                    height: dims.height,
                    nowSec,
                    nowUs,
                }),
            );
            videoSegments.push(
                makeSegment({
                    id: upperUuid(),
                    materialId: matId,
                    targetStartUs: startUs,
                    targetDurationUs: durationUs,
                    sourceDurationUs: durationUs,
                    extraMaterialRefs: [speedId, canvasId, scmId],
                    clip: makeDefaultClip(0.0),
                    renderIndex: 0,
                    trackRenderIndex: 0,
                }),
            );
            if (isPhoto) counts.images += 1;
            else counts.videos += 1;
            sceneCursorSec = Math.max(sceneCursorSec, startSec + actualDurSec);
        } catch (err) {
            counts.failed += 1;
            warnings.push(`Scene ${i + 1}: ${sanitizeErrorText(err, bridgeToken)}`);
            sceneCursorSec = Math.max(sceneCursorSec, startSec + targetDurSec);
        }
    }

    // 2. Extra reference / style images (download + register in CapCut Media Pool)
    for (let i = 0; i < extraImages.length; i++) {
        const img = extraImages[i] || {};
        const url = String(img.url || '').trim();
        if (!url) continue;
        const padIdx = String(i + 1).padStart(2, '0');
        const label = sanitizeFileSegment(img.label || `ref_${i + 1}`, `ref_${i + 1}`).replace(/\s+/g, '_').slice(0, 32);
        try {
            const localPath = await fetchAssetToLocal(
                url,
                path.join(imagesDir, `${padIdx}_${label}`),
                '.png',
                fetchOpts,
            );
            const dims = probeMediaDimensions(localPath, ffprobePath) || { width: canvasConfig.width, height: canvasConfig.height };
            const matId = upperUuid();
            const durationUs = 5 * US_PER_SEC;
            materials.videos.push(
                makeVideoMaterial({
                    id: matId,
                    filePath: localPath,
                    materialName: path.basename(localPath),
                    isPhoto: true,
                    durationUs,
                    width: dims.width,
                    height: dims.height,
                }),
            );
            metaMaterials.push(
                makeMetaMaterialEntry({
                    id: matId,
                    filePath: localPath,
                    metetype: 'photo',
                    durationUs,
                    width: dims.width,
                    height: dims.height,
                    nowSec,
                    nowUs,
                }),
            );
            counts.images += 1;
        } catch (err) {
            counts.failed += 1;
            warnings.push(`Anh ${label}: ${sanitizeErrorText(err, bridgeToken)}`);
        }
    }

    // 3. Audio tracks (auto-stack non-overlapping lanes)
    const audioLanes = [];
    for (let i = 0; i < audios.length; i++) {
        const au = audios[i] || {};
        const url = String(au.url || '').trim();
        if (!url) continue;
        const padIdx = String(i + 1).padStart(2, '0');
        const label = sanitizeFileSegment(au.label || `audio_${i + 1}`, `audio_${i + 1}`).replace(/\s+/g, '_').slice(0, 32);
        const targetDurSec = Math.max(0.2, Number(au.durationSec) || 5);
        const startSec = Math.max(0, Number(au.startSec) || 0);
        try {
            const localPath = await fetchAssetToLocal(
                url,
                path.join(assetsDir, `audio_${padIdx}_${label}`),
                '.mp3',
                fetchOpts,
            );
            const probedDur = probeMediaDurationSec(localPath, ffprobePath);
            const actualDurSec = probedDur > 0 ? probedDur : targetDurSec;
            const matId = upperUuid();
            const speedId = upperUuid();
            const scmId = upperUuid();
            const startUs = Math.round(startSec * US_PER_SEC);
            const durationUs = Math.round(actualDurSec * US_PER_SEC);

            materials.audios.push(
                makeAudioMaterial({
                    id: matId,
                    filePath: localPath,
                    name: path.basename(localPath),
                    durationUs,
                }),
            );
            materials.speeds.push(makeSpeedMaterial(speedId));
            materials.sound_channel_mappings.push(makeSoundChannelMapping(scmId));
            metaMaterials.push(
                makeMetaMaterialEntry({
                    id: matId,
                    filePath: localPath,
                    metetype: 'music',
                    durationUs,
                    width: 0,
                    height: 0,
                    nowSec,
                    nowUs,
                }),
            );

            let lane = audioLanes.find((l) => l.endUs <= startUs);
            if (!lane) {
                lane = { endUs: 0, segments: [] };
                audioLanes.push(lane);
            }
            const laneTrackIndex = 1 + audioLanes.indexOf(lane);
            lane.segments.push(
                makeSegment({
                    id: upperUuid(),
                    materialId: matId,
                    targetStartUs: startUs,
                    targetDurationUs: durationUs,
                    sourceDurationUs: durationUs,
                    extraMaterialRefs: [speedId, scmId],
                    clip: null,
                    renderIndex: 0,
                    trackRenderIndex: laneTrackIndex,
                    isAudio: true,
                }),
            );
            lane.endUs = startUs + durationUs;
            counts.audios += 1;
        } catch (err) {
            counts.failed += 1;
            warnings.push(`Audio ${i + 1}: ${sanitizeErrorText(err, bridgeToken)}`);
        }
    }

    // 4. Text / subtitle track (+ SRT backup)
    const textSegments = [];
    const srtEntries = [];
    const textTrackIndex = 1 + audioLanes.length;
    let lastTextEndUs = 0;
    for (let i = 0; i < texts.length; i++) {
        const tx = texts[i] || {};
        const cleanText = String(tx.text || '').trim();
        if (!cleanText) continue;
        const startSec = Math.max(0, Number(tx.startSec) || 0);
        const durSec = Math.max(0.5, Number(tx.durationSec) || 4);
        let startUs = Math.round(startSec * US_PER_SEC);
        if (startUs < lastTextEndUs) startUs = lastTextEndUs;
        const durationUs = Math.round(durSec * US_PER_SEC);
        const matId = upperUuid();

        materials.texts.push(makeTextMaterial({ id: matId, text: cleanText }));
        textSegments.push(
            makeSegment({
                id: upperUuid(),
                materialId: matId,
                targetStartUs: startUs,
                targetDurationUs: durationUs,
                sourceDurationUs: durationUs,
                extraMaterialRefs: [],
                clip: makeDefaultClip(-0.78),
                renderIndex: 14000 + i,
                trackRenderIndex: textTrackIndex,
                isText: true,
            }),
        );
        lastTextEndUs = startUs + durationUs;
        srtEntries.push({
            startSec: startUs / US_PER_SEC,
            endSec: lastTextEndUs / US_PER_SEC,
            text: cleanText,
        });
        counts.texts += 1;
    }

    // 5. Assemble tracks
    const tracks = [];
    if (videoSegments.length > 0) {
        tracks.push({ attribute: 0, flag: 0, id: upperUuid(), is_default_name: true, name: '', segments: videoSegments, type: 'video' });
    }
    for (const lane of audioLanes) {
        if (lane.segments.length > 0) {
            tracks.push({ attribute: 0, flag: 0, id: upperUuid(), is_default_name: true, name: '', segments: lane.segments, type: 'audio' });
        }
    }
    if (textSegments.length > 0) {
        tracks.push({ attribute: 0, flag: 0, id: upperUuid(), is_default_name: true, name: '', segments: textSegments, type: 'text' });
    }

    let totalDurationUs = 0;
    for (const tr of tracks) {
        for (const seg of tr.segments) {
            const end = (seg.target_timerange?.start || 0) + (seg.target_timerange?.duration || 0);
            if (end > totalDurationUs) totalDurationUs = end;
        }
    }

    const draftContent = {
        canvas_config: canvasConfig,
        color_space: 0,
        config: {
            adjust_max_index: 1,
            attachment_info: [],
            combination_max_index: 1,
            export_range: null,
            extract_audio_last_index: 1,
            lyrics_recognition_id: '',
            lyrics_sync: true,
            lyrics_taskinfo: [],
            maintrack_adsorb: true,
            material_save_mode: 0,
            multi_language_current: 'none',
            multi_language_list: [],
            multi_language_main: 'none',
            multi_language_mode: 'none',
            original_sound_last_index: 1,
            record_audio_last_index: 1,
            sticker_max_index: 1,
            subtitle_keywords_config: null,
            subtitle_recognition_id: '',
            subtitle_sync: true,
            subtitle_taskinfo: [],
            system_font_list: [],
            video_mute: false,
            zoom_info_params: null,
        },
        cover: null,
        create_time: nowSec,
        duration: totalDurationUs,
        extra_info: null,
        fps,
        free_render_index_mode_on: false,
        group_container: null,
        id: draftId,
        keyframe_graph_list: [],
        keyframes: {
            adjusts: [],
            audios: [],
            effects: [],
            filters: [],
            handwrites: [],
            stickers: [],
            texts: [],
            videos: [],
        },
        last_modified_platform: schema.platform,
        materials,
        mutable_config: null,
        name: projectNameRaw,
        new_version: schema.new_version,
        platform: schema.platform,
        relationships: [],
        render_index_track_mode_on: true,
        retouch_cover: null,
        source: 'default',
        static_cover_image_path: '',
        time_marks: null,
        tracks,
        update_time: nowSec,
        version: schema.version,
    };

    const draftMetaInfo = {
        cloud_package_completed_time: '',
        draft_cloud_capcut_purchase_info: '',
        draft_cloud_last_action_download: false,
        draft_cloud_materials: [],
        draft_cloud_purchase_info: '',
        draft_cloud_template_id: '',
        draft_cloud_tutorial_info: '',
        draft_cloud_videocut_purchase_info: '',
        draft_cover: 'draft_cover.jpg',
        draft_deeplink_url: '',
        draft_enterprise_info: { draft_enterprise_extra: '', draft_enterprise_id: '', draft_enterprise_name: '', enterprise_material: [] },
        draft_fold_path: toForwardSlashes(draftDir),
        draft_id: draftId,
        draft_is_ai_packaging_used: false,
        draft_is_ai_shorts: false,
        draft_is_ai_translate: false,
        draft_is_article_video_draft: false,
        draft_is_from_deeplink: 'false',
        draft_is_invisible: false,
        draft_materials: [
            { type: 0, value: metaMaterials },
            { type: 1, value: [] },
            { type: 2, value: [] },
            { type: 3, value: [] },
            { type: 6, value: [] },
            { type: 7, value: [] },
            { type: 8, value: [] },
        ],
        draft_materials_copied_info: [],
        draft_name: projectNameRaw,
        draft_new_version: schema.new_version,
        draft_removable_storage_device: '',
        draft_root_path: toForwardSlashes(draftRoot),
        draft_segment_extra_info: [],
        draft_timeline_materials_size_: 0,
        draft_type: '',
        tm_draft_cloud_completed: '',
        tm_draft_cloud_modified: 0,
        tm_draft_create: nowUs,
        tm_draft_modified: nowUs,
        tm_draft_removed: 0,
        tm_duration: totalDurationUs,
    };

    const draftContentPath = path.join(draftDir, 'draft_content.json');
    const draftInfoPath = path.join(draftDir, 'draft_info.json');
    const draftMetaPath = path.join(draftDir, 'draft_meta_info.json');
    const srtPath = path.join(draftDir, 'subtitles.srt');
    const readmePath = path.join(draftDir, 'HUONG_DAN_CAPCUT.txt');

    const serializedDraft = JSON.stringify(draftContent, null, 2);
    // Ghi ca draft_content.json va draft_info.json de tuong thich nhieu ban CapCut Desktop (8/9/10.x)
    fs.writeFileSync(draftContentPath, serializedDraft, 'utf8');
    fs.writeFileSync(draftInfoPath, serializedDraft, 'utf8');
    fs.writeFileSync(draftMetaPath, JSON.stringify(draftMetaInfo, null, 2), 'utf8');
    fs.writeFileSync(
        path.join(draftDir, 'draft_virtual_store.json'),
        JSON.stringify({ draft_materials: [], draft_virtual_store: [] }),
        'utf8',
    );
    fs.writeFileSync(path.join(draftDir, 'draft_agency_config.json'), JSON.stringify({}), 'utf8');
    fs.writeFileSync(path.join(draftDir, 'draft_biz_config.json'), '', 'utf8');
    fs.writeFileSync(path.join(draftDir, 'attachment_pc_common.json'), JSON.stringify({}), 'utf8');
    fs.writeFileSync(
        path.join(draftDir, 'draft_settings'),
        [
            '[General]',
            `cloud_last_modify_platform=${process.platform === 'darwin' ? 'mac' : 'windows'}`,
            `draft_create_time=${nowSec}`,
            `draft_last_edit_time=${nowSec}`,
            'real_edit_keys=0',
            'real_edit_seconds=0',
            '',
        ].join('\n'),
        'utf8',
    );

    // Cau truc Timelines/ cho CapCut Desktop 7.x - 10.x
    const mainTimelineId = upperUuid();
    const timelinesRoot = path.join(draftDir, 'Timelines');
    const mainTimelineDir = path.join(timelinesRoot, mainTimelineId);
    fs.mkdirSync(mainTimelineDir, { recursive: true });
    fs.writeFileSync(
        path.join(timelinesRoot, 'project.json'),
        JSON.stringify(
            {
                id: draftId,
                main_timeline_id: mainTimelineId,
                timelines: [{ id: mainTimelineId, name: projectNameRaw }],
            },
            null,
            2,
        ),
        'utf8',
    );
    fs.writeFileSync(path.join(mainTimelineDir, 'draft_content.json'), serializedDraft, 'utf8');
    fs.writeFileSync(path.join(mainTimelineDir, 'draft_info.json'), serializedDraft, 'utf8');

    const srtContent = buildSrtContent(srtEntries);
    if (srtContent) {
        fs.writeFileSync(srtPath, srtContent, 'utf8');
    }
    fs.writeFileSync(
        readmePath,
        [
            `Du an CapCut: ${projectNameRaw}`,
            `Thu muc draft: ${draftDir}`,
            `Tai nguyen media: ${assetsDir}`,
            `Anh tham chieu: ${imagesDir}`,
            srtContent ? `Phu de SRT: ${srtPath}` : 'Phu de SRT: (khong co)',
            '',
            'Neu ban CapCut Pro cua ban khong tu hien draft (do khac phien ban schema):',
            '1. Keo tha cac tep trong thu muc assets/ (da danh so theo thu tu scene) vao CapCut.',
            '2. Import subtitles.srt vao track phu de.',
        ].join('\n'),
        'utf8',
    );

    let registeredInRootMeta = false;
    let rootMetaDiag = null;
    if (isCapCutInstalledRoot) {
        const reg = registerInRootMetaInfo(draftRoot, {
            cloud_draft_cover: false,
            cloud_draft_sync: false,
            draft_cloud_last_action_download: false,
            draft_cloud_purchase_info: '',
            draft_cloud_template_id: '',
            draft_cloud_tutorial_info: '',
            draft_cloud_videocut_purchase_info: '',
            draft_cover: '',
            draft_fold_path: toForwardSlashes(draftDir),
            draft_id: draftId,
            draft_is_ai_shorts: false,
            draft_is_cloud_temp_draft: false,
            draft_is_invisible: false,
            draft_is_web_article_video: false,
            draft_json_file: toForwardSlashes(process.platform === 'darwin' ? draftInfoPath : draftContentPath),
            draft_name: projectNameRaw,
            draft_new_version: schema.new_version,
            draft_root_path: toForwardSlashes(draftRoot),
            draft_timeline_materials_size: 0,
            draft_type: '',
            streaming_edit_draft_ready: true,
            tm_draft_cloud_completed: '',
            tm_draft_cloud_entry_id: -1,
            tm_draft_cloud_modified: 0,
            tm_draft_cloud_parent_entry_id: -1,
            tm_draft_cloud_space_id: -1,
            tm_draft_cloud_user_id: -1,
            tm_draft_create: nowUs,
            tm_draft_modified: nowUs,
            tm_draft_removed: 0,
            tm_duration: totalDurationUs,
        });
        registeredInRootMeta = !!reg.ok;
        rootMetaDiag = reg;
        if (!reg.ok && reg.error) warnings.push(reg.error);
    }

    const diagPath = path.join(draftDir, 'capcut_export_diag.json');
    try {
        fs.writeFileSync(
            diagPath,
            JSON.stringify(
                {
                    exportedAt: new Date().toISOString(),
                    draftId,
                    draftRoot,
                    draftRootSource,
                    draftDir,
                    isCapCutInstalledRoot,
                    registeredInRootMeta,
                    capcutAlreadyRunning,
                    schemaMatched: schema.matchedFromExisting,
                    schemaAppVersion: schema.app_version,
                    schemaNewVersion: schema.new_version,
                    existingDraftFound: schema.existingDraftFound,
                    existingDraftEncrypted: schema.existingDraftEncrypted,
                    existingHasTimelinesDir: schema.existingHasTimelinesDir,
                    rootMetaDiag,
                    counts,
                    warnings,
                },
                null,
                2,
            ),
            'utf8',
        );
    } catch (_) {}

    const capcutExe = findCapCutExecutable();
    let capcutLaunched = false;
    if (payload.openCapCut !== false && capcutExe && isCapCutInstalledRoot && !capcutAlreadyRunning) {
        capcutLaunched = launchCapCutExecutable(capcutExe);
    }
    if ((capcutAlreadyRunning || !capcutLaunched || !registeredInRootMeta) && options.shell && typeof options.shell.openPath === 'function' && payload.openFolderFallback !== false) {
        try { options.shell.openPath(draftDir); } catch (_) {}
    }

    return {
        success: true,
        draftId,
        draftName: projectNameRaw,
        draftDir,
        draftRoot,
        draftRootSource,
        assetsDir,
        imagesDir,
        srtPath: srtContent ? srtPath : '',
        draftContentPath,
        diagPath,
        isCapCutInstalledRoot,
        registeredInRootMeta,
        capcutAlreadyRunning,
        capcutFound: !!capcutExe,
        capcutLaunched,
        existingDraftEncrypted: schema.existingDraftEncrypted,
        matchedSchemaVersion: schema.matchedFromExisting ? `${schema.app_version} (schema ${schema.new_version})` : `${DEFAULT_CAPCUT_VERSION} (mac dinh)`,
        counts,
        warnings,
    };
}

function registerCapCutExportHandlers(ipcMain, options = {}) {
    if (!ipcMain || typeof ipcMain.handle !== 'function') return;
    ipcMain.handle('capcut:export-draft', async (_event, payload) => {
        try {
            return await exportCapCutDraft(payload || {}, options);
        } catch (err) {
            return {
                success: false,
                error: sanitizeErrorText(err, payload?.bridgeToken),
            };
        }
    });
}

module.exports = {
    exportCapCutDraft,
    registerCapCutExportHandlers,
    getCanvasConfig,
    buildSrtContent,
    inspectInstalledDraftSchema,
    readCustomDraftPathFromGlobalSetting,
    resolveRemoteBridgeAssetUrl,
    makeTextMaterial,
};
