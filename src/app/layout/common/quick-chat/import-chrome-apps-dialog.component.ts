import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    OnInit,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface ScannedChromeApp {
    id: string;
    name: string;
    url: string;
    icon?: string;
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
    isDefaultApp?: boolean;
    lastLaunchTime?: number;
}

export interface ImportChromeAppsDialogData {
    existingTools?: any[];
}

@Component({
    selector: 'import-chrome-apps-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:download-cloud'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Import ứng dụng từ Chrome
                        </h2>
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        mat-icon-button
                        (click)="scanApps()"
                        [disabled]="loading"
                        matTooltip="Quét lại danh sách ứng dụng Chrome"
                    >
                        <mat-icon [svgIcon]="'feather:refresh-cw'" class="icon-size-5"></mat-icon>
                    </button>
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
                <p class="text-[13px] text-gray-600 dark:text-gray-400 m-0 leading-relaxed">
                    Chọn các ứng dụng đã tạo trên Chrome để thêm vào Web Tools. Sau khi thêm, bấm biểu tượng chìa khóa trên từng ứng dụng để đồng bộ phiên đăng nhập.
                </p>

                <!-- Search & Profile filter (strictly same height & bottom-aligned) -->
                <div class="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-no-subscript"
                        [ngClass]="profiles.length > 1 ? 'sm:col-span-7' : 'sm:col-span-12'"
                        appearance="fill"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Tìm ứng dụng</mat-label>
                        <input
                            matInput
                            type="text"
                            placeholder="Nhập tên, URL hoặc profile..."
                            [(ngModel)]="searchQuery"
                        />
                        @if (searchQuery) {
                            <button
                                mat-icon-button
                                matSuffix
                                type="button"
                                (click)="searchQuery = ''"
                            >
                                <mat-icon [svgIcon]="'feather:x'" class="icon-size-4"></mat-icon>
                            </button>
                        } @else {
                            <mat-icon
                                matSuffix
                                class="icon-size-4 text-gray-400"
                                [svgIcon]="'feather:search'"
                            ></mat-icon>
                        }
                    </mat-form-field>

                    @if (profiles.length > 1) {
                        <mat-form-field
                            class="w-full sm:col-span-5 fuse-mat-dense fuse-mat-no-subscript"
                            appearance="fill"
                            subscriptSizing="dynamic"
                        >
                            <mat-label>Chrome Profile</mat-label>
                            <mat-select [(ngModel)]="selectedProfile">
                                <mat-option value="">Tất cả ({{ profiles.length }})</mat-option>
                                @for (p of profiles; track p.key) {
                                    <mat-option [value]="p.key">{{ p.label }}</mat-option>
                                }
                            </mat-select>
                        </mat-form-field>
                    }
                </div>

                <!-- Filter toggle & manual shortcut picker -->
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <mat-checkbox [(ngModel)]="showDefaultApps" color="primary" class="-ml-2">
                        <span class="text-[13px] text-gray-600 dark:text-gray-300">
                            Hiện cả app mặc định Chrome ({{ defaultAppsCount }})
                        </span>
                    </mat-checkbox>

                    <button
                        mat-button
                        [color]="'primary'"
                        type="button"
                        class="-mr-2"
                        (click)="pickShortcutFile()"
                        [disabled]="loading"
                        matTooltip="Chọn thủ công file .desktop (Linux), .lnk (Windows) hoặc .app (macOS)"
                    >
                        <mat-icon [svgIcon]="'feather:folder'" class="icon-size-4"></mat-icon>
                        <span class="ml-1.5">Chọn file shortcut</span>
                    </button>
                </div>

                @if (errorMessage) {
                    <div class="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 text-sm text-red-600 dark:text-red-300">
                        {{ errorMessage }}
                    </div>
                }

                <!-- Apps List Card -->
                <div class="rounded-lg border border-gray-200 dark:border-gray-700 bg-card overflow-hidden">
                    <div class="max-h-[340px] overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
                        @if (loading) {
                            <div class="flex items-center justify-center gap-3 py-10 text-gray-500">
                                <mat-spinner diameter="22"></mat-spinner>
                                <span class="text-sm">Đang quét ứng dụng từ các profile Chrome...</span>
                            </div>
                        } @else if (filteredApps.length === 0) {
                            <div class="py-10 px-4 text-center text-sm text-gray-500">
                                Không tìm thấy ứng dụng Chrome nào phù hợp. Bạn có thể bấm "Chọn file shortcut" để chọn trực tiếp từ máy.
                            </div>
                        } @else {
                            @for (app of filteredApps; track app.id) {
                                <div
                                    class="flex items-center gap-3 px-3 py-2.5 transition-colors"
                                    [ngClass]="{
                                        'bg-primary-50/50 dark:bg-primary-900/15 cursor-pointer': isSelected(app) && !isAlreadyImported(app),
                                        'hover:bg-gray-50 dark:hover:bg-hover cursor-pointer': !isSelected(app) && !isAlreadyImported(app),
                                        'opacity-60 cursor-default': isAlreadyImported(app)
                                    }"
                                    (click)="toggleSelect(app)"
                                >
                                    <mat-checkbox
                                        [checked]="isSelected(app) || isAlreadyImported(app)"
                                        [disabled]="isAlreadyImported(app)"
                                        (click)="$event.stopPropagation()"
                                        (change)="setSelected(app, $event.checked)"
                                        color="primary"
                                    ></mat-checkbox>

                                    <img
                                        [src]="getIcon(app)"
                                        [alt]="app.name"
                                        class="w-8 h-8 rounded-md object-cover shrink-0"
                                        onerror="this.src = './assets/images/logo/favicon.svg'"
                                    />

                                    <div class="flex-auto min-w-0">
                                        <div class="flex items-center gap-1.5">
                                            <span class="font-medium text-sm text-gray-900 dark:text-gray-100 truncate">
                                                {{ app.name }}
                                            </span>
                                            @if (isAlreadyImported(app)) {
                                                <span class="text-xs text-gray-500 shrink-0">
                                                    · Đã thêm
                                                </span>
                                            } @else if (app.hasOsIntegration) {
                                                <span class="text-xs font-medium text-primary-600 dark:text-primary-400 shrink-0">
                                                    · Đã cài trên máy
                                                </span>
                                            }
                                        </div>
                                        <div class="text-xs text-gray-500 truncate mt-0.5" dir="ltr">
                                            {{ app.url || app.appId }}
                                        </div>
                                        <div class="text-xs text-primary-600 dark:text-primary-400 truncate mt-0.5">
                                            {{ app.browserName || 'Google Chrome' }} · {{ formatProfileLabel(app) }}
                                        </div>
                                    </div>
                                </div>
                            }
                        }
                    </div>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-between gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <span class="text-[13px] text-gray-500 dark:text-gray-400 truncate">
                    Đã chọn {{ selectedIds.size }} / {{ filteredApps.length }} ứng dụng
                </span>
                <div class="flex items-center gap-2 shrink-0">
                    <button mat-button type="button" mat-dialog-close>Hủy</button>
                    <button
                        mat-flat-button
                        [color]="'primary'"
                        type="button"
                        (click)="submit()"
                        [disabled]="selectedIds.size === 0"
                    >
                        <mat-icon
                            class="icon-size-4 !text-white"
                            [svgIcon]="'feather:plus'"
                        ></mat-icon>
                        <span class="ml-2">Import ({{ selectedIds.size }})</span>
                    </button>
                </div>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ImportChromeAppsDialog implements OnInit {
    apps: ScannedChromeApp[] = [];
    loading: boolean = false;
    errorMessage: string = '';
    searchQuery: string = '';
    selectedProfile: string = '';
    showDefaultApps: boolean = false;
    selectedIds: Set<string> = new Set<string>();
    private existingKeys: Set<string> = new Set<string>();

    constructor(
        public dialogRef: MatDialogRef<ImportChromeAppsDialog>,
        @Inject(MAT_DIALOG_DATA) public data: ImportChromeAppsDialogData,
        private cd: ChangeDetectorRef,
    ) {}

    ngOnInit(): void {
        this.indexExistingTools();
        this.scanApps();
    }

    private getBridge(): any {
        return (window as any).electron || (window as any).electronAPI || null;
    }

    private indexExistingTools(): void {
        this.existingKeys.clear();
        const existing = Array.isArray(this.data?.existingTools) ? this.data.existingTools : [];
        for (const t of existing) {
            if (t?.chromeApp) {
                const key = this.makeAppKey(t.chromeApp.browserId, t.chromeApp.profileDirectory, t.chromeApp.appId || t.url);
                this.existingKeys.add(key);
            }
        }
    }

    private makeAppKey(browserId?: string, profileDir?: string, appIdOrUrl?: string): string {
        return `${String(browserId || 'chrome').toLowerCase()}::${String(profileDir || 'Default').toLowerCase()}::${String(appIdOrUrl || '').trim().toLowerCase()}`;
    }

    isAlreadyImported(app: ScannedChromeApp): boolean {
        const key = this.makeAppKey(app.browserId, app.profileDirectory, app.appId || app.url);
        return this.existingKeys.has(key);
    }

    get defaultAppsCount(): number {
        return this.apps.filter((a) => !!a.isDefaultApp).length;
    }

    get profiles(): { key: string; label: string }[] {
        const map = new Map<string, string>();
        for (const a of this.apps) {
            const key = `${a.browserId || 'chrome'}::${a.profileDirectory || 'Default'}`;
            if (!map.has(key)) {
                map.set(key, this.formatProfileLabel(a));
            }
        }
        return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
    }

    get filteredApps(): ScannedChromeApp[] {
        const q = this.searchQuery.trim().toLowerCase();
        return this.apps.filter((a) => {
            if (!this.showDefaultApps && a.isDefaultApp) return false;
            if (this.selectedProfile) {
                const pk = `${a.browserId || 'chrome'}::${a.profileDirectory || 'Default'}`;
                if (pk !== this.selectedProfile) return false;
            }
            if (q) {
                const hay = [
                    a.name,
                    a.url,
                    a.profileName,
                    a.profileDirectory,
                    a.profileEmail,
                    a.browserName,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    formatProfileLabel(app: ScannedChromeApp): string {
        const name = (app.profileName || '').trim();
        const dir = (app.profileDirectory || 'Default').trim();
        const email = (app.profileEmail || '').trim();
        if (name && name.toLowerCase() !== dir.toLowerCase()) {
            return email ? `${name} (${email})` : `${name} (${dir})`;
        }
        return email ? `${dir} (${email})` : dir;
    }

    getIcon(app: ScannedChromeApp): string {
        if (app.icon && app.icon.trim()) return app.icon;
        try {
            if (app.url) {
                const host = new URL(app.url).hostname;
                return `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
            }
        } catch (_) {}
        return './assets/images/logo/favicon.svg';
    }

    isSelected(app: ScannedChromeApp): boolean {
        return this.selectedIds.has(app.id);
    }

    setSelected(app: ScannedChromeApp, checked: boolean): void {
        if (this.isAlreadyImported(app)) return;
        if (checked) this.selectedIds.add(app.id);
        else this.selectedIds.delete(app.id);
    }

    toggleSelect(app: ScannedChromeApp): void {
        if (this.isAlreadyImported(app)) return;
        this.setSelected(app, !this.isSelected(app));
    }

    async scanApps(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.scanChromeApps) {
            this.errorMessage = 'Tính năng quét Chrome Apps chỉ hoạt động trên ứng dụng Desktop (Electron).';
            this.cd.detectChanges();
            return;
        }
        this.loading = true;
        this.errorMessage = '';
        this.cd.detectChanges();
        try {
            const res = await bridge.scanChromeApps();
            if (res?.success && Array.isArray(res.apps)) {
                this.apps = res.apps;
                const hasUserApp = this.apps.some((a) => !a.isDefaultApp);
                if (!hasUserApp && this.apps.length > 0) {
                    this.showDefaultApps = true;
                }
            } else {
                this.apps = [];
                this.errorMessage = res?.error || 'Không thể quét danh sách ứng dụng Chrome.';
            }
        } catch (err: any) {
            this.apps = [];
            this.errorMessage = err?.message || 'Lỗi khi quét ứng dụng Chrome.';
        } finally {
            this.loading = false;
            this.cd.detectChanges();
        }
    }

    async pickShortcutFile(): Promise<void> {
        const bridge = this.getBridge();
        if (!bridge?.pickChromeAppShortcut) {
            this.errorMessage = 'Tính năng chọn file shortcut chỉ hoạt động trên ứng dụng Desktop (Electron).';
            this.cd.detectChanges();
            return;
        }
        this.errorMessage = '';
        try {
            const res = await bridge.pickChromeAppShortcut();
            if (res?.canceled) return;
            if (!res?.success || !res?.app) {
                this.errorMessage = res?.error || 'Không đọc được shortcut Chrome App đã chọn.';
                this.cd.detectChanges();
                return;
            }
            const picked: ScannedChromeApp = res.app;
            const idx = this.apps.findIndex((a) => a.id === picked.id);
            if (idx === -1) {
                this.apps = [picked, ...this.apps];
            } else {
                this.apps[idx] = { ...this.apps[idx], ...picked };
            }
            if (!this.isAlreadyImported(picked)) {
                this.selectedIds.add(picked.id);
            }
            this.cd.detectChanges();
        } catch (err: any) {
            this.errorMessage = err?.message || 'Lỗi khi đọc shortcut đã chọn.';
            this.cd.detectChanges();
        }
    }

    submit(): void {
        const chosen = this.apps.filter((a) => this.selectedIds.has(a.id) && !this.isAlreadyImported(a));
        if (!chosen.length) return;
        this.dialogRef.close(chosen);
    }
}
