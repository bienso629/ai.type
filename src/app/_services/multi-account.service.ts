import { Injectable } from '@angular/core';
import Dexie, { Table } from 'dexie';
import * as CryptoJS from 'crypto-js';
import { BehaviorSubject } from 'rxjs';

// TODO: Đưa SECRET_KEY này vào file environment.ts để bảo mật hơn nhé
const SECRET_KEY = 'ai_type_secret_key_2026_!@#';

export interface AccountSession {
    id: string;            // Khóa chính: username hoặc email
    isActive: number;      // 1 là đang dùng, 0 là tài khoản lưu trữ
    encryptedData: string; // Dữ liệu đã mã hóa
}

export interface MediaFile {
    id: string; // Tên file
    file: File;
}

// 1. Khởi tạo IndexedDB với Dexie
export class AppDB extends Dexie {
    sessions!: Table<AccountSession, string>;
    mediaFiles!: Table<MediaFile, string>;

    constructor() {
        super('AiTypeMultiAccountDB');
        this.version(1).stores({
            sessions: 'id, isActive'
        });
        this.version(2).stores({
            sessions: 'id, isActive',
            mediaFiles: 'id'
        });
    }
}

export const db = new AppDB();

@Injectable({
    providedIn: 'root'
})
export class MultiAccountService {
    // Để các component khác có thể subscribe và update UI khi đổi tài khoản
    public activeAccountSubject = new BehaviorSubject<any>(null);
    public activeAccount$ = this.activeAccountSubject.asObservable();

    // Biến Cache lưu dữ liệu trên RAM để truy xuất tức thì (Đồng bộ - Synchronous)
    private currentSessionData: any = {};
    public currentAccountId: string | null = null;

    // Cờ báo hiệu DB đã load xong (dành cho những lúc cần await lúc khởi động app)
    public isReady: Promise<boolean>;

    // Cache RAM cho các file Video/Media dung lượng lớn
    // Bây giờ sẽ được đồng bộ với IndexedDB để sống sót qua F5
    public memoryVideoFiles: { [key: string]: File } = {};

    // Cờ báo hiệu đã nạp xong Media ở nền (tránh cảnh báo giả khi chưa nạp xong)
    public mediaPreloadComplete = false;

    private syncActiveUserWithElectron(username: string | null): void {
        const electron = (window as any)?.electron;
        if (electron && electron.setActiveLocalUser) {
            electron.setActiveLocalUser({ username: username || 'admin' }).catch(() => {});
        }
    }

    /**
     * Lưu file media vào RAM tạm cho luồng submit hiện thời.
     * Không persist vào IndexedDB nữa (File blob lớn khiến DB phình; bản nhị phân
     * thật đã được lưu trên đĩa qua các IPC save-base64 / tts-generate của Electron).
     */
    async saveMemoryFile(name: string, file: File): Promise<void> {
        this.memoryVideoFiles[name] = file;
    }

    constructor() {
        // Chỉ khôi phục PHIÊN đăng nhập (nhanh) - app mở khóa ngay khi xong bước này
        this.isReady = this.loadActiveAccount().then(() => true);
        // Media (video dung lượng lớn) nạp ở nền, KHÔNG chặn việc mở khóa app
        this.preloadMediaFilesInBackground();
    }

    /**
     * Nạp Media File từ IndexedDB vào RAM ở nền (background).
     * Trước đây khối này nằm trong loadActiveAccount() khiến provideAppInitializer
     * phải chờ đọc hết toàn bộ video/media từ IndexedDB trước khi app được
     * bootstrap => người dùng không bấm được nút nào cho đến khi data load xong.
     */
    private async preloadMediaFilesInBackground(): Promise<void> {
        try {
            const allMedia = await db.mediaFiles.toArray();
            for (const m of allMedia) {
                this.memoryVideoFiles[m.id] = m.file;
            }
        } catch (e) {
            console.warn('Could not load media files', e);
        } finally {
            this.mediaPreloadComplete = true;
        }
    }

