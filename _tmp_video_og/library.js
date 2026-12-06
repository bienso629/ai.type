'use strict';

const plugin = {};
const NodeBB = require.main;
const nconf = NodeBB.require('nconf');
const posts = NodeBB.require('./src/posts');
const plugins = NodeBB.require('./src/plugins');
const harmony = require('../../node_modules/nodebb-theme-harmony/library');

const db = NodeBB.require('./src/database');
const privileges = NodeBB.require('./src/privileges');
const pagination = NodeBB.require('./src/pagination');
const meta = NodeBB.require('./src/meta');
const topics = NodeBB.require('./src/topics');
const categories = NodeBB.require('./src/categories');
const videoOg = require('./video-og');
let cheerio = null;
try {
    cheerio = NodeBB.require('cheerio');
} catch (err) {
    cheerio = null;
}

const THIN_TOPIC_MIN_WORDS = 45;
const FEED_EXCERPT_MAX_CHARS = 320;
const FEED_EXCERPT_TRIGGER_CHARS = 380;
const FEED_MAX_IMAGES = 4;

function countRealWords(input) {
    if (!input || typeof input !== 'string') return 0;
    let cleaned = input
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
    cleaned = decodeHtmlEntities(cleaned)
        .replace(/[#*_`>~|\[\](){}.,!?;:"'\\/+=–—-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return 0;
    return cleaned.split(' ').filter(Boolean).length;
}

function isThinTopic(wordCount, postCount) {
    return (parseInt(postCount, 10) || 1) <= 1 && wordCount < THIN_TOPIC_MIN_WORDS;
}

function setRobotsMeta(metaTags, content) {
    const existing = metaTags.find(t => t && String(t.name || '').toLowerCase() === 'robots');
    if (existing) {
        existing.content = content;
    } else {
        metaTags.push({ name: 'robots', content });
    }
}

function trimTextAtWordBoundary(text, maxLen) {
    const normalized = String(text || '').replace(/\s+/g, ' ').trim();
    if (normalized.length <= maxLen) return normalized;
    let cut = normalized.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > Math.floor(maxLen * 0.55)) {
        cut = cut.slice(0, lastSpace);
    }
    return cut.replace(/[,;:\-–—\s]+$/, '') + '...';
}

function isRealContentImg($el) {
    const cls = String($el.attr('class') || '');
    const src = String($el.attr('src') || '');
    return !/emoji|avatar|profileavatar/i.test(cls) && !/emoji|profileavatar/i.test(src);
}

function isMediaElement($, $el) {
    if (!$el || !$el.length) return false;
    const tag = ($el[0].tagName || '').toLowerCase();
    if (tag === 'iframe' || tag === 'video' || tag === 'audio') return true;
    if ($el.is('.weibo-fb-embed, .weibo-yt-embed, .video-container, .weibo-waveform, .ratio, .embed-wrapper, .embed-responsive')) {
        return true;
    }
    if ($el.find('.weibo-fb-embed, .weibo-yt-embed, iframe, video, .weibo-waveform').length > 0) {
        return true;
    }
    return false;
}

function truncateInlineElementText($, $el, budget) {
    let remaining = budget;
    let didCut = false;

    function walk(node) {
        const children = node.children || [];
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (didCut) {
                $(child).remove();
                continue;
            }
            if (child.type === 'text') {
                const raw = child.data || '';
                const norm = raw.replace(/\s+/g, ' ');
                if (norm.length <= remaining) {
                    remaining -= norm.length;
                } else {
                    child.data = trimTextAtWordBoundary(norm, Math.max(20, remaining));
                    remaining = 0;
                    didCut = true;
                }
            } else if (child.type === 'tag') {
                const t = (child.tagName || '').toLowerCase();
                if (t === 'img' || t === 'br') {
                    continue;
                }
                walk(child);
            }
        }
    }

    walk($el[0]);
    if (!didCut) {
        $el.append('...');
    }
}

