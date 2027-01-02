// preload.js
const { contextBridge, ipcRenderer: rawIpcRenderer, webUtils } = require('electron');

const REMOTE_BRIDGE_STORAGE_KEY = 'ai_type_remote_bridge';
const LOCAL_ONLY_INVOKE_CHANNELS = new Set([
    'remote-bridge:get-info',
    'remote-bridge:rotate-token',
    'remote-bridge:set-token',
    'remote-bridge:set-enabled',
    'remote-bridge:set-public-url',
    'capcut:export-draft',
]);

function readActiveRemoteBridgeConfig() {
    try {
        const raw = globalThis.localStorage && globalThis.localStorage.getItem(REMOTE_BRIDGE_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.enabled === false) return null;
        const url = String(parsed.url || '').trim().replace(/\/+$/, '');
        const token = String(parsed.token || '').trim();
        if (!url || !token) return null;
        return { url, token };
    } catch (_) {
        return null;
    }
}

function serializeRemoteBinary(value) {
    if (value instanceof ArrayBuffer) {
        return { __aiTypeBinary: 'base64', data: Buffer.from(new Uint8Array(value)).toString('base64') };
    }
    if (ArrayBuffer.isView(value)) {
        return {
            __aiTypeBinary: 'base64',
            data: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64'),
        };
    }
    return value;
}

function deserializeRemoteBinary(value) {
    if (value && typeof value === 'object' && value.__aiTypeBinary === 'base64' && typeof value.data === 'string') {
        return new Uint8Array(Buffer.from(value.data, 'base64'));
    }
    return value;
}

async function remoteBridgeAwareInvoke(channel, ...args) {
    const ch = String(channel || '');
    if (!LOCAL_ONLY_INVOKE_CHANNELS.has(ch)) {
        const cfg = readActiveRemoteBridgeConfig();
        if (cfg) {
            const resp = await fetch(`${cfg.url}/rpc/${encodeURIComponent(ch)}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${cfg.token}`,
                },
                body: JSON.stringify({ args: args.map(serializeRemoteBinary) }),
            });
            const payload = await resp.json().catch(() => null);
            if (!resp.ok || !payload || payload.ok === false) {
                throw new Error(payload?.error || `Remote RPC ${ch} failed (HTTP ${resp.status})`);
            }
            return deserializeRemoteBinary(payload.result);
        }
    }
    return rawIpcRenderer.invoke(channel, ...args);
}

const ipcRenderer = new Proxy(rawIpcRenderer, {
    get(target, prop) {
        if (prop === 'invoke') return remoteBridgeAwareInvoke;
        const val = target[prop];
        return typeof val === 'function' ? val.bind(target) : val;
    },
});

// Chỉ phơi bày window.electron trên ứng dụng nội bộ (file://, localhost, 127.0.0.1).
// Tránh lộ window.electron trên các trang web ngoài trong <webview> (như accounts.google.com, meshy.ai)
// khiến hệ thống chống bot của Google / Cloudflare chặn phiên đăng nhập.
const isInternalAppOrigin = (() => {
    try {
        const host = window.location.hostname || '';
        const proto = window.location.protocol || '';
        return !host || proto === 'file:' || proto === 'app:' || host === 'localhost' || host === '127.0.0.1';
    } catch (e) {
        return true;
    }
})();

