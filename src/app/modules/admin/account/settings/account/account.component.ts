import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, TemplateRef, ViewChild, ViewEncapsulation } from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSlideToggleChange } from '@angular/material/slide-toggle';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { FuseConfigService } from '@fuse/services/config';
import { AppConfig } from 'app/core/config/app.config';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { UserService } from 'app/core/user/user.service';
import { ElectronToolsDispatcherService } from 'app/_services/electron-tools-dispatcher.service';
import { User } from 'app/core/user/user.types';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserClientService } from 'app/_services/user';
import { ToastrService } from 'ngx-toastr';
import { Observable, Subject, firstValueFrom, map, startWith, takeUntil, finalize, timeout, catchError, of } from 'rxjs';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { TranslocoService } from '@jsverse/transloco';
import { FuseConfirmationService } from '@fuse/services/confirmation/confirmation.service';
import { readLocalDomainTypes, writeLocalDomainType } from 'app/_services/domain';

interface ModelGroup {
    name: string;
    models: string[];
}

import {
    UserSettingsService,
    getSettings,
    isAutoSaveLocalEnabled,
    isGoogleFlowEnabled,
    isGoogleFlowAiWatermarkEnabled,
    updateUserSettingsCache,
} from 'app/_services/user-settings.service';
import { isRemoteBridgeEnabled } from 'app/core/services/remote-bridge.client';

