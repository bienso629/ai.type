'use strict';

/**
 * Bộ tự động kiểm tra, tải và ghi đè cập nhật AI.Type trực tiếp từ Google Drive.
 * - Quét thư mục Google Drive công khai (hỗ trợ cả update-manifest.json, latest*.yml và quét tên tệp bộ cài).
 * - Tải qua Electron net.fetch (tự nhận proxy/VPN/TLS hệ thống) có dự phòng Node https và tự động nối tiếp (HTTP Range Resume) khi rớt mạng giữa chừng.
 * - Tự vượt trang xác nhận quét virus cho tệp dung lượng lớn (>100MB) của Google Drive.
 * - Kiểm tra kích thước, chữ ký đầu tệp (magic bytes) và SHA-512 (nếu có) trước khi ghi đè.
 * - Ghi đè trực tiếp lên bản đang cài đặt trên Windows (NSIS --updated /S --force-run + UAC + UTF-8 BOM), macOS (.zip/.dmg -> .app atomic + xattr -cr + codesign + launchctl Aqua session), Ubuntu (.AppImage/.deb) rồi khởi động lại ứng dụng.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const GOOGLE_DRIVE_FOLDER_ID = '1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr';
const GOOGLE_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${GOOGLE_DRIVE_FOLDER_ID}?usp=sharing`;

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function parseSemver(v) {
    const m = String(v || '').trim().match(/(\d+)\.(\d+)\.(\d+)/);
    if (!m) return null;
    return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
}

function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa && !pb) return 0;
    if (!pa) return -1;
    if (!pb) return 1;
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
}

function extractVersionFromName(name) {
    const m = String(name || '').match(/(?:^|[^0-9])(\d+\.\d+\.\d+)(?:[^0-9]|$)/);
    return m ? m[1] : null;
}

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function unescapeGoogleDriveJsString(raw) {
    return String(raw || '')
        .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\\//g, '/');
}

function mergeCookies(jar, setCookieHeaders) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of list) {
        const firstPart = String(raw || '').split(';')[0].trim();
        const eqIdx = firstPart.indexOf('=');
        if (eqIdx > 0) {
            const k = firstPart.slice(0, eqIdx).trim();
            const v = firstPart.slice(eqIdx + 1).trim();
            if (k) jar.set(k, v);
        }
    }
}

function formatCookieHeader(jar) {
    return Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
}

function httpRequest(targetUrl, options = {}) {
    const {
        timeoutMs = 30000,
        maxRedirects = 10,
        cookieJar = new Map(),
        headers = {},
        signal = null,
    } = options;

    return new Promise((resolve, reject) => {
        let redirects = 0;

        const doRequest = (currentUrl) => {
            if (signal && signal.aborted) {
                return reject(new Error('CANCELLED'));
            }
            let parsed;
            try {
                parsed = new URL(currentUrl);
            } catch (e) {
                return reject(new Error(`URL không hợp lệ: ${currentUrl}`));
            }
            const transport = parsed.protocol === 'http:' ? http : https;
            const reqHeaders = {
                'User-Agent': USER_AGENT,
                Accept: '*/*',
                ...headers,
            };
            const cookieStr = formatCookieHeader(cookieJar);
            if (cookieStr) reqHeaders.Cookie = cookieStr;

            const req = transport.request(
                {
                    hostname: parsed.hostname,
                    port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
                    path: parsed.pathname + parsed.search,
                    method: 'GET',
                    headers: reqHeaders,
                    timeout: timeoutMs,
                },
                (res) => {
                    mergeCookies(cookieJar, res.headers['set-cookie']);
                    const code = res.statusCode || 0;
                    if (code >= 300 && code < 400 && res.headers.location) {
                        res.resume();
                        if (redirects >= maxRedirects) {
                            return reject(new Error('Quá số lần chuyển hướng khi tải từ Google Drive.'));
                        }
                        redirects += 1;
                        const nextUrl = new URL(res.headers.location, currentUrl).toString();
                        return doRequest(nextUrl);
                    }
                    // Gỡ socket timeout cũ sau khi nhận được header để stream lớn dùng stall watchdog riêng
                    try { req.setTimeout(0); } catch (_) {}
                    resolve({ res, finalUrl: currentUrl, cookieJar, req });
                }
            );

            const onAbort = () => {
                try {
                    req.destroy(new Error('CANCELLED'));
                } catch (_) {}
            };
            if (signal) {
                if (signal.aborted) {
                    onAbort();
                    return;
                }
                signal.addEventListener('abort', onAbort, { once: true });
                req.on('close', () => {
                    try {
                        signal.removeEventListener('abort', onAbort);
                    } catch (_) {}
                });
            }

            req.on('timeout', () => {
                req.destroy(new Error('Quá thời gian kết nối tới Google Drive.'));
            });
            req.on('error', (err) => {
                reject(err);
            });
            req.end();
        };

        doRequest(targetUrl);
    });
}

async function fetchTextWithNetOrNode(targetUrl, options = {}) {
    const {
        net = null,
        timeoutMs = 20000,
        maxBytes = 4 * 1024 * 1024,
        cookieJar = new Map(),
        headers = {},
        signal = null,
    } = options;

    if (net && typeof net.fetch === 'function') {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(new Error('TIMEOUT')), timeoutMs);
        const onOuterAbort = () => ctrl.abort(new Error('CANCELLED'));
        if (signal) {
            if (signal.aborted) {
                clearTimeout(timer);
                throw new Error('CANCELLED');
            }
            signal.addEventListener('abort', onOuterAbort, { once: true });
        }
        try {
            const reqHeaders = { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers };
            const cookieStr = formatCookieHeader(cookieJar);
            if (cookieStr) reqHeaders.Cookie = cookieStr;
            const res = await net.fetch(targetUrl, {
                method: 'GET',
                headers: reqHeaders,
                redirect: 'follow',
                signal: ctrl.signal,
            });
            if (res.status >= 400) {
                throw new Error(`HTTP ${res.status} khi truy cập Google Drive`);
            }
            const buf = Buffer.from(await res.arrayBuffer());
            return buf.subarray(0, maxBytes).toString('utf8');
        } catch (err) {
            if (signal && signal.aborted) throw new Error('CANCELLED');
            // Lùi sang Node https nếu net.fetch lỗi tạm thời
        } finally {
            clearTimeout(timer);
            if (signal) {
                try { signal.removeEventListener('abort', onOuterAbort); } catch (_) {}
            }
        }
    }

    const { res } = await httpRequest(targetUrl, { timeoutMs, cookieJar, headers, signal });
    const code = res.statusCode || 0;
    const chunks = [];
    let total = 0;
    await new Promise((resolve, reject) => {
        res.on('data', (chunk) => {
            total += chunk.length;
            if (total <= maxBytes) chunks.push(chunk);
        });
        res.on('end', resolve);
        res.on('error', reject);
    });
    const text = Buffer.concat(chunks).toString('utf8');
    if (code >= 400) {
        throw new Error(`HTTP ${code} khi truy cập Google Drive`);
    }
    return text;
}

async function fetchText(targetUrl, options = {}) {
    return await fetchTextWithNetOrNode(targetUrl, options);
}

/**
 * Quét danh sách tệp trong thư mục Google Drive công khai mà không cần API key.
 */
async function listGoogleDriveFolder(folderId = GOOGLE_DRIVE_FOLDER_ID, opts = {}) {
    const entriesMap = new Map();
    const net = opts && opts.net ? opts.net : null;

    const addEntry = (id, name, sizeBytes = 0) => {
        const cleanId = String(id || '').trim();
        const cleanName = decodeHtmlEntities(String(name || '').trim());
        if (!cleanId || !cleanName || cleanId === folderId) return;
        const existing = entriesMap.get(cleanId);
        if (existing) {
            if (!existing.sizeBytes && sizeBytes > 0) existing.sizeBytes = sizeBytes;
            if (cleanName.length > existing.name.length) existing.name = cleanName;
        } else {
            entriesMap.set(cleanId, {
                fileId: cleanId,
                name: cleanName,
                sizeBytes: Number(sizeBytes) || 0,
            });
        }
    };

    // 1. Nguồn chính: embeddedfolderview (HTML gọn, ổn định)
    try {
        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const embedHtml = await fetchText(embedUrl, { net, timeoutMs: 20000 });
        const entryRegex =
            /id="entry-([a-zA-Z0-9_-]{15,60})"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/gi;
        let m;
        while ((m = entryRegex.exec(embedHtml)) !== null) {
            addEntry(m[1], m[2]);
        }
        const linkRegex =
            /href="https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{15,60})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
        while ((m = linkRegex.exec(embedHtml)) !== null) {
            const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (label) addEntry(m[1], label);
        }
    } catch (_) {}

    // 2. Nguồn phụ: trang chính drive.google.com/drive/folders/<id> để lấy thêm kích thước tệp & fallback
    try {
        const folderUrl = `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
        const mainHtml = await fetchText(folderUrl, { net, timeoutMs: 20000, maxBytes: 8 * 1024 * 1024 });
        const unesc = unescapeGoogleDriveJsString(mainHtml);
        const itemRegex = new RegExp(
            `\\["([a-zA-Z0-9_-]{15,60})",\\["${folderId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}"\\],"([^"]{1,240})"`,
            'g'
        );
        let m;
        while ((m = itemRegex.exec(unesc)) !== null) {
            const fileId = m[1];
            const name = m[2];
            const tail = unesc.slice(m.index, m.index + 600);
            const sizeMatch = tail.match(/,(\d{5,12}),null,/);
            const sizeBytes = sizeMatch ? parseInt(sizeMatch[1], 10) : 0;
            addEntry(fileId, name, sizeBytes);
        }
    } catch (_) {}

    return Array.from(entriesMap.values());
}

/**
 * Xây dựng URL tải trực tiếp cho tệp Google Drive (tự vượt màn hình xác nhận tệp lớn >100MB).
 */
function buildGdriveDirectUrl(fileId) {
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
}

