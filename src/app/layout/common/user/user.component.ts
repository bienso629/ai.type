import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, NgZone, OnDestroy, OnInit, ViewEncapsulation } from '@angular/core';
import { Router, RouterStateSnapshot } from '@angular/router';
import { BooleanInput } from '@angular/cdk/coercion';
import { Subject, takeUntil } from 'rxjs';
import { User } from 'app/core/user/user.types';
import { UserService } from 'app/core/user/user.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { LicenseStateService } from 'app/core/auth/license-state.service';

import { UserSettingsService, getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'user',
    templateUrl: './user.component.html',
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    exportAs: 'user',
    standalone: false
})
export class UserComponent implements OnInit, OnDestroy {
    /* eslint-disable @typescript-eslint/naming-convention */
    static ngAcceptInputType_showAvatar: BooleanInput;
    /* eslint-enable @typescript-eslint/naming-convention */

    @Input() showAvatar: boolean = true;
    user: User;
    avatarLoadFailed: boolean = false;

    isAiAgentEnabled: boolean = false;
    isPro: boolean = false;
    isLicenseLocked: boolean = false;

    private _aiAgentRefreshSeq: number = 0;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    get canUseProfile(): boolean {
        return this._userService.canAccessProfile(this.user);
    }

    goto(page: string = 'settings') {
        if (page === 'profile' && !this.isPro) {
            this._router.navigate(['/settings'], { queryParams: { tab: 'active' } });
            return;
        }
        this._router.navigateByUrl(page);
    }

    gotoRenewal() {
        this._router.navigate(['/settings'], { queryParams: { tab: 'active' } });
    }

    onAvatarError(): void {
        this.avatarLoadFailed = true;
        this._changeDetectorRef.markForCheck();
    }

    async onSelectAccount(accountId: string) {
        const success = await this.multiAccountService.switchAccount(accountId);
        if (success) {
            // Ép tải lại trang để mọi Service, Interceptor, Component đều reset với data mới
            window.location.reload();
        }
    }

    /**
     * Constructor
     */
    constructor(
        private _changeDetectorRef: ChangeDetectorRef,
        private _ngZone: NgZone,
        private _router: Router,
        private _userService: UserService,
        private multiAccountService: MultiAccountService,
        private _licenseStateService: LicenseStateService,
        private _userSettingsService: UserSettingsService
    ) {
        this.isPro = this._licenseStateService.isPro();
        this.isLicenseLocked = !this.isPro;
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    /**
     * On init
     */
    ngOnInit(): void {
        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                if (user) {
                    if (user.avatar) {
                        user.avatar = user.avatar.replace(/&#x2F;/gi, '/').trim();
                        const invalidValues = ['https://type.vnnull', 'https://type.vn/null', 'https://type.vn/undefined', 'https://type.vn', 'https://type.vn/', 'null', 'undefined'];
                        if (invalidValues.includes(user.avatar) || user.avatar.endsWith('/null') || user.avatar.endsWith('/undefined')) {
                            user.avatar = null;
                        } else if (!user.avatar.startsWith('http://') && !user.avatar.startsWith('https://') && !user.avatar.startsWith('data:') && !user.avatar.startsWith('assets/')) {
                            user.avatar = 'https://type.vn' + (user.avatar.startsWith('/') ? '' : '/') + user.avatar;
                        }
                    } else {
                        user.avatar = null;
                    }
                    this.avatarLoadFailed = false;
                    this.user = user;
                    this._refreshAiAgentStatus(user);

                    // Mark for check
                    this._changeDetectorRef.markForCheck();
                } else {
                    this.user = null;
                    this.isAiAgentEnabled = false;
                    this._changeDetectorRef.markForCheck();
                }
            });

        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((settings) => {
                this._refreshAiAgentStatus(this.user || this._userService.user, settings);
            });

        this.multiAccountService.activeAccount$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this._refreshAiAgentStatus(this.user || this._userService.user);
            });

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this.isPro = !!state.valid;
                this.isLicenseLocked = !state.valid;
                this._refreshAiAgentStatus(this.user || this._userService.user);
                this._changeDetectorRef.markForCheck();
            });
    }

    private _applyAiAgentStatus(enabled: boolean): void {
        this._ngZone.run(() => {
            if (this.isAiAgentEnabled !== enabled) {
                this.isAiAgentEnabled = enabled;
            }
            this._changeDetectorRef.markForCheck();
        });
    }

    private async _refreshAiAgentStatus(user: User | null | undefined, incomingSettings?: any): Promise<void> {
        const seq = ++this._aiAgentRefreshSeq;
        if (!this._userService.canAccessPlugins(user)) {
            this._applyAiAgentStatus(false);
            return;
        }

        const srvSettings = incomingSettings ?? getSettings();
        // Ưu tiên trạng thái enableAiAgent mới nhất từ UserSettingsService (đồng bộ tức thì khi bật/tắt trong Plugins)
        // Chỉ áp dụng khi máy chưa có config cục bộ; nếu đã có, trạng thái máy là nguồn chân lý
        if (srvSettings && typeof srvSettings.enableAiAgent === 'boolean') {
            const hasLocalConfig = typeof window !== 'undefined'
                && (window as any).electronAPI?.getPluginsStatus;
            if (!hasLocalConfig) {
                this._applyAiAgentStatus(srvSettings.enableAiAgent);
                return;
            }
            // Có desktop: đi xuống đọc trạng thái config cục bộ thay vì tin server
        }

        let isAiAgentActive = false;
        if ((window as any).electronAPI && (window as any).electronAPI.getPluginsStatus) {
            try {
                const list = await (window as any).electronAPI.getPluginsStatus();
                if (seq !== this._aiAgentRefreshSeq) return;
                const aiAgent = list?.find((p: any) => p.id === 'ai_agent');
                // enabled === null nghĩa là máy chưa có config: dùng trạng thái server
                if (aiAgent && aiAgent.enabled === null && srvSettings && typeof srvSettings.enableAiAgent === 'boolean') {
                    isAiAgentActive = srvSettings.enableAiAgent;
                } else if (aiAgent && aiAgent.enabled !== null && aiAgent.enabled !== undefined) {
                    isAiAgentActive = aiAgent.enabled === true;
                }
            } catch (e) {}
        }
        if (seq !== this._aiAgentRefreshSeq) return;
        this._applyAiAgentStatus(isAiAgentActive);
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Update the user status
     *
     * @param status
     */
    updateUserStatus(status: string): void {
        // Return if user is not available
        if (!this.user) {
            return;
        }

        // Update the user
        this._userService.update({
            ...this.user,
            status
        }).subscribe();
    }

    /**
     * Sign out
     */
    signOut(): void {
        this._router.navigate(['/sign-out']);
    }
}
