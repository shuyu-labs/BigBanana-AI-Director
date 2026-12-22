import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import {
  AspectRatio,
  AutoProductionDecisionSource,
  AutoProductionPlan,
  AutoProductionPlanSummary,
  AutoProductionShotMode,
  AutoProductionShotPlan,
  WorkspaceEpisode,
  Shot,
  StoryboardGridPanelCount,
  VideoDuration,
} from '../core/types';
import { chatCompletionStream, getActiveChatModel, parseJsonWithRecovery } from './ai';
import i18n from '../locales';
import {
  getDefaultVideoDuration,
  getModelById,
  getPreferredVideoModel,
  isVideoModelSelectable,
} from './modelRegistry';
import { resolveProjectAspectRatio } from './projectAspectRatioService';
import { getShotDisplayLabel } from './storyboardIdUtils';
import { DEFAULT_VIDEO_MODEL_ID, normalizeVideoModelId, resolveVideoModelRouting } from './videoModelCapabilities';

const STORYBOARD_GRID_PANEL_COUNTS: StoryboardGridPanelCount[] = [4, 6, 9];
const WHOLE_NINE_GRID_PROMPT_MARKER = '分镜全图 - ';

const DYNAMIC_CAMERA_PATTERN =
  /(跟拍|追踪|追拍|环绕|旋转|推镜|拉镜|摇镜|移镜|手持|tracking|dolly|pan|tilt|zoom|circular|orbit|handheld)/i;
const STATIC_CAMERA_PATTERN = /(静止|固定|static|locked)/i;
const ACTION_PATTERN =
  /(奔跑|冲刺|追逐|打斗|搏斗|爆炸|坠落|翻滚|冲撞|逃跑|挥舞|跳跃|chase|fight|run|jump|explosion|crash)/i;
const EMOTION_PATTERN =
  /(沉默|凝视|对视|落泪|微笑|低语|独白|回忆|close-up|close up|reaction|emotion)/i;
const CLOSE_UP_PATTERN = /(特写|大特写|近景|close-up|close up|ecu|cu)/i;

type ShotModeResolution = {
  mode: AutoProductionShotMode;
  reason: string;
  complexityScore: number;
  decisionSource: AutoProductionDecisionSource;
};

type PanelCountResolution = {
  panelCount: StoryboardGridPanelCount;
  reason: string;
};

type AutoProductionAIRecommendation = {
  shotId: string;
  mode: AutoProductionShotMode;
  panelCount?: StoryboardGridPanelCount;
  reason?: string;
};

const isStoryboardGridPanelCount = (value: unknown): value is StoryboardGridPanelCount =>
  value === 4 || value === 6 || value === 9;

