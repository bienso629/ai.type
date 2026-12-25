import {
    AfterContentInit,
    AfterViewInit,
    Component,
    Inject,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { FuseMediaWatcherService } from '@fuse/services/media-watcher';
import {
    FuseNavigationService,
    FuseVerticalNavigationComponent,
} from '@fuse/components/navigation';
import { Navigation } from 'app/core/navigation/navigation.types';
import { NavigationService } from 'app/core/navigation/navigation.service';
import { AnimationMode, Direction } from '@ecodev/fab-speed-dial';

import { FuseConfirmationService } from '@fuse/services/confirmation';
import { HelpComponent } from 'app/modules/microsites/help/help.component';
import {
    MAT_DIALOG_DATA,
    MatDialog,
    MatDialogRef,
    MatDialogModule,
} from '@angular/material/dialog';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { ToastrService } from 'ngx-toastr';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ChangeDetectorRef } from '@angular/core';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { AppUpdateService, AppUpdateState } from 'app/_services/app-update.service';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { LicenseStateService } from 'app/core/auth/license-state.service';

import { UserClientService } from 'app/_services/user';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { TranslocoModule } from '@jsverse/transloco';
import { MatTooltipModule } from '@angular/material/tooltip';

import { getSettings, updateUserSettingsCache, saveSettingsPartial } from 'app/_services/user-settings.service';

@Component({
    selector: 'app-bug-report-dialog',
    imports: [
        TranslocoModule,
        MatTooltipModule,
        MatTooltipModule,
        TranslocoModule,
        FormsModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatDialogModule,
        MatIconModule,
    ],
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:mail'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Góp ý báo lỗi
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button mat-dialog-close matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                @if (data.screenshotPath) {
                    <div
                        class="text-[13px] text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 px-3.5 py-2.5 rounded-lg break-all"
                    >
                        Ảnh chụp màn hình đã lưu tại: {{ data.screenshotPath }}. Vui
                        lòng đính kèm file này vào email nếu cần.
                    </div>
                }

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Tiêu đề</mat-label>
                    <input
                        matInput
                        [(ngModel)]="subject"
                        placeholder="Nhập tiêu đề"
                    />
                </mat-form-field>

                <mat-form-field
                    class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Nội dung</mat-label>
                    <textarea
                        class="max-h-60 min-h-24 px-2"
                        matInput
                        [(ngModel)]="content"
                        placeholder="Nhập nội dung báo lỗi..."
                    ></textarea>
                </mat-form-field>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>Hủy</button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    (click)="sendEmail()"
                    [disabled]="isSending"
                >
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:send'"></mat-icon>
                    <span class="ml-2">{{ isSending ? 'Đang gửi...' : 'Gửi Email' }}</span>
                </button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        `
            .custom-textarea .mat-mdc-text-field-wrapper {
                padding-top: 0 !important;
            }
        `,
    ],
})
export class BugReportDialogComponent {
    subject: string = '';
    content: string = '';
    isSending: boolean = false;

    constructor(
        public dialogRef: MatDialogRef<BugReportDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public data: any,
        private toastr: ToastrService,
    ) {}

    async sendEmail() {
        if (!this.subject || !this.content) {
            this.toastr.warning('Vui lòng nhập đầy đủ tiêu đề và nội dung');
            return;
        }

        this.isSending = true;
        let fullContent = this.content;
        if (this.data.user) {
            fullContent += `<br><br>---<br>Người báo cáo: ${this.data.user.name || 'Ẩn danh'} (${this.data.user.email || 'N/A'})`;
        }
        if (this.data.screenshotPath) {
            fullContent += `<br>Ảnh đính kèm: ${this.data.screenshotPath}`;
        }

        const settings = this.data.settings || {};
        const emailConfig = {
            smtpHost: settings.emailConfig_smtpHost || 'smtp.gmail.com',
            smtpPort: parseInt(settings.emailConfig_smtpPort || '587', 10),
            smtpUser: settings.emailConfig_smtpUser || '',
            smtpPass: settings.emailConfig_smtpPass || '',
        };

        if (!emailConfig.smtpUser || !emailConfig.smtpPass) {
            this.toastr.error('Bạn chưa cấu hình SMTP trong phần Cài đặt.');
            this.isSending = false;
            return;
        }

        try {
            if (
                (window as any).electronAPI &&
                (window as any).electronAPI.sendMassEmails
            ) {
                const result = await (window as any).electronAPI.sendMassEmails(
                    {
                        senderName: this.data.user?.name || 'User Báo Lỗi',
                        subject: '[Báo Lỗi] ' + this.subject,
                        htmlContent: fullContent,
                        users: [
                            {
                                email: 'typevn@gmail.com',
                                username: 'Ban Quản Trị',
                            },
                        ],
                        config: emailConfig,
                    },
                );

                if (result && result.success) {
                    this.toastr.success('Gửi báo lỗi thành công!');
                    this.dialogRef.close();
                } else {
                    this.toastr.error(
                        'Lỗi khi gửi báo lỗi: ' + (result?.error || 'Unknown'),
                    );
                }
            } else {
                this.toastr.error(
                    'Môi trường không hỗ trợ gửi email trực tiếp.',
                );
            }
        } catch (error) {
            this.toastr.error('Lỗi kết nối: ' + (error as any).message);
        } finally {
            this.isSending = false;
        }
    }
}

