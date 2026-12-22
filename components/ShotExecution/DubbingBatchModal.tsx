import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Mic, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CharacterVoiceBinding, ShotDubbing, WorkspaceEpisode } from '../../core/types';
import {
  buildDubbingBatchItems,
  DubbingBatchItem,
  getShotDisplayLabel,
  runDubbingBatch,
} from '../../services/dubbingBatchService';
import { getVoiceSourceLabelKey } from '../../services/voiceCastService';
import { logVoiceEvent } from '../../services/voiceLayerEvents';
import VoiceModalShell from '../VoiceModalShell';
import VoiceBindingModal from '../VisualDevelopment/VoiceBindingModal';
import { availableForDubbing, groupSpeakers, localDubbingAudio } from './voicePreflight';
import { isShotLocked } from './shotState';
import SpeakerPreview, { VoiceTiming } from './SpeakerPreview';

interface DubbingBatchModalProps {
  open: boolean;
  project: WorkspaceEpisode;
  language: string;
  onClose: () => void;
  onBindVoice?: (characterId: string, binding?: CharacterVoiceBinding) => void;
  onUpdateShotDubbing: (shotId: string, dubbing: ShotDubbing) => void;
  formatError: (error: unknown) => string;
}

type ItemRunState = 'idle' | 'running' | 'success' | 'failed';