const trimText = (value: unknown, maxLength: number): string => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3)).trim()}...`;
};

const getStoredPanelCount = (shot: Shot): StoryboardGridPanelCount | null => {
  const layoutCount = shot.nineGrid?.layout?.panelCount;
  if (isStoryboardGridPanelCount(layoutCount)) {
    return layoutCount;
  }

  const panelLength = shot.nineGrid?.panels?.length;
  if (isStoryboardGridPanelCount(panelLength)) {
    return panelLength;
  }

  return null;
};

const isShotStartFrameUsingWholeNineGrid = (shot: Shot): boolean => {
  const startKeyframe = shot.keyframes?.find((keyframe) => keyframe.type === 'start');
  if (!startKeyframe) {
    return false;
  }

  if (String(startKeyframe.visualPrompt || '').includes(WHOLE_NINE_GRID_PROMPT_MARKER)) {
    return true;
  }

  if (!startKeyframe.imageUrl) return false;

  const knownGridImages = new Set<string>([
    shot.nineGrid?.imageUrl,
    ...(shot.nineGrid?.imageUrlHistory || []),
    ...Object.values(shot.nineGrid?.layoutVariants || {}).flatMap((variant) => [
      variant?.imageUrl,
      ...(variant?.imageUrlHistory || []),
    ]),
  ].filter((imageUrl): imageUrl is string => Boolean(imageUrl)));

  return knownGridImages.has(startKeyframe.imageUrl);
};

const doesShotNineGridMatchPanelCount = (
  shot: Shot,
  panelCount?: StoryboardGridPanelCount
): boolean => {
  if (!panelCount) {
    return Boolean(shot.nineGrid?.imageUrl);
  }

  const existingPanelCount = shot.nineGrid?.layout?.panelCount || shot.nineGrid?.panels?.length;
  if (existingPanelCount === panelCount) {
    return Boolean(shot.nineGrid?.imageUrl);
  }

  // Layout changes preserve completed snapshots in layoutVariants. Reuse a
  // matching snapshot in the plan instead of counting it as a new image.
  return Boolean(shot.nineGrid?.layoutVariants?.[panelCount]?.imageUrl);
};

const getShotComplexityScore = (shot: Shot): number => {
  let score = 0;
  const actionSummary = String(shot.actionSummary || '');
  const cameraMovement = String(shot.cameraMovement || '');
  const dialogue = String(shot.dialogue || '');
  const shotSize = String(shot.shotSize || '');

  if ((shot.characters || []).length >= 3) score += 2;
  else if ((shot.characters || []).length === 2) score += 1;

  if ((shot.props || []).length >= 2) score += 1;
  if (DYNAMIC_CAMERA_PATTERN.test(cameraMovement)) score += 2;
  if (ACTION_PATTERN.test(actionSummary)) score += 2;
  if (actionSummary.length >= 60) score += 1;

  if (STATIC_CAMERA_PATTERN.test(cameraMovement)) score -= 1;
  if (CLOSE_UP_PATTERN.test(shotSize)) score -= 2;
  if (EMOTION_PATTERN.test(actionSummary) || EMOTION_PATTERN.test(dialogue)) score -= 1;
  if (dialogue.trim() && (shot.characters || []).length <= 2) score -= 1;

  return score;
};

const getRecommendedPanelCount = (
  shot: Shot,
  resolvedDuration: VideoDuration,
  complexityScore: number
): PanelCountResolution => {
  const stored = getStoredPanelCount(shot);
  if (stored) {
    return {
      panelCount: stored,
      reason: `沿用该镜头已有的 ${stored} 格分镜设置`,
    };
  }

  if (resolvedDuration <= 5) {
    const panelCount = complexityScore >= 4 ? 6 : 4;
    return {
      panelCount,
      reason: panelCount === 6 ? '镜头较短但调度偏复杂 默认拆为 6 格' : '镜头较短且信息集中 默认拆为 4 格',
    };
  }

  if (resolvedDuration <= 8) {
    const panelCount = complexityScore >= 4 ? 9 : 6;
    return {
      panelCount,
      reason: panelCount === 9 ? '镜头时长适中且变化较多 默认拆为 9 格' : '镜头时长适中 默认拆为 6 格',
    };
  }

  const panelCount = complexityScore >= 3 ? 9 : 6;
  return {
    panelCount,
    reason: panelCount === 9 ? '镜头较长且节奏更复杂 默认拆为 9 格' : '镜头较长但变化有限 默认拆为 6 格',
  };
};

const resolveShotDuration = (shot: Shot, project: WorkspaceEpisode, modelId: string, requested?: VideoDuration): VideoDuration => {
  const model = getModelById(normalizeVideoModelId(modelId));
  if (model?.type !== 'video') return getDefaultVideoDuration();
  const { supportedDurations, defaultDuration } = model.params;
  for (const value of [requested, shot.interval?.duration, project.scriptData?.planningShotDuration]) {
    const duration = supportedDurations.find(seconds => seconds === Number(value));
    if (duration !== undefined) return duration;
  }
  return defaultDuration;
};

const resolveShotMode = (shot: Shot, modelId: string): ShotModeResolution => {
  const routing = resolveVideoModelRouting(modelId);
  const complexityScore = getShotComplexityScore(shot);

  if (shot.videoInputMode === 'storyboard-grid') {
    return {
      mode: 'storyboard-grid',
      reason: '沿用镜头当前已设置的宫格分镜模式',
      complexityScore,
      decisionSource: 'existing',
    };
  }

  if (shot.videoInputMode === 'keyframes') {
    return {
      mode: 'keyframes',
      reason: '沿用镜头当前已设置的首尾帧模式',
      complexityScore,
      decisionSource: 'existing',
    };
  }

  if (routing.prefersNineGridStoryboard) {
    return {
      mode: 'storyboard-grid',
      reason: '当前视频模型更适合使用宫格分镜提供连续镜头参考',
      complexityScore,
      decisionSource: 'rule',
    };
  }

  if (complexityScore >= 3) {
    return {
      mode: 'storyboard-grid',
      reason: '镜头动作和机位变化较多 更适合宫格分镜',
      complexityScore,
      decisionSource: 'rule',
    };
  }

  return {
    mode: 'keyframes',
    reason: '镜头构图相对稳定 更适合首尾帧控制',
    complexityScore,
    decisionSource: 'rule',
  };
};

const getRemainingImageCountForShot = (
  shot: Shot,
  mode: AutoProductionShotMode,
  modelId: string,
  panelCount?: StoryboardGridPanelCount
): number => {
  if (shot.interval?.videoUrl) {
    return 0;
  }

  if (mode === 'storyboard-grid') {
    return doesShotNineGridMatchPanelCount(shot, panelCount) ? 0 : 1;
  }

  const startReady =
    !!shot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl &&
    !isShotStartFrameUsingWholeNineGrid(shot);
  const endReady =
    !resolveVideoModelRouting(modelId).supportsEndFrame ||
    !!shot.keyframes?.find((keyframe) => keyframe.type === 'end')?.imageUrl;
  return (startReady ? 0 : 1) + (endReady ? 0 : 1);
};

const getExistingImageCountForShot = (
  shot: Shot,
  mode: AutoProductionShotMode,
  modelId: string,
  panelCount?: StoryboardGridPanelCount
): number => {
  if (mode === 'storyboard-grid') {
    return doesShotNineGridMatchPanelCount(shot, panelCount) ? 1 : 0;
  }

  const startReady =
    !!shot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl &&
    !isShotStartFrameUsingWholeNineGrid(shot);
  const endReady =
    resolveVideoModelRouting(modelId).supportsEndFrame &&
    !!shot.keyframes?.find((keyframe) => keyframe.type === 'end')?.imageUrl;
  return (startReady ? 1 : 0) + (endReady ? 1 : 0);
};

const buildAutoProductionSummary = (
  project: WorkspaceEpisode,
  shots: AutoProductionShotPlan[],
  scope: AutoProductionPlan['scope'],
): AutoProductionPlanSummary => {
  const data = scope === 'episode' ? project.scriptData : null;
  const characterImageCount = data?.characters.length || 0;
  const sceneImageCount = data?.scenes.length || 0;
  const propImageCount = data?.props?.length || 0;
  const keyframeShotCount = shots.filter((shot) => shot.mode === 'keyframes').length;
  const nineGridShotCount = shots.length - keyframeShotCount;

  const byId = new Map(shots.map(item => [item.shotId, item]));
  const keyframeImageCount = project.shots.reduce((sum, shot) => {
    const shotPlan = byId.get(shot.id);
    if (!shotPlan || shotPlan.mode !== 'keyframes') return sum;
    return (
      sum +
      getExistingImageCountForShot(shot, shotPlan.mode, shotPlan.modelId, shotPlan.panelCount) +
      shotPlan.imageCountRemaining
    );
  }, 0);

  const nineGridImageCount = project.shots.reduce((sum, shot) => {
    const shotPlan = byId.get(shot.id);
    if (!shotPlan || shotPlan.mode !== 'storyboard-grid') return sum;
    return (
      sum +
      getExistingImageCountForShot(shot, shotPlan.mode, shotPlan.modelId, shotPlan.panelCount) +
      shotPlan.imageCountRemaining
    );
  }, 0);

  const totalImageCount =
    characterImageCount +
    sceneImageCount +
    propImageCount +
    keyframeImageCount +
    nineGridImageCount;

  const characters = data?.characters.filter(item => !item.referenceImage) || [];
  const scenes = data?.scenes.filter(item => !item.referenceImage) || [];
  const props = data?.props?.filter(item => !item.referenceImage) || [];
  const remainingCharacterImageCount = characters.length;
  const remainingSceneImageCount = scenes.length;
  const remainingPropImageCount = props.length;
  const remainingAssetPromptCount = [...characters, ...scenes, ...props].filter(item => !item.visualPrompt).length;

  const remainingKeyframeImageCount = shots
    .filter((shot) => shot.mode === 'keyframes')
    .reduce((sum, shot) => sum + shot.imageCountRemaining, 0);
  const remainingNineGridImageCount = shots
    .filter((shot) => shot.mode === 'storyboard-grid')
    .reduce((sum, shot) => sum + shot.imageCountRemaining, 0);

  const remainingImageCount =
    remainingCharacterImageCount +
    remainingSceneImageCount +
    remainingPropImageCount +
    remainingKeyframeImageCount +
    remainingNineGridImageCount;

  const remainingVideoCount = shots.reduce((sum, shot) => sum + shot.videoCountRemaining, 0);
  const totalVideoCount = shots.length;

  return {
    characterImageCount,
    sceneImageCount,
    propImageCount,
    keyframeImageCount,
    nineGridImageCount,
    totalImageCount,
    totalVideoCount,
    remainingCharacterImageCount,
    remainingSceneImageCount,
    remainingPropImageCount,
    remainingAssetPromptCount,
    remainingKeyframeImageCount,
    remainingNineGridImageCount,
    remainingImageCount,
    remainingVideoCount,
    keyframeShotCount,
    nineGridShotCount,
  };
};

const buildAutoProductionPlanFromShots = (
  project: WorkspaceEpisode,
  shots: AutoProductionShotPlan[],
  options?: {
    scope?: AutoProductionPlan['scope'];
    createdAt?: number;
    aspectRatio?: AspectRatio;
    defaultVideoModelId?: string;
  }
): AutoProductionPlan => {
  const defaultVideoModelId = options?.defaultVideoModelId || getPreferredVideoModel()?.id || DEFAULT_VIDEO_MODEL_ID;
  const scope = options?.scope ?? 'episode';
  const byId = new Map(project.shots.map(shot => [shot.id, shot]));
  const planned = shots.map(item => {
    const shot = byId.get(item.shotId);
    if (!shot) throw new Error(i18n.t('studio:tasks.changed'));
    const imageCountRemaining = getRemainingImageCountForShot(shot, item.mode, item.modelId, item.panelCount);
    const needsPanelText = item.mode === 'storyboard-grid' && imageCountRemaining > 0 &&
      (!shot.nineGrid?.panels?.length || getStoredPanelCount(shot) !== item.panelCount);
    return { ...item, imageCountRemaining, needsPanelText, videoCountRemaining: shot.interval?.videoUrl ? 0 : 1 };
  });

  return {
    episodeId: project.id,
    scope,
    createdAt: options?.createdAt ?? Date.now(),
    aspectRatio: options?.aspectRatio || project.aspectRatio || resolveProjectAspectRatio(project),
    defaultVideoModelId,
    shots: planned,
    summary: buildAutoProductionSummary(project, planned, scope),
  };
};

const buildShotPlan = (
  shot: Shot,
  project: WorkspaceEpisode,
  index: number,
  defaultVideoModelId: string
): AutoProductionShotPlan => {
  const shouldFallbackFromShotModel =
    !!shot.videoModel &&
    !isVideoModelSelectable(normalizeVideoModelId(shot.videoModel));
  const modelId = (shouldFallbackFromShotModel ? undefined : shot.videoModel) || defaultVideoModelId;
  const duration = resolveShotDuration(shot, project, modelId);
  const { mode, reason: modeReason, complexityScore, decisionSource } = resolveShotMode(shot, modelId);
  const panelResolution =
    mode === 'storyboard-grid' ? getRecommendedPanelCount(shot, duration, complexityScore) : null;
  const reason = panelResolution ? `${modeReason} ${panelResolution.reason}` : modeReason;

  return {
    shotId: shot.id,
    shotLabel: getShotDisplayLabel(shot.id, index),
    mode,
    reason,
    panelCount: panelResolution?.panelCount,
    modelId,
    duration,
    imageCountRemaining: getRemainingImageCountForShot(shot, mode, modelId, panelResolution?.panelCount),
    videoCountRemaining: shot.interval?.videoUrl ? 0 : 1,
    decisionSource,
    isEditable: !shot.interval?.videoUrl,
  };
};

const normalizeShotMode = (value: unknown): AutoProductionShotMode | null => {
  if (value === 'keyframes' || value === 'storyboard-grid') {
    return value;
  }
  return null;
};

const normalizeAIRecommendations = (
  rawRecommendations: unknown,
  candidateShotIds: Set<string>
): AutoProductionAIRecommendation[] => {
  if (!Array.isArray(rawRecommendations)) {
    return [];
  }

  const recommendations: AutoProductionAIRecommendation[] = [];

  rawRecommendations.forEach((item) => {
    if (!item || typeof item !== 'object') return;

    const recommendation = item as Record<string, unknown>;
    const shotId = String(recommendation.shotId || '').trim();
    const mode = normalizeShotMode(recommendation.mode);

    if (!shotId || !candidateShotIds.has(shotId) || !mode) {
      return;
    }

    recommendations.push({
      shotId,
      mode,
      panelCount: isStoryboardGridPanelCount(recommendation.panelCount)
        ? recommendation.panelCount
        : undefined,
      reason: trimText(recommendation.reason, 120),
    });
  });

  return recommendations;
};

const buildAutoProductionRecommendationPrompt = (
  project: WorkspaceEpisode,
  basePlan: AutoProductionPlan,
  candidatePlans: AutoProductionShotPlan[]
): string => {
  const shotMap = new Map(project.shots.map((shot) => [shot.id, shot]));
  const sceneMap = new Map((project.scriptData?.scenes || []).map((scene) => [scene.id, scene]));

  const shotPayload = candidatePlans
    .map((planShot) => {
      const shot = shotMap.get(planShot.shotId);
      if (!shot) return null;

      const scene = sceneMap.get(shot.sceneId);
      const routing = resolveVideoModelRouting(planShot.modelId);

      return {
        shotId: planShot.shotId,
        shotLabel: planShot.shotLabel,
        duration: planShot.duration,
        aspectRatio: basePlan.aspectRatio,
        currentSuggestion: {
          mode: planShot.mode,
          panelCount: planShot.panelCount,
          reason: trimText(planShot.reason, 80),
        },
        scene: {
          location: trimText(scene?.location, 40),
          time: trimText(scene?.time, 24),
          atmosphere: trimText(scene?.atmosphere, 40),
        },
        shot: {
          shotSize: trimText(shot.shotSize, 24),
          cameraMovement: trimText(shot.cameraMovement, 48),
          actionSummary: trimText(shot.actionSummary, 160),
          dialogue: trimText(shot.dialogue, 100),
          characterCount: shot.characters?.length || 0,
          propCount: shot.props?.length || 0,
        },
        existingAssets: {
          hasStartFrame: !!shot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl,
          hasEndFrame: !!shot.keyframes?.find((keyframe) => keyframe.type === 'end')?.imageUrl,
          hasStoryboardPanels: !!shot.nineGrid?.panels?.length,
          storyboardPanelCount: getStoredPanelCount(shot),
          hasStoryboardImage: !!shot.nineGrid?.imageUrl,
        },
        videoModel: {
          id: planShot.modelId,
          family: routing.family,
        },
      };
    })
    .filter(Boolean);

  return `你是一名资深分镜导演。请为全自动生成流程判断每个镜头更适合使用 storyboard-grid 还是 keyframes。