    // ==========================================
    // 1. CÁC HÀM "ĐÓNG THẾ" CHO LOCALSTORAGE
    // ==========================================

    private saveTimeout: any;
    private idleSaveHandle: any;
    private webCryptoKeyPromise: Promise<CryptoKey | null> | null = null;

    private isSameSessionValue(prev: any, next: any): boolean {
        if (prev === next) return true;
        if (prev == null || next == null) return false;
        const tPrev = typeof prev;
        const tNext = typeof next;
        if (tPrev !== tNext) return false;
        if (tPrev !== 'object') return false;
        // Với object/mảng nhỏ (ví dụ settings/tools_urls/registry), so sánh nhanh tránh ghi DB thừa
        try {
            if (Array.isArray(prev) && Array.isArray(next)) {
                if (prev.length !== next.length) return false;
                if (prev.length > 200) return false;
            }
            const sPrev = JSON.stringify(prev);
            if (sPrev && sPrev.length > 65536) return false;
            return sPrev === JSON.stringify(next);
        } catch {
            return false;
        }
    }

    private scheduleBackgroundSave(): void {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        if (this.idleSaveHandle && typeof (window as any).cancelIdleCallback === 'function') {
            (window as any).cancelIdleCallback(this.idleSaveHandle);
            this.idleSaveHandle = null;
        }
        this.saveTimeout = setTimeout(() => {
            this.saveTimeout = null;
            const runSave = () => {
                this.idleSaveHandle = null;
                this.saveToBackground();
            };
            if (typeof (window as any).requestIdleCallback === 'function') {
                this.idleSaveHandle = (window as any).requestIdleCallback(runSave, { timeout: 3000 });
            } else {
                runSave();
            }
        }, 1200);
    }

    /**
     * Thay thế cho localStorage.setItem(key, value)
     */
    async setItem(key: string, value: any): Promise<void> {
        const unchanged = this.isSameSessionValue(this.currentSessionData[key], value);
        this.currentSessionData[key] = value;

        // Đảm bảo luôn lưu xuống Storage ngay cả khi chưa gán currentAccountId
        if (!this.currentAccountId) {
            const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
            this.currentAccountId = userObj?.email || userObj?.username || userObj?.name || 'default_user';
            localStorage.setItem('ai_type_active_account_id', this.currentAccountId);
        }

        // Lưu bản backup cô lập theo từng accountId riêng biệt
        if (key === 'active_info' && this.currentAccountId) {
            try {
                localStorage.setItem(`ai_type_active_info_${this.currentAccountId}`, typeof value === 'string' ? value : JSON.stringify(value));
            } catch (e) {}
        }

        if (unchanged) {
            return;
        }

        this.activeAccountSubject.next(this.currentSessionData);
        this.scheduleBackgroundSave();
    }

    /**
     * Thay thế cho localStorage.getItem(key)
     */
    getItem(key: string): any {
        if (this.currentSessionData[key] !== undefined && this.currentSessionData[key] !== null) {
            return this.currentSessionData[key];
        }
        if (key === 'active_info' && this.currentAccountId) {
            const backup = localStorage.getItem(`ai_type_active_info_${this.currentAccountId}`);
            if (backup && backup !== 'null' && backup !== 'undefined') {
                this.currentSessionData[key] = backup;
                return backup;
            }
        }
        return null;
    }

    /**
     * Thay thế cho localStorage.removeItem(key)
     */
    async removeItem(key: string): Promise<void> {
        const existed = Object.prototype.hasOwnProperty.call(this.currentSessionData, key);
        delete this.currentSessionData[key];
        if (key === 'active_info' && this.currentAccountId) {
            localStorage.removeItem(`ai_type_active_info_${this.currentAccountId}`);
        }
        if (!existed) {
            return;
        }
        this.activeAccountSubject.next(this.currentSessionData);
        
        if (!this.currentAccountId) {
            const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
            this.currentAccountId = userObj?.email || userObj?.username || userObj?.name || 'default_user';
            localStorage.setItem('ai_type_active_account_id', this.currentAccountId);
        }

        this.scheduleBackgroundSave();
    }

