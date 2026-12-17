import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    NgZone,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ToastrService } from 'ngx-toastr';

export interface WebToolSessionDialogData {
    tool: any;
    partition: string;
    partitionLabel: string;
    readLiveStorage?: () => Promise<{
        localStorage: Record<string, string>;
        sessionStorage: Record<string, string>;
        userAgent?: string;
    }>;
}

@Component({
    selector: 'web-tool-session-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:key'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Đồng bộ phiên · {{ data.tool?.name }}
                        </h2>
                    </div>
                </div>
                <div class="flex items-center gap-3 shrink-0">
                    <button
                        type="button"
                        mat-icon-button
                        mat-dialog-close
                        matTooltip="Đóng"
                    >
                        <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                    </button>
                </div>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <!-- Target summary -->
                <div class="px-4 py-3 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 flex items-center justify-between gap-4">
                    <div class="min-w-0 flex-1">
                        <div class="text-[14px] font-semibold text-gray-800 dark:text-gray-100 truncate">
                            {{ data.partitionLabel }}
                        </div>
                        <div class="text-xs text-gray-500 truncate mt-0.5" dir="ltr">
                            {{ data.tool?.url || data.partition }}
                        </div>
                    </div>
                    <span
                        class="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0"
                        [ngClass]="
                            hasRealSession
                                ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300'
                                : 'bg-gray-200/70 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                        "
                    >
                        {{ hasRealSession ? 'Đã đăng nhập (' + cookieCount + ' cookie)' : 'Chưa đăng nhập' }}
                    </span>
                </div>

                @if (statusMessage) {
                    <div
                        class="px-4 py-2.5 rounded-lg border text-sm leading-relaxed"
                        [ngClass]="
                            statusType === 'success'
                                ? 'bg-primary-50 dark:bg-primary-900/25 border-primary-200 dark:border-primary-800/40 text-primary-700 dark:text-primary-300'
                                : statusType === 'info'
                                    ? 'bg-blue-50 dark:bg-blue-900/25 border-blue-200 dark:border-blue-800/40 text-blue-700 dark:text-blue-300'
                                    : 'bg-red-50 dark:bg-red-900/25 border-red-200 dark:border-red-800/40 text-red-700 dark:text-red-300'
                        "
                    >
                        {{ statusMessage }}
                    </div>
                }

                <!-- Native Material Tabs (styles.scss applies 20px padding inside mat-tab-body-content, so inner wrapper uses p-0) -->
                <mat-tab-group
                    class="rounded-lg border border-gray-200 dark:border-gray-700 bg-card overflow-hidden"
                    animationDuration="0ms"
                    mat-stretch-tabs="false"
                    mat-align-tabs="start"
                >
                    <!-- TAB 1: Pull from Chrome Extension (Zero re-login) -->
                    <mat-tab label="Từ Chrome có sẵn">
                        <div class="flex flex-col gap-4">
                            <div class="flex flex-col gap-2">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                                        Bước 1: Nạp Extension cầu nối trên Chrome (chỉ làm 1 lần)
                                    </span>
                                    <span
                                        class="text-xs font-semibold shrink-0"
                                        [ngClass]="
                                            extensionConnected
                                                ? 'text-primary-600 dark:text-primary-400'
                                                : 'text-gray-500'
                                        "
                                    >
                                        {{ extensionConnected ? 'Đã kết nối Extension' : 'Chưa kết nối' }}
                                    </span>
                                </div>
                                <p class="text-[13px] text-gray-600 dark:text-gray-400 m-0 leading-relaxed">
                                    Bấm <strong>Mở thư mục Extension</strong> bên dưới, sau đó trên đúng profile Chrome đang đăng nhập mở
                                    <code class="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-xs">chrome://extensions</code>,
                                    bật <strong>Developer mode</strong> rồi bấm <strong>Load unpacked</strong> chọn thư mục vừa mở.
                                </p>
                                <div class="flex flex-wrap items-center gap-2 pt-1">
                                    <button
                                        mat-stroked-button
                                        type="button"
                                        (click)="openExtensionFolder()"
                                    >
                                        <mat-icon [svgIcon]="'feather:folder'" class="icon-size-4"></mat-icon>
                                        <span class="ml-2">Mở thư mục Extension</span>
                                    </button>
                                    @if (data.tool?.chromeApp) {
                                        <button
                                            mat-button
                                            type="button"
                                            (click)="openOriginalChromeApp()"
                                        >
                                            <mat-icon [svgIcon]="'feather:external-link'" class="icon-size-4"></mat-icon>
                                            <span class="ml-1.5">Mở Chrome gốc</span>
                                        </button>
                                    }
                                </div>
                            </div>

                            <div class="border-t border-gray-200 dark:border-gray-700"></div>

                            <div class="flex flex-col gap-2">
                                <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                                    Bước 2: Hút cookie và phiên đăng nhập sang AI.Type
                                </span>
                                <p class="text-[13px] text-gray-600 dark:text-gray-400 m-0 leading-relaxed">
                                    Không cần đăng nhập lại và không cần copy mã. Bấm nút bên dưới để AI.Type tự lấy phiên từ Chrome và mở ngay trong Web Tools.
                                </p>
                                <div class="pt-1">
                                    <button
                                        mat-flat-button
                                        [color]="'primary'"
                                        type="button"
                                        (click)="pullFromChromeExtension()"
                                        [disabled]="extensionSyncRunning || autoSyncRunning"
                                    >
                                        @if (extensionSyncRunning) {
                                            <mat-icon [svgIcon]="'feather:loader'" class="animate-spin icon-size-4 !text-white"></mat-icon>
                                        } @else {
                                            <mat-icon [svgIcon]="'feather:download-cloud'" class="icon-size-4 !text-white"></mat-icon>
                                        }
                                        <span class="ml-2">
                                            {{ extensionSyncRunning ? 'Đang hút từ Chrome...' : 'Hút phiên ngay từ Chrome' }}
                                        </span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </mat-tab>

                    <!-- TAB 2: Direct Chrome Auto Login (No Extension needed) -->
                    <mat-tab label="Đăng nhập trực tiếp">
                        <div class="flex flex-col gap-3">
                            <div class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                                Không cần cài Extension
                            </div>
                            <p class="text-[13px] text-gray-600 dark:text-gray-400 m-0 leading-relaxed">
                                @if (hasAuthProfileLogin) {
                                    Hồ sơ đồng bộ đã lưu sẵn tài khoản. Bấm 1 chạm để tự động làm mới cookie và phiên đăng nhập trong vài giây mà không cần nhập lại mật khẩu.
                                } @else {
                                    AI.Type sẽ mở cửa sổ Chrome thật để bạn đăng nhập 1 lần duy nhất, sau đó tự động lấy toàn bộ cookie và phiên nạp vào Web Tools rồi tự đóng cửa sổ. Từ lần sau bấm là tự làm mới trong 3 giây.
                                }
                            </p>
                            <div class="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                    mat-flat-button
                                    [color]="'primary'"
                                    type="button"
                                    (click)="startAutoChromeSync()"
                                    [disabled]="autoSyncRunning || extensionSyncRunning"
                                >
                                    @if (autoSyncRunning) {
                                        <mat-icon [svgIcon]="'feather:loader'" class="animate-spin icon-size-4 !text-white"></mat-icon>
                                    } @else {
                                        <mat-icon [svgIcon]="'feather:refresh-cw'" class="icon-size-4 !text-white"></mat-icon>
                                    }
                                    <span class="ml-2">
                                        @if (autoSyncRunning) {
                                            Đang chờ đăng nhập trên Chrome...
                                        } @else if (hasAuthProfileLogin) {
                                            Làm mới phiên tự động (1 chạm)
                                        } @else if (data.tool?.chromeApp?.profileEmail) {
                                            Đăng nhập {{ data.tool.chromeApp.profileEmail }} & Tự đồng bộ
                                        } @else {
                                            Đăng nhập & Tự đồng bộ ngay
                                        }
                                    </span>
                                </button>

                                @if (autoSyncRunning) {
                                    <button
                                        mat-stroked-button
                                        type="button"
                                        (click)="finishAutoChromeSyncNow()"
                                    >
                                        <mat-icon [svgIcon]="'feather:check'" class="icon-size-4"></mat-icon>
                                        <span class="ml-2">Đã đăng nhập xong — Chốt ngay</span>
                                    </button>
                                }
                            </div>
                        </div>
                    </mat-tab>

                    <!-- TAB 3: File Import / Export -->
                    <mat-tab label="Import / Export File">
                        <div class="flex flex-col gap-4">
                            <!-- Import Section -->
                            <div class="flex flex-col gap-2.5">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                                        Import Cookie & Session từ file
                                    </span>
                                    <button
                                        mat-button
                                        [color]="'primary'"
                                        type="button"
                                        class="-mr-2"
                                        (click)="pickSessionFile()"
                                        [disabled]="busy"
                                    >
                                        <mat-icon [svgIcon]="'feather:upload'" class="icon-size-4"></mat-icon>
                                        <span class="ml-1.5">Chọn file (.json / .txt)</span>
                                    </button>
                                </div>
                                <p class="text-xs text-gray-500 m-0 leading-relaxed">
                                    Hỗ trợ file .json xuất từ Extension AI.Type, Cookie-Editor, EditThisCookie hoặc file Netscape cookies.txt.
                                </p>

                                @if (selectedFileName) {
                                    <div class="text-xs font-medium text-primary-600 dark:text-primary-400">
                                        Đã chọn file: {{ selectedFileName }}{{ isEncryptedInput ? ' (có mã hóa mật khẩu)' : '' }}
                                    </div>
                                }

                                <mat-form-field
                                    class="w-full custom-textarea fuse-mat-dense fuse-mat-no-subscript"
                                    appearance="fill"
                                    subscriptSizing="dynamic"
                                >
                                    <mat-label>Nội dung JSON hoặc Netscape cookies.txt</mat-label>
                                    <textarea
                                        matInput
                                        rows="4"
                                        class="min-h-[88px] max-h-[160px]"
                                        placeholder="Chọn file ở trên hoặc dán nội dung JSON / cookies.txt vào đây..."
                                        [(ngModel)]="importText"
                                        (ngModelChange)="onImportTextChanged()"
                                    ></textarea>
                                </mat-form-field>

                                @if (isEncryptedInput || needsPassword) {
                                    <mat-form-field
                                        class="w-full fuse-mat-dense fuse-mat-no-subscript"
                                        appearance="fill"
                                        subscriptSizing="dynamic"
                                    >
                                        <mat-label>Mật khẩu giải mã file session</mat-label>
                                        <input
                                            matInput
                                            type="password"
                                            [(ngModel)]="importPassword"
                                        />
                                    </mat-form-field>
                                }

                                <div class="flex justify-end pt-0.5">
                                    <button
                                        mat-flat-button
                                        [color]="'primary'"
                                        type="button"
                                        (click)="runImport()"
                                        [disabled]="busy || !importText.trim()"
                                    >
                                        <mat-icon [svgIcon]="'feather:download'" class="icon-size-4 !text-white"></mat-icon>
                                        <span class="ml-2">Import & Mở trong Web Tools</span>
                                    </button>
                                </div>
                            </div>

                            <div class="border-t border-gray-200 dark:border-gray-700"></div>

                            <!-- Export Section -->
                            <div class="flex flex-col gap-2">
                                <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                                    Export phiên hiện tại ra file (.json)
                                </span>
                                <p class="text-xs text-gray-500 m-0 leading-relaxed">
                                    Lưu lại cookie và session của công cụ này trong AI.Type để sao lưu hoặc chuyển sang máy khác.
                                </p>
                                <div class="flex items-end gap-2 pt-1">
                                    <mat-form-field
                                        class="flex-1 fuse-mat-dense fuse-mat-no-subscript"
                                        appearance="fill"
                                        subscriptSizing="dynamic"
                                    >
                                        <mat-label>Mật khẩu mã hóa file xuất (tùy chọn)</mat-label>
                                        <input
                                            matInput
                                            type="password"
                                            [(ngModel)]="exportPassword"
                                        />
                                    </mat-form-field>
                                    <button
                                        mat-stroked-button
                                        type="button"
                                        class="shrink-0 !h-[40px]"
                                        (click)="runExport()"
                                        [disabled]="busy"
                                    >
                                        <mat-icon [svgIcon]="'feather:download-cloud'" class="icon-size-4"></mat-icon>
                                        <span class="ml-2">Export (.json)</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </mat-tab>
                </mat-tab-group>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button mat-button type="button" mat-dialog-close>Đóng</button>
                @if (syncedSuccessfully) {
                    <button
                        mat-flat-button
                        [color]="'primary'"
                        type="button"
                        (click)="dialogRef.close({ synced: true, openNow: true })"
                    >
                        <mat-icon
                            class="icon-size-4 !text-white"
                            [svgIcon]="'feather:external-link'"
                        ></mat-icon>
                        <span class="ml-2">Mở ngay trong Web Tools</span>
                    </button>
                }
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class WebToolSessionDialog implements OnInit, OnDestroy {
    cookieCount: number = 0;
    hasRealSession: boolean = false;
    hasAuthProfileLogin: boolean = false;
    extensionConnected: boolean = false;
    extensionPath: string = '';

    autoSyncRunning: boolean = false;
    extensionSyncRunning: boolean = false;

    importText: string = '';
    selectedFileName: string = '';
    isEncryptedInput: boolean = false;
    needsPassword: boolean = false;
    importPassword: string = '';
    exportPassword: string = '';

    busy: boolean = false;
    syncedSuccessfully: boolean = false;
    statusType: 'success' | 'info' | 'error' = 'success';
    statusMessage: string = '';

    private unsubSessionImported: (() => void) | null = null;

    constructor(
        public dialogRef: MatDialogRef<WebToolSessionDialog>,
        @Inject(MAT_DIALOG_DATA) public data: WebToolSessionDialogData,
        private _toastr: ToastrService,
        private _ngZone: NgZone,
        private cd: ChangeDetectorRef,
    ) {}

    private getBridge(): any {
        return (window as any).electron || (window as any).electronAPI || null;
    }

    async ngOnInit(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge) {
            this.setStatus('error', 'Tính năng quản lý Session chỉ hoạt động trên ứng dụng Desktop (Electron).');
            return;
        }

        if (bridge.setWebToolsSyncTarget) {
            bridge.setWebToolsSyncTarget({
                partition: this.data.partition,
                toolId: this.data.tool?.id || '',
                toolName: this.data.tool?.name || '',
            }).catch(() => {});
        }

        if (bridge.onWebToolSessionImported) {
            this.unsubSessionImported = bridge.onWebToolSessionImported((evt: any) => {
                this._ngZone.run(() => {
                    if (evt?.success) {
                        this.syncedSuccessfully = true;
                        this.refreshStatus();
                        this.setStatus(
                            'success',
                            `Đồng bộ thành công ${evt.importedCookies || 0} cookie, ${evt.localStorageCount || 0} localStorage và ${evt.sessionStorageCount || 0} sessionStorage!`,
                        );
                    }
                    this.cd.detectChanges();
                });
            });
        }

        if (bridge.getWebToolsBridgeInfo) {
            try {
                const info = await bridge.getWebToolsBridgeInfo();
                if (info?.success) {
                    this.extensionPath = info.extensionPath || '';
                }
            } catch (_) {}
        }

        await this.refreshStatus();
    }

    ngOnDestroy(): void {
        const bridge = this.getBridge();
        if (bridge?.setWebToolsSyncTarget) {
            bridge.setWebToolsSyncTarget(null).catch(() => {});
        }
        if (this.unsubSessionImported) {
            try {
                this.unsubSessionImported();
            } catch (_) {}
            this.unsubSessionImported = null;
        }
    }

    private async refreshStatus(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.getWebToolPartitionStatus) return;
        try {
            const st = await bridge.getWebToolPartitionStatus({
                partition: this.data.partition,
                url: this.data.tool?.url || '',
            });
            if (st?.success) {
                this.cookieCount = st.cookieCount || 0;
                this.hasRealSession = !!st.hasRealSession;
                this.hasAuthProfileLogin = !!st.hasAuthProfileLogin;
                this.extensionConnected = !!st.extensionConnected;
                this.cd.detectChanges();
            }
        } catch (_) {}
    }

    private setStatus(type: 'success' | 'info' | 'error', msg: string): void {
        this.statusType = type;
        this.statusMessage = msg;
        this.cd.detectChanges();
    }

    async startAutoChromeSync(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.autoSyncWebToolWithChrome) return;
        this.autoSyncRunning = true;
        this.setStatus(
            'info',
            this.hasAuthProfileLogin
                ? 'Đang mở hồ sơ Chrome để tự làm mới phiên trong vài giây...'
                : 'Đang mở Chrome thật — hãy hoàn tất đăng nhập, sau đó AI.Type sẽ tự hút phiên và đóng cửa sổ (hoặc bấm "Chốt ngay" khi xong).',
        );
        try {
            const res = await bridge.autoSyncWebToolWithChrome({
                url: this.data.tool?.url || '',
                partition: this.data.partition,
                toolId: this.data.tool?.id || '',
                toolName: this.data.tool?.name || '',
                profileEmail: this.data.tool?.chromeApp?.profileEmail || '',
            });
            if (!res?.success) {
                this.setStatus('error', res?.error || 'Không thể tự động đồng bộ từ Chrome.');
                return;
            }
            this.syncedSuccessfully = true;
            this.hasAuthProfileLogin = true;
            await this.refreshStatus();
            this.dialogRef.close({ synced: true, openNow: true, result: res });
        } catch (err: any) {
            this.setStatus('error', err?.message || 'Lỗi trong quá trình tự động đồng bộ.');
        } finally {
            this.autoSyncRunning = false;
            this.cd.detectChanges();
        }
    }

    async finishAutoChromeSyncNow(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.finishAutoSyncWebToolWithChrome) return;
        await bridge.finishAutoSyncWebToolWithChrome();
    }

    async pullFromChromeExtension(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.requestWebToolExtensionSync) return;
        this.extensionSyncRunning = true;
        this.setStatus('info', 'Đang yêu cầu Extension AI.Type trên Chrome tự hút cookie và session...');
        try {
            const res = await bridge.requestWebToolExtensionSync({
                url: this.data.tool?.url || '',
                partition: this.data.partition,
                toolId: this.data.tool?.id || '',
            });
            if (!res?.success) {
                this.setStatus('error', res?.error || 'Chưa nhận được phản hồi từ Extension Chrome.');
                return;
            }
            this.syncedSuccessfully = true;
            await this.refreshStatus();
            this.dialogRef.close({ synced: true, openNow: true, result: res });
        } catch (err: any) {
            this.setStatus('error', err?.message || 'Lỗi khi yêu cầu Extension đồng bộ.');
        } finally {
            this.extensionSyncRunning = false;
            this.cd.detectChanges();
        }
    }

    async openExtensionFolder(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.openWebToolsExtensionFolder) return;
        const res = await bridge.openWebToolsExtensionFolder();
        if (res?.success) {
            this.extensionPath = res.path || this.extensionPath;
            this._toastr.success('Đã mở thư mục Extension và sao chép sẵn đường dẫn.');
        } else {
            this.setStatus('error', res?.error || 'Không mở được thư mục Extension.');
        }
    }

    async openOriginalChromeApp(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.launchWebToolChromeApp || !this.data.tool?.chromeApp) return;
        const res = await bridge.launchWebToolChromeApp({
            url: this.data.tool.url,
            chromeApp: this.data.tool.chromeApp,
        });
        if (res && res.success === false) {
            this._toastr.warning(res.error || 'Không mở được ứng dụng Chrome gốc.');
        }
    }

    onImportTextChanged(): void {
        this.needsPassword = false;
        const raw = this.importText.trim();
        this.isEncryptedInput =
            raw.startsWith('{') &&
            raw.includes('"encrypted"') &&
            raw.includes('"ciphertext"');
    }

    async pickSessionFile(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.pickWebToolSessionFile) return;
        this.busy = true;
        try {
            const res = await bridge.pickWebToolSessionFile();
            if (res?.canceled) return;
            if (!res?.success) {
                this.setStatus('error', res?.error || 'Không đọc được file đã chọn.');
                return;
            }
            this.selectedFileName = res.fileName || '';
            this.importText = res.content || '';
            this.isEncryptedInput = !!res.encrypted;
            this.needsPassword = !!res.encrypted;
            this.statusMessage = '';
        } finally {
            this.busy = false;
            this.cd.detectChanges();
        }
    }

    async runImport(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.importWebToolSession) return;
        this.busy = true;
        this.statusMessage = '';
        try {
            const res = await bridge.importWebToolSession({
                partition: this.data.partition,
                url: this.data.tool?.url || '',
                toolId: this.data.tool?.id || '',
                content: this.importText,
                password: this.importPassword,
            });
            if (!res?.success) {
                if (res?.needsPassword) {
                    this.needsPassword = true;
                    this.isEncryptedInput = true;
                }
                this.setStatus('error', res?.error || 'Import session thất bại.');
                return;
            }
            this.syncedSuccessfully = true;
            this.dialogRef.close({ synced: true, openNow: true, result: res });
        } catch (err: any) {
            this.setStatus('error', err?.message || 'Lỗi khi import session.');
        } finally {
            this.busy = false;
            this.cd.detectChanges();
        }
    }

    async runExport(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.exportWebToolSession) return;
        this.busy = true;
        this.statusMessage = '';
        try {
            let liveStorage = { localStorage: {}, sessionStorage: {}, userAgent: '' };
            if (typeof this.data.readLiveStorage === 'function') {
                try {
                    const snap = await this.data.readLiveStorage();
                    if (snap) {
                        liveStorage = {
                            localStorage: snap.localStorage || {},
                            sessionStorage: snap.sessionStorage || {},
                            userAgent: snap.userAgent || '',
                        };
                    }
                } catch (_) {}
            }
            const res = await bridge.exportWebToolSession({
                partition: this.data.partition,
                url: this.data.tool?.url || '',
                title: this.data.tool?.name || '',
                password: this.exportPassword,
                localStorage: liveStorage.localStorage,
                sessionStorage: liveStorage.sessionStorage,
                userAgent: liveStorage.userAgent,
            });
            if (res?.canceled) return;
            if (!res?.success) {
                this.setStatus('error', res?.error || 'Export session thất bại.');
                return;
            }
            this.setStatus(
                'success',
                `Đã xuất ${res.cookieCount || 0} cookie và ${res.localStorageCount || 0} localStorage${res.encrypted ? ' (có mã hóa AES-256-GCM)' : ''} tới ${res.filePath}.`,
            );
        } catch (err: any) {
            this.setStatus('error', err?.message || 'Lỗi khi export session.');
        } finally {
            this.busy = false;
            this.cd.detectChanges();
        }
    }
}
