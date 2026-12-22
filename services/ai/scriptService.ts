/**
 * 剧本处理服务
 * 包含剧本解析、分镜生成、续写、改写等功能
 */

import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import {
  ScriptData,
  Shot,
  Scene,
  Character,
  Prop,
  ArtDirection,
  QualityCheck,
  ShotQualityAssessment,
  PromptTemplateConfig,
  ScriptGenerationMode,
  StoryboardDraftBlock,
  SceneContinuityPlan,
  Worldview,
  ContentBrief,
  StoryPreflightReport,
} from "../../core/types";
import i18n from '../../locales';
import { addRenderLogWithTokens } from '../renderLogService';
import { parseDurationToSeconds } from '../durationParser';
import {
  retryOperation,
  chatCompletion,
  chatCompletionStream,
  checkApiKey,
  getApiBase,
  resolveRequestModel,
  parseHttpError,
  logScriptProgress,
  parseJsonWithRecovery,
} from './apiCore';
import { getPreferredVideoModel } from '../modelRegistry';
import { getChatMaxTokensParam, shouldOmitChatTemperature } from '../modelIdUtils';
import { getStylePrompt } from './promptConstants';
import { generateArtDirection, generateAllCharacterPrompts, generateVisualPrompts } from './visualService';
import {
  DEFAULT_PROMPT_TEMPLATE_CONFIG,
  getStoryboardCameraMovementReference,
  renderPromptTemplate,
  resolvePromptTemplateConfig,
  withTemplateFallback,
} from '../promptTemplateService';
import { buildWorldviewPromptBlock } from '../worldviewService';
import { normalizeSceneId } from '../storyboardIdUtils';
import { normalizeImageDataUrl, normalizeRawImageToDataUrl } from './imageDataUrlUtils';
import { runDirectorStoryboardPipeline, splitDirectorSource } from './directorAgentService';
import {
  assessContentQuality,
  getContentBriefPromptContext,
  runStoryPreflight,
} from '../contentPreflightService';

// Re-export 日志回调函数（保持外部 API 兼容）
export { setScriptLogCallback, clearScriptLogCallback, logScriptProgress } from './apiCore';

const tc = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

// ============================================
// 剧本解析
// ============================================

/**
 * Agent 1: Script Structuring
 * 解析原始文本为结构化剧本数据（不包含视觉提示词生成）
 */
type PresetVisualStyleKey =
  | 'anime'
  | '2d-animation'
  | '3d-animation'
  | 'cyberpunk'
  | 'oil-painting'
  | 'live-action';

const PRESET_VISUAL_STYLE_SET = new Set<PresetVisualStyleKey>([
  'anime',
  '2d-animation',
  '3d-animation',
  'cyberpunk',
  'oil-painting',
  'live-action',
]);

const PRESET_VISUAL_STYLE_LABELS: Record<PresetVisualStyleKey, string> = {
  'anime': 'Anime',
  '2d-animation': '2D Animation',
  '3d-animation': '3D Animation',
  'cyberpunk': 'Cyberpunk',
  'oil-painting': 'Oil Painting',
  'live-action': 'Live Action',
};

const normalizeStyleKey = (raw: string): PresetVisualStyleKey | 'custom' => {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-');

  if (!normalized) return 'custom';
  if (PRESET_VISUAL_STYLE_SET.has(normalized as PresetVisualStyleKey)) {
    return normalized as PresetVisualStyleKey;
  }

  const compact = normalized.replace(/-/g, '');
  if (compact === '2d' || normalized.includes('2d')) return '2d-animation';
  if (compact === '3d' || normalized.includes('3d') || normalized.includes('cgi')) return '3d-animation';
  if (normalized.includes('anime') || normalized.includes('manga')) return 'anime';
  if (normalized.includes('cyberpunk')) return 'cyberpunk';
  if (normalized.includes('oil')) return 'oil-painting';
  if (normalized.includes('live') || normalized.includes('realistic') || normalized.includes('photo')) {
    return 'live-action';
  }

  return 'custom';
};

const toChatMessageText = (content: unknown): string => {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map((item: any) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        if (typeof item.text === 'string') return item.text;
        if (typeof item.content === 'string') return item.content;
      }
      return '';
    })
    .join('\n')
    .trim();
};

const normalizeImageInput = (image: string): string => {
  const trimmed = String(image || '').trim();
  if (!trimmed) {
    throw new Error('Image input is empty');
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('data:')) {
    return normalizeImageDataUrl(trimmed, {
      sourceHint: trimmed,
      dataUrlSubject: 'Image data URL',
    });
  }

  return normalizeRawImageToDataUrl(trimmed, {
    sourceHint: trimmed,
    dataUrlSubject: 'Image data URL',
  });
};

const sanitizeStylePrompt = (raw: string): string => {
  const fallback = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!fallback) return '';

  // Keep style phrase only: cut at sentence separators first.
  let value = fallback.split(/[;；。.!！？\n\r]+/)[0]?.trim() || fallback;

  // Remove bracketed details like "(DOF, soft lighting)".
  value = value.replace(/[（(][^()（）]{0,80}[)）]/g, ' ');

  // Remove common quality/camera/scene control terms from style prompt.
  const removablePatterns: RegExp[] = [
    /\b(?:4k|8k|2k|uhd|fhd|hdr|1080p|720p|high[-\s]?res(?:olution)?)\b/gi,
    /\b(?:cinematic|lighting|global illumination|depth of field|dof|bokeh|camera|lens|shot|composition|scene|background)\b/gi,
    /(电影级|光照|全局光照|景深|虚化|构图|镜头|场景|背景|分辨率|细节清晰|材质|定帧感)/g,
  ];

  for (const pattern of removablePatterns) {
    value = value.replace(pattern, ' ');
  }

  value = value
    .replace(/[,:，、]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // If still too long, keep only the first phrase chunk.
  if (value.length > 36) {
    const chunk = value.split(/[，,、]/)[0]?.trim();
    if (chunk) value = chunk;
  }

  // Hard length clamp.
  const hasCJK = /[\u4e00-\u9fff]/.test(value);
  const maxLen = hasCJK ? 32 : 72;
  if (value.length > maxLen) {
    value = value.slice(0, maxLen).trim();
  }

  return value || fallback;
};

type ConcurrentBatchOptions = {
  concurrency: number;
  batchGapMs?: number;
  taskStaggerMs?: number;
  wait: (ms: number) => Promise<void>;
  beforeEachBatch?: () => void;
  beforeEachTask?: () => void;
};

const executeInConcurrentBatches = async <T, R>(
  items: T[],
  worker: (item: T, index: number) => Promise<R>,
  options: ConcurrentBatchOptions
): Promise<R[]> => {
  if (items.length === 0) {
    return [];
  }

  const concurrency = Math.max(1, options.concurrency || 1);
  const batchGapMs = Math.max(0, options.batchGapMs || 0);
  const taskStaggerMs = Math.max(0, options.taskStaggerMs || 0);
  const results = new Array<R>(items.length);

  for (let start = 0; start < items.length; start += concurrency) {
    options.beforeEachBatch?.();

    if (start > 0 && batchGapMs > 0) {
      await options.wait(batchGapMs);
    }

    const batch = items.slice(start, start + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (item, batchIndex) => {
        options.beforeEachTask?.();

        if (batchIndex > 0 && taskStaggerMs > 0) {
          await options.wait(taskStaggerMs * batchIndex);
          options.beforeEachTask?.();
        }

        return worker(item, start + batchIndex);
      })
    );

    batchResults.forEach((result, offset) => {
      results[start + offset] = result;
    });
  }

  return results;
};

const VISUAL_PROMPT_CONCURRENCY = 3;
const VISUAL_PROMPT_BATCH_GAP_MS = 350;
const VISUAL_PROMPT_TASK_STAGGER_MS = 150;
const SHOT_SCENE_CONCURRENCY = 2;
const SHOT_SCENE_BATCH_GAP_MS = 450;
const SHOT_SCENE_TASK_STAGGER_MS = 200;

export interface VisualStyleInferenceResult {
  stylePrompt: string;
  styleKeySuggestion?: PresetVisualStyleKey | 'custom';
  styleLabel: string;
  confidence?: number;
  reason?: string;
  rawResponse?: string;
}

interface ParseScriptStructureOptions {
  abortSignal?: AbortSignal;
  generationMode?: ScriptGenerationMode;
  worldview?: Worldview;
  contentBrief?: ContentBrief;
  preflightReport?: StoryPreflightReport;
}

/**
 * Infer visual style from a reference image using OpenAI-compatible multimodal chat format.
 * This sends request in `/v1/chat/completions` with `image_url`.
 */
export const inferVisualStyleFromImage = async (
  imageDataOrUrl: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  language: string = 'Chinese',
  abortSignal?: AbortSignal
): Promise<VisualStyleInferenceResult> => {
  const apiKey = checkApiKey('chat', model);
  const requestModel = resolveRequestModel('chat', model);
  const apiBase = getApiBase('chat', model);
  const endpoint = '/v1/chat/completions';
  const imageUrl = normalizeImageInput(imageDataOrUrl);

  const requestBody: Record<string, unknown> = {
    model: requestModel,
    messages: [
      {
        role: 'system',
        content: 'You are a visual style classifier. Reply using strict JSON only.'
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              `Analyze the image and infer a reusable visual style prompt string.\n` +
              `The style prompt should be a concise phrase focused on style only (not scene/camera/lighting/quality controls).\n` +
              `Avoid resolution or control words like 4K, 8K, HDR, depth of field, composition, camera, scene.\n` +
              `Prefer one short phrase (Chinese <= 18 chars or English <= 12 words).\n` +
              `Also provide an optional preset suggestion using: anime, 2d-animation, 3d-animation, cyberpunk, oil-painting, live-action, or custom.\n` +
              `Reply in ${language}.\n` +
              `Return JSON only: {"stylePrompt":"...", "styleLabel":"...", "styleKeySuggestion":"...", "confidence":0-1, "reason":"..."}`
          },
          {
            type: 'image_url',
            image_url: {
              url: imageUrl
            }
          }
        ]
      }
    ],
    [getChatMaxTokensParam(requestModel)]: 300
  };
  if (!shouldOmitChatTemperature(requestModel)) {
    requestBody.temperature = 0.1;
  }

  const controller = new AbortController();
  const handleExternalAbort = () => controller.abort();
  if (abortSignal) {
    if (abortSignal.aborted) {
      controller.abort();
    } else {
      abortSignal.addEventListener('abort', handleExternalAbort);
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), 300000);

  try {
    const response = await retryOperation(async () => {
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw await parseHttpError(res);
      }
      return res;
    }, 2, 1200, controller.signal);

    const data = await response.json();
    const responseText = toChatMessageText(data?.choices?.[0]?.message?.content);

    let parsed: any = {};
    try {
      parsed = parseJsonWithRecovery(responseText, {});
    } catch {
      parsed = {};
    }

    const stylePromptRaw =
      String(
        parsed?.stylePrompt ||
        parsed?.prompt ||
        parsed?.visualStylePrompt ||
        parsed?.styleDescription ||
        parsed?.styleText ||
        ''
      ).trim() ||
      String(parsed?.styleLabel || parsed?.styleName || '').trim() ||
      responseText;
    const stylePrompt = sanitizeStylePrompt(stylePromptRaw);

    const styleKeyRaw = String(
      parsed?.styleKeySuggestion ||
      parsed?.styleKey ||
      parsed?.style ||
      parsed?.visualStyle ||
      ''
    ).trim();
    const styleKey = normalizeStyleKey(styleKeyRaw);

    const styleLabelCandidate =
      String(parsed?.styleLabel || parsed?.styleName || parsed?.customStyle || '').trim();
    const styleLabel =
      styleLabelCandidate ||
      (styleKey === 'custom'
        ? (stylePrompt || 'Custom style')
        : PRESET_VISUAL_STYLE_LABELS[styleKey as PresetVisualStyleKey]);

    const confidenceNum = Number(parsed?.confidence);
    const confidence = Number.isFinite(confidenceNum)
      ? Math.max(0, Math.min(confidenceNum > 1 ? confidenceNum / 100 : confidenceNum, 1))
      : undefined;

    const reason = String(parsed?.reason || '').trim() || undefined;

    return {
      stylePrompt,
      styleKeySuggestion: styleKey,
      styleLabel,
      confidence,
      reason,
      rawResponse: responseText
    };
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      if (abortSignal?.aborted) {
        throw new Error('Request cancelled');
      }
      throw new Error('Style inference timed out');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (abortSignal) {
      abortSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
};

