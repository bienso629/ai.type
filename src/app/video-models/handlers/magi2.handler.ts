import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler,
    VideoTaskStatusResult
} from '../video-model.types';

const MAGI2_VALID_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
type Magi2Ratio = (typeof MAGI2_VALID_RATIOS)[number];

const MAGI2_MAX_PROMPT_LEN = 8000;
const MAGI2_MAX_IMAGES = 10;
const MAGI2_MAX_VIDEOS = 5;
const MAGI2_MAX_AUDIOS = 5;
const MAGI2_MAX_CONTENT_ITEMS = 21;

function normalizeMagi2Ratio(aspectRatio?: string): Magi2Ratio {
    const raw = String(aspectRatio || '').trim();
    if ((MAGI2_VALID_RATIOS as readonly string[]).includes(raw)) {
        return raw as Magi2Ratio;
    }
    if (raw === '4:5') return '3:4';
    if (raw === '2:3') return '9:16';
    if (raw === '3:2') return '4:3';
    return '16:9';
}

function normalizeMagi2Duration(
    requestedDuration?: number,
    detectedAudioDurationSec: number = 0,
    defaultDuration: number = 5
): number {
    if (detectedAudioDurationSec > 0 && isFinite(detectedAudioDurationSec)) {
        return Math.max(4, Math.min(30, Math.ceil(detectedAudioDurationSec)));
    }
    const raw = requestedDuration !== undefined && requestedDuration !== null
        ? Number(requestedDuration)
        : defaultDuration;
    if (!isFinite(raw) || raw <= 0) {
        return Math.max(4, Math.min(30, Math.round(defaultDuration || 5)));
    }
    return Math.max(4, Math.min(30, Math.round(raw)));
}

function normalizeMagi2Seed(seed?: number): number | undefined {
    if (seed === undefined || seed === null || String(seed).trim() === '') {
        return undefined;
    }
    const parsed = Math.round(Number(seed));
    if (!isFinite(parsed) || parsed <= 0) {
        return undefined;
    }
    return Math.min(4294967295, parsed);
}

function normalizeMagi2ModelName(model: string): string {
    const trimmed = String(model || '').trim();
    if (!trimmed || /^magi(?:[\s_-]*2)?$/i.test(trimmed)) {
        return 'magi-2';
    }
    return trimmed;
}

function isPublicHttpUrl(url: string): boolean {
    return /^https?:\/\//i.test(url) && url.length <= 4096;
}

async function ensureMagi2PublicUrl(
    ctx: VideoGenerationBuildContext,
    raw: string,
    defaultMime: string,
    prefix: string,
    ext: string,
    folder?: string
): Promise<string> {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (isPublicHttpUrl(trimmed)) return trimmed;

    const dataUri = trimmed.startsWith('data:')
        ? trimmed
        : `data:${defaultMime};base64,${trimmed}`;

    try {
        let hash = 0;
        for (let i = 0; i < dataUri.length; i += 100) {
            hash = (hash << 5) - hash + dataUri.charCodeAt(i);
            hash |= 0;
        }
        const uploaded = await ctx.uploadBase64ToCdn(
            dataUri,
            `${prefix}_${Math.abs(hash)}.${ext}`,
            folder
        );
        if (uploaded && isPublicHttpUrl(uploaded)) {
            return uploaded;
        }
    } catch (e) {
        console.warn(`[Magi-2] Lỗi upload media lên CDN (${prefix}):`, e);
    }
    return '';
}

/**
 * Handler riêng cho họ model Magi-2 theo đúng chuẩn OpenAPI 3.1.0 (docs/Magi2):
 * - Endpoint submit: POST /v1/tasks/submit
 * - Endpoint status: GET /v1/tasks/status?task_id=...
 * - Hỗ trợ đủ 3 chế độ:
 *   1. Text-to-video: input.prompt
 *   2. First-frame / First-and-last-frame: input.prompt + first_frame_url (+ last_frame_url)
 *   3. Multimodal reference-to-video: input.content (tối đa 10 ảnh, 5 video, 5 audio; tối đa 21 phần tử)
 * - Ràng buộc bắt buộc của Magi-2:
 *   + Không trộn first_frame/last_frame với reference_image/reference_video/reference_audio.
 *   + last_frame bắt buộc phải có first_frame.
 *   + Toàn bộ URL media phải là public HTTP(S) URL (<= 4096 bytes).
 *   + duration nguyên [4..30], ratio thuộc [21:9, 16:9, 4:3, 1:1, 3:4, 9:16], resolution = "1080p".
 */
