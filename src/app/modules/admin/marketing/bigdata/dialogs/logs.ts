import {
    ChangeDetectorRef,
    Component,
    Inject,
    OnInit,
    ViewChild,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ColumnMode, DatatableComponent } from '@swimlane/ngx-datatable';
import { User } from 'app/core/user/user.types';
import { BigDataService } from 'app/_services/bigdata';
import { LogStreamService } from 'app/_services/log-stream.service';
import { ToastrService } from 'ngx-toastr';
import { auditTime, Subject, Subscription, takeUntil } from 'rxjs';

@Component({
    selector: 'bigdata-logs-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:clock'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Xem logs
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button (click)="onNoClick()" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <div class="log-view w-full h-full min-h-100 relative">
                    <ngx-datatable
                        #table
                        id="logsTable"
                        class="border rounded-lg material fullscreen shadow-none"
                        [virtualization]="true"
                        [headerHeight]="50"
                        [columnMode]="ColumnMode.force"
                        [footerHeight]="50"
                        [rowHeight]="50"
                        [scrollbarV]="true"
                        [rows]="logs"
                        [rowIdentity]="rowIdentity"
                    >
                        <ngx-datatable-column
                            name="URL"
                            [sortable]="false"
                            [canAutoResize]="true"
                            [draggable]="false"
                            [resizeable]="false"
                        >
                            <ng-template let-row="row" ngx-datatable-cell-template>
                                <p class="truncate hover:text-clip">
                                    {{ row.url || 'Chưa có link' }}
                                </p>
                            </ng-template>
                        </ngx-datatable-column>

                        <ngx-datatable-column
                            name="Status"
                            [width]="100"
                            [sortable]="false"
                            [canAutoResize]="false"
                            [draggable]="false"
                            [resizeable]="false"
                        >
                            <ng-template let-row="row" ngx-datatable-cell-template>
                                <p class="truncate hover:text-clip">
                                    {{ row.status || 'Chưa xác định' }}
                                </p>
                            </ng-template>
                        </ngx-datatable-column>
                    </ngx-datatable>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button (click)="onNoClick()">
                    Đóng
                </button>
                <button
                    type="button"
                    mat-flat-button
                    (click)="stop()"
                    [color]="'primary'"
                >
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:square'"></mat-icon>
                    <span class="ml-2">Tắt chương trình</span>
                </button>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class BigDataLogsDialog implements OnInit {
    private static readonly MAX_LOGS = 2000;
    rowIdentity = (row: any) =>
        row.id ?? row.url ?? row.ts ?? row.raw ?? Math.random();
    logs: any[] = [];
    user: User;
    jobID: string = '';
    sub?: Subscription;

    private buffer: any[] = [];
    private flushTimer?: any;

    @ViewChild(DatatableComponent) table: DatatableComponent;
    ColumnMode = ColumnMode;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    startStream() {
        this.sub?.unsubscribe();
        this.sub = this.logStream.streamJobLogs().subscribe({
            next: (data) => {
                try {
                    this.buffer.push(JSON.parse(data));
                } catch {
                    this.buffer.push({ raw: data });
                }

                if (!this.flushTimer) {
                    this.flushTimer = setTimeout(() => {
                        this.logs = [...this.logs, ...this.buffer];
                        this.buffer = [];
                        this.flushTimer = undefined;

                        setTimeout(() => {
                            this.table?.recalculate();
                            const bodyEl = (
                                this.table as any
                            )?.element?.querySelector?.(
                                '.datatable-body',
                            ) as HTMLElement;
                            bodyEl && (bodyEl.scrollTop = bodyEl.scrollHeight);
                            this.cd.markForCheck();
                        });
                    }, 100); // gom mỗi 100ms
                }
            },
            error: (e) => console.log(e),
        });
    }

    stop() {
        this._bigdataService
            .stopAllJob({
                username: this.user.name,
                appID: 'fastmailv2.tadu.fastmailv2',
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) {
                        this.toastr.success('Đã dừng tiến trình.');
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    constructor(
        public dialogRef: MatDialogRef<BigDataLogsDialog>,
        private _bigdataService: BigDataService,
        private logStream: LogStreamService,
        private toastr: ToastrService,
        private cd: ChangeDetectorRef,
        @Inject(MAT_DIALOG_DATA) public data: BigDataLogsDialog,
    ) {
        this.user = data['user'];
        this.jobID = localStorage.getItem('dataJobID');
        this.startStream();
    }

    ngOnInit(): void {}

    ngAfterViewInit(): void {
        // Cho chắc: tính lại layout lần đầu
        setTimeout(() => this.table?.recalculate());
    }

    ngOnDestroy(): void {
        this.sub?.unsubscribe();
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    onNoClick(): void {
        this.dialogRef.close();
    }
}
