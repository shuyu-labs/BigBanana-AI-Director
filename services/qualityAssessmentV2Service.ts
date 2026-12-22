import { ScriptData, Shot, ShotQualityAssessment, QualityCheck } from '../core/types';
import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import {
  chatCompletion,
  parseJsonWithRecovery,
  retryOperation,
  getActiveChatModel,
} from './aiService';
import { assessShotQuality } from './qualityAssessmentService';
import { findSceneByIdCompat } from './storyboardIdUtils';

const QUALITY_SCHEMA_VERSION = 2;

const BASE_CHECK_DEFINITIONS = [
  { key: 'prompt-readiness', label: 'Prompt Readiness', weight: 25 },
  { key: 'asset-binding', label: 'Asset Binding', weight: 10 },
  { key: 'reference-readiness', label: 'Reference Readiness', weight: 15 },
  { key: 'keyframe-execution', label: 'Keyframe Execution', weight: 30 },
  { key: 'continuity-risk', label: 'Continuity Risk', weight: 20 },
] as const;

const VIDEO_CHECK_DEFINITION = { key: 'video-execution', label: 'Video Execution', weight: 20 } as const;

type CheckDefinition = typeof BASE_CHECK_DEFINITIONS[number] | typeof VIDEO_CHECK_DEFINITION;

interface LLMQualityAssessmentOptions {
  model?: string;
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  retries?: number;
}

interface LLMRawCheck {
  key?: string;
  score?: number;
  passed?: boolean;
  details?: string;
}

