import React from 'react';
import { Monitor, Smartphone, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AspectRatio, VideoDuration } from '../core/types';
import {
  getSortedUniqueVideoDurations,
  isContinuousVideoDurationRange,
} from '../lib/videoDurationUtils';

interface AspectRatioSelectorProps {
  value: AspectRatio;
  onChange: (value: AspectRatio) => void;
  allowSquare?: boolean;
  allowedValues?: AspectRatio[];
  compact?: boolean;
  disabled?: boolean;
}

export const AspectRatioSelector: React.FC<AspectRatioSelectorProps> = ({
  value,
  onChange,
  allowSquare = true,
  allowedValues,
  compact = false,
  disabled = false,
}) => {
  const { t } = useTranslation('common');

  const options: { value: AspectRatio; label: string; icon: React.ReactNode; desc: string }[] = [
    {
      value: '16:9',
      label: t('aspectRatio.horizontal'),
      icon: <Monitor className="w-4 h-4" />,
      desc: '1280x720',
    },
    {
      value: '9:16',
      label: t('aspectRatio.vertical'),
      icon: <Smartphone className="w-4 h-4" />,
      desc: '720x1280',
    },
    {
      value: '1:1',
      label: t('aspectRatio.square'),
      icon: <Square className="w-4 h-4" />,
      desc: '720x720',
    },
  ];

  const filteredOptions =
    allowedValues && allowedValues.length > 0
      ? options.filter((option) => allowedValues.includes(option.value))
      : allowSquare
        ? options
        : options.filter((option) => option.value !== '1:1');

  return (
    <div className="flex gap-1">
      {filteredOptions.map((option) => (
        <button
          key={option.value}
          onClick={() => !disabled && onChange(option.value)}
          disabled={disabled}
          className={`
            flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-all
            ${
              value === option.value
                ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)] hover:text-[var(--text-secondary)]'
            }
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          `}
          title={`${option.label} (${option.desc})`}
        >
          {option.icon}
          {!compact && <span>{option.label}</span>}
        </button>
      ))}
    </div>
  );
};

interface VideoDurationSelectorProps {
  value: VideoDuration;
  onChange: (value: VideoDuration) => void;
  disabled?: boolean;
}

export const VideoDurationSelector: React.FC<VideoDurationSelectorProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const { t } = useTranslation('common');
  const durations: VideoDuration[] = [4, 8, 12];

  return (
    <div className="flex gap-1">
      {durations.map((duration) => (
        <button
          key={duration}
          onClick={() => !disabled && onChange(duration)}
          disabled={disabled}
          className={`
            px-3 py-1.5 rounded-md text-xs transition-all
            ${
              value === duration
                ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)] hover:text-[var(--text-secondary)]'
            }
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          `}
        >
          {duration}
          {t('duration.secondsSuffix')}
        </button>
      ))}
    </div>
  );
};

interface VideoSettingsPanelProps {
  aspectRatio: AspectRatio;
  onAspectRatioChange: (value: AspectRatio) => void;
  duration: VideoDuration;
  onDurationChange: (value: VideoDuration) => void;
  modelType: 'sora' | 'veo';
  disabled?: boolean;
  supportedAspectRatios?: AspectRatio[];
  supportedDurations?: VideoDuration[];
}

export const VideoSettingsPanel: React.FC<VideoSettingsPanelProps> = ({
  aspectRatio,
  onAspectRatioChange,
  duration,
  onDurationChange,
  modelType,
  disabled = false,
  supportedAspectRatios,
  supportedDurations,
}) => {
  const { t } = useTranslation('common');
  const allowSquare = supportedAspectRatios
    ? supportedAspectRatios.includes('1:1')
    : modelType === 'sora';
  const allowedAspectRatios =
    supportedAspectRatios && supportedAspectRatios.length > 0
      ? supportedAspectRatios
      : undefined;
  const showDuration = supportedDurations
    ? supportedDurations.length > 1
    : modelType === 'sora';
  const availableDurations = getSortedUniqueVideoDurations(
    supportedDurations || [4, 8, 12]
  ) as VideoDuration[];
  const usesDurationSlider = isContinuousVideoDurationRange(availableDurations);

  return (
    <div className="flex items-center gap-4 flex-wrap">
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-[var(--text-tertiary)] uppercase">{t('aspectRatio.title')}</span>
        <AspectRatioSelector
          value={aspectRatio}
          onChange={onAspectRatioChange}
          allowSquare={allowSquare}
          allowedValues={allowedAspectRatios}
          disabled={disabled}
        />
      </div>

      {showDuration && (
        <div className="flex items-center gap-2 min-w-[220px]">
          <span className="text-[11px] text-[var(--text-tertiary)] uppercase">{t('duration.title')}</span>
          {usesDurationSlider ? (
            <div className={`flex min-w-[156px] flex-1 items-center gap-2 ${disabled ? 'opacity-50' : ''}`}>
              <span className="w-4 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                {availableDurations[0]}
              </span>
              <input
                type="range"
                min={availableDurations[0]}
                max={availableDurations[availableDurations.length - 1]}
                step={1}
                value={duration}
                disabled={disabled}
                onChange={(event) => onDurationChange(Number(event.target.value) as VideoDuration)}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--accent)] disabled:cursor-not-allowed"
                aria-label={t('duration.title')}
              />
              <span className="w-[42px] shrink-0 whitespace-nowrap rounded border border-[var(--accent-border)] bg-[var(--accent-bg)] px-1 py-0.5 text-center text-[11px] font-semibold leading-none tabular-nums text-[var(--text-primary)]">
                {duration}{t('duration.secondsSuffix')}
              </span>
              <span className="w-4 text-[11px] tabular-nums text-[var(--text-muted)]">
                {availableDurations[availableDurations.length - 1]}
              </span>
            </div>
          ) : (
            <div className="flex gap-1">
              {availableDurations.map((item) => (
                <button
                  key={item}
                  onClick={() => !disabled && onDurationChange(item)}
                  disabled={disabled}
                  className={`
                    px-3 py-1.5 rounded-md text-xs transition-all
                    ${
                      duration === item
                        ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                        : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)] hover:text-[var(--text-secondary)]'
                    }
                    ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                  `}
                >
                  {item}
                  {t('duration.secondsSuffix')}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AspectRatioSelector;