@Component({
    selector: 'thin-layout',
    templateUrl: './thin.component.html',
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ThinLayoutComponent
    implements OnInit, OnDestroy, AfterViewInit, AfterContentInit
{
    fileName: string;
    isRecording: boolean = false;
    appVersion: string = '1.0.0';
    appUpdateState: AppUpdateState | null = null;
    isElectronEnv: boolean = false;
    activeInfo: any = {};
    isPro: boolean = false;
    isLicenseLocked: boolean = false;
    private _recordingStateListener: any;
    private _visibilityListener: any;

    isScreenSmall: boolean;
    navigation: Navigation;

    public spin = true;
    public direction: Direction = 'up';
    public animationMode: AnimationMode = 'fling';

    user: User;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    // -----------------------------------------------------------------------------------------------------
    // @ Accessors
    // -----------------------------------------------------------------------------------------------------

    /**
     * Getter for current year
     */
    get currentYear(): number {
        return new Date().getFullYear();
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    public stopPropagation(event: Event): void {
        // Prevent the click to propagate to document and trigger
        // the FAB to be closed automatically right before we toggle it ourselves
        event.stopPropagation();
    }

    public doAction(event: string): void {
        console.log(event);
    }

    get enableUmodelverse(): boolean {
        const settings = getSettings();
        return settings ? settings.enableUmodelverse === true : false;
    }

    set enableUmodelverse(value: boolean) {
        // [Refactor 2026-11-11] Cap nhat cache RAM roi luu len server (khong ghi local)
        const settings = { ...(getSettings() || {}), enableUmodelverse: value };
        updateUserSettingsCache(settings);
        saveSettingsPartial({ enableUmodelverse: value }, this.user?.name);
    }

    toggleUmodelverse(): void {
        this.enableUmodelverse = !this.enableUmodelverse;
    }

    goToUpgradePro(): void {
        this.router.navigate(['/settings'], { queryParams: { tab: 'active' } });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    startRecording() {
        window.dispatchEvent(new Event('start-recording'));
    }

    /**
     * Toggle navigation
     *
     * @param name
     */
    toggleNavigation(name: string): void {
        // Get the navigation
        const navigation =
            this._fuseNavigationService.getComponent<FuseVerticalNavigationComponent>(
                name,
            );

        if (navigation) {
            // Toggle the opened status
            navigation.toggle();
        }
    }

    /**
     * Mở hướng dẫn
     */
    help() {
        this.dialog.open(HelpComponent, {
            width: '600px',
            maxWidth: '95vw',
            height: '90vh',
        });
    }

    openPopup() {
        if (!this.isPro) {
            this.goToUpgradePro();
            return;
        }
        this.dialog.open(PopupComponent, {
            width: '666px',
            height: '666px',
            backdropClass: 'custom-dialog-backdrop',
            data: { url: 'http://localhost:12345' },
            panelClass: 'custom-dialog',
            disableClose: false,
        });
    }

    readFile = (e: any) => {
        const file: File = e.target.files[0];

        if (file) {
            this.fileName = e.target.files[0].name;
            // console.log('aaa', e.target.files[0]);
            // window.open('/assets/type-lite-macos', null);
        }
    };

    /**
     * Constructor
     */
    constructor(
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        public dialog: MatDialog,
        private _navigationService: NavigationService,
        private _fuseMediaWatcherService: FuseMediaWatcherService,
        private _fuseNavigationService: FuseNavigationService,
        private _changeDetectorRef: ChangeDetectorRef,
        private multiAccountService: MultiAccountService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _licenseStateService: LicenseStateService,
        public appUpdateService: AppUpdateService,
    ) {
        const activeInfo = this.multiAccountService.getItem('active_info');
        if (activeInfo && activeInfo != 'null' && activeInfo != 'undefined') {
            this.activeInfo = AuthUtils._getActiveInfo(activeInfo);
        }
        this.isPro = this._licenseStateService.isPro();
        this.isLicenseLocked = !this.isPro;
    }

    ngAfterViewInit(): void {}

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------
    ngAfterContentInit(): void {}

    /**
     * On init
     */
    ngOnInit(): void {
        if ((window as any).electron && !(window as any).__aiTypeRemoteShim) {
            this.isElectronEnv = true;
            (window as any).electron.getAppVersion().then((v: string) => {
                this.appVersion = v;
                this._changeDetectorRef.markForCheck();
            });
            this.appUpdateService.state$
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((st) => {
                    this.appUpdateState = st;
                    this._changeDetectorRef.markForCheck();
                });
        }

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
            });

        this._recordingStateListener = (event: any) => {
            this.isRecording = event.detail;
            this._changeDetectorRef.detectChanges();
        };
        window.addEventListener(
            'recording-state-changed',
            this._recordingStateListener,
        );

        // Subscribe to navigation data
        this._navigationService.navigation$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((navigation: Navigation) => {
                this.navigation = navigation;
                this._changeDetectorRef.markForCheck();
            });

        // Subscribe to license state (Free / Pro)
        this._licenseStateService.licenseState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this.isPro = !!state.valid;
                this.isLicenseLocked = !state.valid;
                const activeInfo = this.multiAccountService.getItem('active_info');
                if (activeInfo && activeInfo != 'null' && activeInfo != 'undefined') {
                    try {
                        this.activeInfo = AuthUtils._getActiveInfo(activeInfo);
                    } catch (_) {
                        this.activeInfo = {};
                    }
                } else {
                    this.activeInfo = {};
                }
                this._changeDetectorRef.markForCheck();
            });

        // Subscribe to media changes
        this._fuseMediaWatcherService.onMediaChange$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(({ matchingAliases }) => {
                // Giữ giao diện tablet (>= 600px) giống hệt desktop, chỉ thu sidebar trên mobile (< 600px)
                this.isScreenSmall = !matchingAliases.includes('sm');
                this._changeDetectorRef.markForCheck();
            });

        this._visibilityListener = () => {
            if (!document.hidden) {
                setTimeout(() => {
                    window.dispatchEvent(new Event('resize'));
                    this._changeDetectorRef.detectChanges();
                }, 100);
            }
        };
        document.addEventListener('visibilitychange', this._visibilityListener);
        window.addEventListener('pageshow', this._visibilityListener);
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        window.removeEventListener(
            'recording-state-changed',
            this._recordingStateListener,
        );
        if (this._visibilityListener) {
            document.removeEventListener('visibilitychange', this._visibilityListener);
            window.removeEventListener('pageshow', this._visibilityListener);
        }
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
                    label: 'Đi kích hoạt',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Dùng chùa',
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/settings'], {
                queryParams: {
                    tab: 'active',
                },
            });
        });
    }
}

@Component({
    selector: 'app-popup',
    standalone: true,
    template: `<div cdkDrag class="popup-wrapper">
        <iframe [src]="safeUrl" class="iframe-content"></iframe>
    </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        `
            .popup-wrapper {
                width: 100%;
                height: 100%;
                overflow: hidden;
            }

            .iframe-content {
                width: 100%;
                height: 100%;
                border: none;
                overflow: hidden;
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
            }
        `,
    ],
})
export class PopupComponent {
    safeUrl!: SafeResourceUrl;

    constructor(
        @Inject(MAT_DIALOG_DATA) public data: any,
        private sanitizer: DomSanitizer,
    ) {
        this.safeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(data.url);
    }
}
