import { Injectable } from '@angular/core';
import { appConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import * as CryptoJS from 'crypto-js';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { MultiAccountService } from './multi-account.service';

const AUTO_SAVE_LOCAL_HINT_PREFIX = 'ai_type_auto_save_local_hint_';
const AUTO_SAVE_LOCAL_HINT_LAST = 'ai_type_auto_save_local_hint_last';
const GOOGLE_FLOW_HINT_PREFIX = 'ai_type_google_flow_hint_';
const GOOGLE_FLOW_HINT_LAST = 'ai_type_google_flow_hint_last';
const GOOGLE_FLOW_AI_WATERMARK_HINT_PREFIX = 'ai_type_google_flow_ai_watermark_hint_';
const GOOGLE_FLOW_AI_WATERMARK_HINT_LAST = 'ai_type_google_flow_ai_watermark_hint_last';
const LOCAL_ACCOUNT_SETTINGS_PREFIX = 'ai_type_local_account_settings_';

const PORTABLE_CONFIG_KDF_ITERATIONS = 210000;
const PORTABLE_DEFAULT_APP_SECRET =
    'ai.type.portable.v2::app-default::7f9c2e4b1a8d6035e9c1b4a7d2f8063e';
const PORTABLE_USER_PASS_PREFIX = 'ai.type.portable.v2::user::';

const WRAPPER_META_KEYS = new Set([
    'format',
    'version',
    'exportedAt',
    'updatedAt',
    'createdAt',
    'account',
    'accountId',
    '_id',
    '_rev',
    'id',
]);

function uint8ToBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, Array.from(sub));
    }
    return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
    const binary = atob(String(b64 || '').trim());
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        out[i] = binary.charCodeAt(i);
    }
    return out;
}

/**
 * Quan ly duy nhat cua "data settings" cua tai khoan (100% Local-Only & Encrypted).
 *
 * - Tren Electron: file Documents/ai.type/data/account_settings_<account>.json duoc
 *   ma hoa bang OS Keychain (safeStorage) hoac Machine AES-256-GCM kem quyen 0600.
 * - Tren localStorage: ma hoa AES-256 theo tung tai khoan (khong luu plaintext).
 * - File Export/Import (.json): ma hoa di dong chuan NIST AES-256-GCM + PBKDF2-SHA256
 *   (210.000 vong), ho tro dat mat khau rieng cua nguoi dung khi mang sang may khac.
 */
@Injectable({
    providedIn: 'root',
})
export class UserSettingsService {
    private _settings: any = {};
    private _loaded: boolean = false;
    private _hasLocalRecord: boolean = false;
    private _loadedAccountKey: string = '';
    private _settingsSubject = new BehaviorSubject<any>(this._settings);

    /** Stream phat settings moi nhat (sau khi doc/luu/nhap file local) */
    public settings$ = this._settingsSubject.asObservable();

    private _loading: Promise<any> | null = null;
    private _loadingKey: string = '';

    constructor(
        private _userService: UserService,
        private _multiAccountService: MultiAccountService,
    ) {
        registerUserSettingsService(this);

        // Nap va giai ma dong bo ngay lap tuc tu localStorage (0ms khi F5)
        this._hydrateFromLocalStorageSync();

        // Khi phien MultiAccountService khoi phuc xong, dong bo voi Vault tren o dia Electron
        this._multiAccountService.isReady
            .then(() => {
                const key = this._resolveAccountHintKey();
                if (key) {
                    void this.load(key);
                }
            })
            .catch(() => {});

        // Tu dong chuyen kho cau hinh local khi doi tai khoan dang nhap
        this._userService.user$.subscribe((user: any) => {
            const uname = user?.name || '';
            const key = this._normalizeKey(uname);
            if (key && key !== this._loadedAccountKey) {
                void this.load(uname);
            }
        });
    }

    private _normalizeKey(raw?: string | null): string {
        return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    }

    private _deriveLocalStorageSecret(accountKey: string): string {
        const originTag =
            typeof location !== 'undefined' && location.host ? location.host : 'ai.type.local';
        return CryptoJS.SHA256(
            `ai.type.ls.vault.v2::${accountKey}::${originTag}::a9e31c74b2f84d10`,
        ).toString();
    }

