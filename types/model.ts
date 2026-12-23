/**
 * 模型抽象层类型定义
 * 定义模型注册、配置和适配器相关的所有类型
 */

import type { VideoDuration } from '../core/types';

// ============================================
// 基础类型
// ============================================

/**
 * 模型类型
 */
export type ModelType = 'chat' | 'image' | 'video' | 'audio';

/**
 * 横竖屏比例类型
 */
export type AspectRatio = '16:9' | '9:16' | '1:1';

/**
 * 图片模型 API 协议类型
 * gemini: Google generateContent 风格
 * openai: OpenAI Images API 风格
 */
export type ImageApiFormat = 'gemini' | 'openai';

/**
 * 图片结果选择模式
 * first: 直接使用第一张
 * pick-one: 返回多张候选图后由用户选择一张
 */
export type ImageResultSelectionMode = 'first' | 'pick-one';

/**
 * 视频时长类型（仅异步视频模式支持）
 */
export type { VideoDuration } from '../core/types';

/**
 * 视频生成模式
 */
export type VideoMode = 'sync' | 'async';

/**
 * 音频输出格式
 */
export type AudioOutputFormat = 'wav' | 'mp3';

// ============================================
// 模型参数配置
// ============================================

/**
 * 对话模型参数
 */
export interface ChatModelParams {
  temperature: number;           // 温度 0-2，默认 0.7
  maxTokens?: number;            // 最大 token，留空表示不限制
  topP?: number;                 // Top P，可选
  frequencyPenalty?: number;     // 频率惩罚，可选
  presencePenalty?: number;      // 存在惩罚，可选
}

/**
 * 图片模型参数
 */
export interface ImageModelParams {
  defaultAspectRatio: AspectRatio;
  supportedAspectRatios: AspectRatio[];
  apiFormat?: ImageApiFormat;
  outputImageCount?: number;
  resultSelectionMode?: ImageResultSelectionMode;
  aspectRatioSizeMap?: Partial<Record<AspectRatio, string>>;
}

/**
 * 视频模型参数
 */
export interface VideoModelParams {
  mode: VideoMode;                        // sync=Veo, async=Sora
  defaultAspectRatio: AspectRatio;
  supportedAspectRatios: AspectRatio[];
  defaultDuration: VideoDuration;
  supportedDurations: VideoDuration[];
}

/**
 * 配音模型参数
 */
export interface AudioModelParams {
  defaultVoice: string;                   // 默认音色
  outputFormat: AudioOutputFormat;        // 输出音频格式
}

/**
 * 模型参数联合类型
 */
export type ModelParams = ChatModelParams | ImageModelParams | VideoModelParams | AudioModelParams;

// ============================================
// 模型定义
// ============================================

/**
 * 模型定义基础接口
 */
export interface ModelDefinitionBase {
  id: string;                    // 唯一标识，如 'gpt-5.1'
  apiModel?: string;             // API 实际模型名（可与其他模型重复）
  name: string;                  // 显示名称，如 'GPT-5.1'
  type: ModelType;               // 模型类型
  providerId: string;            // 提供商 ID
  endpoint?: string;             // API 端点（可覆盖默认）
  description?: string;          // 描述
  priceHint?: string;            // 价格提示（文本即可，如“较高 / 便宜 / 价格很高”）
  isBuiltIn: boolean;            // 是否内置（内置模型不可删除）
  isEnabled: boolean;            // 是否启用
  apiKey?: string;               // 模型专属 API Key（可选，为空时使用全局 Key）
}

/**
 * 对话模型定义
 */
export interface ChatModelDefinition extends ModelDefinitionBase {
  type: 'chat';
  params: ChatModelParams;
}

/**
 * 图片模型定义
 */
export interface ImageModelDefinition extends ModelDefinitionBase {
  type: 'image';
  params: ImageModelParams;
}

/**
 * 视频模型定义
 */
export interface VideoModelDefinition extends ModelDefinitionBase {
  type: 'video';
  params: VideoModelParams;
}

/**
 * 配音模型定义
 */
export interface AudioModelDefinition extends ModelDefinitionBase {
  type: 'audio';
  params: AudioModelParams;
}

