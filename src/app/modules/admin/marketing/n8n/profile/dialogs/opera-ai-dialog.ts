import {
    Component,
    Inject,
    OnDestroy,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MXHAutoService } from 'app/_services/mxhauto';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';

@Component({
    selector: 'opera-ai-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            [svgIcon]="'feather:cpu'"
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Tương tác Opera AI (Aria) - {{ data.profile }}
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button (click)="onNoClick()" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <!-- Input Area -->
                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Câu hỏi cho Aria AI</mat-label>
                    <input
                        matInput
                        type="text"
                        [(ngModel)]="promptText"
                        (keyup.enter)="askAi()"
                        [disabled]="isLoading"
                        placeholder="Ví dụ: Tóm tắt tin tức mới nhất..."
                    />
                    <button
                        mat-icon-button
                        matSuffix
                        (click)="askAi()"
                        [disabled]="isLoading || !promptText.trim()"
                        class="text-purple-600 hover:text-purple-700"
                    >
                        <mat-icon
                            class="icon-size-4"
                            [svgIcon]="'heroicons_solid:paper-airplane'"
                        ></mat-icon>
                    </button>
                </mat-form-field>

                <!-- Loading state -->
                @if (isLoading) {
                    <div
                        class="flex items-center justify-center p-3 space-x-2 text-purple-600 bg-purple-50 dark:bg-purple-950/20 rounded-lg border border-purple-100 dark:border-purple-900/30"
                    >
                        <mat-icon
                            class="animate-spin icon-size-4"
                            [svgIcon]="'feather:loader'"
                        ></mat-icon>
                        <span class="text-sm font-medium"
                            >Aria AI đang suy nghĩ và phản hồi...</span
                        >
                    </div>
                }

                <!-- Answer Card -->
                @if (lastAnswer) {
                    <div
                        class="bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/50 rounded-xl p-3.5 space-y-2"
                    >
                        <div
                            class="flex items-center justify-between text-xs font-semibold text-purple-700 dark:text-purple-300"
                        >
                            <span>CÂU TRẢ LỜI TỪ ARIA AI:</span>
                        </div>
                        <div
                            class="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed"
                        >
                            {{ lastAnswer }}
                        </div>
                    </div>
                }

                <!-- Suggestions Section -->
                @if (suggestions && suggestions.length > 0) {
                    <div class="space-y-2 pt-1">
                        <span
                            class="text-xs font-medium text-gray-500 uppercase tracking-wider"
                            >💡 Câu hỏi gợi ý tiếp theo:</span
                        >
                        <div class="flex flex-wrap gap-2">
                            @for (
                                sug of suggestions;
                                track sug;
                                let i = $index
                            ) {
                                <button
                                    (click)="clickSuggestion(i, sug)"
                                    [disabled]="isLoading"
                                    class="text-xs font-normal bg-white dark:bg-gray-800 hover:bg-purple-100 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-700 rounded-full px-3 py-1.5 transition flex items-center space-x-1 cursor-pointer"
                                >
                                    <span class="font-normal"
                                        >✨ {{ sug }}</span
                                    >
                                </button>
                            }
                        </div>
                    </div>
                }
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button
                    type="button"
                    mat-button
                    (click)="onNoClick()"
                >
                    Đóng
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    (click)="askAi()"
                    [disabled]="isLoading || !promptText.trim()"
                >
                    <mat-icon
                        class="icon-size-4 !text-white"
                        [svgIcon]="'heroicons_solid:paper-airplane'"
                    ></mat-icon>
                    <span class="ml-2">Gửi câu hỏi</span>
                </button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class OperaAiDialog implements OnInit, OnDestroy {
    promptText: string = '';
    lastAnswer: string = '';
    suggestions: string[] = [];
    isLoading: boolean = false;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        public dialogRef: MatDialogRef<OperaAiDialog>,
        @Inject(MAT_DIALOG_DATA)
        public data: { profile: string; profiles_root?: string },
        private _mxhautoService: MXHAutoService,
        private toastr: ToastrService,
    ) {}

    ngOnInit(): void {}

    askAi() {
        if (!this.promptText.trim() || this.isLoading) return;
        const q = this.promptText.trim();
        this.isLoading = true;
        this.suggestions = [];

        const profilesRoot =
            this.data.profiles_root ||
            localStorage.getItem('opera_profiles_root') ||
            '';

        this._mxhautoService
            .askOperaAi({
                profile: this.data.profile,
                profiles_root: profilesRoot,
                prompt: q,
                timeout_s: 30.0,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    this.isLoading = false;
                    if (res && res.ok !== false) {
                        this.lastAnswer =
                            res.answer || res.response || 'Đã gửi thành công.';
                        this.suggestions = res.suggestions || [];
                        this.promptText = '';
                    } else {
                        this.toastr.error(
                            res?.message ||
                                'Không thể kết nối Opera AI. Vui lòng đảm bảo Opera profile đang chạy và tính năng Aria AI đã đăng nhập.',
                        );
                    }
                },
                error: (err) => {
                    this.isLoading = false;
                    this.toastr.error(
                        'Lỗi khi gửi yêu cầu tới Opera AI. Vui lòng thử lại sau.',
                    );
                },
            });
    }

    clickSuggestion(idx: number, sugText: string) {
        if (this.isLoading) return;
        this.isLoading = true;

        const profilesRoot =
            this.data.profiles_root ||
            localStorage.getItem('opera_profiles_root') ||
            '';

        this._mxhautoService
            .clickAiSuggestion({
                profile: this.data.profile,
                profiles_root: profilesRoot,
                suggestion_index: idx,
                suggestion_text: sugText,
                timeout_s: 30.0,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    this.isLoading = false;
                    if (res && res.ok !== false) {
                        this.lastAnswer =
                            res.answer || res.response || 'Đã nhấp gợi ý.';
                        this.suggestions =
                            res.new_suggestions || res.suggestions || [];
                    } else {
                        this.toastr.error('Lỗi khi click câu hỏi gợi ý');
                    }
                },
                error: () => {
                    this.isLoading = false;
                    this.toastr.error('Lỗi khi gửi yêu cầu tới Opera AI');
                },
            });
    }

    onNoClick(): void {
        this.dialogRef.close();
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