function buildFeedExcerptHtml(rawHtml, topicSlug) {
    if (!rawHtml || typeof rawHtml !== 'string' || !cheerio) {
        return rawHtml;
    }

    const $ = cheerio.load('<div id="__wf">' + rawHtml + '</div>', { decodeEntities: false });
    const $root = $('#__wf');

    const fullText = $root.text().replace(/\s+/g, ' ').trim();
    const realImgs = $root.find('img').filter(function () {
        return isRealContentImg($(this));
    });

    if (fullText.length <= FEED_EXCERPT_TRIGGER_CHARS && realImgs.length <= FEED_MAX_IMAGES) {
        return rawHtml;
    }

    const keptParts = [];
    let keptChars = 0;
    let keptImages = 0;
    let hasKeptVideoOrAudio = false;
    let hasKeptAnyMedia = false;
    let wasTruncated = false;

    const nodes = $root.contents().toArray();

    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];

        if (node.type === 'text') {
            const txt = (node.data || '').replace(/\s+/g, ' ').trim();
            if (!txt) continue;
            if (keptChars >= FEED_EXCERPT_MAX_CHARS) {
                wasTruncated = true;
                continue;
            }
            if (keptChars + txt.length <= FEED_EXCERPT_MAX_CHARS + 60) {
                keptParts.push('<p>' + escapeAttr(txt) + '</p>');
                keptChars += txt.length;
            } else {
                const budget = Math.max(80, FEED_EXCERPT_MAX_CHARS - keptChars);
                keptParts.push('<p>' + escapeAttr(trimTextAtWordBoundary(txt, budget)) + '</p>');
                keptChars = FEED_EXCERPT_MAX_CHARS;
                wasTruncated = true;
            }
            continue;
        }

        if (node.type !== 'tag') continue;
        const $el = $(node);
        const tag = (node.tagName || '').toLowerCase();
        const blockIsMedia = isMediaElement($, $el);
        const blockImgs = $el.find('img').add($el.is('img') ? $el : $()).filter(function () {
            return isRealContentImg($(this));
        });
        const blockText = $el.text().replace(/\s+/g, ' ').trim();
        const isPureImageBlock = !blockIsMedia && blockImgs.length > 0 && blockText.length === 0;

        // Giữ nguyên video / audio embed đầu tiên (kể cả khi đã đạt ngưỡng chữ mà chưa có media)
        if (blockIsMedia) {
            if (!hasKeptVideoOrAudio) {
                keptParts.push($.html($el));
                hasKeptVideoOrAudio = true;
                hasKeptAnyMedia = true;
            } else {
                wasTruncated = true;
            }
            continue;
        }

        // Khối chỉ chứa ảnh: giữ tối đa FEED_MAX_IMAGES ảnh
        if (isPureImageBlock) {
            if (keptImages < FEED_MAX_IMAGES) {
                const $clone = $el.clone();
                const $cloneImgs = $clone.find('img').add($clone.is('img') ? $clone : $()).filter(function () {
                    return isRealContentImg($(this));
                });
                $cloneImgs.each(function () {
                    if (keptImages < FEED_MAX_IMAGES) {
                        keptImages++;
                        hasKeptAnyMedia = true;
                    } else {
                        const $pLink = $(this).parent('a');
                        if ($pLink.length && $pLink.text().trim() === '') {
                            $pLink.remove();
                        } else {
                            $(this).remove();
                        }
                        wasTruncated = true;
                    }
                });
                if ($clone.find('img').length || $clone.is('img')) {
                    keptParts.push($.html($clone));
                }
            } else {
                wasTruncated = true;
            }
            continue;
        }

        // Nếu đã đủ ngưỡng chữ: chỉ nhặt ảnh đại diện đầu tiên nếu bài chưa có media nào
        if (keptChars >= FEED_EXCERPT_MAX_CHARS) {
            wasTruncated = true;
            if (!hasKeptAnyMedia && blockImgs.length > 0 && keptImages < FEED_MAX_IMAGES) {
                const $firstImg = blockImgs.first().clone();
                keptParts.push('<p>' + $.html($firstImg) + '</p>');
                keptImages++;
                hasKeptAnyMedia = true;
            }
            continue;
        }

        // Khối chữ hoặc hỗn hợp chữ + ảnh
        const $clone = $el.clone();
        if (blockImgs.length > 0) {
            const $cloneImgs = $clone.find('img').filter(function () {
                return isRealContentImg($(this));
            });
            $cloneImgs.each(function () {
                if (keptImages < FEED_MAX_IMAGES) {
                    keptImages++;
                    hasKeptAnyMedia = true;
                } else {
                    $(this).remove();
                    wasTruncated = true;
                }
            });
        }

        if (keptChars + blockText.length <= FEED_EXCERPT_MAX_CHARS + 60) {
            keptParts.push($.html($clone));
            keptChars += blockText.length;
        } else {
            const budget = Math.max(80, FEED_EXCERPT_MAX_CHARS - keptChars);
            if (tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
                truncateInlineElementText($, $clone, budget);
                keptParts.push($.html($clone));
            } else if (keptChars < 120 && blockText.length > 0) {
                keptParts.push('<p>' + escapeAttr(trimTextAtWordBoundary(blockText, budget)) + '</p>');
            }
            keptChars = FEED_EXCERPT_MAX_CHARS;
            wasTruncated = true;
        }
    }

    if (wasTruncated && topicSlug) {
        const relPath = nconf.get('relative_path') || '';
        keptParts.push(
            '<p class="weibo-excerpt-more mt-2 mb-0"><a href="' + relPath + '/topic/' + topicSlug + '" class="text-decoration-none fw-semibold" style="color: #6ea8fe;">Đọc tiếp bài viết &rarr;</a></p>'
        );
    }

    return keptParts.length ? keptParts.join('\n') : rawHtml;
}

function getSiteUrl() {
    return String(nconf.get('url') || 'https://type.vn').replace(/\/+$/, '');
}

function decodeHtmlEntities(str) {
    if (!str || typeof str !== 'string') return '';
    return str
        .replace(/&quot;/g, '"')
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&#x3D;/g, '=')
        .trim();
}

function escapeAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function stripHtmlToText(html, maxLen) {
    if (!html || typeof html !== 'string') return '';
    let text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
    text = decodeHtmlEntities(text).replace(/\s+/g, ' ').trim();
    if (maxLen && text.length > maxLen) {
        return text.slice(0, maxLen).trim();
    }
    return text;
}

function extractPostImages(html, siteUrl) {
    if (!html || typeof html !== 'string') return [];
    const results = [];
    const seen = new Set();
    const regex = /<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi;
    let m;
    while ((m = regex.exec(html)) !== null) {
        const tag = m[0];
        let src = m[1].trim();
        if (!src || /emoji|avatar|profileavatar/i.test(tag) || /profileavatar/i.test(src)) continue;
        if (src.startsWith('/')) {
            src = siteUrl + src;
        }
        if (/^https?:\/\//i.test(src) && !seen.has(src)) {
            seen.add(src);
            results.push(src);
        }
    }
    return results;
}

