import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

/**
 * Handler riêng cho họ ByteDance Doubao Seedance (1.5 Pro / 2.0 / 2.5 / Global):
 * - Endpoint submit: POST /v1/tasks/submit
 * - Hỗ trợ:
 *   + AI Avatar Lip-Sync (reference_audio + reference_image)
 *   + First-frame / Last-frame (ratio: "adaptive")
 *   + Reference Media (tối đa 4 reference_image + tùy chọn reference_video)
 * - Tích hợp cache Volcengine Asset URI (asset://) qua ctx.resolveVolceMediaUrl.
 */
export const doubaoSeedanceVideoHandler: VideoModelHandler = {
    id: 'doubao_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const lowerSeedanceModel = ctx.actualModel.toLowerCase();
        const isSeedance15Model =
            lowerSeedanceModel.includes('1-5') || lowerSeedanceModel.includes('1.5');
        const isSeedanceV2Plus = !isSeedance15Model;
        const isSeedance25Model =
            lowerSeedanceModel.includes('2-5') || lowerSeedanceModel.includes('2.5');
        const seedanceAssetRegion: 'cn' | 'overseas' = lowerSeedanceModel.includes('global')
            ? 'overseas'
            : 'cn';

        const resolveSeedanceMediaUrl = (rawUrl: string): string =>
            ctx.resolveVolceMediaUrl(rawUrl, seedanceAssetRegion);

        let seedancePrompt = (isSeedanceV2Plus ? ctx.rawCleanPrompt : ctx.prompt) || '';
        if (seedancePrompt.length > 2480) {
            seedancePrompt = seedancePrompt.substring(0, 2480);
        }

        const contentArr: any[] = [];
        if (seedancePrompt) {
            contentArr.push({ type: 'text', text: seedancePrompt });
        }

        const validSeedanceRatios = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'];
        const normalizedRequestedRatio =
            ctx.aspectRatio && validSeedanceRatios.includes(ctx.aspectRatio)
                ? ctx.aspectRatio
                : '16:9';
        let effectiveRatio = normalizedRequestedRatio;

        const maxSeedanceDuration = isSeedance25Model ? 30 : (isSeedance15Model ? 12 : 15);
        const requestedDur =
            ctx.duration !== undefined && ctx.duration !== null
                ? Number(ctx.duration)
                : (ctx.config?.defaultDuration || 5);
        const clampedDuration =
            requestedDur === -1 || (requestedDur === 0 && isSeedanceV2Plus)
                ? -1
                : Math.max(
                    4,
                    Math.min(
                        maxSeedanceDuration,
                        Math.round(requestedDur || ctx.config?.defaultDuration || 5)
                    )
                );
        const seedanceResolution =
            ctx.normalizedResolution === '4k' ? '1080p' : ctx.normalizedResolution;

        let parsedSeed: number | undefined = undefined;
        if (ctx.seed !== undefined && ctx.seed !== null && String(ctx.seed).trim() !== '') {
            const num = Number(ctx.seed);
            if (!isNaN(num)) {
                parsedSeed = Math.round(num);
            }
        }

        // [AI AVATAR / REFERENCE AUDIO] Đồng bộ khẩu hình nhân vật theo giọng đọc (.mp3 / .wav) trên Seedance 2.0 / 2.5
        let resolvedAudioUrls: string[] = [];
        let detectedAudioDurationSec = 0;
        if (isSeedanceV2Plus && ctx.refAudioItems.length > 0) {
            const maxAudioSlots = isSeedance25Model ? 10 : 3;
            const prepAudio = await ctx.prepareReferenceAudioUrls(
                ctx.refAudioItems,
                maxSeedanceDuration
            );
            resolvedAudioUrls = prepAudio.urls.slice(0, maxAudioSlots);
            detectedAudioDurationSec = prepAudio.durationSec;
        }

        const requests: any[] = [];

        if (isSeedanceV2Plus && resolvedAudioUrls.length > 0) {
            let avatarPrompt = (ctx.rawCleanPrompt || ctx.prompt || '').trim();
            const avatarLipSyncHint =
                '[AI Avatar Lip-Sync: The character in the reference image speaks naturally to the camera with accurate mouth/lip-sync, facial expressions, head nods, and gestures strictly synchronized to the speech rhythm and dialogue in the reference audio.]';
            if (!avatarPrompt.includes('AI Avatar Lip-Sync')) {
                const maxBaseLen = Math.max(200, 2480 - avatarLipSyncHint.length - 2);
                if (avatarPrompt.length > maxBaseLen) {
                    avatarPrompt = avatarPrompt.substring(0, maxBaseLen);
                }
                avatarPrompt = avatarPrompt
                    ? `${avatarPrompt}\n${avatarLipSyncHint}`
                    : avatarLipSyncHint;
            } else if (avatarPrompt.length > 2480) {
                avatarPrompt = avatarPrompt.substring(0, 2480);
            }

            const avatarDuration =
                detectedAudioDurationSec > 0
                    ? Math.max(4, Math.min(maxSeedanceDuration, Math.ceil(detectedAudioDurationSec)))
                    : (clampedDuration === -1 ? 5 : clampedDuration);

            // Quy tắc bắt buộc của Volcengine Seedance 2.0 / 2.5:
            // Khi có reference_audio trong content, KHÔNG trộn first_frame/last_frame với reference media.
            const avatarRefImgs: string[] = [];
            const primaryFrameImg = ctx.refBase64CdnUrl || ctx.refBase64Raw;
            if (ctx.hasExplicitStartFrame && primaryFrameImg) {
                avatarRefImgs.push(primaryFrameImg);
            } else {
                if (primaryFrameImg && !avatarRefImgs.includes(primaryFrameImg)) {
                    avatarRefImgs.push(primaryFrameImg);
                }
                for (const cUrl of ctx.characterRefUrls) {
                    if (cUrl && !avatarRefImgs.includes(cUrl) && avatarRefImgs.length < 4) {
                        avatarRefImgs.push(cUrl);
                    }
                }
            }

            const buildOmniRefAvatarTask = (resOverride?: string) => {
                const omniContent: any[] = [{ type: 'text', text: avatarPrompt }];
                for (const imgUrl of avatarRefImgs) {
                    omniContent.push({
                        type: 'image_url',
                        image_url: { url: resolveSeedanceMediaUrl(imgUrl) },
                        role: 'reference_image'
                    });
                }
                if (ctx.hasExplicitRefVideo && ctx.endRefBase64Raw) {
                    omniContent.push({
                        type: 'video_url',
                        video_url: { url: resolveSeedanceMediaUrl(ctx.endRefBase64Raw) },
                        role: 'reference_video'
                    });
                }
                for (const aUrl of resolvedAudioUrls) {
                    omniContent.push({
                        type: 'audio_url',
                        audio_url: { url: resolveSeedanceMediaUrl(aUrl) },
                        role: 'reference_audio'
                    });
                }
                return {
                    model: ctx.actualModel,
                    input: { content: omniContent },
                    parameters: {
                        ratio: normalizedRequestedRatio,
                        resolution: resOverride || seedanceResolution,
                        duration: avatarDuration,
                        generate_audio: true,
                        ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
                    }
                };
            };

            requests.push(buildOmniRefAvatarTask(seedanceResolution));
            if (seedanceResolution === '1080p') {
                requests.push(buildOmniRefAvatarTask('720p'));
            }
        } else {
            if (ctx.hasExplicitStartFrame || ctx.hasExplicitEndFrame) {
                if (ctx.hasExplicitStartFrame && (ctx.refBase64CdnUrl || ctx.refBase64Raw)) {
                    const firstUrl = ctx.refBase64CdnUrl || ctx.refBase64Raw;
                    contentArr.push({
                        type: 'image_url',
                        image_url: { url: resolveSeedanceMediaUrl(firstUrl) },
                        role: 'first_frame'
                    });
                }
                if (ctx.hasExplicitEndFrame && ctx.endRefBase64Raw) {
                    contentArr.push({
                        type: 'image_url',
                        image_url: { url: resolveSeedanceMediaUrl(ctx.endRefBase64Raw) },
                        role: 'last_frame'
                    });
                }
                effectiveRatio = 'adaptive';
            } else if (isSeedanceV2Plus) {
                const refImgs =
                    ctx.characterRefUrls.length > 0
                        ? ctx.characterRefUrls.slice(0, 4)
                        : (ctx.refBase64CdnUrl || ctx.refBase64Raw
                            ? [ctx.refBase64CdnUrl || ctx.refBase64Raw]
                            : []);
                for (const imgUrl of refImgs) {
                    contentArr.push({
                        type: 'image_url',
                        image_url: { url: resolveSeedanceMediaUrl(imgUrl) },
                        role: 'reference_image'
                    });
                }
                if (ctx.hasExplicitRefVideo && ctx.endRefBase64Raw) {
                    contentArr.push({
                        type: 'video_url',
                        video_url: { url: resolveSeedanceMediaUrl(ctx.endRefBase64Raw) },
                        role: 'reference_video'
                    });
                }
                effectiveRatio = normalizedRequestedRatio;
            } else {
                // Seedance 1.5 Pro chỉ hỗ trợ role: "first_frame" | "last_frame"
                const fallbackFrameUrl =
                    ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.characterRefUrls[0] || '';
                if (fallbackFrameUrl) {
                    contentArr.push({
                        type: 'image_url',
                        image_url: { url: resolveSeedanceMediaUrl(fallbackFrameUrl) },
                        role: 'first_frame'
                    });
                    effectiveRatio = 'adaptive';
                } else {
                    effectiveRatio = normalizedRequestedRatio;
                }
            }

            const seedanceParams: any = {
                ratio: effectiveRatio,
                resolution: seedanceResolution,
                duration: clampedDuration,
                ...(ctx.outMeta?.generateAudio ? { generate_audio: true } : {}),
                ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
            };

            requests.push({
                model: ctx.actualModel,
                input: {
                    content: contentArr
                },
                parameters: seedanceParams
            });
        }

        return {
            requests,
            endpoints: [
                `${ctx.videoApiBase.versioned}/tasks/submit`,
                `${ctx.apiUrl}/tasks/submit`
            ],
            allowSyncFallback: false,
            skipMultiCharAppend: true
        };
    }
};
