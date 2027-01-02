import { BehaviorSubject } from 'rxjs';

export interface RemoteBridgeConfig {
    url: string;
    token: string;
    enabled: boolean;
    label?: string;
}

export interface RemoteBridgeStatus {
    mode: 'native-electron' | 'remote-connected' | 'remote-connecting' | 'remote-error' | 'standalone';
    url: string;
    hostname?: string;
    version?: string;
    channelsCount?: number;
    error?: string;
    lastConnectedAt?: number;
}

const STORAGE_KEY = 'ai_type_remote_bridge';

const INVOKE_MAP: Record<string, string> = {
    // electron.*
    gscQuery: 'gsc:query',
    googleAdsKeyword: 'ads:keywordIdeas',
    exportGscPdf: 'export-gsc-pdf',
    exportGscImage: 'export-gsc-image',
    analyticsReport: 'ga:report',
    saveBase64: 'save-base64',
    overwriteFileBase64: 'overwrite-file-base64',
    getAppVersion: 'get-app-version',
    checkForUpdates: 'app:check-for-updates',
    getUpdateState: 'app:get-update-state',
    openDownloadDrive: 'app:open-download-drive',
    startGoLoginTraffic: 'gologin:start-traffic',
    stopGoLoginProfile: 'gologin:stop-profile',
    stopAllGoLoginProfiles: 'gologin:stop-all',
    extractAudio: 'extract-audio',
    getMediaDuration: 'get-media-duration',
    splitAudioSegments: 'split-audio-segments',
    exportSubtitles: 'export-subtitles',
    checkFileExists: 'check-file-exists',
    readTextFile: 'read-text-file',
    scanSubtitlesInProject: 'scan-subtitles-in-project',
    renderVideoWithFrame: 'render-video-with-frame',
    renderVideoWithSubtitles: 'render-video-with-subtitles',
    extractLastFrame: 'extract-last-frame',
    probeAndExtractFrame: 'probe-and-extract-frame',
    composeAvatarVideo: 'compose-avatar-video',
    ensurePlayableVideo: 'ensure-playable-video',
    uploadTempMedia: 'upload-temp-media',
    extractVideoFrames: 'extract-video-frames',
    extractOnlineVideoStream: 'extract-online-video-stream',
    getLivestreamWindowStatus: 'livestream-window-status',
    exportProject: 'export-project',
    importProject: 'import-project',
    setActiveLocalUser: 'set-active-local-user',
    settingsMirrorSave: 'settings-mirror:save',
    settingsMirrorLoad: 'settings-mirror:load',
    settingsMirrorClear: 'settings-mirror:clear',
    saveLocalArticle: 'save-local-article',
    exportLocalArticleDialog: 'export-local-article-dialog',
    listLocalArticles: 'list-local-articles',
    readLocalArticle: 'read-local-article',
    deleteLocalArticle: 'delete-local-article',
    getLocalStickyArticles: 'get-local-sticky-articles',
    saveLocalStickyArticles: 'save-local-sticky-articles',
    listLocalCollections: 'list-local-collections',
    saveLocalCollection: 'save-local-collection',
    updateLocalCollection: 'update-local-collection',
    storeLocalCollection: 'store-local-collection',
    removeLocalCollection: 'remove-from-local-collection',
    saveLocalScript: 'save-local-script',
    getLocalScript: 'get-local-script',
    listLocalScripts: 'list-local-scripts',
    saveLocalShopeeOffers: 'save-local-shopee-offers',
    saveLocalShopeeBrandShops: 'save-local-shopee-brand-shops',
    listLocalShopeeBrandShops: 'list-local-shopee-brand-shops',
    markLocalShopeeBrandShopStatus: 'mark-local-shopee-brand-shop-status',
    clearLocalShopeeBrandShopsProgress: 'clear-local-shopee-brand-shops-progress',
    deduplicateLocalShopeeOffers: 'deduplicate-local-shopee-offers',
    listLocalShopeeOffers: 'list-local-shopee-offers',
    listLocalShopeeOfferShops: 'list-local-shopee-offer-shops',
    listLocalShopeeOfferCategories: 'list-local-shopee-offer-categories',
    countLocalShopeeOfferUncategorized: 'count-local-shopee-offer-uncategorized',
    getLocalShopeeOffer: 'get-local-shopee-offer',
    getLocalShopeeOffersByIds: 'get-local-shopee-offers-by-ids',
    deleteLocalShopeeOffer: 'delete-local-shopee-offer',
    generateShopeeAffiliateLinks: 'generate-shopee-affiliate-links',
    resolveShopeeAffiliateLink: 'resolve-shopee-affiliate-link',
    resolveLazadaAffiliateLink: 'resolve-lazada-affiliate-link',
    fetchLazadaProductFeed: 'lazada-fetch-product-feed',
    generateLazadaAffiliateLinks: 'generate-lazada-affiliate-links',
    saveLocalLazadaOffers: 'save-local-lazada-offers',
    listLocalLazadaOffers: 'list-local-lazada-offers',
    listLocalLazadaOfferCategories: 'list-local-lazada-offer-categories',
    countLocalLazadaOfferUncategorized: 'count-local-lazada-offer-uncategorized',
    getLocalLazadaOffer: 'get-local-lazada-offer',
    deleteLocalLazadaOffer: 'delete-local-lazada-offer',
    resolveTiktokAffiliateLink: 'resolve-tiktok-affiliate-link',
    fetchTiktokProductDetails: 'fetch-tiktok-product-details',
    getLocalTiktokOffer: 'get-local-tiktok-offer',
    saveLocalTiktokOffer: 'save-local-tiktok-offer',
    listLocalTiktokOffers: 'list-local-tiktok-offers',
    deleteLocalTiktokOffer: 'delete-local-tiktok-offer',
    listLocalDomains: 'list-local-domains',
    saveLocalDomain: 'save-local-domain',
    fetchDomainMetadata: 'fetch-domain-metadata',
    fetchLinkThumbnail: 'fetch-link-thumbnail',
    listDesigns: 'designs:list',
    getDesign: 'designs:get',
    saveDesign: 'designs:save',
    deleteDesign: 'designs:delete',
    renameDesign: 'designs:rename',
    saveDesignThumbnail: 'designs:save-thumbnail',
    duplicateDesign: 'designs:duplicate',
    patchDesignVideo: 'designs:patch-video',
    listLocalTasks: 'list-local-tasks',
    saveLocalTask: 'save-local-task',
    deleteLocalTask: 'delete-local-task',
    getLocalStatistics: 'get-local-statistics',
    saveLocalChat: 'save-local-chat',
    listLocalChats: 'list-local-chats',
    getLocalChatTotal: 'get-local-chat-total',
    deleteLocalChat: 'delete-local-chat',
    listLocalWp2md: 'list-local-wp2md',
    getLocalWp2mdTotal: 'get-local-wp2md-total',
    getLocalWp2mdDetails: 'get-local-wp2md-details',
    convertLocalWp2md: 'convert-local-wp2md',
    listLocalNodes: 'list-local-nodes',
    getLocalNodesTotal: 'get-local-nodes-total',
    saveLocalNode: 'save-local-node',
    getLocalNodeDetails: 'get-local-node-details',
    listLocalComments: 'list-local-comments',
    saveLocalComment: 'save-local-comment',
    checkLocalTogether: 'check-local-together',
    listLocalForumCategories: 'list-local-forum-categories',
    createLocalForumTopic: 'create-local-forum-topic',
    listLocalLinkCollections: 'list-local-link-collections',
    getLocalLinksInCollection: 'get-local-links-in-collection',
    saveLocalLinkCollection: 'save-local-link-collection',
    storeLocalLinkCollection: 'store-local-link-collection',
    removeLocalLinkCollection: 'remove-local-link-collection',
    listLocalLinks: 'list-local-links',
    addLocalLink: 'add-local-link',
    updateLocalLink: 'update-local-link',
    listLocalFacebookPosts: 'list-local-facebook-posts',
    getLocalFacebookPostsAiFlags: 'get-local-facebook-posts-ai-flags',
    saveLocalFacebookPost: 'save-local-facebook-post',
    downloadFacebookVideoLocal: 'download-facebook-video-local',
    shareToFacebookWebview: 'share-to-facebook-webview',
    getLocalMediaPort: 'get-local-media-port',
    listLocalGoLoginTokens: 'list-local-gologin-tokens',
    addLocalGoLoginToken: 'add-local-gologin-token',
    updateLocalGoLoginToken: 'update-local-gologin-token',
    deleteLocalGoLoginProfile: 'delete-local-gologin-profile',
    listLocalYoutubeChannels: 'list-local-youtube-channels',
    getLocalYoutubeChannelVideos: 'get-local-youtube-channel-videos',
    saveLocalYoutubeChannelVideos: 'save-local-youtube-channel-videos',
    updateLocalYoutubeVideo: 'update-local-youtube-video',
    deleteLocalYoutubeChannel: 'delete-local-youtube-channel',
    syncBackupToLocalSqlite: 'sync-backup-to-local-sqlite',
    wpCategories: 'wp:categories',
    wpCreateCategory: 'wp:create-category',
    wpTags: 'wp:tags',
    wpCreateTag: 'wp:create-tag',
    wpUploadMedia: 'wp:upload-media',
    wpPosts: 'wp:posts',
    wpUpdatePost: 'wp:update-post',
    wpCreatePost: 'wp:create-post',
    wpDeletePost: 'wp:delete-post',
    extractVideoMocap3d: 'mocap:extract-video-3d',
    cancelVideoMocap3d: 'mocap:cancel-video-3d',
    extractImagePose3d: 'mocap:extract-image-3d',
    getWanAnimateColabStatus: 'wan-animate:colab-status',
    runWanAnimateColab: 'wan-animate:run-colab',
    cancelWanAnimateColab: 'wan-animate:cancel',
    generateProp3d: 'props:generate-3d',
    cancelProp3d: 'props:cancel-3d',
    getTerminalLastDirectory: 'terminal:get-last-directory',
    googleStealthLogin: 'google-stealth-login',
    typevnGoogleLogin: 'typevn-google-login',
    scanChromeApps: 'webtools:scan-chrome-apps',
    getWebToolsBridgeInfo: 'webtools:get-bridge-info',
    setWebToolsSyncTarget: 'webtools:set-sync-target',
    syncWebToolsRegistry: 'webtools:sync-tool-registry',
    importWebToolSession: 'webtools:import-session',
    exportWebToolSession: 'webtools:export-session',
    consumeWebToolPendingStorage: 'webtools:consume-pending-storage',
    getWebToolPartitionUa: 'webtools:get-partition-ua',
    getWebToolPartitionStatus: 'webtools:get-partition-status',
    fetchWebToolPartitionMedia: 'webtools:fetch-partition-media',
    autoSyncWebToolWithChrome: 'webtools:auto-sync-chrome-login',
    finishAutoSyncWebToolWithChrome: 'webtools:finish-auto-sync-chrome-login',
    requestWebToolExtensionSync: 'webtools:request-extension-sync',
    youtubeOAuthStatus: 'youtube-oauth-status',
    youtubeOAuthLogin: 'youtube-oauth-login',
    youtubeOAuthLogout: 'youtube-oauth-logout',
    youtubeOAuthSaveConfig: 'youtube-oauth-save-config',
    youtubeExtractVideoContext: 'youtube-extract-video-context',
    youtubeExtractFramesAtTimestamps: 'youtube-extract-frames-at-timestamps',
    youtubeUpdateVideoContextFrames: 'youtube-update-video-context-frames',
    youtubeUpdateVideo: 'youtube-update-video',
    // electronAPI.*
    toggleAiAgent: 'toggle-ai-agent',
    detectLocalAiClis: 'ai-agent:detect-clis',
    runLocalCliAgent: 'ai-agent:run-cli',
    cancelLocalCliAgent: 'ai-agent:cancel-cli',
    clearLocalCliSessions: 'ai-agent:clear-sessions',
    toggleZaloPlugin: 'toggle-zalo-plugin',
    toggleTiktokPlugin: 'toggle-tiktok-plugin',
    toggleColabAgent: 'toggle-colab-agent',
    loginColabGoogle: 'login-colab-google',
    exchangeColabCode: 'exchange-colab-code',
    getColabAuthStatus: 'get-colab-auth-status',
    switchColabAccount: 'switch-colab-account',
    removeColabAccount: 'remove-colab-account',
    startColabGpu: 'start-colab-gpu',
    stopColabGpu: 'stop-colab-gpu',
    checkColabGpuStatus: 'check-colab-gpu-status',
    getColabModels: 'get-colab-models',
    controlColabModel: 'control-colab-model',
    getPluginsStatus: 'get-plugins-status',
};