export const parseScriptStructure = async (
  rawText: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  abortOrOptions?: AbortSignal | ParseScriptStructureOptions
): Promise<ScriptData> => {
  const options =
    abortOrOptions && typeof abortOrOptions === 'object' && 'aborted' in abortOrOptions
      ? { abortSignal: abortOrOptions as AbortSignal }
      : ((abortOrOptions as ParseScriptStructureOptions | undefined) || {});
  const abortSignal = options.abortSignal;
  const generationMode = options.generationMode || 'novel-to-storyboard';
  const preflightReport = options.preflightReport || (options.contentBrief ? runStoryPreflight(rawText, options.contentBrief) : undefined);
  // Parse every paragraph chunk before visual enrichment. Increasing a slice
  // limit still silently loses the ending and cannot fit large JSON responses.
  if (rawText.length > 12000) {
    const chunks = splitDirectorSource(rawText);
    let merged: ScriptData | undefined;
    for (const [chunkIndex, chunk] of chunks.entries()) {
      if (abortSignal?.aborted) throw new Error('Request cancelled');
      logScriptProgress(`剧本分析：长文本分块 ${chunkIndex + 1}/${chunks.length}…`);
      // Keep full-source advice when parsing individual chunks.
      const part = await parseScriptStructure(chunk, language, model, {
        ...options,
        preflightReport,
      });
      if (!part.scenes.length || !part.storyParagraphs.length) throw new Error(`第 ${chunkIndex + 1} 块未解析出剧情，请重试。`);
      if (!merged) merged = { ...part, characters: [], scenes: [], props: [], storyParagraphs: [], storyboardDrafts: [] };
      for (const character of part.characters) {
        const existing = merged.characters.find(c => c.name.trim() === character.name.trim());
        if (!existing) merged.characters.push({ ...character, id: `char-${merged.characters.length + 1}` });
      }
      for (const prop of part.props) {
        if (!merged.props.some(p => p.name.trim() === prop.name.trim())) merged.props.push({ ...prop, id: `prop-${merged.props.length + 1}` });
      }
      const sceneIds = new Map<string, string>();
      for (const scene of part.scenes) {
        const last = merged.scenes.at(-1);
        const same = last && last.location === scene.location && last.time === scene.time;
        const id = same ? last.id : `scene-${merged.scenes.length + 1}`;
        if (!same) merged.scenes.push({ ...scene, id });
        sceneIds.set(String(scene.id), id);
      }
      for (const paragraph of part.storyParagraphs) merged.storyParagraphs.push({ ...paragraph, id: merged.storyParagraphs.length + 1, sceneRefId: sceneIds.get(String(paragraph.sceneRefId))! });
      for (const draft of part.storyboardDrafts || []) merged.storyboardDrafts!.push({ ...draft, id: `draft-${merged.storyboardDrafts!.length + 1}`, order: merged.storyboardDrafts!.length + 1, sceneRefId: sceneIds.get(String(draft.sceneRefId))! });
    }
    return merged!;
  }
  const worldview = options.worldview;
  const worldviewPromptBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'structure',
    maxChars: 1800,
  });
  const wait = async (ms: number) =>
    new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | null = null;
      const timer = setTimeout(() => {
        if (abortSignal && onAbort) {
          abortSignal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, ms);
      if (abortSignal) {
        onAbort = () => {
          clearTimeout(timer);
          abortSignal.removeEventListener('abort', onAbort);
          reject(new Error(tc('请求已取消')));
        };
        abortSignal.addEventListener('abort', onAbort);
      }
    });

  const ensureNotAborted = () => {
    if (abortSignal?.aborted) {
      throw new Error(tc('请求已取消'));
    }
  };

  const normalizePropCategory = (value: string): string => {
    const raw = String(value || '').trim();
    if (!raw) return '其他';
    const dictionary = ['武器', '文件/书信', '食物/饮品', '交通工具', '装饰品', '科技设备', '其他'];
    if (dictionary.includes(raw)) return raw;
    const normalized = raw.toLowerCase();
    if (normalized.includes('weapon') || normalized.includes('武')) return '武器';
    if (normalized.includes('document') || normalized.includes('letter') || normalized.includes('文件') || normalized.includes('书信')) return '文件/书信';
    if (normalized.includes('food') || normalized.includes('drink') || normalized.includes('食') || normalized.includes('饮')) return '食物/饮品';
    if (normalized.includes('vehicle') || normalized.includes('car') || normalized.includes('车') || normalized.includes('交通')) return '交通工具';
    if (normalized.includes('decor') || normalized.includes('ornament') || normalized.includes('装饰')) return '装饰品';
    if (normalized.includes('tech') || normalized.includes('device') || normalized.includes('科技') || normalized.includes('设备')) return '科技设备';
    return '其他';
  };

  const normalizeStructure = (parsed: any): ScriptData => {
    const characters: Character[] = Array.isArray(parsed.characters)
      ? parsed.characters.map((c: any, idx: number) => ({
          id: String(c?.id ?? `char-${idx + 1}`),
          name: String(c?.name || `角色${idx + 1}`),
          gender: String(c?.gender || ''),
          age: String(c?.age || ''),
          personality: String(c?.personality || ''),
          visualPrompt: c?.visualPrompt ? String(c.visualPrompt) : undefined,
          negativePrompt: c?.negativePrompt ? String(c.negativePrompt) : undefined,
          variations: []
        }))
      : [];

    const scenes: Scene[] = Array.isArray(parsed.scenes)
      ? parsed.scenes.map((s: any, idx: number) => ({
          id: String(s?.id ?? `scene-${idx + 1}`),
          location: String(s?.location || `场景${idx + 1}`),
          time: String(s?.time || ''),
          atmosphere: String(s?.atmosphere || ''),
          visualPrompt: s?.visualPrompt ? String(s.visualPrompt) : undefined,
          negativePrompt: s?.negativePrompt ? String(s.negativePrompt) : undefined
        }))
      : [];

    const props: Prop[] = Array.isArray(parsed.props)
      ? parsed.props.map((p: any, idx: number) => ({
          id: String(p?.id ?? `prop-${idx + 1}`),
          name: String(p?.name || `道具${idx + 1}`),
          category: normalizePropCategory(String(p?.category || '其他')),
          description: String(p?.description || ''),
          visualPrompt: p?.visualPrompt ? String(p.visualPrompt) : undefined,
          negativePrompt: p?.negativePrompt ? String(p.negativePrompt) : undefined,
          status: 'pending'
        }))
      : [];

    const validSceneIds = new Set(scenes.map(scene => String(scene.id)));
    const sceneNameToId = new Map<string, string>();
    scenes.forEach(scene => {
      const key = String(scene.location || '').trim().toLowerCase();
      if (key && !sceneNameToId.has(key)) {
        sceneNameToId.set(key, String(scene.id));
      }
    });
    const firstSceneId = scenes[0]?.id || 'scene-1';

    const normalizeSceneRefId = (value: any, paragraphIndex: number): string => {
      const raw = String(value ?? '').trim();
      if (raw && validSceneIds.has(raw)) return raw;

      const byLocation = sceneNameToId.get(raw.toLowerCase());
      if (byLocation) return byLocation;

      const asNumber = Number(raw);
      if (Number.isFinite(asNumber) && scenes.length > 0) {
        const idx = Math.min(Math.max(Math.floor(asNumber) - 1, 0), scenes.length - 1);
        return scenes[idx].id;
      }

      if (scenes.length > 0) {
        return scenes[Math.min(paragraphIndex, scenes.length - 1)].id;
      }
      return firstSceneId;
    };

    const storyParagraphsRaw = Array.isArray(parsed.storyParagraphs) ? parsed.storyParagraphs : [];
    const storyParagraphs = storyParagraphsRaw.length > 0
      ? storyParagraphsRaw.map((p: any, idx: number) => ({
          id: Number.isFinite(Number(p?.id)) ? Number(p.id) : idx + 1,
          text: String(p?.text || '').trim(),
          sceneRefId: normalizeSceneRefId(p?.sceneRefId, idx)
        })).filter((p: any) => p.text.length > 0)
      : [];

    const storyboardDraftsRaw = Array.isArray(parsed.storyboardDrafts) ? parsed.storyboardDrafts : [];
    const storyboardDrafts: StoryboardDraftBlock[] = storyboardDraftsRaw.length > 0
      ? storyboardDraftsRaw
          .map((draft: any, idx: number) => ({
            id: String(draft?.id ?? `draft-${idx + 1}`),
            sceneRefId: normalizeSceneRefId(draft?.sceneRefId ?? draft?.sceneId, idx),
            order: Number.isFinite(Number(draft?.order)) ? Number(draft.order) : idx + 1,
            sourceText: String(draft?.sourceText || draft?.text || '').trim(),
            actionHint: String(draft?.actionHint || draft?.action || '').trim() || undefined,
            dialogue: String(draft?.dialogue || '').trim() || undefined,
            cameraHint: String(draft?.cameraHint || draft?.cameraMovement || '').trim() || undefined,
            characterNames: Array.isArray(draft?.characterNames)
              ? draft.characterNames.map((item: any) => String(item).trim()).filter(Boolean)
              : Array.isArray(draft?.characters)
                ? draft.characters.map((item: any) => String(item).trim()).filter(Boolean)
                : undefined,
          }))
          .filter(draft => draft.sourceText.length > 0)
          .sort((a, b) => a.order - b.order)
      : [];

    return {
      title: String(parsed.title || '未命名剧本'),
      genre: String(parsed.genre || '通用'),
      logline: String(parsed.logline || ''),
      sourceMode: generationMode,
      language,
      contentBrief: options.contentBrief,
      preflightReport,
      characters,
      scenes,
      props,
      storyParagraphs,
      storyboardDrafts,
    };
  };

  console.log('📝 parseScriptStructure 调用 - 使用模型:', model);
  logScriptProgress(tc('正在解析剧本结构...'));

  let prompt = generationMode === 'storyboard-to-storyboard'
    ? `
    Analyze the text and output a JSON object in the language: ${language}.

    The user has already written a storyboard draft. Your job is to structure it, not to rewrite or compress it.

    Tasks:
    1. Extract title, genre, logline (in ${language}).
    2. Extract characters (id, name, gender, age, personality).
    3. Extract scenes (id, location, time, atmosphere).
    4. Extract ONLY story-critical props/items that require continuity across multiple shots, or are uniquely essential to a plot beat, as (id, name, category, description).
    5. Break down the source into scene-linked paragraphs while keeping original wording as much as possible.
    6. Extract storyboardDrafts. Each storyboardDraft should correspond to one authored shot/cue block.

    Storyboard preservation rules:
    - Keep the original shot order.
    - Do NOT merge two separate shot blocks into one.
    - Preserve dialogue text as literally as possible.
    - Preserve action/task notes and camera notes as close to the source as possible.
    - If the source already uses labels such as 镜头 / 分镜 / Shot / Scene, use them as boundaries.
    - Put the full original block into sourceText.
    - actionHint should be a concise summary of the visible action in ${language}.
    - dialogue should contain the original spoken line when present; otherwise use "".
    - cameraHint should contain existing camera/lens/shot notes when present; otherwise use "".

    Prop extraction rules:
    - Include only unique, narratively important items that characters use, exchange, chase, reveal, lose, win, protect, or that directly affect the outcome of a scene.
    - Exclude background set dressing and generic environment objects: furniture, doors, windows, tables, chairs, banners, signs, decorations, common tools, stationery, art supplies, food, cups, plates, etc., unless the story explicitly centers on that exact item.
    - If an item is merely visible in the environment but not plot-relevant, do NOT include it in props.

    ${worldviewPromptBlock ? `Existing worldview continuity guide:
    ${worldviewPromptBlock}

    Worldview constraints:
    - Reuse exact existing region/location names whenever the source clearly matches them.
    - Do not invent geography, climate, cultural, or technology details that conflict with the guide.
    - Keep extracted scenes compatible with the established world.

    ` : ''}Input:
    "${rawText}"

    Output ONLY valid JSON with this structure:
    {
      "title": "string",
      "genre": "string",
      "logline": "string",
      "characters": [{"id": "string", "name": "string", "gender": "string", "age": "string", "personality": "string"}],
      "scenes": [{"id": "string", "location": "string", "time": "string", "atmosphere": "string"}],
      "props": [{"id":"string","name":"string","category":"string","description":"string"}],
      "storyParagraphs": [{"id": number, "text": "string", "sceneRefId": "string"}],
      "storyboardDrafts": [
        {
          "id": "string",
          "sceneRefId": "string",
          "order": 1,
          "sourceText": "string",
          "actionHint": "string",
          "dialogue": "string",
          "cameraHint": "string",
          "characterNames": ["string"]
        }
      ]
    }
  `
    : `
    Analyze the text and output a JSON object in the language: ${language}.
    
    Tasks:
    1. Extract title, genre, logline (in ${language}).
    2. Extract characters (id, name, gender, age, personality).
    3. Extract scenes (id, location, time, atmosphere).
    4. Extract ONLY story-critical props/items that require continuity across multiple shots, or are uniquely essential to a plot beat, as (id, name, category, description).
    5. Break down the story into paragraphs linked to scenes.

    Prop extraction rules:
    - Include only unique, narratively important items that characters use, exchange, chase, reveal, lose, win, protect, or that directly affect the outcome of a scene.
    - Exclude background set dressing and generic environment objects: furniture, doors, windows, tables, chairs, banners, signs, decorations, common tools, stationery, art supplies, food, cups, plates, etc., unless the story explicitly centers on that exact item.
    - If an item is merely visible in the environment but not plot-relevant, do NOT include it in props.
    
    ${worldviewPromptBlock ? `Existing worldview continuity guide:
    ${worldviewPromptBlock}

    Worldview constraints:
    - Reuse exact existing region/location names whenever the source clearly matches them.
    - Do not invent geography, climate, cultural, or technology details that conflict with the guide.
    - Keep extracted scenes compatible with the established world.

    ` : ''}Input:
    "${rawText}"
    
    Output ONLY valid JSON with this structure:
    {
      "title": "string",
      "genre": "string",
      "logline": "string",
      "characters": [{"id": "string", "name": "string", "gender": "string", "age": "string", "personality": "string"}],
      "scenes": [{"id": "string", "location": "string", "time": "string", "atmosphere": "string"}],
      "props": [{"id":"string","name":"string","category":"string","description":"string"}],
      "storyParagraphs": [{"id": number, "text": "string", "sceneRefId": "string"}],
      "storyboardDrafts": []
    }
  `;

  const briefContext = getContentBriefPromptContext(options.contentBrief);
  if (briefContext) prompt += `\n\n${briefContext}`;
  ensureNotAborted();
  const responseText = await retryOperation(
    () => chatCompletionStream(prompt, model, 0.7, 'json_object', 600000, undefined, abortSignal, 8192),
    3,
    2000,
    abortSignal
  );
  ensureNotAborted();

  let parsed: any = {};
  try {
    parsed = parseJsonWithRecovery(responseText, {});
  } catch (e) {
    console.error("Failed to parse script structure JSON:", e);
    parsed = {};
  }

  const structured = normalizeStructure(parsed);

  if (structured.storyParagraphs.length === 0 && structured.scenes.length > 0) {
    const fallbackParagraphs = rawText
      .split(/\n{2,}|\r\n{2,}/g)
      .map(t => t.trim())
      .filter(Boolean)
      .slice(0, 12);

    structured.storyParagraphs = fallbackParagraphs.map((text, idx) => ({
      id: idx + 1,
      text,
      sceneRefId: structured.scenes[Math.min(idx, structured.scenes.length - 1)].id
    }));
  }

  if (
    generationMode === 'storyboard-to-storyboard' &&
    (structured.storyboardDrafts || []).length === 0 &&
    structured.storyParagraphs.length > 0
  ) {
    structured.storyboardDrafts = structured.storyParagraphs.map((paragraph, idx) => ({
      id: `draft-${idx + 1}`,
      sceneRefId: paragraph.sceneRefId,
      order: idx + 1,
      sourceText: paragraph.text,
      actionHint: paragraph.text.slice(0, 120),
    }));
  }

  ensureNotAborted();
  await wait(1);
  return structured;
};

/**
 * Agent 2: Visual Prompt Enrichment
 * 基于结构化剧本生成美术指导、角色/场景/道具视觉提示词
 */
export const enrichScriptDataVisuals = async (
  scriptData: ScriptData,
  model: string = DEFAULT_CHAT_MODEL_ID,
  visualStyle: string = '3d-animation',
  language: string = '中文',
  options?: {
    onlyMissing?: boolean;
    abortSignal?: AbortSignal;
    worldview?: Worldview;
  }
): Promise<ScriptData> => {
  const onlyMissing = options?.onlyMissing ?? false;
  const abortSignal = options?.abortSignal;
  const worldview = options?.worldview;

  const ensureNotAborted = () => {
    if (abortSignal?.aborted) {
      throw new Error(tc('请求已取消'));
    }
  };

  const wait = async (ms: number) =>
    new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | null = null;
      const timer = setTimeout(() => {
        if (abortSignal && onAbort) {
          abortSignal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, ms);
      if (abortSignal) {
        onAbort = () => {
          clearTimeout(timer);
          abortSignal.removeEventListener('abort', onAbort);
          reject(new Error(tc('请求已取消')));
        };
        abortSignal.addEventListener('abort', onAbort);
      }
    });

  const cloneScriptData = (source: ScriptData): ScriptData => {
    if (typeof structuredClone === 'function') {
      return structuredClone(source);
    }
    return JSON.parse(JSON.stringify(source)) as ScriptData;
  };

  const nextData = cloneScriptData(scriptData);
  nextData.language = language || nextData.language || '中文';
  nextData.visualStyle = visualStyle || nextData.visualStyle || '3d-animation';

  const genre = nextData.genre || "通用";
  const characters = nextData.characters || [];
  const scenes = nextData.scenes || [];
  const props = nextData.props || [];

  console.log("🎨 正在为角色、场景和道具生成视觉提示词...", `风格: ${nextData.visualStyle}`);
  logScriptProgress(tc('正在生成角色/场景/道具视觉提示词（风格：{{visualStyle}}）...', {
    visualStyle: nextData.visualStyle,
  }));

  ensureNotAborted();
  let artDirection: ArtDirection | undefined = nextData.artDirection;
  if (!artDirection) {
    try {
      artDirection = await generateArtDirection(
        nextData.title || '未命名剧本',
        genre,
        nextData.logline || '',
        characters.map(c => ({ name: c.name, gender: c.gender, age: c.age, personality: c.personality })),
        scenes.map(s => ({ location: s.location, time: s.time, atmosphere: s.atmosphere })),
        nextData.visualStyle || '3d-animation',
        nextData.language || language,
        model,
        worldview,
        abortSignal,
        nextData.contentBrief
      );
      nextData.artDirection = artDirection;
      console.log("✅ 全局美术指导文档生成完成，风格关键词:", artDirection.moodKeywords.join(', '));
    } catch (e) {
      console.error("⚠️ 全局美术指导文档生成失败，将使用默认风格:", e);
    }
  }

  ensureNotAborted();
  const missingCharacterIndexes = characters
    .map((char, idx) => ({ idx, missing: !char.visualPrompt }))
    .filter(entry => (onlyMissing ? entry.missing : true))
    .map(entry => entry.idx);

  const shouldBatchGenerateCharacters =
    missingCharacterIndexes.length > 0 &&
    !onlyMissing &&
    !!artDirection;

  if (shouldBatchGenerateCharacters) {
    try {
      await wait(1200);
      const batchResults = await generateAllCharacterPrompts(
        characters,
        artDirection!,
        genre,
        nextData.visualStyle || '3d-animation',
        nextData.language || language,
        model,
        worldview,
        abortSignal
      );

      for (let i = 0; i < characters.length; i++) {
        if (batchResults[i]?.visualPrompt) {
          characters[i].visualPrompt = batchResults[i].visualPrompt;
          characters[i].negativePrompt = batchResults[i].negativePrompt;
        }
      }
    } catch (e) {
      console.error("批量角色提示词生成失败，回退到逐个生成模式:", e);
    }
  }

  const sceneIndexes = scenes
    .map((scene, idx) => ({ idx, missing: !scene.visualPrompt }))
    .filter(entry => (onlyMissing ? entry.missing : true))
    .map(entry => entry.idx);

  const propIndexes = props
    .map((prop, idx) => ({ idx, missing: !prop.visualPrompt }))
    .filter(entry => (onlyMissing ? entry.missing : true))
    .map(entry => entry.idx);

  type VisualPromptTask = {
    label: string;
    generate: () => Promise<{ visualPrompt: string; negativePrompt: string }>;
    apply: (result: { visualPrompt: string; negativePrompt: string }) => void;
    onError: (error: unknown) => void;
  };

  const visualTasks: VisualPromptTask[] = [];

  for (const idx of missingCharacterIndexes) {
    if (characters[idx].visualPrompt) continue;
    visualTasks.push({
      label: tc('角色：{{name}}', { name: characters[idx].name }),
      generate: () =>
        generateVisualPrompts(
          'character',
          characters[idx],
          genre,
          model,
          nextData.visualStyle || '3d-animation',
          nextData.language || language,
          artDirection,
          worldview,
          abortSignal
        ),
      apply: (prompts) => {
        characters[idx].visualPrompt = prompts.visualPrompt;
        characters[idx].negativePrompt = prompts.negativePrompt;
      },
      onError: (error) => {
        console.error(`Failed to generate visual prompt for character ${characters[idx].name}:`, error);
      }
    });
  }

  for (const idx of sceneIndexes) {
    visualTasks.push({
      label: tc('场景：{{name}}', { name: scenes[idx].location }),
      generate: () =>
        generateVisualPrompts(
          'scene',
          scenes[idx],
          genre,
          model,
          nextData.visualStyle || '3d-animation',
          nextData.language || language,
          artDirection,
          worldview,
          abortSignal
        ),
      apply: (prompts) => {
        scenes[idx].visualPrompt = prompts.visualPrompt;
        scenes[idx].negativePrompt = prompts.negativePrompt;
      },
      onError: (error) => {
        console.error(`Failed to generate visual prompt for scene ${scenes[idx].location}:`, error);
      }
    });
  }

  for (const idx of propIndexes) {
    visualTasks.push({
      label: tc('道具：{{name}}', { name: props[idx].name }),
      generate: () =>
        generateVisualPrompts(
          'prop',
          props[idx],
          genre,
          model,
          nextData.visualStyle || '3d-animation',
          nextData.language || language,
          artDirection,
          worldview,
          abortSignal
        ),
      apply: (prompts) => {
        props[idx].visualPrompt = prompts.visualPrompt;
        props[idx].negativePrompt = prompts.negativePrompt;
      },
      onError: (error) => {
        console.error(`Failed to generate visual prompt for prop ${props[idx].name}:`, error);
      }
    });
  }

  if (visualTasks.length > 0) {
    const concurrency = Math.min(VISUAL_PROMPT_CONCURRENCY, Math.max(1, visualTasks.length));
    logScriptProgress(tc('检测到 {{count}} 个独立视觉提示词任务，已启用并发生成（并发 {{concurrency}}）...', {
      count: visualTasks.length,
      concurrency,
    }));

    await executeInConcurrentBatches(
      visualTasks,
      async (task) => {
        ensureNotAborted();
        console.log(`  Generating visual prompt: ${task.label}`);
        logScriptProgress(tc('生成视觉提示词：{{label}}', { label: task.label }));

        try {
          const prompts = await task.generate();
          task.apply(prompts);
        } catch (error) {
          task.onError(error);
        }
      },
      {
        concurrency,
        batchGapMs: VISUAL_PROMPT_BATCH_GAP_MS,
        taskStaggerMs: VISUAL_PROMPT_TASK_STAGGER_MS,
        wait,
        beforeEachBatch: ensureNotAborted,
        beforeEachTask: ensureNotAborted,
      }
    );
  }

  console.log('✅ 视觉提示词生成完成！');
  logScriptProgress(tc('视觉提示词生成完成'));
  return nextData;
};

