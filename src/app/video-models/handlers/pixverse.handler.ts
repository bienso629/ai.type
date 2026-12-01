import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

function ensurePixverseDataOrUrl(raw: string): string {
    if (!raw) return '';
    if (raw.startsWith('data:') || raw.startsWith('http')) return raw;
    return `data:image/png;base64,${raw}`;
}

/**
 * Handler riêng cho họ PixVerse (pixverse_sdk):
 * - input: prompt (<= 800 ký tự), first_frame_url, last_frame_url, img_url
 * - parameters: resolution (540p/720p/1080p), duration, aspect_ratio (chỉ khi không có ảnh)
 */
export const pixverseVideoHandler: VideoModelHandler = {
    id: 'pixverse_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        let firstFrameBase64Raw = '';
        let lastFrameBase64Raw = '';
        let imgUrlBase64Raw = '';

        if (ctx.referenceImages && ctx.referenceImages.length > 0) {
            const startImgObj = ctx.referenceImages.find(
                (img: any) => img.referenceType === 'START_FRAME' || img.referenceType === 'STORYBOARD'
            );
            if (startImgObj) {
                const raw = startImgObj.image?.imageBytes || (typeof startImgObj === 'string' ? startImgObj : '');
                firstFrameBase64Raw = ensurePixverseDataOrUrl(raw);
            }

            const endImgObj = ctx.referenceImages.find((img: any) => img.referenceType === 'END_FRAME');
            if (endImgObj) {
                const raw = endImgObj.image?.imageBytes || (typeof endImgObj === 'string' ? endImgObj : '');
                lastFrameBase64Raw = ensurePixverseDataOrUrl(raw);
            }

            const controlImgObj = ctx.referenceImages.find((img: any) => img.referenceType === 'CONTROL_IMAGE');
            if (controlImgObj) {
                const raw = controlImgObj.image?.imageBytes || (typeof controlImgObj === 'string' ? controlImgObj : '');
                imgUrlBase64Raw = ensurePixverseDataOrUrl(raw);
            }
        }

        if (!firstFrameBase64Raw && !imgUrlBase64Raw) {
            const fallbackImg =
                ctx.refBase64DataUri ||
                ctx.refBase64Raw ||
                (ctx.characterRefUrls && ctx.characterRefUrls[0]) ||
                '';
            if (fallbackImg) {
                imgUrlBase64Raw = ensurePixverseDataOrUrl(fallbackImg);
            }
        }
        if (!lastFrameBase64Raw && ctx.hasExplicitEndFrame && (ctx.endRefBase64DataUri || ctx.endRefBase64Raw)) {
            lastFrameBase64Raw = ensurePixverseDataOrUrl(ctx.endRefBase64DataUri || ctx.endRefBase64Raw);
        }

        let sanitizedPrompt = ctx.prompt.replace(/\n/g, ' ').trim();
        if (sanitizedPrompt.length > 800) {
            sanitizedPrompt = sanitizedPrompt.substring(0, 800);
        }

        const inputPayload: any = { prompt: sanitizedPrompt };
        if (firstFrameBase64Raw) inputPayload.first_frame_url = firstFrameBase64Raw;
        if (lastFrameBase64Raw) inputPayload.last_frame_url = lastFrameBase64Raw;
        if (imgUrlBase64Raw) inputPayload.img_url = imgUrlBase64Raw;

        const payload = {
            model: ctx.model.toLowerCase(),
            input: inputPayload,
            parameters: {
                resolution:
                    ctx.normalizedResolution === '480p'
                        ? '540p'
                        : ctx.normalizedResolution === '4k'
                          ? '1080p'
                          : ctx.normalizedResolution,
                ...(!firstFrameBase64Raw && !lastFrameBase64Raw && !imgUrlBase64Raw
                    ? { aspect_ratio: ctx.aspectRatio || '16:9' }
                    : {}),
                duration: Math.ceil(ctx.duration || ctx.config?.defaultDuration || 5),
                ...(ctx.outMeta?.generateAudio !== undefined
                    ? { generate_audio: Boolean(ctx.outMeta.generateAudio) }
                    : {}),
                ...(ctx.seed !== undefined && ctx.seed !== null ? { seed: ctx.seed } : {})
            }
        };

        return {
            requests: [payload],
            allowSyncFallback: true
        };
    }
};
