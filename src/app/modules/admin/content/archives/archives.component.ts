import {
    ChangeDetectorRef,
    Component,
    HostListener,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
    TemplateRef,
    ChangeDetectionStrategy,
} from '@angular/core';
import { DomSanitizer, SafeUrl, Title } from '@angular/platform-browser';
import { GoogleGenAI } from '@google/genai';
import {
    ColumnMode,
    DatatableComponent,
    SelectionType,
} from '@swimlane/ngx-datatable';
import { UserService } from 'app/core/user/user.service';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { User } from 'app/core/user/user.types';
import { CrawlService } from 'app/_services/crawl';
import { Clipboard } from '@angular/cdk/clipboard';
import { Observable, Subject, forkJoin, of, takeUntil, firstValueFrom } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { ToastrService } from 'ngx-toastr';
import { FuseConfigService } from '@fuse/services/config/config.service';
import { AppConfig } from 'app/core/config/app.config';
import { FuseMediaWatcherService } from '@fuse/services/media-watcher';
import { ForumService } from 'app/_services/forum';
import { BlogService } from 'app/_services/blog';
import { FormControl } from '@angular/forms';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { Router } from '@angular/router';
import { Page, PageInfo } from 'app/core/navigation/navigation.types';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { MatDialog } from '@angular/material/dialog';
import { GenaiService } from 'app/genai.service';
import { GoogleFlowWebToolsService } from 'app/_services/google-flow-webtools.service';
import { ArticlePasswordDialog } from '../ai-writer/tools/article-password-dialog';
import * as CryptoJS from 'crypto-js';
import {
    tryDecryptWithMasterFallback,
    decryptPbkdf2AesCbc,
    isMasterKey,
} from 'app/core/auth/crypto.helper';

import {
    UserSettingsService,
    getSettings,
    isAutoSaveLocalEnabled,
} from 'app/_services/user-settings.service';

