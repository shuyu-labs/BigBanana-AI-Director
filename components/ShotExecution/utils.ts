import {
  AspectRatio,
  Shot,
  WorkspaceEpisode,
  Keyframe,
  NineGridPanel,
  NineGridData,
  NineGridLayoutSnapshot,
  PromptTemplateConfig,
  ShotDialoguePlan,
  StoryboardGridPanelCount,
  ShotVisualStyleContext,
  Worldview,
} from '../../core/types';
import {
  VISUAL_STYLE_PROMPTS,
  getStoredStoryboardPositionLabel,
  resolveStoredStoryboardGridLayout,
} from './constants';
import { getCameraMovementCompositionGuide } from './cameraMovementGuides';
import { enhanceKeyframePrompt } from '../../services/aiService';
import {
  DEFAULT_PROMPT_TEMPLATE_CONFIG,
  renderPromptTemplate,
  resolvePromptTemplateConfig,
  withTemplateFallback,
} from '../../services/promptTemplateService';
import { findSceneByIdCompat } from '../../services/storyboardIdUtils';
import { fetchMediaWithCorsFallback } from '../../services/mediaFetchService';
import { buildWorldviewPromptBlock } from '../../services/worldviewService';
import {
  blobToDataUrl,
  normalizeImageBlobToImageBlob,
  normalizeImageDataUrl,
  normalizeRawImageToDataUrl,
} from '../../services/ai/imageDataUrlUtils';
import { ViduReferenceSubject } from '../../services/ai/video/types';
import {
  MAX_VIDU_VIDEO_INPUT_IMAGES,
  isBachReferenceVideoModelId,
  isGeminiOmniVideoModelId,
  isHappyWanVideoModelId,
  isMuseVideoModelId,
  isSophnetReferenceVideoModelId,
  isViduQ3VideoModelId,
  isViduQ4VideoModelId,
  prefersStoryboardGridForVideoModel,
  resolveMaxVideoInputImagesForModel,
  resolveVideoModelRouting,
  type VideoModelRouting,
} from '../../services/videoModelCapabilities';

const KEYFRAME_META_SPLITTER = '\n\n---PROMPT_META_START---';
const WHOLE_NINE_GRID_PROMPT_MARKER = '分镜全图 - ';
const MAX_MEDIA_HISTORY = 6;

export const normalizeMediaHistory = (history?: string[]): string[] =>
  (history || []).filter(Boolean);

export const pushMediaHistory = (history: string[] | undefined, value?: string): string[] => {
  if (!value) return normalizeMediaHistory(history);
  const next = [value, ...normalizeMediaHistory(history).filter(item => item !== value)];
  return next.slice(0, MAX_MEDIA_HISTORY);
};

export const finalizeMediaHistory = (history: string[]): string[] | undefined =>
  history.length > 0 ? history : undefined;

export const swapMediaHistory = (
  current: string | undefined,
  history: string[] | undefined,
  nextValue: string
): { nextCurrent: string; nextHistory: string[] } => {
  const cleaned = normalizeMediaHistory(history).filter(item => item !== nextValue);
  const nextHistory = current && current !== nextValue
    ? [current, ...cleaned.filter(item => item !== current)]
    : cleaned;
  return {
    nextCurrent: nextValue,
    nextHistory: nextHistory.slice(0, MAX_MEDIA_HISTORY),
  };
};

const isStoryboardGridPanelCount = (value?: number): value is StoryboardGridPanelCount =>
  value === 4 || value === 6 || value === 9;

export const getNineGridPanelCount = (
  nineGrid?: Pick<NineGridLayoutSnapshot, 'layout' | 'panels'>
): StoryboardGridPanelCount | undefined => {
  const layoutCount = nineGrid?.layout?.panelCount;
  if (isStoryboardGridPanelCount(layoutCount)) {
    return layoutCount;
  }

  const panelLength = nineGrid?.panels?.length;
  return isStoryboardGridPanelCount(panelLength) ? panelLength : undefined;
};

export const snapshotNineGridLayout = (
  nineGrid?: NineGridData | NineGridLayoutSnapshot
): NineGridLayoutSnapshot | undefined => {
  if (!nineGrid) return undefined;

  const imageUrlHistory = normalizeMediaHistory(nineGrid.imageUrlHistory);
  return {
    panels: [...(nineGrid.panels || [])],
    layout: nineGrid.layout ? { ...nineGrid.layout } : undefined,
    imageUrl: nineGrid.imageUrl,
    imageUrlHistory: finalizeMediaHistory(imageUrlHistory),
    prompt: nineGrid.prompt,
    status: nineGrid.status || 'pending',
  };
};

export const mergeNineGridLayoutVariant = (
  previousNineGrid: NineGridData | undefined,
  nextSnapshot: NineGridLayoutSnapshot
): NineGridData => {
  const layoutVariants: Partial<Record<StoryboardGridPanelCount, NineGridLayoutSnapshot>> = {
    ...(previousNineGrid?.layoutVariants || {}),
  };

  const previousSnapshot = snapshotNineGridLayout(previousNineGrid);
  const previousPanelCount = getNineGridPanelCount(previousSnapshot);
  if (previousSnapshot && previousPanelCount) {
    layoutVariants[previousPanelCount] = previousSnapshot;
  }

  const normalizedNextSnapshot = snapshotNineGridLayout(nextSnapshot) || nextSnapshot;
  const nextPanelCount = getNineGridPanelCount(normalizedNextSnapshot);
  if (nextPanelCount) {
    layoutVariants[nextPanelCount] = normalizedNextSnapshot;
  }

  return {
    ...normalizedNextSnapshot,
    layoutVariants,
  };
};

export const getNineGridLayoutVariant = (
  nineGrid: NineGridData | undefined,
  panelCount: StoryboardGridPanelCount
): NineGridLayoutSnapshot | undefined => {
  if (!nineGrid) return undefined;

  const currentPanelCount = getNineGridPanelCount(nineGrid);
  if (currentPanelCount === panelCount) {
    return snapshotNineGridLayout(nineGrid);
  }

  return snapshotNineGridLayout(nineGrid.layoutVariants?.[panelCount]);
};

export const activateNineGridLayoutVariant = (
  nineGrid: NineGridData | undefined,
  panelCount: StoryboardGridPanelCount
): NineGridData | undefined => {
  const targetSnapshot = getNineGridLayoutVariant(nineGrid, panelCount);
  if (!nineGrid || !targetSnapshot) return nineGrid;

  return mergeNineGridLayoutVariant(nineGrid, targetSnapshot);
};

/**
 * getRefImagesForShot 的返回类型
 * hasTurnaround 标记是否包含了角色九宫格造型图，
 * 用于在提示词中告知 AI 如何正确解读多视角参考。
 */
export interface RefImagesResult {
  images: string[];
  entries: ShotReferenceEntry[];
  hasTurnaround: boolean;
  selectedTurnaroundCount: number;
  droppedTurnaroundCount: number;
}

export type ShotReferenceEntryType = 'scene' | 'character' | 'prop' | 'turnaround';

export interface ShotReferenceEntry {
  image: string;
  type: ShotReferenceEntryType;
  label: string;
  detail?: string;
  isComposite?: boolean;
  includedLabels?: string[];
}

export interface PreparedKeyframeReferencePack {
  boundedReferenceImages: string[];
  continuityReferenceToUse?: string;
  requestedReferenceCount: number;
  effectiveReferenceCount: number;
  maxReferenceImages: number;
}

export interface PreparedShotReferencePack {
  boundedReferenceImages: string[];
  boundedEntries: ShotReferenceEntry[];
  referenceAnnotations: string[];
  continuityReferenceToUse?: string;
  continuityReferenceAnnotation?: string;
  originalRequestedReferenceCount: number;
  requestedReferenceCount: number;
  effectiveReferenceCount: number;
  maxReferenceImages: number;
  hasTurnaround: boolean;
  usedCharacterPanorama: boolean;
  stitchedCharacterCount: number;
  compositeGroups: {
    type: 'character' | 'prop' | 'turnaround';
    count: number;
  }[];
}

export interface PreparedViduVideoReferenceBundle {
  referenceImages: string[];
  referenceSubjects: ViduReferenceSubject[];
  referenceAnnotations: string[];
  startImageAnnotation?: string;
  endImageAnnotation?: string;
  referencePack: PreparedShotReferencePack;
}

const MAX_SHOT_REFERENCE_IMAGES = 5;
const MAX_VIDU_SUBJECTS = 7;
const MAX_VIDU_IMAGES_PER_SUBJECT = 3;
const MAX_CHARACTER_PANORAMA_OUTPUT_WIDTH = 3072;
const CHARACTER_PANORAMA_HORIZONTAL_PADDING = 56;
const CHARACTER_PANORAMA_VERTICAL_PADDING = 64;

type CompositeReferenceType = 'character' | 'prop' | 'turnaround';
export const MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES: ReadonlyArray<CompositeReferenceType> = [
  'character',
  'prop',
];

