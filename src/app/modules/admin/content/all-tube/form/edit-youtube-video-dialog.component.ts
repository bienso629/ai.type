import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    OnInit,
    ViewEncapsulation,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { GenaiService } from 'app/genai.service';
import { getSettings } from 'app/_services/user-settings.service';

export interface EditYoutubeVideoDialogData {
    videoId: string;
    title: string;
    description?: string;
    thumbnailUrl?: string;
    channelTitle?: string;
}

export interface YoutubeVideoFrame {
    label: string;
    timestampSec?: number;
    reason?: string;
    reasonLabel?: string;
    changeScore?: number;
    segmentIndex?: number | null;
    segmentText?: string;
    mimeType: string;
    base64: string;
}

interface PromptPreset {
    id: string;
    label: string;
    prompt: string;
}

const CUSTOM_PROMPT_STORAGE_KEY = 'ai_type_yt_edit_custom_prompt_v1';

@Component({
    selector: 'edit-youtube-video-dialog',
    templateUrl: './edit-youtube-video-dialog.component.html',
    styleUrls: ['./edit-youtube-video-dialog.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class EditYoutubeVideoDialogComponent implements OnInit {
    videoId: string = '';
    thumbnailUrl: string = '';

    // Trạng thái OAuth YouTube (đọc từ Cài đặt > Tài khoản)
    authChecking: boolean = false;
    authLoggingIn: boolean = false;
    isOAuthConfigured: boolean = false;
    isAuthenticated: boolean = false;
    authChannelId: string = '';
    authChannelTitle: string = '';
    authChannelAvatar: string = '';
    authWarning: string = '';

    // Ngữ cảnh trích xuất từ video
    isExtractingContext: boolean = false;
    contextError: string = '';
    durationSec: number = 0;
    viewCount: number = 0;
    channelTitle: string = '';
    videoChannelId: string = '';
    categoryId: string = '';
    chapters: Array<{ start_time: number; title: string }> = [];
    transcript: string = '';
    transcriptLang: string = '';
    transcriptSource: string = '';
    frames: YoutubeVideoFrame[] = [];
    frameSource: string = '';
    showTranscriptPreview: boolean = false;

    // Dữ liệu gốc để so sánh / khôi phục
    originalTitle: string = '';
    originalDescription: string = '';
    originalTags: string[] = [];
    originalPrivacyStatus: string = '';

    // Dữ liệu đang chỉnh sửa
    title: string = '';
    description: string = '';
    tagsText: string = '';
    privacyStatus: string = '';

    // AI & Custom Prompt
    customPrompt: string = '';
    includeVideoFrames: boolean = true;
    keepOriginalLinks: boolean = true;
    isGeneratingAi: boolean = false;
    aiVideoSummary: string = '';

    // Trạng thái lưu lên YouTube
    isUpdatingYoutube: boolean = false;
    updateError: string = '';
    hasUpdatedSuccessfully: boolean = false;

    readonly promptPresets: PromptPreset[] = [
        {
            id: 'seo',
            label: 'Chuẩn SEO YouTube',
            prompt:
                'Tối ưu chuẩn SEO YouTube bằng tiếng Việt: viết tiêu đề hấp dẫn, chứa từ khóa chính tự nhiên (60-90 ký tự); viết mô tả rõ ràng gồm mở đầu cuốn hút, tóm tắt nội dung chính trong video, lời kêu gọi đăng ký kênh và 3-5 hashtag liên quan ở cuối; đề xuất 10-15 thẻ tag sát chủ đề.',
        },
        {
            id: 'ctr',
            label: 'Tăng CTR thu hút',
            prompt:
                'Viết tiêu đề giàu cảm xúc, nhấn mạnh điểm nổi bật nhất trong video để tăng tỷ lệ nhấp (CTR) nhưng trung thực với nội dung thật; mô tả mạch lạc kèm 1 câu hỏi gợi mở kích thích người xem bình luận; chọn các thẻ tag có lượng tìm kiếm cao.',
        },
        {
            id: 'concise',
            label: 'Ngắn gọn & Chuyên nghiệp',
            prompt:
                'Viết lại tiêu đề súc tích, chuyên nghiệp, dễ hiểu; mô tả ngắn gọn 2-3 đoạn đi thẳng vào nội dung chính và giá trị mang lại cho người xem; thẻ tag gọn gàng, chính xác.',
        },
        {
            id: 'shorts',
            label: 'Chuẩn YouTube Shorts',
            prompt:
                'Tối ưu cho YouTube Shorts: tiêu đề cực ngắn dưới 65 ký tự kèm #Shorts; mô tả ngắn 2-3 dòng bắt mắt kèm 4-5 hashtag dễ lên đề xuất; 8-10 thẻ tag ngắn gọn.',
        },
    ];

    constructor(
        public dialogRef: MatDialogRef<EditYoutubeVideoDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public data: EditYoutubeVideoDialogData,
        private _genaiService: GenaiService,
        private _toastr: ToastrService,
        private _cd: ChangeDetectorRef,
        private _router: Router,
    ) {
        this.videoId = (data?.videoId || '').trim();
        this.originalTitle = (data?.title || '').trim();
        this.originalDescription = (data?.description || '').trim();
        this.title = this.originalTitle;
        this.description = this.originalDescription;
        this.thumbnailUrl =
            data?.thumbnailUrl ||
            (this.videoId ? `https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg` : '');
        this.channelTitle = data?.channelTitle || '';
    }

    ngOnInit(): void {
        try {
            const savedPrompt = localStorage.getItem(CUSTOM_PROMPT_STORAGE_KEY);
            this.customPrompt = savedPrompt && savedPrompt.trim()
                ? savedPrompt
                : this.promptPresets[0].prompt;
        } catch (_) {
            this.customPrompt = this.promptPresets[0].prompt;
        }

        this.checkYouTubeAuth();
        this.loadVideoContext();
    }

    private get _electronBridge(): any {
        if (typeof window === 'undefined') return null;
        return (window as any).electronAPI || (window as any).electron || null;
    }

    get isDesktopApp(): boolean {
        return !!this._electronBridge?.youtubeExtractVideoContext;
    }

    get parsedTags(): string[] {
        return String(this.tagsText || '')
            .split(/[,\n]+/)
            .map((t) => t.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
    }

    get tagsCharCount(): number {
        return this.parsedTags.reduce((acc, t) => acc + (t.includes(' ') ? t.length + 3 : t.length + 1), 0);
    }

    get isChannelMismatch(): boolean {
        return !!(
            this.isAuthenticated &&
            this.authChannelId &&
            this.videoChannelId &&
            this.authChannelId !== this.videoChannelId
        );
    }

    formatDuration(sec: number): string {
        const total = Math.max(0, Math.round(Number(sec || 0)));
        if (!total) return '';
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        if (h > 0) {
            return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${m}:${String(s).padStart(2, '0')}`;
    }

    onCustomPromptChange(): void {
        try {
            localStorage.setItem(CUSTOM_PROMPT_STORAGE_KEY, this.customPrompt || '');
        } catch (_) {}
    }

    applyPreset(preset: PromptPreset): void {
        this.customPrompt = preset.prompt;
        this.onCustomPromptChange();
        this._cd.markForCheck();
    }

    private _getAccountOAuthPayload(): { clientId: string; clientSecret: string } {
        const settings: any = getSettings() || {};
        return {
            clientId: String(settings.googleOAuthClientId || '').trim(),
            clientSecret: String(settings.googleOAuthClientSecret || '').trim(),
        };
    }

    openAccountOAuthSettings(): void {
        this.dialogRef.close({ updated: this.hasUpdatedSuccessfully });
        this._router.navigate(['/settings'], { queryParams: { tab: 'account' } });
    }

    async checkYouTubeAuth(): Promise<void> {
        const bridge = this._electronBridge;
        const oauthCfg = this._getAccountOAuthPayload();
        this.isOAuthConfigured = !!(oauthCfg.clientId && oauthCfg.clientSecret);
        if (!bridge?.youtubeOAuthStatus) {
            this._cd.markForCheck();
            return;
        }
        this.authChecking = true;
        this._cd.markForCheck();
        try {
            const res = await bridge.youtubeOAuthStatus(oauthCfg);
            this.isOAuthConfigured = res?.configured !== undefined ? !!res.configured : this.isOAuthConfigured;
            this.isAuthenticated = !!res?.authenticated;
            this.authChannelId = res?.channelId || '';
            this.authChannelTitle = res?.channelTitle || '';
            this.authChannelAvatar = res?.channelAvatar || '';
            this.authWarning = res?.warning || res?.error || '';
        } catch (err: any) {
            this.authWarning = err?.message || 'Không thể kiểm tra trạng thái kết nối YouTube.';
        } finally {
            this.authChecking = false;
            this._cd.markForCheck();
        }
    }

    async loginYouTube(): Promise<boolean> {
        const bridge = this._electronBridge;
        if (!bridge?.youtubeOAuthLogin) {
            this._toastr.warning('Vui lòng dùng ứng dụng Desktop để kết nối tài khoản YouTube.');
            return false;
        }
        const oauthCfg = this._getAccountOAuthPayload();
        if (!oauthCfg.clientId || !oauthCfg.clientSecret) {
            this.isOAuthConfigured = false;
            this._toastr.warning('Vui lòng nhập Google OAuth Client ID và Client Secret trong Cài đặt > Tài khoản trước.');
            this._cd.markForCheck();
            return false;
        }
        this.authLoggingIn = true;
        this.authWarning = '';
        this.updateError = '';
        this._cd.markForCheck();
        this._toastr.info('Đã mở trình duyệt để đăng nhập Google và cấp quyền quản lý kênh YouTube...');
        try {
            const res = await bridge.youtubeOAuthLogin(oauthCfg);
            if (res?.success && res?.authenticated) {
                this.isOAuthConfigured = true;
                this.isAuthenticated = true;
                this.authChannelId = res.channelId || '';
                this.authChannelTitle = res.channelTitle || 'Đã kết nối YouTube';
                this.authChannelAvatar = res.channelAvatar || '';
                this.authWarning = res.warning || '';
                this._toastr.success(`Đã kết nối kênh YouTube: ${this.authChannelTitle}`);
                this._cd.markForCheck();
                return true;
            }
            const msg = res?.error || 'Không thể kết nối tài khoản YouTube.';
            this.authWarning = msg;
            this._toastr.error(msg);
            return false;
        } catch (err: any) {
            const msg = err?.message || 'Lỗi xác thực YouTube.';
            this.authWarning = msg;
            this._toastr.error(msg);
            return false;
        } finally {
            this.authLoggingIn = false;
            this._cd.markForCheck();
        }
    }

    async logoutYouTube(): Promise<void> {
        const bridge = this._electronBridge;
        if (!bridge?.youtubeOAuthLogout) return;
        try {
            await bridge.youtubeOAuthLogout();
            this.isAuthenticated = false;
            this.authChannelId = '';
            this.authChannelTitle = '';
            this.authChannelAvatar = '';
            this.authWarning = '';
            this._toastr.info('Đã ngắt kết nối tài khoản YouTube.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không thể đăng xuất.');
        } finally {
            this._cd.markForCheck();
        }
    }

    async loadVideoContext(): Promise<void> {
        const bridge = this._electronBridge;
        if (!bridge?.youtubeExtractVideoContext || !this.videoId) {
            return;
        }
        this.isExtractingContext = true;
        this.contextError = '';
        this._cd.markForCheck();

        try {
            const settings = getSettings() || {};
            const oauthCfg = this._getAccountOAuthPayload();
            const res = await bridge.youtubeExtractVideoContext({
                videoId: this.videoId,
                customCookies: settings.customCookies || '',
                includeFrames: true,
                ...oauthCfg,
            });

            if (res && res.success) {
                if (res.bestThumbnailUrl) {
                    this.thumbnailUrl = res.bestThumbnailUrl;
                }
                if (res.title) {
                    const userHasNotEditedTitle = !this.title || this.title === this.originalTitle;
                    this.originalTitle = res.title;
                    if (userHasNotEditedTitle) this.title = res.title;
                }
                if (res.description !== undefined) {
                    const userHasNotEditedDesc = !this.description || this.description === this.originalDescription;
                    this.originalDescription = res.description || '';
                    if (userHasNotEditedDesc) this.description = this.originalDescription;
                }
                if (Array.isArray(res.tags)) {
                    const userHasNotEditedTags = !this.tagsText || this.tagsText === this.originalTags.join(', ');
                    this.originalTags = res.tags;
                    if (userHasNotEditedTags) this.tagsText = res.tags.join(', ');
                }
                this.categoryId = res.categoryId || this.categoryId;
                this.originalPrivacyStatus = res.privacyStatus || '';
                if (!this.privacyStatus && res.privacyStatus) {
                    this.privacyStatus = res.privacyStatus;
                }
                this.channelTitle = res.channelTitle || this.channelTitle;
                this.videoChannelId = res.channelId || '';
                this.durationSec = Number(res.duration || 0);
                this.viewCount = Number(res.viewCount || 0);
                this.chapters = Array.isArray(res.chapters) ? res.chapters : [];
                this.transcript = res.transcript || '';
                this.transcriptLang = res.transcriptLang || '';
                this.transcriptSource = res.transcriptSource || '';
                this.frames = Array.isArray(res.frames) ? res.frames : [];
                this.frameSource = res.frameSource || '';
            } else {
                this.contextError = res?.error || 'Không thể đọc metadata chi tiết của video.';
            }
        } catch (err: any) {
            this.contextError = err?.message || 'Lỗi khi trích xuất dữ liệu video.';
        } finally {
            this.isExtractingContext = false;
            this._cd.markForCheck();
        }
    }

    async generateWithAI(): Promise<void> {
        if (this.isGeneratingAi) return;
        this.isGeneratingAi = true;
        this.updateError = '';
        this._cd.markForCheck();

        try {
            const chapterLines = this.chapters.length > 0
                ? this.chapters.map((c) => `- ${this.formatDuration(c.start_time)}: ${c.title}`).join('\n')
                : '(Không có chương)';

            const transcriptBlock = this.transcript
                ? `PHỤ ĐỀ / LỜI THOẠI VIDEO (${this.transcriptSource || 'phụ đề'}, ngôn ngữ: ${this.transcriptLang || 'auto'}):\n${this.transcript}`
                : 'PHỤ ĐỀ / LỜI THOẠI VIDEO: Không có phụ đề. Hãy quan sát thật kỹ các ảnh khung hình trích xuất từ video đính kèm cùng tiêu đề/mô tả gốc để nhận diện chính xác nội dung video.';

            const userCustomInstruction = (this.customPrompt || '').trim()
                || this.promptPresets[0].prompt;

            const keepLinksRule = this.keepOriginalLinks
                ? '- Nếu mô tả gốc có đường dẫn website, mạng xã hội, thông tin liên hệ hoặc credit hợp lệ, hãy giữ lại gọn gàng ở phần cuối mô tả mới.'
                : '- Không bắt buộc giữ lại nội dung/liên kết cũ nếu không phù hợp.';

            const promptText = `Bạn là chuyên gia tối ưu nội dung và SEO YouTube giàu kinh nghiệm.
Hãy viết lại Tiêu đề (title), Mô tả (description) và Thẻ từ khóa (tags) cho video YouTube dưới đây dựa trên:
1) Tiêu đề gốc & thông tin hiện có của video
2) Nội dung thực tế của video (phụ đề lời thoại và/hoặc các khung hình chụp xuyên suốt video đính kèm)
3) Yêu cầu tùy chỉnh (Custom Prompt) của người dùng

=== THÔNG TIN HIỆN TẠI CỦA VIDEO ===
- Video ID: ${this.videoId}
- Kênh: ${this.channelTitle || '(không rõ)'}
- Thời lượng: ${this.formatDuration(this.durationSec) || '(không rõ)'}
- Tiêu đề gốc: ${this.originalTitle || this.title || '(chưa có)'}
- Mô tả gốc:
${this.originalDescription || '(trống)'}
- Thẻ tags gốc: ${this.originalTags.length > 0 ? this.originalTags.join(', ') : '(trống)'}
- Phân đoạn / Chapters:
${chapterLines}

=== NỘI DUNG VIDEO ===
${transcriptBlock}

=== YÊU CẦU TÙY CHỈNH (CUSTOM PROMPT) ===
${userCustomInstruction}

=== RÀNG BUỘC KỸ THUẬT YOUTUBE BẮT BUỘC ===
- "title": Bắt buộc tối đa 98 ký tự, KHÔNG chứa ký tự "<" hoặc ">". Không bịa đặt chi tiết sai lệch so với nội dung video.
- "description": Bắt buộc tối đa 4800 ký tự, trình bày sạch sẽ bằng xuống dòng tự nhiên, KHÔNG chứa "<" hoặc ">", KHÔNG dùng cú pháp Markdown như **đậm** hay ## tiêu đề (vì YouTube không render Markdown).
${keepLinksRule}
- "tags": Mảng 8 đến 18 chuỗi ngắn gọn, sát nội dung video, KHÔNG chứa "<", ">", dấu "#" hay dấu phẩy; tổng độ dài các tag <= 450 ký tự.
- "videoSummary": Tóm tắt ngắn 1-2 câu những gì bạn hiểu được từ phụ đề và hình ảnh của video.

ĐỊNH DẠNG ĐẦU RA DUY NHẤT:
Chỉ trả về đúng 1 JSON object hợp lệ (không bọc markdown code block, không giải thích ngoài JSON):
{
  "videoSummary": "...",
  "title": "...",
  "description": "...",
  "tags": ["tag 1", "tag 2"]
}`;

            const parts: any[] = [{ text: promptText }];
            if (this.includeVideoFrames && this.frames.length > 0) {
                for (const frame of this.frames.slice(0, 4)) {
                    if (frame.base64) {
                        parts.push({
                            inlineData: {
                                mimeType: frame.mimeType || 'image/jpeg',
                                data: frame.base64,
                            },
                        });
                    }
                }
            }

            const response: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts }],
            });

            const rawText = String(response?.text || '').trim();
            if (!rawText) {
                throw new Error('AI không trả về nội dung. Vui lòng thử lại.');
            }

            const parsed = this._parseAiJson(rawText);
            if (!parsed || (!parsed.title && !parsed.description)) {
                throw new Error('Phản hồi của AI không đúng định dạng JSON dự kiến. Hãy thử bấm tạo lại.');
            }

            if (parsed.title) {
                this.title = String(parsed.title).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
            }
            if (parsed.description !== undefined) {
                this.description = String(parsed.description).replace(/[<>]/g, '').trim().slice(0, 5000);
            }
            if (Array.isArray(parsed.tags)) {
                const cleanTags = parsed.tags
                    .map((t: any) => String(t || '').replace(/[<>"#]/g, '').trim())
                    .filter(Boolean);
                this.tagsText = cleanTags.join(', ');
            } else if (typeof parsed.tags === 'string' && parsed.tags.trim()) {
                this.tagsText = parsed.tags.trim();
            }
            if (parsed.videoSummary) {
                this.aiVideoSummary = String(parsed.videoSummary).trim();
            }

            this._toastr.success('AI đã viết lại tiêu đề, mô tả và thẻ tags cho video.');
        } catch (err: any) {
            console.error('[EditYoutubeVideoDialog] AI error:', err);
            this._toastr.error(err?.message || 'Không thể tạo nội dung bằng AI.');
        } finally {
            this.isGeneratingAi = false;
            this._cd.markForCheck();
        }
    }

    private _parseAiJson(raw: string): any {
        const cleaned = raw
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```\s*$/i, '')
            .trim();
        try {
            return JSON.parse(cleaned);
        } catch (_) {}

        const startIdx = cleaned.indexOf('{');
        const endIdx = cleaned.lastIndexOf('}');
        if (startIdx >= 0 && endIdx > startIdx) {
            const candidate = cleaned.slice(startIdx, endIdx + 1);
            try {
                return JSON.parse(candidate);
            } catch (_) {}
        }
        return null;
    }

    restoreOriginal(field: 'title' | 'description' | 'tags'): void {
        if (field === 'title') this.title = this.originalTitle;
        else if (field === 'description') this.description = this.originalDescription;
        else if (field === 'tags') this.tagsText = this.originalTags.join(', ');
        this._cd.markForCheck();
    }

    async copyText(value: string, label: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(value || '');
            this._toastr.success(`Đã sao chép ${label}.`);
        } catch (_) {
            this._toastr.warning('Không thể truy cập clipboard.');
        }
    }

    extractFirstUrl(text: string): string {
        const match = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
        if (!match) return '';
        return match[0].replace(/[.,;)]+$/, '');
    }

    async openExternalUrl(url: string): Promise<void> {
        if (!url) return;
        const bridge = this._electronBridge;
        if (bridge?.launchChromeAppTool) {
            await bridge.launchChromeAppTool({ url });
        } else {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    }

    async openYoutubeWatch(): Promise<void> {
        const url = `https://www.youtube.com/watch?v=${this.videoId}`;
        const bridge = this._electronBridge;
        if (bridge?.launchChromeAppTool) {
            await bridge.launchChromeAppTool({ url });
        } else {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    }

    async updateToYoutube(): Promise<void> {
        const bridge = this._electronBridge;
        if (!bridge?.youtubeUpdateVideo) {
            this._toastr.warning('Cập nhật trực tiếp lên YouTube chỉ hỗ trợ trên ứng dụng Desktop.');
            return;
        }
        const trimmedTitle = (this.title || '').trim();
        if (!trimmedTitle) {
            this._toastr.warning('Tiêu đề video không được để trống.');
            return;
        }
        if (trimmedTitle.length > 100) {
            this._toastr.warning('Tiêu đề YouTube không được vượt quá 100 ký tự.');
            return;
        }

        const oauthCfg = this._getAccountOAuthPayload();
        if (!oauthCfg.clientId || !oauthCfg.clientSecret) {
            this.isOAuthConfigured = false;
            this.updateError = 'Chưa cấu hình Google OAuth Client ID và Client Secret trong Cài đặt > Tài khoản.';
            this._toastr.warning(this.updateError);
            this._cd.markForCheck();
            return;
        }

        if (!this.isAuthenticated) {
            const ok = await this.loginYouTube();
            if (!ok) return;
        }

        this.isUpdatingYoutube = true;
        this.updateError = '';
        this._cd.markForCheck();

        try {
            const res = await bridge.youtubeUpdateVideo({
                videoId: this.videoId,
                title: trimmedTitle,
                description: this.description || '',
                tags: this.parsedTags,
                categoryId: this.categoryId || undefined,
                privacyStatus: this.privacyStatus || undefined,
                ...oauthCfg,
            });

            if (res && res.success) {
                this.hasUpdatedSuccessfully = true;
                this._toastr.success('Đã cập nhật nội dung video lên YouTube thành công!');
                this.dialogRef.close({
                    updated: true,
                    video: res.video || {
                        id: this.videoId,
                        title: trimmedTitle,
                        description: this.description,
                        tags: this.parsedTags,
                    },
                });
                return;
            }

            if (res?.needAuth) {
                this.isAuthenticated = false;
                this.authChannelId = '';
                this.authChannelTitle = '';
                this.authChannelAvatar = '';
            }
            const errMsg = res?.error || 'Không thể cập nhật video lên YouTube.';
            this.updateError = errMsg;
            this._toastr.error(errMsg);
        } catch (err: any) {
            const errMsg = err?.message || 'Lỗi khi gửi cập nhật lên YouTube.';
            this.updateError = errMsg;
            this._toastr.error(errMsg);
        } finally {
            this.isUpdatingYoutube = false;
            this._cd.markForCheck();
        }
    }

    close(): void {
        this.dialogRef.close({ updated: this.hasUpdatedSuccessfully });
    }
}
