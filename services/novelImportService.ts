import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import {
  chatCompletion,
  checkApiKey,
  getActiveChatModel,
  parseJsonWithRecovery,
  retryOperation,
} from './aiService';
import i18n from '../locales';
import { parseDurationToSeconds } from './durationParser';
import {
  buildNovelImportLimitMessage,
  normalizeNovelImportText,
  NOVEL_IMPORT_MAX_CHARS,
} from '../constants/novelImport';

const tc = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

export interface NovelImportEpisodeDraft {
  episodeNumber: number;
  title: string;
  summary: string;
  hook: string;
  rawScript: string;
  sourceSectionIds: string[];
}

export interface NovelImportResult {
  projectTitle: string;
  projectDescription: string;
  seriesTitle: string;
  episodes: NovelImportEpisodeDraft[];
  model: string;
  language: string;
  targetDuration: string;
  sourceSectionCount: number;
}

export interface GenerateNovelImportOptions {
  rawNovel: string;
  seriesTitle?: string;
  language?: string;
  targetDuration?: string;
  desiredEpisodeCount?: number | null;
  model?: string;
  abortSignal?: AbortSignal;
  onProgress?: (message: string) => void;
}

interface NovelSourceSection {
  id: string;
  order: number;
  title: string;
  content: string;
}

interface NovelSourceSummary {
  id: string;
  order: number;
  title: string;
  summary: string;
  keyEvents: string[];
  characters: string[];
  hook: string;
}

interface NovelSummaryNode {
  id: string;
  order: number;
  title: string;
  summary: string;
  keyEvents: string[];
  characters: string[];
  hook: string;
  sourceSectionIds: string[];
}

interface PlannedEpisode {
  episodeNumber: number;
  title: string;
  summary: string;
  hook: string;
  focus: string;
  sourceSectionIds: string[];
}

const CHAPTER_HEADING_RE =
  /^(?:第[\d一二三四五六七八九十百千万零两〇]+[章节回卷部篇集]|chapter\s+\d+|chapter\s+[ivxlcdm]+|prologue|epilogue|preface|序章|楔子|前言|尾声|番外|后记)/iu;

const MAX_EPISODE_COUNT = 24;

interface DurationGuide {
  sourceCharsPerEpisode: number;
  sectionsPerEpisode: number;
  draftRange: string;
  pacing: string;
}

interface DurationGuideAnchor {
  seconds: number;
  sourceCharsPerEpisode: number;
  sectionsPerEpisode: number;
  draftMin: number;
  draftMax: number;
}

const DURATION_GUIDE_ANCHORS: DurationGuideAnchor[] = [
  { seconds: 30, sourceCharsPerEpisode: 4500, sectionsPerEpisode: 1.2, draftMin: 1200, draftMax: 1800 },
  { seconds: 60, sourceCharsPerEpisode: 7500, sectionsPerEpisode: 2, draftMin: 2200, draftMax: 3200 },
  { seconds: 120, sourceCharsPerEpisode: 13000, sectionsPerEpisode: 3.5, draftMin: 3600, draftMax: 5200 },
  { seconds: 300, sourceCharsPerEpisode: 22000, sectionsPerEpisode: 6, draftMin: 6500, draftMax: 9000 },
];

const roundToStep = (value: number, step: number): number => Math.max(step, Math.round(value / step) * step);

const interpolateDurationGuideMetric = (
  seconds: number,
  key: keyof Pick<DurationGuideAnchor, 'sourceCharsPerEpisode' | 'sectionsPerEpisode' | 'draftMin' | 'draftMax'>
): number => {
  if (seconds <= DURATION_GUIDE_ANCHORS[0].seconds) {
    const first = DURATION_GUIDE_ANCHORS[0];
    const ratio = Math.max(0.35, seconds / first.seconds);
    return first[key] * ratio;
  }

  const lastAnchorIndex = DURATION_GUIDE_ANCHORS.length - 1;
  const last = DURATION_GUIDE_ANCHORS[lastAnchorIndex];
  if (seconds >= last.seconds) {
    const ratio = seconds / last.seconds;
    return last[key] * ratio;
  }

  for (let index = 0; index < lastAnchorIndex; index += 1) {
    const lower = DURATION_GUIDE_ANCHORS[index];
    const upper = DURATION_GUIDE_ANCHORS[index + 1];
    if (seconds >= lower.seconds && seconds <= upper.seconds) {
      const progress = (seconds - lower.seconds) / (upper.seconds - lower.seconds);
      return lower[key] + (upper[key] - lower[key]) * progress;
    }
  }

  return last[key];
};

const getDynamicDurationPacing = (seconds: number): string => {
  if (seconds <= 45) {
    return '极快节奏，聚焦单一冲突、快速反转和强钩子结尾。';
  }
  if (seconds <= 90) {
    return '快节奏，建议尽快进入核心冲突，并在结尾保留明显悬念。';
  }
  if (seconds <= 180) {
    return '中快节奏，适合完整起承转合，并保留一处明显情绪或剧情推进。';
  }
  if (seconds <= 360) {
    return '中等节奏，可以容纳更完整的人物推进和情绪铺垫，但每集仍需清晰钩子。';
  }
  return '长时长节奏，允许更充分的人物关系与世界观展开，同时每集仍需持续推进。';
};

