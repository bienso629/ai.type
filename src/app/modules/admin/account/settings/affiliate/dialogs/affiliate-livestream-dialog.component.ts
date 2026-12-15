import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Inject, OnDestroy, OnInit, ViewChild, ViewEncapsulation } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, takeUntil } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserSettingsService } from 'app/_services/user-settings.service';
import { UserClientService } from 'app/_services/user';
import { ShopeeOfferItem, ShopeeOffersService } from 'app/_services/shopee-offers.service';
import {
    AffiliateLivestreamAspect,
    AffiliateLivestreamDraft,
    AffiliateLivestreamScene,
    AffiliateLivestreamService,
    AffiliateLivestreamStyle,
    AffiliateLivestreamVoice,
    AffiliateMediaEngine,
    AffiliateReferenceImage,
    AffiliateReferenceRole,
    AffiliateVideoMode,
    AffiliateVisualDirection,
    AffiliateVisualStyle,
    GenerateSingleSubtitleFlowVideoResult,
} from 'app/_services/affiliate-livestream.service';

export interface AppWritingStyle {
    name: string;
    desc?: string;
    avatar?: string;
}

export interface AffiliateLivestreamDialogData {
    product: ShopeeOfferItem;
    username: string;
    ctaTemplate?: string;
    isDemo?: boolean;
    startBlank?: boolean;
}

export interface AffiliateLivestreamDialogResult {
    action: 'preview';
    uuid: string;
    offerId: string;
}

export interface SubtitleHeldProductSuggestion {
    url: string;
    index: number;
    total: number;
    fileName: string;
    label: string;
    isAuto: boolean;
}

