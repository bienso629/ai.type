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
import { MXHAutoService } from 'app/_services/mxhauto';
import { PERSONA_LIBRARY } from './edit-dialog';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';

@Component({
    selector: 'add-account-dialog',
    template: ` <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
        <!-- Header -->
        <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
            <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                    <mat-icon
                        [svgIcon]="isNewProfile ? 'feather:plus-circle' : 'feather:user-plus'"
                        class="icon-size-5 text-primary-600 dark:text-primary-400"
                    ></mat-icon>
                </div>
                <div class="min-w-0">
                    <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                        {{ isNewProfile ? 'Tạo mới Profile' : 'Thêm mới tài khoản & Nhân cách' }}
                    </h2>
                </div>
            </div>
            <button type="button" mat-icon-button (click)="onNoClick()" matTooltip="Đóng">
                <mat-icon [svgIcon]="'feather:x'"></mat-icon>
            </button>
        </div>

        <!-- Form -->
        <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
            <form [formGroup]="editForm" class="flex flex-col gap-3">
                @if (isNewProfile) {
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Tên Profile*</mat-label>
                        <input
                            [formControlName]="'profileName'"
                            placeholder="Ví dụ: Profile101 hoặc Tên Profile..."
                            type="text"
                            required
                            matInput
                        />
                    </mat-form-field>
                }

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>E-mail*</mat-label>
                    <input
                        [formControlName]="'email'"
                        placeholder="E-mail tài khoản"
                        type="text"
                        required
                        matInput
                    />
                </mat-form-field>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Alias (Tên gợi nhớ)*</mat-label>
                    <input
                        [formControlName]="'alias'"
                        placeholder="Ví dụ: Nick seeding 1..."
                        type="text"
                        required
                        matInput
                    />
                </mat-form-field>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label
                        >Proxy Dân Cư / Private Proxy (Tùy chọn)</mat-label
                    >
                    <input
                        [formControlName]="'proxy'"
                        placeholder="Ví dụ: 103.15.50.1:8080:user:pass hoặc http://user:pass@ip:port"
                        type="text"
                        matInput
                    />
                </mat-form-field>

                <mat-form-field
                    class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Chọn Nhân cách (Persona)</mat-label>
                    <mat-select
                        [formControlName]="'personaId'"
                        (selectionChange)="onPersonaChange($event)"
                    >
                        @for (p of personas; track p) {
                            <mat-option [value]="p.id">
                                <span class="text-base font-semibold">{{
                                    p.role
                                }}</span>
                                @if (p.id !== 99) {
                                    <span class="text-base text-gray-400">
                                        - ({{ p.gender }} | {{ p.style }})</span
                                    >
                                }
                            </mat-option>
                        }
                    </mat-select>
                </mat-form-field>

                @if (isCustomNote) {
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix custom-textarea"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Ghi chú tùy chỉnh</mat-label>
                        <textarea
                            [formControlName]="'note'"
                            placeholder="Nhập ghi chú cá nhân..."
                            matInput
                            rows="3"
                            cdkTextareaAutosize
                        ></textarea>
                    </mat-form-field>
                }
            </form>
        </div>

        <!-- Footer -->
        <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
            <button
                type="button"
                mat-button
                (click)="onNoClick()"
            >
                Hủy
            </button>
            <button type="button" mat-flat-button [color]="'primary'" (click)="save()">
                <mat-icon
                    class="icon-size-4 !text-white"
                    [svgIcon]="'feather:user-plus'"
                ></mat-icon>
                <span class="ml-2">Thêm tài khoản</span>
            </button>
        </div>
    </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AddAccountDialog implements OnInit, OnDestroy {
    editForm: UntypedFormGroup;
    personas = PERSONA_LIBRARY;
    selectedPersona: any;
    isCustomNote = false;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private _formBuilder: UntypedFormBuilder,
        public dialogRef: MatDialogRef<AddAccountDialog>,
        private toastr: ToastrService,
        private _mxhautoService: MXHAutoService,
        @Inject(MAT_DIALOG_DATA) public data: any,
    ) {}

    get isNewProfile(): boolean {
        return !!this.data?.isNewProfile;
    }

    ngOnInit(): void {
        const available = this.personas.filter((p) => p.id !== 99);
        const rand = available[Math.floor(Math.random() * available.length)];
        this.selectedPersona = rand;

        const defaultProfileName = (this.data['item']['profiles'] && this.data['item']['profiles'][0]) || '';

        this.editForm = this._formBuilder.group({
            profileName: [defaultProfileName, this.isNewProfile ? Validators.required : []],
            profiles_root: [
                this.data['item']['profiles_root'],
                Validators.required,
            ],
            platform: [this.data['item']['platform'], Validators.required],
            email: ['', Validators.required],
            alias: ['', Validators.required],
            proxy: [''],
            personaId: [rand.id],
            note: [JSON.stringify(rand), Validators.required],
            profiles: [this.data['item']['profiles'] || [], Validators.required],
            active: [this.data['item']['active'], Validators.required],
        });
    }

    getPersonaSummary(): string {
        if (!this.selectedPersona) return '';
        return `🎭 Vai trò: ${this.selectedPersona.role}\n👤 Giới tính: ${this.selectedPersona.gender} | Độ tuổi: ${this.selectedPersona.age}\n💬 Phong cách: ${this.selectedPersona.style}`;
    }

    onPersonaChange(event: any) {
        const id = event.value;
        if (id === 99) {
            this.isCustomNote = true;
            this.selectedPersona = null;
            this.editForm.patchValue({ note: '' });
        } else {
            this.isCustomNote = false;
            this.selectedPersona = this.personas.find((p) => p.id === id);
            if (this.selectedPersona) {
                this.editForm.patchValue({
                    note: JSON.stringify(this.selectedPersona),
                });
            }
        }
    }

    async save() {
        if (this.editForm.valid) {
            let finalNote = this.editForm.get('note').value;
            if (!this.isCustomNote && this.selectedPersona) {
                finalNote = JSON.stringify(this.selectedPersona);
            }

            const proxyVal = (this.editForm.get('proxy')?.value || '').trim();
            const rootPath = this.editForm.get('profiles_root').value;
            let profiles = this.editForm.get('profiles').value;

            if (this.isNewProfile) {
                let pName = (this.editForm.get('profileName')?.value || '').trim();
                const numMatch = pName.match(/^(?:profile)?0*(\d+)$/i);
                if (numMatch) {
                    pName = `Profile${numMatch[1].padStart(3, '0')}`;
                }
                profiles = [pName];
                this.data['item']['profiles'] = profiles;
                this.data['item']['profile'] = pName;

                // Tạo thư mục profile vật lý trên đĩa
                if (typeof window !== 'undefined' && (window as any).electron?.invoke) {
                    try {
                        await (window as any).electron.invoke('create-profile-dirs', {
                            profilesRoot: rootPath,
                            profiles: [pName],
                        });
                    } catch (err) {}
                }
            }

            if (proxyVal && profiles && profiles.length > 0) {
                this._mxhautoService
                    .setProfileProxy({
                        profiles_root: rootPath,
                        profile: profiles[0],
                        proxy: proxyVal,
                    })
                    .subscribe();
                this.data['item']['proxy'] = proxyVal;
            }

            this._mxhautoService
                .addAccount({
                    profiles_root: rootPath,
                    platform: this.editForm.get('platform').value,
                    email: this.editForm.get('email').value,
                    alias: this.editForm.get('alias').value,
                    note: finalNote,
                    profiles: profiles,
                    active: this.editForm.get('active').value,
                    username: this.data['user']['name'],
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: async (result) => {
                        if (result) {
                            this.data['item']['email'] =
                                this.editForm.get('email').value;
                            this.data['item']['alias'] =
                                this.editForm.get('alias').value;
                            this.data['item']['note'] = finalNote;

                            this.onNoClick();
                            this.toastr.success('Đã thêm mới thành công!');
                        }
                    },
                    error: (e: any) => {
                        this.toastr.error(`Không thể thêm mới.`);
                    },
                });
        }
    }

    onNoClick(): void {
        this.dialogRef.close({
            data: this.data,
        });
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}