    /**
     * Thay thế cho localStorage.clear() - Xóa toàn bộ data của user HIỆN TẠI
     */
    clearCurrentAccountData(): void {
        this.currentSessionData = {};
        if (this.currentAccountId) {
            this.saveToBackground();
        }
    }

    /**
     * Lấy các items có key bắt đầu bằng prefix
     */
    getItemsByPrefix(prefix: string): any[] {
        if (!this.currentSessionData) return [];
        return Object.keys(this.currentSessionData)
            .filter(key => key.startsWith(prefix))
            .map(key => this.currentSessionData[key]);
    }

    // ==========================================
    // 2. HÀM XỬ LÝ LỖI TOÀN CỤC CHO INDEXEDDB
    // ==========================================
    
    /**
     * Bọc các thao tác DB để không bao giờ làm crash App khi mất quyền truy cập Storage
     */
    private async safeDbCall<T>(operation: () => Promise<T>, fallbackValue: T): Promise<T> {
        try {
            return await operation();
        } catch (error) {
            console.error('🚨 [IndexedDB Error]: Trình duyệt từ chối hoặc lỗi bộ nhớ!', error);
            return fallbackValue;
        }
    }

    // ==========================================
    // 3. QUẢN LÝ MULTI-ACCOUNT & DB (ĐÃ BỌC TRY-CATCH)
    // ==========================================

    /**
     * Lưu ngay lập tức xuống DB (dành cho các thao tác quan trọng như Active)
     */
    public async forceSave(): Promise<void> {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        if (this.idleSaveHandle && typeof (window as any).cancelIdleCallback === 'function') {
            (window as any).cancelIdleCallback(this.idleSaveHandle);
            this.idleSaveHandle = null;
        }
        await this.saveToBackground();
    }

    /**
     * Lưu ngầm dữ liệu từ Cache xuống IndexedDB (dùng WebCrypto bất đồng bộ C++ để không chặn luồng UI)
     */
    private async saveToBackground(): Promise<void> {
        if (!this.currentAccountId) {
            const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
            this.currentAccountId = userObj?.email || userObj?.username || userObj?.name || 'default_user';
            localStorage.setItem('ai_type_active_account_id', this.currentAccountId);
        }

        const targetAccountId = this.currentAccountId!;
        const snapshot = this.currentSessionData;

        await this.safeDbCall(async () => {
            localStorage.setItem('ai_type_active_account_id', targetAccountId);
            await db.sessions.where('id').notEqual(targetAccountId).modify({ isActive: 0 });
            const recordPayload = await this.encryptSessionRecord(snapshot);
            await db.sessions.put({
                id: targetAccountId,
                isActive: 1,
                ...recordPayload,
                savedAt: Date.now()
            } as any);
        }, undefined);
    }

    /**
     * Tự động load tài khoản đang Active khi mở App
     */
    async loadActiveAccount(): Promise<any> {
        return this.safeDbCall(async () => {
            let activeRecord: any = null;
            const savedActiveId = localStorage.getItem('ai_type_active_account_id');
            if (savedActiveId) {
                activeRecord = await db.sessions.get(savedActiveId);
                if (activeRecord && activeRecord.isActive !== 1) {
                    await db.sessions.update(savedActiveId, { isActive: 1 });
                    activeRecord.isActive = 1;
                }
            }

            if (!activeRecord) {
                activeRecord = await db.sessions.where('isActive').equals(1).first();
            }

            if (activeRecord && activeRecord.encryptedData) {
                this.currentAccountId = activeRecord.id;
                localStorage.setItem('ai_type_active_account_id', activeRecord.id);
                this.currentSessionData = (await this.decryptSessionRecord(activeRecord, activeRecord.id)) || {};

                const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
                const uname = userObj?.name || userObj?.username || this.currentAccountId;
                this.syncActiveUserWithElectron(uname);

                this.activeAccountSubject.next(this.currentSessionData);
                return this.currentSessionData;
            }

            // Không tự động đăng nhập lại tài khoản cũ sau khi người dùng đã đăng xuất
            this.currentAccountId = null;
            localStorage.removeItem('ai_type_active_account_id');
            this.currentSessionData = {};
            this.syncActiveUserWithElectron(null);
            this.activeAccountSubject.next(null);
            return null;
        }, null);
    }