/**
 * Agent 1 & 2: Script Structuring & Breakdown
 * 解析原始文本并完成视觉提示词增强
 */
export const parseScriptToData = async (
  rawText: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  visualStyle: string = '3d-animation',
  generationMode: ScriptGenerationMode = 'novel-to-storyboard',
  contentBrief?: ContentBrief
): Promise<ScriptData> => {
  console.log('📝 parseScriptToData 调用 - 使用模型:', model, '视觉风格:', visualStyle);
  const startTime = Date.now();

  try {
    const preflightReport = contentBrief ? runStoryPreflight(rawText, contentBrief) : undefined;
    const structured = await parseScriptStructure(rawText, language, model, {
      generationMode,
      contentBrief,
      preflightReport,
    });
    const enriched = await enrichScriptDataVisuals(structured, model, visualStyle, language);
    enriched.contentQualityReport = assessContentQuality(enriched);

    addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'script-parse-' + Date.now(),
      resourceName: enriched.title || tc('剧本解析'),
      status: 'success',
      model: model,
      prompt: rawText.substring(0, 200) + '...',
      duration: Date.now() - startTime
    });

    return enriched;
  } catch (error: any) {
    addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'script-parse-' + Date.now(),
      resourceName: tc('剧本解析'),
      status: 'failed',
      model: model,
      prompt: rawText.substring(0, 200) + '...',
      error: error.message,
      duration: Date.now() - startTime
    });
    throw error;
  }
};

// ============================================
// 分镜生成
// ============================================

interface GenerateShotListOptions {
  abortSignal?: AbortSignal;
  generationMode?: ScriptGenerationMode;
  previousScriptData?: ScriptData | null;
  previousShots?: Shot[];
  reuseUnchangedScenes?: boolean;
  enableQualityCheck?: boolean;
  promptTemplates?: PromptTemplateConfig;
  worldview?: Worldview;
  rawScript?: string;
  /** Internal escape hatch for deterministic fallback during director rollout. */
  skipDirectorAgent?: boolean;
}

// Keep version=1 so ShotExecution does not mislabel this deterministic pass as AI V2 scoring.
const SCRIPT_STAGE_QUALITY_SCHEMA_VERSION = 1;

const isAbortSignalLike = (value: unknown): value is AbortSignal => {
  return !!value && typeof value === 'object' && 'aborted' in (value as Record<string, unknown>);
};

const clampScore = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, Math.round(value)));
};

const normalizeMatchText = (value: string): string => {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const hashText = (value: string): string => {
  const raw = String(value || '');
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash) ^ raw.charCodeAt(i);
  }
  return `${(hash >>> 0).toString(16)}-${raw.length}`;
};

const compactInlineText = (value?: string | null): string =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const truncateInlineText = (value: string, maxChars: number): string => {
  const normalized = compactInlineText(value);
  if (normalized.length <= maxChars) return normalized;
  return normalized.slice(0, maxChars).trim();
};

const uniqueNonEmptyTexts = (values: Array<string | null | undefined>, maxItems?: number): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const normalized = compactInlineText(value);
    const key = normalizeMatchText(normalized);
    if (!normalized || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
    if (maxItems && result.length >= maxItems) {
      break;
    }
  }
  return result;
};

const normalizeStringArrayField = (value: unknown, maxItems: number): string[] => {
  if (!Array.isArray(value)) return [];
  return uniqueNonEmptyTexts(
    value
      .map((item) => (typeof item === 'string' ? item : ''))
      .filter(Boolean),
    maxItems
  );
};

const buildContinuitySeed = (plan?: SceneContinuityPlan | null): string => {
  if (!plan) return '';
  return [
    compactInlineText(plan.carryOver),
    compactInlineText(plan.transitionIn),
    compactInlineText(plan.entryState),
    compactInlineText(plan.coreBeat),
    compactInlineText(plan.emotionalShift),
    ...(plan.mustShow || []).map((item) => compactInlineText(item)),
    compactInlineText(plan.exitState),
    compactInlineText(plan.transitionOut),
    ...(plan.avoidRepeats || []).map((item) => compactInlineText(item)),
  ]
    .filter(Boolean)
    .join(' | ');
};

const buildSceneReuseSignature = (input: {
  scene: Scene;
  actionText: string;
  shotsPerScene: number;
  generationMode: ScriptGenerationMode;
  visualStyle: string;
  language: string;
  model: string;
  artDirectionSeed?: string;
  continuitySeed?: string;
}): string => {
  const normalizedScene = [
    normalizeMatchText(input.scene.location),
    normalizeMatchText(input.scene.time),
    normalizeMatchText(input.scene.atmosphere),
  ].join('|');
  const normalizedAction = normalizeMatchText(input.actionText).slice(0, 1200);
  const payload = [
    normalizedScene,
    hashText(normalizedAction),
    input.shotsPerScene,
    input.generationMode,
    normalizeMatchText(input.visualStyle),
    normalizeMatchText(input.language),
    normalizeMatchText(input.model),
    hashText(normalizeMatchText(input.artDirectionSeed || '')),
    hashText(normalizeMatchText(input.continuitySeed || '')),
  ].join('::');
  return `scene-${hashText(payload)}`;
};

const buildAssetIdRemap = <T extends { id: string; name: string }>(
  fromItems: T[] = [],
  toItems: T[] = []
): Map<string, string> => {
  const result = new Map<string, string>();
  const toIdSet = new Set(toItems.map(item => String(item.id)));
  const toByName = new Map<string, string>();
  for (const item of toItems) {
    const key = normalizeMatchText(item.name);
    if (key && !toByName.has(key)) {
      toByName.set(key, String(item.id));
    }
  }

  for (const item of fromItems) {
    const fromId = String(item.id);
    if (toIdSet.has(fromId)) {
      result.set(fromId, fromId);
      continue;
    }
    const mappedByName = toByName.get(normalizeMatchText(item.name));
    if (mappedByName) {
      result.set(fromId, mappedByName);
    }
  }
  return result;
};

const remapIds = (
  ids: unknown,
  idRemap: Map<string, string>,
  validIds: Set<string>
): string[] => {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const sourceId = String(raw);
    const mapped = idRemap.get(sourceId) || sourceId;
    if (!validIds.has(mapped) || seen.has(mapped)) continue;
    seen.add(mapped);
    result.push(mapped);
  }
  return result;
};

const buildSceneParagraphMap = (scriptData: ScriptData): Map<string, string[]> => {
  const result = new Map<string, string[]>();
  const validSceneIds = new Set((scriptData.scenes || []).map(scene => String(scene.id)));

  for (const paragraph of scriptData.storyParagraphs || []) {
    const sceneId = String(paragraph?.sceneRefId || '').trim();
    const text = String(paragraph?.text || '').trim();
    if (!sceneId || !text || !validSceneIds.has(sceneId)) continue;
    if (!result.has(sceneId)) {
      result.set(sceneId, []);
    }
    result.get(sceneId)!.push(text);
  }

  return result;
};

const buildSceneStoryboardDraftMap = (scriptData: ScriptData): Map<string, StoryboardDraftBlock[]> => {
  const result = new Map<string, StoryboardDraftBlock[]>();
  const validSceneIds = new Set((scriptData.scenes || []).map(scene => String(scene.id)));

  for (const draft of scriptData.storyboardDrafts || []) {
    const sceneId = String(draft?.sceneRefId || '').trim();
    if (!sceneId || !validSceneIds.has(sceneId)) continue;
    if (!result.has(sceneId)) {
      result.set(sceneId, []);
    }
    result.get(sceneId)!.push(draft);
  }

  result.forEach((items) => {
    items.sort((a, b) => a.order - b.order);
  });

  return result;
};

type SceneActionSource = 'direct' | 'semantic' | 'neighbor' | 'global' | 'none';

type SceneActionResolution = {
  text: string;
  source: SceneActionSource;
};

type SceneContinuityPassContext = {
  scene: Scene;
  sceneId: string;
  sceneIndex: number;
  shotsPerScene: number;
  sceneEstimatedDurationSeconds: number;
  actionText: string;
  actionSource: SceneActionSource;
  draftContext: string;
};

const splitNarrativeUnits = (text: string): string[] => {
  return String(text || '')
    .split(/[\r\n]+|[。！？!?；;…]+/u)
    .map(item => item.trim())
    .filter(Boolean);
};