/**
 * 模型定义联合类型
 */
export type ModelDefinition =
  | ChatModelDefinition
  | ImageModelDefinition
  | VideoModelDefinition
  | AudioModelDefinition;

// ============================================
// 提供商定义
// ============================================

/**
 * 模型提供商配置
 */
export interface ModelProvider {
  id: string;                    // 唯一标识
  name: string;                  // 显示名称
  baseUrl: string;               // API 基础 URL
  apiKey?: string;               // 独立 API Key（可选）
  isBuiltIn: boolean;            // 是否内置
  isDefault: boolean;            // 是否为默认提供商
}

// ============================================
// 注册中心状态
// ============================================

/**
 * 激活的模型配置
 */
export interface ActiveModels {
  chat: string;                  // 当前激活的对话模型 ID
  image: string;                 // 当前激活的图片模型 ID
  video: string;                 // 当前激活的视频模型 ID
  audio: string;                 // 当前激活的配音模型 ID
}

/**
 * 模型注册中心状态
 */
export interface ModelRegistryState {
  providers: ModelProvider[];
  models: ModelDefinition[];
  activeModels: ActiveModels;
  globalApiKey?: string;
}

// ============================================
// 服务调用参数
// ============================================

/**
 * 对话服务调用参数
 */
export interface ChatOptions {
  prompt: string;
  systemPrompt?: string;
  responseFormat?: 'text' | 'json';
  timeout?: number;
  // 可选覆盖模型参数
  overrideParams?: Partial<ChatModelParams>;
}

/**
 * 图片生成调用参数
 */
export interface ImageGenerateOptions {
  prompt: string;
  referenceImages?: string[];
  aspectRatio?: AspectRatio;
}

/**
 * 视频生成调用参数
 */
export interface VideoGenerateOptions {
  prompt: string;
  startImage?: string;
  endImage?: string;
  referenceImages?: string[];
  aspectRatio?: AspectRatio;
  duration?: VideoDuration;
}

// ============================================
// 默认值常量
// ============================================

/**
 * 默认对话模型参数
 */
export const DEFAULT_CHAT_PARAMS: ChatModelParams = {
  temperature: 0.7,
  maxTokens: undefined,
};

/**
 * 默认图片模型参数
 * 注意：Gemini 3 Pro Image 只支持横屏(16:9)和竖屏(9:16)，不支持方形(1:1)
 */
export const DEFAULT_IMAGE_PARAMS: ImageModelParams = {
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  apiFormat: 'gemini',
  outputImageCount: 1,
  resultSelectionMode: 'first',
};

/**
 * OpenAI Images API 默认参数
 */
export const DEFAULT_IMAGE_PARAMS_OPENAI: ImageModelParams = {
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  apiFormat: 'openai',
  outputImageCount: 1,
  resultSelectionMode: 'first',
};

/**
 * 默认视频模型参数 (Veo 首尾帧模式)
 */
export const DEFAULT_VIDEO_PARAMS_VEO: VideoModelParams = {
  mode: 'sync',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],  // Veo 不支持 1:1
  defaultDuration: 8,
  supportedDurations: [8],  // Veo 固定时长
};

/**
 * 默认视频模型参数 (Sora)
 */
export const DEFAULT_VIDEO_PARAMS_SORA: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16', '1:1'],
  defaultDuration: 8,
  supportedDurations: [4, 5, 6, 7, 8, 9, 10, 11, 12],
};

export const DEFAULT_VIDEO_PARAMS_BACH: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 5,
  supportedDurations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
};

export const DEFAULT_VIDEO_PARAMS_MUSE_2: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 5,
  supportedDurations: [
    5, 6, 7, 8, 9, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  ],
};

export const DEFAULT_VIDEO_PARAMS_KLING_4_5: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16', '1:1'],
  defaultDuration: 5,
  supportedDurations: [
    3, 4, 5, 6, 7, 8, 9, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
    31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
    41, 42, 43, 44, 45,
  ],
};

export const DEFAULT_VIDEO_PARAMS_GEMINI_OMNI: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 5,
  supportedDurations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
};

