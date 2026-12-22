import { Injectable, OnDestroy } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';
import {
    BackgroundTaskRegistryService,
    BackgroundTaskTone,
} from 'app/_services/background-task-registry.service';

export interface ElectronToolResponse {
    action: string;
    success?: any;
    error?: string;
    posts?: any;
    cookies?: any;
    file?: string;
    path?: string;
    uid?: string;
    isVid?: boolean;
    skippedByFilter?: number;
    skippedDuplicates?: number;
    filterQuery?: string;
    [key: string]: any;
}

interface TrackedCommandMeta {
    taskId: string;
    title: string;
    order: number;
    tone: BackgroundTaskTone;
    webviewMatch?: string[];
    busyLabel?: string;
    resourceKeys?: string[];
}

const TRACKED_COMMANDS: Record<string, TrackedCommandMeta> = {
    'website-crawl': {
        taskId: 'ipc-website-crawl',
        title: 'Quét dữ liệu Website',
        order: 90,
        tone: 'blue',
    },
    'tiktok-crawl': {
        taskId: 'ipc-tiktok-crawl',
        title: 'Quét dữ liệu TikTok',
        order: 91,
        tone: 'rose',
        webviewMatch: ['tiktok.com'],
        busyLabel: 'Đang quét TikTok',
        resourceKeys: ['tiktok.com'],
    },
    'zalo-crawl': {
        taskId: 'ipc-zalo-crawl',
        title: 'Trích xuất dữ liệu Zalo',
        order: 92,
        tone: 'blue',
        webviewMatch: ['zalo.me'],
        busyLabel: 'Đang trích xuất Zalo',
        resourceKeys: ['zalo.me'],
    },
    'dreamina.capcut': {
        taskId: 'ipc-dreamina',
        title: 'Dreamina / CapCut AI',
        order: 55,
        tone: 'indigo',
        webviewMatch: ['dreamina.capcut.com', 'capcut.com'],
        busyLabel: 'Đang chạy Dreamina',
        resourceKeys: ['dreamina.capcut.com'],
    },
    'get-facebook-cookies': {
        taskId: 'ipc-fb-cookies',
        title: 'Lấy Cookie Facebook',
        order: 93,
        tone: 'blue',
        webviewMatch: ['facebook.com', 'fb.com'],
        busyLabel: 'Đang lấy cookie Facebook',
        resourceKeys: ['facebook.com'],
    },
    'facebook-login': {
        taskId: 'ipc-fb-login',
        title: 'Đăng nhập Facebook',
        order: 94,
        tone: 'blue',
        webviewMatch: ['facebook.com', 'fb.com'],
        busyLabel: 'Đang đăng nhập Facebook',
        resourceKeys: ['facebook.com'],
    },
    chupchupchup: {
        taskId: 'ipc-capture',
        title: 'Chụp màn hình Web Tools',
        order: 95,
        tone: 'sky',
    },
};

@Injectable({
    providedIn: 'root',
})
export class ElectronToolsDispatcherService implements OnDestroy {
    private readonly _response$ = new Subject<ElectronToolResponse>();
    private readonly _log$ = new Subject<any>();
    private _unsubResponse: (() => void) | null = null;
    private _unsubLog: (() => void) | null = null;
    private _bound = false;

    readonly response$: Observable<ElectronToolResponse> =
        this._response$.asObservable();
    readonly log$: Observable<any> = this._log$.asObservable();

    constructor(private _taskRegistry: BackgroundTaskRegistryService) {
        this._ensureBound();
    }

    private _ensureBound(): void {
        if (this._bound) return;
        const electron = (window as any)?.electron;
        if (!electron) return;
        this._bound = true;

        if (typeof electron.onToolsResponse === 'function') {
            this._unsubResponse = electron.onToolsResponse(
                (data: ElectronToolResponse) => {
                    this._trackResponse(data);
                    this._response$.next(data);
                },
            );
        }

        if (typeof electron.onToolsLog === 'function') {
            this._unsubLog = electron.onToolsLog((msg: any) => {
                this._trackLog(msg);
                this._log$.next(msg);
            });
        }
    }

    onAction(...actions: string[]): Observable<ElectronToolResponse> {
        this._ensureBound();
        const allowed = new Set(actions.map((a) => String(a || '').trim()));
        return this._response$.pipe(
            filter((data) => Boolean(data?.action && allowed.has(data.action))),
        );
    }

