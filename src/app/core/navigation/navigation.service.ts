import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, ReplaySubject, tap } from 'rxjs';
import { Navigation } from 'app/core/navigation/navigation.types';
import { UserService } from 'app/core/user/user.service';
import { FuseNavigationItem } from '@fuse/components/navigation';
import { LicenseStateService } from 'app/core/auth/license-state.service';

@Injectable({
    providedIn: 'root'
})
export class NavigationService
{
    private _navigation: ReplaySubject<Navigation> = new ReplaySubject<Navigation>(1);
    private _currentUser: any = null;
    private _latestNavigation: Navigation | null = null;

    /**
     * Constructor
     */
    constructor(
        private _httpClient: HttpClient,
        private _userService: UserService,
        private _licenseStateService: LicenseStateService
    )
    {
        this._userService.user$.subscribe(user => this._currentUser = user);
        this._licenseStateService.licenseState$.subscribe(() => {
            if (this._latestNavigation) {
                this._navigation.next({
                    compact: [...(this._latestNavigation.compact || [])],
                    default: [...(this._latestNavigation.default || [])],
                    futuristic: [...(this._latestNavigation.futuristic || [])],
                    horizontal: [...(this._latestNavigation.horizontal || [])]
                });
            }
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Accessors
    // -----------------------------------------------------------------------------------------------------

    /**
     * Getter for navigation
     */
    get navigation$(): Observable<Navigation>
    {
        return this._navigation.asObservable();
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Get all navigation data
     */
    get(): Observable<Navigation>
    {
        return this._httpClient.get<Navigation>('api/common/navigation').pipe(
            tap((navigation) => {
                const attachHiddenProperty = (items: FuseNavigationItem[]) => {
                    if (!items) return;
                    for (const item of items) {
                        const isRenewalNavItem = item.id === 'admin' || item.id === 'admin.changepass';
                        if (item.id === 'admin.ai-crawl-nodes') {
                            item.hidden = () => {
                                if (this._licenseStateService.isLicenseLocked()) return true;
                                if (!this._currentUser || !this._currentUser.groups) return true;
                                return !this._currentUser.groups.includes('nhóm-thu-thập-dữ-liệu');
                            };
                        } else if (!isRenewalNavItem) {
                            item.hidden = () => this._licenseStateService.isLicenseLocked();
                        }
                        if (item.children) {
                            attachHiddenProperty(item.children);
                        }
                    }
                };

                attachHiddenProperty(navigation.default);
                attachHiddenProperty(navigation.compact);
                attachHiddenProperty(navigation.futuristic);
                attachHiddenProperty(navigation.horizontal);

                this._latestNavigation = navigation;
                this._navigation.next(navigation);
            })
        );
    }
}
