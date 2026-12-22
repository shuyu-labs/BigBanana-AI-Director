import i18n from '../locales';

type NamingLocale = 'zh' | 'en';

const AUTO_PROJECT_TITLE_PATTERNS = [
  /^新建项目\s\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/,
  /^New Project\s\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/i,
];

const AUTO_EPISODE_TITLE_PATTERNS = [
  /^第\s*\d+\s*集$/u,
  /^Episode\s+\d+$/i,
];

const UNTITLED_PROJECT_TITLES = ['未命名项目', 'Untitled project'];

const resolveNamingLocale = (localeHint?: string): NamingLocale => {
  const rawValue = String(localeHint || '').trim();
  const normalized = rawValue.toLowerCase();

  if (
    rawValue === '中文' ||
    normalized === 'chinese' ||
    normalized.startsWith('zh') ||
    AUTO_PROJECT_TITLE_PATTERNS[0].test(rawValue) ||
    AUTO_EPISODE_TITLE_PATTERNS[0].test(rawValue) ||
    rawValue === UNTITLED_PROJECT_TITLES[0]
  ) {
    return 'zh';
  }

  if (
    normalized === 'english' ||
    normalized.startsWith('en') ||
    AUTO_PROJECT_TITLE_PATTERNS[1].test(rawValue) ||
    AUTO_EPISODE_TITLE_PATTERNS[1].test(rawValue) ||
    rawValue === UNTITLED_PROJECT_TITLES[1]
  ) {
    return 'en';
  }

  return i18n.resolvedLanguage?.startsWith('en') ? 'en' : 'zh';
};

const getProjectHubTranslator = (localeHint?: string) =>
  i18n.getFixedT(resolveNamingLocale(localeHint), 'projectHub');

export const getDefaultProjectTitle = (date = new Date(), localeHint?: string): string => {
  const datePart = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const timePart = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const t = getProjectHubTranslator(localeHint);

  return String(
    t('defaults.newProjectWithTimestamp', {
      date: datePart,
      time: timePart,
      defaultValue: `New Project ${datePart} ${timePart}`,
    }),
  );
};

export const getDefaultSeriesTitle = (seriesNumber: number = 1, localeHint?: string): string => {
  const normalizedSeriesNumber = Number.isFinite(seriesNumber) && seriesNumber > 0 ? Math.floor(seriesNumber) : 1;
  const locale = resolveNamingLocale(localeHint);
  return normalizedSeriesNumber === 1
    ? String(getProjectHubTranslator(localeHint)('defaults.firstSeason', { defaultValue: 'Season 1' }))
    : locale === 'zh'
      ? `第 ${normalizedSeriesNumber} 季`
      : `Season ${normalizedSeriesNumber}`;
};

export const getDefaultEpisodeTitle = (episodeNumber: number, localeHint?: string): string =>
  String(
    getProjectHubTranslator(localeHint)('defaults.episodeNumber', {
      count: episodeNumber,
      defaultValue: `Episode ${episodeNumber}`,
    }),
  );

export const isPlaceholderProjectTitle = (value: string): boolean => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return true;

  if (AUTO_PROJECT_TITLE_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return true;
  }

  return UNTITLED_PROJECT_TITLES.includes(trimmed);
};

export const isDefaultEpisodeTitle = (value: string): boolean => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  return AUTO_EPISODE_TITLE_PATTERNS.some((pattern) => pattern.test(trimmed));
};
