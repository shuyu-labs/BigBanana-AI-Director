import { AiEditClip, AiEditFilter, AiEditTimeline, WorkspaceEpisode } from '../core/types';
import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import i18n from '../locales';
import { chatCompletion } from './ai/apiCore';
import { getActiveChatModel } from './modelRegistry';

export type AiEditOperation =
  | { type: 'delete_clip'; clipId?: string; clipIndex?: number }
  | { type: 'move_clip'; clipId?: string; clipIndex?: number; toIndex: number }
  | { type: 'trim_clip'; clipId?: string; clipIndex?: number; trimStart?: number; trimEnd?: number }
  | { type: 'split_clip'; clipId?: string; clipIndex?: number; at: number }
  | { type: 'duplicate_clip'; clipId?: string; clipIndex?: number; toIndex?: number }
  | { type: 'set_filter'; clipId?: string; clipIndex?: number; filter: AiEditFilter }
  | { type: 'select_clip'; clipId?: string; clipIndex?: number };

export interface AiEditSuggestion {
  summary: string;
  operations: AiEditOperation[];
  warnings?: string[];
}

const FALLBACK_CLIP_DURATION = 10;

const createClipId = (): string =>
  `aiclip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round1 = (value: number): number => Math.round(value * 10) / 10;

const AI_EDIT_FILTER_VALUES: AiEditFilter[] = ['none', 'cinematic', 'blackwhite', 'warm', 'cool', 'dramatic'];

const translateAiEdit = (key: string, options?: Record<string, unknown>): string =>
  String(i18n.t(`deliveryCenter:${key}`, options));

const getDefaultShotLabel = (index: number): string =>
  translateAiEdit('aiEdit.defaultShotLabel', { index });

export const getAiEditFilterOptions = (): Array<{ value: AiEditFilter; label: string }> => [
  { value: 'none', label: translateAiEdit('aiEdit.filters.none') },
  { value: 'cinematic', label: translateAiEdit('aiEdit.filters.cinematic') },
  { value: 'blackwhite', label: translateAiEdit('aiEdit.filters.blackwhite') },
  { value: 'warm', label: translateAiEdit('aiEdit.filters.warm') },
  { value: 'cool', label: translateAiEdit('aiEdit.filters.cool') },
  { value: 'dramatic', label: translateAiEdit('aiEdit.filters.dramatic') },
];

export const getAiEditFilterCss = (filter: AiEditFilter): string => {
  switch (filter) {
    case 'cinematic':
      return 'contrast(1.15) saturate(1.1) brightness(0.96)';
    case 'blackwhite':
      return 'grayscale(1) contrast(1.08)';
    case 'warm':
      return 'sepia(0.2) saturate(1.12) hue-rotate(-10deg)';
    case 'cool':
      return 'saturate(1.05) hue-rotate(18deg) brightness(1.02)';
    case 'dramatic':
      return 'contrast(1.24) saturate(1.18) brightness(0.9)';
    case 'none':
    default:
      return 'none';
  }
};

export const getAiEditClipDuration = (clip: AiEditClip): number => {
  const safeStart = clamp(clip.trimStart || 0, 0, clip.sourceDuration);
  const safeEnd = clamp(clip.trimEnd || clip.sourceDuration, safeStart, clip.sourceDuration);
  return round1(Math.max(0.1, safeEnd - safeStart));
};

export const getAiEditTimelineDuration = (timeline: AiEditTimeline | null | undefined): number => {
  if (!timeline?.clips?.length) return 0;
  return round1(timeline.clips.reduce((total, clip) => total + getAiEditClipDuration(clip), 0));
};

export const normalizeAiEditClip = (clip: AiEditClip): AiEditClip => {
  const sourceDuration = Math.max(0.1, Number.isFinite(clip.sourceDuration) ? clip.sourceDuration : FALLBACK_CLIP_DURATION);
  const trimStart = clamp(Number.isFinite(clip.trimStart) ? clip.trimStart : 0, 0, sourceDuration);
  const trimEnd = clamp(Number.isFinite(clip.trimEnd) ? clip.trimEnd : sourceDuration, trimStart, sourceDuration);
  const filter = AI_EDIT_FILTER_VALUES.includes(clip.filter as AiEditFilter) ? clip.filter : 'none';
  return {
    ...clip,
    sourceDuration,
    trimStart: round1(trimStart),
    trimEnd: round1(trimEnd),
    filter,
  };
};

export const normalizeAiEditTimeline = (timeline: AiEditTimeline | null | undefined): AiEditTimeline | null => {
  if (!timeline?.clips?.length) return null;
  return {
    version: 1,
    updatedAt: timeline.updatedAt || Date.now(),
    clips: timeline.clips.map(normalizeAiEditClip),
  };
};

export const buildDefaultAiEditTimeline = (project: WorkspaceEpisode): AiEditTimeline => {
  const clips = project.shots
    .filter((shot) => !!shot.interval?.videoUrl)
    .map((shot, index) => {
      const sourceDuration = Math.max(0.1, shot.interval?.duration || FALLBACK_CLIP_DURATION);
      const defaultLabel = getDefaultShotLabel(index + 1);
      return {
        id: createClipId(),
        shotId: shot.id,
        mediaUrl: shot.interval!.videoUrl!,
        label: defaultLabel,
        actionSummary: shot.actionSummary || defaultLabel,
        dialogue: shot.dialogue,
        sourceDuration,
        trimStart: 0,
        trimEnd: sourceDuration,
        filter: 'none' as AiEditFilter,
      };
    });

  return {
    version: 1,
    updatedAt: Date.now(),
    clips,
  };
};

export const getEffectiveAiEditTimeline = (project: WorkspaceEpisode): AiEditTimeline => {
  return normalizeAiEditTimeline(project.aiEditTimeline) || buildDefaultAiEditTimeline(project);
};

export const cloneAiEditTimeline = (timeline: AiEditTimeline): AiEditTimeline => JSON.parse(JSON.stringify(timeline));

const resolveClipIndex = (clips: AiEditClip[], ref: { clipId?: string; clipIndex?: number }): number => {
  if (ref.clipId) {
    const index = clips.findIndex((clip) => clip.id === ref.clipId);
    if (index >= 0) return index;
  }
  if (Number.isFinite(ref.clipIndex)) {
    const normalizedIndex = Math.round(Number(ref.clipIndex)) - 1;
    if (normalizedIndex >= 0 && normalizedIndex < clips.length) {
      return normalizedIndex;
    }
  }
  return -1;
};

const moveItem = <T,>(items: T[], fromIndex: number, toIndex: number): T[] => {
  const result = [...items];
  const [moved] = result.splice(fromIndex, 1);
  result.splice(clamp(toIndex, 0, result.length), 0, moved);
  return result;
};

export const applyAiEditOperations = (
  timeline: AiEditTimeline,
  operations: AiEditOperation[]
): { timeline: AiEditTimeline; selectedClipId?: string | null; warnings: string[] } => {
  let clips = [...timeline.clips.map(normalizeAiEditClip)];
  let selectedClipId: string | null | undefined;
  const warnings: string[] = [];

  for (const operation of operations || []) {
    if (!operation || typeof operation !== 'object' || typeof operation.type !== 'string') {
      warnings.push(translateAiEdit('aiEdit.warnings.invalidOperation'));
      continue;
    }

    const clipIndex = resolveClipIndex(clips, operation as { clipId?: string; clipIndex?: number });

    switch (operation.type) {
      case 'delete_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.deleteNoMatch'));
          continue;
        }
        clips = clips.filter((_, index) => index !== clipIndex);
        break;
      }
      case 'move_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.moveNoMatch'));
          continue;
        }
        const toIndex = clamp(Math.round((operation.toIndex || 1) - 1), 0, Math.max(0, clips.length - 1));
        clips = moveItem(clips, clipIndex, toIndex);
        break;
      }
      case 'trim_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.trimNoMatch'));
          continue;
        }
        const clip = clips[clipIndex];
        const nextTrimStart = operation.trimStart ?? clip.trimStart;
        const nextTrimEnd = operation.trimEnd ?? clip.trimEnd;
        clips[clipIndex] = normalizeAiEditClip({
          ...clip,
          trimStart: nextTrimStart,
          trimEnd: nextTrimEnd,
        });
        break;
      }
      case 'split_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.splitNoMatch'));
          continue;
        }
        const clip = clips[clipIndex];
        const visibleDuration = getAiEditClipDuration(clip);
        const splitVisibleAt = clamp(operation.at, 0.1, Math.max(0.1, visibleDuration - 0.1));
        const sourceSplitAt = round1(clip.trimStart + splitVisibleAt);
        if (sourceSplitAt <= clip.trimStart || sourceSplitAt >= clip.trimEnd) {
          warnings.push(translateAiEdit('aiEdit.warnings.invalidSplitPosition', { label: clip.label }));
          continue;
        }
        const leftClip = normalizeAiEditClip({
          ...clip,
          trimEnd: sourceSplitAt,
        });
        const rightClip = normalizeAiEditClip({
          ...clip,
          id: createClipId(),
          label: `${clip.label}${translateAiEdit('aiEdit.continuedSuffix')}`,
          trimStart: sourceSplitAt,
        });
        clips.splice(clipIndex, 1, leftClip, rightClip);
        break;
      }
      case 'duplicate_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.duplicateNoMatch'));
          continue;
        }
        const clip = clips[clipIndex];
        const duplicatedClip = {
          ...clip,
          id: createClipId(),
          label: `${clip.label}${translateAiEdit('aiEdit.duplicateSuffix')}`,
        };
        const insertIndex = operation.toIndex ? clamp(Math.round(operation.toIndex - 1), 0, clips.length) : clipIndex + 1;
        clips.splice(insertIndex, 0, duplicatedClip);
        break;
      }
      case 'set_filter': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.filterNoMatch'));
          continue;
        }
        clips[clipIndex] = normalizeAiEditClip({
          ...clips[clipIndex],
          filter: operation.filter,
        });
        break;
      }
      case 'select_clip': {
        if (clipIndex < 0) {
          warnings.push(translateAiEdit('aiEdit.warnings.selectNoMatch'));
          continue;
        }
        selectedClipId = clips[clipIndex].id;
        break;
      }
      default:
        warnings.push(translateAiEdit('aiEdit.warnings.unsupportedOperation', { type: (operation as AiEditOperation).type }));
        break;
    }
  }

  const normalizedTimeline: AiEditTimeline = {
    version: 1,
    updatedAt: Date.now(),
    clips: clips.map(normalizeAiEditClip),
  };

  return {
    timeline: normalizedTimeline,
    selectedClipId,
    warnings,
  };
};

const buildTimelinePrompt = (timeline: AiEditTimeline, userPrompt: string): string => {
  const clipDescriptions = timeline.clips.map((clip, index) => {
    const visibleDuration = getAiEditClipDuration(clip);
    return [
      `- clipIndex: ${index + 1}`,
      `  clipId: "${clip.id}"`,
      `  label: "${clip.label}"`,
      `  actionSummary: "${clip.actionSummary.replace(/"/g, '\\"')}"`,
      `  dialogue: "${String(clip.dialogue || '').replace(/"/g, '\\"')}"`,
      `  sourceDuration: ${clip.sourceDuration}`,
      `  currentTrimStart: ${clip.trimStart}`,
      `  currentTrimEnd: ${clip.trimEnd}`,
      `  visibleDuration: ${visibleDuration}`,
      `  filter: "${clip.filter}"`,
    ].join('\n');
  }).join('\n');

  return [
    translateAiEdit('aiEdit.prompt.systemRole'),
    translateAiEdit('aiEdit.prompt.onlyMetadata'),
    translateAiEdit('aiEdit.prompt.conservative'),
    translateAiEdit('aiEdit.prompt.outputFormat'),
    translateAiEdit('aiEdit.prompt.operationTypes'),
    translateAiEdit('aiEdit.prompt.clipIndexBase'),
    translateAiEdit('aiEdit.prompt.moveIndexBase'),
    translateAiEdit('aiEdit.prompt.trimAbsolute'),
    translateAiEdit('aiEdit.prompt.splitVisible'),
    translateAiEdit('aiEdit.prompt.filterOptions'),
    translateAiEdit('aiEdit.prompt.selectClip'),
    translateAiEdit('aiEdit.prompt.noOperations'),
    '',
    translateAiEdit('aiEdit.prompt.currentTimeline'),
    clipDescriptions || translateAiEdit('aiEdit.prompt.emptyTimeline'),
    '',
    translateAiEdit('aiEdit.prompt.userPrompt', { prompt: userPrompt }),
    '',
    translateAiEdit('aiEdit.prompt.exampleTitle'),
    '{',
    `  "summary": "${translateAiEdit('aiEdit.prompt.exampleSummary').replace(/"/g, '\\"')}",`,
    '  "operations": [',
    '    { "type": "move_clip", "clipIndex": 3, "toIndex": 2 },',
    '    { "type": "trim_clip", "clipIndex": 2, "trimStart": 1.5 }',
    '  ],',
    '  "warnings": []',
    '}',
  ].join('\n');
};

export const requestAiTimelineSuggestion = async (
  timeline: AiEditTimeline,
  userPrompt: string
): Promise<AiEditSuggestion> => {
  const activeModel = getActiveChatModel();
  const response = await chatCompletion(
    buildTimelinePrompt(timeline, userPrompt),
    activeModel?.id || DEFAULT_CHAT_MODEL_ID,
    0.2,
    4000,
    'json_object',
    300000
  );

  const parsed = JSON.parse(response || '{}') as Partial<AiEditSuggestion>;
  return {
    summary: typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : translateAiEdit('aiEdit.fallbackSummary'),
    operations: Array.isArray(parsed.operations) ? parsed.operations as AiEditOperation[] : [],
    warnings: Array.isArray(parsed.warnings)
      ? parsed.warnings.filter((item): item is string => typeof item === 'string' && !!item.trim())
      : [],
  };
};
