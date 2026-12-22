/**
 * 分镜辅助服务
 * 包含关键帧优化、动作生成、镜头拆分、九宫格分镜等功能
 */

import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import {
  AspectRatio,
  ArtDirection,
  NineGridPanel,
  PromptTemplateConfig,
  ShotVisualStyleContext,
  StoryboardGridPanelCount,
} from "../../core/types";
import i18n from '../../locales';
import { addRenderLogWithTokens } from '../renderLogService';
import { inProductionBatch } from '../productionBudget';
import {
  retryOperation,
  chatCompletion,
  getActiveChatModel,
  parseJsonWithRecovery,
} from './apiCore';
import { getNegativePrompt, getStylePromptCN, getStylePrompt } from './promptConstants';
import { generateImage } from './visualService';
import {
  NINE_GRID_SPLIT_PROMPT,
  NINE_GRID_IMAGE_PROMPT_TEMPLATE,
  resolveStoryboardGridLayout,
} from './storyboardPromptTemplates';
import {
  DEFAULT_PROMPT_TEMPLATE_CONFIG,
  renderPromptTemplate,
  resolvePromptTemplateConfig,
  withTemplateFallback,
} from '../promptTemplateService';
import storyboard4LandscapeRef from '../../images/reference/4-l.png';
import storyboard4PortraitRef from '../../images/reference/4-p.png';
import storyboard6LandscapeRef from '../../images/reference/6-l.png';
import storyboard6PortraitRef from '../../images/reference/6-p.png';
import storyboard9LandscapeRef from '../../images/reference/9-l.png';
import storyboard9PortraitRef from '../../images/reference/9-p.png';

const tc = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

const countEnglishWords = (text: string): number => {
  const matches = String(text || '').trim().match(/[A-Za-z0-9'-]+/g);
  return matches ? matches.length : 0;
};

const NINE_GRID_DESCRIPTION_MIN_WORDS = 10;
const NINE_GRID_DESCRIPTION_MAX_WORDS = 30;

const normalizePanelDescription = (text: string): string => {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }

  const wordMatches = Array.from(normalized.matchAll(/[A-Za-z0-9'-]+/g));
  if (wordMatches.length <= NINE_GRID_DESCRIPTION_MAX_WORDS) {
    return normalized;
  }

  const lastAllowedWord = wordMatches[NINE_GRID_DESCRIPTION_MAX_WORDS - 1];
  if (!lastAllowedWord || lastAllowedWord.index === undefined) {
    return normalized;
  }

  let trimmed = normalized
    .slice(0, lastAllowedWord.index + lastAllowedWord[0].length)
    .trim()
    .replace(/[,:;/-]+$/g, '')
    .trim();

  if (trimmed && !/[.!?]$/.test(trimmed)) {
    trimmed = `${trimmed}.`;
  }

  return trimmed;
};

const normalizeContextText = (text?: string): string =>
  String(text || '').replace(/\s+/g, ' ').trim();

const compactContextText = (text: string, maxChars: number): string => {
  const normalized = normalizeContextText(text);
  if (!normalized) {
    return '';
  }
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trim()}...`;
};

const buildArtDirectionBlock = (artDirection?: ArtDirection): string => {
  if (!artDirection) {
    return '';
  }

  const moodKeywords = artDirection.moodKeywords.filter(Boolean).slice(0, 8).join(', ');
  return `
GLOBAL ART DIRECTION (MANDATORY STYLE LOCK):
- Master style anchor: ${compactContextText(artDirection.consistencyAnchors, 520)}
- Palette: primary ${artDirection.colorPalette.primary}; secondary ${artDirection.colorPalette.secondary}; accent ${artDirection.colorPalette.accent}; skin tones ${artDirection.colorPalette.skinTones}; saturation ${artDirection.colorPalette.saturation}; temperature ${artDirection.colorPalette.temperature}
- Character design: proportions ${artDirection.characterDesignRules.proportions}; eye style ${artDirection.characterDesignRules.eyeStyle}; line weight ${artDirection.characterDesignRules.lineWeight}; detail level ${artDirection.characterDesignRules.detailLevel}
- Rendering: lighting ${artDirection.lightingStyle}; texture ${artDirection.textureStyle}${moodKeywords ? `; mood ${moodKeywords}` : ''}
`;
};

const buildNamedPromptBlock = (
  title: string,
  prompts: ShotVisualStyleContext['characterPrompts'] | ShotVisualStyleContext['propPrompts'],
  maxItems: number,
  maxChars: number
): string => {
  if (!prompts || prompts.length === 0) {
    return '';
  }

  const lines = prompts
    .slice(0, maxItems)
    .map((item) => `- ${item.name}: ${compactContextText(item.prompt, maxChars)}`);

  return lines.length > 0 ? `${title}:\n${lines.join('\n')}` : '';
};

const buildShotAssetPromptBlock = (visualContext?: ShotVisualStyleContext): string => {
  if (!visualContext) {
    return '';
  }

  const sections: string[] = [];
  const worldviewAnchor = compactContextText(visualContext.worldviewAnchor || '', 360);
  if (worldviewAnchor) {
    sections.push(`World/region continuity anchor:\n- ${worldviewAnchor}`);
  }
  const scenePrompt = compactContextText(visualContext.scenePrompt || '', 320);
  if (scenePrompt) {
    sections.push(`Scene environment anchor:\n- ${scenePrompt}`);
  }

  const characterBlock = buildNamedPromptBlock(
    'Character identity anchors',
    visualContext.characterPrompts,
    4,
    260
  );
  if (characterBlock) {
    sections.push(characterBlock);
  }

  const propBlock = buildNamedPromptBlock(
    'Prop continuity anchors',
    visualContext.propPrompts,
    4,
    220
  );
  if (propBlock) {
    sections.push(propBlock);
  }

  if (sections.length === 0) {
    return '';
  }

  return `
SHOT ASSET CONTINUITY ANCHORS (HIGH PRIORITY):
${sections.join('\n')}
Use these anchors to preserve the established costume, material, lighting, and visual identity across all panels.
`;
};

const ensureNineGridPrefixStyleAnchors = (template: string): string => {
  const source = String(template || '');
  if (!source.trim()) {
    return source;
  }

  const requiredLines: string[] = [];
  if (!source.includes('{visualStyle}')) {
    requiredLines.push('Style: {visualStyle}');
  }
  if (!source.includes('{artDirectionBlock}')) {
    requiredLines.push('{artDirectionBlock}');
  }
  if (!source.includes('{assetPromptBlock}')) {
    requiredLines.push('{assetPromptBlock}');
  }

  if (requiredLines.length === 0) {
    return source;
  }

  const insertionBlock = requiredLines.join('\n');
  const marker = 'Panels (left-to-right, top-to-bottom):';
  const markerIndex = source.indexOf(marker);

  console.warn('[StoryboardGrid] nineGrid.imagePrefix is missing required style anchor placeholders. Appending fallback anchors.');

  if (markerIndex >= 0) {
    const before = source.slice(0, markerIndex).trimEnd();
    const after = source.slice(markerIndex).trimStart();
    return `${before}\n${insertionBlock}\n${after}`;
  }

  const suffix = source.endsWith('\n') ? '' : '\n';
  return `${source}${suffix}${insertionBlock}`;
};

const STORYBOARD_LAYOUT_REFERENCE_ASSETS: Record<
  StoryboardGridPanelCount,
  { landscape: string; portrait: string }
> = {
  4: {
    landscape: storyboard4LandscapeRef,
    portrait: storyboard4PortraitRef,
  },
  6: {
    landscape: storyboard6LandscapeRef,
    portrait: storyboard6PortraitRef,
  },
  9: {
    landscape: storyboard9LandscapeRef,
    portrait: storyboard9PortraitRef,
  },
};

const storyboardLayoutReferenceCache = new Map<string, Promise<string>>();

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () =>
      reject(new Error('Failed to convert storyboard layout reference image to data URL.'));
    reader.readAsDataURL(blob);
  });

const loadStoryboardLayoutReferenceImage = async (url: string): Promise<string> => {
  if (!url) {
    throw new Error('Storyboard layout reference image URL is empty.');
  }
  if (url.startsWith('data:')) {
    return url;
  }

  const cached = storyboardLayoutReferenceCache.get(url);
  if (cached) {
    return cached;
  }

  const pending = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load storyboard layout reference image: HTTP ${response.status}`);
    }
    return blobToDataUrl(await response.blob());
  })();

  storyboardLayoutReferenceCache.set(url, pending);

  try {
    return await pending;
  } catch (error) {
    storyboardLayoutReferenceCache.delete(url);
    throw error;
  }
};

