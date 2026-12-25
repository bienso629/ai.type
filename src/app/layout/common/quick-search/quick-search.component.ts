import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ElementRef,
    HostListener,
    Input,
    OnDestroy,
    OnInit,
    TemplateRef,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { NavigationStart, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { ToastrService } from 'ngx-toastr';
import {
    catchError,
    debounceTime,
    distinctUntilChanged,
    filter,
    forkJoin,
    of,
    Subject,
    switchMap,
    takeUntil,
} from 'rxjs';
import { CrawlService } from 'app/_services/crawl';
import {
    DomainService,
    getDomainTypeMeta,
    readLocalDomainTypes,
    resolveDomainTypeFrom,
} from 'app/_services/domain';
import { LogService } from 'app/_services/link';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { TasksService } from 'app/_services/tasks';
import { getSettings } from 'app/_services/user-settings.service';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { NavigationService } from 'app/core/navigation/navigation.service';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';

export interface QuickSearchEntry {
    kind: 'feature' | 'domain' | 'article' | 'task' | 'collection' | 'link' | 'trend';
    title: string;
    subtitle: string;
    group: string;
    icon: string;
    link: string;
    commands?: any[];
    queryParams?: Record<string, any>;
    externalLink?: boolean;
    requirePro?: boolean;
    haystack: string;
    titleNorm: string;
}

/** Bỏ dấu tiếng Việt + chữ thường để tìm không phân biệt dấu. */
export function normalizeSearchText(value: any): string {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .trim();
}

function extractDocs(res: any): any[] {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.data?.docs)) return res.data.docs;
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.docs)) return res.docs;
    if (Array.isArray(res.articles)) return res.articles;
    if (Array.isArray(res.result)) return res.result;
    return [];
}

