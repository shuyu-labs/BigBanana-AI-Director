/**
 * 模型配置管理服务
 * 管理 API 提供商和模型配置
 */

import {
  BUILTIN_CHAT_MODELS,
  BUILTIN_VIDEO_MODELS,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  DEFAULT_VIDEO_PARAMS_BACH,
  DEFAULT_VIDEO_PARAMS_MUSE_2,
  DEFAULT_VIDEO_PARAMS_KLING_4_5,
  DEFAULT_VIDEO_PARAMS_GEMINI_OMNI,
  DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK,
  DEFAULT_VIDEO_PARAMS_VIDU_Q4,
} from '../types/model';
import { 
  ModelProvider, 
  ModelConfig, 
  ModelManagerState, 
  AspectRatio, 
  VideoDuration,
  ChatModelConfig,
  ImageModelConfig,
  VideoModelConfig
} from '../core/types';
import { resolveChatModel } from './modelRegistry';
import {
  DEFAULT_VIDEO_MODEL_ID,
  isSophnetReferenceVideoModelId,
  isLegacyVeoVideoModelId,
  isVeoFastVideoModelId,
} from './videoModelCapabilities';
import { resolveApiBaseUrlThroughProxy } from './antskProxy';
import { getDefaultImageEndpoint, getImageApiFormat } from './imageModelUtils';

// localStorage 键名
const STORAGE_KEY = 'bigbanana_model_config';

// 默认提供商 - api.antsk.cn
const DEFAULT_PROVIDER: ModelProvider = {
  id: 'antsk',
  name: 'BigBanana API (api.antsk.cn)',
  baseUrl: 'https://api.antsk.cn',
  isDefault: true,
  isBuiltIn: true
};

// 默认模型配置
const DEFAULT_CONFIG: ModelConfig = {
  chatModel: {
    providerId: 'antsk',
    modelName: DEFAULT_CHAT_MODEL_ID,
    endpoint: '/v1/chat/completions'
  },
  imageModel: {
    providerId: 'antsk',
    modelName: DEFAULT_IMAGE_MODEL_ID,
    endpoint: getDefaultImageEndpoint('openai', DEFAULT_IMAGE_MODEL_ID)
  },
  videoModel: {
    providerId: 'antsk',
    type: 'sora',
    modelName: 'sora-2',
    endpoint: '/v1/videos'
  }
};

// 默认状态
const DEFAULT_STATE: ModelManagerState = {
  providers: [DEFAULT_PROVIDER],
  currentConfig: DEFAULT_CONFIG,
  defaultAspectRatio: '16:9',
  defaultVideoDuration: 8
};

// 运行时状态缓存
let runtimeState: ModelManagerState | null = null;

/**
 * 从 localStorage 加载配置
 */
export const loadModelConfig = (): ModelManagerState => {
  if (runtimeState) {
    return runtimeState;
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as ModelManagerState;
      let shouldPersistMigration = false;
      // 确保默认提供商始终存在
      const hasDefaultProvider = parsed.providers.some(p => p.id === 'antsk');
      if (!hasDefaultProvider) {
        parsed.providers.unshift(DEFAULT_PROVIDER);
        shouldPersistMigration = true;
      }

      const currentChatModelName = parsed.currentConfig?.chatModel?.modelName;
      const resolvedChatModel = resolveChatModel(currentChatModelName || DEFAULT_CHAT_MODEL_ID);
      const normalizedChatModelName = resolvedChatModel.apiModel || resolvedChatModel.id;
      if (normalizedChatModelName !== currentChatModelName) {
        parsed.currentConfig.chatModel = {
          providerId: resolvedChatModel.providerId,
          modelName: normalizedChatModelName,
          endpoint: resolvedChatModel.endpoint || '/v1/chat/completions',
        };
        shouldPersistMigration = true;
      }
      // 下架模型的旧选择回退到默认视频模型。
      const videoModelName = parsed.currentConfig?.videoModel?.modelName || '';
      if (String(videoModelName).trim().toLowerCase() === 'muse-video') {
        parsed.currentConfig.videoModel = {
          ...parsed.currentConfig.videoModel,
          modelName: 'muse-video-2',
          endpoint: '/v1/videos',
        };
        shouldPersistMigration = true;
      } else if (
        isLegacyVeoVideoModelId(videoModelName) ||
        isVeoFastVideoModelId(videoModelName) ||
        ['bigbanana-2.5', 'gemini-omni-flash'].includes(String(videoModelName).trim().toLowerCase())
      ) {
        parsed.currentConfig.videoModel = { ...DEFAULT_CONFIG.videoModel };
        if (!SORA_VIDEO_DURATIONS.includes(parsed.defaultVideoDuration)) {
          parsed.defaultVideoDuration = DEFAULT_STATE.defaultVideoDuration;
        }
        console.warn(
          `[ModelConfig] Video model "${videoModelName}" is retired; using default "${DEFAULT_VIDEO_MODEL_ID}".`
        );
        shouldPersistMigration = true;
      }

      if (parsed.defaultAspectRatio === '1:1') {
        parsed.defaultAspectRatio = '16:9';
        shouldPersistMigration = true;
      }

      if (shouldPersistMigration) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        } catch (e) {
          console.error('保存模型配置迁移失败:', e);
        }
      }
      runtimeState = parsed;
      return parsed;
    }
  } catch (e) {
    console.error('加载模型配置失败:', e);
  }

  runtimeState = { ...DEFAULT_STATE };
  return runtimeState;
};

