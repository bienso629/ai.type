import {
    Component,
    OnDestroy,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { Subject } from 'rxjs';

@Component({
    selector: 'comment-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:message-square'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Viết ghi chú
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <quill-editor
                    class="w-full comment-editor"
                    [(ngModel)]="comment"
                    theme="snow"
                    format="html"
                    placeholder="Nhận xét của bạn"
                >
                    <div quill-editor-toolbar>
                        <span class="ql-formats inline-flex gap-1 mr-2 mb-1">
                            <select class="ql-header hover:bg-slate-100">
                                <option value="1">Heading</option>
                                <option value="2">Subheading</option>
                                <option selected>Normal</option>
                            </select>
                        </span>
                        <span class="ql-formats inline-flex gap-1 mr-2 mb-1">
                            <button
                                class="ql-bold !border !border-solid !border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                            ></button>
                            <button
                                class="ql-italic !border !border-solid !border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                            ></button>
                            <button
                                class="ql-underline !border !border-solid !border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                            ></button>
                        </span>
                        <span class="ql-formats inline-flex gap-1 mr-2 mb-1">
                            <button
                                class="ql-list !border !border-solid !border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                value="ordered"
                            ></button>
                            <button
                                class="ql-list !border !border-solid !border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                value="bullet"
                            ></button>
                            <select
                                class="ql-align !border !border-solid !border-slate-300 rounded hover:bg-slate-100"
                            >
                                <option label="left" selected></option>
                                <option label="center" value="center"></option>
                                <option label="right" value="right"></option>
                                <option label="justify" value="justify"></option>
                            </select>
                        </span>
                        <span class="ql-formats inline-flex gap-1 mb-1">
                            <button
                                class="ql-blockquote !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Quote"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:message-square'"
                                ></mat-icon>
                            </button>
                            <button
                                class="ql-code-block !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Code"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:code'"
                                ></mat-icon>
                            </button>
                            <button
                                class="ql-link !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Link"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:link'"
                                ></mat-icon>
                            </button>
                            <button
                                class="ql-image !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Image"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:image'"
                                ></mat-icon>
                            </button>
                            <button
                                class="ql-video !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Video"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:film'"
                                ></mat-icon>
                            </button>
                            <button
                                class="ql-clean !border border-solid border-slate-300 rounded flex items-center justify-center hover:bg-slate-100"
                                title="Clear Formatting"
                            >
                                <mat-icon
                                    class="icon-size-4"
                                    [svgIcon]="'feather:delete'"
                                ></mat-icon>
                            </button>
                        </span>
                    </div>
                </quill-editor>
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
                    (click)="save($event)"
                >
                    <mat-icon
                        class="icon-size-4 !text-white"
                        [svgIcon]="'feather:send'"
                    ></mat-icon>
                    <span class="ml-2">Lưu ghi chú</span>
                </button>
            </div>
        </div>`,
    styles: [
        `
            ::ng-deep .comment-editor .ql-container {
                height: auto !important;
                min-height: 120px !important;
                border-bottom-left-radius: 0.75rem !important;
                border-bottom-right-radius: 0.75rem !important;
            }
            ::ng-deep .comment-editor .ql-editor {
                padding: 12px 16px !important;
                min-height: 120px !important;
                height: auto !important;
                max-height: 300px !important;
                overflow-y: auto !important;
            }
            ::ng-deep mat-dialog-container .mat-dialog-container {
                padding-bottom: 16px !important;
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class CommentDialog implements OnInit, OnDestroy {
    comment: string = '';
    /* END TWO OBJECTS */
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(public dialogRef: MatDialogRef<CommentDialog>) {}

    ngOnInit(): void {
        // Create the form
    }

    save(event: MouseEvent): void {
        this.dialogRef.close({
            comment: this.comment,
        });

        event.preventDefault();
    }

    close() {
        this.dialogRef.close();
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