function buildGdriveFallbackUrl(fileId) {
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}&confirm=t`;
}

function parseGoogleDriveConfirmUrl(html, fallbackFileId) {
    const lower = String(html || '').toLowerCase();
    if (
        lower.includes('download quota exceeded') ||
        lower.includes('too many users have viewed or downloaded') ||
        lower.includes('vượt quá hạn mức tải xuống')
    ) {
        throw new Error(
            'Google Drive tạm giới hạn lượt tải cho tệp này do quá nhiều người tải cùng lúc. Vui lòng thử lại sau ít phút hoặc mở Google Drive tải thủ công.'
        );
    }

    // Dạng mới của Google Drive: <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
    const formMatch = html.match(/<form[^>]+id=["']download-form["'][^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
    if (formMatch) {
        const actionUrl = decodeHtmlEntities(formMatch[1]);
        const formBody = formMatch[2];
        const params = new URLSearchParams();
        const inputRegex = /<input[^>]+type=["']hidden["'][^>]*>/gi;
        let inp;
        while ((inp = inputRegex.exec(formBody)) !== null) {
            const tag = inp[0];
            const nameMatch = tag.match(/name=["']([^"']+)["']/i);
            const valMatch = tag.match(/value=["']([^"']*)["']/i);
            if (nameMatch) {
                params.set(nameMatch[1], decodeHtmlEntities(valMatch ? valMatch[1] : ''));
            }
        }
        if (!params.get('id') && fallbackFileId) params.set('id', fallbackFileId);
        if (!params.get('export')) params.set('export', 'download');
        if (!params.get('confirm')) params.set('confirm', 't');
        const sep = actionUrl.includes('?') ? '&' : '?';
        return `${actionUrl}${sep}${params.toString()}`;
    }

    // Fallback: tìm confirm + uuid trong HTML
    const confirmMatch = html.match(/name=["']confirm["'][^>]*value=["']([^"']+)["']/i) || html.match(/confirm=([0-9A-Za-z_-]+)/i);
    const uuidMatch = html.match(/name=["']uuid["'][^>]*value=["']([^"']+)["']/i) || html.match(/uuid=([0-9A-Za-z_-]+)/i);
    const params = new URLSearchParams({
        id: fallbackFileId,
        export: 'download',
        confirm: confirmMatch ? confirmMatch[1] : 't',
    });
    if (uuidMatch) params.set('uuid', uuidMatch[1]);
    return `https://drive.usercontent.google.com/download?${params.toString()}`;
}

async function fetchSmallDriveFileText(fileId, timeoutMs = 15000, net = null) {
    const cookieJar = new Map();
    const url1 = buildGdriveDirectUrl(fileId);
    const text = await fetchText(url1, { net, timeoutMs, cookieJar, maxBytes: 2 * 1024 * 1024 });
    if (text && text.toLowerCase().includes('<html') && text.includes('download-form')) {
        const nextUrl = parseGoogleDriveConfirmUrl(text, fileId);
        return await fetchText(nextUrl, { net, timeoutMs, cookieJar, maxBytes: 2 * 1024 * 1024 });
    }
    return text;
}

function parseLatestYml(ymlText) {
    const text = String(ymlText || '');
    const version = (text.match(/^\s*version:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+)/m) || [])[1] || null;
    const filePath = (text.match(/^\s*path:\s*['"]?([^\r\n'"]+)['"]?/m) || [])[1] || null;
    const sha512 = (text.match(/^\s*sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?/m) || [])[1] || null;
    const sizeMatch = text.match(/^\s*size:\s*(\d+)/m);
    const sizeBytes = sizeMatch ? parseInt(sizeMatch[1], 10) : 0;
    return {
        version,
        path: filePath ? filePath.trim() : null,
        sha512,
        sizeBytes,
    };
}

function detectInstallContext(platform = process.platform, arch = process.arch, env = process.env) {
    if (platform === 'win32') {
        return { platform, arch, platformKey: 'win32', installMode: 'nsis', ymlName: 'latest.yml' };
    }
    if (platform === 'darwin') {
        const key = arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
        return { platform, arch, platformKey: key, installMode: 'mac-bundle', ymlName: 'latest-mac.yml' };
    }
    const isAppImage = Boolean(env && env.APPIMAGE);
    return {
        platform: 'linux',
        arch,
        platformKey: isAppImage ? 'linux-appimage' : 'linux-deb',
        installMode: isAppImage ? 'appimage' : 'deb',
        ymlName: 'latest-linux.yml',
    };
}

function scoreAssetForPlatform(fileName, ctx) {
    const lower = String(fileName || '').toLowerCase();
    if (
        lower.endsWith('.blockmap') ||
        lower.endsWith('.yml') ||
        lower.endsWith('.yaml') ||
        lower.endsWith('.json') ||
        lower.endsWith('.txt') ||
        lower.endsWith('.appx')
    ) {
        return -1;
    }

    if (ctx.platform === 'win32') {
        if (!lower.endsWith('.exe')) return -1;
        let score = 50;
        if (lower.includes('setup') || lower.includes('ai.type')) score += 30;
        return score;
    }

    if (ctx.platform === 'darwin') {
        const isZip = lower.endsWith('.zip');
        const isDmg = lower.endsWith('.dmg');
        if (!isZip && !isDmg) return -1;
        let score = isZip ? 80 : 50;
        const isArmFile = lower.includes('arm64') || lower.includes('apple');
        const isX64File = lower.includes('x64') || lower.includes('intel');
        if (ctx.arch === 'arm64') {
            if (isArmFile) score += 25;
            else if (isX64File) score -= 20;
        } else {
            if (isX64File) score += 25;
            else if (isArmFile) score -= 20;
        }
        return score;
    }

    // Linux / Ubuntu
    const isAppImage = lower.endsWith('.appimage');
    const isDeb = lower.endsWith('.deb');
    if (!isAppImage && !isDeb) return -1;
    if (ctx.installMode === 'appimage') {
        return isAppImage ? 90 : 30;
    }
    return isDeb ? 90 : 40;
}

function findEntryByName(entries, targetName) {
    if (!targetName) return null;
    const norm = (s) => decodeURIComponent(String(s || '')).trim().toLowerCase().replace(/[\s_-]+/g, '');
    const exact = entries.find((e) => e.name.toLowerCase() === targetName.toLowerCase());
    if (exact) return exact;
    const targetNorm = norm(targetName);
    return entries.find((e) => norm(e.name) === targetNorm) || null;
}

/**
 * Xác định phiên bản mới nhất và tệp bộ cài phù hợp nhất cho nền tảng hiện tại.
 */
async function resolveUpdateFromDrive({
    folderId = GOOGLE_DRIVE_FOLDER_ID,
    currentVersion,
    platform = process.platform,
    arch = process.arch,
    env = process.env,
    net = null,
}) {
    const ctx = detectInstallContext(platform, arch, env);
    const entries = await listGoogleDriveFolder(folderId, { net });

    let releaseNotes = '';
    let bestCandidate = null;

    // 1. Ưu tiên đọc update-manifest.json nếu có trong thư mục Google Drive
    const manifestEntry = entries.find((e) => e.name.toLowerCase() === 'update-manifest.json');
    if (manifestEntry) {
        try {
            const raw = await fetchSmallDriveFileText(manifestEntry.fileId, 15000, net);
            const manifest = JSON.parse(raw);
            if (manifest && typeof manifest.releaseNotes === 'string') {
                releaseNotes = manifest.releaseNotes;
            }
            const platforms = (manifest && manifest.platforms) || {};
            const fallbackKeys =
                ctx.platform === 'darwin'
                    ? [ctx.platformKey, 'darwin-arm64', 'darwin-x64', 'darwin']
                    : ctx.platform === 'linux'
                      ? [ctx.platformKey, 'linux-appimage', 'linux-deb', 'linux']
                      : ['win32', 'windows'];

            for (const key of fallbackKeys) {
                const p = platforms[key];
                if (p && p.version && (p.fileId || p.fileName)) {
                    const matchedEntry = p.fileId
                        ? entries.find((e) => e.fileId === p.fileId) || { fileId: p.fileId, name: p.fileName || '' }
                        : findEntryByName(entries, p.fileName);
                    if (matchedEntry && matchedEntry.fileId) {
                        const fileName = p.fileName || matchedEntry.name;
                        bestCandidate = {
                            version: p.version,
                            fileId: matchedEntry.fileId,
                            fileName,
                            ext: path.extname(fileName).toLowerCase(),
                            sizeBytes: Number(p.size || p.sizeBytes || matchedEntry.sizeBytes || 0),
                            sha512: p.sha512 || null,
                            source: 'manifest',
                        };
                        if (typeof p.releaseNotes === 'string' && p.releaseNotes) {
                            releaseNotes = p.releaseNotes;
                        }
                        break;
                    }
                }
            }
        } catch (_) {}
    }

    // 2. Kiểm tra latest.yml / latest-mac.yml / latest-linux.yml
    const ymlEntry = entries.find((e) => e.name.toLowerCase() === ctx.ymlName);
    if (ymlEntry) {
        try {
            const ymlText = await fetchSmallDriveFileText(ymlEntry.fileId, 15000, net);
            const parsedYml = parseLatestYml(ymlText);
            if (parsedYml.version && parsedYml.path) {
                const matched = findEntryByName(entries, parsedYml.path);
                if (
                    matched &&
                    (!bestCandidate || compareSemver(parsedYml.version, bestCandidate.version) > 0)
                ) {
                    bestCandidate = {
                        version: parsedYml.version,
                        fileId: matched.fileId,
                        fileName: matched.name,
                        ext: path.extname(matched.name).toLowerCase(),
                        sizeBytes: parsedYml.sizeBytes || matched.sizeBytes || 0,
                        sha512: parsedYml.sha512 || null,
                        source: ctx.ymlName,
                    };
                }
            }
        } catch (_) {}
    }

    // 3. Quét trực tiếp danh sách tệp bộ cài trong thư mục Google Drive (luôn chạy để không sót bản mới hơn)
    const scanned = [];
    for (const entry of entries) {
        const score = scoreAssetForPlatform(entry.name, ctx);
        if (score < 0) continue;
        const ver = extractVersionFromName(entry.name);
        if (!ver) continue;
        scanned.push({
            version: ver,
            fileId: entry.fileId,
            fileName: entry.name,
            ext: path.extname(entry.name).toLowerCase(),
            sizeBytes: entry.sizeBytes || 0,
            sha512: null,
            score,
            source: 'folder-scan',
        });
    }
    scanned.sort((a, b) => {
        const cmp = compareSemver(b.version, a.version);
        if (cmp !== 0) return cmp;
        return b.score - a.score;
    });

    if (scanned.length > 0) {
        const top = scanned[0];
        if (!bestCandidate || compareSemver(top.version, bestCandidate.version) > 0) {
            bestCandidate = top;
        } else if (
            bestCandidate &&
            compareSemver(top.version, bestCandidate.version) === 0 &&
            !bestCandidate.sizeBytes &&
            top.sizeBytes
        ) {
            bestCandidate.sizeBytes = top.sizeBytes;
        }
    }

    const remoteVersion = bestCandidate ? bestCandidate.version : null;
    const hasUpdate = Boolean(remoteVersion && compareSemver(remoteVersion, currentVersion) > 0);

    return {
        hasUpdate,
        currentVersion,
        remoteVersion,
        platform: ctx.platform,
        arch: ctx.arch,
        installMode: ctx.installMode,
        releaseNotes,
        folderUrl: GOOGLE_DRIVE_FOLDER_URL,
        totalFilesFound: entries.length,
        asset: bestCandidate
            ? {
                  fileId: bestCandidate.fileId,
                  fileName: bestCandidate.fileName,
                  ext: bestCandidate.ext,
                  sizeBytes: bestCandidate.sizeBytes || 0,
                  sha512: bestCandidate.sha512 || null,
                  downloadUrl: buildGdriveDirectUrl(bestCandidate.fileId),
                  source: bestCandidate.source,
              }
            : null,
        checkedAt: new Date().toISOString(),
    };
}

