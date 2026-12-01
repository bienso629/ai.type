import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

function normalizeViduRatio(aspectRatio?: string): string {
    const valid = ['16:9', '9:16', '4:3', '3:4', '1:1'];
    const raw = String(aspectRatio || '').trim();
    if (valid.includes(raw)) return raw;
    if (raw === '4:5') return '3:4';
    if (raw === '2:3') return '9:16';
    return '16:9';
}

/**
 * Handler riêng cho họ Vidu (viduq3-pro, viduq3-turbo, viduq2-pro, viduq2-turbo, viduq2):
 * - Chuẩn OpenAPI AstraFlow: bắt buộc có `parameters.vidu_type` + `parameters.resolution`.
 * - Tự chọn mode: reference2video / start-end2video / img2video / text2video.
 */
export const viduVideoHandler: VideoModelHandler = {
    id: 'vidu_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const primaryUrl = ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri || '';
        const endUrl = ctx.endRefBase64Raw || ctx.endRefBase64DataUri || '';
        const allChars = (ctx.characterRefUrls || []).filter(Boolean);

        const resolution =
            ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k'
                ? '1080p'
                : ctx.normalizedResolution === '480p'
                  ? '540p'
                  : '720p';
        const duration = Math.max(4, Math.min(8, Math.round(ctx.duration || ctx.config?.defaultDuration || 5)));
        const parsedSeed =
            ctx.seed !== undefined && ctx.seed !== null && String(ctx.seed).trim() !== '' && !isNaN(Number(ctx.seed))
                ? Math.round(Number(ctx.seed))
                : undefined;

        let viduType: 'text2video' | 'img2video' | 'start-end2video' | 'reference2video' = 'text2video';
        let inputObj: any = { prompt: ctx.prompt };

        if (allChars.length > 0 && !ctx.hasExplicitStartFrame) {
            viduType = 'reference2video';
            inputObj = {
                prompt: ctx.prompt,
                subjects: allChars.slice(0, 3).map((imgUrl, idx) => ({
                    id: String(idx + 1),
                    images: [imgUrl],
                    voice_id: ''
                }))
            };
        } else if (primaryUrl && endUrl && ctx.hasExplicitEndFrame) {
            viduType = 'start-end2video';
            inputObj = {
                prompt: ctx.prompt,
                first_frame_url: primaryUrl,
                last_frame_url: endUrl
            };
        } else if (primaryUrl) {
            viduType = 'img2video';
            inputObj = {
                prompt: ctx.prompt,
                first_frame_url: primaryUrl
            };
        }

        const paramsObj: any = {
            vidu_type: viduType,
            duration,
            resolution,
            movement_amplitude: 'auto',
            ...(viduType === 'text2video' || viduType === 'reference2video'
                ? { aspect_ratio: normalizeViduRatio(ctx.aspectRatio) }
                : {}),
            ...(ctx.outMeta?.generateAudio !== undefined
                ? { audio: Boolean(ctx.outMeta.generateAudio) }
                : {}),
            ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
        };

        return {
            requests: [
                {
                    model: ctx.actualModel,
                    input: inputObj,
                    parameters: paramsObj
                }
            ],
            endpoints: [
                `${ctx.videoApiBase.versioned}/tasks/submit`,
                `${ctx.apiUrl}/tasks/submit`
            ],
            allowSyncFallback: false,
            skipMultiCharAppend: true
        };
    }
};