@Component({
    selector: 'archives',
    styleUrls: ['./archives.component.scss'],
    templateUrl: './archives.component.html',
    providers: [CrawlService, ForumService, BlogService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AIArchiveComponent implements OnInit, OnDestroy {
    private static _sessionRowsCache: Record<string, { masterRows: any[]; actualTotal: number }> = {};

    user: User;
    config: AppConfig;

    rows = [];
    totalElements: number;
    actualTotalElements: number = 0;
    get realTotalCount(): number {
        const realDocs = (this.masterLoadedRows || []).filter(
            (doc: any) => doc && !doc.isGroupHeader && doc.uuid,
        );
        if (this.selectedCollections && this.selectedCollections.length > 0) {
            return realDocs.length;
        }
        if (this.keyword && this.keyword.toString().trim().length > 0) {
            return realDocs.length;
        }
        return this.actualTotalElements > 0
            ? this.actualTotalElements
            : realDocs.length;
    }
    get selectedCountReal(): number {
        return (this.selected || []).filter(
            (item) => item && !item.isGroupHeader && item.uuid,
        ).length;
    }
    apiFetchedCount: number = 0;
    pageNumber: number = 0;
    isLoading: boolean = false;
    isGeneratingCollectionScript: boolean = false;
    cache: Record<string, boolean> = {};
    cachePageSize = 0;
    keyword: String = '';
    dateGroupOptions = [
        'Tất cả thời gian',
        'Hôm nay',
        'Hôm qua',
        '7 ngày qua',
        '30 ngày qua',
        'Cũ hơn',
    ];
    selectedDateGroup: string = 'Tất cả thời gian';
    allRowsBackup: any[] = null;
    masterLoadedRows: any[] = [];
    uuids: any[] = [];
    page: Page = {
        pageNumber: 0,
        size: 30,
        totalElements: 0,
        totalPages: 0,
    };
    currentBookmark: string = null;

    authors = new FormControl([]);
    selectedToppings = [];
    following_users = [];

    @ViewChild(DatatableComponent) table: DatatableComponent;
    selected = [];
    ColumnMode = ColumnMode;
    SelectionType = SelectionType;
    isMobile: boolean = false;

    selectedCollections: any;
    collections: any[] = [];

    @ViewChild('bulkEditDialog') bulkEditDialogTemplate: TemplateRef<any>;
    @ViewChild('bulkVideoDialog') bulkVideoDialogTemplate: TemplateRef<any>;
    @ViewChild('inviteDialog') inviteDialogTemplate: TemplateRef<any>;
    inviteDialogRef: any;
    inviteRow: any = null;
    bulkEditPrompt: string = '';
    bulkEditImageBase64: string = null;
    bulkEditDialogRef: any;
    bulkEditInProgress: boolean = false;
    bulkEditProgress: number = 0;
    bulkEditTotal: number = 0;
    bulkEditStatusText: string = '';

    // ── Bulk Video Generation State ──
    bulkVideoDialogRef: any = null;
    bulkVideoEngine: 'google_flow' | 'default' = 'google_flow';
    private _bulkVideoFlowProjectKey: string = '';
    private _bulkVideoFlowProjectUrl: string = '';
    bulkVideoViewMode: 'config' | 'progress' = 'config';
    bulkVideoTargets: any[] = [];
    bulkVideoAspectRatio: string = '9:16';
    bulkVideoResolution: string = '720p';
    bulkVideoDuration: number = 10;
    bulkVideoPrompt: string = '';
    bulkVideoConcurrency: number = 2;
    bulkVideoFiles: Array<{
        id: string;
        file: File;
        name: string;
        size: number;
        mimeType: string;
        kind: 'image' | 'video' | 'audio' | 'document';
        previewUrl?: string;
        dataUrl?: string;
        rawBase64?: string;
        textContent?: string;
    }> = [];
    bulkVideoInProgress: boolean = false;
    bulkVideoCancelRequested: boolean = false;
    bulkVideoTotal: number = 0;
    bulkVideoItems: Array<{
        uuid: string;
        title: string;
        row: any;
        status: 'pending' | 'running' | 'done' | 'error' | 'cancelled';
        statusText: string;
        videoUrl?: string;
        previewSafeUrl?: SafeUrl;
        localPath?: string;
        showPreview?: boolean;
    }> = [];
    private _bulkVideoBlobUrls: string[] = [];

    readonly bulkVideoAspectRatioOptions = [
        { value: '21:9', label: '21:9', iconW: 22, iconH: 10 },
        { value: '16:9', label: '16:9', iconW: 20, iconH: 12 },
        { value: '4:3', label: '4:3', iconW: 18, iconH: 14 },
        { value: '1:1', label: '1:1', iconW: 15, iconH: 15 },
        { value: '3:4', label: '3:4', iconW: 14, iconH: 18 },
        { value: '9:16', label: '9:16', iconW: 12, iconH: 20 },
    ];

    readonly bulkVideoResolutionOptions = [
        { value: '480p', label: '480P' },
        { value: '720p', label: '720P' },
        { value: '1080p', label: '1080P' },
        { value: '4k', label: '4K' },
    ];

    readonly bulkVideoConcurrencyOptions = [
        { value: 1, label: 'Tuần tự (1)' },
        { value: 2, label: 'Song song (2)' },
        { value: 3, label: 'Nhanh (3)' },
    ];

    readonly bulkVideoDurationTicks = [0, 5, 10, 15, 20, 25, 30];


    get isElectronEnv(): boolean {
        return Boolean((window as any)?.electron?.invoke);
    }

    get isBulkVideoGoogleFlow(): boolean {
        return this.isElectronEnv && this.bulkVideoEngine === 'google_flow';
    }

    setBulkVideoEngine(engine: 'google_flow' | 'default'): void {
        if (this.bulkVideoInProgress) return;
        this.bulkVideoEngine = engine === 'google_flow' ? 'google_flow' : 'default';
        if (this.bulkVideoEngine === 'google_flow') {
            this.bulkVideoConcurrency = 1;
        }
        this.persistBulkVideoPreferences();
        this.cd.markForCheck();
    }

    get bulkVideoFinishedCount(): number {
        return (this.bulkVideoItems || []).filter(
            (i) => i.status === 'done' || i.status === 'error' || i.status === 'cancelled',
        ).length;
    }

    get bulkVideoSuccessCount(): number {
        return (this.bulkVideoItems || []).filter((i) => i.status === 'done').length;
    }

    get bulkVideoFailCount(): number {
        return (this.bulkVideoItems || []).filter((i) => i.status === 'error').length;
    }

    get bulkVideoProgressPercent(): number {
        if (!this.bulkVideoTotal || this.bulkVideoTotal <= 0) return 0;
        return Math.min(100, Math.round((this.bulkVideoFinishedCount / this.bulkVideoTotal) * 100));
    }

    permissionText2Voice: boolean = false;

    /* Sticky: tập hợp uuid các bài viết được ghim (đồng bộ 3 lớp: localStorage + file dùng chung Electron + profile.settings trên server) */
    stickyUuids: Set<string> = new Set<string>();
    private _loadedStickyUsername: string = '';
    private _stickyUpdatedAt: number = 0;
    private _stickyPreloadedForCurrentQuery: boolean = false;
    private _migratedLocalStickyToServer: boolean = false;
    private _loadedWithAutoSaveLocal: boolean | null = null;
    private _preloadStickyInFlightKey: string = '';

    private stickyStorageKey(username?: string): string {
        return 'archives_sticky_' + (username || this.getCurrentUsername());
    }

    private stickyTimestampKey(username?: string): string {
        return 'archives_sticky_ts_' + (username || this.getCurrentUsername());
    }

    private normalizeStickyList(raw: any): string[] {
        if (!Array.isArray(raw)) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of raw) {
            if (typeof item === 'string') {
                const clean = item.trim();
                if (clean && !seen.has(clean)) {
                    seen.add(clean);
                    out.push(clean);
                }
            }
        }
        return out;
    }

    private saveStickyToLocalStorage(
        stickyArr: string[],
        updatedAt: number,
        username?: string,
    ): void {
        try {
            const uname = username || this.getCurrentUsername();
            localStorage.setItem(
                this.stickyStorageKey(uname),
                JSON.stringify(stickyArr),
            );
            localStorage.setItem(
                this.stickyTimestampKey(uname),
                String(updatedAt || 0),
            );
        } catch (e) {
            /* ignore quota errors */
        }
    }

    private syncStickyToSharedDisk(
        stickyArr: string[],
        updatedAt: number,
        username?: string,
    ): void {
        const electron = (window as any)?.electron;
        if (!electron?.saveLocalStickyArticles) return;
        const uname = username || this.getCurrentUsername();
        if (!uname) return;
        electron
            .saveLocalStickyArticles({
                username: uname,
                uuids: stickyArr,
                updatedAt,
            })
            .then((res: any) => {
                if (!res || res.success === false) {
                    console.warn('[Archives Sticky] saveLocalStickyArticles failed:', res);
                }
            })
            .catch((err: any) => {
                console.warn('[Archives Sticky] saveLocalStickyArticles IPC error:', err);
            });
    }

    private syncStickyToServerProfile(
        stickyArr: string[],
        updatedAt?: number,
        username?: string,
    ): void {
        const uname = username || this.getCurrentUsername();
        if (!uname || !this._userSettingsService) return;
        const ts = updatedAt || this._stickyUpdatedAt || Date.now();
        console.info('[Archives Sticky] Syncing stickyArticles to server profile:', {
            username: uname,
            stickyArr,
            updatedAt: ts,
        });
        this._userSettingsService.savePartial(
            { stickyArticles: stickyArr, stickyArticlesUpdatedAt: ts },
            uname,
        );
    }

    /**
     * Hợp nhất danh sách Sticky đến từ nguồn ngoài (server profile hoặc file dùng chung Electron)
     * theo mốc thời gian (updatedAt) để không bao giờ bị dữ liệu cũ/rỗng ghi đè mất thao tác ghim mới.
     */
    private applyIncomingSticky(
        rawList: any,
        rawUpdatedAt: any,
        source: 'server' | 'disk',
        username?: string,
    ): void {
        const uname = username || this.getCurrentUsername();
        if (!uname || uname !== this.getCurrentUsername()) return;

        const incoming = this.normalizeStickyList(rawList);
        const incomingTs = Number(rawUpdatedAt) > 0 ? Number(rawUpdatedAt) : 0;
        const currentArr = Array.from(this.stickyUuids);
        const prevKey = [...currentArr].sort().join(',');
        const nextKey = [...incoming].sort().join(',');

        // 1. Nguồn đến mới hơn rõ rệt -> chấp nhận nguồn đến
        if (incomingTs > this._stickyUpdatedAt) {
            this._stickyUpdatedAt = incomingTs;
            this.stickyUuids = new Set<string>(incoming);
            this.saveStickyToLocalStorage(incoming, incomingTs, uname);
            if (source === 'server') {
                this.syncStickyToSharedDisk(incoming, incomingTs, uname);
            } else if (source === 'disk' && this._userSettingsService?.isLoaded()) {
                this.syncStickyToServerProfile(incoming, incomingTs, uname);
            }
            if (prevKey !== nextKey) {
                if (this.masterLoadedRows && this.masterLoadedRows.length > 0) {
                    this.refreshRowsWithSticky();
                }
                if (!isAutoSaveLocalEnabled() && this.stickyUuids.size > 0) {
                    this.preloadMissingStickyServerDocs();
                }
            }
            return;
        }

        // 2. Dữ liệu cục bộ hiện tại mới hơn nguồn đến -> tuyệt đối không xóa, đẩy ngược bản mới hơn ra ngoài
        if (this._stickyUpdatedAt > incomingTs) {
            if (prevKey !== nextKey) {
                if (source === 'server' && this._userSettingsService?.isLoaded()) {
                    this.syncStickyToServerProfile(
                        currentArr,
                        this._stickyUpdatedAt,
                        uname,
                    );
                } else if (source === 'disk') {
                    this.syncStickyToSharedDisk(
                        currentArr,
                        this._stickyUpdatedAt,
                        uname,
                    );
                }
            }
            return;
        }

        // 3. Cả hai cùng chưa có mốc thời gian (dữ liệu cũ)
        if (incoming.length > 0 && currentArr.length === 0) {
            this.stickyUuids = new Set<string>(incoming);
            this.saveStickyToLocalStorage(incoming, 0, uname);
            if (source === 'server') {
                this.syncStickyToSharedDisk(incoming, 0, uname);
            }
            if (this.masterLoadedRows && this.masterLoadedRows.length > 0) {
                this.refreshRowsWithSticky();
            }
            if (!isAutoSaveLocalEnabled() && this.stickyUuids.size > 0) {
                this.preloadMissingStickyServerDocs();
            }
        } else if (currentArr.length > 0 && incoming.length === 0) {
            // Không xóa danh sách đang có chỉ vì nguồn bên kia rỗng
            const ts = Date.now();
            this._stickyUpdatedAt = ts;
            this.saveStickyToLocalStorage(currentArr, ts, uname);
            if (source === 'server' && this._userSettingsService?.isLoaded()) {
                this.syncStickyToServerProfile(currentArr, ts, uname);
            } else if (source === 'disk') {
                this.syncStickyToSharedDisk(currentArr, ts, uname);
            }
        }
    }

    private loadSharedDiskStickyState(username?: string): void {
        const electron = (window as any)?.electron;
        if (!electron?.getLocalStickyArticles) return;
        const uname = username || this.getCurrentUsername();
        if (!uname) return;
        electron
            .getLocalStickyArticles({ username: uname })
            .then((res: any) => {
                console.info('[Archives Sticky] loadSharedDiskStickyState:', {
                    username: uname,
                    res,
                });
                if (res && res.success && Array.isArray(res.uuids)) {
                    this.applyIncomingSticky(
                        res.uuids,
                        res.updatedAt,
                        'disk',
                        uname,
                    );
                }
            })
            .catch((err: any) => {
                console.warn('[Archives Sticky] getLocalStickyArticles IPC error:', err);
            });
    }

    loadStickyState(): void {
        try {
            const currentUname = this.getCurrentUsername();
            this._loadedStickyUsername = currentUname;

            const raw = localStorage.getItem(this.stickyStorageKey(currentUname));
            const parsed = raw ? JSON.parse(raw) : [];
            const localArr = this.normalizeStickyList(parsed);
            const rawTs = Number(
                localStorage.getItem(this.stickyTimestampKey(currentUname)) || 0,
            );
            this._stickyUpdatedAt = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : 0;
            this.stickyUuids = new Set<string>(localArr);

            const settings = getSettings();
            if (
                this._userSettingsService?.isLoaded() &&
                Array.isArray(settings?.stickyArticles)
            ) {
                this.applyIncomingSticky(
                    settings.stickyArticles,
                    settings.stickyArticlesUpdatedAt,
                    'server',
                    currentUname,
                );
            } else if (
                localArr.length > 0 &&
                this._userSettingsService?.isLoaded() &&
                !this._migratedLocalStickyToServer
            ) {
                this._migratedLocalStickyToServer = true;
                const ts = this._stickyUpdatedAt || Date.now();
                this._stickyUpdatedAt = ts;
                this.saveStickyToLocalStorage(localArr, ts, currentUname);
                this.syncStickyToServerProfile(localArr, ts, currentUname);
            }

            console.info('[Archives Sticky] loadStickyState:', {
                username: currentUname,
                localArr,
                localTs: this._stickyUpdatedAt,
                serverLoaded: !!this._userSettingsService?.isLoaded(),
                serverSticky: settings?.stickyArticles,
                activeSticky: Array.from(this.stickyUuids),
            });
        } catch (e) {
            this.stickyUuids = new Set<string>();
            this._stickyUpdatedAt = 0;
        }
    }

    persistStickyState(): void {
        const username = this.getCurrentUsername();
        const stickyArr = Array.from(this.stickyUuids);
        const ts = Math.max(Date.now(), this._stickyUpdatedAt + 1);
        this._stickyUpdatedAt = ts;
        this.saveStickyToLocalStorage(stickyArr, ts, username);
        this.syncStickyToSharedDisk(stickyArr, ts, username);
        this.syncStickyToServerProfile(stickyArr, ts, username);
    }

    isTaskSticky(row: any): boolean {
        return !!(row && row.uuid && this.stickyUuids.has(row.uuid));
    }

    getStickyCount(): number {
        return this.stickyUuids.size;
    }

    /** Số bài TRONG SỐ ĐANG CHỌN thực sự đang được ghim (dùng cho nút Bỏ ghim) */
    getSelectedStickyCount(): number {
        if (!this.selected || this.selected.length === 0) return 0;
        return this.selected.filter(
            (r: any) => r && r.uuid && this.stickyUuids.has(r.uuid),
        ).length;
    }

    toggleRowSticky(row: any, event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!row || !row.uuid) return;
        if (this.stickyUuids.has(row.uuid)) {
            this.stickyUuids.delete(row.uuid);
            this.toastr.success(`Đã bỏ ghim bài viết ${row.uuid}.`);
        } else {
            this.stickyUuids.add(row.uuid);
            this.toastr.success(`Đã ghim bài viết ${row.uuid} lên đầu danh sách.`);
        }
        this.persistStickyState();
        this.refreshRowsWithSticky();
    }

    /**
     * Ghim / bỏ ghim hàng loạt các bài viết đang chọn.
     * sticky = true  : ghim tất cả bài đã chọn
     * sticky = false : bỏ ghim tất cả bài đã chọn
     */
    markSelectedSticky(sticky: boolean): void {
        if (!this.selected || this.selected.length === 0) return;
        let changed = 0;
        this.selected.forEach((r: any) => {
            if (r && r.uuid) {
                if (sticky && !this.stickyUuids.has(r.uuid)) {
                    this.stickyUuids.add(r.uuid);
                    changed++;
                } else if (!sticky && this.stickyUuids.has(r.uuid)) {
                    this.stickyUuids.delete(r.uuid);
                    changed++;
                }
            }
        });
        if (changed === 0) {
            this.toastr.info(
                sticky
                    ? 'Các bài viết đã chọn đều đang được ghim.'
                    : 'Các bài viết đã chọn đều không được ghim.',
            );
            return;
        }
        this.persistStickyState();
        this.refreshRowsWithSticky();
        this.toastr.success(
            sticky
                ? `Đã ghim ${changed} bài viết quan trọng lên đầu danh sách.`
                : `Đã bỏ ghim ${changed} bài viết.`,
        );
    }

    /**
     * Xây dựng lại rows từ masterLoadedRows, đảm bảo bài sticky
     * nằm trên đầu từng nhóm ngày và row header đếm đúng số lượng.
     */
    refreshRowsWithSticky(): void {
        // Neu dang loc theo ngay, giu nguyen bo loc sau khi ghim/bo ghim
        const filterActive =
            this.selectedDateGroup &&
            this.selectedDateGroup !== 'Tất cả thời gian';
        if (filterActive) {
            const allDocs =
                this.masterLoadedRows && this.masterLoadedRows.length > 0
                    ? this.masterLoadedRows
                    : this.allRowsBackup
                      ? this.allRowsBackup.filter(
                            (r) => r && r.uuid && !r.isGroupHeader,
                        )
                      : [];
            const filtered = allDocs.filter(
                (row) =>
                    row &&
                    !row.isGroupHeader &&
                    this.getDateGroup(row) === this.selectedDateGroup,
            );
            this.rows = this.groupRowsWithHeaders(filtered);
        } else {
            this.rows = [
                ...this.groupRowsWithHeaders(this.masterLoadedRows || []),
            ];
        }
        this.totalElements =
            this.actualTotalElements > 0
                ? this.actualTotalElements
                : this.rows.length;
        // Bắt buộc detectChanges TRƯỚC để ngx-datatable nhận mảng rows mới rồi mới tính lại layout virtual scroll
        this.cd.detectChanges();
        if (this.table) {
            this.table.recalculatePages();
            this.table.recalculate();
            (this.table as any).bodyComponent?.recalcLayout?.();
        }
        this.cd.detectChanges();
    }

    /* Completed: tập hợp uuid các bài viết đã hoàn thành (đồng bộ qua localStorage + UserSettingsService mã hóa local/disk) */
    completedUuids: Set<string> = new Set<string>();
    private _loadedCompletedUsername: string = '';
    private _completedUpdatedAt: number = 0;
    private _migratedLocalCompletedToSettings: boolean = false;

    private completedStorageKey(username?: string): string {
        return 'archives_completed_' + (username || this.getCurrentUsername());
    }

    private completedTimestampKey(username?: string): string {
        return 'archives_completed_ts_' + (username || this.getCurrentUsername());
    }

    private saveCompletedToLocalStorage(
        completedArr: string[],
        updatedAt: number,
        username?: string,
    ): void {
        try {
            const uname = username || this.getCurrentUsername();
            localStorage.setItem(
                this.completedStorageKey(uname),
                JSON.stringify(completedArr),
            );
            localStorage.setItem(
                this.completedTimestampKey(uname),
                String(updatedAt || 0),
            );
        } catch (e) {
            /* ignore quota errors */
        }
    }

    private syncCompletedToSettings(
        completedArr: string[],
        updatedAt?: number,
        username?: string,
    ): void {
        const uname = username || this.getCurrentUsername();
        if (!uname || !this._userSettingsService) return;
        const ts = updatedAt || this._completedUpdatedAt || Date.now();
        this._userSettingsService.savePartial(
            { completedArticles: completedArr, completedArticlesUpdatedAt: ts },
            uname,
        );
    }

    private applyIncomingCompleted(
        rawList: any,
        rawUpdatedAt: any,
        username?: string,
    ): void {
        const uname = username || this.getCurrentUsername();
        if (!uname || uname !== this.getCurrentUsername()) return;

        const incoming = this.normalizeStickyList(rawList);
        const incomingTs = Number(rawUpdatedAt) > 0 ? Number(rawUpdatedAt) : 0;
        const currentArr = Array.from(this.completedUuids);
        const prevKey = [...currentArr].sort().join(',');
        const nextKey = [...incoming].sort().join(',');

        if (incomingTs > this._completedUpdatedAt) {
            this._completedUpdatedAt = incomingTs;
            this.completedUuids = new Set<string>(incoming);
            this.saveCompletedToLocalStorage(incoming, incomingTs, uname);
            if (prevKey !== nextKey) {
                this.cd.markForCheck();
                this.cd.detectChanges();
            }
            return;
        }

        if (this._completedUpdatedAt > incomingTs) {
            if (prevKey !== nextKey && this._userSettingsService?.isLoaded()) {
                this.syncCompletedToSettings(
                    currentArr,
                    this._completedUpdatedAt,
                    uname,
                );
            }
            return;
        }

        if (incoming.length > 0 && currentArr.length === 0) {
            this.completedUuids = new Set<string>(incoming);
            this.saveCompletedToLocalStorage(incoming, 0, uname);
            this.cd.markForCheck();
            this.cd.detectChanges();
        } else if (currentArr.length > 0 && incoming.length === 0) {
            const ts = Date.now();
            this._completedUpdatedAt = ts;
            this.saveCompletedToLocalStorage(currentArr, ts, uname);
            if (this._userSettingsService?.isLoaded()) {
                this.syncCompletedToSettings(currentArr, ts, uname);
            }
        }
    }

    loadCompletedState(): void {
        try {
            const currentUname = this.getCurrentUsername();
            this._loadedCompletedUsername = currentUname;

            const raw = localStorage.getItem(this.completedStorageKey(currentUname));
            const parsed = raw ? JSON.parse(raw) : [];
            const localArr = this.normalizeStickyList(parsed);
            const rawTs = Number(
                localStorage.getItem(this.completedTimestampKey(currentUname)) || 0,
            );
            this._completedUpdatedAt = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : 0;
            this.completedUuids = new Set<string>(localArr);

            const settings = getSettings();
            if (
                this._userSettingsService?.isLoaded() &&
                Array.isArray(settings?.completedArticles)
            ) {
                this.applyIncomingCompleted(
                    settings.completedArticles,
                    settings.completedArticlesUpdatedAt,
                    currentUname,
                );
            } else if (
                localArr.length > 0 &&
                this._userSettingsService?.isLoaded() &&
                !this._migratedLocalCompletedToSettings
            ) {
                this._migratedLocalCompletedToSettings = true;
                const ts = this._completedUpdatedAt || Date.now();
                this._completedUpdatedAt = ts;
                this.saveCompletedToLocalStorage(localArr, ts, currentUname);
                this.syncCompletedToSettings(localArr, ts, currentUname);
            }
        } catch (e) {
            this.completedUuids = new Set<string>();
            this._completedUpdatedAt = 0;
        }
    }

    persistCompletedState(): void {
        const username = this.getCurrentUsername();
        const completedArr = Array.from(this.completedUuids);
        const ts = Math.max(Date.now(), this._completedUpdatedAt + 1);
        this._completedUpdatedAt = ts;
        this.saveCompletedToLocalStorage(completedArr, ts, username);
        this.syncCompletedToSettings(completedArr, ts, username);
    }

    isTaskCompleted(row: any): boolean {
        return !!(row && row.uuid && this.completedUuids.has(row.uuid));
    }

    toggleRowCompleted(row: any, event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!row || !row.uuid) return;
        if (this.completedUuids.has(row.uuid)) {
            this.completedUuids.delete(row.uuid);
            this.toastr.success(`Đã bỏ đánh dấu hoàn thành bài viết ${row.uuid}.`);
        } else {
            this.completedUuids.add(row.uuid);
            this.toastr.success(`Đã đánh dấu bài viết ${row.uuid} đã hoàn thành.`);
        }
        this.persistCompletedState();
        this.cd.markForCheck();
        this.cd.detectChanges();
    }

    permissionScriptCommentLike: boolean = false;

    /* END TWO OBJECTS */
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    private getCurrentUsername(): string {
        return (
            this.user?.name ||
            localStorage.getItem('user_name') ||
            localStorage.getItem('username') ||
            'admin'
        );
    }

    onSelect({ selected }) {
        this.selected.splice(0, this.selected.length);
        const validSelected = selected
            ? selected.filter((item: any) => item && !item.isGroupHeader)
            : [];
        this.selected.push(...validSelected);
    }

    deleteSelected() {
        if (!this.selected || this.selected.length === 0) return;

        this.ensureMultipleUnlocked(this.selected, (unlocked) => {
            if (!unlocked) return;

            const dialogRef = this._fuseConfirmationService.open({
                title: 'Xác nhận xóa',
                message: `Bạn có chắc muốn xóa <b>${this.selected.length}</b> bài viết đã chọn? Hành động này không thể hoàn tác.`,
                icon: {
                    show: true,
                    name: 'heroicons_outline:exclamation',
                    color: 'warn',
                },
                actions: {
                    confirm: {
                        show: true,
                        label: 'Xóa ngay',
                        color: 'warn',
                    },
                    cancel: {
                        show: true,
                        label: 'Hủy',
                    },
                },
                dismissible: true,
            });

            dialogRef.afterClosed().subscribe((result) => {
                if (result === 'confirmed') {
                    const uuids = this.selected.map((r: any) => r.uuid);
                    const username = this.getCurrentUsername();

                    // Nếu có bài cục bộ thì gọi Electron xóa khỏi SQLite database local
                    if (
                        (window as any).electron &&
                        (window as any).electron.deleteLocalArticle
                    ) {
                        this.selected.forEach((r: any) => {
                            if (
                                r.is_local ||
                                (r.uuid && r.uuid.startsWith('local_'))
                            ) {
                                (window as any).electron.deleteLocalArticle({
                                    uuid: r.uuid,
                                    username: username,
                                });
                            }
                        });
                    }

                    // Lấy chi tiết từng bài viết trên server để xóa khỏi CouchDB nếu không phải bài chỉ ở local
                    this.selected.forEach((r: any) => {
                        if (!r.is_local) {
                            this._crawlService
                                .detail({ uuid: r.uuid, username: username })
                                .pipe(takeUntil(this._unsubscribeAll))
                                .subscribe({
                                    next: (res: any) => {
                                        if (res && res.success && res.data) {
                                            const fullDoc = res.data;
                                            const payload = {
                                                ...fullDoc,
                                                uuid: fullDoc.uuid || r.uuid,
                                                username: username,
                                                _deleted: true,
                                                trash: true,
                                                new_version: -1,
                                            };
                                            this._crawlService
                                                .archiveUpdate(payload)
                                                .pipe(
                                                    takeUntil(
                                                        this._unsubscribeAll,
                                                    ),
                                                )
                                                .subscribe();
                                        }
                                    },
                                });
                        }
                    });

                    this.toastr.success(`Đã xóa ${uuids.length} bài viết.`);

                    // Cập nhật lại UI (xóa khỏi mảng dữ liệu nội bộ)
                    this.masterLoadedRows = (
                        this.masterLoadedRows || []
                    ).filter(
                        (row: any) =>
                            row && row.uuid && !uuids.includes(row.uuid),
                    );
                    this.rows = this.groupRowsWithHeaders(
                        this.masterLoadedRows,
                    );
                    this.totalElements = this.rows.length;

                    this.cache = {}; // Reset cache
                    this.selected = [];
                    this.cd.detectChanges();

                    // Cập nhật lại selectedCollections để bỏ các bài vừa xóa (nếu đang bật filter)
                    if (
                        this.selectedCollections &&
                        this.selectedCollections.length > 0
                    ) {
                        this.selectedCollections.forEach((col: any) => {
                            if (col.uuid) {
                                if (Array.isArray(col.uuid)) {
                                    col.uuid = col.uuid.filter(
                                        (id: string) => !uuids.includes(id),
                                    );
                                } else if (uuids.includes(col.uuid)) {
                                    col.uuid = null;
                                }
                            }
                        });
                    }

                    // Gỡ khỏi các bộ sưu tập trên server (nếu có)
                    if (
                        this.selectedCollections &&
                        this.selectedCollections.length > 0
                    ) {
                        this.selectedCollections.forEach((col: any) => {
                            uuids.forEach((id: string) => {
                                this._crawlService
                                    .removeCollection({
                                        _id: col._id || col.id,
                                        uuid: id,
                                        username: username,
                                    })
                                    .pipe(takeUntil(this._unsubscribeAll))
                                    .subscribe();
                            });
                        });
                    } else {
                        // Nếu người dùng không chọn cụ thể nhóm nào ở filter, tự tìm nhóm để gỡ
                        uuids.forEach((id: string) => {
                            this._crawlService
                                .nodeInCollection({
                                    uuid: id,
                                    username: username,
                                })
                                .pipe(takeUntil(this._unsubscribeAll))
                                .subscribe((res) => {
                                    if (res && res.success && res.data) {
                                        res.data.forEach((col: any) => {
                                            this._crawlService
                                                .removeCollection({
                                                    _id: col._id || col.id,
                                                    uuid: id,
                                                    username: username,
                                                })
                                                .pipe(
                                                    takeUntil(
                                                        this._unsubscribeAll,
                                                    ),
                                                )
                                                .subscribe();
                                        });
                                    }
                                });
                        });
                    }
                }
            });
        });
    }

    deleteRowArticle(row: any) {
        if (!row || !row.uuid) return;

        this.ensureUnlocked(row, (unlocked) => {
            if (!unlocked) return;

            const dialogRef = this._fuseConfirmationService.open({
                title: 'Xác nhận xóa',
                message: `Bạn có chắc muốn xóa bài viết "<b>${row.title || row.uuid}</b>"? Hành động này không thể hoàn tác.`,
                icon: {
                    show: true,
                    name: 'heroicons_outline:exclamation',
                    color: 'warn',
                },
                actions: {
                    confirm: {
                        show: true,
                        label: 'Xóa ngay',
                        color: 'warn',
                    },
                    cancel: {
                        show: true,
                        label: 'Hủy',
                    },
                },
                dismissible: true,
            });

            dialogRef.afterClosed().subscribe((result) => {
                if (result === 'confirmed') {
                    const uuid = row.uuid;
                    const username = this.getCurrentUsername();

                    if (
                        (window as any).electron &&
                        (window as any).electron.deleteLocalArticle
                    ) {
                        if (
                            row.is_local ||
                            (row.uuid && row.uuid.startsWith('local_'))
                        ) {
                            (window as any).electron.deleteLocalArticle({
                                uuid: row.uuid,
                                username: username,
                            });
                        }
                    }

                    if (!row.is_local) {
                        this._crawlService
                            .detail({ uuid: row.uuid, username: username })
                            .pipe(takeUntil(this._unsubscribeAll))
                            .subscribe({
                                next: (res: any) => {
                                    if (res && res.success && res.data) {
                                        const fullDoc = res.data;
                                        const payload = {
                                            ...fullDoc,
                                            uuid: fullDoc.uuid || row.uuid,
                                            username: username,
                                            _deleted: true,
                                            trash: true,
                                            new_version: -1,
                                        };
                                        this._crawlService
                                            .archiveUpdate(payload)
                                            .pipe(takeUntil(this._unsubscribeAll))
                                            .subscribe();
                                    }
                                },
                            });
                    }

                    this.toastr.success(`Đã xóa bài viết ${uuid}.`);

                    this.masterLoadedRows = (
                        this.masterLoadedRows || []
                    ).filter((r: any) => r && r.uuid !== uuid);
                    this.rows = this.groupRowsWithHeaders(this.masterLoadedRows);
                    this.totalElements = this.rows.length;
                    this.cache = {};
                    this.selected = this.selected.filter(
                        (r: any) => r && r.uuid !== uuid,
                    );
                    this.cd.detectChanges();
                }
            });
        });
    }

    openInviteDialog(row: any) {
        if (!row) return;
        this.inviteRow = {
            ...row,
            authors: Array.isArray(row.authors) ? [...row.authors] : [],
        };
        if (this.inviteDialogTemplate) {
            this.inviteDialogRef = this._matDialog.open(this.inviteDialogTemplate, {
                panelClass: 'custom-dialog-invite',
                width: '440px',
                maxWidth: '92vw',
                disableClose: false,
            });
        }
    }

    saveInvite(rowUuid: string, authors: any[]) {
        if (!rowUuid) return;
        this.together(rowUuid, authors);
        // Cập nhật lại authors cho row gốc trong masterLoadedRows
        const target = (this.masterLoadedRows || []).find((r: any) => r && r.uuid === rowUuid);
        if (target) {
            target.authors = [...(authors || [])];
        }
        if (this.inviteDialogRef) {
            this.inviteDialogRef.close();
        }
    }

    // Bulk Edit Logic
    openBulkEditDialog() {
        if (!this.selected || this.selected.length === 0) return;

        this.ensureMultipleUnlocked(this.selected, (unlocked) => {
            if (!unlocked) return;

            this.bulkEditPrompt = '';
            this.bulkEditImageBase64 = null;
            this.bulkEditInProgress = false;
            this.bulkEditProgress = 0;
            this.bulkEditTotal = 0;
            this.bulkEditStatusText = '';
            this.bulkEditDialogRef = this._matDialog.open(
                this.bulkEditDialogTemplate,
                {
                    width: '600px',
                    panelClass: 'custom-dialog-bulk',
                    disableClose: false,
                },
            );
        });
    }

    onBulkEditImageSelected(event: any) {
        const file = event.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                this.bulkEditImageBase64 = e.target.result as string;
            };
            reader.readAsDataURL(file);
        }
    }

    async confirmBulkEdit() {
        this.bulkEditDialogRef.close();
        this.bulkEditInProgress = true;
        this.bulkEditTotal = this.selected.length;
        this.bulkEditProgress = 0;

        let successCount = 0;
        let failCount = 0;

        for (let index = 0; index < this.selected.length; index++) {
            const r = this.selected[index];
            try {
                // Lấy chi tiết bài viết
                const res: any = await this._crawlService
                    .detail({ uuid: r.uuid, username: this.user.name })
                    .toPromise();
                if (res && res.success && res.data) {
                    const fullDoc = res.data;

                    // Thêm prompt và ảnh vào block "Gợi ý prompt cho bạn" (source.prompt)
                    if (!fullDoc.source) fullDoc.source = {};
                    if (!fullDoc.source.prompt) fullDoc.source.prompt = [];

                    if (this.bulkEditPrompt) {
                        fullDoc.source.prompt.push(
                            `<p id="source-prompt-${r.uuid}">${this.bulkEditPrompt}</p>`,
                        );
                    }
                    if (this.bulkEditImageBase64) {
                        fullDoc.source.prompt.push(
                            `<p id="source-pre-${r.uuid}">Hình ảnh đính kèm: <img src="${this.bulkEditImageBase64}"/></p>`,
                        );
                    }

                    // Nếu bài có dàn ý (done), cho AI sửa lại
                    let currentOutline = '';
                    if (fullDoc.done && fullDoc.done.length > 0) {
                        currentOutline = fullDoc.done.join('\n');

                        const promptText = `Bạn là một chuyên gia biên tập và chuẩn hóa nội dung chuẩn SEO Google.
Nhiệm vụ của bạn là xem xét dàn ý/nội dung hiện tại và sửa đổi nó dựa trên yêu cầu sau: "${this.bulkEditPrompt}".

YÊU CẦU QUAN TRỌNG VỀ SEO:
- BẮT BUỘC phải bắt đầu bài viết bằng một đoạn văn mở đầu (thẻ <p>) giới thiệu thật hấp dẫn và tóm tắt nội dung chính. Tuyệt đối KHÔNG bắt đầu ngay bằng thẻ tiêu đề (<h2>, <h3>).
- Giữ hoặc tối ưu hóa cấu trúc Heading (H2, H3) sao cho logic, mỗi Heading phải đi kèm các đoạn văn (<p>) diễn giải chi tiết.

Nội dung hiện tại:
${currentOutline}

Yêu cầu đầu ra:
- Trả về dữ liệu dưới định dạng JSON với key là "done", value là mảng các chuỗi HTML.
Ví dụ:
{
    "done": [
        "<p>Đây là đoạn văn mở đầu siêu chuẩn SEO dẫn dắt vào bài viết...</p>",
        "<h2>Phần 1...</h2><p>Nội dung phần 1...</p>",
        "<h2>Phần 2...</h2><p>Nội dung phần 2...</p>"
    ]
}
Chỉ trả về JSON thuần túy hợp lệ. Không giải thích, không dùng markdown code block thừa.`;

                        const parts: any[] = [{ text: promptText }];

                        if (this.bulkEditImageBase64) {
                            // Extract mimeType and base64 from data URI
                            // e.g., data:image/png;base64,iVBORw0KGgo...
                            const match = this.bulkEditImageBase64.match(
                                /^data:(image\/[a-zA-Z+]+);base64,(.+)$/,
                            );
                            if (match && match.length === 3) {
                                parts.push({
                                    inlineData: {
                                        mimeType: match[1],
                                        data: match[2],
                                    },
                                });
                            }
                        }

                        const aiResponse =
                            await this._genaiService.generateContent({
                                model: 'gemini-3.8-flash',
                                contents: [{ role: 'user', parts: parts }],
                            });

                        let responseText = aiResponse.text;
                        if (typeof responseText === 'function') {
                            responseText = (aiResponse as any).text();
                        }

                        try {
                            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                            if (jsonMatch) {
                                const parsed = JSON.parse(jsonMatch[0]);
                                if (parsed.done && Array.isArray(parsed.done)) {
                                    fullDoc.done = parsed.done;
                                } else if (
                                    parsed.contents &&
                                    Array.isArray(parsed.contents)
                                ) {
                                    fullDoc.done = parsed.contents;
                                } else {
                                    throw new Error(
                                        'JSON không chứa mảng "done" hoặc "contents"',
                                    );
                                }
                            } else {
                                throw new Error(
                                    'Không tìm thấy JSON hợp lệ trong phản hồi',
                                );
                            }
                        } catch (e) {
                            console.error(
                                'Lỗi parse JSON AI:',
                                e,
                                responseText,
                            );
                            this.toastr.error(
                                'Lỗi phân tích cú pháp AI: ' + e.message,
                            );
                            failCount++;
                            this.bulkEditProgress++;
                            continue;
                        }
                    }

                    // Tạo payload chuẩn xác như ai-writer để tránh lỗi "Not found" từ Backend
                    const payload = {
                        uuid: fullDoc.uuid || r.uuid,
                        _rev: fullDoc._rev,
                        title: fullDoc.title,
                        url: fullDoc.url,
                        source: fullDoc.source,
                        done: fullDoc.done,
                        trash: fullDoc.trash || false,
                        seo: fullDoc.seo,
                        arr_keyword: fullDoc.arr_keyword,
                        domain: fullDoc.domain,
                        username: this.user.name,
                        thumbnail: fullDoc.thumbnail,
                        confirm: fullDoc.confirm,
                        createdAt: fullDoc.createdAt,
                        new_version: -1,
                    };

                    // Lưu bài viết
                    const updateRes: any = await this._crawlService
                        .archiveUpdate(payload)
                        .toPromise();
                    if (updateRes && updateRes.data && updateRes.data.error) {
                        throw new Error(updateRes.data.error);
                    }
                    successCount++;
                } else {
                    failCount++;
                }
            } catch (error) {
                console.error(error);
                failCount++;
            }
            this.bulkEditProgress++;
        }

        this.bulkEditInProgress = false;
        if (failCount === 0) {
            this.toastr.success(`Đã xử lý xong ${successCount} bài viết.`);
        } else {
            this.toastr.warning(
                `Đã xử lý xong ${successCount} bài, thất bại ${failCount} bài.`,
            );
        }
    }

    // =========================================================================
    // BULK VIDEO GENERATION (Tạo video hàng loạt từ danh sách tác vụ đã chọn)
    // =========================================================================

    private loadBulkVideoPreferences(): void {
        try {
            const savedEngine = localStorage.getItem('archives_bulk_video_engine');
            this.bulkVideoEngine = savedEngine === 'default' ? 'default' : 'google_flow';
        } catch (_) {
            this.bulkVideoEngine = 'google_flow';
        }
        try {
            const raw = localStorage.getItem('archives_bulk_video_prefs');
            if (!raw) return;
            const prefs = JSON.parse(raw);
            if (prefs.aspectRatio && this.bulkVideoAspectRatioOptions.some((o) => o.value === prefs.aspectRatio)) {
                this.bulkVideoAspectRatio = prefs.aspectRatio;
            }
            if (prefs.resolution && this.bulkVideoResolutionOptions.some((o) => o.value === prefs.resolution)) {
                this.bulkVideoResolution = prefs.resolution;
            }
            if (Number.isFinite(Number(prefs.duration))) {
                this.bulkVideoDuration = Math.max(0, Math.min(30, Math.round(Number(prefs.duration))));
            }
            if ([1, 2, 3].includes(Number(prefs.concurrency))) {
                this.bulkVideoConcurrency = Number(prefs.concurrency);
            }
        } catch (_) {}
    }

    persistBulkVideoPreferences(): void {
        try {
            localStorage.setItem('archives_bulk_video_engine', this.bulkVideoEngine);
            localStorage.setItem(
                'archives_bulk_video_prefs',
                JSON.stringify({
                    aspectRatio: this.bulkVideoAspectRatio,
                    resolution: this.bulkVideoResolution,
                    duration: this.bulkVideoDuration,
                    concurrency: this.bulkVideoConcurrency,
                }),
            );
        } catch (_) {}
    }

    getBulkVideoEngineLabel(): string {
        if (this.isBulkVideoGoogleFlow) {
            return 'Động cơ: Google Flow (Web Tools)';
        }
        if (this._genaiService.isUModelverseEnabled()) {
            const model = this._genaiService.umodelverseVideoModel || 'doubao-seedance-2-5-260628-global';
            return `Động cơ: AI Proxy (${model})`;
        }
        return 'Động cơ: Google Gemini Veo 3.1';
    }

    selectBulkVideoAspectRatio(value: string): void {
        this.bulkVideoAspectRatio = value;
        this.persistBulkVideoPreferences();
    }

    onBulkVideoDurationChange(rawValue: any): void {
        if (rawValue === '' || rawValue === null || rawValue === undefined) {
            this.bulkVideoDuration = 0;
            this.persistBulkVideoPreferences();
            return;
        }
        const num = Number(rawValue);
        if (!Number.isFinite(num)) return;
        this.bulkVideoDuration = Math.max(0, Math.min(30, Math.round(num)));
        this.persistBulkVideoPreferences();
    }

    normalizeBulkVideoDuration(): void {
        const num = Number(this.bulkVideoDuration);
        this.bulkVideoDuration = Number.isFinite(num)
            ? Math.max(0, Math.min(30, Math.round(num)))
            : 0;
        this.persistBulkVideoPreferences();
    }

    getBulkVideoDurationSliderBg(): string {
        const pct = Math.max(0, Math.min(100, (this.bulkVideoDuration / 30) * 100));
        return `linear-gradient(to right, #059669 0%, #059669 ${pct}%, #d1d5db ${pct}%, #d1d5db 100%)`;
    }

    formatFileSize(bytes: number): string {
        if (!bytes || bytes < 1024) return `${bytes || 0} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    async onBulkVideoFilesSelected(event: any): Promise<void> {
        const fileList: FileList = event?.target?.files;
        if (!fileList || fileList.length === 0) return;

        const files = Array.from(fileList);
        for (const file of files) {
            const mime = (file.type || '').toLowerCase();
            const lowerName = (file.name || '').toLowerCase();
            let kind: 'image' | 'video' | 'audio' | 'document' = 'document';
            if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName)) {
                kind = 'image';
            } else if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/i.test(lowerName)) {
                kind = 'video';
            } else if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(lowerName)) {
                kind = 'audio';
            }

            const entry: any = {
                id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                file,
                name: file.name,
                size: file.size,
                mimeType: file.type || (kind === 'image' ? 'image/png' : kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'text/plain'),
                kind,
            };

            try {
                if (kind === 'document' && /\.(txt|md|json|csv|srt|vtt)$/i.test(lowerName)) {
                    const txt = await file.text();
                    entry.textContent = (txt || '').slice(0, 4000);
                } else {
                    const dataUrl = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result || ''));
                        reader.onerror = () => reject(new Error('Không đọc được tệp'));
                        reader.readAsDataURL(file);
                    });
                    entry.dataUrl = dataUrl;
                    entry.rawBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
                    if (kind === 'image') {
                        entry.previewUrl = dataUrl;
                    }
                }
                this.bulkVideoFiles.push(entry);
            } catch (err) {
                console.warn('[BulkVideo] Không đọc được file đính kèm:', file.name, err);
                this.toastr.warning(`Không thể đọc tệp "${file.name}".`);
            }
        }
        if (event?.target) {
            event.target.value = '';
        }
        this.cd.markForCheck();
    }

    removeBulkVideoFile(index: number): void {
        this.bulkVideoFiles.splice(index, 1);
    }

    clearBulkVideoFiles(): void {
        this.bulkVideoFiles = [];
    }

    openBulkVideoDialog(): void {
        // Nếu đang chạy dở hoặc người dùng chỉ bấm xem lại kết quả khi chưa chọn hàng mới -> mở thẳng tab tiến trình
        if (this.bulkVideoInProgress || ((!this.selected || this.selected.length === 0) && this.bulkVideoItems.length > 0)) {
            this.bulkVideoViewMode = 'progress';
            this.openBulkVideoModalInstance();
            return;
        }

        const validSelected = (this.selected || []).filter((r: any) => r && !r.isGroupHeader && r.uuid);
        if (validSelected.length === 0) {
            this.toastr.warning('Vui lòng tick chọn ít nhất 1 tác vụ để tạo video hàng loạt.');
            return;
        }

        this.ensureMultipleUnlocked(validSelected, (unlocked) => {
            if (!unlocked) return;

            this.loadBulkVideoPreferences();
            this.bulkVideoTargets = validSelected.map((r: any) => ({ ...r }));
            this.bulkVideoViewMode = 'config';
            this.openBulkVideoModalInstance();
        });
    }

    private openBulkVideoModalInstance(): void {
        if (this.bulkVideoDialogRef) {
            try {
                this.bulkVideoDialogRef.close();
            } catch (_) {}
        }
        this.bulkVideoDialogRef = this._matDialog.open(this.bulkVideoDialogTemplate, {
            width: '680px',
            maxWidth: '94vw',
            panelClass: 'custom-dialog-bulk',
            disableClose: false,
        });
    }

    resetBulkVideoToConfig(): void {
        if (this.bulkVideoInProgress) return;
        const validSelected = (this.selected || []).filter((r: any) => r && !r.isGroupHeader && r.uuid);
        if (validSelected.length > 0) {
            this.bulkVideoTargets = validSelected.map((r: any) => ({ ...r }));
        } else if (this.bulkVideoItems.length > 0) {
            this.bulkVideoTargets = this.bulkVideoItems.map((i) => i.row);
        }
        this.bulkVideoViewMode = 'config';
        this.cd.markForCheck();
    }

    cancelBulkVideoGeneration(): void {
        if (!this.bulkVideoInProgress) return;
        this.bulkVideoCancelRequested = true;
        for (const item of this.bulkVideoItems) {
            if (item.status === 'pending') {
                item.status = 'cancelled';
                item.statusText = 'Đã hủy theo yêu cầu';
            }
        }
        this.toastr.info('Đã yêu cầu dừng hàng đợi tạo video.');
        this.cd.markForCheck();
    }

    async startBulkVideoGeneration(): Promise<void> {
        if (this.bulkVideoInProgress || this.bulkVideoTargets.length === 0) return;

        this.normalizeBulkVideoDuration();
        this.persistBulkVideoPreferences();

        this.bulkVideoInProgress = true;
        this.bulkVideoCancelRequested = false;
        this.bulkVideoViewMode = 'progress';
        this.bulkVideoTotal = this.bulkVideoTargets.length;
        this.bulkVideoItems = this.bulkVideoTargets.map((row) => ({
            uuid: row.uuid,
            title: row.title || row.uuid,
            row,
            status: 'pending' as const,
            statusText: 'Đang chờ trong hàng đợi...',
            showPreview: false,
        }));
        this.cd.markForCheck();

        await this.runBulkVideoQueue(this.bulkVideoItems);
    }

    async retryFailedBulkVideoItems(): Promise<void> {
        if (this.bulkVideoInProgress) return;
        const failed = this.bulkVideoItems.filter((i) => i.status === 'error' || i.status === 'cancelled');
        if (failed.length === 0) return;
        this.bulkVideoInProgress = true;
        this.bulkVideoCancelRequested = false;
        for (const item of failed) {
            item.status = 'pending';
            item.statusText = 'Đang chờ tạo lại...';
        }
        this.cd.markForCheck();
        await this.runBulkVideoQueue(failed);
    }

    async retrySingleBulkVideoItem(item: any): Promise<void> {
        if (this.bulkVideoInProgress || !item) return;
        this.bulkVideoInProgress = true;
        this.bulkVideoCancelRequested = false;
        item.status = 'pending';
        item.statusText = 'Đang chuẩn bị tạo lại...';
        this.cd.markForCheck();
        await this.runBulkVideoQueue([item]);
    }

    private async runBulkVideoQueue(itemsToRun: any[]): Promise<void> {
        const username = this.getCurrentUsername();
        const maxWorkers = this.isBulkVideoGoogleFlow
            ? 1
            : Math.max(1, Math.min(3, Number(this.bulkVideoConcurrency) || 2));
        let cursor = 0;

        const worker = async (): Promise<void> => {
            while (cursor < itemsToRun.length) {
                if (this.bulkVideoCancelRequested) return;
                const currentIdx = cursor++;
                const item = itemsToRun[currentIdx];
                if (!item || item.status === 'cancelled') continue;
                await this.processSingleBulkVideoItem(item, username);
            }
        };

        try {
            const workerCount = Math.min(maxWorkers, itemsToRun.length);
            const workers: Promise<void>[] = [];
            for (let w = 0; w < workerCount; w++) {
                workers.push(worker());
            }
            await Promise.all(workers);
        } finally {
            this.bulkVideoInProgress = false;
            this.cd.markForCheck();
            const ok = this.bulkVideoSuccessCount;
            const fail = this.bulkVideoFailCount;
            if (this.bulkVideoCancelRequested) {
                this.toastr.info(`Đã dừng lô tạo video (${ok}/${this.bulkVideoTotal} hoàn tất).`);
            } else if (fail === 0) {
                this.toastr.success(`Đã tạo xong toàn bộ ${ok} video và lưu vào mục Dựng video!`);
            } else {
                this.toastr.warning(`Hoàn tất ${ok}/${this.bulkVideoTotal} video, lỗi ${fail} mục.`);
            }
        }
    }

    private async loadArticleTextForBatchVideo(row: any, username: string): Promise<string> {
        const uuid = row?.uuid;
        if (!uuid) return '';
        let fullDoc: any = null;

        // 1. Ưu tiên đọc bài cục bộ từ SQLite qua Electron
        if ((window as any).electron?.readLocalArticle) {
            try {
                let pwd = '';
                const token = sessionStorage.getItem('nav_handshake_pwd_' + uuid);
                if (token) {
                    try {
                        pwd = JSON.parse(token)?.password || '';
                    } catch (_) {}
                }
                const localRes = await (window as any).electron.readLocalArticle({
                    uuid,
                    username,
                    password: pwd || undefined,
                });
                if (localRes?.success && (localRes.article || localRes.data)) {
                    fullDoc = localRes.article || localRes.data;
                }
            } catch (_) {}
        }

        // 2. Fallback đọc chi tiết từ server CouchDB
        if (!fullDoc || !this.extractCleanDoneContent(fullDoc)) {
            try {
                const remoteRes: any = await firstValueFrom(
                    this._crawlService.detail({ uuid, username }),
                ).catch(() => null);
                if (remoteRes?.success && remoteRes.data) {
                    fullDoc = remoteRes.data;
                }
            } catch (_) {}
        }

        // Giải mã nếu bài viết có mã hóa
        if (fullDoc) {
            const isEnc = fullDoc.is_encrypted || fullDoc.source?.encrypted || fullDoc.cipher;
            const cipher = fullDoc.cipher || fullDoc.source?.cipher;
            const masterCipher = fullDoc.master_cipher || fullDoc.source?.master_cipher;
            if (isEnc && (cipher || masterCipher)) {
                let pwd = '';
                const token = sessionStorage.getItem('nav_handshake_pwd_' + uuid);
                if (token) {
                    try {
                        pwd = JSON.parse(token)?.password || '';
                    } catch (_) {}
                }
                try {
                    const dec = tryDecryptWithMasterFallback(cipher, pwd, masterCipher);
                    if (dec && dec !== 'VALID') {
                        try {
                            const parsed = JSON.parse(dec);
                            if (parsed?.done) fullDoc.done = parsed.done;
                            if (parsed?.title) fullDoc.title = parsed.title;
                        } catch (_) {
                            fullDoc.done = [dec];
                        }
                    }
                } catch (_) {}
            }
        }

        let cleanText = this.extractCleanDoneContent(fullDoc);

        // 3. Nếu bài viết đã có kịch bản lưu riêng trong session/projectStore thì lấy bổ sung
        if (!cleanText && this.multiAccountService) {
            try {
                const scriptData = this.multiAccountService.getItem(`ai_type_script_data_${uuid}`);
                if (Array.isArray(scriptData) && scriptData.length > 0) {
                    cleanText = scriptData
                        .map((s: any) => (typeof s === 'string' ? s : s?.text || s?.content || ''))
                        .filter(Boolean)
                        .join('\n');
                }
            } catch (_) {}
        }

        return (cleanText || '').trim();
    }

    private buildBulkVideoReferenceMedia(): {
        referenceImages: any[];
        veoReferenceImages: any[];
        imageAttachments: Array<{ index: number; name: string; mimeType: string; rawBase64: string }>;
        hasRefVideo: boolean;
        hasRefAudio: boolean;
        textDocNotes: string;
        firstImagePreview: string | null;
    } {
        const referenceImages: any[] = [];
        const veoReferenceImages: any[] = [];
        const imageAttachments: Array<{ index: number; name: string; mimeType: string; rawBase64: string }> = [];
        let hasRefVideo = false;
        let hasRefAudio = false;
        let firstImagePreview: string | null = null;
        const docNotes: string[] = [];

        for (const att of this.bulkVideoFiles || []) {
            if (att.kind === 'image' && (att.dataUrl || att.rawBase64)) {
                const mime = att.mimeType || 'image/png';
                const pureB64 = att.rawBase64 || (att.dataUrl?.includes(',') ? att.dataUrl.split(',')[1] : att.dataUrl || '');
                const fullDataUri = att.dataUrl && att.dataUrl.startsWith('data:')
                    ? att.dataUrl
                    : `data:${mime};base64,${pureB64}`;
                if (!firstImagePreview) {
                    firstImagePreview = att.previewUrl || fullDataUri;
                }
                const imgIndex = imageAttachments.length + 1;
                imageAttachments.push({
                    index: imgIndex,
                    name: att.name,
                    mimeType: mime,
                    rawBase64: pureB64,
                });
                // Truyền đầy đủ data URI (kèm đúng mimeType thật jpeg/png/webp) cho generateVideoUModelverse
                referenceImages.push({
                    image: {
                        imageBytes: fullDataUri,
                        mimeType: mime,
                    },
                    referenceType: 'CHARACTER_REFERENCE',
                    characterName: att.name,
                });
                // Bản raw base64 dành riêng cho Google Veo SDK trực tiếp
                veoReferenceImages.push({
                    image: {
                        imageBytes: pureB64,
                        mimeType: mime,
                    },
                    referenceType: 'ASSET',
                });
            } else if (att.kind === 'video' && att.dataUrl) {
                hasRefVideo = true;
                referenceImages.push({
                    image: {
                        imageBytes: att.dataUrl,
                        mimeType: att.mimeType || 'video/mp4',
                    },
                    referenceType: 'REFERENCE_VIDEO',
                });
            } else if (att.kind === 'audio' && att.dataUrl) {
                hasRefAudio = true;
                referenceImages.push({
                    referenceType: 'REFERENCE_AUDIO',
                    audioUrl: att.dataUrl,
                    mimeType: att.mimeType || 'audio/mpeg',
                    image: {
                        imageBytes: att.dataUrl,
                        mimeType: att.mimeType || 'audio/mpeg',
                    },
                });
            } else if (att.kind === 'document' && att.textContent) {
                docNotes.push(`[Tài liệu tham khảo: ${att.name}]\n${att.textContent}`);
            }
        }

        return {
            referenceImages,
            veoReferenceImages,
            imageAttachments,
            hasRefVideo,
            hasRefAudio,
            textDocNotes: docNotes.join('\n\n'),
            firstImagePreview,
        };
    }

    private async synthesizeBulkVideoPrompt(
        title: string,
        articleText: string,
        userPrompt: string,
        media: {
            imageAttachments: Array<{ index: number; name: string; mimeType: string; rawBase64: string }>;
            hasRefVideo: boolean;
            hasRefAudio: boolean;
            textDocNotes: string;
        },
    ): Promise<string> {
        const parts: string[] = [];
        const cleanUserPrompt = (userPrompt || '').trim();
        const imageAtts = (media.imageAttachments || []).slice(0, 4);

        if (title) parts.push(`Chủ đề / Tiêu đề: ${title}`);
        if (articleText) parts.push(`Nội dung / Kịch bản gốc:\n${articleText}`);
        if (cleanUserPrompt) parts.push(`Yêu cầu bổ sung (phong cách & chỉ đạo hình ảnh): ${cleanUserPrompt}`);
        if (media.textDocNotes) parts.push(media.textDocNotes);

        let rawCombined = parts.filter(Boolean).join('\n\n').trim();
        if (!rawCombined) {
            rawCombined = title || 'Cinematic commercial video';
        }

        // Gọi AI đạo diễn prompt khi nội dung bài dài HOẶC khi người dùng có đính kèm ảnh nhân vật/chủ thể
        // để AI nhìn trực tiếp ảnh đính kèm và gắn chặt nhân vật chính vào thẻ @Image 1 (thay thế mọi mô tả nhân vật chung chung trong bài viết)
        const shouldUseLlmDirector = rawCombined.length > 1400 || imageAtts.length > 0 || media.hasRefVideo;
        if (shouldUseLlmDirector) {
            try {
                const imgDirectives =
                    imageAtts.length > 0
                        ? `\nQUY TẮC BẮT BUỘC VỀ ẢNH THAM CHIẾU NHÂN VẬT/CHỦ THỂ (${imageAtts.map((im) => `@Image ${im.index}`).join(', ')}):
- Ảnh đính kèm đầu tiên (@Image 1) là NHÂN VẬT CHÍNH / CHỦ THỂ BẮT BUỘC phải xuất hiện xuyên suốt video.
- BẮT BUỘC ghi trực tiếp thẻ "@Image 1" ngay ở câu mở đầu và lặp lại "@Image 1" khi mô tả hành động của nhân vật chính (VD: "Nhân vật chính @Image 1 bước ra từ...").
- TUYỆT ĐỐI KHÔNG tự bịa mô tả khuôn mặt, giới tính, độ tuổi hay kiểu tóc khác với ảnh @Image 1; hãy THAY THẾ mọi cụm mô tả nhân vật chung chung trong bài viết gốc (như "chàng trai trẻ", "cô gái", "người mẫu"...) bằng chính nhân vật @Image 1, giữ nguyên 100% diện mạo, khuôn mặt, kiểu tóc và phong cách của @Image 1.${
                              imageAtts.length > 1
                                  ? `\n- Nếu có thêm ảnh ${imageAtts
                                        .slice(1)
                                        .map((im) => `@Image ${im.index} (${im.name})`)
                                        .join(', ')}, hãy trích dẫn chính xác bằng thẻ @Image tương ứng cho đúng nhân vật/sản phẩm/bối cảnh đó.`
                                  : ''
                          }`
                        : '';
                const videoDirective = media.hasRefVideo
                    ? `\n- Có video tham chiếu @Video 1 đính kèm: hãy bám theo chuyển động / bố cục từ @Video 1 và ghi rõ "@Video 1" trong prompt.`
                    : '';

                const durHint =
                    this.bulkVideoDuration > 0
                        ? `thời lượng ${this.bulkVideoDuration} giây`
                        : 'thời lượng tự động phù hợp nội dung';
                const condensePrompt = `Bạn là đạo diễn hình ảnh chuyên viết prompt cho mô hình tạo video AI (Seedance 2.0/2.5, Veo, Kling).
Hãy chuyển nội dung dưới đây thành MỘT prompt tạo video duy nhất, trực quan, giàu chi tiết điện ảnh (bối cảnh, hành động liên tục, góc quay, ánh sáng, nhịp chuyển động) phù hợp với ${durHint} và tỷ lệ khung hình ${this.bulkVideoAspectRatio}.${this.isBulkVideoGoogleFlow ? '\n- TUYỆT ĐỐI KHÔNG ghi bất kỳ độ phân giải nào (1080p/1080P/720p/4K) vào prompt — Google Flow tự chọn độ phân giải theo model.' : ''}${imgDirectives}${videoDirective}
- Giữ trọn nội dung, thông điệp, sản phẩm và bối cảnh từ bài viết gốc kết hợp với yêu cầu bổ sung của người dùng (nếu có).
- Không giải thích, không markdown, không đánh số thừa, tối đa 1700 ký tự.

${rawCombined.slice(0, 6000)}`;

                const llmParts: any[] = [{ text: condensePrompt }];
                // Gửi trực tiếp ảnh đính kèm cho LLM quan sát đúng khuôn mặt/giới tính/phong cách nhân vật
                for (const im of imageAtts) {
                    if (im.rawBase64) {
                        llmParts.push({
                            inlineData: {
                                mimeType: im.mimeType,
                                data: im.rawBase64,
                            },
                        });
                    }
                }
                // Nếu có file PDF đính kèm, gửi luôn cho LLM đọc ngữ cảnh
                for (const att of this.bulkVideoFiles || []) {
                    if (att.kind === 'document' && att.rawBase64 && att.mimeType === 'application/pdf') {
                        llmParts.push({
                            inlineData: {
                                mimeType: att.mimeType,
                                data: att.rawBase64,
                            },
                        });
                    }
                }
                const aiRes = await this._genaiService.generateContent({
                    model: 'gemini-3.8-flash',
                    contents: [{ role: 'user', parts: llmParts }],
                });
                let condensed = typeof aiRes?.text === 'function' ? (aiRes as any).text() : aiRes?.text;
                if (typeof condensed === 'string' && condensed.trim().length > 30) {
                    rawCombined = condensed.trim();
                }
            } catch (e) {
                console.warn('[BulkVideo] Bỏ qua bước đạo diễn prompt AI, dùng trực tiếp nội dung gốc:', e);
            }
        }

        // Bảo đảm 100% luôn có chỉ thị khóa nhân vật @Image 1 (bắt buộc cho Seedance 2.0/2.5 Omni-Reference)
        if (imageAtts.length > 0) {
            const missingTags = imageAtts
                .map((im) => `@Image ${im.index}`)
                .filter((tag) => !new RegExp(tag.replace(/\s+/g, '\\s*') + '\\b', 'i').test(rawCombined));
            if (missingTags.length > 0) {
                const imgLock =
                    imageAtts.length === 1
                        ? `STRICT CHARACTER IDENTITY LOCK: The main protagonist appearing throughout the entire video MUST be the exact character from @Image 1 — strictly preserve 100% of @Image 1's face, facial features, hairstyle, gender, body proportions, and visual style; replace any generic character description in the script with @Image 1.`
                        : `STRICT SUBJECT & CHARACTER LOCK: Strictly use the exact character/subjects from ${imageAtts.map((im) => `@Image ${im.index}`).join(', ')} (preserve 100% of @Image 1's exact face, hairstyle, and identity as the main character, and incorporate ${imageAtts.slice(1).map((im) => `@Image ${im.index}`).join(', ')} faithfully).`;
                rawCombined = `${imgLock}\n${rawCombined}`;
            } else if (!/^STRICT CHARACTER/i.test(rawCombined)) {
                rawCombined = `STRICT CHARACTER IDENTITY LOCK: Keep the exact face, hairstyle, proportions, and identity of @Image 1 consistent in every frame.\n${rawCombined}`;
            }
        }
        if (media.hasRefVideo && !/@Video\s*1\b/i.test(rawCombined)) {
            rawCombined = `Follow the camera framing and motion pacing of @Video 1.\n${rawCombined}`;
        }

        const durText = this.bulkVideoDuration > 0 ? `Duration: ${this.bulkVideoDuration}s. ` : '';
        const specLine = `Aspect ratio: ${this.bulkVideoAspectRatio}. ${durText}Resolution: ${this.bulkVideoResolution}.`;
        let finalPrompt = `${rawCombined}\n${specLine}`;
        if (finalPrompt.length > 2400) {
            finalPrompt = `${rawCombined.slice(0, 2400 - specLine.length - 4)}...\n${specLine}`;
        }
        return finalPrompt;
    }

    private async generateSingleBatchVideo(
        finalPrompt: string,
        media: { referenceImages: any[]; veoReferenceImages: any[]; hasRefVideo: boolean; hasRefAudio: boolean },
        context?: { item?: any; title?: string; uuid?: string },
    ): Promise<{ base64: string; remoteUrl: string | null; duration: number; localPath?: string }> {
        if (this.isBulkVideoGoogleFlow) {
            const flowAspectRatio: '16:9' | '9:16' =
                this.bulkVideoAspectRatio === '16:9' || this.bulkVideoAspectRatio === '21:9' || this.bulkVideoAspectRatio === '4:3'
                    ? '16:9'
                    : '9:16';

            const flowRefs = (media.referenceImages || [])
                .filter((im: any) => im && im.rawBase64)
                .slice(0, 3)
                .map((im: any) => ({
                    base64: im.rawBase64,
                    mimeType: im.mimeType || 'image/png',
                    fileName: im.name || `ref_${im.index}.png`,
                }));

            const rawProjectName = (context?.title || '').trim() || 'AI.Type Article';
            const projectKey = `archives:${context?.uuid || rawProjectName}`;
            const savedProj = this._googleFlowService.getSavedProjectInfo(projectKey, rawProjectName);
            const cachedProjectUrl =
                this._bulkVideoFlowProjectKey === projectKey && this._bulkVideoFlowProjectUrl
                    ? this._bulkVideoFlowProjectUrl
                    : savedProj?.url || undefined;

            const flowRes = await this._googleFlowService.generateVideo({
                prompt: finalPrompt,
                aspectRatio: flowAspectRatio,
                referenceImages: flowRefs.length > 0 ? flowRefs : undefined,
                videoSubMode: flowRefs.length > 0 ? 'ingredients' : 'frames',
                projectKey,
                projectName: rawProjectName,
                savedProjectUrl: cachedProjectUrl,
                onStatus: (msg: string) => {
                    if (context?.item && !this.bulkVideoCancelRequested) {
                        context.item.statusText = `[Google Flow] ${msg}`;
                        this.cd.markForCheck();
                    }
                },
                isCancelled: () => this.bulkVideoCancelRequested,
            });

            if (flowRes?.projectUrl) {
                this._bulkVideoFlowProjectKey = projectKey;
                this._bulkVideoFlowProjectUrl = flowRes.projectUrl;
            }

            let pureBase64 = '';
            const electron = (window as any).electron;
            if (flowRes?.localPath && electron?.invoke) {
                try {
                    if (context?.item) {
                        context.item.statusText = '[Google Flow] Đang đọc tệp video đã tải...';
                        this.cd.markForCheck();
                    }
                    const readRes = await electron.invoke('read-file-base64', { filePath: flowRes.localPath });
                    if (typeof readRes === 'string') {
                        pureBase64 = readRes;
                    } else if (readRes?.base64) {
                        pureBase64 = readRes.base64;
                    } else if (readRes?.data) {
                        pureBase64 = readRes.data;
                    }
                } catch (readErr) {
                    console.warn('[ArchivesBulkVideo][Google Flow] Không đọc được base64 từ tệp local:', readErr);
                }
            } else if (flowRes?.videoUrl && /^https?:\/\//i.test(flowRes.videoUrl)) {
                try {
                    if (context?.item) {
                        context.item.statusText = '[Google Flow] Đang tải tệp video về máy...';
                        this.cd.markForCheck();
                    }
                    pureBase64 = await this._genaiService.downloadVideoAsBase64(flowRes.videoUrl);
                } catch (dlErr) {
                    console.warn('[ArchivesBulkVideo][Google Flow] Không tải được base64 từ URL:', dlErr);
                }
            }

            return {
                base64: pureBase64,
                remoteUrl: flowRes?.videoUrl || null,
                duration: Number(flowRes?.durationSec) || this.bulkVideoDuration || 8,
                localPath: flowRes?.localPath || '',
            };
        }

        const isProxy = this._genaiService.isUModelverseEnabled();
        const outMeta: { url?: string | null; duration?: number } = {};

        if (isProxy) {
            let modelName =
                this._genaiService.umodelverseVideoModel || 'doubao-seedance-2-5-260628-global';
            const lowerModel = modelName.toLowerCase();

            const supportsAudioRef =
                lowerModel.includes('seedance-2') ||
                lowerModel.includes('magi-2') ||
                lowerModel.includes('magi2');
            if (media.hasRefAudio && !supportsAudioRef) {
                modelName = 'doubao-seedance-2-5-260628-global';
            } else if (media.hasRefVideo && !supportsAudioRef && !lowerModel.includes('r2v')) {
                modelName = 'kling-v3-motion-control';
            }

            const base64 = await this._genaiService.generateVideoUModelverse(
                finalPrompt,
                this.bulkVideoAspectRatio,
                media.referenceImages,
                this.bulkVideoDuration,
                undefined,
                modelName,
                this.bulkVideoResolution,
                outMeta,
            );
            return {
                base64: base64 || '',
                remoteUrl: outMeta.url || null,
                duration: Number(outMeta.duration) || this.bulkVideoDuration,
            };
        }

        // Fallback Google Veo 3.1 trực tiếp khi tắt AI Proxy
        const settings: any = getSettings() || {};
        const keyList: string[] = Array.isArray(settings?.geminiKeys)
            ? settings.geminiKeys
            : Array.isArray(settings?.apiKeys)
              ? settings.apiKeys
              : settings?.geminiApiKey
                ? [settings.geminiApiKey]
                : [];
        const geminiApiKey = String(keyList.find((k) => k && k.trim()) || '').trim();
        const ai: any =
            this._genaiService.googleAi ||
            (geminiApiKey ? new GoogleGenAI({ apiKey: geminiApiKey }) : null);
        if (!ai) {
            throw new Error('Chưa bật AI Proxy và thiếu Gemini API Key trong Cài đặt.');
        }

        const videoConfig: any = {
            aspectRatio: this.bulkVideoAspectRatio,
        };
        if (media.veoReferenceImages.length > 0) {
            videoConfig.referenceImages = media.veoReferenceImages;
        }
        let operation: any = await ai.models.generateVideos({
            model: 'veo-3.1-generate-preview',
            prompt: finalPrompt,
            config: videoConfig,
        });

        let pollCount = 0;
        const MAX_POLLS = 60;
        while (!operation.done) {
            if (this.bulkVideoCancelRequested) {
                throw new Error('Đã hủy tạo video.');
            }
            if (pollCount >= MAX_POLLS) {
                throw new Error('Quá thời gian chờ tạo video (10 phút).');
            }
            await new Promise((resolve) => setTimeout(resolve, 10000));
            operation = await ai.operations.getVideosOperation({ operation });
            pollCount++;
        }

        const videoUri = operation?.response?.generatedVideos?.[0]?.video?.uri;
        if (!videoUri) {
            throw new Error('Google Veo không trả về tệp video.');
        }
        const res = await fetch(videoUri, {
            headers: geminiApiKey ? { 'x-goog-api-key': geminiApiKey } : {},
        });
        if (!res.ok) {
            throw new Error(`Không tải được video từ Google (HTTP ${res.status}).`);
        }
        const buffer = await res.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let bin = '';
        const chunkSize = 8192;
        for (let i = 0; i < bytes.byteLength; i += chunkSize) {
            bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)) as any);
        }
        return {
            base64: btoa(bin),
            remoteUrl: videoUri,
            duration: this.bulkVideoDuration,
        };
    }

    private async processSingleBulkVideoItem(item: any, username: string): Promise<void> {
        item.status = 'running';
        item.statusText = 'Đang đọc nội dung tác vụ...';
        this.cd.markForCheck();

        try {
            const articleText = await this.loadArticleTextForBatchVideo(item.row, username);

            if (this.bulkVideoCancelRequested) {
                item.status = 'cancelled';
                item.statusText = 'Đã hủy';
                this.cd.markForCheck();
                return;
            }

            item.statusText = 'Đang chuẩn bị prompt & tệp đính kèm...';
            this.cd.markForCheck();

            const media = this.buildBulkVideoReferenceMedia();
            const finalPrompt = await this.synthesizeBulkVideoPrompt(
                item.title,
                articleText,
                this.bulkVideoPrompt,
                media,
            );

            if (this.bulkVideoCancelRequested) {
                item.status = 'cancelled';
                item.statusText = 'Đã hủy';
                this.cd.markForCheck();
                return;
            }

            item.statusText = this.isBulkVideoGoogleFlow
                ? `[Google Flow] Đang gửi yêu cầu tạo video (${this.bulkVideoAspectRatio})...`
                : `Đang tạo video AI (${this.bulkVideoAspectRatio} · ${this.bulkVideoDuration > 0 ? this.bulkVideoDuration + 's' : 'tự động'})...`;
            this.cd.markForCheck();

            const genRes = await this.generateSingleBatchVideo(finalPrompt, media, { item, title: item.title, uuid: item.uuid });
            if (!genRes.base64 && !genRes.remoteUrl) {
                throw new Error('API không trả về dữ liệu video.');
            }

            item.statusText = 'Đang lưu tệp video & cập nhật dự án...';
            this.cd.markForCheck();

            let finalVideoUrl = '';
            let savedLocalPath = '';
            const safeUuid = String(item.uuid || 'task').replace(/[^a-zA-Z0-9_\-]/g, '_');
            const safeTitle = String(item.title || item.uuid || 'untitled')
                .replace(/[^a-z0-9]/gi, '_')
                .toLowerCase();
            const fileName = `${safeTitle}_final.mp4`;
            const electron = (window as any).electron;

            if (genRes.base64 && electron?.saveBase64) {
                const saveRes = await electron.saveBase64({
                    base64: genRes.base64,
                    fileName,
                    customDataSubDir: `exports/output/${safeUuid}`,
                    folder: 'videos',
                    username,
                });
                if (saveRes?.success && saveRes.path) {
                    savedLocalPath = saveRes.path;
                    const normalizedPath = saveRes.path.replace(/\\/g, '/');
                    finalVideoUrl = normalizedPath.startsWith('/')
                        ? `file://${normalizedPath}`
                        : `file:///${normalizedPath}`;
                }
            }

            if (!finalVideoUrl && genRes.remoteUrl) {
                finalVideoUrl = genRes.remoteUrl;
            }

            // Tạo Blob URL xem trước nhanh trong dialog (tránh vấn đề CSP/cache file://)
            let previewUrl = finalVideoUrl;
            if (genRes.base64) {
                try {
                    const pureB64 = genRes.base64.includes(',')
                        ? genRes.base64.split(',')[1]
                        : genRes.base64;
                    const binary = atob(pureB64);
                    const arr = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
                    const blobUrl = URL.createObjectURL(new Blob([arr], { type: 'video/mp4' }));
                    this._bulkVideoBlobUrls.push(blobUrl);
                    previewUrl = blobUrl;
                    if (!finalVideoUrl) finalVideoUrl = blobUrl;
                } catch (_) {}
            }

            // Lưu thẳng vào ProjectStoreService để khi bấm "Dựng video" ở bảng tác vụ là có sẵn video ngay trên timeline
            const actualDuration = Math.max(1, Math.round(genRes.duration || this.bulkVideoDuration || 5));
            const existingParts = await this.projectStore.load(username, item.uuid).catch(() => null);
            const meta = {
                ...(existingParts?.meta || {}),
                uuid: item.uuid,
                title: item.title || existingParts?.meta?.title || item.uuid,
                extraPrompt: this.bulkVideoPrompt || existingParts?.meta?.extraPrompt || '',
                videoFormat: 'video',
                aspectRatio: this.bulkVideoAspectRatio,
                resolution: this.bulkVideoResolution,
                maxDuration: actualDuration,
                clips:
                    Array.isArray(existingParts?.meta?.clips) && existingParts.meta.clips.length > 0
                        ? existingParts.meta.clips
                        : [
                              {
                                  id: `batch_${Date.now()}`,
                                  name: (item.title || item.uuid).slice(0, 60),
                                  description: (articleText || this.bulkVideoPrompt || item.title || '').slice(0, 500),
                                  voice: 'vi-VN-NamMinhNeural',
                                  rate: 1,
                                  pitch: 0,
                                  duration: actualDuration,
                                  prompt: '',
                                  localFilePath: null,
                                  visualNote: '',
                                  scriptDuration: 0,
                              },
                          ],
            };

            const existingScenes = Array.isArray(existingParts?.timeline?.scenes)
                ? [...existingParts.timeline.scenes]
                : [];
            const newScene = {
                prompt: finalPrompt,
                visualPrompt: finalPrompt,
                imageUrl: media.firstImagePreview || null,
                subtitles: [],
                forcedDuration: actualDuration,
                videos: [
                    {
                        id: 1,
                        prompt: finalPrompt,
                        imagePrompt: finalPrompt,
                        imageUrl: media.firstImagePreview || null,
                        duration: actualDuration,
                        maxDuration: actualDuration,
                        videoUrl: finalVideoUrl,
                        resolution: this.bulkVideoResolution,
                        aspectRatio: this.bulkVideoAspectRatio,
                    },
                ],
            };

            const timeline = {
                ...(existingParts?.timeline || {}),
                uuid: item.uuid,
                title: item.title || existingParts?.timeline?.title || item.uuid,
                username,
                masterPrompt: this.bulkVideoPrompt || existingParts?.timeline?.masterPrompt || '',
                extraPrompt: this.bulkVideoPrompt || existingParts?.timeline?.extraPrompt || '',
                aspectRatio: this.bulkVideoAspectRatio,
                resolution: this.bulkVideoResolution,
                maxDuration: actualDuration,
                totalScenes: existingScenes.length + 1,
                scenes: [newScene, ...existingScenes],
            };

            await this.projectStore.save(username, item.uuid, { meta, timeline });
            this.projectStore.markCreatedVideo(item.uuid, {
                exported: !!savedLocalPath,
                hasSceneVideo: true,
                latestPath: savedLocalPath || undefined,
                updatedAt: Date.now(),
            });
            if (item.row) {
                item.row.has_video = true;
            }

            item.status = 'done';
            item.videoUrl = finalVideoUrl;
            item.localPath = savedLocalPath;
            item.previewSafeUrl = previewUrl ? this._sanitizer.bypassSecurityTrustUrl(previewUrl) : undefined;
            item.statusText = `Hoàn tất (${actualDuration}s · ${this.bulkVideoAspectRatio})`;
        } catch (err: any) {
            console.error('[BulkVideo] Lỗi tạo video cho', item.uuid, err);
            item.status = 'error';
            item.statusText = err?.message || 'Lỗi tạo video AI không xác định.';
        } finally {
            this.cd.markForCheck();
        }
    }

    openBulkVideoResultInEditor(item: any): void {
        if (!item?.row) return;
        if (this.bulkVideoDialogRef) {
            this.bulkVideoDialogRef.close();
        }
        const username = this.getCurrentUsername();
        this.router.navigate(['/voice2video', username, item.uuid, 'node']);
    }

    openBulkVideoFolder(item: any): void {
        if (!item?.localPath) return;
        const electron = (window as any).electron;
        if (electron?.invoke) {
            electron.invoke('show-item-in-folder', item.localPath).catch(() => {});
        }
    }

    displayCheck(row: any) {
        return row && !row.isGroupHeader && !!row.uuid;
    }

    getRowClass = (row: any) => {
        return {
            'is-group-header': row && row.isGroupHeader,
            'row-sticky-active': this.isTaskSticky(row),
        };
    };

    getRowHeight(row: any) {
        if (!row) {
            return 50;
        }
        if (row.height === undefined) {
            return 50;
        }
        return row.height;
    }

    copy(uuid: string) {
        this.clipboard.copy(
            `${this.config.settings.domain}/#/archive/${this.user.name}/${uuid}`,
        );
        this.toastr.success(`Copy link mã ${uuid} xong.`);
    }

    together(uuid: string, authors: any) {
        const d = new Date();
        let year = d.getFullYear();

        this._crawlService
            .archiveUpdate({
                uuid: uuid,
                authors: authors,
                year: year,
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success) {
                        this.toastr.success(`Mã ${uuid} đã mời xong.`);
                    }
                },
                error: () => {},
                complete: () => {
                    // lam moi lai giao dien
                    this.cd.markForCheck();
                },
            });
    }

    cleanDomain(domain: string): string {
        if (!domain) return '';
        return domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    }

    getDomainString(row: any): string {
        if (!row) return '';
        const d = row?.source?.wp_domain || row?.domain;
        if (!d) return '';
        let domainStr = '';
        if (typeof d === 'string') {
            domainStr = d;
        } else if (typeof d === 'object') {
            domainStr = d.domain || d.name || d.url || d.host || '';
        } else {
            domainStr = String(d);
        }
        return this.cleanDomain(domainStr);
    }

    getWPPosts(row: any): any[] {
        if (!row) return [];
        if (
            row.source &&
            row.source.wpPosts &&
            Array.isArray(row.source.wpPosts) &&
            row.source.wpPosts.length > 0
        ) {
            return row.source.wpPosts;
        }
        if (
            row.wpPosts &&
            Array.isArray(row.wpPosts) &&
            row.wpPosts.length > 0
        ) {
            return row.wpPosts;
        }
        if (
            row.source &&
            row.source.wp_posts &&
            Array.isArray(row.source.wp_posts) &&
            row.source.wp_posts.length > 0
        ) {
            return row.source.wp_posts;
        }
        if (
            row.wp_posts &&
            Array.isArray(row.wp_posts) &&
            row.wp_posts.length > 0
        ) {
            return row.wp_posts;
        }
        return [];
    }

    getSingleWPPostId(row: any): string | number | null {
        if (!row) return null;
        const id =
            row.source?.wp_post_id ||
            row.wp_post_id ||
            row.source?.wp_id ||
            row.wp_id ||
            row.source?.post_id ||
            row.post_id;
        return id ? id : null;
    }

    openWPPost(row: any, wpItem?: any) {
        let link = '';
        let domain = '';
        let postId = '';

        if (wpItem) {
            link =
                wpItem.link ||
                wpItem.url ||
                wpItem.post_url ||
                wpItem.wp_post_link ||
                wpItem.guid ||
                '';
            domain =
                wpItem.domain ||
                wpItem.wp_domain ||
                row?.source?.wp_domain ||
                row?.domain ||
                '';
            postId = wpItem.id || wpItem.wp_post_id || wpItem.post_id || '';
        } else if (row) {
            link =
                row.source?.wp_post_link ||
                row.source?.wp_link ||
                row.source?.link ||
                row.source?.url ||
                row.wp_post_link ||
                row.wp_link ||
                row.url ||
                '';
            domain = row.source?.wp_domain || row.domain || row.wp_domain || '';
            postId =
                row.source?.wp_post_id ||
                row.source?.wp_id ||
                row.wp_post_id ||
                row.wp_id ||
                row.post_id ||
                '';
        }

        if (!link && domain && postId) {
            let formattedDomain = domain.trim();
            if (
                !formattedDomain.startsWith('http://') &&
                !formattedDomain.startsWith('https://')
            ) {
                formattedDomain = 'https://' + formattedDomain;
            }
            if (formattedDomain.endsWith('/')) {
                formattedDomain = formattedDomain.slice(0, -1);
            }
            link = `${formattedDomain}/?p=${postId}`;
        } else if (!link && domain) {
            let formattedDomain = domain.trim();
            if (
                !formattedDomain.startsWith('http://') &&
                !formattedDomain.startsWith('https://')
            ) {
                formattedDomain = 'https://' + formattedDomain;
            }
            link = formattedDomain;
        }

        if (link) {
            window.open(link, '_blank');
        }
    }

    hasVideoProject(row: any): boolean {
        if (!row) return false;
        const uuid =
            typeof row === 'string' ? row : row.uuid || row._id || row.id;
        if (!uuid) return false;
        if (typeof row === 'object' && (row.has_video || row.hasVideo))
            return true;
        return this.projectStore.hasProject(uuid);
    }

    hasCreatedVideo(row: any): boolean {
        if (!row) return false;
        const uuid =
            typeof row === 'string' ? row : row.uuid || row._id || row.id;
        if (!uuid) return false;
        if (this.projectStore.hasCreatedVideo(uuid)) return true;
        if (typeof row === 'object' && (row.has_video || row.hasVideo))
            return true;
        return false;
    }

    getVideoActionTooltip(row: any): string {
        if (!this.hasCreatedVideo(row)) {
            return 'Dựng video';
        }
        const uuid = typeof row === 'string' ? row : row?.uuid || row?._id || row?.id;
        const info = this.projectStore.getCreatedVideoInfo(uuid);
        if (info?.exported && info.count > 1) {
            return `Đã tạo ${info.count} video — Nhấn để mở Dựng video`;
        }
        return 'Đã tạo video — Nhấn để mở Dựng video';
    }

    private _lastVideoScanAt = 0;
    localScriptUuids: Set<string> = new Set<string>();

    private async refreshLocalScripts(username?: string): Promise<void> {
        const electron = (window as any)?.electron;
        if (!electron?.listLocalScripts) return;
        try {
            const uname = username || this.getCurrentUsername();
            const res = await electron.listLocalScripts({ username: uname });
            if (res?.success && Array.isArray(res.data)) {
                const nextSet = new Set<string>();
                for (const s of res.data) {
                    if (s?.uuid) nextSet.add(s.uuid);
                }
                this.localScriptUuids = nextSet;
                if (this.rows && this.rows.length > 0) {
                    this.rows = [...this.rows];
                }
                this.cd.markForCheck();
            }
        } catch (_) {}
    }

    @HostListener('window:focus')
    onWindowFocusRefreshVideos(): void {
        const now = Date.now();
        if (now - this._lastVideoScanAt < 3000) return;
        this._lastVideoScanAt = now;
        const username = this.getCurrentUsername();
        this.projectStore.refreshCreatedVideos(username).catch(() => {});
        this.refreshLocalScripts(username).catch(() => {});
    }

    hasScriptProject(row: any): boolean {
        if (!row || !row.uuid) return false;
        if (this.localScriptUuids.has(row.uuid)) return true;
        if (row.has_script || row.hasScript) return true;
        if (this.multiAccountService) {
            return (
                !!this.multiAccountService.getItem(
                    `ai_type_script_data_${row.uuid}`,
                ) ||
                !!this.multiAccountService.getItem(
                    `ai_type_script_merger_data_${row.uuid}`,
                )
            );
        }
        return false;
    }

    disconnectWP(row: any, index: number) {
        if (!row || !row.source) return;

        const dialogRef = this._fuseConfirmationService.open({
            title: 'Hủy kết nối WordPress',
            message:
                'Bạn có chắc chắn muốn hủy kết nối đồng bộ WordPress cho bài viết này?',
            icon: {
                show: true,
                name: 'heroicons_outline:exclamation',
                color: 'warn',
            },
            actions: {
                confirm: { show: true, label: 'Hủy kết nối', color: 'warn' },
                cancel: { show: true, label: 'Đóng' },
            },
            dismissible: true,
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                this._crawlService
                    .detail({ uuid: row.uuid, username: this.user.name })
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe({
                        next: (res: any) => {
                            if (res && res.success && res.data) {
                                const fullDoc = res.data;

                                if (!fullDoc.source) fullDoc.source = {};

                                if (index === -1) {
                                    fullDoc.source.wp_post_id = '';
                                    fullDoc.source.wp_post_link = '';
                                } else if (fullDoc.source.wpPosts) {
                                    fullDoc.source.wpPosts.splice(index, 1);
                                    if (fullDoc.source.wpPosts.length === 0) {
                                        fullDoc.source.wpPosts = [];
                                    }
                                }

                                fullDoc.new_version = -1;
                                fullDoc.username = this.user.name;

                                this._crawlService
                                    .archiveUpdate(fullDoc)
                                    .pipe(takeUntil(this._unsubscribeAll))
                                    .subscribe({
                                        next: () => {
                                            this.toastr.success(
                                                'Đã hủy kết nối WordPress thành công.',
                                            );

                                            if (index === -1) {
                                                row.source.wp_post_id = '';
                                                row.source.wp_post_link = '';
                                            } else if (row.source.wpPosts) {
                                                row.source.wpPosts.splice(
                                                    index,
                                                    1,
                                                );
                                                if (
                                                    row.source.wpPosts
                                                        .length === 0
                                                ) {
                                                    row.source.wpPosts = [];
                                                }
                                            }
                                            this.cd.markForCheck();
                                        },
                                        error: () => {
                                            this.toastr.error(
                                                'Có lỗi xảy ra khi hủy kết nối.',
                                            );
                                        },
                                    });
                            } else {
                                this.toastr.error(
                                    'Không thể lấy thông tin chi tiết bài viết.',
                                );
                            }
                        },
                        error: () => {
                            this.toastr.error('Lỗi khi tải dữ liệu bài viết.');
                        },
                    });
            }
        });
    }

    /**
     * Hàm Tìm kiếm Node - Reset toàn bộ dấu mốc bookmark
     */
    searchNode() {
        this.isLoading = false;
        if (this.table) {
            this.table.offset = 0;
            const body = (this.table as any).bodyComponent;
            if (body) {
                body.offsetY = 0;
                body.scroller?.setOffset?.(0);
            }
        }

        this.selected = [];
        this.currentBookmark = null;
        this.apiFetchedCount = 0;
        this.cachePageSize = 0;
        this.cache = {};
        this._stickyPreloadedForCurrentQuery = false;
        this.allRowsBackup = null;
        this.masterLoadedRows = [];

        this.cd.markForCheck();

        const username = this.getCurrentUsername();
        const isAutoSaveLocal = isAutoSaveLocalEnabled();

        if (this.uuids.length > 0) {
            // Nếu có keyword khi đang trong Collection thì filter local
            if (this.keyword) {
                this.rows = [
                    ...this.rows.filter(
                        (item) =>
                            item.title &&
                            item.title
                                .toLowerCase()
                                .includes(this.keyword.toLowerCase()),
                    ),
                ];

                this.totalElements = this.rows.length;
                if (this.table) this.table.recalculatePages();
                this.cd.markForCheck();
            } else {
                this.onChangeCollection();
            }
        } else {
            this.rows = [];
            this.rows = [...this.rows]; // force update empty state

            if (
                isAutoSaveLocal &&
                (window as any).electron &&
                (window as any).electron.listLocalArticles
            ) {
                this.masterLoadedRows = [];
                this.cache = {};
                this.setPage({
                    offset: 0,
                    pageSize: this.page.size,
                    limit: this.page.size,
                    count: 0,
                });
                return;
            }

            const query = {
                username: username,
                keyword: this.keyword,
                uuids: this.uuids,
                page: this.page,
            };

            this._crawlService
                .searchTotalArchive(query)
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (result: any) => {
                        // Lấy total từ lớp bọc hệ thống
                        let total = result?.data?.total;
                        if (total === undefined)
                            total = result?.data?.data?.total;

                        if (total !== undefined) {
                            this.actualTotalElements = total;
                        } else {
                            // Mặc định từ statistics (khi xóa keyword)
                            let temp = localStorage.getItem('statistics');
                            if (temp && temp !== 'undefined') {
                                try {
                                    const stats = JSON.parse(temp);
                                    this.actualTotalElements =
                                        stats['archives'] || 0;
                                } catch (e) {
                                    this.actualTotalElements = 0;
                                }
                            } else {
                                this.actualTotalElements = 0;
                            }
                        }

                        this.setPage({
                            offset: 0,
                            pageSize: this.page.size,
                            limit: this.page.size,
                            count: this.actualTotalElements,
                        });
                    },
                    complete: () => {
                        if (this.table) this.table.recalculatePages();
                        this.cd.markForCheck();
                    },
                });
        }
    }

    /**
     * onTableScroll: Bắt sự kiện cuộn bảng để chủ động nạp thêm dữ liệu (loadmore / infinite scroll)
     */
    onTableScroll(event: any) {
        if (this.isLoading) return;

        // Nếu đang filter theo nhóm ngày cụ thể (không phải 'Tất cả thời gian') thì không tự nạp trang tiếp
        if (
            this.selectedDateGroup &&
            this.selectedDateGroup !== 'Tất cả thời gian'
        ) {
            return;
        }

        // Kiểm tra xem đã tải hết dữ liệu chưa
        // Trong chế độ server dùng apiFetchedCount (không bị lệch bởi các bài ghim đã preload sẵn ở trang đầu)
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const loadedCount = isAutoSaveLocal
            ? (this.masterLoadedRows || []).length
            : this.apiFetchedCount;
        if (
            this.actualTotalElements > 0 &&
            loadedCount >= this.actualTotalElements &&
            !this.currentBookmark
        ) {
            return;
        }

        const rowHeight = 50;
        const totalHeight = (this.rows ? this.rows.length : 0) * rowHeight;
        const viewportHeight =
            this.table?.bodyHeight || Math.max(window.innerHeight - 220, 400);

        // Khi cuộn gần tới đáy bảng (còn cách đáy 400px, tính đúng theo vị trí đáy viewport = offsetY + viewportHeight)
        if (
            event &&
            event.offsetY > 0 &&
            event.offsetY + viewportHeight >= totalHeight - 400
        ) {
            const nextPage = Math.max(1, Math.floor(loadedCount / this.page.size));
            this.setPage({
                offset: nextPage,
                pageSize: this.page.size,
                limit: this.page.size,
                count: this.actualTotalElements || this.totalElements || 0,
            });
        }
    }

    /**
     * Đảm bảo trên màn hình lớn (1080p/2K/4K), nội dung bảng luôn vượt chiều cao viewport
     * để thanh cuộn luôn hoạt động được khi vẫn còn dữ liệu trên server.
     */
    private ensureViewportFilled(): void {
        if (this.isLoading || isAutoSaveLocalEnabled()) return;
        if (
            this.selectedDateGroup &&
            this.selectedDateGroup !== 'Tất cả thời gian'
        ) {
            return;
        }
        if (!this.currentBookmark || this.apiFetchedCount <= 0) return;
        if (
            this.actualTotalElements > 0 &&
            this.apiFetchedCount >= this.actualTotalElements
        ) {
            return;
        }

        const rowHeight = 50;
        const contentHeight = (this.rows ? this.rows.length : 0) * rowHeight;
        const viewportHeight =
            this.table?.bodyHeight || Math.max(window.innerHeight - 220, 400);

        if (contentHeight <= viewportHeight + 150) {
            const nextPage = Math.max(
                1,
                Math.floor(this.apiFetchedCount / this.page.size),
            );
            if (!this.cache[nextPage]) {
                this.setPage({
                    offset: nextPage,
                    pageSize: this.page.size,
                    limit: this.page.size,
                    count: this.actualTotalElements || this.totalElements || 0,
                });
            }
        }
    }

    /**
     * setPage: Xử lý dữ liệu bọc trong result.data.docs và result.data.bookmark
     */
    setPage(pageInfo: PageInfo) {
        const safePageSize = Math.max(
            Number(pageInfo?.pageSize) > 0 ? Number(pageInfo.pageSize) : 0,
            this.page.size || 30,
            30,
        );
        const safeOffset = Number.isFinite(Number(pageInfo?.offset))
            ? Math.max(0, Number(pageInfo.offset))
            : 0;
        pageInfo.pageSize = safePageSize;
        this.pageNumber = safeOffset;
        const rowOffset = safeOffset * safePageSize;
        const targetPage = Math.floor(rowOffset / safePageSize);

        if (this.isLoading) return;

        this.page = {
            pageNumber: targetPage,
            size: pageInfo.pageSize,
            totalElements: 0,
            totalPages: 0,
        };

        if (this.cache[this.page.pageNumber]) return;
        this.cache[this.page.pageNumber] = true;
        this.isLoading = true;
        this.cd.markForCheck();

        const payloadPage = {
            ...this.page,
        };

        const username = this.getCurrentUsername();
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.listLocalArticles
        ) {
            (window as any).electron
                .listLocalArticles({
                    username: username,
                    uuids: this.uuids && this.uuids.length > 0 ? this.uuids : undefined,
                    keyword: this.keyword ? this.keyword.toString().trim() : undefined,
                })
                .then((localRes: any) => {
                    if (
                        localRes &&
                        localRes.success &&
                        Array.isArray(localRes.articles)
                    ) {
                        const localDocs = localRes.articles.map((art: any) => ({
                            uuid: art.uuid,
                            title: art.title || 'Bài viết cục bộ',
                            domain: art.domain || 'local.ai.type',
                            source: art.source || null,
                            used: 0,
                            is_local: true,
                            is_encrypted: !!(art.is_encrypted || art.encrypted_payload || art.cipher),
                            encrypted_payload: art.encrypted_payload,
                            has_script: !!art.has_script,
                            created_at:
                                art.created_at ||
                                art.updated_at ||
                                new Date().toISOString(),
                            updated_at:
                                art.updated_at ||
                                art.created_at ||
                                new Date().toISOString(),
                            dateGroup: this.getDateGroup(art),
                        }));

                        const nonLocalExisting = (this.masterLoadedRows || []).filter(
                            (m: any) => m && m.uuid && !m.is_local,
                        );
                        if (nonLocalExisting.length > 0) {
                            const localUuidSet = new Set(
                                localDocs.map((d: any) => d.uuid),
                            );
                            this.masterLoadedRows = [
                                ...localDocs,
                                ...nonLocalExisting.filter(
                                    (m: any) => !localUuidSet.has(m.uuid),
                                ),
                            ];
                        } else {
                            this.masterLoadedRows = [...localDocs];
                        }

                        if (!this.keyword && (!this.uuids || this.uuids.length === 0)) {
                            AIArchiveComponent._sessionRowsCache[username] = {
                                masterRows: [...this.masterLoadedRows],
                                actualTotal: localDocs.length,
                            };
                        }

                        if (
                            this.selectedDateGroup &&
                            this.selectedDateGroup !== 'Tất cả thời gian'
                        ) {
                            this.applyDateFilter();
                        } else {
                            this.rows = [
                                ...this.groupRowsWithHeaders(
                                    this.masterLoadedRows,
                                ),
                            ];
                            this.totalElements = this.rows.length;
                            this.actualTotalElements = localDocs.length;
                        }

                        this.isLoading = false;
                        if (this.table) {
                            this.table.recalculatePages();
                            this.table.recalculate();
                        }
                        this.cd.markForCheck();
                        return;
                    }

                    // Nếu local chưa có bài hoặc muốn gộp tiếp từ server
                    this.fetchServerArchives(payloadPage, pageInfo);
                })
                .catch(() => {
                    this.fetchServerArchives(payloadPage, pageInfo);
                });
            return;
        }

        this.fetchServerArchives(payloadPage, pageInfo);
    }

    private mapServerArchiveDoc(doc: any): any {
        return {
            ...doc,
            // [FIX] Bai luu cuc bo: dung co is_encrypted tu SQLite lam nguon that
            is_encrypted: doc.is_local
                ? !!(doc.is_encrypted || doc.encrypted_payload || doc.cipher)
                : this.isRowEncrypted(doc),
            dateGroup: this.getDateGroup(doc),
        };
    }

    /**
     * Nạp trực tiếp các bài viết đã ghim (Sticky) từ server ngay khi mở trang đầu
     * để nhóm "Đã ghim" hiển thị ngay trên đầu danh sách mà không cần cuộn xuống.
     */
    private fetchStickyServerDocs$(
        username: string,
        keyword: string,
    ): Observable<any[]> {
        const stickyList = Array.from(this.stickyUuids || []).filter(Boolean);
        if (!username || stickyList.length === 0) {
            return of([]);
        }
        const targetUuids =
            this.uuids && this.uuids.length > 0
                ? stickyList.filter((u) => this.uuids.includes(u))
                : stickyList;
        if (targetUuids.length === 0) {
            return of([]);
        }
        const loadedSet = new Set(
            (this.masterLoadedRows || [])
                .map((m: any) => m && m.uuid)
                .filter(Boolean),
        );
        const missingUuids = targetUuids.filter((u) => !loadedSet.has(u));
        if (missingUuids.length === 0) {
            return of([]);
        }

        const missingSet = new Set(missingUuids);
        const normalizedKw = (keyword || '').trim().toLowerCase();

        return this._crawlService
            .archive({
                username: username,
                keyword: keyword || '',
                uuids: missingUuids,
                page: {
                    pageNumber: 0,
                    size: Math.max(missingUuids.length, 50),
                    totalElements: 0,
                    totalPages: 0,
                },
                bookmark: null,
            })
            .pipe(
                map((res: any) => {
                    const docs =
                        res?.data?.docs ||
                        (Array.isArray(res?.data) ? res.data : res?.docs);
                    if (!Array.isArray(docs)) return [];
                    return docs.filter((d: any) => d && d.uuid && missingSet.has(d.uuid));
                }),
                catchError(() => of([])),
                switchMap((batchDocs: any[]) => {
                    const foundUuids = new Set(
                        batchDocs.map((d: any) => d && d.uuid).filter(Boolean),
                    );
                    const stillMissing = missingUuids
                        .filter((u) => !foundUuids.has(u))
                        .slice(0, 25);
                    console.info('[Archives Sticky] fetchStickyServerDocs batch:', {
                        username,
                        missingUuids,
                        batchFound: Array.from(foundUuids),
                        stillMissing,
                    });
                    if (stillMissing.length === 0) {
                        return of(batchDocs);
                    }
                    // Fallback lấy trực tiếp từng bài qua /crawl/node/archive/:uuid
                    // phòng trường hợp server/index không trả đủ theo bộ lọc uuids
                    return forkJoin(
                        stillMissing.map((uuid) =>
                            this._crawlService
                                .detail({ uuid, username })
                                .pipe(
                                    map((detailRes: any) => {
                                        const candidate = detailRes?.data?.uuid
                                            ? detailRes.data
                                            : detailRes?.data?.data?.uuid
                                              ? detailRes.data.data
                                              : detailRes?.uuid
                                                ? detailRes
                                                : detailRes?.data &&
                                                    typeof detailRes.data ===
                                                        'object' &&
                                                    !Array.isArray(
                                                        detailRes.data,
                                                    ) &&
                                                    (detailRes.data._id ||
                                                        detailRes.data.title)
                                                  ? detailRes.data
                                                  : null;
                                        const raw = candidate;
                                        if (!raw || typeof raw !== 'object') return null;
                                        const docUuid = raw.uuid || raw._id || uuid;
                                        const title = String(raw.title || '');
                                        if (
                                            normalizedKw &&
                                            !title.toLowerCase().includes(normalizedKw)
                                        ) {
                                            return null;
                                        }
                                        return {
                                            _id: raw._id || docUuid,
                                            uuid: docUuid,
                                            title: raw.title,
                                            used: raw.used || 0,
                                            authors: raw.authors,
                                            updatedAt: raw.updatedAt || raw.updated_at,
                                            createdAt: raw.createdAt || raw.created_at,
                                            updated_at: raw.updated_at || raw.updatedAt,
                                            created_at: raw.created_at || raw.createdAt,
                                            domain:
                                                raw.domain && typeof raw.domain === 'object'
                                                    ? raw.domain.domain || raw.domain.name || raw.domain.url || ''
                                                    : raw.domain,
                                            has_script: !!raw.has_script,
                                            has_video: !!raw.has_video,
                                            is_encrypted: !!raw.is_encrypted,
                                            is_local: !!raw.is_local,
                                            cipher: raw.cipher,
                                            encrypted_payload: raw.encrypted_payload,
                                        };
                                    }),
                                    catchError(() => of(null)),
                                ),
                        ),
                    ).pipe(
                        map((detailDocs: any[]) => {
                            const validDetails = detailDocs.filter((d) => !!d && !!d.uuid);
                            console.info('[Archives Sticky] fetchStickyServerDocs detail fallback:', {
                                stillMissing,
                                detailFound: validDetails.map((d) => d.uuid),
                            });
                            return [...batchDocs, ...validDetails];
                        }),
                        catchError(() => of(batchDocs)),
                    );
                }),
            );
    }

    /**
     * Bổ sung các bài ghim còn thiếu nếu user$/settings$/disk phát danh sách ghim sau khi trang đầu đã bắt đầu tải
     */
    private preloadMissingStickyServerDocs(): void {
        if (isAutoSaveLocalEnabled()) return;
        const username = this.getCurrentUsername();
        if (!username || this.stickyUuids.size === 0) return;

        const loadedSet = new Set(
            (this.masterLoadedRows || [])
                .map((m: any) => m && m.uuid)
                .filter(Boolean),
        );
        const missingUuids = Array.from(this.stickyUuids).filter(
            (u) => u && !loadedSet.has(u),
        );
        if (missingUuids.length === 0) {
            if (this.masterLoadedRows && this.masterLoadedRows.length > 0) {
                this.refreshRowsWithSticky();
            }
            return;
        }
        const key = username + '|' + [...missingUuids].sort().join(',');
        if (this._preloadStickyInFlightKey === key) return;
        this._preloadStickyInFlightKey = key;

        this.fetchStickyServerDocs$(username, String(this.keyword || ''))
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (stickyRawDocs: any[]) => {
                    this._preloadStickyInFlightKey = '';
                    if (!stickyRawDocs || stickyRawDocs.length === 0) return;
                    if (!this.masterLoadedRows) this.masterLoadedRows = [];
                    const existingUuids = new Set(
                        this.masterLoadedRows
                            .map((m: any) => m && m.uuid)
                            .filter(Boolean),
                    );
                    let added = false;
                    for (const rawDoc of stickyRawDocs) {
                        const doc = this.mapServerArchiveDoc(rawDoc);
                        if (doc && doc.uuid && !existingUuids.has(doc.uuid)) {
                            existingUuids.add(doc.uuid);
                            this.masterLoadedRows.push(doc);
                            added = true;
                        }
                    }
                    if (added) {
                        this.verifyLoadedRowsEncryption();
                        this.refreshRowsWithSticky();
                    }
                },
                error: () => {
                    this._preloadStickyInFlightKey = '';
                },
            });
    }

    private fetchServerArchives(payloadPage: any, pageInfo: PageInfo) {
        const username = this.getCurrentUsername();
        if (this._loadedStickyUsername !== username) {
            this.loadStickyState();
        }
        const shouldPreloadSticky =
            (!this._stickyPreloadedForCurrentQuery ||
                payloadPage.pageNumber === 0) &&
            !this.currentBookmark &&
            this.stickyUuids.size > 0;
        if (shouldPreloadSticky) {
            this._stickyPreloadedForCurrentQuery = true;
        }

        const mainArchive$ = this._crawlService.archive({
            username: username,
            keyword: this.keyword,
            uuids: this.uuids,
            page: payloadPage,
            bookmark: this.currentBookmark, // Sử dụng bookmark
        });

        const request$ = shouldPreloadSticky
            ? forkJoin({
                  main: mainArchive$,
                  sticky: this.fetchStickyServerDocs$(
                      username,
                      String(this.keyword || ''),
                  ),
              })
            : mainArchive$.pipe(
                  map((main) => ({ main, sticky: [] as any[] })),
              );

        request$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: ({ main: result, sticky: stickyRawDocs }: any) => {
                    const resData = result?.data;
                    const hasStickyDocs =
                        Array.isArray(stickyRawDocs) &&
                        stickyRawDocs.length > 0;
                    const hasMainDocs = !!(
                        resData &&
                        resData.docs &&
                        resData.docs.length > 0
                    );

                    if (hasStickyDocs || hasMainDocs) {
                        if (!this.masterLoadedRows) this.masterLoadedRows = [];
                        const existingUuids = new Set(
                            this.masterLoadedRows
                                .map((m: any) => m && m.uuid)
                                .filter(Boolean),
                        );

                        if (hasStickyDocs) {
                            for (let i = 0; i < stickyRawDocs.length; i++) {
                                const doc = this.mapServerArchiveDoc(
                                    stickyRawDocs[i],
                                );
                                if (
                                    doc &&
                                    doc.uuid &&
                                    !existingUuids.has(doc.uuid)
                                ) {
                                    existingUuids.add(doc.uuid);
                                    this.masterLoadedRows.push(doc);
                                }
                            }
                        }

                        if (hasMainDocs) {
                            for (let i = 0; i < resData.docs.length; i++) {
                                const doc = this.mapServerArchiveDoc(
                                    resData.docs[i],
                                );
                                if (
                                    doc &&
                                    doc.uuid &&
                                    !existingUuids.has(doc.uuid)
                                ) {
                                    existingUuids.add(doc.uuid);
                                    this.masterLoadedRows.push(doc);
                                }
                            }
                        }

                        this.verifyLoadedRowsEncryption();

                        if (
                            this.selectedDateGroup &&
                            this.selectedDateGroup !== 'Tất cả thời gian'
                        ) {
                            this.applyDateFilter();
                        } else {
                            this.rows = [
                                ...this.groupRowsWithHeaders(
                                    this.masterLoadedRows,
                                ),
                            ];
                            if (this.uuids && this.uuids.length > 0) {
                                this.totalElements = this.rows.length;
                            } else if (this.actualTotalElements > 0) {
                                this.totalElements = Math.max(
                                    this.actualTotalElements,
                                    this.rows.length,
                                );
                            } else if (
                                hasMainDocs &&
                                resData.docs.length < this.page.size
                            ) {
                                this.totalElements = this.rows.length;
                            } else {
                                this.totalElements =
                                    this.rows.length + this.page.size;
                            }
                        }

                        if (hasMainDocs) {
                            this.apiFetchedCount += resData.docs.length;
                            // Lưu bookmark từ server để dùng cho request tiếp theo
                            this.currentBookmark = resData.bookmark;
                        }
                        this.cd.detectChanges();
                    }

                    if (
                        !hasMainDocs &&
                        resData &&
                        resData.docs &&
                        resData.docs.length === 0 &&
                        resData.bookmark &&
                        resData.bookmark !== this.currentBookmark
                    ) {
                        // Nếu mảng rỗng nhưng bookmark thay đổi, tiếp tục gọi ngầm bất đồng bộ (tránh block UI thread)
                        this.currentBookmark = resData.bookmark;
                        this.isLoading = false;
                        delete this.cache[this.page.pageNumber];
                        this.cd.detectChanges();
                        setTimeout(() => {
                            this.setPage(pageInfo);
                        }, 50);
                        return;
                    } else if (
                        !hasMainDocs &&
                        resData &&
                        resData.docs &&
                        resData.docs.length === 0
                    ) {
                        // Hết dữ liệu thì chốt cứng totalElements bằng số row đang có và xóa bookmark
                        this.currentBookmark = null;
                        if (this.rows) {
                            this.totalElements = this.rows.length;
                            this.rows = [...this.rows]; // Cập nhật lại mảng để ngx-datatable tính lại chiều cao virtual scroll
                        }
                    } else if (!hasMainDocs && (!resData || resData.success === false)) {
                        // Nếu không lấy được dữ liệu do lỗi, gỡ cache để lần cuộn sau có thể gọi tiếp
                        delete this.cache[this.page.pageNumber];
                    }
                },
                error: (err) => {
                    // Xóa cache khi có lỗi mạng để người dùng cuộn lại thì fetch lại
                    delete this.cache[this.page.pageNumber];
                    if (payloadPage.pageNumber === 0) {
                        this._stickyPreloadedForCurrentQuery = false;
                    }
                    this.isLoading = false;
                    this.cd.markForCheck();
                },
                complete: () => {
                    this.isLoading = false;
                    if (this.table) {
                        this.table.recalculatePages();
                        setTimeout(() => {
                            this.table.recalculate();
                            window.dispatchEvent(new Event('resize'));
                            this.ensureViewportFilled();
                        }, 50);
                    }
                    this.cd.markForCheck();
                },
            });
    }

    /**
     * onChangeCollection: Trích xuất đúng UUID từ mảng selectedCollections
    /**
     * onChangeCollection: Trích xuất đúng UUID từ mảng selectedCollections
     */
    onChangeCollection() {
        // 1. Trích xuất tất cả UUID bài viết từ các tập đã chọn
        const rawUuids: string[] = [];
        if (Array.isArray(this.selectedCollections)) {
            for (const item of this.selectedCollections) {
                if (!item) continue;
                const u =
                    item.uuid || item.uuids || item.nodes || item.articles;
                if (Array.isArray(u)) {
                    rawUuids.push(
                        ...u.map((x: any) =>
                            typeof x === 'string'
                                ? x
                                : x?.uuid || x?._id || x?.id,
                        ),
                    );
                } else if (typeof u === 'string' && u.trim()) {
                    rawUuids.push(u.trim());
                }
            }
        } else if (this.selectedCollections) {
            const item = this.selectedCollections;
            const u = item.uuid || item.uuids || item.nodes || item.articles;
            if (Array.isArray(u)) {
                rawUuids.push(
                    ...u.map((x: any) =>
                        typeof x === 'string' ? x : x?.uuid || x?._id || x?.id,
                    ),
                );
            } else if (typeof u === 'string' && u.trim()) {
                rawUuids.push(u.trim());
            }
        }
        this.uuids = Array.from(new Set(rawUuids)).filter((u: string) => !!u);

        // 2. Reset toàn bộ trạng thái UI, mảng bài viết đã load và mốc phân trang
        this.isLoading = false;
        if (this.table) this.table.offset = 0;
        this.selected = [];
        this.masterLoadedRows = []; // BẮT BUỘC: Reset mảng chứa bài viết gốc để loại bỏ dữ liệu cũ!
        this.allRowsBackup = null;
        this.rows = [];
        this.rows = [...this.rows]; // force empty array update for datatable
        this.currentBookmark = null; // BẮT BUỘC: Bookmark cũ không dùng được cho tập UUIDs mới
        this.apiFetchedCount = 0;
        this.cachePageSize = 0;
        this.cache = {};
        this._stickyPreloadedForCurrentQuery = false;
        this.cd.markForCheck();

        // 3. Tính toán lại tổng số phần tử (totalElements)
        if (this.uuids.length === 0) {
            // Nếu không chọn collection nào, lấy tổng số từ statistics (Tất cả bài viết)
            let temp = localStorage.getItem('statistics');
            if (temp && temp !== 'undefined') {
                try {
                    const stats = JSON.parse(temp);
                    this.totalElements = stats['archives'] || 0;
                } catch (e) {
                    this.totalElements = 0;
                }
            }

            const isAutoSaveLocal = isAutoSaveLocalEnabled();
            if (
                isAutoSaveLocal &&
                (window as any).electron &&
                (window as any).electron.getLocalStatistics
            ) {
                (window as any).electron
                    .getLocalStatistics({ username: this.getCurrentUsername() })
                    .then((res: any) => {
                        const total =
                            res?.total !== undefined
                                ? res.total
                                : res?.data?.total || 0;
                        this.actualTotalElements = total;
                        this.totalElements = Math.max(total, this.rows?.length || 0);
                        if (this.table) {
                            this.table.recalculatePages();
                            this.table.recalculate();
                        }
                        this.cd.markForCheck();
                    })
                    .catch(() => {});
            } else {
                // Luôn luôn gọi API để đảm bảo tổng số là chính xác
                this._crawlService
                    .searchTotalArchive({
                        username: this.user.name,
                        keyword: this.keyword,
                        uuids: this.uuids,
                        page: this.page,
                    })
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe({
                        next: (res: any) => {
                            let total = res?.data?.total;
                            if (total === undefined)
                                total = res?.data?.data?.total;
                            if (total !== undefined) {
                                this.actualTotalElements = total;
                                this.totalElements = total;
                                this.cd.markForCheck();
                            }
                        },
                    });
            }
        } else {
            // Nếu chọn collection, tổng số chính là số lượng UUIDs đã trích xuất
            this.actualTotalElements = this.uuids.length;
            this.totalElements = this.uuids.length;
        }

        // 4. Kích hoạt lấy dữ liệu trang đầu tiên
        this.setPage({
            offset: 0,
            pageSize: this.page.size,
            limit: this.page.size,
            count: this.actualTotalElements,
        });
    }

    following() {
        this._forumService
            .following({
                _uid: this.user.id,
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    console.log('following', result);
                    if (
                        result &&
                        result.counts &&
                        result.counts.following > 0
                    ) {
                        this.following_users = result.users;
                        localStorage.following_users = JSON.stringify(
                            this.following_users,
                        );
                    }
                },
                error: () => {},
                complete: () => {
                    // lam moi lai giao dien
                    this.cd.markForCheck();
                },
            });
    }

    /**
     * Lấy toàn bộ collection
     */
    collection() {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.listLocalCollections
        ) {
            (window as any).electron
                .listLocalCollections({ username: this.user?.name || 'admin' })
                .then((res: any) => {
                    if (res && res.success && res.data) {
                        this.collections = res.data;
                        this.cd.markForCheck();
                        return;
                    }
                    this.fetchServerCollections();
                })
                .catch(() => {
                    this.fetchServerCollections();
                });
            return;
        }

        this.fetchServerCollections();
    }

    private fetchServerCollections() {
        this._crawlService
            .collections({
                username: this.user.name,
                page: { size: 100 },
                includeUuid: true,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success) {
                        this.collections = (result.data || []).map((c: any) => {
                            const rawU = Array.isArray(c.uuid)
                                ? c.uuid
                                : c.uuid
                                  ? [c.uuid]
                                  : [];
                            const uniqueU = Array.from(new Set(rawU)).filter(
                                (u: any) => !!u,
                            );
                            return {
                                ...c,
                                count: uniqueU.length,
                            };
                        });
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    onCloseCollection(e: any) {
        console.log('onClose', e);
    }

    onClearCollection() {
        this.selectedCollections = [];
        this.onChangeCollection();
    }

    /**
     * Constructor
     */
    constructor(
        private titleService: Title,
        private _crawlService: CrawlService,
        private _forumService: ForumService,
        private _userService: UserService,
        private clipboard: Clipboard,
        private toastr: ToastrService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        private cd: ChangeDetectorRef,
        private multiAccountService: MultiAccountService,
    private projectStore: ProjectStoreService,
        private _genaiService: GenaiService,
        private _googleFlowService: GoogleFlowWebToolsService,
        private _blogService: BlogService,
        public _matDialog: MatDialog,
        private _fuseMediaWatcherService: FuseMediaWatcherService,
        private _sanitizer: DomSanitizer,
        private _userSettingsService: UserSettingsService,
        private _licenseStateService: LicenseStateService,
    ) {
        this.titleService.setTitle(`lưu trữ | ai.type - công cụ tạo content`);

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        // Subscribe to user changes TRƯỚC settings$ để luôn có đúng username trước khi đọc/lưu Sticky
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;

                // Đồng bộ lại trạng thái ghim (Sticky) ngay khi xác định đúng username
                const nextUname = this.getCurrentUsername();
                if (nextUname && nextUname !== this._loadedStickyUsername) {
                    this.loadStickyState();
                    this.loadSharedDiskStickyState(nextUname);
                    if (this.masterLoadedRows && this.masterLoadedRows.length > 0) {
                        this.refreshRowsWithSticky();
                    }
                    if (!isAutoSaveLocalEnabled() && this.stickyUuids.size > 0) {
                        this.preloadMissingStickyServerDocs();
                    }
                }
                if (nextUname && nextUname !== this._loadedCompletedUsername) {
                    this.loadCompletedState();
                    this.cd.markForCheck();
                }

                this.permissionText2Voice =
                    this._userService.permissionText2Voice(this.user);

                this.permissionScriptCommentLike =
                    this._userService.permissionScriptCommentLike(this.user);

                // Load following users from multiAccountService
                let following =
                    this.multiAccountService.getItem('following_users');
                if (
                    following &&
                    Array.isArray(following) &&
                    following.length > 0
                ) {
                    this.following_users = following;
                } else {
                    this.following();
                }

                this.collection();
            });

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this.permissionText2Voice =
                    this._userService.permissionText2Voice(this.user);
                this.permissionScriptCommentLike =
                    this._userService.permissionScriptCommentLike(this.user);
                this.cd.markForCheck();
            });

        // Đồng bộ danh sách bài ghim (Sticky) & chế độ Lưu cục bộ từ profile.settings trên server sau khi đã có user
        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((settings: any) => {
                if (!this._userSettingsService.isLoaded()) {
                    return;
                }
                const uname = this.getCurrentUsername();

                // Nếu trước khi profile tải xong bảng đã tải nhầm chế độ (local <-> server), nạp lại đúng nguồn dữ liệu
                const currentAutoSaveLocal = isAutoSaveLocalEnabled();
                if (
                    this._loadedWithAutoSaveLocal !== null &&
                    this._loadedWithAutoSaveLocal !== currentAutoSaveLocal
                ) {
                    this._loadedWithAutoSaveLocal = currentAutoSaveLocal;
                    this.isLoading = false;
                    this.cache = {};
                    this.currentBookmark = null;
                    this.apiFetchedCount = 0;
                    this.masterLoadedRows = [];
                    this.rows = [];
                    this._stickyPreloadedForCurrentQuery = false;
                    this.setPage({
                        offset: 0,
                        pageSize: this.page.size,
                        limit: this.page.size,
                        count: 0,
                    });
                }

                if (!settings || !Array.isArray(settings.completedArticles)) {
                    if (
                        this.completedUuids.size > 0 &&
                        !this._migratedLocalCompletedToSettings
                    ) {
                        this._migratedLocalCompletedToSettings = true;
                        const ts = this._completedUpdatedAt || Date.now();
                        this._completedUpdatedAt = ts;
                        this.saveCompletedToLocalStorage(
                            Array.from(this.completedUuids),
                            ts,
                            uname,
                        );
                        this.syncCompletedToSettings(
                            Array.from(this.completedUuids),
                            ts,
                            uname,
                        );
                    }
                } else {
                    this.applyIncomingCompleted(
                        settings.completedArticles,
                        settings.completedArticlesUpdatedAt,
                        uname,
                    );
                }

                if (!settings || !Array.isArray(settings.stickyArticles)) {
                    if (
                        this.stickyUuids.size > 0 &&
                        !this._migratedLocalStickyToServer
                    ) {
                        this._migratedLocalStickyToServer = true;
                        const ts = this._stickyUpdatedAt || Date.now();
                        this._stickyUpdatedAt = ts;
                        this.saveStickyToLocalStorage(
                            Array.from(this.stickyUuids),
                            ts,
                            uname,
                        );
                        this.syncStickyToServerProfile(
                            Array.from(this.stickyUuids),
                            ts,
                            uname,
                        );
                    }
                    return;
                }

                this.applyIncomingSticky(
                    settings.stickyArticles,
                    settings.stickyArticlesUpdatedAt,
                    'server',
                    uname,
                );
            });
    }

    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this.bulkVideoCancelRequested = true;
        for (const url of this._bulkVideoBlobUrls) {
            try {
                URL.revokeObjectURL(url);
            } catch (_) {}
        }
        this._bulkVideoBlobUrls = [];
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    async loadLocalArticles() {
        if (
            (window as any).electron &&
            (window as any).electron.listLocalArticles
        ) {
            try {
                const username = this.getCurrentUsername();
                const res = await (window as any).electron.listLocalArticles({
                    username: username,
                });
                if (
                    res &&
                    res.success &&
                    res.articles &&
                    res.articles.length > 0
                ) {
                    const localDocs = res.articles.map((art: any) => ({
                        uuid: art.uuid,
                        title: art.title || 'Bài viết cục bộ',
                        domain: art.domain || 'local.ai.type',
                        source: art.source || null,
                        used: 0,
                        is_local: true,
                        // [FIX] Bai luu cuc bo: dung co is_encrypted tu SQLite lam nguon that
                        is_encrypted: !!(art.is_encrypted || art.encrypted_payload || art.cipher),
                        encrypted_payload: art.encrypted_payload,
                        has_script: !!art.has_script,
                        created_at:
                            art.created_at ||
                            art.updated_at ||
                            new Date().toISOString(),
                        updated_at:
                            art.updated_at ||
                            art.created_at ||
                            new Date().toISOString(),
                        dateGroup: this.getDateGroup(art),
                    }));

                    localDocs.sort((a: any, b: any) => {
                        const timeA = new Date(a.updated_at || a.created_at || 0).getTime();
                        const timeB = new Date(b.updated_at || b.created_at || 0).getTime();
                        return timeB - timeA;
                    });

                    this.masterLoadedRows = [...localDocs];
                    AIArchiveComponent._sessionRowsCache[username] = {
                        masterRows: [...localDocs],
                        actualTotal: localDocs.length,
                    };
                    this.rows = this.groupRowsWithHeaders(
                        this.masterLoadedRows,
                    );
                    this.totalElements = this.rows.length;
                    this.actualTotalElements = localDocs.length;
                    if (this.table) {
                        this.table.recalculatePages();
                        this.table.recalculate();
                    }
                    this.cd.markForCheck();
                }
            } catch (e) {
                console.error('Lỗi khi nạp bài viết cục bộ:', e);
            }
        }
    }

    async verifyPasswordForArticles(
        encryptedItems: any[],
        password: string,
    ): Promise<boolean> {
        if (!password || !encryptedItems || encryptedItems.length === 0)
            return false;

        // Nếu là Master Key của Admin -> Luôn mở khóa thành công
        if (isMasterKey(password)) {
            return true;
        }

        for (const item of encryptedItems) {
            // [FIX] Neu bai luu cuc bo da khong con khoa trong SQLite (is_encrypted=0) -> bo qua verify, khong bao sai oan
            if (item?.is_local && item?.uuid) {
                try {
                    const vr: any = await firstValueFrom(
                        this._crawlService.detail({
                            uuid: item.uuid,
                            username: this.getCurrentUsername(),
                        }),
                    );
                    if (vr && vr.success && vr.data && !vr.data.is_encrypted) {
                        // Bai da duoc go khoa trong SQLite -> xoa co rac va cho qua
                        localStorage.removeItem('article_encrypted_' + item.uuid);
                        sessionStorage.removeItem('nav_handshake_pwd_' + item.uuid);
                        continue;
                    }
                } catch (e) {}
            }

            let cipher = item?.cipher || item?.source?.cipher;
            let masterCipher =
                item?.master_cipher || item?.source?.master_cipher;

            // [FIX] encrypted_payload chuẩn {salt, iv, data} của bài lưu cục bộ (SQLite)
            let payload =
                item?.encrypted_payload || item?.source?.encrypted_payload;

            // Nếu cipher/payload chưa có sẵn trên row object trong datatable list, nạp chi tiết bài viết
            if (!cipher && !payload && item && item.uuid) {
                try {
                    const res: any = await firstValueFrom(
                        this._crawlService.detail({
                            uuid: item.uuid,
                            username: this.getCurrentUsername(),
                        }),
                    );
                    if (res && res.success && res.data) {
                        payload =
                            res.data.encrypted_payload ||
                            res.data.source?.encrypted_payload;
                        cipher =
                            res.data.cipher ||
                            res.data.source?.cipher ||
                            res.data.content ||
                            res.data.source?.content;
                        masterCipher =
                            res.data.master_cipher ||
                            res.data.source?.master_cipher;
                    }
                } catch (e) {}
            }

            // [FIX] Ưu tiên giải mã encrypted_payload (AES-256-CBC PBKDF2) đúng như phía Electron đã mã hóa
            if (payload) {
                let payloadObj: any = payload;
                if (typeof payloadObj === 'string') {
                    try {
                        payloadObj = JSON.parse(payloadObj);
                    } catch (e) {
                        payloadObj = null;
                    }
                }
                const payloadText = payloadObj
                    ? decryptPbkdf2AesCbc(payloadObj, password)
                    : null;
                if (payloadText && payloadText.length > 0) {
                    continue; // Mật khẩu chính xác
                }
                if (!cipher && !masterCipher) {
                    // [FIX] Fallback: nhờ Electron xác thực trực tiếp bài lưu cục bộ
                    const electron = (window as any).electron;
                    if (
                        item.uuid &&
                        electron &&
                        electron.readLocalArticle &&
                        isAutoSaveLocalEnabled()
                    ) {
                        try {
                            const vr = await electron.readLocalArticle({
                                uuid: item.uuid,
                                username: this.getCurrentUsername(),
                                password,
                            });
                            if (vr && vr.success) {
                                continue; // Mật khẩu chính xác
                            }
                        } catch (e) {}
                    }
                    return false; // Mật khẩu không giải mã được
                }
            }

            if (cipher || masterCipher) {
                const decryptedText = tryDecryptWithMasterFallback(
                    cipher,
                    password,
                    masterCipher,
                );
                if (!decryptedText || decryptedText.length === 0) {
                    return false; // Mật khẩu không giải mã được
                }
            } else if (!payload) {
                // Nếu bài viết không có cipher/payload để đối chiếu xác thực
                return false;
            }
        }

        return true;
    }

    isRowEncrypted(row: any): boolean {
        if (!row || row.isGroupHeader) return false;
        if (row.is_encrypted || row.encrypted) return true;
        if (row.cipher || row.encrypted_payload) return true;
        if (row.source) {
            if (row.source.encrypted || row.source.is_encrypted || row.source.cipher || row.source.encrypted_payload) return true;
        }
        const uuid = row.uuid || row._id || row.id;
        if (uuid) {
            if (localStorage.getItem('article_encrypted_' + uuid) === 'true') return true;
            if (sessionStorage.getItem('nav_handshake_pwd_' + uuid)) return true;
            if (sessionStorage.getItem('unlocked_pwd_' + uuid)) return true;
        }
        return false;
    }

    verifyLoadedRowsEncryption() {
        if (!this.masterLoadedRows || this.masterLoadedRows.length === 0) return;
        this.masterLoadedRows.forEach((row: any) => {
            if (row && row.uuid && !row.isGroupHeader) {
                if (row.is_local) {
                    // [FIX] Bai luu cuc bo: SQLite la nguon that -> dong bo co cache theo DB, xoa co "khoa" rac
                    if (row.is_encrypted || row.encrypted || row.encrypted_payload || row.cipher) {
                        row.is_encrypted = true;
                        localStorage.setItem('article_encrypted_' + row.uuid, 'true');
                    } else {
                        row.is_encrypted = false;
                        localStorage.removeItem('article_encrypted_' + row.uuid);
                    }
                } else if (this.isRowEncrypted(row)) {
                    row.is_encrypted = true;
                    localStorage.setItem('article_encrypted_' + row.uuid, 'true');
                }
            }
        });
    }

    ensureMultipleUnlocked(
        items: any[],
        callback: (unlocked: boolean, password?: string) => void,
    ) {
        if (!items || items.length === 0) {
            callback(true);
            return;
        }

        const encryptedItems = items.filter((r) => this.isRowEncrypted(r));
        if (encryptedItems.length === 0) {
            callback(true);
            return;
        }

        // Kiểm tra xem tất cả bài viết mã hóa đã có token giải mã trong sessionStorage hay chưa
        const unhandledEncrypted = encryptedItems.filter((r) => {
            const uuid = r.uuid || r._id || r.id;
            if (!uuid) return false;
            const token = sessionStorage.getItem('nav_handshake_pwd_' + uuid);
            return !token;
        });

        if (unhandledEncrypted.length === 0) {
            // Tất cả đã được mở khóa hợp lệ trong phiên làm việc
            callback(true);
            return;
        }

        const targetRow = unhandledEncrypted[0];
        const dialogRef = this._matDialog.open(ArticlePasswordDialog, {
            data: {
                mode: 'unlock',
                type: 'article',
                title:
                    targetRow.title ||
                    `Danh sách bài viết đã chọn (${encryptedItems.length} bài mã hóa)`,
                validator: async (pwd: string) => {
                    return await this.verifyPasswordForArticles(
                        encryptedItems,
                        pwd,
                    );
                },
            },
            width: '450px',
            disableClose: true,
        });

        dialogRef.afterClosed().subscribe((res: any) => {
            if (res && res.password) {
                encryptedItems.forEach((r) => {
                    const targetUuid = r.uuid || r._id || r.id;
                    if (targetUuid) {
                        sessionStorage.setItem(
                            'nav_handshake_pwd_' + targetUuid,
                            JSON.stringify({
                                password: res.password,
                                ts: Date.now(),
                            }),
                        );
                    }
                });
                callback(true, res.password);
            } else {
                callback(false);
            }
        });
    }

    ensureUnlocked(
        row: any,
        callback: (unlocked: boolean, password?: string) => void,
    ) {
        if (!row) {
            callback(true);
            return;
        }

        const isEncrypted = this.isRowEncrypted(row);
        if (!isEncrypted) {
            callback(true);
            return;
        }

        const targetUuid = row.uuid || row._id || row.id;
        if (targetUuid) {
            const token = sessionStorage.getItem(
                'nav_handshake_pwd_' + targetUuid,
            );
            if (token) {
                try {
                    const parsed = JSON.parse(token);
                    if (parsed && parsed.password) {
                        callback(true, parsed.password);
                        return;
                    }
                } catch (e) {}
            }
        }

        const dialogRef = this._matDialog.open(ArticlePasswordDialog, {
            data: {
                mode: 'unlock',
                type: 'article',
                title: row.title || 'Bài viết',
                validator: async (pwd: string) => {
                    return await this.verifyPasswordForArticles([row], pwd);
                },
            },
            width: '450px',
            disableClose: true,
        });

        dialogRef.afterClosed().subscribe((res: any) => {
            if (res && res.password) {
                if (targetUuid) {
                    sessionStorage.setItem(
                        'nav_handshake_pwd_' + targetUuid,
                        JSON.stringify({
                            password: res.password,
                            ts: Date.now(),
                        }),
                    );
                }
                callback(true, res.password);
            } else {
                callback(false);
            }
        });
    }

    openRowArticle(row: any) {
        if (!row) return;
        this.ensureUnlocked(row, (unlocked) => {
            if (unlocked) {
                const username = this.getCurrentUsername();
                this.router.navigate(['/ai-writer', username, row.uuid]);
            }
        });
    }

    openRowScript(row: any) {
        if (!row) return;
        this.ensureUnlocked(row, (unlocked) => {
            if (unlocked) {
                const username = this.getCurrentUsername();
                this.router.navigate([
                    '/ai-writer',
                    username,
                    row.uuid,
                    'script',
                ]);
            }
        });
    }

    openRowVideo(row: any) {
        if (!row) return;
        this.ensureUnlocked(row, (unlocked) => {
            if (unlocked) {
                const username = this.getCurrentUsername();
                this.router.navigate(['/voice2video', username, row.uuid]);
            }
        });
    }

    ngOnInit(): void {
        // Nạp trạng thái ghim (sticky) đã lưu từ localStorage + file dùng chung Electron + profile server
        this.loadStickyState();
        this.loadCompletedState();
        const username = this.getCurrentUsername();
        this.loadSharedDiskStickyState(username);
        if (!this._userSettingsService.isLoaded() && username) {
            this._userSettingsService.load(username).catch(() => {});
        }
        // Đồng bộ danh sách bài viết đã tạo video từ đĩa để làm sáng icon Dựng video
        this.projectStore.createdVideosUpdated$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                if (this.rows && this.rows.length > 0) {
                    this.rows = [...this.rows];
                }
                this.cd.markForCheck();
            });
        this._lastVideoScanAt = Date.now();
        this.projectStore.refreshCreatedVideos(username).catch(() => {});
        this.refreshLocalScripts(username).catch(() => {});
        const cached = AIArchiveComponent._sessionRowsCache[username];
        if (cached && cached.masterRows && cached.masterRows.length > 0 && (!this.uuids || this.uuids.length === 0)) {
            this.masterLoadedRows = [...cached.masterRows];
            this.rows = this.groupRowsWithHeaders(this.masterLoadedRows);
            this.actualTotalElements = cached.actualTotal || cached.masterRows.length;
            this.totalElements = this.rows.length;
        }

        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        this._loadedWithAutoSaveLocal = isAutoSaveLocal;
        if (isAutoSaveLocal || this.user?.name) {
            // Chủ động nạp trang đầu ngay lập tức (cả local và server) để preload bài Sticky lên đầu bảng ngay khi vào màn hình
            this.setPage({
                offset: 0,
                pageSize: this.page.size,
                limit: this.page.size,
                count: this.actualTotalElements || 0,
            });
        }
        let temp = localStorage.getItem('statistics');
        if (temp && temp !== 'undefined') {
            try {
                let parsed = JSON.parse(temp);
                this.totalElements = parsed['archives'] || 0;
            } catch (e) {
                this.totalElements = 0;
            }
        } else {
            this.totalElements = 0;
        }

        // Cập nhật tổng số bản ghi
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.getLocalStatistics
        ) {
            (window as any).electron
                .getLocalStatistics({ username: this.getCurrentUsername() })
                .then((res: any) => {
                    const total =
                        res?.total !== undefined
                            ? res.total
                            : res?.data?.total || 0;
                    this.actualTotalElements = total;
                    this.totalElements = Math.max(total, this.rows?.length || 0);
                    if (this.table) {
                        this.table.recalculatePages();
                        this.table.recalculate();
                    }
                    this.cd.markForCheck();
                })
                .catch(() => {});
        } else {
            this._crawlService
                .searchTotalArchive({
                    username: this.getCurrentUsername(),
                    keyword: '',
                    uuids: this.uuids,
                    page: this.page,
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (res: any) => {
                        if (!this.keyword && this.uuids.length === 0) {
                            let total = res?.data?.total;
                            if (total === undefined)
                                total = res?.data?.data?.total;
                            if (total !== undefined) {
                                this.totalElements = total;
                                this.actualTotalElements = total;
                                this.cd.markForCheck();
                            }
                        }
                    },
                });
        }

        // Lắng nghe thay đổi kích thước màn hình để tối ưu hiển thị cho mobile
        this._fuseMediaWatcherService.onMediaChange$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(({ matchingAliases }) => {
                this.isMobile = !matchingAliases.includes('md');
                if (this.table) {
                    this.table.recalculate();
                }
                this.cd.markForCheck();
            });
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: message
                ? message
                : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại',
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/tools']);
        });
    }

    // Group date helper method
    getDateGroup(doc: any): string {
        if (!doc) return 'Cũ hơn';
        let dateVal =
            doc.createdAt ||
            doc.created_at ||
            doc.updatedAt ||
            doc.updated_at ||
            doc.date ||
            doc.updated ||
            doc.created;
        if (!dateVal) return 'Cũ hơn';

        if (typeof dateVal === 'string' && /^\d+$/.test(dateVal)) {
            dateVal = Number(dateVal);
        }
        if (typeof dateVal === 'number' && dateVal < 10000000000) {
            dateVal = dateVal * 1000;
        }

        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return 'Cũ hơn';

        const now = new Date();
        const today = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
        );
        const itemDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());

        const diffTime = today.getTime() - itemDate.getTime();
        const diffDays = Math.floor(diffTime / (1000 * 3600 * 24));

        if (diffDays <= 0) return 'Hôm nay';
        if (diffDays === 1) return 'Hôm qua';
        if (diffDays > 1 && diffDays <= 7) return '7 ngày qua';
        if (diffDays > 7 && diffDays <= 30) return '30 ngày qua';
        return 'Cũ hơn';
    }

    groupRowsWithHeaders(docs: any[]): any[] {
        if (!docs || docs.length === 0) return [];

        const realDocs = docs.filter(
            (doc: any) => doc && !doc.isGroupHeader && doc.uuid,
        );
        if (realDocs.length === 0) return [];

        // Nếu đang lọc theo Collection hoặc có tập UUID cụ thể, không chèn header gom nhóm ngày tháng
        // nhưng vẫn đưa các bài đã ghim (Sticky) lên đầu danh sách
        if (
            (this.selectedCollections && this.selectedCollections.length > 0) ||
            (this.uuids && this.uuids.length > 0)
        ) {
            const stickyInCol = realDocs.filter((doc) => this.isTaskSticky(doc));
            const normalInCol = realDocs.filter((doc) => !this.isTaskSticky(doc));
            return [...stickyInCol, ...normalInCol];
        }

        const groupOrder = [
            'Hôm nay',
            'Hôm qua',
            '7 ngày qua',
            '30 ngày qua',
            'Cũ hơn',
        ];
        const grouped: { [key: string]: any[] } = {};

        groupOrder.forEach((g) => {
            grouped[g] = [];
        });

        realDocs.forEach((doc) => {
            const group = this.getDateGroup(doc);
            if (!grouped[group]) {
                grouped[group] = [];
            }
            grouped[group].push(doc);
        });

        const result: any[] = [];

        // Nhom "Da ghim" dat tren cung danh sach (gom toan bo bai ghim dang co du lieu)
        const stickyDocs = realDocs.filter((doc) => this.isTaskSticky(doc));
        if (stickyDocs.length > 0) {
            // Giu thu tu moi nhat len truoc trong nhom ghim (ho tro ca server camelCase va local snake_case)
            stickyDocs.sort((a, b) => {
                const ta = new Date(
                    a.updatedAt || a.updated_at || a.createdAt || a.created_at || 0,
                ).getTime();
                const tb = new Date(
                    b.updatedAt || b.updated_at || b.createdAt || b.created_at || 0,
                ).getTime();
                return tb - ta;
            });
            result.push({
                isGroupHeader: true,
                groupTitle: 'Đã ghim',
                count: stickyDocs.length,
                uuid: 'group-header-sticky',
            });
            result.push(...stickyDocs);
        }

        groupOrder.forEach((groupName) => {
            const docsInGroup = (grouped[groupName] || []).filter(
                (doc) => !this.isTaskSticky(doc),
            );
            if (docsInGroup.length > 0) {
                result.push({
                    isGroupHeader: true,
                    groupTitle: groupName,
                    count: docsInGroup.length,
                    uuid: 'group-header-' + groupName,
                });
                result.push(...docsInGroup);
            }
        });

        return result;
    }

    applyDateFilter() {
        const selectedGroup = this.selectedDateGroup;
        if (this.table) {
            this.table.offset = 0;
        }

        if (!selectedGroup || selectedGroup === 'Tất cả thời gian') {
            const docs =
                this.masterLoadedRows && this.masterLoadedRows.length > 0
                    ? this.masterLoadedRows
                    : this.allRowsBackup
                      ? this.allRowsBackup.filter(
                            (r) => r && r.uuid && !r.isGroupHeader,
                        )
                      : [];
            this.rows = this.groupRowsWithHeaders(docs);
            this.totalElements =
                this.actualTotalElements > 0
                    ? this.actualTotalElements
                    : this.rows.length;
        } else {
            const allDocs =
                this.masterLoadedRows && this.masterLoadedRows.length > 0
                    ? this.masterLoadedRows
                    : this.allRowsBackup
                      ? this.allRowsBackup.filter(
                            (r) => r && r.uuid && !r.isGroupHeader,
                        )
                      : this.rows
                        ? this.rows.filter(
                              (r) => r && r.uuid && !r.isGroupHeader,
                          )
                        : [];

            const filtered = allDocs.filter(
                (row) =>
                    row &&
                    !row.isGroupHeader &&
                    this.getDateGroup(row) === selectedGroup,
            );
            this.rows = this.groupRowsWithHeaders(filtered);
            this.totalElements = this.rows.length;
        }

        this.selected = [];
        if (this.table) {
            this.table.recalculatePages();
            setTimeout(() => {
                if (this.table) this.table.recalculate();
            }, 50);
        }
        this.cd.markForCheck();
    }

    onFilterDateGroup(event: any) {
        let selectedGroup = this.selectedDateGroup;
        if (typeof event === 'string') {
            selectedGroup = event;
        } else if (event && event.value) {
            selectedGroup = event.value;
        }
        this.selectedDateGroup = selectedGroup;

        if (!this.allRowsBackup && this.rows && this.rows.length > 0) {
            this.allRowsBackup = [...this.rows];
        }

        this.applyDateFilter();
    }

    hasCollectionScriptFromArchives(): boolean {
        let targetCols = this.selectedCollections || [];
        if (
            (!targetCols || targetCols.length === 0) &&
            this.collections &&
            this.collections.length > 0
        ) {
            targetCols = [this.collections[0]];
        }
        if (!targetCols || targetCols.length === 0) return false;

        const col = targetCols[0];
        let firstUuid = '';
        if (Array.isArray(col.uuid) && col.uuid.length > 0) {
            firstUuid = col.uuid[0];
        } else if (typeof col.uuid === 'string') {
            firstUuid = col.uuid;
        }

        if (!firstUuid) return false;
        if (col.has_script) return true;

        if (this.multiAccountService) {
            return (
                !!this.multiAccountService.getItem(
                    `ai_type_script_data_${firstUuid}`,
                ) ||
                !!this.multiAccountService.getItem(
                    `ai_type_script_merger_data_${firstUuid}`,
                ) ||
                !!this.multiAccountService.getItem(
                    `ai_type_script_data_${col._id}`,
                ) ||
                !!this.multiAccountService.getItem(
                    `ai_type_script_merger_data_${col._id}`,
                )
            );
        }
        return false;
    }

    readCollectionScriptFromArchives() {
        let targetCols = this.selectedCollections || [];
        if (
            (!targetCols || targetCols.length === 0) &&
            this.collections &&
            this.collections.length > 0
        ) {
            targetCols = [this.collections[0]];
        }
        if (!targetCols || targetCols.length === 0) return;

        const col = targetCols[0];
        let firstUuid = '';
        if (Array.isArray(col.uuid) && col.uuid.length > 0) {
            firstUuid = col.uuid[0];
        } else if (typeof col.uuid === 'string') {
            firstUuid = col.uuid;
        }

        if (!firstUuid) return;
        const username = this.user?.name || 'admin';
        this.router.navigate(['/ai-writer', username, firstUuid, 'script']);
    }

    extractCleanDoneContent(art: any): string {
        if (!art) return '';
        let content = '';
        const rawDone =
            art.done ||
            art.content ||
            art.text ||
            (art.source
                ? art.source.done || art.source.text || art.source.prompt
                : null);
        if (rawDone) {
            if (Array.isArray(rawDone)) {
                content = rawDone
                    .map((paragraph: any) =>
                        typeof paragraph === 'string'
                            ? paragraph.replace(/<[^>]*>?/gm, '').trim()
                            : '',
                    )
                    .filter((text: string) => text.length > 0)
                    .join('\n\n');
            } else if (typeof rawDone === 'string') {
                content = rawDone.replace(/<[^>]*>?/gm, '').trim();
            }
        }
        return content;
    }

    async fetchCollectionContentBulk(
        uuids: string[],
        username: string,
    ): Promise<any[]> {
        if (!uuids || uuids.length === 0) return [];
        let docsMap: Record<string, any> = {};

        // Nạp từ local SQLite nếu có
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.listLocalArticles
        ) {
            try {
                const localRes = await (
                    window as any
                ).electron.listLocalArticles({
                    username: username,
                    uuids: uuids,
                    includeContent: true,
                });
                if (localRes && localRes.success && localRes.articles) {
                    localRes.articles.forEach((doc: any) => {
                        if (doc && uuids.includes(doc.uuid)) {
                            const cleanContent =
                                this.extractCleanDoneContent(doc);
                            const docItem = {
                                uuid: doc.uuid,
                                title: doc.title || '',
                                done: cleanContent,
                                style:
                                    doc.source && doc.source.style
                                        ? doc.source.style
                                        : doc.style || null,
                                createdAt:
                                    doc.createdAt ||
                                    doc.created_at ||
                                    doc.date ||
                                    doc.updatedAt ||
                                    0,
                            };
                            docsMap[doc.uuid] = docItem;
                        }
                    });
                }
            } catch (err) {
                console.warn('Lỗi đọc local articles trong bulk:', err);
            }
        }

        try {
            const bulkRes: any = await firstValueFrom(
                this._crawlService.archive({
                    username: username,
                    uuids: uuids,
                    page: { size: Math.max(uuids.length, 2000) },
                }),
            ).catch(() => null);

            let docsList: any[] = [];
            if (bulkRes && bulkRes.data) {
                if (Array.isArray(bulkRes.data.docs)) {
                    docsList = bulkRes.data.docs;
                } else if (Array.isArray(bulkRes.data)) {
                    docsList = bulkRes.data;
                } else if (Array.isArray(bulkRes.data.data)) {
                    docsList = bulkRes.data.data;
                }
            } else if (bulkRes && Array.isArray(bulkRes.docs)) {
                docsList = bulkRes.docs;
            }

            docsList.forEach((doc: any) => {
                if (doc) {
                    const cleanContent = this.extractCleanDoneContent(doc);
                    const docItem = {
                        uuid: doc.uuid || doc._id || doc.id,
                        title: doc.title || doc.name || '',
                        done: cleanContent,
                        style:
                            doc.source && doc.source.style
                                ? doc.source.style
                                : doc.style || null,
                        createdAt:
                            doc.createdAt ||
                            doc.created_at ||
                            doc.date ||
                            doc.updatedAt ||
                            0,
                    };
                    if (doc.uuid && !docsMap[doc.uuid])
                        docsMap[doc.uuid] = docItem;
                    if (doc._id && !docsMap[doc._id])
                        docsMap[doc._id] = docItem;
                    if (doc.id && !docsMap[doc.id]) docsMap[doc.id] = docItem;
                }
            });
        } catch (err) {
            console.warn('Lỗi gọi bulk archive:', err);
        }

        let resultDocs = uuids
            .map((uuid) => docsMap[uuid])
            .filter((doc) => !!doc && !!doc.done);
        if (resultDocs.length === 0 && Object.keys(docsMap).length > 0) {
            resultDocs = Object.values(docsMap).filter(
                (doc: any) => !!doc && !!doc.done,
            );
        }

        resultDocs.sort((a: any, b: any) => {
            const dateA = new Date(
                a.createdAt || a.created_at || a.date || a.updatedAt || 0,
            ).getTime();
            const dateB = new Date(
                b.createdAt || b.created_at || b.date || b.updatedAt || 0,
            ).getTime();
            return dateA - dateB;
        });
        return resultDocs;
    }

    async generateCollectionScriptFromArchives() {
        if (this.isGeneratingCollectionScript) return;

        let targetCols = this.selectedCollections || [];

        if (
            (!targetCols || targetCols.length === 0) &&
            this.selected &&
            this.selected.length > 0
        ) {
            targetCols = (this.collections || []).filter((c: any) => {
                return (this.selected || []).some((sel: any) => {
                    if (Array.isArray(c.uuid)) return c.uuid.includes(sel.uuid);
                    return c.uuid === sel.uuid;
                });
            });
        }

        if (!targetCols || targetCols.length === 0) {
            if (this.collections && this.collections.length > 0) {
                targetCols = [this.collections[0]];
            } else {
                this.toastr.warning(
                    'Vui lòng chọn 1 Collection ở bộ lọc bên trên để tạo kịch bản!',
                    'Chưa chọn Collection',
                );
                return;
            }
        }

        this.isGeneratingCollectionScript = true;
        this.cd.markForCheck();

        let collectionTitle = targetCols[0]?.title || 'Kịch bản Bộ Tiểu Thuyết';
        let uuids: string[] = [];

        targetCols.forEach((col: any) => {
            if (Array.isArray(col.uuid)) {
                uuids = uuids.concat(col.uuid);
            } else if (col.uuid) {
                uuids.push(col.uuid);
            }
        });

        uuids = Array.from(new Set(uuids));

        if (uuids.length === 0 && this.rows && this.rows.length > 0) {
            uuids = this.rows.map((r: any) => r.uuid).filter((u: any) => !!u);
        }

        if (uuids.length === 0) {
            this.toastr.warning(
                'Collection này chưa có bài viết nào để dựng kịch bản!',
                'Trống',
            );
            this.isGeneratingCollectionScript = false;
            this.cd.markForCheck();
            return;
        }

        try {
            this.toastr.info(
                `Đang siêu tối ưu đọc ${uuids.length} chương trong Collection "${collectionTitle}"...`,
                'Đang xử lý siêu tốc',
            );
            const username = this.user?.name || 'admin';

            const fullDocs = await this.fetchCollectionContentBulk(
                uuids,
                username,
            );

            if (fullDocs && fullDocs.length > 0) {
                const firstUuid = uuids[0];
                let fullScriptParts: string[] = [];
                let currentSceneNumber = 1;

                this.toastr.info(
                    `Bắt đầu chuyển thể chi tiết trọn vẹn ${fullDocs.length} chương sang kịch bản...`,
                    'Chuyển thể siêu chi tiết',
                );

                for (let idx = 0; idx < fullDocs.length; idx++) {
                    const art = fullDocs[idx];
                    const chapterTitle = art.title || `Chương ${idx + 1}`;

                    let contentFromDone = '';
                    if (art.done) {
                        if (Array.isArray(art.done)) {
                            contentFromDone = art.done
                                .map((paragraph: any) =>
                                    typeof paragraph === 'string'
                                        ? paragraph
                                              .replace(/<[^>]*>?/gm, '')
                                              .trim()
                                        : '',
                                )
                                .filter((text: string) => text.length > 0)
                                .join('\n\n');
                        } else if (typeof art.done === 'string') {
                            contentFromDone = art.done
                                .replace(/<[^>]*>?/gm, '')
                                .trim();
                        }
                    }

                    if (!contentFromDone && art.source) {
                        if (
                            art.source.prompt &&
                            Array.isArray(art.source.prompt)
                        ) {
                            contentFromDone = art.source.prompt
                                .map((item: any) =>
                                    typeof item === 'string'
                                        ? item.replace(/<[^>]*>?/gm, '').trim()
                                        : '',
                                )
                                .filter((text: string) => text.length > 0)
                                .join('\n\n');
                        } else if (
                            art.source.pre &&
                            Array.isArray(art.source.pre)
                        ) {
                            contentFromDone = art.source.pre
                                .map((item: any) =>
                                    typeof item === 'string'
                                        ? item.replace(/<[^>]*>?/gm, '').trim()
                                        : '',
                                )
                                .filter((text: string) => text.length > 0)
                                .join('\n\n');
                        }
                    }

                    if (!contentFromDone || !contentFromDone.trim()) {
                        continue;
                    }

                    this.toastr.info(
                        `[Chương ${idx + 1}/${fullDocs.length}] Đang dựng kịch bản mổ xẻ chi tiết cho: "${chapterTitle}"...`,
                        'Đang xử lý từng chương',
                    );

                    let prompt = `Bạn là một Nhà biên kịch Điện ảnh Chuyên nghiệp.
Nhiệm vụ của bạn là CHUYỂN THỂ TRUNG THỰC TUYỆT ĐỐI (100% High-Fidelity Adaptation) CHƯƠNG ${idx + 1}/${fullDocs.length} thuộc tác phẩm dưới đây thành một KỊCH BẢN PHIM ĐIỆN ẢNH chuẩn mực chiếu rạp.

TIÊU ĐỀ TÁC PHẨM TỔNG THỂ: ${collectionTitle}
CHƯƠNG HIỆN TẠI (CHƯƠNG ${idx + 1}/${fullDocs.length}): ${chapterTitle}

NỘI DUNG VĂN BẢN GỐC CỦA CHƯƠNG NÀY (TRƯỜNG DONE):
${contentFromDone}

QUY TẮC BẮT BUỘC CHUYỂN THỂ SIÊU CHI TIẾT:
1. BÁM SÁT 100% TỪNG ĐOẠN VĂN CỦA CHƯƠNG NÀY - ZERO OMISSION:
- Chuyển thể TUẦN TỰ TỪNG ĐOẠN VĂN từ đầu tới cuối của Chương này sang phân cảnh kịch bản. KHÔNG BỎ SÓT BẤT KỲ ĐOẠN VĂN HAY CHI TIẾT NÀO.
- ĐÁNH SỐ CẢNH: Bắt đầu đánh số phân cảnh từ CẢNH ${currentSceneNumber}. Tăng dần số cảnh liên tục (Cảnh ${currentSceneNumber}, Cảnh ${currentSceneNumber + 1}, ...).

2. VIẾT CỰC KỲ CHI TIẾT HÀNH ĐỘNG, THOẠI VÀ BỐI CẢNH (ULTRA-DETAILED ACTION & FULL DIALOGUE):
- DÒNG HÀNH ĐỘNG (ACTION LINES) SIÊU CHI TIẾT: Mổ xẻ tỉ mỉ cử chỉ, biểu cảm, ánh mắt, tư thế, di chuyển, âm thanh môi trường và ánh sáng bối cảnh.
- LỜI THOẠI (DIALOGUE) TRỌN VẸN 100%: Viết đầy đủ từng câu thoại, mở ngoặc đơn sắc thái tình cảm. CẤM VIẾT TẮT, cấm dùng các từ tóm tắt hời hợt như "v.v.", "...", "hai người tiếp tục trò chuyện...".
- ĐỘ TUỔI, TÊN GỐC & NGHỀ NGHIỆP: Giữ nguyên 100% tên gốc, con số độ tuổi (Ví dụ: Nếu nguyên tác ghi "40 tuổi" thì kịch bản BẮT BUỘC ghi (40), TUYỆT ĐỐI KHÔNG ĐỔI THÀNH 20 hay 30 tuổi!) và nghề nghiệp nguyên tác.

3. ĐỊNH DẠNG KỊCH BẢN ĐIỆN ẢNH CHUẨN ĐIỆN ẢNH CHIẾU RẠP:
- TUYỆT ĐỐI KHÔNG VIẾT MỤC 'NHÂN VẬT:' HOẶC LIỆT KÊ DANH SÁCH NHÂN VẬT Ở ĐẦU KỊCH BẢN.
- GIỚI THIỆU NHÂN VẬT TRỰC TIẾP TRONG DÒNG HÀNH ĐỘNG (ACTION LINES) khi nhân vật xuất hiện lần đầu tiên ở phân cảnh (Ví dụ: MAI (27), một phụ nữ trẻ cương nghị...).
- Bắt đầu kịch bản ngay bằng CẢNH ${currentSceneNumber} hoặc "FADE IN:". KHÔNG kèm lời dẫn hay giải thích thừa.`;

                    try {
                        const response =
                            await this._genaiService.generateContent({
                                model: 'gemini-3.8-flash',
                                contents: [
                                    { role: 'user', parts: [{ text: prompt }] },
                                ],
                                config: { temperature: 0.1 },
                            });

                        const chapterScript = response.text
                            ? response.text.trim()
                            : '';
                        if (chapterScript) {
                            const sceneMatches = chapterScript.match(
                                /(?:CẢNH|SCENE)\s+(\d+)/gi,
                            );
                            if (sceneMatches && sceneMatches.length > 0) {
                                const lastMatch =
                                    sceneMatches[sceneMatches.length - 1];
                                const numMatch = lastMatch.match(/\d+/);
                                if (numMatch) {
                                    currentSceneNumber =
                                        parseInt(numMatch[0], 10) + 1;
                                }
                            } else {
                                currentSceneNumber += 5;
                            }

                            fullScriptParts.push(
                                `========================================\n[PHẦN KỊCH BẢN CHƯƠNG ${idx + 1}: ${chapterTitle}]\n========================================\n\n` +
                                    chapterScript,
                            );

                            // Lưu kịch bản riêng lẻ cho từng bài viết / chương
                            if (art && art.uuid) {
                                this.multiAccountService.setItem(
                                    `ai_type_script_data_${art.uuid}`,
                                    true,
                                );
                                const isAutoSaveLocal = isAutoSaveLocalEnabled();
                                if (
                                    isAutoSaveLocal &&
                                    (window as any).electron &&
                                    (window as any).electron.saveLocalScript
                                ) {
                                    (window as any).electron
                                        .saveLocalScript({
                                            uuid: art.uuid,
                                            username: username,
                                            title: chapterTitle,
                                            outline: chapterTitle,
                                            script: chapterScript,
                                        })
                                        .catch((errLocal: any) =>
                                            console.warn(
                                                'Lỗi lưu kịch bản từng chương vào SQLite:',
                                                errLocal,
                                            ),
                                        );
                                }
                                this._blogService
                                    .storeScript({
                                        username: username,
                                        uuid: art.uuid,
                                        title: chapterTitle,
                                        outline: chapterTitle,
                                        script: chapterScript,
                                    })
                                    .subscribe({
                                        next: () => {},
                                        error: (errStore: any) =>
                                            console.warn(
                                                'Lỗi lưu kịch bản chương lên server:',
                                                errStore,
                                            ),
                                    });
                            }
                        }
                    } catch (e) {
                        console.warn(
                            `Lỗi khi dựng kịch bản cho Chương ${idx + 1}:`,
                            e,
                        );
                    }
                }

                const scriptText = fullScriptParts.join('\n\n');

                if (!scriptText || !scriptText.trim()) {
                    this.toastr.error(
                        'Không thể dựng kịch bản cho Collection này!',
                        'Lỗi',
                    );
                    this.isGeneratingCollectionScript = false;
                    this.cd.markForCheck();
                    return;
                }

                if (scriptText) {
                    const scriptTitle = `${collectionTitle}`;
                    const isAutoSaveLocal = isAutoSaveLocalEnabled();
                    const outlineText = `Toàn bộ Collection (${uuids.length} chương)`;

                    if (
                        isAutoSaveLocal &&
                        (window as any).electron &&
                        (window as any).electron.saveLocalScript
                    ) {
                        try {
                            await (window as any).electron.saveLocalScript({
                                uuid: firstUuid,
                                username: username,
                                title: scriptTitle,
                                outline: outlineText,
                                script: scriptText,
                            });
                        } catch (eLocal) {
                            console.warn(
                                'Lưu kịch bản local SQLite cảnh báo:',
                                eLocal,
                            );
                        }
                    }

                    this._blogService
                        .storeScript({
                            username: username,
                            uuid: firstUuid,
                            title: scriptTitle,
                            outline: outlineText,
                            script: scriptText,
                        })
                        .subscribe({
                            next: (res) => {
                                this.multiAccountService.setItem(
                                    `ai_type_script_data_${firstUuid}`,
                                    true,
                                );
                                this.toastr.success(
                                    `Dựng kịch bản trọn vẹn chi tiết toàn bộ Collection "${collectionTitle}" (${fullDocs.length} chương) thành công!`,
                                );
                                this.isGeneratingCollectionScript = false;
                                this.cd.markForCheck();

                                const firstRowName =
                                    this.rows &&
                                    this.rows.length > 0 &&
                                    this.rows[0].name
                                        ? this.rows[0].name
                                        : username;
                                this.router.navigate([
                                    '/ai-writer',
                                    firstRowName,
                                    firstUuid,
                                    'script',
                                ]);
                            },
                            error: (err) => {
                                console.warn(
                                    'Lỗi lưu kịch bản lên Server:',
                                    err,
                                );
                                if (isAutoSaveLocal) {
                                    this.multiAccountService.setItem(
                                        `ai_type_script_data_${firstUuid}`,
                                        true,
                                    );
                                    this.toastr.success(
                                        `Đã lưu kịch bản vào SQLite máy tính thành công!`,
                                    );
                                    this.isGeneratingCollectionScript = false;
                                    this.cd.markForCheck();
                                    const firstRowName =
                                        this.rows &&
                                        this.rows.length > 0 &&
                                        this.rows[0].name
                                            ? this.rows[0].name
                                            : username;
                                    this.router.navigate([
                                        '/ai-writer',
                                        firstRowName,
                                        firstUuid,
                                        'script',
                                    ]);
                                } else {
                                    this.toastr.error(
                                        'Dựng kịch bản thành công nhưng không thể lưu vào database.',
                                        'Lỗi lưu trữ',
                                    );
                                    this.isGeneratingCollectionScript = false;
                                    this.cd.markForCheck();
                                }
                            },
                        });
                } else {
                    this.toastr.error(
                        'AI không phản hồi nội dung kịch bản.',
                        'Lỗi AI',
                    );
                    this.isGeneratingCollectionScript = false;
                    this.cd.markForCheck();
                }
            } else {
                this.toastr.error(
                    'Không thể đọc nội dung các chương trong Collection.',
                    'Lỗi dữ liệu',
                );
                this.isGeneratingCollectionScript = false;
                this.cd.markForCheck();
            }
        } catch (error) {
            console.error('Lỗi dựng kịch bản Collection:', error);
            this.toastr.error(
                'Không thể kết nối đến máy chủ AI để dựng kịch bản Collection.',
                'Lỗi kết nối',
            );
            this.isGeneratingCollectionScript = false;
            this.cd.markForCheck();
        }
    }
}
