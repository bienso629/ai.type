import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FuseConfigService } from '@fuse/services/config';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { HelperService } from 'app/helper.service';
import { Observable, Subject, of, from } from 'rxjs';
import { catchError, tap, map, takeUntil, switchMap } from 'rxjs/operators';
import { MultiAccountService } from './multi-account.service';

let options = {
    headers: new HttpHeaders({
        'content-type': 'application/json',
    })
};

import { isAutoSaveLocalEnabled } from 'app/_services/user-settings.service';

@Injectable()
export class CrawlService {
    year: number = 2023;
    config: AppConfig;
    user: User;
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

    public myShares(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/myshares`;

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

    public facePost(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.appToken = activeInfo['user']['appToken'];
        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/2025`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(result => {
                if (result && result.data) {
                    return result.data;
                }

                return result;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public facePost2025(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.appToken = activeInfo['user']['appToken'];
        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';

        const url = `${this.config.settings.puppeteer}/facepost/crawler`;

        let data = {
            params: this._h.encrypt(dataForm, dataForm.appToken)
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

    public storeImage(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.puppeteer}/cdn/img`;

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

    public facePostStore(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalFacebookPost) {
            return from(electron.saveLocalFacebookPost(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalFacebookPost', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/store`;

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

    public facePosts(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.listLocalFacebookPosts) {
            return from(electron.listLocalFacebookPosts(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('listLocalFacebookPosts', { success: false, data: { docs: [], total_rows: 0 } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/archive`;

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

    public faceTotalSearchPost(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/search/total`;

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

    public faceTotalPost(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/total`;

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

    public stop(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.puppeteer}/stop`;

        let data = {
            params: this._h.encrypt(dataForm, dataForm.appToken)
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

    public facePost2Node(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalArticle) {
            const htmlContent = Array.isArray(dataForm?.content?.p) ? dataForm.content.p.join('\n\n') : (dataForm?.content?.p || dataForm?.content || '');
            const targetUuid = dataForm?.uuid || `local_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            return from(electron.saveLocalArticle({
                title: dataForm?.title || 'Bài viết cục bộ',
                url: dataForm?.url || 'localhost',
                content: htmlContent,
                done: Array.isArray(dataForm?.content?.p) ? dataForm.content.p : [htmlContent],
                domain: dataForm?.domain || 'local.ai.type',
                username: dataForm?.username || this.user?.name || 'admin',
                uuid: targetUuid
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('facePost2Node', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/2/archive`;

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

    public facePostUpdate(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/facebook/post/update`;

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

    /**
     * Cập nhật bài viết Facebook (nội dung đã viết lại, danh sách đường dẫn ảnh local...)
     * - Khi bật lưu cục bộ: ghi trực tiếp vào SQLite local_facebook_posts (INSERT OR REPLACE).
     * - Khi dùng server từ xa: gửi cập nhật lên /crawl/facebook/post/update (chỉ gửi đường dẫn ảnh, không gửi base64).
     */
    public saveFacePostChanges(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalFacebookPost) {
            return from(electron.saveLocalFacebookPost(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalFacebookPost', { success: false }))
            );
        }

        const item = dataForm?.data || dataForm || {};
        const electronApi = (window as any).electron;
        // Server /crawl/facebook/post/update hiện chỉ tăng used (không lưu nội dung),
        // nên luôn ghi thêm 1 bản vào SQLite cục bộ để giữ text/originalText/isAiRewritten
        if (electronApi?.saveLocalFacebookPost && item?._id) {
            try {
                from(electronApi.saveLocalFacebookPost({
                    ...dataForm,
                    data: item,
                    username: dataForm?.username || this.user?.name,
                })).pipe(catchError(() => of(null))).subscribe();
            } catch (_) {}
        }
        return this.facePostUpdate({
            username: dataForm?.username || this.user?.name,
            id: item._id || item.id,
            uuid: item.uuid,
            text: item.text,
            originalText: item.originalText,
            isAiRewritten: item.isAiRewritten,
            images: item.images,
            generatedImages: item.generatedImages,
            data: item,
        });
    }

    /**
     * Tra hàng loạt cờ "đã viết lại bằng AI" từ SQLite cục bộ theo id/uuid bài viết.
     * Server CouchDB không lưu cờ này nên cần merge từ local khi nạp danh sách.
     */
    public async getFacePostsAiFlags(ids: string[], uuids: string[] = []): Promise<Record<string, boolean>> {
        try {
            const electron = (window as any).electron;
            if (!electron?.getLocalFacebookPostsAiFlags) return {};
            const res = await electron.getLocalFacebookPostsAiFlags({ ids, uuids });
            const flags = res?.data?.flags;
            return flags && typeof flags === 'object' ? flags : {};
        } catch (_) {
            return {};
        }
    }

    public statistics(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalStatistics) {
            return from(electron.getLocalStatistics()).pipe(
                map((result: any) => {
                    const stats = result?.data || {};
                    return {
                        success: true,
                        data: [
                            stats.total || stats.archives || 0,
                            stats.done || 0,
                            stats.money || 0,
                            stats.domainStats || {},
                            stats.writing || 0
                        ]
                    };
                }),
                catchError(this.handleError('getLocalStatistics', { success: false, data: [0, 0, 0, {}, 0] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.reportYear = dataForm.reportYear || new Date().getFullYear();
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/statistics/all`;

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

    public googleResults(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.appToken = activeInfo['user']['appToken'];
        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';

        const url = `${this.config.settings.puppeteer}/google/search/content`;

        let data = {
            params: this._h.encrypt(dataForm, dataForm.appToken)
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

    public links(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.listLocalLinks) {
            return from(electron.listLocalLinks({
                username: (this.user && this.user.name) || (dataForm && dataForm.username) || 'admin'
            })).pipe(
                catchError(this.handleError('listLocalLinks', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/mmo/store`;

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

    public addLink(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.addLocalLink) {
            return from(electron.addLocalLink({
                link: dataForm.link,
                title: dataForm.title || dataForm.link,
                options: dataForm.options || {},
                username: (this.user && this.user.name) || dataForm.username || 'admin'
            })).pipe(
                catchError(this.handleError('addLocalLink', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/mmo/log`;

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

    public updateLink(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.updateLocalLink) {
            return from(electron.updateLocalLink({
                _id: dataForm._id || dataForm.id,
                link: dataForm.link,
                title: dataForm.title || dataForm.link,
                options: dataForm.options || {},
                username: (this.user && this.user.name) || dataForm.username || 'admin'
            })).pipe(
                catchError(this.handleError('updateLocalLink', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/update`;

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

    public createSitemap(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        let url = `${this.config.settings.puppeteer}/company/list`;

        let data = {
            params: this._h.encrypt(dataForm, dataForm.appToken)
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

    public crawlCompany(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        let url = `${this.config.settings.puppeteer}/company/crawl`;

        let data = {
            params: this._h.encrypt(dataForm, dataForm.appToken)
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

    public storeCompany(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/company/store`;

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
            catchError(this.handleError('login', []))
        );
    }

    public nodes(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.listLocalNodes) {
            return from(electron.listLocalNodes({
                username: dataForm?.username || this.user?.name || 'admin',
                page: dataForm?.page,
                keyword: dataForm?.keyword || '',
                bookmark: dataForm?.bookmark
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('listLocalNodes', { success: false, data: { docs: [] } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node`;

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

    public totalSearchNode(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalNodesTotal) {
            return from(electron.getLocalNodesTotal({
                username: dataForm?.username || this.user?.name || 'admin',
                keyword: dataForm?.keyword || ''
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('getLocalNodesTotal', { success: false, data: { total: 0 } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/search/total`;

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

    public nodeDetails(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalNodeDetails) {
            return from(electron.getLocalNodeDetails({
                id: dataForm?.id || dataForm?._id
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('getLocalNodeDetails', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/details/${dataForm.id}`;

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

    public convert(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalNodeDetails) {
            return from(electron.getLocalNodeDetails({ id: dataForm?.id || dataForm?._id })).pipe(
                switchMap((nodeRes: any) => {
                    const node = nodeRes?.data;
                    if (!node) return of({ success: false, error: 'Không tìm thấy node' });
                    const newUuid = this._h.generateNanoId(10);
                    const articlePayload = {
                        title: node.title || 'Bài viết từ Node',
                        url: node.url || '',
                        content: node.raw_json ? JSON.stringify(node.raw_json) : (node.content || node.title || ''),
                        markdown: node.content || node.title || '',
                        domain: 'local.node',
                        username: dataForm?.username || this.user?.name || 'admin',
                        uuid: newUuid
                    };
                    if (electron.saveLocalArticle) {
                        return from(electron.saveLocalArticle(articlePayload)).pipe(
                            map(() => ({
                                success: true,
                                data: { uuid: newUuid, ...articlePayload }
                            }))
                        );
                    }
                    return of({ success: true, data: { uuid: newUuid, ...articlePayload } });
                }),
                catchError(this.handleError('convertLocalNode', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/convert/${dataForm.id}`;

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

    public storeNode(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalNode) {
            return from(electron.saveLocalNode({
                url: dataForm?.url,
                type: dataForm?.type,
                node: dataForm?.node,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalNode', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/store/${dataForm.type}`;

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

    public archive(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if ((isAutoSaveLocal || dataForm?.forceLocal) && electron && electron.listLocalArticles) {
            return from(electron.listLocalArticles({
                username: dataForm?.username || this.user?.name || 'admin',
                page: dataForm?.page,
                keyword: dataForm?.keyword || '',
                domain: dataForm?.domain,
                uuids: dataForm?.uuids,
                includeContent: !!dataForm?.includeContent
            })).pipe(
                map((result: any) => {
                    if (result && result.articles && !result.data) {
                        result.data = { docs: result.articles, totalDocs: result.total || result.articles.length };
                    }
                    return result;
                }),
                catchError(this.handleError('listLocalArticles', { success: false, data: { docs: [] } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive`;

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

    public getUUIDsInCollection(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/nodes`;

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

    public getNodesInCollection(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/by/ids`;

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

    public archiveWpCheck(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/wp/check`;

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

    public searchTotalArchive(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalStatistics) {
            return from(electron.getLocalStatistics()).pipe(
                map((result: any) => ({
                    success: true,
                    data: {
                        archive: result?.data?.total || result?.total || 0,
                        total: result?.data?.total || result?.total || 0
                    }
                })),
                catchError(this.handleError('getLocalStatistics', { success: false, data: { total: 0 } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/search/total`;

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

    public storeArchive(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalArticle) {
            return from(electron.saveLocalArticle(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalArticle', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/store`;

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

    public archiveUpdate(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalArticle) {
            return from(electron.saveLocalArticle(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalArticle', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/update`;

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

    public removeArchive(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.deleteLocalArticle) {
            return from(electron.deleteLocalArticle({
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('deleteLocalArticle', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/remove`;

        let data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(data => {
                return data;
            }),
            catchError(this.handleError('server', []))
        );
    }

    public detail(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.readLocalArticle) {
            return from(electron.readLocalArticle({
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin',
                password: dataForm?.password
            })).pipe(
                map((result: any) => {
                    const art = result?.article || result?.data;
                    return {
                        success: result?.success !== false,
                        is_encrypted: !!result?.is_encrypted,
                        unlocked: !!result?.unlocked,
                        data: art ? {
                            ...art,
                            _id: art.uuid,
                            id: art.uuid
                        } : null,
                        error: result?.error
                    };
                }),
                catchError(this.handleError('readLocalArticle', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/${dataForm.uuid}`;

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

    public read(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[dataForm.server]}/crawl/node/read/${dataForm.uuid}`;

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

    public archiveTogetherConfirm(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/together/confirm`;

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

    public archiveTogetherCheck(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.checkLocalTogether) {
            return from(electron.checkLocalTogether(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('checkLocalTogether', { success: true, data: { allow: true } }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/together/check`;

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

    public archivePayment(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/payment`;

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

    public archiveBlockComment(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalComment) {
            return from(electron.saveLocalComment(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalComment', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/block/comment/${dataForm.uuid}`;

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

    public archiveComments(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.listLocalComments) {
            return from(electron.listLocalComments(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('listLocalComments', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/archive/comments/${dataForm.uuid}`;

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

    public money(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/money`;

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

    public payment(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/payment`;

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

    public collections(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if ((isAutoSaveLocal || dataForm?.forceLocal) && electron && electron.listLocalCollections) {
            return from(electron.listLocalCollections({
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('listLocalCollections', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collections`;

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

    public nodeInCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if ((isAutoSaveLocal || dataForm?.forceLocal) && electron && electron.listLocalCollections) {
            return from(electron.listLocalCollections({
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => {
                    const allCols = result?.data || [];
                    const matched = allCols.filter((c: any) => {
                        if (!c.uuid) return false;
                        if (Array.isArray(c.uuid)) return c.uuid.includes(dataForm?.uuid);
                        return c.uuid === dataForm?.uuid;
                    });
                    return { success: true, data: matched };
                }),
                catchError(this.handleError('nodeInCollection', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/node/${dataForm.uuid}`;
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

    public createCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalCollection) {
            return from(electron.saveLocalCollection({
                title: dataForm?.title,
                url: dataForm?.url,
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('createCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/new`;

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

    public storeCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.storeLocalCollection) {
            return from(electron.storeLocalCollection({
                _id: dataForm?._id || dataForm?.id,
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('storeCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/store`;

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

    public removeCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.removeLocalCollection) {
            return from(electron.removeLocalCollection({
                _id: dataForm?._id || dataForm?.id,
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('removeCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/remove`;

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

    public updateCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.updateLocalCollection) {
            return from(electron.updateLocalCollection({
                _id: dataForm?._id,
                title: dataForm?.title,
                uuid: dataForm?.uuid,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('updateCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/node/collection/update`;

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

    public linkCollections(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.listLocalLinkCollections) {
            return from(electron.listLocalLinkCollections(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('listLocalLinkCollections', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/collections`;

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

    public linksInCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.getLocalLinksInCollection) {
            return from(electron.getLocalLinksInCollection(dataForm)).pipe(
                map((result: any) => result),
                catchError(this.handleError('getLocalLinksInCollection', { success: false, data: [] }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/collection/get/${dataForm.id}`;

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

    public createLinkCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.saveLocalLinkCollection) {
            return from(electron.saveLocalLinkCollection({
                ...dataForm,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('saveLocalLinkCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/collection/new`;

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

    public storeLinkCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.storeLocalLinkCollection) {
            return from(electron.storeLocalLinkCollection({
                ...dataForm,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('storeLocalLinkCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/collection/store`;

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

    public removeLinkCollection(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        if (isAutoSaveLocal && electron && electron.removeLocalLinkCollection) {
            return from(electron.removeLocalLinkCollection({
                ...dataForm,
                username: dataForm?.username || this.user?.name || 'admin'
            })).pipe(
                map((result: any) => result),
                catchError(this.handleError('removeLocalLinkCollection', { success: false }))
            );
        }

        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/link/collection/remove`;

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

    public logs(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];
        
        const url = `${this.config.settings.api[this.user.server]}/crawl/company/log`;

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
            catchError(this.handleError('login', []))
        );
    }

    public syncShopeeOffers(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) { return of(null); }
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/shopee/offers/sync`;
        const data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => res),
            catchError(this.handleError('syncShopeeOffers', { success: false }))
        );
    }

    public listShopeeOffers(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) { return of(null); }
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = dataForm.year || this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        const url = `${this.config.settings.api[this.user.server]}/crawl/shopee/offers/list`;
        const data = {
            params: this._h.encrypt(dataForm, this.config.settings.gen)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => res),
            catchError(this.handleError('listShopeeOffers', { success: false, data: { docs: [], totalDocs: 0 } }))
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
