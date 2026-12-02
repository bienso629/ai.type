import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

export type AppUpdateStage =
    | 'idle'
    | 'checking'
    | 'available'
    | 'up-to-date'
    | 'downloading'
    | 'verifying'
    | 'downloaded'
    | 'installing'
    | 'dev-ready'
    | 'error';

export interface AppUpdateAsset {
    fileId: string;
    fileName: string;
    ext: string;
    sizeBytes: number;
    sha512?: string | null;
    downloadUrl: string;
    source?: string;
}

export interface AppUpdateState {
    stage: AppUpdateStage;
    hasUpdate: boolean;
    currentVersion: string;
    remoteVersion: string | null;
    asset: AppUpdateAsset | null;
    releaseNotes: string;
    folderUrl: string;
    percent: number;
    downloadedBytes: number;
    totalBytes: number;
    speedBytesPerSec: number;
    etaSeconds: number | null;
    downloadedPath: string | null;
    message: string;
    error: string | null;
    isPackaged: boolean;
    platform: string;
    arch: string;
    manual: boolean;
    checkedAt: string | null;
}

const DEFAULT_STATE: AppUpdateState = {
    stage: 'idle',
    hasUpdate: false,
    currentVersion: '',
    remoteVersion: null,
    asset: null,
    releaseNotes: '',
    folderUrl:
        'https://drive.google.com/drive/folders/1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr?usp=sharing',
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    downloadedPath: null,
    message: '',
    error: null,
    isPackaged: true,
    platform: '',
    arch: '',
    manual: false,
    checkedAt: null,
};

@Injectable({
    providedIn: 'root',
})
export class AppUpdateService implements OnDestroy {
    private readonly _state$ = new BehaviorSubject<AppUpdateState>({
        ...DEFAULT_STATE,
    });
    private readonly _modalVisible$ = new BehaviorSubject<boolean>(false);

    readonly state$ = this._state$.asObservable();
    readonly modalVisible$ = this._modalVisible$.asObservable();

    private _unsubscribeElectron: (() => void) | null = null;
    private _dismissedVersion: string | null = null;
    private _initialized = false;

    constructor(
        private _ngZone: NgZone,
        private _toastr: ToastrService,
    ) {
        this._init();
    }

    get isElectron(): boolean {
        const el = (window as any)?.electron;
        return Boolean(el && typeof el.checkForUpdates === 'function');
    }

    get currentState(): AppUpdateState {
        return this._state$.value;
    }

    private _init(): void {
        if (this._initialized || !this.isElectron) return;
        this._initialized = true;

        const el = (window as any).electron;
        if (typeof el.onUpdateStatus === 'function') {
            this._unsubscribeElectron = el.onUpdateStatus(
                (next: Partial<AppUpdateState>) => {
                    this._ngZone.run(() => this._handleStatusUpdate(next));
                },
            );
        }

        if (typeof el.getUpdateState === 'function') {
            el.getUpdateState()
                .then((initial: Partial<AppUpdateState>) => {
                    if (initial && typeof initial === 'object') {
                        this._ngZone.run(() =>
                            this._handleStatusUpdate(initial, true),
                        );
                    }
                })
                .catch(() => {});
        }
    }

    private _handleStatusUpdate(
        incoming: Partial<AppUpdateState>,
        isInitialSync: boolean = false,
    ): void {
        const prev = this._state$.value;
        const merged: AppUpdateState = {
            ...prev,
            ...incoming,
        };
        this._state$.next(merged);

        if (merged.stage === 'available' && merged.hasUpdate && merged.remoteVersion) {
            if (
                merged.manual ||
                this._dismissedVersion !== merged.remoteVersion
            ) {
                this._modalVisible$.next(true);
            }
            return;
        }

        if (
            merged.stage === 'downloading' ||
            merged.stage === 'verifying' ||
            merged.stage === 'installing' ||
            merged.stage === 'downloaded' ||
            merged.stage === 'dev-ready'
        ) {
            this._modalVisible$.next(true);
            return;
        }

        if (!isInitialSync && merged.stage === 'up-to-date' && merged.manual) {
            this._modalVisible$.next(false);
            this._toastr.info(
                merged.message ||
                    `Bạn đang dùng phiên bản mới nhất AI.Type v${merged.currentVersion}.`,
                'Kiểm tra cập nhật',
            );
            return;
        }

        if (!isInitialSync && merged.stage === 'error') {
            if (merged.manual || this._modalVisible$.value) {
                this._modalVisible$.next(true);
            }
        }
    }

