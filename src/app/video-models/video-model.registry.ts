import { isMagi2Model, VideoModelConfig, VideoModelPayloadFormat } from '../modelverse.config';
import { VideoModelHandler } from './video-model.types';
import { magi2VideoHandler } from './handlers/magi2.handler';
import { doubaoSeedanceVideoHandler } from './handlers/doubao-seedance.handler';
import { wanVideoHandler } from './handlers/wan.handler';
import { minimaxH3MaxVideoHandler, minimaxH3VideoHandler } from './handlers/minimax-h3.handler';
import { happyHorseVideoHandler } from './handlers/happyhorse.handler';
import { viduVideoHandler } from './handlers/vidu.handler';
import { grokVideoHandler } from './handlers/grok-video.handler';
import {
    klingV3MotionVideoHandler,
    klingV3OmniVideoHandler,
    klingV3VideoHandler,
    klingV4VideoHandler
} from './handlers/kling.handler';
import { googleVeoVideoHandler } from './handlers/google-veo.handler';
import { pixverseVideoHandler } from './handlers/pixverse.handler';
import {
    fallbackVideoHandler,
    flatVideoHandler,
    nestedInputVideoHandler
} from './handlers/generic-video.handler';

const HANDLER_MAP: Partial<Record<VideoModelPayloadFormat, VideoModelHandler>> = {
    magi_2: magi2VideoHandler,
    doubao_sdk: doubaoSeedanceVideoHandler,
    wan_sdk: wanVideoHandler,
    minimax_h3_max: minimaxH3MaxVideoHandler,
    minimax_h3: minimaxH3VideoHandler,
    happyhorse_sdk: happyHorseVideoHandler,
    vidu_sdk: viduVideoHandler,
    kling_v4: klingV4VideoHandler,
    kling_v3_omni: klingV3OmniVideoHandler,
    kling_v3: klingV3VideoHandler,
    kling_v3_motion: klingV3MotionVideoHandler,
    google_sdk: googleVeoVideoHandler,
    pixverse_sdk: pixverseVideoHandler,
    grok_video: grokVideoHandler,
    nested_input: nestedInputVideoHandler,
    flat: flatVideoHandler
};

/**
 * Chọn đúng handler tạo video tương ứng với từng họ model (tách biệt hoàn toàn schema,
 * tham số resolution, endpoint submit, cơ chế polling và quy tắc kiểm tra trạng thái).
 */
export function resolveVideoModelHandler(
    modelName: string,
    config?: VideoModelConfig
): VideoModelHandler {
    const lower = String(modelName || '').trim().toLowerCase();
    if (isMagi2Model(lower)) {
        return magi2VideoHandler;
    }
    if (lower === 'kling-v3-motion-control') {
        return klingV3MotionVideoHandler;
    }
    if (config?.payloadFormat && HANDLER_MAP[config.payloadFormat]) {
        return HANDLER_MAP[config.payloadFormat]!;
    }
    return fallbackVideoHandler;
}
