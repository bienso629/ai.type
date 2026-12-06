import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { forkJoin, Observable, of } from 'rxjs';
import { catchError, switchMap, take, tap } from 'rxjs/operators';
import { MessagesService } from 'app/layout/common/messages/messages.service';
import { NavigationService } from 'app/core/navigation/navigation.service';
import { NotificationsService } from 'app/layout/common/notifications/notifications.service';
import { QuickChatService } from 'app/layout/common/quick-chat/quick-chat.service';
import { ShortcutsService } from 'app/layout/common/shortcuts/shortcuts.service';

import { UserService } from 'app/core/user/user.service';
import { UserClientService } from 'app/_services/user';
import { CrawlService } from 'app/_services/crawl';
import { DomainService } from 'app/_services/domain';
import { ForumService } from 'app/_services/forum';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { isAutoSaveLocalEnabled, resetUserSettingsCache, updateUserSettingsCache } from 'app/_services/user-settings.service';
import { appConfig } from 'app/core/config/app.config';

@Injectable({
    providedIn: 'root'
})
export class InitialDataResolver 
{
    private static _cachedResult: any = null;
    private static _backgroundSyncKey: string | null = null;

    public static resetCache(): void {
        InitialDataResolver._cachedResult = null;
        InitialDataResolver._backgroundSyncKey = null;
        resetUserSettingsCache();
    }

