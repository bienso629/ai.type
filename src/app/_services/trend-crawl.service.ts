import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, firstValueFrom, Observable, Subject, Subscription } from 'rxjs';
import { take } from 'rxjs/operators';
import { ToastrService } from 'ngx-toastr';
import { CrawlService } from 'app/_services/crawl';
import { UserService } from 'app/core/user/user.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ElectronToolsDispatcherService } from 'app/_services/electron-tools-dispatcher.service';

export type TrendCrawlMode = 'single' | 'collection' | 'all';

export interface TrendCrawlQueueItem {
    url: string;
    collectionId?: string;
    collectionTitle?: string;
    collectionIndex?: number;
    maxPosts?: number;
    filterQuery?: string;
    filterSpec?: any;
    existingVideoIds?: string[];
    cookiePath?: string;
}

export interface TrendCrawlState {
    isRunning: boolean;
    isStopping: boolean;
    isLoadingCollections: boolean;
    mode: TrendCrawlMode;
    collectionIndex: number;
    totalCollections: number;
    currentCollectionTitle: string;
    linkIndex: number;
    totalLinks: number;
    currentUrl: string;
    maxPosts: number;
    postsCollected: number;
    postsSaved: number;
    skippedDuplicates: number;
    failedLinks: number;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
}

export interface TrendCrawlStreamEvent {
    action: string;
    posts: any[];
    sourceUrl: string;
}

export interface TrendCrawlCompletedEvent {
    action: string;
    success: boolean;
    sourceUrl: string;
    data: any;
}

export interface TrendCrawlRunSummary {
    cancelled: boolean;
    totalLinks: number;
    completedLinks: number;
    failedLinks: number;
    postsCollected: number;
    postsSaved: number;
    skippedDuplicates: number;
}

export const DEFAULT_FB_COOKIE_PATH =
    'C:\\Users\\Wing386\\Documents\\ai.type\\cookie.json';

const MAX_POSTS_STORAGE_KEY = 'ai_type_trend_crawl_max_posts';
const DEFAULT_MAX_POSTS = 10;
const CRAWL_LINK_TIMEOUT_MS = 20 * 60 * 1000;
const BETWEEN_LINKS_DELAY_MS = 1500;

