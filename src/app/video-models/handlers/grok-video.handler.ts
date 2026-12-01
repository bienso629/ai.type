import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

const GROK_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;

function normalizeGrokRatio(aspectRatio?: string): string {
    const raw = String(aspectRatio || '').trim();
    if ((GROK_RATIOS as readonly string[]).includes(raw)) return raw;
    if (raw === '4:5') return '3:4';
    return '16:9';
}

/**
 * Handler riêng cho X.AI Grok Imagine Video (grok-imagine-video):
 * - Chuẩn OpenAPI AstraFlow: `required: ["resolution", "aspect_ratio", "duration"]`.
 * - `resolution` chỉ nhận "480p" | "720p".
 */
export const grokVideoHandler: VideoModelHandler = {
    id: 'grok_video',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const primaryUrl =
            ctx.refBase64CdnUrl ||
            ctx.refBase64Raw ||
            ctx.characterRefUrls[0] ||
            ctx.refBase64DataUri ||
            '';

        const payload = {
            model: ctx.actualModel,
            input: {
                prompt: ctx.prompt,
                ...(primaryUrl ? { img_url: primaryUrl } : {})
            },
            parameters: {
                resolution: ctx.normalizedResolution === '480p' ? '480p' : '720p',
                aspect_ratio: normalizeGrokRatio(ctx.aspectRatio),
                duration: Math.max(4, Math.min(15, Math.round(ctx.duration || ctx.config?.defaultDuration || 8)))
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
    }
};
