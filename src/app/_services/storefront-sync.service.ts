import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { resolveShopeeCategoryName, ShopeeOfferItem } from 'app/_services/shopee-offers.service';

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

const DEFAULT_BASE_URL = 'https://s.type.vn';
const DEFAULT_SYNC_KEY = 'stype_sync_2026_aff_scene_8f4c2a9b1e7d';
const CONFIG_STORAGE_KEY = 'ai_type_storefront_sync_config_v1';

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

    get currentStatus(): StorefrontSyncStatus {
        return this._status$.value;
    }

    getConfig(): StorefrontSyncConfig {
        try {
            const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                return {
                    baseUrl: this._normalizeBaseUrl(parsed?.baseUrl || DEFAULT_BASE_URL),
                    syncKey: String(parsed?.syncKey || DEFAULT_SYNC_KEY).trim(),
                };
            }
        } catch (_) {}
        return {
            baseUrl: DEFAULT_BASE_URL,
            syncKey: DEFAULT_SYNC_KEY,
        };
    }

    saveConfig(baseUrl: string, syncKey: string): StorefrontSyncConfig {
        const cfg: StorefrontSyncConfig = {
            baseUrl: this._normalizeBaseUrl(baseUrl || DEFAULT_BASE_URL),
            syncKey: String(syncKey || DEFAULT_SYNC_KEY).trim(),
        };
        try {
            localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
        } catch (_) {}
        return cfg;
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
                shopName: data?.shopName || 's.type.vn',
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

    async syncProducts(
        items: ShopeeOfferItem[],
        platformHint: StorefrontPlatform,
        ownerUsername = 'admin',
        onProgress?: (done: number, total: number) => void
    ): Promise<{ syncedCount: number; items: Array<{ id: string; slug: string; url: string }> }> {
        if (!Array.isArray(items) || items.length === 0) {
            return { syncedCount: 0, items: [] };
        }
        const { baseUrl } = this.getConfig();
        const normalized = items
            .filter((it) => it && String(it.product_name || '').trim())
            .map((it) => this.normalizeOfferForSync(it, platformHint, ownerUsername));

        const batchSize = 50;
        let syncedCount = 0;
        const allReturned: Array<{ id: string; slug: string; url: string }> = [];

        for (let i = 0; i < normalized.length; i += batchSize) {
            const batch = normalized.slice(i, i + batchSize);
            const resp = await fetch(`${baseUrl}/api/sync/products`, {
                method: 'POST',
                headers: this._authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({
                    owner_username: ownerUsername,
                    products: batch,
                }),
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data?.success) {
                throw new Error(data?.error || `Đồng bộ thất bại (HTTP ${resp.status})`);
            }
            syncedCount += Number(data.syncedCount) || batch.length;
            if (Array.isArray(data.items)) {
                allReturned.push(...data.items);
            }
            if (onProgress) {
                onProgress(Math.min(normalized.length, i + batch.length), normalized.length);
            }
        }

        await this.refreshStatus();
        return { syncedCount, items: allReturned };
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
}