interface LLMRawResponse {
  score?: number;
  grade?: string;
  summary?: string;
  checks?: LLMRawCheck[];
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const hasEnteredVideoStage = (shot: Shot): boolean => {
  const interval = shot.interval;
  if (!interval) return false;
  return interval.status === 'generating' || interval.status === 'completed' || interval.status === 'failed' || !!interval.videoUrl;
};

const truncateText = (value: string | undefined, maxLen: number) => {
  const text = (value || '').trim();
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}...`;
};

const toSafeScore = (value: unknown, fallback = 50): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return clamp(Math.round(num), 0, 100);
};

const isGrade = (value: unknown): value is ShotQualityAssessment['grade'] =>
  value === 'pass' || value === 'warning' || value === 'fail';

const resolveGrade = (score: number): ShotQualityAssessment['grade'] => {
  if (score >= 80) return 'pass';
  if (score >= 60) return 'warning';
  return 'fail';
};

const weightedScore = (checks: QualityCheck[]): number => {
  const weightedSum = checks.reduce((sum, check) => sum + check.score * check.weight, 0);
  const totalWeight = checks.reduce((sum, check) => sum + check.weight, 0) || 1;
  return Math.round(weightedSum / totalWeight);
};

const buildSummary = (checks: QualityCheck[], grade: ShotQualityAssessment['grade']): string => {
  const failedLabels = checks.filter((check) => !check.passed).map((check) => check.label);
  if (!failedLabels.length) {
    return 'AI评估通过，可直接进入出片流程。';
  }
  if (grade === 'fail') return `AI评估提示出片风险较高：${failedLabels.join('、')}`;
  if (grade === 'warning') return `AI评估建议优化这些就绪项：${failedLabels.join('、')}`;
  return `AI评估提示存在轻微就绪问题：${failedLabels.join('、')}`;
};

const getCheckDefinitions = (shot: Shot): CheckDefinition[] => (
  hasEnteredVideoStage(shot)
    ? [...BASE_CHECK_DEFINITIONS, VIDEO_CHECK_DEFINITION]
    : [...BASE_CHECK_DEFINITIONS]
);

const safeJsonParse = (raw: string): LLMRawResponse => {
  return parseJsonWithRecovery<LLMRawResponse>(raw, {});
};

const buildShotAssessmentContext = (shot: Shot, scriptData?: ScriptData | null) => {
  const scene = findSceneByIdCompat(scriptData?.scenes, shot.sceneId);
  const startFrame = shot.keyframes?.find((frame) => frame.type === 'start');
  const endFrame = shot.keyframes?.find((frame) => frame.type === 'end');
  const characters = (shot.characters || []).map((charId) => {
    const char = scriptData?.characters.find((entry) => String(entry.id) === String(charId));
    const variationId = shot.characterVariations?.[charId];
    const variation = variationId ? char?.variations?.find((entry) => entry.id === variationId) : undefined;
    return {
      id: charId,
      name: char?.name || `unknown:${charId}`,
      hasReferenceImage: !!char?.referenceImage,
      selectedVariationName: variation?.name,
      selectedVariationHasReference: !!variation?.referenceImage,
    };
  });

  const props = (shot.props || []).map((propId) => {
    const prop = scriptData?.props?.find((entry) => String(entry.id) === String(propId));
    return {
      id: propId,
      name: prop?.name || `unknown:${propId}`,
      hasReferenceImage: !!prop?.referenceImage,
    };
  });

  return {
    shot: {
      id: shot.id,
      sceneId: shot.sceneId,
      cameraMovement: shot.cameraMovement || '',
      shotSize: shot.shotSize || '',
      actionSummary: truncateText(shot.actionSummary, 280),
      dialogue: truncateText(shot.dialogue, 200),
      videoModel: shot.videoModel || '',
    },
    scene: scene
      ? {
          id: scene.id,
          location: scene.location,
          time: scene.time,
          atmosphere: truncateText(scene.atmosphere, 200),
          hasReferenceImage: !!scene.referenceImage,
        }
      : null,
    characters,
    props,
    keyframes: {
      start: {
        status: startFrame?.status || 'pending',
        hasImage: !!startFrame?.imageUrl,
        promptLength: (startFrame?.visualPrompt || '').trim().length,
        promptExcerpt: truncateText(startFrame?.visualPrompt, 220),
      },
      end: {
        status: endFrame?.status || 'pending',
        hasImage: !!endFrame?.imageUrl,
        promptLength: (endFrame?.visualPrompt || '').trim().length,
        promptExcerpt: truncateText(endFrame?.visualPrompt, 220),
      },
    },
    interval: shot.interval
      ? {
          status: shot.interval.status,
          hasVideo: !!shot.interval.videoUrl,
          duration: shot.interval.duration,
          motionStrength: shot.interval.motionStrength,
          promptLength: (shot.interval.videoPrompt || '').trim().length,
          promptExcerpt: truncateText(shot.interval.videoPrompt, 220),
        }
      : null,
  };
};

const buildPrompt = (shot: Shot, scriptData?: ScriptData | null): string => {
  const context = buildShotAssessmentContext(shot, scriptData);
  const checkDefinitions = getCheckDefinitions(shot);
  const checks = checkDefinitions.map((item) => item.key).join(', ');
  const checkLines = checkDefinitions.map((definition) => `    {"key":"${definition.key}","score":0-100,"passed":true/false,"details":"中文说明"},`);
  if (checkLines.length > 0) {
    const lastIndex = checkLines.length - 1;
    checkLines[lastIndex] = checkLines[lastIndex].replace(/,$/, '');
  }

  return [
    '你是专业的AI漫剧分镜质检导演。',
    '请基于输入上下文评估当前镜头的“出片就绪度”，判断它是否可稳定出片。',
    '评分越高代表越稳定、越可执行，不代表创意质量更高。',
    '',
    '你必须输出 JSON 对象，且严格满足下列格式：',
    '{',
    '  "score": 0-100 的整数,',
    '  "grade": "pass" | "warning" | "fail",',
    '  "summary": "一句中文总结",',
    '  "checks": [',
    ...checkLines,
    '  ]',
    '}',
    '',
    `要求：checks 必须且只能包含当前阶段启用的这些 key，顺序不限：${checks}`,
    '要求：details 必须说明“评分依据 + 风险点 + 建议动作”，中文输出，2-4句。',
    '要求：信息不足时要明确写“信息不足”，并保守给分。',
    '要求：asset-binding 只评估是否已绑定有效场景/角色/道具，不要把“缺少参考图”混算到这项。',
    '要求：reference-readiness 只评估场景、角色、道具参考图是否齐备。',
    '要求：如果镜头尚未进入视频生成阶段，不要输出 video-execution，也不要仅因“还没生成视频”而扣分。只有进入视频阶段后，才评估 video-execution。',
    '禁止输出 markdown、代码块、额外字段说明。',
    '',
    '输入上下文（JSON）：',
    JSON.stringify(context, null, 2),
  ].join('\n');
};

const normalizeChecks = (definitions: CheckDefinition[], rawChecks: LLMRawCheck[] | undefined): QualityCheck[] => {
  const rawMap = new Map<string, LLMRawCheck>();
  (rawChecks || []).forEach((check) => {
    if (typeof check.key === 'string' && check.key.trim()) {
      rawMap.set(check.key.trim(), check);
    }
  });

  return definitions.map((definition) => {
    const raw = rawMap.get(definition.key);
    const score = toSafeScore(raw?.score, 50);
    const passed = typeof raw?.passed === 'boolean' ? raw.passed : score >= 70;
    const details = truncateText(raw?.details, 420) || '信息不足，模型未返回详细依据。';
    return {
      key: definition.key,
      label: definition.label,
      weight: definition.weight,
      score,
      passed,
      details,
    };
  });
};

const fallbackAssessment = (
  shot: Shot,
  scriptData?: ScriptData | null,
  reason?: string
): ShotQualityAssessment => {
  const base = assessShotQuality(shot, scriptData);
  const reasonMessage = truncateText(reason, 120);
  return {
    ...base,
    summary: reasonMessage
      ? `AI评估不可用，已回退规则就绪评分：${reasonMessage}`
      : 'AI评估不可用，已回退规则就绪评分。',
  };
};

const resolveAssessment = (shot: Shot, parsed: LLMRawResponse): ShotQualityAssessment => {
  const checks = normalizeChecks(getCheckDefinitions(shot), parsed.checks);
  const weighted = weightedScore(checks);
  const score = toSafeScore(parsed.score, weighted);
  const grade = isGrade(parsed.grade) ? parsed.grade : resolveGrade(score);
  const summary = truncateText(parsed.summary, 260) || buildSummary(checks, grade);

  return {
    version: QUALITY_SCHEMA_VERSION,
    score,
    grade,
    generatedAt: Date.now(),
    checks,
    summary,
  };
};

export const assessShotQualityWithLLM = async (
  shot: Shot,
  scriptData?: ScriptData | null,
  options?: LLMQualityAssessmentOptions
): Promise<ShotQualityAssessment> => {
  const activeChatModel = getActiveChatModel() as any;
  const model =
    options?.model ||
    activeChatModel?.id ||
    activeChatModel?.apiModel ||
    DEFAULT_CHAT_MODEL_ID;

  try {
    const prompt = buildPrompt(shot, scriptData);
    const responseText = await retryOperation(
      () =>
        chatCompletion(
          prompt,
          model,
          options?.temperature ?? 0.2,
          options?.maxTokens ?? 4096,
          'json_object',
          options?.timeoutMs ?? 300000
        ),
      options?.retries ?? 2,
      1500
    );

    const parsed = safeJsonParse(responseText);
    return resolveAssessment(shot, parsed);
  } catch (error: any) {
    console.warn('[quality-v2] LLM scoring failed, fallback to V1.', error);
    return fallbackAssessment(shot, scriptData, error?.message);
  }
};