// Danh sách trắng (allowlist) các kênh IPC được phép gọi qua invoke/on từ Renderer
const ALLOWED_INVOKE_CHANNELS = new Set([
    'add-local-gologin-token', 'add-local-link', 'ads:keywordIdeas',
    'ai-agent:cancel-cli', 'ai-agent:clear-sessions', 'ai-agent:detect-clis', 'ai-agent:run-cli',
    'ai:fetch-html', 'analyze-video-local', 'animations:delete', 'animations:list', 'animations:update',
    'animations:upload', 'app:cancel-update', 'app:check-for-updates', 'app:get-update-state', 'app:install-update', 'app:open-download-drive', 'app:start-update', 'apply-rvc',
    'asset:read-glb', 'avatar:get', 'avatar:save', 'build-local-vector-index', 'cancel-pdf-analysis',
    'cancel-tts', 'capture-app', 'capcut:export-draft', 'character:save', 'character:upload-glb', 'check-colab-gpu-status',
    'check-file-exists', 'check-local-file-exists', 'check-local-together', 'check-mineru-model', 'check-shopee-products-availability',
    'clear-all-cookies', 'clear-all-local-chatbot-threads', 'clear-google-cookies', 'clear-webview-auth',
    'close-livestream-window', 'clothing:delete', 'clothing:list', 'clothing:upload', 'compose-avatar-video', 'convert-local-wp2md',
    'create-local-forum-topic', 'create-profile-dirs', 'crop-video-ffmpeg', 'db-all', 'db-get', 'db-run',
    'db-tiktok-clear', 'db-tiktok-list', 'db-tiktok-save', 'delete-custom-frame', 'delete-local-article',
    'delete-local-chat', 'delete-local-chatbot-thread', 'delete-local-file', 'delete-local-gologin-profile',
    'delete-local-lazada-offer', 'delete-local-shopee-offer', 'delete-local-task', 'delete-local-tiktok-offer', 'delete-local-youtube-channel', 'delete-project', 'designs:delete', 'designs:duplicate', 'designs:get',
    'designs:list', 'designs:patch-video', 'designs:rename', 'designs:save', 'designs:save-thumbnail',
    'desktop-capturer-get-sources', 'detect-video-scenes-and-frames', 'download-facebook-video-local', 'download-image',
    'download-rvc-models', 'download-single-video-temp', 'download-temp-pdf', 'download-url-base64', 'download-video',
    'ensure-playable-video', 'exchange-colab-code', 'export-gsc-image', 'export-gsc-pdf',
    'export-local-article-dialog', 'export-project', 'export-subtitles', 'exports:convert-webm-to-mp4',
    'exports:open-folder', 'exports:save-ai-video', 'exports:save-frame', 'exports:save-video', 'exports:trim-mp4',
    'extract-audio', 'extract-last-frame', 'extract-last-frame-old', 'extract-online-video-stream',
    'extract-video-frames', 'fetch-domain-metadata', 'fetch-link-thumbnail',
    'fetch-shopee-product-images', 'fetch-tiktok-product-details', 'find-latest-analyzed-video', 'fonts:delete-file', 'fonts:delete-folder',
    'fonts:get-dir', 'fonts:import-file', 'fonts:import-zip', 'fonts:list', 'fonts:open-dir',
    'ga:report', 'generate-lazada-affiliate-links', 'generate-shopee-affiliate-links', 'get-ai-agent-context', 'get-app-version', 'get-colab-auth-status', 'get-colab-models', 'get-colab-voices', 'control-colab-model',
    'get-local-chat-total', 'get-local-chatbot-history', 'get-local-deleted-chatbot-threads',
    'get-local-faiss-context', 'get-local-faiss-metadata', 'get-local-links-in-collection', 'get-local-media-port',
    'get-local-lazada-offer', 'get-local-node-details', 'get-local-nodes-total', 'get-local-script', 'get-local-shopee-offer', 'get-local-shopee-offers-by-ids', 'get-local-statistics', 'get-local-sticky-articles', 'get-local-tiktok-offer',
    'get-local-wp2md-details', 'get-local-wp2md-total', 'get-local-youtube-channel-videos', 'get-media-duration', 'get-plugins-status',
    'gologin:start-traffic', 'gologin:stop-all', 'gologin:stop-profile', 'google-stealth-login',
    'gsc:query', 'import-project', 'init-system-audio', 'install-plugin', 'inventory:add-item',
    'inventory:get', 'inventory:remove-item', 'is-ai-agent-active', 'launch-chrome-app-tool', 'lazada-fetch-product-feed',
    'list-custom-frames', 'list-documents-in-folder', 'list-local-articles', 'list-local-chatbot-threads',
    'list-local-chats', 'list-local-collections', 'list-local-comments', 'list-local-domains',
    'list-local-facebook-posts', 'get-local-facebook-posts-ai-flags', 'list-local-forum-categories', 'list-local-gologin-tokens',
    'list-local-link-collections', 'list-local-links', 'list-local-nodes', 'list-local-scripts',
    'count-local-lazada-offer-uncategorized', 'count-local-shopee-offer-uncategorized', 'deduplicate-local-shopee-offers', 'list-local-lazada-offer-categories', 'list-local-lazada-offers', 'list-local-shopee-offer-shops', 'list-local-shopee-offer-categories', 'list-local-shopee-offers', 'list-local-tasks', 'list-local-tiktok-offers', 'list-local-wp2md', 'list-local-youtube-channels', 'livestream-window-status', 'login-colab-google', 'mcp-call-tool', 'mcp-connect',
    'mcp-disconnect', 'mcp-status', 'merge-frames-to-video', 'mocap:cancel-video-3d', 'mocap:extract-image-3d',
    'mocap:extract-video-3d', 'mock-ai-edit-frames', 'open-external', 'open-file-path',
    'open-livestream-window', 'open-url-external', 'opera:check-ffmpeg', 'opera:install-ffmpeg', 'overwrite-file-base64',
    'probe-and-extract-frame', 'profile:check-character-glb', 'profile:get', 'profile:read-glb',
    'profile:save', 'profile:save-character-glb', 'project-store:delete', 'project-store:list',
    'project-store:list-created-videos', 'project-store:load', 'project-store:migrate',
    'project-store:open-dir', 'project-store:save', 'props:cancel-3d', 'props:delete', 'props:generate-3d', 'props:list', 'props:read-texture', 'props:save',
    'props:save-texture', 'props:upload', 'read-file-base64', 'read-file-buffer', 'read-local-article',
    'read-text-file', 'register-license', 'remote-bridge:get-info', 'remote-bridge:rotate-token', 'remote-bridge:set-token', 'remote-bridge:set-enabled', 'remote-bridge:set-public-url',
    'remote-flow:cancel', 'remote-flow:enqueue', 'remote-flow:get-job', 'remote-flow:report-progress', 'remote-flow:report-result', 'remove-colab-account',
    'remove-from-local-collection', 'render-custom-video', 'render-final-composition', 'resolve-lazada-affiliate-link', 'resolve-shopee-affiliate-link', 'resolve-tiktok-affiliate-link',
    'render-video-with-frame', 'render-video-with-subtitles', 'room:get', 'room:save',
    'run-pdf-analysis', 'run-pdf-analysis-mcp', 'run-pdf-analysis-openai', 'save-base64',
    'save-custom-frame', 'save-local-article', 'save-local-chat', 'save-local-chatbot-history',
    'save-local-collection', 'save-local-comment', 'save-local-domain', 'save-local-facebook-post', 'save-local-faiss-data',
    'save-local-lazada-offers', 'save-local-node', 'save-local-script', 'save-local-shopee-offers', 'save-local-sticky-articles', 'save-local-task', 'save-local-tiktok-offer', 'save-local-youtube-channel-videos',
    'save-shopee-product-backdrop-local', 'save-shopee-product-images-local', 'save-system-audio',
    'scan-companion-video-assets', 'scan-subtitles-in-project', 'select-folder-dialog',
    'select-local-file', 'select-video-file', 'send-mass-emails', 'set-active-local-user',
    'settings-mirror:clear', 'settings-mirror:load', 'settings-mirror:save', 'setup-mineru-model', 'share-to-facebook-webview',
    'show-item-in-folder', 'split-audio-segments', 'split-video-clips-ffmpeg', 'start-colab-gpu',
    'stop-colab-gpu', 'store-local-collection', 'switch-colab-account', 'sync-backup-to-local-sqlite',
    'sync-local-faiss-to-server', 'system:get-specs', 'terminal:get-last-directory', 'toggle-ai-agent',
    'toggle-colab-agent', 'toggle-tiktok-plugin', 'toggle-zalo-plugin', 'transcribe-system-audio',
    'trim-video', 'tts-ausync-generate', 'tts-generate', 'tts-type-generate', 'typevn-google-login', 'uninstall-plugin',
    'update-custom-frame-quad', 'update-local-collection', 'update-local-gologin-token',
    'update-local-link', 'update-local-shopee-offer-images', 'update-local-youtube-video', 'upload-temp-media', 'upload-to-archive-org', 'wall-photo:save',
    'webtools:auto-sync-chrome-login', 'webtools:consume-pending-storage', 'webtools:export-session', 'webtools:fetch-partition-media',
    'webtools:finish-auto-sync-chrome-login', 'webtools:get-bridge-info', 'webtools:get-partition-status', 'webtools:get-partition-ua',
    'webtools:import-session', 'webtools:launch-chrome-app', 'webtools:open-extension-folder', 'webtools:pick-chrome-app-shortcut',
    'webtools:pick-session-file', 'webtools:request-extension-sync', 'webtools:rotate-bridge-token', 'webtools:scan-chrome-apps',
    'webtools:set-sync-target', 'webtools:sync-tool-registry',
    'wan-animate:cancel', 'wan-animate:colab-status', 'wan-animate:run-colab',
    'workspace:add-custom-root', 'workspace:clean-temp-dirs', 'workspace:create-file',
    'workspace:create-folder', 'workspace:delete-item', 'workspace:ensure-root', 'workspace:get-roots',
    'workspace:list-dir', 'workspace:open-item', 'workspace:preview-item', 'workspace:remove-custom-root',
    'workspace:rename-item', 'workspace:save-text-file', 'wp:categories', 'wp:create-category',
    'wp:create-post', 'wp:create-tag', 'wp:delete-post', 'wp:posts', 'wp:tags', 'wp:update-post',
    'wp:upload-media', 'youtube-extract-frames-at-timestamps', 'youtube-extract-video-context', 'youtube-oauth-login', 'youtube-oauth-logout',
    'youtube-oauth-save-config', 'youtube-oauth-status', 'youtube-update-video', 'youtube-update-video-context-frames',
    'zalo-plugin:get-pending-sends', 'zalo-plugin:get-reply'
]);

const ALLOWED_ON_CHANNELS = new Set([
    'ai-agent:cli-stream', 'app:update-status', 'download-single-video-progress', 'download-video-progress',
    'dreamina:start', 'dreamina:stop', 'faiss-sync-progress', 'force-renewal', 'google-auth-synced',
    'livestream:closed', 'livestream:command', 'livestream:state',
    'mocap:progress', 'pdf-analysis-progress', 'props:3d-progress', 'remote-flow:cancel-request', 'remote-flow:progress', 'remote-flow:request', 'secondary-data', 'send-email-progress',
    'stt-caption', 'stt-message', 'tools-log', 'tools-response', 'video-download-progress', 'wan-animate:progress', 'webview-audio-chunk',
    'webview-download-complete', 'webtools:session-imported', 'zalo-plugin:notify'
]);

