import {
    AfterViewInit,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
    ElementRef,
    ChangeDetectionStrategy,
    NgZone,
    isDevMode,
} from '@angular/core';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    NgForm,
    Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { fuseAnimations } from '@fuse/animations';
import { FuseAlertType } from '@fuse/components/alert';
import { AuthService } from 'app/core/auth/auth.service';
import { firstValueFrom, Subject, take, takeUntil, timeout } from 'rxjs';

import { ForumService } from 'app/_services/forum';
import { UserService } from 'app/core/user/user.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { UserClientService } from 'app/_services/user';
import { User } from 'app/core/user/user.types';
import { MultiAccountService } from 'app/_services/multi-account.service';

import { MatDialog } from '@angular/material/dialog';
import { DeviceUUID } from 'device-uuid';
import { AppUpdateService } from 'app/_services/app-update.service';
import { TelegramSupportDialogComponent } from './dialogs/telegram-support-dialog.component';
import {
    POLICY_CONSENT_VERSION,
    getConsentDeviceLabel,
    recordPolicyAcceptance,
} from 'app/core/auth/policy-consent.util';

@Component({
    selector: 'auth-sign-in',
    templateUrl: './sign-in.component.html',
    styleUrl: './sign-in.component.scss',
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    animations: fuseAnimations,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AuthSignInComponent implements OnInit, OnDestroy, AfterViewInit {
    isDev: boolean = isDevMode();
    captchaStatus: boolean = false;
    captchaCode: string = '';
    captchaInput: string = '';

    foods = [
        { value: 'vn.s3', viewValue: 'Việt Nam - TP.HCM/S3 (ổn định)' },
    ];

    members = [];
    accounts = [];

    @ViewChild('signInNgForm') signInNgForm: NgForm;
    @ViewChild('nativeCaptchaCanvas')
    nativeCaptchaCanvas: ElementRef<HTMLCanvasElement>;

    alert: { type: FuseAlertType; message: string } = {
        type: 'success',
        message: '',
    };
    signInForm: UntypedFormGroup;
    showAlert: boolean = false;
    isGoogleSigningIn: boolean = false;

    // Trạng thái xác thực 2 lớp (Email OTP)
    otpStepActive: boolean = false;
    otpChallengeId: string = '';
    otpMaskedEmail: string = '';
    otpCode: string = '';
    otpExpiresInSec: number = 300;
    otpResendCooldown: number = 0;
    isSendingOtp: boolean = false;
    isVerifyingOtp: boolean = false;
    private _pendingOtpUser: any = null;
    private _pendingOtpLoginMethod: string = 'Email & Mật khẩu';
    private _pendingSavedAccountId: string | null = null;
    private _lastConsentAuditMeta: { consentLogId?: number; recordedOnServer?: boolean; acceptedAt?: string } | null = null;
    private _lastServerSessionToken: string | null = null;
    private _deviceUuid: string = new DeviceUUID().get();
    private _otpCountdownTimer: any = null;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    openTelegramDialog(): void {
        this._matDialog.open(TelegramSupportDialogComponent, {
            autoFocus: false,
            width: '500px',
            maxWidth: '94vw',
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------
    /**
     * Sign out
     */
    signOut(): void {
        this._router.navigate(['/sign-out']);
    }

    get isPolicyAccepted(): boolean {
        return !!this.signInForm?.get('acceptPolicies')?.value;
    }

    get isOtpInputValid(): boolean {
        return /^\d{6}$/.test(String(this.otpCode || '').replace(/\s+/g, ''));
    }

    formatOtpTimer(totalSec: number): string {
        const s = Math.max(0, Math.floor(Number(totalSec) || 0));
        const mins = Math.floor(s / 60);
        const secs = s % 60;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    onOtpInputChange(value: string): void {
        this.otpCode = String(value || '').replace(/\D+/g, '').slice(0, 6);
    }

    private _getDeviceLabel(): string {
        return getConsentDeviceLabel();
    }

    private _resolveConsentSource(loginMethod: string): string {
        const m = String(loginMethod || '').toLowerCase();
        if (m.includes('google')) return 'sign_in_google';
        if (m.includes('đã lưu')) return 'sign_in_saved';
        return 'sign_in_email';
    }

    private _stopOtpCountdown(): void {
        if (this._otpCountdownTimer) {
            clearInterval(this._otpCountdownTimer);
            this._otpCountdownTimer = null;
        }
    }

    private _startOtpCountdown(expiresInSec: number, resendCooldownSec: number): void {
        this._stopOtpCountdown();
        this.otpExpiresInSec = Math.max(0, Number(expiresInSec) || 300);
        this.otpResendCooldown = Math.max(0, Number(resendCooldownSec) || 45);
        this._otpCountdownTimer = setInterval(() => {
            this._ngZone.run(() => {
                if (this.otpExpiresInSec > 0) this.otpExpiresInSec -= 1;
                if (this.otpResendCooldown > 0) this.otpResendCooldown -= 1;
                if (this.otpExpiresInSec <= 0 && this.otpResendCooldown <= 0) {
                    this._stopOtpCountdown();
                }
                this._changeDetectorRef.markForCheck();
            });
        }, 1000);
    }

    private async startEmailOtpChallenge(
        user: any,
        loginMethod: string,
        savedAccountId: string | null = null,
    ): Promise<void> {
        this.isSendingOtp = true;
        this.showAlert = false;
        this._changeDetectorRef.markForCheck();

        try {
            const res = await firstValueFrom(
                this._forumService
                    .sendLoginOtp({
                        uid: user?.id,
                        username: user?.name,
                        email: user?.email,
                        loginMethod,
                        deviceLabel: this._getDeviceLabel(),
                        server: 'vn.s3',
                    })
                    .pipe(take(1), timeout(20000)),
            );

            this._ngZone.run(() => {
                if (res?.success && res?.data?.challengeId) {
                    this._pendingOtpUser = user;
                    this._pendingOtpLoginMethod = loginMethod;
                    this._pendingSavedAccountId = savedAccountId;
                    this.otpChallengeId = res.data.challengeId;
                    this.otpMaskedEmail = res.data.maskedEmail || user?.email || '';
                    this.otpCode = '';
                    this.otpStepActive = true;
                    this._startOtpCountdown(
                        res.data.expiresInSec || 300,
                        res.data.resendCooldownSec || 45,
                    );
                    this.alert = {
                        type: 'success',
                        message: `Đã gửi mã xác thực 6 chữ số tới email ${this.otpMaskedEmail}. Vui lòng kiểm tra hộp thư (kể cả mục Spam).`,
                    };
                    this.showAlert = true;
                } else {
                    if (!this.otpStepActive) {
                        this.signInForm.enable();
                    }
                    this.alert = {
                        type: 'error',
                        message:
                            res?.message ||
                            'Không thể gửi mã xác thực OTP qua email. Vui lòng thử lại.',
                    };
                    this.showAlert = true;
                }
                this._changeDetectorRef.markForCheck();
            });
        } catch (err: any) {
            this._ngZone.run(() => {
                if (!this.otpStepActive) {
                    this.signInForm.enable();
                }
                this.alert = {
                    type: 'error',
                    message:
                        err?.message ||
                        'Hết thời gian chờ gửi mã OTP qua email. Vui lòng thử lại.',
                };
                this.showAlert = true;
                this._changeDetectorRef.markForCheck();
            });
        } finally {
            this._ngZone.run(() => {
                this.isSendingOtp = false;
                this._changeDetectorRef.markForCheck();
            });
        }
    }

    async verifyOtpAndCompleteLogin(): Promise<void> {
        if (this.isVerifyingOtp || this.isSendingOtp || !this.otpStepActive) return;
        const cleanOtp = String(this.otpCode || '').replace(/\D+/g, '');
        if (!/^\d{6}$/.test(cleanOtp)) {
            this.alert = {
                type: 'error',
                message: 'Vui lòng nhập đầy đủ 6 chữ số của mã OTP được gửi về email.',
            };
            this.showAlert = true;
            return;
        }
        if (!this.otpChallengeId || !this._pendingOtpUser) {
            this.alert = {
                type: 'error',
                message: 'Phiên xác thực OTP không hợp lệ. Vui lòng quay lại đăng nhập.',
            };
            this.showAlert = true;
            return;
        }

        this.isVerifyingOtp = true;
        this.showAlert = false;
        this._changeDetectorRef.markForCheck();

        try {
            const appVersion = this._appUpdateService?.currentState?.currentVersion || '';
            const res = await firstValueFrom(
                this._forumService
                    .verifyLoginOtp({
                        challengeId: this.otpChallengeId,
                        otp: cleanOtp,
                        uid: this._pendingOtpUser?.id,
                        email: this._pendingOtpUser?.email,
                        policyAccepted: true,
                        policyVersion: POLICY_CONSENT_VERSION,
                        appVersion,
                        source: this._resolveConsentSource(this._pendingOtpLoginMethod),
                        deviceUuid: this._deviceUuid,
                        deviceLabel: this._getDeviceLabel(),
                        server: 'vn.s3',
                    })
                    .pipe(take(1), timeout(15000)),
            );

            if (res?.success && res?.data?.verified) {
                this._stopOtpCountdown();
                const userToLogin = this._pendingOtpUser;
                const savedAccId = this._pendingSavedAccountId;
                this._lastConsentAuditMeta = {
                    consentLogId: res.data.consentLogId,
                    recordedOnServer: Boolean(res.data.consentLogId),
                    acceptedAt: res.data.consentRecordedAt || res.data.verifiedAt,
                };
                this._lastServerSessionToken = res.data.sessionToken || null;
                if (res.data.email && !userToLogin.email) {
                    userToLogin.email = res.data.email;
                }
                if (savedAccId) {
                    await this.multiAccountService.switchAccount(savedAccId);
                }
                await this.checkAccount(userToLogin, !!savedAccId);
            } else {
                this._ngZone.run(() => {
                    this.alert = {
                        type: 'error',
                        message:
                            res?.message ||
                            'Mã OTP không chính xác hoặc đã hết hạn. Vui lòng thử lại.',
                    };
                    this.showAlert = true;
                    this._changeDetectorRef.markForCheck();
                });
            }
        } catch (err: any) {
            this._ngZone.run(() => {
                this.alert = {
                    type: 'error',
                    message:
                        err?.message ||
                        'Không thể xác thực mã OTP. Vui lòng kiểm tra kết nối mạng và thử lại.',
                };
                this.showAlert = true;
                this._changeDetectorRef.markForCheck();
            });
        } finally {
            this._ngZone.run(() => {
                this.isVerifyingOtp = false;
                this._changeDetectorRef.markForCheck();
            });
        }
    }

    async resendOtpCode(): Promise<void> {
        if (this.otpResendCooldown > 0 || this.isSendingOtp || this.isVerifyingOtp || !this._pendingOtpUser) {
            return;
        }
        await this.startEmailOtpChallenge(
            this._pendingOtpUser,
            this._pendingOtpLoginMethod,
            this._pendingSavedAccountId,
        );
    }

    cancelOtpStep(): void {
        if (this.isVerifyingOtp) return;
        this._stopOtpCountdown();
        this.otpStepActive = false;
        this.otpChallengeId = '';
        this.otpMaskedEmail = '';
        this.otpCode = '';
        this.otpExpiresInSec = 0;
        this.otpResendCooldown = 0;
        this._pendingOtpUser = null;
        this._pendingSavedAccountId = null;
        this.showAlert = false;
        this.signInForm.enable();
        this.generateCaptcha();
        this._changeDetectorRef.markForCheck();
    }

    /**
     * Sign in
     */
    signIn(): void {
        if (this.otpStepActive || this.isSendingOtp) {
            return;
        }
        if (!this.isPolicyAccepted) {
            this.alert = {
                type: 'error',
                message: 'Vui lòng tích chọn xác nhận đồng ý với mọi chính sách của phần mềm trước khi đăng nhập.',
            };
            this.showAlert = true;
            return;
        }

        if (!this.captchaStatus) {
            this.alert = {
                type: 'error',
                message: 'Vui lòng nhập đúng mã Captcha.',
            };
            this.showAlert = true;
            return;
        }

        if (this.signInForm.invalid) {
            this.alert = {
                type: 'error',
                message: 'Thiếu thông tin đăng nhập.',
            };

            this.showAlert = true;
            return;
        } else {
            // Disable the form
            this.signInForm.disable();
            this.showAlert = false;

            this._authService.verifyCredentials(this.signInForm.value).subscribe(
                (user) => {
                    if (user) {
                        void this.startEmailOtpChallenge(user, 'Email & Mật khẩu');
                    } else {
                        // Re-enable the form
                        this.signInForm.enable();

                        this.alert = {
                            type: 'error',
                            message: 'Tài khoản của bạn không đúng.',
                        };

                        this.showAlert = true;
                    }
                },
                (_) => {
                    // Re-enable the form
                    this.signInForm.enable();
                    this.alert = {
                        type: 'error',
                        message: 'Tài khoản của bạn không được chấp nhận.',
                    };

                    this.showAlert = true;
                },
            );
        }
    }

    /**
     * Quick Sign in with Google via type.vn OAuth
     */
    async signInWithGoogle(): Promise<void> {
        if (this.isGoogleSigningIn || this.signInForm?.disabled) {
            return;
        }
        if (!this.isPolicyAccepted) {
            this.alert = {
                type: 'error',
                message: 'Vui lòng tích chọn xác nhận đồng ý với mọi chính sách của phần mềm trước khi đăng nhập.',
            };
            this.showAlert = true;
            return;
        }

        const electronApi = (window as any)?.electron;
        const invokeGoogleLogin =
            electronApi?.typevnGoogleLogin
                ? () => electronApi.typevnGoogleLogin()
                : electronApi?.invoke
                  ? () => electronApi.invoke('typevn-google-login')
                  : null;

        if (!invokeGoogleLogin) {
            this.alert = {
                type: 'error',
                message: 'Tính năng Truy cập nhanh bằng Google chỉ hỗ trợ trên ứng dụng Desktop AI Type.',
            };
            this.showAlert = true;
            return;
        }

        this.isGoogleSigningIn = true;
        this.signInForm.disable();
        this.showAlert = false;
        this._changeDetectorRef.markForCheck();

        try {
            const res: any = await invokeGoogleLogin();

            if (res?.success && res?.user?.uid) {
                const gUser = res.user;
                const rawPic = gUser.picture ? String(gUser.picture).trim() : '';
                const avatar = rawPic
                    ? /^https?:\/\//i.test(rawPic)
                        ? rawPic
                        : `https://type.vn${rawPic.startsWith('/') ? '' : '/'}${rawPic}`
                    : null;

                const user = {
                    id: gUser.uid,
                    name: gUser.username,
                    email: gUser.email || `${gUser.username}@type.vn`,
                    server: 'vn.s3',
                    postcount: gUser.postcount || 0,
                    reputation: gUser.reputation || 0,
                    avatar,
                    status: gUser.status || 'online',
                    groups: [],
                };

                await this.startEmailOtpChallenge(user, 'Đăng nhập nhanh Google');
            } else if (res?.canceled) {
                this._ngZone.run(() => {
                    this.signInForm.enable();
                    this._changeDetectorRef.markForCheck();
                });
            } else {
                this._ngZone.run(() => {
                    this.signInForm.enable();
                    this.alert = {
                        type: 'error',
                        message:
                            res?.error ||
                            'Không thể đăng nhập bằng Google. Vui lòng thử lại.',
                    };
                    this.showAlert = true;
                    this._changeDetectorRef.markForCheck();
                });
            }
        } catch (err: any) {
            this._ngZone.run(() => {
                this.signInForm.enable();
                this.alert = {
                    type: 'error',
                    message:
                        err?.message ||
                        'Đã xảy ra lỗi khi đăng nhập nhanh bằng Google.',
                };
                this.showAlert = true;
                this._changeDetectorRef.markForCheck();
            });
        } finally {
            this._ngZone.run(() => {
                this.isGoogleSigningIn = false;
                this._changeDetectorRef.markForCheck();
            });
        }
    }

    async onSelectAccount(accountId: string, index: number) {
        if (this.otpStepActive || this.isSendingOtp || this.isVerifyingOtp || this.isGoogleSigningIn) {
            return;
        }
        if (!this.isPolicyAccepted) {
            this.alert = {
                type: 'error',
                message: 'Vui lòng tích chọn xác nhận đồng ý với mọi chính sách của phần mềm trước khi đăng nhập.',
            };
            this.showAlert = true;
            this._changeDetectorRef.markForCheck();
            return;
        }
        try {
            const rawProfile = this.accounts[index]?.['profile'];
            if (rawProfile) {
                const user = { ...rawProfile, server: 'vn.s3' };
                if (this.signInForm?.get('server')) {
                    this.signInForm.get('server').setValue('vn.s3');
                }
                this.signInForm.disable();
                await this.startEmailOtpChallenge(user, 'Tài khoản đã lưu', accountId);
            }
        } catch (err) {
            this.signInForm.enable();
            console.error('Lỗi khi chọn tài khoản:', err);
        }
    }

    /**
     * Save
     */
    save(user: User): void {
        this._userClientService
            .updateProfile({
                profile: {},
                username: user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (_) => {},
                error: () => {},
                complete: () => {},
            });
    }

    async checkAccount(user: any, isSavedAccount: boolean = false) {
        const server = 'vn.s3';
        let finalUser = user;

        // Đồng bộ danh sách nhóm tài khoản từ máy chủ (hỗ trợ cả tài khoản Miễn phí lẫn Pro, không chặn đăng nhập)
        try {
            const result: any = await firstValueFrom(
                this._forumService.getGroups(server).pipe(take(1), timeout(8000)),
            );
            this._userService.markGroupsSynced(user);
            if (
                result &&
                result.success &&
                result.data &&
                Array.isArray(result.data.groups) &&
                result.data.groups.length > 0
            ) {
                const purchasedGroup = result.data.groups.find((g: any) =>
                    this._userService.hasPurchasedGroupDefinition([g]),
                );
                if (purchasedGroup?.members) {
                    this.multiAccountService.setItem('members', purchasedGroup.members);
                }

                const freshGroups = this._userService.extractGroupsFromForumResponse(
                    user,
                    result.data.groups,
                );
                finalUser = { ...user, groups: freshGroups };
            }
        } catch (_) {
            // Tiếp tục cho phép đăng nhập chế độ Miễn phí / đồng bộ nền nhóm sau khi vào ứng dụng
        }

        // Đánh dấu xác thực ngay lập tức để Guard và UI thông qua
        const token = AuthUtils._generateJWTToken(finalUser);
        this._authService.authenticated = true;
        this._authService.accessToken = token;
        this._userService.user = finalUser;

        // Ghi nhận xác nhận đồng ý chính sách của tài khoản sau khi đăng nhập thành công
        const consentRecord = recordPolicyAcceptance(finalUser, this._lastConsentAuditMeta || undefined);
        this.multiAccountService.setItem('policy_consent', consentRecord);
        this._lastConsentAuditMeta = null;

        // Đảm bảo lưu xong session xuống DB và localStorage trước khi chuyển trang
        const sessionPayload: any = { user: finalUser, accessToken: token };
        if (this._lastServerSessionToken) {
            this.multiAccountService.setItem('serverSessionToken', this._lastServerSessionToken);
            sessionPayload.serverSessionToken = this._lastServerSessionToken;
            this._lastServerSessionToken = null;
        }
        await this.multiAccountService.saveAccount(finalUser.email, sessionPayload);
        await this.multiAccountService.forceSave();

        // Điều hướng ngay lập tức trong NgZone
        this._ngZone.run(() => {
            const redirectURL =
                this._activatedRoute.snapshot.queryParamMap.get(
                    'redirectURL',
                ) || '/signed-in-redirect';
            this._router.navigateByUrl(redirectURL);
        });
    }

    /**
     * Constructor
     */
    constructor(
        private _activatedRoute: ActivatedRoute,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _authService: AuthService,
        private _formBuilder: UntypedFormBuilder,
        private _forumService: ForumService,
        private _router: Router,
        private multiAccountService: MultiAccountService,
        private _matDialog: MatDialog,
        private _ngZone: NgZone,
        private _changeDetectorRef: ChangeDetectorRef,
        private _appUpdateService: AppUpdateService,
    ) {}

    generateCaptcha(retryCount = 0) {
        const characters =
            'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';
        const charactersLength = characters.length;
        for (let i = 0; i < 6; i++) {
            result += characters.charAt(
                Math.floor(Math.random() * charactersLength),
            );
        }
        this.captchaCode = result;
        this.captchaStatus = null;
        this.captchaInput = '';

        setTimeout(() => {
            let canvas = null;
            if (
                this.nativeCaptchaCanvas &&
                this.nativeCaptchaCanvas.nativeElement
            ) {
                canvas = this.nativeCaptchaCanvas.nativeElement;
            } else {
                canvas = document.getElementById(
                    'nativeCaptchaCanvas',
                ) as HTMLCanvasElement;
            }

            if (canvas) {
                const ctx = canvas.getContext('2d');
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = '#f8f9fa';
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                ctx.strokeStyle = '#2F9688';
                for (let i = 0; i < 15; i++) {
                    ctx.beginPath();
                    ctx.moveTo(
                        Math.random() * canvas.width,
                        Math.random() * canvas.height,
                    );
                    ctx.lineTo(
                        Math.random() * canvas.width,
                        Math.random() * canvas.height,
                    );
                    ctx.stroke();
                }

                ctx.font = '24px Arial';
                ctx.fillStyle = '#222222';
                ctx.fillText(this.captchaCode, 40, 35);
            } else if (retryCount < 5) {
                // Retry if DOM is not ready
                setTimeout(() => this.generateCaptcha(retryCount + 1), 200);
            }
        }, 50);
    }

    validateCaptcha() {
        if (
            this.captchaInput &&
            this.captchaInput.toLowerCase() === this.captchaCode.toLowerCase()
        ) {
            this.captchaStatus = true;
            this.showAlert = false;
        } else {
            this.captchaStatus = false;
        }
    }
    /**
     * On init
     */
    ngOnInit(): void {
        const logoutReason = this._activatedRoute.snapshot.queryParamMap.get('reason');
        if (logoutReason === 'missing_purchased_group') {
            this.alert = {
                type: 'error',
                message:
                    'Tài khoản của bạn không còn thuộc nhóm "nhóm-đã-mua-ai-type" nên đã tự động đăng xuất.',
            };
            this.showAlert = true;
        }

        // Create the form
        this.signInForm = this._formBuilder.group({
            username: ['', [Validators.required, Validators.email]],
            password: ['', Validators.required],
            server: ['vn.s3', Validators.required],
            acceptPolicies: [false, Validators.requiredTrue],
        });

        this.multiAccountService.getAllAccounts().then((accounts) => {
            if (accounts && accounts.length > 0) {
                this.accounts = accounts.map((acc: any) => {
                    if (acc.profile && acc.profile.avatar) {
                        acc.profile.avatar = acc.profile.avatar.replace(
                            /&#x2F;/gi,
                            '/',
                        );
                    }
                    return acc;
                });
                this._changeDetectorRef.markForCheck();
            }
        });
    }

    ngAfterViewInit() {
        setTimeout(() => this.generateCaptcha(), 100);
    }

    ngOnDestroy(): void {
        this._stopOtpCountdown();
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
