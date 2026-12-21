import { Injectable, OnDestroy } from '@angular/core';
import {
    BehaviorSubject,
    catchError,
    distinctUntilChanged,
    interval,
    map,
    Observable,
    of,
    startWith,
    Subject,
    switchMap,
    take,
    takeUntil,
    timer,
} from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { MXHAutoService } from 'app/_services/mxhauto';

export interface LivestreamWatchStartParams {
    profile: string;
    profiles_root: string;
    username: string;
    refreshMs?: number;
}

export interface LivestreamWatchState {
    isRunning: boolean;
    isStarting: boolean;
    isStopping: boolean;
    watchId: string;
    profile: string;
    roomsCount: number;
    countdownSec: number;
    refreshIntervalSec: number;
    lastUpdatedAt: number;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
}

const INITIAL_STATE: LivestreamWatchState = {
    isRunning: false,
    isStarting: false,
    isStopping: false,
    watchId: '',
    profile: '',
    roomsCount: 0,
    countdownSec: 0,
    refreshIntervalSec: 30,
    lastUpdatedAt: 0,
    statusText: '',
    lastFinishedMessage: '',
    error: '',
};

@Injectable({
    providedIn: 'root',
})
export class LivestreamWatchService implements OnDestroy {
    private readonly _state$ = new BehaviorSubject<LivestreamWatchState>({ ...INITIAL_STATE });
    private readonly _rooms$ = new BehaviorSubject<any[]>([]);
    private readonly _stopped$ = new Subject<void>();
    private readonly _stopLoop$ = new Subject<void>();
    private readonly _stopCountdown$ = new Subject<void>();
    private readonly _destroy$ = new Subject<void>();

    private _lastParams: LivestreamWatchStartParams | null = null;
    private _isRefreshing = false;

    readonly state$: Observable<LivestreamWatchState> = this._state$.asObservable();
    readonly rooms$: Observable<any[]> = this._rooms$.asObservable();
    readonly stopped$: Observable<void> = this._stopped$.asObservable();
    readonly countdown$: Observable<number> = this._state$.pipe(
        map((s) => s.countdownSec),
        distinctUntilChanged(),
    );

    constructor(
        private _mxhautoService: MXHAutoService,
        private _toastr: ToastrService,
    ) {}

    get currentState(): LivestreamWatchState {
        return this._state$.value;
    }

    get currentRooms(): any[] {
        return this._rooms$.value;
    }

    private updateState(patch: Partial<LivestreamWatchState>): void {
        this._state$.next({
            ...this._state$.value,
            ...patch,
        });
    }

    private buildFetchPayload(params: LivestreamWatchStartParams): any {
        return {
            profile: params.profile,
            profiles_root: params.profiles_root,
            launch_if_needed: true,
            live_url: 'https://www.tiktok.com/live',
            timeout: 0,
            max_items: 500,
            idle_sec: 10,
            max_duration: 60,
            username: params.username || 'admin',
        };
    }

    private startPollingLoop(params: LivestreamWatchStartParams, watchId: string): void {
        const refreshMs = Math.max(10_000, Number(params.refreshMs) || 30_000);
        const totalSec = Math.round(refreshMs / 1000);
        this._stopCountdown$.next();
        this._stopLoop$.next();

        this.updateState({
            isRunning: true,
            isStarting: false,
            isStopping: false,
            watchId,
            profile: params.profile,
            refreshIntervalSec: totalSec,
            countdownSec: totalSec,
            lastFinishedMessage: '',
            error: '',
            statusText: `Đang lấy danh sách Livestream (Profile ${params.profile})...`,
        });

        const tick$ = timer(0, refreshMs).pipe(takeUntil(this._stopLoop$), takeUntil(this._destroy$));
        tick$
            .pipe(
                switchMap(() => {
                    this._isRefreshing = true;
                    return this._mxhautoService
                        .listLiveStreasm(this.buildFetchPayload(params))
                        .pipe(catchError(() => of({ rooms: [] })));
                }),
                takeUntil(this._stopLoop$),
                takeUntil(this._destroy$),
            )
            .subscribe((res: any) => {
                this._isRefreshing = false;
                const rooms = Array.isArray(res?.rooms) ? res.rooms : [];
                if (rooms.length > 0) {
                    this._rooms$.next(rooms);
                }
                const nextCount = rooms.length > 0 ? rooms.length : this._rooms$.value.length;
                this.updateState({
                    roomsCount: nextCount,
                    lastUpdatedAt: Date.now(),
                    countdownSec: totalSec,
                    error: '',
                    statusText: `Tự động làm mới sau ${totalSec} giây · Profile ${params.profile}`,
                });

                this._stopCountdown$.next();
                interval(1000)
                    .pipe(
                        startWith(0),
                        map((i) => Math.max(0, totalSec - i)),
                        take(totalSec + 1),
                        takeUntil(this._stopCountdown$),
                        takeUntil(this._stopLoop$),
                        takeUntil(this._destroy$),
                    )
                    .subscribe((remain) => {
                        if (!this._state$.value.isRunning) return;
                        this.updateState({
                            countdownSec: remain,
                            statusText: `Tự động làm mới sau ${remain} giây · Profile ${params.profile}`,
                        });
                    });
            });
    }

