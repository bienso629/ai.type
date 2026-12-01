import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

function normalizeHappyHorseRatio(aspectRatio?: string): '16:9' | '9:16' | '1:1' {
    const raw = String(aspectRatio || '').trim();
    if (raw === '9:16' || raw === '3:4' || raw === '4:5' || raw === '2:3') return '9:16';
    if (raw === '1:1') return '1:1';
    return '16:9';
}

/**
 * Handler riêng cho họ HappyHorse (happyhorse-1.0-*, happyhorse-1.1-*):
 * - R2V: input { prompt, images: [...] }, parameters { resolution: "720P"|"1080P", ratio, duration }
 * - I2V: input { prompt, img_url }, parameters { resolution: "720P"|"1080P", duration }
 * - T2V: input { prompt }, parameters { resolution: "720P"|"1080P", ratio, duration }
 */
export const happyHorseVideoHandler: VideoModelHandler = {
    id: 'happyhorse_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const lower = ctx.actualModel.toLowerCase();
        const isR2v = lower.includes('r2v');
        const isT2v = lower.includes('t2v');

        const resolution =
            ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k'
                ? '1080P'
                : '720P';
        const duration = Math.max(4, Math.min(10, Math.round(ctx.duration || ctx.config?.defaultDuration || 5)));
        const parsedSeed =
            ctx.seed !== undefined && ctx.seed !== null && String(ctx.seed).trim() !== '' && !isNaN(Number(ctx.seed))
                ? Math.round(Number(ctx.seed))
                : undefined;

        const primaryUrl = ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri || '';
        const allImgs = Array.from(
            new Set([
                ...(primaryUrl ? [primaryUrl] : []),
                ...(ctx.characterRefUrls || [])
            ].filter(Boolean))
        );

        let inputObj: any;
        const paramsObj: any = {
            resolution,
            duration,
            ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
        };

        if (isR2v) {
            inputObj = {
                prompt: ctx.prompt,
                ...(allImgs.length > 0 ? { images: allImgs.slice(0, 4) } : {})
            };
            paramsObj.ratio = normalizeHappyHorseRatio(ctx.aspectRatio);
        } else if (isT2v) {
            inputObj = { prompt: ctx.prompt };
            paramsObj.ratio = normalizeHappyHorseRatio(ctx.aspectRatio);
        } else {
            // I2V
            inputObj = {
                prompt: ctx.prompt,
                ...(allImgs[0] ? { img_url: allImgs[0] } : {})
            };
        }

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