const getStoryboardLayoutReferenceImage = async (
  panelCount: StoryboardGridPanelCount,
  aspectRatio: AspectRatio
): Promise<string> => {
  const assetSet = STORYBOARD_LAYOUT_REFERENCE_ASSETS[panelCount];
  const orientation = aspectRatio === '9:16' ? 'portrait' : 'landscape';
  return loadStoryboardLayoutReferenceImage(assetSet[orientation]);
};

type SplitSubShotResult = {
  shotSize: string;
  cameraMovement: string;
  actionSummary: string;
  visualFocus: string;
  dialogue?: string;
  keyframes: Array<{
    type: 'start' | 'end';
    visualPrompt: string;
  }>;
};

export type SplitShotDialogueAuditStrategy =
  | 'none'
  | 'ai_preserved'
  | 'auto_assigned_missing'
  | 'auto_replaced_mismatch';

export interface SplitShotDialogueAudit {
  hadOriginalDialogue: boolean;
  matchedBeforeRepair: boolean;
  matchedAfterRepair: boolean;
  repairApplied: boolean;
  repairedShotIndex?: number;
  strategy: SplitShotDialogueAuditStrategy;
}

export interface SplitShotIntoSubShotsResult {
  subShots: SplitSubShotResult[];
  dialogueAudit: SplitShotDialogueAudit;
}

const normalizeOptionalText = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
};

const normalizeDialogueForComparison = (value: string | undefined): string => {
  const normalized = normalizeOptionalText(value);
  if (!normalized) return '';

  return normalized
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s"'`]/gu, '');
};

const collectSplitDialogue = (subShots: SplitSubShotResult[]): string =>
  subShots
    .map((subShot) => normalizeOptionalText(subShot.dialogue))
    .filter(Boolean)
    .join('\n');

const chooseDialogueFallbackIndex = (subShots: SplitSubShotResult[]): number => {
  const speakingCuePattern = /speak|speaking|say|says|talk|talking|shout|whisper|mouth|lip|dialogue|line|说|开口|喊|低声|耳语|对白|台词/iu;
  const speakingIndex = subShots.findIndex((subShot) =>
    speakingCuePattern.test(`${subShot.actionSummary || ''} ${subShot.visualFocus || ''}`)
  );
  if (speakingIndex >= 0) return speakingIndex;

  const closeUpIndex = subShots.findIndex((subShot) =>
    /close|cu|ecu|特写|近景/iu.test(String(subShot.shotSize || ''))
  );
  if (closeUpIndex >= 0) return closeUpIndex;

  const mediumIndex = subShots.findIndex((subShot) =>
    /medium|ms|中景/iu.test(String(subShot.shotSize || ''))
  );
  if (mediumIndex >= 0) return mediumIndex;

  return 0;
};

const chooseDialogueRepairIndex = (subShots: SplitSubShotResult[]): number => {
  let bestIndex = -1;
  let bestScore = -1;

  subShots.forEach((subShot, index) => {
    const dialogueLength = normalizeDialogueForComparison(subShot.dialogue).length;
    if (dialogueLength > bestScore) {
      bestScore = dialogueLength;
      bestIndex = index;
    }
  });

  return bestIndex >= 0 && bestScore > 0
    ? bestIndex
    : chooseDialogueFallbackIndex(subShots);
};

