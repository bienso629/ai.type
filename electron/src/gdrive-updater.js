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
            const reqHeaders = {
                'User-Agent': USER_AGENT,
                Accept: '*/*',
                'Cache-Control': 'no-cache',
                Pragma: 'no-cache',
                ...headers,
            };
            const cookieStr = formatCookieHeader(cookieJar);
            if (cookieStr) reqHeaders.Cookie = cookieStr;
            const res = await net.fetch(targetUrl, {
                method: 'GET',
                headers: reqHeaders,
                cache: 'no-store',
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
                    let matchedEntry = p.fileId ? entries.find((e) => e.fileId === p.fileId) : null;
                    if (!matchedEntry && p.fileName) {
                        matchedEntry = findEntryByName(entries, p.fileName);
                    }
                    // Chỉ dùng fallback fileId thô nếu không liệt kê được danh sách tệp thư mục;
                    // nếu thư mục có danh sách tệp mà fileId không tồn tại -> tệp đã bị xóa/prune, bỏ qua để quét bản mới hơn.
                    if (!matchedEntry && entries.length === 0 && p.fileId) {
                        matchedEntry = { fileId: p.fileId, name: p.fileName || '' };
                    }
                    if (matchedEntry && matchedEntry.fileId) {
                        const fileName = matchedEntry.name || p.fileName;
                        const isSameFileId = Boolean(p.fileId && matchedEntry.fileId === p.fileId);
                        bestCandidate = {
                            version: p.version,
                            fileId: matchedEntry.fileId,
                            fileName,
                            ext: path.extname(fileName).toLowerCase(),
                            sizeBytes: Number(
                                (isSameFileId ? p.size || p.sizeBytes : 0) ||
                                    matchedEntry.sizeBytes ||
                                    p.size ||
                                    p.sizeBytes ||
                                    0
                            ),
                            sha512: isSameFileId ? p.sha512 || null : null,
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

function cmdSetEscape(str) {
    return String(str || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/%/g, '%%');
}

function vbsStringLiteral(str) {
    return `"${String(str || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/"/g, '""')}"`;
}

/**
 * Tạo kịch bản Windows VBScript (.vbs, lưu UTF-16 LE có BOM để hỗ trợ đường dẫn tiếng Việt Unicode)
 * chạy bằng `wscript.exe //B //Nologo`:
 * - `wscript.exe` là binary GUI subsystem nên TUYỆT ĐỐI KHÔNG tạo console hay bật cửa sổ Windows Terminal
 *   (tránh hoàn toàn lỗi libuv `detached: true` -> `DETACHED_PROCESS` làm mọi lệnh `tasklist | find /I "<PID>"`
 *   trong `.cmd` bật hàng loạt cửa sổ terminal không tắt được trên Windows 11).
 * - Toàn bộ đợi PID thoát, dọn tiến trình con, kiểm tra quyền ghi, kiểm tra Registry DisplayVersion,
 *   nâng quyền UAC (`ShellExecute "runas"`), và khởi động lại app đều chạy nội bộ qua COM/WMI,
 *   KHÔNG gọi `cmd.exe`, `tasklist.exe`, `find.exe`, `ping.exe`, `taskkill.exe`, hay `powershell.exe`.
 */
function buildWindowsUpdateVbsScript({
    pid,
    downloadedPath,
    installDir,
    execPath,
    expectedVersion = '',
    currentVersion = '',
    logFilePath,
}) {
    const cleanInstallDir = String(installDir || '').replace(/[\\/]+$/, '');
    const exeName = path.win32.basename(execPath || 'AI.Type.exe') || 'AI.Type.exe';
    const installerName = path.win32.basename(downloadedPath || '') || 'AI.Type Setup.exe';

    return [
        `Option Explicit`,
        ``,
        `Const HKCU = &H80000001`,
        `Const HKLM = &H80000002`,
        ``,
        `Dim fso, sh, shellApp, wmi, regObj`,
        `Set fso = CreateObject("Scripting.FileSystemObject")`,
        `Set sh = CreateObject("WScript.Shell")`,
        `Set shellApp = CreateObject("Shell.Application")`,
        `On Error Resume Next`,
        `Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")`,
        `Set regObj = GetObject("winmgmts:\\\\.\\root\\default:StdRegProv")`,
        `Err.Clear`,
        ``,
        `Dim targetPid, installer, installerName, installDir, exePath, exeName, expectedVer, currentVer, logFile`,
        `targetPid = ${Number(pid) || 0}`,
        `installer = ${vbsStringLiteral(downloadedPath)}`,
        `installerName = ${vbsStringLiteral(installerName)}`,
        `installDir = ${vbsStringLiteral(cleanInstallDir)}`,
        `exePath = ${vbsStringLiteral(execPath)}`,
        `exeName = ${vbsStringLiteral(exeName)}`,
        `expectedVer = ${vbsStringLiteral(expectedVersion)}`,
        `currentVer = ${vbsStringLiteral(currentVersion)}`,
        `logFile = ${vbsStringLiteral(logFilePath)}`,
        ``,
        `Function SafeStr(v)`,
        `    If IsNull(v) Or IsEmpty(v) Then`,
        `        SafeStr = ""`,
        `    Else`,
        `        SafeStr = CStr(v)`,
        `    End If`,
        `End Function`,
        ``,
        `Function SanitizeAscii(text)`,
        `    Dim i, ch, code, outStr`,
        `    outStr = ""`,
        `    For i = 1 To Len(text)`,
        `        ch = Mid(text, i, 1)`,
        `        code = AscW(ch)`,
        `        If code >= 32 And code <= 126 Then`,
        `            outStr = outStr & ch`,
        `        ElseIf code = 9 Then`,
        `            outStr = outStr & " "`,
        `        Else`,
        `            outStr = outStr & "?"`,
        `        End If`,
        `    Next`,
        `    SanitizeAscii = outStr`,
        `End Function`,
        ``,
        `Sub EnsureDir(dirPath)`,
        `    On Error Resume Next`,
        `    If dirPath = "" Then Exit Sub`,
        `    If fso.FolderExists(dirPath) Then Exit Sub`,
        `    Dim parentDir`,
        `    parentDir = fso.GetParentFolderName(dirPath)`,
        `    If parentDir <> "" And parentDir <> dirPath And Not fso.FolderExists(parentDir) Then`,
        `        EnsureDir parentDir`,
        `    End If`,
        `    fso.CreateFolder dirPath`,
        `    Err.Clear`,
        `End Sub`,
        ``,
        `Sub LogMsg(msg)`,
        `    On Error Resume Next`,
        `    If logFile = "" Then Exit Sub`,
        `    EnsureDir fso.GetParentFolderName(logFile)`,
        `    Dim ts`,
        `    Set ts = fso.OpenTextFile(logFile, 8, True, 0)`,
        `    If Err.Number = 0 Then`,
        `        ts.WriteLine "[" & CStr(Now) & "] " & SanitizeAscii(CStr(msg))`,
        `        ts.Close`,
        `    End If`,
        `    Err.Clear`,
        `End Sub`,
        ``,
        `Function GetFileSig(p)`,
        `    On Error Resume Next`,
        `    GetFileSig = ""`,
        `    If p = "" Then Exit Function`,
        `    If Not fso.FileExists(p) Then Exit Function`,
        `    Dim f`,
        `    Set f = fso.GetFile(p)`,
        `    If Err.Number = 0 Then`,
        `        GetFileSig = CStr(f.DateLastModified) & "|" & CStr(f.Size)`,
        `    End If`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Function IsPidRunning(pidNum)`,
        `    On Error Resume Next`,
        `    IsPidRunning = False`,
        `    If pidNum <= 0 Or wmi Is Nothing Then Exit Function`,
        `    Dim col, proc`,
        `    Set col = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId=" & CStr(pidNum))`,
        `    If Err.Number <> 0 Then`,
        `        Err.Clear`,
        `        Exit Function`,
        `    End If`,
        `    For Each proc In col`,
        `        IsPidRunning = True`,
        `        Exit For`,
        `    Next`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Sub KillPid(pidNum)`,
        `    On Error Resume Next`,
        `    If pidNum <= 0 Or wmi Is Nothing Then Exit Sub`,
        `    Dim col, proc`,
        `    Set col = wmi.ExecQuery("SELECT * FROM Win32_Process WHERE ProcessId=" & CStr(pidNum))`,
        `    If Err.Number <> 0 Then`,
        `        Err.Clear`,
        `        Exit Sub`,
        `    End If`,
        `    For Each proc In col`,
        `        proc.Terminate`,
        `    Next`,
        `    Err.Clear`,
        `End Sub`,
        ``,
        `Function IsNameRunning(procName)`,
        `    On Error Resume Next`,
        `    IsNameRunning = False`,
        `    If procName = "" Or wmi Is Nothing Then Exit Function`,
        `    Dim safeName, col, proc`,
        `    safeName = Replace(procName, "'", "''")`,
        `    Set col = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name='" & safeName & "'")`,
        `    If Err.Number <> 0 Then`,
        `        Err.Clear`,
        `        Exit Function`,
        `    End If`,
        `    For Each proc In col`,
        `        IsNameRunning = True`,
        `        Exit For`,
        `    Next`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Sub KillByName(procName)`,
        `    On Error Resume Next`,
        `    If procName = "" Or wmi Is Nothing Then Exit Sub`,
        `    Dim safeName, col, proc`,
        `    safeName = Replace(procName, "'", "''")`,
        `    Set col = wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name='" & safeName & "'")`,
        `    If Err.Number <> 0 Then`,
        `        Err.Clear`,
        `        Exit Sub`,
        `    End If`,
        `    For Each proc In col`,
        `        proc.Terminate`,
        `    Next`,
        `    Err.Clear`,
        `End Sub`,
        ``,
        `Function HasPerMachineRegistryEntry(dirPath)`,
        `    On Error Resume Next`,
        `    HasPerMachineRegistryEntry = False`,
        `    If dirPath = "" Or regObj Is Nothing Then Exit Function`,
        `    Dim basePath, subKeys, subKey, fullKey, instLoc, uninst`,
        `    basePath = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"`,
        `    subKeys = Null`,
        `    regObj.EnumKey HKLM, basePath, subKeys`,
        `    If Err.Number <> 0 Or Not IsArray(subKeys) Then`,
        `        Err.Clear`,
        `        Exit Function`,
        `    End If`,
        `    For Each subKey In subKeys`,
        `        fullKey = basePath & "\\" & subKey`,
        `        instLoc = ""`,
        `        uninst = ""`,
        `        regObj.GetStringValue HKLM, fullKey, "InstallLocation", instLoc`,
        `        regObj.GetStringValue HKLM, fullKey, "UninstallString", uninst`,
        `        If (InStr(1, SafeStr(instLoc), dirPath, 1) > 0) Or (InStr(1, SafeStr(uninst), dirPath, 1) > 0) Then`,
        `            HasPerMachineRegistryEntry = True`,
        `            Exit Function`,
        `        End If`,
        `    Next`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Function HasUninstallVersion(hive, ver)`,
        `    On Error Resume Next`,
        `    HasUninstallVersion = False`,
        `    If ver = "" Or regObj Is Nothing Then Exit Function`,
        `    Dim basePath, subKeys, subKey, fullKey, uninst, dispName, dispVer`,
        `    basePath = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"`,
        `    subKeys = Null`,
        `    regObj.EnumKey hive, basePath, subKeys`,
        `    If Err.Number <> 0 Or Not IsArray(subKeys) Then`,
        `        Err.Clear`,
        `        Exit Function`,
        `    End If`,
        `    For Each subKey In subKeys`,
        `        fullKey = basePath & "\\" & subKey`,
        `        uninst = ""`,
        `        dispName = ""`,
        `        dispVer = ""`,
        `        regObj.GetStringValue hive, fullKey, "UninstallString", uninst`,
        `        regObj.GetStringValue hive, fullKey, "DisplayName", dispName`,
        `        If (InStr(1, SafeStr(uninst), "Uninstall AI.Type.exe", 1) > 0) Or (InStr(1, SafeStr(dispName), "AI.Type", 1) > 0) Then`,
        `            regObj.GetStringValue hive, fullKey, "DisplayVersion", dispVer`,
        `            If LCase(Trim(SafeStr(dispVer))) = LCase(Trim(ver)) Then`,
        `                HasUninstallVersion = True`,
        `                Exit Function`,
        `            End If`,
        `        End If`,
        `    Next`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Function ResolveInstalledExe()`,
        `    On Error Resume Next`,
        `    ResolveInstalledExe = ""`,
        `    Dim localApp, progFiles, candidates, i`,
        `    localApp = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")`,
        `    progFiles = sh.ExpandEnvironmentStrings("%ProgramFiles%")`,
        `    candidates = Array( _`,
        `        exePath, _`,
        `        installDir & "\\" & exeName, _`,
        `        localApp & "\\Programs\\AI.Type\\" & exeName, _`,
        `        localApp & "\\Programs\\typing\\" & exeName, _`,
        `        progFiles & "\\AI.Type\\" & exeName, _`,
        `        progFiles & "\\typing\\" & exeName _`,
        `    )`,
        `    For i = 0 To UBound(candidates)`,
        `        If candidates(i) <> "" And fso.FileExists(candidates(i)) Then`,
        `            ResolveInstalledExe = candidates(i)`,
        `            Exit Function`,
        `        End If`,
        `    Next`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Function VerifyInstalled(beforeExeSig, beforeAsarSig, nsisExit)`,
        `    On Error Resume Next`,
        `    VerifyInstalled = False`,
        `    Dim checkExe, afterAsarSig, afterExeSig`,
        `    checkExe = ResolveInstalledExe()`,
        `    If checkExe = "" Then`,
        `        LogMsg "Verify: executable not found after NSIS!"`,
        `        Exit Function`,
        `    End If`,
        `    If expectedVer <> "" Then`,
        `        If HasUninstallVersion(HKCU, expectedVer) Or HasUninstallVersion(HKLM, expectedVer) Then`,
        `            LogMsg "Verify: AI.Type DisplayVersion " & expectedVer & " confirmed in Registry."`,
        `            VerifyInstalled = True`,
        `            Exit Function`,
        `        End If`,
        `    End If`,
        `    afterAsarSig = GetFileSig(installDir & "\\resources\\app.asar")`,
        `    afterExeSig = GetFileSig(checkExe)`,
        `    LogMsg "Verify signatures: exe=[" & afterExeSig & "] asar=[" & afterAsarSig & "] nsisExit=" & CStr(nsisExit)`,
        `    If nsisExit = 0 Then`,
        `        If afterAsarSig <> "" And afterAsarSig <> beforeAsarSig Then`,
        `            VerifyInstalled = True`,
        `            Exit Function`,
        `        End If`,
        `        If afterExeSig <> "" And afterExeSig <> beforeExeSig Then`,
        `            VerifyInstalled = True`,
        `            Exit Function`,
        `        End If`,
        `    End If`,
        `    Err.Clear`,
        `End Function`,
        ``,
        `Sub CleanupSelf()`,
        `    On Error Resume Next`,
        `    If fso.FileExists(WScript.ScriptFullName) Then`,
        `        fso.DeleteFile WScript.ScriptFullName, True`,
        `    End If`,
        `    Err.Clear`,
        `End Sub`,
        ``,
        `LogMsg "========================================"`,
        `LogMsg "Start Windows auto-update (VBS): PID=" & CStr(targetPid) & " current=" & currentVer & " expected=" & expectedVer`,
        `LogMsg "installer=" & installer & " installDir=" & installDir & " exePath=" & exePath`,
        ``,
        `If Not fso.FileExists(installer) Then`,
        `    LogMsg "ERROR: Installer file not found: " & installer`,
        `    CleanupSelf`,
        `    WScript.Quit 0`,
        `End If`,
        ``,
        `Dim beforeExeSig, beforeAsarSig`,
        `beforeExeSig = GetFileSig(exePath)`,
        `beforeAsarSig = GetFileSig(installDir & "\\resources\\app.asar")`,
        `LogMsg "Before signatures: exe=[" & beforeExeSig & "] asar=[" & beforeAsarSig & "]"`,
        ``,
        `' 1. Wait for main app PID to exit (max 12s, force-terminate PID at 6s)`,
        `Dim waitStep`,
        `If wmi Is Nothing Then`,
        `    WScript.Sleep 2500`,
        `Else`,
        `    For waitStep = 1 To 24`,
        `        If Not IsPidRunning(targetPid) Then Exit For`,
        `        If waitStep = 12 Then`,
        `            LogMsg "Main PID " & CStr(targetPid) & " still alive after 6s -> terminating via WMI"`,
        `            KillPid targetPid`,
        `        End If`,
        `        WScript.Sleep 500`,
        `    Next`,
        `End If`,
        ``,
        `' Terminate lingering app and helper processes without opening any console`,
        `LogMsg "Terminating lingering app/helper processes..."`,
        `Dim helperProcs, hp`,
        `helperProcs = Array(exeName, "100tiktok-win.exe", "colab-agent-win.exe", "edge-tts-win.exe", "ffmpeg-win.exe", "yt-dlp-win.exe", "mariadbd.exe", "php.exe")`,
        `For Each hp In helperProcs`,
        `    KillByName hp`,
        `Next`,
        `WScript.Sleep 1500`,
        ``,
        `' 2. Detect per-machine vs per-user and write permission`,
        `Dim progFilesVal, progFiles86Val, isPerMachine, canWrite, probeFile, probeTs`,
        `progFilesVal = sh.ExpandEnvironmentStrings("%ProgramFiles%")`,
        `progFiles86Val = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%")`,
        `isPerMachine = False`,
        `If progFilesVal <> "" And progFilesVal <> "%ProgramFiles%" And InStr(1, installDir, progFilesVal, 1) > 0 Then isPerMachine = True`,
        `If progFiles86Val <> "" And progFiles86Val <> "%ProgramFiles(x86)%" And InStr(1, installDir, progFiles86Val, 1) > 0 Then isPerMachine = True`,
        `If Not isPerMachine And HasPerMachineRegistryEntry(installDir) Then isPerMachine = True`,
        ``,
        `canWrite = False`,
        `Randomize`,
        `probeFile = installDir & "\\.aitype_write_probe_" & CStr(Int(Rnd * 99999)) & ".tmp"`,
        `On Error Resume Next`,
        `Set probeTs = fso.CreateTextFile(probeFile, True)`,
        `If Err.Number = 0 Then`,
        `    probeTs.WriteLine "ok"`,
        `    probeTs.Close`,
        `    fso.DeleteFile probeFile, True`,
        `    canWrite = True`,
        `End If`,
        `Err.Clear`,
        ``,
        `Dim scopeFlag, needAdmin`,
        `If isPerMachine Then`,
        `    scopeFlag = "/allusers"`,
        `Else`,
        `    scopeFlag = "/currentuser"`,
        `End If`,
        `needAdmin = isPerMachine Or (Not canWrite)`,
        `LogMsg "Scope check: isPerMachine=" & CStr(isPerMachine) & " canWrite=" & CStr(canWrite) & " scopeFlag=" & scopeFlag & " needAdmin=" & CStr(needAdmin)`,
        ``,
        `' 3. Redirect TEMP to same drive when installDir is on D:/E: to avoid NSIS cross-volume rename error`,
        `Dim altTmp, instDrv, tempDrv, parentDir, procEnv`,
        `altTmp = ""`,
        `instDrv = UCase(Left(installDir, 2))`,
        `tempDrv = UCase(Left(sh.ExpandEnvironmentStrings("%TEMP%"), 2))`,
        `If instDrv <> "" And tempDrv <> "" And instDrv <> tempDrv Then`,
        `    parentDir = fso.GetParentFolderName(installDir)`,
        `    If parentDir <> "" Then`,
        `        altTmp = parentDir & "\\.aitype-upd-tmp-" & CStr(Int(Rnd * 99999))`,
        `        On Error Resume Next`,
        `        fso.CreateFolder altTmp`,
        `        If Err.Number = 0 And fso.FolderExists(altTmp) Then`,
        `            Set procEnv = sh.Environment("PROCESS")`,
        `            procEnv("TEMP") = altTmp`,
        `            procEnv("TMP") = altTmp`,
        `            LogMsg "Cross-drive install (" & instDrv & " vs " & tempDrv & ") -> redirected TEMP to " & altTmp`,
        `        Else`,
        `            altTmp = ""`,
        `        End If`,
        `        Err.Clear`,
        `    End If`,
        `End If`,
        ``,
        `' 4. Run NSIS installer silently and verify actual installed version/files`,
        `Dim nsisArgs, installedOk, nsisExit`,
        `nsisArgs = "--updated /S --force-run " & scopeFlag & " /D=" & installDir`,
        `installedOk = False`,
        `nsisExit = -1`,
        ``,
        `If Not needAdmin Then`,
        `    LogMsg "Running NSIS non-elevated: " & installer & " " & nsisArgs`,
        `    On Error Resume Next`,
        `    nsisExit = sh.Run("""" & installer & """ " & nsisArgs, 1, True)`,
        `    If Err.Number <> 0 Then`,
        `        LogMsg "Non-elevated sh.Run error: " & Err.Description`,
        `        nsisExit = -1`,
        `        Err.Clear`,
        `    End If`,
        `    LogMsg "Non-elevated NSIS exit code: " & CStr(nsisExit)`,
        `    installedOk = VerifyInstalled(beforeExeSig, beforeAsarSig, nsisExit)`,
        `End If`,
        ``,
        `Dim seenInstaller, sec`,
        `If Not installedOk Then`,
        `    LogMsg "Attempting elevated NSIS silent install via ShellExecute runas (scope=" & scopeFlag & ")..."`,
        `    On Error Resume Next`,
        `    shellApp.ShellExecute installer, nsisArgs, "", "runas", 1`,
        `    If Err.Number <> 0 Then`,
        `        LogMsg "Elevated ShellExecute error: " & Err.Description`,
        `        Err.Clear`,
        `    Else`,
        `        seenInstaller = False`,
        `        If wmi Is Nothing Then`,
        `            WScript.Sleep 15000`,
        `        Else`,
        `            For sec = 1 To 60`,
        `                If IsNameRunning(installerName) Then`,
        `                    seenInstaller = True`,
        `                    Exit For`,
        `                End If`,
        `                If VerifyInstalled(beforeExeSig, beforeAsarSig, 0) Then`,
        `                    installedOk = True`,
        `                    Exit For`,
        `                End If`,
        `                WScript.Sleep 500`,
        `            Next`,
        `            If seenInstaller And Not installedOk Then`,
        `                For sec = 1 To 180`,
        `                    If Not IsNameRunning(installerName) Then Exit For`,
        `                    WScript.Sleep 1000`,
        `                Next`,
        `                WScript.Sleep 1500`,
        `            End If`,
        `        End If`,
        `        If Not installedOk Then`,
        `            installedOk = VerifyInstalled(beforeExeSig, beforeAsarSig, 0)`,
        `        End If`,
        `    End If`,
        `End If`,
        ``,
        `If altTmp <> "" And fso.FolderExists(altTmp) Then`,
        `    On Error Resume Next`,
        `    fso.DeleteFolder altTmp, True`,
        `    Err.Clear`,
        `End If`,
        ``,
        `If Not installedOk Then`,
        `    LogMsg "Silent install did not verify (exit=" & CStr(nsisExit) & ", expected=" & expectedVer & ") -> launching interactive installer UI and preserving installer file"`,
        `    On Error Resume Next`,
        `    shellApp.ShellExecute installer, "", "", "open", 1`,
        `    Err.Clear`,
        `    CleanupSelf`,
        `    WScript.Quit 0`,
        `End If`,
        ``,
        `' 5. Verified updated installation -> wait 3s for --force-run; if not running, relaunch app`,
        `LogMsg "Verified updated installation -> checking if app relaunched..."`,
        `WScript.Sleep 3000`,
        `Dim launchExe, launchDir`,
        `If Not IsNameRunning(exeName) Then`,
        `    launchExe = ResolveInstalledExe()`,
        `    If launchExe <> "" Then`,
        `        launchDir = fso.GetParentFolderName(launchExe)`,
        `        LogMsg "Relaunching updated app via ShellExecute: " & launchExe`,
        `        On Error Resume Next`,
        `        shellApp.ShellExecute launchExe, "", launchDir, "open", 1`,
        `        If Err.Number <> 0 Then`,
        `            Err.Clear`,
        `            sh.Run """" & launchExe & """", 1, False`,
        `        End If`,
        `        Err.Clear`,
        `    Else`,
        `        LogMsg "WARNING: Could not find updated executable to relaunch!"`,
        `    End If`,
        `Else`,
        `    LogMsg "Updated app is already running."`,
        `End If`,
        ``,
        `WScript.Sleep 2000`,
        `On Error Resume Next`,
        `If fso.FileExists(installer) Then fso.DeleteFile installer, True`,
        `Err.Clear`,
        `CleanupSelf`,
        `WScript.Quit 0`,
    ].join('\r\n');
}

/**
 * Tạo kịch bản Windows CMD (.cmd, UTF-8 không BOM + chcp 65001) để cập nhật NSIS an toàn:
 * - Không phụ thuộc PowerShell ẩn (`powershell -ExecutionPolicy Bypass -WindowStyle Hidden`) vốn rất hay bị
 *   Windows Defender / AV âm thầm chặn khiến app tắt xong mà không bao giờ cài hoặc mở lại.
 * - Dùng `ping -n N 127.0.0.1 >nul` thay cho `timeout` (vì `timeout` thoát ngay khi stdin trỏ về NUL).
 * - Đợi tiến trình chính thoát và dọn toàn bộ tiến trình con khóa tệp trong thư mục cài đặt.
 * - Tự phát hiện cài per-machine (Program Files / HKLM) vs per-user (HKCU) và tự chuyển TEMP sang cùng ổ đĩa
 *   khi app cài trên ổ D:/E: để tránh lỗi cross-volume Rename của NSIS `un.atomicRMDir`.
 * - Dùng `start "" /wait` để chờ trọn vẹn tiến trình GUI NSIS và đối chiếu thực tế phiên bản / `app.asar` sau cài
 *   (tránh bẫy NSIS early-Quit trả ExitCode 0 hoặc PowerShell `[int]$null === 0`).
 * - Nếu cài im lặng không xác minh được bản mới: KHÔNG xóa bộ cài, mở thẳng giao diện cài đặt NSIS để người dùng
 *   không bao giờ bị kẹt. Nếu cài thành công: tự mở lại AI.Type.exe (kèm dự phòng explorer.exe).
 */
function buildWindowsUpdateCmdScript({
    pid,
    downloadedPath,
    installDir,
    execPath,
    expectedVersion = '',
    currentVersion = '',
    logFilePath,
}) {
    const cleanInstallDir = String(installDir || '').replace(/[\\/]+$/, '');
    const exeName = path.win32.basename(execPath || 'AI.Type.exe') || 'AI.Type.exe';
    const psInstallerLiteral = cmdSetEscape(psSingleQuote(downloadedPath));
    const psArgForAllUsers = cmdSetEscape(psSingleQuote(`--updated /S --force-run /allusers /D=${cleanInstallDir}`));
    const psArgForCurrentUser = cmdSetEscape(psSingleQuote(`--updated /S --force-run /currentuser /D=${cleanInstallDir}`));

    return [
        `@echo off`,
        `chcp 65001 >nul 2>&1`,
        `setlocal EnableExtensions DisableDelayedExpansion`,
        ``,
        `set "TARGET_PID=${Number(pid) || 0}"`,
        `set "INSTALLER=${cmdSetEscape(downloadedPath)}"`,
        `set "INSTALL_DIR=${cmdSetEscape(cleanInstallDir)}"`,
        `set "EXE_PATH=${cmdSetEscape(execPath)}"`,
        `set "EXE_NAME=${cmdSetEscape(exeName)}"`,
        `set "EXPECTED_VER=${cmdSetEscape(expectedVersion)}"`,
        `set "CURRENT_VER=${cmdSetEscape(currentVersion)}"`,
        `set "LOG_FILE=${cmdSetEscape(logFilePath)}"`,
        ``,
        `for %%I in ("%LOG_FILE%") do if not exist "%%~dpI" mkdir "%%~dpI" >nul 2>&1`,
        ``,
        `call :LOG "========================================"`,
        `call :LOG "Start Windows auto-update (CMD): PID=%TARGET_PID% current=%CURRENT_VER% expected=%EXPECTED_VER%"`,
        `call :LOG "installer=%INSTALLER% installDir=%INSTALL_DIR% exePath=%EXE_PATH%"`,
        ``,
        `if not exist "%INSTALLER%" (`,
        `  call :LOG "ERROR: Installer file not found: %INSTALLER%"`,
        `  goto END_CLEANUP_SCRIPT`,
        `)`,
        ``,
        `rem Ghi nhận chữ ký tệp trước khi cập nhật để xác minh sau khi NSIS chạy xong`,
        `set "BEFORE_EXE_SIG="`,
        `if exist "%EXE_PATH%" for %%F in ("%EXE_PATH%") do set "BEFORE_EXE_SIG=%%~tF|%%~zF"`,
        `set "BEFORE_ASAR_SIG="`,
        `if exist "%INSTALL_DIR%\\resources\\app.asar" for %%F in ("%INSTALL_DIR%\\resources\\app.asar") do set "BEFORE_ASAR_SIG=%%~tF|%%~zF"`,
        `call :LOG "Before signatures: exe=[%BEFORE_EXE_SIG%] asar=[%BEFORE_ASAR_SIG%]"`,
        ``,
        `set "SYS32=%SystemRoot%\\System32"`,
        `set "TASKLIST_BIN=%SYS32%\\tasklist.exe"`,
        `set "TASKKILL_BIN=%SYS32%\\taskkill.exe"`,
        `set "FIND_BIN=%SYS32%\\find.exe"`,
        `set "FINDSTR_BIN=%SYS32%\\findstr.exe"`,
        `set "PING_BIN=%SYS32%\\ping.exe"`,
        `set "REG_BIN=%SYS32%\\reg.exe"`,
        ``,
        `rem 1. Đợi tiến trình chính thoát (tối đa 12 giây, ép đóng ở giây thứ 6)`,
        `set /a WAIT_COUNT=0`,
        `:WAIT_MAIN`,
        `if "%TARGET_PID%"=="0" goto CLEAN_CHILDREN`,
        `"%TASKLIST_BIN%" /FI "PID eq %TARGET_PID%" /FO CSV /NH 2>nul | "%FIND_BIN%" /I """%TARGET_PID%""" >nul`,
        `if not "%ERRORLEVEL%"=="0" goto CLEAN_CHILDREN`,
        `set /a WAIT_COUNT+=1`,
        `if %WAIT_COUNT% EQU 6 call :FORCE_KILL_MAIN`,
        `if %WAIT_COUNT% GEQ 12 goto CLEAN_CHILDREN`,
        `"%PING_BIN%" -n 2 127.0.0.1 >nul`,
        `goto WAIT_MAIN`,
        ``,
        `:CLEAN_CHILDREN`,
        `call :LOG "Terminating lingering app/helper processes..."`,
        `"%TASKKILL_BIN%" /F /IM "%EXE_NAME%" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "100tiktok-win.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "colab-agent-win.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "edge-tts-win.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "ffmpeg-win.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "yt-dlp-win.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "mariadbd.exe" >nul 2>&1`,
        `"%TASKKILL_BIN%" /F /IM "php.exe" >nul 2>&1`,
        `"%PING_BIN%" -n 3 127.0.0.1 >nul`,
        ``,
        `rem 2. Xác định phạm vi cài đặt (per-machine vs per-user) và quyền ghi`,
        `set "IS_PER_MACHINE=0"`,
        `if defined ProgramFiles echo "%INSTALL_DIR%" | "%FIND_BIN%" /I "%ProgramFiles%" >nul && set "IS_PER_MACHINE=1"`,
        `if defined ProgramFiles(x86) echo "%INSTALL_DIR%" | "%FIND_BIN%" /I "%ProgramFiles(x86)%" >nul && set "IS_PER_MACHINE=1"`,
        `"%REG_BIN%" query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall" /s /f "%INSTALL_DIR%" >nul 2>&1 && set "IS_PER_MACHINE=1"`,
        ``,
        `set "CAN_WRITE=0"`,
        `set "PROBE_FILE=%INSTALL_DIR%\\.aitype_write_probe_%RANDOM%.tmp"`,
        `(echo ok) > "%PROBE_FILE%" 2>nul && (`,
        `  del /f /q "%PROBE_FILE%" >nul 2>&1`,
        `  set "CAN_WRITE=1"`,
        `)`,
        ``,
        `set "SCOPE_FLAG=/currentuser"`,
        `set "NEED_ADMIN=0"`,
        `if "%IS_PER_MACHINE%"=="1" set "SCOPE_FLAG=/allusers"`,
        `if "%IS_PER_MACHINE%"=="1" set "NEED_ADMIN=1"`,
        `if "%CAN_WRITE%"=="0" set "NEED_ADMIN=1"`,
        `call :LOG "Scope check: IS_PER_MACHINE=%IS_PER_MACHINE% CAN_WRITE=%CAN_WRITE% SCOPE_FLAG=%SCOPE_FLAG% NEED_ADMIN=%NEED_ADMIN%"`,
        ``,
        `rem 3. Nếu thư mục cài đặt khác ổ đĩa với TEMP (VD: D:\\ vs C:\\), đặt TEMP cùng ổ đĩa để tránh lỗi NSIS Rename cross-volume`,
        `set "ALT_TMP="`,
        `set "INST_DRV=%INSTALL_DIR:~0,2%"`,
        `set "TEMP_DRV=%TEMP:~0,2%"`,
        `if /I not "%INST_DRV%"=="%TEMP_DRV%" call :SETUP_SAME_DRIVE_TEMP`,
        ``,
        `rem 4. Chạy bộ cài NSIS im lặng và xác minh kết quả thực tế (KHÔNG dùng khối ngoặc kép để tránh lỗi biến/ngoặc đơn)`,
        `set "INSTALLED_OK=0"`,
        `set "NSIS_EXIT=-1"`,
        `if "%NEED_ADMIN%"=="0" call :RUN_NSIS_NORMAL`,
        `if "%INSTALLED_OK%"=="0" call :RUN_NSIS_ELEVATED`,
        ``,
        `if defined ALT_TMP rmdir /s /q "%ALT_TMP%" >nul 2>&1`,
        ``,
        `if "%INSTALLED_OK%"=="0" goto FALLBACK_INTERACTIVE`,
        ``,
        `rem 5. Đã xác minh cài xong bản mới -> đợi 3 giây xem --force-run đã mở lại app chưa; nếu chưa thì mở lại`,
        `call :LOG "Verified updated installation -> checking if app relaunched..."`,
        `"%PING_BIN%" -n 4 127.0.0.1 >nul`,
        `"%TASKLIST_BIN%" /FI "IMAGENAME eq %EXE_NAME%" /FO CSV /NH 2>nul | "%FIND_BIN%" /I """%EXE_NAME%""" >nul`,
        `if not "%ERRORLEVEL%"=="0" call :RELAUNCH_APP`,
        `"%TASKLIST_BIN%" /FI "IMAGENAME eq %EXE_NAME%" /FO CSV /NH 2>nul | "%FIND_BIN%" /I """%EXE_NAME%""" >nul && call :LOG "Updated app is running."`,
        ``,
        `"%PING_BIN%" -n 2 127.0.0.1 >nul`,
        `del /f /q "%INSTALLER%" >nul 2>&1`,
        `goto END_CLEANUP_SCRIPT`,
        ``,
        `:FALLBACK_INTERACTIVE`,
        `call :LOG "Silent install did not verify (exit=%NSIS_EXIT%, expected=%EXPECTED_VER%) -> launching interactive installer UI and preserving installer file"`,
        `start "" "%INSTALLER%"`,
        `if errorlevel 1 explorer.exe "%INSTALLER%"`,
        ``,
        `:END_CLEANUP_SCRIPT`,
        `del /f /q "%~f0" >nul 2>&1`,
        `exit /b 0`,
        ``,
        `:FORCE_KILL_MAIN`,
        `call :LOG "Main PID %TARGET_PID% still alive after 6s -> taskkill /F /PID"`,
        `"%TASKKILL_BIN%" /F /PID %TARGET_PID% >nul 2>&1`,
        `goto :eof`,
        ``,
        `:SETUP_SAME_DRIVE_TEMP`,
        `for %%D in ("%INSTALL_DIR%\\..") do set "PARENT_DIR=%%~fD"`,
        `set "CAND_TMP=%PARENT_DIR%\\.aitype-upd-tmp-%RANDOM%"`,
        `mkdir "%CAND_TMP%" >nul 2>&1`,
        `if errorlevel 1 goto :eof`,
        `set "ALT_TMP=%CAND_TMP%"`,
        `set "TEMP=%CAND_TMP%"`,
        `set "TMP=%CAND_TMP%"`,
        `call :LOG "Cross-drive install (%INST_DRV% vs %TEMP_DRV%) -> redirected TEMP to %CAND_TMP%"`,
        `goto :eof`,
        ``,
        `:RUN_NSIS_NORMAL`,
        `call :LOG "Running NSIS non-elevated: %INSTALLER% --updated /S --force-run %SCOPE_FLAG% /D=%INSTALL_DIR%"`,
        `start "" /wait "%INSTALLER%" --updated /S --force-run %SCOPE_FLAG% /D=%INSTALL_DIR%`,
        `set "NSIS_EXIT=%ERRORLEVEL%"`,
        `call :LOG "Non-elevated NSIS exit code: %NSIS_EXIT%"`,
        `call :VERIFY_INSTALLED`,
        `goto :eof`,
        ``,
        `:RUN_NSIS_ELEVATED`,
        `call :LOG "Attempting elevated NSIS silent install (scope=%SCOPE_FLAG%)..."`,
        `set "PS_BIN=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`,
        `if not exist "%PS_BIN%" set "PS_BIN=powershell.exe"`,
        `if /I "%SCOPE_FLAG%"=="/allusers" goto RUN_NSIS_ELEV_ALL`,
        `"%PS_BIN%" -NoProfile -WindowStyle Hidden -Command "$p = Start-Process -FilePath ${psInstallerLiteral} -ArgumentList ${psArgForCurrentUser} -Verb RunAs -PassThru; if ($null -eq $p) { exit 1 }; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode" >nul 2>&1`,
        `goto RUN_NSIS_ELEV_DONE`,
        `:RUN_NSIS_ELEV_ALL`,
        `"%PS_BIN%" -NoProfile -WindowStyle Hidden -Command "$p = Start-Process -FilePath ${psInstallerLiteral} -ArgumentList ${psArgForAllUsers} -Verb RunAs -PassThru; if ($null -eq $p) { exit 1 }; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode" >nul 2>&1`,
        `:RUN_NSIS_ELEV_DONE`,
        `set "NSIS_EXIT=%ERRORLEVEL%"`,
        `call :LOG "Elevated NSIS exit code: %NSIS_EXIT%"`,
        `call :VERIFY_INSTALLED`,
        `goto :eof`,
        ``,
        `:VERIFY_INSTALLED`,
        `set "INSTALLED_OK=0"`,
        `set "CHECK_EXE="`,
        `if exist "%EXE_PATH%" set "CHECK_EXE=%EXE_PATH%"`,
        `if not defined CHECK_EXE if exist "%INSTALL_DIR%\\%EXE_NAME%" set "CHECK_EXE=%INSTALL_DIR%\\%EXE_NAME%"`,
        `if not defined CHECK_EXE if exist "%LOCALAPPDATA%\\Programs\\AI.Type\\%EXE_NAME%" set "CHECK_EXE=%LOCALAPPDATA%\\Programs\\AI.Type\\%EXE_NAME%"`,
        `if not defined CHECK_EXE if exist "%ProgramFiles%\\AI.Type\\%EXE_NAME%" set "CHECK_EXE=%ProgramFiles%\\AI.Type\\%EXE_NAME%"`,
        `if not defined CHECK_EXE (`,
        `  call :LOG "Verify: executable not found after NSIS!"`,
        `  goto :eof`,
        `)`,
        `if "%EXPECTED_VER%"=="" goto VERIFY_BY_SIG`,
        `for /f "tokens=*" %%K in ('"%REG_BIN%" query "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall" /s /f "Uninstall AI.Type.exe" 2^>nul ^| "%FINDSTR_BIN%" /I /B "HKEY_"') do "%REG_BIN%" query "%%K" /v DisplayVersion 2>nul | "%FIND_BIN%" /I "%EXPECTED_VER%" >nul && set "INSTALLED_OK=1"`,
        `for /f "tokens=*" %%K in ('"%REG_BIN%" query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall" /s /f "Uninstall AI.Type.exe" 2^>nul ^| "%FINDSTR_BIN%" /I /B "HKEY_"') do "%REG_BIN%" query "%%K" /v DisplayVersion 2>nul | "%FIND_BIN%" /I "%EXPECTED_VER%" >nul && set "INSTALLED_OK=1"`,
        `if "%INSTALLED_OK%"=="1" (`,
        `  call :LOG "Verify: AI.Type DisplayVersion %EXPECTED_VER% confirmed in Registry."`,
        `  goto :eof`,
        `)`,
        `:VERIFY_BY_SIG`,
        `set "AFTER_ASAR_SIG="`,
        `if exist "%INSTALL_DIR%\\resources\\app.asar" for %%F in ("%INSTALL_DIR%\\resources\\app.asar") do set "AFTER_ASAR_SIG=%%~tF|%%~zF"`,
        `set "AFTER_EXE_SIG="`,
        `if exist "%CHECK_EXE%" for %%F in ("%CHECK_EXE%") do set "AFTER_EXE_SIG=%%~tF|%%~zF"`,
        `call :LOG "Verify signatures: exe=[%AFTER_EXE_SIG%] asar=[%AFTER_ASAR_SIG%] nsisExit=%NSIS_EXIT%"`,
        `if not "%NSIS_EXIT%"=="0" goto :eof`,
        `if not "%AFTER_ASAR_SIG%"=="" if not "%AFTER_ASAR_SIG%"=="%BEFORE_ASAR_SIG%" set "INSTALLED_OK=1"`,
        `if not "%AFTER_EXE_SIG%"=="" if not "%AFTER_EXE_SIG%"=="%BEFORE_EXE_SIG%" set "INSTALLED_OK=1"`,
        `goto :eof`,
        ``,
        `:RELAUNCH_APP`,
        `set "LAUNCH_EXE="`,
        `if exist "%EXE_PATH%" set "LAUNCH_EXE=%EXE_PATH%"`,
        `if not defined LAUNCH_EXE if exist "%INSTALL_DIR%\\%EXE_NAME%" set "LAUNCH_EXE=%INSTALL_DIR%\\%EXE_NAME%"`,
        `if not defined LAUNCH_EXE if exist "%LOCALAPPDATA%\\Programs\\AI.Type\\%EXE_NAME%" set "LAUNCH_EXE=%LOCALAPPDATA%\\Programs\\AI.Type\\%EXE_NAME%"`,
        `if not defined LAUNCH_EXE if exist "%LOCALAPPDATA%\\Programs\\typing\\%EXE_NAME%" set "LAUNCH_EXE=%LOCALAPPDATA%\\Programs\\typing\\%EXE_NAME%"`,
        `if not defined LAUNCH_EXE if exist "%ProgramFiles%\\AI.Type\\%EXE_NAME%" set "LAUNCH_EXE=%ProgramFiles%\\AI.Type\\%EXE_NAME%"`,
        `if not defined LAUNCH_EXE if exist "%ProgramFiles%\\typing\\%EXE_NAME%" set "LAUNCH_EXE=%ProgramFiles%\\typing\\%EXE_NAME%"`,
        `if not defined LAUNCH_EXE (`,
        `  call :LOG "WARNING: Could not find updated executable to relaunch!"`,
        `  goto :eof`,
        `)`,
        `for %%F in ("%LAUNCH_EXE%") do set "LAUNCH_DIR=%%~dpF"`,
        `call :LOG "Relaunching updated app via start: %LAUNCH_EXE%"`,
        `start "" /D "%LAUNCH_DIR%" "%LAUNCH_EXE%"`,
        `"%PING_BIN%" -n 3 127.0.0.1 >nul`,
        `"%TASKLIST_BIN%" /FI "IMAGENAME eq %EXE_NAME%" /FO CSV /NH 2>nul | "%FIND_BIN%" /I """%EXE_NAME%""" >nul`,
        `if not "%ERRORLEVEL%"=="0" call :RELAUNCH_VIA_EXPLORER`,
        `goto :eof`,
        ``,
        `:RELAUNCH_VIA_EXPLORER`,
        `call :LOG "App not visible yet after start -> retrying via explorer.exe: %LAUNCH_EXE%"`,
        `explorer.exe "%LAUNCH_EXE%"`,
        `goto :eof`,
        ``,
        `:LOG`,
        `setlocal EnableDelayedExpansion`,
        `set "LOG_MSG=%~1"`,
        `>> "!LOG_FILE!" echo [!DATE! !TIME!] !LOG_MSG!`,
        `endlocal`,
        `goto :eof`,
    ].join('\r\n');
}

/**
 * Tạo kịch bản PowerShell cập nhật Windows (giữ export tương thích ngược).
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
    const exeName = path.win32.basename(execPath || 'AI.Type.exe') || 'AI.Type.exe';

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
        `      $p = Start-Process -FilePath $installer -ArgumentList $argStr -Verb RunAs -PassThru`,
        `    } else {`,
        `      $p = Start-Process -FilePath $installer -ArgumentList $argStr -PassThru`,
        `    }`,
        `    if ($null -eq $p) { return -1 }`,
        `    $null = $p.Handle`,
        `    $p.WaitForExit()`,
        `    if ($null -eq $p.ExitCode) { return -1 }`,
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
/**
 * Dọn các biến môi trường bị Electron tự tiêm trong runtime trên Linux trước khi khởi động lại app.
 * Đặc biệt CHROME_DESKTOP nếu bị kế thừa sang tiến trình Electron mới sẽ khiến libgio/GTK tạo luồng nền
 * sớm trong zygote, làm CHECK(sandbox::ThreadHelpers::IsSingleThreaded()) nổ SIGTRAP (trap int3)
 * khiến toàn bộ WebTool (<webview>) treo xám không tải được trang nào.
 */
function buildCleanLinuxRelaunchEnv(baseEnv = process.env) {
    const cleanEnv = { ...(baseEnv || {}) };
    if (cleanEnv.ORIGINAL_XDG_CURRENT_DESKTOP) {
        cleanEnv.XDG_CURRENT_DESKTOP = cleanEnv.ORIGINAL_XDG_CURRENT_DESKTOP;
        delete cleanEnv.ORIGINAL_XDG_CURRENT_DESKTOP;
    }
    delete cleanEnv.CHROME_DESKTOP;
    delete cleanEnv.GDK_BACKEND;
    delete cleanEnv.NO_AT_BRIDGE;
    delete cleanEnv.GIO_LAUNCHED_DESKTOP_FILE_PID;
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    return cleanEnv;
}

function buildLinuxUpdateScript({
    mode,
    pid,
    downloadedPath,
    targetPath,
    execPath,
}) {
    const cleanPrelude = `# Đóng các file descriptor thừa rò rỉ từ tiến trình Electron cũ (giữ lại 0,1,2 và tệp script hiện tại)
for fd_path in /proc/$$/fd/*; do
  fd="\${fd_path##*/}"
  if [ "$fd" -gt 2 ] 2>/dev/null; then
    case "$(readlink "$fd_path" 2>/dev/null || true)" in
      *apply-update-*.sh) continue ;;
    esac
    eval "exec \${fd}>&-" 2>/dev/null || true
  fi
done

# Khôi phục môi trường desktop sạch (tránh CHROME_DESKTOP làm crash zygote khiến WebTool đơ xám)
if [ -n "\${ORIGINAL_XDG_CURRENT_DESKTOP:-}" ]; then
  export XDG_CURRENT_DESKTOP="$ORIGINAL_XDG_CURRENT_DESKTOP"
fi
unset CHROME_DESKTOP ORIGINAL_XDG_CURRENT_DESKTOP GDK_BACKEND NO_AT_BRIDGE GIO_LAUNCHED_DESKTOP_FILE_PID ELECTRON_RUN_AS_NODE`;

    if (mode === 'appimage') {
        return `#!/bin/bash
set -u
PID=${Number(pid) || 0}
TARGET=${shSingleQuote(targetPath)}
NEW_FILE=${shSingleQuote(downloadedPath)}
BAK="\${TARGET}.old_update"

${cleanPrelude}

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
nohup "$TARGET" --no-sandbox </dev/null >/dev/null 2>&1 &
`;
    }

    return `#!/bin/bash
set -u
PID=${Number(pid) || 0}
DEB_FILE=${shSingleQuote(downloadedPath)}
EXEC_BIN=${shSingleQuote(execPath)}

${cleanPrelude}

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
nohup "$EXEC_BIN" --no-sandbox </dev/null >/dev/null 2>&1 &
`;
}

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
    shell = null,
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
                        cache: 'no-store',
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
                        const httpErr = new Error(`Google Drive trả về mã lỗi HTTP ${res.status}.`);
                        httpErr.httpStatus = res.status;
                        throw httpErr;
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
                    const httpErr = new Error(`Google Drive trả về mã lỗi HTTP ${status}.`);
                    httpErr.httpStatus = status;
                    throw httpErr;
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
                    const httpStatus = Number(err && err.httpStatus ? err.httpStatus : 0);
                    const isMissingFile = httpStatus === 404 || httpStatus === 410;
                    if (isMissingFile && attempt >= candidateBaseUrls.length) {
                        break;
                    }
                    await new Promise((r) => setTimeout(r, isMissingFile ? 300 : 1500 * attempt));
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
            const currentVer = typeof getCurrentVersion === 'function' ? String(getCurrentVersion() || '') : '';
            const ts = Date.now();
            const sysRoot = process.env.SystemRoot || 'C:\\Windows';
            const sys32 = path.join(sysRoot, 'System32');

            const trySpawnDetachedHelper = async (bin, args, label) => {
                try {
                    const child = spawn(bin, args, {
                        detached: true,
                        stdio: 'ignore',
                        windowsHide: true,
                    });
                    if (!child || !child.pid) return false;
                    const earlyFailure = await new Promise((resolve) => {
                        let settled = false;
                        const done = (errMsg) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(timer);
                            resolve(errMsg);
                        };
                        const timer = setTimeout(() => done(null), 260);
                        child.once('error', (err) => done(err?.message || String(err)));
                        child.once('exit', (code) => {
                            if (code && code !== 0) done(`${label} exited early with code ${code}`);
                            else done(null);
                        });
                    });
                    if (!earlyFailure) {
                        child.unref();
                        return true;
                    }
                    writeLog(`[AutoUpdate][Windows] ${label} gặp lỗi khởi chạy (${earlyFailure}).`);
                } catch (spawnErr) {
                    writeLog(`[AutoUpdate][Windows] Lỗi spawn ${label}: ${spawnErr?.message || spawnErr}`);
                }
                return false;
            };

            let helperLaunched = false;

            // Tầng 1 (Ưu tiên tuyệt đối): wscript.exe + VBScript UTF-16 LE BOM
            // wscript.exe là binary GUI, chạy hoàn toàn qua COM/WMI nội bộ -> KHÔNG bao giờ bật cửa sổ Terminal / `find /I`
            const wscriptExe = path.join(sys32, 'wscript.exe');
            if (fs.existsSync(wscriptExe)) {
                const vbsScriptPath = path.join(tempDir, `apply-update-${ts}.vbs`);
                const vbsContent = buildWindowsUpdateVbsScript({
                    pid,
                    downloadedPath,
                    installDir,
                    execPath,
                    expectedVersion,
                    currentVersion: currentVer,
                    logFilePath,
                });
                // Ghi UTF-16 LE có BOM (0xFF 0xFE) để wscript.exe đọc chuẩn đường dẫn tiếng Việt Unicode
                const vbsBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbsContent, 'utf16le')]);
                fs.writeFileSync(vbsScriptPath, vbsBuf);

                helperLaunched = await trySpawnDetachedHelper(
                    wscriptExe,
                    ['//B', '//Nologo', vbsScriptPath],
                    'wscript.exe'
                );
                if (!helperLaunched) {
                    try { fs.unlinkSync(vbsScriptPath); } catch (_) {}
                }
            }

            // Tầng 2 (Dự phòng khi máy doanh nghiệp tắt WSH): conhost.exe --headless bọc cmd.exe
            // tuyệt đối KHÔNG spawn trực tiếp cmd.exe với detached: true (libuv đặt DETACHED_PROCESS làm bật Terminal liên tục trên Win11)
            if (!helperLaunched) {
                const conhostExe = path.join(sys32, 'conhost.exe');
                const fullCmdExe = path.join(sys32, 'cmd.exe');
                const cmdBin =
                    process.env.ComSpec && fs.existsSync(process.env.ComSpec)
                        ? process.env.ComSpec
                        : fs.existsSync(fullCmdExe)
                          ? fullCmdExe
                          : 'cmd.exe';
                if (fs.existsSync(conhostExe)) {
                    const cmdScriptPath = path.join(tempDir, `apply-update-${ts}.cmd`);
                    const cmdContent = buildWindowsUpdateCmdScript({
                        pid,
                        downloadedPath,
                        installDir,
                        execPath,
                        expectedVersion,
                        currentVersion: currentVer,
                        logFilePath,
                    });
                    fs.writeFileSync(cmdScriptPath, cmdContent, 'utf8');
                    helperLaunched = await trySpawnDetachedHelper(
                        conhostExe,
                        ['--headless', cmdBin, '/d', '/c', 'call', cmdScriptPath],
                        'conhost.exe --headless'
                    );
                    if (!helperLaunched) {
                        try { fs.unlinkSync(cmdScriptPath); } catch (_) {}
                    }
                }
            }

            if (!helperLaunched) {
                // Tầng 3 (Dự phòng tối hậu): mở thẳng tệp cài đặt NSIS GUI (không dùng terminal)
                if (shell && typeof shell.openPath === 'function') {
                    const openErr = await shell.openPath(downloadedPath);
                    if (openErr) {
                        throw new Error(`Không thể tự mở bộ cài đặt Windows (${openErr}). Tệp đã tải sẵn tại: ${downloadedPath}`);
                    }
                } else {
                    const directChild = spawn(downloadedPath, ['--updated', '--force-run'], {
                        detached: true,
                        stdio: 'ignore',
                    });
                    if (!directChild || !directChild.pid) {
                        throw new Error(`Không thể khởi chạy bộ cài đặt Windows. Tệp đã tải sẵn tại: ${downloadedPath}`);
                    }
                    directChild.unref();
                }
            }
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
            const cleanLinuxEnv = buildCleanLinuxRelaunchEnv(process.env);

            if (appImagePath && ext === '.appimage') {
                const shContent = buildLinuxUpdateScript({
                    mode: 'appimage',
                    pid,
                    downloadedPath,
                    targetPath: appImagePath,
                    execPath,
                });
                fs.writeFileSync(shPath, shContent, { mode: 0o755 });
                const child = spawn('/bin/bash', [shPath], {
                    detached: true,
                    stdio: 'ignore',
                    env: cleanLinuxEnv,
                });
                child.unref();
            } else if (ext === '.deb') {
                const shContent = buildLinuxUpdateScript({
                    mode: 'deb',
                    pid,
                    downloadedPath,
                    execPath,
                });
                fs.writeFileSync(shPath, shContent, { mode: 0o755 });
                const child = spawn('/bin/bash', [shPath], {
                    detached: true,
                    stdio: 'ignore',
                    env: cleanLinuxEnv,
                });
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
            }, 800);
        }, 250);

        return { success: true, installing: true };
    }

    const STALE_UPDATE_CHECK_MS = 2 * 60 * 1000;

    async function startUpdate({ autoInstall = true, forceRefresh = false } = {}) {
        if (isDownloading) {
            return { success: false, message: 'Đang tải bản cập nhật...' };
        }

        const checkedAtMs = currentState.checkedAt ? Date.parse(currentState.checkedAt) : 0;
        const isStaleCheck =
            !checkedAtMs || !Number.isFinite(checkedAtMs) || Date.now() - checkedAtMs > STALE_UPDATE_CHECK_MS;
        const mustRefresh =
            Boolean(forceRefresh) ||
            currentState.stage === 'error' ||
            !currentState.hasUpdate ||
            !currentState.asset ||
            !currentState.asset.fileId ||
            isStaleCheck;

        // Luôn làm mới thông tin tệp cài đặt khi thử lại sau lỗi hoặc metadata đã quá hạn (tránh kẹt fileId cũ đã bị prune)
        if (mustRefresh) {
            await checkForUpdates(true);
        }
        if (!currentState.hasUpdate || !currentState.asset || !currentState.asset.fileId) {
            return {
                success: false,
                message: currentState.error || 'Chưa có phiên bản mới phù hợp trên Google Drive.',
            };
        }

        let retriedAfterMissing = false;

        while (true) {
            const activeAsset = currentState.asset;
            isDownloading = true;
            activeAbortController = new AbortController();
            pushState({
                stage: 'downloading',
                percent: 0,
                downloadedBytes: 0,
                totalBytes: activeAsset.sizeBytes || 0,
                speedBytesPerSec: 0,
                etaSeconds: null,
                error: null,
                message: `Đang kết nối Google Drive để tải ${activeAsset.fileName}...`,
            });

            try {
                const downloadedPath = await downloadToFile(activeAsset, activeAbortController.signal);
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

                const httpStatus = Number(err && err.httpStatus ? err.httpStatus : 0);
                const errMsg = err && err.message ? err.message : String(err);
                const isMissingFile =
                    httpStatus === 404 || httpStatus === 410 || /\bHTTP\s*(404|410)\b/i.test(errMsg);

                // Nếu fileId vừa bị xóa/prune khi có bản mới hơn, tự quét lại Google Drive 1 lần và tải bản mới ngay
                if (isMissingFile && !retriedAfterMissing) {
                    retriedAfterMissing = true;
                    const failedFileId = activeAsset.fileId;
                    writeLog(
                        `[AutoUpdate] Tệp ${activeAsset.fileName} (${failedFileId}) trả về HTTP ${httpStatus || 404}, đang quét lại Google Drive để lấy bản mới nhất...`
                    );
                    await checkForUpdates(true);
                    if (
                        currentState.hasUpdate &&
                        currentState.asset &&
                        currentState.asset.fileId &&
                        currentState.asset.fileId !== failedFileId
                    ) {
                        writeLog(
                            `[AutoUpdate] Đã phát hiện bộ cài mới v${currentState.remoteVersion} (${currentState.asset.fileName}), tự động tải lại...`
                        );
                        continue;
                    }
                    if (currentState.stage === 'up-to-date') {
                        return { success: false, message: currentState.message };
                    }
                }

                writeLog(`[AutoUpdate] Lỗi tải/cài đặt cập nhật: ${errMsg}`);
                const displayError = isMissingFile
                    ? 'Tệp bộ cài trước đó trên Google Drive đã được thay thế hoặc bị gỡ bỏ (HTTP 404). Vui lòng bấm Thử lại hoặc mở Google Drive tải bản mới nhất.'
                    : errMsg;
                pushState({
                    stage: 'error',
                    error: displayError,
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    message: `Cập nhật thất bại: ${displayError}`,
                });
                return { success: false, error: displayError };
            }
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
    buildWindowsUpdateVbsScript,
    buildWindowsUpdateCmdScript,
    buildWindowsUpdatePsScript,
    buildMacUpdateScripts,
    buildCleanLinuxRelaunchEnv,
    buildLinuxUpdateScript,
    createGoogleDriveUpdater,
};