const buildDynamicDurationGuide = (seconds: number): DurationGuide => {
  const normalizedSeconds = Math.max(15, Math.round(seconds));
  const draftMin = roundToStep(interpolateDurationGuideMetric(normalizedSeconds, 'draftMin'), 100);
  const draftMax = Math.max(
    draftMin + 200,
    roundToStep(interpolateDurationGuideMetric(normalizedSeconds, 'draftMax'), 100)
  );

  return {
    sourceCharsPerEpisode: roundToStep(interpolateDurationGuideMetric(normalizedSeconds, 'sourceCharsPerEpisode'), 100),
    sectionsPerEpisode: Number(interpolateDurationGuideMetric(normalizedSeconds, 'sectionsPerEpisode').toFixed(1)),
    draftRange: `${draftMin}-${draftMax} 字`,
    pacing: getDynamicDurationPacing(normalizedSeconds),
  };
};

const DURATION_GUIDES: Record<string, DurationGuide> = {
  '30s': {
    sourceCharsPerEpisode: 4500,
    sectionsPerEpisode: 1.2,
    draftRange: '1200-1800 字',
    pacing: '极快节奏，集中在单一冲突、反转和钩子结尾。',
  },
  '60s': {
    sourceCharsPerEpisode: 7500,
    sectionsPerEpisode: 2,
    draftRange: '2200-3200 字',
    pacing: '快节奏，适合 4-6 个场景，结尾要有明显悬念。',
  },
  '120s': {
    sourceCharsPerEpisode: 13000,
    sectionsPerEpisode: 3.5,
    draftRange: '3600-5200 字',
    pacing: '中快节奏，适合 6-8 个场景，有完整起承转合。',
  },
  '300s': {
    sourceCharsPerEpisode: 22000,
    sectionsPerEpisode: 6,
    draftRange: '6500-9000 字',
    pacing: '允许更完整的人物推进和情绪铺垫，但仍然需要分集钩子。',
  },
};

const DEFAULT_DURATION_GUIDE = DURATION_GUIDES['60s'];

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

const trimText = (value: string, maxLength: number): string => {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
};

const trimTailText = (value: string, maxLength: number): string => {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `…${normalized.slice(Math.max(0, normalized.length - maxLength + 1)).trim()}`;
};

const ensureNotAborted = (abortSignal?: AbortSignal) => {
  if (abortSignal?.aborted) {
    throw new Error('Request cancelled');
  }
};

const getDurationGuide = (targetDuration?: string): DurationGuide => {
  const normalized = String(targetDuration || '').trim();
  const exactGuide = DURATION_GUIDES[normalized];
  if (exactGuide) {
    return exactGuide;
  }

  const parsedSeconds = parseDurationToSeconds(normalized);
  if (parsedSeconds === null) {
    return DEFAULT_DURATION_GUIDE;
  }

  return buildDynamicDurationGuide(parsedSeconds);
};

const splitParagraphs = (content: string): string[] =>
  String(content || '')
    .split(/\n{2,}/g)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

const createSectionId = (index: number) => `section-${index + 1}`;
const createSummaryNodeId = (layer: number, index: number) => `summary-l${layer}-group-${index + 1}`;

const dedupeStrings = (values: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawValue of values) {
    const value = String(rawValue || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }

  return result;
};

const reindexSections = (sections: Omit<NovelSourceSection, 'id' | 'order'>[]): NovelSourceSection[] =>
  sections.map((section, index) => ({
    ...section,
    id: createSectionId(index),
    order: index + 1,
  }));

const packParagraphsIntoSections = (paragraphs: string[], targetChars: number, baseTitle: string): NovelSourceSection[] => {
  const nextSections: Omit<NovelSourceSection, 'id' | 'order'>[] = [];
  let buffer: string[] = [];
  let bufferLength = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    nextSections.push({
      title: nextSections.length === 0 ? baseTitle : `${baseTitle}（续）`,
      content: buffer.join('\n\n'),
    });
    buffer = [];
    bufferLength = 0;
  };

  for (const paragraph of paragraphs) {
    const nextLength = bufferLength + paragraph.length + (buffer.length > 0 ? 2 : 0);
    if (buffer.length > 0 && nextLength > targetChars) {
      flush();
    }
    buffer.push(paragraph);
    bufferLength += paragraph.length + (buffer.length > 1 ? 2 : 0);
  }

  flush();
  return reindexSections(nextSections);
};

const splitLongSection = (
  title: string,
  content: string,
  targetChars: number
): Omit<NovelSourceSection, 'id' | 'order'>[] => {
  const paragraphs = splitParagraphs(content);
  if (paragraphs.length <= 1 && content.length <= targetChars) {
    return [{ title, content: content.trim() }];
  }

  if (paragraphs.length === 0) {
    return [{ title, content: content.trim() }];
  }

  const chunks = packParagraphsIntoSections(paragraphs, targetChars, title);
  return chunks.map((chunk, index) => ({
    title: chunks.length > 1 ? `${title}（${index + 1}/${chunks.length}）` : title,
    content: chunk.content,
  }));
};

const splitNovelIntoSections = (
  normalizedNovel: string,
  targetCharsPerSection: number
): NovelSourceSection[] => {
  const lines = normalizedNovel.split('\n');
  const sections: Omit<NovelSourceSection, 'id' | 'order'>[] = [];
  let sawHeading = false;
  let currentTitle = '开篇';
  let currentBuffer: string[] = [];

  const flushCurrent = () => {
    const content = currentBuffer.join('\n').trim();
    if (!content) return;
    const expanded = splitLongSection(currentTitle, content, targetCharsPerSection);
    sections.push(...expanded);
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (CHAPTER_HEADING_RE.test(line)) {
      sawHeading = true;
      flushCurrent();
      currentTitle = line;
      currentBuffer = [];
      continue;
    }
    currentBuffer.push(rawLine);
  }

  flushCurrent();

  if (!sawHeading) {
    return packParagraphsIntoSections(splitParagraphs(normalizedNovel), targetCharsPerSection, '正文');
  }

  return reindexSections(sections);
};