const estimateDialogueBeats = (text: string): number => {
  const source = String(text || '');
  const quotedSegments = source.match(/[“"『「][^”"』」\n]{1,80}[”"』」]/gu)?.length || 0;
  const speakerLines = source.match(/(^|\n)\s*[^\n：:]{1,12}[：:][^\n]{1,60}/gu)?.length || 0;
  return quotedSegments + speakerLines;
};

const buildFallbackContinuityPlan = (
  contexts: SceneContinuityPassContext[]
): SceneContinuityPlan[] => {
  return contexts.map((context, index) => {
    const units = splitNarrativeUnits(context.actionText);
    const previousUnits = index > 0 ? splitNarrativeUnits(contexts[index - 1].actionText) : [];
    const nextUnits = index < contexts.length - 1 ? splitNarrativeUnits(contexts[index + 1].actionText) : [];
    const openingAnchor = units[0] || `${context.scene.location}的当前状态`;
    const closingAnchor = units[units.length - 1] || openingAnchor;
    const mustShow = uniqueNonEmptyTexts(
      [
        units[0],
        units[Math.min(1, Math.max(0, units.length - 1))],
        units[Math.min(2, Math.max(0, units.length - 1))],
      ],
      3
    );

    return {
      sceneId: context.sceneId,
      sceneIndex: context.sceneIndex,
      carryOver: previousUnits.length > 0 ? truncateInlineText(previousUnits[previousUnits.length - 1], 90) : '',
      transitionIn: previousUnits.length > 0
        ? truncateInlineText(`承接上一场结果后进入：${openingAnchor}`, 110)
        : truncateInlineText(`用第一个镜头建立${context.scene.location}的局面`, 110),
      entryState: truncateInlineText(openingAnchor, 90),
      coreBeat: truncateInlineText(units.slice(0, Math.max(1, Math.min(context.shotsPerScene, 2))).join(' / ') || openingAnchor, 120),
      emotionalShift: units.length >= 2
        ? truncateInlineText(`${units[0]} -> ${units[units.length - 1]}`, 100)
        : '',
      mustShow,
      exitState: truncateInlineText(closingAnchor, 90),
      transitionOut: nextUnits.length > 0
        ? truncateInlineText(`最后一个镜头要把观众带向：${nextUnits[0]}`, 110)
        : truncateInlineText(`用动作结果收束${context.scene.location}这场戏`, 110),
      avoidRepeats: uniqueNonEmptyTexts(
        [
          units[0] ? `不要反复重拍：${units[0]}` : '',
          mustShow[0] ? `不要把“${mustShow[0]}”拆成多条近义镜头` : '',
          context.shotsPerScene <= 2 ? '避免重复建立镜头和空泛反应镜头' : '避免连续两条镜头描述同一动作结果',
        ],
        3
      ),
    };
  });
};

const normalizeContinuityPlan = (
  raw: unknown,
  contexts: SceneContinuityPassContext[]
): SceneContinuityPlan[] => {
  const fallback = buildFallbackContinuityPlan(contexts);
  const rawScenes = Array.isArray((raw as any)?.scenes)
    ? (raw as any).scenes
    : Array.isArray(raw)
      ? (raw as any[])
      : [];
  const rawBySceneId = new Map<string, any>();
  const rawBySceneIndex = new Map<number, any>();

  rawScenes.forEach((item: any) => {
    const sceneId = compactInlineText(item?.sceneId);
    const sceneIndex = Number(item?.sceneIndex);
    if (sceneId) {
      rawBySceneId.set(sceneId, item);
    }
    if (Number.isFinite(sceneIndex)) {
      rawBySceneIndex.set(sceneIndex, item);
    }
  });

  return fallback.map((base) => {
    const rawItem =
      rawBySceneId.get(base.sceneId) ||
      rawBySceneIndex.get(base.sceneIndex) ||
      {};

    return {
      sceneId: base.sceneId,
      sceneIndex: base.sceneIndex,
      carryOver: truncateInlineText(String(rawItem?.carryOver || base.carryOver || ''), 110),
      transitionIn: truncateInlineText(String(rawItem?.transitionIn || base.transitionIn || ''), 120),
      entryState: truncateInlineText(String(rawItem?.entryState || base.entryState || ''), 100),
      coreBeat: truncateInlineText(String(rawItem?.coreBeat || base.coreBeat || ''), 140),
      emotionalShift: truncateInlineText(String(rawItem?.emotionalShift || base.emotionalShift || ''), 100),
      mustShow: uniqueNonEmptyTexts(
        [
          ...normalizeStringArrayField(rawItem?.mustShow, 3),
          ...(base.mustShow || []),
        ],
        3
      ),
      exitState: truncateInlineText(String(rawItem?.exitState || base.exitState || ''), 100),
      transitionOut: truncateInlineText(String(rawItem?.transitionOut || base.transitionOut || ''), 120),
      avoidRepeats: uniqueNonEmptyTexts(
        [
          ...normalizeStringArrayField(rawItem?.avoidRepeats, 3),
          ...(base.avoidRepeats || []),
        ],
        3
      ),
    };
  });
};

const buildSceneContinuityPromptBlock = (plan?: SceneContinuityPlan | null): string => {
  if (!plan) return '';

  const mustShow = uniqueNonEmptyTexts(plan.mustShow || [], 3);
  const avoidRepeats = uniqueNonEmptyTexts(plan.avoidRepeats || [], 3);
  const lines = [
    '=== SCENE CONTINUITY PLAN (HIGHEST PRIORITY) ===',
    plan.carryOver ? `Carry-over from previous scene: ${plan.carryOver}` : '',
    plan.transitionIn ? `Scene opening transition: ${plan.transitionIn}` : '',
    plan.entryState ? `Entry state: ${plan.entryState}` : '',
    plan.coreBeat ? `Core beat to advance: ${plan.coreBeat}` : '',
    plan.emotionalShift ? `Emotional shift: ${plan.emotionalShift}` : '',
    mustShow.length > 0 ? `Must show: ${mustShow.join(' | ')}` : '',
    plan.exitState ? `Exit state: ${plan.exitState}` : '',
    plan.transitionOut ? `Transition out: ${plan.transitionOut}` : '',
    avoidRepeats.length > 0 ? `Avoid repeats: ${avoidRepeats.join(' | ')}` : '',
    'Distinctness rules:',
    '- Every shot must advance to a NEW visible beat, not a paraphrase of the previous shot.',
    '- If two shots cover the same event, they must serve different functions: setup, action, reaction, result, or transition.',
    '- Do not restate the same gesture, reaction, or action result in multiple shots unless the later shot reveals genuinely new information.',
  ];

  return `\n\n${lines.filter(Boolean).join('\n')}`;
};

const createSceneActionResolver = (data: ScriptData) => {
  const sceneIdOrder = data.scenes.map(scene => String(scene.id));
  const directParagraphMap = new Map<string, string[]>();
  (data.storyParagraphs || []).forEach(paragraph => {
    const key = String(paragraph.sceneRefId || '');
    if (!directParagraphMap.has(key)) {
      directParagraphMap.set(key, []);
    }
    const text = String(paragraph.text || '').trim();
    if (text) {
      directParagraphMap.get(key)!.push(text);
    }
  });

  const tokenizeForMatch = (value: string): string[] => {
    const normalized = String(value || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
      .trim();
    if (!normalized) return [];
    const segments = normalized.split(/\s+/g).filter(Boolean);
    const tokens = new Set<string>(segments);
    for (const segment of segments) {
      if (/^[\u4e00-\u9fff]+$/u.test(segment) && segment.length > 1) {
        for (let i = 0; i < segment.length - 1; i += 1) {
          tokens.add(segment.slice(i, i + 2));
        }
      }
    }
    return Array.from(tokens);
  };

  const paragraphSceneScore = (paragraphText: string, scene: Scene): number => {
    const sceneQuery = `${scene.location} ${scene.time} ${scene.atmosphere}`.trim();
    const sceneTokens = tokenizeForMatch(sceneQuery);
    const paraTokens = tokenizeForMatch(paragraphText);
    if (sceneTokens.length === 0 || paraTokens.length === 0) return 0;

    const paraSet = new Set(paraTokens);
    const overlap = sceneTokens.filter(token => paraSet.has(token)).length;
    const overlapRatio = overlap / Math.max(1, sceneTokens.length);
    const containsLocation = paragraphText.includes(scene.location) ? 0.3 : 0;
    const containsTime = scene.time && paragraphText.includes(scene.time) ? 0.15 : 0;
    return overlapRatio + containsLocation + containsTime;
  };

  return (scene: Scene, sceneIndex: number): SceneActionResolution => {
    const directParagraphs = (directParagraphMap.get(String(scene.id)) || []).filter(Boolean);
    if (directParagraphs.length > 0) {
      return { text: directParagraphs.join('\n'), source: 'direct' };
    }

    const allParagraphs = (data.storyParagraphs || [])
      .map(item => String(item.text || '').trim())
      .filter(Boolean);
    if (allParagraphs.length === 0) {
      return { text: '', source: 'none' };
    }

    const semanticCandidates = allParagraphs
      .map(text => ({ text, score: paragraphSceneScore(text, scene) }))
      .filter(entry => entry.score >= 0.18)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    if (semanticCandidates.length > 0) {
      return { text: semanticCandidates.map(entry => entry.text).join('\n'), source: 'semantic' };
    }

    const neighborTexts: string[] = [];
    for (let i = sceneIndex - 1; i >= 0; i -= 1) {
      const prevSceneId = sceneIdOrder[i];
      const texts = (directParagraphMap.get(prevSceneId) || []).filter(Boolean);
      if (texts.length > 0) {
        neighborTexts.push(texts.slice(-2).join('\n'));
        break;
      }
    }
    for (let i = sceneIndex + 1; i < sceneIdOrder.length; i += 1) {
      const nextSceneId = sceneIdOrder[i];
      const texts = (directParagraphMap.get(nextSceneId) || []).filter(Boolean);
      if (texts.length > 0) {
        neighborTexts.push(texts.slice(0, 2).join('\n'));
        break;
      }
    }
    if (neighborTexts.length > 0) {
      return { text: neighborTexts.join('\n'), source: 'neighbor' };
    }

    return { text: allParagraphs.slice(0, 2).join('\n'), source: 'global' };
  };
};

const buildSceneShotPlan = (
  scriptData: ScriptData,
  requestedTotalShotsNeeded: number,
  targetSeconds: number,
  shotDurationSeconds: number,
  generationMode: ScriptGenerationMode
): { plan: number[]; totalShotsNeeded: number; summary: string; isCompressed: boolean } => {
  const scenes = scriptData.scenes || [];
  if (scenes.length === 0) {
    return {
      plan: [],
      totalShotsNeeded: 0,
      summary: tc('未检测到可分配镜头的场景。'),
      isCompressed: false,
    };
  }

  if (generationMode === 'storyboard-to-storyboard') {
    const storyboardDraftMap = buildSceneStoryboardDraftMap(scriptData);
    const actualDraftCount = scenes.reduce(
      (sum, scene) => sum + (storyboardDraftMap.get(String(scene.id)) || []).length,
      0
    );
    const draftDrivenPlan = scenes.map((scene) => {
      const authoredCount = (storyboardDraftMap.get(String(scene.id)) || []).length;
      return authoredCount > 0 ? authoredCount : 0;
    });
    const preservedShotCount = draftDrivenPlan.reduce((sum, count) => sum + count, 0);

    if (actualDraftCount > 0) {
      const estimatedDurationSeconds = preservedShotCount * shotDurationSeconds;
      const durationNote = estimatedDurationSeconds > targetSeconds
        ? tc('，按当前单镜估算约 {{estimatedDurationSeconds}}s，已高于目标时长 {{targetSeconds}}s', {
            estimatedDurationSeconds,
            targetSeconds,
          })
        : '';

      return {
        plan: draftDrivenPlan,
        totalShotsNeeded: preservedShotCount,
        summary: tc('高级创作模式：检测到已写分镜 {{count}} 条，生成时将优先按原稿镜头数保留{{durationNote}}', {
          count: actualDraftCount,
          durationNote,
        }),
        isCompressed: false,
      };
    }
  }

  const paragraphMap = buildSceneParagraphMap(scriptData);
  const guaranteedShots = Math.min(requestedTotalShotsNeeded, scenes.length);
  const extraBudget = Math.max(0, requestedTotalShotsNeeded - guaranteedShots);

  const sceneMetrics = scenes.map((scene, index) => {
    const narrativeText = (paragraphMap.get(String(scene.id)) || []).join('\n').trim();
    const fallbackText = `${scene.location} ${scene.time} ${scene.atmosphere}`.trim();
    const effectiveText = narrativeText || fallbackText;
    const compactLength = effectiveText.replace(/\s+/g, '').length;
    const narrativeUnits = splitNarrativeUnits(effectiveText).length;
    const dialogueBeats = estimateDialogueBeats(effectiveText);
    const metadataLength = `${scene.location} ${scene.time} ${scene.atmosphere}`.replace(/\s+/g, '').length;
    const score =
      1 +
      Math.min(5, compactLength / 160) +
      Math.min(2.5, narrativeUnits / 2.5) +
      Math.min(2, dialogueBeats * 0.6) +
      Math.min(1.2, metadataLength / 80);

    return {
      index,
      compactLength,
      score,
    };
  });

  const totalScore = sceneMetrics.reduce((sum, item) => sum + item.score, 0) || scenes.length;
  const rawExtraPlan = sceneMetrics.map(item => (extraBudget * item.score) / totalScore);
  const extraPlan = rawExtraPlan.map(value => Math.floor(value));
  let assignedExtras = extraPlan.reduce((sum, value) => sum + value, 0);

  const remainderOrder = sceneMetrics
    .map((item, index) => ({
      index,
      score: item.score,
      remainder: rawExtraPlan[index] - extraPlan[index],
    }))
    .sort((a, b) => b.remainder - a.remainder || b.score - a.score || a.index - b.index);

  let cursor = 0;
  while (assignedExtras < extraBudget && remainderOrder.length > 0) {
    const target = remainderOrder[cursor % remainderOrder.length];
    extraPlan[target.index] += 1;
    assignedExtras += 1;
    cursor += 1;
  }

  const plan = scenes.map((_, index) => 1 + extraPlan[index]);
  const totalNarrativeChars = sceneMetrics.reduce((sum, item) => sum + item.compactLength, 0);
  const densityPerShot = totalNarrativeChars / Math.max(1, requestedTotalShotsNeeded);
  const isCompressed = densityPerShot > 220;
  const preview = plan
    .slice(0, 10)
    .map((count, index) => tc('场景{{index}}:{{count}}镜', {
      index: index + 1,
      count,
    }))
    .join(' / ');
  const suffix = plan.length > 10 ? ` / ${tc('其余{{count}}个场景...', { count: plan.length - 10 })}` : '';

  return {
    plan,
    totalShotsNeeded: requestedTotalShotsNeeded,
    summary: tc('时长适配：目标 {{targetSeconds}}s，单镜基准 {{shotDurationSeconds}}s，预计 {{shotCount}} 镜；分配结果 {{preview}}{{suffix}}', {
      targetSeconds,
      shotDurationSeconds,
      shotCount: requestedTotalShotsNeeded,
      preview,
      suffix,
    }),
    isCompressed,
  };
};

const pickQualityCheck = (
  key: string,
  label: string,
  score: number,
  weight: number,
  details: string
): QualityCheck => ({
  key,
  label,
  score: clampScore(score, 0, 100),
  weight,
  passed: score >= 70,
  details
});

const getWeightedScore = (checks: QualityCheck[]): number => {
  const weightedSum = checks.reduce((sum, item) => sum + item.score * item.weight, 0);
  const totalWeight = checks.reduce((sum, item) => sum + item.weight, 0) || 1;
  return clampScore(weightedSum / totalWeight, 0, 100);
};

const getGrade = (score: number): ShotQualityAssessment['grade'] => {
  if (score >= 80) return 'pass';
  if (score >= 60) return 'warning';
  return 'fail';
};

const normalizeShotKeyframes = (
  shot: Shot,
  shotIndex: number,
  visualStyle: string
): Shot['keyframes'] => {
  const keyframes = Array.isArray(shot.keyframes) ? shot.keyframes : [];
  const startFrame = keyframes.find(frame => frame?.type === 'start');
  const endFrame = keyframes.find(frame => frame?.type === 'end');
  const action = String(shot.actionSummary || '镜头').trim() || '镜头';

  const startPrompt = String(startFrame?.visualPrompt || '').trim() || `${action}，起始状态，${visualStyle}风格`;
  const endPrompt = String(endFrame?.visualPrompt || '').trim() || `${action}，结束状态，${visualStyle}风格`;

  return [
    {
      ...(startFrame || {}),
      id: String(startFrame?.id || `kf-${shotIndex + 1}-start`),
      type: 'start',
      visualPrompt: startPrompt,
      status: startFrame?.status || 'pending'
    },
    {
      ...(endFrame || {}),
      id: String(endFrame?.id || `kf-${shotIndex + 1}-end`),
      type: 'end',
      visualPrompt: endPrompt,
      status: endFrame?.status || 'pending'
    }
  ];
};

const formatStoryboardDraftContext = (drafts: StoryboardDraftBlock[]): string => {
  return drafts
    .map((draft, index) =>
      [
        `Draft ${index + 1}:`,
        `sourceText: ${draft.sourceText}`,
        draft.actionHint ? `actionHint: ${draft.actionHint}` : '',
        draft.dialogue ? `dialogue: ${draft.dialogue}` : '',
        draft.cameraHint ? `cameraHint: ${draft.cameraHint}` : '',
        draft.characterNames?.length ? `characterNames: ${draft.characterNames.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');
};

const extractLabeledDraftValue = (sourceText: string, labels: string[]): string => {
  const safeSource = String(sourceText || '');
  if (!safeSource.trim()) return '';

  const escapedLabels = labels
    .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const pattern = new RegExp(`^(?:\\s*[-*#\\[\\]0-9.()（）]*)?(?:${escapedLabels})\\s*[:：]\\s*(.+)$`, 'i');

  return safeSource
    .split(/\r?\n/g)
    .map((line) => {
      const match = line.match(pattern);
      return match?.[1]?.trim() || '';
    })
    .filter(Boolean)
    .join(' / ');
};

const extractPreferredDraftAction = (draft: StoryboardDraftBlock): string => {
  const labeled = extractLabeledDraftValue(draft.sourceText, ['画面', '动作', '动作任务', '任务', 'action', 'beat', '镜头内容']);
  if (labeled) return labeled;
  if (String(draft.actionHint || '').trim()) return String(draft.actionHint || '').trim();

  const fallbackLines = String(draft.sourceText || '')
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^(对白|台词|dialogue|镜头备注|机位|运镜|camera)\s*[:：]/i.test(line))
    .filter((line) => !/^\[(分镜|镜头|shot)/i.test(line));

  return fallbackLines.join(' / ').slice(0, 200).trim();
};

const extractPreferredDraftDialogue = (draft: StoryboardDraftBlock): string => {
  const direct = String(draft.dialogue || '').trim();
  if (direct) return direct;
  return extractLabeledDraftValue(draft.sourceText, ['对白', '台词', 'dialogue']);
};

const extractPreferredDraftCamera = (draft: StoryboardDraftBlock): string => {
  const direct = String(draft.cameraHint || '').trim();
  if (direct) return direct;
  return extractLabeledDraftValue(draft.sourceText, ['镜头备注', '机位', '景别', '运镜', 'camera', 'cameramovement', 'shot']);
};

const preserveStoryboardDraftShots = (
  shots: Array<Partial<Shot>>,
  drafts: StoryboardDraftBlock[]
): Array<Partial<Shot>> => {
  return shots.map((shot, index) => {
    const draft = drafts[index];
    if (!draft) return shot;

    const generatedAction = String(shot.actionSummary || '').trim();
    const draftAction = extractPreferredDraftAction(draft);
    const sourceText = String(draft.sourceText || '').trim();
    const draftDialogue = extractPreferredDraftDialogue(draft);
    const generatedCamera = String(shot.cameraMovement || '').trim();
    const draftCamera = extractPreferredDraftCamera(draft);

    return {
      ...shot,
      actionSummary:
        draftAction ||
        sourceText.slice(0, 160) ||
        generatedAction ||
        shot.actionSummary,
      dialogue: draftDialogue || shot.dialogue,
      cameraMovement:
        draftCamera ||
        generatedCamera ||
        shot.cameraMovement,
    };
  });
};

const assessScriptStageShotQuality = (input: {
  shot: Shot;
  previousShotInScene?: Shot;
  validCharacterIds: Set<string>;
  validPropIds: Set<string>;
  visualStyle: string;
}): ShotQualityAssessment => {
  const { shot, previousShotInScene, validCharacterIds, validPropIds, visualStyle } = input;
  const startFrame = shot.keyframes.find(frame => frame.type === 'start');
  const endFrame = shot.keyframes.find(frame => frame.type === 'end');
  const normalizedAction = normalizeMatchText(shot.actionSummary || '');
  const normalizedPrevAction = normalizeMatchText(previousShotInScene?.actionSummary || '');

  const actionScore = normalizedAction.length >= 6 ? 45 : normalizedAction.length > 0 ? 20 : 0;
  const cameraScore = String(shot.cameraMovement || '').trim() ? 30 : 0;
  const shotSizeScore = String(shot.shotSize || '').trim() ? 25 : 0;
  const requiredFieldsScore = actionScore + cameraScore + shotSizeScore;
  const requiredFieldsCheck = pickQualityCheck(
    'required-fields',
    'Required Fields',
    requiredFieldsScore,
    30,
    [
      tc('规则：actionSummary 45分 + cameraMovement 30分 + shotSize 25分'),
      `actionSummary: ${normalizedAction ? tc('已填写') : tc('缺失')}`,
      `cameraMovement: ${String(shot.cameraMovement || '').trim() ? tc('已填写') : tc('缺失')}`,
      `shotSize: ${String(shot.shotSize || '').trim() ? tc('已填写') : tc('缺失')}`,
    ].join('\n')
  );

  const hasStart = !!startFrame;
  const hasEnd = !!endFrame;
  const startPromptLength = String(startFrame?.visualPrompt || '').trim().length;
  const endPromptLength = String(endFrame?.visualPrompt || '').trim().length;
  const keyframeScore =
    (hasStart ? 30 : 0) +
    (hasEnd ? 30 : 0) +
    (startPromptLength >= 14 ? 20 : startPromptLength > 0 ? 10 : 0) +
    (endPromptLength >= 14 ? 20 : endPromptLength > 0 ? 10 : 0);
  const keyframeCheck = pickQualityCheck(
    'keyframe-structure',
    'Keyframe Structure',
    keyframeScore,
    25,
    [
      tc('规则：首尾关键帧各30分 + 首尾提示词可用性各20分'),
      tc('start frame: {{status}}，提示词长度={{length}}', {
        status: hasStart ? tc('存在') : tc('缺失'),
        length: startPromptLength,
      }),
      tc('end frame: {{status}}，提示词长度={{length}}', {
        status: hasEnd ? tc('存在') : tc('缺失'),
        length: endPromptLength,
      }),
    ].join('\n')
  );

  const invalidCharacterCount = (shot.characters || []).filter(id => !validCharacterIds.has(String(id))).length;
  const invalidPropCount = (shot.props || []).filter(id => !validPropIds.has(String(id))).length;
  const totalRefs = (shot.characters?.length || 0) + (shot.props?.length || 0);
  const referenceBase = totalRefs === 0 ? 82 : 100;
  const assetScore = Math.max(0, referenceBase - invalidCharacterCount * 45 - invalidPropCount * 30);
  const assetCheck = pickQualityCheck(
    'asset-reference',
    'Asset Reference',
    assetScore,
    20,
    [
      tc('规则：非法角色ID每个扣45分，非法道具ID每个扣30分；未绑定资产时按82分。'),
      tc('角色引用：{{count}}，非法={{invalidCount}}', {
        count: shot.characters?.length || 0,
        invalidCount: invalidCharacterCount,
      }),
      tc('道具引用：{{count}}，非法={{invalidCount}}', {
        count: shot.props?.length || 0,
        invalidCount: invalidPropCount,
      }),
    ].join('\n')
  );

  let variationScore = 100;
  if (previousShotInScene) {
    if (normalizedAction && normalizedAction === normalizedPrevAction) variationScore -= 55;
    if (normalizeMatchText(shot.cameraMovement || '') === normalizeMatchText(previousShotInScene.cameraMovement || '')) {
      variationScore -= 20;
    }
    if (normalizeMatchText(shot.shotSize || '') === normalizeMatchText(previousShotInScene.shotSize || '')) {
      variationScore -= 20;
    }
  } else {
    variationScore = 88;
  }
  const variationCheck = pickQualityCheck(
    'scene-variation',
    'Scene Variation',
    variationScore,
    15,
    [
      tc('规则：同场景相邻镜头应避免动作摘要完全重复，并保持景别/运镜节奏变化。'),
      previousShotInScene
        ? tc('上一镜头存在，比较后得分={{score}}', { score: variationScore })
        : tc('首镜头默认 88 分'),
    ].join('\n')
  );

  const avgPromptLength = (startPromptLength + endPromptLength) / 2;
  let promptRichnessScore = 35;
  if (avgPromptLength >= 60) promptRichnessScore = 100;
  else if (avgPromptLength >= 35) promptRichnessScore = 82;
  else if (avgPromptLength >= 20) promptRichnessScore = 65;
  const combinedPromptText = `${startFrame?.visualPrompt || ''} ${endFrame?.visualPrompt || ''}`.toLowerCase();
  const styleHint = String(visualStyle || '').toLowerCase();
  if (styleHint && combinedPromptText.includes(styleHint)) {
    promptRichnessScore = Math.min(100, promptRichnessScore + 8);
  }
  const promptRichnessCheck = pickQualityCheck(
    'prompt-richness',
    'Prompt Richness',
    promptRichnessScore,
    10,
    [
      tc('规则：关键帧提示词越完整越高分，包含风格关键词可加分。'),
      tc('start长度={{startLength}}，end长度={{endLength}}，均值={{averageLength}}', {
        startLength: startPromptLength,
        endLength: endPromptLength,
        averageLength: Math.round(avgPromptLength),
      }),
      styleHint
        ? tc('风格关键词 "{{styleHint}}" {{status}}', {
            styleHint,
            status: combinedPromptText.includes(styleHint) ? tc('已出现') : tc('未出现'),
          })
        : tc('未提供风格关键词'),
    ].join('\n')
  );

  const checks = [requiredFieldsCheck, keyframeCheck, assetCheck, variationCheck, promptRichnessCheck];
  const score = getWeightedScore(checks);
  const grade = getGrade(score);
  const failedLabels = checks.filter(item => !item.passed).map(item => item.label);
  const failedLabelSeparator = i18n.resolvedLanguage?.startsWith('en') ? ', ' : '、';
  const summary = failedLabels.length > 0
    ? `${grade === 'fail' ? tc('风险较高') : tc('建议优化')}：${failedLabels.join(failedLabelSeparator)}`
    : tc('结构与一致性检查通过。');

  return {
    version: SCRIPT_STAGE_QUALITY_SCHEMA_VERSION,
    score,
    grade,
    generatedAt: Date.now(),
    checks,
    summary
  };
};

const getShotDistinctnessHint = (shot: Shot, shotIndex: number, shotCount: number): string => {
  const shotSize = String(shot.shotSize || '').toLowerCase();
  if (shotIndex === 0) {
    return '建立当前场景起点和人物位置';
  }
  if (shotIndex === shotCount - 1) {
    return '明确动作结果并给下一场留出口';
  }
  const phaseHint = shotIndex === 1
    ? '推进新的动作节点'
    : shotIndex === 2
      ? '补足对方反应或关键细节'
      : '交代动作后的新结果或空间变化';
  if (String(shot.dialogue || '').trim()) {
    return `切到新的说话动作或听者反应，${phaseHint}`;
  }
  if (/extreme close|close|ecu|cu|特写|近景/u.test(shotSize)) {
    return `聚焦新的表情变化或关键细节，${phaseHint}`;
  }
  if (/wide|long|全景|远景/u.test(shotSize)) {
    return `交代新的空间关系和人物调度，${phaseHint}`;
  }
  return phaseHint;
};

const areActionSummariesTooSimilar = (left: string, right: string): boolean => {
  const normalizedLeft = normalizeMatchText(left);
  const normalizedRight = normalizeMatchText(right);
  if (!normalizedLeft || !normalizedRight) return false;
  if (normalizedLeft === normalizedRight) return true;
  if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)) return true;

  const leftTokens = normalizedLeft.split(' ').filter((token) => token.length >= 2);
  const rightTokens = normalizedRight.split(' ').filter((token) => token.length >= 2);
  if (leftTokens.length === 0 || rightTokens.length === 0) return false;

  const rightSet = new Set(rightTokens);
  const overlap = leftTokens.filter((token) => rightSet.has(token)).length;
  return overlap / Math.max(1, Math.min(leftTokens.length, rightTokens.length)) >= 0.75;
};

const buildDistinctActionSummary = (input: {
  shot: Shot;
  shotIndex: number;
  shotCount: number;
  previousShotInScene?: Shot;
  sceneContinuity?: SceneContinuityPlan;
  usedContinuityKeys: Set<string>;
}): string => {
  const {
    shot,
    shotIndex,
    shotCount,
    previousShotInScene,
    sceneContinuity,
    usedContinuityKeys,
  } = input;

  const candidateAnchors = uniqueNonEmptyTexts(
    [
      sceneContinuity?.transitionIn,
      sceneContinuity?.entryState,
      sceneContinuity?.coreBeat,
      ...(sceneContinuity?.mustShow || []),
      sceneContinuity?.emotionalShift,
      sceneContinuity?.exitState,
      sceneContinuity?.transitionOut,
    ],
    10
  );

  for (const anchor of candidateAnchors) {
    const anchorKey = normalizeMatchText(anchor);
    if (!anchorKey) continue;
    if (usedContinuityKeys.has(anchorKey)) continue;
    if (anchorKey === normalizeMatchText(previousShotInScene?.actionSummary || '')) continue;
    if (anchorKey === normalizeMatchText(shot.actionSummary || '')) continue;
    usedContinuityKeys.add(anchorKey);
    return truncateInlineText(anchor, 120);
  }

  const baseAction = compactInlineText(shot.actionSummary) ||
    compactInlineText(sceneContinuity?.coreBeat) ||
    `镜头 ${shotIndex + 1} 推进`;
  const distinctnessHint = getShotDistinctnessHint(shot, shotIndex, shotCount);
  return truncateInlineText(`${baseAction}，${distinctnessHint}`, 120);
};

const repairShotForScriptStage = (input: {
  shot: Shot;
  shotIndex: number;
  visualStyle: string;
  usedActionKeys: Set<string>;
  validCharacterIds: Set<string>;
  validPropIds: Set<string>;
  sceneContinuity?: SceneContinuityPlan;
  sceneShotIndex: number;
  sceneShotCount: number;
  usedContinuityKeys: Set<string>;
  previousShotInScene?: Shot;
  forcePromptRewrite?: boolean;
}): Shot => {
  const {
    shot,
    shotIndex,
    visualStyle,
    usedActionKeys,
    validCharacterIds,
    validPropIds,
    sceneContinuity,
    sceneShotIndex,
    sceneShotCount,
    usedContinuityKeys,
    previousShotInScene,
    forcePromptRewrite = false
  } = input;
  const actionFallback = tc('镜头 {{index}} 推进', { index: shotIndex + 1 });
  let actionSummary = String(shot.actionSummary || '').trim() || actionFallback;
  const normalizedAction = normalizeMatchText(actionSummary);
  let shouldRewritePrompts = forcePromptRewrite;
  const repeatsPreviousShot =
    !!previousShotInScene &&
    areActionSummariesTooSimilar(actionSummary, previousShotInScene.actionSummary || '');
  if ((normalizedAction && usedActionKeys.has(normalizedAction)) || repeatsPreviousShot) {
    actionSummary = buildDistinctActionSummary({
      shot: {
        ...shot,
        actionSummary,
      },
      shotIndex: sceneShotIndex,
      shotCount: sceneShotCount,
      previousShotInScene,
      sceneContinuity,
      usedContinuityKeys,
    });
    shouldRewritePrompts = true;
  }
  usedActionKeys.add(normalizeMatchText(actionSummary));

  const cameraMovement = String(shot.cameraMovement || '').trim() || 'Static Shot';
  const shotSize = String(shot.shotSize || '').trim() || 'Medium Shot';

  const characters = Array.from(
    new Set(
      (shot.characters || [])
        .map(id => String(id))
        .filter(id => validCharacterIds.has(id))
    )
  );
  const props = Array.from(
    new Set(
      (shot.props || [])
        .map(id => String(id))
        .filter(id => validPropIds.has(id))
    )
  );

  const keyframes = normalizeShotKeyframes({ ...shot, actionSummary }, shotIndex, visualStyle);
  if (shouldRewritePrompts || String(keyframes[0]?.visualPrompt || '').trim().length < 12) {
    keyframes[0].visualPrompt = `${actionSummary}，起始构图，主体清晰，${visualStyle}风格，光影明确`;
  }
  if (shouldRewritePrompts || String(keyframes[1]?.visualPrompt || '').trim().length < 12) {
    keyframes[1].visualPrompt = `${actionSummary}，结束构图，动作收束，${visualStyle}风格，镜头节奏完整`;
  }

  return {
    ...shot,
    actionSummary,
    cameraMovement,
    shotSize,
    characters,
    props,
    keyframes
  };
};

const applyScriptStageQualityPipeline = (
  shots: Shot[],
  scriptData: ScriptData,
  validCharacterIds: Set<string>,
  validPropIds: Set<string>,
  visualStyle: string
): Shot[] => {
  const previousByScene = new Map<string, Shot>();
  const usedActionKeysByScene = new Map<string, Set<string>>();
  const usedContinuityKeysByScene = new Map<string, Set<string>>();
  const sceneContinuityByScene = new Map<string, SceneContinuityPlan>(
    (scriptData.continuityPlan || []).map((item) => [String(item.sceneId), item])
  );
  const sceneShotCountByScene = new Map<string, number>();
  const sceneShotIndexByScene = new Map<string, number>();

  shots.forEach((shot) => {
    const sceneId = String(shot.sceneId || '');
    sceneShotCountByScene.set(sceneId, (sceneShotCountByScene.get(sceneId) || 0) + 1);
  });

  const repairedShots = shots.map((shot, index) => {
    const sceneId = String(shot.sceneId || '');
    const usedActionKeys = usedActionKeysByScene.get(sceneId) || new Set<string>();
    const usedContinuityKeys = usedContinuityKeysByScene.get(sceneId) || new Set<string>();
    if (!usedActionKeysByScene.has(sceneId)) {
      usedActionKeysByScene.set(sceneId, usedActionKeys);
    }
    if (!usedContinuityKeysByScene.has(sceneId)) {
      usedContinuityKeysByScene.set(sceneId, usedContinuityKeys);
    }

    const sceneShotIndex = sceneShotIndexByScene.get(sceneId) || 0;
    sceneShotIndexByScene.set(sceneId, sceneShotIndex + 1);
    const previousShot = previousByScene.get(sceneId);

    let candidate = repairShotForScriptStage({
      shot,
      shotIndex: index,
      visualStyle,
      usedActionKeys,
      validCharacterIds,
      validPropIds,
      sceneContinuity: sceneContinuityByScene.get(sceneId),
      sceneShotIndex,
      sceneShotCount: sceneShotCountByScene.get(sceneId) || 1,
      usedContinuityKeys,
      previousShotInScene: previousShot,
      forcePromptRewrite: false
    });

    let assessment = assessScriptStageShotQuality({
      shot: candidate,
      previousShotInScene: previousShot,
      validCharacterIds,
      validPropIds,
      visualStyle
    });

    const requiredFieldsPassed = assessment.checks.find(item => item.key === 'required-fields')?.passed;
    const keyframePassed = assessment.checks.find(item => item.key === 'keyframe-structure')?.passed;
    if (assessment.grade === 'fail' || !requiredFieldsPassed || !keyframePassed) {
      candidate = repairShotForScriptStage({
        shot: candidate,
        shotIndex: index,
        visualStyle,
        usedActionKeys,
        validCharacterIds,
        validPropIds,
        sceneContinuity: sceneContinuityByScene.get(sceneId),
        sceneShotIndex,
        sceneShotCount: sceneShotCountByScene.get(sceneId) || 1,
        usedContinuityKeys,
        previousShotInScene: previousShot,
        forcePromptRewrite: true
      });
      assessment = assessScriptStageShotQuality({
        shot: candidate,
        previousShotInScene: previousShot,
        validCharacterIds,
        validPropIds,
        visualStyle
      });
    }

    const withAssessment: Shot = {
      ...candidate,
      qualityAssessment: assessment
    };
    previousByScene.set(sceneId, withAssessment);
    return withAssessment;
  });

  const warnings = repairedShots.filter(shot => shot.qualityAssessment?.grade === 'warning').length;
  const fails = repairedShots.filter(shot => shot.qualityAssessment?.grade === 'fail').length;
  logScriptProgress(`分镜质量校验完成：${repairedShots.length}条（warning ${warnings}，fail ${fails}）`);

  return repairedShots;
};

/**
 * 生成分镜列表
 * 根据剧本数据和目标时长，为每个场景生成适量的分镜头
 */
const generateLegacyShotList = async (
  scriptData: ScriptData,
  model: string = DEFAULT_CHAT_MODEL_ID,
  abortOrOptions?: AbortSignal | GenerateShotListOptions
): Promise<Shot[]> => {
  const options: GenerateShotListOptions = isAbortSignalLike(abortOrOptions)
    ? { abortSignal: abortOrOptions }
    : (abortOrOptions || {});
  const abortSignal = options.abortSignal;
  const generationMode = options.generationMode || scriptData.sourceMode || 'novel-to-storyboard';
  const previousScriptData = options.previousScriptData || null;
  const previousShots = Array.isArray(options.previousShots) ? options.previousShots : [];
  const enableQualityCheck = options.enableQualityCheck !== false;
  const promptTemplates = options.promptTemplates || resolvePromptTemplateConfig();
  const worldview = options.worldview;
  const shouldReuseUnchangedScenes =
    !!options.reuseUnchangedScenes &&
    !!previousScriptData &&
    previousShots.length > 0;

  console.log('🎬 generateShotList 调用 - 使用模型:', model, '视觉风格:', scriptData.visualStyle);
  logScriptProgress('正在生成分镜列表...');
  const overallStartTime = Date.now();

  const ensureNotAborted = () => {
    if (abortSignal?.aborted) {
      throw new Error(tc('请求已取消'));
    }
  };

  const wait = async (ms: number) =>
    new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | null = null;
      const timer = setTimeout(() => {
        if (abortSignal && onAbort) {
          abortSignal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, ms);
      if (abortSignal) {
        onAbort = () => {
          clearTimeout(timer);
          abortSignal.removeEventListener('abort', onAbort);
          reject(new Error(tc('请求已取消')));
        };
        abortSignal.addEventListener('abort', onAbort);
      }
    });

  if (!scriptData.scenes || scriptData.scenes.length === 0) {
    return [];
  }

  const lang = scriptData.language || '中文';
  const visualStyle = scriptData.visualStyle || '3d-animation';
  const stylePrompt = getStylePrompt(visualStyle);
  const artDir = scriptData.artDirection;
  const storyboardDraftMap = buildSceneStoryboardDraftMap(scriptData);

  if (!Array.isArray(scriptData.scenes) || scriptData.scenes.length === 0) {
    logScriptProgress('未检测到可用场景，已跳过分镜生成。');
    return [];
  }

  const targetDurationStr = scriptData.targetDuration || '60s';
  const targetSeconds = parseDurationToSeconds(targetDurationStr) || 60;
  const activeVideoModel = getPreferredVideoModel();
  const requestedPlanningDuration = Number(scriptData.planningShotDuration);
  const shotDurationSeconds = Math.max(
    1,
    (Number.isFinite(requestedPlanningDuration) && requestedPlanningDuration > 0
      ? requestedPlanningDuration
      : Number(activeVideoModel?.params?.defaultDuration) || 8)
  );
  // Lock a planning baseline so later per-shot model changes do not silently drift count logic.
  scriptData.planningShotDuration = shotDurationSeconds;
  const roughShotCount = Math.max(1, Math.round(targetSeconds / shotDurationSeconds));
  const scenesCount = scriptData.scenes.length;
  const requestedTotalShotsNeeded = Math.max(roughShotCount, scenesCount);
  const {
    plan: sceneShotPlan,
    totalShotsNeeded,
    summary: sceneShotPlanSummary,
    isCompressed
  } = buildSceneShotPlan(
    scriptData,
    requestedTotalShotsNeeded,
    targetSeconds,
    shotDurationSeconds,
    generationMode
  );
  if (isCompressed) {
    logScriptProgress('检测到剧情信息量相对目标时长偏紧，系统会优先保留主情节并压缩次要信息。');
  }
  logScriptProgress(sceneShotPlanSummary);
  const sceneShotRanges = sceneShotPlan.map((count, idx) => {
    const start = sceneShotPlan.slice(0, idx).reduce((sum, value) => sum + value, 0) + 1;
    const end = start + Math.max(0, count) - 1;
    return { start, end, count: Math.max(0, count) };
  });

  const getSceneNameForLog = (scene: Scene, index: number): string => {
    const location = String(scene.location || '')
      .replace(/\s+/g, ' ')
      .trim();
    return location || `场景${index + 1}`;
  };

  const getShotRangeLabelForLog = (sceneIndex: number): string => {
    const range = sceneShotRanges[sceneIndex];
    if (!range || range.count <= 0) {
      return `分镜 0/${totalShotsNeeded}`;
    }
    if (range.count === 1) {
      return `分镜 ${range.start}/${totalShotsNeeded}`;
    }
    return `分镜 ${range.start}-${range.end}/${totalShotsNeeded}`;
  };

  const getSceneProgressLabel = (scene: Scene, sceneIndex: number): string => {
    return `${getShotRangeLabelForLog(sceneIndex)}（场景 ${sceneIndex + 1}：${getSceneNameForLog(scene, sceneIndex)}）`;
  };

  let completedShotCount = 0;
  const logShotSceneCompletion = (
    scene: Scene,
    sceneIndex: number,
    producedShots: number,
    mode: 'generated' | 'reused' | 'fallback'
  ) => {
    completedShotCount = Math.min(totalShotsNeeded, completedShotCount + Math.max(0, producedShots));
    const modeLabel = mode === 'reused'
      ? '复用完成'
      : mode === 'fallback'
        ? '兜底补齐完成'
        : '生成完成';
    logScriptProgress(`${modeLabel}：${getSceneProgressLabel(scene, sceneIndex)}，当前进度 ${completedShotCount}/${totalShotsNeeded}`);
  };

  const validCharacterIds = new Set((scriptData.characters || []).map(c => String(c.id)));
  const validPropIds = new Set((scriptData.props || []).map(p => String(p.id)));
  const characterIdRemap = buildAssetIdRemap(previousScriptData?.characters || [], scriptData.characters || []);
  const propIdRemap = buildAssetIdRemap(previousScriptData?.props || [], scriptData.props || []);

  const resolveSceneActionText = createSceneActionResolver(scriptData);
  const resolvePreviousSceneActionText = previousScriptData
    ? createSceneActionResolver(previousScriptData)
    : null;
  const sceneContinuityContexts: SceneContinuityPassContext[] = scriptData.scenes.map((scene, sceneIndex) => {
    const actionResolution = resolveSceneActionText(scene, sceneIndex);
    const sceneDrafts = storyboardDraftMap.get(String(scene.id)) || [];
    const draftContext = formatStoryboardDraftContext(sceneDrafts).slice(0, 1800);
    const authoredFallback = sceneDrafts.map((draft) => draft.sourceText).join('\n').trim();
    const fallbackNarrative = `${scene.location} ${scene.time} ${scene.atmosphere}`.trim();
    const actionText = truncateInlineText(
      actionResolution.text || authoredFallback || fallbackNarrative,
      2200
    );
    const shotsPerScene = Math.max(0, sceneShotPlan[sceneIndex] ?? 1);

    return {
      scene,
      sceneId: String(scene.id),
      sceneIndex,
      shotsPerScene,
      sceneEstimatedDurationSeconds: Math.max(shotDurationSeconds, shotsPerScene * shotDurationSeconds),
      actionText,
      actionSource: actionResolution.source,
      draftContext,
    };
  });
  const continuityContextKey = hashText(
    sceneContinuityContexts
      .map((context) => [
        context.sceneId,
        context.sceneIndex,
        context.shotsPerScene,
        context.sceneEstimatedDurationSeconds,
        normalizeMatchText(context.scene.location),
        normalizeMatchText(context.scene.time),
        normalizeMatchText(context.scene.atmosphere),
        normalizeMatchText(context.actionText),
        normalizeMatchText(context.draftContext),
      ].join('::'))
      .join('||')
  );
  const hasReusableContinuityPlan =
    Array.isArray(scriptData.continuityPlan) &&
    scriptData.continuityPlan.length === sceneContinuityContexts.length &&
    scriptData.generationMeta?.continuityKey === continuityContextKey &&
    sceneContinuityContexts.every((context) =>
      scriptData.continuityPlan!.some((item) => String(item.sceneId) === context.sceneId)
    );

  const generateSceneContinuityPlan = async (): Promise<SceneContinuityPlan[]> => {
    const fallbackPlan = buildFallbackContinuityPlan(sceneContinuityContexts);
    const continuityPromptPayload = sceneContinuityContexts.map((context, index) => ({
      sceneId: context.sceneId,
      sceneIndex: context.sceneIndex,
      location: context.scene.location,
      time: context.scene.time,
      atmosphere: context.scene.atmosphere,
      shotsPerScene: context.shotsPerScene,
      sceneEstimatedDurationSeconds: context.sceneEstimatedDurationSeconds,
      actionSource: context.actionSource,
      actionText: context.actionText,
      draftContext: context.draftContext,
      previousSceneAction: index > 0 ? sceneContinuityContexts[index - 1].actionText : '',
      nextSceneAction: index < sceneContinuityContexts.length - 1 ? sceneContinuityContexts[index + 1].actionText : '',
    }));
    const continuityPrompt = `Act as a narrative continuity planner and storyboard supervisor.
Language for Text Output: ${lang}.

Create a compact scene-by-scene continuity plan BEFORE shot generation.

Goals:
1. Preserve clear cause-and-effect flow from scene to scene.
2. Tell the opening shot of each scene what it must carry over from the previous scene.
3. Tell the closing shot of each scene what result it must hand off to the next scene.
4. Keep each scene's core beat distinct from neighboring scenes.
5. Prevent repeated shots: do not describe the same visible beat multiple times in different wording.

Rules:
- Keep the output order exactly aligned to the input order.
- Use concrete, filmable language instead of abstract commentary.
- Each scene must have one dominant "coreBeat".
- "mustShow" must contain 1-3 visible moments, actions, or state changes.
- "avoidRepeats" must call out 1-3 repeated actions, reactions, or staging patterns to avoid within that scene.
- Keep every field concise: short phrase, not paragraph.
- Preserve authored storyboard intent whenever draftContext exists.

Input scenes:
${JSON.stringify(continuityPromptPayload, null, 2)}

Return ONLY valid JSON:
{
  "scenes": [
    {
      "sceneId": "string",
      "sceneIndex": 0,
      "carryOver": "string",
      "transitionIn": "string",
      "entryState": "string",
      "coreBeat": "string",
      "emotionalShift": "string",
      "mustShow": ["string"],
      "exitState": "string",
      "transitionOut": "string",
      "avoidRepeats": ["string"]
    }
  ]
}`;
    const continuityStartTime = Date.now();

    try {
      logScriptProgress('正在生成剧情连贯性规划...');
      ensureNotAborted();
      const continuityResponse = await retryOperation(
        () => chatCompletionStream(continuityPrompt, model, 0.4, 'json_object', 600000, undefined, abortSignal, 8192),
        2,
        2000,
        abortSignal
      );
      const parsed = parseJsonWithRecovery<any>(continuityResponse, { scenes: [] });
      const normalizedPlan = normalizeContinuityPlan(parsed, sceneContinuityContexts);
      addRenderLogWithTokens({
        type: 'script-parsing',
        resourceId: `continuity-plan-${Date.now()}`,
        resourceName: '剧情连贯性规划',
        status: 'success',
        model,
        prompt: continuityPrompt.substring(0, 200) + '...',
        duration: Date.now() - continuityStartTime,
      });
      return normalizedPlan;
    } catch (error: any) {
      console.warn('⚠️ 连贯性规划生成失败，将回退到启发式规划：', error);
      const continuityErrorTime = Date.now();
      addRenderLogWithTokens({
        type: 'script-parsing',
        resourceId: `continuity-plan-${Date.now()}`,
        resourceName: '剧情连贯性规划',
        status: 'failed',
        model,
        prompt: continuityPrompt.substring(0, 200) + '...',
        error: error?.message || String(error),
        duration: continuityErrorTime - continuityStartTime,
      });
      return fallbackPlan;
    }
  };

  const continuityPlan = hasReusableContinuityPlan
    ? normalizeContinuityPlan({ scenes: scriptData.continuityPlan || [] }, sceneContinuityContexts)
    : await generateSceneContinuityPlan();
  scriptData.continuityPlan = continuityPlan;
  scriptData.generationMeta = {
    ...(scriptData.generationMeta || {}),
    continuityKey: continuityContextKey,
    generatedAt: Date.now(),
  };
  const continuityPlanByScene = new Map<string, SceneContinuityPlan>(
    continuityPlan.map((item) => [String(item.sceneId), item])
  );
  if (hasReusableContinuityPlan) {
    logScriptProgress('复用已有剧情连贯性规划。');
  }

  const createFallbackShotsForScene = (
    scene: Scene,
    count: number,
    sceneText: string,
    seedShot?: any
  ): Shot[] => {
    const safeCount = Math.max(0, count);
    if (safeCount === 0) return [];

    const sceneSummary = sceneText.replace(/\s+/g, ' ').trim().slice(0, 220);
    const baseAction = String(seedShot?.actionSummary || sceneSummary || `${scene.location}场景推进`).trim();
    const baseMovement = String(seedShot?.cameraMovement || 'Static Shot').trim() || 'Static Shot';
    const baseShotSize = String(seedShot?.shotSize || 'Medium Shot').trim() || 'Medium Shot';
    const baseCharacters = Array.isArray(seedShot?.characters)
      ? seedShot.characters.map((c: any) => String(c)).filter((id: string) => validCharacterIds.has(id))
      : [];
    const baseProps = Array.isArray(seedShot?.props)
      ? seedShot.props.map((p: any) => String(p)).filter((id: string) => validPropIds.has(id))
      : [];

    return Array.from({ length: safeCount }, (_, idx) => {
      const sequence = idx + 1;
      const actionSummary = `${baseAction}（补足镜头 ${sequence}）`;
      return {
        id: `fallback-${scene.id}-${Date.now()}-${sequence}`,
        sceneId: String(scene.id),
        actionSummary,
        dialogue: '',
        cameraMovement: baseMovement,
        shotSize: baseShotSize,
        characters: baseCharacters,
        props: baseProps,
        keyframes: [
          {
            id: `fallback-kf-${scene.id}-${sequence}-start`,
            type: 'start',
            visualPrompt: `${actionSummary}，起始状态，${visualStyle}风格`,
            status: 'pending'
          },
          {
            id: `fallback-kf-${scene.id}-${sequence}-end`,
            type: 'end',
            visualPrompt: `${actionSummary}，结束状态，${visualStyle}风格`,
            status: 'pending'
          }
        ]
      } as Shot;
    });
  };

  const artDirectionBlock = artDir ? `
      ⚠️ GLOBAL ART DIRECTION (MANDATORY for ALL visualPrompt fields):
      ${artDir.consistencyAnchors}
      Color Palette: Primary=${artDir.colorPalette.primary}, Secondary=${artDir.colorPalette.secondary}, Accent=${artDir.colorPalette.accent}
      Color Temperature: ${artDir.colorPalette.temperature}, Saturation: ${artDir.colorPalette.saturation}
      Lighting Style: ${artDir.lightingStyle}
      Texture: ${artDir.textureStyle}
      Mood Keywords: ${artDir.moodKeywords.join(', ')}
      Character Proportions: ${artDir.characterDesignRules.proportions}
      Line/Edge Style: ${artDir.characterDesignRules.lineWeight}
      Detail Level: ${artDir.characterDesignRules.detailLevel}
` : '';
  const worldviewPromptBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'shot',
    maxChars: 1200,
  });

  const cloneShot = (shot: Shot): Shot => {
    if (typeof structuredClone === 'function') {
      return structuredClone(shot);
    }
    return JSON.parse(JSON.stringify(shot)) as Shot;
  };

  const reusableSceneBuckets = new Map<string, Shot[][]>();
  if (shouldReuseUnchangedScenes && previousScriptData && resolvePreviousSceneActionText) {
    const previousContinuityByScene = new Map<string, SceneContinuityPlan>(
      (previousScriptData.continuityPlan || []).map((item) => [normalizeSceneId(String(item.sceneId)), item])
    );
    const previousShotsByScene = new Map<string, Shot[]>();
    for (const shot of previousShots) {
      const key = normalizeSceneId(String(shot.sceneId || ''));
      if (!previousShotsByScene.has(key)) {
        previousShotsByScene.set(key, []);
      }
      previousShotsByScene.get(key)!.push(shot);
    }

    for (let index = 0; index < previousScriptData.scenes.length; index += 1) {
      const previousScene = previousScriptData.scenes[index];
      const sceneShots = previousShotsByScene.get(normalizeSceneId(String(previousScene.id))) || [];
      if (sceneShots.length === 0) continue;

      const previousAction = resolvePreviousSceneActionText(previousScene, index).text;
      const signature = buildSceneReuseSignature({
        scene: previousScene,
        actionText: previousAction,
        shotsPerScene: sceneShots.length,
        generationMode: previousScriptData.sourceMode || 'novel-to-storyboard',
        visualStyle: previousScriptData.visualStyle || visualStyle,
        language: previousScriptData.language || lang,
        model: previousScriptData.shotGenerationModel || model,
        artDirectionSeed: previousScriptData.artDirection?.consistencyAnchors || '',
        continuitySeed: buildContinuitySeed(
          previousContinuityByScene.get(normalizeSceneId(String(previousScene.id)))
        ),
      });
      if (!reusableSceneBuckets.has(signature)) {
        reusableSceneBuckets.set(signature, []);
      }
      reusableSceneBuckets.get(signature)!.push(sceneShots.map(item => cloneShot(item)));
    }

    if (reusableSceneBuckets.size > 0) {
      logScriptProgress(`检测到可复用场景签名 ${reusableSceneBuckets.size} 组，生成阶段将优先复用未变场景。`);
    }
  }

  const processScene = async (scene: Scene, index: number): Promise<Shot[]> => {
    const sceneStartTime = Date.now();
    const shotsPerScene = Math.max(0, sceneShotPlan[index] ?? 1);
    const sceneEstimatedDurationSeconds = Math.max(shotDurationSeconds, shotsPerScene * shotDurationSeconds);
    const continuityContext = sceneContinuityContexts[index];
    const sceneContinuity = continuityPlanByScene.get(String(scene.id));
    const sceneBeatFocus = shotsPerScene <= 1
      ? 'Focus only on the single most important narrative beat of this scene. Compress or omit secondary business.'
      : shotsPerScene <= 2
        ? 'Focus on the 1-2 essential beats of this scene. Keep secondary information implicit instead of overpacking.'
        : 'You may cover multiple beats, but keep each shot purposeful and prioritize the strongest story turns.';
    const actionSource = resolveSceneActionText(scene, index);
    const paragraphs = actionSource.text || continuityContext?.actionText || '';
    const sceneProgressLabel = getSceneProgressLabel(scene, index);
    const sceneDrafts = storyboardDraftMap.get(String(scene.id)) || [];
    const sceneDraftContext = formatStoryboardDraftContext(sceneDrafts).slice(0, 4000);
    const preservationPromptBlock =
      generationMode === 'storyboard-to-storyboard' && sceneDrafts.length > 0
        ? `\n\n=== AUTHOR STORYBOARD PRESERVATION MODE (HIGHEST PRIORITY) ===
The user already wrote ${sceneDrafts.length} draft shot blocks for this scene.
Convert them into structured shots with MINIMAL rewriting.
Hard rules:
1. Keep the same shot order as the draft blocks.
2. Keep dialogue lines exactly as written whenever possible.
3. Keep action/task intent and camera notes whenever they exist.
4. Do NOT merge multiple draft blocks into one shot.
5. Do NOT invent new plot beats unless a required field is missing.
6. If draft count equals required shot count, preserve them one-to-one.

Draft shot blocks:
${sceneDraftContext}`
        : '';

    if (generationMode === 'storyboard-to-storyboard' && shotsPerScene === 0) {
      logScriptProgress(`高级创作模式：场景「${scene.location}」未检测到已写分镜，已跳过自动补镜`);
      return [];
    }

    if (shouldReuseUnchangedScenes && reusableSceneBuckets.size > 0) {
      const signature = buildSceneReuseSignature({
        scene,
        actionText: continuityContext?.actionText || paragraphs,
        shotsPerScene,
        generationMode,
        visualStyle,
        language: lang,
        model,
        artDirectionSeed: artDir?.consistencyAnchors || '',
        continuitySeed: buildContinuitySeed(sceneContinuity),
      });
      const candidateGroup = reusableSceneBuckets.get(signature);
      if (candidateGroup && candidateGroup.length > 0) {
        const reused = candidateGroup.shift() || [];
        const remapped = reused.map((shot) => ({
          ...shot,
          sceneId: String(scene.id),
          characters: remapIds(shot.characters, characterIdRemap, validCharacterIds),
          props: remapIds(shot.props, propIdRemap, validPropIds),
          keyframes: normalizeShotKeyframes(shot, index, visualStyle)
        }));
        logScriptProgress(`复用分镜：${sceneProgressLabel}`);
        logShotSceneCompletion(scene, index, remapped.length, 'reused');
        logScriptProgress(`场景「${scene.location}」命中增量复用，跳过AI分镜生成（复用 ${remapped.length} 条）`);
        return remapped;
      }
    }

    if (!paragraphs.trim()) {
      console.warn(`⚠️ 场景 ${index + 1} 缺少可用段落，使用兜底分镜填充 ${shotsPerScene} 条`);
      logScriptProgress(`剧情内容不足，改用兜底分镜：${sceneProgressLabel}`);
      const fallbackSceneText =
        sceneDrafts.length > 0
          ? sceneDrafts.map((draft) => draft.sourceText).join('\n')
          : continuityContext?.actionText || `${scene.location} ${scene.time} ${scene.atmosphere}`.trim();
      const fallbackShots = createFallbackShotsForScene(
        scene,
        shotsPerScene,
        fallbackSceneText
      );
      logShotSceneCompletion(scene, index, fallbackShots.length, 'fallback');
      return fallbackShots;
    }

    if (actionSource.source !== 'direct') {
      console.warn(`⚠️ 场景 ${index + 1} 使用 ${actionSource.source} 段落回填策略`);
      logScriptProgress(`场景「${scene.location}」段落映射缺失，已使用${actionSource.source}回填策略`);
    }

    const sceneAction = paragraphs.slice(0, 5000);
    const sceneWorldviewBlock = buildWorldviewPromptBlock(worldview, {
      mode: 'shot',
      sceneName: scene.location,
      maxChars: 900,
    });
    const charactersJson = JSON.stringify(
      scriptData.characters.map(c => ({ id: c.id, name: c.name, desc: c.visualPrompt || c.personality }))
    );
    const propsJson = JSON.stringify(
      (scriptData.props || []).map(p => ({ id: p.id, name: p.name, category: p.category, desc: p.description }))
    );

    const shotGenerationTemplate = withTemplateFallback(
      promptTemplates.storyboard.shotGeneration,
      DEFAULT_PROMPT_TEMPLATE_CONFIG.storyboard.shotGeneration
    );
    const promptBase = renderPromptTemplate(shotGenerationTemplate, {
      sceneIndex: index + 1,
      lang,
      stylePrompt,
      visualStyle,
      artDirectionBlock,
      sceneLocation: scene.location,
      sceneTime: scene.time,
      sceneAtmosphere: scene.atmosphere,
      sceneAction,
      actionSource: actionSource.source,
      genre: scriptData.genre,
      targetDuration: scriptData.targetDuration || 'Standard',
      activeVideoModel: activeVideoModel?.name || 'Default Video Model',
      shotDurationSeconds,
      sceneEstimatedDurationSeconds,
      sceneBeatFocus,
      totalShotsNeeded,
      shotsPerScene,
      targetSeconds,
      charactersJson,
      propsJson,
      sceneId: scene.id,
      cameraMovementReference: getStoryboardCameraMovementReference(),
      artDirectionVisualPromptConstraint: artDir
        ? ' MUST follow the Global Art Direction color palette, lighting, and mood.'
        : '',
      keyframeVisualPromptConstraint: artDir ? ' and follow Art Direction' : '',
    });
    const worldviewInstruction = sceneWorldviewBlock
      ? `\n\n=== WORLDVIEW CONTINUITY (HIGH PRIORITY) ===\n${sceneWorldviewBlock}`
      : worldviewPromptBlock
        ? `\n\n=== WORLDVIEW CONTINUITY (HIGH PRIORITY) ===\n${worldviewPromptBlock}`
        : '';
    const continuityPromptBlock = buildSceneContinuityPromptBlock(sceneContinuity);
    const briefContext = getContentBriefPromptContext(scriptData.contentBrief);
    const prompt = `${promptBase}${worldviewInstruction}${continuityPromptBlock}${preservationPromptBlock}${briefContext ? `\n\n${briefContext}` : ''}`;

    let responseText = '';
    try {
      console.log(`  📡 场景 ${index + 1} API调用 - 模型:`, model);
      logScriptProgress(`开始生成分镜：${sceneProgressLabel}`);
      ensureNotAborted();
      responseText = await retryOperation(
        () => chatCompletionStream(prompt, model, 0.5, 'json_object', 600000, undefined, abortSignal, 8192),
        3,
        2000,
        abortSignal
      );
      const parsed = parseJsonWithRecovery<any>(responseText, { shots: [] });

      const shots = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray((parsed as any).shots) ? (parsed as any).shots : []);

      let validShots = Array.isArray(shots) ? shots : [];

      if (validShots.length !== shotsPerScene) {
        console.warn(`⚠️ 场景 ${index + 1} 返回分镜数量不符：期望 ${shotsPerScene}，实际 ${validShots.length}，尝试自动纠偏...`);
        logScriptProgress(`分镜数量校正中：${sceneProgressLabel}（期望 ${shotsPerScene}，返回 ${validShots.length}）`);
        const shotRepairTemplate = withTemplateFallback(
          promptTemplates.storyboard.shotRepair,
          DEFAULT_PROMPT_TEMPLATE_CONFIG.storyboard.shotRepair
        );
        const repairPromptBase = renderPromptTemplate(shotRepairTemplate, {
          actualShots: validShots.length,
          sceneIndex: index + 1,
          sceneId: scene.id,
          shotsPerScene,
          sceneLocation: scene.location,
          sceneTime: scene.time,
          sceneAtmosphere: scene.atmosphere,
          sceneAction,
          shotDurationSeconds,
        });
        const repairPrompt = `${repairPromptBase}${worldviewInstruction}${continuityPromptBlock}${preservationPromptBlock}`;

        try {
          const repairedText = await retryOperation(
            () => chatCompletionStream(repairPrompt, model, 0.4, 'json_object', 600000, undefined, abortSignal, 8192),
            2,
            2000,
            abortSignal
          );
          const repairedParsed = parseJsonWithRecovery<any>(repairedText, { shots: [] });
          const repairedShots = Array.isArray(repairedParsed?.shots) ? repairedParsed.shots : [];
          if (repairedShots.length > 0) {
            validShots = repairedShots;
          }
        } catch (repairErr) {
          console.warn(`⚠️ 场景 ${index + 1} 分镜数量纠偏失败，将使用原始结果`, repairErr);
        }
      }

      let normalizedShots = validShots.length > shotsPerScene
        ? validShots.slice(0, shotsPerScene)
        : validShots;

      if (normalizedShots.length < shotsPerScene) {
        const missingCount = shotsPerScene - normalizedShots.length;
        const seedShot = normalizedShots[normalizedShots.length - 1];
        const fallbackShots = createFallbackShotsForScene(scene, missingCount, paragraphs, seedShot);
        normalizedShots = [...normalizedShots, ...fallbackShots];
        console.warn(`⚠️ 场景 ${index + 1} 分镜不足，已补足 ${missingCount} 条兜底分镜以满足精确数量约束`);
      }

      const preservedShots =
        generationMode === 'storyboard-to-storyboard' && sceneDrafts.length > 0
          ? preserveStoryboardDraftShots(normalizedShots, sceneDrafts)
          : normalizedShots;

      const result = preservedShots.map((s: any, shotIndex: number) => {
        const normalizedCharacters = Array.from(
          new Set(
            (Array.isArray(s?.characters) ? s.characters : [])
              .map((id: any) => String(id))
              .filter((id: string) => validCharacterIds.has(id))
          )
        );
        const normalizedProps = Array.from(
          new Set(
            (Array.isArray(s?.props) ? s.props : [])
              .map((id: any) => String(id))
              .filter((id: string) => validPropIds.has(id))
          )
        );

        return {
          ...s,
          sceneId: String(scene.id),
          characters: normalizedCharacters,
          props: normalizedProps,
          keyframes: normalizeShotKeyframes(
            {
              ...(s as Shot),
              actionSummary: String(s?.actionSummary || '').trim()
            },
            shotIndex,
            visualStyle
          )
        };
      });

      addRenderLogWithTokens({
        type: 'script-parsing',
        resourceId: `shot-gen-scene-${scene.id}-${Date.now()}`,
        resourceName: `分镜生成 - 场景${index + 1}: ${scene.location}`,
        status: 'success',
        model: model,
        prompt: prompt.substring(0, 200) + '...',
        duration: Date.now() - sceneStartTime
      });

      logShotSceneCompletion(scene, index, result.length, 'generated');
      return result;
    } catch (e: any) {
      console.error(`Failed to generate shots for scene ${scene.id}`, e);
      try {
        console.error(`  ↳ sceneId=${scene.id}, sceneIndex=${index}, responseText(snippet)=`, String(responseText || '').slice(0, 500));
      } catch {
        // ignore
      }

      addRenderLogWithTokens({
        type: 'script-parsing',
        resourceId: `shot-gen-scene-${scene.id}-${Date.now()}`,
        resourceName: `分镜生成 - 场景${index + 1}: ${scene.location}`,
        status: 'failed',
        model: model,
        prompt: prompt.substring(0, 200) + '...',
        error: e.message || String(e),
        duration: Date.now() - sceneStartTime
      });

      const fallbackShots = createFallbackShotsForScene(scene, shotsPerScene, paragraphs);
      logScriptProgress(`分镜生成失败，改用兜底结果：${sceneProgressLabel}`);
      logShotSceneCompletion(scene, index, fallbackShots.length, 'fallback');
      return fallbackShots;
    }
  };

  const sceneConcurrency = Math.min(SHOT_SCENE_CONCURRENCY, Math.max(1, scriptData.scenes.length));
  if (scriptData.scenes.length > 1) {
    logScriptProgress(`检测到 ${scriptData.scenes.length} 个场景，预计生成 ${totalShotsNeeded} 个分镜，已启用并发 ${sceneConcurrency}`);
  }

  const sceneResults = await executeInConcurrentBatches(
    scriptData.scenes,
    (scene, index) => processScene(scene, index),
    {
      concurrency: sceneConcurrency,
      batchGapMs: SHOT_SCENE_BATCH_GAP_MS,
      taskStaggerMs: SHOT_SCENE_TASK_STAGGER_MS,
      wait,
      beforeEachBatch: ensureNotAborted,
      beforeEachTask: ensureNotAborted,
    }
  );
  const allShots = sceneResults.flat();

  if (allShots.length === 0) {
    throw new Error(tc('分镜生成失败：AI返回为空（可能是 JSON 结构不匹配或场景内容未被识别）。请打开控制台查看分镜生成日志。'));
  }

  const normalizedShots = allShots.map((s, idx) => ({
    ...s,
    id: `shot-${idx + 1}`,
    characters: Array.from(
      new Set(
        (Array.isArray(s.characters) ? s.characters : [])
          .map(id => String(id))
          .filter(id => validCharacterIds.has(id))
      )
    ),
    props: Array.from(
      new Set(
        (Array.isArray(s.props) ? s.props : [])
          .map(id => String(id))
          .filter(id => validPropIds.has(id))
      )
    ),
    keyframes: normalizeShotKeyframes(s, idx, visualStyle)
  }));

  const qualityCheckedShots = enableQualityCheck
    ? applyScriptStageQualityPipeline(
        normalizedShots,
        scriptData,
        validCharacterIds,
        validPropIds,
        visualStyle
      )
    : normalizedShots.map(shot => {
        if (!('qualityAssessment' in shot)) return shot;
        const { qualityAssessment, ...rest } = shot as Shot & { qualityAssessment?: ShotQualityAssessment };
        return rest as Shot;
      });
  if (!enableQualityCheck) {
    logScriptProgress('分镜质量校验已关闭，跳过自动打分与修复。');
  }
  logScriptProgress(`分镜生成完成，总耗时 ${Math.round((Date.now() - overallStartTime) / 1000)}s`);
  return qualityCheckedShots;
};

/**
 * 生成分镜列表。
 *
 * Novel-to-storyboard now uses the bounded storyboard director agent. The
 * original deterministic implementation remains available as a transparent
 * fallback so an upstream model/API failure cannot break the existing UI.
 */
export const generateShotList = async (
  scriptData: ScriptData,
  model: string = DEFAULT_CHAT_MODEL_ID,
  abortOrOptions?: AbortSignal | GenerateShotListOptions
): Promise<Shot[]> => {
  const options: GenerateShotListOptions = isAbortSignalLike(abortOrOptions)
    ? { abortSignal: abortOrOptions }
    : (abortOrOptions || {});
  const generationMode = options.generationMode || scriptData.sourceMode || 'novel-to-storyboard';

  // Authored storyboard mode must preserve the user's shot order and wording.
  // It continues to use the legacy preservation path, while novel mode gets
  // the new story-bible/beat/critic loop.
  const runLegacy = async () => {
    const shots = await generateLegacyShotList(scriptData, model, options);
    if (options.abortSignal?.aborted) throw new Error('Request cancelled');
    delete scriptData.directorQualityReport;
    delete scriptData.contentQualityReport;
    delete scriptData.storyBeats;
    delete scriptData.dialogueLines;
    return shots;
  };
  if (options.abortSignal?.aborted) throw new Error('Request cancelled');
  if (!scriptData.scenes?.length) return [];
  if (generationMode === 'storyboard-to-storyboard' || options.skipDirectorAgent) {
    return runLegacy();
  }
  // Director continuity spans scene boundaries. Reuse a completed identical
  // episode as a unit; a changed story needs a fresh global plan.
  const previous = options.previousScriptData;
  const resolvedTemplates = options.promptTemplates || resolvePromptTemplateConfig();
  const narrativeSignature = (data: ScriptData) => JSON.stringify({
    characters: data.characters, scenes: data.scenes, props: data.props,
    paragraphs: data.storyParagraphs, targetDuration: data.targetDuration,
    language: data.language, visualStyle: data.visualStyle, artDirection: data.artDirection,
    planningShotDuration: Number(data.planningShotDuration) || Number(getPreferredVideoModel()?.params?.defaultDuration) || 8,
  });
  const directorKey = hashText(JSON.stringify({
    version: 2, narrative: narrativeSignature(scriptData), rawScript: options.rawScript || '',
    model, templates: resolvedTemplates.storyboard, worldview: options.worldview,
    quality: options.enableQualityCheck !== false,
  }));
  if (options.reuseUnchangedScenes && previous?.directorQualityReport && options.previousShots?.length &&
      previous.generationMeta?.directorKey === directorKey) {
    logScriptProgress('导演流程输入未变化，复用已完成分镜。');
    scriptData.directorQualityReport = structuredClone(previous.directorQualityReport);
    scriptData.storyBeats = structuredClone(previous.storyBeats);
    scriptData.dialogueLines = structuredClone(previous.dialogueLines);
    return structuredClone(options.previousShots);
  }

  try {
    const workingData = structuredClone(scriptData);
    const requestedDuration = Number(workingData.planningShotDuration);
    workingData.planningShotDuration = Number.isFinite(requestedDuration) && requestedDuration > 0
      ? requestedDuration : Number(getPreferredVideoModel()?.params?.defaultDuration) || 8;
    const result = await runDirectorStoryboardPipeline(workingData, {
      model,
      generationMode,
      targetDuration: scriptData.targetDuration,
      rawScript: options.rawScript,
      promptTemplates: resolvedTemplates,
      worldview: options.worldview,
      abortSignal: options.abortSignal,
      maxRepairRounds: 2,
      enableQualityCheck: options.enableQualityCheck,
    });
    if (options.abortSignal?.aborted) throw new Error('Request cancelled');
    const validCharacterIds = new Set(scriptData.characters.map(c => String(c.id)));
    const validPropIds = new Set(scriptData.props.map(p => String(p.id)));
    const visualStyle = scriptData.visualStyle || '3d-animation';
    const normalizedShots = result.shots.map((shot, index) => ({
      ...shot,
      id: `shot-${index + 1}`,
      keyframes: normalizeShotKeyframes(shot, index, visualStyle),
    }));
    const previousByScene = new Map<string, Shot>();
    const finalShots = normalizedShots.map(shot => {
      const qualityAssessment = options.enableQualityCheck === false ? undefined : assessScriptStageShotQuality({
        shot, previousShotInScene: previousByScene.get(shot.sceneId), validCharacterIds, validPropIds, visualStyle,
      });
      previousByScene.set(shot.sceneId, shot);
      return qualityAssessment ? { ...shot, qualityAssessment } : shot;
    });
    scriptData.dialogueLines = workingData.dialogueLines;
    scriptData.storyBeats = workingData.storyBeats;
    scriptData.planningShotDuration = workingData.planningShotDuration;
    scriptData.directorQualityReport = workingData.directorQualityReport;
    scriptData.contentQualityReport = workingData.contentQualityReport || workingData.directorQualityReport?.contentQualityReport;
    scriptData.generationMeta = { ...scriptData.generationMeta, directorKey };
    logScriptProgress(`导演 Agent 分镜完成：${result.shots.length} 条，质检 ${result.report.score} 分`);
    return finalShots;
  } catch (error: any) {
    if (options.abortSignal?.aborted) throw error;
    console.warn('⚠️ 导演 Agent 分镜失败，回退到兼容流水线：', error);
    addRenderLogWithTokens({ type: 'script-parsing', resourceId: `director-fallback-${Date.now()}`, resourceName: '导演流程回退', status: 'failed', model, error: error?.message || String(error) });
    logScriptProgress('导演 Agent 暂不可用，已回退到兼容分镜流程。');
    return runLegacy();
  }
};

// ============================================
// 剧本续写/改写
// ============================================

interface ContinueScriptOptions {
  maxAppendChars?: number;
  maxTotalChars?: number;
  targetDuration?: string;
  worldview?: Worldview;
  contentBrief?: ContentBrief;
}

interface RewriteScriptOptions {
  maxOutputChars?: number;
  targetDuration?: string;
  worldview?: Worldview;
  contentBrief?: ContentBrief;
}

interface RewriteScriptSegmentOptions {
  targetDuration?: string;
  worldview?: Worldview;
  contentBrief?: ContentBrief;
}

const toPositiveInteger = (value?: number): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : undefined;
};

const trimByCharLimit = (text: string, maxChars?: number): string => {
  if (!maxChars) return text;
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars);
};