const auditAndRepairSplitShotDialogue = (
  subShots: SplitSubShotResult[],
  originalDialogue?: string
): SplitShotIntoSubShotsResult => {
  const preservedDialogue = normalizeOptionalText(originalDialogue);
  const normalizedSubShots = subShots.map((subShot) => ({
    ...subShot,
    dialogue: normalizeOptionalText(subShot.dialogue),
  }));
  const normalizedOriginal = normalizeDialogueForComparison(preservedDialogue);

  if (!preservedDialogue) {
    return {
      subShots: normalizedSubShots,
      dialogueAudit: {
        hadOriginalDialogue: false,
        matchedBeforeRepair: true,
        matchedAfterRepair: true,
        repairApplied: false,
        strategy: 'none',
      },
    };
  }

  const mergedBeforeRepair = collectSplitDialogue(normalizedSubShots);
  const normalizedMergedBeforeRepair = normalizeDialogueForComparison(mergedBeforeRepair);
  const matchedBeforeRepair = normalizedMergedBeforeRepair.includes(normalizedOriginal);

  if (matchedBeforeRepair) {
    return {
      subShots: normalizedSubShots,
      dialogueAudit: {
        hadOriginalDialogue: true,
        matchedBeforeRepair: true,
        matchedAfterRepair: true,
        repairApplied: false,
        strategy: 'ai_preserved',
      },
    };
  }

  const repairIndex = normalizedSubShots.some((subShot) => !!subShot.dialogue)
    ? chooseDialogueRepairIndex(normalizedSubShots)
    : chooseDialogueFallbackIndex(normalizedSubShots);

  const repairedSubShots = normalizedSubShots.map((subShot, index) => ({
    ...subShot,
    dialogue: index === repairIndex ? preservedDialogue : undefined,
  }));
  const mergedAfterRepair = collectSplitDialogue(repairedSubShots);
  const normalizedMergedAfterRepair = normalizeDialogueForComparison(mergedAfterRepair);
  const matchedAfterRepair = normalizedMergedAfterRepair.includes(normalizedOriginal);

  return {
    subShots: repairedSubShots,
    dialogueAudit: {
      hadOriginalDialogue: true,
      matchedBeforeRepair,
      matchedAfterRepair,
      repairApplied: true,
      repairedShotIndex: repairIndex,
      strategy: normalizedMergedBeforeRepair
        ? 'auto_replaced_mismatch'
        : 'auto_assigned_missing',
    },
  };
};

const parseAndValidateNineGridPanels = (
  responseText: string,
  expectedPanelCount: number
): NineGridPanel[] => {
  const parsed = parseJsonWithRecovery<any>(responseText, { panels: [] });
  const rawPanels = Array.isArray(parsed?.panels) ? parsed.panels : [];

  if (rawPanels.length !== expectedPanelCount) {
    throw new Error(tc('AI返回的panel数量为 {{count}}，必须为 {{expectedCount}}', {
      count: rawPanels.length,
      expectedCount: expectedPanelCount,
    }));
  }

  const usedIndexes = new Set<number>();
  const normalizedPanels = rawPanels.map((p: any) => {
    const rawIndex = Number(p?.index);
    if (!Number.isInteger(rawIndex)) {
      throw new Error(tc('panel.index 必须为整数'));
    }
    if (rawIndex < 0 || rawIndex >= expectedPanelCount) {
      throw new Error(tc('panel.index 超出范围（当前 {{index}}，要求 0-{{maxIndex}}）', {
        index: rawIndex,
        maxIndex: expectedPanelCount - 1,
      }));
    }
    if (usedIndexes.has(rawIndex)) {
      throw new Error(tc('panel.index 重复（index={{index}}）', { index: rawIndex }));
    }
    usedIndexes.add(rawIndex);

    return {
      index: rawIndex,
      shotSize: String(p?.shotSize || '').trim(),
      cameraAngle: String(p?.cameraAngle || '').trim(),
      description: normalizePanelDescription(String(p?.description || '')),
    };
  });

  const orderedPanels = [...normalizedPanels].sort((a, b) => a.index - b.index);
  const missingIndex = orderedPanels.findIndex((p, idx) => p.index !== idx);
  if (missingIndex !== -1) {
    throw new Error(tc('panel.index 缺失或乱序（期望 index={{index}}）', { index: missingIndex }));
  }

  const invalidPanel = orderedPanels.find(p => !p.shotSize || !p.cameraAngle || !p.description);
  if (invalidPanel) {
    throw new Error(tc('AI返回的panel字段不完整（shotSize/cameraAngle/description 不能为空）'));
  }

  const invalidLengthPanel = orderedPanels.find((p) => {
    const words = countEnglishWords(p.description);
    return words < NINE_GRID_DESCRIPTION_MIN_WORDS || words > NINE_GRID_DESCRIPTION_MAX_WORDS;
  });
  if (invalidLengthPanel) {
    const words = countEnglishWords(invalidLengthPanel.description);
    throw new Error(tc('panel description 词数超出范围（当前 {{wordCount}}，要求 {{minWords}}-{{maxWords}}）', {
      wordCount: words,
      minWords: NINE_GRID_DESCRIPTION_MIN_WORDS,
      maxWords: NINE_GRID_DESCRIPTION_MAX_WORDS,
    }));
  }

  const seenViewCombos = new Set<string>();
  for (const panel of orderedPanels) {
    const combo = `${panel.shotSize}__${panel.cameraAngle}`;
    if (seenViewCombos.has(combo)) {
      throw new Error(tc('存在重复视角组合：{{shotSize}}/{{cameraAngle}}', {
        shotSize: panel.shotSize,
        cameraAngle: panel.cameraAngle,
      }));
    }
    seenViewCombos.add(combo);
  }

  const uniqueShotSizes = new Set(orderedPanels.map((p) => p.shotSize)).size;
  const requiredShotSizeKinds = expectedPanelCount >= 6 ? 3 : 2;
  if (uniqueShotSizes < requiredShotSizeKinds) {
    throw new Error(tc('shotSize 多样性不足（当前 {{count}}，至少 {{requiredCount}}）', {
      count: uniqueShotSizes,
      requiredCount: requiredShotSizeKinds,
    }));
  }

  return orderedPanels;
};

const parseNineGridTranslations = (
  responseText: string,
  expectedPanelCount: number
): { index: number; descriptionZh: string }[] => {
  const parsed = parseJsonWithRecovery<any>(responseText, { translations: [] });
  const rawTranslations = Array.isArray(parsed?.translations) ? parsed.translations : [];

  if (rawTranslations.length !== expectedPanelCount) {
    throw new Error(tc('翻译数量异常：当前 {{count}}，应为 {{expectedCount}}', {
      count: rawTranslations.length,
      expectedCount: expectedPanelCount,
    }));
  }

  const seenIndexes = new Set<number>();
  const normalized = rawTranslations.map((item: any) => {
    const index = Number(item?.index);
    if (!Number.isInteger(index)) {
      throw new Error(tc('translations.index 必须为整数'));
    }
    if (index < 0 || index >= expectedPanelCount) {
      throw new Error(tc('translations.index 超出范围（当前 {{index}}，要求 0-{{maxIndex}}）', {
        index,
        maxIndex: expectedPanelCount - 1,
      }));
    }
    if (seenIndexes.has(index)) {
      throw new Error(tc('translations.index 重复（index={{index}}）', { index }));
    }
    seenIndexes.add(index);

    const descriptionZh = String(item?.descriptionZh || '').trim();
    if (!descriptionZh) {
      throw new Error(tc('第 {{index}} 格翻译为空', { index: index + 1 }));
    }

    return { index, descriptionZh };
  });

  const ordered = [...normalized].sort((a, b) => a.index - b.index);
  const missingIndex = ordered.findIndex((item, idx) => item.index !== idx);
  if (missingIndex !== -1) {
    throw new Error(tc('translations 缺失 index={{index}}', { index: missingIndex }));
  }

  return ordered;
};