@Component({
    selector: 'affiliate-livestream-dialog',
    templateUrl: './affiliate-livestream-dialog.component.html',
    styleUrls: ['./affiliate-livestream-dialog.component.scss'],
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class AffiliateLivestreamDialogComponent implements OnInit, OnDestroy {
    product: ShopeeOfferItem;
    username = 'admin';
    ctaTemplate = '';
    isDemo = false;
    startBlank = false;
    demoPriceInput: number | null = null;

    // Cấu hình người dùng nhập
    videoMode: AffiliateVideoMode = 'livestream';
    visualStyle: AffiliateVisualStyle = 'realistic';
    brief = '';
    backdropCustomPrompt = '';
    durationMinutes = 10;
    maxSubtitleSeconds = 15;
    style: AffiliateLivestreamStyle = '';
    voice: AffiliateLivestreamVoice = 'vi-VN-HoaiMyNeural';
    useTts = true;
    aspectRatio: AffiliateLivestreamAspect = '9:16';
    private _lastSelectedTtsVoice: AffiliateLivestreamVoice = 'vi-VN-HoaiMyNeural';
    private readonly TTS_PREF_STORAGE_KEY = 'affiliate_livestream_use_tts';
    private readonly VIDEO_MODE_PREF_STORAGE_KEY = 'affiliate_livestream_video_mode';
    private readonly VISUAL_STYLE_PREF_STORAGE_KEY = 'affiliate_livestream_visual_style';

    readonly visualStyleOptions: Array<{
        value: AffiliateVisualStyle;
        label: string;
        icon: string;
        desc: string;
    }> = [
        {
            value: 'realistic',
            label: 'Người thật / Điện ảnh',
            icon: 'feather:camera',
            desc: 'Hình ảnh người thật tự nhiên, quay thực tế sắc nét',
        },
        {
            value: 'animation_2d',
            label: 'Hoạt hình 2D',
            icon: 'feather:pen-tool',
            desc: 'Hoạt họa 2D vẽ tay/kỹ thuật số, đường nét rõ, màu sắc sinh động',
        },
        {
            value: 'animation_3d',
            label: 'Hoạt hình 3D',
            icon: 'feather:box',
            desc: 'Phong cách phim hoạt hình 3D (Pixar / Disney), tạo hình mượt và có chiều sâu',
        },
        {
            value: 'anime',
            label: 'Anime / Manga',
            icon: 'feather:star',
            desc: 'Hoạt hình Anime Nhật Bản sắc nét, ánh sáng điện ảnh',
        },
        {
            value: 'chibi',
            label: 'Chibi dễ thương',
            icon: 'feather:smile',
            desc: 'Nhân vật Chibi tỷ lệ dễ thương, biểu cảm vui tươi thu hút',
        },
        {
            value: 'claymation',
            label: 'Đất sét / Stop-Motion',
            icon: 'feather:layers',
            desc: 'Hoạt hình đất sét thủ công / Stop-Motion 3D độc đáo',
        },
        {
            value: 'custom_style',
            label: 'Theo ảnh mẫu',
            icon: 'feather:image',
            desc: 'Bắt chước 100% nét vẽ, màu sắc và phong cách từ ảnh tham chiếu vai trò Phong cách',
        },
    ];

    // Danh sách phong cách có sẵn trong Cài đặt -> Phong cách của tài khoản
    appStyles: AppWritingStyle[] = [];
    private _unsubscribeAll = new Subject<void>();

    // Dữ liệu kịch bản đã tạo
    scriptTitle = '';
    hookSummary = '';
    scenes: AffiliateLivestreamScene[] = [];
    generatedBy: 'ai' | 'template' = 'ai';
    hasLoadedDraft = false;

    // Ảnh sản phẩm, chi tiết sản phẩm, mô tả sản phẩm và ảnh khung nền livestream
    productImages: string[] = [];
    productImagesFolderPath = '';
    productImageFileNameMap: Record<string, string> = {};
    selectedProductImageUrl = '';
    productAttributes: Array<{ name: string; value: string }> = [];
    productVariations: Array<{ name: string; options: string[] }> = [];
    productDescription = '';
    showProductDetailPanel = false;
    productFetchBlocked = false;
    isCapturingFromWebTools = false;
    private _webToolsPollTimer: any = null;
    previewLightboxUrl = '';
    previewLightboxImages: string[] = [];
    previewLightboxIndex = -1;
    private _lightboxKeyHandler: ((ev: KeyboardEvent) => void) | null = null;
    productPickerTarget: {
        scene: AffiliateLivestreamScene;
        sub: any;
        sceneIndex: number;
        subIndex: number;
    } | null = null;
    productPickerCustomLabel = '';
    isLoadingProductImages = false;
    referenceImages: AffiliateReferenceImage[] = [];
    backdropImageUrl = '';
    backdropPreviewSrc = '';
    backdropLocalPath = '';
    backdropAspectRatio: AffiliateLivestreamAspect = '9:16';

    // Trạng thái trình phát danh sách video ở cột trái
    @ViewChild('playlistVideoPlayer') playlistVideoPlayerRef?: ElementRef<HTMLVideoElement>;
    activePlaylistKey = '';
    isPlaylistPlaying = false;
    isPlaylistMuted = false;
    playlistLoop = true;
    showBackdropInLeftPanel = false;

    // Trạng thái xử lý
    isGeneratingScript = false;
    isGeneratingBackdrop = false;
    backdropStatusText = '';
    mediaEngine: AffiliateMediaEngine = 'default';
    flowProjectUrl = '';
    flowProjectName = '';
    private readonly MEDIA_ENGINE_STORAGE_KEY = 'affiliate_livestream_media_engine';
    private _flowCancelRequested = false;
    isGeneratingAffiliateLink = false;
    generatingVideoSceneIds: Record<string, boolean> = {};
    generatingSceneVideoStatus: Record<string, string> = {};
    generatingVideoSubtitleKeys: Record<string, boolean> = {};
    generatingSubtitleVideoStatus: Record<string, string> = {};
    subtitleFlowErrors: Record<string, string> = {};
    copiedSubtitlePromptId = '';
    private _copiedPromptTimer: any = null;
    copiedProductDetails = false;
    private _copiedProductDetailsTimer: any = null;
    private _autoSaveTimer: any = null;
    generationPhaseText = '';
    isPreparingPreview = false;
    ttsProgressDone = 0;
    ttsProgressTotal = 0;
    ttsStatusText = '';
    private _skipTtsRequested = false;

    readonly minDurationMinutes = 1;
    readonly maxDurationMinutes = 180;
    readonly maxSceneDurationSec = 30;
    readonly durationPresets = [1, 30, 60, 90, 120, 150, 180];
    readonly subtitleDurationOptions: number[] = [1, 5, 8, 10, 15, 20, 25, 30];

    readonly briefPresets: Array<{ label: string; text: string }> = [
        {
            label: 'Săn deal Flash Sale',
            text: 'Nhấn mạnh mức giá giảm sâu duy nhất trong khung giờ livestream, tạo cảm giác khan hiếm số lượng mã ưu đãi và nhắc người xem bấm vào giỏ hàng góc trái màn hình chốt đơn ngay.',
        },
        {
            label: 'Review thực tế & Demo',
            text: 'Mở hộp và quay cận chi tiết sản phẩm, phân tích ưu điểm nổi bật khi dùng thực tế, so sánh với sản phẩm cùng phân khúc để tạo sự tin tưởng trước khi chốt đơn.',
        },
        {
            label: 'Tư vấn hỏi đáp Q&A',
            text: 'Chủ động giải đáp các thắc mắc phổ biến của khách về chất lượng, cách chọn phân loại, bảo hành, miễn phí vận chuyển và chính sách đổi trả trên Shopee.',
        },
        {
            label: 'Chốt đơn giỏ hàng Affiliate',
            text: 'Hướng dẫn người xem bấm vào giỏ hàng góc trái, áp thêm mã voucher freeship của sàn và lặp lại lời kêu gọi đặt hàng sau mỗi 2 phút.',
        },
    ];

    readonly fashionBriefPresets: Array<{ label: string; text: string }> = [
        {
            label: 'Đi lại tự nhiên',
            text: 'Người mẫu thời trang bước đi chậm rãi tự nhiên, xoay người góc nghiêng 3/4 khoe trọn phom dáng, độ rũ chất vải và thần thái thư thái, hoàn toàn không có lời thoại.',
        },
        {
            label: 'Dạo phố Street Style',
            text: 'Phong cách dạo phố tự nhiên ngoài trời, người mẫu bước đi phóng khoáng, dừng nhẹ tạo dáng đời thường và ngoái nhìn ống kính tự tin, không nói chuyện hay bán hàng.',
        },
        {
            label: 'Studio tối giản',
            text: 'Không gian studio thời trang tối giản ánh sáng mềm, người mẫu di chuyển uyển chuyển khoe đường cắt may tinh tế, xoay nhẹ nửa vòng lộ dáng sau, giữ vẻ thanh lịch hoàn toàn im lặng.',
        },
        {
            label: 'Cận chất vải & Phối đồ',
            text: 'Kết hợp góc toàn thân khi bước đi và góc trung cận nhẹ khoe chất liệu vải, chi tiết cổ áo/tay áo và tổng thể phối đồ gọn đẹp, không thoại, không cử chỉ livestream.',
        },
    ];

    readonly voiceOptions: Array<{ value: AffiliateLivestreamVoice; label: string }> = [
        { value: 'vi-VN-HoaiMyNeural', label: 'Giọng nữ - Hoài My (Edge TTS)' },
        { value: 'vi-VN-NamMinhNeural', label: 'Giọng nam - Nam Minh (Edge TTS)' },
        { value: 'none', label: 'Chỉ chạy phụ đề nhắc lời (không tạo giọng)' },
    ];

    readonly modelGenderOptions: Array<{ value: AffiliateLivestreamVoice; label: string }> = [
        { value: 'vi-VN-HoaiMyNeural', label: 'Người mẫu nữ (Mặc định)' },
        { value: 'vi-VN-NamMinhNeural', label: 'Người mẫu nam (Mặc định)' },
    ];

    readonly aspectOptions: Array<{ value: AffiliateLivestreamAspect; label: string }> = [
        { value: '9:16', label: 'Dọc 9:16 (Shopee Live / TikTok)' },
        { value: '16:9', label: 'Ngang 16:9 (YouTube / Facebook)' },
    ];

    readonly fashionAspectOptions: Array<{ value: AffiliateLivestreamAspect; label: string }> = [
        { value: '9:16', label: 'Dọc 9:16 (Lookbook / TikTok / Reels)' },
        { value: '16:9', label: 'Ngang 16:9 (Lookbook ngang / YouTube)' },
    ];

    readonly fashionBackdropPromptPresets: Array<{ label: string; text: string }> = [
        {
            label: 'Studio tối giản',
            text: 'Không gian studio thời trang tối giản tường kem sáng, ánh nắng mềm xuyên qua rèm cửa, sàn trống rộng để người mẫu bước đi tự nhiên, không bàn livestream, không chữ quảng cáo.',
        },
        {
            label: 'Dạo phố / Cà phê',
            text: 'Bối cảnh góc phố kiến trúc hiện đại hoặc hiên quán cà phê ngập nắng dịu, hậu cảnh xóa phông tự nhiên, người mẫu đứng dáng toàn thân thoải mái chuẩn lookbook street style.',
        },
        {
            label: 'Boutique sang trọng',
            text: 'Không gian boutique thời trang tinh tế với gương lớn, giá treo tối giản phía xa và ánh sáng ấm dịu, tạo chiều sâu tự nhiên cho người mẫu bước đi khoe trang phục.',
        },
        {
            label: 'Chỉ gắn logo',
            text: 'Giữ khung hình lookbook sạch hoàn toàn, chỉ gắn logo thương hiệu đính kèm thật nhỏ và tinh tế ở góc trên trái, tuyệt đối không thêm banner giá hay chữ khuyến mãi.',
        },
    ];

    get isSilentFashionMode(): boolean {
        return this.videoMode === 'fashion_model';
    }

    get effectiveVisualDirection(): AffiliateVisualDirection {
        return this._livestreamService.resolveVisualDirection(
            this.visualStyle,
            this.backdropCustomPrompt,
            this.brief,
            this.referenceImages,
        );
    }

    get isStylizedVisualMode(): boolean {
        return this.effectiveVisualDirection.isStylized;
    }

    get styleReferenceCount(): number {
        return this.referenceImages.filter((r) => r.role === 'style').length;
    }

    setVisualStyle(nextStyle: AffiliateVisualStyle): void {
        if (this.visualStyle === nextStyle) return;
        this.visualStyle = nextStyle;
        try {
            localStorage.setItem(this.VISUAL_STYLE_PREF_STORAGE_KEY, nextStyle);
        } catch (_) {}
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    get activeBriefPresets(): Array<{ label: string; text: string }> {
        return this.isSilentFashionMode ? this.fashionBriefPresets : this.briefPresets;
    }

    get activeAspectOptions(): Array<{ value: AffiliateLivestreamAspect; label: string }> {
        return this.isSilentFashionMode ? this.fashionAspectOptions : this.aspectOptions;
    }

    get activeBackdropPromptPresets(): Array<{ label: string; text: string }> {
        return this.isSilentFashionMode ? this.fashionBackdropPromptPresets : this.backdropPromptPresets;
    }

    setVideoMode(mode: AffiliateVideoMode): void {
        if (this.videoMode === mode) return;
        this.videoMode = mode;
        if (mode === 'fashion_model') {
            if (this.voice === 'none') {
                this.voice = this._lastSelectedTtsVoice !== 'none' ? this._lastSelectedTtsVoice : 'vi-VN-HoaiMyNeural';
            }
        } else if (!this.isElectronEnv) {
            this.voice = 'none';
            this.useTts = false;
        }
        try {
            localStorage.setItem(this.VIDEO_MODE_PREF_STORAGE_KEY, mode);
        } catch (_) {}
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    get backdropPromptPresets(): Array<{ label: string; text: string }> {
        const price = Number(this.product?.price) || 0;
        const origPrice = Number(this.product?.original_price) || 0;
        const priceLabel = price > 0 ? `${price.toLocaleString('vi-VN')}Đ` : 'GIÁ DEAL SỐC';
        const discountPct =
            origPrice > price && price > 0 ? Math.round(((origPrice - price) / origPrice) * 100) : 0;
        const dealText =
            discountPct > 0
                ? `Gắn banner khuyến mãi nổi bật màu đỏ-vàng góc trên phải: "DEAL SỐC ${priceLabel} · GIẢM ${discountPct}% DUY NHẤT TRÊN LIVE".`
                : `Gắn banner khuyến mãi nổi bật màu đỏ-vàng góc trên phải: "DEAL SỐC ${priceLabel} · DUY NHẤT TRÊN LIVE".`;

        return [
            {
                label: 'Logo & Tên kênh 3D',
                text: 'Gắn logo thương hiệu đính kèm ở góc trên trái kèm chữ tiêu đề hiệu ứng 3D ánh sáng nổi bật tên kênh/shop, có viền sáng và đổ bóng sắc nét.',
            },
            {
                label: 'Banner Deal & Giảm giá',
                text: dealText,
            },
            {
                label: 'Tem Freeship & Giỏ hàng',
                text: 'Thêm tem/huy hiệu khuyến mãi sắc nét góc dưới khung hình: "FREESHIP XTRA · VOUCHER GIẢM THÊM · BẤM GIỎ HÀNG GÓC TRÁI".',
            },
            {
                label: 'Hiệu ứng chữ Neon / Vàng kim',
                text: 'Trang trí hiệu ứng chữ tiêu đề 3D ánh kim/Neon chuyên nghiệp kiểu mega-live, bố cục thoáng đẹp ở phần trên khung hình, tuyệt đối không che mặt diễn viên và sản phẩm.',
            },
        ];
    }

    get isElectronEnv(): boolean {
        return !!(window as any).electron?.invoke;
    }

    get isMitomAiEnabled(): boolean {
        return this._livestreamService.isMitomAiEnabled();
    }

    get isGoogleFlowEngine(): boolean {
        return this.isElectronEnv && this.mediaEngine === 'google_flow';
    }

    setMediaEngine(engine: AffiliateMediaEngine): void {
        this.mediaEngine = engine === 'google_flow' ? 'google_flow' : 'default';
        try {
            localStorage.setItem(this.MEDIA_ENGINE_STORAGE_KEY, this.mediaEngine);
        } catch (_) {}
        this._cdr.markForCheck();
    }

    cancelFlowGeneration(): void {
        this._flowCancelRequested = true;
        this._toastr.info('Đang hủy tác vụ Google Flow...');
    }

    get mitomVideoModelLabel(): string {
        return this._livestreamService.getMitomVideoModel();
    }

    get isAnySceneVideoGenerating(): boolean {
        return (
            Object.values(this.generatingVideoSceneIds).some(Boolean) ||
            Object.values(this.generatingVideoSubtitleKeys).some(Boolean)
        );
    }

    isGeneratingVideoForScene(scene: AffiliateLivestreamScene | null | undefined): boolean {
        return !!(scene?.id && this.generatingVideoSceneIds[scene.id]);
    }

    getSubtitleKey(
        scene: AffiliateLivestreamScene | null | undefined,
        sub: any,
        sceneIndex: number,
        subIndex: number,
    ): string {
        return String(sub?.id || `${scene?.id || sceneIndex}_${subIndex}`);
    }

    isGeneratingVideoForSubtitle(
        scene: AffiliateLivestreamScene | null | undefined,
        sub: any,
        sceneIndex: number,
        subIndex: number,
    ): boolean {
        const key = this.getSubtitleKey(scene, sub, sceneIndex, subIndex);
        return !!this.generatingVideoSubtitleKeys[key];
    }

    clearSubtitleFlowError(subKey: string): void {
        if (!subKey || !this.subtitleFlowErrors[subKey]) return;
        const next = { ...this.subtitleFlowErrors };
        delete next[subKey];
        this.subtitleFlowErrors = next;
        this._cdr.markForCheck();
    }

    openFlowProjectInWebTools(): void {
        const uuid = this._livestreamService.getLivestreamUuid(this.product);
        const projectKey =
            String(this.product?.offer_id || '').trim() ||
            String(uuid || '').trim() ||
            String(this.product?.product_name || '').trim();
        const projectName = String(this.product?.product_name || '').trim() || 'AI.Type Product';
        this._livestreamService.openGoogleFlowProject(this.flowProjectUrl, projectKey, projectName);
    }

    get estimatedSceneCount(): number {
        return this._livestreamService.calculateSceneCount(this.durationMinutes);
    }

    get totalScriptSeconds(): number {
        return this._livestreamService.computeTotalDurationSec(this.scenes);
    }

    get totalScriptLines(): number {
        return this.scenes.reduce((acc, s) => acc + (s.subtitles?.length || 0), 0);
    }

    get importedVideoItems(): Array<{
        key: string;
        type: 'scene' | 'subtitle';
        order: number;
        sceneIndex: number;
        subIndex: number;
        scene: AffiliateLivestreamScene;
        sub?: any;
        label: string;
        name: string;
        url: string;
        localPath: string;
        duration: number;
    }> {
        const list: Array<{
            key: string;
            type: 'scene' | 'subtitle';
            order: number;
            sceneIndex: number;
            subIndex: number;
            scene: AffiliateLivestreamScene;
            sub?: any;
            label: string;
            name: string;
            url: string;
            localPath: string;
            duration: number;
        }> = [];
        let order = 0;
        this.scenes.forEach((scene, sceneIndex) => {
            if (scene?.videoUrl) {
                order += 1;
                list.push({
                    key: `scene_${scene.id || sceneIndex}`,
                    type: 'scene',
                    order,
                    sceneIndex,
                    subIndex: -1,
                    scene,
                    label: `Cảnh ${sceneIndex + 1}`,
                    name: scene.videoName || `canh_${sceneIndex + 1}.mp4`,
                    url: scene.videoUrl,
                    localPath: scene.videoLocalPath || '',
                    duration: Number(scene.videoDurationSec) || this.getSceneDurationSec(scene),
                });
                return;
            }
            // Tương thích ngược với các bản nháp cũ còn gắn video lẻ theo từng câu thoại
            (scene.subtitles || []).forEach((sub, subIndex) => {
                if (sub?.videoUrl) {
                    order += 1;
                    list.push({
                        key: `sub_${sub.id || `${sceneIndex}_${subIndex}`}`,
                        type: 'subtitle',
                        order,
                        sceneIndex,
                        subIndex,
                        scene,
                        sub,
                        label: `Cảnh ${sceneIndex + 1}.${subIndex + 1}`,
                        name: sub.videoName || `video_${order}.mp4`,
                        url: sub.videoUrl,
                        localPath: sub.videoLocalPath || '',
                        duration: Number(sub.duration) || 1,
                    });
                }
            });
        });
        return list;
    }

    get activePlaylistIndex(): number {
        const items = this.importedVideoItems;
        if (items.length === 0) return -1;
        if (this.activePlaylistKey) {
            const idx = items.findIndex((it) => it.key === this.activePlaylistKey);
            if (idx >= 0) return idx;
        }
        return 0;
    }

    get activePlaylistClip() {
        const items = this.importedVideoItems;
        const idx = this.activePlaylistIndex;
        return idx >= 0 && idx < items.length ? items[idx] : null;
    }

    get isShowingPlaylistPlayer(): boolean {
        return this.importedVideoCount > 0 && !this.showBackdropInLeftPanel && !this.isGeneratingBackdrop;
    }

    get importedSceneVideoCount(): number {
        return this.scenes.filter((s) => !!s?.videoUrl).length;
    }

    get importedSubtitleVideoCount(): number {
        return this.scenes.reduce(
            (acc, s) => acc + (s?.videoUrl ? 0 : (s?.subtitles || []).filter((sub) => !!sub?.videoUrl).length),
            0,
        );
    }

    get importedVideoCount(): number {
        return this.importedVideoItems.length;
    }

    get ttsProgressPercent(): number {
        if (!this.ttsProgressTotal) return 0;
        return Math.min(100, Math.round((this.ttsProgressDone / this.ttsProgressTotal) * 100));
    }

    get isTtsActive(): boolean {
        return !this.isSilentFashionMode && this.useTts && this.voice !== 'none' && this.isElectronEnv;
    }

    constructor(
        @Inject(MAT_DIALOG_DATA) public data: AffiliateLivestreamDialogData,
        private _dialogRef: MatDialogRef<AffiliateLivestreamDialogComponent, AffiliateLivestreamDialogResult>,
        private _livestreamService: AffiliateLivestreamService,
        private _shopeeOffersService: ShopeeOffersService,
        private _multiAccountService: MultiAccountService,
        private _userSettingsService: UserSettingsService,
        private _userClientService: UserClientService,
        private _clipboard: Clipboard,
        private _toastr: ToastrService,
        private _cdr: ChangeDetectorRef,
    ) {
        this.product = data?.product || ({} as ShopeeOfferItem);
        this.username = data?.username || 'admin';
        this.ctaTemplate = data?.ctaTemplate || '';
        this.isDemo = !!data?.isDemo;
        this.startBlank = !!data?.startBlank;
        this.demoPriceInput = Number(this.product?.price) > 0 ? Number(this.product.price) : null;
        try {
            const savedMode = localStorage.getItem(this.VIDEO_MODE_PREF_STORAGE_KEY);
            if (savedMode === 'fashion_model' || savedMode === 'livestream') {
                this.videoMode = savedMode;
            }
            const savedVisual = localStorage.getItem(this.VISUAL_STYLE_PREF_STORAGE_KEY) as AffiliateVisualStyle | null;
            if (savedVisual && this.visualStyleOptions.some((opt) => opt.value === savedVisual)) {
                this.visualStyle = savedVisual;
            }
        } catch (_) {}
        if (!this.isElectronEnv) {
            this.voice = this.videoMode === 'fashion_model' ? 'vi-VN-HoaiMyNeural' : 'none';
            this.useTts = false;
        } else {
            try {
                const savedPref = localStorage.getItem(this.TTS_PREF_STORAGE_KEY);
                if (savedPref === 'false') {
                    this.useTts = false;
                } else if (savedPref === 'true') {
                    this.useTts = true;
                }
            } catch (_) {}
        }
        if (this.isElectronEnv) {
            this.mediaEngine = 'google_flow';
            try {
                const savedEngine = localStorage.getItem(this.MEDIA_ENGINE_STORAGE_KEY);
                if (savedEngine === 'google_flow' || savedEngine === 'default') {
                    this.mediaEngine = savedEngine;
                }
            } catch (_) {}
        }
    }

    ngOnInit(): void {
        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(() => {
                this._cdr.markForCheck();
            });

        let draft: AffiliateLivestreamDraft | null = null;
        if (!(this.isDemo && this.startBlank)) {
            try {
                draft = this._livestreamService.loadDraft(this.product);
                if (draft) {
                    this.videoMode = draft.videoMode === 'fashion_model' ? 'fashion_model' : 'livestream';
                    if (draft.visualStyle && this.visualStyleOptions.some((opt) => opt.value === draft.visualStyle)) {
                        this.visualStyle = draft.visualStyle;
                    }
                    this.brief = draft.brief || '';
                    this.backdropCustomPrompt = draft.backdropCustomPrompt || '';
                    this.durationMinutes = draft.durationMinutes || 10;
                    this.maxSubtitleSeconds = this.subtitleDurationOptions.includes(Number(draft.maxSubtitleSeconds))
                        ? Number(draft.maxSubtitleSeconds)
                        : 15;
                    this.style = draft.style || '';
                    this.voice =
                        this.videoMode === 'fashion_model'
                            ? draft.voice && draft.voice !== 'none'
                                ? draft.voice
                                : 'vi-VN-HoaiMyNeural'
                            : this.isElectronEnv
                              ? draft.voice || 'vi-VN-HoaiMyNeural'
                              : 'none';
                    if (this.voice !== 'none') {
                        this._lastSelectedTtsVoice = this.voice;
                    }
                    if (!this.isElectronEnv) {
                        this.useTts = false;
                    } else if (typeof draft.useTts === 'boolean') {
                        this.useTts = draft.useTts && this.voice !== 'none';
                    } else {
                        this.useTts = this.voice !== 'none';
                    }
                    this.aspectRatio = draft.aspectRatio || '9:16';
                    this.scriptTitle = draft.title || '';
                    this.hookSummary = draft.hookSummary || '';
                    this.scenes = Array.isArray(draft.scenes)
                        ? this._livestreamService.enforceMaxSceneDuration(
                              draft.scenes.filter(Boolean).map((sc) => ({
                                  ...sc,
                                  imageUrl:
                                      sc.imageUrl && this.isElectronEnv
                                          ? this._livestreamService.toElectronMediaUrl(sc.imageUrl)
                                          : sc.imageUrl || '',
                                  videoUrl:
                                      (sc.videoLocalPath || sc.videoUrl) && this.isElectronEnv
                                          ? this._livestreamService.toElectronMediaUrl(sc.videoLocalPath || sc.videoUrl || '')
                                          : sc.videoUrl || '',
                                  subtitles: (sc.subtitles || []).filter(Boolean).map((sub) => ({
                                      ...sub,
                                      videoUrl:
                                          (sub.videoLocalPath || sub.videoUrl) && this.isElectronEnv
                                              ? this._livestreamService.toElectronMediaUrl(sub.videoLocalPath || sub.videoUrl || '')
                                              : sub.videoUrl || '',
                                  })),
                              })),
                              this.maxSceneDurationSec,
                              this.maxSceneDurationSec,
                          )
                        : [];
                    this.generatedBy = draft.generatedBy || 'ai';
                    this.referenceImages = Array.isArray(draft.referenceImages)
                        ? draft.referenceImages.filter(Boolean).map((r) => ({ ...r }))
                        : [];
                    const normalizedBackdropUrl =
                        draft.backdropLocalPath || draft.backdropImageUrl
                            ? this.isElectronEnv
                                ? this._livestreamService.toElectronMediaUrl(
                                      draft.backdropLocalPath || draft.backdropImageUrl || '',
                                  )
                                : draft.backdropImageUrl || ''
                            : '';
                    this.backdropImageUrl = normalizedBackdropUrl;
                    this.backdropPreviewSrc = normalizedBackdropUrl;
                    this.backdropLocalPath = draft.backdropLocalPath || '';
                    this.backdropAspectRatio = draft.backdropAspectRatio || this.aspectRatio;
                    this.flowProjectUrl = draft.flowProjectUrl || '';
                    this.flowProjectName = draft.flowProjectName || '';
                    this.selectedProductImageUrl = draft.selectedProductImageUrl || '';
                    this.hasLoadedDraft = this.scenes.length > 0;
                }
            } catch (err) {
                console.warn('[AffiliateLivestreamDialog] Lỗi nạp bản nháp:', err);
            }
        }

        // Khởi tạo bộ ảnh, chi tiết & mô tả sản phẩm từ dữ liệu đã đồng bộ / bản nháp
        const initialServerImgCount = Array.isArray(this.product?.images) ? this.product.images.length : 0;
        const initialServerHasDesc = !!(this.product?.description && this.product.description.trim());
        this.mergeProductImages([
            this.product?.image_url || '',
            ...(Array.isArray(this.product?.images) ? this.product.images : []),
            ...(Array.isArray(draft?.productImages) ? draft.productImages : []),
            ...(Array.isArray(draft?.product?.images) ? draft.product.images : []),
        ]);
        this.applyProductDetails({
            attributes: this.product?.attributes?.length ? this.product.attributes : draft?.productAttributes || [],
            variations: this.product?.variations?.length ? this.product.variations : draft?.productVariations || [],
            description: this.product?.description || draft?.productDescription || '',
        });
        if (!this.selectedProductImageUrl || !this.productImages.includes(this.selectedProductImageUrl)) {
            this.selectedProductImageUrl = this.productImages[0] || this.product?.image_url || '';
        }

        if (this.isElectronEnv && !this.isDemo) {
            this.hydrateFromLocalDbAndSync(initialServerImgCount, initialServerHasDesc);
        }

        // Nạp danh sách phong cách có sẵn trong Cài đặt -> Phong cách
        const cachedStyles = this._multiAccountService.getItem('styles');
        if (Array.isArray(cachedStyles) && cachedStyles.length > 0) {
            this.applyLoadedStyles(cachedStyles);
        }

        this._multiAccountService.activeAccount$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((account: any) => {
                if (account && Array.isArray(account.styles) && account.styles.length > 0) {
                    this.applyLoadedStyles(account.styles);
                }
            });

        if (this.appStyles.length === 0 && this.username) {
            this._userClientService
                .profile({ name: this.username })
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe({
                    next: (res: any) => {
                        if (res?.success && Array.isArray(res?.data?.styles) && res.data.styles.length > 0) {
                            this._multiAccountService.setItem('styles', res.data.styles);
                            this.applyLoadedStyles(res.data.styles);
                        }
                    },
                    error: () => {},
                });
        }

        this._cdr.markForCheck();
    }

    ngOnDestroy(): void {
        this._flowCancelRequested = true;
        if (this._copiedPromptTimer) {
            clearTimeout(this._copiedPromptTimer);
            this._copiedPromptTimer = null;
        }
        if (this._copiedProductDetailsTimer) {
            clearTimeout(this._copiedProductDetailsTimer);
            this._copiedProductDetailsTimer = null;
        }
        this.flushAutoSaveDraft();
        this.pausePlaylistPlayer();
        this.stopWebToolsCapture();
        this._unbindLightboxKeys();
        this._unsubscribeAll.next();
        this._unsubscribeAll.complete();
    }

    toggleLeftPanelView(): void {
        if (this.importedVideoCount === 0) return;
        this.showBackdropInLeftPanel = !this.showBackdropInLeftPanel;
        if (this.showBackdropInLeftPanel) {
            this.pausePlaylistPlayer();
        }
        this._cdr.markForCheck();
    }

    pausePlaylistPlayer(): void {
        const el = this.playlistVideoPlayerRef?.nativeElement;
        if (el) {
            try {
                el.pause();
            } catch (_) {}
        }
        this.isPlaylistPlaying = false;
    }

    selectPlaylistClip(index: number, autoplay = true): void {
        const items = this.importedVideoItems;
        if (index < 0 || index >= items.length) return;
        const target = items[index];
        this.showBackdropInLeftPanel = false;
        this.activePlaylistKey = target.key;
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}

        setTimeout(() => {
            const el = this.playlistVideoPlayerRef?.nativeElement;
            if (!el) return;
            try {
                if (el.getAttribute('src') !== target.url) {
                    el.src = target.url;
                    el.load();
                } else {
                    el.currentTime = 0;
                }
                el.muted = this.isPlaylistMuted;
                if (autoplay) {
                    el.play()
                        .then(() => {
                            this.isPlaylistPlaying = true;
                            this._cdr.markForCheck();
                        })
                        .catch(() => {
                            this.isPlaylistPlaying = false;
                            this._cdr.markForCheck();
                        });
                } else {
                    el.pause();
                    this.isPlaylistPlaying = false;
                    this._cdr.markForCheck();
                }
            } catch (_) {}
        }, 0);
    }

    togglePlaylistPlayPause(): void {
        const items = this.importedVideoItems;
        if (items.length === 0) return;
        const el = this.playlistVideoPlayerRef?.nativeElement;
        if (!el) return;
        if (el.paused || el.ended) {
            const active = this.activePlaylistClip || items[0];
            if (!active) return;
            this.activePlaylistKey = active.key;
            if (el.getAttribute('src') !== active.url) {
                el.src = active.url;
                el.load();
            }
            el.muted = this.isPlaylistMuted;
            el.play()
                .then(() => {
                    this.isPlaylistPlaying = true;
                    this._cdr.markForCheck();
                })
                .catch(() => {
                    this.isPlaylistPlaying = false;
                    this._cdr.markForCheck();
                });
        } else {
            el.pause();
            this.isPlaylistPlaying = false;
            this._cdr.markForCheck();
        }
    }

    prevPlaylistClip(): void {
        const items = this.importedVideoItems;
        if (items.length === 0) return;
        const cur = this.activePlaylistIndex;
        const prevIdx = cur > 0 ? cur - 1 : items.length - 1;
        this.selectPlaylistClip(prevIdx, true);
    }

    nextPlaylistClip(): void {
        const items = this.importedVideoItems;
        if (items.length === 0) return;
        const cur = this.activePlaylistIndex;
        const nextIdx = (cur + 1) % items.length;
        this.selectPlaylistClip(nextIdx, true);
    }

    togglePlaylistLoop(): void {
        this.playlistLoop = !this.playlistLoop;
        this._cdr.markForCheck();
    }

    togglePlaylistMute(): void {
        this.isPlaylistMuted = !this.isPlaylistMuted;
        const el = this.playlistVideoPlayerRef?.nativeElement;
        if (el) {
            el.muted = this.isPlaylistMuted;
        }
        this._cdr.markForCheck();
    }

    onPlaylistVideoPlay(): void {
        this.isPlaylistPlaying = true;
        this._cdr.markForCheck();
    }

    onPlaylistVideoPause(): void {
        const el = this.playlistVideoPlayerRef?.nativeElement;
        if (el && !el.ended) {
            this.isPlaylistPlaying = false;
            this._cdr.markForCheck();
        }
    }

    onPlaylistVideoVolumeChange(): void {
        const el = this.playlistVideoPlayerRef?.nativeElement;
        if (el) {
            this.isPlaylistMuted = !!el.muted;
            this._cdr.markForCheck();
        }
    }

    onPlaylistVideoEnded(): void {
        const items = this.importedVideoItems;
        if (items.length === 0) {
            this.isPlaylistPlaying = false;
            this._cdr.markForCheck();
            return;
        }
        const cur = this.activePlaylistIndex;
        if (cur + 1 < items.length) {
            this.selectPlaylistClip(cur + 1, true);
        } else if (this.playlistLoop) {
            this.selectPlaylistClip(0, true);
        } else {
            this.isPlaylistPlaying = false;
            this._cdr.markForCheck();
        }
    }

    private applyLoadedStyles(rawStyles: any[]): void {
        const normalized: AppWritingStyle[] = (rawStyles || [])
            .filter((s) => s && typeof s === 'object' && String(s.name || '').trim())
            .map((s) => ({
                name: String(s.name).trim(),
                desc: String(s.desc || '').trim(),
                avatar: s.avatar || '',
            }));

        this.appStyles = normalized;

        // Nếu chưa chọn phong cách hoặc đang mang mã cũ trước đây -> tự chọn phong cách bán hàng/review phù hợp hoặc mục đầu tiên
        const legacyCodes = ['energetic', 'expert_review', 'storytelling', 'luxury'];
        if (!this.isDemo && normalized.length > 0 && (!this.style || legacyCodes.includes(this.style))) {
            const preferred =
                normalized.find((s) => /bán hàng|livestream|live|chốt đơn/i.test(s.name)) ||
                normalized.find((s) => /review/i.test(s.name)) ||
                normalized[0];
            this.style = preferred.name;
        }
        this._cdr.markForCheck();
    }

    hasStyleOption(styleName: string): boolean {
        return this.appStyles.some((s) => s.name === styleName);
    }

    private getSelectedStyleDescription(): string {
        const matched = this.appStyles.find((s) => s.name === this.style);
        return matched?.desc || '';
    }

    selectDurationPreset(mins: number): void {
        this.durationMinutes = mins;
        this._cdr.markForCheck();
    }

    getDurationPercent(mins: number): number {
        const span = this.maxDurationMinutes - this.minDurationMinutes;
        if (span <= 0) return 0;
        return ((mins - this.minDurationMinutes) / span) * 100;
    }

    onSliderInput(event: Event): void {
        const target = event.target as HTMLInputElement | null;
        if (!target) return;
        const val = Number(target.value);
        if (isFinite(val)) {
            this.durationMinutes = Math.max(
                this.minDurationMinutes,
                Math.min(this.maxDurationMinutes, Math.round(val)),
            );
            this._cdr.markForCheck();
        }
    }

    onDurationInputChange(): void {
        const num = Number(this.durationMinutes);
        if (!isFinite(num) || num < this.minDurationMinutes) {
            this.durationMinutes = this.minDurationMinutes;
        } else if (num > this.maxDurationMinutes) {
            this.durationMinutes = this.maxDurationMinutes;
        } else {
            this.durationMinutes = Math.round(num);
        }
        this._cdr.markForCheck();
    }

    applyBriefPreset(presetText: string): void {
        const current = (this.brief || '').trim();
        if (!current) {
            this.brief = presetText;
        } else if (!current.includes(presetText)) {
            this.brief = `${current}\n${presetText}`;
        }
        this._cdr.markForCheck();
    }

    applyBackdropPromptPreset(presetText: string): void {
        const current = (this.backdropCustomPrompt || '').trim();
        if (!current) {
            this.backdropCustomPrompt = presetText;
        } else if (!current.includes(presetText)) {
            this.backdropCustomPrompt = `${current}\n${presetText}`;
        }
        this._cdr.markForCheck();
    }

    getSceneTimeRange(sceneIndex: number): string {
        let startSec = 0;
        for (let i = 0; i < sceneIndex; i++) {
            const sc = this.scenes[i];
            startSec += (sc.subtitles || []).reduce((acc, sub) => acc + (Number(sub.duration) || 5), 0);
        }
        const curSc = this.scenes[sceneIndex];
        const dur = (curSc?.subtitles || []).reduce((acc, sub) => acc + (Number(sub.duration) || 5), 0);
        return `${this._livestreamService.formatDurationMMSS(startSec)} - ${this._livestreamService.formatDurationMMSS(startSec + dur)}`;
    }

    formatMMSS(seconds: number): string {
        return this._livestreamService.formatDurationMMSS(seconds);
    }

    get productAffiliateLink(): string {
        return this._shopeeOffersService.getBestAffiliateLink(this.product);
    }

    async copyProductAffiliateLink(): Promise<void> {
        const existing = this.productAffiliateLink;
        if (existing) {
            this._clipboard.copy(existing);
            this._toastr.success(`Đã sao chép link Affiliate: ${existing}`);
            return;
        }
        if (this.isGeneratingAffiliateLink) return;
        this.isGeneratingAffiliateLink = true;
        this._cdr.markForCheck();
        try {
            const res = await this._shopeeOffersService.generateAffiliateLinks([this.product], {
                persist: true,
                username: this.username,
            });
            const generated = this.productAffiliateLink;
            if (generated) {
                this._clipboard.copy(generated);
                this._toastr.success(`Đã tạo và sao chép link Affiliate: ${generated}`, 'Link Affiliate Shopee');
                try {
                    const existingDraft = this._livestreamService.loadDraft(this.product);
                    if (existingDraft) {
                        await this._livestreamService.saveDraft({
                            ...existingDraft,
                            product: {
                                ...existingDraft.product,
                                short_link: this.product.short_link || '',
                                offer_link: this.product.offer_link || '',
                            },
                        });
                    }
                } catch (_) {}
            } else {
                this._toastr.warning(
                    res.needLogin
                        ? 'Hãy đăng nhập affiliate.shopee.vn trên Web Tools (hoặc cấu hình App ID + Secret Shopee) rồi bấm lại để tạo link Affiliate thật.'
                        : `Chưa tạo được link Affiliate Shopee (${res.error || 'kiểm tra đăng nhập affiliate.shopee.vn'}).`,
                    'Link Affiliate Shopee',
                    { timeOut: 7000 },
                );
            }
        } catch (err: any) {
            this._toastr.error(`Lỗi tạo link Affiliate: ${err?.message || 'Không xác định'}`);
        } finally {
            this.isGeneratingAffiliateLink = false;
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    formatVnd(amount: number | undefined): string {
        const num = Number(amount) || 0;
        if (num <= 0) return '-';
        return num.toLocaleString('vi-VN') + ' ₫';
    }

    getSceneDurationSec(scene: AffiliateLivestreamScene): number {
        return (scene?.subtitles || []).reduce((acc, sub) => acc + Math.max(1, Math.round(Number(sub?.duration) || 1)), 0);
    }

    addScene(): void {
        const idx = this.scenes.length + 1;
        const defaultDur = Math.min(this.maxSubtitleSeconds || (this.isSilentFashionMode ? 8 : 15), this.maxSceneDurationSec);
        this.scenes.push({
            id: `scene_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            phase: `Phân cảnh ${idx}`,
            title: this.isSilentFashionMode ? `Nhịp catwalk / lookbook bổ sung ${idx}` : `Nội dung bổ sung ${idx}`,
            actionCue: this.isSilentFashionMode
                ? 'Góc quay toàn thân mượt mà, người mẫu đi lại tự nhiên khoe phom dáng trang phục, hoàn toàn không thoại.'
                : 'Giơ rõ sản phẩm trước camera và nhắc khách bấm vào giỏ hàng góc trái.',
            durationSec: defaultDur,
            imageUrl: this.backdropImageUrl || this.selectedProductImageUrl || this.product?.image_url || '',
            subtitles: [
                {
                    id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                    text: '',
                    duration: defaultDur,
                },
            ],
        });
        this._cdr.markForCheck();
    }

    addSubtitleLine(scene: AffiliateLivestreamScene): void {
        if (!scene.subtitles) scene.subtitles = [];
        const currentSec = this.getSceneDurationSec(scene);
        const remainingSec = this.maxSceneDurationSec - currentSec;
        if (remainingSec <= 0) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? `Mỗi cảnh chỉ được phép tối đa ${this.maxSceneDurationSec} giây. Hãy rút gọn thời lượng các nhịp chuyển động hoặc thêm phân cảnh mới.`
                    : `Mỗi cảnh chỉ được phép tối đa ${this.maxSceneDurationSec} giây. Hãy rút gọn thời lượng các câu thoại hoặc tăng thời lượng livestream rồi tạo lại kịch bản.`,
                'Giới hạn thời lượng cảnh',
            );
            return;
        }
        scene.subtitles.push({
            id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            text: '',
            duration: Math.max(1, Math.min(this.maxSubtitleSeconds || 15, remainingSec)),
        });
        this.recalcSceneDuration(scene);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    removeSubtitleLine(scene: AffiliateLivestreamScene, subIndex: number): void {
        if (!scene.subtitles || scene.subtitles.length <= 1) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? 'Mỗi phân cảnh cần giữ lại ít nhất 1 nhịp chuyển động.'
                    : 'Mỗi phân cảnh cần giữ lại ít nhất 1 câu thoại.',
            );
            return;
        }
        scene.subtitles.splice(subIndex, 1);
        this.recalcSceneDuration(scene);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    removeScene(sceneIndex: number): void {
        if (this.scenes.length <= 1) {
            this._toastr.warning('Kịch bản cần có ít nhất 1 phân cảnh.');
            return;
        }
        this.scenes.splice(sceneIndex, 1);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    onSubtitleDurationChange(scene: AffiliateLivestreamScene, sub: any): void {
        let val = Math.round(Number(sub?.duration) || 1);
        if (!isFinite(val) || val < 1) val = 1;
        if (val > this.maxSceneDurationSec) val = this.maxSceneDurationSec;

        const otherSum = (scene?.subtitles || []).reduce(
            (acc, item) => (item === sub ? acc : acc + Math.max(1, Math.round(Number(item?.duration) || 1))),
            0,
        );
        const maxAllowedForSub = Math.max(1, this.maxSceneDurationSec - otherSum);
        if (val > maxAllowedForSub) {
            val = maxAllowedForSub;
            this._toastr.warning(
                `Mỗi cảnh chỉ được phép tối đa ${this.maxSceneDurationSec} giây (còn trống ${maxAllowedForSub}s cho câu này).`,
                'Giới hạn thời lượng cảnh',
            );
        }
        sub.duration = val;
        this.recalcSceneDuration(scene);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    recalcSceneDuration(scene: AffiliateLivestreamScene): void {
        scene.durationSec = (scene.subtitles || []).reduce(
            (acc, sub) => acc + Math.max(1, Math.round(Number(sub.duration) || 1)),
            0,
        );
    }

    getEstimatedSubtitleDurationSec(sub: any): number {
        const text = String(sub?.text || '').trim();
        if (!text) return 1;
        return this._livestreamService.estimateSpeechDurationSec(text, this.maxSceneDurationSec);
    }

    isSubtitleDurationOverestimated(sub: any): boolean {
        if (this.isSilentFashionMode) return false;
        const text = String(sub?.text || '').trim();
        if (!text || sub?.videoUrl) return false;
        const est = this.getEstimatedSubtitleDurationSec(sub);
        const cur = Math.round(Number(sub?.duration) || 0);
        return cur > est + 1;
    }

    fitSubtitleDurationToSpeech(scene: AffiliateLivestreamScene, sub: any): void {
        if (this.isSilentFashionMode) return;
        if (!scene || !sub || sub.videoUrl) return;
        const est = this.getEstimatedSubtitleDurationSec(sub);
        const otherSum = (scene.subtitles || []).reduce(
            (acc, item) => (item === sub ? acc : acc + Math.max(1, Math.round(Number(item?.duration) || 1))),
            0,
        );
        const maxAllowedForSub = Math.max(1, this.maxSceneDurationSec - otherSum);
        sub.duration = Math.max(1, Math.min(maxAllowedForSub, est));
        this.recalcSceneDuration(scene);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    onSubtitleTextChanged(scene: AffiliateLivestreamScene, sub: any): void {
        // Khi người dùng sửa lời thoại, hủy audio cũ để lần kiểm thử tạo lại giọng khớp nội dung mới
        if (sub.audioUrl) {
            sub.audioUrl = '';
            sub.voiceHash = '';
        }
        // Chế độ Livestream: tự động đồng bộ thời lượng câu thoại theo tốc độ đọc thực tế (~3.6 từ/giây) khi chưa gắn video lẻ.
        // Chế độ Người mẫu thời trang không thoại: giữ nguyên thời lượng hình ảnh người dùng chọn.
        if (!this.isSilentFashionMode && !sub.videoUrl && String(sub.text || '').trim()) {
            const est = this.getEstimatedSubtitleDurationSec(sub);
            const otherSum = (scene?.subtitles || []).reduce(
                (acc, item) => (item === sub ? acc : acc + Math.max(1, Math.round(Number(item?.duration) || 1))),
                0,
            );
            const maxAllowedForSub = Math.max(1, this.maxSceneDurationSec - otherSum);
            sub.duration = Math.max(1, Math.min(maxAllowedForSub, est));
            this.recalcSceneDuration(scene);
        }
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    private probeVideoElementDuration(url: string): Promise<number> {
        return new Promise((resolve) => {
            try {
                const v = document.createElement('video');
                v.preload = 'metadata';
                v.muted = true;
                const cleanup = () => {
                    v.onloadedmetadata = null;
                    v.onerror = null;
                    v.src = '';
                };
                v.onloadedmetadata = () => {
                    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
                    cleanup();
                    resolve(dur);
                };
                v.onerror = () => {
                    cleanup();
                    resolve(0);
                };
                v.src = url;
            } catch (_) {
                resolve(0);
            }
        });
    }

    private extractFileBasename(rawPath: string): string {
        const clean = String(rawPath || '').replace(/\\/g, '/').split('?')[0];
        return clean.split('/').pop() || 'video.mp4';
    }

    private distributeSceneDurationToSubtitles(scene: AffiliateLivestreamScene, targetSec: number): void {
        const subs = Array.isArray(scene?.subtitles) ? scene.subtitles : [];
        if (subs.length === 0) {
            scene.durationSec = Math.max(1, Math.min(this.maxSceneDurationSec, Math.round(targetSec)));
            return;
        }
        const clampedTarget = Math.max(1, Math.min(this.maxSceneDurationSec, Math.round(targetSec)));
        if (clampedTarget <= subs.length) {
            subs.forEach((sub) => {
                sub.duration = 1;
            });
            this.recalcSceneDuration(scene);
            return;
        }
        const remaining = clampedTarget - subs.length;
        const weights = subs.map((sub) => Math.max(1, Number(sub.duration) || String(sub.text || '').trim().length || 1));
        const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
        const extras = weights.map((w) => (w / totalWeight) * remaining);
        const floors = extras.map((e) => Math.floor(e));
        const leftover = remaining - floors.reduce((a, b) => a + b, 0);
        const order = extras
            .map((e, idx) => ({ idx, frac: e - floors[idx] }))
            .sort((a, b) => b.frac - a.frac);
        for (let i = 0; i < leftover && i < order.length; i++) {
            floors[order[i].idx] += 1;
        }
        subs.forEach((sub, idx) => {
            sub.duration = 1 + floors[idx];
        });
        this.recalcSceneDuration(scene);
    }

    private async applyImportedSceneVideo(
        scene: AffiliateLivestreamScene,
        sceneIndex: number,
        payload: { url: string; localPath: string; name: string; detectedSec: number; source?: 'import' | 'ai'; modelUsed?: string },
    ): Promise<void> {
        if (scene.videoUrl && String(scene.videoUrl).startsWith('blob:') && scene.videoUrl !== payload.url) {
            try {
                URL.revokeObjectURL(scene.videoUrl);
            } catch (_) {}
        }

        const hadSubtitleVideos = (scene.subtitles || []).some((sub) => !!sub?.videoUrl);
        scene.videoUrl = payload.url;
        scene.videoLocalPath = payload.localPath;
        scene.videoName = payload.name;

        if (payload.detectedSec > 0.3) {
            const roundedSec = Math.max(1, Math.round(payload.detectedSec));
            scene.videoDurationSec = roundedSec;
            if (roundedSec > this.maxSceneDurationSec) {
                this.distributeSceneDurationToSubtitles(scene, this.maxSceneDurationSec);
                if (payload.source !== 'ai') {
                    this._toastr.warning(
                        `Video tổng "${scene.videoName}" dài ${roundedSec}s vượt giới hạn ${this.maxSceneDurationSec}s/cảnh. Hệ thống đã đồng bộ khung thời lượng phụ đề ở ${this.maxSceneDurationSec}s.`,
                        'Giới hạn thời lượng cảnh',
                    );
                }
            } else {
                this.distributeSceneDurationToSubtitles(scene, roundedSec);
            }
        } else {
            scene.videoDurationSec = this.getSceneDurationSec(scene);
        }

        await this._livestreamService.saveDraft(this.buildDraftObject());
        this.showBackdropInLeftPanel = false;
        this.activePlaylistKey = `scene_${scene.id || sceneIndex}`;
        if (payload.source === 'ai') {
            this._toastr.success(
                `Đã dựng xong video khớp miệng cho Cảnh ${sceneIndex + 1} (${scene.videoDurationSec || this.getSceneDurationSec(scene)}s) bằng Mì Tôm AI${payload.modelUsed ? ' (' + payload.modelUsed + ')' : ''}.`,
                'Dựng video thành công',
            );
        } else {
            this._toastr.success(
                `Đã import video tổng "${scene.videoName}" (${scene.videoDurationSec || this.getSceneDurationSec(scene)}s) cho Cảnh ${sceneIndex + 1}${hadSubtitleVideos ? ' (sẽ thay thế các video lẻ của lời thoại trong cảnh này)' : ''}.`,
                'Import video tổng thành công',
            );
        }
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}
    }

    private async ensureBackdropAnchorUrl(
        scene: AffiliateLivestreamScene,
        onStatus: (msg: string) => void,
        engineOverride?: AffiliateMediaEngine,
    ): Promise<string> {
        let anchorUrl = this.backdropPreviewSrc || this.backdropImageUrl || '';
        if (anchorUrl) return anchorUrl;

        const visualDir = this.effectiveVisualDirection;
        onStatus(
            visualDir.isStylized
                ? `Đang tạo ảnh khung nền ${visualDir.labelVi} (${this.aspectRatio}) trước khi dựng video...`
                : this.isSilentFashionMode
                  ? `Đang tạo ảnh người mẫu lookbook (${this.aspectRatio}) trước khi dựng video...`
                  : `Đang tạo ảnh khung nền livestream (${this.aspectRatio}) trước khi dựng video...`,
        );

        try {
            const uuid = this._livestreamService.getLivestreamUuid(this.product);
            const bgRes = await this._livestreamService.generateLivestreamBackdropImage({
                product: this.product,
                selectedProductImageUrl: this.selectedProductImageUrl || this.product.image_url,
                productImages: this.productImages,
                videoMode: this.videoMode,
                visualStyle: this.visualStyle,
                brief: this.brief,
                backdropCustomPrompt: this.backdropCustomPrompt,
                style: this.style,
                styleDescription: this.getSelectedStyleDescription(),
                voice: this.voice,
                aspectRatio: this.aspectRatio,
                referenceImages: this.referenceImages,
                username: this.username,
                uuid,
                scriptTitle: this.scriptTitle,
                mediaEngine: engineOverride || this.mediaEngine,
                flowProjectUrl: this.flowProjectUrl || undefined,
                onStatus,
                isCancelled: () => this._flowCancelRequested,
            });
            this.backdropImageUrl = bgRes.imageUrl;
            this.backdropPreviewSrc = bgRes.dataUrl || bgRes.imageUrl;
            this.backdropLocalPath = bgRes.localPath || '';
            this.backdropAspectRatio = this.aspectRatio;
            if (bgRes.flowProjectUrl) this.flowProjectUrl = bgRes.flowProjectUrl;
            if (bgRes.flowProjectName) this.flowProjectName = bgRes.flowProjectName;
            for (const sc of this.scenes) {
                sc.imageUrl = bgRes.imageUrl;
            }
            await this._livestreamService.saveDraft(this.buildDraftObject());
            anchorUrl = this.backdropPreviewSrc || this.backdropImageUrl;
        } catch (bgErr: any) {
            if (this._flowCancelRequested) {
                throw bgErr;
            }
            console.warn('[AffiliateLivestream] Không thể tự tạo ảnh khung nền trước khi dựng video:', bgErr);
            anchorUrl = scene.imageUrl || this.selectedProductImageUrl || this.product.image_url || '';
        }
        return anchorUrl;
    }

    private async resolveStartFrameForSubtitle(
        scene: AffiliateLivestreamScene,
        subIndex: number,
        fallbackAnchorUrl: string,
    ): Promise<string> {
        const electronApi = (window as any).electron;
        if (subIndex > 0 && electronApi?.probeAndExtractFrame) {
            const subs = scene?.subtitles || [];
            for (let i = subIndex - 1; i >= 0; i--) {
                const prevSub = subs[i];
                const prevSource = String(prevSub?.videoLocalPath || prevSub?.videoUrl || '').trim();
                if (!prevSource) continue;
                try {
                    const frameRes = await electronApi.probeAndExtractFrame({
                        videoSource: prevSource,
                    });
                    if (frameRes?.success && frameRes.frameDataUri) {
                        return frameRes.frameDataUri;
                    }
                } catch (_) {}
                break;
            }
        }
        return fallbackAnchorUrl;
    }

    private async attachGeneratedSubtitleVideo(
        scene: AffiliateLivestreamScene,
        sub: any,
        sceneIndex: number,
        subIndex: number,
        result: GenerateSingleSubtitleFlowVideoResult,
    ): Promise<void> {
        if (sub.videoUrl && String(sub.videoUrl).startsWith('blob:')) {
            try {
                URL.revokeObjectURL(sub.videoUrl);
            } catch (_) {}
        }
        sub.videoUrl = result.videoUrl;
        sub.videoLocalPath = result.localPath || '';
        sub.videoName = result.fileName || `scene_${sceneIndex + 1}_sub_${subIndex + 1}_flow.mp4`;
        if (result.flowProjectUrl) this.flowProjectUrl = result.flowProjectUrl;
        if (result.flowProjectName) this.flowProjectName = result.flowProjectName;

        const subKey = this.getSubtitleKey(scene, sub, sceneIndex, subIndex);
        if (this.subtitleFlowErrors[subKey]) {
            const nextErrs = { ...this.subtitleFlowErrors };
            delete nextErrs[subKey];
            this.subtitleFlowErrors = nextErrs;
        }

        this.showBackdropInLeftPanel = false;
        this.activePlaylistKey = `sub_${sub.id || `${sceneIndex}_${subIndex}`}`;
        await this._livestreamService.saveDraft(this.buildDraftObject());
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}
    }

    async generateVideoForSubtitle(
        scene: AffiliateLivestreamScene,
        sub: any,
        sceneIndex: number,
        subIndex: number,
    ): Promise<void> {
        if (!scene?.id || !sub) return;
        if (
            this.isGeneratingScript ||
            this.isGeneratingBackdrop ||
            this.isPreparingPreview ||
            this.isAnySceneVideoGenerating
        ) {
            return;
        }
        if (!this.isElectronEnv) {
            this._toastr.warning('Tính năng dựng video bằng Google Flow chỉ hoạt động trên ứng dụng máy tính AI.Type.');
            return;
        }
        if (scene.videoUrl) {
            this._toastr.info(
                'Cảnh này đang dùng video tổng nên video tổng được ưu tiên thay thế video từng câu thoại. Hãy gỡ video tổng ở đầu cảnh trước khi dựng video lẻ từng câu.',
                'Đang dùng video tổng của cảnh',
            );
            return;
        }

        const unitLabel = this.isSilentFashionMode ? 'Nhịp' : 'Câu';
        const cleanText = String(sub.text || '').trim();
        if (!cleanText) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? `Cảnh ${sceneIndex + 1} · Nhịp ${subIndex + 1} chưa có mô tả chuyển động để dựng video.`
                    : `Cảnh ${sceneIndex + 1} · Câu ${subIndex + 1} chưa có nội dung lời thoại để dựng video.`,
            );
            return;
        }

        const subKey = this.getSubtitleKey(scene, sub, sceneIndex, subIndex);
        this._flowCancelRequested = false;

        const nextErrs = { ...this.subtitleFlowErrors };
        delete nextErrs[subKey];
        this.subtitleFlowErrors = nextErrs;

        this.generatingVideoSubtitleKeys = { ...this.generatingVideoSubtitleKeys, [subKey]: true };
        this.generatingSubtitleVideoStatus = {
            ...this.generatingSubtitleVideoStatus,
            [subKey]: `[Google Flow] Đang chuẩn bị dựng video cho ${unitLabel} ${subIndex + 1}...`,
        };
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}

        const updateSubStatus = (msg: string) => {
            this.generatingSubtitleVideoStatus = {
                ...this.generatingSubtitleVideoStatus,
                [subKey]: msg,
            };
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        };

        try {
            const anchorUrl = await this.ensureBackdropAnchorUrl(scene, updateSubStatus, 'google_flow');
            const startFrameUrl = await this.resolveStartFrameForSubtitle(scene, subIndex, anchorUrl);
            const uuid = this._livestreamService.getLivestreamUuid(this.product);

            const result = await this._livestreamService.generateSingleSubtitleFlowVideo({
                scene,
                sceneIndex,
                subtitle: sub,
                subtitleIndex: subIndex,
                totalSubtitlesInScene: (scene.subtitles || []).length,
                product: this.product,
                videoMode: this.videoMode,
                visualStyle: this.visualStyle,
                backdropCustomPrompt: this.backdropCustomPrompt,
                referenceImages: this.referenceImages,
                anchorImageUrl: startFrameUrl,
                aspectRatio: this.aspectRatio,
                style: this.style,
                voice: this.voice,
                username: this.username,
                uuid,
                flowProjectUrl: this.flowProjectUrl || undefined,
                onStatus: (msg) => updateSubStatus(`[Google Flow · ${unitLabel} ${subIndex + 1}] ${msg}`),
                isCancelled: () => this._flowCancelRequested,
            });

            await this.attachGeneratedSubtitleVideo(scene, sub, sceneIndex, subIndex, result);
            this._toastr.success(
                `Đã dựng và gắn ngay video Google Flow cho Cảnh ${sceneIndex + 1} · ${unitLabel} ${subIndex + 1} (${result.durationSec}s).`,
                'Google Flow hoàn tất',
                { timeOut: 5000 },
            );
        } catch (err: any) {
            const errMsg = err?.message || 'Lỗi không xác định từ Google Flow';
            console.error(`[AffiliateLivestream] Lỗi dựng video câu ${subIndex + 1}:`, err);
            if (this._flowCancelRequested) {
                this._toastr.warning('Đã hủy tiến trình dựng video bằng Google Flow.', 'Google Flow (Web Tools)');
            } else {
                this.subtitleFlowErrors = { ...this.subtitleFlowErrors, [subKey]: errMsg };
                this._toastr.error(
                    `Cảnh ${sceneIndex + 1} · ${unitLabel} ${subIndex + 1} tạo lỗi: ${errMsg}. Bạn có thể bấm Thử lại hoặc mở Google Flow tạo thủ công rồi Import vào câu này.`,
                    'Google Flow báo lỗi',
                    { timeOut: 10000 },
                );
            }
        } finally {
            const nextKeys = { ...this.generatingVideoSubtitleKeys };
            delete nextKeys[subKey];
            this.generatingVideoSubtitleKeys = nextKeys;

            const nextSt = { ...this.generatingSubtitleVideoStatus };
            delete nextSt[subKey];
            this.generatingSubtitleVideoStatus = nextSt;

            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    async generateVideoForScene(scene: AffiliateLivestreamScene, sceneIndex: number): Promise<void> {
        if (!scene?.id) return;
        if (
            this.isGeneratingScript ||
            this.isGeneratingBackdrop ||
            this.isPreparingPreview ||
            this.generatingVideoSceneIds[scene.id] ||
            (this.isGoogleFlowEngine && this.isAnySceneVideoGenerating)
        ) {
            return;
        }
        if (!this.isGoogleFlowEngine && !this.isMitomAiEnabled) {
            this._toastr.warning(
                'Chưa cấu hình Mì Tôm AI (Base URL + API Key) trong Cài đặt tài khoản. Vui lòng cấu hình Mì Tôm AI hoặc bật công tắc Google Flow trước khi dựng video.',
            );
            return;
        }
        this._flowCancelRequested = false;

        const subEntries = (scene.subtitles || [])
            .map((sub, li) => ({ sub, li }))
            .filter((e) => String(e.sub?.text || '').trim().length > 0);
        if (subEntries.length === 0) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? `Cảnh ${sceneIndex + 1} chưa có mô tả chuyển động người mẫu để dựng video.`
                    : `Cảnh ${sceneIndex + 1} chưa có lời thoại để dựng video.`,
            );
            return;
        }

        this.generatingVideoSceneIds = { ...this.generatingVideoSceneIds, [scene.id]: true };
        const visualDir = this.effectiveVisualDirection;
        const updateSceneStatus = (msg: string) => {
            this.generatingSceneVideoStatus = {
                ...this.generatingSceneVideoStatus,
                [scene.id]: msg,
            };
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        };

        updateSceneStatus(
            this.isSilentFashionMode
                ? visualDir.isStylized
                    ? `Đang chuẩn bị dựng video ${visualDir.labelVi} không thoại...`
                    : 'Đang chuẩn bị dựng video người mẫu thời trang không thoại...'
                : visualDir.isStylized
                  ? `Đang chuẩn bị dựng video ${visualDir.labelVi} khớp miệng...`
                  : 'Đang chuẩn bị dựng video khớp miệng...',
        );

        try {
            // Đường dẫn Google Flow: dựng từng câu thoại một, câu nào OK gắn ngay & lưu nháp tức thì, câu lỗi cảnh báo rõ để làm tay / thử lại
            if (this.isGoogleFlowEngine) {
                const unitLabel = this.isSilentFashionMode ? 'Nhịp' : 'Câu';
                const unitLabelLower = this.isSilentFashionMode ? 'nhịp' : 'câu';

                // Gỡ video tổng cảnh (nếu có) để video từng câu thoại phát tuần tự trực tiếp trong chương trình
                if (scene.videoUrl) {
                    if (String(scene.videoUrl).startsWith('blob:')) {
                        try {
                            URL.revokeObjectURL(scene.videoUrl);
                        } catch (_) {}
                    }
                    scene.videoUrl = '';
                    scene.videoLocalPath = '';
                    scene.videoName = '';
                    scene.videoDurationSec = undefined;
                }

                // Chế độ tiếp tục thông minh: bỏ qua các câu đã có video hợp lệ; nếu tất cả đã có video thì dựng mới lại toàn bộ
                const missingEntries = subEntries.filter((e) => !String(e.sub?.videoUrl || '').trim());
                const targetEntries = missingEntries.length > 0 ? missingEntries : subEntries;
                const skippedCount = subEntries.length - targetEntries.length;

                if (skippedCount > 0) {
                    updateSceneStatus(
                        `[Google Flow] Giữ nguyên ${skippedCount} ${unitLabelLower} đã có video, tiếp tục dựng ${targetEntries.length} ${unitLabelLower} còn lại...`,
                    );
                }

                const anchorUrl = await this.ensureBackdropAnchorUrl(scene, updateSceneStatus, 'google_flow');
                const uuid = this._livestreamService.getLivestreamUuid(this.product);

                const succeededNums: number[] = [];
                const failedItems: Array<{ num: number; reason: string }> = [];

                for (let idx = 0; idx < targetEntries.length; idx++) {
                    if (this._flowCancelRequested) break;
                    const { sub, li } = targetEntries[idx];
                    const subKey = this.getSubtitleKey(scene, sub, sceneIndex, li);

                    const clearedErrs = { ...this.subtitleFlowErrors };
                    delete clearedErrs[subKey];
                    this.subtitleFlowErrors = clearedErrs;

                    this.generatingVideoSubtitleKeys = { ...this.generatingVideoSubtitleKeys, [subKey]: true };
                    const stepPrefix = `[Google Flow · ${unitLabel} ${li + 1}/${subEntries.length}] `;
                    const updateBothStatus = (msg: string) => {
                        const fullMsg = `${stepPrefix}${msg}`;
                        this.generatingSubtitleVideoStatus = {
                            ...this.generatingSubtitleVideoStatus,
                            [subKey]: fullMsg,
                        };
                        updateSceneStatus(fullMsg);
                    };

                    try {
                        updateBothStatus('Đang lấy khung hình bắt đầu nối tiếp...');
                        const startFrameUrl = await this.resolveStartFrameForSubtitle(scene, li, anchorUrl);

                        const subRes = await this._livestreamService.generateSingleSubtitleFlowVideo({
                            scene,
                            sceneIndex,
                            subtitle: sub,
                            subtitleIndex: li,
                            totalSubtitlesInScene: (scene.subtitles || []).length,
                            product: this.product,
                            videoMode: this.videoMode,
                            visualStyle: this.visualStyle,
                            backdropCustomPrompt: this.backdropCustomPrompt,
                            referenceImages: this.referenceImages,
                            anchorImageUrl: startFrameUrl,
                            aspectRatio: this.aspectRatio,
                            style: this.style,
                            voice: this.voice,
                            username: this.username,
                            uuid,
                            flowProjectUrl: this.flowProjectUrl || undefined,
                            onStatus: (msg) => updateBothStatus(msg),
                            isCancelled: () => this._flowCancelRequested,
                        });

                        // Gắn ngay video vừa tạo thành công vào chương trình và lưu nháp lập tức
                        await this.attachGeneratedSubtitleVideo(scene, sub, sceneIndex, li, subRes);
                        succeededNums.push(li + 1);
                        updateBothStatus(`Đã gắn xong video (${subRes.durationSec}s).`);
                    } catch (subErr: any) {
                        const errMsg = subErr?.message || 'Lỗi không xác định từ Google Flow';
                        console.error(
                            `[AffiliateLivestream] Lỗi dựng Google Flow tại Cảnh ${sceneIndex + 1} · ${unitLabel} ${li + 1}:`,
                            subErr,
                        );
                        if (!this._flowCancelRequested) {
                            this.subtitleFlowErrors = { ...this.subtitleFlowErrors, [subKey]: errMsg };
                            failedItems.push({ num: li + 1, reason: errMsg });
                        }
                        if (
                            this._flowCancelRequested ||
                            /đã hủy|chưa đăng nhập|hết tín dụng|credit/i.test(errMsg)
                        ) {
                            break;
                        }
                    } finally {
                        const nextSubKeys = { ...this.generatingVideoSubtitleKeys };
                        delete nextSubKeys[subKey];
                        this.generatingVideoSubtitleKeys = nextSubKeys;

                        const nextSubSt = { ...this.generatingSubtitleVideoStatus };
                        delete nextSubSt[subKey];
                        this.generatingSubtitleVideoStatus = nextSubSt;

                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }

                const attachedTotal = subEntries.filter((e) => !!String(e.sub?.videoUrl || '').trim()).length;

                if (this._flowCancelRequested) {
                    this._toastr.warning(
                        succeededNums.length > 0
                            ? `Đã dừng Google Flow. Đã kịp lưu và gắn ${succeededNums.length} video thành công (${unitLabel} ${succeededNums.join(', ')}).`
                            : 'Đã hủy tiến trình dựng video bằng Google Flow.',
                        'Google Flow (Web Tools)',
                        { timeOut: 7000 },
                    );
                } else if (failedItems.length === 0 && succeededNums.length > 0) {
                    this._toastr.success(
                        `Đã dựng và gắn đủ ${attachedTotal}/${subEntries.length} video Google Flow cho Cảnh ${sceneIndex + 1}.`,
                        'Google Flow hoàn tất',
                        { timeOut: 6000 },
                    );
                } else if (failedItems.length > 0 && attachedTotal > 0) {
                    const failList = failedItems.map((f) => `${unitLabel} ${f.num}`).join(', ');
                    this._toastr.warning(
                        `Cảnh ${sceneIndex + 1}: Đã gắn ngay ${attachedTotal}/${subEntries.length} video OK! Bị lỗi ở ${failList} — xem khung cảnh báo tại ${unitLabelLower} lỗi để bấm Thử lại hoặc mở Google Flow làm thủ công rồi Import.`,
                        'Google Flow hoàn tất một phần',
                        { timeOut: 12000 },
                    );
                } else if (failedItems.length > 0) {
                    this._toastr.error(
                        `Cảnh ${sceneIndex + 1} chưa tạo được video từ Google Flow (${failedItems[0].reason}). Hãy xem khung cảnh báo tại từng ${unitLabelLower} để thử lại hoặc làm thủ công trên Google Flow.`,
                        'Google Flow báo lỗi',
                        { timeOut: 10000 },
                    );
                }
                return;
            }

            // Đường dẫn Mì Tôm AI: giữ nguyên quy trình dựng video tổng cảnh
            const anchorUrl = await this.ensureBackdropAnchorUrl(scene, updateSceneStatus, this.mediaEngine);
            const uuid = this._livestreamService.getLivestreamUuid(this.product);
            const result = await this._livestreamService.generateSceneLipSyncVideo({
                scene,
                sceneIndex,
                product: this.product,
                videoMode: this.videoMode,
                visualStyle: this.visualStyle,
                backdropCustomPrompt: this.backdropCustomPrompt,
                referenceImages: this.referenceImages,
                productImages: this.productImages,
                productImageFileNames: this.productImageFileNameMap,
                anchorImageUrl: anchorUrl,
                anchorImageFileName: this.getBackdropImageFileName(),
                aspectRatio: this.aspectRatio,
                style: this.style,
                styleDescription: this.getSelectedStyleDescription(),
                useTts: this.isTtsActive,
                voice: this.voice,
                username: this.username,
                uuid,
                mediaEngine: this.mediaEngine,
                flowProjectUrl: this.flowProjectUrl || undefined,
                isCancelled: () => this._flowCancelRequested,
                onStatus: (msg: string) => updateSceneStatus(msg),
            });

            if (result.flowProjectUrl) this.flowProjectUrl = result.flowProjectUrl;
            if (result.flowProjectName) this.flowProjectName = result.flowProjectName;

            await this.applyImportedSceneVideo(scene, sceneIndex, {
                url: result.videoUrl,
                localPath: result.localPath,
                name: result.fileName,
                detectedSec: result.durationSec,
                source: 'ai',
                modelUsed: result.modelUsed,
            });
        } catch (err: any) {
            console.error('[AffiliateLivestream] Lỗi dựng video cảnh:', err);
            this._toastr.error(
                `Không thể dựng video cho Cảnh ${sceneIndex + 1}: ${err?.message || 'Lỗi không xác định'}`,
                this.isGoogleFlowEngine ? 'Google Flow (Web Tools)' : 'Mì Tôm AI',
                { timeOut: 8000 },
            );
        } finally {
            const nextIds = { ...this.generatingVideoSceneIds };
            delete nextIds[scene.id];
            this.generatingVideoSceneIds = nextIds;

            const nextStatuses = { ...this.generatingSceneVideoStatus };
            delete nextStatuses[scene.id];
            this.generatingSceneVideoStatus = nextStatuses;

            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    async importVideoForScene(scene: AffiliateLivestreamScene, sceneIndex: number): Promise<void> {
        if (this.isGeneratingScript || this.isGeneratingBackdrop || this.isPreparingPreview) return;

        const electron = (window as any).electron;
        if (electron?.invoke) {
            try {
                const selectedPath: string | null = await electron.invoke('select-video-file');
                if (!selectedPath) return;

                let finalPath = String(selectedPath).trim();
                // Đảm bảo định dạng H.264 tương thích Chromium nếu là file mp4
                if (finalPath.toLowerCase().endsWith('.mp4') && electron.ensurePlayableVideo) {
                    try {
                        const conv = await electron.ensurePlayableVideo(finalPath);
                        if (conv?.success && conv?.outputPath) {
                            finalPath = conv.outputPath;
                        }
                    } catch (_) {}
                }

                const mediaUrl = this._livestreamService.toElectronMediaUrl(finalPath);
                const videoName = this.extractFileBasename(finalPath);

                let detectedSec = 0;
                if (electron.getMediaDuration) {
                    try {
                        const durRes = await electron.getMediaDuration(finalPath);
                        const d = typeof durRes === 'number' ? durRes : Number(durRes?.duration || 0);
                        if (d > 0.3 && isFinite(d)) detectedSec = d;
                    } catch (_) {}
                }
                if (!detectedSec) {
                    detectedSec = await this.probeVideoElementDuration(mediaUrl);
                }

                await this.applyImportedSceneVideo(scene, sceneIndex, {
                    url: mediaUrl,
                    localPath: finalPath,
                    name: videoName,
                    detectedSec,
                });
            } catch (err: any) {
                this._toastr.error(`Không thể import file video tổng: ${err?.message || 'Lỗi không xác định'}`);
            }
            return;
        }

        // Dự phòng cho môi trường trình duyệt web thuần
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'video/*';
        input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            const blobUrl = URL.createObjectURL(file);
            const detectedSec = await this.probeVideoElementDuration(blobUrl);
            await this.applyImportedSceneVideo(scene, sceneIndex, {
                url: blobUrl,
                localPath: '',
                name: file.name || `canh_${sceneIndex + 1}.mp4`,
                detectedSec,
            });
        };
        input.click();
    }

    async removeVideoFromScene(scene: AffiliateLivestreamScene): Promise<void> {
        if (!scene?.videoUrl) return;
        if (String(scene.videoUrl).startsWith('blob:')) {
            try {
                URL.revokeObjectURL(scene.videoUrl);
            } catch (_) {}
        }
        scene.videoUrl = '';
        scene.videoLocalPath = '';
        scene.videoName = '';
        scene.videoDurationSec = undefined;
        await this._livestreamService.saveDraft(this.buildDraftObject());
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}
    }

    async removeImportedVideoClip(clip: { type: 'scene' | 'subtitle'; scene: AffiliateLivestreamScene; sub?: any }): Promise<void> {
        if (clip.type === 'scene') {
            await this.removeVideoFromScene(clip.scene);
        } else if (clip.sub) {
            await this.removeVideoFromSubtitle(clip.scene, clip.sub);
        }
    }

    private getCanonicalImageKey(rawUrl: string): string {
        const url = String(rawUrl || '').trim();
        if (!url) return '';
        const filePart = (url.split('/file/')[1] || url).split('?')[0].split('@')[0];
        return filePart
            .replace(/_tn(?=\.[a-z0-9]+$|$)/i, '')
            .replace(/\.(?:webp|jpg|jpeg|png)$/i, '')
            .toLowerCase();
    }

    private extractCleanImageFileName(rawUrlOrPath: string, fallbackName: string): string {
        const raw = String(rawUrlOrPath || '').trim();
        if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return fallbackName;
        let cleaned = raw
            .replace(/^media:\/\//i, '')
            .replace(/^file:\/\//i, '')
            .split('?')[0]
            .split('#')[0]
            .split('@')[0];
        try {
            cleaned = decodeURIComponent(cleaned);
        } catch (_) {}
        const segs = cleaned.split(/[\\/]/).filter(Boolean);
        let base = segs.length > 0 ? segs[segs.length - 1] : '';
        if (!base) return fallbackName;
        if (!/\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(base)) {
            base = `${base}.jpg`;
        }
        return base;
    }

    private registerLocalProductFiles(
        files: Array<{ sourceUrl?: string; localPath?: string; fileName?: string }> | undefined,
    ): void {
        if (!Array.isArray(files) || files.length === 0) return;
        let updated = false;
        for (const f of files) {
            const name =
                String(f?.fileName || '').trim() ||
                this.extractCleanImageFileName(f?.localPath || '', '');
            if (!name) continue;
            const srcUrl = String(f?.sourceUrl || '').trim();
            if (srcUrl) {
                if (this.productImageFileNameMap[srcUrl] !== name) {
                    this.productImageFileNameMap[srcUrl] = name;
                    updated = true;
                }
                const canonKey = this.getCanonicalImageKey(srcUrl);
                if (canonKey && this.productImageFileNameMap[canonKey] !== name) {
                    this.productImageFileNameMap[canonKey] = name;
                    updated = true;
                }
            }
        }
        if (updated) {
            this._cdr.markForCheck();
        }
    }

    getProductImageFileName(imgUrl: string, index1Based = 1): string {
        const url = String(imgUrl || '').trim();
        if (url) {
            if (this.productImageFileNameMap[url]) {
                return this.productImageFileNameMap[url];
            }
            const canonKey = this.getCanonicalImageKey(url);
            if (canonKey && this.productImageFileNameMap[canonKey]) {
                return this.productImageFileNameMap[canonKey];
            }
            const fromUrl = this.extractCleanImageFileName(url, '');
            if (fromUrl) return fromUrl;
        }
        return `product_${String(Math.max(1, index1Based)).padStart(2, '0')}.jpg`;
    }

    getBackdropImageFileName(): string {
        const fromLocal = this.extractCleanImageFileName(this.backdropLocalPath || '', '');
        if (fromLocal) return fromLocal;
        const fromUrl = this.extractCleanImageFileName(this.backdropImageUrl || '', '');
        if (fromUrl) return fromUrl;
        const aspect = (this.backdropAspectRatio || this.aspectRatio || '9:16').replace(':', 'x');
        const prefix = this.isSilentFashionMode ? 'fashion_backdrop' : 'livestream_backdrop';
        return `${prefix}_${aspect}_${this._livestreamService.getOfferKey(this.product)}.png`;
    }

    get pickerProductImages(): string[] {
        if (this.productImages.length > 0) return this.productImages;
        const fallback = this.selectedProductImageUrl || this.product?.image_url || '';
        return fallback ? [fallback] : [];
    }

    getCopySubtitlePromptTooltip(
        scene: AffiliateLivestreamScene,
        sub: any,
        sceneIndex: number,
        subIndex: number,
    ): string {
        const held = this.getEffectiveHeldProductForSubtitle(scene, sub, sceneIndex, subIndex);
        if (this.isSilentFashionMode) {
            if (held) {
                const labelPart = held.label ? ` · ${held.label}` : '';
                return `Sao chép Prompt video người mẫu không thoại · Ảnh trang phục/SP "${held.fileName}"${labelPart}`;
            }
            return 'Sao chép Prompt sinh video người mẫu thời trang đi lại tự nhiên không thoại';
        }
        if (held) {
            const labelPart = held.label ? ` · ${held.label}` : '';
            return `Sao chép Prompt sinh video khớp miệng · Nhân vật cầm file ảnh "${held.fileName}"${labelPart}`;
        }
        return 'Sao chép Prompt sinh video có lời thoại khớp miệng cho câu này';
    }

    get allVariationOptions(): string[] {
        const seen = new Set<string>();
        const list: string[] = [];
        for (const v of this.productVariations || []) {
            for (const rawOpt of v?.options || []) {
                const opt = String(rawOpt || '').trim();
                if (!opt) continue;
                const key = opt.toLowerCase();
                if (seen.has(key)) continue;
                seen.add(key);
                list.push(opt);
            }
        }
        return list;
    }

    private normalizeSearchText(input: string): string {
        return String(input || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'd')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    }

    private detectVariationLabelForText(sourceText: string): string {
        const opts = this.allVariationOptions;
        if (!opts.length || !sourceText) return '';
        const normSource = ` ${this.normalizeSearchText(sourceText)} `;
        // Ưu tiên khớp các cụm phân loại dài, cụ thể trước (tránh khớp nhầm chữ ngắn kiểu "S", "M", "L")
        const sorted = [...opts]
            .filter((o) => o.trim().length >= 2)
            .sort((a, b) => b.length - a.length);
        const matched: string[] = [];
        for (const opt of sorted) {
            const normOpt = this.normalizeSearchText(opt);
            if (!normOpt || normOpt.length < 2) continue;
            if (normSource.includes(` ${normOpt} `) || (normOpt.length >= 4 && normSource.includes(normOpt))) {
                matched.push(opt);
                if (matched.length >= 2) break;
            }
        }
        return matched.join(', ');
    }

    private getGlobalSubtitleIndex(sceneIndex: number, subIndex: number): number {
        let idx = 0;
        for (let i = 0; i < sceneIndex && i < this.scenes.length; i++) {
            idx += (this.scenes[i]?.subtitles || []).length;
        }
        return idx + Math.max(0, subIndex);
    }

    getEffectiveHeldProductForSubtitle(
        scene: AffiliateLivestreamScene,
        sub: any,
        sceneIndex: number,
        subIndex: number,
    ): SubtitleHeldProductSuggestion | null {
        const gallery =
            this.productImages.length > 0
                ? this.productImages
                : this.selectedProductImageUrl || this.product?.image_url
                  ? [this.selectedProductImageUrl || this.product.image_url]
                  : [];
        if (gallery.length === 0) return null;

        const autoDetectedLabel = this.detectVariationLabelForText(`${sub?.text || ''} ${scene?.actionCue || ''}`);
        const explicitUrl = String(sub?.heldProductImageUrl || '').trim();
        if (explicitUrl) {
            const foundIdx = gallery.indexOf(explicitUrl);
            const resolvedIndex =
                foundIdx >= 0
                    ? foundIdx + 1
                    : Math.max(1, Math.min(gallery.length, Number(sub?.heldProductImageIndex) || 1));
            return {
                url: explicitUrl,
                index: resolvedIndex,
                total: gallery.length,
                fileName: this.getProductImageFileName(explicitUrl, resolvedIndex),
                label: String(sub?.heldProductLabel || '').trim() || autoDetectedLabel,
                isAuto: false,
            };
        }

        const primaryIdx = Math.max(0, gallery.indexOf(this.selectedProductImageUrl || this.product?.image_url || ''));
        const globalIdx = this.getGlobalSubtitleIndex(sceneIndex, subIndex);
        const suggestedIdx = (primaryIdx + globalIdx) % gallery.length;
        const suggestedUrl = gallery[suggestedIdx];

        return {
            url: suggestedUrl,
            index: suggestedIdx + 1,
            total: gallery.length,
            fileName: this.getProductImageFileName(suggestedUrl, suggestedIdx + 1),
            label: String(sub?.heldProductLabel || '').trim() || autoDetectedLabel,
            isAuto: true,
        };
    }

    openSubtitleProductPicker(scene: AffiliateLivestreamScene, sub: any, sceneIndex: number, subIndex: number): void {
        if (this.isPreparingPreview) return;
        const current = this.getEffectiveHeldProductForSubtitle(scene, sub, sceneIndex, subIndex);
        this.productPickerTarget = { scene, sub, sceneIndex, subIndex };
        this.productPickerCustomLabel = String(sub?.heldProductLabel || '').trim() || current?.label || '';
        this._cdr.markForCheck();
    }

    closeSubtitleProductPicker(): void {
        this.productPickerTarget = null;
        this._cdr.markForCheck();
    }

    getPickerActiveProductUrl(): string {
        if (!this.productPickerTarget) return '';
        const { scene, sub, sceneIndex, subIndex } = this.productPickerTarget;
        return this.getEffectiveHeldProductForSubtitle(scene, sub, sceneIndex, subIndex)?.url || '';
    }

    isVariationTagInPicker(opt: string): boolean {
        const cleanOpt = String(opt || '').trim().toLowerCase();
        if (!cleanOpt) return false;
        const parts = String(this.productPickerCustomLabel || '')
            .split(',')
            .map((p) => p.trim().toLowerCase())
            .filter(Boolean);
        return parts.includes(cleanOpt);
    }

    togglePickerVariationTag(opt: string): void {
        const cleanOpt = String(opt || '').trim();
        if (!cleanOpt) return;
        const parts = String(this.productPickerCustomLabel || '')
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean);
        const existingIdx = parts.findIndex((p) => p.toLowerCase() === cleanOpt.toLowerCase());
        if (existingIdx >= 0) {
            parts.splice(existingIdx, 1);
        } else {
            parts.push(cleanOpt);
        }
        this.productPickerCustomLabel = parts.join(', ');
        this._cdr.markForCheck();
    }

    async selectProductForSubtitle(imgUrl: string, imgIndex1Based: number): Promise<void> {
        const target = this.productPickerTarget;
        if (!target || !imgUrl) return;
        target.sub.heldProductImageUrl = imgUrl;
        target.sub.heldProductImageIndex = imgIndex1Based;
        target.sub.heldProductLabel = String(this.productPickerCustomLabel || '').trim();
        this.productPickerTarget = null;
        this._cdr.markForCheck();
        try {
            await this._livestreamService.saveDraft(this.buildDraftObject());
        } catch (_) {}
        this._cdr.markForCheck();
    }

    async savePickerLabelForCurrentProduct(): Promise<void> {
        const target = this.productPickerTarget;
        if (!target) return;
        const current = this.getEffectiveHeldProductForSubtitle(
            target.scene,
            target.sub,
            target.sceneIndex,
            target.subIndex,
        );
        if (!current) {
            this.closeSubtitleProductPicker();
            return;
        }
        await this.selectProductForSubtitle(current.url, current.index);
    }

    async clearProductForSubtitle(): Promise<void> {
        const target = this.productPickerTarget;
        if (!target) return;
        delete target.sub.heldProductImageUrl;
        delete target.sub.heldProductImageIndex;
        delete target.sub.heldProductLabel;
        this.productPickerTarget = null;
        this._cdr.markForCheck();
        try {
            await this._livestreamService.saveDraft(this.buildDraftObject());
        } catch (_) {}
        this._cdr.markForCheck();
    }

    private sanitizeProductNameForVideoPrompt(rawName: string): string {
        const cleaned = String(rawName || '')
            .replace(/\[[^\]]*\]/g, ' ')
            .replace(/【[^】]*】/g, ' ')
            .replace(/\b(?:shopee|tiktok|lazada|flash\s*sale|freeship)\b/gi, ' ')
            .replace(/[|•·🔥⚡✨💥🎉]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return cleaned.slice(0, 80) || 'sản phẩm giới thiệu';
    }

    buildSubtitleVideoPrompt(
        scene: AffiliateLivestreamScene,
        sub: any,
        sceneIndex = 0,
        subIndex = 0,
    ): string {
        const dialogue = String(sub?.text || '').replace(/\s+/g, ' ').trim();
        const productName = this.sanitizeProductNameForVideoPrompt(this.product?.product_name || '');
        const actionCue = String(scene?.actionCue || '').trim();
        const styleName = String(this.style || '').trim();
        const heldProd = this.getEffectiveHeldProductForSubtitle(scene, sub, sceneIndex, subIndex);
        const backdropFileName = this.getBackdropImageFileName();
        const visualDir = this.effectiveVisualDirection;
        const styleRefNames = this.referenceImages
            .filter((r) => r?.role === 'style')
            .map((r) => r.name)
            .filter(Boolean);
        const hasStyleRef = styleRefNames.length > 0;
        const effectiveStyleLabel = hasStyleRef
            ? `mỹ thuật gốc của ảnh "${backdropFileName}" (đồng nhất 1:1 với ảnh mẫu phong cách ${styleRefNames.map((n) => `"${n}"`).join(', ')})`
            : visualDir.labelVi;
        const productStrictLockLine = `- Khóa độ chính xác sản phẩm TUYỆT ĐỐI 1:1 (ƯU TIÊN CAO NHẤT): Sản phẩm "${productName}" là vật thể chuẩn thương mại phải giữ nguyên vẹn 100% từ khung hình đầu đến khung hình cuối — đúng tuyệt đối hình dáng, tỉ lệ kích thước so với bàn tay/cơ thể, màu sắc gốc, chi tiết cấu trúc (cánh/camera/nút bấm/cạnh viền/phom dáng/họa tiết/nhãn mác). CHỈ 1 SẢN PHẨM DUY NHẤT (tuyệt đối không nhân bản thành 2 món cùng lúc), TUYỆT ĐỐI KHÔNG biến dạng, không méo mó, không chảy nét, không đổi màu, không thêm/bớt bộ phận hay biến thành mẫu na ná khác. Giữ nhịp chuyển động sản phẩm mượt mà, chắc tay, không tung ném hay xoay giật đột ngột làm gãy hình khối.`;

        if (this.isSilentFashionMode) {
            const effectiveDurationSec = Math.max(
                1,
                Math.min(this.maxSceneDurationSec, Math.round(Number(sub?.duration) || Math.min(this.maxSubtitleSeconds || 8, 8))),
            );
            const styleClause = styleName && !hasStyleRef ? ` theo tinh thần thẩm mỹ ${styleName}` : '';
            const lines: string[] = visualDir.isStylized || hasStyleRef
                ? [
                      `Thước phim trình diễn sản phẩm KHÔNG THOẠI liền mạch (1 cú máy mượt mà, không cắt cảnh đột ngột), tỉ lệ ${this.aspectRatio}, thời lượng ${effectiveDurationSec} giây.`,
                      `- Định hướng mỹ thuật (BẮT BUỘC): Khóa chặt 100% phong cách ${effectiveStyleLabel}; giữ nguyên tạo hình nhân vật, đường nét, mảng sáng tối, chất liệu vẽ và bối cảnh của ảnh "${backdropFileName}", TUYỆT ĐỐI không chảy nét sang phong cách khác hay biến thành người thật live-action.`,
                      `- Khung hình và bối cảnh: Tiếp nối trực tiếp từ ảnh "${backdropFileName}", giữ nguyên vẹn nhân vật, bối cảnh, ánh sáng và sản phẩm; không thêm chữ, phụ đề, tem giá, khung trắng hay biểu tượng mới nào lên khung hình.`,
                      productStrictLockLine,
                  ]
                : [
                      `Thước phim người mẫu thời trang lookbook KHÔNG THOẠI liền mạch (1 cú máy mượt mà, không cắt cảnh đột ngột), tỉ lệ ${this.aspectRatio}, thời lượng ${effectiveDurationSec} giây.`,
                      `- Khung hình và bối cảnh: Tiếp nối trực tiếp từ ảnh "${backdropFileName}", giữ nguyên vẹn gương mặt, kiểu tóc, vóc dáng người mẫu, không gian bối cảnh, ánh sáng và phom dáng trang phục; không thêm chữ, phụ đề, tem giá, khung trắng hay biểu tượng mới nào lên khung hình.`,
                      productStrictLockLine,
                  ];
            if (heldProd) {
                const variantPart = heldProd.label ? `, phiên bản ${heldProd.label}` : '';
                lines.push(
                    visualDir.isStylized || hasStyleRef
                        ? `- Sản phẩm nổi bật: Giữ chuẩn nhận diện 1:1 màu sắc, hình khối và chi tiết đặc trưng của "${productName}"${variantPart} tham chiếu từ ảnh "${heldProd.fileName}", đồng bộ nét vẽ và ánh sáng theo đúng phong cách ${effectiveStyleLabel} (không đưa chữ, logo hay nền của ảnh "${heldProd.fileName}" vào khung hình).`
                        : `- Trang phục / sản phẩm nổi bật: Giữ chuẩn 1:1 màu sắc, đường cắt, chất liệu vải và phom dáng của "${productName}"${variantPart} tham chiếu từ ảnh "${heldProd.fileName}" trên người mẫu (chỉ lấy đúng sản phẩm/trang phục thực tế, không đưa chữ, logo hay nền của ảnh "${heldProd.fileName}" vào khung hình).`,
                );
            } else {
                lines.push(
                    `- Trang phục / sản phẩm nổi bật: Giữ chuẩn 1:1 phom dáng, màu sắc và cấu trúc chi tiết của "${productName}" đúng như ảnh "${backdropFileName}".`,
                );
            }
            lines.push(
                `- Chuyển động và tư thế ${visualDir.isStylized || hasStyleRef ? 'nhân vật' : 'người mẫu'}${styleClause}: ${dialogue}`,
            );
            if (actionCue) {
                lines.push(`- Góc máy và ánh sáng: ${actionCue}`);
            }
            lines.push(
                `- Quy tắc TUYỆT ĐỐI KHÔNG THOẠI: ${visualDir.isStylized || hasStyleRef ? 'Nhân vật' : 'Người mẫu'} hoàn toàn im lặng trong suốt ${effectiveDurationSec} giây video — TUYỆT ĐỐI không nói chuyện, không mở miệng phát âm, không mấp máy môi, không có lời thoại hay giọng đọc thuyết minh, không làm cử chỉ bán hàng livestream hay chỉ vào giỏ hàng. Giữ đôi môi khép tự nhiên hoặc mỉm cười thật nhẹ, di chuyển và tạo dáng mượt mà cuốn hút.`,
            );
            lines.push(
                visualDir.isStylized || hasStyleRef
                    ? `- Chất lượng hình ảnh: Giữ cố định 100% đường nét, màu sắc, tạo hình và cấu trúc sản phẩm theo đúng phong cách ${effectiveStyleLabel} suốt toàn bộ clip, không chèn phụ đề hay chữ chạy.`
                    : '- Chất lượng hình ảnh: Quay editorial thời trang 4K sắc nét, ánh sáng tự nhiên, giữ nguyên hình khối và chi tiết sản phẩm sắc nét không biến dạng, không chèn phụ đề hay chữ chạy.',
            );
            const refList: string[] = [`"${backdropFileName}" (ảnh neo khung hình đầu)`];
            if (heldProd) {
                const labelSuffix = heldProd.label ? ` (${heldProd.label})` : '';
                refList.push(`"${heldProd.fileName}" (trang phục / sản phẩm nổi bật${labelSuffix})`);
            }
            if (styleRefNames.length > 0) {
                refList.push(`${styleRefNames.map((n) => `"${n}"`).join(', ')} (ảnh mẫu phong cách)`);
            }
            lines.push(`- Ảnh tham chiếu: ${refList.join(' và ')}.`);
            return lines.join('\n');
        }

        const estSpeechSec = this.getEstimatedSubtitleDurationSec(sub);
        const slotDurationSec = Math.max(1, Math.round(Number(sub?.duration) || estSpeechSec));
        // Nếu thời lượng đặt trên ô Giây lớn hơn đáng kể thời gian nói thực tế, bám sát thời gian nói thật (+1s) để AI video không bị thừa giây rồi đọc lặp lại câu thoại
        const effectiveDurationSec = Math.max(
            1,
            Math.min(slotDurationSec, estSpeechSec + 1),
        );

        const lines: string[] = visualDir.isStylized || hasStyleRef
            ? [
                  `Cảnh quay video giới thiệu sản phẩm Affiliate liền mạch (1 cú máy cố định, không cắt cảnh), tỉ lệ ${this.aspectRatio}, thời lượng ${effectiveDurationSec} giây.`,
                  `- Định hướng mỹ thuật (BẮT BUỘC): Khóa chặt 100% phong cách ${effectiveStyleLabel}; giữ nguyên tạo hình nhân vật, đường nét, bảng màu và bối cảnh của ảnh "${backdropFileName}", TUYỆT ĐỐI không chảy nét sang phong cách khác hay biến thành người thật live-action.`,
                  `- Khung hình và phông nền: Tiếp nối trực tiếp từ ảnh "${backdropFileName}", giữ nguyên vẹn bối cảnh, ánh sáng, bố cục 4 góc khung hình và toàn bộ chữ/banner vốn có sẵn trên nền; không thêm chi tiết hay nhãn dán mới nào lên nền.`,
                  productStrictLockLine,
              ]
            : [
                  `Cảnh quay livestream giới thiệu sản phẩm liền mạch (1 cú máy cố định, không cắt cảnh), tỉ lệ ${this.aspectRatio}, thời lượng ${effectiveDurationSec} giây.`,
                  `- Khung hình và phông nền: Tiếp nối trực tiếp từ ảnh "${backdropFileName}", giữ nguyên vẹn bối cảnh phòng quay, ánh sáng, bố cục 4 góc khung hình và toàn bộ chữ/banner vốn có sẵn trên nền; giữ nguyên phông nền sạch sẽ, không thêm bất kỳ chi tiết, biểu tượng hay nhãn dán mới nào lên nền.`,
                  productStrictLockLine,
              ];

        if (heldProd) {
            const variantPart = heldProd.label ? `, mẫu ${heldProd.label}` : '';
            lines.push(
                visualDir.isStylized || hasStyleRef
                    ? `- Sản phẩm trên tay: Trong lúc trò chuyện, nhân vật tự nhiên cầm và giơ món sản phẩm (${productName}${variantPart}) tham chiếu từ ảnh "${heldProd.fileName}" hướng về phía ống kính với màu sắc, tỉ lệ và hình khối chính xác 1:1, đồng bộ nét vẽ/ánh sáng theo đúng phong cách ${effectiveStyleLabel}; không đưa chữ, khung trắng, góc logo hay nền của ảnh "${heldProd.fileName}" vào khung hình.`
                    : `- Sản phẩm trên tay: Trong lúc trò chuyện, người dẫn tự nhiên cầm và giơ riêng món sản phẩm (${productName}${variantPart}) tham chiếu từ ảnh "${heldProd.fileName}" hướng về phía ống kính để người xem thấy rõ phom dáng, màu sắc và chất liệu chính xác 1:1; chỉ lấy duy nhất món đồ cầm trên tay, không đưa chữ, khung trắng, góc logo hay nền của ảnh "${heldProd.fileName}" vào phông nền livestream.`,
            );
        } else {
            lines.push(
                `- Sản phẩm trên tay: ${visualDir.isStylized || hasStyleRef ? 'Nhân vật' : 'Người dẫn'} cầm chắc tay và giơ sản phẩm (${productName}) hướng về phía ống kính giữ đúng 1:1 màu sắc, hình khối và chi tiết thực tế, không thêm đồ họa thừa lên phông nền.`,
            );
        }

        const styleClause = styleName && !hasStyleRef ? ` theo phong cách ${styleName}` : '';
        lines.push(
            `- Diễn xuất và góc quay: ${visualDir.isStylized || hasStyleRef ? 'Nhân vật' : 'Người dẫn'} trong ảnh "${backdropFileName}" nhìn thẳng vào ống kính, mỉm cười thân thiện${styleClause}, cử chỉ tay vững vàng khi giới thiệu sản phẩm.${actionCue ? ` ${actionCue}` : ''}`,
        );
        lines.push(
            '- Khóa đồng nhất giọng nói nhân vật (giữ 100% cùng một chất giọng xuyên suốt mọi phân cảnh): Nhân vật luôn nói bằng duy nhất 1 giọng tiếng Việt tự nhiên khớp đúng nhân vật trong ảnh khung đầu, cao độ ấm rõ cố định, phát âm tiếng Việt chuẩn, thu mic phòng thu kín không nhạc nền, tuyệt đối không đổi giọng giữa các cảnh.',
        );
        lines.push(
            `- Lời thoại tiếng Việt (chỉ nói duy nhất 1 lần, chính xác nguyên văn từng chữ với nhịp nói tự nhiên trọn vẹn trong khoảng ${estSpeechSec} giây; không đọc lặp lại câu thoại lần thứ hai, không thêm bớt hay tự nói thêm câu ngoài kịch bản): "${dialogue}"`,
        );
        lines.push(
            '- Sau khi dứt chữ cuối cùng của câu thoại: Nhân vật ngừng nói hoàn toàn và ngậm miệng mỉm cười rạng rỡ (giữ im lặng phần thời gian còn lại, không phát âm hay mấp máy môi lặp lại lời thoại), chỉ tiếp tục làm các động tác tươi vui, chậm rãi khoe rõ sản phẩm (xoay nhẹ chắc tay cho thấy rõ chi tiết trước ống kính, gật đầu hào hứng) cho đến hết video.',
        );
        lines.push(
            visualDir.isStylized || hasStyleRef
                ? `- Chất lượng hình ảnh: Giữ cố định 100% nét vẽ, màu sắc, tạo hình nhân vật và độ sắc nét chuẩn xác của sản phẩm suốt clip, không chèn thêm phụ đề hay chữ chạy mới.`
                : '- Chất lượng hình ảnh: Quay studio sắc nét, ánh sáng tự nhiên, bàn tay cầm sản phẩm vững vàng giữ sản phẩm không biến dạng, chuyển động mượt mà, không chèn thêm phụ đề hay chữ chạy mới.',
        );
        const liveRefList: string[] = [`"${backdropFileName}" (phông nền / ảnh neo khung hình đầu)`];
        if (heldProd) {
            const labelSuffix = heldProd.label ? ` (${heldProd.label})` : '';
            liveRefList.push(`"${heldProd.fileName}" (sản phẩm cầm trên tay${labelSuffix})`);
        }
        if (styleRefNames.length > 0) {
            liveRefList.push(`${styleRefNames.map((n) => `"${n}"`).join(', ')} (ảnh mẫu phong cách)`);
        }
        lines.push(`- Ảnh tham chiếu: ${liveRefList.join(' và ')}.`);
        return lines.join('\n');
    }

    copySubtitleVideoPrompt(scene: AffiliateLivestreamScene, sub: any, sceneIndex: number, subIndex: number): void {
        const dialogue = String(sub?.text || '').trim();
        if (!dialogue) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? 'Vui lòng nhập mô tả chuyển động người mẫu trước khi sao chép prompt sinh video.'
                    : 'Vui lòng nhập lời thoại trước khi sao chép prompt sinh video.',
            );
            return;
        }
        const heldProd = this.getEffectiveHeldProductForSubtitle(scene, sub, sceneIndex, subIndex);
        const promptText = this.buildSubtitleVideoPrompt(scene, sub, sceneIndex, subIndex);
        let copied = false;
        try {
            copied = this._clipboard.copy(promptText);
        } catch (_) {}
        if (!copied && navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(promptText).catch(() => {});
        }

        const subKey = String(sub?.id || `${sceneIndex}_${subIndex}`);
        this.copiedSubtitlePromptId = subKey;
        if (this._copiedPromptTimer) {
            clearTimeout(this._copiedPromptTimer);
        }
        this._copiedPromptTimer = setTimeout(() => {
            this.copiedSubtitlePromptId = '';
            this._cdr.markForCheck();
        }, 1800);

        const effectiveDurationSec = this.isSilentFashionMode
            ? Math.max(1, Math.min(this.maxSceneDurationSec, Math.round(Number(sub?.duration) || 8)))
            : (() => {
                  const estSpeechSec = this.getEstimatedSubtitleDurationSec(sub);
                  const slotDurationSec = Math.max(1, Math.round(Number(sub?.duration) || estSpeechSec));
                  return Math.max(1, Math.min(slotDurationSec, estSpeechSec + 1));
              })();
        const heldHint = heldProd
            ? ` — ảnh ${this.isSilentFashionMode ? 'trang phục/SP' : 'sản phẩm'}: "${heldProd.fileName}"${heldProd.label ? ` (${heldProd.label})` : ''}.`
            : '.';
        this._toastr.success(
            `Đã sao chép prompt sinh video cho Cảnh ${sceneIndex + 1} · ${this.isSilentFashionMode ? 'Nhịp' : 'Câu'} ${subIndex + 1} (${effectiveDurationSec}s)${heldHint}`,
            'Đã sao chép Prompt',
        );
        this._cdr.markForCheck();
    }

    async importVideoForSubtitle(scene: AffiliateLivestreamScene, sub: any): Promise<void> {
        if (this.isGeneratingScript || this.isGeneratingBackdrop || this.isPreparingPreview) return;
        if (scene?.videoUrl) {
            this._toastr.info(
                'Cảnh này đang dùng video tổng nên video tổng được ưu tiên thay thế video từng lời thoại. Hãy gỡ video tổng ở đầu cảnh nếu muốn dùng video lẻ.',
                'Đang dùng video tổng của cảnh',
            );
            return;
        }

        const electron = (window as any).electron;
        if (electron?.invoke) {
            try {
                const selectedPath: string | null = await electron.invoke('select-video-file');
                if (!selectedPath) return;

                let finalPath = String(selectedPath).trim();
                // Đảm bảo định dạng H.264 tương thích Chromium nếu là file mp4
                if (finalPath.toLowerCase().endsWith('.mp4') && electron.ensurePlayableVideo) {
                    try {
                        const conv = await electron.ensurePlayableVideo(finalPath);
                        if (conv?.success && conv?.outputPath) {
                            finalPath = conv.outputPath;
                        }
                    } catch (_) {}
                }

                const mediaUrl = this._livestreamService.toElectronMediaUrl(finalPath);
                if (sub.videoUrl && String(sub.videoUrl).startsWith('blob:')) {
                    try {
                        URL.revokeObjectURL(sub.videoUrl);
                    } catch (_) {}
                }
                sub.videoUrl = mediaUrl;
                sub.videoLocalPath = finalPath;
                sub.videoName = this.extractFileBasename(finalPath);

                // Tự động đọc thời lượng thật của video để đồng bộ dòng thời gian phát liền mạch
                let detectedSec = 0;
                if (electron.getMediaDuration) {
                    try {
                        const durRes = await electron.getMediaDuration(finalPath);
                        const d = typeof durRes === 'number' ? durRes : Number(durRes?.duration || 0);
                        if (d > 0.3 && isFinite(d)) detectedSec = d;
                    } catch (_) {}
                }
                if (!detectedSec) {
                    detectedSec = await this.probeVideoElementDuration(mediaUrl);
                }
                if (detectedSec > 0.3) {
                    const roundedSec = Math.max(1, Math.round(detectedSec));
                    if (roundedSec > this.maxSceneDurationSec) {
                        sub.duration = this.maxSceneDurationSec;
                        this._toastr.warning(
                            `Video "${sub.videoName}" dài ${roundedSec}s vượt giới hạn ${this.maxSceneDurationSec}s/cảnh, đã giới hạn thời lượng ở ${this.maxSceneDurationSec}s.`,
                            'Giới hạn thời lượng cảnh',
                        );
                    } else {
                        sub.duration = roundedSec;
                    }
                    this.recalcSceneDuration(scene);
                    if (this.getSceneDurationSec(scene) > this.maxSceneDurationSec) {
                        this.scenes = this._livestreamService.enforceMaxSceneDuration(
                            this.scenes,
                            this.maxSceneDurationSec,
                            this.maxSceneDurationSec,
                        );
                    }
                }

                await this._livestreamService.saveDraft(this.buildDraftObject());
                this.showBackdropInLeftPanel = false;
                const scIdx = this.scenes.indexOf(scene);
                const subIdx = (scene.subtitles || []).indexOf(sub);
                this.clearSubtitleFlowError(this.getSubtitleKey(scene, sub, scIdx, subIdx));
                this.activePlaylistKey = `sub_${sub.id || `${scIdx}_${subIdx}`}`;
                this._toastr.success(
                    `Đã thêm "${sub.videoName}" (${sub.duration}s) vào chuỗi video livestream.`,
                    'Import video thành công',
                );
                this._cdr.markForCheck();
                try {
                    this._cdr.detectChanges();
                } catch (_) {}
            } catch (err: any) {
                this._toastr.error(`Không thể import file video: ${err?.message || 'Lỗi không xác định'}`);
            }
            return;
        }

        // Dự phòng cho môi trường trình duyệt web thuần
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'video/*';
        input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            const blobUrl = URL.createObjectURL(file);
            if (sub.videoUrl && String(sub.videoUrl).startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(sub.videoUrl);
                } catch (_) {}
            }
            sub.videoUrl = blobUrl;
            sub.videoLocalPath = '';
            sub.videoName = file.name || 'video.mp4';
            const detectedSec = await this.probeVideoElementDuration(blobUrl);
            if (detectedSec > 0.3) {
                const roundedSec = Math.max(1, Math.round(detectedSec));
                if (roundedSec > this.maxSceneDurationSec) {
                    sub.duration = this.maxSceneDurationSec;
                    this._toastr.warning(
                        `Video "${sub.videoName}" dài ${roundedSec}s vượt giới hạn ${this.maxSceneDurationSec}s/cảnh, đã giới hạn ở ${this.maxSceneDurationSec}s.`,
                        'Giới hạn thời lượng cảnh',
                    );
                } else {
                    sub.duration = roundedSec;
                }
                this.recalcSceneDuration(scene);
                if (this.getSceneDurationSec(scene) > this.maxSceneDurationSec) {
                    this.scenes = this._livestreamService.enforceMaxSceneDuration(
                        this.scenes,
                        this.maxSceneDurationSec,
                        this.maxSceneDurationSec,
                    );
                }
            }
            await this._livestreamService.saveDraft(this.buildDraftObject());
            const scIdxWeb = this.scenes.indexOf(scene);
            const subIdxWeb = (scene.subtitles || []).indexOf(sub);
            this.clearSubtitleFlowError(this.getSubtitleKey(scene, sub, scIdxWeb, subIdxWeb));
            this._toastr.success(`Đã thêm "${sub.videoName}" vào chuỗi video livestream.`);
            this._cdr.markForCheck();
        };
        input.click();
    }

    async removeVideoFromSubtitle(scene: AffiliateLivestreamScene, sub: any): Promise<void> {
        if (!sub?.videoUrl) return;
        if (String(sub.videoUrl).startsWith('blob:')) {
            try {
                URL.revokeObjectURL(sub.videoUrl);
            } catch (_) {}
        }
        sub.videoUrl = '';
        sub.videoLocalPath = '';
        sub.videoName = '';
        this.recalcSceneDuration(scene);
        await this._livestreamService.saveDraft(this.buildDraftObject());
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}
    }

    get isTiktokProduct(): boolean {
        const p = this.product;
        if (!p) return false;
        if (p.offer_type === 'tiktok_affiliate') return true;
        if (String(p._id || p.id || '').startsWith('tiktok_')) return true;
        const urls = `${p.short_link || ''} ${p.offer_link || ''} ${p.product_link || ''}`.toLowerCase();
        return urls.includes('tiktok.com');
    }

    private _isSameProductImageUrl(a?: string | null, b?: string | null): boolean {
        const sa = String(a || '').trim();
        const sb = String(b || '').trim();
        if (!sa || !sb) return false;
        if (sa === sb) return true;
        const ka = this._shopeeOffersService.getImageDedupeKey(sa);
        const kb = this._shopeeOffersService.getImageDedupeKey(sb);
        return !!ka && ka === kb;
    }

    private mergeProductImages(candidates: string[]): void {
        const seen = new Set<string>();
        const merged: string[] = [];
        const removedSet =
            !this.isDemo && this.product
                ? this._shopeeOffersService.getRemovedOfferImageKeySet(this.product, this.username)
                : new Set<string>();
        const all = [...this.productImages, ...(candidates || [])];
        for (const raw of all) {
            const url = String(raw || '').trim();
            if (!url) continue;
            const dedupeKey = this._shopeeOffersService.getImageDedupeKey(url);
            if (!dedupeKey) continue;
            if (removedSet.has(dedupeKey)) continue;
            if (!seen.has(dedupeKey)) {
                seen.add(dedupeKey);
                merged.push(url);
            }
        }
        this.productImages = merged.slice(0, 30);
        if (this.product) {
            this.product.images = [...this.productImages];
            const currentCoverKey = this._shopeeOffersService.getImageDedupeKey(this.product.image_url);
            if (!this.product.image_url || (currentCoverKey && removedSet.has(currentCoverKey))) {
                this.product.image_url = this.productImages[0] || '';
            }
        }
    }

    onDemoPriceChange(val: any): void {
        const num = Number(val);
        this.demoPriceInput = val === '' || val === null || val === undefined || !isFinite(num) || num <= 0 ? null : num;
        if (this.product) {
            this.product.price = this.demoPriceInput || 0;
        }
    }

    async onDemoProductFilesSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement | null;
        const files = input?.files;
        if (!files || files.length === 0) return;

        const maxImages = 30;
        const remaining = maxImages - this.productImages.length;
        if (remaining <= 0) {
            this._toastr.info(`Đã đạt tối đa ${maxImages} ảnh sản phẩm.`);
            if (input) input.value = '';
            return;
        }

        const picked = Array.from(files).slice(0, remaining);
        for (const file of picked) {
            if (!file.type.startsWith('image/')) continue;
            try {
                const compressed = await this._livestreamService.readAndCompressImageFile(file, 'product');
                if (compressed?.dataUrl) {
                    this.productImages = [...this.productImages, compressed.dataUrl];
                    this.productImageFileNameMap[compressed.dataUrl] = file.name || compressed.name;
                    if (!this.selectedProductImageUrl) {
                        this.selectedProductImageUrl = compressed.dataUrl;
                    }
                    if (this.product) {
                        this.product.images = [...this.productImages];
                        if (!this.product.image_url) {
                            this.product.image_url = this.selectedProductImageUrl;
                        }
                    }
                    this._cdr.markForCheck();
                }
            } catch (err: any) {
                this._toastr.error(`Không thể đọc ảnh "${file.name}": ${err?.message || 'Lỗi không xác định'}`);
            }
        }

        if (input) input.value = '';
        this._cdr.markForCheck();
    }

    removeProductImage(index: number, event?: Event): void {
        event?.stopPropagation();
        if (index < 0 || index >= this.productImages.length) return;
        const removedUrl = this.productImages[index];
        const removedNumber = index + 1;

        this.productImages = this.productImages.filter((_, idx) => idx !== index);
        if (removedUrl && this.productImageFileNameMap[removedUrl]) {
            delete this.productImageFileNameMap[removedUrl];
        }

        if (!this.isDemo && this.product && removedUrl) {
            this._shopeeOffersService.markOfferImageRemoved(this.product, removedUrl, this.username);
        }

        if (!this.selectedProductImageUrl || this._isSameProductImageUrl(this.selectedProductImageUrl, removedUrl)) {
            this.selectedProductImageUrl = this.productImages[0] || '';
        }

        if (this.product) {
            this.product.images = [...this.productImages];
            if (!this.product.image_url || this._isSameProductImageUrl(this.product.image_url, removedUrl)) {
                this.product.image_url = this.selectedProductImageUrl || this.productImages[0] || '';
            }
        }

        // Cập nhật lại tham chiếu ảnh cầm tay trong các câu thoại kịch bản nếu đang trỏ vào ảnh vừa xóa
        if (Array.isArray(this.scenes) && this.scenes.length > 0) {
            for (const sc of this.scenes) {
                for (const sub of sc?.subtitles || []) {
                    if (!sub?.heldProductImageUrl) continue;
                    if (this._isSameProductImageUrl(sub.heldProductImageUrl, removedUrl)) {
                        delete sub.heldProductImageUrl;
                        delete sub.heldProductImageIndex;
                    } else {
                        const newIdx = this.productImages.findIndex((u) => this._isSameProductImageUrl(u, sub.heldProductImageUrl));
                        if (newIdx >= 0) {
                            sub.heldProductImageIndex = newIdx + 1;
                        }
                    }
                }
            }
        }

        // Nếu đang mở Lightbox xem ảnh -> cập nhật danh sách slide trong Lightbox ngay lập tức
        if (this.previewLightboxUrl) {
            const nextLightboxImgs = this.previewLightboxImages.filter((u) => !this._isSameProductImageUrl(u, removedUrl));
            if (nextLightboxImgs.length === 0) {
                this.closeImageLightbox();
            } else {
                this.previewLightboxImages = nextLightboxImgs;
                this.previewLightboxIndex = Math.max(0, Math.min(this.previewLightboxIndex, nextLightboxImgs.length - 1));
                this.previewLightboxUrl = this.previewLightboxImages[this.previewLightboxIndex];
            }
        }

        if (!this.isDemo) {
            this.persistProductDetailsToLocalDb({ replaceImages: true, skipLocalFolderSave: true });
        } else {
            this.scheduleAutoSaveDraft();
        }

        this._toastr.info(`Đã xóa ảnh sản phẩm #${removedNumber}.`);
        this._cdr.markForCheck();
        try {
            this._cdr.detectChanges();
        } catch (_) {}
    }

    removeProductImageByUrl(url: string, event?: Event): void {
        event?.stopPropagation();
        if (!url) return;
        const idx = this.productImages.findIndex((u) => this._isSameProductImageUrl(u, url));
        if (idx >= 0) {
            this.removeProductImage(idx, event);
        }
    }

    get canDeleteCurrentLightboxImage(): boolean {
        if (!this.previewLightboxUrl) return false;
        return this.productImages.some((u) => this._isSameProductImageUrl(u, this.previewLightboxUrl));
    }

    removeCurrentLightboxImage(event?: Event): void {
        event?.stopPropagation();
        if (!this.previewLightboxUrl) return;
        const idx = this.productImages.findIndex((u) => this._isSameProductImageUrl(u, this.previewLightboxUrl));
        if (idx >= 0) {
            this.removeProductImage(idx, event);
        }
    }

    removeDemoProductImage(index: number, event?: Event): void {
        this.removeProductImage(index, event);
    }

    selectProductImage(url: string): void {
        if (!url) return;
        this.selectedProductImageUrl = url;
        this._cdr.markForCheck();
    }

    scrollProductGallery(trackEl: HTMLElement | null, direction: -1 | 1): void {
        if (!trackEl) return;
        const maxScroll = Math.max(0, trackEl.scrollWidth - trackEl.clientWidth);
        if (maxScroll <= 2) return;
        const step = Math.max(240, Math.round(trackEl.clientWidth * 0.75));
        if (direction < 0 && trackEl.scrollLeft <= 4) {
            trackEl.scrollTo({ left: maxScroll, behavior: 'smooth' });
        } else if (direction > 0 && trackEl.scrollLeft >= maxScroll - 4) {
            trackEl.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
            trackEl.scrollBy({ left: direction * step, behavior: 'smooth' });
        }
    }

    openImageLightbox(url: string, event?: Event): void {
        event?.stopPropagation();
        if (!url) return;
        const gallery = Array.isArray(this.productImages) ? this.productImages.filter(Boolean) : [];
        const foundIdx = gallery.indexOf(url);
        if (foundIdx >= 0) {
            this.previewLightboxImages = [...gallery];
            this.previewLightboxIndex = foundIdx;
        } else {
            this.previewLightboxImages = [url];
            this.previewLightboxIndex = 0;
        }
        this.previewLightboxUrl = this.previewLightboxImages[this.previewLightboxIndex] || url;
        this._bindLightboxKeys();
        this._cdr.markForCheck();
    }

    navigateImageLightbox(step: -1 | 1, event?: Event): void {
        event?.stopPropagation();
        const total = this.previewLightboxImages.length;
        if (total <= 1) return;
        this.previewLightboxIndex = (this.previewLightboxIndex + step + total) % total;
        this.previewLightboxUrl = this.previewLightboxImages[this.previewLightboxIndex];
        this._cdr.markForCheck();
    }

    closeImageLightbox(): void {
        this.previewLightboxUrl = '';
        this.previewLightboxImages = [];
        this.previewLightboxIndex = -1;
        this._unbindLightboxKeys();
        this._cdr.markForCheck();
    }

    private _bindLightboxKeys(): void {
        this._unbindLightboxKeys();
        this._lightboxKeyHandler = (ev: KeyboardEvent) => {
            if (!this.previewLightboxUrl) return;
            if (ev.key === 'ArrowLeft') {
                ev.preventDefault();
                this.navigateImageLightbox(-1);
            } else if (ev.key === 'ArrowRight') {
                ev.preventDefault();
                this.navigateImageLightbox(1);
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                this.closeImageLightbox();
            }
        };
        window.addEventListener('keydown', this._lightboxKeyHandler);
    }

    private _unbindLightboxKeys(): void {
        if (this._lightboxKeyHandler) {
            window.removeEventListener('keydown', this._lightboxKeyHandler);
            this._lightboxKeyHandler = null;
        }
    }

    private applyProductDetails(
        details: {
            attributes?: Array<{ name: string; value: string }>;
            variations?: Array<{ name: string; options: string[] }>;
            description?: string;
            price?: number;
            original_price?: number;
            shop_name?: string;
            sales?: number;
            rating_star?: number;
            product_name?: string;
        },
        forceOverwrite = false,
    ): void {
        if (Array.isArray(details.attributes) && details.attributes.length > 0) {
            this.productAttributes = details.attributes
                .filter((a) => a && a.name && a.value)
                .slice(0, 40);
            if (this.product) this.product.attributes = [...this.productAttributes];
        }
        if (Array.isArray(details.variations) && details.variations.length > 0) {
            this.productVariations = details.variations
                .filter((v) => v && v.name && Array.isArray(v.options) && v.options.length > 0)
                .slice(0, 10);
            if (this.product) this.product.variations = [...this.productVariations];
        }
        if (typeof details.description === 'string' && details.description.trim().length > this.productDescription.length) {
            this.productDescription = details.description.trim();
            if (this.product) this.product.description = this.productDescription;
        }
        if (this.product) {
            if (Number(details.price) > 0 && (forceOverwrite || !this.product.price || this.product.price <= 0)) {
                const nextP = Math.round(Number(details.price));
                this.product.price = nextP;
                this.product.price_min = nextP;
                this.product.price_max = nextP;
                const commRate = Number(this.product.commission_rate) || 0;
                if (commRate > 0) {
                    this.product.commission_amount = Math.round((nextP * commRate) / 100);
                }
            }
            if (Number(details.original_price) > 0 && (forceOverwrite || !this.product.original_price || this.product.original_price <= 0)) {
                this.product.original_price = Math.round(Number(details.original_price));
            }
            if (typeof details.shop_name === 'string' && details.shop_name.trim() && (forceOverwrite || !this.product.shop_name)) {
                this.product.shop_name = details.shop_name.trim();
            }
            if (Number(details.sales) > 0 && (forceOverwrite || !this.product.sales || this.product.sales <= 0)) {
                this.product.sales = Math.round(Number(details.sales));
            }
            if (Number(details.rating_star) > 0 && (forceOverwrite || !this.product.rating_star || this.product.rating_star <= 0)) {
                this.product.rating_star = Number(details.rating_star);
            }
            if (
                typeof details.product_name === 'string' &&
                details.product_name.trim().length > (forceOverwrite ? 3 : (this.product.product_name || '').length)
            ) {
                this.product.product_name = details.product_name.trim();
            }
        }
    }

    private async hydrateFromLocalDbAndSync(initialServerImgCount: number, initialServerHasDesc: boolean): Promise<void> {
        const electron = (window as any).electron;
        let hydratedFromLocal = false;

        // 1. Nạp ngay dữ liệu đầy đủ (images, giá, shop, attributes, variations, description) từ SQLite cục bộ trước
        if (this.isTiktokProduct && (electron?.getLocalTiktokOffer || electron?.invoke)) {
            try {
                const payload = {
                    username: this.username,
                    id: this.product?._id || this.product?.id || '',
                    itemId: this.product?.item_id || '',
                };
                const localRes = electron.getLocalTiktokOffer
                    ? await electron.getLocalTiktokOffer(payload)
                    : await electron.invoke('get-local-tiktok-offer', payload);
                const localOffer = localRes?.success ? localRes.data : null;
                if (localOffer) {
                    const prevImgCount = this.productImages.length;
                    const prevAttrCount = this.productAttributes.length;
                    const prevDescLen = this.productDescription.length;
                    const prevPrice = this.product?.price || 0;

                    this.mergeProductImages([
                        localOffer.image_url || '',
                        ...(Array.isArray(localOffer.images) ? localOffer.images : []),
                    ]);
                    this.applyProductDetails({
                        attributes: localOffer.attributes,
                        variations: localOffer.variations,
                        description: localOffer.description,
                        price: localOffer.price,
                        original_price: localOffer.original_price,
                        shop_name: localOffer.shop_name,
                        sales: localOffer.sales,
                        rating_star: localOffer.rating_star,
                        product_name: localOffer.product_name,
                    });
                    if (!this.selectedProductImageUrl && this.productImages.length > 0) {
                        this.selectedProductImageUrl = this.productImages[0];
                    }
                    hydratedFromLocal =
                        this.productImages.length > prevImgCount ||
                        this.productAttributes.length > prevAttrCount ||
                        this.productDescription.length > prevDescLen ||
                        (this.product?.price || 0) !== prevPrice;
                    if (hydratedFromLocal) {
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        } else if (!this.isTiktokProduct && (electron?.getLocalShopeeOffer || electron?.invoke)) {
            try {
                const payload = {
                    username: this.username,
                    id: this.product?._id || this.product?.id || '',
                    itemId: this.product?.item_id || '',
                    shopId: this.product?.shop_id || '',
                };
                const localRes = electron.getLocalShopeeOffer
                    ? await electron.getLocalShopeeOffer(payload)
                    : await electron.invoke('get-local-shopee-offer', payload);
                const localOffer = localRes?.success ? localRes.data : null;
                if (localOffer) {
                    const prevImgCount = this.productImages.length;
                    const prevAttrCount = this.productAttributes.length;
                    const prevDescLen = this.productDescription.length;
                    const prevAffLink = this._shopeeOffersService.getBestAffiliateLink(this.product);
                    const localAffLink = this._shopeeOffersService.getBestAffiliateLink(localOffer);
                    if (localAffLink && !prevAffLink && this.product) {
                        if (this._shopeeOffersService.isRealAffiliateLink(localOffer.short_link)) {
                            this.product.short_link = localOffer.short_link;
                        }
                        this.product.offer_link = localAffLink;
                    }
                    this.mergeProductImages([
                        localOffer.image_url || '',
                        ...(Array.isArray(localOffer.images) ? localOffer.images : []),
                    ]);
                    this.applyProductDetails({
                        attributes: localOffer.attributes,
                        variations: localOffer.variations,
                        description: localOffer.description,
                    });
                    if (!this.selectedProductImageUrl && this.productImages.length > 0) {
                        this.selectedProductImageUrl = this.productImages[0];
                    }
                    hydratedFromLocal =
                        this.productImages.length > prevImgCount ||
                        this.productAttributes.length > prevAttrCount ||
                        this.productDescription.length > prevDescLen ||
                        (!!localAffLink && localAffLink !== prevAffLink);
                    if (hydratedFromLocal) {
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }

        // 2. Luôn lưu toàn bộ hình ảnh sản phẩm hiện có về Documents/ai.type/affiliate/Product Offer/<Tên_SP>_<itemId>/
        if (this.productImages.length > 0) {
            this.saveProductImagesToLocalFolder();
        }

        // 3. Nếu là Shopee và SQLite có dữ liệu phong phú hơn Server 3 -> đồng bộ ngược lên Server 3
        if (
            !this.isTiktokProduct &&
            ((this.productImages.length > initialServerImgCount && this.productImages.length > 1) ||
                (!initialServerHasDesc && this.hasProductDetailContent))
        ) {
            this._shopeeOffersService
                .syncSingleOfferDetails(
                    {
                        ...this.product,
                        images: [...this.productImages],
                        attributes: [...this.productAttributes],
                        variations: [...this.productVariations],
                        description: this.productDescription,
                    },
                    this.username,
                )
                .catch(() => {});
        }

        // 4. Chỉ tải thêm ở nền nếu sau khi nạp SQLite vẫn thiếu gallery ảnh hoặc thiếu giá/mô tả sản phẩm
        const hasUserPrunedImages = this._shopeeOffersService.hasRemovedOfferImages(this.product, this.username);
        const missingCoreInfo =
            (!hasUserPrunedImages && this.productImages.length <= 1) ||
            !this.productDescription ||
            (this.isTiktokProduct && (!this.product?.price || this.product.price <= 0));
        if (missingCoreInfo && (this.product?.item_id || this.product?.product_link || this.product?.offer_link)) {
            this.loadAllProductImages(false);
        }
    }

    private persistProductDetailsToLocalDb(options?: {
        replaceImages?: boolean;
        skipLocalFolderSave?: boolean;
        notifyList?: boolean;
    }): void {
        const replaceImages = !!options?.replaceImages;
        const skipLocalFolderSave = !!options?.skipLocalFolderSave;
        const shouldNotifyList = replaceImages || !!options?.notifyList;
        const electron = (window as any).electron;
        const resolvedCoverUrl =
            this.product?.image_url && this.productImages.some((u) => this._isSameProductImageUrl(u, this.product.image_url))
                ? this.product.image_url
                : this.selectedProductImageUrl || this.productImages[0] || '';

        if (this.isTiktokProduct) {
            if (electron?.saveLocalTiktokOffer || electron?.invoke) {
                const payload = {
                    username: this.username,
                    offer: {
                        ...this.product,
                        image_url: resolvedCoverUrl,
                        images: [...this.productImages],
                        attributes: [...this.productAttributes],
                        variations: [...this.productVariations],
                        description: this.productDescription,
                        offer_type: 'tiktok_affiliate',
                    },
                };
                const p = electron.saveLocalTiktokOffer
                    ? electron.saveLocalTiktokOffer(payload)
                    : electron.invoke('save-local-tiktok-offer', payload);
                Promise.resolve(p)
                    .then(() => {
                        window.dispatchEvent(new CustomEvent('tiktok-offers-updated'));
                    })
                    .catch(() => {});
            }
        } else {
            if (electron?.invoke) {
                electron
                    .invoke('update-local-shopee-offer-images', {
                        username: this.username,
                        id: this.product?._id || this.product?.id || '',
                        itemId: this.product?.item_id || '',
                        shopId: this.product?.shop_id || '',
                        productName: this.product?.product_name || '',
                        shopName: this.product?.shop_name || '',
                        imageUrl: resolvedCoverUrl,
                        productLink: this.product?.product_link || '',
                        offerLink: this.product?.offer_link || '',
                        price: this.product?.price || 0,
                        originalPrice: this.product?.original_price || 0,
                        sales: this.product?.sales || 0,
                        ratingStar: this.product?.rating_star || 0,
                        images: this.productImages,
                        attributes: this.productAttributes,
                        variations: this.productVariations,
                        description: this.productDescription,
                        replaceImages,
                    })
                    .then(() => {
                        if (shouldNotifyList) {
                            window.dispatchEvent(new CustomEvent('shopee-offers-synced'));
                        }
                    })
                    .catch(() => {});
            }

            // Đồng bộ luôn dữ liệu chi tiết/ảnh vừa cập nhật lên CouchDB máy chủ
            this._shopeeOffersService
                .syncSingleOfferDetails(
                    {
                        ...this.product,
                        image_url: resolvedCoverUrl,
                        images: [...this.productImages],
                        attributes: [...this.productAttributes],
                        variations: [...this.productVariations],
                        description: this.productDescription,
                        updatedAt: new Date().toISOString(),
                    },
                    this.username,
                    { replaceImages },
                )
                .then(() => {
                    if (shouldNotifyList) {
                        window.dispatchEvent(new CustomEvent('shopee-offers-synced'));
                    }
                })
                .catch(() => {});
        }

        // Cập nhật kèm vào bản nháp hiện có (nếu đã từng tạo nháp) mà không làm mất kịch bản/ảnh nền
        try {
            const existingDraft = this._livestreamService.loadDraft(this.product);
            if (existingDraft) {
                this._livestreamService
                    .saveDraft({
                        ...existingDraft,
                        product: {
                            ...existingDraft.product,
                            product_name: this.product?.product_name || existingDraft.product?.product_name || '',
                            shop_name: this.product?.shop_name || existingDraft.product?.shop_name || '',
                            price: this.product?.price || existingDraft.product?.price || 0,
                            price_min: this.product?.price_min || this.product?.price || existingDraft.product?.price_min || 0,
                            price_max: this.product?.price_max || this.product?.price || existingDraft.product?.price_max || 0,
                            original_price: this.product?.original_price || existingDraft.product?.original_price || 0,
                            commission_amount: this.product?.commission_amount || existingDraft.product?.commission_amount || 0,
                            image_url: resolvedCoverUrl,
                            images: [...this.productImages],
                            attributes: [...this.productAttributes],
                            variations: [...this.productVariations],
                            description: this.productDescription,
                        },
                        productImages: [...this.productImages],
                        selectedProductImageUrl: this.selectedProductImageUrl || resolvedCoverUrl,
                        productAttributes: [...this.productAttributes],
                        productVariations: [...this.productVariations],
                        productDescription: this.productDescription,
                    })
                    .catch(() => {});
            }
        } catch (_) {}

        if (!skipLocalFolderSave) {
            this.saveProductImagesToLocalFolder();
        }
    }

    async saveProductImagesToLocalFolder(): Promise<string> {
        const electron = (window as any).electron;
        if (!electron?.invoke || this.productImages.length === 0) return this.productImagesFolderPath;
        try {
            const res = await electron.invoke('save-shopee-product-images-local', {
                productName: this.product?.product_name || '',
                itemId: this.product?.item_id || '',
                shopId: this.product?.shop_id || '',
                offerId: this.product?._id || this.product?.id || '',
                images: this.productImages,
            });
            if (res?.success) {
                if (Array.isArray(res.files) && res.files.length > 0) {
                    this.registerLocalProductFiles(res.files);
                }
                if (res.folderPath) {
                    this.productImagesFolderPath = res.folderPath;
                    this._cdr.markForCheck();
                    return res.folderPath;
                }
            }
        } catch (_) {}
        return this.productImagesFolderPath;
    }

    async openProductImagesFolder(): Promise<void> {
        const electron = (window as any).electron;
        if (!electron?.invoke) return;
        let folder = this.productImagesFolderPath;
        if (!folder) {
            folder = await this.saveProductImagesToLocalFolder();
        }
        if (folder) {
            await electron.invoke('open-file-path', folder);
        } else {
            this._toastr.warning('Chưa có ảnh sản phẩm được lưu cục bộ.');
        }
    }

    get hasProductDetailContent(): boolean {
        return !!(
            this.productAttributes.length > 0 ||
            this.productVariations.length > 0 ||
            this.productDescription.trim().length > 0
        );
    }

    toggleProductDetailPanel(): void {
        this.showProductDetailPanel = !this.showProductDetailPanel;
        this._cdr.markForCheck();
    }

    copyProductDetails(event?: Event): void {
        event?.stopPropagation();
        if (!this.hasProductDetailContent) return;

        const sections: string[] = [];
        const productName = String(this.product?.product_name || '').trim();
        if (productName) {
            sections.push(`SẢN PHẨM: ${productName}`);
        }

        if (this.productVariations.length > 0) {
            const lines = this.productVariations
                .filter((v) => v?.name && Array.isArray(v.options) && v.options.length > 0)
                .map((v) => `${v.name}: ${v.options.join(', ')}`);
            if (lines.length > 0) {
                sections.push(`PHÂN LOẠI HÀNG\n${lines.join('\n')}`);
            }
        }

        if (this.productAttributes.length > 0) {
            const lines = this.productAttributes
                .filter((attr) => attr?.name && attr?.value !== undefined && String(attr.value).trim() !== '')
                .map((attr) => `${attr.name}: ${String(attr.value).trim()}`);
            if (lines.length > 0) {
                sections.push(`CHI TIẾT SẢN PHẨM\n${lines.join('\n')}`);
            }
        }

        const desc = String(this.productDescription || '').trim();
        if (desc) {
            sections.push(`MÔ TẢ SẢN PHẨM\n${desc}`);
        }

        const payload = sections.join('\n\n').trim();
        if (!payload) return;

        this._clipboard.copy(payload);
        this.copiedProductDetails = true;
        if (this._copiedProductDetailsTimer) {
            clearTimeout(this._copiedProductDetailsTimer);
        }
        this._copiedProductDetailsTimer = setTimeout(() => {
            this.copiedProductDetails = false;
            this._copiedProductDetailsTimer = null;
            this._cdr.markForCheck();
        }, 1800);
        this._toastr.success('Đã sao chép chi tiết & mô tả sản phẩm.');
        this._cdr.markForCheck();
    }

    stopWebToolsCapture(): void {
        if (this._webToolsPollTimer) {
            clearInterval(this._webToolsPollTimer);
            this._webToolsPollTimer = null;
        }
        this.isCapturingFromWebTools = false;
    }

    private _openTiktokProductInWebToolsAndCapture(): void {
        const itemId = String(this.product?.item_id || '').trim();
        const productUrl = itemId
            ? `https://www.tiktok.com/view/product/${itemId}?share_region=VN`
            : String(this.product?.product_link || this.product?.offer_link || this.product?.short_link || '').trim();
        if (!productUrl) {
            this._toastr.warning('Sản phẩm chưa có đường dẫn TikTok Shop.');
            return;
        }

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'TikTok Shop Product',
                    url: productUrl,
                },
            }),
        );

        this.stopWebToolsCapture();
        this.isCapturingFromWebTools = true;
        this._cdr.markForCheck();
        this._toastr.info(
            'Đang mở trang sản phẩm TikTok Shop trên Web Tools. Nếu TikTok hiện kiểm tra bảo mật hoặc đăng nhập, bạn thao tác trực tiếp trên cửa sổ Web Tools để hệ thống tự nạp đủ ảnh, giá và mô tả.',
            'Lấy dữ liệu sản phẩm TikTok Shop',
            { timeOut: 7000 },
        );

        const startedAt = Date.now();
        const readTiktokScript = `
            (function () {
                try {
                    var href = String(location.href || '');
                    var title = String(document.title || '');
                    var bodyText = (document.body && document.body.innerText) || '';
                    if (
                        document.getElementById('captcha_container') ||
                        document.getElementById('captcha-config') ||
                        /security check/i.test(title) ||
                        /\\/verify|captcha|\\/login/i.test(href) ||
                        /verify to continue|drag the slider|xác minh để tiếp tục/i.test(bodyText.slice(0, 1200))
                    ) {
                        return { ready: false, waitingAuth: true };
                    }

                    // Cài passive hook bắt phản hồi PDP JSON nếu TikTok tải thêm dữ liệu sản phẩm
                    if (!window.__aiTypeTiktokPdpHooked) {
                        window.__aiTypeTiktokPdpHooked = true;
                        window.__aiTypeTiktokPdpPayloads = [];
                        var origFetch = window.fetch;
                        if (typeof origFetch === 'function') {
                            window.fetch = function () {
                                var p = origFetch.apply(this, arguments);
                                try {
                                    var reqUrl = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
                                    if (/\\/pdp|product_info|product_detail|oec\\/|shop\\/pdp/i.test(reqUrl)) {
                                        p.then(function (resp) {
                                            return resp.clone().json().then(function (j) {
                                                if (window.__aiTypeTiktokPdpPayloads.length < 10) {
                                                    window.__aiTypeTiktokPdpPayloads.push(j);
                                                }
                                            }).catch(function () {});
                                        }).catch(function () {});
                                    }
                                } catch (_) {}
                                return p;
                            };
                        }
                    }

                    var parseVndPrice = function (raw) {
                        if (raw === null || raw === undefined || raw === '') return 0;
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw).trim();
                        if (!s) return 0;
                        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
                        s = s.replace(/[^\\d.,]/g, '');
                        if (!s) return 0;
                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                        s = s.replace(/[.,]\\d{1,2}$/, '').replace(/[^\\d]/g, '');
                        var n = parseInt(s, 10);
                        return isFinite(n) && n > 0 ? n : 0;
                    };

                    var parseSales = function (raw) {
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw || '').trim().toLowerCase();
                        var m = s.match(/([\\d.,]+)\\s*([km])?/);
                        if (!m) return 0;
                        var num = parseFloat(m[1].replace(',', '.'));
                        if (!isFinite(num)) return 0;
                        if (m[2] === 'k') num *= 1000;
                        else if (m[2] === 'm') num *= 1000000;
                        return Math.max(0, Math.round(num));
                    };

                    var imgMap = {};
                    var imgKeys = [];
                    var qualityScore = function (u) {
                        var m = String(u || '').match(/:(\\d{3,4}):(\\d{3,4})/);
                        if (m) return parseInt(m[1], 10) * parseInt(m[2], 10);
                        if (/origin|orig/i.test(u)) return 2000000;
                        return 100000;
                    };
                    var pushImg = function (raw) {
                        if (!raw || typeof raw !== 'string') return;
                        var s = raw.trim();
                        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return;
                        if (s.startsWith('//')) s = 'https:' + s;
                        if (!/^https?:\\/\\//i.test(s)) return;
                        if (/(?:avatar|logo|icon|badge|flag|sprite|emoji|sticker|placeholder|captcha|ttwstatic)/i.test(s)) return;
                        if (!/(?:ibyteimg\\.com|oecstatic\\.com|tiktokcdn|bytedimg)/i.test(s)) return;
                        var clean = s.split('?')[0].split('@')[0];
                        var last = clean.split('/').pop() || clean;
                        var key = last.replace(/~tplv-.*$/i, '').replace(/\\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
                        if (!key || key.length < 6) return;
                        if (!imgMap[key]) {
                            imgKeys.push(key);
                            imgMap[key] = s;
                        } else if (qualityScore(s) > qualityScore(imgMap[key])) {
                            imgMap[key] = s;
                        }
                    };

                    var attrs = [];
                    var attrSet = {};
                    var pushAttr = function (k, v) {
                        var kk = String(k || '').trim().replace(/[:：]$/, '').trim();
                        var vv = String(v || '').trim();
                        if (!kk || !vv || kk.length > 80 || vv.length > 300) return;
                        if (/^(?:xem thêm|thu gọn|view more|show less|mua ngay|thêm vào giỏ)/i.test(kk)) return;
                        if (!attrSet[kk.toLowerCase()]) {
                            attrSet[kk.toLowerCase()] = true;
                            attrs.push({ name: kk, value: vv });
                        }
                    };

                    var variations = [];
                    var desc = '';
                    var prodName = '';
                    var shopName = '';
                    var price = 0;
                    var originalPrice = 0;
                    var sales = 0;
                    var ratingStar = 0;

                    var collectDesc = function (rawDesc) {
                        if (!rawDesc) return;
                        var extractNode = function (node, lines, d) {
                            if (!node || d > 10) return;
                            if (typeof node === 'string') {
                                var t = node.trim();
                                if (t) lines.push(t);
                                return;
                            }
                            if (Array.isArray(node)) {
                                for (var i = 0; i < node.length; i++) extractNode(node[i], lines, d + 1);
                                return;
                            }
                            if (typeof node === 'object') {
                                if (typeof node.title === 'string' && node.title.trim()) lines.push(node.title.trim());
                                if (typeof node.text === 'string' && node.text.trim()) lines.push(node.text.trim());
                                if (typeof node.label === 'string' && typeof node.value === 'string' && node.label.trim() && node.value.trim()) {
                                    pushAttr(node.label, node.value);
                                    lines.push(node.label.trim() + ': ' + node.value.trim());
                                } else if (typeof node.name === 'string' && typeof node.value === 'string' && node.name.trim() && node.value.trim()) {
                                    pushAttr(node.name, node.value);
                                    lines.push(node.name.trim() + ': ' + node.value.trim());
                                }
                                if (node.content !== undefined) extractNode(node.content, lines, d + 1);
                                if (node.image && Array.isArray(node.image.url_list)) node.image.url_list.forEach(pushImg);
                                if (Array.isArray(node.url_list)) node.url_list.forEach(pushImg);
                                var nKeys = ['items', 'children', 'list', 'ul', 'ol', 'blocks', 'paragraphs', 'sections', 'details'];
                                for (var nki = 0; nki < nKeys.length; nki++) {
                                    if (node[nKeys[nki]] && typeof node[nKeys[nki]] === 'object') {
                                        extractNode(node[nKeys[nki]], lines, d + 1);
                                    }
                                }
                            }
                        };
                        if (typeof rawDesc === 'object') {
                            var linesObj = [];
                            extractNode(rawDesc, linesObj, 0);
                            var jObj = linesObj.join('\\n').trim();
                            if (jObj.length > desc.length) desc = jObj;
                            return;
                        }
                        if (typeof rawDesc !== 'string') return;
                        var t = rawDesc.trim();
                        if (!t) return;
                        if (t.startsWith('[') || t.startsWith('{')) {
                            try {
                                var p = JSON.parse(t);
                                var lines = [];
                                extractNode(p, lines, 0);
                                var joined = lines.join('\\n').trim();
                                if (joined.length > desc.length) desc = joined;
                                return;
                            } catch (_) {}
                        }
                        var plain = t
                            .replace(/<br\\s*\\/?>/gi, '\\n')
                            .replace(/<\\/(?:p|div|li|h[1-6]|tr)>/gi, '\\n')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/[ \\t]+\\n/g, '\\n')
                            .replace(/\\n{3,}/g, '\\n\\n')
                            .replace(/[ \\t]{2,}/g, ' ')
                            .trim();
                        if (plain.length > desc.length) desc = plain;
                    };

                    var targetId = ${JSON.stringify(itemId)};
                    var seenNodes = typeof WeakSet === 'function' ? new WeakSet() : null;
                    var walkJson = function (obj, depth) {
                        if (!obj || typeof obj !== 'object' || depth > 18) return;
                        if (seenNodes) {
                            if (seenNodes.has(obj)) return;
                            seenNodes.add(obj);
                        }
                        if (Array.isArray(obj)) {
                            for (var i = 0; i < obj.length; i++) walkJson(obj[i], depth + 1);
                            return;
                        }
                        var oid = obj.product_id || obj.productId || obj.item_id || obj.itemId;
                        if (targetId && oid && String(oid) !== targetId && depth >= 2 && /^\\d{10,}$/.test(String(oid))) return;

                        var ct = obj.title || obj.product_name || obj.productName;
                        if (typeof ct === 'string' && ct.trim().length > prodName.length && ct.trim().length < 400 && !/tiktok|security check/i.test(ct)) {
                            prodName = ct.trim();
                        }

                        var imgArrKeys = ['images', 'main_images', 'gallery_images', 'product_images', 'detail_images'];
                        for (var k = 0; k < imgArrKeys.length; k++) {
                            var arr = obj[imgArrKeys[k]];
                            if (Array.isArray(arr)) {
                                for (var j = 0; j < arr.length; j++) {
                                    var it = arr[j];
                                    if (typeof it === 'string') pushImg(it);
                                    else if (it && typeof it === 'object') {
                                        if (Array.isArray(it.url_list)) it.url_list.forEach(pushImg);
                                        if (Array.isArray(it.thumb_url_list)) it.thumb_url_list.forEach(pushImg);
                                        if (typeof it.url === 'string') pushImg(it.url);
                                        if (typeof it.image_url === 'string') pushImg(it.image_url);
                                    }
                                }
                            }
                        }

                        var po = (obj.price && typeof obj.price === 'object') ? obj.price : (obj.price_info || obj.product_price || null);
                        if (po && typeof po === 'object') {
                            var pc = parseVndPrice(po.real_price) || parseVndPrice(po.sale_price_val) || parseVndPrice(po.price_val) || parseVndPrice(po.sale_price) || parseVndPrice(po.min_price) || parseVndPrice(po.format_price);
                            if (pc > 0 && (!price || pc < price)) price = pc;
                            var oc = parseVndPrice(po.original_price) || parseVndPrice(po.origin_price) || parseVndPrice(po.market_price);
                            if (oc > originalPrice) originalPrice = oc;
                        }
                        if (obj.sale_price !== undefined) {
                            var sp = parseVndPrice(obj.sale_price);
                            if (sp > 0 && (!price || sp < price)) price = sp;
                        }
                        if (obj.real_price !== undefined) {
                            var rp = parseVndPrice(obj.real_price);
                            if (rp > 0 && (!price || rp < price)) price = rp;
                        }
                        if (obj.original_price !== undefined) {
                            var op = parseVndPrice(obj.original_price);
                            if (op > originalPrice) originalPrice = op;
                        }

                        var sCands = [
                            obj.seller && (obj.seller.name || obj.seller.shop_name),
                            obj.seller_info && (obj.seller_info.name || obj.seller_info.shop_name),
                            obj.shop && (obj.shop.name || obj.shop.shop_name),
                            obj.shop_info && (obj.shop_info.shop_name || obj.shop_info.name),
                            obj.shop_name,
                            obj.seller_name,
                            obj.store_name
                        ];
                        for (var sci = 0; sci < sCands.length && !shopName; sci++) {
                            if (typeof sCands[sci] === 'string' && sCands[sci].trim() && sCands[sci].trim().length < 120) {
                                shopName = sCands[sci].trim();
                            }
                        }

                        if (obj.brand) {
                            var bn = typeof obj.brand === 'string' ? obj.brand : (obj.brand.name || obj.brand.brand_name || '');
                            if (String(bn).trim() && String(bn).trim() !== '0') pushAttr('Thương hiệu', String(bn).trim());
                        }
                        if (typeof obj.category_name === 'string' && obj.category_name.trim()) {
                            pushAttr('Danh mục', obj.category_name.trim());
                        }

                        var sc = parseSales(obj.sold_count || obj.soldCount || obj.sales_count || obj.sales);
                        if (sc > sales) sales = sc;
                        var rc = Number(obj.product_rating || obj.rating_star || obj.rating || 0);
                        if (isFinite(rc) && rc > 0 && rc <= 5 && rc > ratingStar) ratingStar = Number(rc.toFixed(2));

                        var propLists = [obj.sale_props, obj.sku_props];
                        for (var plIdx = 0; plIdx < propLists.length; plIdx++) {
                            var pList = propLists[plIdx];
                            if (!Array.isArray(pList)) continue;
                            for (var s = 0; s < pList.length; s++) {
                                var prop = pList[s];
                                if (!prop || typeof prop !== 'object') continue;
                                var pName = String(prop.prop_name || prop.name || prop.title || '').trim();
                                var vals = Array.isArray(prop.sale_prop_values)
                                    ? prop.sale_prop_values
                                    : (Array.isArray(prop.values) ? prop.values : (Array.isArray(prop.sku_prop_values) ? prop.sku_prop_values : []));
                                var opts = [];
                                for (var vi = 0; vi < vals.length; vi++) {
                                    var vv = vals[vi];
                                    if (typeof vv === 'string' && vv.trim()) { opts.push(vv.trim()); continue; }
                                    if (!vv) continue;
                                    var lbl = String(vv.prop_value || vv.value || vv.name || vv.text || '').trim();
                                    if (lbl) opts.push(lbl);
                                    if (vv.image && Array.isArray(vv.image.url_list)) vv.image.url_list.forEach(pushImg);
                                    if (vv.image && Array.isArray(vv.image.thumb_url_list)) vv.image.thumb_url_list.forEach(pushImg);
                                }
                                if (pName && opts.length > 0 && !variations.some(function (x) { return x.name === pName; })) {
                                    variations.push({ name: pName, options: Array.from(new Set(opts)) });
                                }
                            }
                        }

                        var specLists = [obj.specifications, obj.specification_list, obj.spec_list, obj.specs, obj.spec_info, obj.product_attributes, obj.attributes, obj.attrs, obj.product_props, obj.key_attributes, obj.product_details];
                        for (var sl = 0; sl < specLists.length; sl++) {
                            var scNode = specLists[sl];
                            var scArr = Array.isArray(scNode)
                                ? scNode
                                : (scNode && typeof scNode === 'object' ? (scNode.items || scNode.list || scNode.specs || scNode.attributes || scNode.specification_list || scNode.data || null) : null);
                            if (Array.isArray(scArr)) {
                                for (var a = 0; a < scArr.length; a++) {
                                    var itemA = scArr[a];
                                    if (itemA && typeof itemA === 'object') {
                                        var ak = itemA.name || itemA.label || itemA.key || itemA.attr_name || itemA.prop_name || itemA.spec_name || itemA.title || '';
                                        var av = itemA.value || itemA.val || itemA.attr_value || itemA.prop_value || itemA.spec_value || itemA.text || '';
                                        if (!av && Array.isArray(itemA.values)) {
                                            av = itemA.values.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.value)) || ''; }).filter(Boolean).join(', ');
                                        }
                                        if (!av && Array.isArray(itemA.value_list)) {
                                            av = itemA.value_list.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.value)) || ''; }).filter(Boolean).join(', ');
                                        }
                                        pushAttr(ak, av);
                                    }
                                }
                            }
                        }

                        if (obj.desc_detail) collectDesc(obj.desc_detail);
                        if (obj.product_desc) collectDesc(obj.product_desc);
                        if (obj.rich_desc) collectDesc(obj.rich_desc);
                        if (obj.detail_desc) collectDesc(obj.detail_desc);
                        if (obj.description) collectDesc(obj.description);
                        if (obj.product_details) collectDesc(obj.product_details);

                        var keys = Object.keys(obj);
                        for (var ki = 0; ki < keys.length; ki++) {
                            var key = keys[ki];
                            var ch = obj[key];
                            if (!ch || typeof ch !== 'object') continue;
                            if (Array.isArray(ch) && (imgArrKeys.indexOf(key) >= 0 || key === 'sale_props' || key === 'sku_props' || key === 'specifications')) continue;
                            if (/recommend|related|similar|guess_you_like|review|comment|voucher|coupon|logistic/i.test(key)) continue;
                            walkJson(ch, depth + 1);
                        }
                    };

                    // 1. Đọc từ mọi nguồn JSON SSR, window globals, inline scripts & passive fetch cache
                    var scriptIds = ['__UNIVERSAL_DATA_FOR_REHYDRATION__', '__NEXT_DATA__', 'SIGI_STATE', 'RENDER_DATA', '__MODERN_ROUTER_DATA__', '__INITIAL_DATA__'];
                    for (var si = 0; si < scriptIds.length; si++) {
                        var el = document.getElementById(scriptIds[si]);
                        if (el && el.textContent && el.textContent.length > 20) {
                            try { walkJson(JSON.parse(el.textContent), 0); } catch (_) {}
                        }
                    }
                    var ldNodes = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                    for (var li = 0; li < ldNodes.length; li++) {
                        try { walkJson(JSON.parse(ldNodes[li].textContent || '{}'), 0); } catch (_) {}
                    }
                    var winGlobals = ['_ROUTER_DATA', '__MODERN_ROUTER_DATA__', '__INIT_PROPS__', '__INITIAL_STATE__', '__INITIAL_DATA__', '__SSR_DATA__', '__PRELOADED_STATE__'];
                    for (var wi = 0; wi < winGlobals.length; wi++) {
                        try {
                            if (window[winGlobals[wi]] && typeof window[winGlobals[wi]] === 'object') {
                                walkJson(window[winGlobals[wi]], 0);
                            }
                        } catch (_) {}
                    }
                    try {
                        if (Array.isArray(window.__aiTypeTiktokPdpPayloads)) {
                            window.__aiTypeTiktokPdpPayloads.forEach(function (pl) { walkJson(pl, 0); });
                        }
                    } catch (_) {}
                    var inlineScripts = Array.from(document.querySelectorAll('script:not([src])'));
                    for (var is = 0; is < inlineScripts.length; is++) {
                        var stxt = inlineScripts[is].textContent || '';
                        if (stxt.length < 400 || stxt.length > 2500000) continue;
                        if (!/(?:desc_detail|product_base|sale_props|specifications|product_info)/i.test(stxt)) continue;
                        var ts = stxt.trim();
                        if (ts.startsWith('{') && ts.endsWith('}')) {
                            try { walkJson(JSON.parse(ts), 0); } catch (_) {}
                        } else {
                            var fi = ts.indexOf('{');
                            var lb = ts.lastIndexOf('}');
                            if (fi > 0 && lb > fi) {
                                try { walkJson(JSON.parse(ts.slice(fi, lb + 1)), 0); } catch (_) {}
                            }
                        }
                    }

                    // 2. Đọc ảnh (loại trừ khu vực review/gợi ý), giá, shop, thông số và mô tả trực tiếp từ DOM
                    var allImgs = Array.from(document.querySelectorAll('img'));
                    for (var i = 0; i < allImgs.length; i++) {
                        var im = allImgs[i];
                        if (im.closest && im.closest('[class*="review" i], [class*="comment" i], [class*="recommend" i], [class*="similar" i], [class*="related" i], footer, header')) continue;
                        var rect = im.getBoundingClientRect();
                        if ((im.naturalWidth && im.naturalWidth < 80) || (rect.width > 0 && rect.width < 36)) continue;
                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                        if (src && /(?:ibyteimg\\.com|oecstatic\\.com|tiktokcdn)/i.test(src)) {
                            pushImg(src);
                        }
                    }

                    if (!price) {
                        var pMatches = bodyText.slice(0, 2500).match(/(?:₫|đ|VND)\\s*[\\d.,]+|[\\d.,]+\\s*(?:₫|đ|VND)/gi) || [];
                        if (pMatches.length > 0) price = parseVndPrice(pMatches[0]);
                        if (pMatches.length > 1 && !originalPrice) {
                            var op2 = parseVndPrice(pMatches[1]);
                            if (op2 > price) originalPrice = op2;
                        }
                    }
                    if (!sales) {
                        var sm = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                        if (sm) sales = parseSales(sm[1] || sm[2]);
                    }
                    if (!prodName) {
                        var h1 = document.querySelector('h1');
                        if (h1 && h1.innerText) prodName = String(h1.innerText).trim();
                    }
                    if (!shopName) {
                        var shopEls = Array.from(document.querySelectorAll('a[href*="/shop/"], [data-e2e*="shop-name"], [data-e2e*="seller-name"], a[href*="/@"]'));
                        for (var sei = 0; sei < shopEls.length && !shopName; sei++) {
                            var sFirst = String(shopEls[sei].innerText || '').trim().split('\\n')[0].trim();
                            if (sFirst && sFirst.length >= 2 && sFirst.length < 90 && !/visit|ghé thăm|xem shop|xem cửa hàng|view shop|follow|theo dõi|đăng nhập|log in/i.test(sFirst)) {
                                shopName = sFirst;
                            }
                        }
                        if (!shopName && bodyText) {
                            var bLines = bodyText.split('\\n').map(function (l) { return l.trim(); }).filter(Boolean);
                            for (var bli = 1; bli < bLines.length && !shopName; bli++) {
                                if (/^(?:Ghé thăm cửa hàng|Xem cửa hàng|Visit store|Visit shop)$/i.test(bLines[bli])) {
                                    for (var back = 1; back <= 3 && bli - back >= 0; back++) {
                                        var cand = bLines[bli - back];
                                        if (cand.length >= 2 && cand.length < 85 && !/^(?:[\\d.,\\s★%]+|đã bán|sold|đánh giá|reviews?|sản phẩm|products?|tỷ lệ|phản hồi|người theo dõi|followers?)/i.test(cand)) {
                                            shopName = cand;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    var findSecContainer = function (el, minLen) {
                        if (el.nextElementSibling && String(el.nextElementSibling.innerText || '').trim().length >= minLen) {
                            return el.nextElementSibling;
                        }
                        var cur = el.parentElement;
                        for (var up = 0; up < 4 && cur; up++) {
                            var len = String(cur.innerText || '').trim().length;
                            if (len >= minLen && len < 20000) return cur;
                            cur = cur.parentElement;
                        }
                        return cur;
                    };

                    // Đọc mục Chi tiết sản phẩm / Thông số, Phân loại & Giới thiệu sản phẩm / Mô tả từ DOM
                    var headEls = Array.from(document.querySelectorAll('h2, h3, h4, h5, div, span, p'));
                    for (var hi = 0; hi < headEls.length; hi++) {
                        var hel = headEls[hi];
                        if (hel.children && hel.children.length > 2) continue;
                        var ht = String(hel.innerText || '').trim();
                        if (!ht || ht.length > 70) continue;
                        if (/^(?:chi tiết sản phẩm|thông số kỹ thuật|thông số sản phẩm|thông số|đặc điểm kỹ thuật|chi tiết|product details|specifications|key attributes|details)$/i.test(ht) && attrs.length === 0) {
                            var sec = findSecContainer(hel, 35);
                            if (sec) {
                                var rows = Array.from(sec.querySelectorAll('tr, li, dl > div, div')).filter(function (r) {
                                    return r.children && r.children.length === 2 && String(r.innerText || '').length < 300;
                                });
                                for (var ri = 0; ri < rows.length; ri++) {
                                    pushAttr(rows[ri].children[0].innerText, rows[ri].children[1].innerText);
                                }
                            }
                        } else if (/^(?:giới thiệu về sản phẩm này|giới thiệu sản phẩm|mô tả sản phẩm|thông tin sản phẩm|thông tin chi tiết|mô tả|about this product|product description|description)$/i.test(ht) && !desc) {
                            var secD = findSecContainer(hel, 60);
                            if (secD) {
                                var rawD = String(secD.innerText || '')
                                    .replace(new RegExp('^' + ht.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&') + '\\\\s*', 'i'), '')
                                    .replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n')
                                    .trim();
                                if (rawD.length > 25 && rawD.length < 15000) desc = rawD;
                            }
                        } else if (variations.length === 0 && /^(?:màu sắc|màu|kích cỡ|kích thước|phân loại|phiên bản|dung lượng|loại|kiểu|mẫu|color|colour|size|style|model|option|variant)(?:\\s*[:：].*)?$/i.test(ht)) {
                            var varName = ht.split(/[:：]/)[0].trim();
                            var vSec = findSecContainer(hel, 20);
                            if (vSec && !variations.some(function (x) { return x.name.toLowerCase() === varName.toLowerCase(); })) {
                                var optBtns = Array.from(vSec.querySelectorAll('button, [role="radio"], [role="option"], li, span'))
                                    .map(function (b) { return String(b.innerText || '').trim(); })
                                    .filter(function (t) { return t && t.length <= 60 && t.toLowerCase() !== varName.toLowerCase() && t !== ht && !/mua ngay|thêm vào giỏ|xem thêm/i.test(t); });
                                var uniqOpts = Array.from(new Set(optBtns)).slice(0, 20);
                                if (uniqOpts.length >= 2) {
                                    variations.push({ name: varName, options: uniqOpts });
                                }
                            }
                        }
                    }

                    // Fallback cắt đoạn văn bản mô tả từ bodyText (hoạt động kể cả khi TikTok đổi tên class CSS)
                    if (!desc && bodyText) {
                        var startRe = /(?:^|\\n)(?:Giới thiệu về sản phẩm này|About this product|Mô tả sản phẩm|Product description|Thông tin sản phẩm|Chi tiết sản phẩm|Product details|Mô tả|Description)\\s*(?:\\n|$)/i;
                        var smIdx = bodyText.search(startRe);
                        if (smIdx >= 0) {
                            var sub = bodyText.slice(smIdx).replace(startRe, '').trim();
                            var stopRe = /\\n(?:Đánh giá của khách hàng|Đánh giá sản phẩm|Customer reviews|Reviews\\s*\\(|Có thể bạn cũng thích|Sản phẩm tương tự|You may also like|Similar products|More from this shop|Đề xuất cho bạn|Sản phẩm khác của shop)/i;
                            var stIdx = sub.search(stopRe);
                            if (stIdx > 20) sub = sub.slice(0, stIdx);
                            sub = sub.replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n').trim();
                            if (sub.length > 25) desc = sub.slice(0, 8000);
                        }
                    }

                    // Nếu đã có mô tả nhưng chưa tách được thuộc tính -> tự nhận diện các dòng "Tên thông số: Giá trị"
                    if (desc && attrs.length === 0) {
                        var dLines = desc.split('\\n');
                        for (var dl = 0; dl < dLines.length && attrs.length < 15; dl++) {
                            var line = dLines[dl].trim();
                            var kv = line.match(/^([^:：\\n]{2,40})[:：]\\s*(.{1,160})$/);
                            if (kv && !/^https?/i.test(kv[1])) {
                                pushAttr(kv[1], kv[2]);
                            }
                        }
                    }

                    // Nếu chưa thấy mô tả/chi tiết, cuộn nhẹ tối đa 2 nhịp để kích hoạt lazy-render mục Giới thiệu sản phẩm của TikTok
                    var scrollCount = Number(window.__aiTypeTiktokScrollCount || 0);
                    if (!desc && attrs.length === 0 && scrollCount < 2) {
                        window.__aiTypeTiktokScrollCount = scrollCount + 1;
                        try { window.scrollBy(0, 800); } catch (_) {}
                    }

                    var images = imgKeys.map(function (k) { return imgMap[k]; }).slice(0, 30);
                    var hasEnough = images.length >= 2 || price > 0 || attrs.length > 0 || desc.length > 20 || variations.length > 0;
                    return {
                        ready: hasEnough,
                        waitingAuth: false,
                        images: images,
                        price: price,
                        original_price: originalPrice,
                        shop_name: shopName,
                        sales: sales,
                        rating_star: ratingStar,
                        product_name: prodName,
                        attributes: attrs,
                        variations: variations,
                        description: desc
                    };
                } catch (e) {
                    return { ready: false, error: String(e) };
                }
            })();
        `;

        let firstCapturedAt = 0;
        let toastedFirst = false;
        this._webToolsPollTimer = setInterval(async () => {
            if (Date.now() - startedAt > 90000) {
                this.stopWebToolsCapture();
                this._cdr.markForCheck();
                return;
            }
            try {
                const container = document.getElementById('webview-container-div');
                if (!container) return;
                const webviews = Array.from(container.querySelectorAll('webview')) as any[];
                const targetWv = webviews.find((wv) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : wv.getAttribute('src')) || '';
                        return /tiktok\.com/i.test(u) && (u.includes('/product/') || (itemId && u.includes(itemId)) || u.includes('vt.tiktok.com'));
                    } catch (_) {
                        return false;
                    }
                });
                if (!targetWv || typeof targetWv.executeJavaScript !== 'function') return;

                const data = await targetWv.executeJavaScript(readTiktokScript);
                if (data && data.ready) {
                    const prevImgs = this.productImages.length;
                    const prevAttrs = this.productAttributes.length;
                    const prevVars = this.productVariations.length;
                    const prevDescLen = this.productDescription.length;
                    const prevPrice = this.product?.price || 0;
                    const prevShop = this.product?.shop_name || '';

                    if (Array.isArray(data.images) && data.images.length > 0) {
                        this.mergeProductImages(data.images);
                    }
                    this.applyProductDetails({
                        attributes: data.attributes,
                        variations: data.variations,
                        description: data.description,
                        price: data.price,
                        original_price: data.original_price,
                        shop_name: data.shop_name,
                        sales: data.sales,
                        rating_star: data.rating_star,
                        product_name: data.product_name,
                    });

                    const changed =
                        this.productImages.length > prevImgs ||
                        this.productAttributes.length > prevAttrs ||
                        this.productVariations.length > prevVars ||
                        this.productDescription.length > prevDescLen ||
                        (this.product?.price || 0) !== prevPrice ||
                        (this.product?.shop_name || '') !== prevShop;

                    if (changed) {
                        this.productFetchBlocked = false;
                        this.persistProductDetailsToLocalDb();
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }

                    if (!firstCapturedAt) firstCapturedAt = Date.now();
                    const gotComplete =
                        this.productImages.length >= 2 &&
                        (this.product?.price || 0) > 0 &&
                        this.hasProductDetailContent;
                    const waitedEnough = Date.now() - firstCapturedAt >= 9000;

                    if (gotComplete || waitedEnough) {
                        this.stopWebToolsCapture();
                        if (!toastedFirst || changed) {
                            toastedFirst = true;
                            const parts: string[] = [`${this.productImages.length} ảnh`];
                            if ((this.product?.price || 0) > 0) parts.push(`giá ${this.formatVnd(this.product.price)}`);
                            if (this.productAttributes.length > 0) parts.push(`${this.productAttributes.length} thông số`);
                            if (this.productVariations.length > 0) parts.push(`${this.productVariations.length} phân loại`);
                            if (this.productDescription) parts.push('mô tả sản phẩm');
                            this._toastr.success(
                                `Đã nạp ${parts.join(', ')} từ TikTok Shop.`,
                                'Đã cập nhật sản phẩm TikTok Shop',
                            );
                        }
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }, 1800);
    }

    openProductInWebToolsAndCapture(): void {
        if (this.isTiktokProduct) {
            this._openTiktokProductInWebToolsAndCapture();
            return;
        }
        const shopId = String(this.product?.shop_id || '').trim();
        const itemId = String(this.product?.item_id || '').trim();
        const productUrl =
            shopId && itemId
                ? `https://shopee.vn/product/${shopId}/${itemId}`
                : String(this.product?.product_link || this.product?.offer_link || '').trim();
        if (!productUrl) {
            this._toastr.warning('Sản phẩm chưa có đường dẫn Shopee.');
            return;
        }

        // Mở trang sản phẩm Shopee trực tiếp trên Web Tools (phiên người dùng thật)
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'Shopee Product',
                    url: productUrl,
                },
            }),
        );

        this.stopWebToolsCapture();
        this.isCapturingFromWebTools = true;
        this._cdr.markForCheck();
        this._toastr.info(
            'Đang mở trang sản phẩm trên Web Tools. Nếu Shopee yêu cầu đăng nhập/xác minh, bạn thao tác trực tiếp trên cửa sổ Web Tools để hệ thống tự nạp đủ ảnh, chi tiết và mô tả.',
            'Lấy dữ liệu sản phẩm Shopee',
            { timeOut: 7000 },
        );

        const startedAt = Date.now();
        const readScript = `
            (function () {
                try {
                    var href = String(location.href || '');
                    if (/\\/buyer\\/login|\\/verify|captcha|\\/account\\/signin/i.test(href)) {
                        return { ready: false, waitingAuth: true };
                    }
                    var bodyText = (document.body && document.body.innerText) || '';
                    if (/verify to continue|xác minh để tiếp tục|trượt để xác minh|captcha/i.test(bodyText.slice(0, 1200))) {
                        return { ready: false, waitingAuth: true };
                    }

                    // Cài passive hook bắt JSON /api/v4/pdp/get_pc (cả fetch lẫn XHR) nếu trang mới tải lại
                    if (!window.__aiTypeShopeePdpHooked) {
                        window.__aiTypeShopeePdpHooked = true;
                        window.__aiTypeShopeePdpCache = window.__aiTypeShopeePdpCache || null;
                        var origFetch = window.fetch;
                        if (typeof origFetch === 'function') {
                            window.fetch = function () {
                                var p = origFetch.apply(this, arguments);
                                try {
                                    var reqUrl = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
                                    if (reqUrl.includes('/api/v4/pdp/get_pc') || reqUrl.includes('/api/v4/item/get')) {
                                        p.then(function (resp) {
                                            return resp.clone().json().then(function (j) { window.__aiTypeShopeePdpCache = j; }).catch(function () {});
                                        }).catch(function () {});
                                    }
                                } catch (_) {}
                                return p;
                            };
                        }
                        if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
                            var origOpen = window.XMLHttpRequest.prototype.open;
                            var origSend = window.XMLHttpRequest.prototype.send;
                            window.XMLHttpRequest.prototype.open = function (_m, u) {
                                this.__aiTypeUrl = String(u || '');
                                return origOpen.apply(this, arguments);
                            };
                            window.XMLHttpRequest.prototype.send = function () {
                                try {
                                    if (this.__aiTypeUrl && (this.__aiTypeUrl.includes('/api/v4/pdp/get_pc') || this.__aiTypeUrl.includes('/api/v4/item/get'))) {
                                        this.addEventListener('load', function () {
                                            try { window.__aiTypeShopeePdpCache = JSON.parse(this.responseText); } catch (_) {}
                                        });
                                    }
                                } catch (_) {}
                                return origSend.apply(this, arguments);
                            };
                        }
                    }

                    var normalizeImg = function (raw) {
                        if (!raw || typeof raw !== 'string') return '';
                        var s = raw.trim();
                        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
                        if (s.startsWith('//')) s = 'https:' + s;
                        if (!/^https?:\\/\\//i.test(s)) {
                            if (!/^[a-zA-Z0-9._-]{10,}$/.test(s)) return '';
                            s = 'https://down-vn.img.susercontent.com/file/' + s.replace(/^\\/+/, '');
                        }
                        if (/(?:avatar|logo|icon|badge|flag|overlay|placeholder|static\\.shopee|deo\\.shopeemobile)/i.test(s)) return '';
                        if (/(?:susercontent\\.com|shopee\\.vn)\\/file\\//i.test(s)) {
                            s = s.split('@')[0].split('?')[0].replace(/_tn(?=\\.[a-z0-9]+$|$)/i, '');
                        }
                        return s;
                    };

                    var imgSet = {};
                    var images = [];
                    var pushImg = function (u) {
                        var nu = normalizeImg(u);
                        if (!nu) return;
                        var fk = (nu.split('/file/')[1] || nu).replace(/\\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
                        if (!imgSet[fk]) { imgSet[fk] = true; images.push(nu); }
                    };

                    var attrs = [];
                    var attrSet = {};
                    var pushAttr = function (k, v) {
                        var kk = String(k || '').trim();
                        var vv = String(v || '').trim();
                        if (!kk || !vv) return;
                        if (!attrSet[kk.toLowerCase()]) { attrSet[kk.toLowerCase()] = true; attrs.push({ name: kk, value: vv }); }
                    };

                    var variations = [];
                    var desc = '';
                    var price = 0;
                    var voucherPrice = 0;
                    var originalPrice = 0;
                    var shopName = '';
                    var prodName = '';
                    var sales = 0;
                    var ratingStar = 0;

                    var normalizePrice = function (raw) {
                        if (raw === null || raw === undefined || raw === '') return 0;
                        if (typeof raw === 'number') {
                            if (!isFinite(raw) || raw <= 0) return 0;
                            if (raw >= 100000000) return Math.round(raw / 100000);
                            return Math.round(raw);
                        }
                        var s = String(raw).trim();
                        if (!s) return 0;
                        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
                        s = s.replace(/[^\\d.,]/g, '');
                        if (!s) return 0;
                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                        var n = parseInt(s.replace(/[.,]\\d{1,2}$/, '').replace(/[^\\d]/g, ''), 10);
                        if (!isFinite(n) || n <= 0) return 0;
                        if (n >= 100000000) return Math.round(n / 100000);
                        return n;
                    };

                    var parseSales = function (raw) {
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw || '').trim().toLowerCase();
                        var m = s.match(/([\\d.,]+)[ \\t]*([km])?/);
                        if (!m) return 0;
                        var num = parseFloat(m[1].replace(',', '.'));
                        if (!isFinite(num)) return 0;
                        if (m[2] === 'k') num *= 1000;
                        else if (m[2] === 'm') num *= 1000000;
                        return Math.max(0, Math.round(num));
                    };

                    // 1. Đọc từ JSON PDP nếu bắt được (cả product_images, product_attributes & product_price)
                    var cached = window.__aiTypeShopeePdpCache;
                    var itemObj = cached && cached.data && (cached.data.item || cached.data.product);
                    var shopObj = cached && cached.data && cached.data.shop_detailed;
                    var prodImgs = cached && cached.data && cached.data.product_images;
                    var prodAttrs = cached && cached.data && cached.data.product_attributes;
                    var prodPrice = cached && cached.data && cached.data.product_price;
                    if (shopObj && shopObj.name) shopName = String(shopObj.name).trim();
                    if (prodPrice && typeof prodPrice === 'object') {
                        var ppv =
                            normalizePrice(prodPrice.price_after_voucher && (prodPrice.price_after_voucher.single_value || prodPrice.price_after_voucher.range_min) || prodPrice.price_after_voucher) ||
                            normalizePrice(prodPrice.after_voucher_price && (prodPrice.after_voucher_price.single_value || prodPrice.after_voucher_price.range_min) || prodPrice.after_voucher_price) ||
                            normalizePrice(prodPrice.final_price && (prodPrice.final_price.single_value || prodPrice.final_price.range_min) || prodPrice.final_price) ||
                            normalizePrice(prodPrice.discount_price && (prodPrice.discount_price.single_value || prodPrice.discount_price.range_min) || prodPrice.discount_price);
                        if (ppv >= 1000) voucherPrice = ppv;
                        var ppb =
                            normalizePrice(prodPrice.price && prodPrice.price.single_value) ||
                            normalizePrice(prodPrice.price && prodPrice.price.range_min) ||
                            normalizePrice(prodPrice.price);
                        if (ppb >= 1000) price = ppb;
                        var ppo =
                            normalizePrice(prodPrice.price_before_discount && prodPrice.price_before_discount.single_value) ||
                            normalizePrice(prodPrice.price_before_discount && prodPrice.price_before_discount.range_max) ||
                            normalizePrice(prodPrice.price_before_discount);
                        if (ppo > originalPrice) originalPrice = ppo;
                    }
                    if (prodImgs) {
                        if (Array.isArray(prodImgs.images)) prodImgs.images.forEach(pushImg);
                        if (Array.isArray(prodImgs.first_tier_variations)) {
                            prodImgs.first_tier_variations.forEach(function (fv) {
                                if (fv && typeof fv.image === 'string') pushImg(fv.image);
                            });
                        }
                    }
                    if (prodAttrs && Array.isArray(prodAttrs.attrs)) {
                        prodAttrs.attrs.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                    }
                    if (itemObj) {
                        if (itemObj.title || itemObj.name) prodName = String(itemObj.title || itemObj.name).trim();
                        if (!price) price = normalizePrice(itemObj.price_min) || normalizePrice(itemObj.price) || 0;
                        if (!originalPrice) originalPrice = normalizePrice(itemObj.price_max_before_discount) || normalizePrice(itemObj.price_before_discount) || 0;
                        sales = parseSales(itemObj.historical_sold || itemObj.global_sold_count || itemObj.sold || 0);
                        if (itemObj.item_rating && itemObj.item_rating.rating_star) {
                            ratingStar = Number(Number(itemObj.item_rating.rating_star).toFixed(2)) || 0;
                        }
                        if (Array.isArray(itemObj.images)) itemObj.images.forEach(pushImg);
                        if (Array.isArray(itemObj.tier_variations)) {
                            itemObj.tier_variations.forEach(function (tv) {
                                if (tv && Array.isArray(tv.images)) tv.images.forEach(pushImg);
                                if (tv && tv.name && Array.isArray(tv.options) && tv.options.length) {
                                    variations.push({ name: String(tv.name).trim(), options: tv.options.map(String).filter(Boolean) });
                                }
                            });
                        }
                        if (Array.isArray(itemObj.attributes)) {
                            itemObj.attributes.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                        }
                        if (typeof itemObj.description === 'string' && itemObj.description.trim()) {
                            desc = itemObj.description.trim();
                        }
                        if (itemObj.rich_text_description && Array.isArray(itemObj.rich_text_description.paragraph_list)) {
                            var rpLines = [];
                            itemObj.rich_text_description.paragraph_list.forEach(function (p) {
                                if (p && typeof p.text === 'string' && p.text.trim()) rpLines.push(p.text.trim());
                                if (p && typeof p.img_id === 'string' && p.img_id.trim()) pushImg(p.img_id.trim());
                            });
                            var rpJoined = rpLines.join('\\n').trim();
                            if (rpJoined.length > desc.length) desc = rpJoined;
                        }
                    }

                    // 1a. Đọc thêm từ React Fiber state đã nạp sẵn trên trang Shopee (lấy đủ toàn bộ mảng ảnh gallery)
                    try {
                        var walkShopeeState = function (o, d, seen) {
                            if (!o || typeof o !== 'object' || d > 5) return;
                            if (seen.has(o)) return;
                            seen.add(o);
                            if (Array.isArray(o)) {
                                if (o.length <= 40) {
                                    for (var ai = 0; ai < o.length; ai++) {
                                        if (typeof o[ai] === 'string' && /^(?:vn-|sg-|cn-)?[a-zA-Z0-9_-]{18,}$/.test(o[ai])) pushImg(o[ai]);
                                    }
                                }
                                return;
                            }
                            if (Array.isArray(o.images) && o.images.length > 0) o.images.forEach(function (u) { if (typeof u === 'string') pushImg(u); });
                            if (o.product_images && Array.isArray(o.product_images.images)) o.product_images.images.forEach(pushImg);
                            if (o.product_images && Array.isArray(o.product_images.first_tier_variations)) {
                                o.product_images.first_tier_variations.forEach(function (fv) { if (fv && typeof fv.image === 'string') pushImg(fv.image); });
                            }
                            if (Array.isArray(o.tier_variations)) {
                                o.tier_variations.forEach(function (tv) {
                                    if (tv && Array.isArray(tv.images)) tv.images.forEach(pushImg);
                                    if (tv && tv.name && Array.isArray(tv.options) && tv.options.length && !variations.some(function (x) { return x.name === String(tv.name).trim(); })) {
                                        variations.push({ name: String(tv.name).trim(), options: tv.options.map(String).filter(Boolean) });
                                    }
                                });
                            }
                            if (Array.isArray(o.attributes)) o.attributes.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                            if (o.product_attributes && Array.isArray(o.product_attributes.attrs)) {
                                o.product_attributes.attrs.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                            }
                            if (typeof o.description === 'string' && o.description.trim().length > desc.length && o.description.trim().length < 15000) {
                                desc = o.description.trim();
                            }
                            var subKeys = ['item', 'product', 'data', 'pdp', 'productData', 'itemData', 'product_images', 'product_attributes', 'media', 'gallery'];
                            for (var sk = 0; sk < subKeys.length; sk++) {
                                if (o[subKeys[sk]] && typeof o[subKeys[sk]] === 'object') walkShopeeState(o[subKeys[sk]], d + 1, seen);
                            }
                        };
                        var fSeeds = [document.querySelector('h1'), document.querySelector('section img'), document.getElementById('main')].filter(Boolean);
                        var fSeen = typeof WeakSet === 'function' ? new WeakSet() : { has: function () { return false; }, add: function () {} };
                        for (var fsi = 0; fsi < fSeeds.length; fsi++) {
                            var dNode = fSeeds[fsi];
                            var fKey = Object.keys(dNode).find(function (k) { return k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'); });
                            if (!fKey) continue;
                            var fb = dNode[fKey];
                            for (var hop = 0; hop < 18 && fb; hop++) {
                                if (fb.memoizedProps) walkShopeeState(fb.memoizedProps, 0, fSeen);
                                if (fb.memoizedState && fb.memoizedState.memoizedState) walkShopeeState(fb.memoizedState.memoizedState, 0, fSeen);
                                fb = fb.return;
                            }
                        }
                    } catch (_) {}

                    // 1b. Đọc JSON-LD Product schema nếu trang có nhúng
                    try {
                        var ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                        for (var ld = 0; ld < ldScripts.length; ld++) {
                            var ldObj = JSON.parse(ldScripts[ld].textContent || '{}');
                            var ldList = Array.isArray(ldObj) ? ldObj : [ldObj];
                            for (var li = 0; li < ldList.length; li++) {
                                var node = ldList[li];
                                if (!node || typeof node !== 'object') continue;
                                if (Array.isArray(node.image)) node.image.forEach(pushImg);
                                else if (typeof node.image === 'string') pushImg(node.image);
                                if (typeof node.description === 'string' && node.description.trim().length > desc.length) {
                                    desc = node.description.trim();
                                }
                                if (node.brand && (node.brand.name || typeof node.brand === 'string')) {
                                    pushAttr('Thương hiệu', typeof node.brand === 'string' ? node.brand : node.brand.name);
                                }
                            }
                        }
                    } catch (_) {}

                    // 2. Đọc từ DOM thực tế đang hiển thị trên trang sản phẩm Shopee (img + picture source + inline bg)
                    var allImgs = Array.from(document.querySelectorAll('img'));
                    for (var i = 0; i < allImgs.length; i++) {
                        var im = allImgs[i];
                        var rect = im.getBoundingClientRect();
                        if (rect.top > 1300 || rect.top < -950) continue;
                        if ((im.naturalWidth && im.naturalWidth < 60) || (rect.width > 0 && rect.width < 32)) continue;
                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                        if (src && (src.includes('susercontent.com/file/') || src.includes('shopee.vn/file/'))) {
                            pushImg(src);
                        }
                    }
                    var allSources = Array.from(document.querySelectorAll('picture source[srcset]'));
                    for (var si = 0; si < allSources.length; si++) {
                        var srcEl = allSources[si];
                        var pRect = srcEl.parentElement ? srcEl.parentElement.getBoundingClientRect() : null;
                        if (pRect && (pRect.top > 1300 || pRect.top < -950)) continue;
                        var srcset = srcEl.getAttribute('srcset') || '';
                        var matches = srcset.match(/https?:\\/\\/[^\\s,]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^\\s,]+/gi) || [];
                        for (var mi = 0; mi < matches.length; mi++) pushImg(matches[mi]);
                    }
                    var bgEls = Array.from(document.querySelectorAll('[style*="susercontent.com/file/"], [style*="shopee.vn/file/"]'));
                    for (var bi = 0; bi < bgEls.length; bi++) {
                        var bRect = bgEls[bi].getBoundingClientRect();
                        if (bRect.top > 1300 || bRect.top < -950) continue;
                        var bStyle = bgEls[bi].getAttribute('style') || '';
                        var bMatches = bStyle.match(/https?:\\/\\/[^"'()\\s]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^"'()\\s]+/gi) || [];
                        for (var bmi = 0; bmi < bMatches.length; bmi++) pushImg(bMatches[bmi]);
                    }

                    // Đọc giá hiển thị thực tế trên DOM (ưu tiên After Voucher / Sau voucher / giá chữ lớn màu đỏ)
                    var topTxt = String(bodyText || '').slice(0, 4000);
                    var avMatch =
                        topTxt.match(/(?:₫|đ)\\s*([\\d.,]+)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                        topTxt.match(/([\\d.,]+)\\s*(?:₫|đ)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                        topTxt.match(/(?:Buy With Voucher|Mua với voucher)[\\s\\S]{0,35}?(?:(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ))/i);
                    var domVoucherPrice = avMatch ? normalizePrice(avMatch[1] || avMatch[2] || '') : 0;
                    if (domVoucherPrice < 1000) domVoucherPrice = 0;

                    var largePriceCands = [];
                    var strikePriceCands = [];
                    var priceNodes = Array.from(document.querySelectorAll('div, span, p, strong, b, h2, h3, del, s'));
                    for (var pi = 0; pi < priceNodes.length; pi++) {
                        var pel = priceNodes[pi];
                        if (!pel || pel.children.length > 3) continue;
                        var ptxt = String(pel.innerText || '').trim();
                        if (!ptxt || ptxt.length > 60 || !/[₫đ]/i.test(ptxt)) continue;
                        if (/\\d\\s*k\\s*[₫đ]/i.test(ptxt)) continue;
                        if (/off|giảm|free\\s*ship|miễn\\s*phí|hoàn\\s*xu|get up to|tối đa|đơn tối thiểu|voucher\\s*của/i.test(ptxt)) continue;
                        if (pel.closest && pel.closest('header, nav, footer, [class*="recommend" i], [class*="similar" i], [class*="review" i], [class*="comment" i]')) continue;
                        var prect = pel.getBoundingClientRect();
                        if (!prect || prect.width <= 0 || prect.height <= 0 || prect.top < 40 || prect.top > 1100) continue;
                        var pm = ptxt.match(/(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ)/i);
                        if (!pm) continue;
                        var pval = normalizePrice(pm[1] || pm[2] || '');
                        if (pval < 1000) continue;
                        var pstyle = window.getComputedStyle ? window.getComputedStyle(pel) : null;
                        var pfs = pstyle ? parseFloat(pstyle.fontSize || '0') : 0;
                        var pdeco = pstyle ? String(pstyle.textDecorationLine || pstyle.textDecoration || '') : '';
                        var isStrike = pel.tagName === 'DEL' || pel.tagName === 'S' || !!(pel.closest && pel.closest('del, s')) || pdeco.includes('line-through');
                        if (isStrike) strikePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                        else if (pfs >= 20) largePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                    }
                    largePriceCands.sort(function (a, b) { return (b.fs - a.fs) || (a.top - b.top); });
                    strikePriceCands.sort(function (a, b) { return b.val - a.val; });
                    var domDisplayPrice = domVoucherPrice || (largePriceCands.length > 0 ? largePriceCands[0].val : 0);
                    var domOrigPrice = strikePriceCands.length > 0 ? strikePriceCands[0].val : 0;

                    if (domDisplayPrice >= 1000) {
                        if (price > domDisplayPrice && !originalPrice) originalPrice = price;
                        price = domDisplayPrice;
                    } else if (voucherPrice >= 1000 && (!price || voucherPrice < price)) {
                        if (price > voucherPrice && !originalPrice) originalPrice = price;
                        price = voucherPrice;
                    }
                    if (domOrigPrice > price && domOrigPrice > originalPrice) {
                        originalPrice = domOrigPrice;
                    }
                    if (!prodName) {
                        var h1 = document.querySelector('h1');
                        if (h1 && h1.innerText) prodName = String(h1.innerText).trim();
                    }
                    if (!sales) {
                        var sm = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                        if (sm) sales = parseSales(sm[1] || sm[2]);
                    }

                    // Đọc CHI TIẾT SẢN PHẨM & MÔ TẢ SẢN PHẨM từ DOM (Tiếng Việt & Tiếng Anh)
                    var headings = Array.from(document.querySelectorAll('h2, h3, div'));
                    for (var h = 0; h < headings.length; h++) {
                        var el = headings[h];
                        if (el.children.length > 1) continue;
                        var t = (el.innerText || '').trim().toUpperCase();
                        if ((t === 'CHI TIẾT SẢN PHẨM' || t === 'PRODUCT SPECIFICATIONS') && attrs.length === 0) {
                            var sec = el.parentElement;
                            if (sec) {
                                var pairs = Array.from(sec.querySelectorAll('div')).filter(function (d) {
                                    return d.children.length === 2 && d.querySelector('label');
                                });
                                for (var p = 0; p < pairs.length; p++) {
                                    var lbl = pairs[p].querySelector('label');
                                    pushAttr(lbl && lbl.innerText, pairs[p].children[1] && pairs[p].children[1].innerText);
                                }
                            }
                        } else if ((t === 'MÔ TẢ SẢN PHẨM' || t === 'PRODUCT DESCRIPTION') && !desc) {
                            var secD = el.parentElement;
                            if (secD) {
                                var txt = (secD.innerText || '').replace(/^(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*/i, '').trim();
                                if (txt.length > 15) desc = txt;
                            }
                        }
                    }

                    if (!desc && bodyText) {
                        var dIdx = bodyText.search(/(?:^|\\n)(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*(?:\\n|$)/i);
                        if (dIdx >= 0) {
                            var dSub = bodyText.slice(dIdx).replace(/(?:^|\\n)(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*(?:\\n|$)/i, '').trim();
                            var eIdx = dSub.search(/\\n(?:ĐÁNH GIÁ SẢN PHẨM|PRODUCT RATINGS|CÁC SẢN PHẨM KHÁC CỦA SHOP|FROM THE SAME SHOP|CÓ THỂ BẠN CŨNG THÍCH|YOU MAY ALSO LIKE)/i);
                            if (eIdx > 15) dSub = dSub.slice(0, eIdx).trim();
                            if (dSub.length > 15) desc = dSub.slice(0, 8000);
                        }
                    }
                    var shScroll = Number(window.__aiTypeShopeeScrollCount || 0);
                    if (!desc && attrs.length === 0 && shScroll < 2) {
                        window.__aiTypeShopeeScrollCount = shScroll + 1;
                        try { window.scrollBy(0, 850); } catch (_) {}
                    }

                    var hasEnough = images.length >= 2 || price > 0 || attrs.length > 0 || desc.length > 20;
                    return {
                        ready: hasEnough,
                        waitingAuth: false,
                        images: images,
                        price: price,
                        original_price: originalPrice,
                        shop_name: shopName,
                        product_name: prodName,
                        sales: sales,
                        rating_star: ratingStar,
                        attributes: attrs,
                        variations: variations,
                        description: desc
                    };
                } catch (e) {
                    return { ready: false, error: String(e) };
                }
            })();
        `;

        let firstCapturedAt = 0;
        let toastedFirst = false;
        this._webToolsPollTimer = setInterval(async () => {
            if (Date.now() - startedAt > 90000) {
                this.stopWebToolsCapture();
                this._cdr.markForCheck();
                return;
            }
            try {
                const container = document.getElementById('webview-container-div');
                if (!container) return;
                const webviews = Array.from(container.querySelectorAll('webview')) as any[];
                const targetWv = webviews.find((wv) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : wv.getAttribute('src')) || '';
                        return u.includes('shopee.vn/product/') || u.includes('-i.') || (itemId && u.includes(itemId));
                    } catch (_) {
                        return false;
                    }
                });
                if (!targetWv || typeof targetWv.executeJavaScript !== 'function') return;

                const data = await targetWv.executeJavaScript(readScript);
                if (data && data.ready) {
                    const prevImgs = this.productImages.length;
                    const prevAttrs = this.productAttributes.length;
                    const prevDescLen = this.productDescription.length;
                    const prevPrice = this.product?.price || 0;

                    if (Array.isArray(data.images) && data.images.length > 0) {
                        this.mergeProductImages(data.images);
                    }
                    this.applyProductDetails(
                        {
                            price: data.price,
                            original_price: data.original_price,
                            shop_name: data.shop_name,
                            product_name: data.product_name,
                            sales: data.sales,
                            rating_star: data.rating_star,
                            attributes: data.attributes,
                            variations: data.variations,
                            description: data.description,
                        },
                        true,
                    );

                    const priceChanged = (this.product?.price || 0) !== prevPrice;
                    const changed =
                        this.productImages.length > prevImgs ||
                        this.productAttributes.length > prevAttrs ||
                        this.productDescription.length > prevDescLen ||
                        priceChanged;

                    if (changed) {
                        this.productFetchBlocked = false;
                        this.persistProductDetailsToLocalDb({ notifyList: priceChanged });
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }

                    if (!firstCapturedAt) firstCapturedAt = Date.now();
                    const gotComplete = this.productImages.length >= 2 && (this.hasProductDetailContent || (this.product?.price || 0) > 0);
                    const waitedEnough = Date.now() - firstCapturedAt >= 8000;

                    if (gotComplete || waitedEnough) {
                        this.stopWebToolsCapture();
                        if (!toastedFirst || changed) {
                            toastedFirst = true;
                            this._toastr.success(
                                `Đã nạp ${this.productImages.length} ảnh${(this.product?.price || 0) > 0 ? `, giá ${this.formatVnd(this.product.price)}` : ''}${this.productAttributes.length ? `, ${this.productAttributes.length} thông số chi tiết` : ''}${this.productDescription ? ' và mô tả sản phẩm' : ''} từ Shopee.`,
                                'Đã cập nhật sản phẩm',
                            );
                        }
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }, 1800);
    }

    async loadAllProductImages(manual = false): Promise<void> {
        if (this.isLoadingProductImages) return;
        const electron = (window as any).electron;
        if (!electron?.invoke) return;

        const platformLabel = this.isTiktokProduct ? 'TikTok Shop' : 'Shopee';
        this.isLoadingProductImages = true;
        this._cdr.markForCheck();
        try {
            const res = this.isTiktokProduct
                ? await electron.invoke('fetch-tiktok-product-details', {
                      itemId: this.product?.item_id || '',
                      offerId: this.product?._id || this.product?.id || '',
                      productName: this.product?.product_name || '',
                      productLink: this.product?.product_link || '',
                      offerLink: this.product?.offer_link || this.product?.short_link || '',
                      coverImageUrl: this.product?.image_url || '',
                      existingImages: this.productImages,
                  })
                : await electron.invoke('fetch-shopee-product-images', {
                      shopId: this.product?.shop_id || '',
                      itemId: this.product?.item_id || '',
                      offerId: this.product?._id || this.product?.id || '',
                      productName: this.product?.product_name || '',
                      productLink: this.product?.product_link || '',
                      offerLink: this.product?.offer_link || '',
                      coverImageUrl: manual ? '' : (this.product?.image_url || ''),
                      existingImages: manual ? [] : this.productImages,
                      forceFresh: manual,
                  });
            if (res?.success) {
                const beforeCount = this.productImages.length;
                const beforePrice = this.product?.price || 0;
                if (res.localFolderPath) {
                    this.productImagesFolderPath = res.localFolderPath;
                }
                if (Array.isArray(res.localFiles) && res.localFiles.length > 0) {
                    this.registerLocalProductFiles(res.localFiles);
                }
                if (Array.isArray(res.images) && res.images.length > 0) {
                    this.mergeProductImages(res.images);
                }
                this.applyProductDetails(
                    {
                        attributes: res.attributes,
                        variations: res.variations,
                        description: res.description,
                        price: res.price,
                        original_price: res.original_price,
                        shop_name: res.shop_name,
                        sales: res.sales,
                        rating_star: res.rating_star,
                        product_name: res.product_name,
                    },
                    manual,
                );
                if (!this.selectedProductImageUrl && this.productImages.length > 0) {
                    this.selectedProductImageUrl = this.productImages[0];
                }
                const priceChanged = (this.product?.price || 0) !== beforePrice;
                this.productFetchBlocked = !!res.blocked || (this.productImages.length <= 1 && !this.productDescription);
                if (
                    this.productImages.length > 1 ||
                    this.hasProductDetailContent ||
                    priceChanged
                ) {
                    this.persistProductDetailsToLocalDb({ notifyList: priceChanged });
                }
                if (manual) {
                    if (
                        this.productImages.length > beforeCount ||
                        priceChanged ||
                        res.freshFetched === true ||
                        (Number(res.price) > 0 && !res.blocked)
                    ) {
                        this._toastr.success(
                            `Đã tải ${this.productImages.length} hình ảnh${(this.product?.price || 0) > 0 ? `, giá ${this.formatVnd(this.product.price)}` : ''}${this.hasProductDetailContent ? ' cùng chi tiết và mô tả sản phẩm' : ''} từ ${platformLabel}.`,
                        );
                    } else {
                        this._toastr.info(
                            `${platformLabel} yêu cầu mở trực tiếp trang sản phẩm để xem đủ ảnh, giá & chi tiết. Hãy bấm nút "Lấy đủ ảnh & chi tiết từ ${platformLabel}" bên cạnh.`,
                            `Cần mở trang ${platformLabel}`,
                            { timeOut: 6000 },
                        );
                    }
                }
            }
        } catch (_) {
            this.productFetchBlocked = true;
            if (manual) {
                this._toastr.info(
                    `Hãy bấm nút "Lấy đủ ảnh & chi tiết từ ${platformLabel}" để mở trang sản phẩm trên Web Tools và nạp đủ ảnh, giá, chi tiết và mô tả.`,
                );
            }
        } finally {
            this.isLoadingProductImages = false;
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    async onReferenceFilesSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement | null;
        const files = input?.files;
        if (!files || files.length === 0) return;

        const maxFiles = 5;
        const remaining = maxFiles - this.referenceImages.length;
        if (remaining <= 0) {
            this._toastr.warning(`Chỉ hỗ trợ tối đa ${maxFiles} ảnh tham chiếu.`);
            if (input) input.value = '';
            return;
        }

        const picked = Array.from(files).slice(0, remaining);
        if (files.length > remaining) {
            this._toastr.info(`Đã chọn ${remaining} ảnh đầu tiên (tối đa ${maxFiles} ảnh tham chiếu).`);
        }

        for (let i = 0; i < picked.length; i++) {
            const file = picked[i];
            if (!file.type.startsWith('image/')) continue;
            try {
                // Tự nhận diện vai trò thông minh theo tên tệp và định hướng phong cách đang chọn
                const fileName = file.name || '';
                const isLogoName = /(?:^|[^a-z])(logo|brand|icon|badge|emblem)(?:[^a-z]|$)/i.test(fileName);
                const isStyleName = /(?:^|[^a-z])(style|phong.?cach|cartoon|anime|chibi|pixar|3d|hoat.?hinh|hoat.?hoa|clay|art.?ref|style.?ref)(?:[^a-z]|$)/i.test(fileName);
                const hasActor = this.referenceImages.some((r) => r.role === 'actor');
                const hasStyle = this.referenceImages.some((r) => r.role === 'style');
                const defaultRole: AffiliateReferenceRole = isLogoName
                    ? 'logo'
                    : isStyleName || (this.visualStyle === 'custom_style' && !hasStyle)
                      ? 'style'
                      : !hasActor
                        ? 'actor'
                        : this.visualStyle !== 'realistic' && !hasStyle
                          ? 'style'
                          : 'background';
                const compressed = await this._livestreamService.readAndCompressImageFile(file, defaultRole);
                this.referenceImages = [...this.referenceImages, compressed];
                this._cdr.markForCheck();
            } catch (err: any) {
                this._toastr.error(`Không thể đọc ảnh "${file.name}": ${err?.message || 'Lỗi không xác định'}`);
            }
        }

        if (input) input.value = '';
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    async onStyleReferenceFilesSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement | null;
        const files = input?.files;
        if (!files || files.length === 0) return;

        const maxFiles = 5;
        const remaining = maxFiles - this.referenceImages.length;
        if (remaining <= 0) {
            this._toastr.warning(`Chỉ hỗ trợ tối đa ${maxFiles} ảnh tham chiếu.`);
            if (input) input.value = '';
            return;
        }

        const picked = Array.from(files).slice(0, remaining);
        if (files.length > remaining) {
            this._toastr.info(`Đã chọn ${remaining} ảnh đầu tiên (tối đa ${maxFiles} ảnh tham chiếu).`);
        }

        let addedCount = 0;
        for (let i = 0; i < picked.length; i++) {
            const file = picked[i];
            if (!file.type.startsWith('image/')) continue;
            try {
                const compressed = await this._livestreamService.readAndCompressImageFile(file, 'style');
                this.referenceImages = [...this.referenceImages, compressed];
                addedCount += 1;
                this._cdr.markForCheck();
            } catch (err: any) {
                this._toastr.error(`Không thể đọc ảnh mẫu "${file.name}": ${err?.message || 'Lỗi không xác định'}`);
            }
        }

        if (addedCount > 0 && this.visualStyle === 'realistic') {
            this.visualStyle = 'custom_style';
            try {
                localStorage.setItem(this.VISUAL_STYLE_PREF_STORAGE_KEY, this.visualStyle);
            } catch (_) {}
        }

        if (addedCount > 0) {
            this._toastr.success(
                `Đã gắn ${addedCount} ảnh mẫu phong cách. Hệ thống sẽ bắt chước đúng nét vẽ, màu sắc và thẩm mỹ của ảnh này khi dựng kịch bản, ảnh neo và video.`,
                'Đã đính kèm ảnh mẫu phong cách',
            );
            this.scheduleAutoSaveDraft();
        }

        if (input) input.value = '';
        this._cdr.markForCheck();
    }

    removeReferenceImage(index: number): void {
        if (index < 0 || index >= this.referenceImages.length) return;
        this.referenceImages = this.referenceImages.filter((_, idx) => idx !== index);
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    cycleReferenceRole(ref: AffiliateReferenceImage): void {
        const order: AffiliateReferenceRole[] = ['actor', 'style', 'logo', 'background', 'product'];
        const nextIdx = (order.indexOf(ref.role) + 1) % order.length;
        ref.role = order[nextIdx];
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    getReferenceRoleLabel(role: AffiliateReferenceRole): string {
        switch (role) {
            case 'actor':
                return 'Diễn viên';
            case 'style':
                return 'Phong cách';
            case 'logo':
                return 'Logo';
            case 'background':
                return 'Bối cảnh';
            case 'product':
                return 'Sản phẩm';
            default:
                return 'Tham chiếu';
        }
    }

    async downloadBackdropImage(): Promise<void> {
        let src = this.backdropPreviewSrc || this.backdropImageUrl;
        if (!src) return;
        const fileName = this.getBackdropImageFileName();
        const electron = (window as any).electron;

        // Trên Electron: lưu thẳng ảnh khung nền vào đúng thư mục lưu trữ của sản phẩm Affiliate
        // (Documents/ai.type/affiliate/Product Offer/<Tên_SP>_<itemId>/)
        if (electron?.invoke) {
            try {
                let localSourcePath = String(this.backdropLocalPath || '').trim();
                if (!localSourcePath && /^(?:media|file):\/\//i.test(this.backdropImageUrl || '')) {
                    localSourcePath = this.backdropImageUrl;
                }

                let dataUrlPayload = src.startsWith('data:image/') ? src : '';
                const remoteSourceUrl = /^https?:\/\//i.test(this.backdropImageUrl || '')
                    ? this.backdropImageUrl
                    : /^https?:\/\//i.test(src)
                      ? src
                      : '';

                // Trường hợp nguồn chỉ có blob: URL thì chuyển sang data URL để truyền sang tiến trình Electron
                if (!localSourcePath && !dataUrlPayload && !remoteSourceUrl && src.startsWith('blob:')) {
                    try {
                        const resp = await fetch(src);
                        if (resp.ok) {
                            const blob = await resp.blob();
                            dataUrlPayload = await new Promise<string>((resolve, reject) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve(String(reader.result || ''));
                                reader.onerror = reject;
                                reader.readAsDataURL(blob);
                            });
                        }
                    } catch (_) {}
                }

                const saveRes = await electron.invoke('save-shopee-product-backdrop-local', {
                    productName: this.product?.product_name || '',
                    itemId: this.product?.item_id || '',
                    shopId: this.product?.shop_id || '',
                    offerId: this.product?._id || this.product?.id || '',
                    productLink: this.product?.product_link || this.product?.offer_link || '',
                    preferredFolderPath: this.productImagesFolderPath || '',
                    fileName,
                    sourcePath: localSourcePath,
                    dataUrl: dataUrlPayload,
                    sourceUrl: remoteSourceUrl,
                });

                if (saveRes?.success && saveRes.filePath) {
                    if (saveRes.folderPath) {
                        this.productImagesFolderPath = saveRes.folderPath;
                        this._cdr.markForCheck();
                    }
                    this._toastr.success(
                        `Đã lưu "${saveRes.fileName}" vào thư mục sản phẩm: ${saveRes.folderPath}`,
                        'Đã tải ảnh khung nền',
                        { timeOut: 6000 },
                    );
                    electron.invoke('show-item-in-folder', saveRes.filePath).catch(() => {});
                    return;
                }

                if (saveRes?.error) {
                    this._toastr.warning(
                        `Không thể lưu thẳng vào thư mục sản phẩm (${saveRes.error}), chuyển sang tải về mặc định.`,
                        'Tải ảnh khung nền',
                    );
                }
            } catch (err: any) {
                console.warn('[AffiliateLivestream] Lưu ảnh khung nền vào thư mục sản phẩm thất bại:', err);
            }
        }

        // Dự phòng cho trình duyệt web (không chạy trong Electron)
        let blobUrlToRevoke = '';
        try {
            if (!src.startsWith('data:')) {
                const electronAPI = (window as any).electronAPI;
                if ((electron || electronAPI) && this.backdropLocalPath) {
                    const res = electronAPI?.readFileBase64
                        ? await electronAPI.readFileBase64(this.backdropLocalPath)
                        : electron?.readFileBase64
                          ? await electron.readFileBase64(this.backdropLocalPath)
                          : electron?.invoke
                            ? await electron.invoke('read-file-base64', { filePath: this.backdropLocalPath })
                            : null;
                    if (res?.success && res.base64) {
                        const mime = this.backdropLocalPath.toLowerCase().endsWith('.jpg') ? 'image/jpeg' : 'image/png';
                        src = `data:${mime};base64,${res.base64}`;
                    }
                }
                if (!src.startsWith('data:')) {
                    const resp = await fetch(src);
                    if (resp.ok) {
                        const blob = await resp.blob();
                        blobUrlToRevoke = URL.createObjectURL(blob);
                        src = blobUrlToRevoke;
                    }
                }
            }
        } catch (_) {}

        const a = document.createElement('a');
        a.href = src;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        if (blobUrlToRevoke) {
            setTimeout(() => URL.revokeObjectURL(blobUrlToRevoke), 1500);
        }
    }

    private buildDraftObject(): AffiliateLivestreamDraft {
        const offerId = this._livestreamService.getOfferKey(this.product);
        const rawCleanScenes = this.scenes
            .map((sc) => ({
                ...sc,
                imageUrl: this.backdropImageUrl || sc.imageUrl || this.product.image_url || '',
                subtitles: (sc.subtitles || [])
                    .map((sub) => ({
                        ...sub,
                        text: String(sub.text || '').trim(),
                        duration: Math.max(1, Math.min(this.maxSceneDurationSec, Math.round(Number(sub.duration) || 1))),
                    }))
                    .filter((sub) => sub.text.length > 0),
            }))
            .filter((sc) => sc.subtitles.length > 0);

        const cleanScenes = this._livestreamService.enforceMaxSceneDuration(
            rawCleanScenes,
            this.maxSceneDurationSec,
            this.maxSceneDurationSec,
        );

        const visualDir = this.effectiveVisualDirection;

        return {
            uuid: this._livestreamService.getLivestreamUuid(this.product),
            offerId,
            product: this.product,
            videoMode: this.videoMode,
            visualStyle: this.visualStyle,
            brief: (this.brief || '').trim(),
            durationMinutes: Math.max(1, Math.min(180, Math.round(Number(this.durationMinutes) || 10))),
            maxSubtitleSeconds: this.maxSubtitleSeconds || 15,
            style: this.style,
            styleDescription: this.getSelectedStyleDescription(),
            voice: this.voice,
            useTts: this.isTtsActive,
            aspectRatio: this.aspectRatio,
            title:
                (this.scriptTitle || '').trim() ||
                (this.isSilentFashionMode
                    ? visualDir.isStylized
                        ? `Video ${visualDir.labelVi} Không Thoại ${this.durationMinutes} phút - ${this.product.product_name || 'Sản phẩm'}`
                        : `Lookbook Không Thoại ${this.durationMinutes} phút - ${this.product.product_name || 'Thời trang'}`
                    : visualDir.isStylized
                      ? `Video ${visualDir.labelVi} ${this.durationMinutes} phút - ${this.product.product_name || 'Sản phẩm'}`
                      : `Livestream ${this.durationMinutes} phút - ${this.product.product_name || 'Demo'}`),
            hookSummary: (this.hookSummary || '').trim(),
            scenes: cleanScenes,
            productImages: [...this.productImages],
            selectedProductImageUrl: this.selectedProductImageUrl || this.product.image_url || '',
            productAttributes: [...this.productAttributes],
            productVariations: [...this.productVariations],
            productDescription: this.productDescription || '',
            referenceImages: this.referenceImages.map((r) => ({ ...r })),
            backdropCustomPrompt: (this.backdropCustomPrompt || '').trim() || undefined,
            backdropImageUrl: this.backdropImageUrl || undefined,
            backdropLocalPath: this.backdropLocalPath || undefined,
            backdropAspectRatio: this.backdropImageUrl ? this.backdropAspectRatio : undefined,
            flowProjectUrl: this.flowProjectUrl || undefined,
            flowProjectName: this.flowProjectName || undefined,
            generatedBy: this.generatedBy,
            updatedAt: new Date().toISOString(),
        };
    }

    async generateBackdropOnly(): Promise<boolean> {
        if (this.isGeneratingScript || this.isGeneratingBackdrop || this.isPreparingPreview) return false;
        this.isGeneratingBackdrop = true;
        this._flowCancelRequested = false;
        this.backdropStatusText = this.isGoogleFlowEngine
            ? 'Đang kết nối Google Flow trên Web Tools...'
            : '';
        this._cdr.markForCheck();

        try {
            const uuid = this._livestreamService.getLivestreamUuid(this.product);
            const visualDir = this.effectiveVisualDirection;
            const res = await this._livestreamService.generateLivestreamBackdropImage({
                product: this.product,
                selectedProductImageUrl: this.selectedProductImageUrl || this.product.image_url,
                productImages: this.productImages,
                videoMode: this.videoMode,
                visualStyle: this.visualStyle,
                brief: this.brief,
                backdropCustomPrompt: this.backdropCustomPrompt,
                style: this.style,
                styleDescription: this.getSelectedStyleDescription(),
                voice: this.voice,
                aspectRatio: this.aspectRatio,
                referenceImages: this.referenceImages,
                username: this.username,
                uuid,
                scriptTitle: this.scriptTitle,
                mediaEngine: this.mediaEngine,
                flowProjectUrl: this.flowProjectUrl || undefined,
                onStatus: (msg: string) => {
                    this.backdropStatusText = msg;
                    this._cdr.markForCheck();
                    try { this._cdr.detectChanges(); } catch (_) {}
                },
                isCancelled: () => this._flowCancelRequested,
            });

            this.backdropImageUrl = res.imageUrl;
            this.backdropPreviewSrc = res.dataUrl || res.imageUrl;
            this.backdropLocalPath = res.localPath || '';
            this.backdropAspectRatio = this.aspectRatio;
            if (res.flowProjectUrl) this.flowProjectUrl = res.flowProjectUrl;
            if (res.flowProjectName) this.flowProjectName = res.flowProjectName;

            for (const sc of this.scenes) {
                sc.imageUrl = res.imageUrl;
            }

            if (this.scenes.length > 0) {
                await this._livestreamService.saveDraft(this.buildDraftObject());
            }

            this._toastr.success(
                visualDir.isStylized
                    ? `Đã tạo ảnh khung nền ${visualDir.labelVi} chuẩn tỉ lệ ${this.aspectRatio}.`
                    : this.isSilentFashionMode
                      ? `Đã tạo ảnh người mẫu lookbook thời trang chuẩn tỉ lệ ${this.aspectRatio}.`
                      : `Đã tạo ảnh khung nền livestream chuẩn tỉ lệ ${this.aspectRatio} (diễn viên + sản phẩm).`,
                visualDir.isStylized
                    ? `Ảnh ${visualDir.labelVi}`
                    : this.isSilentFashionMode
                      ? 'Ảnh người mẫu Lookbook'
                      : 'Ảnh khung nền Livestream',
            );
            return true;
        } catch (err: any) {
            this._toastr.warning(
                `Chưa tạo được ảnh khung nền: ${err?.message || 'Lỗi không xác định'}. Bạn vẫn có thể kiểm thử bằng ảnh sản phẩm gốc.`,
                this.isSilentFashionMode ? 'Ảnh người mẫu Lookbook' : 'Ảnh khung nền Livestream',
                { timeOut: 7000 },
            );
            return false;
        } finally {
            this.isGeneratingBackdrop = false;
            this.backdropStatusText = '';
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    async generateScript(): Promise<boolean> {
        if (this.isGeneratingScript || this.isGeneratingBackdrop || this.isPreparingPreview) return false;
        this.onDurationInputChange();

        this.isGeneratingScript = true;
        this.generationPhaseText = this.isDemo
            ? 'Đang dùng AI Agent phân tích và mô tả sản phẩm...'
            : 'Đang tạo kịch bản bằng AI...';
        this._cdr.markForCheck();

        try {
            // Ở chế độ Demo: luôn dùng AI Agent phân tích ảnh sản phẩm / thông tin đã tải lên để tạo mô tả sản phẩm trước khi viết kịch bản
            if (this.isDemo) {
                const demoImageUrls = Array.from(
                    new Set(
                        [
                            this.selectedProductImageUrl,
                            ...this.productImages,
                            ...this.referenceImages
                                .filter((r) => r.role === 'product')
                                .map((r) => r.dataUrl),
                        ]
                            .map((u) => String(u || '').trim())
                            .filter(Boolean),
                    ),
                );

                const described = await this._livestreamService.describeDemoProductWithAgent({
                    product: this.product,
                    videoMode: this.videoMode,
                    productImageUrls: demoImageUrls,
                    brief: this.brief,
                    backdropCustomPrompt: this.backdropCustomPrompt,
                });

                if (described) {
                    if (!String(this.product?.product_name || '').trim() && described.productName) {
                        this.product.product_name = described.productName;
                    }
                    if (described.description) {
                        this.productDescription = described.description;
                        this.product.description = described.description;
                    }
                    if (described.attributes.length > 0) {
                        this.productAttributes = [...described.attributes];
                        this.product.attributes = [...described.attributes];
                    }
                    if (described.variations.length > 0) {
                        this.productVariations = [...described.variations];
                        this.product.variations = [...described.variations];
                    }
                    if (this.hasProductDetailContent) {
                        this.showProductDetailPanel = true;
                    }
                    this._cdr.markForCheck();
                    try {
                        this._cdr.detectChanges();
                    } catch (_) {}
                }

                this.generationPhaseText = this.isSilentFashionMode
                    ? 'Đang tạo kịch bản lookbook người mẫu bằng AI...'
                    : 'Đang tạo kịch bản bằng AI...';
                this._cdr.markForCheck();
            }

            const effectiveProduct: ShopeeOfferItem =
                this.isDemo && !String(this.product?.product_name || '').trim()
                    ? {
                          ...this.product,
                          product_name: this.isSilentFashionMode ? 'Trang phục Thời trang Demo' : 'Sản phẩm Livestream Demo',
                      }
                    : this.product;
            const visualDir = this.effectiveVisualDirection;
            const res = await this._livestreamService.generateScript({
                product: effectiveProduct,
                videoMode: this.videoMode,
                visualStyle: this.visualStyle,
                backdropCustomPrompt: this.backdropCustomPrompt,
                referenceImages: this.referenceImages,
                brief: this.brief,
                durationMinutes: this.durationMinutes,
                maxSubtitleSeconds: this.maxSubtitleSeconds,
                style: this.style,
                styleDescription: this.getSelectedStyleDescription(),
                ctaTemplate: this.ctaTemplate,
            });

            this.scriptTitle = res.title;
            this.hookSummary = res.hookSummary;
            this.scenes = res.scenes;
            this.generatedBy = res.generatedBy;

            // Tự động tạo ảnh khung nền đúng tỉ lệ để sẵn sàng làm video tiếp theo
            this.isGeneratingBackdrop = true;
            this.generationPhaseText = visualDir.isStylized
                ? `Đang tạo ảnh ${visualDir.labelVi} (${this.aspectRatio})...`
                : this.isSilentFashionMode
                  ? `Đang tạo ảnh người mẫu lookbook (${this.aspectRatio})...`
                  : `Đang tạo ảnh khung nền livestream (${this.aspectRatio})...`;
            this._cdr.markForCheck();

            let backdropOk = false;
            try {
                const uuid = this._livestreamService.getLivestreamUuid(this.product);
                const bgRes = await this._livestreamService.generateLivestreamBackdropImage({
                    product: this.product,
                    selectedProductImageUrl: this.selectedProductImageUrl || this.product.image_url,
                    productImages: this.productImages,
                    videoMode: this.videoMode,
                    visualStyle: this.visualStyle,
                    brief: this.brief,
                    backdropCustomPrompt: this.backdropCustomPrompt,
                    style: this.style,
                    styleDescription: this.getSelectedStyleDescription(),
                    voice: this.voice,
                    aspectRatio: this.aspectRatio,
                    referenceImages: this.referenceImages,
                    username: this.username,
                    uuid,
                    scriptTitle: this.scriptTitle,
                    mediaEngine: this.mediaEngine,
                    flowProjectUrl: this.flowProjectUrl || undefined,
                    onStatus: (msg: string) => {
                        this.backdropStatusText = msg;
                        this.generationPhaseText = msg;
                        this._cdr.markForCheck();
                        try { this._cdr.detectChanges(); } catch (_) {}
                    },
                    isCancelled: () => this._flowCancelRequested,
                });
                this.backdropImageUrl = bgRes.imageUrl;
                this.backdropPreviewSrc = bgRes.dataUrl || bgRes.imageUrl;
                this.backdropLocalPath = bgRes.localPath || '';
                this.backdropAspectRatio = this.aspectRatio;
                if (bgRes.flowProjectUrl) this.flowProjectUrl = bgRes.flowProjectUrl;
                if (bgRes.flowProjectName) this.flowProjectName = bgRes.flowProjectName;
                for (const sc of this.scenes) {
                    sc.imageUrl = bgRes.imageUrl;
                }
                backdropOk = true;
            } catch (bgErr: any) {
                console.warn('[AffiliateLivestream] Tạo ảnh khung nền thất bại:', bgErr);
                this._toastr.warning(
                    `Đã tạo kịch bản, nhưng chưa tạo được ảnh khung nền (${bgErr?.message || 'kiểm tra cấu hình model tạo ảnh AI'}).`,
                    this.isSilentFashionMode ? 'Ảnh người mẫu Lookbook' : 'Ảnh khung nền Livestream',
                    { timeOut: 7000 },
                );
            } finally {
                this.isGeneratingBackdrop = false;
            }

            await this._livestreamService.saveDraft(this.buildDraftObject());

            if (res.warning) {
                this._toastr.info(res.warning, this.isSilentFashionMode ? 'Kịch bản Lookbook' : 'Kịch bản Livestream', { timeOut: 7000 });
            } else {
                this._toastr.success(
                    `Đã tạo xong kịch bản ${this.scenes.length} phân cảnh (${this.formatMMSS(this.totalScriptSeconds)})${backdropOk ? (this.isSilentFashionMode ? ' và ảnh người mẫu lookbook ' : ' và ảnh khung nền livestream ') + this.aspectRatio : ''}.`,
                    'Tạo kịch bản thành công',
                );
            }
            return true;
        } catch (err: any) {
            this._toastr.error(`Không thể tạo kịch bản: ${err?.message || 'Lỗi không xác định'}`);
            return false;
        } finally {
            this.isGeneratingScript = false;
            this.isGeneratingBackdrop = false;
            this.generationPhaseText = '';
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    private scheduleAutoSaveDraft(delayMs = 500): void {
        if (this._autoSaveTimer) {
            clearTimeout(this._autoSaveTimer);
        }
        this._autoSaveTimer = setTimeout(() => {
            this._autoSaveTimer = null;
            this.flushAutoSaveDraft();
        }, delayMs);
    }

    private flushAutoSaveDraft(): void {
        if (this._autoSaveTimer) {
            clearTimeout(this._autoSaveTimer);
            this._autoSaveTimer = null;
        }
        if (this.scenes.length === 0) return;
        const draft = this.buildDraftObject();
        if (draft.scenes.length === 0) return;
        this._livestreamService.saveDraft(draft).catch(() => {});
    }

    onUseTtsChange(enabled: boolean): void {
        if (enabled && !this.isElectronEnv) {
            this.useTts = false;
            this._toastr.info('Chuyển đổi lời thoại thành giọng đọc TTS chỉ khả dụng trên ứng dụng Electron.');
            this._cdr.markForCheck();
            return;
        }
        this.useTts = !!enabled;
        if (this.useTts && this.voice === 'none') {
            this.voice = this._lastSelectedTtsVoice || 'vi-VN-HoaiMyNeural';
        } else if (!this.useTts && this.voice !== 'none') {
            this._lastSelectedTtsVoice = this.voice;
        }
        try {
            localStorage.setItem(this.TTS_PREF_STORAGE_KEY, String(this.useTts));
        } catch (_) {}
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    onVoiceChange(selectedVoice: AffiliateLivestreamVoice): void {
        this.voice = selectedVoice;
        if (this.isSilentFashionMode) {
            if (selectedVoice !== 'none') {
                this._lastSelectedTtsVoice = selectedVoice;
            }
            this.scheduleAutoSaveDraft();
            this._cdr.markForCheck();
            return;
        }
        if (selectedVoice === 'none') {
            this.useTts = false;
        } else if (this.isElectronEnv) {
            this._lastSelectedTtsVoice = selectedVoice;
            this.useTts = true;
        }
        try {
            localStorage.setItem(this.TTS_PREF_STORAGE_KEY, String(this.useTts));
        } catch (_) {}
        this.scheduleAutoSaveDraft();
        this._cdr.markForCheck();
    }

    skipVoiceSynthesis(): void {
        this._skipTtsRequested = true;
    }

    async startPreviewTest(): Promise<void> {
        if (this.isGeneratingScript || this.isPreparingPreview) return;
        this.pausePlaylistPlayer();

        // Nếu chưa có kịch bản -> tự động tạo kịch bản trước rồi vào ngay màn hình kiểm thử
        if (this.scenes.length === 0) {
            const ok = await this.generateScript();
            if (!ok || this.scenes.length === 0) return;
        }

        const draft = this.buildDraftObject();
        if (draft.scenes.length === 0) {
            this._toastr.warning(
                this.isSilentFashionMode
                    ? 'Kịch bản đang trống, vui lòng nhập ít nhất 1 nhịp chuyển động.'
                    : 'Kịch bản đang trống, vui lòng nhập ít nhất 1 câu thoại.',
            );
            return;
        }

        this.isPreparingPreview = true;
        this._skipTtsRequested = false;
        this.ttsProgressDone = 0;
        const linesNeedingTts = draft.scenes.reduce(
            (acc, s) => acc + (s.videoUrl ? 0 : (s.subtitles || []).filter((sub) => !sub.videoUrl).length),
            0,
        );
        const shouldSynthesizeTts = !this.isSilentFashionMode && this.isTtsActive && linesNeedingTts > 0;
        this.ttsProgressTotal = shouldSynthesizeTts ? linesNeedingTts : 0;
        this.ttsStatusText = shouldSynthesizeTts
            ? 'Đang khởi tạo giọng đọc kiểm thử...'
            : this.isSilentFashionMode
              ? 'Đang chuẩn bị trình phát xem trước Lookbook Thời Trang (không thoại)...'
              : 'Đang chuẩn bị phòng kiểm thử Livestream Studio...';
        this._cdr.markForCheck();

        try {
            if (shouldSynthesizeTts) {
                await this._livestreamService.synthesizeVoicesForScenes(draft.scenes, {
                    voice: this.voice,
                    username: this.username,
                    uuid: draft.uuid,
                    isCancelled: () => this._skipTtsRequested,
                    onProgress: (done, total, text) => {
                        this.ttsProgressDone = done;
                        this.ttsProgressTotal = total;
                        this.ttsStatusText = `Đang tạo giọng đọc câu ${done}/${total}: "${text.slice(0, 50)}${text.length > 50 ? '...' : ''}"`;
                        this._cdr.markForCheck();
                    },
                });
            }

            const uuid = await this._livestreamService.prepareLivestreamStudioSession(draft, {
                username: this.username,
                previewMode: true,
                returnUrl: '/settings?tab=affiliate',
            });

            this._dialogRef.close({
                action: 'preview',
                uuid,
                offerId: draft.offerId,
            });
        } catch (err: any) {
            this._toastr.error(`Lỗi chuẩn bị màn hình kiểm thử: ${err?.message || 'Không xác định'}`);
            this.isPreparingPreview = false;
            this._cdr.markForCheck();
        }
    }

    close(): void {
        if (this.isPreparingPreview) {
            this._skipTtsRequested = true;
        }
        this.flushAutoSaveDraft();
        this._dialogRef.close();
    }
}
