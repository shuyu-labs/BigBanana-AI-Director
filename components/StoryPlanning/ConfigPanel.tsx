import React, { useMemo, useRef } from 'react';
import { BookOpen, Wand2, BrainCircuit, AlertCircle, ChevronRight, ImagePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import OptionSelector from './OptionSelector';
import { STYLES } from './constants';
import ModelSelector from '../ModelSelector';
import { AspectRatioSelector } from '../AspectRatioSelector';
import { AspectRatio, ScriptGenerationMode } from '../../core/types';
import { parseDurationToSeconds } from '../../services/durationParser';
import { getDefaultVideoDuration } from '../../services/modelRegistry';

interface Props {
  title: string;
  generationMode: ScriptGenerationMode;
  duration: string;
  language: string;
  model: string;
  visualStyle: string;
  aspectRatio: AspectRatio;
  customDurationInput: string;
  customModelInput: string;
  customStyleInput: string;
  customStylePreviewImage?: string;
  isProcessing: boolean;
  isLocked?: boolean;
  isInferringVisualStyle?: boolean;
  error: string | null;
  onShowModelConfig?: () => void;
  onTitleChange: (value: string) => void;
  onGenerationModeChange: (value: ScriptGenerationMode) => void;
  onDurationChange: (value: string) => void;
  onLanguageChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onVisualStyleChange: (value: string) => void;
  onAspectRatioChange: (value: AspectRatio) => void;
  onCustomDurationChange: (value: string) => void;
  onCustomModelChange: (value: string) => void;
  onCustomStyleChange: (value: string) => void;
  onInferVisualStyleByImage?: (file: File) => void;
  enableQualityCheck: boolean;
  onToggleQualityCheck: (value: boolean) => void;
  onAnalyze: () => void;
  analyzeButtonLabel?: string;
  canCancelAnalyze?: boolean;
  onCancelAnalyze?: () => void;
  footerAddon?: React.ReactNode;
}

const ConfigPanel: React.FC<Props> = ({
  title,
  generationMode,
  duration,
  language,
  model,
  visualStyle,
  aspectRatio,
  customDurationInput,
  customModelInput,
  customStyleInput,
  customStylePreviewImage,
  isProcessing,
  isLocked = false,
  isInferringVisualStyle = false,
  error,
  onShowModelConfig,
  onTitleChange,
  onGenerationModeChange,
  onDurationChange,
  onLanguageChange,
  onModelChange,
  onVisualStyleChange,
  onAspectRatioChange,
  onCustomDurationChange,
  onCustomModelChange,
  onCustomStyleChange,
  onInferVisualStyleByImage,
  enableQualityCheck,
  onToggleQualityCheck,
  onAnalyze,
  analyzeButtonLabel,
  canCancelAnalyze,
  onCancelAnalyze,
  footerAddon,
}) => {
  const { t } = useTranslation(['storyPlanning', 'common']);
  const rawDurationValue = duration === 'custom' ? customDurationInput : duration;
  const parsedDurationSeconds = parseDurationToSeconds(rawDurationValue);
  const defaultShotDuration = getDefaultVideoDuration();
  const estimatedShotCount =
    parsedDurationSeconds !== null
      ? Math.max(1, Math.round(parsedDurationSeconds / Math.max(defaultShotDuration, 1)))
      : null;
  const durationNarrativeHint =
    parsedDurationSeconds === null
      ? ''
      : parsedDurationSeconds <= defaultShotDuration * 1.5
        ? t('storyPlanning:configPanel.durationHintShort')
        : parsedDurationSeconds <= defaultShotDuration * 3
          ? t('storyPlanning:configPanel.durationHintMedium')
          : t('storyPlanning:configPanel.durationHintLong');
  const hasDurationInput = rawDurationValue.trim().length > 0;
  const styleImageInputRef = useRef<HTMLInputElement | null>(null);
  const controlsDisabled = isProcessing || isLocked;
  const canInferStyle = !!onInferVisualStyleByImage && !controlsDisabled && !isInferringVisualStyle;

  const durationOptions = useMemo(
    () => [
      { label: t('storyPlanning:configPanel.options.durations.30s'), value: '30s' },
      { label: t('storyPlanning:configPanel.options.durations.60s'), value: '60s' },
      { label: t('storyPlanning:configPanel.options.durations.120s'), value: '120s' },
      { label: t('storyPlanning:configPanel.options.durations.300s'), value: '300s' },
      { label: t('storyPlanning:configPanel.options.durations.custom'), value: 'custom' },
    ],
    [t]
  );

  const languageOptions = useMemo(
    () => [
      { label: t('storyPlanning:configPanel.options.languages.zh'), value: '中文' },
      { label: t('storyPlanning:configPanel.options.languages.en'), value: 'English' },
      { label: t('storyPlanning:configPanel.options.languages.ja'), value: 'Japanese' },
      { label: t('storyPlanning:configPanel.options.languages.fr'), value: 'French' },
      { label: t('storyPlanning:configPanel.options.languages.es'), value: 'Spanish' },
    ],
    [t]
  );

  const generationModeOptions = useMemo(
    () => [
      {
        label: t('storyPlanning:configPanel.options.modes.novel.label'),
        value: 'novel-to-storyboard',
        desc: t('storyPlanning:configPanel.options.modes.novel.desc'),
      },
      {
        label: t('storyPlanning:configPanel.options.modes.storyboard.label'),
        value: 'storyboard-to-storyboard',
        desc: t('storyPlanning:configPanel.options.modes.storyboard.desc'),
      },
    ],
    [t]
  );

  const visualStyleOptions = useMemo(
    () => [
      {
        label: t('storyPlanning:configPanel.options.styles.anime.label'),
        value: 'anime',
        desc: t('storyPlanning:configPanel.options.styles.anime.desc'),
        previewImage: '/style-previews/anime.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.2d-animation.label'),
        value: '2d-animation',
        desc: t('storyPlanning:configPanel.options.styles.2d-animation.desc'),
        previewImage: '/style-previews/2d-animation.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.3d-animation.label'),
        value: '3d-animation',
        desc: t('storyPlanning:configPanel.options.styles.3d-animation.desc'),
        previewImage: '/style-previews/3d-animation.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.cyberpunk.label'),
        value: 'cyberpunk',
        desc: t('storyPlanning:configPanel.options.styles.cyberpunk.desc'),
        previewImage: '/style-previews/cyberpunk.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.oil-painting.label'),
        value: 'oil-painting',
        desc: t('storyPlanning:configPanel.options.styles.oil-painting.desc'),
        previewImage: '/style-previews/oil-painting.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.live-action.label'),
        value: 'live-action',
        desc: t('storyPlanning:configPanel.options.styles.live-action.desc'),
        previewImage: '/style-previews/live-action.png',
      },
      {
        label: t('storyPlanning:configPanel.options.styles.custom.label'),
        value: 'custom',
        desc: t('storyPlanning:configPanel.options.styles.custom.desc'),
      },
    ],
    [t]
  );

  const formatDuration = (totalSeconds: number): string => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts: string[] = [];

    if (hours > 0) parts.push(t('storyPlanning:configPanel.units.hours', { count: hours }));
    if (minutes > 0) parts.push(t('storyPlanning:configPanel.units.minutes', { count: minutes }));
    if (seconds > 0 || parts.length === 0) {
      parts.push(t('storyPlanning:configPanel.units.seconds', { count: seconds }));
    }

    return parts.join(' ');
  };

  const handleTriggerStyleUpload = () => {
    styleImageInputRef.current?.click();
  };

  const handleStyleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && onInferVisualStyleByImage) {
      onInferVisualStyleByImage(file);
    }
    event.target.value = '';
  };

  return (
    <div className="w-full order-last lg:w-[320px] max-h-[38%] lg:max-h-none shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-primary)] flex flex-col bg-[var(--bg-primary)]">
      <div className="min-h-10 lg:h-14 px-4 border-b border-[var(--border-primary)] flex items-center justify-between shrink-0">
        <h2 className="text-sm font-bold text-[var(--text-primary)] tracking-wide flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[var(--text-tertiary)]" />
          {t('storyPlanning:configPanel.title')}
        </h2>
        {estimatedShotCount !== null && <span className="text-xs font-medium text-[var(--accent-text)]">
          {t('storyPlanning:configPanel.shotCount', { count: estimatedShotCount })}
        </span>}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        <div className="space-y-2">
          <label className={STYLES.label}>{t('storyPlanning:configPanel.projectTitle')}</label>
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            disabled={controlsDisabled}
            className={STYLES.input}
            placeholder={t('storyPlanning:configPanel.projectTitlePlaceholder')}
          />
        </div>

        <OptionSelector
          label={t('storyPlanning:configPanel.generationMode')}
          options={generationModeOptions}
          value={generationMode}
          onChange={(value) => onGenerationModeChange(value as ScriptGenerationMode)}
          gridCols={2}
          disabled={controlsDisabled}
        />

        <div className="space-y-2">
          <label className={STYLES.label}>{t('storyPlanning:configPanel.aspectRatio')}</label>
          <AspectRatioSelector
            value={aspectRatio}
            onChange={onAspectRatioChange}
            allowSquare={false}
            disabled={controlsDisabled}
          />
          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            {t('storyPlanning:configPanel.aspectRatioHint')}
          </p>
        </div>

        <OptionSelector
          label={t('storyPlanning:configPanel.targetDuration')}
          options={durationOptions}
          value={duration}
          onChange={onDurationChange}
          customInput={customDurationInput}
          onCustomInputChange={onCustomDurationChange}
          customPlaceholder={t('storyPlanning:configPanel.targetDurationPlaceholder')}
          gridCols={2}
          disabled={controlsDisabled}
        />

        <div className="mt-2 text-[11px] leading-relaxed">
          {parsedDurationSeconds !== null ? (
            <>
              <p className="text-[var(--text-tertiary)]">
                {t('storyPlanning:configPanel.durationCurrent', {
                  seconds: parsedDurationSeconds,
                  formatted: formatDuration(parsedDurationSeconds),
                })}
              </p>
              <p className="text-[var(--text-muted)]">
                {t('storyPlanning:configPanel.durationEstimate', {
                  shotDuration: defaultShotDuration,
                  shotCount: estimatedShotCount,
                  hint: durationNarrativeHint,
                })}
              </p>
            </>
          ) : hasDurationInput ? (
            <p className="text-[var(--error)]">{t('storyPlanning:configPanel.durationInvalid')}</p>
          ) : (
            <p className="text-[var(--text-muted)]">{t('storyPlanning:configPanel.durationSupport')}</p>
          )}
        </div>

        <OptionSelector
          label={t('storyPlanning:configPanel.visualStyle')}
          icon={<Wand2 className="w-3 h-3" />}
          options={visualStyleOptions}
          value={visualStyle}
          onChange={onVisualStyleChange}
          customInput={customStyleInput}
          onCustomInputChange={onCustomStyleChange}
          customPlaceholder={t('storyPlanning:configPanel.visualStylePlaceholder')}
          customPreviewImage={customStylePreviewImage}
          customPreviewLabel={t('storyPlanning:configPanel.visualStylePreviewLabel')}
          gridCols={2}
          disabled={controlsDisabled}
        />

        <details className="border-t border-[var(--border-primary)] space-y-4">
          <summary className="cursor-pointer py-3 font-semibold text-sm text-[var(--text-secondary)]">{t('storyPlanning:configPanel.advanced')}</summary>
          <div className="space-y-2">
            <label className={STYLES.label}>{t('storyPlanning:configPanel.outputLanguage')}</label>
            <div className="relative">
              <select aria-label={t('storyPlanning:configPanel.outputLanguage')} value={language} onChange={(e) => onLanguageChange(e.target.value)} disabled={controlsDisabled} className={STYLES.select}>
                {languageOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <ChevronRight className="absolute right-3 top-3 pointer-events-none w-4 h-4 text-[var(--text-muted)] rotate-90" />
            </div>
          </div>
          <div className="space-y-2">
            <ModelSelector type="chat" value={model} onChange={onModelChange} disabled={controlsDisabled}
              label={t('storyPlanning:configPanel.storyboardModel')} />
            <button type="button" onClick={onShowModelConfig} className="text-xs min-h-9 text-[var(--accent-text)] underline underline-offset-2">
              {t('storyPlanning:configPanel.modelConfigLink')}
            </button>
          </div>
        {onInferVisualStyleByImage && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleTriggerStyleUpload}
              disabled={!canInferStyle}
              className={`w-full rounded-md border px-3 py-2 text-xs font-semibold transition-colors flex items-center justify-center gap-2 ${
                canInferStyle
                  ? 'border-[var(--border-secondary)] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)]'
                  : STYLES.button.disabled
              }`}
            >
              <ImagePlus className={`w-3.5 h-3.5 ${isInferringVisualStyle ? 'animate-pulse' : ''}`} />
              {isInferringVisualStyle
                ? t('storyPlanning:configPanel.inferStyleLoading')
                : t('storyPlanning:configPanel.inferStyle')}
            </button>
            <input
              ref={styleImageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              disabled={controlsDisabled}
              onChange={handleStyleImageChange}
            />
            <p className="text-[11px] text-[var(--text-muted)]">{t('storyPlanning:configPanel.inferStyleHint')}</p>
          </div>
        )}

        <div className="space-y-2">
          <label className={STYLES.label}>{t('storyPlanning:configPanel.qualityControl')}</label>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 px-3 py-2">
            <input
              type="checkbox"
              checked={enableQualityCheck}
              onChange={(e) => onToggleQualityCheck(e.target.checked)}
              disabled={controlsDisabled}
              className="mt-0.5 h-4 w-4 rounded border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--accent-text)]"
            />
            <span className="text-xs text-[var(--text-secondary)]">
              {t('storyPlanning:configPanel.qualityControlToggle')}
            </span>
          </label>
          <p className="text-[11px] text-[var(--text-muted)]">{t('storyPlanning:configPanel.qualityControlHint')}</p>
        </div>
          {footerAddon}
        </details>
      </div>

      <div className="px-4 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-primary)]">
        <button
          onClick={onAnalyze}
          disabled={controlsDisabled}
          className={`w-full py-3.5 font-bold text-xs tracking-widest uppercase rounded-lg flex items-center justify-center gap-2 transition-all shadow-lg ${
            controlsDisabled ? STYLES.button.disabled : STYLES.button.primary
          }`}
        >
          {isProcessing ? (
            <>
              <BrainCircuit className="w-4 h-4 animate-spin" />
              {t('storyPlanning:configPanel.analyzing')}
            </>
          ) : (
            <>
              <Wand2 className="w-4 h-4" />
              {analyzeButtonLabel || t('storyPlanning:configPanel.generateStoryboard')}
            </>
          )}
        </button>

        {isProcessing && canCancelAnalyze && onCancelAnalyze && (
          <button
            type="button"
            onClick={onCancelAnalyze}
            className={`mt-2 w-full rounded-lg border px-3 py-2 text-xs font-semibold tracking-wide transition-colors ${STYLES.button.secondary}`}
          >
            {t('storyPlanning:configPanel.cancelGeneration')}
          </button>
        )}

        {error && (
          <div className="mt-4 p-3 bg-[var(--error-bg)] border border-[var(--error-border)] text-[var(--error)] text-xs rounded flex items-center gap-2">
            <AlertCircle className="w-3 h-3 flex-shrink-0" />
            {error}
          </div>
        )}
      </div>
    </div>
  );
};

export default ConfigPanel;
