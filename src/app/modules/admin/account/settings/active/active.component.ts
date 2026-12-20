import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    Inject,
    ChangeDetectorRef,
} from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import {
    MatDialog,
    MAT_DIALOG_DATA,
    MatDialogRef,
} from '@angular/material/dialog';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { FuseConfigService } from '@fuse/services/config';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { AuthService } from 'app/core/auth/auth.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { Clipboard } from '@angular/cdk/clipboard';
import { User } from 'app/core/user/user.types';
import { ForumService } from 'app/_services/forum';
import { LicenseKeyService } from 'app/_services/licensekey';
import { DeviceUUID } from 'device-uuid';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom, Subject, take, takeUntil, timeout } from 'rxjs';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { TranslocoService } from '@jsverse/transloco';
import {
    buildVietQrPayload,
    DEFAULT_DIRECT_BANK_CONFIG,
    DirectBankPaymentConfig,
} from 'app/_utils/vietqr.util';

@Component({
    selector: 'settings-active',
    templateUrl: './active.component.html',
    providers: [LicenseKeyService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class SettingsActiveComponent implements OnInit, OnDestroy {
    activeForm: UntypedFormGroup;
    activeInfo: any = {};
    plans: any[];
    get licenseCustomerEmail(): string {
        const info = this.activeInfo?.user?.info;
        if (!info || !info.email) return '';
        const email = String(info.email).trim();
        return email === '0' || email.toLowerCase() === 'null' ? '' : email;
    }

    get isFreeLicense(): boolean {
        return AuthUtils.isFreeOrInvalidLicensePayload(this.activeInfo);
    }

    get isLicenseExpired(): boolean {
        if (!this.activeInfo || !this.activeInfo.user || this.isFreeLicense) {
            return false;
        }
        const expDate = AuthUtils.parseLicenseExpirationDate(
            this.activeInfo.user.expirationDate,
        );
        return !expDate || expDate.getTime() <= Date.now();
    }

    get isProActive(): boolean {
        return !!(
            this.activeInfo &&
            this.activeInfo.user &&
            !this.isFreeLicense &&
            !this.isLicenseExpired
        );
    }

    get canShowLicenseKeyForm(): boolean {
        return this.isFreeLicense || this.isLicenseExpired;
    }

    get canShowPaymentButton(): boolean {
        return !!(this.activeInfo && this.activeInfo.user && !this.isFreeLicense && this.licenseCustomerEmail);
    }

    config: AppConfig;
    user: User;
    uuid = new DeviceUUID().get();
    du = new DeviceUUID().parse();
    readonly telegramSupportUrl: string = 'https://web.telegram.org/k/#@AITypeSupport_bot';

    openTelegramSupport(): void {
        const isElectron = !!(window as any).electron || !!(window as any).electronAPI;
        if (isElectron) {
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        name: 'Hỗ trợ Telegram',
                        url: this.telegramSupportUrl,
                    },
                }),
            );
            return;
        }
        window.open(this.telegramSupportUrl, '_blank', 'noopener,noreferrer');
    }

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    onDigitPaste(event: any) {
        let clipboardData = event.clipboardData;
        let pastedText = clipboardData.getData('text');
        pastedText = pastedText.replace(
            /[\s~`!@#$%^&*(){}\[\];:"'<,.>?\/\\|_+=-]/g,
            '',
        );

        const licensekey1 = pastedText.substring(0, 5);
        const licensekey2 = pastedText.substring(5, 10);
        const licensekey3 = pastedText.substring(10, 15);
        const licensekey4 = pastedText.substring(15, 20);
        const licensekey5 = pastedText.substring(20, 25);
        const licensekey6 = pastedText.substring(25, 30);

        this.activeForm.setValue({
            licensekey1: licensekey1,
            licensekey2: licensekey2,
            licensekey3: licensekey3,
            licensekey4: licensekey4,
            licensekey5: licensekey5,
            licensekey6: licensekey6,
        });
    }

    onDigitInput(event: any, previousElement: any, nextElement: any): void {
        if (
            event.code !== 'Backspace' &&
            nextElement !== null &&
            event.target.value.length >= 5
        ) {
            nextElement.focus();
        }

        if (
            event.code === 'Backspace' &&
            previousElement !== null &&
            event.target.value.length === 0
        ) {
            previousElement.focus();
        }
    }

    copy(appToken: string) {
        this.clipboard.copy(`${appToken}`);
        this.toastr.success(
            this._translocoService.translate('app.copy_apptoken_success'),
        );
    }

    private readonly allowedPlanMonths: number[] = [1, 3, 6, 12];

    private getServerSessionToken(): string {
        const t = String(this.multiAccountService.getItem('serverSessionToken') || '').trim();
        return /^[a-f0-9]{64}$/i.test(t) ? t : '';
    }

    private getVerifiedLoggedInEmail(): string {
        const token = this._authService.accessToken;
        if (!token || AuthUtils.isTokenExpired(token)) {
            return '';
        }
        const email = String(this.user?.email || '').trim().toLowerCase();
        if (!email || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
            return '';
        }
        return email;
    }

    private escapeHtml(value: any): string {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * Save
     */
    save(relaunchApp: boolean = true): void {
        // Return if the form is invalid
        if (this.activeForm.invalid) {
            this.toastr.warning(
                this._translocoService.translate('app.no_license_key_active'),
            );
            return;
        } else {
            const verifiedEmail = this.getVerifiedLoggedInEmail();
            if (!verifiedEmail) {
                this.toastr.warning(
                    'Vui lòng đăng nhập tài khoản hợp lệ trước khi kích hoạt hoặc gia hạn bản quyền.',
                );
                return;
            }
            if (!this.getServerSessionToken()) {
                this.toastr.warning(
                    'Phiên đăng nhập chưa có xác thực OTP từ máy chủ. Vui lòng đăng xuất và đăng nhập lại bằng OTP email trước khi kích hoạt.',
                );
                return;
            }
            const licensekey = `${this.activeForm.value['licensekey1'].toUpperCase()}-${this.activeForm.value['licensekey2'].toUpperCase()}-${this.activeForm.value['licensekey3'].toUpperCase()}-${this.activeForm.value['licensekey4'].toUpperCase()}-${this.activeForm.value['licensekey5'].toUpperCase()}-${this.activeForm.value['licensekey6'].toUpperCase()}`;

            const username = this.user?.name || verifiedEmail.split('@')[0];
            const email = verifiedEmail;

            this._licenseKeyService
                .activate({
                    username: username,
                    email: email,
                    machine: {
                        uuid: this.uuid,
                        du: this.du,
                    },
                    licensekey: licensekey,
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: async (result) => {
                        if (result && result.success && result.data) {
                            const wasFreeMode = this._licenseStateService.isFreeMode();
                            // Gắn định danh tài khoản kích hoạt vào data để không bao giờ bị owner mismatch
                            const activatedDoc = {
                                ...result.data,
                                username: result.data.username || username,
                                email: result.data.email || email,
                                info: {
                                    ...(result.data.info || {}),
                                    customerName: result.data.info?.customerName || username,
                                    email: result.data.info?.email || email
                                }
                            };

                            const activeInfo = AuthUtils._generateActiveInfo(
                                activatedDoc,
                                this.uuid,
                            );

                            if (activeInfo) {
                                const targetAccountId = email || this.multiAccountService.currentAccountId || 'default_user';
                                this.multiAccountService.currentAccountId = targetAccountId;
                                try {
                                    localStorage.setItem('ai_type_active_account_id', targetAccountId);
                                } catch (e) {}

                                await this.multiAccountService.removeItem('token_mismatch');
                                await this.multiAccountService.setItem(
                                    'active_info',
                                    activeInfo,
                                );
                                try {
                                    // Dọn key global cũ để không lây chéo active_info sang tài khoản khác
                                    localStorage.removeItem('active_info');
                                    localStorage.removeItem('ai_type_backup_active_info');
                                } catch (e) {}
                                await this.multiAccountService.forceSave();
                                this.activeInfo =
                                    AuthUtils._getActiveInfo(activeInfo);
                                if ((window as any).electron) {
                                    await (window as any).electron.invoke(
                                        'register-license',
                                        activeInfo,
                                    );
                                }
                            }
                            const postEval = this._licenseStateService.refresh();
                            this.refreshActiveInfo();
                            this._cdr.detectChanges();

                            if (!postEval.valid) {
                                if (postEval.reason === 'expired') {
                                    this.toastr.warning(
                                        'License Key này đã hết hạn sử dụng. Vui lòng bấm Gia hạn ngay để thêm ngày sử dụng hoặc nhập License Key còn hạn.',
                                    );
                                } else {
                                    this.toastr.warning(
                                        'License Key chưa đủ điều kiện kích hoạt bản quyền chính hãng.',
                                    );
                                }
                                return;
                            }

                            // Đồng bộ ngay danh sách nhóm quyền mới nhất từ máy chủ (mua mới & gia hạn)
                            await this.syncUserGroupsFromForum();

                            this.toastr.success(
                                this._translocoService.translate(
                                    'app.activate_success',
                                ),
                            );

                            if (relaunchApp || wasFreeMode) {
                                const targetAccountId = email || this.multiAccountService.currentAccountId;
                                if (targetAccountId) {
                                    try {
                                        localStorage.setItem('ai_type_active_account_id', targetAccountId);
                                    } catch (e) {}
                                }
                                await this.multiAccountService.forceSave();
                                setTimeout(() => {
                                    if ((window as any).electron && (window as any).electron.relaunchApp) {
                                        (window as any).electron.relaunchApp();
                                    } else {
                                        window.location.reload();
                                    }
                                }, 1200);
                            }
                        } else {
                            let errorMsg = result?.message || result?.error;
                            if (result?.status === 403 || (errorMsg && errorMsg.includes('ko được phép truy cập'))) {
                                errorMsg = 'Mã bản quyền không đúng hoặc tài khoản này không được phép kích hoạt.';
                            } else if (result?.error && typeof result.error === 'string' && (result.error.includes('Http failure') || result.error.includes('Unknown Error'))) {
                                errorMsg = 'Không thể kết nối đến máy chủ xác thực bản quyền. Vui lòng kiểm tra lại mạng.';
                            }
                            this.toastr.error(errorMsg || this._translocoService.translate('app.key_invalid'));
                        }
                    },
                    error: (err) => {
                        let msg = 'Lỗi kết nối máy chủ kích hoạt.';
                        if (err?.error && typeof err.error === 'object' && err.error.message) {
                            msg = err.error.message;
                        } else if (typeof err?.error === 'string' && err.error.trim()) {
                            try {
                                const parsed = JSON.parse(err.error);
                                msg = parsed.message || parsed.error || msg;
                            } catch (e) {
                                msg = err.error;
                            }
                        } else if (err?.message) {
                            if (err.message.includes('Http failure response') || err.message.includes('0 Unknown Error')) {
                                msg = 'Không thể kết nối đến máy chủ xác thực bản quyền. Vui lòng kiểm tra kết nối mạng hoặc thử lại sau.';
                            } else {
                                msg = err.message;
                            }
                        }
                        this.toastr.error(msg);
                    },
                    complete: () => {},
                });
        }
    }

    restoreLicense(): void {
        const email = this.getVerifiedLoggedInEmail();
        if (!email) {
            this.toastr.warning('Vui lòng đăng nhập tài khoản hợp lệ trước khi khôi phục bản quyền.');
            return;
        }
        if (!this.getServerSessionToken()) {
            this.toastr.warning('Phiên đăng nhập chưa có xác thực OTP từ máy chủ. Vui lòng đăng xuất và đăng nhập lại bằng OTP email trước khi khôi phục.');
            return;
        }

        this._licenseKeyService
            .restore({
                email: email,
                appId: 'ai.typing',
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (result) => {
                    const rawKey =
                        result?.data?.licenseKey ||
                        result?.licenseKey ||
                        result?.data?.data?.licenseKey ||
                        (typeof result?.data === 'string' ? result.data : '');

                    const cleanKey = String(rawKey || '')
                        .toUpperCase()
                        .replace(/[\s~`!@#$%^&*(){}\[\];:"'<,.>?\/\\|_+=-]/g, '');

                    const isSuccess =
                        (result?.success || result?.data?.success) && cleanKey.length >= 25;

                    if (isSuccess) {
                        this.toastr.success(
                            'Khôi phục thành công! Đang kích hoạt...',
                        );
                        // Điền vào form theo khối gạch ngang hoặc fallback qua paste
                        const parts = String(rawKey || '').trim().split('-');
                        if (parts.length === 6) {
                            this.activeForm.setValue({
                                licensekey1: parts[0].toUpperCase(),
                                licensekey2: parts[1].toUpperCase(),
                                licensekey3: parts[2].toUpperCase(),
                                licensekey4: parts[3].toUpperCase(),
                                licensekey5: parts[4].toUpperCase(),
                                licensekey6: parts[5].toUpperCase(),
                            });
                        } else {
                            this.onDigitPaste({
                                clipboardData: { getData: () => cleanKey },
                            });
                        }

                        // Tự động kích hoạt lại và reload ứng dụng
                        setTimeout(() => {
                            this.save(true);
                        }, 500);
                    } else {
                        const errorMsg =
                            result?.data?.message ||
                            result?.message ||
                            'Không tìm thấy gói đăng ký hoặc license key hợp lệ.';
                        this.toastr.error(errorMsg);
                    }
                },
                error: (err) => {
                    let msg = 'Có lỗi xảy ra khi khôi phục thanh toán.';
                    if (err?.error && typeof err.error === 'object' && err.error.message) {
                        msg = err.error.message;
                    } else if (err?.message && (err.message.includes('Http failure response') || err.message.includes('0 Unknown Error'))) {
                        msg = 'Không thể kết nối đến máy chủ khôi phục bản quyền. Vui lòng kiểm tra kết nối mạng hoặc thử lại sau.';
                    }
                    this.toastr.error(msg);
                },
            });
    }

    private async syncUserGroupsFromForum(): Promise<void> {
        const currentUser = this._userService.user || this.user;
        if (!currentUser) {
            return;
        }
        try {
            const server = currentUser.server || 'vn.s3';
            const result = await firstValueFrom(
                this._forumService.getGroups(server).pipe(take(1), timeout(8000)),
            );
            if (
                result &&
                result.success &&
                result.data &&
                Array.isArray(result.data.groups) &&
                result.data.groups.length > 0
            ) {
                this._userService.markGroupsSynced(currentUser);
                const freshGroups = this._userService.extractGroupsFromForumResponse(
                    currentUser,
                    result.data.groups,
                );
                const updatedUser: User = { ...currentUser, groups: freshGroups };
                const updatedToken = AuthUtils._generateJWTToken(updatedUser);
                this._authService.accessToken = updatedToken;
                this._userService.user = updatedUser;
                await this.multiAccountService.setItem('user', updatedUser);
                await this.multiAccountService.setItem('accessToken', updatedToken);
                if (updatedUser.email) {
                    await this.multiAccountService.saveAccount(updatedUser.email, {
                        user: updatedUser,
                        profile: updatedUser,
                        accessToken: updatedToken,
                    });
                }
                await this.multiAccountService.forceSave();
                this._cdr.markForCheck();
            }
        } catch (_) {}
    }

    /**
     * Constructor
     */
    constructor(
        private titleService: Title,
        private _userService: UserService,
        private _authService: AuthService,
        private _forumService: ForumService,
        private _licenseKeyService: LicenseKeyService,
        private toastr: ToastrService,
        private clipboard: Clipboard,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        public dialog: MatDialog,
        private _formBuilder: UntypedFormBuilder,
        private multiAccountService: MultiAccountService,
        private _translocoService: TranslocoService,
        private _cdr: ChangeDetectorRef,
        private _licenseStateService: LicenseStateService,
    ) {
        this.titleService.setTitle(
            `kích hoạt phần mềm | ai.type - công cụ tạo content`,
        );

        this.refreshActiveInfo();
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    /**
     * On init
     */
    ngOnInit(): void {
        // Create the form
        this.activeForm = this._formBuilder.group({
            licensekey1: [''],
            licensekey2: [''],
            licensekey3: [''],
            licensekey4: [''],
            licensekey5: [''],
            licensekey6: [''],
        });

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                this.refreshActiveInfo();
            });

        this.multiAccountService.activeAccount$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this.refreshActiveInfo();
            });

        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this.refreshActiveInfo();
            });

        if (this.multiAccountService.isReady) {
            this.multiAccountService.isReady.then(() => {
                this.refreshActiveInfo();
            });
        }
    }

    private refreshActiveInfo(): void {
        const isMismatch = this.multiAccountService.getItem('token_mismatch');
        if (isMismatch === true || isMismatch === 'true') {
            this.activeInfo = {};
            this._cdr.markForCheck();
            return;
        }

        const activeInfoStr = this.multiAccountService.getItem('active_info');
        if (
            activeInfoStr &&
            activeInfoStr != 'null' &&
            activeInfoStr != 'undefined'
        ) {
            const parsed = AuthUtils._getActiveInfo(activeInfoStr);
            const userObj = parsed?.user;
            
            const activeOwners = [
                userObj?.username,
                userObj?.name,
                userObj?.email,
                userObj?.info?.customerName,
                userObj?.info?.email,
            ].filter((val) => typeof val === 'string' && val.trim().length > 0).map((v: string) => v.trim().toLowerCase());

            const sessionUser = this.multiAccountService.getItem('user');
            const currentIdentifiers = [
                this.user?.name,
                this.user?.email,
                this.multiAccountService.getItem('username'),
                this.multiAccountService.getItem('email'),
                sessionUser?.name,
                sessionUser?.username,
                sessionUser?.email,
                this.multiAccountService.currentAccountId,
            ].filter((val) => typeof val === 'string' && val.trim().length > 0).map((v: string) => v.trim().toLowerCase());

            const hasValidKey = !!(userObj?.licenseKey || userObj?.appToken);
            const isMatch = hasValidKey || activeOwners.length === 0 || currentIdentifiers.length === 0 ||
                currentIdentifiers.some((id) => activeOwners.includes(id));

            if (parsed && parsed.user && !isMatch) {
                this.activeInfo = {};
            } else {
                this.activeInfo = parsed || {};
            }
        } else {
            this.activeInfo = {};
        }
        this._cdr.markForCheck();
    }

    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: message
                ? message
                : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại',
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/tools']);
        });
    }

    openMomoPayment() {
        const verifiedEmail = this.getVerifiedLoggedInEmail();
        if (!verifiedEmail) {
            this.toastr.warning(
                'Vui lòng đăng nhập tài khoản trước khi mua mới hoặc gia hạn bản quyền.',
            );
            return;
        }
        const serverSessionToken = this.getServerSessionToken();
        if (!serverSessionToken) {
            this.toastr.warning(
                'Phiên đăng nhập cũ chưa xác thực OTP trên máy chủ. Vui lòng đăng xuất và đăng nhập lại bằng OTP email trước khi mua hoặc gia hạn.',
            );
            return;
        }

        let formKey = '';
        if (
            this.activeForm &&
            this.activeForm.value &&
            this.activeForm.value['licensekey1']
        ) {
            formKey =
                `${this.activeForm.value['licensekey1']}-${this.activeForm.value['licensekey2']}-${this.activeForm.value['licensekey3']}-${this.activeForm.value['licensekey4']}-${this.activeForm.value['licensekey5']}-${this.activeForm.value['licensekey6']}`.toUpperCase();
        }

        const serverKey = this.user?.server || 'vn.s3';
        const resolvedApiUrl =
            this.config?.settings?.api?.[serverKey] ||
            this.config?.settings?.api?.['vn.s3'] ||
            'https://apiv3.type.vn/v1';

        const dialogRef = this.dialog.open(MomoQrDialog, {
            data: {
                user: { ...this.user, email: verifiedEmail },
                accessToken: this._authService.accessToken,
                serverSessionToken,
                appToken: this.activeInfo?.user?.appToken || '',
                apiUrl: resolvedApiUrl,
                licenseKey:
                    this.activeInfo?.user?.licenseKey ||
                    this.activeInfo?.licenseKey ||
                    (formKey.length > 30 ? formKey : null),
                isActivated: !!(
                    this.activeInfo &&
                    this.activeInfo.user &&
                    !this.isFreeLicense &&
                    !this.isLicenseExpired
                ),
            },
            width: '740px',
            maxWidth: '95vw',
            disableClose: false,
        });

        dialogRef.afterClosed().subscribe((result: any) => {
            if (result === 'restore') {
                this.restoreLicense();
                return;
            }
            if (result && result.status === 'confirmed') {
                const confirmedMonths = Number(result.months);
                const unitPrice = Number(result.pricePerMonth) || DEFAULT_DIRECT_BANK_CONFIG.pricePerMonth;
                const txAmount = Number(result.transaction?.amount || 0);
                if (
                    !Number.isInteger(confirmedMonths) ||
                    !this.allowedPlanMonths.includes(confirmedMonths) ||
                    (txAmount > 0 && txAmount !== confirmedMonths * unitPrice)
                ) {
                    this.toastr.error(
                        'Số tiền và số tháng của giao dịch không khớp gói hợp lệ. Vui lòng liên hệ hỗ trợ để kiểm tra thủ công.',
                    );
                    return;
                }

                this.fireConfetti();

                const generatedKey = result.licenseKey || '...';
                const monthsText = `${confirmedMonths} ${this._translocoService.translate('app.months')}`;

                // Tự động điền key vào form và thông báo
                if (generatedKey && generatedKey.length >= 30) {
                    this.onDigitPaste({
                        clipboardData: { getData: () => generatedKey },
                    });

                    const isAlreadyActivatedAndValid = !!(
                        this.activeInfo &&
                        this.activeInfo.user &&
                        !this.isFreeLicense &&
                        !this.isLicenseExpired
                    );
                    // Tự động Active luôn cho tài khoản
                    setTimeout(() => {
                        this.save(!isAlreadyActivatedAndValid);
                    }, 500);
                }

                let messageHtml = `<div class="mb-4">${this.escapeHtml(this._translocoService.translate('app.payment_success_message'))}</div>`;
                if (result.transaction) {
                    messageHtml += `<div class="bg-gray-100 p-4 rounded-lg mt-4 text-left text-sm space-y-2">
                        <div class="flex justify-between border-b pb-2">
                            <span class="text-gray-500 font-medium">Mã giao dịch:</span>
                            <span class="font-semibold text-gray-800">${this.escapeHtml(result.transaction.transactionId || '---')}</span>
                        </div>
                        <div class="flex justify-between border-b pb-2">
                            <span class="text-gray-500 font-medium">Số tiền:</span>
                            <span class="font-semibold text-gray-800">${txAmount.toLocaleString('vi-VN')} đ</span>
                        </div>
                        <div class="flex justify-between border-b pb-2">
                            <span class="text-gray-500 font-medium">Gói đăng ký:</span>
                            <span class="font-semibold text-gray-800">${this.escapeHtml(monthsText || '---')}</span>
                        </div>
                        <div class="flex flex-col">
                            <span class="text-gray-500 font-medium mb-1">Nội dung thanh toán:</span>
                            <span class="font-semibold text-gray-800 break-all text-xs">${this.escapeHtml(result.transaction.content || '---')}</span>
                        </div>
                    </div>`;
                }

                this._fuseConfirmationService.open({
                    title: this._translocoService.translate(
                        'app.payment_success_title',
                    ),
                    message: messageHtml,
                    icon: {
                        show: true,
                        name: 'heroicons_outline:check-circle',
                        color: 'success',
                    },
                    actions: {
                        confirm: {
                            show: false,
                            label: this._translocoService.translate(
                                'app.close',
                            ),
                            color: 'primary',
                        },
                        cancel: {
                            show: false,
                            label: '',
                        },
                    },
                    dismissible: true,
                });
            }
        });
    }

    fireConfetti() {
        const triggerConfetti = () => {
            const canvas = document.createElement('canvas');
            canvas.style.position = 'fixed';
            canvas.style.top = '0';
            canvas.style.left = '0';
            canvas.style.width = '100vw';
            canvas.style.height = '100vh';
            canvas.style.zIndex = '999999';
            canvas.style.pointerEvents = 'none';
            document.body.appendChild(canvas);

            const myConfetti = (window as any).confetti.create(canvas, {
                resize: true,
            });
            myConfetti({
                particleCount: 150,
                spread: 70,
                origin: { y: 0.6 },
            }).then(() => {
                if (canvas.parentNode) {
                    canvas.parentNode.removeChild(canvas);
                }
            });
        };

        if ((window as any).confetti) {
            triggerConfetti();
        } else {
            const script = document.createElement('script');
            script.src =
                'https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js';
            script.onload = triggerConfetti;
            document.body.appendChild(script);
        }
    }
}

