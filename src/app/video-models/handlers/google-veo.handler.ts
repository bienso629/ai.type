import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

/**
 * Handler riêng cho họ Google Veo (Veo 3.1 / google_sdk):
 * - duration thuộc {4, 6, 8}
 * - image / last_frame dùng bytesBase64Encoded + mimeType
 * - resolution: 720p | 1080p
 */
export const googleVeoVideoHandler: VideoModelHandler = {
    id: 'google_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        let veoDuration = Math.ceil(ctx.duration || ctx.config?.defaultDuration || 6);
        if (ctx.actualModel.toLowerCase().includes('veo')) {
            if (![4, 6, 8].includes(veoDuration)) {
                veoDuration = veoDuration >= 8 ? 8 : (veoDuration >= 6 ? 6 : 4);
            }
        }

        const veoResolution =
            ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k'
                ? '1080p'
                : '720p';

        const payload = {
            model: ctx.actualModel,
            input: {
                prompt: ctx.prompt,
                ...(ctx.refBase64RawOriginal
                    ? {
                        image: {
                            bytesBase64Encoded: ctx.refBase64RawOriginal,
                            mimeType: ctx.refMimeType
                        }
                    }
                    : {}),
                ...(ctx.endRefBase64RawOriginal
                    ? {
                        last_frame: {
                            bytesBase64Encoded: ctx.endRefBase64RawOriginal,
                            mimeType: ctx.endRefMimeType
                        }
                    }
                    : {})
            },
            parameters: {
                aspect_ratio: ctx.aspectRatio || '16:9',
                resolution: veoResolution,
                generate_audio: Boolean(ctx.outMeta?.generateAudio),
                duration: veoDuration
            }
        };

        return {
            requests: [payload],
            allowSyncFallback: true
        };
    }
};
