import {
    Component,
    Inject,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    Validators,
} from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface AddToolDialogData {
    name?: string;
    url?: string;
    icon?: string;
}

@Component({
    selector: 'add-tool-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:plus-circle'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Thêm công cụ mới
                        </h2>
                    </div>
                </div>
                <div class="flex items-center gap-3 shrink-0">
                    <button
                        type="button"
                        mat-icon-button
                        mat-dialog-close
                        matTooltip="Đóng"
                    >
                        <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                    </button>
                </div>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <form [formGroup]="toolForm" (ngSubmit)="submit()" class="flex flex-col gap-4">
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-no-subscript"
                        appearance="fill"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Tên hiển thị</mat-label>
                        <input
                            matInput
                            formControlName="name"
                            placeholder="VD: Facebook, Capcut..."
                            required
                            autofocus
                        />
                    </mat-form-field>

                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-no-subscript"
                        appearance="fill"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Đường dẫn (URL)</mat-label>
                        <input
                            matInput
                            formControlName="url"
                            placeholder="https://..."
                            required
                        />
                    </mat-form-field>

                    <div class="flex flex-col gap-2">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                            Icon tùy chỉnh
                        </span>
                        <div class="flex items-center gap-3">
                            <input
                                #newIconFileInput
                                type="file"
                                class="hidden"
                                accept="image/*"
                                (change)="onIconSelected($event)"
                            />
                            <div
                                class="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center cursor-pointer hover:border-primary-500 transition-colors overflow-hidden relative group shrink-0"
                                (click)="newIconFileInput.click()"
                                matTooltip="Nhấp để thay đổi icon"
                            >
                                @if (iconUrl) {
                                    <img
                                        [src]="iconUrl"
                                        class="w-full h-full object-cover"
                                    />
                                }
                                @if (!iconUrl) {
                                    <mat-icon
                                        class="icon-size-5 text-gray-400 group-hover:text-primary-500 transition-colors"
                                        [svgIcon]="'feather:camera'"
                                    ></mat-icon>
                                }
                                @if (iconUrl) {
                                    <div
                                        class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                                    >
                                        <mat-icon
                                            class="icon-size-4 text-white"
                                            [svgIcon]="'feather:camera'"
                                        ></mat-icon>
                                    </div>
                                }
                            </div>
                            <div class="flex flex-col gap-0.5 min-w-0">
                                <span
                                    class="text-[13px] text-gray-600 dark:text-gray-400 cursor-pointer hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                                    (click)="newIconFileInput.click()"
                                    >Tải icon tùy chỉnh (nhấp vào avatar)</span
                                >
                                @if (iconUrl) {
                                    <button
                                        type="button"
                                        mat-button
                                        color="warn"
                                        class="text-xs !p-0 !min-w-0 h-auto text-left self-start"
                                        (click)="iconUrl = ''"
                                    >
                                        Xóa icon
                                    </button>
                                }
                            </div>
                        </div>
                    </div>
                </form>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button mat-button type="button" mat-dialog-close>Hủy</button>
                <button
                    mat-flat-button
                    [color]="'primary'"
                    type="button"
                    (click)="submit()"
                    [disabled]="toolForm.invalid"
                >
                    <mat-icon
                        class="icon-size-4 !text-white"
                        [svgIcon]="'feather:plus'"
                    ></mat-icon>
                    <span class="ml-2">Thêm vào danh sách</span>
                </button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AddToolDialog implements OnInit {
    toolForm: UntypedFormGroup;
    iconUrl: string = '';

    constructor(
        private _formBuilder: UntypedFormBuilder,
        public dialogRef: MatDialogRef<AddToolDialog>,
        @Inject(MAT_DIALOG_DATA) public data: AddToolDialogData,
    ) {}

    ngOnInit(): void {
        this.toolForm = this._formBuilder.group({
            name: [this.data?.name || '', Validators.required],
            url: [this.data?.url || '', Validators.required],
        });
        if (this.data?.icon) {
            this.iconUrl = this.data.icon;
        }
    }

    onIconSelected(event: any): void {
        const file = event.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (e: any) => {
                this.iconUrl = e.target.result;
            };
            reader.readAsDataURL(file);
        }
    }

    submit(): void {
        if (this.toolForm.invalid) return;
        this.dialogRef.close({
            name: this.toolForm.get('name')?.value,
            url: this.toolForm.get('url')?.value,
            icon: this.iconUrl,
        });
    }
}