/**
 * Kiểm tra magic bytes để đảm bảo tệp tải về là bộ cài thật, không phải trang HTML lỗi từ Google Drive.
 */
function validateInstallerBinary(filePath, ext) {
    const stat = fs.statSync(filePath);
    if (stat.size < 1024 * 1024) {
        const head = fs.readFileSync(filePath).slice(0, 512).toString('utf8').trim().toLowerCase();
        if (head.startsWith('<!doctype') || head.startsWith('<html')) {
            throw new Error('Google Drive trả về trang HTML thay vì tệp cài đặt (có thể tệp chưa mở quyền công khai hoặc bị giới hạn lượt tải).');
        }
        throw new Error(`Tệp tải về quá nhỏ (${stat.size} bytes), không phải bộ cài hợp lệ.`);
    }

    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    try {
        fs.readSync(fd, buf, 0, 16, 0);
    } finally {
        fs.closeSync(fd);
    }

    const headAscii = buf.toString('utf8').trim().toLowerCase();
    if (headAscii.startsWith('<!doc') || headAscii.startsWith('<html')) {
        throw new Error('Tệp tải về từ Google Drive là trang HTML thay vì bộ cài nhị phân.');
    }

    const lowerExt = String(ext || path.extname(filePath)).toLowerCase();
    if (lowerExt === '.exe') {
        if (buf[0] !== 0x4d || buf[1] !== 0x5a) {
            throw new Error('Tệp .exe không có chữ ký đầu MZ hợp lệ.');
        }
    } else if (lowerExt === '.zip') {
        if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
            throw new Error('Tệp .zip không có chữ ký đầu PK hợp lệ.');
        }
    } else if (lowerExt === '.appimage') {
        if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
            throw new Error('Tệp .AppImage không có chữ ký đầu ELF hợp lệ.');
        }
    } else if (lowerExt === '.deb') {
        if (buf.slice(0, 7).toString('ascii') !== '!<arch>') {
            throw new Error('Tệp .deb không có định dạng ar archive hợp lệ.');
        }
    }
    return stat.size;
}

function computeFileSha512Base64(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha512');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('base64')));
        stream.on('error', reject);
    });
}

function shSingleQuote(str) {
    return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

function psSingleQuote(str) {
    return `'${String(str).replace(/'/g, "''")}'`;
}

function spawnAsync(command, args, options = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
        let stdout = '';
        let stderr = '';
        if (child.stdout) child.stdout.on('data', (d) => { stdout += d.toString(); });
        if (child.stderr) child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', reject);
        child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
    });
}

function findMacAppBundlePath(execPath) {
    let cur = path.resolve(execPath);
    for (let i = 0; i < 6; i++) {
        if (cur.endsWith('.app')) return cur;
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
    }
    return null;
}

function resolveMacTargetAppPath(runningAppBundlePath, extractedAppBundlePath) {
    const bundleName = path.basename(extractedAppBundlePath || runningAppBundlePath || 'AI.Type.app');
    const normRunning = String(runningAppBundlePath || '');
    // Nếu người dùng chạy trực tiếp từ DMG (/Volumes/...) hoặc bị macOS Gatekeeper App Translocation
    // (đường dẫn chỉ đọc /private/var/folders/.../AppTranslocation/...), bắt buộc cài vào /Applications/<App>.app
    if (/\/AppTranslocation\//i.test(normRunning) || /^\/Volumes\//i.test(normRunning)) {
        return path.join('/Applications', bundleName);
    }
    return normRunning;
}

function readMacBundlePlistValue(appBundlePath, keyName) {
    try {
        const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
        if (!fs.existsSync(plistPath)) return null;
        const content = fs.readFileSync(plistPath, 'utf8');
        const re = new RegExp(`<key>${keyName}<\\/key>\\s*<string>([^<]+)<\\/string>`, 'i');
        const m = content.match(re);
        if (m && m[1]) return m[1].trim();
    } catch (_) {}
    if (process.platform === 'darwin') {
        try {
            const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
            const res = spawnSync('/usr/bin/plutil', ['-extract', keyName, 'raw', plistPath], {
                encoding: 'utf8',
            });
            if (res.status === 0 && res.stdout) return res.stdout.trim();
        } catch (_) {}
    }
    return null;
}

function readMacBundleShortVersion(appBundlePath) {
    return readMacBundlePlistValue(appBundlePath, 'CFBundleShortVersionString');
}

function readMacBundleExecutableName(appBundlePath) {
    return readMacBundlePlistValue(appBundlePath, 'CFBundleExecutable') || 'AI.Type';
}

/**
 * Tạo kịch bản PowerShell cập nhật Windows:
 * - Lưu UTF-8 có BOM (\uFEFF) để PowerShell 5.1 không lỗi đường dẫn tiếng Việt có dấu.
 * - Đợi tiến trình chính thoát và dọn toàn bộ tiến trình con (Renderer/GPU/Helper/ffmpeg/edge-tts) đang khóa tệp trong $installDir.
 * - Dùng đúng cờ chuẩn electron-builder NSIS: `--updated /S --force-run /currentuser|/allusers /D=<installDir>`.
 * - Tự nâng quyền UAC (-Verb RunAs) nếu thư mục cài đặt không ghi trực tiếp được (Program Files) hoặc NSIS báo lỗi quyền.
 * - Nếu NSIS --force-run chưa tự mở lại app, chủ động tìm và mở lại AI.Type.exe. Nếu cài im lặng vẫn lỗi, mở bộ cài giao diện để người dùng không bị kẹt.
 */