    private _resolveAccountHintKey(explicitUsername?: string): string {
        let activeStorageId = '';
        if (typeof localStorage !== 'undefined') {
            try {
                activeStorageId = localStorage.getItem('ai_type_active_account_id') || '';
            } catch (_) {}
        }
        const sessionUser: any =
            this._multiAccountService?.getItem?.('user') ||
            this._multiAccountService?.getItem?.('profile');
        const raw =
            (typeof explicitUsername === 'string' && explicitUsername.trim()) ||
            this._userService?.user?.name ||
            sessionUser?.name ||
            sessionUser?.username ||
            this._multiAccountService?.currentAccountId ||
            activeStorageId ||
            '';
        return this._normalizeKey(raw);
    }

    private _getElectronBridge(): any {
        if (typeof window === 'undefined') return null;
        return (window as any).electron || (window as any).electronAPI || null;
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

    private _readGoogleFlowHint(explicitUsername?: string): boolean | null {
        if (typeof localStorage === 'undefined') return null;
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                const scoped = localStorage.getItem(GOOGLE_FLOW_HINT_PREFIX + key);
                if (scoped === 'false') return false;
                if (scoped === 'true') return true;
            }
            const last = localStorage.getItem(GOOGLE_FLOW_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
        return null;
    }

    private _writeGoogleFlowHint(enabled: boolean, explicitUsername?: string): void {
        if (typeof localStorage === 'undefined') return;
        const val = enabled ? 'true' : 'false';
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                localStorage.setItem(GOOGLE_FLOW_HINT_PREFIX + key, val);
            }
            localStorage.setItem(GOOGLE_FLOW_HINT_LAST, val);
        } catch (_) {}
    }

    private _readGoogleFlowAiWatermarkHint(explicitUsername?: string): boolean | null {
        if (typeof localStorage === 'undefined') return null;
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                const scoped = localStorage.getItem(GOOGLE_FLOW_AI_WATERMARK_HINT_PREFIX + key);
                if (scoped === 'false') return false;
                if (scoped === 'true') return true;
            }
            const last = localStorage.getItem(GOOGLE_FLOW_AI_WATERMARK_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
        return null;
    }

    private _writeGoogleFlowAiWatermarkHint(enabled: boolean, explicitUsername?: string): void {
        if (typeof localStorage === 'undefined') return;
        const val = enabled ? 'true' : 'false';
        try {
            const key = this._resolveAccountHintKey(explicitUsername);
            if (key) {
                localStorage.setItem(GOOGLE_FLOW_AI_WATERMARK_HINT_PREFIX + key, val);
            }
            localStorage.setItem(GOOGLE_FLOW_AI_WATERMARK_HINT_LAST, val);
        } catch (_) {}
    }

    private _readLocalStorageRecord(accountKey: string): {
        exists: boolean;
        settings: any;
        updatedAt: string | null;
    } {
        if (!accountKey || typeof localStorage === 'undefined') {
            return { exists: false, settings: null, updatedAt: null };
        }
        try {
            const raw = localStorage.getItem(LOCAL_ACCOUNT_SETTINGS_PREFIX + accountKey);
            if (!raw) {
                return { exists: false, settings: null, updatedAt: null };
            }
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return { exists: false, settings: null, updatedAt: null };
            }

            // Dinh dang v2 da ma hoa AES trong localStorage
            if (
                parsed.format === 'ai.type.account-settings.ls-enc' &&
                parsed.version === 2 &&
                typeof parsed.cipher === 'string'
            ) {
                const secret = this._deriveLocalStorageSecret(accountKey);
                const plainText = CryptoJS.AES.decrypt(parsed.cipher, secret).toString(
                    CryptoJS.enc.Utf8,
                );
                if (!plainText) {
                    return { exists: false, settings: null, updatedAt: null };
                }
                const settings = JSON.parse(plainText);
                if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
                    return { exists: false, settings: null, updatedAt: null };
                }
                return {
                    exists: true,
                    settings,
                    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
                };
            }

            // Tu dong nang cap ban ghi v1 plaintext cu trong localStorage sang v2 ma hoa
            const legacySettings =
                parsed.settings &&
                typeof parsed.settings === 'object' &&
                !Array.isArray(parsed.settings)
                    ? parsed.settings
                    : parsed;
            const updatedAt =
                typeof parsed.updatedAt === 'string'
                    ? parsed.updatedAt
                    : new Date().toISOString();
            this._writeLocalStorageRecord(accountKey, legacySettings, updatedAt);
            return {
                exists: true,
                settings: legacySettings,
                updatedAt,
            };
        } catch (_) {
            return { exists: false, settings: null, updatedAt: null };
        }
    }

    private _writeLocalStorageRecord(
        accountKey: string,
        settings: any,
        updatedAt?: string,
    ): void {
        if (!accountKey || typeof localStorage === 'undefined') return;
        try {
            const clean = settings && typeof settings === 'object' ? settings : {};
            const secret = this._deriveLocalStorageSecret(accountKey);
            const cipher = CryptoJS.AES.encrypt(JSON.stringify(clean), secret).toString();
            const record = {
                format: 'ai.type.account-settings.ls-enc',
                version: 2,
                account: accountKey,
                updatedAt: updatedAt || new Date().toISOString(),
                cipher,
            };
            localStorage.setItem(
                LOCAL_ACCOUNT_SETTINGS_PREFIX + accountKey,
                JSON.stringify(record),
            );
        } catch (err) {
            console.warn('[UserSettingsService] Khong the ghi localStorage ma hoa:', err);
        }
    }

    private _syncToAppConfig(settings: any): void {
        if (!settings || typeof settings !== 'object') return;
        const endpointKeys = ['chatbot', 'customer', 'bigdata', 'tts', 'sst', 'mxhauto'] as const;
        for (const k of endpointKeys) {
            if (settings[k]) {
                (appConfig.settings as any)[k] = settings[k];
            }
        }
        if (settings.port) {
            appConfig.settings.puppeteer = `http://localhost:${settings.port}`;
        }
    }

    private _applyToMemory(settings: any, accountKey: string, hasRecord: boolean): void {
        this._settings =
            settings && typeof settings === 'object' && !Array.isArray(settings)
                ? { ...settings }
                : {};
        this._loaded = true;
        this._hasLocalRecord = hasRecord;
        if (accountKey) {
            this._loadedAccountKey = accountKey;
        }
        if (
            Object.prototype.hasOwnProperty.call(this._settings, 'autoSaveLocal') ||
            this._readAutoSaveLocalHint(accountKey) === null
        ) {
            this._writeAutoSaveLocalHint(this._settings?.autoSaveLocal !== false, accountKey);
        }
        if (
            Object.prototype.hasOwnProperty.call(this._settings, 'enableGoogleFlow') ||
            this._readGoogleFlowHint(accountKey) === null
        ) {
            this._writeGoogleFlowHint(this._settings?.enableGoogleFlow !== false, accountKey);
        }
        if (
            Object.prototype.hasOwnProperty.call(this._settings, 'enableGoogleFlowAiWatermark') ||
            this._readGoogleFlowAiWatermarkHint(accountKey) === null
        ) {
            this._writeGoogleFlowAiWatermarkHint(this._settings?.enableGoogleFlowAiWatermark === true, accountKey);
        }
        this._syncToAppConfig(this._settings);
        this._settingsSubject.next(this._settings);
    }

    private _hydrateFromLocalStorageSync(explicitUsername?: string): boolean {
        const key = this._resolveAccountHintKey(explicitUsername);
        if (!key) return false;
        const localRec = this._readLocalStorageRecord(key);
        if (localRec.exists && localRec.settings) {
            this._applyToMemory(localRec.settings, key, true);
            return true;
        }
        return false;
    }

    /** Da nap cau hinh local trong phien hien tai chua */
    isLoaded(): boolean {
        return this._loaded;
    }

    /** Tai khoan da co ban ghi cau hinh local tren may nay chua */
    hasLocalRecord(explicitUsername?: string): boolean {
        const key = this._resolveAccountHintKey(explicitUsername);
        if (key && key === this._loadedAccountKey && this._loaded) {
            return this._hasLocalRecord;
        }
        if (key) {
            return this._readLocalStorageRecord(key).exists;
        }
        return this._hasLocalRecord;
    }

    /** Reset RAM cache khi dang xuat / chuyen tai khoan */
    resetCache(): void {
        this._settings = {};
        this._loaded = false;
        this._hasLocalRecord = false;
        this._loadedAccountKey = '';
        this._loading = null;
        this._loadingKey = '';
        this._settingsSubject.next(this._settings);
    }

    /** Ban sao settings hien tai (doc dong bo tu RAM local) */
    getSettings(): any {
        if (!this._loaded) {
            this._hydrateFromLocalStorageSync();
        }
        return this._settings;
    }

    /** Flag "Luu cục bộ" doc tu settings local (mac dinh bat) */
    isAutoSaveLocalEnabled(): boolean {
        if (!this._loaded) {
            this._hydrateFromLocalStorageSync();
        }
        if (
            this._hasLocalRecord ||
            Object.prototype.hasOwnProperty.call(this._settings || {}, 'autoSaveLocal')
        ) {
            return this._settings?.autoSaveLocal !== false;
        }
        const hint = this._readAutoSaveLocalHint();
        if (hint !== null) {
            return hint;
        }
        return true;
    }

    /** Flag "Sử dụng Google Flow" dung chung toan ung dung (mac dinh bat) */
    isGoogleFlowEnabled(): boolean {
        if (!this._loaded) {
            this._hydrateFromLocalStorageSync();
        }
        if (Object.prototype.hasOwnProperty.call(this._settings || {}, 'enableGoogleFlow')) {
            return this._settings?.enableGoogleFlow !== false;
        }
        const hint = this._readGoogleFlowHint();
        if (hint !== null) {
            return hint;
        }
        return true;
    }

    /** Flag gắn watermark ảnh AI tạo bởi Google Flow (mac dinh tat) */
    isGoogleFlowAiWatermarkEnabled(): boolean {
        if (!this._loaded) {
            this._hydrateFromLocalStorageSync();
        }
        if (Object.prototype.hasOwnProperty.call(this._settings || {}, 'enableGoogleFlowAiWatermark')) {
            return this._settings?.enableGoogleFlowAiWatermark === true;
        }
        const hint = this._readGoogleFlowAiWatermarkHint();
        if (hint !== null) {
            return hint;
        }
        return false;
    }

    /** Ghi va ma hoa settings xuong kho local (RAM + localStorage AES + Vault Electron 0600) */
    persistLocal(settings: any, username?: string): void {
        const key = this._resolveAccountHintKey(username) || 'admin';
        const clean =
            settings && typeof settings === 'object' && !Array.isArray(settings)
                ? { ...settings }
                : {};
        const nowIso = new Date().toISOString();
        this._writeLocalStorageRecord(key, clean, nowIso);

        const bridge = this._getElectronBridge();
        if (bridge && typeof bridge.settingsMirrorSave === 'function') {
            bridge
                .settingsMirrorSave({
                    accountId: key,
                    settings: clean,
                })
                .catch((err: any) => {
                    console.warn('[UserSettingsService] Khong the ghi file Vault local:', err);
                });
        }

        this._applyToMemory(clean, key, true);
    }

    /** Cap nhat va luu cau hinh local */
    adoptFromServer(settings: any, username?: string): void {
        this.persistLocal(settings, username);
    }

    /** Alias cap nhat va luu cau hinh local */
    updateCache(settings: any, username?: string): void {
        this.persistLocal(settings, username);
    }

    /**
     * Khoi tao 1 lan duy nhat tu du lieu cu neu may nay CHUA TUNG co ban ghi cau hinh local.
     * Khi may da co file Vault account_settings_<user>.json hoac localStorage, du lieu server bi bo qua 100%.
     */
    async seedFromServerOnceIfEmpty(serverSettings: any, username?: string): Promise<void> {
        if (!serverSettings || typeof serverSettings !== 'object' || Array.isArray(serverSettings)) {
            return;
        }
        if (Object.keys(serverSettings).length === 0) {
            return;
        }
        const key = this._resolveAccountHintKey(username) || 'admin';
        await this.load(key);
        if (this._hasLocalRecord) {
            return;
        }
        this.persistLocal(serverSettings, key);
    }

    /** Nap va giai ma settings tu o dia local (Electron Vault + localStorage AES) - KHONG goi server */
    load(username?: string): Promise<any> {
        const key = this._resolveAccountHintKey(username) || 'admin';
        if (this._loading && this._loadingKey === key) {
            return this._loading;
        }

        const localRec = this._readLocalStorageRecord(key);
        if (localRec.exists && localRec.settings && this._loadedAccountKey !== key) {
            this._applyToMemory(localRec.settings, key, true);
        }

        this._loadingKey = key;
        this._loading = (async () => {
            try {
                const bridge = this._getElectronBridge();
                if (bridge && typeof bridge.settingsMirrorLoad === 'function') {
                    const diskRes = await bridge.settingsMirrorLoad(key);
                    if (
                        diskRes &&
                        diskRes.ok &&
                        diskRes.exists &&
                        diskRes.settings &&
                        typeof diskRes.settings === 'object'
                    ) {
                        const diskTime = diskRes.updatedAt ? Date.parse(diskRes.updatedAt) : 0;
                        const lsTime = localRec.updatedAt ? Date.parse(localRec.updatedAt) : 0;

                        if (localRec.exists && localRec.settings && lsTime > diskTime) {
                            await bridge
                                .settingsMirrorSave({ accountId: key, settings: localRec.settings })
                                .catch(() => {});
                            this._applyToMemory(localRec.settings, key, true);
                        } else {
                            this._writeLocalStorageRecord(
                                key,
                                diskRes.settings,
                                diskRes.updatedAt || new Date().toISOString(),
                            );
                            this._applyToMemory(diskRes.settings, key, true);
                        }
                        return this._settings;
                    }

                    if (localRec.exists && localRec.settings) {
                        await bridge
                            .settingsMirrorSave({ accountId: key, settings: localRec.settings })
                            .catch(() => {});
                        this._applyToMemory(localRec.settings, key, true);
                        return this._settings;
                    }
                } else if (localRec.exists && localRec.settings) {
                    this._applyToMemory(localRec.settings, key, true);
                    return this._settings;
                }

                if (this._loadedAccountKey !== key || !this._hasLocalRecord) {
                    this._applyToMemory({}, key, false);
                }
                return this._settings;
            } catch (err) {
                console.warn('[UserSettingsService] Loi doc cau hinh local:', err);
                if (localRec.exists && localRec.settings) {
                    this._applyToMemory(localRec.settings, key, true);
                }
                return this._settings;
            } finally {
                this._loading = null;
                this._loadingKey = '';
            }
        })();

        return this._loading;
    }

    /** Luu toan bo settings xuong local da ma hoa - KHONG gui len server */
    save(settings: any, username?: string): Observable<any> {
        this.persistLocal(settings, username);
        return of({
            success: true,
            localOnly: true,
            message: 'Đã mã hóa và lưu cấu hình tài khoản trên máy cục bộ.',
            data: { settings: this._settings },
        });
    }

    /** Ghep mot phan cau hinh vao settings hien tai roi luu xuong local */
    savePartial(partial: any, username?: string): void {
        const key = this._resolveAccountHintKey(username) || 'admin';
        const doSave = (base: any) => {
            this.persistLocal({ ...(base || {}), ...(partial || {}) }, key);
        };
        if (!this._loaded || this._loadedAccountKey !== key) {
            this.load(key).then((base) => {
                doSave(base);
            });
        } else {
            doSave(this._settings);
        }
    }

    /** Dong goi du lieu cau hinh truoc khi ma hoa xuat file */
    buildExportBundle(extra?: {
        account?: string;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
    }): any {
        const account = this._resolveAccountHintKey(extra?.account) || 'admin';
        const currentSettings =
            extra?.settings && typeof extra.settings === 'object'
                ? { ...extra.settings }
                : { ...(this.getSettings() || {}) };
        const bundle: any = {
            format: 'ai.type.account-settings',
            version: 1,
            exportedAt: new Date().toISOString(),
            account,
            settings: currentSettings,
        };
        if (Array.isArray(extra?.styles) && extra.styles.length > 0) {
            bundle.styles = extra.styles;
        }
        if (extra?.domainTypes && Object.keys(extra.domainTypes).length > 0) {
            bundle.domainTypes = extra.domainTypes;
        }
        return bundle;
    }

    /**
     * Ma hoa di dong chuan NIST AES-256-GCM + PBKDF2-SHA256 (210.000 vong) bang WebCrypto.
     * Tuong thich 100% bit-for-bit voi Node.js crypto o Electron.
     */
    async encryptPortableBundle(bundleObj: any, rawPassword: string = ''): Promise<any> {
        const cleanPass = typeof rawPassword === 'string' ? rawPassword : '';
        const passwordProtected = cleanPass.length > 0;
        const effectivePassphrase = passwordProtected
            ? `${PORTABLE_USER_PASS_PREFIX}${cleanPass}`
            : PORTABLE_DEFAULT_APP_SECRET;

        const enc = new TextEncoder();
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            enc.encode(effectivePassphrase),
            { name: 'PBKDF2' },
            false,
            ['deriveKey'],
        );
        const aesKey = await crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt as BufferSource,
                iterations: PORTABLE_CONFIG_KDF_ITERATIONS,
                hash: 'SHA-256',
            },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt'],
        );
        const plainBytes = enc.encode(JSON.stringify(bundleObj || {}));
        const encryptedBuffer = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: iv as BufferSource },
            aesKey,
            plainBytes,
        );
        const fullBytes = new Uint8Array(encryptedBuffer);
        const cipherBytes = fullBytes.subarray(0, fullBytes.length - 16);
        const tagBytes = fullBytes.subarray(fullBytes.length - 16);

        return {
            format: 'ai.type.account-settings.encrypted',
            version: 2,
            passwordProtected,
            exportedAt: new Date().toISOString(),
            salt: uint8ToBase64(salt),
            iv: uint8ToBase64(iv),
            tag: uint8ToBase64(tagBytes),
            cipher: uint8ToBase64(cipherBytes),
        };
    }

    /** Giai ma goi cau hinh di dong AES-256-GCM + PBKDF2-SHA256 */
    async decryptPortableBundle(
        envelope: any,
        rawPassword: string = '',
    ): Promise<{
        ok: boolean;
        data?: any;
        needsPassword?: boolean;
        wrongPassword?: boolean;
        error?: string;
    }> {
        if (!envelope || typeof envelope !== 'object') {
            return { ok: false, error: 'Gói cấu hình mã hóa không hợp lệ.' };
        }
        const cleanPass = typeof rawPassword === 'string' ? rawPassword : '';
        if (envelope.passwordProtected && !cleanPass) {
            return {
                ok: false,
                needsPassword: true,
                error: 'File cấu hình này được bảo vệ bằng mật khẩu.',
            };
        }

        // Uu tien giai ma bang C++ OpenSSL o Electron neu co san
        const bridge = this._getElectronBridge();
        if (bridge && typeof bridge.settingsMirrorLoad === 'function') {
            try {
                const res = await bridge.settingsMirrorLoad({
                    action: 'decrypt-envelope',
                    envelope,
                    password: cleanPass,
                });
                if (res && typeof res === 'object') {
                    return res;
                }
            } catch (_) {}
        }

        // Fallback WebCrypto chuan NIST AES-256-GCM + PBKDF2-SHA256
        const effectivePassphrase = envelope.passwordProtected
            ? `${PORTABLE_USER_PASS_PREFIX}${cleanPass}`
            : PORTABLE_DEFAULT_APP_SECRET;

        try {
            const iterations =
                Number(envelope.iterations) > 0
                    ? Math.min(Number(envelope.iterations), 1000000)
                    : PORTABLE_CONFIG_KDF_ITERATIONS;
            const salt = base64ToUint8(envelope.salt);
            const iv = base64ToUint8(envelope.iv);
            const tag = base64ToUint8(envelope.tag);
            const cipherBytes = base64ToUint8(envelope.cipher);
            if (salt.length < 8 || iv.length < 12 || tag.length !== 16 || cipherBytes.length === 0) {
                return { ok: false, error: 'Cấu trúc dữ liệu mã hóa không hợp lệ.' };
            }

            const combined = new Uint8Array(cipherBytes.length + tag.length);
            combined.set(cipherBytes, 0);
            combined.set(tag, cipherBytes.length);

            const enc = new TextEncoder();
            const keyMaterial = await crypto.subtle.importKey(
                'raw',
                enc.encode(effectivePassphrase),
                { name: 'PBKDF2' },
                false,
                ['deriveKey'],
            );
            const aesKey = await crypto.subtle.deriveKey(
                {
                    name: 'PBKDF2',
                    salt: salt as BufferSource,
                    iterations,
                    hash: 'SHA-256',
                },
                keyMaterial,
                { name: 'AES-GCM', length: 256 },
                false,
                ['decrypt'],
            );
            const decryptedBuffer = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: iv as BufferSource },
                aesKey,
                combined,
            );
            const decText = new TextDecoder().decode(decryptedBuffer);
            const parsed = JSON.parse(decText);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return { ok: false, error: 'Dữ liệu sau giải mã không hợp lệ.' };
            }
            return { ok: true, data: parsed };
        } catch (_) {
            return {
                ok: false,
                wrongPassword: !!envelope.passwordProtected,
                error: envelope.passwordProtected
                    ? 'Mật khẩu giải mã không chính xác!'
                    : 'Không thể giải mã file cấu hình (file bị hỏng hoặc đã bị chỉnh sửa).',
            };
        }
    }

    /** Xuat cau hinh da ma hoa AES-256-GCM ra file .json */
    async exportToFile(extra?: {
        account?: string;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
        password?: string;
    }): Promise<{
        ok: boolean;
        canceled?: boolean;
        filePath?: string;
        passwordProtected?: boolean;
        error?: string;
    }> {
        const account = this._resolveAccountHintKey(extra?.account) || 'admin';
        const rawPassword = typeof extra?.password === 'string' ? extra.password : '';
        const bundle = this.buildExportBundle({ ...(extra || {}), account });
        const bridge = this._getElectronBridge();

        if (bridge && typeof bridge.settingsMirrorSave === 'function') {
            try {
                const res = await bridge.settingsMirrorSave({
                    action: 'export-dialog',
                    accountId: account,
                    bundle,
                    password: rawPassword,
                });
                if (res && res.canceled) {
                    return { ok: false, canceled: true };
                }
                if (res && res.ok) {
                    return {
                        ok: true,
                        filePath: res.filePath,
                        passwordProtected: !!res.passwordProtected,
                    };
                }
                return { ok: false, error: res?.error || 'Không thể lưu file cấu hình.' };
            } catch (err: any) {
                return { ok: false, error: err?.message || 'Không thể lưu file cấu hình.' };
            }
        }

        // Fallback trinh duyet web: ma hoa AES-256-GCM bang WebCrypto roi tai xuong
        try {
            const encryptedEnvelope = await this.encryptPortableBundle(bundle, rawPassword);
            const safeAcc = account.replace(/[^a-z0-9_.-]/g, '_') || 'admin';
            const dateStr = new Date().toISOString().slice(0, 10);
            const fileName = `ai-type-config-${safeAcc}-${dateStr}.json`;
            const blob = new Blob([JSON.stringify(encryptedEnvelope, null, 2)], {
                type: 'application/json;charset=utf-8',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return {
                ok: true,
                filePath: fileName,
                passwordProtected: !!encryptedEnvelope.passwordProtected,
            };
        } catch (err: any) {
            return { ok: false, error: err?.message || 'Không thể mã hóa và tải xuống file cấu hình.' };
        }
    }

    /** Phan tich va chuan hoa du lieu tu object cau hinh da giai ma */
    parseImportedBundle(raw: any): {
        ok: boolean;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
        error?: string;
    } {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            return { ok: false, error: 'Nội dung file JSON không đúng định dạng cấu hình.' };
        }

        let extractedSettings: any = null;
        if (raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)) {
            extractedSettings = { ...raw.settings };
        } else if (
            raw.profile &&
            typeof raw.profile === 'object' &&
            raw.profile.settings &&
            typeof raw.profile.settings === 'object'
        ) {
            extractedSettings = { ...raw.profile.settings };
        } else if (
            raw.data &&
            typeof raw.data === 'object' &&
            raw.data.settings &&
            typeof raw.data.settings === 'object'
        ) {
            extractedSettings = { ...raw.data.settings };
        } else {
            extractedSettings = {};
            for (const [k, v] of Object.entries(raw)) {
                if (!WRAPPER_META_KEYS.has(k) && k !== 'styles') {
                    extractedSettings[k] = v;
                }
            }
        }

        const styles = Array.isArray(raw.styles)
            ? raw.styles
            : Array.isArray(raw.profile?.styles)
              ? raw.profile.styles
              : undefined;

        const domainTypes =
            raw.domainTypes && typeof raw.domainTypes === 'object' && !Array.isArray(raw.domainTypes)
                ? raw.domainTypes
                : extractedSettings.domainTypes &&
                    typeof extractedSettings.domainTypes === 'object' &&
                    !Array.isArray(extractedSettings.domainTypes)
                  ? extractedSettings.domainTypes
                  : undefined;

        if (domainTypes && !extractedSettings.domainTypes) {
            extractedSettings.domainTypes = { ...domainTypes };
        }

        return {
            ok: true,
            settings: extractedSettings,
            styles,
            domainTypes,
        };
    }

    /** Nhap cau hinh tu object da giai ma va luu ngay xuong kho Vault local */
    importFromObject(
        raw: any,
        username?: string,
    ): {
        ok: boolean;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
        error?: string;
    } {
        const parsed = this.parseImportedBundle(raw);
        if (!parsed.ok || !parsed.settings) {
            return parsed;
        }
        const merged = {
            ...(this.getSettings() || {}),
            ...parsed.settings,
        };
        this.persistLocal(merged, username);
        return {
            ok: true,
            settings: merged,
            styles: parsed.styles,
            domainTypes: parsed.domainTypes,
        };
    }

    /** Xu ly object doc tu file .json (tu dong phat hien goi ma hoa AES-256-GCM hoac file v1 cu) */
    async importParsedJson(
        parsedJson: any,
        password: string = '',
        username?: string,
    ): Promise<{
        ok: boolean;
        needsPassword?: boolean;
        wrongPassword?: boolean;
        encryptedEnvelope?: any;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
        error?: string;
    }> {
        if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
            return { ok: false, error: 'File JSON không đúng định dạng cấu hình tài khoản.' };
        }
        if (parsedJson.format === 'ai.type.account-settings.encrypted') {
            if (parsedJson.passwordProtected && !password) {
                return {
                    ok: false,
                    needsPassword: true,
                    encryptedEnvelope: parsedJson,
                    error: 'File cấu hình này được bảo vệ bằng mật khẩu.',
                };
            }
            const dec = await this.decryptPortableBundle(parsedJson, password);
            if (!dec.ok || !dec.data) {
                return {
                    ok: false,
                    needsPassword: dec.needsPassword,
                    wrongPassword: dec.wrongPassword,
                    encryptedEnvelope: parsedJson,
                    error: dec.error,
                };
            }
            return this.importFromObject(dec.data, username);
        }

        if (parsedJson.format === 'ai.type.account-settings.vault') {
            return {
                ok: false,
                error: 'Đây là file Vault khóa theo máy cục bộ. Hãy dùng chức năng "Xuất cấu hình" để tạo file di động mang sang máy khác.',
            };
        }

        return this.importFromObject(parsedJson, username);
    }

    /** Mo hop thoai chon file .json tren Electron va nhap cau hinh (ho tro file co mat khau) */
    async importViaDialog(username?: string): Promise<{
        ok: boolean;
        canceled?: boolean;
        needsPassword?: boolean;
        encryptedEnvelope?: any;
        filePath?: string;
        settings?: any;
        styles?: any[];
        domainTypes?: Record<string, string>;
        error?: string;
    }> {
        const bridge = this._getElectronBridge();
        if (!bridge || typeof bridge.settingsMirrorLoad !== 'function') {
            return { ok: false, error: 'Môi trường hiện tại không hỗ trợ hộp thoại Electron.' };
        }
        try {
            const res = await bridge.settingsMirrorLoad({ action: 'import-dialog' });
            if (res && res.canceled) {
                return { ok: false, canceled: true };
            }
            if (res && res.needsPassword && res.encryptedEnvelope) {
                return {
                    ok: false,
                    needsPassword: true,
                    filePath: res.filePath,
                    encryptedEnvelope: res.encryptedEnvelope,
                };
            }
            if (!res || !res.ok || !res.data) {
                return { ok: false, error: res?.error || 'Không thể đọc file cấu hình JSON.' };
            }
            const imported = this.importFromObject(res.data, username);
            if (!imported.ok) {
                return { ok: false, error: imported.error };
            }
            return {
                ok: true,
                filePath: res.filePath,
                settings: imported.settings,
                styles: imported.styles,
                domainTypes: imported.domainTypes,
            };
        } catch (err: any) {
            return { ok: false, error: err?.message || 'Lỗi khi nhập file cấu hình JSON.' };
        }
    }
}