    start(params: LivestreamWatchStartParams): void {
        if (!params?.profile) return;
        const cur = this._state$.value;
        if (cur.isStarting || (cur.isRunning && cur.profile === params.profile)) {
            return;
        }
        this._lastParams = { ...params };
        this.updateState({
            isStarting: true,
            isStopping: false,
            profile: params.profile,
            error: '',
            lastFinishedMessage: '',
            statusText: `Đang khởi động lấy danh sách Livestream (Profile ${params.profile})...`,
        });

        this._mxhautoService
            .liveWatchStart({
                profile: params.profile,
                profiles_root: params.profiles_root,
                launch_if_needed: true,
                live_url: 'https://www.tiktok.com/live',
                interval_sec: Math.round((params.refreshMs || 30_000) / 1000),
            })
            .pipe(takeUntil(this._destroy$))
            .subscribe({
                next: (result: any) => {
                    if (result && result.ok && result.watch_id) {
                        localStorage.setItem('tiktok_watch_id', result.watch_id);
                        this._toastr.success('Mở danh sách LiveStream.');
                        this.startPollingLoop(params, String(result.watch_id));
                    } else {
                        this.updateState({
                            isStarting: false,
                            isRunning: false,
                            statusText: '',
                            error: String(result?.error || result?.message || 'Không khởi động được tiến trình lấy Livestream.'),
                        });
                    }
                },
                error: (err: any) => {
                    this.updateState({
                        isStarting: false,
                        isRunning: false,
                        statusText: '',
                        error: String(err?.message || 'Lỗi kết nối khi bật lấy danh sách Livestream.'),
                    });
                },
            });
    }

    refreshNow(): void {
        const params = this._lastParams;
        const cur = this._state$.value;
        if (!params || !cur.isRunning || this._isRefreshing) return;
        this.startPollingLoop(params, cur.watchId || localStorage.getItem('tiktok_watch_id') || '');
    }

    stop(options?: { username?: string; autorun?: boolean }): void {
        const username = options?.username || this._lastParams?.username || 'admin';
        const watchId = this._state$.value.watchId || localStorage.getItem('tiktok_watch_id') || '';
        this._stopCountdown$.next();
        this._stopLoop$.next();
        this.updateState({
            isStopping: true,
            isStarting: false,
            countdownSec: 0,
            statusText: 'Đang tắt tiến trình lấy danh sách Livestream...',
        });

        this._mxhautoService
            .liveWatchStop({
                watch_id: watchId,
                username,
            })
            .pipe(takeUntil(this._destroy$))
            .subscribe({
                next: (result: any) => {
                    const ok = Boolean(result && result.ok);
                    this.updateState({
                        isRunning: false,
                        isStarting: false,
                        isStopping: false,
                        watchId: '',
                        countdownSec: 0,
                        statusText: '',
                        error: ok ? '' : String(result?.error || ''),
                        lastFinishedMessage: ok ? 'Đã tắt tự động lấy danh sách Livestream.' : '',
                    });
                    if (ok) {
                        this._toastr.warning('Tắt danh sách LiveStream.');
                        if (options?.autorun && this._lastParams) {
                            this.start(this._lastParams);
                        } else {
                            this._rooms$.next([]);
                            this._stopped$.next();
                        }
                    }
                },
                error: (err: any) => {
                    this.updateState({
                        isRunning: false,
                        isStarting: false,
                        isStopping: false,
                        countdownSec: 0,
                        statusText: '',
                        error: String(err?.message || 'Lỗi khi tắt tiến trình Livestream.'),
                    });
                },
            });
    }

    syncProfileStopped(): void {
        if (!this._state$.value.isRunning && !this._state$.value.isStarting) return;
        this._stopCountdown$.next();
        this._stopLoop$.next();
        this.updateState({
            isRunning: false,
            isStarting: false,
            isStopping: false,
            countdownSec: 0,
            statusText: '',
            lastFinishedMessage: 'Profile đã dừng nên tự động tắt theo dõi Livestream.',
        });
    }

    dismissStatus(): void {
        if (this._state$.value.isRunning || this._state$.value.isStarting) return;
        this.updateState({
            statusText: '',
            lastFinishedMessage: '',
            error: '',
        });
    }

    ngOnDestroy(): void {
        this._stopCountdown$.next();
        this._stopCountdown$.complete();
        this._stopLoop$.next();
        this._stopLoop$.complete();
        this._stopped$.complete();
        this._destroy$.next();
        this._destroy$.complete();
    }
}