const EVENT_MAP: Record<string, string> = {
    onDownloadSingleVideoProgress: 'download-single-video-progress',
    onDownloadVideoProgress: 'download-video-progress',
    onToolsResponse: 'tools-response',
    onToolsLog: 'tools-log',
    onForceRenewal: 'force-renewal',
    onSecondaryData: 'secondary-data',
    onUpdateStatus: 'app:update-status',
    onLivestreamCommand: 'livestream:command',
    onLivestreamState: 'livestream:state',
    onLivestreamWindowClosed: 'livestream:closed',
    onWebviewDownloadComplete: 'webview-download-complete',
    onPdfProgress: 'pdf-analysis-progress',
    onEmailProgress: 'send-email-progress',
    onAiAgentCliStream: 'ai-agent:cli-stream',
    onMocapProgress: 'mocap:progress',
    onWanAnimateProgress: 'wan-animate:progress',
    onProp3dProgress: 'props:3d-progress',
    onWebToolSessionImported: 'webtools:session-imported',
    onGoogleAuthSynced: 'google-auth-synced',
};

const CUSTOM_WRAPPERS: Record<string, (invoke: (ch: string, ...a: any[]) => Promise<any>) => (...args: any[]) => Promise<any>> = {
    readFileBase64: (inv) => (filePath: string) => inv('read-file-base64', { filePath }),
    getProfile: (inv) => (username: string) => inv('profile:get', { username }),
    saveProfile: (inv) => (username: string, profile: any) => inv('profile:save', { username, profile }),
    saveCharacter: (inv) => (username: string, character: any) => inv('character:save', { username, character }),
    uploadCharacterGlb: (inv) => (username: string, buffer: any) => inv('character:upload-glb', { username, buffer }),
    saveCharacterGlb: (inv) => (username: string, buffer: any) => inv('character:upload-glb', { username, buffer }),
    checkCharacterGlb: (inv) => (username: string) => inv('profile:check-character-glb', { username }),
    readGlb: (inv) => (filePath: string) => inv('asset:read-glb', { filePath }),
    listAnimations: (inv) => (username: string) => inv('animations:list', { username }),
    uploadAnimation: (inv) => (username: string, name: string, buffer: any) => inv('animations:upload', { username, name, buffer }),
    deleteAnimation: (inv) => (username: string, id: string, name: string) => inv('animations:delete', { username, id, name }),
    updateAnimation: (inv) => (username: string, id: string, patch: any) => inv('animations:update', { username, id, patch }),
    listClothing: (inv) => (username: string) => inv('clothing:list', { username }),
    uploadClothing: (inv) => (username: string, name: string, slot: string, buffer: any) => inv('clothing:upload', { username, name, slot, buffer }),
    deleteClothing: (inv) => (username: string, id: string) => inv('clothing:delete', { username, id }),
    getRoom: (inv) => (username: string) => inv('room:get', { username }),
    saveRoom: (inv) => (username: string, room: any) => inv('room:save', { username, room }),
    saveWallPhoto: (inv) => (username: string, buffer: any) => inv('wall-photo:save', { username, buffer }),
    saveAvatar: (inv) => (username: string, buffer: any, ext: string) => inv('avatar:save', { username, buffer, ext }),
    getAvatar: (inv) => (username: string) => inv('avatar:get', { username }),
    saveExportVideo: (inv) => (username: string, buffer: any, filename: string) => inv('exports:save-video', { username, buffer, filename }),
    saveExportFrame: (inv) => (username: string, sessionFolder: string, frameIndex: number, buffer: any) => inv('exports:save-frame', { username, sessionFolder, frameIndex, buffer }),
    convertExportWebmToMp4: (inv) => (username: string, buffer: any, aspectRatio: any, maxDurationSec: any) => inv('exports:convert-webm-to-mp4', { username, buffer, aspectRatio, maxDurationSec }),
    trimExportMp4: (inv) => (username: string, payload: any) => inv('exports:trim-mp4', { username, ...(payload || {}) }),
    saveAiExportVideo: (inv) => (username: string, base64: string, filename: string) => inv('exports:save-ai-video', { username, base64, filename }),
    listProps: (inv) => (username: string) => inv('props:list', { username }),
    saveProps: (inv) => (username: string, props: any) => inv('props:save', { username, props }),
    uploadProp: (inv) => (username: string, name: string, position: any, scale: any, buffer: any) => inv('props:upload', { username, name, position, scale, buffer }),
    deleteProp: (inv) => (username: string, id: string) => inv('props:delete', { username, id }),
    savePropTexture: (inv) => (username: string, propId: string, dataUrl: string) => inv('props:save-texture', { username, propId, dataUrl }),
    readPropTexture: (inv) => (filePath: string) => inv('props:read-texture', { filePath }),
    getInventory: (inv) => (username: string) => inv('inventory:get', { username }),
    addInventoryItem: (inv) => (username: string, item: any) => inv('inventory:add-item', { username, item }),
    removeInventoryItem: (inv) => (username: string, itemId: string) => inv('inventory:remove-item', { username, itemId }),
};

