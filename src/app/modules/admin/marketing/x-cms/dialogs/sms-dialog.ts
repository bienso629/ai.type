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
import { CustomerService } from 'app/_services/customer';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';

@Component({
    selector: 'customer-sms-dialog',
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
                            Gửi tin nhắn tới nhóm khách hàng
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button (click)="onNoClick()" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <form [formGroup]="smsForm">
                    <mat-form-field
                        class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Nội dung tin nhắn</mat-label>
                        <textarea
                            class="max-h-80 min-h-40 px-2"
                            [formControlName]="'content'"
                            [placeholder]="'Soạn nội dung.'"
                            type="text"
                            (keyup.enter)="send()"
                            required
                            matInput
                            cdkTextareaAutosize
                        ></textarea>
                    </mat-form-field>
                </form>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button (click)="onNoClick()">Hủy</button>
                <button type="button" mat-flat-button (click)="send()" [color]="'primary'">
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:send'"></mat-icon>
                    <span class="ml-2">Gửi tin nhắn</span>
                </button>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class SMSDialog implements OnInit {
    smsForm: UntypedFormGroup;
    customers: any = [];
    tokens = [];

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private _formBuilder: UntypedFormBuilder,
        public dialogRef: MatDialogRef<SMSDialog>,
        private _customerService: CustomerService,
        private toastr: ToastrService,
        @Inject(MAT_DIALOG_DATA) public data: SMSDialog,
    ) {
        this.customers = data['selected'];
        this.tokens = this.customers.map((item: any) => item.device_token);
    }

    ngOnInit(): void {
        // Create the form
        this.smsForm = this._formBuilder.group({
            content: ['', Validators.required],
        });
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    send(): void {
        this._customerService
            .notifyMany({
                device_tokens: this.tokens,
                title: 'Thông báo!',
                body: this.smsForm.get('content').value,
                data: { type: 'welcome' },
                username: this.data['user']['name'],
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) {
                        this.onNoClick();
                        this.toastr.success('Đã gửi SMS!');
                    }
                },
                error: (e: any) => {
                    this.toastr.error(`Không thể gửi SMS.`);
                },
                complete: () => {},
            });
    }

    onNoClick(): void {
        this.dialogRef.close();
    }
}