const DubbingBatchModal: React.FC<DubbingBatchModalProps> = ({
  open,
  project,
  language,
  onClose,
  onBindVoice,
  onUpdateShotDubbing,
  formatError,
}) => {
  const { t } = useTranslation('shotExecution');
  const items = useMemo(() => open ? buildDubbingBatchItems(project) : [], [open, project]);
  const speakers = useMemo(() => groupSpeakers(project, items), [project, items]);
  const shared = speakers.filter((group) => group.sharedDefault);
  const available = useMemo(() => new Set(items
    .filter((item) => availableForDubbing(project.shots[item.shotIndex]))
    .map(({ shotId }) => shotId)), [items, project.shots]);
  const canSelect = (item: DubbingBatchItem) => !!item.text && available.has(item.shotId);

  const [scope, setScope] = useState<'missing' | 'all'>('missing');
  const [bindingId, setBindingId] = useState<string>();
  const [review, setReview] = useState<DubbingBatchItem[]>();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [itemStates, setItemStates] = useState<Record<string, ItemRunState>>({});
  const [runSummary, setRunSummary] = useState<{ success: number; failed: number } | null>(null);

  const pauseRef = useRef(false);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const batchTotalRef = useRef(0);
  const batchDoneRef = useRef(0);
  const batchSuccessRef = useRef(0);
  const batchFailedRef = useRef(0);

  const defaultSelection = (list: DubbingBatchItem[], nextScope: 'missing' | 'all') => {
    const next = new Set<string>();
    list.forEach((item) => {
      if (!canSelect(item)) return;
      if (nextScope === 'all' || item.status !== 'completed') next.add(item.shotId);
    });
    return next;
  };

  useEffect(() => {
    if (!open) return;
    setScope('missing');
    setBindingId(undefined);
    setReview(undefined);
    setSelectedIds(defaultSelection(buildDubbingBatchItems(project), 'missing'));
    setIsRunning(false);
    setIsPaused(false);
    setProgress({ done: 0, total: 0 });
    setItemStates({});
    setRunSummary(null);
    pauseRef.current = false;
    stopRef.current = false;
    pendingIdsRef.current = new Set();
    return () => { stopRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const selectedItems = items.filter((item) => canSelect(item) && selectedIds.has(item.shotId) && (scope === 'all' || item.status !== 'completed'));
  const skippedCount = items.filter((item) => !item.text).length;

  const handleScopeChange = (nextScope: 'missing' | 'all') => {
    if (isRunning) return;
    setScope(nextScope);
    setSelectedIds(defaultSelection(items, nextScope));
    // 切换范围后旧任务剩余队列作废，避免「继续」跑错范围
    pendingIdsRef.current = new Set();
    setIsPaused(false);
  };

  const toggleItem = (shotId: string) => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(shotId)) next.delete(shotId);
      else next.add(shotId);
      return next;
    });
    pendingIdsRef.current = new Set();
    setIsPaused(false);
  };

  const runPending = async (ids: Set<string>, approved?: DubbingBatchItem[]) => {
    if (runningRef.current) return;
    const freshItems = buildDubbingBatchItems(project);
    const runItems = freshItems.filter((item) => canSelect(item) && ids.has(item.shotId) && (scope === 'all' || item.status !== 'completed'));
    if (!runItems.length) {
      pendingIdsRef.current.clear();
      setIsPaused(false);
      return;
    }
    if (scope === 'all' && JSON.stringify(approved) !== JSON.stringify(runItems)) {
      setReview(runItems);
      return;
    }

    const continuing = pendingIdsRef.current.size > 0 && runItems.every(item => pendingIdsRef.current.has(item.shotId));
    runningRef.current = true;
    pendingIdsRef.current = new Set(runItems.map((item) => item.shotId));
    pauseRef.current = false;
    stopRef.current = false;
    setIsRunning(true);
    setIsPaused(false);
    setRunSummary(null);
    const runStartedAt = Date.now();
    logVoiceEvent('dubbing_batch_started', {
      total: runItems.length,
      mode: scope,
      retryOnly: runItems.length === 1 && itemStates[runItems[0].shotId] === 'failed',
    });
    if (!continuing) {
      batchDoneRef.current = 0;
      batchSuccessRef.current = 0;
      batchFailedRef.current = 0;
    }
    batchTotalRef.current = batchDoneRef.current + runItems.length;
    setProgress({ done: batchDoneRef.current, total: batchTotalRef.current });
    setItemStates((prev) => {
      const next = { ...prev };
      runItems.forEach((item) => { next[item.shotId] = 'idle'; });
      return next;
    });

    const succeededIds: string[] = [];
    const result = await runDubbingBatch({
      items: runItems,
      language,
      shouldPause: () => pauseRef.current,
      shouldStop: () => stopRef.current,
      formatError,
      onShotState: (shotId, dubbing) => {
        onUpdateShotDubbing(shotId, dubbing);
        if (dubbing.status === 'completed') succeededIds.push(shotId);
        setItemStates((prev) => ({
          ...prev,
          [shotId]: dubbing.status === 'generating' ? 'running' : dubbing.status === 'completed' ? 'success' : 'failed',
        }));
      },
      onProgress: (done) => {
        setProgress({ done: batchDoneRef.current + done, total: batchTotalRef.current });
      },
    }).finally(() => {
      runningRef.current = false;
      setIsRunning(false);
    });

    batchSuccessRef.current += result.success;
    batchFailedRef.current += result.failed;
    batchDoneRef.current += result.processedIds.length;
    result.processedIds.forEach((id) => pendingIdsRef.current.delete(id));

    // 「仅补缺失与失败项」模式下，成功项从勾选中移除，避免再次点击重复生成
    if (scope === 'missing' && succeededIds.length) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        succeededIds.forEach((id) => next.delete(id));
        return next;
      });
    }

    logVoiceEvent('dubbing_batch_finished', {
      total: runItems.length,
      success: result.success,
      failed: result.failed,
      paused: result.paused,
      stopped: result.stopped,
      durationMs: Date.now() - runStartedAt,
    });
    setIsPaused(result.paused && !result.stopped && pendingIdsRef.current.size > 0);
    if (result.stopped || result.paused) return;
    setRunSummary({ success: batchSuccessRef.current, failed: batchFailedRef.current });
  };

  const handleRetryItem = (shotId: string) => {
    if (isRunning || isPaused) return;
    void runPending(new Set([shotId]));
  };

  const handleStart = () => {
    if (isRunning || isPaused) return;
    // 停止后继续：只处理尚未跑完的项，避免重复生成已完成镜头
    if (pendingIdsRef.current.size > 0) {
      void runPending(new Set(pendingIdsRef.current));
      return;
    }
    // 以最新项目状态过滤：仅补缺失模式下不重复生成已完成镜头
    if (!selectedItems.length) return;
    void runPending(new Set(selectedItems.map((item) => item.shotId)));
  };

  const handlePause = () => {
    pauseRef.current = true;
    setIsPaused(true);
  };

  const handleResume = () => {
    if (isRunning) return;
    const remaining = new Set(pendingIdsRef.current);
    if (!remaining.size) {
      // 重新跑失败/选中项
      void runPending(new Set(selectedItems.map((item) => item.shotId)));
      return;
    }
    void runPending(remaining);
  };

  const handleStop = () => {
    stopRef.current = true;
    pauseRef.current = false;
  };

  const failedIds = new Set(items
    .filter((item) => canSelect(item) && item.status !== 'completed' &&
      (itemStates[item.shotId] ? itemStates[item.shotId] === 'failed' : item.status === 'failed'))
    .map((item) => item.shotId));
  const remainingCount = pendingIdsRef.current.size;

  const renderStatus = (item: DubbingBatchItem) => {
    const state = itemStates[item.shotId];
    const shot = project.shots[item.shotIndex];
    if (isShotLocked(shot)) return <span>{t('status.locked')}</span>;
    if (state === 'running' || !available.has(item.shotId)) {
      return (
        <span className="flex items-center gap-1 text-[11px] text-[var(--accent-text)]">
          <Loader2 className="h-3 w-3 animate-spin" />
          {t('dubbing.batch.statusRunning')}
        </span>
      );
    }
    if (state === 'success' || item.status === 'completed') {
      return (
        <span className="flex items-center gap-1 text-[11px] text-[var(--success-text)]">
          <CheckCircle2 className="h-3 w-3" />
          {t('dubbing.batch.statusCompleted')}
        </span>
      );
    }
    if (state === 'failed' || item.status === 'failed') {
      return (
        <span className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--error-text)]" title={item.error}>
          <AlertCircle className="h-3 w-3" />
          {t('dubbing.batch.statusFailed')}
          {!isRunning && !isPaused && (
            <button
              type="button"
              onClick={() => handleRetryItem(item.shotId)}
              className="ml-1 inline-flex items-center gap-0.5 rounded border border-[var(--border-secondary)] px-1.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-primary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              {t('dubbing.batch.retryItem')}
            </button>
          )}
        </span>
      );
    }
    if (item.status === 'no-text') {
      return <span className="text-[11px] text-[var(--text-muted)]">{t('dubbing.batch.statusNoText')}</span>;
    }
    return <span className="text-[11px] text-[var(--text-tertiary)]">{t('dubbing.batch.statusPending')}</span>;
  };

  const character = bindingId && project.scriptData?.characters.find(item => item.id === bindingId);
  if (character && onBindVoice) return (
    <VoiceBindingModal character={character} episode={project}
      onClose={() => setBindingId(undefined)}
      onSave={binding => { onBindVoice(character.id, binding); setBindingId(undefined); }} />
  );

  if (review) {
    const title = t('dubbing.batch.overwriteTitle');
    const cancel = () => setReview(undefined);
    return (
      <VoiceModalShell key="review" title={title} ariaLabel={title} onClose={cancel} footer={(
        <>
          <button type="button" className="min-h-10 text-sm" onClick={cancel}>{t('common:actions.cancel')}</button>
          <button type="button" className="min-h-10 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-on)]"
            onClick={() => {
              setReview(undefined);
              void runPending(new Set(review.map(item => item.shotId)), review);
            }}>{t('dubbing.batch.confirmRegenerate')}</button>
        </>
      )}>
        <p className="text-sm leading-6 text-[var(--text-primary)]">{t('dubbing.batch.overwriteHint', {
          total: review.length, count: review.filter(item => project.shots[item.shotIndex]?.dubbing?.audioUrl).length,
        })}</p>
        <p className="text-sm text-[var(--text-secondary)]">{review.map(item => item.shotLabel).join(' · ')}</p>
      </VoiceModalShell>
    );
  }

  return (
    <VoiceModalShell
      title={t('dubbing.batch.title')}
      subtitle={t('dubbing.batch.subtitle')}
      icon={<Mic className="h-4 w-4 shrink-0 text-[var(--accent)]" />}
      ariaLabel={t('dubbing.batch.title')}
      onClose={onClose}
      closeDisabled={isRunning}
      maxWidthClassName="max-w-3xl"
      bodyClassName="space-y-3"
      footer={(
        <>
          <div className="text-[11px] text-[var(--text-muted)]">
            {isRunning
              ? t('dubbing.batch.runningHint')
              : isPaused && remainingCount > 0
                ? t('dubbing.batch.pausedHint', { count: remainingCount })
                : t('dubbing.batch.idleHint')}
          </div>
          <div className="flex items-center gap-2">
            {isRunning ? (
              <>
                <button
                  type="button"
                  onClick={handlePause}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Pause className="h-3.5 w-3.5" />
                  {t('dubbing.batch.pause')}
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--error-border)] px-3 py-2 text-xs font-semibold text-[var(--error-text)]"
                >
                  <Square className="h-3.5 w-3.5" />
                  {t('dubbing.batch.stop')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {t('common:actions.close')}
                </button>
                {isPaused && remainingCount > 0 ? (
                  <button
                    type="button"
                    onClick={handleResume}
                    className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-on)] hover:bg-[var(--accent-hover)]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t('dubbing.batch.resume')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStart}
                    disabled={!selectedItems.length}
                    className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-on)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t('dubbing.batch.start')}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    >
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {t('dubbing.batch.scopeLabel')}
            </span>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="radio"
                name="dubbing-batch-scope"
                checked={scope === 'missing'}
                onChange={() => handleScopeChange('missing')}
                disabled={isRunning}
                className="accent-[var(--accent)]"
              />
              {t('dubbing.batch.scopeMissing')}
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="radio"
                name="dubbing-batch-scope"
                checked={scope === 'all'}
                onChange={() => handleScopeChange('all')}
                disabled={isRunning}
                className="accent-[var(--accent)]"
              />
              {t('dubbing.batch.scopeAll')}
            </label>
            <span className="ml-auto text-[11px] text-[var(--text-tertiary)]">
              {t('dubbing.batch.willProcess', { count: selectedItems.length, skipped: skippedCount })}
            </span>
          </div>

          {shared.length > 0 && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs leading-5 text-[var(--warning-text)]">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {t('dubbing.batch.sharedDefault', { voices: [...new Set(shared.map(({ voice }) => voice))].join(', ') })}
            </div>
          )}
          <div className="max-h-[46vh] overflow-x-auto overflow-y-auto rounded-lg border border-[var(--border-primary)]">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-tertiary)]">
                <tr>
                  <th className="w-8 px-3 py-2" />
                  <th className="px-2 py-2">{t('dubbing.batch.columns.shot')}</th>
                  <th className="px-2 py-2">{t('dubbing.batch.columns.mode')}</th>
                  <th className="px-2 py-2">{t('dubbing.batch.columns.text')}</th>
                  <th className="px-2 py-2">{t('dubbing.batch.columns.voice')}</th>
                  <th className="px-2 py-2">{t('dubbing.batch.columns.status')}</th>
                </tr>
              </thead>
              {speakers.map((group) => {
                const name = group.name || t(group.narration ? 'dubbing.batch.modeNarration' : 'dubbing.batch.unknownSpeaker');
                return (
              <tbody key={group.key}>
                <tr className="border-t border-[var(--border-primary)] bg-[var(--bg-hover)]">
                  <th scope="rowgroup" colSpan={6} className="px-3 py-2 text-xs text-[var(--text-primary)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {name} · {group.voice} · {t('dubbing.batch.lineCount', { count: group.items.length })}
                        {group.sharedDefault && <span className="ml-2 text-[var(--warning-text)]">{t('dubbing.batch.sharedLabel')}</span>}
                      </span>
                      <div className="flex items-center gap-3">
                        {onBindVoice && group.characterId && !isRunning && !isPaused && (
                          <button type="button" className="min-h-8 font-medium text-[var(--accent-text)] underline"
                            onClick={() => setBindingId(group.characterId)}>{t('dubbing.batch.bindVoice', { name })}</button>
                        )}
                        <SpeakerPreview group={group} name={name} />
                      </div>
                    </div>
                  </th>
                </tr>
                {group.items.map((item) => {
                  const shot = project.shots[item.shotIndex];
                  const isNoText = !item.text;
                  const selectable = canSelect(item) && (scope === 'all' || item.status !== 'completed');
                  const checked = selectedIds.has(item.shotId) && selectable;
                  const isCurrent = itemStates[item.shotId] === 'running';
                  return (
                    <tr
                      key={item.shotId}
                      className={`border-t border-[var(--border-primary)] ${
                        isCurrent ? 'bg-[var(--accent-bg)]' : checked && !isNoText ? 'bg-[var(--bg-elevated)]/50' : ''
                      }`}
                    >
                      <td className="px-3 py-2 align-top">
                        <input
                          type="checkbox"
                          checked={checked && !isNoText}
                          disabled={!selectable || isRunning}
                          onChange={() => toggleItem(item.shotId)}
                          aria-label={getShotDisplayLabel(item.shotIndex)}
                          className="accent-[var(--accent)]"
                        />
                      </td>
                      <td className="px-2 py-2 align-top font-mono text-[var(--text-secondary)]">{item.shotLabel}</td>
                      <td className="px-2 py-2 align-top text-[var(--text-secondary)]">
                        {item.mode === 'dialogue' ? t('dubbing.batch.modeDialogue') : t('dubbing.batch.modeNarration')}
                      </td>
                      <td className="max-w-[220px] px-2 py-2 align-top text-[var(--text-tertiary)]">
                        <span className="line-clamp-2" title={item.text}>{item.text || '—'}</span>
                        {item.text && <span className="text-[11px] text-[var(--text-muted)]">{t(`dubbing.batch.source.${item.textSource}`)}</span>}
                        {item.text && (
                          <VoiceTiming
                            text={item.text}
                            language={language}
                            audio={localDubbingAudio(shot, item)}
                            planned={Number(shot.interval?.duration) || Number(project.scriptData?.planningShotDuration)}
                          />
                        )}
                      </td>
                      <td className="px-2 py-2 align-top">
                        <div className="text-[var(--text-secondary)]">
                          {item.characterName ? `${item.characterName} → ${item.voiceLabel}` : item.voiceLabel}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {group.name && (item.voiceSource === 'episode-default' || item.voiceSource === 'model-default')
                            ? t('dubbing.batch.voiceUnbound')
                            : item.voiceSource === 'character' && item.characterName
                              ? t(getVoiceSourceLabelKey(item.voiceSource), { character: item.characterName })
                              : t(getVoiceSourceLabelKey(item.voiceSource))}
                        </div>
                      </td>
                      <td className="px-2 py-2 align-top">{renderStatus(item)}</td>
                    </tr>
                  );
                })}
              </tbody>
                );
              })}
            </table>
          </div>

          {(isRunning || isPaused) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                <span>{t('dubbing.batch.progress', { done: progress.done, total: progress.total })}</span>
                <span>{progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-hover)]">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                />
              </div>
            </div>
          )}

          {!isPaused && !isRunning && (runSummary || failedIds.size > 0) && (
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">
                {runSummary ? t('dubbing.batch.summaryMessage', { success: runSummary.success, failed: runSummary.failed })
                  : t('status.mayCharge')}
              </span>
              {failedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => void runPending(failedIds)}
                  className="flex items-center gap-1 rounded border border-[var(--border-secondary)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t('dubbing.batch.retryFailed')} ({failedIds.size})
                </button>
              )}
            </div>
          )}
    </VoiceModalShell>
  );
};

export default DubbingBatchModal;
