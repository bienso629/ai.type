import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { UserService } from 'app/core/user/user.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { getSettings } from 'app/_services/user-settings.service';
import { ShopeeOfferItem } from 'app/_services/shopee-offers.service';

export interface LazadaApiConfig {
    lazadaAppKey: string;
    lazadaAppSecret: string;
    lazadaUserToken: string;
    lazadaTrackingId: string;
    lazadaCookie: string;
}

export interface LazadaOfferSyncState {
    isSyncing: boolean;
    stopping: boolean;
    currentPage: number;
    totalPages: number;
    pagesSynced: number;
    collectedCount: number;
    savedLocalCount: number;
    totalInDb: number;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
}

const INITIAL_LAZADA_SYNC_STATE: LazadaOfferSyncState = {
    isSyncing: false,
    stopping: false,
    currentPage: 0,
    totalPages: 0,
    pagesSynced: 0,
    collectedCount: 0,
    savedLocalCount: 0,
    totalInDb: 0,
    statusText: '',
    lastFinishedMessage: '',
    error: '',
};

const LAZADA_HOOK_SCRIPT = `
(function () {
    if (window.__aiTypeLazadaOfferHookInstalled) {
        return true;
    }
    window.__aiTypeLazadaOfferHookInstalled = true;
    var state = (window.__aiTypeLazadaOfferState = window.__aiTypeLazadaOfferState || {
        offersMap: {},
        dirtyKeys: {},
        captureCount: 0,
        lastCaptureTs: 0,
    });

    function isRealAffUrl(raw) {
        var s = String(raw || '').trim().toLowerCase();
        return /^https?:\\/\\//.test(s) && (
            s.includes('s.lazada.') ||
            s.includes('c.lazada.') ||
            s.includes('lzd.co/') ||
            s.includes('exlaz=') ||
            s.includes('sub_aff_id=') ||
            s.includes('laz_trackid=') ||
            s.includes('aff_short_key=') ||
            s.includes('click_track_info=')
        );
    }

    function normalizeImg(raw) {
        if (!raw || typeof raw !== 'string') return '';
        var s = raw.trim();
        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
        if (s.startsWith('//')) s = 'https:' + s;
        if (!/^https?:\\/\\//i.test(s)) return '';
        if (/(?:avatar|logo|icon|badge|flag|placeholder|favicon)/i.test(s)) return '';
        return s.replace(/_\\d+x\\d+q\\d+\\.(?:jpg|jpeg|png|webp)(?:_\\.webp)?$/i, '.jpg');
    }

    function parsePrice(val) {
        if (val === null || val === undefined || val === '') return 0;
        if (typeof val === 'number') {
            return isFinite(val) && val > 0 ? Math.round(val) : 0;
        }
        var s = String(val).trim();
        if (!s) return 0;
        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
        s = s.replace(/[^\\d.,]/g, '');
        if (!s) return 0;
        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
        var n = parseFloat(s.replace(/,/g, ''));
        return isFinite(n) && n > 0 ? Math.round(n) : 0;
    }

    function parseRate(val) {
        if (val === null || val === undefined || val === '') return 0;
        var s = String(val).replace('%', '').replace(',', '.').trim();
        var n = parseFloat(s);
        if (!isFinite(n) || n <= 0) return 0;
        if (n > 0 && n < 1) return Number((n * 100).toFixed(2));
        if (n > 100) return Number((n / 100).toFixed(2));
        return Number(n.toFixed(2));
    }

    function parseSales(val) {
        if (typeof val === 'number') return isFinite(val) && val > 0 ? Math.round(val) : 0;
        var s = String(val || '').trim().toLowerCase();
        var m = s.match(/([\\d.,]+)\\s*([km])?/);
        if (!m) return 0;
        var n = parseFloat(m[1].replace(',', '.'));
        if (!isFinite(n)) return 0;
        if (m[2] === 'k') n *= 1000;
        else if (m[2] === 'm') n *= 1000000;
        return Math.max(0, Math.round(n));
    }

    function extractItemIdFromUrl(u) {
        var s = String(u || '');
        var m = s.match(/-i(\\d{5,})(?:-s\\d+)?/i) || s.match(/\\/i(\\d{5,})(?:-s\\d+)?/i) || s.match(/[?&](?:itemId|item_id|productId)=(\\d{5,})/i);
        return m ? m[1] : '';
    }

    function normalizeEntry(entry) {
        if (!entry || typeof entry !== 'object') return null;
        var productName = String(
            entry.productName || entry.product_name || entry.itemTitle || entry.itemName ||
            entry.title || entry.name || entry.offerName || ''
        ).trim();
        var productLink = String(
            entry.productUrl || entry.product_url || entry.itemUrl || entry.item_url ||
            entry.detailUrl || entry.productLink || entry.product_link || entry.url || ''
        ).trim();
        if (productLink.startsWith('//')) productLink = 'https:' + productLink;

        var rawItemId = String(
            entry.itemId || entry.item_id || entry.productId || entry.product_id ||
            entry.goodsId || entry.offerId || ''
        ).trim();
        if (!/^\\d{5,}$/.test(rawItemId)) {
            rawItemId = extractItemIdFromUrl(productLink) || rawItemId;
        }
        var shopId = String(entry.shopId || entry.shop_id || entry.sellerId || entry.seller_id || '').trim();
        var shopName = String(entry.shopName || entry.shop_name || entry.sellerName || entry.brandName || '').trim();

        var price = parsePrice(
            entry.discountPrice ?? entry.salePrice ?? entry.price ?? entry.currentPrice ??
            entry.promotionPrice ?? entry.minPrice ?? entry.priceShow ?? 0
        );
        var originalPrice = parsePrice(
            entry.originalPrice ?? entry.original_price ?? entry.marketPrice ?? entry.originPrice ?? 0
        );
        var commRate = parseRate(
            entry.totalCommissionRate ?? entry.commissionRate ?? entry.commission_rate ??
            entry.bonusCommissionRate ?? entry.rate ?? entry.commRate ?? 0
        );
        var commAmount = parsePrice(
            entry.commissionAmount ?? entry.commission_amount ?? entry.commission ??
            entry.estimatedCommission ?? entry.earning ?? 0
        );
        if (!commAmount && price > 0 && commRate > 0) {
            commAmount = Math.round((price * commRate) / 100);
        }

        var imgRaw = entry.image || entry.imageUrl || entry.image_url || entry.picUrl ||
            entry.picture || entry.mainImage || entry.cover || (Array.isArray(entry.pictures) && entry.pictures[0]) ||
            (Array.isArray(entry.images) && entry.images[0]) || '';
        var imageUrl = normalizeImg(imgRaw);
        var images = [];
        var seenImg = {};
        function addImg(v) {
            var u = normalizeImg(v);
            if (u && !seenImg[u]) { seenImg[u] = true; images.push(u); }
        }
        addImg(imageUrl);
        [entry.images, entry.pictures, entry.imageList, entry.productImages].forEach(function (arr) {
            if (Array.isArray(arr)) arr.forEach(addImg);
        });
        if (!imageUrl && images.length > 0) imageUrl = images[0];

        var hasSignal = Boolean(
            (productName && productName.length >= 4) &&
            (rawItemId || productLink.includes('lazada.') || imageUrl || price > 0 || commRate > 0)
        );
        if (!hasSignal) return null;

        var rawShort = String(entry.shortLink || entry.short_link || entry.promotionLink || entry.affiliateUrl || entry.trackingLink || '').trim();
        var shortLink = isRealAffUrl(rawShort) ? rawShort : (isRealAffUrl(productLink) ? productLink : '');
        var offerLink = shortLink || (isRealAffUrl(entry.offerLink || entry.offer_link) ? String(entry.offerLink || entry.offer_link).trim() : '');
        if (!productLink && rawItemId) {
            productLink = 'https://www.lazada.vn/products/i' + rawItemId + '.html';
        }

        var sales = parseSales(entry.sales ?? entry.sold ?? entry.orderCount ?? entry.monthlySales ?? entry.itemSoldCntShow ?? 0);
        var ratingStar = Number(Number(entry.ratingScore ?? entry.rating_star ?? entry.rating ?? 0).toFixed(2)) || 0;
        var key = rawItemId ? ('lazada_' + rawItemId) : ('lazada_' + btoa(unescape(encodeURIComponent((productLink || productName).slice(0, 60)))).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16));

        return {
            _id: key,
            id: key,
            item_id: rawItemId,
            shop_id: shopId,
            product_name: productName,
            shop_name: shopName,
            price: price,
            price_min: price,
            price_max: price,
            original_price: originalPrice,
            commission_rate: commRate,
            commission_amount: commAmount,
            sales: sales,
            rating_star: ratingStar,
            image_url: imageUrl,
            images: images.slice(0, 20),
            product_link: productLink,
            offer_link: offerLink,
            short_link: shortLink,
            category_id: String(entry.categoryId || entry.category_id || '').trim(),
            category_name: String(entry.categoryName || entry.category_name || '').trim(),
            offer_id: String(entry.offerId || entry.offer_id || '').trim(),
            offer_type: 'lazada_affiliate',
            source_url: location.href,
        };
    }

    function mergeItem(item) {
        if (!item || !item.id) return false;
        var prev = state.offersMap[item.id];
        if (!prev) {
            state.offersMap[item.id] = item;
            state.dirtyKeys[item.id] = true;
            return true;
        }
        var imgs = [];
        var seen = {};
        [item.image_url].concat(item.images || [], prev.images || [], [prev.image_url]).forEach(function (u) {
            if (u && !seen[u]) { seen[u] = true; imgs.push(u); }
        });
        state.offersMap[item.id] = Object.assign({}, prev, item, {
            product_name: item.product_name || prev.product_name,
            shop_name: item.shop_name || prev.shop_name,
            price: item.price > 0 ? item.price : prev.price,
            original_price: item.original_price > 0 ? item.original_price : prev.original_price,
            commission_rate: item.commission_rate > 0 ? item.commission_rate : prev.commission_rate,
            commission_amount: item.commission_amount > 0 ? item.commission_amount : prev.commission_amount,
            sales: item.sales > 0 ? item.sales : prev.sales,
            rating_star: item.rating_star > 0 ? item.rating_star : prev.rating_star,
            image_url: item.image_url || prev.image_url || imgs[0] || '',
            images: imgs.slice(0, 20),
            short_link: item.short_link || prev.short_link || '',
            offer_link: item.offer_link || prev.offer_link || '',
            product_link: item.product_link || prev.product_link || '',
        });
        state.dirtyKeys[item.id] = true;
        return false;
    }

    function walkJson(obj, depth) {
        if (!obj || typeof obj !== 'object' || depth > 7) return 0;
        var found = 0;
        if (Array.isArray(obj)) {
            for (var i = 0; i < obj.length; i++) {
                var norm = normalizeEntry(obj[i]);
                if (norm) {
                    mergeItem(norm);
                    found++;
                } else if (obj[i] && typeof obj[i] === 'object') {
                    found += walkJson(obj[i], depth + 1);
                }
            }
            return found;
        }
        var keys = Object.keys(obj);
        for (var k = 0; k < keys.length; k++) {
            var val = obj[keys[k]];
            if (val && typeof val === 'object') {
                found += walkJson(val, depth + 1);
            }
        }
        return found;
    }

    window.__aiTypeLazadaHelpers = {
        normalizeEntry: normalizeEntry,
        mergeItem: mergeItem,
        walkJson: walkJson,
        parsePrice: parsePrice,
        parseRate: parseRate,
        parseSales: parseSales,
        normalizeImg: normalizeImg,
        extractItemIdFromUrl: extractItemIdFromUrl,
        isRealAffUrl: isRealAffUrl,
    };

    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
        window.fetch = function () {
            var p = origFetch.apply(this, arguments);
            try {
                p.then(function (resp) {
                    if (!resp || !resp.ok) return;
                    var ct = (resp.headers && resp.headers.get && resp.headers.get('content-type')) || '';
                    if (ct.includes('json') || ct.includes('text')) {
                        resp.clone().text().then(function (txt) {
                            if (!txt || txt.length < 30 || txt.length > 4000000) return;
                            var trimmed = txt.trim();
                            if (trimmed[0] !== '{' && trimmed[0] !== '[') return;
                            var json = JSON.parse(trimmed);
                            var n = walkJson(json, 0);
                            if (n > 0) {
                                state.captureCount++;
                                state.lastCaptureTs = Date.now();
                            }
                        }).catch(function () {});
                    }
                }).catch(function () {});
            } catch (_) {}
            return p;
        };
    }

    if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
        var origSend = window.XMLHttpRequest.prototype.send;
        window.XMLHttpRequest.prototype.send = function () {
            try {
                this.addEventListener('load', function () {
                    try {
                        var txt = this.responseText;
                        if (!txt || txt.length < 30 || txt.length > 4000000) return;
                        var trimmed = txt.trim();
                        if (trimmed[0] !== '{' && trimmed[0] !== '[') return;
                        var json = JSON.parse(trimmed);
                        var n = walkJson(json, 0);
                        if (n > 0) {
                            state.captureCount++;
                            state.lastCaptureTs = Date.now();
                        }
                    } catch (_) {}
                });
            } catch (_) {}
            return origSend.apply(this, arguments);
        };
    }

    return true;
})();
`;

