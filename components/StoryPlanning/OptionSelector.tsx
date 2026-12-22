import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { STYLES } from './constants';

interface Option {
  label: string;
  value: string;
  desc?: string;
  previewImage?: string;
}

interface Props {
  label: string;
  icon?: React.ReactNode;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  customInput?: string;
  onCustomInputChange?: (value: string) => void;
  customPlaceholder?: string;
  customPreviewImage?: string;
  customPreviewLabel?: string;
  gridCols?: 1 | 2;
  disabled?: boolean;
  helpText?: string;
  helpLink?: { text: string; url: string };
}

const OptionSelector: React.FC<Props> = ({
  label,
  icon,
  options,
  value,
  onChange,
  customInput,
  onCustomInputChange,
  customPlaceholder,
  customPreviewImage,
  customPreviewLabel,
  gridCols = 2,
  disabled = false,
  helpText,
  helpLink,
}) => {
  const { t } = useTranslation(['storyPlanning', 'common']);
  const [previewValue, setPreviewValue] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const selectedPreviewOption = useMemo(
    () => options.find((item) => item.value === previewValue && !!item.previewImage) || null,
    [previewValue, options]
  );
  const valuePreviewOption = useMemo(
    () => options.find((item) => item.value === value && !!item.previewImage) || null,
    [value, options]
  );
  const customPreview = useMemo(() => {
    if (value !== 'custom' || !customPreviewImage) return null;
    return {
      label: customPreviewLabel || t('storyPlanning:optionSelector.uploadedStyleReference'),
      previewImage: customPreviewImage,
    };
  }, [customPreviewImage, customPreviewLabel, t, value]);
  const activePreview = customPreview || selectedPreviewOption || valuePreviewOption;
  const hasAnyPreview = options.some((item) => !!item.previewImage) || !!customPreviewImage;

  useEffect(() => {
    if (valuePreviewOption) {
      setPreviewValue(valuePreviewOption.value);
    }
  }, [valuePreviewOption]);

  const handleOptionClick = (option: Option) => {
    if (disabled) return;
    onChange(option.value);
    if (option.previewImage) {
      setPreviewValue(option.value);
    }
  };

  return (
    <div className="space-y-2">
      <label className={`${STYLES.label} flex items-center gap-2`}>
        {icon}
        {label}
      </label>
      <div className={`grid ${gridCols === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-1.5`}>
        {options.map((option) => (
          <button
            key={option.value}
            onClick={() => handleOptionClick(option)}
            disabled={disabled}
            title={option.desc}
            aria-pressed={value === option.value}
            className={`min-h-9 px-2 py-1.5 text-xs font-medium rounded-md transition-colors border ${gridCols === 1 ? 'text-left' : 'text-center'} ${
              disabled
                ? STYLES.button.disabled
                : value === option.value
                ? STYLES.button.selected
                : `${STYLES.button.secondary} border`
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hasAnyPreview && (
        <div className="min-h-[156px] overflow-hidden rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)]">
          {activePreview?.previewImage ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="group relative block w-full"
                title={t('common:preview.clickToZoom')}
              >
                <img
                  src={activePreview.previewImage}
                  alt={`${activePreview.label} reference`}
                  className="h-[156px] w-full object-cover"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/12" />
                <div className="absolute right-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {t('common:preview.clickToZoom')}
                </div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/45 to-transparent px-2 py-1.5">
                  <p className="text-[11px] font-semibold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">{activePreview.label}</p>
                </div>
              </button>
            </div>
          ) : (
            <div className="flex h-[156px] items-center justify-center px-3 text-center text-[11px] text-[var(--text-muted)]">
              {t('storyPlanning:optionSelector.stylePreviewHint')}
            </div>
          )}
        </div>
      )}

      {isPreviewOpen && activePreview?.previewImage && (
        <div
          className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setIsPreviewOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-label="Preview" className="relative w-full max-w-5xl" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() => setIsPreviewOpen(false)}
              className="absolute right-2 top-2 z-10 rounded bg-black/65 p-1.5 text-white hover:bg-black/80"
              aria-label={t('common:preview.closePreview')}
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={activePreview.previewImage}
              alt={`${activePreview.label} enlarged reference`}
              className="max-h-[86vh] w-full rounded-lg border border-white/20 object-contain bg-black"
            />
            <div className="mt-2 text-center text-xs text-white/90">{activePreview.label}</div>
          </div>
        </div>
      )}
      {value === 'custom' && onCustomInputChange && (
        <div className="pt-1">
          <input
            type="text"
            value={customInput}
            onChange={(e) => onCustomInputChange(e.target.value)}
            disabled={disabled}
            className={`${STYLES.input} font-mono`}
            placeholder={customPlaceholder}
          />
        </div>
      )}
      {helpText && (
        <div className="pt-1 px-3 py-2 bg-[var(--nav-hover-bg)] border border-[var(--border-primary)] rounded-md">
          <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
            {t('storyPlanning:optionSelector.helpPrefix')} {helpText}
            {helpLink && (
              <>
                {' '}
                <a
                  href={helpLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline underline-offset-2 transition-colors font-medium"
                >
                  {helpLink.text}
                </a>
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
};

export default OptionSelector;
