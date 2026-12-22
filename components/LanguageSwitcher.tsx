import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../contexts/AppSettingsContext';

interface LanguageSwitcherProps {
  compact?: boolean;
  className?: string;
}

const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ compact = false, className = '' }) => {
  const { t } = useTranslation('common');
  const { language, setLanguage } = useAppSettings();
  // 触控目标保证 ≥32px 高，同时保持胶囊视觉紧凑
  const containerSizeClass = compact ? 'gap-0.5 p-0.5' : 'gap-1 p-1';
  const buttonSizeClass = compact
    ? 'inline-flex min-h-8 items-center justify-center px-2.5 text-[11px] leading-4'
    : 'inline-flex min-h-8 items-center justify-center px-3 text-xs';

  return (
    <div
      className={`inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sunken)] ${containerSizeClass} ${className}`.trim()}
      aria-label={t('language.label')}
    >
      <button
        type="button"
        onClick={() => setLanguage('zh')}
        className={`rounded-full font-medium transition-colors ${buttonSizeClass} ${
          language === 'zh'
            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
        title={t('language.switchToZh')}
        aria-label={t('language.switchToZh')}
      >
        {t('language.zh')}
      </button>
      <button
        type="button"
        onClick={() => setLanguage('en')}
        className={`rounded-full font-medium transition-colors ${buttonSizeClass} ${
          language === 'en'
            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
        title={t('language.switchToEn')}
        aria-label={t('language.switchToEn')}
      >
        {t('language.en')}
      </button>
    </div>
  );
};

export default LanguageSwitcher;
