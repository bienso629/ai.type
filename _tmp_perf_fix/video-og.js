'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const NodeBB = require.main;
let sharp = null;
try {
    sharp = NodeBB ? NodeBB.require('sharp') : require('/home/yenai/projects/type/node_modules/sharp');
} catch (err) {
    try {
        sharp = require('/home/yenai/projects/type/node_modules/sharp');
    } catch (e2) {
        sharp = null;
    }
}

const UPLOADS_DIR = '/home/yenai/projects/type/public/uploads/video-thumbs';
const PUBLIC_URL_PREFIX = '/assets/uploads/video-thumbs';
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// Tránh gọi trùng lặp đồng thời hoặc spam thử lại liên tục với video đã chết link
const inFlight = new Map();
const failedCache = new Map();
const FAILED_TTL_MS = 1000 * 60 * 30; // 30 phút

function ensureThumbsDir() {
    if (!fs.existsSync(UPLOADS_DIR)) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
}

function getThumbDiskPath(tid) {
    return path.join(UPLOADS_DIR, `topic-${parseInt(tid, 10)}.jpg`);
}

function getExistingThumbInfo(tid, siteUrl) {
    const cleanTid = parseInt(tid, 10);
    if (!cleanTid) return null;
    const diskPath = getThumbDiskPath(cleanTid);
    try {
        const st = fs.statSync(diskPath);
        if (st.isFile() && st.size > 1000) {
            const ver = Math.floor(st.mtimeMs / 1000);
            const base = String(siteUrl || 'https://type.vn').replace(/\/+$/, '');
            return {
                url: `${base}${PUBLIC_URL_PREFIX}/topic-${cleanTid}.jpg?${ver}`,
                width: OG_WIDTH,
                height: OG_HEIGHT,
                type: 'image/jpeg',
                diskPath,
                size: st.size,
            };
        }
    } catch (e) {
        return null;
    }
    return null;
}

function removeThumbIfExists(tid) {
    const cleanTid = parseInt(tid, 10);
    if (!cleanTid) return;
    try {
        const p = getThumbDiskPath(cleanTid);
        if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (e) {
        // ignore
    }
}

function hasRealInlineImage(content) {
    if (!content || typeof content !== 'string') return false;
    // Kiểm tra markdown image ![alt](url)
    if (/!\[[^\]]*\]\(\s*https?:\/\/[^)\s]+\s*\)/i.test(content) || /!\[[^\]]*\]\(\s*\/[^)\s]+\s*\)/i.test(content)) {
        return true;
    }
    // Kiểm tra HTML <img> bỏ qua emoji/avatar
    const regex = /<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi;
    let m;
    while ((m = regex.exec(content)) !== null) {
        const tag = m[0];
        const src = (m[1] || '').trim();
        if (!src || /emoji|avatar|profileavatar/i.test(tag) || /emoji|profileavatar/i.test(src)) continue;
        return true;
    }
    return false;
}

function cleanExtractedUrl(rawUrl) {
    return String(rawUrl || '')
        .replace(/&amp;/gi, '&')
        .replace(/[\])>"',.;\s]+$/g, '')
        .trim();
}

