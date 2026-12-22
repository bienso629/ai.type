import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { map } from 'rxjs/operators';

export type BackgroundTaskStatus =
    | 'idle'
    | 'loading'
    | 'running'
    | 'paused'
    | 'stopping'
    | 'done'
    | 'error';

export type BackgroundTaskTone =
    | 'neutral'
    | 'amber'
    | 'orange'
    | 'yellow'
    | 'blue'
    | 'indigo'
    | 'rose'
    | 'sky'
    | 'emerald'
    | 'red';

export type BackgroundTaskActionVariant =
    | 'secondary'
    | 'primary'
    | 'danger'
    | 'warn'
    | 'sky'
    | 'ghost';

export interface BackgroundTaskMetric {
    label: string;
    value: string | number;
    tone?: 'neutral' | 'danger';
}

export interface BackgroundTaskAction {
    id: string;
    label: string;
    variant?: BackgroundTaskActionVariant;
    disabled?: boolean;
    handler: () => void;
}

export interface BackgroundTaskSnapshot {
    id: string;
    order?: number;
    title: string;
    visible: boolean;
    isActive: boolean;
    needsAttention: boolean;
    status: BackgroundTaskStatus;
    statusLabel: string;
    badgeTone: BackgroundTaskTone;
    progressPercent?: number | null;
    progressTone?: BackgroundTaskTone;
    subtitle?: string;
    message?: string;
    messageTone?: 'neutral' | 'warn' | 'danger';
    metrics?: BackgroundTaskMetric[];
    actions?: BackgroundTaskAction[];
    resourceKeys?: string[];
    busyLabel?: string;
    webviewMatch?: string[];
    updatedAt?: number;
}

export interface BackgroundTaskSummary {
    runningCount: number;
    attentionCount: number;
    totalVisible: number;
}

export interface BackgroundTaskRunOptions {
    id: string;
    title: string;
    order?: number;
    initialMessage?: string;
    subtitle?: string;
    resourceKeys?: string[];
    webviewMatch?: string[];
    busyLabel?: string;
    progressTone?: BackgroundTaskTone;
    dismissible?: boolean;
    onCancel?: () => void;
}

export interface BackgroundTaskRunContext {
    setProgress: (percent: number | null, message?: string, metrics?: BackgroundTaskMetric[]) => void;
    setMessage: (message: string, metrics?: BackgroundTaskMetric[]) => void;
    setMetrics: (metrics: BackgroundTaskMetric[]) => void;
}

@Injectable({
    providedIn: 'root',
})
export class BackgroundTaskRegistryService implements OnDestroy {
    private readonly _entries = new Map<string, BackgroundTaskSnapshot>();
    private readonly _sources = new Map<string, Subscription>();
    private readonly _resourceLocks = new Map<string, string>();
    private readonly _resourceQueues = new Map<string, Promise<void>>();

    private readonly _tasks$ = new BehaviorSubject<BackgroundTaskSnapshot[]>([]);

    readonly tasks$: Observable<BackgroundTaskSnapshot[]> = this._tasks$.asObservable();
    readonly visibleTasks$: Observable<BackgroundTaskSnapshot[]> = this._tasks$.pipe(
        map((list) => list.filter((t) => t.visible)),
    );
    readonly summary$: Observable<BackgroundTaskSummary> = this._tasks$.pipe(
        map((list) => ({
            runningCount: list.filter((t) => t.isActive).length,
            attentionCount: list.filter((t) => t.needsAttention).length,
            totalVisible: list.filter((t) => t.visible).length,
        })),
    );

    get currentTasks(): BackgroundTaskSnapshot[] {
        return this._tasks$.value;
    }

    get runningTasksCount(): number {
        return this._tasks$.value.filter((t) => t.isActive).length;
    }

    get needsAttentionCount(): number {
        return this._tasks$.value.filter((t) => t.needsAttention).length;
    }

    private _emit(): void {
        const sorted = Array.from(this._entries.values()).sort((a, b) => {
            const ao = a.order ?? 100;
            const bo = b.order ?? 100;
            if (ao !== bo) return ao - bo;
            return a.title.localeCompare(b.title, 'vi');
        });
        this._tasks$.next(sorted);
    }

    private _normalizeKey(key: string): string {
        return String(key || '').trim().toLowerCase();
    }