const LAZADA_SCRAPE_PAGE_SCRIPT = `
(function () {
    try {
        var state = window.__aiTypeLazadaOfferState || { offersMap: {}, dirtyKeys: {} };
        var h = window.__aiTypeLazadaHelpers;
        if (!h) return { error: 'Hook Lazada chưa sẵn sàng' };

        var href = String(location.href || '');
        var bodyTxt = ((document.body && document.body.innerText) || '').slice(0, 1500);
        if (/\\/login|passport\\.lazada|sign-in/i.test(href) && !/product|offer|promo|link|goods/i.test(href)) {
            return { blocked: 'login', message: 'Vui lòng đăng nhập tài khoản Lazada Affiliate trên cửa sổ Web Tools trước khi đồng bộ.' };
        }
        if (/slide to verify|trượt để xác minh|captcha/i.test(bodyTxt)) {
            return { blocked: 'captcha', message: 'Lazada yêu cầu xác minh bảo mật trên Web Tools. Hãy xác minh rồi bấm Đồng bộ lại.' };
        }

        // 1. Quét DOM các thẻ sản phẩm Lazada đang hiển thị
        var anchors = Array.from(document.querySelectorAll(
            'a[href*="lazada.vn/products"], a[href*="s.lazada."], a[href*="c.lazada."], a[href*="-i"]'
        ));
        var cardCandidates = new Set();
        anchors.forEach(function (a) {
            var el = a;
            for (var i = 0; i < 6 && el && el.parentElement; i++) {
                var txt = (el.innerText || '').trim();
                var hasImg = !!el.querySelector('img');
                if (hasImg && txt.length >= 10 && (txt.includes('₫') || txt.includes('đ') || txt.includes('%') || txt.includes('VND'))) {
                    var linkCnt = el.querySelectorAll('a[href*="lazada."], a[href*="-i"]').length;
                    if (linkCnt <= 4) {
                        cardCandidates.add(el);
                        break;
                    }
                }
                el = el.parentElement;
            }
        });

        // Quét thêm các card/row trong cổng Adsense Lazada (có thể không bọc bằng thẻ <a>)
        var genericCards = Array.from(document.querySelectorAll(
            '[class*="product-card" i], [class*="offer-card" i], [class*="item-card" i], [class*="goods-item" i], tr.ant-table-row, tr.next-table-row'
        ));
        genericCards.forEach(function (c) {
            if (c.querySelector('img')) cardCandidates.add(c);
        });

        var domVisibleCount = 0;
        cardCandidates.forEach(function (card) {
            var txt = (card.innerText || '').trim();
            if (!txt || txt.length < 8) return;
            var lines = txt.split(/\\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
            var aEl = card.querySelector('a[href*="lazada."], a[href*="lzd.co"], a[href*="-i"]');
            var linkHref = aEl ? (aEl.href || aEl.getAttribute('href') || '') : '';
            var itemId = h.extractItemIdFromUrl(linkHref);
            var title = '';
            for (var li = 0; li < lines.length; li++) {
                var ln = lines[li];
                if (
                    ln.length >= 8 &&
                    !/^[₫đ\\d.,\\s%-]+$/.test(ln) &&
                    !/^(?:lấy link|get link|copy|sao chép|hoa hồng|commission|promote|quảng bá)/i.test(ln)
                ) {
                    title = ln;
                    break;
                }
            }
            if (!title && aEl) title = (aEl.getAttribute('title') || aEl.innerText || '').trim();
            if (!title) return;

            var imgEl = card.querySelector('img');
            var imgUrl = imgEl ? h.normalizeImg(imgEl.currentSrc || imgEl.src || imgEl.getAttribute('data-src') || '') : '';
            var priceMatches = txt.match(/[₫đ]\\s*[\\d.,]+|[\\d.,]+\\s*(?:[₫đ]|VND)/gi) || [];
            var price = priceMatches.length > 0 ? h.parsePrice(priceMatches[0]) : 0;
            var rateMatch = txt.match(/(\\d+(?:[.,]\\d+)?)\\s*%/);
            var commRate = rateMatch ? h.parseRate(rateMatch[1]) : 0;
            var salesMatch = txt.match(/([\\d.,]+\\s*[km]?)\\s*(?:đã bán|sold)/i) || txt.match(/(?:đã bán|sold)[:\\s]*([\\d.,]+\\s*[km]?)/i);
            var sales = salesMatch ? h.parseSales(salesMatch[1]) : 0;

            var norm = h.normalizeEntry({
                itemId: itemId,
                productName: title,
                price: price,
                commissionRate: commRate,
                sales: sales,
                imageUrl: imgUrl,
                productUrl: linkHref,
                shortLink: h.isRealAffUrl(linkHref) ? linkHref : '',
            });
            if (norm) {
                domVisibleCount++;
                h.mergeItem(norm);
            }
        });

        // 2. Gom delta offers mới hoặc vừa cập nhật
        var deltaKeys = Object.keys(state.dirtyKeys || {});
        var deltaOffers = [];
        for (var dk = 0; dk < deltaKeys.length; dk++) {
            var it = state.offersMap[deltaKeys[dk]];
            if (it) deltaOffers.push(it);
        }
        state.dirtyKeys = {};

        // 3. Đọc thông tin phân trang
        var currentPage = 1;
        var totalPages = 1;
        var hasNextPage = false;

        var activePageEl = document.querySelector(
            '.ant-pagination-item-active, .next-pagination-item.next-current, [aria-current="page"]'
        );
        if (activePageEl) {
            var cp = parseInt((activePageEl.innerText || '').trim(), 10);
            if (isFinite(cp) && cp > 0) currentPage = cp;
        }
        var pageItems = Array.from(document.querySelectorAll('.ant-pagination-item, .next-pagination-item'));
        pageItems.forEach(function (pi) {
            var num = parseInt((pi.innerText || '').trim(), 10);
            if (isFinite(num) && num > totalPages) totalPages = num;
        });
        var nextBtn = document.querySelector(
            '.ant-pagination-next:not(.ant-pagination-disabled) button, .ant-pagination-next:not(.ant-pagination-disabled), .next-pagination-pages button.next-next:not([disabled]), button[aria-label*="Next" i]:not([disabled])'
        );
        if (nextBtn) {
            var dis = nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true' || nextBtn.classList.contains('ant-pagination-disabled') || nextBtn.classList.contains('next-disabled');
            if (!dis) hasNextPage = true;
        }
        if (totalPages < currentPage) totalPages = currentPage;

        return {
            blocked: null,
            url: href,
            deltaOffers: deltaOffers,
            totalInMap: Object.keys(state.offersMap).length,
            domVisibleCount: domVisibleCount,
            currentPage: currentPage,
            totalPages: totalPages,
            hasNextPage: hasNextPage,
        };
    } catch (e) {
        return { error: String((e && e.message) || e) };
    }
})();
`;