@Component({
    selector: 'quick-search',
    standalone: true,
    imports: [FormsModule, MatButtonModule, MatDialogModule, MatIconModule],
    providers: [DomainService, CrawlService, TasksService],
    changeDetection: ChangeDetectionStrategy.Eager,
    encapsulation: ViewEncapsulation.None,
    styles: [
        `
            quick-search {
                display: block;
                position: relative;
            }
            .qs-header-input-wrap {
                border: none !important;
                box-shadow: none !important;
                background-color: #f1f5f9 !important;
                transition: background-color 0.15s ease;
            }
            .qs-header-input-wrap:hover,
            .qs-header-input-wrap:focus-within {
                border: none !important;
                box-shadow: none !important;
                background-color: #e7edf4 !important;
            }
            .dark .qs-header-input-wrap {
                border: none !important;
                box-shadow: none !important;
                background-color: rgba(51, 65, 85, 0.55) !important;
            }
            .dark .qs-header-input-wrap:hover,
            .dark .qs-header-input-wrap:focus-within {
                border: none !important;
                box-shadow: none !important;
                background-color: rgba(51, 65, 85, 0.8) !important;
            }
            .qs-dropdown-panel {
                border: 2px solid #cbd5e1 !important;
                box-shadow: 0 6px 16px -4px rgba(15, 23, 42, 0.08),
                    0 2px 6px -2px rgba(15, 23, 42, 0.04) !important;
            }
            .dark .qs-dropdown-panel {
                border-color: #475569 !important;
                box-shadow: 0 8px 20px -4px rgba(0, 0, 0, 0.32) !important;
            }
            .qs-mobile-dialog-panel .mat-mdc-dialog-container .mdc-dialog__surface {
                padding: 0 !important;
                border-radius: 16px !important;
                border: 4px solid var(--fuse-primary, #0d9488) !important;
                overflow: hidden !important;
            }
        `,
    ],
    template: `
        @if (mode === 'icon') {
            <button
                mat-icon-button
                type="button"
                aria-label="Tìm kiếm"
                title="Tìm kiếm"
                (click)="openMobileDialog()"
            >
                <mat-icon
                    class="icon-size-5"
                    [svgIcon]="'feather:search'"
                ></mat-icon>
            </button>

            <ng-template #mobileSearchDialogTpl>
                <div
                    class="flex flex-col w-full h-full bg-white dark:bg-gray-900 overflow-hidden"
                >
                    <div
                        class="flex items-center px-3 py-2.5 border-b border-gray-200 dark:border-gray-700 shrink-0"
                    >
                        <div
                            class="qs-header-input-wrap flex items-center flex-1 min-w-0 h-10 px-3 rounded-full"
                        >
                            <mat-icon
                                class="icon-size-5 text-gray-400 mr-2 shrink-0"
                                [svgIcon]="'feather:search'"
                            ></mat-icon>
                            <input
                                #mobileSearchInput
                                type="text"
                                autocomplete="off"
                                spellcheck="false"
                                class="w-full h-full bg-transparent outline-none border-0 text-[14px] leading-normal text-gray-800 dark:text-gray-100 placeholder-gray-400"
                                placeholder="Tìm tên miền, bài viết, công cụ..."
                                [(ngModel)]="query"
                                (ngModelChange)="onQueryChange()"
                                (keydown)="onKeydown($event)"
                            />
                            @if (query) {
                                <button
                                    type="button"
                                    class="ml-1 p-1 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center shrink-0"
                                    aria-label="Xóa từ khóa tìm kiếm"
                                    (mousedown)="$event.preventDefault(); clearSearch()"
                                >
                                    <mat-icon
                                        class="icon-size-4"
                                        [svgIcon]="'feather:x'"
                                    ></mat-icon>
                                </button>
                            }
                        </div>
                        <button
                            mat-icon-button
                            type="button"
                            class="ml-1 shrink-0"
                            aria-label="Đóng tìm kiếm"
                            (click)="closeDropdown()"
                        >
                            <mat-icon
                                class="icon-size-5 text-secondary"
                                [svgIcon]="'feather:x'"
                            ></mat-icon>
                        </button>
                    </div>

                    <div
                        #resultsBox
                        class="flex-1 overflow-y-auto py-2 min-h-0"
                    >
                        @if (results.length === 0) {
                            <div
                                class="px-5 py-6 text-center text-[14px] text-secondary"
                            >
                                @if (isLoadingData) {
                                    Đang tìm dữ liệu khớp với "{{ query }}"...
                                } @else {
                                    Không tìm thấy kết quả nào khớp với "{{
                                        query
                                    }}".
                                }
                            </div>
                        }
                        @for (item of results; track $index; let i = $index) {
                            <div
                                class="flex items-center px-3.5 py-2.5 mx-1.5 rounded-lg cursor-pointer transition-colors active:bg-gray-100 dark:active:bg-gray-800"
                                [class.bg-gray-100]="i === activeIndex"
                                [class.dark:bg-gray-800]="i === activeIndex"
                                [attr.data-qs-index]="i"
                                (click)="select(item)"
                            >
                                <mat-icon
                                    class="icon-size-5 mr-3 text-secondary shrink-0"
                                    [svgIcon]="item.icon || 'feather:file'"
                                ></mat-icon>
                                <div class="flex flex-col min-w-0 flex-auto">
                                    <span
                                        class="truncate text-[14px] font-medium leading-snug text-gray-800 dark:text-gray-100"
                                        >{{ item.title }}</span
                                    >
                                    @if (item.subtitle) {
                                        <span
                                            class="truncate text-[13px] leading-snug text-secondary mt-0.5"
                                            >{{ item.subtitle }}</span
                                        >
                                    }
                                </div>
                                @if (item.group) {
                                    <span
                                        class="ml-2 shrink-0 text-[12px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-secondary"
                                        >{{ item.group }}</span
                                    >
                                }
                            </div>
                        }
                    </div>
                </div>
            </ng-template>
        } @else {
        <div class="relative w-full">
            <!-- Ô input tìm kiếm hiển thị trực tiếp trên Header -->
            <div
                class="qs-header-input-wrap flex items-center w-full h-10 px-3.5 rounded-full"
            >
                <mat-icon
                    class="icon-size-5 text-gray-400 mr-2.5 shrink-0"
                    [svgIcon]="'feather:search'"
                ></mat-icon>
                <input
                    #headerSearchInput
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    class="w-full h-full bg-transparent outline-none border-0 text-[14px] leading-normal text-gray-800 dark:text-gray-100 placeholder-gray-400"
                    placeholder="Tìm tên miền, bài viết, công cụ..."
                    [(ngModel)]="query"
                    (focus)="onFocus()"
                    (ngModelChange)="onQueryChange()"
                    (keydown)="onKeydown($event)"
                />
                @if (query) {
                    <button
                        type="button"
                        class="ml-1.5 p-1 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center shrink-0"
                        aria-label="Xóa từ khóa tìm kiếm"
                        (mousedown)="$event.preventDefault(); clearSearch()"
                    >
                        <mat-icon
                            class="icon-size-4"
                            [svgIcon]="'feather:x'"
                        ></mat-icon>
                    </button>
                } @else {
                    <span
                        class="hidden sm:inline-flex items-center ml-2 px-1 text-[12px] font-mono text-gray-400 dark:text-gray-400 bg-transparent border-0 shrink-0 select-none pointer-events-none"
                        >Ctrl+K</span
                    >
                }
            </div>

            <!-- Danh sách kết quả thả xuống ngay dưới ô input -->
            @if (isOpen) {
                <div
                    class="qs-dropdown-panel absolute mt-2 bg-white dark:bg-gray-900 rounded-xl overflow-hidden flex flex-col"
                    style="
                        top: 100%;
                        left: 50%;
                        transform: translateX(-50%);
                        width: max(100%, min(440px, 90vw));
                        max-width: min(580px, 92vw);
                        z-index: 1000;
                    "
                >
                    <div
                        #resultsBox
                        class="overflow-y-auto py-2"
                        style="max-height: 420px"
                    >
                        @if (results.length === 0) {
                            <div
                                class="px-5 py-6 text-center text-[14px] text-secondary"
                            >
                                @if (isLoadingData) {
                                    Đang tìm dữ liệu khớp với "{{ query }}"...
                                } @else {
                                    Không tìm thấy kết quả nào khớp với "{{
                                        query
                                    }}".
                                }
                            </div>
                        }
                        @for (item of results; track $index; let i = $index) {
                            <div
                                class="flex items-center px-3.5 py-2.5 mx-1.5 rounded-lg cursor-pointer transition-colors"
                                [class.bg-gray-100]="i === activeIndex"
                                [class.dark:bg-gray-800]="i === activeIndex"
                                [attr.data-qs-index]="i"
                                (mouseenter)="activeIndex = i"
                                (mousedown)="$event.preventDefault(); select(item)"
                            >
                                <mat-icon
                                    class="icon-size-5 mr-3 text-secondary shrink-0"
                                    [svgIcon]="item.icon || 'feather:file'"
                                ></mat-icon>
                                <div class="flex flex-col min-w-0 flex-auto">
                                    <span
                                        class="truncate text-[14px] font-medium leading-snug text-gray-800 dark:text-gray-100"
                                        >{{ item.title }}</span
                                    >
                                    @if (item.subtitle) {
                                        <span
                                            class="truncate text-[13px] leading-snug text-secondary mt-0.5"
                                            >{{ item.subtitle }}</span
                                        >
                                    }
                                </div>
                                @if (item.group) {
                                    <span
                                        class="ml-2.5 shrink-0 text-[12px] px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-secondary"
                                        >{{ item.group }}</span
                                    >
                                }
                            </div>
                        }
                    </div>
                    <div
                        class="flex items-center justify-between px-4 py-2 border-t border-gray-200 dark:border-gray-700 text-[12.5px] text-secondary bg-gray-50/70 dark:bg-gray-900"
                    >
                        <span>Phím lên/xuống để chọn · Enter để mở</span>
                        <span>Esc để đóng</span>
                    </div>
                </div>
            }
        </div>
        }
    `,
})
export class QuickSearchComponent implements OnInit, OnDestroy {
    @Input() mode: 'bar' | 'icon' = 'bar';
    @ViewChild('headerSearchInput')
    headerSearchInput: ElementRef<HTMLInputElement>;
    @ViewChild('mobileSearchInput')
    mobileSearchInput: ElementRef<HTMLInputElement>;
    @ViewChild('mobileSearchDialogTpl')
    mobileSearchDialogTpl: TemplateRef<any>;
    @ViewChild('resultsBox') resultsBox: ElementRef<HTMLElement>;