/**
 * 默认视频模型参数 (Veo 3.1 Fast)
 */
export const DEFAULT_VIDEO_PARAMS_VEO_FAST: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [4, 6, 8],
};

/**
 * 默认视频模型参数 (豆包 Seedance 1.5 Pro)
 * 火山引擎任务接口，支持 5-15 秒连续时长
 */
export const DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_1_5: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
};

/**
 * Default video model params (Doubao Seedance 2.0 on Volcengine task API)
 * Uses the same create-task + poll-task flow as the 1.5 Pro task model.
 */
export const DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
};

export const DEFAULT_VIDEO_PARAMS_SOPHNET: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
};

/**
 * BigBanana 2.5 always produces a 30-second 720p video.
 */
export const DEFAULT_VIDEO_PARAMS_BIGBANANA_2_5: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 30,
  supportedDurations: [30],
};

// Backward-compatible export for existing imports.
export const DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE: VideoModelParams =
  DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_1_5;

/**
 * Default video model params (built-in Vidu Q3)
 * Supports a 1-16 second duration range.
 */
export const DEFAULT_VIDEO_PARAMS_VIDU_Q3: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
};

/**
 * Default video model params (AntSK built-in Vidu Q3)
 * Uses the per-second OpenAI-compatible bridge through AntSK.
 */
export const DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK: VideoModelParams = {
  ...DEFAULT_VIDEO_PARAMS_VIDU_Q3,
};

export const DEFAULT_VIDEO_PARAMS_VIDU_Q4: VideoModelParams = {
  ...DEFAULT_VIDEO_PARAMS_VIDU_Q3,
  supportedDurations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
};

/**
 * Default video model params (built-in Vidu Q2 Pro)
 * Supports the fixed-price 5-16 second duration range.
 */
export const DEFAULT_VIDEO_PARAMS_VIDU_Q2_PRO: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
};

/**
 * Default video model params (AntSK built-in Vidu Q2 Pro)
 * Uses the /v1/videos multi-reference path with a fixed-price 5-16 second range.
 */
export const DEFAULT_VIDEO_PARAMS_VIDU_Q2_PRO_ANTSK: VideoModelParams = {
  mode: 'async',
  defaultAspectRatio: '16:9',
  supportedAspectRatios: ['16:9', '9:16'],
  defaultDuration: 8,
  supportedDurations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
};

/**
 * Default video model params (third-party Vidu Q3)
 * Used for user-added custom models and gateway-compatible integrations.
 */
export const DEFAULT_VIDEO_PARAMS_VIDU_Q3_THIRD_PARTY: VideoModelParams = {
  ...DEFAULT_VIDEO_PARAMS_VIDU_Q3,
};

/**
 * 默认配音模型参数
 */
export const DEFAULT_AUDIO_PARAMS: AudioModelParams = {
  defaultVoice: 'alloy',
  outputFormat: 'wav',
};

/**
 * GPT Audio 官方内置音色（用于 Chat Completions / Audio 输出）
 */
export const GPT_AUDIO_VOICE_OPTIONS = [
  { value: 'alloy', label: 'Alloy · 通用中性' },
  { value: 'ash', label: 'Ash · 冷静低沉' },
  { value: 'ballad', label: 'Ballad · 温暖叙述' },
  { value: 'coral', label: 'Coral · 明亮亲和' },
  { value: 'echo', label: 'Echo · 沉稳理性' },
  { value: 'sage', label: 'Sage · 成熟知性' },
  { value: 'shimmer', label: 'Shimmer · 轻柔通透' },
  { value: 'verse', label: 'Verse · 清晰播报' },
  { value: 'marin', label: 'Marin · 自然亲近' },
  { value: 'cedar', label: 'Cedar · 厚实旁白' },
] as const;

export type GptAudioVoice = (typeof GPT_AUDIO_VOICE_OPTIONS)[number]['value'];

const GPT_AUDIO_VOICE_SET = new Set<string>(GPT_AUDIO_VOICE_OPTIONS.map((voice) => voice.value));