/**
 * 保存配置到 localStorage
 */
export const saveModelConfig = (state: ModelManagerState): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    runtimeState = state;
  } catch (e) {
    console.error('保存模型配置失败:', e);
  }
};

/**
 * 获取当前模型配置状态
 */
export const getModelManagerState = (): ModelManagerState => {
  return loadModelConfig();
};

/**
 * 获取所有提供商列表
 */
export const getProviders = (): ModelProvider[] => {
  return loadModelConfig().providers;
};

/**
 * 根据 ID 获取提供商
 */
export const getProviderById = (id: string): ModelProvider | undefined => {
  return getProviders().find(p => p.id === id);
};

/**
 * 获取默认提供商
 */
export const getDefaultProvider = (): ModelProvider => {
  return getProviders().find(p => p.isDefault) || DEFAULT_PROVIDER;
};

/**
 * 添加新的提供商
 */
export const addProvider = (provider: Omit<ModelProvider, 'id' | 'isBuiltIn'>): ModelProvider => {
  const state = loadModelConfig();
  const newProvider: ModelProvider = {
    ...provider,
    id: `provider_${Date.now()}`,
    isBuiltIn: false
  };
  state.providers.push(newProvider);
  saveModelConfig(state);
  return newProvider;
};

/**
 * 更新提供商
 */
export const updateProvider = (id: string, updates: Partial<ModelProvider>): boolean => {
  const state = loadModelConfig();
  const index = state.providers.findIndex(p => p.id === id);
  if (index === -1) return false;
  
  // 不允许修改内置提供商的某些属性
  if (state.providers[index].isBuiltIn) {
    delete updates.id;
    delete updates.isBuiltIn;
    delete updates.baseUrl;
  }
  
  state.providers[index] = { ...state.providers[index], ...updates };
  saveModelConfig(state);
  return true;
};

/**
 * 删除提供商
 */
export const deleteProvider = (id: string): boolean => {
  const state = loadModelConfig();
  const provider = state.providers.find(p => p.id === id);
  
  // 不允许删除内置提供商
  if (!provider || provider.isBuiltIn) return false;
  
  state.providers = state.providers.filter(p => p.id !== id);
  
  // 如果删除的是当前使用的提供商，切换回默认
  if (state.currentConfig.chatModel.providerId === id) {
    state.currentConfig.chatModel.providerId = 'antsk';
  }
  if (state.currentConfig.imageModel.providerId === id) {
    state.currentConfig.imageModel.providerId = 'antsk';
  }
  if (state.currentConfig.videoModel.providerId === id) {
    state.currentConfig.videoModel.providerId = 'antsk';
  }
  
  saveModelConfig(state);
  return true;
};

/**
 * 获取当前模型配置
 */
export const getCurrentConfig = (): ModelConfig => {
  return loadModelConfig().currentConfig;
};

