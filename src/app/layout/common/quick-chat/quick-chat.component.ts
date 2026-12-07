import {
    AfterViewInit,
    Component,
    ElementRef,
    HostBinding,
    HostListener,
    Inject,
    NgZone,
    OnDestroy,
    OnInit,
    Renderer2,
    ViewEncapsulation,
    ViewChild,
    ChangeDetectorRef,
    DOCUMENT,
    ChangeDetectionStrategy,
} from '@angular/core';

import { ScrollStrategy, ScrollStrategyOptions } from '@angular/cdk/overlay';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserSettingsService, getSettings, saveSettingsPartial } from 'app/_services/user-settings.service';
import { UserService } from 'app/core/user/user.service';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';

import { AddToolDialog } from './add-tool-dialog.component';
import { SHOPEE_OFFER_HOOK_SCRIPT } from 'app/_services/shopee-offers.service';

export interface ToolItem {
    id: string;
    name: string;
    url: string;
    icon?: string;
}

export const TELEGRAM_SUPPORT_TOOL: ToolItem = {
    id: 'telegram-support',
    name: 'Hỗ trợ Telegram',
    url: 'https://web.telegram.org/k/#@AITypeSupport_bot',
};

export const DEFAULT_WEB_TOOLS: ToolItem[] = [
    TELEGRAM_SUPPORT_TOOL,
    {
        id: '1',
        name: 'Gemini',
        url: 'https://gemini.google.com/app?hl=vi',
    },
    { id: '3', name: 'Facebook', url: 'https://facebook.com' },
    { id: '4', name: 'Tiktok', url: 'https://www.tiktok.com' },
    { id: '5', name: 'Instagram', url: 'https://instagram.com' },
    { id: '6', name: 'X', url: 'https://x.com' },
];

