import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild, ViewEncapsulation } from '@angular/core';
import { MatDrawer } from '@angular/material/sidenav';
import { Subject, takeUntil } from 'rxjs';
import { FuseMediaWatcherService } from '@fuse/services/media-watcher';
import { FuseConfigService } from '@fuse/services/config';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { UserService } from 'app/core/user/user.service';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { AppConfig } from 'app/core/config/app.config';
import { User } from 'app/core/user/user.types';
import { ToastrService } from 'ngx-toastr';

import { FuseNavigationService, FuseVerticalNavigationComponent } from '@fuse/components/navigation';

@Component({
    selector: 'settings',
    templateUrl: './settings.component.html',
    styleUrls: ['./settings.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class SettingsComponent implements OnInit, OnDestroy {
    config: AppConfig;
    user: User;
    isCompact: boolean = (localStorage.getItem('settings_is_compact') === 'true');

    @ViewChild('drawer') drawer: MatDrawer;
    drawerMode: 'over' | 'side' = 'side';
    drawerOpened: boolean = true;
    private readonly _pluginsPanel = {
        id: 'plugins',
        icon: 'feather:grid',
        title: 'Plugins',
        description: 'Tiện ích mở rộng'
    };
    private readonly _affiliatePanel = {
        id: 'affiliate',
        icon: 'feather:shopping-bag',
        title: 'Affiliate',
        description: 'Tiếp thị liên kết'
    };
    private _requestedTab: string | null = null;
    private _userLoaded: boolean = false;
    isLicenseLocked: boolean = false;

    private readonly _activePanel = {
        id: 'active',
        icon: 'feather:calendar',
        title: 'app.renewal',
        description: 'app.maintain_operation'
    };

    private readonly _basePanels: any[] = [
        {
            id: 'account',
            icon: 'feather:user',
            title: 'app.account',
            description: 'app.personal_settings'
        },
        {
            id: 'domain',
            icon: 'feather:globe',
            title: 'app.domain',
            description: 'app.connect_your_website'
        },
        {
            id: 'style',
            icon: 'feather:coffee',
            title: 'app.style',
            description: 'app.create_writing_style'
        },
        {
            id: 'font',
            icon: 'feather:type',
            title: 'Font chữ',
            description: 'Font chữ ứng dụng'
        },
        this._activePanel,
    ];

    panels: any[] = [...this._basePanels];

    selectedPanel: string = 'account';
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    get canUsePlugins(): boolean {
        return !this.isLicenseLocked && this._userService.canAccessPlugins(this.user);
    }

    get canUseAffiliate(): boolean {
        return !this.isLicenseLocked && this._userService.canAccessAffiliate(this.user);
    }

    private _syncRestrictedPanels(user: User | null | undefined): void {
        this.isLicenseLocked = this._licenseStateService.isLicenseLocked();

        if (this.isLicenseLocked) {
            this.panels = [this._activePanel];
            this.selectedPanel = 'active';
            this._requestedTab = 'active';

            const currentTab = this.activatedRoute.snapshot.queryParamMap.get('tab');
            if (currentTab !== 'active') {
                this.router.navigate([], {
                    relativeTo: this.activatedRoute,
                    queryParams: { tab: 'active' },
                    replaceUrl: true
                });
            }
            return;
        }

        const nextPanels = [...this._basePanels];
        const allowPlugins = this._userService.canAccessPlugins(user);
        if (allowPlugins) {
            const styleIdx = nextPanels.findIndex(p => p.id === 'style');
            const insertAt = styleIdx >= 0 ? styleIdx + 1 : 3;
            nextPanels.splice(insertAt, 0, this._pluginsPanel);
        }

        const allowAffiliate = this._userService.canAccessAffiliate(user);
        if (allowAffiliate) {
            const activeIdx = nextPanels.findIndex(p => p.id === 'active');
            const insertAt = activeIdx >= 0 ? activeIdx + 1 : nextPanels.length;
            nextPanels.splice(insertAt, 0, this._affiliatePanel);
        }

        this.panels = nextPanels;

        // Bảng quản trị (Admin) đã được tách hoàn toàn sang công cụ nội bộ Agent Coder
        if (this._requestedTab === 'admin' || this.selectedPanel === 'admin') {
            this.selectedPanel = 'account';
            this._requestedTab = 'account';
        }

        if (this._requestedTab === 'plugins') {
            if (allowPlugins) {
                this.selectedPanel = 'plugins';
            } else {
                this._rejectPluginsAccess();
            }
        } else if (this.selectedPanel === 'plugins' && !allowPlugins) {
            this._rejectPluginsAccess();
        }

        if (this._requestedTab === 'affiliate') {
            if (allowAffiliate) {
                this.selectedPanel = 'affiliate';
            } else {
                this._rejectAffiliateAccess();
            }
        } else if (this.selectedPanel === 'affiliate' && !allowAffiliate) {
            this._rejectAffiliateAccess();
        }
    }

    private _rejectUnlicensedAccess(showWarning: boolean = true): void {
        this.selectedPanel = 'active';
        this._requestedTab = 'active';
        if (showWarning) {
            this._toastr.warning('Vui lòng kích hoạt hoặc gia hạn License Key để mở khóa các chức năng khác.');
        }
        const currentTab = this.activatedRoute.snapshot.queryParamMap.get('tab');
        if (currentTab !== 'active') {
            this.router.navigate([], {
                relativeTo: this.activatedRoute,
                queryParams: { tab: 'active' },
                replaceUrl: true
            });
        }
    }

    private _rejectPluginsAccess(): void {
        this.selectedPanel = 'account';
        this._requestedTab = 'account';
        this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Plugins.');
        this.router.navigate([], {
            relativeTo: this.activatedRoute,
            queryParams: { tab: 'account' },
            queryParamsHandling: 'merge',
            replaceUrl: true
        });
    }

    private _rejectAffiliateAccess(): void {
        this.selectedPanel = 'account';
        this._requestedTab = 'account';
        this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép truy cập Affiliate.');
        this.router.navigate([], {
            relativeTo: this.activatedRoute,
            queryParams: { tab: 'account', livestreamOffer: null },
            queryParamsHandling: 'merge',
            replaceUrl: true
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Navigate to the panel
     *
     * @param panel
     */
    goToPanel(panel: string): void {
        if (this.isLicenseLocked && panel !== 'active') {
            this._rejectUnlicensedAccess(true);
            this._changeDetectorRef.markForCheck();
            return;
        }
        if (panel === 'admin') {
            panel = 'account';
        }
        if (panel === 'plugins' && !this.canUsePlugins) {
            this._rejectPluginsAccess();
            this._changeDetectorRef.markForCheck();
            return;
        }
        if (panel === 'affiliate' && !this.canUseAffiliate) {
            this._rejectAffiliateAccess();
            this._changeDetectorRef.markForCheck();
            return;
        }
        this.selectedPanel = panel;
        this._requestedTab = panel;
        this._changeDetectorRef.markForCheck();

        this.router.navigate([], {
            relativeTo: this.activatedRoute,
            queryParams: { tab: panel },
            queryParamsHandling: 'merge'
        });

        // Close the drawer on 'over' mode
        if (this.drawerMode === 'over') {
            this.drawer.close();
        }
    }

    toggleCompact(): void {
        this.isCompact = !this.isCompact;
        try {
            localStorage.setItem('settings_is_compact', String(this.isCompact));
        } catch (e) {}
        this.drawerOpened = true;
        this._changeDetectorRef.markForCheck();
        setTimeout(() => {
            if (this.drawer && (this.drawer as any).container) {
                (this.drawer as any).container.updateContentMargins();
            }
            window.dispatchEvent(new Event('resize'));
        }, 50);
    }

    /**
     * Get the details of the panel
     *
     * @param id
     */
    getPanelInfo(id: string): any {
        return this.panels.find(panel => panel.id === id);
    }

    /**
     * Track by function for ngFor loops
     *
     * @param index
     * @param item
     */
    trackByFn(index: number, item: any): any {
        return item.id || index;
    }

    /**
     * Constructor
     */
    constructor(
        private _userService: UserService,
        private _changeDetectorRef: ChangeDetectorRef,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private activatedRoute: ActivatedRoute,
        private router: Router,
        private _fuseMediaWatcherService: FuseMediaWatcherService,
        private _fuseNavigationService: FuseNavigationService,
        private _toastr: ToastrService,
        private _licenseStateService: LicenseStateService
    ) {
        this._syncRestrictedPanels(this._userService.user);

        this.activatedRoute.queryParams
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((params: Params) => {
                if (this._licenseStateService.isLicenseLocked()) {
                    this.isLicenseLocked = true;
                    this.panels = [this._activePanel];
                    this._rejectUnlicensedAccess(false);
                    this._changeDetectorRef.markForCheck();
                    return;
                }
                if (params && params.tab) {
                    this._requestedTab = params.tab;
                    if (params.tab === 'plugins') {
                        if (this._userLoaded) {
                            if (this.canUsePlugins) {
                                this.selectedPanel = 'plugins';
                            } else {
                                this._rejectPluginsAccess();
                            }
                        }
                    } else if (params.tab === 'affiliate') {
                        if (this._userLoaded) {
                            if (this.canUseAffiliate) {
                                this.selectedPanel = 'affiliate';
                            } else {
                                this._rejectAffiliateAccess();
                            }
                        }
                    } else if (params.tab === 'admin') {
                        this.selectedPanel = 'account';
                        this._requestedTab = 'account';
                    } else {
                        this.selectedPanel = params.tab;
                    }
                    this._changeDetectorRef.markForCheck();
                }
            });

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
                this._changeDetectorRef.markForCheck();
            });

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                this._userLoaded = true;
                this._syncRestrictedPanels(user);
                this._changeDetectorRef.markForCheck();
            });

        // Subscribe to license lock state changes
        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this._syncRestrictedPanels(this.user || this._userService.user);
                this._changeDetectorRef.markForCheck();
            });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    /**
     * On init
     */
    ngOnInit(): void {
        this.drawerMode = 'side';
        this.drawerOpened = true;
        // Subscribe to media changes
        this._fuseMediaWatcherService.onMediaChange$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(({ matchingAliases }) => {
                this.drawerMode = 'side';
                this.drawerOpened = true;
                if (matchingAliases.includes('lg')) {
                    this.isCompact = false;
                }
                else {
                    this.isCompact = true;
                }

                // Mark for check
                this._changeDetectorRef.markForCheck();
            });
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: (message) ? message : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error'
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn'
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại'
                }
            },
            dismissible: false
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            if (this.isLicenseLocked) {
                this.router.navigate(['/settings'], { queryParams: { tab: 'active' } });
            } else {
                this.router.navigate(['/tools']);
            }
        });
    }
}