const listeners = new Map<string, Set<(data: any) => void>>();
let activeConfig: RemoteBridgeConfig | null = null;
let ws: WebSocket | null = null;
let reconnectTimer: any = null;
let isNativeElectron = false;

export const remoteBridgeStatus$ = new BehaviorSubject<RemoteBridgeStatus>({
    mode: 'standalone',
    url: '',
});

export function isNativeElectronEnv(): boolean {
    if (typeof window === 'undefined') return false;
    return isNativeElectron || (
        !(window as any).__aiTypeRemoteShim &&
        typeof (window as any).electron?.invoke === 'function'
    );
}

/**
 * Kiểm tra ứng dụng đang chạy trên Electron Desktop thực (kể cả khi đang bật chế độ client nối tới app chính).
 */
export function hasNativeElectronRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean((window as any).__aiTypeNativeElectron?.invoke || isNativeElectronEnv());
}

export function normalizeBridgeUrl(rawUrl: string): string {
    return String(rawUrl || '').trim().replace(/\/+$/, '');
}

export function loadRemoteBridgeConfig(): RemoteBridgeConfig | null {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.url !== 'string' || typeof parsed.token !== 'string') {
            return null;
        }
        const url = normalizeBridgeUrl(parsed.url);
        const token = parsed.token.trim();
        if (!url || !token) return null;
        return {
            url,
            token,
            enabled: parsed.enabled !== false,
            label: parsed.label || '',
        };
    } catch (_) {
        return null;
    }
}