@Component({
    selector: 'quick-chat',
    templateUrl: './quick-chat.component.html',
    styleUrls: ['./quick-chat.component.scss'],
    encapsulation: ViewEncapsulation.None,
    exportAs: 'quickChat',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class QuickChatComponent implements OnInit, AfterViewInit, OnDestroy {
    tools: ToolItem[] = [];
    selectedTool: ToolItem | null = null;
    opened: boolean = false;

    @ViewChild('addDialogTemplate') addDialogTemplate: any;
    private dialogRef: MatDialogRef<any>;

    // Form data
    newToolName: string = '';
    newToolUrl: string = '';
    newToolIcon: string = '';

    isZaloRunningBackground: boolean = false;
    private _intervalId: any;
    private _openWebToolListener: (e: any) => void;

    private _mutationObserver: MutationObserver;
    private _scrollStrategy: ScrollStrategy =
        this._scrollStrategyOptions.block();
    private _overlay: HTMLElement;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        @Inject(DOCUMENT) private _document: Document,
        private _elementRef: ElementRef,
        private _renderer2: Renderer2,
        private _ngZone: NgZone,
        private _scrollStrategyOptions: ScrollStrategyOptions,
        private multiAccountService: MultiAccountService,
        private _userSettingsService: UserSettingsService,
        private _userService: UserService,
        private _matDialog: MatDialog,
        private cd: ChangeDetectorRef,
    ) {}

    @HostBinding('class') get classList(): any {
        return {
            'quick-chat-opened': this.opened,
        };
    }

    ngOnInit(): void {
        this.loadTools();

        if (this.multiAccountService.isReady) {
            this.multiAccountService.isReady.then(() => {
                this.loadTools();
            });
        }

        // Đồng bộ trực tiếp danh sách Web Tools từ settings trên Server API
        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((settings: any) => {
                if (Array.isArray(settings?.tools_urls) && settings.tools_urls.length > 0) {
                    const cleaned = settings.tools_urls
                        .filter((t: any) => t && t.name !== 'Google Labs')
                        .map((t: any) => ({ ...t }));
                    const ensured = this.ensureDefaultTelegramTool(cleaned);
                    this.tools = ensured.list;
                    this.multiAccountService.setItem('tools_urls', ensured.list);
                    this.cd.detectChanges();
                } else if (settings && Object.keys(settings).length > 0 && !Array.isArray(settings.tools_urls)) {
                    // Nếu tài khoản trên server chưa có tools_urls nhưng máy đang có danh sách riêng -> đẩy lên server luôn
                    if (this.tools && this.tools.length > 0) {
                        this.persistTools();
                    }
                }
            });

        this._ngZone.runOutsideAngular(() => {
            this.checkZaloStatus();

            // Định kỳ kiểm tra trạng thái Zalo ở ngoài NgZone để tránh kích hoạt Change Detection toàn cục liên tục
            this._intervalId = setInterval(() => {
                this.checkZaloStatus();
            }, 15000);
        });
    }

    async checkZaloStatus() {
        let nextStatus = this.isZaloRunningBackground;
        if (
            (window as any).electronAPI &&
            (window as any).electronAPI.getPluginsStatus
        ) {
            try {
                const list = await (
                    window as any
                ).electronAPI.getPluginsStatus();
                const zalo = list.find((p: any) => p.id === 'zalo_reply');
                nextStatus = zalo
                    ? !!(zalo.installed && zalo.enabled)
                    : false;
            } catch (e) {
                nextStatus = false;
            }
        } else {
            // Chạy trên browser dev mode thì hiển thị mặc định
            nextStatus = true;
        }
        if (nextStatus !== this.isZaloRunningBackground) {
            this._ngZone.run(() => {
                this.isZaloRunningBackground = nextStatus;
                this.cd.detectChanges();
            });
        }
    }

    isZaloTool(tool: ToolItem): boolean {
        return tool && tool.url && tool.url.includes('zalo.me');
    }

    private getCurrentUsername(): string | undefined {
        return (
            this._userService.user?.name ||
            this.multiAccountService.getItem('username') ||
            localStorage.getItem('username') ||
            undefined
        );
    }

    private persistTools(): void {
        const cloned = (this.tools || []).map((t) => ({ ...t }));
        this.multiAccountService.setItem('tools_urls', cloned);
        saveSettingsPartial({ tools_urls: cloned }, this.getCurrentUsername());
    }

    private ensureDefaultTelegramTool(list: ToolItem[]): { list: ToolItem[]; changed: boolean } {
        const cloned = (list || []).map((t) => ({ ...t }));
        let changed = false;

        const existingIdx = cloned.findIndex((t) => {
            const name = String(t?.name || '').trim().toLowerCase();
            const url = String(t?.url || '').trim().toLowerCase();
            return (
                t?.id === TELEGRAM_SUPPORT_TOOL.id ||
                name === TELEGRAM_SUPPORT_TOOL.name.toLowerCase() ||
                url.includes('aitypesupport_bot')
            );
        });

        if (existingIdx === -1) {
            cloned.unshift({ ...TELEGRAM_SUPPORT_TOOL });
            changed = true;
        } else if (/^https?:\/\/t\.me\/aitypesupport_bot\/?$/i.test(String(cloned[existingIdx].url || '').trim())) {
            cloned[existingIdx].url = TELEGRAM_SUPPORT_TOOL.url;
            changed = true;
        }

        return { list: cloned, changed };
    }

    loadTools(): void {
        const serverSettings = getSettings();
        let savedTools =
            Array.isArray(serverSettings?.tools_urls) && serverSettings.tools_urls.length > 0
                ? serverSettings.tools_urls
                : this.multiAccountService.getItem('tools_urls');

        // Remove Google Labs from existing cached tools
        if (Array.isArray(savedTools) && savedTools.length > 0) {
            const hasLabs = savedTools.find(
                (t: any) => t.name === 'Google Labs',
            );
            if (hasLabs) {
                savedTools = savedTools.filter(
                    (t: any) => t.name !== 'Google Labs',
                );
                this.multiAccountService.setItem('tools_urls', savedTools);
            }
        }
        if (!Array.isArray(savedTools) || savedTools.length === 0) {
            savedTools = DEFAULT_WEB_TOOLS.map((t) => ({ ...t }));
            this.multiAccountService.setItem('tools_urls', savedTools);
        } else {
            const ensured = this.ensureDefaultTelegramTool(savedTools);
            savedTools = ensured.list;
            if (ensured.changed) {
                this.multiAccountService.setItem('tools_urls', savedTools);
            }
        }
        this.tools = savedTools.map((t: any) => ({ ...t }));
    }

    onNewIconSelected(event: any): void {
        const file = event.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (e: any) => {
                this.newToolIcon = e.target.result;
                this.cd.detectChanges();
            };
            reader.readAsDataURL(file);
        }
    }

    onEditIconSelected(event: any, tool: ToolItem): void {
        const file = event.target.files?.[0];
        if (file && tool) {
            const reader = new FileReader();
            reader.onload = (e: any) => {
                tool.icon = e.target.result;
                this.persistTools();
                this.cd.detectChanges();
            };
            reader.readAsDataURL(file);
        }
    }

    saveTool(): void {
        if (!this.newToolName || !this.newToolUrl) return;

        const newTool: ToolItem = {
            id: Date.now().toString(),
            name: this.newToolName,
            url: this.newToolUrl,
            icon: this.newToolIcon || '',
        };

        this.tools.push(newTool);
        this.persistTools();

        // Reset form
        this.newToolName = '';
        this.newToolUrl = '';
        this.newToolIcon = '';
        if (this.dialogRef) {
            this.dialogRef.close();
        }
    }

    openAddDialog(): void {
        const dialogRef = this._matDialog.open(AddToolDialog, {
            width: '450px',
            disableClose: false,
        });

        dialogRef.afterClosed().subscribe((res: any) => {
            if (res && res.name && res.url) {
                const newTool: ToolItem = {
                    id: Date.now().toString(),
                    name: res.name,
                    url: res.url,
                    icon: res.icon || '',
                };

                this.tools.push(newTool);
                this.persistTools();
                this.cd.detectChanges();
            }
        });
    }

    removeTool(id: string): void {
        this.tools = this.tools.filter((t) => t.id !== id);
        this.persistTools();
        if (this.selectedTool && this.selectedTool.id === id) {
            this.selectedTool = null;
        }

        // Remove the associated webview from DOM if it exists
        const container = document.getElementById('webview-container-div');
        if (container) {
            const webview = container.querySelector(
                `webview[data-tool-id="${id}"]`,
            );
            if (webview) {
                container.removeChild(webview);
            }
        }
    }

    drop(event: CdkDragDrop<ToolItem[]>) {
        moveItemInArray(this.tools, event.previousIndex, event.currentIndex);
        this.persistTools();
    }

    openTool(tool: ToolItem): void {
        this.selectedTool = tool;
        const container = document.getElementById('webview-container-div');
        if (container) {
            // Find all webviews
            const webviews = container.querySelectorAll('webview');
            // Hide all webviews
            webviews.forEach((wv: any) => {
                wv.style.display = 'none';
            });

            // Check if webview for this tool exists
            let webview = container.querySelector(
                `webview[data-tool-id="${tool.id}"]`,
            ) as any;
            if (webview) {
                // Show it
                webview.style.display = 'flex';
            } else {
                // Create it
                webview = document.createElement('webview');
                webview.setAttribute('data-tool-id', tool.id);
                // Share the same persist partition so logins carry over if applicable
                webview.setAttribute('partition', 'persist:gemini-webview');
                webview.setAttribute('src', tool.url);
                webview.setAttribute('allowpopups', 'true');
                webview.setAttribute('plugins', 'true');
                webview.setAttribute(
                    'webpreferences',
                    'plugins=yes, autoplayPolicy=no-user-gesture-required',
                );
                webview.setAttribute(
                    'allow',
                    'encrypted-media; autoplay; fullscreen; picture-in-picture; clipboard-read; clipboard-write; microphone; camera; geolocation; midi',
                );
                webview.style.width = '100%';
                webview.style.height = '100%';
                webview.style.border = 'none';
                webview.style.display = 'flex';
                webview.style.flex = '1';
                webview.style.opacity = '0';
                webview.style.transition = 'opacity 0.2s ease-in-out';

                // Fallback hiển thị sau 1s nếu dom-ready quá lâu
                setTimeout(() => {
                    webview.style.opacity = '1';
                }, 1000);

                webview.addEventListener('dom-ready', () => {
                    const scrollbarCSS = `
                        ::-webkit-scrollbar { width: 4px; height: 4px; }
                        ::-webkit-scrollbar-track { background: transparent; }
                        ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); border-radius: 10px; }
                        ::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.4); }
                    `;
                    try {
                        (webview as any).insertCSS(scrollbarCSS);
                    } catch (e) {}

                    // Hiện webview sau khi đã tiêm CSS
                    setTimeout(() => {
                        webview.style.opacity = '1';
                    }, 50);

                    // Cài đặt hook ghi nhận sản phẩm offer khi truy cập Shopee Affiliate
                    try {
                        const curUrl = typeof webview.getURL === 'function' ? webview.getURL() : (tool.url || '');
                        if (curUrl && curUrl.toLowerCase().includes('affiliate.shopee.vn')) {
                            webview.executeJavaScript(SHOPEE_OFFER_HOOK_SCRIPT).catch(() => {});
                        }
                        window.dispatchEvent(
                            new CustomEvent('webview-url-changed', {
                                detail: { url: curUrl, toolId: tool.id },
                            }),
                        );
                    } catch (e) {}
                });

                const notifyUrlChange = (e: any) => {
                    const nextUrl = e?.url || (typeof webview.getURL === 'function' ? webview.getURL() : '');
                    if (nextUrl && nextUrl.toLowerCase().includes('affiliate.shopee.vn')) {
                        try {
                            webview.executeJavaScript(SHOPEE_OFFER_HOOK_SCRIPT).catch(() => {});
                        } catch (_) {}
                    }
                    window.dispatchEvent(
                        new CustomEvent('webview-url-changed', {
                            detail: { url: nextUrl, toolId: tool.id },
                        }),
                    );
                };
                webview.addEventListener('did-navigate', notifyUrlChange);
                webview.addEventListener('did-navigate-in-page', notifyUrlChange);

                container.appendChild(webview);
            }
        }

        // Cập nhật isWebviewVisible (phát sự kiện toggle)
        window.dispatchEvent(
            new CustomEvent('toggle-gemini', {
                detail: {
                    forceOpen: true,
                    title: tool.name,
                    url: tool.url,
                },
            }),
        );
        // Đóng panel sau khi chọn
        this.close();
    }

    // Xoá toàn bộ cookie và làm mới webview
    async clearWebviewCookie() {
        try {
            const electron = (window as any).electron;

            // Chỉ clear phần auth của Puppeteer, không clear cookie toàn app
            if (electron?.clearWebviewAuth) {
                await electron.clearWebviewAuth();
            }

            // Clear trên webview DOM
            const container = document.getElementById('webview-container-div');
            if (container) {
                // Find the currently visible webview
                const activeWebview =
                    (Array.from(container.querySelectorAll('webview')).find(
                        (wv: any) => wv.style.display !== 'none',
                    ) as any) || (container.querySelector('webview') as any);

                if (activeWebview && activeWebview.clearData) {
                    await activeWebview.clearData({
                        dataTypes: [
                            'cookies',
                            'storages',
                            'caches',
                            'serviceworkers',
                        ],
                    });
                    console.log('Webview data cleared.');
                }

                // Tải lại các webview
                const webviews = container.querySelectorAll('webview');
                webviews.forEach((wv: any) => {
                    if (wv.reload) {
                        wv.reload();
                    }
                });
            }
        } catch (err) {
            console.error('Lỗi xoá toàn bộ cookie:', err);
        }
    }

    // Mở trang đăng nhập Google bằng trình duyệt Chrome thật và tự động đồng bộ Cookie
    async openLoginBrowser() {
        const electron = (window as any).electron;
        const container = document.getElementById('webview-container-div');

        if (electron?.googleStealthLogin) {
            await electron.googleStealthLogin(
                'https://accounts.google.com/ServiceLogin?hl=vi&continue=https%3A%2F%2Fmyaccount.google.com%2F',
            );
            if (container) {
                const webviews = container.querySelectorAll('webview');
                webviews.forEach((wv: any) => {
                    try {
                        if (wv.reloadIgnoringCache) {
                            wv.reloadIgnoringCache();
                        } else if (wv.reload) {
                            wv.reload();
                        }
                    } catch (e) {}
                });
            }
            return;
        }

        if (container) {
            const activeWebview =
                (Array.from(container.querySelectorAll('webview')).find(
                    (wv: any) => wv.style.display !== 'none',
                ) as any) || (container.querySelector('webview') as any);
            if (activeWebview && activeWebview.executeJavaScript) {
                activeWebview.executeJavaScript(
                    "window.location.href = 'https://gemini.google.com/trigger-stealth-login';",
                );
            }
        }
    }

    getFavicon(tool: ToolItem | string): string {
        if (typeof tool === 'object' && tool) {
            if (tool.icon && tool.icon.trim()) {
                return tool.icon;
            }
            return this.getFavicon(tool.url);
        }
        try {
            const domain = new URL(tool as string).hostname;
            return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
        } catch (e) {
            return './assets/images/logo/favicon.svg';
        }
    }

    @HostListener('window:open-web-tool', ['$event'])
    onOpenWebTool(event: CustomEvent): void {
        const detail = event.detail || {};
        const url = detail.url;
        const toolId = detail.id;
        let tool: ToolItem = null;

        if (url) {
            const toolName = detail.name || 'Figma Make';
            const cleanUrl = url.trim();

            // Tìm tool theo tên dự án chuẩn
            tool = this.tools.find((t) => {
                if (!t) return false;
                if (
                    t.name &&
                    t.name.trim().toLowerCase() ===
                        toolName.trim().toLowerCase()
                )
                    return true;
                if (t.url && t.url.trim() === cleanUrl) return true;
                return false;
            });

            if (!tool) {
                tool = {
                    id: Date.now().toString(),
                    name: toolName,
                    url: cleanUrl,
                };
                this.tools.unshift(tool);
            } else {
                tool.url = cleanUrl;
                tool.name = toolName;

                // Cập nhật thẻ webview luôn nếu nó đã được render
                const container = document.getElementById(
                    'webview-container-div',
                );
                if (container) {
                    const webview = container.querySelector(
                        `webview[data-tool-id="${tool.id}"]`,
                    ) as any;
                    if (webview) {
                        let currentLoadedUrl = '';
                        try {
                            currentLoadedUrl =
                                (typeof webview.getURL === 'function' ? webview.getURL() : '') ||
                                webview.getAttribute('src') ||
                                '';
                        } catch (_) {}
                        const normCur = currentLoadedUrl.replace(/\/+$/, '');
                        const normNext = cleanUrl.replace(/\/+$/, '');
                        if (normCur !== normNext) {
                            webview.setAttribute('src', cleanUrl);
                        }
                    }
                }
            }
        } else if (toolId) {
            tool = this.tools.find(
                (t) => t.id === toolId || t.url.includes(toolId),
            );
        }

        if (tool) {
            this.persistTools();
            this.open();
            this.openTool(tool);
        }
    }

    ngAfterViewInit(): void {
        this._mutationObserver = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                const mutationTarget = mutation.target as HTMLElement;
                if (mutation.attributeName === 'class') {
                    if (
                        mutationTarget.classList.contains(
                            'cdk-global-scrollblock',
                        )
                    ) {
                        const top = parseInt(mutationTarget.style.top, 10);
                        this._renderer2.setStyle(
                            this._elementRef.nativeElement,
                            'margin-top',
                            `${Math.abs(top)}px`,
                        );
                    } else {
                        this._renderer2.setStyle(
                            this._elementRef.nativeElement,
                            'margin-top',
                            null,
                        );
                    }
                }
            });
        });
        this._mutationObserver.observe(this._document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });
    }

    ngOnDestroy(): void {
        if (this._intervalId) {
            clearInterval(this._intervalId);
        }
        if (this._openWebToolListener) {
            (window as any).removeEventListener(
                'open-web-tool',
                this._openWebToolListener,
            );
        }
        this._mutationObserver.disconnect();
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    open(): void {
        if (this.opened) return;
        this._toggleOpened(true);
    }

    close(): void {
        if (!this.opened) return;
        this._toggleOpened(false);
    }

    toggle(): void {
        if (this.opened) this.close();
        else this.open();
    }

    trackByFn(index: number, item: any): any {
        return item.id || index;
    }

    private _showOverlay(): void {
        this._hideOverlay();
        this._overlay = this._renderer2.createElement('div');
        if (!this._overlay) return;

        this._overlay.classList.add('quick-chat-overlay');
        this._renderer2.appendChild(
            this._elementRef.nativeElement.parentElement,
            this._overlay,
        );
        this._scrollStrategy.enable();

        this._overlay.addEventListener('click', () => {
            this.close();
        });
    }

    private _hideOverlay(): void {
        if (this._overlay) {
            this._overlay.parentNode.removeChild(this._overlay);
            this._overlay = null;
        }
        this._scrollStrategy.disable();
    }

    private _toggleOpened(open: boolean): void {
        this.opened = open;
        if (open) this._showOverlay();
        else this._hideOverlay();
        this.cd.markForCheck();
        this.cd.detectChanges();
    }
}
