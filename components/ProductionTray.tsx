import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './DeliveryCenter/CutOSEditor/ui/dialog';
import type { ShotExecutionController, WorkspaceEpisode } from '../core/types';
import { canRestoreVideo, forgetTask, persistTaskVideo, ProductionTask } from '../services/productionTasks';
import { reconcileVideo } from '../services/ai/video';
import { getShotDisplayKey } from '../services/storyboardIdUtils';
import { finalizeMediaHistory, normalizeMediaHistory, pushMediaHistory } from './ShotExecution/utils';

interface Props {
  episode: WorkspaceEpisode;
  tasks: ProductionTask[];
  onClose: () => void;
  onUpdate: (update: (prev: WorkspaceEpisode) => WorkspaceEpisode) => void;
  onOpenShot: ShotExecutionController['openShot'];
}

export default function ProductionTray({ episode, tasks, onClose, onUpdate, onOpenShot }: Props) {
  const { t } = useTranslation('studio');
  const [checking, setChecking] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const closeButton = useRef<HTMLButtonElement>(null);
  const latest = useRef(episode);
  latest.current = episode;

  const restore = async (task: ProductionTask) => {
    if (checking) return;
    setErrorMessage('');
    setChecking(task.id);
    try {
      const verify = () => {
        const ep = latest.current;
        const shot = ep.shots.find(item => item.id === task.shotId);
        if (!shot || ep.id !== task.episodeId || ep.projectId !== task.projectId || !canRestoreVideo(shot, task)) {
          throw new Error(t('tasks.changed'));
        }
      };
      verify();
      if (!task.shotId) throw new Error(t('tasks.changed'));
      const { videoUrl, videoDownloadFailure } = await persistTaskVideo(() => reconcileVideo(task), {
        projectId: task.projectId, episodeId: task.episodeId, shotId: task.shotId,
      });
      if (videoDownloadFailure) throw new Error(t('tasks.downloadFailed'));
      verify();
      onUpdate(prev => prev.id !== task.episodeId || prev.projectId !== task.projectId ? prev : {
        ...prev,
        shots: prev.shots.map(shot => {
          if (!canRestoreVideo(shot, task)) return shot;
          const interval = shot.interval;
          const history = normalizeMediaHistory(interval?.videoUrlHistory);
          return { ...shot, interval: {
            id: `recovered-${task.id}`,
            startKeyframeId: shot.keyframes.find(k => k.type === 'start')?.id || '',
            endKeyframeId: shot.keyframes.find(k => k.type === 'end')?.id || '',
            motionStrength: 5,
            ...interval,
            duration: task.duration ?? interval?.duration ?? 0,
            status: 'completed' as const,
            error: undefined,
            videoUrl,
            videoDownloadFailure: undefined,
            videoUrlHistory: finalizeMediaHistory(interval?.videoUrl ? pushMediaHistory(history, interval.videoUrl) : history),
          } };
        }),
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking('');
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !checking) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-32px)] overflow-y-auto w-[min(35rem,calc(100vw-2rem))] bg-[var(--bg-surface)] text-[var(--text-primary)]">
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="break-all leading-snug">{t('tasks.title')} · {episode.title}</DialogTitle>
          <DialogClose ref={closeButton} disabled={!!checking} aria-label={t('common:actions.close')}
            className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-[var(--bg-hover)] disabled:opacity-40">
            <X className="size-4" />
          </DialogClose>
        </div>
        <DialogDescription className="leading-6">{t('tasks.notice')}</DialogDescription>
        {errorMessage && <p role="alert" className="py-2 text-sm text-[var(--error-text)]">{errorMessage}</p>}
        {tasks.length === 0 && <p className="py-6 text-center text-sm">{t('tasks.empty')}</p>}
        <ul className="divide-y divide-[var(--border-primary)]">
          {tasks.map(task => {
            const index = episode.shots.findIndex(item => item.id === task.shotId);
            const queryable = index >= 0 && task.kind === 'video' && task.taskId && (task.status === 'unknown' || task.status === 'received');
            const tab = task.kind === 'video' ? 'action' : task.kind === 'voice' ? 'sound' : 'picture';
            return <li key={task.id} className="py-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2 font-semibold">
                <span>{t(`tasks.${task.kind}`)} · {index >= 0
                  ? <button type="button" disabled={!!checking} className="min-h-8 underline" onClick={() => onOpenShot(episode.shots[index].id, tab)}>#{getShotDisplayKey(episode.shots[index].id, index)}</button>
                  : task.target}</span>
                <span className={task.status === 'unknown' || task.status === 'failed' ? 'text-[var(--warning-text)]' : ''}>
                  {checking === task.id ? t('tasks.checking') : t(`tasks.${task.status}`)}
                </span>
              </div>
              <div className="text-xs leading-6 break-all text-[var(--text-muted)]">
                {new Date(task.startedAt).toLocaleString()} · {task.model} {task.taskId}
              </div>
              <div className="flex flex-wrap gap-4">
                {queryable && <button type="button" className="min-h-9 font-semibold text-[var(--accent-text)]" disabled={!!checking}
                  onClick={() => void restore(task)}>{t('tasks.reconcile')}</button>}
                {task.status !== 'running' && <Dialog>
                  <DialogTrigger disabled={!!checking} className="min-h-9 text-xs underline">{t('tasks.forget')}</DialogTrigger>
                  <DialogContent role="alertdialog" showCloseButton={false}
                    className="max-w-sm space-y-4 bg-[var(--bg-surface)] text-[var(--text-primary)]">
                    <DialogTitle>{t('tasks.forget')}</DialogTitle>
                    <DialogDescription>{t('tasks.confirmForget')}</DialogDescription>
                    <div className="flex justify-end gap-4">
                      <DialogClose className="min-h-10 px-2">{t('common:actions.cancel')}</DialogClose>
                      <DialogClose className="min-h-10 px-2 font-semibold text-[var(--error-text)]" onClick={() => {
                        try {
                          forgetTask(task);
                          setErrorMessage('');
                          closeButton.current?.focus();
                        } catch (error) {
                          setErrorMessage(error instanceof Error ? error.message : t('tasks.storage'));
                        }
                      }}>{t('common:actions.confirm')}</DialogClose>
                    </div>
                  </DialogContent>
                </Dialog>}
              </div>
            </li>;
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