    private _mobileDialogRef: MatDialogRef<any> | null = null;

    query: string = '';
    isOpen: boolean = false;
    isLoadingData: boolean = false;
    results: QuickSearchEntry[] = [];
    activeIndex: number = 0;

    private _navigation: any = null;
    private _user: User | null = null;
    private _isPro: boolean = false;

    // Cache dữ liệu người dùng để tìm tức thì theo tên miền, bài viết, lịch việc, link, xu hướng
    private _cachedUsername: string = '';
    private _lastPreloadAt: number = 0;
    private _preloadInFlight: boolean = false;
    private _domains: any[] = [];
    private _articlesMap: Map<string, any> = new Map<string, any>();
    private _tasks: any[] = [];
    private _collections: any[] = [];
    private _linksMap: Map<string, any> = new Map<string, any>();
    private _facePostsMap: Map<string, any> = new Map<string, any>();

    private _liveQuery$: Subject<string> = new Subject<string>();
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private _elRef: ElementRef<HTMLElement>,
        private _router: Router,
        private _navigationService: NavigationService,
        private _userService: UserService,
        private _licenseStateService: LicenseStateService,
        private _multiAccountService: MultiAccountService,
        private _domainService: DomainService,
        private _crawlService: CrawlService,
        private _tasksService: TasksService,
        private _logService: LogService,
        private _transloco: TranslocoService,
        private _toastr: ToastrService,
        private _cd: ChangeDetectorRef,
        private _dialog: MatDialog,
    ) {}

    ngOnInit(): void {
        this._isPro = this._licenseStateService.isPro();

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this._isPro = !!state?.valid;
            });

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user) => {
                const prevName = this._user?.name;
                this._user = user;
                if (user?.name && user.name !== prevName) {
                    this._lastPreloadAt = 0;
                }
                if (this.isOpen) {
                    this.ensureUserDataLoaded();
                    this.refreshResults(false);
                }
            });

        this._navigationService.navigation$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((navigation) => {
                this._navigation = navigation;
                if (this.isOpen) {
                    this.refreshResults(false);
                }
            });

        this._router.events
            .pipe(
                filter((ev) => ev instanceof NavigationStart),
                takeUntil(this._unsubscribeAll),
            )
            .subscribe(() => {
                this.closeDropdown();
            });

        // Tìm sâu trên server khi người dùng gõ từ khóa >= 2 ký tự
        this._liveQuery$
            .pipe(
                debounceTime(260),
                distinctUntilChanged(),
                switchMap((rawKw) => {
                    const kw = String(rawKw || '').trim();
                    const username = this.getCurrentUsername();
                    if (kw.length < 2 || !username) {
                        return of(null);
                    }
                    this.isLoadingData = true;
                    this._cd.markForCheck();

                    const canData = this._userService.canAccessDataCollection(
                        this._user,
                    );
                    return forkJoin({
                        articles: this._crawlService
                            .archive({
                                username,
                                keyword: kw,
                                page: {
                                    pageNumber: 0,
                                    size: 25,
                                    totalElements: 0,
                                    totalPages: 0,
                                },
                                bookmark: null,
                            })
                            .pipe(catchError(() => of(null))),
                        links: this._logService
                            .fetch({
                                username,
                                keyword: kw,
                                page: {
                                    pageNumber: 0,
                                    size: 20,
                                    totalElements: 0,
                                    totalPages: 0,
                                },
                                bookmark: null,
                            })
                            .pipe(catchError(() => of(null))),
                        trends: canData
                            ? this._crawlService
                                  .facePosts({
                                      username,
                                      keyword: kw,
                                      page: {
                                          pageNumber: 0,
                                          size: 15,
                                          totalElements: 0,
                                          totalPages: 0,
                                      },
                                      bookmark: null,
                                  })
                                  .pipe(catchError(() => of(null)))
                            : of(null),
                    });
                }),
                takeUntil(this._unsubscribeAll),
            )
            .subscribe((bundle) => {
                if (bundle) {
                    this.ingestArticles(extractDocs(bundle.articles));
                    this.ingestLinks(extractDocs(bundle.links));
                    this.ingestFacePosts(extractDocs(bundle.trends));
                }
                if (!this._preloadInFlight) {
                    this.isLoadingData = false;
                }
                if (this.isOpen) {
                    this.refreshResults(false);
                }
            });
    }

    ngOnDestroy(): void {
        if (this._mobileDialogRef) {
            this._mobileDialogRef.close();
            this._mobileDialogRef = null;
        }
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    @HostListener('window:keydown', ['$event'])
    onGlobalKeydown(event: KeyboardEvent): void {
        if (this.mode !== 'bar') return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            const input = this.headerSearchInput?.nativeElement;
            if (input) {
                input.focus();
                input.select();
            }
            this.openDropdown();
        }
    }

    @HostListener('document:mousedown', ['$event'])
    onDocumentMouseDown(event: MouseEvent): void {
        if (this.mode !== 'bar' || !this.isOpen) return;
        const target = event.target as Node | null;
        if (target && !this._elRef.nativeElement.contains(target)) {
            this.closeDropdown();
        }
    }

    onFocus(): void {
        this.openDropdown();
    }

    onQueryChange(): void {
        if (!this.isOpen) {
            this.isOpen = true;
        }
        this.ensureUserDataLoaded();
        this.refreshResults(true);
        this._liveQuery$.next(this.query);
    }

    clearSearch(): void {
        this.query = '';
        this._liveQuery$.next('');
        this.refreshResults(true);
        (this.mode === 'icon'
            ? this.mobileSearchInput
            : this.headerSearchInput
        )?.nativeElement?.focus();
    }

    openMobileDialog(): void {
        if (!this.mobileSearchDialogTpl || this._mobileDialogRef) return;
        this.openDropdown();
        this._mobileDialogRef = this._dialog.open(this.mobileSearchDialogTpl, {
            width: '90vw',
            maxWidth: '90vw',
            height: '90vh',
            maxHeight: '90dvh',
            panelClass: 'qs-mobile-dialog-panel',
            autoFocus: false,
            restoreFocus: false,
        });
        this._mobileDialogRef
            .afterOpened()
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                setTimeout(() => this.mobileSearchInput?.nativeElement?.focus(), 60);
            });
        this._mobileDialogRef
            .afterClosed()
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this._mobileDialogRef = null;
                this.isOpen = false;
                this._cd.markForCheck();
            });
    }

    openDropdown(): void {
        this.isOpen = true;
        this.ensureUserDataLoaded();
        this.refreshResults(false);
    }

    closeDropdown(): void {
        if (this._mobileDialogRef) {
            this._mobileDialogRef.close();
            this._mobileDialogRef = null;
        }
        if (!this.isOpen) return;
        this.isOpen = false;
        this._cd.markForCheck();
    }

    onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            this.closeDropdown();
            this.headerSearchInput?.nativeElement?.blur();
            return;
        }
        if (!this.isOpen) {
            this.openDropdown();
        }
        const total = this.results.length;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (total) this.activeIndex = (this.activeIndex + 1) % total;
            this.scrollActiveIntoView();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (total) {
                this.activeIndex = (this.activeIndex - 1 + total) % total;
            }
            this.scrollActiveIntoView();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const item = this.results[this.activeIndex];
            if (item) {
                this.select(item);
            }
        }
    }

    private getCurrentUsername(): string {
        if (this._user?.name) return this._user.name;
        const sessionUser: any =
            this._multiAccountService.getItem('user') ||
            this._multiAccountService.getItem('profile');
        if (sessionUser?.name || sessionUser?.username) {
            return sessionUser.name || sessionUser.username;
        }
        try {
            const ls = localStorage.getItem('username');
            if (ls) return ls;
        } catch (_) {}
        return (
            this._multiAccountService.getItem('username') ||
            this._multiAccountService.currentAccountId ||
            'admin'
        );
    }

    private ensureUserDataLoaded(): void {
        const username = this.getCurrentUsername();
        if (!username) return;
        const now = Date.now();
        if (
            this._preloadInFlight ||
            (this._cachedUsername === username &&
                now - this._lastPreloadAt < 60_000)
        ) {
            return;
        }

        if (this._cachedUsername !== username) {
            this._domains = [];
            this._articlesMap.clear();
            this._tasks = [];
            this._collections = [];
            this._linksMap.clear();
            this._facePostsMap.clear();
            this._cachedUsername = username;
        }

        this._preloadInFlight = true;
        this.isLoadingData = true;
        const currentYear = new Date().getFullYear();
        const canData = this._userService.canAccessDataCollection(this._user);

        forkJoin({
            domains: this._domainService
                .fetch({ username, accountUsername: username })
                .pipe(catchError(() => of(null))),
            articles: this._crawlService
                .archive({
                    username,
                    keyword: '',
                    page: {
                        pageNumber: 0,
                        size: 150,
                        totalElements: 0,
                        totalPages: 0,
                    },
                    bookmark: null,
                })
                .pipe(catchError(() => of(null))),
            tasks: this._tasksService
                .fetch({
                    username,
                    year: currentYear,
                    targetYear: currentYear,
                })
                .pipe(catchError(() => of(null))),
            collections: this._crawlService
                .linkCollections({
                    username,
                    page: { size: 100 },
                    includeUuid: false,
                })
                .pipe(catchError(() => of(null))),
            links: this._logService
                .fetch({
                    username,
                    keyword: '',
                    page: {
                        pageNumber: 0,
                        size: 100,
                        totalElements: 0,
                        totalPages: 0,
                    },
                    bookmark: null,
                })
                .pipe(catchError(() => of(null))),
            trends: canData
                ? this._crawlService
                      .facePosts({
                          username,
                          keyword: '',
                          page: {
                              pageNumber: 0,
                              size: 60,
                              totalElements: 0,
                              totalPages: 0,
                          },
                          bookmark: null,
                      })
                      .pipe(catchError(() => of(null)))
                : of(null),
        })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res) => {
                    const domList = extractDocs(res.domains);
                    if (domList.length > 0) {
                        this._domains = domList;
                    }
                    this.ingestArticles(extractDocs(res.articles));
                    const taskList = extractDocs(res.tasks);
                    if (taskList.length > 0) {
                        this._tasks = taskList;
                    }
                    const colList = extractDocs(res.collections);
                    if (colList.length > 0) {
                        this._collections = colList;
                    }
                    this.ingestLinks(extractDocs(res.links));
                    this.ingestFacePosts(extractDocs(res.trends));

                    this._lastPreloadAt = Date.now();
                    this._preloadInFlight = false;
                    this.isLoadingData = false;
                    if (this.isOpen) {
                        this.refreshResults(false);
                    }
                },
                error: () => {
                    this._preloadInFlight = false;
                    this.isLoadingData = false;
                    this._cd.markForCheck();
                },
            });
    }

    private ingestArticles(docs: any[]): void {
        for (const d of docs || []) {
            const key = String(d?.uuid || d?._id || d?.id || '').trim();
            if (key) {
                this._articlesMap.set(key, d);
            }
        }
    }

    private ingestLinks(docs: any[]): void {
        for (const d of docs || []) {
            const key = String(d?._id || d?.id || d?.link || '').trim();
            if (key && d?.link) {
                this._linksMap.set(key, d);
            }
        }
    }

    private ingestFacePosts(docs: any[]): void {
        for (const d of docs || []) {
            const key = String(d?._id || d?.id || d?.uuid || '').trim();
            if (key && d?.text) {
                this._facePostsMap.set(key, d);
            }
        }
    }

    private scrollActiveIntoView(): void {
        setTimeout(() => {
            const el = this.resultsBox?.nativeElement?.querySelector(
                `[data-qs-index="${this.activeIndex}"]`,
            ) as HTMLElement | null;
            el?.scrollIntoView({ block: 'nearest' });
        });
    }

    private refreshResults(resetIndex: boolean): void {
        const tokens = normalizeSearchText(this.query)
            .split(/\s+/)
            .filter(Boolean);

        if (tokens.length === 0) {
            // Khi chưa gõ gì: hiện danh sách Chức năng + Tên miền của người dùng cho gọn
            const features = this.buildFeatureEntries();
            const domains = this.buildDomainEntries();
            this.results = [...domains.slice(0, 8), ...features].slice(0, 30);
        } else {
            const allEntries = [
                ...this.buildDomainEntries(),
                ...this.buildFeatureEntries(),
                ...this.buildArticleEntries(),
                ...this.buildTaskEntries(),
                ...this.buildCollectionEntries(),
                ...this.buildLinkEntries(),
                ...this.buildTrendEntries(),
            ];

            const kindBonus: Record<QuickSearchEntry['kind'], number> = {
                domain: 3,
                feature: 2,
                article: 2,
                task: 1,
                collection: 1,
                link: 1,
                trend: 0,
            };

            this.results = allEntries
                .filter((e) => tokens.every((t) => e.haystack.includes(t)))
                .map((e) => {
                    let score = kindBonus[e.kind] || 0;
                    for (const t of tokens) {
                        if (e.titleNorm === t) score += 8;
                        else if (e.titleNorm.startsWith(t)) score += 5;
                        else if (e.titleNorm.includes(t)) score += 3;
                        else score += 1;
                    }
                    return { e, score };
                })
                .sort((a, b) => b.score - a.score)
                .slice(0, 45)
                .map((x) => x.e);
        }

        if (resetIndex) {
            this.activeIndex = 0;
        } else if (this.activeIndex >= this.results.length) {
            this.activeIndex = Math.max(0, this.results.length - 1);
        }
        this._cd.markForCheck();
    }

    select(item: QuickSearchEntry): void {
        this.closeDropdown();
        this.headerSearchInput?.nativeElement?.blur();

        if (item.externalLink) {
            window.open(item.link, '_blank');
            return;
        }

        if (item.requirePro && !this._isPro) {
            this._toastr.warning(
                `Tính năng "${item.title}" dành cho tài khoản Pro. Vui lòng thanh toán nâng cấp tài khoản lên Pro để sử dụng.`,
            );
            this._router.navigate(['/settings'], {
                queryParams: { tab: 'active' },
            });
            return;
        }

        const targetQueryParams =
            item.kind === 'trend'
                ? {
                      ...(item.queryParams || {}),
                      ...(String(this.query || '').trim()
                          ? { keyword: String(this.query || '').trim() }
                          : {}),
                  }
                : item.queryParams;

        if (item.commands && item.commands.length > 0) {
            this._router.navigate(
                item.commands,
                targetQueryParams
                    ? { queryParams: targetQueryParams }
                    : undefined,
            );
            return;
        }

        if (targetQueryParams && Object.keys(targetQueryParams).length > 0) {
            this._router.navigate([item.link], {
                queryParams: targetQueryParams,
            });
            return;
        }
        this._router.navigateByUrl(item.link);
    }

    private translate(key: any, fallback: string = ''): string {
        const raw = String(key ?? '').trim();
        if (!raw) return fallback;
        try {
            const out = this._transloco.translate(raw);
            if (!out || out === raw) {
                return fallback || raw;
            }
            return out;
        } catch (_) {
            return fallback || raw;
        }
    }

    private buildDomainEntries(): QuickSearchEntry[] {
        if (!this._domains.length) return [];
        const username = this.getCurrentUsername();
        const localTypes = readLocalDomainTypes(username);
        const settingsTypes = getSettings()?.domainTypes || {};
        const out: QuickSearchEntry[] = [];
        const seen = new Set<string>();

        for (const d of this._domains) {
            const rawDom = String(d?.domain || '').trim();
            if (!rawDom) continue;
            const normKey = rawDom.toLowerCase();
            if (seen.has(normKey)) continue;
            seen.add(normKey);

            const resolvedType = resolveDomainTypeFrom(
                rawDom,
                localTypes,
                settingsTypes,
                d?.domainType,
            );
            const meta = getDomainTypeMeta(resolvedType, rawDom);
            const displayName = String(d?.name || '').trim();
            const title =
                displayName && displayName.toLowerCase() !== normKey
                    ? `${displayName} (${rawDom})`
                    : rawDom;
            const subtitle = [
                meta.label,
                d?.note ? String(d.note).trim() : 'Quản lý cấu hình tên miền',
            ]
                .filter(Boolean)
                .join(' · ');

            out.push({
                kind: 'domain',
                title,
                subtitle,
                group: 'Tên miền',
                icon: meta.icon || 'feather:globe',
                link: '/settings',
                queryParams: { tab: 'domain' },
                titleNorm: normalizeSearchText(`${rawDom} ${displayName}`),
                haystack: normalizeSearchText(
                    `${rawDom} ${displayName} ${meta.label} ${d?.note || ''} ${d?.writingStyle || ''} ten mien domain`,
                ),
            });
        }
        return out;
    }

    private buildArticleEntries(): QuickSearchEntry[] {
        if (!this._articlesMap.size) return [];
        const username = this.getCurrentUsername();
        const out: QuickSearchEntry[] = [];

        for (const doc of this._articlesMap.values()) {
            const uuid = String(doc?.uuid || '').trim();
            if (!uuid) continue;
            const title = String(doc?.title || '').trim() || uuid;
            const dom = String(doc?.domain || '').trim();
            const subtitle = [dom, 'Mở bài viết trong trình soạn thảo']
                .filter(Boolean)
                .join(' · ');

            out.push({
                kind: 'article',
                title,
                subtitle,
                group: 'Bài viết',
                icon: 'feather:file-text',
                link: `/ai-writer/${username}/${uuid}`,
                commands: ['/ai-writer', username, uuid],
                titleNorm: normalizeSearchText(title),
                haystack: normalizeSearchText(
                    `${title} ${dom} ${doc?.url || ''} ${uuid} bai viet tac vu`,
                ),
            });
        }
        return out;
    }

    private buildTaskEntries(): QuickSearchEntry[] {
        if (!this._tasks.length) return [];
        const username = this.getCurrentUsername();
        const canAuto = this._userService.canAccessAutomation(this._user);
        const out: QuickSearchEntry[] = [];

        for (const t of this._tasks) {
            const name = String(t?.name || t?.title || '').trim();
            if (!name) continue;
            const dom = String(
                t?.domain_id || t?.domain || t?.domainName || '',
            ).trim();
            const articleUuid = String(t?.article_uuid || '').trim();
            const isDone = !!(
                t?.done ||
                t?.isDone ||
                t?.completed ||
                t?.status === 'done'
            );
            const subtitle = [
                dom,
                isDone ? 'Đã hoàn thành' : 'Công việc trong lịch viết bài',
            ]
                .filter(Boolean)
                .join(' · ');

            if (articleUuid) {
                out.push({
                    kind: 'task',
                    title: name,
                    subtitle,
                    group: 'Lịch viết bài',
                    icon: 'feather:calendar',
                    link: `/ai-writer/${username}/${articleUuid}`,
                    commands: ['/ai-writer', username, articleUuid],
                    titleNorm: normalizeSearchText(name),
                    haystack: normalizeSearchText(
                        `${name} ${dom} ${t?.note || ''} lich viet bai cong viec`,
                    ),
                });
            } else if (canAuto) {
                out.push({
                    kind: 'task',
                    title: name,
                    subtitle,
                    group: 'Lịch viết bài',
                    icon: 'feather:calendar',
                    link: '/schedule',
                    queryParams: dom ? { domain: dom } : undefined,
                    requirePro: true,
                    titleNorm: normalizeSearchText(name),
                    haystack: normalizeSearchText(
                        `${name} ${dom} ${t?.note || ''} lich viet bai cong viec`,
                    ),
                });
            }
        }
        return out;
    }

    private buildCollectionEntries(): QuickSearchEntry[] {
        if (!this._collections.length) return [];
        const canSeo = this._userService.canAccessSeoAnalytics(this._user);
        const canData = this._userService.canAccessDataCollection(this._user);
        if (!canSeo && !canData) return [];

        const targetLink = canData ? '/face2node' : '/links';
        const out: QuickSearchEntry[] = [];

        for (const col of this._collections) {
            const title = String(col?.title || '').trim();
            if (!title) continue;
            const count = Array.isArray(col?.ids) ? col.ids.length : 0;
            out.push({
                kind: 'collection',
                title,
                subtitle: `Bộ sưu tập · ${count} link nguồn`,
                group: 'Bộ sưu tập',
                icon: 'feather:folder',
                link: targetLink,
                requirePro: true,
                titleNorm: normalizeSearchText(title),
                haystack: normalizeSearchText(`${title} bo suu tap collection`),
            });
        }
        return out;
    }

    private buildLinkEntries(): QuickSearchEntry[] {
        if (!this._linksMap.size) return [];
        const canSeo = this._userService.canAccessSeoAnalytics(this._user);
        const canData = this._userService.canAccessDataCollection(this._user);
        if (!canSeo && !canData) return [];

        const out: QuickSearchEntry[] = [];
        for (const lnk of this._linksMap.values()) {
            const url = String(lnk?.link || '').trim();
            if (!url) continue;
            const rawTitle = String(lnk?.title || '').trim();
            const title = rawTitle && rawTitle !== url ? rawTitle : url;
            const isTrendUrl = /facebook\.com|fb\.com|netflix\.com/i.test(url);
            const targetLink =
                isTrendUrl && canData
                    ? '/face2node'
                    : canSeo
                      ? '/links'
                      : '/face2node';

            out.push({
                kind: 'link',
                title,
                subtitle: url,
                group: 'Link nguồn',
                icon: 'feather:link',
                link: targetLink,
                requirePro: true,
                titleNorm: normalizeSearchText(`${rawTitle} ${url}`),
                haystack: normalizeSearchText(`${rawTitle} ${url} link nguon`),
            });
        }
        return out;
    }

    private buildTrendEntries(): QuickSearchEntry[] {
        if (!this._facePostsMap.size) return [];
        if (!this._userService.canAccessDataCollection(this._user)) return [];

        const out: QuickSearchEntry[] = [];
        for (const p of this._facePostsMap.values()) {
            const fullText = String(p?.text || '').trim();
            if (!fullText) continue;
            const firstLine =
                fullText
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .find(Boolean) || fullText;
            const title =
                firstLine.length > 90
                    ? `${firstLine.slice(0, 90)}...`
                    : firstLine;
            const postId = String(p?._id || p?.id || p?.uuid || '').trim();
            const authorName = String(p?.author?.name || '').trim();
            const src = String(p?.sourceUrl || p?.source_url || '').trim();
            const colId = String(p?.facegroup || p?.collectionId || p?.collection_id || '').trim();
            const subtitle =
                [authorName, src].filter(Boolean).join(' · ') ||
                'Bài viết quét xu hướng';

            const queryParams: Record<string, any> = {};
            if (postId) queryParams['postId'] = postId;
            if (colId) queryParams['collection'] = colId;
            if (src) queryParams['link'] = src;

            out.push({
                kind: 'trend',
                title,
                subtitle,
                group: 'Xu hướng',
                icon: 'feather:radio',
                link: '/face2node',
                queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,
                requirePro: true,
                titleNorm: normalizeSearchText(title),
                haystack: normalizeSearchText(
                    `${fullText.slice(0, 600)} ${authorName} ${src} xu huong trend`,
                ),
            });
        }
        return out;
    }

    private buildFeatureEntries(): QuickSearchEntry[] {
        const entries: QuickSearchEntry[] = [];
        const seen = new Set<string>();

        const pushEntry = (opts: {
            title: string;
            subtitle?: string;
            group?: string;
            icon?: string;
            link: string;
            queryParams?: Record<string, any>;
            externalLink?: boolean;
            requirePro?: boolean;
            keywords?: string;
        }) => {
            const cleanLink = String(opts.link || '').trim();
            if (!cleanLink) return;
            const qpKey = opts.queryParams
                ? '?' +
                  Object.keys(opts.queryParams)
                      .sort()
                      .map((k) => `${k}=${opts.queryParams![k]}`)
                      .join('&')
                : '';
            const dedupKey = `${cleanLink}${qpKey}`;
            if (seen.has(dedupKey)) return;
            seen.add(dedupKey);

            const title = String(opts.title || '').trim() || cleanLink;
            const subtitle = String(opts.subtitle || '').trim();
            const group = String(opts.group || '').trim();
            entries.push({
                kind: 'feature',
                title,
                subtitle,
                group,
                icon: opts.icon || 'feather:file',
                link: cleanLink,
                queryParams: opts.queryParams,
                externalLink: !!opts.externalLink,
                requirePro: !!opts.requirePro,
                titleNorm: normalizeSearchText(title),
                haystack: normalizeSearchText(
                    `${title} ${subtitle} ${group} ${cleanLink} ${qpKey} ${opts.keywords || ''}`,
                ),
            });
        };

        // 1. Lấy các mục từ cây điều hướng chính
        const navSource: any[] =
            this._navigation?.default?.length > 0
                ? this._navigation.default
                : this._navigation?.compact || [];

        const walk = (items: any[], group: string) => {
            for (const item of items || []) {
                if (!item) continue;
                if (typeof item.hidden === 'function') {
                    try {
                        if (item.hidden(item)) continue;
                    } catch (_) {}
                }
                const hasChildren =
                    Array.isArray(item.children) && item.children.length > 0;
                const title = this.translate(item.title);
                const link = Array.isArray(item.link)
                    ? item.link.join('/')
                    : String(item.link || '');

                if (link && !hasChildren) {
                    pushEntry({
                        title,
                        subtitle: this.translate(item.subtitle),
                        group,
                        icon: item.icon || 'feather:file',
                        link,
                        externalLink: !!item.externalLink,
                    });
                }
                if (hasChildren) {
                    walk(item.children, title || group);
                }
            }
        };
        walk(navSource, '');

        // 2. Bổ sung toàn bộ công cụ & trang chuyên biệt trong Bộ công cụ / Cài đặt (theo quyền tài khoản)
        const user = this._user;
        const hasPurchased = this._userService.hasPurchasedGroup(user);
        const canData = this._userService.canAccessDataCollection(user);
        const canChatbot = this._userService.canAccessChatbot(user);
        const canAuto = this._userService.canAccessAutomation(user);
        const canSeo = this._userService.canAccessSeoAnalytics(user);
        const canAffiliate = this._userService.canAccessAffiliate(user);

        pushEntry({
            title: this.translate('app.tasks', 'Viết bài AI'),
            subtitle: this.translate(
                'app.tools_tasks_desc',
                'Soạn thảo và tối ưu bài viết bằng AI',
            ),
            group: 'Công cụ',
            icon: 'feather:edit-3',
            link: '/ai-writer',
            keywords: 'viet bai ai writer content soan thao tac vu',
        });

        pushEntry({
            title: this.translate('app.domain', 'Quản lý tên miền'),
            subtitle: this.translate(
                'app.manage_your_active_domains',
                'Cấu hình website, kênh mạng xã hội và chỉ tiêu',
            ),
            group: 'Cài đặt',
            icon: 'feather:globe',
            link: '/settings',
            queryParams: { tab: 'domain' },
            keywords: 'ten mien domain website facebook tiktok youtube cau hinh',
        });

        pushEntry({
            title: this.translate('app.sitemap', 'Sitemap & Nhập dữ liệu'),
            subtitle: this.translate(
                'app.tools_sitemap_desc',
                'Quét và nhập cấu trúc bài viết từ sitemap',
            ),
            group: 'Công cụ',
            icon: 'feather:git-merge',
            link: '/import',
            keywords: 'sitemap import nhap bai',
        });

        pushEntry({
            title: this.translate('app.dictionary', 'Từ điển đồng nghĩa'),
            subtitle: this.translate(
                'app.lookup_define_vietnamese_words',
                'Tra cứu từ vựng và từ đồng nghĩa tiếng Việt',
            ),
            group: 'Công cụ',
            icon: 'feather:type',
            link: '/synonym',
            keywords: 'tu dien synonym dong nghia',
        });

        pushEntry({
            title: this.translate('app.design', 'Thiết kế ảnh AI'),
            subtitle: this.translate(
                'app.create_high_quality_image',
                'Tạo hình ảnh minh họa chất lượng cao bằng AI',
            ),
            group: 'Công cụ',
            icon: 'feather:image',
            link: '/ai-image',
            keywords: 'anh hinh thiet ke ai image thumbnail',
        });

        pushEntry({
            title: this.translate('app.report', 'Báo cáo & Đề xuất SEO'),
            subtitle: this.translate(
                'app.report_analytics_desc',
                'Search Console, Google Analytics 4, PageSpeed và AI làm SEO',
            ),
            group: 'SEO & Phân tích',
            icon: 'feather:pie-chart',
            link: '/gscr',
            keywords: 'bao cao seo gsc search console ga4 analytics pagespeed',
        });

        if (canData) {
            pushEntry({
                title: this.translate('app.trending', 'Bắt kịp xu hướng'),
                subtitle: this.translate(
                    'app.auto_scan_search_trends_from_facebo',
                    'Quét và phân tích xu hướng từ Facebook, Netflix',
                ),
                group: 'Công cụ nâng cao',
                icon: 'feather:radio',
                link: '/face2node',
                requirePro: true,
                keywords: 'xu huong trend facebook netflix face2node quet bai',
            });

            pushEntry({
                title: this.translate('app.collect', 'Thu thập dữ liệu'),
                subtitle: this.translate(
                    'app.collect_phone_number_email',
                    'Thu thập nội dung, số điện thoại, email',
                ),
                group: 'Công cụ nâng cao',
                icon: 'feather:package',
                link: '/ai-crawl',
                requirePro: true,
                keywords: 'thu thap du lieu crawl cao bai',
            });
        }

        if (canSeo) {
            pushEntry({
                title: this.translate(
                    'app.check_seo',
                    'Bộ sưu tập Link & Kiểm tra SEO',
                ),
                subtitle: this.translate(
                    'app.your_great_link_collection',
                    'Quản lý bộ sưu tập link nguồn và kiểm tra SEO',
                ),
                group: 'SEO & Phân tích',
                icon: 'mat_outline:ads_click',
                link: '/links',
                requirePro: true,
                keywords: 'bo suu tap link check seo kiem tra',
            });
        }

        if (canAffiliate) {
            pushEntry({
                title: 'Affiliate (Shopee & Lazada)',
                subtitle:
                    'Quản lý sản phẩm, gắn link và đồng bộ tiếp thị liên kết',
                group: 'Tiếp thị liên kết',
                icon: 'feather:shopping-bag',
                link: '/settings',
                queryParams: { tab: 'affiliate' },
                requirePro: true,
                keywords: 'affiliate shopee lazada tiep thi lien ket san pham',
            });
        }

        if (canAuto) {
            pushEntry({
                title: 'Lịch viết bài',
                subtitle:
                    'Lên tác vụ viết bài chi tiết cho website theo thời gian',
                group: 'Tự động hóa',
                icon: 'feather:calendar',
                link: '/schedule',
                requirePro: true,
                keywords: 'lich viet bai schedule ke hoach amxh',
            });
        }

        if (canChatbot) {
            pushEntry({
                title: this.translate('app.chatbot', 'Chatbot AI'),
                subtitle: this.translate(
                    'app.create_chatbot_for_business',
                    'Tạo và quản lý kịch bản Chatbot cho doanh nghiệp',
                ),
                group: 'Công cụ nâng cao',
                icon: 'feather:message-square',
                link: '/chatbot',
                requirePro: true,
                keywords: 'chatbot tin nhan tu dong',
            });
        }

        if (hasPurchased) {
            pushEntry({
                title: this.translate('app.download', 'Tải video đa nền tảng'),
                subtitle: this.translate(
                    'app.download_all_videos_from',
                    'Tải video từ YouTube, TikTok, Facebook...',
                ),
                group: 'Công cụ nâng cao',
                icon: 'feather:youtube',
                link: '/all-tube',
                requirePro: true,
                keywords: 'tai video download youtube tiktok all-tube',
            });

            pushEntry({
                title: this.translate(
                    'app.increase_traffic',
                    'Tăng traffic & Hồ sơ trình duyệt',
                ),
                subtitle: this.translate(
                    'app.improve_keyword_quality_and',
                    'Quản lý profile trình duyệt và cải thiện thứ hạng từ khóa',
                ),
                group: 'SEO & Phân tích',
                icon: 'feather:trending-up',
                link: '/profiles',
                requirePro: true,
                keywords: 'tang traffic gologin profiles trinh duyet',
            });

            pushEntry({
                title: 'Chuyển văn bản thành giọng nói (TTS)',
                subtitle: 'Tạo giọng đọc AI tự nhiên từ văn bản',
                group: 'Âm thanh & Video',
                icon: 'feather:mic',
                link: '/ai-text2speech',
                requirePro: true,
                keywords: 'tts text to speech giong noi doc van ban txt2voice',
            });

            pushEntry({
                title: 'Dựng kịch bản Video AI (Voice2Video)',
                subtitle: 'Biên tập kịch bản, lồng tiếng và tạo video tự động',
                group: 'Âm thanh & Video',
                icon: 'feather:video',
                link: '/voice2video',
                requirePro: true,
                keywords: 'voice2video video2content kich ban dung phim',
            });
        }

        return entries;
    }
}