判断目标:
1. 你的选择应该服务于视频生成质量 不是机械套规则。
2. 如果选择 storyboard-grid 还要给出 4 6 9 中最合适的 panelCount。
3. 如果镜头已有明显可复用素材 除非明显不合适 否则优先延续当前素材方向 减少浪费。

经验偏好:
- keyframes 更适合 构图稳定 情绪特写 简单对白 动作跨度小 机位变化少。
- storyboard-grid 更适合 动作调度多 机位变化明显 多角色 多道具 长镜头或多节拍镜头。
- 4 格 适合短且简单的镜头。
- 6 格 适合中等复杂度镜头。
- 9 格 适合长镜头或变化明显更复杂的镜头。

输出要求:
- 只返回一个 JSON 对象 不要有额外说明。
- 格式必须是 {"shots":[{"shotId":"...","mode":"keyframes|storyboard-grid","panelCount":4|6|9,"reason":"简短中文说明"}]}
- 如果 mode 是 keyframes 不要输出 panelCount。
- 每条 reason 尽量控制在 30 个汉字左右。

项目数据:
${JSON.stringify(
  {
    title: trimText(project.scriptData?.title, 80),
    visualStyle: trimText(project.visualStyle || project.scriptData?.visualStyle, 60),
    aspectRatio: basePlan.aspectRatio,
    shots: shotPayload,
  },
  null,
  2
)}`;
};

export const buildAutoProductionPlan = (
  project: WorkspaceEpisode, scope: 'episode' | 'shots' = 'episode', selected?: ReadonlySet<string>
): AutoProductionPlan => {
  const defaultVideoModelId = getPreferredVideoModel()?.id || DEFAULT_VIDEO_MODEL_ID;
  // Keep the episode's numbering for non-canonical IDs, even in a one-shot approval.
  const shots = project.shots.flatMap((shot, index) =>
    !selected || selected.has(shot.id) ? [buildShotPlan(shot, project, index, defaultVideoModelId)] : []
  );

  return buildAutoProductionPlanFromShots(project, shots, {
    scope,
    defaultVideoModelId,
  });
};

export const recalculateAutoProductionPlan = (
  project: WorkspaceEpisode,
  plan: AutoProductionPlan
): AutoProductionPlan =>
  buildAutoProductionPlanFromShots(project, plan.shots, plan);

export const recommendAutoProductionPlanWithAI = async (
  project: WorkspaceEpisode,
  basePlan: AutoProductionPlan = buildAutoProductionPlan(project),
  abortSignal?: AbortSignal
): Promise<AutoProductionPlan> => {
  const candidatePlans = basePlan.shots.filter(
    (shotPlan) => shotPlan.isEditable && shotPlan.decisionSource !== 'existing'
  );

  if (candidatePlans.length === 0) {
    return basePlan;
  }

  const chatModel = getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;
  const prompt = buildAutoProductionRecommendationPrompt(project, basePlan, candidatePlans);

  // Advice is separately authorized for one request, without a second transport attempt.
  const responseText = await chatCompletionStream(prompt, chatModel, 0.25, undefined, 300000, undefined, abortSignal, 4096);
  const parsed = parseJsonWithRecovery<{ shots?: unknown }>(responseText);
  const candidateShotIds = new Set(candidatePlans.map(item => item.shotId));
  const recommendations = normalizeAIRecommendations(parsed.shots, candidateShotIds);
  if (!recommendations.length) throw new Error(i18n.t('studio:budget.noAdvice'));

  const recommendationMap = new Map(recommendations.map(item => [item.shotId, item]));
  const shotMap = new Map(project.shots.map(shot => [shot.id, shot]));
  const mergedShots = basePlan.shots.map(planShot => {
    const recommendation = recommendationMap.get(planShot.shotId);
    const shot = shotMap.get(planShot.shotId);
    if (!recommendation || !shot) return planShot;
    const mode = recommendation.mode;
    const panelCount = mode === 'storyboard-grid'
      ? recommendation.panelCount || getStoredPanelCount(shot) || planShot.panelCount || 6
      : undefined;
    return { ...planShot, mode, panelCount, reason: trimText(recommendation.reason, 60), decisionSource: 'ai' as const };
  });
  return buildAutoProductionPlanFromShots(project, mergedShots, basePlan);
};

export type ShotPlanChange = Partial<Pick<AutoProductionShotPlan, 'mode' | 'panelCount' | 'modelId' | 'duration'>>;

export const applyManualAutoProductionShotOverride = (
  project: WorkspaceEpisode,
  plan: AutoProductionPlan,
  shotId: string,
  updates: ShotPlanChange
): AutoProductionPlan => {
  const shotMap = new Map(project.shots.map((shot) => [shot.id, shot]));

  const nextShots = plan.shots.map((planShot) => {
    if (planShot.shotId !== shotId) {
      return planShot;
    }

    const shot = shotMap.get(shotId);
    if (!shot || shot.interval?.videoUrl || !planShot.isEditable) {
      return planShot;
    }

    const nextMode = updates.mode || planShot.mode;
    const modelId = updates.modelId || planShot.modelId;
    const duration = resolveShotDuration(shot, project, modelId, updates.duration ?? planShot.duration);
    const nextPanelCount =
      nextMode === 'storyboard-grid'
        ? updates.panelCount || planShot.panelCount || getStoredPanelCount(shot) || 6
        : undefined;

    return {
      ...planShot,
      modelId,
      duration,
      mode: nextMode,
      panelCount: nextPanelCount,
      reason: '',
      decisionSource: 'manual' as const,
    };
  });

  return buildAutoProductionPlanFromShots(project, nextShots, plan);
};

export const mergeAutoProductionPlanRecommendation = (
  project: WorkspaceEpisode,
  currentPlan: AutoProductionPlan,
  recommendedPlan: AutoProductionPlan
): AutoProductionPlan => {
  const recommendedMap = new Map(
    recommendedPlan.shots.map((shotPlan) => [shotPlan.shotId, shotPlan])
  );

  const mergedShots = currentPlan.shots.map((shotPlan) => {
    if (shotPlan.decisionSource === 'manual') {
      return shotPlan;
    }

    return recommendedMap.get(shotPlan.shotId) || shotPlan;
  });

  return buildAutoProductionPlanFromShots(project, mergedShots, currentPlan);
};

export const getAutoProductionDecisionSourceLabel = (
  decisionSource: AutoProductionDecisionSource
): string => {
  return i18n.t(`studio:budget.source.${decisionSource}`);
};

export const getAutoProductionPlanLabel = (
  plan: AutoProductionPlan,
  shotPlan: AutoProductionShotPlan
): string => {
  const modeLabel =
    shotPlan.mode === 'storyboard-grid'
      ? i18n.t('storyPlanning:autoProduction.storyboardGrid')
      : resolveVideoModelRouting(shotPlan.modelId).supportsEndFrame
        ? i18n.t('studio:autoProduction.modeFirstLast')
        : i18n.t('studio:autoProduction.modeFirstFrame');
  const panelLabel =
    shotPlan.mode === 'storyboard-grid' && shotPlan.panelCount
      ? ` / ${i18n.t('storyPlanning:autoProduction.panelCountValue', { count: shotPlan.panelCount })}` : '';
  return `${shotPlan.modelId} · ${modeLabel}${panelLabel} · ${shotPlan.duration}s · ${plan.aspectRatio}`;
};

export const getAvailableStoryboardGridPanelCounts = (): StoryboardGridPanelCount[] => [
  ...STORYBOARD_GRID_PANEL_COUNTS,
];