const buildFallbackSummary = (section: NovelSourceSection): NovelSourceSummary => {
  const paragraphs = splitParagraphs(section.content);
  const summaryText = trimText(paragraphs.slice(0, 2).join(' '), 180) || trimText(section.content, 180);
  const keyEvents = paragraphs
    .slice(0, 3)
    .map((paragraph) => trimText(paragraph, 70))
    .filter(Boolean);
  const hook = trimText(paragraphs[paragraphs.length - 1] || summaryText || section.title, 80);

  return {
    id: section.id,
    order: section.order,
    title: section.title,
    summary: summaryText || section.title,
    keyEvents: keyEvents.length > 0 ? keyEvents : [section.title],
    characters: [],
    hook,
  };
};

type SummaryPromptSection = Pick<NovelSummaryNode, 'id' | 'title' | 'summary' | 'keyEvents' | 'characters' | 'hook'>;

const formatSectionSummaryPayload = (sectionSummaries: SummaryPromptSection[]): string =>
  sectionSummaries
    .map((section) => {
      const events = section.keyEvents.map((item) => `- ${item}`).join('\n');
      const characters = section.characters.length > 0 ? section.characters.join('、') : '未特别指明';
      return [
        `Node ID: ${section.id}`,
        `标题: ${section.title}`,
        `摘要: ${section.summary}`,
        `关键事件:`,
        events || '- 无',
        `涉及角色: ${characters}`,
        `钩子: ${section.hook || '无'}`,
      ].join('\n');
    })
    .join('\n\n');

const toSummaryNodes = (sectionSummaries: NovelSourceSummary[]): NovelSummaryNode[] =>
  sectionSummaries.map((section) => ({
    ...section,
    sourceSectionIds: [section.id],
  }));

const buildFallbackSummaryNode = (
  nodes: NovelSummaryNode[],
  layer: number,
  index: number
): NovelSummaryNode => {
  const firstNode = nodes[0];
  const lastNode = nodes[nodes.length - 1] || firstNode;
  const sourceSectionIds = dedupeStrings(nodes.flatMap((node) => node.sourceSectionIds));
  const mergedTitle =
    firstNode && lastNode && firstNode.title !== lastNode.title
      ? `${firstNode.title} - ${lastNode.title}`
      : firstNode?.title || `剧情阶段 ${index + 1}`;
  const keyEvents = dedupeStrings(
    nodes.flatMap((node) => node.keyEvents.map((item) => trimText(item, 70)))
  ).slice(0, 6);
  const characters = dedupeStrings(
    nodes.flatMap((node) => node.characters.map((item) => trimText(item, 24)))
  ).slice(0, 8);

  return {
    id: createSummaryNodeId(layer, index),
    order: index + 1,
    title: trimText(mergedTitle, 48) || `剧情阶段 ${index + 1}`,
    summary: trimText(nodes.map((node) => node.summary).join(' '), 220) || mergedTitle,
    keyEvents: keyEvents.length > 0 ? keyEvents : [trimText(mergedTitle, 70)],
    characters,
    hook: trimText(lastNode?.hook || lastNode?.summary || mergedTitle, 100),
    sourceSectionIds,
  };
};

const buildSummaryCompactionPrompt = (params: {
  nodes: NovelSummaryNode[];
  language: string;
  layer: number;
}): string => `
你是小说结构编辑助手。下面给出的是一组按原文顺序排列的剧情摘要节点，请把它们压缩成一个更高层的剧情阶段摘要，供后续分集规划使用。

输出语言：${params.language}
当前压缩层级：第 ${params.layer} 层

请输出严格 JSON：
{
  "title": "这个剧情阶段的短标题",
  "summary": "100-220字，概括这一组剧情如何推进",
  "keyEvents": ["事件1", "事件2", "事件3"],
  "characters": ["角色A", "角色B"],
  "hook": "这一组剧情最适合做阶段收尾悬念的点"
}

要求：
- 必须保持给定节点的原始顺序，不要改写时间线。
- "summary" 要覆盖这组剧情的起点、推进和阶段性结果，保留因果关系。
- "keyEvents" 保留 3-6 个最关键的阶段事件。
- "characters" 只保留反复影响剧情的核心人物。
- "hook" 优先提炼这组剧情最后最适合作为转折或悬念的点。

待压缩节点：
${formatSectionSummaryPayload(params.nodes)}
`.trim();

const compactSummaryGroup = async (params: {
  nodes: NovelSummaryNode[];
  layer: number;
  groupIndex: number;
  language: string;
  model: string;
  abortSignal?: AbortSignal;
}): Promise<NovelSummaryNode> => {
  const fallback = buildFallbackSummaryNode(params.nodes, params.layer, params.groupIndex);

  try {
    const responseText = await retryOperation(
      () => chatCompletion(buildSummaryCompactionPrompt(params), params.model, 0.2, 1400, 'json_object', 300000, params.abortSignal),
      2,
      1200,
      params.abortSignal
    );
    const parsed = parseJsonWithRecovery<{
      title?: string;
      summary?: string;
      keyEvents?: unknown;
      characters?: unknown;
      hook?: string;
    }>(responseText, {});
    const keyEvents = Array.isArray(parsed.keyEvents)
      ? parsed.keyEvents.map((item) => trimText(String(item || '').trim(), 70)).filter(Boolean)
      : [];
    const characters = Array.isArray(parsed.characters)
      ? parsed.characters.map((item) => trimText(String(item || '').trim(), 24)).filter(Boolean)
      : [];

    return {
      ...fallback,
      title: trimText(String(parsed.title || '').trim(), 48) || fallback.title,
      summary: trimText(String(parsed.summary || '').trim(), 220) || fallback.summary,
      keyEvents: keyEvents.length > 0 ? dedupeStrings(keyEvents).slice(0, 6) : fallback.keyEvents,
      characters: characters.length > 0 ? dedupeStrings(characters).slice(0, 8) : fallback.characters,
      hook: trimText(String(parsed.hook || '').trim(), 100) || fallback.hook,
    };
  } catch {
    return fallback;
  }
};

