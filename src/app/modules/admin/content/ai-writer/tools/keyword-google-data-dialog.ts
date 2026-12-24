import {
    Component,
    Inject,
    OnDestroy,
    OnInit,
    ViewChild,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
} from '@angular/core';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    Validators,
} from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSelectionList } from '@angular/material/list';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { BlogService } from 'app/_services/blog';
import { CrawlService } from 'app/_services/crawl';
import { Subject, takeUntil } from 'rxjs';

import * as uuid from 'uuid';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'keyword-google-data-dialog',
    providers: [CrawlService, BlogService],
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:search'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Phát triển nội dung với "{{ data.keyword }}"
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <form [formGroup]="queryForm" class="flex flex-col">
                    <mat-grid-list cols="2" rowHeight="44" gutterSize="12px">
                        <mat-grid-tile>
                            <mat-form-field
                                class="flex w-full fuse-mat-dense fuse-mat-emphasized-affix"
                                [subscriptSizing]="'dynamic'"
                            >
                                <input
                                    [currencyMask]="options"
                                    [formControlName]="'amountCtrl'"
                                    [placeholder]="'trên 20 từ'"
                                    required
                                    matInput
                                />
                                <mat-span matSuffix
                                    >trên
                                    {{ queryForm.get('amountCtrl').value }} từ</mat-span
                                >
                            </mat-form-field>
                        </mat-grid-tile>
                        <mat-grid-tile>
                            <mat-form-field
                                class="flex w-full fuse-mat-dense fuse-mat-emphasized-affix"
                                [subscriptSizing]="'dynamic'"
                            >
                                <input
                                    [formControlName]="'keyword'"
                                    [placeholder]="'Từ khoá'"
                                    (keyup.enter)="keywordGoolge()"
                                    required
                                    matInput
                                />

                                <button
                                    mat-icon-button
                                    type="button"
                                    color="primary"
                                    [disabled]="isLoading"
                                    (click)="keywordGoolge()"
                                    matTooltipPosition="above"
                                    matTooltip="Bắt đầu quét nội dung"
                                    matSuffix
                                >
                                    <mat-icon
                                        class="icon-size-4"
                                        [svgIcon]="'feather:arrow-right'"
                                    ></mat-icon>
                                </button>
                            </mat-form-field>
                        </mat-grid-tile>
                    </mat-grid-list>
                </form>

                @if (isLoading) {
                    <div class="flex flex-col items-center justify-center p-8 gap-3 text-hint">
                        <mat-spinner [diameter]="36"></mat-spinner>
                        <div class="text-[14px] font-medium">{{ loadingStatus }}</div>
                    </div>
                } @else if (blocks.length > 0) {
                    <div class="flex items-center justify-between">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                            Đoạn văn ({{ blocks.length }} đoạn)
                        </span>
                        <mat-checkbox
                            color="primary"
                            labelPosition="before"
                            [checked]="isAllSelected"
                            [indeterminate]="isPartiallySelected"
                            (change)="toggleSelectAll($event.checked)"
                        >
                            <span class="text-[13px] font-medium text-gray-700 dark:text-gray-200">Chọn tất cả</span>
                        </mat-checkbox>
                    </div>
                    <mat-selection-list
                        class="keyword-google-list m-0 p-0 max-h-[50vh] overflow-y-auto"
                        #item
                        (selectionChange)="onSelectionChange()"
                    >
                        @for (item of blocks; track item) {
                            <mat-list-option
                                [disableRipple]="true"
                                class="hover:bg-grey-50 dark:hover:bg-gray-800 mt-2.5 border border-gray-200 dark:border-gray-700 p-3 rounded-lg cursor-pointer leading-relaxed text-base text-gray-800 dark:text-gray-200 font-normal"
                                matTooltipPosition="above"
                                [value]="item"
                                >{{ item }}</mat-list-option
                            >
                        }
                    </mat-selection-list>
                } @else {
                    <div class="p-6 text-center text-hint border border-dashed border-gray-300 dark:border-gray-600 rounded-lg bg-gray-50/70 dark:bg-gray-800/40">
                        <mat-icon class="icon-size-8 text-gray-400 mb-2" [svgIcon]="'feather:inbox'"></mat-icon>
                        <div class="text-[14px]">Chưa tìm thấy nội dung nào. Nhập từ khóa và bấm nút mũi tên để quét.</div>
                    </div>
                }
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-between gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="text-[13px] text-gray-500 dark:text-gray-400 truncate">
                    {{ blocks.length }} đoạn văn tìm thấy
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" mat-button mat-dialog-close>
                        Hủy
                    </button>
                    @if (blocks.length > 0) {
                        <button
                            type="button"
                            mat-flat-button
                            [color]="'primary'"
                            (click)="get()"
                        >
                            <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:check'"></mat-icon>
                            <span class="ml-2">Sử dụng kết quả ({{ selectedCount }})</span>
                        </button>
                    }
                </div>
            </div>
        </div>`,
    changeDetection: ChangeDetectionStrategy.OnPush,
    styles: [`
        ::ng-deep .keyword-google-list .mat-mdc-list-item-title,
        ::ng-deep .keyword-google-list .mdc-list-item__primary-text {
            font-size: 0.975rem !important;
            line-height: 1.65 !important;
            white-space: normal !important;
            display: -webkit-box !important;
            -webkit-box-orient: vertical !important;
        }
    `],
    standalone: false,
})
export class KeywordGoogleDataDialog implements OnInit, OnDestroy {
    user: User;
    code: string =
        'td|body\nlabel|body\nspan|body\nh1|body\nh2|body\nh3|body\nh4|body\nh5|body\np|body\nimg,src+title+alt|body\niframe,src|body\na,href+title|body\nli|body\ni|body\ndd|body\npre|body\nsource,src|html\ntitle|html>head\nmeta,content:name|html>head\nmeta,content:property|html>head';
    blocks: string[] = [];
    api_keys = [];

    settings: any;
    secretKey: any;
    searchAPIKey: any;

    isLoading: boolean = false;
    loadingStatus: string = 'Đang tìm kiếm trên Google...';

    queryForm: UntypedFormGroup;

    @ViewChild('item') item: MatSelectionList;

    options = {
        align: 'left',
        allowNegative: true,
        allowZero: false,
        decimal: ',',
        precision: 0,
        prefix: '',
        suffix: '',
        thousands: '.',
        nullable: false,
    };

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        public dialogRef: MatDialogRef<any>,
        @Inject(MAT_DIALOG_DATA) public data: any,
        private _blogService: BlogService,
        private _formBuilder: UntypedFormBuilder,
        private _userService: UserService,
        private _crawlService: CrawlService,
        private _cd: ChangeDetectorRef,
    ) {
        this.settings = getSettings();
        if (this.settings) {
            this.secretKey = this.settings.secretKey
                ? this.settings.secretKey.split(';')
                : undefined;
            this.searchAPIKey = this.settings.searchAPIKey
                ? this.settings.searchAPIKey.split(';')
                : undefined;
        }
    }

    ngOnInit(): void {
        this.queryForm = this._formBuilder.group({
            keyword: [this.data?.keyword || '', Validators.required],
            amountCtrl: [20, Validators.required],
        });

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                this._cd.markForCheck();
            });

        // Nếu đã có sẵn từ khóa, tự động quét ngay
        if (this.data?.keyword && String(this.data.keyword).trim()) {
            setTimeout(() => {
                this.keywordGoolge();
            }, 100);
        }
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    googleSearch(query: string, index: number, searchType?: string) {
        return this._blogService.googleSearchPromise({
            query: query,
            searchAPIKey: this.searchAPIKey,
            index: index,
            searchType: searchType,
        });
    }

    /**
     * Bóc tách các đoạn văn (p, span, li...) từ chuỗi HTML
     */
    private extractParagraphsFromHtml(html: string, minWords: number): string[] {
        if (!html) return [];
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');

            // Xóa thẻ rác không liên quan nội dung
            const junk = doc.querySelectorAll('script, style, noscript, svg, nav, header, footer, iframe');
            junk.forEach((el) => el.remove());

            const extracted: string[] = [];
            const seen = new Set<string>();

            // Quét các thẻ p, li, blockquote trong main/article hoặc toàn body
            const target = doc.querySelector('article, main, .post-content, .entry-content, .content, #content') || doc.body;
            const nodes = target.querySelectorAll('p, blockquote, li, div[class*="text"], div[class*="content"]');

            nodes.forEach((el) => {
                const text = (el.textContent || '')
                    .replace(/(\r\n|\n|\r)/gm, ' ')
                    .replace(/\s+/g, ' ')
                    .trim();

                if (!text || seen.has(text)) return;

                const words = text.split(/\s+/).filter(Boolean).length;
                if (words >= minWords && words <= 200) {
                    seen.add(text);
                    extracted.push(text);
                }
            });

            return extracted;
        } catch (e) {
            console.error('[KeywordGoogleDataDialog] Lỗi bóc tách HTML:', e);
            return [];
        }
    }

    /**
     * Dùng từ khóa tìm kiếm trên Google rồi cào nội dung các bài viết
     */
    async keywordGoolge() {
        const keyword = (this.queryForm.get('keyword')?.value || '').trim();
        if (!keyword) return;

        this.blocks = [];
        this.isLoading = true;
        this.loadingStatus = `Đang tìm kết quả Google cho "${keyword}"...`;
        this._cd.markForCheck();

        const limit = Number(this.queryForm.get('amountCtrl')?.value) || 20;
        const electron = (window as any).electron;

        try {
            const searchResults = await this.googleSearch(keyword, 0);
            const links: string[] = [];

            if (Array.isArray(searchResults)) {
                searchResults.forEach((item: any) => {
                    const l = item?.link || item?.url;
                    if (l && typeof l === 'string' && /^https?:\/\//i.test(l)) {
                        links.push(l);
                    }
                });
            }

            if (links.length === 0) {
                this.isLoading = false;
                this._cd.markForCheck();
                return;
            }

            const uniqueBlocks: string[] = [];
            const seenBlocks = new Set<string>();
            const topLinks = links.slice(0, 5);

            for (let i = 0; i < topLinks.length; i++) {
                const url = topLinks[i];
                this.loadingStatus = `Đang bóc tách nội dung (${i + 1}/${topLinks.length}): ${new URL(url).hostname}...`;
                this._cd.markForCheck();

                let crawledParas: string[] = [];

                // 1. Nếu ở môi trường Desktop, dùng Electron IPC tải trực tiếp (không bị CORS)
                if (electron && typeof electron.invoke === 'function') {
                    try {
                        const htmlRes = await electron.invoke('ai:fetch-html', url);
                        if (htmlRes && htmlRes.success && htmlRes.html) {
                            crawledParas = this.extractParagraphsFromHtml(htmlRes.html, limit);
                        }
                    } catch (fetchErr) {
                        console.warn('[KeywordGoogleDataDialog] Lỗi fetch-html:', url, fetchErr);
                    }
                }

                // 2. Fallback gọi qua CrawlService storeNode nếu chưa có dữ liệu
                if (crawledParas.length === 0) {
                    try {
                        await new Promise<void>((resolve) => {
                            this._crawlService
                                .storeNode({
                                    url: url,
                                    request: this.code,
                                    type: 'website',
                                    username: this.user?.name || 'admin',
                                })
                                .pipe(takeUntil(this._unsubscribeAll))
                                .subscribe({
                                    next: (res: any) => {
                                        if (res && res.success && res.data) {
                                            const pList = res.data['p'] || [];
                                            pList.forEach((rawText: string) => {
                                                const cleanText = String(rawText || '')
                                                    .replace(/(\r\n|\n|\r)/gm, ' ')
                                                    .replace(/\s+/g, ' ')
                                                    .trim();
                                                const words = cleanText.split(/\s+/).filter(Boolean).length;
                                                if (words >= limit) {
                                                    crawledParas.push(cleanText);
                                                }
                                            });
                                        }
                                        resolve();
                                    },
                                    error: () => resolve(),
                                });
                        });
                    } catch (e) {}
                }

                crawledParas.forEach((p) => {
                    if (!seenBlocks.has(p)) {
                        seenBlocks.add(p);
                        uniqueBlocks.push(p);
                    }
                });

                this.blocks = [...uniqueBlocks];
                this._cd.markForCheck();
            }
        } catch (error) {
            console.error('[KeywordGoogleDataDialog] Lỗi quét nội dung:', error);
        } finally {
            this.isLoading = false;
            this._cd.markForCheck();
        }
    }

    get selectedCount(): number {
        return this.item?.selectedOptions?.selected?.length || 0;
    }

    get isAllSelected(): boolean {
        return this.blocks.length > 0 && this.selectedCount === this.blocks.length;
    }

    get isPartiallySelected(): boolean {
        return this.selectedCount > 0 && this.selectedCount < this.blocks.length;
    }

    onSelectionChange(): void {
        this._cd.markForCheck();
    }

    toggleSelectAll(checked: boolean): void {
        if (!this.item) return;
        if (checked) {
            this.item.selectAll();
        } else {
            this.item.deselectAll();
        }
        this._cd.markForCheck();
    }

    getSelected(): string[][] {
        if (!this.item || !this.blocks.length) return [];
        const selected = this.item.selectedOptions?.selected || [];
        if (selected.length === 0) return [];
        return [
            selected.map(
                (s) => `<p id="source-word-${uuid.v4()}">${s.value}</p>`,
            ),
        ];
    }

    get(): void {
        this.dialogRef.close({
            result: this.getSelected(),
        });
    }
}
