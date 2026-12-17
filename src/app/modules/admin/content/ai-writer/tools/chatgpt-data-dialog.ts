import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface DialogChatGPTData {
    question: string;
    answer: string;
}

@Component({
    selector: 'chatgpt-data-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:message-circle'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Hỏi "{{ data.question }}"
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-3 min-h-0">
                <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">Trả lời</span>
                <p class="text-[14px] leading-relaxed text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/40 p-4 rounded-lg m-0 whitespace-pre-wrap">{{ data.answer }}</p>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>
                    Hủy
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    [mat-dialog-close]="data.answer"
                >
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:check'"></mat-icon>
                    <span class="ml-2">Sử dụng câu trả lời này</span>
                </button>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ChatGPTDataDialog {
    constructor(
        public dialogRef: MatDialogRef<ChatGPTDataDialog>,
        @Inject(MAT_DIALOG_DATA) public data: DialogChatGPTData,
    ) {}

    onNoClick(): void {
        this.dialogRef.close();
    }
}