const compactSummaryNodes = async (params: {
  nodes: NovelSummaryNode[];
  maxNodeCount: number;
  language: string;
  model: string;
  abortSignal?: AbortSignal;
  onProgress?: (message: string) => void;
}): Promise<NovelSummaryNode[]> => {
  if (params.nodes.length <= params.maxNodeCount) {
    return params.nodes;
  }

  let currentNodes = params.nodes;
  let layer = 1;

  while (currentNodes.length > params.maxNodeCount) {
    ensureNotAborted(params.abortSignal);

    const groupSize = clamp(Math.ceil(currentNodes.length / params.maxNodeCount), 2, 6);
    const groups: NovelSummaryNode[][] = [];

    for (let index = 0; index < currentNodes.length; index += groupSize) {
      groups.push(currentNodes.slice(index, index + groupSize));
    }

    params.onProgress?.(
      layer === 1
        ? tc('正在提炼第 {{layer}} 层摘要（{{currentCount}} -> {{groupCount}}）...', {
            layer,
            currentCount: currentNodes.length,
            groupCount: groups.length,
          })
        : tc('正在压缩高层剧情脉络（第 {{layer}} 层，{{currentCount}} -> {{groupCount}}）...', {
            layer,
            currentCount: currentNodes.length,
            groupCount: groups.length,
          })
    );

    currentNodes = await runWithConcurrency(
      groups,
      2,
      async (group, index) => {
        ensureNotAborted(params.abortSignal);
        params.onProgress?.(tc('正在压缩第 {{layer}} 层剧情组 {{index}}/{{groupCount}}', {
          layer,
          index: index + 1,
          groupCount: groups.length,
        }));
        return compactSummaryGroup({
          nodes: group,
          layer,
          groupIndex: index,
          language: params.language,
          model: params.model,
          abortSignal: params.abortSignal,
        });
      }
    );

    layer += 1;
  }

  return currentNodes;
};

const expandPlannedEpisodeSourceSectionIds = (
  episodes: PlannedEpisode[],
  planningNodes: NovelSummaryNode[],
  sourceSections: NovelSourceSection[]
): PlannedEpisode[] => {
  const planningNodeMap = new Map(planningNodes.map((node) => [node.id, node]));
  const sourceOrderMap = new Map(sourceSections.map((section) => [section.id, section.order]));

  return episodes.map((episode) => {
    const expandedIds = dedupeStrings(
      episode.sourceSectionIds.flatMap((nodeId) => planningNodeMap.get(nodeId)?.sourceSectionIds || [])
    ).sort((left, right) => (sourceOrderMap.get(left) || 0) - (sourceOrderMap.get(right) || 0));

    return {
      ...episode,
      sourceSectionIds: expandedIds.length > 0 ? expandedIds : episode.sourceSectionIds,
    };
  });
};

const buildFallbackPlan = (
  sectionSummaries: NovelSummaryNode[],
  episodeCount: number
): PlannedEpisode[] => {
  const safeEpisodeCount = clamp(episodeCount, 1, Math.max(1, sectionSummaries.length));
  if (sectionSummaries.length === 0) {
    return [];
  }

  const groups: NovelSummaryNode[][] = [];

  for (let index = 0; index < safeEpisodeCount; index += 1) {
    const start = Math.floor((index * sectionSummaries.length) / safeEpisodeCount);
    const endExclusive = Math.min(
      sectionSummaries.length,
      Math.max(start + 1, Math.floor(((index + 1) * sectionSummaries.length) / safeEpisodeCount))
    );
    groups.push(sectionSummaries.slice(start, endExclusive));
  }

  return groups.map((group, index) => ({
    episodeNumber: index + 1,
    title: group[0]?.title || `第 ${index + 1} 集`,
    summary: trimText(group.map((item) => item.summary).join(' '), 220),
    hook: group[group.length - 1]?.hook || `第 ${index + 1} 集结尾抛出新悬念。`,
    focus: trimText(group.flatMap((item) => item.keyEvents).slice(0, 3).join('；'), 140) || '推进主线冲突。',
    sourceSectionIds: group.map((item) => item.id),
  }));
};

