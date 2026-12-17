import {
    Component,
    Inject,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import {
    MAT_DIALOG_DATA,
    MatDialogModule,
    MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MultiAccountService } from 'app/_services/multi-account.service';

@Component({
    selector: 'app-archive-org-dialog',
    imports: [
        FormsModule,
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatIconModule,
        MatTooltipModule,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
        <div
            class="flex flex-col bg-card rounded-xl overflow-hidden w-full min-w-[460px] max-h-[90vh]"
        >
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            [svgIcon]="'heroicons_outline:cloud-upload'"
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Upload lên Archive.org
                        </h2>
                    </div>
                </div>
                <button
                    type="button"
                    mat-icon-button
                    (click)="onCancel()"
                    matTooltip="Đóng"
                >
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Form (Scrollable) -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <p class="text-[13px] text-secondary m-0 leading-relaxed">
                    Để upload trực tiếp lên tài khoản Internet Archive
                    (Archive.org), bạn vui lòng nhập
                    <strong>Access Key</strong> và
                    <strong>Secret Key</strong> lấy từ
                    <a
                        href="https://archive.org/account/s3.php"
                        target="_blank"
                        class="text-primary font-semibold underline"
                        >archive.org/account/s3.php</a
                    >.
                </p>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>S3 Access Key*</mat-label>
                    <input
                        matInput
                        [(ngModel)]="accessKey"
                        placeholder="Nhập S3 Access Key..."
                        required
                    />
                    <mat-icon matSuffix class="icon-size-5 text-gray-400"
                        >key</mat-icon
                    >
                </mat-form-field>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>S3 Secret Key*</mat-label>
                    <input
                        matInput
                        type="password"
                        [(ngModel)]="secretKey"
                        placeholder="Nhập S3 Secret Key..."
                        required
                    />
                    <mat-icon matSuffix class="icon-size-5 text-gray-400"
                        >lock</mat-icon
                    >
                </mat-form-field>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Tiêu đề tác phẩm (Title)*</mat-label>
                    <input
                        matInput
                        [(ngModel)]="title"
                        placeholder="Nhập tiêu đề tác phẩm..."
                        required
                    />
                </mat-form-field>

                <div class="flex gap-4">
                    <mat-form-field
                        class="flex-1 fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Tác giả (Creator)</mat-label>
                        <input
                            matInput
                            [(ngModel)]="creator"
                            placeholder="Tên tác giả..."
                        />
                    </mat-form-field>

                    <mat-form-field
                        class="flex-1 fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Bộ sưu tập (Collection)</mat-label>
                        <input
                            matInput
                            [(ngModel)]="collection"
                            placeholder="Mặc định: opensource_audio"
                        />
                    </mat-form-field>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button
                    type="button"
                    mat-button
                    (click)="onCancel()"
                >
                    Hủy
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    [disabled]="
                        !accessKey?.trim() ||
                        !secretKey?.trim() ||
                        !title?.trim()
                    "
                    (click)="onSubmit()"
                >
                    <mat-icon
                        class="icon-size-4 !text-white"
                        [svgIcon]="'heroicons_outline:cloud-upload'"
                    ></mat-icon>
                    <span class="ml-2">Bắt đầu Upload</span>
                </button>
            </div>
        </div>
    `,
})
export class ArchiveOrgDialogComponent implements OnInit {
    accessKey: string = '';
    secretKey: string = '';
    title: string = '';
    creator: string = '';
    collection: string = 'opensource_audio';

    constructor(
        public dialogRef: MatDialogRef<ArchiveOrgDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public data: any,
        private multiAccountService: MultiAccountService,
    ) {}

    ngOnInit(): void {
        this.title = this.data?.title || 'Giọng đọc AI';
        this.creator = this.data?.username || 'AI.Type User';

        const savedConfig = this.multiAccountService.getItem(
            'archive_org_credentials',
        );
        if (savedConfig) {
            if (savedConfig.accessKey) this.accessKey = savedConfig.accessKey;
            if (savedConfig.secretKey) this.secretKey = savedConfig.secretKey;
            if (savedConfig.collection)
                this.collection = savedConfig.collection;
            if (savedConfig.creator) this.creator = savedConfig.creator;
        }
    }

    onSubmit(): void {
        const credentials = {
            accessKey: this.accessKey.trim(),
            secretKey: this.secretKey.trim(),
            title: this.title.trim(),
            creator: this.creator.trim(),
            collection: this.collection.trim() || 'opensource_audio',
        };

        this.multiAccountService.setItem(
            'archive_org_credentials',
            credentials,
        );
        this.dialogRef.close(credentials);
    }

    onCancel(): void {
        this.dialogRef.close(null);
    }
}
