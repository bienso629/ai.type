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
import {
    ImportChromeAppsDialog,
    ScannedChromeApp,
} from './import-chrome-apps-dialog.component';
import { WebToolSessionDialog } from './web-tool-session-dialog.component';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
    SHOPEE_OFFER_HOOK_SCRIPT,
    ShopeeOffersService,
    ShopeeOfferSyncState,
} from 'app/_services/shopee-offers.service';
import {
    LazadaOffersService,
    LazadaOfferSyncState,
} from 'app/_services/lazada-offers.service';
import {
    GoogleFlowWebToolsService,
    FlowBackgroundTaskState,
} from 'app/_services/google-flow-webtools.service';
import {
    AppUpdateService,
    AppUpdateState,
} from 'app/_services/app-update.service';
import {
    LivestreamWatchService,
    LivestreamWatchState,
} from 'app/_services/livestream-watch.service';

export interface OpenWebviewInfo {
    toolId: string;
    name: string;
    url: string;
    favicon: string;
    isVisible: boolean;
    busyLabel: string;
    tool?: ToolItem;
}

export interface ChromeAppMetadata {
    appId?: string;
    browserId?: string;
    browserName?: string;
    profileDirectory: string;
    profileName?: string;
    profileEmail?: string;
    userDataDir?: string;
    executablePath?: string;
    shortcutPath?: string;
    hasOsIntegration?: boolean;
}

export interface ToolItem {
    id: string;
    name: string;
    url: string;
    icon?: string;
    partition?: string;
    launchMode?: 'webview' | 'chrome-app';
    chromeApp?: ChromeAppMetadata;
}

export const TYPE_FORUM_TOOL: ToolItem = {
    id: 'type-forum',
    name: 'Diễn đàn',
    url: 'https://type.vn',
};

export const TELEGRAM_SUPPORT_TOOL: ToolItem = {
    id: 'telegram-support',
    name: 'Hỗ trợ Telegram',
    url: 'https://web.telegram.org/k/#@AITypeSupport_bot',
};

export const GOOGLE_FLOW_ICON_URL =
    'https://www.gstatic.com/aitestkitchen/website/flow/favicon/flow_icon_192.png';

export const GOOGLE_FLOW_TOOL: ToolItem = {
    id: 'flow.google.com',
    name: 'Google Flow',
    url: 'https://flow.google.com/',
    icon: GOOGLE_FLOW_ICON_URL,
};