function safeJsonLdScript(obj) {
    const json = JSON.stringify(obj).replace(/<\//g, '<\\/');
    return '<script type="application/ld+json">' + json + '</script>';
}

function optimizeFeedHtml(html, topicTitle, topicIndex, feedState) {
    if (!html || typeof html !== 'string') return html;

    // 1. Giảm cấp thẻ h1-h3 trong preview bài trên Feed để tránh 30+ thẻ h2 trùng lặp trên trang chủ/chuyên mục
    let out = html
        .replace(/<h[1-3]\b[^>]*>/gi, '<p class="fw-semibold fs-6 mb-2">')
        .replace(/<\/h[1-3]>/gi, '</p>');

    // 2. Tối ưu ảnh trên Feed: ảnh nội dung đầu tiên của Feed (LCP) ưu tiên cao, các ảnh sau lazy-load + alt fallback
    const safeAlt = escapeAttr(decodeHtmlEntities(topicTitle || 'Diễn Đàn CNTT AI 2026'));
    out = out.replace(/<img\b([^>]*)>/gi, function (match, attrs) {
        if (/emoji|avatar/i.test(attrs)) return match;
        let updated = attrs;

        // Bổ sung alt nếu thiếu hoặc rỗng
        if (!/\balt\s*=/i.test(updated)) {
            updated += ' alt="' + safeAlt + '"';
        } else {
            updated = updated.replace(/\balt\s*=\s*""/i, 'alt="' + safeAlt + '"');
        }

        if (!/\bdecoding\s*=/i.test(updated)) {
            updated += ' decoding="async"';
        }

        if (feedState && !feedState.lcpImgMarked) {
            // Ảnh LCP đầu tiên trên trang chủ/chuyên mục: không lazy-load, ưu tiên tải sớm
            updated = updated.replace(/\s*\bloading\s*=\s*"lazy"/gi, '');
            if (!/\bfetchpriority\s*=/i.test(updated)) {
                updated += ' fetchpriority="high"';
            }
            feedState.lcpImgMarked = true;
        } else {
            if (!/\bloading\s*=/i.test(updated)) {
                updated += ' loading="lazy"';
            }
        }
        return '<img' + updated + '>';
    });

    // 3. Lazy-load iframe video trên các bài phía dưới trang chủ
    if (topicIndex >= 1) {
        out = out.replace(/<iframe\b([^>]*)>/gi, function (match, attrs) {
            if (/\bloading\s*=/i.test(attrs)) return match;
            return '<iframe loading="lazy"' + attrs + '>';
        });
    }

    return out;
}

plugin.init = async function (params) {
    await harmony.init(params);

    const { router, middleware } = params;

    // Chuyển hướng 301 vĩnh viễn www.type.vn -> https://type.vn
    // và gắn X-Robots-Tag: noindex, nofollow cho các endpoint API / hệ thống tránh đốt Crawl Budget
    router.use((req, res, next) => {
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
        if (host === 'www.type.vn') {
            return res.redirect(301, getSiteUrl() + (req.originalUrl || '/'));
        }
        const pathOnly = String(req.path || '').toLowerCase();
        if (
            pathOnly === '/api' ||
            pathOnly.startsWith('/api/') ||
            pathOnly === '/login' ||
            pathOnly === '/register' ||
            pathOnly.startsWith('/reset') ||
            pathOnly === '/search' ||
            pathOnly.startsWith('/compose') ||
            pathOnly === '/unread' ||
            pathOnly === '/flags' ||
            pathOnly === '/notifications'
        ) {
            res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        next();
    });

    const renderFriendsFeed = async (req, res, next) => {
        if (!req.uid) return res.redirect('/login');

        const page = parseInt(req.query.page, 10) || 1;
        const itemsPerPage = meta.config.topicsPerPage || 20;
        const start = Math.max(0, (page - 1) * itemsPerPage);
        const stop = start + itemsPerPage - 1;

        // Lấy danh sách UID bạn bè (following)
        const followingUids = await db.getSortedSetRevRange('following:' + req.uid, 0, -1);

        let tids = [];

        if (followingUids && followingUids.length) {
            const sets = followingUids.map(u => 'uid:' + u + ':topics');

            tids = await db.getSortedSetRevUnion({
                sets: sets,
                start: start,
                stop: stop,
                aggregate: 'MAX'
            });
        }

        const allowedTids = await privileges.topics.filterTids('topics:read', tids, req.uid);
        let topicData = await topics.getTopicsByTids(allowedTids, req.uid);

        // Tạo biến phân trang
        const pageCount = tids.length === itemsPerPage ? page + 1 : page;
        const paginationData = pagination.create(page, pageCount, req.query);

        const data = {
            title: 'Những người bạn',
            isFriendsFeed: true,
            template: { name: 'friends' },
            breadcrumbs: [{ text: 'Những người bạn' }],
            topics: topicData,
            nextStart: tids.length === itemsPerPage ? stop + 1 : 0,
            pagination: paginationData
        };

        res.render('recent', data);
    };

    // Route /llms.txt chuẩn AI Search / GEO 2026
    const renderLlmsTxt = async (req, res) => {
        try {
            const siteUrl = getSiteUrl();
            const siteTitle = meta.config.title || 'Diễn Đàn CNTT AI 2026';
            const siteDesc = meta.config.description || 'Cộng đồng chia sẻ kiến thức về Trí tuệ nhân tạo, Công nghệ thông tin và Lập trình.';

            const allCids = await categories.getAllCidsFromSet('categories:cid');
            const allowedCids = await privileges.categories.filterCids('find', allCids, 0);
            const catData = await categories.getCategoriesFields(allowedCids, ['cid', 'name', 'slug', 'description', 'disabled']);
            const activeCats = (catData || []).filter(c => c && c.cid && !c.disabled);

            const recentTids = await db.getSortedSetRevRange('topics:recent', 0, 39);
            const allowedTids = await privileges.topics.filterTids('topics:read', recentTids, 0);
            const topicList = await topics.getTopicsFields(allowedTids.slice(0, 30), ['tid', 'title', 'slug', 'deleted']);
            const activeTopics = (topicList || []).filter(t => t && t.tid && !t.deleted);

            const lines = [
                '# ' + siteTitle,
                '',
                '> ' + siteDesc,
                '',
                '- Website: ' + siteUrl + '/',
                '- Sitemap: ' + siteUrl + '/sitemap.xml',
                '- Language: vi-VN',
                '',
                '## Chuyên mục chính',
                '',
            ];

            activeCats.forEach((c) => {
                const desc = c.description ? ': ' + stripHtmlToText(c.description, 160) : '';
                lines.push('- [' + c.name + '](' + siteUrl + '/category/' + c.slug + ')' + desc);
            });

            lines.push('', '## Bài viết mới nhất', '');
            activeTopics.forEach((t) => {
                lines.push('- [' + decodeHtmlEntities(t.title) + '](' + siteUrl + '/topic/' + t.slug + ')');
            });
            lines.push('');

            res.set('Content-Type', 'text/plain; charset=utf-8');
            res.set('Cache-Control', 'public, max-age=3600');
            res.send(lines.join('\n'));
        } catch (err) {
            res.status(500).type('text/plain').send('# Diễn Đàn CNTT AI 2026\n');
        }
    };

    router.get('/friends', middleware.buildHeader, renderFriendsFeed);
    router.get('/api/friends', renderFriendsFeed);
    router.get('/llms.txt', renderLlmsTxt);
};

plugin.addAdminNavigation = harmony.addAdminNavigation;
plugin.defineWidgetAreas = harmony.defineWidgetAreas;
plugin.getThemeConfig = harmony.getThemeConfig;
plugin.getAdminSettings = harmony.getAdminSettings;
plugin.saveUserSettings = harmony.saveUserSettings;
plugin.addProfileItem = harmony.addProfileItem;

// Bổ sung dữ liệu tuyệt đối và plain text cho Microdata DiscussionForumPosting trên topic.tpl
plugin.filterTopicBuild = async function (hookData) {
    if (hookData && hookData.templateData) {
        const td = hookData.templateData;
        const siteUrl = getSiteUrl();
        const rawUrl = td.url || (td.slug ? '/topic/' + td.slug : '');
        td.seoSiteUrl = siteUrl;
        td.seoAbsUrl = rawUrl.startsWith('http') ? rawUrl : (siteUrl + rawUrl);
        const mainPost = Array.isArray(td.posts)
            ? (td.posts.find(p => parseInt(p.index, 10) === 0) || td.posts[0])
            : null;
        td.seoMainText = (mainPost && mainPost.content)
            ? stripHtmlToText(mainPost.content, 500)
            : decodeHtmlEntities(td.title || '');
    }
    return hookData;
};

// Tối ưu toàn diện Canonical, Meta Description, OG Image, Twitter Cards và JSON-LD 2026
plugin.filterMiddlewareRenderHeader = async function (hookData) {
    hookData = await harmony.filterMiddlewareRenderHeader(hookData);
    if (!hookData || !hookData.templateData) return hookData;

    const req = hookData.req || {};
    const td = hookData.templateData;
    const pageData = hookData.data || {};
    const siteUrl = getSiteUrl();
    const siteTitle = meta.config.title || 'Diễn Đàn CNTT AI 2026';
    const siteDesc = meta.config.description || 'Diễn Đàn CNTT AI 2026 là nơi chia sẻ những thông tin, bài viết hướng dẫn mới nhất về AI';

    td.metaTags = Array.isArray(td.metaTags) ? td.metaTags : [];
    td.linkTags = Array.isArray(td.linkTags) ? td.linkTags : [];

    // Gỡ bỏ thẻ <link rel="author" href=".../user/..."> trỏ tới trang profile trả 403 với Googlebot
    td.linkTags = td.linkTags.filter(tag => !(tag && tag.rel === 'author' && /\/user\//i.test(String(tag.href || ''))));

    const reqPath = (req.path || '/').split('?')[0];
    const pageNum = parseInt((req.query && req.query.page) || '1', 10) || 1;
    const isHomePage = reqPath === '/' || (reqPath === '/recent' && pageNum === 1 && meta.config.homePageRoute === 'recent');

    // 1. Sửa lỗi Canonical trang chủ (tránh trỏ sang /recent gây loãng trang chủ gốc)
    if (isHomePage) {
        let canonicalFound = false;
        td.linkTags.forEach((tag) => {
            if (tag && tag.rel === 'canonical') {
                tag.href = siteUrl + '/';
                canonicalFound = true;
            }
        });
        if (!canonicalFound) {
            td.linkTags.push({ rel: 'canonical', href: siteUrl + '/' });
        }
        td.metaTags.forEach((tag) => {
            if (tag && tag.property === 'og:url') {
                tag.content = siteUrl + '/';
            }
        });
    }

    // 1b. Kiểm soát lập chỉ mục (meta robots) cho trang hệ thống, phân trang sâu và bài viết quá mỏng
    const lowerPath = reqPath.toLowerCase();
    if (
        (td.template && (td.template.login || td.template.register || td.template.registerComplete || td.template.reset || td.template.reset_code || td.template.search)) ||
        lowerPath === '/login' ||
        lowerPath === '/register' ||
        lowerPath.startsWith('/reset') ||
        lowerPath === '/search'
    ) {
        setRobotsMeta(td.metaTags, 'noindex, nofollow');
    } else if (
        lowerPath === '/popular' ||
        lowerPath === '/top' ||
        lowerPath === '/unread' ||
        (pageNum > 1 && (lowerPath === '/recent' || lowerPath.startsWith('/category/')))
    ) {
        setRobotsMeta(td.metaTags, 'noindex, follow');
    } else if (td.template && td.template.topic && pageData && pageData.tid) {
        const postList = Array.isArray(pageData.posts) ? pageData.posts : [];
        const mainPostForThin = postList.find(p => parseInt(p.index, 10) === 0) || postList[0];
        const mainWordCount = mainPostForThin && mainPostForThin.content
            ? countRealWords(mainPostForThin.content)
            : countRealWords(pageData.title || '');
        if (isThinTopic(mainWordCount, pageData.postcount)) {
            setRobotsMeta(td.metaTags, 'noindex, follow');
        }
    }

    // 2. Đảm bảo trang chuyên mục luôn có meta description không rỗng
    if (td.template && td.template.category) {
        const descTag = td.metaTags.find(t => t && t.name === 'description');
        const fallbackCatDesc = (pageData.description && stripHtmlToText(pageData.description, 160))
            || ('Chuyên mục ' + (pageData.name || '') + ' tại ' + siteTitle + ' - Chia sẻ kiến thức, hướng dẫn và thảo luận cộng đồng.');
        if (!descTag) {
            td.metaTags.push({ name: 'description', content: fallbackCatDesc });
        } else if (!descTag.content || !String(descTag.content).trim()) {
            descTag.content = fallbackCatDesc;
        }
        const ogDescTag = td.metaTags.find(t => t && t.property === 'og:description');
        if (ogDescTag && (!ogDescTag.content || ogDescTag.content === siteDesc)) {
            ogDescTag.content = fallbackCatDesc;
        }
    }

    // 3. Ưu tiên ảnh đại diện OG chuẩn cho bài viết:
    //    (1) Ảnh thật trong bài viết -> (2) Ảnh thumb bài viết -> (3) Ảnh thumbnail video 1200x630 tự động -> (4) og-image.png toàn site
    //    Tuyệt đối loại bỏ avatar tác giả (profileavatar) khỏi og:image để share Facebook không bị hiện mặt admin
    let topicImages = [];
    if (td.template && td.template.topic && pageData && Array.isArray(pageData.posts) && pageData.posts.length) {
        const mainPost = pageData.posts.find(p => parseInt(p.index, 10) === 0) || pageData.posts[0];
        if (mainPost && mainPost.content) {
            topicImages = extractPostImages(mainPost.content, siteUrl);
        }

        if (!topicImages.length && pageData.thumb && !/profileavatar/i.test(String(pageData.thumb))) {
            const thumbUrl = String(pageData.thumb).startsWith('http')
                ? String(pageData.thumb)
                : (siteUrl + (String(pageData.thumb).startsWith('/') ? '' : '/') + String(pageData.thumb));
            topicImages.push(thumbUrl);
        }

        // Gỡ bỏ mọi thẻ og:image trỏ tới avatar tác giả (profileavatar)
        let hadAvatarOg = false;
        td.metaTags = td.metaTags.filter((t) => {
            if (!t) return false;
            const prop = String(t.property || '').toLowerCase();
            if ((prop === 'og:image' || prop === 'og:image:url') && /profileavatar/i.test(String(t.content || ''))) {
                hadAvatarOg = true;
                return false;
            }
            return true;
        });

        let videoOgInfo = null;
        if (!topicImages.length && pageData.tid && mainPost && mainPost.content) {
            videoOgInfo = videoOg.getExistingThumbInfo(pageData.tid, siteUrl);
            if (!videoOgInfo && videoOg.extractFirstVideo(mainPost.content)) {
                // Nếu bài video chưa kịp có file thumb trên đĩa: thử tạo nhanh (tối đa 3.5s) để kịp ngay lần share đầu
                const genPromise = videoOg.generateVideoOgThumb(pageData.tid, mainPost.content, { siteUrl });
                videoOgInfo = await Promise.race([
                    genPromise,
                    new Promise(resolve => setTimeout(() => resolve(null), 3500)),
                ]);
            }
            if (videoOgInfo && videoOgInfo.url) {
                topicImages.push(videoOgInfo.url);
            }
        }

        if (topicImages.length) {
            const winningUrl = topicImages[0];
            // Xóa sạch thẻ og:image cũ (tránh đụng độ hoặc lệch width/height của avatar/og-image cũ)
            td.metaTags = td.metaTags.filter((t) => {
                if (!t) return false;
                const prop = String(t.property || '').toLowerCase();
                return !['og:image', 'og:image:url', 'og:image:secure_url', 'og:image:width', 'og:image:height', 'og:image:type'].includes(prop);
            });
            const newOgTags = [
                { property: 'og:image', content: winningUrl },
                { property: 'og:image:url', content: winningUrl },
                { property: 'og:image:secure_url', content: winningUrl },
            ];
            if (videoOgInfo && winningUrl === videoOgInfo.url) {
                newOgTags.push(
                    { property: 'og:image:type', content: videoOgInfo.type },
                    { property: 'og:image:width', content: String(videoOgInfo.width) },
                    { property: 'og:image:height', content: String(videoOgInfo.height) }
                );
            }
            td.metaTags.unshift(...newOgTags);
        } else if (hadAvatarOg) {
            // Gỡ kích thước cũ của avatar và giữ fallback og-image.png sạch
            td.metaTags = td.metaTags.filter((t) => {
                if (!t) return false;
                const prop = String(t.property || '').toLowerCase();
                return !['og:image:width', 'og:image:height', 'og:image:type'].includes(prop);
            });
            const hasRemainingOg = td.metaTags.some(t => t && String(t.property || '').toLowerCase() === 'og:image');
            if (!hasRemainingOg) {
                const fallbackOg = siteUrl + '/assets/uploads/system/og-image.png';
                td.metaTags.unshift(
                    { property: 'og:image', content: fallbackOg },
                    { property: 'og:image:url', content: fallbackOg }
                );
            }
        }
    }

    // 4. Bổ sung bộ thẻ Twitter Card đồng bộ với Open Graph
    const hasTwitterCard = td.metaTags.some(t => t && t.name === 'twitter:card');
    if (!hasTwitterCard) {
        const ogTitle = (td.metaTags.find(t => t && t.property === 'og:title') || {}).content
            || td.browserTitle || siteTitle;
        const ogDesc = (td.metaTags.find(t => t && t.property === 'og:description') || {}).content
            || (td.metaTags.find(t => t && t.name === 'description') || {}).content
            || siteDesc;
        const ogImg = (td.metaTags.find(t => t && t.property === 'og:image') || {}).content
            || (siteUrl + '/assets/uploads/system/og-image.png');

        td.metaTags.push(
            { name: 'twitter:card', content: 'summary_large_image' },
            { name: 'twitter:title', content: ogTitle },
            { name: 'twitter:description', content: ogDesc },
            { name: 'twitter:image', content: ogImg }
        );
    }

    // 5. Sinh JSON-LD chuẩn Google 2026
    if (isHomePage) {
        td.seoJsonLd = safeJsonLdScript({
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'WebSite',
                    '@id': siteUrl + '/#website',
                    url: siteUrl + '/',
                    name: siteTitle,
                    description: siteDesc,
                    inLanguage: 'vi-VN',
                    potentialAction: {
                        '@type': 'SearchAction',
                        target: {
                            '@type': 'EntryPoint',
                            urlTemplate: siteUrl + '/search?term={search_term_string}',
                        },
                        'query-input': 'required name=search_term_string',
                    },
                },
                {
                    '@type': 'Organization',
                    '@id': siteUrl + '/#organization',
                    name: siteTitle,
                    url: siteUrl + '/',
                    logo: {
                        '@type': 'ImageObject',
                        url: siteUrl + '/assets/uploads/system/site-logo.png',
                    },
                },
            ],
        });
    } else if (td.template && td.template.topic && pageData && pageData.tid) {
        const mainPost = Array.isArray(pageData.posts)
            ? (pageData.posts.find(p => parseInt(p.index, 10) === 0) || pageData.posts[0])
            : null;
        const topicUrl = siteUrl + '/topic/' + pageData.slug;
        const cleanHeadline = decodeHtmlEntities(pageData.title || '');
        const cleanBody = mainPost && mainPost.content
            ? stripHtmlToText(mainPost.content, 5000)
            : cleanHeadline;
        const authorObj = (pageData.author && pageData.author.username)
            ? {
                '@type': 'Person',
                name: pageData.author.username,
            }
            : { '@type': 'Organization', name: siteTitle };

        const forumSchema = {
            '@context': 'https://schema.org',
            '@type': 'DiscussionForumPosting',
            '@id': topicUrl,
            url: topicUrl,
            headline: cleanHeadline,
            text: cleanBody || cleanHeadline,
            datePublished: pageData.timestampISO || (mainPost && mainPost.timestampISO) || new Date().toISOString(),
            dateModified: pageData.lastposttimeISO || (mainPost && mainPost.editedISO) || pageData.timestampISO,
            inLanguage: 'vi-VN',
            author: authorObj,
            interactionStatistic: [
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/CommentAction',
                    userInteractionCount: Math.max(0, (parseInt(pageData.postcount, 10) || 1) - 1),
                },
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/LikeAction',
                    userInteractionCount: Math.max(0, parseInt(pageData.upvotes, 10) || 0),
                },
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/ViewAction',
                    userInteractionCount: Math.max(0, parseInt(pageData.viewcount, 10) || 0),
                },
            ],
        };

        if (topicImages.length) {
            forumSchema.image = topicImages.slice(0, 5);
        }

        if (Array.isArray(pageData.posts) && pageData.posts.length > 1) {
            const comments = pageData.posts
                .filter(p => p && parseInt(p.index, 10) > 0 && !p.deleted && p.content)
                .slice(0, 10)
                .map(p => ({
                    '@type': 'Comment',
                    text: stripHtmlToText(p.content, 1000),
                    datePublished: p.timestampISO,
                    author: {
                        '@type': 'Person',
                        name: (p.user && p.user.username) || 'Thành viên',
                    },
                }))
                .filter(c => c.text);
            if (comments.length) {
                forumSchema.comment = comments;
            }
        }

        td.seoJsonLd = safeJsonLdScript(forumSchema);
    }

    return hookData;
};

