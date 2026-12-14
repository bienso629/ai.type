import { Injectable } from '@angular/core';
import { GenaiService } from 'app/genai.service';
import { getMaxVideoClipDurationSec, supportsMultimodalAudioVideo } from 'app/modelverse.config';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ShopeeOfferItem } from 'app/_services/shopee-offers.service';
import {
    FlowReferenceImageInput,
    GoogleFlowWebToolsService,
} from 'app/_services/google-flow-webtools.service';

export type AffiliateMediaEngine = 'default' | 'google_flow';
export type AffiliateLivestreamStyle = string;
export type AffiliateLivestreamVoice = 'vi-VN-HoaiMyNeural' | 'vi-VN-NamMinhNeural' | 'none';
export type AffiliateLivestreamAspect = '9:16' | '16:9';
export type AffiliateReferenceRole = 'actor' | 'style' | 'logo' | 'background' | 'product';
export type AffiliateVideoMode = 'livestream' | 'fashion_model';
export type AffiliateVisualStyle =
    | 'realistic'
    | 'animation_2d'
    | 'animation_3d'
    | 'anime'
    | 'chibi'
    | 'claymation'
    | 'custom_style';

export interface AffiliateVisualDirection {
    effectiveStyle: AffiliateVisualStyle;
    isStylized: boolean;
    hasStyleRef: boolean;
    labelVi: string;
    shortEnglishLabel: string;
    imageStyleDirective: string;
    imageQualityDirective: string;
    videoStyleDirective: string;
    scriptDirectionVi: string;
}

export interface AffiliateReferenceImage {
    id: string;
    name: string;
    dataUrl: string;
    mimeType: string;
    role: AffiliateReferenceRole;
}

export interface AffiliateLivestreamSubtitle {
    id: string;
    text: string;
    duration: number;
    audioUrl?: string;
    voiceHash?: string;
    videoUrl?: string;
    videoLocalPath?: string;
    videoName?: string;
    heldProductImageUrl?: string;
    heldProductImageIndex?: number;
    heldProductLabel?: string;
}

export interface AffiliateLivestreamScene {
    id: string;
    title: string;
    phase: string;
    actionCue: string;
    durationSec: number;
    imageUrl: string;
    videoUrl?: string;
    videoLocalPath?: string;
    videoName?: string;
    videoDurationSec?: number;
    subtitles: AffiliateLivestreamSubtitle[];
}

export interface AffiliateLivestreamDraft {
    uuid: string;
    offerId: string;
    product: ShopeeOfferItem;
    videoMode?: AffiliateVideoMode;
    visualStyle?: AffiliateVisualStyle;
    brief: string;
    durationMinutes: number;
    maxSubtitleSeconds?: number;
    style: AffiliateLivestreamStyle;
    styleDescription?: string;
    voice: AffiliateLivestreamVoice;
    useTts?: boolean;
    aspectRatio: AffiliateLivestreamAspect;
    title: string;
    hookSummary: string;
    scenes: AffiliateLivestreamScene[];
    productImages?: string[];
    selectedProductImageUrl?: string;
    productAttributes?: Array<{ name: string; value: string }>;
    productVariations?: Array<{ name: string; options: string[] }>;
    productDescription?: string;
    referenceImages?: AffiliateReferenceImage[];
    backdropCustomPrompt?: string;
    backdropImageUrl?: string;
    backdropLocalPath?: string;
    backdropAspectRatio?: AffiliateLivestreamAspect;
    flowProjectUrl?: string;
    flowProjectName?: string;
    generatedBy: 'ai' | 'template';
    updatedAt: string;
}

export interface GenerateBackdropImageParams {
    product: ShopeeOfferItem;
    selectedProductImageUrl?: string;
    productImages?: string[];
    videoMode?: AffiliateVideoMode;
    visualStyle?: AffiliateVisualStyle;
    brief: string;
    backdropCustomPrompt?: string;
    style: string;
    styleDescription?: string;
    voice: AffiliateLivestreamVoice;
    aspectRatio: AffiliateLivestreamAspect;
    referenceImages: AffiliateReferenceImage[];
    username: string;
    uuid: string;
    scriptTitle?: string;
    mediaEngine?: AffiliateMediaEngine;
    flowProjectUrl?: string;
    onStatus?: (message: string) => void;
    isCancelled?: () => boolean;
}

export interface GenerateBackdropImageResult {
    imageUrl: string;
    localPath?: string;
    dataUrl?: string;
    flowProjectUrl?: string;
    flowProjectName?: string;
}

export interface GenerateSceneLipSyncVideoParams {
    scene: AffiliateLivestreamScene;
    sceneIndex: number;
    product: ShopeeOfferItem;
    videoMode?: AffiliateVideoMode;
    visualStyle?: AffiliateVisualStyle;
    backdropCustomPrompt?: string;
    referenceImages?: AffiliateReferenceImage[];
    productImages?: string[];
    productImageFileNames?: Record<string, string>;
    anchorImageUrl: string;
    anchorImageFileName?: string;
    aspectRatio: AffiliateLivestreamAspect;
    style: string;
    styleDescription?: string;
    useTts: boolean;
    voice: AffiliateLivestreamVoice;
    username: string;
    uuid: string;
    mediaEngine?: AffiliateMediaEngine;
    flowProjectUrl?: string;
    onStatus?: (message: string) => void;
    isCancelled?: () => boolean;
}

export interface GenerateSceneLipSyncVideoResult {
    videoUrl: string;
    localPath: string;
    fileName: string;
    durationSec: number;
    modelUsed: string;
    flowProjectUrl?: string;
    flowProjectName?: string;
}

export interface GenerateSingleSubtitleFlowVideoParams {
    scene: AffiliateLivestreamScene;
    sceneIndex: number;
    subtitle: AffiliateLivestreamSubtitle;
    subtitleIndex: number;
    totalSubtitlesInScene?: number;
    product: ShopeeOfferItem;
    videoMode?: AffiliateVideoMode;
    visualStyle?: AffiliateVisualStyle;
    backdropCustomPrompt?: string;
    referenceImages?: AffiliateReferenceImage[];
    anchorImageUrl: string;
    aspectRatio: AffiliateLivestreamAspect;
    style: string;
    voice?: AffiliateLivestreamVoice;
    username: string;
    uuid: string;
    flowProjectUrl?: string;
    onStatus?: (message: string) => void;
    isCancelled?: () => boolean;
}

export interface GenerateSingleSubtitleFlowVideoResult {
    videoUrl: string;
    localPath: string;
    fileName: string;
    durationSec: number;
    modelUsed: string;
    flowProjectUrl?: string;
    flowProjectName?: string;
}

export interface GenerateAffiliateScriptParams {
    product: ShopeeOfferItem;
    videoMode?: AffiliateVideoMode;
    visualStyle?: AffiliateVisualStyle;
    backdropCustomPrompt?: string;
    referenceImages?: AffiliateReferenceImage[];
    brief: string;
    durationMinutes: number;
    maxSubtitleSeconds?: number;
    style: AffiliateLivestreamStyle;
    styleDescription?: string;
    ctaTemplate?: string;
}

export interface GenerateAffiliateScriptResult {
    title: string;
    hookSummary: string;
    scenes: AffiliateLivestreamScene[];
    generatedBy: 'ai' | 'template';
    warning?: string;
}

export interface DescribeDemoProductParams {
    product: ShopeeOfferItem;
    videoMode?: AffiliateVideoMode;
    productImageUrls: string[];
    brief?: string;
    backdropCustomPrompt?: string;
}

export interface DescribeDemoProductResult {
    productName: string;
    description: string;
    attributes: Array<{ name: string; value: string }>;
    variations: Array<{ name: string; options: string[] }>;
}

const LEGACY_STYLE_MAP: Record<string, string> = {
    energetic: 'Năng lượng cao, chốt đơn nhanh, tạo cảm giác khan hiếm và hào hứng',
    expert_review: 'Chuyên gia phân tích chân thật, đi sâu tính năng, so sánh thực tế',
    storytelling: 'Gần gũi, kể chuyện trải nghiệm đời thường, dễ đồng cảm',
    luxury: 'Thanh lịch, tinh tế, nhấn mạnh chất lượng và đẳng cấp sản phẩm',
};

@Injectable({
    providedIn: 'root',
})
export class AffiliateLivestreamService {
    private readonly STORAGE_CLIPS_KEY = 'ai_type_video_ready_data';
    private readonly DRAFT_KEY_PREFIX = 'affiliate_livestream_draft_';

    constructor(
        private _genaiService: GenaiService,
        private _multiAccountService: MultiAccountService,
        private _googleFlowService: GoogleFlowWebToolsService,
    ) {}

    isMitomAiEnabled(): boolean {
        if (this._genaiService.isUModelverseEnabled()) {
            return true;
        }
        // Khi tắt Google Flow, ưu tiên dùng Mì Tôm AI nếu tài khoản đã cấu hình Base URL Mì Tôm AI
        // (kể cả khi công tắc Mì Tôm AI toàn cục trên thanh Header đang tắt)
        const url = String(this._genaiService.umodelverseUrl || '').trim();
        return !!url && !GenaiService.isAnthropicDirectUrl(url);
    }

    openGoogleFlowProject(projectUrl?: string, projectKey?: string, projectName?: string): void {
        const resolvedUrl =
            String(projectUrl || '').trim() ||
            this._googleFlowService.getSavedProjectInfo(projectKey, projectName)?.url ||
            '';
        this._googleFlowService.openProductFlowProject(resolvedUrl || undefined);
    }