/** ====== API CŨ (GIỮ NGUYÊN) ====== */
if (isInternalAppOrigin) contextBridge.exposeInMainWorld('electron', {
    tools: (data) => ipcRenderer.send('tools-command', data),

    // Chỉ cho phép gọi các kênh IPC nằm trong danh sách trắng
    invoke: (channel, ...args) => {
        if (typeof channel !== 'string' || !ALLOWED_INVOKE_CHANNELS.has(channel)) {
            return Promise.reject(new Error(`Blocked unauthorized IPC invoke channel: ${String(channel)}`));
        }
        return ipcRenderer.invoke(channel, ...args);
    },

    on: (channel, callback) => {
        if (typeof channel !== 'string' || !ALLOWED_ON_CHANNELS.has(channel) || typeof callback !== 'function') {
            return () => {};
        }
        const listener = (_event, data) => callback(data);
        ipcRenderer.on(channel, listener);
        return () => ipcRenderer.removeListener(channel, listener);
    },
    onDownloadSingleVideoProgress: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('download-single-video-progress', listener);
        return () => ipcRenderer.removeListener('download-single-video-progress', listener);
    },
    onDownloadVideoProgress: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('download-video-progress', listener);
        return () => ipcRenderer.removeListener('download-video-progress', listener);
    },
    onToolsResponse: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('tools-response', listener);
        return () => ipcRenderer.removeListener('tools-response', listener);
    },
    onToolsLog: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('tools-log', listener);
        return () => ipcRenderer.removeListener('tools-log', listener);
    },
    requestContextMenu: () => ipcRenderer.send('show-context-menu'),

    // ===== LICENSE CHECK =====
    onForceRenewal: (callback) => {
        const listener = (_event) => callback();
        ipcRenderer.on('force-renewal', listener);
        return () => ipcRenderer.removeListener('force-renewal', listener);
    },

    // ===== DUAL SCREEN =====
    openSecondaryScreen: (url) => ipcRenderer.send('open-secondary-screen', url),
    sendToSecondary: (data) => ipcRenderer.send('send-to-secondary', data),
    onSecondaryData: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('secondary-data', listener);
        return () => ipcRenderer.removeListener('secondary-data', listener);
    },

    // ===== STT BRIDGE =====
    stt: {
        sendToChrome: (payload) => ipcRenderer.send('stt-send-to-chrome', payload),

        onCaption: (callback) => {
            const listener = (_event, data) => callback(data);
            ipcRenderer.on('stt-caption', listener);
            return () => ipcRenderer.removeListener('stt-caption', listener);
        },

        onMessage: (callback) => {
            const listener = (_event, data) => callback(data);
            ipcRenderer.on('stt-message', listener);
            return () => ipcRenderer.removeListener('stt-message', listener);
        },
    },
    gscQuery: (payload) => ipcRenderer.invoke('gsc:query', payload),
    googleAdsKeyword: (payload) => ipcRenderer.invoke('ads:keywordIdeas', payload),
    exportGscPdf: (payload) => ipcRenderer.invoke('export-gsc-pdf', payload),
    exportGscImage: (payload) => ipcRenderer.invoke('export-gsc-image', payload),
    analyticsReport: (payload) => ipcRenderer.invoke('ga:report', payload),
    saveBase64: (data) => ipcRenderer.invoke('save-base64', data),
    overwriteFileBase64: (data) => ipcRenderer.invoke('overwrite-file-base64', data),
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    checkForUpdates: (manual = true) => ipcRenderer.invoke('app:check-for-updates', { manual }),
    startUpdate: (payload = { autoInstall: true }) => ipcRenderer.invoke('app:start-update', payload),
    cancelUpdate: () => ipcRenderer.invoke('app:cancel-update'),
    installUpdate: () => ipcRenderer.invoke('app:install-update'),
    getUpdateState: () => ipcRenderer.invoke('app:get-update-state'),
    onUpdateStatus: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('app:update-status', listener);
        return () => ipcRenderer.removeListener('app:update-status', listener);
    },
    openDownloadDrive: () => ipcRenderer.invoke('app:open-download-drive'),
    getDownloadDriveUrl: () => 'https://drive.google.com/drive/folders/1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr?usp=sharing',
    relaunchApp: () => ipcRenderer.send('app:relaunch'),
    clearGoogleCookies: () => ipcRenderer.invoke('clear-google-cookies'),
    clearAllCookies: () => ipcRenderer.invoke('clear-all-cookies'),
    clearWebviewAuth: () => ipcRenderer.invoke('clear-webview-auth'),
    startGoLoginTraffic: (payload) => ipcRenderer.invoke('gologin:start-traffic', payload),
    stopGoLoginProfile: (profileId) => ipcRenderer.invoke('gologin:stop-profile', profileId),
    stopAllGoLoginProfiles: () => ipcRenderer.invoke('gologin:stop-all'),
    getPathForFile: (file) => {
        return webUtils.getPathForFile(file);
    },
    extractAudio: (videoPath) => ipcRenderer.invoke('extract-audio', videoPath),
    getMediaDuration: (filePath) => ipcRenderer.invoke('get-media-duration', filePath),
    splitAudioSegments: (payload) => ipcRenderer.invoke('split-audio-segments', payload),
    exportSubtitles: (payload) => ipcRenderer.invoke('export-subtitles', payload),
    checkFileExists: (filePath) => ipcRenderer.invoke('check-file-exists', filePath),
    readFileBase64: (filePath) => ipcRenderer.invoke('read-file-base64', { filePath }),
    readTextFile: (filePath) => ipcRenderer.invoke('read-text-file', { filePath }),
    scanSubtitlesInProject: (payload) => ipcRenderer.invoke('scan-subtitles-in-project', payload),
    renderVideoWithFrame: (payload) => ipcRenderer.invoke('render-video-with-frame', payload),
    renderVideoWithSubtitles: (payload) => ipcRenderer.invoke('render-video-with-subtitles', payload),
    extractLastFrame: (videoPath) => ipcRenderer.invoke('extract-last-frame', videoPath),
    probeAndExtractFrame: (payload) => ipcRenderer.invoke('probe-and-extract-frame', payload),
    composeAvatarVideo: (payload) => ipcRenderer.invoke('compose-avatar-video', payload),
    ensurePlayableVideo: (videoPath) => ipcRenderer.invoke('ensure-playable-video', videoPath),
    uploadTempMedia: (payload) => ipcRenderer.invoke('upload-temp-media', payload),
    openUrlExternal: (url) => ipcRenderer.invoke('open-url-external', url),
    extractVideoFrames: (videoPath) => ipcRenderer.invoke('extract-video-frames', videoPath),
    extractOnlineVideoStream: (payload) => ipcRenderer.invoke('extract-online-video-stream', payload),
    selectLocalFile: (filePath, customDir) => ipcRenderer.invoke('select-local-file', { filePath, customDir }),
    resizeWindow: (width, height, aspectRatio) => ipcRenderer.send('resize-window', { width, height, aspectRatio }),
    openLivestreamWindow: (payload) => ipcRenderer.invoke('open-livestream-window', payload),
    closeLivestreamWindow: () => ipcRenderer.invoke('close-livestream-window'),
    getLivestreamWindowStatus: () => ipcRenderer.invoke('livestream-window-status'),
    sendLivestreamCommand: (payload) => ipcRenderer.send('livestream:command', payload),
    sendLivestreamState: (payload) => ipcRenderer.send('livestream:state', payload),
    onLivestreamCommand: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('livestream:command', listener);
        return () => ipcRenderer.removeListener('livestream:command', listener);
    },
    onLivestreamState: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('livestream:state', listener);
        return () => ipcRenderer.removeListener('livestream:state', listener);
    },
    onLivestreamWindowClosed: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('livestream:closed', listener);
        return () => ipcRenderer.removeListener('livestream:closed', listener);
    },
    onWebviewDownloadComplete: (callback) => ipcRenderer.on('webview-download-complete', (event, data) => callback(data)),
    onPdfProgress: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('pdf-analysis-progress', listener);
        return () => ipcRenderer.removeListener('pdf-analysis-progress', listener);
    },
    exportProject: (payload) => ipcRenderer.invoke('export-project', payload),
    exportToCapCut: (payload) => ipcRenderer.invoke('capcut:export-draft', payload),
    importProject: (uuid) => ipcRenderer.invoke('import-project', uuid),
    setActiveLocalUser: (payload) => ipcRenderer.invoke('set-active-local-user', payload),

    // ===== SETTINGS MIRROR (chong mat settings khi chuyen giua dev va production) =====
    settingsMirrorSave: (payload) => ipcRenderer.invoke('settings-mirror:save', payload),
    settingsMirrorLoad: (accountId) => ipcRenderer.invoke('settings-mirror:load', accountId),
    settingsMirrorClear: (accountId) => ipcRenderer.invoke('settings-mirror:clear', accountId),
    saveLocalArticle: (payload) => ipcRenderer.invoke('save-local-article', payload),
    exportLocalArticleDialog: (payload) => ipcRenderer.invoke('export-local-article-dialog', payload),
    listLocalArticles: (payload) => ipcRenderer.invoke('list-local-articles', payload),
    readLocalArticle: (payload) => ipcRenderer.invoke('read-local-article', payload),
    deleteLocalArticle: (payload) => ipcRenderer.invoke('delete-local-article', payload),
    getLocalStickyArticles: (payload) => ipcRenderer.invoke('get-local-sticky-articles', payload),
    saveLocalStickyArticles: (payload) => ipcRenderer.invoke('save-local-sticky-articles', payload),
    listLocalCollections: (payload) => ipcRenderer.invoke('list-local-collections', payload),
    saveLocalCollection: (payload) => ipcRenderer.invoke('save-local-collection', payload),
    updateLocalCollection: (payload) => ipcRenderer.invoke('update-local-collection', payload),
    storeLocalCollection: (payload) => ipcRenderer.invoke('store-local-collection', payload),
    removeLocalCollection: (payload) => ipcRenderer.invoke('remove-from-local-collection', payload),
    saveLocalScript: (payload) => ipcRenderer.invoke('save-local-script', payload),
    getLocalScript: (payload) => ipcRenderer.invoke('get-local-script', payload),
    listLocalScripts: (payload) => ipcRenderer.invoke('list-local-scripts', payload),
    saveLocalShopeeOffers: (payload) => ipcRenderer.invoke('save-local-shopee-offers', payload),
    saveLocalShopeeBrandShops: (payload) => ipcRenderer.invoke('save-local-shopee-brand-shops', payload),
    listLocalShopeeBrandShops: (payload) => ipcRenderer.invoke('list-local-shopee-brand-shops', payload),
    markLocalShopeeBrandShopStatus: (payload) => ipcRenderer.invoke('mark-local-shopee-brand-shop-status', payload),
    clearLocalShopeeBrandShopsProgress: (payload) => ipcRenderer.invoke('clear-local-shopee-brand-shops-progress', payload),
    deduplicateLocalShopeeOffers: (payload) => ipcRenderer.invoke('deduplicate-local-shopee-offers', payload),
    listLocalShopeeOffers: (payload) => ipcRenderer.invoke('list-local-shopee-offers', payload),
    listLocalShopeeOfferShops: (payload) => ipcRenderer.invoke('list-local-shopee-offer-shops', payload),
    listLocalShopeeOfferCategories: (payload) => ipcRenderer.invoke('list-local-shopee-offer-categories', payload),
    countLocalShopeeOfferUncategorized: (payload) => ipcRenderer.invoke('count-local-shopee-offer-uncategorized', payload),
    getLocalShopeeOffer: (payload) => ipcRenderer.invoke('get-local-shopee-offer', payload),
    getLocalShopeeOffersByIds: (payload) => ipcRenderer.invoke('get-local-shopee-offers-by-ids', payload),
    deleteLocalShopeeOffer: (payload) => ipcRenderer.invoke('delete-local-shopee-offer', payload),
    generateShopeeAffiliateLinks: (payload) => ipcRenderer.invoke('generate-shopee-affiliate-links', payload),
    checkShopeeProductsAvailability: (payload) => ipcRenderer.invoke('check-shopee-products-availability', payload),
    resolveShopeeAffiliateLink: (payload) => ipcRenderer.invoke('resolve-shopee-affiliate-link', payload),
    resolveLazadaAffiliateLink: (payload) => ipcRenderer.invoke('resolve-lazada-affiliate-link', payload),
    fetchLazadaProductFeed: (payload) => ipcRenderer.invoke('lazada-fetch-product-feed', payload),
    generateLazadaAffiliateLinks: (payload) => ipcRenderer.invoke('generate-lazada-affiliate-links', payload),
    saveLocalLazadaOffers: (payload) => ipcRenderer.invoke('save-local-lazada-offers', payload),
    listLocalLazadaOffers: (payload) => ipcRenderer.invoke('list-local-lazada-offers', payload),
    listLocalLazadaOfferCategories: (payload) => ipcRenderer.invoke('list-local-lazada-offer-categories', payload),
    countLocalLazadaOfferUncategorized: (payload) => ipcRenderer.invoke('count-local-lazada-offer-uncategorized', payload),
    getLocalLazadaOffer: (payload) => ipcRenderer.invoke('get-local-lazada-offer', payload),
    deleteLocalLazadaOffer: (payload) => ipcRenderer.invoke('delete-local-lazada-offer', payload),
    resolveTiktokAffiliateLink: (payload) => ipcRenderer.invoke('resolve-tiktok-affiliate-link', payload),
    fetchTiktokProductDetails: (payload) => ipcRenderer.invoke('fetch-tiktok-product-details', payload),
    getLocalTiktokOffer: (payload) => ipcRenderer.invoke('get-local-tiktok-offer', payload),
    saveLocalTiktokOffer: (payload) => ipcRenderer.invoke('save-local-tiktok-offer', payload),
    listLocalTiktokOffers: (payload) => ipcRenderer.invoke('list-local-tiktok-offers', payload),
    deleteLocalTiktokOffer: (payload) => ipcRenderer.invoke('delete-local-tiktok-offer', payload),
    listLocalDomains: (payload) => ipcRenderer.invoke('list-local-domains', payload),
    saveLocalDomain: (payload) => ipcRenderer.invoke('save-local-domain', payload),
    fetchDomainMetadata: (payload) => ipcRenderer.invoke('fetch-domain-metadata', payload),
    fetchLinkThumbnail: (payload) => ipcRenderer.invoke('fetch-link-thumbnail', payload),
    // ── 3D Design Presets (lưu/nạp danh sách mẫu thiết kế cảnh 3D) ──
    listDesigns: (payload) => ipcRenderer.invoke('designs:list', payload),
    getDesign: (payload) => ipcRenderer.invoke('designs:get', payload),
    saveDesign: (payload) => ipcRenderer.invoke('designs:save', payload),
    deleteDesign: (payload) => ipcRenderer.invoke('designs:delete', payload),
    renameDesign: (payload) => ipcRenderer.invoke('designs:rename', payload),
    saveDesignThumbnail: (payload) => ipcRenderer.invoke('designs:save-thumbnail', payload),
    duplicateDesign: (payload) => ipcRenderer.invoke('designs:duplicate', payload),
    patchDesignVideo: (payload) => ipcRenderer.invoke('designs:patch-video', payload),
    listLocalTasks: (payload) => ipcRenderer.invoke('list-local-tasks', payload),
    saveLocalTask: (payload) => ipcRenderer.invoke('save-local-task', payload),
    deleteLocalTask: (payload) => ipcRenderer.invoke('delete-local-task', payload),
    getLocalStatistics: (payload) => ipcRenderer.invoke('get-local-statistics', payload),
    saveLocalChat: (payload) => ipcRenderer.invoke('save-local-chat', payload),
    listLocalChats: (payload) => ipcRenderer.invoke('list-local-chats', payload),
    getLocalChatTotal: (payload) => ipcRenderer.invoke('get-local-chat-total', payload),
    deleteLocalChat: (payload) => ipcRenderer.invoke('delete-local-chat', payload),
    listLocalWp2md: (payload) => ipcRenderer.invoke('list-local-wp2md', payload),
    getLocalWp2mdTotal: (payload) => ipcRenderer.invoke('get-local-wp2md-total', payload),
    getLocalWp2mdDetails: (payload) => ipcRenderer.invoke('get-local-wp2md-details', payload),
    convertLocalWp2md: (payload) => ipcRenderer.invoke('convert-local-wp2md', payload),
    listLocalNodes: (payload) => ipcRenderer.invoke('list-local-nodes', payload),
    getLocalNodesTotal: (payload) => ipcRenderer.invoke('get-local-nodes-total', payload),
    saveLocalNode: (payload) => ipcRenderer.invoke('save-local-node', payload),
    getLocalNodeDetails: (payload) => ipcRenderer.invoke('get-local-node-details', payload),
    listLocalComments: (payload) => ipcRenderer.invoke('list-local-comments', payload),
    saveLocalComment: (payload) => ipcRenderer.invoke('save-local-comment', payload),
    checkLocalTogether: (payload) => ipcRenderer.invoke('check-local-together', payload),
    listLocalForumCategories: (payload) => ipcRenderer.invoke('list-local-forum-categories', payload),
    createLocalForumTopic: (payload) => ipcRenderer.invoke('create-local-forum-topic', payload),
    listLocalLinkCollections: (payload) => ipcRenderer.invoke('list-local-link-collections', payload),
    getLocalLinksInCollection: (payload) => ipcRenderer.invoke('get-local-links-in-collection', payload),
    saveLocalLinkCollection: (payload) => ipcRenderer.invoke('save-local-link-collection', payload),
    storeLocalLinkCollection: (payload) => ipcRenderer.invoke('store-local-link-collection', payload),
    removeLocalLinkCollection: (payload) => ipcRenderer.invoke('remove-local-link-collection', payload),
    listLocalLinks: (payload) => ipcRenderer.invoke('list-local-links', payload),
    addLocalLink: (payload) => ipcRenderer.invoke('add-local-link', payload),
    updateLocalLink: (payload) => ipcRenderer.invoke('update-local-link', payload),
    listLocalFacebookPosts: (payload) => ipcRenderer.invoke('list-local-facebook-posts', payload),
    getLocalFacebookPostsAiFlags: (payload) => ipcRenderer.invoke('get-local-facebook-posts-ai-flags', payload),
    saveLocalFacebookPost: (payload) => ipcRenderer.invoke('save-local-facebook-post', payload),
    downloadFacebookVideoLocal: (payload) => ipcRenderer.invoke('download-facebook-video-local', payload),
    shareToFacebookWebview: (payload) => ipcRenderer.invoke('share-to-facebook-webview', payload),
    getLocalMediaPort: () => ipcRenderer.invoke('get-local-media-port'),
    listLocalGoLoginTokens: (payload) => ipcRenderer.invoke('list-local-gologin-tokens', payload),
    addLocalGoLoginToken: (payload) => ipcRenderer.invoke('add-local-gologin-token', payload),
    updateLocalGoLoginToken: (payload) => ipcRenderer.invoke('update-local-gologin-token', payload),
    deleteLocalGoLoginProfile: (payload) => ipcRenderer.invoke('delete-local-gologin-profile', payload),
    listLocalYoutubeChannels: (payload) => ipcRenderer.invoke('list-local-youtube-channels', payload),
    getLocalYoutubeChannelVideos: (payload) => ipcRenderer.invoke('get-local-youtube-channel-videos', payload),
    saveLocalYoutubeChannelVideos: (payload) => ipcRenderer.invoke('save-local-youtube-channel-videos', payload),
    updateLocalYoutubeVideo: (payload) => ipcRenderer.invoke('update-local-youtube-video', payload),
    deleteLocalYoutubeChannel: (payload) => ipcRenderer.invoke('delete-local-youtube-channel', payload),
    syncBackupToLocalSqlite: (payload) => ipcRenderer.invoke('sync-backup-to-local-sqlite', payload),

    // ===== WORDPRESS DIRECT LOCAL PROXY =====
    wpCategories: (payload) => ipcRenderer.invoke('wp:categories', payload),
    wpCreateCategory: (payload) => ipcRenderer.invoke('wp:create-category', payload),
    wpTags: (payload) => ipcRenderer.invoke('wp:tags', payload),
    wpCreateTag: (payload) => ipcRenderer.invoke('wp:create-tag', payload),
    wpUploadMedia: (payload) => ipcRenderer.invoke('wp:upload-media', payload),
    wpPosts: (payload) => ipcRenderer.invoke('wp:posts', payload),
    wpUpdatePost: (payload) => ipcRenderer.invoke('wp:update-post', payload),
    wpCreatePost: (payload) => ipcRenderer.invoke('wp:create-post', payload),
    wpDeletePost: (payload) => ipcRenderer.invoke('wp:delete-post', payload),

    // ===== PROFILE SCENE (đọc/ghi file trực tiếp, không qua HTTP) =====

    // ── Profile tổng hợp ──
    getProfile:         (username)               => ipcRenderer.invoke('profile:get',                { username }),
    saveProfile:        (username, profile)      => ipcRenderer.invoke('profile:save',               { username, profile }),

    // ── Character ──
    saveCharacter:      (username, character)    => ipcRenderer.invoke('character:save',             { username, character }),
    uploadCharacterGlb: (username, buffer)       => ipcRenderer.invoke('character:upload-glb',       { username, buffer }),
    checkCharacterGlb:  (username)               => ipcRenderer.invoke('profile:check-character-glb',{ username }),
    readGlb:            (filePath)               => ipcRenderer.invoke('asset:read-glb',             { filePath }),

    // ── Animations ──
    listAnimations:     (username)               => ipcRenderer.invoke('animations:list',            { username }),
    uploadAnimation:    (username, name, buffer) => ipcRenderer.invoke('animations:upload',          { username, name, buffer }),
    deleteAnimation:    (username, id, name)     => ipcRenderer.invoke('animations:delete',          { username, id, name }),
    updateAnimation:    (username, id, patch)    => ipcRenderer.invoke('animations:update',          { username, id, patch }),

    // ── Clothing / Accessories ──
    listClothing:       (username)               => ipcRenderer.invoke('clothing:list',              { username }),
    uploadClothing:     (username, name, slot, buffer) => ipcRenderer.invoke('clothing:upload',      { username, name, slot, buffer }),
    deleteClothing:     (username, id)           => ipcRenderer.invoke('clothing:delete',            { username, id }),

    // ── Room ──
    getRoom:            (username)               => ipcRenderer.invoke('room:get',                   { username }),
    saveRoom:           (username, room)         => ipcRenderer.invoke('room:save',                  { username, room }),
    saveWallPhoto:      (username, buffer)       => ipcRenderer.invoke('wall-photo:save',             { username, buffer }),
    saveAvatar:         (username, buffer, ext)  => ipcRenderer.invoke('avatar:save',                 { username, buffer, ext }),
    getAvatar:          (username)               => ipcRenderer.invoke('avatar:get',                  { username }),

    // ── Export Video & Frames ──
    saveExportVideo:        (username, buffer, filename)                         => ipcRenderer.invoke('exports:save-video',         { username, buffer, filename }),
    saveExportFrame:        (username, sessionFolder, frameIndex, buffer)        => ipcRenderer.invoke('exports:save-frame',         { username, sessionFolder, frameIndex, buffer }),
    openExportsFolder:      (username)                                           => ipcRenderer.invoke('exports:open-folder',        { username }),
    convertExportWebmToMp4: (username, buffer, aspectRatio, maxDurationSec)      => ipcRenderer.invoke('exports:convert-webm-to-mp4', { username, buffer, aspectRatio, maxDurationSec }),
    trimExportMp4:          (username, payload)                                  => ipcRenderer.invoke('exports:trim-mp4',          { username, ...(payload || {}) }),
    saveAiExportVideo:      (username, base64, filename)                         => ipcRenderer.invoke('exports:save-ai-video',      { username, base64, filename }),

    // ── 3D Video/Image Motion & Pose Capture (NLF SMPL 3D) ──
    extractVideoMocap3d:    (payload) => ipcRenderer.invoke('mocap:extract-video-3d', payload),
    cancelVideoMocap3d:     ()        => ipcRenderer.invoke('mocap:cancel-video-3d'),
    extractImagePose3d:     (payload) => ipcRenderer.invoke('mocap:extract-image-3d', payload),
    onMocapProgress:        (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('mocap:progress', listener);
        return () => ipcRenderer.removeListener('mocap:progress', listener);
    },

    // ── Wan 2.2 Animate 1:1 (PlayCanvas DWPose 3D -> Colab GPU) ──
    getWanAnimateColabStatus: ()        => ipcRenderer.invoke('wan-animate:colab-status'),
    runWanAnimateColab:       (payload) => ipcRenderer.invoke('wan-animate:run-colab', payload),
    cancelWanAnimateColab:    ()        => ipcRenderer.invoke('wan-animate:cancel'),
    onWanAnimateProgress:     (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('wan-animate:progress', listener);
        return () => ipcRenderer.removeListener('wan-animate:progress', listener);
    },

    // ── Props ──
    listProps:          (username)               => ipcRenderer.invoke('props:list',                 { username }),
    saveProps:          (username, props)        => ipcRenderer.invoke('props:save',                 { username, props }),
    uploadProp:         (username, name, position, scale, buffer) => ipcRenderer.invoke('props:upload', { username, name, position, scale, buffer }),
    deleteProp:         (username, id)           => ipcRenderer.invoke('props:delete',               { username, id }),
    savePropTexture:    (username, propId, dataUrl) => ipcRenderer.invoke('props:save-texture',      { username, propId, dataUrl }),
    readPropTexture:    (filePath)               => ipcRenderer.invoke('props:read-texture',         { filePath }),
    generateProp3d:     (payload)                => ipcRenderer.invoke('props:generate-3d',          payload),
    cancelProp3d:       ()                       => ipcRenderer.invoke('props:cancel-3d'),
    onProp3dProgress:   (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('props:3d-progress', listener);
        return () => ipcRenderer.removeListener('props:3d-progress', listener);
    },

    // ── Inventory ──
    getInventory:       (username)               => ipcRenderer.invoke('inventory:get',              { username }),
    addInventoryItem:   (username, item)         => ipcRenderer.invoke('inventory:add-item',         { username, item }),
    removeInventoryItem:(username, itemId)       => ipcRenderer.invoke('inventory:remove-item',      { username, itemId }),

    // ── Legacy aliases (giữ để không break code cũ) ──
    saveCharacterGlb: (username, buffer) => ipcRenderer.invoke('character:upload-glb', { username, buffer }),

    // ── Terminal Current Directory Tracker ──
    getTerminalLastDirectory: () => ipcRenderer.invoke('terminal:get-last-directory'),
    googleStealthLogin: (url) => ipcRenderer.invoke('google-stealth-login', url),
    typevnGoogleLogin: () => ipcRenderer.invoke('typevn-google-login'),
    launchChromeAppTool: (payload) => ipcRenderer.invoke('launch-chrome-app-tool', payload),
    scanChromeApps: () => ipcRenderer.invoke('webtools:scan-chrome-apps'),
    pickChromeAppShortcut: () => ipcRenderer.invoke('webtools:pick-chrome-app-shortcut'),
    launchWebToolChromeApp: (payload) => ipcRenderer.invoke('webtools:launch-chrome-app', payload),
    getWebToolsBridgeInfo: () => ipcRenderer.invoke('webtools:get-bridge-info'),
    rotateWebToolsBridgeToken: () => ipcRenderer.invoke('webtools:rotate-bridge-token'),
    openWebToolsExtensionFolder: () => ipcRenderer.invoke('webtools:open-extension-folder'),
    setWebToolsSyncTarget: (payload) => ipcRenderer.invoke('webtools:set-sync-target', payload),
    syncWebToolsRegistry: (tools) => ipcRenderer.invoke('webtools:sync-tool-registry', tools),
    pickWebToolSessionFile: () => ipcRenderer.invoke('webtools:pick-session-file'),
    importWebToolSession: (payload) => ipcRenderer.invoke('webtools:import-session', payload),
    exportWebToolSession: (payload) => ipcRenderer.invoke('webtools:export-session', payload),
    consumeWebToolPendingStorage: (payload) => ipcRenderer.invoke('webtools:consume-pending-storage', payload),
    getWebToolPartitionUa: (partition) => ipcRenderer.invoke('webtools:get-partition-ua', partition),
    getWebToolPartitionStatus: (partition) => ipcRenderer.invoke('webtools:get-partition-status', partition),
    fetchWebToolPartitionMedia: (payload) => ipcRenderer.invoke('webtools:fetch-partition-media', payload),
    autoSyncWebToolWithChrome: (payload) => ipcRenderer.invoke('webtools:auto-sync-chrome-login', payload),
    finishAutoSyncWebToolWithChrome: () => ipcRenderer.invoke('webtools:finish-auto-sync-chrome-login'),
    requestWebToolExtensionSync: (payload) => ipcRenderer.invoke('webtools:request-extension-sync', payload),
    onWebToolSessionImported: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('webtools:session-imported', listener);
        return () => ipcRenderer.removeListener('webtools:session-imported', listener);
    },
    youtubeOAuthStatus: (payload) => ipcRenderer.invoke('youtube-oauth-status', payload),
    youtubeOAuthLogin: (payload) => ipcRenderer.invoke('youtube-oauth-login', payload),
    youtubeOAuthLogout: () => ipcRenderer.invoke('youtube-oauth-logout'),
    youtubeOAuthSaveConfig: (payload) => ipcRenderer.invoke('youtube-oauth-save-config', payload),
    youtubeExtractVideoContext: (payload) => ipcRenderer.invoke('youtube-extract-video-context', payload),
    youtubeExtractFramesAtTimestamps: (payload) => ipcRenderer.invoke('youtube-extract-frames-at-timestamps', payload),
    youtubeUpdateVideoContextFrames: (payload) => ipcRenderer.invoke('youtube-update-video-context-frames', payload),
    youtubeUpdateVideo: (payload) => ipcRenderer.invoke('youtube-update-video', payload),
});

