import type { VideoModelDefinition } from '../types/model';
import i18n from '../locales';

export const DEFAULT_VIDEO_MODEL_ID = 'sora-2';
export const VEO_FAST_MODEL_ID = 'veo_3_1-fast';
export const VEO_FAST_4K_MODEL_ID = 'veo_3_1-fast-4K';
export const MAX_VIDU_VIDEO_INPUT_IMAGES = 7;
export const MAX_VIDU_Q4_VIDEO_INPUT_IMAGES = 15;
export const MAX_MUSE_VIDEO_INPUT_IMAGES = 10;
export const MAX_GEMINI_OMNI_VIDEO_INPUT_IMAGES = 10;
export const MAX_BACH_VIDEO_INPUT_IMAGES = 12;
export const MAX_SOPHNET_VIDEO_INPUT_IMAGES = 9;
export const MAX_DOUBAO_SEEDANCE_START_END_INPUT_IMAGES = 2;
export const MAX_DOUBAO_SEEDANCE_REFERENCE_INPUT_IMAGES = 4;
export const MAX_BIGBANANA_2_5_REFERENCE_INPUT_IMAGES = 30;

const LEGACY_VEO_MODEL_ALIASES = new Set([
  'veo',
  'veo-3.1',
  'veo_3_1',
  'veo-r2v',
]);

const LEGACY_VIDEO_MODEL_ALIASES = new Map<string, string>([
  // muse-video 已下架，上游转发服务仍保留旧名别名，统一迁移到 muse-video-2。
  ['muse-video', 'muse-video-2'],
]);

const SORA_COMPATIBLE_VIDEO_MODELS = new Set([
  'sora-2',
]);

const BACH_REFERENCE_VIDEO_MODELS = new Set([
  'bach-1.0-pro',
  'bach-1.0-pro-ads',
  'antsk-bach-1.0-pro',
  'antsk-bach-1.0-pro-ads',
]);

const DOUBAO_OPENAI_START_END_ONLY_VIDEO_MODELS = new Set([
  'doubao-seedance-1-5-pro',
]);

const DOUBAO_OPENAI_REFERENCE_VIDEO_MODELS = new Set([
  'bigbanana-2.5',
  'bigbanana-2.0-fast-cheep',
  'doubao-seedance-2-0-fast',
  'doubao-seedance-2-0-mini',
  'doubao-seedance-2-0',
  'happyhorse-1.0',
  'happyhorse-1.1',
]);

const DOUBAO_OPENAI_JSON_REFERENCE_VIDEO_MODELS = new Set([
  'bigbanana-2.0-fast-cheep',
]);

const DOUBAO_TASK_START_END_ONLY_VIDEO_MODELS = new Set([
  'doubao-seedance-1-5-pro-251215',
]);

const DOUBAO_TASK_REFERENCE_VIDEO_MODELS = new Set([
  'doubao-seedance-2-0-fast-260128',
  'doubao-seedance-2-0-260128',
]);

export type VideoModelFamily =
  | 'muse'
  | 'kling'
  | 'gemini-omni'
  | 'sora'
  | 'bach-openai'
  | 'sophnet'
  | 'veo-fast'
  | 'doubao-openai'
  | 'doubao-task'
  | 'vidu'
  | 'unknown';

type VideoModelWarningTarget =
  | string
  | Pick<VideoModelDefinition, 'id' | 'apiModel' | 'name'>
  | null
  | undefined;

export interface ExpensiveVideoModelNotice {
  key: string;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  modelIds?: string[];
  apiModels?: string[];
  names?: string[];
}

type ExpensiveVideoModelNoticeMatcher = Omit<ExpensiveVideoModelNotice, 'title' | 'message' | 'confirmText' | 'cancelText'>;

export interface VideoModelRouting {
  family: VideoModelFamily;
  normalizedModelId: string;
  supportsStartFrame: boolean;
  supportsEndFrame: boolean;
  prefersNineGridStoryboard: boolean;
}

const normalizeVideoModelKey = (videoModel?: string | null): string =>
  String(videoModel || '').trim().toLowerCase();

