import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight, Image as ImageIcon, Loader2, Lock, Maximize2 } from 'lucide-react';
import type { Shot, WorkspaceEpisode } from '../../core/types';
import type { useResolvedVideoAsset } from '../../hooks/useResolvedVideoUrl';
import { getFailureReason, taskTab, type ShotState, type ShotTab, type ShotTask } from './shotState';
import { getShotEndKeyframe, getShotStartKeyframe, isShotStartFrameUsingWholeNineGrid } from './utils';

interface ShotStageProps {
  shot: Shot;
  state: ShotState;
  tab: ShotTab;
  logs: WorkspaceEpisode['renderLogs'];
  video: ReturnType<typeof useResolvedVideoAsset>;
  onInspect: (task: ShotTask | 'review' | 'narrative') => void;
  onImageClick: (url: string, title: string) => void;
}

const ShotStage: React.FC<ShotStageProps> = ({ shot, state, tab, logs, video, onInspect, onImageClick }) => {
  const { t } = useTranslation('shotExecution');
  const [choice, setChoice] = useState<ShotTask>();
  const start = getShotStartKeyframe(shot)?.imageUrl;
  const gridStart = isShotStartFrameUsingWholeNineGrid(shot);
  const frameTask = state.grid ? 'grid' : 'start';
  const options: { task: ShotTask; url?: string }[] = [
    { task: 'start', url: gridStart ? undefined : start },
    { task: 'grid', url: shot.nineGrid?.imageUrl || (gridStart ? start : undefined) },
    { task: 'end', url: getShotEndKeyframe(shot)?.imageUrl },
    { task: 'video', url: shot.interval?.videoUrl },
  ];
  const media = options.filter((item): item is { task: ShotTask; url: string } => !!item.url);
  const failure = state.failures.find(({ key }) => taskTab(key) === tab) || state.failures[0];
  const preferred = tab === 'picture' ? (failure?.key === 'end' ? 'end' : frameTask) : 'video';
  const selected = media.find(({ task }) => task === choice)
    || media.find(({ task }) => task === preferred)
    || media.find(({ task }) => task === frameTask) || media[0];
  const label = selected && t(`status.task.${selected.task}`);
  const missingForRetry = failure?.key === 'video' && !state.hasInput;
  const nextTask = !shot.actionSummary?.trim() ? 'narrative'
    : state.hasVideo ? 'review' : state.hasInput ? 'video' : frameTask;
  const task = state.locked ? 'review' : missingForRetry ? frameTask
    : failure?.key || state.running || state.waiting || nextTask;
  const status = state.locked ? t('status.locked')
    : failure ? t(`status.failure.${failure.key}`)
    : state.running ? t('status.running', { task: t(`status.task.${state.running}`) })
    : state.waiting ? t('status.queued')
    : task === 'narrative' ? t('workbench.sections.narrative.noAction')
    : state.hasVideo ? t('status.review')
    : state.hasInput ? t('shotCard.pendingVideo') : t(state.grid ? 'status.noGrid' : 'status.noFrame');
  const next = task === 'review' ? t('workbench.tabs.review')
    : missingForRetry ? t('status.frameSetup') : failure ? t('status.retryOptions')
    : task === 'narrative' ? t('workbench.sections.narrative.editActionTitle')
    : task === 'video' ? t('status.videoSetup') : t('status.frameSetup');

  return (
    <section className="shot-stage flex min-h-0 min-w-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className={`flex flex-wrap items-center gap-2 text-sm font-semibold ${failure ? 'text-[var(--error-text)]' : 'text-[var(--text-primary)]'}`}>
          {state.locked ? <Lock size={16} /> : failure ? <AlertCircle size={16} /> : state.running && <Loader2 className="h-4 w-4 motion-safe:animate-spin" />}
          {status}
          {failure?.asset && <span className="text-xs font-normal text-[var(--text-secondary)]">{t('status.previous', { task: t(`status.task.${failure.key}`) })}</span>}
        </div>
        {!state.busy && (
          <button
            type="button"
            onClick={() => onInspect(task)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--accent-text)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-bg)]"
          >
            {next}<ArrowRight size={14} />
          </button>
        )}
      </div>
      {failure && (
        <details className="max-h-32 overflow-auto text-xs leading-5 text-[var(--text-secondary)]">
          <summary className="cursor-pointer font-medium">{t('status.details')} · {t('status.mayCharge')}</summary>
          {state.failures.map(({ key }) => (
            <div key={key} className="mt-1 break-words">
              <button type="button" onClick={() => onInspect(key)} className="mr-2 font-semibold underline">
                {t(`status.failure.${key}`)}
              </button>
              {getFailureReason(shot, key, logs) || t('status.unknown')}
            </div>
          ))}
        </details>
      )}
      <div className="shot-preview relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-[#181715] text-neutral-100">
        {selected?.task === 'video' ? (
          video.url ? <video src={video.url} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-contain" /> : (
            <p className="max-w-md px-4 text-center text-sm leading-6">
              {t(video.status === 'loading' ? 'video.preview.loadingDetail' : 'video.preview.unavailableDetail')}
            </p>
          )
        ) : selected?.url ? (
          <button
            type="button"
            aria-label={`${t('keyframe.viewLargeImage')} · ${label}`}
            className="absolute inset-0 flex h-full w-full items-center justify-center"
            onClick={() => onImageClick(selected.url, label)}
          >
            <img src={selected.url} alt={label} className="h-full w-full object-contain" />
            <span className="absolute bottom-3 right-3 rounded-md bg-black/75 p-2 text-white"><Maximize2 size={16} /></span>
          </button>
        ) : (
          <div className="flex max-w-md flex-col items-center gap-3 p-5 text-center">
            <ImageIcon size={28} />
            <p className="line-clamp-3 text-sm leading-relaxed">{shot.actionSummary || t('keyframe.notGenerated')}</p>
          </div>
        )}
      </div>
      {!!media.length && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('workbench.preview')}>
          {media.map(({ task }) => (
            <button
              key={task}
              type="button"
              aria-pressed={selected?.task === task}
              onClick={() => setChoice(task)}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${selected?.task === task
                ? 'border-[var(--accent-text)] bg-[var(--accent-bg)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
            >
              {t(`status.task.${task}`)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

export default ShotStage;
