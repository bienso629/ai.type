import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    NgZone,
    OnInit,
    ViewEncapsulation,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { DomSanitizer, SafeResourceUrl, Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { GenaiService } from 'app/genai.service';
import { CrawlService } from 'app/_services/crawl';
import { HelperService } from 'app/helper.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import {
    getSettings,
    isAutoSaveLocalEnabled,
} from 'app/_services/user-settings.service';
import { YoutubeVideoFrame } from './edit-youtube-video-dialog.component';
import { VideoTimelineDialogComponent } from 'app/modules/admin/content/ai-tts/tools/video-timeline-dialog.component';

export interface WriteYoutubeArticleDialogData {
    videoId: string;
    videoUrl: string;
    title: string;
    description?: string;
    thumbnailUrl?: string;
    channelTitle?: string;
    channelKey?: string;
    username: string;
    isPostCreated?: boolean;
    existingPostUuid?: string;
}

interface ArticleModeOption {
    id: 'analysis' | 'tutorial' | 'seo_blog' | 'summary' | 'storytelling';
    label: string;
    desc: string;
    defaultPrompt: string;
}

export interface YoutubeTranscriptSegment {
    index: number;
    startSec: number;
    endSec: number;
    timeLabel: string;
    endLabel: string;
    chapter?: string;
    text: string;
}

export interface WritingStyleOption {
    name: string;
    desc?: string;
}

const WRITE_ARTICLE_CUSTOM_PROMPT_KEY = 'ai_type_yt_write_article_custom_prompt_v1';
const WRITE_ARTICLE_MODE_KEY = 'ai_type_yt_write_article_mode_v1';
const WRITE_ARTICLE_STYLE_KEY = 'ai_type_yt_write_article_style_v1';

const DEFAULT_WRITING_STYLES: WritingStyleOption[] = [
    {
        name: 'Phong cách tự do',
        desc: 'Văn phong thoải mái, gần gũi, dễ tiếp cận với mọi đối tượng độc giả.',
    },
    {
        name: 'Phong cách nghiêm túc, chuyên nghiệp',
        desc: 'Sử dụng từ ngữ chuẩn mực, cấu trúc chặt chẽ, phù hợp nội dung chuyên sâu hoặc báo chí.',
    },
    {
        name: 'Phong cách hài hước, dí dỏm',
        desc: 'Lồng ghép yếu tố giải trí, cách diễn đạt thông minh, cuốn hút và tự nhiên.',
    },
    {
        name: 'Phong cách truyền cảm hứng',
        desc: 'Ngôn từ giàu cảm xúc, sắc nét, tạo động lực và kết nối mạnh mẽ với người đọc.',
    },
    {
        name: 'Phong cách kể chuyện (Storytelling)',
        desc: 'Dẫn dắt mạch truyện cuốn hút qua từng tình tiết, tạo kịch tính và sự đồng cảm.',
    },
];