export const EXPENSIVE_VIDEO_MODEL_NOTICES: ReadonlyArray<ExpensiveVideoModelNoticeMatcher> = [
  {
    key: 'doubao-seedance-2-0-fast',
    modelIds: [
      'bigbanana-2.5',
      'doubao-seedance-2-0-fast',
      'doubao-seedance-2-0',
      'happyhorse-1.0',
      'happyhorse-1.1',
    ],
    apiModels: [
      'bigbanana-2.5',
      'doubao-seedance-2-0-fast',
      'doubao-seedance-2-0',
      'happyhorse-1.0',
      'happyhorse-1.1',
    ],
    names: [
      'BigBanana 2.5',
      'Doubao Seedance 2.0 Fast',
      'Doubao Seedance 2.0',
      'HappyHorse 1.0',
      'HappyHorse 1.1',
    ],
  },
  {
    key: 'vidu-q3-pro',
    modelIds: ['viduq3-pro', 'antsk-viduq3-pro'],
    apiModels: ['viduq3-pro', 'vidu-q3-pro'],
    names: ['Vidu Q3 Pro'],
  },
];

const localizeExpensiveVideoNotice = (
  notice: ExpensiveVideoModelNoticeMatcher
): ExpensiveVideoModelNotice => ({
  ...notice,
  title: String(i18n.t('modelConfig:notices.expensiveVideo.title')),
  message: String(i18n.t('modelConfig:notices.expensiveVideo.message')),
  confirmText: String(i18n.t('modelConfig:notices.expensiveVideo.confirmText')),
  cancelText: String(i18n.t('modelConfig:notices.expensiveVideo.cancelText')),
});

const buildVideoModelWarningCandidates = (target: VideoModelWarningTarget): string[] => {
  if (!target) return [];

  const candidates = new Set<string>();

  const pushCandidate = (value?: string | null) => {
    const normalized = normalizeVideoModelKey(value);
    if (!normalized) return;
    candidates.add(normalized);

    const normalizedModelId = normalizeVideoModelId(value);
    const normalizedKey = normalizeVideoModelKey(normalizedModelId);
    if (normalizedKey) {
      candidates.add(normalizedKey);
    }
  };

  if (typeof target === 'string') {
    pushCandidate(target);
  } else {
    pushCandidate(target.id);
    pushCandidate(target.apiModel);
    pushCandidate(target.name);
  }

  return Array.from(candidates);
};

export const getExpensiveVideoModelNotice = (
  target: VideoModelWarningTarget
): ExpensiveVideoModelNotice | undefined => {
  const candidates = buildVideoModelWarningCandidates(target);
  if (candidates.length === 0) return undefined;

  const notice = EXPENSIVE_VIDEO_MODEL_NOTICES.find((noticeItem) => {
    const matchKeys = [
      ...(noticeItem.modelIds || []),
      ...(noticeItem.apiModels || []),
      ...(noticeItem.names || []),
    ].map((value) => normalizeVideoModelKey(value));

    return candidates.some((candidate) => matchKeys.includes(candidate));
  });

  return notice ? localizeExpensiveVideoNotice(notice) : undefined;
};

export const isExpensiveVideoModel = (target: VideoModelWarningTarget): boolean =>
  Boolean(getExpensiveVideoModelNotice(target));

export const isLegacyVeoVideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return (
    LEGACY_VEO_MODEL_ALIASES.has(normalized) ||
    normalized.startsWith('veo_3_0_r2v') ||
    normalized.startsWith('veo_3_1_')
  );
};

export const isVeoFast4KVideoModelId = (videoModel?: string | null): boolean =>
  normalizeVideoModelKey(videoModel) === VEO_FAST_4K_MODEL_ID.toLowerCase();

export const isHappyWanVideoModelId = (videoModel?: string | null): boolean =>
  normalizeVideoModelKey(videoModel) === 'happywan';

export const isKlingV3VideoModelId = (videoModel?: string | null): boolean =>
  normalizeVideoModelKey(videoModel) === 'kling-v3';

export const isSophnetReferenceVideoModelId = (videoModel?: string | null): boolean =>
  isHappyWanVideoModelId(videoModel) || isKlingV3VideoModelId(videoModel);

export const normalizeVideoModelId = (videoModel?: string | null): string => {
  const raw = String(videoModel || '').trim();
  if (!raw) return DEFAULT_VIDEO_MODEL_ID;
  const normalized = raw.toLowerCase();
  if (isSophnetReferenceVideoModelId(normalized)) return normalized;

  if (isVeoFast4KVideoModelId(raw) || isLegacyVeoVideoModelId(raw)) {
    return VEO_FAST_MODEL_ID;
  }

  if (normalized === 'gemini-omni-flash') {
    return DEFAULT_VIDEO_MODEL_ID;
  }

  const aliasedModelId = LEGACY_VIDEO_MODEL_ALIASES.get(normalized);
  if (aliasedModelId) {
    return aliasedModelId;
  }

  return raw;
};