const LAZADA_ADVANCE_PAGE_SCRIPT = `
(function () {
    try {
        var nextBtn = document.querySelector(
            '.ant-pagination-next:not(.ant-pagination-disabled) button, .ant-pagination-next:not(.ant-pagination-disabled), .next-pagination-pages button.next-next:not([disabled]), button[aria-label*="Next" i]:not([disabled])'
        );
        if (nextBtn) {
            var dis = nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true' || nextBtn.classList.contains('ant-pagination-disabled') || nextBtn.classList.contains('next-disabled');
            if (!dis) {
                try { nextBtn.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
                nextBtn.click();
                return { advanced: true, mode: 'next_button' };
            }
        }
        var prevH = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
        window.scrollTo(0, prevH);
        return { advanced: false, mode: 'scroll_bottom', prevH: prevH };
    } catch (e) {
        return { advanced: false, error: String((e && e.message) || e) };
    }
})();
`;

@Injectable({
    providedIn: 'root',
})
export class LazadaOffersService {
    private _syncStateSubject = new BehaviorSubject<LazadaOfferSyncState>({ ...INITIAL_LAZADA_SYNC_STATE });
    public readonly syncState$: Observable<LazadaOfferSyncState> = this._syncStateSubject.asObservable();

    private _cancelRequested = false;
    private _syncRunId = 0;

