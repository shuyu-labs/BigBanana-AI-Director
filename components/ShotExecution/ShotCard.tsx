import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Clock, Image as ImageIcon, Loader2, Lock, Mic, Trash2, Video } from 'lucide-react';
import type { Shot } from '../../core/types';
import { getShotDisplayLabel } from '../../services/storyboardIdUtils';
import { getShotPreviewImageUrl } from './utils';
import { getShotState, type ShotState } from './shotState';
import LazyImage from '../LazyImage';
import ShotMenu from './ShotMenu';

interface ShotCardProps {
  shot: Shot;
  state?: ShotState;
  index: number;
  isActive: boolean;
  onOpen: (id: string) => void;
  onDelete?: (shotId: string) => void;
  cards: React.RefObject<Map<string, HTMLButtonElement>>;
}

const ShotCard: React.FC<ShotCardProps> = ({
  shot, state = getShotState(shot), index, isActive, onOpen, onDelete, cards,
}) => {
  const { t } = useTranslation('shotExecution');
  const preview = getShotPreviewImageUrl(shot, state.grid ? 'storyboard-grid' : 'keyframes');
  const number = getShotDisplayLabel(shot.id, index);
  const failure = state.failures[0];
  const asset = state.hasVideo ? t('shotCard.videoGenerated')
    : state.hasInput ? t(state.grid ? 'status.gridReady' : 'status.frameReady')
    : t(state.grid ? 'status.noGrid' : 'status.noFrame');
  const showVideo = state.hasVideo && (!failure?.asset || failure.key === 'video');
  const AssetIcon = showVideo ? Video : failure?.asset && failure.key === 'dubbing' ? Mic : ImageIcon;

  return (
    <article className="relative min-w-0" data-shot-id={shot.id}>
      <button
        type="button"
        ref={node => {
          if (node) cards.current.set(shot.id, node);
          else cards.current.delete(shot.id);
        }}
        data-shot-open={shot.id}
        onClick={() => onOpen(shot.id)}
        aria-current={isActive ? 'true' : undefined}
        className={`group relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] text-left transition-colors ${
          isActive
            ? 'border-[var(--accent-text)] ring-1 ring-[var(--accent-text)]'
            : 'border-[var(--border-control)] hover:border-[var(--accent-text)]'
        }`}
      >
        <span className="flex h-10 w-full min-w-0 items-center gap-2 pl-3 pr-10">
          <span className="shrink-0 font-mono text-xs font-semibold text-[var(--text-primary)]">{number}</span>
          <span className="truncate text-xs text-[var(--text-secondary)]">{shot.cameraMovement}</span>
        </span>
        <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-[var(--bg-hover)]">
          {preview ? (
            <LazyImage
              src={preview}
              className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.025]"
              alt=""
              eager={isActive}
              rootMargin="80px 0px"
              fetchPriority={isActive ? 'high' : 'low'}
            />
          ) : <ImageIcon className="h-7 w-7 text-[var(--text-secondary)]" />}
        </span>
        <span className="flex w-full flex-col gap-1.5 px-3 py-2.5 text-xs leading-5 text-[var(--text-secondary)]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {state.locked && <span className="inline-flex items-center gap-1 font-semibold"><Lock size={14} />{t('status.locked')}</span>}
            {failure && (
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--error-text)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {t(`status.failure.${failure.key}`)} · {t('status.details')}
              </span>
            )}
            {state.running && (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                {t('status.running', { task: t(`status.task.${state.running}`) })}
              </span>
            )}
            {state.waiting && (
              <span className="inline-flex items-center gap-1"><Clock size={14} />{t('status.queued')}</span>
            )}
            {state.needsVideo && <span className="font-semibold">{t('shotCard.pendingVideo')}</span>}
            {!state.busy && !state.failed && !state.locked && state.hasVideo && <span>{t('status.review')}</span>}
          </span>
          <span className={`flex items-center gap-1 font-medium ${showVideo ? 'text-[var(--success-text)]' : ''}`}>
            <AssetIcon size={14} />
            {failure?.asset ? t('status.previous', { task: t(`status.task.${failure.key}`) }) : asset}
          </span>
          {shot.actionSummary && <span className="line-clamp-2">{shot.actionSummary}</span>}
        </span>
      </button>
      {onDelete && !state.locked && !state.busy && (
        <ShotMenu compact label={t('shotCard.more', { number })}>
          {(close) => (
            <button
              type="button"
              onClick={() => { close(); onDelete(shot.id); }}
              aria-label={`${t('shotCard.deleteTitle')} ${number}`}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 font-semibold text-[var(--error-text)] hover:bg-[var(--error-bg)]"
            >
              <Trash2 className="h-4 w-4" />
              {t('shotCard.deleteTitle')}
            </button>
          )}
        </ShotMenu>
      )}
    </article>
  );
};

export default React.memo(ShotCard);