export const isGptAudioVoice = (voice?: string | null): voice is GptAudioVoice => {
  if (typeof voice !== 'string') return false;
  return GPT_AUDIO_VOICE_SET.has(voice.trim());
};

export const normalizeGptAudioVoice = (
  voice?: string | null,
  fallback: GptAudioVoice = DEFAULT_AUDIO_PARAMS.defaultVoice as GptAudioVoice
): GptAudioVoice => {
  if (isGptAudioVoice(voice)) {
    return voice.trim() as GptAudioVoice;
  }
  return fallback;
};

export const isGptAudioModel = (
  model?: Pick<ModelDefinitionBase, 'id' | 'apiModel' | 'name'> | null
): boolean => {
  const identity = `${model?.apiModel || ''} ${model?.id || ''} ${model?.name || ''}`.toLowerCase();
  return identity.includes('gpt-audio');
};

// ============================================
// 内置模型定义
// ============================================

/**
 * 默认聊天模型 ID
 */
export const DEFAULT_CHAT_MODEL_ID = 'gpt-6.1-sol';

/**
 * 默认图片模型 ID
 */
export const DEFAULT_IMAGE_MODEL_ID = 'gpt-image-2';

/**
 * 内置对话模型列表
 */
export const BUILTIN_CHAT_MODELS: ChatModelDefinition[] = [
  {
    id: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    type: 'chat',
    providerId: 'antsk',
    description: 'GPT-6 系列高性价比型号：官方重点介绍专业工作、编程与计算机操作；官方 API 定价较 GPT-5.6 Sol 促销价低 50%。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
   {
    id: 'gpt-6-sol',
    name: 'GPT-6 Sol',
    type: 'chat',
    providerId: 'antsk',
    description: 'GPT-6 系列主力档（系列旗舰为 GPT-6 Astra）：官方定位为复杂编程与智能体工作流。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    type: 'chat',
    providerId: 'antsk',
    description: 'GPT-6 系列高性价比轻量型号，定位快速高效地处理大规模日常任务与高频轻量调用。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'gpt-5.6-terra',
    name: 'GPT-5.6 Terra（均衡）',
    type: 'chat',
    providerId: 'antsk',
    description: 'GPT-5.6 系列均衡档：OpenAI 定位为表现接近 GPT-5.5、成本更低的日常工作模型。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    type: 'chat',
    providerId: 'antsk',
    description: '多步骤智能体、编程与工具调用能力突出的 Sonnet 型号；官方称其表现接近旗舰 Opus 5.5（Terminal-Bench 4.0 达 70.6% 反超 Opus 5.5）且价格仅为其一半。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    type: 'chat',
    providerId: 'antsk',
    description: '上一代 Opus 高能力型号，面向复杂推理、长流程智能体与高难编码任务；与 Opus 5.5 的差异以实际任务评测为准。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    type: 'chat',
    providerId: 'antsk',
    description: '高端 Opus 型号：官方突出其智能体编程、计算机操作、知识工作与长流程任务表现，适合质量优先场景。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    type: 'chat',
    providerId: 'antsk',
    description: 'Google 官方将其定位为面向长周期软件工程、自主智能体和复杂企业工作流的 Flash 模型；官方 API 模型 ID 为 gemini-3.8-flash。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
  {
    id: 'deepseek-flash',
    name: 'DeepSeek V4.1 Flash',
    type: 'chat',
    providerId: 'antsk',
    description: 'DeepSeek API 的 deepseek-flash 当前对应 DeepSeek-V4.1-Flash；官方列出 1M 上下文、384K 最大输出并支持视觉输入。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_CHAT_PARAMS },
  },
];

/**
 * 内置图片模型列表
 */
export const BUILTIN_IMAGE_MODELS: ImageModelDefinition[] = [
  {
    id: 'gemini-3-pro-image-preview',
    name: 'Gemini 3 Pro Image(Nano Banana Pro)',
    type: 'image',
    providerId: 'antsk',
    endpoint: '/v1beta/models/gemini-3-pro-image-preview:generateContent',
    description: '旗舰画质与高一致性：擅长复杂构图、精细文字与参考图控制，适合高要求角色与品牌场景（价格较高）',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_IMAGE_PARAMS },
  },
  {
    id: 'gemini-3.1-flash-image-preview',
    name: 'Gemini 3.1 Flash Image Preview(Nano Banana 2)',
    type: 'image',
    providerId: 'antsk',
    endpoint: '/v1beta/models/gemini-3.1-flash-image-preview:generateContent',
    description: '与 Gemini 3 Pro Image(Nano Banana Pro) 价格一致，建议使用 Gemini 3 Pro Image(Nano Banana Pro)',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_IMAGE_PARAMS },
  },
  {
    id: 'gpt-image-2',
    apiModel: 'gpt-image-2',
    name: 'GPT Image 2',
    type: 'image',
    providerId: 'antsk',
    endpoint: '/v1/images/generations',
    description: '新一代通用模型：采用 OpenAI Images API 格式，效果超越 Banana Pro。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_IMAGE_PARAMS_OPENAI },
  },
  {
    id: 'gpt-image-2.5-flare',
    apiModel: 'gpt-image-2.5-flare',
    name: 'GPT Image 2.5 Flare（快速版）',
    type: 'image',
    providerId: 'antsk',
    endpoint: '/v1/images/generations',
    description: 'GPT Image 2.5 快速版：请求方式与 GPT Image 2 完全一致，生成速度更快，效果优于 GPT Image 2。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_IMAGE_PARAMS_OPENAI },
  },
  {
    id: 'gpt-image-2.5-sunburst',
    apiModel: 'gpt-image-2.5-sunburst',
    name: 'GPT Image 2.5 Sunburst（高级版）',
    type: 'image',
    providerId: 'antsk',
    endpoint: '/v1/images/generations',
    description: 'GPT Image 2.5 高级版：请求方式与 GPT Image 2 完全一致，画质与细节表现更强，效果优于 GPT Image 2。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_IMAGE_PARAMS_OPENAI },
  },
  // {
  //   id: 'gpt-image-1-mini',
  //   apiModel: 'gpt-image-1-mini',
  //   name: 'GPT Image 1 Mini',
  //   type: 'image',
  //   providerId: 'antsk',
  //   endpoint: '/v1/images/generations',
  //   description: '低成本模型：支持文图输入与图片输出，适合草图预览和大批量试错。',
  //   isBuiltIn: true,
  //   isEnabled: true,
  //   params: { ...DEFAULT_IMAGE_PARAMS_OPENAI },
  // },
  // {
  //   id: 'seedream-5.0',
  //   apiModel: 'seedream-5.0',
  //   name: 'Seedream 5.0',
  //   type: 'image',
  //   providerId: 'antsk',
  //   endpoint: '/v1/images/generations',
  //   description: '字节 Seedream 5.0 图片模型：调用方式与 GPT Image 一致，默认返回 4 张候选图，生成后支持 4 选 1。',
  //   isBuiltIn: true,
  //   isEnabled: true,
  //   params: {
  //     ...DEFAULT_IMAGE_PARAMS_OPENAI,
  //     outputImageCount: 4,
  //     resultSelectionMode: 'pick-one',
  //   },
  // },
  // {
  //   id: 'seedream-4.6',
  //   apiModel: 'seedream-4.6',
  //   name: 'Seedream 4.6',
  //   type: 'image',
  //   providerId: 'antsk',
  //   endpoint: '/v1/images/generations',
  //   description: '字节 Seedream 4.6 图片模型：调用方式与 GPT Image 一致，默认返回 4 张候选图，生成后支持 4 选 1。',
  //   isBuiltIn: true,
  //   isEnabled: true,
  //   params: {
  //     ...DEFAULT_IMAGE_PARAMS_OPENAI,
  //     outputImageCount: 4,
  //     resultSelectionMode: 'pick-one',
  //   },
  // },
];