// ============================================
// 关键帧优化
// ============================================

/**
 * AI一次性优化起始帧和结束帧视觉描述（推荐使用）
 */
export const optimizeBothKeyframes = async (
  actionSummary: string,
  cameraMovement: string,
  sceneInfo: { location: string; time: string; atmosphere: string },
  characterInfo: string[],
  visualStyle: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  promptTemplates?: PromptTemplateConfig
): Promise<{ startPrompt: string; endPrompt: string }> => {
  console.log('🎨 optimizeBothKeyframes 调用 - 同时优化起始帧和结束帧 - 使用模型:', model);
  const startTime = Date.now();

  const styleDesc = getStylePromptCN(visualStyle);

  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.keyframe.optimizeBoth,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.optimizeBoth
  );
  const prompt = renderPromptTemplate(template, {
    sceneLocation: sceneInfo.location,
    sceneTime: sceneInfo.time,
    sceneAtmosphere: sceneInfo.atmosphere,
    actionSummary,
    cameraMovement,
    characters: characterInfo.length > 0 ? characterInfo.join('。') : '无特定角色',
    styleDesc,
  });

  try {
    const result = await retryOperation(() => chatCompletion(prompt, model, 0.7, 2048, 'json_object'));
    const duration = Date.now() - startTime;

    const parsed = parseJsonWithRecovery<any>(result, {});

    if (!parsed.startFrame || !parsed.endFrame) {
      throw new Error(tc('AI返回的JSON格式不正确'));
    }

    console.log('✅ AI同时优化起始帧和结束帧成功，耗时:', duration, 'ms');

    return {
      startPrompt: parsed.startFrame.trim(),
      endPrompt: parsed.endFrame.trim()
    };
  } catch (error: any) {
    console.error('❌ AI关键帧优化失败:', error);
    throw new Error(tc('AI关键帧优化失败: {{message}}', { message: error.message }));
  }
};

/**
 * AI优化单个关键帧视觉描述（兼容旧版，建议使用 optimizeBothKeyframes）
 */
export const optimizeKeyframePrompt = async (
  frameType: 'start' | 'end',
  actionSummary: string,
  cameraMovement: string,
  sceneInfo: { location: string; time: string; atmosphere: string },
  characterInfo: string[],
  visualStyle: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  promptTemplates?: PromptTemplateConfig
): Promise<string> => {
  console.log(`🎨 optimizeKeyframePrompt 调用 - ${frameType === 'start' ? '起始帧' : '结束帧'} - 使用模型:`, model);
  const startTime = Date.now();

  const frameLabel = frameType === 'start' ? '起始帧' : '结束帧';
  const localizedFrameLabel = frameType === 'start' ? tc('起始帧') : tc('结束帧');
  const frameFocus = frameType === 'start'
    ? '初始状态、起始姿态、预备动作、场景建立'
    : '最终状态、结束姿态、动作完成、情绪高潮';

  const styleDesc = getStylePromptCN(visualStyle);

  const frameSpecificRequirementsTemplate = frameType === 'start'
    ? `
- 建立清晰的初始场景和人物状态
- 为即将发生的动作预留视觉空间和动势
- 设定光影和色调基调
- 展现角色的起始表情、姿态和位置
- 根据镜头运动（{cameraMovement}）设置合适的初始构图
- 营造场景氛围，让观众明确故事的起点
`
    : `
- 展现动作完成后的最终状态和结果
- 体现镜头运动（{cameraMovement}）带来的视角和构图变化
- 展现角色的情绪变化、最终姿态和位置
- 可以有戏剧性的光影和色彩变化
- 达到视觉高潮或情绪释放点
- 为下一个镜头的衔接做准备
`;
  const frameSpecificRequirements = renderPromptTemplate(
    frameSpecificRequirementsTemplate,
    { cameraMovement }
  );
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.keyframe.optimizeSingle,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.optimizeSingle
  );
  const prompt = renderPromptTemplate(template, {
    frameLabel,
    frameFocus,
    frameSpecificRequirements,
    sceneLocation: sceneInfo.location,
    sceneTime: sceneInfo.time,
    sceneAtmosphere: sceneInfo.atmosphere,
    actionSummary,
    cameraMovement,
    characters: characterInfo.length > 0 ? characterInfo.join('。') : '无特定角色',
    styleDesc,
  });

  try {
    const result = await retryOperation(() => chatCompletion(prompt, model, 0.7, 1024));
    const duration = Date.now() - startTime;

    console.log(`✅ AI ${frameLabel}优化成功，耗时:`, duration, 'ms');

    return result.trim();
  } catch (error: any) {
    console.error(`❌ AI ${frameLabel}优化失败:`, error);
    throw new Error(tc('AI {{frameLabel}}优化失败: {{message}}', {
      frameLabel: localizedFrameLabel,
      message: error.message,
    }));
  }
};

// ============================================
// 动作生成
// ============================================

/**
 * AI生成叙事动作建议
 */
export const generateActionSuggestion = async (
  startFramePrompt: string,
  endFramePrompt: string,
  cameraMovement: string,
  userInstruction?: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  targetDurationSeconds: number = 8,
  promptTemplates?: PromptTemplateConfig
): Promise<string> => {
  console.log('🎬 generateActionSuggestion 调用 - 使用模型:', model);
  const startTime = Date.now();
  const normalizedDuration = Math.max(2, Math.min(20, Math.round(targetDurationSeconds * 10) / 10));
  const normalizedUserInstruction = userInstruction?.trim();
  const userInstructionBlock = normalizedUserInstruction
    ? `
## User Revision Requirement
${normalizedUserInstruction}

Please prioritize this requirement while still following all duration and single-shot constraints.
`
    : '';

  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.storyboard.actionSuggestion,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.storyboard.actionSuggestion
  );
  const prompt = renderPromptTemplate(template, {
    targetDuration: normalizedDuration,
    startFramePrompt,
    endFramePrompt,
    cameraMovement,
    userInstructionBlock,
  });

  try {
    const result = await retryOperation(() => chatCompletion(prompt, model, 0.8, 2048));
    const duration = Date.now() - startTime;

    console.log('✅ AI动作生成成功，耗时:', duration, 'ms');

    return result.trim();
  } catch (error: any) {
    console.error('❌ AI动作生成失败:', error);
    throw new Error(tc('AI动作生成失败: {{message}}', { message: error.message }));
  }
};

