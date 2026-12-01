import { VideoModelConfig, VideoModelPayloadFormat } from '../modelverse.config';

export interface VideoGenerationOutMeta {
    url?: string | null;
    duration?: number;
    avatarDialogueText?: string;
    generateAudio?: boolean;
    _isInternalAvatarSegment?: boolean;
    characterOrientation?: 'video' | 'image';
    _retriedSeedanceVideoEdit?: boolean;
}

export interface VideoTaskStatusResult {
    state: 'pending' | 'success' | 'failed';
    rawStatus: string;
    videoUrl?: string;
    errorMessage?: string;
}

export interface VideoGenerationBuildContext {
    model: string;
    actualModel: string;
    config?: VideoModelConfig;
    prompt: string;
    rawCleanPrompt: string;
    aspectRatio?: string;
    duration?: number;
    seed?: number;
    normalizedResolution: '480p' | '720p' | '1080p' | '4k';
    referenceImages?: any[];
    refAudioItems: any[];
    hasExplicitStartFrame: boolean;
    hasExplicitEndFrame: boolean;
    hasExplicitRefVideo: boolean;
    refBase64Raw: string;
    refBase64RawOriginal: string;
    refBase64DataUri: string;
    refBase64CdnUrl: string;
    refMimeType: string;
    endRefBase64Raw: string;
    endRefBase64RawOriginal: string;
    endRefBase64DataUri: string;
    endRefMimeType: string;
    characterRefUrls: string[];
    outMeta?: VideoGenerationOutMeta;
    apiUrl: string;
    apiKey: string;
    videoApiBase: { root: string; versioned: string };
    seedanceOriginalMediaMap: Map<string, string>;
    uploadBase64ToCdn: (
        base64DataUri: string,
        filename?: string,
        folder?: string
    ) => Promise<string | null>;
    prepareReferenceAudioUrls: (
        audioItems: any[],
        maxDurationSec: number
    ) => Promise<{ urls: string[]; durationSec: number }>;
    resolveVolceMediaUrl: (
        rawUrl: string,
        region: 'cn' | 'overseas'
    ) => string;
}

export interface VideoModelBuildResult {
    requests: any[];
    /** Danh sách endpoint submit riêng cho model; nếu bỏ trống sẽ dùng bộ endpoint mặc định */
    endpoints?: string[];
    /** Có cho phép fallback sang /images/generations nếu /tasks/submit thất bại hay không */
    allowSyncFallback: boolean;
    /** Bỏ qua bước tự ghép thêm option multi-character mặc định nếu model đã xử lý native */
    skipMultiCharAppend?: boolean;
}

export interface VideoModelHandler {
    readonly id: VideoModelPayloadFormat | 'fallback';
    buildRequests(ctx: VideoGenerationBuildContext): Promise<VideoModelBuildResult>;
    resolvePollUrl?(taskEndpointUsed: string, taskId: string, fallbackBaseUrl: string): string;
    parseStatusResponse?(data: any): VideoTaskStatusResult;
}