const normalizeEpisodePlan = (
  parsed: { episodes?: unknown },
  sectionSummaries: NovelSummaryNode[],
  expectedEpisodeCount: number
): PlannedEpisode[] => {
  const validSectionIds = new Set(sectionSummaries.map((section) => section.id));
  const sectionOrderMap = new Map(sectionSummaries.map((section) => [section.id, section.order]));
  const fallback = buildFallbackPlan(sectionSummaries, expectedEpisodeCount);

  if (!Array.isArray(parsed.episodes) || parsed.episodes.length === 0) {
    return fallback;
  }

  const normalized = parsed.episodes
    .map((episode: any, index: number): PlannedEpisode | null => {
      const sourceSectionIds = Array.isArray(episode?.sourceSectionIds)
        ? dedupeStrings(
            episode.sourceSectionIds
              .map((item: unknown) => String(item || '').trim())
              .filter((item: string) => validSectionIds.has(item))
          ).sort((left, right) => (sectionOrderMap.get(left) || 0) - (sectionOrderMap.get(right) || 0))
        : [];

      return {
        episodeNumber: Number.isFinite(Number(episode?.episodeNumber))
          ? clamp(Number(episode.episodeNumber), 1, MAX_EPISODE_COUNT)
          : index + 1,
        title: trimText(String(episode?.title || '').trim(), 48) || fallback[index]?.title || `第 ${index + 1} 集`,
        summary:
          trimText(String(episode?.summary || '').trim(), 220) ||
          fallback[index]?.summary ||
          `第 ${index + 1} 集剧情摘要。`,
        hook:
          trimText(String(episode?.hook || '').trim(), 100) ||
          fallback[index]?.hook ||
          `第 ${index + 1} 集在结尾制造新的悬念。`,
        focus:
          trimText(String(episode?.focus || '').trim(), 140) ||
          fallback[index]?.focus ||
          '推进主线冲突。',
        sourceSectionIds: sourceSectionIds.length > 0 ? sourceSectionIds : fallback[index]?.sourceSectionIds || [],
      };
    })
    .filter((episode): episode is PlannedEpisode => !!episode);

  if (normalized.length !== expectedEpisodeCount) {
    return fallback;
  }

  const coveredIds = dedupeStrings(normalized.flatMap((episode) => episode.sourceSectionIds));
  let previousMaxOrder = 0;

  for (const episode of normalized) {
    if (episode.sourceSectionIds.length === 0) {
      return fallback;
    }

    const firstOrder = sectionOrderMap.get(episode.sourceSectionIds[0]) || 0;
    const lastOrder = sectionOrderMap.get(episode.sourceSectionIds[episode.sourceSectionIds.length - 1]) || 0;

    if (firstOrder < previousMaxOrder) {
      return fallback;
    }

    previousMaxOrder = Math.max(previousMaxOrder, lastOrder);
  }

  if (coveredIds.length !== validSectionIds.size) {
    return fallback;
  }

  return normalized;
};

const buildDraftFallback = (
  plan: PlannedEpisode,
  sourceSummaries: NovelSourceSummary[]
): string => {
  const summaryLines = sourceSummaries
    .map((section, index) => {
      const events = section.keyEvents.slice(0, 3).map((item) => `- ${item}`).join('\n');
      return [
        `场景 ${index + 1}：${section.title}`,
        section.summary,
        events,
      ].filter(Boolean).join('\n');
    })
    .join('\n\n');

  return [
    `${plan.title}`,
    '',
    `本集主线：${plan.summary}`,
    `本集目标：${plan.focus}`,
    '',
    summaryLines,
    '',
    `结尾钩子：${plan.hook}`,
  ].join('\n');
};

const buildEpisodeContinuityContext = (params: {
  episode: PlannedEpisode;
  relatedSummaries: NovelSourceSummary[];
  previousEpisodeDraft?: NovelImportEpisodeDraft | null;
  previousEpisodePlan?: PlannedEpisode | null;
  nextEpisodePlan?: PlannedEpisode | null;
}): string => {
  const firstSummary = params.relatedSummaries[0];
  const lastSummary = params.relatedSummaries[params.relatedSummaries.length - 1];

  return [
    '连续性要求：',
    '- 开场必须先承接上一集结尾状态，不能像重开一个新故事。',
    '- 如果上一集留下悬念、目标或关系冲突，本集前 1-2 个场景要先回应。',
    '- 本集结尾要把冲突自然递交给下一集，避免生硬切断。',
    params.previousEpisodeDraft ? `上一集已生成摘要：${params.previousEpisodeDraft.summary}` : '',
    params.previousEpisodePlan ? `上一集结尾悬念：${params.previousEpisodePlan.hook}` : '',
    params.previousEpisodeDraft?.rawScript
      ? `上一集结尾片段参考：${trimTailText(params.previousEpisodeDraft.rawScript, 600)}`
      : '',
    firstSummary ? `本集开场素材重点：${firstSummary.summary}` : '',
    lastSummary ? `本集结尾素材重点：${lastSummary.hook || lastSummary.summary}` : '',
    params.nextEpisodePlan ? `下一集承接方向：${params.nextEpisodePlan.summary}` : '',
    params.nextEpisodePlan ? `下一集预埋悬念方向：${params.nextEpisodePlan.hook}` : '',
  ]
    .filter(Boolean)
    .join('\n');
};

const sliceSourceMaterialForDraft = (
  sections: NovelSourceSection[],
  sectionSummaries: NovelSourceSummary[],
  sourceSectionIds: string[],
  maxChars = 18000
): string => {
  const sectionMap = new Map(sections.map((section) => [section.id, section]));
  const summaryMap = new Map(sectionSummaries.map((section) => [section.id, section]));
  const blocks: string[] = [];
  let usedChars = 0;

  for (const sectionId of sourceSectionIds) {
    const section = sectionMap.get(sectionId);
    const summary = summaryMap.get(sectionId);
    if (!section) continue;

    const block = [
      `【${section.title}】`,
      summary ? `摘要：${summary.summary}` : '',
      summary && summary.keyEvents.length > 0 ? `关键事件：${summary.keyEvents.join('；')}` : '',
      `原文：${trimText(section.content, 7000)}`,
    ].filter(Boolean).join('\n');

    if (usedChars > 0 && usedChars + block.length > maxChars) {
      break;
    }

    blocks.push(block);
    usedChars += block.length;
  }

  return blocks.join('\n\n');
};