function buildWindowsUpdatePsScript({
    pid,
    downloadedPath,
    installDir,
    execPath,
    expectedVersion = '',
    logFilePath,
}) {
    const cleanInstallDir = String(installDir || '').replace(/[\\/]+$/, '');
    const exeName = path.basename(execPath || 'AI.Type.exe');

    return [
        `$ErrorActionPreference = 'Continue'`,
        `$targetPid = ${Number(pid) || 0}`,
        `$installer = ${psSingleQuote(downloadedPath)}`,
        `$installDir = ${psSingleQuote(cleanInstallDir)}`,
        `$exePath = ${psSingleQuote(execPath)}`,
        `$exeName = ${psSingleQuote(exeName)}`,
        `$expectedVer = ${psSingleQuote(expectedVersion)}`,
        `$logFile = ${psSingleQuote(logFilePath)}`,
        ``,
        `function Write-UpdateLog([string]$msg) {`,
        `  try {`,
        `    $logParent = Split-Path -Parent $logFile`,
        `    if ($logParent -and -not (Test-Path -LiteralPath $logParent)) { New-Item -ItemType Directory -Path $logParent -Force | Out-Null }`,
        `    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"`,
        `    Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8`,
        `  } catch {}`,
        `}`,
        ``,
        `Write-UpdateLog "========================================"`,
        `Write-UpdateLog "Start Windows auto-update: PID=$targetPid expectedVer=$expectedVer"`,
        `Write-UpdateLog "installer=$installer installDir=$installDir exePath=$exePath"`,
        ``,
        `# 1. Đợi tiến trình chính thoát (tối đa 15 giây), nếu kẹt thì ép đóng`,
        `for ($i = 0; $i -lt 30; $i++) {`,
        `  if ($targetPid -le 0 -or -not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }`,
        `  if ($i -eq 20) {`,
        `    Write-UpdateLog "Main PID $targetPid still alive after 10s -> Stop-Process -Force"`,
        `    Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue`,
        `  }`,
        `  Start-Sleep -Milliseconds 500`,
        `}`,
        ``,
        `# 2. Dọn sạch toàn bộ tiến trình con đang khóa tệp trong $installDir (Electron Helper, GPU, edge-tts, ffmpeg...)`,
        `for ($pass = 0; $pass -lt 10; $pass++) {`,
        `  $lockedProcs = @()`,
        `  try {`,
        `    $lockedProcs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {`,
        `      $_.ProcessId -ne $PID -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($installDir, [System.StringComparison]::OrdinalIgnoreCase)`,
        `    })`,
        `  } catch {}`,
        `  if ($lockedProcs.Count -eq 0) { break }`,
        `  Write-UpdateLog "Pass $($pass): found $($lockedProcs.Count) lingering process(es) inside $installDir -> terminating"`,
        `  foreach ($lp in $lockedProcs) {`,
        `    try { Stop-Process -Id $lp.ProcessId -Force -ErrorAction SilentlyContinue } catch {}`,
        `  }`,
        `  Start-Sleep -Milliseconds 700`,
        `}`,
        `Start-Sleep -Milliseconds 1000`,
        ``,
        `# 3. Kiểm tra quyền ghi vào $installDir (phân biệt per-user vs per-machine Program Files)`,
        `$isPerMachine = $false`,
        `if ($env:ProgramFiles -and $installDir.StartsWith($env:ProgramFiles, [System.StringComparison]::OrdinalIgnoreCase)) { $isPerMachine = $true }`,
        `if (\${env:ProgramFiles(x86)} -and $installDir.StartsWith(\${env:ProgramFiles(x86)}, [System.StringComparison]::OrdinalIgnoreCase)) { $isPerMachine = $true }`,
        `$canWriteDir = $false`,
        `if (-not $isPerMachine) {`,
        `  try {`,
        `    $probeFile = Join-Path $installDir (".aitype_write_probe_" + [Guid]::NewGuid().ToString("N"))`,
        `    [System.IO.File]::WriteAllText($probeFile, "ok")`,
        `    Remove-Item -LiteralPath $probeFile -Force -ErrorAction SilentlyContinue`,
        `    $canWriteDir = $true`,
        `  } catch { $canWriteDir = $false }`,
        `}`,
        `Write-UpdateLog "isPerMachine=$isPerMachine canWriteDir=$canWriteDir"`,
        ``,
        `function Invoke-NsisSilent([bool]$elevated, [string]$scopeFlag) {`,
        `  # Lưu ý NSIS: /D=<dir> bắt buộc đứng CUỐI CÙNG và KHÔNG bọc ngoặc kép`,
        `  $argStr = "--updated /S --force-run $scopeFlag /D=$installDir"`,
        `  Write-UpdateLog "Running NSIS (elevated=$elevated): $installer $argStr"`,
        `  try {`,
        `    if ($elevated) {`,
        `      $p = Start-Process -FilePath $installer -ArgumentList $argStr -Verb RunAs -Wait -PassThru`,
        `    } else {`,
        `      $p = Start-Process -FilePath $installer -ArgumentList $argStr -Wait -PassThru`,
        `    }`,
        `    if ($null -eq $p) { return -1 }`,
        `    Write-UpdateLog "NSIS exit code (elevated=$elevated): $($p.ExitCode)"`,
        `    return [int]$p.ExitCode`,
        `  } catch {`,
        `    Write-UpdateLog "Start-Process exception (elevated=$elevated): $($_.Exception.Message)"`,
        `    return -1`,
        `  }`,
        `}`,
        ``,
        `$exitCode = -1`,
        `if ($canWriteDir) {`,
        `  $exitCode = Invoke-NsisSilent -elevated $false -scopeFlag "/currentuser"`,
        `  if ($exitCode -ne 0) {`,
        `    Write-UpdateLog "Non-elevated NSIS failed ($exitCode) -> retrying with UAC elevation"`,
        `    $exitCode = Invoke-NsisSilent -elevated $true -scopeFlag "/currentuser"`,
        `  }`,
        `} else {`,
        `  $scope = if ($isPerMachine) { "/allusers" } else { "/currentuser" }`,
        `  $exitCode = Invoke-NsisSilent -elevated $true -scopeFlag $scope`,
        `}`,
        ``,
        `if ($exitCode -ne 0) {`,
        `  Write-UpdateLog "Silent NSIS failed (exit=$exitCode) -> launching interactive installer as fallback"`,
        `  try { Start-Process -FilePath $installer } catch {}`,
        `  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`,
        `  exit $exitCode`,
        `}`,
        ``,
        `# 4. Đợi ngắn để xem cờ --force-run của NSIS đã tự mở lại app chưa; nếu chưa thì chủ động mở lại`,
        `Start-Sleep -Seconds 3`,
        `$alreadyRunning = $false`,
        `try {`,
        `  $runningNew = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {`,
        `    $_.Name -ieq $exeName -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($installDir, [System.StringComparison]::OrdinalIgnoreCase)`,
        `  })`,
        `  if ($runningNew.Count -gt 0) { $alreadyRunning = $true }`,
        `} catch {}`,
        ``,
        `if (-not $alreadyRunning) {`,
        `  $candidates = @(`,
        `    $exePath,`,
        `    (Join-Path $installDir $exeName),`,
        `    (Join-Path $env:LOCALAPPDATA "Programs\\AI.Type\\$exeName"),`,
        `    (Join-Path $env:LOCALAPPDATA "Programs\\typing\\$exeName"),`,
        `    (Join-Path $env:ProgramFiles "AI.Type\\$exeName"),`,
        `    (Join-Path $env:ProgramFiles "typing\\$exeName")`,
        `  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }`,
        `  $launchExe = $candidates | Select-Object -First 1`,
        `  if ($launchExe) {`,
        `    Write-UpdateLog "Relaunching updated app manually: $launchExe"`,
        `    try {`,
        `      Start-Process -FilePath $launchExe -WorkingDirectory (Split-Path -Parent $launchExe)`,
        `    } catch {`,
        `      Write-UpdateLog "Failed to relaunch $($launchExe): $($_.Exception.Message)"`,
        `    }`,
        `  } else {`,
        `    Write-UpdateLog "WARNING: Could not find updated executable to relaunch!"`,
        `  }`,
        `} else {`,
        `  Write-UpdateLog "Updated app already relaunched by NSIS --force-run."`,
        `}`,
        ``,
        `Start-Sleep -Seconds 1`,
        `Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue`,
        `Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`,
    ].join('\r\n');
}

/**
 * Tạo cặp script bash (thường + nâng quyền root) để ghi đè atomic và mở lại .app trên macOS.
 */