const dedupeImageRefs = (images: string[]): string[] => {
  const output: string[] = [];
  const seen = new Set<string>();
  images.forEach((img) => {
    const normalized = String(img || '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    output.push(normalized);
  });
  return output;
};

const normalizeVisualPrompt = (value?: string): string | undefined => {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  return normalized || undefined;
};

export const getShotVisualStyleContext = (
  shot: Shot,
  scriptData: WorkspaceEpisode['scriptData'],
  worldview?: Worldview
): ShotVisualStyleContext => {
  if (!scriptData) {
    return {};
  }

  const scene = findSceneByIdCompat(scriptData.scenes, shot.sceneId);
  const scenePrompt = normalizeVisualPrompt(scene?.visualPrompt);
  const worldviewAnchor = buildWorldviewPromptBlock(worldview, {
    mode: 'shot',
    sceneName: scene?.location,
    maxChars: 700,
  });

  const characterPrompts = (shot.characters || [])
    .map((charId) => {
      const character = scriptData.characters.find((item) => String(item.id) === String(charId));
      if (!character) return null;

      const variationId = shot.characterVariations?.[charId];
      const selectedVariation = variationId
        ? character.variations?.find((item) => item.id === variationId)
        : undefined;
      const resolvedPrompt = normalizeVisualPrompt(
        selectedVariation?.visualPrompt || character.visualPrompt
      );
      if (!resolvedPrompt) return null;

      return {
        name: selectedVariation?.name
          ? `${character.name} (${selectedVariation.name})`
          : character.name,
        prompt: resolvedPrompt,
      };
    })
    .filter((item): item is NonNullable<typeof item> => !!item);

  const propPrompts = (shot.props || [])
    .map((propId) => {
      const prop = scriptData.props.find((item) => String(item.id) === String(propId));
      if (!prop) return null;

      const resolvedPrompt = normalizeVisualPrompt(prop.visualPrompt || prop.description);
      if (!resolvedPrompt) return null;

      return {
        name: prop.name,
        prompt: resolvedPrompt,
      };
    })
    .filter((item): item is NonNullable<typeof item> => !!item);

  return {
    artDirection: scriptData.artDirection,
    worldviewAnchor: worldviewAnchor || undefined,
    scenePrompt,
    characterPrompts: characterPrompts.length > 0 ? characterPrompts : undefined,
    propPrompts: propPrompts.length > 0 ? propPrompts : undefined,
  };
};

const dedupeShotReferenceEntries = (entries: ShotReferenceEntry[]): ShotReferenceEntry[] => {
  const output: ShotReferenceEntry[] = [];
  const seen = new Set<string>();
  entries.forEach((entry) => {
    const normalized = String(entry.image || '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    output.push({ ...entry, image: normalized });
  });
  return output;
};

const dedupeSubjectImages = (images: string[]): string[] => {
  const output: string[] = [];
  const seen = new Set<string>();
  images.forEach((image) => {
    const normalized = String(image || '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    output.push(normalized);
  });
  return output;
};

const buildViduSubjectAnnotation = (
  subjectName: string,
  entries: ShotReferenceEntry[]
): string | undefined => {
  if (subjectName === 'scene') {
    const labels = entries.map((entry) => entry.label).filter(Boolean).join(', ');
    return labels
      ? `场景主体 ${labels}，用于锁定环境、空间关系、光线与氛围。`
      : '场景主体，用于锁定环境、空间关系、光线与氛围。';
  }

  if (subjectName === 'characters') {
    const labels = Array.from(new Set(entries.map((entry) => entry.label).filter(Boolean))).join(', ');
    return labels
      ? `角色主体 ${labels}，用于锁定人物身份、脸型、发型、服装、比例与多视角造型。`
      : '角色主体，用于锁定人物身份、脸型、发型、服装、比例与多视角造型。';
  }

  if (subjectName === 'props') {
    const labels = Array.from(new Set(entries.map((entry) => entry.label).filter(Boolean))).join(', ');
    return labels
      ? `道具主体 ${labels}，用于锁定道具造型、材质、颜色与关键细节。`
      : '道具主体，用于锁定道具造型、材质、颜色与关键细节。';
  }

  return undefined;
};

const buildViduReferenceSubjects = (
  entries: ShotReferenceEntry[],
  options?: {
    hasStartFrame?: boolean;
  }
): ViduReferenceSubject[] => {
  const groups = [
    {
      name: 'scene',
      entries: dedupeShotReferenceEntries(entries.filter((entry) => entry.type === 'scene')),
    },
    {
      name: 'characters',
      entries: dedupeShotReferenceEntries(
        entries.filter((entry) => entry.type === 'character' || entry.type === 'turnaround')
      ),
    },
    {
      name: 'props',
      entries: dedupeShotReferenceEntries(entries.filter((entry) => entry.type === 'prop')),
    },
  ].filter((group) => group.entries.length > 0);

  let remainingImageBudget = Math.max(
    0,
    MAX_VIDU_VIDEO_INPUT_IMAGES - (options?.hasStartFrame ? 1 : 0)
  );
  const subjects: ViduReferenceSubject[] = [];

  groups.forEach((group, index) => {
    if (subjects.length >= MAX_VIDU_SUBJECTS || remainingImageBudget <= 0) {
      return;
    }

    const remainingNonEmptyGroups = groups
      .slice(index + 1)
      .filter((item) => item.entries.length > 0).length;
    const maxImagesForSubject = Math.max(
      0,
      Math.min(
        MAX_VIDU_IMAGES_PER_SUBJECT,
        group.entries.length,
        remainingImageBudget - remainingNonEmptyGroups
      )
    );

    if (maxImagesForSubject <= 0) {
      return;
    }

    const images = dedupeSubjectImages(group.entries.map((entry) => entry.image)).slice(
      0,
      maxImagesForSubject
    );

    if (images.length === 0) {
      return;
    }

    subjects.push({
      name: group.name,
      images,
      annotation: buildViduSubjectAnnotation(group.name, group.entries),
    });
    remainingImageBudget -= images.length;
  });

  return subjects.slice(0, MAX_VIDU_SUBJECTS);
};

const compactReferenceDetail = (value?: string, maxChars: number = 96): string | undefined => {
  const normalized = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return undefined;
  return normalized.length > maxChars ? `${normalized.slice(0, maxChars - 3)}...` : normalized;
};

const describeShotReferenceEntry = (entry: ShotReferenceEntry): string => {
  const detail = compactReferenceDetail(entry.detail);

  if (entry.isComposite) {
    const names = (entry.includedLabels || [])
      .map((label) => String(label || '').trim())
      .filter(Boolean);
    const subject = names.length > 0 ? names.join(', ') : entry.label;

    if (entry.type === 'character') {
      return detail
        ? `Multi-character panoramic identity reference containing ${subject}. Left-to-right identity order: ${subject}. Keep each named character separate and preserve the correct face, hair, body proportions, outfit, and signature details for the matching person. Notes: ${detail}`
        : `Multi-character panoramic identity reference containing ${subject}. Left-to-right identity order: ${subject}. Keep each named character separate and preserve the correct face, hair, body proportions, outfit, and signature details for the matching person.`;
    }

    if (entry.type === 'prop') {
      return detail
        ? `Panoramic prop reference containing ${subject}. Left-to-right object order: ${subject}. Keep each named prop or item separate and preserve the correct shape, material, color, and recognisable details for the matching object. Notes: ${detail}`
        : `Panoramic prop reference containing ${subject}. Left-to-right object order: ${subject}. Keep each named prop or item separate and preserve the correct shape, material, color, and recognisable details for the matching object.`;
    }

    if (entry.type === 'turnaround') {
      return detail
        ? `Combined turnaround reference pack containing ${subject}. Left-to-right sheet order: ${subject}. Use the correct sub-sheet for each named character and preserve the right face, silhouette, clothing, and proportions without mixing identities. Notes: ${detail}`
        : `Combined turnaround reference pack containing ${subject}. Left-to-right sheet order: ${subject}. Use the correct sub-sheet for each named character and preserve the right face, silhouette, clothing, and proportions without mixing identities.`;
    }
  }

  if (entry.type === 'scene') {
    return detail
      ? `Scene "${entry.label}" environment reference. Preserve layout, lighting logic, and atmosphere. Notes: ${detail}`
      : `Scene "${entry.label}" environment reference. Preserve layout, lighting logic, and atmosphere.`;
  }

  if (entry.type === 'character') {
    return detail
      ? `Character "${entry.label}" identity reference. Keep this specific character separate from other people in the shot. Preserve face, hairstyle, body proportions, outfit, and signature details. Selected look: ${detail}`
      : `Character "${entry.label}" identity reference. Keep this specific character separate from other people in the shot. Preserve face, hairstyle, body proportions, outfit, and signature details.`;
  }

  if (entry.type === 'turnaround') {
    return `Character "${entry.label}" turnaround sheet. Use the panel closest to the requested angle and keep this character's identity separate from other characters.`;
  }

  return detail
    ? `Prop "${entry.label}" reference. Preserve shape, material, color, and recognisable details. Notes: ${detail}`
    : `Prop "${entry.label}" reference. Preserve shape, material, color, and recognisable details.`;
};

const describeShotReferenceEntryForViduPrompt = (entry: ShotReferenceEntry): string => {
  const detail = compactReferenceDetail(entry.detail, 72);
  const includedLabels = (entry.includedLabels || [])
    .map((label) => String(label || '').trim())
    .filter(Boolean)
    .join('、');

  if (entry.type === 'scene') {
    return detail
      ? `场景参考图：${entry.label}（${detail}），用于锁定环境、空间关系、光线与氛围。`
      : `场景参考图：${entry.label}，用于锁定环境、空间关系、光线与氛围。`;
  }

  if (entry.type === 'character') {
    if (entry.isComposite) {
      const subject = includedLabels || entry.label;
      return `角色参考合并图：包含 ${subject}，请按从左到右区分角色，保持各自脸型、发型、服装和体态，不要混脸混装。`;
    }
    return detail
      ? `角色参考图：${entry.label}（${detail}），用于锁定人物身份、脸型、发型、服装和体态。`
      : `角色参考图：${entry.label}，用于锁定人物身份、脸型、发型、服装和体态。`;
  }

  if (entry.type === 'turnaround') {
    if (entry.isComposite) {
      const subject = includedLabels || entry.label;
      return `角色九宫格合并图：包含 ${subject}，请按从左到右使用对应角色的分表，保持正确造型与比例。`;
    }
    return `角色九宫格参考图：${entry.label}，用于补充多视角造型、服装和比例信息。`;
  }

  if (entry.isComposite) {
    const subject = includedLabels || entry.label;
    return `道具参考合并图：包含 ${subject}，请按从左到右区分道具，保持各自造型、材质、颜色与关键细节，不要混成一个物件。`;
  }

  return detail
    ? `道具参考图：${entry.label}（${detail}），用于锁定道具造型、材质、颜色和关键细节。`
    : `道具参考图：${entry.label}，用于锁定道具造型、材质、颜色和关键细节。`;
};

export const prepareKeyframeReferencePack = (
  referenceImages: string[],
  continuityReferenceImage?: string,
  maxReferenceImages: number = MAX_SHOT_REFERENCE_IMAGES
): PreparedKeyframeReferencePack => {
  const uniqueReferences = dedupeImageRefs(referenceImages);
  const normalizedContinuity = String(continuityReferenceImage || '').trim();
  const hasContinuity = !!normalizedContinuity;
  const baseWithoutContinuity = hasContinuity
    ? uniqueReferences.filter((img) => img !== normalizedContinuity)
    : uniqueReferences;
  const boundedReferenceImages = hasContinuity
    ? baseWithoutContinuity.slice(0, Math.max(0, maxReferenceImages - 1))
    : baseWithoutContinuity.slice(0, maxReferenceImages);
  const continuityReferenceToUse = hasContinuity ? normalizedContinuity : undefined;
  const requestedReferenceCount =
    uniqueReferences.length +
    (hasContinuity && !uniqueReferences.includes(normalizedContinuity) ? 1 : 0);
  const effectiveReferenceCount = boundedReferenceImages.length + (hasContinuity ? 1 : 0);

  return {
    boundedReferenceImages,
    continuityReferenceToUse,
    requestedReferenceCount,
    effectiveReferenceCount,
    maxReferenceImages,
  };
};

export const getReferenceAnnotationsForImages = (
  images: string[],
  entries: ShotReferenceEntry[]
): string[] => {
  const annotationMap = new Map(
    entries.map((entry) => [String(entry.image || '').trim(), describeShotReferenceEntry(entry)])
  );

  return dedupeImageRefs(images).map((image) => {
    const normalized = String(image || '').trim();
    return (
      annotationMap.get(normalized) ||
      'Shot continuity reference. Preserve the referenced visual identity and environment details.'
    );
  });
};

export const buildContinuityReferenceAnnotation = (): string =>
  'Same-shot continuity reference from the existing start frame. Preserve identity, costume, lighting, and spatial layout continuity while only changing action or composition as requested.';

const materializeReferenceImageToDataUrl = async (input: string): Promise<string> => {
  const normalized = String(input || '').trim();
  if (!normalized) {
    throw new Error('Reference image is empty.');
  }

  if (normalized.startsWith('data:')) {
    return normalizeImageDataUrl(normalized, {
      sourceHint: normalized,
      dataUrlSubject: 'Shot reference image data URL',
    });
  }

  if (
    normalized.startsWith('http://') ||
    normalized.startsWith('https://') ||
    normalized.startsWith('blob:') ||
    normalized.startsWith('/')
  ) {
    const response = await fetchMediaWithCorsFallback(normalized);
    if (!response.ok) {
      throw new Error(`Failed to load shot reference image: HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const normalizedBlob = await normalizeImageBlobToImageBlob(blob, {
      sourceHint: normalized,
      blobSubject: 'Shot reference image blob',
      dataUrlSubject: 'Shot reference image data URL',
    });
    return blobToDataUrl(normalizedBlob, 'Failed to convert shot reference image to data URL.');
  }

  return normalizeRawImageToDataUrl(normalized, {
    sourceHint: normalized,
    dataUrlSubject: 'Shot reference image data URL',
  });
};

const loadReferenceImageElement = async (reference: string): Promise<HTMLImageElement> => {
  const dataUrl = await materializeReferenceImageToDataUrl(reference);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode shot reference image.'));
    img.src = dataUrl;
  });
};

const replaceEntriesOfTypeWithComposite = (
  entries: ShotReferenceEntry[],
  type: CompositeReferenceType,
  panoramaEntry: ShotReferenceEntry
): ShotReferenceEntry[] => {
  let inserted = false;
  const next: ShotReferenceEntry[] = [];

  entries.forEach((entry) => {
    if (entry.type !== type) {
      next.push(entry);
      return;
    }

    if (!inserted) {
      next.push(panoramaEntry);
      inserted = true;
    }
  });

  return next;
};

const createCompositeReferenceEntry = async (
  entries: ShotReferenceEntry[],
  type: CompositeReferenceType
): Promise<ShotReferenceEntry> => {
  if (entries.length < 2) {
    throw new Error('At least two references are required to build a panorama.');
  }

  const loadedEntries = await Promise.all(
    entries.map(async (entry) => ({
      entry,
      image: await loadReferenceImageElement(entry.image),
    }))
  );

  const itemCount = loadedEntries.length;
  const averageAspectRatio =
    loadedEntries.reduce((sum, { image }) => sum + image.width / Math.max(1, image.height), 0) /
    Math.max(1, itemCount);
  const gap = type === 'character'
    ? itemCount <= 3 ? 40 : itemCount <= 5 ? 30 : 24
    : itemCount <= 4 ? 28 : 22;
  const idealCellWidth =
    type === 'character'
      ? itemCount <= 3 ? 620 : itemCount <= 5 ? 520 : 420
      : type === 'prop'
        ? itemCount <= 4 ? 460 : 360
        : itemCount <= 3 ? 700 : 520;
  const availableWidth =
    MAX_CHARACTER_PANORAMA_OUTPUT_WIDTH -
    CHARACTER_PANORAMA_HORIZONTAL_PADDING * 2 -
    gap * Math.max(0, itemCount - 1);
  const cellWidth = Math.max(
    240,
    Math.min(idealCellWidth, Math.floor(availableWidth / Math.max(1, itemCount)))
  );
  const characterCellHeightRatio = Math.max(
    0.82,
    Math.min(1.7, (1 / Math.max(0.01, averageAspectRatio)) * 1.05)
  );
  const characterUseBottomAlignment = characterCellHeightRatio >= 1.3;
  const cellHeight = Math.round(
    type === 'character'
      ? cellWidth * characterCellHeightRatio
      : type === 'prop'
        ? cellWidth * 1.08
        : cellWidth * 0.9
  );
  const canvasWidth =
    CHARACTER_PANORAMA_HORIZONTAL_PADDING * 2 +
    cellWidth * itemCount +
    gap * Math.max(0, itemCount - 1);
  const canvasHeight = CHARACTER_PANORAMA_VERTICAL_PADDING * 2 + cellHeight;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create canvas context for composite reference.');
  }

  const background = ctx.createLinearGradient(0, 0, 0, canvasHeight);
  if (type === 'prop') {
    background.addColorStop(0, '#eef3f7');
    background.addColorStop(0.55, '#f7fafc');
    background.addColorStop(1, '#ffffff');
  } else if (type === 'turnaround') {
    background.addColorStop(0, '#f1efe9');
    background.addColorStop(0.55, '#f8f6f1');
    background.addColorStop(1, '#ffffff');
  } else {
    background.addColorStop(0, '#f7f3eb');
    background.addColorStop(0.55, '#fbfaf6');
    background.addColorStop(1, '#ffffff');
  }
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  loadedEntries.forEach(({ image }, index) => {
    const slotX = CHARACTER_PANORAMA_HORIZONTAL_PADDING + index * (cellWidth + gap);
    const slotY = CHARACTER_PANORAMA_VERTICAL_PADDING;
    const scale = Math.min(cellWidth / image.width, cellHeight / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const drawX = slotX + (cellWidth - drawWidth) / 2;
    const drawY =
      type === 'character'
        ? characterUseBottomAlignment
          ? slotY + cellHeight - drawHeight
          : slotY + (cellHeight - drawHeight) / 2
        : slotY + (cellHeight - drawHeight) / 2;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
    ctx.beginPath();
    ctx.ellipse(
      slotX + cellWidth / 2,
      type === 'character'
        ? drawY + drawHeight - (characterUseBottomAlignment ? 10 : 6)
        : slotY + cellHeight - 6,
      Math.max(24, Math.min(cellWidth * 0.28, drawWidth * 0.34)),
      type === 'turnaround' ? 10 : 12,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
  });

  const names = entries
    .map((entry) => String(entry.label || '').trim())
    .filter(Boolean);
  const previewLabel =
    names.length <= 3 ? names.join(' / ') : `${names[0]} + ${names.length - 1} others`;
  const detailLines = entries
    .map((entry) => {
      const normalizedDetail = compactReferenceDetail(entry.detail, 48);
      return normalizedDetail ? `${entry.label}: ${normalizedDetail}` : entry.label;
    })
    .filter(Boolean)
    .join('; ');
  const detailPrefix =
    type === 'character'
      ? 'panoramic multi-character reference sheet containing'
      : type === 'prop'
        ? 'panoramic multi-prop reference sheet containing'
        : 'combined turnaround reference pack containing';

  return {
    image: canvas.toDataURL('image/jpeg', 0.92),
    type,
    label: previewLabel,
    detail: compactReferenceDetail(
      `${detailPrefix} ${detailLines}`,
      220
    ),
    isComposite: true,
    includedLabels: names,
  };
};

export const prepareShotReferencePackForGeneration = async (
  entries: ShotReferenceEntry[],
  options?: {
    continuityReferenceImage?: string;
    maxReferenceImages?: number;
    reservedReferenceSlots?: number;
    alwaysCompositeTypes?: ReadonlyArray<CompositeReferenceType>;
    preserveIndividualReferences?: boolean;
  }
): Promise<PreparedShotReferencePack> => {
  const totalMaxReferenceImages = Math.max(1, options?.maxReferenceImages ?? MAX_SHOT_REFERENCE_IMAGES);
  const reservedReferenceSlots = Math.max(
    0,
    Math.min(totalMaxReferenceImages, options?.reservedReferenceSlots ?? 0)
  );
  const dynamicReferenceLimit = Math.max(0, totalMaxReferenceImages - reservedReferenceSlots);
  const normalizedContinuityReference = String(options?.continuityReferenceImage || '').trim();
  const dedupedEntries = dedupeShotReferenceEntries(entries);
  const hasExternalContinuity =
    !!normalizedContinuityReference &&
    !dedupedEntries.some((entry) => entry.image === normalizedContinuityReference);
  const originalRequestedReferenceCount =
    dedupedEntries.length + (hasExternalContinuity ? 1 : 0) + reservedReferenceSlots;
  const alwaysCompositeTypes = new Set(options?.alwaysCompositeTypes || []);

  let optimizedEntries = dedupedEntries;
  let usedCharacterPanorama = false;
  let stitchedCharacterCount = 0;
  const compositeGroups: PreparedShotReferencePack['compositeGroups'] = [];

  for (const compositeType of ['character', 'prop', 'turnaround'] as const) {
    const currentRequestedCount =
      optimizedEntries.length + (hasExternalContinuity ? 1 : 0) + reservedReferenceSlots;
    const sameTypeEntries = optimizedEntries.filter((entry) => entry.type === compositeType);
    const shouldComposite =
      !options?.preserveIndividualReferences &&
      sameTypeEntries.length > 1 &&
      (
        currentRequestedCount > totalMaxReferenceImages ||
        alwaysCompositeTypes.has(compositeType)
      );
    if (!shouldComposite) {
      continue;
    }

    try {
      const panoramaEntry = await createCompositeReferenceEntry(sameTypeEntries, compositeType);
      optimizedEntries = replaceEntriesOfTypeWithComposite(
        optimizedEntries,
        compositeType,
        panoramaEntry
      );
      compositeGroups.push({ type: compositeType, count: sameTypeEntries.length });
      if (compositeType === 'character') {
        usedCharacterPanorama = true;
        stitchedCharacterCount = sameTypeEntries.length;
      }
    } catch (error) {
      console.warn(
        `[ShotReference] Failed to build ${compositeType} composite reference, fallback to individual references.`,
        error
      );
    }
  }

  const keyframePack = prepareKeyframeReferencePack(
    optimizedEntries.map((entry) => entry.image),
    normalizedContinuityReference || undefined,
    dynamicReferenceLimit
  );
  const optimizedEntryMap = new Map(
    optimizedEntries.map((entry) => [entry.image, entry] as const)
  );
  const boundedEntries = keyframePack.boundedReferenceImages
    .map((image) => optimizedEntryMap.get(image))
    .filter((entry): entry is ShotReferenceEntry => Boolean(entry));

  return {
    boundedReferenceImages: keyframePack.boundedReferenceImages,
    boundedEntries,
    referenceAnnotations: getReferenceAnnotationsForImages(
      keyframePack.boundedReferenceImages,
      boundedEntries
    ),
    continuityReferenceToUse: keyframePack.continuityReferenceToUse,
    continuityReferenceAnnotation: keyframePack.continuityReferenceToUse
      ? buildContinuityReferenceAnnotation()
      : undefined,
    originalRequestedReferenceCount,
    requestedReferenceCount: keyframePack.requestedReferenceCount + reservedReferenceSlots,
    effectiveReferenceCount: keyframePack.effectiveReferenceCount + reservedReferenceSlots,
    maxReferenceImages: totalMaxReferenceImages,
    hasTurnaround: boundedEntries.some((entry) => entry.type === 'turnaround'),
    usedCharacterPanorama,
    stitchedCharacterCount,
    compositeGroups,
  };
};

export const describePreparedShotReferencePack = (
  pack: PreparedShotReferencePack
): string | null => {
  if (pack.compositeGroups.length === 0) {
    if (pack.requestedReferenceCount > pack.maxReferenceImages) {
      return `参考图数量 ${pack.requestedReferenceCount} 超过模型上限，已自动限制为 ${pack.effectiveReferenceCount} 张。`;
    }
    return null;
  }

  const typeLabelMap: Record<CompositeReferenceType, string> = {
    character: '角色图',
    prop: '道具图',
    turnaround: '角色九宫格图',
  };
  const summary = pack.compositeGroups
    .map((group) => `${typeLabelMap[group.type]} ${group.count} 张已合并为 1 张全景参考图`)
    .join('，');
  const trimNote =
    pack.requestedReferenceCount > pack.maxReferenceImages
      ? `，并已进一步限制为 ${pack.effectiveReferenceCount} 张`
      : '';
  return `${summary}${trimNote}。`;
};

export const prepareViduVideoReferenceBundle = async (
  shot: Shot,
  scriptData: WorkspaceEpisode['scriptData'],
  options?: {
    hasStartFrame?: boolean;
    hasEndFrame?: boolean;
    isNineGridMode?: boolean;
    videoModel?: string;
  }
): Promise<PreparedViduVideoReferenceBundle> => {
  const isReferenceArrayModel =
    isGeminiOmniVideoModelId(options?.videoModel) ||
    isMuseVideoModelId(options?.videoModel);
  const maxReferenceImages = resolveMaxVideoInputImagesForModel(options?.videoModel || '');
  const preserveIndividualReferences =
    isBachReferenceVideoModelId(options?.videoModel) ||
    isReferenceArrayModel ||
    isSophnetReferenceVideoModelId(options?.videoModel) ||
    String(options?.videoModel || '').trim().toLowerCase() === 'bigbanana-2.5' ||
    isViduQ3VideoModelId(options?.videoModel) ||
    isViduQ4VideoModelId(options?.videoModel);
  const reservedReferenceSlots =
    (options?.hasStartFrame ? 1 : 0) + (!isReferenceArrayModel && options?.hasEndFrame ? 1 : 0);
  const refResult = getRefImagesForShot(shot, scriptData);
  const referenceEntries = refResult.entries;
  const referencePack = await prepareShotReferencePackForGeneration(referenceEntries, {
    maxReferenceImages,
    reservedReferenceSlots,
    alwaysCompositeTypes: preserveIndividualReferences
      ? undefined
      : MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
    preserveIndividualReferences,
  });

  return {
    referenceImages: referencePack.boundedReferenceImages,
    referenceSubjects: buildViduReferenceSubjects(referenceEntries, {
      hasStartFrame: options?.hasStartFrame,
    }),
    referenceAnnotations: referencePack.boundedEntries.map((entry) =>
      describeShotReferenceEntryForViduPrompt(entry)
    ),
    startImageAnnotation: options?.hasStartFrame
      ? isHappyWanVideoModelId(options?.videoModel)
        ? '开场画面参考图，用于参考起始构图、主体状态和光线。'
        : options?.isNineGridMode
        ? '首帧九宫格分镜图，用于锁定镜头起始构图、主体位置、分镜顺序和动作节奏。'
        : '首帧关键帧图，用于锁定镜头起始构图、主体状态、光线和空间位置。'
      : undefined,
    endImageAnnotation: !isReferenceArrayModel && options?.hasEndFrame
      ? '尾帧关键帧图，用于锁定镜头结尾构图、动作落点和主体最终状态。'
      : undefined,
    referencePack,
  };
};

export type {
  VideoModelFamily,
  VideoModelRouting,
} from '../../services/videoModelCapabilities';
export {
  prefersStoryboardGridForVideoModel,
  resolveMaxVideoInputImagesForModel,
  resolveVideoModelRouting,
  supportsReferenceImageVideoInputs,
} from '../../services/videoModelCapabilities';

export interface VideoPromptContext {
  hasStartFrame?: boolean;
  hasEndFrame?: boolean;
  dialogue?: string;
  dialoguePlan?: ShotDialoguePlan;
}

export const routeVideoFrameInputs = (
  videoModel: string,
  startImage?: string,
  endImage?: string,
  videoInputMode: 'keyframes' | 'storyboard-grid' = 'keyframes'
): {
  startImage?: string;
  endImage?: string;
  routing: VideoModelRouting;
  ignoredEndFrame: boolean;
} => {
  const routing = resolveVideoModelRouting(videoModel);
  const routedStartImage = startImage;
  const shouldIgnoreEndFrame =
    !!endImage && (
      !routing.supportsEndFrame ||
      videoInputMode === 'storyboard-grid'
    );
  const routedEndImage = shouldIgnoreEndFrame ? undefined : endImage;

  return {
    startImage: routedStartImage,
    endImage: routedEndImage,
    routing,
    ignoredEndFrame: shouldIgnoreEndFrame,
  };
};

/**
 * 获取镜头的参考图片
 * 角色只使用当前 referenceImage；如果当前角色图本身就是九宫格，
 * 则保留 turnaround 类型标记，供提示词正确解读多视角参考。
 */
export const getRefImagesForShot = (shot: Shot, scriptData: WorkspaceEpisode['scriptData']): RefImagesResult => {
  const primaryEntries: ShotReferenceEntry[] = [];

  if (!scriptData) {
    return {
      images: [],
      entries: [],
      hasTurnaround: false,
      selectedTurnaroundCount: 0,
      droppedTurnaroundCount: 0,
    };
  }

  // 1. 场景参考图（环境/氛围） - 优先级最高
  const scene = findSceneByIdCompat(scriptData.scenes, shot.sceneId);
  if (scene?.referenceImage) {
    primaryEntries.push({
      image: scene.referenceImage,
      type: 'scene',
      label: scene.location || String(scene.id),
      detail: [scene.time, scene.atmosphere].filter(Boolean).join(' / '),
    });
  }

  // 2. 角色参考图（外观）
  if (shot.characters) {
    shot.characters.forEach(charId => {
      const char = scriptData.characters.find(c => String(c.id) === String(charId));
      if (!char) return;

      // 检查是否为此镜头选择了特定变体
      const varId = shot.characterVariations?.[charId];
      if (varId) {
        const variation = char.variations?.find(v => v.id === varId);
        if (variation?.referenceImage) {
          primaryEntries.push({
            image: variation.referenceImage,
            type: 'character',
            label: char.name,
            detail: variation.name ? `variation "${variation.name}"` : 'selected variation',
          });
          return; // 使用变体图片而不是基础图片
        }
      }

      // 基础参考图
      if (char.referenceImage) {
        const isTurnaroundReference =
          char.turnaround?.status === 'completed' && char.turnaround.imageUrl === char.referenceImage;
        const isThreeViewReference =
          char.threeView?.status === 'completed' && char.threeView.imageUrl === char.referenceImage;
        primaryEntries.push({
          image: char.referenceImage,
          type: isTurnaroundReference ? 'turnaround' : 'character',
          label: char.name,
          detail: isTurnaroundReference
            ? 'turnaround sheet'
            : isThreeViewReference
              ? 'three-view sheet'
              : 'base appearance',
        });
      }
    });
  }

  // 3. 道具参考图（物品一致性）
  if (shot.props && scriptData.props) {
    shot.props.forEach(propId => {
      const prop = scriptData.props.find(p => String(p.id) === String(propId));
      if (prop?.referenceImage) {
        primaryEntries.push({
          image: prop.referenceImage,
          type: 'prop',
          label: prop.name,
          detail: prop.description || prop.category || prop.visualPrompt,
        });
      }
    });
  }

  const dedupedPrimary = dedupeShotReferenceEntries(primaryEntries);
  const selectedEntries = [...dedupedPrimary];
  const selectedTurnaroundCount = selectedEntries.filter((entry) => entry.type === 'turnaround').length;

  return {
    images: selectedEntries.map((entry) => entry.image),
    entries: selectedEntries,
    hasTurnaround: selectedTurnaroundCount > 0,
    selectedTurnaroundCount,
    droppedTurnaroundCount: 0,
  };
};

/**
 * 获取镜头关联的道具信息（用于提示词注入）
 * hasImage 标记该道具是否有参考图，用于提示词中区分"参考图一致性"和"文字描述约束"
 */
export const getPropsInfoForShot = (shot: Shot, scriptData: WorkspaceEpisode['scriptData']): { name: string; description: string; hasImage: boolean }[] => {
  if (!scriptData || !shot.props || !scriptData.props) return [];
  
  return shot.props
    .map(propId => scriptData.props.find(p => String(p.id) === String(propId)))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map(p => ({ name: p.name, description: p.description || p.visualPrompt || '', hasImage: !!p.referenceImage }));
};

/**
 * 构建关键帧提示词 - 简化版
 * 为起始帧和结束帧生成基础的视觉描述
 * @param propsInfo - 可选，镜头关联的道具信息列表
 */
export const buildKeyframePrompt = (
  basePrompt: string,
  visualStyle: string,
  cameraMovement: string,
  frameType: 'start' | 'end',
  propsInfo?: { name: string; description: string; hasImage: boolean }[],
  promptTemplates?: PromptTemplateConfig
): string => {
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const stylePrompt = VISUAL_STYLE_PROMPTS[visualStyle] || visualStyle;
  const cameraGuide = getCameraMovementCompositionGuide(cameraMovement, frameType);
  const startFrameGuideTemplate = withTemplateFallback(
    templates.keyframe.startFrameGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.startFrameGuide
  );
  const endFrameGuideTemplate = withTemplateFallback(
    templates.keyframe.endFrameGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.endFrameGuide
  );
  const characterConsistencyTemplate = withTemplateFallback(
    templates.keyframe.characterConsistencyGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.characterConsistencyGuide
  );
  const propWithImageTemplate = withTemplateFallback(
    templates.keyframe.propWithImageGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.propWithImageGuide
  );
  const propWithoutImageTemplate = withTemplateFallback(
    templates.keyframe.propWithoutImageGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.propWithoutImageGuide
  );
  
  // 针对起始帧和结束帧的特定指导
  const frameSpecificGuide = frameType === 'start'
    ? startFrameGuideTemplate
    : endFrameGuideTemplate;

  // 角色一致性要求
  const characterConsistencyGuide = characterConsistencyTemplate;

  // 道具一致性要求（仅在有道具时添加）
  let propConsistencyGuide = '';
  if (propsInfo && propsInfo.length > 0) {
    const propsWithImage = propsInfo.filter(p => p.hasImage);
    const propsWithoutImage = propsInfo.filter(p => !p.hasImage);

    let sections: string[] = [];

    // 有参考图的道具：要求严格遵循参考图
    if (propsWithImage.length > 0) {
      const list = propsWithImage.map(p => `- ${p.name}: ${p.description}`).join('\n');
      sections.push(
        renderPromptTemplate(propWithImageTemplate, { propList: list })
      );
    }

    // 无参考图的道具：仅文字描述约束
    if (propsWithoutImage.length > 0) {
      const list = propsWithoutImage.map(p => `- ${p.name}: ${p.description}`).join('\n');
      sections.push(
        renderPromptTemplate(propWithoutImageTemplate, { propList: list })
      );
    }

    propConsistencyGuide = `

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【道具一致性要求】PROP CONSISTENCY REQUIREMENTS
${sections.join('\n\n')}`;
  }

  return `${basePrompt}${KEYFRAME_META_SPLITTER}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【视觉风格】Visual Style
${stylePrompt}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【镜头运动】Camera Movement
${cameraMovement} (${frameType === 'start' ? 'Initial Frame 起始帧' : 'Final Frame 结束帧'})

【构图指导】Composition Guide
${cameraGuide}

${frameSpecificGuide}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${characterConsistencyGuide}${propConsistencyGuide}`;
};

/**
 * 构建关键帧提示词 - AI增强版
 * 使用LLM动态生成详细的技术规格和视觉细节
 * @param basePrompt - 基础提示词
 * @param visualStyle - 视觉风格
 * @param cameraMovement - 镜头运动
 * @param frameType - 帧类型
 * @param enhanceWithAI - 是否使用AI增强(默认true)
 * @param propsInfo - 可选，镜头关联的道具信息列表
 * @returns 返回完整的提示词或Promise
 */
export const buildKeyframePromptWithAI = async (
  basePrompt: string,
  visualStyle: string,
  cameraMovement: string,
  frameType: 'start' | 'end',
  enhanceWithAI: boolean = true,
  propsInfo?: { name: string; description: string; hasImage: boolean }[],
  promptTemplates?: PromptTemplateConfig,
  abortSignal?: AbortSignal
): Promise<string> => {
  // 先构建基础提示词
  const basicPrompt = buildKeyframePrompt(
    basePrompt,
    visualStyle,
    cameraMovement,
    frameType,
    propsInfo,
    promptTemplates
  );
  
  // 如果不需要AI增强,直接返回基础提示词
  if (!enhanceWithAI) {
    return basicPrompt;
  }
  
  // Use direct import from aiService; keep fallback behavior if enhancement fails.
  try {
    const enhanced = await enhanceKeyframePrompt(basicPrompt, visualStyle, cameraMovement, frameType, undefined, promptTemplates, abortSignal);
    return enhanced;
  } catch (error) {
    abortSignal?.throwIfAborted();
    console.error('AI增强失败,使用基础提示词:', error);
    return basicPrompt;
  }
};

/**
 * 构建视频生成提示词
 * @param visualStyle - 项目视觉风格，用于给视频生成添加风格锚点
 * @param nineGrid - 可选，如果首帧来自九宫格整图，则使用九宫格分镜模式的视频提示词
 * @param videoDuration - 视频总时长（秒），用于计算九宫格模式下每个面板的停留时间
 */
const MAX_VIDEO_PROMPT_CHARS = 5000;
const NINE_GRID_VIDEO_GUARDRAIL_MARKER = '[NINE_GRID_FULLSCREEN_SEQUENCE_RULES_V2]';

const normalizePromptField = (input: string): string =>
  String(input || '')
    .replace(/\r/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const isChineseLanguage = (language: string): boolean => {
  const normalized = String(language || '').trim().toLowerCase();
  return normalized === '中文' || normalized === 'chinese' || normalized.startsWith('zh');
};

const compactPromptField = (
  input: string,
  maxChars: number,
  maxWords: number
): string => {
  const normalized = normalizePromptField(input);
  if (!normalized) return '';

  let candidate = normalized;
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    candidate = words.slice(0, maxWords).join(' ');
  }

  const chars = Array.from(candidate);
  if (chars.length > maxChars) {
    candidate = chars.slice(0, maxChars).join('');
  }

  candidate = candidate.replace(/[,\s;:.!?]+$/g, '');
  return candidate.length < normalized.length ? `${candidate}...` : candidate;
};

interface VideoDialoguePromptSections {
  dialogueLine: string;
  dialogueBlock: string;
  audioInstructionBlock: string;
  dialogueGuardrails: string;
}

type VideoPromptAudioMode = 'standard' | 'nine-grid';

type DialogueTimingPrecision = 'low' | 'medium' | 'high';

interface VideoModelAudioProfile {
  supportsNativeDialogue: boolean;
  timingPrecision: DialogueTimingPrecision;
  prefersRelativeTiming: boolean;
  defaultOpeningSilenceSeconds: number;
  recommendedSingleLineMaxSeconds: number;
  preferredShotSizes: string[];
  singlePanelUsableRatio: number;
}

interface ParsedDialogueContent {
  rawText: string;
  spokenText: string;
  speakerName?: string;
}

interface DialoguePanelSelection {
  targetPanelIndex?: number;
  startRatioWithinPanel?: number;
  endRatioWithinPanel?: number;
  allowCrossPanel?: boolean;
}

const SPEAKER_LABEL_REGEX = /^\s*([^\n:：]{1,24})\s*[：:]\s*(.+)$/;
const WRAPPING_QUOTE_REGEX = /^[“"'「『（(]+|[”"'」』）)]+$/g;

const containsChineseCharacter = (value: string): boolean => /[\u3400-\u9fff]/.test(value);

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const formatPromptSeconds = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(Math.trunc(rounded)) : rounded.toFixed(1);
};

const stripWrappingQuotes = (value: string): string => {
  let candidate = String(value || '').trim();
  let previous = '';
  while (candidate && candidate !== previous) {
    previous = candidate;
    candidate = candidate.replace(WRAPPING_QUOTE_REGEX, '').trim();
  }
  return candidate;
};

export const parseDialogueContent = (dialogue: string | undefined): ParsedDialogueContent | undefined => {
  const rawText = normalizePromptField(dialogue || '');
  if (!rawText) return undefined;

  const match = rawText.match(SPEAKER_LABEL_REGEX);
  const speakerName = match ? normalizePromptField(match[1]) : undefined;
  const body = match ? match[2] : rawText;
  const spokenText = normalizePromptField(stripWrappingQuotes(body)) || rawText;

  return {
    rawText,
    spokenText,
    speakerName: speakerName || undefined,
  };
};

export const estimateDialogueDurationSeconds = (dialogueText: string, language: string, maxSeconds = 8): number => {
  const normalized = normalizePromptField(dialogueText);
  if (!normalized) return 0;

  const isChinese = isChineseLanguage(language) || containsChineseCharacter(normalized);
  const punctuationCount = (normalized.match(/[，。！？、；：,.!?;:]/g) || []).length;
  const emphasisCount = (normalized.match(/[!！?？]/g) || []).length;

  if (isChinese) {
    const charCount = Array.from(normalized.replace(/\s+/g, '')).length;
    const baseSeconds = charCount / 4.2;
    const pauseSeconds = punctuationCount * 0.14 + emphasisCount * 0.08;
    return clampNumber(baseSeconds + pauseSeconds, 1.1, maxSeconds);
  }

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const baseSeconds = wordCount / 2.7;
  const pauseSeconds = punctuationCount * 0.12 + emphasisCount * 0.08;
  return clampNumber(baseSeconds + pauseSeconds, 1.1, maxSeconds);
};

const resolveVideoModelAudioProfile = (
  routing: VideoModelRouting,
  mode: VideoPromptAudioMode
): VideoModelAudioProfile => {
  const isNineGridMode = mode === 'nine-grid';
  switch (routing.family) {
    case 'sora':
    case 'doubao-task':
      return {
        supportsNativeDialogue: true,
        timingPrecision: 'medium',
        prefersRelativeTiming: true,
        defaultOpeningSilenceSeconds: isNineGridMode ? 2 : 0,
        recommendedSingleLineMaxSeconds: 3.6,
        preferredShotSizes: ['中近景', '近景', '特写', 'Medium Close-up', 'Close-up'],
        singlePanelUsableRatio: 0.82,
      };
    case 'veo-fast':
      return {
        supportsNativeDialogue: true,
        timingPrecision: 'low',
        prefersRelativeTiming: true,
        defaultOpeningSilenceSeconds: 0,
        recommendedSingleLineMaxSeconds: 3.2,
        preferredShotSizes: ['中近景', '近景', '特写', 'Medium Close-up', 'Close-up'],
        singlePanelUsableRatio: 0.8,
      };
    case 'vidu':
      return {
        supportsNativeDialogue: true,
        timingPrecision: 'low',
        prefersRelativeTiming: true,
        defaultOpeningSilenceSeconds: 0,
        recommendedSingleLineMaxSeconds: 3,
        preferredShotSizes: ['中近景', '近景', '特写', 'Medium Close-up', 'Close-up'],
        singlePanelUsableRatio: 0.78,
      };
    default:
      return {
        supportsNativeDialogue: true,
        timingPrecision: 'low',
        prefersRelativeTiming: true,
        defaultOpeningSilenceSeconds: 0,
        recommendedSingleLineMaxSeconds: 3.4,
        preferredShotSizes: ['中近景', '近景', '特写', 'Medium Close-up', 'Close-up'],
        singlePanelUsableRatio: 0.78,
      };
  }
};

const scoreDialoguePanel = (panel: NineGridPanel, speakerName?: string): number => {
  const text = [
    panel.shotSize,
    panel.cameraAngle,
    panel.description,
    panel.descriptionZh,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const hasKeyword = (keywords: string[]) => keywords.some((keyword) => text.includes(keyword.toLowerCase()));

  let score = 0;
  if (speakerName && text.includes(speakerName.toLowerCase())) score += 3;
  if (hasKeyword(['说', '开口', '对白', '台词', '点名', '发问', 'speaks', 'speaking', 'says', 'asks', 'dialogue', 'talking'])) score += 8;
  if (hasKeyword(['中近景', '近景', '特写', 'medium close', 'medium close-up', 'close-up', 'close up'])) score += 5;
  if (hasKeyword(['正面', '平视', '三分之二', 'front', 'frontal', 'eye level', 'three-quarter'])) score += 2;
  if (hasKeyword(['全景', '远景', 'wide', 'extreme wide', 'long shot'])) score -= 3;
  if (hasKeyword(['环绕', 'orbit', '快速', 'whip', 'handheld'])) score -= 1;
  return score;
};

const resolveDialoguePanelSelection = (
  plan: ShotDialoguePlan,
  panels: NineGridPanel[],
  totalDuration: number,
  profile: VideoModelAudioProfile
): DialoguePanelSelection => {
  if (!panels.length) return {};

  const secondsPerPanel = Math.max(0.2, totalDuration / panels.length);
  const openingSilenceSeconds = Math.max(0, Number(plan.timing.openingSilenceSeconds) || 0);
  const estimatedSeconds = Math.max(0.8, Number(plan.timing.estimatedDurationSeconds) || 0.8);
  const usableRatio = clampNumber(profile.singlePanelUsableRatio, 0.55, 0.92);

  const describePanelTiming = (panelIndex: number) => {
    const panelStart = Math.max(0, (panelIndex - 1) * secondsPerPanel);
    const panelEnd = panelStart + secondsPerPanel;
    const speechStart = clampNumber(
      Math.max(panelStart + secondsPerPanel * 0.12, openingSilenceSeconds),
      panelStart,
      panelEnd
    );
    const usableSeconds = Math.max(0, (panelEnd - speechStart) * usableRatio);
    const startRatioWithinPanel = clampNumber((speechStart - panelStart) / secondsPerPanel, 0, 0.92);
    const endRatioWithinPanel = clampNumber(
      startRatioWithinPanel + estimatedSeconds / Math.max(secondsPerPanel, 0.2),
      startRatioWithinPanel,
      1.2
    );

    return {
      panelIndex,
      usableSeconds,
      startRatioWithinPanel,
      endRatioWithinPanel,
    };
  };

  const explicitPanelIndex = Number(plan.timing.targetPanelIndex);
  if (Number.isFinite(explicitPanelIndex) && explicitPanelIndex >= 1 && explicitPanelIndex <= panels.length) {
    const selection = describePanelTiming(explicitPanelIndex);
    return {
      targetPanelIndex: selection.panelIndex,
      startRatioWithinPanel: selection.startRatioWithinPanel,
      endRatioWithinPanel: clampNumber(selection.endRatioWithinPanel, selection.startRatioWithinPanel, 0.98),
      allowCrossPanel: selection.usableSeconds < estimatedSeconds,
    };
  }

  const selected = panels
    .map((panel) => {
      const timing = describePanelTiming(panel.index);
      return {
        panel,
        score: scoreDialoguePanel(panel, plan.speakerName),
        fits: timing.usableSeconds >= estimatedSeconds,
        usableSeconds: timing.usableSeconds,
        startRatioWithinPanel: timing.startRatioWithinPanel,
        endRatioWithinPanel: timing.endRatioWithinPanel,
      };
    })
    .sort((a, b) => {
      if (a.fits !== b.fits) return a.fits ? -1 : 1;
      if (a.score !== b.score) return b.score - a.score;
      if (Math.abs(a.usableSeconds - b.usableSeconds) > 0.01) return b.usableSeconds - a.usableSeconds;
      return a.panel.index - b.panel.index;
    })[0];

  if (!selected) return {};

  return {
    targetPanelIndex: selected.panel.index,
    startRatioWithinPanel: selected.startRatioWithinPanel,
    endRatioWithinPanel: clampNumber(selected.endRatioWithinPanel, selected.startRatioWithinPanel, 0.98),
    allowCrossPanel: !selected.fits,
  };
};

const resolveShotDialoguePlan = (
  dialogue: string | undefined,
  language: string,
  routing: VideoModelRouting,
  mode: VideoPromptAudioMode,
  nineGrid?: NineGridData,
  videoDuration?: number,
  existingPlan?: ShotDialoguePlan
): ShotDialoguePlan | undefined => {
  const parsed = parseDialogueContent(dialogue);
  const isNineGridMode = mode === 'nine-grid';
  const profile = resolveVideoModelAudioProfile(routing, mode);
  if (!parsed) return undefined;

  const totalDuration = Math.max(1, Number(videoDuration) || 8);
  const estimatedDurationSeconds = estimateDialogueDurationSeconds(parsed.spokenText, language);
  const openingSilenceSeconds = isNineGridMode
    ? Math.max(0, Number(existingPlan?.timing.openingSilenceSeconds ?? profile.defaultOpeningSilenceSeconds) || 0)
    : 0;

  const plan: ShotDialoguePlan = {
    enabled: existingPlan?.enabled !== false,
    text: parsed.spokenText,
    speakerName: existingPlan?.speakerName || parsed.speakerName,
    speakerCharacterId: existingPlan?.speakerCharacterId,
    deliveryMode: existingPlan?.deliveryMode || 'onscreen',
    priority: existingPlan?.priority || 'high',
    timing: {
      mode: isNineGridMode ? 'panel-anchored' : 'relative',
      targetPanelIndex: existingPlan?.timing.targetPanelIndex,
      startRatioWithinPanel: existingPlan?.timing.startRatioWithinPanel,
      endRatioWithinPanel: existingPlan?.timing.endRatioWithinPanel,
      allowCrossPanel: existingPlan?.timing.allowCrossPanel,
      openingSilenceSeconds,
      estimatedDurationSeconds,
    },
    rendering: {
      requireVisibleLipSync: existingPlan?.rendering.requireVisibleLipSync ?? true,
      preferSpeakerFocusedShot: existingPlan?.rendering.preferSpeakerFocusedShot ?? true,
      preferredShotSizes: existingPlan?.rendering.preferredShotSizes || profile.preferredShotSizes,
      prioritizeVoiceOverFx: existingPlan?.rendering.prioritizeVoiceOverFx ?? true,
    },
    fallback: {
      ifPanelTooShort: existingPlan?.fallback.ifPanelTooShort || 'move_to_next_speaker_panel',
      ifModelWeakAtSpeech:
        existingPlan?.fallback.ifModelWeakAtSpeech ||
        (!profile.supportsNativeDialogue || estimatedDurationSeconds > profile.recommendedSingleLineMaxSeconds
          ? 'suggest_dubbing'
          : 'keep_native'),
    },
  };

  if (isNineGridMode && nineGrid?.panels?.length) {
    const selection = resolveDialoguePanelSelection(plan, nineGrid.panels, totalDuration, profile);
    plan.timing = {
      ...plan.timing,
      targetPanelIndex: selection.targetPanelIndex,
      startRatioWithinPanel: selection.startRatioWithinPanel,
      endRatioWithinPanel: selection.endRatioWithinPanel,
      allowCrossPanel: selection.allowCrossPanel,
    };
    if (selection.allowCrossPanel && plan.fallback.ifPanelTooShort === 'move_to_next_speaker_panel') {
      plan.fallback.ifPanelTooShort = 'split_line';
    }
  } else {
    plan.timing = {
      ...plan.timing,
      targetPanelIndex: undefined,
      startRatioWithinPanel: undefined,
      endRatioWithinPanel: undefined,
      allowCrossPanel: false,
    };
  }

  return plan;
};

const buildVideoDialoguePromptSections = (
  dialoguePlan: ShotDialoguePlan | undefined,
  language: string,
  mode: VideoPromptAudioMode = 'standard'
): VideoDialoguePromptSections => {
  const isChinese = isChineseLanguage(language);
  const isNineGridMode = mode === 'nine-grid';
  if (!dialoguePlan || !dialoguePlan.enabled || !normalizePromptField(dialoguePlan.text)) {
    return {
      dialogueLine: '',
      dialogueBlock: '',
      audioInstructionBlock: isNineGridMode
        ? '音频规则：前2秒必须保持静音，不要出现配音、旁白或对白，因为前2秒会作为首帧裁剪缓冲段；任何配音/旁白/对白都只能从2秒后开始。'
        : isChinese
          ? '- 音频：可使用中文配音/旁白。'
          : `- Audio: Voiceover, narration, or dialogue in ${language} is allowed.`,
      dialogueGuardrails: '',
    };
  }

  const speakerLabel = normalizePromptField(dialoguePlan.speakerName || '');
  const preferredShotSizes = (dialoguePlan.rendering.preferredShotSizes || [])
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');
  const targetPanelIndex = Number(dialoguePlan.timing.targetPanelIndex);
  const openingSilenceSeconds = Math.max(0, Number(dialoguePlan.timing.openingSilenceSeconds) || 0);
  const allowCrossPanel = !!dialoguePlan.timing.allowCrossPanel;
  const startRatio = Number(dialoguePlan.timing.startRatioWithinPanel);
  const estimatedSeconds = Math.max(0, Number(dialoguePlan.timing.estimatedDurationSeconds) || 0);
  const dialogueTimingHint = !isNineGridMode || !Number.isFinite(startRatio)
    ? ''
    : startRatio <= 0.22
      ? (isChinese ? '进入该镜头后尽快开始说话' : 'Begin speaking soon after that shot starts')
      : startRatio <= 0.6
        ? (isChinese ? '待该镜头稳定后再开始说话' : 'Start speaking once that shot settles')
        : (isChinese ? '在该镜头后半段开始说话' : 'Start speaking in the latter portion of that shot');
  const dialogueTypeLabel = dialoguePlan.deliveryMode === 'voiceover'
    ? (isChinese ? '旁白' : 'voiceover')
    : dialoguePlan.deliveryMode === 'offscreen'
      ? (isChinese ? '画外音' : 'offscreen dialogue')
      : (isChinese ? '角色口播' : 'on-screen dialogue');

  const dialogueBlockLines = isChinese
    ? [
        '对白计划（高优先级）：',
        speakerLabel ? `- 说话角色：${speakerLabel}` : '- 说话角色：当前说话角色',
        `- 对白类型：${dialogueTypeLabel}`,
        Number.isFinite(targetPanelIndex) ? `- 对白镜头：第${targetPanelIndex}镜头` : '',
        preferredShotSizes ? `- 优先镜头：${preferredShotSizes}` : '',
        estimatedSeconds > 0 ? `- 预计台词时长：约${formatPromptSeconds(estimatedSeconds)}秒` : '',
        `- 台词原句（必须完整说出）：${dialoguePlan.text}`,
      ]
    : [
        'Dialogue Plan (High Priority):',
        speakerLabel ? `- Speaker: ${speakerLabel}` : '- Speaker: the active speaker',
        `- Delivery: ${dialogueTypeLabel}`,
        Number.isFinite(targetPanelIndex) ? `- Dialogue shot: Panel ${targetPanelIndex}` : '',
        preferredShotSizes ? `- Preferred framing: ${preferredShotSizes}` : '',
        estimatedSeconds > 0 ? `- Estimated line duration: about ${formatPromptSeconds(estimatedSeconds)}s` : '',
        `- Exact spoken line: ${dialoguePlan.text}`,
      ];

  const audioInstructionLines = isChinese
    ? [
        isNineGridMode ? '音频对白规则（高优先级）：' : '音频对白规则：',
        openingSilenceSeconds > 0
          ? `- 前${formatPromptSeconds(openingSilenceSeconds)}秒必须保持绝对静音，对白只能在静音结束后开始。`
          : '- 可使用中文配音/旁白。',
        Number.isFinite(targetPanelIndex)
          ? `- 优先从第${targetPanelIndex}镜头开始说话；${dialogueTimingHint || '不要在更早镜头抢先开口。'}`
          : '- 优先在稳定的说话者镜头中开始说话。',
        allowCrossPanel
          ? '- 若单个镜头时长不足，可顺接到下一个同一说话角色主导的镜头，但不要改写或打乱语序。'
          : '- 整句对白优先在同一个镜头内一次说完，不要跨镜头打断。',
        dialoguePlan.deliveryMode === 'onscreen' && dialoguePlan.rendering.requireVisibleLipSync
          ? '- 说话时必须给到可见口型，优先使用说话者主导的中近景或近景。'
          : '- 若不是口播镜头，不要强行要求可见口型。',
        '- 必须完整、清晰、自然地说出上面的对白，不能改写、漏字、吞字、重复。',
        dialoguePlan.rendering.prioritizeVoiceOverFx
          ? '- 人声清晰度优先于环境音、风声、脚步声、马鸣和拟音。'
          : '- 保持对白清晰可辨。',
        dialoguePlan.fallback.ifModelWeakAtSpeech === 'suggest_dubbing'
          ? '- 若模型原生口播不稳定，优先保持表演与口型节奏一致，必要时建议后期配音。'
          : '',
      ]
    : [
        isNineGridMode ? 'Audio and dialogue rules (highest priority):' : 'Audio and dialogue rules:',
        openingSilenceSeconds > 0
          ? `- Keep the first ${formatPromptSeconds(openingSilenceSeconds)} seconds absolutely silent; dialogue may begin only after that silence buffer.`
          : `- Audio: Voiceover, narration, or dialogue in ${language} is allowed.`,
        Number.isFinite(targetPanelIndex)
          ? `- Start the spoken line from Panel ${targetPanelIndex}; ${dialogueTimingHint || 'do not start speaking in an earlier panel.'}`
          : '- Begin the spoken line in a stable speaker-focused shot.',
        allowCrossPanel
          ? '- If one panel is too short, continue seamlessly into the next shot led by the same speaker without paraphrasing or reordering the words.'
          : '- Prefer completing the full line within a single shot without cutting across panels.',
        dialoguePlan.deliveryMode === 'onscreen' && dialoguePlan.rendering.requireVisibleLipSync
          ? '- Keep the speaker visibly on screen with readable lip sync, ideally in a medium close-up or close-up.'
          : '- Do not force visible lip sync when the delivery is not on-screen.',
        '- Deliver the line clearly and completely with no paraphrasing, omissions, swallowed words, or repetition.',
        dialoguePlan.rendering.prioritizeVoiceOverFx
          ? '- Prioritize vocal clarity over ambient sound, wind, footsteps, animal noise, and sound effects.'
          : '- Keep the dialogue clearly intelligible.',
        dialoguePlan.fallback.ifModelWeakAtSpeech === 'suggest_dubbing'
          ? '- If native model speech becomes unstable, preserve acting rhythm and lip timing first, and consider dubbing in post.'
          : '',
      ];

  return {
    dialogueLine: normalizePromptField(dialoguePlan.text),
    dialogueBlock: dialogueBlockLines.filter(Boolean).join('\n'),
    audioInstructionBlock: audioInstructionLines.filter(Boolean).join('\n'),
    dialogueGuardrails: isChinese
      ? '\n- 若存在对白，必须完整清晰地说出提示词中提供的原句，不要改写、漏字、吞字、重复。\n- 若存在对白，优先使用单一说话角色的可见口型镜头，并让整句对白尽量在一个镜头内完成；人声优先于环境音。'
      : '\n- If dialogue is provided, speak the supplied line clearly and completely with no paraphrasing, omissions, swallowed words, or repetition.\n- If dialogue is provided, prefer a single speaker-focused shot with visible lip movement and keep the full line within one shot when possible; prioritize vocal clarity over environmental sound.',
  };
};

const coerceDialoguePlanForGuardrails = (
  dialogueInput: string | ShotDialoguePlan | undefined
): ShotDialoguePlan | undefined => {
  if (!dialogueInput) return undefined;
  if (typeof dialogueInput !== 'string') {
    return dialogueInput.enabled ? dialogueInput : undefined;
  }

  const parsed = parseDialogueContent(dialogueInput);
  if (!parsed) return undefined;

  return {
    enabled: true,
    text: parsed.spokenText,
    speakerName: parsed.speakerName,
    deliveryMode: 'onscreen',
    priority: 'high',
    timing: {
      mode: 'relative',
    },
    rendering: {
      requireVisibleLipSync: true,
      preferSpeakerFocusedShot: true,
      prioritizeVoiceOverFx: true,
    },
    fallback: {
      ifPanelTooShort: 'move_to_next_speaker_panel',
      ifModelWeakAtSpeech: 'keep_native',
    },
  };
};

const cleanRenderedVideoPrompt = (input: string): string =>
  String(input || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const buildNineGridVideoGuardrails = (
  panelCount: number,
  language: string,
  dialogueInput?: string | ShotDialoguePlan,
  promptTemplates?: PromptTemplateConfig
): string => {
  const count = Math.max(1, Math.floor(panelCount || 1));
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const dialoguePlan = coerceDialoguePlanForGuardrails(dialogueInput);
  const dialogueSections = buildVideoDialoguePromptSections(dialoguePlan, language, 'nine-grid');
  const template = isChineseLanguage(language)
    ? withTemplateFallback(
        templates.video.nineGridGuardrailsChinese,
        DEFAULT_PROMPT_TEMPLATE_CONFIG.video.nineGridGuardrailsChinese
      )
    : withTemplateFallback(
        templates.video.nineGridGuardrailsEnglish,
        DEFAULT_PROMPT_TEMPLATE_CONFIG.video.nineGridGuardrailsEnglish
      );

  const guardrails = renderPromptTemplate(template, {
    panelCount: count,
    dialogueGuardrails: dialogueSections.dialogueGuardrails,
  });
  return `${NINE_GRID_VIDEO_GUARDRAIL_MARKER}
${cleanRenderedVideoPrompt(guardrails)}`;
};

export const ensureNineGridVideoPromptGuardrails = (
  prompt: string,
  panelCount: number,
  language: string,
  dialogueInput?: string | ShotDialoguePlan,
  promptTemplates?: PromptTemplateConfig
): string => {
  const base = String(prompt || '').trim();
  if (!base) return base;
  if (base.includes(NINE_GRID_VIDEO_GUARDRAIL_MARKER)) return base;
  return `${base}

${buildNineGridVideoGuardrails(panelCount, language, dialogueInput, promptTemplates)}`;
};

const buildNineGridPanelDescriptionsWithBudget = (
  panels: NineGridPanel[],
  budgetChars: number
): string => {
  if (!panels.length) return '';

  const prefixes = panels.map((panel, idx) => {
    const shotSize = normalizePromptField(panel.shotSize) || 'shot';
    const cameraAngle = normalizePromptField(panel.cameraAngle) || 'angle';
    return `${idx + 1}. [FULLSCREEN] ${shotSize}/${cameraAngle} - `;
  });

  const overhead = prefixes.reduce((sum, prefix) => sum + Array.from(prefix).length, 0) + Math.max(0, panels.length - 1);
  const availableForDescriptions = Math.max(9 * 28, budgetChars - overhead);
  const perPanelChars = Math.max(28, Math.floor(availableForDescriptions / panels.length));
  const perPanelWords = Math.max(8, Math.min(24, Math.floor(perPanelChars / 5)));

  return panels
    .map((panel, idx) => {
      const description = compactPromptField(panel.description, perPanelChars, perPanelWords);
      return `${prefixes[idx]}${description || 'subject action and composition continuity.'}`;
    })
    .join('\n');
};

const fitVideoPromptLength = (input: string, maxChars: number = MAX_VIDEO_PROMPT_CHARS): string => {
  let prompt = String(input || '')
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const length = () => Array.from(prompt).length;
  if (length() <= maxChars) return prompt;

  prompt = prompt
    .split('\n')
    .map((line) => {
      if (Array.from(line).length <= 220) return line;
      return compactPromptField(line, 200, 42);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (length() <= maxChars) return prompt;

  const chars = Array.from(prompt);
  const hardCut = chars.slice(0, maxChars).join('');
  const breakpoints = ['\n\n', '\n', '. ', '; '];
  let best = -1;
  breakpoints.forEach((marker) => {
    const idx = hardCut.lastIndexOf(marker);
    if (idx > best) best = idx;
  });

  if (best > Math.floor(maxChars * 0.6)) {
    return hardCut.slice(0, best).trimEnd();
  }

  return hardCut.trimEnd();
};

export const buildVideoPrompt = (
  actionSummary: string,
  cameraMovement: string,
  videoModel: string,
  language: string,
  visualStyle: string,
  nineGrid?: NineGridData,
  videoDuration?: number,
  context?: VideoPromptContext,
  promptTemplates?: PromptTemplateConfig
): string => {
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const isChinese = isChineseLanguage(language);
  const routing = resolveVideoModelRouting(videoModel);
  const isNineGridPromptMode = !!(nineGrid && nineGrid.panels.length > 0 && routing.prefersNineGridStoryboard);
  const stylePrompt = VISUAL_STYLE_PROMPTS[visualStyle] || visualStyle;
  const visualStyleAnchor = compactPromptField(`${visualStyle} (${stylePrompt})`, 220, 40);
  const resolvedDialoguePlan = resolveShotDialoguePlan(
    context?.dialogue,
    language,
    routing,
    isNineGridPromptMode ? 'nine-grid' : 'standard',
    nineGrid,
    videoDuration,
    context?.dialoguePlan
  );
  const dialogueSections = buildVideoDialoguePromptSections(
    resolvedDialoguePlan,
    language,
    isNineGridPromptMode ? 'nine-grid' : 'standard'
  );
  const compactActionSummary = compactPromptField(
    actionSummary,
    dialogueSections.dialogueLine ? 760 : 900,
    dialogueSections.dialogueLine ? 132 : 160
  );
  const compactCameraMovement = compactPromptField(cameraMovement, 220, 48);
  const commonTemplateVariables = {
    actionSummary: compactActionSummary,
    dialogueBlock: dialogueSections.dialogueBlock,
    audioInstructionBlock: dialogueSections.audioInstructionBlock,
    dialogueGuardrails: dialogueSections.dialogueGuardrails,
    cameraMovement: compactCameraMovement,
    visualStyle: visualStyleAnchor,
    language: isChinese ? '中文' : language,
  };

  const hasUsableEndFrame = !!context?.hasEndFrame && routing.supportsEndFrame;
  const hasIgnoredEndFrame = !!context?.hasEndFrame && !routing.supportsEndFrame;

  const endFrameConstraintTemplate = withTemplateFallback(
    templates.video.endFrameConstraintNote,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.video.endFrameConstraintNote
  );
  const ignoredEndFrameTemplate = withTemplateFallback(
    templates.video.ignoredEndFrameNote,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.video.ignoredEndFrameNote
  );

  const appendCapabilityNotes = (prompt: string): string => {
    const endFrameConstraint = hasUsableEndFrame
      ? `

${renderPromptTemplate(endFrameConstraintTemplate, {})}`
      : '';
    const ignoredEndFrameNote = hasIgnoredEndFrame
      ? `

${renderPromptTemplate(ignoredEndFrameTemplate, {})}`
      : '';
    return fitVideoPromptLength(`${prompt}${endFrameConstraint}${ignoredEndFrameNote}`);
  };

  // 网格分镜模式：按总预算动态压缩每个 panel 描述，保留顺序与镜头意图
  if (isNineGridPromptMode && nineGrid) {
    const layout = resolveStoredStoryboardGridLayout(nineGrid.layout, nineGrid.panels.length);
    const panelCount = Math.max(1, Math.min(layout.panelCount, nineGrid.panels.length));
    const orderedPanels = nineGrid.panels.slice(0, panelCount);
    const gridLayoutText = `${layout.cols}x${layout.rows}`;
    const totalDuration = Math.max(1, videoDuration || 8);
    // Keep per-panel pacing compatible with very short durations (e.g. 4s) without exceeding total duration.
    const secondsPerPanel = Math.max(0.01, Math.floor((totalDuration / panelCount) * 100) / 100);
    
    const template = isChinese
      ? withTemplateFallback(
          templates.video.sora2NineGridChinese,
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.sora2NineGridChinese
        )
      : withTemplateFallback(
          templates.video.sora2NineGridEnglish,
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.sora2NineGridEnglish
        );
    const promptWithoutPanels = cleanRenderedVideoPrompt(
      renderPromptTemplate(template, {
        ...commonTemplateVariables,
        panelDescriptions: '',
        gridLayout: gridLayoutText,
        panelCount,
        secondsPerPanel,
      })
    );
    const panelBudget = Math.max(900, MAX_VIDEO_PROMPT_CHARS - Array.from(promptWithoutPanels).length - 180);
    const panelDescriptions = buildNineGridPanelDescriptionsWithBudget(orderedPanels, panelBudget);
    
    const routedPrompt = cleanRenderedVideoPrompt(
      renderPromptTemplate(template, {
        ...commonTemplateVariables,
        panelDescriptions,
        gridLayout: gridLayoutText,
        panelCount,
        secondsPerPanel,
      })
    );
    return appendCapabilityNotes(
      ensureNineGridVideoPromptGuardrails(routedPrompt, panelCount, language, resolvedDialoguePlan, promptTemplates)
    );
  }
  
  // 普通模式
  if (
    routing.family === 'sora' ||
    routing.family === 'muse' ||
    routing.family === 'kling' ||
    (routing.family === 'doubao-task' && !routing.supportsEndFrame)
  ) {
    const template = isChinese
      ? withTemplateFallback(
          templates.video.sora2Chinese,
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.sora2Chinese
        )
      : withTemplateFallback(
          templates.video.sora2English,
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.sora2English
        );
    
    const routedPrompt = cleanRenderedVideoPrompt(
      renderPromptTemplate(template, commonTemplateVariables)
    );
    return appendCapabilityNotes(routedPrompt);
  }
  const fallbackStartOnly = `Use the provided start frame as the exact opening composition.
Action: {actionSummary}
{dialogueBlock}
Camera Movement: {cameraMovement}
Visual Style Anchor: {visualStyle}
Language: {language}
Keep identity, scene lighting, and prop details consistent throughout the shot.
{audioInstructionBlock}`;
  const fallbackStartEnd = `Use the provided START and END frames as hard constraints.
Action: {actionSummary}
{dialogueBlock}
Camera Movement: {cameraMovement}
Visual Style Anchor: {visualStyle}
Language: {language}
The video must start from the start frame composition and progress naturally to a final state that matches the end frame.
{audioInstructionBlock}`;
  const template = hasUsableEndFrame
    ? withTemplateFallback(
        templates.video.veoStartEnd,
        withTemplateFallback(
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.veoStartEnd,
          fallbackStartEnd
        )
      )
    : withTemplateFallback(
        templates.video.veoStartOnly,
        withTemplateFallback(
          DEFAULT_PROMPT_TEMPLATE_CONFIG.video.veoStartOnly,
          fallbackStartOnly
        )
      );

  const routedPrompt = cleanRenderedVideoPrompt(
    renderPromptTemplate(template, commonTemplateVariables)
  );
  return appendCapabilityNotes(routedPrompt);
};

/**
 * 从现有提示词中提取基础部分（移除追加的样式信息）
 */
export const extractBasePrompt = (fullPrompt: string, fallback: string): string => {
  const sourcePrompt = (fullPrompt || '').trim();
  if (!sourcePrompt) {
    return fallback;
  }

  if (sourcePrompt.includes(WHOLE_NINE_GRID_PROMPT_MARKER)) {
    return fallback;
  }

  const splitters = [
    KEYFRAME_META_SPLITTER,
    '\n\n【视觉风格】Visual Style',
    '\n\nVisual Style:'
  ];

  for (const splitter of splitters) {
    const splitIndex = sourcePrompt.indexOf(splitter);
    if (splitIndex > 0) {
      return sourcePrompt.substring(0, splitIndex);
    }
  }

  return sourcePrompt;
};

export const isWholeNineGridPrompt = (prompt?: string): boolean =>
  String(prompt || '').includes(WHOLE_NINE_GRID_PROMPT_MARKER);

export const getShotStartKeyframe = (shot: Shot): Keyframe | undefined =>
  shot.keyframes?.find((keyframe) => keyframe.type === 'start');

export const getShotEndKeyframe = (shot: Shot): Keyframe | undefined =>
  shot.keyframes?.find((keyframe) => keyframe.type === 'end');

export const getShotStoryboardGridImageUrl = (shot: Shot): string | undefined =>
  shot.nineGrid?.imageUrl;

export type ShotVideoInputMode = 'keyframes' | 'storyboard-grid';

/**
 * Return every storyboard-grid image that belongs to a shot, including
 * images kept in the per-layout snapshots. Grid layout changes intentionally
 * preserve those snapshots, so checking only nineGrid.imageUrl can mistake a
 * previous grid for an independent start frame.
 */
export const getKnownStoryboardGridImageUrls = (shot: Shot): Set<string> => {
  const knownGridImages = new Set<string>();
  const addImage = (imageUrl?: string) => {
    if (imageUrl) knownGridImages.add(imageUrl);
  };
  const addHistory = (history?: string[]) => {
    normalizeMediaHistory(history).forEach(addImage);
  };

  addImage(shot.nineGrid?.imageUrl);
  addHistory(shot.nineGrid?.imageUrlHistory);

  Object.values(shot.nineGrid?.layoutVariants || {}).forEach((variant) => {
    addImage(variant?.imageUrl);
    addHistory(variant?.imageUrlHistory);
  });

  return knownGridImages;
};

export const isKnownStoryboardGridImage = (shot: Shot, imageUrl?: string): boolean =>
  Boolean(imageUrl && getKnownStoryboardGridImageUrls(shot).has(imageUrl));

/**
 * Resolve the input source that a shot will actually use. Explicitly saved
 * modes always win. For legacy shots, infer from the existing assets before
 * falling back to the selected model's recommendation.
 */
export const resolveShotVideoInputMode = (
  shot: Shot,
  fallbackVideoModelId = 'sora-2'
): ShotVideoInputMode => {
  if (shot.videoInputMode === 'keyframes' || shot.videoInputMode === 'storyboard-grid') {
    return shot.videoInputMode;
  }

  const startKeyframe = getShotStartKeyframe(shot);
  const startImageUrl = startKeyframe?.imageUrl;
  if (startImageUrl) {
    return isKnownStoryboardGridImage(shot, startImageUrl) || isWholeNineGridPrompt(startKeyframe?.visualPrompt)
      ? 'storyboard-grid'
      : 'keyframes';
  }

  if (getShotStoryboardGridImageUrl(shot)) {
    return 'storyboard-grid';
  }

  if (startKeyframe?.status === 'failed' || startKeyframe?.status === 'generating') return 'keyframes';

  return prefersStoryboardGridForVideoModel(shot.videoModel || fallbackVideoModelId)
    ? 'storyboard-grid'
    : 'keyframes';
};

export const resolveShotVideoStartImage = (
  shot: Shot,
  videoInputMode: ShotVideoInputMode = 'keyframes'
): string | undefined =>
  videoInputMode === 'storyboard-grid'
    ? getShotStoryboardGridImageUrl(shot)
    : getShotStartKeyframe(shot)?.imageUrl;

export const getShotPreviewImageUrl = (
  shot: Shot,
  videoInputMode?: ShotVideoInputMode
): string | undefined => {
  const resolvedMode = videoInputMode || resolveShotVideoInputMode(shot);
  return resolveShotVideoStartImage(shot, resolvedMode) ||
    getShotStartKeyframe(shot)?.imageUrl ||
    getShotStoryboardGridImageUrl(shot);
};

export const isShotStartFrameUsingWholeNineGrid = (shot: Shot): boolean => {
  const startKeyframe = getShotStartKeyframe(shot);
  if (!startKeyframe) {
    return false;
  }

  if (isWholeNineGridPrompt(startKeyframe.visualPrompt)) {
    return true;
  }

  return isKnownStoryboardGridImage(shot, startKeyframe.imageUrl);
};

/**
 * 生成唯一ID
 */
export const generateId = (prefix: string): string => {
  return `${prefix}-${Date.now()}`;
};

/**
 * 延迟执行
 */
export const delay = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

/**
 * 图片文件转base64
 */
export const convertImageToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      resolve(event.target?.result as string);
    };
    reader.onerror = () => {
      reject(new Error('读取文件失败'));
    };
    reader.readAsDataURL(file);
  });
};

/**
 * 创建关键帧对象
 */
export const createKeyframe = (
  id: string,
  type: 'start' | 'end',
  visualPrompt: string,
  imageUrl?: string,
  status: 'pending' | 'generating' | 'completed' | 'failed' = 'pending'
): Keyframe => {
  return {
    id,
    type,
    visualPrompt,
    imageUrl,
    status
  };
};

/**
 * 更新镜头中的关键帧
 */
export const updateKeyframeInShot = (
  shot: Shot,
  type: 'start' | 'end',
  keyframe: Keyframe
): Shot => {
  const newKeyframes = [...(shot.keyframes || [])];
  const idx = newKeyframes.findIndex(k => k.type === type);
  
  if (idx >= 0) {
    const previous = newKeyframes[idx];
    const shouldPreservePreviousImage =
      !!previous.imageUrl &&
      !keyframe.imageUrl &&
      (keyframe.status === 'generating' || keyframe.status === 'failed');
    const shouldPushPreviousImage =
      !!previous.imageUrl &&
      !!keyframe.imageUrl &&
      keyframe.imageUrl !== previous.imageUrl;
    const baseHistory =
      keyframe.imageUrlHistory !== undefined
        ? normalizeMediaHistory(keyframe.imageUrlHistory)
        : normalizeMediaHistory(previous.imageUrlHistory);
    const nextHistory =
      shouldPushPreviousImage && keyframe.imageUrlHistory === undefined
        ? pushMediaHistory(baseHistory, previous.imageUrl)
        : baseHistory;
    newKeyframes[idx] = {
      ...keyframe,
      imageUrl: shouldPreservePreviousImage ? previous.imageUrl : keyframe.imageUrl,
      promptVersions:
        keyframe.promptVersions === undefined ? previous.promptVersions : keyframe.promptVersions,
      imageUrlHistory: finalizeMediaHistory(nextHistory),
    };
  } else {
    newKeyframes.push(keyframe);
  }

  return { ...shot, keyframes: newKeyframes };
};

export const syncShotStoryboardGridStartFrame = (
  shot: Shot,
  nextGridImageUrl: string | undefined,
  aspectRatio: AspectRatio = '16:9',
  options?: { previousGridImageUrl?: string; force?: boolean }
): Shot => {
  if (!nextGridImageUrl) return shot;

  const startKeyframe = getShotStartKeyframe(shot);
  const shouldSync =
    options?.force ||
    (
      shot.videoInputMode === 'storyboard-grid' &&
      (
        !startKeyframe?.imageUrl ||
        isShotStartFrameUsingWholeNineGrid(shot) ||
        (
          !!options?.previousGridImageUrl &&
          startKeyframe.imageUrl === options.previousGridImageUrl
        )
      )
    );

  if (!shouldSync) return shot;

  const keyframeId = startKeyframe?.id || generateId(`kf-${shot.id}-start`);
  const layout = resolveStoredStoryboardGridLayout(
    shot.nineGrid?.layout,
    shot.nineGrid?.panels?.length,
    aspectRatio
  );
  const prompt = `${layout.label}分镜全图 - ${shot.actionSummary}`;
  const nextShot = updateKeyframeInShot(
    shot,
    'start',
    createKeyframe(keyframeId, 'start', prompt, nextGridImageUrl, 'completed')
  );

  if (nextShot.interval && nextShot.interval.startKeyframeId !== keyframeId) {
    return {
      ...nextShot,
      interval: {
        ...nextShot.interval,
        startKeyframeId: keyframeId,
      },
    };
  }

  return nextShot;
};

export const restoreSingleStartFrameFromHistory = (shot: Shot): Shot => {
  const startKeyframe = getShotStartKeyframe(shot);
  if (!startKeyframe?.imageUrl || !isShotStartFrameUsingWholeNineGrid(shot)) {
    return shot;
  }

  const previousSingleFrame = normalizeMediaHistory(startKeyframe.imageUrlHistory)
    .find((imageUrl) => !isKnownStoryboardGridImage(shot, imageUrl));
  if (!previousSingleFrame) return shot;

  const restoredPrompt = !startKeyframe.visualPrompt
    ? shot.actionSummary || ''
    : isWholeNineGridPrompt(startKeyframe.visualPrompt)
      ? extractBasePrompt(startKeyframe.visualPrompt, shot.actionSummary)
      : startKeyframe.visualPrompt;

  return updateKeyframeInShot(
    shot,
    'start',
    createKeyframe(startKeyframe.id, 'start', restoredPrompt, previousSingleFrame, 'completed')
  );
};

/**
 * 生成子镜头ID数组
 * @param originalShotId - 原始镜头ID（如 "shot-1"）
 * @param count - 子镜头数量
 * @returns 子镜头ID数组（如 ["shot-1-1", "shot-1-2", "shot-1-3"]）
 */
export const generateSubShotIds = (originalShotId: string, count: number): string[] => {
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) {
    ids.push(`${originalShotId}-${i}`);
  }
  return ids;
};

/**
 * 创建子镜头对象
 * @param originalShot - 原始镜头对象
 * @param subShotData - AI返回的子镜头数据
 * @param subShotId - 子镜头ID
 * @returns 新的Shot对象
 */
export const createSubShot = (
  originalShot: Shot,
  subShotData: any,
  subShotId: string
): Shot => {
  // 处理关键帧数组
  const keyframes: any[] = [];
  if (subShotData.keyframes && Array.isArray(subShotData.keyframes)) {
    subShotData.keyframes.forEach((kf: any) => {
      if (kf.type && kf.visualPrompt) {
        keyframes.push({
          id: `${subShotId}-${kf.type}`, // 如 "shot-1-1-start", "shot-1-1-end"
          type: kf.type,
          visualPrompt: kf.visualPrompt,
          status: 'pending' // 初始状态为pending，等待用户生成图像
        });
      }
    });
  }
  
  return {
    id: subShotId,
    sceneId: originalShot.sceneId, // 继承原镜头的场景ID
    actionSummary: subShotData.actionSummary, // 使用AI生成的动作描述
    dialogue: undefined, // 不继承对白 - 对白通常只在特定子镜头中出现，由AI在actionSummary中体现
    cameraMovement: subShotData.cameraMovement, // 使用AI生成的镜头运动
    shotSize: subShotData.shotSize, // 使用AI生成的景别
    characters: [...originalShot.characters], // 继承角色列表
    characterVariations: { ...originalShot.characterVariations }, // 继承角色变体映射
    keyframes: keyframes, // 使用AI生成的关键帧（包含visualPrompt）
    videoModel: originalShot.videoModel // 继承视频模型设置
  };
};

/**
 * 用子镜头数组替换原镜头
 * @param shots - 原始镜头数组
 * @param originalShotId - 要替换的原镜头ID
 * @param subShots - 子镜头数组
 * @returns 更新后的镜头数组
 */
export const createSubShotPreservingDialogue = (
  originalShot: Shot,
  subShotData: any,
  subShotId: string
): Shot => {
  const nextShot = createSubShot(originalShot, subShotData, subShotId);
  const dialogue = typeof subShotData?.dialogue === 'string'
    ? subShotData.dialogue.trim() || undefined
    : undefined;

  return {
    ...nextShot,
    dialogue,
    props: originalShot.props ? [...originalShot.props] : undefined,
  };
};

export const replaceShotWithSubShots = (
  shots: Shot[],
  originalShotId: string,
  subShots: Shot[]
): Shot[] => {
  const originalIndex = shots.findIndex(s => s.id === originalShotId);
  
  if (originalIndex === -1) {
    console.error(`未找到ID为 ${originalShotId} 的镜头`);
    return shots;
  }
  
  // 创建新数组，在原位置插入子镜头
  const newShots = [
    ...shots.slice(0, originalIndex),
    ...subShots,
    ...shots.slice(originalIndex + 1)
  ];
  
  return newShots;
};

// ============================================
// 九宫格分镜预览工具函数（高级功能）
// ============================================

/**
 * 将选中的九宫格面板描述转换为首帧提示词
 * 将九宫格中选定的视角信息融合到首帧提示词中
 * @param panel - 选中的九宫格面板
 * @param actionSummary - 原始动作描述
 * @param visualStyle - 视觉风格
 * @param cameraMovement - 原始镜头运动
 * @returns 构建好的首帧提示词
 */
export const buildPromptFromNineGridPanel = (
  panel: NineGridPanel,
  actionSummary: string,
  visualStyle: string,
  cameraMovement: string,
  propsInfo?: { name: string; description: string; hasImage: boolean }[],
  layout?: NineGridData['layout'],
  promptTemplates?: PromptTemplateConfig
): string => {
  const templates = promptTemplates || resolvePromptTemplateConfig();
  const stylePrompt = VISUAL_STYLE_PROMPTS[visualStyle] || visualStyle;
  const characterConsistencyTemplate = withTemplateFallback(
    templates.keyframe.characterConsistencyGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.characterConsistencyGuide
  );
  const propWithImageTemplate = withTemplateFallback(
    templates.keyframe.propWithImageGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.propWithImageGuide
  );
  const propWithoutImageTemplate = withTemplateFallback(
    templates.keyframe.propWithoutImageGuide,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.propWithoutImageGuide
  );
  const nineGridSourceMetaTemplate = withTemplateFallback(
    templates.keyframe.nineGridSourceMeta,
    DEFAULT_PROMPT_TEMPLATE_CONFIG.keyframe.nineGridSourceMeta
  );
  const sourceLabel = getStoredStoryboardPositionLabel(
    panel.index,
    layout,
    layout?.panelCount
  );
  
  // 角色一致性要求
  const characterConsistencyGuide = characterConsistencyTemplate;

  // 道具一致性要求（仅在有道具时添加）
  let propConsistencyGuide = '';
  if (propsInfo && propsInfo.length > 0) {
    const propsWithImage = propsInfo.filter(p => p.hasImage);
    const propsWithoutImage = propsInfo.filter(p => !p.hasImage);

    let sections: string[] = [];

    if (propsWithImage.length > 0) {
      const list = propsWithImage.map(p => `- ${p.name}: ${p.description}`).join('\n');
      sections.push(
        renderPromptTemplate(propWithImageTemplate, { propList: list })
      );
    }

    if (propsWithoutImage.length > 0) {
      const list = propsWithoutImage.map(p => `- ${p.name}: ${p.description}`).join('\n');
      sections.push(
        renderPromptTemplate(propWithoutImageTemplate, { propList: list })
      );
    }

    propConsistencyGuide = `

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【道具一致性要求】PROP CONSISTENCY REQUIREMENTS
${sections.join('\n\n')}`;
  }

  return `${panel.description}${KEYFRAME_META_SPLITTER}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${renderPromptTemplate(nineGridSourceMetaTemplate, {
  sourceLabel,
  shotSize: panel.shotSize,
  cameraAngle: panel.cameraAngle,
  actionSummary,
})}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【视觉风格】Visual Style
${stylePrompt}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【镜头运动】Camera Movement
${cameraMovement}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${characterConsistencyGuide}${propConsistencyGuide}`;
};

/**
 * 从网格分镜图中裁剪出指定面板的图片
 * 支持 2x2 / 3x2 / 3x3 网格布局
 * @param nineGridImageUrl - 网格整图 (base64)
 * @param panelIndex - 面板索引 (0-(panelCount-1))
 * @param layout - 网格布局（可选，默认按 3x3 兼容）
 * @returns 裁剪后的 base64 图片
 */
export const cropPanelFromNineGrid = (
  nineGridImageUrl: string,
  panelIndex: number,
  layout?: NineGridData['layout']
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const resolvedLayout = resolveStoredStoryboardGridLayout(layout, layout?.panelCount);
        const shouldInferSixPanelOrientation = layout?.panelCount === 6 && (!layout?.rows || !layout?.cols);
        const rows = shouldInferSixPanelOrientation
          ? (img.height > img.width ? 3 : 2)
          : resolvedLayout.rows;
        const cols = shouldInferSixPanelOrientation
          ? (img.height > img.width ? 2 : 3)
          : resolvedLayout.cols;
        if (panelIndex < 0 || panelIndex >= resolvedLayout.panelCount) {
          reject(new Error(`面板索引越界: ${panelIndex}`));
          return;
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建 Canvas 上下文'));
          return;
        }
        
        // 计算裁剪区域：动态网格（2x2 / 3x2 / 3x3）
        const col = panelIndex % cols;
        const row = Math.floor(panelIndex / cols);
        
        const panelWidth = img.width / cols;
        const panelHeight = img.height / rows;
        
        const sx = col * panelWidth;
        const sy = row * panelHeight;
        
        // 设置输出 canvas 尺寸为单个面板大小
        canvas.width = Math.round(panelWidth);
        canvas.height = Math.round(panelHeight);
        
        // 裁剪并绘制
        ctx.drawImage(
          img,
          Math.round(sx), Math.round(sy),   // 源坐标
          Math.round(panelWidth), Math.round(panelHeight), // 源尺寸
          0, 0,                               // 目标坐标
          canvas.width, canvas.height          // 目标尺寸
        );
        
        // 转换为 base64
        const croppedBase64 = canvas.toDataURL('image/png');
        resolve(croppedBase64);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      reject(new Error('网格分镜图片加载失败'));
    };
    img.src = nineGridImageUrl;
  });
};