    async checkForUpdates(manual: boolean = true): Promise<AppUpdateState | null> {
        if (!this.isElectron) return null;
        if (manual) {
            this._dismissedVersion = null;
        }
        try {
            const res = await (window as any).electron.checkForUpdates(manual);
            return res || this._state$.value;
        } catch (err: any) {
            const msg = err?.message || 'Không thể kiểm tra cập nhật.';
            this._handleStatusUpdate({
                stage: 'error',
                error: msg,
                manual,
                message: msg,
            });
            return this._state$.value;
        }
    }

    async startUpdate(forceRefresh: boolean = false): Promise<void> {
        if (!this.isElectron) return;
        this._modalVisible$.next(true);
        try {
            await (window as any).electron.startUpdate({
                autoInstall: true,
                forceRefresh,
            });
        } catch (err: any) {
            const msg = err?.message || 'Lỗi khi tải bản cập nhật.';
            this._handleStatusUpdate({
                stage: 'error',
                error: msg,
                manual: true,
                message: msg,
            });
        }
    }

    async cancelUpdate(): Promise<void> {
        if (!this.isElectron) return;
        try {
            await (window as any).electron.cancelUpdate();
        } catch (_) {}
    }

    async installUpdate(): Promise<void> {
        if (!this.isElectron) return;
        try {
            await (window as any).electron.installUpdate();
        } catch (err: any) {
            const msg = err?.message || 'Không thể cài đặt bản cập nhật.';
            this._handleStatusUpdate({
                stage: 'error',
                error: msg,
                manual: true,
                message: msg,
            });
        }
    }

    async openDriveFolder(): Promise<void> {
        const el = (window as any)?.electron;
        if (el && typeof el.openDownloadDrive === 'function') {
            await el.openDownloadDrive();
        } else {
            window.open(this._state$.value.folderUrl, '_blank');
        }
    }

    openModal(refreshIfIdle: boolean = false): void {
        this._modalVisible$.next(true);
        if (refreshIfIdle && this.isElectron) {
            const st = this._state$.value;
            if (
                st.stage === 'available' ||
                st.stage === 'error' ||
                st.stage === 'idle' ||
                st.stage === 'up-to-date'
            ) {
                void this.checkForUpdates(true);
            }
        }
    }

    dismissModal(): void {
        const st = this._state$.value;
        if (st.stage === 'verifying' || st.stage === 'installing') {
            return;
        }
        if (st.remoteVersion) {
            this._dismissedVersion = st.remoteVersion;
        }
        this._modalVisible$.next(false);
    }

    formatBytes(bytes: number): string {
        const val = Number(bytes || 0);
        if (val <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const idx = Math.min(
            units.length - 1,
            Math.floor(Math.log(val) / Math.log(1024)),
        );
        const num = val / Math.pow(1024, idx);
        return `${num >= 100 ? num.toFixed(0) : num.toFixed(1)} ${units[idx]}`;
    }

    formatEta(seconds: number | null): string {
        if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
            return '';
        }
        if (seconds < 60) return `còn khoảng ${Math.ceil(seconds)} giây`;
        const mins = Math.floor(seconds / 60);
        const secs = Math.round(seconds % 60);
        return `còn khoảng ${mins} phút ${secs} giây`;
    }

    ngOnDestroy(): void {
        if (this._unsubscribeElectron) {
            this._unsubscribeElectron();
            this._unsubscribeElectron = null;
        }
    }
}
