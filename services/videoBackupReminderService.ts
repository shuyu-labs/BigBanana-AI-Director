import i18n from '../locales';
import { showLightTip } from './lightTipService';

const DEFAULT_DURATION_MS = 4200;
const DEFAULT_MIN_INTERVAL_MS = 60_000;

let lastVideoBackupReminderAt = 0;

const getDefaultReminderMessage = (): string => {
  const language = String(i18n.resolvedLanguage || i18n.language || '').toLowerCase();

  if (language.startsWith('zh')) {
    return '视频已生成完成，当前仅保存在本地浏览器。建议尽快下载视频或导出项目备份，以免数据丢失。';
  }

  return 'The video was generated and is currently stored only in this browser. Download it or export a project backup soon to avoid data loss.';
};

export const showVideoBackupReminder = (
  options?: {
    durationMs?: number;
    minIntervalMs?: number;
  }
): void => {
  const now = Date.now();
  const minIntervalMs = Math.max(0, options?.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS);

  if (now - lastVideoBackupReminderAt < minIntervalMs) {
    return;
  }

  lastVideoBackupReminderAt = now;

  showLightTip({
    durationMs: Math.max(1800, options?.durationMs ?? DEFAULT_DURATION_MS),
    message: i18n.t('common:videoBackupReminder', {
      defaultValue: getDefaultReminderMessage(),
    }),
  });
};