// ============================================
// 镜头拆分
// ============================================

/**
 * AI镜头拆分功能 - 将单个镜头拆分为多个细致的子镜头
 */
export const splitShotIntoSubShots = async (
  shot: any,
  sceneInfo: { location: string; time: string; atmosphere: string },
  characterNames: string[],
  visualStyle: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  promptTemplates?: PromptTemplateConfig,
  options?: { desiredSubShotCount?: number }
): Promise<SplitShotIntoSubShotsResult> => {
  console.log('✂️ splitShotIntoSubShots 调用 - 使用模型:', model);
  const startTime = Date.now();
  const desiredSubShotCount = Math.min(5, Math.max(2, Math.round(Number(options?.desiredSubShotCount) || 3)));

  const styleDesc = getStylePromptCN(visualStyle);

  const dialogueBlock = shot.dialogue && String(shot.dialogue).trim()
    ? `**对白：**
${String(shot.dialogue).trim()}`
    : '';
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.storyboard.shotSplit,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.storyboard.shotSplit
  );
  const basePrompt = renderPromptTemplate(template, {
    sceneLocation: sceneInfo.location,
    sceneTime: sceneInfo.time,
    sceneAtmosphere: sceneInfo.atmosphere,
    characters: characterNames.length > 0 ? characterNames.join('。') : '无特定角色',
    styleDesc,
    cameraMovement: shot.cameraMovement,
    actionSummary: shot.actionSummary,
    dialogueBlock,
    desiredSubShotCount,
  });
  const fixedSplitCountRules = `

## Fixed Shot Count Requirement
1. This request must return EXACTLY ${desiredSubShotCount} subShots.
2. The JSON array "subShots" must contain exactly ${desiredSubShotCount} items. No more, no fewer.
3. If the original action is simple, merge beats instead of padding extra shots.
4. If the original action is complex, compress beats while still staying within ${desiredSubShotCount} subShots.
`;
  const dialoguePreservationRules = shot.dialogue && String(shot.dialogue).trim()
    ? `

## Dialogue Preservation Rules
1. The original shot contains dialogue. Preserve every spoken line verbatim in the returned subShots.
2. Every subShot object MUST include a "dialogue" field. Use "" when that subShot has no spoken line.
3. At least one subShot must contain dialogue. Never drop the original line.
4. Prefer assigning dialogue to the speaker-focused or closest readable shot.
5. If the line spans multiple subShots, split it across their dialogue fields in speaking order.
`
    : '';
  const prompt = `${basePrompt}${fixedSplitCountRules}${dialoguePreservationRules}`;

  try {
    let finalPrompt = prompt;
    let duration = 0;
    let parsed: any = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const attemptPrompt =
        attempt === 0
          ? prompt
          : `${prompt}

## Retry Correction
上一轮返回的 subShots 数量不正确。请重新输出 JSON，并确保 subShots 严格等于 ${desiredSubShotCount} 项。`;
      finalPrompt = attemptPrompt;
      const result = await retryOperation(() => chatCompletion(attemptPrompt, model, 0.7, 4096, 'json_object'));
      duration = Date.now() - startTime;

      const candidate = parseJsonWithRecovery<any>(result, {});
      const splitResult = auditAndRepairSplitShotDialogue(
        Array.isArray(candidate?.subShots) ? (candidate.subShots as SplitSubShotResult[]) : [],
        shot.dialogue
      );
      candidate.subShots = splitResult.subShots;
      candidate.dialogueAudit = splitResult.dialogueAudit;
      parsed = candidate;

      if (Array.isArray(candidate?.subShots) && candidate.subShots.length === desiredSubShotCount) {
        break;
      }
    }

    if (Array.isArray(parsed?.subShots) && parsed.subShots.length !== desiredSubShotCount) {
      throw new Error(tc('AI返回了 {{count}} 个子镜头，未匹配指定的 {{expectedCount}} 个', {
        count: parsed.subShots.length,
        expectedCount: desiredSubShotCount,
      }));
    }

    if (!parsed.subShots || !Array.isArray(parsed.subShots) || parsed.subShots.length === 0) {
      throw new Error(tc('AI返回的JSON格式不正确或子镜头数组为空'));
    }

    // 验证每个子镜头
    for (const subShot of parsed.subShots) {
      if (!subShot.shotSize || !subShot.cameraMovement || !subShot.actionSummary || !subShot.visualFocus) {
        throw new Error(tc('子镜头缺少必需字段（shotSize、cameraMovement、actionSummary、visualFocus）'));
      }
      if (subShot.dialogue !== undefined && typeof subShot.dialogue !== 'string') {
        throw new Error('Invalid sub-shot dialogue type');
      }
      if (!subShot.keyframes || !Array.isArray(subShot.keyframes) || subShot.keyframes.length === 0) {
        throw new Error(tc('子镜头缺少关键帧数组（keyframes）'));
      }
      for (const kf of subShot.keyframes) {
        if (!kf.type || !kf.visualPrompt) {
          throw new Error(tc('关键帧缺少必需字段（type、visualPrompt）'));
        }
        if (kf.type !== 'start' && kf.type !== 'end') {
          throw new Error(tc('关键帧type必须是"start"或"end"'));
        }
      }
    }

    console.log(`✅ 镜头拆分成功，生成 ${parsed.subShots.length} 个子镜头，耗时:`, duration, 'ms');

    addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: `shot-split-${shot.id}-${Date.now()}`,
      resourceName: `镜头拆分 - ${shot.actionSummary.substring(0, 30)}...`,
      status: 'success',
      model: model,
      prompt: finalPrompt.substring(0, 200) + '...',
      duration: duration
    });

    return {
      subShots: parsed.subShots,
      dialogueAudit: parsed.dialogueAudit,
    };
  } catch (error: any) {
    console.error('❌ 镜头拆分失败:', error);

    addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: `shot-split-${shot.id}-${Date.now()}`,
      resourceName: `镜头拆分 - ${shot.actionSummary.substring(0, 30)}...`,
      status: 'failed',
      model: model,
      prompt: prompt.substring(0, 200) + '...',
      error: error.message,
      duration: Date.now() - startTime
    });

    throw new Error(tc('镜头拆分失败: {{message}}', { message: error.message }));
  }
};