function extractFirstVideo(content) {
    if (!content || typeof content !== 'string') return null;

    const candidates = [];

    // 1. Facebook embed iframe (HTML đã parse)
    const fbIframeRe = /facebook\.com\/plugins\/video\.php\?[^"'\s<>]*\bhref=([^&"'\s<>]+)/gi;
    let m;
    while ((m = fbIframeRe.exec(content)) !== null) {
        try {
            const decoded = decodeURIComponent(m[1].replace(/&amp;/gi, '&'));
            candidates.push({ index: m.index, type: 'facebook', url: cleanExtractedUrl(decoded) });
        } catch (e) {
            // ignore bad encoding
        }
    }

    // 2. YouTube embed / watch / shorts / youtu.be (cả raw markdown lẫn HTML)
    const ytRe = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:embed\/|shorts\/|v\/|watch\?(?:[^"'\s<>)\]]*&)?v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/gi;
    while ((m = ytRe.exec(content)) !== null) {
        candidates.push({ index: m.index, type: 'youtube', id: m[1] });
    }

    // 3. Facebook raw URLs (reel, real, watch, videos, share/r, share/v, fb.watch)
    const fbUrlRe = /https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com\/(?:reel|real|watch|[^"'\s<>)\]]*\/videos|share\/[vr])[^"'\s<>)\]]*|fb\.watch\/[^"'\s<>)\]]+)/gi;
    while ((m = fbUrlRe.exec(content)) !== null) {
        const u = cleanExtractedUrl(m[0]);
        if (/facebook\.com\/plugins\/video\.php/i.test(u)) continue;
        candidates.push({ index: m.index, type: 'facebook', url: u });
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => a.index - b.index);
    return candidates[0];
}

function httpGetBuffer(targetUrl, extraHeaders, timeoutMs, maxRedirects) {
    const timeout = timeoutMs || 12000;
    const redirectsLeft = maxRedirects !== undefined ? maxRedirects : 5;

    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new URL(targetUrl);
        } catch (err) {
            return reject(err);
        }
        const mod = parsed.protocol === 'http:' ? http : https;
        const req = mod.get({
            hostname: parsed.hostname,
            port: parsed.port || undefined,
            path: parsed.pathname + parsed.search,
            headers: Object.assign({
                'User-Agent': BROWSER_UA,
                'Accept': '*/*',
                'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
            }, extraHeaders || {}),
        }, (res) => {
            const status = res.statusCode || 0;
            if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
                res.resume();
                let nextUrl;
                try {
                    nextUrl = new URL(res.headers.location, targetUrl).toString();
                } catch (e) {
                    return reject(new Error('Invalid redirect URL'));
                }
                return httpGetBuffer(nextUrl, extraHeaders, timeout, redirectsLeft - 1).then(resolve, reject);
            }

            const chunks = [];
            let totalBytes = 0;
            const MAX_BYTES = 15 * 1024 * 1024;
            res.on('data', (chunk) => {
                totalBytes += chunk.length;
                if (totalBytes <= MAX_BYTES) chunks.push(chunk);
            });
            res.on('end', () => {
                resolve({
                    status,
                    headers: res.headers || {},
                    buffer: Buffer.concat(chunks),
                });
            });
        });

        req.setTimeout(timeout, () => {
            req.destroy(new Error('Request timeout'));
        });
        req.on('error', reject);
    });
}

async function fetchYoutubeThumbnailBuffer(videoId) {
    const candidates = [
        `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
        `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ];
    for (const url of candidates) {
        try {
            const res = await httpGetBuffer(url, { Accept: 'image/*' }, 10000);
            if (res.status !== 200 || !res.buffer || res.buffer.length < 2000) continue;
            if (!sharp) return res.buffer;
            const meta = await sharp(res.buffer).metadata();
            // Bỏ qua ảnh placeholder 120x90 mặc định của YouTube khi không có maxresdefault
            if (meta && meta.width >= 300 && meta.height >= 200) {
                return res.buffer;
            }
        } catch (e) {
            // try next resolution
        }
    }
    return null;
}

function scoreFacebookImageUrl(url) {
    let score = 0;
    // Ảnh bìa video của Facebook thường nằm ở t15.5256-10, t51.71878-10, t51.2885-15...
    if (/\/t(?:15\.5256|51\.71878|51\.82787|51\.2885)/i.test(url)) score += 100;
    // Tránh avatar kênh kích thước nhỏ (s160x160, s100x100, t39.30808-1...)
    if (/s(?:40|50|60|80|100|120|160|200)x(?:40|50|60|80|100|120|160|200)/i.test(url)) score -= 120;
    if (/\/t39\.30808-1\//i.test(url)) score -= 80;
    if (/p(?:50|60|80|100|160)x/i.test(url)) score -= 100;
    return score;
}

async function resolveRedirectUrl(targetUrl, timeoutMs) {
    return new Promise((resolve) => {
        let parsed;
        try {
            parsed = new URL(targetUrl);
        } catch (e) {
            return resolve(targetUrl);
        }
        const mod = parsed.protocol === 'http:' ? http : https;
        const req = mod.get({
            hostname: parsed.hostname,
            port: parsed.port || undefined,
            path: parsed.pathname + parsed.search,
            headers: { 'User-Agent': BROWSER_UA },
        }, (res) => {
            res.resume();
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                try {
                    return resolve(new URL(res.headers.location, targetUrl).toString());
                } catch (e) {
                    return resolve(targetUrl);
                }
            }
            resolve(targetUrl);
        });
        req.setTimeout(timeoutMs || 8000, () => {
            req.destroy();
            resolve(targetUrl);
        });
        req.on('error', () => resolve(targetUrl));
    });
}