// Pre-process: chuyển <audio> HTML tags thành markdown links TRƯỚC khi
// markdown-it parse (vì markdown-it html:false sẽ escape <audio> thành
// &lt;audio&gt; và linkify URL bên trong, phá hủy format hoàn toàn).
function normalizeAudioTags(content) {
    if (!content || typeof content !== 'string') return content;
    // Match <audio> tags with src attribute (any attribute order)
    return content.replace(/<audio[^>]*\bsrc="([^"]+)"[^>]*>.*?<\/audio>/ig, function (match, url) {
        // Use angle bracket syntax <url> so markdown-it handles spaces/special chars
        return '[🎵 Audio](<' + url + '>)';
    });
}

// Pre-process: encode các khoảng trắng trong link audio thô (chưa nằm trong tag) thành %20
// để markdown-it nhận dạng đúng URL có dấu cách (ví dụ thư viện Archive.org)
function encodeSpacedAudioUrls(content) {
    if (!content || typeof content !== 'string') return content;
    // Tìm các cụm URL kết thúc bằng .mp3/.wav... có thể chứa khoảng trắng
    // Regex lấy từ http(s) tới đuôi audio đầu tiên, bỏ qua dấu ngoặc vuông / kép
    return content.replace(/(https?:\/\/[^\n\]>"']*?\.(?:mp3|wav|m4a|ogg)(?:\?[^\s\]>"']*)?)/gi, function (match) {
        return match.replace(/ /g, '%20');
    });
}

