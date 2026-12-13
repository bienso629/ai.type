import { Injectable, computed, signal } from '@angular/core';
import {
    GoogleGenAI,
    type GenerateContentParameters,
    type GenerateContentResponse,
} from '@google/genai';
import {
    getModelverseConfig,
    getTextModelConfig,
    isMagi2Model,
    TextModelConfig
} from './modelverse.config';
import { resolveVideoModelHandler } from './video-models/video-model.registry';
import { VideoGenerationBuildContext } from './video-models/video-model.types';
import { ToastrService } from 'ngx-toastr';
import { PdfTextService } from './_services/pdf-text.service';
import { UserService } from './core/user/user.service';

type Scope = string | number;

import { getSettings } from './_services/user-settings.service';

@Injectable({ providedIn: 'root' })
export class GenaiService {
    // --- State management ---
    private _active = signal(0);
    readonly isLoading = computed(() => this._active() > 0);
    private _scopes = signal<Record<string, number>>({});

    private _aiInstance?: GoogleGenAI;
    private _currentKey: string = '';

    private _umodelverseUrl: string = '';
    private _umodelverseKey: string = '';
    private _umodelverseChatModel: string = '';
    private _umodelverseImageModel: string = '';
    public _umodelverseVideoModel: string = '';
    // Model van ban nguoi dung cau hinh rieng cho Gemini AI Studio (mien phi)
    private _geminiTextModel: string = '';
    private _enableUmodelverse: boolean = false;
    private _lastUmodelverseVideoUrl: string = '';

    private static readonly VOLCE_ASSET_CACHE_KEY = 'ai_type_volce_asset_cache_v1';
    private static _volceAssetGroupCache: Record<string, string> = {};
    private static _volceLivenessAssetUris = new Set<string>();
    private static _volcePreferLivenessKeys = new Set<string>();
    private static _volceAssetUrlCache: Record<string, string> | null = null;
    private static _volceGroupInFlight = new Map<string, Promise<string>>();
    private static _volceAssetInFlight = new Map<string, Promise<string>>();
    private static _cdnUploadCache = new Map<string, string>();
    private static _cdnUploadInFlight = new Map<string, Promise<string | null>>();
    private static _lastCdnUploadStartMs = 0;
    private static _modelsListCache = new Map<string, { ids: string[]; expiresAt: number }>();
    private static _modelsListInFlight = new Map<string, Promise<string[]>>();
    private static _lastVideoTaskSubmitMs = 0;
    private static _downloadUrlBase64Available = true;

    private _activeLocalCliRequestId?: string;
    private _latestUser: any = null;
    public lastUsedProvider: string = '';

    private _getActiveUser(): any {
        if (this._userService.user) return this._userService.user;
        if (this._latestUser) return this._latestUser;
        try {
            const raw = localStorage.getItem('user');
            if (raw && raw !== 'undefined') return JSON.parse(raw);
        } catch (_) {}
        return null;
    }

    public cancelLocalAgent() {
        const reqId = this._activeLocalCliRequestId;
        this._activeLocalCliRequestId = undefined;

        if ((window as any).electronAPI && (window as any).electronAPI.cancelLocalCliAgent) {
            (window as any).electronAPI.cancelLocalCliAgent(reqId || undefined).catch(() => {});
        }
    }

    public aiAgentCustomInstructions: string | null = null;
    public updateAiAgentContext(instructions: string | null) {
        this.aiAgentCustomInstructions = instructions;
    }

    constructor(
        private toastr: ToastrService,
        private _pdfTextService: PdfTextService,
        private _userService: UserService
    ) {
        this._userService.user$.subscribe((u) => {
            this._latestUser = u;
        });
    }

    /**
     * Upload ảnh base64 lên CDN (cdn1.type.vn) và trả về URL HTTPS.
     * CDN server chạy ở localhost:3333, endpoint POST /upload, field name 'files'.
     * Dùng cho Kling API vì UModelverse proxy không hỗ trợ ConvertImageRequest.
     */
    public async uploadBase64ToCdn(base64Data: string, filename?: string, folder?: string): Promise<string | null> {
        let mimeType = 'image/jpeg';
        let rawBase64 = base64Data || '';
        if (rawBase64.startsWith('data:')) {
            const match = rawBase64.match(/^data:([a-zA-Z0-9]+\/[^;]+);base64,/);
            if (match) mimeType = match[1];
            rawBase64 = rawBase64.split(',')[1] || '';
        }
        if (!rawBase64) return null;

        const cacheKey = `${folder || ''}|${mimeType}|${rawBase64.length}|${GenaiService.computeVolceSourceHash(rawBase64)}`;
        const cachedCdnUrl = GenaiService._cdnUploadCache.get(cacheKey);
        if (cachedCdnUrl) {
            return cachedCdnUrl;
        }
        const inFlightUpload = GenaiService._cdnUploadInFlight.get(cacheKey);
        if (inFlightUpload) {
            return inFlightUpload;
        }

        const uploadPromise = (async (): Promise<string | null> => {
            try {
                const dataUri = `data:${mimeType};base64,${rawBase64}`;
                const fileResp = await fetch(dataUri);
                const blob = await fileResp.blob();

                // Tạo File + FormData
                let ext = 'jpg';
                if (mimeType.includes('png')) ext = 'png';
                else if (mimeType.includes('wav')) ext = 'wav';
                else if (mimeType.includes('mpeg') || mimeType.includes('mp3')) ext = 'mp3';
                else if (mimeType.includes('ogg')) ext = 'ogg';
                else if (mimeType.includes('m4a') || mimeType.includes('aac') || mimeType.startsWith('audio/mp4')) ext = 'm4a';
                else if (mimeType.includes('mp4')) ext = 'mp4';
                else if (mimeType.includes('webm')) ext = 'webm';
                else if (mimeType.includes('quicktime')) ext = 'mov';

                // Giãn tối thiểu 35ms giữa hai lượt upload song song để tránh trùng timestamp Date.now() phía CDN server
                const nowMs = Date.now();
                const scheduledMs = Math.max(nowMs, GenaiService._lastCdnUploadStartMs + 35);
                GenaiService._lastCdnUploadStartMs = scheduledMs;
                const delayMs = scheduledMs - nowMs;
                if (delayMs > 0) {
                    await new Promise((r) => setTimeout(r, delayMs));
                }

                const randSuffix = Math.random().toString(36).slice(2, 7);
                const fname = filename || `kling_upload_${Date.now()}_${randSuffix}.${ext}`;
                const isImageMime = mimeType.startsWith('image/');

                let resolvedUrl: string | null = null;

                // Máy chủ cdn1.type.vn/upload chỉ chấp nhận định dạng ảnh (image/*).
                // Với tệp âm thanh (.wav / .mp3) hoặc video (.mp4), định tuyến thẳng sang kênh HTTPS tạm thời để không gây lỗi HTTP 500.
                if (!isImageMime) {
                    const electronWin = typeof window !== 'undefined' ? (window as any) : null;
                    if (electronWin?.electron?.uploadTempMedia) {
                        try {
                            const ipcUp = await electronWin.electron.uploadTempMedia({
                                base64: rawBase64,
                                mimeType,
                                filename: fname
                            });
                            if (ipcUp?.success && ipcUp.url) {
                                resolvedUrl = String(ipcUp.url);
                                console.log(`[TempMedia Upload] Thành công qua Electron IPC! URL: ${resolvedUrl}`);
                            }
                        } catch (ipcUpErr) {
                            console.warn('[TempMedia Upload] Lỗi qua Electron IPC:', ipcUpErr);
                        }
                    }

                    // Dự phòng cho trình duyệt Web không qua Electron
                    if (!resolvedUrl) {
                        try {
                            const webFd = new FormData();
                            webFd.append('files[]', new File([blob], fname, { type: mimeType }));
                            const webResp = await fetch('https://uguu.se/upload', {
                                method: 'POST',
                                body: webFd
                            });
                            if (webResp.ok) {
                                const webJson = await webResp.json();
                                const webUrl = webJson?.files?.[0]?.url;
                                if (webUrl && String(webUrl).startsWith('https://')) {
                                    resolvedUrl = String(webUrl);
                                    console.log(`[TempMedia Upload] Thành công qua Web! URL: ${resolvedUrl}`);
                                }
                            }
                        } catch (webUpErr) {
                            console.warn('[TempMedia Upload] Không thể tải media qua Web:', webUpErr);
                        }
                    }
                } else {
                    const file = new File([blob], fname, { type: mimeType });
                    const formData = new FormData();
                    formData.append('files', file); // CDN server dùng multer.array('files')
                    if (folder) {
                        formData.append('folder', folder);
                    }

                    // Upload ảnh lên CDN server (cdn1.type.vn)
                    const uploadUrl = 'https://cdn1.type.vn/upload';
                    console.log(`[CDN Upload] Uploading ${fname} (${Math.round(rawBase64.length / 1024)}KB) to ${uploadUrl}...`);

                    const response = await fetch(uploadUrl, {
                        method: 'POST',
                        headers: {
                            'x-api-key': 'type-vn-secret-key-2026-yenai-dep-trai'
                        },
                        body: formData
                    });

                    if (!response.ok) {
                        console.error(`[CDN Upload] HTTP ${response.status}: ${await response.text()}`);
                        return null;
                    }

                    const result = await response.json();

                    // Server trả về { url: "origin/public/filename", filename: "timestamp.ext" }
                    if (result?.filename) {
                        resolvedUrl = `https://cdn1.type.vn/public/${result.filename}`;
                        console.log(`[CDN Upload] Thành công! URL: ${resolvedUrl}`);
                    } else if (result?.url) {
                        // Fallback: nếu server trả url trực tiếp, thay origin bằng domain CDN thật
                        resolvedUrl = result.url.replace(/^https?:\/\/[^\/]+/, 'https://cdn1.type.vn');
                        console.log(`[CDN Upload] Thành công (fallback)! URL: ${resolvedUrl}`);
                    } else {
                        console.warn('[CDN Upload] Không tìm thấy filename/url trong response:', result);
                    }
                }

                if (resolvedUrl) {
                    if (GenaiService._cdnUploadCache.size >= 250) {
                        const oldestKey = GenaiService._cdnUploadCache.keys().next().value;
                        if (oldestKey) GenaiService._cdnUploadCache.delete(oldestKey);
                    }
                    GenaiService._cdnUploadCache.set(cacheKey, resolvedUrl);
                }
                return resolvedUrl;
            } catch (err) {
                console.error('[CDN Upload] Lỗi upload:', err);
                return null;
            }
        })();

        GenaiService._cdnUploadInFlight.set(cacheKey, uploadPromise);
        try {
            return await uploadPromise;
        } finally {
            GenaiService._cdnUploadInFlight.delete(cacheKey);
        }
    }