const resolveContinueLimits = (
  existingScript: string,
  options?: ContinueScriptOptions
): {
  existingLength: number;
  maxAppendChars: number;
  maxTotalChars?: number;
} => {
  const existingLength = existingScript.length;
  const safeMaxTotal = toPositiveInteger(options?.maxTotalChars);
  const totalBudget = safeMaxTotal !== undefined
    ? Math.max(0, safeMaxTotal - existingLength)
    : undefined;
  const requestedAppend = toPositiveInteger(options?.maxAppendChars);
  const defaultAppend = Math.max(240, Math.floor(existingLength * 0.5));
  const candidateAppend = requestedAppend ?? defaultAppend;
  const maxAppendChars = totalBudget !== undefined
    ? Math.max(0, Math.min(candidateAppend, totalBudget))
    : candidateAppend;

  return {
    existingLength,
    maxAppendChars,
    maxTotalChars: safeMaxTotal
  };
};

const buildWorldviewNarrativeConstraintText = (worldview?: Worldview): string => {
  const worldviewPromptBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'structure',
    maxChars: 1600,
  });

  if (!worldviewPromptBlock) {
    return '';
  }

  return `=== WORLDVIEW CONTINUITY (HIGH PRIORITY) ===
${worldviewPromptBlock}

Narrative continuity rules:
- Treat this worldview as canon background for plot writing.
- Reuse exact existing region and location names whenever they fit the current story beat.
- Do not contradict the established era, climate, technology level, culture, architecture, visual identity, or soundtrack mood.
- Prefer placing new scenes inside existing regions and locations before inventing new geography.
- If you must introduce a new place, make it compatible with the established worldview and anchor it to an existing region whenever possible.
- Keep continuity unless the user's explicit rewrite requirement asks for a world-setting change.`;
};

