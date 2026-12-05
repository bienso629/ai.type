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
import { TelegramSupportDialogComponent } from './dialogs/telegram-support-dialog.component';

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

    /**
     * Sign in
     */
    signIn(): void {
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

            this._authService.signIn(this.signInForm.value).subscribe(
                (user) => {
                    if (user) {
                        this.checkAccount(user);
                    } else {
                        // this.multiAccountService.removeItem('accessToken');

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

                await this.checkAccount(user);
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
        try {
            const success = await this.multiAccountService.switchAccount(accountId);
            if (success) {
                const user = this.accounts[index]?.['profile'];
                if (user) {
                    user.server = 'vn.s3';
                    if (this.signInForm?.get('server')) {
                        this.signInForm.get('server').setValue('vn.s3');
                    }
                    this.checkAccount(user, true);
                }
            }
        } catch (err) {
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

        // Xác minh bắt buộc tài khoản thuộc nhóm "nhóm-đã-mua-ai-type" từ máy chủ trước khi cho phép vào ứng dụng
        try {
            const result: any = await firstValueFrom(
                this._forumService.getGroups(server).pipe(take(1), timeout(25000)),
            );
            this._userService.markGroupsSynced(user);
            if (
                result &&
                result.success &&
                result.data &&
                this._userService.hasPurchasedGroupDefinition(result.data.groups)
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

                if (!this._userService.hasPurchasedGroup(finalUser)) {
                    // Cập nhật lại danh sách nhóm đã gỡ khỏi cache tài khoản rồi đăng xuất ngay
                    try {
                        if (finalUser.email) {
                            await this.multiAccountService.saveAccount(finalUser.email, {
                                user: finalUser,
                                profile: finalUser,
                                accessToken: null,
                            });
                            await this.multiAccountService.forceSave();
                        }
                    } catch (_) {}
                    try {
                        await firstValueFrom(this._authService.signOut());
                    } catch (_) {}

                    this._ngZone.run(() => {
                        this.signInForm?.enable();
                        this.alert = {
                            type: 'error',
                            message:
                                'Tài khoản của bạn không còn thuộc nhóm "nhóm-đã-mua-ai-type" nên không thể đăng nhập.',
                        };
                        this.showAlert = true;
                        this._changeDetectorRef.markForCheck();
                    });
                    return;
                }
            } else if (!isSavedAccount || !this._userService.hasPurchasedGroup(user)) {
                try {
                    await firstValueFrom(this._authService.signOut());
                } catch (_) {}
                this._ngZone.run(() => {
                    this.signInForm?.enable();
                    this.alert = {
                        type: 'error',
                        message:
                            'Không thể xác minh quyền nhóm "nhóm-đã-mua-ai-type" từ máy chủ. Vui lòng thử lại.',
                    };
                    this.showAlert = true;
                    this._changeDetectorRef.markForCheck();
                });
                return;
            }
        } catch (_) {
            // Nếu mất mạng khi bấm lại tài khoản đã lưu từng được xác thực trước đó thì tạm cho vào để AppComponent kiểm tra lại khi có mạng
            if (!isSavedAccount || !this._userService.hasPurchasedGroup(user)) {
                try {
                    await firstValueFrom(this._authService.signOut());
                } catch (_) {}
                this._ngZone.run(() => {
                    this.signInForm?.enable();
                    this.alert = {
                        type: 'error',
                        message:
                            'Không thể kết nối máy chủ để xác minh nhóm "nhóm-đã-mua-ai-type". Vui lòng thử lại.',
                    };
                    this.showAlert = true;
                    this._changeDetectorRef.markForCheck();
                });
                return;
            }
        }

        // Đánh dấu xác thực ngay lập tức để Guard và UI thông qua
        const token = AuthUtils._generateJWTToken(finalUser);
        this._authService.authenticated = true;
        this._authService.accessToken = token;
        this._userService.user = finalUser;

        // Đảm bảo lưu xong session xuống DB và localStorage trước khi chuyển trang
        await this.multiAccountService.saveAccount(finalUser.email, { user: finalUser, accessToken: token });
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
            rememberMe: [true],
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
        // throw new Error('Method not implemented.');
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();

        this._unsubscribeAll.complete();
    }
}
