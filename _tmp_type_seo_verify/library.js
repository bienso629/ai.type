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

function optimizeFeedHtml(html, topicTitle, topicIndex) {
    if (!html || typeof html !== 'string') return html;

    // 1. Giảm cấp thẻ h1-h3 trong preview bài trên Feed để tránh 30+ thẻ h2 trùng lặp trên trang chủ/chuyên mục
    let out = html
        .replace(/<h[1-3]\b[^>]*>/gi, '<p class="fw-semibold fs-6 mb-2">')
        .replace(/<\/h[1-3]>/gi, '</p>');

    // 2. Tối ưu ảnh trên Feed: ảnh đầu tiên của bài đầu tiên (LCP) ưu tiên cao, các ảnh sau lazy-load + alt fallback
    const safeAlt = escapeAttr(decodeHtmlEntities(topicTitle || 'Diễn Đàn CNTT AI 2026'));
    let imgIdx = 0;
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

        if (topicIndex === 0 && imgIdx === 0) {
            // Ảnh LCP đầu tiên trên trang chủ: không lazy-load, ưu tiên tải sớm
            updated = updated.replace(/\s*\bloading\s*=\s*"lazy"/gi, '');
            if (!/\bfetchpriority\s*=/i.test(updated)) {
                updated += ' fetchpriority="high"';
            }
        } else {
            if (!/\bloading\s*=/i.test(updated)) {
                updated += ' loading="lazy"';
            }
        }
        imgIdx++;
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
    router.use((req, res, next) => {
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
        if (host === 'www.type.vn') {
            return res.redirect(301, getSiteUrl() + (req.originalUrl || '/'));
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

    // 3. Ưu tiên ảnh thật trong bài viết (kể cả cdn1.type.vn) làm og:image thay vì avatar tác giả
    let topicImages = [];
    if (td.template && td.template.topic && pageData && Array.isArray(pageData.posts) && pageData.posts.length) {
        const mainPost = pageData.posts.find(p => parseInt(p.index, 10) === 0) || pageData.posts[0];
        if (mainPost && mainPost.content) {
            topicImages = extractPostImages(mainPost.content, siteUrl);
        }
        if (topicImages.length) {
            const firstOgImg = td.metaTags.find(t => t && t.property === 'og:image');
            const currentIsWeak = !firstOgImg || /profileavatar|og-image\.png/i.test(firstOgImg.content || '');
            if (currentIsWeak) {
                td.metaTags.unshift(
                    { property: 'og:image', content: topicImages[0] },
                    { property: 'og:image:url', content: topicImages[0] }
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
                ...(pageData.author.userslug ? { url: siteUrl + '/user/' + pageData.author.userslug } : {}),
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
                        ...(p.user && p.user.userslug ? { url: siteUrl + '/user/' + p.user.userslug } : {}),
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

    for (let i = 0; i < hookData.topics.length; i++) {
        if (postData[i] && postData[i].content) {
            const parsed = await plugins.hooks.fire('filter:parse.raw', postData[i].content);
            const rawHtml = typeof parsed === 'string' ? parsed : (parsed.html || parsed);
            const htmlContent = optimizeFeedHtml(rawHtml, hookData.topics[i].title, i);
            hookData.topics[i].weiboContent = htmlContent;

            // Kiểm tra xem trong nội dung bài viết đã có hình ảnh hay chưa (tránh hiển thị trùng lặp với thumbnail)
            const imgMatches = htmlContent.match(/<img[^>]+src="([^">]+)"[^>]*>/gi);
            hookData.topics[i].hasInlineImage = !!(imgMatches && imgMatches.some(m => !m.includes('emoji') && !m.includes('avatar')));
        }
    }

    return hookData;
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