// ... (Phần DREAMINA AUTO-DOWNLOAD giữ nguyên) ...

/** ====== CẤU HÌNH EMAIL SMTP & AI AGENT ====== */
contextBridge.exposeInMainWorld('electronAPI', {
    sendMassEmails: (data) => ipcRenderer.invoke('send-mass-emails', data),
    onEmailProgress: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('send-email-progress', listener);
        return () => ipcRenderer.removeListener('send-email-progress', listener);
    },
    toggleAiAgent: (enable, apiKey, extra) => ipcRenderer.invoke('toggle-ai-agent', enable, apiKey, extra),
    detectLocalAiClis: (forceRefresh) => ipcRenderer.invoke('ai-agent:detect-clis', forceRefresh),
    runLocalCliAgent: (payload) => ipcRenderer.invoke('ai-agent:run-cli', payload),
    cancelLocalCliAgent: (requestId) => ipcRenderer.invoke('ai-agent:cancel-cli', requestId),
    clearLocalCliSessions: () => ipcRenderer.invoke('ai-agent:clear-sessions'),
    readFileBase64: (filePath) => ipcRenderer.invoke('read-file-base64', { filePath }),
    onAiAgentCliStream: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('ai-agent:cli-stream', listener);
        return () => ipcRenderer.removeListener('ai-agent:cli-stream', listener);
    },
    toggleZaloPlugin: (enable, mode) => ipcRenderer.invoke('toggle-zalo-plugin', enable, mode),
    toggleTiktokPlugin: (enable) => ipcRenderer.invoke('toggle-tiktok-plugin', enable),
    toggleColabAgent: (enable) => ipcRenderer.invoke('toggle-colab-agent', enable),
    loginColabGoogle: () => ipcRenderer.invoke('login-colab-google'),
    exchangeColabCode: (code) => ipcRenderer.invoke('exchange-colab-code', code),
    getColabAuthStatus: () => ipcRenderer.invoke('get-colab-auth-status'),
    switchColabAccount: (email) => ipcRenderer.invoke('switch-colab-account', email),
    removeColabAccount: (email) => ipcRenderer.invoke('remove-colab-account', email),
    startColabGpu: () => ipcRenderer.invoke('start-colab-gpu'),
    stopColabGpu: () => ipcRenderer.invoke('stop-colab-gpu'),
    checkColabGpuStatus: () => ipcRenderer.invoke('check-colab-gpu-status'),
    getColabModels: (payload) => ipcRenderer.invoke('get-colab-models', payload),
    controlColabModel: (payload) => ipcRenderer.invoke('control-colab-model', payload),
    getPluginsStatus: () => ipcRenderer.invoke('get-plugins-status'),
    installPlugin: (pluginId) => ipcRenderer.invoke('install-plugin', pluginId),
    uninstallPlugin: (pluginId) => ipcRenderer.invoke('uninstall-plugin', pluginId),
    googleStealthLogin: (url) => ipcRenderer.invoke('google-stealth-login', url),
    typevnGoogleLogin: () => ipcRenderer.invoke('typevn-google-login'),
    launchChromeAppTool: (payload) => ipcRenderer.invoke('launch-chrome-app-tool', payload),
    scanChromeApps: () => ipcRenderer.invoke('webtools:scan-chrome-apps'),
    pickChromeAppShortcut: () => ipcRenderer.invoke('webtools:pick-chrome-app-shortcut'),
    launchWebToolChromeApp: (payload) => ipcRenderer.invoke('webtools:launch-chrome-app', payload),
    getWebToolsBridgeInfo: () => ipcRenderer.invoke('webtools:get-bridge-info'),
    rotateWebToolsBridgeToken: () => ipcRenderer.invoke('webtools:rotate-bridge-token'),
    openWebToolsExtensionFolder: () => ipcRenderer.invoke('webtools:open-extension-folder'),
    setWebToolsSyncTarget: (payload) => ipcRenderer.invoke('webtools:set-sync-target', payload),
    syncWebToolsRegistry: (tools) => ipcRenderer.invoke('webtools:sync-tool-registry', tools),
    pickWebToolSessionFile: () => ipcRenderer.invoke('webtools:pick-session-file'),
    importWebToolSession: (payload) => ipcRenderer.invoke('webtools:import-session', payload),
    exportWebToolSession: (payload) => ipcRenderer.invoke('webtools:export-session', payload),
    consumeWebToolPendingStorage: (payload) => ipcRenderer.invoke('webtools:consume-pending-storage', payload),
    getWebToolPartitionUa: (partition) => ipcRenderer.invoke('webtools:get-partition-ua', partition),
    getWebToolPartitionStatus: (partition) => ipcRenderer.invoke('webtools:get-partition-status', partition),
    fetchWebToolPartitionMedia: (payload) => ipcRenderer.invoke('webtools:fetch-partition-media', payload),
    autoSyncWebToolWithChrome: (payload) => ipcRenderer.invoke('webtools:auto-sync-chrome-login', payload),
    finishAutoSyncWebToolWithChrome: () => ipcRenderer.invoke('webtools:finish-auto-sync-chrome-login'),
    requestWebToolExtensionSync: (payload) => ipcRenderer.invoke('webtools:request-extension-sync', payload),
    onWebToolSessionImported: (callback) => {
        if (typeof callback !== 'function') return () => {};
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('webtools:session-imported', listener);
        return () => ipcRenderer.removeListener('webtools:session-imported', listener);
    },
    youtubeOAuthStatus: (payload) => ipcRenderer.invoke('youtube-oauth-status', payload),
    youtubeOAuthLogin: (payload) => ipcRenderer.invoke('youtube-oauth-login', payload),
    youtubeOAuthLogout: () => ipcRenderer.invoke('youtube-oauth-logout'),
    youtubeOAuthSaveConfig: (payload) => ipcRenderer.invoke('youtube-oauth-save-config', payload),
    youtubeExtractVideoContext: (payload) => ipcRenderer.invoke('youtube-extract-video-context', payload),
    youtubeExtractFramesAtTimestamps: (payload) => ipcRenderer.invoke('youtube-extract-frames-at-timestamps', payload),
    youtubeUpdateVideoContextFrames: (payload) => ipcRenderer.invoke('youtube-update-video-context-frames', payload),
    youtubeUpdateVideo: (payload) => ipcRenderer.invoke('youtube-update-video', payload),
    onGoogleAuthSynced: (callback) => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('google-auth-synced', listener);
        return () => ipcRenderer.removeListener('google-auth-synced', listener);
    },
    getRemoteBridgeInfo: () => ipcRenderer.invoke('remote-bridge:get-info'),
    rotateRemoteBridgeToken: () => ipcRenderer.invoke('remote-bridge:rotate-token'),
    setRemoteBridgeToken: (payload) => ipcRenderer.invoke('remote-bridge:set-token', payload),
    setRemoteBridgeEnabled: (payload) => ipcRenderer.invoke('remote-bridge:set-enabled', payload),
    setRemoteBridgePublicUrl: (payload) => ipcRenderer.invoke('remote-bridge:set-public-url', payload),
});