export function saveRemoteBridgeConfig(cfg: RemoteBridgeConfig): void {
    const clean: RemoteBridgeConfig = {
        url: normalizeBridgeUrl(cfg.url),
        token: String(cfg.token || '').trim(),
        enabled: cfg.enabled !== false,
        label: cfg.label || '',
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    activeConfig = clean;
}

export function clearRemoteBridgeConfig(): void {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    activeConfig = null;
    closeWebSocket();
    remoteBridgeStatus$.next({ mode: 'standalone', url: '' });
}

function appendBridgeToken(rawUrl: string, token: string): string {
    const hashIdx = rawUrl.indexOf('#');
    const hash = hashIdx >= 0 ? rawUrl.slice(hashIdx) : '';
    const base = hashIdx >= 0 ? rawUrl.slice(0, hashIdx) : rawUrl;
    if (/[?&]token=/i.test(base)) return rawUrl;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}token=${encodeURIComponent(token)}${hash}`;
}

export function isRemoteBridgeEnabled(): boolean {
    return !!(activeConfig && activeConfig.enabled);
}

export function resolveRemoteMediaUrl(url: string): string {
    if (!url || !activeConfig || !activeConfig.enabled) return url;
    const s = String(url);
    if (!s || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('assets/') || s.startsWith('./assets/')) {
        return url;
    }
    if (s.startsWith(activeConfig.url + '/')) {
        if (s.includes('/data/') || s.includes('/file?') || s.includes('/media?')) {
            return appendBridgeToken(s, activeConfig.token);
        }
        return url;
    }
    // -1. capacitor://localhost/_capacitor_file_/... hoặc https?://localhost/_capacitor_file_/...
    // (Bắt trường hợp component gọi Capacitor.convertFileSrc() trên đường dẫn file của Desktop khi iPad đang ghép nối Bridge)
    const capFileMatch = s.match(/^(?:capacitor|https?):\/\/localhost(?::\d+)?\/_capacitor_file_(\/.*)$/i);
    if (capFileMatch) {
        const rawRest = capFileMatch[1];
        const qIdx = rawRest.search(/[?#]/);
        const pathOnly = qIdx >= 0 ? rawRest.slice(0, qIdx) : rawRest;
        const suffixPart = qIdx >= 0 ? rawRest.slice(qIdx) : '';
        let decodedPath = pathOnly;
        try {
            decodedPath = decodeURIComponent(pathOnly);
        } catch (_) {}
        const lowerDecoded = decodedPath.toLowerCase();
        // Không chạm vào tệp thật nằm trong sandbox cục bộ của iOS/iPad
        const isLocalIosSandbox =
            lowerDecoded.startsWith('/var/mobile/containers/') ||
            lowerDecoded.startsWith('/private/var/mobile/containers/') ||
            lowerDecoded.includes('/library/developer/coresimulator/');
        if (!isLocalIosSandbox) {
            if (/^\/(?:smart_find|auto_find)\//i.test(decodedPath)) {
                return appendBridgeToken(
                    `${activeConfig.url}/media?u=${encodeURIComponent(rawRest.replace(/^\/+/, ''))}`,
                    activeConfig.token,
                );
            }
            const looksLikeDesktopPath =
                lowerDecoded.includes('/ai.type/data/') ||
                /^\/(?:home|users|mnt|media|opt|tmp)\//i.test(decodedPath) ||
                /^\/[a-z]:[\\/]/i.test(decodedPath);
            if (looksLikeDesktopPath) {
                let fsPath = decodedPath;
                if (/^\/[a-zA-Z]:[\\/]/.test(fsPath)) {
                    fsPath = fsPath.slice(1);
                }
                const normSlash = fsPath.replace(/\\/g, '/');
                const marker = '/ai.type/data/';
                const markerIdx = normSlash.toLowerCase().indexOf(marker);
                if (markerIdx >= 0) {
                    const rel = normSlash.slice(markerIdx + marker.length);
                    const encodedRel = rel.split('/').map((seg) => encodeURIComponent(seg)).join('/');
                    return appendBridgeToken(`${activeConfig.url}/data/${encodedRel}${suffixPart}`, activeConfig.token);
                }
                return appendBridgeToken(
                    `${activeConfig.url}/file?path=${encodeURIComponent(fsPath)}`,
                    activeConfig.token,
                );
            }
        }
    }
    // 0. media://..., media://SMART_FIND/..., media://AUTO_FIND/..., mediacors://... -> Remote Bridge /media?u=...&token=...
    if (/^(?:media|mediacors):\/+/i.test(s)) {
        const rest = s.replace(/^(?:media|mediacors):\/+/i, '');
        return appendBridgeToken(
            `${activeConfig.url}/media?u=${encodeURIComponent(rest)}`,
            activeConfig.token,
        );
    }
    // 1. http://localhost:(5454|15454)/data/... -> Remote Bridge /data/...?token=...
    const localHttpMatch = s.match(/^https?:\/\/(?:localhost|127\.0\.0\.1):(?:5454|15454)(\/data\/.+)$/i);
    if (localHttpMatch) {
        return appendBridgeToken(`${activeConfig.url}${localHttpMatch[1]}`, activeConfig.token);
    }
    // 2. file://... -> ưu tiên /data/<rel> nếu nằm trong Documents/ai.type/data, ngược lại /file?path=...
    if (/^file:\/\//i.test(s)) {
        const qIdx = s.search(/[?#]/);
        const rawPathPart = qIdx >= 0 ? s.slice(0, qIdx) : s;
        const suffixPart = qIdx >= 0 ? s.slice(qIdx) : '';
        let fsPath = rawPathPart.replace(/^file:\/\//i, '');
        try {
            fsPath = decodeURIComponent(fsPath);
        } catch (_) {}
        if (/^\/[a-zA-Z]:[\\/]/.test(fsPath)) {
            fsPath = fsPath.slice(1);
        }
        const normSlash = fsPath.replace(/\\/g, '/');
        const marker = '/ai.type/data/';
        const markerIdx = normSlash.toLowerCase().indexOf(marker);
        if (markerIdx >= 0) {
            const rel = normSlash.slice(markerIdx + marker.length);
            const encodedRel = rel.split('/').map((seg) => encodeURIComponent(seg)).join('/');
            return appendBridgeToken(`${activeConfig.url}/data/${encodedRel}${suffixPart}`, activeConfig.token);
        }
        return appendBridgeToken(
            `${activeConfig.url}/file?path=${encodeURIComponent(fsPath)}`,
            activeConfig.token,
        );
    }
    return url;
}

function rewriteCssMediaUrls(cssText: string): string {
    if (
        !cssText ||
        (!cssText.includes('5454') &&
            !cssText.includes('file://') &&
            !cssText.includes('media:/') &&
            !cssText.includes('mediacors:/') &&
            !cssText.includes('_capacitor_file_'))
    ) {
        return cssText;
    }
    return cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, quote, innerUrl) => {
        const rewritten = resolveRemoteMediaUrl(innerUrl.trim());
        return `url(${quote}${rewritten}${quote})`;
    });
}

let mediaInterceptorInstalled = false;
function installRemoteMediaInterceptors(): void {
    if (mediaInterceptorInstalled || typeof window === 'undefined') return;
    mediaInterceptorInstalled = true;

    const patchProp = (proto: any, prop: string) => {
        if (!proto) return;
        const desc = Object.getOwnPropertyDescriptor(proto, prop);
        if (!desc || !desc.set || !desc.get || !desc.configurable) return;
        Object.defineProperty(proto, prop, {
            configurable: true,
            enumerable: desc.enumerable,
            get() {
                return desc.get!.call(this);
            },
            set(value: any) {
                const next = typeof value === 'string' ? resolveRemoteMediaUrl(value) : value;
                return desc.set!.call(this, next);
            },
        });
    };

    try {
        patchProp(HTMLImageElement.prototype, 'src');
        patchProp(HTMLMediaElement.prototype, 'src');
        patchProp(HTMLSourceElement.prototype, 'src');
        patchProp(HTMLVideoElement.prototype, 'poster');
    } catch (_) {}

    try {
        const origSetAttr = Element.prototype.setAttribute;
        Element.prototype.setAttribute = function patchedSetAttribute(name: string, value: string): void {
            const lower = String(name || '').toLowerCase();
            if (typeof value === 'string') {
                if (lower === 'src' || lower === 'poster') {
                    const tag = this.tagName;
                    if (tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SOURCE') {
                        return origSetAttr.call(this, name, resolveRemoteMediaUrl(value));
                    }
                } else if (lower === 'style') {
                    return origSetAttr.call(this, name, rewriteCssMediaUrls(value));
                }
            }
            return origSetAttr.call(this, name, value);
        };
    } catch (_) {}

    try {
        const OrigAudio = window.Audio;
        if (typeof OrigAudio === 'function') {
            const PatchedAudio: any = function (src?: string): HTMLAudioElement {
                return new OrigAudio(typeof src === 'string' ? resolveRemoteMediaUrl(src) : src);
            };
            PatchedAudio.prototype = OrigAudio.prototype;
            (window as any).Audio = PatchedAudio;
        }
    } catch (_) {}

    try {
        if (typeof window.fetch === 'function') {
            const origFetch = window.fetch.bind(window);
            window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
                if (typeof input === 'string') {
                    const next = resolveRemoteMediaUrl(input);
                    return origFetch(next, init);
                }
                if (input instanceof URL) {
                    const next = resolveRemoteMediaUrl(input.toString());
                    return origFetch(next, init);
                }
                return origFetch(input, init);
            }) as typeof window.fetch;
        }
    } catch (_) {}

    try {
        const origXhrOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function patchedXhrOpen(
            this: XMLHttpRequest,
            method: string,
            url: string | URL,
            async?: boolean,
            username?: string | null,
            password?: string | null,
        ): void {
            const rawUrl = typeof url === 'string' ? url : url.toString();
            const nextUrl = resolveRemoteMediaUrl(rawUrl);
            return origXhrOpen.call(this, method, nextUrl, async !== false, username ?? null, password ?? null);
        };
    } catch (_) {}

    // Quét bù các node sinh từ innerHTML / template tĩnh
    const rewriteElement = (el: Element): void => {
        const tag = el.tagName;
        if (tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SOURCE') {
            const curSrc = el.getAttribute('src');
            if (curSrc) {
                const nextSrc = resolveRemoteMediaUrl(curSrc);
                if (nextSrc !== curSrc) el.setAttribute('src', nextSrc);
            }
            if (tag === 'VIDEO') {
                const curPoster = el.getAttribute('poster');
                if (curPoster) {
                    const nextPoster = resolveRemoteMediaUrl(curPoster);
                    if (nextPoster !== curPoster) el.setAttribute('poster', nextPoster);
                }
            }
        }
        const curStyle = el.getAttribute('style');
        if (
            curStyle &&
            (curStyle.includes('5454') ||
                curStyle.includes('file://') ||
                curStyle.includes('media:/') ||
                curStyle.includes('mediacors:/') ||
                curStyle.includes('_capacitor_file_'))
        ) {
            const nextStyle = rewriteCssMediaUrls(curStyle);
            if (nextStyle !== curStyle) el.setAttribute('style', nextStyle);
        }
    };

    const MEDIA_SELECTOR =
        'img[src],video[src],video[poster],audio[src],source[src],[style*="5454"],[style*="file://"],[style*="media:/"],[style*="mediacors:/"],[style*="_capacitor_file_"]';

    try {
        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'attributes' && m.target instanceof Element) {
                    rewriteElement(m.target);
                } else if (m.type === 'childList') {
                    m.addedNodes.forEach((node) => {
                        if (!(node instanceof Element)) return;
                        rewriteElement(node);
                        node.querySelectorAll?.(MEDIA_SELECTOR).forEach(rewriteElement);
                    });
                }
            }
        });
        const attach = () => {
            if (!document.documentElement) return;
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['src', 'poster', 'style'],
            });
            document.querySelectorAll(MEDIA_SELECTOR).forEach(rewriteElement);
        };
        if (document.documentElement) attach();
        else document.addEventListener('DOMContentLoaded', attach, { once: true });
    } catch (_) {}
}

function serializeBinary(value: any): any {
    if (value instanceof ArrayBuffer) {
        return arrayBufferToPayload(value);
    }
    if (ArrayBuffer.isView(value)) {
        const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        return bytesToPayload(view);
    }
    return value;
}

function arrayBufferToPayload(buf: ArrayBuffer): { __aiTypeBinary: 'base64'; data: string } {
    return bytesToPayload(new Uint8Array(buf));
}

function bytesToPayload(bytes: Uint8Array): { __aiTypeBinary: 'base64'; data: string } {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return { __aiTypeBinary: 'base64', data: btoa(binary) };
}

function deserializeBinary(value: any): any {
    if (value && typeof value === 'object' && value.__aiTypeBinary === 'base64' && typeof value.data === 'string') {
        const binary = atob(value.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
    return value;
}

async function remoteInvoke(channel: string, ...args: any[]): Promise<any> {
    if (!activeConfig || !activeConfig.enabled) {
        throw new Error('Chưa kết nối Desktop Remote Bridge.');
    }
    const resp = await fetch(`${activeConfig.url}/rpc/${encodeURIComponent(channel)}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeConfig.token}`,
        },
        body: JSON.stringify({ args: args.map(serializeBinary) }),
    });
    const payload = await resp.json().catch(() => null);
    if (!resp.ok || !payload || payload.ok === false) {
        throw new Error(payload?.error || `Remote RPC ${channel} failed (HTTP ${resp.status})`);
    }
    return deserializeBinary(payload.result);
}

function subscribeRemoteEvent(channel: string, callback: (data: any) => void): () => void {
    if (typeof callback !== 'function') return () => {};
    let set = listeners.get(channel);
    if (!set) {
        set = new Set();
        listeners.set(channel, set);
    }
    set.add(callback);
    ensureWebSocket();
    return () => {
        const target = listeners.get(channel);
        if (target) {
            target.delete(callback);
            if (target.size === 0) listeners.delete(channel);
        }
    };
}

function closeWebSocket(): void {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    if (ws) {
        try {
            ws.close();
        } catch (_) {}
        ws = null;
    }
}

function ensureWebSocket(): void {
    if (!activeConfig || !activeConfig.enabled || ws) return;
    const wsUrl = `${activeConfig.url.replace(/^http/i, 'ws')}/events?token=${encodeURIComponent(activeConfig.token)}`;
    remoteBridgeStatus$.next({
        ...remoteBridgeStatus$.value,
        mode: 'remote-connecting',
        url: activeConfig.url,
    });
    try {
        const socket = new WebSocket(wsUrl);
        ws = socket;
        socket.onopen = () => {
            remoteBridgeStatus$.next({
                ...remoteBridgeStatus$.value,
                mode: 'remote-connected',
                url: activeConfig!.url,
                error: undefined,
                lastConnectedAt: Date.now(),
            });
        };
        socket.onmessage = (ev) => {
            try {
                const msg = JSON.parse(String(ev.data || '{}'));
                if (!msg || !msg.channel) return;
                if (msg.channel === 'remote-bridge:hello' && msg.data) {
                    remoteBridgeStatus$.next({
                        ...remoteBridgeStatus$.value,
                        mode: 'remote-connected',
                        url: activeConfig!.url,
                        hostname: msg.data.hostname,
                        version: msg.data.version,
                        error: undefined,
                        lastConnectedAt: Date.now(),
                    });
                }
                const set = listeners.get(msg.channel);
                if (set) {
                    set.forEach((fn) => {
                        try {
                            fn(msg.data);
                        } catch (_) {}
                    });
                }
            } catch (_) {}
        };
        socket.onerror = () => {
            remoteBridgeStatus$.next({
                ...remoteBridgeStatus$.value,
                mode: 'remote-error',
                url: activeConfig!.url,
                error: 'Không kết nối được WebSocket tới Desktop.',
            });
        };
        socket.onclose = () => {
            ws = null;
            if (activeConfig && activeConfig.enabled) {
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    ensureWebSocket();
                }, 4000);
            }
        };
    } catch (err: any) {
        ws = null;
        remoteBridgeStatus$.next({
            ...remoteBridgeStatus$.value,
            mode: 'remote-error',
            url: activeConfig.url,
            error: err?.message || String(err),
        });
    }
}

export function isTailscaleUrl(rawUrl: string): boolean {
    return /^https?:\/\/(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[a-z0-9.-]+\.ts\.net)(:\d+)?$/i.test(
        normalizeBridgeUrl(rawUrl),
    );
}

export function isHttpsBridgeUrl(rawUrl: string): boolean {
    const normalized = normalizeBridgeUrl(rawUrl);
    if (!normalized) return false;
    try {
        const parsed = new URL(normalized);
        if (parsed.protocol !== 'https:') return false;
        if (!parsed.hostname) return false;
        if (parsed.username || parsed.password) return false;
        if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) return false;
        return true;
    } catch (_) {
        return false;
    }
}

export function isAllowedBridgeUrl(rawUrl: string): boolean {
    return isTailscaleUrl(rawUrl) || isHttpsBridgeUrl(rawUrl);
}

export async function testRemoteBridgeConnection(url: string, token: string): Promise<any> {
    const cleanUrl = normalizeBridgeUrl(url);
    const cleanToken = String(token || '').trim();
    if (!cleanUrl || !cleanToken) {
        throw new Error('Vui lòng nhập đầy đủ địa chỉ kết nối (HTTPS hoặc Tailscale) và mã token ghép nối.');
    }
    if (!isAllowedBridgeUrl(cleanUrl)) {
        throw new Error('Chỉ hỗ trợ địa chỉ HTTPS công khai (dạng https://ten-mien) hoặc Tailscale (dạng http://100.x.x.x:cổng hoặc http://*.ts.net:cổng).');
    }
    const resp = await fetch(`${cleanUrl}/bridge-info`, {
        method: 'GET',
        headers: {
            Authorization: `Bearer ${cleanToken}`,
        },
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || !data.ok) {
        throw new Error(data?.error || `Kết nối thất bại (HTTP ${resp.status})`);
    }
    return data;
}

function createBridgeProxy(baseObj: Record<string, any>): any {
    return new Proxy(baseObj, {
        get(target, prop: string | symbol) {
            if (typeof prop !== 'string') return undefined;
            if (prop in target) return target[prop];
            if (prop in CUSTOM_WRAPPERS) {
                return CUSTOM_WRAPPERS[prop](remoteInvoke);
            }
            if (prop in INVOKE_MAP) {
                const channel = INVOKE_MAP[prop];
                return (...args: any[]) => remoteInvoke(channel, ...args);
            }
            if (prop in EVENT_MAP) {
                const channel = EVENT_MAP[prop];
                return (cb: (data: any) => void) => subscribeRemoteEvent(channel, cb);
            }
            return undefined;
        },
        has(target, prop: string | symbol) {
            if (typeof prop !== 'string') return false;
            return prop in target || prop in CUSTOM_WRAPPERS || prop in INVOKE_MAP || prop in EVENT_MAP;
        },
    });
}

function installShim(cfg: RemoteBridgeConfig): void {
    activeConfig = cfg;
    const baseElectron: Record<string, any> = {
        __isRemoteBridge: true,
        invoke: (channel: string, ...args: any[]) => remoteInvoke(channel, ...args),
        on: (channel: string, cb: (data: any) => void) => subscribeRemoteEvent(channel, cb),
        tools: () => { /* desktop GUI only */ },
        requestContextMenu: () => {},
        openSecondaryScreen: () => {},
        sendToSecondary: () => {},
        resizeWindow: () => {},
        relaunchApp: () => {},
        getDownloadDriveUrl: () => 'https://drive.google.com/drive/folders/1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr?usp=sharing',
        getPathForFile: () => {
            throw new Error('Tính năng chọn file đường dẫn cục bộ chỉ chạy trực tiếp trên Desktop.');
        },
        stt: {
            sendToChrome: () => {},
            onCaption: (cb: (data: any) => void) => subscribeRemoteEvent('stt-caption', cb),
            onMessage: (cb: (data: any) => void) => subscribeRemoteEvent('stt-message', cb),
        },
    };

    const baseElectronAPI: Record<string, any> = {
        __isRemoteBridge: true,
    };

    const canAssignWindowProp = (prop: string): boolean => {
        const desc = Object.getOwnPropertyDescriptor(window, prop);
        return !desc || Boolean(desc.writable || desc.configurable);
    };

    (window as any).__aiTypeRemoteShim = true;
    // Trên Electron Desktop có contextIsolation: true, window.electron và window.electronAPI là read-only (không được gán đè);
    // preload.js sẽ tự động định tuyến ipcRenderer.invoke sang Remote Bridge khi đã lưu cấu hình.
    if (canAssignWindowProp('electron')) {
        (window as any).electron = createBridgeProxy(baseElectron);
    }
    if (canAssignWindowProp('electronAPI')) {
        (window as any).electronAPI = createBridgeProxy(baseElectronAPI);
    }

    installRemoteMediaInterceptors();
    ensureWebSocket();
}

/**
 * Khoi tao shim truoc khi bootstrap Angular.
 * Hỗ trợ kết nối Remote Bridge trên cả Mobile/Web lẫn Desktop Electron phụ khi người dùng chủ động bật "Kết nối với app chính".
 */
export function bootstrapRemoteBridgeShim(): void {
    if (typeof window === 'undefined') return;
    const hasLocalElectron =
        typeof (window as any).electron?.invoke === 'function' &&
        !(window as any).__aiTypeRemoteShim;
    const cfg = loadRemoteBridgeConfig();

    if (hasLocalElectron) {
        (window as any).__aiTypeNativeElectron = (window as any).electron;
        (window as any).__aiTypeNativeElectronAPI = (window as any).electronAPI;
    }

    if (!cfg || !cfg.enabled) {
        if (hasLocalElectron) {
            isNativeElectron = true;
            remoteBridgeStatus$.next({ mode: 'native-electron', url: 'ipc://local' });
        } else {
            remoteBridgeStatus$.next({ mode: 'standalone', url: '' });
        }
        return;
    }

    installShim(cfg);
    // Probe nen de lay thong tin hostname/version/channels
    testRemoteBridgeConnection(cfg.url, cfg.token)
        .then((info) => {
            remoteBridgeStatus$.next({
                mode: 'remote-connected',
                url: cfg.url,
                hostname: info.hostname,
                version: info.version,
                channelsCount: info.channelsCount,
                lastConnectedAt: Date.now(),
            });
        })
        .catch((err) => {
            remoteBridgeStatus$.next({
                mode: 'remote-error',
                url: cfg.url,
                error: err?.message || String(err),
            });
        });
}
