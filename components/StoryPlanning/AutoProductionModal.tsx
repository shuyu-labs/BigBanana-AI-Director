import React, { useState } from 'react';
import {
  Clapperboard,
  Image as ImageIcon,
  Loader2,
  Lock,
  Sparkles,
  Video as VideoIcon,
  Wand2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { getSelectableVideoModels } from '../../services/modelRegistry';
import { BudgetInput, formatPrice, ProductionApproval, quoteProduction, trialPlan } from '../../services/productionBudget';
import type { AutoProductionPlan } from '../../core/types';
import {
  getAutoProductionDecisionSourceLabel,
  getAutoProductionPlanLabel,
  getAvailableStoryboardGridPanelCounts,
  type ShotPlanChange,
} from '../../services/autoProductionService';

interface Props {
  isOpen: boolean;
  plan: AutoProductionPlan | null;
  isPlanLoading?: boolean;
  isStarting?: boolean;
  onClose: () => void;
  onConfirm: (plan: AutoProductionPlan, approval: ProductionApproval) => void;
  onRecommend?: () => void;
  onShotChange: (shotId: string, updates: ShotPlanChange) => void;
}

const summaryCardClass =
  'rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]/70 px-4 py-4';

const modeButtonBaseClass =
  'rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

const decisionSourceClassMap: Record<string, string> = {
  existing: 'border-[var(--border-primary)] bg-[var(--bg-sunken)] text-[var(--text-tertiary)]',
  ai: 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]',
  manual: 'border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]',
  rule: 'border-[var(--border-primary)] bg-[var(--bg-sunken)] text-[var(--text-tertiary)]',
};