function buildMacUpdateScripts({
    pid,
    appBundlePath,
    targetAppPath,
    extractedAppPath,
    stageDir,
    downloadedPath,
    rootShPath,
    expectedVersion,
    execName,
    logFilePath,
}) {
    const rootShContent = `#!/bin/bash
set -u
TARGET_APP=${shSingleQuote(targetAppPath)}
NEW_APP=${shSingleQuote(extractedAppPath)}
EXPECTED_VER=${shSingleQuote(expectedVersion)}
ORIG_OWNER="\${1:-}"
TARGET_PARENT="$(dirname "$TARGET_APP")"
STAGE_SIBLING="\${TARGET_APP}.new_update"
BAK_APP="\${TARGET_APP}.old_update"

mkdir -p "$TARGET_PARENT" || exit 1
rm -rf "$STAGE_SIBLING" "$BAK_APP" 2>/dev/null || true
ditto "$NEW_APP" "$STAGE_SIBLING" || { rm -rf "$STAGE_SIBLING" 2>/dev/null || true; exit 2; }

if [ -e "$TARGET_APP" ]; then
  mv "$TARGET_APP" "$BAK_APP" || { rm -rf "$STAGE_SIBLING" 2>/dev/null || true; exit 3; }
fi

if ! mv "$STAGE_SIBLING" "$TARGET_APP"; then
  if [ ! -e "$TARGET_APP" ] && [ -e "$BAK_APP" ]; then
    mv "$BAK_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  rm -rf "$STAGE_SIBLING" 2>/dev/null || true
  exit 4
fi

if [ -n "$ORIG_OWNER" ]; then
  chown -R "$ORIG_OWNER" "$TARGET_APP" 2>/dev/null || true
fi
xattr -cr "$TARGET_APP" 2>/dev/null || true
if ! /usr/bin/codesign --verify --deep --strict "$TARGET_APP" >/dev/null 2>&1; then
  /usr/bin/codesign --force --deep --sign - "$TARGET_APP" >/dev/null 2>&1 || true
fi
rm -rf "$BAK_APP" 2>/dev/null || true

if [ -n "$EXPECTED_VER" ]; then
  ACTUAL_VER="$(/usr/bin/plutil -extract CFBundleShortVersionString raw "$TARGET_APP/Contents/Info.plist" 2>/dev/null || true)"
  if [ "$ACTUAL_VER" != "$EXPECTED_VER" ]; then
    echo "[AutoUpdate][root] Version mismatch after replace: actual='$ACTUAL_VER' expected='$EXPECTED_VER'" >&2
    exit 5
  fi
fi
exit 0
`;

    const shContent = `#!/bin/bash
set -u
PID=${Number(pid) || 0}
RUNNING_APP=${shSingleQuote(appBundlePath)}
TARGET_APP=${shSingleQuote(targetAppPath)}
NEW_APP=${shSingleQuote(extractedAppPath)}
STAGE_DIR=${shSingleQuote(stageDir)}
ARCHIVE=${shSingleQuote(downloadedPath)}
ROOT_SH=${shSingleQuote(rootShPath)}
EXPECTED_VER=${shSingleQuote(expectedVersion)}
EXEC_NAME=${shSingleQuote(execName || 'AI.Type')}
LOG_FILE=${shSingleQuote(logFilePath)}
TARGET_PARENT="$(dirname "$TARGET_APP")"
STAGE_SIBLING="\${TARGET_APP}.new_update"
BAK_APP="\${TARGET_APP}.old_update"
UID_NUM="$(id -u)"

exec >>"$LOG_FILE" 2>&1
echo "========================================"
echo "[AutoUpdate] $(date -u '+%Y-%m-%dT%H:%M:%SZ') Start macOS update"
echo "[AutoUpdate] PID=$PID UID=$UID_NUM RUNNING_APP=$RUNNING_APP TARGET_APP=$TARGET_APP EXPECTED_VER=$EXPECTED_VER EXEC_NAME=$EXEC_NAME"

# 1. Đợi tiến trình chính và toàn bộ Electron Helper của bản cũ thoát hoàn toàn
for i in $(seq 1 30); do
  if [ "$PID" -le 0 ] || ! kill -0 "$PID" 2>/dev/null; then break; fi
  if [ "$i" -eq 20 ]; then
    echo "[AutoUpdate] Main PID $PID still alive after 10s -> sending SIGTERM"
    kill -TERM "$PID" 2>/dev/null || true
  fi
  sleep 0.5
done
if [ "$PID" -gt 0 ] && kill -0 "$PID" 2>/dev/null; then
  echo "[AutoUpdate] Main PID $PID still alive -> sending SIGKILL"
  kill -KILL "$PID" 2>/dev/null || true
  sleep 1
fi

for i in $(seq 1 12); do
  if ! pgrep -f "$RUNNING_APP/Contents/" >/dev/null 2>&1; then break; fi
  if [ "$i" -eq 4 ]; then
    pkill -TERM -f "$RUNNING_APP/Contents/" 2>/dev/null || true
  elif [ "$i" -eq 9 ]; then
    pkill -KILL -f "$RUNNING_APP/Contents/" 2>/dev/null || true
  fi
  sleep 0.5
done

ORIG_OWNER="$(id -un):$(id -gn)"
if [ -e "$TARGET_APP" ]; then
  FOUND_OWNER="$(stat -f '%Su:%Sg' "$TARGET_APP" 2>/dev/null || true)"
  if [ -n "$FOUND_OWNER" ] && [ "$FOUND_OWNER" != "root:wheel" ]; then
    ORIG_OWNER="$FOUND_OWNER"
  fi
fi

run_in_gui_session() {
  if command -v launchctl >/dev/null 2>&1 && [ -n "$UID_NUM" ]; then
    /bin/launchctl asuser "$UID_NUM" "$@"
    return $?
  fi
  "$@"
  return $?
}

verify_installed_version() {
  [ -f "$TARGET_APP/Contents/Info.plist" ] || return 1
  local cur_ver
  cur_ver="$(/usr/bin/plutil -extract CFBundleShortVersionString raw "$TARGET_APP/Contents/Info.plist" 2>/dev/null || true)"
  echo "[AutoUpdate] Verify Info.plist: actual='$cur_ver' expected='$EXPECTED_VER'"
  if [ -n "$EXPECTED_VER" ]; then
    [ "$cur_ver" = "$EXPECTED_VER" ]
    return $?
  fi
  return 0
}

do_atomic_replace() {
  mkdir -p "$TARGET_PARENT" || return 1
  rm -rf "$STAGE_SIBLING" "$BAK_APP" 2>/dev/null || true
  ditto "$NEW_APP" "$STAGE_SIBLING" || { rm -rf "$STAGE_SIBLING" 2>/dev/null || true; return 1; }
  if [ -e "$TARGET_APP" ]; then
    mv "$TARGET_APP" "$BAK_APP" || { rm -rf "$STAGE_SIBLING" 2>/dev/null || true; return 1; }
  fi
  if ! mv "$STAGE_SIBLING" "$TARGET_APP"; then
    if [ ! -e "$TARGET_APP" ] && [ -e "$BAK_APP" ]; then
      mv "$BAK_APP" "$TARGET_APP" 2>/dev/null || true
    fi
    rm -rf "$STAGE_SIBLING" 2>/dev/null || true
    return 1
  fi
  xattr -cr "$TARGET_APP" 2>/dev/null || true
  if ! /usr/bin/codesign --verify --deep --strict "$TARGET_APP" >/dev/null 2>&1; then
    echo "[AutoUpdate] Re-signing ad-hoc bundle for Apple Silicon AMFI..."
    /usr/bin/codesign --force --deep --sign - "$TARGET_APP" >/dev/null 2>&1 || true
  fi
  rm -rf "$BAK_APP" 2>/dev/null || true
  return 0
}

REPLACED=0
if do_atomic_replace && verify_installed_version; then
  echo "[AutoUpdate] Non-privileged atomic replace succeeded."
  REPLACED=1
else
  echo "[AutoUpdate] Non-privileged replace failed (likely /Applications permission or macOS App Management TCC). Escalating via Aqua GUI osascript..."
  if [ ! -e "$TARGET_APP" ] && [ -e "$BAK_APP" ]; then
    mv "$BAK_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  rm -rf "$STAGE_SIBLING" 2>/dev/null || true

  if run_in_gui_session /usr/bin/osascript - "$ROOT_SH" "$ORIG_OWNER" <<'APPLESCRIPT'
on run argv
  set scriptPath to item 1 of argv
  set ownerArg to item 2 of argv
  do shell script "/bin/bash " & quoted form of scriptPath & " " & quoted form of ownerArg with administrator privileges
end run
APPLESCRIPT
  then
    if verify_installed_version; then
      echo "[AutoUpdate] Privileged atomic replace succeeded."
      REPLACED=1
    fi
  else
    echo "[AutoUpdate] osascript admin escalation failed or was cancelled."
  fi
fi

if [ "$REPLACED" -eq 1 ]; then
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$TARGET_APP" 2>/dev/null || true
  touch "$TARGET_APP" 2>/dev/null || true
  rm -rf "$STAGE_DIR" "$ARCHIVE" "$ROOT_SH" "$0" 2>/dev/null || true
  sleep 1
  echo "[AutoUpdate] Launching updated app via Aqua GUI session: $TARGET_APP"
  run_in_gui_session /usr/bin/open -n "$TARGET_APP" || /usr/bin/open -n "$TARGET_APP" || true

  # Xác minh tiến trình mới thực sự đã khởi chạy (tránh im lặng nếu LaunchServices bị nghẽn)
  LAUNCHED=0
  for i in $(seq 1 12); do
    if pgrep -f "$TARGET_APP/Contents/MacOS/" >/dev/null 2>&1; then
      LAUNCHED=1
      break
    fi
    sleep 0.5
  done

  if [ "$LAUNCHED" -eq 0 ]; then
    echo "[AutoUpdate] open -n did not spawn process yet -> trying plain open + direct binary fallback"
    run_in_gui_session /usr/bin/open "$TARGET_APP" || /usr/bin/open "$TARGET_APP" || true
    sleep 3
    if ! pgrep -f "$TARGET_APP/Contents/MacOS/" >/dev/null 2>&1; then
      BIN_PATH="$TARGET_APP/Contents/MacOS/$EXEC_NAME"
      if [ ! -x "$BIN_PATH" ]; then
        BIN_PATH="$(find "$TARGET_APP/Contents/MacOS" -maxdepth 1 -type f -perm +111 | head -n 1)"
      fi
      if [ -n "$BIN_PATH" ] && [ -x "$BIN_PATH" ]; then
        echo "[AutoUpdate] Direct launching binary: $BIN_PATH"
        nohup "$BIN_PATH" >/dev/null 2>&1 &
      fi
    fi
  fi
else
  echo "[AutoUpdate] FAILED to replace $TARGET_APP -> keeping extracted app at $NEW_APP for manual drag-and-drop."
  rm -f "$ROOT_SH" "$0" 2>/dev/null || true
  run_in_gui_session /usr/bin/open -R "$NEW_APP" 2>/dev/null || /usr/bin/open -R "$NEW_APP" 2>/dev/null || true
  run_in_gui_session /usr/bin/open "/Applications" 2>/dev/null || /usr/bin/open "/Applications" 2>/dev/null || true
  run_in_gui_session /usr/bin/osascript - "$EXPECTED_VER" "$TARGET_APP" "$LOG_FILE" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  set verStr to item 1 of argv
  set targetPath to item 2 of argv
  set logPath to item 3 of argv
  display dialog "macOS không cho phép tự động ghi đè ứng dụng tại " & targetPath & " (do quyền quản trị hoặc quyền Quản lý Ứng dụng của macOS)." & return & return & "Bản mới AI.Type " & verStr & " đã được giải nén sẵn trong Finder. Hãy kéo thả AI.Type.app vào thư mục Applications để hoàn tất cập nhật." & return & return & "Nhật ký lỗi: " & logPath buttons {"OK"} default button "OK" with title "Cập nhật AI.Type"
end run
APPLESCRIPT
fi
`;

    return { rootShContent, shContent };
}

