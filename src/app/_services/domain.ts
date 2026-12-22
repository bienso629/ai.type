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

export type DomainTypeKey =
    | 'website'
    | 'facebook'
    | 'tiktok'
    | 'youtube'
    | 'instagram'
    | 'threads'
    | 'zalo'
    | 'shopee'
    | 'other';

export interface DomainTypeOption {
    value: DomainTypeKey;
    label: string;
    badgeClass: string;
    icon: string;
    iconClass: string;
}

export const DOMAIN_TYPE_OPTIONS: DomainTypeOption[] = [
    {
        value: 'website',
        label: 'Website',
        badgeClass: 'bg-emerald-50 text-emerald-700',
        icon: 'feather:globe',
        iconClass: 'text-emerald-600',
    },
    {
        value: 'facebook',
        label: 'Facebook',
        badgeClass: 'bg-blue-50 text-blue-700',
        icon: 'feather:facebook',
        iconClass: 'text-blue-600',
    },
    {
        value: 'tiktok',
        label: 'TikTok',
        badgeClass: 'bg-slate-900 text-white',
        icon: 'feather:music',
        iconClass: 'text-slate-900',
    },
    {
        value: 'youtube',
        label: 'YouTube',
        badgeClass: 'bg-red-50 text-red-600',
        icon: 'feather:youtube',
        iconClass: 'text-red-600',
    },
    {
        value: 'instagram',
        label: 'Instagram',
        badgeClass: 'bg-pink-50 text-pink-600',
        icon: 'feather:instagram',
        iconClass: 'text-pink-600',
    },
    {
        value: 'threads',
        label: 'Threads',
        badgeClass: 'bg-neutral-100 text-neutral-800',
        icon: 'feather:at-sign',
        iconClass: 'text-neutral-700',
    },
    {
        value: 'zalo',
        label: 'Zalo',
        badgeClass: 'bg-sky-50 text-sky-700',
        icon: 'feather:message-circle',
        iconClass: 'text-sky-600',
    },
    {
        value: 'shopee',
        label: 'Shopee',
        badgeClass: 'bg-orange-50 text-orange-700',
        icon: 'feather:shopping-bag',
        iconClass: 'text-orange-600',
    },
    {
        value: 'other',
        label: 'Khác',
        badgeClass: 'bg-slate-100 text-slate-600',
        icon: 'feather:layers',
        iconClass: 'text-slate-500',
    },
];

const VALID_DOMAIN_TYPE_SET = new Set<string>(DOMAIN_TYPE_OPTIONS.map((o) => o.value));

export function normalizeDomainType(raw: any): DomainTypeKey | '' {
    const s = String(raw || '').trim().toLowerCase();
    return VALID_DOMAIN_TYPE_SET.has(s) ? (s as DomainTypeKey) : '';
}

export function inferDomainType(rawDomain: string): DomainTypeKey {
    const clean = String(rawDomain || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\/+$/, '');
    if (!clean) return 'website';
    if (/(?:^|\W)(?:facebook|fb\.com|fanpage)(?:\W|$)/i.test(clean) || clean.includes('facebook')) {
        return 'facebook';
    }
    if (clean.includes('tiktok')) return 'tiktok';
    if (clean.includes('youtube') || clean.includes('youtu.be')) return 'youtube';
    if (clean.includes('instagram')) return 'instagram';
    if (clean.includes('threads.net') || /(?:^|\s)threads(?:\s|$)/i.test(clean)) return 'threads';
    if (clean.includes('zalo')) return 'zalo';
    if (clean.includes('shopee')) return 'shopee';
    if (!/\s/.test(clean) && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(clean)) {
        return 'website';
    }
    return 'other';
}

export function getDomainTypeMeta(typeOrDomain: string, fallbackDomain?: string): DomainTypeOption {
    const normalized = normalizeDomainType(typeOrDomain);
    const key: DomainTypeKey = normalized || inferDomainType(fallbackDomain || typeOrDomain || '');
    return DOMAIN_TYPE_OPTIONS.find((o) => o.value === key) || DOMAIN_TYPE_OPTIONS[0];
}