export const DEFAULT_WEB_TOOLS: ToolItem[] = [
    TYPE_FORUM_TOOL,
    TELEGRAM_SUPPORT_TOOL,
    {
        id: '1',
        name: 'Gemini',
        url: 'https://gemini.google.com/app?hl=vi',
    },
    GOOGLE_FLOW_TOOL,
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
    activeTab: 'tools' | 'tasks' = 'tools';

    shopeeSyncState: ShopeeOfferSyncState | null = null;
    lazadaSyncState: LazadaOfferSyncState | null = null;
    flowTaskState: FlowBackgroundTaskState | null = null;
    appUpdateState: AppUpdateState | null = null;
    livestreamWatchState: LivestreamWatchState | null = null;
    openWebviews: OpenWebviewInfo[] = [];

    @ViewChild('addDialogTemplate') addDialogTemplate: any;
    private dialogRef: MatDialogRef<any>;

    // Form data
    newToolName: string = '';
    newToolUrl: string = '';
    newToolIcon: string = '';

    isZaloRunningBackground: boolean = false;
    private _intervalId: any;
    private _tasksRefreshTimer: any;
    private _lastOpenWebviewsSig: string = '';
    private _openWebToolListener: (e: any) => void;
    private _unsubSessionImported: (() => void) | null = null;
    private _partitionUaCache: Record<string, string> = {};
    private _lastSessionReloadAt: Record<string, number> = {};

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
        private _toastr: ToastrService,
        private _router: Router,
        private _shopeeOffersService: ShopeeOffersService,
        private _lazadaOffersService: LazadaOffersService,
        private _googleFlowService: GoogleFlowWebToolsService,
        private _appUpdateService: AppUpdateService,
        private _livestreamWatchService: LivestreamWatchService,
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
                    const ensured = this.ensureDefaultWebTools(cleaned);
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

        this._shopeeOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.shopeeSyncState = st;
                    if (this.opened && this.activeTab === 'tasks') {
                        this.refreshOpenWebviews(false);
                    }
                    this.cd.markForCheck();
                    this.cd.detectChanges();
                });
            });

        this._lazadaOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.lazadaSyncState = st;
                    if (this.opened && this.activeTab === 'tasks') {
                        this.refreshOpenWebviews(false);
                    }
                    this.cd.markForCheck();
                    this.cd.detectChanges();
                });
            });

        this._googleFlowService.taskState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.flowTaskState = st;
                    if (this.opened && this.activeTab === 'tasks') {
                        this.refreshOpenWebviews(false);
                    }
                    this.cd.markForCheck();
                    this.cd.detectChanges();
                });
            });

        this._appUpdateService.state$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.appUpdateState = st;
                    this.cd.markForCheck();
                    this.cd.detectChanges();
                });
            });

        this._livestreamWatchService.state$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.livestreamWatchState = st;
                    this.cd.markForCheck();
                    this.cd.detectChanges();
                });
            });

        this._ngZone.runOutsideAngular(() => {
            this.checkZaloStatus();

            // Định kỳ kiểm tra trạng thái Zalo ở ngoài NgZone để tránh kích hoạt Change Detection toàn cục liên tục
            this._intervalId = setInterval(() => {
                this.checkZaloStatus();
            }, 15000);

            this._tasksRefreshTimer = setInterval(() => {
                if (this.opened && this.activeTab === 'tasks') {
                    const changed = this.refreshOpenWebviews(true);
                    if (changed) {
                        this._ngZone.run(() => {
                            this.cd.markForCheck();
                            this.cd.detectChanges();
                        });
                    }
                }
            }, 2000);
        });

        this.syncToolRegistryToMain();
        const bridge = (window as any).electron || (window as any).electronAPI;
        if (bridge?.onWebToolSessionImported) {
            this._unsubSessionImported = bridge.onWebToolSessionImported((evt: any) => {
                this._ngZone.run(() => {
                    this.handleIncomingSyncedSession(evt);
                });
            });
        }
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
        const cloned = (this.tools || []).map((t) => ({
            ...t,
            ...(t.chromeApp ? { chromeApp: { ...t.chromeApp } } : {}),
        }));
        this.multiAccountService.setItem('tools_urls', cloned);
        saveSettingsPartial({ tools_urls: cloned }, this.getCurrentUsername());
        this.syncToolRegistryToMain();
    }

    private syncToolRegistryToMain(): void {
        const bridge = (window as any).electron || (window as any).electronAPI;
        if (!bridge?.syncWebToolsRegistry) return;
        const registry = (this.tools || []).map((t) => ({
            id: t.id,
            name: t.name,
            url: t.url,
            partition: this.getToolPartition(t),
        }));
        bridge.syncWebToolsRegistry(registry).catch(() => {});
    }

    private buildChromeProfilePartition(browserId?: string, profileDirectory?: string): string {
        const cleanSlug = (val: string) =>
            String(val || '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '') || 'default';
        return `persist:webtool-chrome-${cleanSlug(browserId || 'chrome')}-${cleanSlug(profileDirectory || 'default')}`;
    }

    getToolPartition(tool: ToolItem | null | undefined): string {
        if (!tool) return 'persist:gemini-webview';
        if (tool.partition && tool.partition.startsWith('persist:')) {
            return tool.partition;
        }
        if (tool.chromeApp?.profileDirectory) {
            return this.buildChromeProfilePartition(
                tool.chromeApp.browserId,
                tool.chromeApp.profileDirectory,
            );
        }
        return 'persist:gemini-webview';
    }

    getPartitionLabel(tool: ToolItem): string {
        if (tool?.chromeApp) {
            return this.getChromeProfileBadge(tool);
        }
        return 'Web Tools mặc định (dùng chung)';
    }

    private normalizeWebToolTargetUrl(rawUrl: string): string {
        const str = String(rawUrl || '').trim();
        if (!str) return '';
        try {
            const u = new URL(str);
            const host = u.hostname.toLowerCase();
            if (host === 'flow.google.com' && (u.pathname === '/about' || u.pathname.startsWith('/about/'))) {
                return 'https://flow.google.com/';
            }
        } catch (_) {}
        return str;
    }

    private isAuthOrLandingUrl(rawUrl: string): boolean {
        const u = String(rawUrl || '').trim().toLowerCase();
        if (!u || u === 'about:blank') return true;
        return (
            u.includes('accounts.google.com') ||
            u.includes('servicelogin') ||
            u.includes('/v3/signin') ||
            u.includes('/signin') ||
            u.includes('/login') ||
            u.includes('/oauth') ||
            u.includes('/challenge/') ||
            /^https?:\/\/flow\.google\.com\/about([/?#]|$)/i.test(u)
        );
    }

    private _getDismissedDefaultsStorageKey(): string {
        const u = (this.getCurrentUsername() || 'default').trim().toLowerCase();
        return `ai_type_dismissed_default_webtools_${u}`;
    }

    private _getDismissedDefaultIds(): Set<string> {
        try {
            const raw = localStorage.getItem(this._getDismissedDefaultsStorageKey());
            if (!raw) return new Set();
            const parsed = JSON.parse(raw);
            return new Set(Array.isArray(parsed) ? parsed.map((x) => String(x)) : []);
        } catch (_) {
            return new Set();
        }
    }

    private _markDefaultToolDismissed(defaultId: string): void {
        try {
            const set = this._getDismissedDefaultIds();
            set.add(defaultId);
            localStorage.setItem(
                this._getDismissedDefaultsStorageKey(),
                JSON.stringify(Array.from(set)),
            );
        } catch (_) {}
    }

    private _unmarkDefaultToolDismissed(defaultId: string): void {
        try {
            const set = this._getDismissedDefaultIds();
            if (set.delete(defaultId)) {
                localStorage.setItem(
                    this._getDismissedDefaultsStorageKey(),
                    JSON.stringify(Array.from(set)),
                );
            }
        } catch (_) {}
    }

    private _isFlowTool(tool: ToolItem | null | undefined): boolean {
        if (!tool) return false;
        if (tool.id === GOOGLE_FLOW_TOOL.id) return true;
        const rawUrl = String(tool.url || '').trim();
        if (!rawUrl) return false;
        try {
            return new URL(rawUrl).hostname.toLowerCase() === 'flow.google.com';
        } catch (_) {
            return /flow\.google\.com/i.test(rawUrl);
        }
    }

    private ensureDefaultWebTools(list: ToolItem[]): { list: ToolItem[]; changed: boolean } {
        const cloned = (list || []).map((t) => ({ ...t }));
        const dismissed = this._getDismissedDefaultIds();
        let changed = false;

        for (const t of cloned) {
            if (!t?.url) continue;
            const norm = this.normalizeWebToolTargetUrl(t.url);
            if (norm && norm !== t.url) {
                t.url = norm;
                changed = true;
            }
            if (this._isFlowTool(t) && !String(t.icon || '').trim()) {
                t.icon = GOOGLE_FLOW_ICON_URL;
                changed = true;
            }
        }

        const existingTelegramIdx = cloned.findIndex((t) => {
            const name = String(t?.name || '').trim().toLowerCase();
            const url = String(t?.url || '').trim().toLowerCase();
            return (
                t?.id === TELEGRAM_SUPPORT_TOOL.id ||
                name === TELEGRAM_SUPPORT_TOOL.name.toLowerCase() ||
                url.includes('aitypesupport_bot')
            );
        });

        if (existingTelegramIdx === -1 && !dismissed.has(TELEGRAM_SUPPORT_TOOL.id)) {
            cloned.unshift({ ...TELEGRAM_SUPPORT_TOOL });
            changed = true;
        } else if (
            existingTelegramIdx >= 0 &&
            /^https?:\/\/t\.me\/aitypesupport_bot\/?$/i.test(String(cloned[existingTelegramIdx].url || '').trim())
        ) {
            cloned[existingTelegramIdx].url = TELEGRAM_SUPPORT_TOOL.url;
            changed = true;
        }

        const existingForumIdx = cloned.findIndex((t) => {
            if (t?.id === TYPE_FORUM_TOOL.id) return true;
            const rawUrl = String(t?.url || '').trim();
            if (!rawUrl) return false;
            try {
                const host = new URL(rawUrl).hostname.toLowerCase();
                return host === 'type.vn' || host === 'www.type.vn';
            } catch (_) {
                return /^https?:\/\/(www\.)?type\.vn(\/|$)/i.test(rawUrl);
            }
        });

        if (existingForumIdx === -1 && !dismissed.has(TYPE_FORUM_TOOL.id)) {
            cloned.unshift({ ...TYPE_FORUM_TOOL });
            changed = true;
        }

        const existingFlowIdx = cloned.findIndex((t) => this._isFlowTool(t));

        if (existingFlowIdx === -1 && !dismissed.has(GOOGLE_FLOW_TOOL.id)) {
            const geminiIdx = cloned.findIndex((t) => /gemini\.google\.com/i.test(String(t?.url || '')));
            if (geminiIdx >= 0) {
                cloned.splice(geminiIdx + 1, 0, { ...GOOGLE_FLOW_TOOL });
            } else {
                cloned.push({ ...GOOGLE_FLOW_TOOL });
            }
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
            const ensured = this.ensureDefaultWebTools(savedTools);
            savedTools = ensured.list;
            if (ensured.changed) {
                this.multiAccountService.setItem('tools_urls', savedTools);
            }
        }
        this.tools = savedTools.map((t: any) => ({ ...t }));
        this.syncToolRegistryToMain();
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

        if (this._isFlowTool(newTool)) {
            this._unmarkDefaultToolDismissed(GOOGLE_FLOW_TOOL.id);
        }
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
                    url: this.normalizeWebToolTargetUrl(res.url),
                    icon: res.icon || '',
                };

                if (this._isFlowTool(newTool)) {
                    this._unmarkDefaultToolDismissed(GOOGLE_FLOW_TOOL.id);
                    if (!newTool.icon) newTool.icon = GOOGLE_FLOW_ICON_URL;
                }
                this.tools.push(newTool);
                this.persistTools();
                this.cd.detectChanges();
            }
        });
    }

    openImportChromeAppsDialog(): void {
        const dialogRef = this._matDialog.open(ImportChromeAppsDialog, {
            width: '620px',
            maxWidth: '94vw',
            disableClose: false,
            data: { existingTools: this.tools },
        });

        dialogRef.afterClosed().subscribe((chosen: ScannedChromeApp[] | undefined) => {
            if (!Array.isArray(chosen) || chosen.length === 0) return;

            let addedCount = 0;
            let firstAdded: ToolItem | null = null;
            const now = Date.now();
            for (let i = 0; i < chosen.length; i++) {
                const app = chosen[i];
                const dup = this.tools.some(
                    (t) =>
                        t?.chromeApp &&
                        (t.chromeApp.browserId || 'chrome') === (app.browserId || 'chrome') &&
                        (t.chromeApp.profileDirectory || 'Default') === (app.profileDirectory || 'Default') &&
                        ((app.appId && t.chromeApp.appId === app.appId) ||
                            (!app.appId && app.url && t.url === app.url)),
                );
                if (dup) continue;

                const partition = this.buildChromeProfilePartition(
                    app.browserId || 'chrome',
                    app.profileDirectory || 'Default',
                );
                const normalizedAppUrl = this.normalizeWebToolTargetUrl(app.url || '');
                const newTool: ToolItem = {
                    id: `chrome-app-${now}-${i}`,
                    name: app.name || app.url || app.appId || 'Chrome App',
                    url: normalizedAppUrl,
                    icon: app.icon || '',
                    partition,
                    launchMode: 'webview',
                    chromeApp: {
                        appId: app.appId || '',
                        browserId: app.browserId || 'chrome',
                        browserName: app.browserName || 'Google Chrome',
                        profileDirectory: app.profileDirectory || 'Default',
                        profileName: app.profileName || app.profileDirectory || 'Default',
                        profileEmail: app.profileEmail || '',
                        userDataDir: app.userDataDir || '',
                        executablePath: app.executablePath || '',
                        shortcutPath: app.shortcutPath || '',
                        hasOsIntegration: !!app.hasOsIntegration,
                    },
                };
                if (/flow\.google\.com/i.test(normalizedAppUrl)) {
                    this._unmarkDefaultToolDismissed(GOOGLE_FLOW_TOOL.id);
                }
                const defaultFlowIdx = /flow\.google\.com/i.test(normalizedAppUrl)
                    ? this.tools.findIndex((t) => t?.id === GOOGLE_FLOW_TOOL.id && !t.chromeApp)
                    : -1;
                if (defaultFlowIdx >= 0) {
                    this.tools[defaultFlowIdx] = newTool;
                } else {
                    this.tools.push(newTool);
                }
                if (!firstAdded) firstAdded = newTool;
                addedCount++;
            }

            if (addedCount > 0) {
                this.persistTools();
                this.cd.detectChanges();
                this._toastr.success(
                    `Đã import ${addedCount} ứng dụng Chrome vào Web Tools. Bấm biểu tượng chìa khóa để đồng bộ cookie và session từ Chrome.`,
                );
                if (addedCount === 1 && firstAdded) {
                    this.openSessionDialog(firstAdded);
                }
            }
        });
    }

    isChromeAppTool(tool: ToolItem | null | undefined): boolean {
        return !!(tool && tool.chromeApp);
    }

    getChromeProfileBadge(tool: ToolItem): string {
        if (!this.isChromeAppTool(tool)) return '';
        const browser = tool.chromeApp?.browserName || 'Chrome';
        const profile = tool.chromeApp?.profileName || tool.chromeApp?.profileDirectory || 'Default';
        const email = tool.chromeApp?.profileEmail ? ` · ${tool.chromeApp.profileEmail}` : '';
        return `${browser} · ${profile}${email}`;
    }

    getToolTooltip(tool: ToolItem): string {
        if (!tool) return '';
        if (this.isChromeAppTool(tool)) {
            const profile = tool.chromeApp?.profileName || tool.chromeApp?.profileDirectory || 'Default';
            return `${tool.name} (${tool.chromeApp?.browserName || 'Chrome'} · ${profile})`;
        }
        return tool.name || '';
    }

    openSessionDialog(tool: ToolItem): void {
        if (!tool) return;
        const partition = this.getToolPartition(tool);
        const dialogRef = this._matDialog.open(WebToolSessionDialog, {
            width: '620px',
            maxWidth: '94vw',
            disableClose: false,
            data: {
                tool,
                partition,
                partitionLabel: this.getPartitionLabel(tool),
                readLiveStorage: () => this.readLiveStorageFromWebview(tool.id),
            },
        });

        dialogRef.afterClosed().subscribe((res: any) => {
            if (res?.synced && res?.openNow) {
                this.reloadToolWebviewAfterSessionSync(tool, res?.result?.userAgent);
            }
        });
    }

    private async readLiveStorageFromWebview(toolId: string): Promise<{
        localStorage: Record<string, string>;
        sessionStorage: Record<string, string>;
        userAgent?: string;
    }> {
        const empty = { localStorage: {}, sessionStorage: {}, userAgent: '' };
        try {
            const container = document.getElementById('webview-container-div');
            if (!container) return empty;
            const webview = container.querySelector(`webview[data-tool-id="${toolId}"]`) as any;
            if (!webview || typeof webview.executeJavaScript !== 'function') return empty;
            const snap = await webview.executeJavaScript(`(() => {
                const MAX_VAL = 512 * 1024;
                const ls = {};
                const ss = {};
                try {
                    for (let i = 0; i < window.localStorage.length; i++) {
                        const k = window.localStorage.key(i);
                        if (k == null) continue;
                        const v = window.localStorage.getItem(k);
                        if (v != null && v.length <= MAX_VAL) ls[k] = v;
                    }
                } catch (_) {}
                try {
                    for (let i = 0; i < window.sessionStorage.length; i++) {
                        const k = window.sessionStorage.key(i);
                        if (k == null) continue;
                        const v = window.sessionStorage.getItem(k);
                        if (v != null && v.length <= MAX_VAL) ss[k] = v;
                    }
                } catch (_) {}
                return { localStorage: ls, sessionStorage: ss, userAgent: navigator.userAgent || '' };
            })()`);
            return snap || empty;
        } catch (_) {
            return empty;
        }
    }

    private async applyPendingStorageToWebview(webview: any, partition: string, fallbackUrl: string): Promise<boolean> {
        const bridge = (window as any).electron || (window as any).electronAPI;
        if (!bridge?.consumeWebToolPendingStorage || !webview) return false;
        let currentUrl = fallbackUrl || '';
        try {
            if (typeof webview.getURL === 'function') {
                const liveUrl = webview.getURL();
                if (liveUrl && /^https?:\/\//i.test(liveUrl)) currentUrl = liveUrl;
            }
        } catch (_) {}
        if (!currentUrl || !/^https?:\/\//i.test(currentUrl)) return false;

        let origin = '';
        try {
            origin = new URL(currentUrl).origin;
        } catch (_) {
            return false;
        }

        try {
            const res = await bridge.consumeWebToolPendingStorage({ partition, origin, consume: true });
            if (res?.userAgent) {
                this._partitionUaCache[partition] = res.userAgent;
                try {
                    if (typeof webview.setUserAgent === 'function') {
                        webview.setUserAgent(res.userAgent);
                    }
                } catch (_) {}
            }
            const payload = res?.data;
            if (!payload) return false;
            const ls = payload.localStorage || {};
            const ss = payload.sessionStorage || {};
            const hasLs = Object.keys(ls).length > 0;
            const hasSs = Object.keys(ss).length > 0;
            if (!hasLs && !hasSs) return false;

            const injectScript = `(() => {
                const ls = ${JSON.stringify(ls)};
                const ss = ${JSON.stringify(ss)};
                try {
                    for (const [k, v] of Object.entries(ls)) {
                        window.localStorage.setItem(k, String(v));
                    }
                } catch (_) {}
                try {
                    for (const [k, v] of Object.entries(ss)) {
                        window.sessionStorage.setItem(k, String(v));
                    }
                } catch (_) {}
                return true;
            })()`;
            await webview.executeJavaScript(injectScript);
            return true;
        } catch (_) {
            return false;
        }
    }

    private async reloadToolWebviewAfterSessionSync(tool: ToolItem, userAgent?: string): Promise<void> {
        if (!tool) return;
        const now = Date.now();
        const prevReload = this._lastSessionReloadAt[tool.id] || 0;
        if (now - prevReload < 900) {
            this.openTool(tool);
            return;
        }
        this._lastSessionReloadAt[tool.id] = now;

        const targetUrl = this.normalizeWebToolTargetUrl(tool.url);
        if (targetUrl && targetUrl !== tool.url) {
            tool.url = targetUrl;
            this.persistTools();
        }

        const partition = this.getToolPartition(tool);
        if (userAgent) {
            this._partitionUaCache[partition] = userAgent;
        }
        const container = document.getElementById('webview-container-div');
        const existing = container?.querySelector(`webview[data-tool-id="${tool.id}"]`) as any;
        if (existing) {
            try {
                if (userAgent && typeof existing.setUserAgent === 'function') {
                    existing.setUserAgent(userAgent);
                }
                let liveUrl = '';
                try {
                    liveUrl = typeof existing.getURL === 'function' ? String(existing.getURL() || '') : '';
                } catch (_) {}

                let differentHost = false;
                try {
                    if (liveUrl && targetUrl) {
                        const h1 = new URL(liveUrl).hostname.toLowerCase().replace(/^www\./, '');
                        const h2 = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
                        differentHost = h1 !== h2;
                    }
                } catch (_) {}

                const shouldNavigateToTarget =
                    Boolean(targetUrl) &&
                    (!liveUrl || differentHost || this.isAuthOrLandingUrl(liveUrl));

                if (shouldNavigateToTarget) {
                    existing.setAttribute('src', targetUrl);
                    if (typeof existing.loadURL === 'function') {
                        await existing.loadURL(targetUrl).catch(() => {});
                    }
                } else {
                    await this.applyPendingStorageToWebview(existing, partition, targetUrl);
                    if (typeof existing.reloadIgnoringCache === 'function') {
                        existing.reloadIgnoringCache();
                    } else if (typeof existing.reload === 'function') {
                        existing.reload();
                    }
                }
            } catch (_) {}
            this.openTool(tool);
        } else {
            this.openTool(tool);
        }
    }

    private handleIncomingSyncedSession(evt: any): void {
        if (!evt?.success) return;
        if (evt.partition && evt.userAgent) {
            this._partitionUaCache[evt.partition] = evt.userAgent;
        }

        let targetTool: ToolItem | undefined;
        if (evt.toolId) {
            targetTool = this.tools.find((t) => t.id === evt.toolId);
        }
        if (!targetTool && evt.url) {
            try {
                const incomingHost = new URL(evt.url).hostname.toLowerCase().replace(/^www\./, '');
                targetTool = this.tools.find((t) => {
                    try {
                        const th = new URL(t.url).hostname.toLowerCase().replace(/^www\./, '');
                        return th === incomingHost && (!evt.partition || this.getToolPartition(t) === evt.partition);
                    } catch (_) {
                        return false;
                    }
                }) || this.tools.find((t) => {
                    try {
                        return new URL(t.url).hostname.toLowerCase().replace(/^www\./, '') === incomingHost;
                    } catch (_) {
                        return false;
                    }
                });
            } catch (_) {}
        }

        if (!targetTool && evt.url) {
            let fallbackName = 'Chrome Web Tool';
            try {
                fallbackName = evt.title || new URL(evt.url).hostname;
            } catch (_) {}
            targetTool = {
                id: `chrome-sync-${Date.now()}`,
                name: fallbackName,
                url: evt.url,
                icon: evt.favicon || '',
                partition: evt.partition || 'persist:gemini-webview',
                launchMode: 'webview',
            };
            this.tools.push(targetTool);
            this.persistTools();
            this.cd.detectChanges();
        }

        if (targetTool) {
            if (evt.hasRealAuth === false) {
                this._toastr.warning(
                    `Extension trên Chrome chỉ gửi ${evt.importedCookies || 0} cookie không chứa phiên đăng nhập cho "${targetTool.name}". Hãy kiểm tra lại Profile Chrome đang mở.`,
                );
                return;
            }
            this._toastr.success(
                `Đã đồng bộ ${evt.importedCookies || 0} cookie từ Chrome vào "${targetTool.name}".`,
            );
            this.reloadToolWebviewAfterSessionSync(targetTool, evt.userAgent);
        }
    }

    removeTool(id: string): void {
        const target = this.tools.find((t) => t.id === id);
        if (target) {
            if (this._isFlowTool(target)) {
                this._markDefaultToolDismissed(GOOGLE_FLOW_TOOL.id);
            } else if (
                target.id === TYPE_FORUM_TOOL.id ||
                /^https?:\/\/(www\.)?type\.vn(\/|$)/i.test(String(target.url || '').trim())
            ) {
                this._markDefaultToolDismissed(TYPE_FORUM_TOOL.id);
            } else if (
                target.id === TELEGRAM_SUPPORT_TOOL.id ||
                String(target.url || '').toLowerCase().includes('aitypesupport_bot')
            ) {
                this._markDefaultToolDismissed(TELEGRAM_SUPPORT_TOOL.id);
            }
        }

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
        this.cd.detectChanges();
    }

    drop(event: CdkDragDrop<ToolItem[]>) {
        moveItemInArray(this.tools, event.previousIndex, event.currentIndex);
        this.persistTools();
    }

    openTool(tool: ToolItem, options?: { silent?: boolean }): void {
        this.selectedTool = tool;
        const partition = this.getToolPartition(tool);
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
            const normalizedUrl = this.normalizeWebToolTargetUrl(tool.url);
            if (normalizedUrl && normalizedUrl !== tool.url) {
                tool.url = normalizedUrl;
            }
            if (webview) {
                // Show it
                webview.style.display = 'flex';
                try {
                    const liveUrl = typeof webview.getURL === 'function' ? String(webview.getURL() || '') : '';
                    if (/^https?:\/\/flow\.google\.com\/about([/?#]|$)/i.test(liveUrl) && normalizedUrl) {
                        webview.setAttribute('src', normalizedUrl);
                        if (typeof webview.loadURL === 'function') {
                            webview.loadURL(normalizedUrl).catch(() => {});
                        }
                    }
                } catch (_) {}
            } else {
                // Create it
                webview = document.createElement('webview');
                webview.setAttribute('data-tool-id', tool.id);
                // Dùng partition riêng theo từng Chrome Profile (hoặc persist:gemini-webview mặc định)
                webview.setAttribute('partition', partition);
                if (this._partitionUaCache[partition]) {
                    webview.setAttribute('useragent', this._partitionUaCache[partition]);
                }
                webview.setAttribute('src', normalizedUrl || tool.url);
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

                    // Tiêm localStorage/sessionStorage đang chờ (nếu vừa đồng bộ từ Chrome) rồi tải lại 1 lần
                    this.applyPendingStorageToWebview(webview, partition, tool.url)
                        .then((injected) => {
                            if (injected) {
                                try {
                                    if (typeof webview.reloadIgnoringCache === 'function') {
                                        webview.reloadIgnoringCache();
                                    } else if (typeof webview.reload === 'function') {
                                        webview.reload();
                                    }
                                } catch (_) {}
                            }
                        })
                        .catch(() => {});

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

        // Cập nhật isWebviewVisible (phát sự kiện toggle) trừ khi yêu cầu chạy ngầm
        if (!options?.silent) {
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
            const domain = new URL(tool as string).hostname.toLowerCase();
            if (domain === 'flow.google.com') {
                return GOOGLE_FLOW_ICON_URL;
            }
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
        const keepCurrentUrl = Boolean(detail.keepCurrentUrl);
        const silent = Boolean(detail.silent);
        let tool: ToolItem = null;

        if (toolId && keepCurrentUrl) {
            tool = this.tools.find(
                (t) =>
                    t &&
                    (t.id === toolId ||
                        (t.url && t.url.toLowerCase().includes(String(toolId).toLowerCase()))),
            );
        }

        if (!tool && url) {
            const toolName = detail.name || 'Figma Make';
            const cleanUrl = url.trim();

            // Tìm tool theo tên dự án chuẩn hoặc cùng domain nếu keepCurrentUrl
            tool = this.tools.find((t) => {
                if (!t) return false;
                if (
                    t.name &&
                    t.name.trim().toLowerCase() ===
                        toolName.trim().toLowerCase()
                )
                    return true;
                if (t.url && t.url.trim() === cleanUrl) return true;
                if (keepCurrentUrl && t.url) {
                    try {
                        const a = new URL(t.url).hostname.toLowerCase();
                        const b = new URL(cleanUrl).hostname.toLowerCase();
                        if (a === b) return true;
                    } catch (_) {}
                }
                return false;
            });

            if (!tool) {
                tool = {
                    id: Date.now().toString(),
                    name: toolName,
                    url: cleanUrl,
                };
                this.tools.unshift(tool);
            } else if (!keepCurrentUrl) {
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
        } else if (!tool && toolId) {
            tool = this.tools.find(
                (t) => t.id === toolId || t.url.includes(toolId),
            );
        }

        if (tool) {
            this.persistTools();
            if (!silent) {
                this.open();
            }
            this.openTool(tool, { silent });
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
        if (this._tasksRefreshTimer) {
            clearInterval(this._tasksRefreshTimer);
        }
        if (this._openWebToolListener) {
            (window as any).removeEventListener(
                'open-web-tool',
                this._openWebToolListener,
            );
        }
        if (this._unsubSessionImported) {
            try {
                this._unsubSessionImported();
            } catch (_) {}
            this._unsubSessionImported = null;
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
        if (this.opened) {
            this.close();
        } else {
            this.activeTab = 'tools';
            this.open();
        }
    }

    openTasksPanel(): void {
        if (this.opened && this.activeTab === 'tasks') {
            this.close();
            return;
        }
        this.activeTab = 'tasks';
        this.refreshOpenWebviews(false);
        this.open();
        this.cd.markForCheck();
        this.cd.detectChanges();
    }

    switchTab(tab: 'tools' | 'tasks'): void {
        this.activeTab = tab;
        if (tab === 'tasks') {
            this.refreshOpenWebviews(false);
        }
        this.cd.markForCheck();
        this.cd.detectChanges();
    }

    get canAccessAffiliate(): boolean {
        return this._userService.canAccessAffiliate(this._userService.user);
    }

    get shopeeProgressPercent(): number {
        const st = this.shopeeSyncState;
        if (!st) return 0;
        if ((st.totalShops || 0) > 0) {
            return Math.min(100, Math.round(((st.completedShops || 0) / (st.totalShops || 1)) * 100));
        }
        if ((st.totalPages || 0) > 0) {
            return Math.min(100, Math.round(((st.currentPage || 0) / (st.totalPages || 1)) * 100));
        }
        return 0;
    }

    get lazadaProgressPercent(): number {
        const st = this.lazadaSyncState;
        if (!st || !(st.totalPages || 0)) return 0;
        return Math.min(100, Math.round(((st.currentPage || 0) / (st.totalPages || 1)) * 100));
    }

    get isUpdateActive(): boolean {
        const stage = this.appUpdateState?.stage;
        return (
            stage === 'checking' ||
            stage === 'downloading' ||
            stage === 'verifying' ||
            stage === 'downloaded' ||
            stage === 'installing' ||
            stage === 'error'
        );
    }

    get showShopeeCard(): boolean {
        const st = this.shopeeSyncState;
        if (!st) return false;
        return Boolean(
            st.isSyncing ||
                st.waitingManualVerify ||
                st.error ||
                st.lastFinishedMessage ||
                (st.remainingShops || 0) > 0 ||
                (this.canAccessAffiliate && this.findShopeeTool()),
        );
    }

    get showLazadaCard(): boolean {
        const st = this.lazadaSyncState;
        if (!st) return false;
        return Boolean(
            st.isSyncing ||
                st.error ||
                st.lastFinishedMessage ||
                (this.canAccessAffiliate && this.findLazadaTool()),
        );
    }

    get showFlowCard(): boolean {
        const st = this.flowTaskState;
        if (!st) return false;
        return Boolean(st.isBusy || st.error || st.lastFinishedMessage);
    }

    get showLivestreamCard(): boolean {
        const st = this.livestreamWatchState;
        if (!st) return false;
        return Boolean(
            st.isRunning ||
                st.isStarting ||
                st.isStopping ||
                st.error ||
                st.lastFinishedMessage,
        );
    }

    get livestreamProgressPercent(): number {
        const st = this.livestreamWatchState;
        if (!st || !st.isRunning || !st.refreshIntervalSec) return 0;
        const elapsed = Math.max(0, st.refreshIntervalSec - (st.countdownSec || 0));
        return Math.min(100, Math.round((elapsed / st.refreshIntervalSec) * 100));
    }

    get runningTasksCount(): number {
        let count = 0;
        if (this.shopeeSyncState?.isSyncing) count += 1;
        if (this.lazadaSyncState?.isSyncing) count += 1;
        if (this.flowTaskState?.isBusy) count += 1;
        if (this.livestreamWatchState?.isRunning || this.livestreamWatchState?.isStarting) count += 1;
        const stage = this.appUpdateState?.stage;
        if (
            stage === 'checking' ||
            stage === 'downloading' ||
            stage === 'verifying' ||
            stage === 'installing'
        ) {
            count += 1;
        }
        return count;
    }

    get needsAttentionCount(): number {
        let count = 0;
        if (this.shopeeSyncState?.waitingManualVerify || this.shopeeSyncState?.error) count += 1;
        if (this.lazadaSyncState?.error) count += 1;
        if (this.flowTaskState?.error) count += 1;
        if (this.livestreamWatchState?.error) count += 1;
        if (this.appUpdateState?.stage === 'error') count += 1;
        return count;
    }

    findShopeeTool(): ToolItem | null {
        return (
            this.tools.find((t) => {
                const u = String(t?.url || '').toLowerCase();
                const n = String(t?.name || '').toLowerCase();
                return u.includes('affiliate.shopee.') || u.includes('shopee.vn/offer') || n.includes('shopee affiliate');
            }) || null
        );
    }

    findLazadaTool(): ToolItem | null {
        return (
            this.tools.find((t) => {
                const u = String(t?.url || '').toLowerCase();
                const n = String(t?.name || '').toLowerCase();
                return u.includes('adsense.lazada.') || u.includes('affiliate.lazada.') || n.includes('lazada affiliate');
            }) || null
        );
    }

    findGoogleFlowTool(): ToolItem | null {
        return (
            this.tools.find((t) => {
                const u = String(t?.url || '').toLowerCase();
                const n = String(t?.name || '').toLowerCase();
                return u.includes('flow.google.com') || u.includes('labs.google') || n.includes('google flow');
            }) || null
        );
    }

    findZaloTool(): ToolItem | null {
        return this.tools.find((t) => this.isZaloTool(t)) || null;
    }

    openShopeeTool(): void {
        const tool = this.findShopeeTool();
        if (tool) {
            this.openTool(tool);
        } else {
            this._toastr.warning('Chưa có thẻ Shopee Affiliate trong Web Tools.');
        }
    }

    openLazadaTool(): void {
        const tool = this.findLazadaTool();
        if (tool) {
            this.openTool(tool);
        } else {
            this._toastr.warning('Chưa có thẻ Lazada Affiliate trong Web Tools.');
        }
    }

    openGoogleFlowTool(): void {
        const tool = this.findGoogleFlowTool();
        if (tool) {
            this.openTool(tool);
        } else {
            this._toastr.warning('Chưa có thẻ Google Flow trong Web Tools.');
        }
    }

    openZaloTool(): void {
        const tool = this.findZaloTool();
        if (tool) {
            this.openTool(tool);
        } else {
            this._toastr.warning('Chưa có thẻ Zalo trong Web Tools.');
        }
    }

    openAffiliateWarehouse(): void {
        if (!this.canAccessAffiliate) {
            this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép truy cập Affiliate.');
            return;
        }
        this.close();
        window.dispatchEvent(new CustomEvent('toggle-gemini', { detail: { forceClose: true } }));
        this._router.navigate(['/settings'], { queryParams: { tab: 'affiliate' } });
    }

    stopShopeeSync(): void {
        this._shopeeOffersService.stopSync(!!this.shopeeSyncState?.stopping);
    }

    resumeShopeeSync(): void {
        if (!this.canAccessAffiliate) {
            this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        const webview = this._shopeeOffersService.findShopeeAffiliateWebview();
        if (!webview) {
            const tool = this.findShopeeTool();
            if (tool) {
                this.openTool(tool);
                this._toastr.info('Đang mở Shopee Affiliate — chờ trang tải xong rồi bấm Tiếp tục.');
            } else {
                this._toastr.warning('Vui lòng thêm và mở Shopee Affiliate trong Web Tools trước.');
            }
            return;
        }
        this._shopeeOffersService.syncAllFromWebview(webview, {
            mode: this.shopeeSyncState?.mode || 'multi_category',
            keepExisting: true,
        });
    }

    restartShopeeSync(): void {
        const webview = this._shopeeOffersService.findShopeeAffiliateWebview();
        if (!webview) {
            this._shopeeOffersService.forceStopSync('', true);
            this.openShopeeTool();
            return;
        }
        this._shopeeOffersService.restartSyncFromWebview(webview, true);
    }

    dismissShopeeSync(): void {
        this._shopeeOffersService.dismissStatusMessage();
    }

    stopLazadaSync(): void {
        this._lazadaOffersService.stopSync(!!this.lazadaSyncState?.stopping);
    }

    startLazadaSync(): void {
        if (!this.canAccessAffiliate) {
            this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        const webview = this._lazadaOffersService.findLazadaAffiliateWebview();
        if (!webview) {
            const tool = this.findLazadaTool();
            if (tool) {
                this.openTool(tool);
                this._toastr.info('Đang mở Lazada Affiliate — chờ trang tải xong rồi bấm Bắt đầu.');
            } else {
                this._toastr.warning('Vui lòng thêm và mở Lazada Affiliate trong Web Tools trước.');
            }
            return;
        }
        this._lazadaOffersService.syncAllFromWebview(webview);
    }

    restartLazadaSync(): void {
        const webview = this._lazadaOffersService.findLazadaAffiliateWebview();
        if (!webview) {
            this._lazadaOffersService.forceStopSync('', true);
            this.openLazadaTool();
            return;
        }
        this._lazadaOffersService.restartSyncFromWebview(webview);
    }

    dismissLazadaSync(): void {
        this._lazadaOffersService.dismissStatusMessage();
    }

    dismissFlowTask(): void {
        this._googleFlowService.dismissTaskState();
    }

    openLivestreamScreen(): void {
        this.close();
        this._router.navigate(['/amxh'], { queryParams: { tab: 'script' } });
    }

    refreshLivestreamNow(): void {
        this._livestreamWatchService.refreshNow();
    }

    stopLivestreamWatch(): void {
        this._livestreamWatchService.stop({
            username: this.getCurrentUsername() || 'admin',
        });
    }

    dismissLivestreamWatch(): void {
        this._livestreamWatchService.dismissStatus();
    }

    openUpdateModal(): void {
        this.close();
        this._appUpdateService.openModal();
    }

    refreshOpenWebviews(checkDiffOnly = false): boolean {
        const container = document.getElementById('webview-container-div');
        const popupEl = document.querySelector('.gemini-popup') as HTMLElement | null;
        const popupVisible = Boolean(
            popupEl &&
                popupEl.style.display !== 'none' &&
                popupEl.getBoundingClientRect().height > 60,
        );
        const list: OpenWebviewInfo[] = [];
        if (container) {
            const nodes = Array.from(container.querySelectorAll('webview')) as any[];
            for (const wv of nodes) {
                const toolId = String(wv.getAttribute('data-tool-id') || '').trim();
                const tool = this.tools.find((t) => t.id === toolId);
                let liveUrl = '';
                try {
                    liveUrl =
                        (typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '') ||
                        String(wv.getAttribute('src') || '');
                } catch (_) {
                    liveUrl = String(wv.getAttribute('src') || '');
                }
                const lowerUrl = liveUrl.toLowerCase();
                let busyLabel = '';
                if (
                    this.shopeeSyncState?.isSyncing &&
                    (lowerUrl.includes('affiliate.shopee.') || lowerUrl.includes('shopee.vn/offer'))
                ) {
                    busyLabel = 'Đang đồng bộ Shopee';
                } else if (
                    this.lazadaSyncState?.isSyncing &&
                    (lowerUrl.includes('adsense.lazada.') || lowerUrl.includes('affiliate.lazada.'))
                ) {
                    busyLabel = 'Đang đồng bộ Lazada';
                } else if (
                    this.flowTaskState?.isBusy &&
                    (lowerUrl.includes('flow.google.com') || lowerUrl.includes('labs.google'))
                ) {
                    busyLabel = 'Đang chạy Google Flow';
                }
                const isVisible = popupVisible && wv.style.display !== 'none';
                list.push({
                    toolId,
                    name: tool?.name || toolId || 'Web Tool',
                    url: liveUrl || tool?.url || '',
                    favicon: tool ? this.getFavicon(tool) : './assets/images/logo/favicon.svg',
                    isVisible,
                    busyLabel,
                    tool,
                });
            }
        }
        const sig = JSON.stringify(
            list.map((i) => [i.toolId, i.url, i.isVisible, i.busyLabel]),
        );
        if (checkDiffOnly && sig === this._lastOpenWebviewsSig) {
            return false;
        }
        this._lastOpenWebviewsSig = sig;
        this.openWebviews = list;
        return true;
    }

    focusOpenWebview(item: OpenWebviewInfo): void {
        if (item.tool) {
            this.openTool(item.tool);
            return;
        }
        const container = document.getElementById('webview-container-div');
        if (!container) return;
        container.querySelectorAll('webview').forEach((wv: any) => {
            wv.style.display = wv.getAttribute('data-tool-id') === item.toolId ? 'flex' : 'none';
        });
        window.dispatchEvent(
            new CustomEvent('toggle-gemini', {
                detail: { forceOpen: true, title: item.name, url: item.url },
            }),
        );
        this.close();
    }

    reloadOpenWebview(item: OpenWebviewInfo): void {
        if (item.busyLabel) {
            this._toastr.warning(`Không nên tải lại khi "${item.name}" đang chạy (${item.busyLabel}).`);
            return;
        }
        const container = document.getElementById('webview-container-div');
        const wv = container?.querySelector(`webview[data-tool-id="${item.toolId}"]`) as any;
        if (wv && typeof wv.reload === 'function') {
            try {
                wv.reload();
            } catch (_) {}
        }
    }

    closeOpenWebview(item: OpenWebviewInfo): void {
        if (item.busyLabel) {
            this._toastr.warning(`Hãy dừng tiến trình "${item.busyLabel}" trước khi đóng thẻ nền này.`);
            return;
        }
        const container = document.getElementById('webview-container-div');
        const wv = container?.querySelector(`webview[data-tool-id="${item.toolId}"]`) as any;
        if (wv && wv.parentNode) {
            wv.parentNode.removeChild(wv);
            this.refreshOpenWebviews(false);
            this.cd.markForCheck();
            this.cd.detectChanges();
        }
    }

    formatUpdateBytes(bytes: number): string {
        if (!bytes || bytes <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
        return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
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
