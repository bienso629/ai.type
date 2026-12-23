import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { getSettings, saveSettingsPartial } from 'app/_services/user-settings.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserService } from 'app/core/user/user.service';
import { AuthUtils } from 'app/core/auth/auth.utils';

export type Share3dVisibility = 'public' | 'unlisted';

export interface Share3dConfig {
    baseUrl: string;
}

export interface Share3dSyncedMeta {
    id: string;
    slug: string;
    title: string;
    visibility: Share3dVisibility;
    url: string;
    embedUrl: string;
    viewCount?: number;
    likeCount?: number;
    updatedAt?: string;
}

export interface Share3dStatus {
    connected: boolean;
    publicUrl: string;
    maxUploadMb: number;
    maxSceneMb: number;
    syncedMap: Record<string, Share3dSyncedMeta>;
    lastCheckedAt: number;
}

const DEFAULT_BASE_URL = 'https://3d.type.vn';
const CONFIG_STORAGE_KEY = 'ai_type_share3d_config_v1';
const MAP_STORAGE_KEY = 'ai_type_share3d_synced_v1';

const INITIAL_STATUS: Share3dStatus = {
    connected: false,
    publicUrl: DEFAULT_BASE_URL,
    maxUploadMb: 100,
    maxSceneMb: 250,
    syncedMap: {},
    lastCheckedAt: 0,
};

@Injectable({
    providedIn: 'root',
})
export class Share3dSyncService {
    private _status$ = new BehaviorSubject<Share3dStatus>({
        ...INITIAL_STATUS,
        syncedMap: this._loadLocalSyncedMap(),
    });
    readonly status$ = this._status$.asObservable();

    constructor(
        private _multiAccountService: MultiAccountService,
        private _userService: UserService,
    ) {}

    get currentStatus(): Share3dStatus {
        return this._status$.value;
    }

