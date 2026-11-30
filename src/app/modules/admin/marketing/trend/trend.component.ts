import {
    AfterContentChecked,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import {
    UntypedFormBuilder,
    UntypedFormGroup,
    Validators,
} from '@angular/forms';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { CrawlService } from 'app/_services/crawl';
import {
    ColumnMode,
    DatatableComponent,
    SelectionType,
} from '@swimlane/ngx-datatable';
import { ToastrService } from 'ngx-toastr';
import { fuseAnimations } from '@fuse/animations';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { Title } from '@angular/platform-browser';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { AppConfig } from 'app/core/config/app.config';
import { FuseConfigService } from '@fuse/services/config';
import { HttpClient } from '@angular/common/http';
import { YoutubeService } from 'app/_services/youtube';
import { DomainService } from 'app/_services/domain';
import { WordpressService } from 'app/_services/wordpress';
import { Page, PageInfo } from 'app/core/navigation/navigation.types';
import { SharedService } from 'app/shared.service';
import { BlogService } from 'app/_services/blog';
import { UserClientService } from 'app/_services/user';

import _ from 'lodash';
import * as uuid from 'uuid';
import moment from 'moment';
import { HelperService } from 'app/helper.service';
import { GenaiService } from 'app/genai.service';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'trend',
    templateUrl: './trend.component.html',
    styleUrls: ['./trend.component.scss'],
    providers: [
        CrawlService,
        YoutubeService,
        DomainService,
        WordpressService,
        BlogService,
        UserClientService,
    ],
    animations: fuseAnimations,
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class AIFacePostComponent
    implements OnInit, OnDestroy, AfterContentChecked {
    animationStates: any;
    user: User;
    config: AppConfig;
    settings: any;
    secretKey: any;
    searchAPIKey: any;

    // ai: any;

    uniqueID: String;
    fbCookiePath: String =
        'C:\\Users\\Wing386\\Documents\\ai.type\\cookie.json';

    chatgptForm: UntypedFormGroup;
    drawerMode: 'over' | 'side' = 'side';
    drawerOpened: boolean = true;

    autoCreatePost: boolean = false;

    quanlity = 'medium';
    loading: boolean = false;
    isAnalyzing: boolean = false; // Biến trạng thái loading

    domains: any[] = [];
    categories: any[] = [];
    ccategories: any = {};

    sitemapForm: UntypedFormGroup;
    queryParams: Params;

    @ViewChild(DatatableComponent) table: DatatableComponent;

    preview: any = {};
    localMediaPort: number = typeof window !== 'undefined' && window.location?.port === '4200' ? 15454 : 5454;
    isDownloadingPreviewVideo: boolean = false;
    previewVideoError: string = '';
    isRewritingPreview: boolean = false;
    isSharingFacebook: boolean = false;
    shareStatusText: string = '';
    originalPreviewText: string = '';
    isPreviewRewritten: boolean = false;
    private previewVideoReqSeq: number = 0;
    private failedVideoDownloads: Set<string> = new Set();
    private currentPreviewSourceRow: any = null;
    testCreateBlog: any;
    links: any[] = [];

    rows: any[] = [];
    totalElements: number = 0;
    totalDisplayCount: number = 0; // Biến mới để tính tổng số dòng hiển thị (bao gồm cả header)
    pageNumber: number;
    cache: Record<string, boolean> = {};
    cachePageSize = 0;
    keyword: String = '';
    page: Page = {
        pageNumber: 0,
        size: 100,
        totalElements: 0,
        totalPages: 0,
    };
    isLoading: boolean = false;
    currentBookmark: string;

    SelectionType = SelectionType;

    // Thêm biến lưu ngày cuối cùng của trang trước (để so sánh khi sang trang mới)
    lastDateHeader: string = '';

    activeRow: any = null;
    public selected: any[] = [];
    ColumnMode = ColumnMode;

    allLinkCollections: any = [];

    trendResult: any[] = []; // Biến lưu kết quả trend

    cleanDomain(domain: string): string {
        if (!domain) return '';
        return domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    }

    private unsubscribeLog: () => void;
    private unsubscribeRes: () => void;

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    // Thêm 2 hàm này để xử lý sự kiện
    onSelect({ selected }): void {
        // Lọc bỏ những dòng là nhãn ngày tháng (isHeader === true)
        // Chỉ giữ lại những dòng dữ liệu thật
        const validSelection = selected.filter((row) => !row.isHeader);

        // Cập nhật lại mảng selected với những dòng hợp lệ
        this.selected.splice(0, this.selected.length);
        this.selected.push(...validSelection);

        console.log('Số lượng thực tế được chọn:', this.selected.length);
    }

    displayCheck(row: any) {
        return row && row.text ? true : false;
    }

    // Chặn không cho chọn dòng header
    checkSelectable(row: any): boolean {
        return !row.isHeader;
    }

    onActivate(event: any) {
        if (event.type === 'click') {
            this.activeRow = event.row;
        }
    }

    isActive(row: any): boolean {
        return this.activeRow && this.activeRow.uuid === row.uuid;
    }

    displayFn(domain: any): string {
        return domain && domain.domain ? domain.domain : '';
    }

    displayCollectionFn(collection: any): string {
        return collection && collection.title
            ? collection.title
            : 'Chưa có bộ sưu tập nào';
    }

    linkCollections() {
        this._crawlService
            .linkCollections({
                username: this.user.name,
                page: { size: 100 },
                includeUuid: false,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (
                        result &&
                        result.success &&
                        result.data &&
                        result.data.length > 0
                    ) {
                        this.allLinkCollections = [...result.data];

                        // set mặc định
                        this.sitemapForm.controls['collection'].setValue(
                            result.data[0],
                        );

                        // tự động lấy link đầu tiên để quét
                        this.getLinks(result.data[0]['_id'], 0);
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    /**
     * lấy tất cả link trong collection để chuẩn bị quét bài viết. Nếu có counter thì sẽ reset bảng và tính lại tổng số bài viết để chuẩn bị cho việc phân trang
     */
    getLinks(id: string, counter?: number) {
        this._crawlService
            .linksInCollection({
                username: this.user.name,
                id: id,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (
                        result &&
                        result.success &&
                        result.data &&
                        result.data.length > 0
                    ) {
                        this.links = result.data;

                        // set mặc định
                        this.sitemapForm.controls['domain'].setValue(
                            this.links[0].link,
                        );
                    }
                },
                error: () => {
                    this.toastr.warning(`Không tải dữ liệu về.`);
                },
                complete: () => { },
            });

        // lấy bài theo collection
        // if (counter && counter > 0) {
        //     this.resetTable();
        // }
    }

    // lấy tất cả domain làm việc của bạn
    getDomains() {
        this._domainService
            .fetch({
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.success && result.data) {
                        this.domains = result.data;
                        this.sitemapForm.controls['domain1'].setValue(
                            this.domains[0],
                        );
                        this.getCategories(this.domains[0] ?? ['domain']);
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    // chọn 1 category tương ứng với domain
    getCategories(e: any): void {
        const domain = this.sitemapForm.controls['domain1'].value;
        if (!domain || domain['domain'] === '') return;

        this._wordpressService
            .categories({
                domain: domain['domain'],
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result) {
                        this.categories = result;

                        this.categories.map((category) => {
                            this.ccategories[`${category.name}`] = category.id;
                        });
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    // Reset bảng khi đổi Collection hoặc Search
    resetTable() {
        if (this.table) this.table.offset = 0;
        this.selected = [];
        this.rows = [];
        this.currentBookmark = null; // Quan trọng: Reset bookmark
        this.cachePageSize = 0;
        this.cache = {};
    }

    /**
     * Populate the table with new data based on the page number
     * @param page The page to select
     */
    setPage(pageInfo?: PageInfo) {
        if (this.isLoading) return;
        if (!pageInfo.pageSize) pageInfo.pageSize = this.page.size;
        this.pageNumber = pageInfo.offset;
        const rowOffset = pageInfo.offset * pageInfo.pageSize;

        this.page = {
            pageNumber: Math.floor(rowOffset / pageInfo.pageSize),
            size: pageInfo.pageSize,
            totalElements: 0,
            totalPages: 0,
        };

        // Ngăn chặn việc gọi API khi scroll lên (khi dữ liệu đã được nạp)
        if (this.rows && this.rows.length > rowOffset) {
            return;
        }

        if (this.cache[this.page.pageNumber]) return;
        this.cache[this.page.pageNumber] = true;
        this.isLoading = true;
        this.cd.markForCheck();

        const collection = this.sitemapForm.controls['collection'].value;
        const payloadPage = {
            ...this.page,
            size: 25 // Fix cứng size để CouchDB không báo lỗi Invalid Bookmark khi ngx-datatable thay đổi pageSize
        };

        this._crawlService
            .facePosts({
                username: this.user.name,
                keyword: this.keyword,
                facegroup: null,
                page: payloadPage,
                bookmark: this.currentBookmark, // Truyền bookmark
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (result: any) => {
                    const resData = result.data;
                    if (resData && resData.docs && resData.docs.length > 0) {
                        const newRowsWithHeaders = [];

                        resData.docs.forEach((doc: any) => {
                            const currentDate = moment(doc.createdAt).format(
                                'DD/MM/YYYY',
                            );

                            // Nếu ngày của row này khác với ngày trước đó, chèn một row "Header"
                            if (currentDate !== this.lastDateHeader) {
                                newRowsWithHeaders.push({
                                    isHeader: true,
                                    dateLabel: currentDate,
                                    selectable: false, // Để logic checkbox biết đường mà tránh
                                });
                                this.lastDateHeader = currentDate;
                            }

                            // Chèn row dữ liệu thật
                            newRowsWithHeaders.push({
                                ...doc,
                                isHeader: false,
                                selectable: true,
                            });
                        });

                        // Đổ vào mảng rows chính (Vì mảng có thêm header nên page size sẽ lệch nhẹ,
                        // nhưng đây là cách đơn giản nhất để hiển thị)
                        this.rows = [
                            ...(this.rows || []),
                            ...newRowsWithHeaders,
                        ];

                        // Nếu số docs ít hơn size tức là đã đến trang cuối, không cần cộng thêm ảo
                        if (resData.docs.length < this.page.size) {
                            this.totalElements = this.rows.length;
                        } else {
                            // Cộng thêm một lượng pageSize ảo để ngx-datatable tạo thanh scrollbar cho phép kéo xuống load page tiếp theo
                            this.totalElements = this.rows.length + this.page.size;
                        }
                        this.totalDisplayCount = this.rows.filter(
                            (row) => !row.isHeader,
                        ).length; // Cập nhật số lượng hiển thị thực tế (không tính header)

                        this.currentBookmark = resData.bookmark;
                        this.cd.detectChanges();
                    } else if (!resData || resData.success === false || (resData.docs && resData.docs.length === 0)) {
                        // Nếu mảng rỗng nhưng bookmark thay đổi, tiếp tục gọi đệ quy (do PouchDB in-memory filter skip)
                        if (resData && resData.bookmark && resData.bookmark !== this.currentBookmark) {
                            this.currentBookmark = resData.bookmark;
                            this.isLoading = false;
                            delete this.cache[this.page.pageNumber];
                            this.cd.detectChanges();
                            this.setPage(pageInfo);
                            return;
                        }

                        // Hết dữ liệu thì chốt cứng totalElements bằng số row đang có
                        if (this.rows) {
                            this.totalElements = this.rows.length;
                            this.rows = [...this.rows]; // Cập nhật lại mảng để ngx-datatable tính lại chiều cao virtual scroll
                        }
                        delete this.cache[this.page.pageNumber];
                    }
                },
                error: (err) => {
                    delete this.cache[this.page.pageNumber];
                    this.isLoading = false;
                    this.cd.markForCheck();
                },
                complete: () => {
                    this.isLoading = false;
                    if (this.table) {
                        this.table.recalculatePages();
                    }
                    this.cd.markForCheck();
                }
            });
    }

    // cập nhật lại số liệu câu hỏi
    updateTable(key?: string, value?: number) {
        this._userClientService
            .updateTable({
                username: this.user.name,
                createdAt1: moment().startOf('day').toString(),
                createdAt2: moment().endOf('day').toString(),
                table: {
                    key: key,
                    value: value,
                },
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: () => { },
                error: () => { },
                complete: () => { },
            });
    }

    // cập nhật số liệu
    updateCount(n: number) {
        // cập nhật lại tổng
        this.totalElements += n;
        this._h.updateStatistics('faceposts', n);

        // cập nhật báo cáo
        if (n > 0) {
            this.updateTable('table.faceposts', n);
        }
    }

    // tiếp tục quét
    async createAllSitemap() {
        const inputUrl = String(this.sitemapForm.controls['domain'].value || '').trim();

        // Dừng phiên quét Facebook cũ (nếu đang chạy) trước khi mở phiên mới
        if ((window as any).electron) {
            await (window as any).electron.tools({
                command: 'stop-facebook-crawl',
            });
        }

        // Ưu tiên link người dùng nhập trực tiếp trong ô Link*; chỉ fallback sang bộ sưu tập nếu ô trống
        if (inputUrl) {
            this.crawl(inputUrl);
        } else if (this.links && this.links[0]) {
            this.sitemapForm.controls['domain'].setValue(this.links[0].link);
            this.crawl(this.links[0].link);
        } else {
            this.toastr.info(
                'Vui lòng nhập link Facebook hoặc chọn bộ sưu tập có sẵn link để quét.',
            );
        }
    }

    private async parseFilterQueryWithAI(rawQuery: string): Promise<any> {
        const q = String(rawQuery || '').trim();
        if (!q || q.split(/\s+/).length < 4) return null;
        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (!hasAi) return null;

        try {
            const prompt = [
                'Phân tích câu yêu cầu lọc bài đăng Facebook sau thành JSON thuần túy (KHÔNG giải thích thêm):',
                `Yêu cầu: "${q}"`,
                'Định dạng JSON bắt buộc:',
                '{',
                '  "authorKeywords": ["tên Page/nhóm/tác giả nếu người dùng yêu cầu bài của/từ ai đó, ngược lại mảng rỗng"],',
                '  "includeKeywords": ["từ khóa chủ đề/nội dung cần có nếu người dùng lọc theo chủ đề, ngược lại mảng rỗng"],',
                '  "excludeKeywords": ["từ khóa cần loại trừ nếu người dùng nói trừ/không lấy/bỏ qua, ngược lại mảng rỗng"],',
                '  "mediaType": "video" | "image" | "any"',
                '}',
                'Quy tắc:',
                '- Nếu câu là "Chỉ lấy tất cả những bài của Netflix" -> authorKeywords: ["Netflix"], includeKeywords: [], excludeKeywords: [], mediaType: "any".',
                '- Nếu câu là "Chỉ lấy video của Netflix" -> authorKeywords: ["Netflix"], includeKeywords: [], excludeKeywords: [], mediaType: "video".',
                '- Nếu câu là "Chỉ lấy bài về AI, trừ quảng cáo" -> authorKeywords: [], includeKeywords: ["AI"], excludeKeywords: ["quảng cáo"], mediaType: "any".',
                '- KHÔNG bịa thêm từ khóa ngoài ý người dùng.',
            ].join('\n');

            const aiPromise = this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            });
            const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000));
            const resp: any = await Promise.race([aiPromise, timeoutPromise]);
            if (!resp || !resp.text) return null;

            const parsed = this._h.safeJsonParseFromAI(resp.text);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
            return null;
        } catch (_) {
            return null;
        }
    }

    async crawl(url: string) {
        const targetUrl = String(url || '').trim();
        if (!targetUrl) return;

        this.loading = true;
        this.cd.markForCheck();

        const collection = this.sitemapForm.controls['collection'].value;
        const uniqueID = Math.random().toString(36).substr(2, 9);
        const filterQuery = String(this.sitemapForm.controls['filterQuery']?.value || '').trim();

        // Phát sự kiện mở trang trên Web Tools bằng URL sạch để không ép reload nếu trang Facebook đã mở sẵn
        window.dispatchEvent(new CustomEvent('open-web-tool', { detail: { url: targetUrl } }));

        const filterSpec = filterQuery ? await this.parseFilterQueryWithAI(filterQuery) : null;

        // Các tham số selector truyền vào backend (tương thích cả News Feed trang chủ và Group)
        const storySelector = 'data-ad-rendering-role="story_message"';
        const seeMoreSelector =
            'div[data-ad-rendering-role="story_message"] div[role="button"], div[role="article"] div[role="button"]';
        const seeMoreText = 'Xem thêm';
        const postContainerSelector = 'div[role="article"], .x1yztbdb';
        const profileNameSelector = 'data-ad-rendering-role="profile_name"';
        const maxPosts = Number(this.sitemapForm.controls['length'].value) || 20;

        await (window as any).electron.tools({
            url: targetUrl,
            command: 'facebook-crawl',
            useWebview: true, // Quét trực tiếp trên webview Web Tools
            uniqueID,
            facegroup: collection && collection['_id'] ? collection['_id'] : '',
            type: 'post',
            maxPosts,
            filterQuery,
            filterSpec,
            cookiePath: this.fbCookiePath,
            // Tham số động
            storySelector: storySelector,
            postContainerSelector: postContainerSelector,
            profileNameSelector: profileNameSelector,
            seeMoreSelector: seeMoreSelector,
            seeMoreText: seeMoreText,
        });
    }

    selectRowsByDate(dateLabel: string): void {
        // 1. Lấy tất cả các dòng dữ liệu thật thuộc về ngày này
        const rowsInDate = this.rows.filter(
            (row) =>
                !row.isHeader &&
                moment(row.createdAt).format('DD/MM/YYYY') === dateLabel,
        );

        if (rowsInDate.length === 0) return;

        // 2. Kiểm tra xem TOÀN BỘ các dòng của ngày này đã nằm trong danh sách 'selected' chưa
        const isAllSelected = rowsInDate.every((row) =>
            this.selected.some((s) => s._id === row._id),
        );

        let newSelected = [...this.selected];

        if (isAllSelected) {
            // TRƯỜNG HỢP REMOVE: Nếu đã chọn hết rồi -> Bỏ chọn tất cả các dòng của ngày này
            newSelected = newSelected.filter(
                (s) => moment(s.createdAt).format('DD/MM/YYYY') !== dateLabel,
            );
            this.toastr.info(`Đã bỏ chọn các bài viết ngày ${dateLabel}`);
        } else {
            // TRƯỜNG HỢP SELECT: Thêm những dòng của ngày này còn thiếu vào danh sách chọn
            rowsInDate.forEach((row) => {
                if (!newSelected.some((s) => s._id === row._id)) {
                    newSelected.push(row);
                }
            });
            this.toastr.success(
                `Đã chọn ${rowsInDate.length} bài viết ngày ${dateLabel}`,
            );
        }

        // 3. Cập nhật lại mảng selected để Table hiển thị đúng checkbox
        this.selected = [...newSelected];
        this.cd.markForCheck();
    }

    async analyticsTrend(): Promise<void> {
        // Chỉ lấy từ danh sách đã chọn
        const dataToAnalyze = this.selected;

        if (dataToAnalyze.length === 0) {
            this.toastr.warning(
                'Vui lòng chọn ít nhất một bài viết hoặc một ngày để phân tích!',
            );

            return;
        }

        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (hasAi && dataToAnalyze.length > 0) {
            // 1. Lọc dữ liệu sạch: Bắt buộc có text, loại bỏ header, lấy thêm images nếu có
            const cleanedData = dataToAnalyze
                .filter(
                    (item) =>
                        item.text &&
                        item.text.trim().length > 0 &&
                        !item.isHeader,
                )
                .map((item) => ({
                    id: item.id || item._id,
                    text: item.text,
                    images:
                        item.images && item.images.length > 0
                            ? item.images
                            : [],
                }));

            if (cleanedData.length === 0) {
                this.toastr.warning(
                    'Không có nội dung văn bản để phân tích xu hướng!',
                );
                return;
            }

            // 2. Bật trạng thái loading
            this.isAnalyzing = true;
            this.trendResult = []; // Xóa kết quả cũ để hiện loading ở khu vực preview
            this.cd.markForCheck();

            // 2. Xây dựng Prompt chi tiết
            const prompt = `
                Hãy phân tích danh sách bài đăng sau đây để tìm ra các xu hướng cụ thể (không nói chung chung).
                Yêu cầu trích xuất chính xác tên sản phẩm, game, hoặc sự kiện đang được nhắc đến.
                
                Dữ liệu: ${JSON.stringify(cleanedData)}

                Yêu cầu trả về JSON array, mỗi phần tử gồm:
                - trend_name: Tên xu hướng cụ thể (VD: "Tranh cãi phí sinh hoạt 100 triệu và học phí IELTS").
                - summary: Phân tích ngắn gọn.
                - contents: Mảng các đối tượng { headline: "Tiêu đề bài viết", image_prompt: "Prompt tạo ảnh bằng tiếng Anh" }.
                - keywords: Các từ khóa liên quan.

                Lưu ý: image_prompt phải mô tả bối cảnh chuyên nghiệp, phong cách hiện đại phù hợp với tiêu đề.
            `;

            // this.ai = new GoogleGenAI({ apiKey: geminiKey }); // ok rooi

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            });

            const data = this._h.safeJsonParseFromAI(response.text);
            if (data) {
                try {
                    localStorage.setItem(
                        'trend_analysis_result',
                        JSON.stringify(data),
                    );

                    this.trendResult = data;
                } catch (e) {
                    this.toastr.warning('Không thể phân tích được trend.');
                }
            } else {
                this.toastr.warning('Không thể phân tích được trend.');
            }

            this.isAnalyzing = false; // Tắt loading
            this.cd.markForCheck();
        } else {
            this.toastr.warning('Dịch vụ AI chưa sẵn sàng. Vui lòng bật AI Agent, Mì Tôm AI hoặc cấu hình API Key trong Cài đặt.');
        }
    }

    // Thêm hàm để xóa kết quả nếu cần
    clearTrend(): void {
        localStorage.removeItem('trend_analysis_result');
        this.trendResult = [];
        this.cd.markForCheck();
    }

    // lưu post
    storePost(data?: any) {
        if (data.length > 0) {
            let item = data[0];
            this._crawlService
                .facePostStore({
                    data: item,
                    username: this.user.name,
                })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (result) => {
                        if (result && result.success) {
                            this.toastr.success(`Lưu ${item.uuid} thành công!`);

                            // lưu ảnh trên CDN
                            if (item.images && item.images.length > 0) {
                                this.storeImage(item.images);
                            }

                            // cập nhật lại số liệu
                            // this.updateCount(1);

                            // tiếp tục lưu
                            data.splice(0, 1);
                            this.storePost(data);
                        }
                    },
                    error: () => {
                        // Bỏ qua item lỗi để tránh vòng lặp vô hạn
                        data.splice(0, 1);
                        this.storePost(data);
                    },
                    complete: () => { },
                });
        }
    }

    // lưu hình
    storeImage(images: any) {
        images.map((image: string) => {
            if (image.indexOf('https://scontent.') >= 0) {
                this._crawlService
                    .storeImage({
                        imageUrl: image,
                        username: this.user.name,
                    })
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe({
                        next: () => { },
                        error: () => { },
                        complete: () => { },
                    });
            }
        });
    }

    async stop() {
        this.loading = false;
        this.cd.markForCheck();

        if ((window as any).electron) {
            await (window as any).electron.tools({
                command: 'stop-facebook-crawl',
            });
        }
    }

    // chuyển đổi facepost sang archive
    facePost2Node(item: any) {
        console.log('item: ', item);

        this._router.navigate(['/ai-writer'], {
            queryParams: {
                title: item.headline,
            },
        });
    }

    normalizeLocalMediaUrl(url: any): string {
        if (!url || typeof url !== 'string') return '';
        const trimmed = url.trim();
        if (/^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i.test(trimmed)) {
            return trimmed.replace(
                /^https?:\/\/(localhost|127\.0\.0\.1):(5454|15454)\/data\//i,
                `http://localhost:${this.localMediaPort}/data/`
            );
        }
        return trimmed;
    }

    previewNow(post: any) {
        if (!post) return;
        this.testCreateBlog = null;
        this.currentPreviewSourceRow = post;
        this.previewVideoReqSeq++;
        this.isDownloadingPreviewVideo = false;
        this.previewVideoError = '';
        this.isRewritingPreview = false;
        this.isSharingFacebook = false;
        this.shareStatusText = '';
        this.isPreviewRewritten = false;

        const images = Array.isArray(post['images'])
            ? post['images']
                .filter((i: string) => i != null && String(i).trim() !== '')
                .map((i: string) => this.normalizeLocalMediaUrl(i))
            : [];
        const href = Array.isArray(post['href'])
            ? post['href']
                .filter((i: string) => i != null && String(i).trim() !== '')
                .map((i: string) => this.normalizeLocalMediaUrl(i))
            : [];

        const rawText = String(post['text'] || '');
        const formattedText = rawText
            .replace(/\.(?=\S)/g, '. ')
            .replace(/,(?=\S)/g, ', ');

        this.originalPreviewText = formattedText;

        // KHÔNG ghi đè trực tiếp post.href để tránh làm mất nút Link trên bảng danh sách
        this.preview = {
            ...post,
            images,
            href,
            videoLocal: post['videoLocal'] ? this.normalizeLocalMediaUrl(post['videoLocal']) : post['videoLocal'],
            video: post['video'] ? this.normalizeLocalMediaUrl(post['video']) : post['video'],
            videoPoster: post['videoPoster'] ? this.normalizeLocalMediaUrl(post['videoPoster']) : post['videoPoster'],
            text: formattedText,
        };
        this.cd.markForCheck();

        // Nếu bài có link video Facebook chuẩn nhưng chưa có bản MP4 cục bộ (ví dụ nạp từ API cũ) -> tự kiểm tra / tải về local ngay
        if (!this.getPreviewLocalVideo()) {
            const videoLink = this.getPreviewVideoLink();
            const canonVid = this.canonicalizeFacebookVideoUrl(videoLink);
            if (canonVid) {
                this.syncPreviewVideoToLocal(canonVid, post, false);
            }
        }
    }

    async syncPreviewVideoToLocal(videoUrl: string, sourceRow: any, forceRetry: boolean): Promise<void> {
        if (!videoUrl) return;
        const electronApi = (window as any)?.electron;
        const invokeLocal = electronApi?.downloadFacebookVideoLocal
            ? (payload: any) => electronApi.downloadFacebookVideoLocal(payload)
            : (electronApi?.invoke ? (payload: any) => electronApi.invoke('download-facebook-video-local', payload) : null);
        if (!invokeLocal) return;

        const reqSeq = ++this.previewVideoReqSeq;
        const checkOnly = !forceRetry && this.failedVideoDownloads.has(videoUrl);

        if (!checkOnly) {
            this.isDownloadingPreviewVideo = true;
            this.previewVideoError = '';
            this.cd.markForCheck();
        }

        try {
            const res = await invokeLocal({
                videoUrl,
                videoId: this.preview?.videoId || sourceRow?.videoId || null,
                checkOnly,
            });
            if (reqSeq !== this.previewVideoReqSeq) return;

            if (res && res.success && res.localUrl) {
                this.failedVideoDownloads.delete(videoUrl);
                this.previewVideoError = '';
                const mergedHref = Array.isArray(this.preview?.href)
                    ? (this.preview.href.includes(res.localUrl) ? this.preview.href : [...this.preview.href, res.localUrl])
                    : [videoUrl, res.localUrl];
                this.preview = {
                    ...this.preview,
                    videoLocal: res.localUrl,
                    video: res.localUrl,
                    videoUrl: res.videoUrl || videoUrl,
                    href: mergedHref,
                };
                if (sourceRow) {
                    sourceRow.videoLocal = res.localUrl;
                    sourceRow.video = res.localUrl;
                    sourceRow.videoUrl = res.videoUrl || videoUrl;
                    if (Array.isArray(sourceRow.href) && !sourceRow.href.includes(res.localUrl)) {
                        sourceRow.href = [...sourceRow.href, res.localUrl];
                    }
                }
                if (forceRetry) {
                    this.toastr.success('Đã tải video về máy cục bộ thành công!');
                }
            } else if (!checkOnly) {
                this.failedVideoDownloads.add(videoUrl);
                this.previewVideoError = res?.error || '';
                if (forceRetry) {
                    this.toastr.warning('Tải video thất bại: ' + (res?.error || 'Không thể tải từ đường dẫn này.'));
                }
            }
        } catch (err: any) {
            if (reqSeq !== this.previewVideoReqSeq) return;
            if (!checkOnly) {
                this.failedVideoDownloads.add(videoUrl);
                this.previewVideoError = err?.message || String(err);
                if (forceRetry) {
                    this.toastr.warning('Tải video thất bại: ' + (err?.message || err));
                }
            }
        } finally {
            if (reqSeq === this.previewVideoReqSeq) {
                this.isDownloadingPreviewVideo = false;
                this.cd.markForCheck();
            }
        }
    }

    isStoredOnLocalDisk(url: any): boolean {
        if (!url || typeof url !== 'string') return false;
        const u = url.trim().toLowerCase();
        return (
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/data\//.test(u) ||
            u.startsWith('file://')
        );
    }

    isLocalMediaUrl(url: any): boolean {
        if (!url || typeof url !== 'string') return false;
        const u = url.trim().toLowerCase();
        return (
            this.isStoredOnLocalDisk(u) ||
            /\.mp4(\?|$)/i.test(u)
        );
    }

    async revealLocalMedia(url: string, event?: Event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (!url) return;
        const electronApi = (window as any)?.electron;
        if (electronApi && electronApi.invoke) {
            try {
                const ok = await electronApi.invoke('show-item-in-folder', url);
                if (!ok) {
                    this.toastr.warning('Không tìm thấy tệp cục bộ trên máy.');
                }
            } catch (_) {
                this.toastr.warning('Không thể mở thư mục chứa tệp cục bộ.');
            }
        }
    }

    canonicalizeFacebookVideoUrl(url: any): string {
        if (!url || typeof url !== 'string') return '';
        let u = url.trim();
        if (!u || this.isStoredOnLocalDisk(u)) return '';
        if (/l\.facebook\.com\/l\.php\?/i.test(u)) {
            try {
                const inner = new URL(u).searchParams.get('u');
                if (inner) u = inner.trim();
            } catch (_) {}
        } else if (/%2F(?:watch|reel|videos)/i.test(u) || /v%3D\d{6,25}/i.test(u)) {
            try {
                u = decodeURIComponent(u);
            } catch (_) {}
        }
        if (!u || u.includes('/hashtag/')) return '';
        const reelMatch = u.match(/\/reels?\/(\d{6,25})/i);
        if (reelMatch) return `https://www.facebook.com/reel/${reelMatch[1]}`;
        const watchMatch = u.match(/\/watch\/?\?[^#]*\bv=(\d{6,25})/i);
        if (watchMatch) return `https://www.facebook.com/watch/?v=${watchMatch[1]}`;
        const videoPhpMatch = u.match(/\/video\.php\?[^#]*\bv=(\d{6,25})/i);
        if (videoPhpMatch) return `https://www.facebook.com/watch/?v=${videoPhpMatch[1]}`;
        const videosMatch = u.match(/\/videos\/(?:[^/?#]+\/)*?(?:vb\.\d+\/)?(\d{6,25})(?:[/?#]|$)/i);
        if (videosMatch) return `https://www.facebook.com/watch/?v=${videosMatch[1]}`;
        const shareReelMatch = u.match(/\/share\/r\/([a-zA-Z0-9_-]+)/i);
        if (shareReelMatch) return `https://www.facebook.com/share/r/${shareReelMatch[1]}/`;
        const shareVidMatch = u.match(/\/share\/v\/([a-zA-Z0-9_-]+)/i);
        if (shareVidMatch) return `https://www.facebook.com/share/v/${shareVidMatch[1]}/`;
        const fbWatchMatch = u.match(/https?:\/\/(?:www\.)?fb\.watch\/([a-zA-Z0-9_-]+)/i);
        if (fbWatchMatch) return `https://fb.watch/${fbWatchMatch[1]}/`;
        return '';
    }

    cleanFacebookPostPermalink(url: any): string {
        if (!url || typeof url !== 'string') return '';
        const u = url.trim();
        if (!u || !/^https?:\/\//i.test(u) || this.isStoredOnLocalDisk(u) || u.includes('/hashtag/')) return '';
        const canonVid = this.canonicalizeFacebookVideoUrl(u);
        if (canonVid) return canonVid;
        if (!/(\/posts\/|\/permalink\/|story_fbid=|pfbid|\/photo\/?\?)/i.test(u)) return '';
        try {
            const parsed = new URL(u);
            for (const key of Array.from(parsed.searchParams.keys())) {
                if (/^(__cft__|__tn__|ref|mibextid|rdid|share_url|comment_id|reply_comment_id|notif_id|notif_t|acontext)/i.test(key)) {
                    parsed.searchParams.delete(key);
                }
            }
            return parsed.toString().replace(/\?$/, '');
        } catch (_) {
            return u.split('&__cft__')[0].split('?__cft__')[0];
        }
    }

    getPrimaryLink(row: any): string {
        if (!row) return '';
        const canonVideo = this.canonicalizeFacebookVideoUrl(row.videoUrl) || this.canonicalizeFacebookVideoUrl(row.video);
        if (canonVideo) return canonVideo;
        if (row.videoId && /^\d{6,25}$/.test(String(row.videoId))) {
            return row.isReel
                ? `https://www.facebook.com/reel/${row.videoId}`
                : `https://www.facebook.com/watch/?v=${row.videoId}`;
        }
        const hrefs: string[] = Array.isArray(row.href) ? row.href : [];
        for (const u of hrefs) {
            const c = this.canonicalizeFacebookVideoUrl(u);
            if (c) return c;
        }
        for (const u of hrefs) {
            const cleanPost = this.cleanFacebookPostPermalink(u);
            if (cleanPost) return cleanPost;
        }
        const cleanVideoField = this.cleanFacebookPostPermalink(row.videoUrl);
        if (cleanVideoField) return cleanVideoField;
        const firstValid = hrefs.find((u) =>
            typeof u === 'string' &&
            /^https?:\/\//i.test(u) &&
            !this.isStoredOnLocalDisk(u) &&
            !u.includes('/hashtag/') &&
            !/\/watch\/?(\?|$)/i.test(u)
        );
        if (firstValid) return firstValid;
        return '';
    }

    getPreviewLocalVideo(): string {
        if (!this.preview) return '';
        if (this.preview.videoLocal && this.isLocalMediaUrl(this.preview.videoLocal)) {
            return this.preview.videoLocal;
        }
        if (this.preview.video && this.isLocalMediaUrl(this.preview.video)) {
            return this.preview.video;
        }
        const hrefs: string[] = Array.isArray(this.preview.href) ? this.preview.href : [];
        const localInHref = hrefs.find((u) => this.isStoredOnLocalDisk(u) && /\.mp4(\?|$)/i.test(u));
        if (localInHref) {
            return localInHref;
        }
        return '';
    }

    getPreviewVideoLink(): string {
        if (!this.preview) return '';
        const directCanon =
            this.canonicalizeFacebookVideoUrl(this.preview.videoUrl) ||
            this.canonicalizeFacebookVideoUrl(this.preview.video);
        if (directCanon) return directCanon;

        if (this.preview.videoId && /^\d{6,25}$/.test(String(this.preview.videoId))) {
            return this.preview.isReel
                ? `https://www.facebook.com/reel/${this.preview.videoId}`
                : `https://www.facebook.com/watch/?v=${this.preview.videoId}`;
        }

        const hrefs: string[] = Array.isArray(this.preview.href) ? this.preview.href : [];
        for (const u of hrefs) {
            const c = this.canonicalizeFacebookVideoUrl(u);
            if (c) return c;
        }

        if (this.preview.hasVideo) {
            const cleanVidPermalink = this.cleanFacebookPostPermalink(this.preview.videoUrl);
            if (cleanVidPermalink) return cleanVidPermalink;
            for (const u of hrefs) {
                const cleanPost = this.cleanFacebookPostPermalink(u);
                if (cleanPost) return cleanPost;
            }
        }
        return '';
    }

    openExternalUrl(url: string, event?: Event) {
        if (event) event.preventDefault();
        if (!url) return;
        const bridge = (window as any)?.electronAPI || (window as any)?.electron;
        if (bridge?.launchChromeAppTool) {
            bridge.launchChromeAppTool({ url }).catch(() => {
                window.open(url, '_blank', 'noopener,noreferrer');
            });
        } else {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    }

    async copyVideoLink(url: string) {
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            this.toastr.success('Đã sao chép đường dẫn video.');
        } catch (_) {
            this.toastr.warning('Không thể truy cập clipboard.');
        }
    }

    saveLocalVideoFile(url: string) {
        if (!url) return;
        this.http.get(url, { responseType: 'blob' }).subscribe({
            next: (blob) => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `facebook_video_${Date.now()}.mp4`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                setTimeout(() => URL.revokeObjectURL(link.href), 5000);
            },
            error: () => {
                this.toastr.warning('Không thể lưu tệp video cục bộ.');
            },
        });
    }

    createBlogByImages() {
        this._blogService
            .imgs2blog({
                index: 0,
                name: this.domains[0]['domain'],
                content: this.preview.text,
                domain: this.domains[0]['domain'],
                username: this.user.name,
                categories: this.categories,
                images: this.preview.images,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result: any) => {
                    if (result && result.success && result.data) {
                        this.testCreateBlog = result.data;

                        // lam moi lai giao dien
                        this.cd.markForCheck();
                    }
                },
                error: () => { },
                complete: () => { },
            });
    }

    checkVideo() {
        return !!(this.getPreviewLocalVideo() || this.getPreviewVideoLink());
    }

    hasPreviewContent(): boolean {
        if (!this.preview) return false;
        return Boolean(
            (this.preview.text && String(this.preview.text).trim().length > 0) ||
            (Array.isArray(this.preview.images) && this.preview.images.length > 0) ||
            this.getPreviewLocalVideo() ||
            this.getPreviewVideoLink()
        );
    }

    getPreviewMediaSummary(): string {
        if (this.getPreviewLocalVideo()) return '1 video cục bộ';
        if (this.getPreviewVideoLink()) return '1 video Facebook';
        const imgCount = Array.isArray(this.preview?.images) ? this.preview.images.length : 0;
        if (imgCount > 0) return `${imgCount} hình ảnh`;
        return 'Nội dung văn bản';
    }

    private getPlainPreviewText(raw?: string): string {
        const src = String(raw !== undefined ? raw : (this.preview?.text || ''));
        return src
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .trim();
    }

    restoreOriginalPreviewText(): void {
        if (!this.originalPreviewText) return;
        this.preview = {
            ...this.preview,
            text: this.originalPreviewText,
        };
        this.isPreviewRewritten = false;
        this.cd.markForCheck();
    }

    async rewritePreviewWithAI(silent: boolean = false): Promise<string> {
        const sourceText = this.getPlainPreviewText(this.originalPreviewText || this.preview?.text || '');
        if (!sourceText) {
            if (!silent) {
                this.toastr.info('Bài viết không có nội dung văn bản để viết lại.');
            }
            return '';
        }

        const hasAi = this._genaiService.isAiAvailable() || !!this.secretKey;
        if (!hasAi) {
            if (!silent) {
                this.toastr.warning('Dịch vụ AI chưa sẵn sàng. Vui lòng bật AI Agent hoặc cấu hình API Key trong Cài đặt.');
            } else {
                this.toastr.info('AI chưa được cấu hình, giữ nguyên nội dung gốc để chia sẻ.');
            }
            return sourceText;
        }

        this.isRewritingPreview = true;
        this.cd.markForCheck();

        try {
            const prompt = [
                'Bạn là chuyên gia viết nội dung mạng xã hội Facebook.',
                'Hãy viết lại bài đăng dưới đây theo văn phong tự nhiên, thu hút, giữ đúng ý chính nhưng diễn đạt mới mẻ (không sao chép nguyên văn).',
                'Quy tắc bắt buộc:',
                '- Dùng đúng ngôn ngữ của bài gốc (tiếng Việt có dấu chuẩn nếu bài gốc là tiếng Việt).',
                '- Không dùng ký tự Markdown như **, ##, ``` và không thêm lời mở đầu kiểu "Dưới đây là...".',
                '- Trình bày ngắn gọn, rõ đoạn, có thể kèm 2-4 hashtag phù hợp ở cuối.',
                '- Chỉ trả về duy nhất nội dung bài viết sẵn sàng đăng Facebook.',
                '',
                'Nội dung gốc:',
                sourceText,
            ].join('\n');

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            });

            const rawOut = String(response?.text || '').trim();
            const cleaned = rawOut
                .replace(/^```[\w-]*\s*/i, '')
                .replace(/\s*```$/, '')
                .replace(/^["“]+|["”]+$/g, '')
                .trim();

            if (cleaned) {
                this.preview = {
                    ...this.preview,
                    text: cleaned,
                };
                this.isPreviewRewritten = true;
                if (!silent) {
                    this.toastr.success('Đã viết lại nội dung bài đăng bằng AI.');
                }
                return cleaned;
            }
            if (!silent) {
                this.toastr.warning('AI chưa trả về nội dung viết lại, giữ nguyên bản gốc.');
            }
            return sourceText;
        } catch (err: any) {
            console.error('[Trend] Lỗi viết lại bằng AI:', err);
            if (!silent) {
                this.toastr.warning('Không thể viết lại bằng AI: ' + (err?.message || err));
            }
            return sourceText;
        } finally {
            this.isRewritingPreview = false;
            this.cd.markForCheck();
        }
    }

    async rewriteAndShareFacebook(): Promise<void> {
        if (this.isSharingFacebook || !this.hasPreviewContent()) return;

        this.isSharingFacebook = true;
        this.shareStatusText = 'Đang chuẩn bị...';
        this.cd.markForCheck();

        try {
            // 1. Tự động viết lại nội dung bằng AI nếu có văn bản và chưa viết lại trước đó
            let caption = this.getPlainPreviewText();
            if (caption && !this.isPreviewRewritten) {
                this.shareStatusText = 'Đang viết lại AI...';
                this.cd.markForCheck();
                caption = await this.rewritePreviewWithAI(true);
            }

            if (caption) {
                try {
                    await navigator.clipboard.writeText(caption);
                } catch (_) {}
            }

            // 2. Mở Facebook trên Web Tools
            this.shareStatusText = 'Đang mở Facebook & tải lên...';
            this.cd.markForCheck();
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        name: 'Facebook',
                        url: 'https://www.facebook.com/',
                    },
                }),
            );

            // 3. Gọi Electron tự động mở khung tạo bài viết, upload ảnh/video local và dán caption
            const electronApi = (window as any)?.electron;
            const invokeShare = electronApi?.shareToFacebookWebview
                ? (payload: any) => electronApi.shareToFacebookWebview(payload)
                : (electronApi?.invoke ? (payload: any) => electronApi.invoke('share-to-facebook-webview', payload) : null);

            if (!invokeShare) {
                this.toastr.info('Đã mở Facebook và sao chép sẵn nội dung vào clipboard.');
                return;
            }

            const res = await invokeShare({
                caption,
                images: Array.isArray(this.preview?.images) ? this.preview.images : [],
                videoLocal: this.getPreviewLocalVideo() || '',
                videoUrl: this.getPreviewVideoLink() || '',
                videoId: this.preview?.videoId || '',
            });

            if (res && res.success) {
                const mediaNote =
                    res.uploadedCount > 0
                        ? (res.mediaKind === 'video' ? 'đã tải lên 1 video MP4' : `đã tải lên ${res.uploadedCount} hình ảnh`)
                        : 'không có tệp media đính kèm';
                const captionNote = res.pastedCaption ? ' và điền sẵn nội dung' : '';
                this.toastr.success(`Đã mở Facebook, ${mediaNote}${captionNote}. Hãy kiểm tra rồi bấm Đăng!`);
            } else if (res && res.needLogin) {
                this.toastr.warning(res.error);
            } else {
                this.toastr.warning(res?.error || 'Đã mở Facebook và sao chép sẵn nội dung vào clipboard.');
            }
        } catch (err: any) {
            this.toastr.warning('Lỗi khi chia sẻ lên Facebook: ' + (err?.message || err));
        } finally {
            this.isSharingFacebook = false;
            this.shareStatusText = '';
            this.cd.markForCheck();
        }
    }

    downloadVideo(url: string) {
        if (!url) return;
        if (this.isLocalMediaUrl(url)) {
            this.saveLocalVideoFile(url);
            return;
        }
        const electronApi = (window as any)?.electron;
        if (electronApi && (electronApi.downloadFacebookVideoLocal || electronApi.invoke)) {
            if (/facebook\.com|fb\.watch/i.test(url)) {
                this.syncPreviewVideoToLocal(url, this.currentPreviewSourceRow || this.preview, true);
                return;
            }
            const settings = getSettings() || {};
            this.toastr.info('Đang tải video về máy...');
            electronApi
                .invoke('download-video', {
                    urls: [url],
                    customCookies: settings.customCookies || '',
                    source: 'trend',
                    quality: 'hd',
                    mode: 'sequential',
                })
                .then((result: any) => {
                    if (result && result.success) {
                        this.toastr.success('Tải video về thành công!');
                    } else {
                        this.toastr.warning('Tải video thất bại: ' + (result?.error || 'Không thể tải từ đường dẫn này.'));
                    }
                })
                .catch((err: any) => {
                    this.toastr.warning('Tải video thất bại: ' + (err?.message || err));
                });
            return;
        }

        this._youtubeService
            .download({
                URLS: url,
                quanlity: this.quanlity,
                username: this.user.name,
            })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (results) => {
                    if (results && results.success) {
                        this.toastr.success('Tải video về thành công!');
                    } else {
                        this.toastr.warning('Tải video thất bại.');
                    }
                },
                error: (e: any) => {
                    this.toastr.warning('Tải video thất bại.');
                },
                complete: () => { },
            });
    }

    downloadImage(url: string) {
        this.http.get(url, { responseType: 'blob' }).subscribe(
            (blob) => {
                // Create a link element
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `${uuid.v4()}`; // Set the download filename

                // Append link to the body, click it, and then remove it
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            },
            (error) => {
                console.error('Error downloading the image: ', error);
            },
        );
    }

    autoPost() {
        this.alert({
            title: 'Phần mềm tự động tạo bài viết',
            message: `Hệ thống tìm thấy ${this.totalElements} post(s) có thể tạo bài viết trên website ${this.sitemapForm.controls['domain1'].value['domain']}.`,
            confirm: 'Bắt đầu ngay',
            cb: () => {
                localStorage.removeItem('auto_create_content_the_last_id');
                this.sharedService.trigger(
                    this.sitemapForm.value,
                    this.totalElements,
                    this.categories,
                ); // kích hoạt sự kiện
            },
        });
    }

    /**
     * Constructor
     */
    constructor(
        private http: HttpClient,
        private _crawlService: CrawlService,
        private _activatedRoute: ActivatedRoute,
        private _formBuilder: UntypedFormBuilder,
        private toastr: ToastrService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _youtubeService: YoutubeService,
        private _wordpressService: WordpressService,
        private sharedService: SharedService,
        private _blogService: BlogService,
        private _h: HelperService,
        private cd: ChangeDetectorRef,
        private _domainService: DomainService,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private _router: Router,
        private titleService: Title,
        private _genaiService: GenaiService
    ) {
        this.titleService.setTitle(
            `lấy post từ nhóm facebook | ai.type - công cụ tạo content`,
        );

        this.sitemapForm = this._formBuilder.group({
            collection: [null, Validators.required], // chọn collection
            domain: ['', Validators.required], // link chọn để quét bài
            domain1: [null, Validators.required], // đối tượng domain để post bài lên
            domain2: ['', Validators.required], // domain tham chiếu
            titledomain2: ['', Validators.required], // title tham chiếu
            autocreatenode: [true, Validators.required],
            publish: [false, Validators.required],
            createmore100nodes: [false, Validators.required],
            createthumbnail: [false, Validators.required],
            createvideo: [false, Validators.required],
            autopost: [false, Validators.required],
            length: [3, Validators.required],
            filterQuery: [''],
        });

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

                // lấy domain
                this.getDomains();

                // lấy bộ sưu tập
                this.linkCollections();


            });

        // sau khi đã vào đây rồi thì ko còn thông báo nữa
        localStorage.removeItem('auto_create_content_the_last_id');

        // Nhận phản hồi, theo dõi hoạt động từ main process
        if ((window as any).electron) { this.unsubscribeRes = (window as any).electron.onToolsResponse(
            (data: { action: string; success: any; posts?: any; error?: string; skippedByFilter?: number; filterQuery?: string }) => {
                if (data.action === 'facebook-crawl-stream' && data.success) {
                    if (data && data.posts && data.posts.length > 0) {
                        console.log('Realtime post:', data.posts[0]);

                        // Cập nhật bảng
                        this.rows = [...data.posts, ...this.rows];
                        this.selected = [...data.posts, ...this.selected];

                        this.totalElements = this.rows.length;
                        this.totalDisplayCount = this.rows.filter(
                            (row) => !row.isHeader,
                        ).length;

                        // Tự động lưu
                        this.storePost([...data.posts]);

                        this.cd.markForCheck();
                    }
                }
                else if (data.action === 'facebook-crawl') {
                    this.loading = false;
                    if (data.success) {
                        const count = Array.isArray(data.posts) ? data.posts.length : 0;
                        const skipped = Number(data.skippedByFilter || 0);
                        if (data.filterQuery) {
                            this.toastr.success(
                                `Hoàn tất quét Facebook! Đã lấy ${count} bài khớp bộ lọc "${data.filterQuery}"${skipped > 0 ? ` (bỏ qua ${skipped} bài không khớp)` : ''}.`
                            );
                        } else {
                            this.toastr.success(`Hoàn tất quét Facebook! Đã lấy ${count} bài viết.`);
                        }
                    } else {
                        this.toastr.error(data.error || 'Không thể quét bài viết Facebook.');
                    }
                    this.cd.markForCheck();
                }
            },
        ); }

        // Nhận phản hồi log từ main process (KHÔNG tắt loading khi mới nhận log tiến độ)
        if ((window as any).electron) { this.unsubscribeLog = (window as any).electron.onToolsLog(
            (msg: any) => {
                console.log('Log từ main:', msg);
                this.cd.markForCheck();
            },
        ); }
    }

    ngAfterContentChecked(): void { }

    /**
     * On init
     */
    ngOnInit(): void {
        this.chatgptForm = this._formBuilder.group({
            chatgpt: [''],
        });

        // Subscribe to query params change
        this._activatedRoute.queryParams
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((queryParams) => {
                // Store the query params
                this.queryParams = queryParams;

                // lam moi lai giao dien
                this.cd.markForCheck();
            });

        // Lấy đúng cổng media cục bộ đang chạy từ Electron (Dev 15454 / Production 5454)
        const electronBridge = (window as any)?.electron;
        if (electronBridge?.getLocalMediaPort) {
            electronBridge.getLocalMediaPort().then((port: any) => {
                const p = Number(port);
                if (p > 0) {
                    this.localMediaPort = p;
                    if (this.currentPreviewSourceRow) {
                        this.previewNow(this.currentPreviewSourceRow);
                    }
                }
            }).catch(() => {});
        }

        // Đọc dữ liệu từ localStorage khi load trang
        const savedTrend = localStorage.getItem('trend_analysis_result');
        if (savedTrend) {
            try {
                this.trendResult = JSON.parse(savedTrend);
            } catch (e) {
                console.error('Lỗi parse dữ liệu trend', e);
            }
        }
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        if (this.unsubscribeLog) this.unsubscribeLog();
        if (this.unsubscribeRes) this.unsubscribeRes();

        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: message
                ? message
                : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại',
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        dialogRef.afterClosed().subscribe((_) => {
            this._router.navigate(['/sign-out']);
        });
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