const normalizeCapabilityVideoModelKey = (videoModel?: string | null): string =>
  normalizeVideoModelKey(normalizeVideoModelId(videoModel));

export const resolveVeoFastQuality = (videoModel?: string | null): 'standard' | '4k' =>
  isVeoFast4KVideoModelId(videoModel) ? '4k' : 'standard';

export const isSoraCompatibleVideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return SORA_COMPATIBLE_VIDEO_MODELS.has(normalized) || normalized.startsWith('sora');
};

export const isMuseVideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return normalized === 'muse-video' || normalized === 'muse-video-2';
};

export const isKling45VideoModelId = (videoModel?: string | null): boolean =>
  normalizeVideoModelKey(videoModel) === 'kling-4.5';

export const isGeminiOmniVideoModelId = (videoModel?: string | null): boolean =>
  normalizeVideoModelKey(videoModel) === 'gemini-omni-1.2-flash';

export const isBachReferenceVideoModelId = (videoModel?: string | null): boolean =>
  BACH_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoOpenAiVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_OPENAI_START_END_ONLY_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel)) ||
  DOUBAO_OPENAI_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoOpenAiReferenceVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_OPENAI_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoOpenAiJsonReferenceVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_OPENAI_JSON_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoTaskStartEndVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_TASK_START_END_ONLY_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoTaskReferenceVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_TASK_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel));

export const isDoubaoVideoModelId = (videoModel?: string | null): boolean =>
  DOUBAO_OPENAI_START_END_ONLY_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel)) ||
  DOUBAO_OPENAI_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel)) ||
  DOUBAO_TASK_START_END_ONLY_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel)) ||
  DOUBAO_TASK_REFERENCE_VIDEO_MODELS.has(normalizeCapabilityVideoModelKey(videoModel)) ||
  normalizeCapabilityVideoModelKey(videoModel).startsWith('doubao-seedance') ||
  normalizeCapabilityVideoModelKey(videoModel).startsWith('seedance-');

export const isVeoFastVideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return (
    normalized.startsWith('veo_3_1-fast') ||
    normalized.startsWith('veo_3_1_t2v_fast') ||
    normalized.startsWith('veo_3_1_i2v_s_fast')
  );
};

export const isViduQ3VideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return (
    normalized.startsWith('viduq3') ||
    normalized.startsWith('vidu-q3') ||
    normalized.includes('viduq3-turbo') ||
    normalized.includes('vidu-q3-turbo') ||
    normalized.includes('viduq3-pro') ||
    normalized.includes('vidu-q3-pro')
  );
};

export const isViduQ2VideoModelId = (videoModel?: string | null): boolean => {
  const normalized = normalizeVideoModelKey(videoModel);
  return (
    normalized.startsWith('viduq2') ||
    normalized.startsWith('vidu-q2') ||
    normalized.includes('viduq2-pro') ||
    normalized.includes('vidu-q2-pro')
  );
};

export const isViduQ4VideoModelId = (videoModel?: string | null): boolean =>
  /(?:^|-)vidu-?q4(?:-|$)/.test(normalizeVideoModelKey(videoModel));

export const isViduVideoModelId = (videoModel?: string | null): boolean =>
  isViduQ2VideoModelId(videoModel) ||
  isViduQ3VideoModelId(videoModel) ||
  isViduQ4VideoModelId(videoModel);

