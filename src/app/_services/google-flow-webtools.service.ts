import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface FlowBackgroundTaskState {
    isBusy: boolean;
    mode: 'image' | 'video' | '';
    projectName: string;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
    updatedAt: number;
}

export interface FlowReferenceImageInput {
    base64: string;
    mimeType: string;
    fileName?: string;
}

export interface FlowGenerateImageParams {
    prompt: string;
    aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
    referenceImages?: FlowReferenceImageInput[];
    projectKey?: string;
    projectName?: string;
    savedProjectUrl?: string;
    onStatus?: (msg: string) => void;
    isCancelled?: () => boolean;
}

export interface FlowGenerateImageResult {
    base64: string;
    dataUrl: string;
    mimeType: string;
    mediaUrl: string;
    projectUrl?: string;
    projectName?: string;
}

export interface FlowGenerateVideoParams {
    prompt: string;
    aspectRatio: '9:16' | '16:9';
    referenceImages?: FlowReferenceImageInput[];
    videoSubMode?: 'ingredients' | 'frames';
    projectKey?: string;
    projectName?: string;
    savedProjectUrl?: string;
    onStatus?: (msg: string) => void;
    isCancelled?: () => boolean;
}

export interface FlowGenerateVideoResult {
    localPath: string;
    videoUrl: string;
    mimeType: string;
    durationSec: number;
    projectUrl?: string;
    projectName?: string;
}

interface FlowSavedProjectEntry {
    url: string;
    title: string;
    updatedAt: string;
}

@Injectable({
    providedIn: 'root',
})
export class GoogleFlowWebToolsService {
    private static readonly PROJECT_MAP_STORAGE_KEY = 'aitype_google_flow_projects_v1';
    private _isBusy = false;
    private _restoreStagedViewport: (() => void) | null = null;
    private _taskState$ = new BehaviorSubject<FlowBackgroundTaskState>({
        isBusy: false,
        mode: '',
        projectName: '',
        statusText: '',
        lastFinishedMessage: '',
        error: '',
        updatedAt: 0,
    });
    readonly taskState$ = this._taskState$.asObservable();

    get isBusy(): boolean {
        return this._isBusy;
    }

    get currentTaskState(): FlowBackgroundTaskState {
        return this._taskState$.value;
    }

    private updateTaskState(patch: Partial<FlowBackgroundTaskState>): void {
        this._taskState$.next({
            ...this._taskState$.value,
            ...patch,
            updatedAt: Date.now(),
        });
    }

    dismissTaskState(): void {
        if (this._isBusy) return;
        this.updateTaskState({
            mode: '',
            projectName: '',
            statusText: '',
            lastFinishedMessage: '',
            error: '',
        });
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private getElectronBridge(): any {
        return (window as any).electron || (window as any).electronAPI || null;
    }

    private normalizeProjectTitle(rawName?: string): string {
        const cleaned = String(rawName || '')
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleaned) return 'AI.Type Product';
        if (cleaned.length <= 72) return cleaned;
        return cleaned.slice(0, 72).trim();
    }

    private normalizeMatchKey(text?: string): string {
        return String(text || '')
            .toLowerCase()
            .normalize('NFC')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private readSavedProjectMap(): Record<string, FlowSavedProjectEntry> {
        try {
            const raw = localStorage.getItem(GoogleFlowWebToolsService.PROJECT_MAP_STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    private writeSavedProjectMap(map: Record<string, FlowSavedProjectEntry>): void {
        try {
            localStorage.setItem(GoogleFlowWebToolsService.PROJECT_MAP_STORAGE_KEY, JSON.stringify(map));
        } catch (_) {}
    }

    private extractProjectBaseUrl(rawUrl?: string): string {
        const str = String(rawUrl || '').trim();
        const m = str.match(/https?:\/\/flow\.google\.com\/project\/[a-zA-Z0-9_-]+/i);
        return m ? m[0] : '';
    }

    getSavedProjectInfo(projectKey?: string, projectName?: string): FlowSavedProjectEntry | null {
        const map = this.readSavedProjectMap();
        const key1 = this.normalizeMatchKey(projectKey);
        if (key1 && map[key1]?.url) return map[key1];
        const key2 = this.normalizeMatchKey(projectName);
        if (key2 && map[`name:${key2}`]?.url) return map[`name:${key2}`];
        return null;
    }

    private saveProjectInfo(projectKey: string | undefined, title: string, projectUrl: string): void {
        const baseUrl = this.extractProjectBaseUrl(projectUrl);
        if (!baseUrl) return;
        const map = this.readSavedProjectMap();
        const entry: FlowSavedProjectEntry = {
            url: baseUrl,
            title,
            updatedAt: new Date().toISOString(),
        };
        const key1 = this.normalizeMatchKey(projectKey);
        const key2 = this.normalizeMatchKey(title);
        if (key1) map[key1] = entry;
        if (key2) map[`name:${key2}`] = entry;
        this.writeSavedProjectMap(map);
    }

    private clearSavedProjectInfo(projectKey?: string, projectName?: string): void {
        const map = this.readSavedProjectMap();
        let changed = false;
        const key1 = this.normalizeMatchKey(projectKey);
        const key2 = this.normalizeMatchKey(projectName);
        if (key1 && map[key1]) {
            delete map[key1];
            changed = true;
        }
        if (key2 && map[`name:${key2}`]) {
            delete map[`name:${key2}`];
            changed = true;
        }
        if (changed) this.writeSavedProjectMap(map);
    }

    private findFlowWebviewInDom(): any | null {
        const container = document.getElementById('webview-container-div');
        if (!container) return null;
        const webviews = Array.from(container.querySelectorAll('webview')) as any[];
        let fallbackMatch: any | null = null;
        for (const wv of webviews) {
            try {
                const liveUrl = typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '';
                const attrSrc = String(wv.getAttribute('src') || '');
                const checkHost = (u: string) => {
                    try {
                        return new URL(u).hostname.toLowerCase() === 'flow.google.com';
                    } catch (_) {
                        return false;
                    }
                };
                if (checkHost(liveUrl) || checkHost(attrSrc)) {
                    return wv;
                }
                if (
                    !fallbackMatch &&
                    (liveUrl.toLowerCase().includes('flow.google.com') ||
                        attrSrc.toLowerCase().includes('flow.google.com'))
                ) {
                    fallbackMatch = wv;
                }
            } catch (_) {}
        }
        return fallbackMatch;
    }

    private revealFlowWebTools(): void {
        // Khôi phục style tạm (nếu đang staging ẩn phía sau) trước khi hiển thị popup Web Tools ra trước
        if (this._restoreStagedViewport) {
            try {
                this._restoreStagedViewport();
            } catch (_) {}
            this._restoreStagedViewport = null;
        }
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    id: 'flow.google.com',
                    name: 'Google Flow',
                    url: 'https://flow.google.com/',
                    keepCurrentUrl: true,
                    silent: false,
                },
            }),
        );
    }

    /**
     * Đảm bảo thẻ <webview> của Google Flow có kích thước desktop thực (>= 1024x760) khi tự động thao tác:
     * - Nếu người dùng đang mở sẵn cửa sổ Web Tools (hiển thị rõ trên màn hình), giữ nguyên để họ theo dõi trực tiếp.
     * - Nếu cửa sổ Web Tools đang đóng (`display: none`) hoặc thu nhỏ, tạm đặt ở chế độ staging vô hình phía sau
     *   lớp Dialog (`z-index: 1`, dưới `.cdk-overlay-container` ở `z-index: 1000`) để Chromium render đầy đủ
     *   `<cdk-virtual-scroll-viewport>` của menu Thành phần và tính đúng tọa độ cho `sendInputEvent`.
     */
    private async withFlowViewportReady<T>(webview: any, fn: () => Promise<T>): Promise<T> {
        const popup = document.querySelector('.gemini-popup') as HTMLElement | null;
        const container = document.getElementById('webview-container-div') as HTMLElement | null;
        if (!popup || !container || !webview) {
            return fn();
        }

        const popupStyle = window.getComputedStyle(popup);
        const containerStyle = window.getComputedStyle(container);
        const popupRect = popup.getBoundingClientRect();
        const isAlreadyVisibleAndLarge =
            popupStyle.display !== 'none' &&
            containerStyle.display !== 'none' &&
            popupRect.width >= 480 &&
            popupRect.height >= 500;

        const prevWvStates: Array<{ el: HTMLElement; display: string }> = [];
        Array.from(container.querySelectorAll('webview')).forEach((el: any) => {
            prevWvStates.push({ el, display: el.style.display });
            el.style.display = el === webview ? 'flex' : 'none';
        });

        let restored = false;
        const prevPopupCss = popup.getAttribute('style') || '';
        const prevContainerCss = container.getAttribute('style') || '';
        const prevWvOpacity = webview.style.opacity;

        const restore = () => {
            if (restored) return;
            restored = true;
            if (!isAlreadyVisibleAndLarge) {
                popup.setAttribute('style', prevPopupCss);
                container.setAttribute('style', prevContainerCss);
            }
            webview.style.opacity = prevWvOpacity;
            for (const st of prevWvStates) {
                try {
                    st.el.style.display = st.display;
                } catch (_) {}
            }
            if (this._restoreStagedViewport === restore) {
                this._restoreStagedViewport = null;
            }
        };

        if (!isAlreadyVisibleAndLarge) {
            this._restoreStagedViewport = restore;
            popup.style.setProperty('display', 'flex', 'important');
            popup.style.setProperty('position', 'fixed', 'important');
            popup.style.setProperty('left', '16px', 'important');
            popup.style.setProperty('top', '16px', 'important');
            popup.style.setProperty('width', '1024px', 'important');
            popup.style.setProperty('height', '760px', 'important');
            popup.style.setProperty('opacity', '0.001', 'important');
            popup.style.setProperty('pointer-events', 'none', 'important');
            popup.style.setProperty('z-index', '1', 'important');
            container.style.setProperty('display', 'flex', 'important');
            webview.style.opacity = '1';
            await this.sleep(400);
        }

        try {
            return await fn();
        } finally {
            restore();
        }
    }

