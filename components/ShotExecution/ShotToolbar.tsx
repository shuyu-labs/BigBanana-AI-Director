import React from 'react';
import { LayoutGrid, Mic, Sparkles, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AspectRatio } from '../../core/types';
import { getShotDisplayKey } from '../../services/storyboardIdUtils';
import { AspectRatioSelector } from '../AspectRatioSelector';
import SystemNotificationToggle from '../SystemNotificationToggle';
import { SHOT_FILTERS, matchesShotFilter, type ShotFilter } from './shotState';
import type { useShotNavigation } from './useShotNavigation';
import ShotMenu from './ShotMenu';

interface ShotToolbarProps {
  navigation: ReturnType<typeof useShotNavigation>;
  disabled: boolean;
  action: { label: string; run: () => void } | undefined;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (value: AspectRatio) => void;
  useAIEnhancement: boolean;
  onEnhancementChange: (value: boolean) => void;
  qualityScore: number;
  onBatchDubbing: () => void;
  onVoiceSettings: () => void;
  onBatchFrames?: () => void;
}

const ShotToolbar: React.FC<ShotToolbarProps> = ({
  navigation, disabled, action, aspectRatio, onAspectRatioChange, useAIEnhancement, onEnhancementChange,
  qualityScore, onBatchDubbing, onVoiceSettings, onBatchFrames,
}) => {
  const { t } = useTranslation('shotExecution');
  const { rows, filter, applyFilter, active } = navigation;
  const options = SHOT_FILTERS.map((key) => ({
    key,
    label: `${t(`page.filters.${key}`)} ${rows.filter(({ state }) => matchesShotFilter(state, key)).length}`,
  }));
  const totals = (
    <>
      <span>{t('page.toolbar.startFrames', { count: rows.filter(({ state }) => state.hasInput).length, total: rows.length })}</span>
      <span>{t('page.toolbar.videos', { count: rows.filter(({ state }) => state.hasVideo).length, total: rows.length })}</span>
    </>
  );
  const menuAction = 'flex min-h-9 w-full items-center gap-2 rounded-md px-2 font-semibold hover:bg-[var(--bg-hover)] disabled:opacity-50';
  return (
    <header className="shot-header relative z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] px-4 py-3">
      <h2 aria-live="polite" className="mr-auto flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
        <LayoutGrid className="h-4 w-4 text-[var(--accent-text)]" />
        {t('page.toolbar.title')}
        {active && <span className="font-mono text-sm">#{getShotDisplayKey(active.shot.id, active.index)}</span>}
      </h2>
      <div className="shot-totals items-center gap-3 text-xs tabular-nums text-[var(--text-secondary)]">{totals}</div>
      <div className="shot-filter-buttons gap-1" role="group" aria-label={t('page.filters.label')}>
        {options.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === filter}
            onClick={() => applyFilter(key)}
            className={`min-h-9 rounded-lg border px-2 text-xs font-semibold ${
              key === filter ? 'border-[var(--accent-text)] bg-[var(--accent-bg)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <select
        value={filter}
        onChange={(event) => applyFilter(event.target.value as ShotFilter)}
        aria-label={t('page.filters.label')}
        className="shot-filter-select min-h-9 rounded-lg border border-[var(--text-muted)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)]"
      >
        {options.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
      </select>
      <ShotMenu label={t('page.toolbar.more')}>
        {(close) => (
          <>
            <div className="flex flex-wrap gap-2 tabular-nums">
              {totals}
              <span>{t('page.toolbar.readiness', { score: qualityScore })}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {t('page.toolbar.aspectRatio')}
              <AspectRatioSelector value={aspectRatio} onChange={onAspectRatioChange} allowSquare={false} disabled={disabled} />
            </div>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={useAIEnhancement} onChange={(event) => onEnhancementChange(event.target.checked)} />
              {t('page.toolbar.aiEnhancement')}
            </label>
            <SystemNotificationToggle />
            <div className="border-t border-[var(--border-primary)] pt-2">
              <button type="button" onClick={() => { close(); onVoiceSettings(); }} disabled={disabled} className={menuAction}>
                <Volume2 size={16} /> {t('page.toolbar.voiceSettings')}
              </button>
              <button type="button" onClick={() => { close(); onBatchDubbing(); }} disabled={disabled} className={menuAction}>
                <Mic size={16} /> {t('page.toolbar.batchDubbing')}
              </button>
              {active && action && (
                <button type="button" onClick={() => { close(); action.run(); }} disabled={disabled} className={menuAction}>
                  <Sparkles size={16} /> {action.label}
                </button>
              )}
              {onBatchFrames && (
                <button type="button" onClick={() => { close(); onBatchFrames(); }} disabled={disabled} className={menuAction}>
                  <Sparkles size={16} /> {t('page.toolbar.regenerateAllStartFrames')}
                </button>
              )}
            </div>
          </>
        )}
      </ShotMenu>
      {active || action ? (
        <button
          ref={active ? navigation.backRef : undefined}
          data-shot-back={active ? true : undefined}
          type="button"
          disabled={!active && disabled}
          onClick={active ? () => navigation.showGrid() : action?.run}
          onKeyDown={(event) => {
            if (active && event.key === 'Escape') navigation.showGrid();
          }}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-3 py-2 text-xs font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
        >
          {active ? <><LayoutGrid size={15} />{t('workbench.header.grid')}</> : action?.label}
        </button>
      ) : null}
    </header>
  );
};

export default ShotToolbar;