    upsert(snapshot: BackgroundTaskSnapshot): void {
        if (!snapshot?.id) return;
        this._entries.set(snapshot.id, {
            ...snapshot,
            updatedAt: snapshot.updatedAt ?? Date.now(),
        });
        if (!snapshot.isActive) {
            this.releaseAllForTask(snapshot.id);
        }
        this._emit();
    }

    remove(id: string): void {
        const sub = this._sources.get(id);
        if (sub) {
            sub.unsubscribe();
            this._sources.delete(id);
        }
        this.releaseAllForTask(id);
        if (this._entries.delete(id)) {
            this._emit();
        }
    }

    registerSource(
        id: string,
        source$: Observable<BackgroundTaskSnapshot | null>,
    ): () => void {
        const prev = this._sources.get(id);
        if (prev) {
            prev.unsubscribe();
            this._sources.delete(id);
        }

        const sub = source$.subscribe({
            next: (snapshot) => {
                if (!snapshot) {
                    this.releaseAllForTask(id);
                    if (this._entries.delete(id)) {
                        this._emit();
                    }
                    return;
                }
                this.upsert({
                    ...snapshot,
                    id,
                });
            },
            error: (err) => {
                this.upsert({
                    id,
                    title: this._entries.get(id)?.title || id,
                    visible: true,
                    isActive: false,
                    needsAttention: true,
                    status: 'error',
                    statusLabel: 'Lỗi',
                    badgeTone: 'red',
                    message: err?.message || 'Luồng trạng thái tiến trình bị gián đoạn.',
                    messageTone: 'danger',
                });
            },
        });

        this._sources.set(id, sub);

        return () => {
            if (this._sources.get(id) === sub) {
                sub.unsubscribe();
                this._sources.delete(id);
                this.releaseAllForTask(id);
                if (this._entries.delete(id)) {
                    this._emit();
                }
            }
        };
    }

    acquireResource(resourceKey: string, ownerTaskId: string): boolean {
        const norm = this._normalizeKey(resourceKey);
        if (!norm || !ownerTaskId) return true;
        const currentOwner = this._resourceLocks.get(norm);
        if (currentOwner && currentOwner !== ownerTaskId) {
            return false;
        }
        this._resourceLocks.set(norm, ownerTaskId);
        return true;
    }

    releaseResource(resourceKey: string, ownerTaskId?: string): void {
        const norm = this._normalizeKey(resourceKey);
        if (!norm) return;
        if (!ownerTaskId || this._resourceLocks.get(norm) === ownerTaskId) {
            this._resourceLocks.delete(norm);
        }
    }

    releaseAllForTask(ownerTaskId: string): void {
        if (!ownerTaskId) return;
        for (const [key, owner] of Array.from(this._resourceLocks.entries())) {
            if (owner === ownerTaskId) {
                this._resourceLocks.delete(key);
            }
        }
    }

    getResourceOwner(resourceKey: string): string | null {
        const norm = this._normalizeKey(resourceKey);
        if (!norm) return null;
        return this._resourceLocks.get(norm) || null;
    }

    isResourceLocked(resourceKey: string, excludeTaskId?: string): boolean {
        const owner = this.getResourceOwner(resourceKey);
        return Boolean(owner && owner !== excludeTaskId);
    }

    async runExclusive<T>(
        resourceKeys: string[],
        ownerTaskId: string,
        work: () => Promise<T>,
    ): Promise<T> {
        const keys = Array.from(
            new Set(
                (resourceKeys || [])
                    .map((k) => this._normalizeKey(k))
                    .filter(Boolean),
            ),
        ).sort();

        if (keys.length === 0) {
            return work();
        }

        const acquireAll = async (idx: number): Promise<T> => {
            if (idx >= keys.length) {
                this.acquireResource(keys[keys.length - 1], ownerTaskId);
                try {
                    return await work();
                } finally {
                    for (const k of keys) {
                        this.releaseResource(k, ownerTaskId);
                    }
                }
            }

            const key = keys[idx];
            const prevChain = this._resourceQueues.get(key) || Promise.resolve();
            let releaseSlot!: () => void;
            const slot = new Promise<void>((resolve) => {
                releaseSlot = resolve;
            });
            const nextChain = prevChain.then(() => slot);
            this._resourceQueues.set(key, nextChain);

            await prevChain;
            this.acquireResource(key, ownerTaskId);
            try {
                return await acquireAll(idx + 1);
            } finally {
                this.releaseResource(key, ownerTaskId);
                releaseSlot();
                if (this._resourceQueues.get(key) === nextChain) {
                    this._resourceQueues.delete(key);
                }
            }
        };

        return acquireAll(0);
    }

