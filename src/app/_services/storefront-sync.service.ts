import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { resolveShopeeCategoryName, ShopeeOfferItem } from 'app/_services/shopee-offers.service';
import { getSettings, saveSettingsPartial } from 'app/_services/user-settings.service';
import { BackgroundTaskRegistryService } from 'app/_services/background-task-registry.service';

export type StorefrontPlatform = 'shopee' | 'tiktok' | 'lazada' | 'other';

export interface StorefrontSyncConfig {
    baseUrl: string;
    syncKey: string;
}

export interface StorefrontSyncStatus {
    connected: boolean;
    shopName: string;
    publicUrl: string;
    productCount: number;
    sceneCount: number;
    productIds: Set<string>;
    productSlugs: Record<string, string>;
    sceneIds: Set<string>;
    sceneSlugs: Record<string, string>;
    lastCheckedAt: number;
}

export interface StorefrontRemoteProduct {
    id: string;
    slug: string;
    platform: StorefrontPlatform;
    product_name: string;
    shop_name?: string;
    price: number;
    original_price?: number;
    image_url?: string;
    affiliate_url?: string;
    scene_count?: number;
}

export interface StorefrontSceneSyncPayload {
    id: string;
    title: string;
    description?: string;
    prompt?: string;
    thumbnail_url?: string;
    video_url?: string;
    videos?: Array<{
        id?: string;
        url: string;
        prompt?: string;
        duration?: number;
        aspectRatio?: string;
        resolution?: string;
        createdAt?: number | string;
    }>;
    aspect_ratio?: string;
    duration_sec?: number;
    prop_count?: number;
    product_ids?: string[];
    products?: any[];
    owner_username?: string;
}

export interface StorefrontAvailabilitySummary {
    total: number;
    active: number;
    discontinued: number;
    soldOut: number;
    unchecked: number;
}

export interface StorefrontAvailabilityQueueItem {
    id: string;
    item_id: string;
    shop_id: string;
    slug: string;
    product_name: string;
    product_link: string;
    click_count: number;
    availability_status: 'active' | 'discontinued' | 'sold_out' | 'unknown';
    availability_checked_at: string;
    availability_note: string;
}

export interface StorefrontAvailabilityCheckProgress {
    running: boolean;
    checked: number;
    active: number;
    discontinued: number;
    soldOut: number;
    skippedUnknown: number;
    pendingRemaining: number;
    blocked: boolean;
    blockedKind: '' | 'rate_limit' | 'captcha' | 'auth';
    message: string;
    summary: StorefrontAvailabilitySummary | null;
}

export interface StorefrontSyncCheckpoint {
    fullCompleted: boolean;
    sweepStartIso: string;
    resumeAfterId: string;
    resumeDone: number;
    deltaUpdatedAfter: string;
    deltaUpdatedAfterId: string;
    lastSyncedAt: string;
    lastRemoteProductCount: number;
}

export interface StorefrontLivestreamSyncPayload {
    room_id?: string;
    id?: string;
    unique_id?: string;
    nickname?: string;
    title?: string;
    cover_url?: string;
    avatar_url?: string;
    hls_url?: string;
    room_url?: string;
    viewer_count?: number;
    is_live?: boolean;
    platform?: StorefrontPlatform;
    owner_username?: string;
}

const DEFAULT_BASE_URL = 'https://s.type.vn';
const DEFAULT_SYNC_KEY = 'stype_sync_2026_aff_scene_8f4c2a9b1e7d';
const CONFIG_STORAGE_KEY = 'ai_type_storefront_sync_config_v1';
const CHECKPOINT_STORAGE_PREFIX = 'ai_type_storefront_sync_checkpoint_v1::';

const INITIAL_STATUS: StorefrontSyncStatus = {
    connected: false,
    shopName: 's.type.vn',
    publicUrl: DEFAULT_BASE_URL,
    productCount: 0,
    sceneCount: 0,
    productIds: new Set<string>(),
    productSlugs: {},
    sceneIds: new Set<string>(),
    sceneSlugs: {},
    lastCheckedAt: 0,
};

@Injectable({
    providedIn: 'root',
})
export class StorefrontSyncService {
    private _status$ = new BehaviorSubject<StorefrontSyncStatus>(INITIAL_STATUS);
    readonly status$ = this._status$.asObservable();

    private _config$ = new BehaviorSubject<StorefrontSyncConfig>({
        baseUrl: DEFAULT_BASE_URL,
        syncKey: DEFAULT_SYNC_KEY,
    });
    readonly config$ = this._config$.asObservable();

    private _availabilityChecking = false;
    private _availabilityCancelRequested = false;

    get isCheckingAvailability(): boolean {
        return this._availabilityChecking;
    }

    constructor(private _taskRegistry: BackgroundTaskRegistryService) {
        const initial = this.getConfig();
        this._config$.next(initial);
    }

    get currentStatus(): StorefrontSyncStatus {
        return this._status$.value;
    }

    private _buildCheckpointKey(host: string, platform: StorefrontPlatform, ownerUsername: string): string {
        const h = this.extractDomainHost(host) || 's.type.vn';
        const p = String(platform || 'shopee').trim().toLowerCase();
        const u = String(ownerUsername || 'admin').trim().toLowerCase();
        return `${CHECKPOINT_STORAGE_PREFIX}${h}::${p}::${u}`;
    }

    getSyncCheckpoint(platform: StorefrontPlatform, ownerUsername = 'admin', hostOverride?: string): StorefrontSyncCheckpoint | null {
        try {
            const key = this._buildCheckpointKey(hostOverride || this.getConfig().baseUrl, platform, ownerUsername);
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return null;
            return {
                fullCompleted: Boolean(parsed.fullCompleted),
                sweepStartIso: String(parsed.sweepStartIso || ''),
                resumeAfterId: String(parsed.resumeAfterId || ''),
                resumeDone: Math.max(0, Number(parsed.resumeDone) || 0),
                deltaUpdatedAfter: String(parsed.deltaUpdatedAfter || ''),
                deltaUpdatedAfterId: String(parsed.deltaUpdatedAfterId || ''),
                lastSyncedAt: String(parsed.lastSyncedAt || ''),
                lastRemoteProductCount: Math.max(0, Number(parsed.lastRemoteProductCount) || 0),
            };
        } catch {
            return null;
        }
    }

    saveSyncCheckpoint(
        platform: StorefrontPlatform,
        ownerUsername: string,
        checkpoint: StorefrontSyncCheckpoint,
        hostOverride?: string,
    ): void {
        try {
            const key = this._buildCheckpointKey(hostOverride || this.getConfig().baseUrl, platform, ownerUsername);
            localStorage.setItem(key, JSON.stringify(checkpoint));
        } catch {
            // Bỏ qua nếu bộ nhớ cục bộ bị đầy hoặc không khả dụng
        }
    }

    clearSyncCheckpoint(platform: StorefrontPlatform, ownerUsername = 'admin', hostOverride?: string): void {
        try {
            const key = this._buildCheckpointKey(hostOverride || this.getConfig().baseUrl, platform, ownerUsername);
            localStorage.removeItem(key);
        } catch {
            // ignore
        }
    }

