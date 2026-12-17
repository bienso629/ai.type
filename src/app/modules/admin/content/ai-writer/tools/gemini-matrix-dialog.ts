import {
    Component,
    Inject,
    ViewChild,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { BlogService } from 'app/_services/blog';
import { Subject, takeUntil } from 'rxjs';

import { GenaiService } from 'app/genai.service';
import { UserService } from 'app/core/user/user.service';
import { FuseConfigService } from '@fuse/services/config';
import { User } from 'app/core/user/user.types';
import { AppConfig } from 'app/core/config/app.config';
import { WordpressService } from 'app/_services/wordpress';
import { ToastrService } from 'ngx-toastr';

import * as $ from 'jquery';
import { FuseConfirmationService } from '@fuse/services/confirmation/confirmation.service';
import { Router } from '@angular/router';
import { MatSelectionList } from '@angular/material/list';
import { MultiAccountService } from 'app/_services/multi-account.service';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'gemini-matrix-dialog',
    template: `<div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:layers'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Tạo bài viết theo nhiều phong cách
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button mat-dialog-close matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <div class="flex flex-col gap-2">
                    <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                        Chọn phong cách viết của bài
                    </span>

                    <mat-selection-list
                        #stylelist
                        class="max-h-72 p-0 overflow-auto"
                    >
                        @for (style of styles; track style) {
                            <mat-list-option
                                [disableRipple]="false"
                                class="mb-2 last:mb-0 p-3 rounded-lg cursor-pointer bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700"
                                [value]="style"
                            >
                                @if (style['avatar']) {
                                    <div
                                        class="w-12 h-12 m-0 my-auto mr-3 rounded-md"
                                        [ngStyle]="{
                                            'background-image':
                                                'url(' + style['avatar'] + ')',
                                            'background-size': 'cover',
                                            'background-repeat': 'no-repeat',
                                            'background-position': 'center',
                                        }"
                                        matListItemIcon
                                    ></div>
                                }
                                <div>
                                    <p class="font-semibold text-[14px] text-gray-800 dark:text-gray-100 m-0">{{ style.name }}</p>
                                    <p class="text-[13px] text-secondary line-clamp-1 m-0 mt-0.5">
                                        {{ style.desc }}
                                    </p>
                                </div>
                            </mat-list-option>
                        }
                    </mat-selection-list>
                </div>

                <div class="w-full">
                    <mat-form-field
                        class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix p-0"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Bạn muốn viết nội dung như thế nào?</mat-label>
                        <textarea
                            class="max-h-50 min-h-20 px-2"
                            [(ngModel)]="prompt"
                            [placeholder]="'Prompt'"
                            type="text"
                            required
                            matInput
                            cdkTextareaAutosize
                        ></textarea>
                    </mat-form-field>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Domain tham chiếu (option)</mat-label>
                        <mat-icon
                            class="icon-size-4"
                            [svgIcon]="'feather:globe'"
                            matPrefix
                        ></mat-icon>
                        <input [(ngModel)]="cdomain" type="text" matInput />
                    </mat-form-field>

                    <mat-form-field
                        class="w-full fuse-mat-dense fuse-mat-emphasized-affix"
                        [subscriptSizing]="'dynamic'"
                    >
                        <mat-label>Tiêu đề tham chiếu (option)</mat-label>
                        <mat-icon
                            class="icon-size-4"
                            [svgIcon]="'feather:type'"
                            matPrefix
                        ></mat-icon>
                        <input [(ngModel)]="tdomain" type="text" matInput />
                    </mat-form-field>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button mat-dialog-close>
                    Hủy
                </button>
                <button type="button" mat-flat-button (click)="send()" [color]="'primary'">
                    <mat-icon
                        class="icon-size-4 !text-white"
                        svgIcon="feather:edit-3"
                    ></mat-icon>
                    <span class="ml-2">Viết nhanh</span>
                </button>
            </div>
        </div>`,
    providers: [WordpressService, BlogService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class GeminiMatrixDialog {
    user: User;
    config: AppConfig;
    settings: any;
    secretKey: any;
    searchAPIKey: any;

    // ai: any;

    styles: any = [];
    domain: any;
    ccategories: any = {};

    @ViewChild('stylelist') stylelist: MatSelectionList;

    prompt: String = '';
    categories: any;
    cdomain = '';
    tdomain = '';

    publish: boolean = false;
    createThumbnail: boolean = false;
    searchGoogle: boolean = false;

    /* END TWO OBJECTS */
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * Lấy styles
     */
    getStyles() {
        // Lấy phong cách viết
        const styles = this.multiAccountService.getItem('styles') || [];
        this.styles = styles;
        if (styles.length === 0) {
            // khởi chạy đi nào
            this.alert({
                title: 'Thông báo',
                message: `Bạn chưa tạo phong cách viết của mình.`,
                confirm: 'Tạo ngay',
                cb: () => {
                    this._router.navigate([
                        '/settings',
                        { queryParams: { tab: 'style' } },
                    ]);
                },
            });
        }
    }

    // chọn 1 category tương ứng với domain
    getCategories(e: any): void {
        if (!this.domain || this.domain['domain'] === '') return;

        this._wordpressService
            .categories({
                domain: this.domain['domain'],
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) {
                        // Xử lý category
                        let categories = [];

                        result.map((category: any) => {
                            categories.push(category.name);
                            this.ccategories[`${category.name}`] = category.id;
                        });

                        this.categories = categories;
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    createTag(name: string) {
        return this._wordpressService.createTagPromise({
            name: name,
            domain: this.domain['domain'],
            username: this.domain['username'],
            apppass: this.domain['password'],
        });
    }

    googleSearch(query: string, index: number, searchType?: string) {
        return this._blogService.googleSearchPromise({
            query: query,
            searchAPIKey: this.searchAPIKey,
            index: index,
            searchType: searchType,
        });
    }

    share(post: any): void {
        this._wordpressService
            .create_post(post)
            .pipe()
            .subscribe({
                next: async (result) => {
                    if (
                        result &&
                        result.success &&
                        result.data &&
                        result.data.id
                    ) {
                        // cập nhật trạng thái facepost đã làm xong
                        this.toastr.success(
                            `Đăng bài ID POST ${result.data.id}!`,
                        );

                        this.dialogRef.close();
                    } else {
                        this.toastr.warning('Đăng bài thất bại.');
                    }
                },
                error: () => {},
                complete: () => {},
            });
    }

    send(): void {
        this.stylelist.selectedOptions.selected.map((style) => {
            let index = 0;

            this.data['selectedItems'].forEach(async (text: string) => {
                // if (this.secretKey) {
                //     let geminiKey = this.secretKey[index % this.secretKey.length];
                //     index++;
                //     this.ai = new GoogleGenAI({ apiKey: geminiKey }); // ok rooi
                // }

                const title = $(text).text();

                const prompt = `${this.prompt}. Bài viết dựa trên chủ đề "${title}" và những hình ảnh đính kèm.
                        Chỉ lấy kết quả bài viết blog thôi, trả kết quả về định dạng JSON với key đầu tiên là title có value đúng định dạng viết hoa đầu câu và chứa một từ khoá chính.
                        Key thứ hai là content với value là nội dung của blog trả về dạng HTML, đoạn văn đầu tiên chứa một từ khoá chính, không gắn link vào bài viết.
                        Key thứ ba là long_keywords với value là liệt kê các từ khoá chính trong blog theo dạng array, các khoá chính phải trên 3 từ trở lên.
                        Key thứ tư là products với value là liệt kê các sản phẩm có trong blog dưới dạng array.
                        Key thứ năm là categories với value là một trong các danh mục mà nội dung blog phù hợp nhất trong mảng ${this.categories}, value dưới dạng array.
                        Key thứ sáu là short_keywords với value là liệt kê các từ khoá chính trong blog theo dạng array, các khoá chính phải dưới 3 từ trở xuống.
                        Key thứ bảy là description với value là bản tóm tắt ngắn gọn của blog, value dưới 160 từ chứa một khoá chính.
                        Key thứ tám là image_prompt với value là gợi ý tạo hình ảnh từ nội dung blog.
                        Lưu ý: Blog mang phong cách của ${style.value.name} (mô tả phong cách ${style.value.desc}), trong key thứ hai content phải có ít nhất 1 thẻ h2 để làm SEO, một link bất kỳ gắn tới website ${this.domain['domain']} với title là ${this.domain['name']} để làm link tham khảo.
                        Tôi muốn bạn trả về dữ liệu dưới định dạng JSON. Ví dụ:
                        {
                            "title": "Tiêu đề",
                            "content": "Chi tiết",
                            "long_keywords": [],
                            "products": [],
                            "categories": [],
                            "short_keywords": [],
                            "description": "Mô tả",
                            "image_prompt": "Mô tả"
                        }
                        Hãy trả về JSON **hợp lệ tuyệt đối** (valid JSON), không thiếu dấu phẩy, không có bình luận, không có Markdown, không có giải thích.
                        Chỉ trả về JSON thuần túy, bắt đầu từ dấu '{' và kết thúc bằng '}'.`;

                const response = await this._genaiService.generateContent({
                    model: 'gemini-3.8-flash',
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                });

                const jsonText = response.text;
                if (jsonText) {
                    try {
                        const data = JSON.parse(jsonText);

                        const post = {
                            title: data['title'],
                            description: data['description'],
                            tags: [],
                            categories: [],
                            content: data.content,
                            excerpt: data['description'],
                            username: this.domain['username'],
                            apppass: this.domain['password'],
                            status: this.publish ? 'publish' : 'pending',
                            domain: this.domain['domain'],
                        };

                        // thêm nhiều tag cho bài viết
                        if (
                            data.long_keywords &&
                            data.long_keywords.length > 0
                        ) {
                            try {
                                const requests = data.long_keywords.map(
                                    (name: string) => this.createTag(name),
                                );
                                const long_keywords =
                                    await Promise.all(requests);
                                long_keywords.forEach((tag) => {
                                    if (tag) {
                                        post['tags'].push(tag.id);
                                    }
                                });
                            } catch (error) {
                                console.log('error', error);
                            }
                        }

                        // gắn link liên quan cho bài viết
                        if (
                            data.short_keywords &&
                            data.short_keywords.length > 0 &&
                            this.searchGoogle
                        ) {
                            try {
                                const join = data.short_keywords.join(' OR ');
                                const site = this.cdomain
                                    ? this.cdomain
                                    : this.domain['domain'];

                                const requests = [
                                    this.googleSearch(
                                        `${join} site:${site}`,
                                        0,
                                    ),
                                    // this.googleSearch(`${join} site:${this.domain['domain']}`, index, 'image')
                                ];

                                const short_keywords =
                                    await Promise.all(requests);
                                short_keywords.forEach((search: any) => {
                                    if (search && search[0]) {
                                        post.content = post.content.replace(
                                            this.domain['domain'],
                                            search[0]['link'],
                                        );
                                        post.content = post.content.replace(
                                            this.tdomain
                                                ? this.tdomain
                                                : this.domain['name']
                                                  ? this.domain['name']
                                                  : this.domain['domain'],
                                            search[0]['title'],
                                        );
                                    }
                                });
                            } catch (error) {
                                console.log('error', error);
                            }
                        }

                        // thêm category cho bài viết
                        data.categories.map((category: string) => {
                            post['categories'].push(this.ccategories[category]);
                        });

                        // lên bài nào
                        this.share(post);
                    } catch (error) {}
                }
            });
        });
    }

    onNoClick(): void {
        this.dialogRef.close();
    }

    constructor(
        public dialogRef: MatDialogRef<GeminiMatrixDialog>,
        private _blogService: BlogService,
        private _userService: UserService,
        private _wordpressService: WordpressService,
        private toastr: ToastrService,
        private _router: Router,
        private _fuseConfirmationService: FuseConfirmationService,
        private _fuseConfigService: FuseConfigService,
        @Inject(MAT_DIALOG_DATA) public data: GeminiMatrixDialog,
        private multiAccountService: MultiAccountService,
        private _genaiService: GenaiService,
    ) {
        // lấy secretKey và searchAPIKey
        this.settings = getSettings();
        if (this.settings) {
            this.secretKey = this.settings.secretKey
                ? this.settings.secretKey.split(';')
                : undefined;
            this.searchAPIKey = this.settings.searchAPIKey
                ? this.settings.searchAPIKey.split(';')
                : undefined;
        }

        this.getStyles();

        this.domain = data['domain'];
        this.getCategories(this.domain);

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                // Store the config
                this.config = config;
            });

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
            });
    }

    /**
     * On init
     */
    ngOnInit(): void {}

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    alert(alert?: any) {
        const dialogRef = this._fuseConfirmationService.open({
            title: alert ? alert.title : 'Hoàn tất!',
            message: alert
                ? alert.message
                : 'Chúng tôi thấy rằng bạn đã hoàn tất việc lấy dữ liệu. <span class="font-medium">Hãy tiếp tục với một URL mới luôn nào!</span>',
            icon: {
                show: true,
                name: 'feather:check',
                color: 'success',
            },
            actions: {
                confirm: {
                    show: true,
                    label: alert ? alert.confirm : 'Khởi động lại',
                    color: 'primary',
                },
                cancel: {
                    show: false,
                    label: 'Đóng cửa sổ',
                },
            },
            dismissible: true,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                if (alert.cb) {
                    alert.cb();
                }
            }
        });
    }
}
