import {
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
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { LogService } from 'app/_services/link';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';

@Component({
    selector: 'chatgpt-paste-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:link'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            {{ 'app.edit' | transloco }}
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button (click)="onNoClick()" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <form [formGroup]="editForm" class="flex flex-col gap-4">
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>{{ 'app.title' | transloco }}</mat-label>
                        <input
                            [formControlName]="'title'"
                            placeholder="{{
                                'app.what_do_you_want_to_note_for_title' | transloco
                            }}"
                            type="text"
                            required
                            matInput
                        />
                    </mat-form-field>

                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>{{ 'app.link' | transloco }}</mat-label>
                        <input
                            [formControlName]="'link'"
                            placeholder="{{
                                'app.attach_your_link_here' | transloco
                            }}"
                            type="text"
                            required
                            matInput
                        />
                    </mat-form-field>
                </form>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button (click)="onNoClick()">
                    {{ 'app.close_window' | transloco }}
                </button>
                <button type="button" mat-flat-button (click)="save()" [color]="'primary'">
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:check'"></mat-icon>
                    <span class="ml-2">{{ 'app.edit_link' | transloco }}</span>
                </button>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class EditDialog implements OnInit, OnDestroy {
    editForm: UntypedFormGroup;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private _formBuilder: UntypedFormBuilder,
        public dialogRef: MatDialogRef<EditDialog>,
        private toastr: ToastrService,
        private _logService: LogService,
        private translocoService: TranslocoService,
        @Inject(MAT_DIALOG_DATA) public data: EditDialog,
    ) {}

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    ngOnInit(): void {
        // Create the form
        this.editForm = this._formBuilder.group({
            id: [this.data['item']['_id'], Validators.required],
            title: [this.data['item']['title'], Validators.required],
            link: [this.data['item']['link'], Validators.required],
        });
    }

    delete() {}

    save(): void {
        if (this.editForm.valid) {
            this._logService
                .update({
                    _id: this.editForm.get('id').value,
                    link: this.editForm.get('link').value,
                    title: this.editForm.get('title').value,
                    username: this.data['user']['name'],
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: async (result) => {
                        if (result && result.success && result.data) {
                            this.data['item']['title'] =
                                this.editForm.get('title').value;
                            this.data['item']['link'] =
                                this.editForm.get('link').value;

                            this.onNoClick();
                            this.toastr.success(
                                this.translocoService.translate(
                                    'app.update_completed',
                                ),
                            );
                        }
                    },
                    error: (e: any) => {
                        this.toastr.error(
                            this.translocoService.translate('app.cannot_edit'),
                        );
                    },
                    complete: () => {},
                });
        }
    }

    onNoClick(): void {
        this.dialogRef.close({
            data: this.data,
        });
    }
}