    extractDomainHost(url?: string | null): string {
        const raw = String(url ?? this.getConfig().baseUrl ?? DEFAULT_BASE_URL).trim();
        return raw
            .replace(/^https?:\/\//i, '')
            .replace(/^www\./i, '')
            .replace(/\/+$/, '')
            .toLowerCase();
    }

    getConfig(): StorefrontSyncConfig {
        try {
            const settingsCfg = getSettings()?.storefrontConfig;
            if (settingsCfg && typeof settingsCfg === 'object' && settingsCfg.baseUrl) {
                const resolved: StorefrontSyncConfig = {
                    baseUrl: this._normalizeBaseUrl(settingsCfg.baseUrl || DEFAULT_BASE_URL),
                    syncKey: String(settingsCfg.syncKey || DEFAULT_SYNC_KEY).trim(),
                };
                if (
                    this._config$.value.baseUrl !== resolved.baseUrl ||
                    this._config$.value.syncKey !== resolved.syncKey
                ) {
                    this._config$.next(resolved);
                }
                return resolved;
            }
        } catch (_) {}

        try {
            const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                const resolved: StorefrontSyncConfig = {
                    baseUrl: this._normalizeBaseUrl(parsed?.baseUrl || DEFAULT_BASE_URL),
                    syncKey: String(parsed?.syncKey || DEFAULT_SYNC_KEY).trim(),
                };
                if (
                    this._config$.value.baseUrl !== resolved.baseUrl ||
                    this._config$.value.syncKey !== resolved.syncKey
                ) {
                    this._config$.next(resolved);
                }
                return resolved;
            }
        } catch (_) {}

        return {
            baseUrl: DEFAULT_BASE_URL,
            syncKey: DEFAULT_SYNC_KEY,
        };
    }

    saveConfig(baseUrl: string, syncKey: string, username?: string): StorefrontSyncConfig {
        const cfg: StorefrontSyncConfig = {
            baseUrl: this._normalizeBaseUrl(baseUrl || DEFAULT_BASE_URL),
            syncKey: String(syncKey || DEFAULT_SYNC_KEY).trim(),
        };
        const host = this.extractDomainHost(cfg.baseUrl);
        const existingMap = this.getDomainStorefrontsMap();
        const nextMap: Record<string, { enabled: boolean; baseUrl: string; syncKey: string }> = {
            ...existingMap,
        };
        if (host) {
            nextMap[host] = {
                enabled: true,
                baseUrl: cfg.baseUrl,
                syncKey: cfg.syncKey,
            };
        }
        try {
            localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
        } catch (_) {}
        saveSettingsPartial({ storefrontConfig: cfg, domainStorefronts: nextMap }, username);
        this._config$.next(cfg);
        this._status$.next({
            ...this._status$.value,
            shopName: host || 's.type.vn',
            publicUrl: cfg.baseUrl,
        });
        return cfg;
    }

    getDomainStorefrontsMap(): Record<string, { enabled: boolean; baseUrl: string; syncKey: string; syncSources?: { shopee?: boolean; lazada?: boolean; tiktok?: boolean } }> {
        const out: Record<string, { enabled: boolean; baseUrl: string; syncKey: string; syncSources?: { shopee?: boolean; lazada?: boolean; tiktok?: boolean } }> = {};
        try {
            const rawMap = getSettings()?.domainStorefronts;
            if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
                for (const [k, val] of Object.entries(rawMap as Record<string, any>)) {
                    const host = this.extractDomainHost(k);
                    if (!host || !val || typeof val !== 'object') continue;
                    out[host] = {
                        enabled: Boolean(val.enabled),
                        baseUrl: this._normalizeBaseUrl(val.baseUrl || host),
                        syncKey: String(val.syncKey || DEFAULT_SYNC_KEY).trim(),
                        syncSources: {
                            shopee: val.syncSources?.shopee !== false,
                            lazada: val.syncSources?.lazada !== false,
                            tiktok: val.syncSources?.tiktok !== false,
                        },
                    };
                }
            }
        } catch (_) {}