    private _normalizeBaseUrl(raw?: string): string {
        const clean = String(raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
        if (!clean) return DEFAULT_BASE_URL;
        if (/^https?:\/\//i.test(clean)) return clean;
        return `https://${clean}`;
    }

    private _loadLocalSyncedMap(): Record<string, Share3dSyncedMeta> {
        try {
            const raw = localStorage.getItem(MAP_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') return parsed;
            }
        } catch (_) {}
        return {};
    }

    private _saveLocalSyncedMap(map: Record<string, Share3dSyncedMeta>): void {
        try {
            localStorage.setItem(MAP_STORAGE_KEY, JSON.stringify(map || {}));
        } catch (_) {}
    }

    private _extractAppToken(raw: any): string {
        if (!raw) return '';
        try {
            if (typeof raw === 'object') {
                const tok = raw?.user?.appToken || raw?.appToken;
                return typeof tok === 'string' ? tok.trim() : '';
            }
            if (typeof raw === 'string') {
                const clean = raw.trim();
                if (!clean) return '';
                if (clean.split('.').length === 3) {
                    const decoded = AuthUtils._getActiveInfo(clean);
                    const tok = decoded?.user?.appToken || decoded?.appToken;
                    return typeof tok === 'string' ? tok.trim() : '';
                }
                if (clean.startsWith('{')) {
                    const parsed = JSON.parse(clean);
                    const tok = parsed?.user?.appToken || parsed?.appToken;
                    return typeof tok === 'string' ? tok.trim() : '';
                }
            }
        } catch (_) {}
        return '';
    }

    getAppToken(): string {
        try {
            const tok = this._extractAppToken(this._multiAccountService?.getItem?.('active_info'));
            if (tok) return tok;
        } catch (_) {}

        try {
            const accId = this._multiAccountService?.currentAccountId || localStorage.getItem('ai_type_active_account_id');
            if (accId) {
                const tok = this._extractAppToken(localStorage.getItem(`ai_type_active_info_${accId}`));
                if (tok) return tok;
            }
        } catch (_) {}

        try {
            const userTok = (this._userService?.user as any)?.appToken;
            if (typeof userTok === 'string' && userTok.trim()) return userTok.trim();
        } catch (_) {}

        return '';
    }

    getConfig(): Share3dConfig {
        try {
            const settingsCfg = getSettings()?.share3dConfig;
            if (settingsCfg && typeof settingsCfg === 'object' && settingsCfg.baseUrl) {
                return {
                    baseUrl: this._normalizeBaseUrl(settingsCfg.baseUrl),
                };
            }
        } catch (_) {}

        try {
            const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                return {
                    baseUrl: this._normalizeBaseUrl(parsed?.baseUrl || DEFAULT_BASE_URL),
                };
            }
        } catch (_) {}

        return {
            baseUrl: DEFAULT_BASE_URL,
        };
    }

    saveConfig(baseUrl: string, username?: string): Share3dConfig {
        const cfg: Share3dConfig = {
            baseUrl: this._normalizeBaseUrl(baseUrl || DEFAULT_BASE_URL),
        };
        try {
            localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
        } catch (_) {}
        saveSettingsPartial({ share3dConfig: cfg }, username);
        this._status$.next({
            ...this._status$.value,
            publicUrl: cfg.baseUrl,
        });
        return cfg;
    }

    isSceneShared(sceneId: string): boolean {
        if (!sceneId) return false;
        return Boolean(this._status$.value.syncedMap[sceneId]);
    }

    getSceneMeta(sceneId: string): Share3dSyncedMeta | null {
        if (!sceneId) return null;
        return this._status$.value.syncedMap[sceneId] || null;
    }

    getSceneUrl(sceneId: string): string | null {
        return this.getSceneMeta(sceneId)?.url || null;
    }

    private _authHeaders(extra?: Record<string, string>): Record<string, string> {
        const appToken = this.getAppToken();
        const headers: Record<string, string> = { ...(extra || {}) };
        if (appToken) {
            headers['X-App-Token'] = appToken;
        }
        return headers;
    }

    async refreshStatus(): Promise<Share3dStatus> {
        const { baseUrl } = this.getConfig();
        if (!this.getAppToken()) {
            const next: Share3dStatus = {
                ...this._status$.value,
                connected: false,
                publicUrl: baseUrl,
                lastCheckedAt: Date.now(),
            };
            this._status$.next(next);
            return next;
        }
        try {
            const resp = await fetch(`${baseUrl}/api/sync/status`, {
                method: 'GET',
                headers: this._authHeaders(),
            });
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status}`);
            }
            const json = await resp.json();
            const map: Record<string, Share3dSyncedMeta> = {};
            if (Array.isArray(json?.scenes)) {
                for (const s of json.scenes) {
                    if (!s?.id || !s?.slug) continue;
                    map[s.id] = {
                        id: s.id,
                        slug: s.slug,
                        title: s.title || '',
                        visibility: s.visibility === 'unlisted' ? 'unlisted' : 'public',
                        url: s.url || `${baseUrl}/s/${s.slug}`,
                        embedUrl: `${baseUrl}/embed/${s.slug}`,
                        viewCount: Number(s.view_count) || 0,
                        likeCount: Number(s.like_count) || 0,
                        updatedAt: s.updated_at || '',
                    };
                }
            }
            this._saveLocalSyncedMap(map);
            const next: Share3dStatus = {
                connected: true,
                publicUrl: json?.publicUrl || baseUrl,
                maxUploadMb: Number(json?.maxUploadMb) || 100,
                maxSceneMb: Number(json?.maxSceneMb) || 250,
                syncedMap: map,
                lastCheckedAt: Date.now(),
            };
            this._status$.next(next);
            return next;
        } catch (_) {
            const next: Share3dStatus = {
                ...this._status$.value,
                connected: false,
                publicUrl: baseUrl,
                lastCheckedAt: Date.now(),
            };
            this._status$.next(next);
            return next;
        }
    }

    base64ToBytes(base64OrDataUrl: string): { bytes: Uint8Array; mimeType: string } {
        let rawB64 = String(base64OrDataUrl || '').trim();
        let mimeType = 'application/octet-stream';
        const match = rawB64.match(/^data:([^;]+);base64,(.+)$/s);
        if (match) {
            mimeType = match[1];
            rawB64 = match[2];
        }
        const binaryStr = atob(rawB64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
        }
        return { bytes, mimeType };
    }

    async computeSha1Hex(bytes: Uint8Array): Promise<string> {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const digest = await crypto.subtle.digest('SHA-1', copy.buffer);
        const arr = new Uint8Array(digest);
        let hex = '';
        for (let i = 0; i < arr.length; i++) {
            hex += arr[i].toString(16).padStart(2, '0');
        }
        return hex;
    }

    async checkExistingAssets(hashes: string[]): Promise<Record<string, { sha1: string; url: string; path: string; size: number }>> {
        if (!hashes || hashes.length === 0) return {};
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/check-assets`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ hashes }),
        });
        if (!resp.ok) {
            return {};
        }
        const json = await resp.json();
        return json?.existing && typeof json.existing === 'object' ? json.existing : {};
    }

    async uploadBinaryStream(
        bytes: Uint8Array,
        filename: string,
        mimeType: string,
        folder: 'assets' | 'scenes' = 'assets',
    ): Promise<{ url: string; path: string; sha1: string; size: number; deduped: boolean }> {
        const { baseUrl } = this.getConfig();
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const resp = await fetch(`${baseUrl}/api/sync/upload-stream`, {
            method: 'POST',
            headers: this._authHeaders({
                'Content-Type': mimeType || 'application/octet-stream',
                'X-Upload-Folder': folder,
                'X-File-Name': encodeURIComponent(filename || 'file'),
            }),
            body: copy,
        });
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json?.success || !json?.url) {
            throw new Error(json?.error || `Tải tệp lên 3d.type.vn thất bại (HTTP ${resp.status}).`);
        }
        return {
            url: json.url,
            path: json.path,
            sha1: json.sha1,
            size: Number(json.size) || bytes.byteLength,
            deduped: Boolean(json.deduped),
        };
    }

    async uploadBase64Media(
        base64OrDataUrl: string,
        filename: string,
        fallbackMime: string,
        folder: 'assets' | 'scenes' = 'scenes',
    ): Promise<{ url: string; size: number }> {
        const { bytes, mimeType } = this.base64ToBytes(base64OrDataUrl);
        if (!bytes.byteLength) {
            throw new Error('Dữ liệu tệp trống.');
        }
        const finalMime = mimeType !== 'application/octet-stream' ? mimeType : fallbackMime;
        const res = await this.uploadBinaryStream(bytes, filename, finalMime, folder);
        return { url: res.url, size: res.size };
    }

    async publishScene(payload: {
        id: string;
        title: string;
        description?: string;
        visibility: Share3dVisibility;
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
        scene_data: any;
        prop_count?: number;
        total_size?: number;
    }): Promise<{ url: string; embedUrl: string; scene: Share3dSyncedMeta }> {
        if (!this.getAppToken()) {
            throw new Error('Không tìm thấy appToken bản quyền. Vui lòng kích hoạt tài khoản AI.Type trước khi chia sẻ.');
        }
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/scenes`, {
            method: 'POST',
            headers: this._authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ scene: payload }),
        });
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json?.success || !json?.url) {
            throw new Error(json?.error || `Xuất bản scene lên 3d.type.vn thất bại (HTTP ${resp.status}).`);
        }

        const meta: Share3dSyncedMeta = {
            id: json.scene.id,
            slug: json.scene.slug,
            title: json.scene.title,
            visibility: json.scene.visibility === 'unlisted' ? 'unlisted' : 'public',
            url: json.url,
            embedUrl: json.embedUrl || `${baseUrl}/embed/${json.scene.slug}`,
            viewCount: Number(json.scene.view_count) || 0,
            likeCount: Number(json.scene.like_count) || 0,
            updatedAt: json.scene.updated_at || new Date().toISOString(),
        };

        const nextMap = { ...this._status$.value.syncedMap, [meta.id]: meta };
        this._saveLocalSyncedMap(nextMap);
        this._status$.next({
            ...this._status$.value,
            connected: true,
            syncedMap: nextMap,
        });

        return { url: meta.url, embedUrl: meta.embedUrl, scene: meta };
    }

    async deleteScene(sceneId: string): Promise<boolean> {
        const { baseUrl } = this.getConfig();
        const resp = await fetch(`${baseUrl}/api/sync/scenes/${encodeURIComponent(sceneId)}`, {
            method: 'DELETE',
            headers: this._authHeaders(),
        });
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json?.success) {
            throw new Error(json?.error || `Gỡ chia sẻ thất bại (HTTP ${resp.status}).`);
        }
        const nextMap = { ...this._status$.value.syncedMap };
        delete nextMap[sceneId];
        this._saveLocalSyncedMap(nextMap);
        this._status$.next({
            ...this._status$.value,
            syncedMap: nextMap,
        });
        return true;
    }
}
