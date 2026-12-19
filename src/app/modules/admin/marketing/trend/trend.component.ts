import { GoogleFlowWebToolsService, FlowReferenceImageInput } from 'app/_services/google-flow-webtools.service';
import {
    AfterContentChecked,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    TemplateRef,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    Validators,
} from '@angular/forms';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { distinctUntilChanged, Subject, takeUntil } from 'rxjs';
import { CrawlService } from 'app/_services/crawl';
import {
    ColumnMode,
    DatatableComponent,
    SelectionType,
} from '@swimlane/ngx-datatable';
import { ToastrService } from 'ngx-toastr';
import { fuseAnimations } from '@fuse/animations';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { Title } from '@angular/platform-browser';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { AppConfig } from 'app/core/config/app.config';
import { FuseConfigService } from '@fuse/services/config';
import { HttpClient } from '@angular/common/http';
import { YoutubeService } from 'app/_services/youtube';
import { DomainService } from 'app/_services/domain';
import { WordpressService } from 'app/_services/wordpress';
import { Page, PageInfo } from 'app/core/navigation/navigation.types';
import { SharedService } from 'app/shared.service';
import { BlogService } from 'app/_services/blog';
import { UserClientService } from 'app/_services/user';

import _ from 'lodash';
import * as uuid from 'uuid';
import moment from 'moment';
import { HelperService } from 'app/helper.service';
import { GenaiService } from 'app/genai.service';

import { getSettings, isAutoSaveLocalEnabled } from 'app/_services/user-settings.service';
import { MultiAccountService } from 'app/_services/multi-account.service';

