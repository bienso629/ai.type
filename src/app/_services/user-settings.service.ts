import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { UserClientService } from './user';
import { UserService } from 'app/core/user/user.service';
import { MultiAccountService } from './multi-account.service';

const AUTO_SAVE_LOCAL_HINT_PREFIX = 'ai_type_auto_save_local_hint_';
const AUTO_SAVE_LOCAL_HINT_LAST = 'ai_type_auto_save_local_hint_last';

/**
 * [Refactor 2026-11-11] Nguoi quan ly duy nhat cua "data settings" cua tai khoan.
 *
 * Settings CHI duoc luu va doc tren server (API /user/profile thong qua
 * UserClientService.updateProfile / profile). Khong con ghi vao IndexedDB,
 * localStorage hay file mirror ben local nua. Cache RAM o day chi la ban sao
 * doc nhanh cua du lieu tren server va duoc lam moi moi khi profile duoc tai.
 */
@Injectable({
    providedIn: 'root'
})
export class UserSettingsService {
    private _settings: any = {};
    private _loaded: boolean = false;
    private _settingsSubject = new BehaviorSubject<any>(this._settings);

    /** Stream phat settings moi nhat (sau khi tai/luu tu server) */
    public settings$ = this._settingsSubject.asObservable();

    private _loading: Promise<any> | null = null;

    constructor(
        private _userClientService: UserClientService,
        private _userService: UserService,
        private _multiAccountService: MultiAccountService
    ) {
        registerUserSettingsService(this);
    }

    private _resolveAccountHintKey(explicitUsername?: string): string {
        const raw =
            (typeof explicitUsername === 'string' && explicitUsername.trim()) ||
            this._userService?.user?.name ||
            this._multiAccountService?.currentAccountId ||
            '';
        return raw ? raw.trim().toLowerCase() : '';
    }

    private _readAutoSaveLocalHint(explicitUsername?: string): boolean | null {
        if (typeof localStorage === 'undefined') return null;
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                const scoped = localStorage.getItem(AUTO_SAVE_LOCAL_HINT_PREFIX + key);
                if (scoped === 'false') return false;
                if (scoped === 'true') return true;
            }
            const last = localStorage.getItem(AUTO_SAVE_LOCAL_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
        return null;
    }