    /**
     * Kiểm tra phiên đăng nhập thực tế với máy chủ Google Flow bằng fetch có cookie.
     * Bắt được tình huống trang Angular SPA vẫn giữ giao diện/dự án cũ trong RAM nhưng cookie Google đã hết hạn (HTTP 401 trên batchexecute).
     */
    private async checkLiveFlowAuth(
        webview: any,
    ): Promise<{ authenticated: boolean; reason: string }> {
        try {
            const res = await webview.executeJavaScript(`(async () => {
                try {
                    const r = await fetch('/', { credentials: 'include', cache: 'no-store' });
                    if (r.status === 401 || r.status === 403) {
                        return { authenticated: false, reason: 'http_' + r.status };
                    }
                    if (String(r.url || '').includes('accounts.google.com')) {
                        return { authenticated: false, reason: 'redirect_login' };
                    }
                    const html = await r.text();
                    const hasToken = html.includes('SNlM0e');
                    const hasSignIn = html.includes('accounts.google.com/ServiceLogin');
                    if (!hasToken && hasSignIn) {
                        return { authenticated: false, reason: 'service_login_html' };
                    }
                    return { authenticated: true, reason: hasToken ? 'snlm0e_ok' : 'status_200' };
                } catch (_) {
                    return { authenticated: true, reason: 'probe_skipped' };
                }
            })()`);
            if (res && typeof res.authenticated === 'boolean') {
                return res;
            }
        } catch (_) {}
        return { authenticated: true, reason: 'probe_unavailable' };
    }

    private async tryAutoRefreshFlowSession(
        webview: any,
        partition: string,
        targetUrl: string,
        onStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const bridge = this.getElectronBridge();
        if (!bridge?.requestWebToolExtensionSync) return false;
        const toolId = String(webview?.getAttribute?.('data-tool-id') || '');

        // Kiểm tra nhanh xem Extension AI.Type Session Bridge trên Chrome có đang kết nối không (tránh treo 16s vô ích)
        if (typeof bridge.getWebToolPartitionStatus === 'function') {
            let extConnected = false;
            for (let chk = 0; chk < 2; chk++) {
                try {
                    const st = await bridge.getWebToolPartitionStatus({
                        partition,
                        url: 'https://flow.google.com/',
                    });
                    if (st?.extensionConnected) {
                        extConnected = true;
                        break;
                    }
                } catch (_) {}
                if (chk === 0) await this.sleep(400);
            }
            if (!extConnected) {
                return false;
            }
        }

        onStatus?.('Phiên Google Flow vừa hết hạn — đang tự hút lại cookie mới từ Chrome...');
        try {
            const syncRes = await bridge.requestWebToolExtensionSync({
                url: 'https://flow.google.com/',
                partition,
                toolId,
            });
            if (!syncRes?.success || syncRes?.hasRealAuth === false) return false;
            const dest = targetUrl && targetUrl.includes('flow.google.com') && !targetUrl.includes('/about')
                ? targetUrl
                : 'https://flow.google.com/';
            if (typeof webview.loadURL === 'function') {
                await webview.loadURL(dest).catch(() => {});
            } else {
                await webview.executeJavaScript(`location.href = ${JSON.stringify(dest)}`);
            }
            await this.sleep(2500);
            const postState = await webview.executeJavaScript(`({
                href: location.href,
                pathname: location.pathname,
                hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]')
            })`);
            if (
                postState?.href?.includes('accounts.google.com') ||
                (String(postState?.pathname || '').startsWith('/about') && postState?.hasSignInLink)
            ) {
                return false;
            }
            const liveAuth = await this.checkLiveFlowAuth(webview);
            return liveAuth.authenticated;
        } catch (_) {
            return false;
        }
    }

    private async handleExpiredFlowSession(
        webview: any,
        partition: string,
        targetUrl: string,
        onStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const refreshed = await this.tryAutoRefreshFlowSession(webview, partition, targetUrl, onStatus);
        if (refreshed) return true;

        // Tải lại trang để xóa giao diện SPA cũ trong RAM, hiển thị đúng màn hình yêu cầu đăng nhập cho người dùng
        try {
            if (typeof webview.reloadIgnoringCache === 'function') {
                webview.reloadIgnoringCache();
            } else if (typeof webview.loadURL === 'function') {
                await webview.loadURL('https://flow.google.com/').catch(() => {});
            }
        } catch (_) {}
        this.revealFlowWebTools();
        throw new Error(
            'Phiên đăng nhập Google Flow trên Web Tools đã hết hạn (HTTP 401). Hãy đăng nhập lại trực tiếp trên khung Google Flow vừa mở hoặc bấm Hút phiên từ Chrome (biểu tượng chìa khóa trong Web Tools) rồi thử lại.',
        );
    }