@Component({
    selector: 'trend',
    templateUrl: './trend.component.html',
    styleUrls: ['./trend.component.scss'],
    providers: [
        CrawlService,
        YoutubeService,
        DomainService,
        WordpressService,
        BlogService,
        UserClientService,
    ],
    animations: fuseAnimations,
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class AIFacePostComponent
    implements OnInit, OnDestroy, AfterContentChecked {
    animationStates: any;
    user: User;
    config: AppConfig;
    settings: any;
    secretKey: any;
    searchAPIKey: any;

    // ai: any;

        uniqueID: String;

    get isElectronEnv(): boolean {
        return !!(window as any).electron;
    }

    get isGoogleFlowTrendImage(): boolean {
        if (!this.isElectronEnv) return false;
        const pref = localStorage.getItem("trend_image_engine_preference");
        // Mặc định luôn bật Google Flow trên Electron
        return pref === null ? true : pref === "google_flow";
    }

    setGoogleFlowTrendImage(enabled: boolean): void {
        try {
            localStorage.setItem("trend_image_engine_preference", enabled ? "google_flow" : "default");
        } catch (_) {}
        this.cd.markForCheck();
    }

    fbCookiePath: String =
        'C:\\Users\\Wing386\\Documents\\ai.type\\cookie.json';

    chatgptForm: UntypedFormGroup;
    drawerMode: 'over' | 'side' = 'side';
    drawerOpened: boolean = true;

    autoCreatePost: boolean = false;

    quanlity = 'medium';
    loading: boolean = false;
    isAnalyzing: boolean = false; // Biến trạng thái loading

    domains: any[] = [];
    categories: any[] = [];
    ccategories: any = {};

    sitemapForm: UntypedFormGroup;
    queryParams: Params;

    @ViewChild(DatatableComponent) table: DatatableComponent;
    @ViewChild('generateImageDialog') generateImageDialogTemplate: TemplateRef<any>;
    @ViewChild('rewriteAiDialog') rewriteAiDialogTemplate: TemplateRef<any>;

    preview: any = {};
    localMediaPort: number = typeof window !== 'undefined' && window.location?.port === '4200' ? 15454 : 5454;
    isDownloadingPreviewVideo: boolean = false;
    previewVideoError: string = '';
    isRewritingPreview: boolean = false;
    isSharingFacebook: boolean = false;
    shareStatusText: string = '';
    originalPreviewText: string = '';
    isPreviewRewritten: boolean = false;
    rewrittenPostsMap: Record<string, string> = {};
    selectedPreviewImages: string[] = [];
    selectedPreviewVideo: boolean = false;
    attachedAiRefImages: Array<{ id: string; name: string; dataUrl: string; mimeType: string }> = [];
    generatedPreviewImages: Set<string> = new Set();
    customImagePrompt: string = '';
    customImageAspectRatio: string = '1:1';
    readonly imageAspectRatios: string[] = ['1:1', '4:3', '4:5', '3:4', '16:9', '9:16'];
    isGeneratingAiImage: boolean = false;
    aiImageGenError: string = '';
    lastGeneratedAiImageUrl: string = '';
    customRewritePrompt: string = '';
    aiRewriteError: string = '';
    includeMediaInRewrite: boolean = true;
    writingStyles: any[] = [];
    selectedRewriteStyle: any = null;
    readonly rewritePromptPresets: { label: string; prompt: string }[] = [
        {
            label: 'Bán hàng / CTA',
            prompt: 'Viết lại theo phong cách bán hàng tự nhiên, nhấn mạnh lợi ích nổi bật, kết bài có lời kêu gọi hành động (CTA) rõ ràng và 3-4 hashtag phù hợp.',
        },
        {
            label: 'Hài hước / Bắt trend',
            prompt: 'Viết lại theo giọng văn dí dỏm, trẻ trung, bắt trend mạng xã hội nhưng vẫn giữ đúng ý chính của bài gốc.',
        },
        {
            label: 'Ngắn gọn / Súc tích',
            prompt: 'Viết lại thật ngắn gọn, súc tích dưới 100 từ, đi thẳng vào điểm nhấn chính, dễ đọc trên điện thoại.',
        },
        {
            label: 'Chuyên gia / Chia sẻ',
            prompt: 'Viết lại theo phong cách chuyên gia chia sẻ kiến thức, mạch lạc, đáng tin cậy, có câu hỏi gợi mở tương tác ở cuối bài.',
        },
    ];
    private generateImageDialogRef: MatDialogRef<any> | null = null;
    private rewriteDialogRef: MatDialogRef<any> | null = null;
    private previewVideoReqSeq: number = 0;
    private failedVideoDownloads: Set<string> = new Set();
    private currentPreviewSourceRow: any = null;
    testCreateBlog: any;
    links: any[] = [];

    rows: any[] = [];
    totalElements: number = 0;
    totalDisplayCount: number = 0; // Biến mới để tính tổng số dòng hiển thị (bao gồm cả header)
    pageNumber: number;
    cache: Record<string, boolean> = {};
    cachePageSize = 0;
    keyword: string = '';
    isGlobalKeywordSearch: boolean = false;
    pendingPreviewPostId: string = '';
    private _pendingQueryCollectionId: string = '';
    private _pendingQueryLinkUrl: string = '';
    private _lastAppliedQueryKey: string = '';
    page: Page = {
        pageNumber: 0,
        size: 100,
        totalElements: 0,
        totalPages: 0,
    };
    isLoading: boolean = false;
    currentBookmark: string;
    activeFilterLink: string = '';
    currentCrawlSourceUrl: string = '';
    private _loadReqSeq: number = 0;
    private _remoteFilterSkipPages: number = 0;

    // Hàng đợi quét lần lượt toàn bộ link trong bộ sưu tập
    private _crawlQueueActive: boolean = false;
    private _crawlQueueCancelled: boolean = false;
    private _crawlWaiter: (() => void) | null = null;
    crawlQueueIndex: number = 0;
    crawlQueueTotal: number = 0;

    SelectionType = SelectionType;

    // Thêm biến lưu ngày cuối cùng của trang trước (để so sánh khi sang trang mới)
    lastDateHeader: string = '';

    activeRow: any = null;
    public selected: any[] = [];
    ColumnMode = ColumnMode;

    allLinkCollections: any = [];

    trendResult: any[] = []; // Biến lưu kết quả trend

    cleanDomain(domain: string): string {
        if (!domain) return '';
        return domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    }

    private unsubscribeLog: () => void;
    private unsubscribeRes: () => void;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    // Thêm 2 hàm này để xử lý sự kiện
    onSelect({ selected }): void {
        // Lọc bỏ những dòng là nhãn ngày tháng (isHeader === true)
        // Chỉ giữ lại những dòng dữ liệu thật
        const validSelection = selected.filter((row) => !row.isHeader);

        // Cập nhật lại mảng selected với những dòng hợp lệ
        this.selected.splice(0, this.selected.length);
        this.selected.push(...validSelection);

        console.log('Số lượng thực tế được chọn:', this.selected.length);
    }

    displayCheck(row: any) {
        return row && row.text ? true : false;
    }

    // Chặn không cho chọn dòng header
    checkSelectable(row: any): boolean {
        return !row.isHeader;
    }

    onActivate(event: any) {
        if (event.type === 'click') {
            this.activeRow = event.row;
        }
    }

    getPostRowKey(row: any): string {
        if (!row || row.isHeader) return '';
        // Ưu tiên _id/id (khóa chính DB) trước uuid để khóa nhất quán trước/sau khi lưu
        const directId = row._id || row.id || row.uuid;
        if (directId) return String(directId).trim();
        const firstHref = Array.isArray(row.href) ? row.href[0] : row.href;
        if (firstHref && typeof firstHref === 'string') return firstHref.trim();
        const textPrefix = String(row.text || '').trim().slice(0, 120);
        return textPrefix ? `txt:${textPrefix}` : '';
    }

    isRowRewritten(row: any): boolean {
        if (!row || row.isHeader) return false;
        if (row.isAiRewritten || row._aiRewritten) return true;
        const key = this.getPostRowKey(row);
        if (key && this.rewrittenPostsMap[key]) return true;
        // Tương thích dữ liệu cũ: map từng lưu theo khóa uuid trước khi đổi ưu tiên sang _id
        const uuidKey = row.uuid ? String(row.uuid).trim() : '';
        if (uuidKey && uuidKey !== key && this.rewrittenPostsMap[uuidKey]) return true;
        return false;
    }

    private async loadRewrittenPostsMap(): Promise<void> {
        try {
            // Chờ IndexedDB nạp xong phiên tài khoản trước khi đọc map, tránh đọc hụt dữ liệu
            if (this._multiAccountService?.isReady) {
                await this._multiAccountService.isReady;
            }
        } catch (_) {}
        const stored = this._multiAccountService.getItem('trend_rewritten_posts');
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            this.rewrittenPostsMap = { ...stored };
        } else {
            this.rewrittenPostsMap = {};
        }
        // Đánh dấu lại các row đã nằm sẵn trên bảng (trường hợp nạp chậm hơn danh sách)
        if (Array.isArray(this.rows) && this.rows.length > 0) {
            let changed = false;
            for (const row of this.rows) {
                if (!row || row.isHeader) continue;
                if (!row._aiRewritten && this.isRowRewritten(row)) {
                    row._aiRewritten = true;
                    changed = true;
                }
            }
            if (changed) {
                this.rows = [...this.rows];
            }
        }
        this.cd.markForCheck();
    }

    /**
     * Tra cờ is_ai_rewritten từ SQLite local cho các row chưa có cờ rồi gán lại
     * (đồng bộ theo id/uuid, phủ cả trường hợp danh sách nạp từ server)
     */
    private async _mergeAiRewrittenFlagsFromLocal(rows: any[]): Promise<void> {
        try {
            const pending = (rows || []).filter(
                (r) => r && !r.isHeader && !r.isAiRewritten && !r._aiRewritten,
            );
            if (pending.length === 0) return;

            if (this._multiAccountService?.isReady) {
                await this._multiAccountService.isReady;
            }

            const ids = Array.from(
                new Set(
                    pending
                        .map((r) => String(r._id || r.id || '').trim())
                        .filter(Boolean),
                ),
            );
            const uuids = Array.from(
                new Set(
                    pending
                        .map((r) => (r.uuid !== undefined && r.uuid !== null ? String(r.uuid).trim() : ''))
                        .filter(Boolean),
                ),
            );
            if (ids.length === 0 && uuids.length === 0) return;

            const flags = await this._crawlService.getFacePostsAiFlags(ids, uuids);
            if (!flags || Object.keys(flags).length === 0) return;

            let changed = false;
            const mark = (row: any) => {
                if (!row || row.isHeader || row.isAiRewritten || row._aiRewritten) return;
                const idKey = String(row._id || row.id || '').trim();
                const uuidKey = row.uuid !== undefined && row.uuid !== null ? String(row.uuid).trim() : '';
                if ((idKey && flags[idKey] === true) || (uuidKey && flags[uuidKey] === true)) {
                    row._aiRewritten = true;
                    row.isAiRewritten = true;
                    changed = true;
                }
            };
            for (const row of rows) mark(row);
            for (const row of this.rows || []) mark(row);

            if (changed) {
                this.rows = [...this.rows];
                this.cd.markForCheck();
            }
        } catch (_) {}
    }

    private saveRewrittenPostsMap(): void {
        const keys = Object.keys(this.rewrittenPostsMap);
        if (keys.length > 500) {
            const trimmed: Record<string, string> = {};
            for (const k of keys.slice(keys.length - 500)) {
                trimmed[k] = this.rewrittenPostsMap[k];
            }
            this.rewrittenPostsMap = trimmed;
        }
        this._multiAccountService.setItem('trend_rewritten_posts', this.rewrittenPostsMap);
    }

    isActive(row: any): boolean {
        if (!this.activeRow || !row) return false;
        const activeKey = this.getPostRowKey(this.activeRow);
        const rowKey = this.getPostRowKey(row);
        if (activeKey && rowKey) {
            return activeKey === rowKey;
        }
        return this.activeRow === row;
    }

    displayFn(domain: any): string {
        return domain && domain.domain ? domain.domain : '';
    }

    // Id bộ sưu tập đang chọn: bảng bài viết chỉ hiển thị bài thuộc bộ sưu tập này
    getSelectedCollectionId(): string {
        const c = this.sitemapForm?.controls?.['collection']?.value;
        return c && typeof c === 'object' && c['_id'] ? String(c['_id']) : '';
    }

    displayCollectionFn(collection: any): string {
        return collection && collection.title
            ? collection.title
            : 'Chưa có bộ sưu tập nào';
    }

    linkCollections() {
        this._crawlService
            .linkCollections({
                username: this.user.name,
                page: { size: 100 },
                includeUuid: false,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (
                        result &&
                        result.success &&
                        result.data &&
                        result.data.length > 0
                    ) {
                        this.allLinkCollections = [...result.data];

                        const preferredCol = this._pendingQueryCollectionId
                            ? result.data.find(
                                  (c: any) =>
                                      String(c?._id || '') ===
                                      this._pendingQueryCollectionId,
                              ) || result.data[0]
                            : result.data[0];
                        this._pendingQueryCollectionId = '';

                        // set mặc định
                        this.sitemapForm.controls['collection'].setValue(
                            preferredCol,
                        );

                        // tự động lấy link đầu tiên để quét
                        this.getLinks(preferredCol['_id'], 0);
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    isFacebookLink(rawUrl: string): boolean {
        const norm = this.normalizeLinkUrl(rawUrl);
        return norm === 'facebook.com' || norm.startsWith('facebook.com/');
    }

    isNetflixLink(rawUrl: string): boolean {
        const norm = this.normalizeLinkUrl(rawUrl);
        return norm === 'netflix.com' || norm.startsWith('netflix.com/');
    }

    isSupportedTrendLink(rawUrl: string): boolean {
        return this.isFacebookLink(rawUrl) || this.isNetflixLink(rawUrl);
    }

    extractNetflixVideoId(row: any): string {
        if (!row || row.isHeader) return '';
        const rawId = String(row._id || row.id || '').trim();
        const idM = rawId.match(/^netflix_(\d{5,20})$/i);
        if (idM) return idM[1];
        const candidates: string[] = [];
        if (Array.isArray(row.href)) candidates.push(...row.href);
        if (row.videoUrl) candidates.push(String(row.videoUrl));
        if (row.text && String(row.text).includes('netflix.com/')) {
            candidates.push(String(row.text));
        }
        for (const c of candidates) {
            const m = String(c || '').match(
                /netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:title|watch)\/(\d{5,20})(?=$|[/?#\s"'\]])/i,
            );
            if (m) return m[1];
        }
        return '';
    }

    getCanonicalPostDedupKey(row: any): string {
        if (!row || row.isHeader) return '';
        const nfId = this.extractNetflixVideoId(row);
        if (nfId) return `netflix:${nfId}`;
        const directId = row._id || row.id;
        if (directId) return `id:${String(directId).trim()}`;
        if (row.uuid) return `uuid:${String(row.uuid).trim()}`;
        return '';
    }

    normalizeLinkUrl(rawUrl: string): string {
        const raw = String(rawUrl || '').trim();
        if (!raw) return '';
        try {
            const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
            const parsed = new URL(withProto);
            let host = parsed.hostname
                .toLowerCase()
                .replace(/^(www|m|mbasic|mobile|web|touch)\./, '');
            if (host === 'fb.com') host = 'facebook.com';
            const pathname = (parsed.pathname || '')
                .replace(/\/+/g, '/')
                .replace(/\/+$/, '')
                .toLowerCase();
            if (
                pathname === '/profile.php' ||
                pathname === '/permalink.php' ||
                pathname === '/story.php'
            ) {
                const idParam = parsed.searchParams.get('id');
                const fbidParam = parsed.searchParams.get('story_fbid');
                if (fbidParam && idParam) {
                    return `${host}${pathname}?story_fbid=${fbidParam}&id=${idParam}`;
                }
                if (idParam) {
                    return `${host}${pathname}?id=${idParam}`;
                }
            }
            return `${host}${pathname}`;
        } catch (_) {
            return raw
                .toLowerCase()
                .replace(/^https?:\/\//, '')
                .replace(/^(www|m|mbasic|mobile|web|touch)\./, '')
                .replace(/^fb\.com(\/|$)/, 'facebook.com$1')
                .split('#')[0]
                .split('?')[0]
                .replace(/\/+$/, '');
        }
    }

    matchesSelectedLink(doc: any, rawFilterUrl: string): boolean {
        const target = this.normalizeLinkUrl(rawFilterUrl);
        if (!target) return true;
        if (!doc) return false;

        const hrefList: string[] = Array.isArray(doc.href) ? doc.href : [];
        const authorLink = doc.author && typeof doc.author === 'object' ? doc.author.link || '' : '';
        const rawUrls = [
            ...hrefList,
            authorLink,
            doc.videoUrl || doc.video_url || '',
            doc.video || '',
        ].filter((u) => typeof u === 'string' && u.trim() !== '');
        const normUrls = rawUrls.map((u) => this.normalizeLinkUrl(u)).filter(Boolean);

        const isHomeFeed = target === 'facebook.com';
        const isGroupsFeed =
            target === 'facebook.com/groups/feed' ||
            target === 'facebook.com/groups' ||
            target === 'facebook.com/groups/discover';
        const groupMatch = !isGroupsFeed ? target.match(/^facebook\.com\/groups\/([^/?#]+)/) : null;
        const specificGroupSlug = groupMatch ? groupMatch[1] : '';

        const matchesSpecificTarget = (): boolean => {
            if (specificGroupSlug) {
                const groupPrefix = `facebook.com/groups/${specificGroupSlug}`;
                if (normUrls.some((nu) => nu === groupPrefix || nu.startsWith(`${groupPrefix}/`))) {
                    return true;
                }
                const escapedSlug = specificGroupSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const vanityRe = new RegExp(`[?&]idorvanity=${escapedSlug}(?:&|$)`, 'i');
                return rawUrls.some((u) => vanityRe.test(u));
            }
            return normUrls.some(
                (nu) => nu === target || nu.startsWith(`${target}/`) || nu.startsWith(`${target}?`),
            );
        };

        const postSource = this.normalizeLinkUrl(
            doc.sourceUrl || doc.source_url || this.getRememberedPostSource(doc),
        );
        if (postSource) {
            if (postSource === target) return true;
            if (!isHomeFeed && !isGroupsFeed && matchesSpecificTarget()) return true;
            return false;
        }

        const isGroupPost =
            normUrls.some((nu) => nu.startsWith('facebook.com/groups/')) ||
            rawUrls.some((u) => /[?&](set=gm\.|idorvanity=)/i.test(u));

        if (isGroupsFeed) {
            return isGroupPost;
        }
        if (isHomeFeed) {
            const hasAnyFbUrl = normUrls.some(
                (nu) => nu === 'facebook.com' || nu.startsWith('facebook.com/'),
            );
            return !isGroupPost && hasAnyFbUrl;
        }
        return matchesSpecificTarget();
    }

    // Server /crawl/facebook/post/archive không luôn trả về sourceUrl của bài viết,
    // nên ghi nhớ nguồn (link đã quét) theo uuid ngay trên máy để lọc theo link vẫn chạy.
    private _postSourceMapKey(): string {
        const uname = String(this.user?.name || 'default').trim().toLowerCase() || 'default';
        return `ai_type_trend_post_sources_${uname}`;
    }

    private _readPostSourceMap(): Record<string, string> {
        try {
            const raw = localStorage.getItem(this._postSourceMapKey());
            const parsed = raw ? JSON.parse(raw) : null;
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    rememberPostSource(uuid: any, sourceUrl: any): void {
        const key = String(uuid || '').trim();
        const url = String(sourceUrl || '').trim();
        if (!key || !url) return;
        try {
            const map = this._readPostSourceMap();
            map[key] = url;
            localStorage.setItem(this._postSourceMapKey(), JSON.stringify(map));
        } catch (_) {}
    }

    getRememberedPostSource(doc: any): string {
        if (!doc) return '';
        const map = this._readPostSourceMap();
        const keys = [doc.uuid, doc._id, doc.id]
            .map((k) => String(k || '').trim())
            .filter(Boolean);
        for (const k of keys) {
            if (map[k]) return map[k];
        }
        return '';
    }

    getActiveFilterLinkLabel(): string {
        const targetNorm = this.normalizeLinkUrl(this.activeFilterLink);
        if (!targetNorm) return '';
        const matched = (this.links || []).find(
            (item) => item && this.normalizeLinkUrl(item.link) === targetNorm,
        );
        if (matched && matched.title) {
            return matched.title;
        }
        return this.cleanDomain(this.activeFilterLink);
    }

    private _normalizeKeywordText(value: any): string {
        return String(value ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .toLowerCase()
            .trim();
    }

    matchesKeyword(doc: any, rawKeyword: string): boolean {
        const tokens = this._normalizeKeywordText(rawKeyword)
            .split(/\s+/)
            .filter(Boolean);
        if (tokens.length === 0) return true;
        if (!doc) return false;

        const authorName =
            doc.author && typeof doc.author === 'object'
                ? doc.author.name || ''
                : '';
        const hrefStr = Array.isArray(doc.href)
            ? doc.href.join(' ')
            : String(doc.href || '');
        const haystack = this._normalizeKeywordText(
            `${doc.text || ''} ${doc.originalText || ''} ${authorName} ${doc.sourceUrl || doc.source_url || ''} ${hrefStr}`,
        );
        return tokens.every((t) => haystack.includes(t));
    }

    clearKeywordFilter(): void {
        this.keyword = '';
        this.isGlobalKeywordSearch = false;
        this.pendingPreviewPostId = '';
        this._lastAppliedQueryKey = JSON.stringify({
            k: '',
            p: '',
            l: String(this.queryParams?.['link'] || '').trim(),
            c: String(this.queryParams?.['collection'] || '').trim(),
        });
        this._router.navigate([], {
            relativeTo: this._activatedRoute,
            queryParams: { keyword: null, postId: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
        this.resetTable(true);
    }

    private _buildQueryKey(qp: Params | null | undefined): string {
        return JSON.stringify({
            k: String(qp?.['keyword'] || '').trim(),
            p: String(qp?.['postId'] || '').trim(),
            l: String(qp?.['link'] || '').trim(),
            c: String(qp?.['collection'] || '').trim(),
        });
    }

    private _applyRouteQueryParams(
        qp: Params | null | undefined,
        shouldReload: boolean,
    ): void {
        const qKeyword = String(qp?.['keyword'] || '').trim();
        const qPostId = String(qp?.['postId'] || '').trim();
        const qLink = String(qp?.['link'] || '').trim();
        const qCollection = String(qp?.['collection'] || '').trim();

        if (qLink || qCollection) {
            this.keyword = qKeyword;
            this.isGlobalKeywordSearch = false;
            this.pendingPreviewPostId = qPostId;
            this.currentPreviewSourceRow = null;
            this.trendResult = [];

            if (qCollection) {
                this._pendingQueryCollectionId = qCollection;
            }
            if (qLink) {
                this._pendingQueryLinkUrl = qLink;
                this.sitemapForm?.controls?.['domain']?.setValue(qLink, {
                    emitEvent: false,
                });
            }

            if (shouldReload && this.user?.name) {
                if (qCollection && Array.isArray(this.allLinkCollections) && this.allLinkCollections.length > 0) {
                    const matchedCol = this.allLinkCollections.find(
                        (c: any) => String(c?._id || '') === qCollection,
                    );
                    if (matchedCol) {
                        this._pendingQueryCollectionId = '';
                        this.sitemapForm?.controls?.['collection']?.setValue(matchedCol);
                        this.getLinks(matchedCol['_id'], 1);
                        return;
                    }
                }
                if (qLink) {
                    this._pendingQueryLinkUrl = '';
                    this.applyLinkFilter(qLink);
                    return;
                }
            }
            return;
        }

        if (qKeyword) {
            this.keyword = qKeyword;
            this.isGlobalKeywordSearch = true;
            this.activeFilterLink = '';
            this.pendingPreviewPostId = qPostId;
            this.currentPreviewSourceRow = null;
            this.trendResult = [];
            this.sitemapForm?.controls?.['domain']?.setValue('', {
                emitEvent: false,
            });
            if (shouldReload && this.user?.name) {
                this.resetTable(true);
            }
            return;
        }

        if (shouldReload && (this.keyword || this.isGlobalKeywordSearch)) {
            this.keyword = '';
            this.isGlobalKeywordSearch = false;
            this.pendingPreviewPostId = '';
            if (this.user?.name) {
                this.resetTable(true);
            }
        }
    }

    private _clearStalePostIdQueryParam(): void {
        if (!this.queryParams?.['postId']) return;
        this.pendingPreviewPostId = '';
        this._lastAppliedQueryKey = JSON.stringify({
            k: String(this.queryParams?.['keyword'] || '').trim(),
            p: '',
            l: String(this.queryParams?.['link'] || '').trim(),
            c: String(this.queryParams?.['collection'] || '').trim(),
        });
        this._router.navigate([], {
            relativeTo: this._activatedRoute,
            queryParams: { postId: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    applyLinkFilter(rawUrl: string): void {
        this.isGlobalKeywordSearch = false;
        this._clearStalePostIdQueryParam();
        this.activeFilterLink = String(rawUrl || '').trim();
        this.resetTable(true);
    }

    onLinkSelected(linkUrl: string): void {
        const clean = String(linkUrl || '').trim();
        this.sitemapForm.controls['domain'].setValue(clean, { emitEvent: false });
        this.applyLinkFilter(clean);
    }

    onLinkInputEnter(): void {
        const val = String(this.sitemapForm.controls['domain'].value || '').trim();
        this.applyLinkFilter(val);
    }

    clearLinkFilter(clearInput: boolean = false): void {
        if (clearInput) {
            this.sitemapForm.controls['domain'].setValue('', { emitEvent: false });
        }
        this.activeFilterLink = '';
        this.resetTable(true);
    }

    /**
     * lấy tất cả link trong collection để chuẩn bị quét bài viết. Nếu có counter thì sẽ reset bảng và tính lại tổng số bài viết để chuẩn bị cho việc phân trang
     */
    getLinks(id: string, counter?: number) {
        if (counter && counter > 0) {
            this.isGlobalKeywordSearch = false;
            this._clearStalePostIdQueryParam();
        }
        this._crawlService
            .linksInCollection({
                username: this.user.name,
                id: id,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (
                        result &&
                        result.success &&
                        result.data &&
                        result.data.length > 0
                    ) {
                        this.links = result.data;

                        if (!counter && this.isGlobalKeywordSearch && this.keyword) {
                            this.sitemapForm.controls['domain'].setValue('', {
                                emitEvent: false,
                            });
                            this.cd.markForCheck();
                            return;
                        }

                        if (!counter && this._pendingQueryLinkUrl) {
                            const targetUrl = this._pendingQueryLinkUrl;
                            this._pendingQueryLinkUrl = '';
                            this.sitemapForm.controls['domain'].setValue(targetUrl, {
                                emitEvent: false,
                            });
                            this.applyLinkFilter(targetUrl);
                            this.cd.markForCheck();
                            return;
                        }

                        // set mặc định
                        const firstLink = String(this.links[0]?.link || '').trim();
                        this.sitemapForm.controls['domain'].setValue(firstLink, {
                            emitEvent: false,
                        });

                        // Khi đổi bộ sưu tập hoặc link mặc định là nguồn Trend hỗ trợ (Facebook/Netflix) -> lọc bài viết theo Link
                        if ((counter && counter > 0) || (firstLink && this.isSupportedTrendLink(firstLink))) {
                            this.applyLinkFilter(firstLink);
                        } else {
                            this.resetTable(true);
                        }
                    } else {
                        this.links = [];
                        this.sitemapForm.controls['domain'].setValue('', {
                            emitEvent: false,
                        });
                        if (!counter && this.isGlobalKeywordSearch && this.keyword) {
                            this.cd.markForCheck();
                            return;
                        }
                        this.clearLinkFilter(false);
                    }
                    this.cd.markForCheck();
                },
                error: () => {
                    this.toastr.warning(`Không tải dữ liệu về.`);
                },
                complete: () => { },
            });
    }

    // lấy tất cả domain làm việc của bạn
    getDomains() {
        this._domainService
            .fetch({
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success && result.data) {
                        this.domains = result.data;
                        this.sitemapForm.controls['domain1'].setValue(
                            this.domains[0],
                        );
                        this.getCategories(this.domains[0] ?? ['domain']);
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    // chọn 1 category tương ứng với domain
    getCategories(e: any): void {
        const domain = this.sitemapForm.controls['domain1'].value;
        if (!domain || domain['domain'] === '') return;

        this._wordpressService
            .categories({
                domain: domain['domain'],
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) {
                        this.categories = result;

                        this.categories.map((category) => {
                            this.ccategories[`${category.name}`] = category.id;
                        });
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    // Reset bảng khi đổi Collection, Link hoặc Search
    resetTable(reload: boolean = true) {
        this._loadReqSeq++;
        this.isLoading = false;
        this._remoteFilterSkipPages = 0;
        if (this.table) this.table.offset = 0;
        this.pageNumber = 0;
        this.selected = [];
        this.rows = [];
        this.totalElements = 0;
        this.totalDisplayCount = 0;
        this.lastDateHeader = '';
        this.currentBookmark = null; // Quan trọng: Reset bookmark
        this.cachePageSize = 0;
        this.cache = {};
        this.cd.markForCheck();
        if (reload) {
            this.setPage({ offset: 0, pageSize: 25, limit: 25, count: 0 });
        }
    }

    /**
     * Populate the table with new data based on the page number
     * @param page The page to select
     */
    setPage(pageInfo?: PageInfo) {
        if (this.isLoading || !this.user?.name) return;
        const safePageInfo: PageInfo = pageInfo || {
            offset: 0,
            pageSize: 25,
            limit: 25,
            count: 0,
        };
        if (!safePageInfo.pageSize) safePageInfo.pageSize = 25;
        this.pageNumber = safePageInfo.offset;
        const rowOffset = safePageInfo.offset * safePageInfo.pageSize;

        this.page = {
            pageNumber: Math.floor(rowOffset / safePageInfo.pageSize),
            size: safePageInfo.pageSize,
            totalElements: 0,
            totalPages: 0,
        };

        // Ngăn chặn việc gọi API khi scroll lên (khi dữ liệu đã được nạp)
        if (this.rows && this.rows.length > rowOffset) {
            return;
        }

        if (this.cache[this.page.pageNumber]) return;
        this.cache[this.page.pageNumber] = true;
        this.isLoading = true;
        this.cd.markForCheck();

        const reqSeq = this._loadReqSeq;
        const activeKeyword = String(this.keyword || '').trim();
        const activeLink = this.isGlobalKeywordSearch
            ? ''
            : String(this.activeFilterLink || '').trim();
        const isLocal = isAutoSaveLocalEnabled();
        const payloadPage = {
            ...this.page,
            size: 25 // Fix cứng size để CouchDB không báo lỗi Invalid Bookmark khi ngx-datatable thay đổi pageSize
        };

        const facePostsPayload: any = {
            username: this.user.name,
            keyword: activeKeyword,
            page: payloadPage,
            bookmark: this.currentBookmark, // Truyền bookmark
        };
        if (!this.isGlobalKeywordSearch) {
            facePostsPayload.facegroup = this.getSelectedCollectionId() || null;
            facePostsPayload.sourceUrl = activeLink || null;
            facePostsPayload.link = activeLink || null;
        }

        this._crawlService
            .facePosts(facePostsPayload)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (result: any) => {
                    if (reqSeq !== this._loadReqSeq) {
                        return;
                    }
                    const resData = result?.data;
                    const rawDocs = Array.isArray(resData?.docs) ? resData.docs : [];
                    let matchedDocs = !isLocal && activeLink
                        ? rawDocs.filter((doc: any) => this.matchesSelectedLink(doc, activeLink))
                        : rawDocs;
                    if (!isLocal && activeKeyword) {
                        matchedDocs = matchedDocs.filter((doc: any) =>
                            this.matchesKeyword(doc, activeKeyword),
                        );
                    }

                    if (matchedDocs.length > 0) {
                        this._remoteFilterSkipPages = 0;
                        const newRowsWithHeaders = [];
                        const existingKeys = new Set(
                            (this.rows || [])
                                .filter((r) => r && !r.isHeader)
                                .map((r) => this.getCanonicalPostDedupKey(r))
                                .filter(Boolean),
                        );

                        matchedDocs.forEach((doc: any) => {
                            const dedupKey = this.getCanonicalPostDedupKey(doc);
                            if (dedupKey) {
                                if (existingKeys.has(dedupKey)) return;
                                existingKeys.add(dedupKey);
                            }
                            const currentDate = moment(doc.createdAt).format(
                                'DD/MM/YYYY',
                            );

                            // Nếu ngày của row này khác với ngày trước đó, chèn một row "Header"
                            if (currentDate !== this.lastDateHeader) {
                                newRowsWithHeaders.push({
                                    isHeader: true,
                                    dateLabel: currentDate,
                                    selectable: false, // Để logic checkbox biết đường mà tránh
                                });
                                this.lastDateHeader = currentDate;
                            }

                            // Chèn row dữ liệu thật
                            newRowsWithHeaders.push({
                                ...doc,
                                _aiRewritten: doc.isAiRewritten === true || doc._aiRewritten === true,
                                isHeader: false,
                                selectable: true,
                            });
                        });

                        // Đổ vào mảng rows chính (Vì mảng có thêm header nên page size sẽ lệch nhẹ,
                        // nhưng đây là cách đơn giản nhất để hiển thị)
                        this.rows = [
                            ...(this.rows || []),
                            ...newRowsWithHeaders,
                        ];

                        // Merge cờ "đã viết lại bằng AI" từ SQLite cục bộ vào rows
                        // (cần cho chế độ nạp từ server: CouchDB không lưu cờ isAiRewritten)
                        this._mergeAiRewrittenFlagsFromLocal(newRowsWithHeaders);

                        // Nếu số docs ít hơn size tức là đã đến trang cuối, không cần cộng thêm ảo
                        if (rawDocs.length < payloadPage.size) {
                            this.totalElements = this.rows.length;
                        } else {
                            // Cộng thêm một lượng pageSize ảo để ngx-datatable tạo thanh scrollbar cho phép kéo xuống load page tiếp theo
                            this.totalElements = this.rows.length + payloadPage.size;
                        }
                        this.totalDisplayCount = this.rows.filter(
                            (row) => !row.isHeader,
                        ).length; // Cập nhật số lượng hiển thị thực tế (không tính header)

                        this.currentBookmark = resData.bookmark;

                        // Tự động mở preview bài viết được bấm từ tìm kiếm (hoặc bài đầu tiên khớp từ khóa)
                        if (this.pendingPreviewPostId) {
                            const targetId = this.pendingPreviewPostId;
                            const foundRow = newRowsWithHeaders.find(
                                (r: any) =>
                                    r &&
                                    !r.isHeader &&
                                    (String(r._id || '').trim() === targetId ||
                                        String(r.id || '').trim() === targetId ||
                                        String(r.uuid || '').trim() === targetId),
                            );
                            if (foundRow) {
                                this.pendingPreviewPostId = '';
                                this.trendResult = [];
                                this.activeRow = foundRow;
                                this.previewNow(foundRow);
                            } else if (this.pageNumber === 0) {
                                const firstPost = newRowsWithHeaders.find(
                                    (r: any) => r && !r.isHeader,
                                );
                                if (firstPost) {
                                    this.trendResult = [];
                                    this.activeRow = firstPost;
                                    this.previewNow(firstPost);
                                }
                            }
                        } else if (
                            this.isGlobalKeywordSearch &&
                            this.pageNumber === 0 &&
                            !this.currentPreviewSourceRow
                        ) {
                            const firstPost = newRowsWithHeaders.find(
                                (r: any) => r && !r.isHeader,
                            );
                            if (firstPost) {
                                this.trendResult = [];
                                this.activeRow = firstPost;
                                this.previewNow(firstPost);
                            }
                        }

                        this.cd.detectChanges();
                    } else if (
                        !isLocal &&
                        (activeLink || activeKeyword) &&
                        rawDocs.length >= payloadPage.size &&
                        resData &&
                        resData.bookmark &&
                        resData.bookmark !== this.currentBookmark &&
                        this._remoteFilterSkipPages < 12
                    ) {
                        // Server API mode: trang hiện tại không có bài khớp link/từ khóa -> tự động quét tiếp trang sau
                        this._remoteFilterSkipPages++;
                        this.currentBookmark = resData.bookmark;
                        this.isLoading = false;
                        delete this.cache[this.page.pageNumber];
                        this.cd.detectChanges();
                        this.setPage(safePageInfo);
                        return;
                    } else if (!resData || resData.success === false || rawDocs.length === 0 || matchedDocs.length === 0) {
                        // Nếu mảng rỗng nhưng bookmark thay đổi, tiếp tục gọi đệ quy (do PouchDB in-memory filter skip)
                        if (
                            resData &&
                            resData.bookmark &&
                            resData.bookmark !== this.currentBookmark &&
                            rawDocs.length === 0 &&
                            this._remoteFilterSkipPages < 12
                        ) {
                            this._remoteFilterSkipPages++;
                            this.currentBookmark = resData.bookmark;
                            this.isLoading = false;
                            delete this.cache[this.page.pageNumber];
                            this.cd.detectChanges();
                            this.setPage(safePageInfo);
                            return;
                        }

                        // Hết dữ liệu thì chốt cứng totalElements bằng số row đang có
                        this.totalElements = this.rows ? this.rows.length : 0;
                        this.totalDisplayCount = (this.rows || []).filter(
                            (row) => !row.isHeader,
                        ).length;
                        this.rows = [...(this.rows || [])]; // Cập nhật lại mảng để ngx-datatable tính lại chiều cao virtual scroll
                        delete this.cache[this.page.pageNumber];
                        this.cd.detectChanges();
                    }
                },
                error: (err) => {
                    if (reqSeq !== this._loadReqSeq) {
                        return;
                    }
                    delete this.cache[this.page.pageNumber];
                    this.isLoading = false;
                    this.cd.markForCheck();
                },
                complete: () => {
                    if (reqSeq !== this._loadReqSeq) {
                        return;
                    }
                    this.isLoading = false;
                    if (this.table) {
                        this.table.recalculatePages();
                    }
                    this.cd.markForCheck();
                }
            });
    }

    // cập nhật lại số liệu câu hỏi
    updateTable(key?: string, value?: number) {
        this._userClientService
            .updateTable({
                username: this.user.name,
                createdAt1: moment().startOf('day').toString(),
                createdAt2: moment().endOf('day').toString(),
                table: {
                    key: key,
                    value: value,
                },
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: () => { },
                error: () => { },
                complete: () => { },
            });
    }

    // cập nhật số liệu
    updateCount(n: number) {
        // cập nhật lại tổng
        this.totalElements += n;
        this._h.updateStatistics('faceposts', n);

        // cập nhật báo cáo
        if (n > 0) {
            this.updateTable('table.faceposts', n);
        }
    }

    // tiếp tục quét
    /**
     * Danh sách link sẽ quét: toàn bộ link hỗ trợ (Facebook/Netflix) của bộ sưu tập đang chọn.
     * Nếu link nhập tay trong ô Link* không nằm trong bộ sưu tập thì quét nó trước.
     */
    private buildCrawlQueue(inputUrl: string): string[] {
        const seen = new Set<string>();
        const queue: string[] = [];
        const keyOf = (u: string) => this.normalizeLinkUrl(u) || u.toLowerCase();

        (this.links || []).forEach((item: any) => {
            const url = String(item?.link || '').trim();
            if (!url || !this.isSupportedTrendLink(url)) return;
            const key = keyOf(url);
            if (seen.has(key)) return;
            seen.add(key);
            queue.push(url);
        });

        const typed = String(inputUrl || '').trim();
        if (typed && !seen.has(keyOf(typed))) {
            queue.unshift(typed);
        }
        return queue;
    }

    private waitCrawlDone(timeoutMs: number): Promise<void> {
        return new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
                this._crawlWaiter = null;
                resolve();
            }, timeoutMs);
            this._crawlWaiter = () => {
                clearTimeout(timer);
                this._crawlWaiter = null;
                resolve();
            };
        });
    }

    async createAllSitemap() {
        if (this._crawlQueueActive) return;
        const inputUrl = String(this.sitemapForm.controls['domain'].value || '').trim();

        // Dừng phiên quét cũ (nếu đang chạy) trước khi mở phiên mới
        if ((window as any).electron) {
            await (window as any).electron.tools({
                command: 'stop-facebook-crawl',
            });
            await (window as any).electron.tools({
                command: 'stop-netflix-crawl',
            });
        }

        const queue = this.buildCrawlQueue(inputUrl);
        if (queue.length === 0) {
            this.toastr.info(
                'Vui lòng nhập link Facebook hoặc Netflix (hoặc chọn bộ sưu tập có sẵn link) để quét.',
            );
            return;
        }

        const originalFilterLink = this.activeFilterLink;
        this._crawlQueueActive = true;
        this._crawlQueueCancelled = false;
        this.crawlQueueTotal = queue.length;
        this.loading = true;
        this.cd.markForCheck();

        try {
            for (let i = 0; i < queue.length; i++) {
                if (this._crawlQueueCancelled) break;
                this.crawlQueueIndex = i + 1;
                if (queue.length > 1) {
                    this.toastr.info(`Đang quét link ${i + 1}/${queue.length}: ${this.cleanDomain(queue[i])}`);
                }
                this.sitemapForm.controls['domain'].setValue(queue[i], { emitEvent: false });
                this.cd.markForCheck();

                const done = this.waitCrawlDone(20 * 60 * 1000);
                try {
                    await this.crawl(queue[i]);
                } catch (err) {
                    console.error('[Trend] Lỗi khi bắt đầu quét link:', queue[i], err);
                    this._crawlWaiter?.();
                }
                await done;
                // Nỉ một nhịp để tiến trình quét cũ đóng hẳn trước khi mở link kế tiếp
                await new Promise((r) => setTimeout(r, 1500));
            }
        } finally {
            const wasCancelled = this._crawlQueueCancelled;
            this._crawlQueueActive = false;
            this._crawlQueueCancelled = false;
            this.loading = false;
            this.crawlQueueIndex = 0;
            this.crawlQueueTotal = 0;
            if (queue.length > 1 && !wasCancelled) {
                this.toastr.success(`Hoàn tất quét ${queue.length} link trong bộ sưu tập.`);
            }
            // Trả bộ lọc về link người dùng đang xem trước khi quét để bảng hiển thị đúng
            const finalLink = originalFilterLink || '';
            this.sitemapForm.controls['domain'].setValue(finalLink || queue[0], { emitEvent: false });
            if (this.activeFilterLink !== finalLink) {
                this.applyLinkFilter(finalLink);
            }
            this.cd.markForCheck();
        }
    }

    private async parseFilterQueryWithAI(rawQuery: string): Promise<any> {
        const q = String(rawQuery || '').trim();
        if (!q || q.split(/\s+/).length < 4) return null;
        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (!hasAi) return null;

        try {
            const prompt = [
                'Phân tích câu yêu cầu lọc bài đăng Facebook sau thành JSON thuần túy (KHÔNG giải thích thêm):',
                `Yêu cầu: "${q}"`,
                'Định dạng JSON bắt buộc:',
                '{',
                '  "authorKeywords": ["tên Page/nhóm/tác giả nếu người dùng yêu cầu bài của/từ ai đó, ngược lại mảng rỗng"],',
                '  "includeKeywords": ["từ khóa chủ đề/nội dung cần có nếu người dùng lọc theo chủ đề, ngược lại mảng rỗng"],',
                '  "excludeKeywords": ["từ khóa cần loại trừ nếu người dùng nói trừ/không lấy/bỏ qua, ngược lại mảng rỗng"],',
                '  "mediaType": "video" | "image" | "any"',
                '}',
                'Quy tắc:',
                '- Nếu câu là "Chỉ lấy tất cả những bài của Netflix" -> authorKeywords: ["Netflix"], includeKeywords: [], excludeKeywords: [], mediaType: "any".',
                '- Nếu câu là "Chỉ lấy video của Netflix" -> authorKeywords: ["Netflix"], includeKeywords: [], excludeKeywords: [], mediaType: "video".',
                '- Nếu câu là "Chỉ lấy bài về AI, trừ quảng cáo" -> authorKeywords: [], includeKeywords: ["AI"], excludeKeywords: ["quảng cáo"], mediaType: "any".',
                '- KHÔNG bịa thêm từ khóa ngoài ý người dùng.',
            ].join('\n');

            const aiPromise = this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            });
            const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000));
            const resp: any = await Promise.race([aiPromise, timeoutPromise]);
            if (!resp || !resp.text) return null;

            const parsed = this._h.safeJsonParseFromAI(resp.text);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
            return null;
        } catch (_) {
            return null;
        }
    }

    async crawl(url: string) {
        const targetUrl = String(url || '').trim();
        if (!targetUrl) return;

        this.currentCrawlSourceUrl = targetUrl;
        if (
            this.activeFilterLink &&
            this.normalizeLinkUrl(this.activeFilterLink) !== this.normalizeLinkUrl(targetUrl)
        ) {
            this.applyLinkFilter(targetUrl);
        }

        this.loading = true;
        this.cd.markForCheck();

        const collection = this.sitemapForm.controls['collection'].value;
        const uniqueID = Math.random().toString(36).substr(2, 9);
        const filterQuery = String(this.sitemapForm.controls['filterQuery']?.value || '').trim();
        const maxPosts = Number(this.sitemapForm.controls['length'].value) || 20;
        const isNetflix = this.isNetflixLink(targetUrl);

        // Phát sự kiện mở trang trên Web Tools bằng URL sạch để không ép reload nếu trang đã mở sẵn
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: isNetflix
                    ? { url: targetUrl, name: 'Netflix' }
                    : { url: targetUrl },
            }),
        );

        const filterSpec = filterQuery ? await this.parseFilterQueryWithAI(filterQuery) : null;

        if (isNetflix) {
            const existingVideoIds = Array.from(
                new Set(
                    (this.rows || [])
                        .filter(
                            (r) =>
                                r &&
                                !r.isHeader &&
                                String(r.text || '').includes('Nội dung:'),
                        )
                        .map((r) => this.extractNetflixVideoId(r))
                        .filter(Boolean),
                ),
            );
            await (window as any).electron.tools({
                url: targetUrl,
                command: 'netflix-crawl',
                useWebview: true,
                uniqueID,
                username: this.user?.name || '',
                existingVideoIds,
                facegroup: collection && collection['_id'] ? collection['_id'] : '',
                maxPosts,
                filterQuery,
                filterSpec,
            });
            return;
        }

        // Các tham số selector truyền vào backend (tương thích cả News Feed trang chủ và Group)
        const storySelector = 'data-ad-rendering-role="story_message"';
        const seeMoreSelector =
            'div[data-ad-rendering-role="story_message"] div[role="button"], div[role="article"] div[role="button"]';
        const seeMoreText = 'Xem thêm';
        const postContainerSelector = 'div[role="article"], .x1yztbdb';
        const profileNameSelector = 'data-ad-rendering-role="profile_name"';

        await (window as any).electron.tools({
            url: targetUrl,
            command: 'facebook-crawl',
            useWebview: true, // Quét trực tiếp trên webview Web Tools
            uniqueID,
            facegroup: collection && collection['_id'] ? collection['_id'] : '',
            type: 'post',
            maxPosts,
            filterQuery,
            filterSpec,
            cookiePath: this.fbCookiePath,
            // Tham số động
            storySelector: storySelector,
            postContainerSelector: postContainerSelector,
            profileNameSelector: profileNameSelector,
            seeMoreSelector: seeMoreSelector,
            seeMoreText: seeMoreText,
        });
    }

    selectRowsByDate(dateLabel: string): void {
        // 1. Lấy tất cả các dòng dữ liệu thật thuộc về ngày này
        const rowsInDate = this.rows.filter(
            (row) =>
                !row.isHeader &&
                moment(row.createdAt).format('DD/MM/YYYY') === dateLabel,
        );

        if (rowsInDate.length === 0) return;

        // 2. Kiểm tra xem TOÀN BỘ các dòng của ngày này đã nằm trong danh sách 'selected' chưa
        const isAllSelected = rowsInDate.every((row) =>
            this.selected.some((s) => s._id === row._id),
        );

        let newSelected = [...this.selected];

        if (isAllSelected) {
            // TRƯỜNG HỢP REMOVE: Nếu đã chọn hết rồi -> Bỏ chọn tất cả các dòng của ngày này
            newSelected = newSelected.filter(
                (s) => moment(s.createdAt).format('DD/MM/YYYY') !== dateLabel,
            );
            this.toastr.info(`Đã bỏ chọn các bài viết ngày ${dateLabel}`);
        } else {
            // TRƯỜNG HỢP SELECT: Thêm những dòng của ngày này còn thiếu vào danh sách chọn
            rowsInDate.forEach((row) => {
                if (!newSelected.some((s) => s._id === row._id)) {
                    newSelected.push(row);
                }
            });
            this.toastr.success(
                `Đã chọn ${rowsInDate.length} bài viết ngày ${dateLabel}`,
            );
        }

        // 3. Cập nhật lại mảng selected để Table hiển thị đúng checkbox
        this.selected = [...newSelected];
        this.cd.markForCheck();
    }

    async analyticsTrend(): Promise<void> {
        // Chỉ lấy từ danh sách đã chọn
        const dataToAnalyze = this.selected;

        if (dataToAnalyze.length === 0) {
            this.toastr.warning(
                'Vui lòng chọn ít nhất một bài viết hoặc một ngày để phân tích!',
            );

            return;
        }

        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (hasAi && dataToAnalyze.length > 0) {
            // 1. Lọc dữ liệu sạch: Bắt buộc có text, loại bỏ header, lấy thêm images nếu có
            const cleanedData = dataToAnalyze
                .filter(
                    (item) =>
                        item.text &&
                        item.text.trim().length > 0 &&
                        !item.isHeader,
                )
                .map((item) => ({
                    id: item.id || item._id,
                    text: item.text,
                    images:
                        item.images && item.images.length > 0
                            ? item.images
                            : [],
                }));

            if (cleanedData.length === 0) {
                this.toastr.warning(
                    'Không có nội dung văn bản để phân tích xu hướng!',
                );
                return;
            }

            // 2. Bật trạng thái loading
            this.isAnalyzing = true;
            this.trendResult = []; // Xóa kết quả cũ để hiện loading ở khu vực preview
            this.cd.markForCheck();

            // 2. Xây dựng Prompt chi tiết
            const prompt = `
                Hãy phân tích danh sách bài đăng sau đây để tìm ra các xu hướng cụ thể (không nói chung chung).
                Yêu cầu trích xuất chính xác tên sản phẩm, game, hoặc sự kiện đang được nhắc đến.
                
                Dữ liệu: ${JSON.stringify(cleanedData)}

                Yêu cầu trả về JSON array, mỗi phần tử gồm:
                - trend_name: Tên xu hướng cụ thể (VD: "Tranh cãi phí sinh hoạt 100 triệu và học phí IELTS").
                - summary: Phân tích ngắn gọn.
                - contents: Mảng các đối tượng { headline: "Tiêu đề bài viết", image_prompt: "Prompt tạo ảnh bằng tiếng Anh" }.
                - keywords: Các từ khóa liên quan.

                Lưu ý: image_prompt phải mô tả bối cảnh chuyên nghiệp, phong cách hiện đại phù hợp với tiêu đề.
            `;

            // this.ai = new GoogleGenAI({ apiKey: geminiKey }); // ok rooi

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            });

            const data = this._h.safeJsonParseFromAI(response.text);
            if (data) {
                try {
                    localStorage.setItem(
                        'trend_analysis_result',
                        JSON.stringify(data),
                    );

                    this.trendResult = data;
                } catch (e) {
                    this.toastr.warning('Không thể phân tích được trend.');
                }
            } else {
                this.toastr.warning('Không thể phân tích được trend.');
            }

            this.isAnalyzing = false; // Tắt loading
            this.cd.markForCheck();
        } else {
            this.toastr.warning('Dịch vụ AI chưa sẵn sàng. Vui lòng bật AI Agent, AI Proxy hoặc cấu hình API Key trong Cài đặt.');
        }
    }

    // Thêm hàm để xóa kết quả nếu cần
    clearTrend(): void {
        localStorage.removeItem('trend_analysis_result');
        this.trendResult = [];
        this.cd.markForCheck();
    }

    // lưu post
    storePost(data?: any) {
        if (data.length > 0) {
            let item = data[0];
            const fallbackSourceUrl =
                this.currentCrawlSourceUrl ||
                String(this.sitemapForm.controls['domain'].value || '').trim();
            if (fallbackSourceUrl && !item.sourceUrl && !item.source_url) {
                item.sourceUrl = fallbackSourceUrl;
                item.source_url = fallbackSourceUrl;
            }
            this.rememberPostSource(item.uuid, item.sourceUrl || item.source_url);
            this._crawlService
                .facePostStore({
                    data: item,
                    username: this.user.name,
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (result) => {
                        if (result && result.success) {
                            this.toastr.success(`Lưu ${item.uuid} thành công!`);

                            // lưu ảnh trên CDN
                            if (item.images && item.images.length > 0) {
                                this.storeImage(item.images);
                            }

                            // cập nhật lại số liệu
                            // this.updateCount(1);

                            // tiếp tục lưu
                            data.splice(0, 1);
                            this.storePost(data);
                        }
                    },
                    error: () => {
                        // Bỏ qua item lỗi để tránh vòng lặp vô hạn
                        data.splice(0, 1);
                        this.storePost(data);
                    },
                    complete: () => { },
                });
        }
    }

    // lưu hình
    storeImage(images: any) {
        images.map((image: string) => {
            if (image.indexOf('https://scontent.') >= 0) {
                this._crawlService
                    .storeImage({
                        imageUrl: image,
                        username: this.user.name,
                    })
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe({
                        next: () => { },
                        error: () => { },
                        complete: () => { },
                    });
            }
        });
    }

    async stop() {
        this._crawlQueueCancelled = true;
        this.loading = false;
        this.cd.markForCheck();
        this._crawlWaiter?.();

        if ((window as any).electron) {
            await (window as any).electron.tools({
                command: 'stop-facebook-crawl',
            });
            await (window as any).electron.tools({
                command: 'stop-netflix-crawl',
            });
        }
    }

    // chuyển đổi facepost sang archive
    facePost2Node(item: any) {
        console.log('item: ', item);

        this._router.navigate(['/ai-writer'], {
            queryParams: {
                title: item.headline,
            },
        });
    }

    normalizeLocalMediaUrl(url: any): string {
        if (!url || typeof url !== 'string') return '';
        const trimmed = url.trim();
        if (/^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i.test(trimmed)) {
            return trimmed.replace(
                /^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i,
                `http://localhost:${this.localMediaPort}/data/`
            );
        }
        // Chuyển đường dẫn đĩa cục bộ trong thư mục Documents/ai.type/data/... sang URL local server để hiển thị
        const unixPath = trimmed.replace(/^file:\/\//i, '').replace(/\\/g, '/');
        const dataMarker = '/ai.type/data/';
        const markerIdx = unixPath.toLowerCase().indexOf(dataMarker);
        if (markerIdx >= 0) {
            const rel = unixPath.slice(markerIdx + dataMarker.length).replace(/^\/+/, '');
            if (rel) {
                return `http://localhost:${this.localMediaPort}/data/${rel}`;
            }
        }
        return trimmed;
    }

    /**
     * Chuẩn hóa đường dẫn ảnh cục bộ để lưu vào database:
     * - Tuyệt đối không lưu data:image/...;base64,... vào DB.
     * - Ảnh lưu cục bộ giữ dạng đường dẫn local (cổng chuẩn 5454) giống toàn bộ ảnh đã tải cục bộ khác.
     */
    private toPersistedMediaUrl(url: any): string {
        if (!url || typeof url !== 'string') return '';
        const trimmed = url.trim();
        if (!trimmed || trimmed.toLowerCase().startsWith('data:')) return '';
        if (/^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i.test(trimmed)) {
            return trimmed.replace(
                /^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i,
                'http://localhost:5454/data/'
            );
        }
        return trimmed;
    }

    private persistPreviewPostToDatabase(
        overrides: {
            text?: string;
            originalText?: string | null;
            isAiRewritten?: boolean;
            images?: string[];
            generatedImages?: string[];
            onPersisted?: (persistedRow: any) => void;
        } = {},
    ): void {
        const targetRow = this.currentPreviewSourceRow || this.preview;
        if (!targetRow) return;
        const onPersistedCb = overrides.onPersisted;

        const nextText = overrides.text !== undefined ? overrides.text : (this.preview?.text || targetRow.text || '');
        const nextOriginalText =
            overrides.originalText !== undefined
                ? overrides.originalText
                : (targetRow.originalText ?? (this.isPreviewRewritten ? this.originalPreviewText : null));
        const nextIsAiRewritten =
            overrides.isAiRewritten !== undefined ? overrides.isAiRewritten : this.isPreviewRewritten;
        const rawImages =
            overrides.images !== undefined
                ? overrides.images
                : (Array.isArray(this.preview?.images) ? this.preview.images : (Array.isArray(targetRow.images) ? targetRow.images : []));
        const rawGenerated =
            overrides.generatedImages !== undefined
                ? overrides.generatedImages
                : Array.from(this.generatedPreviewImages).filter((u) => rawImages.includes(u));

        const persistedImages = Array.from(
            new Set(rawImages.map((u) => this.toPersistedMediaUrl(u)).filter(Boolean)),
        );
        const persistedGenerated = Array.from(
            new Set(rawGenerated.map((u) => this.toPersistedMediaUrl(u)).filter(Boolean)),
        );

        // Đồng bộ trạng thái trên row đang chọn trong bảng danh sách
        targetRow.text = nextText;
        targetRow.originalText = nextOriginalText;
        targetRow.isAiRewritten = nextIsAiRewritten;
        targetRow._aiRewritten = nextIsAiRewritten;
        if (nextIsAiRewritten) {
            targetRow._aiRewrittenText = nextText;
        } else {
            delete targetRow._aiRewrittenText;
        }
        targetRow.images = rawImages;
        targetRow.generatedImages = rawGenerated;

        const payload = {
            ...targetRow,
            text: nextText,
            originalText: nextOriginalText,
            isAiRewritten: nextIsAiRewritten,
            images: persistedImages,
            generatedImages: persistedGenerated,
        };
        delete payload._aiRewritten;
        delete payload._aiRewrittenText;
        delete payload.isHeader;
        delete payload.selectable;

        this._crawlService
            .saveFacePostChanges({
                data: payload,
                username: this.user?.name || 'admin',
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    if (res?.success && res?.data) {
                        if (res.data._id && !targetRow._id) targetRow._id = res.data._id;
                        if (res.data.id && !targetRow.id) targetRow.id = res.data.id;
                        if (res.data._id && this.preview && !this.preview._id) this.preview._id = res.data._id;
                        if (onPersistedCb) {
                            try {
                                onPersistedCb({ ...targetRow });
                            } catch (_) {}
                        }
                    }
                },
                error: (err) => {
                    console.warn('[Trend] Không thể lưu thay đổi bài viết vào database:', err);
                },
            });
    }

    previewNow(post: any) {
        if (!post) return;
        this.testCreateBlog = null;
        this.currentPreviewSourceRow = post;
        this.previewVideoReqSeq++;
        this.isDownloadingPreviewVideo = false;
        this.previewVideoError = '';
        this.isRewritingPreview = false;
        this.isSharingFacebook = false;
        this.shareStatusText = '';
        this.isPreviewRewritten = false;
        this.selectedPreviewImages = [];
        this.selectedPreviewVideo = false;
        this.attachedAiRefImages = [];
        this.aiImageGenError = '';
        this.lastGeneratedAiImageUrl = '';

        const images = Array.isArray(post['images'])
            ? post['images']
                .filter((i: string) => i != null && String(i).trim() !== '')
                .map((i: string) => this.normalizeLocalMediaUrl(i))
            : [];
        const href = Array.isArray(post['href'])
            ? post['href']
                .filter((i: string) => i != null && String(i).trim() !== '')
                .map((i: string) => this.normalizeLocalMediaUrl(i))
            : [];

        // Khôi phục danh sách ảnh do AI tạo từ DB (và nhận diện theo tiền tố fb_ai_)
        this.generatedPreviewImages = new Set<string>();
        if (Array.isArray(post['generatedImages'])) {
            for (const g of post['generatedImages']) {
                const norm = this.normalizeLocalMediaUrl(g);
                if (norm && images.includes(norm)) {
                    this.generatedPreviewImages.add(norm);
                }
            }
        }
        for (const imgUrl of images) {
            if (/\/data\/facebook\/fb_ai_/i.test(imgUrl)) {
                this.generatedPreviewImages.add(imgUrl);
            }
        }

        const formatRaw = (s: any) =>
            String(s || '')
                .trim()
                .split(/(https?:\/\/[^\s]+)/g)
                .map((part, idx) =>
                    idx % 2 === 1
                        ? part
                        : part
                              .replace(/\.(?=\S)/g, '. ')
                              .replace(/,(?=\S)/g, ', '),
                )
                .join('')
                .trim();

        const rawPostText = String(post['text'] || '').trim();
        const formattedText = formatRaw(rawPostText);
        const rowKey = this.getPostRowKey(post);

        let displayText = formattedText;
        if (post['isAiRewritten'] && post['originalText']) {
            this.originalPreviewText = formatRaw(post['originalText']);
            displayText = rawPostText;
            this.isPreviewRewritten = true;
        } else if (post['isAiRewritten']) {
            this.originalPreviewText = formattedText;
            displayText = rawPostText;
            this.isPreviewRewritten = true;
        } else {
            this.originalPreviewText = formattedText;
            const savedRewrittenText =
                post['_aiRewrittenText'] ||
                (rowKey ? this.rewrittenPostsMap[rowKey] : '') ||
                '';
            if (savedRewrittenText) {
                displayText = savedRewrittenText;
                this.isPreviewRewritten = true;
            }
        }

        // KHÔNG ghi đè trực tiếp post.href để tránh làm mất nút Link trên bảng danh sách
        this.preview = {
            ...post,
            images,
            href,
            videoLocal: post['videoLocal'] ? this.normalizeLocalMediaUrl(post['videoLocal']) : post['videoLocal'],
            video: post['video'] ? this.normalizeLocalMediaUrl(post['video']) : post['video'],
            videoPoster: post['videoPoster'] ? this.normalizeLocalMediaUrl(post['videoPoster']) : post['videoPoster'],
            text: displayText,
        };
        this.cd.markForCheck();

        // Nếu bài có link video Facebook chuẩn nhưng chưa có bản MP4 cục bộ (ví dụ nạp từ API cũ) -> tự kiểm tra / tải về local ngay
        if (!this.getPreviewLocalVideo()) {
            const videoLink = this.getPreviewVideoLink();
            const canonVid = this.canonicalizeFacebookVideoUrl(videoLink);
            if (canonVid) {
                this.syncPreviewVideoToLocal(canonVid, post, false);
            }
        }
    }

    async syncPreviewVideoToLocal(videoUrl: string, sourceRow: any, forceRetry: boolean): Promise<void> {
        if (!videoUrl) return;
        const electronApi = (window as any)?.electron;
        const invokeLocal = electronApi?.downloadFacebookVideoLocal
            ? (payload: any) => electronApi.downloadFacebookVideoLocal(payload)
            : (electronApi?.invoke ? (payload: any) => electronApi.invoke('download-facebook-video-local', payload) : null);
        if (!invokeLocal) return;

        const reqSeq = ++this.previewVideoReqSeq;
        const checkOnly = !forceRetry && this.failedVideoDownloads.has(videoUrl);

        if (!checkOnly) {
            this.isDownloadingPreviewVideo = true;
            this.previewVideoError = '';
            this.cd.markForCheck();
        }

        try {
            const res = await invokeLocal({
                videoUrl,
                videoId: this.preview?.videoId || sourceRow?.videoId || null,
                checkOnly,
            });
            if (reqSeq !== this.previewVideoReqSeq) return;

            if (res && res.success && res.localUrl) {
                this.failedVideoDownloads.delete(videoUrl);
                this.previewVideoError = '';
                const mergedHref = Array.isArray(this.preview?.href)
                    ? (this.preview.href.includes(res.localUrl) ? this.preview.href : [...this.preview.href, res.localUrl])
                    : [videoUrl, res.localUrl];
                this.preview = {
                    ...this.preview,
                    videoLocal: res.localUrl,
                    video: res.localUrl,
                    videoUrl: res.videoUrl || videoUrl,
                    href: mergedHref,
                };
                if (sourceRow) {
                    sourceRow.videoLocal = res.localUrl;
                    sourceRow.video = res.localUrl;
                    sourceRow.videoUrl = res.videoUrl || videoUrl;
                    if (Array.isArray(sourceRow.href) && !sourceRow.href.includes(res.localUrl)) {
                        sourceRow.href = [...sourceRow.href, res.localUrl];
                    }
                }
                if (forceRetry) {
                    this.toastr.success('Đã tải video về máy cục bộ thành công!');
                }
            } else if (!checkOnly) {
                this.failedVideoDownloads.add(videoUrl);
                this.previewVideoError = res?.error || '';
                if (forceRetry) {
                    this.toastr.warning('Tải video thất bại: ' + (res?.error || 'Không thể tải từ đường dẫn này.'));
                }
            }
        } catch (err: any) {
            if (reqSeq !== this.previewVideoReqSeq) return;
            if (!checkOnly) {
                this.failedVideoDownloads.add(videoUrl);
                this.previewVideoError = err?.message || String(err);
                if (forceRetry) {
                    this.toastr.warning('Tải video thất bại: ' + (err?.message || err));
                }
            }
        } finally {
            if (reqSeq === this.previewVideoReqSeq) {
                this.isDownloadingPreviewVideo = false;
                this.cd.markForCheck();
            }
        }
    }

    isStoredOnLocalDisk(url: any): boolean {
        if (!url || typeof url !== 'string') return false;
        const u = url.trim().toLowerCase();
        return (
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/data\//.test(u) ||
            u.startsWith('file://')
        );
    }

    isLocalMediaUrl(url: any): boolean {
        if (!url || typeof url !== 'string') return false;
        const u = url.trim().toLowerCase();
        return (
            this.isStoredOnLocalDisk(u) ||
            /\.mp4(\?|$)/i.test(u)
        );
    }

    async revealLocalMedia(url: string, event?: Event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!url) return;
        const electronApi = (window as any)?.electron;
        if (electronApi && electronApi.invoke) {
            try {
                const ok = await electronApi.invoke('show-item-in-folder', url);
                if (!ok) {
                    this.toastr.warning('Không tìm thấy tệp cục bộ trên máy.');
                }
            } catch (_) {
                this.toastr.warning('Không thể mở thư mục chứa tệp cục bộ.');
            }
        }
    }

    canonicalizeFacebookVideoUrl(url: any): string {
        if (!url || typeof url !== 'string') return '';
        let u = url.trim();
        if (!u || this.isStoredOnLocalDisk(u)) return '';
        if (/l\.facebook\.com\/l\.php\?/i.test(u)) {
            try {
                const inner = new URL(u).searchParams.get('u');
                if (inner) u = inner.trim();
            } catch (_) {}
        } else if (/%2F(?:watch|reel|videos)/i.test(u) || /v%3D\d{6,25}/i.test(u)) {
            try {
                u = decodeURIComponent(u);
            } catch (_) {}
        }
        if (!u || u.includes('/hashtag/')) return '';
        const reelMatch = u.match(/\/reels?\/(\d{6,25})/i);
        if (reelMatch) return `https://www.facebook.com/reel/${reelMatch[1]}`;
        const watchMatch = u.match(/\/watch\/?\?[^#]*\bv=(\d{6,25})/i);
        if (watchMatch) return `https://www.facebook.com/watch/?v=${watchMatch[1]}`;
        const videoPhpMatch = u.match(/\/video\.php\?[^#]*\bv=(\d{6,25})/i);
        if (videoPhpMatch) return `https://www.facebook.com/watch/?v=${videoPhpMatch[1]}`;
        const videosMatch = u.match(/\/videos\/(?:[^/?#]+\/)*?(?:vb\.\d+\/)?(\d{6,25})(?:[/?#]|$)/i);
        if (videosMatch) return `https://www.facebook.com/watch/?v=${videosMatch[1]}`;
        const shareReelMatch = u.match(/\/share\/r\/([a-zA-Z0-9_-]+)/i);
        if (shareReelMatch) return `https://www.facebook.com/share/r/${shareReelMatch[1]}/`;
        const shareVidMatch = u.match(/\/share\/v\/([a-zA-Z0-9_-]+)/i);
        if (shareVidMatch) return `https://www.facebook.com/share/v/${shareVidMatch[1]}/`;
        const fbWatchMatch = u.match(/https?:\/\/(?:www\.)?fb\.watch\/([a-zA-Z0-9_-]+)/i);
        if (fbWatchMatch) return `https://fb.watch/${fbWatchMatch[1]}/`;
        return '';
    }

    cleanFacebookPostPermalink(url: any): string {
        if (!url || typeof url !== 'string') return '';
        const u = url.trim();
        if (!u || !/^https?:\/\//i.test(u) || this.isStoredOnLocalDisk(u) || u.includes('/hashtag/')) return '';
        const canonVid = this.canonicalizeFacebookVideoUrl(u);
        if (canonVid) return canonVid;
        if (!/(\/posts\/|\/permalink\/|story_fbid=|pfbid|\/photo\/?\?)/i.test(u)) return '';
        try {
            const parsed = new URL(u);
            for (const key of Array.from(parsed.searchParams.keys())) {
                if (/^(__cft__|__tn__|ref|mibextid|rdid|share_url|comment_id|reply_comment_id|notif_id|notif_t|acontext)/i.test(key)) {
                    parsed.searchParams.delete(key);
                }
            }
            return parsed.toString().replace(/\?$/, '');
        } catch (_) {
            return u.split('&__cft__')[0].split('?__cft__')[0];
        }
    }

    getPrimaryLink(row: any): string {
        if (!row) return '';
        const canonVideo = this.canonicalizeFacebookVideoUrl(row.videoUrl) || this.canonicalizeFacebookVideoUrl(row.video);
        if (canonVideo) return canonVideo;
        if (row.videoId && /^\d{6,25}$/.test(String(row.videoId))) {
            return row.isReel
                ? `https://www.facebook.com/reel/${row.videoId}`
                : `https://www.facebook.com/watch/?v=${row.videoId}`;
        }
        const hrefs: string[] = Array.isArray(row.href) ? row.href : [];
        for (const u of hrefs) {
            const c = this.canonicalizeFacebookVideoUrl(u);
            if (c) return c;
        }
        for (const u of hrefs) {
            const cleanPost = this.cleanFacebookPostPermalink(u);
            if (cleanPost) return cleanPost;
        }
        const cleanVideoField = this.cleanFacebookPostPermalink(row.videoUrl);
        if (cleanVideoField) return cleanVideoField;
        const firstValid = hrefs.find((u) =>
            typeof u === 'string' &&
            /^https?:\/\//i.test(u) &&
            !this.isStoredOnLocalDisk(u) &&
            !u.includes('/hashtag/') &&
            !/\/watch\/?(\?|$)/i.test(u)
        );
        if (firstValid) return firstValid;
        return '';
    }

    getPreviewLocalVideo(): string {
        if (!this.preview) return '';
        if (this.preview.videoLocal && this.isLocalMediaUrl(this.preview.videoLocal)) {
            return this.preview.videoLocal;
        }
        if (this.preview.video && this.isLocalMediaUrl(this.preview.video)) {
            return this.preview.video;
        }
        const hrefs: string[] = Array.isArray(this.preview.href) ? this.preview.href : [];
        const localInHref = hrefs.find((u) => this.isStoredOnLocalDisk(u) && /\.mp4(\?|$)/i.test(u));
        if (localInHref) {
            return localInHref;
        }
        return '';
    }

    getPreviewVideoLink(): string {
        if (!this.preview) return '';
        const directCanon =
            this.canonicalizeFacebookVideoUrl(this.preview.videoUrl) ||
            this.canonicalizeFacebookVideoUrl(this.preview.video);
        if (directCanon) return directCanon;

        if (this.preview.videoId && /^\d{6,25}$/.test(String(this.preview.videoId))) {
            return this.preview.isReel
                ? `https://www.facebook.com/reel/${this.preview.videoId}`
                : `https://www.facebook.com/watch/?v=${this.preview.videoId}`;
        }

        const hrefs: string[] = Array.isArray(this.preview.href) ? this.preview.href : [];
        for (const u of hrefs) {
            const c = this.canonicalizeFacebookVideoUrl(u);
            if (c) return c;
        }

        if (this.preview.hasVideo) {
            const cleanVidPermalink = this.cleanFacebookPostPermalink(this.preview.videoUrl);
            if (cleanVidPermalink) return cleanVidPermalink;
            for (const u of hrefs) {
                const cleanPost = this.cleanFacebookPostPermalink(u);
                if (cleanPost) return cleanPost;
            }
        }
        return '';
    }

    openExternalUrl(url: string, event?: Event) {
        if (event) event.preventDefault();
        if (!url) return;
        const bridge = (window as any)?.electronAPI || (window as any)?.electron;
        if (bridge?.launchChromeAppTool) {
            bridge.launchChromeAppTool({ url }).catch(() => {
                window.open(url, '_blank', 'noopener,noreferrer');
            });
        } else {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    }

    async copyVideoLink(url: string) {
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            this.toastr.success('Đã sao chép đường dẫn video.');
        } catch (_) {
            this.toastr.warning('Không thể truy cập clipboard.');
        }
    }

    saveLocalVideoFile(url: string) {
        if (!url) return;
        this.http.get(url, { responseType: 'blob' }).subscribe({
            next: (blob) => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `facebook_video_${Date.now()}.mp4`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                setTimeout(() => URL.revokeObjectURL(link.href), 5000);
            },
            error: () => {
                this.toastr.warning('Không thể lưu tệp video cục bộ.');
            },
        });
    }

    createBlogByImages() {
        this._blogService
            .imgs2blog({
                index: 0,
                name: this.domains[0]['domain'],
                content: this.preview.text,
                domain: this.domains[0]['domain'],
                username: this.user.name,
                categories: this.categories,
                images: this.preview.images,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result: any) => {
                    if (result && result.success && result.data) {
                        this.testCreateBlog = result.data;

                        // lam moi lai giao dien
                        this.cd.markForCheck();
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    checkVideo() {
        return !!(this.getPreviewLocalVideo() || this.getPreviewVideoLink());
    }

    hasPreviewContent(): boolean {
        if (!this.preview) return false;
        return Boolean(
            (this.preview.text && String(this.preview.text).trim().length > 0) ||
            (Array.isArray(this.preview.images) && this.preview.images.length > 0) ||
            this.getPreviewLocalVideo() ||
            this.getPreviewVideoLink()
        );
    }

    getPreviewMediaSummary(): string {
        if (this.getPreviewLocalVideo()) return '1 video cục bộ';
        if (this.getPreviewVideoLink()) return '1 video Facebook';
        const imgCount = Array.isArray(this.preview?.images) ? this.preview.images.length : 0;
        if (imgCount > 0) return `${imgCount} hình ảnh`;
        return 'Nội dung văn bản';
    }

    getPlainPreviewText(raw?: string): string {
        const src = String(raw !== undefined ? raw : (this.preview?.text || ''));
        return src
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;|&#x27;/gi, "'")
            .trim();
    }

    isPreviewImageSelected(img: string): boolean {
        return this.selectedPreviewImages.includes(img);
    }

    getPreviewImageSelectOrder(img: string): number {
        const idx = this.selectedPreviewImages.indexOf(img);
        return idx >= 0 ? idx + 1 : 0;
    }

    toggleSelectPreviewImage(img: string, event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!img) return;
        const idx = this.selectedPreviewImages.indexOf(img);
        if (idx >= 0) {
            this.selectedPreviewImages = this.selectedPreviewImages.filter((u) => u !== img);
        } else {
            this.selectedPreviewImages = [...this.selectedPreviewImages, img];
        }
        this.cd.markForCheck();
    }

    hasPreviewVideo(): boolean {
        return !!(this.getPreviewLocalVideo() || this.getPreviewVideoLink());
    }

    toggleSelectPreviewVideo(event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!this.hasPreviewVideo()) return;
        this.selectedPreviewVideo = !this.selectedPreviewVideo;
        this.cd.markForCheck();
    }

    getSelectedShareMediaCount(): number {
        const videoCount = this.selectedPreviewVideo && this.hasPreviewVideo() ? 1 : 0;
        return this.selectedPreviewImages.length + videoCount;
    }

    getSelectedMediaSummaryLabel(): string {
        const parts: string[] = [];
        const totalImages = Array.isArray(this.preview?.images) ? this.preview.images.length : 0;
        if (this.selectedPreviewVideo && this.hasPreviewVideo()) {
            parts.push('1 video');
        }
        if (this.selectedPreviewImages.length > 0) {
            parts.push(
                totalImages > 0
                    ? `${this.selectedPreviewImages.length}/${totalImages} ảnh`
                    : `${this.selectedPreviewImages.length} ảnh`,
            );
        }
        return parts.length > 0 ? `Đã chọn ${parts.join(' · ')}` : '';
    }

    getShareButtonTooltip(): string {
        const summary = this.getSelectedMediaSummaryLabel();
        if (summary) {
            return `Đăng lên Facebook kèm đúng media đã chọn (${summary.replace(/^Đã chọn\s+/i, '')})`;
        }
        return 'Đăng bài lên Facebook (chọn ảnh/video cụ thể phía trên nếu chỉ muốn đính kèm media đó)';
    }

    selectAllPreviewImages(): void {
        const imgs: string[] = Array.isArray(this.preview?.images) ? this.preview.images : [];
        this.selectedPreviewImages = Array.from(new Set(imgs.filter(Boolean)));
        this.cd.markForCheck();
    }

    clearSelectedPreviewImages(): void {
        this.selectedPreviewImages = [];
        this.selectedPreviewVideo = false;
        this.cd.markForCheck();
    }

    isGeneratedPreviewImage(img: string): boolean {
        return this.generatedPreviewImages.has(img);
    }

    removeGeneratedPreviewImage(img: string, event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!img) return;
        this.generatedPreviewImages.delete(img);
        this.selectedPreviewImages = this.selectedPreviewImages.filter((u) => u !== img);
        const nextImages = Array.isArray(this.preview?.images)
            ? this.preview.images.filter((u: string) => u !== img)
            : [];
        if (Array.isArray(this.preview?.images)) {
            this.preview = {
                ...this.preview,
                images: nextImages,
            };
        }
        if (Array.isArray(this.currentPreviewSourceRow?.images)) {
            this.currentPreviewSourceRow.images = this.currentPreviewSourceRow.images.filter((u: string) => u !== img);
        }
        if (this.lastGeneratedAiImageUrl === img) {
            this.lastGeneratedAiImageUrl = '';
        }
        this.persistPreviewPostToDatabase({
            images: nextImages,
            generatedImages: Array.from(this.generatedPreviewImages).filter((u) => nextImages.includes(u)),
        });
        this.cd.markForCheck();
    }

    openGenerateImageDialog(): void {
        if (this.selectedPreviewImages.length === 0) {
            this.toastr.info('Hãy chọn ít nhất 1 hình ảnh làm ảnh tham chiếu.');
            return;
        }
        this.aiImageGenError = '';
        this.lastGeneratedAiImageUrl = '';
        if (this.generateImageDialogRef) {
            this.generateImageDialogRef.close();
        }
        this.generateImageDialogRef = this._matDialog.open(this.generateImageDialogTemplate, {
            width: '660px',
            maxWidth: '94vw',
            maxHeight: '90vh',
            autoFocus: false,
            panelClass: 'trend-ai-image-dialog-panel',
        });
        this.generateImageDialogRef.afterClosed().subscribe(() => {
            this.generateImageDialogRef = null;
            this.cd.markForCheck();
        });
        this.cd.markForCheck();
    }

    getTotalAiReferenceImageCount(): number {
        return this.selectedPreviewImages.length + this.attachedAiRefImages.length;
    }

    async onAttachAiRefFilesSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement | null;
        const files = input?.files;
        if (!files || files.length === 0) return;

        const maxTotal = 8;
        const remaining = maxTotal - this.getTotalAiReferenceImageCount();
        if (remaining <= 0) {
            this.toastr.warning(`Chỉ hỗ trợ tối đa ${maxTotal} ảnh tham chiếu.`);
            if (input) input.value = '';
            return;
        }

        const picked = Array.from(files).slice(0, remaining);
        if (files.length > remaining) {
            this.toastr.info(`Đã thêm ${remaining} ảnh đầu tiên (tối đa ${maxTotal} ảnh tham chiếu).`);
        }

        for (const file of picked) {
            if (!file.type.startsWith('image/')) continue;
            try {
                const rawDataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || ''));
                    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
                    reader.readAsDataURL(file);
                });

                let finalDataUrl = rawDataUrl;
                let finalMime = file.type || 'image/jpeg';

                try {
                    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                        const el = new Image();
                        el.onload = () => resolve(el);
                        el.onerror = () => reject(new Error('Ảnh không hợp lệ.'));
                        el.src = rawDataUrl;
                    });
                    const maxDim = 1536;
                    let w = img.naturalWidth || img.width;
                    let h = img.naturalHeight || img.height;
                    if (w > maxDim || h > maxDim) {
                        const ratio = Math.min(maxDim / w, maxDim / h);
                        w = Math.max(1, Math.round(w * ratio));
                        h = Math.max(1, Math.round(h * ratio));
                        const canvas = document.createElement('canvas');
                        canvas.width = w;
                        canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            ctx.drawImage(img, 0, 0, w, h);
                            finalDataUrl = canvas.toDataURL('image/jpeg', 0.9);
                            finalMime = 'image/jpeg';
                        }
                    }
                } catch (_) {}

                this.attachedAiRefImages = [
                    ...this.attachedAiRefImages,
                    {
                        id: `ai_ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                        name: file.name || 'reference.png',
                        dataUrl: finalDataUrl,
                        mimeType: finalMime,
                    },
                ];
                this.cd.markForCheck();
            } catch (err: any) {
                this.toastr.warning(`Không thể đọc ảnh "${file.name}": ${err?.message || 'Lỗi không xác định'}`);
            }
        }

        if (input) input.value = '';
        this.cd.markForCheck();
    }

    removeAttachedAiRefImage(id: string, event?: Event): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        this.attachedAiRefImages = this.attachedAiRefImages.filter((item) => item.id !== id);
        this.cd.markForCheck();
    }

    clearDialogAiReferenceImages(): void {
        this.selectedPreviewImages = [];
        this.attachedAiRefImages = [];
        this.cd.markForCheck();
    }

    fillPromptSuggestionFromPost(): void {
        const plain = this.getPlainPreviewText();
        const snippet = plain ? plain.replace(/\s+/g, ' ').slice(0, 220) : '';
        const count = this.getTotalAiReferenceImageCount();
        this.customImagePrompt = snippet
            ? `Tạo một hình ảnh quảng cáo chất lượng cao dựa trên ${count} ảnh tham chiếu đã chọn, giữ đúng sản phẩm/chủ thể chính, bố cục thu hút phù hợp với nội dung: "${snippet}"`
            : `Tạo một hình ảnh mới chuyên nghiệp, sắc nét, ánh sáng đẹp và bố cục thu hút dựa trên ${count} ảnh tham chiếu đã chọn, giữ đúng chủ thể chính.`;
        this.cd.markForCheck();
    }

    private async _loadImageUrlAsInlineData(url: string): Promise<{ mimeType: string; data: string } | null> {
        if (!url || typeof url !== 'string') return null;
        const trimmed = url.trim();

        const dataUriMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
        if (dataUriMatch) {
            return {
                mimeType: dataUriMatch[1].toLowerCase(),
                data: dataUriMatch[2].replace(/\s+/g, ''),
            };
        }

        // Nếu là đường dẫn tệp cục bộ file:// hoặc đường dẫn tuyệt đối trên máy
        const electronApi = (window as any)?.electron;
        if (
            (trimmed.startsWith('file://') || trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed)) &&
            electronApi?.invoke
        ) {
            try {
                const res = await electronApi.invoke('read-file-base64', { filePath: trimmed });
                const rawB64 = typeof res === 'string' ? res : (res?.data || res?.base64 || '');
                if (rawB64) {
                    const m = String(rawB64).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
                    if (m) return { mimeType: m[1].toLowerCase(), data: m[2].replace(/\s+/g, '') };
                    return { mimeType: res?.mimeType || 'image/jpeg', data: String(rawB64).replace(/\s+/g, '') };
                }
            } catch (_) {}
        }

        try {
            const resp = await fetch(trimmed);
            if (!resp.ok) return null;
            const blob = await resp.blob();
            const rawDataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('FileReader error'));
                reader.readAsDataURL(blob);
            });

            // Thu gọn ảnh nếu quá lớn (> 1280px) để truyền nhiều ảnh tham chiếu ổn định, không quá tải payload
            const resized = await this._resizeDataUrlIfNeeded(rawDataUrl, 1280);
            const match = resized.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
            if (match) {
                return { mimeType: match[1].toLowerCase(), data: match[2].replace(/\s+/g, '') };
            }
        } catch (err) {
            console.warn('[Trend AI Image] Không thể đọc ảnh tham chiếu:', trimmed, err);
        }
        return null;
    }

    private _resizeDataUrlIfNeeded(dataUrl: string, maxDim: number): Promise<string> {
        return new Promise((resolve) => {
            try {
                const img = new Image();
                img.onload = () => {
                    const w = img.naturalWidth || img.width;
                    const h = img.naturalHeight || img.height;
                    if (!w || !h || (w <= maxDim && h <= maxDim)) {
                        resolve(dataUrl);
                        return;
                    }
                    const scale = Math.min(maxDim / w, maxDim / h);
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(w * scale));
                    canvas.height = Math.max(1, Math.round(h * scale));
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        resolve(dataUrl);
                        return;
                    }
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL('image/jpeg', 0.9));
                };
                img.onerror = () => resolve(dataUrl);
                img.src = dataUrl;
            } catch (_) {
                resolve(dataUrl);
            }
        });
    }

    private async _extractGeneratedImageFromResponse(response: any): Promise<{ base64: string; mimeType: string } | null> {
        if (!response) return null;

        const parseDataUrl = (str: string): { base64: string; mimeType: string } | null => {
            const m = String(str || '').trim().match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
            if (!m) return null;
            return { mimeType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
        };

        const fetchUrlToBase64 = async (url: string): Promise<{ base64: string; mimeType: string } | null> => {
            try {
                const res = await fetch(url);
                if (!res.ok) return null;
                const blob = await res.blob();
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(String(reader.result || ''));
                    reader.onerror = () => reject(new Error('FileReader error'));
                    reader.readAsDataURL(blob);
                });
                return parseDataUrl(dataUrl);
            } catch (_) {
                return null;
            }
        };

        const readLocalFile = async (rawPath: string): Promise<{ base64: string; mimeType: string } | null> => {
            const electronApi = (window as any)?.electron;
            if (!electronApi?.invoke) return null;
            let filePath = String(rawPath || '').trim().replace(/^['"]|['"]$/g, '');
            if (filePath.startsWith('file://')) {
                try { filePath = decodeURIComponent(filePath.replace(/^file:\/\//i, '')); } catch (_) { filePath = filePath.replace(/^file:\/\//i, ''); }
                if (/^\/[a-zA-Z]:[\\/]/.test(filePath)) filePath = filePath.slice(1);
            }
            if (!filePath) return null;
            try {
                const res = await electronApi.invoke('read-file-base64', { filePath });
                const rawB64 = typeof res === 'string' ? res : (res?.data || res?.base64 || '');
                if (!rawB64) return null;
                const parsed = parseDataUrl(rawB64);
                if (parsed) return parsed;
                const ext = filePath.split('.').pop()?.toLowerCase() || 'png';
                const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : (ext === 'webp' ? 'image/webp' : 'image/png');
                return { base64: String(rawB64).replace(/\s+/g, ''), mimeType };
            } catch (_) {
                return null;
            }
        };

        if (response.image?.base64) {
            const parsed = parseDataUrl(response.image.base64);
            return parsed || { base64: String(response.image.base64), mimeType: response.image.mimeType || 'image/png' };
        }
        if (typeof response.image === 'string' && response.image.length > 50) {
            const parsed = parseDataUrl(response.image);
            return parsed || { base64: response.image, mimeType: 'image/png' };
        }
        if (response.data?.[0]?.b64_json) {
            return { base64: String(response.data[0].b64_json), mimeType: 'image/png' };
        }
        if (response.data?.[0]?.url && /^https?:\/\//i.test(response.data[0].url)) {
            const fetched = await fetchUrlToBase64(response.data[0].url);
            if (fetched) return fetched;
        }

        const parts = response.candidates?.[0]?.content?.parts || response.parts || [];
        if (Array.isArray(parts)) {
            for (const part of parts) {
                if (!part) continue;
                if (part.inlineData?.data) {
                    const parsed = parseDataUrl(part.inlineData.data);
                    if (parsed) return parsed;
                    return {
                        base64: String(part.inlineData.data).replace(/\s+/g, ''),
                        mimeType: part.inlineData.mimeType || 'image/png',
                    };
                }
                if (typeof part.imageUrl === 'string' && part.imageUrl) {
                    const parsed = parseDataUrl(part.imageUrl);
                    if (parsed) return parsed;
                    if (/^https?:\/\//i.test(part.imageUrl)) {
                        const fetched = await fetchUrlToBase64(part.imageUrl);
                        if (fetched) return fetched;
                    } else if (part.imageUrl.startsWith('file://') || part.imageUrl.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(part.imageUrl)) {
                        const localImg = await readLocalFile(part.imageUrl);
                        if (localImg) return localImg;
                    }
                }
                if (typeof part.image === 'string' && part.image.length > 50) {
                    const parsed = parseDataUrl(part.image);
                    return parsed || { base64: part.image, mimeType: 'image/png' };
                }
                if (typeof part.text === 'string' && part.text) {
                    const dataUrlMatch = part.text.match(/data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)/i);
                    if (dataUrlMatch && dataUrlMatch[2]) {
                        return { mimeType: dataUrlMatch[1].toLowerCase(), base64: dataUrlMatch[2] };
                    }
                    const localMatch =
                        part.text.match(/\[LOCAL_IMAGE:\s*(.+?)\]/) ||
                        part.text.match(/!\[[^\]]*\]\((file:\/\/\/?[^)]+|\/[^)]+|[a-zA-Z]:[\\/][^)]+)\)/);
                    if (localMatch && localMatch[1]) {
                        const localImg = await readLocalFile(localMatch[1]);
                        if (localImg) return localImg;
                    }
                }
            }
        }

        if (typeof response.text === 'string' && response.text) {
            const dataUrlMatch = response.text.match(/data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)/i);
            if (dataUrlMatch && dataUrlMatch[2]) {
                return { mimeType: dataUrlMatch[1].toLowerCase(), base64: dataUrlMatch[2] };
            }
            const localMatch =
                response.text.match(/\[LOCAL_IMAGE:\s*(.+?)\]/) ||
                response.text.match(/!\[[^\]]*\]\((file:\/\/\/?[^)]+|\/[^)]+|[a-zA-Z]:[\\/][^)]+)\)/);
            if (localMatch && localMatch[1]) {
                const localImg = await readLocalFile(localMatch[1]);
                if (localImg) return localImg;
            }
        }

        return null;
    }

    async generateImageFromSelected(): Promise<void> {
        if (this.isGeneratingAiImage) return;
        if (this.getTotalAiReferenceImageCount() === 0) {
            this.toastr.warning('Vui lòng chọn hoặc đính kèm ít nhất 1 hình ảnh tham chiếu.');
            return;
        }
        const promptInput = (this.customImagePrompt || '').trim();
        if (!promptInput) {
            this.toastr.warning('Vui lòng nhập prompt mô tả hình ảnh bạn muốn tạo.');
            return;
        }

        const useGoogleFlow = this.isGoogleFlowTrendImage;
        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey || useGoogleFlow;
        if (!hasAi) {
            this.toastr.warning('Dịch vụ AI chưa sẵn sàng. Vui lòng bật AI Agent, bật Google Flow hoặc cấu hình API Key trong Cài đặt.');
            return;
        }

        this.isGeneratingAiImage = true;
        this.aiImageGenError = '';
        this.cd.markForCheck();

        try {
            const refParts: any[] = [];
            const refLabels: string[] = [];
            const combinedRefs: Array<{ url: string; label?: string }> = [
                ...this.selectedPreviewImages.map((url) => ({ url })),
                ...this.attachedAiRefImages.map((att) => ({
                    url: att.dataUrl,
                    label: `tệp đính kèm "${att.name}"`,
                })),
            ].slice(0, 8);

            for (let i = 0; i < combinedRefs.length; i++) {
                const item = combinedRefs[i];
                const inline = await this._loadImageUrlAsInlineData(item.url);
                if (inline) {
                    refParts.push({ inlineData: inline });
                    refLabels.push(
                        item.label
                            ? `- Ảnh tham chiếu ${refParts.length} (${item.label})`
                            : `- Ảnh tham chiếu ${refParts.length}`,
                    );
                }
            }

            if (refParts.length === 0) {
                throw new Error('Không thể đọc dữ liệu từ các hình ảnh tham chiếu. Hãy thử tải ảnh về máy hoặc chọn ảnh khác.');
            }

            const aspectRatio = this.customImageAspectRatio || '1:1';
            const instruction = [
                `Tạo ĐÚNG 1 hình ảnh chất lượng cao dựa trên ${refParts.length} ảnh tham chiếu đính kèm theo yêu cầu tùy chỉnh của người dùng dưới đây.`,
                '',
                'YÊU CẦU TÙY CHỈNH (CUSTOM PROMPT):',
                promptInput,
                '',
                'ẢNH THAM CHIẾU ĐÍNH KÈM:',
                ...refLabels,
                '',
                'QUY TẮC BẮT BUỘC:',
                `- Tỉ lệ khung hình bắt buộc: ${aspectRatio}.`,
                '- Bám sát chính xác đặc điểm chủ thể, nhân vật, sản phẩm, bảng màu, nét vẽ và phong cách từ các ảnh tham chiếu đính kèm (đặc biệt là các tệp ảnh tham chiếu người dùng vừa đính kèm thêm) phù hợp với yêu cầu của người dùng.',
                '- Xuất hình ảnh sắc nét, tự nhiên, không chèn watermark hoặc chữ vô nghĩa.',
            ].join('\n');

            let extracted: { mimeType: string; base64: string } | null = null;

            if (useGoogleFlow) {
                this.toastr.info('Đang gửi yêu cầu tạo ảnh tham chiếu sang Google Flow (Web Tools)...');
                const flowRefs: FlowReferenceImageInput[] = refParts
                    .filter((p: any) => p?.inlineData?.data)
                    .slice(0, 6)
                    .map((p: any, idx: number) => {
                        const raw = String(p.inlineData.data || '').trim();
                        const comma = raw.indexOf(',');
                        return {
                            base64: raw.startsWith('data:') && comma >= 0 ? raw.slice(comma + 1) : raw,
                            mimeType: p.inlineData.mimeType || 'image/png',
                            fileName: `trend_ref_${idx + 1}.png`,
                        };
                    })
                    .filter((r) => !!r.base64);

                const postTitle = String(this.preview?.title || this.preview?.author?.name || 'Trend AI Image').trim();
                const projectKey = `trend_image:${this.preview?._id || this.preview?.id || 'general'}`;
                const flowRes = await this._googleFlowService.generateImage({
                    prompt: promptInput,
                    aspectRatio: aspectRatio as any,
                    referenceImages: flowRefs,
                    projectKey,
                    projectName: `AI Type - ${postTitle}`,
                    onStatus: (msg) => {
                        console.log('[Trend Google Flow Image]:', msg);
                    },
                });

                if (!flowRes || !flowRes.base64) {
                    throw new Error('Google Flow không trả về dữ liệu ảnh hợp lệ.');
                }
                extracted = {
                    mimeType: flowRes.mimeType || 'image/png',
                    base64: flowRes.base64,
                };
            } else {
                const imgRes = await this._genaiService.generateContent({
                    model: 'gemini-3.1-flash-image-preview',
                    contents: [
                        {
                            role: 'user',
                            parts: [{ text: instruction }, ...refParts],
                        },
                    ],
                    config: {
                        aspectRatio,
                        responseModalities: ['IMAGE'],
                        imageConfig: {
                            aspectRatio,
                            imageSize: '1K',
                        },
                    } as any,
                });

                extracted = await this._extractGeneratedImageFromResponse(imgRes);
                if (!extracted || !extracted.base64) {
                    throw new Error('AI không trả về dữ liệu hình ảnh hợp lệ. Hãy kiểm tra lại cấu hình Model tạo ảnh trong Cài đặt.');
                }
            }

            const ext =
                extracted.mimeType.includes('jpeg') || extracted.mimeType.includes('jpg')
                    ? 'jpg'
                    : (extracted.mimeType.includes('webp') ? 'webp' : 'png');
            const fileName = `fb_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
            let finalUrl = `data:${extracted.mimeType};base64,${extracted.base64}`;

            let savedToLocalDisk = false;
            const electronApi = (window as any)?.electron;
            if (electronApi?.invoke) {
                try {
                    const saveRes = await electronApi.invoke('save-base64', {
                        base64: extracted.base64,
                        fileName,
                        customDataSubDir: 'facebook',
                    });
                    if (saveRes?.success && saveRes?.fileName) {
                        finalUrl = `http://localhost:${this.localMediaPort}/data/facebook/${saveRes.fileName}`;
                        savedToLocalDisk = true;
                    }
                } catch (saveErr) {
                    console.warn('[Trend AI Image] Không thể lưu ảnh AI xuống đĩa cục bộ:', saveErr);
                }
            }

            const currentImages: string[] = Array.isArray(this.preview?.images) ? this.preview.images : [];
            const nextImages = [finalUrl, ...currentImages];
            this.preview = {
                ...this.preview,
                images: nextImages,
            };
            if (this.currentPreviewSourceRow) {
                this.currentPreviewSourceRow.images = nextImages;
            }
            this.generatedPreviewImages.add(finalUrl);
            this.lastGeneratedAiImageUrl = finalUrl;

            // Chỉ lưu đường dẫn ảnh cục bộ vào database (tuyệt đối không lưu dữ liệu base64)
            if (savedToLocalDisk) {
                this.persistPreviewPostToDatabase({
                    images: nextImages,
                    generatedImages: Array.from(this.generatedPreviewImages).filter((u) => nextImages.includes(u)),
                });
            }

            this.toastr.success(
                savedToLocalDisk
                    ? `Đã tạo ảnh AI mới từ ${refParts.length} ảnh đã chọn, lưu cục bộ và cập nhật vào bài viết.`
                    : `Đã tạo ảnh AI mới từ ${refParts.length} ảnh đã chọn (hiển thị tạm trên trình duyệt).`,
            );
        } catch (err: any) {
            console.error('[Trend AI Image] Lỗi tạo ảnh từ các ảnh đã chọn:', err);
            this.aiImageGenError = err?.message || String(err || 'Không thể tạo hình ảnh bằng AI.');
            this.toastr.error('Lỗi tạo ảnh AI: ' + this.aiImageGenError);
        } finally {
            this.isGeneratingAiImage = false;
            this.cd.markForCheck();
        }
    }

    restoreOriginalPreviewText(): void {
        if (!this.isPreviewRewritten && !this.originalPreviewText) return;
        const restoredText = this.originalPreviewText || '';
        this.preview = {
            ...this.preview,
            text: restoredText,
        };
        this.isPreviewRewritten = false;
        const targetRow = this.currentPreviewSourceRow || this.preview;
        if (targetRow) {
            const key = this.getPostRowKey(targetRow);
            if (key && this.rewrittenPostsMap[key]) {
                delete this.rewrittenPostsMap[key];
                this.saveRewrittenPostsMap();
            }
        }
        this.persistPreviewPostToDatabase({
            text: restoredText,
            originalText: null,
            isAiRewritten: false,
        });
        this.cd.markForCheck();
    }

    loadWritingStyles(): void {
        const cached = this._multiAccountService.getItem('styles');
        this.writingStyles = Array.isArray(cached) ? cached.filter((s: any) => s && s.name) : [];

        const savedStyleName = this._multiAccountService.getItem('trend_rewrite_selected_style');
        if (typeof savedStyleName === 'string' && savedStyleName.trim()) {
            const matched = this.writingStyles.find((s: any) => s.name === savedStyleName);
            this.selectedRewriteStyle = matched || null;
        } else if (this.selectedRewriteStyle?.name) {
            const matched = this.writingStyles.find((s: any) => s.name === this.selectedRewriteStyle.name);
            this.selectedRewriteStyle = matched || null;
        } else {
            this.selectedRewriteStyle = null;
        }
    }

    onRewriteStyleChange(style: any): void {
        this.selectedRewriteStyle = style || null;
        this._multiAccountService.setItem('trend_rewrite_selected_style', style?.name || '');
        this.aiRewriteError = '';
        this.cd.markForCheck();
    }

    openWritingStyleSettings(): void {
        if (this.rewriteDialogRef) {
            this.rewriteDialogRef.close();
        }
        this._router.navigate(['/settings'], { queryParams: { tab: 'style' } });
    }

    private async _loadVideoAsInlineData(
        url: string,
        maxBytes: number = 12 * 1024 * 1024,
    ): Promise<{ mimeType: string; data: string } | null> {
        if (!url || typeof url !== 'string') return null;
        const trimmed = url.trim();
        try {
            const resp = await fetch(trimmed);
            if (!resp.ok) return null;
            const blob = await resp.blob();
            if (!blob || blob.size === 0 || blob.size > maxBytes) {
                return null;
            }
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('FileReader error'));
                reader.readAsDataURL(blob);
            });
            const m = dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/i);
            if (!m) return null;
            const mime = (m[1] || 'video/mp4').toLowerCase();
            return {
                mimeType: mime.startsWith('video/') ? mime : 'video/mp4',
                data: m[2].replace(/\s+/g, ''),
            };
        } catch (err) {
            console.warn('[Trend Rewrite] Không thể đọc video trực tiếp:', trimmed, err);
            return null;
        }
    }

    private _extractVideoKeyframes(
        videoUrl: string,
        maxFrames: number = 4,
    ): Promise<Array<{ mimeType: string; data: string }>> {
        return new Promise((resolve) => {
            if (!videoUrl || typeof document === 'undefined') {
                resolve([]);
                return;
            }
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.crossOrigin = 'anonymous';
            video.preload = 'auto';

            let settled = false;
            const finish = (frames: Array<{ mimeType: string; data: string }>) => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                try {
                    video.pause();
                    video.removeAttribute('src');
                    video.load();
                } catch (_) {}
                resolve(frames);
            };

            const timeoutId = setTimeout(() => finish([]), 12000);

            video.onerror = () => finish([]);
            video.onloadedmetadata = async () => {
                try {
                    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
                    const vw = video.videoWidth || 640;
                    const vh = video.videoHeight || 640;
                    const maxDim = 960;
                    const scale = Math.min(1, maxDim / Math.max(vw, vh));
                    const cw = Math.max(1, Math.round(vw * scale));
                    const ch = Math.max(1, Math.round(vh * scale));

                    const ratios =
                        duration > 1.5
                            ? [0.06, 0.32, 0.62, 0.88].slice(0, maxFrames)
                            : [0];

                    const canvas = document.createElement('canvas');
                    canvas.width = cw;
                    canvas.height = ch;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        finish([]);
                        return;
                    }

                    const frames: Array<{ mimeType: string; data: string }> = [];
                    for (const ratio of ratios) {
                        const targetTime = duration > 0 ? Math.min(Math.max(0, duration * ratio), Math.max(0, duration - 0.1)) : 0;
                        await new Promise<void>((resSeek) => {
                            let seekDone = false;
                            const seekTimer = setTimeout(() => {
                                if (!seekDone) {
                                    seekDone = true;
                                    resSeek();
                                }
                            }, 2500);
                            video.onseeked = () => {
                                if (!seekDone) {
                                    seekDone = true;
                                    clearTimeout(seekTimer);
                                    resSeek();
                                }
                            };
                            try {
                                video.currentTime = targetTime;
                            } catch (_) {
                                clearTimeout(seekTimer);
                                resSeek();
                            }
                        });
                        try {
                            ctx.drawImage(video, 0, 0, cw, ch);
                            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                            const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
                            if (m && m[2]) {
                                frames.push({
                                    mimeType: m[1].toLowerCase(),
                                    data: m[2].replace(/\s+/g, ''),
                                });
                            }
                        } catch (_) {}
                    }
                    finish(frames);
                } catch (_) {
                    finish([]);
                }
            };

            video.src = videoUrl;
            try {
                video.load();
            } catch (_) {
                finish([]);
            }
        });
    }

    getRewritePreviewImages(): string[] {
        const allImgs: string[] = Array.isArray(this.preview?.images)
            ? this.preview.images.filter((u: any) => typeof u === 'string' && u.trim() !== '')
            : [];
        if (this.selectedPreviewImages.length === 0) {
            return Array.from(new Set(allImgs));
        }
        const selectedSet = new Set(this.selectedPreviewImages);
        const prioritized = [
            ...this.selectedPreviewImages.filter((u) => allImgs.includes(u)),
            ...allImgs.filter((u) => !selectedSet.has(u)),
        ];
        return Array.from(new Set(prioritized));
    }

    hasRewriteAttachableMedia(): boolean {
        return (
            this.getRewritePreviewImages().length > 0 ||
            !!this.getPreviewLocalVideo() ||
            !!this.getPreviewVideoLink() ||
            !!this.preview?.videoPoster
        );
    }

    getRewriteAttachmentSummary(): string {
        const parts: string[] = [];
        const imgCount = Math.min(this.getRewritePreviewImages().length, 6);
        const hasLocalVideo = !!this.getPreviewLocalVideo();
        const hasVideoLink = !hasLocalVideo && (!!this.getPreviewVideoLink() || !!this.preview?.videoPoster);
        if (imgCount > 0) parts.push(`${imgCount} ảnh`);
        if (hasLocalVideo) parts.push('1 video');
        else if (hasVideoLink) parts.push('1 ảnh bìa video');
        return parts.join(' · ') || 'Không có tệp';
    }

    private async _buildRewriteMediaAttachments(): Promise<{
        parts: any[];
        imageCount: number;
        videoAttached: boolean;
        videoFrameCount: number;
    }> {
        if (!this.includeMediaInRewrite) {
            return { parts: [], imageCount: 0, videoAttached: false, videoFrameCount: 0 };
        }

        const parts: any[] = [];
        let imageCount = 0;
        let videoAttached = false;
        let videoFrameCount = 0;

        // 1. Đính kèm tối đa 6 hình ảnh của bài viết
        const imgUrls = this.getRewritePreviewImages().slice(0, 6);
        for (let i = 0; i < imgUrls.length; i++) {
            const inline = await this._loadImageUrlAsInlineData(imgUrls[i]);
            if (inline) {
                const ext = inline.mimeType.includes('png') ? 'png' : (inline.mimeType.includes('webp') ? 'webp' : 'jpg');
                parts.push({
                    inlineData: inline,
                    fileName: `post_image_${i + 1}.${ext}`,
                });
                imageCount++;
            }
        }

        // 2. Đính kèm video (nếu có video cục bộ):
        // - AI Agent cục bộ / Google Gemini API: đính kèm thẳng tệp video MP4 (nếu <= 12MB); nếu lớn hơn thì trích 4 khung hình.
        // - AI Proxy (OpenAI/Anthropic proxy không nhận raw video/mp4): tự trích 4 khung hình đại diện từ video làm ảnh tham chiếu.
        const localVideo = this.getPreviewLocalVideo();
        if (localVideo) {
            const supportsDirectVideo =
                this._genaiService.isAiAgentEnabled() || !this._genaiService.isUModelverseEnabled();
            if (supportsDirectVideo) {
                const vidInline = await this._loadVideoAsInlineData(localVideo, 12 * 1024 * 1024);
                if (vidInline) {
                    parts.push({
                        inlineData: vidInline,
                        fileName: 'post_video.mp4',
                    });
                    videoAttached = true;
                }
            }
            if (!videoAttached) {
                const frames = await this._extractVideoKeyframes(localVideo, 4);
                for (let fIdx = 0; fIdx < frames.length; fIdx++) {
                    parts.push({
                        inlineData: frames[fIdx],
                        fileName: `video_frame_${fIdx + 1}.jpg`,
                    });
                    videoFrameCount++;
                }
            }
        }

        // 3. Nếu chưa có ảnh/khung hình từ video nhưng có ảnh bìa video (videoPoster) -> đính kèm ảnh bìa
        if (!videoAttached && videoFrameCount === 0 && this.preview?.videoPoster) {
            const posterUrl = this.normalizeLocalMediaUrl(this.preview.videoPoster);
            if (posterUrl && !imgUrls.includes(posterUrl)) {
                const posterInline = await this._loadImageUrlAsInlineData(posterUrl);
                if (posterInline) {
                    parts.push({
                        inlineData: posterInline,
                        fileName: 'video_poster.jpg',
                    });
                    videoFrameCount++;
                }
            }
        }

        return { parts, imageCount, videoAttached, videoFrameCount };
    }

    openRewriteDialog(): void {
        const sourceText = this.getPlainPreviewText(this.originalPreviewText || this.preview?.text || '');
        if (!sourceText && !this.hasRewriteAttachableMedia()) {
            this.toastr.info('Bài viết không có nội dung văn bản, hình ảnh hay video để viết lại.');
            return;
        }
        this.loadWritingStyles();
        this.aiRewriteError = '';
        if (this.rewriteDialogRef) {
            this.rewriteDialogRef.close();
        }
        this.rewriteDialogRef = this._matDialog.open(this.rewriteAiDialogTemplate, {
            width: '620px',
            maxWidth: '94vw',
            maxHeight: '90vh',
            autoFocus: false,
            panelClass: 'trend-ai-image-dialog-panel',
        });
        this.rewriteDialogRef.afterClosed().subscribe(() => {
            this.rewriteDialogRef = null;
            this.cd.markForCheck();
        });
        this.cd.markForCheck();
    }

    applyRewritePreset(presetPrompt: string): void {
        this.customRewritePrompt = presetPrompt;
        this.aiRewriteError = '';
        this.cd.markForCheck();
    }

    async rewritePreviewWithAI(silent: boolean = false, customPrompt?: string): Promise<string> {
        const sourceText = this.getPlainPreviewText(this.originalPreviewText || this.preview?.text || '');
        const hasMedia = this.hasRewriteAttachableMedia();
        if (!sourceText && !hasMedia) {
            if (!silent) {
                this.toastr.info('Bài viết không có nội dung văn bản, hình ảnh hay video để viết lại.');
            }
            return '';
        }

        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (!hasAi) {
            const msg = 'Dịch vụ AI chưa sẵn sàng. Vui lòng bật AI Agent hoặc cấu hình API Key trong Cài đặt.';
            this.aiRewriteError = msg;
            if (!silent) {
                this.toastr.warning(msg);
            } else {
                this.toastr.info('AI chưa được cấu hình, giữ nguyên nội dung gốc để chia sẻ.');
            }
            this.cd.markForCheck();
            return sourceText;
        }

        const effectiveCustomPrompt = (
            customPrompt !== undefined ? customPrompt : this.customRewritePrompt || ''
        ).trim();
        const activeStyle = this.selectedRewriteStyle && this.selectedRewriteStyle.name
            ? this.selectedRewriteStyle
            : null;
        const hasGuidance = !!effectiveCustomPrompt || !!activeStyle;

        this.isRewritingPreview = true;
        this.aiRewriteError = '';
        this.cd.markForCheck();

        try {
            const mediaBundle = await this._buildRewriteMediaAttachments();
            const hasAttachedMedia = mediaBundle.parts.length > 0;
            const mediaNotes: string[] = [];
            if (mediaBundle.imageCount > 0) {
                mediaNotes.push(`${mediaBundle.imageCount} hình ảnh gốc của bài viết`);
            }
            if (mediaBundle.videoAttached) {
                mediaNotes.push('1 tệp video gốc của bài viết');
            } else if (mediaBundle.videoFrameCount > 0) {
                mediaNotes.push(`${mediaBundle.videoFrameCount} khung hình trích xuất từ video của bài viết`);
            }

            const promptLines = [
                'Bạn là chuyên gia viết nội dung mạng xã hội Facebook.',
                hasGuidance
                    ? 'Hãy viết lại bài đăng dưới đây theo đúng phong cách viết và yêu cầu tùy chỉnh của người dùng, giữ đúng ý chính cần thiết nhưng diễn đạt mới mẻ (không sao chép nguyên văn).'
                    : 'Hãy viết lại bài đăng dưới đây theo văn phong tự nhiên, thu hút, giữ đúng ý chính nhưng diễn đạt mới mẻ (không sao chép nguyên văn).',
            ];

            if (hasAttachedMedia) {
                promptLines.push(
                    '',
                    `Tệp tham chiếu đính kèm (${mediaNotes.join(' và ')}):`,
                    '- Hãy quan sát thật kỹ toàn bộ hình ảnh và/hoặc video/khung hình đính kèm (bao gồm cả văn bản, ảnh chụp màn hình, hội thoại, nhân vật, sản phẩm, biểu cảm và bối cảnh trong media).',
                    '- Kết hợp thông tin nhìn thấy trong hình ảnh/video với nội dung gốc để hiểu đúng câu chuyện thực tế và viết bài chính xác, sát ngữ cảnh, không bịa sai chi tiết.',
                );
            }

            if (activeStyle) {
                const styleDesc = String(activeStyle.desc || '').trim();
                promptLines.push(
                    '',
                    `Phong cách viết cá nhân bắt buộc phải tuân thủ (${activeStyle.name}):`,
                    styleDesc || activeStyle.name,
                );
            }

            if (effectiveCustomPrompt) {
                promptLines.push('', 'Yêu cầu tùy chỉnh bổ sung bắt buộc phải tuân theo:', effectiveCustomPrompt);
            }

            promptLines.push(
                '',
                'Quy tắc bắt buộc:',
                '- Dùng đúng ngôn ngữ phù hợp với yêu cầu (mặc định giữ ngôn ngữ của bài gốc, tiếng Việt có dấu chuẩn nếu viết tiếng Việt).',
                '- Không dùng ký tự Markdown như **, ##, ``` và không thêm lời mở đầu kiểu "Dưới đây là...".',
                hasGuidance
                    ? '- Ưu tiên tuân thủ đúng giọng văn, phong cách cá nhân, độ dài, bố cục và hashtag theo chỉ dẫn ở trên.'
                    : '- Trình bày ngắn gọn, rõ đoạn, có thể kèm 2-4 hashtag phù hợp ở cuối.',
                '- Chỉ trả về duy nhất nội dung bài viết sẵn sàng đăng Facebook.',
                '',
                'Nội dung gốc:',
                sourceText || '(Bài viết gốc không có chữ — hãy viết nội dung hoàn chỉnh dựa trên hình ảnh/video đính kèm.)',
            );

            const prompt = promptLines.join('\n');
            const contentParts: any[] = [{ text: prompt }, ...mediaBundle.parts];

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: contentParts }],
            });

            const rawOut = String(response?.text || '').trim();
            const cleaned = rawOut
                .replace(/^```[\w-]*\s*/i, '')
                .replace(/\s*```$/, '')
                .replace(/^["“]+|["”]+$/g, '')
                .trim();

            if (cleaned) {
                this.preview = {
                    ...this.preview,
                    text: cleaned,
                };
                this.isPreviewRewritten = true;
                this.aiRewriteError = '';
                const targetRow = this.currentPreviewSourceRow || this.preview;
                if (targetRow) {
                    const key = this.getPostRowKey(targetRow);
                    if (key) {
                        this.rewrittenPostsMap[key] = cleaned;
                        this.saveRewrittenPostsMap();
                    }
                }
                this.persistPreviewPostToDatabase({
                    text: cleaned,
                    originalText: this.originalPreviewText || sourceText,
                    isAiRewritten: true,
                    onPersisted: (persistedRow: any) => {
                        // Sau khi biết _id thật, ghi thêm khóa DB vào map để highlight sống sót qua F5
                        const idKey = persistedRow && this.getPostRowKey(persistedRow);
                        const idKeyNorm = String(idKey || '').trim();
                        if (idKeyNorm && this.rewrittenPostsMap[idKeyNorm] !== cleaned) {
                            this.rewrittenPostsMap[idKeyNorm] = cleaned;
                            this.saveRewrittenPostsMap();
                        }
                    },
                });
                if (this.rewriteDialogRef) {
                    this.rewriteDialogRef.close();
                }
                if (!silent) {
                    this.toastr.success('Đã viết lại nội dung bài đăng bằng AI.');
                }
                return cleaned;
            }
            this.aiRewriteError = 'AI chưa trả về nội dung viết lại. Vui lòng thử lại.';
            if (!silent) {
                this.toastr.warning('AI chưa trả về nội dung viết lại, giữ nguyên bản gốc.');
            }
            return sourceText;
        } catch (err: any) {
            console.error('[Trend] Lỗi viết lại bằng AI:', err);
            this.aiRewriteError = err?.message || String(err || 'Không thể viết lại bằng AI.');
            if (!silent) {
                this.toastr.warning('Không thể viết lại bằng AI: ' + this.aiRewriteError);
            }
            return sourceText;
        } finally {
            this.isRewritingPreview = false;
            this.cd.markForCheck();
        }
    }

    async rewriteAndShareFacebook(): Promise<void> {
        if (this.isSharingFacebook || !this.hasPreviewContent()) return;

        this.isSharingFacebook = true;
        this.shareStatusText = 'Đang chuẩn bị...';
        this.cd.markForCheck();

        try {
            // 1. Lấy nguyên nội dung hiện có trên preview để share thẳng lên Facebook
            const caption = this.getPlainPreviewText();

            if (caption) {
                try {
                    await navigator.clipboard.writeText(caption);
                } catch (_) {}
            }

            // 2. Mở Facebook trên Web Tools
            this.shareStatusText = 'Đang mở Facebook & tải lên...';
            this.cd.markForCheck();
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        name: 'Facebook',
                        url: 'https://www.facebook.com/',
                    },
                }),
            );

            // 3. Gọi Electron tự động mở khung tạo bài viết, upload ảnh/video local và dán caption
            const electronApi = (window as any)?.electron;
            const invokeShare = electronApi?.shareToFacebookWebview
                ? (payload: any) => electronApi.shareToFacebookWebview(payload)
                : (electronApi?.invoke ? (payload: any) => electronApi.invoke('share-to-facebook-webview', payload) : null);

            if (!invokeShare) {
                this.toastr.info('Đã mở Facebook và sao chép sẵn nội dung vào clipboard.');
                return;
            }

            const hasVideo = this.hasPreviewVideo();
            const hasSelectedVideo = this.selectedPreviewVideo && hasVideo;
            const validSelectedImages = this.selectedPreviewImages.filter(
                (u) => typeof u === 'string' && u.trim() !== '',
            );
            const hasExplicitMediaSelection = hasSelectedVideo || validSelectedImages.length > 0;
            const shareImages = hasExplicitMediaSelection
                ? validSelectedImages
                : (Array.isArray(this.preview?.images) ? this.preview.images : []);
            const includeVideo = hasExplicitMediaSelection ? hasSelectedVideo : hasVideo;

            const res = await invokeShare({
                caption,
                images: shareImages,
                videoLocal: includeVideo ? (this.getPreviewLocalVideo() || '') : '',
                videoUrl: includeVideo ? (this.getPreviewVideoLink() || '') : '',
                videoId: includeVideo ? (this.preview?.videoId || '') : '',
                hasExplicitMediaSelection,
            });

            if (res && res.success) {
                const mediaNote =
                    res.uploadedCount > 0
                        ? res.mediaKind === 'mixed'
                            ? `đã tải lên ${res.videoCount || 1} video và ${res.imageCount || Math.max(1, res.uploadedCount - 1)} hình ảnh đã chọn`
                            : res.mediaKind === 'video'
                              ? 'đã tải lên 1 video MP4'
                              : `đã tải lên ${res.uploadedCount} hình ảnh`
                        : 'không có tệp media đính kèm';
                const captionNote = caption
                    ? (res.pastedCaption ? ' và đã điền sẵn nội dung' : ' (đã copy sẵn nội dung vào clipboard)')
                    : '';
                this.toastr.success(`Đã mở Facebook, ${mediaNote}${captionNote}. Hãy kiểm tra rồi bấm Đăng!`);
            } else if (res && res.needLogin) {
                this.toastr.warning(res.error);
            } else {
                this.toastr.warning(res?.error || 'Đã mở Facebook và sao chép sẵn nội dung vào clipboard.');
            }
        } catch (err: any) {
            this.toastr.warning('Lỗi khi chia sẻ lên Facebook: ' + (err?.message || err));
        } finally {
            this.isSharingFacebook = false;
            this.shareStatusText = '';
            this.cd.markForCheck();
        }
    }

    downloadVideo(url: string) {
        if (!url) return;
        if (this.isLocalMediaUrl(url)) {
            this.saveLocalVideoFile(url);
            return;
        }
        const electronApi = (window as any)?.electron;
        if (electronApi && (electronApi.downloadFacebookVideoLocal || electronApi.invoke)) {
            if (/facebook\.com|fb\.watch/i.test(url)) {
                this.syncPreviewVideoToLocal(url, this.currentPreviewSourceRow || this.preview, true);
                return;
            }
            const settings = getSettings() || {};
            this.toastr.info('Đang tải video về máy...');
            electronApi
                .invoke('download-video', {
                    urls: [url],
                    customCookies: settings.customCookies || '',
                    source: 'trend',
                    quality: 'hd',
                    mode: 'sequential',
                })
                .then((result: any) => {
                    if (result && result.success) {
                        this.toastr.success('Tải video về thành công!');
                    } else {
                        this.toastr.warning('Tải video thất bại: ' + (result?.error || 'Không thể tải từ đường dẫn này.'));
                    }
                })
                .catch((err: any) => {
                    this.toastr.warning('Tải video thất bại: ' + (err?.message || err));
                });
            return;
        }

        this._youtubeService
            .download({
                URLS: url,
                quanlity: this.quanlity,
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (results) => {
                    if (results && results.success) {
                        this.toastr.success('Tải video về thành công!');
                    } else {
                        this.toastr.warning('Tải video thất bại.');
                    }
                },
                error: (e: any) => {
                    this.toastr.warning('Tải video thất bại.');
                },
                complete: () => { },
            });
    }

    downloadImage(url: string, event?: Event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        this.http.get(url, { responseType: 'blob' }).subscribe(
            (blob) => {
                // Create a link element
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `${uuid.v4()}`; // Set the download filename

                // Append link to the body, click it, and then remove it
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            },
            (error) => {
                console.error('Error downloading the image: ', error);
            },
        );
    }

    autoPost() {
        this.alert({
            title: 'Phần mềm tự động tạo bài viết',
            message: `Hệ thống tìm thấy ${this.totalElements} post(s) có thể tạo bài viết trên website ${this.sitemapForm.controls['domain1'].value['domain']}.`,
            confirm: 'Bắt đầu ngay',
            cb: () => {
                localStorage.removeItem('auto_create_content_the_last_id');
                this.sharedService.trigger(
                    this.sitemapForm.value,
                    this.totalElements,
                    this.categories,
                ); // kích hoạt sự kiện
            },
        });
    }

    /**
     * Constructor
     */
    constructor(
        private http: HttpClient,
        private _crawlService: CrawlService,
        private _activatedRoute: ActivatedRoute,
        private _formBuilder: UntypedFormBuilder,
        private toastr: ToastrService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _youtubeService: YoutubeService,
        private _wordpressService: WordpressService,
        private sharedService: SharedService,
        private _blogService: BlogService,
        private _h: HelperService,
        private cd: ChangeDetectorRef,
        private _domainService: DomainService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private _router: Router,
        private titleService: Title,
        private _genaiService: GenaiService,
        private _matDialog: MatDialog,
        private _multiAccountService: MultiAccountService,
        private _googleFlowService: GoogleFlowWebToolsService
    ) {
        this.titleService.setTitle(
            `lấy post từ nhóm facebook | ai.type - công cụ tạo content`,
        );

        this.sitemapForm = this._formBuilder.group({
            collection: [null, Validators.required], // chọn collection
            domain: ['', Validators.required], // link chọn để quét bài
            domain1: [null, Validators.required], // đối tượng domain để post bài lên
            domain2: ['', Validators.required], // domain tham chiếu
            titledomain2: ['', Validators.required], // title tham chiếu
            autocreatenode: [true, Validators.required],
            publish: [false, Validators.required],
            createmore100nodes: [false, Validators.required],
            createthumbnail: [false, Validators.required],
            createvideo: [false, Validators.required],
            autopost: [false, Validators.required],
            length: [3, Validators.required],
            filterQuery: [''],
        });

        // Khi người dùng xoá trống ô Link* -> tự động bỏ lọc để hiện tất cả bài viết
        this.sitemapForm.controls['domain'].valueChanges
            .pipe(distinctUntilChanged(), takeUntil(this._unsubscribeAll))
            .subscribe((val: any) => {
                const cleaned = String(val || '').trim();
                if (!cleaned && this.activeFilterLink) {
                    this.clearLinkFilter(false);
                }
            });

        // lấy secretKey và searchAPIKey
        this.settings = getSettings();
        if (this.settings) {
            this.secretKey = this.settings.secretKey
                ? this.settings.secretKey.split(';')
                : undefined;
            this.searchAPIKey = this.settings.searchAPIKey
                ? this.settings.searchAPIKey.split(';')
                : undefined;
        }

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        // Khởi tạo trạng thái tìm kiếm/lọc từ queryParams trước khi user$ kích hoạt nạp dữ liệu
        const initialQp = this._activatedRoute.snapshot?.queryParams;
        this.queryParams = initialQp || {};
        this._lastAppliedQueryKey = this._buildQueryKey(initialQp);
        this._applyRouteQueryParams(initialQp, false);

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;

                if (user && !this._userService.canAccessDataCollection(user)) {
                    this.toastr.error('Chỉ tài khoản thuộc nhóm "nhóm-thu-thập-dữ-liệu" mới được phép sử dụng tính năng Xu hướng.');
                    this._router.navigate(['/tools']);
                    return;
                }

                // nạp danh sách bài viết đã được AI viết lại để highlight
                void this.loadRewrittenPostsMap();

                // Nếu mở từ tìm kiếm theo từ khóa -> nạp ngay danh sách bài khớp từ khóa trên toàn bộ Xu hướng
                if (this.isGlobalKeywordSearch && this.keyword) {
                    this.resetTable(true);
                }

                // lấy domain
                this.getDomains();

                // lấy bộ sưu tập
                this.linkCollections();


            });

        // sau khi đã vào đây rồi thì ko còn thông báo nữa
        localStorage.removeItem('auto_create_content_the_last_id');

        // Nhận phản hồi, theo dõi hoạt động từ main process
        if ((window as any).electron) { this.unsubscribeRes = (window as any).electron.onToolsResponse(
            (data: { action: string; success: any; posts?: any; error?: string; skippedByFilter?: number; skippedDuplicates?: number; filterQuery?: string }) => {
                if (
                    (data.action === 'facebook-crawl-stream' ||
                        data.action === 'netflix-crawl-stream') &&
                    data.success
                ) {
                    if (data && data.posts && data.posts.length > 0) {
                        console.log('Realtime post:', data.posts[0]);
                        const fallbackSource =
                            this.currentCrawlSourceUrl ||
                            String(this.sitemapForm.controls['domain'].value || '').trim();
                        const enrichedPosts = data.posts.map((p: any) => ({
                            ...p,
                            sourceUrl: p.sourceUrl || p.source_url || fallbackSource,
                            source_url: p.source_url || p.sourceUrl || fallbackSource,
                        }));
                        const visiblePosts = this.activeFilterLink
                            ? enrichedPosts.filter((p: any) =>
                                  this.matchesSelectedLink(p, this.activeFilterLink),
                              )
                            : enrichedPosts;

                        // Cập nhật bảng (loại bỏ bản cũ trùng khóa để không bao giờ duplicate trên UI)
                        if (visiblePosts.length > 0) {
                            const incomingKeys = new Set(
                                visiblePosts
                                    .map((p: any) => this.getCanonicalPostDedupKey(p))
                                    .filter(Boolean),
                            );
                            const filteredExistingRows = (this.rows || []).filter((r: any) => {
                                if (!r || r.isHeader) return true;
                                const k = this.getCanonicalPostDedupKey(r);
                                return !k || !incomingKeys.has(k);
                            });
                            const filteredExistingSelected = (this.selected || []).filter((r: any) => {
                                if (!r || r.isHeader) return true;
                                const k = this.getCanonicalPostDedupKey(r);
                                return !k || !incomingKeys.has(k);
                            });

                            this.rows = [...visiblePosts, ...filteredExistingRows];
                            this.selected = [...visiblePosts, ...filteredExistingSelected];

                            this.totalElements = this.rows.length;
                            this.totalDisplayCount = this.rows.filter(
                                (row) => !row.isHeader,
                            ).length;
                        }

                        // Tự động lưu
                        this.storePost([...enrichedPosts]);

                        this.cd.markForCheck();
                    }
                }
                else if (
                    data.action === 'facebook-crawl' ||
                    data.action === 'netflix-crawl'
                ) {
                    if (!this._crawlQueueActive) {
                        this.loading = false;
                    }
                    const sourceLabel =
                        data.action === 'netflix-crawl' ? 'Netflix' : 'Facebook';
                    if (data.success) {
                        const count = Array.isArray(data.posts) ? data.posts.length : 0;
                        const skipped = Number(data.skippedByFilter || 0);
                        const skippedDup = Number(data.skippedDuplicates || 0);
                        const notes: string[] = [];
                        if (skippedDup > 0) notes.push(`bỏ qua ${skippedDup} mục đã có`);
                        if (data.filterQuery && skipped > 0) notes.push(`lọc bỏ ${skipped} mục không khớp`);
                        const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
                        if (data.filterQuery) {
                            this.toastr.success(
                                `Hoàn tất quét ${sourceLabel}! Đã lấy ${count} mục khớp bộ lọc "${data.filterQuery}"${suffix}.`
                            );
                        } else {
                            this.toastr.success(`Hoàn tất quét ${sourceLabel}! Đã lấy ${count} bài viết mới${suffix}.`);
                        }
                    } else {
                        this.toastr.error(data.error || `Không thể quét dữ liệu ${sourceLabel}.`);
                    }
                    this._crawlWaiter?.();
                    this.cd.markForCheck();
                }
            },
        ); }

        // Nhận phản hồi log từ main process (KHÔNG tắt loading khi mới nhận log tiến độ)
        if ((window as any).electron) { this.unsubscribeLog = (window as any).electron.onToolsLog(
            (msg: any) => {
                console.log('Log từ main:', msg);
                this.cd.markForCheck();
            },
        ); }
    }

    ngAfterContentChecked(): void { }

    /**
     * On init
     */
    ngOnInit(): void {
        this.chatgptForm = this._formBuilder.group({
            chatgpt: [''],
        });

        // Subscribe to query params change
        this._activatedRoute.queryParams
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((queryParams) => {
                // Store the query params
                this.queryParams = queryParams;

                const nextKey = this._buildQueryKey(queryParams);
                if (nextKey !== this._lastAppliedQueryKey) {
                    this._lastAppliedQueryKey = nextKey;
                    this._applyRouteQueryParams(queryParams, true);
                }

                // lam moi lai giao dien
                this.cd.markForCheck();
            });

        // Lấy đúng cổng media cục bộ đang chạy từ Electron (Dev 15454 / Production 5454)
        const electronBridge = (window as any)?.electron;
        if (electronBridge?.getLocalMediaPort) {
            electronBridge.getLocalMediaPort().then((port: any) => {
                const p = Number(port);
                if (p > 0) {
                    this.localMediaPort = p;
                    if (this.currentPreviewSourceRow) {
                        this.previewNow(this.currentPreviewSourceRow);
                    }
                }
            }).catch(() => {});
        }

        // Đọc dữ liệu từ localStorage khi load trang (không che kết quả tìm kiếm bài viết theo từ khóa)
        const savedTrend = localStorage.getItem('trend_analysis_result');
        if (savedTrend && !this.isGlobalKeywordSearch && !this.pendingPreviewPostId) {
            try {
                this.trendResult = JSON.parse(savedTrend);
            } catch (e) {
                console.error('Lỗi parse dữ liệu trend', e);
            }
        }
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        if (this.generateImageDialogRef) {
            this.generateImageDialogRef.close();
            this.generateImageDialogRef = null;
        }
        if (this.rewriteDialogRef) {
            this.rewriteDialogRef.close();
            this.rewriteDialogRef = null;
        }
        if (this.unsubscribeLog) this.unsubscribeLog();
        if (this.unsubscribeRes) this.unsubscribeRes();

        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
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
            this._router.navigate(['/sign-out']);
        });
    }

    alert(alert?: any) {
        const dialogRef = this._fuseConfirmationService.open({
            title: alert ? alert.title : 'Hoàn tất!',
            message: alert
                ? alert.message
                : 'Chúng tôi thấy rằng bạn đã hoàn tất việc lấy dữ liệu. <span class="font-medium">Hãy tiếp tục với một URL mới luôn nào!</span>',
            icon: {
                show: true,
                name: 'feather:check',
                color: 'success',
            },
            actions: {
                confirm: {
                    show: true,
                    label: alert ? alert.confirm : 'Khởi động lại',
                    color: 'primary',
                },
                cancel: {
                    show: false,
                    label: 'Đóng cửa sổ',
                },
            },
            dismissible: true,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                if (alert.cb) {
                    alert.cb();
                }
            }
        });
    }
}
