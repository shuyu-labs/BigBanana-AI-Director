export const NOVEL_IMPORT_MAX_CHARS = 50000;

export const normalizeNovelImportText = (rawNovel: string): string =>
  String(rawNovel || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const getNovelImportCharCount = (rawNovel: string): number =>
  normalizeNovelImportText(rawNovel).length;

export const buildNovelImportLimitMessage = (charCount?: number): string => {
  const prefix =
    typeof charCount === 'number' && Number.isFinite(charCount) && charCount > NOVEL_IMPORT_MAX_CHARS
      ? `当前内容约 ${charCount.toLocaleString('zh-CN')} 字，`
      : '';

  return `${prefix}导入小说暂时限制在 5 万字以内。建议先在剧本里按“一章节做一集”分批导入，一次性内容太多会影响模型处理效果。`;
};