export const resolveVideoModelRouting = (videoModel: string): VideoModelRouting => {
  const normalizedModelId = normalizeVideoModelId(videoModel);
  const id = normalizedModelId.toLowerCase();

  if (isMuseVideoModelId(id) || isGeminiOmniVideoModelId(id)) {
    return {
      family: isMuseVideoModelId(id) ? 'muse' : 'gemini-omni',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: false,
    };
  }

  if (isKling45VideoModelId(id)) {
    return {
      family: 'kling',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: true,
    };
  }

  if (isBachReferenceVideoModelId(id)) {
    return {
      family: 'bach-openai',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: true,
      prefersNineGridStoryboard: false,
    };
  }

  if (isSophnetReferenceVideoModelId(id)) {
    return {
      family: 'sophnet',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: false,
    };
  }

  if (isDoubaoOpenAiReferenceVideoModelId(id)) {
    return {
      family: 'doubao-openai',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: false,
    };
  }

  if (isDoubaoOpenAiVideoModelId(id)) {
    return {
      family: 'doubao-openai',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: true,
      prefersNineGridStoryboard: true,
    };
  }

  if (isSoraCompatibleVideoModelId(id)) {
    return {
      family: 'sora',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: true,
    };
  }

  if (isDoubaoTaskStartEndVideoModelId(id)) {
    return {
      family: 'doubao-task',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: true,
      prefersNineGridStoryboard: true,
    };
  }

  if (isDoubaoTaskReferenceVideoModelId(id)) {
    return {
      family: 'doubao-task',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: false,
    };
  }

  if (isDoubaoVideoModelId(id)) {
    return {
      family: 'doubao-task',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: true,
    };
  }

  if (isVeoFastVideoModelId(id)) {
    return {
      family: 'veo-fast',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: true,
      prefersNineGridStoryboard: true,
    };
  }

  if (isViduQ3VideoModelId(id)) {
    return {
      family: 'vidu',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: true,
      prefersNineGridStoryboard: false,
    };
  }

  if (isViduQ2VideoModelId(id) || isViduQ4VideoModelId(id)) {
    return {
      family: 'vidu',
      normalizedModelId,
      supportsStartFrame: true,
      supportsEndFrame: false,
      prefersNineGridStoryboard: false,
    };
  }

  return {
    family: 'unknown',
    normalizedModelId,
    supportsStartFrame: true,
    supportsEndFrame: true,
    prefersNineGridStoryboard: false,
  };
};

export const supportsReferenceImageVideoInputs = (videoModel: string): boolean => {
  const normalizedModelId = normalizeVideoModelId(videoModel).toLowerCase();
  if (isMuseVideoModelId(normalizedModelId) || isGeminiOmniVideoModelId(normalizedModelId)) {
    return true;
  }
  if (isBachReferenceVideoModelId(normalizedModelId) || isSophnetReferenceVideoModelId(normalizedModelId)) {
    return true;
  }
  if (isDoubaoOpenAiReferenceVideoModelId(normalizedModelId)) {
    return true;
  }
  if (isDoubaoTaskReferenceVideoModelId(normalizedModelId)) {
    return true;
  }
  if (isDoubaoOpenAiVideoModelId(normalizedModelId)) {
    return false;
  }
  if (isViduVideoModelId(normalizedModelId)) {
    return true;
  }

  return false;
};

export const prefersStoryboardGridForVideoModel = (videoModel: string): boolean => {
  if (supportsReferenceImageVideoInputs(videoModel)) {
    return false;
  }

  return resolveVideoModelRouting(videoModel).prefersNineGridStoryboard;
};

export const resolveMaxVideoInputImagesForModel = (videoModel: string): number => {
  const normalizedModelId = normalizeVideoModelId(videoModel).toLowerCase();
  if (isMuseVideoModelId(normalizedModelId)) {
    return MAX_MUSE_VIDEO_INPUT_IMAGES;
  }
  if (isKling45VideoModelId(normalizedModelId)) {
    return 1;
  }
  if (isGeminiOmniVideoModelId(normalizedModelId)) {
    return MAX_GEMINI_OMNI_VIDEO_INPUT_IMAGES;
  }
  if (isBachReferenceVideoModelId(normalizedModelId)) {
    return MAX_BACH_VIDEO_INPUT_IMAGES;
  }
  if (isSophnetReferenceVideoModelId(normalizedModelId)) {
    return MAX_SOPHNET_VIDEO_INPUT_IMAGES;
  }
  if (normalizedModelId === 'bigbanana-2.5') {
    return MAX_BIGBANANA_2_5_REFERENCE_INPUT_IMAGES;
  }
  if (
    isDoubaoOpenAiReferenceVideoModelId(normalizedModelId) ||
    isDoubaoTaskReferenceVideoModelId(normalizedModelId)
  ) {
    return MAX_DOUBAO_SEEDANCE_REFERENCE_INPUT_IMAGES;
  }
  if (isDoubaoOpenAiVideoModelId(normalizedModelId)) {
    return MAX_DOUBAO_SEEDANCE_START_END_INPUT_IMAGES;
  }
  if (isViduQ4VideoModelId(normalizedModelId)) {
    return MAX_VIDU_Q4_VIDEO_INPUT_IMAGES;
  }
  if (isViduQ2VideoModelId(normalizedModelId) || isViduQ3VideoModelId(normalizedModelId)) {
    return MAX_VIDU_VIDEO_INPUT_IMAGES;
  }

  return MAX_DOUBAO_SEEDANCE_START_END_INPUT_IMAGES;
};