const buildDurationConstraintText = (targetDuration?: string): string => {
  const raw = String(targetDuration || '').trim();
  if (!raw) return '';

  const parsedSeconds = parseDurationToSeconds(raw);
  const normalizedDuration = parsedSeconds ? `${raw}（约 ${parsedSeconds} 秒）` : raw;
  return `目标成片时长为 ${normalizedDuration}。请主动校准故事信息量与节奏：若内容偏密，优先保留主冲突、关键转折和必要对白，压缩次要铺陈；若内容偏短，可适度补足情绪推进，但不要为了凑时长新增无关情节。`;
};

const buildContentBriefConstraintText = getContentBriefPromptContext;

/**
 * AI续写功能 - 基于已有剧本内容续写后续情节
 */
export const continueScript = async (
  existingScript: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  options?: ContinueScriptOptions
): Promise<string> => {
  console.log('✍️ continueScript 调用 - 使用模型:', model);
  const startTime = Date.now();
  const limits = resolveContinueLimits(existingScript, options);
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  if (limits.maxAppendChars <= 0) {
    throw new Error(
      `当前剧本已达到长度上限（${limits.maxTotalChars ?? limits.existingLength} 字符），请拆分为多集或精简后再续写。`
    );
  }

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
你是一位资深剧本创作者。请在充分理解下方已有剧本内容的基础上，续写后续情节。
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}

