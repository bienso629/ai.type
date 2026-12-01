import {
    VideoGenerationBuildContext,
    VideoModelBuildResult,
    VideoModelHandler
} from '../video-model.types';

function toWanUpperResolution(normRes: '480p' | '720p' | '1080p' | '4k', allow480 = false): string {
    if (normRes === '1080p' || normRes === '4k') return '1080P';
    if (normRes === '480p' && allow480) return '480P';
    return '720P';
}

function normalizeWanRatio(aspectRatio?: string): string {
    const valid = ['16:9', '9:16', '1:1', '4:3', '3:4'];
    const raw = String(aspectRatio || '').trim();
    if (valid.includes(raw)) return raw;
    if (raw === '4:5') return '3:4';
    if (raw === '2:3') return '9:16';
    if (raw === '3:2') return '4:3';
    return '16:9';
}

function ratioToWan26Size(aspectRatio?: string, is1080 = false): string {
    const r = normalizeWanRatio(aspectRatio);
    if (r === '9:16') return is1080 ? '1080x1920' : '720x1280';
    if (r === '1:1') return is1080 ? '1080x1080' : '960x960';
    if (r === '3:4') return is1080 ? '960x1280' : '720x960';
    if (r === '4:3') return is1080 ? '1280x960' : '960x720';
    return is1080 ? '1920x1080' : '1280x720';
}

