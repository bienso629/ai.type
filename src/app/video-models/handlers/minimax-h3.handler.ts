import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler,
    VideoTaskStatusResult
} from '../video-model.types';

const MINIMAX_H3_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
const MINIMAX_H3_MAX_IMAGES = 9;

function normalizeMiniMaxRatio(aspectRatio?: string, allowAdaptive = true): string {
    const raw = String(aspectRatio || '').trim();
    if ((MINIMAX_H3_RATIOS as readonly string[]).includes(raw)) {
        if (!allowAdaptive && raw === 'adaptive') return '16:9';
        return raw;
    }
    if (raw === '4:5') return '3:4';
    if (raw === '2:3') return '9:16';
    if (raw === '3:2') return '4:3';
    return '16:9';
}

function isPublicHttpUrl(url: string): boolean {
    return /^https?:\/\//i.test(String(url || '').trim());
}

async function ensureMiniMaxPublicUrl(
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
    const dataUri = trimmed.startsWith('data:') ? trimmed : `data:${defaultMime};base64,${trimmed}`;
    try {
        let hash = 0;
        for (let i = 0; i < dataUri.length; i += 100) {
            hash = (hash << 5) - hash + dataUri.charCodeAt(i);
            hash |= 0;
        }
        const uploaded = await ctx.uploadBase64ToCdn(dataUri, `${prefix}_${Math.abs(hash)}.${ext}`, folder);
        if (uploaded && isPublicHttpUrl(uploaded)) return uploaded;
    } catch (e) {
        console.warn(`[MiniMax-H3] Lỗi upload media lên CDN (${prefix}):`, e);
    }
    return '';
}

function normalizeMiniMaxH3ModelName(model: string, isMax: boolean): string {
    const raw = String(model || '').trim();
    const lower = raw.toLowerCase();
    if (isMax || lower === 'minimax-h3-max' || lower === 'mixmax-h3-max') {
        return 'MiniMax-H3-Max';
    }
    if (lower === 'minimax-h3-lite' || lower === 'mixmax-h3-lite') {
        return 'minimax-h3-lite';
    }
    if (lower === 'minimax-h3' || lower === 'mixmax-h3') {
        return 'MiniMax-H3';
    }
    return raw;
}

function resolveMiniMaxPollUrl(taskEndpointUsed: string, taskId: string, fallbackBaseUrl: string): string {
    const taskBase =
        taskEndpointUsed
            .replace(/\/tasks(\/submit)?$/i, '')
            .replace(/\/videos\/generations$/i, '') || fallbackBaseUrl;
    return `${taskBase}/tasks/status?task_id=${encodeURIComponent(taskId)}`;
}

function parseMiniMaxStatusResponse(data: any): VideoTaskStatusResult {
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
            `MiniMax-H3 task kết thúc với trạng thái ${rawStatus || 'Failure'}.`;
        const errorMessage = typeof rawErr === 'string'
            ? rawErr
            : (rawErr?.message || JSON.stringify(rawErr));
        return { state: 'failed', rawStatus, errorMessage };
    }

    return { state: 'pending', rawStatus };
}

async function collectMiniMaxImages(ctx: VideoGenerationBuildContext, prefix: string): Promise<{
    firstUrl: string;
    lastUrl: string;
    refImgs: string[];
}> {
    const firstUrl = ctx.hasExplicitStartFrame
        ? await ensureMiniMaxPublicUrl(
            ctx,
            ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri,
            ctx.refMimeType || 'image/png',
            `${prefix}_first`,
            'png'
        )
        : '';

    const lastUrl = ctx.hasExplicitEndFrame
        ? await ensureMiniMaxPublicUrl(
            ctx,
            ctx.endRefBase64Raw || ctx.endRefBase64DataUri,
            ctx.endRefMimeType || 'image/png',
            `${prefix}_last`,
            'png'
        )
        : '';

    const refImgs: string[] = [];
    for (const u of ctx.characterRefUrls || []) {
        if (refImgs.length >= MINIMAX_H3_MAX_IMAGES) break;
        const pub = await ensureMiniMaxPublicUrl(ctx, u, 'image/png', `${prefix}_ref`, 'png');
        if (pub && !refImgs.includes(pub)) refImgs.push(pub);
    }

    const hadInputImages = Boolean(
        ctx.hasExplicitStartFrame ||
        ctx.hasExplicitEndFrame ||
        (ctx.characterRefUrls && ctx.characterRefUrls.length > 0)
    );
    if (hadInputImages && !firstUrl && !lastUrl && refImgs.length === 0) {
        throw new Error(
            'MiniMax-H3 yêu cầu ảnh tham chiếu dạng URL công khai (HTTP/HTTPS, không nhận Base64), nhưng không thể tải ảnh lên CDN. Vui lòng kiểm tra kết nối mạng rồi thử lại.'
        );
    }

    return { firstUrl, lastUrl, refImgs };
}