续写要求：
1. 严格保持原剧本的风格、语气、人物性格和叙事节奏，确保无明显风格断层。
2. 情节发展需自然流畅，逻辑严密，因果关系合理，避免突兀转折。
3. 有效增加戏剧冲突和情感张力，使故事更具吸引力和张力。
4. 续写内容建议控制在原有剧本长度的30%-50%，但必须小于等于 ${limits.maxAppendChars} 字符。
5. 保持剧本的原有格式，包括场景描述、人物对白、舞台指示等，确保格式一致。
6. 输出语言为：${language}，用词准确、表达流畅。
7. 仅输出续写剧本内容，不添加任何说明、前缀或后缀。
8. 若剧情信息量过大，请优先保留关键冲突并简洁推进，不要冗长铺陈。
9. 当前已有剧本长度为 ${limits.existingLength} 字符。${limits.maxTotalChars ? `续写后总长度不得超过 ${limits.maxTotalChars} 字符。` : ''}

已有剧本内容：
${existingScript}

请直接续写剧本内容。（不要包含"续写："等前缀）：
`;

  try {
    const result = await retryOperation(() => chatCompletion(prompt, model, 0.8, 4096));
    const trimmedResult = trimByCharLimit(result, limits.maxAppendChars);
    if (trimmedResult.length < result.length) {
      console.warn(`⚠️ continueScript 输出超限，已自动截断到 ${limits.maxAppendChars} 字符`);
    }
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'continue-script',
      resourceName: 'AI续写剧本',
      status: 'success',
      model,
      duration,
      prompt: existingScript.substring(0, 200) + '...'
    });

    return trimmedResult;
  } catch (error) {
    console.error('❌ 续写失败:', error);
    throw error;
  }
};

/**
 * AI续写功能（流式）
 */
export const continueScriptStream = async (
  existingScript: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  onDelta?: (delta: string) => void,
  options?: ContinueScriptOptions
): Promise<string> => {
  console.log('✍️ continueScriptStream 调用 - 使用模型:', model);
  const startTime = Date.now();
  const limits = resolveContinueLimits(existingScript, options);
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  if (limits.maxAppendChars <= 0) {
    throw new Error(
      `当前剧本已达到长度上限（${limits.maxTotalChars ?? limits.existingLength} 字符），请拆分为多集或精简后再续写。`
    );
  }

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}
你是一位资深剧本创作者。请在充分理解下方已有剧本内容的基础上，续写后续情节。

续写要求：
1. 严格保持原剧本的风格、语气、人物性格和叙事节奏，确保无明显风格断层。
2. 情节发展需自然流畅，逻辑严密，因果关系合理，避免突兀转折。
3. 有效增加戏剧冲突和情感张力，使故事更具吸引力和张力。
4. 续写内容建议控制在原有剧本长度的30%-50%，但必须小于等于 ${limits.maxAppendChars} 字符。
5. 保持剧本的原有格式，包括场景描述、人物对白、舞台指示等，确保格式一致。
6. 输出语言为：${language}，用词准确、表达流畅。
7. 仅输出续写剧本内容，不添加任何说明、前缀或后缀。
8. 若剧情信息量过大，请优先保留关键冲突并简洁推进，不要冗长铺陈。
9. 当前已有剧本长度为 ${limits.existingLength} 字符。${limits.maxTotalChars ? `续写后总长度不得超过 ${limits.maxTotalChars} 字符。` : ''}

已有剧本内容：
${existingScript}

请直接续写剧本内容。（不要包含"续写："等前缀）：
`;

  try {
    let streamedLength = 0;
    const guardedOnDelta = onDelta
      ? (delta: string) => {
          const remaining = limits.maxAppendChars - streamedLength;
          if (remaining <= 0) return;
          const safeDelta = delta.slice(0, remaining);
          if (!safeDelta) return;
          streamedLength += safeDelta.length;
          onDelta(safeDelta);
        }
      : undefined;

    const rawResult = await retryOperation(() => chatCompletionStream(prompt, model, 0.8, undefined, 600000, guardedOnDelta));
    const result = trimByCharLimit(rawResult, limits.maxAppendChars);
    if (result.length < rawResult.length) {
      console.warn(`⚠️ continueScriptStream 输出超限，已自动截断到 ${limits.maxAppendChars} 字符`);
    }
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'continue-script',
      resourceName: 'AI续写剧本（流式）',
      status: 'success',
      model,
      duration,
      prompt: existingScript.substring(0, 200) + '...'
    });

    return result;
  } catch (error) {
    console.error('❌ 续写失败（流式）:', error);
    throw error;
  }
};

