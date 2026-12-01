// Dùng chung cho cả cấu hình Video và Image
export type VideoModelPayloadFormat =
    | 'magi_2'
    | 'doubao_sdk'
    | 'wan_sdk'
    | 'minimax_h3_max'
    | 'minimax_h3'
    | 'happyhorse_sdk'
    | 'vidu_sdk'
    | 'kling_v4'
    | 'kling_v3_omni'
    | 'kling_v3'
    | 'kling_v3_motion'
    | 'google_sdk'
    | 'pixverse_sdk'
    | 'grok_video'
    | 'nested_input'
    | 'flat'
    | 'minimal_nested'
    | 'minimal_flat';

export interface VideoModelConfig {
    payloadFormat: VideoModelPayloadFormat;
    promptKey: string;
    imageKey?: string;         // e.g., 'image_url', 'first_frame_image', 'first_frame_url', 'image'
    endImageKey?: string;      // e.g., 'last_frame_image', 'last_frame_url', 'image_end', 'end_image_url'
    useDataUri: boolean;       // true if 'data:image/png;base64,...' is required
    defaultDuration?: number;  // Only applicable for video models
    // Có thể cấu hình thêm các tham số tĩnh khác
    extraParams?: Record<string, any>;
}

export const MODELVERSE_CONFIGS: Record<string, VideoModelConfig> = {
    // ----------------------
    // VIDEO MODELS
    // ----------------------
    // Magi-2 (AstraFlow / ModelVerse OpenAPI 3.1.0)
    'magi-2': {
        payloadFormat: 'magi_2',
        promptKey: 'prompt',
        imageKey: 'first_frame_url',
        endImageKey: 'last_frame_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'magi2': {
        payloadFormat: 'magi_2',
        promptKey: 'prompt',
        imageKey: 'first_frame_url',
        endImageKey: 'last_frame_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'pixverse': {
        payloadFormat: 'pixverse_sdk',
        promptKey: 'prompt',
        imageKey: 'img_url',
        useDataUri: true,
        defaultDuration: 5
    },
    'sora': {
        payloadFormat: 'flat',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // Kling Series (Kling-v4, Kling-v3, Kling-O3, Kling-v3-Motion-Control)
    'kling-v4': {
        payloadFormat: 'kling_v4',
        promptKey: 'prompt',
        imageKey: 'first_frame_url',
        endImageKey: 'last_frame_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'kling-v3-motion-control': {
        payloadFormat: 'kling_v3_motion',
        promptKey: 'prompt',
        imageKey: 'img_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'kling-v3-omni': { // Kling-O3
        payloadFormat: 'kling_v3_omni',
        promptKey: 'prompt',
        imageKey: 'image_list',      
        useDataUri: false,           
        defaultDuration: 5
    },
    'kling-v3': { // Standard Kling-v3 without omni
        payloadFormat: 'kling_v3',
        promptKey: 'prompt',
        imageKey: 'image',
        endImageKey: 'image_tail',
        useDataUri: false,           
        defaultDuration: 5
    },
    'kling': { // Fallback standard
        payloadFormat: 'kling_v3',
        promptKey: 'prompt',
        imageKey: 'image',
        endImageKey: 'image_tail',
        useDataUri: false,           
        defaultDuration: 5
    },
    // Vidu Series (ViduQ3 / ViduQ2)
    'vidu': {
        payloadFormat: 'vidu_sdk',
        promptKey: 'prompt',
        imageKey: 'first_frame_url',
        endImageKey: 'last_frame_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // Wan Series (Wan3.0, Wan2.7, Wan2.6, Wan2.5, Wan2.2)
    'wan': {
        payloadFormat: 'wan_sdk',
        promptKey: 'prompt',
        imageKey: 'img_url',
        endImageKey: 'last_frame_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // HappyHorse Series (1.0 / 1.1 I2V, T2V, R2V)
    'happyhorse': {
        payloadFormat: 'happyhorse_sdk',
        promptKey: 'prompt',
        imageKey: 'img_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // X.AI Grok Imagine Video
    'grok-imagine-video': {
        payloadFormat: 'grok_video',
        promptKey: 'prompt',
        imageKey: 'img_url',
        useDataUri: false,
        defaultDuration: 8
    },
    // Veo Series (Google Veo)
    'veo': {
        payloadFormat: 'google_sdk',  // Hoặc cấu trúc lồng nhau của google
        promptKey: 'prompt',
        imageKey: 'image',
        useDataUri: false,            // Veo dùng bytesBase64Encoded
        defaultDuration: 6
    },
    // Luma Series
    'luma': {
        payloadFormat: 'nested_input',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: true,
        defaultDuration: 5
    },
    // MiniMax-H3-Max (tách riêng: chỉ hỗ trợ text + image_url, resolution 480P/768P, duration 4..15s)
    'minimax-h3-max': {
        payloadFormat: 'minimax_h3_max',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'mixmax-h3-max': {
        payloadFormat: 'minimax_h3_max',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // MiniMax-H3 Multimodal Video Series (MiniMax-H3, minimax-h3-lite)
    'minimax-h3': {
        payloadFormat: 'minimax_h3',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'mixmax-h3': {
        payloadFormat: 'minimax_h3',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // MiniMax Legacy Series (Hailuo)
    'minimax': {
        payloadFormat: 'nested_input',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'hailuo': {
        payloadFormat: 'nested_input',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // Doubao / ByteDance (Seedance / Seedream)
    'doubao': {
        payloadFormat: 'doubao_sdk',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    'seedance': {
        payloadFormat: 'doubao_sdk',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false,
        defaultDuration: 5
    },
    // ----------------------
    // IMAGE MODELS
    // ----------------------
    'gemini': {
        payloadFormat: 'google_sdk',
        promptKey: 'prompt',
        imageKey: 'image',
        useDataUri: false
    },
    'flux': {
        payloadFormat: 'flat',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false
    },
    'stepfun': {
        payloadFormat: 'nested_input',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: true
    },
    'qwen': {
        payloadFormat: 'flat',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false
    },
    'gpt-image': {
        payloadFormat: 'flat',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false
    },
    'midjourney': {
        payloadFormat: 'nested_input',
        promptKey: 'prompt',
        imageKey: 'image_url',
        useDataUri: false
    }
};

/**
 * Trả về config cho model name. Nếu model name là Kling-O3 thì prefix sẽ là kling.
 * Nếu không tìm thấy, trả về undefined.
 */
export function getModelverseConfig(modelName: string): VideoModelConfig | undefined {
    if (!modelName) return undefined;
    if (isMagi2Model(modelName)) {
        return MODELVERSE_CONFIGS['magi-2'];
    }
    const lowerName = modelName.trim().toLowerCase();
    
    // Tìm prefix trùng khớp trong danh sách config
    for (const prefix of Object.keys(MODELVERSE_CONFIGS)) {
        if (lowerName.includes(prefix)) {
            return MODELVERSE_CONFIGS[prefix];
        }
    }
    
    return undefined;
}

export function isMagi2Model(modelName?: string | null): boolean {
    const lower = String(modelName || '').trim().toLowerCase();
    if (!lower || lower.includes('magistral') || lower.includes('imagine')) {
        return false;
    }
    return lower === 'magi' || /(?:^|[\/_-])magi[\s_-]*2(?:$|[\/._-])/i.test(lower) || /magi[\s_-]*2/i.test(lower);
}

export function isSeedanceV2PlusModel(modelName?: string | null): boolean {
    const lower = String(modelName || '').trim().toLowerCase();
    return lower.includes('seedance-2') || lower.includes('seedance2');
}

export function supportsMultimodalAudioVideo(modelName?: string | null): boolean {
    const lower = String(modelName || '').trim().toLowerCase();
    const isMiniMaxH3Audio =
        (lower.includes('minimax-h3') || lower.includes('mixmax-h3')) && !lower.includes('h3-max');
    return isSeedanceV2PlusModel(lower) || isMagi2Model(lower) || isMiniMaxH3Audio;
}

export function supportsMultimodalRefVideo(modelName?: string | null): boolean {
    const lower = String(modelName || '').trim().toLowerCase();
    const isMiniMaxH3RefVid =
        (lower.includes('minimax-h3') || lower.includes('mixmax-h3')) && !lower.includes('h3-max');
    return (
        isSeedanceV2PlusModel(lower) ||
        isMagi2Model(lower) ||
        isMiniMaxH3RefVid ||
        lower.includes('r2v') ||
        lower.includes('v2v')
    );
}

export function getMaxVideoClipDurationSec(modelName?: string | null): number {
    const lower = String(modelName || '').trim().toLowerCase();
    if (isMagi2Model(lower)) {
        return 30;
    }
    if (lower.includes('minimax-h3-lite') || lower.includes('mixmax-h3-lite')) {
        return 30;
    }
    if (lower.includes('minimax-h3') || lower.includes('mixmax-h3')) {
        return 15;
    }
    if (lower.includes('seedance-2-5') || lower.includes('seedance-2.5') || lower.includes('seedance2.5')) {
        return 30;
    }
    if (isSeedanceV2PlusModel(lower)) {
        return 15;
    }
    if (lower.includes('seedance-1-5') || lower.includes('seedance-1.5')) {
        return 12;
    }
    if (lower.includes('veo')) {
        return 8;
    }
    return 10;
}

// ==========================================
// TEXT / CHAT MODEL CONFIGURATION
// ==========================================

export type ThinkingControlMode =
    | 'thinking_object'
    | 'enable_thinking'
    | 'reasoning_effort'
    | 'gemini_thinking'
    | 'anthropic_thinking';

export interface TextModelConfig {
    // API chuẩn: openai (mặc định), anthropic (claude), gemini, custom
    apiFormat: 'openai' | 'anthropic' | 'gemini' | 'custom';
    
    // Tên endpoint thay thế nếu không dùng /chat/completions mặc định (tương đối so với gốc đã có phiên bản, VD: '/messages')
    endpointOverride?: string;
    
    // Sử dụng max_completion_tokens thay vì max_tokens (Thường dùng cho model reasoning như gpt-5, o1, o3, o4, deepseek-reasoner)
    useMaxCompletionTokens?: boolean;

    // Cơ chế điều khiển / tắt suy luận trung gian tương ứng của từng họ model
    thinkingControl?: ThinkingControlMode;
    
    // Các tham số extra tuỳ chỉnh (vd: { "search": true } cho doubao)
    extraParams?: Record<string, any>;
}

export const TEXT_MODEL_CONFIGS: Record<string, TextModelConfig> = {
    'claude': {
        apiFormat: 'anthropic',
        // Tương đối so với gốc có phiên bản => .../v1/messages. Proxy không có /messages sẽ tự lùi về /chat/completions
        endpointOverride: '/messages',
        thinkingControl: 'anthropic_thinking'
    },
    'gemini': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'deepseek-reasoner': {
        apiFormat: 'openai',
        useMaxCompletionTokens: true,
        thinkingControl: 'reasoning_effort'
    },
    'deepseek-r1': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'deepseek': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'gpt-5': {
        apiFormat: 'openai',
        useMaxCompletionTokens: true,
        thinkingControl: 'reasoning_effort'
    },
    'o1': {
        apiFormat: 'openai',
        useMaxCompletionTokens: true,
        thinkingControl: 'reasoning_effort'
    },
    'o3': {
        apiFormat: 'openai',
        useMaxCompletionTokens: true,
        thinkingControl: 'reasoning_effort'
    },
    'o4': {
        apiFormat: 'openai',
        useMaxCompletionTokens: true,
        thinkingControl: 'reasoning_effort'
    },
    'grok': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'glm': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'doubao': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'seed': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'kimi': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'moonshot': {
        apiFormat: 'openai',
        thinkingControl: 'thinking_object'
    },
    'qwen': {
        apiFormat: 'openai',
        thinkingControl: 'enable_thinking'
    },
    'qwq': {
        apiFormat: 'openai',
        thinkingControl: 'enable_thinking'
    },
    'hunyuan': {
        apiFormat: 'openai',
        thinkingControl: 'enable_thinking'
    },
    'ernie': {
        apiFormat: 'openai',
        thinkingControl: 'enable_thinking'
    },
    'minimax': {
        apiFormat: 'openai',
        thinkingControl: 'enable_thinking'
    },
    'magistral': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'mistral': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'llama': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    },
    'nemotron': {
        apiFormat: 'openai',
        thinkingControl: 'reasoning_effort'
    }
};

/**
 * Trả về config text cho model name. Nếu không có, mặc định dùng chuẩn OpenAI kèm chuẩn reasoning_effort phổ quát.
 */
export function getTextModelConfig(modelName: string): TextModelConfig {
    if (modelName) {
        const lowerName = modelName.toLowerCase();
        for (const prefix of Object.keys(TEXT_MODEL_CONFIGS)) {
            if (lowerName.includes(prefix)) {
                return TEXT_MODEL_CONFIGS[prefix];
            }
        }
    }
    // Mặc định luôn là chuẩn OpenAI với cơ chế điều khiển reasoning_effort chuẩn OpenAI
    return { apiFormat: 'openai', thinkingControl: 'reasoning_effort' };
}