/**
 * 内置视频模型列表
 */
export const BUILTIN_VIDEO_MODELS: VideoModelDefinition[] = [
  {
    id: 'muse-video-2',
    apiModel: 'muse-video-2',
    name: 'Muse Video 2',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos JSON 接口异步生成，支持 5-30 秒（默认 5 秒）、720p、16:9 / 9:16；图片仅通过 reference_images 多参考图数组传入。',
    priceHint: '0.3$/秒，按秒计费',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_MUSE_2 },
  },
  {
    id: 'kling-4.5',
    apiModel: 'kling-4.5',
    name: 'Kling 4.5',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos JSON 接口异步生成，支持 3-45 秒（默认 5 秒）、1080p、16:9 / 9:16 / 1:1，可传单张首帧 image_url。',
    priceHint: '0.6$/秒，按秒计费',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_KLING_4_5 },
  },
  {
    id: 'gemini-omni-1.2-flash',
    apiModel: 'gemini-omni-1.2-flash',
    name: 'Gemini Omni 1.2 Flash',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos JSON 接口异步生成，支持 3-15 秒，默认 5 秒、720p；固定使用多参考图模式，传入首帧与场景/角色/道具，合计最多 10 张，不传尾帧。',
    priceHint: '3$/次，按次计费，不乘视频秒数',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_GEMINI_OMNI },
  },
  {
    id: 'sora-2',
    name: 'Sora-2',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: 'OpenAI Sora 视频生成，异步模式，支持 4-12 秒，更适合动画内容，效果好，不支持真人视频。',
    priceHint: '0.1$/秒，价格便宜，动画效果好，适合高性价比生成',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_SORA },
  },
  {
    id: 'doubao-seedance-2-0-mini',
    apiModel: 'doubao-seedance-2-0-mini',
    name: 'Doubao Seedance 2.0 Mini',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 接口调用，使用 OpenAI 模式和多参考图输入（input_reference[] 与 @N 提示词引用），高性价比，不支持真人视频，支持 5-15 秒时长。',
    priceHint: '0.5$/秒，高性价比，不支持真人视频',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'doubao-seedance-2-0-fast',
    apiModel: 'doubao-seedance-2-0-fast',
    name: 'Doubao Seedance 2.0 Fast',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 接口调用，使用 OpenAI 模式和多参考图输入（input_reference[] 与 @N 提示词引用），质量很强，不支持真人视频，支持 5-15 秒时长。',
    priceHint: '1$/秒，高质量且不支持真人视频，性价比高于 Seedance 2.0',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'doubao-seedance-2-0',
    apiModel: 'doubao-seedance-2-0',
    name: 'Doubao Seedance 2.0',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 接口调用，使用 OpenAI 模式和多参考图输入（input_reference[] 与 @N 提示词引用），地表最强，不支持真人视频，支持 5-15 秒时长。',
    priceHint: '1.5$/秒，地表最强质量，不支持真人视频',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'happyhorse-1.0',
    apiModel: 'happyhorse-1.0',
    name: 'HappyHorse 1.0',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 接口调用，使用 OpenAI 模式和多参考图输入（input_reference[] 与 @N 提示词引用），传参与 Doubao Seedance 2.0 一致，支持真人视频，支持 5-15 秒时长。',
    priceHint: '1.5$/秒，昂贵模型，支持真人视频',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'happyhorse-1.1',
    apiModel: 'happyhorse-1.1',
    name: 'HappyHorse 1.1',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 接口调用，使用 OpenAI 模式和多参考图输入（input_reference[] 与 @N 提示词引用），传参与 Doubao Seedance 2.0 一致，支持真人视频，支持 5-15 秒时长。较 1.0 升级：动态表现力与运动流畅度增强（舞蹈/打斗/驾驶等复杂动作减少慢动作与残影）；主体一致性强化，多角色同屏不互相污染；长指令理解提升。',
    priceHint: '1.5$/秒，昂贵模型，支持真人视频',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'happywan',
    apiModel: 'happywan',
    name: 'HappyWan',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '固定使用多参考图模式，开场图与场景、角色、道具合计最多 9 张。支持 3-15 秒，输出 720p。',
    priceHint: '0.3$/秒',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_SOPHNET },
  },
  {
    id: 'kling-v3',
    apiModel: 'Kling-V3',
    name: 'Kling-V3',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '首帧加至少一张不同的场景、角色或道具参考图，合计最多 9 张。支持 3-15 秒，输出 720p。',
    priceHint: '1.2$/秒',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_SOPHNET },
  },
  {
    id: 'antsk-bach-1.0-pro',
    apiModel: 'Bach-1.0-Pro',
    name: 'Bach-1.0-Pro',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: 'Bach 多参考图异步视频生成，支持首帧与场景、角色、道具参考图，最多 12 张，时长 5-16 秒。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_BACH },
  },
  {
    id: 'antsk-bach-1.0-pro-ads',
    apiModel: 'Bach-1.0-Pro-Ads',
    name: 'Bach-1.0-Pro-Ads',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: 'Bach 广告视频多参考图模型，支持首帧与场景、角色、道具参考图，最多 12 张，时长 5-16 秒。',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_BACH },
  },
  // {
  //   id: 'bigbanana-2.0-fast-cheep',
  //   apiModel: 'bigbanana-2.0-fast-cheep',
  //   name: 'BigBanana 2.0 Fast Cheep',
  //   type: 'video',
  //   providerId: 'antsk',
  //   endpoint: '/v1/videos',
  //   description: '通过 /v1/videos 接口调用，兼容 OpenAI 任务轮询与下载流程，能力对齐 Seedance 2.0 Fast，不支持真人视频，支持首帧 + 多参考图输入，支持 5 / 10 / 15 秒时长。',
  //   priceHint: '0.5$/秒，性价比高，能力对齐 Seedance 2.0 Fast，不支持真人视频',
  //   isBuiltIn: true,
  //   isEnabled: true,
  //   params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  // },
  {
    id: 'antsk-viduq3-turbo',
    apiModel: 'viduq3-turbo',
    name: 'Vidu Q3 Turbo',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 按秒计费，支持 1-16 秒；1 张图为图生视频，2 张图为首尾帧，3-7 张图为场景/角色/道具多参考图。默认 720p，开启音频。',
    priceHint: '0.4$/秒，按秒计费，可做真人',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK },
  },
  {
    id: 'antsk-viduq3-pro',
    apiModel: 'viduq3-pro',
    name: 'Vidu Q3 Pro',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: '通过 /v1/videos 按秒计费，支持 1-16 秒；1 张图为图生视频，2 张图为首尾帧，3-7 张图为场景/角色/道具多参考图。默认 720p，开启音频。',
    priceHint: '0.875$/秒，按秒计费，可做真人，建议先用短时长验证',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK },
  },
  {
    id: 'antsk-viduq4-preview',
    apiModel: 'viduq4-preview',
    name: 'Vidu Q4 Preview',
    type: 'video',
    providerId: 'antsk',
    endpoint: '/v1/videos',
    description: 'Vidu 最强参考模型，通过 /v1/videos 调用，支持 3-16 秒；1 张图为图生视频，2-15 张图为场景/角色/道具多参考图，不支持首尾帧。默认 720p，开启音频。',
    priceHint: '0.875$/秒，按秒计费，建议先用短时长验证',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q4 },
  },
  {
    id: 'doubao-seedance-2-0-fast-260128',
    apiModel: 'doubao-seedance-2-0-fast-260128',
    name: 'Doubao Seedance 2.0 Fast',
    type: 'video',
    providerId: 'volcengine',
    endpoint: '/api/v3/contents/generations/tasks',
    description: '火山引擎异步任务模式（create task + poll task），使用多参考图模式（reference_image），支持首帧 + 多参考图输入，支持 5-15 秒，不支持真人视频。',
    priceHint: '价格较高，质量很强，但不支持真人视频，具体查看火山引擎价格',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'doubao-seedance-2-0-260128',
    apiModel: 'doubao-seedance-2-0-260128',
    name: 'Doubao Seedance 2.0',
    type: 'video',
    providerId: 'volcengine',
    endpoint: '/api/v3/contents/generations/tasks',
    description: '火山引擎异步任务模式（create task + poll task），使用多参考图模式（reference_image），支持首帧 + 多参考图输入，支持 5-15 秒，地表最强，不支持真人视频。',
    priceHint: '价格高于 2.0 Fast，地表最强质量，但不支持真人视频，具体查看火山引擎价格',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE_2_0 },
  },
  {
    id: 'viduq2-pro',
    apiModel: 'viduq2-pro',
    name: 'Vidu Q2 Pro',
    type: 'video',
    providerId: 'vidu',
    endpoint: '/ent/v2/reference2video',
    description: 'Vidu 异步任务模式，使用 reference2video 参考生视频能力生成，支持首帧 + 参考图驱动，支持 5-16 秒，支持横屏和竖屏，可生成真人视频。',
    priceHint: '固定按次计费（5-16 秒），可做真人，适合参考图驱动视频',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q2_PRO },
  },
  {
    id: 'viduq3-turbo',
    apiModel: 'viduq3-turbo',
    name: 'Vidu Q3 Turbo',
    type: 'video',
    providerId: 'vidu',
    endpoint: '/ent/v2/img2video',
    description: 'Vidu 异步任务模式，支持 1-16 秒；2 张图为首尾帧，3-7 张图为场景/角色/道具多参考图，支持横屏与竖屏，可生成真人视频。',
    priceHint: '具体计费以 Vidu 官方为准，可做真人，适合较高质量的通用视频生成',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q3 },
  },
  {
    id: 'viduq3-pro',
    apiModel: 'viduq3-pro',
    name: 'Vidu Q3 Pro',
    type: 'video',
    providerId: 'vidu',
    endpoint: '/ent/v2/img2video',
    description: 'Vidu 异步任务模式，支持 1-16 秒；2 张图为首尾帧，3-7 张图为场景/角色/道具多参考图，支持横屏与竖屏，可生成真人视频。',
    priceHint: '具体计费以 Vidu 官方为准，可做真人，适合高质量优先场景',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_VIDEO_PARAMS_VIDU_Q3 },
  },
  
];

