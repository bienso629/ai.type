import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { catchError, map, switchMap, take, tap } from 'rxjs/operators';
import { Shortcut } from 'app/layout/common/shortcuts/shortcuts.types';
import { FuseConfigService } from '@fuse/services/config';
import { AppConfig, appConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { HelperService } from 'app/helper.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { MultiAccountService } from 'app/_services/multi-account.service';

const HTTP_OPTIONS = {
    headers: new HttpHeaders({
        'content-type': 'application/json',
    }),
};

const DEFAULT_SHORTCUTS: Shortcut[] = [
    {
        id: '2496f42e-2f25-4e34-83d5-3ff9568fd984',
        label: 'Viết bài',
        description: 'Công cụ giúp bạn viết bài nhanh, chính xác & mượt mà hơn',
        icon: 'feather:book',
        link: '/archives',
        useRouter: true,
        order: 0,
    },
    {
        id: '56a0a561-17e7-40b3-bd75-0b6cef230b7e',
        label: 'Từ điển',
        description: 'Tra cứu & giải nghĩa các từ tiếng Việt phục vụ cho Văn bản',
        icon: 'feather:type',
        link: '/synonym',
        useRouter: true,
        order: 1,
    },
];

@Injectable({
    providedIn: 'root',
})
export class ShortcutsService {
    private _shortcuts = new BehaviorSubject<Shortcut[]>(DEFAULT_SHORTCUTS.map((s) => ({ ...s })));
    private _config: AppConfig = appConfig;
    private _user: User | null = null;
    private _syncedUsername = '';
    private _isSyncing = false;

    constructor(
        private _httpClient: HttpClient,
        private _h: HelperService,
        private _userService: UserService,
        private _fuseConfigService: FuseConfigService,
        private _multiAccountService: MultiAccountService
    ) {
        this._fuseConfigService.config$.subscribe((config: AppConfig) => {
            if (config) {
                this._config = config;
            }
        });

        this._userService.user$.subscribe((user: User) => {
            const prevName = this._user?.name || '';
            this._user = user || null;
            const nextName = user?.name || '';
            if (nextName && (nextName !== prevName || this._syncedUsername !== nextName)) {
                this.getAll(true).subscribe();
            }
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Accessors
    // -----------------------------------------------------------------------------------------------------

    get shortcuts$(): Observable<Shortcut[]> {
        return this._shortcuts.asObservable();
    }

    isSyncedForCurrentUser(): boolean {
        const ctx = this._resolveApiContext();
        return Boolean(ctx && this._syncedUsername === ctx.username);
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Private helpers
    // -----------------------------------------------------------------------------------------------------

    private _getCacheKey(username?: string): string {
        const u = String(username || this._user?.name || '').trim();
        return u ? `ai_shortcuts_${u}` : 'ai_shortcuts';
    }

    private _loadCache(username?: string): Shortcut[] {
        const keys = [this._getCacheKey(username), 'ai_shortcuts'];
        for (const k of keys) {
            try {
                const raw = localStorage.getItem(k);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    return parsed;
                }
            } catch (_) {}
        }
        return DEFAULT_SHORTCUTS.map((s) => ({ ...s }));
    }

    private _saveCache(shortcuts: Shortcut[], username?: string): void {
        try {
            const json = JSON.stringify(shortcuts || []);
            localStorage.setItem(this._getCacheKey(username), json);
            localStorage.setItem('ai_shortcuts', json);
        } catch (_) {}
    }

    private _resolveApiContext(): {
        apiBase: string;
        gen: string;
        username: string;
        appToken: string;
    } | null {
        if (this._multiAccountService.getItem('token_mismatch')) {
            return null;
        }
        const activeInfoRaw = this._multiAccountService.getItem('active_info');
        if (!activeInfoRaw) return null;

        const activeInfo = AuthUtils._getActiveInfo(activeInfoRaw);
        const activeUser = activeInfo?.['user'];
        const appToken = String(activeUser?.['appToken'] || '').trim();
        if (!appToken) return null;

        const username = String(
            this._user?.name ||
            (this._user as any)?.username ||
            activeUser?.['username'] ||
            activeUser?.['owner'] ||
            ''
        ).trim();
        if (!username) return null;

        const settings = this._config?.settings || appConfig.settings;
        const apiMap = settings?.api || appConfig.settings.api;
        const serverKey = String((this._user as any)?.server || activeUser?.['server'] || 'vn.s3').trim();
        const apiBase = apiMap?.[serverKey] || apiMap?.['vn.s3'] || '';
        const gen = settings?.gen || appConfig.settings.gen;

        if (!apiBase || !gen) return null;
        return { apiBase, gen, username, appToken };
    }

    private _postServer(
        action: 'all' | 'add' | 'edit' | 'delete' | 'sync',
        extraBody: Record<string, any> = {}
    ): Observable<any> | null {
        const ctx = this._resolveApiContext();
        if (!ctx) return null;

        const payload = {
            ...extraBody,
            username: ctx.username,
            appId: 'ai.typing',
            appToken: ctx.appToken,
        };
        const url = `${ctx.apiBase}/shortcuts/${action}`;
        const encryptedBody = {
            params: this._h.encrypt(payload, ctx.gen),
        };
        return this._httpClient.post<any>(url, encryptedBody, HTTP_OPTIONS);
    }

    private _normalizeShortcut(item: any, idx = 0): Shortcut {
        const id = String(item?.id || item?._id || Math.random().toString(36).substring(2, 15));
        const link = String(item?.link || '').trim();
        return {
            id,
            _id: item?._id || id,
            label: String(item?.label || '').trim(),
            description: item?.description !== undefined && item?.description !== null ? String(item.description) : '',
            icon: String(item?.icon || 'feather:star').trim() || 'feather:star',
            link,
            useRouter: item?.useRouter !== undefined ? Boolean(item.useRouter) : !/^https?:\/\//i.test(link),
            order: Number.isFinite(Number(item?.order)) ? Number(item.order) : idx,
            createdAt: item?.createdAt || null,
            updatedAt: item?.updatedAt || null,
        };
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Tải toàn bộ danh sách công cụ lối tắt từ cơ sở dữ liệu API Server
     * (tự đồng bộ dữ liệu mặc định/cục bộ lên server trong lần đầu khởi tạo của tài khoản).
     */
    getAll(forceServer = false): Observable<Shortcut[]> {
        const ctx = this._resolveApiContext();
        const cached = this._loadCache(ctx?.username);

        // Emit ngay cache hiện có để UI không bị chớp trống trong lúc chờ API server
        if (!this._syncedUsername) {
            this._shortcuts.next(cached);
        }

        if (!ctx) {
            this._shortcuts.next(cached);
            return of(cached);
        }

        if (!forceServer && this._syncedUsername === ctx.username) {
            return of(this._shortcuts.value);
        }
        if (this._isSyncing) {
            return of(this._shortcuts.value);
        }

        this._isSyncing = true;
        const req$ = this._postServer('all');
        if (!req$) {
            this._isSyncing = false;
            return of(cached);
        }

        return req$.pipe(
            switchMap((res: any) => {
                if (!res || res.error) {
                    this._isSyncing = false;
                    return of(cached);
                }
                const serverList: Shortcut[] = Array.isArray(res.data)
                    ? res.data.map((d: any, i: number) => this._normalizeShortcut(d, i))
                    : [];

                // Nếu tài khoản chưa từng khởi tạo bảng shortcuts trên server -> đồng bộ danh sách cục bộ/mặc định lên DB
                if (res.initialized === false && serverList.length === 0) {
                    const seed = cached.length > 0 ? cached : DEFAULT_SHORTCUTS.map((s) => ({ ...s }));
                    const syncReq$ = this._postServer('sync', { shortcuts: seed });
                    if (syncReq$) {
                        return syncReq$.pipe(
                            map((syncRes: any) => {
                                const synced = Array.isArray(syncRes?.data)
                                    ? syncRes.data.map((d: any, i: number) => this._normalizeShortcut(d, i))
                                    : seed;
                                this._syncedUsername = ctx.username;
                                this._saveCache(synced, ctx.username);
                                this._shortcuts.next(synced);
                                this._isSyncing = false;
                                return synced;
                            }),
                            catchError(() => {
                                this._isSyncing = false;
                                this._shortcuts.next(seed);
                                return of(seed);
                            })
                        );
                    }
                }

                this._syncedUsername = ctx.username;
                this._saveCache(serverList, ctx.username);
                this._shortcuts.next(serverList);
                this._isSyncing = false;
                return of(serverList);
            }),
            catchError((err) => {
                console.warn('[ShortcutsService] Không thể tải từ API server, tạm dùng cache cục bộ:', err?.message || err);
                this._isSyncing = false;
                this._shortcuts.next(cached);
                return of(cached);
            })
        );
    }

    /**
     * Tạo mới một công cụ lối tắt và lưu vào cơ sở dữ liệu API Server
     */
    create(shortcut: Shortcut): Observable<Shortcut> {
        const ctx = this._resolveApiContext();
        const req$ = this._postServer('add', { shortcut });

        if (!req$ || !ctx) {
            return this.shortcuts$.pipe(
                take(1),
                map((shortcuts) => {
                    const newShortcut = this._normalizeShortcut(
                        { ...shortcut, id: Math.random().toString(36).substring(2, 15) },
                        shortcuts.length
                    );
                    const updated = [...shortcuts, newShortcut];
                    this._saveCache(updated, ctx?.username);
                    this._shortcuts.next(updated);
                    return newShortcut;
                })
            );
        }

        return req$.pipe(
            map((res: any) => {
                if (res && !res.error && res.data) {
                    const created = this._normalizeShortcut(res.data, this._shortcuts.value.length);
                    const updated = [...this._shortcuts.value, created];
                    this._syncedUsername = ctx.username;
                    this._saveCache(updated, ctx.username);
                    this._shortcuts.next(updated);
                    return created;
                }
                throw new Error(res?.message || 'Không thể lưu shortcut lên server');
            }),
            catchError((err) => {
                console.warn('[ShortcutsService] Lỗi lưu mới lên API server, lưu tạm cục bộ:', err?.message || err);
                const fallback = this._normalizeShortcut(
                    { ...shortcut, id: Math.random().toString(36).substring(2, 15) },
                    this._shortcuts.value.length
                );
                const updated = [...this._shortcuts.value, fallback];
                this._saveCache(updated, ctx.username);
                this._shortcuts.next(updated);
                return of(fallback);
            })
        );
    }

    /**
     * Cập nhật công cụ lối tắt trên cơ sở dữ liệu API Server
     */
    update(id: string, shortcut: Shortcut): Observable<Shortcut> {
        const ctx = this._resolveApiContext();
        const req$ = this._postServer('edit', { id, shortcut: { ...shortcut, id } });

        const applyLocal = (savedItem?: Shortcut): Shortcut | null => {
            const list = [...this._shortcuts.value];
            const index = list.findIndex((item) => item.id === id);
            if (index === -1) return savedItem || null;
            const merged = savedItem || this._normalizeShortcut({ ...list[index], ...shortcut, id }, index);
            list[index] = merged;
            this._saveCache(list, ctx?.username);
            this._shortcuts.next(list);
            return merged;
        };

        if (!req$ || !ctx) {
            return of(applyLocal() as Shortcut);
        }

        return req$.pipe(
            map((res: any) => {
                if (res && !res.error && res.data) {
                    const saved = this._normalizeShortcut(res.data);
                    this._syncedUsername = ctx.username;
                    return applyLocal(saved) as Shortcut;
                }
                throw new Error(res?.message || 'Không thể cập nhật shortcut trên server');
            }),
            catchError((err) => {
                console.warn('[ShortcutsService] Lỗi cập nhật trên API server, cập nhật tạm cục bộ:', err?.message || err);
                return of(applyLocal() as Shortcut);
            })
        );
    }

    /**
     * Xóa công cụ lối tắt trên cơ sở dữ liệu API Server
     */
    delete(id: string): Observable<boolean> {
        const ctx = this._resolveApiContext();
        const req$ = this._postServer('delete', { id });

        const removeLocal = (): boolean => {
            const list = [...this._shortcuts.value];
            const index = list.findIndex((item) => item.id === id);
            if (index !== -1) {
                list.splice(index, 1);
                this._saveCache(list, ctx?.username);
                this._shortcuts.next(list);
                return true;
            }
            return false;
        };

        if (!req$ || !ctx) {
            return of(removeLocal());
        }

        return req$.pipe(
            map((res: any) => {
                if (res && !res.error) {
                    this._syncedUsername = ctx.username;
                    return removeLocal();
                }
                throw new Error(res?.message || 'Không thể xóa shortcut trên server');
            }),
            catchError((err) => {
                console.warn('[ShortcutsService] Lỗi xóa trên API server, xóa tạm cục bộ:', err?.message || err);
                return of(removeLocal());
            })
        );
    }
}
