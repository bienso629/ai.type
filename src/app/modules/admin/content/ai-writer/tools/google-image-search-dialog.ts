import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { BlogService } from 'app/_services/blog';
import { GenaiService } from 'app/genai.service';
import { ToastrService } from 'ngx-toastr';

export interface GoogleImageSearchResult {
    url: string;
    thumbnail: string;
    title: string;
    displayLink: string;
    width: number;
    height: number;
    contextLink?: string;
}

export interface GoogleVideoSearchResult {
    videoId: string;
    url: string;
    title: string;
    thumbnail: string;
    duration?: string;
    channel?: string;
    publishedTime?: string;
}

export interface GoogleImageSearchDialogData {
    paragraphHtml: string;
    paragraphText: string;
    paragraphIndex: number;
    searchAPIKey?: string[] | string;
    onInsertImage: (payload: {
        url: string;
        title: string;
        target: 'outline' | 'source';
    }) => Promise<boolean>;
    onInsertVideo?: (payload: {
        url: string;
        title: string;
        target: 'outline' | 'source';
    }) => Promise<boolean>;
}

@Component({
    selector: 'google-image-search-dialog',
    standalone: false,
    providers: [BlogService],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            class="flex flex-col bg-card text-default rounded-xl overflow-hidden w-full max-h-[90vh]"
            style="width: min(1060px, 92vw); height: min(86vh, 780px);"
        >
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0 flex-1">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon class="icon-size-5 text-primary-600 dark:text-primary-400" [svgIcon]="activeTab === 'image' ? 'feather:image' : 'feather:video'"></mat-icon>
                    </div>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">Tìm hình ảnh &amp; Video liên quan</h2>
                            @if (insertedCount > 0) {
                                <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300 shrink-0">
                                    Đã chèn {{ insertedCount }} ảnh
                                </span>
                            }
                            @if (insertedVideoCount > 0) {
                                <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 shrink-0">
                                    Đã chèn {{ insertedVideoCount }} video
                                </span>
                            }
                        </div>
                        <p
                            class="text-[13px] text-secondary truncate m-0 mt-0.5"
                            [title]="paragraphPreview"
                        >
                            Đoạn văn: {{ paragraphPreview }}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    mat-icon-button
                    (click)="close()"
                    matTooltip="Đóng"
                >
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Thanh tìm kiếm + gợi ý từ khóa -->
            <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-col gap-3 bg-card shrink-0">
                <div class="flex flex-wrap items-center gap-2">
                    <mat-form-field
                        class="flex-1 min-w-[240px] fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-icon
                            class="icon-size-4"
                            matPrefix
                            [svgIcon]="'feather:search'"
                        ></mat-icon>
                        <input
                            matInput
                            type="text"
                            [(ngModel)]="searchQuery"
                            (keyup.enter)="runActiveSearch(true)"
                            [placeholder]="activeTab === 'image' ? 'Nhập từ khóa tìm hình ảnh trên Google...' : 'Nhập từ khóa tìm video liên quan...'"
                        />
                        @if (searchQuery) {
                            <button
                                type="button"
                                mat-icon-button
                                matSuffix
                                (click)="searchQuery = ''"
                                matTooltip="Xóa từ khóa"
                            >
                                <mat-icon class="icon-size-4" [svgIcon]="'feather:x'"></mat-icon>
                            </button>
                        }
                    </mat-form-field>

                    <button
                        type="button"
                        mat-flat-button
                        [color]="'primary'"
                        [disabled]="!searchQuery.trim() || (activeTab === 'image' ? isLoadingApi : isLoadingVideo)"
                        (click)="runActiveSearch(true)"
                    >
                        <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:search'"></mat-icon>
                        <span class="ml-1.5">{{ activeTab === 'image' ? 'Tìm ảnh' : 'Tìm video' }}</span>
                    </button>

                    <button
                        type="button"
                        mat-flat-button
                        [color]="'accent'"
                        [disabled]="isSuggestingKeywords"
                        (click)="suggestKeywordsWithAI()"
                        matTooltip="Nhờ AI rút trích lại các từ khóa tìm ảnh sắc nét từ đoạn văn"
                    >
                        <mat-icon
                            class="icon-size-4 !text-white"
                            [class.animate-spin]="isSuggestingKeywords"
                            [svgIcon]="isSuggestingKeywords ? 'feather:loader' : 'heroicons_outline:sparkles'"
                        ></mat-icon>
                        <span class="ml-1.5">{{ isSuggestingKeywords ? 'Đang gợi ý...' : 'Gợi ý AI' }}</span>
                    </button>
                </div>

                <!-- Tab chuyển đổi Hình ảnh / Video -->
                <div class="flex items-center gap-2 border-b pb-2">
                    <button
                        type="button"
                        class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-base font-medium transition-colors"
                        [ngClass]="activeTab === 'image' ? 'bg-primary text-white shadow-sm' : 'bg-gray-100 dark:bg-gray-800 text-secondary hover:text-default'"
                        (click)="switchTab('image')"
                    >
                        <mat-icon class="icon-size-4" [class.!text-white]="activeTab === 'image'" [svgIcon]="'feather:image'"></mat-icon>
                        <span>Hình ảnh (Google)</span>
                        @if (apiResults.length > 0) {
                            <span class="px-1.5 py-0.2 rounded-full text-xs" [ngClass]="activeTab === 'image' ? 'bg-white/20 text-white' : 'bg-gray-200 dark:bg-gray-700 text-default'">
                                {{ apiResults.length }}
                            </span>
                        }
                    </button>

                    <button
                        type="button"
                        class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-base font-medium transition-colors"
                        [ngClass]="activeTab === 'video' ? 'bg-red-600 text-white shadow-sm' : 'bg-gray-100 dark:bg-gray-800 text-secondary hover:text-default'"
                        (click)="switchTab('video')"
                    >
                        <mat-icon class="icon-size-4" [class.!text-white]="activeTab === 'video'" [svgIcon]="'feather:video'"></mat-icon>
                        <span>Video liên quan (YouTube)</span>
                        @if (videoResults.length > 0) {
                            <span class="px-1.5 py-0.2 rounded-full text-xs" [ngClass]="activeTab === 'video' ? 'bg-white/20 text-white' : 'bg-gray-200 dark:bg-gray-700 text-default'">
                                {{ videoResults.length }}
                            </span>
                        }
                    </button>
                </div>

                <!-- Chip từ khóa gợi ý -->
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span class="text-base text-secondary shrink-0">Từ khóa:</span>
                    @for (kw of suggestedKeywords; track kw) {
                        <button
                            type="button"
                            class="px-2.5 py-0.5 rounded-full text-base border cursor-pointer transition-colors"
                            [ngClass]="
                                searchQuery.trim().toLowerCase() === kw.toLowerCase()
                                    ? 'bg-primary text-white border-primary font-semibold'
                                    : 'bg-gray-100 dark:bg-gray-800 text-default border-gray-200 dark:border-gray-700 hover:border-primary'
                            "
                            (click)="selectKeyword(kw)"
                        >
                            {{ kw }}
                        </button>
                    }
                    @if (isSuggestingKeywords && suggestedKeywords.length === 0) {
                        <span class="text-base text-hint">Đang phân tích đoạn văn...</span>
                    }
                </div>
            </div>

            <!-- Vùng nội dung kết quả -->
            <div class="flex-1 min-h-0 overflow-y-auto p-4 bg-default">
                @if (activeTab === 'image') {
                    @if (isLoadingApi && apiResults.length === 0) {
                        <div class="h-full flex flex-col items-center justify-center gap-3 text-secondary py-12">
                            <mat-icon class="icon-size-8 animate-spin text-primary" [svgIcon]="'feather:loader'"></mat-icon>
                            <div class="text-lg">Đang tìm hình ảnh trên Google cho "{{ searchQuery }}"...</div>
                        </div>
                    } @else if (apiResults.length === 0) {
                        <div class="h-full flex flex-col items-center justify-center gap-3 text-center py-10 px-4">
                            <mat-icon class="icon-size-10 text-hint" [svgIcon]="'feather:image'"></mat-icon>
                            <div class="text-xl font-semibold text-default">
                                {{ apiMessage || 'Không có kết quả hình ảnh phù hợp' }}
                            </div>
                            <div class="text-lg text-secondary max-w-lg">
                                @if (!hasSearchApiKey) {
                                    Bạn chưa cấu hình Google Search API Key (CX:API_KEY) trong mục Cài đặt tài khoản.
                                } @else {
                                    Thử đổi sang từ khóa ngắn gọn hơn hoặc bấm Gợi ý AI để tìm thêm.
                                }
                            </div>
                        </div>
                    } @else {
                        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                            @for (img of apiResults; track img.url) {
                                <div class="rounded-lg border bg-card overflow-hidden flex flex-col shadow-sm hover:border-primary transition-colors">
                                    <div class="relative aspect-[4/3] bg-gray-100 dark:bg-gray-800 overflow-hidden">
                                        <img
                                            [src]="img.thumbnail || img.url"
                                            [alt]="img.title"
                                            loading="lazy"
                                            referrerpolicy="no-referrer"
                                            (error)="onImgError(img)"
                                            class="w-full h-full object-cover"
                                        />
                                        @if (img.width > 0 && img.height > 0) {
                                            <span class="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-xs font-medium">
                                                {{ img.width }}×{{ img.height }}
                                            </span>
                                        }
                                        @if (isUrlInserted(img.url)) {
                                            <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded bg-emerald-600 text-white text-xs font-semibold">
                                                Đã chèn
                                            </span>
                                        }
                                    </div>
                                    <div class="p-2.5 flex flex-col gap-1.5 flex-1">
                                        <div
                                            class="text-base font-medium line-clamp-2 leading-snug text-default"
                                            [title]="img.title"
                                        >
                                            {{ img.title || img.displayLink }}
                                        </div>
                                        <div class="text-sm text-secondary truncate">
                                            {{ img.displayLink }}
                                        </div>
                                        <div class="mt-auto pt-1.5 flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                mat-flat-button
                                                [color]="'primary'"
                                                class="flex-1 !px-2 !min-w-0"
                                                [disabled]="insertingUrl === img.url"
                                                (click)="insertImage(img.url, img.title, 'outline')"
                                            >
                                                {{ insertingUrl === img.url ? 'Đang chèn...' : 'Chèn dàn ý' }}
                                            </button>
                                            <button
                                                type="button"
                                                mat-flat-button
                                                [color]="'accent'"
                                                class="!px-2.5 !min-w-0"
                                                [disabled]="insertingUrl === img.url"
                                                (click)="insertImage(img.url, img.title, 'source')"
                                                matTooltip="Lưu vào kho hình ảnh"
                                            >
                                                Kho ảnh
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            }
                        </div>

                        @if (canLoadMoreApi) {
                            <div class="flex justify-center mt-4 pb-2">
                                <button
                                    type="button"
                                    mat-flat-button
                                    [color]="'accent'"
                                    [disabled]="isLoadingApi"
                                    (click)="loadMoreApi()"
                                >
                                    <mat-icon
                                        class="icon-size-4 !text-white"
                                        [class.animate-spin]="isLoadingApi"
                                        [svgIcon]="isLoadingApi ? 'feather:loader' : 'feather:plus'"
                                    ></mat-icon>
                                    <span class="ml-1.5">{{ isLoadingApi ? 'Đang tải...' : 'Tải thêm ảnh' }}</span>
                                </button>
                            </div>
                        }
                    }
                } @else {
                    <!-- Tab Video -->
                    @if (isLoadingVideo && videoResults.length === 0) {
                        <div class="h-full flex flex-col items-center justify-center gap-3 text-secondary py-12">
                            <mat-icon class="icon-size-8 animate-spin text-red-600" [svgIcon]="'feather:loader'"></mat-icon>
                            <div class="text-lg">Đang tìm kiếm video YouTube liên quan cho "{{ searchQuery }}"...</div>
                        </div>
                    } @else if (videoResults.length === 0) {
                        <div class="h-full flex flex-col items-center justify-center gap-3 text-center py-10 px-4">
                            <mat-icon class="icon-size-10 text-hint" [svgIcon]="'feather:video'"></mat-icon>
                            <div class="text-xl font-semibold text-default">
                                {{ videoMessage || 'Không có video liên quan phù hợp' }}
                            </div>
                            <div class="text-lg text-secondary max-w-lg">
                                Thử nhập từ khóa khác hoặc bấm Gợi ý AI để tìm kiếm video liên quan.
                            </div>
                        </div>
                    } @else {
                        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                            @for (vid of videoResults; track vid.videoId) {
                                <div class="rounded-lg border bg-card overflow-hidden flex flex-col shadow-sm hover:border-red-500 transition-colors">
                                    <div class="relative aspect-video bg-gray-900 overflow-hidden group">
                                        <img
                                            [src]="vid.thumbnail"
                                            [alt]="vid.title"
                                            loading="lazy"
                                            referrerpolicy="no-referrer"
                                            class="w-full h-full object-cover"
                                        />
                                        @if (vid.duration) {
                                            <span class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-xs font-semibold">
                                                {{ vid.duration }}
                                            </span>
                                        }
                                        @if (isVideoInserted(vid.url)) {
                                            <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded bg-red-600 text-white text-xs font-semibold">
                                                Đã chèn
                                            </span>
                                        }
                                        <a
                                            [href]="vid.url"
                                            target="_blank"
                                            class="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity"
                                            matTooltip="Mở video trên YouTube"
                                        >
                                            <mat-icon class="icon-size-10 text-white drop-shadow" [svgIcon]="'feather:play-circle'"></mat-icon>
                                        </a>
                                    </div>
                                    <div class="p-2.5 flex flex-col gap-1.5 flex-1">
                                        <div
                                            class="text-base font-medium line-clamp-2 leading-snug text-default"
                                            [title]="vid.title"
                                        >
                                            {{ vid.title }}
                                        </div>
                                        <div class="text-sm text-secondary truncate flex items-center gap-1">
                                            @if (vid.channel) {
                                                <span>{{ vid.channel }}</span>
                                            }
                                            @if (vid.publishedTime) {
                                                <span class="text-xs text-hint">• {{ vid.publishedTime }}</span>
                                            }
                                        </div>
                                        <div class="mt-auto pt-1.5 flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                mat-flat-button
                                                [color]="'primary'"
                                                class="flex-1 !px-2 !min-w-0"
                                                [disabled]="insertingVideoUrl === vid.url"
                                                (click)="insertVideo(vid.url, vid.title, 'outline')"
                                            >
                                                {{ insertingVideoUrl === vid.url ? 'Đang chèn...' : 'Chèn dàn ý' }}
                                            </button>
                                            <button
                                                type="button"
                                                mat-flat-button
                                                class="!px-2.5 !min-w-0 !bg-red-600 !text-white"
                                                [disabled]="insertingVideoUrl === vid.url"
                                                (click)="insertVideo(vid.url, vid.title, 'source')"
                                                matTooltip="Thêm vào danh sách Video nguồn (Source)"
                                            >
                                                Kho video
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            }
                        </div>
                    }
                }
            </div>

            <!-- Footer: Dán nhanh URL ảnh + Đóng -->
            <div class="px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 flex flex-wrap items-center gap-2 shrink-0">
                <mat-form-field
                    class="flex-1 min-w-[240px] fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-icon
                        class="icon-size-4"
                        matPrefix
                        [svgIcon]="'feather:link-2'"
                    ></mat-icon>
                    <input
                        matInput
                        type="text"
                        [(ngModel)]="manualImageUrl"
                        (keyup.enter)="insertManualUrl('outline')"
                        [placeholder]="activeTab === 'image' ? 'Hoặc dán trực tiếp đường dẫn ảnh (https://...) để chèn ngay dưới đoạn văn' : 'Hoặc dán trực tiếp đường dẫn YouTube (https://www.youtube.com/watch?v=...) để chèn'"
                    />
                    @if (manualImageUrl) {
                        <button
                            type="button"
                            mat-icon-button
                            matSuffix
                            (click)="manualImageUrl = ''"
                            matTooltip="Xóa đường dẫn"
                        >
                            <mat-icon class="icon-size-4" [svgIcon]="'feather:x'"></mat-icon>
                        </button>
                    }
                </mat-form-field>
                <button
                    type="button"
                    mat-button
                    (click)="close()"
                >
                    Đóng
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    [disabled]="!manualImageUrl.trim() || insertingUrl === manualImageUrl.trim()"
                    (click)="insertManualUrl('outline')"
                >
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:plus-circle'"></mat-icon>
                    <span class="ml-2">Chèn URL</span>
                </button>
            </div>
        </div>
    `,
})
export class GoogleImageSearchDialog implements OnInit, OnDestroy {
    paragraphPreview = '';
    searchQuery = '';
    manualImageUrl = '';
    suggestedKeywords: string[] = [];
    isSuggestingKeywords = false;

    hasSearchApiKey = false;
    apiResults: GoogleImageSearchResult[] = [];
    isLoadingApi = false;
    canLoadMoreApi = false;
    apiStart = 1;
    apiMessage = '';

    activeTab: 'image' | 'video' = 'image';

    // State cho Video YouTube
    videoResults: GoogleVideoSearchResult[] = [];
    isLoadingVideo = false;
    videoMessage = '';
    insertingVideoUrl = '';
    insertedVideoUrls = new Set<string>();
    insertedVideoCount = 0;

    insertingUrl = '';
    insertedUrls = new Set<string>();
    insertedCount = 0;

    private _destroyed = false;

    constructor(
        @Inject(MAT_DIALOG_DATA) public data: GoogleImageSearchDialogData,
        private _dialogRef: MatDialogRef<GoogleImageSearchDialog>,
        private _blogService: BlogService,
        private _genaiService: GenaiService,
        private _toastr: ToastrService,
        private _cd: ChangeDetectorRef,
    ) {}

    ngOnInit(): void {
        const cleanText = String(this.data?.paragraphText || '').replace(/\s+/g, ' ').trim();
        this.paragraphPreview = cleanText.length > 160 ? cleanText.slice(0, 160) + '...' : cleanText;
        this.searchQuery = this._extractInitialQuery(cleanText);
        if (this.searchQuery) {
            this.suggestedKeywords = [this.searchQuery];
        }

        const keys = this._normalizeApiKeys(this.data?.searchAPIKey);
        this.hasSearchApiKey = keys.length > 0;

        if (this.searchQuery) {
            this.runSearch(true);
        }

        if (cleanText.length >= 12) {
            this.suggestKeywordsWithAI();
        }
    }

    ngOnDestroy(): void {
        this._destroyed = true;
    }

    close(): void {
        this._dialogRef.close({
            insertedCount: this.insertedCount,
            insertedVideoCount: this.insertedVideoCount
        });
    }
    switchTab(tab: 'image' | 'video'): void {
        this.activeTab = tab;
        if (tab === 'video' && this.videoResults.length === 0 && !this.isLoadingVideo && this.searchQuery.trim()) {
            this.runVideoSearch(true);
        }
        this._cd.markForCheck();
    }

    runActiveSearch(reset = true): void {
        if (this.activeTab === 'image') {
            this.runSearch(reset);
        } else {
            this.runVideoSearch(reset);
        }
    }

    isVideoInserted(url: string): boolean {
        return this.insertedVideoUrls.has(String(url || '').trim());
    }

    async runVideoSearch(reset = true): Promise<void> {
        const q = String(this.searchQuery || '').trim();
        if (!q) {
            this._toastr.warning('Vui lòng nhập từ khóa để tìm video liên quan.');
            return;
        }

        if (reset) {
            this.videoResults = [];
            this.videoMessage = '';
        }

        this.isLoadingVideo = true;
        this._cd.markForCheck();

        try {
            let list: GoogleVideoSearchResult[] = [];

            // 1. Thử cào trực tiếp từ YouTube search results qua Electron IPC (nếu có)
            const electron = (window as any).electron;
            if (electron?.invoke) {
                try {
                    const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
                    const htmlRes = await electron.invoke('ai:fetch-html', ytUrl);
                    const rawHtml = (typeof htmlRes === 'string' ? htmlRes : htmlRes?.html) || '';
                    if (rawHtml) {
                        list = this._parseYouTubeVideosFromHtml(rawHtml);
                    }
                } catch (e) {
                    console.warn('[GoogleImageSearchDialog] Lỗi cào video qua Electron:', e);
                }
            }

            // 2. Dự phòng: Nếu chưa có kết quả, dùng Google Custom Search API với searchType thông thường để tìm video
            if (list.length === 0) {
                const keys = this._normalizeApiKeys(this.data?.searchAPIKey);
                if (keys.length > 0) {
                    try {
                        const rawItems = await this._blogService.googleSearchPromise({
                            query: `${q} youtube`,
                            searchAPIKey: keys,
                            index: 0,
                            num: 10,
                        });
                        if (Array.isArray(rawItems)) {
                            list = this._parseVideosFromGoogleSearch(rawItems);
                        }
                    } catch (e) {
                        console.warn('[GoogleImageSearchDialog] Lỗi tìm video qua Google Search API:', e);
                    }
                }
            }

            if (this._destroyed) return;

            const existingIds = new Set(this.videoResults.map((v) => v.videoId));
            const unique = list.filter((v) => v.videoId && !existingIds.has(v.videoId));
            this.videoResults = [...this.videoResults, ...unique];

            if (this.videoResults.length === 0) {
                this.videoMessage = 'Không tìm thấy video liên quan phù hợp trên YouTube.';
            }
        } catch (err: any) {
            if (this._destroyed) return;
            this.videoMessage = 'Lỗi trong quá trình tìm kiếm video.';
        } finally {
            if (!this._destroyed) {
                this.isLoadingVideo = false;
                this._cd.markForCheck();
            }
        }
    }

    private _parseYouTubeVideosFromHtml(html: string): GoogleVideoSearchResult[] {
        const match = html.match(/ytInitialData\s*=\s*({.+?});<\/script>/);
        if (!match) return [];
        try {
            const data = JSON.parse(match[1]);
            const contents = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
            const videos: GoogleVideoSearchResult[] = [];
            for (const sec of contents) {
                const items = sec?.itemSectionRenderer?.contents || [];
                for (const it of items) {
                    const v = it.videoRenderer;
                    if (v && v.videoId) {
                        const videoId = String(v.videoId).trim();
                        const title = String(v.title?.runs?.[0]?.text || '').trim();
                        const thumbnail = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
                        const duration = String(v.lengthText?.simpleText || '').trim();
                        const channel = String(v.ownerText?.runs?.[0]?.text || '').trim();
                        const publishedTime = String(v.publishedTimeText?.simpleText || '').trim();
                        const url = `https://www.youtube.com/watch?v=${videoId}`;
                        videos.push({ videoId, title, thumbnail, duration, channel, publishedTime, url });
                    }
                }
            }
            return videos;
        } catch (_) {
            return [];
        }
    }

    private _parseVideosFromGoogleSearch(items: any[]): GoogleVideoSearchResult[] {
        const res: GoogleVideoSearchResult[] = [];
        for (const it of items) {
            const link = String(it.link || '');
            let videoId = '';
            const ytMatch = link.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
            if (ytMatch) {
                videoId = ytMatch[1];
            } else {
                continue;
            }

            const title = String(it.title || '').replace(/ - YouTube$/i, '').trim();
            const thumb = it.pagemap?.videoobject?.[0]?.thumbnailurl ||
                          it.pagemap?.cse_thumbnail?.[0]?.src ||
                          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
            const duration = it.pagemap?.videoobject?.[0]?.duration || '';

            res.push({
                videoId,
                title,
                thumbnail: thumb,
                duration: duration ? duration.replace(/^PT/, '') : '',
                channel: String(it.displayLink || 'YouTube').trim(),
                url: `https://www.youtube.com/watch?v=${videoId}`
            });
        }
        return res;
    }

    async insertVideo(url: string, title: string, target: 'outline' | 'source'): Promise<void> {
        const cleanUrl = String(url || '').trim();
        if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
            this._toastr.warning('Đường dẫn video không hợp lệ.');
            return;
        }
        if (this.insertingVideoUrl) return;

        this.insertingVideoUrl = cleanUrl;
        this._cd.markForCheck();
        try {
            if (this.data.onInsertVideo) {
                const ok = await this.data.onInsertVideo({
                    url: cleanUrl,
                    title: String(title || this.searchQuery || 'Video YouTube').trim(),
                    target,
                });
                if (ok && !this._destroyed) {
                    this.insertedVideoUrls.add(cleanUrl);
                    this.insertedVideoCount += 1;
                }
            } else {
                this._toastr.info('Chức năng chèn video chưa được kết nối.');
            }
        } finally {
            if (!this._destroyed) {
                this.insertingVideoUrl = '';
                this._cd.markForCheck();
            }
        }
    }


    isUrlInserted(url: string): boolean {
        return this.insertedUrls.has(String(url || '').trim());
    }

    selectKeyword(kw: string): void {
        const clean = String(kw || '').trim();
        if (!clean) return;
        this.searchQuery = clean;
        this.runActiveSearch(true);
    }

    async runSearch(reset = true): Promise<void> {
        const q = String(this.searchQuery || '').trim();
        if (!q) {
            this._toastr.warning('Vui lòng nhập từ khóa để tìm hình ảnh.');
            return;
        }

        const keys = this._normalizeApiKeys(this.data?.searchAPIKey);
        if (keys.length === 0) {
            this.apiResults = [];
            this.canLoadMoreApi = false;
            this.apiMessage = 'Chưa cấu hình Google Search API Key.';
            this._cd.markForCheck();
            return;
        }

        if (reset) {
            this.apiStart = 1;
            this.apiResults = [];
            this.apiMessage = '';
        }

        this.isLoadingApi = true;
        this._cd.markForCheck();

        try {
            const rawItems = await this._blogService.googleSearchPromise({
                query: q,
                searchAPIKey: keys,
                index: 0,
                searchType: 'image',
                start: this.apiStart,
                num: 10,
            });
            if (this._destroyed) return;

            const mapped: GoogleImageSearchResult[] = (Array.isArray(rawItems) ? rawItems : [])
                .map((it: any) => ({
                    url: String(it?.link || '').trim(),
                    thumbnail: String(it?.image?.thumbnailLink || it?.link || '').trim(),
                    title: String(it?.title || '').trim(),
                    displayLink: String(it?.displayLink || '').trim(),
                    width: Number(it?.image?.width) || 0,
                    height: Number(it?.image?.height) || 0,
                    contextLink: String(it?.image?.contextLink || '').trim(),
                }))
                .filter((it) => /^https?:\/\//i.test(it.url));

            const existingUrls = new Set(this.apiResults.map((x) => x.url));
            const uniqueNew = mapped.filter((x) => !existingUrls.has(x.url));
            this.apiResults = [...this.apiResults, ...uniqueNew];
            this.canLoadMoreApi = mapped.length >= 10 && this.apiStart < 81;
            this.apiStart += 10;

            if (reset && this.apiResults.length === 0) {
                this.apiMessage = 'Không tìm thấy hình ảnh phù hợp (hoặc Google Search API đã hết hạn mức hôm nay).';
            }
        } catch (_) {
            if (this._destroyed) return;
            this.apiMessage = 'Không gọi được Google Search API.';
        } finally {
            if (!this._destroyed) {
                this.isLoadingApi = false;
                this._cd.markForCheck();
            }
        }
    }

    loadMoreApi(): void {
        if (this.isLoadingApi || !this.canLoadMoreApi) return;
        this.runSearch(false);
    }

    onImgError(img: GoogleImageSearchResult): void {
        if (img.thumbnail && img.thumbnail !== img.url) {
            img.thumbnail = img.url;
        } else {
            this.apiResults = this.apiResults.filter((x) => x.url !== img.url);
        }
        this._cd.markForCheck();
    }

    async suggestKeywordsWithAI(): Promise<void> {
        const text = String(this.data?.paragraphText || '').trim();
        if (!text || this.isSuggestingKeywords) return;

        this.isSuggestingKeywords = true;
        this._cd.markForCheck();

        try {
            const prompt = `Từ đoạn văn sau, hãy đề xuất đúng 4 cụm từ khóa ngắn gọn (mỗi cụm 3 đến 7 từ, ưu tiên tiếng Việt hoặc tên sản phẩm/chủ thể chính xác) để tìm kiếm hình ảnh minh họa đẹp và sát nội dung nhất trên Google Images.
Chỉ trả về 4 dòng, mỗi dòng 1 cụm từ khóa, không đánh số, không giải thích, không dấu ngoặc kép.

Đoạn văn:
"""${text.slice(0, 1200)}"""`;

            const resp: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            } as any);

            if (this._destroyed) return;

            const rawText =
                resp?.candidates?.[0]?.content?.parts
                    ?.map((p: any) => p?.text || '')
                    .join('\n') ||
                resp?.text ||
                '';

            const lines = String(rawText)
                .split(/\r?\n/)
                .map((s) =>
                    s
                        .replace(/^\s*[-*•\d.)]+\s*/, '')
                        .replace(/^["'`]+|["'`]+$/g, '')
                        .trim(),
                )
                .filter((s) => s.length >= 2 && s.length <= 70);

            const merged: string[] = [];
            const seen = new Set<string>();
            for (const item of [...lines, ...this.suggestedKeywords]) {
                const key = item.toLowerCase();
                if (!seen.has(key)) {
                    seen.add(key);
                    merged.push(item);
                }
                if (merged.length >= 5) break;
            }
            if (merged.length > 0) {
                this.suggestedKeywords = merged;
            }
        } catch (_) {
            // Giữ nguyên từ khóa đã trích tự động từ đoạn văn
        } finally {
            if (!this._destroyed) {
                this.isSuggestingKeywords = false;
                this._cd.markForCheck();
            }
        }
    }

    async insertImage(url: string, title: string, target: 'outline' | 'source'): Promise<void> {
        const cleanUrl = String(url || '').trim();
        if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
            this._toastr.warning('Đường dẫn hình ảnh không hợp lệ.');
            return;
        }
        if (this.insertingUrl) return;

        this.insertingUrl = cleanUrl;
        this._cd.markForCheck();
        try {
            const ok = await this.data.onInsertImage({
                url: cleanUrl,
                title: String(title || this.searchQuery || 'Hình ảnh Google').trim(),
                target,
            });
            if (ok && !this._destroyed) {
                this.insertedUrls.add(cleanUrl);
                this.insertedCount += 1;
            }
        } finally {
            if (!this._destroyed) {
                this.insertingUrl = '';
                this._cd.markForCheck();
            }
        }
    }

    async insertManualUrl(target: 'outline' | 'source'): Promise<void> {
        const url = String(this.manualImageUrl || '').trim();
        if (!url) return;
        await this.insertImage(url, this.searchQuery || 'Hình ảnh Google', target);
        if (!this._destroyed && this.insertedUrls.has(url)) {
            this.manualImageUrl = '';
            this._cd.markForCheck();
        }
    }

    private _normalizeApiKeys(raw: string[] | string | undefined): string[] {
        if (Array.isArray(raw)) {
            return raw.map((k) => String(k || '').trim()).filter((k) => k.includes(':'));
        }
        if (typeof raw === 'string') {
            return raw
                .split(';')
                .map((k) => k.trim())
                .filter((k) => k.includes(':'));
        }
        return [];
    }

    private _extractInitialQuery(rawText: string): string {
        let s = String(rawText || '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!s) return '';

        s = s
            .replace(/^(cảnh|phân cảnh|scene|phần|bước|mục)\s*\d+\s*[:.\-–—]?\s*/i, '')
            .replace(/^\d+\s*[.)\-–—]\s*/, '')
            .trim();

        const firstClause = s.split(/[.!?\n;]/)[0] || s;
        const words = firstClause
            .replace(/["""''()\[\]{}]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .split(' ')
            .filter(Boolean);

        return words
            .slice(0, 9)
            .join(' ')
            .replace(/[\/\-–—,:;]+$/g, '')
            .trim();
    }
}
