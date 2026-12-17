import { COMMA, ENTER } from '@angular/cdk/keycodes';
import {
    Component,
    Inject,
    ViewChild,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MatChipInputEvent } from '@angular/material/chips';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSelectionList } from '@angular/material/list';

import * as uuid from 'uuid';

export interface DialogWordData {
    word: string;
    data: any;
}

@Component({
    selector: 'word-data-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:book-open'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Giải nghĩa "{{ data.word }}"
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <div class="flex flex-col gap-2">
                    <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">Đồng nghĩa</span>
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        appearance="fill"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-chip-grid #chipGrid aria-label="Từ đồng nghĩa">
                            @for (fruit of data.data['dn']; track fruit) {
                                <mat-chip-row
                                    matTooltipPosition="above"
                                    matTooltip="Chọn từ này"
                                    (click)="word = fruit"
                                >
                                    {{ fruit }}
                                </mat-chip-row>
                            }

                            <input
                                placeholder="Hoặc tạo từ đồng nghĩa khác của bạn."
                                [matChipInputFor]="chipGrid"
                                [matChipInputSeparatorKeyCodes]="separatorKeysCodes"
                                [matChipInputAddOnBlur]="addOnBlur"
                                (matChipInputTokenEnd)="add($event)"
                            />
                        </mat-chip-grid>
                    </mat-form-field>
                </div>

                @if (data.data['span'].length === 0 && data.data['dd'].length === 0) {
                    <p class="text-[14px] text-secondary m-0">Từ này chưa được giải nghĩa.</p>
                }

                @if (data.data['span'].length > 0) {
                    <div class="flex flex-col gap-1.5">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">Giải nghĩa</span>
                        <mat-selection-list class="m-0 p-0" #span>
                            @for (item of data.data['span']; track item) {
                                <mat-list-option
                                    [disableRipple]="true"
                                    class="hover:bg-grey-50 mt-2 border border-gray-200 dark:border-gray-700 p-2 rounded-lg cursor-pointer"
                                    matTooltipPosition="above"
                                    matTooltip="Chọn kết quả vào Nguồn"
                                    [value]="item"
                                    >{{ item }}</mat-list-option
                                >
                            }
                        </mat-selection-list>
                    </div>
                }

                @if (data.data['dd'].length > 0) {
                    <div class="flex flex-col gap-1.5">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">Ví dụ</span>
                        <mat-selection-list class="m-0 p-0" #dd>
                            @for (item of data.data['dd']; track item) {
                                <mat-list-option
                                    [disableRipple]="true"
                                    class="hover:bg-grey-50 mt-2 border border-gray-200 dark:border-gray-700 p-2 rounded-lg cursor-pointer"
                                    matTooltipPosition="above"
                                    matTooltip="Chọn kết quả vào Nguồn"
                                    [value]="item"
                                    >{{ item }}</mat-list-option
                                >
                            }
                        </mat-selection-list>
                    </div>
                }
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>
                    Hủy
                </button>
                <button type="button" mat-flat-button [color]="'primary'" (click)="get()">
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:check'"></mat-icon>
                    @if (data.data['dn'].length > 0 && word) {
                        <span class="ml-2">Hoán đổi "{{ data.word }}" -> "{{ word }}"</span>
                    }
                    @if (data.data['dn'].length === 0 || !word) {
                        <span class="ml-2">Sử dụng kết quả</span>
                    }
                </button>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class WordDataDialog {
    addOnBlur = true;
    readonly separatorKeysCodes = [ENTER, COMMA] as const;

    @ViewChild('span') span: MatSelectionList;
    @ViewChild('dd') dd: MatSelectionList;

    word: string;

    constructor(
        public dialogRef: MatDialogRef<WordDataDialog>,
        @Inject(MAT_DIALOG_DATA) public data: DialogWordData,
    ) {}

    add(event: MatChipInputEvent): void {
        const value = (event.value || '').trim();

        if (value) {
            this.data.data['dn'].push(value);
        }

        // Clear the input value
        event.chipInput!.clear();
    }

    getSelected() {
        let result = [];

        if (this.span && this.data.data['span'].length > 0) {
            result.push(
                this.span.selectedOptions.selected.map(
                    (s) => `<p id="source-word-${uuid.v4()}">${s.value}</p>`,
                ),
            );
        }

        if (this.dd && this.data.data['dd'].length > 0) {
            result.push(
                this.dd.selectedOptions.selected.map(
                    (s) => `<p id="source-word-${uuid.v4()}">${s.value}</p>`,
                ),
            );
        }

        return result;
    }

    get(): void {
        this.dialogRef.close({
            result: this.getSelected(),
            word: this.word,
        });
    }
}