/**
 * AI改写功能 - 对整个剧本进行改写
 */
export const rewriteScript = async (
  originalScript: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  options?: RewriteScriptOptions
): Promise<string> => {
  console.log('🔄 rewriteScript 调用 - 使用模型:', model);
  const startTime = Date.now();
  const maxOutputChars = toPositiveInteger(options?.maxOutputChars);
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}
你是一位顶级剧本编剧顾问，擅长提升剧本的结构、情感和戏剧张力。请对下方提供的剧本进行系统性、创造性改写，目标是使剧本在连贯性、流畅性和戏剧冲突等方面显著提升。

改写具体要求如下：

1. 保留原剧本的核心故事线和主要人物设定，不改变故事主旨。
2. 优化情节结构，确保事件发展具有清晰的因果关系，逻辑严密。
3. 增强场景之间的衔接与转换，使整体叙事流畅自然。
4. 丰富和提升人物对话，使其更具个性、情感色彩和真实感，避免生硬或刻板。
5. 强化戏剧冲突，突出人物之间的矛盾与情感张力，增加情节的吸引力和感染力。
6. 深化人物内心活动和情感描写，提升剧本的情感深度。
7. 优化整体节奏，合理分配高潮与缓和段落，避免情节拖沓或推进过快。
8. 保持或适度增加剧本内容长度，确保内容充实但不过度冗长。${maxOutputChars ? `改写后完整剧本必须小于等于 ${maxOutputChars} 字符。` : ''}
9. 严格遵循剧本格式规范，包括场景标注、人物台词、舞台指示等。
10. 输出语言为：${language}，确保语言风格与剧本类型相符。
11. 如果内容复杂，请通过精炼表达保证质量，但不得超过字数上限。

原始剧本内容如下：
${originalScript}

请根据以上要求，输出经过全面改写、结构优化、情感丰富的完整剧本文本。
`;

  try {
    const rawResult = await retryOperation(() => chatCompletion(prompt, model, 0.7, 8192));
    const result = trimByCharLimit(rawResult, maxOutputChars);
    if (result.length < rawResult.length && maxOutputChars) {
      console.warn(`⚠️ rewriteScript 输出超限，已自动截断到 ${maxOutputChars} 字符`);
    }
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'rewrite-script',
      resourceName: 'AI改写剧本',
      status: 'success',
      model,
      duration,
      prompt: originalScript.substring(0, 200) + '...'
    });

    return result;
  } catch (error) {
    console.error('❌ 改写失败:', error);
    throw error;
  }
};

/**
 * AI改写功能（流式）
 */
export const rewriteScriptStream = async (
  originalScript: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  onDelta?: (delta: string) => void,
  options?: RewriteScriptOptions
): Promise<string> => {
  console.log('🔄 rewriteScriptStream 调用 - 使用模型:', model);
  const startTime = Date.now();
  const maxOutputChars = toPositiveInteger(options?.maxOutputChars);
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}
你是一位顶级剧本编剧顾问，擅长提升剧本的结构、情感和戏剧张力。请对下方提供的剧本进行系统性、创造性改写，目标是使剧本在连贯性、流畅性和戏剧冲突等方面显著提升。

改写具体要求如下：

1. 保留原剧本的核心故事线和主要人物设定，不改变故事主旨。
2. 优化情节结构，确保事件发展具有清晰的因果关系，逻辑严密。
3. 增强场景之间的衔接与转换，使整体叙事流畅自然。
4. 丰富和提升人物对话，使其更具个性、情感色彩和真实感，避免生硬或刻板。
5. 强化戏剧冲突，突出人物之间的矛盾与情感张力，增加情节的吸引力和感染力。
6. 深化人物内心活动和情感描写，提升剧本的情感深度。
7. 优化整体节奏，合理分配高潮与缓和段落，避免情节拖沓或推进过快。
8. 保持或适度增加剧本内容长度，确保内容充实但不过度冗长。${maxOutputChars ? `改写后完整剧本必须小于等于 ${maxOutputChars} 字符。` : ''}
9. 严格遵循剧本格式规范，包括场景标注、人物台词、舞台指示等。
10. 输出语言为：${language}，确保语言风格与剧本类型相符。
11. 如果内容复杂，请通过精炼表达保证质量，但不得超过字数上限。

原始剧本内容如下：
${originalScript}

请根据以上要求，输出经过全面改写、结构优化、情感丰富的完整剧本文本。
`;

  try {
    let streamedLength = 0;
    const guardedOnDelta = onDelta
      ? (delta: string) => {
          if (!maxOutputChars) {
            onDelta(delta);
            return;
          }
          const remaining = maxOutputChars - streamedLength;
          if (remaining <= 0) return;
          const safeDelta = delta.slice(0, remaining);
          if (!safeDelta) return;
          streamedLength += safeDelta.length;
          onDelta(safeDelta);
        }
      : undefined;

    const rawResult = await retryOperation(() => chatCompletionStream(prompt, model, 0.7, undefined, 600000, guardedOnDelta));
    const result = trimByCharLimit(rawResult, maxOutputChars);
    if (result.length < rawResult.length && maxOutputChars) {
      console.warn(`⚠️ rewriteScriptStream 输出超限，已自动截断到 ${maxOutputChars} 字符`);
    }
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'rewrite-script',
      resourceName: 'AI改写剧本（流式）',
      status: 'success',
      model,
      duration,
      prompt: originalScript.substring(0, 200) + '...'
    });

    return result;
  } catch (error) {
    console.error('❌ 改写失败（流式）:', error);
    throw error;
  }
};

/**
 * AI局部改写功能 - 仅改写用户选中的片段
 */
export const rewriteScriptSegment = async (
  fullScript: string,
  selectedText: string,
  requirements: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  options?: RewriteScriptSegmentOptions
): Promise<string> => {
  console.log('🧩 rewriteScriptSegment 调用 - 使用模型:', model);
  const startTime = Date.now();
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}
你是一位顶级剧本编剧顾问。请基于上下文和改写要求，对“选中片段”进行精准改写。

硬性要求：
1. 只输出改写后的“选中片段”文本，不要输出完整剧本，不要解释说明。
2. 输出语言必须是：${language}。
3. 保持人物设定、世界观与上下文事实一致，除非改写要求明确要求改变。
4. 保持与前后文衔接自然，不出现突兀跳跃。
5. 尽量保持原片段格式（段落、台词、场景标记），除非改写要求另有指定。

【完整剧本（仅作上下文，不要整体改写）】
${fullScript.slice(0, 30000)}

【选中片段（只改写这里）】
${selectedText}

【改写要求】
${requirements}

请直接输出改写后的选中片段：
`;

  try {
    const result = await retryOperation(() => chatCompletion(prompt, model, 0.7, 4096));
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'rewrite-script-segment',
      resourceName: 'AI局部改写剧本',
      status: 'success',
      model,
      duration,
      prompt: `${requirements.substring(0, 120)}...`
    });

    return result;
  } catch (error) {
    console.error('❌ 局部改写失败:', error);
    throw error;
  }
};

/**
 * AI局部改写功能（流式）- 仅改写用户选中的片段
 */
export const rewriteScriptSegmentStream = async (
  fullScript: string,
  selectedText: string,
  requirements: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  onDelta?: (delta: string) => void,
  options?: RewriteScriptSegmentOptions
): Promise<string> => {
  console.log('🧩 rewriteScriptSegmentStream 调用 - 使用模型:', model);
  const startTime = Date.now();
  const durationConstraint = buildDurationConstraintText(options?.targetDuration);
  const worldviewConstraint = buildWorldviewNarrativeConstraintText(options?.worldview);
  const briefConstraint = buildContentBriefConstraintText(options?.contentBrief);

  const prompt = `
${worldviewConstraint ? `${worldviewConstraint}\n\n` : ''}
${briefConstraint ? `${briefConstraint}\n\n` : ''}
${durationConstraint ? `时长对齐要求：${durationConstraint}` : ''}
你是一位顶级剧本编剧顾问。请基于上下文和改写要求，对“选中片段”进行精准改写。

硬性要求：
1. 只输出改写后的“选中片段”文本，不要输出完整剧本，不要解释说明。
2. 输出语言必须是：${language}。
3. 保持人物设定、世界观与上下文事实一致，除非改写要求明确要求改变。
4. 保持与前后文衔接自然，不出现突兀跳跃。
5. 尽量保持原片段格式（段落、台词、场景标记），除非改写要求另有指定。

【完整剧本（仅作上下文，不要整体改写）】
${fullScript.slice(0, 30000)}

【选中片段（只改写这里）】
${selectedText}

【改写要求】
${requirements}

请直接输出改写后的选中片段：
`;

  try {
    const result = await retryOperation(() => chatCompletionStream(prompt, model, 0.7, undefined, 600000, onDelta));
    const duration = Date.now() - startTime;

    await addRenderLogWithTokens({
      type: 'script-parsing',
      resourceId: 'rewrite-script-segment',
      resourceName: 'AI局部改写剧本（流式）',
      status: 'success',
      model,
      duration,
      prompt: `${requirements.substring(0, 120)}...`
    });

    return result;
  } catch (error) {
    console.error('❌ 局部改写失败（流式）:', error);
    throw error;
  }
};