/**
 * 内置配音模型列表
 */
export const BUILTIN_AUDIO_MODELS: AudioModelDefinition[] = [
  {
    id: 'gpt-audio-1.5',
    apiModel: 'gpt-audio-1.5',
    name: 'GPT Audio 1.5',
    type: 'audio',
    providerId: 'antsk',
    endpoint: '/v1/chat/completions',
    description: '高质量配音模型，适合情绪表达与影视旁白',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_AUDIO_PARAMS },
  },
  {
    id: 'gpt-audio-mini',
    apiModel: 'gpt-audio-mini',
    name: 'GPT Audio Mini',
    type: 'audio',
    providerId: 'antsk',
    endpoint: '/v1/chat/completions',
    description: '轻量配音模型，速度更快，适合快速迭代',
    isBuiltIn: true,
    isEnabled: true,
    params: { ...DEFAULT_AUDIO_PARAMS },
  },
];

/**
 * 内置提供商列表
 */
export const BUILTIN_PROVIDERS: ModelProvider[] = [
  {
    id: 'antsk',
    name: 'BigBanana API (api.antsk.cn)',
    baseUrl: 'https://api.antsk.cn',
    isBuiltIn: true,
    isDefault: true,
  },
  {
    id: 'volcengine',
    name: 'Volcengine Ark',
    baseUrl: 'https://ark.cn-beijing.volces.com',
    isBuiltIn: true,
    isDefault: false,
  },
  {
    id: 'vidu',
    name: 'Vidu',
    baseUrl: 'https://api.vidu.cn',
    isBuiltIn: true,
    isDefault: false,
  },
];

/**
 * 所有内置模型
 */
export const ALL_BUILTIN_MODELS: ModelDefinition[] = [
  ...BUILTIN_CHAT_MODELS,
  ...BUILTIN_IMAGE_MODELS,
  ...BUILTIN_VIDEO_MODELS,
  ...BUILTIN_AUDIO_MODELS,
];

/**
 * 默认激活模型
 */
export const DEFAULT_ACTIVE_MODELS: ActiveModels = {
  chat: DEFAULT_CHAT_MODEL_ID,
  image: DEFAULT_IMAGE_MODEL_ID,
  video: 'sora-2',
  audio: 'gpt-audio-1.5',
};
