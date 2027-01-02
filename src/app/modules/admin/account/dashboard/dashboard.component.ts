import {
    Component,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    ViewChild,
    TemplateRef,
    ChangeDetectorRef,
    ChangeDetectionStrategy,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { FuseConfigService } from '@fuse/services/config/config.service';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { UserClientService } from 'app/_services/user';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { CrawlService } from 'app/_services/crawl';
import { Subject, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { FuseSplashScreenService } from '@fuse/services/splash-screen/splash-screen.service';
import { MatDialog } from '@angular/material/dialog';
import {
    DomainService,
    DOMAIN_TYPE_OPTIONS,
    DomainTypeKey,
    DomainTypeOption,
    getDomainTypeMeta,
    inferDomainType,
    normalizeDomainType,
    readLocalDomainTypes,
    resolveDomainTypeFrom,
    collectPageSpeedApiKeys,
    isPageSpeedQuotaError,
} from 'app/_services/domain';
import { TasksService } from 'app/_services/tasks';
import { ToastrService } from 'ngx-toastr';
import { ArticlePasswordDialog } from '../../content/ai-writer/tools/article-password-dialog';
import * as CryptoJS from 'crypto-js';
import {
    tryDecryptWithMasterFallback,
    isMasterKey,
} from 'app/core/auth/crypto.helper';

import { getSettings, seedLocalSettingsIfUninitialized, isAutoSaveLocalEnabled } from 'app/_services/user-settings.service';

@Component({
    selector: 'dashboard',
    templateUrl: './dashboard.component.html',
    styleUrls: ['./dashboard.component.scss'],
    providers: [UserClientService, CrawlService, DomainService, TasksService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class DashboardComponent implements OnInit, OnDestroy {
    user: User;
    config: AppConfig;

    initialLoadCount: number = 0;
    isFirstAppLoad: boolean = false;

    checkInitialLoad() {
        this.initialLoadCount--;
        if (this.initialLoadCount <= 0 && this.isFirstAppLoad) {
            this._fuseSplashScreenService.hide();
            this.isFirstAppLoad = false;
        }
    }

    collections: any[] = [];
    videoProjects: any[] = [];
    totalVideoProjects: number = 0;
    private profileSyncInterval: any = null;
    statistics: any = null;

    // Dữ liệu block Domains & thống kê tiến độ công việc theo từng domain
    domainTasks: any[] = [];
    domainTasksLoading: boolean = false;
    selectedTaskMonth: string = String(new Date().getMonth() + 1);
    domainTypes: Record<string, DomainTypeKey> = getSettings()?.domainTypes || {};
    readonly domainTypeOptions: DomainTypeOption[] = DOMAIN_TYPE_OPTIONS;
    selectedDomainTypeFilter: string = 'all';
    domainProgressCards: Array<{
        domain: string;
        name: string;
        domainType: DomainTypeKey;
        domainTypeLabel: string;
        domainTypeBadgeClass: string;
        domainTypeIcon: string;
        domainTypeIconClass: string;
        totalTasks: number;
        doneTasks: number;
        pendingTasks: number;
        overdueTasks: number;
        remainingTasks: number;
        progressPercent: number;
        articlesCount: number;
        monthlyTarget: number;
        statusLabel: string;
        statusClass: string;
        accentColor: string;
        doneDash: number;
        overdueDash: number;
        pendingDash: number;
        overdueOffset: number;
        pendingOffset: number;
        note: string;
        writingStyle: string;
        ga4PropertyId: string;
    }> = [];
    // Chỉ hiển thị tối đa 12 domain đang hoạt động (ưu tiên domain có việc / có bài viết lên trước)
    readonly maxVisibleDomainCards = 12;

    get filteredDomainProgressCards() {
        if (!this.selectedDomainTypeFilter || this.selectedDomainTypeFilter === 'all') {
            return this.domainProgressCards;
        }
        return this.domainProgressCards.filter((c) => c.domainType === this.selectedDomainTypeFilter);
    }

    get visibleDomainProgressCards() {
        return this.filteredDomainProgressCards.slice(0, this.maxVisibleDomainCards);
    }

    get hiddenDomainProgressCount(): number {
        return Math.max(0, this.filteredDomainProgressCards.length - this.maxVisibleDomainCards);
    }
    totalDomainTasksCount: number = 0;
    totalDomainDoneCount: number = 0;
    totalDomainOverdueCount: number = 0;
    overallDomainTaskPercent: number = 0;
    readonly donutCircumference: number = 2 * Math.PI * 26;

    // Dialog Tổng kết 1 năm làm việc (Tháng 1–12) & Tình trạng sức khỏe Domain (GSC, PageSpeed, GA4)
    private _yearlySummaryDialogRef: any = null;
    private _yearlySummaryReqId = 0;
    private _healthCache = new Map<string, any>();
    yearlySummaryDomain: string = '';
    yearlySummaryTypeLabel: string = 'Website';
    yearlySummaryGa4PropertyId: string = '';
    yearlySummaryYear: number = new Date().getFullYear();
    yearlySummaryIsWebDomain: boolean = true;
    yearlySummaryLoadingTasks: boolean = false;
    yearlySummaryMonths: Array<{
        month: number;
        label: string;
        totalTasks: number;
        doneTasks: number;
        pendingTasks: number;
        overdueTasks: number;
        articlesCount: number;
        targetCount: number;
        percent: number;
    }> = [];
    yearlySummaryTotals = {
        totalTasks: 0,
        doneTasks: 0,
        pendingTasks: 0,
        overdueTasks: 0,
        taskPercent: 0,
        articlesCount: 0,
        targetCount: 0,
        targetPercent: 0,
        bestMonthLabel: '-',
        bestMonthDetail: '',
    };
    yearlySummaryChartOptions: any = null;
    gscChartRange: '7d' | '28d' | '3m' | 'year' = 'year';
    gscChartGranularity: 'day' | 'month' = 'day';
    gscChartMetrics: { clicks: boolean; impressions: boolean; ctr: boolean; position: boolean } = {
        clicks: true,
        impressions: true,
        ctr: false,
        position: false,
    };
    gscChartSummary = {
        clicks: 0,
        impressions: 0,
        ctr: 0,
        position: 0,
        rangeLabel: '',
    };
    gscChartOptions: any = null;
    gscBreakdownTab: 'queries' | 'pages' = 'queries';
    gscBreakdownLoading = false;
    gscTopQueries: Array<{ key: string; clicks: number; impressions: number; ctr: number; position: number }> = [];
    gscTopPages: Array<{ key: string; clicks: number; impressions: number; ctr: number; position: number }> = [];
    private _gscActiveSiteUrl = '';
    private _gscRangeStart = '';
    private _gscRangeEnd = '';
    private _gscBreakdownReqId = 0;

    healthGsc: {
        loading: boolean;
        loaded: boolean;
        error: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
        statusLabel: string;
        statusClass: string;
        dailyRows: Array<{
            date: string;
            clicks: number;
            impressions: number;
            ctr: number;
            position: number;
        }>;
    } = this._createEmptyGscHealth();

    healthPageSpeed: {
        loading: boolean;
        loaded: boolean;
        error: string;
        strategy: 'desktop' | 'mobile';
        performance: number | null;
        seo: number | null;
        bestPractices: number | null;
        accessibility: number | null;
        fcp: string;
        lcp: string;
        tbt: string;
        cls: string;
        statusLabel: string;
        statusClass: string;
    } = this._createEmptyPageSpeedHealth('desktop');

    healthGa: {
        loading: boolean;
        loaded: boolean;
        error: string;
        missingPropertyId: boolean;
        totalUsers: number;
        sessions: number;
        screenPageViews: number;
        engagementRate: number;
        statusLabel: string;
        statusClass: string;
    } = this._createEmptyGaHealth();

    totalArticles: number = 0;
    activeDomains: number = 0;
    avgArticles: number = 0;
    chartOptions: any = null;
    sparkline1: any = null;
    sparkline2: any = null;
    sparkline3: any = null;

    totalArticlesStatus: { text: string; color: string; icon: string } = {
        text: 'Tăng trưởng tốt',
        color: 'text-blue-600',
        icon: 'trending_up',
    };
    activeDomainsStatus: { text: string; color: string; icon: string } = {
        text: 'Cần tối ưu thêm',
        color: 'text-red-600',
        icon: 'trending_down',
    };
    avgArticlesStatus: { text: string; color: string; icon: string } = {
        text: 'Đạt mục tiêu',
        color: 'text-green-600',
        icon: 'trending_up',
    };

    domainTargets: { [key: string]: any } = getSettings()?.domainTargets || {};
    domainChartOptions: any;
    evalMonthToDisplay: number;

    progressCurrent: number = 0;
    progressTarget: number = 0;
    progressPercent: number = 0;
    progressStatus: { text: string; color: string; icon: string } = {
        text: '',
        color: '',
        icon: '',
    };

    @ViewChild('targetDialogTemplate') targetDialogTemplate: TemplateRef<any>;
    @ViewChild('domainYearlySummaryDialog') domainYearlySummaryDialog: TemplateRef<any>;

    getTargetFor(domain: string, month: number): number {
        if (!this.domainTargets) return 0;
        let target = this.domainTargets[domain];
        if (target === undefined) return 0;
        if (typeof target === 'number') return target; // Legacy compatibility

        let yearTarget = target[this.selectedYear];
        let legacyTarget = target[month]; // From old structure

        if (
            yearTarget &&
            yearTarget[month] !== undefined &&
            yearTarget[month] !== null
        )
            return yearTarget[month];
        if (
            legacyTarget !== undefined &&
            legacyTarget !== null &&
            typeof legacyTarget === 'number'
        )
            return legacyTarget;

        // Fallback backward...
        if (yearTarget) {
            for (let m = month - 1; m >= 1; m--) {
                if (yearTarget[m] !== undefined && yearTarget[m] !== null)
                    return yearTarget[m];
            }
        }

        // legacy fallback
        for (let m = month - 1; m >= 1; m--) {
            if (typeof target[m] === 'number') return target[m];
        }

        return 0;
    }

    selectedDomain: string = 'all';
    selectedMonth: string = 'all';
    selectedYear: number = new Date().getFullYear();
    availableDomains: string[] = [];
    allDomains: any[] = [];
    yearsList: number[] = [
        this.selectedYear - 3,
        this.selectedYear - 2,
        this.selectedYear - 1,
        this.selectedYear,
    ];
    monthsList: any[] = [
        { value: 'all', label: 'Tất cả các tháng' },
        { value: '1', label: 'Tháng 1' },
        { value: '2', label: 'Tháng 2' },
        { value: '3', label: 'Tháng 3' },
        { value: '4', label: 'Tháng 4' },
        { value: '5', label: 'Tháng 5' },
        { value: '6', label: 'Tháng 6' },
        { value: '7', label: 'Tháng 7' },
        { value: '8', label: 'Tháng 8' },
        { value: '9', label: 'Tháng 9' },
        { value: '10', label: 'Tháng 10' },
        { value: '11', label: 'Tháng 11' },
        { value: '12', label: 'Tháng 12' },
    ];

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * Lấy toàn bộ collection
     */
    collection() {
        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        // Hiển thị cache tức thì (Optimistic UI)
        const cacheKey = `dashboard_collections_${username}`;
        const cachedData = localStorage.getItem(cacheKey);
        if (cachedData) {
            try {
                this.collections = JSON.parse(cachedData);
            } catch (e) {}
        }

        if ((window as any)['dashboard_collections_preloaded']) {
            (window as any)['dashboard_collections_preloaded'] = false;
            this.checkInitialLoad();
            return;
        }

        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.listLocalCollections
        ) {
            (window as any).electron
                .listLocalCollections({ username: username })
                .then((res: any) => {
                    if (res && res.success && res.data) {
                        this.collections = res.data;
                        const lightweightCache = this.collections.map(
                            (col) => ({
                                _id: col._id,
                                title: col.title,
                                count: col.count,
                                lastItemUpdatedAt: col.lastItemUpdatedAt,
                                lastUpdatedAt: col.lastUpdatedAt,
                                lastUpdated: col.lastUpdated,
                                updatedAt: col.updatedAt,
                            }),
                        );
                        localStorage.setItem(
                            cacheKey,
                            JSON.stringify(lightweightCache),
                        );
                        this.checkInitialLoad();
                        this._changeDetectorRef.markForCheck();
                        return;
                    }
                    this.fetchServerCollections(cacheKey);
                })
                .catch(() => {
                    this.fetchServerCollections(cacheKey);
                });
            return;
        }

        this.fetchServerCollections(cacheKey);
    }

    private fetchServerCollections(cacheKey: string) {
        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        this._crawlService
            .collections({
                username: username,
                page: { size: 100 },
                includeUuid: false, // Tắt lấy mảng UUID để chống DB scan & Network payload khổng lồ
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success) {
                        this.collections = result.data.map((col: any) => {
                            // Nếu backend có trả về count sẵn thì dùng, ngược lại tạm bỏ qua tính count bằng uuid
                            col.count =
                                col.count ||
                                (col.uuid && Array.isArray(col.uuid)
                                    ? col.uuid.length
                                    : 0);
                            return col;
                        });
                        // Cập nhật lại cache mới nhất (lược bỏ data nặng như mảng uuid)
                        const lightweightCache = this.collections.map(
                            (col) => ({
                                _id: col._id,
                                title: col.title,
                                count: col.count,
                                lastItemUpdatedAt: col.lastItemUpdatedAt,
                                lastUpdatedAt: col.lastUpdatedAt,
                                lastUpdated: col.lastUpdated,
                                updatedAt: col.updatedAt,
                            }),
                        );
                        localStorage.setItem(
                            cacheKey,
                            JSON.stringify(lightweightCache),
                        );
                    }
                },
                error: () => {
                    this.checkInitialLoad();
                },
                complete: () => {
                    this.checkInitialLoad();
                },
            });
    }

    // lấy account về để đồng bộ ngay cùng lúc với các API khác
    account() {
        if ((window as any)['profile_synced']) {
            this.checkInitialLoad();
            return;
        }
        (window as any)['profile_synced'] = true;

        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        this._userClientService
            .profile({
                name: username,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success && result.data) {
                        if (result.data.styles && result.data.styles.length > 0)
                            this.multiAccountService.setItem(
                                'styles',
                                result.data.styles,
                            );
                        if (result.data.editor)
                            this.multiAccountService.setItem(
                                'editor',
                                result.data.editor,
                            );
                        if (result.data.following_users)
                            this.multiAccountService.setItem(
                                'following_users',
                                result.data.following_users,
                            );
                        if (result.data.settings) {
                            seedLocalSettingsIfUninitialized(result.data.settings, this.user?.name);
                        }
                        const effectiveSettings: any = getSettings() || {};
                        const resolvedDomainTypes = effectiveSettings.domainTypes || result.data.settings?.domainTypes;
                        const resolvedDomainTargets = effectiveSettings.domainTargets || result.data.settings?.domainTargets;
                        if (resolvedDomainTypes) {
                            this.domainTypes = { ...resolvedDomainTypes };
                            this.rebuildDomainProgress();
                        }
                        if (resolvedDomainTargets) {
                            const rawTargets = resolvedDomainTargets;
                            const normalizedTargets: any = {};
                            for (const rawDomain of Object.keys(rawTargets)) {
                                const normalized = this.normalizeDomain(rawDomain);
                                normalizedTargets[normalized] = rawTargets[rawDomain];
                            }
                            this.domainTargets = normalizedTargets;
                            this.rebuildDomainProgress();
                            this.updateChart();
                        }
                    }
                },
                error: () => {
                    this.checkInitialLoad();
                },
                complete: () => {
                    this.checkInitialLoad();
                },
            });
    }

    private normalizeDomain(domain: string): string {
        if (!domain) return '';
        let normalized = domain.trim().toLowerCase();
        if (
            normalized.includes('[object') ||
            normalized.includes('object object')
        )
            return '';
        if (normalized.startsWith('http://'))
            normalized = normalized.substring(7);
        if (normalized.startsWith('https://'))
            normalized = normalized.substring(8);
        if (normalized.startsWith('www.')) normalized = normalized.substring(4);
        if (normalized.endsWith('/'))
            normalized = normalized.substring(0, normalized.length - 1);
        return normalized;
    }

    fetchDomains() {
        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        if ((window as any)['dashboard_domains_preloaded']) {
            (window as any)['dashboard_domains_preloaded'] = false;
            try {
                const cached = localStorage.getItem(
                    `dashboard_domains_${username}`,
                );
                if (cached) {
                    this.allDomains = JSON.parse(cached);
                    this.rebuildDomainProgress();
                    this._changeDetectorRef.markForCheck();
                }
            } catch (e) {}
            return;
        }

        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.listLocalDomains
        ) {
            const currentUname = username;
            (window as any).electron
                .listLocalDomains({ username: currentUname, accountUsername: currentUname })
                .then((res: any) => {
                    if (res && res.success && res.data) {
                        const rawDomains = res.data;
                        const uniqueDomains = new Map<string, any>();
                        rawDomains.forEach((d: any) => {
                            if (d && d.domain) {
                                const norm = this.normalizeDomain(d.domain);
                                if (norm && !uniqueDomains.has(norm)) {
                                    uniqueDomains.set(norm, {
                                        ...d,
                                        domain: norm,
                                    });
                                }
                            }
                        });
                        this.allDomains = Array.from(uniqueDomains.values());
                        try {
                            localStorage.setItem(
                                `dashboard_domains_${currentUname}`,
                                JSON.stringify(
                                    this.allDomains.map((d) => ({
                                        domain: d.domain,
                                        name: d.name || d.domain,
                                        monthlyTarget: d.monthlyTarget || 0,
                                        monthlyTargets: d.monthlyTargets,
                                        writingStyle: d.writingStyle || '',
                                        note: d.note || '',
                                        ga4PropertyId: d.ga4PropertyId || '',
                                        domainType: d.domainType || '',
                                    })),
                                ),
                            );
                        } catch (_) {}
                        this.rebuildDomainProgress();
                        this.updateChart();
                        this._changeDetectorRef.markForCheck();
                        return;
                    }
                    this.fetchServerDomains();
                })
                .catch(() => {
                    this.fetchServerDomains();
                });
            return;
        }

        this.fetchServerDomains();
    }

    private fetchServerDomains() {
        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        this._domainService
            .fetch({
                username: username,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (result) => {
                    if (result && result.success) {
                        const rawDomains = result.data || [];
                        const uniqueDomains = new Map<string, any>();
                        rawDomains.forEach((d: any) => {
                            if (d && d.domain) {
                                const norm = this.normalizeDomain(d.domain);
                                if (!uniqueDomains.has(norm)) {
                                    uniqueDomains.set(norm, {
                                        ...d,
                                        domain: norm,
                                    });
                                }
                            }
                        });
                        this.allDomains = Array.from(uniqueDomains.values());
                        try {
                            localStorage.setItem(
                                `dashboard_domains_${username}`,
                                JSON.stringify(
                                    this.allDomains.map((d) => ({
                                        domain: d.domain,
                                        name: d.name || d.domain,
                                        monthlyTarget: d.monthlyTarget || 0,
                                        monthlyTargets: d.monthlyTargets,
                                        writingStyle: d.writingStyle || '',
                                        note: d.note || '',
                                        ga4PropertyId: d.ga4PropertyId || '',
                                        domainType: d.domainType || '',
                                    })),
                                ),
                            );
                        } catch (_) {}
                        this.rebuildDomainProgress();
                        this.updateChart();
                        this._changeDetectorRef.markForCheck();
                    }
                },
            });
    }

    private isTaskDone(t: any): boolean {
        if (!t) return false;
        if (t.done === true || t.done === 1) return true;
        const st = String(t.status || '').toLowerCase().trim();
        if (st === 'done' || st === 'completed') return true;
        if (typeof t.meta === 'string' && t.meta.toLowerCase().includes('done')) return true;
        return false;
    }

    private isTaskOverdue(t: any, todayStartMs: number): boolean {
        if (!t || this.isTaskDone(t)) return false;
        let taskDateMs: number | null = null;
        if (t.startDate) {
            const parsed = new Date(t.startDate);
            if (!isNaN(parsed.getTime())) {
                taskDateMs = new Date(
                    parsed.getFullYear(),
                    parsed.getMonth(),
                    parsed.getDate(),
                ).getTime();
            }
        } else if (t.year && t.month && t.day) {
            taskDateMs = new Date(
                Number(t.year),
                Number(t.month) - 1,
                Number(t.day),
            ).getTime();
        }
        return taskDateMs !== null && taskDateMs < todayStartMs;
    }

    fetchDomainTasks(): void {
        const username =
            this.user?.name ||
            this.multiAccountService.getItem('user')?.name ||
            'admin';
        const isAllMonths = this.selectedTaskMonth === 'all';
        const monthNum = isAllMonths ? undefined : parseInt(this.selectedTaskMonth, 10);

        this.domainTasksLoading = true;
        this._changeDetectorRef.markForCheck();

        const payload: any = {
            username,
            year: this.selectedYear,
            targetYear: this.selectedYear,
        };
        if (!isAllMonths && monthNum) {
            payload.month = monthNum;
            payload.onlySelectedMonth = true;
        }

        this._tasksService
            .fetch(payload)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    let list: any[] = [];
                    if (Array.isArray(res)) {
                        list = res;
                    } else if (res && Array.isArray(res.data)) {
                        list = res.data;
                    } else if (res && Array.isArray(res.result)) {
                        list = res.result;
                    }
                    this.domainTasks = list;
                    this.domainTasksLoading = false;
                    this.rebuildDomainProgress();
                    this._changeDetectorRef.markForCheck();
                },
                error: () => {
                    this.domainTasks = [];
                    this.domainTasksLoading = false;
                    this.rebuildDomainProgress();
                    this._changeDetectorRef.markForCheck();
                },
            });
    }

    onTaskMonthChange(): void {
        this.fetchDomainTasks();
    }

    rebuildDomainProgress(): void {
        const now = new Date();
        const todayStartMs = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
        ).getTime();
        const isAllMonths = this.selectedTaskMonth === 'all';
        const targetMonth = isAllMonths
            ? null
            : parseInt(this.selectedTaskMonth, 10) || now.getMonth() + 1;
        const domainStatsData = this.statistics?.domainStats || {};

        // Gom danh sách domain từ allDomains (chính thức của người dùng)
        const domainsMap = new Map<string, any>();
        for (const d of this.allDomains || []) {
            const norm = this.normalizeDomain(d?.domain || d?.name || '');
            if (!norm) continue;
            if (!domainsMap.has(norm)) {
                domainsMap.set(norm, { ...d, domain: norm });
            }
        }

        // Nhóm tasks theo domain chuẩn hóa
        const tasksByDomain = new Map<string, any[]>();
        for (const t of this.domainTasks || []) {
            if (!t) continue;
            const norm = this.normalizeDomain(t.domain_id || t.domain || t.domainName || '');
            if (!norm) continue;
            if (!tasksByDomain.has(norm)) tasksByDomain.set(norm, []);
            tasksByDomain.get(norm)!.push(t);
        }

        const typeUsername =
            this.user?.name ||
            this.multiAccountService.getItem('user')?.name ||
            'admin';
        const localTypes = readLocalDomainTypes(typeUsername);

        const cards: typeof this.domainProgressCards = [];
        let grandTotal = 0;
        let grandDone = 0;
        let grandOverdue = 0;

        for (const [domNorm, domObj] of domainsMap.entries()) {
            const matchedTasks = tasksByDomain.get(domNorm) || [];
            let doneTasks = 0;
            let overdueTasks = 0;
            for (const t of matchedTasks) {
                if (this.isTaskDone(t)) {
                    doneTasks++;
                } else if (this.isTaskOverdue(t, todayStartMs)) {
                    overdueTasks++;
                }
            }
            const totalTasks = matchedTasks.length;
            const pendingTasks = Math.max(0, totalTasks - doneTasks - overdueTasks);
            const remainingTasks = Math.max(0, totalTasks - doneTasks);

            grandTotal += totalTasks;
            grandDone += doneTasks;
            grandOverdue += overdueTasks;

            // Tính bài viết và chỉ tiêu theo tháng đang xem (hoặc cả năm)
            let articlesCount = 0;
            let monthlyTarget = 0;
            if (isAllMonths) {
                for (let m = 1; m <= 12; m++) {
                    articlesCount += Number(domainStatsData?.[domNorm]?.[m] || 0);
                    monthlyTarget += this.getTargetFor(domNorm, m) || Number(domObj?.monthlyTarget || 0);
                }
            } else if (targetMonth) {
                articlesCount = Number(domainStatsData?.[domNorm]?.[targetMonth] || 0);
                monthlyTarget = this.getTargetFor(domNorm, targetMonth) || Number(domObj?.monthlyTarget || 0);
            }

            let progressPercent = 0;
            if (totalTasks > 0) {
                progressPercent = Math.min(100, Math.round((doneTasks / totalTasks) * 100));
            } else if (monthlyTarget > 0) {
                progressPercent = Math.min(100, Math.round((articlesCount / monthlyTarget) * 100));
            }

            let statusLabel = 'Chưa có việc';
            let statusClass = 'bg-slate-100 text-slate-600';
            let accentColor = '#94a3b8';

            if (totalTasks === 0 && monthlyTarget === 0) {
                statusLabel = 'Chưa có việc';
                statusClass = 'bg-slate-100 text-slate-600';
                accentColor = '#94a3b8';
            } else if (progressPercent >= 100) {
                statusLabel = 'Hoàn thành';
                statusClass = 'bg-emerald-50 text-emerald-700';
                accentColor = '#10b981';
            } else if (overdueTasks > 0) {
                statusLabel = `Trễ ${overdueTasks} việc`;
                statusClass = 'bg-red-50 text-red-600';
                accentColor = '#ef4444';
            } else if (progressPercent >= 50) {
                statusLabel = 'Đúng tiến độ';
                statusClass = 'bg-blue-50 text-blue-600';
                accentColor = '#3b82f6';
            } else {
                statusLabel = 'Đang làm';
                statusClass = 'bg-amber-50 text-amber-700';
                accentColor = '#f59e0b';
            }

            // Tính độ dài các cung tròn cho biểu đồ Donut SVG trên từng card domain
            const C = this.donutCircumference;
            let doneDash = 0;
            let overdueDash = 0;
            let pendingDash = 0;
            if (totalTasks > 0) {
                doneDash = (doneTasks / totalTasks) * C;
                overdueDash = (overdueTasks / totalTasks) * C;
                pendingDash = (pendingTasks / totalTasks) * C;
            } else if (progressPercent > 0) {
                doneDash = (progressPercent / 100) * C;
            }

            const resolvedType: DomainTypeKey = resolveDomainTypeFrom(
                domNorm,
                localTypes,
                this.domainTypes,
                domObj?.domainType,
            );
            const typeMeta = getDomainTypeMeta(resolvedType, domNorm);

            cards.push({
                domain: domNorm,
                name: domObj?.name && domObj.name !== domNorm ? domObj.name : domNorm,
                domainType: typeMeta.value,
                domainTypeLabel: typeMeta.label,
                domainTypeBadgeClass: typeMeta.badgeClass,
                domainTypeIcon: typeMeta.icon,
                domainTypeIconClass: typeMeta.iconClass,
                totalTasks,
                doneTasks,
                pendingTasks,
                overdueTasks,
                remainingTasks,
                progressPercent,
                articlesCount,
                monthlyTarget,
                statusLabel,
                statusClass,
                accentColor,
                doneDash,
                overdueDash,
                pendingDash,
                overdueOffset: -doneDash,
                pendingOffset: -(doneDash + overdueDash),
                note: domObj?.note || '',
                writingStyle: domObj?.writingStyle || '',
                ga4PropertyId: String(domObj?.ga4PropertyId || domObj?.ga4_property_id || '').trim(),
            });
        }

        // Sắp xếp: ưu tiên domain đang làm việc (có việc hoặc có chỉ tiêu chưa hoàn thành) lên trước,
        // tiếp theo là domain đã hoàn thành, cuối cùng mới đến domain chưa có việc.
        const getActivityRank = (c: (typeof cards)[number]): number => {
            const isWorking = c.totalTasks > 0 || c.monthlyTarget > 0;
            if (isWorking && c.progressPercent < 100) return 0;
            if (isWorking) return 1;
            return 2;
        };
        cards.sort((a, b) => {
            const rankDiff = getActivityRank(a) - getActivityRank(b);
            if (rankDiff !== 0) return rankDiff;
            if (b.overdueTasks !== a.overdueTasks) return b.overdueTasks - a.overdueTasks;
            if (b.totalTasks !== a.totalTasks) return b.totalTasks - a.totalTasks;
            if (b.articlesCount !== a.articlesCount) return b.articlesCount - a.articlesCount;
            if (b.monthlyTarget !== a.monthlyTarget) return b.monthlyTarget - a.monthlyTarget;
            return a.domain.localeCompare(b.domain);
        });

        this.domainProgressCards = cards;
        this.totalDomainTasksCount = grandTotal;
        this.totalDomainDoneCount = grandDone;
        this.totalDomainOverdueCount = grandOverdue;
        this.overallDomainTaskPercent =
            grandTotal > 0 ? Math.min(100, Math.round((grandDone / grandTotal) * 100)) : 0;
    }

    openDomainSchedule(domain?: string): void {
        this.router.navigate(['/schedule'], domain ? { queryParams: { domain } } : undefined);
    }

    openDomainSettings(event?: MouseEvent, domain?: string): void {
        if (event) event.stopPropagation();
        if (this._yearlySummaryDialogRef) {
            this._yearlySummaryDialogRef.close();
            this._yearlySummaryDialogRef = null;
        }
        const target = this.normalizeDomain(domain || '');
        this.router.navigate(['/settings'], {
            queryParams: target ? { tab: 'domain', edit: target } : { tab: 'domain' },
        });
    }

    openSeoReportPage(): void {
        if (this._yearlySummaryDialogRef) {
            this._yearlySummaryDialogRef.close();
            this._yearlySummaryDialogRef = null;
        }
        this.router.navigate(['/gscr']);
    }

    closeDomainYearlySummary(): void {
        if (this._yearlySummaryDialogRef) {
            this._yearlySummaryDialogRef.close();
            this._yearlySummaryDialogRef = null;
        }
    }

    private _createEmptyGscHealth() {
        return {
            loading: false,
            loaded: false,
            error: '',
            clicks: 0,
            impressions: 0,
            ctr: 0,
            position: 0,
            statusLabel: 'Chưa kiểm tra',
            statusClass: 'bg-slate-100 text-slate-600',
            dailyRows: [] as Array<{
                date: string;
                clicks: number;
                impressions: number;
                ctr: number;
                position: number;
            }>,
        };
    }

    private _createEmptyPageSpeedHealth(strategy: 'desktop' | 'mobile' = 'desktop') {
        return {
            loading: false,
            loaded: false,
            error: '',
            strategy,
            performance: null as number | null,
            seo: null as number | null,
            bestPractices: null as number | null,
            accessibility: null as number | null,
            fcp: '-',
            lcp: '-',
            tbt: '-',
            cls: '-',
            statusLabel: 'Chưa kiểm tra',
            statusClass: 'bg-slate-100 text-slate-600',
        };
    }

    private _createEmptyGaHealth() {
        return {
            loading: false,
            loaded: false,
            error: '',
            missingPropertyId: false,
            totalUsers: 0,
            sessions: 0,
            screenPageViews: 0,
            engagementRate: 0,
            statusLabel: 'Chưa kiểm tra',
            statusClass: 'bg-slate-100 text-slate-600',
        };
    }

    private _isLikelyWebDomain(domain: string): boolean {
        const clean = this.normalizeDomain(domain);
        if (!clean || /\s/.test(clean)) return false;
        return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(clean);
    }

    private _getYearlyDateRange(year: number): { startDate: string; endDate: string } {
        const now = new Date();
        const curYear = now.getFullYear();
        const startDate = `${year}-01-01`;
        if (year === curYear) {
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const dd = String(now.getDate()).padStart(2, '0');
            return { startDate, endDate: `${curYear}-${mm}-${dd}` };
        }
        return { startDate, endDate: `${year}-12-31` };
    }

    private _getTargetForYearMonth(domain: string, year: number, month: number, fallbackMonthlyTarget = 0): number {
        const prevSelectedYear = this.selectedYear;
        this.selectedYear = year;
        const resolved = this.getTargetFor(domain, month);
        this.selectedYear = prevSelectedYear;
        return resolved > 0 ? resolved : fallbackMonthlyTarget;
    }

    openDomainYearlySummary(item: any, event?: MouseEvent): void {
        if (event) event.stopPropagation();
        if (!item?.domain || !this.domainYearlySummaryDialog) return;

        this.yearlySummaryDomain = item.domain;
        this.yearlySummaryTypeLabel = item.domainTypeLabel || getDomainTypeMeta(item.domainType, item.domain).label;
        this.yearlySummaryGa4PropertyId = String(item.ga4PropertyId || '').trim();
        this.yearlySummaryYear = this.selectedYear || new Date().getFullYear();
        const itemType = normalizeDomainType(item.domainType) || inferDomainType(item.domain);
        this.yearlySummaryIsWebDomain = itemType === 'website' && this._isLikelyWebDomain(item.domain);

        this.healthGsc = this._createEmptyGscHealth();
        this.gscChartOptions = null;
        this.gscChartRange = 'year';
        this.gscChartGranularity = 'day';
        this.gscChartMetrics = { clicks: true, impressions: true, ctr: false, position: false };
        this.gscChartSummary = { clicks: 0, impressions: 0, ctr: 0, position: 0, rangeLabel: '' };
        this.gscBreakdownTab = 'queries';
        this.gscBreakdownLoading = false;
        this.gscTopQueries = [];
        this.gscTopPages = [];
        this._gscActiveSiteUrl = '';
        this._gscRangeStart = '';
        this._gscRangeEnd = '';
        this.healthPageSpeed = this._createEmptyPageSpeedHealth('desktop');
        this.healthGa = this._createEmptyGaHealth();
        this.yearlySummaryMonths = [];
        this.yearlySummaryChartOptions = null;

        this._yearlySummaryDialogRef = this._matDialog.open(this.domainYearlySummaryDialog, {
            width: '1040px',
            maxWidth: '96vw',
            maxHeight: '92vh',
            autoFocus: false,
            panelClass: 'domain-yearly-summary-dialog',
        });
        this._yearlySummaryDialogRef.afterClosed().subscribe(() => {
            this._yearlySummaryReqId++;
            this._yearlySummaryDialogRef = null;
        });

        this._loadYearlySummaryAll(false);
    }

    onYearlySummaryYearChange(): void {
        this._loadYearlySummaryAll(false);
    }

    refreshDomainYearlyHealth(): void {
        this._loadYearlySummaryAll(true);
    }

    switchYearlyPageSpeedStrategy(strategy: 'desktop' | 'mobile'): void {
        if (this.healthPageSpeed.strategy === strategy && this.healthPageSpeed.loaded) return;
        this.healthPageSpeed.strategy = strategy;
        void this._loadHealthPageSpeed(this._yearlySummaryReqId, true);
    }

    private _loadYearlySummaryAll(forceHealth: boolean): void {
        const reqId = ++this._yearlySummaryReqId;
        this._loadYearlyWorkBreakdown(reqId);

        if (!this.yearlySummaryIsWebDomain) {
            const msg = `Phân loại "${this.yearlySummaryTypeLabel}" — Chỉ áp dụng kiểm tra GSC, PageSpeed và GA4 cho phân loại Website.`;
            this.healthGsc = {
                ...this._createEmptyGscHealth(),
                loaded: true,
                error: msg,
                statusLabel: 'Không áp dụng',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this.healthPageSpeed = {
                ...this._createEmptyPageSpeedHealth(this.healthPageSpeed.strategy),
                loaded: true,
                error: msg,
                statusLabel: 'Không áp dụng',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this.healthGa = {
                ...this._createEmptyGaHealth(),
                loaded: true,
                error: msg,
                statusLabel: 'Không áp dụng',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this._changeDetectorRef.markForCheck();
            return;
        }

        void this._loadHealthGsc(reqId, forceHealth);
        void this._loadHealthPageSpeed(reqId, forceHealth);
        void this._loadHealthGa(reqId, forceHealth);
    }

    private _loadYearlyWorkBreakdown(reqId: number): void {
        const domain = this.yearlySummaryDomain;
        const year = this.yearlySummaryYear;
        const username =
            this.user?.name ||
            this.multiAccountService.getItem('user')?.name ||
            'admin';

        this.yearlySummaryLoadingTasks = true;
        this._changeDetectorRef.markForCheck();

        this._tasksService
            .fetch({
                username,
                year,
                targetYear: year,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    if (reqId !== this._yearlySummaryReqId) return;
                    let list: any[] = [];
                    if (Array.isArray(res)) list = res;
                    else if (res && Array.isArray(res.data)) list = res.data;
                    else if (res && Array.isArray(res.result)) list = res.result;

                    this._computeYearlyMonthsAndChart(domain, year, list);
                    this.yearlySummaryLoadingTasks = false;
                    this._changeDetectorRef.markForCheck();
                },
                error: () => {
                    if (reqId !== this._yearlySummaryReqId) return;
                    this._computeYearlyMonthsAndChart(domain, year, []);
                    this.yearlySummaryLoadingTasks = false;
                    this._changeDetectorRef.markForCheck();
                },
            });
    }

    private _computeYearlyMonthsAndChart(domain: string, year: number, allYearTasks: any[]): void {
        const now = new Date();
        const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const domObj = (this.allDomains || []).find(
            (d) => this.normalizeDomain(d?.domain || d?.name || '') === domain,
        );
        const fallbackTarget = Number(domObj?.monthlyTarget || 0);
        const domainStatsForDomain =
            year === this.selectedYear ? this.statistics?.domainStats?.[domain] || {} : {};

        // Lọc các công việc thuộc domain này trong năm đã chọn
        const byMonth = new Map<number, any[]>();
        for (let m = 1; m <= 12; m++) byMonth.set(m, []);

        for (const t of allYearTasks || []) {
            if (!t) continue;
            const tDom = this.normalizeDomain(t.domain_id || t.domain || t.domainName || '');
            if (tDom !== domain) continue;

            let tYear = Number(t.year) || 0;
            let tMonth = Number(t.month) || 0;
            if (t.startDate) {
                const dt = new Date(t.startDate);
                if (!isNaN(dt.getTime())) {
                    tYear = dt.getFullYear();
                    tMonth = dt.getMonth() + 1;
                }
            }
            if (tYear && tYear !== year) continue;
            if (tMonth >= 1 && tMonth <= 12) {
                byMonth.get(tMonth)!.push(t);
            }
        }

        const monthsRows: typeof this.yearlySummaryMonths = [];
        let totalTasks = 0;
        let doneTasks = 0;
        let pendingTasks = 0;
        let overdueTasks = 0;
        let articlesCount = 0;
        let targetCount = 0;
        let bestMonth = 0;
        let bestScore = -1;
        let bestMonthDetail = '';

        for (let m = 1; m <= 12; m++) {
            const mTasks = byMonth.get(m) || [];
            let mDone = 0;
            let mOverdue = 0;
            for (const t of mTasks) {
                if (this.isTaskDone(t)) mDone++;
                else if (this.isTaskOverdue(t, todayStartMs)) mOverdue++;
            }
            const mTotal = mTasks.length;
            const mPending = Math.max(0, mTotal - mDone - mOverdue);
            const mArticlesFromStats = Number(domainStatsForDomain?.[m] || 0);
            const mArticles =
                mArticlesFromStats > 0 || year === this.selectedYear
                    ? mArticlesFromStats
                    : mTasks.filter((t) => String(t?.id || t?._id || '').startsWith('article_task_')).length;
            const mTarget = this._getTargetForYearMonth(domain, year, m, fallbackTarget);

            let mPercent = 0;
            if (mTotal > 0) {
                mPercent = Math.min(100, Math.round((mDone / mTotal) * 100));
            } else if (mTarget > 0) {
                mPercent = Math.min(100, Math.round((mArticles / mTarget) * 100));
            }

            monthsRows.push({
                month: m,
                label: `Tháng ${m}`,
                totalTasks: mTotal,
                doneTasks: mDone,
                pendingTasks: mPending,
                overdueTasks: mOverdue,
                articlesCount: mArticles,
                targetCount: mTarget,
                percent: mPercent,
            });

            totalTasks += mTotal;
            doneTasks += mDone;
            pendingTasks += mPending;
            overdueTasks += mOverdue;
            articlesCount += mArticles;
            targetCount += mTarget;

            const score = mDone * 2 + mArticles;
            if (score > bestScore && score > 0) {
                bestScore = score;
                bestMonth = m;
                bestMonthDetail =
                    mTotal > 0
                        ? `${mDone}/${mTotal} việc · ${mArticles} bài`
                        : `${mArticles} bài viết`;
            }
        }

        this.yearlySummaryMonths = monthsRows;
        this.yearlySummaryTotals = {
            totalTasks,
            doneTasks,
            pendingTasks,
            overdueTasks,
            taskPercent: totalTasks > 0 ? Math.min(100, Math.round((doneTasks / totalTasks) * 100)) : 0,
            articlesCount,
            targetCount,
            targetPercent: targetCount > 0 ? Math.min(100, Math.round((articlesCount / targetCount) * 100)) : 0,
            bestMonthLabel: bestMonth > 0 ? `Tháng ${bestMonth}` : 'Chưa có',
            bestMonthDetail,
        };

        this.yearlySummaryChartOptions = {
            series: [
                {
                    name: 'Việc hoàn thành',
                    type: 'column',
                    data: monthsRows.map((r) => r.doneTasks),
                },
                {
                    name: 'Việc chưa xong',
                    type: 'column',
                    data: monthsRows.map((r) => r.pendingTasks + r.overdueTasks),
                },
                {
                    name: 'Bài viết thực tế',
                    type: 'line',
                    data: monthsRows.map((r) => r.articlesCount),
                },
                {
                    name: 'Chỉ tiêu bài',
                    type: 'line',
                    data: monthsRows.map((r) => r.targetCount),
                },
            ],
            colors: ['#10b981', '#f59e0b', '#3b82f6', '#94a3b8'],
            chart: {
                type: 'line',
                height: 290,
                stacked: false,
                fontFamily: 'inherit',
                toolbar: { show: false },
                animations: { enabled: false },
            },
            stroke: {
                width: [0, 0, 3, 2],
                curve: 'smooth',
                dashArray: [0, 0, 0, 4],
            },
            plotOptions: {
                bar: {
                    columnWidth: '46%',
                    borderRadius: 4,
                },
            },
            dataLabels: {
                enabled: false,
            },
            xaxis: {
                categories: monthsRows.map((r) => `T${r.month}`),
                labels: {
                    style: { fontSize: '13px', colors: '#475569' },
                },
            },
            yaxis: {
                min: 0,
                labels: {
                    style: { fontSize: '12px', colors: '#64748b' },
                },
            },
            grid: {
                borderColor: '#f1f5f9',
                strokeDashArray: 4,
            },
            tooltip: {
                shared: true,
                intersect: false,
            },
            legend: {
                position: 'top',
                horizontalAlign: 'right',
                fontSize: '13px',
            },
        };
    }

    setGscChartRange(range: '7d' | '28d' | '3m' | 'year'): void {
        if (this.gscChartRange === range) return;
        this.gscChartRange = range;
        this._rebuildGscChart();
        void this._loadGscBreakdown(this._yearlySummaryReqId, false);
        this._changeDetectorRef.markForCheck();
    }

    setGscBreakdownTab(tab: 'queries' | 'pages'): void {
        if (this.gscBreakdownTab === tab) return;
        this.gscBreakdownTab = tab;
        this._changeDetectorRef.markForCheck();
    }

    openGscPageUrl(url: string): void {
        const target = String(url || '').trim();
        if (!target || !/^https?:\/\//i.test(target)) return;
        const electron: any = (window as any).electron;
        if (electron?.openExternal) {
            electron.openExternal(target);
        } else {
            window.open(target, '_blank', 'noopener,noreferrer');
        }
    }

    formatGscPageLabel(url: string): string {
        const raw = String(url || '').trim();
        if (!raw) return '-';
        try {
            const u = new URL(raw);
            return (u.pathname || '/') + (u.search || '');
        } catch {
            return raw;
        }
    }

    setGscChartGranularity(granularity: 'day' | 'month'): void {
        if (this.gscChartGranularity === granularity) return;
        this.gscChartGranularity = granularity;
        this._rebuildGscChart();
        this._changeDetectorRef.markForCheck();
    }

    toggleGscChartMetric(metric: 'clicks' | 'impressions' | 'ctr' | 'position'): void {
        const next = { ...this.gscChartMetrics, [metric]: !this.gscChartMetrics[metric] };
        const enabledCount = Object.values(next).filter(Boolean).length;
        if (enabledCount === 0) return;
        this.gscChartMetrics = next;
        this._rebuildGscChart();
        this._changeDetectorRef.markForCheck();
    }

    formatGscCompact(value: number): string {
        const n = Number(value) || 0;
        if (n >= 1_000_000) {
            return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2).replace('.', ',')} Tr`;
        }
        if (n >= 1_000) {
            return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : n >= 10_000 ? 1 : 2).replace('.', ',')} N`;
        }
        return Math.round(n).toLocaleString('vi-VN');
    }

    private _formatGscAxisDate(isoDate: string): string {
        const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return isoDate;
        return `${Number(m[3])}/${Number(m[2])}/${m[1].slice(2)}`;
    }

    private _formatGscTooltipDate(isoDate: string): string {
        const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return isoDate;
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        const weekdays = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
        return `${weekdays[dt.getDay()]}, ${Number(m[3])} thg ${Number(m[2])}, ${m[1]}`;
    }

    private _toIsoDateLocal(dt: Date): string {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    private _rebuildGscChart(): void {
        if (!this.healthGsc?.loaded || this.healthGsc?.error) {
            this.gscChartOptions = null;
            return;
        }

        const year = this.yearlySummaryYear;
        const { startDate: yearStart, endDate: yearEnd } = this._getYearlyDateRange(year);
        const dailyMap = new Map<
            string,
            { date: string; clicks: number; impressions: number; ctr: number; position: number }
        >();
        let latestDataDate = '';
        for (const r of this.healthGsc.dailyRows || []) {
            if (!r?.date) continue;
            dailyMap.set(r.date, r);
            if (!latestDataDate || r.date > latestDataDate) latestDataDate = r.date;
        }

        const endIso = latestDataDate && latestDataDate <= yearEnd ? latestDataDate : yearEnd;
        const endMatch = endIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const endDt = endMatch
            ? new Date(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]))
            : new Date(year, 11, 31);

        const startDt = new Date(endDt.getTime());
        let rangeLabel = `Năm ${year}`;
        if (this.gscChartRange === '7d') {
            startDt.setDate(startDt.getDate() - 6);
            rangeLabel = '7 ngày gần nhất';
        } else if (this.gscChartRange === '28d') {
            startDt.setDate(startDt.getDate() - 27);
            rangeLabel = '28 ngày gần nhất';
        } else if (this.gscChartRange === '3m') {
            startDt.setDate(startDt.getDate() - 89);
            rangeLabel = '3 tháng gần nhất';
        } else {
            const sm = yearStart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (sm) startDt.setFullYear(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
        }

        const clampedStartIso = this._toIsoDateLocal(startDt) < yearStart ? yearStart : this._toIsoDateLocal(startDt);
        this._gscRangeStart = clampedStartIso;
        this._gscRangeEnd = endIso;
        const sm2 = clampedStartIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const cursor = sm2
            ? new Date(Number(sm2[1]), Number(sm2[2]) - 1, Number(sm2[3]))
            : new Date(year, 0, 1);

        const filledDays: Array<{ date: string; clicks: number; impressions: number; ctr: number; position: number }> = [];
        while (cursor.getTime() <= endDt.getTime()) {
            const iso = this._toIsoDateLocal(cursor);
            const found = dailyMap.get(iso);
            filledDays.push(
                found || { date: iso, clicks: 0, impressions: 0, ctr: 0, position: 0 },
            );
            cursor.setDate(cursor.getDate() + 1);
        }

        let points: Array<{
            key: string;
            label: string;
            tooltipLabel: string;
            clicks: number;
            impressions: number;
            ctr: number;
            position: number | null;
        }> = [];

        if (this.gscChartGranularity === 'month') {
            const buckets = new Map<
                string,
                { clicks: number; impressions: number; posWeighted: number; posWeight: number }
            >();
            for (const d of filledDays) {
                const mk = d.date.slice(0, 7);
                const cur = buckets.get(mk) || { clicks: 0, impressions: 0, posWeighted: 0, posWeight: 0 };
                cur.clicks += d.clicks;
                cur.impressions += d.impressions;
                if (d.impressions > 0 && d.position > 0) {
                    cur.posWeighted += d.position * d.impressions;
                    cur.posWeight += d.impressions;
                }
                buckets.set(mk, cur);
            }
            points = Array.from(buckets.entries())
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([mk, b]) => {
                    const monthNum = Number(mk.slice(5, 7));
                    const yr = mk.slice(0, 4);
                    return {
                        key: mk,
                        label: `T${monthNum}/${yr.slice(2)}`,
                        tooltipLabel: `Tháng ${monthNum}/${yr}`,
                        clicks: Math.round(b.clicks),
                        impressions: Math.round(b.impressions),
                        ctr: b.impressions > 0 ? Number(((b.clicks / b.impressions) * 100).toFixed(2)) : 0,
                        position: b.posWeight > 0 ? Number((b.posWeighted / b.posWeight).toFixed(1)) : null,
                    };
                });
        } else {
            points = filledDays.map((d) => ({
                key: d.date,
                label: this._formatGscAxisDate(d.date),
                tooltipLabel: this._formatGscTooltipDate(d.date),
                clicks: Math.round(d.clicks),
                impressions: Math.round(d.impressions),
                ctr: Number((d.ctr * 100).toFixed(2)),
                position: d.impressions > 0 && d.position > 0 ? Number(d.position.toFixed(1)) : null,
            }));
        }

        // KPI tóm tắt theo khung thời gian đang chọn (dùng đúng totals từ GSC nếu chọn cả năm)
        if (this.gscChartRange === 'year') {
            this.gscChartSummary = {
                clicks: this.healthGsc.clicks,
                impressions: this.healthGsc.impressions,
                ctr: this.healthGsc.ctr,
                position: this.healthGsc.position,
                rangeLabel,
            };
        } else {
            let sumClicks = 0;
            let sumImpr = 0;
            let posWeighted = 0;
            let posWeight = 0;
            for (const d of filledDays) {
                sumClicks += d.clicks;
                sumImpr += d.impressions;
                if (d.impressions > 0 && d.position > 0) {
                    posWeighted += d.position * d.impressions;
                    posWeight += d.impressions;
                }
            }
            this.gscChartSummary = {
                clicks: Math.round(sumClicks),
                impressions: Math.round(sumImpr),
                ctr: sumImpr > 0 ? Number(((sumClicks / sumImpr) * 100).toFixed(1)) : 0,
                position: posWeight > 0 ? Number((posWeighted / posWeight).toFixed(1)) : 0,
                rangeLabel,
            };
        }

        const seriesDefs: Array<{
            key: 'clicks' | 'impressions' | 'ctr' | 'position';
            name: string;
            color: string;
            data: Array<number | null>;
            axisTitle: string;
            reversed?: boolean;
            formatter: (v: number) => string;
        }> = [];

        if (this.gscChartMetrics.clicks) {
            seriesDefs.push({
                key: 'clicks',
                name: 'Lượt nhấp',
                color: '#1a73e8',
                data: points.map((p) => p.clicks),
                axisTitle: 'Lượt nhấp',
                formatter: (v: number) => this.formatGscCompact(v),
            });
        }
        if (this.gscChartMetrics.impressions) {
            seriesDefs.push({
                key: 'impressions',
                name: 'Lượt hiển thị',
                color: '#673ab7',
                data: points.map((p) => p.impressions),
                axisTitle: 'Lượt hiển thị',
                formatter: (v: number) => this.formatGscCompact(v),
            });
        }
        if (this.gscChartMetrics.ctr) {
            seriesDefs.push({
                key: 'ctr',
                name: 'CTR trung bình',
                color: '#00897b',
                data: points.map((p) => p.ctr),
                axisTitle: 'CTR (%)',
                formatter: (v: number) => `${Number(v || 0).toFixed(1).replace('.', ',')}%`,
            });
        }
        if (this.gscChartMetrics.position) {
            seriesDefs.push({
                key: 'position',
                name: 'Vị trí trung bình',
                color: '#e65100',
                data: points.map((p) => p.position),
                axisTitle: 'Vị trí TB',
                reversed: true,
                formatter: (v: number) => (v && v > 0 ? Number(v).toFixed(1).replace('.', ',') : '-'),
            });
        }

        const yaxis = seriesDefs.map((s, idx) => ({
            seriesName: s.name,
            opposite: idx > 0,
            show: idx < 2,
            reversed: Boolean(s.reversed),
            min: s.key === 'position' ? 1 : 0,
            title: {
                text: idx < 2 ? s.axisTitle : undefined,
                style: { fontSize: '12px', fontWeight: 500, color: '#64748b' },
            },
            labels: {
                style: { fontSize: '11px', colors: '#64748b' },
                formatter: (val: number) => (val === null || val === undefined || isNaN(val) ? '' : s.formatter(val)),
            },
        }));

        const maxTickAmount = points.length <= 12 ? points.length : 10;

        this.gscChartOptions = {
            series: seriesDefs.map((s) => ({
                name: s.name,
                type: 'line',
                data: s.data,
            })),
            colors: seriesDefs.map((s) => s.color),
            chart: {
                type: 'line',
                height: 280,
                fontFamily: 'inherit',
                toolbar: { show: false },
                zoom: { enabled: false },
                animations: { enabled: false },
            },
            stroke: {
                width: 2,
                curve: 'straight',
            },
            markers: {
                size: points.length <= 15 ? 3 : 0,
                hover: { size: 5 },
            },
            dataLabels: { enabled: false },
            xaxis: {
                categories: points.map((p) => p.label),
                tickAmount: maxTickAmount,
                tooltip: { enabled: false },
                axisBorder: { show: true, color: '#e2e8f0' },
                axisTicks: { show: false },
                labels: {
                    rotate: 0,
                    hideOverlappingLabels: true,
                    style: { fontSize: '11px', colors: '#64748b' },
                },
            },
            yaxis,
            grid: {
                borderColor: '#e2e8f0',
                strokeDashArray: 0,
                yaxis: { lines: { show: true } },
                xaxis: { lines: { show: false } },
            },
            legend: { show: false },
            tooltip: {
                shared: true,
                intersect: false,
                x: {
                    formatter: (_val: any, opts: any) =>
                        points[opts?.dataPointIndex]?.tooltipLabel || String(_val || ''),
                },
                y: {
                    formatter: (val: any, opts: any) => {
                        const s = seriesDefs[opts?.seriesIndex];
                        if (val === null || val === undefined || isNaN(Number(val))) return '-';
                        const num = Number(val);
                        if (!s) return String(num);
                        if (s.key === 'clicks' || s.key === 'impressions') {
                            return Math.round(num).toLocaleString('vi-VN');
                        }
                        if (s.key === 'ctr') return `${num.toFixed(2).replace('.', ',')}%`;
                        return num.toFixed(1).replace('.', ',');
                    },
                },
            },
        };
    }

    private async _loadHealthGsc(reqId: number, force: boolean): Promise<void> {
        const domain = this.yearlySummaryDomain;
        const year = this.yearlySummaryYear;
        const cacheKey = `gsc:${domain}:${year}`;

        if (!force && this._healthCache.has(cacheKey)) {
            const cached = this._healthCache.get(cacheKey);
            this.healthGsc = { ...cached };
            this._gscActiveSiteUrl = cached._activeSiteUrl || `https://${domain}/`;
            this._rebuildGscChart();
            void this._loadGscBreakdown(reqId, false);
            this._changeDetectorRef.markForCheck();
            return;
        }

        const electron: any = (window as any).electron;
        if (!electron?.gscQuery) {
            this.healthGsc = {
                ...this._createEmptyGscHealth(),
                loaded: true,
                error: 'Cần chạy trên ứng dụng AI.Type Desktop để truy vấn Google Search Console.',
                statusLabel: 'Chưa hỗ trợ',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this.gscChartOptions = null;
            this._changeDetectorRef.markForCheck();
            return;
        }

        this.healthGsc = { ...this._createEmptyGscHealth(), loading: true };
        this.gscChartOptions = null;
        this._changeDetectorRef.markForCheck();

        const { startDate, endDate } = this._getYearlyDateRange(year);
        try {
            let activeSiteUrl = `https://${domain}/`;
            let res = await electron.gscQuery({
                startDate,
                endDate,
                siteUrl: activeSiteUrl,
                mode: 'totals',
            });

            // Thử thêm dạng Domain Property sc-domain: nếu URL-prefix thiếu quyền
            if (!res?.success && /sufficient permission|not found|403/i.test(String(res?.error || ''))) {
                const domainProp = `sc-domain:${domain}`;
                const retry = await electron.gscQuery({
                    startDate,
                    endDate,
                    siteUrl: domainProp,
                    mode: 'totals',
                });
                if (retry?.success) {
                    res = retry;
                    activeSiteUrl = domainProp;
                }
            }

            if (reqId !== this._yearlySummaryReqId) return;

            if (!res?.success) {
                throw new Error(res?.error || 'Chưa kết nối hoặc tài khoản Google chưa có quyền truy cập domain này trên GSC.');
            }

            const dailyRes = await electron
                .gscQuery({
                    startDate,
                    endDate,
                    siteUrl: activeSiteUrl,
                    dimensions: ['date'],
                    rowLimit: 1000,
                })
                .catch(() => null);

            if (reqId !== this._yearlySummaryReqId) return;

            const dailyRows = (Array.isArray(dailyRes?.rows) ? dailyRes.rows : [])
                .map((r: any) => ({
                    date: String(Array.isArray(r?.keys) ? r.keys[0] : '').trim(),
                    clicks: Math.round(Number(r?.clicks) || 0),
                    impressions: Math.round(Number(r?.impressions) || 0),
                    ctr: Number(r?.ctr) || 0,
                    position: Number(r?.position) || 0,
                }))
                .filter((r: any) => /^\d{4}-\d{2}-\d{2}$/.test(r.date))
                .sort((a: any, b: any) => a.date.localeCompare(b.date));

            const row = Array.isArray(res.rows) && res.rows.length > 0 ? res.rows[0] : null;
            const clicks = Math.round(Number(row?.clicks) || 0);
            const impressions = Math.round(Number(row?.impressions) || 0);
            const ctr = Number(((Number(row?.ctr) || 0) * 100).toFixed(2));
            const position = Number((Number(row?.position) || 0).toFixed(1));

            let statusLabel = 'Chưa có lưu lượng';
            let statusClass = 'bg-slate-100 text-slate-600';
            if (clicks >= 500 || (clicks > 0 && position > 0 && position <= 12)) {
                statusLabel = 'Khỏe mạnh';
                statusClass = 'bg-emerald-50 text-emerald-700';
            } else if (clicks > 0 || impressions >= 100) {
                statusLabel = 'Đang tăng trưởng';
                statusClass = 'bg-blue-50 text-blue-700';
            } else if (impressions > 0) {
                statusLabel = 'Cần tối ưu SEO';
                statusClass = 'bg-amber-50 text-amber-700';
            }

            const result = {
                loading: false,
                loaded: true,
                error: '',
                clicks,
                impressions,
                ctr,
                position,
                statusLabel,
                statusClass,
                dailyRows,
            };
            this._gscActiveSiteUrl = activeSiteUrl;
            this._healthCache.set(cacheKey, { ...result, _activeSiteUrl: activeSiteUrl });
            this.healthGsc = result;
            this._rebuildGscChart();
            void this._loadGscBreakdown(reqId, force);
        } catch (err: any) {
            if (reqId !== this._yearlySummaryReqId) return;
            this.healthGsc = {
                ...this._createEmptyGscHealth(),
                loaded: true,
                error: err?.message || 'Không thể lấy dữ liệu Google Search Console.',
                statusLabel: 'Chưa kết nối',
                statusClass: 'bg-amber-50 text-amber-700',
            };
            this.gscChartOptions = null;
            this.gscTopQueries = [];
            this.gscTopPages = [];
            this.gscBreakdownLoading = false;
        } finally {
            if (reqId === this._yearlySummaryReqId) {
                this._changeDetectorRef.markForCheck();
            }
        }
    }

    private async _loadGscBreakdown(reqId: number, force: boolean): Promise<void> {
        const electron: any = (window as any).electron;
        if (!electron?.gscQuery || !this.healthGsc?.loaded || this.healthGsc?.error) {
            this.gscTopQueries = [];
            this.gscTopPages = [];
            this.gscBreakdownLoading = false;
            return;
        }

        const domain = this.yearlySummaryDomain;
        const year = this.yearlySummaryYear;
        const { startDate: yearStart, endDate: yearEnd } = this._getYearlyDateRange(year);
        const startDate = this._gscRangeStart || yearStart;
        const endDate = this._gscRangeEnd || yearEnd;
        const siteUrl = this._gscActiveSiteUrl || `https://${domain}/`;
        const cacheKey = `gsc_breakdown:${domain}:${year}:${startDate}:${endDate}`;

        if (!force && this._healthCache.has(cacheKey)) {
            const cached = this._healthCache.get(cacheKey);
            this.gscTopQueries = Array.isArray(cached?.queries) ? cached.queries : [];
            this.gscTopPages = Array.isArray(cached?.pages) ? cached.pages : [];
            this.gscBreakdownLoading = false;
            this._changeDetectorRef.markForCheck();
            return;
        }

        const bReqId = ++this._gscBreakdownReqId;
        this.gscBreakdownLoading = true;
        this._changeDetectorRef.markForCheck();

        const mapAndSort = (rows: any[]) =>
            (Array.isArray(rows) ? rows : [])
                .map((r: any) => ({
                    key: String(Array.isArray(r?.keys) ? r.keys[0] : '').trim(),
                    clicks: Math.round(Number(r?.clicks) || 0),
                    impressions: Math.round(Number(r?.impressions) || 0),
                    ctr: Number(((Number(r?.ctr) || 0) * 100).toFixed(1)),
                    position: Number((Number(r?.position) || 0).toFixed(1)),
                }))
                .filter((r) => Boolean(r.key))
                .sort((a, b) => (b.clicks - a.clicks) || (b.impressions - a.impressions))
                .slice(0, 20);

        try {
            const [qRes, pRes] = await Promise.all([
                electron
                    .gscQuery({
                        startDate,
                        endDate,
                        siteUrl,
                        dimensions: ['query'],
                        rowLimit: 25,
                    })
                    .catch(() => null),
                electron
                    .gscQuery({
                        startDate,
                        endDate,
                        siteUrl,
                        dimensions: ['page'],
                        rowLimit: 25,
                    })
                    .catch(() => null),
            ]);

            if (reqId !== this._yearlySummaryReqId || bReqId !== this._gscBreakdownReqId) return;

            const queries = mapAndSort(qRes?.rows);
            const pages = mapAndSort(pRes?.rows);
            this._healthCache.set(cacheKey, { queries, pages });
            this.gscTopQueries = queries;
            this.gscTopPages = pages;
        } finally {
            if (reqId === this._yearlySummaryReqId && bReqId === this._gscBreakdownReqId) {
                this.gscBreakdownLoading = false;
                this._changeDetectorRef.markForCheck();
            }
        }
    }

    private async _loadHealthPageSpeed(reqId: number, force: boolean): Promise<void> {
        const domain = this.yearlySummaryDomain;
        const strategy = this.healthPageSpeed.strategy || 'desktop';
        const cacheKey = `psi:${domain}:${strategy}`;

        if (!force && this._healthCache.has(cacheKey)) {
            this.healthPageSpeed = { ...this._healthCache.get(cacheKey) };
            this._changeDetectorRef.markForCheck();
            return;
        }

        this.healthPageSpeed = {
            ...this._createEmptyPageSpeedHealth(strategy),
            loading: true,
        };
        this._changeDetectorRef.markForCheck();

        try {
            const savedSettings = getSettings() || this.multiAccountService.getItem('settings') || {};
            const keys = collectPageSpeedApiKeys(savedSettings?.pageSpeedApiKey);
            const candidates: string[] = keys.length > 0 ? keys : [''];
            const targetUrl = `https://${domain}`;

            let data: any = null;
            let lastErrorMsg = '';

            for (let i = 0; i < candidates.length; i++) {
                const key = candidates[i];
                const keyQuery = key ? `&key=${encodeURIComponent(key)}` : '';
                const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=${strategy}${keyQuery}&category=performance&category=accessibility&category=best-practices&category=seo`;

                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 45000);
                let resp: Response;
                try {
                    resp = await fetch(apiUrl, { signal: controller.signal });
                } finally {
                    clearTimeout(timer);
                }

                if (reqId !== this._yearlySummaryReqId) return;

                const parsed = await resp.json().catch(() => null);
                if (resp.ok && parsed?.lighthouseResult) {
                    data = parsed;
                    break;
                }

                lastErrorMsg = parsed?.error?.message || `PageSpeed trả về lỗi HTTP ${resp.status}`;
                if (!isPageSpeedQuotaError(resp.status, lastErrorMsg) || i === candidates.length - 1) {
                    throw new Error(lastErrorMsg);
                }
            }

            if (!data?.lighthouseResult) {
                throw new Error(lastErrorMsg || 'Không thể đo Google PageSpeed Insights.');
            }

            const cats = data.lighthouseResult.categories || {};
            const audits = data.lighthouseResult.audits || {};
            const toScore = (c: any) =>
                typeof c?.score === 'number' ? Math.round(c.score * 100) : null;

            const performance = toScore(cats['performance']);
            const seo = toScore(cats['seo']);
            const bestPractices = toScore(cats['best-practices']);
            const accessibility = toScore(cats['accessibility']);

            const fcp = String(audits['first-contentful-paint']?.displayValue || '-');
            const lcp = String(audits['largest-contentful-paint']?.displayValue || '-');
            const tbt = String(audits['total-blocking-time']?.displayValue || '-');
            const cls = String(audits['cumulative-layout-shift']?.displayValue || '-');

            let statusLabel = 'Trung bình';
            let statusClass = 'bg-amber-50 text-amber-700';
            if (performance !== null && performance >= 85 && (seo === null || seo >= 85)) {
                statusLabel = 'Tốt';
                statusClass = 'bg-emerald-50 text-emerald-700';
            } else if (performance !== null && performance < 50) {
                statusLabel = 'Chậm · Cần tối ưu';
                statusClass = 'bg-red-50 text-red-600';
            }

            const result = {
                loading: false,
                loaded: true,
                error: '',
                strategy,
                performance,
                seo,
                bestPractices,
                accessibility,
                fcp,
                lcp,
                tbt,
                cls,
                statusLabel,
                statusClass,
            };
            this._healthCache.set(cacheKey, result);
            this.healthPageSpeed = result;
        } catch (err: any) {
            if (reqId !== this._yearlySummaryReqId) return;
            const errMsg =
                err?.name === 'AbortError'
                    ? 'Hết thời gian chờ Google PageSpeed (45s). Hãy bấm Kiểm tra lại.'
                    : err?.message || 'Không thể kiểm tra Google PageSpeed Insights.';
            this.healthPageSpeed = {
                ...this._createEmptyPageSpeedHealth(strategy),
                loaded: true,
                error: errMsg,
                statusLabel: 'Lỗi đo tốc độ',
                statusClass: 'bg-red-50 text-red-600',
            };
        } finally {
            if (reqId === this._yearlySummaryReqId) {
                this._changeDetectorRef.markForCheck();
            }
        }
    }

    private async _loadHealthGa(reqId: number, force: boolean): Promise<void> {
        const domain = this.yearlySummaryDomain;
        const year = this.yearlySummaryYear;
        const propId = this.yearlySummaryGa4PropertyId;

        if (!propId) {
            this.healthGa = {
                ...this._createEmptyGaHealth(),
                loaded: true,
                missingPropertyId: true,
                error: 'Domain này chưa gắn GA4 Property ID trong mục Cấu hình domain.',
                statusLabel: 'Chưa gắn GA4',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this._changeDetectorRef.markForCheck();
            return;
        }

        const cacheKey = `ga:${domain}:${propId}:${year}`;
        if (!force && this._healthCache.has(cacheKey)) {
            this.healthGa = { ...this._healthCache.get(cacheKey) };
            this._changeDetectorRef.markForCheck();
            return;
        }

        const electron: any = (window as any).electron;
        if (!electron?.analyticsReport) {
            this.healthGa = {
                ...this._createEmptyGaHealth(),
                loaded: true,
                error: 'Cần chạy trên ứng dụng AI.Type Desktop để truy vấn Google Analytics 4.',
                statusLabel: 'Chưa hỗ trợ',
                statusClass: 'bg-slate-100 text-slate-600',
            };
            this._changeDetectorRef.markForCheck();
            return;
        }

        this.healthGa = { ...this._createEmptyGaHealth(), loading: true };
        this._changeDetectorRef.markForCheck();

        const { startDate, endDate } = this._getYearlyDateRange(year);
        try {
            const res = await electron.analyticsReport({
                propertyId: propId,
                startDate,
                endDate,
                metrics: ['totalUsers', 'sessions', 'screenPageViews', 'engagementRate'],
            });

            if (reqId !== this._yearlySummaryReqId) return;

            if (!res?.success) {
                throw new Error(res?.error || 'Không lấy được dữ liệu Google Analytics 4.');
            }

            const summary = res.result;
            const row0 = summary?.rows?.[0]?.metricValues || [];
            const metricMap: Record<string, number> = {};
            (summary?.metricHeaders || []).forEach((m: any, idx: number) => {
                metricMap[m.name] = Number(row0[idx]?.value ?? 0) || 0;
            });

            const totalUsers = Math.round(metricMap['totalUsers'] || 0);
            const sessions = Math.round(metricMap['sessions'] || 0);
            const screenPageViews = Math.round(metricMap['screenPageViews'] || 0);
            const engagementRate = Number(((metricMap['engagementRate'] || 0) * 100).toFixed(1));

            let statusLabel = 'Chưa có truy cập';
            let statusClass = 'bg-slate-100 text-slate-600';
            if (totalUsers >= 300 && engagementRate >= 45) {
                statusLabel = 'Khỏe mạnh';
                statusClass = 'bg-emerald-50 text-emerald-700';
            } else if (totalUsers > 0) {
                statusLabel = 'Đang hoạt động';
                statusClass = 'bg-blue-50 text-blue-700';
            }

            const result = {
                loading: false,
                loaded: true,
                error: '',
                missingPropertyId: false,
                totalUsers,
                sessions,
                screenPageViews,
                engagementRate,
                statusLabel,
                statusClass,
            };
            this._healthCache.set(cacheKey, result);
            this.healthGa = result;
        } catch (err: any) {
            if (reqId !== this._yearlySummaryReqId) return;
            this.healthGa = {
                ...this._createEmptyGaHealth(),
                loaded: true,
                error: err?.message || 'Lỗi kết nối Google Analytics 4.',
                statusLabel: 'Lỗi GA4',
                statusClass: 'bg-red-50 text-red-600',
            };
        } finally {
            if (reqId === this._yearlySummaryReqId) {
                this._changeDetectorRef.markForCheck();
            }
        }
    }

    getPageSpeedScoreColorClass(score: number | null): string {
        if (score === null) return 'text-slate-400 border-slate-200 bg-slate-50';
        if (score >= 90) return 'text-emerald-700 border-emerald-400 bg-emerald-50';
        if (score >= 50) return 'text-amber-700 border-amber-400 bg-amber-50';
        return 'text-red-600 border-red-400 bg-red-50';
    }

    getOverallDomainHealth(): { label: string; badgeClass: string; desc: string } {
        if (!this.yearlySummaryIsWebDomain) {
            return {
                label: this.yearlySummaryTypeLabel || 'Kênh mạng xã hội',
                badgeClass: 'bg-slate-100 text-slate-600',
                desc: 'Chỉ tổng kết tiến độ công việc 12 tháng',
            };
        }
        if (this.healthGsc.loading || this.healthPageSpeed.loading || this.healthGa.loading) {
            return {
                label: 'Đang kiểm tra...',
                badgeClass: 'bg-blue-50 text-blue-700',
                desc: 'Đang đo GSC, PageSpeed và GA4',
            };
        }

        let score = 0;
        let signals = 0;
        if (this.healthPageSpeed.loaded && !this.healthPageSpeed.error && this.healthPageSpeed.performance !== null) {
            signals++;
            const avgPsi =
                ((this.healthPageSpeed.performance || 0) + (this.healthPageSpeed.seo || 0)) / 2;
            score += avgPsi >= 85 ? 2 : avgPsi >= 55 ? 1 : 0;
        }
        if (this.healthGsc.loaded && !this.healthGsc.error) {
            signals++;
            score += this.healthGsc.clicks >= 500 ? 2 : this.healthGsc.clicks > 0 ? 1 : 0;
        }
        if (this.healthGa.loaded && !this.healthGa.error && !this.healthGa.missingPropertyId) {
            signals++;
            score += this.healthGa.totalUsers >= 300 ? 2 : this.healthGa.totalUsers > 0 ? 1 : 0;
        }

        if (signals === 0) {
            return {
                label: 'Chưa kết nối đủ',
                badgeClass: 'bg-slate-100 text-slate-600',
                desc: 'Kết nối GSC / GA4 hoặc bấm kiểm tra lại',
            };
        }
        const ratio = score / (signals * 2);
        if (ratio >= 0.75) {
            return {
                label: 'Khỏe mạnh',
                badgeClass: 'bg-emerald-50 text-emerald-700',
                desc: `Đánh giá từ ${signals}/3 nguồn dữ liệu Google`,
            };
        }
        if (ratio >= 0.4) {
            return {
                label: 'Ổn định · Cần đẩy mạnh',
                badgeClass: 'bg-amber-50 text-amber-700',
                desc: `Đánh giá từ ${signals}/3 nguồn dữ liệu Google`,
            };
        }
        return {
            label: 'Cần tối ưu sớm',
            badgeClass: 'bg-red-50 text-red-600',
            desc: `Đánh giá từ ${signals}/3 nguồn dữ liệu Google`,
        };
    }

    /**
     * Force refresh statistics by clearing local cache
     */
    forceRefresh() {
        localStorage.removeItem('statistics');
        (window as any)['dashboard_statistics_preloaded'] = false;
        (window as any)['dashboard_domains_preloaded'] = false;
        this.fetchDomains();
        this.fetchDomainTasks();
        this.statistic(true);
    }

    /**
     * Lấy statistic
     */
    statistic(forceRefresh: boolean = false) {
        if ((window as any)['dashboard_statistics_preloaded']) {
            (window as any)['dashboard_statistics_preloaded'] = false;
            try {
                const cached = localStorage.getItem('statistics');
                if (cached) {
                    this.statistics = JSON.parse(cached);
                    const rawStats = this.statistics?.domainStats || {};
                    const normalizedStats: any = {};
                    for (const rawDomain of Object.keys(rawStats)) {
                        const normalized = this.normalizeDomain(rawDomain);
                        if (!normalized) continue;
                        if (!normalizedStats[normalized]) {
                            normalizedStats[normalized] = {};
                        }
                        for (const month of Object.keys(rawStats[rawDomain])) {
                            if (!normalizedStats[normalized][month]) {
                                normalizedStats[normalized][month] = 0;
                            }
                            normalizedStats[normalized][month] +=
                                rawStats[rawDomain][month];
                        }
                    }

                    this.statistics.domainStats = normalizedStats;
                    this.availableDomains = Object.keys(
                        this.statistics.domainStats,
                    );
                    this.updateChart();
                }
            } catch (e) {}
            return;
        }

        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        if (
            isAutoSaveLocal &&
            (window as any).electron &&
            (window as any).electron.getLocalStatistics
        ) {
            const currentUname = this.user?.name || localStorage.getItem('username');
            (window as any).electron
                .getLocalStatistics({ username: currentUname })
                .then((res: any) => {
                    if (res && res.success && res.data) {
                        const statsData = res.data;
                        const rawStats = statsData.domainStats || {};
                        const normalizedStats: any = {};
                        for (const rawDomain of Object.keys(rawStats)) {
                            const normalized = this.normalizeDomain(rawDomain);
                            if (!normalized) continue;
                            if (!normalizedStats[normalized]) {
                                normalizedStats[normalized] = {};
                            }
                            for (const month of Object.keys(
                                rawStats[rawDomain],
                            )) {
                                if (!normalizedStats[normalized][month]) {
                                    normalizedStats[normalized][month] = 0;
                                }
                                normalizedStats[normalized][month] +=
                                    rawStats[rawDomain][month];
                            }
                        }

                        this.statistics = {
                            archives:
                                statsData.archives || statsData.total || 0,
                            total: statsData.total || statsData.archives || 0,
                            done: statsData.done || 0,
                            money: statsData.money || 0,
                            writing: statsData.writing || 0,
                            domainStats: normalizedStats,
                        };
                        this.availableDomains = Object.keys(normalizedStats);
                        this.updateChart();
                        localStorage.setItem(
                            'statistics',
                            JSON.stringify(this.statistics),
                        );
                        if (this.initialLoadCount > 0) this.checkInitialLoad();
                        this._changeDetectorRef.markForCheck();
                        return;
                    }
                    this.fetchServerStatistics(forceRefresh);
                })
                .catch(() => {
                    this.fetchServerStatistics(forceRefresh);
                });
            return;
        }

        this.fetchServerStatistics(forceRefresh);
    }

    private fetchServerStatistics(forceRefresh: boolean = false) {
        const username = this.user?.name || this.multiAccountService.getItem('user')?.name || 'admin';
        let payload: any = {
            username: username,
            reportYear: this.selectedYear,
        };
        if (forceRefresh) payload.refresh = true;

        this._crawlService
            .statistics(payload)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success) {
                        const nodes = result.data || [];
                        const doneCount = nodes[0] ? nodes[0].length : 0;
                        const moneyCount = nodes[0]
                            ? nodes[0].reduce(
                                  (total: number, obj: any) =>
                                      (obj.amount || 0) + total,
                                  0,
                              )
                            : 0;
                        const writingData = nodes[1] || { total: 0 };
                        const archivesData = nodes[2] || { total: 0 };
                        const domainStatsDataRaw = nodes[3] || {};

                        const domainStatsData: any = {};
                        for (const rawDomain of Object.keys(
                            domainStatsDataRaw,
                        )) {
                            const normalized = this.normalizeDomain(rawDomain);
                            if (!normalized) continue;
                            if (!domainStatsData[normalized]) {
                                domainStatsData[normalized] = {};
                            }
                            for (const month of Object.keys(
                                domainStatsDataRaw[rawDomain],
                            )) {
                                if (!domainStatsData[normalized][month]) {
                                    domainStatsData[normalized][month] = 0;
                                }
                                domainStatsData[normalized][month] +=
                                    domainStatsDataRaw[rawDomain][month];
                            }
                        }

                        this.statistics = this.statistics || {};
                        this.statistics.domainStats = domainStatsData;
                        this.availableDomains = Object.keys(domainStatsData);
                        this.updateChart();

                        // Lấy dữ liệu cũ để không ghi đè các trường khác
                        let oldStats: any = {};
                        try {
                            const cached = localStorage.getItem('statistics');
                            if (cached) oldStats = JSON.parse(cached);
                        } catch (e) {}

                        const newStats = {
                            ...oldStats,
                            done: doneCount,
                            money: moneyCount,
                            archives: archivesData.total || archivesData || 0,
                            writing: writingData.total || writingData || 0,
                            domainStats: domainStatsData,
                        };
                        this.statistics = newStats;

                        localStorage.setItem(
                            'statistics',
                            JSON.stringify(newStats),
                        );
                    }
                },
                error: () => {
                    if (this.initialLoadCount > 0) this.checkInitialLoad();
                },
                complete: () => {
                    if (this.initialLoadCount > 0) this.checkInitialLoad();
                },
            });
    }

    /**
     * Constructor
     */
    constructor(
        private titleService: Title,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        private _fuseConfigService: FuseConfigService,
        private multiAccountService: MultiAccountService,
        private projectStore: ProjectStoreService,
        private _crawlService: CrawlService,
        private translocoService: TranslocoService,
        private _fuseSplashScreenService: FuseSplashScreenService,
        private _matDialog: MatDialog,
        private _changeDetectorRef: ChangeDetectorRef,
        private _domainService: DomainService,
        private _tasksService: TasksService,
        private toastr: ToastrService,
    ) {
        this.titleService.setTitle(`thống kê | ai.type - công cụ tạo content`);

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;

                // Chỉ bật Splash Screen khi tải trang lần đầu tiên (F5)
                this.isFirstAppLoad = !(window as any)['profile_synced'];
                if (this.isFirstAppLoad) {
                    this.initialLoadCount = 3; // Chờ cả 3 API: profile, collection, statistic
                    // Bỏ hiển thị lại splash screen vì gây khó chịu khi điều hướng từ trang khác sang
                } else {
                    this.initialLoadCount = 0;
                }

                // Kích hoạt tải dữ liệu Dashboard ngay lập tức nếu đã có thông tin tài khoản,
                // tránh vòng lặp setInterval 100ms gây trễ và kích hoạt Change Detection thừa.
                if (this.profileSyncInterval) {
                    clearInterval(this.profileSyncInterval);
                    this.profileSyncInterval = null;
                }
                const runProfileDataLoad = () => {
                    this.account();
                    this.fetchDomains();
                    this.fetchDomainTasks();
                    this.collection();
                    this.statistic();
                };
                const immediateUname = this.user?.name || this.multiAccountService.getItem('user')?.name;
                if (immediateUname) {
                    runProfileDataLoad();
                } else {
                    this.profileSyncInterval = setInterval(() => {
                        const currentUname = this.user?.name || this.multiAccountService.getItem('user')?.name;
                        if (currentUname) {
                            clearInterval(this.profileSyncInterval);
                            this.profileSyncInterval = null;
                            runProfileDataLoad();
                        }
                    }, 100);
                }

                // Get video projects being built (nguồn sự thật: đĩa qua project-store)
                setTimeout(() => {
                    this.projectStore
                        .list(this.user?.name || null)
                        .then((projects) => {
                            const allProjects = projects
                                .filter((p) => p.uuid && p.title)
                                .map((p) => {
                                    const st =
                                        this.projectStore.computeStatus(p);
                                    return { ...p, ...st };
                                });
                            this.totalVideoProjects = allProjects.length;
                            this.videoProjects = allProjects.slice(0, 12);
                        })
                        .catch((e) =>
                            console.error('[dashboard] Lỗi load video projects:', e),
                        );
                }, 150);
            });
    }

    private _chartUpdateRaf: number | null = null;

    ngOnInit(): void {
        const rawTargets = this.domainTargets;
        const normalizedTargets: any = {};
        for (const rawDomain of Object.keys(rawTargets)) {
            const normalized = this.normalizeDomain(rawDomain);
            normalizedTargets[normalized] = rawTargets[rawDomain];
        }
        this.domainTargets = normalizedTargets;
        this.rebuildDomainProgress();
        this.updateChart();
    }

    ngOnDestroy(): void {
        if (this.profileSyncInterval) {
            clearInterval(this.profileSyncInterval);
            this.profileSyncInterval = null;
        }
        if (this._chartUpdateRaf !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._chartUpdateRaf);
            this._chartUpdateRaf = null;
        }
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: this.translocoService.translate('app.notification'),
            message: message
                ? message
                : this.translocoService.translate('app.request_not_found'),
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: this.translocoService.translate('app.close'),
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: this.translocoService.translate('app.close_again'),
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/tools']);
        });
    }

    deleteVideoProject(project: any, event: MouseEvent) {
        event.stopPropagation();

        const dialogRef = this._fuseConfirmationService.open({
            title: this.translocoService.translate('app.delete_video_script'),
            message: `${this.translocoService.translate('app.are_you_sure_delete_script')} "<b>${project.title || this.translocoService.translate('app.new_project')}</b>"?<br>${this.translocoService.translate('app.action_cannot_be_undone_delete_all')}`,
            icon: {
                show: true,
                name: 'heroicons_outline:question-mark-circle',
                color: 'warn',
            },
            actions: {
                confirm: {
                    show: true,
                    label: this.translocoService.translate('app.delete'),
                    color: 'warn',
                },
                cancel: {
                    show: true,
                    label: this.translocoService.translate('app.cancel'),
                },
            },
            dismissible: true,
        });

        dialogRef.afterClosed().subscribe(async (result) => {
            if (result === 'confirmed') {
                // Xóa dữ liệu cấu trúc trên đĩa (meta/timeline/casting) + registry
                await this.projectStore.remove(
                    this.user?.name || null,
                    project.uuid,
                );

                // Cập nhật mảng trên UI
                this.videoProjects = this.videoProjects.filter(
                    (p) => p.uuid !== project.uuid,
                );
                this.totalVideoProjects--;

                // Xóa file trên đĩa qua Electron IPC
                if ((window as any).electron) {
                    try {
                        await (window as any).electron.invoke(
                            'delete-project',
                            {
                                targetUuid: project.uuid,
                                username: this.user?.name || 'admin',
                            },
                        );
                    } catch (e) {
                        console.error('Lỗi khi xóa file đĩa:', e);
                    }
                }
            }
        });
    }

    updateChart() {
        if (typeof requestAnimationFrame === 'function') {
            if (this._chartUpdateRaf !== null) {
                cancelAnimationFrame(this._chartUpdateRaf);
            }
            this._chartUpdateRaf = requestAnimationFrame(() => {
                this._chartUpdateRaf = null;
                this._renderChartsNow();
                this._changeDetectorRef.markForCheck();
            });
            return;
        }
        this._renderChartsNow();
    }

    private _renderChartsNow() {
        let domainStatsData =
            this.statistics && this.statistics.domainStats
                ? this.statistics.domainStats
                : {};
        let series = [];
        let categories = [];

        let displayDomains =
            this.selectedDomain === 'all'
                ? this.availableDomains
                : [this.selectedDomain];

        displayDomains.sort((a, b) => {
            let totalA = 0;
            if (domainStatsData[a]) {
                Object.values(domainStatsData[a]).forEach(
                    (v: any) => (totalA += v || 0),
                );
            }
            let totalB = 0;
            if (domainStatsData[b]) {
                Object.values(domainStatsData[b]).forEach(
                    (v: any) => (totalB += v || 0),
                );
            }
            return totalB - totalA;
        });

        let displayMonths =
            this.selectedMonth === 'all'
                ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                : [parseInt(this.selectedMonth, 10)];
        categories = displayMonths.map((m) => 'Tháng ' + m);

        for (let domain of displayDomains) {
            let data = [];
            for (let m of displayMonths) {
                data.push(
                    domainStatsData[domain] && domainStatsData[domain][m]
                        ? domainStatsData[domain][m]
                        : 0,
                );
            }
            series.push({
                name: domain,
                data: data,
            });
        }

        if (series.length === 0) {
            series.push({
                name: 'Chưa có bài viết',
                data: displayMonths.map(() => 0),
            });
        }

        const chartColors = [
            '#3b82f6',
            '#10b981',
            '#f59e0b',
            '#ef4444',
            '#8b5cf6',
            '#06b6d4',
            '#f43f5e',
            '#14b8a6',
        ];

        this.chartOptions = {
            series: series,
            colors: chartColors,
            chart: {
                type: 'area',
                height: 400,
                fontFamily: 'inherit',
                toolbar: { show: false },
                animations: { enabled: false },
            },
            grid: { show: false },
            stroke: { width: 3, curve: 'smooth' },
            fill: {
                type: 'gradient',
                gradient: {
                    shadeIntensity: 1,
                    opacityFrom: 0.4,
                    opacityTo: 0.05,
                    stops: [0, 90, 100],
                },
            },
            markers: { size: 0, hover: { size: 6 } },
            dataLabels: {
                enabled: true,
                offsetY: -5,
                background: { enabled: false, dropShadow: { enabled: false } },
                style: {
                    fontSize: '13px',
                    fontWeight: 600,
                    colors: chartColors,
                },
                formatter: function (val) {
                    return val > 0 ? val : '';
                },
            },
            xaxis: {
                categories: categories,
                labels: { show: false },
                axisTicks: { show: false },
                tooltip: { enabled: false },
            },
            yaxis: {
                labels: { show: false },
                min: 0,
                max: (max) => Math.max(5, Math.ceil(max * 1.3)),
            },
            tooltip: {
                shared: true,
                intersect: false,
                y: {
                    formatter: function (val: number) {
                        return val + ' bài';
                    },
                },
            },
            legend: {
                position: 'bottom',
                horizontalAlign: 'center',
                itemMargin: { horizontal: 10, vertical: 5 },
            },
        };

        if (displayDomains.length > 0) {
            // Calculate Stats for mini charts
            let total = 0;
            let activeDoms = new Set();
            let monthlyTotals = new Array(12).fill(0);

            let targetMonths =
                this.selectedMonth === 'all'
                    ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                    : [parseInt(this.selectedMonth, 10)];

            for (let d of displayDomains) {
                let hasArticlesInPeriod = false;
                for (let m = 1; m <= 12; m++) {
                    if (domainStatsData[d] && domainStatsData[d][m]) {
                        monthlyTotals[m - 1] += domainStatsData[d][m];
                        if (targetMonths.includes(m)) {
                            total += domainStatsData[d][m];
                            hasArticlesInPeriod = true;
                        }
                    }
                }
                if (hasArticlesInPeriod) activeDoms.add(d);
            }

            let activeMonthsCount = 0;
            for (let m of targetMonths) {
                if (monthlyTotals[m - 1] > 0) activeMonthsCount++;
            }
            if (activeMonthsCount === 0) activeMonthsCount = 1;

            // Evaluation logic for total articles comparison
            let currentPeriodTotal = 0;
            let previousPeriodTotal = 0;

            let now = new Date();
            let currentYear = now.getFullYear();
            let currentMonth = now.getMonth() + 1; // 1-based (1-12)

            if (this.selectedMonth !== 'all') {
                let m = parseInt(this.selectedMonth, 10);
                currentPeriodTotal = monthlyTotals[m - 1];
                previousPeriodTotal = m > 1 ? monthlyTotals[m - 2] : 0;
            } else if (this.selectedYear === currentYear) {
                currentPeriodTotal = monthlyTotals[currentMonth - 1] || 0;
                previousPeriodTotal =
                    currentMonth > 1 ? monthlyTotals[currentMonth - 2] || 0 : 0;
            } else {
                let lastActiveMonth = 11;
                while (
                    lastActiveMonth >= 0 &&
                    monthlyTotals[lastActiveMonth] === 0
                )
                    lastActiveMonth--;
                if (lastActiveMonth > 0) {
                    currentPeriodTotal = monthlyTotals[lastActiveMonth];
                    previousPeriodTotal = monthlyTotals[lastActiveMonth - 1];
                } else {
                    currentPeriodTotal = monthlyTotals[0];
                    previousPeriodTotal = 0;
                }
            }

            this.totalArticles = total;
            this.activeDomains = activeDoms.size;
            let totalDomainsCount =
                this.allDomains.length > 0
                    ? this.allDomains.length
                    : this.activeDomains || 1;

            // Tính trung bình bài viết TRONG THÁNG (hoặc tháng gần nhất có data) để so sánh trực tiếp với mục tiêu hàng tháng
            let periodTotalForAvg =
                this.selectedMonth === 'all' ? currentPeriodTotal : total;
            this.avgArticles = Math.round(
                periodTotalForAvg / totalDomainsCount,
            );

            if (currentPeriodTotal >= previousPeriodTotal) {
                this.totalArticlesStatus = {
                    text: 'Tăng trưởng tốt',
                    color: 'text-blue-600',
                    icon: 'trending_up',
                };
            } else {
                this.totalArticlesStatus = {
                    text: 'Tăng trưởng yếu',
                    color: 'text-red-600',
                    icon: 'trending_down',
                };
            }

            let totalDomainsCountForStatus =
                this.allDomains && this.allDomains.length > 0
                    ? this.allDomains.length
                    : this.collections
                      ? this.collections.length
                      : 0;
            if (this.activeDomains > totalDomainsCountForStatus / 2) {
                this.activeDomainsStatus = {
                    text: 'Hoạt động tốt',
                    color: 'text-green-600',
                    icon: 'trending_up',
                };
            } else {
                this.activeDomainsStatus = {
                    text: 'Hoạt động yếu',
                    color: 'text-red-600',
                    icon: 'trending_down',
                };
            }

            let evalMonth = 1;
            if (this.selectedMonth !== 'all') {
                evalMonth = parseInt(this.selectedMonth, 10);
            } else if (this.selectedYear === currentYear) {
                evalMonth = currentMonth;
            } else {
                let lastActiveMonth = 11;
                while (
                    lastActiveMonth >= 0 &&
                    monthlyTotals[lastActiveMonth] === 0
                )
                    lastActiveMonth--;
                evalMonth = lastActiveMonth >= 0 ? lastActiveMonth + 1 : 12;
            }

            let totalTargetForAllDomains = 0;
            displayDomains.forEach((d) => {
                totalTargetForAllDomains += this.getTargetFor(d, evalMonth);
            });

            totalDomainsCount =
                this.allDomains.length > 0
                    ? this.allDomains.length
                    : this.activeDomains || 1;
            let avgTargetPerMonth =
                totalTargetForAllDomains / totalDomainsCount;

            let target = avgTargetPerMonth;

            if (Number(this.avgArticles) >= target) {
                this.avgArticlesStatus = {
                    text: 'Đạt mục tiêu',
                    color: 'text-green-600',
                    icon: 'trending_up',
                };
            } else {
                this.avgArticlesStatus = {
                    text: 'Chưa đạt mục tiêu',
                    color: 'text-red-600',
                    icon: 'trending_down',
                };
            }

            this.progressTarget = totalTargetForAllDomains;

            // Calculate the first active month for each domain to estimate historical domain counts
            let currentMonthNum = currentMonth;
            let domainCreatedMonth: { [key: string]: number } = {};
            this.allDomains.forEach((dom) => {
                let d = dom.domain;
                let firstActive = 12; // default to end of year
                let found = false;
                if (domainStatsData[d]) {
                    for (let m = 1; m <= 12; m++) {
                        if (domainStatsData[d][m] > 0) {
                            firstActive = m;
                            found = true;
                            break;
                        }
                    }
                }
                // If a domain never published, assume it was created in the current month
                domainCreatedMonth[d] = found ? firstActive : currentMonthNum;
            });

            // Tính toán data thật cho các biểu đồ mini theo từng tháng
            let monthlyActiveDomains = new Array(12).fill(0);
            let monthlyTargets = new Array(12).fill(0);
            let progressMonthlyTotals = new Array(12).fill(0);
            totalDomainsCount =
                this.allDomains.length > 0
                    ? this.allDomains.length
                    : this.activeDomains || 1;
            for (let m = 1; m <= 12; m++) {
                let activeCount = 0;
                for (let d of displayDomains) {
                    if (domainStatsData[d] && domainStatsData[d][m] > 0)
                        activeCount++;
                }
                monthlyActiveDomains[m - 1] = activeCount;

                let targetSum = 0;
                let actualProgressSum = 0;
                displayDomains.forEach((d) => {
                    let t = this.getTargetFor(d, m);
                    targetSum += t;
                    if (t > 0 && domainStatsData[d] && domainStatsData[d][m]) {
                        actualProgressSum += domainStatsData[d][m];
                    }
                });
                monthlyTargets[m - 1] = targetSum;
                progressMonthlyTotals[m - 1] = actualProgressSum;
            }

            const commonSparklineConfig = {
                chart: {
                    type: 'area',
                    height: 60,
                    sparkline: { enabled: true },
                    animations: { enabled: false },
                },
                grid: { padding: { top: 15, bottom: 15, left: 5, right: 5 } },
                stroke: { curve: 'smooth', width: 2 },
                yaxis: {
                    min: 0,
                    max: (max) => Math.max(2, Math.ceil(max * 1.5)),
                },
                fill: {
                    type: 'gradient',
                    gradient: {
                        shadeIntensity: 1,
                        opacityFrom: 0.4,
                        opacityTo: 0.0,
                        stops: [0, 100],
                    },
                },
                tooltip: {
                    fixed: { enabled: false },
                    x: { show: false },
                    y: {
                        title: {
                            formatter: function () {
                                return '';
                            },
                        },
                    },
                    marker: { show: false },
                },
            };

            this.sparkline1 = {
                ...commonSparklineConfig,
                series: [{ data: monthlyTotals }],
                colors: ['#3b82f6'], // Blue
            };

            this.sparkline2 = {
                ...commonSparklineConfig,
                series: [{ data: monthlyActiveDomains }], // Data thật: Domain hoạt động theo tháng
                colors: ['#ef4444'], // Red
            };

            this.sparkline3 = {
                chart: {
                    type: 'line',
                    height: 60,
                    sparkline: { enabled: true },
                    animations: { enabled: true },
                },
                series: [
                    { name: 'Chỉ tiêu', data: monthlyTargets },
                    { name: 'Thực tế', data: progressMonthlyTotals },
                ],
                colors: ['#94a3b8', '#10b981'], // Gray for target, Green for actual
                stroke: { curve: 'smooth', width: [2, 2], dashArray: [4, 0] },
                yaxis: {
                    min: 0,
                    max: (max) => Math.max(5, Math.ceil(max * 1.3)),
                },
                tooltip: {
                    fixed: { enabled: false },
                    x: { show: false },
                    marker: { show: false },
                },
                grid: { padding: { top: 15, bottom: 15, left: 5, right: 5 } },
            };

            // Calculate progressCurrent from progressMonthlyTotals for Card 3
            let currentProgressPeriodTotal =
                progressMonthlyTotals[evalMonth - 1] || 0;

            this.progressCurrent = currentProgressPeriodTotal;
            this.progressPercent =
                this.progressTarget > 0
                    ? Math.min(
                          100,
                          Math.round(
                              (this.progressCurrent / this.progressTarget) *
                                  100,
                          ),
                      )
                    : 0;

            if (this.progressPercent >= 100) {
                this.progressStatus = {
                    text: 'Hoàn thành chỉ tiêu',
                    color: 'text-green-600',
                    icon: 'check_circle',
                };
            } else if (this.progressPercent >= 50) {
                this.progressStatus = {
                    text: 'Đang theo đúng tiến độ',
                    color: 'text-blue-600',
                    icon: 'trending_up',
                };
            } else {
                this.progressStatus = {
                    text: 'Cần đẩy nhanh tiến độ',
                    color: 'text-orange-500',
                    icon: 'warning',
                };
            }

            // Build Domain Detailed Chart for evalMonth
            this.evalMonthToDisplay = evalMonth;
            let domainNames = [];
            let targetSeries = [];
            let actualSeries = [];

            let domainsToChart =
                this.allDomains.length > 0
                    ? this.allDomains
                    : Array.from(activeDoms).map((d) => ({ domain: d }));

            domainsToChart.forEach((d) => {
                let domName = d.domain || d;
                domainNames.push(domName);

                let target = this.getTargetFor(domName, evalMonth);
                let actual = 0;

                if (
                    domainStatsData[domName] &&
                    domainStatsData[domName][evalMonth]
                ) {
                    actual = domainStatsData[domName][evalMonth];
                }

                targetSeries.push(target);
                actualSeries.push(actual);
            });

            this.domainChartOptions = {
                series: [
                    { name: 'Chỉ tiêu', type: 'line', data: targetSeries },
                    { name: 'Thực tế', type: 'line', data: actualSeries },
                ],
                chart: {
                    type: 'line',
                    height: 60,
                    sparkline: { enabled: true },
                    animations: { enabled: true },
                },
                colors: ['#94a3b8', '#10b981'],
                dataLabels: { enabled: false },
                stroke: { curve: 'smooth', width: [2, 2], dashArray: [4, 0] },
                xaxis: {
                    categories: domainNames,
                    labels: { show: false },
                    tooltip: { enabled: false },
                },
                yaxis: {
                    min: 0,
                    max: (max) => Math.max(5, Math.ceil(max * 1.3)),
                    labels: { show: false },
                },
                tooltip: {
                    fixed: {
                        enabled: true,
                        position: 'topRight',
                        offsetY: -20,
                        offsetX: 0,
                    },
                    x: { show: true },
                    marker: { show: false },
                },
                legend: { show: false },
                grid: { padding: { top: 15, bottom: 15, left: 5, right: 5 } },
            };
        } else {
            this.totalArticles = 0;
            this.activeDomains = 0;
            this.avgArticles = 0;

            const emptyData = new Array(12).fill(0);
            const commonSparklineConfig = {
                chart: {
                    type: 'area',
                    height: 60,
                    sparkline: { enabled: true },
                    animations: { enabled: false },
                },
                grid: { padding: { top: 15, bottom: 15, left: 5, right: 5 } },
                stroke: { curve: 'smooth', width: 2 },
                yaxis: {
                    min: 0,
                    max: (max) => Math.max(2, Math.ceil(max * 1.5)),
                },
                fill: {
                    type: 'gradient',
                    gradient: {
                        shadeIntensity: 1,
                        opacityFrom: 0.4,
                        opacityTo: 0.0,
                        stops: [0, 100],
                    },
                },
                tooltip: {
                    fixed: { enabled: false },
                    x: { show: false },
                    y: {
                        title: {
                            formatter: function () {
                                return '';
                            },
                        },
                    },
                    marker: { show: false },
                },
            };

            this.sparkline1 = {
                ...commonSparklineConfig,
                series: [{ data: emptyData }],
                colors: ['#3b82f6'],
            };
            this.sparkline2 = {
                ...commonSparklineConfig,
                series: [{ data: emptyData }],
                colors: ['#ef4444'],
            };
            this.sparkline3 = {
                ...commonSparklineConfig,
                series: [{ data: emptyData }],
                colors: ['#10b981'],
            };

            let domainNames = ['Chưa có'];
            this.domainChartOptions = {
                series: [
                    { name: 'Chỉ tiêu', type: 'line', data: [0] },
                    { name: 'Thực tế', type: 'line', data: [0] },
                ],
                chart: {
                    type: 'line',
                    height: 60,
                    sparkline: { enabled: true },
                    animations: { enabled: true },
                },
                colors: ['#94a3b8', '#10b981'],
                dataLabels: { enabled: false },
                stroke: { curve: 'smooth', width: [2, 2], dashArray: [4, 0] },
                xaxis: {
                    categories: domainNames,
                    labels: { show: false },
                    tooltip: { enabled: false },
                },
                yaxis: { min: 0, max: 5, labels: { show: false } },
                tooltip: {
                    fixed: {
                        enabled: true,
                        position: 'topRight',
                        offsetY: -20,
                        offsetX: 0,
                    },
                    x: { show: true },
                    marker: { show: false },
                },
                legend: { show: false },
                grid: { padding: { top: 15, bottom: 15, left: 5, right: 5 } },
            };
        }
        this.rebuildDomainProgress();
    }

    onFilterChange() {
        this.updateChart();
    }

    onYearChange() {
        // Fetch new data for the selected year
        const currentYear = new Date().getFullYear();
        if (this.selectedYear !== currentYear && this.selectedTaskMonth !== 'all') {
            this.selectedTaskMonth = 'all';
        }
        this.fetchDomainTasks();
        this.statistic();
    }

    openVideoProject(project: any) {
        if (!project) return;
        const targetUuid = project.uuid;
        const username = this.user?.name || 'admin';
        this.router.navigate(['/voice2video', username, targetUuid]);
    }
}
