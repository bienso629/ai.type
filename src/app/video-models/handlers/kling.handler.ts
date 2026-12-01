import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

/**
 * Handler cho Kling v4 / Kling v4 Flash chuẩn OpenAPI AstraFlow:
 * - parameters: kling_type ('t2v' | 'i2v' | 'omni_video'), duration, resolution ('720p' | '1080p'), aspect_ratio, contents[]
 */
export const klingV4VideoHandler: VideoModelHandler = {
    id: 'kling_v4',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const isFlash = ctx.actualModel.toLowerCase().includes('flash');
        const resolution = isFlash
            ? '720p'
            : (ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k' ? '1080p' : '720p');
        const duration = Math.max(5, Math.min(10, Math.round(ctx.duration || ctx.config?.defaultDuration || 5)));

        const primaryUrl = ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri || '';
        const endUrl = ctx.hasExplicitEndFrame ? (ctx.endRefBase64Raw || ctx.endRefBase64DataUri || '') : '';
        const refVidUrl = ctx.hasExplicitRefVideo ? (ctx.endRefBase64Raw || '') : '';
        const charUrls = (ctx.characterRefUrls || []).filter(Boolean);

        const hasOmniMedia = Boolean(refVidUrl) || charUrls.length > 0;
        let payload: any;

        if (hasOmniMedia) {
            const contents: any[] = [];
            const allImgs = Array.from(
                new Set([...(primaryUrl ? [primaryUrl] : []), ...charUrls].filter(Boolean))
            );
            allImgs.slice(0, 4).forEach((u, idx) => {
                contents.push({
                    type: 'refer_image',
                    url: u,
                    id: `image_${idx + 1}`
                });
            });
            if (refVidUrl) {
                contents.push({
                    type: 'feature_video',
                    url: refVidUrl,
                    id: 'video_1'
                });
            }
            payload = {
                model: ctx.actualModel,
                input: { prompt: ctx.prompt },
                parameters: {
                    kling_type: 'omni_video',
                    duration,
                    resolution,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    ...(ctx.outMeta?.generateAudio !== undefined ? { audio: Boolean(ctx.outMeta.generateAudio) } : {}),
                    contents
                }
            };
        } else if (primaryUrl) {
            payload = {
                model: ctx.actualModel,
                input: {
                    prompt: ctx.prompt,
                    first_frame_url: primaryUrl,
                    ...(endUrl ? { last_frame_url: endUrl } : {})
                },
                parameters: {
                    kling_type: 'i2v',
                    duration,
                    resolution,
                    ...(ctx.outMeta?.generateAudio !== undefined ? { audio: Boolean(ctx.outMeta.generateAudio) } : {})
                }
            };
        } else {
            payload = {
                model: ctx.actualModel,
                input: { prompt: ctx.prompt },
                parameters: {
                    kling_type: 't2v',
                    duration,
                    resolution,
                    aspect_ratio: ctx.aspectRatio || '16:9',
                    ...(ctx.outMeta?.generateAudio !== undefined ? { audio: Boolean(ctx.outMeta.generateAudio) } : {})
                }
            };
        }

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

/**
 * Handler cho Kling v3 Omni (Kling-O3) hỗ trợ image_list với first_frame, end_frame và multi-reference <<<image_N>>>.
 */
export const klingV3OmniVideoHandler: VideoModelHandler = {
    id: 'kling_v3_omni',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const klingImageList: any[] = [];
        let modifiedPrompt = ctx.prompt;

        if (ctx.referenceImages && ctx.referenceImages.length > 0) {
            for (const ref of ctx.referenceImages) {
                let imgRaw = ref.image?.imageBytes || (typeof ref === 'string' ? ref : '');
                const imgForUpload = imgRaw;
                if (imgRaw.startsWith('data:')) {
                    imgRaw = imgRaw.split(',')[1];
                }

                const sizeKB = Math.round(imgRaw.length / 1024);
                if (sizeKB / 1024 > 10) continue;

                let imageUrl: string = imgRaw;
                try {
                    const cdnUrl = await ctx.uploadBase64ToCdn(
                        imgForUpload,
                        `kling_${ref.referenceType || 'ref'}_${Date.now()}.jpg`
                    );
                    if (cdnUrl) imageUrl = cdnUrl;
                } catch { /* fallback raw */ }

                if (ref.referenceType === 'START_FRAME' || ref.referenceType === 'STORYBOARD') {
                    klingImageList.push({ image_url: imageUrl, type: 'first_frame' });
                } else if (ref.referenceType === 'END_FRAME') {
                    klingImageList.push({ image_url: imageUrl, type: 'end_frame' });
                } else if (ref.referenceType === 'CONTROL_IMAGE') {
                    const hasStartFrame = ctx.referenceImages.some(
                        (r: any) => r.referenceType === 'START_FRAME' || r.referenceType === 'STORYBOARD'
                    );
                    if (!hasStartFrame) {
                        klingImageList.push({ image_url: imageUrl });
                        modifiedPrompt = `<<<image_${klingImageList.length}>>> [CRITICAL: The reference image is a pose/skeleton/sketch control image. DO NOT draw a skeleton or sketch. ONLY use it as a strict reference for the character's body pose, camera angle, and scene composition. Render the final output in the requested visual style.] ${modifiedPrompt}`;
                    }
                } else {
                    klingImageList.push({ image_url: imageUrl });
                    modifiedPrompt = `<<<image_${klingImageList.length}>>> ${modifiedPrompt}`;
                }
            }
        }

        if (ctx.characterRefUrls.length > 0) {
            const existingUrls = klingImageList.map((k: any) => k.image_url);
            for (const charUrl of ctx.characterRefUrls) {
                if (!existingUrls.includes(charUrl)) {
                    klingImageList.push({ image_url: charUrl });
                    modifiedPrompt = `<<<image_${klingImageList.length}>>> ${modifiedPrompt}`;
                }
            }
        }

        const klingMode =
            ctx.normalizedResolution === '4k'
                ? '4k'
                : ctx.normalizedResolution === '1080p'
                  ? 'pro'
                  : 'std';
        const omniDuration = Math.max(3, Math.min(10, Math.round(ctx.duration || ctx.config?.defaultDuration || 5)));

        const payload: any = {
            model: ctx.model,
            input: { prompt: modifiedPrompt },
            parameters: {
                mode: klingMode,
                aspect_ratio: ctx.aspectRatio || '16:9',
                duration: omniDuration,
                ...(ctx.seed !== undefined && ctx.seed !== null ? { seed: ctx.seed } : {})
            }
        };

        if (klingImageList.length > 0) {
            payload.parameters.image_list = klingImageList;
        }

        return {
            requests: [payload],
            allowSyncFallback: true,
            skipMultiCharAppend: true
        };
    }
};

/**
 * Handler cho Kling v3 tiêu chuẩn (mode std/pro/4k, image + image_tail).
 */
export const klingV3VideoHandler: VideoModelHandler = {
    id: 'kling_v3',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const klingMode =
            ctx.normalizedResolution === '4k'
                ? '4k'
                : ctx.normalizedResolution === '1080p'
                  ? 'pro'
                  : 'std';
        const klingDuration = Math.max(3, Math.min(15, Math.round(ctx.duration || ctx.config?.defaultDuration || 5)));
        const primaryImg = ctx.refBase64Raw || ctx.refBase64CdnUrl || ctx.characterRefUrls[0] || '';
        const endImg = ctx.hasExplicitEndFrame ? (ctx.endRefBase64Raw || '') : '';

        const payload: any = {
            model: ctx.model,
            input: { prompt: ctx.prompt },
            parameters: {
                mode: klingMode,
                ...(ctx.model.toLowerCase() === 'kling-v3'
                    ? { kling_v3_type: primaryImg ? 'i2v' : 't2v' }
                    : {}),
                aspect_ratio: ctx.aspectRatio || '16:9',
                duration: klingDuration,
                ...(ctx.seed !== undefined && ctx.seed !== null ? { seed: ctx.seed } : {})
            }
        };

        if (primaryImg) {
            payload.parameters.image = primaryImg;
        }
        if (endImg) {
            payload.parameters.image_tail = endImg;
        }

        return {
            requests: [payload],
            allowSyncFallback: true
        };
    }
};

/**
 * Handler cho Kling v3 Motion Control (kling_v3_type: 'motion_control' với img_url + video_url).
 */
export const klingV3MotionVideoHandler: VideoModelHandler = {
    id: 'kling_v3_motion',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const motionControlPayload: any = {
            model: 'kling-v3',
            input: {
                prompt: ctx.prompt
            },
            parameters: {
                kling_v3_type: 'motion_control',
                character_orientation: ctx.outMeta?.characterOrientation || 'image',
                mode:
                    ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k'
                        ? 'pro'
                        : 'std',
                duration: Math.ceil(ctx.duration || 10),
                aspect_ratio: ctx.aspectRatio || '16:9'
            }
        };

        if (ctx.refBase64CdnUrl || ctx.refBase64Raw) {
            motionControlPayload.input.img_url = ctx.refBase64CdnUrl || ctx.refBase64Raw;
        }
        if (ctx.endRefBase64Raw) {
            motionControlPayload.input.video_url = ctx.endRefBase64Raw;
        }

        return {
            requests: [motionControlPayload],
            allowSyncFallback: false
        };
    }
};
