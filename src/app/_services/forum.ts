import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FuseConfigService } from '@fuse/services/config';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { HelperService } from 'app/helper.service';
import { MultiAccountService } from './multi-account.service';

import { Observable, Subject, of, from } from 'rxjs';
import { catchError, tap, map, takeUntil, shareReplay, switchMap } from 'rxjs/operators';
import { Capacitor, CapacitorHttp } from '@capacitor/core';

let options = {
    headers: new HttpHeaders({
        'content-type': 'application/json',
    })
};

import { isAutoSaveLocalEnabled } from 'app/_services/user-settings.service';

@Injectable({
    providedIn: 'root'
})
export class ForumService {
    year: number = 2023;
    config: AppConfig;
    user: User;
    private _categoriesCache$: Observable<any> | null = null;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private http: HttpClient,
        private _h: HelperService,
        private _userService: UserService,
        private _fuseConfigService: FuseConfigService,
        private multiAccountService: MultiAccountService
    ) {
        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
            });

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });
    }

    private _loginDirectTypeVn(dataForm: any): Observable<any> {
        return from(
            (async () => {
                const getCookieStr = (headers: any) => {
                    const cookie = headers?.['set-cookie'] || headers?.['Set-Cookie'] || '';
                    if (Array.isArray(cookie)) {
                        return cookie.map(c => c.split(';')[0]).join('; ');
                    }
                    return cookie ? cookie.split(';')[0] : '';
                };

                // 1. Lấy CSRF token và initial session cookie từ /api/config
                const configRes = await CapacitorHttp.get({
                    url: 'https://type.vn/api/config',
                    headers: { 'Accept': 'application/json' }
                });
                const csrfToken = configRes.data?.csrf_token;
                const initialCookie = getCookieStr(configRes.headers);

                if (!csrfToken) {
                    throw new Error('Không thể khởi tạo phiên đăng nhập từ type.vn');
                }

                // 2. Thực hiện đăng nhập vào /login
                const loginRes = await CapacitorHttp.post({
                    url: 'https://type.vn/login',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json, text/plain, */*',
                        'x-csrf-token': csrfToken,
                        'Cookie': initialCookie
                    },
                    data: {
                        username: dataForm.username,
                        password: dataForm.password,
                        _csrf: csrfToken
                    }
                });

                if (loginRes.status !== 200) {
                    return {
                        success: false,
                        data: {
                            status: { code: 'error', message: 'Tài khoản hoặc mật khẩu không chính xác.' }
                        }
                    };
                }

                const sessionCookie = getCookieStr(loginRes.headers) || initialCookie;

                // 3. Lấy định danh slug người dùng hiện tại qua /api/me
                const meRes = await CapacitorHttp.get({
                    url: 'https://type.vn/api/me',
                    headers: {
                        'Accept': 'application/json',
                        'Cookie': sessionCookie
                    }
                });

                const rawMe = typeof meRes.data === 'string' ? meRes.data : '';
                const userSlug = rawMe.replace(/^\/user\//, '') || dataForm.username;

                // 4. Lấy chi tiết hồ sơ tài khoản từ /api/user/:slug
                const userRes = await CapacitorHttp.get({
                    url: `https://type.vn/api/user/${encodeURIComponent(userSlug)}`,
                    headers: {
                        'Accept': 'application/json',
                        'Cookie': sessionCookie
                    }
                });

                const u = userRes.data;
                if (!u || !u.uid) {
                    throw new Error('Không thể tải thông tin tài khoản từ diễn đàn.');
                }

                return {
                    success: true,
                    data: {
                        status: { code: 'ok', message: 'OK' },
                        response: {
                            uid: u.uid,
                            username: u.username || dataForm.username,
                            picture: u.picture || null,
                            postcount: u.postcount || 0,
                            reputation: u.reputation || 0,
                            status: u.status || 'online'
                        }
                    }
                };
            })()
        ).pipe(
            catchError((err) => {
                console.error('[ForumService] Lỗi đăng nhập trực tiếp qua type.vn:', err);
                return of({
                    success: false,
                    data: {
                        status: { code: 'error', message: err?.message || 'Lỗi kết nối diễn đàn.' }
                    }
                });
            })
        );
    }

    public loginv3(dataForm: any): Observable<any> {
        const serverKey = dataForm.server || 'vn.s3';
        const serverUrl = this.config?.settings?.api?.[serverKey];
        const url = `${serverUrl}/forum/login/v3`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            switchMap(res => {
                // Nếu server trả về kết quả hợp lệ
                if (res && res.data && res.data.status && res.data.status.code === 'ok') {
                    return of(res);
                }
                // Nếu server trả về lỗi hoặc 500, fallback sang đăng nhập trực tiếp type.vn
                return this._loginDirectTypeVn(dataForm);
            }),
            catchError((_) => {
                // Khi API gateway trung gian 500 / 502 / mạng ngắt, tự động xác thực trực tiếp qua type.vn
                return this._loginDirectTypeVn(dataForm);
            })
        );
    }

    public sendLoginOtp(payload: {
        uid?: any;
        username?: string;
        email?: string;
        loginMethod?: string;
        deviceLabel?: string;
        server?: string;
    }): Observable<{
        success: boolean;
        data?: {
            challengeId: string;
            maskedEmail: string;
            expiresInSec: number;
            resendCooldownSec: number;
        };
        message?: string;
        status?: number;
    }> {
        const serverKey = payload?.server || 'vn.s3';
        const baseUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';
        const genKey =
            this.config?.settings?.gen ||
            '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';
        const url = `${baseUrl}/forum/otp/send`;
        const data = {
            params: this._h.encrypt(payload || {}, genKey),
        };

        return this.http.post<any>(url, data, options).pipe(
            map((res) => ({
                success: Boolean(res?.success && res?.data?.challengeId),
                data: res?.data,
                message: res?.message,
            })),
            catchError((err) => {
                const msg =
                    err?.error?.message ||
                    err?.message ||
                    'Không thể gửi mã xác thực OTP qua email. Vui lòng thử lại.';
                return of({
                    success: false,
                    message: msg,
                    status: err?.status || 0,
                });
            }),
        );
    }

    public verifyLoginOtp(payload: {
        challengeId: string;
        otp: string;
        uid?: any;
        email?: string;
        policyAccepted?: boolean;
        policyVersion?: string;
        appVersion?: string;
        source?: string;
        deviceUuid?: string;
        deviceLabel?: string;
        server?: string;
    }): Observable<{
        success: boolean;
        data?: {
            verified: boolean;
            uid?: string;
            email?: string;
            username?: string;
            verifiedAt?: string;
            sessionToken?: string;
            sessionExpiresAt?: string;
            consentLogId?: number;
            consentRecordedAt?: string;
        };
        message?: string;
        status?: number;
    }> {
        const serverKey = payload?.server || 'vn.s3';
        const baseUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';
        const genKey =
            this.config?.settings?.gen ||
            '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';
        const url = `${baseUrl}/forum/otp/verify`;
        const data = {
            params: this._h.encrypt(payload || {}, genKey),
        };

        return this.http.post<any>(url, data, options).pipe(
            map((res) => ({
                success: Boolean(res?.success && res?.data?.verified),
                data: res?.data,
                message: res?.message,
            })),
            catchError((err) => {
                const msg =
                    err?.error?.message ||
                    err?.message ||
                    'Không thể xác thực mã OTP. Vui lòng thử lại.';
                return of({
                    success: false,
                    message: msg,
                    status: err?.status || 0,
                });
            }),
        );
    }

    public logoutServerSession(sessionToken: string, server?: string): void {
        const clean = String(sessionToken || '').trim();
        if (!/^[a-f0-9]{64}$/i.test(clean)) return;
        const serverKey = server || 'vn.s3';
        const baseUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';
        fetch(`${baseUrl}/forum/session/logout`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-user-session': clean,
            },
        }).catch(() => {});
    }

    public recordPolicyConsent(payload: {
        uid?: any;
        username?: string;
        email?: string;
        policyVersion: string;
        appVersion?: string;
        source: string;
        deviceUuid?: string;
        deviceLabel?: string;
        server?: string;
    }): Observable<{
        success: boolean;
        data?: {
            consentLogId: number;
            uid?: string;
            username?: string;
            email?: string;
            policyVersion: string;
            acceptedAt: string;
            recordedOnServer: boolean;
        };
        message?: string;
        status?: number;
    }> {
        const serverKey = payload?.server || 'vn.s3';
        const baseUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';
        const genKey =
            this.config?.settings?.gen ||
            '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';
        const url = `${baseUrl}/forum/policy-consent`;
        const data = {
            params: this._h.encrypt(payload || {}, genKey),
        };

        return this.http.post<any>(url, data, options).pipe(
            map((res) => ({
                success: Boolean(res?.success && res?.data?.recordedOnServer),
                data: res?.data,
                message: res?.message,
            })),
            catchError((err) => {
                const msg =
                    err?.error?.message ||
                    err?.message ||
                    'Không thể kết nối máy chủ để ghi nhận xác nhận chính sách. Vui lòng kiểm tra kết nối mạng và thử lại.';
                return of({
                    success: false,
                    message: msg,
                    status: err?.status || 0,
                });
            }),
        );
    }

    public group(dataForm: any): Observable<any> {
        const url = `${this.config.settings.api[dataForm.server]}/forum/group`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public groupMembers(dataForm: any): Observable<any> {
        const url = `${this.config.settings.api[dataForm.server]}/forum/group/members`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public groups(dataForm: any): Observable<any> {
        const serverKey = dataForm?.server || 'vn.s3';
        const baseUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';
        const genKey =
            this.config?.settings?.gen ||
            '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';
        const url = `${baseUrl}/forum/groups`;

        let data = {
            params: this._h.encrypt(dataForm, genKey)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    /**
     * slug to check
     *
     * @param slug
     */
    public getGroup(slug: string, server: string): Observable<any> {
        return this.group({
            slug: slug,
            server: server
        })
            .pipe(takeUntil(this._unsubscribeAll))
    }

    /**
     * slug to check
     *
     * @param slug
     */
    public getGroupMembers(slug: string, server: string, uid: number): Observable<any> {
        return this.groupMembers({
            slug: slug,
            uid: uid,
            server: server
        })
            .pipe(takeUntil(this._unsubscribeAll))
    }

    /**
     * slug to check
     *
     * @param slug
     */
    public getGroups(server: string): Observable<any> {
        const targetServer = (server && this.config?.settings?.api?.[server]) ? server : 'vn.s3';
        return this.groups({
            server: targetServer
        }).pipe(
            switchMap((res: any) => {
                if (res && res.success && res.data && Array.isArray(res.data.groups) && res.data.groups.length > 0) {
                    return of(res);
                }
                // Nếu server được chọn (vn.s1 / vn.s2 / local) lỗi hoặc ngừng phản hồi -> tự động fallback về vn.s3
                if (targetServer !== 'vn.s3') {
                    return this.groups({ server: 'vn.s3' });
                }
                return of(res);
            }),
            takeUntil(this._unsubscribeAll)
        );
    }

    private _getAppAuthPayload(): { appId?: string; appToken?: string } {
        try {
            const raw = this.multiAccountService.getItem('active_info');
            if (!raw) return {};
            const activeInfo = AuthUtils._getActiveInfo(raw);
            const appToken = activeInfo?.user?.appToken;
            if (!appToken) return {};
            return { appId: 'ai.typing', appToken };
        } catch {
            return {};
        }
    }

    public createTopic(dataForm: any): Observable<any> {
        const serverKey = this.user?.server || 'vn.s3';
        const serverBaseUrl = (this.config?.settings?.api && this.config.settings.api[serverKey]) 
            ? this.config.settings.api[serverKey] 
            : (this.config?.settings?.api?.['vn.s3'] || 'https://apiv3.type.vn/v1');
        const uid = dataForm?._uid || this.user?.id || 1;
        const genKey = this.config?.settings?.gen || '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';

        const payload = {
            ...dataForm,
            ...this._getAppAuthPayload(),
            _uid: uid
        };

        const url = `${serverBaseUrl}/forum/topic/create/${uid}`;
        const data = {
            params: this._h.encrypt(payload, genKey)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => {
                const electron = (window as any).electron;
                if (electron && electron.createLocalForumTopic) {
                    try {
                        electron.createLocalForumTopic({
                            ...payload,
                            response: res?.data?.response || res
                        });
                    } catch (e) {}
                }
                return res;
            }),
            catchError(this.handleError('createTopic', { success: false }))
        );
    }

    public category(dataForm?: any, forceRefresh: boolean = false): Observable<any> {
        if (!forceRefresh && this._categoriesCache$) {
            return this._categoriesCache$;
        }

        // Luôn gọi trực tiếp https://type.vn/api/categories từ Angular Http Client
        // để DevTools Network hiển thị rõ ràng và lấy dữ liệu chuyên mục mới nhất từ diễn đàn type.vn
        this._categoriesCache$ = this.http.get<any>('https://type.vn/api/categories').pipe(
            map((res: any) => {
                const rawList = res?.categories || [];
                const categories = rawList.map((item: any) => {
                    const cid = item.cid !== undefined ? item.cid : item.id;
                    let name = item.name || '';
                    if (name) {
                        name = name.replace(/&lsqb;/gi, '[').replace(/&rsqb;/gi, ']');
                        if (name.includes('[[category:uncategorized]]')) {
                            name = name.replace('[[category:uncategorized]]', 'Chưa phân loại');
                        }
                    }
                    return {
                        ...item,
                        cid: cid,
                        id: cid,
                        name: name
                    };
                });

                // Đồng bộ ngầm vào SQLite nếu đang chạy trong môi trường Electron
                const electron = (window as any).electron;
                if (electron && electron.saveLocalForumCategories) {
                    try {
                        electron.saveLocalForumCategories(categories);
                    } catch (e) {}
                }

                return {
                    success: true,
                    data: {
                        response: {
                            categories: categories
                        }
                    }
                };
            }),
            shareReplay(1),
            catchError((err) => {
                this._categoriesCache$ = null;
                console.warn('[ForumService] Lỗi gọi https://type.vn/api/categories trực tiếp, fallback sang local/server:', err);
                const isAutoSaveLocal = isAutoSaveLocalEnabled();
                const electron = (window as any).electron;
                if (isAutoSaveLocal && electron && electron.listLocalForumCategories) {
                    return from(electron.listLocalForumCategories(dataForm || {})).pipe(
                        map(data => data),
                        catchError(this.handleError('listLocalForumCategories', {
                            success: true,
                            data: {
                                response: {
                                    categories: [
                                        { cid: 1, id: 1, name: 'Cafe Buổi Sáng', slug: '1/cafe-buổi-sáng' },
                                        { cid: 3, id: 3, name: 'Giới thiệu Phim', slug: '3/giới-thiệu-phim' },
                                        { cid: 28, id: 28, name: 'Giới thiệu Trò chơi', slug: '28/giới-thiệu-trò-chơi' },
                                        { cid: 15, id: 15, name: 'Chuyện đời', slug: '15/chuyện-đời' },
                                        { cid: 27, id: 27, name: 'Radio Chill Phết', slug: '27/radio-chill-phết' },
                                        { cid: 25, id: 25, name: 'Truyện Hay Phết', slug: '25/truyện-hay-phết' },
                                        { cid: 29, id: 29, name: 'Mô hình AI Thiết kế', slug: '29/mô-hình-ai-thiết-kế' },
                                        { cid: 8, id: 8, name: 'Mô hình AI Âm thanh', slug: '8/mô-hình-ai-âm-thanh' },
                                        { cid: 7, id: 7, name: 'Mô hình AI sáng tạo Hình ảnh', slug: '7/mô-hình-ai-sáng-tạo-hình-ảnh' },
                                        { cid: 6, id: 6, name: 'Mô hình AI sáng tạo Video', slug: '6/mô-hình-ai-sáng-tạo-video' },
                                        { cid: 5, id: 5, name: 'Mô hình AI viết', slug: '5/mô-hình-ai-viết' },
                                        { cid: 24, id: 24, name: 'Học làm Video', slug: '24/học-làm-video' },
                                        { cid: 13, id: 13, name: 'Content SEO', slug: '13/content-seo' },
                                        { cid: 10, id: 10, name: 'Lập trình Python', slug: '10/lập-trình-python' },
                                        { cid: 12, id: 12, name: 'Bí Kíp Viết', slug: '12/bí-kíp-viết' },
                                        { cid: 4, id: 4, name: 'Chợ phần mềm', slug: '4/chợ-phần-mềm' },
                                        { cid: 14, id: 14, name: 'Phần mềm AI.TYPE', slug: '14/phần-mềm-ai-type' }
                                    ]
                                }
                            }
                        }))
                    );
                }

                if (this.config?.settings?.api && this.user?.server && dataForm?._uid) {
                    const url = `${this.config.settings.api[this.user.server]}/forum/category/${dataForm._uid}`;
                    let data = {
                        params: this._h.encrypt(dataForm, this.config.settings.gen)
                    };
                    return this.http.post<any>(url, data, options).pipe(
                        catchError(this.handleError('server', { success: false, data: { response: { categories: [] } } }))
                    );
                }

                return of({
                    success: true,
                    data: {
                        response: {
                            categories: []
                        }
                    }
                });
            })
        );
        return this._categoriesCache$;
    }

    private _notificationsCacheMap = new Map<number, Observable<any>>();

    public notification(dataForm: any, forceRefresh: boolean = false): Observable<any> {
        const uid = dataForm?._uid;
        if (!forceRefresh && uid && this._notificationsCacheMap.has(uid)) {
            return this._notificationsCacheMap.get(uid)!;
        }

        const url = `${this.config.settings.api[this.user.server]}/forum/notification/${dataForm._uid}`;

        const payload = {
            ...dataForm,
            ...this._getAppAuthPayload()
        };

        let data = {
            params: this._h.encrypt(payload, this.config.settings.gen)
        };

        const obs$ = this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            shareReplay(1),
            catchError(err => {
                if (uid) this._notificationsCacheMap.delete(uid);
                return of({ success: false, error: err });
            })
        );

        if (uid) {
            this._notificationsCacheMap.set(uid, obs$);
        }

        return obs$;
    }

    public following(dataForm: any): Observable<any> {
        const url = `${this.config.settings.api[this.user.server]}/forum/following/${dataForm.username}/${dataForm._uid}`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    // tslint:disable-next-line: typedef
    private handleError<T>(operation = 'operation', result?: T) {
        return (error: any): Observable<T> => {
            // TODO: send the error to remote logging infrastructure
            console.error(error); // log to console instead

            // TODO: better job of transforming error for user consumption
            this.log(`${operation} failed: ${error.message}`);

            // Let the app keep running by returning an empty result.
            return of(result as T);
        };
    }

    /** Log a HeroService message with the MessageService */
    // tslint:disable-next-line: typedef
    private log(message: string) {
        console.log(message);
    }
}