    constructor(
        private _userService: UserService,
        private _multiAccountService: MultiAccountService,
        private _toastr: ToastrService,
    ) {}

    get currentState(): LazadaOfferSyncState {
        return this._syncStateSubject.value;
    }

    private updateState(patch: Partial<LazadaOfferSyncState>): void {
        this._syncStateSubject.next({
            ...this._syncStateSubject.value,
            ...patch,
        });
    }

    getUsername(): string {
        return (
            this._userService.user?.name ||
            this._multiAccountService.getItem('user')?.name ||
            this._multiAccountService.getItem('username') ||
            'admin'
        );
    }

    isRealAffiliateLink(raw?: string | null): boolean {
        const s = String(raw || '').trim().toLowerCase();
        return (
            /^https?:\/\//.test(s) &&
            (s.includes('s.lazada.') ||
                s.includes('c.lazada.') ||
                s.includes('lzd.co/') ||
                s.includes('exlaz=') ||
                s.includes('sub_aff_id=') ||
                s.includes('laz_trackid=') ||
                s.includes('aff_short_key=') ||
                s.includes('click_track_info='))
        );
    }

    getBestAffiliateLink(item?: Partial<ShopeeOfferItem> | null): string {
        if (!item) return '';
        if (this.isRealAffiliateLink(item.short_link)) return String(item.short_link).trim();
        if (this.isRealAffiliateLink(item.offer_link)) return String(item.offer_link).trim();
        if (this.isRealAffiliateLink(item.product_link)) return String(item.product_link).trim();
        return '';
    }

    getApiConfig(override?: Partial<LazadaApiConfig> | any): LazadaApiConfig {
        const savedSettings = getSettings() || {};
        const stored = savedSettings?.affiliate || this._multiAccountService.getItem('affiliate_config') || {};
        const merged = { ...(stored || {}), ...(override || {}) };
        return {
            lazadaAppKey: String(merged.lazadaAppKey || '').trim(),
            lazadaAppSecret: String(merged.lazadaAppSecret || '').trim(),
            lazadaUserToken: String(merged.lazadaUserToken || '').trim(),
            lazadaTrackingId: String(merged.lazadaTrackingId || '').trim(),
            lazadaCookie: String(merged.lazadaCookie || '').trim(),
        };
    }

    hasApiCredentials(override?: Partial<LazadaApiConfig> | any): boolean {
        const cfg = this.getApiConfig(override);
        return Boolean(cfg.lazadaAppKey && cfg.lazadaAppSecret && cfg.lazadaUserToken);
    }

    async generateAffiliateLinks(
        items: ShopeeOfferItem[],
        options?: {
            persist?: boolean;
            username?: string;
            configOverride?: Partial<LazadaApiConfig> | any;
        },
    ): Promise<{
        generatedCount: number;
        linksById: Map<string, { short_link: string; offer_link: string }>;
        error: string;
    }> {
        const linksById = new Map<string, { short_link: string; offer_link: string }>();
        const targetItems = (Array.isArray(items) ? items : []).filter((it) => !!it && !this.getBestAffiliateLink(it));
        if (targetItems.length === 0) {
            return { generatedCount: 0, linksById, error: '' };
        }

        const cfg = this.getApiConfig(options?.configOverride);
        if (!cfg.lazadaAppKey || !cfg.lazadaAppSecret || !cfg.lazadaUserToken) {
            return {
                generatedCount: 0,
                linksById,
                error: 'Chưa cấu hình đầy đủ LiteApp Key, LiteApp Secret và User Token của Lazada Affiliate.',
            };
        }

        const electron: any = (window as any).electron;
        if (!electron?.generateLazadaAffiliateLinks && !electron?.invoke) {
            return {
                generatedCount: 0,
                linksById,
                error: 'Tính năng tạo link Lazada Open API yêu cầu chạy trên ứng dụng AI.Type Desktop.',
            };
        }

        const itemByKey = new Map<string, ShopeeOfferItem>();
        const itemByItemId = new Map<string, ShopeeOfferItem>();
        for (const it of targetItems) {
            const key = String(it._id || it.id || (it.item_id ? `lazada_${it.item_id}` : '')).trim();
            if (key) itemByKey.set(key, it);
            if (it.item_id) itemByItemId.set(String(it.item_id), it);
        }

        try {
            const payload = {
                items: targetItems.map((it) => ({
                    id: it._id || it.id || (it.item_id ? `lazada_${it.item_id}` : ''),
                    item_id: it.item_id || '',
                    product_link: it.product_link || (it.item_id ? `https://www.lazada.vn/products/i${it.item_id}.html` : ''),
                })),
                appKey: cfg.lazadaAppKey,
                appSecret: cfg.lazadaAppSecret,
                userToken: cfg.lazadaUserToken,
                subAffId: cfg.lazadaTrackingId,
            };
            const res = electron.generateLazadaAffiliateLinks
                ? await electron.generateLazadaAffiliateLinks(payload)
                : await electron.invoke('generate-lazada-affiliate-links', payload);

            for (const row of res?.links || []) {
                const sl = this.isRealAffiliateLink(row?.short_link) ? String(row.short_link).trim() : '';
                const ol = sl || (this.isRealAffiliateLink(row?.offer_link) ? String(row.offer_link).trim() : '');
                if (!ol) continue;
                const matched =
                    (row.id ? itemByKey.get(String(row.id)) : undefined) ||
                    (row.item_id ? itemByItemId.get(String(row.item_id)) : undefined);
                if (matched) {
                    matched.short_link = sl || matched.short_link || '';
                    matched.offer_link = ol;
                    if (!matched.commission_rate && Number(row.commission_rate) > 0) {
                        matched.commission_rate = Number(row.commission_rate);
                    }
                    const key = String(matched._id || matched.id || (matched.item_id ? `lazada_${matched.item_id}` : ''));
                    linksById.set(key, { short_link: matched.short_link || '', offer_link: ol });
                }
            }

            const updatedOffers = targetItems.filter((it) => !!this.getBestAffiliateLink(it));
            if (options?.persist !== false && updatedOffers.length > 0) {
                const targetUser = options?.username || this.getUsername();
                await this.persistBatch(
                    updatedOffers,
                    targetUser,
                    'https://api.lazada.vn/rest/marketing/getlink',
                    false,
                );
            }

            return {
                generatedCount: updatedOffers.length,
                linksById,
                error: updatedOffers.length > 0 ? '' : String(res?.error || 'Không tạo được link Lazada Affiliate.'),
            };
        } catch (err: any) {
            return {
                generatedCount: 0,
                linksById,
                error: err?.message || 'Lỗi khi gọi Lazada Open API tạo link.',
            };
        }
    }