// ==========================================
// Ham tien ich toan cuc
// ==========================================

let _instance: UserSettingsService | null = null;

export function registerUserSettingsService(svc: UserSettingsService): void {
    _instance = svc;
}

/** Doc settings hien tai tu kho local (RAM / localStorage). */
export function getSettings(): any {
    return _instance ? _instance.getSettings() : {};
}

/** Flag "Luu cục bộ" hien hanh (tu settings local, mac dinh bat). */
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

/** Flag "Sử dụng Google Flow" dung chung toan ung dung (mac dinh bat). */
export function isGoogleFlowEnabled(): boolean {
    if (_instance) return _instance.isGoogleFlowEnabled();
    if (typeof localStorage !== 'undefined') {
        try {
            const last = localStorage.getItem(GOOGLE_FLOW_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
    }
    return true;
}

/** Flag gắn watermark ảnh AI tạo bởi Google Flow (mac dinh tat). */
export function isGoogleFlowAiWatermarkEnabled(): boolean {
    if (_instance) return _instance.isGoogleFlowAiWatermarkEnabled();
    if (typeof localStorage !== 'undefined') {
        try {
            const last = localStorage.getItem(GOOGLE_FLOW_AI_WATERMARK_HINT_LAST);
            if (last === 'false') return false;
            if (last === 'true') return true;
        } catch (_) {}
    }
    return false;
}

/** Cap nhat va luu settings xuong kho local da ma hoa. */
export function updateUserSettingsCache(settings: any, username?: string): void {
    if (_instance) _instance.updateCache(settings, username);
}

/** Chi khoi tao settings local 1 lan duy nhat neu may nay chua tung co ban ghi local. */
export function seedLocalSettingsIfUninitialized(settings: any, username?: string): void {
    if (_instance) {
        void _instance.seedFromServerOnceIfEmpty(settings, username);
    }
}

/** Xoa RAM cache settings khi doi tai khoan / dang xuat. */
export function resetUserSettingsCache(): void {
    if (_instance) _instance.resetCache();
}

/** Ghep cau hinh mot pham vi roi luu xuong local da ma hoa. */
export function saveSettingsPartial(partial: any, username?: string): void {
    if (_instance) _instance.savePartial(partial, username);
}