function createGoogleDriveUpdater({
    app,
    net = null,
    getCurrentVersion,
    emitStatus,
    log,
    onBeforeQuit,
    folderId = GOOGLE_DRIVE_FOLDER_ID,
}) {
    let currentState = {
        stage: 'idle', // idle | checking | available | up-to-date | downloading | verifying | downloaded | installing | dev-ready | error
        hasUpdate: false,
        currentVersion: getCurrentVersion(),
        remoteVersion: null,
        asset: null,
        releaseNotes: '',
        folderUrl: GOOGLE_DRIVE_FOLDER_URL,
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        downloadedPath: null,
        message: '',
        error: null,
        isPackaged: Boolean(app && app.isPackaged),
        platform: process.platform,
        arch: process.arch,
        manual: false,
        checkedAt: null,
    };

    let activeAbortController = null;
    let isDownloading = false;

    const pushState = (patch) => {
        currentState = { ...currentState, ...patch };
        if (typeof emitStatus === 'function') {
            try {
                emitStatus({ ...currentState });
            } catch (_) {}
        }
        return currentState;
    };

    const writeLog = (msg) => {
        if (typeof log === 'function') {
            try {
                log(msg);
            } catch (_) {}
        }
    };

    async function checkForUpdates(manual = false) {
        if (isDownloading) {
            return { ...currentState };
        }
        const currentVersion = getCurrentVersion();
        pushState({
            stage: 'checking',
            currentVersion,
            manual: Boolean(manual),
            error: null,
            message: `Đang kiểm tra phiên bản mới từ Google Drive (hiện tại v${currentVersion})...`,
        });
        writeLog(`[AutoUpdate] Đang kiểm tra phiên bản mới từ Google Drive (v${currentVersion})...`);

        try {
            const result = await resolveUpdateFromDrive({
                folderId,
                currentVersion,
                net,
            });

            if (result.hasUpdate && result.asset) {
                writeLog(
                    `[AutoUpdate] Phát hiện phiên bản mới v${result.remoteVersion} (${result.asset.fileName}) trên Google Drive.`
                );
                return pushState({
                    stage: 'available',
                    hasUpdate: true,
                    currentVersion: result.currentVersion,
                    remoteVersion: result.remoteVersion,
                    asset: result.asset,
                    releaseNotes: result.releaseNotes || '',
                    folderUrl: result.folderUrl,
                    installMode: result.installMode,
                    checkedAt: result.checkedAt,
                    manual: Boolean(manual),
                    error: null,
                    message: `Đã có phiên bản mới AI.Type v${result.remoteVersion}.`,
                });
            }

            const statusMsg = result.remoteVersion
                ? `Bạn đang dùng phiên bản mới nhất AI.Type v${result.currentVersion}.`
                : `Chưa tìm thấy gói cài đặt phù hợp cho ${process.platform} trên Google Drive (hiện tại v${result.currentVersion}).`;
            writeLog(`[AutoUpdate] ${statusMsg}`);

            return pushState({
                stage: 'up-to-date',
                hasUpdate: false,
                currentVersion: result.currentVersion,
                remoteVersion: result.remoteVersion,
                asset: result.asset,
                releaseNotes: result.releaseNotes || '',
                folderUrl: result.folderUrl,
                installMode: result.installMode,
                checkedAt: result.checkedAt,
                manual: Boolean(manual),
                error: null,
                message: statusMsg,
            });
        } catch (err) {
            const errMsg = err && err.message ? err.message : String(err);
            writeLog(`[AutoUpdate] Lỗi kiểm tra cập nhật: ${errMsg}`);
            return pushState({
                stage: 'error',
                error: errMsg,
                manual: Boolean(manual),
                message: `Không thể kiểm tra cập nhật từ Google Drive: ${errMsg}`,
            });
        }
    }

    /**
     * Tải tệp bộ cài dung lượng lớn (400-600 MB) từ Google Drive với:
     * - Ưu tiên Electron net.fetch (tự dùng proxy/VPN/TLS hệ thống), dự phòng Node https.
     * - Tự động vượt trang xác nhận quét virus HTML nếu có.
     * - Tự động nối tiếp (HTTP Range Resume) tối đa 5 lần nếu rớt mạng/nghẽn băng thông giữa chừng (giữ nguyên phần đã tải).
     * - Bộ giám sát treo luồng (45s không nhận byte nào mới cắt và nối tiếp lại).
     */
    async function downloadToFile(asset, signal) {
        const tempDir = path.join(app.getPath('temp'), 'ai-type-updater');
        fs.mkdirSync(tempDir, { recursive: true });

        const safeName = String(asset.fileName || `AI.Type-update${asset.ext || ''}`).replace(/[^a-zA-Z0-9._ -]/g, '_');
        const finalPath = path.join(tempDir, safeName);
        const partPath = `${finalPath}.part`;
        try {
            if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch (_) {}

        const candidateBaseUrls = [
            asset.downloadUrl || buildGdriveDirectUrl(asset.fileId),
            buildGdriveFallbackUrl(asset.fileId),
        ].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

        let expectedTotalBytes = Number(asset.sizeBytes || 0);
        let downloadedBytes = 0;
        const startTs = Date.now();
        let lastEmitTs = 0;

        const emitProgress = (force = false) => {
            const now = Date.now();
            if (!force && now - lastEmitTs < 180) return;
            lastEmitTs = now;
            const elapsedSec = Math.max(0.2, (now - startTs) / 1000);
            const speed = downloadedBytes / elapsedSec;
            const percent =
                expectedTotalBytes > 0
                    ? Math.min(99, Math.round((downloadedBytes / expectedTotalBytes) * 100))
                    : 0;
            const eta =
                expectedTotalBytes > 0 && speed > 0
                    ? Math.max(1, Math.round((expectedTotalBytes - downloadedBytes) / speed))
                    : null;
            pushState({
                stage: 'downloading',
                percent,
                downloadedBytes,
                totalBytes: expectedTotalBytes,
                speedBytesPerSec: Math.round(speed),
                etaSeconds: eta,
                message: `Đang tải AI.Type v${currentState.remoteVersion}... (${percent}%)`,
            });
        };

        const downloadViaNetFetch = async (baseUrl, resumeFrom) => {
            const cookieJar = new Map();
            let targetUrl = baseUrl;
            for (let confirmAttempt = 0; confirmAttempt < 3; confirmAttempt++) {
                if (signal && signal.aborted) throw new Error('CANCELLED');
                const attemptCtrl = new AbortController();
                let stallTimer = setTimeout(() => attemptCtrl.abort(new Error('STALL_TIMEOUT')), 45000);
                const bumpStall = () => {
                    clearTimeout(stallTimer);
                    stallTimer = setTimeout(() => attemptCtrl.abort(new Error('STALL_TIMEOUT')), 45000);
                };
                const onOuterAbort = () => attemptCtrl.abort(new Error('CANCELLED'));
                if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });

                try {
                    const reqHeaders = { 'User-Agent': USER_AGENT, Accept: '*/*' };
                    if (resumeFrom > 0) reqHeaders.Range = `bytes=${resumeFrom}-`;
                    const cookieStr = formatCookieHeader(cookieJar);
                    if (cookieStr) reqHeaders.Cookie = cookieStr;

                    const res = await net.fetch(targetUrl, {
                        method: 'GET',
                        headers: reqHeaders,
                        redirect: 'follow',
                        signal: attemptCtrl.signal,
                    });
                    bumpStall();
                    try {
                        const setCookies =
                            typeof res.headers.getSetCookie === 'function'
                                ? res.headers.getSetCookie()
                                : res.headers.get('set-cookie');
                        mergeCookies(cookieJar, setCookies);
                    } catch (_) {}

                    if (res.status >= 400) {
                        throw new Error(`Google Drive trả về mã lỗi HTTP ${res.status}.`);
                    }

                    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
                    if (ctype.includes('text/html')) {
                        const html = (await res.text()).slice(0, 512 * 1024);
                        targetUrl = parseGoogleDriveConfirmUrl(html, asset.fileId);
                        writeLog('[AutoUpdate] Đã xác nhận tải tệp lớn Google Drive (net.fetch) -> tiếp tục tải nhị phân...');
                        continue;
                    }

                    const isPartial = res.status === 206 && resumeFrom > 0;
                    const clen = parseInt(res.headers.get('content-length') || '0', 10) || 0;
                    const contentRange = String(res.headers.get('content-range') || '');
                    const rangeTotalMatch = contentRange.match(/\/(\d+)\s*$/);
                    if (rangeTotalMatch) {
                        expectedTotalBytes = parseInt(rangeTotalMatch[1], 10);
                    } else if (clen > 0) {
                        expectedTotalBytes = isPartial ? resumeFrom + clen : clen;
                    }

                    if (!isPartial && resumeFrom > 0) {
                        resumeFrom = 0;
                        downloadedBytes = 0;
                    }

                    const out = fs.createWriteStream(partPath, { flags: isPartial ? 'a' : 'w' });
                    try {
                        if (!res.body || typeof res.body.getReader !== 'function') {
                            const arr = await res.arrayBuffer();
                            const buf = Buffer.from(arr);
                            await new Promise((resolve, reject) => {
                                out.write(buf, (err) => (err ? reject(err) : resolve()));
                            });
                            downloadedBytes += buf.length;
                            emitProgress(true);
                        } else {
                            const reader = res.body.getReader();
                            try {
                                while (true) {
                                    bumpStall();
                                    const { done, value } = await reader.read();
                                    if (done) break;
                                    if (value && value.byteLength > 0) {
                                        const chunkBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                                        if (!out.write(chunkBuf)) {
                                            await new Promise((resolve, reject) => {
                                                out.once('drain', resolve);
                                                out.once('error', reject);
                                            });
                                        }
                                        downloadedBytes += chunkBuf.length;
                                        emitProgress(false);
                                    }
                                }
                            } finally {
                                try { reader.releaseLock(); } catch (_) {}
                            }
                        }
                        await new Promise((resolve, reject) => {
                            out.on('error', reject);
                            out.end(resolve);
                        });
                    } catch (streamErr) {
                        try { out.destroy(); } catch (_) {}
                        throw streamErr;
                    }

                    return;
                } finally {
                    clearTimeout(stallTimer);
                    if (signal) {
                        try { signal.removeEventListener('abort', onOuterAbort); } catch (_) {}
                    }
                }
            }
            throw new Error('Không thể vượt trang xác nhận tải xuống của Google Drive.');
        };

        const downloadViaNodeHttps = async (baseUrl, resumeFrom) => {
            const cookieJar = new Map();
            const openBinaryStream = async (url, attempt = 0) => {
                const headers = resumeFrom > 0 ? { Range: `bytes=${resumeFrom}-` } : {};
                const { res, finalUrl } = await httpRequest(url, {
                    timeoutMs: 30000,
                    maxRedirects: 10,
                    cookieJar,
                    headers,
                    signal,
                });
                const status = res.statusCode || 0;
                const ctype = String(res.headers['content-type'] || '').toLowerCase();

                if (status >= 400) {
                    res.resume();
                    throw new Error(`Google Drive trả về mã lỗi HTTP ${status}.`);
                }

                if (ctype.includes('text/html')) {
                    if (attempt >= 2) {
                        res.resume();
                        throw new Error('Không thể vượt trang xác nhận tải xuống của Google Drive.');
                    }
                    const chunks = [];
                    let len = 0;
                    await new Promise((resolve, reject) => {
                        res.on('data', (c) => {
                            len += c.length;
                            if (len <= 512 * 1024) chunks.push(c);
                        });
                        res.on('end', resolve);
                        res.on('error', reject);
                    });
                    const html = Buffer.concat(chunks).toString('utf8');
                    const confirmedUrl = parseGoogleDriveConfirmUrl(html, asset.fileId);
                    writeLog('[AutoUpdate] Đã xác nhận tải tệp lớn Google Drive (https) -> tiếp tục tải nhị phân...');
                    return await openBinaryStream(confirmedUrl, attempt + 1);
                }

                return { res, finalUrl };
            };

            const { res } = await openBinaryStream(baseUrl, 0);
            const isPartial = res.statusCode === 206 && resumeFrom > 0;
            const headerTotal = parseInt(res.headers['content-length'] || '0', 10) || 0;
            const contentRange = String(res.headers['content-range'] || '');
            const rangeTotalMatch = contentRange.match(/\/(\d+)\s*$/);
            if (rangeTotalMatch) {
                expectedTotalBytes = parseInt(rangeTotalMatch[1], 10);
            } else if (headerTotal > 0) {
                expectedTotalBytes = isPartial ? resumeFrom + headerTotal : headerTotal;
            }
            if (!isPartial && resumeFrom > 0) {
                resumeFrom = 0;
                downloadedBytes = 0;
            }

            await new Promise((resolve, reject) => {
                const out = fs.createWriteStream(partPath, { flags: isPartial ? 'a' : 'w' });
                let settled = false;
                let stallTimer = setTimeout(() => fail(new Error('STALL_TIMEOUT')), 45000);
                const bumpStall = () => {
                    clearTimeout(stallTimer);
                    stallTimer = setTimeout(() => fail(new Error('STALL_TIMEOUT')), 45000);
                };
                const cleanup = () => {
                    clearTimeout(stallTimer);
                    if (signal) {
                        try { signal.removeEventListener('abort', onAbort); } catch (_) {}
                    }
                };
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    try { res.destroy(); } catch (_) {}
                    try { out.destroy(); } catch (_) {}
                    reject(err);
                };
                const onAbort = () => fail(new Error('CANCELLED'));
                if (signal) {
                    if (signal.aborted) return onAbort();
                    signal.addEventListener('abort', onAbort, { once: true });
                }

                res.on('data', (chunk) => {
                    bumpStall();
                    downloadedBytes += chunk.length;
                    emitProgress(false);
                });
                res.on('aborted', () => fail(new Error('Kết nối tải xuống bị ngắt giữa chừng.')));
                res.on('error', fail);
                out.on('error', fail);
                out.on('finish', () => {
                    if (settled) return;
                    if (res.aborted || res.complete === false) {
                        return fail(new Error('Luồng tải xuống kết thúc sớm trước khi đủ dữ liệu.'));
                    }
                    settled = true;
                    cleanup();
                    resolve();
                });
                res.pipe(out);
            });
        };

        const maxResumeAttempts = 5;
        let lastErr = null;
        let completed = false;

        for (let attempt = 1; attempt <= maxResumeAttempts; attempt++) {
            if (signal && signal.aborted) throw new Error('CANCELLED');
            let existingSize = 0;
            try {
                if (fs.existsSync(partPath)) {
                    existingSize = fs.statSync(partPath).size;
                }
            } catch (_) {
                existingSize = 0;
            }
            downloadedBytes = existingSize;

            if (expectedTotalBytes > 0 && existingSize >= expectedTotalBytes) {
                completed = true;
                break;
            }

            const baseUrl = candidateBaseUrls[(attempt - 1) % candidateBaseUrls.length];
            const useNetFetch = Boolean(net && typeof net.fetch === 'function' && attempt <= 3);

            try {
                if (attempt > 1) {
                    const mb = (existingSize / (1024 * 1024)).toFixed(1);
                    writeLog(`[AutoUpdate] Thử nối tiếp tải lần ${attempt}/${maxResumeAttempts} từ ${mb} MB...`);
                    pushState({
                        stage: 'downloading',
                        message: `Đang nối tiếp tải AI.Type v${currentState.remoteVersion} (lần ${attempt}/${maxResumeAttempts})...`,
                    });
                }

                if (useNetFetch) {
                    await downloadViaNetFetch(baseUrl, existingSize);
                } else {
                    await downloadViaNodeHttps(baseUrl, existingSize);
                }

                const actualSize = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
                downloadedBytes = actualSize;
                if (expectedTotalBytes > 0 && actualSize < expectedTotalBytes) {
                    throw new Error(
                        `Tệp tải chưa đủ dung lượng (${actualSize}/${expectedTotalBytes} bytes), đang nối tiếp...`
                    );
                }
                completed = true;
                break;
            } catch (err) {
                if (err && err.message === 'CANCELLED') {
                    try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
                    throw err;
                }
                lastErr = err;
                writeLog(`[AutoUpdate] Lần tải ${attempt}/${maxResumeAttempts} gián đoạn: ${err?.message || err}`);
                // Nếu tệp .part bị lỗi nhỏ (<1MB, có thể là HTML lỗi), xóa để tải lại sạch từ đầu
                try {
                    if (fs.existsSync(partPath) && fs.statSync(partPath).size < 1024 * 1024) {
                        fs.unlinkSync(partPath);
                    }
                } catch (_) {}
                if (attempt < maxResumeAttempts) {
                    await new Promise((r) => setTimeout(r, 1500 * attempt));
                }
            }
        }

        if (!completed) {
            try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
            throw lastErr || new Error('Không thể tải trọn vẹn bộ cài từ Google Drive sau nhiều lần thử.');
        }

        pushState({
            stage: 'verifying',
            percent: 100,
            downloadedBytes,
            totalBytes: Math.max(expectedTotalBytes, downloadedBytes),
            speedBytesPerSec: 0,
            etaSeconds: 0,
            message: 'Đang kiểm tra tính toàn vẹn bộ cài vừa tải...',
        });

        validateInstallerBinary(partPath, asset.ext);

        if (asset.sha512) {
            const actualSha512 = await computeFileSha512Base64(partPath);
            if (actualSha512 !== asset.sha512) {
                try {
                    fs.unlinkSync(partPath);
                } catch (_) {}
                throw new Error('Mã kiểm tra SHA-512 không khớp. Tệp tải xuống bị hỏng, vui lòng thử lại.');
            }
        }

        if (fs.existsSync(finalPath)) {
            try {
                fs.unlinkSync(finalPath);
            } catch (_) {}
        }
        fs.renameSync(partPath, finalPath);
        return finalPath;
    }

    async function applyUpdateAndRestart(downloadedPath) {
        if (!downloadedPath || !fs.existsSync(downloadedPath)) {
            throw new Error('Không tìm thấy tệp cài đặt đã tải về.');
        }

        if (!app.isPackaged) {
            writeLog(`[AutoUpdate] Môi trường Dev: đã tải bộ cài về ${downloadedPath} (bỏ qua ghi đè binary Electron dev).`);
            pushState({
                stage: 'dev-ready',
                downloadedPath,
                message: `Chế độ phát triển (dev): đã tải bộ cài về ${downloadedPath}. Hãy cài trên bản đóng gói để tự động ghi đè và khởi động lại.`,
            });
            return { success: true, devMode: true, downloadedPath };
        }

        const platform = process.platform;
        const pid = process.pid;
        const execPath = process.execPath;
        const tempDir = path.dirname(downloadedPath);

        let logFilePath = path.join(tempDir, `auto-update-${platform}.log`);
        try {
            const logsDir = app.getPath('logs');
            if (logsDir) {
                fs.mkdirSync(logsDir, { recursive: true });
                logFilePath = path.join(logsDir, 'auto-update.log');
            }
        } catch (_) {}

        pushState({
            stage: 'installing',
            downloadedPath,
            message:
                platform === 'darwin'
                    ? 'Đang giải nén bộ cài macOS, vui lòng chờ trong giây lát...'
                    : 'Đang đóng bản cũ, ghi đè phiên bản mới và tự động mở lại ứng dụng...',
        });
        writeLog(`[AutoUpdate] Áp dụng cập nhật từ ${downloadedPath} trên ${platform} (log=${logFilePath})...`);

        if (platform === 'win32') {
            const installDir = path.dirname(execPath);
            const expectedVersion =
                currentState.remoteVersion || extractVersionFromName(path.basename(downloadedPath)) || '';
            const psScriptPath = path.join(tempDir, `apply-update-${Date.now()}.ps1`);
            const psContent = buildWindowsUpdatePsScript({
                pid,
                downloadedPath,
                installDir,
                execPath,
                expectedVersion,
                logFilePath,
            });
            // Bắt buộc ghi UTF-8 có BOM (\uFEFF) cho Windows PowerShell 5.1 khi đường dẫn có dấu tiếng Việt
            fs.writeFileSync(psScriptPath, '\uFEFF' + psContent, 'utf8');

            const sysRoot = process.env.SystemRoot || 'C:\\Windows';
            const fullPsExe = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
            const psBin = fs.existsSync(fullPsExe) ? fullPsExe : 'powershell.exe';

            const child = spawn(
                psBin,
                ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psScriptPath],
                { detached: true, stdio: 'ignore', windowsHide: true }
            );
            if (!child || !child.pid) {
                throw new Error('Không thể khởi chạy tiến trình PowerShell để cài đặt bản cập nhật trên Windows.');
            }
            child.unref();
        } else if (platform === 'darwin') {
            const appBundlePath = findMacAppBundlePath(execPath);
            if (!appBundlePath) {
                throw new Error(`Không xác định được gói .app hiện tại từ ${execPath}.`);
            }
            const ext = path.extname(downloadedPath).toLowerCase();
            const ts = Date.now();
            const stageDir = path.join(tempDir, `stage-mac-${ts}`);
            fs.mkdirSync(stageDir, { recursive: true });

            if (ext === '.zip') {
                const unzipRes = await spawnAsync('/usr/bin/ditto', ['-xk', downloadedPath, stageDir]);
                if (unzipRes.status !== 0) {
                    throw new Error(`Không thể giải nén bộ cài macOS: ${unzipRes.stderr || unzipRes.status}`);
                }
            } else if (ext === '.dmg') {
                const mountDir = path.join(tempDir, `dmg-mnt-${ts}`);
                fs.mkdirSync(mountDir, { recursive: true });
                const attachRes = await spawnAsync('/usr/bin/hdiutil', [
                    'attach',
                    '-nobrowse',
                    '-readonly',
                    '-mountpoint',
                    mountDir,
                    downloadedPath,
                ]);
                if (attachRes.status !== 0) {
                    throw new Error(`Không thể gắn tệp DMG: ${attachRes.stderr || attachRes.status}`);
                }
                try {
                    const dmgApp = fs.readdirSync(mountDir).find((f) => f.endsWith('.app'));
                    if (!dmgApp) throw new Error('Không tìm thấy gói .app bên trong tệp DMG.');
                    const copyRes = await spawnAsync('/usr/bin/ditto', [
                        path.join(mountDir, dmgApp),
                        path.join(stageDir, dmgApp),
                    ]);
                    if (copyRes.status !== 0) {
                        throw new Error(`Không thể sao chép .app từ DMG: ${copyRes.stderr || copyRes.status}`);
                    }
                } finally {
                    await spawnAsync('/usr/bin/hdiutil', ['detach', mountDir, '-force']).catch(() => {});
                    try {
                        fs.rmdirSync(mountDir);
                    } catch (_) {}
                }
            } else {
                throw new Error(`Định dạng tệp macOS không hỗ trợ: ${ext}`);
            }

            const findExtractedApp = (dir, depth = 0) => {
                if (depth > 2) return null;
                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                    const full = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        if (entry.name.endsWith('.app') && fs.existsSync(path.join(full, 'Contents', 'MacOS'))) {
                            return full;
                        }
                        const nested = findExtractedApp(full, depth + 1);
                        if (nested) return nested;
                    }
                }
                return null;
            };

            const extractedAppPath = findExtractedApp(stageDir);
            if (!extractedAppPath) {
                throw new Error('Không tìm thấy tệp ứng dụng .app hợp lệ sau khi giải nén.');
            }

            const extractedVersion = readMacBundleShortVersion(extractedAppPath) || '';
            const expectedVersion =
                extractedVersion ||
                currentState.remoteVersion ||
                extractVersionFromName(path.basename(downloadedPath)) ||
                '';
            const execName = readMacBundleExecutableName(extractedAppPath);
            const targetAppPath = resolveMacTargetAppPath(appBundlePath, extractedAppPath);

            // Gỡ sạch mọi extended attributes (quarantine, provenance, macl...) trên gói vừa giải nén
            try {
                await spawnAsync('/usr/bin/xattr', ['-cr', extractedAppPath]);
            } catch (_) {}

            pushState({
                stage: 'installing',
                downloadedPath,
                message: 'Đang đóng bản cũ, ghi đè phiên bản mới và tự động mở lại ứng dụng...',
            });
            writeLog(
                `[AutoUpdate][macOS] running=${appBundlePath} target=${targetAppPath} extracted=${extractedAppPath} expectedVer=${expectedVersion} exec=${execName} log=${logFilePath}`
            );

            const rootShPath = path.join(tempDir, `apply-update-root-${ts}.sh`);
            const shPath = path.join(tempDir, `apply-update-${ts}.sh`);
            const { rootShContent, shContent } = buildMacUpdateScripts({
                pid,
                appBundlePath,
                targetAppPath,
                extractedAppPath,
                stageDir,
                downloadedPath,
                rootShPath,
                expectedVersion,
                execName,
                logFilePath,
            });
            fs.writeFileSync(rootShPath, rootShContent, { mode: 0o755 });
            fs.writeFileSync(shPath, shContent, { mode: 0o755 });

            const child = spawn('/bin/bash', [shPath], { detached: true, stdio: 'ignore' });
            if (!child || !child.pid) {
                throw new Error('Không thể khởi chạy tiến trình nền cài đặt cập nhật trên macOS.');
            }
            child.unref();
        } else {
            // Ubuntu / Linux
            const ext = path.extname(downloadedPath).toLowerCase();
            const appImagePath = process.env.APPIMAGE || '';
            const shPath = path.join(tempDir, `apply-update-${Date.now()}.sh`);

            if (appImagePath && ext === '.appimage') {
                const shContent = `#!/bin/bash
set -u
PID=${pid}
TARGET=${shSingleQuote(appImagePath)}
NEW_FILE=${shSingleQuote(downloadedPath)}
BAK="\${TARGET}.old_update"

for i in $(seq 1 60); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done

chmod +x "$NEW_FILE"
rm -f "$BAK"
mv "$TARGET" "$BAK" && mv "$NEW_FILE" "$TARGET" && chmod +x "$TARGET" && rm -f "$BAK" || {
  if [ ! -e "$TARGET" ] && [ -e "$BAK" ]; then mv "$BAK" "$TARGET"; fi
}
rm -f "$0" 2>/dev/null || true
nohup "$TARGET" --no-sandbox >/dev/null 2>&1 &
`;
                fs.writeFileSync(shPath, shContent, { mode: 0o755 });
                const child = spawn('/bin/bash', [shPath], { detached: true, stdio: 'ignore' });
                child.unref();
            } else if (ext === '.deb') {
                const shContent = `#!/bin/bash
set -u
PID=${pid}
DEB_FILE=${shSingleQuote(downloadedPath)}
EXEC_BIN=${shSingleQuote(execPath)}

for i in $(seq 1 60); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done

if command -v pkexec >/dev/null 2>&1; then
  pkexec dpkg -i "$DEB_FILE" || pkexec apt-get install -y "$DEB_FILE"
else
  dpkg -i "$DEB_FILE"
fi
rm -f "$DEB_FILE" "$0" 2>/dev/null || true
nohup "$EXEC_BIN" --no-sandbox >/dev/null 2>&1 &
`;
                fs.writeFileSync(shPath, shContent, { mode: 0o755 });
                const child = spawn('/bin/bash', [shPath], { detached: true, stdio: 'ignore' });
                child.unref();
            } else {
                throw new Error(`Không thể tự ghi đè gói ${ext} trên chế độ cài đặt Linux hiện tại.`);
            }
        }

        if (typeof onBeforeQuit === 'function') {
            try {
                onBeforeQuit();
            } catch (_) {}
        }

        setTimeout(() => {
            try {
                app.quit();
            } catch (_) {}
            setTimeout(() => {
                try {
                    app.exit(0);
                } catch (_) {}
            }, 1500);
        }, 250);

        return { success: true, installing: true };
    }

    async function startUpdate({ autoInstall = true } = {}) {
        if (isDownloading) {
            return { success: false, message: 'Đang tải bản cập nhật...' };
        }

        // Đảm bảo đã có thông tin tệp cài đặt mới nhất
        if (!currentState.hasUpdate || !currentState.asset || !currentState.asset.fileId) {
            await checkForUpdates(true);
        }
        if (!currentState.hasUpdate || !currentState.asset || !currentState.asset.fileId) {
            return {
                success: false,
                message: currentState.error || 'Chưa có phiên bản mới phù hợp trên Google Drive.',
            };
        }

        isDownloading = true;
        activeAbortController = new AbortController();
        pushState({
            stage: 'downloading',
            percent: 0,
            downloadedBytes: 0,
            totalBytes: currentState.asset.sizeBytes || 0,
            speedBytesPerSec: 0,
            etaSeconds: null,
            error: null,
            message: `Đang kết nối Google Drive để tải ${currentState.asset.fileName}...`,
        });

        try {
            const downloadedPath = await downloadToFile(currentState.asset, activeAbortController.signal);
            isDownloading = false;
            activeAbortController = null;

            if (autoInstall) {
                return await applyUpdateAndRestart(downloadedPath);
            }

            pushState({
                stage: 'downloaded',
                downloadedPath,
                percent: 100,
                message: 'Đã tải xong bản cập nhật, sẵn sàng cài đặt và khởi động lại.',
            });
            return { success: true, downloadedPath };
        } catch (err) {
            isDownloading = false;
            activeAbortController = null;
            const isCancelled = err && err.message === 'CANCELLED';
            if (isCancelled) {
                pushState({
                    stage: 'available',
                    percent: 0,
                    downloadedBytes: 0,
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    error: null,
                    message: 'Đã hủy quá trình tải cập nhật.',
                });
                return { success: false, cancelled: true };
            }
            const errMsg = err && err.message ? err.message : String(err);
            writeLog(`[AutoUpdate] Lỗi tải/cài đặt cập nhật: ${errMsg}`);
            pushState({
                stage: 'error',
                error: errMsg,
                speedBytesPerSec: 0,
                etaSeconds: null,
                message: `Cập nhật thất bại: ${errMsg}`,
            });
            return { success: false, error: errMsg };
        }
    }

    function cancelUpdate() {
        if (activeAbortController) {
            try {
                activeAbortController.abort();
            } catch (_) {}
            return { success: true };
        }
        return { success: false };
    }

    async function installDownloadedUpdate() {
        if (!currentState.downloadedPath) {
            return { success: false, error: 'Chưa có tệp cập nhật nào được tải về.' };
        }
        try {
            return await applyUpdateAndRestart(currentState.downloadedPath);
        } catch (err) {
            const errMsg = err && err.message ? err.message : String(err);
            pushState({
                stage: 'error',
                error: errMsg,
                message: `Không thể cài đặt bản cập nhật: ${errMsg}`,
            });
            return { success: false, error: errMsg };
        }
    }

    function getState() {
        return { ...currentState };
    }

    return {
        folderId,
        folderUrl: GOOGLE_DRIVE_FOLDER_URL,
        checkForUpdates,
        startUpdate,
        cancelUpdate,
        installDownloadedUpdate,
        getState,
    };
}

module.exports = {
    GOOGLE_DRIVE_FOLDER_ID,
    GOOGLE_DRIVE_FOLDER_URL,
    compareSemver,
    extractVersionFromName,
    parseLatestYml,
    parseGoogleDriveConfirmUrl,
    detectInstallContext,
    scoreAssetForPlatform,
    listGoogleDriveFolder,
    resolveUpdateFromDrive,
    findMacAppBundlePath,
    resolveMacTargetAppPath,
    readMacBundleShortVersion,
    readMacBundleExecutableName,
    buildWindowsUpdatePsScript,
    buildMacUpdateScripts,
    createGoogleDriveUpdater,
};