// Post-process: chuyển <a> links audio/video thành embedded players
// (chạy SAU markdown-it đã parse markdown → HTML)
function embedVideos(content) {
    if (!content || typeof content !== 'string') return content;

    let youtubeCount = 0;

    // Đổi .*? thành [\s\S]*? để bắt được cả trường hợp thẻ <a> bị rớt dòng
    content = content.replace(/<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/ig, function (match, url) {
        let ytMatch = url.match(/(?:youtube\.com\/(?:[^\/\n\s]+\/\S+\/|(?:v|e(?:mbed)?|shorts)\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (ytMatch && ytMatch[1]) {
            if (youtubeCount === 0) {
                youtubeCount++;
                return '<div class="ratio ratio-16x9 my-2 weibo-yt-embed"><iframe loading="lazy" src="https://www.youtube.com/embed/' + ytMatch[1] + '?enablejsapi=1" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen style="width: 100%; aspect-ratio: 16/9; border-radius: 8px;"></iframe></div>';
            }
            return match;
        }

        // Facebook Video / Reel
        let fbMatch = url.match(/facebook\.com\/(?:reel|real|watch|.*\/videos|share\/[vr])\/?[\w-]*|fb\.watch\/[\w-]*/i);
        if (fbMatch) {
            if (youtubeCount === 0) {
                youtubeCount++;
                let encodedUrl = encodeURIComponent(url);
                let lowerUrl = url.toLowerCase();
                // Phân biệt chế độ hiển thị: Có từ "reel" hoặc "real" -> dọc 9:16 kèm class float 1/2, còn lại / watch -> ngang
                let isReel = lowerUrl.includes('reel') || lowerUrl.includes('real') || lowerUrl.includes('/share/r/');
                let embedClass = isReel ? 'weibo-fb-embed fb-vertical weibo-media-float' : 'weibo-fb-embed fb-horizontal';
                return '<div class="my-2 ' + embedClass + '"><iframe loading="lazy" src="https://www.facebook.com/plugins/video.php?href=' + encodedUrl + '&show_text=false" style="border:none;overflow:hidden;width:100%;border-radius:8px;" scrolling="no" frameborder="0" allowfullscreen="true" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"></iframe></div>';
            }
            return match;
        }

        // Audio Wavesurfer (.mp3, .wav, .m4a, .ogg)
        let audioMatch = url.match(/\.(mp3|wav|m4a|ogg)(?:\?.*)?$/i);
        if (audioMatch) {
            let safeUrl = url.replace(/"/g, '&quot;');
            // Thêm một thẻ a ẩn (d-none) bên trong div để lưu link an toàn, đề phòng NodeBB Sanitizer xóa mất data-audio
            return '<div class="weibo-waveform my-3" data-audio="' + safeUrl + '"><a href="' + safeUrl + '" class="d-none weibo-audio-url"></a></div>';
        }

        return match;
    });

    // Gỡ bỏ thẻ <p> bọc thừa quanh khối nhúng video để tránh trình duyệt tạo <p></p> rỗng đẩy chữ lệch khỏi float
    content = content.replace(/<p[^>]*>\s*(<div class="(?:my-2 weibo-fb-embed|ratio ratio-16x9 my-2 weibo-yt-embed)[^"]*">[\s\S]*?<\/div>)\s*<\/p>/gi, '$1');

    return content;
}

// Priority 1: Chạy TRƯỚC markdown-it (priority 5)
// Chuyển <audio> HTML → markdown links để markdown-it xử lý đúng
plugin.preParsePost = async function (hookData) {
    if (hookData && hookData.postData && hookData.postData.content) {
        hookData.postData.content = encodeSpacedAudioUrls(hookData.postData.content);
        hookData.postData.content = normalizeAudioTags(hookData.postData.content);
    }
    return hookData;
};

plugin.preParseRaw = async function (hookData) {
    if (typeof hookData === 'string') {
        hookData = encodeSpacedAudioUrls(hookData);
        return normalizeAudioTags(hookData);
    } else if (hookData && hookData.hasOwnProperty('input')) {
        hookData.input = encodeSpacedAudioUrls(hookData.input);
        hookData.input = normalizeAudioTags(hookData.input);
    }
    return hookData;
};

// Priority 100: Chạy SAU markdown-it (priority 5)
// Chuyển <a> links audio/video → embedded waveform/iframe
plugin.parsePost = async function (hookData) {
    if (hookData && hookData.postData && hookData.postData.content) {
        hookData.postData.content = embedVideos(hookData.postData.content);
    }
    return hookData;
};

plugin.parseRaw = async function (hookData) {
    if (typeof hookData === 'string') {
        return embedVideos(hookData);
    } else if (hookData && hookData.hasOwnProperty('input')) {
        hookData.input = embedVideos(hookData.input);
    }
    return hookData;
};

plugin.filterTopicsGet = async function (hookData) {
    if (!hookData || !hookData.topics || !hookData.topics.length) {
        return hookData;
    }

    const mainPids = hookData.topics.map(t => t.mainPid);
    const postData = await posts.getPostsFields(mainPids, ['content', 'uid', 'timestamp', 'deleted']);

    const feedState = { lcpImgMarked: false };
    for (let i = 0; i < hookData.topics.length; i++) {
        if (postData[i] && postData[i].content) {
            const parsed = await plugins.hooks.fire('filter:parse.raw', postData[i].content);
            const rawHtml = typeof parsed === 'string' ? parsed : (parsed.html || parsed);
            const excerptHtml = buildFeedExcerptHtml(rawHtml, hookData.topics[i].slug);
            const htmlContent = optimizeFeedHtml(excerptHtml, hookData.topics[i].title, i, feedState);
            hookData.topics[i].weiboContent = htmlContent;

            // Kiểm tra xem trong nội dung bài viết đã có hình ảnh hay chưa (tránh hiển thị trùng lặp với thumbnail)
            const imgMatches = htmlContent.match(/<img[^>]+src="([^">]+)"[^>]*>/gi);
            hookData.topics[i].hasInlineImage = !!(imgMatches && imgMatches.some(m => !m.includes('emoji') && !m.includes('avatar')));
        }
    }

    return hookData;
};

// Sitemap #1: Chỉ giữ trang chủ gốc trong sitemap/pages.xml (loại /recent trùng canonical, /users & /groups trả 403)
plugin.filterSitemapPages = async function (hookData) {
    if (!hookData || !Array.isArray(hookData.urls)) return hookData;
    const relPath = nconf.get('relative_path') || '';
    hookData.urls = hookData.urls.filter((item) => {
        if (!item) return false;
        const u = String(item.url || '').trim();
        return u === '' || u === '/' || u === relPath || u === relPath + '/';
    });
    return hookData;
};

// Sitemap #2: Loại bỏ danh mục ảo /world (cid=-1, trả 404) khỏi sitemap/categories.xml
plugin.filterSitemapCategories = async function (hookData) {
    if (!hookData || !Array.isArray(hookData.categories)) return hookData;
    hookData.categories = hookData.categories.filter((cat) => {
        if (!cat || !cat.slug) return false;
        const slug = String(cat.slug).trim();
        if (slug.startsWith('..') || /(^|\/)world$/i.test(slug)) return false;
        if (cat.cid !== undefined && parseInt(cat.cid, 10) < 0) return false;
        return true;
    });
    return hookData;
};

// Sitemap #3: Đồng bộ loại bỏ bài viết quá mỏng (<45 từ, 0 bình luận - đã gắn noindex) khỏi sitemap/topics.*.xml
plugin.filterSitemapTopics = async function (hookData) {
    if (!hookData || !Array.isArray(hookData.topics) || !hookData.topics.length) return hookData;
    try {
        const tids = hookData.topics.map(t => t && t.tid).filter(Boolean);
        if (!tids.length) return hookData;

        const metaList = await topics.getTopicsFields(tids, ['tid', 'mainPid', 'postcount', 'deleted']);
        const metaByTid = {};
        const singlePostMainPids = [];

        metaList.forEach((m) => {
            if (!m || !m.tid) return;
            metaByTid[String(m.tid)] = m;
            if (Number(m.deleted) !== 1 && (parseInt(m.postcount, 10) || 1) <= 1 && m.mainPid) {
                singlePostMainPids.push(m.mainPid);
            }
        });

        const contentByPid = {};
        if (singlePostMainPids.length) {
            const postDocs = await posts.getPostsFields(singlePostMainPids, ['pid', 'content']);
            postDocs.forEach((p, idx) => {
                const pid = (p && p.pid) || singlePostMainPids[idx];
                if (pid) contentByPid[String(pid)] = (p && p.content) || '';
            });
        }

        hookData.topics = hookData.topics.filter((t) => {
            if (!t || !t.tid) return false;
            const m = metaByTid[String(t.tid)];
            if (!m || Number(m.deleted) === 1) return false;
            const postCount = parseInt(m.postcount, 10) || 1;
            if (postCount > 1) return true;
            const raw = contentByPid[String(m.mainPid)] || '';
            const wc = countRealWords(raw);
            return !isThinTopic(wc, postCount);
        });
    } catch (err) {
        // Nếu có lỗi bất ngờ, giữ nguyên danh sách để không làm hỏng sitemap
    }
    return hookData;
};

// Tự động trích xuất và tạo ảnh OG 1200x630 ở nền khi đăng bài video mới
plugin.onTopicPost = function (hookData) {
    try {
        const tid = hookData && ((hookData.topic && hookData.topic.tid) || (hookData.post && hookData.post.tid));
        const content = hookData && ((hookData.post && hookData.post.content) || (hookData.data && hookData.data.content));
        if (tid && content && videoOg.extractFirstVideo(content)) {
            videoOg.generateVideoOgThumb(tid, content, { siteUrl: getSiteUrl(), force: true }).catch(() => {});
        }
    } catch (err) {
        // non-blocking
    }
};

// Tự động cập nhật lại ảnh OG 1200x630 nếu bài chính (mainPid) của topic được chỉnh sửa
plugin.onPostEdit = async function (hookData) {
    try {
        const post = hookData && hookData.post;
        if (!post || !post.tid || !post.pid) return;
        const mainPid = await topics.getTopicField(post.tid, 'mainPid');
        if (parseInt(mainPid, 10) !== parseInt(post.pid, 10)) return;
        const content = post.content || (hookData.data && hookData.data.content) || '';
        videoOg.generateVideoOgThumb(post.tid, content, { siteUrl: getSiteUrl(), force: true }).catch(() => {});
    } catch (err) {
        // non-blocking
    }
};

// Xử lý và kiểm tra khi đăng ký: Hỗ trợ đăng ký bằng Username, Email & Mật khẩu
plugin.checkRegistration = async function (hookData) {
    if (hookData && hookData.userData) {
        if (!hookData.userData.email && hookData.req?.body?.email) {
            hookData.userData.email = String(hookData.req.body.email).trim();
        }
        if (!hookData.userData.email) {
            throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
        }

        if (hookData.userData.username) {
            hookData.userData.username = String(hookData.userData.username).trim();
        }
    }
    return hookData;
};

// Kiểm tra username khi cập nhật hồ sơ người dùng
plugin.checkUsername = async function (hookData) {
    if (hookData && hookData.username) {
        const alphanumericRegex = /^[a-zA-Z0-9_\-]+$/;
        if (!alphanumericRegex.test(hookData.username)) {
            hookData.error = new Error('Tên đăng nhập chỉ được chứa chữ cái tiếng Anh không dấu (a-z), chữ số (0-9), dấu gạch dưới (_) hoặc gạch ngang (-), không được chứa dấu tiếng Việt hoặc khoảng trắng.');
        }
    }
    return hookData;
};

module.exports = plugin;