/**
 * 更新对话模型配置
 */
export const updateChatModelConfig = (config: Partial<ChatModelConfig>): void => {
  const state = loadModelConfig();
  state.currentConfig.chatModel = { ...state.currentConfig.chatModel, ...config };
  saveModelConfig(state);
};

/**
 * 更新画图模型配置
 */
export const updateImageModelConfig = (config: Partial<ImageModelConfig>): void => {
  const state = loadModelConfig();
  state.currentConfig.imageModel = { ...state.currentConfig.imageModel, ...config };
  saveModelConfig(state);
};

/**
 * 更新视频模型配置
 */
export const updateVideoModelConfig = (config: Partial<VideoModelConfig>): void => {
  const state = loadModelConfig();
  state.currentConfig.videoModel = { ...state.currentConfig.videoModel, ...config };
  saveModelConfig(state);
};

/**
 * 获取当前对话模型的完整 API URL
 */
export const getChatApiUrl = (): string => {
  const config = getCurrentConfig();
  const provider = getProviderById(config.chatModel.providerId) || getDefaultProvider();
  const baseUrl = resolveApiBaseUrlThroughProxy(provider.baseUrl, provider.id);
  const endpoint = config.chatModel.endpoint || '/v1/chat/completions';
  return `${baseUrl}${endpoint}`;
};

/**
 * 获取当前画图模型的完整 API URL
 */
export const getImageApiUrl = (): string => {
  const config = getCurrentConfig();
  const provider = getProviderById(config.imageModel.providerId) || getDefaultProvider();
  const baseUrl = resolveApiBaseUrlThroughProxy(provider.baseUrl, provider.id);
  const modelName = config.imageModel.modelName || DEFAULT_IMAGE_MODEL_ID;
  const imageApiFormat = getImageApiFormat({ id: modelName, endpoint: config.imageModel.endpoint });
  const endpoint = config.imageModel.endpoint || getDefaultImageEndpoint(imageApiFormat, modelName);
  return `${baseUrl}${endpoint}`;
};

/**
 * 获取当前视频模型的完整 API URL（仅用于异步视频 API）
 */
export const getVideoApiUrl = (): string => {
  const config = getCurrentConfig();
  const provider = getProviderById(config.videoModel.providerId) || getDefaultProvider();
  const baseUrl = resolveApiBaseUrlThroughProxy(provider.baseUrl, provider.id);
  
  if (config.videoModel.type === 'sora') {
    return `${baseUrl}/v1/videos`;
  } else {
    return `${baseUrl}/v1/chat/completions`;
  }
};

/**
 * 获取当前提供商的基础 URL
 */
export const getApiBaseUrl = (type: 'chat' | 'image' | 'video' = 'chat'): string => {
  const config = getCurrentConfig();
  let providerId: string;
  
  switch (type) {
    case 'chat':
      providerId = config.chatModel.providerId;
      break;
    case 'image':
      providerId = config.imageModel.providerId;
      break;
    case 'video':
      providerId = config.videoModel.providerId;
      break;
    default:
      providerId = 'antsk';
  }
  
  const provider = getProviderById(providerId) || getDefaultProvider();
  return resolveApiBaseUrlThroughProxy(provider.baseUrl, provider.id);
};

/**
 * 获取提供商的 API Key（如果有独立 Key 则使用，否则返回 undefined）
 */
export const getProviderApiKey = (providerId: string): string | undefined => {
  const provider = getProviderById(providerId);
  return provider?.apiKey;
};

/**
 * 获取默认横竖屏比例
 */
export const getDefaultAspectRatio = (): AspectRatio => {
  const aspectRatio = loadModelConfig().defaultAspectRatio;
  return aspectRatio === '1:1' ? '16:9' : aspectRatio;
};

/**
 * 设置默认横竖屏比例
 */
export const setDefaultAspectRatio = (ratio: AspectRatio): void => {
  const state = loadModelConfig();
  state.defaultAspectRatio = ratio === '1:1' ? '16:9' : ratio;
  saveModelConfig(state);
};

/**
 * 获取默认视频时长
 */
export const getDefaultVideoDuration = (): VideoDuration => {
  return loadModelConfig().defaultVideoDuration;
};

