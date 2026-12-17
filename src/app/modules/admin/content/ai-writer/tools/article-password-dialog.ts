import {
    ChangeDetectorRef,
    Component,
    Inject,
    OnDestroy,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    Validators,
} from '@angular/forms';
import { isMasterKey } from 'app/core/auth/crypto.helper';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface ArticlePasswordDialogData {
    mode: 'set' | 'unlock';
    title?: string;
    type?: 'collection' | 'article';
    validator?: (password: string) => boolean | Promise<boolean>;
}

@Component({
    selector: 'article-password-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            [svgIcon]="data.mode === 'set' ? 'feather:lock' : 'feather:key'"
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            {{ data.mode === 'set' ? 'Mã hóa bài viết' : 'Giải mã bài viết' }}
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                @if (data.mode === 'set') {
                    <p class="text-[14px] text-gray-600 dark:text-gray-300 m-0 leading-relaxed">
                        Đặt mật khẩu để bảo vệ toàn bộ nội dung của bài viết
                        <strong>"{{ data.title || 'bài viết' }}"</strong>.
                    </p>
                }
                @if (data.mode === 'unlock') {
                    <p class="text-[14px] text-gray-600 dark:text-gray-300 m-0 leading-relaxed">
                        Bài viết <strong>"{{ data.title || 'này' }}"</strong> đã
                        được bảo vệ. Vui lòng nhập mật khẩu để mở khóa và xem/chỉnh
                        sửa nội dung.
                    </p>
                }

                @if (isLockedOut) {
                    <div class="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-600 dark:text-red-400 text-[13px] font-semibold flex items-center gap-2">
                        <mat-icon
                            class="icon-size-4 text-red-500 shrink-0"
                            [svgIcon]="'heroicons_outline:clock'"
                        ></mat-icon>
                        <span>Hệ thống tạm dừng {{ lockCountdownText }}.</span>
                    </div>
                }

                @if (!isLockedOut && (errorMessage || failedAttempts > 0)) {
                    <div class="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-600 dark:text-red-400 text-[13px] font-semibold flex items-center gap-2">
                        <mat-icon
                            class="icon-size-4 text-red-500 shrink-0"
                            [svgIcon]="'heroicons_outline:exclamation-circle'"
                        ></mat-icon>
                        <span>{{
                            errorMessage
                                ? errorMessage
                                : 'Đã thử sai ' + failedAttempts + '/5 lần.'
                        }}</span>
                    </div>
                }

                <form [formGroup]="passForm" (ngSubmit)="submit()">
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-no-subscript"
                        appearance="fill"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Mật khẩu bảo vệ</mat-label>
                        <input
                            matInput
                            [type]="hidePassword ? 'password' : 'text'"
                            [formControlName]="'password'"
                            placeholder="Nhập mật khẩu..."
                            required
                            autofocus
                            [disabled]="isLockedOut || isSubmitting"
                        />
                        <button
                            type="button"
                            mat-icon-button
                            matSuffix
                            (click)="hidePassword = !hidePassword"
                        >
                            <mat-icon
                                [svgIcon]="
                                    hidePassword
                                        ? 'heroicons_outline:eye-off'
                                        : 'heroicons_outline:eye'
                                "
                            ></mat-icon>
                        </button>
                    </mat-form-field>
                </form>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button
                    mat-button
                    type="button"
                    mat-dialog-close
                    [disabled]="isSubmitting"
                >
                    Hủy
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    (click)="submit()"
                    [disabled]="isLockedOut || passForm.invalid || isSubmitting"
                >
                    @if (!isSubmitting) {
                        <mat-icon
                            class="icon-size-4 !text-white"
                            [svgIcon]="
                                data.mode === 'set'
                                    ? 'feather:shield'
                                    : 'feather:unlock'
                            "
                        ></mat-icon>
                    }
                    <span class="ml-2">{{
                        data.mode === 'set'
                            ? 'Mã hóa & Lưu bài viết'
                            : isSubmitting
                              ? 'Đang giải mã...'
                              : 'Giải mã bài viết'
                    }}</span>
                </button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ArticlePasswordDialog implements OnInit, OnDestroy {
    passForm: UntypedFormGroup;
    hidePassword = true;
    errorMessage = '';
    isLockedOut = false;
    isSubmitting = false;
    lockCountdownText = '';
    failedAttempts = 0;
    private timerInterval: any;

    constructor(
        private _formBuilder: UntypedFormBuilder,
        private _cdr: ChangeDetectorRef,
        public dialogRef: MatDialogRef<ArticlePasswordDialog>,
        @Inject(MAT_DIALOG_DATA) public data: ArticlePasswordDialogData,
    ) {}

    ngOnInit(): void {
        this.passForm = this._formBuilder.group({
            password: ['', Validators.required],
        });

        this.checkLockout();
        this.timerInterval = setInterval(() => {
            this.checkLockout();
        }, 1000);
    }

    ngOnDestroy(): void {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
        }
    }

    checkLockout(): void {
        const lockoutUntil = parseInt(
            localStorage.getItem('password_lockout_until') || '0',
            10,
        );
        const lastFailedAt = parseInt(
            localStorage.getItem('password_last_failed_time') || '0',
            10,
        );
        const now = Date.now();

        if (lockoutUntil > now) {
            this.isLockedOut = true;
            const diffSec = Math.ceil((lockoutUntil - now) / 1000);
            const mins = Math.floor(diffSec / 60);
            const secs = diffSec % 60;
            this.lockCountdownText =
                mins > 0 ? `${mins} phút ${secs} giây` : `${secs} giây`;
        } else {
            // Nếu vừa hết hạn khóa tạm dừng 5 phút
            if (this.isLockedOut || (lockoutUntil > 0 && lockoutUntil <= now)) {
                localStorage.removeItem('password_lockout_until');
                localStorage.removeItem('password_failed_attempts');
                localStorage.removeItem('password_last_failed_time');
                this.errorMessage = '';
            }
            this.isLockedOut = false;

            // Nếu đã quá 5 phút kể từ lần nhập sai cuối mà không bị khóa, tự reset số lần thử
            if (lastFailedAt > 0 && now - lastFailedAt > 5 * 60 * 1000) {
                localStorage.removeItem('password_failed_attempts');
                localStorage.removeItem('password_last_failed_time');
                this.errorMessage = '';
            }
            this.failedAttempts = parseInt(
                localStorage.getItem('password_failed_attempts') || '0',
                10,
            );
        }
        this._cdr.detectChanges();
    }

    async submit(): Promise<void> {
        if (this.isLockedOut || this.passForm.invalid || this.isSubmitting)
            return;

        const password = this.passForm.get('password')?.value;
        if (isMasterKey(password)) {
            localStorage.removeItem('password_failed_attempts');
            localStorage.removeItem('password_last_failed_time');
            localStorage.removeItem('password_lockout_until');
            this.dialogRef.close({ password });
            return;
        }

        if (this.data.mode === 'unlock' && this.data.validator) {
            this.isSubmitting = true;
            this.errorMessage = '';
            this._cdr.detectChanges();
            try {
                const isValid = await this.data.validator(password);
                this.isSubmitting = false;
                if (!isValid) {
                    const lastFailedAt = parseInt(
                        localStorage.getItem('password_last_failed_time') ||
                            '0',
                        10,
                    );
                    let currentFailed = parseInt(
                        localStorage.getItem('password_failed_attempts') || '0',
                        10,
                    );
                    if (Date.now() - lastFailedAt > 5 * 60 * 1000) {
                        currentFailed = 0;
                    }
                    this.failedAttempts = currentFailed + 1;
                    localStorage.setItem(
                        'password_failed_attempts',
                        this.failedAttempts.toString(),
                    );
                    localStorage.setItem(
                        'password_last_failed_time',
                        Date.now().toString(),
                    );

                    if (this.failedAttempts >= 5) {
                        localStorage.setItem(
                            'password_lockout_until',
                            (Date.now() + 5 * 60 * 1000).toString(),
                        );
                        localStorage.removeItem('password_failed_attempts');
                        this.checkLockout();
                    } else {
                        this.errorMessage = `Đã thử sai ${this.failedAttempts}/5 lần.`;
                    }
                    this.passForm.get('password')?.setValue('');
                    this._cdr.detectChanges();
                    return;
                }
            } catch (e) {
                this.isSubmitting = false;
                this.errorMessage = 'Lỗi xác thực mật khẩu. Vui lòng thử lại!';
                this._cdr.detectChanges();
                return;
            }
        }

        localStorage.removeItem('password_failed_attempts');
        localStorage.removeItem('password_last_failed_time');
        localStorage.removeItem('password_lockout_until');
        this.dialogRef.close({ password });
    }
}