    private static getVolceAssetUrlCache(): Record<string, string> {
        if (GenaiService._volceAssetUrlCache) {
            return GenaiService._volceAssetUrlCache;
        }
        GenaiService._volceAssetUrlCache = {};
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(GenaiService.VOLCE_ASSET_CACHE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        GenaiService._volceAssetUrlCache = parsed;
                    }
                }
            }
        } catch {
            GenaiService._volceAssetUrlCache = {};
        }
        return GenaiService._volceAssetUrlCache!;
    }

    private static saveVolceAssetUrlCache(): void {
        try {
            if (typeof localStorage !== 'undefined' && GenaiService._volceAssetUrlCache) {
                const entries = Object.entries(GenaiService._volceAssetUrlCache);
                const trimmed = entries.length > 300 ? Object.fromEntries(entries.slice(entries.length - 300)) : GenaiService._volceAssetUrlCache;
                GenaiService._volceAssetUrlCache = trimmed;
                localStorage.setItem(GenaiService.VOLCE_ASSET_CACHE_KEY, JSON.stringify(trimmed));
            }
        } catch {
            // Ignore storage quota errors
        }
    }

    private static computeKeyFingerprint(apiKey: string): string {
        const s = String(apiKey || 'anon').trim();
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16).padStart(8, '0');
    }

    private static computeVolceSourceHash(source: string): string {
        const s = String(source || '');
        const len = s.length;
        let h1 = 2166136261 ^ len;
        let h2 = 16777619 ^ (len >>> 1);
        const step = Math.max(1, Math.floor(len / 512));
        for (let i = 0; i < len; i += step) {
            const c = s.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 16777619);
            h2 ^= (c + (i & 255));
            h2 = Math.imul(h2, 2246822507);
        }
        const tailStart = Math.max(0, len - 128);
        for (let i = tailStart; i < len; i++) {
            const c = s.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 16777619);
            h2 ^= c;
            h2 = Math.imul(h2, 3266489909);
        }
        return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    }

    /**
     * Đảm bảo ảnh thỏa mãn ràng buộc Volcengine Asset Library (docs/ByteDance:
     * width & height thuộc khoảng mở (300, 6000) px, tỷ lệ width/height thuộc (0.4, 2.5), URL công khai HTTPS).
     */
    private async ensureVolceCompatibleImageUrl(imageSource: string, hash: string): Promise<string> {
        if (!imageSource || imageSource.startsWith('asset://')) {
            return imageSource;
        }

        let loadableDataUri = '';
        if (imageSource.startsWith('data:')) {
            loadableDataUri = imageSource;
        } else if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
            try {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
                const resp = await fetch(imageSource, ctrl ? { signal: ctrl.signal } : undefined);
                if (timer) clearTimeout(timer);
                if (resp.ok) {
                    const blob = await resp.blob();
                    loadableDataUri = await new Promise<string>((resolve) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
                        reader.onerror = () => resolve('');
                        reader.readAsDataURL(blob);
                    });
                }
            } catch {
                // Nếu CORS chặn fetch, dùng trực tiếp URL HTTPS gốc bên dưới
            }
        } else {
            loadableDataUri = `data:image/png;base64,${imageSource}`;
        }

        if (loadableDataUri && typeof document !== 'undefined' && typeof Image !== 'undefined') {
            const imgEl = await new Promise<HTMLImageElement | null>((resolve) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => resolve(null);
                img.src = loadableDataUri;
            });

            if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                const origW = imgEl.naturalWidth;
                const origH = imgEl.naturalHeight;
                const origRatio = origW / origH;
                const needsNormalize =
                    origW < 320 ||
                    origH < 320 ||
                    origW > 4096 ||
                    origH > 4096 ||
                    origRatio <= 0.42 ||
                    origRatio >= 2.45;

                if (!needsNormalize) {
                    if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
                        return imageSource;
                    }
                    const uploaded = await this.uploadBase64ToCdn(loadableDataUri, `volce_img_${hash}.png`);
                    if (!uploaded) {
                        throw new Error('Không thể tải ảnh lên CDN để đăng ký Volcengine Asset.');
                    }
                    return uploaded;
                }

                let drawW = origW;
                let drawH = origH;
                const minSide = Math.min(drawW, drawH);
                if (minSide < 320) {
                    const up = 320 / minSide;
                    drawW = Math.round(drawW * up);
                    drawH = Math.round(drawH * up);
                }
                const maxSide = Math.max(drawW, drawH);
                if (maxSide > 4096) {
                    const down = 4096 / maxSide;
                    drawW = Math.round(drawW * down);
                    drawH = Math.round(drawH * down);
                }

                let canvasW = drawW;
                let canvasH = drawH;
                const curRatio = canvasW / canvasH;
                if (curRatio < 0.45) {
                    canvasW = Math.ceil(canvasH * 0.48);
                } else if (curRatio > 2.4) {
                    canvasH = Math.ceil(canvasW / 2.35);
                }

                const canvas = document.createElement('canvas');
                canvas.width = canvasW;
                canvas.height = canvasH;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.fillStyle = '#141414';
                    ctx.fillRect(0, 0, canvasW, canvasH);
                    ctx.drawImage(imgEl, Math.round((canvasW - drawW) / 2), Math.round((canvasH - drawH) / 2), drawW, drawH);
                    const normalizedUri = canvas.toDataURL('image/jpeg', 0.92);
                    const uploadedNorm = await this.uploadBase64ToCdn(normalizedUri, `volce_norm_${hash}.jpg`);
                    if (uploadedNorm) {
                        return uploadedNorm;
                    }
                }
            }
        }

        if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
            return imageSource;
        }
        const fallbackUrl = await this.uploadBase64ToCdn(loadableDataUri || imageSource, `volce_img_${hash}.png`);
        if (!fallbackUrl) {
            throw new Error('Không thể chuẩn bị URL HTTPS công khai để đăng ký Volcengine Asset.');
        }
        return fallbackUrl;
    }

    /**
     * Tìm hoặc tạo nhóm tài nguyên AIGC trên Volcengine Asset Library theo đúng vùng (cn / overseas).
     */
    private async getOrCreateVolceAigcGroup(
        baseWithV1: string,
        headers: Record<string, string>,
        keyFp: string,
        assetRegion: 'cn' | 'overseas'
    ): Promise<string> {
        const groupCacheKey = `${baseWithV1}|${keyFp}|${assetRegion}`;
        if (GenaiService._volceAssetGroupCache[groupCacheKey]) {
            return GenaiService._volceAssetGroupCache[groupCacheKey];
        }
        const existingInFlight = GenaiService._volceGroupInFlight.get(groupCacheKey);
        if (existingInFlight) {
            return existingInFlight;
        }

        const groupPromise = (async (): Promise<string> => {
            try {
                const listRes = await fetch(`${baseWithV1}/volce-asset/groups/list`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        asset_region: assetRegion,
                        page_number: 1,
                        page_size: 50
                    })
                });
                const listText = await listRes.text();
                let listData: any = {};
                try { listData = JSON.parse(listText); } catch { listData = {}; }
                const items: any[] = listData?.output?.data?.items || listData?.data?.items || listData?.items || [];
                if (Array.isArray(items)) {
                    const matched = items.find(
                        (g: any) => g && g.id && g.group_type === 'AIGC' && (g.asset_region || 'cn') === assetRegion
                    );
                    if (matched?.id) {
                        GenaiService._volceAssetGroupCache[groupCacheKey] = matched.id;
                        return matched.id;
                    }
                }
            } catch (err) {
                console.warn('[VolceAsset] Lỗi truy vấn danh sách group, tiến hành tạo mới:', err);
            }

            const createRes = await fetch(`${baseWithV1}/volce-asset/groups/create`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    name: `ai-type-aigc-${assetRegion}`,
                    description: 'AI.Type AIGC media assets for ByteDance Seedance',
                    group_type: 'AIGC',
                    asset_region: assetRegion
                })
            });
            const createText = await createRes.text();
            let createData: any = {};
            try { createData = JSON.parse(createText); } catch { createData = {}; }
            const groupId = createData?.output?.data?.id || createData?.data?.id || createData?.id || '';
            if (!groupId) {
                throw new Error(`Không thể khởi tạo nhóm Volcengine AIGC Asset (${assetRegion}): ${createText.substring(0, 240)}`);
            }
            GenaiService._volceAssetGroupCache[groupCacheKey] = groupId;
            return groupId;
        })();

        GenaiService._volceGroupInFlight.set(groupCacheKey, groupPromise);
        try {
            return await groupPromise;
        } finally {
            GenaiService._volceGroupInFlight.delete(groupCacheKey);
        }
    }

    private static readonly VOLCE_LIVENESS_GROUP_KEY = 'ai_type_volce_liveness_group_v1';
    private static _volceLivenessInFlight = new Map<string, Promise<string>>();

    /**
     * Lấy nhóm tài nguyên LivenessFace (dành cho ảnh người thật đã xác thực khuôn mặt).
     * Volcengine bắt buộc chính người trong ảnh hoàn tất phiên xác thực (visual-validate) một lần;
     * sau đó mọi ảnh của người đó đăng ký vào nhóm này sẽ dùng được qua asset:// mà không bị chặn PrivacyInformation.
     */
    private async getOrCreateVolceLivenessGroup(
        baseWithV1: string,
        headers: Record<string, string>,
        keyFp: string,
        assetRegion: 'cn' | 'overseas'
    ): Promise<string> {
        const groupCacheKey = `${baseWithV1}|${keyFp}|${assetRegion}|LivenessFace`;
        if (GenaiService._volceAssetGroupCache[groupCacheKey]) {
            return GenaiService._volceAssetGroupCache[groupCacheKey];
        }
        try {
            const stored = JSON.parse(localStorage.getItem(GenaiService.VOLCE_LIVENESS_GROUP_KEY) || '{}');
            if (stored && typeof stored[groupCacheKey] === 'string' && stored[groupCacheKey]) {
                GenaiService._volceAssetGroupCache[groupCacheKey] = stored[groupCacheKey];
                return stored[groupCacheKey];
            }
        } catch { /* ignore */ }

        const inFlight = GenaiService._volceLivenessInFlight.get(groupCacheKey);
        if (inFlight) return inFlight;

        const persistGroup = (gid: string) => {
            GenaiService._volceAssetGroupCache[groupCacheKey] = gid;
            try {
                const stored = JSON.parse(localStorage.getItem(GenaiService.VOLCE_LIVENESS_GROUP_KEY) || '{}');
                stored[groupCacheKey] = gid;
                localStorage.setItem(GenaiService.VOLCE_LIVENESS_GROUP_KEY, JSON.stringify(stored));
            } catch { /* ignore */ }
        };

        const livenessPromise = (async (): Promise<string> => {
            // 1. Tái sử dụng nhóm LivenessFace đã xác thực trước đó (nếu có)
            try {
                const listRes = await fetch(`${baseWithV1}/volce-asset/groups/list`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        asset_region: assetRegion,
                        filter: { group_type: 'LivenessFace' },
                        page_number: 1,
                        page_size: 50
                    })
                });
                const listText = await listRes.text();
                let listData: any = {};
                try { listData = JSON.parse(listText); } catch { listData = {}; }
                const items: any[] = listData?.output?.data?.items || listData?.data?.items || listData?.items || [];
                const matched = Array.isArray(items)
                    ? items.find((g: any) => g && g.id && g.group_type === 'LivenessFace')
                    : null;
                if (matched?.id) {
                    persistGroup(matched.id);
                    return matched.id;
                }
            } catch (listErr) {
                console.warn('[VolceLiveness] Không truy vấn được danh sách nhóm LivenessFace:', listErr);
            }

            // 2. Tạo phiên xác thực khuôn mặt người thật
            const sessRes = await fetch(`${baseWithV1}/volce-asset/visual-validate/sessions`, {
                method: 'GET',
                headers
            });
            const sessText = await sessRes.text();
            let sessData: any = {};
            try { sessData = JSON.parse(sessText); } catch { sessData = {}; }
            const bearerToken = sessData?.bearer_token || sessData?.output?.data?.bearer_token || sessData?.data?.bearer_token || '';
            const h5Link = sessData?.h5_link || sessData?.output?.data?.h5_link || sessData?.data?.h5_link || '';
            if (!bearerToken || !h5Link) {
                throw new Error(`Không tạo được phiên xác thực người thật Volcengine Asset: ${sessText.substring(0, 240)}`);
            }

            // 3. Mở trang xác thực cho người dùng (trình duyệt mặc định trên Desktop, tab mới trên Web)
            const electronWin = typeof window !== 'undefined' ? (window as any) : null;
            let opened = false;
            if (electronWin?.electron?.openUrlExternal) {
                try {
                    const r = await electronWin.electron.openUrlExternal(h5Link);
                    opened = Boolean(r?.success);
                } catch { /* ignore */ }
            }
            if (!opened && typeof window !== 'undefined') {
                try { window.open(h5Link, '_blank'); opened = true; } catch { /* ignore */ }
            }
            console.log(`[VolceLiveness] Liên kết xác thực người thật: ${h5Link}`);
            try {
                this.toastr?.warning(
                    'Ảnh nhân vật là người thật nên Seedance yêu cầu xác thực khuôn mặt một lần. Trang xác thực đã được mở trong trình duyệt, hãy làm theo hướng dẫn (có thể quét bằng điện thoại). Phần mềm sẽ tự tiếp tục tạo video sau khi xác thực xong.',
                    'Xác thực người thật (chỉ 1 lần)',
                    { timeOut: 60000, extendedTimeOut: 30000 }
                );
            } catch { /* ignore */ }

            // 4. Chờ kết quả xác thực (phiên có hiệu lực khoảng 30 phút)
            const deadline = Date.now() + 28 * 60 * 1000;
            while (Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 4000));
                try {
                    const resRes = await fetch(`${baseWithV1}/volce-asset/visual-validate/result`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ bearer_token: bearerToken })
                    });
                    const resText = await resRes.text();
                    let resData: any = {};
                    try { resData = JSON.parse(resText); } catch { resData = {}; }
                    const st = String(resData?.status || resData?.output?.data?.status || resData?.data?.status || '').toLowerCase();
                    const gid = resData?.group_id || resData?.output?.data?.group_id || resData?.data?.group_id || '';
                    if (st === 'group_ready' && gid) {
                        persistGroup(gid);
                        try { this.toastr?.success('Xác thực người thật thành công. Đang tiếp tục tạo video...', 'Volcengine'); } catch { /* ignore */ }
                        return gid;
                    }
                    if (st === 'failed' || st === 'expired') {
                        throw new Error(`Xác thực người thật Volcengine Asset ${st === 'failed' ? 'thất bại' : 'đã hết hạn'}. Vui lòng bấm tạo lại để mở phiên xác thực mới.`);
                    }
                } catch (pollErr: any) {
                    if (pollErr?.message && pollErr.message.includes('Xác thực người thật Volcengine Asset')) {
                        throw pollErr;
                    }
                }
            }
            throw new Error('Quá thời gian chờ xác thực người thật Volcengine Asset (30 phút). Vui lòng bấm tạo lại.');
        })();

        GenaiService._volceLivenessInFlight.set(groupCacheKey, livenessPromise);
        try {
            return await livenessPromise;
        } finally {
            GenaiService._volceLivenessInFlight.delete(groupCacheKey);
        }
    }

    /**
     * Đăng ký ảnh/video/âm thanh vào Volcengine Asset Library (group_type: AIGC) để nhận định danh asset://<id>,
     * cho phép Seedance 2.0/2.5 tạo video và AI Avatar với khuôn mặt người thật / giọng đọc mà không bị chặn PrivacyInformation.
     */
    private async registerVolceMediaAsset(
        baseWithV1: string,
        headers: Record<string, string>,
        keyFp: string,
        mediaSource: string,
        assetRegion: 'cn' | 'overseas',
        assetType: 'Image' | 'Video' | 'Audio' = 'Image',
        forceRefresh: boolean = false,
        groupKind: 'AIGC' | 'LivenessFace' = 'AIGC'
    ): Promise<string> {
        if (!mediaSource) {
            throw new Error('Nguồn dữ liệu media trống khi đăng ký Volcengine Asset.');
        }
        if (mediaSource.startsWith('asset://') && !forceRefresh) {
            return mediaSource;
        }

        const hash = GenaiService.computeVolceSourceHash(mediaSource);
        const cacheKey = groupKind === 'LivenessFace'
            ? `${baseWithV1}|${keyFp}|${assetRegion}|${hash}|LivenessFace`
            : `${baseWithV1}|${keyFp}|${assetRegion}|${hash}`;
        const urlCache = GenaiService.getVolceAssetUrlCache();

        if (!forceRefresh && urlCache[cacheKey] && urlCache[cacheKey].startsWith('asset://')) {
            return urlCache[cacheKey];
        }
        if (!forceRefresh) {
            const pendingAsset = GenaiService._volceAssetInFlight.get(cacheKey);
            if (pendingAsset) {
                return pendingAsset;
            }
        }
        if (forceRefresh && urlCache[cacheKey]) {
            delete urlCache[cacheKey];
            GenaiService.saveVolceAssetUrlCache();
        }

        const registerPromise = (async (): Promise<string> => {
            const groupId = groupKind === 'LivenessFace'
                ? await this.getOrCreateVolceLivenessGroup(baseWithV1, headers, keyFp, assetRegion)
                : await this.getOrCreateVolceAigcGroup(baseWithV1, headers, keyFp, assetRegion);
            const assetName = `${groupKind === 'LivenessFace' ? 'live' : 'aigc'}-${assetRegion}-${hash}`;

            const lookupExistingByName = async (): Promise<{ id: string; status: string } | null> => {
                try {
                    const listRes = await fetch(`${baseWithV1}/volce-asset/assets/list`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            asset_region: assetRegion,
                            filter: {
                                group_ids: [groupId],
                                group_type: groupKind,
                                name: assetName
                            },
                            page_number: 1,
                            page_size: 10
                        })
                    });
                    const listText = await listRes.text();
                    let listData: any = {};
                    try { listData = JSON.parse(listText); } catch { listData = {}; }
                    const items: any[] = listData?.output?.data?.items || listData?.data?.items || listData?.items || [];
                    if (!Array.isArray(items) || items.length === 0) return null;
                    const exact = items.filter((it: any) => it && it.id && it.name === assetName);
                    const pool = exact.length > 0 ? exact : items.filter((it: any) => it && it.id);
                    const activeItem = pool.find((it: any) => it.status === 'Active');
                    if (activeItem) return { id: activeItem.id, status: 'Active' };
                    const procItem = pool.find((it: any) => it.status === 'Processing');
                    if (procItem) return { id: procItem.id, status: 'Processing' };
                    return null;
                } catch {
                    return null;
                }
            };

            let assetId = '';
            if (!forceRefresh) {
                const existing = await lookupExistingByName();
                if (existing?.status === 'Active') {
                    const uri = `asset://${existing.id}`;
                    urlCache[cacheKey] = uri;
                    GenaiService.saveVolceAssetUrlCache();
                    console.log(`[VolceAsset] Tái sử dụng asset có sẵn (${assetRegion}): ${uri}`);
                    return uri;
                }
                if (existing?.status === 'Processing') {
                    assetId = existing.id;
                    console.log(`[VolceAsset] Asset đang xử lý sẵn (${assetRegion}): ${assetId}, chuyển sang chờ Active...`);
                }
            }

            if (!assetId) {
                let publicUrl = mediaSource;
                if (assetType === 'Image') {
                    publicUrl = await this.ensureVolceCompatibleImageUrl(mediaSource, hash);
                } else if (mediaSource.startsWith('data:')) {
                    const ext = assetType === 'Audio'
                        ? (mediaSource.includes('audio/wav') ? 'wav' : 'mp3')
                        : 'mp4';
                    const folder = assetType === 'Audio' ? 'audios' : 'videos';
                    const uploaded = await this.uploadBase64ToCdn(mediaSource, `volce_${assetType.toLowerCase()}_${hash}.${ext}`, folder);
                    if (uploaded) {
                        publicUrl = uploaded;
                    }
                }

                console.log(`[VolceAsset] Đang đăng ký ${assetType} vào group ${groupId} (${assetRegion}): ${publicUrl}`);
                let createRawText = '';
                try {
                    const createRes = await fetch(`${baseWithV1}/volce-asset/assets/create`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            group_id: groupId,
                            url: publicUrl,
                            name: assetName,
                            asset_type: assetType,
                            asset_region: assetRegion
                        })
                    });
                    createRawText = await createRes.text();
                    let createData: any = {};
                    try { createData = JSON.parse(createRawText); } catch { createData = {}; }
                    assetId = createData?.output?.data?.id || createData?.data?.id || createData?.id || '';
                } catch (createErr: any) {
                    createRawText = String(createErr?.message || createErr || '');
                    console.warn('[VolceAsset] Ngoại lệ khi gọi assets/create, thử truy vấn lại qua assets/list:', createRawText);
                }

                // Phục hồi khi cổng proxy (Cloudflare 524) timeout nhưng Volcengine backend vẫn tạo asset thành công
                if (!assetId) {
                    const recovered = await lookupExistingByName();
                    if (recovered?.status === 'Active') {
                        const uri = `asset://${recovered.id}`;
                        urlCache[cacheKey] = uri;
                        GenaiService.saveVolceAssetUrlCache();
                        console.log(`[VolceAsset] Phục hồi thành công asset Active sau gateway timeout (${assetRegion}): ${uri}`);
                        return uri;
                    }
                    if (recovered?.id) {
                        assetId = recovered.id;
                        console.log(`[VolceAsset] Phục hồi ID asset đang xử lý (${assetRegion}): ${assetId}`);
                    }
                }

                if (!assetId) {
                    throw new Error(`Đăng ký ảnh nhân vật lên Volcengine Asset thất bại: ${createRawText.substring(0, 240)}`);
                }
            }

            for (let attempt = 1; attempt <= 48; attempt++) {
                try {
                    const getRes = await fetch(`${baseWithV1}/volce-asset/assets/get`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            id: assetId,
                            asset_region: assetRegion
                        })
                    });
                    const getText = await getRes.text();
                    let getData: any = {};
                    try { getData = JSON.parse(getText); } catch { getData = {}; }
                    const status = getData?.output?.data?.status || getData?.data?.status || getData?.status || '';
                    if (status === 'Active') {
                        const uri = `asset://${assetId}`;
                        urlCache[cacheKey] = uri;
                        GenaiService.saveVolceAssetUrlCache();
                        console.log(`[VolceAsset] Asset đã Active (${assetRegion}): ${uri}`);
                        return uri;
                    }
                    if (status === 'Failed') {
                        const failReason = getData?.output?.data?.error?.message || getData?.error?.message || getData?.message || 'Volcengine từ chối xử lý ảnh';
                        throw new Error(`Volcengine Asset báo trạng thái Failed: ${failReason}`);
                    }
                } catch (pollErr: any) {
                    if (pollErr?.message && pollErr.message.includes('Volcengine Asset báo trạng thái Failed')) {
                        throw pollErr;
                    }
                }
                await new Promise(resolve => setTimeout(resolve, 2500));
            }

            throw new Error(`Quá thời gian chờ Volcengine kích hoạt Asset (${assetId}). Vui lòng bấm tạo lại cảnh này sau ít giây.`);
        })();

        GenaiService._volceAssetInFlight.set(cacheKey, registerPromise);
        try {
            return await registerPromise;
        } finally {
            GenaiService._volceAssetInFlight.delete(cacheKey);
        }
    }

    private _base64ToArrayBuffer(b64: string): ArrayBuffer {
        const clean = String(b64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        const binary = atob(clean);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    }

    private async _loadRawAudioBuffer(source: string): Promise<ArrayBuffer | null> {
        if (!source) return null;
        const trimmed = String(source).trim();
        if (!trimmed) return null;

        if (trimmed.startsWith('data:')) {
            try {
                return this._base64ToArrayBuffer(trimmed);
            } catch {
                return null;
            }
        }

        const isHttpOrBlob =
            trimmed.startsWith('http://') ||
            trimmed.startsWith('https://') ||
            trimmed.startsWith('blob:') ||
            trimmed.startsWith('media://') ||
            trimmed.startsWith('capacitor://');

        if (isHttpOrBlob) {
            try {
                const resp = await fetch(trimmed);
                if (resp.ok) {
                    return await resp.arrayBuffer();
                }
            } catch (e) {
                console.warn('[SeedanceAudio] Không thể tải audio qua fetch:', trimmed, e);
            }
        }

        const looksLikeLocalPath =
            trimmed.startsWith('file://') ||
            trimmed.startsWith('unsafe:') ||
            /^[a-zA-Z]:[\\/]/.test(trimmed) ||
            (trimmed.startsWith('/') && /\.(mp3|wav|m4a|ogg|aac|flac|webm)(\?.*)?$/i.test(trimmed));

        if (looksLikeLocalPath) {
            let cleanPath = trimmed.replace(/^unsafe:/i, '').split('?')[0].replace(/^file:\/\//i, '');
            try {
                cleanPath = decodeURIComponent(cleanPath);
            } catch {
                // Giữ nguyên nếu đường dẫn đã giải mã
            }

            try {
                const electronWin = typeof window !== 'undefined' ? (window as any) : null;
                if (electronWin?.electron?.readFileBase64) {
                    const res = await electronWin.electron.readFileBase64(cleanPath);
                    const b64 = typeof res === 'string' ? res : res?.base64;
                    if (b64) {
                        return this._base64ToArrayBuffer(b64);
                    }
                } else if (electronWin?.electronAPI?.readFileBase64) {
                    const res = await electronWin.electronAPI.readFileBase64(cleanPath);
                    const b64 = typeof res === 'string' ? res : res?.base64;
                    if (b64) {
                        return this._base64ToArrayBuffer(b64);
                    }
                }
            } catch (ipcErr) {
                console.warn('[SeedanceAudio] Lỗi đọc file audio qua Electron IPC:', ipcErr);
            }

            try {
                const smartUrl = `media://SMART_FIND/?path=${encodeURIComponent(cleanPath)}&dir=&uuid=default`;
                const resp = await fetch(smartUrl);
                if (resp.ok) {
                    return await resp.arrayBuffer();
                }
            } catch {
                // Bỏ qua nếu không chạy trong Electron
            }
            return null;
        }

        // Trường hợp còn lại: chuỗi base64 thuần không có tiền tố data:
        try {
            return this._base64ToArrayBuffer(trimmed);
        } catch {
            return null;
        }
    }

    private _encodeMonoPcm16WavDataUri(samples: Float32Array, sampleRate: number): string {
        const numSamples = samples.length;
        const dataByteLen = numSamples * 2;
        const buffer = new ArrayBuffer(44 + dataByteLen);
        const view = new DataView(buffer);

        const writeAscii = (offset: number, text: string) => {
            for (let i = 0; i < text.length; i++) {
                view.setUint8(offset + i, text.charCodeAt(i));
            }
        };

        writeAscii(0, 'RIFF');
        view.setUint32(4, 36 + dataByteLen, true);
        writeAscii(8, 'WAVE');
        writeAscii(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // Mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeAscii(36, 'data');
        view.setUint32(40, dataByteLen, true);

        let byteOffset = 44;
        for (let i = 0; i < numSamples; i++) {
            const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
            const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
            view.setInt16(byteOffset, int16, true);
            byteOffset += 2;
        }

        const bytes = new Uint8Array(buffer);
        const chunkSize = 0x8000;
        const chunks: string[] = [];
        for (let i = 0; i < bytes.length; i += chunkSize) {
            const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
            chunks.push(String.fromCharCode.apply(null, Array.from(sub)));
        }
        return `data:audio/wav;base64,${btoa(chunks.join(''))}`;
    }

    private async _measureMediaDurationFallback(rawSrc: string, mimeHint: string): Promise<number> {
        if (!rawSrc) return 0;
        const electronWin = typeof window !== 'undefined' ? (window as any) : null;
        const looksLocal =
            rawSrc.startsWith('file://') ||
            rawSrc.startsWith('media://') ||
            /^[a-zA-Z]:[\\/]/.test(rawSrc) ||
            (rawSrc.startsWith('/') && /\.(mp3|wav|m4a|ogg|aac|flac|webm)(\?.*)?$/i.test(rawSrc));

        if (looksLocal && electronWin?.electron?.getMediaDuration) {
            try {
                const dRes = await electronWin.electron.getMediaDuration(rawSrc);
                const dNum = typeof dRes === 'number' ? dRes : Number(dRes?.duration || 0);
                if (dNum > 0 && isFinite(dNum)) return dNum;
            } catch {
                // ignore
            }
        }

        if (typeof document !== 'undefined') {
            try {
                const audioSrc = rawSrc.startsWith('data:') || rawSrc.startsWith('http') || rawSrc.startsWith('blob:')
                    ? rawSrc
                    : (!looksLocal ? `data:${mimeHint || 'audio/wav'};base64,${rawSrc}` : '');
                if (audioSrc) {
                    const dur = await new Promise<number>((resolve) => {
                        const aud = document.createElement('audio');
                        aud.preload = 'metadata';
                        const timer = setTimeout(() => resolve(0), 4000);
                        aud.onloadedmetadata = () => {
                            clearTimeout(timer);
                            resolve(isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 0);
                        };
                        aud.onerror = () => {
                            clearTimeout(timer);
                            resolve(0);
                        };
                        aud.src = audioSrc;
                    });
                    if (dur > 0) return dur;
                }
            } catch {
                // ignore
            }
        }
        return 0;
    }

    private async _decodeAudioItemsToPcm16k(audioItems: any[]): Promise<{
        mergedSamples: Float32Array | null;
        sampleRate: number;
        exactDurationSec: number;
        originalAudioSources: string[];
    }> {
        const sampleRate = 16000;
        const decodedSegments: Float32Array[] = [];
        const originalAudioSources: string[] = [];
        let fallbackDurationSum = 0;

        const AudioCtx =
            typeof window !== 'undefined'
                ? ((window as any).AudioContext || (window as any).webkitAudioContext)
                : null;
        const audioCtx: AudioContext | null = AudioCtx ? new AudioCtx() : null;

        try {
            for (const item of audioItems || []) {
                const rawSrc: string =
                    item?.audioUrl ||
                    item?.image?.imageBytes ||
                    (typeof item === 'string' ? item : '');
                if (!rawSrc) continue;

                const mimeHint = String(
                    item?.mimeType ||
                    (rawSrc.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg')
                );

                // Lưu nguồn âm thanh nguyên bản để FFmpeg lồng lại 100% giọng gốc
                if (
                    rawSrc.startsWith('data:') ||
                    rawSrc.startsWith('http://') ||
                    rawSrc.startsWith('https://') ||
                    rawSrc.startsWith('file://') ||
                    rawSrc.startsWith('media://') ||
                    /^[a-zA-Z]:[\\/]/.test(rawSrc) ||
                    (rawSrc.startsWith('/') && /\.(mp3|wav|m4a|ogg|aac|flac|webm)(\?.*)?$/i.test(rawSrc))
                ) {
                    originalAudioSources.push(rawSrc);
                } else if (!rawSrc.startsWith('asset://')) {
                    const cleanMime = mimeHint.includes('wav') ? 'audio/wav' : 'audio/mpeg';
                    originalAudioSources.push(`data:${cleanMime};base64,${rawSrc}`);
                }

                if (rawSrc.startsWith('asset://')) continue;

                const arrBuf = await this._loadRawAudioBuffer(rawSrc);
                if (arrBuf && arrBuf.byteLength > 0 && audioCtx) {
                    try {
                        const decoded = await audioCtx.decodeAudioData(arrBuf.slice(0));
                        const srcRate = decoded.sampleRate || 44100;
                        const numCh = decoded.numberOfChannels || 1;
                        const srcLen = decoded.length;
                        const outLen = Math.max(1, Math.round((srcLen * sampleRate) / srcRate));
                        const mono = new Float32Array(outLen);

                        const chData: Float32Array[] = [];
                        for (let c = 0; c < numCh; c++) {
                            chData.push(decoded.getChannelData(c));
                        }

                        const ratio = srcRate / sampleRate;
                        for (let i = 0; i < outLen; i++) {
                            const srcPos = i * ratio;
                            const idx0 = Math.min(srcLen - 1, Math.floor(srcPos));
                            const idx1 = Math.min(srcLen - 1, idx0 + 1);
                            const frac = srcPos - idx0;
                            let sum = 0;
                            for (let c = 0; c < numCh; c++) {
                                const v0 = chData[c][idx0] || 0;
                                const v1 = chData[c][idx1] || 0;
                                sum += v0 + (v1 - v0) * frac;
                            }
                            mono[i] = sum / numCh;
                        }
                        decodedSegments.push(mono);
                        continue;
                    } catch (decodeErr) {
                        console.warn('[SeedanceAudio] Không giải mã được PCM qua AudioContext:', decodeErr);
                    }
                }

                const fbDur = await this._measureMediaDurationFallback(rawSrc, mimeHint);
                if (fbDur > 0) fallbackDurationSum += fbDur;
            }
        } finally {
            if (audioCtx && typeof audioCtx.close === 'function') {
                try {
                    await audioCtx.close();
                } catch {
                    // ignore
                }
            }
        }

        if (decodedSegments.length === 0) {
            return {
                mergedSamples: null,
                sampleRate,
                exactDurationSec: fallbackDurationSum,
                originalAudioSources
            };
        }

        const totalSamples = decodedSegments.reduce((acc, s) => acc + s.length, 0);
        const merged = new Float32Array(totalSamples);
        let offset = 0;
        for (const seg of decodedSegments) {
            merged.set(seg, offset);
            offset += seg.length;
        }

        return {
            mergedSamples: merged,
            sampleRate,
            exactDurationSec: totalSamples / sampleRate,
            originalAudioSources
        };
    }

    /**
     * Tìm điểm ngắt hơi / khoảng lặng tự nhiên gần vị trí lý tưởng nhất để cắt phân đoạn AI Avatar
     * mà không cắt ngang âm tiết đang phát âm.
     */
    private _findBreathPauseSample(
        samples: Float32Array,
        sampleRate: number,
        minSample: number,
        maxSample: number,
        idealSample: number
    ): number {
        const total = samples.length;
        const lo = Math.max(0, Math.min(total - 1, minSample));
        const hi = Math.max(lo, Math.min(total - 1, maxSample));
        if (hi - lo < Math.floor(0.15 * sampleRate)) {
            return Math.max(lo, Math.min(hi, idealSample));
        }

        const winHalf = Math.floor(0.04 * sampleRate); // Cửa sổ 80ms
        const step = Math.max(1, Math.floor(0.02 * sampleRate)); // Bước nhảy 20ms
        let bestPos = Math.max(lo, Math.min(hi, idealSample));
        let bestScore = Number.POSITIVE_INFINITY;

        for (let pos = lo; pos <= hi; pos += step) {
            const wStart = Math.max(0, pos - winHalf);
            const wEnd = Math.min(total, pos + winHalf);
            let sqSum = 0;
            const count = Math.max(1, wEnd - wStart);
            for (let k = wStart; k < wEnd; k++) {
                const v = samples[k] || 0;
                sqSum += v * v;
            }
            const rms = Math.sqrt(sqSum / count);
            const distPenalty = (Math.abs(pos - idealSample) / sampleRate) * 0.004;
            const score = rms + distPenalty;
            if (score < bestScore) {
                bestScore = score;
                bestPos = pos;
            }
        }
        return bestPos;
    }

    private _sliceDialogueForWindow(
        fullDialogue: string,
        startSec: number,
        endSec: number,
        totalSec: number
    ): string {
        const clean = String(fullDialogue || '').replace(/\s+/g, ' ').trim();
        if (!clean || totalSec <= 0) return clean;
        const words = clean.split(' ').filter(Boolean);
        if (words.length <= 4 || (startSec <= 0.05 && endSec >= totalSec - 0.15)) {
            return clean;
        }
        const startIdx = Math.max(0, Math.min(words.length - 1, Math.floor((startSec / totalSec) * words.length)));
        const endIdx = Math.max(startIdx + 1, Math.min(words.length, Math.ceil((endSec / totalSec) * words.length)));
        return words.slice(startIdx, endIdx).join(' ');
    }

    private _buildSeedanceAvatarSegmentPrompt(
        basePrompt: string,
        segmentDialogue: string,
        segIndex: number,
        totalSegments: number,
        hasLockedFirstFrame: boolean,
        audioChunkCount = 1
    ): string {
        let cleanBase = String(basePrompt || '').trim();
        // Xóa hậu tố ép thời lượng cũ nếu kịch bản trước đó lỡ gắn "(10s)" hoặc "exact duration of ..."
        cleanBase = cleanBase
            .replace(/\[MANDATORY:\s*Generate video with exact duration of[^\]]*\]/gi, '')
            .replace(/\[AI Avatar Lip-Sync[^\]]*\]/gi, '')
            .trim();

        const safeDialogue = String(segmentDialogue || '')
            .replace(/["“”]/g, "'")
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 500);

        const audioTags =
            audioChunkCount > 1
                ? Array.from({ length: audioChunkCount }, (_, k) => `@Audio ${k + 1}`).join(' followed seamlessly by ')
                : '@Audio 1';

        const frameAnchorRule = hasLockedFirstFrame
            ? 'Reproduce the exact opening scene, camera framing, studio background, lighting, outfit, and hand-held props of @Image 1 with ZERO camera cuts and ZERO scene transitions.'
            : 'Maintain a steady single-take framing with consistent studio lighting and ZERO scene cuts.';

        const partTag = totalSegments > 1 ? ` (Part ${segIndex + 1}/${totalSegments})` : '';
        const lipSyncDirective = safeDialogue
            ? `[AI Avatar Lip-Sync${partTag}: ${frameAnchorRule} The speaker in @Image 1 talks naturally to the camera in Vietnamese with accurate mouth lip-sync, facial expressions, and subtle hand gestures strictly synchronized to ${audioTags}, speaking: "${safeDialogue}"]`
            : `[AI Avatar Lip-Sync${partTag}: ${frameAnchorRule} The speaker in @Image 1 talks naturally to the camera with accurate mouth lip-sync, facial expressions, and subtle hand gestures strictly synchronized to the speech rhythm and syllables in ${audioTags}.]`;

        const maxBaseChars = Math.max(180, 2440 - lipSyncDirective.length - 2);
        if (cleanBase.length > maxBaseChars) {
            cleanBase = cleanBase.substring(0, maxBaseChars).trim();
        }
        return cleanBase ? `${cleanBase}\n${lipSyncDirective}` : lipSyncDirective;
    }

    private async _probeSegmentAndExtractFrame(
        videoBase64: string,
        seekTimeSec?: number
    ): Promise<{ durationSec: number; frameCdnUrl: string }> {
        if (!videoBase64) return { durationSec: 0, frameCdnUrl: '' };
        const electronWin = typeof window !== 'undefined' ? (window as any) : null;

        // 1. Ưu tiên trích xuất chính xác bằng FFmpeg qua Electron IPC
        if (electronWin?.electron?.probeAndExtractFrame) {
            try {
                const probeRes = await electronWin.electron.probeAndExtractFrame({
                    videoSource: videoBase64,
                    timeSec: seekTimeSec
                });
                if (probeRes?.success) {
                    let frameUrl = '';
                    if (probeRes.frameDataUri) {
                        const h = GenaiService.computeVolceSourceHash(probeRes.frameDataUri);
                        frameUrl = (await this.uploadBase64ToCdn(
                            probeRes.frameDataUri,
                            `avatar_chain_frame_${h}.png`
                        )) || probeRes.frameDataUri;
                    }
                    return {
                        durationSec: Number(probeRes.duration) || 0,
                        frameCdnUrl: frameUrl
                    };
                }
            } catch (ipcErr) {
                console.warn('[SeedanceAvatar] probeAndExtractFrame IPC fallback sang HTML5 video:', ipcErr);
            }
        }

        // 2. Dự phòng trên trình duyệt Web qua HTML5 Video + Canvas
        if (typeof document !== 'undefined') {
            let blobUrl = '';
            try {
                const arrBuf = this._base64ToArrayBuffer(videoBase64);
                const blob = new Blob([arrBuf], { type: 'video/mp4' });
                blobUrl = URL.createObjectURL(blob);

                const extracted = await new Promise<{ dur: number; dataUri: string }>((resolve) => {
                    const vid = document.createElement('video');
                    vid.muted = true;
                    vid.playsInline = true;
                    vid.preload = 'auto';
                    let finished = false;
                    const finish = (dur: number, dataUri: string) => {
                        if (finished) return;
                        finished = true;
                        clearTimeout(timer);
                        try {
                            vid.removeAttribute('src');
                            vid.load();
                        } catch { /* ignore */ }
                        resolve({ dur, dataUri });
                    };
                    const timer = setTimeout(() => finish(vid.duration || 0, ''), 12000);

                    vid.onloadedmetadata = () => {
                        const dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
                        const targetT =
                            typeof seekTimeSec === 'number' && seekTimeSec > 0 && dur > 0
                                ? Math.max(0, Math.min(Math.max(0, dur - 0.05), seekTimeSec))
                                : Math.max(0, dur - 0.05);
                        vid.currentTime = targetT;
                    };
                    vid.onseeked = () => {
                        try {
                            const w = vid.videoWidth || 720;
                            const h = vid.videoHeight || 1280;
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            if (ctx) {
                                ctx.drawImage(vid, 0, 0, w, h);
                                finish(vid.duration || 0, canvas.toDataURL('image/png'));
                                return;
                            }
                        } catch { /* ignore */ }
                        finish(vid.duration || 0, '');
                    };
                    vid.onerror = () => finish(0, '');
                    vid.src = blobUrl;
                });

                let cdnFrame = extracted.dataUri;
                if (extracted.dataUri) {
                    const h = GenaiService.computeVolceSourceHash(extracted.dataUri);
                    cdnFrame = (await this.uploadBase64ToCdn(
                        extracted.dataUri,
                        `avatar_chain_web_${h}.png`
                    )) || extracted.dataUri;
                }
                return { durationSec: extracted.dur, frameCdnUrl: cdnFrame };
            } catch (webErr) {
                console.warn('[SeedanceAvatar] Không thể trích frame qua HTML5 video:', webErr);
            } finally {
                if (blobUrl) {
                    try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                }
            }
        }

        return { durationSec: 0, frameCdnUrl: '' };
    }

    private async _ensureAvatarImageUploaded(imgItem: any): Promise<string> {
        const raw: string = imgItem?.image?.imageBytes || (typeof imgItem === 'string' ? imgItem : '');
        if (!raw) return '';
        if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('asset://')) {
            return raw;
        }
        const dataUri = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
        try {
            const h = GenaiService.computeVolceSourceHash(dataUri);
            const uploaded = await this.uploadBase64ToCdn(dataUri, `avatar_ref_${h}.png`);
            return uploaded || dataUri;
        } catch {
            return dataUri;
        }
    }

    /**
     * Điều phối tạo AI Avatar đa phân đoạn liền mạch khớp 100% độ dài tệp thoại (.mp3 / .wav bất kỳ: 5s, 22.06s, 45s...)
     * kết hợp khóa cứng Frame 0 (first_frame) và lồng tiếng gốc nguyên bản qua FFmpeg.
     */
    private async _generateSeedanceAvatarMultiSegment(opts: {
        prompt: string;
        aspectRatio?: string;
        referenceImages: any[];
        refAudioItems: any[];
        seed?: number;
        model: string;
        resolution?: string;
        outMeta?: { url?: string | null; duration?: number; avatarDialogueText?: string; _isInternalAvatarSegment?: boolean };
    }): Promise<string> {
        const { prompt, aspectRatio, referenceImages, refAudioItems, seed, model, resolution, outMeta } = opts;
        const avatarDialogueText = String(outMeta?.avatarDialogueText || '').trim();

        // 1. Xác định ảnh khóa khung hình đầu tiên (START_FRAME / STORYBOARD / image) và ảnh nhân vật phụ trợ
        const isAudioOrVideoItem = (it: any) =>
            !it ||
            it.referenceType === 'REFERENCE_AUDIO' ||
            it.referenceType === 'reference_audio' ||
            it.referenceType === 'REFERENCE_VIDEO' ||
            it.referenceType === 'END_FRAME' ||
            String(it.mimeType || '').toLowerCase().startsWith('audio/') ||
            String(it.mimeType || '').toLowerCase().startsWith('video/') ||
            Boolean(it.audioUrl);

        const explicitStartItem = (referenceImages || []).find(
            (it: any) =>
                !isAudioOrVideoItem(it) &&
                (it.referenceType === 'START_FRAME' ||
                    it.referenceType === 'STORYBOARD' ||
                    it.referenceType === 'CONTROL_IMAGE' ||
                    it.referenceType === 'image' ||
                    it.referenceType === 'IMAGE')
        );

        const charRefItems = (referenceImages || []).filter(
            (it: any) => !isAudioOrVideoItem(it) && it !== explicitStartItem
        );

        let currentFirstFrameUrl = explicitStartItem
            ? await this._ensureAvatarImageUploaded(explicitStartItem)
            : '';

        const uploadedCharRefs: any[] = [];
        for (const cIt of charRefItems.slice(0, 4)) {
            const cUrl = await this._ensureAvatarImageUploaded(cIt);
            if (cUrl) {
                uploadedCharRefs.push({
                    referenceType: 'CHARACTER_REFERENCE',
                    characterName: cIt.characterName,
                    image: { imageBytes: cUrl }
                });
            }
        }

        // 2. Giải mã tệp giọng đọc sang PCM 16kHz để đo chính xác độ dài (vd: 22.06s) và tách theo nhịp thở
        const decodedAudio = await this._decodeAudioItemsToPcm16k(refAudioItems);
        const { mergedSamples, sampleRate, exactDurationSec, originalAudioSources } = decodedAudio;

        // Dự phòng nếu môi trường không hỗ trợ giải mã WebAudio PCM
        if (!mergedSamples || mergedSamples.length === 0) {
            const fallbackDuration = exactDurationSec > 0 ? Math.min(30, Math.max(4, Math.ceil(exactDurationSec))) : 8;
            const singlePrompt = this._buildSeedanceAvatarSegmentPrompt(
                prompt,
                avatarDialogueText,
                0,
                1,
                Boolean(currentFirstFrameUrl)
            );
            const singleMeta: any = { ...(outMeta || {}), _isInternalAvatarSegment: true };
            const singleB64 = await this.generateVideoUModelverse(
                singlePrompt,
                aspectRatio,
                referenceImages,
                fallbackDuration,
                seed,
                model,
                resolution,
                singleMeta
            );
            const electronWin = typeof window !== 'undefined' ? (window as any) : null;
            if (electronWin?.electron?.composeAvatarVideo && originalAudioSources.length > 0) {
                const comp = await electronWin.electron.composeAvatarVideo({
                    segments: [{ videoSource: singleB64, trimDuration: exactDurationSec || 0 }],
                    audioSources: originalAudioSources,
                    targetDurationSec: exactDurationSec || 0
                });
                if (comp?.success && comp.base64) {
                    if (outMeta) {
                        outMeta.duration = comp.duration || exactDurationSec;
                        outMeta.url = null;
                    }
                    return comp.base64;
                }
            }
            if (outMeta && exactDurationSec > 0) {
                outMeta.duration = exactDurationSec;
            }
            return singleB64;
        }

        // 3. Seedance 2.5 hỗ trợ tối đa 30s liền mạch trong 1 lượt (kèm tối đa 10 tệp reference_audio mỗi tệp <= 15s);
        //    Seedance 2.0 hỗ trợ tối đa 15s/lượt. Với audio <= 29s (vd: 22.06s), tạo trọn 1 cảnh đơn liền mạch không cắt cảnh,
        //    và tự động nối tiếp phân đoạn nếu audio dài > 29s hoặc nếu máy chủ trả về clip ngắn hơn yêu cầu.
        const isSeedance25 = model.toLowerCase().includes('2-5') || model.toLowerCase().includes('2.5');
        const isLongClipAudioModel = isSeedance25 || isMagi2Model(model);
        const MAX_SEG_SPEECH_SEC = isLongClipAudioModel ? 29.0 : 14.2;
        const MAX_MODEL_DUR_INT = isLongClipAudioModel ? 30 : 15;
        const MAX_SINGLE_AUDIO_FILE_SEC = 14.2; // Giới hạn Volcengine mỗi tệp reference_audio là [2s, 15s]

        const totalSamples = mergedSamples.length;
        const minTailSamples = Math.floor(0.15 * sampleRate);
        const estimatedTotalSegs = Math.max(1, Math.ceil(exactDurationSec / MAX_SEG_SPEECH_SEC));

        let audioCursorSample = 0;
        let segIndex = 0;
        const collectedSegments: { videoSource: string; trimDuration: number }[] = [];

        console.log(`[SeedanceAvatar] Khởi chạy tạo AI Avatar khớp giọng đọc ${exactDurationSec.toFixed(2)}s (~${estimatedTotalSegs} lượt, khóa ảnh cảnh đầu: ${Boolean(currentFirstFrameUrl)})`);

        while (audioCursorSample < totalSamples - minTailSamples && segIndex < 20) {
            const remSamples = totalSamples - audioCursorSample;
            const remSec = remSamples / sampleRate;
            const remSegs = Math.max(1, Math.ceil(remSec / MAX_SEG_SPEECH_SEC));

            let segEndSample = totalSamples;
            if (remSegs > 1) {
                const idealLenSec = remSec / remSegs;
                const minCutSec = Math.max(4.0, idealLenSec - 1.5);
                const maxCutSec = Math.min(MAX_SEG_SPEECH_SEC, idealLenSec + 1.5);
                const minS = Math.min(totalSamples, audioCursorSample + Math.floor(minCutSec * sampleRate));
                const maxS = Math.min(totalSamples, audioCursorSample + Math.floor(maxCutSec * sampleRate));
                const idealS = Math.min(totalSamples, audioCursorSample + Math.floor(idealLenSec * sampleRate));
                segEndSample = this._findBreathPauseSample(mergedSamples, sampleRate, minS, maxS, idealS);
            }

            const sliceSampleCount = Math.max(1, segEndSample - audioCursorSample);
            const segSpeechDurSec = sliceSampleCount / sampleRate;
            const segRequestDurInt = Math.max(4, Math.min(MAX_MODEL_DUR_INT, Math.ceil(segSpeechDurSec)));

            // Đệm nhẹ khoảng lặng cuối lên đúng số giây nguyên segRequestDurInt (>= 4s) để mốc 0.00s..segSpeechDurSec khớp tuyệt đối 1:1
            const paddedLen = Math.max(Math.ceil(2.15 * sampleRate), segRequestDurInt * sampleRate);
            const paddedPcm = new Float32Array(paddedLen);
            paddedPcm.set(mergedSamples.subarray(audioCursorSample, segEndSample), 0);

            // Chia đều paddedPcm thành các tệp WAV <= 14.2s (>= 2.15s) theo đúng chuẩn Volcengine reference_audio (vd: 23s -> 2 tệp 11.5s)
            const maxSubSamples = Math.floor(MAX_SINGLE_AUDIO_FILE_SEC * sampleRate);
            const numAudioChunks = Math.max(1, Math.ceil(paddedLen / maxSubSamples));
            const evenAudioChunkSamples = Math.ceil(paddedLen / numAudioChunks);
            const segAudioUrls: string[] = [];

            for (let cIdx = 0; cIdx < numAudioChunks; cIdx++) {
                const cStart = cIdx * evenAudioChunkSamples;
                const cEnd = Math.min(paddedLen, cStart + evenAudioChunkSamples);
                if (cEnd <= cStart) break;
                let subSlice = paddedPcm.subarray(cStart, cEnd);
                const minSubSamples = Math.ceil(2.15 * sampleRate);
                if (subSlice.length < minSubSamples) {
                    const extSlice = new Float32Array(minSubSamples);
                    extSlice.set(subSlice, 0);
                    subSlice = extSlice;
                }
                const segWavDataUri = this._encodeMonoPcm16WavDataUri(subSlice, sampleRate);
                const segHash = GenaiService.computeVolceSourceHash(segWavDataUri);
                const uploadedSegWavUrl = await this.uploadBase64ToCdn(
                    segWavDataUri,
                    `seedance_avatar_${segHash}_s${segIndex + 1}_a${cIdx + 1}.wav`,
                    'audios'
                );
                segAudioUrls.push(uploadedSegWavUrl || segWavDataUri);
            }

            const startSec = audioCursorSample / sampleRate;
            const endSec = segEndSample / sampleRate;
            const totalPlannedDisplay = Math.max(estimatedTotalSegs, segIndex + remSegs);
            const segDialogue = this._sliceDialogueForWindow(
                avatarDialogueText,
                startSec,
                endSec,
                exactDurationSec
            );
            const segPrompt = this._buildSeedanceAvatarSegmentPrompt(
                prompt,
                segDialogue,
                segIndex,
                totalPlannedDisplay,
                Boolean(currentFirstFrameUrl),
                segAudioUrls.length
            );

            if (totalPlannedDisplay > 1) {
                try {
                    this.toastr?.info(
                        `Đang tạo AI Avatar phân đoạn ${segIndex + 1}/${totalPlannedDisplay} (${startSec.toFixed(1)}s - ${endSec.toFixed(1)}s / ${exactDurationSec.toFixed(1)}s)...`,
                        'AI Avatar',
                        { timeOut: 10000 }
                    );
                } catch { /* ignore */ }
            }

            const segRefs: any[] = [];
            if (currentFirstFrameUrl) {
                segRefs.push({
                    referenceType: 'START_FRAME',
                    image: { imageBytes: currentFirstFrameUrl }
                });
            } else {
                for (const cRef of uploadedCharRefs) {
                    segRefs.push(cRef);
                }
            }
            // Đính kèm thêm REFERENCE_VIDEO nếu người dùng có truyền ở phân đoạn đầu
            if (segIndex === 0) {
                const refVidItem = (referenceImages || []).find((it: any) => it?.referenceType === 'REFERENCE_VIDEO');
                if (refVidItem) segRefs.push(refVidItem);
            }
            for (const sAudUrl of segAudioUrls) {
                segRefs.push({
                    referenceType: 'REFERENCE_AUDIO',
                    audioUrl: sAudUrl,
                    _preUploadedSeedanceAudio: true
                });
            }

            const segMeta: any = { _isInternalAvatarSegment: true };
            const segVideoB64 = await this.generateVideoUModelverse(
                segPrompt,
                aspectRatio,
                segRefs,
                segRequestDurInt,
                seed !== undefined ? seed + segIndex : undefined,
                model,
                resolution,
                segMeta
            );

            const hasMorePlanned = segEndSample < totalSamples - minTailSamples;
            const probeRes = await this._probeSegmentAndExtractFrame(segVideoB64, segSpeechDurSec);

            if (hasMorePlanned || (probeRes.durationSec > 0 && probeRes.durationSec < segSpeechDurSec - 0.35 && segIndex < 19)) {
                const actualCoveredSec =
                    probeRes.durationSec > 0
                        ? Math.min(segSpeechDurSec, probeRes.durationSec)
                        : segSpeechDurSec;
                if (probeRes.frameCdnUrl) {
                    currentFirstFrameUrl = probeRes.frameCdnUrl;
                }
                collectedSegments.push({
                    videoSource: segVideoB64,
                    trimDuration: actualCoveredSec
                });
                audioCursorSample += Math.max(
                    Math.floor(0.5 * sampleRate),
                    Math.round(actualCoveredSec * sampleRate)
                );
            } else {
                collectedSegments.push({
                    videoSource: segVideoB64,
                    trimDuration: segSpeechDurSec
                });
                audioCursorSample = totalSamples;
            }

            segIndex++;
        }

        // 4. Hợp nhất tất cả phân đoạn + lồng 100% âm thanh gốc (.wav / .mp3) và cắt chuẩn độ dài (vd: 22.06s)
        const electronWin = typeof window !== 'undefined' ? (window as any) : null;
        if (electronWin?.electron?.composeAvatarVideo) {
            const composed = await electronWin.electron.composeAvatarVideo({
                segments: collectedSegments,
                audioSources: originalAudioSources,
                targetDurationSec: exactDurationSec
            });
            if (composed?.success && composed.base64) {
                if (outMeta) {
                    outMeta.duration = composed.duration || exactDurationSec;
                    outMeta.url = null;
                }
                console.log(`[SeedanceAvatar] Hoàn tất ghép ${collectedSegments.length} phân đoạn + lồng giọng đọc gốc chuẩn ${Number(composed.duration || exactDurationSec).toFixed(2)}s!`);
                return composed.base64;
            }
            console.warn('[SeedanceAvatar] composeAvatarVideo không thành công, trả về phân đoạn đầu:', composed?.error);
        }

        if (outMeta) {
            outMeta.duration = exactDurationSec;
            outMeta.url = null;
        }
        return collectedSegments[0]?.videoSource || '';
    }

    /**
     * Chuẩn hóa các nguồn giọng đọc (.mp3 / .wav / local file / base64 / URL) thành danh sách URL HTTPS
     * chuẩn WAV PCM 16kHz (mỗi đoạn đảm bảo nằm trong [2.15s, 14.5s], < 15MB theo đúng giới hạn Volcengine Seedance)
     * để điều khiển khẩu hình (lip-sync) cho tính năng AI Avatar.
     */
    private async prepareSeedanceReferenceAudioUrls(
        audioItems: any[],
        maxTotalDurationSec: number
    ): Promise<{ urls: string[]; durationSec: number }> {
        const resultUrls: string[] = [];
        if (!Array.isArray(audioItems) || audioItems.length === 0) {
            return { urls: [], durationSec: 0 };
        }

        // Đường dẫn nhanh khi _generateSeedanceAvatarMultiSegment đã cắt và tải sẵn WAV của từng phân đoạn
        const preUploaded = audioItems.filter((it: any) => it?._preUploadedSeedanceAudio && it?.audioUrl);
        if (preUploaded.length === audioItems.length) {
            return {
                urls: preUploaded.map((it: any) => String(it.audioUrl)),
                durationSec: 0
            };
        }

        const targetRate = 16000;
        const decodedSegments: Float32Array[] = [];
        let fallbackRawUploads: { src: string; mime: string }[] = [];

        const AudioCtx =
            typeof window !== 'undefined'
                ? ((window as any).AudioContext || (window as any).webkitAudioContext)
                : null;
        const audioCtx: AudioContext | null = AudioCtx ? new AudioCtx() : null;

        try {
            for (const item of audioItems) {
                const rawSrc: string =
                    item?.audioUrl ||
                    item?.image?.imageBytes ||
                    (typeof item === 'string' ? item : '');
                if (!rawSrc) continue;
                const mimeHint = String(
                    item?.mimeType ||
                    (rawSrc.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg')
                );

                if (rawSrc.startsWith('asset://')) {
                    resultUrls.push(rawSrc);
                    continue;
                }

                const arrBuf = await this._loadRawAudioBuffer(rawSrc);
                if (arrBuf && arrBuf.byteLength > 0 && audioCtx) {
                    try {
                        const decoded = await audioCtx.decodeAudioData(arrBuf.slice(0));
                        const srcRate = decoded.sampleRate || 44100;
                        const numCh = decoded.numberOfChannels || 1;
                        const srcLen = decoded.length;
                        const outLen = Math.max(1, Math.round((srcLen * targetRate) / srcRate));
                        const mono = new Float32Array(outLen);

                        const chData: Float32Array[] = [];
                        for (let c = 0; c < numCh; c++) {
                            chData.push(decoded.getChannelData(c));
                        }

                        const ratio = srcRate / targetRate;
                        for (let i = 0; i < outLen; i++) {
                            const srcPos = i * ratio;
                            const idx0 = Math.min(srcLen - 1, Math.floor(srcPos));
                            const idx1 = Math.min(srcLen - 1, idx0 + 1);
                            const frac = srcPos - idx0;
                            let sum = 0;
                            for (let c = 0; c < numCh; c++) {
                                const v0 = chData[c][idx0] || 0;
                                const v1 = chData[c][idx1] || 0;
                                sum += v0 + (v1 - v0) * frac;
                            }
                            mono[i] = sum / numCh;
                        }
                        decodedSegments.push(mono);
                        continue;
                    } catch (decodeErr) {
                        console.warn('[SeedanceAudio] Không giải mã được PCM qua AudioContext, chuyển sang upload nguyên bản:', decodeErr);
                    }
                }

                fallbackRawUploads.push({ src: rawSrc, mime: mimeHint });
            }
        } finally {
            if (audioCtx && typeof audioCtx.close === 'function') {
                try {
                    await audioCtx.close();
                } catch {
                    // ignore close error
                }
            }
        }

        let detectedDurationSec = 0;

        if (decodedSegments.length > 0) {
            const totalRawSamples = decodedSegments.reduce((acc, s) => acc + s.length, 0);
            const maxAllowedSamples = Math.floor(Math.max(4, maxTotalDurationSec) * targetRate);
            const cappedSamples = Math.min(totalRawSamples, maxAllowedSamples);
            detectedDurationSec = cappedSamples / targetRate;

            // Đệm khoảng lặng cuối tối thiểu 2.15s nếu câu thoại quá ngắn (< 2s) để không bị Volcengine từ chối,
            // đồng thời bảo toàn mốc t = 0.00s khớp với track thoại gốc.
            const minValidSamples = Math.ceil(2.15 * targetRate);
            const finalLen = Math.max(cappedSamples, minValidSamples);
            const merged = new Float32Array(finalLen);
            let writePos = 0;
            for (const seg of decodedSegments) {
                if (writePos >= cappedSamples) break;
                const copyLen = Math.min(seg.length, cappedSamples - writePos);
                merged.set(seg.subarray(0, copyLen), writePos);
                writePos += copyLen;
            }

            // Giới hạn mỗi tệp Audio của Volcengine là [2s, 15s] -> chia đều thành các đoạn <= 14.5s
            const maxChunkSamples = Math.floor(14.5 * targetRate);
            const numChunks = Math.max(1, Math.ceil(finalLen / maxChunkSamples));
            const evenChunkSamples = Math.ceil(finalLen / numChunks);

            for (let idx = 0; idx < numChunks; idx++) {
                const start = idx * evenChunkSamples;
                const end = Math.min(finalLen, start + evenChunkSamples);
                if (end <= start) break;
                const slice = merged.subarray(start, end);
                const wavDataUri = this._encodeMonoPcm16WavDataUri(slice, targetRate);
                const sliceHash = GenaiService.computeVolceSourceHash(wavDataUri);
                const uploadedUrl = await this.uploadBase64ToCdn(
                    wavDataUri,
                    `seedance_avatar_${sliceHash}_p${idx + 1}.wav`,
                    'audios'
                );
                resultUrls.push(uploadedUrl || wavDataUri);
            }
        }

        // Dự phòng cho các tệp không giải mã được qua WebAudio
        for (const fb of fallbackRawUploads) {
            if (fb.src.startsWith('https://')) {
                resultUrls.push(fb.src);
                continue;
            }
            const arrBuf = await this._loadRawAudioBuffer(fb.src);
            if (arrBuf && arrBuf.byteLength > 0) {
                const bytes = new Uint8Array(arrBuf);
                const chunkSize = 0x8000;
                const parts: string[] = [];
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
                    parts.push(String.fromCharCode.apply(null, Array.from(sub)));
                }
                const cleanMime = fb.mime.includes('wav') ? 'audio/wav' : 'audio/mpeg';
                const ext = cleanMime === 'audio/wav' ? 'wav' : 'mp3';
                const dataUri = `data:${cleanMime};base64,${btoa(parts.join(''))}`;
                const h = GenaiService.computeVolceSourceHash(dataUri);
                const uploaded = await this.uploadBase64ToCdn(dataUri, `seedance_voice_${h}.${ext}`, 'audios');
                resultUrls.push(uploaded || dataUri);
            }
        }

        return {
            urls: resultUrls,
            durationSec: detectedDurationSec
        };
    }

    public get googleAi(): GoogleGenAI | null {
        if (!this._aiInstance && !this.isUModelverseEnabled()) {
            this.syncConfigFromStorage();
        }
        return this._aiInstance || null;
    }

    private getSettingsFromStorage(): any {
        // [Refactor 2026-11-11] Settings chi doc tu server (cache RAM cua du lieu server).
        return getSettings() || {};
    }

    /** Tóm tắt ngắn gọn lỗi của một API Key để hiển thị trong thông báo tổng hợp */
    private summarizeKeyError(err: any): string {
        const msg = String(err?.message || err || '');
        if (msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') || msg.includes('API key not valid') || msg.includes('UNAUTHENTICATED') || msg.includes('401')) {
            return 'bị Google từ chối, HTTP 401';
        }
        if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
            return 'không có quyền, HTTP 403';
        }
        const codeMatch = msg.match(/"code"\s*:\s*(\d{3})/);
        if (codeMatch) return `HTTP ${codeMatch[1]}`;
        return msg.length > 80 ? msg.substring(0, 80) + '...' : (msg || 'không rõ lỗi');
    }

    /**
     * [PATCH 2026-10-22] Trích xuất số giây Google yêu cầu chờ (RetryInfo) từ lỗi 429 Rate Limit.
     * Hỗ trợ cả message dạng JSON (ApiError của @google/genai) lẫn text thuần ("Please retry in 38s" / "3h35m40s").
     * Trả về -1 nếu không xác định được.
     */
    private extractRetrySeconds(error: any): number {
        try {
            const msg = typeof error?.message === 'string' ? error.message : String(error || '');
            if (!msg) return -1;
            const jsonStart = msg.indexOf('{');
            if (jsonStart !== -1) {
                try {
                    const parsed = JSON.parse(msg.slice(jsonStart));
                    const details = parsed?.error?.details || [];
                    for (const d of details) {
                        const rd = d?.retryDelay;
                        if (rd) {
                            const m = String(rd).trim().match(/^([\d.]+)s$/);
                            if (m) return Math.ceil(parseFloat(m[1]));
                        }
                    }
                } catch (e) {}
            }
            const hm = msg.match(/retry in (\d+)h(\d+)m([\d.]+)s/i);
            if (hm) return Math.ceil(parseInt(hm[1], 10) * 3600 + parseInt(hm[2], 10) * 60 + parseFloat(hm[3]));
            const sm = msg.match(/retry in ([\d.]+)s/i);
            if (sm) return Math.ceil(parseFloat(sm[1]));
        } catch (e) {}
        return -1;
    }

    private sleep(ms: number, signal?: AbortSignal): Promise<void> {
        if (signal?.aborted) {
            return Promise.reject(new DOMException('Đã hủy yêu cầu AI.', 'AbortError'));
        }
        return new Promise<void>((resolve, reject) => {
            const onAbort = () => {
                clearTimeout(timer);
                reject(new DOMException('Đã hủy yêu cầu AI.', 'AbortError'));
            };
            const timer = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }

    private isAbortError(err: any, signal?: AbortSignal): boolean {
        return Boolean(
            signal?.aborted ||
            err?.name === 'AbortError' ||
            String(err?.message || err || '').toLowerCase().includes('aborted') ||
            String(err?.message || err || '').includes('Đã hủy yêu cầu AI')
        );
    }

    private syncConfigFromStorage() {
        try {
            const settings = this.getSettingsFromStorage();

            const isPro = this._userService.isPro();

            // Cập nhật cấu hình Mì Tôm AI (dùng độc lập theo cấu hình người dùng, không phụ thuộc gói tài khoản)
            this._enableUmodelverse = settings.enableUmodelverse === true;
            this._umodelverseUrl = settings.umodelverseUrl?.trim() || '';
            this._umodelverseKey = settings.umodelverseKey?.trim() || '';
            this._umodelverseChatModel = settings.umodelverseChatModel?.trim() || '';
            this._umodelverseImageModel = settings.umodelverseImageModel?.trim() || '';
            this._umodelverseVideoModel = settings.umodelverseVideoModel?.trim() || '';
            this._geminiTextModel = settings.geminiTextModel?.trim() || '';

            // [PATCH] Model da bi Google khai tu ma van duoc luu trong cai dat se bi bo qua de he thong dung mac dinh con song
            const deadGeminiModels = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.6-flash'];
            for (const cfgKey of ['Chat', 'Image', 'Video'] as const) {
                const field = ('_umodelverse' + cfgKey + 'Model') as keyof this;
                const val = String(this[field] || '').toLowerCase();
                if (val && deadGeminiModels.includes(val)) {
                    console.warn(`[GenaiService] Model Mì Tôm AI ${cfgKey.toLowerCase()} cai dat (${val}) da bi khai tu, tu dong bo qua de dung model mac dinh.`);
                    (this as any)[field] = '';
                }
            }

            // Nếu umodelverseUrl bị thiếu giao thức, thêm vào (mặc định https)
            if (this._umodelverseUrl && !this._umodelverseUrl.startsWith('http')) {
                this._umodelverseUrl = 'https://' + this._umodelverseUrl;
            }
            // Chuẩn hoá URL: Tự động loại bỏ các path phụ đuôi như /v1/chat/completions, /chat/completions...
            this._umodelverseUrl = this._umodelverseUrl
                .replace(/\/v1\/chat\/completions\/?$/i, '')
                .replace(/\/chat\/completions\/?$/i, '')
                .replace(/\/v1beta\/?$/i, '');
            if (this._umodelverseUrl.endsWith('/')) {
                this._umodelverseUrl = this._umodelverseUrl.slice(0, -1);
            }

            const allKeys = settings.secretKey ? settings.secretKey.split(';').map((k: string) => k.trim()).filter((k: string) => k) : [];
            // Tài khoản Miễn phí dùng tối đa 1 Gemini API Key; tài khoản Pro hỗ trợ xoay vòng nhiều key
            const keys = isPro ? allKeys : allKeys.slice(0, 1);

            if (keys.length > 0) {
                // Chọn ngẫu nhiên một key trong mảng để tránh Rate Limit (429)
                const randomKey = keys[Math.floor(Math.random() * keys.length)];
                if (randomKey !== this._currentKey || !this._aiInstance) {
                    this._currentKey = randomKey;
                    this._aiInstance = new GoogleGenAI({ apiKey: randomKey });
                    console.log("GenaiService: Đã đổi sang API Key mới (Random Load Balancing).");
                }
            } else {
                this._currentKey = '';
                this._aiInstance = undefined;
            }
        } catch (e) {
            console.error("GenaiService: Lỗi parse settings từ localStorage", e);
            this._currentKey = '';
            this._enableUmodelverse = false;
            this._umodelverseUrl = '';
            this._umodelverseKey = '';
            this._umodelverseChatModel = '';
            this._umodelverseImageModel = '';
            this._umodelverseVideoModel = '';
            this._geminiTextModel = '';
        }
    }

    public isUModelverseEnabled(): boolean {
        this.syncConfigFromStorage();
        return this._enableUmodelverse && !!this._umodelverseUrl;
    }

    public isAiAgentEnabled(): boolean {
        if (!this._userService.canAccessPlugins(this._getActiveUser())) {
            return false;
        }
        const settings = this.getSettingsFromStorage();
        return settings?.enableAiAgent === true;
    }

    public async getAiAgentRuntimeConfig(): Promise<{ enabled: boolean; cliEngine: string; cliModel: string }> {
        const settingsRaw = this.getSettingsFromStorage();
        const canUsePlugins = this._userService.canAccessPlugins(this._getActiveUser());
        let enabled = canUsePlugins && settingsRaw?.enableAiAgent === true;
        let cliEngine = String(settingsRaw?.aiAgentCliEngine || 'auto');
        let cliModel = String(settingsRaw?.aiAgentModel || '').trim();
        if (cliModel === 'default' || cliModel === 'agent') cliModel = '';
        if (canUsePlugins && (window as any).electronAPI?.getPluginsStatus) {
            try {
                const list = await (window as any).electronAPI.getPluginsStatus();
                const aiAgent = list?.find((p: any) => p.id === 'ai_agent');
                if (aiAgent && aiAgent.enabled === null && settingsRaw?.enableAiAgent !== undefined) {
                    // Máy chưa có config: dùng trạng thái server
                    enabled = canUsePlugins && settingsRaw.enableAiAgent === true;
                } else if (aiAgent && aiAgent.enabled !== null && aiAgent.enabled !== undefined) {
                    enabled = aiAgent.enabled === true;
                }
                if (!settingsRaw?.aiAgentCliEngine && aiAgent?.cliEngine) {
                    cliEngine = String(aiAgent.cliEngine);
                }
            } catch (_) {}
        }
        return { enabled, cliEngine, cliModel };
    }

    public async getActiveAiProviderLabel(bypassAiAgent = false): Promise<string> {
        const agentCfg = await this.getAiAgentRuntimeConfig();
        if (agentCfg.enabled && !bypassAiAgent) {
            const engLabel = agentCfg.cliEngine === 'agy' ? 'AGY CLI' : (agentCfg.cliEngine === 'claude' ? 'Claude CLI' : 'AGY / Claude CLI');
            const modelLabel = agentCfg.cliModel ? ` · ${agentCfg.cliModel}` : '';
            return `AI Agent cục bộ (${engLabel}${modelLabel})`;
        }
        if (this.isUModelverseEnabled()) {
            return 'Mì Tôm AI';
        }
        return 'Google Gemini API';
    }

    public isAiAvailable(): boolean {
        const settings = this.getSettingsFromStorage();
        const hasUmodelverse = this.isUModelverseEnabled();
        const hasAiAgent = this.isAiAgentEnabled();
        const hasSecretKey = !!(settings?.secretKey && settings.secretKey.trim());
        return hasUmodelverse || hasAiAgent || hasSecretKey;
    }

    public hasGoogleStudioKey(): boolean {
        const settings = this.getSettingsFromStorage();
        return !!(settings?.secretKey && String(settings.secretKey).trim());
    }

    public get umodelverseUrl(): string {
        this.syncConfigFromStorage();
        return this._umodelverseUrl;
    }
    public get umodelverseKey(): string {
        this.syncConfigFromStorage();
        return this._umodelverseKey;
    }
    public get umodelverseChatModel(): string {
        this.syncConfigFromStorage();
        return this._umodelverseChatModel;
    }
    public get umodelverseImageModel(): string {
        this.syncConfigFromStorage();
        return this._umodelverseImageModel;
    }
    public get umodelverseVideoModel(): string {
        this.syncConfigFromStorage();
        return this._umodelverseVideoModel;
    }

    /** Base URL đang trỏ thẳng tới API gốc của Anthropic (api.anthropic.com) hay không. */
    public static isAnthropicDirectUrl(url: string): boolean {
        try {
            const raw = (url || '').trim();
            const host = new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname.toLowerCase();
            return host === 'api.anthropic.com';
        } catch {
            return false;
        }
    }

    /**
     * Header xác thực cho Mì Tôm AI. API gốc Anthropic dùng x-api-key + anthropic-version
     * (kèm cờ cho phép gọi thẳng từ renderer để không dính CORS), các proxy khác dùng Bearer.
     */
    public static buildUModelverseHeaders(url: string, key: string, withJson = true): Record<string, string> {
        const headers: Record<string, string> = {};
        if (withJson) headers['Content-Type'] = 'application/json';
        if (GenaiService.isAnthropicDirectUrl(url)) {
            headers['x-api-key'] = key;
            headers['anthropic-version'] = '2023-06-01';
            headers['anthropic-dangerous-direct-browser-access'] = 'true';
        } else {
            headers['Authorization'] = `Bearer ${key}`;
        }
        return headers;
    }

    /** Các Base URL mà model Claude phải đi theo chuẩn OpenAI (/chat/completions) vì proxy không có /messages. */
    private static _claudeOpenAiFallbackBases = new Set<string>();
    /** Ghi nhớ các cặp base|model mà proxy từ chối tham số điều khiển suy luận (thinking / enable_thinking / reasoning_effort). */
    private static _unsupportedThinkingParamKeys = new Set<string>();
    /** Ghi nhớ các cặp base|model từng cạn max_tokens khi suy luận để tự động tắt deep-thinking ngay từ lượt gọi đầu. */
    private static _forceDisableThinkingModels = new Set<string>();

    /**
     * Chuẩn hoá Base URL cho mọi dịch vụ tương thích OpenAI.
     * - versioned: gốc đã gồm phiên bản API, dùng để nối /chat/completions, /models, /images/..., /messages.
     *   Nếu Base URL đã có đoạn phiên bản (/v1, /v3, /v4, /v1beta/openai...) thì giữ nguyên, chưa có thì gắn /v1.
     * - root: phần đứng trước đoạn phiên bản (dùng cho đường riêng như /v1beta/models/... của Gemini, /v1/{model} của Mì Tôm).
     */
    public static resolveApiBase(url: string): { versioned: string; root: string } {
        let base = (url || '').trim();
        if (base && !/^https?:\/\//i.test(base)) base = 'https://' + base;
        base = base.replace(/\/+$/, '')
            .replace(/\/chat\/completions$/i, '')
            .replace(/\/messages$/i, '')
            .replace(/\/models$/i, '')
            .replace(/\/+$/, '');
        let origin = base;
        let segments: string[] = [];
        try {
            const parsed = new URL(base);
            origin = parsed.origin;
            segments = parsed.pathname.split('/').filter(Boolean);
        } catch {
            return { versioned: `${base}/v1`, root: base };
        }
        const versionIdx = segments.findIndex(seg => /^v\d+[a-z0-9.]*$/i.test(seg));
        if (versionIdx < 0) {
            return { versioned: `${base}/v1`, root: base };
        }
        const rootPath = segments.slice(0, versionIdx).join('/');
        return { versioned: base, root: rootPath ? `${origin}/${rootPath}` : origin };
    }

    public async getUModelverseModels(): Promise<string[]> {
        this.syncConfigFromStorage();
        if (!this.isUModelverseEnabled()) {
            return [];
        }
        try {
            const modelsEndpoint = `${GenaiService.resolveApiBase(this._umodelverseUrl).versioned}/models`;
            const modelsCacheKey = `${modelsEndpoint}|${GenaiService.computeKeyFingerprint(this._umodelverseKey)}`;
            const cached = GenaiService._modelsListCache.get(modelsCacheKey);
            if (cached && cached.expiresAt > Date.now()) {
                return cached.ids;
            }
            const modelsRes = await fetch(modelsEndpoint, {
                method: 'GET',
                headers: GenaiService.buildUModelverseHeaders(this._umodelverseUrl, this._umodelverseKey, false)
            });
            if (modelsRes.ok) {
                const modelsData = await modelsRes.json();
                if (modelsData && Array.isArray(modelsData.data)) {
                    const ids = modelsData.data.map((m: any) => m.id).filter(Boolean);
                    GenaiService._modelsListCache.set(modelsCacheKey, {
                        ids,
                        expiresAt: Date.now() + 60000
                    });
                    return ids;
                }
            }
        } catch (e) {
            console.error("[GenAIService] Error fetching models from UModelverse:", e);
        }
        return [];
    }

    isLoadingFor(scope: Scope): boolean {
        const m = this._scopes();
        return (m[String(scope)] ?? 0) > 0;
    }

    private _start(scope?: Scope) {
        this._active.update(n => n + 1);
        if (scope !== undefined) {
            const k = String(scope);
            const next = { ...this._scopes() };
            next[k] = (next[k] ?? 0) + 1;
            this._scopes.set(next);
        }
    }

    private _stop(scope?: Scope) {
        this._active.update(n => Math.max(0, n - 1));
        if (scope !== undefined) {
            const k = String(scope);
            const next: Record<string, number> = { ...this._scopes() };
            next[k] = Math.max(0, (next[k] ?? 1) - 1);
            if (next[k] === 0) delete next[k];
            this._scopes.set(next);
        }
    }

    async generateContent(
        params: GenerateContentParameters,
        scope?: Scope
    ): Promise<GenerateContentResponse> {
        this.syncConfigFromStorage();

        // Chuẩn hóa params.contents nếu caller truyền mảng Part phẳng [{ text }, { inlineData }] thay vì [{ role: 'user', parts: [...] }]
        if (Array.isArray(params.contents) && params.contents.length > 0) {
            const firstItem: any = params.contents[0];
            if (
                firstItem &&
                typeof firstItem === 'object' &&
                !Array.isArray(firstItem.parts) &&
                (firstItem.text !== undefined || firstItem.inlineData !== undefined || firstItem.fileData !== undefined)
            ) {
                params = {
                    ...params,
                    contents: [{ role: 'user', parts: params.contents as any }]
                };
            }
        }

        // Chuẩn hóa toàn bộ tệp đính kèm (PDF văn bản, PDF scan/ảnh, DOCX, TXT/MD/CSV/JSON, ảnh thiếu MIME)
        // ngay phía client để cả Mì Tôm AI (OpenAI/Anthropic/Gemini proxy) lẫn Gemini API Key đều đọc đầy đủ.
        const isMediaGenOnly =
            Boolean(params.config?.responseModalities?.includes('VIDEO')) ||
            Boolean(params.config?.responseModalities?.includes('IMAGE')) ||
            (params.config as any)?.isImageEdit === true;
        try {
            await this._convertPdfAttachmentsToText(params, isMediaGenOnly);
        } catch (e) {
            console.warn('[GenaiService] Lỗi tiền xử lý tệp đính kèm trước khi gửi AI:', e);
        }

        // [PATCH] Luoi an toan: cac model Gemini da bi Google khai tu (404 NOT_FOUND) se tu dong nang len model hien hanh
        const deprecatedGeminiModels = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.6-flash'];
        const hasCustomModality = !!params.config?.responseModalities?.length;
        if (params.model && !hasCustomModality && deprecatedGeminiModels.includes(String(params.model).toLowerCase())) {
            console.warn(`[GenaiService] Model ${params.model} da ngung hoat dong tren Google, tu dong chuyen sang gemini-3.8-flash.`);
            params.model = 'gemini-3.8-flash';
        }

        // Restore model compatibility with existing UModelverse config
        const bypassModelOverride = (params.config as any)?.bypassModelOverride === true;
        const settingsRaw = this.getSettingsFromStorage();
        const canUsePlugins = this._userService.canAccessPlugins(this._getActiveUser());
        let isAiAgentActive = canUsePlugins && settingsRaw?.enableAiAgent === true;
        if (canUsePlugins && (window as any).electronAPI && (window as any).electronAPI.getPluginsStatus) {
            try {
                const list = await (window as any).electronAPI.getPluginsStatus();
                const aiAgent = list?.find((p: any) => p.id === 'ai_agent');
                if (aiAgent && aiAgent.enabled === null && settingsRaw?.enableAiAgent !== undefined) {
                    // Máy chưa có config: dùng trạng thái server
                    isAiAgentActive = settingsRaw.enableAiAgent === true;
                } else if (aiAgent && aiAgent.enabled !== null && aiAgent.enabled !== undefined) {
                    // Máy có config cục bộ: trạng thái máy là nguồn chân lý (kể cả false)
                    isAiAgentActive = aiAgent.enabled === true;
                }
            } catch(e) {}
        }

        const isVideoRequest = params.config?.responseModalities?.includes('VIDEO');
        const isImageRequest = params.config?.responseModalities?.includes('IMAGE');
        const isImageEdit = (params.config as any)?.isImageEdit === true;
        const strictProvider = (params.config as any)?.strictProvider as ('ai_agent' | 'mitom' | 'google_studio' | undefined);
        const bypassAiAgent = (params.config as any)?.bypassAiAgent === true || (!!strictProvider && strictProvider !== 'ai_agent');
        const bypassUModelverse = (params.config as any)?.bypassUModelverse === true || (!!strictProvider && strictProvider !== 'mitom');

        const isUModelverse = this.isUModelverseEnabled();
        const willUseAiAgent = isAiAgentActive && !isVideoRequest && !bypassAiAgent;
        const willUseUModelverse = isUModelverse && !bypassUModelverse;

        // Lưu model gốc trước khi áp model của Mì Tôm AI để giữ đúng model cho AI Agent (Tầng 1) và Gemini fallback (Tầng 3)
        if (willUseUModelverse && !willUseAiAgent) {
            // Khi Mì Tôm AI được bật (và không dùng AI Agent trước), áp dụng model của Mì Tôm AI
            if ((isImageRequest || isImageEdit) && this._umodelverseImageModel && !bypassModelOverride) {
                params.model = this._umodelverseImageModel;
            } else if (isImageRequest && !isImageEdit && (!params.model || params.model.includes('gemini-') && !params.model.includes('image') || params.model.includes('claude'))) {
                params.model = this._umodelverseImageModel || 'dall-e-3';
            } else if (!bypassModelOverride && !isImageEdit) {
                if (params.model?.startsWith('gemini-3.8-flash') || params.model?.startsWith('gemini-3.7-flash')) {
                    if (this._umodelverseChatModel) {
                        params.model = this._umodelverseChatModel;
                    }
                } else if (
                    params.model === 'imagen-3.0-generate-001' ||
                    params.model === 'imagen-3.0-generate-002' ||
                    params.model === 'gemini-3-pro-image-preview' ||
                    params.model === 'gemini-3-pro-image' ||
                    params.model?.includes('image') ||
                    params.model?.includes('imagen')
                ) {
                    params.model = this._umodelverseImageModel || 'dall-e-3';
                }
            }
        } else if (
            isImageRequest &&
            !isImageEdit &&
            !willUseAiAgent &&
            !willUseUModelverse &&
            (!params.model || (params.model.includes('gemini-') && !params.model.includes('image')) || params.model.includes('claude'))
        ) {
            params.model = 'imagen-3.0-generate-002';
        }

        this._start(scope);
        try {
            const abortSignal: AbortSignal | undefined = (params.config as any)?.abortSignal || (params.config as any)?.signal;
            const throwIfAborted = () => {
                if (abortSignal?.aborted) {
                    throw new DOMException('Đã hủy yêu cầu AI.', 'AbortError');
                }
            };
            throwIfAborted();
            this.lastUsedProvider = '';
            let lastError: any = null;
            let aiAgentError: any = null;
            let umodelverseError: any = null;

            if (strictProvider === 'ai_agent' && !isAiAgentActive) {
                throw new Error('AI Agent Plugin chưa được bật hoặc chưa sẵn sàng CLI cục bộ trong Cài đặt -> Plugins.');
            }
            if (strictProvider === 'mitom' && !isUModelverse) {
                throw new Error('Mì Tôm AI chưa được bật hoặc chưa cấu hình URL / API Key trong Cài đặt.');
            }

            // 1. Tầng Ưu Tiên 1: AI Agent Plugin cục bộ (AGY CLI / Claude CLI) khi người dùng đã bật!
            if (willUseAiAgent) {
                try {
                    console.log('[GenaiService] Ưu tiên Tầng 1: AI Agent cục bộ (AGY / Claude CLI)...');
                    const agentRes = await this.generateWithAiAgent(params, scope);
                    return agentRes;
                } catch (agentErr: any) {
                    if (this.isAbortError(agentErr, abortSignal) || strictProvider === 'ai_agent') throw agentErr;
                    console.warn(`[GenaiService] Tầng 1 AI Agent cục bộ lỗi (${agentErr?.message || agentErr}). Đang chuyển sang tầng dự phòng...`);
                    aiAgentError = agentErr;
                    lastError = agentErr;
                }
            }

            throwIfAborted();

            // 2. Tầng Ưu Tiên 2 (và Tầng 1 cho Tạo Video): Mì Tôm AI / UModelverse
            if (willUseUModelverse) {
                try {
                    const uRes = await this.generateWithUModelverse(params);
                    this.lastUsedProvider = 'Mì Tôm AI';
                    return uRes;
                } catch (uErr: any) {
                    if (this.isAbortError(uErr, abortSignal) || strictProvider === 'mitom') throw uErr;
                    console.warn(`[GenaiService] Mì Tôm AI lỗi (${uErr?.message || uErr}).`);
                    // Tuyệt đối không fallback sang model nào khác nếu đang tạo Video bằng Mì Tôm AI!
                    if (isVideoRequest) {
                        throw uErr;
                    }
                    console.warn(`[GenaiService] Đang chuyển sang tầng dự phòng tiếp theo...`);
                    umodelverseError = uErr;
                    lastError = uErr;
                }
            }

            throwIfAborted();

            // Nếu là yêu cầu tạo Video nhưng Mì Tôm AI không khả dụng hoặc bị lỗi, dừng lại ngay, không nhảy sang Gemini Studio
            if (isVideoRequest) {
                throw lastError || new Error("Không thể tạo video: Mì Tôm AI bị lỗi hoặc chưa được cấu hình. Vui lòng kiểm tra lại cấu hình hoặc model.");
            }

            // 3. Tầng Dự Phòng 3: Gemini Studio mặc định của app (Google AI API Key)
            const keys = settingsRaw?.secretKey ? settingsRaw.secretKey.split(';').map((k: string) => k.trim()).filter((k: string) => k) : [];

            if (keys.length === 0) {
                console.error("API Key is missing in localStorage.");
                throw lastError || new Error("Google Studio API Key chưa được cấu hình trong Cài đặt.");
            }

            // Xáo trộn mảng keys để random load balancing
            const shuffledKeys = [...keys].sort(() => Math.random() - 0.5);
            if (this._currentKey && shuffledKeys.includes(this._currentKey)) {
                shuffledKeys.splice(shuffledKeys.indexOf(this._currentKey), 1);
                shuffledKeys.unshift(this._currentKey);
            }

            const keyRetryCounts: Record<string, number> = {};
            // Ghi lại lỗi của từng key để báo tổng hợp khi tất cả đều thất bại
            const keyFailures: { key: string; error: any }[] = [];
            let consecutive503Keys = 0;
            for (let i = 0; i < shuffledKeys.length; i++) {
                throwIfAborted();
                const key = shuffledKeys[i];
                    try {
                        let aiInstance = this._aiInstance;
                        if (key !== this._currentKey || !aiInstance) {
                            aiInstance = new GoogleGenAI({ apiKey: key });
                        }

                        let googleModel = params.model;
                        if (!googleModel || googleModel === 'agent') {
                            googleModel = (isImageEdit || isImageRequest) ? 'gemini-3.1-flash-image-preview' : (this._geminiTextModel || 'gemini-3.8-flash');
                        }
                        const candidateGoogleModels = (isImageEdit || isImageRequest) ? [
                            googleModel,
                            'gemini-3.1-flash-image-preview',
                            'gemini-2.5-flash-image',
                            'gemini-3-pro-image-preview'
                        ].filter((v, idx, arr) => arr.indexOf(v) === idx && v && v.startsWith('gemini-')) : [
                            this._geminiTextModel || googleModel,
                            googleModel,
                            'gemini-3.8-flash',
                            'gemini-3.7-flash',
                            'gemini-3-flash-preview',
                            'gemini-2.5-flash'
                        ].filter((v, idx, arr) => arr.indexOf(v) === idx && v && (v.startsWith('gemini-') || v.startsWith('tunedModels/')));

                        // Lọc sạch config chuẩn cho Google GenAI SDK (không ép maxOutputTokens=8192 làm nghẽn suy luận trên Gemini 2.5/3.x)
                        const cleanConfig: any = {};
                        const googleDisableThinking = !isImageRequest && !isImageEdit && (params.config as any)?.disableThinking === true;
                        if (params.config) {
                            if (params.config.maxOutputTokens && params.config.maxOutputTokens !== 8192) {
                                cleanConfig.maxOutputTokens = params.config.maxOutputTokens;
                            }
                            if (params.config.temperature !== undefined) cleanConfig.temperature = params.config.temperature;
                            if (params.config.topP !== undefined) cleanConfig.topP = params.config.topP;
                            if (params.config.topK !== undefined) cleanConfig.topK = params.config.topK;
                            if (params.config.systemInstruction) cleanConfig.systemInstruction = params.config.systemInstruction;
                            if (params.config.responseMimeType) cleanConfig.responseMimeType = params.config.responseMimeType;
                            if (params.config.responseSchema) cleanConfig.responseSchema = params.config.responseSchema;
                            if (params.config.responseModalities) cleanConfig.responseModalities = params.config.responseModalities;
                            if ((params.config as any).thinkingConfig) {
                                cleanConfig.thinkingConfig = (params.config as any).thinkingConfig;
                            }
                            // [PATCH 2026-10-17] Giữ nguyên imageConfig do editor gửi lên, chuẩn hóa imageSize dạng pixel (1920x1080) sang chuẩn Google (1K/2K/4K) để tránh lỗi HTTP 400
                            if ((params.config as any).imageConfig) {
                                const rawCfg = { ...(params.config as any).imageConfig };
                                const rawSz = String(rawCfg.imageSize || '');
                                const pxm = rawSz.match(/^(\d+)x(\d+)$/);
                                if (pxm) {
                                    const maxPx = Math.max(parseInt(pxm[1], 10), parseInt(pxm[2], 10));
                                    rawCfg.imageSize = maxPx >= 3500 ? '4K' : (maxPx >= 1900 ? '2K' : '1K');
                                }
                                cleanConfig.imageConfig = rawCfg;
                            }
                        }

                        const sanitizedGoogleContents = this._sanitizeContentsForGoogleSdk(params.contents);
                        let result;
                        let googleErr: any = null;
                        for (const m of candidateGoogleModels) {
                            throwIfAborted();
                            let attempt = 0;
                            let stripThinkingForModel = false;
                            while (true) {
                                throwIfAborted();
                                try {
                                    const perModelConfig: any = { ...cleanConfig };
                                    if (abortSignal) {
                                        perModelConfig.abortSignal = abortSignal;
                                    }
                                    if (googleDisableThinking && !stripThinkingForModel && !perModelConfig.thinkingConfig) {
                                        perModelConfig.thinkingConfig = {
                                            thinkingBudget: m.toLowerCase().includes('pro') ? 1024 : 0
                                        };
                                    }
                                    result = await aiInstance.models.generateContent({
                                        ...params,
                                        contents: sanitizedGoogleContents,
                                        model: m,
                                        config: Object.keys(perModelConfig).length > 0 ? perModelConfig : undefined
                                    });

                                    // Nếu Gemini chạm MAX_TOKENS trong quá trình suy luận mà chưa sinh ra text, tự động thử lại ngay với thinkingBudget tối thiểu
                                    const cand = result?.candidates?.[0];
                                    const nonThoughtText = (cand?.content?.parts || [])
                                        .filter((p: any) => p?.text && !p?.thought)
                                        .map((p: any) => p.text)
                                        .join('');
                                    const hasMediaOrFn = (cand?.content?.parts || []).some(
                                        (p: any) => Boolean(p?.inlineData || p?.functionCall)
                                    );
                                    if (cand?.finishReason === 'MAX_TOKENS' && !nonThoughtText && !hasMediaOrFn) {
                                        throwIfAborted();
                                        console.warn(`[GenaiService] Model ${m} chạm MAX_TOKENS khi suy luận trên Google AI, tự động gửi lại ở chế độ trực tiếp...`);
                                        const retryCfg: any = { ...cleanConfig };
                                        if (abortSignal) {
                                            retryCfg.abortSignal = abortSignal;
                                        }
                                        delete retryCfg.maxOutputTokens;
                                        if (!stripThinkingForModel) {
                                            retryCfg.thinkingConfig = {
                                                thinkingBudget: m.toLowerCase().includes('pro') ? 1024 : 0
                                            };
                                        }
                                        result = await aiInstance.models.generateContent({
                                            ...params,
                                            contents: sanitizedGoogleContents,
                                            model: m,
                                            config: Object.keys(retryCfg).length > 0 ? retryCfg : undefined
                                        });
                                    }

                                    if (result) break;
                                } catch (mErr: any) {
                                    if (this.isAbortError(mErr, abortSignal)) throw mErr;
                                    googleErr = mErr;
                                    const mErrMsg = String(mErr?.message || mErr || '');
                                    // Model Gemini đời cũ (vd 1.5) không nhận thinkingConfig => tự bỏ thinkingConfig và gửi lại ngay
                                    if (!stripThinkingForModel && googleDisableThinking && (mErrMsg.includes('thinking') || mErrMsg.includes('thinkingBudget') || mErrMsg.includes('400'))) {
                                        stripThinkingForModel = true;
                                        continue;
                                    }
                                    const isM429 = mErrMsg.includes('429') || mErrMsg.includes('RESOURCE_EXHAUSTED');
                                    const mRetrySec = this.extractRetrySeconds(mErr);
                                    // [PATCH 2026-10-22] 429 Free Tier: Google trả kèm RetryInfo ngắn (vd 8s/38s).
                                    // Đợi đúng số giây đó rồi thử lại model, thay vì nhảy model/key ngay.
                                    if (isM429 && mRetrySec >= 0 && mRetrySec <= 90 && attempt < 2) {
                                        attempt++;
                                        console.warn(`[GenaiService] Model ${m} bị 429 Rate Limit trên Google AI, tự động đợi ${mRetrySec}s rồi thử lại (lần ${attempt}/2).`);
                                        await this.sleep(mRetrySec * 1000 + 500, abortSignal);
                                        continue;
                                    }
                                    console.warn(`[GenaiService] Model ${m} lỗi trên Google AI:`, mErr?.message || mErr);
                                    break;
                                }
                            }
                            if (result) break;
                        }
                        if (!result && googleErr) throw googleErr;

                        // Nếu thành công thì lưu lại key này làm key mặc định cho các lượt tiếp theo
                        if (key !== this._currentKey) {
                            this._currentKey = key;
                            this._aiInstance = aiInstance;
                            console.log(`GenaiService: Đã chuyển sang Key an toàn (${key.substring(0, 8)}...)`);
                        }
                        this.lastUsedProvider = 'Google Gemini API';
                        return result;
                    } catch (error: any) {
                        if (this.isAbortError(error, abortSignal)) throw error;
                        lastError = error;
                        const errMsg = String(error?.message || error || '');
                        const isErr429 = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED');
                        const isErr503 = /503|UNAVAILABLE|overloaded|high demand/i.test(errMsg);
                        const errRetrySec = this.extractRetrySeconds(error);

                        if (isErr503) {
                            consecutive503Keys++;
                            if (consecutive503Keys >= 2) {
                                const agentHint = aiAgentError ? ` (AI Agent cục bộ trước đó cũng lỗi: ${aiAgentError?.message || aiAgentError})` : '';
                                throw new Error(`Máy chủ Google Gemini đang quá tải (HTTP 503).${agentHint} Vui lòng thử lại sau ít giây hoặc kiểm tra cấu hình AI Agent / Mì Tôm AI.`);
                            }
                        } else {
                            consecutive503Keys = 0;
                        }

                        // [PATCH 2026-10-22] Retry thông minh cho Free Tier: Google trả kèm RetryInfo (vd: "Please retry in 38s").
                        // Nếu thời gian chờ ngắn (<= 90s), tự động đợi rồi thử lại đúng key đó thay vì bỏ qua ngay.
                        if (isErr429 && errRetrySec >= 0 && errRetrySec <= 90 && (keyRetryCounts[key] || 0) < 2) {
                            keyRetryCounts[key] = (keyRetryCounts[key] || 0) + 1;
                            console.warn(`GenaiService: API Key ${key.substring(0, 8)}... bị 429 Rate Limit, tự động đợi ${errRetrySec}s rồi thử lại (lần ${keyRetryCounts[key]}/2).`);
                            await this.sleep(errRetrySec * 1000 + 500, abortSignal);
                            i--; // thử lại cùng key này
                            continue;
                        }

                        console.warn(`GenaiService: Lỗi với API Key ${key.substring(0, 8)}... - Thử key tiếp theo nếu có.`, error);
                        keyFailures.push({ key, error });
                        // Nếu là lỗi cuối cùng thì tổng hợp lỗi của tất cả các key rồi ném ra ngoài
                        if (i === shuffledKeys.length - 1) {
                            const isQuotaErr = (e: any) => {
                                const m = String(e?.message || e || '');
                                return m.includes('429') || m.includes('RESOURCE_EXHAUSTED');
                            };
                            const quotaFailures = keyFailures.filter(f => isQuotaErr(f.error));
                            const otherFailures = keyFailures.filter(f => !isQuotaErr(f.error));

                            const priorParts: string[] = [];
                            if (aiAgentError) {
                                priorParts.push(`AI Agent lỗi: ${String(aiAgentError?.message || aiAgentError).slice(0, 140)}`);
                            }
                            if (umodelverseError) {
                                priorParts.push(`Mì Tôm AI lỗi: ${String(umodelverseError?.message || umodelverseError).slice(0, 140)}`);
                            }
                            const priorNote = priorParts.length > 0 ? ` [${priorParts.join(' | ')}]` : '';

                            // Có key hết hạn mức và có key lỗi khác: báo đủ cả hai nhóm
                            if (quotaFailures.length > 0 && otherFailures.length > 0) {
                                const otherDetail = otherFailures
                                    .map(f => `${f.key.substring(0, 8)}... (${this.summarizeKeyError(f.error)})`)
                                    .join('; ');
                                throw new Error(`Không còn API Key nào dùng được: ${quotaFailures.length}/${shuffledKeys.length} key đã hết hạn mức (HTTP 429), ${otherFailures.length} key lỗi khác: ${otherDetail}.${priorNote} Vui lòng chờ hạn mức được khôi phục hoặc thay các key bị lỗi.`);
                            }

                            // Tất cả đều hết hạn mức: giữ nguyên thông báo cũ
                            if (quotaFailures.length > 0) {
                                const finalRetrySec = this.extractRetrySeconds(quotaFailures[quotaFailures.length - 1].error);
                                if (finalRetrySec > 0 && finalRetrySec <= 3600) {
                                    const waitLabel = finalRetrySec >= 60 ? `${Math.ceil(finalRetrySec / 60)} phút` : `${finalRetrySec} giây`;
                                    throw new Error(`Tất cả ${shuffledKeys.length} API Key của bạn đều đã chạm trần hạn mức tạm thời (HTTP 429). Google yêu cầu đợi khoảng ${waitLabel} rồi thử lại.${priorNote}`);
                                }
                                throw new Error(`Tất cả ${shuffledKeys.length} API Key của bạn đều đã hết hạn mức (Quota Exceeded).${priorNote}`);
                            }

                            // Không key nào hết hạn mức mà tất cả đều lỗi khác
                            if (keyFailures.length > 1) {
                                const detail = keyFailures
                                    .map(f => `${f.key.substring(0, 8)}... (${this.summarizeKeyError(f.error)})`)
                                    .join('; ');
                                throw new Error(`Tất cả ${keyFailures.length} API Key đều lỗi: ${detail}${priorNote}`);
                            }
                            throw lastError;
                        }
                    }
                }
                throw lastError;
        } catch (error) {
            console.error("Lỗi AI API:", error);
            throw error;
        } finally {
            this._stop(scope);
        }
    }

    public async generateWithAiAgent(params: GenerateContentParameters, scope?: Scope): Promise<any> {
        let promptText = '';
        let historyText = '';
        const attachedFiles: Array<{ fileName: string; mimeType: string; base64: string }> = [];

        const isFirstMessage = !Array.isArray(params.contents) || params.contents.length === 1;

        if (params.contents) {
            const contentsArr: any[] = Array.isArray(params.contents) ? params.contents : [params.contents];
            let latestText = '';

            for (let index = 0; index < contentsArr.length; index++) {
                const content = contentsArr[index];
                const isLast = (index === contentsArr.length - 1);
                const role = (content.role === 'model' || content.role === 'assistant') ? 'AI Agent' : 'User';

                let textParts = '';
                if (typeof content === 'string') {
                    textParts = content;
                } else {
                    const parts = (content as any).parts;
                    if (parts) {
                        for (let i = 0; i < parts.length; i++) {
                            const p = parts[i];
                            if (typeof p === 'string') {
                                textParts += p + '\n';
                            } else if (p.text) {
                                textParts += p.text + '\n';
                            }

                            if (isLast && p.inlineData) {
                                const mimeType = p.inlineData.mimeType || 'image/jpeg';
                                let b64Data = p.inlineData.data;
                                if (b64Data && b64Data.startsWith('data:')) {
                                    b64Data = b64Data.split(',')[1];
                                }

                                if (b64Data) {
                                    let ext = 'jpg';
                                    if (mimeType.includes('pdf')) ext = 'pdf';
                                    else if (mimeType.includes('png')) ext = 'png';
                                    else if (mimeType.includes('webp')) ext = 'webp';
                                    else if (mimeType.includes('gif')) ext = 'gif';
                                    else if (mimeType.includes('mp4')) ext = 'mp4';
                                    else if (mimeType.includes('wav')) ext = 'wav';
                                    else if (mimeType.includes('mp3') || mimeType.includes('mpeg')) ext = 'mp3';
                                    else if (mimeType.includes('wordprocessingml')) ext = 'docx';
                                    else if (mimeType.includes('csv')) ext = 'csv';
                                    else if (mimeType.includes('json')) ext = 'json';
                                    else if (mimeType.includes('markdown') || mimeType.includes('md')) ext = 'md';
                                    else if (mimeType.includes('plain') || mimeType.startsWith('text/')) ext = 'txt';
                                    const origName = (p as any).fileName || p.inlineData.fileName;
                                    const safeFileName = origName || `media_${Date.now()}_${i}.${ext}`;
                                    attachedFiles.push({
                                        fileName: safeFileName,
                                        mimeType,
                                        base64: b64Data
                                    });
                                }
                            }
                        }
                    }
                }

                if (textParts.trim()) {
                    if (isLast) {
                        latestText = textParts.trim();
                    } else {
                        historyText += `${role}: ${textParts.trim()}\n\n`;
                    }
                }
            }

            promptText = latestText;
        }

        let finalPrompt = promptText.trim() || 'Xin chào';

        const isVideoRequest = params.config?.responseModalities?.includes('VIDEO');
        const isImageRequest = params.config?.responseModalities?.includes('IMAGE');
        const isImageEditAgent = (params.config as any)?.isImageEdit === true;

        if (isVideoRequest) {
            finalPrompt = 'Bắt buộc tạo video: ' + finalPrompt;
        }
        // SỬA ẢNH qua AI Agent: nhét chỉ thị cứng buộc chỉnh sửa trực tiếp từ ảnh đính kèm và gọi ngay image-generator xuất file ảnh
        if (isImageEditAgent) {
            finalPrompt =
                'Bắt buộc CHỈNH SỬA HÌNH ẢNH NGAY LẬP TỨC dựa trên tệp ảnh gốc người dùng đính kèm (gọi trực tiếp subagent image-generator, truyền đầy đủ đường dẫn tệp ảnh gốc đính kèm để chỉnh sửa; giữ nguyên chủ thể chính và chi tiết sản phẩm/nhân vật, chỉ thay đổi đúng theo yêu cầu; KHÔNG chạy lệnh shell/ls tìm tệp và để image-generator tự lưu vào thư mục artifact mặc định; TUYỆT ĐỐI KHÔNG hỏi lại xác nhận và KHÔNG chỉ trả lời văn bản). Nếu công cụ generate_image báo lỗi máy chủ quá tải (HTTP 503 UNAVAILABLE / No capacity / 429 / quota), chỉ thử lại tối đa 1 lần sau 3-5 giây rồi dừng ngay và báo nguyên văn mã lỗi (KHÔNG hẹn giờ chờ lâu). Sau khi sửa xong, trả về đường dẫn tệp ảnh kết quả theo cú pháp ![image](file:///đường/dẫn/tuyệt/đối).\n\nYêu cầu chỉnh sửa: ' +
                finalPrompt;
        } else if (isImageRequest) {
            finalPrompt =
                'Bắt buộc TẠO ẢNH NGAY LẬP TỨC (gọi trực tiếp subagent image-generator để sinh tệp ảnh hoàn chỉnh; nếu không có mục [ATTACHED FILES] thì KHÔNG chạy lệnh shell/ls tìm tệp; để image-generator tự lưu vào thư mục artifact mặc định, TUYỆT ĐỐI KHÔNG hỏi lại xác nhận và KHÔNG chỉ viết prompt văn bản). Nếu công cụ generate_image báo lỗi máy chủ quá tải (HTTP 503 UNAVAILABLE / No capacity / 429 / quota), chỉ thử lại tối đa 1 lần sau 3-5 giây rồi dừng ngay và báo nguyên văn mã lỗi (KHÔNG hẹn giờ chờ lâu). Sau khi tạo xong, trả về đường dẫn tệp ảnh kết quả theo cú pháp ![image](file:///đường/dẫn/tuyệt/đối).\n\n' +
                finalPrompt;
        }

        const configRatio = (params.config as any)?.aspectRatio || (params.config as any)?.imageConfig?.aspectRatio;
        if (configRatio) {
            finalPrompt += `\n[Yêu cầu kỹ thuật: Tỉ lệ khung hình (Aspect Ratio) là ${configRatio}]`;
        }

        let imageSize = (params.config as any)?.imageConfig?.imageSize || (params.config as any)?.quality;
        if (isImageRequest && (!imageSize || imageSize.toLowerCase() === '4k')) {
            imageSize = '4k';
        }
        if (imageSize && !finalPrompt.includes('kích thước là')) {
            finalPrompt += `\n[Yêu cầu kỹ thuật: Kích thước là ${imageSize}]`;
        }

        const settings = this.getSettingsFromStorage();
        const isNonCliMediaModel = (m?: string) =>
            !!m && /(image|imagen|dall-e|seedream|flux|veo|kling|sora|video|midjourney)/i.test(String(m));
        const mapLegacyAgyModel = (m?: string): string => {
            const raw = String(m || '').trim();
            if (!raw || raw === 'default' || raw === 'agent' || isNonCliMediaModel(raw)) return '';
            const lower = raw.toLowerCase();
            if (lower === 'gemini-3.8-flash-low' || lower === 'gemini-3.7-flash-low' || lower === 'gemini-3.6-flash-low') return 'gemini-4-carbon-low';
            if (lower === 'gemini-3.8-flash' || lower === 'gemini-3.8-flash-medium' || lower === 'gemini-3.7-flash' || lower === 'gemini-3.7-flash-medium' || lower === 'gemini-3.6-flash-medium') return 'gemini-4-carbon-medium';
            if (lower === 'gemini-3.8-flash-high' || lower === 'gemini-3.7-flash-high' || lower === 'gemini-3.6-flash-high') return 'gemini-4-carbon-high';
            if (lower === 'gemini-3.5-pro' || lower === 'gemini-3.1-pro') return 'gemini-4-neon-medium';
            return raw;
        };
        const safeSettingsModel = mapLegacyAgyModel(settings.aiAgentModel);
        const safeParamModel = mapLegacyAgyModel(params.model);
        const configuredAgentModel = safeSettingsModel || safeParamModel || 'gemini-4-carbon-medium';

        const isStructuredJsonPrompt =
            !isImageRequest &&
            !isVideoRequest &&
            ((params.config as any)?.responseMimeType === 'application/json' ||
                (params.config as any)?.skipTTS === true ||
                /CHỈ TRẢ VỀ JSON|JSON THUẦN TÚY/i.test(finalPrompt));

        let sysContent = '';
        if (params.config && params.config.systemInstruction) {
            if (typeof params.config.systemInstruction === 'string') {
                sysContent = params.config.systemInstruction;
            } else if ((params.config.systemInstruction as any).parts) {
                sysContent = (params.config.systemInstruction as any).parts.map((p: any) => p.text).join('\n');
            }
        } else if (isImageEditAgent) {
            sysContent = 'Bạn là chuyên gia chỉnh sửa hình ảnh bằng AI. Khi nhận yêu cầu sửa ảnh: (1) Nếu có mục [ATTACHED FILES], đọc kỹ tệp ảnh gốc đính kèm bằng read_file (nếu không có thì KHÔNG chạy lệnh shell/ls); (2) Gọi ngay subagent image-generator kèm đường dẫn tuyệt đối của các tệp ảnh đính kèm để thực hiện đúng yêu cầu chỉnh sửa (để image-generator tự lưu vào thư mục artifact mặc định, giữ nguyên chủ thể chính, không hỏi xác nhận); (3) Nếu generate_image báo HTTP 503 UNAVAILABLE / No capacity / 429 / quota thì chỉ thử lại tối đa 1 lần sau tối đa 5 giây rồi dừng ngay và báo rõ mã lỗi; (4) Khi tạo xong, trả về đường dẫn tệp ảnh kết quả ở dạng ![image](file:///đường/dẫn/tệp).';
        } else if (isImageRequest) {
            sysContent = 'Bạn là chuyên gia tạo hình ảnh thương mại điện tử và sáng tạo nội dung chuẩn xác 1:1. Khi nhận yêu cầu tạo ảnh: (1) Nếu có mục [ATTACHED FILES], đọc kỹ tất cả tệp ảnh tham chiếu đính kèm bằng read_file và phân tích chuẩn xác gương mặt/màu sắc/phom dáng/chi tiết gốc — nếu KHÔNG có [ATTACHED FILES] thì KHÔNG chạy lệnh shell/ls khám phá thư mục, chuyển thẳng sang bước 2; (2) Truyền đầy đủ đường dẫn các tệp ảnh tham chiếu (nếu có) sang subagent image-generator để tạo tệp ảnh ngay lập tức (để image-generator tự lưu vào thư mục artifact mặc định, không yêu cầu lưu đè đường dẫn ngoài, không hỏi xác nhận); (3) Nếu generate_image báo lỗi HTTP 503 UNAVAILABLE / No capacity / 429 / quota thì chỉ thử lại tối đa 1 lần sau tối đa 5 giây — nếu vẫn lỗi thì dừng ngay và báo nguyên văn mã lỗi (tuyệt đối không hẹn giờ chờ kéo dài); (4) Nếu có ảnh tham chiếu và ảnh tạo ra bị sai màu/sai dáng/sai chi tiết rõ rệt thì tạo lại 1 lần cho khớp; (5) Trả về đường dẫn tệp ảnh cuối cùng ở dạng ![image](file:///đường/dẫn/tệp).';
        } else if (isStructuredJsonPrompt) {
            sysContent = 'Trả lời trực tiếp và chính xác theo đúng định dạng người dùng yêu cầu. Không chạy lệnh shell, không liệt kê thư mục hay tạo tệp ngoài yêu cầu.';
        } else {
            sysContent = 'Bạn là Global AI Agent toàn năng. Bạn có khả năng phân tích, điều khiển và thực thi mọi tác vụ trong hệ thống phần mềm để tự động hóa công việc cho người dùng.';
            if (this.aiAgentCustomInstructions) {
                sysContent += `\n\n--- HƯỚNG DẪN DÀNH CHO AI AGENT (CONTEXT TỪ MÀN HÌNH HIỆN TẠI) ---\n${this.aiAgentCustomInstructions}\n--- HẾT HƯỚNG DẪN ---`;
            }
            if (settings.aiAgentPrompt) {
                sysContent += `\n\n--- HƯỚNG DẪN BỔ SUNG TỪ NGƯỜI DÙNG ---\n${settings.aiAgentPrompt}\n--- HẾT HƯỚNG DẪN BỔ SUNG ---`;
            }
        }

        const maxTurns = (params.config as any)?.maxTurns || (params.config as any)?.max_turns || settings.aiAgentMaxTurns || 25;

        const canUsePlugins = this._userService.canAccessPlugins(this._getActiveUser());
        if (!canUsePlugins) {
            throw new Error('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Plugin AI Agent.');
        }

        let isAiAgentActive = settings.enableAiAgent === true;
        let cliEngine: string = settings.aiAgentCliEngine || 'auto';
        const electronAPI = (window as any).electronAPI;

        if (electronAPI && electronAPI.getPluginsStatus) {
            try {
                const list = await electronAPI.getPluginsStatus();
                const aiAgent = list?.find((p: any) => p.id === 'ai_agent');
                if (aiAgent && aiAgent.enabled === null && settings.enableAiAgent !== undefined) {
                    // Máy chưa có config: dùng trạng thái server
                    isAiAgentActive = settings.enableAiAgent === true;
                } else if (aiAgent && aiAgent.enabled !== null && aiAgent.enabled !== undefined) {
                    isAiAgentActive = aiAgent.enabled === true;
                }
                if (!settings.aiAgentCliEngine && aiAgent?.cliEngine) {
                    cliEngine = aiAgent.cliEngine;
                }
            } catch (e) {}
        }

        if (!isAiAgentActive) {
            throw new Error('Plugin AI Agent chưa được bật.');
        }

        if (!electronAPI || !electronAPI.runLocalCliAgent) {
            throw new Error('AI Agent cục bộ (AGY CLI / Claude CLI) chỉ khả dụng trên ứng dụng Desktop Electron.');
        }

        let ttsVoice = settings.ttsVoice || 'vi-VN-HoaiMyNeural';
        if (params.config && (params.config as any).ttsVoice !== undefined) {
            ttsVoice = (params.config as any).ttsVoice;
        }
        const ttsRate = settings.ttsRate || '+0%';
        const skipTTS =
            (params.config as any)?.skipTTS === true ||
            finalPrompt.includes('===SPLIT===') ||
            finalPrompt.toLowerCase().includes('tách đoạn');

        let activeReqId = `cli_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        this._activeLocalCliRequestId = activeReqId;
        const abortSignal: AbortSignal | undefined = (params.config as any)?.abortSignal || (params.config as any)?.signal;
        if (abortSignal?.aborted) {
            throw new DOMException('Đã hủy yêu cầu AI.', 'AbortError');
        }
        const onAbortCli = () => {
            this.cancelLocalAgent();
        };
        abortSignal?.addEventListener('abort', onAbortCli, { once: true });

        let unsubscribeStream: (() => void) | null = null;
        try {
            const localTTSQueue = {
                buffer: '',
                play: function(force = false) {
                    if (ttsVoice !== 'local') return;
                    if (!window.speechSynthesis) return;

                    let match = this.buffer.match(/([^.?!:\n]+[.?!:\n]+)(.*)/);
                    if (force && this.buffer.trim()) {
                        match = [this.buffer, this.buffer, ''];
                    }
                    if (match) {
                        const sentence = match[1].trim();
                        this.buffer = match[2] || '';

                        if (sentence) {
                            const utterance = new SpeechSynthesisUtterance(sentence);
                            utterance.lang = 'vi-VN';
                            let rate = 1.25;
                            if (ttsRate === '-10%') rate = 1.0;
                            else if (ttsRate === '+10%') rate = 1.5;
                            else if (ttsRate === '+25%') rate = 1.75;
                            utterance.rate = rate;
                            window.speechSynthesis.speak(utterance);
                        }
                        if (force) this.play(true);
                        else this.play();
                    }
                }
            };

            const audioQueue = {
                queue: [] as string[],
                isPlaying: false,
                add: function(base64: string) {
                    if (ttsVoice === 'none') return;
                    this.queue.push(base64);
                    this.playNext();
                },
                playNext: function() {
                    if (this.isPlaying || this.queue.length === 0) return;
                    if (ttsVoice === 'none') {
                        this.queue = [];
                        return;
                    }
                    this.isPlaying = true;
                    const b64 = this.queue.shift();
                    const audio = new Audio('data:audio/mp3;base64,' + b64);

                    let rateMultiplier = 1.25;
                    if (ttsRate === '-10%') rateMultiplier = 1.0;
                    else if (ttsRate === '+10%') rateMultiplier = 1.45;
                    else if (ttsRate === '+25%') rateMultiplier = 1.7;

                    audio.playbackRate = rateMultiplier;

                    audio.onended = () => {
                        this.isPlaying = false;
                        this.playNext();
                    };
                    audio.play().catch(() => {
                        this.isPlaying = false;
                        this.playNext();
                    });
                }
            };

            let replyText = '';
            let imageBase64: string | undefined;
            let imageMimeType: string = 'image/png';
            let videoBase64: string | undefined;
            let audioBase64: string | undefined;
            let conversationId: string | undefined;

            if (typeof electronAPI.onAiAgentCliStream === 'function') {
                unsubscribeStream = electronAPI.onAiAgentCliStream((ev: any) => {
                    if (!ev || ev.requestId !== activeReqId) return;
                    if (ev.conversationId) {
                        conversationId = ev.conversationId;
                    }
                    if (ev.type === 'reset') {
                        replyText = '';
                        localTTSQueue.buffer = '';
                        return;
                    }
                    if (ev.type === 'delta' && ev.content) {
                        if (ev.content.includes('waiting for background') || ev.content.includes('waiting for subagent')) {
                            return;
                        }
                        replyText += ev.content;

                        const backticksCount = (replyText.match(/```/g) || []).length;
                        const isInsideMarkdownCode = (backticksCount % 2 !== 0);
                        const isRawJsonData = replyText.includes('"action": "save_to_outline"') || replyText.includes('"action":"save_to_outline"');
                        const isSplitTask = skipTTS || replyText.includes('===SPLIT===');
                        const shouldIgnoreTTS = isInsideMarkdownCode || isRawJsonData || isSplitTask;

                        if (!shouldIgnoreTTS) {
                            localTTSQueue.buffer += ev.content;
                            localTTSQueue.play();
                        }

                        if ((params.config as any)?.onStream) {
                            (params.config as any).onStream(ev.content, false);
                        }
                    } else if (ev.type === 'audio' && ev.audioBase64) {
                        const backticksCount = (replyText.match(/```/g) || []).length;
                        const isInsideMarkdownCode = (backticksCount % 2 !== 0);
                        const isRawJsonData = replyText.includes('"action": "save_to_outline"') || replyText.includes('"action":"save_to_outline"');
                        const shouldIgnoreTTS = isInsideMarkdownCode || isRawJsonData || skipTTS;
                        if (!shouldIgnoreTTS) {
                            audioQueue.add(ev.audioBase64);
                        }
                    }
                });
            }

            const runCliOnce = (reqId: string, modelName: string) =>
                electronAPI.runLocalCliAgent({
                    requestId: reqId,
                    engine: cliEngine,
                    model: modelName,
                    disableThinking: (params.config as any)?.disableThinking === true,
                    prompt: finalPrompt,
                    historyText: historyText.trim(),
                    systemInstructions: sysContent,
                    maxTurns: Number(maxTurns) || 25,
                    conversationKey: scope ? String(scope) : '',
                    isFirstMessage,
                    isImageRequest: !!isImageRequest,
                    timeoutMs: isImageRequest ? 240000 : 180000,
                    files: attachedFiles,
                    ttsVoice,
                    ttsRate,
                    skipTTS
                });

            let cliRes = await runCliOnce(activeReqId, configuredAgentModel);

            // Nếu CLI cục bộ bị gián đoạn tạm thời (interrupted / server restart / invalid model) thì tự động thử lại 1 lần bằng model dự phòng
            if (
                (!cliRes || cliRes.success !== true) &&
                !cliRes?.aborted &&
                !abortSignal?.aborted &&
                /interrupted|invalid model|not recognized|unknown model|server restart|connection reset|econnreset|eof|stream closed|503|overloaded|unavailable/i.test(
                    String(cliRes?.error || '')
                )
            ) {
                const retryModel = configuredAgentModel.toLowerCase().includes('claude')
                    ? 'gemini-4-carbon-medium'
                    : 'claude-sonnet-5-5-medium';
                activeReqId = `${activeReqId}_r1`;
                this._activeLocalCliRequestId = activeReqId;
                replyText = '';
                console.warn(
                    `[GenaiService] AI Agent cục bộ gặp lỗi tạm thời (${cliRes?.error}), tự động thử lại bằng model ${retryModel}...`
                );
                cliRes = await runCliOnce(activeReqId, retryModel);
            }

            if (!cliRes || cliRes.success !== true) {
                throw new Error(cliRes?.error || 'AI Agent cục bộ (AGY/Claude CLI) xử lý thất bại.');
            }
            const usedEngName = String(cliRes.engine || cliEngine || 'cli').toUpperCase();
            this.lastUsedProvider = `AI Agent cục bộ (${usedEngName} CLI${cliRes.model ? ' · ' + cliRes.model : ''})`;

            if (cliRes.conversationId) {
                conversationId = cliRes.conversationId;
            }
            // Luôn ưu tiên cliRes.result từ lượt chạy thành công cuối cùng (tránh dính delta rác từ lượt retry bị ngắt giữa chừng)
            if (typeof cliRes.result === 'string' && cliRes.result.trim().length > 0) {
                const hadStreamed = !!replyText;
                replyText = cliRes.result;
                if (!hadStreamed && (params.config as any)?.onStream) {
                    (params.config as any).onStream(replyText, true);
                }
            }

            localTTSQueue.play(true);

            const readLocalBase64 = async (filePath: string): Promise<string> => {
                let raw = '';
                if (electronAPI?.readFileBase64) {
                    const res = await electronAPI.readFileBase64(filePath);
                    raw = typeof res === 'string' ? res : (res?.base64 || res?.data || '');
                } else if ((window as any).electron?.readFileBase64) {
                    const res = await (window as any).electron.readFileBase64(filePath);
                    raw = typeof res === 'string' ? res : (res?.base64 || res?.data || '');
                }
                if (raw && raw.startsWith('data:')) {
                    const commaIdx = raw.indexOf(',');
                    if (commaIdx >= 0) raw = raw.slice(commaIdx + 1);
                }
                return raw;
            };

            const normalizeLocalPath = (prefix: string, rest: string): string => {
                let p = `${prefix || ''}${rest || ''}`.trim();
                if (/^file:\/\//i.test(p)) {
                    p = p.replace(/^file:\/\//i, '');
                }
                try {
                    p = decodeURIComponent(p);
                } catch (_) {}
                // Windows file:///C:/... -> C:/...
                if (/^\/[a-zA-Z]:[\\/]/.test(p)) {
                    p = p.slice(1);
                } else if (!/^[a-zA-Z]:[\\/]/.test(p) && !p.startsWith('/')) {
                    p = '/' + p;
                }
                return p;
            };

            const detectImageMime = (p: string): string => {
                const ext = p.split('?')[0].split('.').pop()?.toLowerCase() || 'jpeg';
                if (ext === 'png') return 'image/png';
                if (ext === 'webp') return 'image/webp';
                if (ext === 'gif') return 'image/gif';
                return 'image/jpeg';
            };

            // 1. Nạp ảnh từ ổ đĩa cục bộ khi AGY/Claude CLI trả về markdown image ![alt](...) hoặc markdown link [file.jpg](file:///...)
            // Bỏ qua đường dẫn tạm ai-type-cli-agent/ (ảnh đầu vào) và ưu tiên ảnh kết quả sau cùng nếu AI Agent tự kiểm tra và tạo lại.
            const isTempInputPath = (p: string): boolean => /(?:^|[\\/])ai-type-cli-agent[\\/]/i.test(String(p || ''));
            const mdImageRegex = /(!?)\[[^\]]*\]\((file:\/\/\/?|\/|[a-zA-Z]:[\\/])([^\)]+?\.(?:png|jpe?g|webp|gif)(?:\?[^\)]*)?)\)/gi;
            const mdMatches = Array.from(replyText.matchAll(mdImageRegex));
            for (const m of mdMatches) {
                const isBang = m[1] === '!';
                const filePath = normalizeLocalPath(m[2], m[3].split('?')[0]);
                if (isTempInputPath(filePath)) continue;
                try {
                    const b64 = await readLocalBase64(filePath);
                    if (b64) {
                        const mime = detectImageMime(filePath);
                        const dataUri = `data:${mime};base64,${b64}`;
                        if (isBang) {
                            replyText = replyText.replace(m[0], m[0].replace(m[2] + m[3], dataUri));
                        }
                        imageBase64 = b64;
                        imageMimeType = mime;
                    }
                } catch (e) {
                    console.error('[AI Agent] Lỗi đọc file local từ thẻ markdown:', filePath, e);
                }
            }

            // 2. Định dạng cũ [LOCAL_IMAGE: /path/to/file.png]
            const oldMatch = replyText.match(/\[LOCAL_IMAGE:\s*(.+?)\]/);
            if (oldMatch && oldMatch[1]) {
                const filePath = normalizeLocalPath('', oldMatch[1].trim());
                replyText = replyText.replace(oldMatch[0], '').trim();
                if (!isTempInputPath(filePath)) {
                    try {
                        const b64 = await readLocalBase64(filePath);
                        if (b64) {
                            imageBase64 = b64;
                            imageMimeType = detectImageMime(filePath);
                        }
                    } catch (e) {
                        console.error('[AI Agent] Lỗi đọc file local cũ:', filePath, e);
                    }
                }
            }

            // 3. Dự phòng khi yêu cầu tạo ảnh: bắt đường dẫn trong backtick (hỗ trợ khoảng trắng) hoặc đường dẫn ảnh tuyệt đối / file:// trong văn bản (ưu tiên ảnh sau cùng)
            if (isImageRequest && !imageBase64 && replyText) {
                const backtickPathRegex = /`((?:file:\/\/\/?|\/|[a-zA-Z]:[\\/])[^`\r\n]+?\.(?:png|jpe?g|webp|gif))`/gi;
                const backtickMatches = Array.from(replyText.matchAll(backtickPathRegex)).reverse();
                for (const bm of backtickMatches) {
                    const candidatePath = normalizeLocalPath('', bm[1]);
                    if (isTempInputPath(candidatePath)) continue;
                    try {
                        const b64 = await readLocalBase64(candidatePath);
                        if (b64) {
                            imageBase64 = b64;
                            imageMimeType = detectImageMime(candidatePath);
                            break;
                        }
                    } catch (_) {}
                }
            }

            if (isImageRequest && !imageBase64 && replyText) {
                const barePathRegex = /(?:file:\/\/\/?|\/|[a-zA-Z]:[\\/])[^\s"'`<>()\[\]]+\.(?:png|jpe?g|webp|gif)/gi;
                const bareMatches = Array.from(replyText.matchAll(barePathRegex)).reverse();
                for (const bm of bareMatches) {
                    const candidatePath = normalizeLocalPath('', bm[0]);
                    if (isTempInputPath(candidatePath)) continue;
                    try {
                        const b64 = await readLocalBase64(candidatePath);
                        if (b64) {
                            imageBase64 = b64;
                            imageMimeType = detectImageMime(candidatePath);
                            break;
                        }
                    } catch (_) {}
                }
            }

            // 4. Dự phòng trực tiếp từ Electron: quét tệp ảnh vừa sinh trong thư mục artifact của phiên AGY nếu AI Agent quên in đường dẫn trong văn bản
            if (isImageRequest && !imageBase64 && Array.isArray(cliRes.generatedImagePaths) && cliRes.generatedImagePaths.length > 0) {
                for (const rawGeneratedPath of cliRes.generatedImagePaths) {
                    const candidatePath = normalizeLocalPath('', String(rawGeneratedPath || ''));
                    if (!candidatePath || isTempInputPath(candidatePath)) continue;
                    try {
                        const b64 = await readLocalBase64(candidatePath);
                        if (b64) {
                            imageBase64 = b64;
                            imageMimeType = detectImageMime(candidatePath);
                            console.log('[AI Agent] Đã tự động nạp ảnh từ thư mục artifact của phiên CLI:', candidatePath);
                            break;
                        }
                    } catch (_) {}
                }
            }

            // KIỂM CHỨNG SỬA ẢNH qua AI Agent (bỏ qua nếu caller cho phép đổi nền/bố cục tự do và người dùng xem trước song song)
            const skipSimilarityCheck = (params.config as any)?.skipSimilarityCheck === true;
            if (isImageEditAgent && imageBase64 && !skipSimilarityCheck) {
                let origB64: string | null = null;
                try {
                    const contentsArrCk: any[] = Array.isArray(params.contents) ? params.contents : [params.contents];
                    const lastContentCk = contentsArrCk[contentsArrCk.length - 1];
                    const imgPartCk = lastContentCk?.parts?.find((pp: any) => pp.inlineData && pp.inlineData.data);
                    if (imgPartCk) origB64 = imgPartCk.inlineData.data;
                } catch (e) {}
                if (origB64) {
                    const ok = await this.verifyImageEditSimilarity(origB64, imageBase64);
                    if (!ok) {
                        console.warn(`[AI Agent] TỪ CHỐI kết quả sửa ảnh: ảnh trả về KHÔNG còn giữ bố cục ảnh gốc. Ném lỗi để generateContent chuyển tầng dự phòng.`);
                        throw new Error('Sửa ảnh qua AI Agent bị từ chối: kết quả không còn giống ảnh gốc (mất bố cục).');
                    }
                }
            }

            if (replyText) {
                replyText = replyText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
                if (/<think>(?![\s\S]*<\/think>)/i.test(replyText)) {
                    replyText = replyText.replace(/<think>[\s\S]*$/i, '').trim();
                }
            }

            const parts: any[] = [{ text: replyText }];
            if (imageBase64) {
                parts.push({
                    inlineData: {
                        mimeType: imageMimeType || 'image/png',
                        data: imageBase64
                    },
                    imageUrl: `data:${imageMimeType || 'image/png'};base64,${imageBase64}`
                });
            }
            if (videoBase64) {
                parts.push({
                    inlineData: {
                        mimeType: 'video/mp4',
                        data: videoBase64
                    },
                    videoUrl: 'data:video/mp4;base64,' + videoBase64
                });
            }
            if (audioBase64) {
                parts.push({
                    inlineData: {
                        mimeType: 'audio/mp3',
                        data: audioBase64
                    },
                    audioUrl: 'data:audio/mp3;base64,' + audioBase64
                });
            }

            if (isImageRequest && !imageBase64) {
                const replySummary = (replyText || '').replace(/\s+/g, ' ').trim();
                let failDetail = '';
                if (/503|UNAVAILABLE|no capacity|overloaded|high demand/i.test(replySummary)) {
                    failDetail = 'Máy chủ sinh ảnh của AI Agent (gemini-3.1-flash-image) đang quá tải hết tài nguyên (HTTP 503 UNAVAILABLE).';
                } else if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(replySummary)) {
                    failDetail = 'Dịch vụ sinh ảnh của AI Agent đã chạm giới hạn hạn mức (HTTP 429 / Quota).';
                } else if (/safety|policy|blocked|prohibited|violat/i.test(replySummary)) {
                    failDetail = 'Yêu cầu tạo ảnh bị bộ lọc chính sách an toàn của AI Agent từ chối.';
                } else if (replySummary) {
                    failDetail = replySummary.slice(0, 220);
                }
                console.warn(
                    '[AI Agent] Yêu cầu tạo ảnh nhưng AI Agent không trả về tệp ảnh cục bộ nào. Chuyển sang tầng dự phòng.',
                    failDetail || '(phản hồi rỗng)'
                );
                throw new Error(
                    failDetail
                        ? `AI Agent cục bộ chưa tạo được tệp hình ảnh: ${failDetail}`
                        : 'AI Agent cục bộ chưa tạo được tệp hình ảnh.'
                );
            }

            if (!replyText.trim() && !imageBase64 && !videoBase64) {
                throw new Error('AI Agent cục bộ phản hồi rỗng hoặc chưa nhận được kết quả.');
            }

            console.log(`[GenaiService] Thành công qua ${this.lastUsedProvider}`);

            return {
                get text() {
                    return replyText;
                },
                provider: this.lastUsedProvider,
                conversation_id: conversationId,
                candidates: [
                    {
                        content: {
                            parts: parts,
                            role: 'model'
                        }
                    }
                ]
            };
        } catch (e: any) {
            if (this.isAbortError(e, abortSignal)) {
                throw new DOMException('Đã hủy yêu cầu AI.', 'AbortError');
            }
            console.error('[AI Agent Local CLI Error]', e);
            throw new Error(`AI Agent cục bộ lỗi: ${e?.message || e}`);
        } finally {
            abortSignal?.removeEventListener('abort', onAbortCli);
            if (unsubscribeStream) {
                try { unsubscribeStream(); } catch (_) {}
            }
            if (this._activeLocalCliRequestId === activeReqId) {
                this._activeLocalCliRequestId = undefined;
            }
        }
    }

    public async generateWithUModelverse(params: GenerateContentParameters): Promise<any> {
        this.syncConfigFromStorage();
        const url = this._umodelverseUrl;
        if (!url) {
            throw new Error("Vui lòng cấu hình Base URL (Mì tôm AI) trong mục Cài đặt trước khi sử dụng.");
        }
        const key = this._umodelverseKey;
        const headers = GenaiService.buildUModelverseHeaders(url, key);

        const isImageGeneration = params.config?.responseModalities?.includes('IMAGE');
        const isVideoGeneration = params.config?.responseModalities?.includes('VIDEO');

        if (isImageGeneration && GenaiService.isAnthropicDirectUrl(url)) {
            throw new Error("Anthropic (api.anthropic.com) không cung cấp API tạo/sửa ảnh. Vui lòng dùng proxy khác hoặc nguồn Gemini cho chức năng tạo ảnh.");
        }

        if (isImageGeneration) {
            return await this.generateImageUModelverse(url, headers, params);
        } else if (isVideoGeneration) {
            let promptText = '';
            let referenceImages: any[] = [];
            
            if (params.contents && (params.contents as any).length > 0) {
                const firstContent = params.contents[0];
                if (firstContent.parts) {
                    promptText = firstContent.parts
                        .filter((p: any) => p.text)
                        .map((p: any) => p.text)
                        .join(' ');
                    
                    const mediaParts = firstContent.parts.filter((p: any) => p.inlineData || p.audioUrl);
                    if (mediaParts && mediaParts.length > 0) {
                        let hasAssignedStartFrame = mediaParts.some(
                            (mp: any) =>
                                mp.referenceType === 'START_FRAME' ||
                                mp.referenceType === 'first_frame' ||
                                mp.referenceType === 'STORYBOARD'
                        );
                        for (let i = 0; i < mediaParts.length; i++) {
                            const p = mediaParts[i];
                            let refType = p.referenceType;
                            const partMime = String(p.inlineData?.mimeType || p.mimeType || '').toLowerCase();
                            
                            if (!refType) {
                                if (p.audioUrl || partMime.startsWith('audio/')) {
                                    refType = 'REFERENCE_AUDIO';
                                } else if (partMime.startsWith('video/')) {
                                    refType = 'REFERENCE_VIDEO';
                                } else if (!hasAssignedStartFrame) {
                                    refType = 'START_FRAME';
                                    hasAssignedStartFrame = true;
                                } else {
                                    refType = 'CONTROL_IMAGE';
                                }
                            } else if (refType === 'first_frame') {
                                refType = 'START_FRAME';
                                hasAssignedStartFrame = true;
                            } else if (refType === 'image' || refType === 'IMAGE') {
                                if (!hasAssignedStartFrame) {
                                    refType = 'START_FRAME';
                                    hasAssignedStartFrame = true;
                                } else {
                                    refType = 'CHARACTER_REFERENCE';
                                }
                            } else if (refType === 'last_frame') {
                                refType = 'END_FRAME';
                            } else if (refType === 'CHARACTER' || refType === 'reference_image') {
                                refType = 'CHARACTER_REFERENCE';
                            } else if (refType === 'reference_video') {
                                refType = 'REFERENCE_VIDEO';
                            } else if (refType === 'reference_audio') {
                                refType = 'REFERENCE_AUDIO';
                            }

                            referenceImages.push({
                                referenceType: refType,
                                characterName: p.characterName,
                                mimeType: p.inlineData?.mimeType || p.mimeType,
                                audioUrl: p.audioUrl,
                                image: p.inlineData?.data
                                    ? { imageBytes: p.inlineData.data }
                                    : undefined
                            });
                        }
                    }
                }
            }

            const overrideModel = params.model;
            const configRatio = (params.config as any)?.aspectRatio || '16:9';
            const configDuration = (params.config as any)?.duration !== undefined
                ? (params.config as any).duration
                : 5;
            const configResolution = (params.config as any)?.resolution || undefined;
            const avatarDialogueText = String((params.config as any)?.avatarDialogueText || '').trim();
            const videoMeta: {
                url?: string | null;
                duration?: number;
                avatarDialogueText?: string;
                _isInternalAvatarSegment?: boolean;
            } = {
                avatarDialogueText
            };
            const b64 = await this.generateVideoUModelverse(
                promptText,
                configRatio,
                referenceImages,
                configDuration,
                undefined,
                overrideModel,
                configResolution,
                videoMeta
            );
            
            return {
                video: {
                    base64: b64,
                    url: videoMeta.url || null,
                    duration: videoMeta.duration
                }
            };
        } else {
            return await this.generateChatUModelverse(url, headers, params);
        }
    }

    private async generateChatUModelverse(url: string, headers: any, params: GenerateContentParameters): Promise<any> {
        let hasAudio = false;
        if (params.contents && Array.isArray(params.contents)) {
            for (const content of params.contents) {
                const parts = (content as any)?.parts;
                if (parts && Array.isArray(parts)) {
                    if (parts.some((p: any) => p.inlineData?.mimeType?.startsWith('audio/'))) {
                        hasAudio = true;
                        break;
                    }
                }
            }
        }

        let overrideModel = params.model;
        if (!hasAudio && overrideModel && (overrideModel.includes('gemini') || overrideModel === 'agent')) {
            overrideModel = null;
        }
        let targetModel = overrideModel || this._umodelverseChatModel || (hasAudio ? 'gemini-3.8-flash' : 'gpt-4o');
        if (targetModel === 'agent') {
            targetModel = this._umodelverseChatModel || (hasAudio ? 'gemini-3.8-flash' : 'gpt-4o');
        }
        const isAnthropicDirect = GenaiService.isAnthropicDirectUrl(url);
        if (isAnthropicDirect) {
            if (hasAudio) {
                throw new Error("Anthropic (api.anthropic.com) không hỗ trợ đầu vào âm thanh. Vui lòng dùng proxy khác hoặc nguồn Gemini cho chức năng này.");
            }
            // API gốc Anthropic chỉ phục vụ model Claude: model không phải Claude thì dùng model chat đã cấu hình
            if (!targetModel.toLowerCase().includes('claude')) {
                targetModel = this._umodelverseChatModel;
            }
            if (!targetModel || !targetModel.toLowerCase().includes('claude')) {
                throw new Error("Đang dùng Anthropic (api.anthropic.com): vui lòng nhập model Claude hợp lệ vào ô Model chat của Mì Tôm AI trong Cài đặt.");
            }
        }
        const apiBase = GenaiService.resolveApiBase(url);
        let config: TextModelConfig = isAnthropicDirect
            ? { ...getTextModelConfig('claude'), apiFormat: 'anthropic', endpointOverride: '/messages' }
            : getTextModelConfig(targetModel);
        // Proxy đã xác nhận không có /messages: model Claude đi theo chuẩn OpenAI /chat/completions
        const canFallbackToOpenAi = !isAnthropicDirect && config.apiFormat === 'anthropic';
        if (canFallbackToOpenAi && GenaiService._claudeOpenAiFallbackBases.has(apiBase.versioned)) {
            config = { apiFormat: 'openai', thinkingControl: 'reasoning_effort' };
        }

        const messages: any[] = [];
        let hasImageAttachment = false;

        // Xử lý contents
        if (params.contents) {
            if (typeof params.contents === 'string') {
                messages.push({ role: 'user', content: params.contents });
            } else if (Array.isArray(params.contents)) {
                for (const content of params.contents) {
                    const role = (content as any).role === 'model' ? 'assistant' : 'user';
                    const parts = (content as any).parts;

                    const hasInlineMedia =
                        Array.isArray(parts) &&
                        parts.some((p: any) => Boolean(p?.inlineData && p.inlineData.data));

                    if (parts && parts.length > 0 && !hasInlineMedia && config.apiFormat !== 'anthropic') {
                        // Gộp toàn bộ các part văn bản thuần (bao gồm cả nội dung file PDF/DOCX/TXT vừa trích xuất)
                        // thành một chuỗi string duy nhất để tương thích 100% với mọi proxy OpenAI và model text-only.
                        const joinedText = parts
                            .map((p: any) => (typeof p === 'string' ? p : (p?.text || '')))
                            .filter((t: string) => t.length > 0)
                            .join('\n\n');
                        messages.push({ role, content: joinedText });
                    } else if (parts && parts.length === 1 && parts[0].text && !parts[0].inlineData) {
                        messages.push({ role, content: parts[0].text });
                    } else if (parts && parts.length > 0) {
                        const mappedParts: any[] = [];
                        for (const p of parts) {
                            if (p.inlineData && p.inlineData.data) {
                                const mimeType = this._pdfTextService.inferMimeType(
                                    (p as any).fileName || p.inlineData.fileName,
                                    p.inlineData.mimeType,
                                    p.inlineData.data
                                );
                                if (mimeType.startsWith('audio/')) {
                                    let format = 'mp3';
                                    if (mimeType.includes('wav')) format = 'wav';
                                    mappedParts.push({
                                        type: 'input_audio',
                                        input_audio: {
                                            data: p.inlineData.data,
                                            format: format
                                        }
                                    });
                                } else if (config.apiFormat === 'anthropic') {
                                    // Chuẩn Anthropic: PDF dùng block "document", ảnh dùng block "image" (base64)
                                    if (mimeType === 'application/pdf') {
                                        mappedParts.push({
                                            type: 'document',
                                            source: { type: 'base64', media_type: mimeType, data: p.inlineData.data }
                                        });
                                    } else if (mimeType.startsWith('image/')) {
                                        hasImageAttachment = true;
                                        mappedParts.push({
                                            type: 'image',
                                            source: { type: 'base64', media_type: mimeType, data: p.inlineData.data }
                                        });
                                    } else {
                                        const decoded = this._pdfTextService.decodeUtf8FromBase64(p.inlineData.data);
                                        if (decoded) {
                                            mappedParts.push({ type: 'text', text: decoded });
                                        }
                                    }
                                } else if (mimeType.startsWith('image/')) {
                                    hasImageAttachment = true;
                                    mappedParts.push({
                                        type: 'image_url',
                                        image_url: { url: `data:${mimeType};base64,${p.inlineData.data}` }
                                    });
                                } else {
                                    // Không gửi MIME không phải ảnh vào image_url của OpenAI vì proxy sẽ lặng lẽ bỏ qua
                                    const decoded = this._pdfTextService.decodeUtf8FromBase64(p.inlineData.data);
                                    if (decoded) {
                                        mappedParts.push({ type: 'text', text: decoded });
                                    }
                                }
                            } else {
                                const txtVal = typeof p === 'string' ? p : (p?.text || '');
                                if (txtVal || config.apiFormat !== 'anthropic') {
                                    mappedParts.push({ type: 'text', text: txtVal });
                                }
                            }
                        }
                        if (config.apiFormat === 'anthropic') {
                            const nonEmpty = mappedParts.filter(
                                (mp: any) => mp.type !== 'text' || (mp.text && mp.text.trim().length > 0)
                            );
                            if (nonEmpty.length === 0) {
                                nonEmpty.push({ type: 'text', text: 'Hãy phân tích tệp đính kèm.' });
                            }
                            messages.push({ role, content: nonEmpty });
                        } else if (mappedParts.every((mp: any) => mp.type === 'text')) {
                            messages.push({
                                role,
                                content: mappedParts.map((mp: any) => mp.text).filter(Boolean).join('\n\n')
                            });
                        } else {
                            messages.push({ role, content: mappedParts });
                        }
                    }
                }
            }
        }


        // Endpoint tương đối so với gốc đã có phiên bản (VD: .../v1, .../v4, .../v1beta/openai)
        let endpointPath = (config.endpointOverride || '/chat/completions').replace(/^\/v1(?=\/)/i, '');
        if (endpointPath.includes('{model}')) {
            endpointPath = endpointPath.replace('{model}', targetModel);
        }
        let body: any = {};

        // Xử lý systemInstruction chung cho các format OpenAI / Claude / Gemini
        let sysContent = '';
        if (params.config && params.config.systemInstruction) {
            if (typeof params.config.systemInstruction === 'string') {
                sysContent = params.config.systemInstruction;
            } else if ((params.config.systemInstruction as any).parts) {
                sysContent = (params.config.systemInstruction as any).parts.map((p: any) => p.text).join('\n');
            }
        }

        if (this.aiAgentCustomInstructions) {
            sysContent += `\n\n--- HƯỚNG DẪN DÀNH CHO AI AGENT (CONTEXT TỪ MÀN HÌNH HIỆN TẠI) ---\n${this.aiAgentCustomInstructions}\n--- HẾT HƯỚNG DẪN ---`;
        }

        const lowerTargetModel = targetModel.toLowerCase();
        const thinkingCacheKey = `${apiBase.versioned}|${lowerTargetModel}`;
        const directDirective =
            'QUAN TRỌNG: Không suy luận trung gian dài dòng. Hãy xuất trực tiếp kết quả cuối cùng đúng định dạng yêu cầu ngay lập tức.';
        const shouldDisableThinking =
            (params.config as any)?.disableThinking === true ||
            GenaiService._forceDisableThinkingModels.has(thinkingCacheKey);
        const canSendThinkingParam = !GenaiService._unsupportedThinkingParamKeys.has(thinkingCacheKey);

        // Chèn hướng dẫn trả lời trực tiếp cho model/proxy đã biết là không nhận tham số điều khiển suy luận nhưng từng cạn token hoặc cần tắt suy luận
        if (shouldDisableThinking && !canSendThinkingParam) {
            sysContent = sysContent ? `${directDirective}\n\n${sysContent}` : directDirective;
        }

        // Hàm gắn cấu hình tắt / giảm suy luận trung gian phổ quát cho TẤT CẢ các dòng model & định dạng API
        const applyThinkingControlToBody = (reqBody: any, forceForAnyModel: boolean): void => {
            if (!canSendThinkingParam) return;
            if (config.apiFormat === 'gemini') {
                reqBody.generationConfig = reqBody.generationConfig || {};
                reqBody.generationConfig.thinkingConfig = {
                    thinkingBudget: lowerTargetModel.includes('pro') ? 1024 : 0
                };
                return;
            }
            if (config.apiFormat === 'anthropic') {
                delete reqBody.thinking;
                if (forceForAnyModel || lowerTargetModel.includes('thinking')) {
                    reqBody.thinking = { type: 'disabled' };
                }
                return;
            }

            // Chuẩn OpenAI (/chat/completions) - hỗ trợ mọi hệ sinh thái model
            const controlMode = config.thinkingControl || 'reasoning_effort';
            if (controlMode === 'thinking_object') {
                reqBody.thinking = { type: 'disabled' };
            } else if (controlMode === 'enable_thinking') {
                reqBody.enable_thinking = false;
            } else {
                // Đối với reasoning_effort: gửi ngay cho các model có tư duy (GPT-5, o1/o3/o4, Gemini 2.5/3.x, Grok, DeepSeek-R1, Magistral, Nemotron...)
                // hoặc gửi phổ quát cho MỌI model (kể cả model tuỳ chỉnh / router alias) khi forceForAnyModel=true hoặc đã học trong _forceDisableThinkingModels
                const isKnownReasoningEffortModel =
                    forceForAnyModel ||
                    GenaiService._forceDisableThinkingModels.has(thinkingCacheKey) ||
                    Boolean(config.useMaxCompletionTokens) ||
                    lowerTargetModel.includes('gpt-5') ||
                    lowerTargetModel.includes('o1') ||
                    lowerTargetModel.includes('o3') ||
                    lowerTargetModel.includes('o4') ||
                    lowerTargetModel.includes('gemini-2.5') ||
                    lowerTargetModel.includes('gemini-3') ||
                    lowerTargetModel.includes('grok') ||
                    lowerTargetModel.includes('r1') ||
                    lowerTargetModel.includes('reasoner') ||
                    lowerTargetModel.includes('thinking') ||
                    lowerTargetModel.includes('magistral') ||
                    lowerTargetModel.includes('nemotron');
                if (isKnownReasoningEffortModel) {
                    reqBody.reasoning_effort = 'low';
                }
            }
        };

        const useMaxCompletionTokens =
            Boolean(config.useMaxCompletionTokens) ||
            lowerTargetModel.includes('gpt-5') ||
            lowerTargetModel.includes('o1') ||
            lowerTargetModel.includes('o3') ||
            lowerTargetModel.includes('o4') ||
            lowerTargetModel.includes('deepseek-reasoner');
        const isLegacyDoubao4k = lowerTargetModel.includes('doubao') && lowerTargetModel.includes('4k');
        const explicitMaxTokens =
            params.config?.maxOutputTokens && params.config.maxOutputTokens !== 8192
                ? params.config.maxOutputTokens
                : undefined;

        if (config.apiFormat === 'gemini') {
            body = {
                contents: this._sanitizeContentsForGoogleSdk(params.contents),
                generationConfig: {
                    temperature: params.config?.temperature,
                    topP: params.config?.topP,
                    ...(explicitMaxTokens ? { maxOutputTokens: explicitMaxTokens } : {})
                }
            };
            if (sysContent) {
                body.systemInstruction = { parts: [{ text: sysContent }] };
            }
            if ((params as any).tools) {
                body.tools = (params as any).tools;
            }
            if (shouldDisableThinking) {
                applyThinkingControlToBody(body, false);
            }
            if (config.extraParams) {
                Object.assign(body, config.extraParams);
            }
        } else if (config.apiFormat === 'anthropic') {
            body = {
                model: targetModel,
                messages: messages,
                // Không khóa cứng ở 8192 để các model Claude có extended thinking đủ hạn mức sinh câu trả lời; nếu model cũ giới hạn 8192 sẽ tự lùi trong executePostRequest
                max_tokens: explicitMaxTokens || 16384,
                temperature: params.config?.temperature,
                // Các model Claude mới không cho gửi đồng thời temperature và top_p
                top_p: params.config?.temperature !== undefined ? undefined : params.config?.topP
            };
            if (sysContent) {
                body.system = sysContent;
            }
            if (shouldDisableThinking) {
                applyThinkingControlToBody(body, false);
            }
            if (config.extraParams) {
                Object.assign(body, config.extraParams);
            }
        } else {
            // Chuẩn OpenAI mặc định: KHÔNG áp cứng max_tokens=8192 lên bất kỳ model nào để tránh nghẽn suy luận (reasoning + content) trên mọi dòng model
            if (sysContent) {
                messages.unshift({ role: 'system', content: sysContent });
            }
            body = {
                model: targetModel,
                messages: messages,
                temperature: params.config?.temperature,
                top_p: params.config?.topP,
            };

            if (explicitMaxTokens) {
                if (useMaxCompletionTokens) {
                    body.max_completion_tokens = explicitMaxTokens;
                } else {
                    body.max_tokens = isLegacyDoubao4k ? Math.min(explicitMaxTokens, 4096) : explicitMaxTokens;
                }
            } else if (isLegacyDoubao4k) {
                body.max_tokens = 4096;
            }

            if (shouldDisableThinking) {
                applyThinkingControlToBody(body, false);
            }

            if (config.extraParams) {
                Object.assign(body, config.extraParams);
            }
        }

        const umodelAbortSignal: AbortSignal | undefined = (params.config as any)?.abortSignal || (params.config as any)?.signal;
        const executePostRequest = async (
            requestBody: any
        ): Promise<{ response: Response; data: any; redirected?: any }> => {
            let res = await fetch(`${apiBase.versioned}${endpointPath}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(requestBody, null, 2),
                signal: umodelAbortSignal
            });

            // Proxy không có /messages cho Claude => ghi nhớ và gửi lại theo chuẩn OpenAI /chat/completions
            if (canFallbackToOpenAi && config.apiFormat === 'anthropic' && (res.status === 404 || res.status === 405)) {
                console.warn(`[UModelverse Chat] ${apiBase.versioned}${endpointPath} trả về ${res.status}, chuyển model ${targetModel} sang chuẩn OpenAI /chat/completions.`);
                GenaiService._claudeOpenAiFallbackBases.add(apiBase.versioned);
                const redirected = await this.generateChatUModelverse(url, headers, params);
                return { response: res, data: {}, redirected };
            }

            let txt = await res.text();
            let parsedData: any = {};
            try {
                parsedData = txt ? JSON.parse(txt) : {};
            } catch {
                parsedData = {};
            }

            // Nếu proxy báo HTTP 400/422 khi gửi kèm tham số điều khiển suy luận hoặc max_tokens cao (> 8192), tự động hạ/lược bỏ và gửi lại ngay
            const hasThinkingControlParam =
                requestBody.thinking !== undefined ||
                requestBody.enable_thinking !== undefined ||
                requestBody.reasoning_effort !== undefined ||
                Boolean(requestBody.generationConfig?.thinkingConfig);
            const hasElevatedTokenLimit =
                (typeof requestBody.max_tokens === 'number' && requestBody.max_tokens > 8192) ||
                (typeof requestBody.max_completion_tokens === 'number' && requestBody.max_completion_tokens > 8192) ||
                (typeof requestBody.generationConfig?.maxOutputTokens === 'number' && requestBody.generationConfig.maxOutputTokens > 8192);

            if ((res.status === 400 || res.status === 422) && (hasThinkingControlParam || hasElevatedTokenLimit)) {
                const fallbackBody = JSON.parse(JSON.stringify(requestBody));
                if (hasThinkingControlParam) {
                    GenaiService._unsupportedThinkingParamKeys.add(thinkingCacheKey);
                    delete fallbackBody.thinking;
                    delete fallbackBody.enable_thinking;
                    delete fallbackBody.reasoning_effort;
                    if (fallbackBody.generationConfig) {
                        delete fallbackBody.generationConfig.thinkingConfig;
                    }
                }
                if (hasElevatedTokenLimit) {
                    if (config.apiFormat === 'anthropic') {
                        fallbackBody.max_tokens = 8192;
                    } else {
                        delete fallbackBody.max_tokens;
                        delete fallbackBody.max_completion_tokens;
                        if (fallbackBody.generationConfig) {
                            delete fallbackBody.generationConfig.maxOutputTokens;
                        }
                    }
                }
                res = await fetch(`${apiBase.versioned}${endpointPath}`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(fallbackBody, null, 2),
                    signal: umodelAbortSignal
                });
                txt = await res.text();
                try {
                    parsedData = txt ? JSON.parse(txt) : {};
                } catch {
                    parsedData = {};
                }
            }

            return { response: res, data: parsedData };
        };

        // Lọc sạch thẻ <think>...</think> (DeepSeek-R1, QwQ, Qwen3, MiniMax, Hunyuan, vLLM/Ollama...) và phát hiện trường hợp đứt gãy ngay trong thẻ <think>
        const sanitizeReplyContent = (
            rawContent: string
        ): { cleanedText: string; truncatedInsideThinkTag: boolean } => {
            if (!rawContent) {
                return { cleanedText: '', truncatedInsideThinkTag: false };
            }
            const withoutClosedThink = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
            if (/<think>(?![\s\S]*<\/think>)/i.test(withoutClosedThink)) {
                const beforeOpenThink = withoutClosedThink.replace(/<think>[\s\S]*$/i, '').trim();
                return {
                    cleanedText: beforeOpenThink,
                    truncatedInsideThinkTag: !beforeOpenThink
                };
            }
            return { cleanedText: withoutClosedThink, truncatedInsideThinkTag: false };
        };

        const extractReplyFromData = (
            payload: any
        ): {
            replyText: string;
            finishReason: string;
            hasToolCalls: boolean;
            truncatedInsideThinkTag: boolean;
        } => {
            if (config.apiFormat === 'gemini') {
                const candidate = payload.candidates?.[0];
                const parts = candidate?.content?.parts || [];
                const rawJoined = parts
                    .filter((p: any) => p?.text && !p?.thought)
                    .map((p: any) => p.text)
                    .join('');
                const sanitized = sanitizeReplyContent(rawJoined);
                return {
                    replyText: sanitized.cleanedText,
                    finishReason: candidate?.finishReason || '',
                    hasToolCalls: parts.some((p: any) => Boolean(p?.functionCall)),
                    truncatedInsideThinkTag: sanitized.truncatedInsideThinkTag
                };
            }
            if (config.apiFormat === 'anthropic') {
                const blocks = Array.isArray(payload.content) ? payload.content : [];
                const rawJoined = blocks
                    .filter((c: any) => c?.type === 'text')
                    .map((c: any) => c.text || '')
                    .join('');
                const sanitized = sanitizeReplyContent(rawJoined);
                return {
                    replyText: sanitized.cleanedText,
                    finishReason: payload.stop_reason || '',
                    hasToolCalls: blocks.some((c: any) => c?.type === 'tool_use'),
                    truncatedInsideThinkTag: sanitized.truncatedInsideThinkTag
                };
            }
            const choice = payload.choices?.[0];
            const rawContent =
                typeof choice?.message?.content === 'string'
                    ? choice.message.content
                    : Array.isArray(choice?.message?.content)
                    ? choice.message.content
                          .filter((c: any) => c?.type === 'text' || typeof c?.text === 'string')
                          .map((c: any) => c.text || '')
                          .join('')
                    : '';
            const sanitized = sanitizeReplyContent(rawContent);
            return {
                replyText: sanitized.cleanedText,
                finishReason: choice?.finish_reason || '',
                hasToolCalls: Boolean(choice?.message?.tool_calls?.length),
                truncatedInsideThinkTag: sanitized.truncatedInsideThinkTag
            };
        };

        let { response, data, redirected } = await executePostRequest(body);
        if (redirected) {
            return redirected;
        }

        // Nếu request có đính kèm ảnh / PDF scan nhưng model chat hiện tại trên Mì Tôm AI là model chỉ hỗ trợ text
        // (trả về HTTP 400/404/415/422 từ chối image_url / multimodal), tự động tìm model Vision khả dụng trên Mì Tôm AI để xử lý.
        if (
            !response.ok &&
            hasImageAttachment &&
            !(params.config as any)?._retriedWithVisionModel &&
            (response.status === 400 || response.status === 404 || response.status === 415 || response.status === 422)
        ) {
            const rawErrStr = String(
                (data?.error && (data.error.message || (typeof data.error === 'string' ? data.error : ''))) ||
                data?.message ||
                ''
            ).toLowerCase();
            const looksLikeVisionUnsupported =
                !rawErrStr ||
                rawErrStr.includes('image') ||
                rawErrStr.includes('vision') ||
                rawErrStr.includes('multimodal') ||
                rawErrStr.includes('content') ||
                rawErrStr.includes('string') ||
                rawErrStr.includes('array') ||
                rawErrStr.includes('unmarshal') ||
                rawErrStr.includes('media');

            if (looksLikeVisionUnsupported && !isAnthropicDirect) {
                const visionCandidate = await this._pickUModelverseVisionFallbackModel(targetModel);
                if (visionCandidate && visionCandidate !== targetModel) {
                    console.warn(
                        `[UModelverse Chat] Model "${targetModel}" từ chối đầu vào hình ảnh/PDF scan (${response.status}). Tự động chuyển sang model hỗ trợ thị giác "${visionCandidate}"...`
                    );
                    return await this.generateChatUModelverse(url, headers, {
                        ...params,
                        model: visionCandidate,
                        config: {
                            ...(params.config || {}),
                            _retriedWithVisionModel: true,
                        } as any,
                    });
                }
            }
        }

        if (!response.ok) {
            const errMsg = (data?.error && (data.error.message || (typeof data.error === 'string' ? data.error : ''))) || data?.message;
            if (hasImageAttachment && (response.status === 400 || response.status === 415 || response.status === 422)) {
                throw new Error(
                    `Model chat "${targetModel}" trên Mì Tôm AI không hỗ trợ đọc hình ảnh hoặc PDF scan (${errMsg || 'HTTP ' + response.status}). Vui lòng chọn model có hỗ trợ thị giác (như gpt-4o, gemini, claude, qwen-vl, glm-4v) trong Cài đặt Mì Tôm AI.`
                );
            }
            throw new Error(errMsg || `HTTP Error: ${response.status} (${apiBase.versioned}${endpointPath})`);
        }

        let { replyText, finishReason, hasToolCalls, truncatedInsideThinkTag } = extractReplyFromData(data);
        const isLengthFinish = (reason: string) =>
            reason === 'length' || reason === 'max_tokens' || reason === 'MAX_TOKENS';

        // Cơ chế tự phục hồi phổ quát cho TẤT CẢ các model khi cạn token lúc suy luận (content rỗng hoặc bị cắt ngang giữa thẻ <think>)
        if (((isLengthFinish(finishReason) && !replyText) || truncatedInsideThinkTag) && !hasToolCalls) {
            console.warn(`[UModelverse Chat] Model ${targetModel} cạn token khi suy luận (finish_reason=${finishReason}). Tự động gửi lại ở chế độ trả lời trực tiếp...`);
            const retryBody = JSON.parse(JSON.stringify(body));

            if (config.apiFormat === 'gemini') {
                const prevSys = retryBody.systemInstruction?.parts?.map((p: any) => p.text).join('\n') || '';
                retryBody.systemInstruction = {
                    parts: [{ text: prevSys ? `${directDirective}\n\n${prevSys}` : directDirective }]
                };
                retryBody.generationConfig = retryBody.generationConfig || {};
                delete retryBody.generationConfig.maxOutputTokens;
                applyThinkingControlToBody(retryBody, true);
            } else if (config.apiFormat === 'anthropic') {
                retryBody.system = retryBody.system ? `${directDirective}\n\n${retryBody.system}` : directDirective;
                retryBody.max_tokens = Math.max(retryBody.max_tokens || 8192, 16384);
                applyThinkingControlToBody(retryBody, true);
            } else {
                if (Array.isArray(retryBody.messages)) {
                    const sysMsg = retryBody.messages.find((m: any) => m.role === 'system');
                    if (sysMsg && typeof sysMsg.content === 'string') {
                        if (!sysMsg.content.includes(directDirective)) {
                            sysMsg.content = `${directDirective}\n\n${sysMsg.content}`;
                        }
                    } else {
                        retryBody.messages.unshift({ role: 'system', content: directDirective });
                    }
                }
                delete retryBody.max_tokens;
                delete retryBody.max_completion_tokens;

                applyThinkingControlToBody(retryBody, true);

                if (useMaxCompletionTokens) {
                    retryBody.max_completion_tokens = 16384;
                } else if (!isLegacyDoubao4k) {
                    retryBody.max_tokens = 16384;
                }
            }

            const retryResult = await executePostRequest(retryBody);
            if (retryResult.response.ok) {
                data = retryResult.data;
                const extractedRetry = extractReplyFromData(data);
                replyText = extractedRetry.replyText;
                finishReason = extractedRetry.finishReason;
                hasToolCalls = extractedRetry.hasToolCalls;
                truncatedInsideThinkTag = extractedRetry.truncatedInsideThinkTag;

                // Ghi nhớ cho MỌI model (không giới hạn riêng họ model nào) để các lượt kế tiếp tự động tắt suy luận dài dòng ngay từ đầu
                if (replyText) {
                    GenaiService._forceDisableThinkingModels.add(thinkingCacheKey);
                }
            }
        }

        if (((isLengthFinish(finishReason) && !replyText) || truncatedInsideThinkTag) && !hasToolCalls) {
            throw new Error(`Model ${targetModel} đã đạt giới hạn độ dài (max tokens) trong quá trình suy luận và bị ngắt giữa chừng. Vui lòng tăng giới hạn token trên proxy hoặc chọn model khác.`);
        }

        return {
            get text() {
                return replyText;
            },
            candidates: [
                {
                    content: {
                        parts: [{ text: replyText }],
                        role: 'model'
                    }
                }
            ],
            usageMetadata: {
                promptTokenCount: data.usage?.prompt_tokens ?? data.usage?.input_tokens,
                candidatesTokenCount: data.usage?.completion_tokens ?? data.usage?.output_tokens,
                totalTokenCount: data.usage?.total_tokens ?? (
                    data.usage?.input_tokens !== undefined ? (data.usage.input_tokens + (data.usage.output_tokens || 0)) : undefined
                )
            }
        };
    }

    // [PATCH 2026-10-17] BỘ KIỂM CHỨNG SỬA ẢNH: so sánh ảnh gốc và ảnh AI trả về bằng "dấu vân tay" ảnh (downsample 8x8 grayscale + khoảng cách Hamming).
    // Mục đích: chặn proxy/model trả về HTTP 200 "thành công" nhưng lặng lẽ VẼ ẢNH MỚI hoàn toàn (bỏ qua file ảnh gốc đính kèm).
    // Trả về true nếu ảnh kết quả vẫn giữ được bố cục/tông màu tổng thể của ảnh gốc (đủ tương đồng) => chấp nhận.
    private async verifyImageEditSimilarity(originalB64: string, resultB64: string, maxDistance = 26): Promise<boolean> {
        try {
            const loadDims = (b64: string): Promise<{ w: number, h: number } | null> => new Promise((resolve) => {
                const img = new Image();
                img.onload = () => resolve({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
                img.onerror = () => resolve(null);
                img.src = 'data:image/png;base64,' + b64;
            });
            const drawGray = (srcB64: string): Promise<number[]> => new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 8; canvas.height = 8;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) { resolve([]); return; }
                    ctx.drawImage(img, 0, 0, 8, 8);
                    const d = ctx.getImageData(0, 0, 8, 8).data;
                    const gray: number[] = [];
                    for (let i = 0; i < 64; i++) {
                        gray.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
                    }
                    resolve(gray);
                };
                img.onerror = () => resolve([]);
                img.src = 'data:image/png;base64,' + srcB64;
            });
            const oDims = await loadDims(originalB64);
            if (!oDims || oDims.w === 0 || oDims.h === 0) return true; // Không đọc được ảnh gốc => không chặn
            const rDims = await loadDims(resultB64);
            if (!rDims || rDims.w === 0 || rDims.h === 0) return false;
            const gA = await drawGray(originalB64);
            const gB = await drawGray(resultB64);
            if (gA.length !== 64 || gB.length !== 64) return true; // Không đo được => không chặn
            const avgA = gA.reduce((a, b) => a + b, 0) / 64;
            const avgB = gB.reduce((a, b) => a + b, 0) / 64;
            let dist = 0;
            for (let i = 0; i < 64; i++) {
                const bitA = gA[i] >= avgA ? 1 : 0;
                const bitB = gB[i] >= avgB ? 1 : 0;
                if (bitA !== bitB) dist++;
            }
            console.log(`[ImageEdit Verify] Khoảng cách tương đồng ảnh gốc vs kết quả: ${dist}/64 (ngưỡng chặn ${maxDistance})`);
            return dist <= maxDistance;
        } catch (e) {
            console.warn('[ImageEdit Verify] Lỗi kiểm chứng (không chặn):', e);
            return true;
        }
    }

    private async generateImageUModelverse(url: string, headers: any, params: GenerateContentParameters): Promise<any> {
        let promptText = '';
        
        const isImageEdit = (params.config as any)?.isImageEdit === true;
        const skipSimilarityCheck = (params.config as any)?.skipSimilarityCheck === true;
        const allowImageToImageFallback = (params.config as any)?.allowImageToImageFallback === true;
        const bypassModelOverride = (params.config as any)?.bypassModelOverride === true;
        let overrideModel = params.model;
        if (
            overrideModel === 'gemini-3-pro-image' ||
            overrideModel === 'imagen-3.0-generate-002' ||
            overrideModel === 'agent' ||
            overrideModel === 'AI Agent' ||
            overrideModel === 'default' ||
            (overrideModel && /^claude-/i.test(overrideModel)) ||
            (overrideModel && overrideModel.includes('gemini-') && !overrideModel.includes('image'))
        ) {
            overrideModel = null;
        }
        // Tôn trọng model do editor chỉ định khi có bypassModelOverride; ngược lại ưu tiên model hình ảnh người dùng đã cấu hình cho Mì Tôm AI
        let model = (bypassModelOverride && overrideModel)
            ? overrideModel
            : (this._umodelverseImageModel || overrideModel || (isImageEdit ? 'gemini-3.1-flash-image-preview' : 'dall-e-3'));
        let referenceBase64: string | null = null;
        if (params.contents && (params.contents as any).length > 0) {
            const firstContent = params.contents[0];
            if (firstContent.parts) {
                // Chỉ trích xuất phần text, bỏ qua phần reference images nhị phân (inlineData) để tránh lỗi định dạng prompt
                promptText = firstContent.parts
                    .filter((p: any) => p.text)
                    .map((p: any) => p.text)
                    .join(' ');

                // Trích xuất ảnh gốc (nếu có) để gửi cho các model hỗ trợ Image-to-Image qua chuẩn OpenAI
                const imgPart = firstContent.parts.find((p: any) => p.inlineData);
                if (imgPart && imgPart.inlineData) {
                    // Định dạng base64 đúng chuẩn OpenAI/Astraflow có thể yêu cầu 'data:image/png;base64,...'
                    // Ở đây phần data chỉ là chuỗi base64 thuần (từ character-dialog)
                    referenceBase64 = imgPart.inlineData.data;
                }
            }
        }

        // Tự động map aspect ratio (tỉ lệ màn hình) sang size chuẩn OpenAI-compatible
        const configRatio = (params.config as any)?.aspectRatio || (params.config as any)?.imageConfig?.aspectRatio;
        let size = (params.config as any)?.imageConfig?.imageSize || '1024x1024';

        let activeModel = model;
        
        let ratioStr = '16:9';
        if (configRatio) {
            ratioStr = String(configRatio).trim();
            const isDalle = activeModel.includes('dall-e');
            
            if (['16:9', '3:2', '4:3', '21:9', '5:4', '8:1', '4:1'].includes(ratioStr)) {
                size = isDalle ? '1792x1024' : '1920x1080'; // Chiều ngang rộng (Landscape)
            } else if (['9:16', '2:3', '3:4', '1:4', '4:5', '1:8'].includes(ratioStr)) {
                size = isDalle ? '1024x1792' : '1080x1920'; // Chiều dọc cao (Portrait)
            } else if (ratioStr === '1:1') {
                size = '1024x1024'; // Vuông
            }
        }

        // Auto-correct model names for UModelverse / Astraflow
        if (activeModel === 'gemini-3-pro-image') {
            activeModel = 'gemini-3-pro-image-preview'; // Sửa theo chuẩn tên phổ biến nhất của Google
        }

        // --- XỬ LÝ RIÊNG CHO GEMINI MODELS BẰNG GEMINI COMPATIBLE INTERFACE ---
        if (activeModel.includes('gemini')) {
            console.log(`[UModelverse Image] Dùng Gemini Compatible Interface cho model: ${activeModel}`);

            // Proxy UModelverse dùng đường dẫn /v1beta/models/{model}:generateContent
            // Base URL là .../v1 nên cần bỏ /v1 rồi thêm /v1beta/models/...
            const geminiUrl = `${GenaiService.resolveApiBase(url).root}/v1beta/models/${activeModel}:generateContent`;

            try {
                // Keep all original parts (text and any attached images)
                const originalParts = params.contents?.[0]?.parts || [{ text: promptText }];
                
                const geminiBody: any = {
                    contents: [
                        {
                            role: 'user',
                            parts: originalParts
                        }
                    ]
                };

                // Không bật google_search cho image editing để tránh can thiệp
                if (!isImageEdit) {
                    geminiBody.tools = [{ google_search: {} }];
                }

                // Cập nhật generationConfig theo tài liệu mới nhất của proxy
                // [PATCH 2026-10-17] SỬA ẢNH: editor gửi imageSize dạng pixel (VD 1920x1080) => quy đổi sang định mức chuẩn Google (1K/2K/4K)
                let outImageSize = '1K';
                try {
                    const rawSize = ((params.config as any)?.imageConfig?.imageSize || '') as string;
                    const rawRes = String((params.config as any)?.resolution || '').trim().toLowerCase();
                    const pxMatch = String(rawSize).match(/^(\d+)x(\d+)$/);
                    if (pxMatch) {
                        const maxPx = Math.max(parseInt(pxMatch[1], 10), parseInt(pxMatch[2], 10));
                        outImageSize = maxPx >= 3500 ? '4K' : (maxPx >= 1900 ? '2K' : '1K');
                    } else if (['1K', '2K', '4K'].includes(String(rawSize).toUpperCase())) {
                        outImageSize = String(rawSize).toUpperCase();
                    } else if (rawRes === '4k' || rawRes === '2160p') {
                        outImageSize = '4K';
                    } else if (rawRes === '1080p') {
                        outImageSize = '2K';
                    }
                } catch (e) {}
                geminiBody.generationConfig = {
                    responseModalities: ["TEXT", "IMAGE"],
                    imageConfig: { imageSize: outImageSize }
                };

                // Nếu user có setting configRatio
                if (configRatio) {
                    geminiBody.generationConfig.imageConfig.aspectRatio = String(configRatio).trim();
                }

                // Proxy Gemini endpoint hỗ trợ cả Authorization: Bearer và x-goog-api-key
                const apiKey = (headers['Authorization'] || '').replace('Bearer ', '').trim();
                const geminiHeaders = {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                    'x-goog-api-key': apiKey
                };

                const geminiResponse = await fetch(geminiUrl, {
                    method: 'POST',
                    headers: geminiHeaders,
                    body: JSON.stringify(geminiBody)
                });

                const geminiResponseText = await geminiResponse.text();
                let geminiData: any = {};
                try {
                    geminiData = JSON.parse(geminiResponseText);
                } catch (e) {
                    throw new Error(`Proxy trả về dữ liệu không hợp lệ (Mã lỗi ${geminiResponse.status})`);
                }

                if (geminiResponse.ok && geminiData.candidates && geminiData.candidates.length > 0) {
                    console.log(`[UModelverse Image] Tạo ảnh thành công bằng Gemini Compatible Interface!`);
                    // [PATCH 2026-10-17] KIỂM CHỨNG SỬA ẢNH: chặn proxy trả về ảnh vẽ mới hoàn toàn dù HTTP 200
                    if (isImageEdit && !skipSimilarityCheck && referenceBase64 && geminiData.candidates?.[0]?.content?.parts) {
                        const rPart = geminiData.candidates[0].content.parts.find((pp: any) => pp.inlineData && pp.inlineData.data);
                        if (rPart) {
                            const ok = await this.verifyImageEditSimilarity(referenceBase64, rPart.inlineData.data);
                            if (!ok) {
                                console.warn(`[UModelverse Image] TỪ CHỐI kết quả sửa ảnh: ảnh trả về KHÔNG còn giữ bố cục ảnh gốc (proxy đã vẽ ảnh mới). Ném lỗi để generateContent chuyển tầng dự phòng.`);
                                throw new Error('Sửa ảnh qua Gemini Interface bị từ chối: kết quả không còn giống ảnh gốc (mất bố cục).');
                            }
                        }
                    }
                    return geminiData;
                } else {
                    const errMsg = geminiData?.error?.message || geminiResponseText;
                    console.warn(`[UModelverse Image] Gemini Compatible Interface thất bại (mã ${geminiResponse.status}):`, errMsg);
                    if (isImageEdit && !(allowImageToImageFallback && this._umodelverseImageModel && this._umodelverseImageModel !== activeModel)) {
                        // Với tác vụ chỉnh sửa ảnh trực tiếp, nếu proxy không thực hiện được qua Gemini Compatible Interface thì ném lỗi ngay
                        // để hệ thống tự động fallback sang Tầng 3 (Gemini Studio API Key trực tiếp của Google) với inlineData gốc,
                        // TUYỆT ĐỐI KHÔNG fallback sang OpenAI text-to-image /images/generations vì sẽ làm mất ảnh gốc và sinh ra người/nội dung mới hoàn toàn!
                        throw new Error(`Mì Tôm AI Gemini Image Edit thất bại (Mã lỗi ${geminiResponse.status}): ${errMsg}`);
                    }
                    // Nếu proxy UModelverse không hỗ trợ endpoint Gemini Native /v1beta/models, chuyển activeModel sang model hình ảnh Mì Tôm AI (hoặc dall-e-3) để tiếp tục thử OpenAI format
                    if (this._umodelverseImageModel && this._umodelverseImageModel !== activeModel) {
                        activeModel = this._umodelverseImageModel;
                    } else if (activeModel.includes('gemini')) {
                        activeModel = this._umodelverseImageModel || 'dall-e-3';
                    }
                }
            } catch (e: any) {
                console.warn(`[UModelverse Image] Lỗi khi gọi Gemini Interface:`, e.message);
                if (isImageEdit && !(allowImageToImageFallback && this._umodelverseImageModel && this._umodelverseImageModel !== activeModel)) {
                    // Ném lỗi để fallback sang Gemini Studio trực tiếp bảo đảm giữ nguyên ảnh gốc
                    throw e;
                }
                if (this._umodelverseImageModel && this._umodelverseImageModel !== activeModel) {
                    activeModel = this._umodelverseImageModel;
                } else if (activeModel.includes('gemini')) {
                    activeModel = this._umodelverseImageModel || 'dall-e-3';
                }
            }
        }
        // --- KẾT THÚC XỬ LÝ GEMINI ---

        let b64DataUris: string[] = [];
        if (params.contents && params.contents[0] && params.contents[0].parts) {
            const imgParts = params.contents[0].parts.filter((p: any) => p.inlineData && p.inlineData.data);
            for (const imgPart of imgParts) {
                b64DataUris.push(`data:${imgPart.inlineData.mimeType || 'image/png'};base64,${imgPart.inlineData.data}`);
            }
        }

        const candidateRequests: any[] = [];

        if (b64DataUris.length > 0) {
            if (b64DataUris.length > 1) {
                // 0. Ưu tiên gửi đủ mảng nhiều ảnh tham chiếu (san_pham.*, nguoi_mau.*, boi_canh.*) cho các model hỗ trợ multi-image (VD: Seedream 4.x/5.x)
                candidateRequests.push({
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    image: b64DataUris
                });
            }
            candidateRequests.push(
                // 1. Chuẩn OpenAI Image-to-Image / Edit phổ biến nhất (dùng size, prompt, ref_image, image)
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    image: b64DataUris[0],
                    ref_image: b64DataUris[0]
                },
                // 2. Chuẩn chỉ dùng 'image' đơn lẻ
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    image: b64DataUris[0]
                },
                // 3. Chuẩn chỉ dùng 'ref_image' đơn lẻ
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    ref_image: b64DataUris[0]
                },
                // 4. Chuẩn tối giản chỉ image tham chiếu + prompt
                {
                    model: activeModel,
                    prompt: promptText,
                    image: b64DataUris[0]
                },
                // 5. Chuẩn tối giản chỉ ref_image tham chiếu + prompt
                {
                    model: activeModel,
                    prompt: promptText,
                    ref_image: b64DataUris[0]
                },
                // 6. Chuẩn OpenAI tiêu chuẩn bỏ image tham chiếu nếu proxy chỉ hỗ trợ text2image (chỉ cho phép khi KHÔNG PHẢI tác vụ sửa ảnh isImageEdit)
                ...(!isImageEdit ? [{
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size
                }] : []),
                // 7. Chuẩn kèm aspect_ratio nếu model đặc thù yêu cầu (đặt ở cuối để ưu tiên chuẩn không có aspect_ratio trước)
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    aspect_ratio: ratioStr,
                    image: b64DataUris[0]
                }
            );
        } else {
            candidateRequests.push(
                // 1. Chuẩn OpenAI tiêu chuẩn: model, prompt, n, size (không có aspect_ratio)
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size
                },
                // 2. Chuẩn có aspect_ratio cho các model sinh ảnh đặc thù
                {
                    model: activeModel,
                    prompt: promptText,
                    n: 1,
                    size: size,
                    aspect_ratio: ratioStr
                }
            );
        }

        // Option: Format siêu tối giản (bỏ n, size, image) để bypass các strict validation của model khác (chỉ khi không phải sửa ảnh)
        if (!isImageEdit) {
            candidateRequests.push({
                model: activeModel,
                prompt: promptText
            });
        }

        let lastErrorMsg = '';
        let lastResponseStatus = 200;
        let data: any = null;

        console.log(`[UModelverse Image] Bắt đầu quá trình tạo ảnh với model = ${activeModel}`);

        // --- SỬA ẢNH THEO CHUẨN OPENAI: POST /images/edits (multipart/form-data, ảnh gốc gửi dạng file) ---
        if (isImageEdit && b64DataUris.length > 0) {
            try {
                const firstImg = params.contents![0].parts!.find((p: any) => p.inlineData && p.inlineData.data) as any;
                const mime = firstImg.inlineData.mimeType || 'image/png';
                const bin = atob(firstImg.inlineData.data);
                const bytes = new Uint8Array(bin.length);
                for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
                const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : (mime.includes('webp') ? 'webp' : 'png');

                const form = new FormData();
                form.append('model', activeModel);
                form.append('prompt', promptText);
                form.append('n', '1');
                form.append('image', new Blob([bytes], { type: mime }), `image.${ext}`);

                // Không gửi 'Content-Type' để trình duyệt tự đặt boundary cho multipart
                const editHeaders: any = { 'Authorization': headers['Authorization'] };
                console.log(`[UModelverse Image] Sửa ảnh qua ${GenaiService.resolveApiBase(url).versioned}/images/edits với model = ${activeModel}`);
                const editRes = await fetch(`${GenaiService.resolveApiBase(url).versioned}/images/edits`, { method: 'POST', headers: editHeaders, body: form });
                const editText = await editRes.text();
                let editData: any = null;
                try { editData = JSON.parse(editText); } catch { /* ignore */ }

                if (editRes.ok && editData) {
                    let b64 = editData.data?.[0]?.b64_json;
                    if (!b64 && editData.data?.[0]?.url) {
                        const imgRes = await fetch(editData.data[0].url);
                        if (!imgRes.ok) throw new Error(`Không thể fetch ảnh từ url: ${imgRes.statusText}`);
                        const blob = await imgRes.blob();
                        b64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
                            reader.onerror = reject;
                            reader.readAsDataURL(blob);
                        });
                    }
                    if (b64) {
                        // [PATCH 2026-10-17] KIỂM CHỨNG SỬA ẢNH: chặn proxy trả HTTP 200 nhưng vẽ ảnh mới bỏ qua file gốc
                        if (!skipSimilarityCheck) {
                            const ok = await this.verifyImageEditSimilarity(firstImg.inlineData.data, b64);
                            if (!ok) {
                                console.warn(`[UModelverse Image] TỪ CHỐI kết quả /images/edits: ảnh trả về KHÔNG còn giữ bố cục ảnh gốc. Ném lỗi để generateContent chuyển tầng dự phòng.`);
                                throw new Error('Sửa ảnh qua /images/edits bị từ chối: kết quả không còn giống ảnh gốc (mất bố cục).');
                            }
                        }
                        return {
                            candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }], role: 'model' } }]
                        };
                    }
                    lastErrorMsg = 'Không nhận được dữ liệu ảnh từ /images/edits';
                } else {
                    lastErrorMsg = editData?.error?.message || editData?.message || `HTTP Error: ${editRes.status} ${editText.substring(0, 100)}`;
                }
                console.warn(`[UModelverse Image] /images/edits thất bại:`, lastErrorMsg);
            } catch (editErr: any) {
                lastErrorMsg = editErr?.message || String(editErr);
                console.warn(`[UModelverse Image] /images/edits gặp lỗi ngoại lệ:`, lastErrorMsg);
            }
        }

        // [PATCH 2026-10-16] SỬA ẢNH (isImageEdit): mặc định không rơi vào vòng /images/generations text-to-image thuần.
        // Chỉ cho phép thử các payload Image-to-Image có đính kèm image/ref_image khi allowImageToImageFallback=true (VD: Seedream / Flux-Kontext / Qwen trên Mì Tôm AI).
        if (isImageEdit && !(allowImageToImageFallback && b64DataUris.length > 0)) {
            throw new Error(`Sửa ảnh thất bại trên proxy Mì Tôm AI (/images/edits): ${lastErrorMsg || 'không rõ nguyên nhân'}. Hệ thống sẽ chuyển sang tầng dự phòng giữ nguyên ảnh gốc.`);
        }

        for (let i = 0; i < candidateRequests.length; i++) {
            const body = candidateRequests[i];
            console.log(`[UModelverse Image] Thử nghiệm cấu hình request ${i}:`, JSON.stringify(body));

            try {
                let targetUrl = `${GenaiService.resolveApiBase(url).versioned}/images/generations`;
                if (activeModel.includes('flux')) {
                    targetUrl = `${GenaiService.resolveApiBase(url).root}/v1/${activeModel}`;
                }

                const response = await fetch(targetUrl, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body)
                });

                lastResponseStatus = response.status;
                const responseText = await response.text();
                try {
                    data = JSON.parse(responseText);
                } catch (e) {
                    throw new Error(`Mã lỗi ${response.status}: Proxy trả về HTML hoặc text không hợp lệ thay vì JSON. (Dữ liệu trả về: ${responseText.substring(0, 50)}...)`);
                }

                if (response.ok) {
                    console.log(`[UModelverse Image] Cấu hình request ${i} thành công!`);

                    let b64 = data.data?.[0]?.b64_json;

                    // Nếu không có b64_json nhưng trả về url, tải ảnh từ URL và chuyển sang base64
                    if (!b64 && data.data?.[0]?.url) {
                        const imageUrl = data.data[0].url;
                        try {
                            const imgRes = await fetch(imageUrl);
                            if (imgRes.ok) {
                                const blob = await imgRes.blob();
                                b64 = await new Promise<string>((resolve, reject) => {
                                    const reader = new FileReader();
                                    reader.onloadend = () => {
                                        const result = reader.result as string;
                                        const base64Str = result.split(',')[1];
                                        resolve(base64Str);
                                    };
                                    reader.onerror = reject;
                                    reader.readAsDataURL(blob);
                                });
                            } else {
                                throw new Error(`Không thể fetch ảnh từ url: ${imgRes.statusText}`);
                            }
                        } catch (err: any) {
                            throw new Error(`Không thể chuyển đổi ảnh từ URL sang base64: ${err.message || err}`);
                        }
                    }

                    if (!b64) throw new Error("Không nhận được dữ liệu ảnh (base64 hoặc URL) từ proxy");

                    // Fake GenerateContentResponse format
                    return {
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        {
                                            inlineData: {
                                                mimeType: 'image/png',
                                                data: b64
                                            }
                                        }
                                    ],
                                    role: 'model'
                                }
                            }
                        ]
                    };
                } else {
                    lastErrorMsg = (data?.error && data.error.message) || data?.message || (typeof data?.error === 'string' ? data.error : '') || `HTTP Error: ${response.status}`;
                    console.warn(`[UModelverse Image] Cấu hình request ${i} thất bại:`, lastErrorMsg);

                    // Nếu lỗi do model không tồn tại thì không cần thử các format payload nữa, break ra để fallback model
                    if (lastErrorMsg.includes('does not exist') || lastResponseStatus === 404) {
                        break;
                    }
                }
            } catch (err: any) {
                lastErrorMsg = err.message || err.toString();
                console.error(`[UModelverse Image] Cấu hình request ${i} gặp lỗi ngoại lệ:`, err);
            }
        }

        // --- LỚP DỰ PHÒNG CHÓT: QUÉT DANH SÁCH MODEL ĐỂ THAY THẾ (NẾU TẤT CẢ PAYLOAD ĐỀU FAIL CHO MODEL NÀY) ---
        if (!isImageEdit) {
            console.warn(`[UModelverse Image Warning] Không thể tạo ảnh với model ${activeModel}. Đang quét tìm model sinh ảnh thay thế...`);
            try {
                const modelsRes = await fetch(`${GenaiService.resolveApiBase(url).versioned}/models`, {
                    method: 'GET',
                    headers: { 'Authorization': headers['Authorization'] }
                });
            if (modelsRes.ok) {
                const modelsText = await modelsRes.text();
                let modelsData: any = {};
                try {
                    modelsData = JSON.parse(modelsText);
                } catch (e) {
                    console.warn('[UModelverse Image Fallback Error]: Cannot parse /models response');
                }
                if (modelsData && Array.isArray(modelsData.data)) {
                    const modelIds = modelsData.data.map((m: any) => m.id);
                    const alternativeModel = modelIds.find((id: string) => {
                        const lid = id.toLowerCase();
                        return (lid.includes('flux') || lid.includes('dall') || lid.includes('sdxl') || lid.includes('stable-diffusion') || lid.includes('playground') || lid.includes('art') || lid.includes('mj') || lid.includes('midjourney')) && id !== activeModel;
                    });

                    if (alternativeModel) {
                        console.log(`[UModelverse Image Fallback] Tìm thấy model thay thế: '${alternativeModel}'. Bắt đầu thử tạo lại với payload cơ bản...`);

                        const retryBody = {
                            model: alternativeModel,
                            prompt: promptText,
                            n: 1,
                            size: size
                        };

                        const retryResponse = await fetch(`${GenaiService.resolveApiBase(url).versioned}/images/generations`, {
                            method: 'POST',
                            headers,
                            body: JSON.stringify(retryBody)
                        });
                        const retryText = await retryResponse.text();
                        let retryData: any = {};
                        try {
                            retryData = JSON.parse(retryText);
                        } catch (e) { }

                        if (retryResponse.ok) {
                            let b64 = retryData.data?.[0]?.b64_json;
                            if (!b64 && retryData.data?.[0]?.url) {
                                const imgRes = await fetch(retryData.data[0].url);
                                const blob = await imgRes.blob();
                                b64 = await new Promise<string>((resolve, reject) => {
                                    const reader = new FileReader();
                                    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
                                    reader.onerror = reject;
                                    reader.readAsDataURL(blob);
                                });
                            }
                            if (b64) {
                                return {
                                    candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }], role: 'model' } }]
                                };
                            }
                        } else {
                            lastErrorMsg = retryData?.error?.message || `HTTP Error: ${retryResponse.status}`;
                        }
                    }
                }
                }
            } catch (err) {
                console.error("[UModelverse Image Dynamic Fallback Exception]", err);
            }
        }

        throw new Error(lastErrorMsg || `HTTP Error: ${lastResponseStatus}`);
    }

    async generateText(
        params: GenerateContentParameters,
        scope?: Scope
    ): Promise<string> {
        try {
            const res = await this.generateContent(params, scope);

            const candidate = res.candidates?.[0];
            if (candidate?.content?.parts) {
                const textParts = candidate.content.parts
                    .filter((p: any) => p.text && !p.thought)
                    .map((p: any) => String(p.text).replace(/<think>[\s\S]*?<\/think>/gi, '').trim())
                    .filter((t: string) => t.length > 0);
                if (textParts.length > 0) {
                    return textParts.join('\n\n');
                }
            }

            return '';
        } catch (error) {
            console.error("GenaiService: Lỗi khi trích xuất text:", error);
            return '';
        }
    }

    /**
     * [MULTI-CHARACTER] Ghep cac anh nhan vat thanh 1 anh Character Sheet duy nhat
     * (moi anh mot o, co ten nhan vat phia duoi) de model chi nhan 1 anh van thay du
     * toan bo nhan vat. Ai doc canvas truc tiep (khong qua Electron) vi anh da la base64.
     */
    private async composeCharacterSheet(
        characterRefUrls: string[],
        characterLabels: string[]
    ): Promise<string> {
        try {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) return '';

            const count = characterRefUrls.length;
            const cols = Math.min(count, 2);
            const rows = Math.ceil(count / cols);
            const cellW = 512;
            const cellH = 640;
            const labelH = 48;
            canvas.width = cols * cellW;
            canvas.height = rows * (cellH + labelH);

            // Nen trang
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            const loadImage = async (src: string): Promise<HTMLImageElement | null> => {
                let finalSrc = src;
                // [CRITICAL-FIX] Uu tien fetch -> data URI truoc khi ve de tranh canvas bi taint
                // (CORS) gay SecurityError tai toDataURL() -> mat toan bo Character Sheet.
                if (/^https?:/i.test(src)) {
                    try {
                        const res = await fetch(src);
                        if (res.ok) {
                            const blob = await res.blob();
                            finalSrc = await new Promise<string>((resolve2) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve2(reader.result as string);
                                reader.onerror = () => resolve2(src);
                                reader.readAsDataURL(blob);
                            });
                        }
                    } catch (e) {
                        console.warn('[CharacterSheet] Fetch anh that bai, dung URL goc:', src);
                    }
                }
                return new Promise((resolve) => {
                    const img = new Image();
                    img.crossOrigin = 'Anonymous';
                    img.onload = () => resolve(img);
                    img.onerror = () => resolve(null);
                    img.src = finalSrc;
                });
            };

            for (let i = 0; i < count; i++) {
                const col = i % cols;
                const row = Math.floor(i / cols);
                const x = col * cellW;
                const y = row * (cellH + labelH);

                const img = await loadImage(characterRefUrls[i]);
                if (img) {
                    // cover-fit vao o
                    const scale = Math.max(cellW / img.width, cellH / img.height);
                    const dw = img.width * scale;
                    const dh = img.height * scale;
                    ctx.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
                } else {
                    ctx.fillStyle = '#eeeeee';
                    ctx.fillRect(x, y, cellW, cellH);
                    ctx.fillStyle = '#999999';
                    ctx.font = '16px sans-serif';
                    ctx.fillText('Image failed to load', x + 20, y + cellH / 2);
                }

                // Ky ten nhan vat ben duoi moi o
                ctx.fillStyle = '#000000';
                ctx.font = 'bold 28px sans-serif';
                ctx.textAlign = 'center';
                const label = (characterLabels[i] || `Character ${i + 1}`).substring(0, 30);
                ctx.fillText(label, x + cellW / 2, y + cellH + 34);
                ctx.textAlign = 'left';
            }

            return canvas.toDataURL('image/jpeg', 0.9);
        } catch (e) {
            console.error('[CharacterSheet] Compose failed:', e);
            return '';
        }
    }

    /**
     * [CRITICAL-FIX] Kiem tra payload co chua anh tham chieu that su khong
     * (bo qua cac truong prompt/text de tranh nham lan tu khoa "image" trong loi van).
     */
    private payloadHasImageRef(req: any): boolean {
        const stripPrompts = (obj: any): any => {
            if (Array.isArray(obj)) return obj.map(stripPrompts);
            if (obj && typeof obj === 'object') {
                const out: any = {};
                for (const k of Object.keys(obj)) {
                    const kl = k.toLowerCase();
                    if (kl === 'prompt' || kl === 'text' || kl === 'negative_prompt') continue;
                    out[k] = stripPrompts(obj[k]);
                }
                return out;
            }
            return obj;
        };
        const hasRealImageValue = (obj: any): boolean => {
            if (typeof obj === 'string') {
                return obj.length > 0; // chuỗi non-empty (base64/URL/data URI) được coi là dữ liệu ảnh
            }
            if (Array.isArray(obj)) return obj.some(hasRealImageValue);
            if (obj && typeof obj === 'object') {
                return Object.values(obj).some(hasRealImageValue);
            }
            return false;
        };
        try {
            const stripped = stripPrompts(req);
            if (!hasRealImageValue(stripped)) return false;
            const s = JSON.stringify(stripped).toLowerCase();
            return (
                s.includes('image') ||
                s.includes('img_url') ||
                s.includes('img_') ||
                s.includes('first_frame') ||
                s.includes('last_frame') ||
                s.includes('reference_urls') ||
                s.includes('refer_image') ||
                s.includes('feature_video') ||
                s.includes('base_video') ||
                s.includes('reference_video') ||
                s.includes('video_url')
            );
        } catch (e) {
            return false;
        }
    }

    public async generateVideoUModelverse(
        prompt: string,
        aspectRatio?: string,
        referenceImages?: any[],
        duration?: number,
        seed?: number,
        overrideModel?: string,
        resolution?: string,
        outMeta?: {
            url?: string | null;
            duration?: number;
            avatarDialogueText?: string;
            generateAudio?: boolean;
            _isInternalAvatarSegment?: boolean;
            characterOrientation?: 'video' | 'image';
            _retriedSeedanceVideoEdit?: boolean;
            onStatus?: (message: string, phase?: 'submitting' | 'polling' | 'downloading') => void;
        }
    ): Promise<string> {
        this.syncConfigFromStorage();

        const rawRes = String(resolution || '').trim().toLowerCase();
        const normalizedResolution: '480p' | '720p' | '1080p' | '4k' =
            rawRes === '480p'
                ? '480p'
                : rawRes === '1080p'
                  ? '1080p'
                  : rawRes === '4k' || rawRes === '2160p'
                    ? '4k'
                    : '720p';

        const url = this._umodelverseUrl;
        const key = this._umodelverseKey;
        let model = overrideModel;
        if (model && (model.includes('gemini') || model === 'agent')) {
            model = null;
        }
        model = model || this._umodelverseVideoModel || 'cogvideox-5b';

        if (GenaiService.isAnthropicDirectUrl(url)) {
            throw new Error("Anthropic (api.anthropic.com) không cung cấp API tạo video. Vui lòng dùng proxy khác cho chức năng tạo video.");
        }

        const headers = GenaiService.buildUModelverseHeaders(url, key);
        const videoApiBase = GenaiService.resolveApiBase(url);

        // --- KIỂM TRA MODEL CÓ ĐƯỢC HỖ TRỢ TRÊN PROXY KHÔNG (CÓ CACHE + DEDUPLICATE KHI CHẠY SONG SONG) ---
        try {
            const modelsEndpoint = `${videoApiBase.versioned}/models`;
            const modelsCacheKey = `${modelsEndpoint}|${GenaiService.computeKeyFingerprint(key)}`;
            let modelIds: string[] | null = null;
            const cachedModels = GenaiService._modelsListCache.get(modelsCacheKey);
            if (cachedModels && cachedModels.expiresAt > Date.now()) {
                modelIds = cachedModels.ids;
            } else {
                let inFlightModels = GenaiService._modelsListInFlight.get(modelsCacheKey);
                if (!inFlightModels) {
                    inFlightModels = (async (): Promise<string[]> => {
                        console.log(`[UModelverse] Đang kiểm tra danh sách model được hỗ trợ từ: ${modelsEndpoint} ...`);
                        const modelsRes = await fetch(modelsEndpoint, {
                            method: 'GET',
                            headers: GenaiService.buildUModelverseHeaders(url, key, false)
                        });
                        if (!modelsRes.ok) {
                            console.warn(`[UModelverse] Không thể tải danh sách model, HTTP status: ${modelsRes.status}`);
                            return [];
                        }
                        const modelsData = await modelsRes.json();
                        if (modelsData && Array.isArray(modelsData.data)) {
                            const ids = modelsData.data.map((m: any) => m.id);
                            GenaiService._modelsListCache.set(modelsCacheKey, {
                                ids,
                                expiresAt: Date.now() + 60000
                            });
                            return ids;
                        }
                        return [];
                    })();
                    GenaiService._modelsListInFlight.set(modelsCacheKey, inFlightModels);
                }
                try {
                    modelIds = await inFlightModels;
                } finally {
                    GenaiService._modelsListInFlight.delete(modelsCacheKey);
                }
            }

            if (modelIds && modelIds.length > 0) {
                const isSupported = modelIds.includes(model);
                if (!isSupported) {
                    const videoModels = modelIds.filter((id: string) =>
                        id.toLowerCase().includes('video') ||
                        id.toLowerCase().includes('magi-2') ||
                        id.toLowerCase().includes('magi2') ||
                        id.toLowerCase().includes('seedance') ||
                        id.toLowerCase().includes('veo') ||
                        id.toLowerCase().includes('cog') ||
                        id.toLowerCase().includes('kling') ||
                        id.toLowerCase().includes('luma') ||
                        id.toLowerCase().includes('vidu') ||
                        id.toLowerCase().includes('wan') ||
                        id.toLowerCase().includes('sora') ||
                        id.toLowerCase().includes('mimo') ||
                        id.toLowerCase().includes('runway')
                    );
                    console.warn(`[UModelverse Warning] Model [${model}] không có mặt trong danh sách công khai của /models. Phần mềm vẫn sẽ thử gửi request, nhưng có thể sẽ bị proxy từ chối nếu bạn chưa mua gói hoặc API key không hỗ trợ. Danh sách các model video đang hiển thị: ${videoModels.join(', ')}`);
                }
            }
        } catch (e: any) {
            console.error("[UModelverse Model Check Exception]", e);
        }

        const config = getModelverseConfig(model);
        const rawCleanPrompt = prompt;
        const isDoubaoSeedance = config?.payloadFormat === 'doubao_sdk';
        const isMagi2 = config?.payloadFormat === 'magi_2' || isMagi2Model(model);
        const isSeedance15Model = isDoubaoSeedance && (model.toLowerCase().includes('1-5') || model.toLowerCase().includes('1.5'));
        const isSeedanceV2Plus = isDoubaoSeedance && !isSeedance15Model;
        const isNativeMultiRefModel =
            isSeedanceV2Plus ||
            isMagi2 ||
            config?.payloadFormat === 'minimax_h3_max' ||
            config?.payloadFormat === 'minimax_h3' ||
            config?.payloadFormat === 'wan_sdk' ||
            config?.payloadFormat === 'happyhorse_sdk' ||
            config?.payloadFormat === 'vidu_sdk' ||
            config?.payloadFormat === 'kling_v4';

        const hasExplicitStartFrame = Boolean(
            referenceImages?.some(
                (img: any) =>
                    img.referenceType === 'START_FRAME' ||
                    img.referenceType === 'STORYBOARD' ||
                    img.referenceType === 'CONTROL_IMAGE' ||
                    img.referenceType === 'image' ||
                    img.referenceType === 'IMAGE'
            )
        );
        const hasExplicitEndFrame = Boolean(
            referenceImages?.some((img: any) => img.referenceType === 'END_FRAME')
        );
        const hasExplicitRefVideo = Boolean(
            referenceImages?.some((img: any) => img.referenceType === 'REFERENCE_VIDEO')
        );
        const refAudioItems = (referenceImages || []).filter(
            (img: any) =>
                img &&
                (img.referenceType === 'REFERENCE_AUDIO' ||
                    img.referenceType === 'reference_audio' ||
                    String(img.mimeType || '').toLowerCase().startsWith('audio/') ||
                    Boolean(img.audioUrl))
        );

        // Điều phối tự động AI Avatar đa phân đoạn khớp 100% độ dài tệp .wav/.mp3 + khóa cứng Frame 0 + lồng giọng gốc
        if ((isSeedanceV2Plus || isMagi2) && refAudioItems.length > 0 && !outMeta?._isInternalAvatarSegment) {
            return await this._generateSeedanceAvatarMultiSegment({
                prompt: rawCleanPrompt,
                aspectRatio,
                referenceImages: referenceImages || [],
                refAudioItems,
                seed,
                model,
                resolution: normalizedResolution,
                outMeta
            });
        }

        // Chuẩn hoá referenceImages sang các định dạng phổ biến cho Video model
        let refBase64Raw = '';
        let refBase64RawOriginal = ''; // Giữ lại bản base64 gốc cho các model cần (Kling v3 motion)
        let refBase64DataUri = '';
        let refBase64CdnUrl = ''; // URL CDN sau khi upload
        let refMimeType = 'image/png';
        if (referenceImages && referenceImages.length > 0) {
            // Lấy START_FRAME, STORYBOARD hoặc image người dùng đính kèm. Nếu không có, lấy CONTROL_IMAGE làm fallback.
            // Các model hỗ trợ native role: "reference_image" (Seedance 2.0/2.5, Magi-2) giữ riêng CHARACTER_REFERENCE.
            const startImg = referenceImages.find(
                img =>
                    img.referenceType === 'START_FRAME' ||
                    img.referenceType === 'STORYBOARD' ||
                    img.referenceType === 'image' ||
                    img.referenceType === 'IMAGE'
            )
                || referenceImages.find(img => img.referenceType === 'CONTROL_IMAGE')
                || (!isNativeMultiRefModel
                    ? referenceImages.find(img => img.referenceType === 'CHARACTER_REFERENCE' || img.referenceType === 'ASSET' || img.referenceType === 'STYLE_REFERENCE')
                    : undefined);
            if (startImg) {
                refBase64Raw = startImg.image?.imageBytes || (typeof startImg === 'string' ? startImg : '');
                if (refBase64Raw && refBase64Raw.startsWith('http')) {
                    refBase64DataUri = refBase64Raw;
                    refBase64CdnUrl = refBase64Raw;
                } else if (refBase64Raw && !refBase64Raw.startsWith('data:')) {
                    refBase64DataUri = `data:image/png;base64,${refBase64Raw}`;
                } else if (refBase64Raw.startsWith('data:')) {
                    refBase64DataUri = refBase64Raw;
                    refMimeType = refBase64Raw.substring(5, refBase64Raw.indexOf(';'));
                    refBase64Raw = refBase64Raw.split(',')[1];
                }
                refBase64RawOriginal = refBase64Raw; // Lưu bản base64 gốc
                
                // Upload ảnh lên CDN để tránh gửi chuỗi base64 quá lớn làm lỗi API proxy
                if (!refBase64Raw.startsWith('http')) {
                    try {
                        let imgHash = 0;
                        for (let i = 0; i < refBase64DataUri.length; i += 100) {
                            imgHash = (imgHash << 5) - imgHash + refBase64DataUri.charCodeAt(i);
                            imgHash |= 0;
                        }
                        const imgUrl = await this.uploadBase64ToCdn(refBase64DataUri, `kling_img_${Math.abs(imgHash)}.png`);
                        if (imgUrl) {
                            refBase64CdnUrl = imgUrl;
                            refBase64Raw = imgUrl; // Các model khác dùng URL
                        }
                    } catch (e) {
                        console.error("[UModelverse Image Upload Exception]", e);
                    }
                }
            }
        }

        // [NEW] Xử lý ảnh cuối (END_FRAME) cho Luma/Kling/Wan/Veo
        let endRefBase64Raw = '';
        let endRefBase64RawOriginal = ''; // Giữ bản base64 gốc
        let endRefBase64DataUri = '';
        let endRefMimeType = 'image/png';
        if (referenceImages && referenceImages.length > 0) {
            // Lấy END_FRAME hoặc REFERENCE_VIDEO
            const endImg = referenceImages.find(img => img.referenceType === 'END_FRAME' || img.referenceType === 'REFERENCE_VIDEO');
            if (endImg) {
                endRefBase64Raw = endImg.image?.imageBytes || (typeof endImg === 'string' ? endImg : '');
                if (endRefBase64Raw && endRefBase64Raw.startsWith('http')) {
                    // Nếu là URL http thì bỏ qua upload và gán thẳng
                    endRefBase64DataUri = endRefBase64Raw;
                } else if (endRefBase64Raw && !endRefBase64Raw.startsWith('data:')) {
                    const mime = endImg.referenceType === 'REFERENCE_VIDEO' ? 'video/mp4' : 'image/png';
                    endRefBase64DataUri = `data:${mime};base64,${endRefBase64Raw}`;
                } else if (endRefBase64Raw.startsWith('data:')) {
                    endRefBase64DataUri = endRefBase64Raw;
                    endRefMimeType = endRefBase64Raw.substring(5, endRefBase64Raw.indexOf(';'));
                    endRefBase64Raw = endRefBase64Raw.split(',')[1];
                }
                endRefBase64RawOriginal = endRefBase64Raw;
                
                // Upload ảnh/video lên CDN để tránh gửi chuỗi base64 quá lớn làm lỗi API proxy
                if (!endRefBase64Raw.startsWith('http')) {
                    try {
                        let hash = 0;
                        for (let i = 0; i < endRefBase64DataUri.length; i += 100) {
                            hash = (hash << 5) - hash + endRefBase64DataUri.charCodeAt(i);
                            hash |= 0;
                        }
                        const ext = endImg.referenceType === 'REFERENCE_VIDEO' ? 'mp4' : 'png';
                        const fileUrl = await this.uploadBase64ToCdn(endRefBase64DataUri, `kling_ref_${Math.abs(hash)}.${ext}`);
                        if (fileUrl) {
                            endRefBase64Raw = fileUrl;
                            endRefBase64DataUri = fileUrl;
                        }
                    } catch (e) {
                        console.error("[UModelverse Ref Upload Exception]", e);
                    }
                }
            }
        }

        // [MULTI-CHARACTER] Thu thập TẤT CẢ ảnh nhân vật / phong cách (CHARACTER_REFERENCE / ASSET / STYLE_REFERENCE).
        // Mỗi nhân vật xuất hiện trong prompt phải được gửi kèm ảnh tham chiếu tương ứng.
        let characterRefUrls: string[] = [];
        let characterRefNames: string[] = [];
        if (referenceImages && referenceImages.length > 0) {
            const charRefItems = referenceImages.filter(
                (img: any) =>
                    img.referenceType === 'CHARACTER_REFERENCE' ||
                    img.referenceType === 'ASSET' ||
                    img.referenceType === 'STYLE_REFERENCE',
            );
            for (const charImg of charRefItems) {
                let raw = charImg.image?.imageBytes || (typeof charImg === 'string' ? charImg : '');
                if (!raw) continue;
                let dataUri = '';
                if (raw.startsWith('http') || raw.startsWith('asset://')) {
                    if (!characterRefUrls.includes(raw)) {
                        characterRefUrls.push(raw);
                        characterRefNames.push(charImg.characterName || `Character ${characterRefUrls.length}`);
                    }
                    continue;
                }
                if (raw.startsWith('data:')) {
                    dataUri = raw;
                    raw = raw.split(',')[1];
                } else {
                    dataUri = `data:image/png;base64,${raw}`;
                }
                try {
                    let hash = 0;
                    for (let i = 0; i < dataUri.length; i += 100) {
                        hash = (hash << 5) - hash + dataUri.charCodeAt(i);
                        hash |= 0;
                    }
                    const cdnUrl = await this.uploadBase64ToCdn(dataUri, `char_ref_${Math.abs(hash)}.png`);
                    const finalUrl = cdnUrl || dataUri;
                    if (!characterRefUrls.includes(finalUrl)) {
                        characterRefUrls.push(finalUrl);
                        characterRefNames.push(charImg.characterName || `Character ${characterRefUrls.length}`);
                    }
                } catch (e) {
                    if (!characterRefUrls.includes(dataUri)) {
                        characterRefUrls.push(dataUri);
                        characterRefNames.push(charImg.characterName || `Character ${characterRefUrls.length}`);
                    }
                }
            }
            if (characterRefUrls.length > 0) {
                console.log(`[UModelverse] Đã chuẩn bị ${characterRefUrls.length} ảnh nhân vật tham chiếu để gửi kèm prompt:`, characterRefNames.join(', '));
            }
        }

        // [MULTI-CHARACTER] Tạo ảnh Character Sheet tổng hợp (ghép tất cả nhân vật vào 1 ảnh
        // có tên ký tên) - dùng làm ảnh chính khi model chỉ hỗ trợ 1 ảnh tham chiếu.
        // Bỏ qua với các model hỗ trợ native multi-image reference (Seedance 2.0/2.5, Magi-2).
        let characterSheetDataUri = '';
        if (characterRefUrls.length > 0 && !isNativeMultiRefModel) {
            characterSheetDataUri = await this.composeCharacterSheet(characterRefUrls, characterRefNames);
            if (characterSheetDataUri) {
                console.log(`[UModelverse] Đã tạo Character Sheet tổng hợp ${characterRefUrls.length} nhân vật.`);
            }
        }

        // [MULTI-CHARACTER] Nếu KHÔNG có ảnh storyboard/start frame, dùng Character Sheet
        // làm ảnh chính cho các format payload đơn ảnh.
        if (!isNativeMultiRefModel && !refBase64Raw && !refBase64DataUri && characterSheetDataUri) {
            try {
                const sheetCdn = await this.uploadBase64ToCdn(characterSheetDataUri, `char_sheet_main_${Date.now()}.jpg`);
                const sheetUrl = sheetCdn || characterSheetDataUri;
                refBase64CdnUrl = sheetCdn || '';
                refBase64DataUri = sheetUrl;
                refBase64Raw = sheetUrl;
                refBase64RawOriginal = characterSheetDataUri.split(',')[1] || '';
                refMimeType = 'image/jpeg';
                prompt = `${prompt}\n[CHARACTER REFERENCE: The attached image is a character reference sheet. Each cell shows one character with the character's name labeled below it. Strictly match each character's appearance, face, hairstyle and outfit to the corresponding labeled cell.]`;
                console.log('[UModelverse] Không có storyboard -> dùng Character Sheet làm ảnh chính:', sheetUrl);
            } catch (e) {
                console.error('[UModelverse] Lỗi upload Character Sheet chính:', e);
            }
        }

        // [MULTI-CHARACTER-FIX] Neu Character Sheet tao that bai nhung van co anh nhan vat,
        // dung anh nhan vat dau tien lam anh chinh de moi payload deu co anh.
        if (!isNativeMultiRefModel && !refBase64Raw && !refBase64DataUri && !characterSheetDataUri && characterRefUrls.length > 0) {
            const firstCharUrl = characterRefUrls[0];
            refBase64DataUri = firstCharUrl;
            refBase64Raw = firstCharUrl.startsWith('data:') ? firstCharUrl.split(',')[1] : firstCharUrl;
            if (!refBase64CdnUrl && firstCharUrl.startsWith('http')) {
                refBase64CdnUrl = firstCharUrl;
            }
            prompt = `${prompt}\n[CHARACTER REFERENCE: The attached image is the main character reference. Strictly match the character's appearance to the attached image.]`;
            console.log('[UModelverse] Character Sheet that bai -> dung anh nhan vat dau tien lam anh chinh.');
        }

        // --- ĐIỀU PHỐI TÁCH RIÊNG TỪNG HỌ MODEL VIDEO (video-models/handlers/*) ---
        let actualModel = model;
        if (actualModel.toLowerCase() === 'veo-3.1' || actualModel === 'Veo-3.1') {
            actualModel = 'veo-3.1-generate-001';
        } else if (actualModel.toLowerCase().includes('pixverse')) {
            actualModel = actualModel.toLowerCase();
        } else if (actualModel.toLowerCase() === 'magi2') {
            actualModel = 'magi-2';
        }

        const seedanceOriginalMediaMap = new Map<string, string>();
        const keyFpForVolce = GenaiService.computeKeyFingerprint(key);
        const volceUrlCache = GenaiService.getVolceAssetUrlCache();
        const resolveVolceMediaUrl = (rawUrl: string, region: 'cn' | 'overseas'): string => {
            if (!rawUrl || rawUrl.startsWith('asset://')) {
                return rawUrl;
            }
            const h = GenaiService.computeVolceSourceHash(rawUrl);
            const ck = `${videoApiBase.versioned}|${keyFpForVolce}|${region}|${h}`;
            const liveUri = volceUrlCache[`${ck}|LivenessFace`];
            if (liveUri && liveUri.startsWith('asset://')) {
                GenaiService._volceLivenessAssetUris.add(liveUri);
                seedanceOriginalMediaMap.set(liveUri, rawUrl);
                return liveUri;
            }
            const cachedUri = volceUrlCache[ck];
            if (cachedUri && cachedUri.startsWith('asset://')) {
                seedanceOriginalMediaMap.set(cachedUri, rawUrl);
                return cachedUri;
            }
            seedanceOriginalMediaMap.set(rawUrl, rawUrl);
            return rawUrl;
        };

        const videoHandler = resolveVideoModelHandler(model, config);
        console.log(`[UModelverse Async Video] Sử dụng handler [${videoHandler.id}] cho model ${model}`);

        const buildCtx: VideoGenerationBuildContext = {
            model,
            actualModel,
            config,
            prompt,
            rawCleanPrompt,
            aspectRatio,
            duration,
            seed,
            normalizedResolution,
            referenceImages,
            refAudioItems,
            hasExplicitStartFrame,
            hasExplicitEndFrame,
            hasExplicitRefVideo,
            refBase64Raw,
            refBase64RawOriginal,
            refBase64DataUri,
            refBase64CdnUrl,
            refMimeType,
            endRefBase64Raw,
            endRefBase64RawOriginal,
            endRefBase64DataUri,
            endRefMimeType,
            characterRefUrls,
            outMeta,
            apiUrl: url,
            apiKey: key,
            videoApiBase,
            seedanceOriginalMediaMap,
            uploadBase64ToCdn: (b64, fname, folder) => this.uploadBase64ToCdn(b64, fname, folder),
            prepareReferenceAudioUrls: (audioItems, maxDur) => this.prepareSeedanceReferenceAudioUrls(audioItems, maxDur),
            resolveVolceMediaUrl
        };

        const buildResult = await videoHandler.buildRequests(buildCtx);
        let candidateTaskRequests: any[] = [...(buildResult.requests || [])];

        // [MULTI-CHARACTER] Nếu prompt có từ 2 nhân vật trở lên, bổ sung option gửi kèm
        // đầy đủ danh sách ảnh nhân vật cho các model cũ không hỗ trợ native multi-ref.
        if (
            characterRefUrls.length > 1 &&
            !buildResult.skipMultiCharAppend
        ) {
            const primaryImg = refBase64CdnUrl || refBase64DataUri || characterRefUrls[0];
            candidateTaskRequests.push({
                model: model,
                input: {
                    prompt: prompt,
                    image_url: primaryImg,
                    first_frame_url: primaryImg,
                    reference_images: characterRefUrls
                },
                parameters: {
                    resolution: normalizedResolution === '4k' ? '1080p' : normalizedResolution,
                    aspect_ratio: aspectRatio || '16:9',
                    duration: Math.ceil(duration || 5)
                }
            });
            console.log(`[UModelverse Multi-Character] Prompt có ${characterRefUrls.length} nhân vật -> gửi kèm ${characterRefUrls.length} ảnh nhân vật.`);
        }

        // [CRITICAL-FIX] Nếu CÓ ảnh tham chiếu (storyboard hoặc nhân vật), TUYỆT ĐỐI
        // loại bỏ mọi payload chỉ có prompt (text-only).
        if (refBase64Raw || refBase64DataUri || characterRefUrls.length > 0 || hasExplicitRefVideo) {
            const beforeCount = candidateTaskRequests.length;
            candidateTaskRequests = candidateTaskRequests.filter((req: any) => {
                const hasImage = this.payloadHasImageRef(req);
                if (!hasImage) {
                    console.warn('[UModelverse Safety Filter] Loại bỏ payload KHÔNG có ảnh tham chiếu:', JSON.stringify(req).substring(0, 120));
                }
                return hasImage;
            });
            console.log(`[UModelverse Safety Filter] Payload có ảnh: ${candidateTaskRequests.length}/${beforeCount} (đã loại ${beforeCount - candidateTaskRequests.length} payload text-only).`);
            if (candidateTaskRequests.length === 0) {
                throw new Error('Có ảnh tham chiếu nhưng không xây dựng được payload hợp lệ chứa ảnh. Đã dừng để tránh tạo video bỏ qua ảnh nhân vật.');
            }
        }

        let taskId = '';
        let taskEndpointUsed = '';
        let lastErrorMsg = '';

        const baseNoV1 = videoApiBase.root;
        const baseWithV1 = videoApiBase.versioned;

        const defaultTaskEndpoints = [
            `${baseWithV1}/tasks/submit`,
            `${url}/tasks/submit`,
            `${baseWithV1}/tasks`,
            `${url}/tasks`,
            `${baseWithV1}/videos/generations`,
            `${url}/videos/generations`,
            `${baseNoV1}/tasks/submit`,
            `${baseNoV1}/tasks`
        ];
        const taskEndpoints = (
            buildResult.endpoints && buildResult.endpoints.length > 0
                ? buildResult.endpoints
                : defaultTaskEndpoints
        ).filter((ep, idx, arr) => Boolean(ep) && arr.indexOf(ep) === idx);

        console.log(`[UModelverse Async Video] Trực tiếp thử gửi yêu cầu dạng Asynchronous Task...`);
        for (const endpoint of taskEndpoints) {
            if (taskId) break;
            for (let i = 0; i < candidateTaskRequests.length; i++) {
                if (taskId) break;
                const currentBody = candidateTaskRequests[i];

                console.log(`[Task Attempt] endpoint: ${endpoint}, payload Option ${i}:`, JSON.stringify(currentBody));
                try {
                    const submitTaskOnce = async (bodyObj: any) => {
                        const nowMs = Date.now();
                        const scheduledMs = Math.max(nowMs, GenaiService._lastVideoTaskSubmitMs + 120);
                        GenaiService._lastVideoTaskSubmitMs = scheduledMs;
                        const waitMs = scheduledMs - nowMs;
                        if (waitMs > 0) {
                            await new Promise((r) => setTimeout(r, waitMs));
                        }
                        return fetch(endpoint, {
                            method: 'POST',
                            headers,
                            body: JSON.stringify(bodyObj)
                        });
                    };

                    let response = await submitTaskOnce(currentBody);
                    let responseText = await response.text();

                    // Tự động retry ngắn nếu cổng proxy giới hạn burst QPS (HTTP 429) khi tạo đồng loạt nhiều scene
                    for (let retry429 = 1; response.status === 429 && retry429 <= 2; retry429++) {
                        console.warn(`[Task Attempt] Endpoint ${endpoint} báo HTTP 429 (Rate Limit), thử lại sau ${retry429 * 1500}ms (${retry429}/2)...`);
                        await new Promise((r) => setTimeout(r, retry429 * 1500));
                        response = await submitTaskOnce(currentBody);
                        responseText = await response.text();
                    }

                    // [VOLCE-ASSET AUTO-REGISTRATION] Nếu ByteDance Seedance chặn ảnh có mặt người thật / chân thực
                    // (InputImageSensitiveContentDetected.PrivacyInformation) hoặc asset:// cũ không còn hiệu lực,
                    // tự động đăng ký ảnh/audio vào Volcengine Asset Library (group_type: AIGC -> asset://<id>) tối đa 2 vòng và gửi lại ngay.
                    for (
                        let assetPass = 0;
                        assetPass < 3 && !response.ok && config?.payloadFormat === 'doubao_sdk' && Array.isArray(currentBody?.input?.content);
                        assetPass++
                    ) {
                        const errLower = responseText.toLowerCase();
                        const contentList: any[] = currentBody.input.content;
                        const hasRawMedia = contentList.some(
                            (it: any) =>
                                (it?.type === 'image_url' && it.image_url?.url && !String(it.image_url.url).startsWith('asset://')) ||
                                (it?.type === 'video_url' && it.video_url?.url && !String(it.video_url.url).startsWith('asset://')) ||
                                (it?.type === 'audio_url' && it.audio_url?.url && !String(it.audio_url.url).startsWith('asset://'))
                        );
                        const hasAssetUri = contentList.some(
                            (it: any) =>
                                (it?.type === 'image_url' && String(it.image_url?.url || '').startsWith('asset://')) ||
                                (it?.type === 'video_url' && String(it.video_url?.url || '').startsWith('asset://')) ||
                                (it?.type === 'audio_url' && String(it.audio_url?.url || '').startsWith('asset://'))
                        );
                        const isPrivacyError =
                            errLower.includes('privacyinformation') || errLower.includes('real person');
                        const keyFpForAsset = GenaiService.computeKeyFingerprint(key);
                        // Ảnh đã nằm trong nhóm AIGC nhưng vẫn bị nhận diện là người thật -> phải chuyển sang nhóm LivenessFace
                        const hasAigcImageStillBlocked =
                            isPrivacyError &&
                            contentList.some(
                                (it: any) =>
                                    it?.type === 'image_url' &&
                                    String(it.image_url?.url || '').startsWith('asset://') &&
                                    !GenaiService._volceLivenessAssetUris.has(String(it.image_url.url))
                            );
                        const isFacePrivacyBlock =
                            (isPrivacyError || errLower.includes('audio_url')) && (hasRawMedia || hasAigcImageStillBlocked);
                        const isStaleAssetError =
                            (errLower.includes('asset not found') || errLower.includes('asset not active')) && hasAssetUri;

                        if (!isFacePrivacyBlock && !isStaleAssetError) {
                            break;
                        }

                        const assetRegion: 'cn' | 'overseas' = model.toLowerCase().includes('global') ? 'overseas' : 'cn';
                        const keyFp = keyFpForAsset;
                        const preferLiveness =
                            GenaiService._volcePreferLivenessKeys.has(`${baseWithV1}|${keyFp}`) || hasAigcImageStillBlocked;
                        console.log(`[VolceAsset] Phát hiện ${isFacePrivacyBlock ? 'chặn khuôn mặt người / media (PrivacyInformation)' : 'asset:// hết hiệu lực'} trên ${model} (${assetRegion}). Tiến hành đăng ký Volcengine Asset (${preferLiveness ? 'LivenessFace' : 'AIGC'})...`);
                        try {
                            this.toastr?.info(
                                'Đang đăng ký dữ liệu nhân vật vào Volcengine Asset Library cho Seedance (chỉ cần thực hiện 1 lần)...',
                                'Seedance AI',
                                { timeOut: 10000 }
                            );
                        } catch { /* ignore UI toast error */ }

                        const registerImageAsLiveness = async (origSource: string): Promise<string> => {
                            const liveUri = await this.registerVolceMediaAsset(
                                baseWithV1,
                                headers,
                                keyFp,
                                origSource,
                                assetRegion,
                                'Image',
                                isStaleAssetError,
                                'LivenessFace'
                            );
                            GenaiService._volceLivenessAssetUris.add(liveUri);
                            GenaiService._volcePreferLivenessKeys.add(`${baseWithV1}|${keyFp}`);
                            return liveUri;
                        };

                        let convertedCount = 0;
                        for (const item of contentList) {
                            if (item?.type === 'image_url' && item.image_url?.url) {
                                const curUrl = String(item.image_url.url);
                                const alreadyLiveness = GenaiService._volceLivenessAssetUris.has(curUrl);
                                const needsWork =
                                    isStaleAssetError ||
                                    !curUrl.startsWith('asset://') ||
                                    (hasAigcImageStillBlocked && !alreadyLiveness);
                                if (!needsWork) continue;
                                const origSource = seedanceOriginalMediaMap.get(curUrl) || curUrl;
                                if (origSource.startsWith('asset://')) continue;

                                let newAssetUri = '';
                                if (preferLiveness) {
                                    newAssetUri = await registerImageAsLiveness(origSource);
                                } else {
                                    try {
                                        newAssetUri = await this.registerVolceMediaAsset(
                                            baseWithV1,
                                            headers,
                                            keyFp,
                                            origSource,
                                            assetRegion,
                                            'Image',
                                            isStaleAssetError
                                        );
                                    } catch (aigcErr: any) {
                                        // Nhóm AIGC chỉ nhận nhân vật do AI tạo; ảnh người thật bị từ chối -> chuyển sang LivenessFace
                                        console.warn('[VolceAsset] Nhóm AIGC từ chối ảnh, chuyển sang nhóm LivenessFace (người thật):', aigcErr?.message || aigcErr);
                                        newAssetUri = await registerImageAsLiveness(origSource);
                                    }
                                }
                                seedanceOriginalMediaMap.set(newAssetUri, origSource);
                                item.image_url.url = newAssetUri;
                                convertedCount++;
                            } else if (item?.type === 'video_url' && item.video_url?.url && errLower.includes('video')) {
                                const curVidUrl = String(item.video_url.url);
                                if (isStaleAssetError || !curVidUrl.startsWith('asset://')) {
                                    const origVidSource = seedanceOriginalMediaMap.get(curVidUrl) || curVidUrl;
                                    if (!origVidSource.startsWith('asset://')) {
                                        const newVidAssetUri = await this.registerVolceMediaAsset(
                                            baseWithV1,
                                            headers,
                                            keyFp,
                                            origVidSource,
                                            assetRegion,
                                            'Video',
                                            isStaleAssetError
                                        );
                                        seedanceOriginalMediaMap.set(newVidAssetUri, origVidSource);
                                        item.video_url.url = newVidAssetUri;
                                        convertedCount++;
                                    }
                                }
                            } else if (item?.type === 'audio_url' && item.audio_url?.url && (isStaleAssetError || errLower.includes('audio'))) {
                                const curAudUrl = String(item.audio_url.url);
                                if (isStaleAssetError || !curAudUrl.startsWith('asset://')) {
                                    const origAudSource = seedanceOriginalMediaMap.get(curAudUrl) || curAudUrl;
                                    if (!origAudSource.startsWith('asset://')) {
                                        const newAudAssetUri = await this.registerVolceMediaAsset(
                                            baseWithV1,
                                            headers,
                                            keyFp,
                                            origAudSource,
                                            assetRegion,
                                            'Audio',
                                            isStaleAssetError
                                        );
                                        seedanceOriginalMediaMap.set(newAudAssetUri, origAudSource);
                                        item.audio_url.url = newAudAssetUri;
                                        convertedCount++;
                                    }
                                }
                            }
                        }

                        if (convertedCount > 0) {
                            console.log(`[VolceAsset] Đã chuyển đổi ${convertedCount} media sang asset://, gửi lại yêu cầu tạo video tới ${endpoint}...`);
                            response = await submitTaskOnce(currentBody);
                            responseText = await response.text();
                        } else {
                            break;
                        }
                    }

                    // DEBUG: Log response
                    try {
                        await fetch('https://cdn1.type.vn/debug-log', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                event: 'UMODELVERSE_RESPONSE',
                                endpoint: endpoint,
                                payloadOption: i,
                                status: response.status,
                                responseBody: responseText.substring(0, 2000),
                                timestamp: new Date().toISOString()
                            })
                        });
                    } catch (debugErr) { /* ignore */ }

                    if (response.ok) {
                        let data: any;
                        try { data = JSON.parse(responseText); } catch { data = {}; }

                        // Kiểm tra response OK nhưng body chứa lỗi
                        const errorInBody = data?.message || data?.error?.message || data?.output?.error_message || '';
                        if (errorInBody && errorInBody.toLowerCase().includes('error')) {
                            console.warn(`[Task Warning] HTTP 200 nhưng body chứa lỗi: ${errorInBody}`);
                            lastErrorMsg = errorInBody;
                            continue; // Thử payload tiếp theo
                        }

                        const idVal = data.task_id || data.id || data.output?.task_id || data.data?.task_id || data.data?.id;
                        if (idVal) {
                            taskId = idVal;
                            taskEndpointUsed = endpoint;
                            console.log(`[Task Success] Tạo task thành công! ID: ${taskId} qua endpoint: ${endpoint}`);
                            break;
                        }
                    } else {
                        console.error(`[Task Failed] Endpoint ${endpoint} trả về HTTP ${response.status}:`, responseText);
                        lastErrorMsg = responseText;

                        // Nếu là lỗi an toàn/nhạy cảm, ném lỗi luôn không thử các payload/endpoint khác nữa
                        const errStr = responseText.toLowerCase();
                        if (errStr.includes('sensitive') || errStr.includes('privacyinformation') || errStr.includes('real person') || errStr.includes('violate') || errStr.includes('safety')) {
                            if (errStr.includes('privacyinformation') || errStr.includes('real person')) {
                                throw new Error("Seedance vẫn nhận diện ảnh nhân vật là người thật sau khi đã đăng ký Volcengine Asset. Nếu đây là ảnh của chính bạn, hãy hoàn tất bước xác thực khuôn mặt trên trang vừa mở rồi bấm tạo lại; nếu là ảnh người khác, Seedance không cho phép dùng khi chưa có xác thực của chính người đó.");
                            }
                            throw new Error("Hình ảnh hoặc nội dung vi phạm tiêu chuẩn an toàn của AI (có thể AI nhận diện nhầm là ảnh người thật, bạo lực, nhạy cảm...). Vui lòng thử hình/từ khoá khác.");
                        }
                        // Lỗi hết hạn mức (quota exceeded) hoặc bị từ chối quyền API Key (HTTP 401/403) -> dừng ngay, không retry vô ích
                        if (
                            response.status === 401 ||
                            response.status === 403 ||
                            errStr.includes('quota exceeded') ||
                            errStr.includes('insufficient_quota') ||
                            errStr.includes('permission_error')
                        ) {
                            let parsedQuotaMsg = responseText;
                            try {
                                const errJson = JSON.parse(responseText);
                                parsedQuotaMsg = errJson?.error?.message || errJson?.message || responseText;
                            } catch { /* keep raw */ }
                            throw new Error(
                                `API Key đã hết hạn mức hoặc bị từ chối quyền (${model} · ${videoHandler.id}): ${parsedQuotaMsg}. Vui lòng nạp thêm hạn mức hoặc đổi API Key trong Cài đặt.`
                            );
                        }
                        // [MINIMAX-ADAPTER] Adapter cua proxy khong ho tro chuyen doi anh
                        // cho model nay -> moi payload co anh deu se bi tu choi giong het.
                        // Dung som voi thong bao ro rang thay vi thu 30+ request that bai.
                        if (errStr.includes('convertimagerequest not implemented')) {
                            throw new Error("Model này trên proxy Mì Tôm AI hiện CHẢNG hỗ trợ gửi ảnh tham chiỏu (adapter báo: ConvertImageRequest not implemented). Vui lòng chọn model khác có hỗ trợ ảnh (vd: doubao-seedance, kling, wan, veo) hoảc liên hệ nhà cung cấp proxy bổ sung tính năng.");
                        }
                    }
                } catch (e: any) {
                    console.warn(`[Task Exception] Ngoại lệ tại ${endpoint}:`, e);
                    // Bắt luôn lỗi safety, lỗi quota/quyền API key hoặc lỗi VolceAsset được ném ra từ bên trong để dừng sớm rõ ràng
                    if (
                        e.message &&
                        (e.message.includes('tiêu chuẩn an toàn của AI') ||
                            e.message.includes('API Key đã hết hạn mức') ||
                            e.message.includes('ConvertImageRequest not implemented') ||
                            e.message.includes('Volcengine Asset') ||
                            e.message.includes('Volcengine AIGC Asset') ||
                            e.message.includes('Volcengine kích hoạt Asset') ||
                            e.message.includes('người thật'))
                    ) {
                        throw e;
                    }
                }
            }
        }

        if (taskId) {
            // Polling check trạng thái của task
            const pollStartMs = Date.now();
            console.log(`[UModelverse Poll] Bắt đầu kiểm tra trạng thái video sinh từ Task ID: ${taskId}...`);
            try {
                outMeta?.onStatus?.(`Đã gửi lệnh tạo video (${model}), AI đang xử lý...`, 'polling');
            } catch { /* ignore */ }
            const maxPolls = 180; // Chờ tối đa 15 phút (180 * 5s) cho các clip Seedance 2.5 dài
            let pollCount = 0;

            // Xây dựng các format URL check status theo handler của từng model
            const taskBase = taskEndpointUsed.replace(/\/tasks(\/submit)?$/i, '').replace(/\/videos\/generations$/i, '') || url;
            let checkUrl = videoHandler.resolvePollUrl
                ? videoHandler.resolvePollUrl(taskEndpointUsed, taskId, url)
                : (taskEndpointUsed.includes('/tasks/submit') || taskEndpointUsed.includes('/tasks')
                    ? `${taskBase}/tasks/status?task_id=${taskId}`
                    : `${taskEndpointUsed}/${taskId}`);

            let completedVideoUrl = '';

            while (pollCount < maxPolls) {
                pollCount++;
                console.log(`[Poll Attempt ${pollCount}/${maxPolls}] Querying: ${checkUrl}`);
                try {
                    const fetchStatusWithTimeout = async (targetUrl: string): Promise<Response> => {
                        const ctrl = new AbortController();
                        const timer = setTimeout(() => ctrl.abort(), 30000);
                        try {
                            return await fetch(targetUrl, { method: 'GET', headers, signal: ctrl.signal });
                        } finally {
                            clearTimeout(timer);
                        }
                    };

                    let response = await fetchStatusWithTimeout(checkUrl);

                    // Fallback thử cả dạng path param /tasks/:id nếu bị 404
                    if (!response.ok) {
                        const fallbackUrl = `${taskBase}/tasks/${taskId}`;
                        console.log(`[Poll Status Failed] Thử URL fallback: ${fallbackUrl}`);
                        response = await fetchStatusWithTimeout(fallbackUrl);
                    }

                    if (response.ok) {
                        const data = await response.json();
                        const parsedByHandler = videoHandler.parseStatusResponse
                            ? videoHandler.parseStatusResponse(data)
                            : null;
                        const statusVal = (
                            parsedByHandler?.rawStatus ||
                            data.task_status ||
                            data.status ||
                            data.state ||
                            data.data?.status ||
                            data.data?.task_status ||
                            data.output?.status ||
                            data.output?.task_status ||
                            ''
                        ).toLowerCase();

                        console.log(`[Poll Response] Task status (${videoHandler.id}): ${statusVal}`);

                        // Debug log mỗi 6 poll (30s) để không spam
                        if (pollCount % 6 === 1) {
                            try {
                                await fetch('https://cdn1.type.vn/debug-log', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        event: 'POLL_STATUS',
                                        pollCount,
                                        checkUrl,
                                        statusVal,
                                        responseKeys: Object.keys(data),
                                        rawResponse: JSON.stringify(data).substring(0, 500),
                                        timestamp: new Date().toISOString()
                                    })
                                });
                            } catch (debugErr) { /* ignore */ }
                        }

                        const isSuccess = parsedByHandler
                            ? parsedByHandler.state === 'success'
                            : (statusVal === 'success' || statusVal === 'succeeded' || statusVal === 'completed' || statusVal === 'done');
                        const isFailed = parsedByHandler
                            ? parsedByHandler.state === 'failed'
                            : (statusVal === 'failed' ||
                                statusVal === 'failure' ||
                                statusVal === 'error' ||
                                statusVal === 'expired' ||
                                statusVal === 'cancelled' ||
                                statusVal === 'canceled');

                        if (isSuccess) {
                            const videoUrl =
                                parsedByHandler?.videoUrl ||
                                data.video_url ||
                                data.url ||
                                (Array.isArray(data.urls) && data.urls[0]) ||
                                data.output?.video_url ||
                                data.output?.url ||
                                data.output?.video ||
                                (Array.isArray(data.output?.urls) && data.output.urls[0]) ||
                                data.output?.data?.content?.video_url ||
                                data.output?.content?.video_url ||
                                data.data?.video_url ||
                                data.data?.url ||
                                data.data?.content?.video_url ||
                                data.content?.video_url;
                            if (videoUrl) {
                                if (outMeta) {
                                    outMeta.url = videoUrl;
                                }
                                this._lastUmodelverseVideoUrl = videoUrl;
                                completedVideoUrl = String(videoUrl).trim();
                                console.log(`[Poll Success] Video đã tạo xong! Thoát vòng polling để tải về: ${completedVideoUrl}`);
                                try {
                                    outMeta?.onStatus?.('AI đã tạo xong! Đang tải tệp video về máy...', 'downloading');
                                } catch { /* ignore */ }
                                break;
                            } else {
                                throw new Error("Task báo Success nhưng không tìm thấy URL video trong JSON.");
                            }
                        } else if (isFailed) {
                            const rawErr =
                                parsedByHandler?.errorMessage ||
                                data.error_message ||
                                data.output?.error_message ||
                                data.output?.data?.error?.message ||
                                data.data?.error?.message ||
                                data.error?.message ||
                                data.output?.error ||
                                data.message ||
                                `Task kết thúc với trạng thái ${statusVal}.`;
                            let errMessage = typeof rawErr === 'string'
                                ? rawErr
                                : (rawErr?.message || JSON.stringify(rawErr));

                            if (typeof errMessage === 'string') {
                                // Seedance 2.0/2.5 phân loại prompt có reference_video là "video editing" -> bắt buộc ratio="adaptive" và duration=-1 (tự động thử lại 1 lần)
                                if (
                                    isSeedanceV2Plus &&
                                    hasExplicitRefVideo &&
                                    !outMeta?._retriedSeedanceVideoEdit &&
                                    (errMessage.includes('TaskTypeConstraint') ||
                                        (errMessage.includes('adaptive') && errMessage.includes('-1')))
                                ) {
                                    console.warn('[UModelverse Seedance] Task được phân loại Video Editing -> tự động gửi lại với ratio="adaptive" và duration=-1...');
                                    const retryMeta = outMeta || {};
                                    retryMeta._retriedSeedanceVideoEdit = true;
                                    return await this.generateVideoUModelverse(
                                        rawCleanPrompt,
                                        'adaptive',
                                        referenceImages,
                                        -1,
                                        seed,
                                        overrideModel,
                                        resolution,
                                        retryMeta
                                    );
                                }
                                if (errMessage.toLowerCase() === 'success') {
                                    errMessage = "Provider server gặp lỗi nội bộ trong quá trình render (Lỗi máy chủ). Vui lòng thử lại sau.";
                                } else if (errMessage.toLowerCase().includes('violate') || errMessage.toLowerCase().includes('safety')) {
                                    errMessage = "Nội dung vi phạm tiêu chuẩn an toàn của AI (bạo lực, nhạy cảm...). Vui lòng thử từ khoá khác.";
                                } else if (errMessage.includes('size must be between 0 and 2500')) {
                                    errMessage = "Tổng độ dài prompt gửi lên hệ thống bị giới hạn ở mức 2500 ký tự. Vui lòng rút gọn nội dung kịch bản hoặc Master Prompt.";
                                }
                            }

                            throw new Error(`Video task failed: ${errMessage}`);
                        } else {
                            const elapsedSec = Math.max(1, Math.round((Date.now() - pollStartMs) / 1000));
                            const statusLabel = statusVal ? statusVal.toUpperCase() : 'RUNNING';
                            try {
                                outMeta?.onStatus?.(`AI đang render (${model} · ${statusLabel}) · ${elapsedSec}s...`, 'polling');
                            } catch { /* ignore */ }
                        }
                    } else {
                        console.warn(`[Poll HTTP Error] Kiểm tra trạng thái trả về: ${response.status}`);
                    }
                } catch (err: any) {
                    console.error("[Poll Exception]", err);
                    if (err.message && (err.message.includes("Video task failed") || err.message.includes("không tìm thấy URL video"))) {
                        throw err;
                    }
                }

                await new Promise(resolve => setTimeout(resolve, 5000));
            }

            if (completedVideoUrl) {
                return await this.downloadVideoAsBase64(completedVideoUrl, (downloadedBytes, totalBytes) => {
                    const mbDone = (downloadedBytes / (1024 * 1024)).toFixed(1);
                    if (totalBytes > 0) {
                        const mbTotal = (totalBytes / (1024 * 1024)).toFixed(1);
                        const pct = Math.min(100, Math.round((downloadedBytes / totalBytes) * 100));
                        try {
                            outMeta?.onStatus?.(`AI đã tạo xong! Đang tải video (${mbDone} / ${mbTotal} MB · ${pct}%)...`, 'downloading');
                        } catch { /* ignore */ }
                    } else {
                        try {
                            outMeta?.onStatus?.(`AI đã tạo xong! Đang tải video (${mbDone} MB)...`, 'downloading');
                        } catch { /* ignore */ }
                    }
                });
            }
            throw new Error(`Quá thời gian chờ tạo video qua proxy (15 phút). Task ID: ${taskId}`);
        }

        if (!taskId && lastErrorMsg) {
            const errStr = lastErrorMsg.toLowerCase();
            if (errStr.includes('sensitive') || errStr.includes('privacyinformation') || errStr.includes('real person') || errStr.includes('violate') || errStr.includes('safety')) {
                throw new Error("Hình ảnh hoặc nội dung vi phạm tiêu chuẩn an toàn của AI (có thể AI nhận diện nhầm là ảnh người thật, bạo lực, nhạy cảm...). Vui lòng thử hình/từ khoá khác.");
            }
        }

        // Các họ model Async chuyên biệt (Magi-2, ByteDance Seedance, Kling Motion-Control...) không fallback sang /images/generations
        if (!taskId && !buildResult.allowSyncFallback) {
            let parsedReason = lastErrorMsg || 'Proxy không phản hồi. Kiểm tra API key và quyền truy cập model.';
            try {
                const errObj = JSON.parse(lastErrorMsg);
                parsedReason = errObj?.error?.message || errObj?.message || parsedReason;
            } catch { /* keep raw text */ }
            throw new Error(`Lỗi tạo video (${model} · ${videoHandler.id}): ${parsedReason}`);
        }

        // --- BƯỚC 2: FALLBACK SANG CƠ CHẾ SYNCHRONOUS TRUYỀN THỐNG (IMAGES/GENERATIONS) ---
        console.log(`[UModelverse Sync Fallback] Không tìm thấy hoặc lỗi tạo Asynchronous Task. Fallback qua /images/generations...`);

        let sizeVal = '1280x720';
        if (aspectRatio === '21:9') {
            sizeVal = '1344x576';
        } else if (aspectRatio === '9:16') {
            sizeVal = '720x1280';
        } else if (aspectRatio === '1:1') {
            sizeVal = '1024x1024';
        } else if (aspectRatio === '4:3') {
            sizeVal = '1024x768';
        } else if (aspectRatio === '3:4') {
            sizeVal = '768x1024';
        }

        let candidateRequests: any[] = [
            // [NEW] Thử lại các payload chuẩn xác của model đã tạo ở bước Async
            ...candidateTaskRequests,
            // Option 0 (Đầy đủ & đa dạng): Đầy đủ các tham số và nhiều cách biểu diễn để tương thích tối đa
            {
                model: model,
                prompt: prompt,
                aspect_ratio: aspectRatio || '16:9',
                aspectRatio: aspectRatio || '16:9',
                duration: duration,
                ...(referenceImages && referenceImages.length > 0 ? {
                    reference_images: referenceImages,
                    referenceImages: referenceImages,
                    config: {
                        aspectRatio: aspectRatio || '16:9',
                        referenceImages: referenceImages
                    }
                } : {})
            },
            // Option 1 (Flat size format): Định dạng phẳng với tham số size chuẩn của OpenAI
            {
                model: model,
                prompt: prompt,
                size: sizeVal
            },
            // Option 2 (Flat aspect_ratio format): Định dạng phẳng với aspect_ratio đơn giản
            {
                model: model,
                prompt: prompt,
                aspect_ratio: aspectRatio || '16:9'
            },
            // Option 3 (Nested format): Định dạng lồng nhau kiểu Kling/Vidu/Wan-AI trên UModelverse
            {
                model: model,
                input: {
                    prompt: prompt
                },
                parameters: {
                    aspect_ratio: aspectRatio || '16:9'
                }
            },
            // Option 4 (OpenAI Standard Square size): Định dạng phẳng với size vuông cơ bản
            {
                model: model,
                prompt: prompt,
                size: '1024x1024'
            },
            // Option 5 (Minimal): Định dạng tối giản nhất chỉ có model và prompt
            {
                model: model,
                prompt: prompt
            }
        ];

        // [CRITICAL-FIX] Ap dung cung bo loc cho buoc sync fallback:
        // neu co anh tham chieu thi khong duoc gui payload text-only
        if (refBase64Raw || refBase64DataUri || characterRefUrls.length > 0) {
            const beforeSync = candidateRequests.length;
            candidateRequests = candidateRequests.filter((req: any) => this.payloadHasImageRef(req));
            console.log(`[UModelverse Safety Filter][Sync] Payload có ảnh: ${candidateRequests.length}/${beforeSync}`);
            if (candidateRequests.length === 0) {
                throw new Error('Có ảnh tham chiếu nhưng không xây dựng được payload hợp lệ chứa ảnh (sync fallback).');
            }
        }

        lastErrorMsg = '';
        let lastResponseStatus = 200;

        for (let i = 0; i < candidateRequests.length; i++) {
            const currentBody = candidateRequests[i];
            console.log(`UModelverse video attempt ${i} (Body structure):`, JSON.stringify(currentBody));

            try {
                const response = await fetch(`${videoApiBase.versioned}/images/generations`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(currentBody)
                });

                lastResponseStatus = response.status;
                const data = await response.json();

                if (response.ok) {
                    console.log(`UModelverse attempt ${i} succeeded!`);
                    let videoUrl = data.data?.[0]?.url;
                    let b64 = data.data?.[0]?.b64_json;

                    if (b64) {
                        return b64;
                    }

                    if (videoUrl) {
                        if (outMeta) {
                            outMeta.url = videoUrl;
                        }
                        this._lastUmodelverseVideoUrl = videoUrl;
                        return await this.downloadVideoAsBase64(videoUrl);
                    }
                    throw new Error("Không nhận được dữ liệu video (base64 hoặc URL) từ proxy.");
                } else {
                    lastErrorMsg = (data?.error && data.error.message) || `HTTP Error: ${response.status}`;
                    console.warn(`UModelverse attempt ${i} failed:`, lastErrorMsg);
                }
            } catch (err: any) {
                lastErrorMsg = err.message || err.toString();
                console.error(`UModelverse attempt ${i} error:`, err);
            }
        }

        throw new Error(lastErrorMsg || `HTTP Error: ${lastResponseStatus}`);
    }

    public async downloadVideoAsBase64(
        videoUrl: string,
        onProgress?: (downloadedBytes: number, totalBytes: number) => void
    ): Promise<string> {
        const cleanUrl = String(videoUrl || '').trim();
        if (!cleanUrl) {
            throw new Error('URL video trống, không thể tải về.');
        }

        const electronApi = typeof window !== 'undefined' ? (window as any)?.electron : null;
        const errors: string[] = [];

        // 1. Khi chạy trong Electron: ưu tiên tải qua tiến trình chính (đa luồng Range + bỏ qua hoàn toàn CORS)
        if (electronApi && typeof electronApi.invoke === 'function') {
            if (GenaiService._downloadUrlBase64Available) {
                let unsubscribeProgress: (() => void) | null = null;
                if (onProgress && typeof electronApi.on === 'function') {
                    try {
                        unsubscribeProgress = electronApi.on('video-download-progress', (ev: any) => {
                            if (ev && ev.url === cleanUrl) {
                                onProgress(Number(ev.downloadedBytes) || 0, Number(ev.totalBytes) || 0);
                            }
                        });
                    } catch { /* ignore if old preload doesn't whitelist channel yet */ }
                }
                try {
                    const ipcRes = await electronApi.invoke('download-url-base64', {
                        url: cleanUrl,
                        timeoutMs: 240000
                    });
                    if (ipcRes?.success && typeof ipcRes.base64 === 'string' && ipcRes.base64.length > 0) {
                        return ipcRes.base64;
                    }
                    if (ipcRes?.error) {
                        errors.push(`Electron IPC: ${ipcRes.error}`);
                    }
                } catch (ipcErr: any) {
                    const msg = ipcErr?.message || String(ipcErr);
                    if (msg.includes('No handler registered') || msg.includes('Blocked unauthorized IPC')) {
                        GenaiService._downloadUrlBase64Available = false;
                    }
                    console.warn('[downloadVideoAsBase64] IPC download-url-base64 chưa khả dụng hoặc lỗi, chuyển sang IPC dự phòng ngay:', msg);
                    errors.push(`Electron IPC: ${msg}`);
                } finally {
                    if (unsubscribeProgress) {
                        try { unsubscribeProgress(); } catch { /* ignore */ }
                    }
                }
            }

            // 2. Fallback NGAY LẬP TỨC bằng bộ kênh IPC sẵn có khi tiến trình Electron chưa khởi động lại
            // (tránh chờ 120s vô ích trên browser fetch bị CORS/chậm ở CDN Trung Quốc)
            for (let attempt = 1; attempt <= 2; attempt++) {
                let tempFilePath = '';
                try {
                    const downloadedPath = await electronApi.invoke('download-temp-pdf', cleanUrl);
                    if (typeof downloadedPath === 'string' && downloadedPath.trim()) {
                        tempFilePath = downloadedPath.trim();
                        const readRes = await electronApi.invoke('read-file-base64', { filePath: tempFilePath });
                        if (readRes?.success && typeof readRes.base64 === 'string' && readRes.base64.length > 0) {
                            return readRes.base64;
                        }
                        errors.push(`Electron temp fallback #${attempt}: ${readRes?.error || 'không đọc được dữ liệu base64'}`);
                    } else {
                        errors.push(`Electron temp fallback #${attempt}: không tạo được tệp tạm`);
                    }
                } catch (legacyErr: any) {
                    errors.push(`Electron temp fallback #${attempt}: ${legacyErr?.message || String(legacyErr)}`);
                } finally {
                    if (tempFilePath) {
                        try {
                            await electronApi.invoke('delete-local-file', tempFilePath);
                        } catch { /* ignore cleanup error */ }
                    }
                }
                if (attempt < 2) {
                    await new Promise((r) => setTimeout(r, 1500));
                }
            }
        }

        // 3. Tải trực tiếp qua fetch (bản web hoặc khi Electron IPC thất bại), có timeout kết nối 25s và cập nhật tiến độ theo luồng
        try {
            const ctrl = new AbortController();
            let timer = setTimeout(() => ctrl.abort(), 25000);
            const bumpStallTimer = () => {
                clearTimeout(timer);
                timer = setTimeout(() => ctrl.abort(), 30000);
            };
            try {
                const imgRes = await fetch(cleanUrl, { signal: ctrl.signal });
                if (imgRes.ok) {
                    const totalBytes = parseInt(imgRes.headers.get('content-length') || '0', 10) || 0;
                    let blob: Blob;
                    if (imgRes.body && typeof imgRes.body.getReader === 'function') {
                        const reader = imgRes.body.getReader();
                        const parts: BlobPart[] = [];
                        let downloaded = 0;
                        let lastEmit = 0;
                        while (true) {
                            bumpStallTimer();
                            const { done, value } = await reader.read();
                            if (done) break;
                            if (value && value.byteLength > 0) {
                                parts.push(value as unknown as BlobPart);
                                downloaded += value.byteLength;
                                const now = Date.now();
                                if (onProgress && now - lastEmit >= 350) {
                                    lastEmit = now;
                                    onProgress(downloaded, totalBytes);
                                }
                            }
                        }
                        if (onProgress) onProgress(downloaded, totalBytes || downloaded);
                        blob = new Blob(parts, { type: imgRes.headers.get('content-type') || 'video/mp4' });
                    } else {
                        bumpStallTimer();
                        blob = await imgRes.blob();
                    }
                    const base64Str = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            const result = reader.result as string;
                            resolve(result.split(',')[1] || '');
                        };
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                    });
                    if (base64Str) {
                        return base64Str;
                    }
                    errors.push('Browser fetch: dữ liệu video rỗng');
                } else {
                    errors.push(`Browser fetch: HTTP ${imgRes.status} ${imgRes.statusText || ''}`.trim());
                }
            } finally {
                clearTimeout(timer);
            }
        } catch (fetchErr: any) {
            const msg = fetchErr?.message || String(fetchErr);
            console.warn('[downloadVideoAsBase64] Browser fetch bị chặn (thường do CORS hoặc timeout):', msg);
            errors.push(`Browser fetch: ${msg}`);
        }

        throw new Error(
            `Video đã tạo thành công trên máy chủ AI nhưng không thể tải tệp video về máy (${errors.join(' | ') || 'Lỗi mạng/CORS'}).`
        );
    }

    async wrap<T>(p: Promise<T>, scope?: Scope): Promise<T> {
        this._start(scope);
        try {
            return await p;
        } finally {
            this._stop(scope);
        }
    }

    /**
     * Dùng AI (Gemini) để tự động phân tích và sinh ra 3-4 câu hỏi / prompt gợi ý tiếp theo
     * dựa trên câu hỏi của người dùng và câu trả lời của AI.
     */
    async generateFollowUpPrompts(lastUserMessage: string, lastAiResponse?: string, context?: string): Promise<string[]> {
        try {
            const promptForAi = `
Dưới đây là đoạn hội thoại vừa diễn ra:
- Yêu cầu/Câu hỏi của người dùng: "${lastUserMessage}"
- Phản hồi của Trợ lý AI: "${(lastAiResponse || '').replace(/<[^>]+>/g, ' ').slice(0, 600)}"
${context ? `- Ngữ cảnh bổ sung: ${context}` : ''}

Nhiệm vụ: Bạn hãy suy nghĩ và sinh ra từ 3 đến 4 câu hỏi tiếp theo hoặc câu lệnh (prompt) gợi ý có tính liên kết cao nhất, sáng tạo, thực tế mà người dùng có thể muốn hỏi hoặc yêu cầu AI làm tiếp theo.
Yêu cầu:
1. Gợi ý phải do AI tự sinh ra dựa trên ngữ cảnh thực tế của câu hỏi và câu trả lời ở trên.
2. Mỗi gợi ý ngắn gọn (khoảng 6 - 15 từ), bắt đầu bằng 1 emoji phù hợp (ví dụ: 💬, 🚀, 📊, ❤️, 👥, ✍️, 🎯...).
3. Chỉ trả về kết quả dưới dạng JSON array duy nhất chứa các chuỗi string (không bọc code block markdown):
["Emoji Gợi ý 1", "Emoji Gợi ý 2", "Emoji Gợi ý 3"]
`.trim();

            const res: any = await this.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: promptForAi }] }],
                config: {
                    systemInstruction: 'Bạn là chuyên gia gợi ý prompt và câu hỏi tiếp theo thông minh. Chỉ trả về định dạng JSON array các chuỗi string.'
                }
            });

            const rawText = res?.text || res?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            const cleanJson = rawText.replace(/```json|```/g, '').trim();
            const parsed = JSON.parse(cleanJson);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed.filter(item => typeof item === 'string' && item.trim().length > 0);
            }
        } catch (err) {
            console.warn('[AI Follow-up Generator error]:', err);
        }
        return [];
    }

    /**
     * Dùng AI để phân tích xem yêu cầu của người dùng có phải là một hành động cần xác nhận (Confirm)
     * trước khi thực thi không, và tự động trích xuất các thông số hành động.
     */
    async analyzeActionConfirmation(prompt: string, context?: any): Promise<{
        needConfirmation: boolean;
        actionType?: string;
        actionTitle?: string;
        actionSummary?: string;
        suggestions?: string[];
    }> {
        try {
            const promptForAi = `
Yêu cầu của người dùng: "${prompt}"
${context ? `Ngữ cảnh: ${JSON.stringify(context)}` : ''}

Nhiệm vụ: Phân tích xem yêu cầu trên có phải là một thao tác cần xác nhận trước khi thực thi hay không. Đồng thời tự nghĩ ra 3 câu hỏi/prompt tiếp theo.
Trả về JSON duy nhất (không bọc code block markdown):
{
  "needConfirmation": true/false,
  "actionType": "video_interaction" | "script_execution" | "query",
  "actionTitle": "Tiêu đề tác vụ ngắn",
  "actionSummary": "Tóm tắt tác vụ cần xác nhận",
  "suggestions": ["Gợi ý 1", "Gợi ý 2", "Gợi ý 3"]
}
`.trim();

            const res: any = await this.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: promptForAi }] }],
                config: {
                    systemInstruction: 'Bạn là AI phân tích ý định người dùng và điều phối tác vụ. Trả về JSON chính xác.'
                }
            });

            const rawText = res?.text || res?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            const cleanJson = rawText.replace(/```json|```/g, '').trim();
            const parsed = JSON.parse(cleanJson);
            if (parsed && typeof parsed === 'object') {
                return parsed;
            }
        } catch (err) {
            console.warn('[AI Action Confirmation Analysis error]:', err);
        }

        return {
            needConfirmation: /(https?:\/\/[^\s]+)/i.test(prompt),
            suggestions: []
        };
    }

    refreshConfig() {
        this._aiInstance = undefined;
        this._currentKey = '';
        this._umodelverseUrl = '';
        this._umodelverseKey = '';
        this.syncConfigFromStorage();
    }

    /**
     * Loại bỏ các thuộc tính mở rộng nội bộ (như fileName, referenceType, characterName)
     * khỏi các Part trong contents trước khi gửi sang Google GenAI SDK / Gemini REST API
     * để tránh lỗi Protobuf HTTP 400 "Unknown name".
     */
    private _sanitizeContentsForGoogleSdk(contents: any): any {
        if (!contents || !Array.isArray(contents)) {
            return contents;
        }
        return contents.map((content: any) => {
            if (!content || typeof content !== 'object' || !Array.isArray(content.parts)) {
                return content;
            }
            const cleanParts = content.parts.map((part: any) => {
                if (!part || typeof part !== 'object') {
                    return part;
                }
                const cleanPart: any = {};
                if (part.text !== undefined) cleanPart.text = part.text;
                if (part.inlineData && typeof part.inlineData === 'object') {
                    cleanPart.inlineData = {
                        mimeType: part.inlineData.mimeType || 'image/jpeg',
                        data: part.inlineData.data,
                    };
                }
                if (part.fileData) cleanPart.fileData = part.fileData;
                if (part.functionCall) cleanPart.functionCall = part.functionCall;
                if (part.functionResponse) cleanPart.functionResponse = part.functionResponse;
                if (part.executableCode) cleanPart.executableCode = part.executableCode;
                if (part.codeExecutionResult) cleanPart.codeExecutionResult = part.codeExecutionResult;
                if (part.thought !== undefined) cleanPart.thought = part.thought;
                return Object.keys(cleanPart).length > 0 ? cleanPart : { text: '' };
            });
            return {
                ...content,
                parts: cleanParts,
            };
        });
    }

    /**
     * Chọn tự động một model có khả năng đọc ảnh / PDF scan trên Mì Tôm AI
     * khi model chat mặc định của người dùng là model chỉ hỗ trợ văn bản.
     */
    private async _pickUModelverseVisionFallbackModel(currentModel: string): Promise<string | null> {
        try {
            const available = await this.getUModelverseModels();
            if (!available || available.length === 0) {
                return null;
            }
            const currentLower = String(currentModel || '').toLowerCase();
            const nonChatRegex = /(embedding|rerank|tts|whisper|asr|audio|dall-e|imagen|flux|midjourney|magi-2|magi2|kling|sora|veo|vidu|wan|luma|hailuo|seedance|seedream|pixverse|cogvideo|moderation)/i;
            const preferredPatterns: RegExp[] = [
                /^gemini-3\.8-flash$/i,
                /^gemini-3\.7-flash$/i,
                /^gemini-2\.5-flash$/i,
                /gemini-.*flash/i,
                /^gpt-4o$/i,
                /^gpt-4\.1$/i,
                /gpt-4o/i,
                /claude-.*sonnet/i,
                /claude-3/i,
                /qwen.*vl/i,
                /glm-.*v\b/i,
                /(vision|pixtral|omni)/i,
            ];
            for (const pattern of preferredPatterns) {
                const found = available.find(
                    (id) =>
                        id &&
                        id.toLowerCase() !== currentLower &&
                        !nonChatRegex.test(id) &&
                        pattern.test(id)
                );
                if (found) {
                    return found;
                }
            }
        } catch {
            // Bỏ qua lỗi dò model dự phòng
        }
        return null;
    }

    /**
     * Tiền xử lý đồng nhất mọi tệp đính kèm trong params.contents trước khi định tuyến tới
     * Mì Tôm AI, AI Agent hoặc Gemini API Key:
     * - Nhận diện đúng MIME type qua tên file và chữ ký byte đầu (kể cả khi trình duyệt trả file.type rỗng).
     * - PDF có lớp văn bản: trích xuất toàn bộ nội dung theo trang thành văn bản thuần.
     * - PDF scan / sách ảnh (hoặc PDF chỉ có watermark ngắn): tự động render các trang ra ảnh JPEG sắc nét
     *   để cả Mì Tôm AI (OpenAI image_url / Anthropic image) lẫn Gemini API Key đọc được bằng Vision OCR.
     * - Tệp Word (.docx) và tệp văn bản (.txt, .md, .csv, .json, .html, .xml, .srt): giải mã trực tiếp thành text.
     */
    private async _convertPdfAttachmentsToText(
        params: GenerateContentParameters,
        mediaNormalizeOnly = false
    ): Promise<boolean> {
        if (!params.contents || !Array.isArray(params.contents)) {
            return false;
        }

        let changed = false;
        const isMitomActive = this.isUModelverseEnabled();

        for (const content of params.contents as any[]) {
            const parts = content?.parts;
            if (!Array.isArray(parts)) {
                continue;
            }
            for (let idx = 0; idx < parts.length; idx++) {
                const part = parts[idx];
                const inline = part?.inlineData;
                if (!inline || !inline.data) {
                    continue;
                }

                const fileNameHint: string = String(part?.fileName || inline?.fileName || '').trim();
                const detectedMime = this._pdfTextService.inferMimeType(
                    fileNameHint,
                    inline.mimeType,
                    inline.data
                );

                // Cập nhật lại MIME chuẩn xác nếu trình duyệt gửi rỗng hoặc octet-stream
                if (detectedMime && detectedMime !== 'application/octet-stream' && inline.mimeType !== detectedMime) {
                    inline.mimeType = detectedMime;
                    changed = true;
                }

                if (mediaNormalizeOnly) {
                    continue;
                }

                const label = fileNameHint ? `: "${fileNameHint}"` : '';

                // 1. Xử lý tệp PDF (văn bản & bản scan/ảnh)
                if (detectedMime === 'application/pdf') {
                    const pdfRes = await this._pdfTextService.extractPdfFromBase64(inline.data, {
                        maxPages: 80,
                        renderScannedPages: true,
                        maxImagePages: 10,
                    });

                    if (!pdfRes.isScannedOrImagePdf && pdfRes.text.trim().length > 0) {
                        parts.splice(idx, 1, {
                            text: `\n\n=== TÀI LIỆU PDF ĐÍNH KÈM${label} (${pdfRes.numPages} trang) ===\n${pdfRes.text}\n=== HẾT TÀI LIỆU PDF ===\n`,
                        });
                        changed = true;
                        continue;
                    }

                    if (pdfRes.renderedPages.length > 0) {
                        const extraText = pdfRes.text.trim()
                            ? `\nVăn bản phụ trích xuất được: "${pdfRes.text.trim()}"\n`
                            : '';
                        const replacementParts: any[] = [
                            {
                                text: `\n\n=== TÀI LIỆU PDF ĐÍNH KÈM (DẠNG TRANG ẢNH / SCAN)${label} ===\nTệp PDF gồm ${pdfRes.numPages} trang; đã chuyển ${pdfRes.renderedPages.length} trang đầu thành hình ảnh đính kèm ngay bên dưới.${extraText}Hãy quan sát và đọc kỹ toàn bộ chữ viết, tiêu đề và chi tiết trên các trang ảnh đính kèm để trả lời chính xác yêu cầu.\n=== HẾT THÔNG TIN TỆP PDF ===\n`,
                            },
                            ...pdfRes.renderedPages.map((pg) => ({
                                inlineData: {
                                    mimeType: pg.mimeType,
                                    data: pg.data,
                                },
                            })),
                        ];
                        parts.splice(idx, 1, ...replacementParts);
                        idx += replacementParts.length - 1;
                        changed = true;
                        continue;
                    }

                    if (pdfRes.text.trim().length > 0) {
                        parts.splice(idx, 1, {
                            text: `\n\n=== TÀI LIỆU PDF ĐÍNH KÈM${label} (${pdfRes.numPages} trang) ===\n${pdfRes.text}\n=== HẾT TÀI LIỆU PDF ===\n`,
                        });
                        changed = true;
                        continue;
                    }

                    // Nếu không trích xuất được text và cũng không render được canvas:
                    // Gemini API Key và Anthropic đọc được trực tiếp inlineData application/pdf, giữ nguyên inline.mimeType = 'application/pdf'
                    if (isMitomActive && !GenaiService.isAnthropicDirectUrl(this._umodelverseUrl)) {
                        console.warn('[GenaiService] Tệp PDF không có lớp văn bản và không thể render trang ảnh trên thiết bị hiện tại.');
                    }
                    continue;
                }

                // 2. Xử lý tệp Word (.docx)
                if (detectedMime.includes('wordprocessingml')) {
                    try {
                        const docxText = await this._pdfTextService.extractDocxFromBase64(inline.data);
                        if (docxText && docxText.trim().length > 0) {
                            parts.splice(idx, 1, {
                                text: `\n\n=== TÀI LIỆU WORD ĐÍNH KÈM${label} ===\n${docxText}\n=== HẾT TÀI LIỆU WORD ===\n`,
                            });
                            changed = true;
                            continue;
                        }
                    } catch (docxErr) {
                        console.warn('[GenaiService] Không thể đọc tệp DOCX đính kèm:', docxErr);
                    }
                }

                // 3. Xử lý các tệp văn bản / dữ liệu cấu trúc (.txt, .md, .csv, .json, .html, .xml, .srt...)
                if (this._pdfTextService.isTextLikeMime(detectedMime, fileNameHint)) {
                    const decodedText = this._pdfTextService.decodeUtf8FromBase64(inline.data);
                    if (decodedText && decodedText.trim().length > 0) {
                        parts.splice(idx, 1, {
                            text: `\n\n=== TỆP VĂN BẢN ĐÍNH KÈM${label} ===\n${decodedText}\n=== HẾT TỆP VĂN BẢN ===\n`,
                        });
                        changed = true;
                        continue;
                    }
                }
            }
        }

        if (changed) {
            console.info('[GenaiService] Đã chuẩn hóa và trích xuất nội dung tệp đính kèm trước khi gửi AI.');
        }
        return changed;
    }
}