export const DOMAIN_TYPE_LOCAL_PREFIX = 'ai_type_domain_types_';

export function normalizeDomainTypeKey(domain: string): string {
    return String(domain || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '')
        .replace(/\/+$/, '')
        .toLowerCase();
}

function _domainTypeStorageKey(username?: string): string {
    const clean = String(username || 'default').trim().toLowerCase() || 'default';
    return `${DOMAIN_TYPE_LOCAL_PREFIX}${clean}`;
}

function _lookupNormalizedType(
    map: Record<string, any> | null | undefined,
    normDomain: string,
): DomainTypeKey | '' {
    if (!map || typeof map !== 'object' || !normDomain) return '';
    if (Object.prototype.hasOwnProperty.call(map, normDomain)) {
        const direct = normalizeDomainType(map[normDomain]);
        if (direct) return direct;
    }
    for (const key of Object.keys(map)) {
        if (normalizeDomainTypeKey(key) === normDomain) {
            const matched = normalizeDomainType(map[key]);
            if (matched) return matched;
        }
    }
    return '';
}

export function readLocalDomainTypes(username?: string): Record<string, DomainTypeKey> {
    if (typeof localStorage === 'undefined') return {};
    try {
        const raw = localStorage.getItem(_domainTypeStorageKey(username));
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const result: Record<string, DomainTypeKey> = {};
        for (const key of Object.keys(parsed)) {
            const normKey = normalizeDomainTypeKey(key);
            const normVal = normalizeDomainType(parsed[key]);
            if (normKey && normVal) {
                result[normKey] = normVal;
            }
        }
        return result;
    } catch {
        return {};
    }
}

export function writeLocalDomainType(
    username: string | undefined,
    domain: string,
    domainType: string,
): Record<string, DomainTypeKey> {
    const current = readLocalDomainTypes(username);
    const normKey = normalizeDomainTypeKey(domain);
    const normVal = normalizeDomainType(domainType);
    if (!normKey || !normVal) return current;
    const next: Record<string, DomainTypeKey> = { ...current, [normKey]: normVal };
    if (typeof localStorage !== 'undefined') {
        try {
            localStorage.setItem(_domainTypeStorageKey(username), JSON.stringify(next));
        } catch {
            // Ignore storage quota / privacy mode errors
        }
    }
    return next;
}

export function resolveDomainTypeFrom(
    domain: string,
    localTypes?: Record<string, any> | null,
    settingsTypes?: Record<string, any> | null,
    rowType?: string | null,
): DomainTypeKey {
    const normDomain = normalizeDomainTypeKey(domain);
    const fromLocal = _lookupNormalizedType(localTypes, normDomain);
    if (fromLocal) return fromLocal;
    const fromSettings = _lookupNormalizedType(settingsTypes, normDomain);
    if (fromSettings) return fromSettings;
    const fromRow = normalizeDomainType(rowType);
    if (fromRow) return fromRow;
    return inferDomainType(domain || '');
}

export const DEFAULT_PAGESPEED_API_KEYS: string[] = [
    'AIzaSyC86UO0RKtITAw7k5zdOCBkMarKYOaV9CI',
    'AIzaSyDqvBcatBPLwcfq0VEqwUTSYu8CsMpEI9M',
];

export function collectPageSpeedApiKeys(rawSettingKey?: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const pushKey = (k: string) => {
        const clean = String(k || '').trim();
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            out.push(clean);
        }
    };
    String(rawSettingKey || '')
        .split(/[;,\n]+/)
        .forEach(pushKey);
    DEFAULT_PAGESPEED_API_KEYS.forEach(pushKey);
    return out;
}

export function isPageSpeedQuotaError(status: number, msg: string): boolean {
    if (status === 429) return true;
    return /quota|rateLimitExceeded|RESOURCE_EXHAUSTED|Queries per day/i.test(String(msg || ''));
}