@Component({
    selector: 'write-youtube-article-dialog',
    templateUrl: './write-youtube-article-dialog.component.html',
    styleUrls: ['./write-youtube-article-dialog.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [CrawlService],
    standalone: false,
})
export class WriteYoutubeArticleDialogComponent implements OnInit {
    videoId: string = '';
    videoUrl: string = '';
    thumbnailUrl: string = '';
    username: string = 'admin';
    channelKey: string = '';
    safeEmbedUrl: SafeResourceUrl | null = null;

    existingPostUuid: string = '';
    isPostAlreadyCreated: boolean = false;
    isLoadingExistingArticle: boolean = false;
    loadedFromExistingArticle: boolean = false;

    // Dữ liệu đa phương thức trích xuất từ video
    isExtractingContext: boolean = false;
    contextError: string = '';
    contextFromCache: boolean = false;
    videoTitle: string = '';
    videoDescription: string = '';
    videoTags: string[] = [];
    channelTitle: string = '';
    durationSec: number = 0;
    viewCount: number = 0;
    chapters: Array<{ start_time: number; title: string }> = [];
    transcript: string = '';
    transcriptSegments: YoutubeTranscriptSegment[] = [];
    transcriptLang: string = '';
    transcriptSource: string = '';
    frames: YoutubeVideoFrame[] = [];
    removedFrames: YoutubeVideoFrame[] = [];
    frameSource: string = '';
    extractStatusLabel: string = '';
    audioBase64: string = '';
    audioMimeType: string = '';

    includeVideoFrames: boolean = true;
    includeAudio: boolean = true;
    showSourceTranscript: boolean = false;

    readonly articleModes: ArticleModeOption[] = [
        {
            id: 'analysis',
            label: 'Bài phân tích chuyên sâu',
            desc: 'Phân tích luận điểm, bối cảnh, dẫn chứng từ lời nói và hình ảnh trong video',
            defaultPrompt:
                'Viết bài phân tích chuyên sâu, mạch lạc bằng tiếng Việt dựa sát vào tiêu đề, lời nói/âm thanh, phụ đề và diễn biến hình ảnh trong video. Nêu rõ bối cảnh, phân tích từng luận điểm quan trọng, dẫn chứng cụ thể trong video và rút ra bài học/nhận định giá trị cho người đọc.',
        },
        {
            id: 'tutorial',
            label: 'Bài hướng dẫn từng bước',
            desc: 'Chuyển nội dung thao tác và lời giảng trong video thành hướng dẫn thực hành rõ ràng',
            defaultPrompt:
                'Viết bài hướng dẫn thực hành từng bước (Step-by-Step) chi tiết, dễ làm theo bằng tiếng Việt dựa trên thao tác hiển thị trong video, âm thanh lời giảng và phụ đề. Trình bày rõ mục tiêu, chuẩn bị cần thiết, các bước thực hiện tuần tự, mẹo quan trọng và các lỗi cần tránh.',
        },
        {
            id: 'seo_blog',
            label: 'Bài chuẩn SEO Website',
            desc: 'Cấu trúc H2/H3 chuẩn SEO, mở bài thu hút, phân tích đầy đủ và kết luận',
            defaultPrompt:
                'Viết bài blog chuẩn SEO chuyên nghiệp bằng tiếng Việt từ nội dung video: mở bài thu hút nêu đúng vấn đề, triển khai các mục lớn (##) và mục nhỏ (###) rõ ràng, khai thác trọn vẹn thông tin từ lời thoại/âm thanh + hình ảnh trong video, bổ sung phần câu hỏi thường gặp (FAQ) ngắn gọn và kết luận súc tích.',
        },
        {
            id: 'summary',
            label: 'Tổng hợp & Đánh giá nhanh',
            desc: 'Tóm tắt trọng tâm, các ý chính và đánh giá thực tế ngắn gọn, súc tích',
            defaultPrompt:
                'Tổng hợp và đánh giá súc tích nội dung cốt lõi của video bằng tiếng Việt: tóm tắt nhanh nội dung chính, liệt kê các điểm nổi bật nhất được đề cập trong âm thanh và hình ảnh, kèm nhận xét khách quan giúp người đọc nắm bắt toàn bộ giá trị video trong vài phút.',
        },
        {
            id: 'storytelling',
            label: 'Viết thành 1 câu chuyện hay hơn',
            desc: 'Kể lại diễn biến, nhân vật và thông điệp video dưới dạng câu chuyện lôi cuốn, cảm xúc',
            defaultPrompt:
                'Chuyển hóa toàn bộ nội dung, tình huống, âm thanh lời thoại và diễn biến trong video thành một câu chuyện kể hấp dẫn, sâu sắc và truyền cảm hứng bằng tiếng Việt. Khắc họa rõ nét nhân vật/hoàn cảnh, tạo mạch truyện lôi cuốn có mở đầu gợi mở, nút thắt cao trào và bài học ý nghĩa đọng lại cho người đọc.',
        },
    ];

    selectedModeId: 'analysis' | 'tutorial' | 'seo_blog' | 'summary' | 'storytelling' = 'analysis';
    customPrompt: string = '';
    writingStyles: WritingStyleOption[] = [...DEFAULT_WRITING_STYLES];
    selectedWritingStyleName: string = '';

    // Kết quả bài viết AI tạo ra (cho phép chỉnh sửa trước khi lưu)
    isGeneratingAi: boolean = false;
    isSavingArticle: boolean = false;
    autoSavedInSession: boolean = false;
    isPreparingVideo: boolean = false;
    videoPrepLabel: string = '';
    generationStatus: string = '';
    errorMessage: string = '';

    articleTitle: string = '';
    articleSummary: string = '';
    articleKeywordsText: string = '';
    articleBodyMarkdown: string = '';

    private _extractPromise: Promise<void> | null = null;

    constructor(
        public dialogRef: MatDialogRef<WriteYoutubeArticleDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public data: WriteYoutubeArticleDialogData,
        private _genaiService: GenaiService,
        private _crawlService: CrawlService,
        private _h: HelperService,
        private _toastr: ToastrService,
        private _cd: ChangeDetectorRef,
        private _router: Router,
        private _matDialog: MatDialog,
        private _projectStore: ProjectStoreService,
        private _multiAccountService: MultiAccountService,
        private _titleService: Title,
        private _sanitizer: DomSanitizer,
        private _ngZone: NgZone,
    ) {
        this.videoId = String(data?.videoId || '').trim();
        this.videoUrl =
            String(data?.videoUrl || '').trim() ||
            (this.videoId ? `https://www.youtube.com/watch?v=${this.videoId}` : '');
        this.videoTitle = String(data?.title || '').trim();
        this.videoDescription = String(data?.description || '').trim();
        this.channelTitle = String(data?.channelTitle || '').trim();
        this.channelKey = String(data?.channelKey || '').trim();
        this.username = String(data?.username || 'admin').trim() || 'admin';
        this.thumbnailUrl =
            data?.thumbnailUrl ||
            (this.videoId ? `https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg` : '');
        this.existingPostUuid = String(data?.existingPostUuid || '').trim();
        this.isPostAlreadyCreated = Boolean(data?.isPostCreated || this.existingPostUuid);
        this._updateSafeEmbedUrl();
    }

    private _updateSafeEmbedUrl(): void {
        const id = (this.videoId || '').trim();
        if (!id) {
            this.safeEmbedUrl = null;
            return;
        }
        const embed = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&enablejsapi=1`;
        this.safeEmbedUrl = this._sanitizer.bypassSecurityTrustResourceUrl(embed);
    }

    ngOnInit(): void {
        try {
            const savedMode = localStorage.getItem(WRITE_ARTICLE_MODE_KEY) as any;
            if (savedMode && this.articleModes.some((m) => m.id === savedMode)) {
                this.selectedModeId = savedMode;
            }
            const savedPrompt = localStorage.getItem(WRITE_ARTICLE_CUSTOM_PROMPT_KEY);
            const activeMode = this.selectedMode;
            this.customPrompt =
                savedPrompt && savedPrompt.trim()
                    ? savedPrompt
                    : activeMode.defaultPrompt;
        } catch (_) {
            this.customPrompt = this.articleModes[0].defaultPrompt;
        }

        this._loadWritingStyles();
        this._extractPromise = this.loadVideoContext();
        if (this.existingPostUuid || this.isPostAlreadyCreated) {
            this.loadExistingArticle();
        }
    }

    async loadExistingArticle(): Promise<void> {
        const bridge = this._electronBridge;
        let targetUuid = (this.existingPostUuid || '').trim();
        this.isLoadingExistingArticle = true;
        this._cd.markForCheck();

        try {
            let article: any = null;

            // 1. Ưu tiên đọc tức thì từ SQLite cục bộ theo UUID
            if (targetUuid && bridge?.readLocalArticle) {
                try {
                    const localRes = await bridge.readLocalArticle({
                        uuid: targetUuid,
                        username: this.username,
                    });
                    if (localRes?.success && localRes.article && !localRes.is_encrypted) {
                        article = localRes.article;
                    }
                } catch (_) {}
            }

            // 2. Nếu chưa có UUID cụ thể nhưng video đã được đánh dấu -> tìm theo videoId trong local_articles
            if (!article && !targetUuid && this.videoId && bridge?.listLocalArticles && bridge?.readLocalArticle) {
                try {
                    const listRes = await bridge.listLocalArticles({
                        username: this.username,
                        keyword: this.videoId,
                        page: { pageNumber: 0, size: 10 },
                    });
                    const docs = Array.isArray(listRes?.data?.docs)
                        ? listRes.data.docs
                        : Array.isArray(listRes?.data)
                          ? listRes.data
                          : [];
                    const matched = docs.find((d: any) =>
                        String(d?.url || '').includes(this.videoId),
                    );
                    if (matched?.uuid) {
                        targetUuid = String(matched.uuid);
                        const readRes = await bridge.readLocalArticle({
                            uuid: targetUuid,
                            username: this.username,
                        });
                        if (readRes?.success && readRes.article && !readRes.is_encrypted) {
                            article = readRes.article;
                        }
                    }
                } catch (_) {}
            }

            // 3. Dự phòng: đọc từ server (khi bài viết lưu trên server và chưa có bản sao cục bộ)
            if (!article && targetUuid) {
                try {
                    const detailRes: any = await firstValueFrom(
                        this._crawlService.detail({
                            uuid: targetUuid,
                            username: this.username,
                        }),
                    );
                    if (detailRes?.success && detailRes.data && !detailRes.is_encrypted) {
                        article = detailRes.data;
                    }
                } catch (_) {}
            }

            // Không ghi đè nếu người dùng đã kịp bấm viết bài mới hoặc nhập nội dung
            if (article && !this.isGeneratingAi && !this.hasGeneratedArticle) {
                if (article.uuid) {
                    this.existingPostUuid = String(article.uuid);
                    this.isPostAlreadyCreated = true;
                }
                this.articleTitle = String(article.title || '').trim();
                this.articleSummary = String(
                    article.description || article.seo?.description?.text || '',
                ).trim();

                const kwList = Array.isArray(article.arr_keyword)
                    ? article.arr_keyword
                    : Array.isArray(article.tags)
                      ? article.tags
                      : [];
                this.articleKeywordsText = kwList
                    .map((k: any) => String(k || '').trim())
                    .filter(Boolean)
                    .join(', ');

                let mdBody = String(article.markdown || '').trim();
                if (!mdBody && Array.isArray(article.done) && article.done.length > 0) {
                    mdBody = this._htmlBlocksToMarkdown(article.done);
                } else if (!mdBody && typeof article.content === 'string' && article.content.trim()) {
                    mdBody = this._htmlBlocksToMarkdown([article.content]);
                }
                this.articleBodyMarkdown = mdBody;
                this.loadedFromExistingArticle = Boolean(this.articleTitle || this.articleBodyMarkdown);
            }
        } catch (err) {
            console.warn('[WriteYoutubeArticleDialog] Không tải được bài viết cũ:', err);
        } finally {
            this.isLoadingExistingArticle = false;
            this._cd.markForCheck();
        }
    }

    private _decodeHtmlEntities(str: string): string {
        return String(str || '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'");
    }

    private _htmlBlocksToMarkdown(blocks: string[]): string {
        const out: string[] = [];
        for (const raw of blocks || []) {
            if (!raw || typeof raw !== 'string') continue;
            let text = raw.trim();
            if (!text) continue;

            // Giữ cấu trúc tiêu đề, danh sách, định dạng in đậm/nghiêng trước khi gỡ thẻ HTML
            text = text
                .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n## $1\n\n')
                .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
                .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n')
                .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n\n#### $1\n\n')
                .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
                .replace(/<\/?(ul|ol)[^>]*>/gi, '\n')
                .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
                .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
                .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
                .replace(/<br\s*\/?>/gi, '\n')
                .replace(/<\/p>/gi, '\n\n')
                .replace(/<[^>]+>/g, '');

            text = this._decodeHtmlEntities(text)
                .replace(/[ \t]+\n/g, '\n')
                .replace(/\n{3,}/g, '\n\n')
                .trim();

            if (text) out.push(text);
        }
        return out.join('\n\n').trim();
    }

    private get _electronBridge(): any {
        if (typeof window === 'undefined') return null;
        return (window as any).electron || (window as any).electronAPI || null;
    }

    get selectedMode(): ArticleModeOption {
        return (
            this.articleModes.find((m) => m.id === this.selectedModeId) ||
            this.articleModes[0]
        );
    }

    get hasGeneratedArticle(): boolean {
        return Boolean(
            (this.articleTitle && this.articleTitle.trim()) ||
                (this.articleBodyMarkdown && this.articleBodyMarkdown.trim()),
        );
    }

    selectMode(mode: ArticleModeOption): void {
        const prevDefault = this.selectedMode.defaultPrompt.trim();
        const currentTrimmed = (this.customPrompt || '').trim();
        const wasUsingDefault =
            !currentTrimmed ||
            this.articleModes.some((m) => m.defaultPrompt.trim() === currentTrimmed) ||
            currentTrimmed === prevDefault;

        this.selectedModeId = mode.id;
        try {
            localStorage.setItem(WRITE_ARTICLE_MODE_KEY, mode.id);
        } catch (_) {}

        if (wasUsingDefault) {
            this.customPrompt = mode.defaultPrompt;
            this.onCustomPromptChange();
        }
        this._cd.markForCheck();
    }

    resetPromptToModeDefault(): void {
        this.customPrompt = this.selectedMode.defaultPrompt;
        this.onCustomPromptChange();
        this._cd.markForCheck();
    }

    get selectedWritingStyle(): WritingStyleOption | null {
        const name = String(this.selectedWritingStyleName || '').trim();
        if (!name) return null;
        return (
            this.writingStyles.find((s) => s && s.name === name) || {
                name,
                desc: '',
            }
        );
    }

    private _loadWritingStyles(): void {
        try {
            const cachedStyles = this._multiAccountService?.getItem('styles');
            if (Array.isArray(cachedStyles) && cachedStyles.length > 0) {
                const normalized: WritingStyleOption[] = cachedStyles
                    .filter((s: any) => s && String(s.name || '').trim())
                    .map((s: any) => ({
                        name: String(s.name).trim(),
                        desc: String(s.desc || s.description || '').trim(),
                    }));
                if (normalized.length > 0) {
                    this.writingStyles = normalized;
                }
            }
        } catch (_) {}

        try {
            const savedStyleName = localStorage.getItem(WRITE_ARTICLE_STYLE_KEY);
            if (savedStyleName !== null) {
                const trimmed = savedStyleName.trim();
                if (!trimmed || this.writingStyles.some((s) => s.name === trimmed)) {
                    this.selectedWritingStyleName = trimmed;
                } else {
                    this.selectedWritingStyleName = '';
                }
            }
        } catch (_) {}
    }

    onWritingStyleChange(): void {
        try {
            localStorage.setItem(
                WRITE_ARTICLE_STYLE_KEY,
                String(this.selectedWritingStyleName || '').trim(),
            );
        } catch (_) {}
        this._cd.markForCheck();
    }

    private _parseFallbackSegmentsFromTranscript(rawTranscript: string): YoutubeTranscriptSegment[] {
        const text = String(rawTranscript || '').trim();
        if (!text) return [];
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const out: YoutubeTranscriptSegment[] = [];
        for (const line of lines) {
            const m = line.match(/^\[(\d+:\d{2}(?::\d{2})?)(?:\s*-\s*(\d+:\d{2}(?::\d{2})?))?\]\s*(.+)$/);
            if (m) {
                out.push({
                    index: out.length + 1,
                    startSec: 0,
                    endSec: 0,
                    timeLabel: m[1],
                    endLabel: m[2] || m[1],
                    text: m[3].trim(),
                });
            } else {
                out.push({
                    index: out.length + 1,
                    startSec: 0,
                    endSec: 0,
                    timeLabel: '',
                    endLabel: '',
                    text: line,
                });
            }
        }
        return out;
    }

    onCustomPromptChange(): void {
        try {
            localStorage.setItem(WRITE_ARTICLE_CUSTOM_PROMPT_KEY, this.customPrompt || '');
        } catch (_) {}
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

    reloadVideoContext(): void {
        if (this.isExtractingContext || this.isGeneratingAi) return;
        this._extractPromise = this.loadVideoContext(true);
    }

    private _persistFramesToCache(): void {
        const bridge = this._electronBridge;
        if (!this.videoId || !bridge) return;
        const payload = {
            videoId: this.videoId,
            frames: this.frames,
        };
        if (bridge.youtubeUpdateVideoContextFrames) {
            bridge.youtubeUpdateVideoContextFrames(payload).catch(() => {});
        } else if (bridge.invoke) {
            bridge.invoke('youtube-update-video-context-frames', payload).catch(() => {});
        }
    }

    removeFrame(index: number, event?: MouseEvent): void {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (this.isExtractingContext || this.isGeneratingAi || this.isPreparingVideo) return;
        if (index < 0 || index >= this.frames.length) return;
        const [removed] = this.frames.splice(index, 1);
        if (removed) {
            this.removedFrames = [...this.removedFrames, removed];
        }
        this.frames = [...this.frames];
        if (this.frames.length === 0) {
            this.includeVideoFrames = false;
        }
        this._persistFramesToCache();
        this._cd.markForCheck();
    }

    restoreRemovedFrames(): void {
        if (this.removedFrames.length === 0 || this.isExtractingContext || this.isGeneratingAi) {
            return;
        }
        const merged = [...this.frames, ...this.removedFrames].sort(
            (a, b) => Number(a.timestampSec ?? 0) - Number(b.timestampSec ?? 0),
        );
        this.frames = merged;
        this.removedFrames = [];
        if (this.frames.length > 0) {
            this.includeVideoFrames = true;
        }
        this._persistFramesToCache();
        this._cd.markForCheck();
    }

    private _pickFramesForAi(maxCount: number = 24): YoutubeVideoFrame[] {
        const list = (this.frames || []).filter((f) => Boolean(f?.base64));
        if (list.length <= maxCount) return list;
        const selected: YoutubeVideoFrame[] = [];
        const step = (list.length - 1) / (maxCount - 1);
        const used = new Set<number>();
        for (let i = 0; i < maxCount; i++) {
            const idx = Math.min(list.length - 1, Math.round(i * step));
            if (!used.has(idx)) {
                used.add(idx);
                selected.push(list[idx]);
            }
        }
        return selected;
    }

    private async _prepareAiFrameInlineData(
        frame: YoutubeVideoFrame,
        maxDim: number = 1024,
    ): Promise<{ mimeType: string; data: string }> {
        const mimeType = frame.mimeType || 'image/jpeg';
        const rawBase64 = frame.base64;
        // Ảnh nhỏ sẵn (< 120KB base64) gửi trực tiếp không cần vẽ lại canvas
        if (!rawBase64 || rawBase64.length < 160000 || typeof document === 'undefined') {
            return { mimeType, data: rawBase64 };
        }
        return new Promise((resolve) => {
            try {
                const img = new Image();
                img.onload = () => {
                    try {
                        const iw = img.naturalWidth || img.width;
                        const ih = img.naturalHeight || img.height;
                        const longest = Math.max(iw, ih);
                        if (!iw || !ih || longest <= maxDim) {
                            return resolve({ mimeType, data: rawBase64 });
                        }
                        const ratio = maxDim / longest;
                        const cw = Math.max(1, Math.round(iw * ratio));
                        const ch = Math.max(1, Math.round(ih * ratio));
                        const canvas = document.createElement('canvas');
                        canvas.width = cw;
                        canvas.height = ch;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) return resolve({ mimeType, data: rawBase64 });
                        ctx.drawImage(img, 0, 0, cw, ch);
                        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                        const commaIdx = dataUrl.indexOf(',');
                        if (commaIdx > 0) {
                            return resolve({
                                mimeType: 'image/jpeg',
                                data: dataUrl.slice(commaIdx + 1),
                            });
                        }
                        resolve({ mimeType, data: rawBase64 });
                    } catch (_) {
                        resolve({ mimeType, data: rawBase64 });
                    }
                };
                img.onerror = () => resolve({ mimeType, data: rawBase64 });
                img.src = `data:${mimeType};base64,${rawBase64}`;
            } catch (_) {
                resolve({ mimeType, data: rawBase64 });
            }
        });
    }

    private _computeTargetAiSceneCount(durationSec: number): number {
        const dur = Math.max(0, Number(durationSec || 0));
        if (dur <= 0) return 12;
        if (dur <= 30) return 8;
        if (dur <= 90) return 12;
        if (dur <= 300) return 18;
        if (dur <= 900) return 26;
        if (dur <= 2100) return 34;
        return 40;
    }

    private _buildFallbackSceneTimestamps(targetCount: number): Array<{
        sec: number;
        label: string;
        reason: string;
        reasonLabel: string;
        segmentIndex: number | null;
        segmentText: string;
    }> {
        const dur = Math.max(10, Number(this.durationSec || 0));
        const segs = this.transcriptSegments || [];
        const chapters = this.chapters || [];
        const results: Array<{
            sec: number;
            label: string;
            reason: string;
            reasonLabel: string;
            segmentIndex: number | null;
            segmentText: string;
        }> = [];
        const usedSec = new Set<number>();

        const pushPoint = (
            secRaw: number,
            reason: string,
            reasonLabel: string,
            segIdx: number | null,
            segText: string,
        ) => {
            const sec = Math.max(0.5, Math.min(Math.max(1, dur - 0.5), Math.round(secRaw * 10) / 10));
            const key = Math.round(sec);
            if (usedSec.has(key)) return;
            usedSec.add(key);
            results.push({
                sec,
                label: this.formatDuration(sec) || `${Math.round(sec)}s`,
                reason,
                reasonLabel: String(reasonLabel || 'Phân cảnh').slice(0, 72),
                segmentIndex: segIdx,
                segmentText: String(segText || '').slice(0, 160),
            });
        };

        // Ưu tiên mốc đầu từng chương (nếu có)
        for (const ch of chapters) {
            if (results.length >= targetCount) break;
            const cSec = Number(ch?.start_time ?? 0);
            if (Number.isFinite(cSec) && cSec >= 0) {
                pushPoint(cSec + 1, 'chapter', ch.title || 'Chương mới', null, ch.title || '');
            }
        }

        // Bổ sung trải đều từ đầu đến cuối theo đoạn thoại
        const remaining = Math.max(0, targetCount - results.length);
        if (remaining > 0 && segs.length > 0) {
            for (let i = 0; i < remaining; i++) {
                const idx =
                    remaining === 1
                        ? 0
                        : Math.min(segs.length - 1, Math.round((i * (segs.length - 1)) / (remaining - 1)));
                const seg = segs[idx];
                const mid = (Number(seg.startSec || 0) + Number(seg.endSec || seg.startSec || 0)) / 2;
                pushPoint(mid, 'segment', seg.chapter || 'Đoạn nội dung', seg.index ?? idx, seg.text || '');
            }
        } else if (remaining > 0) {
            for (let i = 0; i < remaining; i++) {
                const ratio = remaining === 1 ? 0.1 : 0.02 + (0.94 * i) / (remaining - 1);
                pushPoint(dur * ratio, 'keyframe', 'Mốc thời gian', null, '');
            }
        }

        return results.sort((a, b) => a.sec - b.sec);
    }

    private async _selectSceneTimestampsWithAI(targetCount: number): Promise<{
        timestamps: Array<{
            sec: number;
            label: string;
            reason: string;
            reasonLabel: string;
            segmentIndex: number | null;
            segmentText: string;
        }>;
        usedAi: boolean;
    }> {
        const dur = Math.max(0, Number(this.durationSec || 0));
        const segs = this.transcriptSegments || [];
        const chapters = this.chapters || [];
        const fallback = this._buildFallbackSceneTimestamps(targetCount);
        if (dur <= 0 || (segs.length < 2 && chapters.length < 2)) {
            return { timestamps: fallback, usedAi: false };
        }

        try {
            // Đưa toàn bộ diễn biến từ 0:00 đến cuối video vào prompt (lấy mẫu đều nếu > 320 đoạn để không bao giờ bị cắt phần giữa/cuối)
            const maxLines = 320;
            const sampledSegs: YoutubeTranscriptSegment[] = [];
            if (segs.length <= maxLines) {
                sampledSegs.push(...segs);
            } else {
                const step = (segs.length - 1) / (maxLines - 1);
                const seen = new Set<number>();
                for (let i = 0; i < maxLines; i++) {
                    const idx = Math.min(segs.length - 1, Math.round(i * step));
                    if (!seen.has(idx)) {
                        seen.add(idx);
                        sampledSegs.push(segs[idx]);
                    }
                }
            }

            const timelineText = sampledSegs
                .map((s) => `[${this.formatDuration(s.startSec)} | ${Math.round(s.startSec)}s] (#${s.index}) ${String(s.text || '').replace(/\s+/g, ' ').slice(0, 140)}`)
                .join('\n');

            const chapterText =
                chapters.length > 0
                    ? chapters.map((c) => `- [${this.formatDuration(c.start_time)} | ${Math.round(c.start_time)}s] ${c.title}`).join('\n')
                    : '(Không chia chương)';

            const prompt = `Bạn là đạo diễn biên tập video & phân tích kịch bản chuyên nghiệp.
Hãy đọc TOÀN BỘ diễn biến video YouTube từ đầu đến cuối (${this.formatDuration(dur)}, ${Math.round(dur)} giây) và chọn ra **${targetCount} mốc thời gian quan trọng nhất** để chụp khung hình minh họa đầy đủ TỪNG PHÂN CẢNH.

Tiêu đề: ${this.videoTitle || '(Chưa rõ)'}
Chapters:
${chapterText}

Toàn bộ diễn biến lời thoại / phụ đề theo mốc thời gian:
${timelineText}

YÊU CẦU BẮT BUỘC:
1. Chọn đúng từ ${Math.max(6, targetCount - 4)} đến ${Math.min(44, targetCount + 2)} phân cảnh khác nhau, PHỦ ĐỀU từ mở đầu (0:00) -> diễn biến từng phần/sự kiện/nhân vật/bằng chứng/bước hướng dẫn -> cao trào -> kết thúc (gần ${Math.round(dur)}s).
2. TUYỆT ĐỐI KHÔNG dồn nhiều mốc vào vài phút đầu hoặc bỏ sót phần giữa/phần cuối video.
3. Mỗi mốc chọn khoảnh khắc nội dung hình ảnh rõ nét, chuyển sang bối cảnh/chủ đề/chi tiết mới.
4. Chỉ trả về DUY NHẤT JSON array hợp lệ theo schema:
[
  { "timestampSec": 18, "reasonLabel": "Tên phân cảnh ngắn gọn (3-8 từ)", "segmentIndex": 2 }
]`;

            const resp: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: {
                    maxOutputTokens: 8192,
                    temperature: 0.2,
                    responseMimeType: 'application/json',
                    skipTTS: true,
                    maxTurns: 1,
                } as any,
            });

            let rawText = '';
            if (typeof resp === 'string') rawText = resp;
            else if (resp?.text) rawText = typeof resp.text === 'function' ? resp.text() : resp.text;
            else if (resp?.candidates?.[0]?.content?.parts?.[0]?.text) {
                rawText = resp.candidates[0].content.parts[0].text;
            }

            const cleaned = String(rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
            let parsed: any = null;
            try {
                parsed = JSON.parse(cleaned);
            } catch (_) {
                const s = cleaned.indexOf('[');
                const e = cleaned.lastIndexOf(']');
                if (s >= 0 && e > s) {
                    parsed = JSON.parse(cleaned.slice(s, e + 1));
                }
            }
            const arr = Array.isArray(parsed)
                ? parsed
                : Array.isArray(parsed?.scenes)
                  ? parsed.scenes
                  : Array.isArray(parsed?.timestamps)
                    ? parsed.timestamps
                    : [];

            if (arr.length < 3) {
                return { timestamps: fallback, usedAi: false };
            }

            const minGap = Math.max(3, Math.floor(dur / (targetCount * 2.5)));
            const out: Array<{
                sec: number;
                label: string;
                reason: string;
                reasonLabel: string;
                segmentIndex: number | null;
                segmentText: string;
            }> = [];

            const findSeg = (secVal: number, hintIdx: number | null) => {
                if (hintIdx !== null) {
                    const hit = segs.find((s) => Number(s.index) === hintIdx);
                    if (hit) return hit;
                }
                let best: YoutubeTranscriptSegment | null = null;
                let bestDist = Infinity;
                for (const s of segs) {
                    const mid = (Number(s.startSec || 0) + Number(s.endSec || s.startSec || 0)) / 2;
                    const d = Math.abs(mid - secVal);
                    if (d < bestDist) {
                        bestDist = d;
                        best = s;
                    }
                }
                return best;
            };

            for (const item of arr) {
                const rawSec = Number(item?.timestampSec ?? item?.sec ?? item?.time);
                if (!Number.isFinite(rawSec)) continue;
                const clamped = Math.max(0.5, Math.min(Math.max(1, dur - 1.5), rawSec));
                if (out.some((x) => Math.abs(x.sec - clamped) < minGap)) continue;
                const hintIdx = Number.isFinite(Number(item?.segmentIndex)) ? Number(item.segmentIndex) : null;
                const matchedSeg = findSeg(clamped, hintIdx);
                out.push({
                    sec: Math.round(clamped * 10) / 10,
                    label: this.formatDuration(clamped) || `${Math.round(clamped)}s`,
                    reason: 'ai_scene',
                    reasonLabel: String(item?.reasonLabel || item?.label || matchedSeg?.chapter || 'Phân cảnh AI').trim().slice(0, 72),
                    segmentIndex: matchedSeg ? Number(matchedSeg.index) : hintIdx,
                    segmentText: String(matchedSeg?.text || '').slice(0, 160),
                });
            }

            if (out.length < 3) {
                return { timestamps: fallback, usedAi: false };
            }

            // Đảm bảo không bị khoảng trống lớn ở bất kỳ khúc nào (đầu/giữa/cuối)
            const bucketCount = Math.min(8, Math.max(4, Math.ceil(targetCount / 4)));
            const bucketSize = dur / bucketCount;
            for (let b = 0; b < bucketCount; b++) {
                const start = b * bucketSize;
                const end = (b + 1) * bucketSize;
                const hasPoint = out.some((p) => p.sec >= start && p.sec < end);
                if (!hasPoint) {
                    const anchor = fallback.find((f) => f.sec >= start && f.sec < end);
                    if (anchor && out.every((x) => Math.abs(x.sec - anchor.sec) >= minGap)) {
                        out.push(anchor);
                    }
                }
            }

            out.sort((a, b) => a.sec - b.sec);
            return {
                timestamps: out.slice(0, Math.min(44, targetCount + 6)),
                usedAi: true,
            };
        } catch (err) {
            console.warn('[WriteYoutubeArticleDialog] AI chọn phân cảnh lỗi, chuyển sang rải đều theo phụ đề:', err);
            return { timestamps: fallback, usedAi: false };
        }
    }

    async loadVideoContext(forceRefresh: boolean = false): Promise<void> {
        const bridge = this._electronBridge;
        if (!bridge?.youtubeExtractVideoContext || !this.videoId) {
            return;
        }
        this.isExtractingContext = true;
        this.extractStatusLabel = 'Đang trích xuất phụ đề, âm thanh & thông tin video...';
        this.contextError = '';
        this._cd.markForCheck();

        try {
            const settings: any = getSettings() || {};
            const res = await bridge.youtubeExtractVideoContext({
                videoId: this.videoId,
                customCookies: settings.customCookies || '',
                includeFrames: true,
                autoFrameCount: true,
                skipFramesIfTranscriptReady: true,
                includeAudio: true,
                forceRefresh,
                clientId: String(settings.googleOAuthClientId || '').trim(),
                clientSecret: String(settings.googleOAuthClientSecret || '').trim(),
            });

            if (res && res.success) {
                this.contextFromCache = Boolean(res.fromCache);
                if (res.bestThumbnailUrl) {
                    this.thumbnailUrl = res.bestThumbnailUrl;
                }
                if (res.title) this.videoTitle = res.title;
                if (res.description !== undefined && res.description) {
                    this.videoDescription = res.description;
                }
                if (Array.isArray(res.tags)) {
                    this.videoTags = res.tags;
                }
                if (res.channelTitle) this.channelTitle = res.channelTitle;
                this.durationSec = Number(res.duration || 0);
                this.viewCount = Number(res.viewCount || 0);
                this.chapters = Array.isArray(res.chapters) ? res.chapters : [];
                this.transcript = String(res.transcript || '').trim();
                this.transcriptSegments =
                    Array.isArray(res.transcriptSegments) && res.transcriptSegments.length > 0
                        ? res.transcriptSegments
                        : this._parseFallbackSegmentsFromTranscript(this.transcript);
                this.transcriptLang = res.transcriptLang || '';
                this.transcriptSource = res.transcriptSource || '';
                this.frames = Array.isArray(res.frames) ? res.frames : [];
                this.removedFrames = [];
                this.includeVideoFrames = this.frames.length > 0;
                this.frameSource = res.frameSource || '';
                this.audioBase64 = String(res.audioBase64 || '').trim();
                this.audioMimeType = res.audioMimeType || (this.audioBase64 ? 'audio/mp3' : '');

                const targetScenes = this._computeTargetAiSceneCount(this.durationSec);
                const hasNarrativeData = this.transcriptSegments.length >= 3 || this.chapters.length >= 2;
                const shouldRunAiScenes =
                    Boolean(bridge.youtubeExtractFramesAtTimestamps || bridge.invoke) &&
                    hasNarrativeData &&
                    (res.needsAiSceneExtraction === true || (!res.fromCache && this.frames.length < Math.min(4, targetScenes)));

                if (shouldRunAiScenes) {
                    this.extractStatusLabel = 'AI đang đọc kịch bản & chọn mốc từng phân cảnh...';
                    this._cd.markForCheck();

                    const { timestamps, usedAi } = await this._selectSceneTimestampsWithAI(targetScenes);
                    if (timestamps.length > 0) {
                        this.extractStatusLabel = `Đang chụp ${timestamps.length} khung hình theo ${usedAi ? 'phân cảnh AI' : 'mốc phụ đề'}...`;
                        this._cd.markForCheck();

                        const extractPayload = {
                            videoId: this.videoId,
                            timestamps,
                            duration: this.durationSec,
                            customCookies: settings.customCookies || '',
                            frameSource: usedAi ? 'ai_scenes' : 'segment_spread',
                            requestedCount: timestamps.length,
                        };
                        const frameRes = bridge.youtubeExtractFramesAtTimestamps
                            ? await bridge.youtubeExtractFramesAtTimestamps(extractPayload)
                            : await bridge.invoke('youtube-extract-frames-at-timestamps', extractPayload);

                        if (frameRes?.success && Array.isArray(frameRes.frames) && frameRes.frames.length > 0) {
                            this.frames = frameRes.frames;
                            this.frameSource = frameRes.frameSource || extractPayload.frameSource;
                            this.includeVideoFrames = true;
                        }
                    }
                }
            } else {
                this.contextError =
                    res?.error || 'Không trích xuất được dữ liệu nâng cao, sẽ dùng tiêu đề và mô tả sẵn có.';
            }
        } catch (err: any) {
            this.contextError =
                err?.message || 'Lỗi trích xuất dữ liệu video/audio, sẽ dùng thông tin sẵn có.';
        } finally {
            this.isExtractingContext = false;
            this.extractStatusLabel = '';
            this._cd.markForCheck();
        }
    }

    async generateArticle(): Promise<void> {
        if (this.isGeneratingAi) return;

        this.isGeneratingAi = true;
        this.errorMessage = '';
        this.generationStatus = this.isExtractingContext
            ? 'Đang hoàn tất trích xuất nội dung text, âm thanh và khung hình video...'
            : 'AI đang phân tích tiêu đề, nội dung text, âm thanh và hình ảnh video để viết bài...';
        this._cd.markForCheck();

        try {
            if (this._extractPromise) {
                await this._extractPromise;
            }

            this.generationStatus =
                'AI đang tổng hợp text + audio + video và biên soạn bài viết...';
            this._cd.markForCheck();

            const chapterText =
                this.chapters.length > 0
                    ? this.chapters
                          .map((c) => `- ${this.formatDuration(c.start_time)}: ${c.title}`)
                          .join('\n')
                    : '(Không chia chương)';

            const transcriptSection = this.transcript
                ? `=== PHỤ ĐỀ / LỜI THOẠI TRÍCH XUẤT CHI TIẾT THEO TỪNG ĐOẠN (${this.transcriptSegments.length > 0 ? `${this.transcriptSegments.length} đoạn, ` : ''}${this.transcriptSource || 'phụ đề'}, ngôn ngữ: ${this.transcriptLang || 'auto'}) ===\n${this.transcript.slice(0, 180000)}`
                : `=== PHỤ ĐỀ / LỜI THOẠI ===\n(Video không có phụ đề văn bản sẵn — hãy lắng nghe trực tiếp tệp âm thanh MP3 đính kèm và quan sát kỹ chuỗi khung hình video đính kèm để nắm trọn nội dung.)`;

            const modalityNotes: string[] = [
                '- Tiêu đề, mô tả gốc và phân đoạn (chapters) của video.',
            ];
            if (this.transcript) {
                modalityNotes.push('- Toàn bộ lời thoại/phụ đề văn bản của video.');
            }
            const attachFrames = this.includeVideoFrames && this.frames.length > 0;
            const attachAudio = this.includeAudio && Boolean(this.audioBase64);
            const aiFramesSource = attachFrames ? this._pickFramesForAi(24) : [];
            if (attachFrames && aiFramesSource.length > 0) {
                const tsLabels = aiFramesSource
                    .map((f) => {
                        const base = f.label || '';
                        const tag = f.reasonLabel
                            ? `${f.reasonLabel}${f.changeScore ? ` · khác ${f.changeScore}%` : ''}`
                            : '';
                        return base && tag ? `${base} (${tag})` : (base || tag);
                    })
                    .filter(Boolean)
                    .join(', ');
                modalityNotes.push(
                    `- ${aiFramesSource.length} khung hình chọn lọc theo chuyển cảnh & động tác khác nhau xuyên suốt video${tsLabels ? ` (các mốc: ${tsLabels})` : ''} (mỗi khung là một cảnh mới hoặc một tư thế/thao tác khác rõ rệt — hãy mô tả chính xác diễn biến tuần tự từng động tác/cảnh quay để thuận lợi dựng lại video tiếp theo).`,
                );
            }
            if (attachAudio) {
                modalityNotes.push(
                    '- Tệp âm thanh gốc (MP3) của video (hãy nghe kỹ giọng giảng giải, thuật ngữ, nhấn mạnh và nội dung thực tế trong âm thanh).',
                );
            }

            const userInstruction =
                (this.customPrompt || '').trim() || this.selectedMode.defaultPrompt;

            const activeWritingStyle = this.selectedWritingStyle;
            const writingStyleSection = activeWritingStyle
                ? `\n\n=== PHONG CÁCH VIẾT BẮT BUỘC ===\n- Tên phong cách: ${activeWritingStyle.name}${activeWritingStyle.desc ? `\n- Mô tả phong cách: ${activeWritingStyle.desc}` : ''}\nHãy áp dụng nhất quán giọng văn, nhịp điệu, cách dùng từ và cảm xúc đúng theo phong cách viết này xuyên suốt toàn bộ bài viết.`
                : '';

            const promptText = `Bạn là biên tập viên và chuyên gia phân tích nội dung đa phương thức hàng đầu.
Nhiệm vụ của bạn là viết một **${this.selectedMode.label}** chất lượng cao bằng tiếng Việt dựa trên toàn bộ dữ liệu thực tế của video YouTube dưới đây:
${modalityNotes.join('\n')}

=== THÔNG TIN VIDEO GỐC ===
- Tiêu đề video: ${this.videoTitle || '(Chưa rõ tiêu đề)'}
- Kênh YouTube: ${this.channelTitle || '(Chưa rõ)'}
- Đường dẫn: ${this.videoUrl}
- Thời lượng: ${this.formatDuration(this.durationSec) || '(Chưa rõ)'}
- Thẻ tags gốc: ${this.videoTags.length > 0 ? this.videoTags.join(', ') : '(Không có)'}
- Các mốc chương (Chapters):
${chapterText}
- Mô tả gốc của video:
${(this.videoDescription || '(Trống)').slice(0, 6000)}

${transcriptSection}

=== YÊU CẦU TÙY CHỈNH CỦA NGƯỜI DÙNG (CUSTOM PROMPT - ƯU TIÊN TUÂN THỦ) ===
${userInstruction}${writingStyleSection}

=== QUY TẮC TRÌNH BÀY BẮT BUỘC ===
1. Bám sát ĐẦY ĐỦ dữ liệu thật xuyên suốt từ đoạn đầu đến đoạn cuối của video (tuyệt đối không bỏ sót diễn biến phần giữa hay phần kết, không bịa đặt thông tin ngoài ngữ cảnh hoặc nói chung chung sáo rỗng).
2. Trình bày nội dung bài viết ("articleMarkdown") bằng Markdown chuẩn, rõ ràng, giàu chiều sâu:
   - Sử dụng "## " cho các tiêu đề phần lớn (H2) và "### " cho các mục nhỏ (H3).
   - Sử dụng danh sách gạch đầu dòng "- " hoặc đánh số "1. " cho các bước hướng dẫn / luận điểm liệt kê.
   - Sử dụng **in đậm** cho thuật ngữ hoặc ý quan trọng; chia đoạn ngắn gọn, dễ đọc.
   - KHÔNG lặp lại tiêu đề H1 ở dòng đầu của "articleMarkdown" (vì tiêu đề chính đã nằm riêng ở trường "articleTitle").
3. Trả về DUY NHẤT một đối tượng JSON hợp lệ theo đúng cấu trúc sau (không bọc trong markdown code fence, không giải thích ngoài JSON):
{
  "articleTitle": "Tiêu đề bài viết hấp dẫn, chuẩn nội dung",
  "summary": "Đoạn mô tả tóm tắt ngắn 2-3 câu (khoảng 140-220 ký tự) nêu bật giá trị bài viết",
  "keywords": ["từ khóa 1", "từ khóa 2", "từ khóa 3", "từ khóa 4", "từ khóa 5"],
  "articleMarkdown": "## Mở đầu / Tổng quan\\n\\nNội dung đoạn mở đầu...\\n\\n## Nội dung phân tích / Các bước chi tiết\\n\\n### Mục 1...\\n\\nNội dung chi tiết..."
}`;

            const preparedAiFrames = attachFrames
                ? await Promise.all(
                      aiFramesSource.map((frame) => this._prepareAiFrameInlineData(frame, 1024)),
                  )
                : [];

            const buildParts = (withAudio: boolean): any[] => {
                const p: any[] = [{ text: promptText }];
                if (attachFrames) {
                    for (const imgData of preparedAiFrames) {
                        if (imgData?.data) {
                            p.push({
                                inlineData: {
                                    mimeType: imgData.mimeType || 'image/jpeg',
                                    data: imgData.data,
                                },
                            });
                        }
                    }
                }
                if (withAudio && attachAudio && this.audioBase64) {
                    p.push({
                        inlineData: {
                            mimeType: this.audioMimeType || 'audio/mp3',
                            data: this.audioBase64,
                        },
                    });
                }
                return p;
            };

            let response: any;
            try {
                response = await this._genaiService.generateContent({
                    model: 'gemini-3.8-flash',
                    contents: [{ role: 'user', parts: buildParts(true) }],
                });
            } catch (firstAiErr: any) {
                const errMsg = String(firstAiErr?.message || firstAiErr || '');
                if (
                    attachAudio &&
                    /audio|음성|âm thanh|unsupported.*mime|invalid.*modality|anthropic/i.test(
                        errMsg,
                    )
                ) {
                    console.warn(
                        '[WriteYoutubeArticleDialog] Model hiện tại không nhận audio trực tiếp, tự động chuyển sang Text + Khung hình video:',
                        errMsg,
                    );
                    response = await this._genaiService.generateContent({
                        model: 'gemini-3.8-flash',
                        contents: [{ role: 'user', parts: buildParts(false) }],
                    });
                } else {
                    throw firstAiErr;
                }
            }

            const rawReply = String(response?.text || '').trim();
            if (!rawReply) {
                throw new Error('AI không trả về nội dung. Vui lòng thử bấm tạo lại.');
            }

            const parsed = this._parseArticleResponse(rawReply);
            this.articleTitle =
                parsed.articleTitle ||
                this.videoTitle ||
                'Bài phân tích & hướng dẫn từ video';
            this.articleSummary = parsed.summary || '';
            this.articleKeywordsText = parsed.keywords.join(', ');
            this.articleBodyMarkdown = parsed.articleMarkdown;

            // Tự động lưu ngay sau khi AI tạo xong bài viết
            const wasAlreadyCreated = Boolean(this.existingPostUuid);
            this.isSavingArticle = true;
            this.generationStatus = 'Đang tự động lưu bài viết...';
            this._cd.markForCheck();
            try {
                await this._persistArticleOnly();
                this.autoSavedInSession = true;
                if (!wasAlreadyCreated) {
                    this._h.updateStatistics('writing', 1);
                }
                this._toastr.success('AI đã viết xong và tự động lưu bài viết!');
            } catch (saveErr: any) {
                console.error('[WriteYoutubeArticleDialog] Lỗi tự động lưu bài viết:', saveErr);
                this.autoSavedInSession = false;
                this.errorMessage =
                    saveErr?.message || 'AI đã tạo xong nội dung nhưng tự động lưu thất bại.';
                this._toastr.warning(this.errorMessage);
            } finally {
                this.isSavingArticle = false;
            }
        } catch (err: any) {
            console.error('[WriteYoutubeArticleDialog] Lỗi tạo bài viết AI:', err);
            this.errorMessage =
                err?.message || 'Không thể tạo bài viết bằng AI. Vui lòng kiểm tra kết nối/cấu hình AI.';
            this._toastr.error(this.errorMessage);
        } finally {
            this.isGeneratingAi = false;
            this.generationStatus = '';
            this._cd.markForCheck();
        }
    }

    private _parseArticleResponse(raw: string): {
        articleTitle: string;
        summary: string;
        keywords: string[];
        articleMarkdown: string;
    } {
        const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        const withoutFence = withoutThink
            .replace(/^```(?:json|markdown|md)?\s*/i, '')
            .replace(/\s*```\s*$/i, '')
            .trim();

        const candidates: string[] = [withoutFence];
        const firstBrace = withoutFence.indexOf('{');
        const lastBrace = withoutFence.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            candidates.push(withoutFence.slice(firstBrace, lastBrace + 1));
        }

        for (const cand of candidates) {
            try {
                const obj = JSON.parse(cand);
                if (obj && typeof obj === 'object') {
                    const title = String(obj.articleTitle || obj.title || '').trim();
                    const summary = String(obj.summary || obj.description || '').trim();
                    const kw = Array.isArray(obj.keywords)
                        ? obj.keywords.map((k: any) => String(k || '').trim()).filter(Boolean)
                        : typeof obj.keywords === 'string'
                          ? obj.keywords
                                .split(',')
                                .map((k: string) => k.trim())
                                .filter(Boolean)
                          : [];
                    let md = String(obj.articleMarkdown || obj.markdown || obj.content || '').trim();
                    if (!md && Array.isArray(obj.sections)) {
                        md = obj.sections
                            .map((s: any) =>
                                typeof s === 'string'
                                    ? s
                                    : `${s.heading ? `## ${s.heading}\n\n` : ''}${s.body || s.content || ''}`,
                            )
                            .join('\n\n')
                            .trim();
                    }
                    if (md || title) {
                        return {
                            articleTitle: title,
                            summary,
                            keywords: kw,
                            articleMarkdown: md,
                        };
                    }
                }
            } catch (_) {}
        }

        // Fallback nếu AI trả về trực tiếp văn bản Markdown thay vì JSON
        let fallbackTitle = this.videoTitle;
        let body = withoutFence;
        const h1Match = body.match(/^#\s+(.+)$/m);
        if (h1Match && h1Match[1]) {
            fallbackTitle = h1Match[1].trim();
            body = body.replace(/^#\s+.+\n*/m, '').trim();
        }
        return {
            articleTitle: fallbackTitle,
            summary: '',
            keywords: this.videoTags.slice(0, 6),
            articleMarkdown: body,
        };
    }

    private _escapeHtml(text: string): string {
        return String(text || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    private _formatInlineMarkdown(text: string): string {
        let safe = this._escapeHtml(text);
        safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        safe = safe.replace(/\*(.+?)\*/g, '<em>$1</em>');
        safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
        return safe;
    }

    private _markdownToDoneBlocks(markdown: string): string[] {
        const lines = String(markdown || '')
            .replace(/\r\n/g, '\n')
            .split('\n');
        const blocks: string[] = [];
        let paragraphBuf: string[] = [];
        let listBuf: string[] = [];
        let listType: 'ul' | 'ol' | null = null;

        const flushParagraph = () => {
            if (paragraphBuf.length > 0) {
                const joined = paragraphBuf.map((l) => this._formatInlineMarkdown(l)).join('<br>');
                blocks.push(`<p id="outline-p-${this._h.generateNanoId(8)}">${joined}</p>`);
                paragraphBuf = [];
            }
        };

        const flushList = () => {
            if (listBuf.length > 0 && listType) {
                const lis = listBuf
                    .map((item) => `<li>${this._formatInlineMarkdown(item)}</li>`)
                    .join('');
                blocks.push(`<${listType} id="outline-list-${this._h.generateNanoId(8)}">${lis}</${listType}>`);
                listBuf = [];
                listType = null;
            }
        };

        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) {
                flushParagraph();
                flushList();
                continue;
            }

            const h3Match = line.match(/^###+\s+(.+)$/);
            if (h3Match) {
                flushParagraph();
                flushList();
                blocks.push(
                    `<h3 id="outline-h3-${this._h.generateNanoId(8)}">${this._formatInlineMarkdown(h3Match[1].trim())}</h3>`,
                );
                continue;
            }

            const h2Match = line.match(/^##\s+(.+)$/);
            if (h2Match) {
                flushParagraph();
                flushList();
                blocks.push(
                    `<h2 id="outline-h2-${this._h.generateNanoId(8)}">${this._formatInlineMarkdown(h2Match[1].trim())}</h2>`,
                );
                continue;
            }

            const h1Match = line.match(/^#\s+(.+)$/);
            if (h1Match) {
                flushParagraph();
                flushList();
                blocks.push(
                    `<h2 id="outline-h2-${this._h.generateNanoId(8)}">${this._formatInlineMarkdown(h1Match[1].trim())}</h2>`,
                );
                continue;
            }

            const ulMatch = line.match(/^[-*+]\s+(.+)$/);
            if (ulMatch) {
                flushParagraph();
                if (listType && listType !== 'ul') flushList();
                listType = 'ul';
                listBuf.push(ulMatch[1].trim());
                continue;
            }

            const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
            if (olMatch) {
                flushParagraph();
                if (listType && listType !== 'ol') flushList();
                listType = 'ol';
                listBuf.push(olMatch[1].trim());
                continue;
            }

            flushList();
            paragraphBuf.push(line);
        }

        flushParagraph();
        flushList();

        return blocks;
    }

    private async _persistArticleOnly(): Promise<{ savedUuid: string; finalTitle: string }> {
        const finalTitle = String(this.articleTitle || this.videoTitle || '').trim();
        const finalMarkdown = String(this.articleBodyMarkdown || '').trim();

        if (!finalTitle || !finalMarkdown) {
            throw new Error('Vui lòng tạo hoặc nhập tiêu đề và nội dung bài viết trước.');
        }

        const doneBlocks = this._markdownToDoneBlocks(finalMarkdown);
        const htmlContent = doneBlocks.join('\n\n');
        const summaryText = String(this.articleSummary || '').trim();
        const keywords = String(this.articleKeywordsText || '')
            .split(/[,\n]+/)
            .map((k) => k.trim())
            .filter(Boolean);

        const targetUuid = this.existingPostUuid || this._h.generateNanoId(10);
        const escapedPrompt = this._escapeHtml(this.customPrompt || '').replace(/\n/g, '<br>');
        const escapedTitle = this._escapeHtml(finalTitle);

        const sourcePayload: any = {
            p: [],
            span: [],
            li: [],
            i: [],
            dd: [],
            td: [],
            label: [],
            h1: [],
            h2: [],
            h3: [],
            h4: [],
            h5: [],
            a: [],
            table: [],
            img: this.thumbnailUrl
                ? [
                      `<p id="source-img-${this._h.generateNanoId(8)}"><img src="${this.thumbnailUrl}" alt="${escapedTitle}" /></p>`,
                  ]
                : [],
            audios: [],
            source: [],
            iframe: [],
            pre: [],
            prompt: escapedPrompt
                ? [`<p id="source-prompt-main">${escapedPrompt}</p>`]
                : [],
            word: [],
            chatgpt: [],
            text: [],
            empty: [],
            done: doneBlocks,
            backup: doneBlocks,
            playlist: [
                {
                    youtube: this.videoUrl
                        ? [
                              `<p id="source-youtube-${this._h.generateNanoId(8)}">${this.videoUrl}</p>`,
                          ]
                        : [],
                    tiktok: [],
                    facebook: [],
                },
                {
                    mp3: [],
                },
            ],
        };

        const seoPayload = {
            mainkey: keywords[0] || '',
            description: {
                text: summaryText,
                words: summaryText ? summaryText.split(/\s+/).length : 0,
                characters: summaryText.length,
                findmainkey: -1,
            },
        };

        let savedUuid = targetUuid;
        const bridge = this._electronBridge;
        const autoSaveLocal = isAutoSaveLocalEnabled();

        if (autoSaveLocal && bridge?.saveLocalArticle) {
            const localRes = await bridge.saveLocalArticle({
                uuid: targetUuid,
                title: finalTitle,
                url: this.videoUrl,
                content: htmlContent,
                markdown: finalMarkdown,
                domain: 'local.ai.type',
                username: this.username,
                thumbnail: this.thumbnailUrl,
                description: summaryText,
                source: sourcePayload,
                done: doneBlocks,
                trash: [],
                seo: seoPayload,
                arr_keyword: keywords,
            });
            if (!localRes || !localRes.success) {
                throw new Error(localRes?.error || 'Không thể lưu bài viết vào CSDL cục bộ.');
            }
            savedUuid = localRes.uuid || targetUuid;
        } else {
            const serverPayload = {
                uuid: targetUuid,
                title: finalTitle,
                url: this.videoUrl,
                description: summaryText,
                source: sourcePayload,
                done: doneBlocks,
                trash: [],
                seo: seoPayload,
                arr_keyword: keywords,
                domain: null,
                username: this.username,
                thumbnail: this.thumbnailUrl,
                is_encrypted: false,
            };

            let serverRes: any = null;
            if (this.existingPostUuid) {
                try {
                    serverRes = await firstValueFrom(
                        this._crawlService.archiveUpdate(serverPayload),
                    );
                } catch (_) {}
            }
            if (!serverRes || !serverRes.success) {
                serverRes = await firstValueFrom(
                    this._crawlService.storeArchive(serverPayload),
                );
            }

            if (serverRes && serverRes.success) {
                savedUuid =
                    serverRes.uuid ||
                    serverRes.data?.uuid ||
                    serverRes.data?._id ||
                    targetUuid;
                if (bridge?.saveLocalArticle) {
                    await bridge
                        .saveLocalArticle({
                            uuid: savedUuid,
                            title: finalTitle,
                            url: this.videoUrl,
                            content: htmlContent,
                            markdown: finalMarkdown,
                            domain: 'local.ai.type',
                            username: this.username,
                            thumbnail: this.thumbnailUrl,
                            description: summaryText,
                            source: sourcePayload,
                            done: doneBlocks,
                            trash: [],
                            seo: seoPayload,
                            arr_keyword: keywords,
                        })
                        .catch(() => {});
                }
            } else if (bridge?.saveLocalArticle) {
                const fallbackRes = await bridge.saveLocalArticle({
                    uuid: targetUuid,
                    title: finalTitle,
                    url: this.videoUrl,
                    content: htmlContent,
                    markdown: finalMarkdown,
                    domain: 'local.ai.type',
                    username: this.username,
                    thumbnail: this.thumbnailUrl,
                    description: summaryText,
                    source: sourcePayload,
                    done: doneBlocks,
                    trash: [],
                    seo: seoPayload,
                    arr_keyword: keywords,
                });
                if (!fallbackRes?.success) {
                    throw new Error('Lưu bài viết thất bại.');
                }
                savedUuid = fallbackRes.uuid || targetUuid;
            } else {
                throw new Error('Lưu bài viết thất bại.');
            }
        }

        if (bridge?.invoke && this.videoId) {
            await bridge
                .invoke('update-local-youtube-video', {
                    username: this.username,
                    channelKey: this.channelKey,
                    videoId: this.videoId,
                    isPostCreated: true,
                    postUuid: savedUuid,
                    postCreatedAt: new Date().toISOString(),
                })
                .catch(() => {});
        }

        this.existingPostUuid = savedUuid;
        this.isPostAlreadyCreated = true;
        return { savedUuid, finalTitle };
    }

    async saveArticle(openInEditor: boolean = false): Promise<void> {
        if (this.isSavingArticle || this.isPreparingVideo) return;

        const finalTitle = String(this.articleTitle || this.videoTitle || '').trim();
        const finalMarkdown = String(this.articleBodyMarkdown || '').trim();

        if (!finalTitle || !finalMarkdown) {
            this._toastr.warning('Vui lòng tạo hoặc nhập tiêu đề và nội dung bài viết trước khi lưu.');
            return;
        }

        this.isSavingArticle = true;
        this.errorMessage = '';
        this._cd.markForCheck();

        try {
            const wasAlreadySaved = this.autoSavedInSession || Boolean(this.existingPostUuid);
            const { savedUuid } = await this._persistArticleOnly();
            this.autoSavedInSession = true;
            if (!wasAlreadySaved) {
                this._h.updateStatistics('writing', 1);
            }
            this._toastr.success('Đã lưu bài viết và đánh dấu hoàn tất cho video này!');

            this.dialogRef.close({
                created: true,
                postUuid: savedUuid,
                title: finalTitle,
                openInEditor,
            });

            if (openInEditor && savedUuid) {
                this._router.navigate(['/ai-writer', this.username, savedUuid]);
            }
        } catch (err: any) {
            console.error('[WriteYoutubeArticleDialog] Lỗi lưu bài viết:', err);
            this.errorMessage = err?.message || 'Có lỗi xảy ra khi lưu bài viết.';
            this._toastr.error(this.errorMessage);
        } finally {
            this.isSavingArticle = false;
            this._cd.markForCheck();
        }
    }

    private _stripMarkdownForSpeech(raw: string): string {
        return String(raw || '')
            .replace(/^#{1,6}\s+/, '')
            .replace(/^[-*+]\s+/, '')
            .replace(/^\d+[.)]\s+/, '')
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/\*(.+?)\*/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private _splitTextIntoSubtitleChunks(text: string, maxWords: number = 28): string[] {
        const clean = this._stripMarkdownForSpeech(text);
        if (!clean) return [];
        const words = clean.split(/\s+/);
        if (words.length <= maxWords) return [clean];

        const sentences = clean.split(/(?<=[.!?…])\s+/).filter(Boolean);
        const chunks: string[] = [];
        let buf = '';

        for (const s of sentences) {
            const candidate = buf ? `${buf} ${s}` : s;
            if (candidate.split(/\s+/).length <= maxWords) {
                buf = candidate;
            } else {
                if (buf) chunks.push(buf);
                if (s.split(/\s+/).length <= maxWords) {
                    buf = s;
                } else {
                    const subWords = s.split(/\s+/);
                    for (let i = 0; i < subWords.length; i += maxWords) {
                        chunks.push(subWords.slice(i, i + maxWords).join(' '));
                    }
                    buf = '';
                }
            }
        }
        if (buf) chunks.push(buf);
        return chunks;
    }

    private _parseArticleIntoNarrationPlan(
        title: string,
        markdown: string,
    ): {
        segments: Array<{
            text: string;
            sectionTitle: string;
            headingBefore?: string;
            estDuration: number;
        }>;
        titleText: string;
    } {
        const segments: Array<{
            text: string;
            sectionTitle: string;
            headingBefore?: string;
            estDuration: number;
        }> = [];
        const lines = String(markdown || '')
            .replace(/\r\n/g, '\n')
            .split('\n');

        let currentSection = title || '';
        let pendingHeading: string | undefined = undefined;

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed || /^---+$/.test(trimmed)) continue;

            const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
            if (headingMatch) {
                const headingText = this._stripMarkdownForSpeech(headingMatch[1]);
                if (headingText) {
                    currentSection = headingText;
                    pendingHeading = headingText;
                }
                continue;
            }

            const chunks = this._splitTextIntoSubtitleChunks(trimmed, 38);
            for (const chunk of chunks) {
                const wordCount = chunk.split(/\s+/).length;
                const estDuration = Math.max(
                    2.5,
                    Math.min(14, Math.round((wordCount / 3.1) * 10) / 10),
                );
                segments.push({
                    text: chunk,
                    sectionTitle: currentSection,
                    headingBefore: pendingHeading,
                    estDuration,
                });
                pendingHeading = undefined;
            }
        }

        if (segments.length === 0 && (this.articleSummary || title)) {
            const fallbackChunks = this._splitTextIntoSubtitleChunks(
                this.articleSummary || title,
                38,
            );
            for (const chunk of fallbackChunks) {
                segments.push({
                    text: chunk,
                    sectionTitle: title || '',
                    estDuration: 4,
                });
            }
        }

        return { segments, titleText: title };
    }

    private _extractMentionedSeconds(text: string): number | null {
        const src = String(text || '');
        if (!src) return null;
        const mmss = src.match(/\b(\d{1,2}):([0-5]\d)\b/);
        if (mmss) {
            return Number(mmss[1]) * 60 + Number(mmss[2]);
        }
        const secMatch = src.match(/(?:giây(?:\s+thứ)?|mốc)\s+(\d{1,4})\b/i);
        if (secMatch) {
            return Number(secMatch[1]);
        }
        return null;
    }

    /**
     * Ánh xạ các hình thumbnail (Thumbnail chính + khung hình trích xuất) lên Track Hình ảnh
     * sao cho mỗi khối ảnh khớp chính xác mốc startTime và thời lượng duration của các đoạn audio thuyết minh.
     */
    private _buildSyncedTimelineImages(
        timedSegments: Array<{
            startTime: number;
            duration: number;
            text: string;
            sectionTitle: string;
        }>,
        imageAssets: Array<{
            id: string;
            imageUrl: string;
            title: string;
            prompt: string;
            sourceTimestampSec: number | null;
        }>,
    ): any[] {
        if (!imageAssets.length || !timedSegments.length) return [];

        const mainThumb = imageAssets[0];
        const keyframes = imageAssets.slice(1);
        const pickClosestKeyframe = (targetSec: number) => {
            if (!keyframes.length) return mainThumb;
            let best = keyframes[0];
            let bestDiff = Infinity;
            for (const kf of keyframes) {
                const kfSec = kf.sourceTimestampSec ?? 0;
                const diff = Math.abs(kfSec - targetSec);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    best = kf;
                }
            }
            return best;
        };

        const pickedPerSeg = timedSegments.map((seg, idx) => {
            if (imageAssets.length === 1) return mainThumb;
            if (idx === 0) return mainThumb;

            const directSec = this._extractMentionedSeconds(seg.text);
            if (directSec !== null && keyframes.length > 0) {
                return pickClosestKeyframe(directSec);
            }
            const sectionSec = this._extractMentionedSeconds(seg.sectionTitle);
            if (sectionSec !== null && keyframes.length > 0) {
                return pickClosestKeyframe(sectionSec);
            }

            if (keyframes.length > 0) {
                const kfIdx = Math.min(
                    keyframes.length - 1,
                    Math.floor(
                        ((idx - 1) / Math.max(1, timedSegments.length - 1)) *
                            keyframes.length,
                    ),
                );
                return keyframes[kfIdx];
            }
            return mainThumb;
        });

        // Gộp các đoạn thuyết minh liên tiếp dùng chung 1 thumbnail thành 1 khối liên tục khớp sát mốc audio
        const timelineImages: any[] = [];
        for (let i = 0; i < timedSegments.length; i++) {
            const seg = timedSegments[i];
            const asset = pickedPerSeg[i];
            const segStart = Math.round(seg.startTime * 100) / 100;
            const segEnd = Math.round((seg.startTime + seg.duration) * 100) / 100;

            const prev = timelineImages[timelineImages.length - 1];
            if (prev && prev.imageUrl === asset.imageUrl) {
                const mergedDur = Math.round((segEnd - prev.startTime) * 100) / 100;
                prev.duration = mergedDur;
                prev.maxDuration = mergedDur;
            } else {
                const dur = Math.max(0.5, Math.round((segEnd - segStart) * 100) / 100);
                timelineImages.push({
                    id: `yt_img_tl_${timelineImages.length + 1}_${Date.now()}`,
                    imageUrl: asset.imageUrl,
                    title: asset.title,
                    prompt: asset.prompt || seg.sectionTitle || seg.text.slice(0, 80),
                    startTime: segStart,
                    duration: dur,
                    maxDuration: dur,
                    type: 'image',
                });
            }
        }

        return timelineImages;
    }

    private _makeTtsCacheKey(
        text: string,
        voice: string,
        rate: number = 1.0,
        pitch: number = 0,
    ): string {
        const normText = String(text || '').replace(/\s+/g, ' ').trim();
        return `${String(voice || '').trim()}|${Number(rate || 1).toFixed(2)}|${Number(pitch || 0)}|${normText}`;
    }

    private _hashTtsCacheKey(key: string): string {
        let h1 = 0x811c9dc5;
        let h2 = 0x01000193;
        for (let i = 0; i < key.length; i++) {
            const c = key.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 0x01000193);
            h2 = Math.imul(h2 ^ c, 0x85ebca6b);
        }
        return (
            (h1 >>> 0).toString(16).padStart(8, '0') +
            (h2 >>> 0).toString(16).padStart(8, '0')
        );
    }

    /**
     * Đưa toàn bộ thumbnail, khung hình, bài viết hướng dẫn vừa tạo, audio thuyết minh hướng dẫn (TTS)
     * và video gốc sang màn hình Công cụ chỉnh sửa video bằng AI (VideoTimelineDialogComponent).
     */
    async rebuildVideo(): Promise<void> {
        if (this.isPreparingVideo || this.isGeneratingAi || this.isSavingArticle) return;

        const finalTitle = String(this.articleTitle || this.videoTitle || '').trim();
        const finalMarkdown = String(this.articleBodyMarkdown || '').trim();
        if (!finalTitle || !finalMarkdown) {
            this._toastr.warning('Cần có nội dung bài viết trước khi đưa sang dựng lại video.');
            return;
        }

        this.isPreparingVideo = true;
        this.videoPrepLabel = 'Đang lưu bài...';
        this.errorMessage = '';
        this._cd.markForCheck();
        this._toastr.info(
            'Đang chuẩn bị audio thuyết minh (tự tái sử dụng đoạn đã có) và đồng bộ thumbnail theo đúng mốc thời gian...',
            'Chuẩn bị dựng lại video',
        );

        try {
            if (this._extractPromise) {
                await this._extractPromise;
            }

            // 1. Lưu bài viết & đánh dấu checked cho video trong SQLite
            const { savedUuid } = await this._persistArticleOnly();
            const bridge = this._electronBridge;
            const safeUser =
                String(this.username || 'admin').replace(/[^a-zA-Z0-9_.-]/g, '_') || 'admin';
            const subPath = `${safeUser}/${savedUuid}`;
            const customDataSubDir = `tts/${subPath}`;
            const toFileUrl = (p: string) =>
                p.startsWith('file://') ? p : `file://${p.replace(/\\/g, '/')}`;

            // 2. Lưu thumbnail chính + toàn bộ khung hình trích xuất xuống thư mục dự án
            this.videoPrepLabel = 'Đang lưu ảnh...';
            this._cd.markForCheck();

            const imageAssets: Array<{
                id: string;
                imageUrl: string;
                title: string;
                prompt: string;
                sourceTimestampSec: number | null;
                startTime: number;
                duration: number;
                maxDuration: number;
                type: 'image';
            }> = [];
            let mainThumbFileUrl = this.thumbnailUrl || '';

            if ((this.thumbnailUrl || this.videoId) && bridge?.invoke && bridge?.saveBase64) {
                const thumbCandidates: string[] = [];
                const pushThumbCand = (u: string) => {
                    const clean = String(u || '').trim();
                    if (clean && !thumbCandidates.includes(clean)) {
                        thumbCandidates.push(clean);
                    }
                };
                if (this.thumbnailUrl && /maxresdefault|hq720/i.test(this.thumbnailUrl)) {
                    pushThumbCand(this.thumbnailUrl);
                }
                if (this.videoId) {
                    pushThumbCand(`https://i.ytimg.com/vi/${this.videoId}/maxresdefault.jpg`);
                    pushThumbCand(`https://i.ytimg.com/vi/${this.videoId}/hq720.jpg`);
                    pushThumbCand(`https://i.ytimg.com/vi/${this.videoId}/sddefault.jpg`);
                }
                pushThumbCand(this.thumbnailUrl);
                if (this.videoId) {
                    pushThumbCand(`https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg`);
                }

                for (const candUrl of thumbCandidates) {
                    try {
                        const dlThumb = await bridge.invoke('download-url-base64', {
                            url: candUrl,
                            timeoutMs: 15000,
                        });
                        // Bỏ qua ảnh placeholder 120x90 (~1KB) nếu video không có maxresdefault/sddefault
                        if (dlThumb?.success && dlThumb.base64 && dlThumb.base64.length >= 4800) {
                            const savedThumb = await bridge.saveBase64({
                                base64: dlThumb.base64,
                                fileName: `thumb_hd_${this.videoId || 'yt'}.jpg`,
                                customDataSubDir,
                            });
                            if (savedThumb?.success && savedThumb.path) {
                                mainThumbFileUrl = toFileUrl(savedThumb.path);
                                this.thumbnailUrl = candUrl;
                                break;
                            }
                        }
                    } catch (_) {}
                }
            }

            if (mainThumbFileUrl) {
                imageAssets.push({
                    id: `yt_img_main_${this.videoId || Date.now()}`,
                    imageUrl: mainThumbFileUrl,
                    title: 'Thumbnail chính',
                    prompt: finalTitle,
                    sourceTimestampSec: null,
                    startTime: 0,
                    duration: 4,
                    maxDuration: 10,
                    type: 'image',
                });
            }

            if (Array.isArray(this.frames) && this.frames.length > 0) {
                for (let i = 0; i < this.frames.length; i++) {
                    const frame = this.frames[i];
                    if (!frame?.base64) continue;
                    let frameUrl = `data:${frame.mimeType || 'image/jpeg'};base64,${frame.base64}`;
                    if (bridge?.saveBase64) {
                        try {
                            const safeLabel = String(frame.label || `${i + 1}`).replace(
                                /[^a-zA-Z0-9_-]/g,
                                '-',
                            );
                            const savedFrame = await bridge.saveBase64({
                                base64: frame.base64,
                                fileName: `frame_hd_${String(i + 1).padStart(2, '0')}_${safeLabel}.jpg`,
                                customDataSubDir,
                            });
                            if (savedFrame?.success && savedFrame.path) {
                                frameUrl = toFileUrl(savedFrame.path);
                            }
                        } catch (_) {}
                    }
                    const tsSec =
                        frame.timestampSec !== undefined && !isNaN(Number(frame.timestampSec))
                            ? Number(frame.timestampSec)
                            : i * 3;
                    imageAssets.push({
                        id: `yt_img_frame_${i + 1}_${this.videoId || Date.now()}`,
                        imageUrl: frameUrl,
                        title: frame.label ? `Khung hình ${frame.label}` : `Khung hình #${i + 1}`,
                        prompt: frame.label ? `Khung hình tại mốc ${frame.label}` : '',
                        sourceTimestampSec: tsSec,
                        startTime: tsSec,
                        duration: 4,
                        maxDuration: 10,
                        type: 'image',
                    });
                }
            }

            // 3. Tách bài viết hướng dẫn thành các đoạn thuyết minh, tự động tái sử dụng audio TTS đã có nếu nội dung & giọng đọc không đổi
            const { segments, titleText } = this._parseArticleIntoNarrationPlan(
                finalTitle,
                finalMarkdown,
            );

            const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
            const savedVoice = localStorage.getItem('selectedVoice') || '';
            const ttsVoice = edgeVoices.includes(savedVoice)
                ? savedVoice
                : 'vi-VN-NamMinhNeural';
            const ttsRate = 1.0;
            const ttsPitch = 0;

            // Nạp dự án đã lưu trên đĩa (nếu có) để lập chỉ mục các file audio TTS tái sử dụng được
            const reusableTtsMap = new Map<string, { filePath: string; duration: number }>();
            try {
                const existingProject = await this._projectStore
                    .load(this.username, savedUuid)
                    .catch(() => null);
                const registerReusable = (
                    rawText: string,
                    rawPath: string,
                    voice: string,
                    rate: number,
                    pitch: number,
                    dur: number,
                ) => {
                    const cleanText = String(rawText || '').trim();
                    const cleanPath = String(rawPath || '').trim();
                    if (!cleanText || !cleanPath) return;
                    const key = this._makeTtsCacheKey(
                        cleanText,
                        voice || ttsVoice,
                        rate ?? ttsRate,
                        pitch ?? ttsPitch,
                    );
                    if (!reusableTtsMap.has(key)) {
                        reusableTtsMap.set(key, {
                            filePath: cleanPath,
                            duration: Number(dur || 0),
                        });
                    }
                };

                const existingClips = existingProject?.meta?.clips;
                if (Array.isArray(existingClips)) {
                    for (const c of existingClips) {
                        registerReusable(
                            c?.description || c?.name || '',
                            c?.localFilePath || '',
                            c?.voice || ttsVoice,
                            c?.rate ?? ttsRate,
                            c?.pitch ?? ttsPitch,
                            Number(c?.duration || c?.scriptDuration || 0),
                        );
                    }
                }

                const existingTimelineAudios = [
                    ...(existingProject?.timeline?.scenes?.[0]?.extractedAudios || []),
                    ...(existingProject?.timeline?.mediaLibraryPool?.audios || []),
                ];
                for (const a of existingTimelineAudios) {
                    if (a?.sourceType !== 'tts' || !a?.audioUrl) continue;
                    registerReusable(
                        a?.text || '',
                        a?.audioUrl || '',
                        a?.voice || ttsVoice,
                        a?.rate ?? ttsRate,
                        a?.pitch ?? ttsPitch,
                        Number(a?.duration || 0),
                    );
                }
            } catch (_) {}

            const synthResults: Array<{ audioUrl: string; duration: number; reused?: boolean }> =
                new Array(segments.length);
            let doneTts = 0;
            let reusedTtsCount = 0;
            let generatedTtsCount = 0;

            if (bridge?.invoke && segments.length > 0) {
                const concurrency = 4;
                let nextIdx = 0;
                const worker = async () => {
                    while (nextIdx < segments.length) {
                        const i = nextIdx++;
                        const seg = segments[i];
                        let audioUrl = '';
                        let duration = seg.estDuration;
                        let reused = false;

                        const cacheKey = this._makeTtsCacheKey(
                            seg.text,
                            ttsVoice,
                            ttsRate,
                            ttsPitch,
                        );
                        const hashedFileName = `narr_${this._hashTtsCacheKey(cacheKey)}.mp3`;

                        try {
                            // Ưu tiên 1: Tái sử dụng từ metadata dự án đã lưu (tương thích cả file narr_001.mp3 cũ lẫn file theo hash mới)
                            const matchedPrev = reusableTtsMap.get(cacheKey);
                            if (matchedPrev?.filePath && bridge.checkFileExists) {
                                const exists = await bridge
                                    .checkFileExists(matchedPrev.filePath)
                                    .catch(() => false);
                                if (exists) {
                                    const candidateUrl = toFileUrl(matchedPrev.filePath);
                                    if (matchedPrev.duration > 0) {
                                        audioUrl = candidateUrl;
                                        duration = Math.round(matchedPrev.duration * 100) / 100;
                                        reused = true;
                                    } else if (bridge.getMediaDuration) {
                                        const durRes = await bridge
                                            .getMediaDuration(candidateUrl)
                                            .catch(() => null);
                                        if (durRes?.success && durRes.duration > 0) {
                                            audioUrl = candidateUrl;
                                            duration = Math.round(durRes.duration * 100) / 100;
                                            reused = true;
                                        }
                                    }
                                }
                            }

                            // Ưu tiên 2: Kiểm tra trực tiếp file audio theo hash nội dung trên đĩa (phòng trường hợp chưa kịp lưu meta hoặc đổi vị trí đoạn)
                            if (!audioUrl) {
                                const diskCheck = await bridge
                                    .invoke('check-local-file-exists', {
                                        filename: hashedFileName,
                                        username: safeUser,
                                        targetUuid: savedUuid,
                                    })
                                    .catch(() => null);
                                if (diskCheck?.exists && diskCheck.path) {
                                    const candidateUrl = toFileUrl(diskCheck.path);
                                    if (bridge.getMediaDuration) {
                                        const durRes = await bridge
                                            .getMediaDuration(candidateUrl)
                                            .catch(() => null);
                                        if (durRes?.success && durRes.duration > 0) {
                                            audioUrl = candidateUrl;
                                            duration = Math.round(durRes.duration * 100) / 100;
                                            reused = true;
                                        }
                                    } else {
                                        audioUrl = candidateUrl;
                                        reused = true;
                                    }
                                }
                            }

                            // Chỉ tạo mới TTS khi đoạn chưa có sẵn hoặc đã sửa chữ / đổi giọng đọc
                            if (!audioUrl) {
                                const ttsRes = await bridge.invoke('tts-generate', {
                                    text: seg.text,
                                    voice: ttsVoice,
                                    rate: ttsRate,
                                    pitch: ttsPitch,
                                    filename: hashedFileName,
                                    username: subPath,
                                });
                                if (ttsRes?.success && (ttsRes.filePath || ttsRes.url)) {
                                    audioUrl = toFileUrl(ttsRes.filePath || ttsRes.url);
                                    generatedTtsCount++;
                                    if (bridge.getMediaDuration) {
                                        const durRes = await bridge
                                            .getMediaDuration(audioUrl)
                                            .catch(() => null);
                                        if (durRes?.success && durRes.duration > 0) {
                                            duration = Math.round(durRes.duration * 100) / 100;
                                        }
                                    }
                                }
                            } else {
                                reusedTtsCount++;
                            }
                        } catch (ttsErr) {
                            console.warn(`[RebuildVideo] TTS đoạn ${i + 1} lỗi:`, ttsErr);
                        }

                        synthResults[i] = { audioUrl, duration, reused };
                        doneTts++;
                        this.videoPrepLabel =
                            generatedTtsCount === 0 && reusedTtsCount > 0
                                ? `Tái sử dụng audio (${doneTts}/${segments.length})...`
                                : `Chuẩn bị audio (${doneTts}/${segments.length})...`;
                        this._cd.markForCheck();
                    }
                };
                await Promise.all(
                    Array.from({ length: Math.min(concurrency, segments.length) }, () => worker()),
                );
            } else {
                segments.forEach((seg, i) => {
                    synthResults[i] = { audioUrl: '', duration: seg.estDuration };
                });
            }

            if (reusedTtsCount > 0 && generatedTtsCount === 0) {
                this._toastr.success(
                    `Đã tái sử dụng toàn bộ ${reusedTtsCount} đoạn audio thuyết minh có sẵn.`,
                );
            } else if (reusedTtsCount > 0 && generatedTtsCount > 0) {
                this._toastr.info(
                    `Đã tái sử dụng ${reusedTtsCount} đoạn audio cũ và tạo mới ${generatedTtsCount} đoạn thay đổi.`,
                );
            }

            // Sắp xếp nối tiếp các mốc startTime & duration chính xác theo độ dài thực của audio thuyết minh
            const narrationAudios: any[] = [];
            const subtitles: any[] = [];
            const texts: any[] = [];
            const clips: any[] = [];
            const timedSegments: Array<{
                startTime: number;
                duration: number;
                text: string;
                sectionTitle: string;
            }> = [];

            let cursor = 0;
            const nowTs = Date.now();

            if (titleText) {
                const introDur = Math.min(
                    5,
                    Math.max(2.5, synthResults[0]?.duration || 4),
                );
                texts.push({
                    id: `yt_txt_title_${nowTs}`,
                    text: titleText,
                    startTime: 0,
                    duration: Math.round(introDur * 100) / 100,
                    maxDuration: Math.round(introDur * 100) / 100,
                    type: 'customText',
                    fontSize: 28,
                    fontFamily: 'Inter',
                    bottom: 60,
                    x: 0,
                    y: 0,
                });
            }

            for (let i = 0; i < segments.length; i++) {
                const seg = segments[i];
                const synth = synthResults[i] || { audioUrl: '', duration: seg.estDuration };
                const start = Math.round(cursor * 100) / 100;
                const dur = Math.max(0.5, Math.round(synth.duration * 100) / 100);

                timedSegments.push({
                    startTime: start,
                    duration: dur,
                    text: seg.text,
                    sectionTitle: seg.sectionTitle,
                });

                if (seg.headingBefore) {
                    const lastTxt = texts[texts.length - 1];
                    const txtStart = lastTxt
                        ? Math.max(start, Math.round((lastTxt.startTime + lastTxt.duration) * 100) / 100)
                        : start;
                    const hDur = Math.min(4, Math.max(2.5, dur));
                    texts.push({
                        id: `yt_txt_h_${i + 1}_${nowTs}`,
                        text: seg.headingBefore,
                        startTime: txtStart,
                        duration: Math.round(hDur * 100) / 100,
                        maxDuration: Math.round(hDur * 100) / 100,
                        type: 'customText',
                        fontSize: 26,
                        fontFamily: 'Inter',
                        bottom: 50,
                        x: 0,
                        y: 0,
                    });
                }

                subtitles.push({
                    id: `yt_sub_${i + 1}_${nowTs}`,
                    text: seg.text,
                    vietnameseText: seg.text,
                    originalText: seg.text,
                    startTime: start,
                    duration: dur,
                    maxDuration: dur,
                });

                if (synth.audioUrl) {
                    narrationAudios.push({
                        id: `yt_narr_${i + 1}_${nowTs}`,
                        audioUrl: synth.audioUrl,
                        text: seg.text,
                        title: `Thuyết minh #${i + 1}: ${seg.text.slice(0, 32)}`,
                        startTime: start,
                        duration: dur,
                        maxDuration: dur,
                        voice: ttsVoice,
                        rate: ttsRate,
                        pitch: ttsPitch,
                        sourceType: 'tts',
                        isIndependentAudio: true,
                    });
                }

                clips.push({
                    id: String(i + 1),
                    name: seg.text,
                    description: seg.text,
                    voice: ttsVoice,
                    rate: ttsRate,
                    pitch: ttsPitch,
                    duration: dur,
                    scriptDuration: dur,
                    localFilePath: synth.audioUrl ? synth.audioUrl.replace(/^file:\/\//, '') : null,
                    visualNote: seg.sectionTitle || '',
                });

                cursor = Math.round((start + dur) * 100) / 100;
            }

            const totalNarrationDuration = cursor;

            // 4. Lưu thêm audio gốc của video (đưa vào kho Tab Audio; nếu TTS lỗi không có clip nào thì mới đặt lên track)
            const poolAudios: any[] = narrationAudios.map((a) => ({
                ...a,
                type: 'extractedAudio',
            }));
            if (this.audioBase64 && bridge?.saveBase64) {
                try {
                    const savedAudio = await bridge.saveBase64({
                        base64: this.audioBase64,
                        fileName: `audio_original_${this.videoId || 'yt'}.mp3`,
                        customDataSubDir,
                    });
                    if (savedAudio?.success && savedAudio.path) {
                        const audioFileUrl = toFileUrl(savedAudio.path);
                        let audioDuration = this.durationSec > 0 ? this.durationSec : 5;
                        if (bridge.getMediaDuration) {
                            try {
                                const durRes = await bridge.getMediaDuration(audioFileUrl);
                                if (durRes?.success && durRes.duration > 0) {
                                    audioDuration = Math.round(durRes.duration * 10) / 10;
                                }
                            } catch (_) {}
                        }
                        const origAudioItem = {
                            id: `audio_yt_orig_${this.videoId || nowTs}`,
                            audioUrl: audioFileUrl,
                            text: `Audio gốc: ${this.videoTitle || this.videoId}`,
                            title: `Audio gốc: ${this.videoTitle || this.videoId}`,
                            startTime: 0,
                            duration: audioDuration,
                            maxDuration: audioDuration,
                            sourceType: 'upload',
                            isIndependentAudio: true,
                            type: 'extractedAudio',
                        };
                        poolAudios.push(origAudioItem);
                        if (narrationAudios.length === 0) {
                            narrationAudios.push(origAudioItem);
                        }
                    }
                } catch (audErr) {
                    console.warn('[WriteYoutubeArticleDialog] Không lưu được audio gốc:', audErr);
                }
            }

            // 5. Dàn các hình thumbnail lên Track Hình ảnh khớp đúng mốc & thời lượng của audio thuyết minh hướng dẫn
            const timelineImages = this._buildSyncedTimelineImages(timedSegments, imageAssets);

            // 6. Tải hoặc tái sử dụng video gốc (video.mp4) đặt vào Track 1 (tắt tiếng gốc khi đã có thuyết minh)
            this.videoPrepLabel = 'Đang nạp video...';
            this._cd.markForCheck();

            const sceneVideos: any[] = [];
            if (this.videoUrl && bridge?.invoke) {
                try {
                    const downloadCache =
                        this._multiAccountService.getItem('ai_type_video_download_cache') || {};
                    let videoPath = downloadCache[this.videoUrl] || '';
                    if (videoPath && bridge.checkFileExists) {
                        const exists = await bridge.checkFileExists(videoPath);
                        if (!exists) videoPath = '';
                    }
                    if (!videoPath) {
                        const settings: any = getSettings() || {};
                        const dlRes = await bridge.invoke('download-single-video-temp', {
                            url: this.videoUrl,
                            customCookies: settings.customCookies || '',
                        });
                        if (dlRes?.success && dlRes.path) {
                            videoPath = dlRes.path;
                            downloadCache[this.videoUrl] = videoPath;
                            this._multiAccountService.setItem(
                                'ai_type_video_download_cache',
                                downloadCache,
                            );
                        }
                    }

                    if (videoPath) {
                        const videoFileUrl = toFileUrl(videoPath);
                        let videoDuration = this.durationSec > 0 ? this.durationSec : 5;
                        if (bridge.getMediaDuration) {
                            try {
                                const durRes = await bridge.getMediaDuration(videoFileUrl);
                                if (durRes?.success && durRes.duration > 0) {
                                    videoDuration = Math.round(durRes.duration * 10) / 10;
                                }
                            } catch (_) {}
                        }
                        sceneVideos.push({
                            id: 1,
                            prompt: finalTitle,
                            videoUrl: videoFileUrl,
                            imageUrl: mainThumbFileUrl || null,
                            startTime: 0,
                            duration: videoDuration,
                            maxDuration: videoDuration,
                            trackIndex: 0,
                            muted: narrationAudios.length > 0,
                        });
                    }
                } catch (vidErr) {
                    console.warn('[WriteYoutubeArticleDialog] Không tải được video gốc:', vidErr);
                }
            }

            const isShortVideo =
                /shorts/i.test(this.videoUrl || '') || /#shorts/i.test(this.videoTitle || '');
            const aspectRatio = isShortVideo ? '9:16' : '16:9';

            const mainDuration = Math.max(
                sceneVideos[0]?.duration || 0,
                totalNarrationDuration || 0,
                5,
            );

            const projectData: any = {
                uuid: savedUuid,
                title: finalTitle,
                username: this.username,
                aspectRatio,
                masterPrompt: [finalTitle, this.articleSummary].filter(Boolean).join('\n\n'),
                extraPrompt: this.customPrompt || '',
                totalScenes: 1,
                scenes: [
                    {
                        id: `scene_yt_${this.videoId || nowTs}`,
                        prompt: finalTitle,
                        imageUrl: mainThumbFileUrl || null,
                        duration: mainDuration,
                        videos: sceneVideos,
                        images: timelineImages,
                        extractedAudios: narrationAudios,
                        subtitles,
                        texts,
                    },
                ],
                mediaLibraryPool: {
                    videos: [...sceneVideos],
                    images: [...imageAssets],
                    audios: poolAudios,
                    subtitles: subtitles.map((s) => ({ ...s, type: 'subtitle' })),
                    texts: texts.map((t) => ({ ...t, type: 'customText' })),
                    deletedKeys: [],
                },
            };

            const metaPayload: any = {
                uuid: savedUuid,
                title: finalTitle,
                extraPrompt: this.customPrompt || '',
                videoFormat: 'video',
                aspectRatio,
                maxDuration: mainDuration,
                updatedAt: Date.now(),
                clips,
            };

            // 7. Lưu dự án vào ProjectStoreService (đồng bộ đĩa)
            await this._projectStore.save(this.username, savedUuid, {
                meta: metaPayload,
                timeline: projectData,
            });
            this._multiAccountService.setItem(`ai_type_video_ready_data_${savedUuid}`, projectData);
            this._multiAccountService.setItem(`ai_type_audio_merger_data_${savedUuid}`, metaPayload);

            // 8. Đóng dialog viết bài và bật full-screen Công cụ chỉnh sửa video
            const targetUser = this.username;
            const dialogSvc = this._matDialog;
            const prevTitle = this._titleService.getTitle();
            this._ngZone.run(() => {
                this._titleService.setTitle(`Đang tạo "${finalTitle}" | AI.Type`);

                this.dialogRef.close({
                    created: true,
                    postUuid: savedUuid,
                    title: finalTitle,
                });

                const editorRef = dialogSvc.open(VideoTimelineDialogComponent, {
                    width: '100vw',
                    maxWidth: '100vw',
                    height: '100vh',
                    maxHeight: '100vh',
                    panelClass: ['custom-timeline-container', 'dialog-no-padding', 'overflow-hidden'],
                    data: {
                        uuid: savedUuid,
                        username: targetUser,
                        projectData,
                        audioList: [],
                        videoFormat: 'video',
                    },
                    disableClose: true,
                });

                editorRef.afterClosed().subscribe(() => {
                    this._titleService.setTitle(prevTitle);
                });
            });
        } catch (err: any) {
            console.error('[WriteYoutubeArticleDialog] Lỗi chuẩn bị dựng lại video:', err);
            this.errorMessage = err?.message || 'Không thể mở màn hình chỉnh sửa video.';
            this._toastr.error(this.errorMessage);
        } finally {
            this.isPreparingVideo = false;
            this.videoPrepLabel = '';
            this._cd.markForCheck();
        }
    }

    openExistingArticle(): void {
        if (!this.existingPostUuid) return;
        const targetUuid = this.existingPostUuid;
        this.dialogRef.close({ created: false });
        this._router.navigate(['/ai-writer', this.username, targetUuid]);
    }

    async openYoutubeWatch(): Promise<void> {
        if (!this.videoUrl) return;
        const bridge = this._electronBridge;
        if (bridge?.launchChromeAppTool) {
            await bridge.launchChromeAppTool({ url: this.videoUrl });
        } else {
            window.open(this.videoUrl, '_blank', 'noopener,noreferrer');
        }
    }

    close(): void {
        if (this.autoSavedInSession && this.existingPostUuid) {
            this.dialogRef.close({
                created: true,
                postUuid: this.existingPostUuid,
                title: String(this.articleTitle || this.videoTitle || '').trim(),
            });
            return;
        }
        this.dialogRef.close({ created: false });
    }
}
