import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

function buildStandardInputObject(ctx: VideoGenerationBuildContext): Record<string, any> {
    const promptKey = ctx.config?.promptKey || 'prompt';
    const inputPayload: any = { [promptKey]: ctx.prompt };

    if (ctx.refBase64DataUri || ctx.refBase64Raw) {
        if (ctx.config?.imageKey) {
            // Trên AstraFlow/ModelVerse Go server, TaskInput.input.image là kiểu object (VideoImageObject),
            // tuyệt đối không gửi chuỗi string vào input.image để tránh lỗi unmarshal.
            const safeImageKey = ctx.config.imageKey === 'image' ? 'image_url' : ctx.config.imageKey;
            inputPayload[safeImageKey] = ctx.config.useDataUri
                ? ctx.refBase64DataUri
                : ctx.refBase64Raw;
        }
    }

    if (ctx.endRefBase64DataUri || ctx.endRefBase64Raw) {
        if (ctx.config?.endImageKey) {
            inputPayload[ctx.config.endImageKey] = ctx.config.useDataUri
                ? ctx.endRefBase64DataUri
                : ctx.endRefBase64Raw;
        }
    }

    if (ctx.config?.extraParams) {
        Object.assign(inputPayload, ctx.config.extraParams);
    }

    return inputPayload;
}

/**
 * Handler cho chuẩn nested_input (Wan, Vidu, Luma, MiniMax/Hailuo).
 */
export const nestedInputVideoHandler: VideoModelHandler = {
    id: 'nested_input',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const inputPayload = buildStandardInputObject(ctx);
        const safeResolution = ctx.normalizedResolution === '4k' ? '1080p' : ctx.normalizedResolution;
        const requests: any[] = [
            {
                model: ctx.actualModel,
                input: inputPayload,
                parameters: {
                    resolution: safeResolution,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    duration: Math.ceil(ctx.duration || ctx.config?.defaultDuration || 5),
                    ...(ctx.seed !== undefined && ctx.seed !== null ? { seed: ctx.seed } : {})
                }
            }
        ];

        // Bổ sung các biến thể tương thích riêng cho MiniMax / Hailuo (first_frame_image ở root)
        const lowerModel = ctx.model.toLowerCase();
        if (lowerModel.includes('minimax') || lowerModel.includes('hailuo')) {
            const primaryMiniMaxImg =
                ctx.refBase64CdnUrl ||
                ctx.refBase64DataUri ||
                (ctx.characterRefUrls.length > 0 ? ctx.characterRefUrls[0] : '');
            if (primaryMiniMaxImg) {
                const dur = Math.ceil(ctx.duration || ctx.config?.defaultDuration || 5);
                requests.push(
                    {
                        model: ctx.model,
                        prompt: ctx.prompt,
                        first_frame_image: primaryMiniMaxImg,
                        ...(ctx.characterRefUrls.length > 1
                            ? { reference_images: ctx.characterRefUrls }
                            : {}),
                        prompt_optimizer: false,
                        aspect_ratio: ctx.aspectRatio || '16:9',
                        duration: dur
                    },
                    {
                        model: ctx.model,
                        prompt: ctx.prompt,
                        image_url: primaryMiniMaxImg,
                        ...(ctx.characterRefUrls.length > 1
                            ? { reference_images: ctx.characterRefUrls }
                            : {}),
                        aspect_ratio: ctx.aspectRatio || '16:9',
                        duration: dur
                    },
                    {
                        model: ctx.model,
                        input: {
                            prompt: ctx.prompt,
                            first_frame_image: primaryMiniMaxImg,
                            ...(ctx.characterRefUrls.length > 1
                                ? { reference_images: ctx.characterRefUrls }
                                : {})
                        },
                        parameters: {
                            resolution: safeResolution,
                            aspect_ratio: ctx.aspectRatio || '16:9',
                            duration: dur
                        }
                    },
                    {
                        model: ctx.model,
                        input: {
                            prompt: ctx.prompt,
                            reference_image_urls:
                                ctx.characterRefUrls.length > 0
                                    ? ctx.characterRefUrls
                                    : [primaryMiniMaxImg]
                        },
                        parameters: {
                            resolution: safeResolution,
                            aspect_ratio: ctx.aspectRatio || '16:9',
                            duration: dur
                        }
                    }
                );
            }
        }

        return {
            requests,
            allowSyncFallback: true
        };
    }
};

/**
 * Handler cho chuẩn flat (Sora và các model cấu trúc phẳng).
 */
export const flatVideoHandler: VideoModelHandler = {
    id: 'flat',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const inputPayload = buildStandardInputObject(ctx);
        const safeResolution = ctx.normalizedResolution === '4k' ? '1080p' : ctx.normalizedResolution;
        const payload = {
            model: ctx.actualModel,
            ...inputPayload,
            resolution: safeResolution,
            aspect_ratio: ctx.aspectRatio || '16:9',
            duration: Math.ceil(ctx.duration || ctx.config?.defaultDuration || 5),
            ...(ctx.seed !== undefined && ctx.seed !== null ? { seed: ctx.seed } : {})
        };

        return {
            requests: [payload],
            allowSyncFallback: true
        };
    }
};