        // Tuong thich nguoc voi domain dang duoc cau hinh san trong storefrontConfig
        if (Object.keys(out).length === 0) {
            const active = this.getConfig();
            const activeHost = this.extractDomainHost(active.baseUrl);
            if (activeHost) {
                out[activeHost] = {
                    enabled: true,
                    baseUrl: active.baseUrl,
                    syncKey: active.syncKey,
                    syncSources: { shopee: true, lazada: true, tiktok: true },
                };
            }
        }
        return out;
    }

    getDomainStorefront(
        domain: string,
        rowFallback?: { affiliateEnabled?: boolean; affiliateSyncKey?: string; affiliateSyncSources?: { shopee?: boolean; lazada?: boolean; tiktok?: boolean } },
    ): { enabled: boolean; syncKey: string; syncSources: { shopee: boolean; lazada: boolean; tiktok: boolean } } {
        const host = this.extractDomainHost(domain);
        if (!host) {
            return { enabled: false, syncKey: DEFAULT_SYNC_KEY, syncSources: { shopee: true, lazada: true, tiktok: true } };
        }
        const map = this.getDomainStorefrontsMap();
        if (Object.prototype.hasOwnProperty.call(map, host)) {
            return {
                enabled: map[host].enabled,
                syncKey: map[host].syncKey || DEFAULT_SYNC_KEY,
                syncSources: {
                    shopee: map[host].syncSources?.shopee !== false,
                    lazada: map[host].syncSources?.lazada !== false,
                    tiktok: map[host].syncSources?.tiktok !== false,
                },
            };
        }
        if (rowFallback && typeof rowFallback.affiliateEnabled === 'boolean') {
            return {
                enabled: rowFallback.affiliateEnabled,
                syncKey: String(rowFallback.affiliateSyncKey || DEFAULT_SYNC_KEY).trim(),
                syncSources: {
                    shopee: rowFallback.affiliateSyncSources?.shopee !== false,
                    lazada: rowFallback.affiliateSyncSources?.lazada !== false,
                    tiktok: rowFallback.affiliateSyncSources?.tiktok !== false,
                },
            };
        }
        return { enabled: false, syncKey: DEFAULT_SYNC_KEY, syncSources: { shopee: true, lazada: true, tiktok: true } };
    }

    getEnabledStorefronts(): Array<{ domain: string; baseUrl: string; syncKey: string }> {
        const map = this.getDomainStorefrontsMap();
        return Object.entries(map)
            .filter(([, v]) => v.enabled)
            .map(([domain, v]) => ({
                domain,
                baseUrl: v.baseUrl,
                syncKey: v.syncKey,
            }));
    }

    resolveEnabledStorefrontForDomain(
        domainOrObj: any,
    ): { host: string; baseUrl: string; syncKey: string } | null {
        const rawDomain =
            typeof domainOrObj === 'string'
                ? domainOrObj
                : String(domainOrObj?.domain || domainOrObj?.url || '').trim();
        const host = this.extractDomainHost(rawDomain);
        if (!host) return null;
        const rowFallback =
            domainOrObj && typeof domainOrObj === 'object' ? domainOrObj : undefined;
        const info = this.getDomainStorefront(host, rowFallback);
        if (!info.enabled || !info.syncKey) {
            return null;
        }
        const activeCfg = this.getConfig();
        const baseUrl =
            this.extractDomainHost(activeCfg.baseUrl) === host
                ? activeCfg.baseUrl
                : this._normalizeBaseUrl(`https://${host}`);
        return {
            host,
            baseUrl,
            syncKey: info.syncKey,
        };
    }

    private _domainAuthHeaders(
        syncKey: string,
        extra: Record<string, string> = {},
    ): Record<string, string> {
        const headers: Record<string, string> = { ...extra };
        if (syncKey) {
            headers['X-Sync-Key'] = syncKey;
        }
        return headers;
    }

    async uploadBase64ToDomain(
        domainCfg: { baseUrl: string; syncKey: string },
        base64DataUrl: string,
        filename = 'article_image.jpg',
        folder: 'products' | 'scenes' = 'products',
    ): Promise<string> {
        const resp = await fetch(`${domainCfg.baseUrl}/api/sync/upload`, {
            method: 'POST',
            headers: this._domainAuthHeaders(domainCfg.syncKey, {
                'Content-Type': 'application/json',
            }),
            body: JSON.stringify({
                base64: base64DataUrl,
                filename,
                folder,
            }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success || !data?.url) {
            throw new Error(data?.error || `Tải ảnh lên thất bại (HTTP ${resp.status})`);
        }
        return String(data.url);
    }

    async getArticle(
        domainCfg: { baseUrl: string; syncKey: string },
        idOrSlug: string,
    ): Promise<{ id: string; slug: string; title: string; url: string; link: string } | null> {
        const key = String(idOrSlug || '').trim();
        if (!key) return null;
        const resp = await fetch(
            `${domainCfg.baseUrl}/api/sync/articles/${encodeURIComponent(key)}`,
            {
                method: 'GET',
                headers: this._domainAuthHeaders(domainCfg.syncKey),
            },
        );
        if (resp.status === 404) return null;
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Kiểm tra bài viết thất bại (HTTP ${resp.status})`);
        }
        return {
            id: String(data.id || data.data?.id || ''),
            slug: String(data.slug || data.data?.slug || ''),
            title: String(data.title || data.data?.product_name || ''),
            url: String(data.url || data.link || ''),
            link: String(data.link || data.url || ''),
        };
    }

    async publishArticle(
        domainCfg: { host: string; baseUrl: string; syncKey: string },
        payload: {
            id?: string;
            uuid?: string;
            title: string;
            slug?: string;
            excerpt?: string;
            content: string;
            thumbnail?: string;
            categories?: any[];
            category_name?: string;
            tags?: any[];
            mainkey?: string;
            owner_username?: string;
        },
    ): Promise<{ success: boolean; data: { id: string; slug: string; title: string; url: string; link: string } }> {
        const owner = String(payload.owner_username || 'admin').trim();
        const taskId = 'storefront-article-publish';
        return this._taskRegistry.runTask(
            {
                id: taskId,
                order: 59,
                title: `Xuất bản bài lên ${domainCfg.host}`,
                subtitle: String(payload.title || '').slice(0, 70),
                initialMessage: `Đang đăng bài viết lên ${domainCfg.host}...`,
                progressTone: 'emerald',
            },
            async (ctx) => {
                const resp = await fetch(`${domainCfg.baseUrl}/api/sync/articles`, {
                    method: 'POST',
                    headers: this._domainAuthHeaders(domainCfg.syncKey, {
                        'Content-Type': 'application/json',
                    }),
                    body: JSON.stringify({
                        owner_username: owner,
                        article: {
                            id: payload.id || payload.uuid || '',
                            uuid: payload.uuid || '',
                            title: payload.title,
                            slug: payload.slug || '',
                            excerpt: payload.excerpt || '',
                            content: payload.content || '',
                            thumbnail: payload.thumbnail || '',
                            categories: Array.isArray(payload.categories) ? payload.categories : [],
                            category_name: payload.category_name || '',
                            tags: Array.isArray(payload.tags) ? payload.tags : [],
                            mainkey: payload.mainkey || '',
                            author: owner,
                        },
                    }),
                });
                const json = await resp.json().catch(() => ({}));
                if (!resp.ok || !json?.success || !json?.data?.id) {
                    throw new Error(json?.error || `Xuất bản bài viết thất bại (HTTP ${resp.status})`);
                }
                ctx.setProgress(100, `Đã đăng: ${json.data.url || json.data.link}`);
                this.refreshStatus().catch(() => {});
                return json;
            },
        );
    }

    setDomainStorefront(
        domain: string,
        enabled: boolean,
        syncKey: string,
        username?: string,
        oldDomain?: string,
        syncSources?: { shopee?: boolean; lazada?: boolean; tiktok?: boolean },
    ): StorefrontSyncConfig {
        const host = this.extractDomainHost(domain);
        const oldHost = oldDomain ? this.extractDomainHost(oldDomain) : '';
        const nextMap = { ...this.getDomainStorefrontsMap() };

        if (oldHost && oldHost !== host) {
            delete nextMap[oldHost];
        }

        const cleanKey = String(syncKey || DEFAULT_SYNC_KEY).trim();
        const normalizedUrl = this._normalizeBaseUrl(host || DEFAULT_BASE_URL);
        if (host) {
            nextMap[host] = {
                enabled: Boolean(enabled),
                baseUrl: normalizedUrl,
                syncKey: cleanKey,
                syncSources: {
                    shopee: syncSources ? syncSources.shopee !== false : (nextMap[host]?.syncSources?.shopee !== false),
                    lazada: syncSources ? syncSources.lazada !== false : (nextMap[host]?.syncSources?.lazada !== false),
                    tiktok: syncSources ? syncSources.tiktok !== false : (nextMap[host]?.syncSources?.tiktok !== false),
                },
            };
        }

        let activeCfg = this.getConfig();
        const activeHost = this.extractDomainHost(activeCfg.baseUrl);

        if (enabled && host) {
            activeCfg = {
                baseUrl: normalizedUrl,
                syncKey: cleanKey,
            };
        } else if (!enabled && (activeHost === host || (oldHost && activeHost === oldHost))) {
            const remainingEnabled = Object.values(nextMap).find((item) => item.enabled);
            if (remainingEnabled) {
                activeCfg = {
                    baseUrl: remainingEnabled.baseUrl,
                    syncKey: remainingEnabled.syncKey,
                };
            }
        }

        try {
            localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(activeCfg));
        } catch (_) {}
        saveSettingsPartial({ storefrontConfig: activeCfg, domainStorefronts: nextMap }, username);
        this._config$.next(activeCfg);
        this._status$.next({
            ...this._status$.value,
            shopName: this.extractDomainHost(activeCfg.baseUrl) || 's.type.vn',
            publicUrl: activeCfg.baseUrl,
        });
        return activeCfg;
    }

    private _normalizeBaseUrl(url: string): string {
        const s = String(url || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
        if (!/^https?:\/\//i.test(s)) {
            return `https://${s}`;
        }
        return s;
    }

    private _authHeaders(extra: Record<string, string> = {}): Record<string, string> {
        const { syncKey } = this.getConfig();
        return {
            'X-Sync-Key': syncKey,
            ...extra,
        };
    }

    detectPlatform(item: Partial<ShopeeOfferItem>, hint?: StorefrontPlatform): StorefrontPlatform {
        if (hint && ['shopee', 'tiktok', 'lazada', 'other'].includes(hint)) {
            return hint;
        }
        const joined = `${item?.short_link || ''} ${item?.offer_link || ''} ${item?.product_link || ''} ${item?.source_url || ''}`.toLowerCase();
        if (joined.includes('tiktok.com')) return 'tiktok';
        if (joined.includes('lazada.')) return 'lazada';
        if (joined.includes('shopee.') || joined.includes('shp.ee')) return 'shopee';
        return 'shopee';
    }

    buildStableProductId(item: Partial<ShopeeOfferItem>, platformHint?: StorefrontPlatform): string {
        const platform = this.detectPlatform(item, platformHint);
        const explicitId = String(item?._id || item?.id || '').trim();
        const itemId = String(item?.item_id || '').trim();
        const shopId = String(item?.shop_id || '').trim();

        if (explicitId && /^(shopee|tiktok|lazada|other)_/i.test(explicitId)) {
            return explicitId.replace(/[^a-zA-Z0-9_-]/g, '_');
        }
        if (itemId) {
            return `${platform}_${shopId ? shopId + '_' : ''}${itemId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        }
        if (explicitId) {
            return `${platform}_${explicitId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        }
        return `${platform}_${Date.now()}`;
    }

    normalizeOfferForSync(item: ShopeeOfferItem, platformHint?: StorefrontPlatform, ownerUsername = 'admin'): any {
        const platform = this.detectPlatform(item, platformHint);
        const id = this.buildStableProductId(item, platform);
        const affiliateUrl = item.short_link || item.offer_link || item.product_link || '';
        return {
            id,
            platform,
            item_id: item.item_id || '',
            shop_id: item.shop_id || '',
            product_name: item.product_name || 'Sản phẩm',
            shop_name: item.shop_name || '',
            price: Number(item.price) || 0,
            original_price: Number(item.original_price) || 0,
            sales: Number(item.sales) || 0,
            rating_star: Number(item.rating_star) || 0,
            commission_rate: Number(item.commission_rate) || 0,
            category_id: item.category_id || '',
            category_name: resolveShopeeCategoryName(item.category_id, item.category_name),
            image_url: item.image_url || (Array.isArray(item.images) ? item.images[0] || '' : ''),
            images: Array.isArray(item.images) ? item.images : (item.image_url ? [item.image_url] : []),
            attributes: Array.isArray(item.attributes) ? item.attributes : [],
            variations: Array.isArray(item.variations) ? item.variations : [],
            description: item.description || '',
            affiliate_url: affiliateUrl,
            short_link: item.short_link || '',
            offer_link: item.offer_link || '',
            product_link: item.product_link || '',
            source_url: item.source_url || '',
            video_url: item.video_url || '',
            preview_3d_url: item.preview_3d_url || '',
            owner_username: ownerUsername || 'admin',
        };
    }

    isProductSynced(item: Partial<ShopeeOfferItem>, platformHint?: StorefrontPlatform): boolean {
        const id = this.buildStableProductId(item, platformHint);
        return this._status$.value.productIds.has(id);
    }

    getProductPublicUrl(item: Partial<ShopeeOfferItem>, platformHint?: StorefrontPlatform): string | null {
        const id = this.buildStableProductId(item, platformHint);
        const slug = this._status$.value.productSlugs[id];
        if (!slug) return null;
        return `${this.getConfig().baseUrl}/p/${slug}`;
    }

    isSceneSynced(sceneId: string): boolean {
        const cleanId = String(sceneId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
        return this._status$.value.sceneIds.has(cleanId);
    }

    getScenePublicUrl(sceneId: string): string | null {
        const cleanId = String(sceneId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
        const slug = this._status$.value.sceneSlugs[cleanId];
        if (!slug) return null;
        return `${this.getConfig().baseUrl}/scene/${slug}`;
    }

    async refreshStatus(): Promise<StorefrontSyncStatus> {
        const { baseUrl } = this.getConfig();
        try {
            const resp = await fetch(`${baseUrl}/api/sync/status`, {
                method: 'GET',
                headers: this._authHeaders(),
            });
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status}`);
            }
            const data = await resp.json();
            const next: StorefrontSyncStatus = {
                connected: Boolean(data?.success),
                shopName: data?.shopName || this.extractDomainHost(baseUrl) || 's.type.vn',
                publicUrl: data?.publicUrl || baseUrl,
                productCount: Number(data?.productCount) || 0,
                sceneCount: Number(data?.sceneCount) || 0,
                productIds: new Set<string>(Array.isArray(data?.productIds) ? data.productIds : []),
                productSlugs: data?.productSlugs || {},
                sceneIds: new Set<string>(Array.isArray(data?.sceneIds) ? data.sceneIds : []),
                sceneSlugs: data?.sceneSlugs || {},
                lastCheckedAt: Date.now(),
            };
            this._status$.next(next);
            return next;
        } catch (err) {
            console.warn('[StorefrontSyncService] Không kết nối được s.type.vn:', err);
            const fallback: StorefrontSyncStatus = {
                ...this._status$.value,
                connected: false,
                lastCheckedAt: Date.now(),
            };
            this._status$.next(fallback);
            return fallback;
        }
    }

    async fetchRemoteProducts(limit = 1000): Promise<StorefrontRemoteProduct[]> {
        const { baseUrl } = this.getConfig();
        try {
            const resp = await fetch(`${baseUrl}/api/products?limit=${limit}`, { method: 'GET' });
            if (!resp.ok) return [];
            const data = await resp.json();
            return Array.isArray(data?.items) ? data.items : [];
        } catch (err) {
            console.warn('[StorefrontSyncService] Lỗi tải danh sách sản phẩm từ s.type.vn:', err);
            return [];
        }
    }

    private async _postProductsBatchWithRetry(
        baseUrl: string,
        ownerUsername: string,
        batch: any[],
        maxAttempts = 3,
    ): Promise<{ syncedCount: number; items: Array<{ id: string; slug: string; url: string }> }> {
        let lastErr: any = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            try {
                const resp = await fetch(`${baseUrl}/api/sync/products`, {
                    method: 'POST',
                    headers: this._authHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({
                        owner_username: ownerUsername,
                        products: batch,
                    }),
                });
                const data = await resp.json().catch(() => ({}));
                if (resp.ok && data?.success) {
                    return {
                        syncedCount: Number(data.syncedCount) || batch.length,
                        items: Array.isArray(data.items) ? data.items : [],
                    };
                }
                const err: any = new Error(data?.error || `Đồng bộ thất bại (HTTP ${resp.status})`);
                const retryable = resp.status === 429 || resp.status >= 500;
                if (!retryable || attempt === maxAttempts - 1) {
                    throw err;
                }
                lastErr = err;
            } catch (err: any) {
                lastErr = err;
                if (attempt === maxAttempts - 1) {
                    throw err;
                }
            }
            const delayMs = attempt === 0 ? 800 : 2000;
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        throw lastErr || new Error('Đồng bộ thất bại.');
    }

    async syncProducts(
        items: ShopeeOfferItem[],
        platformHint: StorefrontPlatform,
        ownerUsername = 'admin',
        onProgress?: (done: number, total: number) => void,
        options?: { skipTaskRegistry?: boolean; shouldCancel?: () => boolean; skipRefreshStatus?: boolean }
    ): Promise<{ syncedCount: number; items: Array<{ id: string; slug: string; url: string }> }> {
        if (!Array.isArray(items) || items.length === 0) {
            return { syncedCount: 0, items: [] };
        }
        const { baseUrl } = this.getConfig();
        const normalized = items
            .filter((it) => it && String(it.product_name || '').trim())
            .map((it) => this.normalizeOfferForSync(it, platformHint, ownerUsername));

        const batchSize = 250;
        let syncedCount = 0;
        const allReturned: Array<{ id: string; slug: string; url: string }> = [];

        const runLoop = async (
            onBatchProgress?: (done: number, total: number, synced: number) => void,
        ) => {
            for (let i = 0; i < normalized.length; i += batchSize) {
                if (options?.shouldCancel?.()) break;
                const batch = normalized.slice(i, i + batchSize);
                const done = Math.min(normalized.length, i + batch.length);
                const data = await this._postProductsBatchWithRetry(baseUrl, ownerUsername, batch);
                syncedCount += data.syncedCount;
                if (data.items.length > 0 && normalized.length <= 2000) {
                    allReturned.push(...data.items);
                }
                if (onBatchProgress) {
                    onBatchProgress(done, normalized.length, syncedCount);
                }
                if (onProgress) {
                    onProgress(done, normalized.length);
                }
            }

            if (!options?.shouldCancel?.() && !options?.skipRefreshStatus) {
                await this.refreshStatus();
            }
            return { syncedCount, items: allReturned };
        };

        if (options?.skipTaskRegistry) {
            return runLoop();
        }

        return this._taskRegistry.runTask(
            {
                id: 'storefront-sync',
                order: 60,
                title: 'Đồng bộ Storefront',
                subtitle: `Đích: ${this.extractDomainHost(baseUrl)}`,
                initialMessage: `Đang chuẩn bị đồng bộ ${normalized.length} sản phẩm...`,
                progressTone: 'sky',
                resourceKeys: [`storefront:${this.extractDomainHost(baseUrl)}`],
            },
            async (ctx) =>
                runLoop((done, total, synced) => {
                    const pct = Math.round((done / total) * 100);
                    ctx.setProgress(
                        pct,
                        done >= total
                            ? `Đã đồng bộ xong ${synced}/${total} sản phẩm.`
                            : `Đang đồng bộ ${done}/${total} sản phẩm...`,
                        [
                            { label: 'Đã gửi', value: `${done}/${total}` },
                            { label: 'Thành công', value: synced },
                        ],
                    );
                }),
        );
    }

    async syncProductsStream(
        forEachPage: (
            onPage: (items: ShopeeOfferItem[], loaded: number, total: number) => Promise<void>,
            startAfterId?: string,
        ) => Promise<any>,
        platformHint: StorefrontPlatform,
        ownerUsername = 'admin',
        onProgress?: (done: number, total: number, synced: number) => void,
        options?: {
            skipTaskRegistry?: boolean;
            shouldCancel?: () => boolean;
            skipRefreshStatus?: boolean;
            initialTotal?: number;
            getLiveTotal?: () => number;
            followWhile?: () => boolean;
            followEventName?: string;
            useCheckpoint?: boolean;
            resetCheckpoint?: boolean;
            forEachUpdatedSince?: (
                cursor: { updatedSince?: string; updatedAfter?: string; updatedAfterId?: string },
                onPage: (items: ShopeeOfferItem[], loaded: number, total: number) => Promise<void>,
            ) => Promise<{ loaded: number; total: number; updatedAfter: string; updatedAfterId: string }>;
            onStatusMessage?: (msg: string, pct: number | null, synced: number, total: number) => void;
        }
    ): Promise<{
        syncedCount: number;
        readCount: number;
        deltaSyncedCount: number;
        mode: 'full' | 'resume' | 'delta';
        resumedFrom: number;
    }> {
        const { baseUrl } = this.getConfig();
        const host = this.extractDomainHost(baseUrl);
        const batchSize = 250;
        const useCheckpoint = Boolean(options?.useCheckpoint);

        if (useCheckpoint && options?.resetCheckpoint) {
            this.clearSyncCheckpoint(platformHint, ownerUsername, host);
        }

        const existingCp = useCheckpoint ? this.getSyncCheckpoint(platformHint, ownerUsername, host) : null;
        const canDeltaOnly = Boolean(
            existingCp?.fullCompleted &&
                options?.forEachUpdatedSince &&
                (existingCp.deltaUpdatedAfter || existingCp.sweepStartIso),
        );
        const canResumeFull = Boolean(
            existingCp && !existingCp.fullCompleted && existingCp.resumeAfterId,
        );
        const mode: 'full' | 'resume' | 'delta' = canDeltaOnly ? 'delta' : canResumeFull ? 'resume' : 'full';
        const resumedFrom = mode === 'resume' ? existingCp!.resumeDone : 0;

        let syncedCount = mode === 'resume' ? existingCp!.resumeDone : 0;
        let deltaSyncedCount = 0;
        let readCount = mode === 'resume' ? existingCp!.resumeDone : 0;
        let sentCount = mode === 'resume' ? existingCp!.resumeDone : 0;
        let inDeltaPhase = mode === 'delta';
        let knownTotal = Math.max(0, Number(options?.initialTotal) || 0, mode === 'resume' ? existingCp!.resumeDone : 0);

        interface PendingSyncEntry {
            payload: any;
            cursorId: string;
            updatedAt: string;
        }
        let pending: PendingSyncEntry[] = [];

        // Mốc thời gian bắt đầu quét chính (giữ nguyên khi resume để Pha 2 vét đủ mọi SP phát sinh trong lúc tạm dừng)
        const sweepStartIso =
            (mode === 'resume' || mode === 'delta') && existingCp?.sweepStartIso
                ? existingCp.sweepStartIso
                : new Date(Date.now() - 2000).toISOString();

        const checkpoint: StorefrontSyncCheckpoint = {
            fullCompleted: mode === 'delta',
            sweepStartIso,
            resumeAfterId: mode === 'resume' ? existingCp!.resumeAfterId : '',
            resumeDone: mode === 'resume' ? existingCp!.resumeDone : 0,
            deltaUpdatedAfter: mode === 'delta' ? existingCp!.deltaUpdatedAfter : '',
            deltaUpdatedAfterId: mode === 'delta' ? existingCp!.deltaUpdatedAfterId : '',
            lastSyncedAt: new Date().toISOString(),
            lastRemoteProductCount: Math.max(0, this.currentStatus?.productCount || existingCp?.lastRemoteProductCount || 0),
        };

        const persistCheckpoint = () => {
            if (!useCheckpoint) return;
            checkpoint.lastSyncedAt = new Date().toISOString();
            this.saveSyncCheckpoint(platformHint, ownerUsername, checkpoint, host);
        };

        const getEffectiveTotal = () => {
            const live = Math.max(0, Number(options?.getLiveTotal?.() || 0));
            if (live > knownTotal) knownTotal = live;
            return Math.max(knownTotal, sentCount, readCount);
        };

        const waitForNextBatchOrEvent = (ms: number): Promise<void> => {
            if (options?.shouldCancel?.()) return Promise.resolve();
            const eventName = options?.followEventName;
            return new Promise((resolve) => {
                let finished = false;
                const done = () => {
                    if (finished) return;
                    finished = true;
                    clearTimeout(timer);
                    if (eventName) {
                        window.removeEventListener(eventName, done);
                    }
                    resolve();
                };
                const timer = setTimeout(done, ms);
                if (eventName) {
                    window.addEventListener(eventName, done, { once: true });
                }
            });
        };

        const runLoop = async (
            onBatchProgress?: (done: number, total: number, synced: number) => void,
        ) => {
            const flushBatch = async (forceAll: boolean) => {
                while (pending.length > 0 && (forceAll || pending.length >= batchSize)) {
                    if (options?.shouldCancel?.()) break;
                    const batchEntries = pending.slice(0, batchSize);
                    pending = pending.slice(batchEntries.length);
                    const batch = batchEntries.map((e) => e.payload);
                    const data = await this._postProductsBatchWithRetry(baseUrl, ownerUsername, batch);
                    syncedCount += data.syncedCount;
                    if (inDeltaPhase) {
                        deltaSyncedCount += data.syncedCount;
                    }
                    sentCount += batchEntries.length;

                    // Lưu con trỏ chính xác theo phần tử cuối cùng THỰC SỰ đã đẩy thành công trong batch
                    const lastEntry = batchEntries[batchEntries.length - 1];
                    if (useCheckpoint && lastEntry) {
                        if (!inDeltaPhase && lastEntry.cursorId) {
                            checkpoint.resumeAfterId = lastEntry.cursorId;
                            checkpoint.resumeDone = syncedCount;
                            persistCheckpoint();
                        } else if (inDeltaPhase && lastEntry.updatedAt) {
                            checkpoint.deltaUpdatedAfter = lastEntry.updatedAt;
                            checkpoint.deltaUpdatedAfterId = lastEntry.cursorId || '';
                            persistCheckpoint();
                        }
                    }

                    const total = getEffectiveTotal();
                    if (onBatchProgress) {
                        onBatchProgress(sentCount, total, syncedCount);
                    }
                    if (onProgress) {
                        onProgress(sentCount, total, syncedCount);
                    }
                }
            };

            const onSyncedHint = (ev: Event) => {
                const detail: any = (ev as CustomEvent)?.detail;
                const hintTotal = Number(detail?.totalInDb || 0);
                if (hintTotal > knownTotal) {
                    knownTotal = hintTotal;
                }
            };
            const followEventName = options?.followEventName;
            if (followEventName) {
                window.addEventListener(followEventName, onSyncedHint);
            }

            try {
                // Pha 1: quét toàn bộ kho (hoặc chạy tiếp từ resumeAfterId nếu lần trước bị dừng giữa chừng)
                if (mode !== 'delta') {
                    const startAfterId = mode === 'resume' ? existingCp!.resumeAfterId : '';
                    if (mode === 'resume' && existingCp!.resumeDone > 0) {
                        const total = getEffectiveTotal();
                        const pct = total > 0 ? Math.min(99, Math.round((existingCp!.resumeDone / total) * 100)) : null;
                        options?.onStatusMessage?.(
                            `Tiếp tục đẩy Shopee từ ${existingCp!.resumeDone}/${total || '?'}...`,
                            pct,
                            existingCp!.resumeDone,
                            total,
                        );
                    }

                    await forEachPage(async (items, loaded, total) => {
                        if (options?.shouldCancel?.()) return;
                        if (total > knownTotal) knownTotal = total;
                        const live = Number(options?.getLiveTotal?.() || 0);
                        if (live > knownTotal) knownTotal = live;
                        const adjustedLoaded = resumedFrom + loaded;
                        if (adjustedLoaded > readCount) readCount = adjustedLoaded;
                        if (Array.isArray(items) && items.length > 0) {
                            for (const it of items) {
                                if (it && String(it.product_name || '').trim()) {
                                    pending.push({
                                        payload: this.normalizeOfferForSync(it, platformHint, ownerUsername),
                                        cursorId: String((it as any)?.id || (it as any)?._id || '').trim(),
                                        updatedAt: String((it as any)?.updatedAt || (it as any)?.updated_at || '').trim(),
                                    });
                                }
                            }
                        }
                        await flushBatch(false);
                    }, startAfterId);

                    if (!options?.shouldCancel?.()) {
                        await flushBatch(true);
                        if (!options?.shouldCancel?.() && useCheckpoint) {
                            checkpoint.fullCompleted = true;
                            checkpoint.resumeAfterId = '';
                            checkpoint.resumeDone = syncedCount;
                            persistCheckpoint();
                        }
                    }
                }

                // Pha 2: vét phần mới/cập nhật sau mốc checkpoint và bám theo tiến trình thu thập đang chạy
                if (options?.forEachUpdatedSince && !options?.shouldCancel?.()) {
                    inDeltaPhase = true;
                    let cursor: { updatedSince?: string; updatedAfter?: string; updatedAfterId?: string } =
                        mode === 'delta' && existingCp?.deltaUpdatedAfter
                            ? {
                                  updatedSince: '',
                                  updatedAfter: existingCp.deltaUpdatedAfter,
                                  updatedAfterId: existingCp.deltaUpdatedAfterId || '',
                              }
                            : {
                                  updatedSince: sweepStartIso,
                                  updatedAfter: '',
                                  updatedAfterId: '',
                              };

                    const runDeltaSweep = async (): Promise<number> => {
                        let pulled = 0;
                        const deltaRes = await options.forEachUpdatedSince!(cursor, async (items, _loaded, total) => {
                            if (options?.shouldCancel?.()) return;
                            if (total > knownTotal) knownTotal = total;
                            const live = Number(options?.getLiveTotal?.() || 0);
                            if (live > knownTotal) knownTotal = live;
                            if (Array.isArray(items) && items.length > 0) {
                                for (const it of items) {
                                    if (it && String(it.product_name || '').trim()) {
                                        pending.push({
                                            payload: this.normalizeOfferForSync(it, platformHint, ownerUsername),
                                            cursorId: String((it as any)?.id || (it as any)?._id || '').trim(),
                                            updatedAt: String((it as any)?.updatedAt || (it as any)?.updated_at || '').trim(),
                                        });
                                        pulled++;
                                    }
                                }
                            }
                            await flushBatch(false);
                        });
                        if (!options?.shouldCancel?.()) {
                            await flushBatch(true);
                            if (deltaRes.updatedAfter) {
                                cursor = {
                                    updatedSince: '',
                                    updatedAfter: deltaRes.updatedAfter,
                                    updatedAfterId: deltaRes.updatedAfterId || '',
                                };
                                if (useCheckpoint) {
                                    checkpoint.deltaUpdatedAfter = deltaRes.updatedAfter;
                                    checkpoint.deltaUpdatedAfterId = deltaRes.updatedAfterId || '';
                                    persistCheckpoint();
                                }
                            }
                        }
                        if (deltaRes.total > knownTotal) {
                            knownTotal = deltaRes.total;
                        }
                        return pulled;
                    };

                    while (!options?.shouldCancel?.()) {
                        const producerRunning = Boolean(options?.followWhile?.());
                        const pulled = await runDeltaSweep();
                        if (options?.shouldCancel?.()) break;
                        if (producerRunning) {
                            if (pulled === 0) {
                                const total = getEffectiveTotal();
                                const pct = total > 0 ? Math.min(99, Math.round((Math.min(syncedCount, total) / total) * 100)) : null;
                                const waitMsg =
                                    mode === 'delta'
                                        ? deltaSyncedCount > 0
                                            ? `Đang bám theo Shopee (+${deltaSyncedCount} SP mới/cập nhật, chờ lô mới...)`
                                            : `Đang bám theo Shopee (đã đủ tới mốc gần nhất, chờ lô mới...)`
                                        : deltaSyncedCount > 0
                                          ? `Đang bám theo Shopee (đã đẩy ${syncedCount}/${total || '?'} SP · +${deltaSyncedCount} mới/cập nhật, chờ lô mới...)`
                                          : `Đang bám theo Shopee (đã đẩy ${syncedCount}/${total || '?'} SP, chờ lô mới...)`;
                                options?.onStatusMessage?.(waitMsg, pct, syncedCount, total);
                                if (onBatchProgress && !options?.onStatusMessage) {
                                    onBatchProgress(sentCount, total, syncedCount);
                                }
                                await waitForNextBatchOrEvent(2000);
                            }
                            continue;
                        }
                        // Tiến trình nguồn đã kết thúc -> đã vét xong lượt cuối
                        if (pulled === 0) break;
                    }
                }
            } finally {
                if (followEventName) {
                    window.removeEventListener(followEventName, onSyncedHint);
                }
            }

            if (!options?.shouldCancel?.() && !options?.skipRefreshStatus) {
                const st = await this.refreshStatus();
                if (useCheckpoint && st?.connected) {
                    checkpoint.lastRemoteProductCount = st.productCount || 0;
                    persistCheckpoint();
                }
            }
            return { syncedCount, readCount, deltaSyncedCount, mode, resumedFrom };
        };

        if (options?.skipTaskRegistry) {
            return runLoop();
        }

        return this._taskRegistry.runTask(
            {
                id: 'storefront-sync',
                order: 60,
                title: 'Đồng bộ Storefront',
                subtitle: `Đích: ${this.extractDomainHost(baseUrl)}`,
                initialMessage:
                    mode === 'delta'
                        ? 'Đang kiểm tra sản phẩm mới/cập nhật kể từ lần đẩy trước...'
                        : mode === 'resume'
                          ? `Đang tiếp tục đồng bộ từ ${resumedFrom} sản phẩm...`
                          : knownTotal > 0
                            ? `Đang chuẩn bị đồng bộ ${knownTotal} sản phẩm...`
                            : 'Đang chuẩn bị đồng bộ toàn bộ sản phẩm...',
                progressTone: 'sky',
                resourceKeys: [`storefront:${this.extractDomainHost(baseUrl)}`],
            },
            async (ctx) =>
                runLoop((done, total, synced) => {
                    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null;
                    ctx.setProgress(
                        pct,
                        mode === 'delta'
                            ? `Đang đẩy bổ sung ${synced} sản phẩm mới/cập nhật...`
                            : total > 0 && done >= total && !options?.followWhile?.()
                              ? `Đã đồng bộ xong ${synced}/${total} sản phẩm.`
                              : `Đang đồng bộ ${done}/${total || '?'} sản phẩm...`,
                        [
                            { label: mode === 'delta' ? 'Mới/cập nhật' : 'Đã gửi', value: mode === 'delta' ? synced : `${done}/${total || '?'}` },
                            { label: 'Thành công', value: synced },
                        ],
                    );
                }),
        );
    }

    async deleteProduct(productId: string): Promise<boolean> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/products/${encodeURIComponent(productId)}`, {
            method: 'DELETE',
            headers: this._authHeaders(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Gỡ sản phẩm thất bại (HTTP ${resp.status})`);
        }
        await this.refreshStatus();
        return Boolean(data.deleted);
    }

    async updateProductMedia(
        productId: string,
        media: { video_url?: string; preview_3d_url?: string; content_type?: string }
    ): Promise<{ ok: boolean; notFound?: boolean; product?: any }> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/products/${encodeURIComponent(productId)}/media`, {
            method: 'PATCH',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(media || {}),
        });
        if (resp.status === 404) {
            return { ok: false, notFound: true };
        }
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Cập nhật Video/3D thất bại (HTTP ${resp.status})`);
        }
        return { ok: true, product: data.product };
    }

    async uploadBase64Media(
        base64OrDataUrl: string,
        filename: string,
        mimeType = 'application/octet-stream',
        folder: 'scenes' | 'products' = 'scenes'
    ): Promise<string> {
        const { baseUrl } = this.getConfig();
        let cleanMime = mimeType;
        let rawB64 = String(base64OrDataUrl || '').trim();
        const match = rawB64.match(/^data:([^;]+);base64,(.+)$/s);
        if (match) {
            cleanMime = match[1] || cleanMime;
            rawB64 = match[2];
        }
        if (!rawB64) {
            throw new Error('Dữ liệu media tải lên trống.');
        }

        // Ưu tiên gửi binary trực tiếp qua /api/sync/upload-raw để giảm 33% dung lượng đường truyền
        try {
            const binaryStr = atob(rawB64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            const resp = await fetch(`${baseUrl}/api/sync/upload-raw`, {
                method: 'POST',
                headers: this._authHeaders({
                    'Content-Type': cleanMime || 'application/octet-stream',
                    'X-File-Name': encodeURIComponent(filename || 'media.bin'),
                    'X-Upload-Folder': folder,
                }),
                body: bytes,
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && data?.success && data?.url) {
                return data.url;
            }
        } catch (rawErr) {
            console.warn('[StorefrontSyncService] Upload raw fallback sang JSON base64:', rawErr);
        }

        const resp = await fetch(`${baseUrl}/api/sync/upload`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
                base64: rawB64,
                filename,
                mimeType: cleanMime,
                folder,
            }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success || !data?.url) {
            throw new Error(data?.error || `Tải tệp media thất bại (HTTP ${resp.status})`);
        }
        return data.url;
    }

    async syncScene(payload: StorefrontSceneSyncPayload): Promise<{ scene: any; url: string }> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/scenes`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
                owner_username: payload.owner_username || 'admin',
                scene: payload,
            }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Đồng bộ scene thất bại (HTTP ${resp.status})`);
        }
        await this.refreshStatus();
        return {
            scene: data.scene,
            url: data.url || `${baseUrl}/scene/${data.scene?.slug || payload.id}`,
        };
    }

    async deleteScene(sceneId: string): Promise<boolean> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/scenes/${encodeURIComponent(sceneId)}`, {
            method: 'DELETE',
            headers: this._authHeaders(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Xóa scene thất bại (HTTP ${resp.status})`);
        }
        await this.refreshStatus();
        return Boolean(data.deleted);
    }

    async syncLivestreams(
        livestreams: StorefrontLivestreamSyncPayload[],
        ownerUsername = 'admin',
        replace = true
    ): Promise<{ syncedCount: number; items: any[] }> {
        const { baseUrl } = this.getConfig();
        const list = Array.isArray(livestreams) ? livestreams : [];
        const resp = await fetch(`${baseUrl}/api/sync/livestreams`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
                owner_username: ownerUsername || 'admin',
                replace,
                livestreams: list,
            }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Đồng bộ livestream thất bại (HTTP ${resp.status})`);
        }
        return {
            syncedCount: Number(data.syncedCount) || list.length,
            items: Array.isArray(data.items) ? data.items : [],
        };
    }

    async deleteLivestream(livestreamId: string): Promise<boolean> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/livestreams/${encodeURIComponent(livestreamId)}`, {
            method: 'DELETE',
            headers: this._authHeaders(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Gỡ livestream thất bại (HTTP ${resp.status})`);
        }
        return Boolean(data.deleted);
    }

    async fetchShopeeAvailabilityQueue(options?: {
        limit?: number;
        staleHours?: number;
        onlyUnchecked?: boolean;
        excludeIds?: string[];
    }): Promise<{
        items: StorefrontAvailabilityQueueItem[];
        pendingCount: number;
        summary: StorefrontAvailabilitySummary;
    }> {
        const { baseUrl } = this.getConfig();
        const params = new URLSearchParams();
        params.set('platform', 'shopee');
        params.set('limit', String(Math.min(200, Math.max(1, options?.limit || 15))));
        if (options?.staleHours !== undefined) {
            params.set('staleHours', String(options.staleHours));
        }
        if (options?.onlyUnchecked) {
            params.set('onlyUnchecked', '1');
        }
        if (Array.isArray(options?.excludeIds) && options!.excludeIds.length > 0) {
            params.set('excludeIds', options!.excludeIds.slice(-300).join(','));
        }
        const resp = await fetch(`${baseUrl}/api/sync/products/availability-queue?${params.toString()}`, {
            method: 'GET',
            headers: this._authHeaders(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Không lấy được danh sách kiểm tra (HTTP ${resp.status})`);
        }
        return {
            items: Array.isArray(data.items) ? data.items : [],
            pendingCount: Number(data.pendingCount) || 0,
            summary: data.summary || { total: 0, active: 0, discontinued: 0, soldOut: 0, unchecked: 0 },
        };
    }

    async updateProductsAvailabilityBatch(
        items: Array<{ id: string; status: 'active' | 'discontinued' | 'sold_out' | 'unknown'; note?: string }>
    ): Promise<{ updatedCount: number; skippedUnknown: number; summary: StorefrontAvailabilitySummary }> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/products/availability`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ platform: 'shopee', items }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
            throw new Error(data?.error || `Cập nhật trạng thái sản phẩm thất bại (HTTP ${resp.status})`);
        }
        return {
            updatedCount: Number(data.updatedCount) || 0,
            skippedUnknown: Number(data.skippedUnknown) || 0,
            summary: data.summary || { total: 0, active: 0, discontinued: 0, soldOut: 0, unchecked: 0 },
        };
    }

    stopShopeeAvailabilityCheck(): void {
        this._availabilityCancelRequested = true;
    }

    async runShopeeAvailabilityCheck(options?: {
        batchSize?: number;
        staleHours?: number;
        delayMs?: number;
        maxItems?: number;
        onProgress?: (progress: StorefrontAvailabilityCheckProgress) => void;
    }): Promise<StorefrontAvailabilityCheckProgress> {
        if (this._availabilityChecking) {
            return {
                running: true,
                checked: 0,
                active: 0,
                discontinued: 0,
                soldOut: 0,
                skippedUnknown: 0,
                pendingRemaining: 0,
                blocked: false,
                blockedKind: '',
                message: 'Tiến trình kiểm tra tồn kho ngầm đang chạy.',
                summary: null,
            };
        }

        const electron: any = (window as any).electron;
        if (!electron?.checkShopeeProductsAvailability && !electron?.invoke) {
            throw new Error('Tính năng kiểm tra trực tiếp Shopee cần chạy trên ứng dụng desktop AI.Type.');
        }

        const { baseUrl } = this.getConfig();
        const batchSize = Math.min(30, Math.max(5, options?.batchSize || 15));
        const staleHours = options?.staleHours !== undefined ? options.staleHours : 168;
        const delayMs = Math.max(500, Math.min(10000, options?.delayMs || 1200));
        const maxItems = Math.max(batchSize, options?.maxItems || 300);
        const affCfg = getSettings()?.affiliate || {};

        this._availabilityChecking = true;
        this._availabilityCancelRequested = false;

        const state: StorefrontAvailabilityCheckProgress = {
            running: true,
            checked: 0,
            active: 0,
            discontinued: 0,
            soldOut: 0,
            skippedUnknown: 0,
            pendingRemaining: 0,
            blocked: false,
            blockedKind: '',
            message: 'Đang lấy danh sách sản phẩm ưu tiên cần kiểm tra...',
            summary: null,
        };
        const excludeIds: string[] = [];

        const emit = (msg?: string) => {
            if (msg !== undefined) state.message = msg;
            options?.onProgress?.({ ...state });
        };

        try {
            return await this._taskRegistry.runTask(
                {
                    id: 'shopee-availability-check',
                    order: 65,
                    title: 'Kiểm tra ngầm Shopee',
                    subtitle: `Đích: ${this.extractDomainHost(baseUrl)}`,
                    initialMessage: state.message,
                    progressTone: 'sky',
                    resourceKeys: [`shopee-availability:${this.extractDomainHost(baseUrl)}`],
                    onCancel: () => this.stopShopeeAvailabilityCheck(),
                },
                async (ctx) => {
                    while (!this._availabilityCancelRequested && state.checked < maxItems) {
                        const queue = await this.fetchShopeeAvailabilityQueue({
                            limit: Math.min(batchSize, maxItems - state.checked),
                            staleHours,
                            excludeIds,
                        });
                        state.summary = queue.summary;
                        state.pendingRemaining = queue.pendingCount;

                        if (!queue.items.length) {
                            break;
                        }

                        emit(`Đang hỏi Shopee ${queue.items.length} sản phẩm (ưu tiên lượt click cao)...`);
                        const ipcPayload = {
                            items: queue.items.map((it) => ({
                                id: it.id,
                                shop_id: it.shop_id,
                                item_id: it.item_id,
                                product_link: it.product_link,
                            })),
                            appId: String(affCfg.shopeeAppId || '').trim(),
                            secret: String(affCfg.shopeeSecret || '').trim(),
                            cookie: String(affCfg.shopeeCookie || '').trim(),
                            delayMs,
                        };
                        const checkRes = electron.checkShopeeProductsAvailability
                            ? await electron.checkShopeeProductsAvailability(ipcPayload)
                            : await electron.invoke('check-shopee-products-availability', ipcPayload);

                        const results = Array.isArray(checkRes?.results) ? checkRes.results : [];
                        const confirmed: Array<{ id: string; status: 'active' | 'discontinued' | 'sold_out'; note?: string }> = [];

                        for (const r of results) {
                            if (!r?.id) continue;
                            state.checked++;
                            if (r.status === 'active') {
                                state.active++;
                                confirmed.push({ id: r.id, status: 'active', note: r.note || '' });
                            } else if (r.status === 'discontinued') {
                                state.discontinued++;
                                confirmed.push({ id: r.id, status: 'discontinued', note: r.note || '' });
                            } else if (r.status === 'sold_out') {
                                state.soldOut++;
                                confirmed.push({ id: r.id, status: 'sold_out', note: r.note || '' });
                            } else {
                                state.skippedUnknown++;
                                excludeIds.push(r.id);
                            }
                        }

                        if (confirmed.length > 0) {
                            const updated = await this.updateProductsAvailabilityBatch(confirmed);
                            state.summary = updated.summary;
                        }

                        if (checkRes?.blocked) {
                            state.blocked = true;
                            state.blockedKind = checkRes.blockedKind || 'rate_limit';
                            const reasonText =
                                state.blockedKind === 'captcha'
                                    ? 'Shopee yêu cầu xác minh captcha'
                                    : state.blockedKind === 'auth'
                                      ? 'Phiên đăng nhập Shopee hết hạn'
                                      : 'Shopee tạm giới hạn tần suất (429)';
                            emit(`Tạm dừng an toàn: ${reasonText}. Đã giữ nguyên trạng thái các sản phẩm chưa xác minh.`);
                            ctx.setProgress(
                                null,
                                state.message,
                                [
                                    { label: 'Còn bán', value: state.active },
                                    { label: 'Ngừng bán', value: state.discontinued },
                                    { label: 'Tạm hết', value: state.soldOut },
                                    { label: 'Bỏ qua', value: state.skippedUnknown },
                                ],
                            );
                            break;
                        }

                        const pct = Math.min(100, Math.round((state.checked / maxItems) * 100));
                        emit(
                            `Đã kiểm tra ${state.checked} SP (còn bán: ${state.active}, ngừng bán: ${state.discontinued}, tạm hết: ${state.soldOut}, bỏ qua: ${state.skippedUnknown}).`
                        );
                        ctx.setProgress(
                            pct,
                            state.message,
                            [
                                { label: 'Còn bán', value: state.active },
                                { label: 'Ngừng bán', value: state.discontinued },
                                { label: 'Tạm hết', value: state.soldOut },
                                { label: 'Bỏ qua', value: state.skippedUnknown },
                            ],
                        );
                    }

                    state.running = false;
                    if (!state.blocked) {
                        if (this._availabilityCancelRequested) {
                            emit(
                                `Đã dừng. Kết quả phiên này: còn bán ${state.active}, ngừng bán ${state.discontinued}, tạm hết ${state.soldOut}, bỏ qua ${state.skippedUnknown}.`
                            );
                        } else if (state.checked === 0) {
                            emit('Không còn sản phẩm Shopee nào đến lượt kiểm tra.');
                        } else {
                            emit(
                                `Hoàn tất lượt kiểm tra ${state.checked} SP: còn bán ${state.active}, ngừng bán ${state.discontinued}, tạm hết ${state.soldOut}, bỏ qua ${state.skippedUnknown}.`
                            );
                        }
                    }
                    ctx.setProgress(
                        state.blocked ? null : 100,
                        state.message,
                        [
                            { label: 'Còn bán', value: state.active },
                            { label: 'Ngừng bán', value: state.discontinued },
                            { label: 'Tạm hết', value: state.soldOut },
                            { label: 'Bỏ qua', value: state.skippedUnknown },
                        ],
                    );
                    return { ...state };
                },
            );
        } finally {
            this._availabilityChecking = false;
            this._availabilityCancelRequested = false;
        }
    }
}