@Component({
    selector: 'momo-qr-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div
                        class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0"
                    >
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'heroicons_outline:qrcode'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Chuyển khoản trực tiếp {{ bankConfig.bankName }}
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button [matDialogClose]="undefined" matTooltip="Đóng" aria-label="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Content Horizontal Layout -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <div class="flex flex-col sm:flex-row gap-6">
                <!-- Left Side: Gói & Thông tin chuyển khoản -->
                <div class="flex flex-col w-full sm:w-1/2 space-y-4">
                    <mat-form-field
                        class="fuse-mat-dense w-full"
                        appearance="outline"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>{{
                            'app.select_duration' | transloco
                        }}</mat-label>
                        <mat-select
                            [(value)]="selectedMonths"
                            [disabled]="isCreatingOrder"
                            (selectionChange)="onPlanChange()"
                        >
                            <mat-option [value]="1">
                                1 {{ 'app.months' | transloco }} ({{
                                    (1 * bankConfig.pricePerMonth).toLocaleString('vi-VN')
                                }}{{ 'app.currency' | transloco }})
                            </mat-option>
                            <mat-option [value]="3">
                                3 {{ 'app.months' | transloco }} ({{
                                    (3 * bankConfig.pricePerMonth).toLocaleString('vi-VN')
                                }}{{ 'app.currency' | transloco }})
                            </mat-option>
                            <mat-option [value]="6">
                                6 {{ 'app.months' | transloco }} ({{
                                    (6 * bankConfig.pricePerMonth).toLocaleString('vi-VN')
                                }}{{ 'app.currency' | transloco }})
                            </mat-option>
                            <mat-option [value]="12">
                                1 {{ 'app.year' | transloco }} ({{
                                    (12 * bankConfig.pricePerMonth).toLocaleString('vi-VN')
                                }}{{ 'app.currency' | transloco }})
                            </mat-option>
                        </mat-select>
                    </mat-form-field>

                    <!-- Thông tin tài khoản ngân hàng trực tiếp -->
                    <div class="rounded-lg border bg-gray-50/80 dark:bg-gray-900/40 p-3.5 space-y-2.5 text-base">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-secondary">Ngân hàng</span>
                            <span class="font-semibold">{{ bankConfig.bankName }}</span>
                        </div>
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-secondary">Chủ tài khoản</span>
                            <span class="font-semibold text-right">{{ bankConfig.accountHolder }}</span>
                        </div>
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-secondary">Số tài khoản</span>
                            <div class="flex items-center gap-1.5">
                                <span class="font-mono font-semibold text-primary">{{ bankConfig.accountNumber }}</span>
                                <button
                                    type="button"
                                    class="inline-flex items-center justify-center p-1 rounded hover:bg-gray-200/70 dark:hover:bg-gray-800 bg-transparent border-0 cursor-pointer"
                                    (click)="copyText(bankConfig.accountNumber, 'Đã sao chép số tài khoản!')"
                                    matTooltip="Sao chép số tài khoản"
                                >
                                    <mat-icon class="icon-size-4 text-secondary" [svgIcon]="'feather:copy'"></mat-icon>
                                </button>
                            </div>
                        </div>
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-secondary">Số tiền</span>
                            <div class="flex items-center gap-1.5">
                                <span class="font-semibold text-red-600 dark:text-red-400">
                                    {{ totalAmount.toLocaleString('vi-VN') }}{{ 'app.currency' | transloco }}
                                </span>
                                <button
                                    type="button"
                                    class="inline-flex items-center justify-center p-1 rounded hover:bg-gray-200/70 dark:hover:bg-gray-800 bg-transparent border-0 cursor-pointer"
                                    (click)="copyText(totalAmount.toString(), 'Đã sao chép số tiền!')"
                                    matTooltip="Sao chép số tiền"
                                >
                                    <mat-icon class="icon-size-4 text-secondary" [svgIcon]="'feather:copy'"></mat-icon>
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- Nội dung chuyển khoản bắt buộc -->
                    <div
                        class="flex flex-col items-center gap-1.5 px-4 py-3.5 border border-dashed border-primary rounded-lg w-full bg-primary/5"
                    >
                        <div class="text-sm font-medium text-red-600 dark:text-red-400 text-center">
                            {{ 'app.payment_code_required' | transloco }}
                        </div>
                        <div class="flex items-center justify-center gap-2">
                            <b class="text-primary text-2xl tracking-wider font-mono">{{ orderCode || 'Đang tạo đơn...' }}</b>
                            <button
                                type="button"
                                class="inline-flex items-center justify-center p-1.5 rounded hover:bg-primary/10 bg-transparent border-0 cursor-pointer"
                                [disabled]="!orderCode"
                                (click)="copyCode()"
                                matTooltip="Sao chép nội dung chuyển khoản"
                            >
                                <mat-icon class="icon-size-4 text-primary" [svgIcon]="'feather:copy'"></mat-icon>
                            </button>
                        </div>
                    </div>

                    @if (!data?.isActivated) {
                        <div class="text-center w-full text-sm">
                            <span class="text-secondary mr-1">Đã thanh toán trước đó?</span>
                            <a
                                class="font-medium text-primary cursor-pointer hover:underline"
                                [matDialogClose]="'restore'"
                            >
                                Khôi phục tài khoản
                            </a>
                        </div>
                    }
                </div>

                <!-- Right Side: Offline VietQR (NAPAS 247) -->
                <div
                    class="flex flex-col items-center justify-center w-full sm:w-1/2 space-y-3"
                >
                    <div class="p-3.5 rounded-xl bg-white border shadow-sm flex flex-col items-center">
                        <div class="text-xs font-semibold tracking-wide text-emerald-700 uppercase mb-2">
                            {{ bankConfig.bankName }} · NAPAS 247
                        </div>
                        @if (vietQrData) {
                            <qrcode
                                [qrdata]="vietQrData"
                                [width]="228"
                                [margin]="1"
                                [errorCorrectionLevel]="'M'"
                                [elementType]="'canvas'"
                            ></qrcode>
                        } @else {
                            <div class="w-[228px] h-[228px] flex items-center justify-center text-xs text-gray-500 text-center px-4">
                                {{ isCreatingOrder ? 'Đang khởi tạo đơn hàng an toàn trên máy chủ...' : 'Chưa thể tạo mã QR thanh toán.' }}
                            </div>
                        }
                        <div class="mt-2 text-xs text-gray-600 font-medium text-center">
                            {{ bankConfig.accountHolder }} · {{ bankConfig.accountNumber }}
                        </div>
                    </div>

                    <div class="text-xs text-secondary text-center leading-relaxed px-2">
                        Mở ứng dụng ngân hàng bất kỳ, quét mã QR trên và giữ nguyên nội dung
                        <strong class="text-primary">{{ orderCode }}</strong>.
                        Hệ thống sẽ tự động kích hoạt ngay khi nhận SMS biến động số dư.
                    </div>

                    <div class="inline-flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                        <span class="relative flex h-2 w-2">
                            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        <span>Đang tự động chờ xác nhận giao dịch...</span>
                    </div>
                </div>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button [matDialogClose]="undefined">Đóng</button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class MomoQrDialog implements OnInit, OnDestroy {
    private pollInterval: any;
    private isPolling: boolean = false;
    private orderRequestSeq: number = 0;
    private readonly allowedPlanMonths: number[] = [1, 3, 6, 12];
    public orderCode: string = '';
    public orderExpectedAmount: number = 0;
    public isCreatingOrder: boolean = false;
    public selectedMonths: number = 1;
    public bankConfig: DirectBankPaymentConfig = { ...DEFAULT_DIRECT_BANK_CONFIG };
    public vietQrData: string = '';

    get totalAmount(): number {
        if (this.orderExpectedAmount > 0) {
            return this.orderExpectedAmount;
        }
        const months = this.allowedPlanMonths.includes(Number(this.selectedMonths))
            ? Number(this.selectedMonths)
            : 1;
        const unit = Math.round(Number(this.bankConfig.pricePerMonth) || DEFAULT_DIRECT_BANK_CONFIG.pricePerMonth);
        return months * unit;
    }

    private get hasValidSession(): boolean {
        const email = String(this.data?.user?.email || '').trim().toLowerCase();
        const token = String(this.data?.accessToken || '').trim();
        const serverSession = String(this.data?.serverSessionToken || '').trim();
        return Boolean(
            email &&
            /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) &&
            token &&
            !AuthUtils.isTokenExpired(token) &&
            /^[a-f0-9]{64}$/i.test(serverSession),
        );
    }

    constructor(
        public dialogRef: MatDialogRef<MomoQrDialog>,
        @Inject(MAT_DIALOG_DATA)
        public data: {
            user: User;
            accessToken?: string;
            serverSessionToken?: string;
            appToken?: string;
            apiUrl: string;
            licenseKey?: string;
            isActivated?: boolean;
        },
        private clipboard: Clipboard,
        private toastr: ToastrService,
        private _cdr: ChangeDetectorRef,
    ) {}

    async onPlanChange(): Promise<void> {
        if (!this.allowedPlanMonths.includes(Number(this.selectedMonths))) {
            this.selectedMonths = 1;
        }
        await this.createServerOrder();
    }

    rebuildQr(): void {
        if (!this.allowedPlanMonths.includes(Number(this.selectedMonths))) {
            this.selectedMonths = 1;
        }
        if (!this.orderCode) {
            this.vietQrData = '';
            return;
        }
        this.vietQrData = buildVietQrPayload({
            bankBin: this.bankConfig.bankBin,
            accountNumber: this.bankConfig.accountNumber,
            amount: this.totalAmount,
            description: this.orderCode,
        });
    }

    async createServerOrder(): Promise<boolean> {
        if (!this.hasValidSession) return false;
        const seq = ++this.orderRequestSeq;
        const requestedMonths = this.allowedPlanMonths.includes(Number(this.selectedMonths))
            ? Number(this.selectedMonths)
            : 1;
        this.isCreatingOrder = true;
        this.orderCode = '';
        this.orderExpectedAmount = 0;
        this.vietQrData = '';
        this._cdr.detectChanges();

        try {
            const response = await fetch(`${this.data.apiUrl}/payment/orders`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-user-session': String(this.data.serverSessionToken || '').trim(),
                },
                body: JSON.stringify({
                    months: requestedMonths,
                    licenseKey: this.data.licenseKey || undefined,
                }),
            });
            if (seq !== this.orderRequestSeq) return false;
            const res = await response.json();
            if (response.status === 401) {
                this.toastr.error(res?.message || 'Phiên đăng nhập OTP đã hết hạn. Vui lòng đăng xuất và đăng nhập lại.');
                if (this.pollInterval) clearInterval(this.pollInterval);
                this.dialogRef.close();
                return false;
            }
            if (!res?.success || !res?.data?.orderCode) {
                this.toastr.error(res?.message || 'Không thể tạo đơn hàng thanh toán trên máy chủ.');
                return false;
            }
            const srvMonths = Number(res.data.months);
            const srvUnit = Math.round(Number(res.data.unitPrice));
            const srvAmount = Math.round(Number(res.data.expectedAmount));
            if (
                !this.allowedPlanMonths.includes(srvMonths) ||
                srvMonths !== requestedMonths ||
                !Number.isInteger(srvAmount) ||
                srvAmount !== srvMonths * srvUnit
            ) {
                this.toastr.error('Thông tin đơn hàng trả về không khớp gói đã chọn.');
                return false;
            }
            this.selectedMonths = srvMonths;
            this.bankConfig = { ...this.bankConfig, pricePerMonth: srvUnit };
            this.orderExpectedAmount = srvAmount;
            this.orderCode = String(res.data.orderCode).trim().toUpperCase();
            this.rebuildQr();
            this._cdr.detectChanges();
            return true;
        } catch (err) {
            if (seq === this.orderRequestSeq) {
                this.toastr.error('Không thể kết nối máy chủ để khởi tạo đơn thanh toán.');
            }
            return false;
        } finally {
            if (seq === this.orderRequestSeq) {
                this.isCreatingOrder = false;
                this._cdr.detectChanges();
            }
        }
    }

    copyCode(): void {
        this.copyText(this.orderCode, 'Đã sao chép nội dung chuyển khoản!');
    }

    copyText(value: string, message: string): void {
        if (!value) return;
        this.clipboard.copy(value);
        this.toastr.success(message);
    }

    private generateOrderCode(_email: string): string {
        // Dùng CSPRNG sinh 10 chữ số (khớp regex backend ^AITYP\d{6,12}$) để chống dò mã đơn
        let codeDigits = '';
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const buf = new Uint32Array(2);
            crypto.getRandomValues(buf);
            const num = (BigInt(buf[0]) * BigInt(4294967296) + BigInt(buf[1])) % BigInt(9000000000) + BigInt(1000000000);
            codeDigits = num.toString();
        } else {
            codeDigits = Math.floor(1000000000 + Math.random() * 9000000000).toString();
        }
        return 'AITYP' + codeDigits;
    }

    async loadBankConfig(): Promise<void> {
        try {
            const response = await fetch(`${this.data.apiUrl}/payment/config?_t=${Date.now()}`, {
                method: 'GET',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/json' },
            });
            const res = await response.json();
            if (res?.success && res.data) {
                const nextPrice = Math.round(Number(res.data.pricePerMonth));
                const nextBin = String(res.data.bankBin || '').replace(/\D/g, '');
                const nextAcc = String(res.data.accountNumber || '').replace(/\s+/g, '');
                this.bankConfig = {
                    bankCode: res.data.bankCode || this.bankConfig.bankCode,
                    bankBin: /^\d{6,10}$/.test(nextBin) ? nextBin : this.bankConfig.bankBin,
                    bankName: res.data.bankName || this.bankConfig.bankName,
                    accountNumber: /^\d{6,24}$/.test(nextAcc) ? nextAcc : this.bankConfig.accountNumber,
                    accountHolder: String(res.data.accountHolder || '').trim() || this.bankConfig.accountHolder,
                    pricePerMonth:
                        Number.isInteger(nextPrice) && nextPrice >= 10000 && nextPrice <= 10000000
                            ? nextPrice
                            : this.bankConfig.pricePerMonth,
                };
                this.rebuildQr();
                this._cdr.detectChanges();
            }
        } catch (_) {}
    }

    async ngOnInit(): Promise<void> {
        if (!this.hasValidSession) {
            this.toastr.warning('Vui lòng đăng nhập lại bằng OTP email trước khi mua hoặc gia hạn bản quyền.');
            this.dialogRef.close();
            return;
        }
        // 1. Nạp cấu hình ngân hàng mới nhất từ máy chủ trước khi tạo đơn
        await this.loadBankConfig();
        // 2. Tạo đơn hàng chốt giá, số tháng và email ngay trên máy chủ
        const created = await this.createServerOrder();
        if (!created) return;
        // 3. Tự động kiểm tra xác nhận giao dịch mỗi 3 giây
        this.checkPayment();
        this.pollInterval = setInterval(() => {
            this.checkPayment();
        }, 3000);
    }

    ngOnDestroy(): void {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
        }
    }

    async checkPayment(): Promise<void> {
        if (this.isPolling || !this.hasValidSession || !this.orderCode || this.isCreatingOrder) return;
        this.isPolling = true;
        try {
            const url = `${this.data.apiUrl}/payment/check?orderCode=${encodeURIComponent(this.orderCode)}`;
            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                'x-user-session': String(this.data.serverSessionToken || '').trim(),
            };
            const response = await fetch(url, {
                method: 'GET',
                headers,
            });
            const resData = await response.json();

            if (response.status === 401) {
                this.toastr.error(resData?.message || 'Phiên đăng nhập OTP đã hết hạn. Vui lòng đăng xuất và đăng nhập lại.');
                if (this.pollInterval) clearInterval(this.pollInterval);
                this.dialogRef.close();
                return;
            }
            if (resData && resData.status === 'amount_mismatch') {
                this.toastr.error(resData.message || 'Số tiền giao dịch không khớp đơn hàng đã chọn. Vui lòng liên hệ quản trị viên đối soát.');
                if (this.pollInterval) clearInterval(this.pollInterval);
                this.dialogRef.close();
                return;
            }

            if (resData && resData.success && resData.licenseKey) {
                const confirmedMonths = Number(resData.months);
                const txAmount = Number(resData.transaction?.amount || 0);
                const unitPrice = Math.round(Number(resData.unitPrice || this.bankConfig.pricePerMonth) || DEFAULT_DIRECT_BANK_CONFIG.pricePerMonth);
                if (
                    !Number.isInteger(confirmedMonths) ||
                    !this.allowedPlanMonths.includes(confirmedMonths) ||
                    txAmount !== confirmedMonths * unitPrice
                ) {
                    this.toastr.error('Giao dịch có số tiền hoặc số tháng không khớp gói hợp lệ. Đã dừng tự kích hoạt để kiểm tra thủ công.');
                    if (this.pollInterval) clearInterval(this.pollInterval);
                    this.dialogRef.close();
                    return;
                }
                this.dialogRef.close({
                    status: 'confirmed',
                    licenseKey: resData.licenseKey,
                    months: confirmedMonths,
                    pricePerMonth: unitPrice,
                    transaction: resData.transaction,
                });
                return;
            }
        } catch (error) {
            console.error('Lỗi khi kiểm tra giao dịch từ backend', error);
        } finally {
            this.isPolling = false;
        }
    }
}