    /**
     * Phân giải định hướng hình ảnh/mỹ thuật cho video Affiliate (Người thật, Hoạt hình 2D, 3D, Anime, Chibi, Đất sét hoặc Bắt chước ảnh mẫu).
     * Tự động phát hiện khi người dùng đính kèm ảnh vai trò 'style' hoặc ghi rõ phong cách hoạt hình/hoạt họa trong prompt/mô tả.
     */
    resolveVisualDirection(
        visualStyle?: AffiliateVisualStyle | string | null,
        customPrompt?: string,
        brief?: string,
        referenceImages?: AffiliateReferenceImage[],
    ): AffiliateVisualDirection {
        const refs = Array.isArray(referenceImages) ? referenceImages : [];
        const hasStyleRef = refs.some((r) => r?.role === 'style');
        const normalizedExplicit = String(visualStyle || '').trim().toLowerCase() as AffiliateVisualStyle;
        const validStyles: AffiliateVisualStyle[] = [
            'realistic',
            'animation_2d',
            'animation_3d',
            'anime',
            'chibi',
            'claymation',
            'custom_style',
        ];
        let effectiveStyle: AffiliateVisualStyle = validStyles.includes(normalizedExplicit)
            ? normalizedExplicit
            : 'realistic';

        const combinedHints = `${String(customPrompt || '')} ${String(brief || '')}`.toLowerCase();
        const negatedAnimation =
            /(?:không|đừng|tránh|tuyệt\s+đối\s+không|no|not|without)\s+(?:làm|dựng|vẽ|theo|dùng)?\s*(?:phong\s+cách\s+)?(?:hoạt\s+hình|hoạt\s+họa|cartoon|anime|chibi|3d)/i.test(
                combinedHints,
            );

        if (effectiveStyle === 'realistic' && !negatedAnimation) {
            if (/\b(?:chibi|q-?version)\b/i.test(combinedHints)) {
                effectiveStyle = 'chibi';
            } else if (/(?:claymation|đất\s*sét|stop[\s-]*motion)/i.test(combinedHints)) {
                effectiveStyle = 'claymation';
            } else if (/\b(?:anime|manga|ghibli|manhwa)\b/i.test(combinedHints)) {
                effectiveStyle = 'anime';
            } else if (
                /(?:hoạt\s*hình\s*3d|hoạt\s*họa\s*3d|3d\s*animation|3d\s*cartoon|pixar|disney\s*3d|cgi\s*3d|phong\s*cách\s*3d)/i.test(
                    combinedHints,
                )
            ) {
                effectiveStyle = 'animation_3d';
            } else if (
                /(?:hoạt\s*hình|hoạt\s*họa|cartoon|2d\s*animation|vẽ\s*tay|minh\s*họa|truyện\s*tranh|comic|vector\s*art|illustrated|illustration)/i.test(
                    combinedHints,
                )
            ) {
                effectiveStyle = 'animation_2d';
            } else if (hasStyleRef) {
                effectiveStyle = 'custom_style';
            }
        }

        switch (effectiveStyle) {
            case 'animation_2d':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Hoạt hình 2D / Hoạt họa',
                    shortEnglishLabel: '2D cartoon illustration / 2D animation',
                    imageStyleDirective:
                        '2D hand-drawn / digital cartoon animation illustration style with crisp expressive outlines, vibrant cel-shading or soft painterly 2D fills, appealing cartoon character design and proportions, and a cohesive illustrated 2D animated background.',
                    imageQualityDirective:
                        'High-definition 2D animated feature-film still quality, clean consistent cartoon linework, crisp cel/soft 2D shading, expressive stylized cartoon face and hands, cohesive illustrated palette — STRICTLY NO photorealistic real human skin or live-action DSLR photography',
                    videoStyleDirective:
                        '2D animated cartoon film aesthetic with clean consistent 2D outlines, cel-shaded colors, expressive cartoon character animation, fluid secondary motion on hair and clothing, and zero drift into photorealistic live-action human footage',
                    scriptDirectionVi:
                        'Sản xuất theo phong cách HOẠT HÌNH 2D / HOẠT HỌA (nhân vật hoạt hình 2D sinh động, biểu cảm và cử chỉ giàu tính hoạt họa, bối cảnh vẽ minh họa đồng bộ với sản phẩm Affiliate).',
                };
            case 'animation_3d':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Hoạt hình 3D (Pixar / Disney)',
                    shortEnglishLabel: 'stylized 3D CGI animation (Pixar/Disney feature quality)',
                    imageStyleDirective:
                        'Stylized 3D CGI animated feature-film aesthetic (Pixar / Disney Animation quality) with appealing sculpted 3D character proportions, expressive stylized eyes and facial features, rich stylized subsurface materials and soft fabric shaders, and cinematic 3D animated lighting.',
                    imageQualityDirective:
                        'High-end 3D CGI animated film keyframe quality, appealing stylized 3D sculpted character and hands, soft global illumination, stylized PBR materials matching an animated movie — STRICTLY NO photorealistic real-life human photography',
                    videoStyleDirective:
                        'Feature-quality stylized 3D CGI animation (Pixar/Disney look) with smooth 3D character acting, appealing stylized proportions, rich animated lighting, and zero morphing into live-action real humans',
                    scriptDirectionVi:
                        'Sản xuất theo phong cách HOẠT HÌNH 3D (chất lượng phim hoạt hình Pixar/Disney, nhân vật 3D tạo hình duyên dáng, ánh sáng điện ảnh 3D, cử động mềm mại sinh động giới thiệu sản phẩm Affiliate).',
                };
            case 'anime':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Hoạt hình Anime / Manga Nhật Bản',
                    shortEnglishLabel: 'Japanese theatrical Anime illustration',
                    imageStyleDirective:
                        'High-budget Japanese theatrical Anime art style with crisp fine ink lineart, clean anime cel-shading and rim highlights, luminous expressive anime eyes, stylish anime hair flow, and painterly Makoto Shinkai / studio-grade anime background art.',
                    imageQualityDirective:
                        'Crisp Japanese anime feature-film keyframe quality, clean fine lineart, vibrant anime cel-shading, luminous highlights, cohesive anime character and world rendering — STRICTLY NO photorealistic human skin or live-action photography',
                    videoStyleDirective:
                        'High-budget Japanese anime animation aesthetic with clean anime lineart, cel-shaded lighting, fluid anime hair/cloth motion, and zero conversion into live-action photorealism',
                    scriptDirectionVi:
                        'Sản xuất theo phong cách HOẠT HÌNH ANIME NHẬT BẢN (nét vẽ sắc sảo, ánh sáng rực rỡ kiểu phim điện ảnh anime, biểu cảm và nhịp chuyển động giàu thẩm mỹ anime).',
                };
            case 'chibi':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Hoạt hình Chibi dễ thương',
                    shortEnglishLabel: 'cute stylized Chibi cartoon animation',
                    imageStyleDirective:
                        'Adorable Chibi / Q-version cartoon illustration style with super-deformed cute proportions (expressive big head, sparkling cute eyes, compact tiny body), bold clean cartoon outlines, playful cheerful color palette, and charming illustrated background.',
                    imageQualityDirective:
                        'Adorable polished Chibi animation keyframe quality, bold clean cartoon lines, bright cheerful shading, cute compact Chibi proportions — STRICTLY NO realistic adult human proportions or live-action photography',
                    videoStyleDirective:
                        'Cute bouncy Chibi / Q-version cartoon animation with playful exaggerated adorable expressions, lively cartoon motion, and consistent bold Chibi outlines throughout every frame',
                    scriptDirectionVi:
                        'Sản xuất theo phong cách HOẠT HÌNH CHIBI DỄ THƯƠNG (nhân vật chibi tỷ lệ đáng yêu, biểu cảm nhí nhảnh vui tươi, cử động hoạt hình sinh động thu hút người xem).',
                };
            case 'claymation':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Hoạt hình Đất sét / Stop-Motion',
                    shortEnglishLabel: 'handcrafted 3D claymation / stop-motion animation',
                    imageStyleDirective:
                        'Handcrafted 3D claymation / stop-motion diorama aesthetic (Aardman / Laika studio style) with sculpted soft plasticine clay characters, subtle handmade fingerprint/matte clay texture, charming miniature physical set lighting, and tactile stylized clay props.',
                    imageQualityDirective:
                        'Tactile handcrafted stop-motion claymation still quality, sculpted matte clay character and miniature props, soft studio diorama lighting — STRICTLY NO real-life human photography',
                    videoStyleDirective:
                        'Handcrafted stop-motion claymation aesthetic with tactile sculpted clay surfaces, charming subtle stop-motion motion cadence, miniature diorama lighting, and zero drift into live-action real humans',
                    scriptDirectionVi:
                        'Sản xuất theo phong cách HOẠT HÌNH ĐẤT SÉT / STOP-MOTION 3D (nhân vật và bối cảnh tạo hình đất sét thủ công tỉ mỉ, chuyển động stop-motion độc đáo dễ gây ấn tượng).',
                };
            case 'custom_style':
                return {
                    effectiveStyle,
                    isStylized: true,
                    hasStyleRef,
                    labelVi: 'Bắt chước theo ảnh mẫu phong cách',
                    shortEnglishLabel: 'custom stylized art matching the attached style reference',
                    imageStyleDirective:
                        '100% faithful artistic imitation of the attached Style Reference image(s) and user visual instructions — replicating the exact art medium, linework/brushwork, shading technique, color palette, character stylization, and rendering aesthetic.',
                    imageQualityDirective:
                        'Exact 1:1 artistic medium, linework, shading, palette, and stylization faithfully copied from the attached style reference image(s) and custom prompt — DO NOT default back to generic photorealistic photography',
                    videoStyleDirective:
                        'Exact visual art medium, shading, linework, color palette, and character stylization locked 1:1 to the anchor frame and attached style reference across every frame without reverting to photorealistic live-action',
                    scriptDirectionVi:
                        'Sản xuất bám sát 100% PHONG CÁCH MỸ THUẬT từ ảnh mẫu tham chiếu và mô tả tùy chỉnh của người dùng (giữ đồng nhất tạo hình nhân vật, đường nét và bối cảnh).',
                };
            case 'realistic':
            default:
                return {
                    effectiveStyle: 'realistic',
                    isStylized: false,
                    hasStyleRef,
                    labelVi: 'Người thật / Điện ảnh',
                    shortEnglishLabel: 'photorealistic live-action photography',
                    imageStyleDirective:
                        'Ultra-clean photorealistic 4K commercial photography look with natural skin tones, authentic human proportions, and realistic studio or daylight lighting.',
                    imageQualityDirective:
                        'Photorealistic 4K editorial/studio camera look, natural skin tones, authentic hands and realistic fabric/surface texture',
                    videoStyleDirective:
                        'Clean photorealistic 4K live-action video quality with authentic human motion, natural skin tones, and realistic fabric/material physics',
                    scriptDirectionVi: '',
                };
        }
    }

    getMitomVideoModel(): string {
        return (this._genaiService.umodelverseVideoModel || '').trim() || 'doubao-seedance-2-5-260628-global';
    }

    getOfferKey(product: ShopeeOfferItem): string {
        const raw = product?._id || product?.id || (product?.shop_id && product?.item_id ? `offer_${product.shop_id}_${product.item_id}` : product?.item_id || 'offer');
        return String(raw).replace(/[^a-zA-Z0-9_-]/g, '_');
    }

    getLivestreamUuid(product: ShopeeOfferItem): string {
        return `aff_live_${this.getOfferKey(product)}`;
    }

    hasDraft(product: ShopeeOfferItem): boolean {
        try {
            const existing = this.loadDraft(product);
            return this.isDraftInProgress(existing);
        } catch (_) {
            return false;
        }
    }

    isDraftInProgress(draft: AffiliateLivestreamDraft | null | undefined): boolean {
        if (!draft || typeof draft !== 'object') return false;
        const hasScenes = Array.isArray(draft.scenes) && draft.scenes.length > 0;
        const hasBackdrop = !!String(draft.backdropImageUrl || '').trim();
        const hasBrief = !!String(draft.brief || '').trim();
        const hasVideo =
            hasScenes &&
            draft.scenes.some(
                (sc) =>
                    !!String(sc?.videoUrl || '').trim() ||
                    (Array.isArray(sc?.subtitles) && sc.subtitles.some((sub) => !!String(sub?.videoUrl || '').trim())),
            );
        return hasScenes || hasBackdrop || hasVideo || hasBrief;
    }

    getInProgressDrafts(): AffiliateLivestreamDraft[] {
        try {
            const allDrafts = (this._multiAccountService.getItemsByPrefix(this.DRAFT_KEY_PREFIX) || []) as AffiliateLivestreamDraft[];
            const valid = allDrafts.filter((d) => this.isDraftInProgress(d) && d?.product);
            valid.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());

            // Khử trùng lặp theo item_id hoặc offerId (giữ bản cập nhật mới nhất)
            const seen = new Set<string>();
            const deduped: AffiliateLivestreamDraft[] = [];
            for (const d of valid) {
                const key = String(d.product?.item_id || d.offerId || d.product?._id || d.product?.id || '').trim();
                if (!key || seen.has(key)) continue;
                seen.add(key);
                deduped.push(d);
            }
            return deduped;
        } catch (_) {
            return [];
        }
    }

    loadDraft(product: ShopeeOfferItem): AffiliateLivestreamDraft | null {
        const direct = this.loadDraftByOfferId(this.getOfferKey(product));
        if (direct) return direct;

        // Dự phòng: tìm theo item_id trong trường hợp _id của offer đổi từ offer_<itemId> sang offer_<shopId>_<itemId> sau khi đồng bộ
        const itemId = String(product?.item_id || '').trim();
        if (!itemId) return null;

        const byItemKey = this.loadDraftByOfferId(`offer_${itemId}`);
        if (byItemKey) return byItemKey;

        try {
            const allDrafts = this._multiAccountService.getItemsByPrefix(this.DRAFT_KEY_PREFIX) || [];
            const matched = allDrafts
                .filter(
                    (d: any) =>
                        d &&
                        typeof d === 'object' &&
                        (String(d.product?.item_id || '').trim() === itemId ||
                            String(d.offerId || '').endsWith(`_${itemId}`)),
                )
                .sort((a: any, b: any) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
            if (matched.length > 0) {
                return matched[0] as AffiliateLivestreamDraft;
            }
        } catch (_) {}
        return null;
    }

    loadDraftByOfferId(offerId: string): AffiliateLivestreamDraft | null {
        try {
            if (!offerId) return null;
            const key = `${this.DRAFT_KEY_PREFIX}${offerId}`;
            const data = this._multiAccountService.getItem(key);
            if (data && typeof data === 'object') {
                return data as AffiliateLivestreamDraft;
            }
        } catch (_) {}
        return null;
    }

    async saveDraft(draft: AffiliateLivestreamDraft): Promise<void> {
        const key = `${this.DRAFT_KEY_PREFIX}${draft.offerId}`;
        const updated: AffiliateLivestreamDraft = {
            ...draft,
            updatedAt: new Date().toISOString(),
        };
        await this._multiAccountService.setItem(key, updated);
    }

    async deleteDraft(product: ShopeeOfferItem): Promise<void> {
        if (!product) return;
        try {
            const keysToRemove = new Set<string>();
            const primaryKey = this.getOfferKey(product);
            if (primaryKey) {
                keysToRemove.add(`${this.DRAFT_KEY_PREFIX}${primaryKey}`);
            }
            const rawId = String(product._id || product.id || '').trim();
            if (rawId) {
                keysToRemove.add(`${this.DRAFT_KEY_PREFIX}${rawId}`);
                keysToRemove.add(`${this.DRAFT_KEY_PREFIX}${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
            }
            const itemId = String(product.item_id || '').trim();
            if (itemId) {
                keysToRemove.add(`${this.DRAFT_KEY_PREFIX}offer_${itemId}`);
                const shopId = String(product.shop_id || '').trim();
                if (shopId) {
                    keysToRemove.add(`${this.DRAFT_KEY_PREFIX}offer_${shopId}_${itemId}`);
                }
                const allDrafts = (this._multiAccountService.getItemsByPrefix(this.DRAFT_KEY_PREFIX) || []) as AffiliateLivestreamDraft[];
                for (const d of allDrafts) {
                    if (!d || typeof d !== 'object') continue;
                    const dItemId = String(d.product?.item_id || '').trim();
                    const dOfferId = String(d.offerId || '').trim();
                    if (dItemId === itemId || (dOfferId && dOfferId.endsWith(`_${itemId}`))) {
                        if (dOfferId) keysToRemove.add(`${this.DRAFT_KEY_PREFIX}${dOfferId}`);
                    }
                }
            }
            for (const key of keysToRemove) {
                await this._multiAccountService.removeItem(key);
            }
        } catch (_) {}
    }

    public readonly MAX_SCENE_DURATION_SEC = 30;

    calculateSceneCount(durationMinutes: number): number {
        const mins = Math.max(1, Math.min(180, Number(durationMinutes) || 5));
        const targetSec = mins * 60;
        return Math.max(2, Math.ceil(targetSec / this.MAX_SCENE_DURATION_SEC));
    }

    /**
     * Đảm bảo TUYỆT ĐỐI mọi phân cảnh có tổng thời lượng <= maxSceneSec (mặc định 30s).
     * Nếu 1 cảnh vượt quá 30s, tự động tách các câu thoại tràn sang phân cảnh nối tiếp mà không làm mất lời thoại hay video/audio đã gắn.
     */
    enforceMaxSceneDuration(
        scenes: AffiliateLivestreamScene[],
        maxSceneSec = this.MAX_SCENE_DURATION_SEC,
        maxSubtitleSec = this.MAX_SCENE_DURATION_SEC,
    ): AffiliateLivestreamScene[] {
        const sceneLimit = Math.max(1, Math.round(Number(maxSceneSec) || this.MAX_SCENE_DURATION_SEC));
        const subLimit = Math.max(1, Math.min(sceneLimit, Math.round(Number(maxSubtitleSec) || sceneLimit)));
        const result: AffiliateLivestreamScene[] = [];

        for (let sIdx = 0; sIdx < (scenes || []).length; sIdx++) {
            const sc = scenes[sIdx];
            if (!sc) continue;
            const subs = (sc.subtitles || [])
                .filter((sub) => !!sub)
                .map((sub) => ({
                    ...sub,
                    duration: Math.max(1, Math.min(subLimit, Math.round(Number(sub.duration) || 1))),
                }));
            if (subs.length === 0) continue;

            const hasSceneVideo = !!String(sc.videoUrl || '').trim();
            if (hasSceneVideo && subs.length <= sceneLimit) {
                const rawSum = subs.reduce((acc, item) => acc + item.duration, 0);
                if (rawSum > sceneLimit) {
                    const remaining = sceneLimit - subs.length;
                    const weights = subs.map((item) => Math.max(1, item.duration));
                    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
                    const extras = weights.map((w) => (w / totalWeight) * remaining);
                    const floors = extras.map((e) => Math.floor(e));
                    let leftover = remaining - floors.reduce((a, b) => a + b, 0);
                    const order = extras
                        .map((e, idx) => ({ idx, frac: e - floors[idx] }))
                        .sort((a, b) => b.frac - a.frac);
                    for (let k = 0; k < leftover && k < order.length; k++) {
                        floors[order[k].idx] += 1;
                    }
                    subs.forEach((item, idx) => {
                        item.duration = 1 + floors[idx];
                    });
                }
                const dur = subs.reduce((acc, item) => acc + item.duration, 0);
                const baseTitle = String(sc.title || `Phân cảnh ${result.length + 1}`).replace(/\s*\(Phần\s+\d+\)\s*$/i, '').trim();
                result.push({
                    ...sc,
                    title: baseTitle,
                    durationSec: Math.min(sceneLimit, dur),
                    subtitles: subs,
                });
                continue;
            }

            const chunks: AffiliateLivestreamSubtitle[][] = [];
            let currentChunk: AffiliateLivestreamSubtitle[] = [];
            let currentSum = 0;

            for (const sub of subs) {
                if (currentChunk.length > 0 && currentSum + sub.duration > sceneLimit) {
                    chunks.push(currentChunk);
                    currentChunk = [sub];
                    currentSum = sub.duration;
                } else {
                    currentChunk.push(sub);
                    currentSum += sub.duration;
                }
            }
            if (currentChunk.length > 0) {
                chunks.push(currentChunk);
            }

            chunks.forEach((chunkSubs, cIdx) => {
                const dur = chunkSubs.reduce((acc, item) => acc + item.duration, 0);
                const baseTitle = String(sc.title || `Phân cảnh ${result.length + 1}`).replace(/\s*\(Phần\s+\d+\)\s*$/i, '').trim();
                result.push({
                    ...sc,
                    id: cIdx === 0 ? sc.id : `${sc.id}_p${cIdx + 1}_${Math.random().toString(36).slice(2, 5)}`,
                    title: chunks.length > 1 ? `${baseTitle} (Phần ${cIdx + 1})` : baseTitle,
                    durationSec: Math.min(sceneLimit, dur),
                    videoUrl: cIdx === 0 ? sc.videoUrl : undefined,
                    videoLocalPath: cIdx === 0 ? sc.videoLocalPath : undefined,
                    videoName: cIdx === 0 ? sc.videoName : undefined,
                    videoDurationSec: cIdx === 0 ? sc.videoDurationSec : undefined,
                    subtitles: chunkSubs,
                });
            });
        }

        return result;
    }

    computeTotalDurationSec(scenes: AffiliateLivestreamScene[]): number {
        if (!Array.isArray(scenes)) return 0;
        return scenes.reduce((acc, s) => {
            const subSum = (s.subtitles || []).reduce((t, sub) => t + (Number(sub.duration) || 5), 0);
            return acc + (subSum > 0 ? subSum : (Number(s.durationSec) || 15));
        }, 0);
    }

    formatDurationMMSS(totalSec: number): string {
        const safe = Math.max(0, Math.round(Number(totalSec) || 0));
        const mins = Math.floor(safe / 60);
        const secs = safe % 60;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    private formatPriceVnd(price: number | undefined): string {
        const n = Number(price) || 0;
        if (n <= 0) return 'giá ưu đãi trên giỏ hàng';
        return `${n.toLocaleString('vi-VN')} đồng`;
    }

    public countSpokenVietnameseSyllables(text: string): number {
        const cleaned = String(text || '')
            .replace(/https?:\/\/\S+/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleaned) return 0;

        const tokens = cleaned.split(/\s+/).filter(Boolean);
        let syllables = 0;
        for (const rawToken of tokens) {
            const token = rawToken.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%₫đ]+$/gu, '');
            if (!token) continue;
            // Giá tiền / số viết tắt kiểu 88.900đ, 158k, 44%, DD43 khi đọc thành tiếng dài hơn 1 âm tiết
            if (/^\d{1,3}(?:[.,]\d{3})+(?:đ|₫|d|vnd)?$/i.test(token)) {
                const digits = token.replace(/\D/g, '');
                syllables += digits.length >= 6 ? 7 : digits.length >= 5 ? 6 : 4;
            } else if (/^\d+(?:[.,]\d+)?k$/i.test(token)) {
                const numPart = token.replace(/[^\d]/g, '');
                syllables += numPart.length >= 3 ? 5 : numPart.length === 2 ? 3 : 2;
            } else if (/^\d+(?:[.,]\d+)?%$/.test(token)) {
                syllables += 4;
            } else if (/^[a-zA-Z]{1,4}\d{1,4}$/.test(token)) {
                syllables += Math.min(5, token.length);
            } else if (/^\d+$/.test(token)) {
                syllables += token.length >= 4 ? 4 : token.length >= 2 ? 2 : 1;
            } else {
                syllables += 1;
            }
        }
        return syllables;
    }

    public estimateSpeechDurationSec(text: string, maxSubtitleSeconds = 30): number {
        const maxSec = Math.max(1, Math.min(30, Math.round(Number(maxSubtitleSeconds) || 30)));
        const minSec = maxSec <= 1 ? 1 : Math.min(2, maxSec);
        const rawText = String(text || '').trim();
        if (!rawText) return minSec;
        const syllables = this.countSpokenVietnameseSyllables(rawText);
        if (syllables <= 3) return minSec;
        // Tốc độ đọc livestream tiếng Việt tự nhiên (và Veo / Seedance / Edge TTS): ~3.6 âm tiết/giây + ngắt nhịp nhẹ theo dấu câu
        const pauseCount = (rawText.match(/[,;:.!?]/g) || []).length;
        const pauseSec = Math.min(1.2, Math.max(0, pauseCount - 1) * 0.22);
        const raw = Math.round(syllables / 3.6 + pauseSec);
        return Math.max(minSec, Math.min(maxSec, raw));
    }

    private splitTextToFitMaxSeconds(text: string, maxSec: number): string[] {
        const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
        if (!cleaned) return [];
        const maxWords = Math.max(4, Math.floor(maxSec * 3.6));
        const words = cleaned.split(' ');
        if (words.length <= Math.ceil(maxWords * 1.15)) {
            return [cleaned];
        }

        // Tách ưu tiên theo dấu câu trước, sau đó cắt theo cụm từ để mỗi câu thoại vừa vặn thời lượng tối đa
        const clauses = cleaned
            .split(/(?<=[.!?;,])\s+/)
            .map((c) => c.trim())
            .filter(Boolean);
        const chunks: string[] = [];
        let buffer = '';

        const flushBuffer = () => {
            if (buffer.trim()) {
                chunks.push(buffer.trim());
                buffer = '';
            }
        };

        for (const clause of clauses) {
            const cWords = clause.split(/\s+/).filter(Boolean);
            if (cWords.length > maxWords) {
                flushBuffer();
                for (let i = 0; i < cWords.length; i += maxWords) {
                    chunks.push(cWords.slice(i, i + maxWords).join(' '));
                }
                continue;
            }
            const combined = buffer ? `${buffer} ${clause}` : clause;
            if (combined.split(/\s+/).filter(Boolean).length <= maxWords) {
                buffer = combined;
            } else {
                flushBuffer();
                buffer = clause;
            }
        }
        flushBuffer();
        return chunks.length > 0 ? chunks : [cleaned];
    }

    private normalizeScenesToTargetDuration(
        rawScenes: any[],
        product: ShopeeOfferItem,
        durationMinutes: number,
        maxSubtitleSeconds = 15,
        videoMode: AffiliateVideoMode = 'livestream',
    ): AffiliateLivestreamScene[] {
        const isFashionMode = videoMode === 'fashion_model';
        const targetTotalSec = Math.max(60, Math.round((Number(durationMinutes) || 5) * 60));
        const maxSec = Math.max(1, Math.min(30, Math.round(Number(maxSubtitleSeconds) || 15)));
        const minSec = maxSec <= 1 ? 1 : Math.min(3, maxSec);
        const defaultFashionBeatSec = Math.max(minSec, Math.min(maxSec, Math.min(6, maxSec)));
        const fallbackImg = product?.image_url || './assets/images/logo/favicon.svg';

        const cleaned: AffiliateLivestreamScene[] = (rawScenes || [])
            .filter((s) => s && typeof s === 'object')
            .map((s, sIdx) => {
                const rawSubs = Array.isArray(s.subtitles)
                    ? s.subtitles
                    : Array.isArray(s.lines)
                      ? s.lines
                      : Array.isArray(s.scripts)
                        ? s.scripts
                        : typeof s.script === 'string'
                          ? s.script.split(/\n+/).filter(Boolean)
                          : [];

                const subtitles: AffiliateLivestreamSubtitle[] = [];
                rawSubs.forEach((item: any, lIdx: number) => {
                    const text =
                        typeof item === 'string'
                            ? item.trim()
                            : String(item?.text || item?.content || item?.line || '').trim();
                    if (!text) return;
                    const explicitDur = typeof item === 'object' ? Number(item?.duration || item?.durationSec || 0) : 0;
                    if (isFashionMode) {
                        // Chế độ người mẫu thời trang không thoại: giữ nguyên mô tả nhịp chuyển động và thời lượng quay hình ảnh, không tách hay ép theo tốc độ đọc thoại
                        const visualDur =
                            explicitDur >= 1 ? Math.round(explicitDur) : defaultFashionBeatSec;
                        subtitles.push({
                            id: `sub_${sIdx}_${lIdx}_0_${Date.now().toString(36)}`,
                            text,
                            duration: Math.max(minSec, Math.min(maxSec, visualDur)),
                        });
                        return;
                    }
                    const parts = this.splitTextToFitMaxSeconds(text, maxSec);
                    parts.forEach((partText, pIdx) => {
                        const est = this.estimateSpeechDurationSec(partText, maxSec);
                        // Khóa sát duration theo thời gian đọc thực tế (tối đa +/- 1s) để tránh tình trạng câu ngắn nhưng gán 10s gây lặp lời thoại khi tạo video AI
                        let rawDur = est;
                        if (parts.length === 1 && explicitDur >= 1) {
                            const roundedExplicit = Math.round(explicitDur);
                            rawDur = Math.max(Math.max(minSec, est - 1), Math.min(Math.min(maxSec, est + 1), roundedExplicit));
                        }
                        subtitles.push({
                            id: `sub_${sIdx}_${lIdx}_${pIdx}_${Date.now().toString(36)}`,
                            text: partText,
                            duration: Math.max(minSec, Math.min(maxSec, rawDur)),
                        });
                    });
                });

                if (subtitles.length === 0) {
                    const fallbackText = String(s.text || s.summary || s.title || '').trim();
                    if (fallbackText) {
                        if (isFashionMode) {
                            subtitles.push({
                                id: `sub_${sIdx}_0_0_${Date.now().toString(36)}`,
                                text: fallbackText,
                                duration: defaultFashionBeatSec,
                            });
                        } else {
                            const parts = this.splitTextToFitMaxSeconds(fallbackText, maxSec);
                            parts.forEach((partText, pIdx) => {
                                subtitles.push({
                                    id: `sub_${sIdx}_0_${pIdx}_${Date.now().toString(36)}`,
                                    text: partText,
                                    duration: this.estimateSpeechDurationSec(partText, maxSec),
                                });
                            });
                        }
                    }
                }

                const sceneSum = subtitles.reduce((acc, item) => acc + item.duration, 0);
                return {
                    id: `scene_${sIdx}_${Date.now().toString(36)}`,
                    title: String(s.title || s.name || `Phân cảnh ${sIdx + 1}`).trim(),
                    phase: String(s.phase || s.stage || `Phần ${sIdx + 1}`).trim(),
                    actionCue: String(s.actionCue || s.action_cue || s.direction || s.note || '').trim(),
                    durationSec: sceneSum || maxSec,
                    imageUrl: String(s.imageUrl || fallbackImg).trim() || fallbackImg,
                    subtitles,
                };
            })
            .filter((s) => s.subtitles.length > 0);

        if (cleaned.length === 0) {
            return [];
        }

        // Chế độ Livestream: khóa thời lượng từng câu thoại khớp thời gian đọc thực tế. Chế độ Người mẫu thời trang: giữ đúng thời lượng quay hình ảnh.
        for (const sc of cleaned) {
            let scSum = 0;
            for (const sub of sc.subtitles) {
                if (isFashionMode) {
                    sub.duration = Math.max(minSec, Math.min(maxSec, Math.round(Number(sub.duration) || defaultFashionBeatSec)));
                } else {
                    const est = this.estimateSpeechDurationSec(sub.text, maxSec);
                    sub.duration = Math.max(minSec, Math.min(maxSec, Math.min(sub.duration, est + 1)));
                }
                scSum += sub.duration;
            }
            sc.durationSec = scSum;
        }

        // Bắt buộc tách cảnh nếu bất kỳ phân cảnh nào vượt quá 30s
        return this.enforceMaxSceneDuration(cleaned, this.MAX_SCENE_DURATION_SEC, maxSec);
    }

    private extractJsonObject(rawText: string): any | null {
        if (!rawText) return null;
        let cleaned = String(rawText).trim();
        // Bỏ markdown code fences nếu có
        const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
        if (fenceMatch && fenceMatch[1]) {
            cleaned = fenceMatch[1].trim();
        }
        try {
            return JSON.parse(cleaned);
        } catch (_) {}

        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            const sub = cleaned.slice(firstBrace, lastBrace + 1);
            try {
                return JSON.parse(sub);
            } catch (_) {
                // Thử bỏ dấu phẩy thừa trước dấu đóng ngoặc
                try {
                    const relaxed = sub.replace(/,\s*([}\]])/g, '$1');
                    return JSON.parse(relaxed);
                } catch (_2) {}
            }
        }
        return null;
    }

    private buildFallbackScript(params: GenerateAffiliateScriptParams): GenerateAffiliateScriptResult {
        const { product, brief, durationMinutes } = params;
        const videoMode: AffiliateVideoMode = params.videoMode === 'fashion_model' ? 'fashion_model' : 'livestream';
        const isFashionMode = videoMode === 'fashion_model';
        const visualDir = this.resolveVisualDirection(
            params.visualStyle,
            params.backdropCustomPrompt,
            params.brief,
            params.referenceImages,
        );
        const mins = Math.max(1, Math.min(180, Number(durationMinutes) || 5));
        const maxLineSec = Math.max(1, Math.min(30, Math.round(Number(params.maxSubtitleSeconds) || 15)));
        const name = product.product_name || (isFashionMode ? 'Trang phục thời trang' : 'Sản phẩm ưu đãi Shopee');
        const briefText = String(brief || '').trim();
        const subjectLabel = visualDir.isStylized ? `Nhân vật ${visualDir.labelVi.toLowerCase()}` : 'Người mẫu';

        if (isFashionMode) {
            const beatDur = Math.max(3, Math.min(maxLineSec, Math.round(Math.min(maxLineSec, 7))));
            const styleSuffix = visualDir.isStylized ? ` theo đúng phong cách ${visualDir.labelVi}` : '';
            const fashionTemplates = [
                {
                    phase: visualDir.isStylized ? 'Mở khung hình Hoạt hình' : 'Mở khung hình Lookbook',
                    title: visualDir.isStylized
                        ? 'Nhân vật xuất hiện sinh động và khoe sản phẩm'
                        : 'Xuất hiện tự nhiên và bước đi đầu tiên',
                    actionCue: visualDir.isStylized
                        ? `Khung hình toàn thân ${visualDir.labelVi}, màu sắc và nét vẽ đồng nhất ảnh mẫu, máy quay trượt êm khoe trọn tạo hình nhân vật và sản phẩm.`
                        : 'Góc quay toàn thân (full-body), ánh sáng mềm tự nhiên, máy quay giữ nhịp êm ái khoe trọn phom dáng tổng thể.',
                    subtitles: [
                        {
                            text: `${subjectLabel} xuất hiện sinh động trong khung hình${styleSuffix}, đứng thả lỏng khoe trọn phom dáng và vẻ đẹp của ${name}, biểu cảm cuốn hút hoàn toàn không có lời thoại.`,
                            duration: beatDur,
                        },
                        {
                            text: `${subjectLabel} chậm rãi bước tiến tự nhiên vài bước về phía ống kính${styleSuffix}, trang phục và chi tiết sản phẩm chuyển động mềm mại theo nhịp bước đi.`,
                            duration: beatDur,
                        },
                    ],
                },
                {
                    phase: 'Bước đi tự nhiên & Xoay góc 3/4',
                    title: 'Di chuyển mềm mại và lộ phom dáng góc nghiêng',
                    actionCue: visualDir.isStylized
                        ? `Máy quay lia mượt ngang tầm mắt theo chuyển động hoạt hình, làm nổi bật đường nét và màu sắc của sản phẩm${styleSuffix}.`
                        : 'Máy quay trượt nhẹ ngang tầm mắt theo bước đi, làm nổi bật độ rũ và đường nét hai bên trang phục.',
                    subtitles: [
                        {
                            text: `${subjectLabel} di chuyển uyển chuyển qua không gian bối cảnh, dừng lại khẽ xoay góc nghiêng 3/4 để lộ rõ đường nét tinh tế của ${name}.`,
                            duration: beatDur,
                        },
                        {
                            text: briefText
                                ? `${subjectLabel} tạo dáng tự nhiên theo đúng ý tưởng: ${briefText}, ánh mắt tự tin thư thái và giữ im lặng hoàn toàn.`
                                : `${subjectLabel} khẽ chỉnh nhẹ chi tiết sản phẩm một cách duyên dáng, mỉm cười nhẹ không mấp máy môi.`,
                            duration: beatDur,
                        },
                    ],
                },
                {
                    phase: 'Cận chất liệu & Chi tiết thiết kế',
                    title: 'Nổi bật chi tiết, màu sắc và điểm nhấn',
                    actionCue: visualDir.isStylized
                        ? `Góc trung cận (medium shot) giữ trọn phong cách ${visualDir.labelVi}, làm rõ màu sắc, chất liệu và điểm nhấn của sản phẩm.`
                        : 'Góc trung cận (medium shot), lấy nét mượt vào bề mặt chất liệu, chi tiết thiết kế và cách phối đồ thực tế.',
                    subtitles: [
                        {
                            text: `${subjectLabel} bước gần thêm một nhịp, nghiêng nhẹ vai và cử động tay mềm mại giúp thấy rõ chi tiết và kiểu dáng của ${name}.`,
                            duration: beatDur,
                        },
                        {
                            text: `Xoay nhẹ nửa vòng mượt mà khoe phom dáng mặt sau và chuyển động tự nhiên của sản phẩm trong khung hình${styleSuffix}.`,
                            duration: beatDur,
                        },
                    ],
                },
                {
                    phase: 'Tạo dáng tự nhiên',
                    title: 'Chuyển tư thế cuốn hút và nhịp bước phóng khoáng',
                    actionCue: visualDir.isStylized
                        ? `Bố cục khung hình sạch đẹp, chuyển động hoạt hình mượt mà đồng nhất nét vẽ và ánh sáng.`
                        : 'Bố cục editorial sạch sẽ, nhịp chuyển động tự nhiên như thước phim thời trang thực thụ.',
                    subtitles: [
                        {
                            text: `${subjectLabel} đứng thả lỏng tự nhiên, chuyển trọng tâm cơ thể mềm mại đầy tự tin và cuốn hút.`,
                            duration: beatDur,
                        },
                        {
                            text: `${subjectLabel} bước đi chậm rãi sang ngang rồi ngoái nhìn nhẹ về phía ống kính với ánh mắt có thần, không lời thoại.`,
                            duration: beatDur,
                        },
                    ],
                },
                {
                    phase: visualDir.isStylized ? 'Kết khung hình Hoạt hình' : 'Kết khung hình Lookbook',
                    title: 'Bước lùi nhẹ và chốt dáng ấn tượng',
                    actionCue: visualDir.isStylized
                        ? `Máy quay lùi nhẹ mở rộng toàn thân, giữ không gian hoạt họa thoáng đẹp khép lại thước phim êm ái.`
                        : 'Máy quay lùi nhẹ mở rộng toàn thân, giữ không gian thoáng sạch khép lại thước phim lookbook êm ái.',
                    subtitles: [
                        {
                            text: `${subjectLabel} bước thêm một nhịp nhẹ rồi dừng lại ở góc nghiêng đẹp nhất, tôn trọn vẻ nổi bật của ${name}.`,
                            duration: beatDur,
                        },
                        {
                            text: `Giữ dáng đứng tự nhiên, ánh mắt thư thái và nụ cười nhẹ nhàng không thoại khi khung hình khép lại mượt mà.`,
                            duration: beatDur,
                        },
                    ],
                },
            ];

            const desiredCount = Math.min(this.calculateSceneCount(mins), 30);
            const expanded: any[] = [];
            for (let i = 0; i < desiredCount; i++) {
                const base = fashionTemplates[i % fashionTemplates.length];
                const cycle = Math.floor(i / fashionTemplates.length) + 1;
                expanded.push({
                    ...base,
                    title: cycle > 1 ? `${base.title} (Đợt ${cycle})` : base.title,
                    phase: cycle > 1 ? `${base.phase} #${cycle}` : base.phase,
                    subtitles: base.subtitles.map((s) => ({ ...s })),
                });
            }

            const scenes = this.normalizeScenesToTargetDuration(expanded, product, mins, maxLineSec, 'fashion_model');
            return {
                title: visualDir.isStylized
                    ? `Video ${visualDir.labelVi} Không Thoại ${mins} phút - ${name}`
                    : `Lookbook Thời Trang Không Thoại ${mins} phút - ${name}`,
                hookSummary: visualDir.isStylized
                    ? `Thước phim ${visualDir.labelVi} không thoại sinh động, nhân vật thể hiện nổi bật vẻ đẹp và chi tiết của ${name}.`
                    : `Thước phim người mẫu thời trang đi lại tự nhiên không thoại, tập trung thể hiện phom dáng, chất liệu và thần thái của ${name}.`,
                scenes,
                generatedBy: 'template',
            };
        }

        const priceStr = this.formatPriceVnd(product.price);
        const origStr = product.original_price && product.original_price > product.price
            ? this.formatPriceVnd(product.original_price)
            : '';
        const discountPct =
            product.original_price && product.original_price > product.price
                ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
                : 0;
        const shopText = product.shop_name ? `từ gian hàng ${product.shop_name}` : 'chính hãng trên Shopee';
        const soldText = product.sales > 0 ? `đã có hơn ${product.sales.toLocaleString('vi-VN')} lượt bán thực tế` : 'đang được rất nhiều khách săn đón';
        const styleTone = params.style
            ? `theo đúng phong cách "${params.style}"`
            : 'tự nhiên, gần gũi và thuyết phục chốt đơn';

        const templates = [
            {
                phase: 'Mở đầu hút view',
                title: 'Chào khán giả và tung điểm nhấn sản phẩm',
                actionCue: `Giơ sát "${name}" trước camera, mỉm cười chào người xem mới vào phòng live, giữ nhịp nói ${styleTone}.`,
                subtitles: [
                    { text: `Xin chào cả nhà đang có mặt trong phiên livestream hôm nay! Ai vừa vào live nhớ thả tim và ở lại ít phút vì deal hôm nay cực kỳ đáng săn.` },
                    { text: `Trên tay mình ngay lúc này là ${name} ${shopText}, mức giá trong khung live hôm nay chỉ ${priceStr}${discountPct > 0 ? `, tiết kiệm tới ${discountPct}% so với giá gốc ${origStr}` : ''}.` },
                    { text: `Ai đang quan tâm sản phẩm này hãy bình luận số 1 bên dưới để mình ghim ngay vào giỏ hàng góc trái màn hình nhé.` },
                ],
            },
            {
                phase: 'Giới thiệu chi tiết',
                title: 'Bóc tách công dụng và yêu cầu trọng tâm của phiên live',
                actionCue: 'Xoay sản phẩm 360 độ, quay cận chất liệu, tem nhãn và phụ kiện đi kèm.',
                subtitles: [
                    { text: `Đầu tiên mình sẽ đi thẳng vào những điểm ăn tiền nhất của ${name} để mọi người dễ quyết định.` },
                    {
                        text: briefText
                            ? `Trong phiên live ${mins} phút này, mình tập trung chia sẻ kỹ nhất phần: ${briefText}.`
                            : `Thiết kế gọn gàng, hoàn thiện chắc chắn và tối ưu trải nghiệm sử dụng hằng ngày ngay từ lần đầu mở hộp.`,
                    },
                    { text: `Không phải tự nhiên mà mã này ${soldText}. Những khách đã mua đều đánh giá cao sự tiện lợi và mức giá rất dễ tiếp cận.` },
                ],
            },
            {
                phase: 'Demo thực tế & So sánh',
                title: 'Trải nghiệm trực tiếp và nổi bật giá trị đồng tiền',
                actionCue: 'Thực hiện thao tác dùng thử/kiểm tra thực tế trực tiếp trên sóng, chỉ vào màn hình giá.',
                subtitles: [
                    { text: `Mọi người nhìn kỹ chi tiết thực tế trên camera giúp mình nhé, quay trực tiếp không chỉnh sửa để cả nhà thấy đúng chất lượng khi nhận hàng.` },
                    { text: `So với việc mua ngoài với giá cao hơn thì hôm nay chốt trực tiếp qua giỏ hàng live chỉ ${priceStr}, lại có thêm mã miễn phí vận chuyển và voucher sàn áp chồng.` },
                    { text: `Nếu bạn mua cho bản thân hay mua làm quà đều rất hợp lý vì đóng gói chỉnh chu và kiểm tra hàng thoải mái.` },
                ],
            },
            {
                phase: 'Giải đáp thắc mắc Q&A',
                title: 'Xử lý băn khoăn phổ biến của người xem',
                actionCue: 'Đọc bình luận giả lập từ khán giả, giải đáp rõ về bảo hành, đổi trả và cách đặt hàng.',
                subtitles: [
                    { text: `Có bạn hỏi đặt hôm nay bao lâu nhận được hàng và có đảm bảo chính hãng không? Sản phẩm xuất trực tiếp ${shopText}, áp dụng chính sách đồng kiểm và đổi trả minh bạch trên Shopee.` },
                    { text: `Bạn nào còn băn khoăn về phân loại hoặc cách sử dụng cứ bình luận ngay trên màn hình, mình sẽ tư vấn chi tiết từng trường hợp.` },
                    { text: `Mẹo nhỏ cho mọi người là bấm vào giỏ hàng, chọn đúng phân loại cần mua và nhớ tick toàn bộ mã giảm giá freeship trước khi bấm đặt hàng nhé.` },
                ],
            },
            {
                phase: 'Chốt đơn & Kêu gọi hành động',
                title: 'Tạo độ khan hiếm và chốt đơn giỏ hàng Affiliate',
                actionCue: 'Chỉ tay rõ về phía nút Giỏ hàng góc trái màn hình, đếm ngược nhẹ để kích thích chốt đơn.',
                subtitles: [
                    { text: `Số lượng mã ưu đãi trong phiên live ${mins} phút hôm nay có giới hạn, hết giờ là giá sẽ tự động quay về mức ban đầu.` },
                    { text: `Cả nhà bấm ngay vào giỏ hàng góc trái màn hình, chọn ${name} ở mức giá ${priceStr} và hoàn tất đơn ngay bây giờ để giữ ưu đãi nhé.` },
                    { text: `Cảm ơn mọi người đã theo dõi phiên live! Ai đã chốt đơn thành công nhớ bình luận "Đã chốt" để mình cảm ơn trực tiếp trên sóng nhé.` },
                ],
            },
        ];

        const desiredCount = Math.min(this.calculateSceneCount(mins), 30);
        const expanded: any[] = [];
        for (let i = 0; i < desiredCount; i++) {
            const base = templates[i % templates.length];
            const cycle = Math.floor(i / templates.length) + 1;
            expanded.push({
                ...base,
                title: cycle > 1 ? `${base.title} (Đợt ${cycle})` : base.title,
                phase: cycle > 1 ? `${base.phase} #${cycle}` : base.phase,
                subtitles: base.subtitles.map((s) => ({ ...s })),
            });
        }

        const scenes = this.normalizeScenesToTargetDuration(expanded, product, mins, maxLineSec, 'livestream');
        return {
            title: visualDir.isStylized
                ? `Video ${visualDir.labelVi} Livestream ${mins} phút - ${name}`
                : `Kịch bản Livestream ${mins} phút - ${name}`,
            hookSummary: visualDir.isStylized
                ? `Video ${visualDir.labelVi} giới thiệu ${name} với mức giá ${priceStr}, nhân vật hoạt hình tương tác sinh động dẫn dắt chốt đơn qua giỏ hàng Affiliate.`
                : `Tập trung giới thiệu ${name} với mức giá ${priceStr} và dẫn dắt người xem chốt đơn qua giỏ hàng Affiliate.`,
            scenes,
            generatedBy: 'template',
        };
    }

    /**
     * Chế độ Demo: dùng AI Agent (ưu tiên Tầng 1 AI Agent cục bộ -> dự phòng Mì Tôm AI / Gemini Vision)
     * quan sát trực tiếp hình ảnh sản phẩm đã tải lên cùng ghi chú người dùng để tự động đặt tên và mô tả chi tiết sản phẩm.
     */
    async describeDemoProductWithAgent(
        params: DescribeDemoProductParams,
    ): Promise<DescribeDemoProductResult | null> {
        const uniqueUrls = Array.from(
            new Set((params.productImageUrls || []).map((u) => String(u || '').trim()).filter(Boolean)),
        ).slice(0, 6);

        const existingName = String(params.product?.product_name || '').trim();
        const existingPrice = Number(params.product?.price) || 0;
        const briefText = String(params.brief || '').trim();
        const customPromptText = String(params.backdropCustomPrompt || '').trim();

        if (uniqueUrls.length === 0 && !existingName && !briefText && !customPromptText) {
            return null;
        }

        const imageParts: any[] = [];
        for (let i = 0; i < uniqueUrls.length; i++) {
            const resolved = await this.resolveImageUrlToBase64(uniqueUrls[i]);
            if (resolved?.base64) {
                const ext = resolved.mimeType?.includes('png')
                    ? 'png'
                    : resolved.mimeType?.includes('webp')
                      ? 'webp'
                      : 'jpg';
                imageParts.push({
                    inlineData: {
                        data: resolved.base64,
                        mimeType: resolved.mimeType || 'image/jpeg',
                    },
                    fileName: `demo_product_${i + 1}.${ext}`,
                });
            }
        }

        const isFashionMode = params.videoMode === 'fashion_model';
        const contextLines: string[] = [];
        if (existingName) contextLines.push(`- Tên sản phẩm người dùng đã nhập: ${existingName}`);
        if (existingPrice > 0) contextLines.push(`- Giá bán tham khảo: ${existingPrice.toLocaleString('vi-VN')}đ`);
        if (briefText) {
            contextLines.push(
                isFashionMode
                    ? `- Ý tưởng quay người mẫu thời trang: ${briefText}`
                    : `- Mô tả công việc livestream: ${briefText}`,
            );
        }
        if (customPromptText) contextLines.push(`- Custom Prompt khung nền: ${customPromptText}`);
        if (imageParts.length > 0) {
            contextLines.push(`- Số lượng ảnh sản phẩm đính kèm: ${imageParts.length} ảnh (ảnh #1 là ảnh sản phẩm chính).`);
        }

        const prompt = isFashionMode
            ? `Bạn là AI Agent chuyên gia thời trang và phân tích trang phục/phụ kiện để chuẩn bị dữ liệu cho video người mẫu thời trang lookbook không thoại.

${
    imageParts.length > 0
        ? 'Hãy quan sát kỹ toàn bộ các tệp ảnh sản phẩm đính kèm (nếu chạy qua CLI Agent hãy đọc trực tiếp từng tệp ảnh bằng read_file) kết hợp với thông tin người dùng cung cấp bên dưới để nhận diện chính xác trang phục/phụ kiện và viết mô tả thật chi tiết, trung thực với hình ảnh.'
        : 'Hãy dựa vào thông tin người dùng cung cấp bên dưới để hoàn thiện tên gọi và mô tả trang phục/phụ kiện thật chi tiết, rõ ràng, phục vụ xây dựng kịch bản quay lookbook thời trang.'
}

THÔNG TIN ĐẦU VÀO:
${contextLines.join('\n')}

YÊU CẦU ĐẦU RA:
Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (tuyệt đối không thêm văn bản giải thích ngoài JSON) theo cấu trúc sau:
{
  "productName": "Tên trang phục/phụ kiện ngắn gọn, rõ kiểu dáng và điểm nhấn thẩm mỹ (nếu người dùng đã nhập tên rõ ràng thì giữ sát tên đó và làm gọn đẹp)",
  "description": "Đoạn mô tả thời trang đầy đủ bằng tiếng Việt (khoảng 4-6 câu mạch lạc: loại trang phục/phụ kiện, chất liệu/độ rũ bề mặt vải, phom dáng/đường cắt/cổ áo/tay áo nhìn thấy trong ảnh, màu sắc/phiên bản, gợi ý phối đồ và thần thái khi người mẫu bước đi lên hình)",
  "attributes": [
    { "name": "Loại sản phẩm", "value": "..." },
    { "name": "Chất liệu", "value": "..." },
    { "name": "Thiết kế / Phom dáng", "value": "..." },
    { "name": "Màu sắc nổi bật", "value": "..." },
    { "name": "Phong cách thời trang", "value": "..." }
  ],
  "variations": [
    { "name": "Màu sắc / Phiên bản", "options": ["..."] }
  ]
}
Lưu ý: Không bịa đặt chi tiết không có trong ảnh; nếu không thấy nhiều phiên bản màu sắc/kích cỡ thì trả mảng "variations": [].`
            : `Bạn là AI Agent chuyên gia phân tích sản phẩm thương mại điện tử để chuẩn bị dữ liệu cho phiên livestream bán hàng tại Việt Nam.

${
    imageParts.length > 0
        ? 'Hãy quan sát kỹ toàn bộ các tệp ảnh sản phẩm đính kèm (nếu chạy qua CLI Agent hãy đọc trực tiếp từng tệp ảnh bằng read_file) kết hợp với thông tin người dùng cung cấp bên dưới để nhận diện chính xác sản phẩm và viết mô tả sản phẩm thật tự nhiên, chi tiết, trung thực với hình ảnh.'
        : 'Hãy dựa vào thông tin người dùng cung cấp bên dưới để hoàn thiện tên gọi và mô tả sản phẩm thật chi tiết, rõ ràng, phục vụ viết kịch bản livestream.'
}

THÔNG TIN ĐẦU VÀO:
${contextLines.join('\n')}

YÊU CẦU ĐẦU RA:
Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (tuyệt đối không thêm văn bản giải thích ngoài JSON) theo cấu trúc sau:
{
  "productName": "Tên sản phẩm thương mại ngắn gọn, rõ loại sản phẩm và điểm nổi bật (nếu người dùng đã nhập tên rõ ràng thì giữ sát tên đó và làm gọn đẹp)",
  "description": "Đoạn mô tả sản phẩm đầy đủ bằng tiếng Việt (khoảng 4-6 câu mạch lạc: sản phẩm là gì, chất liệu/bề mặt, thiết kế/phom dáng/chi tiết nổi bật nhìn thấy trong ảnh, màu sắc/phiên bản, công dụng thực tế và lý do đáng mua trên sóng live)",
  "attributes": [
    { "name": "Loại sản phẩm", "value": "..." },
    { "name": "Chất liệu", "value": "..." },
    { "name": "Thiết kế / Phom dáng", "value": "..." },
    { "name": "Màu sắc nổi bật", "value": "..." },
    { "name": "Công dụng / Phong cách", "value": "..." }
  ],
  "variations": [
    { "name": "Màu sắc / Phiên bản", "options": ["..."] }
  ]
}
Lưu ý: Không bịa đặt thông số kỹ thuật hay chứng nhận không có căn cứ; nếu không thấy nhiều phiên bản màu sắc/kích cỡ thì trả mảng "variations": [].`;

        try {
            const response: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }, ...imageParts] }],
                config: {
                    systemInstruction:
                        'Bạn là AI Agent chuyên gia phân tích hình ảnh và viết mô tả sản phẩm thương mại điện tử Việt Nam. Hãy đọc kỹ ảnh sản phẩm đính kèm nếu có và luôn trả về DUY NHẤT một đối tượng JSON thuần hợp lệ, không kèm văn bản giải thích ngoài JSON.',
                    responseMimeType: 'application/json',
                    skipTTS: true,
                    disableThinking: true,
                } as any,
            });

            const rawText =
                response?.text ||
                response?.candidates?.[0]?.content?.parts?.[0]?.text ||
                '';
            const parsed = this.extractJsonObject(rawText);
            if (!parsed || typeof parsed !== 'object') {
                return null;
            }

            const productName = String(parsed.productName || parsed.product_name || existingName || '').trim();
            const description = String(parsed.description || '').trim();
            const attributes = Array.isArray(parsed.attributes)
                ? parsed.attributes
                      .filter((a: any) => a && String(a.name || '').trim() && String(a.value || '').trim())
                      .map((a: any) => ({
                          name: String(a.name).trim(),
                          value: String(a.value).trim(),
                      }))
                      .slice(0, 15)
                : [];
            const variations = Array.isArray(parsed.variations)
                ? parsed.variations
                      .filter((v: any) => v && String(v.name || '').trim() && Array.isArray(v.options))
                      .map((v: any) => ({
                          name: String(v.name).trim(),
                          options: v.options.map((o: any) => String(o || '').trim()).filter(Boolean),
                      }))
                      .filter((v: any) => v.options.length > 0)
                      .slice(0, 6)
                : [];

            if (!productName && !description && attributes.length === 0) {
                return null;
            }

            return {
                productName,
                description,
                attributes,
                variations,
            };
        } catch (err) {
            console.warn('[AffiliateLivestream] AI Agent mô tả sản phẩm Demo thất bại:', err);
            return null;
        }
    }

    async generateScript(params: GenerateAffiliateScriptParams): Promise<GenerateAffiliateScriptResult> {
        const videoMode: AffiliateVideoMode = params.videoMode === 'fashion_model' ? 'fashion_model' : 'livestream';
        const isFashionMode = videoMode === 'fashion_model';
        const visualDir = this.resolveVisualDirection(
            params.visualStyle,
            params.backdropCustomPrompt,
            params.brief,
            params.referenceImages,
        );
        const mins = Math.max(1, Math.min(180, Number(params.durationMinutes) || 5));
        const maxSceneSec = this.MAX_SCENE_DURATION_SEC;
        const maxLineSec = Math.max(1, Math.min(30, Math.round(Number(params.maxSubtitleSeconds) || 15)));
        const minLineSec = maxLineSec <= 1 ? 1 : Math.min(3, maxLineSec);
        // Tốc độ đọc livestream tiếng Việt tự nhiên ~3.5 - 3.8 từ/giây -> tính đúng số từ để lời thoại vừa khít thời lượng, không bị thừa giây trống
        const minWordsPerLine = Math.max(3, Math.round(maxLineSec * 2.8));
        const maxWordsPerLine = Math.max(5, Math.round(maxLineSec * 3.8));
        const totalRequiredScenes = this.calculateSceneCount(mins);
        // Giới hạn tối đa 24 phân cảnh độc lập trong 1 lượt gọi AI để tránh bị cắt cụt JSON với phiên live siêu dài (30p-180p)
        const sceneCount = Math.min(totalRequiredScenes, 24);
        const targetSec = mins * 60;
        const targetPerSceneSec = Math.min(maxSceneSec, Math.max(15, Math.round(targetSec / sceneCount)));
        const product = params.product;
        const priceStr = this.formatPriceVnd(product.price);
        const origStr = product.original_price && product.original_price > product.price
            ? this.formatPriceVnd(product.original_price)
            : 'Không có';
        const styleName = String(params.style || '').trim();
        const styleDesc =
            String(params.styleDescription || '').trim() ||
            LEGACY_STYLE_MAP[styleName] ||
            (styleName
                ? isFashionMode
                    ? `Thể hiện đậm nét thần thái và thẩm mỹ thời trang "${styleName}"`
                    : `Thể hiện đậm nét giọng điệu và văn phong "${styleName}"`
                : isFashionMode
                  ? 'Tự nhiên, thanh lịch, bước đi uyển chuyển đời thường như thước phim lookbook thời trang'
                  : 'Tự nhiên, gần gũi, dễ nghe và thuyết phục chốt đơn');
        const maxLinesFitInScene = Math.max(1, Math.floor(maxSceneSec / Math.max(1, maxLineSec)));
        const idealLinesPerScene = Math.max(
            1,
            Math.min(maxLinesFitInScene, Math.round(targetPerSceneSec / Math.max(2, maxLineSec * 0.85))),
        );
        const minLinesPerScene = Math.max(1, idealLinesPerScene - 1);
        const linesPerScene =
            minLinesPerScene === idealLinesPerScene
                ? `${idealLinesPerScene}`
                : `${minLinesPerScene} đến ${idealLinesPerScene}`;
        const sampleLineCount = Math.min(2, maxLinesFitInScene);
        const sampleSceneDur = Math.min(maxSceneSec, maxLineSec * sampleLineCount);

        const attrsText = Array.isArray(product.attributes) && product.attributes.length > 0
            ? product.attributes
                  .slice(0, 15)
                  .map((a) => `  + ${a.name}: ${a.value}`)
                  .join('\n')
            : '';
        const varsText = Array.isArray(product.variations) && product.variations.length > 0
            ? product.variations
                  .map((v) => `  + ${v.name}: ${(v.options || []).join(', ')}`)
                  .join('\n')
            : '';
        const descText = String(product.description || '').trim().slice(0, 1800);
        const customVisualHint = String(params.backdropCustomPrompt || '').trim().slice(0, 400);
        const allUserRefs = Array.isArray(params.referenceImages) ? params.referenceImages : [];
        const styleRefItems = allUserRefs.filter((r) => r?.role === 'style' && r?.dataUrl);
        const actorRefItems = allUserRefs.filter((r) => r?.role === 'actor' && r?.dataUrl);
        const styleRefNames = styleRefItems.map((r) => r.name).filter(Boolean);

        // Đính kèm tối đa 2 ảnh mẫu phong cách (hoặc 1 ảnh nhân vật khi đang ở chế độ hoạt hình) để AI viết kịch bản quan sát đúng thẩm mỹ hình ảnh
        const scriptRefSource =
            styleRefItems.length > 0
                ? styleRefItems.slice(0, 2)
                : visualDir.isStylized
                  ? actorRefItems.slice(0, 1)
                  : [];
        const scriptImageParts: any[] = [];
        for (let i = 0; i < scriptRefSource.length; i++) {
            const refItem = scriptRefSource[i];
            const resolved = await this.resolveImageUrlToBase64(refItem.dataUrl);
            if (resolved?.base64) {
                const ext = resolved.mimeType?.includes('png')
                    ? 'png'
                    : resolved.mimeType?.includes('webp')
                      ? 'webp'
                      : 'jpg';
                scriptImageParts.push({
                    inlineData: {
                        data: resolved.base64,
                        mimeType: resolved.mimeType || refItem.mimeType || 'image/jpeg',
                    },
                    fileName: refItem.name || `style_ref_${i + 1}.${ext}`,
                });
            }
        }

        const visualDirectionBlock = visualDir.isStylized
            ? `\nĐỊNH HƯỚNG THỂ LOẠI & PHONG CÁCH HÌNH ẢNH VIDEO (BẮT BUỘC TUÂN THỦ):
- Thể loại hình ảnh: ${visualDir.labelVi}
- Chỉ đạo mỹ thuật & diễn xuất: ${visualDir.scriptDirectionVi}${
                  customVisualHint ? `\n- Mô tả mỹ thuật/bối cảnh bổ sung từ người dùng: "${customVisualHint}"` : ''
              }${
                  styleRefNames.length > 0
                      ? `\n- Người dùng đã đính kèm ảnh mẫu phong cách (${styleRefNames.join(', ')}) — hãy quan sát trực tiếp ảnh đính kèm để bám sát đúng nét vẽ, chất liệu hoạt hình, tạo hình nhân vật và không khí thẩm mỹ.`
                      : scriptImageParts.length > 0
                        ? `\n- Người dùng đã đính kèm ảnh nhân vật tham chiếu — hãy quan sát trực tiếp tạo hình và phong cách hình ảnh trong ảnh đính kèm để viết kịch bản đồng nhất.`
                        : ''
              }
- Yêu cầu cho tiêu đề, tóm tắt (hookSummary), actionCue và mô tả chuyển động: PHẢI phản ánh đúng tinh thần ${visualDir.labelVi} (nhân vật hoạt hình/tạo hình đồng nhất, cử động giàu biểu cảm hoạt họa, bối cảnh vẽ/dựng 3D tương ứng — KHÔNG mặc định viết như buổi chụp ảnh người thật live-action).\n`
            : customVisualHint
              ? `\nMÔ TẢ BỐI CẢNH / HÌNH ẢNH BỔ SUNG TỪ NGƯỜI DÙNG: "${customVisualHint}"\n`
              : '';

        const prompt = isFashionMode
            ? `Hãy xây dựng kịch bản quay video ${visualDir.isStylized ? `TRÌNH DIỄN SẢN PHẨM PHONG CÁCH ${visualDir.labelVi.toUpperCase()} KHÔNG THOẠI` : 'NGƯỜI MẪU THỜI TRANG KHÔNG THOẠI (Silent Fashion Lookbook / Natural Model Film)'} hoàn chỉnh bằng tiếng Việt, tập trung hoàn toàn vào chuyển động nhân vật tự nhiên, góc xoay, thần thái và vẻ đẹp trang phục/sản phẩm — TUYỆT ĐỐI KHÔNG PHẢI LIVESTREAM BÁN HÀNG VÀ TUYỆT ĐỐI KHÔNG CÓ LỜI THOẠI.

THÔNG TIN TRANG PHỤC / SẢN PHẨM:
- Tên sản phẩm: ${product.product_name}${
                varsText ? `\n- Phân loại / Màu sắc:\n${varsText}` : ''
            }${
                attrsText ? `\n- CHI TIẾT CHẤT LIỆU & PHOM DÁNG:\n${attrsText}` : ''
            }${
                descText ? `\n- MÔ TẢ CHI TIẾT:\n${descText}` : ''
            }
${visualDirectionBlock}
YÊU CẦU Ý TƯỞNG QUAY CỦA NGƯỜI DÙNG:
"${params.brief.trim() || (visualDir.isStylized ? `Nhân vật ${visualDir.labelVi} di chuyển và tạo dáng sinh động giới thiệu sản phẩm, biểu cảm duyên dáng hoàn toàn không có lời thoại.` : 'Người mẫu thời trang đi lại tự nhiên trong bối cảnh đẹp, xoay người nhẹ nhàng khoe trọn phom dáng, độ rũ và chất liệu sản phẩm, thần thái thư thái hoàn toàn không có lời thoại.')}"

THÔNG SỐ VIDEO KHÔNG THOẠI:
- Tổng thời lượng mục tiêu: ${mins} phút (${targetSec} giây)
- GIỚI HẠN THỜI LƯỢNG MỖI PHÂN CẢNH: TỔNG THỜI LƯỢNG CỦA MỖI CẢNH TUYỆT ĐỐI KHÔNG VƯỢT QUÁ ${maxSceneSec} GIÂY (durationSec <= ${maxSceneSec}, tổng trường "duration" của tất cả nhịp chuyển động trong cùng 1 cảnh PHẢI <= ${maxSceneSec} giây).
- GIỚI HẠN THỜI LƯỢNG MỖI NHỊP CHUYỂN ĐỘNG (trong mảng "subtitles"): mỗi nhịp từ ${minLineSec} đến tối đa ${maxLineSec} giây (nên chia đều tự nhiên khoảng ${Math.max(minLineSec, Math.min(maxLineSec, 6))}-${maxLineSec} giây cho mỗi động tác bước đi / xoay dáng / tạo dáng mượt mà).
- Số phân cảnh cần chia: đúng ${sceneCount} phân cảnh nối tiếp liền mạch (mỗi cảnh <= ${maxSceneSec} giây; Mở khung hình toàn thân -> Di chuyển tự nhiên & xoay góc 3/4 -> Cận chi tiết sản phẩm -> Tạo dáng sinh động -> Chốt khung hình ấn tượng).
- Mỗi phân cảnh gồm khoảng ${linesPerScene} nhịp chuyển động hình ảnh sao cho tổng thời lượng cảnh nằm khoảng ${Math.min(maxSceneSec, Math.max(10, targetPerSceneSec - 5))} đến tối đa ${maxSceneSec} giây.
- Phong cách thẩm mỹ: ${styleName || (visualDir.isStylized ? visualDir.labelVi : 'Lookbook tự nhiên, thanh lịch')}
- Yêu cầu thể hiện thẩm mỹ: ${styleDesc}

QUY TẮC BẮT BUỘC:
1. TUYỆT ĐỐI KHÔNG CÓ LỜI THOẠI: Không viết bất kỳ câu chào, lời nói, lời thuyết minh hay câu bán hàng nào (cấm xưng "mình/em - cả nhà", cấm nhắc giá tiền, giỏ hàng, chốt đơn, voucher, bình luận, livestream).
2. Mỗi phần tử trong mảng "subtitles" PHẢI là mô tả trực quan bằng tiếng Việt về CHUYỂN ĐỘNG VÀ TƯ THẾ CỦA ${visualDir.isStylized ? `NHÂN VẬT (${visualDir.labelVi})` : 'NGƯỜI MẪU'} (ví dụ: bước đi tự nhiên, dừng xoay nhẹ 3/4, cầm/giơ nhẹ sản phẩm hoặc chạm nhẹ vạt áo, ánh mắt tự tin, miệng giữ khép tự nhiên hoặc mỉm cười nhẹ không nói chuyện). Không dùng gạch đầu dòng hay ký hiệu markdown.
3. MỌI nhịp trong "subtitles" PHẢI có trường "duration" nằm trong khoảng từ ${minLineSec} đến tối đa ${maxLineSec} giây, VÀ TỔNG "duration" trong 1 phân cảnh TUYỆT ĐỐI KHÔNG VƯỢT QUÁ ${maxSceneSec} giây.
4. Mỗi phân cảnh có trường "actionCue" mô tả ngắn gọn bối cảnh, ánh sáng${visualDir.isStylized ? `, phong cách ${visualDir.labelVi}` : ''} và chuyển động máy quay.
5. Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm giải thích ngoài JSON) theo cấu trúc sau:
{
  "title": "${visualDir.isStylized ? `Tiêu đề ngắn gọn cho video ${visualDir.labelVi} không thoại` : 'Tiêu đề ngắn gọn cho video lookbook thời trang không thoại'}",
  "hookSummary": "Tóm tắt 1 câu ý tưởng thị giác và thần thái nhân vật",
  "scenes": [
    {
      "phase": "Tên giai đoạn hình ảnh (VD: Mở khung hình)",
      "title": "Tiêu đề phân cảnh",
      "actionCue": "Hướng dẫn góc máy, ánh sáng và chuyển động camera",
      "durationSec": ${sampleSceneDur},
      "subtitles": [
        { "text": "Mô tả chuyển động & tư thế nhịp 1 (không thoại)...", "duration": ${Math.min(maxLineSec, sampleSceneDur)} }${sampleLineCount >= 2 ? `,\n        { "text": "Mô tả chuyển động & tư thế nhịp 2 (không thoại)...", "duration": ${Math.min(maxLineSec, Math.max(1, sampleSceneDur - maxLineSec))} }` : ''}
      ]
    }
  ]
}`
            : `Hãy xây dựng kịch bản ${visualDir.isStylized ? `video ${visualDir.labelVi} bán hàng tiếp thị liên kết (Shopee Affiliate)` : 'livestream bán hàng tiếp thị liên kết (Shopee Affiliate)'} hoàn chỉnh bằng tiếng Việt tự nhiên, dễ đọc thành tiếng trực tiếp.

THÔNG TIN SẢN PHẨM AFFILIATE:
- Tên sản phẩm: ${product.product_name}
- Gian hàng: ${product.shop_name || 'Shop chính hãng Shopee'}
- Giá bán hiện tại: ${priceStr}
- Giá gốc trước giảm: ${origStr}
- Lượt đã bán: ${product.sales || 0}
- Đánh giá: ${product.rating_star || 0}/5
- Mẫu CTA gợi ý (nếu phù hợp): ${params.ctaTemplate || 'Bấm vào giỏ hàng góc trái màn hình để chốt đơn ngay'}${
            varsText ? `\n- Phân loại hàng trên Shopee:\n${varsText}` : ''
        }${
            attrsText ? `\n- CHI TIẾT SẢN PHẨM THỰC TẾ:\n${attrsText}` : ''
        }${
            descText ? `\n- MÔ TẢ SẢN PHẨM TỪ SHOP:\n${descText}` : ''
        }
${visualDirectionBlock}
YÊU CẦU CÔNG VIỆC CỦA NGƯỜI DÙNG:
"${params.brief.trim() || 'Giới thiệu sản phẩm, nhấn mạnh công dụng nổi bật, tạo độ tin cậy và kêu gọi người xem bấm vào giỏ hàng đặt mua.'}"

THÔNG SỐ VIDEO / PHIÊN LIVESTREAM:
- Tổng thời lượng mục tiêu: ${mins} phút (${targetSec} giây)
- GIỚI HẠN THỜI LƯỢNG MỖI PHÂN CẢNH: TỔNG THỜI LƯỢNG CỦA MỖI CẢNH TUYỆT ĐỐI KHÔNG VƯỢT QUÁ ${maxSceneSec} GIÂY (durationSec <= ${maxSceneSec}, tổng trường "duration" của tất cả các câu thoại trong cùng 1 cảnh PHẢI <= ${maxSceneSec} giây).
- GIỚI HẠN THỜI LƯỢNG MỖI CÂU THOẠI: tối đa KHÔNG VƯỢT QUÁ ${maxLineSec} giây/câu. Tốc độ đọc livestream tiếng Việt tự nhiên khoảng 3.5 - 3.8 từ/giây, vì vậy để tận dụng sát khung ${maxLineSec} giây mà không bị thừa thời gian trống, hãy viết mỗi câu thoại đủ ý khoảng ${minWordsPerLine} đến ${maxWordsPerLine} từ tiếng Việt (có thể gồm 2 vế mạch lạc); nếu một câu ngắn hơn thì PHẢI gán đúng số giây đọc thực tế (~số từ / 3.6), TUYỆT ĐỐI không viết câu ngắn 15-20 từ rồi gán duration ${maxLineSec} giây.
- Số phân cảnh cần chia: đúng ${sceneCount} phân cảnh ngắn gọn, nối tiếp mạch lạc (mỗi cảnh <= ${maxSceneSec} giây; Mở đầu hút view -> Giới thiệu & Công dụng -> Demo/Trải nghiệm/So sánh -> Giải đáp thắc mắc Q&A -> Đẩy ưu đãi & Chốt đơn giỏ hàng; nếu nhiều cảnh thì tổ chức nhiều nhịp demo/tương tác/chốt đơn tự nhiên)
- Mỗi phân cảnh gồm khoảng ${linesPerScene} câu thoại tự nhiên, súc tích sao cho tổng thời lượng cảnh nằm khoảng ${Math.min(maxSceneSec, Math.max(10, targetPerSceneSec - 5))} đến tối đa ${maxSceneSec} giây.
- Phong cách dẫn: ${styleName || 'Mặc định tự nhiên'}
- Yêu cầu thể hiện phong cách: ${styleDesc}

QUY TẮC BẮT BUỘC:
1. Lời thoại phải tự nhiên, thu hút người xem Việt Nam (xưng "mình/em" - "cả nhà/mọi người/anh chị"), KHÔNG dùng gạch đầu dòng hay ký hiệu markdown trong lời thoại, KHÔNG nhắc đến tỷ lệ hoa hồng affiliate với khách xem.
2. MỌI câu thoại trong "subtitles" PHẢI có trường "duration" nằm trong khoảng từ ${minLineSec} đến tối đa ${maxLineSec} giây (TUYỆT ĐỐI không câu nào vượt quá ${maxLineSec} giây), VÀ TỔNG "duration" của các câu thoại trong 1 phân cảnh TUYỆT ĐỐI KHÔNG VƯỢT QUÁ ${maxSceneSec} giây.
3. Mỗi phân cảnh có trường "actionCue" mô tả ngắn gọn hành động của ${visualDir.isStylized ? `nhân vật ${visualDir.labelVi}` : 'người dẫn live'} (giơ sản phẩm, zoom cận cảnh, cử chỉ sinh động, chỉ giỏ hàng...).
4. Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm giải thích ngoài JSON) theo cấu trúc sau:
{
  "title": "${visualDir.isStylized ? `Tiêu đề ngắn gọn cho video ${visualDir.labelVi} giới thiệu sản phẩm` : 'Tiêu đề ngắn gọn cho phiên livestream'}",
  "hookSummary": "Tóm tắt 1 câu chiến lược hình ảnh hút view và chốt đơn",
  "scenes": [
    {
      "phase": "Tên giai đoạn (VD: Mở đầu hút view)",
      "title": "Tiêu đề phân cảnh",
      "actionCue": "Hướng dẫn hành động/góc quay",
      "durationSec": ${sampleSceneDur},
      "subtitles": [
        { "text": "Lời thoại câu 1...", "duration": ${Math.min(maxLineSec, sampleSceneDur)} }${sampleLineCount >= 2 ? `,\n        { "text": "Lời thoại câu 2...", "duration": ${Math.min(maxLineSec, Math.max(1, sampleSceneDur - maxLineSec))} }` : ''}
      ]
    }
  ]
}`;

        try {
            const response: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: prompt }, ...scriptImageParts] }],
                config: {
                    systemInstruction: isFashionMode
                        ? visualDir.isStylized
                            ? `Bạn là đạo diễn phim ${visualDir.labelVi} chuyên thiết kế kịch bản trình diễn sản phẩm không lời thoại giàu thẩm mỹ và cảm xúc. Luôn trả về JSON thuần hợp lệ, không kèm văn bản giải thích ngoài JSON.`
                            : 'Bạn là đạo diễn phim thời trang (Fashion Film / Lookbook Director) chuyên thiết kế kịch bản người mẫu đi lại tự nhiên không có lời thoại. Luôn trả về JSON thuần hợp lệ, không kèm văn bản giải thích ngoài JSON.'
                        : visualDir.isStylized
                          ? `Bạn là đạo diễn kịch bản video ${visualDir.labelVi} bán hàng tiếp thị liên kết hàng đầu Việt Nam. Luôn trả về JSON thuần hợp lệ, không kèm văn bản giải thích ngoài JSON.`
                          : 'Bạn là đạo diễn kịch bản livestream thương mại điện tử hàng đầu Việt Nam. Luôn trả về JSON thuần hợp lệ, không kèm văn bản giải thích ngoài JSON.',
                    responseMimeType: 'application/json',
                    skipTTS: true,
                    disableThinking: true,
                } as any,
            });

            const rawText =
                response?.text ||
                response?.candidates?.[0]?.content?.parts?.[0]?.text ||
                '';

            const parsed = this.extractJsonObject(rawText);
            if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
                const scenes = this.normalizeScenesToTargetDuration(parsed.scenes, product, mins, maxLineSec, videoMode);
                if (scenes.length > 0) {
                    return {
                        title: String(
                            parsed.title ||
                                (isFashionMode
                                    ? visualDir.isStylized
                                        ? `Video ${visualDir.labelVi} Không Thoại ${mins} phút - ${product.product_name}`
                                        : `Lookbook Không Thoại ${mins} phút - ${product.product_name}`
                                    : visualDir.isStylized
                                      ? `Video ${visualDir.labelVi} ${mins} phút - ${product.product_name}`
                                      : `Livestream ${mins} phút - ${product.product_name}`),
                        ).trim(),
                        hookSummary: String(parsed.hookSummary || '').trim(),
                        scenes,
                        generatedBy: 'ai',
                    };
                }
            }

            const fallback = this.buildFallbackScript(params);
            return {
                ...fallback,
                warning: 'AI trả về định dạng chưa chuẩn, hệ thống đã tự động dựng kịch bản mẫu theo đúng sản phẩm và thời lượng để bạn chỉnh sửa hoặc kiểm thử ngay.',
            };
        } catch (err: any) {
            const fallback = this.buildFallbackScript(params);
            return {
                ...fallback,
                warning: `Không kết nối được AI (${err?.message || 'chưa cấu hình khóa AI'}), hệ thống đã dựng sẵn kịch bản chuẩn theo sản phẩm để bạn chỉnh sửa và kiểm thử ngay.`,
            };
        }
    }

    async synthesizeVoicesForScenes(
        scenes: AffiliateLivestreamScene[],
        options: {
            voice: AffiliateLivestreamVoice;
            username: string;
            uuid: string;
            onProgress?: (done: number, total: number, currentText: string) => void;
            isCancelled?: () => boolean;
        },
    ): Promise<{ generatedCount: number; failedCount: number }> {
        if (!options.voice || options.voice === 'none') {
            return { generatedCount: 0, failedCount: 0 };
        }
        const electronApi = (window as any).electron;
        if (!electronApi?.invoke) {
            return { generatedCount: 0, failedCount: 0 };
        }

        const tasks: Array<{ sceneIdx: number; subIdx: number; sub: AffiliateLivestreamSubtitle }> = [];
        scenes.forEach((sc, sceneIdx) => {
            // Nếu phân cảnh đã import video tổng thì dùng âm thanh gốc của video tổng, bỏ qua tạo TTS cho các câu thoại trong cảnh
            if (sc?.videoUrl) return;
            (sc.subtitles || []).forEach((sub, subIdx) => {
                // Tương thích bản nháp cũ: nếu câu thoại đã import file video riêng thì bỏ qua tạo TTS đè lên
                if (sub?.text?.trim() && !sub.videoUrl) {
                    tasks.push({ sceneIdx, subIdx, sub });
                }
            });
        });

        const total = tasks.length;
        let done = 0;
        let generatedCount = 0;
        let failedCount = 0;
        const subPath = `${options.username || 'admin'}/${options.uuid}`;

        for (const task of tasks) {
            if (options.isCancelled?.()) break;
            done += 1;
            options.onProgress?.(done, total, task.sub.text);

            const hash = `${options.voice}::${task.sub.text.trim()}`;
            if (task.sub.audioUrl && task.sub.voiceHash === hash) {
                generatedCount += 1;
                continue;
            }

            try {
                const filename = `s${String(task.sceneIdx + 1).padStart(2, '0')}_l${String(task.subIdx + 1).padStart(2, '0')}_${Date.now().toString(36)}`;
                const res = await electronApi.invoke('tts-generate', {
                    text: task.sub.text.trim(),
                    voice: options.voice,
                    rate: 1.05,
                    pitch: 0,
                    filename,
                    username: subPath,
                });

                if (res && res.success !== false && (res.url || res.filePath)) {
                    const rawPath = String(res.url || res.filePath);
                    task.sub.audioUrl = this.toElectronMediaUrl(rawPath);
                    task.sub.voiceHash = hash;

                    if (electronApi.getMediaDuration) {
                        try {
                            const durRes = await electronApi.getMediaDuration(res.filePath || rawPath);
                            const durNum = typeof durRes === 'number' ? durRes : Number(durRes?.duration || 0);
                            if (durNum > 0.5 && isFinite(durNum)) {
                                task.sub.duration = Math.max(1, Math.min(this.MAX_SCENE_DURATION_SEC, Math.round(durNum)));
                            }
                        } catch (_) {}
                    }
                    generatedCount += 1;
                } else {
                    failedCount += 1;
                }
            } catch (_) {
                failedCount += 1;
            }
        }

        // Cập nhật lại tổng thời lượng và tự tách phân cảnh tại chỗ nếu audio TTS thực tế khiến cảnh vượt quá 30s
        const normalizedScenes = this.enforceMaxSceneDuration(scenes, this.MAX_SCENE_DURATION_SEC, this.MAX_SCENE_DURATION_SEC);
        scenes.splice(0, scenes.length, ...normalizedScenes);

        return { generatedCount, failedCount };
    }

    /**
     * Nén và chuẩn hóa tệp ảnh người dùng đính kèm thành Data URL gọn nhẹ (tối đa 1280px)
     */
    async readAndCompressImageFile(file: File, role: AffiliateReferenceRole = 'actor'): Promise<AffiliateReferenceImage> {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Không đọc được tệp ảnh đính kèm.'));
            reader.readAsDataURL(file);
        });

        let finalDataUrl = rawDataUrl;
        let finalMime = file.type || 'image/jpeg';

        try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('Ảnh không hợp lệ.'));
                el.src = rawDataUrl;
            });

            const maxDim = 2048;
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            const needsResize = w > maxDim || h > maxDim;
            const isOversizedRaw = rawDataUrl.length > 4_800_000;
            if (needsResize || isOversizedRaw) {
                if (needsResize) {
                    const ratio = Math.min(maxDim / w, maxDim / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, w);
                canvas.height = Math.max(1, h);
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    finalDataUrl = canvas.toDataURL('image/jpeg', 0.94);
                    finalMime = 'image/jpeg';
                }
            }
        } catch (_) {
            // Giữ nguyên rawDataUrl nếu canvas không xử lý được
        }

        return {
            id: `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || 'reference.jpg',
            dataUrl: finalDataUrl,
            mimeType: finalMime,
            role,
        };
    }

    toElectronMediaUrl(filePath: string): string {
        const raw = String(filePath || '').trim();
        if (!raw) return '';
        if (
            raw.startsWith('http://') ||
            raw.startsWith('https://') ||
            raw.startsWith('data:') ||
            raw.startsWith('blob:')
        ) {
            return raw;
        }
        let normalized = raw.replace(/\\/g, '/');
        const wasSchemeUrl = /^(media|file):\/+/i.test(normalized);
        if (wasSchemeUrl) {
            normalized = normalized.replace(/^(media|file):\/+/i, '');
            if (/^(smart_find|auto_find)\//i.test(normalized)) {
                return raw;
            }
            try {
                normalized = decodeURIComponent(normalized);
            } catch (_) {}
        }

        const encodeSegments = (p: string): string =>
            p
                .split('/')
                .map((seg) => encodeURIComponent(seg))
                .join('/');

        const winDriveMatch = normalized.match(/^\/?([a-zA-Z]:)\/(.*)$/);
        if (winDriveMatch) {
            return `media:///${winDriveMatch[1]}/${encodeSegments(winDriveMatch[2])}`;
        }
        return `media:///${encodeSegments(normalized.replace(/^\/+/, ''))}`;
    }

    private async resolveImageUrlToBase64(url: string): Promise<{ base64: string; mimeType: string } | null> {
        if (!url) return null;

        if (url.startsWith('data:image/')) {
            const match = url.match(/^data:(image\/[^;]+);base64,(.+)$/);
            if (match) {
                return { mimeType: match[1], base64: match[2] };
            }
            return null;
        }

        const electron = (window as any).electron;
        const electronAPI = (window as any).electronAPI;
        if (
            (electron || electronAPI) &&
            (url.startsWith('file://') || url.startsWith('media://') || url.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(url))
        ) {
            try {
                let cleanPath = url.replace(/^(file|media):\/+/i, '');
                try {
                    cleanPath = decodeURIComponent(cleanPath);
                } catch (_) {}
                if (!/^[a-zA-Z]:[\\/]/.test(cleanPath) && !cleanPath.startsWith('/')) {
                    cleanPath = '/' + cleanPath;
                }
                const res = electronAPI?.readFileBase64
                    ? await electronAPI.readFileBase64(cleanPath)
                    : electron?.readFileBase64
                      ? await electron.readFileBase64(cleanPath)
                      : electron?.invoke
                        ? await electron.invoke('read-file-base64', { filePath: cleanPath })
                        : null;
                if (res?.success && res.base64) {
                    const ext = cleanPath.toLowerCase().endsWith('.png')
                        ? 'image/png'
                        : cleanPath.toLowerCase().endsWith('.webp')
                          ? 'image/webp'
                          : 'image/jpeg';
                    return { base64: res.base64, mimeType: ext };
                }
            } catch (_) {}
        }

        if (/^https?:\/\//i.test(url)) {
            try {
                const resp = await fetch(url);
                if (resp.ok) {
                    const blob = await resp.blob();
                    const dataUrl = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(String(reader.result || ''));
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                    });
                    const m = dataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
                    if (m) {
                        return { mimeType: m[1], base64: m[2] };
                    }
                }
            } catch (_) {}

            // Fallback qua Image + Canvas nếu fetch bị chặn
            try {
                const base64 = await new Promise<string | null>((resolve) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.onload = () => {
                        try {
                            const maxDim = 2048;
                            let w = img.naturalWidth || img.width;
                            let h = img.naturalHeight || img.height;
                            if (w > maxDim || h > maxDim) {
                                const r = Math.min(maxDim / w, maxDim / h);
                                w = Math.round(w * r);
                                h = Math.round(h * r);
                            }
                            const canvas = document.createElement('canvas');
                            canvas.width = Math.max(1, w);
                            canvas.height = Math.max(1, h);
                            const ctx = canvas.getContext('2d');
                            if (!ctx) return resolve(null);
                            ctx.imageSmoothingEnabled = true;
                            ctx.imageSmoothingQuality = 'high';
                            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                            const out = canvas.toDataURL('image/jpeg', 0.95);
                            resolve(out.split(',')[1] || null);
                        } catch (_c) {
                            resolve(null);
                        }
                    };
                    img.onerror = () => resolve(null);
                    img.src = url;
                });
                if (base64) {
                    return { base64, mimeType: 'image/jpeg' };
                }
            } catch (_) {}
        }

        return null;
    }

    private isWearableApparelProduct(productName: string): boolean {
        const normalized = ` ${String(productName || '').toLowerCase()} `;
        return /(?:^|[\s\[\(\-,/])(áo\s+(?:thun|phông|sơ\s*mi|kiểu|khoác|len|nỉ|hoodie|polo|croptop|crop\s*top|ba\s*lỗ|hai\s*dây|2\s*dây|sát\s*nách|tank\s*top|tanktop|yếm|ống|gân|cổ\s*(?:vuông|tròn|tim|lọ)|trễ\s*vai|bẹt\s*vai|babydoll|dài|ngắn|tay|ôm|body|giữ\s*nhiệt|cardigan|blazer|vest|gile|tập|thể\s*thao|chống\s*nắng|nữ|nam)|váy|đầm|chân\s*váy|quần\s+(?:jean|jeans|tây|âu|kaki|short|sooc|đùi|dài|ống|jogger|legging|thể\s*thao|nữ|nam|suông|baggy)|set\s+(?:đồ|bộ|áo|váy)|bộ\s+(?:đồ|mặc\s*nhà|ngủ|thể\s*thao)|đồ\s+(?:bộ|ngủ|tập)|pijama|pyjama|hoodie|cardigan|blazer|jumpsuit|tank\s*top|tanktop|t-shirt|tee\b|dress\b|jacket\b)/i.test(
            normalized,
        );
    }

    /**
     * Tạo ảnh khung nền livestream / lookbook / hoạt hình chuẩn tỉ lệ (9:16 hoặc 16:9) kết hợp:
     * - Định hướng phong cách mỹ thuật (Người thật, Hoạt hình 2D, 3D, Anime, Chibi, Đất sét hoặc Bắt chước 100% ảnh mẫu phong cách)
     * - Diễn viên / Nhân vật (từ ảnh tham chiếu đính kèm nếu có)
     * - Sản phẩm affiliate thật (từ ảnh sản phẩm gốc + ảnh tham chiếu sản phẩm)
     * - Bối cảnh (sao chép bố cục, góc máy, tỉ lệ cơ thể và không gian từ ảnh Bối cảnh nếu người dùng đính kèm)
     */
    async generateLivestreamBackdropImage(
        params: GenerateBackdropImageParams,
    ): Promise<GenerateBackdropImageResult> {
        const isFashionMode = params.videoMode === 'fashion_model';
        const visualDir = this.resolveVisualDirection(
            params.visualStyle,
            params.backdropCustomPrompt,
            params.brief,
            params.referenceImages,
        );
        const requestParts: any[] = [];
        const refDescriptions: string[] = [];
        let refIndex = 0;
        const isWearable = this.isWearableApparelProduct(params.product?.product_name || '');

        // 1. Luôn tự động gắn ảnh sản phẩm Affiliate thật trước + tối đa 3 ảnh góc chụp / cận chi tiết sản phẩm khác để AI dựng chuẩn mọi góc cạnh, bề mặt và chữ in trên sản phẩm
        let productRefIndex: number | null = null;
        const extraProductRefIndices: number[] = [];
        const primaryProductImgUrl = String(params.selectedProductImageUrl || params.product?.image_url || '').trim();
        const attachedProductUrlSet = new Set<string>();
        if (primaryProductImgUrl) {
            const prodImg = await this.resolveImageUrlToBase64(primaryProductImgUrl);
            if (prodImg?.base64) {
                refIndex += 1;
                productRefIndex = refIndex;
                attachedProductUrlSet.add(primaryProductImgUrl);
                requestParts.push({
                    inlineData: {
                        data: prodImg.base64,
                        mimeType: prodImg.mimeType || 'image/jpeg',
                    },
                });
            }
        }
        const candidateExtraProductUrls = Array.from(
            new Set(
                [
                    ...(Array.isArray(params.productImages) ? params.productImages : []),
                    ...(Array.isArray(params.product?.images) ? params.product.images : []),
                ]
                    .map((u) => String(u || '').trim())
                    .filter((u) => u && !attachedProductUrlSet.has(u)),
            ),
        ).slice(0, 3);
        for (const extraUrl of candidateExtraProductUrls) {
            const extraImg = await this.resolveImageUrlToBase64(extraUrl);
            if (!extraImg?.base64) continue;
            refIndex += 1;
            extraProductRefIndices.push(refIndex);
            attachedProductUrlSet.add(extraUrl);
            requestParts.push({
                inlineData: {
                    data: extraImg.base64,
                    mimeType: extraImg.mimeType || 'image/jpeg',
                },
            });
        }

        // 2. Giải mã và đánh số toàn bộ ảnh tham chiếu người dùng đính kèm (Diễn viên / Phong cách / Logo / Bối cảnh / Sản phẩm phụ) trước khi dựng prompt
        const userRefs = Array.isArray(params.referenceImages) ? params.referenceImages : [];
        const resolvedUserRefs: Array<{ refIndex: number; ref: AffiliateReferenceImage }> = [];
        const actorRefIndices: number[] = [];
        const styleRefIndices: number[] = [];
        const bgRefIndices: number[] = [];
        const logoRefIndices: number[] = [];

        for (const ref of userRefs) {
            const resolved = await this.resolveImageUrlToBase64(ref.dataUrl);
            if (!resolved?.base64) continue;
            refIndex += 1;
            requestParts.push({
                inlineData: {
                    data: resolved.base64,
                    mimeType: resolved.mimeType || ref.mimeType || 'image/jpeg',
                },
            });
            resolvedUserRefs.push({ refIndex, ref });
            if (ref.role === 'actor') {
                actorRefIndices.push(refIndex);
            } else if (ref.role === 'style') {
                styleRefIndices.push(refIndex);
            } else if (ref.role === 'logo') {
                logoRefIndices.push(refIndex);
            } else if (ref.role === 'background') {
                bgRefIndices.push(refIndex);
            }
        }

        const hasActorRef = actorRefIndices.length > 0;
        const hasStyleRef = styleRefIndices.length > 0;
        const hasBgRef = bgRefIndices.length > 0;
        const hasLogoRef = logoRefIndices.length > 0;
        const isStylized = visualDir.isStylized || hasStyleRef;

        const formatRefList = (indices: number[], fallback: string): string => {
            if (indices.length === 0) return fallback;
            if (indices.length === 1) return `Reference Image #${indices[0]}`;
            return `Reference Images #${indices.join(', #')}`;
        };

        const productRefLabel = productRefIndex ? `Reference Image #${productRefIndex}` : 'the featured Shopee product';
        const actorRefLabel = formatRefList(actorRefIndices, 'the attached actor reference');
        const styleRefLabel = formatRefList(styleRefIndices, 'the attached style reference');
        const bgRefLabel = formatRefList(bgRefIndices, 'the attached background reference');
        const logoRefLabel = formatRefList(logoRefIndices, 'the attached logo reference');
        const activeStylePhrase = hasStyleRef
            ? `the EXACT visual art style, rendering medium, texture/brushwork, character aesthetic, shading, color palette, and lighting mood of ${styleRefLabel}`
            : visualDir.shortEnglishLabel;

        if (productRefIndex) {
            refDescriptions.push(
                isStylized
                    ? `- Reference Image #${productRefIndex}: THE REAL SHOPEE AFFILIATE PRODUCT ("${params.product.product_name}"). CRITICAL 1:1 PRODUCT IDENTITY & ULTRA-SHARP MICRO-DETAIL INSIDE ANIMATED WORLD: Inspect the MAIN HERO PRODUCT in this image (ignore surrounding Shopee promotional text/badges/size icons) and faithfully preserve its EXACT recognizable hero colorway, exact silhouette/cut/shape, exact corners/edges/bevels/spine/seams, exact book cover/packaging/label graphics & crisp legible printed typography, and exact proportions — WHILE seamlessly rendering its outlines, shading, highlights, and palette in ${activeStylePhrase} so it harmonizes naturally inside the animated artwork. NEVER blur, soften, melt, or misspell printed details on the product, DO NOT substitute a different product or colorway, AND STRICTLY DO NOT let this real-life product photo pull the character or background back into photorealistic human photography.`
                    : `- Reference Image #${productRefIndex}: THE REAL SHOPEE AFFILIATE PRODUCT ("${params.product.product_name}"). CRITICAL 1:1 PRODUCT FIDELITY & ULTRA-SHARP MICRO-DETAIL SOURCE: Inspect the MAIN HERO PRODUCT in this image (ignore surrounding Shopee promotional text/badges/size icons) and replicate its EXACT hero colorway, exact silhouette/cut, exact sharp edges/corners/bevels/spine/seams, exact neckline/collar/cap/lid/hardware/trim details, exact printed packaging/book-cover typography (100% legible and accurately spelled), exact fabric/surface texture, and exact proportions faithfully. DO NOT substitute a different colorway, DO NOT redesign or soften details, and DO NOT replace it with a generic lookalike.`,
            );
        }
        if (extraProductRefIndices.length > 0) {
            extraProductRefIndices.forEach((pIdx, eNum) => {
                refDescriptions.push(
                    isStylized
                        ? `- Reference Image #${pIdx}: ADDITIONAL REAL PRODUCT ANGLE / CLOSE-UP DETAIL #${eNum + 1} FOR "${params.product.product_name}". Cross-reference closely with ${productRefLabel} to capture EVERY structural angle, sharp corner, side/edge contour, surface texture, artwork, and crisp printed typography on the product accurately — rendered cleanly in ${activeStylePhrase} with razor-sharp 4K clarity for downstream video generation (ignore surrounding Shopee badges/price tags).`
                        : `- Reference Image #${pIdx}: ADDITIONAL REAL PRODUCT ANGLE / CLOSE-UP DETAIL #${eNum + 1} FOR "${params.product.product_name}". Cross-reference closely with ${productRefLabel} to capture EVERY structural angle, sharp edge, bevel, seam, material texture, and razor-sharp legible label/cover detail accurately at 4K master fidelity for downstream video generation (ignore surrounding Shopee badges/price tags).`,
                );
            });
        }

        for (const item of resolvedUserRefs) {
            const { refIndex: idx, ref } = item;
            if (ref.role === 'style') {
                const styleCharacterGuidance = !hasActorRef
                    ? ` Since no separate actor reference is attached, if Reference Image #${idx} depicts a clear recognizable character (including a multi-pose character turnaround sheet), ALSO adopt that exact animated character design as the single main presenter/model (extracting ONLY ONE naturally posed character and removing all sheet text headers, character names, and grid dividers); if Reference Image #${idx} shows only scenery/objects/art style with no main character, design a cohesive Vietnamese animated character matching its exact style.`
                    : ` If Reference Image #${idx} is a character turnaround sheet or multi-panel sheet, imitate ONLY its artistic rendering style (NEVER copy sheet text headers, character name captions, or multi-pose grid layouts into the final frame).`;
                refDescriptions.push(
                    `- Reference Image #${idx}: THE MASTER VISUAL ART STYLE & ANIMATION BLUEPRINT (${ref.name}). CRITICAL 1:1 STYLE IMITATION (HIGHEST ARTISTIC PRIORITY — OVERRIDES ALL PHOTOREALISM): Study and faithfully replicate the EXACT art style of Reference Image #${idx} across the ENTIRE output image — matching its exact art medium (2D cartoon, 3D Pixar/Disney CGI, Japanese Anime, Chibi, Claymation, watercolor/painterly, or vector illustration), exact linework/outline thickness, exact cel-shading or 3D shading/texture technique, exact color palette and lighting mood, exact character facial/eye/body proportions & stylization, and exact background illustration aesthetic.${styleCharacterGuidance}`,
                );
            } else if (ref.role === 'actor') {
                if (isStylized) {
                    const stylizedActorTransfer = hasStyleRef
                        ? `If Reference Image #${idx} is already an animated/illustrated character (or a multi-view character turnaround sheet), keep its exact recognizable face, glasses, hair, and design while harmonizing its rendering 1:1 with ${styleRefLabel}; if Reference Image #${idx} is a real-life human photo, translate this exact person's recognizable likeness (face, glasses, hairstyle, silhouette) into an animated character rendered strictly in ${styleRefLabel}'s exact art style. Extract ONLY ONE single naturally posed character and remove any turnaround-sheet grids, duplicate poses, green screen, or name text labels — STRICTLY NEVER render as a photorealistic real human.`
                        : `If Reference Image #${idx} is already an animated/illustrated/cartoon character (or a multi-view character turnaround sheet), STRICTLY PRESERVE its exact animated character design, proportions, linework, shading, face, glasses, and cartoon/3D rendering style (extracting ONLY ONE single naturally posed character and removing all turnaround-sheet grids, duplicate poses, green screen, or name text labels — STRICTLY NEVER convert this animated character into a photorealistic real human!). If Reference Image #${idx} is a real-life human photo, stylize this exact person's recognizable likeness into an appealing animated character rendered strictly in ${visualDir.shortEnglishLabel}.`;
                    if (hasBgRef) {
                        refDescriptions.push(
                            isFashionMode
                                ? `- Reference Image #${idx}: THE ANIMATED MAIN CHARACTER / MODEL (${ref.name}). ${stylizedActorTransfer} Give the character a calm, expressive stylized lookbook expression (mouth naturally closed or soft gentle smile — NOT speaking). Place this single animated character into the EXACT subject position, scale, stance, and camera framing of ${bgRefLabel} (replacing any person in ${bgRefLabel} with this single animated character — NEVER duplicate characters)${isWearable ? `. REPLACE their outfit with the exact primary hero garment from ${productRefLabel} rendered in the same animated style` : ''}.`
                                : `- Reference Image #${idx}: THE ANIMATED HOST / PRESENTER CHARACTER (${ref.name}). ${stylizedActorTransfer} Give the animated character a warm, lively engaging expression toward the camera. Place this single animated character into the EXACT subject position, scale, stance, and camera framing of ${bgRefLabel} (replacing any person in ${bgRefLabel} with this single animated character — NEVER duplicate characters)${isWearable ? `. REPLACE their outfit with the exact primary hero garment from ${productRefLabel} rendered in the same animated style` : ''}.`,
                        );
                    } else {
                        refDescriptions.push(
                            isFashionMode
                                ? `- Reference Image #${idx}: THE ANIMATED MAIN CHARACTER / MODEL (${ref.name}). ${stylizedActorTransfer} Give the character a poised, appealing animated showcase expression (mouth relaxed/closed or gentle smile — NOT talking)${isWearable ? ` (REPLACE their original outfit with the exact featured garment from ${productRefLabel} rendered cohesively in the same animated style)` : ' and place them naturally in the cohesive animated showcase setting'}.`
                                : `- Reference Image #${idx}: THE ANIMATED HOST / PRESENTER CHARACTER (${ref.name}). ${stylizedActorTransfer} Give the character a cheerful, charismatic animated expression as the main presenter${isWearable ? ` (REPLACE their original outfit with the exact featured garment from ${productRefLabel} rendered cohesively in the same animated style)` : ' and place them naturally in the cohesive animated studio'}.`,
                        );
                    }
                } else if (hasBgRef) {
                    refDescriptions.push(
                        isFashionMode
                            ? `- Reference Image #${idx}: THE FASHION MODEL (${ref.name}). Preserve this exact person's facial identity, hairstyle, skin tone, and natural body proportions as the main fashion model with a calm, candid editorial expression (mouth naturally closed or soft gentle smile — NOT speaking). Place this exact model into the EXACT subject position, body scale, stance, and camera framing of ${bgRefLabel} (if ${bgRefLabel} already shows a person/model, seamlessly replace ONLY that single person's face/hair/identity with this model — NEVER duplicate people and NEVER alter or crop the body framing of ${bgRefLabel}; remove any green screen or character-sheet background)${isWearable ? `. REPLACE their outfit with the exact primary hero garment from ${productRefLabel}` : ''}.`
                            : `- Reference Image #${idx}: THE LIVESTREAM HOST / ACTOR (${ref.name}). Preserve this exact person's facial identity, hairstyle, skin tone, body proportions, and warm expression as the main presenter. Place this exact actor into the EXACT subject position, body scale, stance, and camera framing of ${bgRefLabel} (if ${bgRefLabel} already shows a person/model, seamlessly replace ONLY that single person's face/hair/identity with this actor — NEVER duplicate people and NEVER alter or crop the body framing of ${bgRefLabel}; remove any green screen or character-sheet background)${isWearable ? `. REPLACE their outfit with the exact primary hero garment from ${productRefLabel}` : ''}.`,
                    );
                } else {
                    refDescriptions.push(
                        isFashionMode
                            ? `- Reference Image #${idx}: THE FASHION MODEL (${ref.name}). Preserve this exact person's facial identity, hairstyle, skin tone, and poised natural editorial expression (mouth relaxed/closed or soft effortless smile — NOT talking)${isWearable ? ` (REPLACE their original outfit from this reference with the exact featured garment from ${productRefLabel}, and REMOVE any green screen background)` : ' (remove any green screen background and place them naturally in a clean fashion lookbook setting)'}.`
                            : `- Reference Image #${idx}: THE LIVESTREAM HOST / ACTOR (${ref.name}). Preserve this exact person's facial identity, hairstyle, skin tone, and warm expression as the main presenter${isWearable ? ` (REPLACE their original outfit from this reference with the exact featured garment from ${productRefLabel}, and REMOVE any green screen background)` : ' (remove any green screen background and place them naturally in the livestream studio)'}.`,
                    );
                }
            } else if (ref.role === 'logo') {
                refDescriptions.push(
                    isFashionMode
                        ? `- Reference Image #${idx}: THE BRAND LOGO (${ref.name}). MANDATORY LOGO GRAPHIC: Integrate this EXACT logo graphic cleanly and subtly onto the frame (as a refined minimal corner emblem as requested in the Custom Prompt), preserving its exact artwork and colors without distorting it.`
                        : `- Reference Image #${idx}: THE BRAND / CHANNEL LOGO (${ref.name}). MANDATORY LOGO GRAPHIC: Integrate this EXACT logo graphic crisply and faithfully onto the broadcast frame (for example as a sleek corner badge, header emblem, or studio brand badge as requested in the Custom Graphic Prompt), preserving its exact artwork, colors, and clean silhouette without distorting it.`,
                );
            } else if (ref.role === 'background') {
                refDescriptions.push(
                    isStylized
                        ? `- Reference Image #${idx}: THE MASTER SCENE COMPOSITION & BACKGROUND LAYOUT TEMPLATE (${ref.name}). CRITICAL 1:1 COMPOSITION LOCK RENDERED IN TARGET ANIMATION STYLE: Replicate the EXACT camera distance, lens perspective, shot framing, body visibility (keep both upper and lower body visible if shown in Reference Image #${idx}), open foreground/floor area, room architecture, walls, floor, props, furniture, and lighting composition from Reference Image #${idx} — WHILE rendering the entire environment seamlessly in ${activeStylePhrase} (NOT photorealistic live-action photography). STRICTLY DO NOT zoom in, DO NOT crop waist-up, and DO NOT invent any presenter table, desk, or extra furniture absent in Reference Image #${idx}.`
                        : `- Reference Image #${idx}: THE MASTER SCENE, CAMERA FRAMING & BACKGROUND TEMPLATE (${ref.name}). CRITICAL 1:1 SCENE & COMPOSITION LOCK (HIGHEST LAYOUT PRIORITY): Replicate this EXACT photograph verbatim as the master template — identical camera distance, identical lens angle and perspective, identical shot framing and body visibility (if Reference Image #${idx} shows a full-body or three-quarter standing person with BOTH upper body and lower body visible, you MUST keep BOTH upper body and lower body fully visible at the exact same scale and position), identical open foreground/floor area, identical room architecture, walls, floor, props, mannequins/racks, furniture, lighting, and color palette. STRICTLY DO NOT zoom in, DO NOT crop waist-up, and DO NOT invent or insert any presenter table, desk, counter, extra furniture, or pile of folded items that does not already exist in Reference Image #${idx}.`,
                );
            } else {
                refDescriptions.push(
                    isStylized
                        ? `- Reference Image #${idx}: ADDITIONAL REAL PRODUCT ANGLE / DETAIL (${ref.name}). Use together with ${productRefLabel} to keep 1:1 recognizable product details while rendering the product naturally in ${activeStylePhrase}.`
                        : `- Reference Image #${idx}: ADDITIONAL REAL PRODUCT ANGLE / DETAIL (${ref.name}). Use together with ${productRefLabel} to preserve exact 1:1 product appearance.`,
                );
            }
        }

        const isVertical = params.aspectRatio === '9:16';
        const styleAspectDescriptor = hasStyleRef
            ? `stylized visual artwork strictly matching ${styleRefLabel}`
            : visualDir.shortEnglishLabel;
        const aspectText = isStylized
            ? isVertical
                ? `strict vertical 9:16 portrait MAXIMUM 4K UHD ${styleAspectDescriptor} showcase frame (2160x3840 native 4K master keyframe for crisp AI video production)`
                : `strict horizontal 16:9 widescreen MAXIMUM 4K UHD ${styleAspectDescriptor} showcase frame (3840x2160 native 4K master keyframe for crisp AI video production)`
            : isFashionMode
              ? isVertical
                  ? 'strict vertical 9:16 portrait MAXIMUM 4K UHD editorial fashion lookbook composition (2160x3840 native 4K master keyframe for crisp AI video production)'
                  : 'strict horizontal 16:9 widescreen MAXIMUM 4K UHD editorial fashion film composition (3840x2160 native 4K master keyframe for crisp AI video production)'
              : isVertical
                ? 'strict vertical 9:16 portrait MAXIMUM 4K UHD composition (2160x3840 native 4K master broadcast keyframe for crisp AI video production)'
                : 'strict horizontal 16:9 widescreen MAXIMUM 4K UHD composition (3840x2160 native 4K master studio keyframe for crisp AI video production)';

        const defaultActorDesc = isStylized
            ? isFashionMode
                ? params.voice === 'vi-VN-NamMinhNeural'
                    ? `an appealing, poised young Vietnamese male animated character rendered strictly in ${activeStylePhrase}`
                    : `an appealing, poised young Vietnamese female animated character rendered strictly in ${activeStylePhrase}`
                : params.voice === 'vi-VN-NamMinhNeural'
                  ? `a charismatic, expressive young Vietnamese male animated host character rendered strictly in ${activeStylePhrase}`
                  : `a charming, expressive young Vietnamese female animated host character rendered strictly in ${activeStylePhrase}`
            : isFashionMode
              ? params.voice === 'vi-VN-NamMinhNeural'
                  ? 'a stylish, poised young Vietnamese male fashion model with natural runway/editorial posture'
                  : 'a stylish, poised young Vietnamese female fashion model with natural editorial posture'
              : params.voice === 'vi-VN-NamMinhNeural'
                ? 'a charismatic, well-groomed young Vietnamese male livestream host'
                : 'a charming, radiant young Vietnamese female livestream host';

        const stylizedDefaultSubject = hasStyleRef
            ? `ONE single animated character (if ${styleRefLabel} depicts a recognizable character or character turnaround sheet, faithfully use THAT EXACT animated character extracted as ONE clean single pose with zero sheet labels/grids; otherwise design ${defaultActorDesc})`
            : `ONE ${defaultActorDesc}`;

        const actorInstruction = isStylized
            ? isFashionMode
                ? hasBgRef
                    ? isWearable
                        ? hasActorRef
                            ? `Render ONE single animated character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its animated character design if already illustrated, or stylizing its likeness if photorealistic — NEVER converting into a real human photograph), placed in the exact subject position, scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, with a calm poised silent expression (mouth closed or gentle smile, NOT talking). The character MUST WEAR THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, silhouette, neckline/collar, sleeve length, rendered cohesively in ${activeStylePhrase}). Do NOT invent any foreground presenter table or livestream clutter.`
                            : `Feature ${stylizedDefaultSubject} positioned in the exact spot, scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, with a calm silent animated expression (mouth closed/relaxed, NOT talking) while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY NO presenter desk or livestream clutter.`
                        : hasActorRef
                          ? `Render ONE single animated character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its animated design if already illustrated, NEVER converting to real-life human photography), placed in the exact subject spot, scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, posing/walking naturally with a calm silent expression (NOT talking) while naturally holding, wearing, or showcasing the EXACT primary hero item from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY NO presenter desk or livestream props.`
                          : `Feature ${stylizedDefaultSubject} positioned in the exact spot, scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, posing/walking naturally with a calm silent expression (NOT talking) while naturally holding, wearing, or showcasing the EXACT primary hero item from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY NO presenter desk or livestream props.`
                    : isWearable
                      ? hasActorRef
                          ? `Render ONE single animated character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its exact cartoon/animated design if ${actorRefLabel} is already illustrated, extracting ONLY ONE pose from any character turnaround sheet with ZERO sheet labels/grids, and NEVER turning it into a photorealistic real human!), standing or mid-stride in a relaxed full-body or three-quarter animated showcase pose with generous open floor space, calm confident silent expression (mouth closed or gentle smile, NOT speaking). The character MUST WEAR THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered seamlessly in ${activeStylePhrase}. STRICTLY NO presenter table, NO studio desk, and NO livestream gestures.`
                          : `Feature ${stylizedDefaultSubject} standing or mid-stride in a relaxed full-body or three-quarter animated showcase pose with generous open floor space, calm confident silent expression (mouth closed/relaxed, NOT talking), WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered seamlessly in ${activeStylePhrase}. STRICTLY NO presenter table or livestream broadcast clutter.`
                      : hasActorRef
                        ? `Render ONE single animated character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its exact cartoon/animated character design if ${actorRefLabel} is already illustrated, extracting ONLY ONE single naturally posed character from any turnaround sheet with ZERO text headers or grid panels, and NEVER turning it into a real-life human photograph!), standing or walking gracefully in a clean full-body or three-quarter animated composition with a calm silent expression (mouth relaxed/closed, NOT speaking), naturally holding, wearing, or showcasing the EXACT primary hero item from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY NO presenter desk or livestream sales gestures.`
                        : `Feature ${stylizedDefaultSubject} in stylish cohesive animated attire, standing or walking gracefully in a full-body or three-quarter animated showcase pose with a calm silent expression (NOT speaking), naturally holding, wearing, or showcasing the EXACT primary hero item from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY NO presenter desk or livestream sales clutter.`
                : hasBgRef
                  ? isWearable
                      ? hasActorRef
                          ? `Render ONE single animated host character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its animated design if illustrated, NEVER converting to a photorealistic real human), placed in the exact subject position, scale, stance, and body visibility of ${bgRefLabel}, smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered seamlessly in ${activeStylePhrase}. Do NOT invent any foreground table/desk absent in ${bgRefLabel}.`
                          : `Feature ${stylizedDefaultSubject} positioned in the exact subject spot, scale, stance, and body visibility of ${bgRefLabel}, smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered seamlessly in ${activeStylePhrase}. STRICTLY DO NOT add any presenter desk absent in ${bgRefLabel}.`
                      : hasActorRef
                        ? `Render ONE single animated host character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its animated design if illustrated, NEVER converting to a photorealistic real human), placed in the exact subject spot, scale, stance, and body visibility of ${bgRefLabel}, smiling warmly toward the camera while naturally holding or presenting the EXACT primary hero product from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY DO NOT invent any foreground table absent in ${bgRefLabel}.`
                        : `Feature ${stylizedDefaultSubject} positioned in the exact spot, scale, stance, and body visibility of ${bgRefLabel}, smiling warmly toward the camera while naturally holding or presenting the EXACT primary hero product from ${productRefLabel} rendered cohesively in ${activeStylePhrase}. STRICTLY DO NOT invent any foreground table absent in ${bgRefLabel}.`
                  : isWearable
                    ? hasActorRef
                        ? `Render ONE single animated host character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its exact animated character design if illustrated, extracting ONLY ONE pose from any character sheet with ZERO sheet labels/grids, and NEVER turning it into a real human photograph!), smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered cohesively in ${activeStylePhrase}.`
                        : `Feature ${stylizedDefaultSubject}, smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} rendered cohesively in ${activeStylePhrase}.`
                    : hasActorRef
                      ? `Render ONE single animated host character based on ${actorRefLabel} strictly in ${activeStylePhrase} (preserving its exact animated character design if illustrated, extracting ONLY ONE pose from any character sheet with ZERO sheet labels/grids, and NEVER turning it into a real human photograph!), smiling warmly toward the camera while holding or presenting the EXACT primary hero product from ${productRefLabel} clearly near chest/desk height, rendered cohesively in ${activeStylePhrase}.`
                      : `Feature ${stylizedDefaultSubject} in neat stylized studio attire, smiling warmly toward the camera while naturally holding or presenting the EXACT primary hero product from ${productRefLabel} in hand or on a clean stylized presenter table, rendered cohesively in ${activeStylePhrase}.`
            : isFashionMode
              ? hasBgRef
                  ? isWearable
                      ? hasActorRef
                          ? `Replace the subject in ${bgRefLabel} (or position the fashion model in the exact subject spot and framing of ${bgRefLabel} if empty) using the EXACT face, hairstyle, skin tone, and identity from ${actorRefLabel}, standing/walking naturally with the EXACT same body scale, stance, and full/upper+lower body visibility shown in ${bgRefLabel}, with a relaxed poised lookbook expression (mouth closed or gentle effortless smile, NOT speaking or livestream presenting). There must be only ONE model matching ${bgRefLabel}'s layout. The model MUST BE WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar placket construction, exact sleeve length, exact fabric texture — completely replacing the original outfit from both ${actorRefLabel} and ${bgRefLabel}). If the hero product is an upper-body garment and ${bgRefLabel} shows both upper and lower body, keep the lower body completely visible in tasteful matching bottoms consistent with ${bgRefLabel}. Do NOT invent any foreground presenter table, desk, or sales clutter.`
                          : `Match the EXACT subject position, body scale, natural fashion stance, and full/upper+lower body visibility of ${bgRefLabel} (featuring ${defaultActorDesc} if ${bgRefLabel} contains no person), with a calm, candid editorial expression (mouth relaxed/closed, NOT speaking) while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar construction, exact sleeve length, exact fabric texture). Keep the lower body naturally styled if visible in ${bgRefLabel}. STRICTLY DO NOT add any presenter desk, livestream table, or sales props.`
                      : hasActorRef
                        ? `Replace the subject in ${bgRefLabel} (or position the fashion model in the exact subject spot and framing of ${bgRefLabel} if empty) using the EXACT person from ${actorRefLabel}, preserving the EXACT body scale, stance, and full/upper+lower body visibility shown in ${bgRefLabel}, posing/walking naturally as a fashion model with a calm editorial expression (NOT speaking) while naturally wearing, carrying, or styling the EXACT primary hero item from ${productRefLabel} at realistic real-world scale. STRICTLY DO NOT invent any presenter table or livestream props.`
                        : `Feature ${defaultActorDesc} positioned in the EXACT spot, body scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, posing/walking naturally with a calm editorial expression (NOT speaking) while naturally wearing, carrying, or styling the EXACT primary hero item from ${productRefLabel} at realistic real-world scale. STRICTLY DO NOT invent any presenter table or livestream props.`
                  : isWearable
                    ? hasActorRef
                        ? `The fashion model MUST have the exact face, hairstyle, and identity from ${actorRefLabel}, standing or caught in a relaxed, natural fashion-walk stance (full-body or three-quarter view with clear open floor space for natural walking), calm confident editorial expression with mouth relaxed/closed or soft gentle smile (NOT talking, NOT presenting like a livestream host). The model MUST BE WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar placket construction, exact sleeve length, exact fabric texture — replacing the reference's original outfit completely), paired seamlessly with tasteful minimalist bottoms and footwear matching the editorial look. STRICTLY NO presenter table, NO studio desk, NO folded clothes pile, and NO livestream host gestures.`
                        : `Feature ${defaultActorDesc} standing or mid-stride in a relaxed, natural fashion-walk stance (full-body or three-quarter view with generous open walkway space), calm poised editorial expression with mouth relaxed/closed (NOT speaking or livestream selling), WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar construction, exact sleeve length, exact fabric texture) styled effortlessly with clean cohesive bottoms and footwear. STRICTLY NO presenter table, NO studio desk, and NO livestream broadcast clutter.`
                    : hasActorRef
                      ? `The fashion model MUST be the exact person from ${actorRefLabel}, standing or walking naturally in a clean full-body or three-quarter editorial fashion composition with a calm, poised expression (mouth relaxed/closed, NOT speaking), effortlessly wearing, carrying, or styling the EXACT primary hero item from ${productRefLabel} at realistic real-world scale. STRICTLY NO presenter desk or livestream sales gestures.`
                      : `Feature ${defaultActorDesc} in refined modern minimalist fashion attire, standing or walking naturally in a full-body or three-quarter lookbook stance with a calm editorial expression (NOT speaking), effortlessly wearing, carrying, or styling the EXACT primary hero item from ${productRefLabel} at realistic real-world scale. STRICTLY NO presenter desk or livestream sales clutter.`
              : hasBgRef
                ? isWearable
                    ? hasActorRef
                        ? `Replace the subject in ${bgRefLabel} (or position the host in the exact subject spot and framing of ${bgRefLabel} if empty) using the EXACT face, hairstyle, skin tone, and identity from ${actorRefLabel}, standing/posing with the EXACT same body scale, stance, and full/upper+lower body visibility shown in ${bgRefLabel}, smiling warmly toward the camera (there must be only ONE host matching ${bgRefLabel}'s layout — never duplicate people). The host MUST BE WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar placket construction, exact sleeve length, exact fabric texture — completely replacing the original outfit from both ${actorRefLabel} and ${bgRefLabel}). If the featured hero product is an upper-body garment (top/shirt) and ${bgRefLabel} shows both upper and lower body, keep the lower body completely visible and naturally dressed in matching bottoms consistent with ${bgRefLabel}'s styling (e.g. matching shorts, skirt, or pants as seen in ${bgRefLabel}). Do NOT keep the actor reference's old outfit, do NOT hold a stiff boxy cutout shirt, do NOT invent any foreground table/desk or clothing rack, and DO NOT place folded extra color variants on any invented table.`
                        : `Match the EXACT subject position, body scale, pose, and full/upper+lower body visibility of ${bgRefLabel} (featuring ${defaultActorDesc} if ${bgRefLabel} contains no person, or preserving the subject framing and stance of ${bgRefLabel}), smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar construction, exact sleeve length, exact fabric texture). If the featured hero product is an upper-body garment and ${bgRefLabel} shows both upper and lower body, keep the lower body completely visible in matching bottoms consistent with ${bgRefLabel}. STRICTLY DO NOT add any presenter desk, table, extra clothing rack, or pile of folded variants that does not exist in ${bgRefLabel}.`
                    : hasActorRef
                      ? `Replace the subject in ${bgRefLabel} (or position the host in the exact subject spot and framing of ${bgRefLabel} if empty) using the EXACT person from ${actorRefLabel}, preserving the EXACT body scale, stance, and full/upper+lower body visibility shown in ${bgRefLabel}, naturally smiling toward the camera while holding or presenting the EXACT primary hero product from ${productRefLabel} clearly in hand at realistic real-world scale. STRICTLY DO NOT invent any foreground presenter table, desk, or counter that does not exist in ${bgRefLabel}.`
                      : `Feature ${defaultActorDesc} positioned in the EXACT spot, body scale, stance, and full/upper+lower body visibility of ${bgRefLabel}, smiling warmly toward the camera while naturally holding or presenting the EXACT primary hero product from ${productRefLabel} in hand at realistic real-world scale. STRICTLY DO NOT invent any foreground presenter table, desk, or counter that does not exist in ${bgRefLabel}.`
                : isWearable
                  ? hasActorRef
                      ? `The main host MUST have the exact face, hairstyle, and identity from ${actorRefLabel}, smiling warmly toward the camera, and MUST BE WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar placket construction, exact sleeve length, exact fabric texture — replacing the actor reference's original clothes completely). Do NOT keep the actor's old outfit and do NOT hold a stiff boxy cutout shirt in front of them; if ${productRefLabel} displays secondary color variants, those extra colors may be neatly folded on the presenter desk or hung on a tidy clothing rack nearby.`
                      : `Feature ${defaultActorDesc}, smiling warmly toward the camera while WEARING THE EXACT PRIMARY HERO GARMENT from ${productRefLabel} (exact hero color, exact fit/silhouette, exact neckline/collar construction, exact sleeve length, exact fabric texture). Any extra color variants shown in ${productRefLabel} may be neatly folded on the desk or hanging on a garment rack beside them.`
                  : hasActorRef
                    ? `The main host MUST be the exact person shown in ${actorRefLabel}, naturally smiling toward the camera while holding or presenting the EXACT primary hero product from ${productRefLabel} clearly near chest/desk height at realistic real-world scale.`
                    : `Feature ${defaultActorDesc} in neat modern studio attire, smiling warmly toward the camera while naturally holding or presenting the EXACT primary hero product from ${productRefLabel} in hand or on a clean presenter table at realistic real-world scale.`;

        const productDetailLockSuffix = ` MAXIMUM 4K SHARPNESS & MULTI-ANGLE PRECISION FOR VIDEO ANCHOR: Render every edge, corner, bevel, spine, seam, contour, surface texture, graphic artwork, and printed Vietnamese/English lettering on the product with razor-sharp tack focus and 100% geometric accuracy — ZERO blur, ZERO smudged or garbled product text, ZERO softened edges, so downstream AI video generation stays crystal-sharp and faithful from every angle.`;

        const productFidelityInstruction = isStylized
            ? isWearable
                ? `MANDATORY 1:1 GARMENT IDENTITY IN ANIMATED ART STYLE FOR "${params.product?.product_name || 'the garment'}": Faithfully preserve the MAIN HERO garment from ${productRefLabel}${extraProductRefIndices.length > 0 ? ` and ${formatRefList(extraProductRefIndices, '')}` : ''} onto the animated character — exact hero color, exact silhouette/cut, exact collar/neckline, exact sleeve length, and recognizable pattern/trim — rendered cleanly in ${activeStylePhrase} so the garment integrates harmoniously with the animated character. NEVER swap colors or redesign the garment, and NEVER let the real photo revert the character into a live-action human.${productDetailLockSuffix}`
                : `MANDATORY 1:1 PRODUCT IDENTITY IN ANIMATED ART STYLE FOR "${params.product?.product_name || 'the product'}": Faithfully preserve the MAIN HERO product from ${productRefLabel}${extraProductRefIndices.length > 0 ? ` and ${formatRefList(extraProductRefIndices, '')}` : ''} — exact color, exact shape and proportions, sharp corners/edges/angles, recognizable cover art/packaging/label/cap/accessories — held or showcased naturally by the animated character ${hasBgRef || isFashionMode ? '(NEVER inventing a livestream desk or counter)' : 'in hand or on a stylized presenter desk'}, rendered cohesively in ${activeStylePhrase} so the product matches the lighting, linework, and palette of the animated scene without reverting the character or scene to photorealism. Strip only floating Shopee promotional banners/icons around the product.${productDetailLockSuffix}`
            : isWearable
              ? `MANDATORY 1:1 GARMENT FIDELITY FOR "${params.product?.product_name || 'the garment'}": Copy the MAIN HERO garment from ${productRefLabel}${extraProductRefIndices.length > 0 ? ` and ${formatRefList(extraProductRefIndices, '')}` : ''} (the primary garment worn by the model or largest featured garment in the Shopee listing) onto the ${isFashionMode ? 'fashion model' : 'host'} with exact accuracy — identical primary color, identical neckline/collar placket shape and trim width, identical sleeve length, identical slim/tailored fit, and identical ribbed/woven fabric texture. NEVER swap the hero color to a random color, NEVER widen or alter the silhouette into a loose boxy tee, and NEVER change the neckline cut.${hasBgRef || isFashionMode ? ` Display the hero garment naturally worn on the ${isFashionMode ? 'model' : 'host'} — DO NOT invent a table/desk or lay out extra folded product variants in the foreground.` : ''}${productDetailLockSuffix}`
              : `MANDATORY 1:1 PRODUCT FIDELITY FOR "${params.product?.product_name || 'the product'}": Copy the MAIN HERO physical product from ${productRefLabel}${extraProductRefIndices.length > 0 ? ` and ${formatRefList(extraProductRefIndices, '')}` : ''} with exact accuracy — identical color, identical shape and dimensions, identical sharp edges/corners/spine/lid/cap/handle/accessories/buttons, identical surface material/texture, and realistic physical scale ${hasBgRef || isFashionMode ? `styled or held naturally by the ${isFashionMode ? 'model' : 'host'} (NEVER inventing a livestream desk or counter)` : 'in hands or on the desk'}. Strip only floating Shopee promotional banners/icons around the product, NEVER redesign or alter the product itself.${productDetailLockSuffix}`;

        const bgInstruction = hasBgRef
            ? isStylized
                ? `STRICT 1:1 SCENE LAYOUT FROM ${bgRefLabel} RENDERED IN ${activeStylePhrase.toUpperCase()}: Preserve the exact room architecture, walls, floor, open foreground space, camera distance, shot framing, full/partial body visibility, props, and furniture arrangement from ${bgRefLabel}, fully illustrated/rendered in ${activeStylePhrase} so the character and background share one unified animated aesthetic. STRICTLY FORBIDDEN: DO NOT add a foreground livestream table, presenter desk, counter, or new furniture absent in ${bgRefLabel}; DO NOT revert to live-action photography.`
                : `STRICT 1:1 FAITHFUL REPLICA OF ${bgRefLabel} (HIGHEST SCENE FIDELITY): Reproduce the EXACT environment, room architecture, walls, floor, open foreground space, camera distance, shot framing, full/partial body visibility (both upper body and lower body if visible in ${bgRefLabel}), props, racks/mannequins, furniture, lighting direction, and color palette directly from ${bgRefLabel}. Every room and prop detail must faithfully mirror ${bgRefLabel}. STRICTLY FORBIDDEN: DO NOT add a foreground livestream table, presenter desk, counter, folded-product pile, or any new furniture/objects that are NOT physically present in ${bgRefLabel}; DO NOT crop closer or obstruct the subject's lower body behind an invented table.`
            : isStylized
              ? isFashionMode
                  ? `Cohesive illustrated/animated showcase environment rendered strictly in ${activeStylePhrase}: airy stylized minimalist studio, charming illustrated street/cafe, or stylish animated boutique (following any setting cues from the user prompt) with open floor space for natural animated movement and harmonious stylized lighting. STRICTLY NO photorealistic DSLR photography, NO livestream presenter desk, NO e-commerce studio clutter, NO unrequested sales banners.`
                  : `Polished animated e-commerce showcase studio background rendered strictly in ${activeStylePhrase}: inviting stylized room, warm animated accent lights, tidy illustrated display shelves, flattering stylized key lighting on the animated host and crisp focal highlights on the product. STRICTLY NO photorealistic live-action photography.`
              : isFashionMode
                ? 'Clean, airy editorial fashion lookbook setting: minimalist daylight fashion studio, contemporary boutique corridor, or softly sunlit modern architectural interior with smooth open floor space allowing natural walking and full-body movement, soft natural daylight and shallow depth of field. STRICTLY NO livestream presenter desk, NO e-commerce studio clutter, NO ring-light glare, NO sales banners.'
                : 'Modern bright Vietnamese e-commerce livestream studio background: clean soft-focus lifestyle room, warm LED accent lights, tidy display shelves with subtle depth-of-field bokeh, flattering studio ring-light on the host and crisp highlights on the product.';

        const styleSummary = [params.style, params.styleDescription].filter(Boolean).join(' - ').slice(0, 320);
        const briefSummary = String(params.brief || '').trim().slice(0, 400);
        const customBackdropPrompt = String(params.backdropCustomPrompt || '').trim().slice(0, 1200);
        const hasCustomGraphics = customBackdropPrompt.length > 0 || hasLogoRef;
        const userRequestedLogoInPrompt =
            /(?:^|[\s,.;:!?(\["'])(?:logo|emblem|biểu\s+tượng)(?:$|[\s,.;:!?)\]"'])/i.test(customBackdropPrompt) &&
            !/(?:không|bỏ|đừng|tuyệt\s+đối\s+không|no|without)\s+(?:gắn|chèn|thêm|có|dùng|vẽ|đưa)?\s*(?:logo|emblem|biểu\s+tượng)/i.test(
                customBackdropPrompt,
            );
        const userRequestedShopNameInPrompt = /(?:tên\s+shop|tên\s+kênh|gian\s+hàng|thương\s+hiệu|shop\s+name|channel\s+name|brand\s+name)/i.test(
            customBackdropPrompt,
        );
        const allowLogoGraphic = hasLogoRef || userRequestedLogoInPrompt;

        const framingInstruction = hasBgRef
            ? `STRICT 1:1 REPLICA OF ${bgRefLabel} (OVERRIDES ALL DEFAULT CONVENTIONS): Copy the EXACT camera distance, lens perspective, shot framing, subject scale, and body visibility of ${bgRefLabel}. If ${bgRefLabel} shows a person with BOTH upper body and lower body visible (full-body or three-quarter standing/posing shot), the output MUST preserve that EXACT full upper+lower body visibility and distance — NEVER crop waist-up and NEVER zoom in. Replicate the exact room, floor, background props, and open foreground space of ${bgRefLabel} verbatim${isStylized ? ` (rendered seamlessly in ${activeStylePhrase})` : ''}. Fit the complete scene of ${bgRefLabel} naturally into the ${params.aspectRatio} canvas by seamlessly extending existing floor/ceiling/wall edges if the aspect ratios differ slightly, instead of cropping the subject. STRICTLY PROHIBITED: DO NOT invent or insert any foreground presenter table, livestream desk, counter, stand, or pile of folded products/clothes if none exists in ${bgRefLabel}.${hasCustomGraphics ? ` Position any requested custom ${allowLogoGraphic ? 'logo, header, or promo graphics' : 'header or promo graphics'} cleanly along safe upper/corner edges without altering the scene geometry or obscuring the subject or product.` : ''}`
            : isFashionMode
              ? isStylized
                  ? `Clean full-body or three-quarter animated showcase shot showing the animated character naturally framed with generous open floor/walkway space so the character can walk, turn, and move expressively in subsequent silent animated video motion. STRICTLY NO foreground presenter desk, livestream table, counter, or sales broadcast clutter.${hasCustomGraphics ? ` Keep any explicitly requested minimal ${allowLogoGraphic ? 'brand logo or clean typography' : 'clean typography'} discreet along safe outer margins without obstructing the character or product.` : ''}`
                  : `Clean full-body or three-quarter editorial fashion lookbook shot showing the fashion model naturally framed with generous open floor/walkway space so the model can walk, turn, and move effortlessly in subsequent silent video motion. STRICTLY NO foreground presenter desk, livestream table, counter, or sales broadcast clutter.${hasCustomGraphics ? ` Keep any explicitly requested minimal ${allowLogoGraphic ? 'brand logo or editorial typography' : 'editorial typography'} discreet along safe outer margins without obstructing the model or outfit.` : ''}`
              : `Medium-close ${isStylized ? 'animated showcase' : 'livestream broadcast'} shot from waist/hip up, ${isStylized ? 'animated host' : 'host'} centered slightly above midline with a neat presenter desk in the foreground, leaving balanced headroom${hasCustomGraphics ? (allowLogoGraphic ? ' for the requested brand header, logo, and promotion graphics' : ' for the requested headline and promotion graphics') : ' and clean breathing space near the bottom for live captions and product pin overlays'}.`;

        const salePriceText =
            Number(params.product?.price) > 0
                ? `${Number(params.product.price).toLocaleString('vi-VN')}đ`
                : '';
        const origPriceText =
            Number(params.product?.original_price) > Number(params.product?.price || 0)
                ? `${Number(params.product.original_price).toLocaleString('vi-VN')}đ`
                : '';
        const discountPct =
            Number(params.product?.original_price) > Number(params.product?.price || 0) &&
            Number(params.product?.price) > 0
                ? Math.round(
                      ((Number(params.product.original_price) - Number(params.product.price)) /
                          Number(params.product.original_price)) *
                          100,
                  )
                : 0;
        const verifiedFacts = [
            params.product?.product_name ? `Product Name: "${params.product.product_name}"` : '',
            params.product?.shop_name && (allowLogoGraphic || userRequestedShopNameInPrompt)
                ? `Shop: "${params.product.shop_name}"`
                : '',
            salePriceText ? `Sale Price: ${salePriceText}` : '',
            origPriceText ? `Original Price: ${origPriceText}` : '',
            discountPct > 0 ? `Discount: -${discountPct}%` : '',
        ]
            .filter(Boolean)
            .join(' | ');

        const customGraphicsSection = hasCustomGraphics
            ? `\n6. ${allowLogoGraphic ? 'CUSTOM GRAPHIC OVERLAYS, TYPOGRAPHY EFFECTS, BRAND LOGO & PROMOTION DESIGN' : 'CUSTOM GRAPHIC OVERLAYS, TYPOGRAPHY EFFECTS & PROMOTION DESIGN'} (MANDATORY — HIGHEST VISUAL PRIORITY):
- USER CUSTOM PROMPT INSTRUCTIONS (EXECUTE FAITHFULLY): "${customBackdropPrompt || 'Integrate the attached brand logo cleanly in the upper corner of the frame with polished commercial typography.'}"${
                  isStylized
                      ? `\n- STYLE HARMONIZATION FOR CUSTOM PROMPT: Render every setting, prop, lighting cue, and typography element described in the User Custom Prompt strictly in ${activeStylePhrase} — NEVER let environment words like "studio", "street", "cafe", or "boutique" pull the image back into photorealistic live-action photography.`
                      : ''
              }
- VERIFIED PRODUCT & DEAL FACTS (use exact figures if displaying prices/discounts): ${verifiedFacts || 'Use details specified in the user custom prompt'}
- GRAPHIC & TYPOGRAPHY EXECUTION RULES:
  * Render ONLY the explicitly requested Vietnamese text, ${allowLogoGraphic || userRequestedShopNameInPrompt ? 'brand/shop names, ' : ''}promotional headlines, price tags, discount badges, voucher/freeship ribbons, and 3D / metallic / neon / glossy typography effects with professional commercial e-commerce broadcast graphic design quality (sharp strokes, clean drop shadows, vibrant contrast, cohesive studio palette).
  * VIETNAMESE SPELLING ACCURACY IS CRITICAL: Spell every Vietnamese word and diacritic (ă, â, đ, ê, ô, ơ, ư and tone marks sắc, huyền, hỏi, ngã, nặng) 100% accurately with zero garbled or misspelled characters.
  * SAFE-ZONE PLACEMENT: Position ${allowLogoGraphic ? 'logos, headline typography, and promotional badges' : 'headline typography and promotional badges'} neatly in the upper header area, upper corners, or lower corner ribbons so they frame the shot cleanly and NEVER obscure the host's face, eyes, or the featured hero product.${
      hasLogoRef
          ? `\n  * LOGO FIDELITY: Use the exact attached ${logoRefLabel} verbatim — do not invent a different logo.`
          : !allowLogoGraphic
            ? `\n  * STRICTLY NO LOGO OR SHOP EMBLEM: The user did NOT attach or request any logo. NEVER invent, generate, or draw ANY circular logo icon, brand emblem, shop badge, channel watermark, or unrequested seller/shop name text anywhere in the frame (especially top-left or top-right corners).`
            : ''
  }`
            : '';

        const textOverlayRule = hasCustomGraphics
            ? `- Render ONLY the intentional ${allowLogoGraphic ? 'brand logo, ' : ''}typography effects, product info, and promotional banners/badges explicitly requested in Section 6 (Custom Graphic Overlays) with crisp commercial Vietnamese graphic design. STRICTLY DO NOT ${allowLogoGraphic ? '' : 'invent or draw any brand logo, circular corner emblem, shop badge, or unrequested shop name, and DO NOT '}copy unrequested shop corner logos, white square brand stickers/watermarks, messy size-chart tables, fake live chat comment lists, or split-screen collages from ${productRefLabel}.`
            : `- ABSOLUTELY NO floating overlaid text, NO invented or AI-generated brand logos, NO circular corner emblems, NO shop name badges or channel watermarks, NO unrequested shop corner logos or white brand stickers from ${productRefLabel}, NO Shopee promo banners, NO price tags, NO size charts, NO watermarks, NO live chat UI icons, NO borders, NO split-screen collages (keep only authentic details physically belonging on the product itself).`;

        const selfCheckChecks: string[] = [];
        if (isStylized) {
            selfCheckChecks.push(
                `the ENTIRE image (character face/body, clothing, background, lighting, and harmonized product rendering) strictly matches ${activeStylePhrase} with ZERO drift into photorealistic live-action human photography, and shows ONLY ONE single character (ZERO multi-pose turnaround grids, duplicate figures, or character-sheet text captions)`,
            );
        }
        selfCheckChecks.push(
            `the product hero color, exact cut/shape, EVERY corner/edge/angle, collar/neckline/lid/cover/accessories, surface details, and ALL printed product typography are rendered at MAXIMUM 4K tack-sharp clarity and 100% faithfully match ${productRefLabel}${extraProductRefIndices.length > 0 ? ` and ${formatRefList(extraProductRefIndices, '')}` : ''} with zero blur or garbled text`,
        );
        if (hasBgRef) {
            selfCheckChecks.push(
                `the scene composition, camera distance, exact full/upper+lower body visibility, room walls/floor/props, and lighting faithfully match ${bgRefLabel} 1:1 — specifically confirming that ZERO unrequested foreground table, presenter desk, counter, or folded-item pile was invented if absent in ${bgRefLabel}, and that the subject's lower body was NOT cropped or hidden behind an invented table`,
            );
        }
        if (hasCustomGraphics) {
            selfCheckChecks.push(
                `every requested Vietnamese word/diacritic, text effect${allowLogoGraphic ? ', logo graphic' : ''}, and promotional banner from the Custom Prompt is rendered cleanly, accurately spelled, and does not cover the character's face or product`,
            );
        }
        if (!allowLogoGraphic) {
            selfCheckChecks.push(
                `ZERO unrequested brand logos, circular corner emblems, shop icons, or seller shop name watermarks were invented or placed anywhere in the frame`,
            );
        }
        const selfCheckRule = `- CRITICAL SELF-CHECK: After generating the image, inspect it carefully against ${productRefLabel}${hasStyleRef ? `, ${styleRefLabel}` : ''}${hasActorRef ? `, ${actorRefLabel}` : ''}${hasBgRef ? `, ${bgRefLabel}` : ''}${hasLogoRef ? `, ${logoRefLabel}` : ''}${hasCustomGraphics ? ', and the User Custom Prompt' : ''}. Verify that ${selfCheckChecks.map((c, i) => `(${String.fromCharCode(97 + i)}) ${c}`).join('; AND ')}; if anything noticeably differs, refine and regenerate once before returning the final file path.`;

        const openingStyleLabel = hasStyleRef
            ? `stylized artwork STRICTLY IMITATING the exact art style, character aesthetic, medium, color palette, and lighting of ${styleRefLabel} 1:1`
            : `${visualDir.shortEnglishLabel} animated`;
        const openingLine = isStylized
            ? isFashionMode
                ? hasBgRef
                    ? `Create ONE ultra-clean, high-definition ${params.aspectRatio} ${openingStyleLabel} showcase keyframe image that preserves the scene layout, camera framing, body visibility, and open floor space of ${bgRefLabel} (rendered cohesively in ${activeStylePhrase}) while featuring ONE character showcasing/wearing the exact item from ${productRefLabel}, ready for silent AI video production. STRICTLY NO photorealistic real-life human photography.`
                    : `Create ONE ultra-clean, high-definition ${params.aspectRatio} ${openingStyleLabel} showcase master keyframe image featuring ONE appealing character ready for silent AI video production (STRICTLY NOT a live-action real-human photograph and NOT a livestream broadcast).`
                : hasBgRef
                  ? `Create ONE ultra-clean, high-definition ${params.aspectRatio} ${openingStyleLabel} showcase keyframe image that preserves the scene layout, camera framing, body visibility, and environment of ${bgRefLabel} (rendered cohesively in ${activeStylePhrase}) while featuring ONE host showcasing the Shopee product from ${productRefLabel}, ready for AI video production. STRICTLY NO photorealistic live-action human photography.`
                  : `Create ONE ultra-clean, high-definition ${params.aspectRatio} ${openingStyleLabel} e-commerce showcase master keyframe image ready for AI video production. STRICTLY NO photorealistic live-action human photography.`
            : isFashionMode
              ? hasBgRef
                  ? `Create ONE ultra-clean, photorealistic ${params.aspectRatio} editorial fashion lookbook keyframe image that STRICTLY REPLICATES the exact scene, camera framing, body visibility, open floor space, and environment of ${bgRefLabel} while featuring the fashion model naturally wearing/styling the exact item from ${productRefLabel}, ready for silent walking & posing AI video production.`
                  : 'Create ONE ultra-clean, photorealistic editorial fashion lookbook master keyframe image featuring a natural fashion model ready for silent walking/posing AI video production (NOT a livestream broadcast).'
              : hasBgRef
                ? `Create ONE ultra-clean, photorealistic ${params.aspectRatio} keyframe image that STRICTLY REPLICATES the exact scene, camera framing, body visibility, open foreground space, and environment of ${bgRefLabel} while featuring the host showcasing the Shopee product from ${productRefLabel}, ready for AI video production.`
                : 'Create ONE ultra-clean, photorealistic commercial e-commerce livestream studio master keyframe image ready for AI video production.';

        const visualStyleBlock = isStylized
            ? `\nMANDATORY VISUAL ART DIRECTION & STYLE LOCK (HIGHEST ARTISTIC PRIORITY — OVERRIDES ALL PHOTOREALISM):
${
    hasStyleRef
        ? `- SOLE STYLE AUTHORITY (${styleRefLabel}): STRICTLY IMITATE the EXACT artistic medium, brushwork/linework/rendering technique, shading, texture, color palette, character design aesthetic, facial/body proportions, costume vibe, and atmospheric lighting of ${styleRefLabel} 1:1. DO NOT override or dilute ${styleRefLabel} with generic cute Pixar/Disney cartoon clichés — match ${styleRefLabel} verbatim!`
        : `- Target Direction: ${visualDir.labelVi} (${visualDir.shortEnglishLabel}).
- Style Execution Directive: ${visualDir.imageStyleDirective}`
}
- ABSOLUTE ANTI-PHOTOREALISM LOCK: Render the ENTIRE frame — character face, skin/shading, hair, outfit, background environment, lighting, and product integration — strictly in this unified stylized art medium. STRICTLY FORBIDDEN to generate real-life human skin pores, real human photography, or DSLR live-action footage.
- SINGLE-SCENE EXTRACTION RULE: If any attached actor or style reference image is a multi-pose character turnaround sheet or collage with labels, output ONLY ONE unified scene containing ONE single naturally posed character — NEVER copy turnaround grids, duplicate characters, or sheet name captions.\n`
            : '';

        const qualityLine = isStylized
            ? hasStyleRef
                ? `- MAXIMUM 4K UHD MASTER KEYFRAME QUALITY: Ultra-crisp artwork strictly imitating ${styleRefLabel} 1:1${hasBgRef ? `, while maintaining the composition and lighting mood of ${bgRefLabel}` : ''}, with razor-sharp product edges/corners/angles and 100% legible product details ready for high-definition AI video generation.`
                : `- MAXIMUM 4K UHD MASTER KEYFRAME QUALITY: ${visualDir.imageQualityDirective}${hasBgRef ? `, while maintaining the composition and lighting mood of ${bgRefLabel}` : ''}. Ultra-crisp fine linework, razor-sharp product edges/corners/angles and 100% legible printed product details ready for high-definition AI video generation.`
            : `- MAXIMUM 4K UHD MASTER KEYFRAME QUALITY: ${isFashionMode ? `Ultra-sharp 4K UHD editorial fashion photography look, natural skin tones, realistic fabric weave/drape and tack-sharp micro-detail on every product edge, seam, corner, and printed label, ${hasBgRef ? `lighting and color tone faithfully matching ${bgRefLabel}` : 'soft natural daylight editorial lighting'}` : `Ultra-sharp 4K UHD DSLR broadcast master keyframe look, natural skin tones, authentic hands, tack-sharp micro-detail on every product edge, angle, surface texture, and printed label, ${hasBgRef ? `lighting and color tone faithfully matching ${bgRefLabel}` : 'balanced studio key + fill lighting'}`}.`;

        const promptText = `${openingLine}

MANDATORY COMPOSITION & ASPECT RATIO:
- Aspect Ratio: ${aspectText}.
- Framing: ${framingInstruction}
${visualStyleBlock}
ATTACHED REFERENCE IMAGES (PASS ALL REFERENCE IMAGE FILES DIRECTLY TO THE IMAGE GENERATOR):
${refDescriptions.length > 0 ? refDescriptions.join('\n') : `- Product to showcase: "${params.product?.product_name || 'Affiliate product'}"`}

SUBJECTS & SCENE REQUIREMENTS:
1. ${isStylized ? (isFashionMode ? 'ANIMATED CHARACTER / MODEL' : 'ANIMATED HOST / CHARACTER') : isFashionMode ? 'FASHION MODEL' : 'HOST / ACTOR'}: ${actorInstruction}
2. FEATURED PRODUCT (HIGHEST PRIORITY — MUST MATCH PRODUCT 1:1): ${productFidelityInstruction}
3. ${isFashionMode ? (isStylized ? 'ANIMATED SHOWCASE SETTING' : 'LOOKBOOK SETTING') : isStylized ? 'ANIMATED STUDIO BACKGROUND' : 'STUDIO BACKGROUND'}${hasBgRef ? ' & EXACT SCENE LAYOUT (MUST MATCH ' + bgRefLabel.toUpperCase() + ' 1:1)' : ''}: ${bgInstruction}
4. MOOD & ${isFashionMode ? 'VISUAL AESTHETIC' : 'PRESENTATION STYLE'}: ${styleSummary || (isStylized ? `${visualDir.labelVi} — expressive, appealing, cohesive animated visual storytelling` : isFashionMode ? 'Effortless, authentic high-fashion editorial lookbook — natural poise, relaxed silent presence' : 'Energetic, trustworthy Vietnamese live-commerce broadcast')}.
${briefSummary ? `5. ${isFashionMode ? 'SHOWCASE BRIEF CONTEXT' : 'LIVESTREAM BRIEF CONTEXT'}: ${briefSummary}` : ''}${customGraphicsSection}

STRICT QUALITY & VERIFICATION RULES:
${qualityLine}
${textOverlayRule}
${selfCheckRule}`;

        let base64Data = '';
        let mimeType = 'image/png';
        let flowProjectUrl = params.flowProjectUrl || '';
        let flowProjectName = '';

        if (params.mediaEngine === 'google_flow') {
            // Ưu tiên đẩy ảnh Phong cách / Diễn viên / Bối cảnh / Logo lên đầu (Image #1, #2...) và giữ 1-2 ảnh sản phẩm tiêu biểu để không làm loãng phong cách người dùng đính kèm
            const flowRefs: FlowReferenceImageInput[] = [];
            const flowRoleLines: string[] = [];
            const pushPartAsFlowRef = (origRefIdx: number, tag: string): number | null => {
                const part = requestParts[origRefIdx - 1];
                if (!part?.inlineData?.data || flowRefs.length >= 5) return null;
                flowRefs.push({
                    base64: String(part.inlineData.data),
                    mimeType: String(part.inlineData.mimeType || 'image/jpeg'),
                    fileName: `${tag}_${flowRefs.length + 1}.jpg`,
                });
                return flowRefs.length;
            };

            const flowStyleNums: number[] = [];
            for (const sIdx of styleRefIndices) {
                const n = pushPartAsFlowRef(sIdx, 'style');
                if (n) flowStyleNums.push(n);
            }
            const flowActorNums: number[] = [];
            for (const aIdx of actorRefIndices) {
                const n = pushPartAsFlowRef(aIdx, 'actor');
                if (n) flowActorNums.push(n);
            }
            const flowBgNums: number[] = [];
            for (const bIdx of bgRefIndices) {
                const n = pushPartAsFlowRef(bIdx, 'bg');
                if (n) flowBgNums.push(n);
            }
            const flowLogoNums: number[] = [];
            for (const lIdx of logoRefIndices) {
                const n = pushPartAsFlowRef(lIdx, 'logo');
                if (n) flowLogoNums.push(n);
            }
            const flowProdNums: number[] = [];
            if (productRefIndex) {
                const n = pushPartAsFlowRef(productRefIndex, 'prod');
                if (n) flowProdNums.push(n);
            }
            const maxExtraProd = resolvedUserRefs.length > 0 ? 1 : 2;
            for (const epIdx of extraProductRefIndices.slice(0, maxExtraProd)) {
                const n = pushPartAsFlowRef(epIdx, 'prod');
                if (n) flowProdNums.push(n);
            }

            const fmtFlowList = (nums: number[]) =>
                nums.length === 1 ? `Image #${nums[0]}` : `Images #${nums.join(', #')}`;

            if (flowStyleNums.length > 0) {
                flowRoleLines.push(
                    `- ${fmtFlowList(flowStyleNums)} (MASTER STYLE BLUEPRINT — HIGHEST PRIORITY): Replicate this EXACT visual art style 1:1 across the entire output — exact art medium, brushwork/linework/rendering technique, texture, character proportions & vibe, costume aesthetic, color palette, dramatic lighting, and world atmosphere.${flowActorNums.length === 0 ? ` Adopt a single main character matching the exact character aesthetic and art style of ${fmtFlowList(flowStyleNums)} (extract only ONE unified scene & character — never output a multi-panel sheet or grid).` : ''}`,
                );
            }
            if (flowActorNums.length > 0) {
                flowRoleLines.push(
                    `- ${fmtFlowList(flowActorNums)} (MAIN CHARACTER / MODEL): Use this exact person/character identity as the single subject${flowStyleNums.length > 0 ? `, rendered strictly in the exact art style of ${fmtFlowList(flowStyleNums)}` : isStylized ? `, rendered strictly in ${visualDir.shortEnglishLabel}` : ''}.`,
                );
            }
            if (flowBgNums.length > 0) {
                flowRoleLines.push(
                    `- ${fmtFlowList(flowBgNums)} (BACKGROUND & FRAMING LOCK): Match the exact room/setting layout, camera distance, full/three-quarter body framing, and open floor space of ${fmtFlowList(flowBgNums)}${flowStyleNums.length > 0 ? ` rendered in the art style of ${fmtFlowList(flowStyleNums)}` : ''}.`,
                );
            }
            if (flowProdNums.length > 0) {
                flowRoleLines.push(
                    `- ${fmtFlowList(flowProdNums)} (FEATURED PRODUCT — "${params.product?.product_name || 'Product'}" — ABSOLUTE 1:1 PRODUCT FIDELITY): Replicate the EXACT physical product from ${fmtFlowList(flowProdNums)} with 100% geometric accuracy — identical silhouette, exact proportions & realistic scale relative to the character's hands/body, exact colorway & trim, every structural component/lens/edge/button/label intact and razor-sharp, ONE single product unit only (ZERO redesign, ZERO warping, ZERO missing or extra parts, ZERO color change)${isWearable ? ' — worn naturally by the character' : ' — held or showcased clearly by the character'}, harmonized cleanly into the target art style while stripping only Shopee banners, price stickers, and promotional text.`,
                );
            }
            if (flowLogoNums.length > 0) {
                flowRoleLines.push(
                    `- ${fmtFlowList(flowLogoNums)} (BRAND LOGO): Integrate this exact logo cleanly in a subtle corner if requested.`,
                );
            }

            // Dựng prompt cô đọng (~1200-2000 ký tự, tuyệt đối không bị cắt ngắn ở giới hạn 3400 ký tự) đặt Ảnh Phong cách lên ưu tiên số 1
            const flowPromptLines: string[] = [
                flowStyleNums.length > 0
                    ? `Create ONE crisp ${params.aspectRatio} master keyframe image STRICTLY IN THE EXACT ART STYLE OF ${fmtFlowList(flowStyleNums)} 1:1 (DO NOT substitute generic cute Pixar/Disney cartoons or real-life photography — match ${fmtFlowList(flowStyleNums)} verbatim!).`
                    : isStylized
                      ? `Create ONE crisp ${params.aspectRatio} ${visualDir.shortEnglishLabel} master keyframe image (${visualDir.imageStyleDirective}). Strictly NO photorealistic real-human photography.`
                      : `Create ONE ultra-clean, photorealistic ${params.aspectRatio} ${isFashionMode ? 'editorial fashion lookbook' : 'commercial livestream studio'} master keyframe image.`,
                `ATTACHED IMAGES:\n${flowRoleLines.join('\n')}`,
                isFashionMode
                    ? `COMPOSITION: Clean full-body or three-quarter standing showcase shot with open floor/background space so the single character can walk, turn, and move in silent video. Mouth closed or calm confident expression (NOT speaking). NO livestream desk or clutter.`
                    : `COMPOSITION: Medium-close shot of one charismatic host presenting "${params.product?.product_name || 'the product'}" clearly toward the camera with balanced headroom.`,
            ];
            if (customBackdropPrompt) {
                flowPromptLines.push(`USER CUSTOM PROMPT (EXECUTE FAITHFULLY): ${customBackdropPrompt}`);
            }
            if (briefSummary) {
                flowPromptLines.push(`CONTEXT: ${briefSummary}`);
            }
            if (styleSummary && flowStyleNums.length === 0) {
                flowPromptLines.push(`MOOD: ${styleSummary}`);
            }
            flowPromptLines.push(
                hasCustomGraphics
                    ? 'RULES: Single character only (no split-screen, no collages). Render only the explicitly requested clean Vietnamese text/graphics with accurate diacritics; do NOT copy Shopee badges, corner stickers, or watermarks from product photos.'
                    : 'RULES: Single character only. Strictly NO overlaid text, NO subtitles, NO Shopee price tags, NO corner logos, NO watermarks, NO borders, NO split-screen collages.',
            );

            const flowPromptText = flowPromptLines.join('\n\n');
            const productProjectKey =
                String(params.product?.offer_id || '').trim() ||
                String(params.uuid || '').trim() ||
                String(params.product?.product_name || '').trim();
            const productProjectName =
                String(params.product?.product_name || '').trim() ||
                String(params.scriptTitle || '').trim() ||
                'AI.Type Product';
            const flowRes = await this._googleFlowService.generateImage({
                prompt: flowPromptText,
                aspectRatio: params.aspectRatio,
                referenceImages: flowRefs,
                projectKey: productProjectKey,
                projectName: productProjectName,
                savedProjectUrl: flowProjectUrl || undefined,
                onStatus: params.onStatus,
                isCancelled: params.isCancelled,
            });
            base64Data = flowRes.base64;
            mimeType = flowRes.mimeType || 'image/png';
            if (flowRes.projectUrl) flowProjectUrl = flowRes.projectUrl;
            if (flowRes.projectName) flowProjectName = flowRes.projectName;
        } else {
            requestParts.unshift({ text: promptText });

            const response: any = await this._genaiService.generateContent({
                model: 'gemini-3.1-flash-image-preview',
                contents: [{ role: 'user', parts: requestParts }],
                config: {
                    aspectRatio: params.aspectRatio,
                    responseModalities: ['TEXT', 'IMAGE'],
                    skipTTS: true,
                    resolution: '4k',
                    quality: '4K',
                    imageConfig: {
                        aspectRatio: params.aspectRatio,
                        imageSize: '4K',
                    },
                } as any,
            });

            const parts = response?.candidates?.[0]?.content?.parts || [];
            for (const p of parts) {
                if (p?.inlineData?.data) {
                    base64Data = p.inlineData.data;
                    mimeType = p.inlineData.mimeType || 'image/png';
                    break;
                }
                if ((p as any)?.image?.data) {
                    base64Data = (p as any).image.data;
                    mimeType = (p as any).image.mimeType || 'image/png';
                    break;
                }
                if (typeof (p as any)?.imageUrl === 'string' && (p as any).imageUrl.startsWith('data:image/')) {
                    const m = (p as any).imageUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
                    if (m) {
                        mimeType = m[1];
                        base64Data = m[2];
                        break;
                    }
                }
            }
            if (!base64Data && response?.generatedImages?.[0]?.image?.imageBytes) {
                base64Data = response.generatedImages[0].image.imageBytes;
                mimeType = response.generatedImages[0].image.mimeType || 'image/png';
            }
            // Dự phòng: trích xuất đường dẫn ảnh cục bộ nếu AI Agent trả link file trong phần text
            if (!base64Data) {
                const combinedText = [
                    response?.text || '',
                    ...parts.filter((p: any) => typeof p?.text === 'string').map((p: any) => p.text),
                ].join('\n');
                const pathMatch = combinedText.match(/(?:file:\/\/\/?|\/|[a-zA-Z]:[\\/])[^\s"'`<>()\[\]]+\.(?:png|jpe?g|webp)/i);
                if (pathMatch && pathMatch[0]) {
                    const resolved = await this.resolveImageUrlToBase64(pathMatch[0]);
                    if (resolved?.base64) {
                        base64Data = resolved.base64;
                        mimeType = resolved.mimeType || 'image/jpeg';
                    }
                }
            }
        }

        if (!base64Data) {
            throw new Error('AI không trả về dữ liệu hình ảnh cho khung nền livestream.');
        }

        const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
        const fileName = `${isFashionMode ? 'fashion_backdrop' : 'livestream_backdrop'}_${params.aspectRatio.replace(':', 'x')}_${Date.now()}.${ext}`;
        const dataUrl = `data:${mimeType};base64,${base64Data}`;
        const electron = (window as any).electron;

        if (electron?.saveBase64) {
            try {
                const saveRes = await electron.saveBase64({
                    base64: base64Data,
                    fileName,
                    customDataSubDir: `tts/${params.username || 'admin'}/${params.uuid}`,
                });
                if (saveRes?.success && saveRes.path) {
                    return {
                        imageUrl: this.toElectronMediaUrl(saveRes.path),
                        localPath: saveRes.path,
                        dataUrl,
                        ...(flowProjectUrl ? { flowProjectUrl, flowProjectName } : {}),
                    };
                }
            } catch (saveErr) {
                console.warn('[AffiliateLivestream] Lưu ảnh khung nền xuống máy thất bại, thử upload CDN:', saveErr);
            }
        }

        try {
            const cdnUrl = await this._genaiService.uploadBase64ToCdn(dataUrl, fileName, 'scenes');
            if (cdnUrl) {
                return {
                    imageUrl: cdnUrl,
                    dataUrl,
                    ...(flowProjectUrl ? { flowProjectUrl, flowProjectName } : {}),
                };
            }
        } catch (_) {}

        return {
            imageUrl: dataUrl,
            dataUrl,
            ...(flowProjectUrl ? { flowProjectUrl, flowProjectName } : {}),
        };
    }

    private getMaxSingleClipSecForModel(modelName: string): number {
        return getMaxVideoClipDurationSec(modelName);
    }

    private extractCleanFileName(rawUrlOrPath: string, fallbackName: string): string {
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

    private buildLivestreamLipSyncBasePrompt(params: {
        productName: string;
        anchorFileName?: string;
        actionCue?: string;
        phase?: string;
        style?: string;
        styleDescription?: string;
        voice: AffiliateLivestreamVoice;
        dialogueText?: string;
        heldProductInstruction?: string;
        includeDirectSpeechRule: boolean;
        partIndex?: number;
        totalParts?: number;
        visualDirection?: AffiliateVisualDirection;
        styleRefNames?: string[];
    }): string {
        const isStylized = !!params.visualDirection?.isStylized;
        const hasStyleRef = !!(params.styleRefNames && params.styleRefNames.length > 0);
        const activeVideoStyleLock = hasStyleRef
            ? `the EXACT visual art style, linework, shading, texture, color palette, and rendering medium established in ${params.anchorFileName ? `"${params.anchorFileName}"` : 'the Start Frame'} (matching ${params.styleRefNames!.join(', ')} 1:1 — NEVER morph into a different cartoon style or live-action footage)`
            : params.visualDirection!.videoStyleDirective;
        const isWearable = this.isWearableApparelProduct(params.productName || '');
        const productRigidityLock = isWearable
            ? `ABSOLUTE GARMENT ACCURACY LOCK (HIGHEST PRIORITY): Strictly preserve 1:1 the exact garment "${params.productName || 'featured garment'}" from the anchor frame across every single frame — identical colorway, silhouette, cut, neckline/collar, sleeve length, pattern/print, fabric texture, and details. ZERO color shifting, ZERO pattern warping, ZERO silhouette distortion, ZERO adding or removing buttons/logos/parts.`
            : `ABSOLUTE PRODUCT ACCURACY & RIGID-BODY LOCK (HIGHEST PRIORITY): Treat "${params.productName || 'the featured product'}" from the anchor frame as a 100% rigid, solid, immutable hero object across EVERY SINGLE FRAME. Preserve 1:1 its exact shape, geometric silhouette, proportions, scale relative to hands, colorway, surface finish, and every structural detail (edges, buttons, lenses, arms, caps, labels). STRICTLY ONE single product unit only — NEVER duplicate/clone a second copy, NEVER warp, bend, melt, shrink, recolor, add/remove parts, or morph into a generic lookalike. Keep product movement smooth, steady, and clearly visible in sharp focus.`;
        const voicePersona = isStylized
            ? params.voice === 'vi-VN-NamMinhNeural'
                ? `a charismatic young Vietnamese male animated host character (${params.visualDirection!.shortEnglishLabel})`
                : `a charming young Vietnamese female animated host character (${params.visualDirection!.shortEnglishLabel})`
            : params.voice === 'vi-VN-NamMinhNeural'
              ? 'a charismatic young Vietnamese male livestream host'
              : 'a charming young Vietnamese female livestream host';
        const actionText = String(params.actionCue || '').trim();
        const styleText = String(params.style || '').trim().slice(0, 100);
        const heldInstruction = String(params.heldProductInstruction || '').trim();
        const anchorRefLabel = params.anchorFileName
            ? `the anchor image "${params.anchorFileName}"`
            : 'the livestream backdrop anchor image';
        const partLabel =
            params.totalParts && params.totalParts > 1 && typeof params.partIndex === 'number'
                ? ` (Part ${params.partIndex + 1}/${params.totalParts})`
                : '';

        const lines: string[] = isStylized
            ? [
                  `Continuous single-take stylized product showcase video${partLabel} continuing directly from ${anchorRefLabel}.`,
                  `MANDATORY ART STYLE LOCK: Strictly maintain ${activeVideoStyleLock} across every single frame, preserving the exact character design, linework, shading, color palette, backdrop, lighting, and existing graphics from ${anchorRefLabel} with no camera cuts — STRICTLY FORBIDDEN to drift into a different art style or photorealistic live-action human footage.`,
                  productRigidityLock,
                  `The presenter (${voicePersona}) looks naturally into the camera, speaking Vietnamese clearly with expressive mouth synchronization, warm lively expressions, and steady, controlled hand gestures showcasing "${params.productName || 'the featured product'}".`,
              ]
            : [
                  `Continuous single-take studio product showcase video${partLabel} continuing directly from ${anchorRefLabel}.`,
                  `Keep the studio backdrop, framing, all four frame corners, lighting, and existing graphics from ${anchorRefLabel} completely steady and unchanged with no camera cuts. Do not add any new corner badges, white boxes, stickers, extra text, or extra background elements onto the frame; only the featured product item held in hand is showcased.`,
                  productRigidityLock,
                  `The presenter (${voicePersona}) looks naturally into the camera, speaking Vietnamese clearly with smooth, natural mouth movement, warm smile, and steady, controlled hand gestures showcasing "${params.productName || 'the featured product'}".`,
              ];
        if (heldInstruction) {
            lines.push(heldInstruction);
        }
        if (actionText) {
            lines.push(`Action & framing: ${actionText}.`);
        }
        if (styleText) {
            lines.push(`Presentation mood: ${styleText}.`);
        }
        if (params.includeDirectSpeechRule && params.dialogueText) {
            const safeDialogue = params.dialogueText.replace(/["“”]/g, "'").replace(/\s+/g, ' ').trim().slice(0, 1200);
            lines.push(
                this.buildCharacterVoiceIdentityLock(params.voice, params.style, isStylized),
            );
            lines.push(
                `Spoken Vietnamese dialogue (speak this exact sentence verbatim word-for-word in clear, natural Vietnamese with synchronized lip movement using the EXACT SAME locked speaker voice above; do not add, skip, repeat, or improvise any extra words): "${safeDialogue}"`,
            );
            lines.push(
                'Post-speech behavior: Once the exact dialogue above finishes, if any video duration remains, the presenter stops speaking completely (keeps a cheerful, natural smile with no extra words or lip movement) and performs lively, upbeat gestures showcasing the product—turning it gently toward the camera, showing its details, nodding warmly, and gesturing enthusiastically until the clip ends.',
            );
        } else {
            lines.push(
                'Speech & post-speech behavior: Match lip movement accurately to the exact spoken audio. Whenever speaking finishes and video duration remains, stop lip movement completely, maintain a bright joyful smile, and continue lively, upbeat gestures showcasing the product toward the camera until the clip ends.',
            );
        }
        lines.push(
            isStylized
                ? `${activeVideoStyleLock}. Keep the product 100% rigid and undistorted and keep all existing graphics in ${anchorRefLabel} crisp and static, ignore any corner logos or white boxes from product reference images, and do not add new subtitles, watermarks, or split screens.`
                : `Clean 4K studio broadcast look with natural hands holding the product firmly without deforming it. Keep all existing graphics in ${anchorRefLabel} crisp and static, ignore any corner logos or white boxes from product reference images, and do not add new subtitles, watermarks, or split screens.`,
        );
        return lines.join('\n');
    }

    private buildSilentFashionVideoPrompt(params: {
        productName: string;
        anchorFileName?: string;
        actionCue?: string;
        style?: string;
        voice: AffiliateLivestreamVoice;
        motionDirections?: string;
        heldProductInstruction?: string;
        partIndex?: number;
        totalParts?: number;
        visualDirection?: AffiliateVisualDirection;
        styleRefNames?: string[];
    }): string {
        const isStylized = !!params.visualDirection?.isStylized;
        const hasStyleRef = !!(params.styleRefNames && params.styleRefNames.length > 0);
        const activeVideoStyleLock = hasStyleRef
            ? `the EXACT visual art style, linework, shading, texture, color palette, and rendering medium established in ${params.anchorFileName ? `"${params.anchorFileName}"` : 'the Start Frame'} (matching ${params.styleRefNames!.join(', ')} 1:1 — NEVER drift into a different cartoon/3D style or live-action humans)`
            : params.visualDirection!.videoStyleDirective;
        const isWearable = this.isWearableApparelProduct(params.productName || '');
        const productRigidityLock = isWearable
            ? `ABSOLUTE GARMENT ACCURACY LOCK (HIGHEST PRIORITY): Strictly preserve 1:1 the exact garment "${params.productName || 'featured garment'}" from the anchor frame across every single frame — identical colorway, silhouette, cut, neckline/collar, sleeve length, pattern/print, fabric texture, and details. ZERO color shifting, ZERO pattern warping, ZERO silhouette distortion, ZERO adding or removing parts.`
            : `ABSOLUTE PRODUCT ACCURACY & RIGID-BODY LOCK (HIGHEST PRIORITY): Treat "${params.productName || 'the featured product'}" from the anchor frame as a 100% rigid, solid, immutable hero object across EVERY SINGLE FRAME. Preserve 1:1 its exact shape, geometric silhouette, proportions, scale relative to hands, colorway, surface finish, and every structural component (arms, lenses, sensors, buttons, edges, caps, labels). STRICTLY ONE single product unit only — NEVER duplicate/clone a second copy, NEVER warp, bend, melt, shrink, recolor, add/remove parts, or morph into a generic lookalike. Keep all product movement smooth, controlled, and crystal sharp.`;
        const modelPersona = isStylized
            ? params.voice === 'vi-VN-NamMinhNeural'
                ? `a poised, appealing young Vietnamese male animated character (${params.visualDirection!.shortEnglishLabel})`
                : `a poised, appealing young Vietnamese female animated character (${params.visualDirection!.shortEnglishLabel})`
            : params.voice === 'vi-VN-NamMinhNeural'
              ? 'a poised, stylish young Vietnamese male fashion model'
              : 'a poised, stylish young Vietnamese female fashion model';
        const actionText = String(params.actionCue || '').trim();
        const styleText = String(params.style || '').trim().slice(0, 100);
        const motionText = String(params.motionDirections || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
        const heldInstruction = String(params.heldProductInstruction || '').trim();
        const anchorRefLabel = params.anchorFileName
            ? `the anchor image "${params.anchorFileName}"`
            : isStylized
              ? 'the animated showcase anchor image'
              : 'the fashion lookbook anchor image';
        const partLabel =
            params.totalParts && params.totalParts > 1 && typeof params.partIndex === 'number'
                ? ` (Part ${params.partIndex + 1}/${params.totalParts})`
                : '';

        const lines: string[] = isStylized
            ? [
                  `Continuous single-take SILENT stylized product showcase video${partLabel} continuing smoothly from ${anchorRefLabel}.`,
                  `MANDATORY ART STYLE LOCK: Strictly preserve ${activeVideoStyleLock} across every single frame — keeping the exact character design, face, hairstyle, linework, shading, color palette, outfit, product appearance, and background from ${anchorRefLabel} with zero sudden cuts and ZERO morphing into a different style or live-action humans.`,
                  productRigidityLock,
                  `The character (${modelPersona}) moves and poses smoothly at a controlled, steady pace showcasing "${params.productName || 'the featured product'}" while keeping the product clearly visible, solid, and accurately proportioned.`,
              ]
            : [
                  `Continuous single-take SILENT editorial fashion lookbook video${partLabel} continuing smoothly from ${anchorRefLabel}.`,
                  `Preserve the exact model identity, facial features, hairstyle, outfit/garment silhouette, fabric color and texture, environment, lighting, and natural proportions from ${anchorRefLabel} with zero sudden cuts or distortion.`,
                  productRigidityLock,
                  `The fashion model (${modelPersona}) walks, turns, and poses effortlessly at a smooth, controlled pace showcasing "${params.productName || 'the featured fashion outfit'}", keeping the item crisp, faithful, and completely undistorted.`,
              ];
        if (motionText) {
            lines.push(`${isStylized ? 'Character animation & posing beat' : 'Model movement & posing beat'}: ${motionText}`);
        }
        if (heldInstruction) {
            lines.push(heldInstruction);
        }
        if (actionText) {
            lines.push(`Camera & setting direction: ${actionText}.`);
        }
        if (styleText) {
            lines.push(`${isStylized ? 'Visual mood & aesthetic' : 'Fashion aesthetic & mood'}: ${styleText}.`);
        }
        lines.push(
            isStylized
                ? 'CRITICAL SILENT ANIMATION RULE: The animated character MUST REMAIN COMPLETELY SILENT throughout the entire clip. STRICTLY NO speaking, NO talking, NO dialogue, NO lip movement, NO mouth opening to speak, NO voiceover, and NO livestream host gestures. Keep the character\'s mouth naturally closed or softly smiling with expressive eyes and graceful animated motion.'
                : 'CRITICAL SILENT FASHION FILM RULE: The model MUST REMAIN COMPLETELY SILENT throughout the entire clip. STRICTLY NO speaking, NO talking, NO dialogue, NO lip movement, NO mouth opening to talk, NO voiceover, NO livestream host sales gestures, and NO pointing at invisible cart buttons. Keep the model\'s mouth naturally closed or softly relaxed in a calm, confident editorial expression.',
        );
        lines.push(
            isStylized
                ? `${activeVideoStyleLock} with smooth camera tracking or steady framing. Keep the product 100% faithful and undistorted, keep existing backdrop elements consistent with ${anchorRefLabel}, and do not add any subtitles, text overlays, promotional badges, stickers, watermarks, or split screens.`
                : `Clean 4K editorial fashion film look with smooth natural camera tracking or steady lookbook framing. Keep the product 100% faithful and undistorted, keep existing backdrop elements consistent with ${anchorRefLabel}, and do not add any subtitles, text overlays, promotional badges, stickers, watermarks, or split screens.`,
        );
        return lines.join('\n');
    }

    /**
     * Tạo mô tả khóa nhận diện giọng nói nhân vật cố định xuyên suốt mọi phân cảnh/video
     * để Google Flow (Veo) và Mì Tôm AI giữ nguyên 1 chất giọng, độ tuổi, vùng miền và âm học phòng thu đồng nhất.
     */
    buildCharacterVoiceIdentityLock(
        voice?: AffiliateLivestreamVoice | string,
        style?: string,
        isStylized?: boolean,
    ): string {
        const styleLow = String(style || '').toLowerCase();
        const paceNote =
            styleLow.includes('nhanh') || styleLow.includes('chốt đơn') || styleLow.includes('sôi nổi')
                ? 'lively, clear, upbeat natural pace (~1.05x)'
                : styleLow.includes('kể chuyện') || styleLow.includes('tâm sự') || styleLow.includes('trầm')
                  ? 'warm, steady, sincere conversational pace (~1.0x)'
                  : 'clear, confident, friendly conversational pace (~1.0x)';
        const actorRole = isStylized ? 'the animated host character shown in the Start Frame' : 'the host shown in the Start Frame';
        const genderHint =
            voice === 'vi-VN-NamMinhNeural'
                ? 'consistent young Vietnamese voice naturally matching the character in the Start Frame (if male: warm clear mid-range tenor-baritone ~25yo; if female: bright warm clear mid-range voice ~25yo)'
                : 'consistent young Vietnamese voice naturally matching the character in the Start Frame (bright warm clear mid-range voice ~25yo, or warm clear tenor-baritone if the character in the Start Frame is male)';
        return `STRICT CHARACTER VOICE IDENTITY LOCK (MUST REMAIN 100% IDENTICAL ACROSS EVERY SCENE AND CLIP): ${actorRole} ALWAYS speaks with ONE single ${genderHint}, crisp standard Northern Vietnamese Hanoi pronunciation, identical vocal timbre and steady mid-warm pitch across every cut, at a ${paceNote}. Close-mic dry indoor podcast studio acoustics, clean foreground vocal clarity, ZERO room echo, ZERO voice actor change, ZERO accent/pitch/age shift between clips, and ZERO background music or sound effects.`;
    }

    private buildGoogleFlowVideoPrompt(params: {
        isFashionMode: boolean;
        productName: string;
        actionCue?: string;
        scriptBeatText: string;
        heldProductInstruction?: string;
        style?: string;
        voice?: AffiliateLivestreamVoice;
        partIndex: number;
        totalParts: number;
        visualDirection: AffiliateVisualDirection;
        hasStyleRef?: boolean;
    }): string {
        const isStylized = !!params.visualDirection?.isStylized || !!params.hasStyleRef;
        const isWearable = this.isWearableApparelProduct(params.productName || '');
        const beat = String(params.scriptBeatText || '').replace(/\s+/g, ' ').trim().slice(0, 900);
        const cameraCue = String(params.actionCue || '').replace(/\s+/g, ' ').trim().slice(0, 400);
        const heldText = String(params.heldProductInstruction || '').trim();
        const moodText = String(params.style || '').trim().slice(0, 120);
        const partTag = params.totalParts > 1 ? ` (Part ${params.partIndex + 1}/${params.totalParts})` : '';
        const productLabel = String(params.productName || 'the featured product').trim();

        // Khi người dùng đính ảnh Phong cách riêng, TUYỆT ĐỐI không ép nhãn preset (như Pixar/3D) làm chảy nét vẽ của ảnh Start Frame!
        const artStyleLock = params.hasStyleRef
            ? 'the EXACT visual art medium, ink linework/brushstrokes, shading, texture, and color palette already visible in the Start Frame (NEVER soften, smooth, or morph into 3D Pixar CGI or live-action photography)'
            : isStylized
              ? params.visualDirection.videoStyleDirective
              : 'the exact natural photorealistic lighting, camera tone, and color grading of the Start Frame';

        const productFidelityLock = isWearable
            ? `ABSOLUTE PRODUCT ACCURACY LOCK (HIGHEST PRIORITY — COMMERCIAL PRODUCT SHOWCASE): Strictly preserve 1:1 the EXACT garment "${productLabel}" already worn in the Start Frame across EVERY SINGLE FRAME — identical colorway, silhouette, cut, collar/neckline, sleeve length, pattern/print, stitching, and fabric texture. ZERO recoloring, ZERO silhouette warping, ZERO pattern melting, ZERO adding or removing buttons/logos/parts.`
            : `ABSOLUTE PRODUCT ACCURACY & RIGID-BODY LOCK (HIGHEST PRIORITY — COMMERCIAL PRODUCT SHOWCASE): Treat "${productLabel}" shown in the Start Frame as a 100% SOLID, RIGID, IMMUTABLE PHYSICAL HERO PRODUCT across EVERY SINGLE FRAME from start to finish. Strictly preserve 1:1 its EXACT shape, proportions, physical scale relative to hands/body, EXACT original colorway & accents, surface material, and EVERY structural component (arms/propellers/lenses/sensors/buttons/edges/caps/controller/markings). SINGLE PRODUCT INSTANCE ONLY: NEVER duplicate, clone, or spawn a second copy of the product (never hold one copy while another copy floats or flies!). ZERO DEFORMATION: STRICTLY FORBIDDEN to warp, bend, melt, shrink, inflate, recolor, add/remove parts, or morph it into a different generic product.`;

        const lines: string[] = [
            `START FRAME CONTINUITY & ART STYLE LOCK${partTag}: Animate smoothly in ONE continuous shot directly from the attached Start Frame. Preserve 100% verbatim the EXACT character (face, hair, outfit, accessories), environment, lighting, and ${artStyleLock} — ZERO character swap, ZERO outfit change, ZERO style drift, ZERO sudden cuts.`,
            productFidelityLock,
        ];

        if (params.isFashionMode) {
            if (beat) {
                lines.push(
                    `SCRIPTED ACTION TO PERFORM (EXECUTE SMOOTHLY AT CONTROLLED PRODUCT-SAFE PACE so the product stays rigid, sharp, and undistorted — avoid chaotic wild tossing, abrupt rapid spins, or hand-occlusion swaps that break geometry): ${beat}`,
                );
            }
            if (cameraCue) {
                lines.push(`CAMERA & SETTING DIRECTION: ${cameraCue}`);
            }
            if (heldText) {
                lines.push(heldText);
            }
            if (moodText && !params.hasStyleRef) {
                lines.push(`VISUAL MOOD: ${moodText}`);
            }
            lines.push(
                isStylized
                    ? `STYLE & SILENT RULE: Lock ${artStyleLock} on every frame. The character stays completely silent (mouth closed or smiling gently, NO talking, NO speaking, NO lip movement, NO voiceover). Keep the product crystal-sharp and undistorted throughout. No subtitles, no text overlays, no watermarks.`
                    : 'SILENT LOOKBOOK RULE: Smooth, steady editorial movement keeping the product/garment 100% faithful and undistorted. The model stays completely silent (mouth closed or relaxed gentle smile, NO talking, NO speaking, NO lip movement, NO voiceover). No subtitles, no text overlays, no watermarks.',
            );
        } else {
            lines.push(
                this.buildCharacterVoiceIdentityLock(params.voice, params.style, isStylized),
            );
            if (beat) {
                const safeSpeech = beat.replace(/["“”]/g, "'");
                lines.push(
                    `SPOKEN VIETNAMESE DIALOGUE (spoken verbatim by the EXACT SAME locked speaker voice above with natural synchronized lip movement, no extra words): "${safeSpeech}"`,
                );
            }
            if (cameraCue) {
                lines.push(
                    `ACTION, PRODUCT SHOWCASE & CAMERA (handle the product smoothly and steadily so its exact shape, colorway, and details remain 100% rigid and undistorted): ${cameraCue}`,
                );
            }
            if (heldText) {
                lines.push(heldText);
            }
            if (moodText && !params.hasStyleRef) {
                lines.push(`PRESENTATION MOOD: ${moodText}`);
            }
            lines.push(
                isStylized
                    ? `STYLE & FINISH: Lock ${artStyleLock} on every frame. Keep the product 100% faithful and undistorted. After finishing the exact dialogue above, stop speaking with a warm smile and continue steady product gestures until the clip ends. No added subtitles or watermarks.`
                    : 'FINISH: Keep the studio framing, lighting, and exact product geometry/colorway 100% consistent with the Start Frame. After finishing the exact dialogue above, stop speaking with a warm smile and continue steady product showcase gestures until the clip ends. No added subtitles or watermarks.',
            );
        }

        return lines.join('\n');
    }

    private async saveGeneratedVideoOutput(
        base64Video: string,
        fallbackRemoteUrl: string | null | undefined,
        username: string,
        uuid: string,
        sceneIndex: number,
        tag: 'lipsync' | 'fashion' = 'lipsync',
        customFileName?: string,
    ): Promise<{ videoUrl: string; localPath: string; fileName: string }> {
        const fileName =
            String(customFileName || '').trim() ||
            `scene_${String(sceneIndex + 1).padStart(2, '0')}_${tag}_${Date.now()}.mp4`;
        let rawB64 = String(base64Video || '').trim();
        if (rawB64.startsWith('data:')) {
            rawB64 = rawB64.split(',')[1] || '';
        }

        const electron = (window as any).electron;
        if (rawB64 && electron?.saveBase64) {
            const saveRes = await electron.saveBase64({
                base64: rawB64,
                fileName,
                customDataSubDir: `tts/${username || 'admin'}/${uuid}`,
            });
            if (saveRes?.success && saveRes.path) {
                return {
                    videoUrl: this.toElectronMediaUrl(saveRes.path),
                    localPath: saveRes.path,
                    fileName,
                };
            }
        }

        if (rawB64) {
            try {
                const binary = atob(rawB64);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                }
                const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
                return { videoUrl: blobUrl, localPath: '', fileName };
            } catch (_) {}
        }

        if (fallbackRemoteUrl) {
            return { videoUrl: fallbackRemoteUrl, localPath: '', fileName };
        }

        throw new Error('Không thể lưu tệp video đầu ra sau khi Mì Tôm AI hoàn tất.');
    }

    /**
     * Dựng video bằng Google Flow (Web Tools) cho duy nhất 1 câu thoại / 1 nhịp chuyển động.
     * Lưu tệp MP4 vĩnh viễn vào thư mục dự án ngay khi Flow hoàn tất để gắn trực tiếp vào câu thoại,
     * giúp các câu thoại đã thành công không bao giờ bị mất nếu câu tiếp theo gặp lỗi giữa chừng.
     */
    async generateSingleSubtitleFlowVideo(
        params: GenerateSingleSubtitleFlowVideoParams,
    ): Promise<GenerateSingleSubtitleFlowVideoResult> {
        const isFashionMode = params.videoMode === 'fashion_model';
        const cleanText = String(params.subtitle?.text || '').trim();
        if (!cleanText) {
            throw new Error(
                isFashionMode
                    ? 'Nhịp chuyển động này chưa có mô tả để dựng video.'
                    : 'Câu thoại này chưa có nội dung để dựng video.',
            );
        }

        const report = (msg: string) => {
            try {
                params.onStatus?.(msg);
            } catch (_) {}
        };

        if (params.isCancelled?.()) {
            throw new Error('Đã hủy tiến trình dựng video bằng Google Flow.');
        }

        const visualDir = this.resolveVisualDirection(
            params.visualStyle,
            params.backdropCustomPrompt,
            params.scene?.actionCue,
            params.referenceImages,
        );
        const styleRefItems = (Array.isArray(params.referenceImages) ? params.referenceImages : []).filter(
            (r) => r?.role === 'style' && r?.dataUrl,
        );

        report('Đang chuẩn bị ảnh khung hình bắt đầu cho Google Flow...');
        const resolvedAnchor = await this.resolveImageUrlToBase64(params.anchorImageUrl);
        if (!resolvedAnchor?.base64) {
            throw new Error(
                isFashionMode
                    ? 'Chưa có ảnh khung nền hoặc khung hình nối tiếp hợp lệ để dựng video người mẫu.'
                    : 'Chưa có ảnh khung nền hoặc khung hình nối tiếp hợp lệ để dựng video nhân vật.',
            );
        }

        const heldLabel = String(params.subtitle?.heldProductLabel || '').trim();
        const heldInstruction = heldLabel
            ? isFashionMode
                ? `Featured item styling focus: Naturally showcase the specific item (${heldLabel}) as the ${visualDir.isStylized ? 'animated character' : 'model'} moves, turns, and poses smoothly without talking.`
                : `Product showcase in hand: The ${visualDir.isStylized ? 'animated host' : 'host'} naturally holds up and showcases the specific product variant (${heldLabel}) clearly toward the camera while speaking.`
            : '';

        const totalParts = Math.max(1, Number(params.totalSubtitlesInScene) || (params.scene?.subtitles?.length || 1));
        const prompt = this.buildGoogleFlowVideoPrompt({
            isFashionMode,
            productName: params.product?.product_name || '',
            actionCue: params.scene?.actionCue,
            scriptBeatText: cleanText,
            heldProductInstruction: heldInstruction,
            style: params.style,
            voice: params.voice,
            partIndex: params.subtitleIndex,
            totalParts,
            visualDirection: visualDir,
            hasStyleRef: styleRefItems.length > 0,
        });

        const flowRefs: FlowReferenceImageInput[] = [
            {
                base64: resolvedAnchor.base64,
                mimeType: resolvedAnchor.mimeType || 'image/png',
                fileName: `s${params.sceneIndex + 1}_c${params.subtitleIndex + 1}_start.png`,
            },
        ];

        const productProjectKey =
            String(params.product?.offer_id || '').trim() ||
            String(params.uuid || '').trim() ||
            String(params.product?.product_name || '').trim();
        const productProjectName =
            String(params.product?.product_name || '').trim() || 'AI.Type Product';

        const plannedSec = Math.max(2, Math.min(10, Number(params.subtitle?.duration) || 6));
        report(`Đang gửi câu ${params.subtitleIndex + 1} (${plannedSec}s) sang Google Flow...`);

        const flowVid = await this._googleFlowService.generateVideo({
            prompt,
            aspectRatio: params.aspectRatio,
            referenceImages: flowRefs,
            videoSubMode: 'frames',
            projectKey: productProjectKey,
            projectName: productProjectName,
            savedProjectUrl: params.flowProjectUrl || undefined,
            onStatus: (msg) => report(msg),
            isCancelled: params.isCancelled,
        });

        const electronApi = (window as any).electron;
        let finalVideoBase64 = '';
        if (flowVid.localPath) {
            try {
                const readRes = await (electronApi?.readFileBase64
                    ? electronApi.readFileBase64(flowVid.localPath)
                    : electronApi?.invoke?.('read-file-base64', { filePath: flowVid.localPath }));
                if (typeof readRes === 'string') {
                    finalVideoBase64 = readRes;
                } else if (readRes?.base64) {
                    finalVideoBase64 = readRes.base64;
                } else if (readRes?.data) {
                    finalVideoBase64 = readRes.data;
                }
            } catch (_) {}
        }

        const customFileName = `scene_${String(params.sceneIndex + 1).padStart(2, '0')}_sub_${String(params.subtitleIndex + 1).padStart(2, '0')}_flow_${Date.now()}.mp4`;
        report('Đang lưu tệp video từ Google Flow vào câu thoại...');

        let saved: { videoUrl: string; localPath: string; fileName: string };
        if (finalVideoBase64) {
            saved = await this.saveGeneratedVideoOutput(
                finalVideoBase64,
                flowVid.videoUrl || null,
                params.username,
                params.uuid,
                params.sceneIndex,
                isFashionMode ? 'fashion' : 'lipsync',
                customFileName,
            );
        } else if (flowVid.localPath) {
            saved = {
                videoUrl: this.toElectronMediaUrl(flowVid.localPath),
                localPath: flowVid.localPath,
                fileName: customFileName,
            };
        } else if (flowVid.videoUrl) {
            saved = {
                videoUrl: flowVid.videoUrl,
                localPath: '',
                fileName: customFileName,
            };
        } else {
            throw new Error('Google Flow đã tạo xong nhưng không lấy được đường dẫn tệp video.');
        }

        let finalDurationSec = Number(flowVid.durationSec) || plannedSec;
        if (saved.localPath && electronApi?.getMediaDuration) {
            try {
                const probe = await electronApi.getMediaDuration(saved.localPath);
                const d = typeof probe === 'number' ? probe : Number(probe?.duration || 0);
                if (d > 0.3 && isFinite(d)) finalDurationSec = d;
            } catch (_) {}
        }

        return {
            videoUrl: saved.videoUrl,
            localPath: saved.localPath,
            fileName: saved.fileName,
            durationSec: Math.max(1, Math.round(finalDurationSec)),
            modelUsed: 'Google Flow (Web Tools)',
            ...(flowVid.projectUrl
                ? {
                      flowProjectUrl: flowVid.projectUrl,
                      flowProjectName: flowVid.projectName || productProjectName,
                  }
                : {}),
        };
    }

    /**
     * Dựng video nhân vật đọc toàn bộ lời thoại trong 1 phân cảnh với chuyển động khớp miệng bằng Mì Tôm AI.
     * - Tự động khớp độ dài video theo toàn bộ số lượng câu thoại của cảnh.
     * - Nếu bật Giọng đọc TTS: tạo audio TTS từng câu rồi điều phối Seedance AI Avatar Lip-Sync khớp 100% khẩu hình và độ dài audio.
     * - Nếu tắt Giọng đọc TTS: yêu cầu Mì Tôm AI tạo trực tiếp giọng tiếng Việt + khẩu hình khớp miệng, tự nối chuỗi mượt qua FFmpeg khi tổng thời lượng lời thoại dài hơn giới hạn 1 lượt của model.
     */
    async generateSceneLipSyncVideo(
        params: GenerateSceneLipSyncVideoParams,
    ): Promise<GenerateSceneLipSyncVideoResult> {
        const useGoogleFlow = params.mediaEngine === 'google_flow';
        if (!useGoogleFlow && !this.isMitomAiEnabled()) {
            throw new Error('Vui lòng bật Mì Tôm AI và cấu hình URL + API Key trong mục Cài đặt trước khi dựng video.');
        }

        const isFashionMode = params.videoMode === 'fashion_model';
        const visualDir = this.resolveVisualDirection(
            params.visualStyle,
            params.backdropCustomPrompt,
            params.scene?.actionCue,
            params.referenceImages,
        );
        const styleRefItems = (Array.isArray(params.referenceImages) ? params.referenceImages : []).filter(
            (r) => r?.role === 'style' && r?.dataUrl,
        );
        const styleRefNames = styleRefItems.map((r) => r.name).filter(Boolean);
        const activeSubs = (params.scene?.subtitles || []).filter((s) => String(s?.text || '').trim().length > 0);
        if (activeSubs.length === 0) {
            throw new Error(
                isFashionMode
                    ? 'Phân cảnh chưa có mô tả chuyển động người mẫu để dựng video.'
                    : 'Phân cảnh chưa có lời thoại để dựng video.',
            );
        }

        const report = (msg: string) => {
            try {
                params.onStatus?.(msg);
            } catch (_) {}
        };

        // 1. Chuẩn bị ảnh neo khung hình đầu tiên (người mẫu / nhân vật + sản phẩm)
        report(
            isFashionMode
                ? 'Đang chuẩn bị ảnh người mẫu và trang phục...'
                : 'Đang chuẩn bị ảnh nhân vật và sản phẩm...',
        );
        const resolvedAnchor = await this.resolveImageUrlToBase64(params.anchorImageUrl);
        if (!resolvedAnchor?.base64) {
            throw new Error(
                isFashionMode
                    ? 'Chưa có ảnh khung nền hoặc ảnh trang phục hợp lệ để dựng video người mẫu.'
                    : 'Chưa có ảnh khung nền hoặc ảnh sản phẩm hợp lệ để dựng video nhân vật.',
            );
        }
        const anchorDataUri = `data:${resolvedAnchor.mimeType || 'image/png'};base64,${resolvedAnchor.base64}`;

        const electronApi = (window as any).electron;
        const configuredModel = (this._genaiService.umodelverseVideoModel || '').trim();
        const isConfiguredSeedance2 = supportsMultimodalAudioVideo(configuredModel);
        const fullDialogue = activeSubs
            .map((s) => String(s.text || '').trim())
            .filter(Boolean)
            .join(' ');

        const shouldUseTtsAudio = !isFashionMode && !!(params.useTts && params.voice && params.voice !== 'none' && electronApi?.invoke);

        // Thu thập ảnh sản phẩm cụ thể nhân vật sẽ cầm lên trong cảnh (từ chọn thủ công hoặc xoay vòng thông minh theo danh sách ảnh sản phẩm)
        const anchorFileName =
            String(params.anchorImageFileName || '').trim() ||
            this.extractCleanFileName(params.anchorImageUrl, `livestream_backdrop_${params.aspectRatio.replace(':', 'x')}.png`);
        const fileNameMap = params.productImageFileNames || {};
        const galleryImgs = (params.productImages || []).filter((u) => !!String(u || '').trim());
        const collectHeldItemsForSubs = (subs: AffiliateLivestreamSubtitle[]) => {
            const seenUrls = new Set<string>();
            const items: Array<{ url: string; index: number; fileName: string; label: string }> = [];
            for (let i = 0; i < subs.length; i++) {
                const sub = subs[i];
                let url = String(sub?.heldProductImageUrl || '').trim();
                let index = Number(sub?.heldProductImageIndex) || 0;
                if (url) {
                    const idxInGallery = galleryImgs.indexOf(url);
                    if (idxInGallery >= 0) index = idxInGallery + 1;
                    else if (!index) index = 1;
                } else if (galleryImgs.length > 0) {
                    const autoIdx = (params.sceneIndex * 2 + i) % galleryImgs.length;
                    url = galleryImgs[autoIdx];
                    index = autoIdx + 1;
                }
                if (!url || seenUrls.has(url)) continue;
                seenUrls.add(url);
                const resolvedIndex = Math.max(1, index);
                const fileName =
                    String(fileNameMap[url] || '').trim() ||
                    this.extractCleanFileName(url, `product_${String(resolvedIndex).padStart(2, '0')}.jpg`);
                items.push({
                    url,
                    index: resolvedIndex,
                    fileName,
                    label: String(sub?.heldProductLabel || '').trim(),
                });
            }
            return items;
        };

        const sceneHeldItems = collectHeldItemsForSubs(activeSubs);

        // Đường dẫn Google Flow (Web Tools): dựng lần lượt từng đoạn <= 10s, tự nối khung hình cuối rồi ghép FFmpeg
        if (useGoogleFlow) {
            const maxClipSec = 10;
            const segmentGroups: Array<{ subs: AffiliateLivestreamSubtitle[]; plannedSec: number }> = [];
            let curSubs: AffiliateLivestreamSubtitle[] = [];
            let curSec = 0;
            for (const sub of activeSubs) {
                const d = Math.max(2, Math.min(maxClipSec, Number(sub.duration) || 6));
                if (curSubs.length > 0 && curSec + d > maxClipSec) {
                    segmentGroups.push({ subs: curSubs, plannedSec: curSec });
                    curSubs = [sub];
                    curSec = d;
                } else {
                    curSubs.push(sub);
                    curSec += d;
                }
            }
            if (curSubs.length > 0) {
                segmentGroups.push({ subs: curSubs, plannedSec: curSec });
            }

            const totalPlannedSec = segmentGroups.reduce((sum, g) => sum + g.plannedSec, 0);
            const collectedSegments: Array<{ videoSource: string; trimDuration: number }> = [];
            let currentFrameBase64 = resolvedAnchor.base64;
            let currentFrameMime = resolvedAnchor.mimeType || 'image/png';
            const productProjectKey =
                String(params.product?.offer_id || '').trim() ||
                String(params.uuid || '').trim() ||
                String(params.product?.product_name || '').trim();
            const productProjectName =
                String(params.product?.product_name || '').trim() || 'AI.Type Product';
            let activeFlowProjectUrl = params.flowProjectUrl || '';
            let activeFlowProjectName = productProjectName;

            for (let gIdx = 0; gIdx < segmentGroups.length; gIdx++) {
                if (params.isCancelled?.()) {
                    throw new Error('Đã hủy tiến trình dựng video bằng Google Flow.');
                }
                const grp = segmentGroups[gIdx];
                const segDialogue = grp.subs
                    .map((s) => String(s.text || '').trim())
                    .filter(Boolean)
                    .join(' ');
                const segHeldItems = collectHeldItemsForSubs(grp.subs);
                const grpHeldLabels = grp.subs
                    .map((s) => String(s?.heldProductLabel || '').trim())
                    .filter(Boolean);
                const uniqueGrpHeldLabels = Array.from(new Set(grpHeldLabels));
                const segHeldInstruction =
                    uniqueGrpHeldLabels.length > 0
                        ? isFashionMode
                            ? `Featured item styling focus: Naturally showcase the specific item (${uniqueGrpHeldLabels.join(', ')}) as the ${visualDir.isStylized ? 'animated character' : 'model'} moves, turns, and poses smoothly without talking.`
                            : `Product showcase in hand: The ${visualDir.isStylized ? 'animated host' : 'host'} naturally holds up and showcases the specific product variant (${uniqueGrpHeldLabels.join(', ')}) clearly toward the camera while speaking.`
                        : '';

                const segPrompt = this.buildGoogleFlowVideoPrompt({
                    isFashionMode,
                    productName: params.product?.product_name || '',
                    actionCue: params.scene.actionCue,
                    scriptBeatText: segDialogue,
                    heldProductInstruction: segHeldInstruction,
                    style: params.style,
                    voice: params.voice,
                    partIndex: gIdx,
                    totalParts: segmentGroups.length,
                    visualDirection: visualDir,
                    hasStyleRef: styleRefItems.length > 0,
                });

                // Chế độ Frames (Khung hình): khóa chặt ảnh Bắt đầu = fashion_backdrop (đoạn 1) hoặc khung hình cuối đoạn trước (đoạn 2, 3...)
                const flowRefs: FlowReferenceImageInput[] = [
                    {
                        base64: currentFrameBase64,
                        mimeType: currentFrameMime,
                        fileName: `s${params.sceneIndex + 1}_p${gIdx + 1}_start.png`,
                    },
                ];

                const prefix =
                    segmentGroups.length > 1
                        ? `[Google Flow · Đoạn ${gIdx + 1}/${segmentGroups.length}] `
                        : '[Google Flow] ';
                report(`${prefix}Đang khóa khung hình bắt đầu và dựng video (${grp.plannedSec}s)...`);

                const flowVid = await this._googleFlowService.generateVideo({
                    prompt: segPrompt,
                    aspectRatio: params.aspectRatio,
                    referenceImages: flowRefs,
                    videoSubMode: 'frames',
                    projectKey: productProjectKey,
                    projectName: productProjectName,
                    savedProjectUrl: activeFlowProjectUrl || undefined,
                    onStatus: (msg) => report(`${prefix}${msg}`),
                    isCancelled: params.isCancelled,
                });
                if (flowVid.projectUrl) activeFlowProjectUrl = flowVid.projectUrl;
                if (flowVid.projectName) activeFlowProjectName = flowVid.projectName;

                collectedSegments.push({
                    videoSource: flowVid.localPath,
                    trimDuration: grp.plannedSec,
                });

                // Trích khung hình cuối của đoạn vừa tạo để nối liền mạch sang đoạn kế tiếp
                if (gIdx < segmentGroups.length - 1 && flowVid.localPath && electronApi?.probeAndExtractFrame) {
                    try {
                        const frameRes = await electronApi.probeAndExtractFrame({
                            videoSource: flowVid.localPath,
                        });
                        if (frameRes?.success && frameRes.frameDataUri) {
                            const commaIdx = frameRes.frameDataUri.indexOf(',');
                            if (commaIdx > 0) {
                                currentFrameBase64 = frameRes.frameDataUri.slice(commaIdx + 1);
                                currentFrameMime = 'image/png';
                            }
                        }
                    } catch (_) {}
                }
            }

            let finalVideoBase64 = '';
            let finalDurationSec = totalPlannedSec;

            if (collectedSegments.length > 1 && electronApi?.composeAvatarVideo) {
                report(`Đang ghép liền mạch ${collectedSegments.length} đoạn video từ Google Flow...`);
                const composed = await electronApi.composeAvatarVideo({
                    segments: collectedSegments,
                    audioSources: [],
                    targetDurationSec: totalPlannedSec,
                });
                if (composed?.success && composed.base64) {
                    finalVideoBase64 = composed.base64;
                    if (Number(composed.duration) > 0) finalDurationSec = Number(composed.duration);
                }
            }

            if (!finalVideoBase64 && collectedSegments[0]?.videoSource) {
                const singlePath = collectedSegments[0].videoSource;
                const readRes = await (electronApi?.readFileBase64
                    ? electronApi.readFileBase64(singlePath)
                    : electronApi?.invoke?.('read-file-base64', { filePath: singlePath }));
                if (typeof readRes === 'string') {
                    finalVideoBase64 = readRes;
                } else if (readRes?.base64) {
                    finalVideoBase64 = readRes.base64;
                } else if (readRes?.data) {
                    finalVideoBase64 = readRes.data;
                }
            }

            report('Đang lưu tệp video từ Google Flow...');
            const saved = await this.saveGeneratedVideoOutput(
                finalVideoBase64,
                null,
                params.username,
                params.uuid,
                params.sceneIndex,
                isFashionMode ? 'fashion' : 'lipsync',
            );

            if (saved.localPath && electronApi?.getMediaDuration) {
                try {
                    const probe = await electronApi.getMediaDuration(saved.localPath);
                    const d = typeof probe === 'number' ? probe : Number(probe?.duration || 0);
                    if (d > 0.3 && isFinite(d)) finalDurationSec = d;
                } catch (_) {}
            }

            return {
                videoUrl: saved.videoUrl,
                localPath: saved.localPath,
                fileName: saved.fileName,
                durationSec: Math.max(1, Math.round(finalDurationSec)),
                modelUsed: 'Google Flow (Web Tools)',
                ...(activeFlowProjectUrl
                    ? { flowProjectUrl: activeFlowProjectUrl, flowProjectName: activeFlowProjectName }
                    : {}),
            };
        }

        // 2. Đường dẫn Ưu tiên A: Bật TTS -> Tạo audio từng câu thoại -> Seedance AI Avatar Lip-Sync khớp 100% khẩu hình + độ dài toàn bộ lời thoại
        if (shouldUseTtsAudio) {
            const audioRefs: Array<{ referenceType: string; audioUrl: string; mimeType: string }> = [];
            let measuredTotalAudioSec = 0;
            const subPath = `${params.username || 'admin'}/${params.uuid}`;

            for (let i = 0; i < activeSubs.length; i++) {
                const sub = activeSubs[i];
                const cleanText = String(sub.text || '').trim();
                const hash = `${params.voice}::${cleanText}`;
                report(`Đang tạo giọng đọc TTS câu ${i + 1}/${activeSubs.length} để khớp miệng...`);

                if (!sub.audioUrl || sub.voiceHash !== hash) {
                    const filename = `s${String(params.sceneIndex + 1).padStart(2, '0')}_l${String(i + 1).padStart(2, '0')}_vid_${Date.now().toString(36)}`;
                    const ttsRes = await electronApi.invoke('tts-generate', {
                        text: cleanText,
                        voice: params.voice,
                        rate: 1.05,
                        pitch: 0,
                        filename,
                        username: subPath,
                    });
                    if (ttsRes && ttsRes.success !== false && (ttsRes.url || ttsRes.filePath)) {
                        const rawPath = String(ttsRes.url || ttsRes.filePath);
                        sub.audioUrl = this.toElectronMediaUrl(rawPath);
                        sub.voiceHash = hash;
                        if (electronApi.getMediaDuration) {
                            try {
                                const durRes = await electronApi.getMediaDuration(ttsRes.filePath || rawPath);
                                const d = typeof durRes === 'number' ? durRes : Number(durRes?.duration || 0);
                                if (d > 0.3 && isFinite(d)) {
                                    sub.duration = Math.max(1, Math.min(this.MAX_SCENE_DURATION_SEC, Math.round(d)));
                                    measuredTotalAudioSec += d;
                                }
                            } catch (_) {}
                        }
                    }
                } else {
                    measuredTotalAudioSec += Number(sub.duration) || this.estimateSpeechDurationSec(cleanText);
                }

                if (sub.audioUrl) {
                    audioRefs.push({
                        referenceType: 'REFERENCE_AUDIO',
                        audioUrl: sub.audioUrl,
                        mimeType: 'audio/mpeg',
                    });
                }
            }

            if (audioRefs.length > 0) {
                const targetModel = isConfiguredSeedance2 ? configuredModel : 'doubao-seedance-2-5-260628-global';
                const estTotalSec =
                    measuredTotalAudioSec > 0
                        ? measuredTotalAudioSec
                        : activeSubs.reduce((acc, s) => acc + (Number(s.duration) || 5), 0);

                // Giải mã tối đa 1 ảnh mẫu phong cách (nếu người dùng đính kèm) để khóa đồng nhất nét vẽ/phong cách hoạt hình
                const resolvedStyleRefs: Array<{ dataUri: string; name: string }> = [];
                for (const sRef of styleRefItems.slice(0, 1)) {
                    try {
                        const resStyle = await this.resolveImageUrlToBase64(sRef.dataUrl);
                        if (resStyle?.base64) {
                            const dataUri = `data:${resStyle.mimeType || sRef.mimeType || 'image/jpeg'};base64,${resStyle.base64}`;
                            if (dataUri !== anchorDataUri) {
                                resolvedStyleRefs.push({ dataUri, name: sRef.name || 'style_ref.jpg' });
                            }
                        }
                    } catch (_) {}
                }

                // Giải mã tối đa 2 ảnh sản phẩm cụ thể nhân vật cần cầm lên để truyền làm ảnh tham chiếu qua reference_image
                const maxHeldRefs = resolvedStyleRefs.length > 0 ? 2 : 2;
                const resolvedHeldProductRefs: Array<{ dataUri: string; index: number; fileName: string; label: string }> = [];
                for (const item of sceneHeldItems.slice(0, maxHeldRefs)) {
                    if (item.url === params.anchorImageUrl) continue;
                    try {
                        const resImg = await this.resolveImageUrlToBase64(item.url);
                        if (resImg?.base64) {
                            const dataUri = `data:${resImg.mimeType || 'image/jpeg'};base64,${resImg.base64}`;
                            if (dataUri !== anchorDataUri) {
                                resolvedHeldProductRefs.push({
                                    dataUri,
                                    index: item.index,
                                    fileName: item.fileName,
                                    label: item.label,
                                });
                            }
                        }
                    } catch (_) {}
                }

                let heldProductInstruction = '';
                if (resolvedHeldProductRefs.length > 0) {
                    const descList = resolvedHeldProductRefs
                        .map((ref) => {
                            const detail = ref.label ? ` (${ref.label})` : '';
                            return `"${ref.fileName}"${detail}`;
                        })
                        .join(' and ');
                    heldProductInstruction = visualDir.isStylized
                        ? `Product in hand: The animated presenter naturally picks up and holds the physical product item from ${descList} rendered seamlessly in the exact same ${visualDir.shortEnglishLabel} art style, keeping accurate colors and shape without copying any corner logos, white stickers, text overlays, or reverting to photorealism.`
                        : `Product in hand: The presenter naturally picks up and holds only the physical product item from ${descList} toward the camera showing accurate colors, shape, and fabric texture, without copying any corner logos, white stickers, text overlays, or background elements from ${descList} onto the livestream frame.`;
                }

                report(
                    visualDir.isStylized
                        ? `Đang dựng video ${visualDir.labelVi} khớp miệng ~${Math.round(estTotalSec)}s (${activeSubs.length} câu thoại) bằng Mì Tôm AI (${targetModel})...`
                        : `Đang dựng video khớp miệng ~${Math.round(estTotalSec)}s (${activeSubs.length} câu thoại) bằng Mì Tôm AI (${targetModel})...`,
                );

                const basePrompt = this.buildLivestreamLipSyncBasePrompt({
                    productName: params.product?.product_name || '',
                    anchorFileName,
                    actionCue: params.scene.actionCue,
                    phase: params.scene.phase,
                    style: params.style,
                    styleDescription: params.styleDescription,
                    voice: params.voice,
                    heldProductInstruction,
                    includeDirectSpeechRule: false,
                    visualDirection: visualDir,
                    styleRefNames,
                });

                const referenceImages: any[] =
                    resolvedHeldProductRefs.length > 0 || resolvedStyleRefs.length > 0
                        ? [
                              {
                                  referenceType: 'CHARACTER_REFERENCE',
                                  image: { imageBytes: anchorDataUri },
                              },
                              ...resolvedHeldProductRefs.map((ref) => ({
                                  referenceType: 'CHARACTER_REFERENCE',
                                  image: { imageBytes: ref.dataUri },
                              })),
                              ...resolvedStyleRefs.map((ref) => ({
                                  referenceType: 'STYLE_REFERENCE',
                                  characterName: ref.name,
                                  image: { imageBytes: ref.dataUri },
                              })),
                              ...audioRefs,
                          ]
                        : [
                              {
                                  referenceType: 'START_FRAME',
                                  image: { imageBytes: anchorDataUri },
                              },
                              ...audioRefs,
                          ];

                const outMeta: { url?: string | null; duration?: number; avatarDialogueText?: string } = {
                    url: null,
                    duration: 0,
                    avatarDialogueText: fullDialogue,
                };

                const videoBase64 = await this._genaiService.generateVideoUModelverse(
                    basePrompt,
                    params.aspectRatio,
                    referenceImages,
                    Math.max(4, Math.ceil(estTotalSec)),
                    undefined,
                    targetModel,
                    '720p',
                    outMeta,
                );

                report('Đang lưu tệp video đã dựng...');
                const saved = await this.saveGeneratedVideoOutput(
                    videoBase64,
                    outMeta.url,
                    params.username,
                    params.uuid,
                    params.sceneIndex,
                );

                let finalDuration = Number(outMeta.duration) || estTotalSec;
                if (saved.localPath && electronApi?.getMediaDuration) {
                    try {
                        const probe = await electronApi.getMediaDuration(saved.localPath);
                        const d = typeof probe === 'number' ? probe : Number(probe?.duration || 0);
                        if (d > 0.3 && isFinite(d)) finalDuration = d;
                    } catch (_) {}
                }

                return {
                    videoUrl: saved.videoUrl,
                    localPath: saved.localPath,
                    fileName: saved.fileName,
                    durationSec: Math.max(1, Math.round(finalDuration)),
                    modelUsed: targetModel,
                };
            }
        }

        // 3. Đường dẫn B:
        //    - Chế độ Người mẫu thời trang không thoại: Dựng video chuyển động người mẫu mượt mà, tắt hoàn toàn âm thanh/thoại (generateAudio: false), tôn trọng đúng thời lượng hình ảnh.
        //    - Chế độ Livestream tắt TTS: Dựng trực tiếp giọng nói + khớp miệng bằng Mì Tôm AI.
        const targetModel = configuredModel || 'doubao-seedance-2-5-260628-global';
        const maxClipSec = this.getMaxSingleClipSecForModel(targetModel);

        // Gom các nhịp chuyển động / câu thoại nối tiếp vào các phân đoạn <= maxClipSec
        const segmentGroups: Array<{ subs: AffiliateLivestreamSubtitle[]; texts: string[]; durationSec: number }> = [];
        let curSubs: AffiliateLivestreamSubtitle[] = [];
        let curTexts: string[] = [];
        let curDur = 0;

        for (const sub of activeSubs) {
            const t = String(sub.text || '').trim();
            let d: number;
            if (isFashionMode) {
                const visualDur = Math.round(Number(sub.duration) || Math.min(6, maxClipSec));
                d = Math.max(1, Math.min(maxClipSec, visualDur));
            } else {
                const estSpeech = this.estimateSpeechDurationSec(t, maxClipSec);
                const configuredDur = Math.round(Number(sub.duration) || estSpeech);
                // Không kéo giãn đoạn clip dài hơn thời gian nói thực tế quá 1 giây để tránh AI lặp lại câu thoại
                d = Math.max(1, Math.min(maxClipSec, Math.min(configuredDur, estSpeech + 1)));
            }
            if (curTexts.length > 0 && curDur + d > maxClipSec) {
                segmentGroups.push({ subs: curSubs, texts: curTexts, durationSec: curDur });
                curSubs = [sub];
                curTexts = [t];
                curDur = Math.min(maxClipSec, d);
            } else {
                curSubs.push(sub);
                curTexts.push(t);
                curDur += d;
            }
        }
        if (curTexts.length > 0) {
            segmentGroups.push({ subs: curSubs, texts: curTexts, durationSec: curDur });
        }

        const totalPlannedSec = segmentGroups.reduce((acc, g) => acc + g.durationSec, 0);
        let currentFrameInput = anchorDataUri;
        const collectedSegments: Array<{ videoSource: string; trimDuration: number }> = [];
        let singleRemoteUrl: string | null = null;

        for (let gIdx = 0; gIdx < segmentGroups.length; gIdx++) {
            const grp = segmentGroups[gIdx];
            const reqDur = Math.max(4, Math.min(maxClipSec, Math.round(grp.durationSec)));
            const segDialogue = grp.texts.join(' ');
            const partSuffix =
                segmentGroups.length > 1 ? ` (phần ${gIdx + 1}/${segmentGroups.length} · ${reqDur}s)` : ` (${reqDur}s)`;

            report(
                isFashionMode
                    ? visualDir.isStylized
                        ? `Đang dựng video ${visualDir.labelVi} không thoại${partSuffix} (${activeSubs.length} nhịp chuyển động) bằng Mì Tôm AI (${targetModel})...`
                        : `Đang dựng video người mẫu thời trang không thoại${partSuffix} (${activeSubs.length} nhịp chuyển động) bằng Mì Tôm AI (${targetModel})...`
                    : visualDir.isStylized
                      ? `Đang dựng video ${visualDir.labelVi} khớp miệng${partSuffix} cho ${activeSubs.length} câu thoại bằng Mì Tôm AI (${targetModel})...`
                      : `Đang dựng video khớp miệng${partSuffix} cho ${activeSubs.length} câu thoại bằng Mì Tôm AI (${targetModel})...`,
            );

            const grpHeldLabels = grp.subs
                .map((s) => String(s?.heldProductLabel || '').trim())
                .filter(Boolean);
            const uniqueGrpHeldLabels = Array.from(new Set(grpHeldLabels));
            const segHeldInstruction =
                uniqueGrpHeldLabels.length > 0
                    ? isFashionMode
                        ? `Featured item styling focus: Naturally showcase the specific item (${uniqueGrpHeldLabels.join(', ')}) as the ${visualDir.isStylized ? 'animated character' : 'model'} moves, turns, and poses smoothly without talking.`
                        : `Product showcase in hand: The ${visualDir.isStylized ? 'animated host' : 'host'} naturally holds up and showcases the specific product variant (${uniqueGrpHeldLabels.join(', ')}) clearly toward the camera while speaking.`
                    : '';

            const segPrompt = isFashionMode
                ? this.buildSilentFashionVideoPrompt({
                      productName: params.product?.product_name || '',
                      anchorFileName,
                      actionCue: params.scene.actionCue,
                      style: params.style,
                      voice: params.voice,
                      motionDirections: segDialogue,
                      heldProductInstruction: segHeldInstruction,
                      partIndex: gIdx,
                      totalParts: segmentGroups.length,
                      visualDirection: visualDir,
                      styleRefNames,
                  })
                : this.buildLivestreamLipSyncBasePrompt({
                      productName: params.product?.product_name || '',
                      anchorFileName,
                      actionCue: params.scene.actionCue,
                      phase: params.scene.phase,
                      style: params.style,
                      styleDescription: params.styleDescription,
                      voice: params.voice,
                      dialogueText: segDialogue,
                      heldProductInstruction: segHeldInstruction,
                      includeDirectSpeechRule: true,
                      partIndex: gIdx,
                      totalParts: segmentGroups.length,
                      visualDirection: visualDir,
                      styleRefNames,
                  });

            const outMeta: { url?: string | null; duration?: number; generateAudio?: boolean } = {
                url: null,
                duration: 0,
                generateAudio: !isFashionMode,
            };

            const segB64 = await this._genaiService.generateVideoUModelverse(
                segPrompt,
                params.aspectRatio,
                [
                    {
                        referenceType: 'START_FRAME',
                        image: { imageBytes: currentFrameInput },
                    },
                ],
                reqDur,
                undefined,
                targetModel,
                '720p',
                outMeta,
            );

            if (!segB64 && !outMeta.url) {
                throw new Error(`Mì Tôm AI không trả về video ở phần ${gIdx + 1}/${segmentGroups.length}.`);
            }

            if (segmentGroups.length === 1) {
                singleRemoteUrl = outMeta.url || null;
            }

            collectedSegments.push({
                videoSource: segB64 || String(outMeta.url || ''),
                trimDuration: reqDur,
            });

            // Trích khung hình cuối của đoạn vừa tạo để nối liền mạch sang đoạn kế tiếp (không bị nhảy cảnh)
            if (gIdx < segmentGroups.length - 1 && segB64 && electronApi?.probeAndExtractFrame) {
                try {
                    const frameRes = await electronApi.probeAndExtractFrame({
                        videoSource: segB64,
                    });
                    if (frameRes?.success && frameRes.frameDataUri) {
                        currentFrameInput = frameRes.frameDataUri;
                    }
                } catch (_) {}
            }
        }

        let finalVideoBase64 = collectedSegments[0]?.videoSource || '';
        let finalDurationSec = totalPlannedSec;

        if (collectedSegments.length > 1 && electronApi?.composeAvatarVideo) {
            report(`Đang ghép liền mạch ${collectedSegments.length} phân đoạn video (${totalPlannedSec}s)...`);
            const composed = await electronApi.composeAvatarVideo({
                segments: collectedSegments,
                audioSources: [],
                targetDurationSec: totalPlannedSec,
            });
            if (composed?.success && composed.base64) {
                finalVideoBase64 = composed.base64;
                if (Number(composed.duration) > 0) {
                    finalDurationSec = Number(composed.duration);
                }
            }
        }

        report('Đang lưu tệp video đã dựng...');
        const saved = await this.saveGeneratedVideoOutput(
            finalVideoBase64,
            singleRemoteUrl,
            params.username,
            params.uuid,
            params.sceneIndex,
            isFashionMode ? 'fashion' : 'lipsync',
        );

        if (saved.localPath && electronApi?.getMediaDuration) {
            try {
                const probe = await electronApi.getMediaDuration(saved.localPath);
                const d = typeof probe === 'number' ? probe : Number(probe?.duration || 0);
                if (d > 0.3 && isFinite(d)) finalDurationSec = d;
            } catch (_) {}
        }

        return {
            videoUrl: saved.videoUrl,
            localPath: saved.localPath,
            fileName: saved.fileName,
            durationSec: Math.max(1, Math.round(finalDurationSec)),
            modelUsed: targetModel,
        };
    }

    async prepareLivestreamStudioSession(
        draft: AffiliateLivestreamDraft,
        options: {
            username: string;
            previewMode: boolean;
            returnUrl: string;
        },
    ): Promise<string> {
        const uuid = draft.uuid || this.getLivestreamUuid(draft.product);
        const storageKey = `${this.STORAGE_CLIPS_KEY}_${uuid}`;
        const totalDurationSec = this.computeTotalDurationSec(draft.scenes);
        const isElectronEnv = !!(window as any)?.electron?.invoke;
        const normalizeMedia = (url?: string, localPath?: string): string => {
            const candidate = isElectronEnv && localPath ? localPath : url || '';
            if (!candidate) return '';
            if (isElectronEnv || /^(media|file):\/\//i.test(candidate)) {
                return this.toElectronMediaUrl(candidate);
            }
            return candidate;
        };
        const normalizedBackdropUrl = normalizeMedia(draft.backdropImageUrl, draft.backdropLocalPath);
        const preferredImg = normalizedBackdropUrl || draft.product?.image_url || './assets/images/logo/favicon.svg';
        const isFashionMode = draft.videoMode === 'fashion_model';
        const ttsEnabled = !isFashionMode && draft.useTts !== false && draft.voice !== 'none';

        const projectPayload = {
            uuid,
            title:
                draft.title ||
                draft.product?.product_name ||
                (isFashionMode ? 'Lookbook Thời Trang Không Thoại' : 'Livestream Affiliate'),
            username: options.username || 'admin',
            sourceType: 'affiliate_livestream',
            videoMode: draft.videoMode || 'livestream',
            visualStyle: draft.visualStyle || 'realistic',
            isPreviewMode: options.previewMode,
            returnUrl: options.returnUrl,
            offerId: draft.offerId,
            durationMinutes: draft.durationMinutes,
            targetDurationSec: Math.max(60, Math.round((draft.durationMinutes || 5) * 60)),
            estimatedDurationSec: totalDurationSec,
            livestreamBrief: draft.brief,
            style: draft.style,
            voice: draft.voice,
            useTts: ttsEnabled,
            aspectRatio: draft.aspectRatio,
            hookSummary: draft.hookSummary,
            backdropImageUrl: normalizedBackdropUrl,
            backdropLocalPath: draft.backdropLocalPath || '',
            product: {
                _id: draft.product._id || draft.product.id,
                id: draft.product.id || draft.product._id,
                item_id: draft.product.item_id,
                shop_id: draft.product.shop_id,
                product_name: draft.product.product_name,
                shop_name: draft.product.shop_name || '',
                price: draft.product.price || 0,
                original_price: draft.product.original_price || 0,
                commission_rate: draft.product.commission_rate || 0,
                commission_amount: draft.product.commission_amount || 0,
                sales: draft.product.sales || 0,
                image_url: draft.product.image_url || '',
                product_link: draft.product.product_link || '',
                offer_link: draft.product.offer_link || '',
                short_link: draft.product.short_link || '',
            },
            scenes: draft.scenes.map((sc) => {
                const normalizedSceneVideo = normalizeMedia(sc.videoUrl, sc.videoLocalPath);
                const normalizedSceneImg = normalizedBackdropUrl || normalizeMedia(sc.imageUrl) || preferredImg;
                return {
                    id: sc.id,
                    title: sc.title,
                    phase: sc.phase,
                    actionCue: sc.actionCue,
                    durationSec: sc.durationSec,
                    imageUrl: normalizedSceneImg,
                    videoUrl: normalizedSceneVideo,
                    videoLocalPath: sc.videoLocalPath || '',
                    videoName: sc.videoName || '',
                    videoDurationSec: sc.videoDurationSec || 0,
                    subtitles: (sc.subtitles || []).map((sub) => {
                        const normalizedSubVideo = normalizedSceneVideo ? '' : normalizeMedia(sub.videoUrl, sub.videoLocalPath);
                        return {
                            id: sub.id,
                            text: sub.text,
                            duration: Number(sub.duration) || 5,
                            audioUrl: !ttsEnabled || normalizedSceneVideo || normalizedSubVideo ? '' : normalizeMedia(sub.audioUrl),
                            videoUrl: normalizedSubVideo,
                            videoLocalPath: normalizedSceneVideo ? '' : (sub.videoLocalPath || ''),
                            videoName: normalizedSceneVideo ? '' : (sub.videoName || ''),
                        };
                    }),
                };
            }),
            updatedAt: new Date().toISOString(),
        };

        await this.saveDraft({ ...draft, uuid });
        await this._multiAccountService.setItem(storageKey, projectPayload);
        try {
            sessionStorage.setItem(storageKey, JSON.stringify(projectPayload));
        } catch (_) {}

        return uuid;
    }
}