// Tìm đoạn IIFE Dreamina trong preload.js và thay thế bằng logic này:
(() => {
    const dbg = (msg) => { try { ipcRenderer.send('dreamina:debug', `[Preload-Click] ${msg}`); } catch { } };
    const seenSrc = new Set();

    // Hàm trích xuất link từ element
    const getMediaSrc = (el) => {
        if (!el) return null;

        // 1. Kiểm tra nếu là VIDEO
        if (el.tagName === 'VIDEO') return el.src || el.getAttribute('src') || el.currentSrc;

        // 2. Kiểm tra nếu là IMG
        if (el.tagName === 'IMG') {
            return el.currentSrc || el.src || el.getAttribute('data-src');
        }

        // 3. Nếu click trúng div bọc, tìm sâu bên trong 1 cấp
        const childMedia = el.querySelector('video, img');
        if (childMedia) return getMediaSrc(childMedia);

        return null;
    };

    const handleGlobalClick = (e) => {
        // Lấy element thực sự bị click
        const target = e.target;
        const src = getMediaSrc(target);

        if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
            if (seenSrc.has(src)) return;
            seenSrc.add(src);

            const isVid = target.tagName === 'VIDEO' || src.includes('video');
            dbg(`Phát hiện click vào ${isVid ? 'VIDEO' : 'IMG'}: ${src.slice(0, 60)}...`);

            // Gửi về main.js
            ipcRenderer.send('dreamina:image-found', { src });
        }
    };

    // Lắng nghe sự kiện click trên toàn bộ trang web
    const boot = () => {
        dbg('Chế độ Click-to-Download đã kích hoạt.');
        // Dùng capture phase để bắt sự kiện trước khi script của trang web chặn lại
        document.addEventListener('click', handleGlobalClick, true);
    };

    // Khởi chạy
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }

    ipcRenderer.on('dreamina:start', boot);
    ipcRenderer.on('dreamina:stop', () => {
        document.removeEventListener('click', handleGlobalClick, true);
    });
})();

