import React from 'react';
import { useTranslation } from 'react-i18next';
import { Film } from 'lucide-react';
import type { WorkspaceEpisode } from '../../core/types';
import type { DeliveryPlan } from '../../services/deliveryPlan';
import { formatSrtTime, mapSubtitleCues } from '../../services/subtitleService';

interface Props {
  project: WorkspaceEpisode;
  plan: DeliveryPlan;
  showSubtitles: boolean;
}

const TimelineVisualizer: React.FC<Props> = ({ project, plan, showSubtitles }) => {
  const { t } = useTranslation('deliveryCenter');
  const { segments, durationMs } = plan;
  const cues = showSubtitles && project.subtitleTrack?.enabled ? mapSubtitleCues(project, plan) : [];
  const position = ({ startMs, endMs }: { startMs: number; endMs: number }) => ({
    left: `${100 * startMs / Math.max(1, durationMs)}%`,
    width: `${100 * (endMs - startMs) / Math.max(1, durationMs)}%`,
  });
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
        <Film className="h-4 w-4 text-[var(--accent)]" />
        {t(`timeline.sources.${plan.source}`)}
        <span className="ml-auto tabular-nums">{t('statusPanel.exactSeconds', { value: Number((durationMs / 1000).toFixed(2)) })}</span>
      </h3>
      <div className="relative h-9 overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-elevated)]">
        {!segments.length && <p className="py-2 text-center text-xs text-[var(--text-muted)]">{t('timeline.emptyTimeline')}</p>}
        {segments.map((segment) => (
          <div
            key={segment.id}
            style={position(segment)}
            className={`absolute inset-y-0 flex items-center justify-center overflow-hidden border-r border-[var(--bg-surface)] font-mono text-xs ${
              segment.videoUrl ? 'bg-[var(--accent-bg-hover)] text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
            }`}
            title={`${segment.shotNumber || segment.label} · ${formatSrtTime(segment.startMs)} → ${formatSrtTime(segment.endMs)}`}
          >
            {(segment.endMs - segment.startMs) * 16 >= durationMs && (segment.shotNumber || segment.label)}
          </div>
        ))}
      </div>
      {cues.length > 0 && (
        <div className="relative h-3 overflow-hidden rounded bg-[var(--bg-elevated)]" aria-label={t('subtitle.cueCount', { count: cues.length })}>
          {cues.map((cue) => (
            <div key={cue.id} style={position(cue)} title={cue.text}
              className="absolute inset-y-0 rounded-sm border border-[var(--accent-border)] bg-[var(--accent-bg)]" />
          ))}
        </div>
      )}
      {segments.length > 0 && (
        <details className="text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer">{t('timeline.mapping')}</summary>
          <ol className="mt-2 max-h-48 space-y-1 overflow-auto font-mono">
            {segments.map((s) => (
              <li className="flex flex-wrap justify-between gap-x-3" key={s.id}>
                <span className="break-all">{s.shotNumber ? `#${s.shotNumber}` : s.label} · {s.shotId || s.id}</span>
                <span>
                  {s.videoUrl ? `${formatSrtTime(s.sourceStartMs)}–${formatSrtTime(s.sourceEndMs)}` : t('timeline.missing')}
                  {' → '}{formatSrtTime(s.startMs)}–{formatSrtTime(s.endMs)}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
};

export default TimelineVisualizer;