// ============================================
// 关键帧增强
// ============================================

/**
 * AI增强关键帧提示词 - 添加详细的技术规格和视觉细节
 */
export const enhanceKeyframePrompt = async (
  basePrompt: string,
  visualStyle: string,
  cameraMovement: string,
  frameType: 'start' | 'end',
  model: string = DEFAULT_CHAT_MODEL_ID,
  promptTemplates?: PromptTemplateConfig,
  abortSignal?: AbortSignal
): Promise<string> => {
  console.log(`🎨 enhanceKeyframePrompt 调用 - ${frameType === 'start' ? '起始帧' : '结束帧'} - 使用模型:`, model);
  const startTime = Date.now();

  const styleDesc = getStylePromptCN(visualStyle);
  const frameLabel = frameType === 'start' ? '起始帧' : '结束帧';
  const frameFocus = frameType === 'start'
    ? '建立清晰起点：主体初始姿态、空间关系、光线基调，并为后续运动预留视觉空间。'
    : '呈现明确终点：动作结果、姿态与情绪变化，并与起始状态形成可推导的连续变化。';
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.keyframe.enhance,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.enhance
  );
  const prompt = renderPromptTemplate(template, {
    basePrompt,
    styleDesc,
    cameraMovement,
    frameLabel,
    frameFocus,
  });

  try {
    const result = await retryOperation(
      () => chatCompletion(prompt, model, 0.6, 1536, undefined, undefined, abortSignal),
      undefined, undefined, abortSignal,
    );
    const duration = Date.now() - startTime;

    console.log(`✅ AI ${frameLabel}增强成功，耗时:`, duration, 'ms');

    return result.trim();
  } catch (error: any) {
    abortSignal?.throwIfAborted();
    console.error(`❌ AI ${frameLabel}增强失败:`, error);
    console.warn('⚠️ 回退到基础提示词');
    return basePrompt;
  }
};

// ============================================
// 九宫格分镜预览
// ============================================

/**
 * 使用 Chat 模型将镜头动作拆分为网格分镜（4/6/9）
 */
const buildStoryboardGridPromptContext = (
  layout: ReturnType<typeof resolveStoryboardGridLayout>
) => {
  const gridLayout = `${layout.cols}x${layout.rows}`;
  const rowCount = layout.rows;
  const columnCount = layout.cols;
  const layoutInstruction = `exactly ${rowCount} rows x ${columnCount} columns`;
  const layoutExample = Array.from({ length: rowCount }, (_, rowIndex) => {
    const startPanel = rowIndex * columnCount + 1;
    const endPanel = startPanel + columnCount - 1;
    return `Row ${rowIndex + 1}: panels ${startPanel}-${endPanel}`;
  }).join('; ');

  const layoutSpecificConstraint = layout.panelCount === 6
    ? `CRITICAL: six-panel mode means exactly ${rowCount} rows and ${columnCount} columns for exactly 6 panels total. Never add extra rows, extra columns, blank extra boxes, missing panels, or merged panels.`
    : layout.panelCount === 4
      ? 'CRITICAL: four-panel mode means exactly TWO rows and TWO columns for exactly 4 panels total. Never switch to 5-panel, 6-panel, 7-panel, 8-panel, or 9-panel boards, and never use merged or unequal panels.'
      : 'CRITICAL: nine-panel mode means exactly THREE rows and THREE columns for exactly 9 panels total. Never return 7 panels or 8 panels, never omit panels, merge panels, or turn it into an irregular collage.';

  const layoutNegativePrompt = layout.panelCount === 6
    ? '7-panel grid, seven-panel grid, 8-panel grid, eight-panel grid, 9-panel grid, 3x3 grid, 2x2 grid, wrong row count, wrong column count, extra row, extra column, extra panel, blank extra panel, missing panel, merged panels, unequal panel sizes, masonry collage, oversized hero panel'
    : layout.panelCount === 4
      ? '5-panel grid, five-panel grid, 6-panel grid, six-panel grid, 7-panel grid, seven-panel grid, 8-panel grid, eight-panel grid, 9-panel grid, 3x3 grid, 2x3 grid, extra row, extra panel, merged panels, unequal panel sizes, masonry collage, oversized hero panel'
      : '7-panel grid, seven-panel grid, 8-panel grid, eight-panel grid, 2x3 grid, 6-panel grid, 2x2 grid, 4-panel grid, missing panel, blank panel, merged panels, unequal panel sizes, masonry collage, oversized hero panel';

  return {
    gridLayout,
    rowCount,
    columnCount,
    layoutInstruction,
    layoutExample,
    layoutSpecificConstraint,
    layoutNegativePrompt,
  };
};