/**
 * 设置默认视频时长
 */
export const setDefaultVideoDuration = (duration: VideoDuration): void => {
  const state = loadModelConfig();
  state.defaultVideoDuration = duration;
  saveModelConfig(state);
};

/**
 * 获取视频模型类型
 */
export const getVideoModelType = (): 'sora' | 'veo' => {
  return getCurrentConfig().videoModel.type;
};

/**
 * 根据横竖屏比例获取 Veo 模型名称
 * @param hasReferenceImage 是否有参考图
 * @param aspectRatio 横竖屏比例
 */
export const getVeoModelName = (hasReferenceImage: boolean, aspectRatio: AspectRatio): string => {
  const orientation = aspectRatio === '9:16' ? 'portrait' : 'landscape';
  
  if (hasReferenceImage) {
    return `veo_3_1_i2v_s_fast_fl_${orientation}`;
  } else {
    return `veo_3_1_t2v_fast_${orientation}`;
  }
};

/**
 * 根据横竖屏比例获取 Sora 视频尺寸
 */
export const getSoraVideoSize = (aspectRatio: AspectRatio): string => {
  const sizeMap: Record<AspectRatio, string> = {
    '16:9': '1280x720',
    '9:16': '720x1280',
    '1:1': '720x720'
  };
  return sizeMap[aspectRatio];
};

/**
 * 重置为默认配置
 */
export const resetToDefault = (): void => {
  runtimeState = null;
  localStorage.removeItem(STORAGE_KEY);
  loadModelConfig(); // 重新加载默认值
};

/**
 * 预定义的对话模型列表
 */
export const AVAILABLE_CHAT_MODELS = BUILTIN_CHAT_MODELS
  .filter((model) => model.isEnabled)
  .map((model) => ({
    name: model.name,
    value: model.id,
    description: model.description,
  }));

/**
 * 预定义的画图模型列表
 */
export const AVAILABLE_IMAGE_MODELS = [
  { name: 'GPT Image 2', value: 'gpt-image-2', description: '新一代通用图片生成' },
  { name: 'Gemini 3 Pro Image', value: 'gemini-3-pro-image-preview', description: '高质量图片生成' },
  { name: 'Gemini 3.1 Flash Image (Nano Banana 2)', value: 'gemini-3.1-flash-image-preview', description: '与 Gemini 3 Pro Image(Nano Banana Pro) 价格一致，建议使用 Gemini 3 Pro Image(Nano Banana Pro)' },
  { name: 'GPT Image 2.5 Flare', value: 'gpt-image-2.5-flare', description: 'GPT Image 2.5 快速版，效果优于 GPT Image 2' },
  { name: 'GPT Image 2.5 Sunburst', value: 'gpt-image-2.5-sunburst', description: 'GPT Image 2.5 高级版，效果优于 GPT Image 2' },
];

/**
 * 预定义的视频模型列表
 */
const SORA_VIDEO_DURATIONS: VideoDuration[] = [4, 5, 6, 7, 8, 9, 10, 11, 12];
const SEEDANCE_VIDEO_DURATIONS: VideoDuration[] = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