    async invoke(payload: any): Promise<any> {
        this._ensureBound();
        const electron = (window as any)?.electron;
        if (!electron?.tools) {
            throw new Error(
                'Tác vụ này yêu cầu chạy trên ứng dụng Desktop AI.Type.',
            );
        }

        const command = String(payload?.command || '').trim();
        const meta = TRACKED_COMMANDS[command];
        if (meta) {
            const targetHint = String(
                payload?.url || payload?.targetUrlWithUniqueID || '',
            ).trim();
            this._taskRegistry.upsert({
                id: meta.taskId,
                order: meta.order,
                title: meta.title,
                visible: true,
                isActive: true,
                needsAttention: false,
                status: 'running',
                statusLabel: 'Đang chạy',
                badgeTone: 'amber',
                progressPercent: null,
                progressTone: meta.tone,
                subtitle: targetHint || undefined,
                message: `Đang khởi chạy lệnh ${command}...`,
                messageTone: 'neutral',
                resourceKeys: meta.resourceKeys,
                webviewMatch: meta.webviewMatch,
                busyLabel: meta.busyLabel,
            });
        }

        try {
            return await electron.tools(payload);
        } catch (err: any) {
            if (meta) {
                this._taskRegistry.upsert({
                    id: meta.taskId,
                    order: meta.order,
                    title: meta.title,
                    visible: true,
                    isActive: false,
                    needsAttention: true,
                    status: 'error',
                    statusLabel: 'Lỗi',
                    badgeTone: 'red',
                    message: err?.message || `Không thể chạy ${command}.`,
                    messageTone: 'danger',
                    actions: [
                        {
                            id: 'dismiss',
                            label: 'Ẩn',
                            variant: 'ghost',
                            handler: () => this._taskRegistry.remove(meta.taskId),
                        },
                    ],
                });
            }
            throw err;
        }
    }

    private _trackResponse(data: ElectronToolResponse): void {
        const action = String(data?.action || '').trim();
        if (!action) return;

        // dreamina-downloaded là phản hồi hoàn tất của dreamina.capcut
        const metaKey =
            action === 'dreamina-downloaded' ? 'dreamina.capcut' : action;
        const meta = TRACKED_COMMANDS[metaKey];
        if (!meta) return;

        const isError = data.success === false || Boolean(data.error);
        let msg = '';
        if (action === 'dreamina-downloaded') {
            msg = data.isVid
                ? `Đã tải video Dreamina: ${data.file || ''}`
                : `Đã tải ảnh Dreamina: ${data.file || ''}`;
        } else if (action === 'zalo-crawl' && !isError) {
            msg = `Đã trích xuất dữ liệu Zalo${data.uid ? ` (UID: ${data.uid})` : ''}.`;
        } else if (isError) {
            msg = data.error || `Tác vụ ${action} thất bại.`;
        } else {
            msg = `Hoàn tất tác vụ ${meta.title}.`;
        }

        this._taskRegistry.upsert({
            id: meta.taskId,
            order: meta.order,
            title: meta.title,
            visible: true,
            isActive: false,
            needsAttention: isError,
            status: isError ? 'error' : 'done',
            statusLabel: isError ? 'Lỗi' : 'Hoàn tất',
            badgeTone: isError ? 'red' : 'emerald',
            progressPercent: isError ? null : 100,
            progressTone: meta.tone,
            message: msg,
            messageTone: isError ? 'danger' : 'neutral',
            actions: [
                {
                    id: 'dismiss',
                    label: 'Ẩn',
                    variant: 'ghost',
                    handler: () => this._taskRegistry.remove(meta.taskId),
                },
            ],
        });
    }

    private _trackLog(msg: any): void {
        const text = typeof msg === 'string' ? msg.trim() : '';
        if (!text) return;
        const lower = text.toLowerCase();
        let meta: TrackedCommandMeta | null = null;
        if (lower.includes('[tiktok')) meta = TRACKED_COMMANDS['tiktok-crawl'];
        else if (lower.includes('[zalo')) meta = TRACKED_COMMANDS['zalo-crawl'];
        else if (lower.includes('[website') || lower.includes('[web-crawl'))
            meta = TRACKED_COMMANDS['website-crawl'];
        else if (lower.includes('dreamina') || lower.includes('đã tải'))
            meta = TRACKED_COMMANDS['dreamina.capcut'];
        if (!meta) return;

        const existing = this._taskRegistry.currentTasks.find(
            (t) => t.id === meta!.taskId,
        );
        if (!existing || !existing.isActive) return;
        this._taskRegistry.upsert({
            ...existing,
            message: text.slice(0, 220),
        });
    }

    ngOnDestroy(): void {
        if (this._unsubResponse) {
            this._unsubResponse();
            this._unsubResponse = null;
        }
        if (this._unsubLog) {
            this._unsubLog();
            this._unsubLog = null;
        }
    }
}