export function normalizeWebsiteDomainInput(input: string): string {
    const raw = String(input || '').trim();
    if (!raw) return '';
    const protoMatch = raw.match(/^(https?):\/\//i);
    const proto = protoMatch ? protoMatch[1].toLowerCase() + '://' : '';
    try {
        const u = new URL(proto ? raw : `http://${raw}`);
        const host = (u.hostname || '').replace(/\.$/, '');
        if (!host) return raw.replace(/\/+$/, '');
        return `${proto}${host}`;
    } catch {
        return raw.replace(/\/+$/, '');
    }
}

@Injectable()
export class DomainService {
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

    private resolveAccountUsername(dataForm?: any): string {
        if (dataForm && typeof dataForm.accountUsername === 'string' && dataForm.accountUsername.trim()) {
            return dataForm.accountUsername.trim();
        }
        const isWrapped = !!(dataForm && typeof dataForm.domain === 'object' && dataForm.domain !== null);
        if (isWrapped && typeof dataForm.username === 'string' && dataForm.username.trim()) {
            return dataForm.username.trim();
        }
        if (!isWrapped && dataForm && !dataForm.domain && typeof dataForm.username === 'string' && dataForm.username.trim()) {
            return dataForm.username.trim();
        }
        if (this.user?.name) {
            return this.user.name;
        }
        const sessionUser: any = this.multiAccountService.getItem('user') || this.multiAccountService.getItem('profile');
        if (sessionUser?.name || sessionUser?.username) {
            return sessionUser.name || sessionUser.username;
        }
        let lsUser: string | null = null;
        try {
            lsUser = localStorage.getItem('username');
        } catch (e) {}
        return this.multiAccountService.getItem('username')
            || lsUser
            || this.multiAccountService.currentAccountId
            || 'admin';
    }

    private sanitizeDomainPayload(rawDomain: any): any {
        if (!rawDomain || typeof rawDomain !== 'object') {
            return rawDomain;
        }
        const cleaned: any = { ...rawDomain };
        delete cleaned._showPassword;
        delete cleaned._showServerPassword;
        delete cleaned._dbMonthlyTarget;
        delete cleaned._dbWritingStyle;
        delete cleaned._dbDomainType;
        delete cleaned._localOnly;
        delete cleaned.addnew;
        delete cleaned.accountUsername;
        delete cleaned.ownerUsername;
        delete cleaned.oldDomain;
        delete cleaned.plan;
        delete cleaned.childrenItems;
        delete cleaned.streamItems;
        delete cleaned._streamLevels;
        if (typeof cleaned.domain === 'string') {
            cleaned.domain = cleaned.domain.trim();
        }
        if (!cleaned.name && cleaned.domain) {
            cleaned.name = cleaned.domain;
        }
        cleaned.monthlyTarget = Number(cleaned.monthlyTarget) || 0;
        cleaned.writingStyle = cleaned.writingStyle || '';
        return cleaned;
    }

    private getActiveInfoObject(): any {
        const activeInfo = this.multiAccountService.getItem('active_info');
        if (!activeInfo) return null;
        return AuthUtils._getActiveInfo(activeInfo);
    }

    private resolveServerApi(): { serverApi: string; genKey: string } {
        const sessionUser: any = this.multiAccountService.getItem('user') || this.user;
        const apiMap = this.config?.settings?.api || {};
        const candidate = (sessionUser?.server && apiMap[sessionUser.server])
            ? sessionUser.server
            : ((this.user?.server && apiMap[this.user.server]) ? this.user.server : 'vn.s1');
        const serverApi = apiMap[candidate] || 'https://apiv1.type.vn/v1';
        const genKey = this.config?.settings?.gen || '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8';
        return { serverApi, genKey };
    }

    private normalizeMutationResponse(res: any, fallbackDomain: any, genKey: string): any {
        let decoded = res;
        if (decoded && typeof decoded.data === 'string' && decoded.data.length > 32) {
            try {
                const dec = this._h.decrypt(decoded.data, genKey);
                if (dec) {
                    decoded = typeof dec === 'string' ? JSON.parse(dec) : dec;
                }
            } catch (e) {}
        }
        if (!decoded) {
            return { success: false };
        }
        if (decoded.success === true) {
            if (decoded.data && typeof decoded.data === 'object' && !Array.isArray(decoded.data) && decoded.data.error) {
                return {
                    success: false,
                    error: String(decoded.data.error),
                    message: String(decoded.data.error)
                };
            }
            return {
                ...decoded,
                data: decoded.data || fallbackDomain
            };
        }
        if (decoded.ok === true || decoded.status === 'ok') {
            return {
                success: true,
                data: {
                    ...(fallbackDomain || {}),
                    ...(decoded.data && typeof decoded.data === 'object' ? decoded.data : {}),
                    _id: decoded.id || decoded._id || decoded.data?._id || fallbackDomain?._id,
                    _rev: decoded.rev || decoded._rev || decoded.data?._rev || fallbackDomain?._rev
                }
            };
        }
        return decoded;
    }

    private localOnlyKey(username: string): string {
        const clean = String(username || 'default').trim().toLowerCase() || 'default';
        return `ai_type_local_only_domains_${clean}`;
    }

    private readLocalOnlyRecords(username: string): any[] {
        if (typeof localStorage === 'undefined') return [];
        try {
            const raw = localStorage.getItem(this.localOnlyKey(username));
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    private writeLocalOnlyRecords(username: string, list: any[]): void {
        if (typeof localStorage === 'undefined') return;
        try {
            localStorage.setItem(this.localOnlyKey(username), JSON.stringify(Array.isArray(list) ? list : []));
        } catch {}
    }

    private async saveLocalOnlyDomain(username: string, record: any, oldDomain?: string): Promise<any> {
        const now = new Date().toISOString();
        const full: any = {
            ...(record || {}),
            _localOnly: true,
            createdAt: record?.createdAt || now,
            updatedAt: now
        };
        delete full._id;
        delete full._rev;
        delete full.id;

        const stored: any = { ...full };
        delete stored.password;
        delete stored.serverPassword;

        const newKey = normalizeDomainTypeKey(full.domain || '');
        const oldKey = oldDomain ? normalizeDomainTypeKey(oldDomain) : '';
        const currentList = this.readLocalOnlyRecords(username);
        const filtered = currentList.filter((x: any) => {
            const k = normalizeDomainTypeKey(x?.domain || '');
            if (!k) return false;
            if (newKey && k === newKey) return false;
            if (oldKey && k === oldKey) return false;
            return true;
        });
        filtered.push(stored);
        this.writeLocalOnlyRecords(username, filtered);

        const electron = (window as any).electron;
        if (electron && electron.saveLocalDomain) {
            try {
                await electron.saveLocalDomain({
                    accountUsername: username,
                    oldDomain,
                    domain: full
                });
            } catch {}
        }

        return {
            success: true,
            _savedLocally: true,
            data: full,
            message: 'Máy chủ chưa chấp nhận định dạng này (chỉ nhận tên miền thuần), đã lưu trên máy này.'
        };
    }

    private async mergeLocalOnlyDomains(username: string, res: any): Promise<any> {
        const records = this.readLocalOnlyRecords(username);
        if (!records.length) {
            return res;
        }
        const serverList = Array.isArray(res?.data) ? res.data : [];
        const serverKeys = new Set(
            serverList.map((d: any) => normalizeDomainTypeKey(d?.domain || '')).filter(Boolean)
        );

        const electronByKey = new Map<string, any>();
        const electron = (window as any).electron;
        if (electron && electron.listLocalDomains) {
            try {
                const localRes = await electron.listLocalDomains({ username, accountUsername: username });
                const localRows = (localRes && localRes.success && Array.isArray(localRes.data)) ? localRes.data : [];
                for (const row of localRows) {
                    const k = normalizeDomainTypeKey(row?.domain || '');
                    if (k) {
                        electronByKey.set(k, row);
                    }
                }
            } catch {}
        }

        const extras = records
            .filter((r: any) => {
                const k = normalizeDomainTypeKey(r?.domain || '');
                return !!r?.domain && !!k && !serverKeys.has(k);
            })
            .map((r: any) => {
                const k = normalizeDomainTypeKey(r.domain);
                const e = electronByKey.get(k);
                return {
                    ...r,
                    username: e?.username || r.username || '',
                    password: e?.password || '',
                    serverUsername: e?.serverUsername || r.serverUsername || '',
                    serverPassword: e?.serverPassword || '',
                    _localOnly: true
                };
            });

        return {
            ...(res || {}),
            success: true,
            data: [...serverList, ...extras]
        };
    }

    public fetch(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        const accountUsername = this.resolveAccountUsername(dataForm);

        if (electron && isAutoSaveLocal) {
            if (electron.listLocalDomains) {
                return from(electron.listLocalDomains({ username: accountUsername, accountUsername })).pipe(
                    map((result: any) => {
                        const localDomains = (result && result.success && Array.isArray(result.data)) ? result.data : [];
                        return { success: true, data: localDomains };
                    }),
                    catchError(this.handleError('fetchLocalDomains', { success: false, data: [] }))
                );
            }
            return of({ success: true, data: [] });
        }

        const activeInfo = this.getActiveInfoObject();
        if (!activeInfo) {
            if (electron && electron.listLocalDomains) {
                return from(electron.listLocalDomains({ username: accountUsername, accountUsername })).pipe(
                    map((result: any) => {
                        const localDomains = (result && result.success && Array.isArray(result.data)) ? result.data : [];
                        return { success: true, data: localDomains };
                    }),
                    catchError(this.handleError('fetchLocalDomainsFallback', { success: false, data: [] }))
                );
            }
            return of({ success: true, data: [] });
        }

        const payload = {
            ...(dataForm || {}),
            username: accountUsername,
            year: 2023,
            appId: 'ai.typing',
            appToken: activeInfo['user']?.['appToken'] || ''
        };

        const { serverApi, genKey } = this.resolveServerApi();
        const url = `${serverApi}/domain/all`;

        const data = {
            params: this._h.encrypt(payload, genKey)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => {
                if (Array.isArray(res)) {
                    return { success: true, data: res };
                }
                if (res && res.data && Array.isArray(res.data)) {
                    return { success: true, data: res.data };
                }
                if (res && res.success && Array.isArray(res.data)) {
                    return res;
                }
                return { success: true, data: [] };
            }),
            catchError(this.handleError('server', { success: false, data: [] })),
            switchMap((res: any) => from(this.mergeLocalOnlyDomains(accountUsername, res)))
        );
    }

    public add(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        const accountUsername = this.resolveAccountUsername(dataForm);
        const rawDomain = (dataForm && typeof dataForm.domain === 'object' && dataForm.domain !== null) ? dataForm.domain : dataForm;
        const domainPayload = this.sanitizeDomainPayload(rawDomain);

        if (isAutoSaveLocal && electron && electron.saveLocalDomain) {
            return from(electron.saveLocalDomain({
                accountUsername,
                domain: domainPayload
            })).pipe(
                map((res: any) => ({
                    success: !!(res && res.success !== false),
                    data: (res && res.data) || domainPayload,
                    error: res?.error,
                    message: res?.message || 'Lưu cấu hình tên miền cục bộ thành công.'
                })),
                catchError(this.handleError('saveLocalDomain', { success: false }))
            );
        }

        const activeInfo = this.getActiveInfoObject();
        if (!activeInfo) {
            if (electron && electron.saveLocalDomain) {
                return from(electron.saveLocalDomain({
                    accountUsername,
                    domain: domainPayload
                })).pipe(
                    map((res: any) => ({
                        success: !!(res && res.success !== false),
                        data: (res && res.data) || domainPayload,
                        error: res?.error,
                        message: res?.message || 'Lưu cấu hình tên miền cục bộ thành công.'
                    })),
                    catchError(this.handleError('saveLocalDomainFallback', { success: false }))
                );
            }
            return of({ success: false, message: 'Chưa kích hoạt tài khoản để lưu tên miền lên máy chủ.' });
        }

        const serverPayload = {
            username: accountUsername,
            domain: domainPayload,
            year: 2023,
            appId: 'ai.typing',
            appToken: activeInfo['user']?.['appToken'] || ''
        };

        const { serverApi, genKey } = this.resolveServerApi();
        const url = `${serverApi}/domain/add`;

        const data = {
            params: this._h.encrypt(serverPayload, genKey)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => this.normalizeMutationResponse(res, domainPayload, genKey)),
            catchError(this.handleError('server', { success: false })),
            switchMap((res: any) => {
                if (res && res.success) {
                    return of(res);
                }
                const errText = String(res?.error || res?.message || '');
                if (/invalid domain/i.test(errText)) {
                    return from(this.saveLocalOnlyDomain(accountUsername, domainPayload));
                }
                return of(res);
            })
        );
    }

    public edit(dataForm: any): Observable<any> {
        const isAutoSaveLocal = isAutoSaveLocalEnabled();
        const electron = (window as any).electron;
        const accountUsername = this.resolveAccountUsername(dataForm);
        const isWrapped = !!(dataForm && typeof dataForm.domain === 'object' && dataForm.domain !== null);
        const rawDomain = isWrapped ? dataForm.domain : dataForm;
        const oldDomain = (isWrapped ? dataForm.oldDomain : rawDomain?.oldDomain) || undefined;
        const domainPayload = this.sanitizeDomainPayload(rawDomain);

        if (isAutoSaveLocal && electron && electron.saveLocalDomain) {
            return from(electron.saveLocalDomain({
                accountUsername,
                oldDomain,
                domain: domainPayload
            })).pipe(
                map((res: any) => ({
                    success: !!(res && res.success !== false),
                    data: (res && res.data) || domainPayload,
                    error: res?.error,
                    message: res?.message || 'Cập nhật cấu hình tên miền cục bộ thành công.'
                })),
                catchError(this.handleError('editLocalDomain', { success: false }))
            );
        }

        if (rawDomain && rawDomain._localOnly) {
            return from(this.saveLocalOnlyDomain(accountUsername, domainPayload, oldDomain));
        }

        const activeInfo = this.getActiveInfoObject();
        if (!activeInfo) {
            if (electron && electron.saveLocalDomain) {
                return from(electron.saveLocalDomain({
                    accountUsername,
                    oldDomain,
                    domain: domainPayload
                })).pipe(
                    map((res: any) => ({
                        success: !!(res && res.success !== false),
                        data: (res && res.data) || domainPayload,
                        error: res?.error,
                        message: res?.message || 'Cập nhật cấu hình tên miền cục bộ thành công.'
                    })),
                    catchError(this.handleError('editLocalDomainFallback', { success: false }))
                );
            }
            return of({ success: false, message: 'Chưa kích hoạt tài khoản để cập nhật tên miền lên máy chủ.' });
        }

        const serverPayload = {
            username: accountUsername,
            domain: domainPayload,
            year: 2023,
            appId: 'ai.typing',
            appToken: activeInfo['user']?.['appToken'] || ''
        };

        const { serverApi, genKey } = this.resolveServerApi();
        const url = `${serverApi}/domain/edit`;

        const data = {
            params: this._h.encrypt(serverPayload, genKey)
        };

        return this.http.post<any>(url, data, options).pipe(
            map(res => this.normalizeMutationResponse(res, domainPayload, genKey)),
            catchError(this.handleError('server', { success: false })),
            switchMap((res: any) => {
                if (res && res.success) {
                    return of(res);
                }
                const errText = String(res?.error || res?.message || '');
                if (/invalid domain/i.test(errText)) {
                    return from(this.saveLocalOnlyDomain(accountUsername, domainPayload, oldDomain));
                }
                return of(res);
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