export const AVAILABLE_VIDEO_MODELS = [
  { name: 'Muse Video 2', value: 'muse-video-2', type: 'sora' as const, description: '支持 5-30 秒，默认 5 秒、720p、16:9 / 9:16；图片仅通过 reference_images 多参考图数组传入', priceHint: '0.3$/秒，按秒计费', supportedDurations: DEFAULT_VIDEO_PARAMS_MUSE_2.supportedDurations },
  { name: 'Kling 4.5', value: 'kling-4.5', type: 'sora' as const, description: '支持 3-45 秒，默认 5 秒、1080p，支持 16:9 / 9:16 / 1:1，可传单张首帧', priceHint: '0.6$/秒，按秒计费', supportedDurations: DEFAULT_VIDEO_PARAMS_KLING_4_5.supportedDurations },
  { name: 'Gemini Omni 1.2 Flash', value: 'gemini-omni-1.2-flash', type: 'sora' as const, description: '支持 3-15 秒，默认 5 秒、720p；多参考图模式，首帧与场景/角色/道具合计最多 10 张，不传尾帧', priceHint: '3$/次，按次计费，不乘视频秒数', supportedDurations: DEFAULT_VIDEO_PARAMS_GEMINI_OMNI.supportedDurations },
  { name: 'Sora-2', value: 'sora-2', type: 'sora' as const, description: '不支持真人，更适合动画内容，支持 4-12 秒', priceHint: '价格便宜，动画效果好', supportedDurations: SORA_VIDEO_DURATIONS },
  { name: 'Doubao Seedance 2.0 Mini', value: 'doubao-seedance-2-0-mini', type: 'sora' as const, description: '高性价比多参考图模型，不支持真人，支持 5-15 秒', priceHint: '0.6$/秒，不支持真人，性价比高', supportedDurations: SEEDANCE_VIDEO_DURATIONS },
  { name: 'Doubao Seedance 2.0 Fast', value: 'doubao-seedance-2-0-fast', type: 'sora' as const, description: '高质量多参考图模型，不支持真人，支持 5-15 秒', priceHint: '1$/秒，不支持真人，性价比高于 Seedance 2.0', supportedDurations: SEEDANCE_VIDEO_DURATIONS },
  { name: 'Doubao Seedance 2.0', value: 'doubao-seedance-2-0', type: 'sora' as const, description: '地表最强，不支持真人，支持 5-15 秒', priceHint: '1.5$/秒，地表最强质量，不支持真人', supportedDurations: SEEDANCE_VIDEO_DURATIONS },
  { name: 'HappyHorse 1.0', value: 'happyhorse-1.0', type: 'sora' as const, description: '多参考图模型，传参与 Doubao Seedance 2.0 一致，支持真人，支持 5-15 秒', priceHint: '1.5$/秒，昂贵模型，支持真人', supportedDurations: SEEDANCE_VIDEO_DURATIONS },
  { name: 'HappyHorse 1.1', value: 'happyhorse-1.1', type: 'sora' as const, description: '多参考图模型，传参与 Doubao Seedance 2.0 一致，支持真人，支持 5-15 秒', priceHint: '1.5$/秒，昂贵模型，支持真人', supportedDurations: SEEDANCE_VIDEO_DURATIONS },
  ...BUILTIN_VIDEO_MODELS.filter((model) => isSophnetReferenceVideoModelId(model.id)).map((model) => ({
    name: model.name,
    value: model.id,
    type: 'sora' as const,
    description: model.description,
    priceHint: model.priceHint,
    supportedDurations: model.params.supportedDurations,
  })),
  { name: 'Bach-1.0-Pro', value: 'Bach-1.0-Pro', type: 'sora' as const, description: '多参考图视频生成，最多 12 张参考图，支持 5-16 秒', supportedDurations: DEFAULT_VIDEO_PARAMS_BACH.supportedDurations },
  { name: 'Bach-1.0-Pro-Ads', value: 'Bach-1.0-Pro-Ads', type: 'sora' as const, description: '广告视频多参考图生成，最多 12 张参考图，支持 5-16 秒', supportedDurations: DEFAULT_VIDEO_PARAMS_BACH.supportedDurations },
  { name: 'Vidu Q3 Turbo', value: 'antsk-viduq3-turbo', type: 'sora' as const, description: '支持 1-16 秒；2 张图为首尾帧，3-7 张图为多参考图', priceHint: '0.4$/秒，按秒计费', supportedDurations: DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK.supportedDurations },
  { name: 'Vidu Q3 Pro', value: 'antsk-viduq3-pro', type: 'sora' as const, description: '支持 1-16 秒；2 张图为首尾帧，3-7 张图为多参考图', priceHint: '0.875$/秒，按秒计费', supportedDurations: DEFAULT_VIDEO_PARAMS_VIDU_Q3_ANTSK.supportedDurations },
  { name: 'Vidu Q4 Preview', value: 'antsk-viduq4-preview', type: 'sora' as const, description: 'Vidu 最强参考模型，支持 3-16 秒，最多 15 张参考图，不支持首尾帧', priceHint: '0.875$/秒，按秒计费', supportedDurations: DEFAULT_VIDEO_PARAMS_VIDU_Q4.supportedDurations },
];
