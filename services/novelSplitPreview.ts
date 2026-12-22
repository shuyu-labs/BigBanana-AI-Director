import { NOVEL_IMPORT_MAX_CHARS, normalizeNovelImportText } from '../constants/novelImport';
import i18n from '../locales';
import { getDefaultEpisodeTitle, isDefaultEpisodeTitle } from './projectNaming';
import type { GenerateNovelImportOptions, NovelImportResult } from './novelImportService';

export const MAX_NOVEL_EPISODES = 24;
const CHAPTER = /^[ \t]*(?:#+[ \t]*)?(?:第[\d一二三四五六七八九十百千万零两〇]+[章节回卷部篇集]|chapter[ \t]+(?:\d+|[ivxlcdm]+\b)|prologue|epilogue|preface|序章|楔子|前言|尾声|番外|后记)/iu;

const validPart = (part: string) => part.split('\n').some(line => line.trim() && !CHAPTER.test(line));

function splitNearMiddle(source: string): string[] | null {
  const midpoint = source.length / 2;
  const breaks = [...source.matchAll(/(?:\n+|[。！？.!?]\s*)/gu)]
    .map(match => match.index + match[0].length)
    .filter(offset => offset > 0 && offset < source.length)
    .sort((a, b) => Math.abs(a - midpoint) - Math.abs(b - midpoint));
  const characters = Array.from(source);
  const fallback = characters.slice(0, Math.floor(characters.length / 2)).join('').length;
  for (const offset of [...breaks, fallback]) {
    const parts = [source.slice(0, offset), source.slice(offset)];
    if (parts.every(validPart)) return parts;
  }
  return null;
}

export function previewNovelSplit(rawNovel: string, desiredCount: number | null, seconds: number): string[] {
  const source = normalizeNovelImportText(rawNovel);
  if (!source || source.length > NOVEL_IMPORT_MAX_CHARS) return [];
  if (desiredCount !== null && (!Number.isInteger(desiredCount) || desiredCount < 1 || desiredCount > MAX_NOVEL_EPISODES)) return [];

  const starts = [0];
  let hasBody = false;
  for (const line of source.matchAll(/^.+$/gmu)) {
    if (CHAPTER.test(line[0])) {
      if (hasBody) starts.push(line.index);
      hasBody = false;
    } else if (line[0].trim()) {
      hasBody = true;
    }
  }
  if (!hasBody) starts.pop();
  if (!starts.length) return [];
  const charsPerEpisode = seconds <= 30 ? 4500 : seconds <= 60 ? 7500 : seconds <= 120 ? 13000 : 22000;
  const count = desiredCount ?? Math.min(MAX_NOVEL_EPISODES, Math.max(starts.length, Math.ceil(source.length / charsPerEpisode)));
  const groups = Math.min(starts.length, count);
  const cuts = Array.from({ length: groups }, (_, i) => starts[Math.floor(i * starts.length / groups)]);
  const parts = cuts.map((start, index) => source.slice(start, cuts[index + 1]));
  while (parts.length < count) {
    const longest = parts.indexOf(parts.reduce((a, b) => a.length >= b.length ? a : b));
    const split = splitNearMiddle(parts[longest]);
    if (!split) return [];
    parts.splice(longest, 1, ...split);
  }
  return parts;
}

export type NovelBoundaryAction = 'start' | 'end' | 'split' | 'merge';

// Each edit only moves a cut in the original text. It never retypes, duplicates or drops a range.
export function adjustNovelBoundary(parts: string[], index: number, action: NovelBoundaryAction, offset: number): string[] | null {
  const source = parts[index];
  if (!source || (action === 'start' && !index) || ((action === 'end' || action === 'merge') && !parts[index + 1])) return null;
  const next = [...parts];
  if (action === 'merge') {
    next.splice(index, 2, source + parts[index + 1]);
  } else {
    if (offset <= 0 || offset >= source.length || /[\uDC00-\uDFFF]/.test(source[offset])) return null;
    const left = source.slice(0, offset);
    const right = source.slice(offset);
    if (action === 'start') next.splice(index - 1, 2, parts[index - 1] + left, right);
    if (action === 'end') next.splice(index, 2, left, right + parts[index + 1]);
    if (action === 'split') next.splice(index, 1, left, right);
  }
  return next.length <= MAX_NOVEL_EPISODES && next.every(validPart) ? next : null;
}

export async function generateReviewedNovel(
  parts: string[],
  options: GenerateNovelImportOptions,
  generate: (options: GenerateNovelImportOptions) => Promise<NovelImportResult>,
): Promise<NovelImportResult> {
  const source = normalizeNovelImportText(options.rawNovel);
  if (!source || source.length > NOVEL_IMPORT_MAX_CHARS || parts.length > MAX_NOVEL_EPISODES ||
      parts.join('') !== source || !parts.every(validPart)) throw new Error(i18n.t('projectOverview:novel.invalidBoundary'));

  // The automatic planner can change boundaries; give it exactly one approved source range at a time.
  const results: NovelImportResult[] = [];
  for (const [index, rawNovel] of parts.entries()) {
    options.abortSignal?.throwIfAborted();
    const result = await generate({
      ...options,
      rawNovel,
      model: results[0]?.model ?? options.model,
      desiredEpisodeCount: 1,
      onProgress: message => options.onProgress?.(`${index + 1}/${parts.length} · ${message}`),
    });
    if (result.episodes.length !== 1 || !result.episodes[0].rawScript.trim()) {
      throw new Error(i18n.t('projectOverview:novel.missingDraft', { number: index + 1 }));
    }
    results.push(result);
  }
  options.abortSignal?.throwIfAborted();
  return {
    ...results[0],
    sourceSectionCount: results.reduce((total, result) => total + result.sourceSectionCount, 0),
    episodes: results.map(({ episodes: [draft] }, index) => ({
      ...draft,
      episodeNumber: index + 1,
      title: isDefaultEpisodeTitle(draft.title) ? getDefaultEpisodeTitle(index + 1) : draft.title,
      sourceSectionIds: draft.sourceSectionIds.map(id => `${index + 1}:${id}`),
    })),
  };
}