export const generateNineGridPanels = async (
  actionSummary: string,
  cameraMovement: string,
  sceneInfo: { location: string; time: string; atmosphere: string },
  characterNames: string[],
  visualStyle: string,
  model?: string,
  panelCount: StoryboardGridPanelCount = 9,
  aspectRatio: AspectRatio = '16:9',
  promptTemplates?: PromptTemplateConfig,
  visualContext?: ShotVisualStyleContext,
  abortSignal?: AbortSignal
): Promise<NineGridPanel[]> => {
  const startTime = Date.now();
  const layout = resolveStoryboardGridLayout(panelCount, aspectRatio);
  const gridPromptContext = buildStoryboardGridPromptContext(layout);
  const {
    gridLayout,
    rowCount,
    columnCount,
    layoutInstruction,
    layoutExample,
    layoutSpecificConstraint,
  } = gridPromptContext;
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const splitSystemTemplate = withTemplateFallback(
    templates.nineGrid.splitSystem,
    withTemplateFallback(
      DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.splitSystem,
      NINE_GRID_SPLIT_PROMPT.system
    )
  );
  const splitUserTemplate = withTemplateFallback(
    templates.nineGrid.splitUser,
    withTemplateFallback(
      DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.splitUser,
      NINE_GRID_SPLIT_PROMPT.user
    )
  );
  console.log(`🎬 ${layout.label}分镜 - 开始AI拆分视角...`);
  const artDirectionBlock = buildArtDirectionBlock(visualContext?.artDirection);
  const assetPromptBlock = buildShotAssetPromptBlock(visualContext);

  const resolvedModel = model || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;
  const systemPrompt = renderPromptTemplate(
    splitSystemTemplate,
    {
      panelCount: layout.panelCount,
      gridLayout,
      rowCount,
      columnCount,
      layoutInstruction,
      layoutExample,
      layoutSpecificConstraint,
      artDirectionBlock,
      assetPromptBlock,
    }
  );
  const userPrompt = renderPromptTemplate(
    splitUserTemplate,
    {
      panelCount: layout.panelCount,
      lastIndex: layout.panelCount - 1,
      gridLayout,
      rowCount,
      columnCount,
      layoutInstruction,
      layoutExample,
      layoutSpecificConstraint,
      actionSummary,
      cameraMovement,
      location: sceneInfo.location,
      time: sceneInfo.time,
      atmosphere: sceneInfo.atmosphere,
      characters: characterNames.length > 0 ? characterNames.join('。') : '无特定角色',
      visualStyle,
      artDirectionBlock,
      assetPromptBlock,
    }
  );

  const fullPrompt = `${systemPrompt}\n\n${userPrompt}`;

  const parsePanels = (responseText: string): NineGridPanel[] =>
    parseAndValidateNineGridPanels(responseText, layout.panelCount);

  try {
    const requestPanels = (prompt: string, temperature: number) => retryOperation(
      () => chatCompletion(prompt, resolvedModel, temperature, 4096, 'json_object', undefined, abortSignal),
      undefined, undefined, abortSignal,
    );
    const responseText = await requestPanels(fullPrompt, 0.7);
    const duration = Date.now() - startTime;

    let panels: NineGridPanel[];
    try {
      panels = parsePanels(responseText);
    } catch (parseError: any) {
      if (inProductionBatch()) throw parseError;
      console.warn(`⚠️ ${layout.label}首次解析不符合规范，尝试自动纠偏重试:`, parseError.message);
      const repairPrompt = `${fullPrompt}

你上一次输出不符合要求（原因：${parseError.message}）。
请严格重新输出 JSON 对象，且必须满足：
1) "panels" 恰好 ${layout.panelCount} 个，且每项必须包含唯一 index（0-${layout.panelCount - 1}）
2) 每个 panel 必须包含非空的 shotSize、cameraAngle、description
3) description 使用英文单句，严格控制在 10-30 词
4) shotSize + cameraAngle 组合不得重复，且 shotSize 至少包含 ${layout.panelCount >= 6 ? 3 : 2} 种
5) 只输出 JSON，不要任何解释文字`;

      const repairedText = await requestPanels(repairPrompt, 0.4);
      panels = parsePanels(repairedText);
    }

    console.log(`✅ ${layout.label}分镜 - AI拆分完成，耗时: ${duration}ms`);
    return panels;
  } catch (error: any) {
    abortSignal?.throwIfAborted();
    console.error(`❌ ${layout.label}分镜 - AI拆分失败:`, error);
    throw new Error(tc('{{layoutLabel}}视角拆分失败: {{message}}', {
      layoutLabel: tc(layout.label),
      message: error.message,
    }));
  }
};

export interface NineGridRewriteContext {
  actionSummary: string;
  cameraMovement: string;
  visualStyle: string;
  sceneInfo?: {
    location?: string;
    time?: string;
    atmosphere?: string;
  };
}

/**
 * 将九宫格英文描述翻译为中文展示文案（不改写原英文描述）
 */
export const translateNineGridPanels = async (
  panels: NineGridPanel[],
  model?: string,
  promptTemplates?: PromptTemplateConfig
): Promise<Array<{ index: number; descriptionZh: string }>> => {
  if (!panels.length) return [];
  const expectedCount = panels.length;
  const resolvedModel = model || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;

  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.nineGrid.translatePrompt,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.translatePrompt
  );
  const prompt = renderPromptTemplate(template, {
    panelsJson: JSON.stringify(panels, null, 2),
    expectedCount,
    expectedCountMinusOne: expectedCount - 1,
  });

  try {
    const responseText = await retryOperation(() =>
      chatCompletion(prompt, resolvedModel, 0.3, 2048, 'json_object')
    );
    return parseNineGridTranslations(responseText, expectedCount);
  } catch (error: any) {
    throw new Error(tc('九宫格翻译失败: {{message}}', { message: error.message }));
  }
};

/**
 * 按用户指令批量改写九宫格分镜文案
 * 保持面板结构不变，输出仍为可用于生图的英文 description。
 */
export const reviseNineGridPanelsByInstruction = async (
  panels: NineGridPanel[],
  instruction: string,
  context: NineGridRewriteContext,
  model?: string,
  promptTemplates?: PromptTemplateConfig
): Promise<NineGridPanel[]> => {
  const expectedCount = panels.length;
  if (!expectedCount) return [];
  const normalizedInstruction = String(instruction || '').trim();
  if (!normalizedInstruction) {
    throw new Error(tc('改写要求不能为空'));
  }

  const resolvedModel = model || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;
  const sceneLocation = context.sceneInfo?.location || '未指定';
  const sceneTime = context.sceneInfo?.time || '未指定';
  const sceneAtmosphere = context.sceneInfo?.atmosphere || '未指定';

  const requiredShotSizeKinds = expectedCount >= 6 ? 3 : 2;
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const template = withTemplateFallback(
    templates.nineGrid.rewritePrompt,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.rewritePrompt
  );
  const basePrompt = renderPromptTemplate(template, {
    instruction: normalizedInstruction,
    actionSummary: context.actionSummary || '未指定',
    cameraMovement: context.cameraMovement || '未指定',
    sceneLocation,
    sceneTime,
    sceneAtmosphere,
    visualStyle: context.visualStyle || '未指定',
    panelsJson: JSON.stringify(panels, null, 2),
    expectedCount,
    expectedCountMinusOne: expectedCount - 1,
    requiredShotSizeKinds,
  });

  try {
    const responseText = await retryOperation(() =>
      chatCompletion(basePrompt, resolvedModel, 0.6, 4096, 'json_object')
    );

    try {
      return parseAndValidateNineGridPanels(responseText, expectedCount);
    } catch (parseError: any) {
      const repairPrompt = `${basePrompt}

你上一次输出不符合要求（原因：${parseError.message}）。
请严格重新输出 JSON，并保证所有规则完全满足。`;
      const repairedText = await retryOperation(() =>
        chatCompletion(repairPrompt, resolvedModel, 0.3, 4096, 'json_object')
      );
      return parseAndValidateNineGridPanels(repairedText, expectedCount);
    }
  } catch (error: any) {
    throw new Error(tc('九宫格改写失败: {{message}}', { message: error.message }));
  }
};