// theo dõi container video của TikTok và báo ngay cho Electron khi thấy link mới
(() => {
    const log = (m) => { try { ipcRenderer.send('dreamina:debug', `[Preload-TikTok] ${m}`); } catch (e) { } };

    const startTikTokObserver = () => {
        log('Bắt đầu quét bypass Lazy Load (srcset + alt)...');
        const observer = new MutationObserver(() => {
            const container = document.querySelector('[data-e2e="user-post-item-list"]') || document.body;
            const anchors = container.querySelectorAll('a[href*="/video/"]');

            anchors.forEach(a => {
                if (!a._sent) {
                    const img = a.querySelector('picture img');
                    if (!img) return;

                    // 1. Lấy tiêu đề từ alt
                    const title = img.getAttribute('alt') || "TikTok Video";

                    // 2. Logic lấy Thumbnail bypass base64 placeholder
                    let thumbUrl = '';

                    // Ưu tiên 1: Lấy từ srcset (TikTok thường để link thật ở đây để responsive)
                    const srcset = img.getAttribute('srcset');
                    if (srcset && !srcset.startsWith('data:')) {
                        const parts = srcset.split(',').map(s => s.slice(0, s.lastIndexOf(' ')).trim());
                        thumbUrl = parts[parts.length - 1]; // Lấy link cuối cùng (thường là chất lượng cao nhất)
                    }

                    // Ưu tiên 2: Nếu srcset vẫn là base64, tìm trong source của picture
                    if (!thumbUrl || thumbUrl.startsWith('data:')) {
                        const source = a.querySelector('picture source');
                        if (source) {
                            const sSrcset = source.getAttribute('srcset');
                            if (sSrcset && !sSrcset.startsWith('data:')) {
                                const sParts = sSrcset.split(',').map(s => s.trim().split(' ')[0]);
                                thumbUrl = sParts[sParts.length - 1];
                            }
                        }
                    }

                    // Ưu tiên 3: Kiểm tra các thuộc tính data-src (nếu TikTok đổi cơ chế lazy load)
                    if (!thumbUrl || thumbUrl.startsWith('data:')) {
                        thumbUrl = img.getAttribute('src');
                    }

                    // CHỈ GỬI KHI ĐÃ CÓ LINK THẬT (Bỏ qua base64)
                    if (thumbUrl && !thumbUrl.startsWith('data:')) {
                        a._sent = true;
                        ipcRenderer.send('tiktok:link-found', {
                            url: a.href,
                            thumbnail: thumbUrl,
                            title: title
                        });
                    }
                }
            });
        });

        observer.observe(document.body, { childList: true, subtree: true });
    };

    if (location.href.includes('tiktok.com')) {
        setTimeout(startTikTokObserver, 2000);
    }
})();