    private _writeAutoSaveLocalHint(enabled: boolean, explicitUsername?: string): void {
        if (typeof localStorage === 'undefined') return;
        const val = enabled ? 'true' : 'false';
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                localStorage.setItem(AUTO_SAVE_LOCAL_HINT_PREFIX + key, val);
            }
            localStorage.setItem(AUTO_SAVE_LOCAL_HINT_LAST, val);
        } catch (_) {}
    }

    /** Da dong bo settings tu server it nhat 1 lan trong phien hien tai chua */
    isLoaded(): boolean {
        return this._loaded;
    }

    /** Reset RAM cache khi dang xuat / chuyen tai khoan */
    resetCache(): void {
        this._settings = {};
        this._loaded = false;
        this._loading = null;
        this._settingsSubject.next(this._settings);
    }

    /** Ban sao settings hien tai (doc dong bo tu cache RAM cua du lieu server) */
    getSettings(): any {
        return this._settings;
    }

    /** Flag "Luu cục bộ" doc tu settings tren server (dung hint 1-bit truoc khi profile tai xong sau Ctrl+R) */
    isAutoSaveLocalEnabled(): boolean {
        if (this._loaded || Object.prototype.hasOwnProperty.call(this._settings || {}, 'autoSaveLocal')) {
            return this._settings?.autoSaveLocal !== false;
        }
        const hint = this._readAutoSaveLocalHint();
        if (hint !== null) {
            return hint;
        }
        return true;
    }

    /** Nhan settings moi tu phan hoi API profile (resolver) - chi cap nhat cache RAM + hint 1-bit */
    adoptFromServer(settings: any, username?: string): void {
        this._settings = (settings && typeof settings === 'object') ? { ...settings } : {};
        this._loaded = true;
        // Chỉ ghi đè hint autoSaveLocal khi server thực sự có cờ này hoặc chưa từng có hint trước đó,
        // tránh trường hợp object rỗng/partial làm lật nhầm autoSaveLocal=false thành true.
        if (
            Object.prototype.hasOwnProperty.call(this._settings, 'autoSaveLocal') ||
            this._readAutoSaveLocalHint(username) === null
        ) {
            this._writeAutoSaveLocalHint(this._settings?.autoSaveLocal !== false, username);
        }
        this._settingsSubject.next(this._settings);
    }

    /** Alias de cap nhat cache RAM khi caller tu goi updateProfile */
    updateCache(settings: any, username?: string): void {
        this.adoptFromServer(settings, username);
    }

    /** Tai settings tu server ve cache RAM (idempotent khi dang trong qua trinh tai) */
    load(username?: string): Promise<any> {
        if (this._loading) return this._loading;
        this._loading = new Promise(resolve => {
            const body: any = username ? { name: username } : {};
            this._userClientService.profile(body)
                .subscribe({
                    next: (res: any) => {
                        if (res && res.success && !res._isFallback) {
                            if (res.data && typeof res.data === 'object' && res.data.settings && typeof res.data.settings === 'object') {
                                this.adoptFromServer(res.data.settings, username);
                            } else if (typeof res.data === 'string') {
                                // Tài khoản chưa có document profile trên CouchDB (404): giữ nguyên hint autoSaveLocal hiện tại
                                const existingHint = this._readAutoSaveLocalHint(username);
                                this.adoptFromServer(
                                    existingHint !== null ? { autoSaveLocal: existingHint } : {},
                                    username,
                                );
                            }
                        }
                        this._loading = null;
                        resolve(this._settings);
                    },
                    error: () => {
                        this._loading = null;
                        resolve(this._settings);
                    }
                });
        });
        return this._loading;
    }

    /** Luu toan bo settings len server - khong ghi bat cu noi nao ben local */
    save(settings: any, username?: string): Observable<any> {
        this.adoptFromServer(settings, username);
        return this._userClientService.updateProfile({
            profile: { settings },
            username: username
        }).pipe(
            tap((res: any) => {
                if (res && res.success && !res._isFallback && res.data && typeof res.data === 'object' && res.data.settings && typeof res.data.settings === 'object') {
                    this.adoptFromServer(res.data.settings, username);
                }
            })
        );
    }

    /** Ghep mot phan cau hinh vao settings hien tai roi luu len server */
    savePartial(partial: any, username?: string): void {
        const doSave = (base: any) => {
            this.save({ ...(base || {}), ...(partial || {}) }, username)
                .subscribe({
                    next: (res: any) => {
                        if (!res || res.success === false || res._isFallback) {
                            console.warn('[UserSettingsService] Luu settings len server khong thanh cong.');
                        }
                    },
                    error: () => console.warn('[UserSettingsService] Khong the luu settings len server.')
                });
        };
        if (!this._loaded) {
            this.load(username).then((base) => {
                // Nếu server không phản hồi được (offline/lỗi mạng), KHÔNG gửi partial đè lên server
                // để tránh ghi đè mất các cấu hình khác của tài khoản.
                if (!this._loaded) {
                    console.warn('[UserSettingsService] Bo qua savePartial len server vi chua tai duoc settings goc.');
                    return;
                }
                doSave(base);
            });
        } else {
            doSave(this._settings);
        }
    }
}

// ==========================================
// Ham tien ich toan cuc: thay the cac cho doc/ghi settings cuc bo dang rai
// trong codebase ma khong phai inject service vao hang loat class. Cac ham
// nay doc tu cache RAM cua du lieu tren server, khong cham vao IndexedDB,
// localStorage hay file mirror.
// ==========================================

let _instance: UserSettingsService | null = null;

export function registerUserSettingsService(svc: UserSettingsService): void {
    _instance = svc;
}

/** Doc settings hien tai (tu server cache RAM). Tra {} neu chua tai du lieu. */
export function getSettings(): any {
    return _instance ? _instance.getSettings() : {};
}

/** Flag "Luu cục bộ" hien hanh (tu settings tren server, mac dinh bat). */
export function isAutoSaveLocalEnabled(): boolean {
    if (_instance) return _instance.isAutoSaveLocalEnabled();
    if (typeof localStorage !== 'undefined') {
        try {
            const last = localStorage.getItem(AUTO_SAVE_LOCAL_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
    }
    return true;
}

/** Cap nhat cache RAM sau khi caller tu goi updateProfile thanh cong. */
export function updateUserSettingsCache(settings: any, username?: string): void {
    if (_instance) _instance.updateCache(settings, username);
}

/** Xoa RAM cache settings khi doi tai khoan / dang xuat. */
export function resetUserSettingsCache(): void {
    if (_instance) _instance.resetCache();
}

/** Ghep cau hinh mot pham vi roi luu len server (fire-and-forget). */
export function saveSettingsPartial(partial: any, username?: string): void {
    if (_instance) _instance.savePartial(partial, username);
}