const runWithConcurrency = async <T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  if (items.length === 0) {
    return [];
  }

  const safeConcurrency = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: safeConcurrency }, async () => {
    while (cursor < items.length) {
      const currentIndex = cursor;
      cursor += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(runners);
  return results;
};

const buildSectionSummaryPrompt = (
  section: NovelSourceSection,
  language: string
): string => `
你是一个小说拆分助手。请把下面这个小说片段提炼成后续“分集规划”可用的摘要。

输出语言：${language}

请输出严格 JSON：
{
  "summary": "80-180字，说明这一段发生了什么",
  "keyEvents": ["事件1", "事件2", "事件3"],
  "characters": ["角色A", "角色B"],
  "hook": "这一段最适合作为悬念或转折的点"
}

要求：
- 摘要必须保留因果关系，不要只罗列名词。
- "keyEvents" 保留 2-5 个最关键动作或信息。
- "characters" 只保留核心人物姓名，没有就返回空数组。
- "hook" 尽量指出最能做分集收尾的转折点。

片段标题：${section.title}
片段内容：
${section.content}
`.trim();

const buildEpisodePlanPrompt = (params: {
  projectTitleSuggestion: string;
  sectionSummaries: NovelSummaryNode[];
  episodeCount: number;
  language: string;
  targetDuration: string;
  durationGuide: string;
  preferredSeriesTitle?: string;
}): string => `
你是资深小说改编策划，需要把一部长篇小说拆成适合短剧/视频创作流程的分集草稿。

输出语言：${params.language}
单集目标时长：${params.targetDuration}
节奏要求：${params.durationGuide}
目标集数：${params.episodeCount}
候选系列名：${params.preferredSeriesTitle || '未提供，请自行生成'}

请基于下面的分段摘要，输出严格 JSON：
{
  "projectTitle": "项目/小说标题",
  "projectDescription": "80-180字，说明整部作品主线、卖点和改编方向",
  "seriesTitle": "本次导入使用的剧集名称",
  "episodes": [
    {
      "episodeNumber": 1,
      "title": "分集标题",
      "summary": "本集剧情摘要",
      "hook": "本集结尾悬念",
      "focus": "本集最重要的戏剧目标",
      "sourceSectionIds": ["node-1", "node-2"]
    }
  ]
}

硬性要求：
- 必须返回恰好 ${params.episodeCount} 集。
- "sourceSectionIds" 只能使用给定的剧情节点 id。
- 分集必须按照原文顺序推进，不允许打乱时间线。
- 每集都要有清晰的开场任务、冲突升级和结尾钩子。
- 要覆盖整部小说的关键节点，不要把重要高潮全部堆到最后一集。
- 标题要有传播感，但不能脱离剧情。

小说标题参考：${params.projectTitleSuggestion}

可用分段摘要：
${formatSectionSummaryPayload(params.sectionSummaries)}
`.trim();

const buildEpisodeDraftPrompt = (params: {
  episode: PlannedEpisode;
  sourceMaterial: string;
  continuityContext: string;
  language: string;
  targetDuration: string;
  draftRange: string;
  pacingGuide: string;
  projectTitle: string;
}): string => `
你是短剧编剧，请把给定小说素材改写成“单集创作草稿”。

输出语言：${params.language}
作品名：${params.projectTitle}
分集标题：${params.episode.title}
单集目标时长：${params.targetDuration}
建议成稿长度：${params.draftRange}
节奏要求：${params.pacingGuide}

请输出严格 JSON：
{
  "title": "分集标题",
  "summary": "80-160字总结本集剧情",
  "rawScript": "可直接进入后续创作流程的单集草稿正文"
}

"rawScript" 要求：
- 输出纯文本剧本草稿，不要写 markdown 标题或列表。
- 采用“场景标题 + 动作/对白段落”的格式，便于后续自动分析。
- 场景标题可写成“场景1：……”或“Scene 1: ……”。
- 对白可写成“角色名：台词”。
- 必须体现本集的开场目标、冲突升级、高潮和结尾钩子。
- 开场必须自然承接上一集，不要让人物状态、情绪、目标像被重置。
- 结尾要给下一集留下自然的接力点，而不是孤立收束。
- 不要写“待续”“略”等占位词。
- 内容需要忠于给定素材，但允许为了分集节奏做适度压缩与重组。

本集策划摘要：
- 剧情摘要：${params.episode.summary}
- 本集目标：${params.episode.focus}
- 结尾钩子：${params.episode.hook}

${params.continuityContext}

原始素材：
${params.sourceMaterial}
`.trim();

const summarizeSection = async (
  section: NovelSourceSection,
  options: {
    model: string;
    language: string;
    abortSignal?: AbortSignal;
  }
): Promise<NovelSourceSummary> => {
  const fallback = buildFallbackSummary(section);

  try {
    const responseText = await retryOperation(
      () => chatCompletion(buildSectionSummaryPrompt(section, options.language), options.model, 0.25, 1600, 'json_object', 300000, options.abortSignal),
      2,
      1200,
      options.abortSignal
    );
    const parsed = parseJsonWithRecovery<{
      summary?: string;
      keyEvents?: unknown;
      characters?: unknown;
      hook?: string;
    }>(responseText, {});

    const keyEvents = Array.isArray(parsed.keyEvents)
      ? parsed.keyEvents.map((item) => trimText(String(item || '').trim(), 70)).filter(Boolean)
      : [];
    const characters = Array.isArray(parsed.characters)
      ? parsed.characters.map((item) => trimText(String(item || '').trim(), 24)).filter(Boolean)
      : [];

    return {
      ...fallback,
      summary: trimText(String(parsed.summary || '').trim(), 220) || fallback.summary,
      keyEvents: keyEvents.length > 0 ? keyEvents.slice(0, 5) : fallback.keyEvents,
      characters: characters.length > 0 ? Array.from(new Set(characters)).slice(0, 6) : fallback.characters,
      hook: trimText(String(parsed.hook || '').trim(), 100) || fallback.hook,
    };
  } catch {
    return fallback;
  }
};

const planEpisodes = async (params: {
  projectTitleSuggestion: string;
  sectionSummaries: NovelSummaryNode[];
  episodeCount: number;
  language: string;
  targetDuration: string;
  preferredSeriesTitle?: string;
  model: string;
  abortSignal?: AbortSignal;
}): Promise<{
  projectTitle: string;
  projectDescription: string;
  seriesTitle: string;
  episodes: PlannedEpisode[];
}> => {
  const prompt = buildEpisodePlanPrompt({
    projectTitleSuggestion: params.projectTitleSuggestion,
    sectionSummaries: params.sectionSummaries,
    episodeCount: params.episodeCount,
    language: params.language,
    targetDuration: params.targetDuration,
    durationGuide: getDurationGuide(params.targetDuration).pacing,
    preferredSeriesTitle: params.preferredSeriesTitle,
  });

  const fallbackPlan = buildFallbackPlan(params.sectionSummaries, params.episodeCount);

  try {
    const responseText = await retryOperation(
      () => chatCompletion(prompt, params.model, 0.3, 4096, 'json_object', 300000, params.abortSignal),
      2,
      1500,
      params.abortSignal
    );
    const parsed = parseJsonWithRecovery<{
      projectTitle?: string;
      projectDescription?: string;
      seriesTitle?: string;
      episodes?: unknown;
    }>(responseText, {});

    return {
      projectTitle:
        trimText(String(parsed.projectTitle || '').trim(), 48) ||
        trimText(params.projectTitleSuggestion, 48) ||
        '小说改编项目',
      projectDescription:
        trimText(String(parsed.projectDescription || '').trim(), 220) ||
        trimText(
          params.sectionSummaries
            .slice(0, 3)
            .map((section) => section.summary)
            .join(' '),
          220
        ) ||
        '自动从整篇小说拆分出的分集草稿项目。',
      seriesTitle:
        trimText(String(parsed.seriesTitle || '').trim(), 32) ||
        trimText(params.preferredSeriesTitle || '', 32) ||
        '第一季',
      episodes: normalizeEpisodePlan(parsed, params.sectionSummaries, params.episodeCount),
    };
  } catch {
    return {
      projectTitle: trimText(params.projectTitleSuggestion, 48) || '小说改编项目',
      projectDescription:
        trimText(
          params.sectionSummaries
            .slice(0, 3)
            .map((section) => section.summary)
            .join(' '),
          220
        ) || '自动从整篇小说拆分出的分集草稿项目。',
      seriesTitle: trimText(params.preferredSeriesTitle || '', 32) || '第一季',
      episodes: fallbackPlan,
    };
  }
};

const generateEpisodeDraft = async (params: {
  episode: PlannedEpisode;
  sections: NovelSourceSection[];
  sectionSummaries: NovelSourceSummary[];
  previousEpisodeDraft?: NovelImportEpisodeDraft | null;
  previousEpisodePlan?: PlannedEpisode | null;
  nextEpisodePlan?: PlannedEpisode | null;
  language: string;
  targetDuration: string;
  model: string;
  projectTitle: string;
  abortSignal?: AbortSignal;
}): Promise<NovelImportEpisodeDraft> => {
  const durationGuide = getDurationGuide(params.targetDuration);
  const relatedSummaries = params.sectionSummaries.filter((section) =>
    params.episode.sourceSectionIds.includes(section.id)
  );
  const fallbackScript = buildDraftFallback(params.episode, relatedSummaries);
  const sourceMaterial = sliceSourceMaterialForDraft(
    params.sections,
    params.sectionSummaries,
    params.episode.sourceSectionIds
  );
  const continuityContext = buildEpisodeContinuityContext({
    episode: params.episode,
    relatedSummaries,
    previousEpisodeDraft: params.previousEpisodeDraft,
    previousEpisodePlan: params.previousEpisodePlan,
    nextEpisodePlan: params.nextEpisodePlan,
  });

  try {
    const responseText = await retryOperation(
      () => chatCompletion(
        buildEpisodeDraftPrompt({
          episode: params.episode,
          sourceMaterial,
          continuityContext,
          language: params.language,
          targetDuration: params.targetDuration,
          draftRange: durationGuide.draftRange,
          pacingGuide: durationGuide.pacing,
          projectTitle: params.projectTitle,
        }),
        params.model,
        0.45,
        4096,
        'json_object',
        300000,
        params.abortSignal
      ),
      2,
      1500,
      params.abortSignal
    );
    const parsed = parseJsonWithRecovery<{
      title?: string;
      summary?: string;
      rawScript?: string;
    }>(responseText, {});

    return {
      episodeNumber: params.episode.episodeNumber,
      title: trimText(String(parsed.title || '').trim(), 48) || params.episode.title,
      summary: trimText(String(parsed.summary || '').trim(), 200) || params.episode.summary,
      hook: params.episode.hook,
      rawScript: String(parsed.rawScript || '').trim() || fallbackScript,
      sourceSectionIds: params.episode.sourceSectionIds,
    };
  } catch {
    return {
      episodeNumber: params.episode.episodeNumber,
      title: params.episode.title,
      summary: params.episode.summary,
      hook: params.episode.hook,
      rawScript: fallbackScript,
      sourceSectionIds: params.episode.sourceSectionIds,
    };
  }
};

export const generateNovelImportResult = async (
  options: GenerateNovelImportOptions
): Promise<NovelImportResult> => {
  const normalizedNovel = normalizeNovelImportText(options.rawNovel);
  if (!normalizedNovel) {
    throw new Error(tc('请先输入小说正文。'));
  }

  if (normalizedNovel.length > NOVEL_IMPORT_MAX_CHARS) {
    throw new Error(buildNovelImportLimitMessage(normalizedNovel.length));
  }

  const model = options.model || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;
  const language = String(options.language || '中文').trim() || '中文';
  const targetDuration = String(options.targetDuration || '60s').trim() || '60s';
  const durationGuide = getDurationGuide(targetDuration);
  const desiredEpisodeCount = options.desiredEpisodeCount == null
    ? null
    : clamp(Math.round(Number(options.desiredEpisodeCount) || 1), 1, MAX_EPISODE_COUNT);

  checkApiKey('chat', model);

  options.onProgress?.(tc('正在整理小说结构...'));
  ensureNotAborted(options.abortSignal);

  const previewSections = splitNovelIntoSections(normalizedNovel, 6000);
  const inferredEpisodeCount =
    desiredEpisodeCount ||
    clamp(
      Math.max(
        Math.ceil(normalizedNovel.length / durationGuide.sourceCharsPerEpisode),
        Math.ceil(previewSections.length / durationGuide.sectionsPerEpisode)
      ),
      1,
      MAX_EPISODE_COUNT
    );

  const preferredPlanningNodeCount = clamp(inferredEpisodeCount * 2, 8, 24);
  const preferredRawSectionCount = clamp(preferredPlanningNodeCount * 3, 12, 96);
  const targetCharsPerSection = clamp(
    Math.ceil(normalizedNovel.length / preferredRawSectionCount),
    2800,
    7000
  );
  const sections = splitNovelIntoSections(normalizedNovel, targetCharsPerSection);

  if (sections.length === 0) {
    throw new Error(tc('未能从小说内容中识别出可拆分的剧情片段，请检查文本格式后重试。'));
  }

  options.onProgress?.(tc('已整理出 {{count}} 个剧情片段，正在提炼关键脉络...', {
    count: sections.length,
  }));
  ensureNotAborted(options.abortSignal);

  const sectionSummaries = await runWithConcurrency(
    sections,
    2,
    async (section, index) => {
      ensureNotAborted(options.abortSignal);
      options.onProgress?.(tc('正在提炼片段 {{index}}/{{count}}：{{title}}', {
        index: index + 1,
        count: sections.length,
        title: section.title,
      }));
      return summarizeSection(section, {
        model,
        language,
        abortSignal: options.abortSignal,
      });
    }
  );
  const planningNodes = await compactSummaryNodes({
    nodes: toSummaryNodes(sectionSummaries),
    maxNodeCount: preferredPlanningNodeCount,
    language,
    model,
    abortSignal: options.abortSignal,
    onProgress: options.onProgress,
  });

  const projectTitleSuggestion =
    trimText(
      normalizedNovel
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.length > 0 && line.length <= 40) || '',
      40
    ) || tc('小说改编项目');

  options.onProgress?.(
    tc('已整理出 {{count}} 个可规划剧情节点，正在规划 {{episodeCount}} 集的分集结构...', {
      count: planningNodes.length,
      episodeCount: inferredEpisodeCount,
    })
  );
  ensureNotAborted(options.abortSignal);

  const episodePlan = await planEpisodes({
    projectTitleSuggestion,
    sectionSummaries: planningNodes,
    episodeCount: inferredEpisodeCount,
    language,
    targetDuration,
    preferredSeriesTitle: options.seriesTitle,
    model,
    abortSignal: options.abortSignal,
  });
  const plannedEpisodes = expandPlannedEpisodeSourceSectionIds(episodePlan.episodes, planningNodes, sections);

  const draftEpisodes: NovelImportEpisodeDraft[] = [];

  for (let index = 0; index < plannedEpisodes.length; index += 1) {
    ensureNotAborted(options.abortSignal);
    const episode = plannedEpisodes[index];
    const previousEpisodeDraft = index > 0 ? draftEpisodes[index - 1] : null;
    const previousEpisodePlan = index > 0 ? plannedEpisodes[index - 1] : null;
    const nextEpisodePlan = index + 1 < plannedEpisodes.length ? plannedEpisodes[index + 1] : null;
    options.onProgress?.(tc('正在生成第 {{index}}/{{count}} 集草稿：{{title}}', {
      index: index + 1,
      count: plannedEpisodes.length,
      title: episode.title,
    }));
    const draft = await generateEpisodeDraft({
      episode,
      sections,
      sectionSummaries,
      previousEpisodeDraft,
      previousEpisodePlan,
      nextEpisodePlan,
      language,
      targetDuration,
      model,
      projectTitle: episodePlan.projectTitle,
      abortSignal: options.abortSignal,
    });
    draftEpisodes.push(draft);
  }

  if (draftEpisodes.length === 0) {
    throw new Error(tc('未能生成任何分集草稿，请尝试缩短小说内容或减少目标集数。'));
  }

  options.onProgress?.(tc('已完成 {{count}} 集草稿生成。', {
    count: draftEpisodes.length,
  }));

  return {
    projectTitle: episodePlan.projectTitle,
    projectDescription: episodePlan.projectDescription,
    seriesTitle: episodePlan.seriesTitle,
    episodes: draftEpisodes,
    model,
    language,
    targetDuration,
    sourceSectionCount: sections.length,
  };
};