    getWebviewBusyLabel(liveUrl: string): string {
        const lowerUrl = String(liveUrl || '').toLowerCase();
        if (!lowerUrl) return '';
        for (const task of this._tasks$.value) {
            if (!task.isActive || !Array.isArray(task.webviewMatch) || task.webviewMatch.length === 0) {
                continue;
            }
            const matched = task.webviewMatch.some((pat) => {
                const p = String(pat || '').toLowerCase();
                return p && lowerUrl.includes(p);
            });
            if (matched) {
                return task.busyLabel || `Đang chạy ${task.title}`;
            }
        }
        return '';
    }

    async runTask<T>(
        opts: BackgroundTaskRunOptions,
        work: (ctx: BackgroundTaskRunContext) => Promise<T>,
    ): Promise<T> {
        const dismissible = opts.dismissible !== false;
        const progressTone = opts.progressTone || 'sky';
        let currentMessage = opts.initialMessage || 'Đang chạy...';
        let currentMetrics: BackgroundTaskMetric[] = [];
        let currentProgress: number | null = 0;

        const buildActions = (running: boolean): BackgroundTaskAction[] => {
            const actions: BackgroundTaskAction[] = [];
            if (running && opts.onCancel) {
                actions.push({
                    id: 'cancel',
                    label: 'Dừng',
                    variant: 'danger',
                    handler: () => opts.onCancel?.(),
                });
            }
            if (!running && dismissible) {
                actions.push({
                    id: 'dismiss',
                    label: 'Ẩn',
                    variant: 'ghost',
                    handler: () => this.remove(opts.id),
                });
            }
            return actions;
        };

        const pushState = (patch: Partial<BackgroundTaskSnapshot>) => {
            this.upsert({
                id: opts.id,
                order: opts.order ?? 60,
                title: opts.title,
                visible: true,
                isActive: true,
                needsAttention: false,
                status: 'running',
                statusLabel: 'Đang chạy',
                badgeTone: 'amber',
                progressPercent: currentProgress,
                progressTone,
                subtitle: opts.subtitle,
                message: currentMessage,
                messageTone: 'neutral',
                metrics: currentMetrics,
                actions: buildActions(true),
                resourceKeys: opts.resourceKeys,
                webviewMatch: opts.webviewMatch,
                busyLabel: opts.busyLabel,
                ...patch,
            });
        };

        const ctx: BackgroundTaskRunContext = {
            setProgress: (percent, message, metrics) => {
                currentProgress =
                    percent === null || percent === undefined
                        ? null
                        : Math.max(0, Math.min(100, Math.round(percent)));
                if (message !== undefined) currentMessage = message;
                if (metrics !== undefined) currentMetrics = metrics;
                pushState({});
            },
            setMessage: (message, metrics) => {
                currentMessage = message;
                if (metrics !== undefined) currentMetrics = metrics;
                pushState({});
            },
            setMetrics: (metrics) => {
                currentMetrics = metrics;
                pushState({});
            },
        };

        pushState({});

        const exec = async () => work(ctx);
        try {
            const result = opts.resourceKeys?.length
                ? await this.runExclusive(opts.resourceKeys, opts.id, exec)
                : await exec();

            pushState({
                isActive: false,
                needsAttention: false,
                status: 'done',
                statusLabel: 'Hoàn tất',
                badgeTone: 'emerald',
                progressPercent: 100,
                message: currentMessage || 'Đã hoàn tất.',
                messageTone: 'neutral',
                actions: buildActions(false),
            });
            return result;
        } catch (err: any) {
            const msg = err?.message || 'Tiến trình gặp lỗi.';
            pushState({
                isActive: false,
                needsAttention: true,
                status: 'error',
                statusLabel: 'Lỗi',
                badgeTone: 'red',
                progressPercent: null,
                message: msg,
                messageTone: 'danger',
                actions: buildActions(false),
            });
            throw err;
        }
    }

    ngOnDestroy(): void {
        for (const sub of this._sources.values()) {
            sub.unsubscribe();
        }
        this._sources.clear();
        this._resourceLocks.clear();
        this._resourceQueues.clear();
        this._entries.clear();
    }
}