const AutoProductionModal: React.FC<Props> = ({
  isOpen,
  plan,
  isPlanLoading = false,
  isStarting = false,
  onClose,
  onConfirm,
  onRecommend,
  onShotChange,
}) => {
  const { t, i18n } = useTranslation(['storyPlanning', 'common', 'studio']);
  const [input, setInput] = useState<BudgetInput>({ limit: '', image: '', video: '', text: '' });
  const [trialId, setTrialId] = useState('');
  const dialog = useDialogFocus<HTMLDivElement>(isOpen && !!plan, { onEscape: onClose, escapeEnabled: !isStarting });
  const models = React.useMemo(() => getSelectableVideoModels(), [isOpen]);
  if (!isOpen || !plan) return null;

  const trial = plan.shots.find(shot => shot.shotId === trialId && shot.videoCountRemaining);
  const scoped = trial ? trialPlan(plan, trial) : plan;
  const { summary } = scoped;
  const quote = quoteProduction(scoped, input);
  const field = (name: keyof BudgetInput) => (
    <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
      {t(`studio:budget.${name}`)}
      <input type="number" min="0.000001" step="any" inputMode="decimal" placeholder="USD"
        value={input[name]} onChange={event => setInput({ ...input, [name]: event.target.value })}
        className="w-28 rounded-md bg-[var(--bg-base)] border border-[var(--border-secondary)] px-2 py-2 text-sm text-[var(--text-primary)]" />
    </label>
  );
  const hasRemainingWork = summary.remainingImageCount > 0 || summary.remainingVideoCount > 0;
  const panelCountOptions = getAvailableStoryboardGridPanelCounts();

  return (
    <div className="fixed inset-0 z-[120] bg-black/65 p-4 backdrop-blur-sm">
      <div className="flex h-full items-center justify-center">
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-label={t('autoProduction.title')}
          tabIndex={-1}
          className="flex max-h-[calc(100vh-2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] border border-[var(--border-primary)] bg-[var(--bg-base)] shadow-2xl outline-none sm:max-h-[calc(100vh-3rem)]"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--border-primary)] px-6 py-5">
            <div className="min-w-0">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.24em] text-[var(--accent-text)]">
                <Sparkles className="h-3.5 w-3.5" />
                {t('autoProduction.badge')}
              </div>
              <h3 className="text-2xl font-bold text-[var(--text-primary)]">{t('autoProduction.title')}</h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--text-tertiary)]">
                {t(scoped.scope === 'episode' ? 'autoProduction.description' : 'studio:budget.shotsHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isStarting}
              className="rounded-lg border border-[var(--border-primary)] px-3 py-2 text-xs font-semibold text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('autoProduction.close')}
            </button>
          </div>

          <div className="min-h-0 overflow-y-auto">
            <div className="grid gap-5 px-4 pb-6 pt-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(340px,0.8fr)] lg:items-start">
              <div className="space-y-4">
                {onRecommend && <button type="button" onClick={onRecommend} disabled={isPlanLoading || isStarting}
                  className="text-sm min-h-9 underline text-[var(--accent-text)]">{t('studio:budget.recommend')}</button>}
                {isPlanLoading && (
                  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]/80 px-4 py-3 text-sm text-[var(--text-primary)]">
                    <div className="flex items-center gap-2 font-semibold">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t('autoProduction.aiRefiningTitle')}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-tertiary)]">{t('autoProduction.aiRefiningHint')}</p>
                  </div>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  <div className={summaryCardClass}>
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      <ImageIcon className="h-3.5 w-3.5" />
                      {t('autoProduction.remainingImages')}
                    </div>
                    <div className="mt-3 text-3xl font-bold text-[var(--text-primary)]">{summary.remainingImageCount}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.remainingImagesHint')}</div>
                    <div className="mt-3 text-xs leading-6 text-[var(--text-muted)]">
                      {t('autoProduction.remainingImagesBreakdown', {
                        characters: summary.remainingCharacterImageCount,
                        scenes: summary.remainingSceneImageCount,
                        props: summary.remainingPropImageCount,
                        keyframes: summary.remainingKeyframeImageCount,
                        nineGrid: summary.remainingNineGridImageCount,
                      })}
                    </div>
                  </div>

                  <div className={summaryCardClass}>
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      <VideoIcon className="h-3.5 w-3.5" />
                      {t('autoProduction.remainingVideos')}
                    </div>
                    <div className="mt-3 text-3xl font-bold text-[var(--text-primary)]">{summary.remainingVideoCount}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.remainingVideosHint')}</div>
                    <div className="mt-3 text-xs leading-6 text-[var(--text-muted)]">
                      {t('autoProduction.remainingVideosBreakdown', {
                        images: summary.totalImageCount,
                        videos: summary.totalVideoCount,
                      })}
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div className={summaryCardClass}>
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      <Clapperboard className="h-3.5 w-3.5" />
                      {t('autoProduction.nineGridShots')}
                    </div>
                    <div className="mt-3 text-xl font-bold text-[var(--text-primary)]">{summary.nineGridShotCount}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.nineGridShotsHint')}</div>
                  </div>

                  <div className={summaryCardClass}>
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      <Wand2 className="h-3.5 w-3.5" />
                      {t('autoProduction.keyframeShots')}
                    </div>
                    <div className="mt-3 text-xl font-bold text-[var(--text-primary)]">{summary.keyframeShotCount}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.keyframeShotsHint')}</div>
                  </div>

                  <div className={summaryCardClass}>
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      <Sparkles className="h-3.5 w-3.5" />
                      {t('autoProduction.defaultAspectRatio')}
                    </div>
                    <div className="mt-3 text-xl font-bold text-[var(--text-primary)]">{plan.aspectRatio}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.defaultAspectRatioHint')}</div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50">
                  <div className="border-b border-[var(--border-primary)] px-4 py-3">
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">{t('autoProduction.shotPlanningTitle')}</h4>
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">{t('autoProduction.shotPlanningHint')}</p>
                  </div>

                  <div className="max-h-[48vh] space-y-3 overflow-y-auto px-4 py-4 lg:max-h-[520px]">
                    {scoped.shots.map((shot) => {
                      const sourceClassName =
                        decisionSourceClassMap[shot.decisionSource] || decisionSourceClassMap.rule;
                      const shotDone = shot.videoCountRemaining === 0;
                      const model = models.find(item => item.id === shot.modelId);
                      const durations = model?.params.supportedDurations || [];

                      return (
                        <div key={shot.shotId} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-base)]/80 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-[var(--text-primary)]">{shot.shotLabel}</span>
                                <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest ${sourceClassName}`}>
                                  {getAutoProductionDecisionSourceLabel(shot.decisionSource)}
                                </span>
                                {!shot.isEditable && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-secondary)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                                    <Lock className="h-3 w-3" />
                                    {t('autoProduction.existingVideo')}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-[var(--text-muted)]">{getAutoProductionPlanLabel(plan, shot)}</p>
                            </div>

                            <div className="rounded-full border border-[var(--border-secondary)] px-2.5 py-1 text-[11px] text-[var(--text-tertiary)]">
                              {shotDone
                                ? t('autoProduction.shotDone')
                                : t('autoProduction.shotRemaining', {
                                    images: shot.imageCountRemaining,
                                    videos: shot.videoCountRemaining,
                                  })}
                            </div>
                          </div>

                          {shot.isEditable && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[var(--text-primary)]">
                            <select className="min-h-9 max-w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-2"
                              aria-label={t('studio:budget.model', { label: shot.shotLabel })} value={shot.modelId}
                              disabled={isStarting} onChange={event => onShotChange(shot.shotId, { modelId: event.target.value })}>
                              {!model && <option disabled value={shot.modelId}>{shot.modelId}</option>}
                              {models.map(item => <option key={item.id} value={item.id}
                                disabled={!item.params.supportedAspectRatios.includes(plan.aspectRatio)}>{item.name}</option>)}
                            </select>
                            <select className="min-h-9 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-2"
                              aria-label={t('studio:budget.duration', { label: shot.shotLabel })} value={shot.duration}
                              disabled={isStarting || durations.length < 2} onChange={event => {
                                const duration = durations.find(value => value === Number(event.target.value));
                                if (duration) onShotChange(shot.shotId, { duration });
                              }}>
                              {durations.map(value => <option key={value} value={value}>{value}s</option>)}
                            </select>
                          </div>}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isStarting || !shot.isEditable}
                              aria-pressed={shot.mode === 'storyboard-grid'}
                              onClick={() => onShotChange(shot.shotId, { mode: 'storyboard-grid' })}
                              className={`${modeButtonBaseClass} ${
                                shot.mode === 'storyboard-grid'
                                  ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                                  : 'border-[var(--border-primary)] bg-[var(--bg-sunken)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {t('autoProduction.storyboardGrid')}
                            </button>

                            <button
                              type="button"
                              disabled={isStarting || !shot.isEditable}
                              aria-pressed={shot.mode === 'keyframes'}
                              onClick={() => onShotChange(shot.shotId, { mode: 'keyframes' })}
                              className={`${modeButtonBaseClass} ${
                                shot.mode === 'keyframes'
                                  ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                                  : 'border-[var(--border-primary)] bg-[var(--bg-sunken)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {t('autoProduction.keyframes')}
                            </button>

                            {shot.mode === 'storyboard-grid' && (
                              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-2 py-2">
                                <span className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t('autoProduction.panelCount')}</span>
                                {panelCountOptions.map((panelCount) => (
                                  <button
                                    key={panelCount}
                                    type="button"
                                    disabled={isStarting || !shot.isEditable}
                                    aria-pressed={shot.panelCount === panelCount}
                                    onClick={() => onShotChange(shot.shotId, { mode: 'storyboard-grid', panelCount })}
                                    className={`${modeButtonBaseClass} min-w-[52px] px-2 py-1.5 ${
                                      shot.panelCount === panelCount
                                        ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                                        : 'border-[var(--border-primary)] bg-[var(--bg-base)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('autoProduction.panelCountValue', { count: panelCount })}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {shot.reason && i18n.language.startsWith('zh') &&
                            <p className="mt-3 text-xs leading-6 text-[var(--text-tertiary)]">{shot.reason}</p>}
                          {!shot.isEditable && (
                            <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{t('autoProduction.reuseExistingVideoHint')}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-4 max-lg:order-first">
                <div className="space-y-3 rounded-xl border border-[var(--accent-border)] px-4 py-3 bg-[var(--bg-surface)]">
                  <label className="block text-sm font-semibold text-[var(--text-primary)]">
                    {t('studio:budget.scope')}
                    <select value={trialId} onChange={event => setTrialId(event.target.value)}
                      className="mt-1 block min-h-10 px-2 w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-base)]">
                      <option value="">{t(plan.scope === 'shots' ? 'studio:budget.shots' : 'studio:budget.all')}</option>
                      {plan.shots.filter(shot => shot.videoCountRemaining).map(shot =>
                        <option key={shot.shotId} value={shot.shotId}>{t('studio:budget.trial', { label: shot.shotLabel })}</option>)}
                    </select>
                  </label>
                  {trial && <p className="text-xs leading-5 text-[var(--accent-text)]">{t('studio:budget.trialHint')}</p>}
                  <div className="flex flex-wrap gap-2 justify-between items-baseline">
                    <strong className="text-sm text-[var(--text-primary)]">{t(quote.complete ? 'studio:budget.total' : 'studio:budget.known')}</strong>
                    <strong className="text-xl tabular-nums text-[var(--text-primary)]">
                      {quote.known ? formatPrice(quote.known) : t('studio:budget.unknown')}
                      {quote.complete && quote.textPrice && quote.limit && quote.limit > quote.known && ` – ${formatPrice(quote.limit)}`}
                    </strong>
                  </div>
                  <p className="text-xs leading-5 text-[var(--text-secondary)]">{t('studio:budget.rates', {
                    images: quote.imageCount, videos: quote.videos.length, texts: quote.textCount, date: new Date(scoped.createdAt).toLocaleString(),
                  })}</p>
                  <p className="text-xs leading-5 text-[var(--text-secondary)]">{t('studio:budget.reuse', {
                    images: summary.totalImageCount - summary.remainingImageCount,
                    videos: summary.totalVideoCount - summary.remainingVideoCount,
                  })}</p>
                  <details className="text-xs text-[var(--text-secondary)]">
                    <summary className="cursor-pointer py-1">{t('studio:budget.details')}</summary>
                    {quote.imageCount > 0 && <p className="py-1">{quote.imageId} × {quote.imageCount} · {quote.imagePrice ? formatPrice(quote.imagePrice * quote.imageCount) : t('studio:budget.unknown')}</p>}
                    {quote.textCount > 0 && <p className="py-1">{t('studio:budget.textCalls', { count: quote.textCount })} · {quote.textPrice ? formatPrice(quote.textPrice * quote.textCount) : t('studio:budget.unknown')}</p>}
                    {quote.videos.map(video => <p key={video.shotId} className="py-1">{video.shotId} · {video.modelId} · {video.duration}s · {video.amount ? formatPrice(video.amount) : t('studio:budget.unknown')}</p>)}
                  </details>
                  {quote.unknownImages && field('image')}
                  {quote.unknownVideos.length > 0 && field('video')}
                  {field('text')}
                  {field('limit')}
                  <p className="text-xs leading-5 text-[var(--text-secondary)]">{t('studio:budget.notice')}</p>
                  {!quote.valid && hasRemainingWork && <p role="status" className="text-xs font-medium text-[var(--warning-text)]">
                    {t(!quote.compatible ? 'studio:budget.incompatible' : !quote.complete ? 'studio:budget.needRates' : quote.limit && quote.limit < quote.known ? 'studio:budget.over' : 'studio:budget.needLimit')}
                  </p>}
                </div>
                <button type="button"
                  onClick={() => onConfirm(scoped, { input, trial: !!trial, quoteId: quote.quoteId })}
                  disabled={isStarting || isPlanLoading || !hasRemainingWork || !quote.valid || (!!trialId && !trial)}
                  className="w-full rounded-xl bg-[var(--btn-primary-bg)] px-4 py-3 text-sm font-bold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50">
                  {isStarting ? t('autoProduction.starting') : trial ? t('studio:budget.confirmTrial', { label: trial.shotLabel }) : t('autoProduction.confirmAndStart')}
                </button>
                <details className="border-t border-[var(--border-primary)] py-2">
                  <summary className="cursor-pointer text-sm font-bold text-[var(--text-primary)]">{t('autoProduction.executionOrderTitle')}</summary>
                  <div className="mt-3 space-y-3 text-sm leading-6 text-[var(--text-tertiary)]">
                    {scoped.scope === 'episode' && <p>{t('autoProduction.executionOrderStep1')}</p>}
                    <p>{t('autoProduction.executionOrderStep2')}</p>
                    <p>{t('autoProduction.executionOrderStep3')}</p>
                    <p>{t('autoProduction.executionOrderStep4')}</p>
                  </div>
                </details>

                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 p-5">
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">{t('autoProduction.preflightTitle')}</h4>
                  <div className="mt-3 space-y-2 text-xs leading-6 text-[var(--text-muted)]">
                    <p>{t('autoProduction.preflightSummary', { images: summary.remainingImageCount, videos: summary.remainingVideoCount })}</p>
                    <p>{t('autoProduction.preflightHint')}</p>
                    {!hasRemainingWork && <p className="text-[var(--accent-text)]">{t('autoProduction.preflightNoWork')}</p>}
                  </div>
                </div>

              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AutoProductionModal;
