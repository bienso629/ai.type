import {
    AfterViewInit,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { FuseConfigService } from '@fuse/services/config/config.service';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { BackgroundTaskRegistryService } from 'app/_services/background-task-registry.service';
import { User } from 'app/core/user/user.types';
import { Subject, takeUntil } from 'rxjs';

import { ColumnMode, SelectionType } from '@swimlane/ngx-datatable';
import { MatDialog } from '@angular/material/dialog';
import { YoutubeService } from 'app/_services/youtube';
import { ToastrService } from 'ngx-toastr';
import { LogService } from 'app/_services/link';

import { GenaiService } from 'app/genai.service';

import { getSettings } from 'app/_services/user-settings.service';
import { EditYoutubeVideoDialogComponent } from './edit-youtube-video-dialog.component';
import { WriteYoutubeArticleDialogComponent } from './write-youtube-article-dialog.component';

export interface SavedYoutubeChannel {
    channelKey: string;
    channelId: string;
    uploadsPlaylistId: string;
    channelUrl: string;
    channelTitle: string;
    thumbnailUrl: string;
    videoCount: number;
    lastScannedAt: string;
    createdAt?: string;
    updatedAt?: string;
}

@Component({
    selector: 'scanvideolinkform',
    templateUrl: './scan.component.html',
    encapsulation: ViewEncapsulation.None,
    providers: [YoutubeService, LogService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ScanVideoLinkFormComponent implements OnInit, AfterViewInit, OnDestroy {
    user: User;
    config: AppConfig;

    isLinear = false;
    @ViewChild('stepper') stepper: any;
    @ViewChild('mydatatable') mydatatable: any;

    options: string[] = ['One', 'Two', 'Three'];

    quality: 'hd' | 'audio' = 'hd';
    mode: 'sequential' | 'parallel' = 'sequential';
    channel = '';
    channels = [];
    items = [];
    filteredItems: any[] = [];
    videoSearchKeyword: string = '';
    datatableMessages = {
        emptyMessage: 'Chưa có dữ liệu video.',
    };
    videos = [];
    links: any[] = [];

    savedChannels: SavedYoutubeChannel[] = [];
    activeChannel: SavedYoutubeChannel | null = null;
    isLoadingFromDb: boolean = false;
    dataSource: 'db' | 'live' | null = null;
    writtenPostsMap: { [videoId: string]: string } = {};

    public selected: any[] = [];
    hostname: any;
    ColumnMode = ColumnMode;
    SelectionType = SelectionType;

    isScanning: boolean = false;
    isDownloading: boolean = false;
    downloadPercent: number = 0;
    downloadStatus: string = '';
    downloadProgressMap: {
        [url: string]: {
            isDownloading: boolean;
            percent: number;
            status: string;
            done?: boolean;
            error?: boolean;
        };
    } = {};

    private _unsubscribeDownloadProgress: any = null;
    private _unsubscribeAll: Subject<any> = new Subject<any>();
    private _scanRunId: number = 0;
    private _pendingSelectStep: number | null = null;
    private _hasAutoLoadedInitialChannel: boolean = false;
    private _pendingChannelMeta: {
        channelKey: string;
        channelId: string;
        uploadsPlaylistId: string;
        channelUrl: string;
        channelTitle: string;
        thumbnailUrl: string;
    } | null = null;

    getActiveUsername(): string {
        return String(this.user?.name || 'admin').trim() || 'admin';
    }

    normalizeChannelUrl(rawUrl: string): string {
        const input = String(rawUrl || '').trim();
        if (!input) return '';
        if (/^@[^\s/]+/.test(input)) {
            return `https://www.youtube.com/${input.split('/')[0]}`;
        }
        if (/^UC[a-zA-Z0-9_-]+$/.test(input)) {
            return `https://www.youtube.com/channel/${input}`;
        }
        const listMatch = input.match(/[?&]list=([a-zA-Z0-9_-]+)/);
        const withoutQuery = input.split('?')[0].replace(/\/+$/, '');
        if (
            listMatch &&
            listMatch[1] &&
            !withoutQuery.includes('/@') &&
            !withoutQuery.includes('/channel/') &&
            !withoutQuery.includes('/user/')
        ) {
            return `https://www.youtube.com/playlist?list=${listMatch[1]}`;
        }
        return withoutQuery
            .replace(/^http:\/\//i, 'https://')
            .replace(/^https:\/\/(m\.)?youtube\.com/i, 'https://www.youtube.com')
            .replace(/\/(videos|shorts|streams|playlists|featured)$/i, '')
            .replace(/\/+$/, '');
    }

    get matchedSavedChannel(): SavedYoutubeChannel | null {
        const raw = String(this.channel || '').trim();
        if (!raw || this.savedChannels.length === 0) return null;
        const norm = this.normalizeChannelUrl(raw).toLowerCase();
        return (
            this.savedChannels.find(
                (ch) =>
                    this.normalizeChannelUrl(ch.channelUrl).toLowerCase() === norm ||
                    ch.channelKey.toLowerCase() === raw.toLowerCase() ||
                    (ch.channelId && ch.channelId.toLowerCase() === raw.toLowerCase()),
            ) || null
        );
    }

    get filteredSavedChannels(): SavedYoutubeChannel[] {
        if (!this.savedChannels || this.savedChannels.length === 0) return [];
        const q = String(this.channel || '').trim().toLowerCase();
        if (!q || this.matchedSavedChannel) {
            return this.savedChannels;
        }
        return this.savedChannels.filter(
            (ch) =>
                (ch.channelTitle || '').toLowerCase().includes(q) ||
                (ch.channelUrl || '').toLowerCase().includes(q) ||
                (ch.channelId || '').toLowerCase().includes(q),
        );
    }

    get filteredExtraLinks(): any[] {
        if (!this.links || this.links.length === 0) return [];
        const savedUrlSet = new Set(
            this.savedChannels.map((c) => this.normalizeChannelUrl(c.channelUrl).toLowerCase()),
        );
        const q = String(this.channel || '').trim().toLowerCase();
        const isExactSaved = Boolean(this.matchedSavedChannel);
        return this.links.filter((item) => {
            const linkStr = String(item?.link || '').trim();
            if (!linkStr) return false;
            const norm = this.normalizeChannelUrl(linkStr).toLowerCase();
            if (savedUrlSet.has(norm)) return false;
            if (!q || isExactSaved) return true;
            return (
                linkStr.toLowerCase().includes(q) ||
                String(item?.title || '').toLowerCase().includes(q)
            );
        });
    }

    getChannelDisplayName(ch: SavedYoutubeChannel | null | undefined): string {
        if (!ch) return '';
        if (ch.channelTitle && ch.channelTitle.trim()) return ch.channelTitle.trim();
        const url = ch.channelUrl || '';
        const handleMatch = url.match(/\/(@[^/?#]+)/);
        if (handleMatch) return handleMatch[1];
        return url || ch.channelKey;
    }

    formatSavedTime(isoStr: string): string {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '';
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    openStep(index: number): void {
        if (this.stepper) {
            this.stepper.selectedIndex = index;
            this._pendingSelectStep = null;
            this.cd.detectChanges();
            if (index === 1) {
                this.recalculateTable();
            }
        } else {
            this._pendingSelectStep = index;
        }
    }

    recalculateTable(): void {
        this.cd.detectChanges();
        setTimeout(() => {
            try {
                if (this.mydatatable && typeof this.mydatatable.recalculate === 'function') {
                    this.mydatatable.recalculate();
                }
            } catch (_e) {}
            this.cd.detectChanges();
        }, 120);
    }

    onStepperSelectionChange(event: any): void {
        if (event && event.selectedIndex === 1) {
            this.recalculateTable();
        }
    }

    getRowUrl(item: any): string {
        if (!item) return '';
        switch (item.id?.kind) {
            case 'youtube#video':
                return `https://www.youtube.com/watch?v=${item.id.videoId}`;
            case 'youtube#playlist':
                return `https://www.youtube.com/playlist?list=${item.id.playlistId}`;
            default:
                if (item.url) {
                    return item.url;
                } else if (item.id?.videoId) {
                    return `https://www.youtube.com/watch?v=${item.id.videoId}`;
                }
                return '';
        }
    }

    getRowProgress(item: any) {
        const url = this.getRowUrl(item);
        return url ? this.downloadProgressMap[url] : null;
    }

    formatMetric(value: any): string {
        if (value === null || value === undefined || value === '') {
            return '—';
        }
        const num = Number(value);
        if (isNaN(num)) {
            return '—';
        }
        return num.toLocaleString('vi-VN');
    }

    onSelect({ selected }) {
        this.selected.splice(0, this.selected.length);
        this.selected.push(...selected);
    }

    displayCheck(row: any) {
        return row.title !== 'Ethel Price';
    }

    getRowHeight(row: any) {
        if (!row) {
            return 50;
        }

        if (row.height === undefined) {
            return 50;
        }

        return row.height;
    }

    private _normalizeSearchText(value: any): string {
        return String(value || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/\s+/g, ' ')
            .trim();
    }

    applyVideoFilter(resetOffset: boolean = false): void {
        const rawQuery = String(this.videoSearchKeyword || '').trim();
        const normalizedQuery = this._normalizeSearchText(rawQuery);

        if (!normalizedQuery) {
            this.filteredItems = [...this.items];
        } else {
            const tokens = normalizedQuery.split(' ').filter(Boolean);
            this.filteredItems = this.items.filter((row: any) => {
                const haystack = this._normalizeSearchText(
                    [
                        row?.snippet?.title || '',
                        row?.snippet?.description || '',
                        row?.id?.videoId || '',
                        row?.id?.playlistId || '',
                        row?.id?.kind || '',
                    ].join(' '),
                );
                return tokens.every((t) => haystack.includes(t));
            });
        }

        if (this.selected.length > 0) {
            const visibleSet = new Set(this.filteredItems);
            this.selected = this.selected.filter((item) => visibleSet.has(item));
        }

        const nextEmptyMsg = rawQuery
            ? 'Không tìm thấy video phù hợp với từ khóa.'
            : 'Chưa có dữ liệu video.';
        if (this.datatableMessages.emptyMessage !== nextEmptyMsg) {
            this.datatableMessages = { emptyMessage: nextEmptyMsg };
        }

        if (resetOffset && this.mydatatable) {
            try {
                this.mydatatable.offset = 0;
            } catch (_e) {}
        }
    }

    onVideoSearchChange(value: string): void {
        this.videoSearchKeyword = value ?? '';
        this.applyVideoFilter(true);
        this.cd.detectChanges();
    }

    clearVideoSearch(): void {
        if (!this.videoSearchKeyword) return;
        this.videoSearchKeyword = '';
        this.applyVideoFilter(true);
        this.cd.detectChanges();
    }

    /**
     * Nạp danh sách kênh YouTube đã lưu trong SQLite để tự động đề xuất và mở nhanh
     */
    async loadSavedChannels(autoLoadLatest: boolean = false): Promise<void> {
        const electronApi = (window as any).electron;
        if (!electronApi?.invoke) return;

        try {
            const res = await electronApi.invoke('list-local-youtube-channels', {
                username: this.getActiveUsername(),
                limit: 100,
            });
            if (res && res.success && Array.isArray(res.data)) {
                this.savedChannels = res.data;

                if (
                    autoLoadLatest &&
                    !this._hasAutoLoadedInitialChannel &&
                    !this.isScanning &&
                    this.items.length === 0 &&
                    this.savedChannels.length > 0
                ) {
                    this._hasAutoLoadedInitialChannel = true;
                    const latest = this.savedChannels[0];
                    await this.selectSavedChannel(latest, true, true);
                } else if (this.activeChannel) {
                    const updated = this.savedChannels.find(
                        (c) => c.channelKey === this.activeChannel?.channelKey,
                    );
                    if (updated) {
                        this.activeChannel = updated;
                    }
                }
                this.cd.detectChanges();
            }
        } catch (err) {
            console.warn('[ScanVideoLinkFormComponent] Không nạp được danh sách kênh YouTube từ CSDL:', err);
        }
    }

    /**
     * Tải tức thì danh sách video của một kênh đã lưu từ SQLite
     */
    async selectSavedChannel(
        ch: SavedYoutubeChannel | null,
        openStep2: boolean = true,
        silentToast: boolean = false,
    ): Promise<void> {
        if (!ch) return;
        const electronApi = (window as any).electron;
        if (!electronApi?.invoke) return;

        const runId = ++this._scanRunId;
        this.isScanning = false;
        this.isLoadingFromDb = true;
        this.channel = ch.channelUrl;
        this.activeChannel = ch;
        this.cd.detectChanges();

        try {
            const res = await electronApi.invoke('get-local-youtube-channel-videos', {
                username: this.getActiveUsername(),
                channelKey: ch.channelKey,
                channelUrl: ch.channelUrl,
            });

            if (runId !== this._scanRunId) return;

            this.isLoadingFromDb = false;
            if (res && res.success) {
                this.videoSearchKeyword = '';
                this.items = Array.isArray(res.items) ? res.items : [];
                this._hydrateWrittenMapFromItems(this.items);
                this.selected = [];
                this.applyVideoFilter(true);
                this.activeChannel = res.channel || ch;
                this.dataSource = 'db';
                this.cd.detectChanges();

                if (openStep2 && this.items.length > 0) {
                    this.openStep(1);
                } else if (openStep2) {
                    this.recalculateTable();
                }

                if (!silentToast && this.items.length > 0) {
                    this.toastr.info(
                        `Đã tải nhanh ${this.items.length} video của "${this.getChannelDisplayName(this.activeChannel)}" từ CSDL.`,
                    );
                }
            }
        } catch (err) {
            if (runId !== this._scanRunId) return;
            this.isLoadingFromDb = false;
            console.error('[ScanVideoLinkFormComponent] Lỗi đọc video kênh từ CSDL:', err);
            if (!silentToast) {
                this.toastr.warning('Không đọc được danh sách video đã lưu từ CSDL.');
            }
            this.cd.detectChanges();
        }
    }

    onChannelSuggestionSelected(selectedUrl: string): void {
        const clean = String(selectedUrl || '').trim();
        this.channel = clean;
        const matched = this.savedChannels.find(
            (ch) =>
                this.normalizeChannelUrl(ch.channelUrl).toLowerCase() ===
                this.normalizeChannelUrl(clean).toLowerCase(),
        );
        if (matched) {
            this.selectSavedChannel(matched, true, false);
        }
    }

    onActiveChannelSwitch(channelKey: string): void {
        const target = this.savedChannels.find((c) => c.channelKey === channelKey);
        if (target) {
            this.selectSavedChannel(target, true, false);
        }
    }

    openMatchedChannelFromDb(): void {
        const matched = this.matchedSavedChannel;
        if (matched) {
            this.selectSavedChannel(matched, true, false);
        }
    }

    rescanCurrentChannel(): void {
        if (this.isScanning) return;
        if (this.activeChannel?.channelUrl) {
            this.channel = this.activeChannel.channelUrl;
        }
        this.start();
    }

    async deleteSavedChannel(ch: SavedYoutubeChannel, event?: Event): Promise<void> {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        const electronApi = (window as any).electron;
        if (!electronApi?.invoke || !ch?.channelKey) return;

        try {
            const res = await electronApi.invoke('delete-local-youtube-channel', {
                username: this.getActiveUsername(),
                channelKey: ch.channelKey,
            });
            if (res && res.success) {
                this.savedChannels = this.savedChannels.filter(
                    (c) => c.channelKey !== ch.channelKey,
                );
                if (this.activeChannel?.channelKey === ch.channelKey) {
                    this.activeChannel = null;
                    this.videoSearchKeyword = '';
                    this.items = [];
                    this.selected = [];
                    this.applyVideoFilter(true);
                    this.dataSource = null;
                    if (this.channel && this.normalizeChannelUrl(this.channel).toLowerCase() === this.normalizeChannelUrl(ch.channelUrl).toLowerCase()) {
                        this.channel = '';
                    }
                    this.openStep(0);
                }
                this.toastr.success(`Đã xóa kênh "${this.getChannelDisplayName(ch)}" khỏi CSDL.`);
                this.cd.detectChanges();
            }
        } catch (err) {
            console.error('[ScanVideoLinkFormComponent] Lỗi xóa kênh khỏi CSDL:', err);
            this.toastr.warning('Không thể xóa kênh khỏi CSDL.');
        }
    }

    private async persistCurrentScanToDb(replaceAll: boolean): Promise<boolean> {
        const electronApi = (window as any).electron;
        if (!electronApi?.invoke || !this._pendingChannelMeta || this.items.length === 0) {
            return false;
        }

        const firstSnippet = this.items[0]?.snippet || {};
        const channelMeta = {
            ...this._pendingChannelMeta,
            channelId: this._pendingChannelMeta.channelId || firstSnippet.channelId || '',
            channelTitle: this._pendingChannelMeta.channelTitle || firstSnippet.channelTitle || '',
        };

        try {
            const res = await electronApi.invoke('save-local-youtube-channel-videos', {
                username: this.getActiveUsername(),
                channel: channelMeta,
                items: this.items,
                replaceAll,
            });
            if (res && res.success) {
                if (res.channel) {
                    this.activeChannel = res.channel;
                }
                this.dataSource = 'db';
                await this.loadSavedChannels(false);
                this.cd.detectChanges();
                return true;
            }
        } catch (err) {
            console.error('[ScanVideoLinkFormComponent] Lỗi lưu video kênh vào CSDL:', err);
        }
        return false;
    }

    /**
     * Lấy danh sách link YouTube đã lưu (LogService) để bổ sung đề xuất
     */
    getLinks() {
        if (!this.user?.name) return;
        this._logService
            .fetch({
                username: this.user.name,
                keyword: 'youtube.com',
                page: {
                    pageNumber: 0,
                    size: 100,
                    totalElements: 0,
                    totalPages: 0,
                },
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    const docs = Array.isArray(result?.data)
                        ? result.data
                        : Array.isArray(result?.data?.docs)
                          ? result.data.docs
                          : [];
                    if (result && result.success && docs.length > 0) {
                        this.links = docs;
                        this.cd.detectChanges();
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    start() {
        if (this.isScanning) return;

        const channelUrl = this.normalizeChannelUrl(this.channel);
        if (channelUrl) {
            const runId = ++this._scanRunId;
            this.channel = channelUrl;
            this.isScanning = true;
            this.dataSource = 'live';
            this.cd.detectChanges();

            this._youtubeService
                .resolveChannelInfo(channelUrl)
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (info) => {
                        if (runId !== this._scanRunId) return;
                        const targetPlaylistId = info?.uploadsPlaylistId || info?.channelId || '';
                        if (info && targetPlaylistId) {
                            this._pendingChannelMeta = {
                                channelKey: targetPlaylistId,
                                channelId: info.channelId || '',
                                uploadsPlaylistId: targetPlaylistId,
                                channelUrl,
                                channelTitle: info.channelTitle || '',
                                thumbnailUrl: info.thumbnailUrl || '',
                            };
                            this.videoSearchKeyword = '';
                            this.items = []; // clear dữ liệu cũ để quét mới
                            this.selected = [];
                            this.applyVideoFilter(true);
                            this._taskRegistry.upsert({
                                id: 'youtube-channel-scan',
                                order: 65,
                                title: 'Quét kênh YouTube',
                                visible: true,
                                isActive: true,
                                needsAttention: false,
                                status: 'running',
                                statusLabel: 'Đang quét',
                                badgeTone: 'amber',
                                progressPercent: null,
                                progressTone: 'rose',
                                subtitle: info.channelTitle || channelUrl,
                                message: 'Đang lấy danh sách video từ kênh...',
                                messageTone: 'neutral',
                            });
                            this.crawling(targetPlaylistId, null, runId);
                        } else {
                            this.isScanning = false;
                            this.toastr.warning(`Không tìm thấy kênh.`);
                            this.cd.detectChanges();
                        }
                    },
                    error: (_e: any) => {
                        if (runId !== this._scanRunId) return;
                        this.isScanning = false;
                        this.toastr.warning(`Lỗi quét dữ liệu.`);
                        this.cd.detectChanges();
                    },
                    complete: () => {},
                });
        } else {
            this.toastr.warning(`Không có kênh nào để quét.`);
        }
    }

    crawling(channelid: string, pageToken: string, runId: number) {
        this._youtubeService
            .crawler(channelid, 50, pageToken)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (links) => {
                    if (runId !== this._scanRunId) return;

                    if (links && Array.isArray(links.items) && links.items.length > 0) {
                        const isFirstBatch = this.items.length === 0;
                        this.items = this.items.concat(links.items);
                        this._hydrateWrittenMapFromItems(this.items);
                        this.applyVideoFilter(false);

                        if (this._pendingChannelMeta && links.items[0]?.snippet) {
                            if (!this._pendingChannelMeta.channelTitle && links.items[0].snippet.channelTitle) {
                                this._pendingChannelMeta.channelTitle = links.items[0].snippet.channelTitle;
                            }
                            if (!this._pendingChannelMeta.channelId && links.items[0].snippet.channelId) {
                                this._pendingChannelMeta.channelId = links.items[0].snippet.channelId;
                            }
                        }

                        if (isFirstBatch) {
                            this.openStep(1);
                        }

                        if (links.nextPageToken) {
                            this._taskRegistry.upsert({
                                id: 'youtube-channel-scan',
                                order: 65,
                                title: 'Quét kênh YouTube',
                                visible: true,
                                isActive: true,
                                needsAttention: false,
                                status: 'running',
                                statusLabel: 'Đang quét',
                                badgeTone: 'amber',
                                progressPercent: null,
                                progressTone: 'rose',
                                subtitle: this._pendingChannelMeta?.channelTitle || channelid,
                                message: `Đã thu thập ${this.items.length} video, đang tải trang tiếp theo...`,
                                messageTone: 'neutral',
                                metrics: [{ label: 'Video', value: this.items.length }],
                            });
                            this.cd.detectChanges();
                            this.crawling(channelid, links.nextPageToken, runId);
                        } else {
                            this.selected = [];
                            this.isScanning = false;
                            const saved = await this.persistCurrentScanToDb(true);
                            const msg = saved
                                ? `Quét xong ${this.items.length} video và đã lưu vào CSDL.`
                                : `Quét dữ liệu xong (${this.items.length} video).`;
                            this._taskRegistry.upsert({
                                id: 'youtube-channel-scan',
                                order: 65,
                                title: 'Quét kênh YouTube',
                                visible: true,
                                isActive: false,
                                needsAttention: false,
                                status: 'done',
                                statusLabel: 'Hoàn tất',
                                badgeTone: 'emerald',
                                progressPercent: 100,
                                progressTone: 'rose',
                                subtitle: this._pendingChannelMeta?.channelTitle || channelid,
                                message: msg,
                                messageTone: 'neutral',
                                metrics: [{ label: 'Video', value: this.items.length }],
                                actions: [
                                    {
                                        id: 'dismiss',
                                        label: 'Ẩn',
                                        variant: 'ghost',
                                        handler: () => this._taskRegistry.remove('youtube-channel-scan'),
                                    },
                                ],
                            });
                            this.toastr.success(msg);
                            this.recalculateTable();
                        }
                    } else {
                        this.isScanning = false;
                        if (links?.error && links?.errorMessage) {
                            if (this.items.length > 0) {
                                await this.persistCurrentScanToDb(false);
                            }
                            this._taskRegistry.upsert({
                                id: 'youtube-channel-scan',
                                order: 65,
                                title: 'Quét kênh YouTube',
                                visible: true,
                                isActive: false,
                                needsAttention: true,
                                status: 'error',
                                statusLabel: 'Lỗi',
                                badgeTone: 'red',
                                message: `Lỗi YouTube API: ${links.errorMessage}`,
                                messageTone: 'danger',
                                actions: [
                                    {
                                        id: 'dismiss',
                                        label: 'Ẩn',
                                        variant: 'ghost',
                                        handler: () => this._taskRegistry.remove('youtube-channel-scan'),
                                    },
                                ],
                            });
                            this.toastr.error(`Lỗi YouTube API: ${links.errorMessage}`);
                        } else if (this.items.length === 0) {
                            this._taskRegistry.remove('youtube-channel-scan');
                            this.toastr.warning(`Không tìm thấy video.`);
                        } else {
                            const saved = await this.persistCurrentScanToDb(true);
                            const msg = saved
                                ? `Quét xong ${this.items.length} video và đã lưu vào CSDL.`
                                : `Quét dữ liệu xong (${this.items.length} video).`;
                            this._taskRegistry.upsert({
                                id: 'youtube-channel-scan',
                                order: 65,
                                title: 'Quét kênh YouTube',
                                visible: true,
                                isActive: false,
                                needsAttention: false,
                                status: 'done',
                                statusLabel: 'Hoàn tất',
                                badgeTone: 'emerald',
                                progressPercent: 100,
                                progressTone: 'rose',
                                message: msg,
                                messageTone: 'neutral',
                                metrics: [{ label: 'Video', value: this.items.length }],
                                actions: [
                                    {
                                        id: 'dismiss',
                                        label: 'Ẩn',
                                        variant: 'ghost',
                                        handler: () => this._taskRegistry.remove('youtube-channel-scan'),
                                    },
                                ],
                            });
                            this.toastr.success(msg);
                        }
                        this.recalculateTable();
                    }
                },
                error: async (_e: any) => {
                    if (runId !== this._scanRunId) return;
                    this.isScanning = false;
                    if (this.items.length > 0) {
                        await this.persistCurrentScanToDb(false);
                    }
                    this.toastr.warning(`Lỗi quét dữ liệu.`);
                    this.cd.detectChanges();
                },
                complete: () => {
                    this.cd.markForCheck();
                },
            });
    }

    share() {
        this.videos = [];

        Promise.all(
            this.selected.map((item) => {
                switch (item.id.kind) {
                    case 'youtube#video':
                        this.videos.push(item.id.videoId);
                        break;
                    default:
                        break;
                }
            }),
        );

        this._youtubeService
            .youtube2Archive({
                username: this.user.name,
                content: {
                    playlist: [
                        {
                            youtube: this.videos,
                        },
                    ],
                },
                title: '',
                url: '',
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result: any) => {
                    if (result && result.success) {
                        this.toastr.success('Chuyển sang lưu trữ.');
                    } else {
                        this.toastr.error('Lỗi trong quá trình chuyển.');
                    }
                },
                error: (_e: any) => {},
                complete: () => {
                    this.cd.markForCheck();
                },
            });
    }

    listing(item: any) {
        console.log('item', item);
    }

    private _triggerYtDlpDownload(urls: string[]) {
        if (!urls || urls.length === 0) {
            this.toastr.warning('Không có đường dẫn video hợp lệ để tải!');
            return;
        }

        if ((window as any).electron) {
            const pendingUrls = urls.filter((u) => !this.downloadProgressMap[u]?.isDownloading);
            if (pendingUrls.length === 0) {
                this.toastr.info('Video này đang được tải rồi!');
                return;
            }
            urls = pendingUrls;
            this.isDownloading = true;
            this.downloadPercent = 0;
            this.downloadStatus = 'Đang bắt đầu tải...';
            urls.forEach((u) => {
                this.downloadProgressMap[u] = {
                    isDownloading: true,
                    percent: 0,
                    status: 'Đang chờ...',
                    done: false,
                    error: false,
                };
            });
            const mediaLabel = this.quality === 'audio' ? 'audio MP3' : 'video';
            this.toastr.info(`Đang bắt đầu tải ${mediaLabel}...`);
            this.cd.detectChanges();

            const settings = getSettings() || {};
            let customCookies = settings.customCookies || '';

            (window as any).electron
                .invoke('download-video', {
                    urls: urls,
                    customCookies: customCookies,
                    source: 'scan',
                    quality: this.quality,
                    mode: this.mode,
                })
                .then((result: any) => {
                    this.isDownloading = false;
                    if (result && result.success) {
                        this.downloadPercent = 100;
                        this.downloadStatus = `Tải ${mediaLabel} thành công!`;
                        urls.forEach((u) => {
                            this.downloadProgressMap[u] = {
                                isDownloading: false,
                                percent: 100,
                                status: 'Đã tải',
                                done: true,
                                error: false,
                            };
                        });
                        this.toastr.success(`Tải ${mediaLabel} về thành công!`);
                    } else {
                        this.downloadStatus = 'Tải thất bại!';
                        urls.forEach((u) => {
                            if (this.downloadProgressMap[u] && !this.downloadProgressMap[u].done) {
                                this.downloadProgressMap[u] = {
                                    isDownloading: false,
                                    percent: 0,
                                    status: 'Lỗi tải',
                                    done: false,
                                    error: true,
                                };
                            }
                        });
                        this.toastr.warning(
                            'Tải video thất bại: ' +
                                (result?.error || 'Unknown error'),
                        );
                    }
                    this.cd.detectChanges();
                })
                .catch((e: any) => {
                    this.isDownloading = false;
                    this.downloadStatus = 'Lỗi tải video!';
                    urls.forEach((u) => {
                        if (this.downloadProgressMap[u] && !this.downloadProgressMap[u].done) {
                            this.downloadProgressMap[u] = {
                                isDownloading: false,
                                percent: 0,
                                status: 'Lỗi tải',
                                done: false,
                                error: true,
                            };
                        }
                    });
                    this.toastr.error('Có lỗi xảy ra: ' + e);
                    this.cd.detectChanges();
                });
        } else {
            this.toastr.warning('Vui lòng chạy trên app Desktop để tải video!');
        }
    }

    singleDownload(item: any) {
        const url = this.getRowUrl(item);
        this.videos = url ? [url] : [];
        this._triggerYtDlpDownload(this.videos);
    }

    isYoutubeVideoRow(row: any): boolean {
        if (!row) return false;
        if (row.id?.kind === 'youtube#video' && row.id?.videoId) return true;
        return Boolean(
            row.id?.videoId &&
                row.id?.kind !== 'youtube#playlist' &&
                !String(row.id.videoId).startsWith('http'),
        );
    }

    editYoutubeVideo(row: any) {
        if (!this.isYoutubeVideoRow(row)) {
            this.toastr.warning('Tính năng sửa nội dung chỉ áp dụng cho video YouTube.');
            return;
        }
        const videoId = String(row.id.videoId).trim();
        const dialogRef = this._matDialog.open(EditYoutubeVideoDialogComponent, {
            width: '900px',
            maxWidth: '95vw',
            maxHeight: '90vh',
            disableClose: false,
            data: {
                videoId,
                title: row.snippet?.title || '',
                description: row.snippet?.description || '',
                thumbnailUrl:
                    row.snippet?.thumbnails?.maxres?.url ||
                    row.snippet?.thumbnails?.standard?.url ||
                    row.snippet?.thumbnails?.high?.url ||
                    row.snippet?.thumbnails?.default?.url ||
                    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                channelTitle: row.snippet?.channelTitle || '',
            },
        });

        dialogRef
            .afterClosed()
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((result: any) => {
                if (result?.updated && result?.video) {
                    if (row.snippet) {
                        if (result.video.title) {
                            row.snippet.title = result.video.title;
                        }
                        if (result.video.description !== undefined) {
                            row.snippet.description = result.video.description;
                        }
                    }
                    this.items = [...this.items];
                    this.applyVideoFilter(false);
                    this.cd.detectChanges();

                    const electronApi = (window as any).electron;
                    if (electronApi?.invoke) {
                        electronApi
                            .invoke('update-local-youtube-video', {
                                username: this.getActiveUsername(),
                                channelKey: this.activeChannel?.channelKey || '',
                                videoId,
                                title: row.snippet?.title,
                                description: row.snippet?.description,
                            })
                            .catch(() => {});
                    }
                }
            });
    }

    isVideoPostCreated(row: any): boolean {
        if (!row) return false;
        if (row.isPostCreated) return true;
        const vid = String(row.id?.videoId || '').trim();
        return Boolean(vid && this.writtenPostsMap[vid]);
    }

    getVideoPostUuid(row: any): string {
        if (!row) return '';
        if (row.postUuid) return String(row.postUuid);
        const vid = String(row.id?.videoId || '').trim();
        return (vid && this.writtenPostsMap[vid]) ? String(this.writtenPostsMap[vid]) : '';
    }

    private _loadWrittenPostsFromStorage(): void {
        try {
            const raw = localStorage.getItem(`ai_type_yt_written_posts_${this.getActiveUsername()}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    this.writtenPostsMap = { ...parsed };
                }
            } else {
                this.writtenPostsMap = {};
            }
        } catch (_) {
            this.writtenPostsMap = {};
        }
    }

    private _saveWrittenPostToStorage(videoId: string, postUuid: string): void {
        if (!videoId) return;
        this.writtenPostsMap[videoId] = postUuid || 'done';
        try {
            localStorage.setItem(
                `ai_type_yt_written_posts_${this.getActiveUsername()}`,
                JSON.stringify(this.writtenPostsMap),
            );
        } catch (_) {}
    }

    private _hydrateWrittenMapFromItems(list: any[]): void {
        let changed = false;
        for (const it of list || []) {
            const vid = String(it?.id?.videoId || '').trim();
            if (!vid) continue;
            if (it.isPostCreated) {
                const uuidVal = String(it.postUuid || this.writtenPostsMap[vid] || 'done');
                if (this.writtenPostsMap[vid] !== uuidVal) {
                    this.writtenPostsMap[vid] = uuidVal;
                    changed = true;
                }
            } else if (this.writtenPostsMap[vid]) {
                it.isPostCreated = true;
                if (this.writtenPostsMap[vid] !== 'done') {
                    it.postUuid = this.writtenPostsMap[vid];
                }
            }
        }
        if (changed) {
            try {
                localStorage.setItem(
                    `ai_type_yt_written_posts_${this.getActiveUsername()}`,
                    JSON.stringify(this.writtenPostsMap),
                );
            } catch (_) {}
        }
    }

    createPost(row: any) {
        if (!row) return;
        const videoId = String(row.id?.videoId || '').trim();
        const videoUrl = this.getRowUrl(row);
        if (!videoId && !videoUrl) {
            this.toastr.warning('Không tìm thấy thông tin video để viết bài.');
            return;
        }

        const dialogRef = this._matDialog.open(WriteYoutubeArticleDialogComponent, {
            width: '1280px',
            maxWidth: '96vw',
            maxHeight: '92vh',
            panelClass: 'custom-dialog-bulk',
            disableClose: false,
            data: {
                videoId,
                videoUrl,
                title: row.snippet?.title || '',
                description: row.snippet?.description || '',
                thumbnailUrl:
                    row.snippet?.thumbnails?.maxres?.url ||
                    row.snippet?.thumbnails?.standard?.url ||
                    row.snippet?.thumbnails?.high?.url ||
                    row.snippet?.thumbnails?.default?.url ||
                    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
                channelTitle: row.snippet?.channelTitle || this.activeChannel?.channelTitle || '',
                channelKey: this.activeChannel?.channelKey || '',
                username: this.getActiveUsername(),
                isPostCreated: this.isVideoPostCreated(row),
                existingPostUuid: this.getVideoPostUuid(row) === 'done' ? '' : this.getVideoPostUuid(row),
            },
        });

        dialogRef
            .afterClosed()
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((result: any) => {
                if (result?.created) {
                    const savedUuid = String(result.postUuid || '');
                    row.isPostCreated = true;
                    row.postUuid = savedUuid;
                    if (videoId) {
                        this._saveWrittenPostToStorage(videoId, savedUuid);
                    }
                    this.items = [...this.items];
                    this.applyVideoFilter(false);
                    this.cd.detectChanges();
                }
            });
    }

    download() {
        this.videos = [];
        this.selected.forEach((item) => {
            const url = this.getRowUrl(item);
            if (url) {
                this.videos.push(url);
            }
        });

        if (this.videos.length > 0) {
            this._triggerYtDlpDownload(this.videos);
        }
    }

    /**
     * Constructor
     */
    constructor(
        private _userService: UserService,
        private _fuseConfigService: FuseConfigService,
        private _logService: LogService,
        private _youtubeService: YoutubeService,
        private toastr: ToastrService,
        private cd: ChangeDetectorRef,
        private _genaiService: GenaiService,
        private _matDialog: MatDialog,
        private _taskRegistry: BackgroundTaskRegistryService,
    ) {
        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                const prevName = this.user?.name;
                this.user = user;

                this._loadWrittenPostsFromStorage();
                this.getLinks();
                if (!this._hasAutoLoadedInitialChannel || (prevName && user?.name && prevName !== user.name)) {
                    if (prevName && user?.name && prevName !== user.name) {
                        this._hasAutoLoadedInitialChannel = false;
                        this.videoSearchKeyword = '';
                        this.items = [];
                        this.applyVideoFilter(true);
                        this.activeChannel = null;
                    }
                    this.loadSavedChannels(true);
                }
            });

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                this.config = config;
            });
    }

    ngOnInit(): void {
        if ((window as any).electron) {
            const electronApi = (window as any).electron;

            if (electronApi.onDownloadVideoProgress) {
                this._unsubscribeDownloadProgress =
                    electronApi.onDownloadVideoProgress((data: any) => {
                        if (data && data.source === 'scan') {
                            this.downloadPercent =
                                data.percent !== undefined
                                    ? data.percent
                                    : this.downloadPercent;
                            this.downloadStatus =
                                data.status || this.downloadStatus;
                            if (data.url) {
                                const isDone = data.percent >= 100 && (data.status || '').startsWith('Tải xong');
                                this.downloadProgressMap[data.url] = {
                                    isDownloading: !isDone,
                                    percent: data.percent || 0,
                                    status: isDone ? 'Đã tải' : `${data.percent || 0}%`,
                                    done: isDone,
                                    error: false,
                                };
                            }
                            if (data.percent < 100) {
                                this.isDownloading = true;
                            }
                            this.cd.detectChanges();
                        }
                    });
            }
        }
    }

    ngAfterViewInit(): void {
        if (this._pendingSelectStep !== null && this.stepper) {
            const targetStep = this._pendingSelectStep;
            this._pendingSelectStep = null;
            setTimeout(() => {
                this.openStep(targetStep);
            }, 0);
        }
    }

    ngOnDestroy(): void {
        this._scanRunId++;
        if (this._unsubscribeDownloadProgress) {
            this._unsubscribeDownloadProgress();
            this._unsubscribeDownloadProgress = null;
        }

        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