/**
 * Handler tách riêng cho model MiniMax-H3-Max chuẩn OpenAPI 3.1.0 (AstraFlow / ModelVerse):
 * - model: "MiniMax-H3-Max"
 * - input.content: chỉ chấp nhận 1 mục `text` không rỗng + tối đa 9 ảnh `image_url` (HTTP/HTTPS, role: first_frame / last_frame / reference_image).
 *   Không gửi video_url, audio_url hoặc mute_audio (schema `additionalProperties: false`).
 * - parameters: bắt buộc `resolution` ("480P" | "768P") và `duration` (4..15 giây); `ratio` (T2V không dùng "adaptive", I2V dùng "adaptive").
 */
export const minimaxH3MaxVideoHandler: VideoModelHandler = {
    id: 'minimax_h3_max',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const promptText =
            (ctx.rawCleanPrompt || ctx.prompt || '').trim() ||
            'Generate a smooth, cinematic high-quality video matching the reference image.';

        const content: any[] = [{ type: 'text', text: promptText }];
        const { firstUrl, lastUrl, refImgs } = await collectMiniMaxImages(ctx, 'mmh3max');

        let effectiveRatio: string;
        if (refImgs.length > 0) {
            const mergedImgs = firstUrl
                ? [firstUrl, ...refImgs.filter((x) => x !== firstUrl)]
                : refImgs;
            for (const imgUrl of mergedImgs.slice(0, MINIMAX_H3_MAX_IMAGES)) {
                content.push({
                    type: 'image_url',
                    image_url: { url: imgUrl },
                    role: 'reference_image'
                });
            }
            effectiveRatio = normalizeMiniMaxRatio(ctx.aspectRatio, true);
        } else if (firstUrl) {
            content.push({
                type: 'image_url',
                image_url: { url: firstUrl },
                role: 'first_frame'
            });
            if (lastUrl) {
                content.push({
                    type: 'image_url',
                    image_url: { url: lastUrl },
                    role: 'last_frame'
                });
            }
            effectiveRatio = 'adaptive';
        } else {
            // Text-to-video: ratio bắt buộc và không được là "adaptive"
            effectiveRatio = normalizeMiniMaxRatio(ctx.aspectRatio, false);
        }

        const duration = Math.max(
            4,
            Math.min(15, Math.round(ctx.duration || ctx.config?.defaultDuration || 5))
        );
        const resolution: '480P' | '768P' = ctx.normalizedResolution === '480p' ? '480P' : '768P';

        const payload = {
            model: normalizeMiniMaxH3ModelName(ctx.actualModel || ctx.model, true),
            input: { content },
            parameters: {
                resolution,
                duration,
                ratio: effectiveRatio
            }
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

    resolvePollUrl: resolveMiniMaxPollUrl,
    parseStatusResponse: parseMiniMaxStatusResponse
};

/**
 * Handler cho họ MiniMax-H3 & minimax-h3-lite chuẩn OpenAPI 3.1.0 (AstraFlow / ModelVerse):
 * - MiniMax-H3: resolution ("768P" | "2K"), duration (4..15s), hỗ trợ image_url / video_url / audio_url.
 * - minimax-h3-lite: resolution ("480P" | "768P" | "1080P" | "2K" | "4K"), duration (4..30s), hỗ trợ thêm mute_audio.
 */
export const minimaxH3VideoHandler: VideoModelHandler = {
    id: 'minimax_h3',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const lower = (ctx.actualModel || ctx.model).toLowerCase();
        const isLite = lower.includes('lite');
        const maxDuration = isLite ? 30 : 15;

        const promptText =
            (ctx.rawCleanPrompt || ctx.prompt || '').trim() ||
            'Generate a smooth, cinematic high-quality video matching the reference media.';
        const content: any[] = [{ type: 'text', text: promptText }];

        const { firstUrl, lastUrl, refImgs } = await collectMiniMaxImages(ctx, isLite ? 'mmh3lite' : 'mmh3');

        const refVidUrl = ctx.hasExplicitRefVideo && ctx.endRefBase64Raw
            ? await ensureMiniMaxPublicUrl(ctx, ctx.endRefBase64Raw, 'video/mp4', 'mmh3_vid', 'mp4', 'videos')
            : '';

        const refAudioUrls: string[] = [];
        let detectedAudioDurationSec = 0;
        if (ctx.refAudioItems && ctx.refAudioItems.length > 0) {
            const prep = await ctx.prepareReferenceAudioUrls(ctx.refAudioItems, maxDuration);
            detectedAudioDurationSec = prep.durationSec || 0;
            for (const a of prep.urls.slice(0, 3)) {
                const pub = await ensureMiniMaxPublicUrl(ctx, a, 'audio/wav', 'mmh3_aud', 'wav', 'audios');
                if (pub) refAudioUrls.push(pub);
            }
        }

        const hasMultimodalRefs = refImgs.length > 0 || Boolean(refVidUrl) || refAudioUrls.length > 0;
        let effectiveRatio: string;

        if (hasMultimodalRefs) {
            const mergedImgs = firstUrl
                ? [firstUrl, ...refImgs.filter((x) => x !== firstUrl)]
                : refImgs;
            for (const imgUrl of mergedImgs.slice(0, MINIMAX_H3_MAX_IMAGES)) {
                content.push({
                    type: 'image_url',
                    image_url: { url: imgUrl },
                    role: 'reference_image'
                });
            }
            if (refVidUrl) {
                content.push({
                    type: 'video_url',
                    video_url: { url: refVidUrl },
                    role: 'reference_video'
                });
            }
            for (const aUrl of refAudioUrls) {
                content.push({
                    type: 'audio_url',
                    audio_url: { url: aUrl },
                    role: 'reference_audio'
                });
            }
            effectiveRatio = normalizeMiniMaxRatio(ctx.aspectRatio, true);
        } else if (firstUrl) {
            content.push({
                type: 'image_url',
                image_url: { url: firstUrl },
                role: 'first_frame'
            });
            if (lastUrl) {
                content.push({
                    type: 'image_url',
                    image_url: { url: lastUrl },
                    role: 'last_frame'
                });
            }
            effectiveRatio = 'adaptive';
        } else {
            effectiveRatio = normalizeMiniMaxRatio(ctx.aspectRatio, false);
        }

        const rawDuration =
            detectedAudioDurationSec > 0
                ? Math.ceil(detectedAudioDurationSec)
                : Math.round(ctx.duration || ctx.config?.defaultDuration || 5);
        const duration = Math.max(4, Math.min(maxDuration, rawDuration));

        let resolution: string;
        if (isLite) {
            // minimax-h3-lite enum: ["480P", "768P", "1080P", "2K", "4K"]
            if (ctx.normalizedResolution === '4k') resolution = '2K';
            else if (ctx.normalizedResolution === '1080p') resolution = '1080P';
            else if (ctx.normalizedResolution === '480p') resolution = '480P';
            else resolution = '768P';
        } else {
            // MiniMax-H3 enum: ["768P", "2K"]
            resolution = ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k' ? '2K' : '768P';
        }

        const parameters: Record<string, any> = {
            resolution,
            duration,
            ratio: effectiveRatio,
            aigc_watermark: false
        };
        if (isLite && ctx.outMeta?.generateAudio === false) {
            parameters.mute_audio = true;
        }

        const payload = {
            model: normalizeMiniMaxH3ModelName(ctx.actualModel || ctx.model, false),
            input: { content },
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

    resolvePollUrl: resolveMiniMaxPollUrl,
    parseStatusResponse: parseMiniMaxStatusResponse
};
