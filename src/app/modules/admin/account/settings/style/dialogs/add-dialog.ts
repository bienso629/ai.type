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
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { UserClientService } from 'app/_services/user';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';
import { MultiAccountService } from 'app/_services/multi-account.service';

@Component({
    selector: 'styles-addmore-dialog',
    providers: [UserClientService],
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:coffee'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            {{ (index < 0 ? 'app.add_style' : 'app.edit_style') | transloco }}
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button mat-dialog-close matTooltip="Đóng">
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
                        <mat-label>{{ 'app.style_name' | transloco }}</mat-label>
                        <input
                            [formControlName]="'name'"
                            [placeholder]="'app.style_name' | transloco"
                            type="text"
                            required
                            matInput
                        />
                    </mat-form-field>

                    <mat-form-field
                        class="w-full field-hidden-subscript fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>{{ 'app.style_avatar' | transloco }}</mat-label>
                        <input
                            [placeholder]="
                                'app.style_avatar_placeholder' | transloco
                            "
                            [formControlName]="'avatar'"
                            matInput
                            [matAutocomplete]="avatar"
                        />
                        <mat-icon
                            class="icon-size-4"
                            matPrefix
                            [svgIcon]="'feather:camera'"
                        ></mat-icon>

                        <mat-autocomplete
                            #avatar="matAutocomplete"
                            (optionSelected)="getAvatar($event.option.value)"
                        >
                            @for (avatar of avatars; track avatar) {
                                <mat-option [value]="avatar" class="py-2 mb-2">
                                    <img class="w-10 h-10 rounded object-cover" src="{{ avatar }}" />
                                </mat-option>
                            }
                        </mat-autocomplete>
                    </mat-form-field>

                    <mat-form-field
                        class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>{{
                            'app.exact_description' | transloco
                        }}</mat-label>
                        <textarea
                            class="max-h-40 min-h-20 px-2"
                            [formControlName]="'desc'"
                            [placeholder]="
                                'app.exact_description_placeholder' | transloco
                            "
                            type="text"
                            required
                            matInput
                            cdkTextareaAutosize
                        ></textarea>
                    </mat-form-field>
                </form>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>
                    Hủy
                </button>
                @if (index < 0) {
                    <button
                        type="button"
                        mat-flat-button
                        (click)="save()"
                        [color]="'primary'"
                    >
                        <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:plus'"></mat-icon>
                        <span class="ml-2">{{ 'app.add_style' | transloco }}</span>
                    </button>
                }
                @if (index > -1) {
                    <button
                        type="button"
                        mat-flat-button
                        (click)="update()"
                        [color]="'primary'"
                    >
                        <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:save'"></mat-icon>
                        <span class="ml-2">{{ 'app.edit_style' | transloco }}</span>
                    </button>
                }
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AddStyleDialog implements OnInit, OnDestroy {
    user: User;
    index: number = -1;
    editForm: UntypedFormGroup;

    avatars = [
        'assets/images/avatars/brian-hughes.jpg',
        'assets/images/avatars/female-01.jpg',
        'assets/images/avatars/male-01.jpg',
        'assets/images/avatars/female-02.jpg',
        'assets/images/avatars/male-02.jpg',
        'assets/images/avatars/female-03.jpg',
        'assets/images/avatars/male-03.jpg',
        'assets/images/avatars/female-04.jpg',
    ];

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    getAvatar(avatar: string) {
        this.editForm.controls['avatar'].setValue(avatar);
    }

    save(): void {
        const cachedStyles: any = this.multiAccountService.getItem('styles');
        const styles: any[] = Array.isArray(cachedStyles) ? [...cachedStyles] : [];

        if (this.editForm.valid) {
            let style = this.editForm.value;

            styles.push(style);

            this._userClientService
                .updateProfile({
                    profile: {
                        styles: styles,
                    },
                    username: this.user.name,
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: async (result) => {
                        if (result && result.success && result.data) {
                            this.multiAccountService.setItem('styles', styles);
                            this.onNoClick(style);

                            this.toastr.success(`Lưu phong cách thành công!`);
                        } else {
                            this.toastr.error(`Không thể lưu phong cách.`);
                        }
                    },
                    error: () => {},
                    complete: () => {},
                });
        } else {
            this.toastr.error('Lưu phong cách thất bại.');
        }
    }

    update() {
        if (!Array.isArray(this.data?.['styles'])) {
            this.data = { ...(this.data || {}), styles: [] };
        }
        this.data['styles'][this.index] = this.editForm.value;

        this._userClientService
            .updateProfile({
                profile: {
                    styles: this.data['styles'],
                },
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success && result.data) {
                        this.multiAccountService.setItem(
                            'styles',
                            this.data['styles'],
                        );
                        this.onNoClick(this.data['styles'][this.index]);
                        this.toastr.success(`Đồng bộ phong cách xong!`);
                    } else {
                        this.toastr.error(`Không thể đồng bô phong cách.`);
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    onNoClick(data?: any): void {
        this.dialogRef.close(data);
    }

    constructor(
        private _formBuilder: UntypedFormBuilder,
        private _userService: UserService,
        private _userClientService: UserClientService,
        public dialogRef: MatDialogRef<AddStyleDialog>,
        @Inject(MAT_DIALOG_DATA) public data: any,
        private toastr: ToastrService,
        private multiAccountService: MultiAccountService,
    ) {
        if (data && data['index'] !== undefined && data['index'] > -1) {
            this.index = data['index'];
        }

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
            });
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    ngOnInit(): void {
        const targetStyle =
            this.data &&
            Array.isArray(this.data['styles']) &&
            this.index > -1 &&
            this.data['styles'][this.index]
                ? this.data['styles'][this.index]
                : null;
        // Create the form
        this.editForm = this._formBuilder.group({
            name: [targetStyle ? targetStyle['name'] : '', Validators.required],
            desc: [targetStyle ? targetStyle['desc'] : '', Validators.required],
            avatar: [
                targetStyle && targetStyle['avatar']
                    ? targetStyle['avatar']
                    : 'assets/images/avatars/brian-hughes.jpg',
                Validators.required,
            ],
        });
    }
}
