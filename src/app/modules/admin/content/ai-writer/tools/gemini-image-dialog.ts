import { Component, ChangeDetectionStrategy } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { BlogService } from 'app/_services/blog';

@Component({
    selector: 'gemini-image-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'heroicons_outline:sparkles'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Prompt
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <mat-form-field
                    class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix p-0"
                    [subscriptSizing]="'dynamic'"
                >
                    <textarea
                        class="max-h-80 min-h-40 px-2"
                        [(ngModel)]="string"
                        [placeholder]="'Mô tả điều bạn muốn ở đây.'"
                        type="text"
                        (keyup.enter)="send()"
                        required
                        matInput
                        cdkTextareaAutosize
                    ></textarea>
                </mat-form-field>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>
                    Hủy
                </button>
                <button type="button" mat-flat-button (click)="send()" [color]="'primary'">
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:zap'"></mat-icon>
                    <span class="ml-2">Viết nhanh</span>
                </button>
            </div>
        </div>`,
    providers: [BlogService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class GeminiImageDialog {
    string: String = '';

    constructor(public dialogRef: MatDialogRef<GeminiImageDialog>) {}

    send(): void {
        this.dialogRef.close({
            data: this.string,
        });
    }

    onNoClick(): void {
        this.dialogRef.close();
    }
}