    /**
     * Constructor
     */
    constructor(
        private _messagesService: MessagesService,
        private _navigationService: NavigationService,
        private _notificationsService: NotificationsService,
        private _quickChatService: QuickChatService,
        private _shortcutsService: ShortcutsService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _crawlService: CrawlService,
        private _domainService: DomainService,
        private _forumService: ForumService,
        private _multiAccountService: MultiAccountService,
        private _licenseStateService: LicenseStateService
    ) { }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Use this resolver to resolve initial mock-api for the application
     *
     * @param route
     * @param state
     */
    resolve(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<any>
    {
        // Nếu đã từng tải dữ liệu ban đầu 1 lần thành công thì trả về ngay lập tức,
        // nhưng nếu trước đó bị khóa bản quyền (chưa chạy đồng bộ nền) và nay đã mở khóa -> chạy đồng bộ nền ngay.
        if (InitialDataResolver._cachedResult) {
            const currentUser = this._userService.user;
            if (
                currentUser?.name &&
                !this._multiAccountService.getItem('token_mismatch') &&
                !this._licenseStateService.isLicenseLocked() &&
                InitialDataResolver._backgroundSyncKey !== currentUser.name
            ) {
                this._triggerBackgroundSync(currentUser);
            }
            return of(InitialDataResolver._cachedResult);
        }

        // Fork join multiple API endpoint calls to wait all of them to finish
        const baseResolvers = forkJoin([
            this._navigationService.get(),
            this._messagesService.getAll(),
            this._notificationsService.getAll(),
            this._quickChatService.getChats(),
            this._shortcutsService.getAll()
        ]);

        // Nếu tài khoản bị token_mismatch hoặc chưa kích hoạt/hết hạn bản quyền: không gọi đồng bộ dữ liệu nặng ở nền
        if (
            this._multiAccountService.getItem('token_mismatch') ||
            this._licenseStateService.isLicenseLocked()
        ) {
            return baseResolvers.pipe(
                tap(res => {
                    InitialDataResolver._cachedResult = res;
                })
            );
        }

        const userSource$ = this._userService.user ? of(this._userService.user) : this._userService.user$.pipe(take(1));

        return userSource$.pipe(
            switchMap(user => {
                if (!user || !user.name) return baseResolvers;

                if (InitialDataResolver._backgroundSyncKey !== user.name) {
                    this._triggerBackgroundSync(user);
                }

                return baseResolvers.pipe(
                    tap(res => {
                        InitialDataResolver._cachedResult = res;
                    })
                );
            })
        );
    }

    private _triggerBackgroundSync(user: any): void {
        if (!user || !user.name || InitialDataResolver._backgroundSyncKey === user.name) {
            return;
        }
        InitialDataResolver._backgroundSyncKey = user.name;
        const selectedYear = (new Date()).getFullYear().toString();

                const profile$ = this._userClientService.profile({ name: user.name }).pipe(
                    tap(result => {
                        (window as any)['profile_synced'] = true;
                        if (result && result.success && !result._isFallback && result.data && typeof result.data === 'object') {
                            if (result.data.styles && result.data.styles.length > 0) this._multiAccountService.setItem('styles', result.data.styles);
                            if (result.data.editor) this._multiAccountService.setItem('editor', result.data.editor);
                            if (result.data.following_users) this._multiAccountService.setItem('following_users', result.data.following_users);
                            if (result.data.settings && typeof result.data.settings === 'object') {
                                // [Refactor 2026-11-11] Settings chi nam tren server: cap nhat
                                // cache RAM + appConfig, khong ghi ban sao local nua.
                                updateUserSettingsCache(result.data.settings, user.name);
                                Object.assign(appConfig.settings, result.data.settings);
                            }
                        }
                    }),
                    catchError(() => of(null))
                );

                // Đợi profile$ cập nhật xong cờ autoSaveLocal từ server trước khi đọc collections/statistics
                // để tránh đọc nhầm SQLite cục bộ sau Ctrl+R khi người dùng tắt chế độ Lưu cục bộ.
                const profileAndData$ = profile$.pipe(
                    switchMap(() => {
                        const isAutoSaveLocal = isAutoSaveLocalEnabled();

                        const collections$ = (isAutoSaveLocal && (window as any).electron && (window as any).electron.listLocalCollections)
                            ? new Observable(observer => {
                                (window as any).electron.listLocalCollections({ username: user.name }).then((res: any) => {
                                    if (res && res.success && res.data) {
                                        const lightweightCache = res.data.map((col: any) => ({
                                            _id: col._id,
                                            title: col.title,
                                            count: col.count || (col.uuid && Array.isArray(col.uuid) ? col.uuid.length : 0),
                                            lastItemUpdatedAt: col.lastItemUpdatedAt,
                                            lastUpdatedAt: col.lastUpdatedAt,
                                            lastUpdated: col.lastUpdated,
                                            updatedAt: col.updatedAt
                                        }));
                                        localStorage.setItem(`dashboard_collections_${user.name}`, JSON.stringify(lightweightCache));
                                        (window as any)['dashboard_collections_preloaded'] = true;
                                    }
                                    observer.next(res);
                                    observer.complete();
                                }).catch((err: any) => {
                                    observer.next(null);
                                    observer.complete();
                                });
                            })
                            : this._crawlService.collections({
                                username: user.name,
                                page: { size: 100 },
                                includeUuid: false
                            }).pipe(
                                tap(result => {
                                    if (result && result.success && result.data) {
                                        const lightweightCache = result.data.map((col: any) => ({
                                            _id: col._id,
                                            title: col.title,
                                            count: col.count || (col.uuid && Array.isArray(col.uuid) ? col.uuid.length : 0),
                                            lastItemUpdatedAt: col.lastItemUpdatedAt,
                                            lastUpdatedAt: col.lastUpdatedAt,
                                            lastUpdated: col.lastUpdated,
                                            updatedAt: col.updatedAt
                                        }));
                                        localStorage.setItem(`dashboard_collections_${user.name}`, JSON.stringify(lightweightCache));
                                        (window as any)['dashboard_collections_preloaded'] = true;
                                    }
                                }),
                                catchError(() => of(null))
                            );

                        const statistics$ = (isAutoSaveLocal && (window as any).electron && (window as any).electron.getLocalStatistics)
                            ? new Observable(observer => {
                                (window as any).electron.getLocalStatistics({ username: user.name }).then((res: any) => {
                                    if (res && res.success && res.data) {
                                        let oldStats: any = {};
                                        try {
                                            const cached = localStorage.getItem('statistics');
                                            if (cached) oldStats = JSON.parse(cached);
                                        } catch (e) {}

                                        const newStats = {
                                            ...oldStats,
                                            ...res.data,
                                            archives: res.data.archives !== undefined ? res.data.archives : (res.total || 0)
                                        };
                                        localStorage.setItem('statistics', JSON.stringify(newStats));
                                        (window as any)['dashboard_statistics_preloaded'] = true;
                                    }
                                    observer.next(res);
                                    observer.complete();
                                }).catch(() => {
                                    observer.next(null);
                                    observer.complete();
                                });
                            })
                            : this._crawlService.statistics({
                                username: user.name,
                                reportYear: selectedYear
                            }).pipe(
                                tap(result => {
                                    if (result && result.success) {
                                        const nodes = result.data || [];
                                        const doneCount = nodes[0] ? nodes[0].length : 0;
                                        const moneyCount = nodes[0] ? nodes[0].reduce((total: number, obj: any) => (obj.amount || 0) + total, 0) : 0;
                                        const writingData = nodes[1] || { total: 0 };
                                        const archivesData = nodes[2] || { total: 0 };
                                        const domainStatsDataRaw = nodes[3] || {};
                                        const domainStatsData: any = {};
                                        for (const rawDomain of Object.keys(domainStatsDataRaw)) {
                                            const dom = (rawDomain || '').trim().toLowerCase();
                                            if (!dom || dom.includes('[object') || dom.includes('object object')) continue;
                                            domainStatsData[rawDomain] = domainStatsDataRaw[rawDomain];
                                        }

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
                                            domainStats: domainStatsData
                                        };
                                        localStorage.setItem('statistics', JSON.stringify(newStats));
                                        (window as any)['dashboard_statistics_preloaded'] = true;
                                    }
                                }),
                                catchError(() => of(null))
                            );

                        return forkJoin([collections$, statistics$]).pipe(
                            catchError(() => of(null))
                        );
                    }),
                    catchError(() => of(null))
                );

                // Đồng bộ lại danh sách nhóm (VD: làm-phim, nhóm-đã-mua-ai-type...) chạy nền cho phiên khôi phục
                const groups$ = this._forumService.getGroups(user.server || 'vn.s3').pipe(
                    tap(result => {
                        const activeUser = this._userService.user;
                        if (!activeUser || String(activeUser.id) !== String(user.id)) {
                            return;
                        }
                        this._userService.markGroupsSynced(activeUser);
                        if (result && result.success && result.data && Array.isArray(result.data.groups) && result.data.groups.length > 0) {
                            const purchasedGroup = result.data.groups.find((g: any) =>
                                this._userService.hasPurchasedGroupDefinition([g]),
                            );
                            if (purchasedGroup?.members) {
                                this._multiAccountService.setItem('members', purchasedGroup.members);
                            }
                            const freshGroups = this._userService.extractGroupsFromForumResponse(activeUser, result.data.groups);
                            const updatedUser = { ...activeUser, groups: freshGroups };
                            this._multiAccountService.setItem('user', updatedUser);
                            this._multiAccountService.setItem('accessToken', AuthUtils._generateJWTToken(updatedUser));

                            // Nếu máy chủ xác nhận tài khoản không còn trong "nhóm-đã-mua-ai-type" -> buộc đăng xuất ngay
                            if (
                                this._userService.hasPurchasedGroupDefinition(result.data.groups) &&
                                !this._userService.hasPurchasedGroup(updatedUser)
                            ) {
                                this._userService.notifyPurchasedGroupRevoked(
                                    updatedUser,
                                    'Tài khoản của bạn không còn thuộc nhóm "nhóm-đã-mua-ai-type".',
                                );
                                return;
                            }

                            this._userService.user = updatedUser;
                        }
                    }),
                    catchError(() => of(null))
                );

                // Chạy đồng bộ nền (non-blocking) cho profile -> (collections, statistics) song song với groups
                // để Router kích hoạt màn hình ngay lập tức, KHÔNG bao giờ treo giao diện chờ mạng/SQLite.
                forkJoin([profileAndData$, groups$]).pipe(
                    catchError(() => of(null))
                ).subscribe();
    }
}