// ====== ZALO AUTO-REPLY PLUGIN HOOK ======
(() => {
    if (!location.href.includes('zalo.me')) {
        return;
    }
    
    let isPluginEnabled = false;
    try {
        isPluginEnabled = ipcRenderer.sendSync('zalo-plugin:is-enabled');
    } catch (e) {}

    if (!isPluginEnabled) {
        return;
    }
    
    const dbg = (msg) => { 
        try { ipcRenderer.send('dreamina:debug', `[Zalo-Plugin-Preload] ${msg}`); } catch {} 
        try {
            ipcRenderer.send('zalo-plugin:log', msg);
        } catch (e) {}
    };

    let isReplying = false;

    const startZaloObserver = () => {
        dbg('Zalo auto-reply observer started.');
        
        setInterval(async () => {
            if (isReplying) return;

            try {
                // Tìm badge tin nhắn chưa đọc
                const unreadBadge = document.querySelector('div[id^="card-"] .db, div[id^="card-"] .unread-badge');
                if (!unreadBadge) return;

                isReplying = true;
                
                // Tìm thẻ cha chat item (id bắt đầu bằng card-)
                const chatItem = unreadBadge.closest('div[id^="card-"]');
                if (!chatItem) {
                    isReplying = false;
                    return;
                }

                // Click để mở chat
                chatItem.click();
                await new Promise(r => setTimeout(r, 1500)); // Đợi tin nhắn tải

                // Lấy danh sách tin nhắn hiện tại
                const msgItems = document.querySelectorAll('.msg-item');
                if (msgItems.length === 0) {
                    isReplying = false;
                    return;
                }

                const lastMsgEl = msgItems[msgItems.length - 1];
                
                // Kiểm tra xem tin nhắn cuối có phải do mình gửi không
                const isMine = await lastMsgEl.classList.contains('card--owner') || lastMsgEl.querySelector('.card--owner');
                if (isMine) {
                    isReplying = false;
                    return;
                }

                const textEl = lastMsgEl.querySelector('.text');
                if (!textEl) {
                    isReplying = false;
                    return;
                }

                const incomingText = textEl.innerText.trim();
                
                // Lấy tên người gửi
                const nameEl = chatItem.querySelector('.title-name, .name, .conv-name');
                const senderName = nameEl ? nameEl.innerText.trim() : 'Ẩn danh';
                
                dbg(`New message detected from ${senderName}: "${incomingText}"`);
                
                // Bắn IPC báo có tin nhắn tới cho Electron
                try {
                    ipcRenderer.send('zalo-plugin:incoming-message', { sender: senderName, text: incomingText });
                } catch (e) {}

                // Gọi API của Python Plugin thông qua IPC Main Process để sinh phản hồi
                const data = await ipcRenderer.invoke('zalo-plugin:get-reply', incomingText);

                if (data && data.success && data.reply) {
                    const aiReply = data.reply;
                    dbg(`Got AI reply: "${aiReply}"`);

                    // Nhập và gửi tin nhắn
                    const inputEl = document.getElementById('rich-input');
                    if (inputEl) {
                        inputEl.focus();
                        inputEl.innerHTML = aiReply;
                        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                        await new Promise(r => setTimeout(r, 500));
                        
                        // Kích hoạt sự kiện gõ phím Enter để gửi tin nhắn
                        const enterEvent = new KeyboardEvent('keydown', {
                            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
                        });
                        inputEl.dispatchEvent(enterEvent);
                        dbg('Reply sent successfully.');
                    }
                }
            } catch (err) {
                dbg(`Error in observer loop: ${err.message}`);
            } finally {
                isReplying = false;
            }
        }, 3000); // Quét mỗi 3 giây

        // Vòng lặp đồng bộ danh bạ & lịch sử tin nhắn về database
        setInterval(async () => {
            try {
                // Scrape danh sách cuộc hội thoại
                const chatCards = document.querySelectorAll('div[id^="card-"]');
                const contacts = [];
                chatCards.forEach(card => {
                    const nameEl = card.querySelector('.title-name, .name, .conv-name');
                    const previewEl = card.querySelector('.preview, .msg-message, .desc');
                    const timeEl = card.querySelector('.time, .msg-time');
                    const avatarEl = card.querySelector('img');
                    const unreadEl = card.querySelector('.db, .unread-badge');
                    
                    if (nameEl) {
                        contacts.push({
                            name: nameEl.innerText.trim(),
                            preview: previewEl ? previewEl.innerText.trim() : '',
                            time: timeEl ? timeEl.innerText.trim() : '',
                            avatar: avatarEl ? avatarEl.src : '',
                            unread: unreadEl ? parseInt(unreadEl.innerText) || 0 : 0
                        });
                    }
                });

                if (contacts.length > 0) {
                    ipcRenderer.send('zalo-plugin:sync-contacts', contacts);
                }

                // Scrape tin nhắn trong phòng chat đang hoạt động
                const activeChatHeader = document.querySelector('.header-title, .chat-header-name, .title-name');
                if (activeChatHeader) {
                    const contactName = activeChatHeader.innerText.trim();
                    const msgItems = document.querySelectorAll('.msg-item');
                    const messages = [];
                    
                    msgItems.forEach(msg => {
                        const textEl = msg.querySelector('.text');
                        if (textEl) {
                            const isMine = msg.classList.contains('card--owner') || msg.querySelector('.card--owner') !== null;
                            messages.push({
                                sender: isMine ? 'Me' : contactName,
                                text: textEl.innerText.trim(),
                                is_mine: isMine,
                                time: new Date().toISOString()
                            });
                        }
                    });

                    if (messages.length > 0) {
                        ipcRenderer.send('zalo-plugin:sync-messages', { contact_name: contactName, messages });
                    }
                }

                // Xử lý gửi tin nhắn đi từ CRM (pending-sends)
                const pendingData = await ipcRenderer.invoke('zalo-plugin:get-pending-sends');
                if (pendingData && pendingData.success && pendingData.sends && pendingData.sends.length > 0) {
                    for (const send of pendingData.sends) {
                        dbg(`Sending CRM message to ${send.contact_name}: "${send.text}"`);
                        
                        const chatCards = document.querySelectorAll('div[id^="card-"]');
                        let targetCard = null;
                        for (const card of chatCards) {
                            const nameEl = card.querySelector('.title-name, .name, .conv-name');
                            if (nameEl && nameEl.innerText.trim() === send.contact_name) {
                                targetCard = card;
                                break;
                            }
                        }
                        
                        if (targetCard) {
                            targetCard.click();
                            await new Promise(r => setTimeout(r, 1500));
                            
                            const inputEl = document.getElementById('rich-input');
                            if (inputEl) {
                                inputEl.focus();
                                inputEl.innerHTML = send.text;
                                inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                                await new Promise(r => setTimeout(r, 500));
                                
                                const enterEvent = new KeyboardEvent('keydown', {
                                    key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
                                });
                                inputEl.dispatchEvent(enterEvent);
                                dbg('CRM Message sent successfully.');
                            }
                        } else {
                            dbg(`Cannot find chat card for: ${send.contact_name}`);
                        }
                    }
                }
            } catch (err) {
                // Bỏ qua lỗi
            }
        }, 5000); // Quét đồng bộ mỗi 5 giây
    };

    const checkLoginState = () => {
        // Chờ 5 giây xem Zalo có tự đăng nhập bằng session lưu sẵn không
        setTimeout(() => {
            const inputEl = document.getElementById('rich-input');
            if (!inputEl) {
                dbg('Login required. Requesting window visibility.');
                try {
                    ipcRenderer.send('zalo-plugin:require-login');
                } catch (e) {}
                
                // Theo dõi đến khi đăng nhập thành công
                const checkInterval = setInterval(() => {
                    const loggedInInput = document.getElementById('rich-input');
                    if (loggedInInput) {
                        dbg('Login successful! Requesting to hide window.');
                        try {
                            ipcRenderer.send('zalo-plugin:login-success');
                        } catch (e) {}
                        clearInterval(checkInterval);
                        startZaloObserver();
                    }
                }, 2000);
            } else {
                dbg('Already logged in. Running observer.');
                startZaloObserver();
            }
        }, 5000);
    };

    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', checkLoginState, { once: true });
    } else {
        checkLoginState();
    }
})();