export function normalizeTrendLinkUrl(rawUrl: string): string {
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

export function isFacebookTrendLink(rawUrl: string): boolean {
    const norm = normalizeTrendLinkUrl(rawUrl);
    return norm === 'facebook.com' || norm.startsWith('facebook.com/');
}

export function isNetflixTrendLink(rawUrl: string): boolean {
    const norm = normalizeTrendLinkUrl(rawUrl);
    return norm === 'netflix.com' || norm.startsWith('netflix.com/');
}

export function isSupportedTrendLink(rawUrl: string): boolean {
    return isFacebookTrendLink(rawUrl) || isNetflixTrendLink(rawUrl);
}

export function cleanTrendDomain(domain: string): string {
    if (!domain) return '';
    return String(domain).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

const INITIAL_STATE: TrendCrawlState = {
    isRunning: false,
    isStopping: false,
    isLoadingCollections: false,
    mode: 'collection',
    collectionIndex: 0,
    totalCollections: 0,
    currentCollectionTitle: '',
    linkIndex: 0,
    totalLinks: 0,
    currentUrl: '',
    maxPosts: DEFAULT_MAX_POSTS,
    postsCollected: 0,
    postsSaved: 0,
    skippedDuplicates: 0,
    failedLinks: 0,
    statusText: '',
    lastFinishedMessage: '',
    error: '',
};

@Injectable({
    providedIn: 'root',
})
export class TrendCrawlService implements OnDestroy {
    private readonly _state$ = new BehaviorSubject<TrendCrawlState>({
        ...INITIAL_STATE,
        maxPosts: this._readSavedMaxPosts(),
    });
    private readonly _streamPosts$ = new Subject<TrendCrawlStreamEvent>();
    private readonly _completed$ = new Subject<TrendCrawlCompletedEvent>();

    readonly state$: Observable<TrendCrawlState> = this._state$.asObservable();
    readonly streamPosts$: Observable<TrendCrawlStreamEvent> =
        this._streamPosts$.asObservable();
    readonly completed$: Observable<TrendCrawlCompletedEvent> =
        this._completed$.asObservable();

    private _resSub: Subscription | null = null;
    private _cancelled: boolean = false;
    private _crawlWaiter: (() => void) | null = null;
    private _currentLinkStreamedCount: number = 0;
    private _currentLinkFailed: boolean = false;
    private _currentLinkError: string = '';
    private _activeUsername: string = '';
    private _saveChain: Promise<void> = Promise.resolve();

    constructor(
        private _crawlService: CrawlService,
        private _userService: UserService,
        private _multiAccountService: MultiAccountService,
        private _toastr: ToastrService,
        private _electronTools: ElectronToolsDispatcherService,
    ) {
        this._bindElectronResponseListener();
    }

    get currentState(): TrendCrawlState {
        return this._state$.value;
    }

    private _readSavedMaxPosts(): number {
        try {
            const raw = Number(localStorage.getItem(MAX_POSTS_STORAGE_KEY));
            if (Number.isFinite(raw) && raw > 0) {
                return Math.min(200, Math.round(raw));
            }
        } catch (_) {}
        return DEFAULT_MAX_POSTS;
    }

    setDefaultMaxPosts(value: number): void {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) return;
        const clamped = Math.min(200, Math.round(n));
        try {
            localStorage.setItem(MAX_POSTS_STORAGE_KEY, String(clamped));
        } catch (_) {}
        this._updateState({ maxPosts: clamped });
    }

    private _resolveUsername(explicit?: string): string {
        const candidate = String(
            explicit ||
                this._userService.user?.name ||
                this._multiAccountService.getItem('username') ||
                localStorage.getItem('username') ||
                '',
        ).trim();
        return candidate;
    }

    private _postSourceMapKey(username: string): string {
        const uname = String(username || 'default').trim().toLowerCase() || 'default';
        return `ai_type_trend_post_sources_${uname}`;
    }

    rememberPostSource(uuid: any, sourceUrl: any, username?: string): void {
        const key = String(uuid || '').trim();
        const url = String(sourceUrl || '').trim();
        if (!key || !url) return;
        try {
            const storageKey = this._postSourceMapKey(this._resolveUsername(username));
            const raw = localStorage.getItem(storageKey);
            const parsed = raw ? JSON.parse(raw) : null;
            const map = parsed && typeof parsed === 'object' ? parsed : {};
            map[key] = url;
            localStorage.setItem(storageKey, JSON.stringify(map));
        } catch (_) {}
    }

    private _updateState(patch: Partial<TrendCrawlState>): void {
        this._state$.next({
            ...this._state$.value,
            ...patch,
        });
    }

    private _bindElectronResponseListener(): void {
        if (this._resSub) return;

        this._resSub = this._electronTools
            .onAction(
                'facebook-crawl-stream',
                'netflix-crawl-stream',
                'facebook-crawl',
                'netflix-crawl',
            )
            .subscribe(
            (data: {
                action: string;
                success: any;
                posts?: any;
                error?: string;
                skippedByFilter?: number;
                skippedDuplicates?: number;
                filterQuery?: string;
            }) => {
                if (!data?.action) return;

                if (
                    (data.action === 'facebook-crawl-stream' ||
                        data.action === 'netflix-crawl-stream') &&
                    data.success
                ) {
                    if (Array.isArray(data.posts) && data.posts.length > 0) {
                        const fallbackSource = this._state$.value.currentUrl || '';
                        const enrichedPosts = data.posts.map((p: any) => ({
                            ...p,
                            sourceUrl: p.sourceUrl || p.source_url || fallbackSource,
                            source_url: p.source_url || p.sourceUrl || fallbackSource,
                        }));
                        this._currentLinkStreamedCount += enrichedPosts.length;
                        this._updateState({
                            postsCollected:
                                this._state$.value.postsCollected +
                                enrichedPosts.length,
                        });
                        this._enqueueSavePosts(
                            [...enrichedPosts],
                            this._resolveUsername(this._activeUsername),
                            fallbackSource,
                        );
                        this._streamPosts$.next({
                            action: data.action,
                            posts: enrichedPosts,
                            sourceUrl: fallbackSource,
                        });
                    }
                    return;
                }

                if (
                    data.action === 'facebook-crawl' ||
                    data.action === 'netflix-crawl'
                ) {
                    const sourceLabel =
                        data.action === 'netflix-crawl' ? 'Netflix' : 'Facebook';
                    const state = this._state$.value;
                    const count = Array.isArray(data.posts) ? data.posts.length : 0;
                    const extraCollected = Math.max(
                        0,
                        count - this._currentLinkStreamedCount,
                    );
                    const skippedDup = Number(data.skippedDuplicates || 0);
                    const skippedFilter = Number(data.skippedByFilter || 0);

                    const nextCollected = state.postsCollected + extraCollected;
                    const nextSkippedDup = state.skippedDuplicates + skippedDup;

                    if (data.success) {
                        const notes: string[] = [];
                        if (skippedDup > 0) {
                            notes.push(`bỏ qua ${skippedDup} mục đã có`);
                        }
                        if (data.filterQuery && skippedFilter > 0) {
                            notes.push(`lọc bỏ ${skippedFilter} mục không khớp`);
                        }
                        const suffix =
                            notes.length > 0 ? ` (${notes.join(', ')})` : '';
                        const msg = data.filterQuery
                            ? `Hoàn tất quét ${sourceLabel}! Đã lấy ${count} mục khớp bộ lọc "${data.filterQuery}"${suffix}.`
                            : `Hoàn tất quét ${sourceLabel}! Đã lấy ${count} bài viết mới${suffix}.`;

                        this._updateState({
                            postsCollected: nextCollected,
                            skippedDuplicates: nextSkippedDup,
                            statusText: state.isRunning ? msg : state.statusText,
                        });

                        if (state.totalLinks <= 1) {
                            this._toastr.success(msg);
                        }
                    } else {
                        const errMsg =
                            data.error ||
                            `Không thể quét dữ liệu ${sourceLabel}.`;
                        this._currentLinkFailed = true;
                        this._currentLinkError = errMsg;
                        this._updateState({
                            postsCollected: nextCollected,
                            skippedDuplicates: nextSkippedDup,
                            failedLinks: state.failedLinks + 1,
                            statusText: state.isRunning ? errMsg : state.statusText,
                        });
                        this._toastr.error(errMsg);
                    }

                    this._completed$.next({
                        action: data.action,
                        success: !!data.success,
                        sourceUrl: state.currentUrl,
                        data,
                    });
                    this._crawlWaiter?.();
                }
            },
        );
    }

    private _enqueueSavePosts(
        posts: any[],
        username: string,
        fallbackSourceUrl: string,
    ): void {
        if (!Array.isArray(posts) || posts.length === 0) return;
        this._saveChain = this._saveChain
            .then(() => this._savePostsSequentially(posts, username, fallbackSourceUrl))
            .catch(() => {});
    }

    private async _savePostsSequentially(
        posts: any[],
        username: string,
        fallbackSourceUrl: string,
    ): Promise<void> {
        const resolvedUsername = this._resolveUsername(username);
        for (const item of posts) {
            if (!item) continue;
            if (fallbackSourceUrl && !item.sourceUrl && !item.source_url) {
                item.sourceUrl = fallbackSourceUrl;
                item.source_url = fallbackSourceUrl;
            }
            this.rememberPostSource(
                item.uuid,
                item.sourceUrl || item.source_url,
                resolvedUsername,
            );
            try {
                const result = await firstValueFrom(
                    this._crawlService
                        .facePostStore({
                            data: item,
                            username: resolvedUsername,
                        })
                        .pipe(take(1)),
                );
                if (result && result.success) {
                    this._updateState({
                        postsSaved: this._state$.value.postsSaved + 1,
                    });
                    if (this._state$.value.totalLinks <= 1) {
                        this._toastr.success(`Lưu ${item.uuid} thành công!`);
                    }
                    if (Array.isArray(item.images) && item.images.length > 0) {
                        this._saveImages(item.images, resolvedUsername);
                    }
                }
            } catch (_) {
                // Bỏ qua item lỗi để tiếp tục lưu các bài còn lại
            }
        }
    }

    private _saveImages(images: string[], username: string): void {
        for (const image of images) {
            if (typeof image === 'string' && image.indexOf('https://scontent.') >= 0) {
                this._crawlService
                    .storeImage({
                        imageUrl: image,
                        username,
                    })
                    .pipe(take(1))
                    .subscribe({
                        next: () => {},
                        error: () => {},
                    });
            }
        }
    }

    private async _stopElectronCrawlers(): Promise<void> {
        const electron = (window as any)?.electron;
        if (!electron?.tools) return;
        try {
            await this._electronTools.invoke({ command: 'stop-facebook-crawl' });
        } catch (_) {}
        try {
            await this._electronTools.invoke({ command: 'stop-netflix-crawl' });
        } catch (_) {}
    }

    private _waitCrawlDone(timeoutMs: number): Promise<void> {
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

    private async _dispatchCrawlCommand(
        item: TrendCrawlQueueItem,
        opts: {
            username: string;
            maxPosts: number;
            cookiePath: string;
            silent: boolean;
        },
    ): Promise<void> {
        const targetUrl = String(item.url || '').trim();
        if (!targetUrl) return;
        const electron = (window as any)?.electron;
        if (!electron?.tools) {
            throw new Error('Tính năng quét Xu hướng yêu cầu chạy trên ứng dụng Desktop AI.Type.');
        }

        const uniqueID = Math.random().toString(36).substr(2, 9);
        const isNetflix = isNetflixTrendLink(targetUrl);
        const maxPosts = Number(item.maxPosts) || opts.maxPosts || DEFAULT_MAX_POSTS;
        const filterQuery = String(item.filterQuery || '').trim();
        const filterSpec = item.filterSpec || null;

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    url: targetUrl,
                    name: isNetflix ? 'Netflix' : 'Facebook',
                    silent: opts.silent,
                    reuseByDomain: true,
                    ephemeral: true,
                },
            }),
        );

        if (isNetflix) {
            await this._electronTools.invoke({
                url: targetUrl,
                command: 'netflix-crawl',
                useWebview: true,
                uniqueID,
                username: opts.username,
                existingVideoIds: Array.isArray(item.existingVideoIds)
                    ? item.existingVideoIds
                    : [],
                facegroup: item.collectionId || '',
                maxPosts,
                filterQuery,
                filterSpec,
            });
            return;
        }

        const storySelector = 'data-ad-rendering-role="story_message"';
        const seeMoreSelector =
            'div[data-ad-rendering-role="story_message"] div[role="button"], div[role="article"] div[role="button"]';
        const seeMoreText = 'Xem thêm';
        const postContainerSelector = 'div[role="article"], .x1yztbdb';
        const profileNameSelector = 'data-ad-rendering-role="profile_name"';

        await this._electronTools.invoke({
            url: targetUrl,
            command: 'facebook-crawl',
            useWebview: true,
            uniqueID,
            facegroup: item.collectionId || '',
            type: 'post',
            maxPosts,
            filterQuery,
            filterSpec,
            cookiePath: item.cookiePath || opts.cookiePath || DEFAULT_FB_COOKIE_PATH,
            storySelector,
            postContainerSelector,
            profileNameSelector,
            seeMoreSelector,
            seeMoreText,
        });
    }

    async startQueue(
        items: TrendCrawlQueueItem[],
        opts?: {
            mode?: TrendCrawlMode;
            username?: string;
            maxPosts?: number;
            cookiePath?: string;
            silent?: boolean;
            totalCollections?: number;
        },
    ): Promise<TrendCrawlRunSummary> {
        const current = this._state$.value;
        if (current.isRunning) {
            this._toastr.info('Tiến trình quét Xu hướng đang chạy.');
            return {
                cancelled: false,
                totalLinks: current.totalLinks,
                completedLinks: current.linkIndex,
                failedLinks: current.failedLinks,
                postsCollected: current.postsCollected,
                postsSaved: current.postsSaved,
                skippedDuplicates: current.skippedDuplicates,
            };
        }

        const validItems = (items || []).filter(
            (i) => i && String(i.url || '').trim(),
        );
        if (validItems.length === 0) {
            this._toastr.info(
                'Không có link Facebook hoặc Netflix hợp lệ để quét.',
            );
            return {
                cancelled: false,
                totalLinks: 0,
                completedLinks: 0,
                failedLinks: 0,
                postsCollected: 0,
                postsSaved: 0,
                skippedDuplicates: 0,
            };
        }

        const username = this._resolveUsername(opts?.username);
        const maxPosts = Number(opts?.maxPosts) || this._readSavedMaxPosts();
        this.setDefaultMaxPosts(maxPosts);
        const mode: TrendCrawlMode =
            opts?.mode || (validItems.length > 1 ? 'collection' : 'single');
        const totalCollections =
            Number(opts?.totalCollections) ||
            new Set(
                validItems
                    .map((i) => i.collectionId || i.collectionTitle || '')
                    .filter(Boolean),
            ).size ||
            1;
        const cookiePath = opts?.cookiePath || DEFAULT_FB_COOKIE_PATH;
        const silent = opts?.silent ?? mode === 'all';

        this._cancelled = false;
        this._activeUsername = username;
        this._saveChain = Promise.resolve();

        this._updateState({
            isRunning: true,
            isStopping: false,
            isLoadingCollections: false,
            mode,
            collectionIndex: 0,
            totalCollections,
            currentCollectionTitle: '',
            linkIndex: 0,
            totalLinks: validItems.length,
            currentUrl: '',
            maxPosts,
            postsCollected: 0,
            postsSaved: 0,
            skippedDuplicates: 0,
            failedLinks: 0,
            statusText: `Đang khởi tạo quét ${validItems.length} link...`,
            lastFinishedMessage: '',
            error: '',
        });

        await this._stopElectronCrawlers();

        return this._runQueueLoop(validItems, {
            mode,
            username,
            maxPosts,
            cookiePath,
            silent,
            totalCollections,
        });
    }

    private async _runQueueLoop(
        validItems: TrendCrawlQueueItem[],
        opts: {
            mode: TrendCrawlMode;
            username: string;
            maxPosts: number;
            cookiePath: string;
            silent: boolean;
            totalCollections: number;
        },
    ): Promise<TrendCrawlRunSummary> {
        let completedLinks = 0;
        let lastError = '';

        try {
            for (let i = 0; i < validItems.length; i++) {
                if (this._cancelled) break;

                const item = validItems[i];
                const colIdx = item.collectionIndex || 1;
                const colTitle = String(item.collectionTitle || '').trim();
                const shortDomain = cleanTrendDomain(item.url);

                this._currentLinkStreamedCount = 0;
                this._currentLinkFailed = false;
                this._currentLinkError = '';

                const statusPrefix =
                    opts.mode === 'all' && colTitle
                        ? `[BST ${colIdx}/${opts.totalCollections}: ${colTitle}] `
                        : '';
                const statusText = `${statusPrefix}Đang quét link ${i + 1}/${validItems.length}: ${shortDomain}`;

                this._updateState({
                    collectionIndex: colIdx,
                    currentCollectionTitle: colTitle,
                    linkIndex: i + 1,
                    currentUrl: item.url,
                    statusText,
                });

                if (opts.mode === 'collection' && validItems.length > 1) {
                    this._toastr.info(
                        `Đang quét link ${i + 1}/${validItems.length}: ${shortDomain}`,
                    );
                }

                const done = this._waitCrawlDone(CRAWL_LINK_TIMEOUT_MS);
                try {
                    await this._dispatchCrawlCommand(item, {
                        username: opts.username,
                        maxPosts: opts.maxPosts,
                        cookiePath: opts.cookiePath,
                        silent: opts.silent,
                    });
                } catch (err: any) {
                    const errMsg =
                        err?.message ||
                        `Lỗi khi bắt đầu quét ${shortDomain}.`;
                    this._currentLinkFailed = true;
                    this._currentLinkError = errMsg;
                    this._updateState({
                        failedLinks: this._state$.value.failedLinks + 1,
                        statusText: errMsg,
                    });
                    console.error('[TrendCrawl] Lỗi khi bắt đầu quét link:', item.url, err);
                    this._crawlWaiter?.();
                }

                await done;
                if (this._currentLinkError) {
                    lastError = this._currentLinkError;
                }
                if (!this._cancelled) {
                    completedLinks += 1;
                }

                if (i < validItems.length - 1 && !this._cancelled) {
                    await new Promise((r) =>
                        setTimeout(r, BETWEEN_LINKS_DELAY_MS),
                    );
                }
            }

            // Đợi toàn bộ bài viết đã stream được lưu xong trước khi báo hoàn tất
            await this._saveChain;
        } finally {
            try {
                window.dispatchEvent(new CustomEvent('close-web-tool-crawl'));
            } catch (_) {}

            const wasCancelled = this._cancelled;
            const snap = this._state$.value;
            this._cancelled = false;

            let lastFinishedMessage = '';
            let finalError = '';

            if (wasCancelled) {
                lastFinishedMessage = `Đã dừng quét ở link ${completedLinks}/${validItems.length}. Thu ${snap.postsCollected} bài, đã lưu ${snap.postsSaved} bài.`;
            } else if (opts.mode === 'all') {
                lastFinishedMessage = `Hoàn tất quét tất cả ${opts.totalCollections} bộ sưu tập (${validItems.length} link). Thu ${snap.postsCollected} bài, đã lưu ${snap.postsSaved} bài${snap.failedLinks > 0 ? `, lỗi ${snap.failedLinks} link` : ''}.`;
                this._toastr.success(lastFinishedMessage);
            } else if (validItems.length > 1) {
                lastFinishedMessage = `Hoàn tất quét ${validItems.length} link trong bộ sưu tập. Thu ${snap.postsCollected} bài, đã lưu ${snap.postsSaved} bài${snap.failedLinks > 0 ? `, lỗi ${snap.failedLinks} link` : ''}.`;
                this._toastr.success(lastFinishedMessage);
            } else if (snap.failedLinks > 0 && lastError) {
                finalError = lastError;
            } else {
                lastFinishedMessage = `Hoàn tất quét ${cleanTrendDomain(validItems[0].url)}. Thu ${snap.postsCollected} bài, đã lưu ${snap.postsSaved} bài.`;
            }

            this._updateState({
                isRunning: false,
                isStopping: false,
                isLoadingCollections: false,
                statusText: '',
                lastFinishedMessage,
                error: finalError,
            });
        }

        const end = this._state$.value;
        return {
            cancelled: !end.lastFinishedMessage.startsWith('Hoàn tất') && end.error === '',
            totalLinks: validItems.length,
            completedLinks,
            failedLinks: end.failedLinks,
            postsCollected: end.postsCollected,
            postsSaved: end.postsSaved,
            skippedDuplicates: end.skippedDuplicates,
        };
    }

    async scanAllCollections(opts?: {
        username?: string;
        maxPosts?: number;
        cookiePath?: string;
    }): Promise<TrendCrawlRunSummary> {
        const current = this._state$.value;
        if (current.isRunning) {
            this._toastr.info('Tiến trình quét Xu hướng đang chạy.');
            return {
                cancelled: false,
                totalLinks: current.totalLinks,
                completedLinks: current.linkIndex,
                failedLinks: current.failedLinks,
                postsCollected: current.postsCollected,
                postsSaved: current.postsSaved,
                skippedDuplicates: current.skippedDuplicates,
            };
        }

        const username = this._resolveUsername(opts?.username);
        if (!username) {
            const msg = 'Vui lòng đăng nhập trước khi quét dữ liệu Xu hướng.';
            this._updateState({ error: msg, lastFinishedMessage: '' });
            this._toastr.warning(msg);
            return {
                cancelled: false,
                totalLinks: 0,
                completedLinks: 0,
                failedLinks: 0,
                postsCollected: 0,
                postsSaved: 0,
                skippedDuplicates: 0,
            };
        }

        const maxPosts = Number(opts?.maxPosts) || this._readSavedMaxPosts();
        const cookiePath = opts?.cookiePath || DEFAULT_FB_COOKIE_PATH;

        this._cancelled = false;
        this._activeUsername = username;
        this._saveChain = Promise.resolve();

        this._updateState({
            isRunning: true,
            isStopping: false,
            isLoadingCollections: true,
            mode: 'all',
            collectionIndex: 0,
            totalCollections: 0,
            currentCollectionTitle: '',
            linkIndex: 0,
            totalLinks: 0,
            currentUrl: '',
            maxPosts,
            postsCollected: 0,
            postsSaved: 0,
            skippedDuplicates: 0,
            failedLinks: 0,
            statusText: 'Đang tải danh sách bộ sưu tập và link...',
            lastFinishedMessage: '',
            error: '',
        });

        let queue: TrendCrawlQueueItem[] = [];
        let activeCollectionCount = 0;

        try {
            const colRes: any = await firstValueFrom(
                this._crawlService
                    .linkCollections({
                        username,
                        page: { size: 1000 },
                        includeUuid: false,
                    })
                    .pipe(take(1)),
            );

            const collections: any[] =
                colRes && colRes.success && Array.isArray(colRes.data)
                    ? colRes.data
                    : [];

            if (collections.length === 0) {
                const msg = 'Chưa có bộ sưu tập (Collection) nào để quét.';
                this._updateState({
                    isRunning: false,
                    isStopping: false,
                    isLoadingCollections: false,
                    statusText: '',
                    lastFinishedMessage: msg,
                    error: '',
                });
                this._toastr.info(msg);
                return {
                    cancelled: false,
                    totalLinks: 0,
                    completedLinks: 0,
                    failedLinks: 0,
                    postsCollected: 0,
                    postsSaved: 0,
                    skippedDuplicates: 0,
                };
            }

            const seenLinks = new Set<string>();
            const keyOf = (u: string) =>
                normalizeTrendLinkUrl(u) || u.toLowerCase();

            for (let cIdx = 0; cIdx < collections.length; cIdx++) {
                if (this._cancelled) break;
                const col = collections[cIdx];
                const colId = String(col?._id || col?.id || '').trim();
                const colTitle = String(
                    col?.title || col?.name || `Bộ sưu tập ${cIdx + 1}`,
                ).trim();
                if (!colId) continue;

                this._updateState({
                    collectionIndex: cIdx + 1,
                    totalCollections: collections.length,
                    currentCollectionTitle: colTitle,
                    statusText: `Đang đọc link của bộ sưu tập ${cIdx + 1}/${collections.length}: ${colTitle}`,
                });

                let linksData: any[] = [];
                try {
                    const linkRes: any = await firstValueFrom(
                        this._crawlService
                            .linksInCollection({
                                username,
                                id: colId,
                            })
                            .pipe(take(1)),
                    );
                    linksData =
                        linkRes && linkRes.success && Array.isArray(linkRes.data)
                            ? linkRes.data
                            : [];
                } catch (_) {
                    linksData = [];
                }

                let addedFromCol = 0;
                for (const item of linksData) {
                    const url = String(item?.link || item?.url || '').trim();
                    if (!url || !isSupportedTrendLink(url)) continue;
                    const key = keyOf(url);
                    if (seenLinks.has(key)) continue;
                    seenLinks.add(key);
                    if (addedFromCol === 0) {
                        activeCollectionCount += 1;
                    }
                    addedFromCol += 1;
                    queue.push({
                        url,
                        collectionId: colId,
                        collectionTitle: colTitle,
                        collectionIndex: activeCollectionCount,
                        maxPosts,
                        cookiePath,
                    });
                }
            }

            if (this._cancelled) {
                this._cancelled = false;
                this._updateState({
                    isRunning: false,
                    isStopping: false,
                    isLoadingCollections: false,
                    statusText: '',
                    lastFinishedMessage: 'Đã hủy trước khi bắt đầu quét.',
                });
                return {
                    cancelled: true,
                    totalLinks: 0,
                    completedLinks: 0,
                    failedLinks: 0,
                    postsCollected: 0,
                    postsSaved: 0,
                    skippedDuplicates: 0,
                };
            }

            if (queue.length === 0) {
                const msg =
                    'Không tìm thấy link Facebook hoặc Netflix hợp lệ trong các bộ sưu tập.';
                this._updateState({
                    isRunning: false,
                    isStopping: false,
                    isLoadingCollections: false,
                    statusText: '',
                    lastFinishedMessage: msg,
                    error: '',
                });
                this._toastr.info(msg);
                return {
                    cancelled: false,
                    totalLinks: 0,
                    completedLinks: 0,
                    failedLinks: 0,
                    postsCollected: 0,
                    postsSaved: 0,
                    skippedDuplicates: 0,
                };
            }

            this._updateState({
                isLoadingCollections: false,
                collectionIndex: 0,
                totalCollections: activeCollectionCount,
                totalLinks: queue.length,
                statusText: `Tìm thấy ${queue.length} link trong ${activeCollectionCount} bộ sưu tập. Đang bắt đầu...`,
            });

            await this._stopElectronCrawlers();

            return await this._runQueueLoop(queue, {
                mode: 'all',
                username,
                maxPosts,
                cookiePath,
                silent: true,
                totalCollections: activeCollectionCount,
            });
        } catch (err: any) {
            const msg =
                err?.message || 'Không thể tải danh sách bộ sưu tập để quét.';
            this._cancelled = false;
            this._updateState({
                isRunning: false,
                isStopping: false,
                isLoadingCollections: false,
                statusText: '',
                error: msg,
            });
            this._toastr.error(msg);
            return {
                cancelled: false,
                totalLinks: queue.length,
                completedLinks: 0,
                failedLinks: 0,
                postsCollected: 0,
                postsSaved: 0,
                skippedDuplicates: 0,
            };
        }
    }

    async stop(): Promise<void> {
        const current = this._state$.value;
        this._cancelled = true;
        if (current.isRunning) {
            this._updateState({
                isStopping: true,
                statusText: 'Đang dừng tiến trình quét Xu hướng...',
            });
        }
        this._crawlWaiter?.();
        await this._stopElectronCrawlers();
    }

    dismissStatus(): void {
        if (this._state$.value.isRunning) return;
        this._updateState({
            error: '',
            lastFinishedMessage: '',
            statusText: '',
            postsCollected: 0,
            postsSaved: 0,
            skippedDuplicates: 0,
            failedLinks: 0,
            linkIndex: 0,
            totalLinks: 0,
            collectionIndex: 0,
            totalCollections: 0,
            currentCollectionTitle: '',
            currentUrl: '',
        });
    }

    ngOnDestroy(): void {
        if (this._resSub) {
            this._resSub.unsubscribe();
            this._resSub = null;
        }
    }
}
