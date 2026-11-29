import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, Route, Router, RouterStateSnapshot, UrlSegment, UrlTree } from '@angular/router';
import { catchError, from, Observable, of, switchMap } from 'rxjs';
import { AuthService } from 'app/core/auth/auth.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { UserService } from 'app/core/user/user.service';

@Injectable({
    providedIn: 'root'
})
export class AuthGuard  {
    public static _cachedActiveInfoStr: string | null = null;
    public static _cachedHasValidLicense: boolean = false;

    /**
     * Constructor
     */
    constructor(
        private _authService: AuthService,
        private _router: Router,
        private _multiAccountService: MultiAccountService,
        private _userService: UserService,
        private _licenseStateService: LicenseStateService
    ) {
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Can activate
     *
     * @param route
     * @param state
     */
    canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
        const redirectUrl = state.url;
        return this._check(redirectUrl);
    }

    /**
     * Can activate child
     *
     * @param childRoute
     * @param state
     */
    canActivateChild(childRoute: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
        const redirectUrl = state.url;
        return this._check(redirectUrl);
    }

    /**
     * Can load
     *
     * @param route
     * @param segments
     */
    canLoad(route: Route, segments: UrlSegment[]): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
        return this._check('/sign-in');
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Private methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Check if current active license is free or invalid
     */
    private _isFreeOrInvalidLicense(parsed: any): boolean {
        return AuthUtils.isFreeOrInvalidLicensePayload(parsed);
    }

    /**
     * Check the authenticated and licensed status
     *
     * @param redirectURL
     * @private
     */
    private _check(redirectURL: string): Observable<boolean | UrlTree> {
        const isSignOut = redirectURL.includes('sign-out');
        if (isSignOut) {
            return of(true);
        }

        // Check the authentication status
        return this._authService.check()
            .pipe(
                switchMap((authenticated) => {
                    // If the user is not authenticated...
                    if (!authenticated) {
                        // Redirect to the sign-in page
                        return of(this._router.createUrlTree(['/sign-in'], { queryParams: { redirectURL } }));
                    }

                    // Nếu tài khoản đã có danh sách nhóm xác thực nhưng không thuộc "nhóm-đã-mua-ai-type" -> buộc đăng xuất
                    const currentUser = this._userService.user;
                    const hasSyncedGroups =
                        !!currentUser &&
                        ((Array.isArray(currentUser.groups) && currentUser.groups.length > 0) ||
                            this._userService.isGroupsSyncedRecently(currentUser, 60 * 60 * 1000));
                    if (hasSyncedGroups && !this._userService.hasPurchasedGroup(currentUser)) {
                        this._userService.notifyPurchasedGroupRevoked(
                            currentUser,
                            'Tài khoản của bạn không còn thuộc nhóm "nhóm-đã-mua-ai-type".',
                        );
                        return of(
                            this._router.createUrlTree(['/sign-in'], {
                                queryParams: { reason: 'missing_purchased_group' },
                            }),
                        );
                    }

                    // Chờ IndexedDB nạp xong active_info trước khi đánh giá bản quyền lúc khởi động
                    return from(this._multiAccountService.isReady).pipe(
                        catchError(() => of(true)),
                        switchMap(() => {
                            const evaluation = this._licenseStateService.refresh();
                            AuthGuard._cachedActiveInfoStr = this._multiAccountService.getItem('active_info') || null;
                            AuthGuard._cachedHasValidLicense = evaluation.valid;

                            // Chưa kích hoạt license key hoặc license key đã hết hạn -> chỉ cho phép màn hình Gia hạn
                            if (!evaluation.valid) {
                                if (this._licenseStateService.isRenewalRoute(redirectURL)) {
                                    return of(true);
                                }
                                return of(
                                    this._router.createUrlTree(['/settings'], {
                                        queryParams: { tab: 'active' },
                                    }),
                                );
                            }

                            // Allow the access once authenticated and licensed
                            return of(true);
                        }),
                    );
                })
            );
    }
}