@Component({
    selector: 'settings-account',
    templateUrl: './account.component.html',
    styleUrls: ['./account.component.scss'],
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class SettingsAccountComponent implements OnInit {
    chatModelsList: string[] = [];
    imageModelsList: string[] = [];
    videoModelsList: string[] = [];
    allModelsList: string[] = [];
    filteredChatModels$: Observable<string[]>;
    filteredImageModels$: Observable<string[]>;
    filteredVideoModels$: Observable<string[]>;

    chatModels: ModelGroup[] = [];
    imageModels: ModelGroup[] = [];
    videoModels: ModelGroup[] = [];
    config: AppConfig;
    user: User;
    uniqueID: String;
    fbCookiePath: String = "C:\\Users\\Wing386\\Documents\\ai.type\\cookie.json";
    isElectron: boolean = !!(window as any)?.electron;
    isPro: boolean = false;

    get canUsePurchasedPro(): boolean {
        return this.isPro && this._userService.hasPurchasedGroup(this.user);
    }

    private unsubscribeLog: () => void;
    private unsubscribeRes: () => void;

    accountForm: UntypedFormGroup;
    geminiKeys: string[] = [''];
    geminiKeysVisibility: boolean[] = [];
    showSearchAPIKey: boolean = false;
    showPageSpeedApiKey: boolean = false;
    showUmodelverseKey: boolean = false;
    showN8N: boolean = false;
    showFigmaToken: boolean = false;
    showFigmaMcp: boolean = false;
    showSmtpPass: boolean = false;
    showGoogleOAuthSecret: boolean = false;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * Chọn nhà cung cấp AI (chỉ được dùng 1 trong 2):
     * false = Cấu hình của AI (Gemini), true = Cấu hình AI nâng cao (AI Proxy)
     */
    selectAiProvider(useMitom: boolean): void {
        const ctrl = this.accountForm?.get('enableUmodelverse');
        if (!ctrl || ctrl.value === useMitom) {
            return;
        }
        ctrl.setValue(useMitom);
        ctrl.markAsDirty();
        this.cd.markForCheck();
    }

    goToUpgrade(): void {
        this._router.navigate(['/settings'], { queryParams: { tab: 'active' } });
    }

    toggleKeyVisibility(index: number): void {
        this.geminiKeysVisibility[index] = !this.geminiKeysVisibility[index];
    }

    changeLanguage(lang: string): void {
        if (lang) {
            this._translocoService.setActiveLang(lang);
            this.save();
        }
    }

    /**
     * Save
     */
    save(): void {
        // Return if the form is invalid
        if (this.accountForm.invalid) {
            this.toastr.error('Lưu cấu hình thất bại.');
            return;
        }

        const currentUname = this.resolveAccountUsername();
        const currentSettings = getSettings() || {};
        const settings: any = {
            ...currentSettings,
            ...this.accountForm.value,
        };
        delete settings.emailConfig_nodebbUrl;
        delete settings.emailConfig_nodebbToken;

        this._userSettingsService
            .save(settings, currentUname)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: () => {
                    if (this.multiAccountService.getItem('settings') !== null) {
                        void this.multiAccountService.removeItem('settings');
                    }
                    this.accountForm.markAsPristine();
                    this._applyRuntimeSettingsSideEffects(settings, true);
                    this.toastr.success('Đã lưu cấu hình trên máy cục bộ!');
                },
                error: () => {
                    this.toastr.error('Không thể lưu cấu hình cục bộ.');
                },
            });
    }

    private _applyRuntimeSettingsSideEffects(settings: any, allowOAuthClear: boolean): void {
        if (!settings || typeof settings !== 'object') return;
        const baseCfgSettings: any = this.config?.settings || {};
        this._fuseConfigService.config = {
            settings: {
                chatbot: settings.chatbot || baseCfgSettings.chatbot,
                customer: settings.customer || baseCfgSettings.customer,
                bigdata: settings.bigdata || baseCfgSettings.bigdata,
                tts: settings.tts || baseCfgSettings.tts,
                sst: settings.sst || baseCfgSettings.sst,
                mxhauto: settings.mxhauto || baseCfgSettings.mxhauto,
                puppeteer: settings.port
                    ? `http://localhost:${settings.port}`
                    : baseCfgSettings.puppeteer,
            },
        };

        if (settings.language) {
            this._translocoService.setActiveLang(settings.language);
        }

        this._syncGoogleOAuthToElectron(
            settings.googleOAuthClientId || '',
            settings.googleOAuthClientSecret || '',
            allowOAuthClear,
        );
    }

    exportAccountConfig(): void {
        this._openConfigSecurityDialog('export');
    }

    private _openConfigSecurityDialog(mode: 'export' | 'import'): void {
        this.configDialogMode = mode;
        this.configDialogPassword = '';
        this.configDialogConfirmPassword = '';
        this.showConfigDialogPassword = false;
        this.configDialogError = '';
        this.isProcessingConfigCrypto = false;
        this.cd.markForCheck();

        if (!this.configSecurityDialogTpl) {
            if (mode === 'export') {
                void this._executeEncryptedExport('');
            }
            return;
        }

        this._configDialogRef = this._matDialog.open(this.configSecurityDialogTpl, {
            width: '460px',
            maxWidth: '94vw',
            autoFocus: true,
            disableClose: false,
        });
    }

    closeConfigSecurityDialog(): void {
        if (this.isProcessingConfigCrypto) return;
        this._pendingImportEnvelope = null;
        this._configDialogRef?.close();
        this._configDialogRef = null;
    }

    async confirmConfigSecurityDialog(): Promise<void> {
        if (this.isProcessingConfigCrypto) return;
        this.configDialogError = '';

        if (this.configDialogMode === 'export') {
            if (
                this.configDialogPassword.length > 0 &&
                this.configDialogPassword !== this.configDialogConfirmPassword
            ) {
                this.configDialogError = 'Mật khẩu xác nhận không khớp.';
                this.cd.markForCheck();
                return;
            }
            const chosenPassword = this.configDialogPassword;
            this._configDialogRef?.close();
            this._configDialogRef = null;
            await this._executeEncryptedExport(chosenPassword);
            return;
        }

        // Mode === 'import': giải mã gói cấu hình được khóa mật khẩu
        if (!this.configDialogPassword) {
            this.configDialogError = 'Vui lòng nhập mật khẩu để giải mã file cấu hình.';
            this.cd.markForCheck();
            return;
        }
        if (!this._pendingImportEnvelope) {
            this._configDialogRef?.close();
            this._configDialogRef = null;
            return;
        }

        this.isProcessingConfigCrypto = true;
        this.cd.markForCheck();
        try {
            const currentUname = this.resolveAccountUsername();
            const res = await this._userSettingsService.importParsedJson(
                this._pendingImportEnvelope,
                this.configDialogPassword,
                currentUname,
            );
            if (!res.ok || !res.settings) {
                this.configDialogError = res.error || 'Mật khẩu giải mã không chính xác!';
                return;
            }
            this._pendingImportEnvelope = null;
            this._configDialogRef?.close();
            this._configDialogRef = null;
            this._applyImportedBundle(res, currentUname);
        } finally {
            this.isProcessingConfigCrypto = false;
            this.cd.markForCheck();
        }
    }

    private async _executeEncryptedExport(password: string): Promise<void> {
        const currentUname = this.resolveAccountUsername();
        const liveSettings: any = {
            ...(getSettings() || {}),
            ...(this.accountForm?.value || {}),
        };
        delete liveSettings.emailConfig_nodebbUrl;
        delete liveSettings.emailConfig_nodebbToken;

        // Đồng bộ trạng thái form hiện tại xuống kho Vault local trước khi xuất file
        updateUserSettingsCache(liveSettings, currentUname);
        this.accountForm?.markAsPristine();
        this._applyRuntimeSettingsSideEffects(liveSettings, false);

        const rawStyles = this.multiAccountService.getItem('styles');
        const styles = Array.isArray(rawStyles) ? rawStyles : undefined;
        const domainTypes = {
            ...(liveSettings.domainTypes && typeof liveSettings.domainTypes === 'object'
                ? liveSettings.domainTypes
                : {}),
            ...(readLocalDomainTypes(currentUname) || {}),
        };

        const res = await this._userSettingsService.exportToFile({
            account: currentUname,
            settings: liveSettings,
            styles,
            domainTypes: Object.keys(domainTypes).length > 0 ? domainTypes : undefined,
            password,
        });

        if (res.canceled) {
            return;
        }
        if (res.ok) {
            this.toastr.success(
                res.passwordProtected
                    ? 'Đã khóa mật khẩu và xuất file cấu hình!'
                    : 'Đã xuất file cấu hình bảo mật!',
            );
        } else {
            this.toastr.error(res.error || 'Không thể xuất file cấu hình.');
        }
    }

    async importAccountConfig(fileInput?: HTMLInputElement): Promise<void> {
        const currentUname = this.resolveAccountUsername();
        const bridge = (window as any)?.electron || (window as any)?.electronAPI;

        if (this.isElectron && bridge && typeof bridge.settingsMirrorLoad === 'function') {
            const res = await this._userSettingsService.importViaDialog(currentUname);
            if (res.canceled) {
                return;
            }
            if (res.needsPassword && res.encryptedEnvelope) {
                this._pendingImportEnvelope = res.encryptedEnvelope;
                this._openConfigSecurityDialog('import');
                return;
            }
            if (!res.ok || !res.settings) {
                this.toastr.error(res.error || 'Không thể nhập file cấu hình.');
                return;
            }
            this._applyImportedBundle(res, currentUname);
            return;
        }

        if (fileInput) {
            fileInput.value = '';
            fileInput.click();
        }
    }

    async onImportConfigFileChange(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input?.files?.[0];
        if (!file) return;

        const currentUname = this.resolveAccountUsername();
        try {
            const rawText = (await file.text()).replace(/^\uFEFF/, '');
            const parsed = JSON.parse(rawText);
            const res = await this._userSettingsService.importParsedJson(parsed, '', currentUname);
            if (res.needsPassword && res.encryptedEnvelope) {
                this._pendingImportEnvelope = res.encryptedEnvelope;
                this._openConfigSecurityDialog('import');
                return;
            }
            if (!res.ok || !res.settings) {
                this.toastr.error(res.error || 'File cấu hình không hợp lệ.');
                return;
            }
            this._applyImportedBundle(res, currentUname);
        } catch (err) {
            this.toastr.error('File JSON không hợp lệ hoặc bị hỏng.');
        } finally {
            input.value = '';
        }
    }

    private _applyImportedBundle(
        res: { settings?: any; styles?: any[]; domainTypes?: Record<string, string> },
        currentUname: string,
    ): void {
        if (res.domainTypes && typeof res.domainTypes === 'object') {
            for (const [dom, dType] of Object.entries(res.domainTypes)) {
                if (dom && dType) {
                    writeLocalDomainType(currentUname, dom, String(dType));
                }
            }
        }
        if (Array.isArray(res.styles) && res.styles.length > 0) {
            void this.multiAccountService.setItem('styles', res.styles);
        }
        if (res.settings) {
            this.applySettingsToForm(res.settings);
            this.setupAutocompleteFilters();
            this.accountForm?.markAsPristine();
            this._applyRuntimeSettingsSideEffects(res.settings, false);
        }
        this.cd.markForCheck();
        this.toastr.success('Đã nhập và lưu cấu hình tài khoản cục bộ!');
    }

    // kết nối với type-lite
    async connecting12345() {
        // Return if the form is invalid
        if (this.accountForm.invalid) {
            this.toastr.error(`Không thể kết nối ${this.accountForm.value['port']}.`);
        } else {
            const statusTypeLite = this.accountForm.value['statusTypeLite'];
            const data = {
                username: this.user.name,
                saveimages: this.accountForm.value['saveimages'],
                statusTypeLite: statusTypeLite,
                autosave: this.accountForm.value['autosave'],
                closethread: this.accountForm.value['closethread'],
                proccessing: this.accountForm.value['proccessing'],
                language: this.accountForm.value['language'],
                port: this.accountForm.value['port'],
                emailConfig_smtpHost: this.accountForm.value['emailConfig_smtpHost'],
                emailConfig_smtpPort: this.accountForm.value['emailConfig_smtpPort'],
                emailConfig_smtpUser: this.accountForm.value['emailConfig_smtpUser'],
                emailConfig_smtpPass: this.accountForm.value['emailConfig_smtpPass'],
                typelite_plugin: this.accountForm.value['typelite_plugin'],
                chatbot: this.accountForm.value['chatbot'],
                customer: this.accountForm.value['customer'],
                bigdata: this.accountForm.value['bigdata'],
                downloader_plugin: this.accountForm.value['downloader_plugin'],
                tts: this.accountForm.value['tts'],
                sst: this.accountForm.value['sst'],
                mxhauto: this.accountForm.value['mxhauto'],
                linkDonate: this.accountForm.value['linkDonate'],
                secretKey: this.accountForm.value['secretKey'],
                searchAPIKey: this.accountForm.value['searchAPIKey'],
                pageSpeedApiKey: this.accountForm.value['pageSpeedApiKey'],
                n8n: this.accountForm.value['n8n'],
                figmaToken: this.accountForm.value['figmaToken'],
                figmaMcp: this.accountForm.value['figmaMcp'],
                umodelverseUrl: this.accountForm.value['umodelverseUrl'],
                umodelverseKey: this.accountForm.value['umodelverseKey'],
                umodelverseChatModel: this.accountForm.value['umodelverseChatModel'],
                umodelverseImageModel: this.accountForm.value['umodelverseImageModel'],
                umodelverseVideoModel: this.accountForm.value['umodelverseVideoModel'],
                enableUmodelverse: this.accountForm.value['enableUmodelverse'],
                customCookies: this.accountForm.value['customCookies'],
                geminiTextModel: this.accountForm.value['geminiTextModel'],
                googleOAuthClientId: this.accountForm.value['googleOAuthClientId'],
                googleOAuthClientSecret: this.accountForm.value['googleOAuthClientSecret'],
            };

            if (statusTypeLite) {
                // await (window as any).electron.sendPM2Command('server.start');

                this._userClientService.connecting12345(data)
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe();
            } else {
                this._userClientService.connecting12345(data)
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe({
                        complete: () => {
                            // (window as any).electron.sendPM2Command('server.stop');
                        }
                    });
            }
        }
    }

    // kiểm tra đã kết nối tới type-lite chưa
    checkStatusTypeLite() {
        this._userClientService.checkStatusTypeLite({
            username: this.user.name,
            ktkn: 'kiemtraketnoi',
            port: this.accountForm.value['port']
        })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result.checked) {
                        this.accountForm.controls['statusTypeLite'].setValue(true);
                    }
                },
                error: () => {
                },
                complete: () => {
                }
            });
    }

    // tắt type-lite
    typeLiteExit() {
        this._userClientService.exitTypeLite({
            username: this.user.name,
            port: this.accountForm.value['port']
        })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (data) => {
                },
                error: () => {
                    this.toastr.error(`Không thể tắt kết nối ${this.accountForm.value['port']}.`);
                },
                complete: () => {
                    this.toastr.success(`Tắt kết nối ${this.accountForm.value['port']} thành công!`);
                }
            });
    }

    onToggleChange(event: MatSlideToggleChange) {
        this.save();
    }

    get canUseGoogleFlow(): boolean {
        return this.isElectron || isRemoteBridgeEnabled();
    }



    @ViewChild('configSecurityDialog') configSecurityDialogTpl: TemplateRef<any>;
    configDialogMode: 'export' | 'import' = 'export';
    configDialogPassword: string = '';
    configDialogConfirmPassword: string = '';
    showConfigDialogPassword: boolean = false;
    configDialogError: string = '';
    isProcessingConfigCrypto: boolean = false;
    private _configDialogRef: MatDialogRef<any> | null = null;
    private _pendingImportEnvelope: any = null;

    isBackingUp: boolean = false;
    backupProgressText: string = '';
    isRestoring: boolean = false;
    private _lastLoadedSettingsUser: string = '';

    /**
     * Constructor
     */
    constructor(
        private titleService: Title,
        private _formBuilder: UntypedFormBuilder,
        private toastr: ToastrService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _userSettingsService: UserSettingsService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private _matDialog: MatDialog,
        private multiAccountService: MultiAccountService,
        private cd: ChangeDetectorRef,
        private _translocoService: TranslocoService,
        private _licenseStateService: LicenseStateService,
        private _router: Router,
        private _electronTools: ElectronToolsDispatcherService,
    ) {
        this.titleService.setTitle(`cấu hình tài khoản | ai.type - công cụ tạo content`);
        this.isPro = this._licenseStateService.isPro();

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this.isPro = state.valid;
                this.cd.markForCheck();
            });

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                if (user?.name && user.name !== this._lastLoadedSettingsUser && !this._userSettingsService.isLoaded()) {
                    this._lastLoadedSettingsUser = user.name;
                    void this._userSettingsService.load(user.name);
                }
                this.cd.markForCheck();
            });

        // Dọn tàn dư settings cũ trong IndexedDB (nếu còn từ phiên bản cũ) và chỉ tải lại từ server khi đổi tài khoản.
        // Tuyệt đối không dùng data?.settings của MultiAccountService đè lên accountForm nữa.
        this.multiAccountService.activeAccount$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((data: any) => {
                if (data && Object.prototype.hasOwnProperty.call(data, 'settings')) {
                    void this.multiAccountService.removeItem('settings');
                }
                const accountUserObj = data?.user || data?.profile;
                const accountUname = accountUserObj?.name || accountUserObj?.username || '';
                if (accountUname && this._lastLoadedSettingsUser && accountUname !== this._lastLoadedSettingsUser) {
                    this._lastLoadedSettingsUser = accountUname;
                    void this._userSettingsService.load(accountUname);
                }
            });

        // Nhận phản hồi nếu ở môi trường Electron qua dispatcher tập trung
        if (this.isElectron && (window as any).electron) {
            this._electronTools
                .onAction(
                    'get-facebook-cookies',
                    'facebook-login',
                    'facebook-crawl',
                    'zalo-crawl',
                )
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((data: any) => {
                    if (data.action === 'get-facebook-cookies' && data.success) {
                        console.log('Cookies:', data.cookies);
                        console.log('Đã lưu file:', data.file);
                    } else if (data.action === 'facebook-login' && data.success) {
                        console.log('Đăng nhập Facebook thành công:', data.cookies);
                    } else if (data.action === 'facebook-crawl' && data.success) {
                        console.log('Crawl Facebook thành công:', data);
                    } else if (data.action === 'zalo-crawl' && data.success) {
                        this.toastr.success(`Đã trích xuất dữ liệu Zalo (UID: ${data.uid})`);
                        console.log('File saved at:', data.path);
                    } else if (data.success === false) {
                        console.error('Lỗi:', data);
                        this.toastr.error(data.error || 'Đã xảy ra lỗi trong quá trình xử lý.');
                    }
                });

            this._electronTools.log$
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((msg: any) => {
                    console.log('Log từ main:', msg);
                });
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    /**
     * On init
     */
    ngOnInit(): void {
        const initialSettings: any = getSettings() || {};

        // Khởi tạo đồng bộ accountForm ngay lập tức để tránh lỗi NG01052 khi template render lần đầu
        this.accountForm = this._formBuilder.group({
            emailConfig_smtpHost: [initialSettings.emailConfig_smtpHost || ''],
            emailConfig_smtpPort: [initialSettings.emailConfig_smtpPort || ''],
            emailConfig_smtpUser: [initialSettings.emailConfig_smtpUser || ''],
            emailConfig_smtpPass: [initialSettings.emailConfig_smtpPass || ''],
            saveimages: [initialSettings.saveimages || false],
            statusTypeLite: [true],
            autosave: [initialSettings.autosave || false],
            autoSaveLocal: [
                this.isElectron
                    ? (initialSettings.autoSaveLocal !== undefined ? initialSettings.autoSaveLocal : isAutoSaveLocalEnabled())
                    : false
            ],
            enableGoogleFlow: [
                initialSettings.enableGoogleFlow !== undefined
                    ? initialSettings.enableGoogleFlow !== false
                    : isGoogleFlowEnabled()
            ],
            enableGoogleFlowAiWatermark: [
                initialSettings.enableGoogleFlowAiWatermark !== undefined
                    ? initialSettings.enableGoogleFlowAiWatermark === true
                    : isGoogleFlowAiWatermarkEnabled()
            ],
            closethread: [false],
            proccessing: [false],
            linkDonate: [initialSettings.linkDonate || ''],
            language: [initialSettings.language || 'vi'],
            secretKey: [initialSettings.secretKey || ''],
            searchAPIKey: [initialSettings.searchAPIKey || ''],
            pageSpeedApiKey: [initialSettings.pageSpeedApiKey || ''],
            port: [initialSettings.port || ''],
            typelite_plugin: [initialSettings.typelite_plugin || ''],
            chatbot: [initialSettings.chatbot || ''],
            customer: [initialSettings.customer || ''],
            bigdata: [initialSettings.bigdata || ''],
            downloader_plugin: [initialSettings.downloader_plugin || ''],
            tts: [initialSettings.tts || ''],
            sst: [initialSettings.sst || ''],
            mxhauto: [initialSettings.mxhauto || ''],
            n8n: [initialSettings.n8n || ''],
            figmaToken: [initialSettings.figmaToken || ''],
            figmaMcp: [initialSettings.figmaMcp || ''],
            umodelverseUrl: [initialSettings.umodelverseUrl || ''],
            umodelverseKey: [initialSettings.umodelverseKey || ''],
            umodelverseChatModel: [initialSettings.umodelverseChatModel || ''],
            umodelverseImageModel: [initialSettings.umodelverseImageModel || ''],
            umodelverseVideoModel: [initialSettings.umodelverseVideoModel || ''],
            enableUmodelverse: [initialSettings.enableUmodelverse !== undefined ? initialSettings.enableUmodelverse : false],
            customCookies: [initialSettings.customCookies || ''],
            geminiTextModel: [initialSettings.geminiTextModel || ''],
            googleOAuthClientId: [initialSettings.googleOAuthClientId || ''],
            googleOAuthClientSecret: [initialSettings.googleOAuthClientSecret || ''],
        });

        this.applySettingsToForm(initialSettings);
        this.setupAutocompleteFilters();

        // Lắng nghe nguồn settings chuẩn duy nhất từ UserSettingsService (cập nhật ngay khi profile$ tải xong sau F5)
        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((srvSettings: any) => {
                if (
                    this.accountForm &&
                    !this.accountForm.dirty &&
                    srvSettings &&
                    typeof srvSettings === 'object' &&
                    (this._userSettingsService.isLoaded() || Object.keys(srvSettings).length > 0)
                ) {
                    this.applySettingsToForm(srvSettings);
                    this.setupAutocompleteFilters();
                }
            });

        // Chờ DB nạp xong rồi đồng bộ lại dữ liệu cấu hình vào form
        this.multiAccountService.isReady.then(() => {
            if (this.multiAccountService.getItem('settings') !== null) {
                void this.multiAccountService.removeItem('settings');
            }
            const settings: any = getSettings();
            if (settings && Object.keys(settings).length > 0 && !this.accountForm?.dirty) {
                this.applySettingsToForm(settings);
            }
            this.setupAutocompleteFilters();

            // Fetch umodelverse models
            fetch('https://api-us-ca.umodelverse.ai/v1/models')
                .then(res => res.json())
                .then(data => {
                    if (data && data.data) {
                        const allModels = data.data.map((m: any) => m.id).sort();

                        // Bổ sung các model video mới có thể chưa hiện trên danh sách /models công khai (không auth)
                        for (const knownModel of ['MiniMax-H3-Max', 'MiniMax-H3', 'minimax-h3-lite', 'magi-2', 'doubao-seedance-2-5-260628-global', 'doubao-seedance-2-5-260628']) {
                            if (!allModels.includes(knownModel)) allModels.unshift(knownModel);
                        }

                        const currentChat = this.accountForm.get('umodelverseChatModel')?.value;
                        const currentImg = this.accountForm.get('umodelverseImageModel')?.value;
                        const currentVid = this.accountForm.get('umodelverseVideoModel')?.value;

                        if (currentChat && !allModels.includes(currentChat)) allModels.unshift(currentChat);
                        if (currentImg && !allModels.includes(currentImg)) allModels.unshift(currentImg);
                        if (currentVid && !allModels.includes(currentVid)) allModels.unshift(currentVid);

                        this.allModelsList = Array.from(new Set(allModels));
                        this.setupAutocompleteFilters();

                        this.cd.markForCheck();
                    }
                })
                .catch(err => {
                    console.warn('Could not fetch umodelverse models', err);
                });

            // Đồng bộ cấu hình tài khoản từ file JSON local trên ổ đĩa (nếu có)
            const currentUname = this.resolveAccountUsername();
            if (currentUname) {
                this._lastLoadedSettingsUser = currentUname;
                void this._userSettingsService.load(currentUname);
            }
        });
    }


    public applySettingsToForm(settings: any): void {
        if (!this.accountForm) return;
        settings = settings || {};
        this.accountForm.reset({
            emailConfig_smtpHost: settings.emailConfig_smtpHost || '',
            emailConfig_smtpPort: settings.emailConfig_smtpPort || '',
            emailConfig_smtpUser: settings.emailConfig_smtpUser || '',
            emailConfig_smtpPass: settings.emailConfig_smtpPass || '',
            saveimages: settings.saveimages || false,
            statusTypeLite: true,
            autosave: settings.autosave || false,
            autoSaveLocal: this.isElectron
                ? (settings.autoSaveLocal !== undefined
                    ? settings.autoSaveLocal
                    : isAutoSaveLocalEnabled())
                : false,
            enableGoogleFlow: settings.enableGoogleFlow !== undefined
                ? settings.enableGoogleFlow !== false
                : isGoogleFlowEnabled(),
            enableGoogleFlowAiWatermark: settings.enableGoogleFlowAiWatermark !== undefined
                ? settings.enableGoogleFlowAiWatermark === true
                : isGoogleFlowAiWatermarkEnabled(),
            closethread: false,
            proccessing: false,
            linkDonate: settings.linkDonate || '',
            language: settings.language || 'vi',
            secretKey: settings.secretKey || '',
            searchAPIKey: settings.searchAPIKey || '',
            pageSpeedApiKey: settings.pageSpeedApiKey || '',
            port: settings.port || '',
            typelite_plugin: settings.typelite_plugin || '',
            chatbot: settings.chatbot || '',
            customer: settings.customer || '',
            bigdata: settings.bigdata || '',
            downloader_plugin: settings.downloader_plugin || '',
            tts: settings.tts || '',
            sst: settings.sst || '',
            mxhauto: settings.mxhauto || '',
            n8n: settings.n8n || '',
            figmaToken: settings.figmaToken || '',
            figmaMcp: settings.figmaMcp || '',
            umodelverseUrl: settings.umodelverseUrl || '',
            umodelverseKey: settings.umodelverseKey || '',
            umodelverseChatModel: settings.umodelverseChatModel || '',
            umodelverseImageModel: settings.umodelverseImageModel || '',
            umodelverseVideoModel: settings.umodelverseVideoModel || '',
            enableUmodelverse: settings.enableUmodelverse !== undefined ? settings.enableUmodelverse : false,
            customCookies: settings.customCookies || '',
            geminiTextModel: settings.geminiTextModel || '',
            googleOAuthClientId: settings.googleOAuthClientId || '',
            googleOAuthClientSecret: settings.googleOAuthClientSecret || '',
        }, { emitEvent: false });

        this._syncGoogleOAuthToElectron(
            settings.googleOAuthClientId || '',
            settings.googleOAuthClientSecret || '',
            false
        );

        if (settings.secretKey) {
            this.geminiKeys = settings.secretKey.split(';').filter((k: string) => k.trim() !== '');
            if (this.geminiKeys.length === 0) {
                this.geminiKeys = [''];
            }
        } else {
            this.geminiKeys = [''];
        }
        this.geminiKeysVisibility = this.geminiKeys.map(() => false);

        this.cd.markForCheck();
    }

    openExternalLink(event: MouseEvent, url: string): void {
        const bridge = (window as any)?.electronAPI || (window as any)?.electron;
        if (bridge?.launchChromeAppTool) {
            event.preventDefault();
            bridge.launchChromeAppTool({ url }).catch(() => {
                window.open(url, '_blank', 'noopener,noreferrer');
            });
        }
    }

    private _syncGoogleOAuthToElectron(clientId: string, clientSecret: string, allowClear: boolean): void {
        const bridge = (window as any)?.electronAPI || (window as any)?.electron;
        if (!bridge?.youtubeOAuthSaveConfig) return;
        const cid = String(clientId || '').trim();
        const csec = String(clientSecret || '').trim();
        if (cid && csec) {
            bridge.youtubeOAuthSaveConfig({ clientId: cid, clientSecret: csec }).catch(() => {});
        } else if (allowClear && !cid && !csec) {
            bridge.youtubeOAuthSaveConfig({ clientId: '', clientSecret: '' }).catch(() => {});
        }
    }

    private setupAutocompleteFilters(): void {
        const filterModels = (value: string): string[] => {
            const filterValue = (value || '').toLowerCase().trim();
            if (!filterValue) {
                return this.allModelsList;
            }
            return this.allModelsList.filter(model => model.toLowerCase().includes(filterValue));
        };

        const chatCtrl = this.accountForm.get('umodelverseChatModel');
        const imgCtrl = this.accountForm.get('umodelverseImageModel');
        const vidCtrl = this.accountForm.get('umodelverseVideoModel');

        if (chatCtrl) {
            this.filteredChatModels$ = chatCtrl.valueChanges.pipe(
                startWith(chatCtrl.value || ''),
                map(value => filterModels(value))
            );
        }

        if (imgCtrl) {
            this.filteredImageModels$ = imgCtrl.valueChanges.pipe(
                startWith(imgCtrl.value || ''),
                map(value => filterModels(value))
            );
        }

        if (vidCtrl) {
            this.filteredVideoModels$ = vidCtrl.valueChanges.pipe(
                startWith(vidCtrl.value || ''),
                map(value => filterModels(value))
            );
        }
    }

    addGeminiKey(): void {
        if (!this.canUsePurchasedPro) {
            this.toastr.warning(
                'Tài khoản Miễn phí chỉ sử dụng tối đa 1 Gemini API Key. Nâng cấp lên Pro để thêm nhiều API Key.',
            );
            return;
        }
        this.geminiKeys.unshift('');
        this.geminiKeysVisibility.unshift(false);
        this.updateSecretKey();
    }

    removeGeminiKey(index: number): void {
        this.geminiKeys.splice(index, 1);
        this.geminiKeysVisibility.splice(index, 1);
        if (this.geminiKeys.length === 0) {
            this.geminiKeys = [''];
            this.geminiKeysVisibility = [false];
        }
        this.updateSecretKey();
    }

    onGeminiKeyChange(index: number, event: Event): void {
        this.geminiKeys[index] = (event.target as HTMLInputElement).value;
        this.updateSecretKey();
    }

    dropGeminiKey(event: CdkDragDrop<string[]>): void {
        moveItemInArray(this.geminiKeys, event.previousIndex, event.currentIndex);
        this.updateSecretKey();
    }

    updateSecretKey(): void {
        const validKeys = this.geminiKeys.filter(k => k.trim() !== '');
        const ctrl = this.accountForm.get('secretKey');
        if (ctrl) {
            ctrl.setValue(validKeys.join(';'));
            ctrl.markAsDirty();
        }
    }

    private resolveAccountUsername(): string {
        if (this.user?.name) return this.user.name;
        const sessionUser: any =
            this.multiAccountService.getItem('user') ||
            this.multiAccountService.getItem('profile');
        if (sessionUser?.name || sessionUser?.username) {
            return sessionUser.name || sessionUser.username;
        }
        return this.multiAccountService.currentAccountId || 'admin';
    }

    private async fetchBackupChunkWithRetry(payload: any, retries: number = 1): Promise<any> {
        let lastRes: any = null;
        for (let attempt = 0; attempt <= retries; attempt++) {
            lastRes = await firstValueFrom(
                this._userClientService.backupDatabaseToLocal(payload).pipe(
                    timeout(60000),
                    catchError((err) => {
                        console.error('[backupDatabase] Lỗi tải lô dữ liệu:', err);
                        return of({
                            success: false,
                            message: err?.message || 'Hết thời gian chờ hoặc mất kết nối tới máy chủ.'
                        });
                    })
                )
            );
            if (lastRes && lastRes.success !== false) {
                return lastRes;
            }
        }
        return lastRes;
    }

    backupDatabase(): void {
        const currentServer = this.user?.server || 'vn.s1';
        const username = this.resolveAccountUsername();
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Sao lưu & Đồng bộ Dữ liệu về Máy tính',
            message: `Bạn có muốn tải toàn bộ dữ liệu trên máy chủ <b>${currentServer}</b> của tài khoản <b>${username}</b> về thư mục cục bộ <b>Documents/ai.type/data</b> và chuyển sang chế độ xem & làm việc dưới local không?`,
            icon: {
                show: true,
                name: 'heroicons_outline:cloud-download',
                color: 'info'
            },
            actions: {
                confirm: { show: true, label: 'Bắt đầu Sao lưu & Đồng bộ', color: 'primary' },
                cancel: { show: true, label: 'Hủy' }
            },
            dismissible: true
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result !== 'confirmed') return;
            void this.executeFullBackupAndLocalSync(username);
        });
    }

    private async executeFullBackupAndLocalSync(username: string): Promise<void> {
        this.isBackingUp = true;
        this.backupProgressText = 'Đang lấy danh sách cơ sở dữ liệu từ máy chủ...';
        this.cd.markForCheck();

        const electron = (window as any)?.electron;

        try {
            if (electron?.setActiveLocalUser) {
                await electron.setActiveLocalUser({ username }).catch(() => {});
            }

            // 1. Lấy danh sách toàn bộ DB của tài khoản trên máy chủ (mọi năm + profile settings)
            const manifestRes = await firstValueFrom(
                this._userClientService.backupDatabaseToLocal({
                    username,
                    mode: 'manifest'
                }).pipe(
                    timeout(45000),
                    catchError((err) => {
                        console.error('[backupDatabase] Lỗi lấy manifest:', err);
                        return of({
                            success: false,
                            message: 'Yêu cầu sao lưu đã hết thời gian chờ hoặc không thể kết nối tới máy chủ.'
                        });
                    })
                )
            );

            if (!manifestRes || manifestRes.success === false) {
                throw new Error(manifestRes?.message || 'Không thể lấy danh sách dữ liệu từ máy chủ.');
            }

            const manifest = manifestRes.data || manifestRes;
            const dbList: any[] = Array.isArray(manifest?.databases) ? manifest.databases : [];

            if (!electron?.syncBackupToLocalSqlite) {
                throw new Error('Chức năng đồng bộ về ổ đĩa cục bộ chỉ hoạt động trên ứng dụng máy tính (Electron).');
            }

            // 2. Tải từng lô (chunk) dữ liệu của từng DB về máy cục bộ và ghi thẳng xuống Documents/ai.type/data/backup
            let totalDownloadedDocs = 0;
            const downloadedSummary: any[] = [];

            for (let i = 0; i < dbList.length; i++) {
                const dbItem = dbList[i];
                const dbName = String(dbItem?.db || '').trim();
                const dbType = String(dbItem?.type || dbName).trim();
                const estimatedDocs = Math.max(0, Number(dbItem?.docCount) || 0);
                if (!dbName) continue;

                const batchLimit = (dbType === 'archives' || dbType === 'wp2md' || dbType === 'design3d') ? 80 : 350;
                let skip = 0;
                let isFirstBatch = true;
                let dbSavedCount = 0;

                while (true) {
                    const shownDone = Math.min(skip, estimatedDocs);
                    this.backupProgressText = `Đang tải ${dbType} (${shownDone}/${estimatedDocs}) · bảng ${i + 1}/${dbList.length}...`;
                    this.cd.markForCheck();

                    const chunkRes = await this.fetchBackupChunkWithRetry({
                        username,
                        mode: 'chunk',
                        dbName,
                        skip,
                        limit: batchLimit
                    }, 1);

                    if (!chunkRes || chunkRes.success === false) {
                        throw new Error(chunkRes?.message || `Lỗi khi tải bảng dữ liệu '${dbName}' từ máy chủ.`);
                    }

                    const chunk = chunkRes.data || chunkRes;
                    const docs = Array.isArray(chunk?.docs) ? chunk.docs : [];
                    const hasMore = !!chunk?.hasMore;

                    const writeRes = await electron.syncBackupToLocalSqlite({
                        mode: 'write-batch',
                        username,
                        dbName,
                        docs,
                        reset: isFirstBatch,
                        finalizeDb: !hasMore
                    });

                    if (writeRes && writeRes.success === false) {
                        throw new Error(writeRes.error || writeRes.message || `Không thể lưu file backup '${dbName}.json' trên máy.`);
                    }

                    dbSavedCount += docs.length;
                    totalDownloadedDocs += docs.length;
                    isFirstBatch = false;

                    if (!hasMore || Number(chunk?.returnedRows) <= 0) {
                        break;
                    }
                    skip = Number(chunk?.nextSkip) || (skip + batchLimit);
                }

                downloadedSummary.push({
                    db: dbName,
                    type: dbType,
                    count: dbSavedCount
                });
            }

            // 3. Lưu metadata đợt sao lưu trên máy cục bộ
            await electron.syncBackupToLocalSqlite({
                mode: 'write-metadata',
                username,
                metadata: {
                    created_at: new Date().toISOString(),
                    user: username,
                    total_databases: downloadedSummary.length,
                    total_documents: totalDownloadedDocs,
                    databases: downloadedSummary
                }
            });

            // 4. Đồng bộ toàn bộ JSON vừa tải vào database SQLite cục bộ riêng của tài khoản
            this.backupProgressText = 'Đang đồng bộ dữ liệu vào cơ sở dữ liệu SQLite cục bộ...';
            this.cd.markForCheck();

            const sqliteRes = await electron.syncBackupToLocalSqlite({
                mode: 'sync-sqlite',
                username
            });

            if (!sqliteRes || sqliteRes.success === false) {
                throw new Error(sqliteRes?.error || sqliteRes?.message || 'Lỗi khi đồng bộ dữ liệu vào SQLite cục bộ.');
            }

            // 5. Đồng bộ cấu hình profile (phong cách viết, chỉ tiêu, phân loại tên miền) & bật chế độ Lưu / làm việc cục bộ
            this.backupProgressText = 'Đang kích hoạt chế độ làm việc cục bộ cho tài khoản...';
            this.cd.markForCheck();

            const serverProfile = (manifest?.profile && typeof manifest.profile === 'object') ? manifest.profile : null;
            if (Array.isArray(serverProfile?.styles) && serverProfile.styles.length > 0) {
                this.multiAccountService.setItem('styles', serverProfile.styles);
            }
            if (serverProfile?.editor && typeof serverProfile.editor === 'object') {
                this.multiAccountService.setItem('editor', serverProfile.editor);
            }

            const mergedSettings: any = {
                ...(serverProfile?.settings && typeof serverProfile.settings === 'object' ? serverProfile.settings : {}),
                ...(getSettings() || {}),
                autoSaveLocal: true
            };

            if (mergedSettings.domainTypes && typeof mergedSettings.domainTypes === 'object') {
                for (const [dom, dType] of Object.entries(mergedSettings.domainTypes)) {
                    if (dom && dType) {
                        writeLocalDomainType(username, dom, String(dType));
                    }
                }
            }

            this.accountForm?.get('autoSaveLocal')?.setValue(true, { emitEvent: false });
            updateUserSettingsCache(mergedSettings, username);

            this.isBackingUp = false;
            this.backupProgressText = '';
            this.cd.markForCheck();

            const syncedTablesCount = Object.keys(sqliteRes.results || {}).length;
            const confirmDialog = this._fuseConfirmationService.open({
                title: 'Sao lưu & Đồng bộ về Local thành công',
                message: `Đã tải <b>${totalDownloadedDocs}</b> bản ghi (${syncedTablesCount} nhóm dữ liệu) từ máy chủ về database cục bộ của tài khoản <b>${username}</b> và bật chế độ <b>Làm việc dưới Local</b>.<br>Ứng dụng sẽ khởi động lại ngay để nạp dữ liệu cục bộ mới.`,
                icon: { show: true, name: 'heroicons_outline:check-circle', color: 'success' },
                actions: { confirm: { show: true, label: 'Khởi động lại ngay', color: 'primary' }, cancel: { show: false } }
            });

            let hasTriggeredReload = false;
            const triggerReload = () => {
                if (hasTriggeredReload) return;
                hasTriggeredReload = true;
                if (electron?.relaunchApp) {
                    electron.relaunchApp();
                } else {
                    window.location.reload();
                }
            };

            confirmDialog.afterClosed().subscribe(() => triggerReload());
            setTimeout(() => triggerReload(), 2800);
        } catch (err: any) {
            console.error('[backupDatabase] Lỗi sao lưu & đồng bộ về local:', err);
            this.isBackingUp = false;
            this.backupProgressText = '';
            this.cd.markForCheck();
            this.toastr.error(err?.message || 'Có lỗi xảy ra khi đồng bộ dữ liệu từ máy chủ về máy cục bộ.');
        }
    }

    restoreDatabase(): void {
        const currentServer = this.user?.server || 'vn.s1';
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Khôi phục Cơ Sở Dữ Liệu',
            message: `Bạn có chắc chắn muốn khôi phục và đồng bộ toàn bộ cơ sở dữ liệu từ máy chủ <b>${currentServer}</b> về không?<br><b>Cảnh báo:</b> Dữ liệu hiện tại sẽ được cập nhật đồng bộ với máy chủ.`,
            icon: {
                show: true,
                name: 'heroicons_outline:refresh',
                color: 'warn'
            },
            actions: {
                confirm: { show: true, label: 'Bắt đầu Khôi phục', color: 'warn' },
                cancel: { show: true, label: 'Hủy' }
            },
            dismissible: true
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                this.isRestoring = true;
                this.cd.markForCheck();

                this._userClientService.restoreDatabase({
                    username: this.user?.name || 'admin',
                    year: 2023
                }).pipe(
                    timeout(90000),
                    catchError((err) => {
                        console.error('[restoreDatabase] Lỗi kết nối hoặc timeout:', err);
                        return of({ success: false, message: 'Yêu cầu khôi phục đã hết thời gian chờ hoặc không thể kết nối tới máy chủ.' });
                    })
                ).subscribe({
                    next: (res) => {
                        this.isRestoring = false;
                        this.cd.markForCheck();
                        if (res && res.success) {
                            this._fuseConfirmationService.open({
                                title: 'Khôi phục thành công',
                                message: res.message || 'Lệnh khôi phục cơ sở dữ liệu đã hoàn tất!',
                                icon: { show: true, name: 'heroicons_outline:check-circle', color: 'success' },
                                actions: { confirm: { show: true, label: 'Đóng', color: 'primary' }, cancel: { show: false } }
                            });
                        } else {
                            this.toastr.error(res?.message || 'Có lỗi xảy ra khi thực hiện khôi phục cơ sở dữ liệu.');
                        }
                    },
                    error: (err) => {
                        this.isRestoring = false;
                        this.cd.markForCheck();
                        this.toastr.error('Lỗi khi gửi yêu cầu khôi phục tới máy chủ.');
                    }
                });
            }
        });
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        if (this.unsubscribeLog) this.unsubscribeLog();
        if (this.unsubscribeRes) this.unsubscribeRes();

        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