    getImageDedupeKey(rawUrl?: string | null): string {
        const u = String(rawUrl || '').trim();
        if (!u) return '';
        if (u.startsWith('data:')) return `data:${u.length}:${u.slice(0, 48)}`;
        return u
            .split('?')[0]
            .replace(/_\d+x\d+q\d+\.(?:jpg|jpeg|png|webp)(?:_\.webp)?$/i, '')
            .toLowerCase();
    }

    private _getLocalStorageKey(username: string): string {
        return `ai_type_lazada_offers_${String(username || 'admin').trim().toLowerCase()}`;
    }

    private _readFallbackOffers(username: string): ShopeeOfferItem[] {
        try {
            const raw = localStorage.getItem(this._getLocalStorageKey(username));
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    private _writeFallbackOffers(username: string, list: ShopeeOfferItem[]): void {
        try {
            localStorage.setItem(this._getLocalStorageKey(username), JSON.stringify(list));
        } catch (_) {}
    }

    async listOffers(params: {
        username?: string;
        keyword?: string;
        categoryId?: string;
        categoryName?: string;
        uncategorized?: boolean;
        sortBy?: string;
        pageNumber?: number;
        size?: number;
    }): Promise<{ docs: ShopeeOfferItem[]; totalDocs: number }> {
        const username = params.username || this.getUsername();
        const electron: any = (window as any).electron;
        if (electron?.listLocalLazadaOffers || electron?.invoke) {
            try {
                const payload = {
                    username,
                    keyword: params.keyword || '',
                    categoryId: String(params.categoryId || '').trim(),
                    categoryName: String(params.categoryName || '').trim(),
                    uncategorized: params.uncategorized === true,
                    sortBy: params.sortBy || 'updatedAt',
                    pageNumber: params.pageNumber || 0,
                    size: params.size || 50,
                };
                const res = electron.listLocalLazadaOffers
                    ? await electron.listLocalLazadaOffers(payload)
                    : await electron.invoke('list-local-lazada-offers', payload);
                if (res?.success && res.data) {
                    return {
                        docs: Array.isArray(res.data.docs) ? res.data.docs : [],
                        totalDocs: Number(res.data.totalDocs) || 0,
                    };
                }
            } catch (_) {}
        }

        // Fallback trên trình duyệt thuần (không có Electron)
        let docs = this._readFallbackOffers(username);
        const kw = String(params.keyword || '').trim().toLowerCase();
        if (kw) {
            docs = docs.filter(
                (d) =>
                    String(d.product_name || '').toLowerCase().includes(kw) ||
                    String(d.shop_name || '').toLowerCase().includes(kw) ||
                    String(d.item_id || '').includes(kw),
            );
        }
        const fallbackCategoryId = String(params.categoryId || '').trim();
        const fallbackCategoryName = String(params.categoryName || '').trim();
        if (params.uncategorized === true) {
            docs = docs.filter((d) => {
                const pid = String((d as any).category_id || '').trim();
                const pname = String((d as any).category_name || '').trim();
                return !pid && !pname;
            });
        } else if (fallbackCategoryId || fallbackCategoryName) {
            docs = docs.filter((d) => {
                const pid = String((d as any).category_id || '').trim();
                const pname = String((d as any).category_name || '').trim();
                return (
                    (fallbackCategoryId && pid === fallbackCategoryId) ||
                    (fallbackCategoryName && pname === fallbackCategoryName)
                );
            });
        }
        const totalDocs = docs.length;
        const size = params.size || 50;
        const start = (params.pageNumber || 0) * size;
        return { docs: docs.slice(start, start + size), totalDocs };
    }

    /**
     * Lấy danh sách danh mục đang có sản phẩm trong kho Lazada Offer cục bộ (để hiển thị bộ lọc danh mục)
     */
    async listLocalOfferCategories(username?: string): Promise<Array<{ id: string; name: string; count: number }>> {
        const electron: any = (window as any).electron;
        const targetUser = username || this.getUsername();
        if (electron?.listLocalLazadaOfferCategories || electron?.invoke) {
            try {
                const res = electron.listLocalLazadaOfferCategories
                    ? await electron.listLocalLazadaOfferCategories({ username: targetUser })
                    : await electron.invoke('list-local-lazada-offer-categories', { username: targetUser });
                if (res?.success && Array.isArray(res.data)) {
                    return res.data;
                }
            } catch (_) {}
        }
        return [];
    }

    /**
     * Đếm số sản phẩm chưa có danh mục trong kho Lazada Offer cục bộ
     */
    async countLocalUncategorizedOffers(username?: string): Promise<number> {
        const electron: any = (window as any).electron;
        const targetUser = username || this.getUsername();
        if (electron?.countLocalLazadaOfferUncategorized || electron?.invoke) {
            try {
                const res = electron.countLocalLazadaOfferUncategorized
                    ? await electron.countLocalLazadaOfferUncategorized({ username: targetUser })
                    : await electron.invoke('count-local-lazada-offer-uncategorized', { username: targetUser });
                if (res?.success) {
                    return Number(res.data) || 0;
                }
            } catch (_) {}
        }
        return 0;
    }

    async forEachOfferPage(
        username: string | undefined,
        onPage: (docs: ShopeeOfferItem[], loaded: number, total: number) => Promise<void> | void,
        options?: {
            pageSize?: number;
            sortBy?: string;
            maxItems?: number;
            shouldCancel?: () => boolean;
        },
    ): Promise<{ loaded: number; total: number }> {
        const targetUser = username || this.getUsername();
        const pageSize = Math.min(500, Math.max(1, options?.pageSize || 500));
        const maxItems = options?.maxItems && options.maxItems > 0 ? options.maxItems : Infinity;
        const electron: any = (window as any).electron;
        const seen = new Set<string>();
        let loaded = 0;
        let totalDocs = 0;

        const useLocalCursor = Boolean(electron?.listLocalLazadaOffers || electron?.invoke) && (!options?.sortBy || options.sortBy === 'id_asc');
        if (useLocalCursor) {
            let afterId = '';
            let usedLocal = false;
            while (loaded < maxItems && !options?.shouldCancel?.()) {
                const payload = {
                    username: targetUser,
                    sortBy: 'id_asc',
                    afterId,
                    pageNumber: 0,
                    size: pageSize,
                };
                const res = electron.listLocalLazadaOffers
                    ? await electron.listLocalLazadaOffers(payload).catch(() => null)
                    : await electron.invoke('list-local-lazada-offers', payload).catch(() => null);
                if (!res?.success || !res.data) break;
                const rawDocs: ShopeeOfferItem[] = Array.isArray(res.data.docs) ? res.data.docs : [];
                if (!afterId && typeof res.data.totalDocs === 'number' && res.data.totalDocs > totalDocs) {
                    totalDocs = res.data.totalDocs;
                }
                if (rawDocs.length === 0) break;
                usedLocal = true;
                const lastRaw = rawDocs[rawDocs.length - 1];
                const nextAfterId = String(lastRaw?.id || lastRaw?._id || '').trim();
                const pageItems: ShopeeOfferItem[] = [];
                for (const raw of rawDocs) {
                    if (loaded + pageItems.length >= maxItems) break;
                    const k = String(
                        raw?._id ||
                        raw?.id ||
                        (raw?.shop_id && raw?.item_id ? `${raw.shop_id}_${raw.item_id}` : raw?.item_id || '')
                    ).trim();
                    if (!k || seen.has(k)) continue;
                    seen.add(k);
                    pageItems.push(raw);
                }
                if (pageItems.length > 0) {
                    loaded += pageItems.length;
                    await onPage(pageItems, loaded, Math.max(totalDocs, loaded));
                }
                if (!nextAfterId || nextAfterId === afterId || rawDocs.length < pageSize) break;
                afterId = nextAfterId;
            }
            if (usedLocal) {
                return { loaded, total: Math.max(totalDocs, loaded) };
            }
        }

        let pageNumber = 0;
        while (loaded < maxItems && !options?.shouldCancel?.()) {
            const res = await this.listOffers({
                username: targetUser,
                sortBy: options?.sortBy || 'updatedAt',
                pageNumber,
                size: pageSize,
            });
            const docs = Array.isArray(res?.docs) ? res.docs : [];
            if (typeof res?.totalDocs === 'number' && res.totalDocs > totalDocs) {
                totalDocs = res.totalDocs;
            }
            const pageItems: ShopeeOfferItem[] = [];
            for (const d of docs) {
                if (loaded + pageItems.length >= maxItems) break;
                const k = String(
                    d?._id ||
                    d?.id ||
                    (d?.shop_id && d?.item_id ? `${d.shop_id}_${d.item_id}` : d?.item_id || '')
                ).trim();
                if (!k || seen.has(k)) continue;
                seen.add(k);
                pageItems.push(d);
            }
            if (pageItems.length > 0) {
                loaded += pageItems.length;
                await onPage(pageItems, loaded, Math.max(totalDocs, loaded));
            }
            if (docs.length === 0 || pageItems.length === 0) break;
            if (totalDocs > 0 && (pageNumber + 1) * pageSize >= totalDocs) break;
            if (totalDocs === 0 && docs.length < pageSize) break;
            pageNumber++;
        }
        return { loaded, total: Math.max(totalDocs, loaded) };
    }

    async listAllOffers(
        username?: string,
        onProgress?: (loaded: number, total: number) => void,
        options?: {
            maxItems?: number;
            sortBy?: string;
            shouldCancel?: () => boolean;
        },
    ): Promise<ShopeeOfferItem[]> {
        const all: ShopeeOfferItem[] = [];
        await this.forEachOfferPage(
            username,
            (docs, loaded, total) => {
                all.push(...docs);
                if (onProgress) onProgress(loaded, total);
            },
            {
                pageSize: 500,
                maxItems: options?.maxItems,
                sortBy: options?.sortBy,
                shouldCancel: options?.shouldCancel,
            },
        );
        return all;
    }

    async persistBatch(
        offers: ShopeeOfferItem[],
        username?: string,
        sourceUrl = 'https://adsense.lazada.vn/index.htm',
        replaceImages = false,
    ): Promise<{ localSaved: number; totalInDb: number }> {
        if (!Array.isArray(offers) || offers.length === 0) {
            return { localSaved: 0, totalInDb: 0 };
        }
        const targetUser = username || this.getUsername();
        const electron: any = (window as any).electron;
        if (electron?.saveLocalLazadaOffers || electron?.invoke) {
            try {
                const payload = {
                    username: targetUser,
                    sourceUrl,
                    offers,
                    replaceImages,
                };
                const res = electron.saveLocalLazadaOffers
                    ? await electron.saveLocalLazadaOffers(payload)
                    : await electron.invoke('save-local-lazada-offers', payload);
                if (res?.success) {
                    return {
                        localSaved: Number(res.saved) || offers.length,
                        totalInDb: Number(res.totalInDb) || offers.length,
                    };
                }
            } catch (_) {}
        }

        const existing = this._readFallbackOffers(targetUser);
        const byId = new Map<string, ShopeeOfferItem>();
        existing.forEach((it) => {
            const k = it._id || it.id || it.item_id;
            if (k) byId.set(k, it);
        });
        for (const it of offers) {
            const k = it._id || it.id || it.item_id || `lazada_${Date.now()}`;
            byId.set(k, { ...(byId.get(k) || {}), ...it, _id: k, id: k });
        }
        const merged = Array.from(byId.values());
        this._writeFallbackOffers(targetUser, merged);
        return { localSaved: offers.length, totalInDb: merged.length };
    }

    async deleteOffer(id: string, username?: string): Promise<boolean> {
        const targetUser = username || this.getUsername();
        const electron: any = (window as any).electron;
        if (electron?.deleteLocalLazadaOffer || electron?.invoke) {
            try {
                const res = electron.deleteLocalLazadaOffer
                    ? await electron.deleteLocalLazadaOffer({ username: targetUser, id })
                    : await electron.invoke('delete-local-lazada-offer', { username: targetUser, id });
                if (res?.success) return true;
            } catch (_) {}
        }
        const next = this._readFallbackOffers(targetUser).filter((it) => (it._id || it.id) !== id);
        this._writeFallbackOffers(targetUser, next);
        return true;
    }

    findLazadaAffiliateWebview(): any {
        const container = document.getElementById('webview-container-div');
        if (!container) return null;
        return (
            Array.from(container.querySelectorAll('webview')).find((wv: any) => {
                try {
                    const u = (typeof wv.getURL === 'function' ? wv.getURL() : '') || wv.getAttribute('src') || '';
                    return /lazada\./i.test(u);
                } catch (_) {
                    return false;
                }
            }) || null
        );
    }

    stopSync(force = false): void {
        if (!this._syncStateSubject.value.isSyncing) return;
        if (force || this._syncStateSubject.value.stopping) {
            this.forceStopSync('Đã dừng đồng bộ Lazada ngay lập tức.');
            return;
        }
        this._cancelRequested = true;
        this.updateState({
            stopping: true,
            statusText: 'Đang dừng và lưu các sản phẩm Lazada đã thu thập...',
        });
    }

    forceStopSync(message = '', silent = false): void {
        this._syncRunId += 1;
        this._cancelRequested = true;
        this.updateState({
            isSyncing: false,
            stopping: false,
            statusText: silent ? '' : message,
            lastFinishedMessage: silent ? '' : message,
        });
    }

    dismissStatusMessage(): void {
        this.updateState({ statusText: '', lastFinishedMessage: '', error: '' });
    }

    restartSyncFromWebview(webview: any): void {
        this.forceStopSync('', true);
        setTimeout(() => {
            this.syncAllFromWebview(webview);
        }, 250);
    }

    restartSyncFromOpenApi(configOverride?: Partial<LazadaApiConfig> | any): void {
        this.forceStopSync('', true);
        setTimeout(() => {
            this.syncAllFromOpenApi(configOverride);
        }, 250);
    }

    /**
     * Đồng bộ sản phẩm trực tiếp qua Lazada Affiliate Open API (/marketing/product/feed + /marketing/getlink)
     * sử dụng LiteApp Key, LiteApp Secret và User Token (không cần mở Web Tools).
     */
    async syncAllFromOpenApi(
        configOverride?: Partial<LazadaApiConfig> | any,
        options?: { maxPages?: number; limit?: number; categoryL1?: string },
    ): Promise<void> {
        if (this._syncStateSubject.value.isSyncing) return;

        const cfg = this.getApiConfig(configOverride);
        if (!cfg.lazadaAppKey || !cfg.lazadaAppSecret || !cfg.lazadaUserToken) {
            this._toastr.warning(
                'Vui lòng nhập đầy đủ LiteApp Key, LiteApp Secret và User Token để đồng bộ qua Lazada Open API.',
            );
            return;
        }

        const electron: any = (window as any).electron;
        if (!electron?.fetchLazadaProductFeed && !electron?.invoke) {
            this._toastr.error('Đồng bộ Lazada Open API yêu cầu chạy trên ứng dụng AI.Type Desktop.');
            return;
        }

        const username = this.getUsername();
        const maxPages = Math.min(50, Math.max(1, Number(options?.maxPages) || 15));
        const limit = Math.min(100, Math.max(10, Number(options?.limit) || 100));

        this._syncRunId += 1;
        const runId = this._syncRunId;
        this._cancelRequested = false;
        const isCurrentRun = () => this._syncRunId === runId;

        this.updateState({
            isSyncing: true,
            stopping: false,
            currentPage: 1,
            totalPages: maxPages,
            pagesSynced: 0,
            collectedCount: 0,
            savedLocalCount: 0,
            totalInDb: 0,
            statusText: 'Đang kết nối Lazada Affiliate Open API (/marketing/product/feed)...',
            lastFinishedMessage: '',
            error: '',
        });

        const collectedMap = new Map<string, ShopeeOfferItem>();
        let totalLocalSaved = 0;
        let latestTotalInDb = 0;
        let pagesSynced = 0;
        let consecutiveEmpty = 0;

        const emitSynced = () => {
            window.dispatchEvent(
                new CustomEvent('lazada-offers-synced', {
                    detail: {
                        username,
                        pagesSynced,
                        collectedCount: collectedMap.size,
                        savedLocalCount: totalLocalSaved,
                        totalInDb: latestTotalInDb,
                    },
                }),
            );
        };

        try {
            for (let page = 1; page <= maxPages; page++) {
                if (!isCurrentRun() || this._cancelRequested) break;

                this.updateState({
                    currentPage: page,
                    totalPages: maxPages,
                    statusText: `Đang tải Lazada Open API (Trang ${page}/${maxPages}) · Đã thu thập ${collectedMap.size} sản phẩm...`,
                });

                const payload = {
                    appKey: cfg.lazadaAppKey,
                    appSecret: cfg.lazadaAppSecret,
                    userToken: cfg.lazadaUserToken,
                    offerType: '1',
                    page,
                    limit,
                    categoryL1: options?.categoryL1 || '',
                    subAffId: cfg.lazadaTrackingId || '',
                    withAffiliateLinks: true,
                };
                const res = electron.fetchLazadaProductFeed
                    ? await electron.fetchLazadaProductFeed(payload)
                    : await electron.invoke('lazada-fetch-product-feed', payload);

                if (!isCurrentRun()) return;

                if (!res?.success) {
                    const errMsg = res?.error || 'Lazada Open API trả về lỗi.';
                    if (pagesSynced === 0) {
                        this.updateState({
                            isSyncing: false,
                            stopping: false,
                            statusText: errMsg,
                            error: errMsg,
                        });
                        this._toastr.error(errMsg, 'Lazada Open API');
                        return;
                    }
                    break;
                }

                const pageOffers: ShopeeOfferItem[] = Array.isArray(res.offers) ? res.offers : [];
                pagesSynced++;

                if (pageOffers.length === 0) {
                    consecutiveEmpty++;
                    if (consecutiveEmpty >= 2) break;
                    continue;
                }
                consecutiveEmpty = 0;

                const newOffers: ShopeeOfferItem[] = [];
                for (const it of pageOffers) {
                    const key = String(it?._id || it?.id || it?.item_id || '').trim();
                    if (!key) continue;
                    if (!collectedMap.has(key)) {
                        newOffers.push(it);
                    }
                    collectedMap.set(key, it);
                }

                if (newOffers.length > 0) {
                    const persisted = await this.persistBatch(
                        newOffers,
                        username,
                        'https://api.lazada.vn/rest/marketing/product/feed',
                        false,
                    );
                    totalLocalSaved += persisted.localSaved;
                    if (persisted.totalInDb > 0) latestTotalInDb = persisted.totalInDb;
                    emitSynced();
                }

                this.updateState({
                    currentPage: page,
                    totalPages: maxPages,
                    pagesSynced,
                    collectedCount: collectedMap.size,
                    savedLocalCount: totalLocalSaved,
                    totalInDb: latestTotalInDb,
                    statusText: `Đang đồng bộ Lazada Open API (Trang ${page}/${maxPages}) · Đã lưu ${collectedMap.size} sản phẩm...`,
                });

                if (this._cancelRequested) break;
                await this.sleep(250);
            }

            if (!isCurrentRun()) return;

            const finishMsg =
                collectedMap.size > 0
                    ? `Đã đồng bộ ${collectedMap.size} sản phẩm từ Lazada Open API (tổng kho: ${latestTotalInDb || collectedMap.size} SP).`
                    : 'Lazada Open API không trả về sản phẩm nào. Hãy kiểm tra lại LiteApp Key, LiteApp Secret và User Token.';

            this.updateState({
                isSyncing: false,
                stopping: false,
                statusText: finishMsg,
                lastFinishedMessage: finishMsg,
            });
            if (collectedMap.size > 0) {
                this._toastr.success(finishMsg);
            } else {
                this._toastr.warning(finishMsg);
            }
            emitSynced();
        } catch (err: any) {
            if (!isCurrentRun()) return;
            const errMsg = err?.message || 'Lỗi khi đồng bộ từ Lazada Affiliate Open API.';
            this.updateState({
                isSyncing: false,
                stopping: false,
                statusText: errMsg,
                error: errMsg,
            });
            this._toastr.error(errMsg);
        }
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async syncAllFromWebview(webview: any): Promise<void> {
        if (this._syncStateSubject.value.isSyncing) return;
        if (!webview || typeof webview.executeJavaScript !== 'function') {
            this._toastr.warning('Không tìm thấy cửa sổ Web Tools đang mở Lazada Affiliate.');
            return;
        }

        const username = this.getUsername();
        this._syncRunId += 1;
        const runId = this._syncRunId;
        this._cancelRequested = false;
        const isCurrentRun = () => this._syncRunId === runId;

        this.updateState({
            isSyncing: true,
            stopping: false,
            currentPage: 1,
            totalPages: 0,
            pagesSynced: 0,
            collectedCount: 0,
            savedLocalCount: 0,
            totalInDb: 0,
            statusText: 'Đang cài bộ thu thập dữ liệu Lazada Affiliate...',
            lastFinishedMessage: '',
            error: '',
        });

        const collectedMap = new Map<string, ShopeeOfferItem>();
        let totalLocalSaved = 0;
        let latestTotalInDb = 0;
        let pagesSynced = 0;
        let sourceUrl = 'https://adsense.lazada.vn/index.htm';

        const emitSynced = () => {
            window.dispatchEvent(
                new CustomEvent('lazada-offers-synced', {
                    detail: {
                        username,
                        pagesSynced,
                        collectedCount: collectedMap.size,
                        savedLocalCount: totalLocalSaved,
                        totalInDb: latestTotalInDb,
                    },
                }),
            );
        };

        try {
            await webview.executeJavaScript(LAZADA_HOOK_SCRIPT, true);
            await this.sleep(700);

            let stagnantPages = 0;
            const maxPages = 30;

            for (let step = 0; step < maxPages; step++) {
                if (!isCurrentRun() || this._cancelRequested) break;

                // Cuộn nhẹ để kích hoạt lazy-load ảnh & thẻ sản phẩm trên trang
                try {
                    await webview.executeJavaScript(
                        '(function(){ window.scrollTo(0, Math.min(800, document.body.scrollHeight || 800)); return true; })()',
                        true,
                    );
                } catch (_) {}
                await this.sleep(500);
                if (!isCurrentRun() || this._cancelRequested) break;

                const scrape: any = await webview.executeJavaScript(LAZADA_SCRAPE_PAGE_SCRIPT, true);
                if (!isCurrentRun()) return;

                if (scrape?.blocked) {
                    this.updateState({
                        isSyncing: false,
                        stopping: false,
                        statusText: scrape.message || 'Cần đăng nhập/xác minh Lazada Affiliate trên Web Tools.',
                        error: scrape.message || '',
                    });
                    this._toastr.warning(scrape.message || 'Vui lòng đăng nhập Lazada Affiliate trên Web Tools rồi bấm Đồng bộ lại.');
                    return;
                }

                if (scrape?.url) sourceUrl = scrape.url;
                const deltaOffers: ShopeeOfferItem[] = Array.isArray(scrape?.deltaOffers) ? scrape.deltaOffers : [];
                let newlyAdded = 0;
                for (const it of deltaOffers) {
                    if (!it?.id) continue;
                    if (!collectedMap.has(it.id)) newlyAdded++;
                    collectedMap.set(it.id, it);
                }

                pagesSynced++;
                const currentPage = Number(scrape?.currentPage) || pagesSynced;
                const totalPages = Math.max(currentPage, Number(scrape?.totalPages) || currentPage);

                if (deltaOffers.length > 0) {
                    const persisted = await this.persistBatch(deltaOffers, username, sourceUrl, false);
                    totalLocalSaved += persisted.localSaved;
                    if (persisted.totalInDb > 0) latestTotalInDb = persisted.totalInDb;
                    emitSynced();
                    stagnantPages = 0;
                } else {
                    stagnantPages++;
                }

                this.updateState({
                    currentPage,
                    totalPages,
                    pagesSynced,
                    collectedCount: collectedMap.size,
                    savedLocalCount: totalLocalSaved,
                    totalInDb: latestTotalInDb,
                    statusText: `Đang đồng bộ Lazada (Trang ${currentPage}/${totalPages}) · Đã thu thập ${collectedMap.size} sản phẩm...`,
                });

                if (this._cancelRequested) break;
                if (!scrape?.hasNextPage && (stagnantPages >= 2 || newlyAdded === 0)) {
                    break;
                }

                const adv: any = await webview.executeJavaScript(LAZADA_ADVANCE_PAGE_SCRIPT, true);
                if (!adv?.advanced && !scrape?.hasNextPage) {
                    break;
                }
                await this.sleep(1500);
            }

            if (!isCurrentRun()) return;

            const finishMsg =
                collectedMap.size > 0
                    ? `Đã đồng bộ ${collectedMap.size} sản phẩm Lazada Affiliate (tổng kho: ${latestTotalInDb || collectedMap.size} SP).`
                    : 'Chưa đọc được sản phẩm nào trên trang hiện tại. Hãy mở danh sách sản phẩm/offer trên Lazada Affiliate rồi bấm Đồng bộ lại.';

            this.updateState({
                isSyncing: false,
                stopping: false,
                statusText: finishMsg,
                lastFinishedMessage: finishMsg,
            });
            if (collectedMap.size > 0) {
                this._toastr.success(finishMsg);
            } else {
                this._toastr.info(finishMsg);
            }
            emitSynced();
        } catch (err: any) {
            if (!isCurrentRun()) return;
            const errMsg = err?.message || 'Lỗi khi đồng bộ sản phẩm Lazada Affiliate.';
            this.updateState({
                isSyncing: false,
                stopping: false,
                statusText: errMsg,
                error: errMsg,
            });
            this._toastr.error(errMsg);
        }
    }
}