export const magi2VideoHandler: VideoModelHandler = {
    id: 'magi_2',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const modelName = normalizeMagi2ModelName(ctx.actualModel || ctx.model);
        let magiPrompt = (ctx.rawCleanPrompt || ctx.prompt || '').trim();
        if (!magiPrompt) {
            magiPrompt = 'Generate a smooth, natural, high quality video matching the attached reference media.';
        }
        if (magiPrompt.length > MAGI2_MAX_PROMPT_LEN) {
            magiPrompt = magiPrompt.substring(0, MAGI2_MAX_PROMPT_LEN);
        }

        // 1. Thu thập và chuẩn hóa URL ảnh đầu / ảnh cuối sang public HTTPS URL
        const firstFrameUrl = ctx.hasExplicitStartFrame
            ? await ensureMagi2PublicUrl(
                ctx,
                ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri,
                ctx.refMimeType || 'image/png',
                'magi2_first',
                'png'
            )
            : '';

        const lastFrameUrl = ctx.hasExplicitEndFrame
            ? await ensureMagi2PublicUrl(
                ctx,
                ctx.endRefBase64Raw || ctx.endRefBase64DataUri,
                ctx.endRefMimeType || 'image/png',
                'magi2_last',
                'png'
            )
            : '';

        // 2. Thu thập các ảnh tham chiếu đa phương thức (CHARACTER_REFERENCE / ASSET / STYLE_REFERENCE và các ảnh phụ khác)
        const refImageUrls: string[] = [];
        for (const rawUrl of ctx.characterRefUrls || []) {
            if (refImageUrls.length >= MAGI2_MAX_IMAGES) break;
            const pubUrl = await ensureMagi2PublicUrl(ctx, rawUrl, 'image/png', 'magi2_img', 'png');
            if (pubUrl && !refImageUrls.includes(pubUrl)) {
                refImageUrls.push(pubUrl);
            }
        }
        for (const item of ctx.referenceImages || []) {
            if (refImageUrls.length >= MAGI2_MAX_IMAGES) break;
            if (!item || typeof item !== 'object') continue;
            const rType = String(item.referenceType || '').toUpperCase();
            const mime = String(item.mimeType || item.image?.mimeType || '').toLowerCase();
            if (
                rType === 'START_FRAME' ||
                rType === 'END_FRAME' ||
                rType === 'CHARACTER_REFERENCE' ||
                rType === 'ASSET' ||
                rType === 'STYLE_REFERENCE' ||
                rType === 'REFERENCE_VIDEO' ||
                rType === 'REFERENCE_AUDIO' ||
                mime.startsWith('video/') ||
                mime.startsWith('audio/') ||
                item.audioUrl
            ) {
                continue;
            }
            const rawImg = item.image?.imageBytes || item.imageUrl || '';
            if (!rawImg) continue;
            const pubUrl = await ensureMagi2PublicUrl(ctx, rawImg, mime || 'image/png', 'magi2_img', 'png');
            if (pubUrl && pubUrl !== firstFrameUrl && pubUrl !== lastFrameUrl && !refImageUrls.includes(pubUrl)) {
                refImageUrls.push(pubUrl);
            }
        }

        // 3. Thu thập video tham chiếu (tối đa 5 video)
        const refVideoUrls: string[] = [];
        const rawVideoItems = (ctx.referenceImages || []).filter(
            (item: any) =>
                item &&
                (item.referenceType === 'REFERENCE_VIDEO' ||
                    item.referenceType === 'reference_video' ||
                    String(item.mimeType || '').toLowerCase().startsWith('video/'))
        );
        for (const vidItem of rawVideoItems) {
            if (refVideoUrls.length >= MAGI2_MAX_VIDEOS) break;
            const rawVid = vidItem.videoUrl || vidItem.image?.imageBytes || (typeof vidItem === 'string' ? vidItem : '');
            const pubVid = await ensureMagi2PublicUrl(ctx, rawVid, 'video/mp4', 'magi2_vid', 'mp4', 'videos');
            if (pubVid && !refVideoUrls.includes(pubVid)) {
                refVideoUrls.push(pubVid);
            }
        }
        if (refVideoUrls.length === 0 && ctx.hasExplicitRefVideo && ctx.endRefBase64Raw) {
            const pubVid = await ensureMagi2PublicUrl(ctx, ctx.endRefBase64Raw, 'video/mp4', 'magi2_vid', 'mp4', 'videos');
            if (pubVid) {
                refVideoUrls.push(pubVid);
            }
        }

        // 4. Thu thập audio tham chiếu (tối đa 5 audio, tổng thời lượng <= 30s)
        let refAudioUrls: string[] = [];
        let detectedAudioDurationSec = 0;
        if (ctx.refAudioItems && ctx.refAudioItems.length > 0) {
            const prepAudio = await ctx.prepareReferenceAudioUrls(ctx.refAudioItems, 30);
            detectedAudioDurationSec = prepAudio.durationSec || 0;
            for (const rawAud of prepAudio.urls.slice(0, MAGI2_MAX_AUDIOS)) {
                const pubAud = await ensureMagi2PublicUrl(ctx, rawAud, 'audio/wav', 'magi2_aud', 'wav', 'audios');
                if (pubAud && !refAudioUrls.includes(pubAud)) {
                    refAudioUrls.push(pubAud);
                }
            }
        }

        const hadInputImages = Boolean(
            ctx.hasExplicitStartFrame ||
            ctx.hasExplicitEndFrame ||
            (ctx.characterRefUrls && ctx.characterRefUrls.length > 0)
        );
        if (hadInputImages && !firstFrameUrl && !lastFrameUrl && refImageUrls.length === 0) {
            throw new Error(
                'Magi-2 yêu cầu ảnh tham chiếu dạng URL công khai (HTTP/HTTPS), nhưng không thể tải ảnh lên CDN. Vui lòng kiểm tra kết nối mạng rồi thử lại.'
            );
        }

        const hasGeneralRefMedia =
            refImageUrls.length > 0 ||
            refVideoUrls.length > 0 ||
            refAudioUrls.length > 0;

        // Nếu có audio tham chiếu, nhắc rõ đồng bộ khẩu hình trong prompt
        if (refAudioUrls.length > 0 && !magiPrompt.includes('AI Avatar Lip-Sync')) {
            const lipSyncHint =
                '[AI Avatar Lip-Sync: The subject in the reference image speaks naturally with accurate lip-sync, facial expressions, and gestures synchronized to the reference audio.]';
            const maxBase = Math.max(200, MAGI2_MAX_PROMPT_LEN - lipSyncHint.length - 2);
            if (magiPrompt.length > maxBase) {
                magiPrompt = magiPrompt.substring(0, maxBase);
            }
            magiPrompt = `${magiPrompt}\n${lipSyncHint}`;
        }

        const parameters: Record<string, any> = {
            duration: normalizeMagi2Duration(
                ctx.duration,
                detectedAudioDurationSec,
                ctx.config?.defaultDuration || 5
            ),
            ratio: normalizeMagi2Ratio(ctx.aspectRatio),
            resolution: '1080p',
            generate_audio:
                ctx.outMeta?.generateAudio !== undefined
                    ? Boolean(ctx.outMeta.generateAudio)
                    : true
        };
        const parsedSeed = normalizeMagi2Seed(ctx.seed);
        if (parsedSeed !== undefined) {
            parameters.seed = parsedSeed;
        }

        let inputObj: Record<string, any>;

        if (hasGeneralRefMedia || (!firstFrameUrl && lastFrameUrl)) {
            // Chế độ 3: Multimodal reference-to-video (input.content)
            // Quy tắc Magi-2: Không trộn first_frame/last_frame với reference_* -> đưa toàn bộ ảnh qua role: "reference_image"
            const content: any[] = [{ type: 'text', text: magiPrompt }];

            const mergedImages: string[] = [];
            if (firstFrameUrl) mergedImages.push(firstFrameUrl);
            for (const u of refImageUrls) {
                if (!mergedImages.includes(u)) mergedImages.push(u);
            }
            if (lastFrameUrl && !mergedImages.includes(lastFrameUrl)) {
                mergedImages.push(lastFrameUrl);
            }

            for (const imgUrl of mergedImages.slice(0, MAGI2_MAX_IMAGES)) {
                if (content.length >= MAGI2_MAX_CONTENT_ITEMS) break;
                content.push({
                    type: 'image_url',
                    role: 'reference_image',
                    image_url: { url: imgUrl }
                });
            }
            for (const vidUrl of refVideoUrls.slice(0, MAGI2_MAX_VIDEOS)) {
                if (content.length >= MAGI2_MAX_CONTENT_ITEMS) break;
                content.push({
                    type: 'video_url',
                    role: 'reference_video',
                    video_url: { url: vidUrl }
                });
            }
            for (const audUrl of refAudioUrls.slice(0, MAGI2_MAX_AUDIOS)) {
                if (content.length >= MAGI2_MAX_CONTENT_ITEMS) break;
                content.push({
                    type: 'audio_url',
                    role: 'reference_audio',
                    audio_url: { url: audUrl }
                });
            }

            inputObj = { content };
        } else if (firstFrameUrl) {
            // Chế độ 2: First-frame hoặc First-and-last-frame generation
            inputObj = {
                prompt: magiPrompt,
                first_frame_url: firstFrameUrl,
                ...(lastFrameUrl ? { last_frame_url: lastFrameUrl } : {})
            };
        } else {
            // Chế độ 1: Text-to-video
            inputObj = {
                prompt: magiPrompt
            };
        }

        const payload = {
            model: modelName,
            input: inputObj,
            parameters
        };

        return {
            requests: [payload],
            endpoints: [
                `${ctx.videoApiBase.versioned}/tasks/submit`,
                `${ctx.apiUrl}/tasks/submit`
            ],
            allowSyncFallback: false,
            skipMultiCharAppend: true
        };
    },

    resolvePollUrl(taskEndpointUsed: string, taskId: string, fallbackBaseUrl: string): string {
        const taskBase =
            taskEndpointUsed
                .replace(/\/tasks(\/submit)?$/i, '')
                .replace(/\/videos\/generations$/i, '') || fallbackBaseUrl;
        return `${taskBase}/tasks/status?task_id=${encodeURIComponent(taskId)}`;
    },

    parseStatusResponse(data: any): VideoTaskStatusResult {
        const rawStatus = String(
            data?.output?.task_status ||
                data?.task_status ||
                data?.status ||
                data?.output?.status ||
                ''
        ).trim();
        const lower = rawStatus.toLowerCase();

        if (lower === 'success' || lower === 'succeeded' || lower === 'completed' || lower === 'done') {
            const videoUrl =
                (Array.isArray(data?.output?.urls) && data.output.urls[0]) ||
                data?.output?.video_url ||
                data?.output?.url ||
                (Array.isArray(data?.urls) && data.urls[0]) ||
                data?.video_url ||
                data?.url ||
                '';
            return { state: 'success', rawStatus, videoUrl };
        }

        if (
            lower === 'failure' ||
            lower === 'failed' ||
            lower === 'cancelled' ||
            lower === 'canceled' ||
            lower === 'expired' ||
            lower === 'error'
        ) {
            const rawErr =
                data?.output?.error_message ||
                data?.error?.message ||
                data?.error_message ||
                data?.message ||
                `Magi-2 task kết thúc với trạng thái ${rawStatus || 'Failure'}.`;
            const errorMessage = typeof rawErr === 'string'
                ? rawErr
                : (rawErr?.message || JSON.stringify(rawErr));
            return { state: 'failed', rawStatus, errorMessage };
        }

        return { state: 'pending', rawStatus };
    }
};