    private async ensureFlowWebview(
        onStatus?: (msg: string) => void,
        isCancelled?: () => boolean,
    ): Promise<{ webview: any; partition: string }> {
        let webview = this.findFlowWebviewInDom();
        if (!webview) {
            onStatus?.('Đang khởi động Google Flow trên Web Tools...');
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        id: 'flow.google.com',
                        name: 'Google Flow',
                        url: 'https://flow.google.com/',
                        keepCurrentUrl: true,
                        silent: true,
                    },
                }),
            );
            for (let i = 0; i < 40; i++) {
                if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
                await this.sleep(300);
                webview = this.findFlowWebviewInDom();
                if (webview) break;
            }
        }
        if (!webview) {
            throw new Error(
                'Không tìm thấy thẻ Google Flow trên Web Tools. Hãy thêm hoặc import Google Flow vào Web Tools trước.',
            );
        }

        const partition = String(webview.getAttribute('partition') || 'persist:gemini-webview');
        let triedAutoRefresh = false;

        // Chờ webview sẵn sàng thực thi JS
        for (let i = 0; i < 50; i++) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            try {
                const state = await webview.executeJavaScript(
                    `({
                        ready: document.readyState,
                        href: location.href,
                        pathname: location.pathname,
                        hasBody: !!document.body,
                        hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]')
                    })`,
                );
                if (state?.hasBody && state?.href && state.href !== 'about:blank') {
                    const needsAuth =
                        state.href.includes('accounts.google.com') ||
                        state.href.includes('/signin') ||
                        (String(state.pathname || '').startsWith('/about') && state.hasSignInLink);
                    if (needsAuth) {
                        if (!triedAutoRefresh) {
                            triedAutoRefresh = true;
                            const refreshed = await this.tryAutoRefreshFlowSession(
                                webview,
                                partition,
                                'https://flow.google.com/',
                                onStatus,
                            );
                            if (refreshed) break;
                        }
                        this.revealFlowWebTools();
                        throw new Error(
                            'Google Flow trên Web Tools chưa đăng nhập. Hãy đăng nhập hoặc bấm Hút phiên từ Chrome trên Web Tools rồi thử lại.',
                        );
                    }
                    if (state.ready === 'complete' || state.ready === 'interactive') {
                        // Xác thực trực tiếp với máy chủ (bắt trường hợp trang SPA còn cache giao diện cũ nhưng cookie Google đã hết hạn 401)
                        if (state.href.includes('flow.google.com')) {
                            const liveAuth = await this.checkLiveFlowAuth(webview);
                            if (!liveAuth.authenticated) {
                                if (!triedAutoRefresh) {
                                    triedAutoRefresh = true;
                                    await this.handleExpiredFlowSession(
                                        webview,
                                        partition,
                                        state.href,
                                        onStatus,
                                    );
                                    break;
                                }
                                this.revealFlowWebTools();
                                throw new Error(
                                    'Phiên đăng nhập Google Flow trên Web Tools đã hết hạn (HTTP 401). Hãy đăng nhập lại hoặc bấm Hút phiên từ Chrome trên Web Tools rồi thử lại.',
                                );
                            }
                        }
                        break;
                    }
                }
            } catch (err: any) {
                if (
                    err?.message?.includes('chưa đăng nhập') ||
                    err?.message?.includes('hết hạn') ||
                    err?.message?.includes('HTTP 401')
                ) {
                    throw err;
                }
            }
            await this.sleep(400);
        }

        return { webview, partition };
    }

    private async waitForFlowComposer(
        webview: any,
        maxWaitMs = 20000,
        isCancelled?: () => boolean,
    ): Promise<{ ok: boolean; url: string; title: string; loadError?: boolean; loadErrorText?: string }> {
        const start = Date.now();
        while (Date.now() - start < maxWaitMs) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            try {
                const st = await webview.executeJavaScript(`({
                    href: location.href,
                    pathname: location.pathname,
                    hasComposer: !!document.querySelector('.ProseMirror') && !!(document.querySelector('.settings-trigger-button') || document.querySelector('button.generate-icon-button') || document.querySelector('flow-base-prompt-box, flow-prompt-box')),
                    title: (document.querySelector('input.editable-text-input')?.value || '').trim(),
                    loadErrorText: (document.querySelector('.project-load-error-container, .project-load-error-card')?.textContent || '').replace(/\\s+/g, ' ').trim()
                })`);
                if (st?.href?.includes('accounts.google.com')) {
                    this.revealFlowWebTools();
                    throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
                }
                if (st?.loadErrorText) {
                    return {
                        ok: false,
                        url: this.extractProjectBaseUrl(st.href),
                        title: '',
                        loadError: true,
                        loadErrorText: st.loadErrorText,
                    };
                }
                if (st?.hasComposer && /\/project\/[a-zA-Z0-9_-]+/i.test(st?.pathname || '')) {
                    return {
                        ok: true,
                        url: this.extractProjectBaseUrl(st.href),
                        title: st.title || '',
                    };
                }
            } catch (err: any) {
                if (err?.message?.includes('đăng nhập')) throw err;
            }
            await this.sleep(450);
        }
        return { ok: false, url: '', title: '' };
    }

    private async renameCurrentFlowProject(webview: any, targetTitle: string): Promise<boolean> {
        const desired = this.normalizeProjectTitle(targetTitle);
        for (let attempt = 0; attempt < 2; attempt++) {
            const currentTitle = await webview.executeJavaScript(
                `(document.querySelector('input.editable-text-input')?.value || '').trim()`,
            );
            if (this.normalizeMatchKey(currentTitle) === this.normalizeMatchKey(desired)) {
                return true;
            }

            // Bước 1: Focus input để Flow chuyển từ state "viewing" -> "editing"
            const focused = await webview.executeJavaScript(`(() => {
                const inp = document.querySelector('input.editable-text-input');
                if (!inp) return false;
                inp.scrollIntoView({ block: 'center' });
                inp.click();
                inp.focus();
                inp.dispatchEvent(new Event('focus', { bubbles: true }));
                return true;
            })()`);
            if (!focused) {
                await this.sleep(400);
                continue;
            }
            await this.sleep(220);

            // Bước 2: Gán giá trị mới bằng native HTMLInputElement setter + dispatch 'input'
            await webview.executeJavaScript(`((nextTitle) => {
                const inp = document.querySelector('input.editable-text-input');
                if (!inp) return false;
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                if (setter) setter.call(inp, nextTitle);
                else inp.value = nextTitle;
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
            })(${JSON.stringify(desired)})`);
            await this.sleep(220);

            // Bước 3: Lưu bằng Enter (keydown.enter gọi aCc(b) -> textSubmit; KHÔNG blur trước vì blur hủy edit!)
            await webview.executeJavaScript(`(() => {
                const inp = document.querySelector('input.editable-text-input');
                if (inp) {
                    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
                }
            })()`);
            await this.sleep(260);

            // Nếu nút "Xong" / "Done" trong .edit-mode-buttons-group vẫn đang hiện -> bấm xác nhận
            await webview.executeJavaScript(`(() => {
                const group = document.querySelector('.edit-mode-buttons-group');
                if (!group) return;
                const doneBtn = Array.from(group.querySelectorAll('button')).find(b => {
                    const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                    const txt = (b.textContent || '').toLowerCase();
                    return aria.includes('xong') || aria.includes('done') || aria.includes('lưu') || txt.includes('check');
                });
                if (doneBtn) doneBtn.click();
            })()`);
            await this.sleep(450);

            const verified = await webview.executeJavaScript(
                `(document.querySelector('input.editable-text-input')?.value || '').trim()`,
            );
            if (this.normalizeMatchKey(verified) === this.normalizeMatchKey(desired)) {
                return true;
            }
        }
        return false;
    }

    private async ensureProductFlowProject(
        webview: any,
        options: {
            projectKey?: string;
            projectName?: string;
            savedProjectUrl?: string;
            onStatus?: (msg: string) => void;
            isCancelled?: () => boolean;
        },
    ): Promise<{ projectUrl: string; projectName: string }> {
        const partition = String(webview?.getAttribute?.('partition') || 'persist:gemini-webview');
        const targetTitle = this.normalizeProjectTitle(options.projectName);
        const savedEntry = this.getSavedProjectInfo(options.projectKey, targetTitle);
        const preferredUrl = this.extractProjectBaseUrl(options.savedProjectUrl || savedEntry?.url || '');

        const state0 = await webview.executeJavaScript(`({
            href: location.href,
            pathname: location.pathname,
            hasComposer: !!document.querySelector('.ProseMirror') && !!(document.querySelector('.settings-trigger-button') || document.querySelector('button.generate-icon-button') || document.querySelector('flow-base-prompt-box, flow-prompt-box')),
            hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]'),
            currentTitle: (document.querySelector('input.editable-text-input')?.value || '').trim()
        })`);

        if (
            state0?.href?.includes('accounts.google.com') ||
            (String(state0?.pathname || '').startsWith('/about') && state0?.hasSignInLink)
        ) {
            this.revealFlowWebTools();
            throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
        }

        const currentBaseUrl = this.extractProjectBaseUrl(state0?.href || '');

        // Trường hợp 1: Đang ở đúng project của sản phẩm này (khớp URL đã lưu hoặc khớp tên sản phẩm)
        const isAlreadyOnTargetProject =
            !!currentBaseUrl &&
            ((preferredUrl && currentBaseUrl.toLowerCase() === preferredUrl.toLowerCase()) ||
                (!preferredUrl &&
                    options.projectName &&
                    this.normalizeMatchKey(state0?.currentTitle) === this.normalizeMatchKey(targetTitle)));

        if (isAlreadyOnTargetProject) {
            if (state0?.pathname?.includes('/edit/')) {
                options.onStatus?.(`Đang quay về dự án "${targetTitle}" trên Google Flow...`);
                await webview.executeJavaScript(`(() => {
                    const b = document.querySelector('button[aria-label*="quay lại"], button[aria-label*="Back"]');
                    if (b) b.click();
                    else history.back();
                })()`);
                await this.sleep(1000);
            }
            const ready = await this.waitForFlowComposer(webview, 12000, options.isCancelled);
            if (ready.ok) {
                if (options.projectName && this.normalizeMatchKey(ready.title) !== this.normalizeMatchKey(targetTitle)) {
                    await this.renameCurrentFlowProject(webview, targetTitle);
                }
                this.saveProjectInfo(options.projectKey, targetTitle, ready.url);
                return { projectUrl: ready.url, projectName: targetTitle };
            }
        }

        // Trường hợp 2: Đã có URL project đã lưu cho sản phẩm này -> mở thẳng project đó
        if (preferredUrl) {
            options.onStatus?.(`Đang mở dự án "${targetTitle}" trên Google Flow...`);
            try {
                if (typeof webview.loadURL === 'function') {
                    await webview.loadURL(preferredUrl);
                } else {
                    await webview.executeJavaScript(`location.href = ${JSON.stringify(preferredUrl)}`);
                }
            } catch (_) {
                await webview.executeJavaScript(`location.href = ${JSON.stringify(preferredUrl)}`);
            }
            const loaded = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
            if (loaded.loadError) {
                const liveAuth = await this.checkLiveFlowAuth(webview);
                if (!liveAuth.authenticated) {
                    const recovered = await this.handleExpiredFlowSession(webview, partition, preferredUrl, options.onStatus);
                    if (recovered) {
                        const retried = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                        if (retried.ok && retried.url.toLowerCase() === preferredUrl.toLowerCase()) {
                            if (options.projectName && this.normalizeMatchKey(retried.title) !== this.normalizeMatchKey(targetTitle)) {
                                await this.renameCurrentFlowProject(webview, targetTitle);
                            }
                            this.saveProjectInfo(options.projectKey, targetTitle, retried.url);
                            return { projectUrl: retried.url, projectName: targetTitle };
                        }
                    }
                }
            }
            if (loaded.ok && loaded.url.toLowerCase() === preferredUrl.toLowerCase()) {
                if (options.projectName && this.normalizeMatchKey(loaded.title) !== this.normalizeMatchKey(targetTitle)) {
                    await this.renameCurrentFlowProject(webview, targetTitle);
                }
                this.saveProjectInfo(options.projectKey, targetTitle, loaded.url);
                return { projectUrl: loaded.url, projectName: targetTitle };
            }
            // Project đã bị xóa trên Flow -> xóa cache cũ để tìm/tạo mới bên dưới
            this.clearSavedProjectInfo(options.projectKey, targetTitle);
        }

        // Trường hợp 3: Chưa có project cho sản phẩm -> về trang chủ Flow để tìm project cùng tên hoặc tạo dự án mới riêng
        options.onStatus?.(`Đang kiểm tra / khởi tạo dự án "${targetTitle}" trên Google Flow...`);
        const isAtHome = !currentBaseUrl && (!state0?.pathname || state0.pathname === '/');
        if (!isAtHome) {
            const clickedHome = await webview.executeJavaScript(`(() => {
                const homeBtn = document.querySelector('button[aria-label="Trang chủ"], button[aria-label="Home"], a[href="/"]');
                if (homeBtn) {
                    homeBtn.click();
                    return true;
                }
                return false;
            })()`);
            if (!clickedHome) {
                try {
                    if (typeof webview.loadURL === 'function') await webview.loadURL('https://flow.google.com/');
                    else await webview.executeJavaScript(`location.href = 'https://flow.google.com/'`);
                } catch (_) {}
            }
        }

        // Chờ trang chủ Flow hiển thị danh sách project và nút Dự án mới
        let homeReady = false;
        for (let i = 0; i < 35; i++) {
            if (options.isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            const hs = await webview.executeJavaScript(`({
                href: location.href,
                pathname: location.pathname,
                hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]'),
                hasNewBtn: !!(document.querySelector('button.projects-grid-new-project-button, button.new-project-button, button.new-project-fab') || Array.from(document.querySelectorAll('button.mat-mdc-fab, button')).find(b => /dự án mới|new project/i.test(b.textContent || ''))),
                cardCount: document.querySelectorAll('.project-card, a.project-thumbnail-container').length
            })`);
            if (
                hs?.href?.includes('accounts.google.com') ||
                (String(hs?.pathname || '').startsWith('/about') && hs?.hasSignInLink)
            ) {
                this.revealFlowWebTools();
                throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
            }
            if (hs?.hasNewBtn) {
                homeReady = true;
                break;
            }
            await this.sleep(450);
        }

        if (homeReady && options.projectName) {
            // Đợi nhẹ để danh sách thẻ project kịp render nếu vừa chuyển từ trang con về Home
            await this.sleep(500);
            const matchedHref = await webview.executeJavaScript(`((targetNorm) => {
                const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
                const cards = Array.from(document.querySelectorAll('.project-card'));
                for (const card of cards) {
                    const titleEl = card.querySelector('.project-title-text, .project-title-label');
                    const linkEl = card.querySelector('a.project-thumbnail-container');
                    if (!linkEl) continue;
                    const title = norm(titleEl ? titleEl.textContent : card.textContent);
                    if (title && title === targetNorm) {
                        linkEl.click();
                        return linkEl.href || linkEl.getAttribute('href') || 'clicked';
                    }
                }
                return '';
            })(${JSON.stringify(this.normalizeMatchKey(targetTitle))})`);

            if (matchedHref) {
                options.onStatus?.(`Đã tìm thấy dự án "${targetTitle}" trên Google Flow — đang mở...`);
                const opened = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                if (opened.loadError) {
                    const liveAuth = await this.checkLiveFlowAuth(webview);
                    if (!liveAuth.authenticated) {
                        const targetDest = this.extractProjectBaseUrl(matchedHref) || 'https://flow.google.com/';
                        const recovered = await this.handleExpiredFlowSession(webview, partition, targetDest, options.onStatus);
                        if (recovered) {
                            const retried = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                            if (retried.ok) {
                                this.saveProjectInfo(options.projectKey, targetTitle, retried.url);
                                return { projectUrl: retried.url, projectName: targetTitle };
                            }
                        }
                    }
                }
                if (opened.ok) {
                    this.saveProjectInfo(options.projectKey, targetTitle, opened.url);
                    return { projectUrl: opened.url, projectName: targetTitle };
                }
            }
        }

        // Không có dự án cùng tên -> tạo dự án mới riêng cho sản phẩm này và đặt tên theo tên sản phẩm
        options.onStatus?.(`Đang tạo dự án mới "${targetTitle}" trên Google Flow...`);
        const clickNewProjectBtn = async () => {
            await webview.executeJavaScript(`(() => {
                const newBtn =
                    document.querySelector('button.projects-grid-new-project-button, button.new-project-button, button.new-project-fab') ||
                    Array.from(document.querySelectorAll('button.mat-mdc-fab, button')).find(b =>
                        /dự án mới|new project/i.test(b.textContent || '')
                    );
                if (newBtn) {
                    newBtn.click();
                    return 'clicked_new';
                }
                return 'none';
            })()`);
        };

        await clickNewProjectBtn();

        let created = await this.waitForFlowComposer(webview, 22000, options.isCancelled);
        if (!created.ok) {
            const liveAuth = await this.checkLiveFlowAuth(webview);
            if (!liveAuth.authenticated) {
                const recovered = await this.handleExpiredFlowSession(webview, partition, 'https://flow.google.com/', options.onStatus);
                if (recovered) {
                    await this.sleep(800);
                    await clickNewProjectBtn();
                    created = await this.waitForFlowComposer(webview, 22000, options.isCancelled);
                }
            }
        }
        if (!created.ok) {
            this.revealFlowWebTools();
            throw new Error(
                created.loadError
                    ? 'Google Flow báo "Không tải được dự án" (phiên đăng nhập có thể đã hết hạn hoặc máy chủ Google tạm lỗi). Hãy kiểm tra trên khung Web Tools vừa mở.'
                    : 'Không tìm thấy ô nhập prompt trên Google Flow. Hãy kiểm tra xem trang Google Flow trên Web Tools đã đăng nhập và mở sẵn chưa.',
            );
        }

        // Đặt tên dự án ngay theo tên sản phẩm
        await this.sleep(500);
        options.onStatus?.(`Đang đặt tên dự án "${targetTitle}" trên Google Flow...`);
        await this.renameCurrentFlowProject(webview, targetTitle);
        this.saveProjectInfo(options.projectKey, targetTitle, created.url);
        return { projectUrl: created.url, projectName: targetTitle };
    }

    private async ensureAllMediaSidebarTab(webview: any): Promise<void> {
        await webview.executeJavaScript(`(() => {
            const items = Array.from(document.querySelectorAll('button.mat-mdc-list-item, [role="tab"], nav button'));
            const allTab = items.find(b => /tất cả nội dung|all media|all assets/i.test(b.textContent || ''));
            if (allTab) {
                const isSelected =
                    allTab.getAttribute('aria-selected') === 'true' ||
                    allTab.getAttribute('aria-current') === 'page' ||
                    allTab.classList.contains('active') ||
                    allTab.classList.contains('selected');
                if (!isSelected) allTab.click();
            }
        })()`);
        await this.sleep(250);
    }

    private async clearPromptComposer(webview: any): Promise<void> {
        await webview.executeJavaScript(`(() => {
            // Đóng mọi overlay đang mở
            document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());

            // Nếu bảng Creative Agent đang mở trang Cài đặt tác nhân -> bấm quay lại khung chat
            const agentPanel = document.querySelector('flow-agent-panel');
            if (agentPanel && !agentPanel.querySelector('.ProseMirror')) {
                const backBtn = Array.from(agentPanel.querySelectorAll('button')).find(b =>
                    (b.textContent || '').includes('arrow_back')
                );
                if (backBtn) backBtn.click();
            }

            // Hỗ trợ cả giao diện cũ (flow-prompt-box) lẫn giao diện Creative Agent mới (flow-base-prompt-box / flow-creative-agent-prompt-box)
            const box = document.querySelector('flow-prompt-box, flow-base-prompt-box, flow-creative-agent-prompt-box');
            const clearBtn = box?.querySelector('button.clear-button, button[aria-label*="Xoá câu lệnh"], button[aria-label*="Xóa câu lệnh"], button[aria-label*="Clear prompt"]');
            if (clearBtn && !clearBtn.disabled) {
                try { clearBtn.click(); } catch (_) {}
            }

            // Gỡ các chip thành phần cũ còn sót trong thanh thành phần
            const chipBtns = Array.from(document.querySelectorAll(
                'flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container'
            ));
            chipBtns.forEach(chip => {
                const cancelIcon = chip.querySelector('.hover-icon-overlay, mat-icon, button, [role="button"]');
                try { (cancelIcon || chip).click(); } catch (_) {}
            });

            const pm = document.querySelector('.ProseMirror');
            if (pm) {
                pm.focus();
                document.execCommand('selectAll', false);
                document.execCommand('delete', false);
            }
        })()`);
        await this.sleep(450);
    }

    private async isCreativeAgentPromptUi(webview: any): Promise<boolean> {
        try {
            return Boolean(
                await webview.executeJavaScript(
                    `!!document.querySelector('flow-creative-agent-prompt-box, flow-agent-panel')`,
                ),
            );
        } catch (_) {
            return false;
        }
    }

    private async ensureCreativeAgentAutoConfirmVideo(webview: any): Promise<void> {
        try {
            const opened = await webview.executeJavaScript(`(() => {
                const btn = document.querySelector('flow-agent-panel button[aria-label*="Cài đặt tác nhân"], flow-agent-panel button[aria-label*="Agent settings"]');
                if (!btn) return false;
                btn.click();
                return true;
            })()`);
            if (!opened) return;
            await this.sleep(400);
            await webview.executeJavaScript(`(() => {
                const panel = document.querySelector('flow-agent-panel');
                if (!panel) return;
                const neverBtn = Array.from(panel.querySelectorAll('button, [role="radio"], [role="option"], mat-radio-button, mat-button-toggle button')).find(el => {
                    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                    return t === 'không bao giờ' || t.startsWith('không bao giờ') || t === 'never' || t.startsWith('never');
                });
                if (neverBtn && neverBtn.getAttribute('aria-checked') !== 'true') {
                    neverBtn.click();
                }
            })()`);
            await this.sleep(250);
            await webview.executeJavaScript(`(() => {
                const panel = document.querySelector('flow-agent-panel');
                const backBtn = Array.from(panel?.querySelectorAll('button') || []).find(b =>
                    (b.textContent || '').includes('arrow_back')
                );
                if (backBtn) backBtn.click();
            })()`);
            await this.sleep(350);
        } catch (_) {}
    }

    private async configureFlowSettings(
        webview: any,
        options: {
            mode: 'image' | 'video';
            aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
            videoSubMode?: 'ingredients' | 'frames';
        },
        onStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const isCreativeAgent = await this.isCreativeAgentPromptUi(webview);
        if (isCreativeAgent) {
            onStatus?.(
                options.mode === 'image'
                    ? `Đang chuẩn bị tạo Hình ảnh (${options.aspectRatio} · x1) trên Google Flow...`
                    : `Đang chuẩn bị dựng Video (${options.aspectRatio} · x1) trên Google Flow...`,
            );
            if (options.mode === 'video') {
                await this.ensureCreativeAgentAutoConfirmVideo(webview);
            }
            return true;
        }

        onStatus?.(
            options.mode === 'image'
                ? `Đang thiết lập chế độ Hình ảnh (${options.aspectRatio} · x1) trên Google Flow...`
                : `Đang thiết lập chế độ Video (${options.aspectRatio} · x1) trên Google Flow...`,
        );

        const modeTarget = options.mode;
        const aspectTarget = options.aspectRatio;
        const subModeTarget = options.videoSubMode || 'ingredients';

        // 1) Mở popover cài đặt và chọn Mode (Hình ảnh / Video)
        await webview.executeJavaScript(`(() => {
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
            const trig = document.querySelector('.settings-trigger-button');
            if (trig && !trig.hidden) trig.click();
        })()`);
        await this.sleep(450);

        await webview.executeJavaScript(`(() => {
            const radios = Array.from(document.querySelectorAll('.cdk-overlay-pane button[role="radio"]'));
            const modeBtn = radios.find(b => {
                const t = (b.textContent || '').trim().toLowerCase();
                return ${JSON.stringify(modeTarget)} === 'image'
                    ? (t.includes('hình ảnh') || t.includes('image'))
                    : t.includes('video');
            });
            if (modeBtn && modeBtn.getAttribute('aria-checked') !== 'true') {
                modeBtn.click();
            }
        })()`);
        await this.sleep(450);

        // 2) Chọn x1 + tỉ lệ khung hình + sub-mode (nếu là video)
        await webview.executeJavaScript(`(() => {
            const radios = Array.from(document.querySelectorAll('.cdk-overlay-pane button[role="radio"]'));
            const clickRadio = (pred) => {
                const btn = radios.find(pred);
                if (btn && btn.getAttribute('aria-checked') !== 'true') btn.click();
            };

            // Luôn đặt x1 để tránh tốn tín dụng thừa
            clickRadio(b => (b.textContent || '').trim().toLowerCase() === 'x1');

            if (${JSON.stringify(modeTarget)} === 'video') {
                if (${JSON.stringify(subModeTarget)} === 'frames') {
                    clickRadio(b => /khung hình|frame/i.test(b.textContent || ''));
                } else {
                    clickRadio(b => /thành phần|ingredient/i.test(b.textContent || ''));
                }
                clickRadio(b => (b.textContent || '').includes(${JSON.stringify(aspectTarget)}));
            }
        })()`);
        await this.sleep(350);

        // Mode Hình ảnh -> tỉ lệ khung hình nằm trong nút dropdown (VD: "9:16 arrow_drop_down")
        if (modeTarget === 'image') {
            const needAspectPick = await webview.executeJavaScript(`(() => {
                const btns = Array.from(document.querySelectorAll('.cdk-overlay-pane button'));
                const arBtn = btns.find(b => /\\b(9:16|16:9|1:1|4:3|3:4)\\b/.test(b.textContent || '') && /arrow_drop_down/i.test(b.textContent || ''));
                if (!arBtn) return false;
                if ((arBtn.textContent || '').includes(${JSON.stringify(aspectTarget)})) return false;
                arBtn.click();
                return true;
            })()`);
            if (needAspectPick) {
                await this.sleep(350);
                await webview.executeJavaScript(`(() => {
                    const opts = Array.from(document.querySelectorAll('.cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane [role="option"], .cdk-overlay-pane button'));
                    const match = opts.find(el => (el.textContent || '').includes(${JSON.stringify(aspectTarget)}) && !/arrow_drop_down/i.test(el.textContent || ''));
                    if (match) match.click();
                })()`);
                await this.sleep(300);
            }
        }

        // Đóng popover cài đặt
        await webview.executeJavaScript(`(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
        })()`);
        await this.sleep(300);
        return false;
    }

    private async uploadAndAttachReferenceImages(
        webview: any,
        images: FlowReferenceImageInput[],
        maxImages: number,
        triggerMode: 'ingredients' | 'start_frame' = 'ingredients',
        onStatus?: (msg: string) => void,
        isCancelled?: () => boolean,
    ): Promise<string[]> {
        const cleanList = (Array.isArray(images) ? images : [])
            .filter((img) => img && img.base64 && img.base64.length > 64)
            .slice(0, triggerMode === 'start_frame' ? 1 : Math.max(1, maxImages));
        if (cleanList.length === 0) return [];

        const stamp = Date.now().toString(36);
        const prepared = cleanList.map((img, idx) => {
            const mime = img.mimeType || 'image/jpeg';
            const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
            return {
                base64: img.base64,
                mimeType: mime,
                fileName: `aitype_ref_${stamp}_${idx + 1}.${ext}`,
            };
        });
        const uploadedNames = prepared.map((p) => p.fileName);

        const openPickerOverlay = async (): Promise<boolean> => {
            return webview.executeJavaScript(`((mode) => {
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
                if (mode === 'start_frame') {
                    const emptyChips = Array.from(document.querySelectorAll(
                        'flow-prompt-box button.empty-chip, flow-base-prompt-box button.empty-chip, flow-creative-agent-prompt-box button.empty-chip'
                    ));
                    const startBtn =
                        emptyChips.find(b => /bắt đầu|start|first/i.test(b.textContent || '')) ||
                        emptyChips[0] ||
                        document.querySelector('flow-prompt-box .frame-trigger button, flow-base-prompt-box .frame-trigger button');
                    if (startBtn) {
                        startBtn.click();
                        return true;
                    }
                }
                const addBtn =
                    document.querySelector('button.add-menu-trigger') ||
                    document.querySelector('button[aria-label*="Thêm thành phần"], button[aria-label*="ingredient"], button[aria-label*="Add to prompt"]');
                if (!addBtn) return false;
                addBtn.click();
                return true;
            })(${JSON.stringify(triggerMode)})`);
        };

        onStatus?.(
            triggerMode === 'start_frame'
                ? 'Đang tải ảnh khung hình bắt đầu (Start Frame) lên Google Flow...'
                : `Đang tải ${prepared.length} ảnh tham chiếu lên Google Flow...`,
        );

        // 1) Mở menu chọn thành phần hoặc ô "Bắt đầu" (Frames)
        const opened = await openPickerOverlay();
        if (!opened) {
            throw new Error(
                triggerMode === 'start_frame'
                    ? 'Không tìm thấy ô gắn Khung hình bắt đầu (Bắt đầu) trên Google Flow.'
                    : 'Không tìm thấy nút Thêm thành phần trên Google Flow.',
            );
        }
        await this.sleep(500);

        // 2) Chặn OS file dialog bằng hook HTMLInputElement.prototype.click (hỗ trợ cả nút Desktop sidebar-upload-btn lẫn Mobile upload-button)
        const injectedOk = await webview.executeJavaScript(`((filesPayload) => {
            let capturedInput = null;
            const origClick = HTMLInputElement.prototype.click;
            HTMLInputElement.prototype.click = function () {
                if (this.type === 'file') {
                    capturedInput = this;
                    return;
                }
                return origClick.apply(this, arguments);
            };
            try {
                const uploadBtn =
                    document.querySelector('.cdk-overlay-pane button.sidebar-upload-btn') ||
                    document.querySelector('.cdk-overlay-pane button.upload-button') ||
                    document.querySelector('.cdk-overlay-pane button[aria-label*="Tải nội dung"], .cdk-overlay-pane button[aria-label*="Upload"]') ||
                    Array.from(document.querySelectorAll('.cdk-overlay-pane button')).find(b =>
                        /tải nội dung|upload/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))
                    );
                if (uploadBtn) uploadBtn.click();
            } finally {
                HTMLInputElement.prototype.click = origClick;
            }
            if (!capturedInput) {
                capturedInput = document.querySelector('input[type="file"]');
            }
            if (!capturedInput) return { ok: false, reason: 'no_file_input' };

            const dt = new DataTransfer();
            for (const f of filesPayload) {
                const binStr = atob(f.base64);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                const file = new File([bytes], f.fileName, { type: f.mimeType });
                dt.items.add(file);
            }
            capturedInput.files = dt.files;
            capturedInput.dispatchEvent(new Event('input', { bubbles: true }));
            capturedInput.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, count: dt.files.length };
        })(${JSON.stringify(prepared)})`);

        if (!injectedOk?.ok) {
            await webview.executeJavaScript(`(() => {
                document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
            })()`);
            throw new Error(
                `Không thể tải ảnh tham chiếu lên Google Flow (${injectedOk?.reason || 'không thấy nút tải tệp'}).`,
            );
        }

        // 3) Chờ tất cả ảnh thực sự tải xong lên máy chủ Google Flow (không còn disabled / spinner và đã sẵn sàng chọn)
        let uploadedReady = false;
        for (let i = 0; i < 60; i++) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            await this.sleep(600);

            const waitState = await webview.executeJavaScript(`((expectedNames) => {
                const stripExt = (n) => String(n || '').toLowerCase().replace(/\\.[a-z0-9]+$/i, '');
                const readyGridTexts = Array.from(document.querySelectorAll('flow-grid-tile-container'))
                    .filter(t => {
                        const spin = t.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                        const img = t.querySelector('img[src*="/asb/"]');
                        return !spin && img && img.complete && img.naturalWidth > 50;
                    })
                    .map(t => (t.textContent || '').toLowerCase());
                const readyOverlayTexts = Array.from(document.querySelectorAll('.cdk-overlay-pane button.asset-item'))
                    .filter(b => {
                        const spin = b.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                        return !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !spin;
                    })
                    .map(b => (b.textContent || '').toLowerCase());
                const allReady = [...readyGridTexts, ...readyOverlayTexts];
                const readyCount = expectedNames.filter(n => {
                    const low = n.toLowerCase();
                    const base = stripExt(n);
                    return allReady.some(t => t.includes(low) || (base.length >= 6 && t.includes(base)));
                }).length;
                const chipCount = document.querySelectorAll(
                    'flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container'
                ).length;
                return { readyCount, chipCount };
            })(${JSON.stringify(uploadedNames)})`);

            if (waitState?.chipCount >= uploadedNames.length) {
                uploadedReady = true;
                break;
            }
            if (waitState?.readyCount >= uploadedNames.length) {
                uploadedReady = true;
                break;
            }
        }

        if (!uploadedReady) {
            await this.sleep(1000);
        }

        // 4) Gắn LẦN LƯỢT từng ảnh vừa tải vào thanh prompt (xử lý cả layout 2 cột Desktop với detail-add-to-prompt-btn lẫn chọn trực tiếp)
        onStatus?.(
            triggerMode === 'start_frame'
                ? 'Đang khóa ảnh khung hình bắt đầu vào ô Bắt đầu trên Google Flow...'
                : `Đang gắn ${uploadedNames.length} ảnh tham chiếu vào câu lệnh Google Flow...`,
        );

        const getChipCount = async (): Promise<number> => {
            const c = await webview.executeJavaScript(
                `document.querySelectorAll('flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container').length`,
            );
            return Number(c) || 0;
        };

        if ((await getChipCount()) < uploadedNames.length) {
            for (let idx = 0; idx < uploadedNames.length; idx++) {
                if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
                const targetName = uploadedNames[idx];
                const beforeChips = await getChipCount();
                if (beforeChips >= uploadedNames.length) break;

                // Đảm bảo overlay chọn ảnh đang mở
                const menuHasItems = await webview.executeJavaScript(
                    `document.querySelectorAll('.cdk-overlay-pane button.asset-item').length > 0`,
                );
                if (!menuHasItems) {
                    await openPickerOverlay();
                    await this.sleep(500);
                }

                // Tìm và bấm đúng button.asset-item tương ứng với targetName (đợi tới khi hết disabled/spinner nếu vừa upload xong)
                let clickedItem = false;
                for (let retry = 0; retry < 20; retry++) {
                    const pickState = await webview.executeJavaScript(`((name, attempt) => {
                        const vp = document.querySelector('.cdk-overlay-pane cdk-virtual-scroll-viewport');
                        if (vp && attempt === 0) vp.scrollTop = 0;
                        const low = String(name || '').toLowerCase();
                        const base = low.replace(/\\.[a-z0-9]+$/i, '');
                        const btns = Array.from(document.querySelectorAll('.cdk-overlay-pane button.asset-item'));
                        const match = btns.find(b => {
                            const txt = (b.textContent || '').toLowerCase();
                            return txt.includes(low) || (base.length >= 6 && txt.includes(base));
                        });
                        if (match) {
                            const spin = match.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                            if (match.disabled || match.getAttribute('aria-disabled') === 'true' || spin) {
                                return 'busy';
                            }
                            match.click();
                            return 'clicked';
                        }
                        if (vp && attempt > 0 && attempt <= 5) {
                            vp.scrollTop += 260;
                        }
                        return 'not_found';
                    })(${JSON.stringify(targetName)}, ${retry})`);
                    if (pickState === 'clicked') {
                        clickedItem = true;
                        break;
                    }
                    await this.sleep(500);
                }

                if (clickedItem) {
                    await this.sleep(350);
                    // Ở layout Desktop 2 cột, bấm asset-item chỉ chọn preview -> cần bấm thêm "Thêm vào câu lệnh" (detail-add-to-prompt-btn) nếu overlay còn mở
                    const afterItemChips = await getChipCount();
                    if (afterItemChips <= beforeChips) {
                        await webview.executeJavaScript(`(() => {
                            const confirmBtn =
                                document.querySelector('.cdk-overlay-pane button.detail-add-to-prompt-btn') ||
                                Array.from(document.querySelectorAll('.cdk-overlay-pane button')).find(b =>
                                    /thêm vào câu lệnh|add to prompt/i.test(b.textContent || '')
                                );
                            if (confirmBtn && !confirmBtn.disabled) confirmBtn.click();
                        })()`);
                        await this.sleep(450);
                    }
                }
            }
        }

        // Đóng overlay còn mở (nếu có)
        await webview.executeJavaScript(`(() => {
            document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
        })()`);
        await this.sleep(350);

        // Xác nhận cứng: đã có ít nhất 1 ảnh thực sự gắn vào thanh prompt — tuyệt đối không âm thầm chạy text-only làm sai ảnh gốc!
        const finalChips = await getChipCount();
        if (finalChips === 0) {
            this.revealFlowWebTools();
            throw new Error(
                triggerMode === 'start_frame'
                    ? 'Chưa gắn được ảnh khung hình bắt đầu (Start Frame) vào ô Bắt đầu trên Google Flow. Vui lòng kiểm tra trên khung Web Tools.'
                    : 'Chưa gắn được ảnh tham chiếu vào câu lệnh Google Flow. Vui lòng kiểm tra trên khung Web Tools.',
            );
        }

        return uploadedNames;
    }

    openProductFlowProject(projectUrl?: string): void {
        const cleanUrl = this.extractProjectBaseUrl(projectUrl);
        this.revealFlowWebTools();
        if (cleanUrl) {
            setTimeout(() => {
                const wv = this.findFlowWebviewInDom();
                if (!wv) return;
                try {
                    const liveUrl = typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '';
                    if (!liveUrl.toLowerCase().includes(cleanUrl.toLowerCase())) {
                        if (typeof wv.loadURL === 'function') {
                            wv.loadURL(cleanUrl).catch(() => {});
                        } else {
                            wv.setAttribute('src', cleanUrl);
                        }
                    }
                } catch (_) {}
            }, 350);
        }
    }

    private async captureBaselineTiles(webview: any): Promise<{ urls: Set<string>; failedCount: number }> {
        const res = await webview.executeJavaScript(`(() => {
            const norm = (u) => String(u || '').replace(/=s\\d+[^/?#]*$/, '');
            const out = [];
            let failedCount = 0;
            document.querySelectorAll('flow-grid-tile-container').forEach(tile => {
                const img = tile.querySelector('img[src*="/asb/"]');
                if (img && img.src) {
                    out.push(norm(img.src));
                } else {
                    const low = (tile.textContent || '').toLowerCase();
                    if (/không thành công|không thể tạo|chính sách|policy|failed|unsuccessful|violat|lỗi|vi phạm/i.test(low)) {
                        failedCount++;
                    }
                }
            });
            return { urls: out, failedCount };
        })()`);
        return {
            urls: new Set(Array.isArray(res?.urls) ? res.urls : []),
            failedCount: Number(res?.failedCount) || 0,
        };
    }

    private async sendTrustedClickAt(webview: any, x: number, y: number): Promise<void> {
        const ix = Math.max(2, Math.round(x));
        const iy = Math.max(2, Math.round(y));
        try {
            if (typeof webview.focus === 'function') webview.focus();
        } catch (_) {}
        if (typeof webview.sendInputEvent === 'function') {
            await Promise.resolve(webview.sendInputEvent({ type: 'mouseMove', x: ix, y: iy }));
            await this.sleep(70);
            await Promise.resolve(webview.sendInputEvent({ type: 'mouseDown', x: ix, y: iy, button: 'left', clickCount: 1 }));
            await this.sleep(70);
            await Promise.resolve(webview.sendInputEvent({ type: 'mouseUp', x: ix, y: iy, button: 'left', clickCount: 1 }));
        }
    }

    private async sendTrustedEnter(webview: any): Promise<void> {
        try {
            if (typeof webview.focus === 'function') webview.focus();
        } catch (_) {}
        if (typeof webview.sendInputEvent === 'function') {
            await Promise.resolve(webview.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }));
            await this.sleep(60);
            await Promise.resolve(webview.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }));
        }
    }

    private async checkGenerationSubmissionState(
        webview: any,
        baselineTileCount: number,
    ): Promise<{
        started: boolean;
        pmLen: number;
        inProgressCount: number;
        captchaVisible: boolean;
        errorToast: string;
    }> {
        return webview.executeJavaScript(`((baseCount) => {
            const pm = document.querySelector('.ProseMirror');
            const pmLen = pm ? (pm.textContent || '').trim().length : 0;

            const bframes = Array.from(document.querySelectorAll('iframe[src*="recaptcha"][src*="bframe"]'));
            const captchaVisible = bframes.some(fr => {
                const r = fr.getBoundingClientRect();
                const st = window.getComputedStyle(fr);
                return r.width > 80 && r.height > 80 && st.visibility !== 'hidden' && st.display !== 'none';
            });

            let errorToast = '';
            const alerts = Array.from(document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-label, [role="alert"], .mdc-snackbar__label'));
            for (const a of alerts) {
                const t = (a.textContent || '').trim();
                if (t && /không thể|lỗi|hết tín dụng|tín dụng|chính sách|policy|credit|failed|unable|limit|giới hạn|vi phạm|quá dài|too long/i.test(t)) {
                    errorToast = t;
                    break;
                }
            }

            const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
            let inProgressCount = 0;
            for (const tile of tiles) {
                const txt = (tile.textContent || '').trim();
                const hasSpin = !!tile.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                if (hasSpin || /\\b\\d{1,2}%\\b/.test(txt) || /đang tạo|generating|queued|hàng đợi/i.test(txt)) {
                    inProgressCount++;
                }
            }

            const started = pmLen < 12 || inProgressCount > 0 || tiles.length > baseCount;
            return { started, pmLen, inProgressCount, captchaVisible, errorToast };
        })(${JSON.stringify(baselineTileCount)})`);
    }

    private async fillPromptAndClickGenerate(webview: any, promptText: string): Promise<void> {
        const safePrompt = String(promptText || '').trim().slice(0, 3400);
        if (!safePrompt) throw new Error('Prompt trống, không thể gửi tới Google Flow.');

        const baselineTileCount: number = await webview.executeJavaScript(
            `document.querySelectorAll('flow-grid-tile-container').length`,
        );

        // Chèn prompt vào ProseMirror (giữ nguyên các chip thành phần đã đính)
        const insertedLen: number = await webview.executeJavaScript(`((text) => {
            const pm = document.querySelector('.ProseMirror');
            if (!pm) throw new Error('Không tìm thấy ô nhập prompt ProseMirror trên Google Flow.');
            pm.scrollIntoView({ block: 'center' });
            pm.focus();
            try {
                const range = document.createRange();
                range.selectNodeContents(pm);
                range.collapse(false);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            } catch (_) {}
            document.execCommand('insertText', false, text);
            pm.dispatchEvent(new Event('input', { bubbles: true }));
            return (pm.textContent || '').trim().length;
        })(${JSON.stringify(safePrompt)})`);

        if (!insertedLen && typeof webview.insertText === 'function') {
            await webview.executeJavaScript(`document.querySelector('.ProseMirror')?.focus()`);
            await webview.insertText(safePrompt);
        }

        // Chờ nút Bắt đầu tạo sẵn sàng rồi lấy tọa độ chính xác trong viewport để gửi input thật (isTrusted = true)
        let btnCoords: { x: number; y: number } | null = null;
        for (let i = 0; i < 15; i++) {
            await this.sleep(250);
            btnCoords = await webview.executeJavaScript(`(() => {
                const btn =
                    document.querySelector('button.generate-icon-button') ||
                    document.querySelector('button[aria-label*="Bắt đầu tạo"], button[aria-label*="Generate"], button[aria-label*="Create"]');
                if (!btn || btn.disabled) return null;
                btn.scrollIntoView({ block: 'center', inline: 'center' });
                const r = btn.getBoundingClientRect();
                if (r.width < 4 || r.height < 4 || r.top < 0 || r.left < 0) return null;
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()`);
            if (btnCoords) break;
        }

        if (!btnCoords) {
            this.revealFlowWebTools();
            throw new Error('Nút Bắt đầu tạo trên Google Flow chưa kích hoạt. Hãy kiểm tra lại trên khung Web Tools.');
        }

        // Lượt 1: Bấm chuột thật qua Electron sendInputEvent (Google Flow yêu cầu event.isTrusted cho tác vụ 0 tín dụng)
        await this.sendTrustedClickAt(webview, btnCoords.x, btnCoords.y);

        // Xác nhận trong 4.5 giây xem Flow đã thực sự nhận lệnh tạo chưa
        for (let w = 0; w < 9; w++) {
            await this.sleep(500);
            const st = await this.checkGenerationSubmissionState(webview, baselineTileCount);
            if (st?.errorToast) throw new Error(`Google Flow báo lỗi: ${st.errorToast}`);
            if (st?.captchaVisible) {
                this.revealFlowWebTools();
                return;
            }
            if (st?.started) return;
        }

        // Lượt 2 (dự phòng): Focus ProseMirror + nhấn phím Enter thật qua sendInputEvent
        await webview.executeJavaScript(`(() => {
            const pm = document.querySelector('.ProseMirror');
            if (pm) {
                pm.scrollIntoView({ block: 'center' });
                pm.focus();
            }
        })()`);
        await this.sleep(150);
        await this.sendTrustedEnter(webview);

        for (let w = 0; w < 8; w++) {
            await this.sleep(500);
            const st = await this.checkGenerationSubmissionState(webview, baselineTileCount);
            if (st?.errorToast) throw new Error(`Google Flow báo lỗi: ${st.errorToast}`);
            if (st?.captchaVisible) {
                this.revealFlowWebTools();
                return;
            }
            if (st?.started) return;
        }

        // Thất bại nhanh thay vì treo 180s vô nghĩa — mở khung Web Tools để người dùng thấy rõ tình trạng
        this.revealFlowWebTools();
        throw new Error(
            'Google Flow chưa nhận lệnh tạo (câu lệnh vẫn còn trong ô nhập). Vui lòng kiểm tra thông báo/tín dụng trên khung Google Flow vừa mở.',
        );
    }

    /**
     * Creative Agent (flow-agent-panel) hay dừng giữa chừng để hỏi ngược người dùng
     * (VD: "...Would you like to proceed with 720p?"). Tự bấm lựa chọn khẳng định đầu tiên
     * (Yes / Có / Proceed / Tiếp tục) để tác nhân tiếp tục dựng ảnh/video.
     */
    private async answerFlowAgentQuestion(webview: any): Promise<void> {
        try {
            const clicked = await webview.executeJavaScript(`(() => {
                const panel = document.querySelector('flow-agent-panel');
                if (!panel) return '';
                const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
                const isYes = (t) => {
                    const l = norm(t).toLowerCase();
                    return /^(yes|có|ok|okay|đồng ý|proceed|tiếp tục|continue|confirm|xác nhận|đúng|sure|go ahead)\b/.test(l) || l === 'yes' || l === 'có';
                };
                // 1) Nút/trường lựa chọn trong bong bóng chat của tác nhân
                const candidates = Array.from(panel.querySelectorAll(
                    'flow-a2ui-multiple-choice button, .multiple-choice-container button, [role="radiogroup"] button, [role="radiogroup"] [role="radio"], .choice-button, button.choice-option'
                ));
                const yesBtn = candidates.find(b => isYes(b.textContent) || isYes(b.getAttribute('aria-label')));
                if (yesBtn) { yesBtn.click(); return norm(yesBtn.textContent).slice(0, 80); }
                // 2) Nếu không có nút lựa chọn -> gõ trả lời khẳng định vào ô prompt rồi gửi
                return '';
            })()`);
            if (clicked) {
                return;
            }
            // Fallback: gửi câu trả lời khẳng định qua ô prompt
            await webview.executeJavaScript(`(() => {
                const pm = document.querySelector('.ProseMirror');
                if (!pm) return;
                pm.scrollIntoView({ block: 'center' });
                pm.focus();
                document.execCommand('insertText', false, 'Yes, proceed with 720p immediately. Do not ask any more questions.');
            })()`);
            await this.sleep(300);
            await this.sendTrustedEnter(webview);
        } catch (_) {}
    }

    private async waitForNewFlowOutput(
        webview: any,
        options: {
            mode: 'image' | 'video';
            baselineUrls: Set<string>;
            baselineFailedCount?: number;
            uploadedFileNames: string[];
            partition: string;
            filePrefix: string;
            onStatus?: (msg: string) => void;
            isCancelled?: () => boolean;
            timeoutMs: number;
        },
    ): Promise<{
        base64?: string;
        dataUrl?: string;
        localPath?: string;
        mimeType: string;
        mediaUrl: string;
        durationSec?: number;
    }> {
        const startedAt = Date.now();
        const baselineArr = Array.from(options.baselineUrls);
        const uploadedLow = options.uploadedFileNames.map((n) => n.toLowerCase());
        let captchaRevealed = false;
        let agentAskCount = 0;
        let lastAnsweredAsk = '';

        while (Date.now() - startedAt < options.timeoutMs) {
            if (options.isCancelled?.()) {
                throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            }
            await this.sleep(2000);

            const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
            const poll = await webview.executeJavaScript(`((cfg) => {
                const norm = (u) => String(u || '').replace(/=s\\d+[^/?#]*$/, '');
                const baseline = new Set(cfg.baseline);
                const uploaded = cfg.uploaded;

                // 1) Kiểm tra thách thức reCAPTCHA hiển thị (tuyệt đối không vượt/tự giải — nhường người dùng xác nhận)
                const bframes = Array.from(document.querySelectorAll('iframe[src*="recaptcha"][src*="bframe"]'));
                const captchaVisible = bframes.some(fr => {
                    const r = fr.getBoundingClientRect();
                    const st = window.getComputedStyle(fr);
                    return r.width > 80 && r.height > 80 && st.visibility !== 'hidden' && st.display !== 'none';
                });

                // 2) Kiểm tra thông báo lỗi từ Flow snackbar/alert (dùng textContent để không rỗng khi ẩn)
                let errorToast = '';
                const alerts = Array.from(document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-label, [role="alert"], .mdc-snackbar__label'));
                for (const a of alerts) {
                    const t = (a.textContent || '').trim();
                    if (t && /không thể|lỗi|hết tín dụng|tín dụng|chính sách|policy|credit|failed|unable|limit|giới hạn|vi phạm/i.test(t)) {
                        errorToast = t;
                        break;
                    }
                }

                // 3) Quét các tile kết quả mới nhất trên lưới dự án
                const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
                let inProgressCount = 0;
                let progressLabel = '';
                const failedMsgs = [];

                for (let idx = 0; idx < tiles.length; idx++) {
                    const tile = tiles[idx];
                    const tileText = (tile.textContent || '').replace(/\\s+/g, ' ').trim();
                    const tileLow = tileText.toLowerCase();
                    const hasSpinner = !!tile.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                    const pctMatch = tileText.match(/\\b(\\d{1,2})%\\b/);
                    if (hasSpinner || pctMatch || /đang tạo|generating|queued/i.test(tileLow)) {
                        inProgressCount++;
                        if (pctMatch && !progressLabel) progressLabel = pctMatch[0];
                        continue;
                    }
                    const img = tile.querySelector('img[src*="/asb/"]');
                    if (!img) {
                        if (/không thành công|không thể tạo|chính sách|policy|failed|unsuccessful|violat|lỗi|vi phạm/i.test(tileLow)) {
                            const cleanedFail = tileText.replace(/\\b(warning|refresh|undo|delete|redo|more_vert)\\b/gi, '').replace(/\\s+/g, ' ').trim();
                            failedMsgs.push(cleanedFail.slice(0, 180) || 'Không thành công (có thể vi phạm chính sách nội dung)');
                        }
                        continue;
                    }
                    if (!img.complete || img.naturalWidth < 100) continue;
                    const base = norm(img.src);
                    if (baseline.has(base)) continue;
                    if (uploaded.some(u => tileLow.includes(u))) continue;

                    const isVideoTile = tileLow.includes('play_circle') || tileLow.includes('play_arrow');
                    if (cfg.mode === 'video' && !isVideoTile) continue;
                    if (cfg.mode === 'image' && isVideoTile) continue;

                    return {
                        found: true,
                        tileIndex: idx,
                        baseUrl: base,
                        rawImgSrc: img.src,
                        isVideoTile,
                        captchaVisible,
                        errorToast: ''
                    };
                }

                // Chỉ báo lỗi nếu xuất hiện thẻ lỗi MỚI so với trước khi bấm Tạo (tránh nhận nhầm thẻ lỗi cũ khi thử lại)
                const newFailedTileMsg = failedMsgs.length > (cfg.baselineFailedCount || 0) ? failedMsgs[0] : '';

                // Phát hiện Creative Agent dừng hỏi ngược người dùng chờ xác nhận:
                // - Có vùng lựa chọn đang chờ (multiple-choice / radiogroup), HOẶC
                // - Dòng trả lời cuối cùng của tác nhân là câu hỏi chờ xác nhận (would you / proceed / do you want ...)
                let agentAskText = '';
                try {
                    const panel = document.querySelector('flow-agent-panel');
                    if (panel) {
                        const pendingChoice = Array.from(panel.querySelectorAll('flow-a2ui-multiple-choice, .multiple-choice-container, [role="radiogroup"]')).find(el => {
                            const r = el.getBoundingClientRect();
                            return r.width > 40 && r.height > 20 && getComputedStyle(el).visibility !== 'hidden';
                        });
                        if (pendingChoice) {
                            const t = (pendingChoice.textContent || '').replace(/\s+/g, ' ').trim();
                            if (t) agentAskText = t.slice(0, 220);
                        }
                        if (!agentAskText) {
                            const rows = Array.from(panel.querySelectorAll('.agent-message-content'));
                            const last = rows.length > 0 ? rows[rows.length - 1] : null;
                            if (last) {
                                const t = (last.textContent || '').replace(/\s+/g, ' ').trim();
                                const low = t.toLowerCase();
                                const inFlight = !!last.querySelector('mat-spinner, mat-progress-bar, [role="progressbar"]');
                                if (!inFlight && t.endsWith('?') && /(would you|do you want|shall i|want me to|proceed|continue|shall we|bạn có muốn|tiếp tục|đồng ý)/i.test(low)) {
                                    agentAskText = t.slice(0, 220);
                                }
                            }
                        }
                    }
                } catch (_) {}

                return { found: false, inProgressCount, progressLabel, captchaVisible, errorToast: errorToast || newFailedTileMsg, agentAskText };
            })(${JSON.stringify({ baseline: baselineArr, baselineFailedCount: options.baselineFailedCount || 0, uploaded: uploadedLow, mode: options.mode })})`);

            if (poll?.captchaVisible) {
                if (!captchaRevealed) {
                    captchaRevealed = true;
                    this.revealFlowWebTools();
                }
                options.onStatus?.(
                    'Google Flow yêu cầu xác minh người thật (reCAPTCHA) — vui lòng xác nhận trực tiếp trên khung Web Tools bên phải...',
                );
                continue;
            }

            if (poll?.errorToast) {
                throw new Error(`Google Flow báo lỗi: ${poll.errorToast}`);
            }

            // Creative Agent hay dừng hỏi ngược người dùng (VD: "Omni 1.2 Flash does not support 1080p... Would you like to proceed with 720p?")
            // -> Tự trả lời "Yes, proceed" để tác nhân tiếp tục dựng ngay thay vì ngồi chờ timeout 6 phút.
            if (poll?.agentAskText) {
                if (agentAskCount < 3 && poll.agentAskText !== lastAnsweredAsk) {
                    agentAskCount++;
                    lastAnsweredAsk = poll.agentAskText;
                    options.onStatus?.('Google Flow đang hỏi xác nhận — tự trả lời để tiếp tục tạo...');
                    await this.answerFlowAgentQuestion(webview);
                    await this.sleep(1500);
                }
                continue;
            }

            if (!poll?.found) {
                const pctPart = poll?.progressLabel ? ` ${poll.progressLabel}` : '';
                options.onStatus?.(
                    options.mode === 'image'
                        ? `Đang chờ Google Flow tạo ảnh...${pctPart} (${elapsedSec}s)`
                        : `Đang chờ Google Flow dựng video...${pctPart} (${elapsedSec}s)`,
                );
                continue;
            }

            // Đã có kết quả mới!
            const bridge = this.getElectronBridge();

            if (options.mode === 'image') {
                const fullImageUrl = `${poll.baseUrl}=s0`;
                options.onStatus?.('Đang tải ảnh gốc độ phân giải cao từ Google Flow...');
                let downloaded: any = null;
                if (bridge?.fetchWebToolPartitionMedia) {
                    downloaded = await bridge.fetchWebToolPartitionMedia({
                        url: fullImageUrl,
                        partition: options.partition,
                        returnBase64: true,
                        saveToTemp: false,
                        filePrefix: options.filePrefix,
                    });
                }
                if (!downloaded?.success || !downloaded?.base64) {
                    downloaded = await this.fetchMediaViaWebview(webview, fullImageUrl);
                }
                if (!downloaded?.base64) {
                    throw new Error('Không thể tải ảnh kết quả từ Google Flow.');
                }
                return {
                    base64: downloaded.base64,
                    dataUrl: downloaded.dataUrl || `data:${downloaded.mimeType || 'image/png'};base64,${downloaded.base64}`,
                    mimeType: downloaded.mimeType || 'image/png',
                    mediaUrl: fullImageUrl,
                };
            }

            // Mode VIDEO: mở trang chi tiết /edit/<assetId> để lấy trực tiếp URL <video src> 720p MP4
            options.onStatus?.('Video trên Google Flow đã dựng xong — đang lấy tệp MP4 chất lượng gốc...');
            await webview.executeJavaScript(`((idx) => {
                const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
                const tile = tiles[idx];
                const img = tile?.querySelector('img');
                if (img) img.click();
                else if (tile) tile.click();
            })(${JSON.stringify(poll.tileIndex)})`);

            let videoInfo: { src: string; duration: number } | null = null;
            for (let vAttempt = 0; vAttempt < 30; vAttempt++) {
                if (options.isCancelled?.()) break;
                await this.sleep(600);
                const vRes = await webview.executeJavaScript(`(() => {
                    const v = document.querySelector('video');
                    if (!v) return null;
                    const src = v.currentSrc || v.src || (v.querySelector('source')?.src || '');
                    if (!src || !/^https?:\\/\\//i.test(src)) return null;
                    return { src, duration: Number(v.duration) || 0, w: v.videoWidth || 0 };
                })()`);
                if (vRes?.src) {
                    videoInfo = { src: vRes.src, duration: vRes.duration || 10 };
                    break;
                }
            }

            // Quay lại trang lưới dự án để sẵn sàng cho nhịp/cảnh tiếp theo
            try {
                await webview.executeJavaScript(`(() => {
                    const b = document.querySelector('button[aria-label*="quay lại"], button[aria-label*="Back"]');
                    if (b) b.click();
                    else history.back();
                })()`);
            } catch (_) {}

            if (!videoInfo?.src) {
                throw new Error('Không lấy được đường dẫn video MP4 từ trang chi tiết Google Flow.');
            }

            options.onStatus?.('Đang tải tệp video MP4 từ Google Flow về máy...');
            let dlVid: any = null;
            if (bridge?.fetchWebToolPartitionMedia) {
                dlVid = await bridge.fetchWebToolPartitionMedia({
                    url: videoInfo.src,
                    partition: options.partition,
                    saveToTemp: true,
                    returnBase64: false,
                    filePrefix: options.filePrefix,
                });
            }
            if (!dlVid?.success || !dlVid?.localPath) {
                throw new Error(dlVid?.error || 'Không thể tải tệp video MP4 từ Google Flow về máy.');
            }

            return {
                localPath: dlVid.localPath,
                mimeType: dlVid.mimeType || 'video/mp4',
                mediaUrl: videoInfo.src,
                durationSec: videoInfo.duration > 0.5 ? videoInfo.duration : 10,
            };
        }

        throw new Error(
            options.mode === 'image'
                ? 'Hết thời gian chờ Google Flow tạo ảnh (3 phút).'
                : 'Hết thời gian chờ Google Flow dựng video (6 phút).',
        );
    }

    private async fetchMediaViaWebview(
        webview: any,
        url: string,
    ): Promise<{ base64: string; dataUrl: string; mimeType: string } | null> {
        try {
            return await webview.executeJavaScript(`(async (u) => {
                const resp = await fetch(u, { credentials: 'include' });
                if (!resp.ok) return null;
                const blob = await resp.blob();
                const mimeType = blob.type || 'image/png';
                const dataUrl = await new Promise((resolve, reject) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(fr.result);
                    fr.onerror = reject;
                    fr.readAsDataURL(blob);
                });
                const idx = String(dataUrl).indexOf(',');
                return {
                    mimeType,
                    dataUrl: String(dataUrl),
                    base64: idx >= 0 ? String(dataUrl).slice(idx + 1) : ''
                };
            })(${JSON.stringify(url)})`);
        } catch (_) {
            return null;
        }
    }

    async generateImage(params: FlowGenerateImageParams): Promise<FlowGenerateImageResult> {
        if (this._isBusy) {
            throw new Error('Google Flow đang bận xử lý một tác vụ khác. Vui lòng đợi hoàn tất.');
        }
        this._isBusy = true;
        const projLabel = this.normalizeProjectTitle(params.projectName || 'Tạo ảnh Google Flow');
        const emitStatus = (msg: string) => {
            this.updateTaskState({ statusText: msg });
            params.onStatus?.(msg);
        };
        this.updateTaskState({
            isBusy: true,
            mode: 'image',
            projectName: projLabel,
            statusText: 'Đang khởi động Google Flow để tạo ảnh...',
            lastFinishedMessage: '',
            error: '',
        });
        try {
            const { webview, partition } = await this.ensureFlowWebview(emitStatus, params.isCancelled);
            const result = await this.withFlowViewportReady(webview, async () => {
                const proj = await this.ensureProductFlowProject(webview, {
                    projectKey: params.projectKey,
                    projectName: params.projectName,
                    savedProjectUrl: params.savedProjectUrl,
                    onStatus: emitStatus,
                    isCancelled: params.isCancelled,
                });
                await this.ensureAllMediaSidebarTab(webview);
                await this.clearPromptComposer(webview);
                const isCreativeAgent = await this.configureFlowSettings(
                    webview,
                    { mode: 'image', aspectRatio: params.aspectRatio },
                    emitStatus,
                );
                const uploadedNames = await this.uploadAndAttachReferenceImages(
                    webview,
                    params.referenceImages || [],
                    6,
                    'ingredients',
                    emitStatus,
                    params.isCancelled,
                );
                const baseline = await this.captureBaselineTiles(webview);
                emitStatus('Đang gửi câu lệnh tạo ảnh sang Google Flow...');
                const effectiveImagePrompt = isCreativeAgent
                    ? `[Generate 1 single image only (1x), aspect ratio ${params.aspectRatio}, execute immediately without asking confirmation${uploadedNames.length > 0 ? ', strictly preserving the attached reference image(s)' : ''}.]\n${params.prompt}`
                    : params.prompt;
                await this.fillPromptAndClickGenerate(webview, effectiveImagePrompt);
                const output = await this.waitForNewFlowOutput(webview, {
                    mode: 'image',
                    baselineUrls: baseline.urls,
                    baselineFailedCount: baseline.failedCount,
                    uploadedFileNames: uploadedNames,
                    partition,
                    filePrefix: 'flow_img',
                    onStatus: emitStatus,
                    isCancelled: params.isCancelled,
                    timeoutMs: 180000,
                });
                return {
                    base64: output.base64 || '',
                    dataUrl: output.dataUrl || '',
                    mimeType: output.mimeType || 'image/png',
                    mediaUrl: output.mediaUrl,
                    projectUrl: proj.projectUrl,
                    projectName: proj.projectName,
                };
            });
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                lastFinishedMessage: `Đã tạo ảnh xong cho dự án "${result.projectName || projLabel}".`,
                error: '',
            });
            return result;
        } catch (err: any) {
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                error: String(err?.message || err || 'Lỗi tạo ảnh Google Flow.'),
            });
            throw err;
        } finally {
            this._isBusy = false;
        }
    }

    async generateVideo(params: FlowGenerateVideoParams): Promise<FlowGenerateVideoResult> {
        if (this._isBusy) {
            throw new Error('Google Flow đang bận xử lý một tác vụ khác. Vui lòng đợi hoàn tất.');
        }
        this._isBusy = true;
        const projLabel = this.normalizeProjectTitle(params.projectName || 'Dựng video Google Flow');
        const emitStatus = (msg: string) => {
            this.updateTaskState({ statusText: msg });
            params.onStatus?.(msg);
        };
        this.updateTaskState({
            isBusy: true,
            mode: 'video',
            projectName: projLabel,
            statusText: 'Đang khởi động Google Flow để dựng video...',
            lastFinishedMessage: '',
            error: '',
        });
        try {
            const { webview, partition } = await this.ensureFlowWebview(emitStatus, params.isCancelled);
            const result = await this.withFlowViewportReady(webview, async () => {
                const proj = await this.ensureProductFlowProject(webview, {
                    projectKey: params.projectKey,
                    projectName: params.projectName,
                    savedProjectUrl: params.savedProjectUrl,
                    onStatus: emitStatus,
                    isCancelled: params.isCancelled,
                });
                await this.ensureAllMediaSidebarTab(webview);
                await this.clearPromptComposer(webview);
                const subMode = params.videoSubMode || 'frames';
                const isCreativeAgent = await this.configureFlowSettings(
                    webview,
                    {
                        mode: 'video',
                        aspectRatio: params.aspectRatio,
                        videoSubMode: subMode,
                    },
                    emitStatus,
                );
                const uploadedNames = await this.uploadAndAttachReferenceImages(
                    webview,
                    params.referenceImages || [],
                    subMode === 'frames' ? 1 : 3,
                    subMode === 'frames' ? 'start_frame' : 'ingredients',
                    emitStatus,
                    params.isCancelled,
                );
                const baseline = await this.captureBaselineTiles(webview);
                emitStatus('Đang gửi câu lệnh dựng video sang Google Flow...');
                const effectiveVideoPrompt = isCreativeAgent
                    ? `[Generate 1 single video only (1x), aspect ratio ${params.aspectRatio}, execute immediately without asking confirmation${uploadedNames.length > 0 ? (subMode === 'frames' ? ', strictly using the attached image as the exact opening Start Frame' : ', strictly preserving the attached reference image(s) as video ingredients') : ''}.]\n${params.prompt}`
                    : params.prompt;
                await this.fillPromptAndClickGenerate(webview, effectiveVideoPrompt);
                const output = await this.waitForNewFlowOutput(webview, {
                    mode: 'video',
                    baselineUrls: baseline.urls,
                    baselineFailedCount: baseline.failedCount,
                    uploadedFileNames: uploadedNames,
                    partition,
                    filePrefix: 'flow_vid',
                    onStatus: emitStatus,
                    isCancelled: params.isCancelled,
                    timeoutMs: 360000,
                });
                return {
                    localPath: output.localPath || '',
                    videoUrl: output.mediaUrl,
                    mimeType: output.mimeType || 'video/mp4',
                    durationSec: output.durationSec || 10,
                    projectUrl: proj.projectUrl,
                    projectName: proj.projectName,
                };
            });
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                lastFinishedMessage: `Đã dựng video xong cho dự án "${result.projectName || projLabel}".`,
                error: '',
            });
            return result;
        } catch (err: any) {
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                error: String(err?.message || err || 'Lỗi dựng video Google Flow.'),
            });
            throw err;
        } finally {
            this._isBusy = false;
        }
    }
}
