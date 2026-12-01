'use strict';

/**
 * Bộ tự động kiểm tra, tải và ghi đè cập nhật AI.Type trực tiếp từ Google Drive.
 * - Quét thư mục Google Drive công khai (hỗ trợ cả update-manifest.json, latest*.yml và quét tên tệp bộ cài).
 * - Tự vượt trang xác nhận quét virus cho tệp dung lượng lớn (>100MB) của Google Drive.
 * - Kiểm tra chữ ký đầu tệp (magic bytes) và SHA-512 (nếu có) trước khi ghi đè.
 * - Ghi đè trực tiếp lên bản đang cài đặt trên Windows (NSIS /S), macOS (.zip/.dmg -> .app), Ubuntu (.AppImage/.deb) rồi khởi động lại ứng dụng.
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
    if (!Array.isArray(setCookieHeaders)) return;
    for (const raw of setCookieHeaders) {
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
        timeoutMs = 20000,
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

async function fetchText(targetUrl, options = {}) {
    const maxBytes = options.maxBytes || 4 * 1024 * 1024;
    const { res } = await httpRequest(targetUrl, options);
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

/**
 * Quét danh sách tệp trong thư mục Google Drive công khai mà không cần API key.
 */
async function listGoogleDriveFolder(folderId = GOOGLE_DRIVE_FOLDER_ID) {
    const entriesMap = new Map();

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
        const embedHtml = await fetchText(embedUrl, { timeoutMs: 15000 });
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
        const mainHtml = await fetchText(folderUrl, { timeoutMs: 15000, maxBytes: 8 * 1024 * 1024 });
        const unesc = unescapeGoogleDriveJsString(mainHtml);
        const itemRegex = new RegExp(
            `\\["([a-zA-Z0-9_-]{15,60})",\\["${folderId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}"\\],"([^"]{1,240})"`,
            'g'
        );
        let m;
        while ((m = itemRegex.exec(unesc)) !== null) {
            const fileId = m[1];
            const name = m[2];
            // Thử đọc kích thước tệp (bytes) nằm gần sau tên tệp trong mảng metadata của Drive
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

async function fetchSmallDriveFileText(fileId, timeoutMs = 15000) {
    const cookieJar = new Map();
    const url1 = buildGdriveDirectUrl(fileId);
    const { res } = await httpRequest(url1, { timeoutMs, cookieJar });
    const chunks = [];
    let total = 0;
    await new Promise((resolve, reject) => {
        res.on('data', (c) => {
            total += c.length;
            if (total <= 2 * 1024 * 1024) chunks.push(c);
        });
        res.on('end', resolve);
        res.on('error', reject);
    });
    const text = Buffer.concat(chunks).toString('utf8');
    const ctype = String(res.headers['content-type'] || '').toLowerCase();
    if (ctype.includes('text/html') && text.includes('download-form')) {
        const nextUrl = parseGoogleDriveConfirmUrl(text, fileId);
        return await fetchText(nextUrl, { timeoutMs, cookieJar });
    }
    if ((res.statusCode || 0) >= 400) {
        throw new Error(`HTTP ${res.statusCode}`);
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
        let score = isZip ? 80 : 50; // Ưu tiên .zip vì bung bằng ditto -xk nhanh và sạch hơn DMG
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
}) {
    const ctx = detectInstallContext(platform, arch, env);
    const entries = await listGoogleDriveFolder(folderId);

    let releaseNotes = '';
    let bestCandidate = null; // { version, fileId, fileName, ext, sizeBytes, sha512, source }

    // 1. Ưu tiên đọc update-manifest.json nếu có trong thư mục Google Drive
    const manifestEntry = entries.find((e) => e.name.toLowerCase() === 'update-manifest.json');
    if (manifestEntry) {
        try {
            const raw = await fetchSmallDriveFileText(manifestEntry.fileId, 12000);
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
            const ymlText = await fetchSmallDriveFileText(ymlEntry.fileId, 12000);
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
        // Kiểm tra xem có phải HTML lỗi hay không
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

function readMacBundleShortVersion(appBundlePath) {
    try {
        const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
        if (!fs.existsSync(plistPath)) return null;
        const content = fs.readFileSync(plistPath, 'utf8');
        const m = content.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/i);
        if (m && m[1]) return m[1].trim();
    } catch (_) {}
    if (process.platform === 'darwin') {
        try {
            const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
            const res = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plistPath], {
                encoding: 'utf8',
            });
            if (res.status === 0 && res.stdout) return res.stdout.trim();
        } catch (_) {}
    }
    return null;
}

function createGoogleDriveUpdater({
    app,
    getCurrentVersion,
    emitStatus,
    log,
    onBeforeQuit,
    folderId = GOOGLE_DRIVE_FOLDER_ID,
}) {
    let currentState = {
        stage: 'idle', // idle | checking | available | up-to-date | downloading | verifying | installing | dev-ready | error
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

    async function downloadToFile(asset, signal) {
        const tempDir = path.join(app.getPath('temp'), 'ai-type-updater');
        fs.mkdirSync(tempDir, { recursive: true });

        const safeName = String(asset.fileName || `AI.Type-update${asset.ext || ''}`).replace(/[^a-zA-Z0-9._ -]/g, '_');
        const finalPath = path.join(tempDir, safeName);
        const partPath = `${finalPath}.part`;
        try {
            if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch (_) {}

        const cookieJar = new Map();
        const initialUrl = asset.downloadUrl || buildGdriveDirectUrl(asset.fileId);

        const openBinaryStream = async (url, attempt = 0) => {
            const { res, finalUrl } = await httpRequest(url, {
                timeoutMs: 30000,
                maxRedirects: 10,
                cookieJar,
                signal,
            });
            const status = res.statusCode || 0;
            const ctype = String(res.headers['content-type'] || '').toLowerCase();

            if (status >= 400) {
                res.resume();
                throw new Error(`Google Drive trả về mã lỗi HTTP ${status}.`);
            }

            // Nếu Google Drive trả về trang HTML cảnh báo tệp lớn (>100MB), bóc form confirm rồi tải tiếp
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
                writeLog(`[AutoUpdate] Đã xác nhận tải tệp lớn Google Drive -> tiếp tục tải nhị phân...`);
                return await openBinaryStream(confirmedUrl, attempt + 1);
            }

            return { res, finalUrl };
        };

        const { res } = await openBinaryStream(initialUrl, 0);
        const headerTotal = parseInt(res.headers['content-length'] || '0', 10) || 0;
        const totalBytes = headerTotal || Number(asset.sizeBytes || 0);

        let downloadedBytes = 0;
        const startTs = Date.now();
        let lastEmitTs = 0;

        await new Promise((resolve, reject) => {
            const out = fs.createWriteStream(partPath);
            let settled = false;
            const fail = (err) => {
                if (settled) return;
                settled = true;
                try {
                    res.destroy();
                } catch (_) {}
                try {
                    out.destroy();
                } catch (_) {}
                try {
                    if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
                } catch (_) {}
                reject(err);
            };

            const onAbort = () => fail(new Error('CANCELLED'));
            if (signal) {
                if (signal.aborted) return onAbort();
                signal.addEventListener('abort', onAbort, { once: true });
            }

            res.on('data', (chunk) => {
                downloadedBytes += chunk.length;
                const now = Date.now();
                if (now - lastEmitTs >= 180) {
                    lastEmitTs = now;
                    const elapsedSec = Math.max(0.2, (now - startTs) / 1000);
                    const speed = downloadedBytes / elapsedSec;
                    const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
                    const eta = totalBytes > 0 && speed > 0 ? Math.max(1, Math.round((totalBytes - downloadedBytes) / speed)) : null;
                    pushState({
                        stage: 'downloading',
                        percent,
                        downloadedBytes,
                        totalBytes,
                        speedBytesPerSec: Math.round(speed),
                        etaSeconds: eta,
                        message: `Đang tải AI.Type v${currentState.remoteVersion}... (${percent}%)`,
                    });
                }
            });

            res.on('error', fail);
            out.on('error', fail);
            out.on('finish', () => {
                if (settled) return;
                settled = true;
                if (signal) {
                    try {
                        signal.removeEventListener('abort', onAbort);
                    } catch (_) {}
                }
                resolve();
            });
            res.pipe(out);
        });

        pushState({
            stage: 'verifying',
            percent: 100,
            downloadedBytes,
            totalBytes: Math.max(totalBytes, downloadedBytes),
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

    function applyUpdateAndRestart(downloadedPath) {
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

        pushState({
            stage: 'installing',
            downloadedPath,
            message: 'Đang đóng bản cũ, ghi đè phiên bản mới và tự động mở lại ứng dụng...',
        });
        writeLog(`[AutoUpdate] Áp dụng cập nhật từ ${downloadedPath} trên ${platform}...`);

        if (platform === 'win32') {
            const installDir = path.dirname(execPath);
            const psScriptPath = path.join(tempDir, `apply-update-${Date.now()}.ps1`);
            // NSIS yêu cầu /D=<path> nằm cuối cùng và không bọc dấu ngoặc kép
            const psContent = [
                `$ErrorActionPreference = 'SilentlyContinue'`,
                `$targetPid = ${pid}`,
                `for ($i = 0; $i -lt 60; $i++) {`,
                `  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }`,
                `  Start-Sleep -Milliseconds 500`,
                `}`,
                `$installer = ${psSingleQuote(downloadedPath)}`,
                `$installDir = ${psSingleQuote(installDir)}`,
                `$exePath = ${psSingleQuote(execPath)}`,
                `$proc = Start-Process -FilePath $installer -ArgumentList ("/S /D=" + $installDir) -Wait -PassThru`,
                `Start-Sleep -Seconds 1`,
                `if (Test-Path $exePath) { Start-Process -FilePath $exePath }`,
                `Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue`,
                `Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`,
            ].join('\r\n');
            fs.writeFileSync(psScriptPath, psContent, 'utf8');

            const child = spawn(
                'powershell.exe',
                ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psScriptPath],
                { detached: true, stdio: 'ignore', windowsHide: true }
            );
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
                const unzipRes = spawnSync('ditto', ['-xk', downloadedPath, stageDir], { encoding: 'utf8' });
                if (unzipRes.status !== 0) {
                    throw new Error(`Không thể giải nén bộ cài macOS: ${unzipRes.stderr || unzipRes.status}`);
                }
            } else if (ext === '.dmg') {
                const mountDir = path.join(tempDir, `dmg-mnt-${ts}`);
                fs.mkdirSync(mountDir, { recursive: true });
                const attachRes = spawnSync(
                    'hdiutil',
                    ['attach', '-nobrowse', '-readonly', '-mountpoint', mountDir, downloadedPath],
                    { encoding: 'utf8' }
                );
                if (attachRes.status !== 0) {
                    throw new Error(`Không thể gắn tệp DMG: ${attachRes.stderr || attachRes.status}`);
                }
                try {
                    const dmgApp = fs.readdirSync(mountDir).find((f) => f.endsWith('.app'));
                    if (!dmgApp) throw new Error('Không tìm thấy gói .app bên trong tệp DMG.');
                    const copyRes = spawnSync('ditto', [path.join(mountDir, dmgApp), path.join(stageDir, dmgApp)], {
                        encoding: 'utf8',
                    });
                    if (copyRes.status !== 0) {
                        throw new Error(`Không thể sao chép .app từ DMG: ${copyRes.stderr || copyRes.status}`);
                    }
                } finally {
                    spawnSync('hdiutil', ['detach', mountDir, '-force'], { encoding: 'utf8' });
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
            const targetAppPath = resolveMacTargetAppPath(appBundlePath, extractedAppPath);

            // Gỡ sẵn quarantine trên gói vừa giải nén
            try {
                spawnSync('xattr', ['-dr', 'com.apple.quarantine', extractedAppPath], { encoding: 'utf8' });
            } catch (_) {}

            let logFilePath = path.join(tempDir, 'auto-update-mac.log');
            try {
                const logsDir = app.getPath('logs');
                if (logsDir) {
                    fs.mkdirSync(logsDir, { recursive: true });
                    logFilePath = path.join(logsDir, 'auto-update.log');
                }
            } catch (_) {}

            writeLog(
                `[AutoUpdate][macOS] running=${appBundlePath} target=${targetAppPath} extracted=${extractedAppPath} expectedVer=${expectedVersion} log=${logFilePath}`
            );

            const rootShPath = path.join(tempDir, `apply-update-root-${ts}.sh`);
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
xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
xattr -dr com.apple.provenance "$TARGET_APP" 2>/dev/null || true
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
            fs.writeFileSync(rootShPath, rootShContent, { mode: 0o755 });

            const shPath = path.join(tempDir, `apply-update-${ts}.sh`);
            const shContent = `#!/bin/bash
set -u
PID=${pid}
RUNNING_APP=${shSingleQuote(appBundlePath)}
TARGET_APP=${shSingleQuote(targetAppPath)}
NEW_APP=${shSingleQuote(extractedAppPath)}
STAGE_DIR=${shSingleQuote(stageDir)}
ARCHIVE=${shSingleQuote(downloadedPath)}
ROOT_SH=${shSingleQuote(rootShPath)}
EXPECTED_VER=${shSingleQuote(expectedVersion)}
LOG_FILE=${shSingleQuote(logFilePath)}
TARGET_PARENT="$(dirname "$TARGET_APP")"
STAGE_SIBLING="\${TARGET_APP}.new_update"
BAK_APP="\${TARGET_APP}.old_update"

exec >>"$LOG_FILE" 2>&1
echo "========================================"
echo "[AutoUpdate] $(date -u '+%Y-%m-%dT%H:%M:%SZ') Start macOS update"
echo "[AutoUpdate] PID=$PID RUNNING_APP=$RUNNING_APP TARGET_APP=$TARGET_APP EXPECTED_VER=$EXPECTED_VER"

# 1. Đợi tiến trình chính và các Helper của bản cũ thoát hoàn toàn
for i in $(seq 1 40); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done
if kill -0 "$PID" 2>/dev/null; then
  echo "[AutoUpdate] Main PID $PID still alive after 20s -> sending SIGTERM"
  kill -TERM "$PID" 2>/dev/null || true
  sleep 2
fi

# Đợi thêm ngắn cho các Electron Helper đóng hết file handle bên trong .app
for i in $(seq 1 12); do
  if ! pgrep -f "$RUNNING_APP/Contents/" >/dev/null 2>&1; then break; fi
  if [ "$i" -eq 6 ]; then
    pkill -TERM -f "$RUNNING_APP/Contents/" 2>/dev/null || true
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
  xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
  xattr -dr com.apple.provenance "$TARGET_APP" 2>/dev/null || true
  rm -rf "$BAK_APP" 2>/dev/null || true
  return 0
}

REPLACED=0
if do_atomic_replace && verify_installed_version; then
  echo "[AutoUpdate] Non-privileged atomic replace succeeded."
  REPLACED=1
else
  echo "[AutoUpdate] Non-privileged replace failed (likely /Applications permission or macOS App Management TCC). Escalating via osascript..."
  if [ ! -e "$TARGET_APP" ] && [ -e "$BAK_APP" ]; then
    mv "$BAK_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  rm -rf "$STAGE_SIBLING" 2>/dev/null || true

  if /usr/bin/osascript - "$ROOT_SH" "$ORIG_OWNER" <<'APPLESCRIPT'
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
  echo "[AutoUpdate] Launching updated app: $TARGET_APP"
  open -n "$TARGET_APP"
else
  echo "[AutoUpdate] FAILED to replace $TARGET_APP -> keeping extracted app at $NEW_APP for manual drag-and-drop."
  rm -f "$ROOT_SH" "$0" 2>/dev/null || true
  open -R "$NEW_APP" 2>/dev/null || true
  open "/Applications" 2>/dev/null || true
  /usr/bin/osascript - "$EXPECTED_VER" "$TARGET_APP" "$LOG_FILE" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  set verStr to item 1 of argv
  set targetPath to item 2 of argv
  set logPath to item 3 of argv
  display dialog "macOS không cho phép tự động ghi đè ứng dụng tại " & targetPath & " (do quyền quản trị hoặc quyền Quản lý Ứng dụng của macOS)." & return & return & "Bản mới AI.Type " & verStr & " đã được giải nén sẵn trong Finder. Hãy kéo thả AI.Type.app vào thư mục Applications để hoàn tất cập nhật." & return & return & "Nhật ký lỗi: " & logPath buttons {"OK"} default button "OK" with title "Cập nhật AI.Type"
end run
APPLESCRIPT
fi
`;
            fs.writeFileSync(shPath, shContent, { mode: 0o755 });
            const child = spawn('/bin/bash', [shPath], { detached: true, stdio: 'ignore' });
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
            }, 3500);
        }, 300);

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
                return applyUpdateAndRestart(downloadedPath);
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

    function installDownloadedUpdate() {
        if (!currentState.downloadedPath) {
            return { success: false, error: 'Chưa có tệp cập nhật nào được tải về.' };
        }
        try {
            return applyUpdateAndRestart(currentState.downloadedPath);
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
    createGoogleDriveUpdater,
};
