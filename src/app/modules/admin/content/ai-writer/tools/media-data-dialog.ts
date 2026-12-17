import {
    AfterViewInit,
    ChangeDetectorRef,
    Component,
    HostListener,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { ChatGPTService } from 'app/_services/chatgpt';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { Subject, takeUntil } from 'rxjs';
import { AppConfig } from 'app/core/config/app.config';
import { FuseConfigService } from '@fuse/services/config';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { Router } from '@angular/router';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';

import { BlogService } from 'app/_services/blog';
import { DomainService } from 'app/_services/domain';
import { MatDialogRef } from '@angular/material/dialog';

@Component({
    selector: 'images-data-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full h-full max-h-[90vh]">
        <!-- Header -->
        <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
            <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                    <mat-icon
                        class="icon-size-5 text-primary-600 dark:text-primary-400"
                        [svgIcon]="'feather:image'"
                    ></mat-icon>
                </div>
                <div class="min-w-0">
                    <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                        {{ 'app.your_image_library' | transloco }}
                    </h2>
                </div>
            </div>
            <button
                type="button"
                mat-icon-button
                matTooltip="Đóng"
                (click)="dialogRef.close()"
            >
                <mat-icon [svgIcon]="'feather:x'"></mat-icon>
            </button>
        </div>

        <!-- Body -->
        <div
            class="flex-1 overflow-y-auto p-6 min-h-0 relative"
            cdkScrollable
        >
            <div class="flex flex-wrap w-full">
                @for (img of imageUrls; track img) {
                    <div
                        class="thumb-wrap p-2 box-border relative"
                        [ngStyle]="{
                            flex: '0 0 ' + 100 / gridSize + '%',
                            maxWidth: 100 / gridSize + '%',
                        }"
                    >
                        @if (img.toLowerCase().endsWith('.mp4')) {
                            <video
                                [src]="'file:///' + img"
                                class="thumb w-full object-cover rounded-xl"
                                controls
                                muted
                                loop
                            ></video>
                        } @else {
                            <img
                                [src]="'file:///' + img"
                                loading="lazy"
                                class="thumb w-full object-cover rounded-xl"
                            />
                            <div class="thumb-actions">
                                <a
                                    mat-icon-button
                                    (click)="insert('file:///' + img)"
                                    class="rounded-full icon-size-6 hover:bg-white hover:bg-opacity-50"
                                >
                                    <mat-icon
                                        class="icon-size-4 text-primary-600"
                                        [svgIcon]="'feather:arrow-down'"
                                    ></mat-icon>
                                </a>
                            </div>
                        }
                    </div>
                }
            </div>
        </div>

        <!-- Footer -->
        <div class="flex items-center justify-between gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
            <span class="text-[13px] text-gray-500 dark:text-gray-400">
                {{ imageUrls?.length || 0 }} mục
            </span>
            <button
                type="button"
                mat-button
                (click)="dialogRef.close()"
            >
                Đóng
            </button>
        </div>
    </div>`,
    styleUrls: ['./../../ai-image/ai-image.component.scss'],
    providers: [ChatGPTService, BlogService, DomainService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class MediaDataDialog implements OnInit, OnDestroy, AfterViewInit {
    config: AppConfig;
    user: User;

    imageAIForm: UntypedFormGroup;
    imageUrls: any = [];
    processing: boolean = false;

    cols: number;
    // Cấu hình số cột theo độ rộng màn hình (Breakpoints)
    gridByBreakpoint = {
        xl: 10,
        lg: 8,
        md: 6,
        sm: 3,
        xs: 2,
    };

    gridSize = 6; // Mặc định
    rowHeight = 110; // Mặc định
    containerWidth = 800; // Biến lưu độ rộng container
    rows = [];

    @ViewChild('datatable', { static: false }) datatable: any;

    private unsubscribeLog: () => void;
    private unsubscribeRes: () => void;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * SỰ KIỆN RESIZE: Cần thiết để giao diện phản hồi (Responsive)
     */
    @HostListener('window:resize', ['$event'])
    onResize(event: any) {
        const oldGridSize = this.gridSize;

        // Tính toán lại kích thước lưới
        this.detectGrid();

        // Chỉ "đập đi xây lại" các hàng (rebuildRows) khi số lượng cột THAY ĐỔI
        // Nếu số lượng cột giữ nguyên (chỉ co giãn nhẹ), detectGrid đã tự cập nhật rowHeight rồi.
        if (this.gridSize !== oldGridSize) {
            this.rebuildRows();
        }

        // Cập nhật UI
        this.cd.detectChanges();
    }

    /**
     * TÍNH TOÁN GRID (CỘT & DÒNG)
     * Hàm này chạy 1 lần khi Init và mỗi khi Resize
     */
    detectGrid() {
        const w = window.innerWidth;

        // 1. Tính số cột (Cols) dựa trên Breakpoints
        if (w >= 1280) this.gridSize = this.gridByBreakpoint.xl;
        else if (w >= 1024) this.gridSize = this.gridByBreakpoint.lg;
        else if (w >= 768) this.gridSize = this.gridByBreakpoint.md;
        else if (w >= 480) this.gridSize = this.gridByBreakpoint.sm;
        else this.gridSize = this.gridByBreakpoint.xs;

        // 2. Tính chiều cao dòng (Row Height) để ảnh vuông
        let containerW = w;

        if (
            this.datatable &&
            this.datatable.element &&
            this.datatable.element.clientWidth > 0
        ) {
            // Nếu bảng đã hiện, lấy kích thước thật
            containerW = this.datatable.element.clientWidth;
        } else {
            // Nếu bảng chưa hiện (lúc Init), ước lượng kích thước trừ đi Sidebar & Padding
            // Giả sử sidebar side mode ~280px + padding ~40px
            if (w >= 1024) containerW = w - 320;
            else containerW = w - 32; // Mobile full width trừ padding
        }

        // Tính chiều rộng 1 ô
        const cellWidth = containerW / this.gridSize;

        // Gán chiều cao dòng bằng chiều rộng ô - 2px padding bottom cho thoáng
        this.rowHeight = Math.round(cellWidth) - 2;
    }

    /**
     * Chia danh sách ảnh thành các hàng (rows) cho ngx-datatable
     */
    rebuildRows() {
        this.rows = this.chunkImages(this.imageUrls, this.gridSize);
    }

    chunkImages(list: string[], size: number) {
        const out: any[] = [];
        if (!list) return out;

        for (let i = 0; i < list.length; i += size) {
            const images = list.slice(i, i + size);
            out.push({ images });
        }
        return out;
    }

    insert(img: string) {
        this.dialogRef.close({
            img: img,
        });
    }

    /**
     * Chi tiết lưu trữ
     */
    fetch() {
        this._blogService
            .allFiles({
                username: this.user.name,
                folder: 'thumbnails',
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) this.imageUrls = result.files;
                    this.rebuildRows();
                },
                complete: () => {},
            });
    }

    /**
     * Constructor
     */
    constructor(
        public dialogRef: MatDialogRef<MediaDataDialog>, // Đã có sẵn
        private _userService: UserService,
        private _blogService: BlogService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        private _formBuilder: UntypedFormBuilder,
        private cd: ChangeDetectorRef,
    ) {}

    ngOnInit(): void {
        // Create the form
        this.imageAIForm = this._formBuilder.group({
            chatgpt: [''],
        });

        // Chỉ chạy tính toán khi Dialog đã mở xong hoàn toàn (hết animation)
        this.dialogRef.afterOpened().subscribe(() => {
            this.detectGrid();

            // Kích hoạt giả lập resize sau khi dialog mở để ngx-datatable tự căn chỉnh lại chiều rộng chính xác
            setTimeout(() => {
                window.dispatchEvent(new Event('resize'));
            }, 150);

            // Subscribe to config changes
            this._fuseConfigService.config$
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((config: AppConfig) => {
                    this.config = config;
                });

            // Subscribe to user changes
            this._userService.user$
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((user: User) => {
                    this.user = user;

                    this.fetch();
                });
        });
    }

    ngAfterViewInit() {}

    ngOnDestroy(): void {
        if (this.unsubscribeLog) this.unsubscribeLog();
        if (this.unsubscribeRes) this.unsubscribeRes();

        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    alert(alert?: any) {
        const dialogRef = this._fuseConfirmationService.open({
            title: alert ? alert.title : 'Hoàn tất!',
            message: alert
                ? alert.message
                : 'Chúng tôi thấy rằng bạn đã hoàn tất việc lấy dữ liệu. <span class="font-medium">Hãy tiếp tục với một URL mới luôn nào!</span>',
            icon: {
                show: true,
                name: 'feather:check',
                color: 'success',
            },
            actions: {
                confirm: {
                    show: true,
                    label: alert ? alert.confirm : 'Khởi động lại',
                    color: 'primary',
                },
                cancel: {
                    show: false,
                    label: 'Đóng cửa sổ',
                },
            },
            dismissible: true,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                if (alert.cb) {
                    alert.cb();
                }
            }
        });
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
}