    /**
     * Hủy phiên hoạt động hiện tại (Đăng xuất phiên làm việc)
     */
    async clearActiveSession(): Promise<void> {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        if (this.idleSaveHandle && typeof (window as any).cancelIdleCallback === 'function') {
            (window as any).cancelIdleCallback(this.idleSaveHandle);
            this.idleSaveHandle = null;
        }
        localStorage.removeItem('ai_type_active_account_id');
        await this.safeDbCall(async () => {
            await db.sessions.toCollection().modify({ isActive: 0 });
        }, undefined);
        this.currentAccountId = null;
        this.currentSessionData = {};
        this.syncActiveUserWithElectron(null);
        this.activeAccountSubject.next(null);
    }

    /**
     * Xóa localStorage dùng chung khi đăng xuất nhưng giữ nguyên các bản sao lưu
     * active_info cô lập theo từng tài khoản (ai_type_active_info_*) để tránh mất key khi đổi tài khoản.
     */
    clearSessionLocalStorage(): void {
        try {
            const keysToRemove: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && !key.startsWith('ai_type_active_info_')) {
                    keysToRemove.push(key);
                }
            }
            for (const key of keysToRemove) {
                localStorage.removeItem(key);
            }
        } catch (_) {}
    }

    /**
     * Lưu tài khoản mới (Khi đăng nhập thành công)
     */
    async saveAccount(accountId: string, rawData: any): Promise<void> {
        const previousAccountId = this.currentAccountId;
        this.currentAccountId = accountId;

        // Lấy dữ liệu cũ của account này (nếu có) để tránh dính data của account trước đó
        let existingData = await this.safeDbCall(async () => {
            const existingRecord = await db.sessions.get(accountId);
            if (existingRecord && existingRecord.encryptedData) {
                return (await this.decryptSessionRecord(existingRecord, accountId)) || {};
            }
            return {};
        }, {});

        // Tôn trọng trường hợp truyền accessToken: null để thu hồi phiên; không bao giờ mượn token từ tài khoản khác
        const hasExplicitToken = !!(rawData && Object.prototype.hasOwnProperty.call(rawData, 'accessToken'));
        const isSameCurrentAccount = previousAccountId === accountId;
        const preservedToken = hasExplicitToken
            ? rawData.accessToken
            : (existingData.accessToken || (isSameCurrentAccount ? this.currentSessionData?.accessToken : null));

        this.currentSessionData = this.sanitizeAccountData(accountId, { ...existingData, ...rawData });
        if (preservedToken) {
            this.currentSessionData.accessToken = preservedToken;
        } else if (hasExplicitToken) {
            delete this.currentSessionData.accessToken;
        }
        
        await this.safeDbCall(async () => {
            await db.sessions.toCollection().modify({ isActive: 0 });
        }, undefined);
        
        await this.saveToBackground();
        localStorage.setItem('ai_type_active_account_id', accountId);
        const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
        const uname = userObj?.name || userObj?.username || this.currentAccountId;
        this.syncActiveUserWithElectron(uname);
        this.activeAccountSubject.next(this.currentSessionData);
    }

    /**
     * Lấy danh sách TẤT CẢ tài khoản đang lưu trong máy (Để làm UI Chuyển tài khoản)
     */
    async getAllAccounts(): Promise<any[]> {
        return this.safeDbCall(async () => {
            const allRecords = await db.sessions.toArray();
            const validRecords = allRecords.filter(record => record != null);
            return Promise.all(
                validRecords.map(async record => {
                    const data = await this.decryptSessionRecord(record, record?.id);
                    return {
                        id: record?.id,
                        isActive: record?.isActive === 1,
                        profile: data?.profile || data?.user || null
                    };
                })
            );
        }, []);
    }

    /**
     * Chuyển đổi qua lại giữa các tài khoản
     */
    async switchAccount(accountId: string): Promise<boolean> {
        return this.safeDbCall(async () => {
            let targetAccount = await db.sessions.get(accountId);
            if (!targetAccount || !targetAccount.encryptedData) return false;

            await db.sessions.toCollection().modify({ isActive: 0 });
            await db.sessions.update(accountId, { isActive: 1 });
            
            this.currentAccountId = accountId;
            localStorage.setItem('ai_type_active_account_id', accountId);
            this.currentSessionData = (await this.decryptSessionRecord(targetAccount, accountId)) || {};
            const userObj = this.currentSessionData?.user || this.currentSessionData?.profile;
            const uname = userObj?.name || userObj?.username || this.currentAccountId;
            this.syncActiveUserWithElectron(uname);
            this.activeAccountSubject.next(this.currentSessionData);
            
            return true;
        }, false);
    }

    /**
     * Đăng xuất: Xóa tài khoản khỏi máy
     */
    async removeAccount(accountId: string): Promise<void> {
        await this.safeDbCall(async () => {
            await db.sessions.delete(accountId);
            
            if (this.currentAccountId === accountId) {
                const fallback = await db.sessions.toCollection().first();
                if (fallback) {
                    await this.switchAccount(fallback.id);
                } else {
                    this.currentAccountId = null;
                    this.currentSessionData = {};
                    this.syncActiveUserWithElectron(null);
                    this.activeAccountSubject.next(null);
                }
            }
        }, undefined);
    }


    // ==========================================
    // 4. CÁC HÀM MÃ HÓA & GIẢI MÃ
    // ==========================================
    
    private sanitizeAccountData(accountId: string, data: any): any {
        if (!data) return data;
        const userObj = data.user || data.profile;
        const username = userObj?.name || userObj?.username || '';
        const email = userObj?.email || accountId || '';

        const isAdmin = (
            email === 'noreply.typing.vn@gmail.com' ||
            username === 'admin' ||
            (Array.isArray(userObj?.groups) && userObj.groups.includes('lập-trình-ai-type'))
        );

        if (!isAdmin && data.settings) {
            // Kiểm tra nếu settings đang chứa dấu hiệu của admin (so sánh qua SHA-256 để không lộ token/key gốc trong bundle)
            const s = data.settings;
            const ADMIN_NODEBB_TOKEN_SHA256 = 'df1002bbc5e268631478b2d8bfbf4706db2a2cbe205af5c62a78b46821b38f9a';
            const ADMIN_GEMINI_KEY_SHA256 = 'dd3a1dd006fee33d47b887894e2693ac60d742124c5f1a311978e82d8a92ad41';
            const sha256Hex = (val: string) => CryptoJS.SHA256(val).toString(CryptoJS.enc.Hex);

            const hasAdminToken = Boolean(
                typeof s.emailConfig_nodebbToken === 'string' &&
                s.emailConfig_nodebbToken.trim() &&
                sha256Hex(s.emailConfig_nodebbToken.trim()) === ADMIN_NODEBB_TOKEN_SHA256
            );
            const hasAdminGeminiKey = Boolean(
                typeof s.secretKey === 'string' &&
                s.secretKey
                    .split(';')
                    .map((k: string) => k.trim())
                    .filter(Boolean)
                    .some((k: string) => sha256Hex(k) === ADMIN_GEMINI_KEY_SHA256)
            );
            const hasAdminSignature = (
                s.emailConfig_smtpUser === 'typevn@gmail.com' ||
                hasAdminToken ||
                hasAdminGeminiKey
            );

            if (hasAdminSignature) {
                // Xoá triệt để các cấu hình nhạy cảm bị lây chéo từ admin
                delete s.secretKey;
                delete s.umodelverseKey;
                delete s.umodelverseUrl;
                delete s.umodelverseChatModel;
                delete s.umodelverseImageModel;
                delete s.umodelverseVideoModel;
                delete s.chatbot;
                delete s.emailConfig_nodebbUrl;
                delete s.emailConfig_nodebbToken;
                delete s.emailConfig_smtpHost;
                delete s.emailConfig_smtpPort;
                delete s.emailConfig_smtpUser;
                delete s.emailConfig_smtpPass;
                delete s.typelite_plugin;
                delete s.downloader_plugin;
                delete s.port;
                s.enableUmodelverse = false;
            }
        }
        return data;
    }

    private getWebCryptoKey(): Promise<CryptoKey | null> {
        if (this.webCryptoKeyPromise) {
            return this.webCryptoKeyPromise;
        }
        const subtle = (typeof window !== 'undefined' && window.crypto) ? window.crypto.subtle : null;
        if (!subtle) {
            this.webCryptoKeyPromise = Promise.resolve(null);
            return this.webCryptoKeyPromise;
        }
        this.webCryptoKeyPromise = (async () => {
            try {
                const rawSecret = new TextEncoder().encode(SECRET_KEY);
                const digest = await subtle.digest('SHA-256', rawSecret);
                return await subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
            } catch {
                return null;
            }
        })();
        return this.webCryptoKeyPromise;
    }

    private async encryptSessionRecord(data: any): Promise<{ encryptedData: string; iv?: Uint8Array; cipherBuffer?: ArrayBuffer }> {
        try {
            const jsonStr = JSON.stringify(data);
            const key = await this.getWebCryptoKey();
            if (key && typeof window !== 'undefined' && window.crypto?.subtle) {
                const iv = window.crypto.getRandomValues(new Uint8Array(12));
                const encoded = new TextEncoder().encode(jsonStr);
                const cipherBuffer = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
                return {
                    encryptedData: '__WCGCM1__',
                    iv,
                    cipherBuffer
                };
            }
            return { encryptedData: CryptoJS.AES.encrypt(jsonStr, SECRET_KEY).toString() };
        } catch (error) {
            console.error('Lỗi mã hóa dữ liệu!', error);
            return { encryptedData: this.encryptData(data) };
        }
    }

    private async decryptSessionRecord(record: any, accountId?: string): Promise<any> {
        if (!record || !record.encryptedData) return null;
        if (record.encryptedData === '__WCGCM1__' && record.cipherBuffer && record.iv) {
            try {
                const key = await this.getWebCryptoKey();
                if (key && typeof window !== 'undefined' && window.crypto?.subtle) {
                    const plainBuffer = await window.crypto.subtle.decrypt(
                        { name: 'AES-GCM', iv: record.iv },
                        key,
                        record.cipherBuffer
                    );
                    const decryptedStr = new TextDecoder().decode(plainBuffer);
                    let parsed = JSON.parse(decryptedStr);
                    if (accountId) {
                        parsed = this.sanitizeAccountData(accountId, parsed);
                    }
                    return parsed;
                }
            } catch (error) {
                console.error('Lỗi giải mã dữ liệu WebCrypto!', error);
                return null;
            }
        }
        return this.decryptData(record.encryptedData, accountId);
    }

    private encryptData(data: any): string {
        try {
            const jsonStr = JSON.stringify(data);
            return CryptoJS.AES.encrypt(jsonStr, SECRET_KEY).toString();
        } catch (error) {
            console.error('Lỗi mã hóa dữ liệu!', error);
            return '';
        }
    }

    public decryptData(encryptedStr: string, accountId?: string): any {
        if (!encryptedStr) return null;
        try {
            const bytes = CryptoJS.AES.decrypt(encryptedStr, SECRET_KEY);
            const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
            let parsed = JSON.parse(decryptedStr);
            if (accountId) {
                parsed = this.sanitizeAccountData(accountId, parsed);
            }
            return parsed;
        } catch (error) {
            console.error('Lỗi giải mã dữ liệu tài khoản! Có thể sai SECRET_KEY.', error);
            return null;
        }
    }
}