/**
 * Handler dự phòng cho các model video mới chưa có cấu hình riêng trong MODELVERSE_CONFIGS.
 * Lưu ý quan trọng với Go proxy AstraFlow/ModelVerse (/v1/tasks/submit):
 * - Trường `input.image` là struct `model.VideoImageObject` ({ bytesBase64Encoded, mimeType }),
 *   TUYỆT ĐỐI KHÔNG gửi chuỗi string vào `input.image` (sẽ gây lỗi JSON unmarshal).
 */
export const fallbackVideoHandler: VideoModelHandler = {
    id: 'fallback',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const primaryUrl = ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri || '';
        const endUrl = ctx.endRefBase64Raw || ctx.endRefBase64DataUri || '';
        const allRefUrls = Array.from(
            new Set([
                ...(primaryUrl ? [primaryUrl] : []),
                ...(ctx.characterRefUrls || [])
            ].filter(Boolean))
        );

        const multimodalContent: any[] = [{ type: 'text', text: ctx.prompt }];
        for (const u of allRefUrls.slice(0, 4)) {
            multimodalContent.push({
                type: 'image_url',
                role: allRefUrls.length > 1 || ctx.characterRefUrls.length > 0 ? 'reference_image' : 'first_frame',
                image_url: { url: u }
            });
        }
        if (endUrl && allRefUrls.length <= 1 && ctx.hasExplicitEndFrame) {
            multimodalContent.push({
                type: 'image_url',
                role: 'last_frame',
                image_url: { url: endUrl }
            });
        }

        const safeResolutionLower = ctx.normalizedResolution === '4k' ? '1080p' : ctx.normalizedResolution;
        const safeResolutionUpper = safeResolutionLower.toUpperCase();

        const requests: any[] = [
            // Option 0: Chuẩn đa phương thức hiện đại của AstraFlow (content[] + resolution)
            {
                model: ctx.model,
                input: {
                    content: multimodalContent
                },
                parameters: {
                    resolution: safeResolutionLower,
                    ratio: ctx.aspectRatio || '16:9',
                    duration: Math.max(4, Math.ceil(ctx.duration || 5))
                }
            },
            // Option 1: Chuẩn first_frame_url / last_frame_url + resolution (Vidu / Magi-2 / HappyHorse)
            {
                model: ctx.model,
                input: {
                    prompt: ctx.prompt,
                    ...(primaryUrl ? { first_frame_url: primaryUrl } : {}),
                    ...(primaryUrl && endUrl ? { last_frame_url: endUrl } : {})
                },
                parameters: {
                    resolution: safeResolutionLower,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    duration: Math.ceil(ctx.duration || 5)
                }
            },
            // Option 2: Chuẩn img_url + resolution IN HOA (HappyHorse / Wan)
            {
                model: ctx.model,
                input: {
                    prompt: ctx.prompt,
                    ...(primaryUrl ? { img_url: primaryUrl } : {}),
                    ...(endUrl ? { last_frame_url: endUrl } : {})
                },
                parameters: {
                    resolution: safeResolutionUpper,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    duration: Math.ceil(ctx.duration || 5)
                }
            },
            // Option 3: Chuẩn image_url + resolution (không gửi input.image dạng string)
            {
                model: ctx.model,
                input: {
                    prompt: ctx.prompt,
                    ...(primaryUrl ? { image_url: primaryUrl } : {}),
                    ...(endUrl ? { end_image_url: endUrl } : {})
                },
                parameters: {
                    resolution: safeResolutionLower,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    duration: Math.ceil(ctx.duration || 5)
                }
            },
            // Option 4: Google SDK VideoImageObject (input.image là OBJECT chuẩn)
            {
                model: ctx.model,
                input: {
                    prompt: ctx.prompt,
                    ...(ctx.refBase64RawOriginal
                        ? {
                            image: {
                                bytesBase64Encoded: ctx.refBase64RawOriginal,
                                mimeType: ctx.refMimeType
                            }
                        }
                        : {})
                },
                parameters: {
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    resolution: safeResolutionLower,
                    generate_audio: false,
                    duration: Math.ceil(
                        ctx.duration === 4 || ctx.duration === 6 || ctx.duration === 8
                            ? ctx.duration
                            : 6
                    )
                }
            },
            // Option 5: Flat với image_url + resolution
            {
                model: ctx.model,
                prompt: ctx.prompt,
                resolution: safeResolutionLower,
                aspect_ratio: ctx.aspectRatio || '16:9',
                duration: Math.ceil(ctx.duration || 5),
                ...(primaryUrl ? { image_url: primaryUrl } : {}),
                ...(endUrl ? { end_image_url: endUrl } : {})
            },
            // Option 6: Nested reference_images + resolution
            {
                model: ctx.model,
                input: {
                    prompt: ctx.prompt,
                    reference_images:
                        ctx.characterRefUrls.length > 0
                            ? ctx.characterRefUrls
                            : (ctx.referenceImages || []).filter(
                                (img: any) => img.referenceType !== 'REFERENCE_VIDEO'
                            )
                },
                parameters: {
                    resolution: safeResolutionLower,
                    aspect_ratio: ctx.aspectRatio || '16:9'
                }
            },
            // Option 7: Minimal nested + resolution
            {
                model: ctx.model,
                input: { prompt: ctx.prompt },
                parameters: { resolution: safeResolutionLower }
            },
            // Option 8: Minimal flat
            {
                model: ctx.model,
                prompt: ctx.prompt
            }
        ];

        return {
            requests,
            allowSyncFallback: true
        };
    }
};