async function fetchFacebookThumbnailFromPlugin(fbUrl) {
    const normalizedUrl = fbUrl.replace(/facebook\.com\/real\//i, 'facebook.com/reel/');
    const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(normalizedUrl)}&show_text=false`;

    try {
        const res = await httpGetBuffer(pluginUrl, {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        }, 12000);
        if (res.status !== 200 || !res.buffer || !res.buffer.length) return null;

        const html = res.buffer.toString('utf8');
        const matches = html.match(/https?:\\?\/\\?\/scontent[^"'\\\s<>]+\.(?:jpg|jpeg|png|webp)[^"'\\\s<>]*/gi) || [];
        const uniqueUrls = [];
        const seen = new Set();
        for (const raw of matches) {
            const clean = raw
                .replace(/\\\//g, '/')
                .replace(/\\u0025/gi, '%')
                .replace(/\\u0026/gi, '&')
                .replace(/&amp;/gi, '&');
            if (!seen.has(clean)) {
                seen.add(clean);
                uniqueUrls.push(clean);
            }
        }

        if (!uniqueUrls.length) return null;

        uniqueUrls.sort((a, b) => scoreFacebookImageUrl(b) - scoreFacebookImageUrl(a));

        let bestBuf = null;
        let bestPixels = 0;

        for (const imgUrl of uniqueUrls.slice(0, 4)) {
            if (scoreFacebookImageUrl(imgUrl) < -50 && bestBuf) break;
            try {
                const imgRes = await httpGetBuffer(imgUrl, { Accept: 'image/*' }, 10000);
                if (imgRes.status !== 200 || !imgRes.buffer || imgRes.buffer.length < 3000) continue;
                if (!sharp) return imgRes.buffer;
                const meta = await sharp(imgRes.buffer).metadata();
                if (!meta || !meta.width || !meta.height) continue;
                const pixels = meta.width * meta.height;
                if (meta.width >= 200 && meta.height >= 200 && pixels > bestPixels) {
                    bestPixels = pixels;
                    bestBuf = imgRes.buffer;
                    if (scoreFacebookImageUrl(imgUrl) >= 80 && pixels >= 150000) break;
                }
            } catch (e) {
                // try next candidate
            }
        }

        return bestBuf;
    } catch (e) {
        return null;
    }
}

async function fetchFacebookThumbnailBuffer(fbUrl) {
    let buf = await fetchFacebookThumbnailFromPlugin(fbUrl);
    if (buf) return buf;
    // Nếu là link rút gọn fb.watch hoặc facebook.com/share/r/... thì giải redirect trước rồi thử lại
    if (/fb\.watch|facebook\.com\/share\//i.test(fbUrl)) {
        const resolved = await resolveRedirectUrl(fbUrl, 8000);
        if (resolved && resolved !== fbUrl) {
            buf = await fetchFacebookThumbnailFromPlugin(resolved);
        }
    }
    return buf;
}

function buildPlayBadgeSvg(size) {
    const r = Math.floor(size / 2);
    const triX1 = Math.round(size * 0.41);
    const triX2 = Math.round(size * 0.69);
    const triY1 = Math.round(size * 0.30);
    const triY2 = Math.round(size * 0.50);
    const triY3 = Math.round(size * 0.70);
    return Buffer.from(
        `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">` +
        `<circle cx="${r}" cy="${r}" r="${r - 2}" fill="rgba(0,0,0,0.52)" stroke="rgba(255,255,255,0.88)" stroke-width="3"/>` +
        `<polygon points="${triX1},${triY1} ${triX2},${triY2} ${triX1},${triY3}" fill="#ffffff"/>` +
        `</svg>`
    );
}

async function composeOgImageBuffer(rawBuffer) {
    if (!sharp) return rawBuffer;

    const input = sharp(rawBuffer).rotate();
    const meta = await input.metadata();
    const w = meta.width || 640;
    const h = meta.height || 360;
    const ratio = w / h;
    const playSvg = buildPlayBadgeSvg(104);

    if (ratio >= 1.25) {
        // Video ngang (YouTube 16:9, Facebook Watch ngang): full-bleed 1200x630 sắc nét
        // Tự động cắt bỏ dải đen trên/dưới nếu là hqdefault 4:3
        return await sharp(rawBuffer)
            .rotate()
            .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover', position: 'centre' })
            .composite([{ input: playSvg, gravity: 'centre' }])
            .jpeg({ quality: 86, progressive: true, mozjpeg: true })
            .toBuffer();
    }

    // Video dọc (9:16 Reels/Shorts) hoặc vuông (1:1):
    // Lớp 1: nền mờ đồng màu 1200x630; Lớp 2: khung hình video nguyên vẹn nét căng ở giữa; Lớp 3: nút Play
    const bgBuf = await sharp(rawBuffer)
        .rotate()
        .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover', position: 'centre' })
        .blur(26)
        .modulate({ brightness: 0.45, saturation: 1.15 })
        .toBuffer();

    const fgTargetH = OG_HEIGHT;
    const fgTargetW = Math.min(OG_WIDTH, Math.max(240, Math.round(fgTargetH * ratio)));
    const fgBuf = await sharp(rawBuffer)
        .rotate()
        .resize(fgTargetW, fgTargetH, { fit: 'contain' })
        .toBuffer();

    // Viền mờ nhẹ hai bên khung dọc giúp tách biệt rõ khỏi nền blur
    const frameLeft = Math.round((OG_WIDTH - fgTargetW) / 2);
    const edgeSvg = Buffer.from(
        `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect x="${frameLeft}" y="0" width="${fgTargetW}" height="${OG_HEIGHT}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>` +
        `</svg>`
    );

    return await sharp(bgBuf)
        .composite([
            { input: fgBuf, gravity: 'centre' },
            { input: edgeSvg, top: 0, left: 0 },
            { input: playSvg, gravity: 'centre' },
        ])
        .jpeg({ quality: 86, progressive: true, mozjpeg: true })
        .toBuffer();
}