async function ensureWanPublicUrl(
    ctx: VideoGenerationBuildContext,
    raw: string,
    defaultMime: string,
    prefix: string,
    ext: string,
    folder?: string
): Promise<string> {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const dataUri = trimmed.startsWith('data:') ? trimmed : `data:${defaultMime};base64,${trimmed}`;
    try {
        const uploaded = await ctx.uploadBase64ToCdn(dataUri, `${prefix}_${Date.now()}.${ext}`, folder);
        if (uploaded && /^https?:\/\//i.test(uploaded)) return uploaded;
    } catch { /* fallback */ }
    return dataUri;
}

/**
 * Handler riêng cho họ Qwen Wan (Wan 3.0, Wan 2.7 I2V/T2V/R2V, Wan 2.6, Wan 2.5):
 * - Chuẩn OpenAPI AstraFlow: dùng resolution IN HOA ("480P" | "720P" | "1080P").
 * - Wan 3.0 & Wan 2.7 dùng mảng `input.media: [{ type: 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video' | 'driving_audio', url }]`.
 * - Wan 2.6 R2V dùng `input.reference_urls`.
 * - Wan 2.6 / 2.5 I2V dùng `input.img_url`.
 */
export const wanVideoHandler: VideoModelHandler = {
    id: 'wan_sdk',

    async buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult> {
        const lower = ctx.actualModel.toLowerCase();
        const isWan3 = lower.includes('wan3');
        const isWan27 = lower.includes('wan2.7') || lower.includes('wan2-7');
        const isWan26R2v = (lower.includes('wan2.6') || lower.includes('wan2-6')) && lower.includes('r2v');
        const isT2vOnly = lower.includes('t2v');

        const firstUrl = ctx.hasExplicitStartFrame || ctx.refBase64CdnUrl || ctx.refBase64Raw
            ? await ensureWanPublicUrl(
                ctx,
                ctx.refBase64CdnUrl || ctx.refBase64Raw || ctx.refBase64DataUri,
                ctx.refMimeType || 'image/png',
                'wan_first',
                'png'
            )
            : '';
        const lastUrl = ctx.hasExplicitEndFrame && (ctx.endRefBase64Raw || ctx.endRefBase64DataUri)
            ? await ensureWanPublicUrl(
                ctx,
                ctx.endRefBase64Raw || ctx.endRefBase64DataUri,
                ctx.endRefMimeType || 'image/png',
                'wan_last',
                'png'
            )
            : '';

        const refImgs: string[] = [];
        for (const u of ctx.characterRefUrls || []) {
            if (refImgs.length >= 4) break;
            const pub = await ensureWanPublicUrl(ctx, u, 'image/png', 'wan_ref', 'png');
            if (pub && !refImgs.includes(pub)) refImgs.push(pub);
        }

        const refVidUrl = ctx.hasExplicitRefVideo && ctx.endRefBase64Raw
            ? await ensureWanPublicUrl(ctx, ctx.endRefBase64Raw, 'video/mp4', 'wan_vid', 'mp4', 'videos')
            : '';

        let drivingAudioUrl = '';
        if (ctx.refAudioItems && ctx.refAudioItems.length > 0) {
            const prep = await ctx.prepareReferenceAudioUrls(ctx.refAudioItems, 15);
            if (prep.urls.length > 0) {
                drivingAudioUrl = await ensureWanPublicUrl(ctx, prep.urls[0], 'audio/wav', 'wan_aud', 'wav', 'audios');
            }
        }

        const parsedSeed =
            ctx.seed !== undefined && ctx.seed !== null && String(ctx.seed).trim() !== '' && !isNaN(Number(ctx.seed))
                ? Math.round(Number(ctx.seed))
                : undefined;

        let payload: any;

        if (isWan3 || isWan27) {
            const isR2v = lower.includes('r2v');
            const media: any[] = [];

            if (!isT2vOnly) {
                if (isR2v || (isWan3 && !ctx.hasExplicitStartFrame && refImgs.length > 0)) {
                    const allImgs = firstUrl ? [firstUrl, ...refImgs.filter((x) => x !== firstUrl)] : refImgs;
                    for (const u of allImgs.slice(0, 4)) {
                        media.push({ type: 'reference_image', url: u });
                    }
                    if (refVidUrl) {
                        media.push({ type: 'reference_video', url: refVidUrl });
                    }
                } else {
                    const startCandidate = firstUrl || refImgs[0] || '';
                    if (startCandidate) {
                        media.push({ type: 'first_frame', url: startCandidate });
                    }
                    if (lastUrl && startCandidate) {
                        media.push({ type: 'last_frame', url: lastUrl });
                    }
                    if (drivingAudioUrl) {
                        media.push({ type: 'driving_audio', url: drivingAudioUrl });
                    }
                }
            }

            const rawDur = Math.round(ctx.duration || ctx.config?.defaultDuration || 5);
            let wanDuration = Math.max(5, Math.min(15, rawDur));
            if (isWan27 && !isR2v) {
                wanDuration = rawDur >= 10 ? (isT2vOnly && rawDur >= 15 ? 15 : 10) : 5;
            }

            const wanRes = toWanUpperResolution(ctx.normalizedResolution, isR2v);
            const paramsObj: any = {
                resolution: wanRes,
                duration: wanDuration,
                ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
            };

            if (isWan3) {
                paramsObj.ratio = normalizeWanRatio(ctx.aspectRatio);
                paramsObj.audio = Boolean(ctx.outMeta?.generateAudio);
            } else if (isR2v) {
                paramsObj.ratio = normalizeWanRatio(ctx.aspectRatio);
                paramsObj.prompt_extend = true;
                paramsObj.watermark = false;
            } else if (isT2vOnly) {
                const r = normalizeWanRatio(ctx.aspectRatio);
                paramsObj.ratio = r === '9:16' ? '9:16' : '16:9';
                paramsObj.prompt_extend = true;
                paramsObj.watermark = false;
            } else {
                paramsObj.prompt_extend = true;
                paramsObj.watermark = false;
            }

            payload = {
                model: ctx.actualModel,
                input: {
                    prompt: ctx.prompt,
                    ...(media.length > 0 ? { media } : {})
                },
                parameters: paramsObj
            };
        } else if (isWan26R2v) {
            const refUrls = Array.from(
                new Set([
                    ...(refVidUrl ? [refVidUrl] : []),
                    ...(firstUrl ? [firstUrl] : []),
                    ...refImgs
                ].filter(Boolean))
            );
            const is1080 = ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k';
            payload = {
                model: ctx.actualModel,
                input: {
                    prompt: ctx.prompt,
                    ...(refUrls.length > 0 ? { reference_urls: refUrls } : {})
                },
                parameters: {
                    resolution: is1080 ? '1080P' : '720P',
                    size: ratioToWan26Size(ctx.aspectRatio, is1080),
                    duration: Math.round(ctx.duration || 5) >= 10 ? 10 : 5,
                    shot_type: 'single',
                    ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
                }
            };
        } else {
            // Wan 2.6 / 2.5 / 2.2 I2V & T2V
            const imgUrl = firstUrl || refImgs[0] || '';
            const rawDur = Math.round(ctx.duration || 5);
            const wanDur = rawDur >= 15 ? 15 : (rawDur >= 10 ? 10 : 5);
            payload = {
                model: ctx.actualModel,
                input: {
                    prompt: ctx.prompt,
                    ...(!isT2vOnly && imgUrl ? { img_url: imgUrl } : {})
                },
                parameters: {
                    resolution: toWanUpperResolution(ctx.normalizedResolution, false),
                    duration: wanDur,
                    prompt_extend: true,
                    ...(isT2vOnly ? { size: ratioToWan26Size(ctx.aspectRatio, ctx.normalizedResolution === '1080p' || ctx.normalizedResolution === '4k') } : {}),
                    ...(parsedSeed !== undefined ? { seed: parsedSeed } : {})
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