/**
 * 使用图像模型生成网格分镜图片（4/6/9）
 */
export const generateNineGridImage = async (
  panels: NineGridPanel[],
  referenceImages: string[] = [],
  visualStyle: string,
  aspectRatio: AspectRatio = '16:9',
  options?: {
    hasTurnaround?: boolean;
    panelCount?: StoryboardGridPanelCount;
    promptTemplates?: PromptTemplateConfig;
    visualContext?: ShotVisualStyleContext;
    referenceAnnotations?: string[];
    abortSignal?: AbortSignal;
    onAutoOptimizedPrompt?: (optimizedPrompt: string) => void | Promise<void>;
  }
): Promise<string> => {
  const startTime = Date.now();
  const layout = resolveStoryboardGridLayout(options?.panelCount || panels.length, aspectRatio);
  const gridPromptContext = buildStoryboardGridPromptContext(layout);
  const {
    gridLayout,
    rowCount,
    columnCount,
    layoutInstruction,
    layoutExample,
    layoutSpecificConstraint,
    layoutNegativePrompt,
  } = gridPromptContext;
  const templates = options?.promptTemplates || resolvePromptTemplateConfig();
  const imagePrefixTemplate = ensureNineGridPrefixStyleAnchors(withTemplateFallback(
    templates.nineGrid.imagePrefix,
    withTemplateFallback(
      DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.imagePrefix,
      NINE_GRID_IMAGE_PROMPT_TEMPLATE.prefix
    )
  ));
  const imagePanelTemplate = withTemplateFallback(
    templates.nineGrid.imagePanelTemplate,
    withTemplateFallback(
      DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.imagePanelTemplate,
      NINE_GRID_IMAGE_PROMPT_TEMPLATE.panelTemplate
    )
  );
  const imageSuffixTemplate = withTemplateFallback(
    templates.nineGrid.imageSuffix,
    withTemplateFallback(
      DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.imageSuffix,
      NINE_GRID_IMAGE_PROMPT_TEMPLATE.suffix
    )
  );
  const imageNoTextConstraintTemplate = withTemplateFallback(
    templates.nineGrid.imageNoTextConstraint,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.nineGrid.imageNoTextConstraint
  );
  console.log(`🎬 ${layout.label}分镜 - 开始生成网格图片...`);

  const stylePrompt = getStylePrompt(visualStyle);
  const styleNegativePrompt = getNegativePrompt(visualStyle);
  const artDirectionBlock = buildArtDirectionBlock(options?.visualContext?.artDirection);
  const assetPromptBlock = buildShotAssetPromptBlock(options?.visualContext);
  const combinedNegativePrompt = [layoutNegativePrompt, styleNegativePrompt]
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .join(', ');
  let layoutReferenceImage: string | undefined;

  try {
    layoutReferenceImage = await getStoryboardLayoutReferenceImage(layout.panelCount, aspectRatio);
  } catch (error) {
    console.warn(
      `[StoryboardGrid] Failed to load ${layout.panelCount}-panel layout reference for ${aspectRatio}:`,
      error
    );
  }

  if (panels.length !== layout.panelCount) {
    throw new Error(tc('网格图片生成前校验失败：panels 数量为 {{count}}，必须为 {{expectedCount}}', {
      count: panels.length,
      expectedCount: layout.panelCount,
    }));
  }

  const panelDescriptions = panels.map((panel, idx) =>
    renderPromptTemplate(
      imagePanelTemplate,
      {
        index: idx + 1,
        position: layout.positionLabels[idx] || `Panel-${idx + 1}`,
        shotSize: panel.shotSize,
        cameraAngle: panel.cameraAngle,
        description: panel.description,
      }
    )
  ).join('\n');

  const referenceProtocolBlock = layoutReferenceImage
    ? `Reference image protocol:
- One provided reference image is a blank ${gridLayout} storyboard layout template.
- Follow that template EXACTLY for panel count, row/column structure, panel borders, separator placement, and panel order.
- Use the template ONLY for grid geometry. Ignore its gray fill, simple outline, lighting, and lack of scene content.
- Fill every cell with a complete cinematic panel from the shot description; do not leave placeholder or empty cells.
- Any additional reference images are continuity anchors for scene, character, prop, costume, and environment details.`
    : '';

  const nineGridPrompt = `${referenceProtocolBlock ? `${referenceProtocolBlock}\n\n` : ''}${renderPromptTemplate(
    imagePrefixTemplate,
    {
      gridLayout,
      panelCount: layout.panelCount,
      rowCount,
      columnCount,
      layoutInstruction,
      layoutExample,
      layoutSpecificConstraint,
      visualStyle: stylePrompt,
      artDirectionBlock,
      assetPromptBlock,
    }
  )}
${panelDescriptions}

${renderPromptTemplate(
  imageSuffixTemplate,
    {
      gridLayout,
      panelCount: layout.panelCount,
      rowCount,
      columnCount,
      layoutInstruction,
      layoutExample,
      layoutSpecificConstraint,
      artDirectionBlock,
      assetPromptBlock,
    }
  )}

${imageNoTextConstraintTemplate}`;

  try {
    const imageUrl = await generateImage(
      nineGridPrompt,
      referenceImages,
      aspectRatio,
      false,
      !!options?.hasTurnaround,
      combinedNegativePrompt,
      {
        layoutReferenceImage,
        abortSignal: options?.abortSignal,
        referencePackType: 'storyboard',
        referenceAnnotations: options?.referenceAnnotations,
        onAutoOptimizedPrompt: options?.onAutoOptimizedPrompt
          ? ({ optimizedPrompt }) => options.onAutoOptimizedPrompt?.(optimizedPrompt)
          : undefined,
      }
    );
    const duration = Date.now() - startTime;

    console.log(`✅ ${layout.label}分镜 - 图片生成完成，耗时: ${duration}ms`);
    return imageUrl;
  } catch (error: any) {
    options?.abortSignal?.throwIfAborted();
    console.error(`❌ ${layout.label}分镜 - 图片生成失败:`, error);
    throw new Error(tc('{{layoutLabel}}图片生成失败: {{message}}', {
      layoutLabel: tc(layout.label),
      message: error.message,
    }));
  }
};
