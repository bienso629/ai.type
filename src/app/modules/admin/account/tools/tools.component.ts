import {
    ChangeDetectorRef,
    Component,
    inject,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { FuseConfigService } from '@fuse/services/config';
import { AppConfig } from 'app/core/config/app.config';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import type { SwiperOptions } from 'swiper/types';
import { A11y, Mousewheel, Navigation, Pagination } from 'swiper/modules';
import { Subject, takeUntil } from 'rxjs';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { ToastrService } from 'ngx-toastr';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'ai-tools',
    templateUrl: './tools.component.html',
    encapsulation: ViewEncapsulation.None,
    styles: [
        `
            @keyframes zalo-simple-blink {
                0%,
                100% {
                    opacity: 0.75;
                    filter: drop-shadow(0 0 1px rgba(0, 104, 255, 0.25));
                }
                50% {
                    opacity: 1;
                    filter: drop-shadow(0 0 5px rgba(0, 104, 255, 0.65));
                }
            }
            .zalo-background-running {
                color: #0068ff !important;
                display: inline-block !important;
                animation: zalo-simple-blink 2.2s infinite ease-in-out;
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AIToolsComponent implements OnInit, OnDestroy {
    year: number = 2023;
    config: AppConfig;
    user: User;

    isZaloInstalled: boolean = false;
    isZaloRunningBackground: boolean = false;
    isTiktokPluginActive: boolean = false;
    isPro: boolean = false;

    cols: number;
    rowHeight: string = '1:1';

    gridByBreakpoint = {
        xl: 4,
        lg: 4,
        md: 4,
        sm: 3,
        xs: 2,
    };

    rowHeightByBreakpoint = {
        xl: '1:1',
        lg: '1:1',
        md: '1:1',
        sm: '1:1',
        xs: '1:1',
    };

    public swipe: SwiperOptions = {
        modules: [Navigation, Pagination, A11y, Mousewheel],
        autoHeight: false,
        direction: 'horizontal',
        mousewheel: true,
        autoplay: false,
        keyboard: true,
        loop: false,
        hashNavigation: false,
        spaceBetween: 0,
        navigation: false,
        pagination: { clickable: true, dynamicBullets: true },
        slidesPerView: 1,
        centeredSlides: true,
        grid: {
            fill: 'row',
            rows: 1,
        },
        breakpoints: {
            '576': { slidesPerView: 1 },
            '768': { slidesPerView: 1 },
            '992': { slidesPerView: 1 },
        },
    };

    public cn = {
        cn2: 0,
        cn3: 0,
    };
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * Constructor
     */
    constructor(
        private titleService: Title,
        private _userService: UserService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private breakpointObserver: BreakpointObserver,
        private cd: ChangeDetectorRef,
        private _licenseStateService: LicenseStateService,
        private _router: Router,
        private _toastr: ToastrService,
    ) {
        this.titleService.setTitle(
            `bộ công cụ | ai.type - công cụ tạo content`,
        );
        this.isPro = this._licenseStateService.isPro();

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this.isPro = state.valid;
                this.cd.markForCheck();
            });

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
                this.cn = this._userService.permissionF(user);
                this.user = user;
            });

        this.breakpointObserver
            .observe([
                Breakpoints.XSmall,
                Breakpoints.Small,
                Breakpoints.Medium,
                Breakpoints.Large,
                Breakpoints.XLarge,
            ])
            .subscribe((result) => {
                if (result.matches) {
                    if (result.breakpoints[Breakpoints.XSmall]) {
                        this.cols = this.gridByBreakpoint.xs;
                        this.rowHeight = this.rowHeightByBreakpoint.xs;
                    }
                    if (result.breakpoints[Breakpoints.Small]) {
                        this.cols = this.gridByBreakpoint.sm;
                        this.rowHeight = this.rowHeightByBreakpoint.sm;
                    }
                    if (result.breakpoints[Breakpoints.Medium]) {
                        this.cols = this.gridByBreakpoint.md;
                        this.rowHeight = this.rowHeightByBreakpoint.md;
                    }
                    if (result.breakpoints[Breakpoints.Large]) {
                        this.cols = this.gridByBreakpoint.lg;
                        this.rowHeight = this.rowHeightByBreakpoint.lg;
                    }
                    if (result.breakpoints[Breakpoints.XLarge]) {
                        this.cols = this.gridByBreakpoint.xl;
                        this.rowHeight = this.rowHeightByBreakpoint.xl;
                    }
                    this.cd.markForCheck();
                }
            });
    }

    get canUseAffiliate(): boolean {
        return this._userService.canAccessAffiliate(this.user);
    }

    get canUseTrend(): boolean {
        return this._userService.canAccessDataCollection(this.user);
    }

    get canUseCollect(): boolean {
        return this._userService.canAccessDataCollection(this.user);
    }

    get canUseChatbot(): boolean {
        return this._userService.canAccessChatbot(this.user);
    }

    get canUseAutomation(): boolean {
        return this._userService.canAccessAutomation(this.user);
    }

    get canUseCheckSeo(): boolean {
        return this._userService.canAccessSeoAnalytics(this.user);
    }

    get hasPurchasedGroup(): boolean {
        return this._userService.hasPurchasedGroup(this.user);
    }

    get hasAffiliateGroup(): boolean {
        return this._userService.hasGroup(this.user, UserService.AFFILIATE_GROUP_SLUG);
    }

    get hasDataCollectionGroup(): boolean {
        return this._userService.hasGroup(this.user, UserService.DATA_COLLECTION_GROUP_SLUG);
    }

    get hasChatbotGroup(): boolean {
        return this._userService.hasGroup(this.user, UserService.CHATBOT_GROUP_SLUG);
    }

    get hasAutomationGroup(): boolean {
        return this._userService.hasGroup(this.user, UserService.AUTOMATION_GROUP_SLUG);
    }

    get hasSeoAnalyticsGroup(): boolean {
        return this._userService.hasGroup(this.user, UserService.SEO_ANALYTICS_GROUP_SLUG);
    }

    openProTool(commands: any[], queryParams?: any, featureName?: string): void {
        if (!this.isPro) {
            const label = featureName ? `Tính năng "${featureName}"` : 'Tính năng này';
            this._toastr.warning(
                `${label} dành cho tài khoản Pro. Vui lòng thanh toán nâng cấp tài khoản lên Pro để sử dụng.`,
            );
            this._router.navigate(['/settings'], { queryParams: { tab: 'active' } });
            return;
        }
        this._router.navigate(commands, queryParams ? { queryParams } : undefined);
    }

    ngOnInit(): void {
        this.checkPlugins();
    }

    async checkPlugins() {
        const settings = getSettings() || {};

        if (
            (window as any).electronAPI &&
            (window as any).electronAPI.getPluginsStatus
        ) {
            try {
                const list = await (
                    window as any
                ).electronAPI.getPluginsStatus();
                const zalo = list.find((p: any) => p.id === 'zalo_reply');
                this.isZaloInstalled = zalo
                    ? zalo.installed && zalo.enabled
                    : false;
                this.isZaloRunningBackground = zalo
                    ? zalo.installed && zalo.enabled
                    : false;

                const tiktok = list.find((p: any) => p.id === 'tiktok_100');
                const isTiktokEnabled = tiktok ? (tiktok.installed ? (tiktok.installed && tiktok.enabled) : tiktok.enabled) : false;
                const hasMxhauto = !!(settings.mxhauto && String(settings.mxhauto).trim() !== '' && String(settings.mxhauto).trim() !== 'http://localhost:404');
                this.isTiktokPluginActive = isTiktokEnabled || !!settings.tiktokPluginEnabled || hasMxhauto;
            } catch (e) {
                this.isZaloInstalled = false;
                this.isZaloRunningBackground = false;
                const hasMxhauto = !!(settings.mxhauto && String(settings.mxhauto).trim() !== '' && String(settings.mxhauto).trim() !== 'http://localhost:404');
                this.isTiktokPluginActive = !!settings.tiktokPluginEnabled || hasMxhauto;
            }
        } else {
            // Trên môi trường web/không có electronAPI, không có binary zalo nên tắt hoàn toàn
            this.isZaloInstalled = false;
            this.isZaloRunningBackground = false;
            const hasMxhauto = !!(settings.mxhauto && String(settings.mxhauto).trim() !== '' && String(settings.mxhauto).trim() !== 'http://localhost:404');
            this.isTiktokPluginActive = !!settings.tiktokPluginEnabled || hasMxhauto;
        }
        this.cd.detectChanges();
    }

    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