async function generateVideoOgThumb(tid, content, options) {
    const cleanTid = parseInt(tid, 10);
    if (!cleanTid || !content || typeof content !== 'string') return null;

    const opts = options || {};
    const siteUrl = opts.siteUrl || 'https://type.vn';
    const force = Boolean(opts.force);

    // Nếu bài đã có ảnh thật trong nội dung thì không cần dùng video thumb
    if (!opts.ignoreInlineImages && hasRealInlineImage(content)) {
        if (force) removeThumbIfExists(cleanTid);
        return null;
    }

    if (!force) {
        const existing = getExistingThumbInfo(cleanTid, siteUrl);
        if (existing) return existing;

        const failedAt = failedCache.get(cleanTid);
        if (failedAt && Date.now() - failedAt < FAILED_TTL_MS) {
            return null;
        }
    }

    const video = extractFirstVideo(content);
    if (!video) {
        if (force) removeThumbIfExists(cleanTid);
        return null;
    }

    if (inFlight.has(cleanTid)) {
        return inFlight.get(cleanTid);
    }

    const job = (async () => {
        try {
            let rawBuf = null;
            if (video.type === 'youtube') {
                rawBuf = await fetchYoutubeThumbnailBuffer(video.id);
            } else if (video.type === 'facebook') {
                rawBuf = await fetchFacebookThumbnailBuffer(video.url);
            }

            if (!rawBuf || rawBuf.length < 2000) {
                failedCache.set(cleanTid, Date.now());
                return null;
            }

            const ogBuf = await composeOgImageBuffer(rawBuf);
            ensureThumbsDir();
            const diskPath = getThumbDiskPath(cleanTid);
            const tmpPath = `${diskPath}.tmp.${process.pid}.${Date.now()}`;
            fs.writeFileSync(tmpPath, ogBuf);
            fs.renameSync(tmpPath, diskPath);

            // Tự động tạo thêm bản WebP đúng khung hiển thị trên Feed (360x640 dọc & 640x360 ngang, ~12-20KB)
            if (sharp) {
                try {
                    const feedDir = '/home/yenai/projects/type/public/uploads/feed-thumbs';
                    if (!fs.existsSync(feedDir)) fs.mkdirSync(feedDir, { recursive: true });
                    const vBuf = await sharp(ogBuf).resize(360, 640, { fit: 'cover', position: 'centre' }).webp({ quality: 78, effort: 4 }).toBuffer();
                    const hBuf = await sharp(ogBuf).resize(640, 360, { fit: 'cover', position: 'centre' }).webp({ quality: 78, effort: 4 }).toBuffer();
                    const vPath = path.join(feedDir, `topic-${cleanTid}-v.webp`);
                    const hPath = path.join(feedDir, `topic-${cleanTid}-h.webp`);
                    fs.writeFileSync(vPath + '.tmp', vBuf); fs.renameSync(vPath + '.tmp', vPath);
                    fs.writeFileSync(hPath + '.tmp', hBuf); fs.renameSync(hPath + '.tmp', hPath);
                } catch (e) {}
            }
            failedCache.delete(cleanTid);

            return getExistingThumbInfo(cleanTid, siteUrl);
        } catch (err) {
            failedCache.set(cleanTid, Date.now());
            return null;
        } finally {
            inFlight.delete(cleanTid);
        }
    })();

    inFlight.set(cleanTid, job);
    return job;
}

module.exports = {
    UPLOADS_DIR,
    OG_WIDTH,
    OG_HEIGHT,
    hasRealInlineImage,
    extractFirstVideo,
    getExistingThumbInfo,
    removeThumbIfExists,
    generateVideoOgThumb,
};
