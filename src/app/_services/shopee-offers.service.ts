import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FuseConfigService } from '@fuse/services/config';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { HelperService } from 'app/helper.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { getSettings } from 'app/_services/user-settings.service';
import { ToastrService } from 'ngx-toastr';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

export interface ShopeeOfferItem {
    _id?: string;
    id?: string;
    item_id: string;
    shop_id: string;
    product_name: string;
    shop_name?: string;
    price: number;
    price_min?: number;
    price_max?: number;
    original_price?: number;
    commission_rate: number;
    commission_amount: number;
    seller_commission_rate?: number;
    shopee_commission_rate?: number;
    extra_commission_rate?: number;
    product_commission_rate?: number;
    is_exclusive?: boolean;
    exclusive_rate?: number;
    exclusive_commission_amount?: number;
    video_url?: string;
    video_urls?: string[];
    preview_3d_url?: string;
    sales: number;
    rating_star: number;
    image_url: string;
    images?: string[];
    attributes?: Array<{ name: string; value: string }>;
    variations?: Array<{ name: string; options: string[] }>;
    description?: string;
    product_link: string;
    offer_link: string;
    short_link?: string;
    category_id?: string;
    category_name?: string;
    offer_id?: string;
    offer_type?: string;
    period_start_time?: number;
    period_end_time?: number;
    source_url?: string;
    syncedAt?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface ShopeeOfferSyncState {
    isSyncing: boolean;
    stopping?: boolean;
    reconnecting?: boolean;
    waitingManualVerify?: boolean;
    mode?: 'multi_category' | 'current_view';
    currentSliceIndex?: number;
    totalSlices?: number;
    currentSliceLabel?: string;
    currentPage: number;
    totalPages: number;
    pagesSynced: number;
    collectedCount: number;
    savedServerCount: number;
    savedLocalCount: number;
    totalInDb: number;
    completedShops?: number;
    totalShops?: number;
    remainingShops?: number;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
}

export interface ShopeeOfferSyncOptions {
    mode?: 'multi_category' | 'current_view';
    maxSlices?: number;
    maxShopsPerRun?: number;
    keepExisting?: boolean;
}

const INITIAL_SYNC_STATE: ShopeeOfferSyncState = {
    isSyncing: false,
    stopping: false,
    reconnecting: false,
    waitingManualVerify: false,
    mode: 'multi_category',
    currentSliceIndex: 0,
    totalSlices: 0,
    currentSliceLabel: '',
    currentPage: 0,
    totalPages: 0,
    pagesSynced: 0,
    collectedCount: 0,
    savedServerCount: 0,
    savedLocalCount: 0,
    totalInDb: 0,
    completedShops: 0,
    totalShops: 0,
    remainingShops: 0,
    statusText: '',
    lastFinishedMessage: '',
    error: '',
};

export const SHOPEE_VN_CATEGORY_MAP: Record<string, string> = {
    '100001': 'Sức khỏe',
    '100009': 'Phụ kiện & Trang sức',
    '100010': 'Thiết bị điện gia dụng',
    '100011': 'Thời trang nam',
    '100012': 'Giày dép nam',
    '100013': 'Điện thoại & Phụ kiện',
    '100015': 'Balo & Túi ví nam',
    '100016': 'Túi ví nữ',
    '100017': 'Thời trang nữ',
    '100532': 'Giày dép nữ',
    '100533': 'Đồng hồ',
    '100534': 'Ô tô & Xe máy',
    '100535': 'Thiết bị điện tử',
    '100629': 'Bách hóa online',
    '100630': 'Sắc đẹp',
    '100631': 'Chăm sóc thú cưng',
    '100632': 'Mẹ & Bé',
    '100633': 'Thời trang trẻ em',
    '100634': 'Gaming & Console',
    '100635': 'Máy ảnh & Máy quay phim',
    '100636': 'Nhà cửa & Đời sống',
    '100637': 'Thể thao & Du lịch',
    '100638': 'Văn phòng phẩm',
    '100639': 'Đồ chơi',
    '100640': 'Ô tô & Xe máy',
    '100641': 'Ô tô & Xe máy',
    '100642': 'Nhà cửa & Đời sống',
    '100643': 'Nhà sách online',
    '100644': 'Máy tính & Laptop',
    '102187': 'Ô tô & Xe máy',
};

const CANONICAL_CATEGORY_BY_LOWER: Record<string, string> = Object.values(SHOPEE_VN_CATEGORY_MAP).reduce(
    (acc, label) => {
        acc[label.toLowerCase()] = label;
        return acc;
    },
    {} as Record<string, string>,
);

export function resolveShopeeCategoryName(categoryId?: string | number | null, categoryName?: string | null): string {
    const rawName = String(categoryName || '').trim();
    if (rawName) {
        // Trường hợp lỗi: tên danh mục bị quét nhầm thành chính mã ID (vd "100013") -> map về tên chuẩn
        if (SHOPEE_VN_CATEGORY_MAP[rawName]) {
            return SHOPEE_VN_CATEGORY_MAP[rawName];
        }
        const lower = rawName.toLowerCase();
        return CANONICAL_CATEGORY_BY_LOWER[lower] || rawName;
    }
    const cid = String(categoryId ?? '').trim();
    if (cid && SHOPEE_VN_CATEGORY_MAP[cid]) {
        return SHOPEE_VN_CATEGORY_MAP[cid];
    }
    return '';
}

const HTTP_OPTIONS = {
    headers: new HttpHeaders({
        'content-type': 'application/json',
    }),
};

/**
 * Script passive hook cho webview affiliate.shopee.vn:
 * - Ghi nhận dữ liệu JSON sản phẩm Offer từ phản hồi fetch/XHR của chính trang Shopee Affiliate
 *   (không can thiệp, không thay đổi request/response của Shopee).
 * - Cung cấp bộ hàm nhận diện phân trang đa tầng dùng chung cho cả Extract / Probe / Advance.
 */
export const SHOPEE_OFFER_HOOK_SCRIPT = `
(function () {
    try {
        var state = window.__aiTypeShopeeOfferState || {
            offersMap: {},
            dirtyKeys: {},
            captureCount: 0,
            shopCaptureCount: 0,
            lastCaptureTs: 0,
            totalCount: 0,
            pageSize: 20,
            hasMore: null,
            lastApiUrl: '',
            lastListApi: null,
            lastProductListApi: null,
            lastShopProductApi: null,
            lastShopListApi: null,
            workingShopProductEndpoint: null,
            workingShopListEndpoint: null,
            capturedCategories: {},
            capturedShops: {}
        };
        if (!state.dirtyKeys) state.dirtyKeys = {};
        if (!state.pageSize) state.pageSize = 20;
        if (!state.shopCaptureCount) state.shopCaptureCount = 0;
        if (!state.capturedCategories) state.capturedCategories = {};
        if (!state.capturedShops) state.capturedShops = {};
        window.__aiTypeShopeeOfferState = state;

        function scalePrice(v) {
            if (v === null || v === undefined || v === '') return 0;
            var n = typeof v === 'number' ? v : Number(String(v).replace(/[^\\d.-]/g, ''));
            if (!isFinite(n) || n <= 0) return 0;
            if (n >= 100000000) return Math.round(n / 100000);
            return Math.round(n);
        }

        function scaleRate(v) {
            if (v === null || v === undefined || v === '') return 0;
            var s = String(v).trim();
            if (s.endsWith('%')) {
                var p = parseFloat(s.replace('%', '').replace(',', '.'));
                return isFinite(p) && p > 0 ? Number(p.toFixed(2)) : 0;
            }
            var n = Number(s.replace(',', '.'));
            if (!isFinite(n) || n <= 0) return 0;
            if (n > 100000) return Number((n / 100000).toFixed(2));
            if (n >= 100) return Number((n / 1000).toFixed(2));
            if (n > 0 && n < 1) return Number((n * 100).toFixed(2));
            return Number(n.toFixed(2));
        }

        function isRealAffiliateUrl(raw) {
            var s = String(raw || '').trim().toLowerCase();
            if (!s || !(s.startsWith('http://') || s.startsWith('https://'))) return false;
            return (
                s.includes('s.shopee.vn/') ||
                s.includes('shope.ee/') ||
                s.includes('shp.ee/') ||
                s.includes('utm_source=an_') ||
                s.includes('utm_medium=affiliates') ||
                s.includes('mmp_pid=an_')
            );
        }

        function buildImgUrl(img) {
            if (!img) return '';
            var s = String(img).trim();
            if (!s) return '';
            if (s.startsWith('http://') || s.startsWith('https://')) return s;
            if (s.startsWith('//')) return 'https:' + s;
            while (s.charAt(0) === "/") s = s.slice(1);
            return "https://down-vn.img.susercontent.com/file/" + s;
        }

        function normalizeRawOffer(entry, sourceUrl, parentShop) {
            if (!entry || typeof entry !== 'object') return null;
            var card = entry.batch_item_for_item_card_full || entry.item_basic || entry.item_card || entry.product || null;

            var itemId = String(
                entry.item_id || entry.itemId || entry.itemid || entry.productId ||
                (card && (card.itemid || card.item_id || card.itemId)) || ''
            ).trim();
            var shopId = String(
                entry.shop_id || entry.shopId || entry.shopid ||
                (card && (card.shopid || card.shop_id || card.shopId)) ||
                (parentShop && (parentShop.shop_id || parentShop.id)) || ''
            ).trim();
            var productName = String(
                entry.product_name || entry.productName || entry.item_name || entry.name || entry.title ||
                (card && (card.name || card.title || card.product_name)) || ''
            ).trim();

            if (!itemId || !productName) return null;

            var hasProductSignal = !!(
                entry.commission_rate !== undefined ||
                entry.commissionRate !== undefined ||
                entry.seller_commission_rate !== undefined ||
                entry.sellerCommissionRate !== undefined ||
                entry.extra_commission_rate !== undefined ||
                entry.default_commission_rate !== undefined ||
                entry.commission !== undefined ||
                entry.max_commission !== undefined ||
                entry.offer_link || entry.offerLink || entry.long_link || entry.product_link || entry.productLink ||
                card ||
                (parentShop && (parentShop.shop_id || parentShop.id) && (entry.price !== undefined || entry.price_min !== undefined || entry.image || entry.image_url || entry.imageUrl))
            );
            if (!hasProductSignal) return null;

            var rawPrice = entry.price ?? entry.price_min ?? entry.priceMin ?? (card && (card.price ?? card.price_min));
            var rawPriceMin = entry.price_min ?? entry.priceMin ?? (card && card.price_min) ?? rawPrice;
            var rawPriceMax = entry.price_max ?? entry.priceMax ?? (card && card.price_max) ?? rawPrice;
            var rawOrigPrice = entry.original_price ?? entry.originalPrice ?? entry.price_before_discount ?? (card && (card.price_before_discount || card.price_min_before_discount)) ?? 0;

            var price = scalePrice(rawPrice);
            var priceMin = scalePrice(rawPriceMin) || price;
            var priceMax = scalePrice(rawPriceMax) || price;
            var originalPrice = scalePrice(rawOrigPrice);

            // Shopee Affiliate REST v3 trả default_commission_rate là TỔNG hoa hồng (Shopee gốc + Seller Extra),
            // còn shopee_commission_rate (GraphQL/v2) mới là phần Shopee riêng -> tuyệt đối không cộng seller + default!
            var hasOwnSellerField = (
                entry.seller_commission_rate !== undefined ||
                entry.sellerCommissionRate !== undefined ||
                entry.extra_commission_rate !== undefined ||
                entry.seller_rate !== undefined
            );
            var hasOwnProductField = (
                entry.product_commission_rate !== undefined ||
                entry.productCommissionRate !== undefined ||
                entry.shop_commission_rate !== undefined ||
                entry.product_rate !== undefined
            );
            var rawExplicitTotal = entry.commission_rate ?? entry.commissionRate ?? entry.max_commission_rate ?? entry.maxCommissionRate;
            var explicitTotal = scaleRate(rawExplicitTotal ?? 0);
            var defaultTotalRate = scaleRate(entry.default_commission_rate ?? entry.defaultCommissionRate ?? 0);
            var explicitShopeeRate = scaleRate(entry.shopee_commission_rate ?? entry.shopeeCommissionRate ?? entry.shopee_rate ?? 0);
            var ownSellerRate = scaleRate(entry.seller_commission_rate ?? entry.sellerCommissionRate ?? entry.extra_commission_rate ?? entry.seller_rate ?? 0);
            var productRate = hasOwnProductField
                ? scaleRate(entry.product_commission_rate ?? entry.productCommissionRate ?? entry.shop_commission_rate ?? entry.product_rate ?? 0)
                : 0;
            var hasOwnCommissionData = hasOwnSellerField || hasOwnProductField || rawExplicitTotal !== undefined || defaultTotalRate > 0 || explicitShopeeRate > 0;
            var parentMatchesShop = !!(parentShop && (!shopId || !parentShop.shop_id || String(parentShop.shop_id) === String(shopId)));
            var parentRate = parentMatchesShop ? scaleRate(parentShop.seller_commission_rate ?? parentShop.extra_commission_rate ?? 0) : 0;

            var sellerRate = hasOwnSellerField
                ? (ownSellerRate || productRate)
                : (productRate || (!hasOwnCommissionData ? parentRate : 0));
            var exclusiveRate = scaleRate(entry.exclusive_rate ?? entry.exclusiveCommissionRate ?? entry.exclusive_commission_rate ?? 0);
            var isExclusive = Boolean(entry.is_exclusive || entry.isExclusive || exclusiveRate > 0 || (typeof entry.campaign_name === "string" && /độc quyền|exclusive/i.test(entry.campaign_name)));
            if (isExclusive && !exclusiveRate && sellerRate > 0) {
                exclusiveRate = sellerRate;
            }

            var shopeeRate = 0;
            var totalRate = 0;
            if (explicitShopeeRate > 0) {
                totalRate = explicitTotal || defaultTotalRate || Number((sellerRate + explicitShopeeRate).toFixed(2));
                if (sellerRate > 0 && explicitShopeeRate >= totalRate && totalRate > sellerRate) {
                    shopeeRate = Number((totalRate - sellerRate).toFixed(2));
                } else {
                    shopeeRate = explicitShopeeRate;
                }
            } else if (defaultTotalRate > 0) {
                if (sellerRate > 0 && defaultTotalRate < sellerRate) {
                    // Trường hợp đặc biệt API trả default là phần Shopee gốc riêng nhỏ hơn sellerRate
                    shopeeRate = defaultTotalRate;
                    totalRate = explicitTotal || Number((sellerRate + defaultTotalRate).toFixed(2));
                } else {
                    totalRate = explicitTotal && explicitTotal >= defaultTotalRate ? explicitTotal : defaultTotalRate;
                    shopeeRate = sellerRate > 0
                        ? Math.max(0, Number((totalRate - sellerRate).toFixed(2)))
                        : totalRate;
                }
            } else if (explicitTotal > 0) {
                totalRate = explicitTotal;
                shopeeRate = sellerRate > 0 && totalRate >= sellerRate
                    ? Number((totalRate - sellerRate).toFixed(2))
                    : 0;
            } else {
                totalRate = exclusiveRate > 0 ? exclusiveRate : sellerRate;
                shopeeRate = 0;
            }

            // Chẩn đoán nhanh 1 mẫu bất thường (ví dụ seller > default) mà không in dữ liệu nhạy cảm
            if (defaultTotalRate > 0 && sellerRate > defaultTotalRate && !state._loggedRateAnomaly) {
                state._loggedRateAnomaly = true;
                try {
                    console.warn('[ShopeeOfferRateAnomaly]', {
                        item_id: itemId,
                        shop_id: shopId,
                        seller_commission_rate: entry.seller_commission_rate,
                        default_commission_rate: entry.default_commission_rate,
                        shopee_commission_rate: entry.shopee_commission_rate,
                        commission_rate: entry.commission_rate,
                        commission: entry.commission,
                        max_commission: entry.max_commission,
                        src: String(sourceUrl || '').slice(0, 120)
                    });
                } catch (_) {}
            }

            var rawCommAmt = entry.commission_amount ?? entry.commissionAmount ?? entry.max_commission ?? entry.commission ?? 0;
            var commAmt = scalePrice(rawCommAmt);
            if (!commAmt && price > 0 && totalRate > 0) {
                commAmt = Math.round((price * totalRate) / 100);
            }

            var salesRaw = entry.sales ?? entry.sold ?? entry.soldCount ?? entry.historical_sold ?? (card && (card.historical_sold ?? card.sold)) ?? 0;
            var sales = Math.max(0, Math.round(Number(salesRaw) || 0));

            var ratingRaw = entry.rating_star ?? entry.ratingStar ?? (card && card.item_rating && card.item_rating.rating_star) ?? (card && card.rating_star) ?? 0;
            var ratingStar = Number((Number(ratingRaw) || 0).toFixed(2));

            var imgRaw = entry.image_url || entry.imageUrl || entry.image ||
                (card && (card.image || (Array.isArray(card.images) && card.images[0]))) || '';
            var imageUrl = buildImgUrl(imgRaw);

            var imgSet = {};
            var allImages = [];
            function pushImgCandidate(rawVal) {
                var u = buildImgUrl(rawVal);
                if (!u) return;
                var cleanU = u.split('@')[0].split('?')[0].replace(/_tn(?=\\.[a-z0-9]+$|$)/i, '');
                if (!imgSet[cleanU]) {
                    imgSet[cleanU] = true;
                    allImages.push(cleanU);
                }
            }
            pushImgCandidate(imageUrl);
            var imgArrays = [
                entry.images,
                entry.image_list,
                entry.product_images,
                entry.item_images,
                card && card.images,
                card && card.image_list
            ];
            for (var ia = 0; ia < imgArrays.length; ia++) {
                var arr = imgArrays[ia];
                if (Array.isArray(arr)) {
                    for (var ib = 0; ib < arr.length; ib++) {
                        pushImgCandidate(arr[ib]);
                    }
                }
            }
            var tierVars = (card && card.tier_variations) || entry.tier_variations;
            if (Array.isArray(tierVars)) {
                for (var tv = 0; tv < tierVars.length; tv++) {
                    var tImgs = tierVars[tv] && tierVars[tv].images;
                    if (Array.isArray(tImgs)) {
                        for (var ti = 0; ti < tImgs.length; ti++) {
                            pushImgCandidate(tImgs[ti]);
                        }
                    }
                }
            }
            if (!imageUrl && allImages.length > 0) {
                imageUrl = allImages[0];
            }

            var videoUrls = [];
            var rawVideoUrl = String(
                entry.video_url || entry.videoUrl || entry.video ||
                (card && (card.video_url || card.videoUrl || card.video)) || ''
            ).trim();
            function pushVideoCandidate(v) {
                if (!v) return;
                var sv = typeof v === "string" ? v : (v.url || (v.default_format && v.default_format.url) || "");
                sv = String(sv || "").trim();
                if (sv && (sv.startsWith("http://") || sv.startsWith("https://")) && !videoUrls.includes(sv)) {
                    videoUrls.push(sv);
                }
            }
            pushVideoCandidate(rawVideoUrl);
            var videoArrays = [
                entry.video_urls, entry.videoUrls, entry.videos, entry.video_info_list,
                card && card.video_urls, card && card.videos, card && card.video_info_list
            ];
            for (var va = 0; va < videoArrays.length; va++) {
                var varr = videoArrays[va];
                if (Array.isArray(varr)) {
                    for (var vb = 0; vb < varr.length; vb++) pushVideoCandidate(varr[vb]);
                }
            }
            var videoUrl = videoUrls.length > 0 ? videoUrls[0] : "";

            var productLink = String(entry.product_link || entry.productLink || entry.long_link || entry.longLink || '').trim();
            if (!productLink && shopId && itemId) {
                productLink = 'https://shopee.vn/product/' + shopId + '/' + itemId;
            }
            var rawShortLink = String(entry.short_link || entry.shortLink || entry.custom_link || entry.customLink || '').trim();
            var rawOfferLink = String(entry.offer_link || entry.offerLink || entry.affiliate_link || entry.affiliateLink || entry.product_offer_link || '').trim();
            var shortLink = isRealAffiliateUrl(rawShortLink) ? rawShortLink : (isRealAffiliateUrl(rawOfferLink) ? rawOfferLink : '');
            var offerLink = shortLink || (isRealAffiliateUrl(rawOfferLink) ? rawOfferLink : '');

            var shopName = String(
                entry.shop_name || entry.shopName || entry.brand_name || entry.brandName ||
                (card && (card.shop_name || card.shopName)) ||
                (parentShop && (parentShop.shop_name || parentShop.name)) || ''
            ).replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim();
            var catId = String(
                entry.category_id || entry.categoryId || entry.catid ||
                (Array.isArray(entry.productCatIds) && entry.productCatIds[0]) ||
                (card && card.catid) ||
                (parentShop && parentShop.categoryId) || ''
            ).trim();
            var shopeeCatLookup = {
                '100001': 'Sức khỏe', '100009': 'Phụ kiện & Trang sức', '100010': 'Thiết bị điện gia dụng',
                '100011': 'Thời trang nam', '100012': 'Giày dép nam', '100013': 'Điện thoại & Phụ kiện',
                '100015': 'Balo & Túi ví nam', '100016': 'Túi ví nữ', '100017': 'Thời trang nữ',
                '100532': 'Giày dép nữ', '100533': 'Đồng hồ', '100534': 'Ô tô & Xe máy',
                '100535': 'Thiết bị điện tử', '100629': 'Bách hóa online', '100630': 'Sắc đẹp',
                '100631': 'Chăm sóc thú cưng', '100632': 'Mẹ & Bé', '100633': 'Thời trang trẻ em',
                '100634': 'Gaming & Console', '100635': 'Máy ảnh & Máy quay phim', '100636': 'Nhà cửa & Đời sống',
                '100637': 'Thể thao & Du lịch', '100638': 'Văn phòng phẩm', '100639': 'Đồ chơi',
                '100640': 'Ô tô & Xe máy', '100641': 'Ô tô & Xe máy', '100642': 'Nhà cửa & Đời sống',
                '100643': 'Nhà sách online', '100644': 'Máy tính & Laptop', '102187': 'Ô tô & Xe máy'
            };
            var catName = String(entry.category_name || entry.categoryName || (parentShop && parentShop.categoryName) || '').trim() ||
                (catId && (state.capturedCategories && state.capturedCategories[catId] || shopeeCatLookup[catId]) || '');
            var offerId = String(entry.offer_id || entry.offerId || (parentShop && parentShop.offerId) || '').trim();
            var srcLower = String(sourceUrl || location.href || '').toLowerCase();
            var pageLower = String(location.href || '').toLowerCase();
            var isXtraSource = (
                srcLower.includes('/brand_offer') ||
                srcLower.includes('/shop_offer') ||
                srcLower.includes('/extra_offer') ||
                srcLower.includes('/xtra') ||
                srcLower.includes('list_type=4') ||
                srcLower.includes('list_type=5') ||
                pageLower.includes('/brand_offer') ||
                pageLower.includes('/shop_offer') ||
                pageLower.includes('/extra_offer') ||
                pageLower.includes('/xtra')
            );
            var defaultOfferType = isXtraSource ? 'commission_xtra' : 'product_offer';
            var offerType = String(entry.offer_type || entry.offerType || defaultOfferType).trim();

            var key = shopId ? ('offer_' + shopId + '_' + itemId) : ('offer_' + itemId);
            return {
                _id: key,
                id: key,
                item_id: itemId,
                shop_id: shopId,
                product_name: productName,
                shop_name: shopName,
                price: price,
                price_min: priceMin,
                price_max: priceMax,
                original_price: originalPrice,
                commission_rate: totalRate,
                commission_amount: commAmt,
                seller_commission_rate: sellerRate,
                shopee_commission_rate: shopeeRate,
                extra_commission_rate: sellerRate,
                product_commission_rate: productRate,
                is_exclusive: isExclusive,
                exclusive_rate: exclusiveRate,
                exclusive_commission_amount: exclusiveRate > 0 && price > 0 ? Math.round((price * exclusiveRate) / 100) : (isExclusive ? commAmt : 0),
                video_url: videoUrl,
                video_urls: videoUrls,
                sales: sales,
                rating_star: ratingStar,
                image_url: imageUrl,
                images: allImages.slice(0, 30),
                product_link: productLink,
                offer_link: offerLink,
                short_link: shortLink,
                category_id: catId,
                category_name: catName,
                offer_id: offerId,
                offer_type: offerType,
                period_start_time: Math.max(0, Math.round(Number(entry.period_start_time ?? entry.periodStartTime) || 0)),
                period_end_time: Math.max(0, Math.round(Number(entry.period_end_time ?? entry.periodEndTime) || 0)),
                source_url: sourceUrl || location.href
            };
        }

        function mergeIntoMap(item) {
            if (!item || !item.id) return false;
            var prev = state.offersMap[item.id];
            if (!prev) {
                state.offersMap[item.id] = item;
                state.dirtyKeys[item.id] = true;
                return true;
            }
            var mergedImgSet = {};
            var mergedImages = [];
            var combinedImgs = [].concat(
                Array.isArray(prev.images) ? prev.images : [],
                Array.isArray(item.images) ? item.images : [],
                item.image_url ? [item.image_url] : [],
                prev.image_url ? [prev.image_url] : []
            );
            for (var mi = 0; mi < combinedImgs.length; mi++) {
                var mu = String(combinedImgs[mi] || '').trim();
                if (mu && !mergedImgSet[mu]) {
                    mergedImgSet[mu] = true;
                    mergedImages.push(mu);
                }
            }
            var next = {
                ...prev,
                ...item,
                product_name: item.product_name || prev.product_name,
                shop_name: item.shop_name || prev.shop_name,
                price: item.price > 0 ? item.price : prev.price,
                price_min: item.price_min > 0 ? item.price_min : prev.price_min,
                price_max: item.price_max > 0 ? item.price_max : prev.price_max,
                original_price: item.original_price > 0 ? item.original_price : prev.original_price,
                commission_rate: item.commission_rate > 0 ? item.commission_rate : prev.commission_rate,
                commission_amount: item.commission_amount > 0 ? item.commission_amount : prev.commission_amount,
                seller_commission_rate: item.commission_rate > 0 ? item.seller_commission_rate : (item.seller_commission_rate > 0 ? item.seller_commission_rate : prev.seller_commission_rate),
                shopee_commission_rate: item.commission_rate > 0 ? item.shopee_commission_rate : (item.shopee_commission_rate > 0 ? item.shopee_commission_rate : prev.shopee_commission_rate),
                extra_commission_rate: item.commission_rate > 0 ? item.extra_commission_rate : (item.extra_commission_rate > 0 ? item.extra_commission_rate : prev.extra_commission_rate),
                product_commission_rate: item.commission_rate > 0 ? item.product_commission_rate : (item.product_commission_rate > 0 ? item.product_commission_rate : prev.product_commission_rate),
                is_exclusive: item.is_exclusive !== undefined ? item.is_exclusive : prev.is_exclusive,
                exclusive_rate: item.exclusive_rate > 0 ? item.exclusive_rate : prev.exclusive_rate,
                exclusive_commission_amount: item.exclusive_commission_amount > 0 ? item.exclusive_commission_amount : prev.exclusive_commission_amount,
                video_url: item.video_url || prev.video_url || "",
                video_urls: (item.video_urls && item.video_urls.length > 0) ? item.video_urls : (prev.video_urls || []),
                sales: item.sales > 0 ? item.sales : prev.sales,
                rating_star: item.rating_star > 0 ? item.rating_star : prev.rating_star,
                image_url: item.image_url || prev.image_url,
                images: mergedImages.slice(0, 30),
                product_link: item.product_link || prev.product_link,
                offer_link: isRealAffiliateUrl(item.offer_link) ? item.offer_link : (isRealAffiliateUrl(prev.offer_link) ? prev.offer_link : ''),
                short_link: isRealAffiliateUrl(item.short_link) ? item.short_link : (isRealAffiliateUrl(prev.short_link) ? prev.short_link : '')
            };
            var changed = (
                next.price !== prev.price ||
                next.commission_rate !== prev.commission_rate ||
                next.commission_amount !== prev.commission_amount ||
                next.offer_link !== prev.offer_link ||
                next.image_url !== prev.image_url ||
                next.shop_name !== prev.shop_name ||
                (next.images ? next.images.length : 0) !== (prev.images ? prev.images.length : 0)
            );
            state.offersMap[item.id] = next;
            if (changed) state.dirtyKeys[item.id] = true;
            return changed;
        }

        function scanJsonForCategories(payload, depth) {
            if (!payload || typeof payload !== 'object' || depth > 5) return;
            if (Array.isArray(payload)) {
                for (var i = 0; i < payload.length; i++) {
                    var el = payload[i];
                    if (el && typeof el === 'object' && !Array.isArray(el)) {
                        var cid = String(
                            el.cat_id ?? el.catId ?? el.category_id ?? el.categoryId ?? el.group_id ?? ''
                        ).trim();
                        var cname = String(
                            el.cat_name ?? el.catName ?? el.category_name ?? el.categoryName ??
                            el.display_name ?? el.displayName ?? el.name ?? el.label ?? ''
                        ).trim();
                        if (
                            cid &&
                            /^\\d{3,12}$/.test(cid) &&
                            cname &&
                            cname.length >= 2 &&
                            cname.length <= 60 &&
                            !el.item_id &&
                            !el.itemId &&
                            !el.itemid &&
                            !el.price
                        ) {
                            state.capturedCategories[cid] = cname;
                        }
                    }
                    if (depth < 4) scanJsonForCategories(el, depth + 1);
                }
                return;
            }
            var keys = Object.keys(payload);
            for (var k = 0; k < keys.length; k++) {
                var keyLower = keys[k].toLowerCase();
                var val = payload[keys[k]];
                if (!val || typeof val !== 'object') continue;
                if (
                    keyLower.includes('cat') ||
                    keyLower.includes('filter') ||
                    keyLower.includes('tag') ||
                    keyLower.includes('group') ||
                    keyLower === 'data' ||
                    keyLower === 'list' ||
                    depth < 2
                ) {
                    scanJsonForCategories(val, depth + 1);
                }
            }
        }

        function extractShopFromNode(node) {
            if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
            var sId = String(node.shop_id ?? node.shopId ?? node.shopid ?? '').trim();
            var offerId = String(node.offer_id ?? node.offerId ?? node.brand_offer_id ?? node.brandOfferId ?? '').trim();
            if ((!sId || !/^\\d{3,14}$/.test(sId)) && (!offerId || !/^\\d{3,14}$/.test(offerId))) return null;
            var keyId = (sId && /^\\d{3,14}$/.test(sId)) ? sId : offerId;
            var hasItemId = !!(node.item_id || node.itemId || node.itemid || node.productId);
            var sName = String(
                node.shop_name ?? node.shopName ?? node.brand_name ?? node.brandName ??
                (!hasItemId ? (node.offer_name ?? node.offerName ?? node.title ?? node.name) : '') ?? ''
            ).replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim();
            if (!sName || sName.length < 2 || sName.length > 120) return null;
            var rawSellerRate = node.seller_commission_rate ?? node.sellerCommissionRate ?? node.extra_commission_rate ?? 0;
            var rawRate = rawSellerRate || node.max_commission_rate || node.maxCommissionRate || node.commission_rate || node.commissionRate || 0;
            var rate = scaleRate(rawRate);
            var sellerOnlyRate = scaleRate(rawSellerRate);
            var catId = String(node.category_id ?? node.categoryId ?? node.cat_id ?? node.catid ?? '').trim();
            var catName = String(node.category_name ?? node.categoryName ?? '').trim();
            var offerLink = String(node.offer_link ?? node.offerLink ?? node.short_link ?? node.shortLink ?? '').trim();
            var trace = String(node.trace ?? node.trace_id ?? node.traceId ?? '').trim();
            var rawDetail = String(node.detail_url ?? node.detailUrl ?? node.brand_offer_url ?? node.brandOfferUrl ?? node.shop_offer_url ?? node.shopOfferUrl ?? '').trim();
            var detailUrl = '';
            if (rawDetail && /\\/offer\\/(?:brand_offer|shop_offer)\\/\\d+/i.test(rawDetail)) {
                detailUrl = rawDetail.startsWith('http') ? rawDetail : ('https://affiliate.shopee.vn' + (rawDetail.startsWith('/') ? '' : '/') + rawDetail);
            } else if (!trace && rawDetail && rawDetail.includes('trace=')) {
                try { trace = new URL(rawDetail, 'https://affiliate.shopee.vn').searchParams.get('trace') || ''; } catch (_) {}
            }
            if (!detailUrl && offerId && /^\\d{3,14}$/.test(offerId) && String(location.pathname || '').toLowerCase().includes('/brand_offer')) {
                detailUrl = 'https://affiliate.shopee.vn/offer/brand_offer/' + offerId + (trace ? ('?trace=' + encodeURIComponent(trace)) : '');
            }

            if (!state.capturedShops) state.capturedShops = {};
            var prev = state.capturedShops[keyId];
            var isNew = !prev;
            var bestDetail = detailUrl && detailUrl.includes('trace=')
                ? detailUrl
                : ((prev && prev.detailUrl && prev.detailUrl.includes('trace=')) ? prev.detailUrl : (detailUrl || (prev && prev.detailUrl) || ''));
            state.capturedShops[keyId] = {
                id: keyId,
                shopId: (sId && /^\\d{3,14}$/.test(sId)) ? sId : ((prev && prev.shopId) || ''),
                name: sName || (prev && prev.name) || '',
                rate: rate > 0 ? rate : ((prev && prev.rate) || 0),
                sellerRate: sellerOnlyRate > 0 ? sellerOnlyRate : ((prev && prev.sellerRate) || 0),
                offerId: offerId || (prev && prev.offerId) || '',
                categoryId: catId || (prev && prev.categoryId) || '',
                categoryName: catName || (prev && prev.categoryName) || '',
                offerLink: offerLink || (prev && prev.offerLink) || '',
                trace: trace || (prev && prev.trace) || '',
                detailUrl: bestDetail
            };
            if (isNew) {
                state.shopCaptureCount = (state.shopCaptureCount || 0) + 1;
            }
            state._scanShopsSeen = (state._scanShopsSeen || 0) + 1;
            return {
                shop_id: state.capturedShops[keyId].shopId || keyId,
                shop_name: state.capturedShops[keyId].name,
                seller_commission_rate: state.capturedShops[keyId].sellerRate || 0,
                extra_commission_rate: state.capturedShops[keyId].sellerRate || 0,
                offerId: state.capturedShops[keyId].offerId,
                categoryId: state.capturedShops[keyId].categoryId,
                categoryName: state.capturedShops[keyId].categoryName,
                trace: state.capturedShops[keyId].trace,
                detailUrl: state.capturedShops[keyId].detailUrl,
                isNew: isNew
            };
        }

        function scanJsonForOffers(payload, apiUrl, depth, parentShop) {
            if (!payload || typeof payload !== 'object' || depth > 7) return 0;
            if (depth === 0) {
                try { scanJsonForCategories(payload, 0); } catch (_) {}
            }
            var found = 0;

            // Nếu payload hiện tại là một Shop / Thương hiệu (đặc biệt trong Commissions XTRA / Shop Offer)
            var currentShopContext = parentShop || null;
            if (!Array.isArray(payload)) {
                var extracted = extractShopFromNode(payload);
                if (extracted) {
                    currentShopContext = extracted;
                }
            }

            if (Array.isArray(payload)) {
                var arrFound = 0;
                for (var i = 0; i < payload.length; i++) {
                    var el = payload[i];
                    var elShopContext = currentShopContext;
                    if (el && typeof el === 'object' && !Array.isArray(el)) {
                        var elExtracted = extractShopFromNode(el);
                        if (elExtracted) {
                            elShopContext = elExtracted;
                        }
                    }
                    var norm = normalizeRawOffer(el, apiUrl || location.href, elShopContext);
                    if (norm) {
                        mergeIntoMap(norm);
                        arrFound++;
                    } else if (el && typeof el === 'object' && depth < 5) {
                        found += scanJsonForOffers(el, apiUrl, depth + 1, elShopContext);
                    }
                }
                if (arrFound > 0) {
                    if (arrFound >= 8) state.pageSize = arrFound;
                    found += arrFound;
                }
                return found;
            }

            if (typeof payload.total_count === 'number' && payload.total_count > 0) {
                state.totalCount = payload.total_count;
            } else if (typeof payload.totalCount === 'number' && payload.totalCount > 0) {
                state.totalCount = payload.totalCount;
            } else if (typeof payload.total === 'number' && payload.total > 20) {
                state.totalCount = payload.total;
            }
            if (typeof payload.has_more === 'boolean') state.hasMore = payload.has_more;
            if (typeof payload.hasNextPage === 'boolean') state.hasMore = payload.hasNextPage;

            var keys = Object.keys(payload);
            for (var k = 0; k < keys.length; k++) {
                var val = payload[keys[k]];
                if (val && typeof val === 'object') {
                    found += scanJsonForOffers(val, apiUrl, depth + 1, currentShopContext);
                }
            }
            return found;
        }

        /**
         * Bộ tìm thanh phân trang đa tầng (hỗ trợ Ant Design, Shopee SSC, custom pager & nhận diện cấu trúc số trang 1, 2, 3...)
         */
        function isVisibleEl(el) {
            if (!el) return false;
            try {
                var rect = el.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return false;
                var st = window.getComputedStyle(el);
                return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
            } catch (_) {
                return true;
            }
        }

        function isDisabledEl(el) {
            if (!el) return true;
            try {
                if (el.disabled) return true;
                if (el.getAttribute('aria-disabled') === 'true') return true;
                var cls = String(el.className || '').toLowerCase();
                if (cls.includes('disabled') || cls.includes('ban') || cls.includes('inactive-btn')) return true;
                var parent = el.closest && el.closest('[aria-disabled="true"], [class*="disabled" i]');
                if (parent && parent !== document.body && parent !== document.documentElement) {
                    var pCls = String(parent.className || '').toLowerCase();
                    if (pCls.includes('next') || pCls.includes('page') || pCls.includes('btn') || pCls.includes('item')) {
                        return true;
                    }
                }
                var st = window.getComputedStyle(el);
                if (st.pointerEvents === 'none' || st.cursor === 'not-allowed') return true;
            } catch (_) {}
            return false;
        }

        function findPaginationInfo() {
            var container = null;
            var knownContainers = document.querySelectorAll(
                '.ant-pagination, .ssc-pagination, .shopee-page-controller, .page-container, [class*="pagination" i], [class*="pager" i], nav[aria-label*="pagination" i]'
            );

            // Chọn container phân trang đang hiển thị và có chứa ít nhất 2 số trang hoặc nút Next
            for (var i = 0; i < knownContainers.length; i++) {
                var c = knownContainers[i];
                if (!isVisibleEl(c)) continue;
                var nums = Array.from(c.querySelectorAll('li, button, a, span')).filter(function (el) {
                    return el.children.length === 0 && /^\\d{1,4}$/.test((el.textContent || '').trim()) && isVisibleEl(el);
                });
                if (nums.length >= 2) {
                    container = c;
                    break;
                }
            }

            // Fallback nhận diện cấu trúc: tìm bất kỳ khung nào chứa đồng thời các nút số "1" và "2" nằm cùng hàng ngang
            if (!container) {
                var allCandidates = Array.from(document.querySelectorAll('li, button, a, span, div')).filter(function (el) {
                    if (el.children.length > 1) return false;
                    var t = (el.textContent || '').trim();
                    return t === '1' || t === '2';
                });
                var ones = allCandidates.filter(function (el) { return (el.textContent || '').trim() === '1' && isVisibleEl(el); });
                var twos = allCandidates.filter(function (el) { return (el.textContent || '').trim() === '2' && isVisibleEl(el); });
                for (var oi = 0; oi < ones.length && !container; oi++) {
                    var r1 = ones[oi].getBoundingClientRect();
                    for (var ti = 0; ti < twos.length; ti++) {
                        var r2 = twos[ti].getBoundingClientRect();
                        if (Math.abs(r1.top - r2.top) < 28 && r2.left > r1.left && (r2.left - r1.left) < 160) {
                            var anc = ones[oi].parentElement;
                            for (var up = 0; up < 5 && anc; up++) {
                                if (anc.contains(twos[ti]) && anc.getBoundingClientRect().height < 140) {
                                    container = anc;
                                    break;
                                }
                                anc = anc.parentElement;
                            }
                            if (container) break;
                        }
                    }
                }
            }

            var currentPage = 0;
            var totalPages = 0;
            var pageElements = [];

            if (container) {
                var rawNodes = Array.from(container.querySelectorAll('li, button, a, span, div'));
                var seenNum = {};
                for (var ri = 0; ri < rawNodes.length; ri++) {
                    var el = rawNodes[ri];
                    if (!isVisibleEl(el)) continue;
                    // Chỉ lấy phần tử lá hoặc li bọc 1 nút số
                    if (el.children.length > 1) continue;
                    var txt = (el.textContent || '').trim();
                    if (!/^\\d{1,4}$/.test(txt)) continue;
                    var num = parseInt(txt, 10);
                    if (!isFinite(num) || num <= 0) continue;
                    if (num > totalPages) totalPages = num;
                    if (!seenNum[num]) {
                        seenNum[num] = el;
                        pageElements.push({ num: num, el: el });
                    }
                    // Nhận diện trang đang active
                    var cls = String(el.className || '').toLowerCase();
                    var pCls = el.parentElement ? String(el.parentElement.className || '').toLowerCase() : '';
                    if (
                        cls.includes('active') || cls.includes('current') || cls.includes('selected') ||
                        pCls.includes('active') || pCls.includes('current') || pCls.includes('selected') ||
                        el.getAttribute('aria-current') === 'page' ||
                        (el.parentElement && el.parentElement.getAttribute('aria-current') === 'page')
                    ) {
                        currentPage = num;
                    }
                }

                // Nếu không có class active -> phát hiện bằng màu nền/màu chữ khác biệt (ví dụ cam Shopee #ee4d2d)
                if (!currentPage && pageElements.length >= 2) {
                    var bgCounts = {};
                    pageElements.forEach(function (p) {
                        var st = window.getComputedStyle(p.el);
                        var sig = st.backgroundColor + '|' + st.color + '|' + st.borderColor;
                        p.sig = sig;
                        bgCounts[sig] = (bgCounts[sig] || 0) + 1;
                    });
                    var uniqueHighlighted = pageElements.find(function (p) { return bgCounts[p.sig] === 1; });
                    if (uniqueHighlighted) currentPage = uniqueHighlighted.num;
                }
            }

            // Đọc thêm tổng số trang từ chữ "1/50" hoặc "Trang 1 / 50" nếu có
            if (container) {
                var cText = (container.innerText || '').trim();
                var slashMatch = cText.match(/(\\d+)\\s*\\/\\s*(\\d+)/);
                if (slashMatch) {
                    var a = parseInt(slashMatch[1], 10);
                    var b = parseInt(slashMatch[2], 10);
                    if (isFinite(a) && a > 0 && !currentPage) currentPage = a;
                    if (isFinite(b) && b > totalPages) totalPages = b;
                }
            }

            if (!totalPages && state.totalCount > 0) {
                totalPages = Math.ceil(state.totalCount / (state.pageSize || 20));
            }
            if (!currentPage) currentPage = 1;

            // Tìm nút Next theo nhiều chiến lược
            var nextBtn = null;
            var scope = container || document;
            var explicitSelectors = [
                'li.ant-pagination-next button',
                'li.ant-pagination-next',
                '.ant-pagination-next',
                '.page-item.page-next',
                '.page-next',
                '.ssc-pagination-next',
                '.shopee-icon-button--right',
                'button[aria-label*="next" i]',
                'a[aria-label*="next" i]',
                '[title*="next" i]',
                '[title*="trang sau" i]',
                '[title*="tiếp" i]',
                '[class*="pagination" i] [class*="next" i]',
                '[class*="pager" i] [class*="next" i]'
            ];
            for (var si = 0; si < explicitSelectors.length; si++) {
                var cand = scope.querySelector(explicitSelectors[si]);
                if (cand && isVisibleEl(cand)) {
                    nextBtn = cand;
                    break;
                }
            }

            // Fallback tìm nút mũi tên > nằm bên phải số trang lớn nhất trong container
            if (!nextBtn && container && pageElements.length > 0) {
                var maxRight = 0;
                pageElements.forEach(function (p) {
                    var r = p.el.getBoundingClientRect();
                    if (r.right > maxRight) maxRight = r.right;
                });
                var clickables = Array.from(container.querySelectorAll('button, li, a, span')).filter(function (el) {
                    if (!isVisibleEl(el)) return false;
                    var r = el.getBoundingClientRect();
                    if (r.left < maxRight - 4) return false;
                    var t = (el.textContent || '').trim();
                    if (/^\\d+$/.test(t)) return false;
                    if (t === '>' || t === '›' || t === '»' || el.querySelector('svg, i')) {
                        return r.width <= 80 && r.height <= 60;
                    }
                    return false;
                });
                clickables.sort(function (a, b) {
                    return a.getBoundingClientRect().left - b.getBoundingClientRect().left;
                });
                if (clickables.length > 0) {
                    nextBtn = clickables[0];
                }
            }

            var nextBtnEnabled = !!(nextBtn && !isDisabledEl(nextBtn));
            var targetNextNum = currentPage + 1;
            var numericNextEl = pageElements.find(function (p) { return p.num === targetNextNum; });
            var quickJumpInput = container ? container.querySelector('input[type="text"], input[type="number"], input:not([type])') : null;
            var hasMoreByTotal = totalPages > 0 && currentPage < totalPages;
            var hasNextPage = nextBtnEnabled || !!(numericNextEl && !isDisabledEl(numericNextEl.el)) || (!!quickJumpInput && hasMoreByTotal);

            return {
                container: container,
                currentPage: currentPage,
                totalPages: totalPages,
                pageElements: pageElements,
                nextBtn: nextBtn,
                nextBtnEnabled: nextBtnEnabled,
                numericNextEl: numericNextEl ? numericNextEl.el : null,
                quickJumpInput: quickJumpInput,
                hasPaginationBar: !!container,
                hasNextPage: hasNextPage
            };
        }

        function computeVisibleDomSignature(pInfo) {
            var parts = [];
            try {
                // Lấy 6 ảnh sản phẩm đầu tiên đang hiển thị
                var imgs = Array.from(document.querySelectorAll('img')).filter(function (im) {
                    var src = im.currentSrc || im.src || '';
                    return (src.includes('susercontent') || src.includes('shopee')) && im.getBoundingClientRect().width >= 60;
                }).slice(0, 6);
                for (var i = 0; i < imgs.length; i++) {
                    var s = imgs[i].currentSrc || imgs[i].src || '';
                    parts.push(s.slice(-24));
                }
                // Nếu chưa có ảnh -> lấy 6 đoạn text giá ₫ đầu tiên
                if (parts.length === 0) {
                    var links = Array.from(document.querySelectorAll('a[href*="/offer/product_offer/"], a[href*="shopee.vn/product/"]')).slice(0, 6);
                    for (var j = 0; j < links.length; j++) {
                        parts.push((links[j].getAttribute('href') || '').slice(-24));
                    }
                }
            } catch (_) {}
            return (pInfo ? pInfo.currentPage : 1) + '|' + parts.join(',') + '|' + (state.captureCount || 0) + '|' + location.search;
        }

        function scrollPageToBottom() {
            var prevY = window.scrollY;
            var maxH = Math.max(document.documentElement.scrollHeight || 0, document.body.scrollHeight || 0);
            window.scrollTo(0, maxH);
            var scrolledInner = false;
            var scrollables = Array.from(document.querySelectorAll('main, section, div')).filter(function (el) {
                try {
                    if (el.scrollHeight <= el.clientHeight + 180) return false;
                    var ov = window.getComputedStyle(el).overflowY;
                    return ov === 'auto' || ov === 'scroll';
                } catch (_) {
                    return false;
                }
            });
            for (var s = 0; s < scrollables.length; s++) {
                var el = scrollables[s];
                var before = el.scrollTop;
                el.scrollTop = el.scrollHeight;
                if (el.scrollTop > before) scrolledInner = true;
            }
            return (window.scrollY > prevY) || scrolledInner;
        }

        function checkBlockedPage() {
            var href = String(location.href || '');
            var lowerHref = href.toLowerCase();
            var bodyText = String((document.body && document.body.innerText) || '').slice(0, 6000);
            var lowerBody = bodyText.toLowerCase();

            if (
                lowerHref.includes('/login') ||
                lowerHref.includes('accounts.shopee') ||
                lowerHref.includes('/buyer/login') ||
                (document.querySelector('input[type="password"]') && !document.querySelector('[class*="offer"], [class*="product"]'))
            ) {
                return { blocked: 'login', message: 'Bạn chưa đăng nhập Shopee Affiliate trên Web Tools. Vui lòng đăng nhập rồi bấm đồng bộ lại.' };
            }

            if (
                (lowerBody.includes('verification timed out') || (lowerBody.includes('timeout error') && lowerHref.includes('/verify')))
            ) {
                return {
                    blocked: 'captcha',
                    message: 'Phiên xác minh của Shopee đã hết hạn ("Timeout Error: Verification timed out. Try again later."). Không còn bước xác minh để thao tác trên trang này — tiến độ đã được giữ lại. Hãy tự bấm "Go Back" hoặc quay lại trang Shopee Affiliate (tự xác minh nếu Shopee hiển thị yêu cầu) và nghỉ một lúc trước khi bấm Tiếp tục.'
                };
            }

            if (
                lowerHref.includes('/verify') ||
                lowerHref.includes('captcha') ||
                document.querySelector('iframe[src*="captcha"], [class*="captcha" i][class*="modal" i], [id*="captcha" i]') ||
                lowerBody.includes('verify to continue') ||
                lowerBody.includes('kéo thanh trượt để xác minh') ||
                lowerBody.includes('vui lòng xác minh')
            ) {
                return { blocked: 'captcha', message: 'Shopee đang yêu cầu xác minh bảo mật trên Web Tools. Vui lòng xác minh thủ công trực tiếp trên cửa sổ rồi bấm đồng bộ lại.' };
            }

            if (
                lowerBody.includes('page unavailable') ||
                (lowerBody.includes('sorry, something went wrong') && lowerBody.includes('back to home page')) ||
                lowerBody.includes('trang không khả dụng') ||
                lowerBody.includes('quay lại trang chủ') && lowerBody.includes('đã xảy ra lỗi')
            ) {
                return {
                    blocked: 'unavailable',
                    message: 'Shopee tạm trả về trang "Page Unavailable" (quá nhiều yêu cầu liên tiếp hoặc tạm gián đoạn). Đã dừng an toàn và giữ nguyên tiến độ — hãy nghỉ vài phút, bấm quay lại trang chủ Shopee Affiliate thủ công rồi bấm Đồng bộ lại để tiếp tục phần còn lại.'
                };
            }
            return null;
        }

        function isElementInExcludedChrome(el) {
            if (!el) return true;
            try {
                if (el.closest('header, footer, aside, [class*="sidebar" i], [class*="sider" i], [class*="left-nav" i], [class*="nav-menu" i], [class*="pagination" i], [class*="pager" i], [class*="modal" i], [class*="drawer" i], [class*="product-card" i], [class*="offer-card" i], [class*="item-card" i]')) {
                    return true;
                }
                var rect = el.getBoundingClientRect();
                if (rect.width < 20 || rect.height < 18 || rect.height > 68 || rect.width > 340) return true;
                // Tránh thanh menu sidebar bên trái của Shopee Affiliate Portal
                if (rect.left < 140 && rect.top > 120 && rect.width < 220 && el.closest('nav, [role="menu"], ul[class*="menu" i]')) {
                    return true;
                }
                var a = el.tagName === 'A' ? el : (el.closest ? el.closest('a') : null);
                if (a) {
                    var href = String(a.getAttribute('href') || '').toLowerCase();
                    if (href && href !== '#' && !href.startsWith('javascript:')) {
                        if (
                            href.includes('/dashboard') ||
                            href.includes('/report') ||
                            href.includes('/payment') ||
                            href.includes('/account') ||
                            href.includes('/custom_link') ||
                            href.includes('/shop_offer') ||
                            href.includes('/brand_offer') ||
                            href.includes('/logout') ||
                            href.includes('/help') ||
                            href.includes('/product/') ||
                            /\\/offer\\/product_offer\\/\\d+/.test(href)
                        ) {
                            return true;
                        }
                    }
                }
            } catch (_) {}
            return false;
        }

        function cleanSliceLabel(raw) {
            return String(raw || '')
                .replace(/\\s+/g, ' ')
                .replace(/\\(\\d+\\)\\s*$/, '')
                .trim();
        }

        function isIgnoredSliceText(text) {
            var lower = cleanSliceLabel(text).toLowerCase();
            if (!lower || lower.length < 2 || lower.length > 52) return true;
            if (/^\\d+$/.test(lower)) return true;
            if (/^[₫đ\\d.,\\s%+-]+$/.test(lower)) return true;
            var banned = [
                'tất cả', 'all', 'xem thêm', 'thu gọn', 'đặt lại', 'reset', 'xóa lọc', 'xóa bộ lọc',
                'lấy link', 'sao chép', 'chia sẻ', 'mua ngay', 'tìm kiếm', 'search', 'áp dụng', 'apply',
                'đăng xuất', 'logout', 'trang trước', 'trang sau', 'tiếp theo', 'hướng dẫn', 'báo cáo',
                'thanh toán', 'tài khoản', 'bảng điều khiển', 'hoa hồng sản phẩm', 'hoa hồng thương hiệu',
                'liên kết tùy chỉnh', 'đơn hàng', 'click', 'chuyển đổi', 'mã giảm giá', 'voucher',
                'lọc', 'filter', 'sắp xếp theo', 'sort by', 'ngành hàng', 'danh mục', 'chọn danh mục',
                'chọn ngành hàng', 'tất cả danh mục', 'tất cả ngành hàng', 'all categories'
            ];
            for (var i = 0; i < banned.length; i++) {
                if (lower === banned[i]) return true;
            }
            if (lower.includes('lấy link') || lower.includes('hoa hồng từ') || lower.includes('đã bán')) return true;
            return false;
        }

        function isSortOrFilterKeyword(text) {
            var lower = cleanSliceLabel(text).toLowerCase();
            return (
                lower.includes('bán chạy') ||
                lower.includes('hoa hồng') ||
                lower.includes('phổ biến') ||
                lower.includes('mới nhất') ||
                lower.includes('thịnh hành') ||
                lower.includes('nổi bật') ||
                lower.includes('xu hướng') ||
                lower.includes('liên quan') ||
                lower.includes('giá') ||
                lower.includes('xtra') ||
                lower.includes('mall') ||
                lower.includes('top') ||
                lower.includes('best') ||
                lower.includes('commission') ||
                lower.includes('trending') ||
                lower.includes('sales') ||
                lower.includes('price') ||
                lower.includes('latest')
            );
        }

        function isActiveTabEl(el) {
            if (!el) return false;
            try {
                var cls = String(el.className || '').toLowerCase();
                var pCls = el.parentElement ? String(el.parentElement.className || '').toLowerCase() : '';
                return (
                    cls.includes('active') ||
                    cls.includes('selected') ||
                    cls.includes('checked') ||
                    pCls.includes('active') ||
                    pCls.includes('selected') ||
                    el.getAttribute('aria-selected') === 'true' ||
                    el.getAttribute('aria-pressed') === 'true'
                );
            } catch (_) {
                return false;
            }
        }

        function findProductGridTopY() {
            try {
                var imgs = Array.from(document.querySelectorAll('img')).filter(function (im) {
                    var src = im.currentSrc || im.src || '';
                    var r = im.getBoundingClientRect();
                    return (src.includes('susercontent') || src.includes('shopee')) && r.width >= 80 && r.height >= 80 && r.top > 60;
                });
                if (imgs.length > 0) {
                    var minTop = Infinity;
                    for (var i = 0; i < Math.min(imgs.length, 20); i++) {
                        var t = imgs[i].getBoundingClientRect().top + window.scrollY;
                        if (t < minTop) minTop = t;
                    }
                    if (isFinite(minTop)) return minTop;
                }
            } catch (_) {}
            return 900;
        }

        function discoverFilterSlices() {
            try { window.scrollTo(0, 0); } catch (_) {}
            var gridTopY = findProductGridTopY();
            var slices = [];
            var seenLabels = {};

            function addSlice(entry) {
                var label = cleanSliceLabel(entry.label);
                if (isIgnoredSliceText(label)) return;
                var normKey = label.toLowerCase();
                if (seenLabels[normKey]) return;
                seenLabels[normKey] = true;
                slices.push({
                    id: entry.kind + '_' + slices.length,
                    label: label,
                    kind: entry.kind,
                    assignCategory: !!entry.assignCategory,
                    selectIndex: typeof entry.selectIndex === 'number' ? entry.selectIndex : -1,
                    active: !!entry.active
                });
            }

            // 1. Quét các tab / chip / nút danh mục & bộ lọc hiển thị phía trên lưới sản phẩm
            var candidateNodes = Array.from(document.querySelectorAll(
                '.ant-tabs-tab, [role="tab"], .ant-radio-button-wrapper, .ant-tag-checkable, [class*="category" i] button, [class*="category" i] a, [class*="category" i] li, [class*="category" i] [class*="item" i], [class*="cat-item" i], [class*="filter" i] button, [class*="sort" i] button, [class*="sort" i] [class*="item" i], [class*="tab-item" i]'
            ));

            for (var i = 0; i < candidateNodes.length; i++) {
                var el = candidateNodes[i];
                if (!isVisibleEl(el) || isDisabledEl(el) || isElementInExcludedChrome(el)) continue;
                var rect = el.getBoundingClientRect();
                var absTop = rect.top + window.scrollY;
                // Chỉ lấy các phần tử lọc nằm phía trên hoặc ngang đầu lưới sản phẩm
                if (absTop > gridTopY + 120) continue;
                var label = cleanSliceLabel(el.innerText || el.textContent || '');
                if (isIgnoredSliceText(label)) continue;
                var isSort = isSortOrFilterKeyword(label);
                addSlice({
                    label: label,
                    kind: isSort ? 'sort_click' : 'category_click',
                    assignCategory: !isSort,
                    active: isActiveTabEl(el)
                });
            }

            // 2. Phát hiện các dropdown Ant Design / Shopee Select nằm phía trên lưới sản phẩm (Danh mục / Sắp xếp)
            var selects = Array.from(document.querySelectorAll('.ant-select, .ssc-select, [role="combobox"]')).filter(function (sel) {
                if (!isVisibleEl(sel) || isDisabledEl(sel) || isElementInExcludedChrome(sel)) return false;
                var r = sel.getBoundingClientRect();
                var absTop = r.top + window.scrollY;
                return absTop <= gridTopY + 120 && r.width >= 70 && r.width <= 340;
            });

            var selectHints = selects.map(function (sel, idx) {
                return {
                    index: idx,
                    text: cleanSliceLabel(sel.innerText || sel.textContent || '')
                };
            });

            var capturedCats = [];
            if (state.capturedCategories) {
                Object.keys(state.capturedCategories).forEach(function (cid) {
                    capturedCats.push({ id: cid, name: state.capturedCategories[cid] });
                });
            }

            var capturedShopsList = [];
            if (state.capturedShops) {
                Object.keys(state.capturedShops).forEach(function (sid) {
                    var s = state.capturedShops[sid];
                    if (s && s.id && s.name) capturedShopsList.push(s);
                });
            }

            return {
                slices: slices,
                selectHints: selectHints,
                capturedCategories: capturedCats,
                capturedShops: capturedShopsList,
                lastListApi: state.lastListApi || null,
                lastProductListApi: state.lastProductListApi || null,
                lastShopListApi: state.lastShopListApi || null,
                gridTopY: gridTopY
            };
        }

        function resetSliceBuffer() {
            if (state) {
                state.offersMap = {};
                state.dirtyKeys = {};
            }
            return true;
        }

        window.__aiTypeShopeeHelpers = {
            normalizeRawOffer: normalizeRawOffer,
            extractShopFromNode: extractShopFromNode,
            mergeIntoMap: mergeIntoMap,
            scanJsonForOffers: scanJsonForOffers,
            findPaginationInfo: findPaginationInfo,
            computeVisibleDomSignature: computeVisibleDomSignature,
            scrollPageToBottom: scrollPageToBottom,
            checkBlockedPage: checkBlockedPage,
            isDisabledEl: isDisabledEl,
            isVisibleEl: isVisibleEl,
            isElementInExcludedChrome: isElementInExcludedChrome,
            cleanSliceLabel: cleanSliceLabel,
            isIgnoredSliceText: isIgnoredSliceText,
            isSortOrFilterKeyword: isSortOrFilterKeyword,
            findProductGridTopY: findProductGridTopY,
            discoverFilterSlices: discoverFilterSlices,
            resetSliceBuffer: resetSliceBuffer
        };

        if (window.__aiTypeShopeeOfferHookInstalled) return true;
        window.__aiTypeShopeeOfferHookInstalled = true;

        function recordCapturedPayload(url, json, method, reqBody) {
            var beforeShops = Object.keys(state.capturedShops || {}).length;
            var found = scanJsonForOffers(json, url, 0);
            var afterShops = Object.keys(state.capturedShops || {}).length;
            var shopsAdded = Math.max(0, afterShops - beforeShops);

            if (found > 0 || shopsAdded > 0) {
                state.captureCount += (found + shopsAdded);
                state.lastCaptureTs = Date.now();
                state.lastApiUrl = String(url || '');

                var lowerUrl = String(url || '').toLowerCase();
                var lowerBody = typeof reqBody === 'string' ? reqBody.toLowerCase() : '';
                if (!lowerUrl.includes('batchcustomlink') && !lowerUrl.includes('custom_link')) {
                    var apiRecord = {
                        url: String(url || ''),
                        method: String(method || 'GET').toUpperCase(),
                        body: typeof reqBody === 'string' && reqBody.length <= 8000 ? reqBody : '',
                        capturedAt: Date.now()
                    };
                    var isShopListEndpoint =
                        lowerUrl.includes('/offer/shop/list') ||
                        lowerUrl.includes('brand_offer') ||
                        lowerUrl.includes('shop_offer') ||
                        lowerUrl.includes('extra_offer') ||
                        lowerUrl.includes('xtra') ||
                        lowerBody.includes('shopofferv2') ||
                        lowerBody.includes('brandoffer') ||
                        (found === 0 && shopsAdded >= 2);
                    var isProductListEndpoint =
                        lowerUrl.includes('/product/list') ||
                        lowerUrl.includes('product_offer') ||
                        lowerBody.includes('productofferv2') ||
                        (found >= 5 && !isShopListEndpoint);
                    var onShopDetailPage = /\\/offer\\/(?:brand_offer|shop_offer)\\/\\d+/i.test(String(location.pathname || ''));

                    if (isShopListEndpoint && (shopsAdded >= 2 || found >= 3)) {
                        state.lastShopListApi = apiRecord;
                        if (!state.lastListApi) state.lastListApi = apiRecord;
                    }
                    if (isProductListEndpoint && found >= 3) {
                        state.lastProductListApi = apiRecord;
                        state.lastListApi = apiRecord;
                    } else if (found >= 5) {
                        state.lastListApi = apiRecord;
                    }
                    if (onShopDetailPage && isProductListEndpoint && found >= 1) {
                        state.lastShopProductApi = apiRecord;
                    }
                }
            }
        }

        function handleTextResponse(url, text, method, reqBody) {
            try {
                if (!url || !text || text.length < 20) return;
                var lowerUrl = String(url).toLowerCase();
                if (!lowerUrl.includes('/api/') && !lowerUrl.includes('offer') && !lowerUrl.includes('gql') && !lowerUrl.includes('product') && !lowerUrl.includes('shop') && !lowerUrl.includes('brand') && !lowerUrl.includes('xtra')) return;
                var trimmed = text.trim();
                if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return;
                var json = JSON.parse(trimmed);
                recordCapturedPayload(url, json, method, reqBody);
            } catch (_) {}
        }

        if (typeof window.fetch === 'function') {
            var origFetch = window.__aiTypeOrigFetch || window.fetch;
            window.__aiTypeOrigFetch = origFetch;
            window.fetch = function () {
                var reqUrl = '';
                var reqMethod = 'GET';
                var reqBody = '';
                try {
                    reqUrl = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
                    var init = arguments[1] || (typeof arguments[0] === 'object' ? arguments[0] : null);
                    if (init && init.method) reqMethod = String(init.method).toUpperCase();
                    if (init && typeof init.body === 'string') reqBody = init.body;
                } catch (_) {}
                var p = origFetch.apply(this, arguments);
                try {
                    p.then(function (resp) {
                        try {
                            if (resp && resp.ok && typeof resp.clone === 'function') {
                                var ct = (resp.headers && resp.headers.get && resp.headers.get('content-type')) || '';
                                if (ct.includes('json') || String(reqUrl).includes('/api/') || String(reqUrl).includes('gql')) {
                                    resp.clone().text().then(function (txt) {
                                        handleTextResponse(reqUrl || resp.url, txt, reqMethod, reqBody);
                                    }).catch(function () {});
                                }
                            }
                        } catch (_) {}
                    }).catch(function () {});
                } catch (_) {}
                return p;
            };
        }

        if (typeof window.XMLHttpRequest === 'function') {
            var origOpen = XMLHttpRequest.prototype.open;
            var origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function (method, url) {
                try {
                    this.__aiTypeUrl = url;
                    this.__aiTypeMethod = String(method || 'GET').toUpperCase();
                } catch (_) {}
                return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function (body) {
                try {
                    var xhr = this;
                    xhr.__aiTypeBody = typeof body === 'string' ? body : '';
                    xhr.addEventListener('load', function () {
                        try {
                            if (xhr.status >= 200 && xhr.status < 300) {
                                if (!xhr.responseType || xhr.responseType === 'text') {
                                    handleTextResponse(xhr.__aiTypeUrl || xhr.responseURL, xhr.responseText, xhr.__aiTypeMethod, xhr.__aiTypeBody);
                                } else if (xhr.responseType === 'json' && xhr.response) {
                                    recordCapturedPayload(xhr.__aiTypeUrl || xhr.responseURL, xhr.response, xhr.__aiTypeMethod, xhr.__aiTypeBody);
                                }
                            }
                        } catch (_) {}
                    });
                } catch (_) {}
                return origSend.apply(this, arguments);
            };
        }
        return true;
    } catch (e) {
        return false;
    }
})();
`;

/**
 * Chuẩn bị phiên đồng bộ mới chính xác từ trang 1 của https://affiliate.shopee.vn/offer/product_offer:
 * - Nếu đang ở trang > 1, tự động quay về trang 1 trước để quét đầy đủ 100% sản phẩm
 * - Chỉ giữ lại các offer thuộc đúng URL hiện tại, loại bỏ cache cũ từ các trang khác
 */
const SHOPEE_BEGIN_SYNC_SCRIPT = `
(function () {
    var state = window.__aiTypeShopeeOfferState;
    var h = window.__aiTypeShopeeHelpers;
    var curPage = 1;
    var jumpedToFirst = false;

    if (h) {
        h.scrollPageToBottom();
        var pInfo = h.findPaginationInfo();
        curPage = pInfo.currentPage || 1;
        if (curPage > 1 && pInfo.hasPaginationBar) {
            var p1 = pInfo.pageElements.find(function (p) { return p.num === 1; });
            if (p1 && p1.el) {
                try {
                    p1.el.scrollIntoView({ behavior: 'instant', block: 'center' });
                    var target = p1.el.querySelector && p1.el.querySelector('button, a') ? p1.el.querySelector('button, a') : p1.el;
                    target.click();
                    jumpedToFirst = true;
                } catch (_) {}
            }
        }
    }

    if (state) {
        if (jumpedToFirst) {
            state.offersMap = {};
            state.dirtyKeys = {};
        } else if (state.offersMap) {
            var curHref = String(location.href || '');
            var filtered = {};
            var dirty = {};
            Object.keys(state.offersMap).forEach(function (k) {
                var item = state.offersMap[k];
                if (item && (!item.source_url || String(item.source_url) === curHref)) {
                    filtered[k] = item;
                    dirty[k] = true;
                }
            });
            state.offersMap = filtered;
            state.dirtyKeys = dirty;
        }
    }
    return { jumpedToFirst: jumpedToFirst, previousPage: curPage, startedOnFirstPage: curPage === 1 || jumpedToFirst };
})();
`;

/**
 * Probe siêu nhẹ (< 500 bytes) để kiểm tra trang mới đã chuyển xong chưa mà không serialize lại toàn bộ sản phẩm.
 */
const SHOPEE_PAGE_PROBE_SCRIPT = `
(function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        if (!h) return { ready: false };
        var blocked = h.checkBlockedPage();
        if (blocked) return blocked;
        var pInfo = h.findPaginationInfo();
        var state = window.__aiTypeShopeeOfferState || {};
        return {
            blocked: null,
            url: String(location.href || ''),
            currentPage: pInfo.currentPage,
            totalPages: pInfo.totalPages,
            hasPaginationBar: pInfo.hasPaginationBar,
            hasNextPage: pInfo.hasNextPage,
            captureCount: state.captureCount || 0,
            capturedShopsCount: Object.keys(state.capturedShops || {}).length,
            lastCaptureTs: state.lastCaptureTs || 0,
            pageSignature: h.computeVisibleDomSignature(pInfo)
        };
    } catch (e) {
        return { error: String(e && e.message || e) };
    }
})();
`;

/**
 * Trích xuất DELTA sản phẩm mới/cập nhật trên trang hiện tại (O(pageSize) cho mọi trang, không chậm khi đồng bộ hàng trăm trang):
 * 1) Cuộn xuống cuối trang để render đủ thẻ sản phẩm lazy và thanh phân trang
 * 2) Gom dữ liệu từ Network Hook + React Fiber (hỗ trợ cả thẻ div lẫn thẻ a) + DOM card fallback
 * 3) Chỉ trả về danh sách sản phẩm mới/thay đổi từ lần quét trước
 */
const SHOPEE_EXTRACT_PAGE_SCRIPT = `
(function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        if (!h) return { error: 'Hook chưa được khởi tạo.' };

        var blocked = h.checkBlockedPage();
        if (blocked) return blocked;

        var href = String(location.href || '');
        var state = window.__aiTypeShopeeOfferState || { offersMap: {}, dirtyKeys: {}, captureCount: 0, lastCaptureTs: 0, totalCount: 0 };
        if (!state.dirtyKeys) state.dirtyKeys = {};

        // 1. Cuộn xuống cuối để render đủ ảnh/card lazy và thanh phân trang phía dưới
        h.scrollPageToBottom();

        // 2. Quét React Fiber từ cả card sản phẩm lẫn card thương hiệu/shop (Commissions XTRA, Brand Offer, Shop Offer)
        var fiberFound = 0;
        var cardRoots = Array.from(document.querySelectorAll(
            '[class*="product-offer" i], [class*="brand-offer" i], [class*="shop-offer" i], [class*="xtra" i], [class*="offer-card" i], [class*="product-card" i], [class*="item-card" i], [class*="shop-card" i], [class*="brand-card" i], a[href*="/offer/product_offer/"], a[href*="/offer/brand_offer/"], a[href*="/offer/shop_offer/"], a[href*="shopee.vn/product/"]'
        ));
        // Bổ sung ảnh sản phẩm / logo shop Shopee kích thước lớn (>= 64px) để bao phủ trường hợp card dùng class hash
        var prodImgs = Array.from(document.querySelectorAll('img')).filter(function (im) {
            var src = im.currentSrc || im.src || '';
            var r = im.getBoundingClientRect();
            return (src.includes('susercontent') || src.includes('shopee')) && r.width >= 64 && r.height >= 64;
        });
        for (var ii = 0; ii < prodImgs.length && ii < 150; ii++) {
            cardRoots.push(prodImgs[ii]);
        }

        var visited = new Set();
        for (var c = 0; c < cardRoots.length && c < 400; c++) {
            var cur = cardRoots[c];
            for (var up = 0; up < 5 && cur; up++) {
                var keys = Object.keys(cur);
                for (var ki = 0; ki < keys.length; ki++) {
                    var k = keys[ki];
                    if (k.startsWith('__reactProps$') || k.startsWith('__reactFiber$')) {
                        var queue = [cur[k]];
                        var steps = 0;
                        while (queue.length > 0 && steps < 24) {
                            steps++;
                            var obj = queue.shift();
                            if (!obj || typeof obj !== 'object' || visited.has(obj)) continue;
                            visited.add(obj);
                            var candidateProps = obj.memoizedProps || obj;
                            if (candidateProps && typeof candidateProps === 'object') {
                                var directShop = h.extractShopFromNode ? h.extractShopFromNode(candidateProps) : null;
                                var direct = h.normalizeRawOffer(candidateProps, href, directShop);
                                if (direct) {
                                    h.mergeIntoMap(direct);
                                    fiberFound++;
                                }
                                var subKeys = ['item', 'data', 'product', 'offer', 'record', 'card', 'info', 'itemData', 'productOffer', 'offerItem', 'shop', 'brand', 'brandOffer', 'shopOffer'];
                                for (var sk = 0; sk < subKeys.length; sk++) {
                                    var sub = candidateProps[subKeys[sk]];
                                    if (sub && typeof sub === 'object') {
                                        var subShop = h.extractShopFromNode ? h.extractShopFromNode(sub) : directShop;
                                        var subNorm = h.normalizeRawOffer(sub, href, subShop);
                                        if (subNorm) {
                                            h.mergeIntoMap(subNorm);
                                            fiberFound++;
                                        } else if (subShop && h.scanJsonForOffers) {
                                            fiberFound += h.scanJsonForOffers(sub, href, 2, subShop);
                                        }
                                    }
                                }
                            }
                            if (obj.return && steps < 10) queue.push(obj.return);
                        }
                    }
                }
                cur = cur.parentElement;
            }
        }

        // 3. DOM card fallback (cả thẻ <a> lẫn card bọc ảnh sản phẩm)
        function parseVndText(txt) {
            if (!txt) return 0;
            var m = String(txt).match(/[₫đ]\\s*([\\d.,]+)|([\\d.,]+)\\s*[₫đ]/i);
            if (!m) return 0;
            var raw = (m[1] || m[2] || '').replace(/[.,\\s]/g, '');
            var n = parseInt(raw, 10);
            return isFinite(n) ? n : 0;
        }
        function parseSoldText(txt) {
            if (!txt) return 0;
            var m = String(txt).match(/(?:đã bán|sold)\\s*([\\d.,]+)\\s*([kKmM])?/i);
            if (!m) return 0;
            var num = parseFloat(m[1].replace(',', '.'));
            if (!isFinite(num)) return 0;
            var unit = (m[2] || '').toLowerCase();
            if (unit === 'k') num *= 1000;
            else if (unit === 'm') num *= 1000000;
            return Math.round(num);
        }

        var domVisibleCount = 0;
        var domAnchors = Array.from(document.querySelectorAll(
            'a[href*="/offer/product_offer/"], a[href*="shopee.vn/product/"], a[href*="-i."]'
        ));
        var seenDomKeys = new Set();
        var existingByItemId = {};
        Object.keys(state.offersMap).forEach(function (k) {
            var it = state.offersMap[k];
            if (it && it.item_id) existingByItemId[it.item_id] = k;
        });

        for (var i = 0; i < domAnchors.length; i++) {
            var a = domAnchors[i];
            var linkHref = a.href || a.getAttribute('href') || '';
            var itemId = '';
            var shopId = '';

            var mOffer = linkHref.match(/\\/offer\\/product_offer\\/(\\d+)/);
            var mProd = linkHref.match(/\\/product\\/(\\d+)\\/(\\d+)/);
            var mSlug = linkHref.match(/-i\\.(\\d+)\\.(\\d+)/);
            if (mProd) { shopId = mProd[1]; itemId = mProd[2]; }
            else if (mSlug) { shopId = mSlug[1]; itemId = mSlug[2]; }
            else if (mOffer) { itemId = mOffer[1]; }

            if (!itemId) continue;
            var domKey = shopId ? ('offer_' + shopId + '_' + itemId) : ('offer_' + itemId);
            if (seenDomKeys.has(domKey)) continue;

            var container = a;
            for (var p = 0; p < 5; p++) {
                if (!container.parentElement) break;
                var parentLinks = container.parentElement.querySelectorAll('a[href*="/offer/product_offer/"], a[href*="shopee.vn/product/"], a[href*="-i."]').length;
                if (parentLinks > 2) break;
                container = container.parentElement;
                var pt = (container.innerText || '').trim();
                if (pt.includes('₫') || pt.includes('%')) break;
            }

            var txt = (container.innerText || '').trim();
            var lines = txt.split(/\\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
            var title = '';
            for (var li = 0; li < lines.length; li++) {
                var ln = lines[li];
                if (ln.length >= 8 && !ln.startsWith('₫') && !ln.match(/^\\d+[.,]?\\d*%$/) && !ln.toLowerCase().startsWith('hoa hồng') && !ln.toLowerCase().startsWith('lấy link')) {
                    title = ln;
                    break;
                }
            }
            if (!title) title = (a.getAttribute('title') || a.innerText || '').trim();
            if (!title) continue;

            seenDomKeys.add(domKey);
            domVisibleCount++;

            var imgEl = container.querySelector('img');
            var imgUrl = imgEl ? (imgEl.currentSrc || imgEl.src || imgEl.getAttribute('data-src') || '') : '';
            var rateMatch = txt.match(/(?:hoa\\s*hồng|commission|\\bhh\\b)[^\\d%]{0,16}(\\d+(?:[.,]\\d+)?)\\s*%/i) ||
                txt.match(/(?:^|[^\\d\\-–])(\\d+(?:[.,]\\d+)?)\\s*%/);
            var commRate = rateMatch ? parseFloat(rateMatch[1].replace(',', '.')) : 0;
            var priceMatches = txt.match(/[₫đ]\\s*[\\d.,]+|[\\d.,]+\\s*[₫đ]/gi) || [];
            var price = priceMatches.length > 0 ? parseVndText(priceMatches[0]) : 0;
            var commAmt = 0;
            for (var pm = 0; pm < lines.length; pm++) {
                if (lines[pm].toLowerCase().includes('hoa hồng') || lines[pm].toLowerCase().includes('commission')) {
                    commAmt = parseVndText(lines[pm]) || (lines[pm + 1] ? parseVndText(lines[pm + 1]) : 0);
                    if (commAmt) break;
                }
            }
            if (!commAmt && price > 0 && commRate > 0) {
                commAmt = Math.round((price * commRate) / 100);
            }

            var productLink = (shopId && itemId)
                ? ('https://shopee.vn/product/' + shopId + '/' + itemId)
                : (linkHref.startsWith('http') ? linkHref : ('https://affiliate.shopee.vn' + linkHref));

            var matchedKey = existingByItemId[itemId];
            if (matchedKey && state.offersMap[matchedKey]) {
                var ex = state.offersMap[matchedKey];
                var patched = false;
                if (!ex.image_url && imgUrl) { ex.image_url = imgUrl; patched = true; }
                if (!ex.product_name && title) { ex.product_name = title; patched = true; }
                if (!ex.price && price) { ex.price = price; patched = true; }
                if (!ex.commission_rate && commRate) { ex.commission_rate = commRate; patched = true; }
                if (!ex.commission_amount && commAmt) { ex.commission_amount = commAmt; patched = true; }
                if (patched) state.dirtyKeys[matchedKey] = true;
            } else {
                state.offersMap[domKey] = {
                    _id: domKey,
                    id: domKey,
                    item_id: itemId,
                    shop_id: shopId,
                    product_name: title,
                    shop_name: '',
                    price: price,
                    price_min: price,
                    price_max: price,
                    original_price: 0,
                    commission_rate: isFinite(commRate) ? commRate : 0,
                    commission_amount: commAmt,
                    seller_commission_rate: 0,
                    shopee_commission_rate: 0,
                    extra_commission_rate: 0,
                    product_commission_rate: 0,
                    is_exclusive: false,
                    exclusive_rate: 0,
                    exclusive_commission_amount: 0,
                    video_url: '',
                    video_urls: [],
                    sales: parseSoldText(txt),
                    rating_star: 0,
                    image_url: imgUrl,
                    product_link: productLink,
                    offer_link: '',
                    short_link: '',
                    source_url: href
                };
                state.dirtyKeys[domKey] = true;
                existingByItemId[itemId] = domKey;
            }
        }

        // 3B. Quét trực tiếp mọi link chi tiết thương hiệu / shop (/offer/brand_offer/{id}?trace=... hoặc /offer/shop_offer/{id}?trace=...)
        var brandAnchors = Array.from(document.querySelectorAll('a[href*="/offer/brand_offer/"], a[href*="/offer/shop_offer/"]'));
        var domBrandShops = [];
        for (var bi = 0; bi < brandAnchors.length; bi++) {
            var ba = brandAnchors[bi];
            var rawHref = String(ba.href || ba.getAttribute('href') || '').trim();
            var bm = rawHref.match(/\\/offer\\/(brand_offer|shop_offer)\\/(\\d+)/i);
            if (!bm) continue;
            var fullDetailUrl = rawHref.startsWith('http')
                ? rawHref
                : ('https://affiliate.shopee.vn' + (rawHref.startsWith('/') ? '' : '/') + rawHref);
            var offerPathId = bm[2];
            var traceParam = '';
            try {
                traceParam = new URL(fullDetailUrl).searchParams.get('trace') || '';
            } catch (_) {}

            var bCard = ba;
            for (var bp = 0; bp < 5; bp++) {
                if (!bCard.parentElement) break;
                var siblingBrandLinks = bCard.parentElement.querySelectorAll('a[href*="/offer/brand_offer/"], a[href*="/offer/shop_offer/"]').length;
                if (siblingBrandLinks > 1) break;
                bCard = bCard.parentElement;
            }
            var bText = String((bCard && bCard.innerText) || ba.innerText || '').trim();
            var bLines = bText.split(/\\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
            var bName = '';
            for (var bl = 0; bl < bLines.length; bl++) {
                var candidateLine = bLines[bl];
                var lowerLine = candidateLine.toLowerCase();
                if (
                    candidateLine.length >= 2 &&
                    candidateLine.length <= 100 &&
                    !/^\\d+[.,]?\\d*%$/.test(candidateLine) &&
                    !lowerLine.startsWith('hoa hồng') &&
                    !lowerLine.startsWith('commission') &&
                    !lowerLine.startsWith('tỷ lệ') &&
                    !lowerLine.startsWith('lấy link') &&
                    !lowerLine.startsWith('get link') &&
                    !lowerLine.startsWith('xem thêm') &&
                    !lowerLine.startsWith('view') &&
                    !lowerLine.startsWith('₫')
                ) {
                    bName = candidateLine;
                    break;
                }
            }
            var bRateMatch = bText.match(/(?:hoa\\s*hồng|commission|\\bhh\\b|lên đến|up to)[^\\d%]{0,16}(\\d+(?:[.,]\\d+)?)\\s*%/i) ||
                bText.match(/(\\d+(?:[.,]\\d+)?)\\s*%/);
            var bRate = bRateMatch ? parseFloat(bRateMatch[1].replace(',', '.')) : 0;

            if (!state.capturedShops) state.capturedShops = {};
            var prevShop = state.capturedShops[offerPathId];
            var savedShop = {
                id: offerPathId,
                shopId: (prevShop && prevShop.shopId) || offerPathId,
                offerId: offerPathId,
                name: bName || (prevShop && prevShop.name) || ('Shop ' + offerPathId),
                rate: bRate > 0 ? bRate : ((prevShop && prevShop.rate) || 0),
                sellerRate: (prevShop && prevShop.sellerRate) || (bRate > 0 ? bRate : 0),
                categoryId: (prevShop && prevShop.categoryId) || '',
                categoryName: (prevShop && prevShop.categoryName) || '',
                offerLink: (prevShop && prevShop.offerLink) || '',
                trace: traceParam || (prevShop && prevShop.trace) || '',
                detailUrl: fullDetailUrl.includes('trace=')
                    ? fullDetailUrl
                    : ((prevShop && prevShop.detailUrl && prevShop.detailUrl.includes('trace=')) ? prevShop.detailUrl : fullDetailUrl)
            };
            state.capturedShops[offerPathId] = savedShop;
            domBrandShops.push(savedShop);
        }

        // Chỉ gom các sản phẩm MỚI hoặc CẬP NHẬT (delta) để truyền qua IPC cực nhanh
        var deltaKeys = Object.keys(state.dirtyKeys);
        var deltaOffers = [];
        for (var dk = 0; dk < deltaKeys.length; dk++) {
            var itemObj = state.offersMap[deltaKeys[dk]];
            if (itemObj) deltaOffers.push(itemObj);
        }
        state.dirtyKeys = {};

        var allCapturedShopsList = [];
        if (state.capturedShops) {
            Object.keys(state.capturedShops).forEach(function (sk) {
                var sv = state.capturedShops[sk];
                if (sv && sv.id && (sv.detailUrl || sv.name)) allCapturedShopsList.push(sv);
            });
        }

        var pInfo = h.findPaginationInfo();

        return {
            blocked: null,
            url: href,
            deltaOffers: deltaOffers,
            capturedBrandShops: allCapturedShopsList,
            domBrandShopsCount: domBrandShops.length,
            totalInMap: Object.keys(state.offersMap).length,
            capturedShopsCount: Object.keys(state.capturedShops || {}).length,
            domVisibleCount: Math.max(domVisibleCount, prodImgs.length),
            fiberFound: fiberFound,
            captureCount: state.captureCount || 0,
            lastCaptureTs: state.lastCaptureTs || 0,
            currentPage: pInfo.currentPage,
            totalPages: pInfo.totalPages,
            hasPaginationBar: pInfo.hasPaginationBar,
            hasNextPage: pInfo.hasNextPage,
            pageSignature: h.computeVisibleDomSignature(pInfo)
        };
    } catch (e) {
        return { error: String(e && e.message || e) };
    }
})();
`;

/**
 * Script chuyển sang trang kế tiếp với 5 tầng chiến lược:
 * 1) Cuộn xuống cuối để đảm bảo thanh phân trang hiện rõ
 * 2) Click nút số trang (currentPage + 1) hoặc nút Next (ưu tiên thử lần 2 bằng chiến lược khác nếu preferNumeric=true)
 * 3) Nhập số trang vào ô Quick Jumper nếu có
 * 4) Nếu trang không có thanh phân trang -> cuộn xuống cuối danh sách (infinite scroll)
 */
function buildAdvancePageScript(expectedNextPage: number, preferNumeric: boolean): string {
    return `
(function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        if (!h) return { mode: 'error', error: 'Hook chưa sẵn sàng' };

        var expectedNext = ${Math.max(2, Math.floor(expectedNextPage || 2))};
        var preferNumeric = ${preferNumeric ? 'true' : 'false'};

        function triggerClick(el) {
            if (!el) return false;
            try { el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
            try {
                var target = el.querySelector && el.querySelector('button, a') ? el.querySelector('button, a') : el;
                target.click();
                return true;
            } catch (_) {
                try { el.click(); return true; } catch (_2) { return false; }
            }
        }

        function triggerQuickJump(inputEl, targetPage) {
            if (!inputEl) return false;
            try {
                inputEl.scrollIntoView({ behavior: 'instant', block: 'center' });
                inputEl.focus();
                var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                if (nativeSetter) {
                    nativeSetter.call(inputEl, String(targetPage));
                } else {
                    inputEl.value = String(targetPage);
                }
                inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                inputEl.dispatchEvent(new Event('change', { bubbles: true }));
                var keyOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true };
                inputEl.dispatchEvent(new KeyboardEvent('keydown', keyOpts));
                inputEl.dispatchEvent(new KeyboardEvent('keypress', keyOpts));
                inputEl.dispatchEvent(new KeyboardEvent('keyup', keyOpts));
                inputEl.blur();
                return true;
            } catch (_) {
                return false;
            }
        }

        // Luôn cuộn xuống cuối trước để thanh phân trang không bị ẩn/lazy
        var scrolled = h.scrollPageToBottom();
        var pInfo = h.findPaginationInfo();
        var targetPage = Math.max(expectedNext, (pInfo.currentPage || 1) + 1);

        if (pInfo.hasPaginationBar) {
            var numericEl = pInfo.pageElements.find(function (p) { return p.num === targetPage; });
            var numericReady = !!(numericEl && !h.isDisabledEl(numericEl.el));

            if (preferNumeric && numericReady) {
                if (triggerClick(numericEl.el)) {
                    return { mode: 'pagination', strategy: 'numeric', clicked: true, targetPage: targetPage, currentPage: pInfo.currentPage, totalPages: pInfo.totalPages };
                }
            }

            if (pInfo.nextBtnEnabled && pInfo.nextBtn) {
                if (triggerClick(pInfo.nextBtn)) {
                    return { mode: 'pagination', strategy: 'next_btn', clicked: true, targetPage: targetPage, currentPage: pInfo.currentPage, totalPages: pInfo.totalPages };
                }
            }

            if (numericReady) {
                if (triggerClick(numericEl.el)) {
                    return { mode: 'pagination', strategy: 'numeric_fallback', clicked: true, targetPage: targetPage, currentPage: pInfo.currentPage, totalPages: pInfo.totalPages };
                }
            }

            if (pInfo.quickJumpInput && (pInfo.totalPages === 0 || targetPage <= pInfo.totalPages)) {
                if (triggerQuickJump(pInfo.quickJumpInput, targetPage)) {
                    return { mode: 'pagination', strategy: 'quick_jump', clicked: true, targetPage: targetPage, currentPage: pInfo.currentPage, totalPages: pInfo.totalPages };
                }
            }

            // Đã ở trang cuối của thanh phân trang
            return { mode: 'pagination_end', clicked: false, currentPage: pInfo.currentPage, totalPages: pInfo.totalPages };
        }

        // Không có thanh phân trang -> chế độ cuộn vô hạn (infinite scroll)
        return {
            mode: 'scroll',
            clicked: false,
            scrolled: scrolled
        };
    } catch (e) {
        return { mode: 'error', error: String(e && e.message || e) };
    }
})();
`;
}

/**
 * Khám phá toàn bộ các "lát cắt" (Danh mục / Ngành hàng / Tab lọc / Sắp xếp) trên trang Shopee Affiliate:
 * - Quét các tab/chip/nút danh mục & bộ lọc hiển thị phía trên lưới sản phẩm
 * - Tự động mở thử các dropdown Ant Design / Shopee Select phía trên lưới để đọc các danh mục/kiểu sắp xếp ẩn bên trong
 * - Đồng thời trả về danh mục bắt được từ API JSON (capturedCategories) và mẫu API request (lastListApi)
 */
const SHOPEE_DISCOVER_SLICES_SCRIPT = `
(async function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        if (!h || !h.discoverFilterSlices) return { slices: [], capturedCategories: [], lastListApi: null };

        function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

        var base = h.discoverFilterSlices();
        var slices = Array.isArray(base.slices) ? base.slices.slice() : [];
        var seen = {};
        slices.forEach(function (s) {
            if (s && s.label) seen[String(s.label).toLowerCase()] = true;
        });

        var gridTopY = base.gridTopY || 900;
        var selects = Array.from(document.querySelectorAll('.ant-select, .ssc-select, [role="combobox"]')).filter(function (sel) {
            if (!h.isVisibleEl(sel) || h.isDisabledEl(sel) || h.isElementInExcludedChrome(sel)) return false;
            var r = sel.getBoundingClientRect();
            var absTop = r.top + window.scrollY;
            var txt = h.cleanSliceLabel(sel.innerText || sel.textContent || '');
            // Bỏ qua dropdown chọn số lượng sản phẩm/trang (vd: 20 / trang, 50 / page)
            if (/\\d+\\s*\\/\\s*(trang|page)/i.test(txt)) return false;
            return absTop <= gridTopY + 120 && r.width >= 70 && r.width <= 340;
        });

        for (var si = 0; si < selects.length && si < 3; si++) {
            var sel = selects[si];
            var trigger = sel.querySelector('.ant-select-selector') || sel;
            try {
                trigger.scrollIntoView({ behavior: 'instant', block: 'center' });
                trigger.click();
                await sleep(280);

                var opts = Array.from(document.querySelectorAll(
                    '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option, .ssc-select-dropdown .ssc-option, [role="listbox"] [role="option"]'
                )).filter(function (o) { return h.isVisibleEl(o); });

                for (var oi = 0; oi < opts.length && oi < 40; oi++) {
                    var opt = opts[oi];
                    var label = h.cleanSliceLabel(opt.innerText || opt.textContent || '');
                    if (!label || h.isIgnoredSliceText(label)) continue;
                    if (/\\d+\\s*\\/\\s*(trang|page)/i.test(label)) continue;
                    var norm = label.toLowerCase();
                    if (seen[norm]) continue;
                    var cls = String(opt.className || '').toLowerCase();
                    var isSelected = cls.includes('selected') || opt.getAttribute('aria-selected') === 'true';
                    seen[norm] = true;
                    var isSort = h.isSortOrFilterKeyword(label);
                    slices.push({
                        id: (isSort ? 'sort_select_' : 'category_select_') + si + '_' + slices.length,
                        label: label,
                        kind: isSort ? 'sort_select' : 'category_select',
                        assignCategory: !isSort,
                        selectIndex: si,
                        active: isSelected
                    });
                }

                // Đóng dropdown gọn gàng
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                try { trigger.click(); } catch (_) {}
                await sleep(140);
            } catch (_) {}
        }

        // Ưu tiên danh mục trước, tiếp theo là các tab lọc / sắp xếp, loại mục đang active (đã quét lượt đầu)
        var pending = slices.filter(function (s) { return !s.active; });
        pending.sort(function (a, b) {
            var pa = a.kind.indexOf('category') === 0 ? 0 : 1;
            var pb = b.kind.indexOf('category') === 0 ? 0 : 1;
            return pa - pb;
        });

        return {
            slices: pending,
            allFoundCount: slices.length,
            capturedCategories: base.capturedCategories || [],
            capturedShops: base.capturedShops || [],
            lastListApi: base.lastListApi || null,
            lastProductListApi: base.lastProductListApi || null,
            lastShopListApi: base.lastShopListApi || null
        };
    } catch (e) {
        return { slices: [], capturedCategories: [], lastListApi: null, error: String(e && e.message || e) };
    }
})();
`;

interface DiscoveredShopeeSlice {
    id: string;
    label: string;
    kind: 'category_click' | 'sort_click' | 'category_select' | 'sort_select';
    assignCategory: boolean;
    selectIndex: number;
    active?: boolean;
}

function buildActivateSliceScript(slice: DiscoveredShopeeSlice): string {
    const serialized = JSON.stringify(slice);
    return `
(async function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        var state = window.__aiTypeShopeeOfferState || {};
        if (!h) return { activated: false, error: 'Hook chưa sẵn sàng' };

        var slice = ${serialized};
        function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

        var beforeCaptureCount = state.captureCount || 0;
        var beforeCaptureTs = state.lastCaptureTs || 0;
        var beforePInfo = h.findPaginationInfo();
        var beforeSig = h.computeVisibleDomSignature(beforePInfo);

        // Xóa bộ đệm delta của lát cắt cũ trước khi bấm chuyển danh mục/bộ lọc
        h.resetSliceBuffer();
        try { window.scrollTo(0, 0); } catch (_) {}
        await sleep(120);

        var gridTopY = h.findProductGridTopY ? h.findProductGridTopY() : 900;
        var clicked = false;

        if (slice.kind === 'category_click' || slice.kind === 'sort_click') {
            var nodes = Array.from(document.querySelectorAll(
                '.ant-tabs-tab, [role="tab"], .ant-radio-button-wrapper, .ant-tag-checkable, [class*="category" i] button, [class*="category" i] a, [class*="category" i] li, [class*="category" i] [class*="item" i], [class*="cat-item" i], [class*="filter" i] button, [class*="sort" i] button, [class*="sort" i] [class*="item" i], [class*="tab-item" i]'
            ));
            var targetLabel = String(slice.label || '').toLowerCase();
            for (var i = 0; i < nodes.length; i++) {
                var el = nodes[i];
                if (!h.isVisibleEl(el) || h.isDisabledEl(el) || h.isElementInExcludedChrome(el)) continue;
                var r = el.getBoundingClientRect();
                if (r.top + window.scrollY > gridTopY + 140) continue;
                var lbl = h.cleanSliceLabel(el.innerText || el.textContent || '').toLowerCase();
                if (lbl === targetLabel) {
                    try { el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' }); } catch (_) {}
                    var clickTarget = el.querySelector && el.querySelector('button, a') ? el.querySelector('button, a') : el;
                    clickTarget.click();
                    clicked = true;
                    break;
                }
            }
        } else if (slice.kind === 'category_select' || slice.kind === 'sort_select') {
            var selects = Array.from(document.querySelectorAll('.ant-select, .ssc-select, [role="combobox"]')).filter(function (sel) {
                if (!h.isVisibleEl(sel) || h.isDisabledEl(sel) || h.isElementInExcludedChrome(sel)) return false;
                var r = sel.getBoundingClientRect();
                var txt = h.cleanSliceLabel(sel.innerText || sel.textContent || '');
                if (/\\d+\\s*\\/\\s*(trang|page)/i.test(txt)) return false;
                return (r.top + window.scrollY) <= gridTopY + 140 && r.width >= 70 && r.width <= 340;
            });
            var sel = selects[slice.selectIndex] || selects[0];
            if (sel) {
                var trigger = sel.querySelector('.ant-select-selector') || sel;
                try { trigger.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
                trigger.click();
                await sleep(280);
                var opts = Array.from(document.querySelectorAll(
                    '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option, .ssc-select-dropdown .ssc-option, [role="listbox"] [role="option"]'
                )).filter(function (o) { return h.isVisibleEl(o); });
                var targetLbl = String(slice.label || '').toLowerCase();
                for (var oi = 0; oi < opts.length; oi++) {
                    var oLbl = h.cleanSliceLabel(opts[oi].innerText || opts[oi].textContent || '').toLowerCase();
                    if (oLbl === targetLbl) {
                        try { opts[oi].scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
                        opts[oi].click();
                        clicked = true;
                        break;
                    }
                }
                if (!clicked) {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                }
            }
        }

        return {
            activated: clicked,
            beforeCaptureCount: beforeCaptureCount,
            beforeCaptureTs: beforeCaptureTs,
            beforeSig: beforeSig
        };
    } catch (e) {
        return { activated: false, error: String(e && e.message || e) };
    }
})();
`;
}

function buildFetchXtraShopListPageScript(
    apiMeta: { url: string; method: string; body?: string } | null,
    variant: { label?: string; categoryId?: string },
    pageIndex: number,
    pageSize = 50,
): string {
    const payload = JSON.stringify({ apiMeta, variant, pageIndex, pageSize });
    return `
(async function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        var state = window.__aiTypeShopeeOfferState || {};
        if (!h || !h.scanJsonForOffers) return { ok: false, offers: [], shopsAdded: 0, totalShops: 0, error: 'Hook chưa sẵn sàng' };
        if (h.checkBlockedPage) {
            var pageBlk = h.checkBlockedPage();
            if (pageBlk) {
                return { ok: false, blocked: true, blockedKind: pageBlk.blocked, message: pageBlk.message, offers: [], shopsAdded: 0, totalShops: Object.keys(state.capturedShops || {}).length };
            }
        }

        var cfg = ${payload};
        var apiMeta = cfg.apiMeta || state.lastShopListApi || null;
        var variant = cfg.variant || {};
        var pageIndex = Math.max(0, Number(cfg.pageIndex) || 0);
        var pageSize = Math.max(10, Math.min(50, Number(cfg.pageSize) || 50));
        var origFetch = window.__aiTypeOrigFetch || window.fetch;

        function getCookie(name) {
            var m = document.cookie.match(new RegExp('(?:^|;\\\\s*)' + name + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : '';
        }

        function detectPaginationFlags(node, depth) {
            var res = { hasMore: null, totalCount: 0 };
            if (!node || typeof node !== 'object' || depth > 5) return res;
            if (typeof node.has_more === 'boolean') res.hasMore = node.has_more;
            if (typeof node.hasNextPage === 'boolean') res.hasMore = node.hasNextPage;
            if (typeof node.total_count === 'number' && node.total_count > 0) res.totalCount = node.total_count;
            else if (typeof node.totalCount === 'number' && node.totalCount > 0) res.totalCount = node.totalCount;
            var ks = Object.keys(node);
            for (var i = 0; i < ks.length; i++) {
                var v = node[ks[i]];
                if (v && typeof v === 'object' && !Array.isArray(v)) {
                    var sub = detectPaginationFlags(v, depth + 1);
                    if (res.hasMore === null && sub.hasMore !== null) res.hasMore = sub.hasMore;
                    if (!res.totalCount && sub.totalCount) res.totalCount = sub.totalCount;
                }
            }
            return res;
        }

        var csrf = getCookie('csrftoken');
        var baseHeaders = {
            Accept: 'application/json, text/plain, */*',
            'affiliate-program-type': '1'
        };
        if (csrf) {
            baseHeaders['csrf-token'] = csrf;
            baseHeaders['x-csrftoken'] = csrf;
        }

        function buildCandidateRequest(cand) {
            var headers = Object.assign({}, baseHeaders);
            if (cand.kind === 'captured_get') {
                var u = new URL(cand.url, location.origin);
                var sp = u.searchParams;
                var limitParam = sp.has('page_limit') ? 'page_limit' : (sp.has('limit') ? 'limit' : 'page_limit');
                sp.set(limitParam, String(pageSize));
                if (sp.has('page_offset')) sp.set('page_offset', String(pageIndex * pageSize));
                else if (sp.has('offset')) sp.set('offset', String(pageIndex * pageSize));
                else if (sp.has('page_num')) sp.set('page_num', String(pageIndex + 1));
                else if (sp.has('page')) sp.set('page', String(pageIndex + 1));
                else sp.set('page_offset', String(pageIndex * pageSize));
                if (variant.categoryId) {
                    if (sp.has('match_id')) sp.set('match_id', String(variant.categoryId));
                    else if (sp.has('category_id')) sp.set('category_id', String(variant.categoryId));
                    else sp.set('cat_id', String(variant.categoryId));
                }
                return { url: u.toString(), init: { method: 'GET', credentials: 'include', headers: headers } };
            }
            if (cand.kind === 'captured_post' && cand.body) {
                headers['Content-Type'] = 'application/json; charset=UTF-8';
                var parsedBody = JSON.parse(cand.body);
                var vars = (parsedBody && typeof parsedBody === 'object' && parsedBody.variables && typeof parsedBody.variables === 'object')
                    ? parsedBody.variables
                    : parsedBody;
                if (vars && typeof vars === 'object') {
                    if ('page' in vars) vars.page = pageIndex + 1;
                    else if ('pageNum' in vars) vars.pageNum = pageIndex + 1;
                    else if ('page_num' in vars) vars.page_num = pageIndex + 1;
                    else if ('offset' in vars) vars.offset = pageIndex * pageSize;
                    else if ('page_offset' in vars) vars.page_offset = pageIndex * pageSize;
                    else vars.page = pageIndex + 1;
                    if ('limit' in vars) vars.limit = pageSize;
                    else if ('page_limit' in vars) vars.page_limit = pageSize;
                    if (variant.categoryId) {
                        var cidNum = Number(variant.categoryId);
                        var cidVal = isFinite(cidNum) ? cidNum : variant.categoryId;
                        if ('category_id' in vars) vars.category_id = cidVal;
                        else if ('cat_id' in vars) vars.cat_id = cidVal;
                        else if ('matchId' in vars) vars.matchId = cidVal;
                    }
                }
                return {
                    url: new URL(cand.url, location.origin).toString(),
                    init: { method: 'POST', credentials: 'include', headers: headers, body: JSON.stringify(parsedBody) }
                };
            }
            if (cand.kind === 'gql_shop_offer') {
                headers['Content-Type'] = 'application/json; charset=UTF-8';
                var gqlBody = {
                    operationName: 'shopOfferV2',
                    query: 'query shopOfferV2($page: Int, $limit: Int) { shopOfferV2(page: $page, limit: $limit) { nodes { shopId shopName commissionRate offerLink imageUrl periodStartTime periodEndTime shopType } pageInfo { page limit hasNextPage } } }',
                    variables: { page: pageIndex + 1, limit: pageSize }
                };
                return {
                    url: location.origin + '/api/v3/gql?q=shopOfferV2',
                    init: { method: 'POST', credentials: 'include', headers: headers, body: JSON.stringify(gqlBody) }
                };
            }
            // REST GET fallback endpoint (ưu tiên giữ nguyên query gốc của /api/v3/offer/shop/list)
            var useLimit = cand.kind === 'rest_get_20' ? 20 : pageSize;
            var ru = new URL(cand.url, location.origin);
            ru.searchParams.set('page_offset', String(pageIndex * useLimit));
            ru.searchParams.set('page_limit', String(useLimit));
            if (ru.pathname.toLowerCase().includes('/offer/shop/list')) {
                if (!ru.searchParams.has('sort_type')) ru.searchParams.set('sort_type', '1');
                if (!ru.searchParams.has('keyword')) ru.searchParams.set('keyword', '');
            } else {
                ru.searchParams.set('client_type', '1');
            }
            if (variant.categoryId) {
                ru.searchParams.set('cat_id', String(variant.categoryId));
            }
            return { url: ru.toString(), init: { method: 'GET', credentials: 'include', headers: headers }, useLimit: useLimit };
        }

        var candidates = [];
        if (state.workingShopListEndpoint) {
            candidates.push(state.workingShopListEndpoint);
        }
        if (apiMeta && apiMeta.url) {
            var m = String(apiMeta.method || 'GET').toUpperCase();
            candidates.push({
                kind: m === 'POST' ? 'captured_post' : 'captured_get',
                url: apiMeta.url,
                body: apiMeta.body || ''
            });
        }
        candidates.push({ kind: 'rest_get_20', url: '/api/v3/offer/shop/list?sort_type=1&keyword=' });
        candidates.push({ kind: 'rest_get', url: '/api/v3/offer/shop/list?sort_type=1&keyword=' });
        candidates.push({ kind: 'rest_get', url: '/api/v3/offer/brand_offer/list' });
        candidates.push({ kind: 'rest_get', url: '/api/v3/offer/shop_offer/list' });
        candidates.push({ kind: 'gql_shop_offer', url: '/api/v3/gql?q=shopOfferV2' });

        var seenCand = {};
        for (var ci = 0; ci < candidates.length; ci++) {
            var cand = candidates[ci];
            if (!cand || !cand.url) continue;
            var cKey = cand.kind + '|' + cand.url;
            if (seenCand[cKey]) continue;
            seenCand[cKey] = true;
            if (ci > 0) await new Promise(function (r) { setTimeout(r, 450); });

            try {
                var built = buildCandidateRequest(cand);
                var resp = await origFetch(built.url, built.init);
                if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
                    return {
                        ok: false,
                        blocked: true,
                        blockedKind: resp.status === 429 ? 'rate_limit' : 'auth',
                        status: resp.status,
                        message: resp.status === 429
                            ? 'Shopee tạm giới hạn tốc độ API (429).'
                            : 'Phiên Shopee Affiliate đã hết hạn hoặc cần đăng nhập lại trên Web Tools.',
                        offers: [],
                        shops: [],
                        shopsAdded: 0,
                        totalShops: Object.keys(state.capturedShops || {}).length
                    };
                }
                if (!resp.ok) continue;
                var ct = String(resp.headers.get('content-type') || '');
                if (!ct.includes('json')) {
                    try {
                        var htmlPreview = String(await resp.text() || '').slice(0, 1200).toLowerCase();
                        var isVerifyTimedOutHtml =
                            htmlPreview.includes('verification timed out');
                        var isUnavailableHtml =
                            !isVerifyTimedOutHtml && (
                                htmlPreview.includes('page unavailable') ||
                                htmlPreview.includes('sorry, something went wrong') ||
                                htmlPreview.includes('trang không khả dụng')
                            );
                        var isCaptchaHtml =
                            !isVerifyTimedOutHtml && !isUnavailableHtml && (
                                htmlPreview.includes('verify to continue') ||
                                htmlPreview.includes('captcha-delivery') ||
                                htmlPreview.includes('g-recaptcha') ||
                                htmlPreview.includes('hcaptcha')
                            );
                        if (isVerifyTimedOutHtml || isUnavailableHtml || isCaptchaHtml) {
                            return {
                                ok: false,
                                blocked: true,
                                blockedKind: (isVerifyTimedOutHtml || isCaptchaHtml) ? 'captcha' : 'unavailable',
                                status: resp.status,
                                message: isVerifyTimedOutHtml
                                    ? 'Phiên xác minh của Shopee đã hết hạn ("Timeout Error: Verification timed out. Try again later."). Tiến độ đã được giữ lại — vui lòng quay lại Shopee Affiliate thủ công và nghỉ một lúc trước khi bấm Tiếp tục.'
                                    : isCaptchaHtml
                                      ? 'Shopee đang yêu cầu xác minh bảo mật trên Web Tools. Vui lòng xác minh thủ công rồi bấm Tiếp tục.'
                                      : 'Shopee tạm trả về trang "Page Unavailable" (quá tải hoặc gián đoạn mạng). Đang giữ kết nối và tiến độ...',
                                offers: [],
                                shopsAdded: 0,
                                totalShops: Object.keys(state.capturedShops || {}).length
                            };
                        }
                    } catch (_) {}
                    continue;
                }
                var json = await resp.json();
                if (json && (json.code === 401 || json.code === 403 || json.error === 'captcha')) {
                    return { ok: false, blocked: true, blockedKind: json.error === 'captcha' ? 'captcha' : 'auth', status: json.code || 403, offers: [], shopsAdded: 0, totalShops: Object.keys(state.capturedShops || {}).length };
                }
                if (json && typeof json.code === 'number' && json.code !== 0 && !json.data) {
                    continue;
                }

                var beforeOfferKeys = {};
                Object.keys(state.offersMap || {}).forEach(function (k) { beforeOfferKeys[k] = true; });
                var beforeShopKeys = {};
                Object.keys(state.capturedShops || {}).forEach(function (k) { beforeShopKeys[k] = true; });
                var beforeShopsCount = Object.keys(beforeShopKeys).length;
                state._scanShopsSeen = 0;
                var offersFound = h.scanJsonForOffers(json, built.url, 0);
                var shopsSeen = state._scanShopsSeen || 0;
                var afterShopKeys = Object.keys(state.capturedShops || {});
                var afterShopsCount = afterShopKeys.length;
                var shopsAdded = Math.max(0, afterShopsCount - beforeShopsCount);
                var newShops = [];
                for (var sk = 0; sk < afterShopKeys.length; sk++) {
                    var sidKey = afterShopKeys[sk];
                    var shopObj = state.capturedShops[sidKey];
                    if (shopObj && shopObj.id && !beforeShopKeys[sidKey]) {
                        newShops.push(shopObj);
                    }
                }

                var newOffers = [];
                Object.keys(state.offersMap || {}).forEach(function (k) {
                    if (!beforeOfferKeys[k] && state.offersMap[k]) {
                        newOffers.push(state.offersMap[k]);
                    }
                });
                state.dirtyKeys = {};

                var flags = detectPaginationFlags(json, 0);
                var hasAnyData = offersFound > 0 || shopsSeen > 0 || flags.totalCount > 0 || flags.hasMore === true;
                if (!hasAnyData && pageIndex === 0) {
                    continue;
                }

                state.workingShopListEndpoint = cand;
                return {
                    ok: true,
                    status: resp.status,
                    endpointUrl: built.url,
                    offers: newOffers,
                    shops: newShops,
                    offersFound: offersFound,
                    shopsSeen: shopsSeen,
                    shopsAdded: shopsAdded,
                    totalShops: afterShopsCount,
                    pageSize: built.useLimit || pageSize,
                    hasMore: flags.hasMore,
                    totalCount: flags.totalCount
                };
            } catch (_) {}
        }

        return { ok: false, offers: [], shopsAdded: 0, totalShops: Object.keys(state.capturedShops || {}).length };
    } catch (e) {
        return { ok: false, offers: [], shopsAdded: 0, totalShops: 0, error: String(e && e.message || e) };
    }
})();
`;
}

function buildFetchApiSlicePageScript(
    apiMeta: { url: string; method: string; body?: string } | null,
    variant: { label: string; categoryId?: string; sortType?: number; listType?: number; shopId?: string; shopName?: string; offerId?: string; extraRate?: number; trace?: string },
    pageIndex: number,
    pageSize = 20,
): string {
    const payload = JSON.stringify({ apiMeta, variant, pageIndex, pageSize });
    return `
(async function () {
    try {
        var h = window.__aiTypeShopeeHelpers;
        var state = window.__aiTypeShopeeOfferState || {};
        if (!h || !h.normalizeRawOffer) return { ok: false, offers: [], error: 'Hook chưa sẵn sàng' };
        if (h.checkBlockedPage) {
            var slicePageBlk = h.checkBlockedPage();
            if (slicePageBlk) {
                return { ok: false, blocked: true, blockedKind: slicePageBlk.blocked, message: slicePageBlk.message, offers: [] };
            }
        }

        var cfg = ${payload};
        var apiMeta = cfg.apiMeta || null;
        var variant = cfg.variant || {};
        var pageIndex = Math.max(0, Number(cfg.pageIndex) || 0);
        var pageSize = Math.max(10, Math.min(50, Number(cfg.pageSize) || 20));
        var origFetch = window.__aiTypeOrigFetch || window.fetch;

        function getCookie(name) {
            var m = document.cookie.match(new RegExp('(?:^|;\\\\s*)' + name + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : '';
        }

        function collectNormalizedOffers(node, sourceUrl, out, seen, depth) {
            if (!node || typeof node !== 'object' || depth > 7) return;
            if (Array.isArray(node)) {
                for (var i = 0; i < node.length; i++) {
                    var cleanShopName = String(variant.shopName || '').trim();
                    var parentContext = variant.shopId ? {
                        shop_id: variant.shopId,
                        shop_name: cleanShopName,
                        offerId: variant.offerId || ''
                    } : null;
                    var norm = h.normalizeRawOffer(node[i], sourceUrl, parentContext);
                    if (norm && norm.id && !seen[norm.id]) {
                        if (variant.categoryId && !norm.category_id) norm.category_id = String(variant.categoryId);
                        if (variant.categoryId && variant.label && !norm.category_name) norm.category_name = String(variant.label);
                        if (variant.shopId && !norm.shop_id) norm.shop_id = String(variant.shopId);
                        if (variant.shopId && cleanShopName && !norm.shop_name) norm.shop_name = cleanShopName;
                        if (variant.extraRate && norm.commission_rate === 0 && !norm.seller_commission_rate && !norm.shopee_commission_rate) {
                            norm.seller_commission_rate = variant.extraRate;
                            norm.extra_commission_rate = variant.extraRate;
                            norm.commission_rate = variant.extraRate;
                        }
                        seen[norm.id] = true;
                        out.push(norm);
                    } else if (node[i] && typeof node[i] === 'object' && depth < 5) {
                        collectNormalizedOffers(node[i], sourceUrl, out, seen, depth + 1);
                    }
                }
                return;
            }
            var ks = Object.keys(node);
            for (var k = 0; k < ks.length; k++) {
                var v = node[ks[k]];
                if (v && typeof v === 'object') {
                    collectNormalizedOffers(v, sourceUrl, out, seen, depth + 1);
                }
            }
        }

        function detectPaginationFlags(node, depth) {
            var res = { hasMore: null, totalCount: 0 };
            if (!node || typeof node !== 'object' || depth > 5) return res;
            if (typeof node.has_more === 'boolean') res.hasMore = node.has_more;
            if (typeof node.hasNextPage === 'boolean') res.hasMore = node.hasNextPage;
            if (typeof node.total_count === 'number' && node.total_count > 0) res.totalCount = node.total_count;
            else if (typeof node.totalCount === 'number' && node.totalCount > 0) res.totalCount = node.totalCount;
            var ks = Object.keys(node);
            for (var i = 0; i < ks.length; i++) {
                var v = node[ks[i]];
                if (v && typeof v === 'object' && !Array.isArray(v)) {
                    var sub = detectPaginationFlags(v, depth + 1);
                    if (res.hasMore === null && sub.hasMore !== null) res.hasMore = sub.hasMore;
                    if (!res.totalCount && sub.totalCount) res.totalCount = sub.totalCount;
                }
            }
            return res;
        }

        var csrf = getCookie('csrftoken');
        var baseHeaders = {
            Accept: 'application/json, text/plain, */*',
            'affiliate-program-type': '1'
        };
        if (csrf) {
            baseHeaders['csrf-token'] = csrf;
            baseHeaders['x-csrftoken'] = csrf;
        }

        function buildRequestFromMeta(meta, candOpts) {
            var opts = candOpts || {};
            var headers = Object.assign({}, baseHeaders);
            var method = String((meta && meta.method) || 'GET').toUpperCase();
            if (method === 'GET' && meta && meta.url) {
                var u = new URL(meta.url, location.origin);
                var sp = u.searchParams;
                var limitParam = sp.has('page_limit') ? 'page_limit' : (sp.has('limit') ? 'limit' : 'page_limit');
                var existingLimit = Number(sp.get(limitParam) || 0);
                var useLimit = variant.shopId ? pageSize : ((existingLimit >= 10 && existingLimit <= 50) ? existingLimit : pageSize);
                sp.set(limitParam, String(useLimit));

                if (sp.has('page_offset')) sp.set('page_offset', String(pageIndex * useLimit));
                else if (sp.has('offset')) sp.set('offset', String(pageIndex * useLimit));
                else if (sp.has('page_num')) sp.set('page_num', String(pageIndex + 1));
                else if (sp.has('page')) sp.set('page', String(pageIndex + 1));
                else sp.set('page_offset', String(pageIndex * useLimit));

                if (variant.shopId) {
                    sp.delete('match_id');
                    sp.delete('cat_id');
                    sp.delete('category_id');
                    sp.delete('keyword');
                    sp.delete('q');
                    sp.delete('shop_id');
                    sp.delete('shopid');
                    sp.delete('offer_id');
                    if (opts.useMatchId) {
                        if (opts.listType !== undefined) {
                            sp.set('list_type', String(opts.listType));
                        } else if (!sp.has('list_type')) {
                            sp.set('list_type', '5');
                        }
                        if (opts.matchType !== undefined) {
                            sp.set('match_type', String(opts.matchType));
                        } else if (!sp.has('match_type') && sp.get('list_type') === '5') {
                            sp.set('match_type', '1');
                        }
                        sp.set('match_id', String(variant.shopId));
                        if (variant.sortType !== undefined) {
                            sp.set('sort_type', String(variant.sortType));
                        }
                        if (variant.trace && !sp.has('trace')) {
                            try {
                                var rawTrace = String(variant.trace).trim();
                                var traceJson = rawTrace.startsWith('{') ? rawTrace : atob(rawTrace.replace(/-/g, '+').replace(/_/g, '/'));
                                if (traceJson && traceJson.startsWith('{')) sp.set('trace', traceJson);
                            } catch (_) {}
                        }
                    } else if (opts.useKeyword && variant.shopName) {
                        sp.set('list_type', String(opts.listType !== undefined ? opts.listType : 0));
                        sp.set('keyword', String(variant.shopName));
                    } else {
                        if (sp.get('list_type') === '3') sp.set('list_type', '0');
                        sp.set('shop_id', String(variant.shopId));
                        if (variant.offerId) sp.set('offer_id', String(variant.offerId));
                    }
                } else {
                    if (variant.listType !== undefined) {
                        if (sp.has('listType')) sp.set('listType', String(variant.listType));
                        else sp.set('list_type', String(variant.listType));
                    }
                    if (variant.sortType !== undefined) {
                        if (sp.has('sortType')) sp.set('sortType', String(variant.sortType));
                        else sp.set('sort_type', String(variant.sortType));
                    }
                    if (variant.categoryId) {
                        if (sp.has('match_id')) sp.set('match_id', String(variant.categoryId));
                        else if (sp.has('category_id')) sp.set('category_id', String(variant.categoryId));
                        else sp.set('cat_id', String(variant.categoryId));
                    }
                }
                return { url: u.toString(), init: { method: 'GET', credentials: 'include', headers: headers }, pageSize: useLimit };
            }
            if (method === 'POST' && meta && meta.url && meta.body) {
                headers['Content-Type'] = 'application/json; charset=UTF-8';
                var parsedBody = JSON.parse(meta.body);
                var vars = (parsedBody && typeof parsedBody === 'object' && parsedBody.variables && typeof parsedBody.variables === 'object')
                    ? parsedBody.variables
                    : parsedBody;
                if (vars && typeof vars === 'object') {
                    if ('page' in vars) vars.page = pageIndex + 1;
                    else if ('pageNum' in vars) vars.pageNum = pageIndex + 1;
                    else if ('page_num' in vars) vars.page_num = pageIndex + 1;
                    else if ('offset' in vars) vars.offset = pageIndex * pageSize;
                    else if ('page_offset' in vars) vars.page_offset = pageIndex * pageSize;
                    else vars.page = pageIndex + 1;

                    if (variant.shopId) {
                        var sidNum = Number(variant.shopId);
                        var sidVal = isFinite(sidNum) ? sidNum : variant.shopId;
                        delete vars.matchId;
                        delete vars.category_id;
                        delete vars.cat_id;
                        delete vars.keyword;
                        if ('shop_id' in vars) vars.shop_id = sidVal;
                        else if ('shopId' in vars) vars.shopId = sidVal;
                        else vars.shop_id = sidVal;
                        if (variant.offerId) {
                            var oidNum = Number(variant.offerId);
                            var oidVal = isFinite(oidNum) ? oidNum : variant.offerId;
                            if ('offer_id' in vars) vars.offer_id = oidVal;
                            else if ('offerId' in vars) vars.offerId = oidVal;
                        }
                    } else {
                        if (variant.listType !== undefined) {
                            if ('list_type' in vars) vars.list_type = variant.listType;
                            else vars.listType = variant.listType;
                        }
                        if (variant.sortType !== undefined) {
                            if ('sort_type' in vars) vars.sort_type = variant.sortType;
                            else vars.sortType = variant.sortType;
                        }
                        if (variant.categoryId) {
                            var cidNum = Number(variant.categoryId);
                            var cidVal = isFinite(cidNum) ? cidNum : variant.categoryId;
                            if ('matchId' in vars) vars.matchId = cidVal;
                            else if ('category_id' in vars) vars.category_id = cidVal;
                            else if ('cat_id' in vars) vars.cat_id = cidVal;
                            else vars.matchId = cidVal;
                        }
                    }
                }
                return {
                    url: new URL(meta.url, location.origin).toString(),
                    init: { method: 'POST', credentials: 'include', headers: headers, body: JSON.stringify(parsedBody) },
                    pageSize: pageSize
                };
            }
            return null;
        }

        function buildGqlProductByShopRequest() {
            var headers = Object.assign({}, baseHeaders, { 'Content-Type': 'application/json; charset=UTF-8' });
            var sidNum = Number(variant.shopId);
            var gqlBody = {
                operationName: 'productOfferV2',
                query: 'query productOfferV2($shopId: Int64, $page: Int, $limit: Int) { productOfferV2(shopId: $shopId, page: $page, limit: $limit) { nodes { itemId shopId productName shopName commissionRate sellerCommissionRate shopeeCommissionRate commission price priceMin priceMax sales ratingStar imageUrl productLink offerLink productCatIds periodStartTime periodEndTime } pageInfo { page limit hasNextPage } } }',
                variables: { shopId: isFinite(sidNum) ? sidNum : variant.shopId, page: pageIndex + 1, limit: pageSize }
            };
            return {
                url: location.origin + '/api/v3/gql?q=productOfferV2',
                init: { method: 'POST', credentials: 'include', headers: headers, body: JSON.stringify(gqlBody) },
                pageSize: pageSize
            };
        }

        var candidates = [];
        if (variant.shopId) {
            if (state.workingShopProductEndpoint && !state.workingShopProductEndpoint.useKeyword && state.workingShopProductEndpoint.tag !== 'rest_keyword_shop') {
                candidates.push(state.workingShopProductEndpoint);
            } else if (state.workingShopProductEndpoint) {
                state.workingShopProductEndpoint = null;
            }
            if (state.lastShopProductApi && state.lastShopProductApi.url) {
                var spu = String(state.lastShopProductApi.url);
                var spuListType;
                var spuMatchType;
                var spuHasMatchId = false;
                try {
                    var spParsed = new URL(spu, location.origin).searchParams;
                    spuHasMatchId = spParsed.has('match_id');
                    if (spParsed.has('list_type')) spuListType = Number(spParsed.get('list_type'));
                    if (spParsed.has('match_type')) spuMatchType = Number(spParsed.get('match_type'));
                } catch (_) {}
                candidates.push({
                    kind: 'meta',
                    tag: 'sniffed_shop_product_api',
                    meta: state.lastShopProductApi,
                    useMatchId: spuHasMatchId,
                    matchType: isFinite(spuMatchType) ? spuMatchType : undefined,
                    listType: isFinite(spuListType) ? spuListType : undefined
                });
            }
            // Endpoint chuẩn của trang chi tiết /offer/brand_offer/{id} (xác minh từ network thật của Shopee)
            candidates.push({
                kind: 'meta',
                tag: 'rest_brand_match_lt5_mt1',
                meta: { url: '/api/v3/offer/product/list?list_type=5&match_type=1&sort_type=5&client_type=1', method: 'GET' },
                useMatchId: true,
                matchType: 1,
                listType: 5
            });
            var prodApi = state.lastProductListApi || apiMeta;
            if (prodApi && prodApi.url) {
                var pl = String(prodApi.url).toLowerCase();
                if (pl.includes('/product/list') || pl.includes('product_offer') || pl.includes('productoffer') || (prodApi.body && String(prodApi.body).toLowerCase().includes('productoffer'))) {
                    candidates.push({ kind: 'meta', tag: 'captured_prod_match', meta: prodApi, useMatchId: true, listType: 4 });
                    candidates.push({ kind: 'meta', tag: 'captured_prod_shop', meta: prodApi });
                }
            }
            candidates.push({
                kind: 'meta',
                tag: 'rest_match_id_lt4',
                meta: { url: '/api/v3/offer/product/list?list_type=4&sort_type=1&client_type=1', method: 'GET' },
                useMatchId: true,
                listType: 4
            });
            candidates.push({
                kind: 'meta',
                tag: 'rest_shop_id_lt0',
                meta: { url: '/api/v3/offer/product/list?list_type=0&sort_type=1&client_type=1', method: 'GET' }
            });
            candidates.push({
                kind: 'meta',
                tag: 'brand_offer_products',
                meta: { url: '/api/v3/offer/brand_offer/product/list?client_type=1', method: 'GET' }
            });
            candidates.push({
                kind: 'meta',
                tag: 'shop_offer_products',
                meta: { url: '/api/v3/offer/shop_offer/product/list?client_type=1', method: 'GET' }
            });
            candidates.push({ kind: 'gql_product_by_shop', tag: 'gql_productOfferV2', url: '/api/v3/gql?q=productOfferV2' });
            if (variant.shopName && String(variant.shopName).trim().length >= 2) {
                candidates.push({
                    kind: 'meta',
                    tag: 'rest_keyword_shop',
                    meta: { url: '/api/v3/offer/product/list?list_type=0&sort_type=1&client_type=1', method: 'GET' },
                    useKeyword: true,
                    listType: 0
                });
            }
        } else if (apiMeta && apiMeta.url) {
            candidates.push({ kind: 'meta', tag: 'category_meta', meta: apiMeta });
        } else {
            return { ok: false, offers: [], error: 'Chưa bắt được API danh sách sản phẩm' };
        }

        var seenCand = {};
        var sawStrictEmptyHealthyJson = false;
        var sawStrictMismatch = false;
        var sawRequestError = false;
        var lastErrMsg = '';
        var targetShopId = variant.shopId ? String(variant.shopId).trim() : '';
        for (var ci = 0; ci < candidates.length; ci++) {
            var cand = candidates[ci];
            var cKey = (cand.tag || cand.kind) + '|' + ((cand.meta && cand.meta.url) || cand.url || '') + '|' + (cand.useMatchId ? 'm' : (cand.useKeyword ? 'k' : 's'));
            if (seenCand[cKey]) continue;
            seenCand[cKey] = true;
            if (ci > 0) await new Promise(function (r) { setTimeout(r, 450); });

            try {
                var built = cand.kind === 'gql_product_by_shop'
                    ? buildGqlProductByShopRequest()
                    : buildRequestFromMeta(cand.meta, cand);
                if (!built) continue;

                var resp = await origFetch(built.url, built.init);
                if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
                    return {
                        ok: false,
                        blocked: true,
                        blockedKind: resp.status === 429 ? 'rate_limit' : 'auth',
                        status: resp.status,
                        message: resp.status === 429
                            ? 'Shopee tạm giới hạn tốc độ API (429).'
                            : 'Phiên Shopee Affiliate đã hết hạn hoặc cần đăng nhập lại trên Web Tools.',
                        offers: []
                    };
                }
                if (!resp.ok) {
                    sawRequestError = true;
                    lastErrMsg = 'HTTP ' + resp.status;
                    continue;
                }
                var ct = String(resp.headers.get('content-type') || '');
                if (!ct.includes('json')) {
                    try {
                        var respHtml = String(await resp.text() || '').slice(0, 2000).toLowerCase();
                        var isVerifyTimedOutResp =
                            respHtml.includes('verification timed out');
                        var isCaptchaResp =
                            !isVerifyTimedOutResp && (
                                respHtml.includes('verify/captcha') ||
                                respHtml.includes('sec_verify') ||
                                respHtml.includes('arkoselabs') ||
                                respHtml.includes('verify you are human') ||
                                respHtml.includes('verify to continue') ||
                                respHtml.includes('captcha-delivery') ||
                                respHtml.includes('g-recaptcha') ||
                                respHtml.includes('hcaptcha')
                            );
                        var isUnavailableResp =
                            !isVerifyTimedOutResp && !isCaptchaResp && (
                                respHtml.includes('page unavailable') ||
                                respHtml.includes('sorry, something went wrong') ||
                                respHtml.includes('trang không khả dụng')
                            );
                        if (isVerifyTimedOutResp || isUnavailableResp || isCaptchaResp) {
                            return {
                                ok: false,
                                blocked: true,
                                blockedKind: (isVerifyTimedOutResp || isCaptchaResp) ? 'captcha' : 'unavailable',
                                status: resp.status,
                                message: isVerifyTimedOutResp
                                    ? 'Phiên xác minh của Shopee đã hết hạn ("Timeout Error: Verification timed out. Try again later."). Tiến độ đã được giữ lại — vui lòng quay lại Shopee Affiliate thủ công và nghỉ một lúc trước khi bấm Tiếp tục.'
                                    : isCaptchaResp
                                      ? 'Shopee đang yêu cầu xác minh bảo mật trên Web Tools. Vui lòng xác minh thủ công rồi bấm Tiếp tục.'
                                      : 'Shopee tạm trả về trang "Page Unavailable" (quá tải hoặc gián đoạn mạng). Đang giữ kết nối và tiến độ...',
                                offers: []
                            };
                        }
                    } catch (_) {}
                    if (!variant.shopId) {
                        return { ok: false, blocked: true, status: resp.status, offers: [] };
                    }
                    lastErrMsg = 'Phản hồi không phải JSON (HTTP ' + resp.status + ')';
                    continue;
                }
                var json = await resp.json();
                if (json && (json.code === 401 || json.code === 403 || json.error === 'captcha')) {
                    return { ok: false, blocked: true, blockedKind: json.error === 'captcha' ? 'captcha' : 'auth', status: json.code || 403, offers: [] };
                }
                if (json && typeof json.code === 'number' && json.code !== 0 && !json.data) {
                    lastErrMsg = 'Shopee API code ' + json.code + (json.msg ? ': ' + String(json.msg).slice(0, 80) : '');
                    continue;
                }

                var rawOut = [];
                var seen = {};
                collectNormalizedOffers(json, built.url || location.href, rawOut, seen, 0);
                var flags = detectPaginationFlags(json, 0);

                // Khi quét theo shopId: CHỈ giữ sản phẩm thuộc đúng shop đó để không bị khóa nhầm vào endpoint bỏ qua bộ lọc shop_id
                var out = rawOut;
                var rawCount = rawOut.length;
                if (targetShopId && rawOut.length > 0) {
                    out = rawOut.filter(function (it) {
                        return it && String(it.shop_id || '').trim() === targetShopId;
                    });
                    if (out.length === 0) {
                        if (!cand.useKeyword) {
                            sawStrictMismatch = true;
                            if (!lastErrMsg) {
                                lastErrMsg = 'Endpoint trả sản phẩm shop khác (không lọc đúng shop_id)';
                            }
                            if (state.workingShopProductEndpoint && state.workingShopProductEndpoint.tag === cand.tag) {
                                state.workingShopProductEndpoint = null;
                            }
                        }
                        continue;
                    }
                    // Chỉ cache làm workingShopProductEndpoint khi KHÔNG phải tìm theo từ khóa và >= 80% item thuộc đúng shop_id
                    if (!state.workingShopProductEndpoint && !cand.useKeyword && out.length >= Math.ceil(rawOut.length * 0.8)) {
                        state.workingShopProductEndpoint = cand;
                    }
                } else if (targetShopId && rawCount === 0) {
                    if (!cand.useKeyword) {
                        sawStrictEmptyHealthyJson = true;
                        // Nếu endpoint chuẩn/đã xác minh lọc đúng shop_id trả về JSON rỗng hợp lệ -> dừng ngay, không bắn thêm 7 endpoint dự phòng
                        if (
                            cand.tag === 'rest_brand_match_lt5_mt1' ||
                            cand.tag === 'sniffed_shop_product_api' ||
                            (state.workingShopProductEndpoint && state.workingShopProductEndpoint.tag === cand.tag)
                        ) {
                            return {
                                ok: true,
                                status: resp.status,
                                offers: [],
                                rawCount: 0,
                                endpointTag: 'empty_shop',
                                pageSize: built.pageSize || pageSize,
                                hasMore: false,
                                totalCount: 0
                            };
                        }
                    }
                    if (pageIndex === 0 && !state.workingShopProductEndpoint) {
                        continue;
                    }
                }

                // Nếu endpoint đã xác minh hoạt động đúng shop_id nhưng trả 0 sản phẩm cho shop này -> shop thực sự trống, không thử thêm 7 endpoint thừa nữa
                return {
                    ok: true,
                    status: resp.status,
                    offers: out,
                    rawCount: rawCount,
                    endpointTag: cand.tag || cand.kind,
                    pageSize: built.pageSize || pageSize,
                    hasMore: flags.hasMore,
                    totalCount: flags.totalCount
                };
            } catch (fe) {
                sawRequestError = true;
                lastErrMsg = String((fe && fe.message) || fe || 'Lỗi kết nối');
            }
        }

        // Nếu có ít nhất 1 endpoint lọc shop_id trả JSON 200 rỗng hợp lệ (dù endpoint dự phòng / keyword có trả shop khác) -> coi là shop trống hợp lệ
        if (sawStrictEmptyHealthyJson) {
            return {
                ok: true,
                status: 200,
                offers: [],
                rawCount: 0,
                endpointTag: 'empty_shop',
                pageSize: pageSize,
                hasMore: false,
                totalCount: 0
            };
        }
        return {
            ok: false,
            offers: [],
            emptyReason: sawStrictMismatch && !sawRequestError ? 'mismatch_shop_id' : 'request_failed',
            error: lastErrMsg || (sawStrictMismatch ? 'API không lọc đúng shop_id' : 'Không nhận được phản hồi hợp lệ từ Shopee')
        };
    } catch (e) {
        return { ok: false, offers: [], error: String(e && e.message || e) };
    }
})();
`;
}

@Injectable({
    providedIn: 'root',
})
export class ShopeeOffersService {
    private readonly year = 2023;
    private config: AppConfig;
    private user: User;
    private _cancelRequested = false;
    private _syncRunId = 0;
    private _syncAbortController: AbortController | null = null;
    private _stopWatchdogTimer: any = null;

    private _syncStateSubject = new BehaviorSubject<ShopeeOfferSyncState>({
        ...INITIAL_SYNC_STATE,
    });
    public readonly syncState$ = this._syncStateSubject.asObservable();

    constructor(
        private http: HttpClient,
        private _h: HelperService,
        private _userService: UserService,
        private _fuseConfigService: FuseConfigService,
        private multiAccountService: MultiAccountService,
        private toastr: ToastrService,
    ) {
        this._userService.user$.subscribe((user: User) => {
            this.user = user;
        });
        this._fuseConfigService.config$.subscribe((config: AppConfig) => {
            this.config = config;
        });
    }

    get currentState(): ShopeeOfferSyncState {
        return this._syncStateSubject.value;
    }

    private updateState(patch: Partial<ShopeeOfferSyncState>): void {
        this._syncStateSubject.next({
            ...this._syncStateSubject.value,
            ...patch,
        });
    }

    private clearStopWatchdog(): void {
        if (this._stopWatchdogTimer) {
            clearTimeout(this._stopWatchdogTimer);
            this._stopWatchdogTimer = null;
        }
    }

    dismissStatusMessage(): void {
        this.updateState({ lastFinishedMessage: '', error: '', waitingManualVerify: false, reconnecting: false });
    }

    stopSync(force = false): void {
        const cur = this._syncStateSubject.value;
        if (!cur.isSyncing) {
            return;
        }
        if (force || cur.stopping) {
            this.forceStopSync('Đã ép dừng ngay tiến trình đồng bộ Shopee Offer.');
            return;
        }
        this._cancelRequested = true;
        try {
            this._syncAbortController?.abort();
        } catch (_) {}
        this.updateState({
            stopping: true,
            statusText: 'Đang dừng và lưu sản phẩm đã thu thập... (bấm lần nữa để ép dừng ngay)',
        });

        // Watchdog: nếu Web Tools / mạng quá lag không kịp thoát sau 4 giây thì tự động ép dừng để không bị treo vĩnh viễn
        this.clearStopWatchdog();
        const targetRunId = this._syncRunId;
        this._stopWatchdogTimer = setTimeout(() => {
            if (this._syncRunId === targetRunId && this._syncStateSubject.value.isSyncing) {
                this.forceStopSync('Đã tự động ép dừng đồng bộ do Web Tools phản hồi chậm.');
            }
        }, 4000);
    }

    forceStopSync(reason = 'Đã dừng đồng bộ Shopee Offer.', silent = false): void {
        this.clearStopWatchdog();
        this._syncRunId += 1;
        this._cancelRequested = true;
        try {
            this._syncAbortController?.abort();
        } catch (_) {}
        this._syncAbortController = null;

        const cur = this._syncStateSubject.value;
        const savedCount = Math.max(cur.savedServerCount || 0, cur.savedLocalCount || 0);
        const msg =
            reason ||
            (savedCount > 0
                ? `Đã dừng đồng bộ (đã lưu ${savedCount} sản phẩm vào DB).`
                : 'Đã dừng đồng bộ Shopee Offer.');

        this.updateState({
            isSyncing: false,
            stopping: false,
            statusText: '',
            lastFinishedMessage: silent ? '' : msg,
            error: '',
        });

        if (!silent && msg) {
            this.toastr.info(msg, 'Đồng bộ Shopee Offer', { timeOut: 4500 });
        }
    }

    async restartSyncFromWebview(
        webview: any,
        reloadPage = true,
        options?: ShopeeOfferSyncOptions,
    ): Promise<void> {
        if (!webview || typeof webview.executeJavaScript !== 'function') {
            this.forceStopSync('', true);
            this.toastr.warning('Không tìm thấy cửa sổ Web Tools đang mở Shopee Affiliate.');
            return;
        }

        const effectiveOptions: ShopeeOfferSyncOptions = options || {
            mode: this._syncStateSubject.value.mode || 'multi_category',
            keepExisting: true,
        };

        // Hủy ngay tiến trình cũ (kể cả khi đang treo/lag)
        this.forceStopSync('', true);

        if (reloadPage && typeof webview.loadURL === 'function') {
            try {
                if (typeof webview.stop === 'function') {
                    webview.stop();
                }
            } catch (_) {}
            this.updateState({
                statusText: 'Đang tải lại trang Shopee Affiliate để khởi động lại đồng bộ...',
                lastFinishedMessage: '',
                error: '',
            });
            try {
                if (effectiveOptions.mode === 'current_view') {
                    if (typeof webview.reload === 'function') webview.reload();
                } else {
                    webview.loadURL('https://affiliate.shopee.vn/offer/product_offer');
                }
            } catch (_) {}
            await this.sleep(1000);
        }

        await this.syncAllFromWebview(webview, effectiveOptions);
    }

    private raceWithAbortAndTimeout<T>(
        promise: Promise<T>,
        timeoutMs: number,
        signal?: AbortSignal,
        timeoutMsg = 'Hết thời gian chờ phản hồi từ Web Tools',
    ): Promise<T> {
        if (signal?.aborted) {
            return Promise.reject(new Error('SYNC_ABORTED'));
        }
        return new Promise<T>((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                if (timer) clearTimeout(timer);
                if (signal && onAbort) {
                    signal.removeEventListener('abort', onAbort);
                }
            };
            const onAbort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error('SYNC_ABORTED'));
            };
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error(timeoutMsg));
            }, timeoutMs);

            if (signal) {
                signal.addEventListener('abort', onAbort, { once: true });
            }

            Promise.resolve(promise).then(
                (val) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    resolve(val);
                },
                (err) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    reject(err);
                },
            );
        });
    }

    private execJsWithTimeout(
        webview: any,
        script: string,
        timeoutMs = 15000,
        signal?: AbortSignal,
    ): Promise<any> {
        return this.raceWithAbortAndTimeout(
            webview.executeJavaScript(script),
            timeoutMs,
            signal,
            'Trang Shopee Affiliate phản hồi quá chậm (timeout thực thi script).',
        );
    }

    private getUsername(): string {
        return (
            this.user?.name ||
            this.multiAccountService.getItem('username') ||
            localStorage.getItem('username') ||
            'admin'
        );
    }

    private getActiveToken(): string | null {
        const raw = this.multiAccountService.getItem('active_info');
        if (!raw) return null;
        const parsed = AuthUtils._getActiveInfo(raw);
        return parsed?.user?.appToken || null;
    }

    private getApiBase(): string | null {
        const serverKey = this.user?.server;
        if (!this.config?.settings?.api || !serverKey) return null;
        return this.config.settings.api[serverKey] || null;
    }

    async installWebviewHook(webview: any, signal?: AbortSignal): Promise<boolean> {
        if (!webview || typeof webview.executeJavaScript !== 'function') {
            return false;
        }
        try {
            const ok = await this.execJsWithTimeout(webview, SHOPEE_OFFER_HOOK_SCRIPT, 10000, signal);
            return !!ok;
        } catch (_) {
            return false;
        }
    }

    async persistBatch(
        offers: ShopeeOfferItem[],
        username: string,
        sourceUrl: string,
        timeoutMs = 15000,
        replaceImages = false,
    ): Promise<{
        serverSaved: number;
        localSaved: number;
        totalInDb: number;
        serverOk: boolean;
        localOk: boolean;
        error?: string;
    }> {
        if (!offers || offers.length === 0) {
            return { serverSaved: 0, localSaved: 0, totalInDb: 0, serverOk: false, localOk: false };
        }

        // Gỡ khỏi danh sách đã xóa cục bộ nếu người dùng gắn lại / đồng bộ lại sản phẩm
        this.unmarkOffersDeletedLocally(username, offers);

        let serverSaved = 0;
        let localSaved = 0;
        let totalInDb = 0;
        let serverOk = false;
        let localOk = false;
        let lastError = '';

        const electron = (window as any).electron;
        const apiBase = this.getApiBase();
        const appToken = this.getActiveToken();
        const hasLocalBridge = typeof electron?.saveLocalShopeeOffers === 'function';

        // Lưu SQLite cục bộ và đồng bộ server song song để server chậm/lỗi không bao giờ làm chậm hoặc mất bản ghi cục bộ
        const localPromise = hasLocalBridge
            ? (async () => {
                  try {
                      const localPayload: any = {
                          username,
                          sourceUrl,
                          offers,
                      };
                      if (replaceImages) {
                          localPayload.replaceImages = true;
                      }
                      const localRes: any = await this.raceWithAbortAndTimeout(
                          electron.saveLocalShopeeOffers(localPayload),
                          timeoutMs,
                          undefined,
                          'Lưu SQLite cục bộ quá thời gian chờ',
                      );
                      if (localRes?.success) {
                          localOk = true;
                          localSaved = Number(localRes.saved ?? offers.length) || 0;
                          if (typeof localRes.totalInDb === 'number' && localRes.totalInDb > 0) {
                              totalInDb = localRes.totalInDb;
                          }
                      } else {
                          lastError = localRes?.error || 'Lưu SQLite cục bộ thất bại';
                          console.warn('[ShopeeOffersService] saveLocalShopeeOffers thất bại:', lastError);
                      }
                  } catch (e: any) {
                      lastError = e?.message || 'Lỗi lưu SQLite cục bộ';
                      console.warn('[ShopeeOffersService] saveLocalShopeeOffers lỗi:', lastError);
                  }
              })()
            : Promise.resolve();

        const serverPromise =
            apiBase && appToken && this.config?.settings?.gen
                ? (async () => {
                      try {
                          const payload: any = {
                              username,
                              year: this.year,
                              appId: 'ai.typing',
                              appToken,
                              sourceUrl,
                              offers,
                          };
                          if (replaceImages) {
                              payload.replaceImages = true;
                          }
                          const res: any = await firstValueFrom(
                              this.http
                                  .post<any>(
                                      `${apiBase}/crawl/shopee/offers/sync`,
                                      { params: this._h.encrypt(payload, this.config.settings.gen) },
                                      HTTP_OPTIONS,
                                  )
                                  .pipe(
                                      timeout(timeoutMs),
                                      catchError((err) => {
                                          console.warn('[ShopeeOffersService] Đồng bộ server lỗi:', err?.message || err);
                                          return of(null);
                                      }),
                                  ),
                          );
                          const data = res?.data || res;
                          if (data && (data.success || data.uniqueProcessed >= 0)) {
                              serverOk = true;
                              serverSaved = (data.inserted || 0) + (data.updated || 0);
                              if (!totalInDb && typeof data.totalInDb === 'number' && data.totalInDb > 0) {
                                  totalInDb = data.totalInDb;
                              }
                          }
                      } catch (e: any) {
                          console.warn('[ShopeeOffersService] persistBatch server exception:', e?.message || e);
                      }
                  })()
                : Promise.resolve();

        await Promise.all([localPromise, serverPromise]);

        return { serverSaved, localSaved, totalInDb, serverOk, localOk, error: lastError || undefined };
    }

    getImageDedupeKey(rawUrl?: string | null): string {
        const u = String(rawUrl || '').trim();
        if (!u) return '';
        if (u.startsWith('data:')) {
            return `data:${u.length}:${u.slice(0, 64)}:${u.slice(-32)}`;
        }
        const noQuery = u.split('?')[0].split('@')[0];
        const fileKey = (noQuery.split('/file/')[1] || noQuery.split('/').pop() || noQuery).replace(/~tplv-.*$/i, '');
        return fileKey
            .replace(/_tn(?=\.[a-z0-9]+$|$)/i, '')
            .replace(/\.(?:webp|jpg|jpeg|png)$/i, '')
            .toLowerCase();
    }

    private mergeUniqueImageUrls(...lists: Array<string[] | string | undefined>): string[] {
        const seen = new Set<string>();
        const out: string[] = [];
        const pushOne = (raw: any) => {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) return;
            const fk = (u.split('/file/')[1] || u)
                .split('@')[0]
                .split('?')[0]
                .replace(/_tn(?=\.[a-z0-9]+$|$)/i, '')
                .replace(/\.(?:webp|jpg|jpeg|png)$/i, '')
                .toLowerCase();
            if (!seen.has(fk)) {
                seen.add(fk);
                out.push(u);
            }
        };
        for (const item of lists) {
            if (Array.isArray(item)) {
                item.forEach(pushOne);
            } else if (typeof item === 'string') {
                pushOne(item);
            }
        }
        return out.slice(0, 30);
    }

    isRealAffiliateLink(url?: string | null): boolean {
        const s = String(url || '').trim().toLowerCase();
        if (!s || !/^https?:\/\//.test(s)) return false;
        return (
            s.includes('s.shopee.vn/') ||
            s.includes('shope.ee/') ||
            s.includes('shp.ee/') ||
            s.includes('utm_source=an_') ||
            s.includes('utm_medium=affiliates') ||
            s.includes('mmp_pid=an_') ||
            s.includes('vt.tiktok.com/') ||
            s.includes('vm.tiktok.com/') ||
            s.includes('tiktok.com/t/') ||
            s.includes('tiktok.com/view/product/') ||
            s.includes('shop.tiktok.com/')
        );
    }

    getBestAffiliateLink(item?: Partial<ShopeeOfferItem> | null): string {
        if (!item) return '';
        if (this.isRealAffiliateLink(item.short_link)) return String(item.short_link).trim();
        if (this.isRealAffiliateLink(item.offer_link)) return String(item.offer_link).trim();
        return '';
    }

    private getAffiliateConfig(override?: any): {
        shopeeAppId: string;
        shopeeSecret: string;
        shopeeSubId: string;
        shopeeCookie: string;
    } {
        const savedSettings = getSettings() || {};
        const stored = savedSettings?.affiliate || this.multiAccountService.getItem('affiliate_config') || {};
        const merged = { ...(stored || {}), ...(override || {}) };
        return {
            shopeeAppId: String(merged.shopeeAppId || '').trim(),
            shopeeSecret: String(merged.shopeeSecret || '').trim(),
            shopeeSubId: String(merged.shopeeSubId || '').trim(),
            shopeeCookie: String(merged.shopeeCookie || '').trim(),
        };
    }

    findShopeeAffiliateWebview(): any {
        try {
            const container = document.getElementById('webview-container-div');
            if (!container) return null;
            return (
                Array.from(container.querySelectorAll('webview')).find((wv: any) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : '') || wv.getAttribute('src') || '';
                        return u.toLowerCase().includes('affiliate.shopee.vn');
                    } catch (_) {
                        return false;
                    }
                }) || null
            );
        } catch (_) {
            return null;
        }
    }

    private getOfferLookupKey(item: Partial<ShopeeOfferItem>): string {
        if (!item) return '';
        if (item._id) return String(item._id);
        if (item.id) return String(item.id);
        if (item.shop_id && item.item_id) return `offer_${item.shop_id}_${item.item_id}`;
        if (item.item_id) return `offer_${item.item_id}`;
        return String(item.product_link || '');
    }

    private getCanonicalOriginUrl(item: Partial<ShopeeOfferItem>): string {
        const shopId = String(item?.shop_id || '').trim();
        const itemId = String(item?.item_id || '').trim();
        if (shopId && itemId) {
            return `https://shopee.vn/product/${shopId}/${itemId}`;
        }
        return String(item?.product_link || '').trim();
    }

    private async generateAffiliateLinksInWebview(
        webview: any,
        items: ShopeeOfferItem[],
        subId: string,
        signal?: AbortSignal,
    ): Promise<{
        links: Array<{ id: string; item_id: string; shop_id: string; short_link: string; offer_link: string }>;
        needLogin: boolean;
        rateLimited: boolean;
        blockedKind: '' | 'auth' | 'captcha' | 'unavailable' | 'rate_limit';
        error: string;
    }> {
        if (!webview || typeof webview.executeJavaScript !== 'function' || !items.length || signal?.aborted) {
            return { links: [], needLogin: false, rateLimited: false, blockedKind: '', error: '' };
        }
        const batchInput = items
            .map((it) => ({
                id: this.getOfferLookupKey(it),
                item_id: String(it.item_id || ''),
                shop_id: String(it.shop_id || ''),
                originUrl: this.getCanonicalOriginUrl(it),
            }))
            .filter((x) => !!x.originUrl);

        if (batchInput.length === 0) {
            return { links: [], needLogin: false, rateLimited: false, blockedKind: '', error: '' };
        }

        const script = `
        (async function () {
            try {
                var items = ${JSON.stringify(batchInput)};
                var subId = ${JSON.stringify(String(subId || '').trim().slice(0, 64))};
                var isAff = function (raw) {
                    var s = String(raw || '').trim().toLowerCase();
                    if (!s || !(s.startsWith('http://') || s.startsWith('https://'))) return false;
                    return s.includes('s.shopee.vn/') || s.includes('shope.ee/') || s.includes('shp.ee/') || s.includes('utm_source=an_') || s.includes('utm_medium=affiliates') || s.includes('mmp_pid=an_');
                };
                var csrf = '';
                try {
                    var cm = String(document.cookie || '').match(/(?:^|;\\s*)(?:csrftoken|SPC_CSRF_TOKEN)=([^;\\s]+)/i);
                    if (cm && cm[1]) csrf = cm[1].trim();
                } catch (_) {}

                var headers = {
                    'Content-Type': 'application/json; charset=UTF-8',
                    'Accept': 'application/json, text/plain, */*',
                    'affiliate-program-type': '1'
                };
                if (csrf) {
                    headers['csrf-token'] = csrf;
                    headers['x-csrftoken'] = csrf;
                }

                var variants = [
                    {
                        operationName: 'batchGetCustomLink',
                        query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                        variables: {
                            linkParams: items.map(function (x) {
                                return { originalLink: x.originUrl, advancedLinkParams: subId ? { subId1: subId } : {} };
                            }),
                            sourceCaller: 'CUSTOM_LINK_CALLER'
                        }
                    },
                    {
                        operationName: 'batchGetCustomLink',
                        query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                        variables: {
                            linkParams: items.map(function (x) {
                                return subId ? { originalLink: x.originUrl, subId1: subId } : { originalLink: x.originUrl };
                            }),
                            sourceCaller: 'DEFAULT'
                        }
                    },
                    {
                        operationName: 'batchGetCustomLink',
                        query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller) { batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller) { shortLink longLink failCode } }',
                        variables: {
                            linkParams: items.map(function (x) {
                                return subId ? { longLink: x.originUrl, subId1: subId } : { longLink: x.originUrl };
                            }),
                            sourceCaller: 'DEFAULT'
                        }
                    }
                ];

                var lastErr = '';
                var needLogin = false;
                var rateLimited = false;
                var blockedKind = '';
                for (var vi = 0; vi < variants.length; vi++) {
                    var resp = await fetch('https://affiliate.shopee.vn/api/v3/gql?q=batchCustomLink', {
                        method: 'POST',
                        credentials: 'include',
                        headers: headers,
                        body: JSON.stringify(variants[vi])
                    });
                    if (resp.status === 401 || resp.status === 403) {
                        needLogin = true;
                        blockedKind = 'auth';
                        lastErr = 'Phiên đăng nhập affiliate.shopee.vn đã hết hạn (HTTP ' + resp.status + ').';
                        break;
                    }
                    if (resp.status === 429) {
                        rateLimited = true;
                        blockedKind = 'rate_limit';
                        lastErr = 'Shopee tạm giới hạn tốc độ tạo link Affiliate (HTTP 429).';
                        break;
                    }
                    if (!resp.ok) {
                        lastErr = 'HTTP ' + resp.status;
                        if (resp.status >= 500) {
                            blockedKind = 'unavailable';
                            break;
                        }
                        continue;
                    }
                    var ct = String(resp.headers.get('content-type') || '');
                    if (!ct.includes('json')) {
                        var bodyText = '';
                        try {
                            bodyText = String(await resp.text()).slice(0, 4000);
                        } catch (_) {}
                        if (/verify\\/captcha|captcha|sec_verify|arkoselabs|recaptcha|hcaptcha|verify\\s*you\\s*are\\s*human/i.test(bodyText)) {
                            needLogin = true;
                            blockedKind = 'captcha';
                            lastErr = 'Shopee đang yêu cầu xác minh CAPTCHA khi tạo link Affiliate. Vui lòng hoàn tất thủ công trên Web Tools rồi bấm Tiếp tục.';
                        } else if (/page\\s*unavailable|temporarily\\s*unavailable|service\\s*unavailable|something\\s*went\\s*wrong|access\\s*denied/i.test(bodyText)) {
                            needLogin = false;
                            blockedKind = 'unavailable';
                            lastErr = 'Shopee tạm trả về "Page Unavailable" khi tạo link Affiliate.';
                        } else {
                            needLogin = true;
                            blockedKind = 'auth';
                            lastErr = 'Cần đăng nhập affiliate.shopee.vn trên Web Tools.';
                        }
                        break;
                    }
                    var data = await resp.json();
                    var arr = data && data.data && data.data.batchCustomLink;
                    if (Array.isArray(arr) && arr.length > 0) {
                        var out = [];
                        for (var i = 0; i < Math.min(items.length, arr.length); i++) {
                            var r = arr[i];
                            if (!r) continue;
                            var sl = isAff(r.shortLink) ? String(r.shortLink).trim() : '';
                            var ll = isAff(r.longLink) ? String(r.longLink).trim() : '';
                            if (sl || ll) {
                                out.push({
                                    id: items[i].id,
                                    item_id: items[i].item_id,
                                    shop_id: items[i].shop_id,
                                    short_link: sl,
                                    offer_link: sl || ll
                                });
                            } else if (r.failCode) {
                                lastErr = 'Shopee failCode=' + r.failCode;
                            }
                        }
                        if (out.length > 0) {
                            return { links: out, needLogin: false, rateLimited: false, blockedKind: '', error: '' };
                        }
                    }
                    if (data && Array.isArray(data.errors) && data.errors.length > 0) {
                        lastErr = String(data.errors[0].message || 'Lỗi GraphQL');
                        if (/too\\s*many|rate\\s*limit|frequency|busy|429|limit\\s*exceeded/i.test(lastErr)) {
                            rateLimited = true;
                            blockedKind = 'rate_limit';
                            break;
                        }
                        if (/captcha|sec_verify|verify\\s*you\\s*are\\s*human/i.test(lastErr)) {
                            needLogin = true;
                            blockedKind = 'captcha';
                            break;
                        }
                        if (/unauth|login|forbidden|permission|token/i.test(lastErr)) {
                            needLogin = true;
                            blockedKind = 'auth';
                            break;
                        }
                    }
                }
                return { links: [], needLogin: needLogin, rateLimited: rateLimited, blockedKind: blockedKind, error: lastErr };
            } catch (e) {
                return { links: [], needLogin: false, rateLimited: false, blockedKind: 'unavailable', error: String(e && e.message || e) };
            }
        })();
        `;

        try {
            const res = await this.execJsWithTimeout(webview, script, 25000, signal);
            if (res && Array.isArray(res.links)) {
                return {
                    links: res.links,
                    needLogin: !!res.needLogin,
                    rateLimited: !!res.rateLimited,
                    blockedKind: (res.blockedKind || '') as '' | 'auth' | 'captcha' | 'unavailable' | 'rate_limit',
                    error: String(res.error || ''),
                };
            }
        } catch (err: any) {
            return { links: [], needLogin: false, rateLimited: false, blockedKind: 'unavailable', error: err?.message || '' };
        }
        return { links: [], needLogin: false, rateLimited: false, blockedKind: '', error: '' };
    }

    /**
     * Tạo link tiếp thị liên kết Shopee Affiliate thật (dạng https://s.shopee.vn/...) cho 1 hoặc nhiều sản phẩm:
     * - Ưu tiên 1: Shopee Open API (nếu đã cấu hình App ID + Secret)
     * - Ưu tiên 2: Gọi trực tiếp batchCustomLink trong webview affiliate.shopee.vn đang mở trên Web Tools (có giãn cách chậm, backoff 429 và dừng ngay khi gặp captcha/401/403)
     * - Ưu tiên 3: Gọi qua Electron IPC sử dụng phiên đăng nhập persist:gemini-webview hoặc Cookie đã lưu (CHỈ chạy khi webview không bị chặn/429/captcha)
     */
    async generateAffiliateLinks(
        items: ShopeeOfferItem[],
        options?: {
            webview?: any;
            persist?: boolean;
            username?: string;
            configOverride?: any;
            signal?: AbortSignal;
            onStatus?: (text: string) => void;
        },
    ): Promise<{
        generatedCount: number;
        linksById: Map<string, { short_link: string; offer_link: string }>;
        needLogin: boolean;
        rateLimited: boolean;
        blockedKind: '' | 'auth' | 'captcha' | 'unavailable' | 'rate_limit';
        error: string;
    }> {
        const linksById = new Map<string, { short_link: string; offer_link: string }>();
        const targetItems = (Array.isArray(items) ? items : []).filter((it) => !!it && !this.getBestAffiliateLink(it));
        if (targetItems.length === 0) {
            return { generatedCount: 0, linksById, needLogin: false, rateLimited: false, blockedKind: '', error: '' };
        }

        const signal = options?.signal;
        const onStatus = options?.onStatus;
        const cfg = this.getAffiliateConfig(options?.configOverride);
        const electron = (window as any).electron;
        const itemByKey = new Map<string, ShopeeOfferItem>();
        const itemByItemId = new Map<string, ShopeeOfferItem>();
        for (const it of targetItems) {
            const k = this.getOfferLookupKey(it);
            if (k) itemByKey.set(k, it);
            if (it.item_id) itemByItemId.set(String(it.item_id), it);
        }

        const applyGeneratedList = (list: Array<{ id?: string; item_id?: string; short_link?: string; offer_link?: string }>) => {
            for (const row of list || []) {
                const sl = this.isRealAffiliateLink(row?.short_link) ? String(row.short_link).trim() : '';
                const ol = sl || (this.isRealAffiliateLink(row?.offer_link) ? String(row.offer_link).trim() : '');
                if (!ol) continue;
                const matched =
                    (row.id ? itemByKey.get(String(row.id)) : undefined) ||
                    (row.item_id ? itemByItemId.get(String(row.item_id)) : undefined);
                if (matched) {
                    matched.short_link = sl || matched.short_link || '';
                    matched.offer_link = ol;
                    const key = this.getOfferLookupKey(matched);
                    linksById.set(key, { short_link: matched.short_link || '', offer_link: ol });
                }
            }
        };

        let lastError = '';
        let needLogin = false;
        let rateLimited = false;
        let blockedKind: '' | 'auth' | 'captcha' | 'unavailable' | 'rate_limit' = '';
        let stopIpcFallback = false;

        // 1. Nếu có Open API App ID + Secret -> gọi qua Electron IPC ngay lập tức
        if (cfg.shopeeAppId && cfg.shopeeSecret && !signal?.aborted && (electron?.generateShopeeAffiliateLinks || electron?.invoke)) {
            try {
                const payload = {
                    items: targetItems.map((it) => ({
                        id: this.getOfferLookupKey(it),
                        item_id: it.item_id,
                        shop_id: it.shop_id,
                        product_link: this.getCanonicalOriginUrl(it),
                    })),
                    appId: cfg.shopeeAppId,
                    secret: cfg.shopeeSecret,
                    subId: cfg.shopeeSubId,
                    cookie: cfg.shopeeCookie,
                };
                const res = electron.generateShopeeAffiliateLinks
                    ? await electron.generateShopeeAffiliateLinks(payload)
                    : await electron.invoke('generate-shopee-affiliate-links', payload);
                if (res?.links?.length) {
                    applyGeneratedList(res.links);
                }
                if (res?.error) lastError = res.error;
                if (res?.needLogin) {
                    needLogin = true;
                    blockedKind = 'auth';
                }
            } catch (e: any) {
                lastError = e?.message || '';
            }
        }

        // 2. Với các sản phẩm chưa có link -> ưu tiên gọi trực tiếp trong webview affiliate.shopee.vn đang mở (chia lô nhỏ 15 SP, giãn cách 2.5–4s giữa các lô)
        let pending = targetItems.filter((it) => !this.getBestAffiliateLink(it));
        const activeWebview = options?.webview || this.findShopeeAffiliateWebview();
        if (pending.length > 0 && activeWebview && !signal?.aborted && !this._cancelRequested) {
            const CHUNK = 20;
            const LINK_GEN_COOLDOWNS_MS = [15000, 30000];
            for (let i = 0; i < pending.length; i += CHUNK) {
                if (signal?.aborted || this._cancelRequested) {
                    stopIpcFallback = true;
                    break;
                }
                const slice = pending.slice(i, i + CHUNK);
                onStatus?.(`Đang tạo link Affiliate nhanh (${i + 1}-${Math.min(pending.length, i + slice.length)}/${pending.length})...`);

                let wvRes = await this.generateAffiliateLinksInWebview(activeWebview, slice, cfg.shopeeSubId, signal);
                let retryIdx = 0;
                while (
                    !signal?.aborted &&
                    !this._cancelRequested &&
                    (wvRes.rateLimited || wvRes.blockedKind === 'unavailable') &&
                    retryIdx < LINK_GEN_COOLDOWNS_MS.length
                ) {
                    const cooldownMs = LINK_GEN_COOLDOWNS_MS[retryIdx] + Math.round(Math.random() * 3000);
                    const totalSec = Math.ceil(cooldownMs / 1000);
                    const reason = wvRes.rateLimited
                        ? 'Shopee tạm giới hạn tạo link (429)'
                        : 'Shopee tạm gián đoạn tạo link';
                    for (let elapsed = 0; elapsed < totalSec; elapsed++) {
                        if (signal?.aborted || this._cancelRequested) break;
                        onStatus?.(`[Giữ kết nối · Tạo link] ${reason} — chờ ${totalSec - elapsed}s rồi thử lại (lần ${retryIdx + 1}/${LINK_GEN_COOLDOWNS_MS.length})...`);
                        await this.sleep(1000, signal);
                    }
                    if (signal?.aborted || this._cancelRequested) break;
                    // Kiểm tra nhẹ trạng thái trang (chỉ đọc, tuyệt đối không tự bấm/vượt xác minh)
                    const probe: any = await this.execJsWithTimeout(activeWebview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
                    if (probe?.blocked === 'captcha' || probe?.blocked === 'login') {
                        wvRes = {
                            links: [],
                            needLogin: true,
                            rateLimited: false,
                            blockedKind: probe.blocked === 'captcha' ? 'captcha' : 'auth',
                            error: probe.message || 'Shopee yêu cầu đăng nhập hoặc xác minh bảo mật trên Web Tools. Vui lòng hoàn tất thủ công rồi bấm Tiếp tục.',
                        };
                        break;
                    }
                    retryIdx += 1;
                    wvRes = await this.generateAffiliateLinksInWebview(activeWebview, slice, cfg.shopeeSubId, signal);
                }

                if (wvRes.links.length > 0) {
                    applyGeneratedList(wvRes.links);
                }
                if (wvRes.error) lastError = wvRes.error;
                if (wvRes.needLogin || wvRes.blockedKind === 'captcha' || wvRes.blockedKind === 'auth') {
                    needLogin = true;
                    blockedKind = wvRes.blockedKind || 'auth';
                    stopIpcFallback = true;
                    break;
                }
                if (wvRes.rateLimited || wvRes.blockedKind === 'unavailable') {
                    rateLimited = !!wvRes.rateLimited;
                    blockedKind = wvRes.blockedKind || 'rate_limit';
                    stopIpcFallback = true;
                    break;
                }
                if (i + CHUNK < pending.length && !signal?.aborted && !this._cancelRequested) {
                    await this.sleep(1800 + Math.round(Math.random() * 1000), signal);
                }
            }
        }

        // 3. CHỈ gọi Electron IPC khi webview không bị chặn/429/captcha/hủy để tránh bắn đúp request sang Shopee
        pending = targetItems.filter((it) => !this.getBestAffiliateLink(it));
        if (
            pending.length > 0 &&
            !stopIpcFallback &&
            !needLogin &&
            !rateLimited &&
            !signal?.aborted &&
            !this._cancelRequested &&
            (electron?.generateShopeeAffiliateLinks || electron?.invoke)
        ) {
            try {
                const payload = {
                    items: pending.map((it) => ({
                        id: this.getOfferLookupKey(it),
                        item_id: it.item_id,
                        shop_id: it.shop_id,
                        product_link: this.getCanonicalOriginUrl(it),
                    })),
                    appId: cfg.shopeeAppId,
                    secret: cfg.shopeeSecret,
                    subId: cfg.shopeeSubId,
                    cookie: cfg.shopeeCookie,
                };
                const res = electron.generateShopeeAffiliateLinks
                    ? await electron.generateShopeeAffiliateLinks(payload)
                    : await electron.invoke('generate-shopee-affiliate-links', payload);
                if (res?.links?.length) {
                    applyGeneratedList(res.links);
                }
                if (res?.error) {
                    lastError = res.error;
                    if (/429|too\s*many|rate\s*limit/i.test(lastError)) {
                        rateLimited = true;
                        blockedKind = 'rate_limit';
                    } else if (/captcha|sec_verify/i.test(lastError)) {
                        needLogin = true;
                        blockedKind = 'captcha';
                    }
                }
                if (res?.needLogin) {
                    needLogin = true;
                    if (!blockedKind) blockedKind = 'auth';
                }
            } catch (e: any) {
                lastError = e?.message || '';
            }
        }

        // Lưu link Affiliate vừa tạo vào cả Server 3 CouchDB & SQLite cục bộ
        const updatedOffers = targetItems.filter((it) => !!this.getBestAffiliateLink(it));
        if (options?.persist !== false && updatedOffers.length > 0) {
            const targetUser = options?.username || this.getUsername();
            const sourceUrl = updatedOffers[0]?.source_url || 'https://affiliate.shopee.vn/offer/product_offer';
            await this.persistBatch(updatedOffers, targetUser, sourceUrl);
        }

        return {
            generatedCount: updatedOffers.length,
            linksById,
            needLogin: needLogin && (blockedKind === 'auth' || blockedKind === 'captcha' || updatedOffers.length === 0),
            rateLimited,
            blockedKind,
            error: updatedOffers.length > 0 && !needLogin && !rateLimited ? '' : lastError,
        };
    }

    private mergeServerWithLocalOffer(
        serverDoc: ShopeeOfferItem,
        localDoc?: ShopeeOfferItem,
        username?: string,
    ): ShopeeOfferItem {
        const targetUser = username || this.getUsername();
        if (!localDoc) {
            return this.applyRemovedImagesFilterToOffer(serverDoc, targetUser);
        }
        const mergedImages = this.mergeUniqueImageUrls(
            serverDoc.image_url,
            serverDoc.images,
            localDoc.images,
            localDoc.image_url,
        );
        const serverAttrs = Array.isArray(serverDoc.attributes) ? serverDoc.attributes : [];
        const localAttrs = Array.isArray(localDoc.attributes) ? localDoc.attributes : [];
        const serverVars = Array.isArray(serverDoc.variations) ? serverDoc.variations : [];
        const localVars = Array.isArray(localDoc.variations) ? localDoc.variations : [];
        const serverDesc = typeof serverDoc.description === 'string' ? serverDoc.description.trim() : '';
        const localDesc = typeof localDoc.description === 'string' ? localDoc.description.trim() : '';
        const bestShort =
            (this.isRealAffiliateLink(serverDoc.short_link) ? serverDoc.short_link : '') ||
            (this.isRealAffiliateLink(localDoc.short_link) ? localDoc.short_link : '');
        const bestOffer =
            bestShort ||
            (this.isRealAffiliateLink(serverDoc.offer_link) ? serverDoc.offer_link : '') ||
            (this.isRealAffiliateLink(localDoc.offer_link) ? localDoc.offer_link : '');

        const serverUpdatedMs = Date.parse(String(serverDoc.updatedAt || serverDoc.syncedAt || '')) || 0;
        const localUpdatedMs = Date.parse(String(localDoc.updatedAt || localDoc.syncedAt || '')) || 0;
        const localIsNewer = localUpdatedMs > serverUpdatedMs;
        const resolvedPrice =
            localIsNewer && Number(localDoc.price) > 0
                ? Number(localDoc.price)
                : Number(serverDoc.price) > 0
                  ? Number(serverDoc.price)
                  : Number(localDoc.price) || 0;
        const resolvedPriceMin =
            localIsNewer && Number(localDoc.price_min || localDoc.price) > 0
                ? Number(localDoc.price_min || localDoc.price)
                : Number(serverDoc.price_min || serverDoc.price) || resolvedPrice;
        const resolvedPriceMax =
            localIsNewer && Number(localDoc.price_max || localDoc.price) > 0
                ? Number(localDoc.price_max || localDoc.price)
                : Number(serverDoc.price_max || serverDoc.price) || resolvedPrice;
        const resolvedOriginalPrice =
            localIsNewer && Number(localDoc.original_price) > 0
                ? Number(localDoc.original_price)
                : Number(serverDoc.original_price) > 0
                  ? Number(serverDoc.original_price)
                  : Number(localDoc.original_price) || 0;
        const resolvedCommAmount =
            localIsNewer && Number(localDoc.commission_amount) > 0
                ? Number(localDoc.commission_amount)
                : Number(serverDoc.commission_amount) || Number(localDoc.commission_amount) || 0;

        return this.applyRemovedImagesFilterToOffer(
            {
                ...serverDoc,
                product_name:
                    localIsNewer && localDoc.product_name ? localDoc.product_name : serverDoc.product_name || localDoc.product_name || '',
                shop_name:
                    localIsNewer && localDoc.shop_name ? localDoc.shop_name : serverDoc.shop_name || localDoc.shop_name || '',
                price: resolvedPrice,
                price_min: resolvedPriceMin,
                price_max: resolvedPriceMax,
                original_price: resolvedOriginalPrice,
                commission_amount: resolvedCommAmount,
                sales: Math.max(Number(serverDoc.sales) || 0, Number(localDoc.sales) || 0),
                rating_star:
                    localIsNewer && Number(localDoc.rating_star) > 0
                        ? Number(localDoc.rating_star)
                        : Number(serverDoc.rating_star) || Number(localDoc.rating_star) || 0,
                short_link: bestShort || '',
                offer_link: bestOffer || '',
                image_url: serverDoc.image_url || localDoc.image_url || mergedImages[0] || '',
                images: mergedImages,
                attributes: serverAttrs.length >= localAttrs.length ? serverAttrs : localAttrs,
                variations: serverVars.length >= localVars.length ? serverVars : localVars,
                description: serverDesc.length >= localDesc.length ? serverDesc : localDesc,
                updatedAt: localIsNewer ? localDoc.updatedAt : serverDoc.updatedAt,
            },
            targetUser,
        );
    }

    private getRemovedImagesStorageKey(username: string): string {
        return `ai_type_removed_offer_images_${String(username || 'admin').trim() || 'admin'}`;
    }

    private readRemovedOfferImagesMap(username: string): Record<string, string[]> {
        try {
            const raw = localStorage.getItem(this.getRemovedImagesStorageKey(username));
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    private writeRemovedOfferImagesMap(username: string, map: Record<string, string[]>): void {
        try {
            const entries = Object.entries(map)
                .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
                .slice(-500);
            if (entries.length === 0) {
                localStorage.removeItem(this.getRemovedImagesStorageKey(username));
            } else {
                const compact: Record<string, string[]> = {};
                for (const [k, arr] of entries) {
                    compact[k] = Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))).slice(-60);
                }
                localStorage.setItem(this.getRemovedImagesStorageKey(username), JSON.stringify(compact));
            }
        } catch (_) {}
    }

    markOfferImageRemoved(
        offer: Partial<ShopeeOfferItem> | null | undefined,
        imageUrl: string,
        username?: string,
    ): void {
        const imgKey = this.getImageDedupeKey(imageUrl);
        if (!offer || !imgKey) return;
        const targetUser = username || this.getUsername();
        const offerKeys = this.collectOfferTombstoneKeys(offer);
        if (offerKeys.length === 0) return;
        const map = this.readRemovedOfferImagesMap(targetUser);
        let changed = false;
        for (const ok of offerKeys) {
            const prev = Array.isArray(map[ok]) ? map[ok] : [];
            if (!prev.includes(imgKey)) {
                map[ok] = [...prev, imgKey].slice(-60);
                changed = true;
            }
        }
        if (changed) {
            this.writeRemovedOfferImagesMap(targetUser, map);
        }
    }

    unmarkOfferImageRemoved(
        offer: Partial<ShopeeOfferItem> | null | undefined,
        imageUrl: string,
        username?: string,
    ): void {
        const imgKey = this.getImageDedupeKey(imageUrl);
        if (!offer || !imgKey) return;
        const targetUser = username || this.getUsername();
        const offerKeys = this.collectOfferTombstoneKeys(offer);
        if (offerKeys.length === 0) return;
        const map = this.readRemovedOfferImagesMap(targetUser);
        let changed = false;
        for (const ok of offerKeys) {
            const prev = Array.isArray(map[ok]) ? map[ok] : [];
            if (prev.includes(imgKey)) {
                const next = prev.filter((k) => k !== imgKey);
                if (next.length > 0) map[ok] = next;
                else delete map[ok];
                changed = true;
            }
        }
        if (changed) {
            this.writeRemovedOfferImagesMap(targetUser, map);
        }
    }

    getRemovedOfferImageKeySet(
        offer: Partial<ShopeeOfferItem> | null | undefined,
        username?: string,
    ): Set<string> {
        const out = new Set<string>();
        if (!offer) return out;
        const targetUser = username || this.getUsername();
        const offerKeys = this.collectOfferTombstoneKeys(offer);
        if (offerKeys.length === 0) return out;
        const map = this.readRemovedOfferImagesMap(targetUser);
        for (const ok of offerKeys) {
            const arr = map[ok];
            if (Array.isArray(arr)) {
                for (const k of arr) {
                    if (k) out.add(k);
                }
            }
        }
        return out;
    }

    hasRemovedOfferImages(offer: Partial<ShopeeOfferItem> | null | undefined, username?: string): boolean {
        return this.getRemovedOfferImageKeySet(offer, username).size > 0;
    }

    isOfferImageRemoved(
        offer: Partial<ShopeeOfferItem> | null | undefined,
        imageUrl?: string | null,
        username?: string,
    ): boolean {
        const imgKey = this.getImageDedupeKey(imageUrl);
        if (!offer || !imgKey) return false;
        return this.getRemovedOfferImageKeySet(offer, username).has(imgKey);
    }

    filterRemovedOfferImages(
        offer: Partial<ShopeeOfferItem> | null | undefined,
        images: string[] | undefined,
        username?: string,
    ): string[] {
        const list = Array.isArray(images) ? images.filter(Boolean) : [];
        if (!offer || list.length === 0) return list;
        const removedSet = this.getRemovedOfferImageKeySet(offer, username);
        if (removedSet.size === 0) return list;
        return list.filter((u) => {
            const k = this.getImageDedupeKey(u);
            return !k || !removedSet.has(k);
        });
    }

    applyRemovedImagesFilterToOffer(offer: ShopeeOfferItem, username?: string): ShopeeOfferItem {
        if (!offer) return offer;
        const removedSet = this.getRemovedOfferImageKeySet(offer, username);
        if (removedSet.size === 0) return offer;
        const filteredImages = Array.isArray(offer.images)
            ? offer.images.filter((u) => {
                  const k = this.getImageDedupeKey(u);
                  return !k || !removedSet.has(k);
              })
            : [];
        const coverKey = this.getImageDedupeKey(offer.image_url);
        const nextCover =
            offer.image_url && (!coverKey || !removedSet.has(coverKey))
                ? offer.image_url
                : filteredImages[0] || '';
        return {
            ...offer,
            image_url: nextCover,
            images: filteredImages,
        };
    }

    private getDeletedKeysStorageKey(username: string): string {
        return `ai_type_deleted_shopee_offers_${String(username || 'admin').trim() || 'admin'}`;
    }

    private readDeletedOfferKeys(username: string): Set<string> {
        try {
            const raw = localStorage.getItem(this.getDeletedKeysStorageKey(username));
            if (!raw) return new Set();
            const arr = JSON.parse(raw);
            return new Set(Array.isArray(arr) ? arr.map((x) => String(x || '').trim()).filter(Boolean) : []);
        } catch (_) {
            return new Set();
        }
    }

    private writeDeletedOfferKeys(username: string, keys: Set<string>): void {
        try {
            const list = Array.from(keys).slice(-2000);
            if (list.length === 0) {
                localStorage.removeItem(this.getDeletedKeysStorageKey(username));
            } else {
                localStorage.setItem(this.getDeletedKeysStorageKey(username), JSON.stringify(list));
            }
        } catch (_) {}
    }

    private collectOfferTombstoneKeys(offer: Partial<ShopeeOfferItem> | null | undefined): string[] {
        if (!offer) return [];
        const keys: string[] = [];
        const id = String(offer._id || offer.id || '').trim();
        const itemId = String(offer.item_id || '').trim();
        const shopId = String(offer.shop_id || '').trim();
        if (id) keys.push(`id:${id}`);
        if (itemId) {
            keys.push(`item:${itemId}`);
            keys.push(`id:offer_${itemId}`);
            if (shopId) keys.push(`id:offer_${shopId}_${itemId}`);
        }
        return keys;
    }

    private markOfferDeletedLocally(username: string, offer: Partial<ShopeeOfferItem>): void {
        const keys = this.readDeletedOfferKeys(username);
        for (const k of this.collectOfferTombstoneKeys(offer)) {
            keys.add(k);
        }
        this.writeDeletedOfferKeys(username, keys);
    }

    private unmarkOffersDeletedLocally(username: string, offers: Array<Partial<ShopeeOfferItem>>): void {
        if (!Array.isArray(offers) || offers.length === 0) return;
        const keys = this.readDeletedOfferKeys(username);
        if (keys.size === 0) return;
        let changed = false;
        for (const offer of offers) {
            for (const k of this.collectOfferTombstoneKeys(offer)) {
                if (keys.delete(k)) changed = true;
            }
        }
        if (changed) {
            this.writeDeletedOfferKeys(username, keys);
        }
    }

    private isOfferMarkedDeletedLocally(offer: Partial<ShopeeOfferItem>, deletedSet: Set<string>): boolean {
        if (!deletedSet || deletedSet.size === 0 || !offer) return false;
        const id = String(offer._id || offer.id || '').trim();
        if (id && deletedSet.has(`id:${id}`)) return true;
        const itemId = String(offer.item_id || '').trim();
        if (itemId && deletedSet.has(`item:${itemId}`)) return true;
        return false;
    }

    async syncSingleOfferDetails(
        offer: ShopeeOfferItem,
        username?: string,
        options?: { replaceImages?: boolean },
    ): Promise<void> {
        if (!offer) return;
        const targetUser = username || this.getUsername();
        const sourceUrl = offer.source_url || 'https://affiliate.shopee.vn/offer/product_offer';
        await this.persistBatch([offer], targetUser, sourceUrl, 15000, !!options?.replaceImages);
    }

    async deleteOffer(
        offer: ShopeeOfferItem,
        username?: string,
    ): Promise<{ success: boolean; serverDeleted: boolean; localDeleted: boolean; totalInDb: number; error?: string }> {
        const targetUser = username || this.getUsername();
        const id = String(offer?._id || offer?.id || '').trim();
        const item_id = String(offer?.item_id || '').trim();
        const shop_id = String(offer?.shop_id || '').trim();
        if (!id && !item_id) {
            return { success: false, serverDeleted: false, localDeleted: false, totalInDb: 0, error: 'Thiếu mã sản phẩm cần xóa.' };
        }

        let serverDeleted = false;
        let localDeleted = false;
        let totalInDb = 0;
        let lastError = '';

        const apiBase = this.getApiBase();
        const appToken = this.getActiveToken();
        if (apiBase && appToken && this.config?.settings?.gen) {
            try {
                const payload = {
                    username: targetUser,
                    year: this.year,
                    appId: 'ai.typing',
                    appToken,
                    id,
                    item_id,
                    shop_id,
                };
                const res: any = await firstValueFrom(
                    this.http
                        .post<any>(
                            `${apiBase}/crawl/shopee/offers/delete`,
                            { params: this._h.encrypt(payload, this.config.settings.gen) },
                            HTTP_OPTIONS,
                        )
                        .pipe(
                            timeout(12000),
                            catchError(() => of(null)),
                        ),
                );
                const data = res?.data || res;
                if (res?.success && (!data || data.success !== false)) {
                    serverDeleted = true;
                    if (typeof data?.totalInDb === 'number') {
                        totalInDb = data.totalInDb;
                    }
                }
            } catch (e: any) {
                lastError = e?.message || '';
            }
        }

        const electron = (window as any).electron;
        if (electron?.deleteLocalShopeeOffer || electron?.invoke) {
            try {
                const localRes: any = electron.deleteLocalShopeeOffer
                    ? await electron.deleteLocalShopeeOffer({ username: targetUser, id, item_id, shop_id })
                    : await electron.invoke('delete-local-shopee-offer', { username: targetUser, id, item_id, shop_id });
                if (localRes?.success) {
                    localDeleted = true;
                    if (!totalInDb && typeof localRes.totalInDb === 'number') {
                        totalInDb = localRes.totalInDb;
                    }
                } else if (localRes?.error) {
                    lastError = localRes.error;
                }
            } catch (e: any) {
                lastError = e?.message || lastError;
            }
        }

        if (serverDeleted) {
            this.unmarkOffersDeletedLocally(targetUser, [offer]);
        } else {
            // Dự phòng nếu máy chủ từ xa chưa cập nhật endpoint /delete -> ẩn cục bộ để không bị hồi sinh khi tải lại
            this.markOfferDeletedLocally(targetUser, offer);
        }

        const success = serverDeleted || localDeleted || !electron?.invoke;
        return {
            success,
            serverDeleted,
            localDeleted,
            totalInDb,
            error: success ? '' : (lastError || 'Không thể xóa sản phẩm Shopee.'),
        };
    }

    private rankOfferItem(item: ShopeeOfferItem): number {
        if (!item) return 0;
        let score = 0;
        const itemId = String(item.item_id || '').trim();
        const shopId = String(item.shop_id || '').trim();
        const id = String(item._id || item.id || '').trim();
        if (shopId) score += 1000;
        if (String(item.shop_name || '').trim()) score += 500;
        if (shopId && itemId && id === `offer_${shopId}_${itemId}`) score += 300;
        if (item.offer_type === 'commission_xtra') score += 120;
        if (this.isRealAffiliateLink(item.short_link)) score += 100;
        if (this.isRealAffiliateLink(item.offer_link)) score += 60;
        if (Array.isArray(item.images)) score += Math.min(50, item.images.length * 5);
        if (item.video_url) score += 20;
        return score;
    }

    private normalizeShopDisplayName(val: string | undefined | null): string {
        return String(val ?? '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private mergeOfferPair(prev: ShopeeOfferItem, item: ShopeeOfferItem): ShopeeOfferItem {
        const prevScore = this.rankOfferItem(prev);
        const itemScore = this.rankOfferItem(item);
        const primary = itemScore >= prevScore ? item : prev;
        const secondary = itemScore >= prevScore ? prev : item;
        const mergedImages = this.mergeUniqueImageUrls(
            primary.image_url,
            primary.images,
            secondary.images,
            secondary.image_url,
        );
        const shopId = String(primary.shop_id || secondary.shop_id || '').trim();
        const itemId = String(primary.item_id || secondary.item_id || '').trim();
        const canonicalId = shopId && itemId
            ? `offer_${shopId}_${itemId}`
            : String(primary._id || primary.id || secondary._id || secondary.id || '');
        const shortLink = this.isRealAffiliateLink(primary.short_link)
            ? primary.short_link
            : (this.isRealAffiliateLink(secondary.short_link) ? secondary.short_link : '');
        const offerLink = shortLink || this.getBestAffiliateLink(primary) || this.getBestAffiliateLink(secondary) || '';
        const mergedVideos = Array.from(
            new Set(
                [
                    primary.video_url,
                    ...(Array.isArray(primary.video_urls) ? primary.video_urls : []),
                    secondary.video_url,
                    ...(Array.isArray(secondary.video_urls) ? secondary.video_urls : []),
                ]
                    .map((u) => String(u || '').trim())
                    .filter(Boolean),
            ),
        );
        return {
            ...secondary,
            ...primary,
            _id: canonicalId || primary._id || secondary._id,
            id: canonicalId || primary.id || secondary.id,
            item_id: itemId,
            shop_id: shopId,
            product_name: primary.product_name || secondary.product_name,
            shop_name: this.normalizeShopDisplayName(primary.shop_name) || this.normalizeShopDisplayName(secondary.shop_name),
            category_id: primary.category_id || secondary.category_id,
            category_name: primary.category_name || secondary.category_name,
            price: primary.price > 0 ? primary.price : secondary.price,
            price_min: (primary.price_min || 0) > 0 ? primary.price_min : secondary.price_min,
            price_max: (primary.price_max || 0) > 0 ? primary.price_max : secondary.price_max,
            original_price: (primary.original_price || 0) > 0 ? primary.original_price : secondary.original_price,
            commission_rate: primary.commission_rate > 0 ? primary.commission_rate : secondary.commission_rate,
            commission_amount: primary.commission_amount > 0 ? primary.commission_amount : secondary.commission_amount,
            seller_commission_rate: primary.commission_rate > 0 ? (primary.seller_commission_rate || 0) : ((primary.seller_commission_rate || 0) > 0 ? primary.seller_commission_rate : secondary.seller_commission_rate),
            shopee_commission_rate: primary.commission_rate > 0 ? (primary.shopee_commission_rate || 0) : ((primary.shopee_commission_rate || 0) > 0 ? primary.shopee_commission_rate : secondary.shopee_commission_rate),
            extra_commission_rate: primary.commission_rate > 0 ? (primary.extra_commission_rate || 0) : ((primary.extra_commission_rate || 0) > 0 ? primary.extra_commission_rate : secondary.extra_commission_rate),
            product_commission_rate: primary.commission_rate > 0 ? (primary.product_commission_rate || 0) : ((primary.product_commission_rate || 0) > 0 ? primary.product_commission_rate : secondary.product_commission_rate),
            offer_type:
                primary.offer_type === 'commission_xtra' || secondary.offer_type === 'commission_xtra'
                    ? 'commission_xtra'
                    : (primary.offer_type || secondary.offer_type),
            is_exclusive: primary.is_exclusive || secondary.is_exclusive || false,
            exclusive_rate: (primary.exclusive_rate || 0) > 0 ? primary.exclusive_rate : secondary.exclusive_rate,
            exclusive_commission_amount: (primary.exclusive_commission_amount || 0) > 0 ? primary.exclusive_commission_amount : secondary.exclusive_commission_amount,
            video_url: mergedVideos[0] || '',
            video_urls: mergedVideos,
            sales: primary.sales > 0 ? primary.sales : secondary.sales,
            rating_star: (primary.rating_star || 0) > 0 ? primary.rating_star : secondary.rating_star,
            image_url: primary.image_url || secondary.image_url || mergedImages[0] || '',
            images: mergedImages,
            attributes: Array.isArray(primary.attributes) && primary.attributes.length > 0 ? primary.attributes : secondary.attributes,
            variations: Array.isArray(primary.variations) && primary.variations.length > 0 ? primary.variations : secondary.variations,
            description:
                String(primary.description || '').length >= String(secondary.description || '').length
                    ? primary.description
                    : secondary.description,
            product_link: primary.product_link || secondary.product_link,
            short_link: shortLink,
            offer_link: offerLink,
        };
    }

    private dedupeOfferList(items: ShopeeOfferItem[]): ShopeeOfferItem[] {
        const byKey = new Map<string, ShopeeOfferItem>();
        const order: string[] = [];
        for (const raw of items || []) {
            if (!raw) continue;
            const itemId = String(raw.item_id || '').trim();
            const key = itemId ? `item:${itemId}` : `id:${String(raw._id || raw.id || '').trim()}`;
            if (key === 'id:') continue;
            const prev = byKey.get(key);
            if (!prev) {
                byKey.set(key, raw);
                order.push(key);
            } else {
                byKey.set(key, this.mergeOfferPair(prev, raw));
            }
        }
        return order.map((k) => byKey.get(k)!);
    }

    async listOffers(params?: {
        username?: string;
        keyword?: string;
        categoryId?: string;
        categoryName?: string;
        shopName?: string;
        shopId?: string;
        uncategorized?: boolean;
        sortBy?: string;
        pageNumber?: number;
        size?: number;
    }): Promise<{ docs: ShopeeOfferItem[]; totalDocs: number; source: 'server' | 'local' }> {
        const username = params?.username || this.getUsername();
        const keyword = params?.keyword || '';
        const categoryId = String(params?.categoryId || '').trim();
        const categoryName = String(params?.categoryName || '').trim();
        const shopName = String(params?.shopName || '').trim();
        const shopId = String(params?.shopId || '').trim();
        const uncategorized = params?.uncategorized === true;
        const sortBy = params?.sortBy || 'updatedAt';
        const pageNumber = params?.pageNumber || 0;
        const size = params?.size || 50;
        const deletedKeys = this.readDeletedOfferKeys(username);

        const electron = (window as any).electron;
        const apiBase = this.getApiBase();
        const appToken = this.getActiveToken();
        const trimmedKeyword = String(keyword || '').trim();
        // Desktop có SQLite cục bộ: luôn đọc cục bộ trước để danh sách 100k+ sản phẩm lên tức thì,
        // chỉ gọi API server khi chưa có dữ liệu cục bộ (hoặc đang chạy trên web/iPad không có SQLite)
        const hasLocalOnlyFilter = Boolean(categoryId || categoryName || uncategorized || shopName || shopId);
        if (electron?.listLocalShopeeOffers) {
            try {
                const localRes = await electron.listLocalShopeeOffers({
                    username,
                    keyword,
                    categoryId,
                    categoryName,
                    shopName,
                    shopId,
                    uncategorized,
                    sortBy,
                    page: { pageNumber, size },
                });
                if (localRes?.success && localRes.data) {
                    const localDocs = this.dedupeOfferList(
                        Array.isArray(localRes.data.docs)
                            ? localRes.data.docs.map((d: ShopeeOfferItem) => this.applyRemovedImagesFilterToOffer(d, username))
                            : [],
                    );
                    if (hasLocalOnlyFilter || localDocs.length > 0 || Number(localRes.data.totalDocs || 0) > 0) {
                        return {
                            docs: localDocs,
                            totalDocs: localRes.data.totalDocs || localDocs.length,
                            source: 'local',
                        };
                    }
                }
            } catch (_) {}
        }

        if (apiBase && appToken && this.config?.settings?.gen && !hasLocalOnlyFilter) {
            try {
                const payload: any = {
                    username,
                    year: this.year,
                    appId: 'ai.typing',
                    appToken,
                    keyword,
                    sortBy,
                    page: { pageNumber, size },
                };
                const res: any = await firstValueFrom(
                    this.http
                        .post<any>(
                            `${apiBase}/crawl/shopee/offers/list`,
                            { params: this._h.encrypt(payload, this.config.settings.gen) },
                            HTTP_OPTIONS,
                        )
                        .pipe(catchError(() => of(null))),
                );
                const data = res?.data;
                if (res?.success && data && Array.isArray(data.docs)) {
                    if (data.docs.length > 0 || !electron?.listLocalShopeeOffers) {
                        const rawServerCount = data.docs.length;
                        let mergedDocs: ShopeeOfferItem[] = deletedKeys.size > 0
                            ? (data.docs as ShopeeOfferItem[]).filter((d) => !this.isOfferMarkedDeletedLocally(d, deletedKeys))
                            : data.docs;
                        const hiddenCount = rawServerCount - mergedDocs.length;
                        // Luôn gộp thêm hình ảnh gallery, chi tiết sản phẩm và mô tả đã lưu trong SQLite cục bộ
                        if (mergedDocs.length > 0 && (electron?.getLocalShopeeOffersByIds || electron?.invoke)) {
                            try {
                                const ids = mergedDocs.map((d) => d._id || d.id || '').filter(Boolean);
                                const itemIds = mergedDocs.map((d) => d.item_id || '').filter(Boolean);
                                const localBatch = electron.getLocalShopeeOffersByIds
                                    ? await electron.getLocalShopeeOffersByIds({ username, ids, itemIds })
                                    : await electron.invoke('get-local-shopee-offers-by-ids', { username, ids, itemIds });
                                if (localBatch?.success && Array.isArray(localBatch.data) && localBatch.data.length > 0) {
                                    const byId = new Map<string, ShopeeOfferItem>();
                                    const byItemId = new Map<string, ShopeeOfferItem>();
                                    for (const ld of localBatch.data as ShopeeOfferItem[]) {
                                        if (ld.id) byId.set(ld.id, ld);
                                        if (ld._id) byId.set(ld._id, ld);
                                        if (ld.item_id) byItemId.set(ld.item_id, ld);
                                    }
                                    mergedDocs = mergedDocs.map((sd) => {
                                        const localMatch =
                                            byId.get(sd._id || sd.id || '') ||
                                            (sd.item_id ? byItemId.get(sd.item_id) : undefined);
                                        return this.mergeServerWithLocalOffer(sd, localMatch, username);
                                    });
                                } else {
                                    mergedDocs = mergedDocs.map((sd) => this.applyRemovedImagesFilterToOffer(sd, username));
                                }
                            } catch (_) {
                                mergedDocs = mergedDocs.map((sd) => this.applyRemovedImagesFilterToOffer(sd, username));
                            }
                        } else {
                            mergedDocs = mergedDocs.map((sd) => this.applyRemovedImagesFilterToOffer(sd, username));
                        }

                        let serverTotal = typeof data.totalDocs === 'number' ? data.totalDocs : rawServerCount;
                        // Khi tìm kiếm theo từ khóa tiếng Việt: gộp thêm kết quả khớp không dấu từ SQLite cục bộ nếu server trả ít hơn size
                        if (trimmedKeyword && pageNumber === 0 && mergedDocs.length < size && electron?.listLocalShopeeOffers) {
                            try {
                                const localSearch = await electron.listLocalShopeeOffers({
                                    username,
                                    keyword: trimmedKeyword,
                                    sortBy,
                                    page: { pageNumber: 0, size },
                                });
                                const localExtra: ShopeeOfferItem[] = Array.isArray(localSearch?.data?.docs)
                                    ? localSearch.data.docs.map((d: ShopeeOfferItem) => this.applyRemovedImagesFilterToOffer(d, username))
                                    : [];
                                if (localExtra.length > 0) {
                                    const seenIds = new Set<string>();
                                    const seenItemIds = new Set<string>();
                                    for (const md of mergedDocs) {
                                        if (md._id || md.id) seenIds.add(String(md._id || md.id));
                                        if (md.item_id) seenItemIds.add(String(md.item_id));
                                    }
                                    let addedExtra = 0;
                                    for (const ld of localExtra) {
                                        const lId = String(ld._id || ld.id || '');
                                        const lItemId = String(ld.item_id || '');
                                        if ((lId && seenIds.has(lId)) || (lItemId && seenItemIds.has(lItemId))) continue;
                                        if (deletedKeys.size > 0 && this.isOfferMarkedDeletedLocally(ld, deletedKeys)) continue;
                                        if (lId) seenIds.add(lId);
                                        if (lItemId) seenItemIds.add(lItemId);
                                        mergedDocs.push(ld);
                                        addedExtra += 1;
                                    }
                                    if (addedExtra > 0) {
                                        serverTotal = Math.max(serverTotal + addedExtra, Number(localSearch?.data?.totalDocs || 0));
                                    }
                                }
                            } catch (_) {}
                        }

                        const dedupedDocs = this.dedupeOfferList(mergedDocs);
                        const collapsedDupCount = Math.max(0, mergedDocs.length - dedupedDocs.length);
                        return {
                            docs: dedupedDocs,
                            totalDocs: Math.max(dedupedDocs.length, serverTotal - hiddenCount - collapsedDupCount),
                            source: 'server',
                        };
                    }
                }
            } catch (_) {}
        }

        if (electron?.listLocalShopeeOffers) {
            try {
                const localRes = await electron.listLocalShopeeOffers({
                    username,
                    keyword,
                    categoryId,
                    categoryName,
                    shopName,
                    shopId,
                    uncategorized,
                    sortBy,
                    page: { pageNumber, size },
                });
                if (localRes?.success && localRes.data) {
                    const localDocs = this.dedupeOfferList(
                        Array.isArray(localRes.data.docs)
                            ? localRes.data.docs.map((d: ShopeeOfferItem) => this.applyRemovedImagesFilterToOffer(d, username))
                            : [],
                    );
                    return {
                        docs: localDocs,
                        totalDocs: localRes.data.totalDocs || localDocs.length,
                        source: 'local',
                    };
                }
            } catch (_) {}
        }

        return { docs: [], totalDocs: 0, source: 'server' };
    }

    /**
     * Lấy danh sách danh mục đang có sản phẩm trong kho Shopee Offer cục bộ (để hiển thị bộ lọc danh mục)
     */
        /**
     * Lấy danh sách thương hiệu / Shop từ SQLite cục bộ (gộp chuẩn hóa chống trùng lặp)
     */
    async listLocalOfferShops(username?: string): Promise<Array<{ id: string; name: string; count: number }>> {
        const electron: any = (window as any).electron;
        const targetUser = username || this.getUsername();
        if (electron?.listLocalShopeeOfferShops || electron?.invoke) {
            try {
                const res = electron.listLocalShopeeOfferShops
                    ? await electron.listLocalShopeeOfferShops({ username: targetUser })
                    : await electron.invoke('list-local-shopee-offer-shops', { username: targetUser });
                if (res?.success && Array.isArray(res.data)) {
                    const merged = new Map<string, { id: string; name: string; count: number }>();
                    for (const row of res.data) {
                        const cleanName = this.normalizeShopDisplayName(row?.name);
                        const key = cleanName.toLowerCase();
                        if (!key) continue;
                        const cnt = Number(row?.count) || 0;
                        const prev = merged.get(key);
                        if (!prev) {
                            merged.set(key, {
                                id: String(row?.id || '').trim(),
                                name: cleanName,
                                count: cnt,
                            });
                        } else {
                            prev.count += cnt;
                            if (!prev.id && row?.id) prev.id = String(row.id).trim();
                        }
                    }
                    return Array.from(merged.values()).sort(
                        (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'),
                    );
                }
            } catch (_) {}
        }
        return [];
    }

async listLocalOfferCategories(username?: string): Promise<Array<{ id: string; name: string; count: number }>> {
        const electron: any = (window as any).electron;
        const targetUser = username || this.getUsername();
        if (electron?.listLocalShopeeOfferCategories || electron?.invoke) {
            try {
                const res = electron.listLocalShopeeOfferCategories
                    ? await electron.listLocalShopeeOfferCategories({ username: targetUser })
                    : await electron.invoke('list-local-shopee-offer-categories', { username: targetUser });
                if (res?.success && Array.isArray(res.data)) {
                    return res.data;
                }
            } catch (_) {}
        }
        return [];
    }

    /**
     * Đếm số sản phẩm chưa có danh mục trong kho Shopee Offer cục bộ
     */
    async countLocalUncategorizedOffers(username?: string): Promise<number> {
        const electron: any = (window as any).electron;
        const targetUser = username || this.getUsername();
        if (electron?.countLocalShopeeOfferUncategorized || electron?.invoke) {
            try {
                const res = electron.countLocalShopeeOfferUncategorized
                    ? await electron.countLocalShopeeOfferUncategorized({ username: targetUser })
                    : await electron.invoke('count-local-shopee-offer-uncategorized', { username: targetUser });
                if (res?.success) {
                    return Number(res.data) || 0;
                }
            } catch (_) {}
        }
        return 0;
    }

    /**
     * Duyệt tuần tự toàn bộ các trang sản phẩm Shopee Offer theo khóa chính (không giới hạn 30.000 dòng, tối ưu RAM khi đẩy lên Storefront).
     */
    async forEachOfferPage(
        username: string | undefined,
        onPage: (docs: ShopeeOfferItem[], loaded: number, total: number) => Promise<void> | void,
        options?: {
            pageSize?: number;
            sortBy?: string;
            maxItems?: number;
            startAfterId?: string;
            shouldCancel?: () => boolean;
        },
    ): Promise<{ loaded: number; total: number }> {
        const targetUser = username || this.getUsername();
        const pageSize = Math.min(500, Math.max(1, options?.pageSize || 500));
        const maxItems = options?.maxItems && options.maxItems > 0 ? options.maxItems : Infinity;
        const electron = (window as any).electron;
        const seen = new Set<string>();
        let loaded = 0;
        let totalDocs = 0;

        const useLocalCursor = Boolean(electron?.listLocalShopeeOffers) && (!options?.sortBy || options.sortBy === 'id_asc');
        if (useLocalCursor) {
            let afterId = String(options?.startAfterId || '').trim();
            let usedLocal = false;
            let pageIdx = 0;
            while (loaded < maxItems && !options?.shouldCancel?.()) {
                // Cập nhật lại tổng số dòng trong kho mỗi 10 trang (~5.000 SP) hoặc khi Shopee đang đồng bộ song song
                const refreshTotal = pageIdx === 0 || pageIdx % 10 === 0 || this.currentState.isSyncing;
                const localRes = await electron.listLocalShopeeOffers({
                    username: targetUser,
                    sortBy: 'id_asc',
                    afterId,
                    includeTotal: refreshTotal,
                    page: { pageNumber: 0, size: pageSize },
                }).catch(() => null);
                if (!localRes?.success || !localRes.data) break;
                const rawDocs: ShopeeOfferItem[] = Array.isArray(localRes.data.docs) ? localRes.data.docs : [];
                if (typeof localRes.data.totalDocs === 'number' && localRes.data.totalDocs > 0) {
                    const liveTotal = Math.max(localRes.data.totalDocs, this.currentState.totalInDb || 0);
                    if (liveTotal > totalDocs) totalDocs = liveTotal;
                } else if ((this.currentState.totalInDb || 0) > totalDocs) {
                    totalDocs = this.currentState.totalInDb;
                }
                if (rawDocs.length === 0) {
                    if (usedLocal || totalDocs > 0) break;
                    // Kho cục bộ trống -> fallback xuống listOffers (có thể đọc server)
                    break;
                }
                usedLocal = true;
                pageIdx++;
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
                    pageItems.push(this.applyRemovedImagesFilterToOffer(raw, targetUser));
                }
                if (pageItems.length > 0) {
                    loaded += pageItems.length;
                    await onPage(pageItems, loaded, Math.max(totalDocs, loaded, this.currentState.totalInDb || 0));
                }
                if (!nextAfterId || nextAfterId === afterId || rawDocs.length < pageSize) break;
                afterId = nextAfterId;
            }
            if (usedLocal) {
                return { loaded, total: Math.max(totalDocs, loaded, this.currentState.totalInDb || 0) };
            }
        }

        let pageNumber = 0;
        while (loaded < maxItems && !options?.shouldCancel?.()) {
            const res = await this.listOffers({
                username: targetUser,
                pageNumber,
                size: pageSize,
                sortBy: options?.sortBy || 'updatedAt',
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

    async forEachOffersUpdatedSince(
        username: string | undefined,
        cursor: { updatedSince?: string; updatedAfter?: string; updatedAfterId?: string },
        onPage: (docs: ShopeeOfferItem[], loaded: number, total: number) => Promise<void> | void,
        options?: {
            pageSize?: number;
            shouldCancel?: () => boolean;
        },
    ): Promise<{ loaded: number; total: number; updatedAfter: string; updatedAfterId: string }> {
        const targetUser = username || this.getUsername();
        const pageSize = Math.min(500, Math.max(1, options?.pageSize || 500));
        const electron = (window as any).electron;
        let updatedAfter = String(cursor?.updatedAfter || '').trim();
        let updatedAfterId = String(cursor?.updatedAfterId || '').trim();
        const updatedSince = String(cursor?.updatedSince || '').trim();
        let loaded = 0;
        let totalDocs = Math.max(0, this.currentState.totalInDb || 0);

        if (!electron?.listLocalShopeeOffers) {
            return { loaded: 0, total: totalDocs, updatedAfter, updatedAfterId };
        }

        while (!options?.shouldCancel?.()) {
            const localRes = await electron.listLocalShopeeOffers({
                username: targetUser,
                sortBy: 'updated_asc',
                updatedSince: updatedAfter ? '' : updatedSince,
                updatedAfter,
                updatedAfterId,
                includeTotal: true,
                page: { pageNumber: 0, size: pageSize },
            }).catch(() => null);
            if (!localRes?.success || !localRes.data) break;
            const rawDocs: ShopeeOfferItem[] = Array.isArray(localRes.data.docs) ? localRes.data.docs : [];
            const dbTotal = Number(localRes.data.totalInDb || localRes.data.totalDocs || 0);
            if (dbTotal > totalDocs) totalDocs = dbTotal;
            if ((this.currentState.totalInDb || 0) > totalDocs) {
                totalDocs = this.currentState.totalInDb;
            }
            if (rawDocs.length === 0) break;

            const lastRaw: any = rawDocs[rawDocs.length - 1];
            const nextUpdatedAt = String(lastRaw?.updatedAt || lastRaw?.updated_at || '').trim();
            const nextId = String(lastRaw?.id || lastRaw?._id || '').trim();
            if (!nextUpdatedAt || (nextUpdatedAt === updatedAfter && nextId === updatedAfterId)) {
                break;
            }

            const pageItems = rawDocs.map((raw) => this.applyRemovedImagesFilterToOffer(raw, targetUser));
            loaded += pageItems.length;
            updatedAfter = nextUpdatedAt;
            updatedAfterId = nextId;
            await onPage(pageItems, loaded, Math.max(totalDocs, loaded));

            if (rawDocs.length < pageSize) break;
        }

        return { loaded, total: totalDocs, updatedAfter, updatedAfterId };
    }

    /**
     * Tải trọn bộ toàn bộ các trang sản phẩm Shopee Offer của tài khoản (không còn giới hạn 30.000 dòng).
     */
    async listAllOffers(
        username?: string,
        onProgress?: (loaded: number, total: number) => void,
        options?: {
            maxItems?: number;
            sortBy?: string;
            shouldCancel?: () => boolean;
        },
    ): Promise<ShopeeOfferItem[]> {
        const collected: ShopeeOfferItem[] = [];
        await this.forEachOfferPage(
            username,
            (docs, loaded, total) => {
                collected.push(...docs);
                if (onProgress) {
                    onProgress(loaded, total);
                }
            },
            {
                pageSize: 500,
                maxItems: options?.maxItems,
                sortBy: options?.sortBy,
                shouldCancel: options?.shouldCancel,
            },
        );
        return collected;
    }

    /**
     * Đối soát an toàn database với danh sách sản phẩm/shop còn tồn tại trên Shopee Affiliate.
     * Chỉ gửi reconcile lên server khi reconcileScope === 'all' để tránh xóa nhầm dữ liệu server trong các lượt dọn theo từng shop/phạm vi cục bộ.
     */
    async reconcileActiveOffers(
        activeIds: string[],
        username: string,
        sourceUrl: string,
        options?: {
            activeItemIds?: string[];
            reconcileScope?: 'all' | 'product_offer' | 'commission_xtra' | 'shop' | 'shops_list';
            reconcileShopId?: string;
            activeShopIds?: string[];
        },
    ): Promise<{ pruned: number; totalInDb: number }> {
        const scope = options?.reconcileScope || 'all';
        const activeItemIds = Array.isArray(options?.activeItemIds) ? options!.activeItemIds! : [];
        const activeShopIds = Array.isArray(options?.activeShopIds) ? options!.activeShopIds! : [];
        const reconcileShopId = String(options?.reconcileShopId || '').trim();

        const hasTargets =
            (scope === 'shops_list' && activeShopIds.length > 0) ||
            (scope === 'shop' && reconcileShopId.length > 0 && (activeIds.length > 0 || activeItemIds.length > 0)) ||
            ((scope === 'all' || scope === 'product_offer' || scope === 'commission_xtra') &&
                (activeIds.length > 0 || activeItemIds.length > 0));
        if (!hasTargets) {
            return { pruned: 0, totalInDb: 0 };
        }

        let pruned = 0;
        let totalInDb = 0;

        const apiBase = this.getApiBase();
        const appToken = this.getActiveToken();
        if (scope === 'all' && apiBase && appToken && this.config?.settings?.gen && activeIds.length > 0) {
            try {
                const payload = {
                    username,
                    year: this.year,
                    appId: 'ai.typing',
                    appToken,
                    sourceUrl,
                    offers: [],
                    reconcile: true,
                    activeIds,
                    activeItemIds,
                };
                const res: any = await firstValueFrom(
                    this.http
                        .post<any>(
                            `${apiBase}/crawl/shopee/offers/sync`,
                            { params: this._h.encrypt(payload, this.config.settings.gen) },
                            HTTP_OPTIONS,
                        )
                        .pipe(catchError(() => of(null))),
                );
                const data = res?.data || res;
                if (data && data.success) {
                    pruned = data.pruned || 0;
                    if (typeof data.totalInDb === 'number') {
                        totalInDb = data.totalInDb;
                    }
                }
            } catch (_) {}
        }

        const electron = (window as any).electron;
        if (electron?.saveLocalShopeeOffers) {
            try {
                const localRes = await electron.saveLocalShopeeOffers({
                    username,
                    sourceUrl,
                    offers: [],
                    reconcile: true,
                    activeIds,
                    activeItemIds,
                    reconcileScope: scope,
                    reconcileShopId,
                    activeShopIds,
                });
                if (localRes?.success) {
                    if (typeof localRes.pruned === 'number') {
                        pruned = Math.max(pruned, localRes.pruned);
                    }
                    if (typeof localRes.totalInDb === 'number' && localRes.totalInDb > 0) {
                        totalInDb = localRes.totalInDb;
                    }
                }
            } catch (_) {}
        }

        return { pruned, totalInDb: totalInDb || activeIds.length };
    }

    private sleep(ms: number, signal?: AbortSignal): Promise<void> {
        if (signal?.aborted) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            const onAbort = () => {
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(() => {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            if (signal) {
                signal.addEventListener('abort', onAbort, { once: true });
            }
        });
    }

    private async waitForWebviewIdle(webview: any, maxMs = 7000, signal?: AbortSignal): Promise<void> {
        if (!webview) return;
        const started = Date.now();
        while (Date.now() - started < maxMs) {
            if (signal?.aborted || this._cancelRequested) return;
            let loading = false;
            try {
                loading = typeof webview.isLoading === 'function' ? !!webview.isLoading() : false;
            } catch (_) {
                loading = false;
            }
            if (!loading) {
                await this.sleep(120, signal);
                return;
            }
            await this.sleep(120, signal);
        }
    }

    /**
     * Đồng bộ sản phẩm Shopee Offer từ cửa sổ Web Tools đang mở affiliate.shopee.vn:
     * - Chế độ mặc định ('multi_category'): tự động quét lần lượt nhiều Danh mục / Bộ lọc / Sắp xếp
     *   để vượt trần 500 SP/danh sách của Shopee, tự gán tên danh mục và cộng dồn không xóa sản phẩm cũ.
     * - Chế độ 'current_view': giữ nguyên bộ lọc / từ khóa / shop đang mở trên Web Tools, quét hết các trang và cộng dồn vào kho.
     * - Lưu tăng dần theo từng batch lên cả CouchDB Server 3 ({username}_shopee_offers_2023) và SQLite cục bộ.
     */
    async syncAllFromWebview(webview: any, options?: ShopeeOfferSyncOptions): Promise<void> {
        if (this._syncStateSubject.value.isSyncing) {
            return;
        }
        if (!webview || typeof webview.executeJavaScript !== 'function') {
            this.toastr.warning('Không tìm thấy cửa sổ Web Tools đang mở Shopee Affiliate.');
            return;
        }

        const requestedMode: 'multi_category' | 'current_view' = options?.mode || 'multi_category';
        const keepExisting = options?.keepExisting !== false;
        const maxSlices = Math.max(1, Math.min(60, options?.maxSlices || 40));
        const maxShopsPerRun = Math.max(10, Math.min(300, options?.maxShopsPerRun || 30));

        const username = this.getUsername();
        this.clearStopWatchdog();
        this._syncRunId += 1;
        const runId = this._syncRunId;
        this._cancelRequested = false;
        const abortController = new AbortController();
        this._syncAbortController = abortController;
        const signal = abortController.signal;

        const isCurrentRun = () => this._syncRunId === runId;
        const safeUpdateState = (patch: Partial<ShopeeOfferSyncState>) => {
            if (isCurrentRun()) {
                this.updateState(patch);
            }
        };

        safeUpdateState({
            isSyncing: true,
            stopping: false,
            mode: requestedMode,
            currentSliceIndex: 1,
            totalSlices: 1,
            currentSliceLabel: requestedMode === 'multi_category' ? 'Mặc định' : 'Trang hiện tại',
            currentPage: 1,
            totalPages: 0,
            pagesSynced: 0,
            collectedCount: 0,
            savedServerCount: 0,
            savedLocalCount: 0,
            totalInDb: 0,
            reconnecting: false,
            waitingManualVerify: false,
            statusText: 'Đang kiểm tra trang Shopee Affiliate Offer...',
            lastFinishedMessage: '',
            error: '',
        });

        const collectedMap = new Map<string, ShopeeOfferItem>();
        const collectedByItemId = new Map<string, string>();
        const pendingQueue = new Map<string, ShopeeOfferItem>();
        const persistedLocalIds = new Set<string>();
        const persistedServerIds = new Set<string>();
        const pendingEnrichIds = new Set<string>();
        let totalServerSaved = 0;
        let totalLocalSaved = 0;
        let failedLocalBatches = 0;
        let lastPersistError = '';
        let latestTotalInDb = 0;
        let pagesSynced = 0;
        let slicesCompleted = 0;
        let shopSlicesTried = 0;
        let shopSlicesWithNew = 0;
        let skippedResumeShops = 0;
        let totalDiscoveredShops = 0;
        let remainingShopsAfterRun = 0;
        let shopRateLimited = false;
        let pendingManualVerify: { blocked: string; message: string } | null = null;
        let prunedCount = 0;
        let xtraShopListCompletedCleanly = false;
        let adaptiveDelayMultiplier = 1;
        let consecutiveCleanPages = 0;
        let consecutive429Hits = 0;
        const xtraActiveShopIds = new Set<string>();
        const pendingLinkGenQueue = new Map<string, ShopeeOfferItem>();
        const shopCheckpointKey = `ai_type_shopee_shop_sync_cp_v1::${String(username || 'default').trim().toLowerCase()}`;
        const brandShopCatalogKey = `ai_type_shopee_brand_shops_v1::${String(username || 'default').trim().toLowerCase()}`;
        const SHOP_CHECKPOINT_TTL_MS = 24 * 60 * 60 * 1000;
        let sourceUrl = 'https://affiliate.shopee.vn/offer/product_offer';

        type BrandShopCatalogEntry = {
            id: string;
            shopId?: string;
            offerId?: string;
            name: string;
            rate?: number;
            sellerRate?: number;
            categoryName?: string;
            trace?: string;
            detailUrl: string;
            lastSyncedAt?: string;
            lastSeenAt?: string;
            missedRuns?: number;
            isActive?: boolean;
        };

        const resolveBrandOfferDetailUrl = (raw: any): string => {
            const rawUrl = String(raw?.detailUrl || raw?.detail_url || '').trim();
            if (rawUrl && /\/offer\/(?:brand_offer|shop_offer)\/\d+/i.test(rawUrl)) {
                return rawUrl.startsWith('http')
                    ? rawUrl
                    : `https://affiliate.shopee.vn${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
            }
            const idPart = String(raw?.offerId || raw?.shopId || raw?.id || '').trim();
            if (!/^\d{3,14}$/.test(idPart)) return '';
            const trace = String(raw?.trace || '').trim();
            return `https://affiliate.shopee.vn/offer/brand_offer/${idPart}${trace ? `?trace=${encodeURIComponent(trace)}` : ''}`;
        };

        const brandShopCatalog = new Map<string, BrandShopCatalogEntry>();
        const dirtyBrandShopIds = new Set<string>();
        let brandShopCatalogCompleted = false;
        let lastSavedCatalogCompleted: boolean | null = null;
        const electronBridge = (window as any).electron;
        const hasBrandShopDbBridge =
            typeof electronBridge?.saveLocalShopeeBrandShops === 'function' &&
            typeof electronBridge?.listLocalShopeeBrandShops === 'function';
        let lastCatalogSavePromise: Promise<void> = Promise.resolve();

        const loadLegacyBrandShopCatalog = (): void => {
            try {
                const raw = localStorage.getItem(brandShopCatalogKey);
                if (!raw) return;
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object') return;
                if (Date.now() - (Number(parsed.updatedAt) || 0) > SHOP_CHECKPOINT_TTL_MS) {
                    localStorage.removeItem(brandShopCatalogKey);
                    return;
                }
                brandShopCatalogCompleted = Boolean(parsed.catalogCompleted);
                const list = Array.isArray(parsed.shops) ? parsed.shops : [];
                for (const s of list) {
                    const detailUrl = resolveBrandOfferDetailUrl(s);
                    const id = String(s?.id || s?.offerId || s?.shopId || '').trim();
                    if (!id || !detailUrl) continue;
                    brandShopCatalog.set(id, {
                        id,
                        shopId: String(s?.shopId || id).trim(),
                        offerId: String(s?.offerId || id).trim(),
                        name: String(s?.name || `Shop ${id}`).trim(),
                        rate: Number(s?.rate) || 0,
                        sellerRate: Number(s?.sellerRate) || 0,
                        categoryName: String(s?.categoryName || '').trim(),
                        trace: String(s?.trace || '').trim(),
                        detailUrl,
                    });
                }
            } catch (_) {}
        };

        const saveBrandShopCatalog = (completed = brandShopCatalogCompleted, forceFull = false): void => {
            brandShopCatalogCompleted = completed;
            if (hasBrandShopDbBridge) {
                const targetIds = forceFull
                    ? Array.from(brandShopCatalog.keys())
                    : Array.from(dirtyBrandShopIds);
                const completionChanged = lastSavedCatalogCompleted !== completed;
                if (!forceFull && targetIds.length === 0 && !completionChanged) {
                    return;
                }
                const snapshot = targetIds
                    .map((id) => brandShopCatalog.get(id))
                    .filter((s): s is BrandShopCatalogEntry => Boolean(s))
                    .map((s) => ({
                        ...s,
                        syncStatus: completedShopSet.has(s.id) ? 'completed' : 'pending',
                    }));
                dirtyBrandShopIds.clear();
                lastSavedCatalogCompleted = completed;
                const saveOp = Promise.resolve(
                    electronBridge.saveLocalShopeeBrandShops({
                        username,
                        shops: snapshot,
                        catalogCompleted: completed,
                    }),
                )
                    .then(() => undefined)
                    .catch((e: any) => {
                        console.warn('[ShopeeOffersService] saveLocalShopeeBrandShops lỗi:', e?.message || e);
                    });
                lastCatalogSavePromise = lastCatalogSavePromise.then(() => saveOp);
                return;
            }
            const snapshot = Array.from(brandShopCatalog.values()).map((s) => ({
                ...s,
                syncStatus: completedShopSet.has(s.id) ? 'completed' : 'pending',
            }));
            try {
                localStorage.setItem(
                    brandShopCatalogKey,
                    JSON.stringify({
                        updatedAt: Date.now(),
                        catalogCompleted: completed,
                        shops: snapshot,
                    }),
                );
            } catch (_) {}
        };

        const flushBrandShopCatalogSave = async (): Promise<void> => {
            try {
                await lastCatalogSavePromise;
            } catch (_) {}
        };

        const markShopStatusInDb = (
            shopId: string,
            syncStatus: 'pending' | 'completed' | 'error',
            productCount = 0,
            errorMsg = '',
        ): void => {
            if (!shopId || typeof electronBridge?.markLocalShopeeBrandShopStatus !== 'function') return;
            electronBridge
                .markLocalShopeeBrandShopStatus({
                    username,
                    shopId,
                    syncStatus,
                    productCount,
                    error: errorMsg,
                })
                .catch(() => {});
        };

        const clearBrandShopProgressOnly = (): void => {
            brandShopCatalogCompleted = false;
            lastSavedCatalogCompleted = false;
            dirtyBrandShopIds.clear();
            if (typeof electronBridge?.clearLocalShopeeBrandShopsProgress === 'function') {
                electronBridge
                    .clearLocalShopeeBrandShopsProgress({
                        username,
                        clearCatalog: false,
                    })
                    .catch(() => {});
                return;
            }
            try {
                localStorage.removeItem(brandShopCatalogKey);
            } catch (_) {}
        };

        const clearBrandShopCatalog = (): void => {
            clearBrandShopProgressOnly();
        };

        const mergeBrandShops = (rawList: any[]): number => {
            if (!Array.isArray(rawList) || rawList.length === 0) return 0;
            let added = 0;
            for (const s of rawList) {
                if (!s) continue;
                const detailUrl = resolveBrandOfferDetailUrl(s);
                if (!detailUrl) continue;
                const urlIdMatch = detailUrl.match(/\/offer\/(?:brand_offer|shop_offer)\/(\d+)/i);
                const key = String(s?.offerId || (urlIdMatch ? urlIdMatch[1] : '') || s?.id || '').trim();
                if (!key) continue;
                const traceFromUrl = (() => {
                    try {
                        return new URL(detailUrl).searchParams.get('trace') || '';
                    } catch (_) {
                        return '';
                    }
                })();
                const prev = brandShopCatalog.get(key);
                if (!prev) {
                    brandShopCatalog.set(key, {
                        id: key,
                        shopId: String(s?.shopId || s?.id || key).trim(),
                        offerId: String(s?.offerId || (urlIdMatch ? urlIdMatch[1] : '') || key).trim(),
                        name: String(s?.name || `Shop ${key}`).trim(),
                        rate: Number(s?.rate) || 0,
                        sellerRate: Number(s?.sellerRate) || Number(s?.rate) || 0,
                        categoryName: String(s?.categoryName || '').trim(),
                        trace: String(s?.trace || traceFromUrl || '').trim(),
                        detailUrl,
                        lastSyncedAt: String(s?.lastSyncedAt || s?.last_synced_at || '').trim(),
                        lastSeenAt: String(s?.lastSeenAt || s?.last_seen_at || '').trim(),
                        missedRuns: Number(s?.missedRuns ?? s?.missed_runs ?? 0) || 0,
                        isActive: s?.isActive === false || s?.is_active === 0 ? false : true,
                    });
                    dirtyBrandShopIds.add(key);
                    added += 1;
                } else {
                    const bestUrl = detailUrl.includes('trace=')
                        ? detailUrl
                        : (prev.detailUrl.includes('trace=') ? prev.detailUrl : (detailUrl || prev.detailUrl));
                    const nextName = String(s?.name || '').trim();
                    const incomingSynced = String(s?.lastSyncedAt || s?.last_synced_at || '').trim();
                    const incomingSeen = String(s?.lastSeenAt || s?.last_seen_at || '').trim();
                    const merged: BrandShopCatalogEntry = {
                        ...prev,
                        shopId: String(s?.shopId || prev.shopId || key).trim(),
                        offerId: String(s?.offerId || prev.offerId || key).trim(),
                        name: (nextName && !/^Shop \d+$/.test(nextName)) ? nextName : prev.name,
                        rate: Math.max(Number(s?.rate) || 0, prev.rate || 0),
                        sellerRate: Math.max(Number(s?.sellerRate) || 0, prev.sellerRate || 0),
                        categoryName: String(s?.categoryName || prev.categoryName || '').trim(),
                        trace: String(s?.trace || traceFromUrl || prev.trace || '').trim(),
                        detailUrl: bestUrl,
                        lastSyncedAt: incomingSynced > (prev.lastSyncedAt || '') ? incomingSynced : (prev.lastSyncedAt || ''),
                        lastSeenAt: incomingSeen > (prev.lastSeenAt || '') ? incomingSeen : (prev.lastSeenAt || ''),
                        missedRuns: s?.missedRuns !== undefined ? Number(s.missedRuns) || 0 : (prev.missedRuns || 0),
                        isActive: s?.isActive === false || s?.is_active === 0 ? false : (s?.isActive === true || s?.is_active === 1 ? true : prev.isActive),
                    };
                    if (
                        merged.shopId !== prev.shopId ||
                        merged.offerId !== prev.offerId ||
                        merged.name !== prev.name ||
                        merged.rate !== prev.rate ||
                        merged.sellerRate !== prev.sellerRate ||
                        merged.categoryName !== prev.categoryName ||
                        merged.trace !== prev.trace ||
                        merged.detailUrl !== prev.detailUrl
                    ) {
                        brandShopCatalog.set(key, merged);
                        dirtyBrandShopIds.add(key);
                    }
                }
            }
            return added;
        };

        const loadShopCheckpoint = (): Set<string> => {
            try {
                const raw = localStorage.getItem(shopCheckpointKey);
                if (!raw) return new Set<string>();
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object') return new Set<string>();
                if (Date.now() - (Number(parsed.updatedAt) || 0) > SHOP_CHECKPOINT_TTL_MS) {
                    localStorage.removeItem(shopCheckpointKey);
                    return new Set<string>();
                }
                if (Number(parsed.totalDiscoveredShops) > 0) {
                    totalDiscoveredShops = Math.max(totalDiscoveredShops, Number(parsed.totalDiscoveredShops));
                }
                return new Set<string>(
                    Array.isArray(parsed.completedShopIds)
                        ? parsed.completedShopIds.map((x: any) => String(x || '').trim()).filter(Boolean)
                        : [],
                );
            } catch (_) {
                return new Set<string>();
            }
        };

        const saveShopCheckpoint = (ids: Set<string>, lastShopId = '', lastProductCount = 0) => {
            if (lastShopId && hasBrandShopDbBridge) {
                markShopStatusInDb(lastShopId, 'completed', lastProductCount, '');
            }
            if (hasBrandShopDbBridge) {
                return;
            }
            try {
                localStorage.setItem(
                    shopCheckpointKey,
                    JSON.stringify({
                        updatedAt: Date.now(),
                        totalDiscoveredShops,
                        completedShopIds: Array.from(ids),
                    }),
                );
            } catch (_) {}
        };

        const clearShopCheckpoint = () => {
            try {
                localStorage.removeItem(shopCheckpointKey);
            } catch (_) {}
            if (hasBrandShopDbBridge) {
                clearBrandShopProgressOnly();
            }
        };

        const completedShopSet = hasBrandShopDbBridge ? new Set<string>() : loadShopCheckpoint();

        const loadBrandShopCatalogFromDb = async (): Promise<void> => {
            if (!hasBrandShopDbBridge) {
                loadLegacyBrandShopCatalog();
                return;
            }
            try {
                const dbRes: any = await electronBridge.listLocalShopeeBrandShops({ username });
                const dbShops = Array.isArray(dbRes?.shops) ? dbRes.shops : [];
                if (dbRes?.success && dbShops.length > 0) {
                    brandShopCatalog.clear();
                    mergeBrandShops(dbShops);
                    dirtyBrandShopIds.clear();
                    brandShopCatalogCompleted = Boolean(dbRes.catalogCompleted);
                    lastSavedCatalogCompleted = brandShopCatalogCompleted;
                    totalDiscoveredShops = Math.max(totalDiscoveredShops, brandShopCatalog.size);
                    completedShopSet.clear();
                    for (const cid of (dbRes.completedShopIds || [])) {
                        const cleanId = String(cid || '').trim();
                        if (cleanId) completedShopSet.add(cleanId);
                    }
                    return;
                }
            } catch (e: any) {
                console.warn('[ShopeeOffersService] listLocalShopeeBrandShops lỗi:', e?.message || e);
            }

            // Tự động di chuyển dữ liệu tạm từ localStorage cũ sang SQLite riêng của user (1 lần)
            loadLegacyBrandShopCatalog();
            const legacyCompleted = loadShopCheckpoint();
            if (brandShopCatalog.size > 0 || legacyCompleted.size > 0) {
                for (const cid of legacyCompleted) completedShopSet.add(cid);
                saveBrandShopCatalog(brandShopCatalogCompleted, true);
                await flushBrandShopCatalogSave();
                try {
                    localStorage.removeItem(brandShopCatalogKey);
                    localStorage.removeItem(shopCheckpointKey);
                } catch (_) {}
            }
        };

        const jitterMs = (minMs: number, maxMs: number): number =>
            Math.round(minMs + Math.random() * Math.max(0, maxMs - minMs));

        const waitHuman = async (minMs: number, maxMs: number): Promise<void> => {
            if (!isCurrentRun() || this._cancelRequested) return;
            await this.sleep(Math.round(jitterMs(minMs, maxMs) * adaptiveDelayMultiplier), signal);
        };

        const bumpBackoff = () => {
            consecutiveCleanPages = 0;
            adaptiveDelayMultiplier = Math.min(3, Number((adaptiveDelayMultiplier + 0.35).toFixed(2)));
        };

        const noteCleanPage = () => {
            consecutiveCleanPages += 1;
            if (consecutiveCleanPages >= 6 && adaptiveDelayMultiplier > 1) {
                consecutiveCleanPages = 0;
                adaptiveDelayMultiplier = Math.max(1, Number((adaptiveDelayMultiplier - 0.1).toFixed(2)));
            }
        };

        // Giữ kết nối/phiên đồng bộ khi gặp lỗi mạng tạm thời, timeout, 429 hoặc "Page Unavailable" (TUYỆT ĐỐI dừng chờ người dùng nếu gặp captcha/login/401/403)
        const KEEP_ALIVE_COOLDOWNS_MS = [8000, 20000, 45000];
        const waitForTransientRecovery = async (
            contextLabel: string,
            attemptIdx: number,
            reasonLabel: string,
        ): Promise<{ ok: boolean; manualVerify?: { blocked: string; message: string } }> => {
            if (!isCurrentRun() || this._cancelRequested) return { ok: false };
            bumpBackoff();
            await flushPending(true, true, true);
            const waitMs = KEEP_ALIVE_COOLDOWNS_MS[Math.min(attemptIdx, KEEP_ALIVE_COOLDOWNS_MS.length - 1)] + jitterMs(0, 2500);
            const totalSec = Math.ceil(waitMs / 1000);
            for (let elapsed = 0; elapsed < totalSec; elapsed++) {
                if (!isCurrentRun() || this._cancelRequested) {
                    safeUpdateState({ reconnecting: false });
                    return { ok: false };
                }
                const remain = totalSec - elapsed;
                safeUpdateState({
                    reconnecting: true,
                    statusText: `[Giữ kết nối · ${contextLabel}] ${reasonLabel} — tự kiểm tra lại sau ${remain}s (lần ${attemptIdx + 1}/${KEEP_ALIVE_COOLDOWNS_MS.length})...`,
                });
                await this.sleep(1000, signal);
            }
            safeUpdateState({ reconnecting: false });
            if (!isCurrentRun() || this._cancelRequested) return { ok: false };

            // Kiểm tra nhẹ trạng thái trang (chỉ đọc, không tự bấm/vượt xác minh)
            const probe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
            if (probe?.blocked === 'captcha' || probe?.blocked === 'login') {
                return { ok: false, manualVerify: probe };
            }
            return { ok: true };
        };

        // Đếm ngược và tự động tiếp tục quét cho gián đoạn tạm thời / lô kế tiếp (TUYỆT ĐỐI dừng chờ người dùng nếu phát hiện captcha/login)
        const waitAutoContinueCountdown = async (
            waitMs: number,
            labelPrefix: string,
            reasonText: string,
            doneCount: number,
            totalCount: number,
        ): Promise<{ ok: boolean; manualVerify?: { blocked: string; message: string } }> => {
            if (!isCurrentRun() || this._cancelRequested) return { ok: false };
            await flushPending(true, true, true);
            const preProbe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
            if (preProbe?.blocked === 'captcha' || preProbe?.blocked === 'login') {
                return { ok: false, manualVerify: preProbe };
            }
            const remainingNow = totalCount > 0 ? Math.max(0, totalCount - doneCount) : 0;
            safeUpdateState({
                completedShops: doneCount,
                totalShops: totalCount,
                remainingShops: remainingNow,
            });
            const totalSec = Math.ceil(waitMs / 1000);
            for (let elapsed = 0; elapsed < totalSec; elapsed++) {
                if (!isCurrentRun() || this._cancelRequested) {
                    safeUpdateState({ reconnecting: false });
                    return { ok: false };
                }
                const remain = totalSec - elapsed;
                safeUpdateState({
                    reconnecting: true,
                    statusText: `[${labelPrefix}] ${reasonText} (${doneCount}/${totalCount} shop) — tự quét tiếp sau ${remain}s...`,
                });
                await this.sleep(1000, signal);
            }
            safeUpdateState({ reconnecting: false });
            if (!isCurrentRun() || this._cancelRequested) return { ok: false };
            const postProbe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
            if (postProbe?.blocked === 'captcha' || postProbe?.blocked === 'login') {
                return { ok: false, manualVerify: postProbe };
            }
            return { ok: true };
        };

        const emitSyncedEvent = () => {
            window.dispatchEvent(
                new CustomEvent('shopee-offers-synced', {
                    detail: {
                        username,
                        pagesSynced,
                        slicesCompleted,
                        collectedCount: collectedMap.size,
                        savedServerCount: totalServerSaved,
                        savedLocalCount: totalLocalSaved,
                        totalInDb: latestTotalInDb,
                    },
                }),
            );
        };

        const flushPendingLinkGen = async (force = false) => {
            if (!isCurrentRun() || this._cancelRequested || shopRateLimited || pendingManualVerify || pendingLinkGenQueue.size === 0) return;
            if (!force && pendingLinkGenQueue.size < 80) return;
            const batch = Array.from(pendingLinkGenQueue.values()).slice(0, 80);
            batch.forEach((it) => {
                if (it.id) pendingLinkGenQueue.delete(it.id);
            });
            try {
                safeUpdateState({
                    statusText: `Đang tạo link Affiliate Shopee (s.shopee.vn) nhanh cho lô ${batch.length} sản phẩm...`,
                });
                const lgRes = await this.raceWithAbortAndTimeout(
                    this.generateAffiliateLinks(batch, {
                        webview,
                        persist: false,
                        username,
                        signal,
                        onStatus: (text) => safeUpdateState({ statusText: text }),
                    }),
                    120000,
                    signal,
                    'Tạo link Affiliate quá thời gian chờ',
                );
                if (lgRes?.blockedKind === 'captcha' || lgRes?.blockedKind === 'auth' || lgRes?.needLogin) {
                    pendingManualVerify = {
                        blocked: lgRes.blockedKind || 'auth',
                        message: lgRes.error || 'Shopee yêu cầu đăng nhập hoặc xác minh bảo mật khi tạo link Affiliate. Vui lòng hoàn tất thủ công trên Web Tools rồi bấm Tiếp tục.',
                    };
                    shopRateLimited = true;
                } else if (lgRes?.rateLimited) {
                    bumpBackoff();
                    shopRateLimited = true;
                }
                const withLinks = batch.filter((it) => it.id && this.getBestAffiliateLink(it));
                if (withLinks.length > 0 && isCurrentRun()) {
                    const res = await this.persistBatch(
                        withLinks,
                        username,
                        sourceUrl,
                        this._cancelRequested ? 8000 : 15000,
                    );
                    if (res.totalInDb > 0) latestTotalInDb = res.totalInDb;
                    if (res.localOk) {
                        withLinks.forEach((it) => {
                            if (it.id) persistedLocalIds.add(it.id);
                        });
                        totalLocalSaved = persistedLocalIds.size;
                    }
                    if (res.serverOk) {
                        withLinks.forEach((it) => {
                            if (it.id) persistedServerIds.add(it.id);
                        });
                        totalServerSaved = persistedServerIds.size;
                    }
                    safeUpdateState({
                        savedServerCount: totalServerSaved,
                        savedLocalCount: totalLocalSaved,
                        totalInDb: latestTotalInDb,
                    });
                    emitSyncedEvent();
                }
            } catch (_) {}
        };

        const flushPending = async (force = false, skipLinkGen = false, skipEnrich = false) => {
            if (!isCurrentRun() || pendingQueue.size === 0) return;
            if (!force && pendingQueue.size < 80) return;

            const electron = (window as any).electron;
            const hasLocalBridge = typeof electron?.saveLocalShopeeOffers === 'function';
            const batchAll = Array.from(pendingQueue.values());
            let anySavedNow = false;

            // BƯỚC 1: Lưu NGAY dữ liệu thô vừa quét vào SQLite cục bộ & Server trước khi chạy làm giàu ảnh/tạo link chậm
            // (đảm bảo không bao giờ mất sản phẩm nếu người dùng dừng giữa chừng hoặc Shopee phản hồi chậm)
            for (let i = 0; i < batchAll.length; i += 200) {
                if (!isCurrentRun()) return;
                const slice = batchAll.slice(i, i + 200);
                const res = await this.persistBatch(
                    slice,
                    username,
                    sourceUrl,
                    this._cancelRequested ? 8000 : 15000,
                );
                if (!isCurrentRun()) return;

                if (res.localOk) {
                    slice.forEach((it) => {
                        if (it.id) {
                            persistedLocalIds.add(it.id);
                            pendingQueue.delete(it.id);
                        }
                    });
                    totalLocalSaved = persistedLocalIds.size;
                    anySavedNow = true;
                } else if (hasLocalBridge) {
                    failedLocalBatches += 1;
                    if (res.error) lastPersistError = res.error;
                }

                if (res.serverOk) {
                    slice.forEach((it) => {
                        if (it.id) {
                            persistedServerIds.add(it.id);
                            if (!hasLocalBridge) {
                                pendingQueue.delete(it.id);
                            }
                        }
                    });
                    totalServerSaved = persistedServerIds.size;
                    anySavedNow = true;
                }

                if (res.totalInDb > 0) latestTotalInDb = res.totalInDb;
                safeUpdateState({
                    savedServerCount: totalServerSaved,
                    savedLocalCount: totalLocalSaved,
                    totalInDb: latestTotalInDb,
                });
            }

            if (anySavedNow && isCurrentRun()) {
                emitSyncedEvent();
            }

            // Khi đang dừng chủ động hoặc đang quét nhanh danh sách Shop/XTRA -> lưu ngay rồi gom link Affiliate theo lô 100 SP sau
            if (skipLinkGen && skipEnrich) {
                batchAll.forEach((it) => {
                    if (it.id && !this.getBestAffiliateLink(it)) {
                        pendingLinkGenQueue.set(it.id, it);
                    }
                });
                return;
            }
            if ((skipLinkGen && !skipEnrich) || this._cancelRequested || !isCurrentRun()) return;

            // BƯỚC 2: Làm giàu giá, ảnh, video (chỉ chạy ở Pha 1/UI, bỏ qua khi quét 700+ shop để không nghẽn Shopee storefront)
            const enrichedToUpdate = new Map<string, ShopeeOfferItem>();
            if (!skipEnrich && electron?.invoke) {
                const needsEnrich = batchAll.filter(
                    (it) =>
                        it.id &&
                        !pendingEnrichIds.has(it.id) &&
                        (!it.images || it.images.length <= 1 || !it.video_url || !it.price) &&
                        (it.item_id || it.product_link),
                );
                if (needsEnrich.length > 0) {
                    needsEnrich.forEach((it) => {
                        if (it.id) pendingEnrichIds.add(it.id);
                    });
                    safeUpdateState({
                        statusText: `Đang cập nhật giá, ảnh và video cho ${needsEnrich.length} sản phẩm (${Math.min(needsEnrich.length, 2)} luồng ổn định)...`,
                    });
                    const CONCURRENCY = 2;
                    for (let ei = 0; ei < needsEnrich.length; ei += CONCURRENCY) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        const chunk = needsEnrich.slice(ei, ei + CONCURRENCY);
                        await Promise.all(
                            chunk.map(async (it) => {
                                try {
                                    const dRes: any = await this.raceWithAbortAndTimeout(
                                        electron.invoke('fetch-shopee-product-images', {
                                            shopId: it.shop_id || '',
                                            itemId: it.item_id || '',
                                            offerId: it._id || it.id || '',
                                            productName: it.product_name || '',
                                            productLink: it.product_link || '',
                                            offerLink: it.offer_link || it.short_link || '',
                                            forceFresh: false,
                                            fastOnly: true,
                                        }),
                                        8000,
                                        signal,
                                        'Lấy thông tin sản phẩm quá thời gian chờ',
                                    );
                                    if (dRes?.success) {
                                        let changed = false;
                                        if (Number(dRes.price) > 0 && dRes.price !== it.price) {
                                            it.price = Math.round(Number(dRes.price));
                                            changed = true;
                                        }
                                        if (Number(dRes.original_price) > 0) {
                                            it.original_price = Math.round(Number(dRes.original_price));
                                            changed = true;
                                        }
                                        if (Array.isArray(dRes.images) && dRes.images.length > 0) {
                                            it.images = dRes.images;
                                            it.image_url = dRes.images[0];
                                            changed = true;
                                        }
                                        if (dRes.video_url) {
                                            it.video_url = dRes.video_url;
                                            changed = true;
                                        }
                                        if (Array.isArray(dRes.video_urls) && dRes.video_urls.length > 0) {
                                            it.video_urls = dRes.video_urls;
                                            changed = true;
                                        }
                                        if (Array.isArray(dRes.attributes) && dRes.attributes.length > 0) {
                                            it.attributes = dRes.attributes;
                                            changed = true;
                                        }
                                        if (Array.isArray(dRes.variations) && dRes.variations.length > 0) {
                                            it.variations = dRes.variations;
                                            changed = true;
                                        }
                                        if (typeof dRes.description === 'string' && dRes.description.trim()) {
                                            it.description = dRes.description.trim();
                                            changed = true;
                                        }
                                        if (it.price > 0 && it.commission_rate > 0) {
                                            it.commission_amount = Math.round((it.price * it.commission_rate) / 100);
                                        }
                                        if (changed && it.id) {
                                            enrichedToUpdate.set(it.id, it);
                                        }
                                    }
                                } catch (_) {}
                            }),
                        );
                        if (ei + CONCURRENCY < needsEnrich.length && isCurrentRun() && !this._cancelRequested) {
                            await waitHuman(1200, 1800);
                        }
                    }
                }
            }

            if (isCurrentRun() && !this._cancelRequested && !shopRateLimited && !pendingManualVerify) {
                for (let i = 0; i < batchAll.length; i += 50) {
                    if (!isCurrentRun() || this._cancelRequested || shopRateLimited || pendingManualVerify) break;
                    const slice = batchAll.slice(i, i + 50);
                    const missingAffItems = slice.filter((it) => !this.getBestAffiliateLink(it));
                    if (missingAffItems.length > 0) {
                        try {
                            const st = this._syncStateSubject.value;
                            const prefix =
                                st.totalSlices && st.totalSlices > 1
                                    ? `[DM ${st.currentSliceIndex}/${st.totalSlices}] `
                                    : '';
                            safeUpdateState({
                                statusText: `${prefix}Đang tạo link Affiliate Shopee (s.shopee.vn) chậm cho ${missingAffItems.length} sản phẩm...`,
                            });
                            const lgRes = await this.raceWithAbortAndTimeout(
                                this.generateAffiliateLinks(missingAffItems, {
                                    webview,
                                    persist: false,
                                    username,
                                    signal,
                                    onStatus: (text) => safeUpdateState({ statusText: `${prefix}${text}` }),
                                }),
                                120000,
                                signal,
                                'Tạo link Affiliate quá thời gian chờ',
                            );
                            if (lgRes?.blockedKind === 'captcha' || lgRes?.blockedKind === 'auth' || lgRes?.needLogin) {
                                pendingManualVerify = {
                                    blocked: lgRes.blockedKind || 'auth',
                                    message: lgRes.error || 'Shopee yêu cầu đăng nhập hoặc xác minh bảo mật khi tạo link Affiliate. Vui lòng hoàn tất thủ công trên Web Tools rồi bấm Tiếp tục.',
                                };
                                shopRateLimited = true;
                            } else if (lgRes?.rateLimited) {
                                bumpBackoff();
                                shopRateLimited = true;
                            }
                            missingAffItems.forEach((it) => {
                                if (it.id && this.getBestAffiliateLink(it)) {
                                    enrichedToUpdate.set(it.id, it);
                                }
                            });
                        } catch (_) {}
                    }
                }
            }

            // Cập nhật lại các sản phẩm đã được làm giàu ảnh/video/giá hoặc đã có thêm link Affiliate
            if (isCurrentRun() && enrichedToUpdate.size > 0) {
                const updatedList = Array.from(enrichedToUpdate.values());
                for (let i = 0; i < updatedList.length; i += 100) {
                    if (!isCurrentRun()) return;
                    const slice = updatedList.slice(i, i + 100);
                    const res = await this.persistBatch(
                        slice,
                        username,
                        sourceUrl,
                        this._cancelRequested ? 8000 : 15000,
                    );
                    if (res.totalInDb > 0) latestTotalInDb = res.totalInDb;
                    if (res.localOk) {
                        slice.forEach((it) => {
                            if (it.id) persistedLocalIds.add(it.id);
                        });
                        totalLocalSaved = persistedLocalIds.size;
                    }
                    if (res.serverOk) {
                        slice.forEach((it) => {
                            if (it.id) persistedServerIds.add(it.id);
                        });
                        totalServerSaved = persistedServerIds.size;
                    }
                    safeUpdateState({
                        savedServerCount: totalServerSaved,
                        savedLocalCount: totalLocalSaved,
                        totalInDb: latestTotalInDb,
                    });
                }
                if (isCurrentRun()) {
                    emitSyncedEvent();
                }
            }
        };

        const absorbOffers = (
            list: ShopeeOfferItem[],
            assignCategoryName = '',
            assignShopContext?: { shopId?: string; shopName?: string; extraRate?: number },
        ): number => {
            if (!Array.isArray(list)) return 0;
            let added = 0;
            const cleanCatName = String(assignCategoryName || '').trim();
            const ctxShopId = String(assignShopContext?.shopId || '').trim();
            const ctxShopName = this.normalizeShopDisplayName(assignShopContext?.shopName || '');
            const ctxExtraRate = Number(assignShopContext?.extraRate) || 0;
            for (const rawItem of list) {
                if (!rawItem || !rawItem.id) continue;
                const resolvedCat = resolveShopeeCategoryName(rawItem.category_id, rawItem.category_name || cleanCatName);
                const cleanShopName = this.normalizeShopDisplayName(rawItem.shop_name) || ctxShopName;
                const rawItemId = String(rawItem.item_id || '').trim();
                const rawShopId = String(rawItem.shop_id || '').trim() || ctxShopId;
                const item: ShopeeOfferItem = {
                    ...rawItem,
                    shop_id: rawShopId || rawItem.shop_id,
                    shop_name: cleanShopName,
                    category_name: resolvedCat || rawItem.category_name,
                    ...(ctxExtraRate > 0 && !rawItem.extra_commission_rate && !rawItem.seller_commission_rate
                        ? {
                              seller_commission_rate: ctxExtraRate,
                              extra_commission_rate: ctxExtraRate,
                              commission_rate: rawItem.commission_rate || ctxExtraRate,
                          }
                        : {}),
                };
                const existingKey = (rawItemId && collectedByItemId.get(rawItemId)) || item.id;
                const prev = collectedMap.get(existingKey);
                if (!prev) {
                    const canonicalKey = rawShopId && rawItemId ? `offer_${rawShopId}_${rawItemId}` : item.id;
                    const normalizedItem: ShopeeOfferItem = canonicalKey !== item.id
                        ? { ...item, _id: canonicalKey, id: canonicalKey }
                        : item;
                    collectedMap.set(canonicalKey, normalizedItem);
                    pendingQueue.set(canonicalKey, normalizedItem);
                    if (rawItemId) collectedByItemId.set(rawItemId, canonicalKey);
                    added += 1;
                } else {
                    const merged = this.mergeOfferPair(prev, item);
                    const canonicalKey = (merged.shop_id && merged.item_id)
                        ? `offer_${merged.shop_id}_${merged.item_id}`
                        : (merged.id || existingKey);
                    merged._id = canonicalKey;
                    merged.id = canonicalKey;
                    if (existingKey !== canonicalKey) {
                        collectedMap.delete(existingKey);
                        pendingQueue.delete(existingKey);
                        persistedLocalIds.delete(existingKey);
                        persistedServerIds.delete(existingKey);
                        pendingEnrichIds.delete(existingKey);
                        totalLocalSaved = persistedLocalIds.size;
                        totalServerSaved = persistedServerIds.size;
                    }
                    collectedMap.set(canonicalKey, merged);
                    pendingQueue.set(canonicalKey, merged);
                    if (merged.item_id) collectedByItemId.set(String(merged.item_id).trim(), canonicalKey);
                }
            }
            return added;
        };

        const scanActiveViewPages = async (ctx: {
            label: string;
            sliceIndex: number;
            totalSlices: number;
            assignCategoryName?: string;
            assignShopContext?: { shopId?: string; shopName?: string; extraRate?: number };
            allowEarlySkip?: boolean;
            skipLinkGenDuringScan?: boolean;
            skipEnrichDuringScan?: boolean;
            collectActiveIds?: Set<string>;
            collectActiveItemIds?: Set<string>;
            onBrandShopsCaptured?: (shops: any[]) => void;
            restEveryPages?: number;
        }): Promise<{
            blocked: { blocked: string; message: string } | null;
            reachedEndCleanly: boolean;
            startedFromPageOne: boolean;
            stoppedByTimeout: boolean;
            addedInSlice: number;
        }> => {
            const prefix =
                ctx.totalSlices > 1
                    ? `[DM ${ctx.sliceIndex}/${ctx.totalSlices}: ${ctx.label}] `
                    : (ctx.label ? `[${ctx.label}] ` : '');

            safeUpdateState({
                currentSliceIndex: ctx.sliceIndex,
                totalSlices: ctx.totalSlices,
                currentSliceLabel: ctx.label,
                currentPage: 1,
                totalPages: 0,
            });

            let beginRes: any = await this.execJsWithTimeout(webview, SHOPEE_BEGIN_SYNC_SCRIPT, 12000, signal);
            if (beginRes?.jumpedToFirst) {
                safeUpdateState({ statusText: `${prefix}Đang quay về trang 1...` });
                await this.sleep(450, signal);
            }

            const MAX_PAGES_PER_SLICE = 200;
            let loopStep = 1;
            let staleScrollCount = 0;
            let consecutiveNoNewPages = 0;
            let sliceTotalPages = 0;
            let reachedEndCleanly = false;
            let startedFromPageOne = true;
            let stoppedByTimeout = false;
            let addedInSlice = 0;
            let lastSeenShopsCount = 0;

            while (isCurrentRun() && !this._cancelRequested && loopStep <= MAX_PAGES_PER_SLICE) {
                safeUpdateState({
                    statusText: `${prefix}Đang quét trang ${this._syncStateSubject.value.currentPage || loopStep}${sliceTotalPages ? '/' + sliceTotalPages : ''} (đã thu ${collectedMap.size} SP${lastSeenShopsCount > 0 ? ' · ' + lastSeenShopsCount + ' shop' : ''} · kho ${latestTotalInDb || Math.max(totalServerSaved, totalLocalSaved)} SP)...`,
                });

                let snap: any = await this.execJsWithTimeout(webview, SHOPEE_EXTRACT_PAGE_SCRIPT, 15000, signal);

                // Nếu trang vừa tự reload khiến hook bị mất -> tự động cài lại hook và quét lại 1 lần
                if (snap?.error && String(snap.error).includes('Hook')) {
                    await this.waitForWebviewIdle(webview, 4000, signal);
                    await this.installWebviewHook(webview, signal);
                    await this.sleep(250, signal);
                    snap = await this.execJsWithTimeout(webview, SHOPEE_EXTRACT_PAGE_SCRIPT, 15000, signal);
                }

                if (!snap || snap.error) {
                    throw new Error(snap?.error || 'Không đọc được dữ liệu từ trang Shopee Affiliate.');
                }

                if (snap.blocked) {
                    return {
                        blocked: snap,
                        reachedEndCleanly: false,
                        startedFromPageOne,
                        stoppedByTimeout: false,
                        addedInSlice,
                    };
                }

                if (snap.url) sourceUrl = snap.url;

                const beforeSize = collectedMap.size;
                const beforeShopsCount = lastSeenShopsCount;
                if (Array.isArray(snap.capturedBrandShops) && snap.capturedBrandShops.length > 0) {
                    ctx.onBrandShopsCaptured?.(snap.capturedBrandShops);
                }
                if (ctx.collectActiveIds || ctx.collectActiveItemIds) {
                    for (const dIt of (snap.deltaOffers || [])) {
                        const dItemId = String(dIt?.item_id || '').trim();
                        const dShopId = String(dIt?.shop_id || ctx.assignShopContext?.shopId || '').trim();
                        const dKey = dShopId && dItemId ? `offer_${dShopId}_${dItemId}` : String(dIt?.id || '').trim();
                        if (dKey) ctx.collectActiveIds?.add(dKey);
                        if (dItemId) ctx.collectActiveItemIds?.add(dItemId);
                    }
                }
                let addedNow = absorbOffers(snap.deltaOffers, ctx.assignCategoryName || '', ctx.assignShopContext);
                let currentShopsCount = Math.max(beforeShopsCount, Number(snap.capturedShopsCount || 0));

                // Nếu trang đầu của lát cắt chưa có dữ liệu sản phẩm hay shop nào -> đợi trang render xong thêm 650ms rồi quét lại 1 lần
                if (loopStep === 1 && addedNow === 0 && currentShopsCount === beforeShopsCount && (snap.deltaOffers?.length || 0) === 0 && !this._cancelRequested) {
                    await this.sleep(650, signal);
                    if (!this._cancelRequested && isCurrentRun()) {
                        const retrySnap: any = await this.execJsWithTimeout(webview, SHOPEE_EXTRACT_PAGE_SCRIPT, 15000, signal);
                        if (retrySnap && !retrySnap.error && !retrySnap.blocked) {
                            if (Array.isArray(retrySnap.capturedBrandShops) && retrySnap.capturedBrandShops.length > 0) {
                                ctx.onBrandShopsCaptured?.(retrySnap.capturedBrandShops);
                            }
                            if (ctx.collectActiveIds || ctx.collectActiveItemIds) {
                                for (const dIt of (retrySnap.deltaOffers || [])) {
                                    const dItemId = String(dIt?.item_id || '').trim();
                                    const dShopId = String(dIt?.shop_id || ctx.assignShopContext?.shopId || '').trim();
                                    const dKey = dShopId && dItemId ? `offer_${dShopId}_${dItemId}` : String(dIt?.id || '').trim();
                                    if (dKey) ctx.collectActiveIds?.add(dKey);
                                    if (dItemId) ctx.collectActiveItemIds?.add(dItemId);
                                }
                            }
                            addedNow += absorbOffers(retrySnap.deltaOffers, ctx.assignCategoryName || '', ctx.assignShopContext);
                            currentShopsCount = Math.max(currentShopsCount, Number(retrySnap.capturedShopsCount || 0));
                        }
                    }
                }

                const newShopsNow = Math.max(0, currentShopsCount - beforeShopsCount);
                lastSeenShopsCount = currentShopsCount;
                addedInSlice += addedNow;
                if (addedNow > 0 || newShopsNow > 0) {
                    consecutiveNoNewPages = 0;
                } else {
                    consecutiveNoNewPages += 1;
                }

                pagesSynced += 1;
                const displayPage = snap.currentPage || loopStep;
                if (loopStep === 1 && displayPage > 1) {
                    startedFromPageOne = false;
                }
                sliceTotalPages = Math.max(snap.totalPages || 0, sliceTotalPages);

                safeUpdateState({
                    currentPage: displayPage,
                    totalPages: sliceTotalPages,
                    pagesSynced,
                    collectedCount: collectedMap.size,
                    statusText: `${prefix}Trang ${displayPage}${sliceTotalPages ? '/' + sliceTotalPages : ''} — Đã thu ${collectedMap.size} SP${currentShopsCount > 0 ? ' · ' + currentShopsCount + ' shop/TH' : ''} — Kho: ${latestTotalInDb || Math.max(totalServerSaved, totalLocalSaved)} SP`,
                });

                await flushPending(
                    false,
                    Boolean(ctx.skipLinkGenDuringScan),
                    Boolean(ctx.skipEnrichDuringScan),
                );

                if (pendingManualVerify) {
                    return {
                        blocked: pendingManualVerify,
                        reachedEndCleanly: false,
                        startedFromPageOne,
                        stoppedByTimeout: false,
                        addedInSlice,
                    };
                }

                if (!isCurrentRun() || this._cancelRequested) break;

                // Nếu đang quét danh mục/bộ lọc mở rộng và 3 trang liên tiếp không có SP lẫn shop mới -> nhảy sang danh mục kế tiếp ngay
                if (ctx.allowEarlySkip && consecutiveNoNewPages >= 3) {
                    reachedEndCleanly = true;
                    break;
                }

                // Nếu đã ở trang cuối cùng (và không có nút next) -> kết thúc sạch lát cắt
                if (snap.hasPaginationBar && !snap.hasNextPage && sliceTotalPages > 0 && displayPage >= sliceTotalPages) {
                    reachedEndCleanly = true;
                    break;
                }

                const prevSig = snap.pageSignature || '';
                const prevCaptureTs = snap.lastCaptureTs || 0;
                const prevCaptureCount = snap.captureCount || 0;
                const prevProbeShops = currentShopsCount;

                let advanced = false;
                let genuineEnd = false;
                let blockedDuringAdvance: { blocked: string; message: string } | null = null;
                let usedScrollMode = false;

                for (let attempt = 0; attempt < 2 && !advanced && !genuineEnd && !blockedDuringAdvance && !this._cancelRequested && isCurrentRun(); attempt++) {
                    const preferNumeric = attempt === 1;
                    const adv: any = await this.execJsWithTimeout(
                        webview,
                        buildAdvancePageScript(displayPage + 1, preferNumeric),
                        12000,
                        signal,
                    );

                    if (adv?.mode === 'pagination_end') {
                        genuineEnd = true;
                        break;
                    }

                    if (adv?.mode === 'pagination' && adv.clicked) {
                        for (let wait = 0; wait < 40; wait++) {
                            if (this._cancelRequested || !isCurrentRun()) break;
                            await this.sleep(220, signal);
                            if (this._cancelRequested || !isCurrentRun()) break;
                            const probe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 6000, signal);
                            if (probe?.blocked) {
                                blockedDuringAdvance = probe;
                                break;
                            }
                            if (
                                probe &&
                                (probe.currentPage > displayPage ||
                                    probe.lastCaptureTs > prevCaptureTs ||
                                    probe.captureCount > prevCaptureCount ||
                                    (probe.capturedShopsCount || 0) > prevProbeShops ||
                                    (probe.pageSignature && probe.pageSignature !== prevSig))
                            ) {
                                advanced = true;
                                noteCleanPage();
                                await waitHuman(180, 380);
                                break;
                            }
                        }
                    } else if (adv?.mode === 'scroll') {
                        usedScrollMode = true;
                        await waitHuman(650, 1000);
                        if (this._cancelRequested || !isCurrentRun()) break;
                        const afterScrollSnap: any = await this.execJsWithTimeout(webview, SHOPEE_EXTRACT_PAGE_SCRIPT, 15000, signal);
                        if (afterScrollSnap?.blocked) {
                            blockedDuringAdvance = afterScrollSnap;
                            break;
                        }
                        let scrollShopsCount = prevProbeShops;
                        if (afterScrollSnap && !afterScrollSnap.error) {
                            if (Array.isArray(afterScrollSnap.capturedBrandShops) && afterScrollSnap.capturedBrandShops.length > 0) {
                                ctx.onBrandShopsCaptured?.(afterScrollSnap.capturedBrandShops);
                            }
                            const scrollAdded = absorbOffers(afterScrollSnap.deltaOffers, ctx.assignCategoryName || '', ctx.assignShopContext);
                            addedInSlice += scrollAdded;
                            scrollShopsCount = Math.max(scrollShopsCount, Number(afterScrollSnap.capturedShopsCount || 0));
                            lastSeenShopsCount = Math.max(lastSeenShopsCount, scrollShopsCount);
                            safeUpdateState({ collectedCount: collectedMap.size });
                        }
                        if (collectedMap.size > beforeSize || scrollShopsCount > prevProbeShops) {
                            staleScrollCount = 0;
                            advanced = true;
                        } else {
                            staleScrollCount += 1;
                            if (!adv.scrolled || staleScrollCount >= 3) {
                                genuineEnd = true;
                            } else {
                                advanced = true;
                            }
                        }
                        break;
                    } else {
                        break;
                    }
                }

                if (blockedDuringAdvance) {
                    return {
                        blocked: blockedDuringAdvance,
                        reachedEndCleanly: false,
                        startedFromPageOne,
                        stoppedByTimeout: false,
                        addedInSlice,
                    };
                }

                if (genuineEnd) {
                    if (!this._cancelRequested) {
                        reachedEndCleanly = true;
                    }
                    break;
                }

                if (!advanced) {
                    stoppedByTimeout = true;
                    break;
                }

                if (usedScrollMode && staleScrollCount >= 3) {
                    if (!this._cancelRequested) {
                        reachedEndCleanly = true;
                    }
                    break;
                }

                if (ctx.restEveryPages && loopStep > 0 && loopStep % ctx.restEveryPages === 0 && !this._cancelRequested && isCurrentRun()) {
                    safeUpdateState({
                        statusText: `${prefix}Đã quét ${loopStep} trang — nghỉ nhịp ngắn để giữ phiên ổn định...`,
                    });
                    await waitHuman(4000, 6000);
                }

                loopStep += 1;
            }

            if (isCurrentRun()) {
                await flushPending(
                    true,
                    Boolean(ctx.skipLinkGenDuringScan) || this._cancelRequested || shopRateLimited || !!pendingManualVerify,
                    Boolean(ctx.skipEnrichDuringScan),
                );
            }
            if (pendingManualVerify) {
                return {
                    blocked: pendingManualVerify,
                    reachedEndCleanly: false,
                    startedFromPageOne,
                    stoppedByTimeout: false,
                    addedInSlice,
                };
            }
            slicesCompleted += 1;

            return {
                blocked: null,
                reachedEndCleanly,
                startedFromPageOne,
                stoppedByTimeout,
                addedInSlice,
            };
        };

        try {
            await this.waitForWebviewIdle(webview, 6000, signal);
            if (!isCurrentRun() || this._cancelRequested) throw new Error('SYNC_ABORTED');
            await this.installWebviewHook(webview, signal);
            // Xóa cache endpoint shop cũ mỗi lần bắt đầu phiên đồng bộ mới để tránh dính endpoint sai từ phiên trước
            await this.execJsWithTimeout(
                webview,
                `(function(){ var s = window.__aiTypeShopeeOfferState; if (s) { s.workingShopProductEndpoint = null; s.workingShopListEndpoint = null; } return true; })()`,
                5000,
                signal,
            ).catch(() => null);

            await loadBrandShopCatalogFromDb();

            let curUrl = '';
            try {
                curUrl = typeof webview.getURL === 'function' ? webview.getURL() : (webview.getAttribute('src') || '');
            } catch (_) {}

            const isAffiliateDomain = (rawUrl: string): boolean => {
                if (!rawUrl) return false;
                try {
                    return new URL(rawUrl).hostname.includes('affiliate.shopee.');
                } catch (_) {
                    return false;
                }
            };

            const isSubOfferUrl = (rawUrl: string): boolean => {
                if (!rawUrl) return false;
                try {
                    const u = new URL(rawUrl);
                    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
                    return (
                        path.includes('/offer/shop_offer') ||
                        path.includes('/offer/brand_offer') ||
                        path.includes('/offer/extra_offer') ||
                        path.includes('/offer/exclusive_offer') ||
                        path.includes('/offer/campaign') ||
                        path.includes('/offer/shopee_offer') ||
                        path.includes('/offer/xtra')
                    );
                } catch (_) {
                    return false;
                }
            };

            const hasExplicitUrlFilter = (rawUrl: string): boolean => {
                if (!rawUrl) return false;
                try {
                    const u = new URL(rawUrl);
                    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
                    // Trang chi tiết 1 thương hiệu / 1 shop cụ thể (vd: /offer/brand_offer/12345 hoặc /offer/shop_offer/12345)
                    if (/\/offer\/(?:brand_offer|shop_offer|extra_offer|exclusive_offer|product_offer)\/\d+/.test(path)) {
                        return true;
                    }
                    const searchParams = ['keyword', 'q', 'search', 'shop_id', 'shopId', 'category_id', 'cat_id'];
                    for (const sp of searchParams) {
                        if (u.searchParams.get(sp)) return true;
                    }
                    return false;
                } catch (_) {
                    return false;
                }
            };

            const isOnSubOfferPage = isAffiliateDomain(curUrl) && isSubOfferUrl(curUrl);
            const isOnBrandOfferList = (() => {
                if (!isAffiliateDomain(curUrl)) return false;
                try {
                    const p = new URL(curUrl).pathname.replace(/\/+$/, '').toLowerCase();
                    return (
                        p === '/offer/brand_offer' ||
                        p === '/offer/shop_offer' ||
                        p === '/offer/extra_offer' ||
                        p === '/offer/xtra'
                    );
                } catch (_) {
                    return false;
                }
            })();

            // Chỉ khóa về current_view khi người dùng bấm "Quét trang này" (requestedMode === 'current_view').
            // Khi bấm "Đồng bộ đa danh mục", kể cả đang đứng ở 1 link shop chi tiết hoặc còn danh sách shop dở dang trong SQLite vẫn chạy đầy đủ quy trình.
            const effectiveMode: 'multi_category' | 'current_view' =
                requestedMode === 'current_view' ? 'current_view' : 'multi_category';

            safeUpdateState({ mode: effectiveMode });

            const navigateAndWaitShopeePage = async (
                targetUrl: string,
                contextLabel: string,
            ): Promise<{ ok: boolean; blocked?: { blocked: string; message: string }; error?: string }> => {
                if (!targetUrl) {
                    return { ok: false, error: 'Thiếu URL đích.' };
                }
                safeUpdateState({
                    statusText: `[${contextLabel}] Đang mở ${targetUrl.slice(0, 96)}${targetUrl.length > 96 ? '...' : ''}`,
                });
                let expectedPath = '';
                try {
                    expectedPath = new URL(targetUrl).pathname.replace(/\/+$/, '').toLowerCase();
                } catch (_) {}

                const triggerNav = async (useJsFallback = false) => {
                    if (!useJsFallback && typeof webview.loadURL === 'function') {
                        try {
                            await Promise.resolve(webview.loadURL(targetUrl));
                            return true;
                        } catch (e: any) {
                            console.warn('[ShopeeSync] loadURL cảnh báo:', contextLabel, e?.message || e);
                        }
                    }
                    if (typeof webview.executeJavaScript === 'function') {
                        try {
                            await this.execJsWithTimeout(
                                webview,
                                `window.location.href = ${JSON.stringify(targetUrl)}; true;`,
                                8000,
                                signal,
                            );
                            return true;
                        } catch (_) {}
                    }
                    return false;
                };

                const readLivePath = (): string => {
                    try {
                        const raw = typeof webview.getURL === 'function' ? String(webview.getURL() || '') : '';
                        return raw ? new URL(raw).pathname.replace(/\/+$/, '').toLowerCase() : '';
                    } catch (_) {
                        return '';
                    }
                };

                const startedNav = await triggerNav(false);
                if (!startedNav) {
                    return { ok: false, error: 'Không thể điều hướng Webview tới link shop.' };
                }
                await this.sleep(250, signal);
                await this.waitForWebviewIdle(webview, 7000, signal);
                if (expectedPath && readLivePath() !== expectedPath) {
                    console.info('[ShopeeSync] Fallback JS navigation:', contextLabel, readLivePath(), '->', expectedPath);
                    await triggerNav(true);
                    await this.sleep(300, signal);
                    await this.waitForWebviewIdle(webview, 7000, signal);
                }
                await this.sleep(180, signal);
                if (!isCurrentRun() || this._cancelRequested) throw new Error('SYNC_ABORTED');
                await this.installWebviewHook(webview, signal);

                const livePath = readLivePath();
                if (expectedPath && livePath && livePath !== expectedPath) {
                    return { ok: false, error: `Chưa chuyển được sang ${expectedPath} (hiện ở ${livePath}).` };
                }

                for (let wait = 0; wait < 22; wait++) {
                    if (!isCurrentRun() || this._cancelRequested) throw new Error('SYNC_ABORTED');
                    const probe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 4000, signal).catch(() => null);
                    if (probe?.blocked) {
                        return { ok: false, blocked: probe };
                    }
                    if (
                        probe &&
                        ((probe.captureCount || 0) > 0 ||
                            (probe.capturedShopsCount || 0) > 0 ||
                            probe.hasPaginationBar ||
                            Boolean(probe.pageSignature))
                    ) {
                        await this.sleep(150, signal);
                        return { ok: true };
                    }
                    await this.sleep(220, signal);
                }
                return { ok: true };
            };

            let firstRes: {
                blocked: { blocked: string; message: string } | null;
                reachedEndCleanly: boolean;
                startedFromPageOne: boolean;
                stoppedByTimeout: boolean;
                addedInSlice: number;
            } = {
                blocked: null,
                reachedEndCleanly: false,
                startedFromPageOne: false,
                stoppedByTimeout: false,
                addedInSlice: 0,
            };
            let stoppedByTimeout = false;
            let blockedLater: { blocked: string; message: string } | null = null;
            const visitedSliceLabels = new Set<string>(['mặc định', 'tất cả', 'all']);

            const collectBrandOfferCatalog = async (): Promise<void> => {
                if (brandShopCatalog.size > 0 && (brandShopCatalogCompleted || completedShopSet.size > 0)) {
                    // Đã có danh sách shop lưu trong SQLite (đã hoàn tất danh mục hoặc đang cào dở từng shop) -> đi thẳng vào bước kéo sản phẩm từng shop
                    console.info(`[ShopeeSync] Bỏ qua quét lại brand_offer, dùng ${brandShopCatalog.size} link shop đã lưu (${completedShopSet.size} đã xong).`);
                    for (const s of brandShopCatalog.values()) {
                        xtraActiveShopIds.add(s.shopId || s.id);
                    }
                    return;
                }
                console.info('[ShopeeSync] Bắt đầu Bước 1 (API-first): Quét /api/v3/offer/shop/list trong mạng Web Tools...');
                let liveHere = '';
                try {
                    liveHere = typeof webview.getURL === 'function' ? String(webview.getURL() || '') : '';
                } catch (_) {}
                if (!isAffiliateDomain(liveHere)) {
                    const nav = await navigateAndWaitShopeePage(
                        'https://affiliate.shopee.vn/offer/brand_offer',
                        'Danh sách shop XTRA',
                    );
                    if (nav.blocked) {
                        blockedLater = nav.blocked;
                        return;
                    }
                }
                await this.installWebviewHook(webview, signal);

                // Ưu tiên gọi thẳng API mạng nội bộ /api/v3/offer/shop/list (không render DOM, không bấm phân trang)
                let apiShopListSucceeded = false;
                let apiShopListEndedCleanly = false;
                let apiNoProg = 0;
                const seenCatalogShopIds = new Set<string>();
                const beforeApiCatalogSize = brandShopCatalog.size;
                for (let xPage = 0; xPage < 300; xPage++) {
                    if (!isCurrentRun() || this._cancelRequested) break;
                    const sRes: any = await this.execJsWithTimeout(
                        webview,
                        buildFetchXtraShopListPageScript(null, { label: 'Shop List API' }, xPage, 20),
                        25000,
                        signal,
                    ).catch(() => null);
                    if (sRes?.blocked) {
                        const isAuthOrCaptcha =
                            sRes?.status === 401 ||
                            sRes?.status === 403 ||
                            sRes?.blockedKind === 'captcha' ||
                            sRes?.blockedKind === 'auth';
                        if (isAuthOrCaptcha) {
                            blockedLater = {
                                blocked: sRes.blockedKind || 'captcha',
                                message: sRes.message || 'Shopee yêu cầu đăng nhập hoặc xác minh bảo mật trên Web Tools. Vui lòng hoàn tất thủ công rồi bấm Tiếp tục.',
                            };
                        } else {
                            bumpBackoff();
                        }
                        break;
                    }
                    if (!sRes?.ok) {
                        break;
                    }
                    apiShopListSucceeded = true;
                    const batchShops = Array.isArray(sRes.shops) ? sRes.shops : [];
                    for (const bs of batchShops) {
                        const bId = String(bs?.offerId || bs?.shopId || bs?.id || '').trim();
                        if (bId) seenCatalogShopIds.add(bId);
                    }
                    const addedShops = mergeBrandShops(batchShops);
                    if (addedShops > 0) {
                        saveBrandShopCatalog(false);
                        apiNoProg = 0;
                    } else if (Number(sRes.shopsSeen || 0) === 0 && Number(sRes.offersFound || 0) === 0) {
                        apiShopListEndedCleanly = true;
                        break;
                    } else {
                        apiNoProg += 1;
                    }
                    noteCleanPage();
                    pagesSynced += 1;
                    safeUpdateState({
                        currentPage: xPage + 1,
                        pagesSynced,
                        statusText: `[API Shop List] Trang ${xPage + 1} — Đã lưu ${brandShopCatalog.size} link shop`,
                    });
                    if (sRes.hasMore === false || (sRes.pageSize && Number(sRes.shopsSeen || 0) < Number(sRes.pageSize)) || apiNoProg >= 6) {
                        if (sRes.hasMore === false || Number(sRes.shopsSeen || 0) < Number(sRes.pageSize || 20)) {
                            apiShopListEndedCleanly = true;
                        }
                        break;
                    }
                    await waitHuman(950, 1550);
                }

                // Nếu API trực tiếp trả về 0 shop (và không bị chặn) -> fallback sang quét DOM /offer/brand_offer (đồng thời bắt endpoint mạng thật)
                let domEndedCleanly = false;
                if (!blockedLater && isCurrentRun() && !this._cancelRequested && (!apiShopListSucceeded || brandShopCatalog.size === beforeApiCatalogSize)) {
                    const onBrandRoot = (() => {
                        try {
                            const cur = typeof webview.getURL === 'function' ? String(webview.getURL() || '') : '';
                            const p = new URL(cur).pathname.replace(/\/+$/, '').toLowerCase();
                            return p === '/offer/brand_offer';
                        } catch (_) {
                            return false;
                        }
                    })();
                    if (!onBrandRoot) {
                        const nav = await navigateAndWaitShopeePage(
                            'https://affiliate.shopee.vn/offer/brand_offer',
                            'Danh sách shop XTRA',
                        );
                        if (nav.blocked) {
                            blockedLater = nav.blocked;
                            return;
                        }
                    }
                    const listScan = await scanActiveViewPages({
                        label: 'Danh sách shop XTRA',
                        sliceIndex: 1,
                        totalSlices: 1,
                        allowEarlySkip: false,
                        skipLinkGenDuringScan: true,
                        skipEnrichDuringScan: true,
                        restEveryPages: 40,
                        onBrandShopsCaptured: (shops) => {
                            const added = mergeBrandShops(shops);
                            if (added > 0) {
                                saveBrandShopCatalog(false);
                            }
                        },
                    });
                    if (listScan.blocked) {
                        blockedLater = listScan.blocked;
                        return;
                    }
                    domEndedCleanly = listScan.reachedEndCleanly;
                    const finalState: any = await this.execJsWithTimeout(
                        webview,
                        `(function(){ var s = window.__aiTypeShopeeOfferState || {}; var out = []; if (s.capturedShops) { Object.keys(s.capturedShops).forEach(function(k){ var v = s.capturedShops[k]; if (v && v.id && (v.detailUrl || v.name)) out.push(v); }); } return out; })()`,
                        8000,
                        signal,
                    ).catch(() => []);
                    if (Array.isArray(finalState)) {
                        mergeBrandShops(finalState);
                    }
                }
                for (const s of brandShopCatalog.values()) {
                    xtraActiveShopIds.add(s.shopId || s.id);
                }
                if ((apiShopListEndedCleanly || domEndedCleanly) && !this._cancelRequested && brandShopCatalog.size > 0) {
                    saveBrandShopCatalog(true);
                    xtraShopListCompletedCleanly = true;
                    // Chỉ đối soát tăng missed_runs cho shop vắng mặt khi lượt API kết thúc sạch và nhìn thấy đủ >= 50 shop (không xóa cứng ngay vì Shopee đảo danh sách)
                    if (apiShopListEndedCleanly && seenCatalogShopIds.size >= 50 && hasBrandShopDbBridge) {
                        await flushBrandShopCatalogSave();
                        await Promise.resolve(
                            electronBridge.saveLocalShopeeBrandShops({
                                username,
                                shops: [],
                                catalogCompleted: true,
                                sweepMissing: true,
                                activeShopIds: Array.from(seenCatalogShopIds),
                            }),
                        ).catch(() => undefined);
                    }
                } else if (brandShopCatalog.size > 0) {
                    saveBrandShopCatalog(false);
                }
                await flushBrandShopCatalogSave();
            };

            const crawlSavedBrandOfferShops = async (): Promise<void> => {
                const allWithLinks = Array.from(brandShopCatalog.values()).filter((s) => Boolean(resolveBrandOfferDetailUrl(s)));
                const activeOnly = allWithLinks.filter((s) => s.isActive !== false);
                const uniqueShopList = (activeOnly.length > 0 ? activeOnly : allWithLinks).sort((a, b) => {
                    const ta = String(a.lastSyncedAt || '');
                    const tb = String(b.lastSyncedAt || '');
                    if (!ta && tb) return -1;
                    if (ta && !tb) return 1;
                    return ta.localeCompare(tb) || a.id.localeCompare(b.id);
                });
                console.info(`[ShopeeSync] Bắt đầu Bước 2: ${uniqueShopList.length} link shop hoạt động (${allWithLinks.length - uniqueShopList.length} tạm ẩn), ${completedShopSet.size} đã xong.`);
                if (uniqueShopList.length === 0) return;

                totalDiscoveredShops = uniqueShopList.length;
                const pendingAll = uniqueShopList.filter((s) => !completedShopSet.has(s.id));
                if (pendingAll.length === 0) {
                    completedShopSet.clear();
                    clearShopCheckpoint();
                }
                skippedResumeShops = Math.max(0, uniqueShopList.length - (pendingAll.length > 0 ? pendingAll.length : uniqueShopList.length));

                const MAX_AUTO_RECOVER_ROUNDS = 3;
                const AUTO_CONTINUE_COOLDOWNS_MS = [30000, 60000, 120000];
                const BATCH_BREAK_COOLDOWN_MS = 60000;
                let autoRecoverRound = 0;
                let shopApiConsecutiveMisses = 0;
                let shopApiBypassedUntilSniff = false;
                let lastSniffedShopApiTs = 0;

                await this.installWebviewHook(webview, signal);

                while (isCurrentRun() && !this._cancelRequested && !blockedLater && !pendingManualVerify) {
                    const pendingNow = uniqueShopList
                        .filter((s) => !completedShopSet.has(s.id))
                        .sort((a, b) => {
                            const ta = String(a.lastSyncedAt || '');
                            const tb = String(b.lastSyncedAt || '');
                            if (!ta && tb) return -1;
                            if (ta && !tb) return 1;
                            return ta.localeCompare(tb) || a.id.localeCompare(b.id);
                        });
                    const waveShops = pendingNow.slice(0, maxShopsPerRun);
                    if (waveShops.length === 0) break;

                    const batchCompletedBefore = completedShopSet.size;
                    let consecutiveShopErrors = 0;
                    let needsAutoPause = false;
                    let autoPauseReason = '';

                    for (const shop of waveShops) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        const detailUrl = resolveBrandOfferDetailUrl(shop);
                        const shopIdx = Math.min(uniqueShopList.length, completedShopSet.size + 1);
                        const shopLabel = `TH ${shop.name}${shop.rate ? ` (HH ${shop.rate}%)` : ''}`;
                        shopSlicesTried += 1;

                        const shopActiveIds = new Set<string>();
                        const shopActiveItemIds = new Set<string>();
                        let shopRes: {
                            blocked: { blocked: string; message: string } | null;
                            reachedEndCleanly: boolean;
                            startedFromPageOne: boolean;
                            stoppedByTimeout: boolean;
                            addedInSlice: number;
                        } | null = null;

                        // Kiểm tra nếu DOM fallback vừa bắt được API mạng mới (lastShopProductApi) -> bật lại chế độ API tức thì
                        if (shopApiBypassedUntilSniff) {
                            const sniffTs: number = await this.execJsWithTimeout(
                                webview,
                                `(function(){ var s = window.__aiTypeShopeeOfferState; return (s && s.lastShopProductApi && s.lastShopProductApi.capturedAt) || 0; })()`,
                                4000,
                                signal,
                            ).catch(() => 0);
                            if (sniffTs > lastSniffedShopApiTs) {
                                shopApiBypassedUntilSniff = false;
                                shopApiConsecutiveMisses = 0;
                                lastSniffedShopApiTs = sniffTs;
                            }
                        }

                        // ƯU TIÊN 1: Gọi thẳng API mạng nội bộ trong Web Tools (không loadURL, không render UI)
                        let handledViaApi = false;
                        let shopApiFallbackReason = '';
                        if (!shopApiBypassedUntilSniff) {
                            const apiVariant = {
                                label: shopLabel,
                                shopId: shop.shopId || shop.id,
                                shopName: shop.name,
                                offerId: shop.offerId || shop.id,
                                extraRate: shop.sellerRate || shop.rate || 0,
                                trace: shop.trace || '',
                            };
                            let apiAdded = 0;
                            let apiNoNew = 0;
                            let apiReachedEnd = false;
                            let apiBlocked: { blocked: string; message: string } | null = null;
                            let apiFailedOnFirst = false;
                            let apiFallbackReason = '';
                            let hookRetriedOnFirst = false;

                            safeUpdateState({
                                currentSliceIndex: shopIdx,
                                totalSlices: uniqueShopList.length,
                                currentSliceLabel: shopLabel,
                                currentPage: 1,
                                totalPages: 0,
                                completedShops: completedShopSet.size,
                                totalShops: uniqueShopList.length,
                                remainingShops: Math.max(0, uniqueShopList.length - completedShopSet.size),
                                statusText: `[API Shop ${shopIdx}/${uniqueShopList.length}: ${shop.name}] Đang kéo trực tiếp sản phẩm...`,
                            });

                            for (let apiPage = 0; apiPage < 200; apiPage++) {
                                if (!isCurrentRun() || this._cancelRequested) break;
                                let apiRes: any = await this.execJsWithTimeout(
                                    webview,
                                    buildFetchApiSlicePageScript(null, apiVariant, apiPage, 20),
                                    25000,
                                    signal,
                                ).catch((err: any) => ({ ok: false, offers: [], error: String(err?.message || 'timeout') }));

                                // Nếu Web Tools vừa reload khiến hook tạm mất -> cài lại hook và thử lại trang 0 đúng 1 lần thay vì rớt thẳng về DOM
                                if (apiPage === 0 && !hookRetriedOnFirst && !apiRes?.ok && !apiRes?.blocked && String(apiRes?.error || '').includes('Hook')) {
                                    hookRetriedOnFirst = true;
                                    await this.waitForWebviewIdle(webview, 4000, signal);
                                    await this.installWebviewHook(webview, signal);
                                    apiRes = await this.execJsWithTimeout(
                                        webview,
                                        buildFetchApiSlicePageScript(null, apiVariant, apiPage, 20),
                                        25000,
                                        signal,
                                    ).catch((err: any) => ({ ok: false, offers: [], error: String(err?.message || 'timeout') }));
                                }

                                if (apiRes?.blocked) {
                                    const isManual =
                                        apiRes.status === 401 ||
                                        apiRes.status === 403 ||
                                        apiRes.blockedKind === 'captcha' ||
                                        apiRes.blockedKind === 'auth';
                                    apiBlocked = {
                                        blocked: isManual ? (apiRes.blockedKind || 'auth') : (apiRes.blockedKind || 'rate_limit'),
                                        message: apiRes.message || (isManual
                                            ? 'Shopee yêu cầu đăng nhập hoặc xác minh bảo mật trên Web Tools. Vui lòng hoàn tất thủ công rồi bấm Tiếp tục.'
                                            : 'Shopee tạm giới hạn tốc độ API. Đang giữ tiến độ và tự đếm ngược...'),
                                    };
                                    break;
                                }

                                if (!apiRes?.ok) {
                                    if (apiPage === 0) {
                                        apiFailedOnFirst = true;
                                        apiFallbackReason = String(
                                            apiRes?.error ||
                                                apiRes?.emptyReason ||
                                                (apiRes?.status ? `HTTP ${apiRes.status}` : 'API không phản hồi'),
                                        );
                                        shopApiFallbackReason = apiFallbackReason;
                                        console.warn(`[ShopeeSync][API->DOM] shop=${shop.id} (${shop.name}) reason=${apiFallbackReason}`);
                                    } else {
                                        apiReachedEnd = false;
                                    }
                                    break;
                                }

                                const pageOffers = Array.isArray(apiRes.offers) ? apiRes.offers : [];
                                for (const dIt of pageOffers) {
                                    const dItemId = String(dIt?.item_id || '').trim();
                                    const dShopId = String(dIt?.shop_id || apiVariant.shopId || '').trim();
                                    const dKey = dShopId && dItemId ? `offer_${dShopId}_${dItemId}` : String(dIt?.id || '').trim();
                                    if (dKey) shopActiveIds.add(dKey);
                                    if (dItemId) shopActiveItemIds.add(dItemId);
                                }
                                const addedNow = absorbOffers(pageOffers, '', {
                                    shopId: apiVariant.shopId,
                                    shopName: apiVariant.shopName,
                                    extraRate: apiVariant.extraRate,
                                });
                                apiAdded += addedNow;
                                pagesSynced += 1;
                                noteCleanPage();

                                safeUpdateState({
                                    currentPage: apiPage + 1,
                                    pagesSynced,
                                    collectedCount: collectedMap.size,
                                    statusText: `[API Shop ${shopIdx}/${uniqueShopList.length}: ${shop.name}] Trang ${apiPage + 1} — Đã thu ${collectedMap.size} SP`,
                                });
                                await flushPending(false, true, true);

                                if (apiRes.endpointTag === 'empty_shop' || apiRes.hasMore === false) {
                                    apiReachedEnd = true;
                                    break;
                                }
                                const effRaw = Number(apiRes.rawCount ?? pageOffers.length);
                                const effLimit = Number(apiRes.pageSize || 20);
                                if (effRaw < effLimit) {
                                    apiReachedEnd = true;
                                    break;
                                }
                                if (addedNow === 0) {
                                    apiNoNew += 1;
                                    if (apiNoNew >= 2) {
                                        apiReachedEnd = true;
                                        break;
                                    }
                                } else {
                                    apiNoNew = 0;
                                }
                                await waitHuman(900, 1500);
                            }

                            // Quét bù chiều sắp xếp mới nhất (sort_type=1) khi shop chạm gần trần 500 SP để tránh lấy thiếu sản phẩm
                            if (!apiBlocked && !apiFailedOnFirst && apiReachedEnd && shopActiveItemIds.size >= 480 && !this._cancelRequested && isCurrentRun()) {
                                const topUpVariant = { ...apiVariant, sortType: 1 };
                                let topUpNoNew = 0;
                                for (let tp = 0; tp < 25; tp++) {
                                    if (!isCurrentRun() || this._cancelRequested) break;
                                    await waitHuman(900, 1500);
                                    const tpRes: any = await this.execJsWithTimeout(
                                        webview,
                                        buildFetchApiSlicePageScript(null, topUpVariant, tp, 20),
                                        25000,
                                        signal,
                                    ).catch(() => null);
                                    if (tpRes?.blocked) {
                                        const isManual =
                                            tpRes.status === 401 ||
                                            tpRes.status === 403 ||
                                            tpRes.blockedKind === 'captcha' ||
                                            tpRes.blockedKind === 'auth';
                                        apiBlocked = {
                                            blocked: isManual ? (tpRes.blockedKind || 'auth') : (tpRes.blockedKind || 'rate_limit'),
                                            message: tpRes.message || 'Shopee tạm giới hạn hoặc yêu cầu xác minh khi quét bù shop lớn.',
                                        };
                                        break;
                                    }
                                    if (!tpRes?.ok || tpRes.endpointTag === 'empty_shop') break;
                                    const tpOffers = Array.isArray(tpRes.offers) ? tpRes.offers : [];
                                    for (const dIt of tpOffers) {
                                        const dItemId = String(dIt?.item_id || '').trim();
                                        const dShopId = String(dIt?.shop_id || apiVariant.shopId || '').trim();
                                        const dKey = dShopId && dItemId ? `offer_${dShopId}_${dItemId}` : String(dIt?.id || '').trim();
                                        if (dKey) shopActiveIds.add(dKey);
                                        if (dItemId) shopActiveItemIds.add(dItemId);
                                    }
                                    const tpAdded = absorbOffers(tpOffers, '', {
                                        shopId: apiVariant.shopId,
                                        shopName: apiVariant.shopName,
                                        extraRate: apiVariant.extraRate,
                                    });
                                    apiAdded += tpAdded;
                                    pagesSynced += 1;
                                    safeUpdateState({
                                        currentPage: tp + 1,
                                        pagesSynced,
                                        collectedCount: collectedMap.size,
                                        statusText: `[API Shop lớn ${shopIdx}/${uniqueShopList.length}: ${shop.name}] Quét bù mới nhất trang ${tp + 1} (${shopActiveItemIds.size} SP)`,
                                    });
                                    await flushPending(false, true, true);
                                    if (tpRes.hasMore === false || Number(tpRes.rawCount ?? tpOffers.length) < Number(tpRes.pageSize || 20)) break;
                                    if (tpAdded === 0) {
                                        topUpNoNew += 1;
                                        if (topUpNoNew >= 3) break;
                                    } else {
                                        topUpNoNew = 0;
                                    }
                                }
                            }

                            if (apiBlocked) {
                                shopRes = {
                                    blocked: apiBlocked,
                                    reachedEndCleanly: false,
                                    startedFromPageOne: true,
                                    stoppedByTimeout: false,
                                    addedInSlice: apiAdded,
                                };
                                handledViaApi = true;
                            } else if (!apiFailedOnFirst) {
                                shopApiConsecutiveMisses = 0;
                                shopRes = {
                                    blocked: null,
                                    reachedEndCleanly: apiReachedEnd,
                                    startedFromPageOne: true,
                                    stoppedByTimeout: !apiReachedEnd,
                                    addedInSlice: apiAdded,
                                };
                                handledViaApi = true;
                            } else {
                                shopApiConsecutiveMisses += 1;
                                if (shopApiConsecutiveMisses >= 4) {
                                    shopApiBypassedUntilSniff = true;
                                    lastSniffedShopApiTs = await this.execJsWithTimeout(
                                        webview,
                                        `(function(){ var s = window.__aiTypeShopeeOfferState; return (s && s.lastShopProductApi && s.lastShopProductApi.capturedAt) || 0; })()`,
                                        4000,
                                        signal,
                                    ).catch(() => 0);
                                }
                            }
                        }

                        // ƯU TIÊN 2 (dự phòng): Mở link DOM để vừa lấy SP vừa tự bắt API mạng thật cho các shop kế tiếp
                        if (!handledViaApi) {
                            safeUpdateState({
                                currentSliceIndex: shopIdx,
                                totalSlices: uniqueShopList.length,
                                currentSliceLabel: shopLabel,
                                currentPage: 1,
                                totalPages: 0,
                                completedShops: completedShopSet.size,
                                totalShops: uniqueShopList.length,
                                remainingShops: Math.max(0, uniqueShopList.length - completedShopSet.size),
                                statusText: `[Shop ${shopIdx}/${uniqueShopList.length}: ${shop.name}]${shopApiFallbackReason ? ` (API: ${shopApiFallbackReason})` : ''} Đang mở link chi tiết ${detailUrl.slice(0, 64)}...`,
                            });

                            const nav = await navigateAndWaitShopeePage(detailUrl, `Shop ${shopIdx}/${uniqueShopList.length}`);
                            if (nav.blocked) {
                                const isManual =
                                    nav.blocked.blocked === 'captcha' ||
                                    nav.blocked.blocked === 'login' ||
                                    nav.blocked.blocked === 'auth';
                                if (isManual) {
                                    blockedLater = nav.blocked;
                                    break;
                                }
                                consecutiveShopErrors += 1;
                                if (autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                    needsAutoPause = true;
                                    autoPauseReason = nav.blocked.message || 'Shopee tạm trả về "Page Unavailable"';
                                    break;
                                }
                                blockedLater = nav.blocked;
                                break;
                            }
                            if (!nav.ok) {
                                consecutiveShopErrors += 1;
                                markShopStatusInDb(shop.id, 'error', 0, nav.error || 'Không mở được link chi tiết shop');
                                if (consecutiveShopErrors >= 5 && autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                    needsAutoPause = true;
                                    autoPauseReason = nav.error || 'Không điều hướng được vào link chi tiết shop';
                                    break;
                                }
                                continue;
                            }

                            shopRes = await scanActiveViewPages({
                                label: shopLabel,
                                sliceIndex: shopIdx,
                                totalSlices: uniqueShopList.length,
                                assignShopContext: {
                                    shopId: shop.shopId || shop.id,
                                    shopName: shop.name,
                                    extraRate: shop.sellerRate || shop.rate || 0,
                                },
                                allowEarlySkip: false,
                                skipLinkGenDuringScan: true,
                                skipEnrichDuringScan: true,
                                collectActiveIds: shopActiveIds,
                                collectActiveItemIds: shopActiveItemIds,
                                restEveryPages: 40,
                            });
                        }

                        if (!shopRes) continue;

                        if (shopRes.blocked) {
                            const isManual =
                                shopRes.blocked.blocked === 'captcha' ||
                                shopRes.blocked.blocked === 'login' ||
                                shopRes.blocked.blocked === 'auth';
                            if (isManual) {
                                blockedLater = shopRes.blocked;
                                break;
                            }
                            consecutiveShopErrors += 1;
                            if (autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                needsAutoPause = true;
                                autoPauseReason = shopRes.blocked.message || 'Shopee tạm gián đoạn khi quét sản phẩm của shop';
                                break;
                            }
                            blockedLater = shopRes.blocked;
                            break;
                        }

                        if (shopRes.addedInSlice > 0) {
                            shopSlicesWithNew += 1;
                        }
                        if (shopRes.stoppedByTimeout) {
                            consecutiveShopErrors += 1;
                            markShopStatusInDb(shop.id, 'error', shopActiveItemIds.size, 'Gián đoạn khi chuyển trang sản phẩm của shop');
                            if (consecutiveShopErrors >= 5 && autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                needsAutoPause = true;
                                autoPauseReason = `Liên tiếp ${consecutiveShopErrors} shop bị gián đoạn khi chuyển trang`;
                                break;
                            }
                        } else {
                            consecutiveShopErrors = 0;
                            if (completedShopSet.size - batchCompletedBefore >= 2 && autoRecoverRound > 0) {
                                autoRecoverRound = 0;
                            }
                            if (!this._cancelRequested && failedLocalBatches === 0) {
                                completedShopSet.add(shop.id);
                                saveShopCheckpoint(completedShopSet, shop.id, shopActiveItemIds.size);
                            }
                        }

                        // Chỉ xóa sản phẩm cũ của shop khi đã quét trọn vẹn từ trang 1 tới hết trang cuối của link chi tiết shop
                        if (
                            shopRes.reachedEndCleanly &&
                            shopRes.startedFromPageOne &&
                            !this._cancelRequested &&
                            isCurrentRun() &&
                            failedLocalBatches === 0 &&
                            shopActiveItemIds.size > 0
                        ) {
                            const shopRec = await this.reconcileActiveOffers(
                                Array.from(shopActiveIds),
                                username,
                                detailUrl,
                                {
                                    activeItemIds: Array.from(shopActiveItemIds),
                                    reconcileScope: 'shop',
                                    reconcileShopId: shop.shopId || shop.id,
                                },
                            );
                            if (shopRec.pruned > 0) {
                                prunedCount += shopRec.pruned;
                                emitSyncedEvent();
                            }
                            if (shopRec.totalInDb > 0) {
                                latestTotalInDb = shopRec.totalInDb;
                            }
                        }

                        await flushPending(true, true, true);
                        if (pendingLinkGenQueue.size >= 80 && !shopRateLimited && !pendingManualVerify && !this._cancelRequested && isCurrentRun()) {
                            await flushPendingLinkGen(false);
                            if (pendingManualVerify) {
                                blockedLater = pendingManualVerify;
                                break;
                            }
                            await waitHuman(1800, 2800);
                        }

                        slicesCompleted += 1;
                        noteCleanPage();
                        if (shopSlicesTried > 0 && shopSlicesTried % 10 === 0) {
                            safeUpdateState({
                                statusText: `[Đã quét ${completedShopSet.size}/${uniqueShopList.length} shop] Nghỉ nhịp ngắn để giảm áp lực lên Shopee...`,
                            });
                            await waitHuman(8000, 12000);
                        } else {
                            await waitHuman(1600, 2600);
                        }
                    }

                    remainingShopsAfterRun = uniqueShopList.filter((s) => !completedShopSet.has(s.id)).length;
                    safeUpdateState({
                        completedShops: completedShopSet.size,
                        totalShops: uniqueShopList.length,
                        remainingShops: remainingShopsAfterRun,
                    });

                    if (remainingShopsAfterRun === 0 && !shopRateLimited && !blockedLater && !pendingManualVerify && !this._cancelRequested && failedLocalBatches === 0) {
                        clearShopCheckpoint();
                        break;
                    }

                    if (blockedLater || pendingManualVerify || this._cancelRequested || !isCurrentRun() || failedLocalBatches > 0) {
                        break;
                    }

                    if (needsAutoPause) {
                        const waitMs = AUTO_CONTINUE_COOLDOWNS_MS[Math.min(autoRecoverRound, AUTO_CONTINUE_COOLDOWNS_MS.length - 1)] + jitterMs(0, 4000);
                        const rec = await waitAutoContinueCountdown(
                            waitMs,
                            `Tự động tiếp tục ${autoRecoverRound + 1}/${MAX_AUTO_RECOVER_ROUNDS}`,
                            autoPauseReason,
                            completedShopSet.size,
                            uniqueShopList.length,
                        );
                        if (rec.manualVerify) {
                            blockedLater = rec.manualVerify;
                            break;
                        }
                        if (!rec.ok) break;
                        autoRecoverRound += 1;
                        bumpBackoff();
                        continue;
                    }

                    if (completedShopSet.size > batchCompletedBefore && !shopRateLimited) {
                        const rec = await waitAutoContinueCountdown(
                            BATCH_BREAK_COOLDOWN_MS + jitterMs(0, 10000),
                            'Tự động sang lô tiếp',
                            `Đã xong ${completedShopSet.size}/${uniqueShopList.length} shop, còn ${remainingShopsAfterRun} shop`,
                            completedShopSet.size,
                            uniqueShopList.length,
                        );
                        if (rec.manualVerify) {
                            blockedLater = rec.manualVerify;
                            break;
                        }
                        if (!rec.ok) break;
                        autoRecoverRound = 0;
                        continue;
                    }

                    break;
                }
            };

            const hasPendingBrandCatalog =
                brandShopCatalog.size > 0 && completedShopSet.size < brandShopCatalog.size;
            const handledDirectBrandOffer =
                effectiveMode === 'multi_category' && (isOnBrandOfferList || hasPendingBrandCatalog);
            console.info(
                `[ShopeeSync] start mode=${requestedMode}->${effectiveMode} url=${curUrl.slice(0, 80)} onBrandList=${isOnBrandOfferList} catalog=${brandShopCatalog.size} done=${completedShopSet.size} direct=${handledDirectBrandOffer}`,
            );
            if (handledDirectBrandOffer) {
                // Chạy thẳng quy trình 2 bước chuẩn từ https://affiliate.shopee.vn/offer/brand_offer:
                // Bước 1: Quét hết các trang lưu đủ link /offer/brand_offer/{id}?trace=...
                // Bước 2: Mở lần lượt từng link shop và kéo đủ hết các trang sản phẩm
                await collectBrandOfferCatalog();
                if (!blockedLater && isCurrentRun() && !this._cancelRequested) {
                    await crawlSavedBrandOfferShops();
                }
            } else {
                // Tuyệt đối KHÔNG tự ý ép chuyển sang product_offer nếu người dùng đang đứng ở trang chi tiết shop/brand hoặc Ưu đãi độc quyền
                const needNavigateToProductOffer =
                    !isAffiliateDomain(curUrl) ||
                    (effectiveMode === 'multi_category' &&
                        !isOnSubOfferPage &&
                        !curUrl.toLowerCase().includes('/offer/product_offer'));

                if (needNavigateToProductOffer) {
                    safeUpdateState({ statusText: 'Đang mở trang https://affiliate.shopee.vn/offer/product_offer...' });
                    if (typeof webview.loadURL === 'function') {
                        webview.loadURL('https://affiliate.shopee.vn/offer/product_offer');
                        await this.sleep(400, signal);
                        await this.waitForWebviewIdle(webview, 6000, signal);
                        await this.sleep(400, signal);
                        if (!isCurrentRun() || this._cancelRequested) throw new Error('SYNC_ABORTED');
                        await this.installWebviewHook(webview, signal);
                    }
                }

                // Pha 1: Ưu tiên gọi thẳng API mạng nội bộ (không nhảy trang DOM):
                // - Trên danh sách Shop / Commissions XTRA (/offer/brand_offer, /offer/shop_offer, ...): gọi thẳng /api/v3/offer/shop/list kể cả khi bấm "Quét trang này"
                // - Trên product_offer (multi_category): gọi thẳng /api/v3/offer/product/list
                const syncBrandCatalogHere = isOnBrandOfferList && effectiveMode === 'multi_category';
                let apiProductFirstDone = false;
                if (isOnBrandOfferList && !hasExplicitUrlFilter(curUrl) && !this._cancelRequested && isCurrentRun()) {
                    await this.installWebviewHook(webview, signal);
                    let sNoProg = 0;
                    let sAddedTotal = 0;
                    let sHookRetried = false;
                    for (let xPage = 0; xPage < 300; xPage++) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        let sRes: any = await this.execJsWithTimeout(
                            webview,
                            buildFetchXtraShopListPageScript(null, { label: 'Shop List API' }, xPage, 20),
                            25000,
                            signal,
                        ).catch((err: any) => ({ ok: false, shops: [], error: String(err?.message || 'timeout') }));
                        if (xPage === 0 && !sHookRetried && !sRes?.ok && !sRes?.blocked && String(sRes?.error || '').includes('Hook')) {
                            sHookRetried = true;
                            await this.waitForWebviewIdle(webview, 4000, signal);
                            await this.installWebviewHook(webview, signal);
                            sRes = await this.execJsWithTimeout(
                                webview,
                                buildFetchXtraShopListPageScript(null, { label: 'Shop List API' }, xPage, 20),
                                25000,
                                signal,
                            ).catch((err: any) => ({ ok: false, shops: [], error: String(err?.message || 'timeout') }));
                        }
                        if (sRes?.blocked) {
                            const isManual =
                                sRes.status === 401 ||
                                sRes.status === 403 ||
                                sRes.blockedKind === 'captcha' ||
                                sRes.blockedKind === 'auth';
                            firstRes = {
                                blocked: {
                                    blocked: isManual ? (sRes.blockedKind || 'auth') : (sRes.blockedKind || 'rate_limit'),
                                    message: sRes.message || 'Shopee yêu cầu xác minh bảo mật hoặc tạm giới hạn API.',
                                },
                                reachedEndCleanly: false,
                                startedFromPageOne: true,
                                stoppedByTimeout: false,
                                addedInSlice: sAddedTotal,
                            };
                            apiProductFirstDone = true;
                            break;
                        }
                        if (!sRes?.ok) {
                            if (xPage === 0) {
                                console.warn('[ShopeeSync][ShopAPI->DOM] reason=', sRes?.error || sRes?.status || 'ok=false');
                            }
                            break;
                        }
                        apiProductFirstDone = true;
                        const batchShops = Array.isArray(sRes.shops) ? sRes.shops : [];
                        const addedShops = mergeBrandShops(batchShops);
                        sAddedTotal += addedShops;
                        if (addedShops > 0) {
                            saveBrandShopCatalog(brandShopCatalogCompleted);
                            sNoProg = 0;
                        } else if (Number(sRes.shopsSeen || 0) === 0 && Number(sRes.offersFound || 0) === 0) {
                            firstRes = {
                                blocked: null,
                                reachedEndCleanly: true,
                                startedFromPageOne: true,
                                stoppedByTimeout: false,
                                addedInSlice: sAddedTotal,
                            };
                            break;
                        } else {
                            sNoProg += 1;
                        }
                        pagesSynced += 1;
                        noteCleanPage();
                        safeUpdateState({
                            currentPage: xPage + 1,
                            pagesSynced,
                            totalShops: brandShopCatalog.size,
                            statusText: `[API Shop List] Trang ${xPage + 1} — Đã lưu ${brandShopCatalog.size} shop (mới +${sAddedTotal})`,
                        });
                        if (sRes.hasMore === false || (sRes.pageSize && Number(sRes.shopsSeen || 0) < Number(sRes.pageSize)) || sNoProg >= 6) {
                            firstRes = {
                                blocked: null,
                                reachedEndCleanly: true,
                                startedFromPageOne: true,
                                stoppedByTimeout: false,
                                addedInSlice: sAddedTotal,
                            };
                            break;
                        }
                        await waitHuman(950, 1550);
                    }
                    if (apiProductFirstDone && !firstRes.blocked) {
                        for (const s of brandShopCatalog.values()) {
                            xtraActiveShopIds.add(s.shopId || s.id);
                        }
                        await flushBrandShopCatalogSave();
                        totalDiscoveredShops = Math.max(totalDiscoveredShops, brandShopCatalog.size);
                    }
                } else if (effectiveMode === 'multi_category' && !isOnBrandOfferList && !isOnSubOfferPage && !this._cancelRequested && isCurrentRun()) {
                    let pNoNew = 0;
                    const defaultProductApi = {
                        url: '/api/v3/offer/product/list?list_type=0&sort_type=1&client_type=1',
                        method: 'GET',
                    };
                    for (let apiPage = 0; apiPage < 100; apiPage++) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        const pRes: any = await this.execJsWithTimeout(
                            webview,
                            buildFetchApiSlicePageScript(defaultProductApi, { label: 'Mặc định', listType: 0, sortType: 1 }, apiPage, 20),
                            15000,
                            signal,
                        ).catch(() => null);
                        if (pRes?.blocked) {
                            const isManual =
                                pRes.status === 401 ||
                                pRes.status === 403 ||
                                pRes.blockedKind === 'captcha' ||
                                pRes.blockedKind === 'auth';
                            firstRes = {
                                blocked: {
                                    blocked: isManual ? (pRes.blockedKind || 'auth') : (pRes.blockedKind || 'rate_limit'),
                                    message: pRes.message || 'Shopee yêu cầu xác minh bảo mật hoặc tạm giới hạn API.',
                                },
                                reachedEndCleanly: false,
                                startedFromPageOne: true,
                                stoppedByTimeout: false,
                                addedInSlice: collectedMap.size,
                            };
                            apiProductFirstDone = true;
                            break;
                        }
                        if (!pRes?.ok) {
                            break;
                        }
                        apiProductFirstDone = true;
                        const addedNow = absorbOffers(Array.isArray(pRes.offers) ? pRes.offers : [], '');
                        pagesSynced += 1;
                        noteCleanPage();
                        safeUpdateState({
                            currentPage: apiPage + 1,
                            pagesSynced,
                            collectedCount: collectedMap.size,
                            statusText: `[API Sản phẩm] Trang ${apiPage + 1} — Đã thu ${collectedMap.size} SP`,
                        });
                        await flushPending(false, true, true);
                        const effRaw = Number(pRes.rawCount ?? (pRes.offers?.length || 0));
                        const effLimit = Number(pRes.pageSize || 20);
                        if (pRes.hasMore === false || effRaw < effLimit) {
                            firstRes = {
                                blocked: null,
                                reachedEndCleanly: true,
                                startedFromPageOne: true,
                                stoppedByTimeout: false,
                                addedInSlice: collectedMap.size,
                            };
                            break;
                        }
                        if (addedNow === 0) {
                            pNoNew += 1;
                            if (pNoNew >= 3) break;
                        } else {
                            pNoNew = 0;
                        }
                        await waitHuman(950, 1550);
                    }
                    if (apiProductFirstDone && !firstRes.blocked) {
                        await flushPending(true, true, true);
                    }
                }
                if (!apiProductFirstDone) {
                    firstRes = await scanActiveViewPages({
                        label: isOnSubOfferPage
                            ? 'Commissions XTRA'
                            : effectiveMode === 'multi_category'
                              ? 'Mặc định'
                              : 'Trang hiện tại',
                        sliceIndex: 1,
                        totalSlices: 1,
                        assignCategoryName: '',
                        allowEarlySkip: false,
                        ...(syncBrandCatalogHere
                            ? {
                                  skipLinkGenDuringScan: true,
                                  skipEnrichDuringScan: true,
                                  restEveryPages: 40,
                                  onBrandShopsCaptured: (shops: any[]) => {
                                      const added = mergeBrandShops(shops);
                                      if (added > 0) saveBrandShopCatalog(false);
                                  },
                              }
                            : {}),
                    });
                    if (syncBrandCatalogHere && brandShopCatalog.size > 0) {
                        await flushBrandShopCatalogSave();
                    }
                }

                if (firstRes.blocked) {
                    await flushPending(true, true);
                    const needsManual =
                        firstRes.blocked.blocked === 'captcha' ||
                        firstRes.blocked.blocked === 'login' ||
                        firstRes.blocked.blocked === 'auth';
                    safeUpdateState({
                        isSyncing: false,
                        stopping: false,
                        reconnecting: false,
                        waitingManualVerify: needsManual,
                        error: firstRes.blocked.message,
                        statusText: '',
                        lastFinishedMessage: collectedMap.size > 0
                            ? `Đã tạm dừng và lưu ${collectedMap.size} sản phẩm trước khi Shopee yêu cầu xác minh.`
                            : '',
                    });
                    if (isCurrentRun()) {
                        this.toastr.warning(
                            firstRes.blocked.message,
                            needsManual ? 'Cần xác minh thủ công trên Web Tools' : 'Cần thao tác trên Web Tools',
                            { timeOut: 8000 },
                        );
                    }
                    return;
                }

                stoppedByTimeout = firstRes.stoppedByTimeout;
            }

            // Pha 2: Khám phá danh mục/bộ lọc UI, thu vét toàn bộ Thương hiệu/Shop Commissions XTRA và kéo trọn sản phẩm
            if (!handledDirectBrandOffer && effectiveMode === 'multi_category' && isCurrentRun() && !this._cancelRequested) {
                safeUpdateState({
                    statusText: `Đã thu ${collectedMap.size} SP ở lượt đầu. Đang khám phá danh mục, bộ lọc và danh sách thương hiệu Commissions XTRA...`,
                });

                let disc: any = await this.execJsWithTimeout(webview, SHOPEE_DISCOVER_SLICES_SCRIPT, 15000, signal).catch(() => null);
                const uiSlices: DiscoveredShopeeSlice[] = effectiveMode === 'multi_category' && Array.isArray(disc?.slices)
                    ? disc.slices
                    : [];
                const capturedCategories: Array<{ id: string; name: string }> = Array.isArray(disc?.capturedCategories)
                    ? disc.capturedCategories
                    : [];
                let lastListApi: { url: string; method: string; body?: string } | null = disc?.lastListApi || null;
                let lastProductListApi: { url: string; method: string; body?: string } | null = disc?.lastProductListApi || null;
                let lastShopListApi: { url: string; method: string; body?: string } | null = disc?.lastShopListApi || null;

                let uiSlicesSucceeded = 0;
                const plannedTotalSlices = 1 + uiSlices.length;

                // Pha 2A: Quét lần lượt từng tab/dropdown danh mục trên giao diện (cả product_offer lẫn Commissions XTRA)
                for (let si = 0; si < uiSlices.length; si++) {
                    if (!isCurrentRun() || this._cancelRequested) break;
                    const slice = uiSlices[si];
                    const normLabel = String(slice.label || '').trim().toLowerCase();
                    if (!normLabel || visitedSliceLabels.has(normLabel)) continue;
                    visitedSliceLabels.add(normLabel);

                    const sliceNum = si + 2;
                    safeUpdateState({
                        currentSliceIndex: sliceNum,
                        totalSlices: plannedTotalSlices,
                        currentSliceLabel: slice.label,
                        statusText: `[DM ${sliceNum}/${plannedTotalSlices}: ${slice.label}] Đang chuyển danh mục/bộ lọc (đã thu ${collectedMap.size} SP)...`,
                    });

                    const act: any = await this.execJsWithTimeout(
                        webview,
                        buildActivateSliceScript(slice),
                        12000,
                        signal,
                    ).catch(() => null);

                    if (!act?.activated) {
                        continue;
                    }

                    // Đợi trang Shopee tải dữ liệu của danh mục/bộ lọc mới
                    let sliceLoaded = false;
                    for (let wait = 0; wait < 22; wait++) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        await this.sleep(200, signal);
                        if (!isCurrentRun() || this._cancelRequested) break;
                        const probe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 6000, signal).catch(() => null);
                        if (probe?.blocked) {
                            blockedLater = probe;
                            break;
                        }
                        if (
                            probe &&
                            (probe.captureCount > (act.beforeCaptureCount || 0) ||
                                probe.lastCaptureTs > (act.beforeCaptureTs || 0) ||
                                (probe.pageSignature && probe.pageSignature !== act.beforeSig))
                        ) {
                            sliceLoaded = true;
                            await waitHuman(250, 480);
                            break;
                        }
                    }

                    if (blockedLater || !isCurrentRun() || this._cancelRequested) break;
                    if (!sliceLoaded) {
                        await waitHuman(350, 600);
                    }

                    const sliceRes = await scanActiveViewPages({
                        label: slice.label,
                        sliceIndex: sliceNum,
                        totalSlices: plannedTotalSlices,
                        assignCategoryName: slice.assignCategory ? slice.label : '',
                        allowEarlySkip: true,
                    });

                    if (sliceRes.blocked) {
                        blockedLater = sliceRes.blocked;
                        break;
                    }
                    if (sliceRes.addedInSlice > 0) {
                        uiSlicesSucceeded += 1;
                    }
                    if (sliceRes.stoppedByTimeout) {
                        stoppedByTimeout = false;
                    }

                    await waitHuman(350, 650);
                }

                // Pha 2A-XTRA: Phân trang toàn bộ danh sách Thương hiệu / Shop Commissions XTRA qua API (để không sót bất kỳ shop nào như Đông A ở các trang sâu)
                if (!blockedLater && isCurrentRun() && !this._cancelRequested && effectiveMode === 'multi_category') {
                    // Làm mới danh sách API & shop đã bắt được sau Pha 2A
                    const refreshedMeta: any = await this.execJsWithTimeout(
                        webview,
                        `(function(){ var s = window.__aiTypeShopeeOfferState || {}; return { lastListApi: s.lastListApi || null, lastProductListApi: s.lastProductListApi || null, lastShopListApi: s.lastShopListApi || null, shopsCount: Object.keys(s.capturedShops || {}).length }; })()`,
                        8000,
                        signal,
                    ).catch(() => null);
                    if (refreshedMeta) {
                        if (refreshedMeta.lastListApi) lastListApi = refreshedMeta.lastListApi;
                        if (refreshedMeta.lastProductListApi) lastProductListApi = refreshedMeta.lastProductListApi;
                        if (refreshedMeta.lastShopListApi) lastShopListApi = refreshedMeta.lastShopListApi;
                    }

                    let xtraNoProgressStreak = 0;
                    let xtraSawAnyPage = false;
                    let xtraEndedCleanly = false;
                    for (let xPage = 0; xPage < 100; xPage++) {
                        if (!isCurrentRun() || this._cancelRequested) break;
                        safeUpdateState({
                            currentSliceLabel: 'Commissions XTRA (Thương hiệu)',
                            currentPage: xPage + 1,
                            statusText: `[Commissions XTRA] Đang quét danh sách thương hiệu trang ${xPage + 1} (đã thu ${collectedMap.size} SP)...`,
                        });

                        let shopListRes: any = null;
                        let xtraManualVerify: { blocked: string; message: string } | null = null;
                        for (let attempt = 0; attempt <= 3; attempt++) {
                            if (!isCurrentRun() || this._cancelRequested) break;
                            shopListRes = await this.execJsWithTimeout(
                                webview,
                                buildFetchXtraShopListPageScript(lastShopListApi, { label: 'Commissions XTRA' }, xPage, 50),
                                18000,
                                signal,
                            ).catch(() => null);

                            if (shopListRes?.ok) {
                                consecutive429Hits = 0;
                                noteCleanPage();
                                break;
                            }
                            if (shopListRes?.blocked) {
                                const isAuthOrCaptcha =
                                    shopListRes?.status === 401 ||
                                    shopListRes?.status === 403 ||
                                    shopListRes?.blockedKind === 'captcha' ||
                                    shopListRes?.blockedKind === 'auth';
                                if (isAuthOrCaptcha) {
                                    xtraManualVerify = {
                                        blocked: shopListRes.blockedKind || 'captcha',
                                        message: shopListRes.message || 'Shopee đang yêu cầu đăng nhập hoặc xác minh bảo mật trên Web Tools. Vui lòng hoàn tất thủ công rồi bấm Tiếp tục.',
                                    };
                                    break;
                                }
                                if (attempt < 3 && !this._cancelRequested) {
                                    if (shopListRes?.status === 429) consecutive429Hits += 1;
                                    const reason = shopListRes?.status === 429
                                        ? 'Shopee tạm giới hạn tốc độ (429)'
                                        : 'Shopee tạm trả về "Page Unavailable"';
                                    const rec = await waitForTransientRecovery(`XTRA T${xPage + 1}`, attempt, reason);
                                    if (rec.manualVerify) {
                                        xtraManualVerify = rec.manualVerify;
                                        break;
                                    }
                                    if (rec.ok) continue;
                                }
                                break;
                            }
                            if (attempt < 3 && !this._cancelRequested) {
                                const rec = await waitForTransientRecovery(`XTRA T${xPage + 1}`, attempt, 'Kết nối Shopee bị ngắt tạm thời');
                                if (rec.manualVerify) {
                                    xtraManualVerify = rec.manualVerify;
                                    break;
                                }
                                if (rec.ok) continue;
                            }
                            break;
                        }

                        if (xtraManualVerify) {
                            blockedLater = xtraManualVerify;
                            break;
                        }
                        if (shopListRes?.blocked) {
                            if (shopListRes?.status === 429) {
                                shopRateLimited = true;
                            } else {
                                blockedLater = {
                                    blocked: shopListRes.blockedKind || 'unavailable',
                                    message: shopListRes.message || 'Shopee vẫn đang tạm gián đoạn ("Page Unavailable") sau 3 lượt chờ giữ kết nối. Tiến độ đã được lưu — bấm Tiếp tục khi ổn định.',
                                };
                            }
                            break;
                        }
                        if (!shopListRes?.ok) {
                            break;
                        }

                        const addedFromCards = Array.isArray(shopListRes.offers) && shopListRes.offers.length > 0
                            ? absorbOffers(shopListRes.offers, '')
                            : 0;
                        const shopsSeen = Number(shopListRes.shopsSeen || 0);
                        const offersFound = Number(shopListRes.offersFound || 0);
                        const shopsAdded = Number(shopListRes.shopsAdded || 0);
                        const totalShopsNow = Number(shopListRes.totalShops || 0);
                        if (shopsSeen > 0 || offersFound > 0) {
                            xtraSawAnyPage = true;
                        }
                        pagesSynced += 1;

                        safeUpdateState({
                            pagesSynced,
                            collectedCount: collectedMap.size,
                            statusText: `[Commissions XTRA] Trang ${xPage + 1} — Phát hiện ${totalShopsNow} thương hiệu/shop · Đã thu ${collectedMap.size} SP`,
                        });

                        if (addedFromCards > 0) {
                            await flushPending(false, true, true);
                        }

                        // Chỉ dừng ngay khi trang API thực sự rỗng (không còn shop hay sản phẩm nào)
                        if (shopsSeen === 0 && offersFound === 0) {
                            if (xtraSawAnyPage && !this._cancelRequested) {
                                xtraEndedCleanly = true;
                            }
                            break;
                        }
                        // Nếu API cứ lặp lại đúng cùng 1 trang (không hỗ trợ offset/page) thì dừng sau 15 trang không có shop/SP mới
                        if (shopsAdded === 0 && addedFromCards === 0) {
                            xtraNoProgressStreak += 1;
                            if (xtraNoProgressStreak >= 15) break;
                        } else {
                            xtraNoProgressStreak = 0;
                        }

                        if (shopListRes.hasMore === false) {
                            if (xtraSawAnyPage && !this._cancelRequested) {
                                xtraEndedCleanly = true;
                            }
                            break;
                        }

                        if ((xPage + 1) % 15 === 0) {
                            safeUpdateState({
                                statusText: `[Commissions XTRA] Đã quét ${xPage + 1} trang thương hiệu — nghỉ nhịp ngắn...`,
                            });
                            await waitHuman(5000, 8000);
                        } else {
                            await waitHuman(950, 1550);
                        }
                    }
                    if (xtraEndedCleanly && !this._cancelRequested && isCurrentRun()) {
                        xtraShopListCompletedCleanly = true;
                    }
                    await flushPending(true, true, true);
                }

                // Đọc lại toàn bộ danh sách capturedShops mới nhất sau khi đã quét xong Pha 1 + Pha 2A + Pha 2A-XTRA
                const latestShopsState: any = await this.execJsWithTimeout(
                    webview,
                    `(function(){ var s = window.__aiTypeShopeeOfferState || {}; var out = []; if (s.capturedShops) { Object.keys(s.capturedShops).forEach(function(k){ var v = s.capturedShops[k]; if (v && v.id && v.name) out.push(v); }); } return { shops: out, lastListApi: s.lastListApi || null, lastProductListApi: s.lastProductListApi || null }; })()`,
                    10000,
                    signal,
                ).catch(() => null);

                const capturedShops: Array<{ id: string; name: string; rate?: number; offerId?: string; categoryName?: string }> =
                    Array.isArray(latestShopsState?.shops)
                        ? latestShopsState.shops
                        : Array.isArray(disc?.capturedShops)
                          ? disc.capturedShops
                          : [];
                for (const cs of capturedShops) {
                    const csid = String(cs?.id || '').trim();
                    if (csid) xtraActiveShopIds.add(csid);
                }
                if (latestShopsState?.lastProductListApi) lastProductListApi = latestShopsState.lastProductListApi;
                if (latestShopsState?.lastListApi) lastListApi = latestShopsState.lastListApi;

                if (effectiveMode === 'multi_category' && Array.isArray(latestShopsState?.shops)) {
                    mergeBrandShops(latestShopsState.shops);
                    if (brandShopCatalog.size > 0) saveBrandShopCatalog(false);
                }
                if (effectiveMode === 'multi_category' && !blockedLater && isCurrentRun() && !this._cancelRequested) {
                    // Thay vì đoán API lẻ cho từng shop (hay bị mismatch_shop_id), điều hướng trực tiếp sang từng link /offer/brand_offer/{id}?trace=...
                    await collectBrandOfferCatalog();
                    if (!blockedLater && isCurrentRun() && !this._cancelRequested) {
                        await crawlSavedBrandOfferShops();
                    }
                }
                // Pha 2B: Chỉ còn giữ nhánh API cho các danh mục không phải shop (khi không chạy direct brand_offer navigation)
                const activeProductApi = lastProductListApi || lastListApi;
                if (!blockedLater && isCurrentRun() && !this._cancelRequested && activeProductApi?.url && effectiveMode === 'multi_category' && brandShopCatalog.size === 0) {
                    const apiVariants: Array<{
                        label: string;
                        categoryId?: string;
                        sortType?: number;
                        listType?: number;
                        shopId?: string;
                        shopName?: string;
                        offerId?: string;
                        extraRate?: number;
                    }> = [];

                    if (effectiveMode === 'multi_category' && activeProductApi?.url) {
                        for (const cat of capturedCategories) {
                            const cName = String(cat?.name || '').trim();
                            const cId = String(cat?.id || '').trim();
                            if (!cId || !cName) continue;
                            if (visitedSliceLabels.has(cName.toLowerCase())) continue;
                            visitedSliceLabels.add(cName.toLowerCase());
                            apiVariants.push({ label: cName, categoryId: cId, listType: 3 });
                        }

                        // Luôn bổ sung lát cắt Hoa hồng XTRA / Hoa hồng cao nhất khi đồng bộ đa danh mục
                        const extraProductModes = [
                            { label: 'Hoa hồng XTRA (list 4)', listType: 4 },
                            { label: 'Hoa hồng XTRA (list 5)', listType: 5 },
                            { label: 'Hoa hồng cao nhất', sortType: 5 },
                        ];
                        for (const xm of extraProductModes) {
                            if (!visitedSliceLabels.has(xm.label.toLowerCase())) {
                                visitedSliceLabels.add(xm.label.toLowerCase());
                                apiVariants.push(xm);
                            }
                        }

                        if (uiSlicesSucceeded < 2 && apiVariants.length < 5) {
                            const fallbackModes = [
                                { label: 'Bán chạy nhất', sortType: 2 },
                                { label: 'Mới nhất', sortType: 3 },
                                { label: 'Giá từ thấp đến cao', sortType: 4 },
                                { label: 'Sản phẩm nổi bật', listType: 2 },
                            ];
                            for (const fm of fallbackModes) {
                                if (!visitedSliceLabels.has(fm.label.toLowerCase())) {
                                    visitedSliceLabels.add(fm.label.toLowerCase());
                                    apiVariants.push(fm);
                                }
                            }
                        }
                    }

                    // Tự động thêm TOÀN BỘ các Thương hiệu / Shop đã phát hiện trong Commissions XTRA (có checkpoint tự động bỏ qua shop đã quét trong 12h để tiếp tục khi đứt kết nối)
                    const seenShopIds = new Set<string>();
                    const uniqueShopList: Array<{ id: string; name: string; rate?: number; offerId?: string; categoryName?: string }> = [];
                    for (const shop of capturedShops) {
                        const sName = String(shop?.name || '').trim();
                        const sId = String(shop?.id || '').trim();
                        if (!sId || !sName || seenShopIds.has(sId)) continue;
                        seenShopIds.add(sId);
                        uniqueShopList.push(shop);
                    }
                    totalDiscoveredShops = uniqueShopList.length;
                    const pendingShops = uniqueShopList.filter((s) => !completedShopSet.has(String(s.id).trim()));
                    if (uniqueShopList.length > 0 && pendingShops.length === 0) {
                        // Đã quét hết 100% ở phiên trước -> xóa checkpoint để làm mới lượt mới
                        completedShopSet.clear();
                        clearShopCheckpoint();
                    }
                    const remainingPool = pendingShops.length > 0 ? pendingShops : uniqueShopList;
                    skippedResumeShops = Math.max(0, uniqueShopList.length - remainingPool.length);

                    const nonShopVariants = apiVariants.slice();
                    if (nonShopVariants.length > 0 || remainingPool.length > 0) {
                        const baseSliceOffset = plannedTotalSlices;
                        const nonShopOffset = baseSliceOffset + nonShopVariants.length;
                        const grandTotalSlices = nonShopOffset + uniqueShopList.length;
                        const MAX_CONSECUTIVE_SHOP_FAILURES = 8;
                        const MAX_AUTO_RECOVER_ROUNDS = 3;
                        const AUTO_CONTINUE_COOLDOWNS_MS = [30000, 60000, 120000];
                        const BATCH_BREAK_COOLDOWN_MS = 60000;
                        let autoRecoverRound = 0;
                        let lastShopFailureReason = '';
                        let isFirstWave = true;

                        while (isCurrentRun() && !this._cancelRequested && !blockedLater && !pendingManualVerify) {
                            const pendingNow = uniqueShopList.filter((s) => !completedShopSet.has(String(s.id).trim()));
                            // Giới hạn mỗi đợt quét tối đa maxShopsPerRun shop (mặc định 30) rồi tự nghỉ 60-70s trước khi sang lô kế tiếp
                            const shopsToScan = pendingNow.slice(0, maxShopsPerRun);
                            const waveVariants: Array<{
                                label: string;
                                categoryId?: string;
                                sortType?: number;
                                listType?: number;
                                shopId?: string;
                                shopName?: string;
                                offerId?: string;
                                extraRate?: number;
                            }> = [];
                            if (isFirstWave) {
                                waveVariants.push(...nonShopVariants);
                                isFirstWave = false;
                            }
                            for (const shop of shopsToScan) {
                                const sName = String(shop?.name || '').trim();
                                const sId = String(shop?.id || '').trim();
                                const sLabel = 'TH ' + sName + (shop.rate ? (' (HH ' + shop.rate + '%)') : '');
                                waveVariants.push({
                                    label: sLabel,
                                    shopId: sId,
                                    shopName: sName,
                                    offerId: shop.offerId || '',
                                    extraRate: shop.rate || 0,
                                });
                            }
                            if (waveVariants.length === 0) break;

                            const resumeNote = skippedResumeShops > 0 ? ` · bỏ qua ${skippedResumeShops} shop đã quét` : '';
                            const batchCompletedBefore = completedShopSet.size;
                            let consecutiveShopFailures = 0;
                            let cleanShopsSinceRecover = 0;
                            let needsAutoPause = false;
                            let autoPauseReason = '';
                            let deterministicMismatchCount = 0;

                            for (let vi = 0; vi < waveVariants.length; vi++) {
                                if (!isCurrentRun() || this._cancelRequested) break;
                                const variant = waveVariants[vi];
                                const sliceNum = variant.shopId
                                    ? Math.min(grandTotalSlices, nonShopOffset + completedShopSet.size + 1)
                                    : baseSliceOffset + vi + 1;
                                const maxPagesForVariant = variant.shopId ? 20 : 50;
                                const variantPageSize = variant.shopId ? 50 : 20;
                                let noNewStreak = 0;
                                let apiBlocked = false;
                                let shopHadTransientFailure = false;
                                let shopWasMismatch = false;
                                let addedInVariant = 0;
                                let shopReachedEndCleanly = false;
                                let shopVerifiedMatchCount = 0;
                                let shopUsedKeywordFallback = false;
                                const shopActiveIds = new Set<string>();
                                const shopActiveItemIds = new Set<string>();
                                if (variant.shopId) shopSlicesTried += 1;

                                safeUpdateState({
                                    currentSliceIndex: sliceNum,
                                    totalSlices: grandTotalSlices,
                                    currentSliceLabel: variant.label,
                                    currentPage: 1,
                                    totalPages: maxPagesForVariant,
                                });

                                for (let apiPage = 0; apiPage < maxPagesForVariant; apiPage++) {
                                    if (!isCurrentRun() || this._cancelRequested) break;
                                    const khoHint = latestTotalInDb > 0 ? ` (Kho: ${latestTotalInDb} SP)` : '';
                                    safeUpdateState({
                                        currentPage: apiPage + 1,
                                        statusText: `[DM ${sliceNum}/${grandTotalSlices}${variant.shopId ? resumeNote : ''}: ${variant.label}] Trang ${apiPage + 1} — Thu ${collectedMap.size} SP · Đã lưu ${totalLocalSaved || totalServerSaved} SP${khoHint}`,
                                    });

                                    let apiRes: any = null;
                                    let sliceManualVerify: { blocked: string; message: string } | null = null;
                                    for (let attempt = 0; attempt <= 3; attempt++) {
                                        if (!isCurrentRun() || this._cancelRequested) break;
                                        apiRes = await this.execJsWithTimeout(
                                            webview,
                                            buildFetchApiSlicePageScript(activeProductApi, variant, apiPage, variantPageSize),
                                            18000,
                                            signal,
                                        ).catch(() => null);

                                        if (apiRes?.ok) {
                                            consecutive429Hits = 0;
                                            noteCleanPage();
                                            break;
                                        }
                                        if (apiRes?.blocked) {
                                            const isAuthOrCaptcha =
                                                apiRes?.status === 401 ||
                                                apiRes?.status === 403 ||
                                                apiRes?.blockedKind === 'captcha' ||
                                                apiRes?.blockedKind === 'auth';
                                            if (isAuthOrCaptcha) {
                                                sliceManualVerify = {
                                                    blocked: apiRes.blockedKind || 'captcha',
                                                    message: apiRes.message || 'Shopee đang yêu cầu đăng nhập hoặc xác minh bảo mật trên Web Tools. Vui lòng hoàn tất thủ công rồi bấm Tiếp tục.',
                                                };
                                                break;
                                            }
                                            if (attempt < 3 && !this._cancelRequested) {
                                                if (apiRes?.status === 429) consecutive429Hits += 1;
                                                const reason = apiRes?.status === 429
                                                    ? 'Shopee tạm giới hạn tốc độ (429)'
                                                    : 'Shopee tạm trả về "Page Unavailable"';
                                                const rec = await waitForTransientRecovery(`${variant.label} T${apiPage + 1}`, attempt, reason);
                                                if (rec.manualVerify) {
                                                    sliceManualVerify = rec.manualVerify;
                                                    break;
                                                }
                                                if (rec.ok) continue;
                                            }
                                            break;
                                        }
                                        if (apiRes === null && attempt < 3 && !this._cancelRequested) {
                                            const rec = await waitForTransientRecovery(`${variant.label} T${apiPage + 1}`, attempt, 'Kết nối bị đứt tạm thời');
                                            if (rec.manualVerify) {
                                                sliceManualVerify = rec.manualVerify;
                                                break;
                                            }
                                            if (rec.ok) continue;
                                        }
                                        break;
                                    }

                                    if (sliceManualVerify) {
                                        apiBlocked = true;
                                        blockedLater = sliceManualVerify;
                                        break;
                                    }
                                    if (apiRes?.blocked) {
                                        apiBlocked = true;
                                        const postBlockProbe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
                                        if (postBlockProbe?.blocked === 'captcha' || postBlockProbe?.blocked === 'login') {
                                            blockedLater = postBlockProbe;
                                            break;
                                        }
                                        if (variant.shopId && autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                            needsAutoPause = true;
                                            autoPauseReason = apiRes?.status === 429
                                                ? 'Shopee tạm giới hạn tốc độ (429)'
                                                : 'Shopee tạm trả về "Page Unavailable"';
                                            break;
                                        }
                                        if (variant.shopId || apiRes?.status === 429) shopRateLimited = true;
                                        if (apiRes?.status !== 429) {
                                            blockedLater = {
                                                blocked: apiRes.blockedKind || 'unavailable',
                                                message: apiRes.message || 'Shopee vẫn đang tạm gián đoạn ("Page Unavailable") sau các lượt tự chờ giữ kết nối. Đã lưu toàn bộ tiến độ — bấm Tiếp tục khi ổn định.',
                                            };
                                        }
                                        break;
                                    }
                                    if (apiRes?.endpointTag === 'rest_keyword_shop') {
                                        shopUsedKeywordFallback = true;
                                    }
                                    if (!apiRes?.ok || !Array.isArray(apiRes.offers) || apiRes.offers.length === 0) {
                                        if (!apiRes?.ok) {
                                            shopHadTransientFailure = true;
                                            if (apiRes?.emptyReason === 'mismatch_shop_id') {
                                                shopWasMismatch = true;
                                            }
                                            if (apiRes?.error) {
                                                lastShopFailureReason = String(apiRes.error);
                                            }
                                        } else if (variant.shopId && Array.isArray(apiRes.offers) && apiRes.offers.length === 0 && apiPage > 0 && shopVerifiedMatchCount > 0) {
                                            shopReachedEndCleanly = true;
                                        }
                                        break;
                                    }

                                    if (variant.shopId) {
                                        for (const it of apiRes.offers) {
                                            const itItemId = String(it?.item_id || '').trim();
                                            const itShopId = String(it?.shop_id || '').trim();
                                            const canonicalId = itShopId && itItemId ? `offer_${itShopId}_${itItemId}` : String(it?.id || '').trim();
                                            if (canonicalId) shopActiveIds.add(canonicalId);
                                            if (itItemId) shopActiveItemIds.add(itItemId);
                                            shopVerifiedMatchCount += 1;
                                        }
                                    }

                                    const addedApi = absorbOffers(apiRes.offers, variant.categoryId ? variant.label : '');
                                    addedInVariant += addedApi;
                                    pagesSynced += 1;
                                    safeUpdateState({
                                        pagesSynced,
                                        collectedCount: collectedMap.size,
                                    });
                                    // Lưu nhanh dữ liệu thô khi đủ ngưỡng (>= 40 SP); hoãn enrich ảnh/video & gom link Affiliate theo lô 50 SP
                                    await flushPending(false, true, true);

                                    const effectiveRawCount = Number(apiRes.rawCount ?? apiRes.offers.length);
                                    if (apiRes.hasMore === false || effectiveRawCount < (apiRes.pageSize || variantPageSize)) {
                                        if (variant.shopId && shopVerifiedMatchCount > 0) {
                                            shopReachedEndCleanly = true;
                                        }
                                        break;
                                    }

                                    if (addedApi === 0) {
                                        noNewStreak += 1;
                                        if (noNewStreak >= 2) break;
                                    } else {
                                        noNewStreak = 0;
                                    }

                                    if (variant.shopId) {
                                        await waitHuman(900, 1500);
                                    } else {
                                        await waitHuman(1000, 1600);
                                    }
                                }

                                if (variant.shopId && addedInVariant > 0) {
                                    shopSlicesWithNew += 1;
                                }
                                if (variant.shopId) {
                                    if (shopHadTransientFailure && !apiBlocked) {
                                        consecutiveShopFailures += 1;
                                        cleanShopsSinceRecover = 0;
                                        if (shopWasMismatch) {
                                            deterministicMismatchCount += 1;
                                        } else {
                                            deterministicMismatchCount = 0;
                                        }
                                    } else if (!apiBlocked) {
                                        consecutiveShopFailures = 0;
                                        deterministicMismatchCount = 0;
                                        cleanShopsSinceRecover += 1;
                                        if (cleanShopsSinceRecover >= 3 && autoRecoverRound > 0) {
                                            autoRecoverRound = 0;
                                        }
                                    }
                                }
                                await flushPending(true, true, true);
                                if (pendingLinkGenQueue.size >= 80 && !shopRateLimited && !pendingManualVerify && !needsAutoPause && !this._cancelRequested && isCurrentRun()) {
                                    await flushPendingLinkGen(false);
                                    if (pendingManualVerify) {
                                        blockedLater = pendingManualVerify;
                                        break;
                                    }
                                    await waitHuman(1800, 2800);
                                }

                                // Lưu checkpoint ngay sau mỗi shop hoàn tất để có thể tiếp tục tức thì nếu Shopee ngắt kết nối giữa chừng
                                if (variant.shopId && !apiBlocked && !shopHadTransientFailure && !this._cancelRequested && failedLocalBatches === 0) {
                                    completedShopSet.add(variant.shopId);
                                    saveShopCheckpoint(completedShopSet);
                                }

                                if (needsAutoPause) {
                                    break;
                                }

                                if (variant.shopId && !apiBlocked && consecutiveShopFailures >= MAX_CONSECUTIVE_SHOP_FAILURES) {
                                    const failProbe: any = await this.execJsWithTimeout(webview, SHOPEE_PAGE_PROBE_SCRIPT, 8000, signal).catch(() => null);
                                    if (failProbe?.blocked === 'captcha' || failProbe?.blocked === 'login') {
                                        blockedLater = failProbe;
                                        break;
                                    }
                                    const reasonDetail = lastShopFailureReason ? ` (${lastShopFailureReason})` : '';
                                    if (autoRecoverRound < MAX_AUTO_RECOVER_ROUNDS && !this._cancelRequested) {
                                        if (deterministicMismatchCount >= MAX_CONSECUTIVE_SHOP_FAILURES) {
                                            await this.execJsWithTimeout(
                                                webview,
                                                `(function(){ if (window.__aiTypeShopeeOfferState) { window.__aiTypeShopeeOfferState.workingShopProductEndpoint = null; } })()`,
                                                5000,
                                                signal,
                                            ).catch(() => null);
                                        }
                                        needsAutoPause = true;
                                        autoPauseReason = `Liên tiếp ${consecutiveShopFailures} shop chưa trả dữ liệu${reasonDetail}`;
                                        break;
                                    }
                                    blockedLater = {
                                        blocked: 'unavailable',
                                        message: `Liên tiếp ${consecutiveShopFailures} shop không trả về dữ liệu từ Shopee${reasonDetail} sau ${autoRecoverRound} lượt tự đếm ngược tiếp tục. Đã lưu toàn bộ tiến độ (${completedShopSet.size}/${totalDiscoveredShops} shop).`,
                                    };
                                    break;
                                }

                                // Chỉ xóa sản phẩm cũ của shop khi đã quét trọn vẹn endpoint đúng shop_id (không phải tìm theo từ khóa) và không lỗi/chặn/hủy
                                if (
                                    variant.shopId &&
                                    !apiBlocked &&
                                    !shopHadTransientFailure &&
                                    !this._cancelRequested &&
                                    isCurrentRun() &&
                                    failedLocalBatches === 0 &&
                                    !shopUsedKeywordFallback &&
                                    shopReachedEndCleanly &&
                                    shopVerifiedMatchCount > 0 &&
                                    shopActiveItemIds.size > 0
                                ) {
                                    const shopRec = await this.reconcileActiveOffers(
                                        Array.from(shopActiveIds),
                                        username,
                                        sourceUrl,
                                        {
                                            activeItemIds: Array.from(shopActiveItemIds),
                                            reconcileScope: 'shop',
                                            reconcileShopId: variant.shopId,
                                        },
                                    );
                                    if (shopRec.pruned > 0) {
                                        prunedCount += shopRec.pruned;
                                        emitSyncedEvent();
                                    }
                                    if (shopRec.totalInDb > 0) {
                                        latestTotalInDb = shopRec.totalInDb;
                                    }
                                }

                                slicesCompleted += 1;
                                if (apiBlocked) {
                                    break;
                                }
                                if (variant.shopId && shopSlicesTried > 0 && shopSlicesTried % 10 === 0) {
                                    safeUpdateState({
                                        statusText: `[Đã quét ${shopSlicesTried} shop] Nghỉ nhịp ngắn để giảm áp lực lên Shopee...`,
                                    });
                                    await waitHuman(8000, 12000);
                                } else if (variant.shopId) {
                                    await waitHuman(1600, 2600);
                                } else {
                                    await waitHuman(1000, 1600);
                                }
                            }

                            if (totalDiscoveredShops > 0) {
                                remainingShopsAfterRun = uniqueShopList.filter((s) => !completedShopSet.has(String(s.id).trim())).length;
                                if (remainingShopsAfterRun === 0 && !shopRateLimited && !blockedLater && !pendingManualVerify && !this._cancelRequested && failedLocalBatches === 0) {
                                    clearShopCheckpoint();
                                }
                            }

                            if (blockedLater || pendingManualVerify || this._cancelRequested || !isCurrentRun() || failedLocalBatches > 0 || remainingShopsAfterRun === 0) {
                                break;
                            }

                            if (needsAutoPause) {
                                const waitMs = AUTO_CONTINUE_COOLDOWNS_MS[Math.min(autoRecoverRound, AUTO_CONTINUE_COOLDOWNS_MS.length - 1)] + jitterMs(0, 4000);
                                const rec = await waitAutoContinueCountdown(
                                    waitMs,
                                    `Tự động tiếp tục ${autoRecoverRound + 1}/${MAX_AUTO_RECOVER_ROUNDS}`,
                                    autoPauseReason,
                                    completedShopSet.size,
                                    totalDiscoveredShops,
                                );
                                if (rec.manualVerify) {
                                    blockedLater = rec.manualVerify;
                                    break;
                                }
                                if (!rec.ok) break;
                                autoRecoverRound += 1;
                                bumpBackoff();
                                continue;
                            }

                            if (completedShopSet.size > batchCompletedBefore && !shopRateLimited) {
                                const rec = await waitAutoContinueCountdown(
                                    BATCH_BREAK_COOLDOWN_MS + jitterMs(0, 10000),
                                    'Tự động sang lô tiếp',
                                    `Đã xong lô ${completedShopSet.size}/${totalDiscoveredShops} shop, còn ${remainingShopsAfterRun} shop`,
                                    completedShopSet.size,
                                    totalDiscoveredShops,
                                );
                                if (rec.manualVerify) {
                                    blockedLater = rec.manualVerify;
                                    break;
                                }
                                if (!rec.ok) break;
                                autoRecoverRound = 0;
                                continue;
                            }

                            break;
                        }
                    }
                }
            }

            if (!blockedLater && pendingManualVerify) {
                blockedLater = pendingManualVerify;
            }
            if (blockedLater) {
                await flushPending(true, true, true);
                const needsManual = blockedLater.blocked === 'captcha' || blockedLater.blocked === 'login' || blockedLater.blocked === 'auth';
                const remainingNow = totalDiscoveredShops > 0 ? Math.max(0, totalDiscoveredShops - completedShopSet.size) : 0;
                safeUpdateState({
                    isSyncing: false,
                    stopping: false,
                    reconnecting: false,
                    waitingManualVerify: needsManual,
                    completedShops: completedShopSet.size,
                    totalShops: totalDiscoveredShops,
                    remainingShops: remainingNow,
                    error: blockedLater.message,
                    statusText: '',
                    lastFinishedMessage: collectedMap.size > 0
                        ? `Đã lưu tạm ${collectedMap.size} SP (tổng kho: ${latestTotalInDb || Math.max(totalServerSaved, totalLocalSaved)} SP${remainingNow > 0 ? ', còn ' + remainingNow + '/' + totalDiscoveredShops + ' shop' : ''}).`
                        : '',
                });
                if (isCurrentRun()) {
                    this.toastr.warning(
                        blockedLater.message,
                        needsManual ? 'Cần xác minh thủ công trên Web Tools' : 'Tạm gián đoạn kết nối Shopee',
                        { timeOut: 8000 },
                    );
                }
                return;
            }

            if (!isCurrentRun()) return;

            // Lưu toàn bộ sản phẩm còn lại trong hàng đợi (khi đang dừng chủ động thì bỏ qua bước tạo link chậm để dừng tức thì)
            await flushPending(true, true, true);
            if (!this._cancelRequested && !blockedLater && !shopRateLimited && !pendingManualVerify && isCurrentRun()) {
                while (pendingLinkGenQueue.size > 0 && !this._cancelRequested && !shopRateLimited && !pendingManualVerify && isCurrentRun()) {
                    await flushPendingLinkGen(true);
                    if (pendingLinkGenQueue.size > 0 && !this._cancelRequested && !shopRateLimited && !pendingManualVerify && isCurrentRun()) {
                        await waitHuman(1800, 2800);
                    }
                }
            }
            if (pendingManualVerify && isCurrentRun()) {
                const remainingNow = totalDiscoveredShops > 0 ? Math.max(0, totalDiscoveredShops - completedShopSet.size) : 0;
                safeUpdateState({
                    isSyncing: false,
                    stopping: false,
                    reconnecting: false,
                    waitingManualVerify: true,
                    completedShops: completedShopSet.size,
                    totalShops: totalDiscoveredShops,
                    remainingShops: remainingNow,
                    error: pendingManualVerify.message,
                    statusText: '',
                    lastFinishedMessage: collectedMap.size > 0
                        ? `Đã lưu tạm ${collectedMap.size} SP (tổng kho: ${latestTotalInDb || Math.max(totalServerSaved, totalLocalSaved)} SP${remainingNow > 0 ? ', còn ' + remainingNow + '/' + totalDiscoveredShops + ' shop' : ''}).`
                        : '',
                });
                this.toastr.warning(
                    pendingManualVerify.message,
                    'Cần xác minh thủ công trên Web Tools',
                    { timeOut: 8000 },
                );
                return;
            }

            if (!isCurrentRun()) return;

            // Dọn an toàn các shop Commissions XTRA không còn tồn tại khi đã quét trọn vẹn danh sách shop mà không bị chặn/lỗi/dừng
            if (
                !this._cancelRequested &&
                !blockedLater &&
                !stoppedByTimeout &&
                !shopRateLimited &&
                failedLocalBatches === 0 &&
                isCurrentRun() &&
                xtraShopListCompletedCleanly &&
                xtraActiveShopIds.size > 0
            ) {
                safeUpdateState({
                    statusText: `Đang đối soát danh sách ${xtraActiveShopIds.size} shop Commissions XTRA...`,
                });
                const shopsRec = await this.reconcileActiveOffers(
                    [],
                    username,
                    sourceUrl,
                    {
                        reconcileScope: 'shops_list',
                        activeShopIds: Array.from(xtraActiveShopIds),
                    },
                );
                if (shopsRec.pruned > 0) {
                    prunedCount += shopsRec.pruned;
                    emitSyncedEvent();
                }
                if (shopsRec.totalInDb > 0) {
                    latestTotalInDb = shopsRec.totalInDb;
                }
            }

            // Chỉ đối soát gỡ toàn bộ offer cũ khi người dùng yêu cầu rõ keepExisting === false (luôn giữ sản phẩm gắn link thủ công)
            if (!keepExisting && firstRes.reachedEndCleanly && firstRes.startedFromPageOne && !this._cancelRequested && failedLocalBatches === 0 && collectedMap.size > 0) {
                safeUpdateState({
                    statusText: `Đang đối soát chính xác ${collectedMap.size} sản phẩm Shopee Offer với database tài khoản...`,
                });
                const rec = await this.reconcileActiveOffers(
                    Array.from(collectedMap.keys()),
                    username,
                    sourceUrl,
                    {
                        activeItemIds: Array.from(collectedByItemId.keys()),
                        reconcileScope: 'all',
                    },
                );
                prunedCount += rec.pruned || 0;
                if (rec.totalInDb > 0) {
                    latestTotalInDb = rec.totalInDb;
                }
            }

            if (!isCurrentRun()) return;

            if (brandShopCatalog.size > 0) {
                totalDiscoveredShops = Math.max(totalDiscoveredShops, brandShopCatalog.size);
                remainingShopsAfterRun = Array.from(brandShopCatalog.values()).filter((s) => !completedShopSet.has(s.id)).length;
            }
            const finalCollected = collectedMap.size;
            const savedCount = totalLocalSaved || totalServerSaved;
            const totalInDbFinal = latestTotalInDb || savedCount;
            const sliceSummary = slicesCompleted > 1 ? `${slicesCompleted} danh mục/bộ lọc · ` : '';
            const shopNote =
                shopSlicesTried > 0 || skippedResumeShops > 0
                    ? ` · ${shopSlicesWithNew}/${shopSlicesTried} shop có SP mới${skippedResumeShops > 0 ? ' (bỏ qua ' + skippedResumeShops + ' shop đã quét)' : ''}${remainingShopsAfterRun > 0 ? ' · còn ' + remainingShopsAfterRun + ' shop (bấm Đồng bộ lại để tiếp tục)' : ''}${shopRateLimited ? ' (dừng do Shopee giới hạn tốc độ)' : ''}`
                    : '';
            const localErrNote =
                failedLocalBatches > 0
                    ? ` · Cảnh báo: ${failedLocalBatches} lô chưa lưu được xuống SQLite cục bộ (${lastPersistError || 'kiểm tra log'})`
                    : '';
            const finishedMsg = this._cancelRequested
                ? `Đã dừng đồng bộ (${sliceSummary}${pagesSynced} trang${shopNote}): đã lưu ${savedCount}/${finalCollected} sản phẩm (tổng kho: ${totalInDbFinal} SP).${localErrNote}`
                : stoppedByTimeout && slicesCompleted <= 1
                  ? `Chuyển trang bị gián đoạn ở trang ${this._syncStateSubject.value.currentPage}: đã lưu tạm ${savedCount}/${finalCollected} sản phẩm (${pagesSynced} trang) và giữ nguyên dữ liệu cũ.${localErrNote}`
                  : finalCollected > 0
                    ? `Hoàn tất đồng bộ cộng dồn ${savedCount}/${finalCollected} sản phẩm Shopee Offer (${sliceSummary}${pagesSynced} trang${shopNote}${prunedCount > 0 ? ', gỡ ' + prunedCount + ' hết offer' : ''}) — Tổng kho hiện có: ${totalInDbFinal} SP.${localErrNote}`
                    : brandShopCatalog.size > 0
                      ? `SQLite đang lưu ${brandShopCatalog.size} link shop (đã xong ${completedShopSet.size}/${brandShopCatalog.size}, còn ${remainingShopsAfterRun} shop${shopSlicesTried > 0 ? ', vừa thử ' + shopSlicesTried + ' shop' : ''}). Bấm "Tiếp tục" hoặc "Đồng bộ đa danh mục" để mở từng link shop kéo sản phẩm.`
                      : 'Không tìm thấy sản phẩm Offer nào trên trang hiện tại. Hãy đảm bảo bạn đã đăng nhập và đang ở trang Sản phẩm Offer của Shopee.';

            safeUpdateState({
                isSyncing: false,
                stopping: false,
                reconnecting: false,
                waitingManualVerify: false,
                pagesSynced,
                collectedCount: finalCollected,
                savedServerCount: totalServerSaved,
                savedLocalCount: totalLocalSaved,
                totalInDb: totalInDbFinal,
                completedShops: completedShopSet.size,
                totalShops: totalDiscoveredShops,
                remainingShops: remainingShopsAfterRun,
                statusText: '',
                lastFinishedMessage: finishedMsg,
                error: failedLocalBatches > 0 ? localErrNote.replace(/^ · /, '') : '',
            });

            if (failedLocalBatches > 0 && totalLocalSaved === 0 && finalCollected > 0) {
                this.toastr.error(finishedMsg, 'Lỗi lưu kho cục bộ', { timeOut: 9000 });
            } else if (finalCollected > 0) {
                this.toastr.success(finishedMsg, 'Đồng bộ Shopee Offer', { timeOut: 7000 });
                emitSyncedEvent();
            } else {
                this.toastr.warning(finishedMsg, 'Đồng bộ Shopee Offer', { timeOut: 6000 });
            }
        } catch (err: any) {
            if (!isCurrentRun()) return;

            if (err?.message === 'SYNC_ABORTED' || this._cancelRequested) {
                await flushPending(true, true);
                if (!isCurrentRun()) return;
                const finalCollected = collectedMap.size;
                const savedCount = Math.max(totalServerSaved, totalLocalSaved);
                const stoppedMsg = finalCollected > 0
                    ? `Đã dừng đồng bộ: đã lưu cộng dồn ${finalCollected} sản phẩm (tổng kho: ${latestTotalInDb || savedCount} SP).`
                    : 'Đã dừng đồng bộ Shopee Offer.';
                safeUpdateState({
                    isSyncing: false,
                    stopping: false,
                    statusText: '',
                    lastFinishedMessage: stoppedMsg,
                    error: '',
                });
                this.toastr.info(stoppedMsg, 'Đồng bộ Shopee Offer', { timeOut: 5000 });
                if (savedCount > 0) emitSyncedEvent();
                return;
            }

            await flushPending(true, true);
            if (!isCurrentRun()) return;
            const errMsg = `Lỗi khi đồng bộ Shopee Offer: ${err?.message || 'Không xác định'}`;
            safeUpdateState({
                isSyncing: false,
                stopping: false,
                statusText: '',
                error: errMsg,
            });
            this.toastr.error(errMsg, 'Đồng bộ Shopee Offer');
        } finally {
            if (isCurrentRun()) {
                this.clearStopWatchdog();
                this._cancelRequested = false;
                if (this._syncAbortController === abortController) {
                    this._syncAbortController = null;
                }
            }
        }
    }
}
