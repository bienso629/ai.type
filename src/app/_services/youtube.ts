import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FuseConfigService } from '@fuse/services/config';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { HelperService } from 'app/helper.service';

import { Observable, Observer, Subject, firstValueFrom, of } from 'rxjs';
import { catchError, tap, map, switchMap, takeUntil } from 'rxjs/operators';
import { MultiAccountService } from './multi-account.service';

let options = {
    headers: new HttpHeaders({
        'content-type': 'application/json',
    })
};

@Injectable()
export class YoutubeService {
    channelID$ = of(''); // simple observable that emits three values

    year: number = 2023;
    apiKey: string = 'AIzaSyAXIaK5gP7BU8w8z7bRvhyvqftedGDCQfI';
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

    public youtube2Archive(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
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

    public download(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];
        
        const url = `http://localhost:12345/downloader/download`;

        return this.http.post<any>(url, dataForm, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public video2Post(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        let url = `${this.config.settings.sst}/transcripts/from-urls`;

        // let data = {
        //     params: this._h.encrypt(dataForm, dataForm.appToken)
        // };

        return this.http.post<any>(url, dataForm, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public retryVideo2Post(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        let url = `${this.config.settings.sst}/transcripts/${dataForm.transcript_id}/retry`;

        // let data = {
        //     params: this._h.encrypt(dataForm, dataForm.appToken)
        // };

        return this.http.post<any>(url, dataForm, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public transcriptStatus(dataForm: any): Observable<any> {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];

        let url = `${this.config.settings.sst}/transcripts/batch-status`;

        // let data = {
        //     params: this._h.encrypt(dataForm, dataForm.appToken)
        // };

        return this.http.post<any>(url, dataForm, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public transcriptDetails(dataForm: any) {
        let activeInfo = this.multiAccountService.getItem('active_info'); if (!activeInfo) {return of(null);}
        activeInfo = AuthUtils._getActiveInfo(activeInfo); if (!activeInfo) return of(null);

        dataForm.year = this.year;
        dataForm.appId = 'ai.typing';
        dataForm.appToken = activeInfo['user']['appToken'];
        
        const url = `${this.config.settings.sst}/transcripts/${dataForm.transcript_id}?include_snapshots=${dataForm.include_snapshots}`;

        return firstValueFrom(this.http.get<any>(url, options));
    }

    public crawler(channel: string, maxResults: number, pageToken: string): Observable<any> {
        const cleanId = String(channel || '').trim();
        const uploadsPlaylistId = /^UC[a-zA-Z0-9_-]+$/.test(cleanId)
            ? `UU${cleanId.slice(2)}`
            : cleanId;

        // Dùng playlistItems thay vì search: chỉ tốn 1 đơn vị quota/trang (rẻ hơn 100 lần),
        // không bị giới hạn Search Queries/ngày và lấy đủ toàn bộ video của kênh (kể cả > 500 video).
        const playlistUrl =
            `https://www.googleapis.com/youtube/v3/playlistItems?key=${this.apiKey}` +
            `&playlistId=${encodeURIComponent(uploadsPlaylistId)}` +
            `&part=snippet&maxResults=${maxResults || 50}` +
            (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');

        return this.http.get<any>(playlistUrl).pipe(
            switchMap((data) => {
                const rawItems = Array.isArray(data?.items) ? data.items : [];
                const normalizedItems = rawItems
                    .filter((item: any) => item?.snippet?.resourceId?.videoId)
                    .map((item: any) => {
                        const videoId = item.snippet.resourceId.videoId;
                        const thumbs = item.snippet.thumbnails || {};
                        const fallbackThumb = { url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` };
                        const bestThumb =
                            thumbs.maxres ||
                            thumbs.standard ||
                            thumbs.high ||
                            thumbs.medium ||
                            thumbs.default ||
                            fallbackThumb;
                        return {
                            ...item,
                            id: {
                                kind: item.snippet.resourceId.kind || 'youtube#video',
                                videoId,
                            },
                            snippet: {
                                ...item.snippet,
                                thumbnails: {
                                    ...thumbs,
                                    high: bestThumb,
                                },
                            },
                            statistics: null,
                            viewCount: null,
                            likeCount: null,
                            commentCount: null,
                        };
                    });

                const videoIds = normalizedItems
                    .map((it: any) => it.id?.videoId)
                    .filter(Boolean);

                if (videoIds.length === 0) {
                    return of({ ...data, items: normalizedItems });
                }

                // Gọi gộp 1 lần cho tối đa 50 video (chỉ tốn 1 đơn vị quota) để lấy lượt xem, like, comment
                const statsUrl =
                    `https://www.googleapis.com/youtube/v3/videos?key=${this.apiKey}` +
                    `&id=${encodeURIComponent(videoIds.join(','))}` +
                    `&part=statistics`;

                return this.http.get<any>(statsUrl).pipe(
                    map((statsResp) => {
                        const statsMap = new Map<string, any>();
                        for (const v of (statsResp?.items || [])) {
                            if (v?.id && v?.statistics) {
                                statsMap.set(v.id, v.statistics);
                            }
                        }
                        const enriched = normalizedItems.map((item: any) => {
                            const st = statsMap.get(item.id.videoId);
                            if (!st) return item;
                            const viewCount = st.viewCount !== undefined ? Number(st.viewCount) : null;
                            const likeCount = st.likeCount !== undefined ? Number(st.likeCount) : null;
                            const commentCount = st.commentCount !== undefined ? Number(st.commentCount) : null;
                            return {
                                ...item,
                                statistics: { viewCount, likeCount, commentCount },
                                viewCount,
                                likeCount,
                                commentCount,
                            };
                        });
                        return { ...data, items: enriched };
                    }),
                    catchError((statsErr) => {
                        console.warn('[YoutubeService.crawler] Không lấy được statistics:', statsErr);
                        return of({ ...data, items: normalizedItems });
                    })
                );
            }),
            catchError((err) => {
                console.error('[YoutubeService.crawler] playlistItems error:', err);
                const apiMsg = err?.error?.error?.message || err?.message || 'Lỗi kết nối YouTube Data API.';
                return of({
                    items: [],
                    error: true,
                    errorMessage: apiMsg,
                });
            })
        );
    }

    public getLinksTiktoker(username: string): Observable<any> {
        const url = `hhttp://localhost:12345/downloader/videos/tiktok/${username}`;

        return this.http.get<any>(url, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public tiktokCrawler(username: string): Observable<any> {
        const url = `http://localhost:12345/downloader/crawl/tiktok`;

        return this.http.post<any>(url, {
            "username": username
        }, options).pipe(
            map(data => {
                return data;
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', []))
        );
    }

    public channelid(channel: string): Observable<any> {
        const cleanUrl = String(channel || '').trim().split('?')[0].replace(/\/+$/, '');
        let fora = '';
        let value = '';

        // Nếu dán thẳng URL playlist (?list=...)
        const listMatch = String(channel || '').match(/[?&]list=([a-zA-Z0-9_-]+)/);
        if (listMatch && listMatch[1] && !cleanUrl.includes('/@') && !cleanUrl.includes('/channel/') && !cleanUrl.includes('/user/')) {
            return of(listMatch[1]);
        }

        let split = cleanUrl.split('/user/');
        if (split && split.length > 1) {
            fora = 'forUsername';
            value = split.at(-1).split('/')[0];
        }

        split = cleanUrl.split('/@');
        if (split && split.length > 1) {
            fora = 'forHandle';
            value = `@${split.at(-1).split('/')[0]}`;
        }

        split = cleanUrl.split('/channel/');
        if (split && split.length > 1) {
            const chId = split.at(-1).split('/')[0];
            return of(chId);
        }

        if (!fora || !value) {
            return of(null);
        }

        const url = `https://www.googleapis.com/youtube/v3/channels?key=${this.apiKey}&${fora}=${encodeURIComponent(value)}&part=id,contentDetails`;

        return this.http.get<any>(url).pipe(
            map(data => {
                if (data && data.items && data.items.length > 0) {
                    return data.items[0].contentDetails?.relatedPlaylists?.uploads || data.items[0].id;
                } else {
                    return null;
                }
            }),
            tap(_ => {
                // this.log('login');
            }),
            catchError(this.handleError('server', null))
        );
    }

    public resolveChannelInfo(channel: string): Observable<{
        channelId: string;
        uploadsPlaylistId: string;
        channelTitle: string;
        thumbnailUrl: string;
        customUrl?: string;
    } | null> {
        const rawInput = String(channel || '').trim();
        if (!rawInput) return of(null);

        const cleanUrl = rawInput.split('?')[0].replace(/\/+$/, '');
        const listMatch = rawInput.match(/[?&]list=([a-zA-Z0-9_-]+)/);
        if (
            listMatch &&
            listMatch[1] &&
            !cleanUrl.includes('/@') &&
            !cleanUrl.includes('/channel/') &&
            !cleanUrl.includes('/user/')
        ) {
            return of({
                channelId: '',
                uploadsPlaylistId: listMatch[1],
                channelTitle: '',
                thumbnailUrl: '',
            });
        }

        let queryParam = '';
        let queryValue = '';
        let fallbackChannelId = '';

        if (/^UC[a-zA-Z0-9_-]+$/.test(cleanUrl)) {
            queryParam = 'id';
            queryValue = cleanUrl;
            fallbackChannelId = cleanUrl;
        } else if (cleanUrl.startsWith('@')) {
            queryParam = 'forHandle';
            queryValue = cleanUrl.split('/')[0];
        } else {
            const userSplit = cleanUrl.split('/user/');
            if (userSplit.length > 1) {
                queryParam = 'forUsername';
                queryValue = userSplit.at(-1).split('/')[0];
            }

            const handleSplit = cleanUrl.split('/@');
            if (handleSplit.length > 1) {
                queryParam = 'forHandle';
                queryValue = `@${handleSplit.at(-1).split('/')[0]}`;
            }

            const channelSplit = cleanUrl.split('/channel/');
            if (channelSplit.length > 1) {
                const chId = channelSplit.at(-1).split('/')[0];
                queryParam = 'id';
                queryValue = chId;
                fallbackChannelId = chId;
            }
        }

        if (!queryParam || !queryValue) {
            return of(null);
        }

        const url = `https://www.googleapis.com/youtube/v3/channels?key=${this.apiKey}&${queryParam}=${encodeURIComponent(queryValue)}&part=id,snippet,contentDetails`;

        return this.http.get<any>(url).pipe(
            map((data) => {
                const first = data?.items?.[0];
                if (first) {
                    const chId = String(first.id || fallbackChannelId || '').trim();
                    const uploadsId =
                        first.contentDetails?.relatedPlaylists?.uploads ||
                        (chId.startsWith('UC') ? `UU${chId.slice(2)}` : chId);
                    const thumbs = first.snippet?.thumbnails || {};
                    const thumbUrl = thumbs.default?.url || thumbs.medium?.url || thumbs.high?.url || '';
                    return {
                        channelId: chId,
                        uploadsPlaylistId: uploadsId,
                        channelTitle: String(first.snippet?.title || '').trim(),
                        thumbnailUrl: String(thumbUrl || '').trim(),
                        customUrl: String(first.snippet?.customUrl || '').trim(),
                    };
                }
                if (fallbackChannelId) {
                    return {
                        channelId: fallbackChannelId,
                        uploadsPlaylistId: fallbackChannelId.startsWith('UC')
                            ? `UU${fallbackChannelId.slice(2)}`
                            : fallbackChannelId,
                        channelTitle: '',
                        thumbnailUrl: '',
                    };
                }
                return null;
            }),
            catchError((err) => {
                console.warn('[YoutubeService.resolveChannelInfo] Lỗi tra cứu kênh:', err);
                if (fallbackChannelId) {
                    return of({
                        channelId: fallbackChannelId,
                        uploadsPlaylistId: fallbackChannelId.startsWith('UC')
                            ? `UU${fallbackChannelId.slice(2)}`
                            : fallbackChannelId,
                        channelTitle: '',
                        thumbnailUrl: '',
                    });
                }
                return of(null);
            })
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