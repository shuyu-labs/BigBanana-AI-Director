import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FileVideo, Film, Layers, Package, Play, Scissors } from 'lucide-react';
import type { WorkspaceEpisode } from '../../core/types';
import { collectSourceAssets } from '../../services/deliveryAssets';
import type { DeliveryPlan } from '../../services/deliveryPlan';
import {
  DeliveryError,
  downloadMasterVideo,
  downloadReviewedArchive,
  downloadSourceAssets,
  prepareMasterVideo,
  retryArchive,
  videoExportBlocker,
  type ArchiveReview,
  type ArchiveResult,
  type MasterExportMode,
  type MasterVideoQuality,
  type PreparedVideo,
  type ProgressReporter,
  type VideoResult,
} from '../../services/exportService';
import { exportJianyingDraft } from '../../services/jianyingExportService';
import { mapSubtitleCues } from '../../services/subtitleService';
import { useAlert } from '../GlobalAlert';
import { Button } from '../ui';

export type DeliveryTarget = MasterExportMode | 'jianying' | 'source-assets';

interface Props {
  project: WorkspaceEpisode;
  target: DeliveryTarget;
  plan: DeliveryPlan;
  prepared?: PreparedVideo;
  onPrepare: (value?: PreparedVideo) => void;
  onTargetChange: (mode: DeliveryTarget) => void;
  onGenerated: (receipt: NonNullable<WorkspaceEpisode['deliveryReceipt']>) => void;
  onPreview: () => void;
  onOpenAiEdit: () => void;
}

const targets = [
  ['master-video', Film], ['current-cut', Scissors], ['segments-zip', Package],
  ['jianying', FileVideo], ['source-assets', Layers],
] as const;

const ActionButtons: React.FC<Props> = ({
  project, target, plan, prepared, onPrepare, onTargetChange, onGenerated, onPreview, onOpenAiEdit,
}) => {
  const { t, i18n } = useTranslation('deliveryCenter');
  const { showAlert } = useAlert();
  const [quality, setQuality] = useState<MasterVideoQuality>('balanced');
  const [progress, setProgress] = useState<{ key: string; value: number }>();
  const [review, setReview] = useState<ArchiveReview>();
  const [result, setResult] = useState<ArchiveResult | VideoResult>();
  const [error, setError] = useState<DeliveryError>();
  const busy = Boolean(progress);
  const video = target === 'master-video' || target === 'current-cut';
  const assets = useMemo(() => target === 'source-assets' ? collectSourceAssets(project) : [],
    [target, project.shots, project.scriptData]);
  const rendered = project.shots.filter((s) => s.interval?.videoUrl?.trim()).length;
  const total = project.shots.length;
  const missing = total - rendered;
  const count = plan.segments.length;
  const track = project.subtitleTrack;
  const mappedCount = video && track?.enabled ? mapSubtitleCues(project, plan).length : 0;
  const seconds = Number((plan.durationMs / 1000).toFixed(2));
  const blocker = video ? videoExportBlocker(project, target, plan)
    : target === 'source-assets' ? (!assets.some((a) => a.url) ? new DeliveryError('noAssets') : undefined)
      : !count && !(target === 'jianying' && plan.separateAudioCount) ? new DeliveryError('noClips') : undefined;
  const failures = review?.items.filter((item) => item.status === 'failed') || [];
  const succeeded = (review?.items.length || 0) - failures.length;

  const selectTarget = (next: DeliveryTarget) => {
    if (busy || target === next) return;
    setReview(undefined);
    setError(undefined);
    setResult(undefined);
    onPrepare(undefined);
    onTargetChange(next);
  };

  const report: ProgressReporter = (phase, value) => setProgress({ key: `output.phases.${phase}`, value });

  const exportDraft = async () => {
    const draft = await exportJianyingDraft(project, (phase, value) =>
      setProgress({ key: `actions.nle.phases.${phase}`, value: Math.min(99, Math.round(value)) }));
    const direct = draft.mode === 'direct';
    const warnings = [...draft.warnings];
    if (draft.clipCount !== count + plan.separateAudioCount) warnings.push(t('output.draftMismatch'));
    const warningText = warnings.length
      ? `\n\n${i18n.language.startsWith('zh')
        ? t('alerts.jianyingWarnings', { warnings: warnings.join('\n') })
        : t('output.draftWarnings', { count: warnings.length })}`
      : '';
    showAlert(t(direct ? 'alerts.jianyingDirectSuccess' : 'alerts.jianyingZipSuccess', {
      name: draft.draftName, path: draft.draftPath || t('alerts.jianyingPathUnknown'),
      media: draft.mediaCount, clips: draft.clipCount,
    }) + warningText, {
      type: direct && !warnings.length ? 'success' : 'warning',
      title: t(direct ? 'alerts.jianyingSuccessTitle' : 'alerts.jianyingZipTitle'),
    });
  };

  const run = async (action: 'start' | 'retry' | 'partial' = 'start') => {
    if (busy || (action === 'start' && blocker)) return;
    setError(undefined);
    setResult(undefined);
    report('reading', 0);
    try {
      if (target === 'jianying') {
        await exportDraft();
        return;
      }
      if (video && !prepared) {
        onPrepare(await prepareMasterVideo(project, target, report));
        return;
      }
      const outcome = review && action === 'retry' ? await retryArchive(review, report)
        : review && action === 'partial' ? await downloadReviewedArchive(review, true, report)
          : target === 'source-assets' ? await downloadSourceAssets(project, report)
            : await downloadMasterVideo(project, report, { mode: target, quality, prepared });
      if (outcome.type === 'review') {
        setReview(outcome.batch);
        return;
      }
      setReview(undefined);
      setResult(outcome);
      if (outcome.type === 'video' && outcome.receipt) onGenerated(outcome.receipt);
    } catch (cause) {
      setError(cause instanceof DeliveryError ? cause : new DeliveryError(video ? 'encoding' : 'archive'));
    } finally {
      if (prepared) onPrepare(undefined);
      setProgress(undefined);
    }
  };

  const primaryLabel = video && !prepared ? t('output.check', { target: t(`output.target.${target}`) })
    : t(`output.download.${target}`, { count: target === 'source-assets' ? assets.length : count });
  const problem = error || blocker;
  return (
    <section className="space-y-4 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t('actions.export.title')}</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={onPreview} disabled={!rendered || busy} leftIcon={<Play className="h-3.5 w-3.5" />}>
            {t('actions.preview.button', { completed: rendered, total })}
          </Button>
          <Button size="sm" variant="secondary" onClick={onOpenAiEdit}
            disabled={busy || !(rendered || project.cutosTimeline || project.shots.some((s) => s.dubbing?.audioUrl))}
            leftIcon={<Scissors className="h-3.5 w-3.5" />}>
            {t(project.cutosTimeline ? 'actions.aiEdit.buttonSaved' : 'actions.aiEdit.buttonOpen')}
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-elevated)] p-1 md:grid-cols-5" role="group" aria-label={t('actions.export.modeLabel')}>
        {targets.map(([key, Icon]) => (
          <button key={key} type="button" aria-pressed={target === key} disabled={busy}
            onClick={() => selectTarget(key)}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold ${
              target === key ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}>
            <Icon className="h-4 w-4 shrink-0" />{t(`output.target.${key}`)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-72 space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          {target === 'source-assets' ? (
            <>
              <strong className="text-[var(--text-primary)]">
                {t('output.assets', {
                  count: assets.length, images: assets.filter((a) => a.kind === 'image').length,
                  video: assets.filter((a) => a.kind === 'video').length, audio: assets.filter((a) => a.kind === 'audio').length,
                })}
              </strong>
              <p>{t('secondary.sourceAssets.description')}</p>
              {assets.some((asset) => !asset.url) && (
                <p className="break-words text-[var(--warning-text)]">
                  {t('output.failure.missing')}: {assets.filter((asset) => !asset.url).map((asset) => asset.stem).join(' · ')}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold text-[var(--text-primary)]">{t('output.scope', { total, count, missing, seconds })}</p>
              {count > 0 && (
                <p className="max-h-14 overflow-auto break-words font-mono text-[var(--text-tertiary)]">
                  {plan.segments.map((s) => s.shotNumber ? `#${s.shotNumber}` : s.label).join(' · ')}
                </p>
              )}
              <p>{t(`output.description.${target}`, { audio: plan.separateAudioCount })}</p>
              {video && (
                <p>
                  {t('output.sound', { count: plan.separateAudioCount })}{' · '}
                  {mappedCount && (track?.burnIn || track?.exportWithMaster)
                    ? t('output.subtitles', {
                      count: mappedCount,
                      mode: [track.burnIn && t('output.burnIn'), track.exportWithMaster && 'SRT'].filter(Boolean).join(' + '),
                    }) : t('output.noSubtitles')}
                </p>
              )}
            </>
          )}
          {problem && (
            <p role={error ? 'alert' : 'status'} className="text-[var(--warning-text)]">
              {error && target === 'jianying' ? t('output.draftError') : t(`output.errors.${problem.code}`, { clip: problem.clip })}
              {video && rendered > 0 && (
                <button type="button" disabled={busy} className="ml-2 font-semibold underline" onClick={() => selectTarget('segments-zip')}>
                  {t('output.chooseSegments')}
                </button>
              )}
            </p>
          )}
          {prepared && !busy && !problem && <p role="status" className="text-[var(--success-text)]">{t('output.ready', { count })}</p>}
        </div>
        {!review && (
          <div className="flex flex-wrap items-center gap-2">
            {video && (
              <select aria-label={t('actions.export.qualityLabel')} value={quality} disabled={busy}
                className="h-10 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--text-secondary)]"
                onChange={(event) => setQuality(event.target.value as MasterVideoQuality)}>
                {(['economy', 'balanced', 'pro'] as const).map((key) => (
                  <option key={key} value={key}>{t(`actions.export.quality.${key}`)}</option>
                ))}
              </select>
            )}
            <Button size="lg" disabled={Boolean(blocker)} loading={busy} onClick={() => void run()} leftIcon={<Download className="h-4 w-4" />}>
              {progress ? `${t(progress.key)} ${progress.value}%` : primaryLabel}
            </Button>
          </div>
        )}
      </div>
      {review && (
        <div role="alert" className="space-y-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
          <strong>{t('output.review', { succeeded, failed: failures.length })}</strong>
          <ul className="max-h-32 overflow-auto">
            {failures.map((file) => (
              <li key={file.stem} className="break-all">{file.stem} · {file.id} · {t(`output.failure.${file.error}`)}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={busy} onClick={() => void run('retry')}>
              {progress ? `${t(progress.key)} ${progress.value}%` :
                t('output.retry', { files: failures.length === 1 ? (failures[0].shotNumber || failures[0].stem) : t('output.failedOnly') })}
            </Button>
            {succeeded > 0 && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run('partial')}>
                {t('output.acceptPartial', { count: succeeded })}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReview(undefined)}>{t('output.cancel')}</Button>
          </div>
        </div>
      )}
      {result?.type === 'archive' && (
        <p role="status" className={`break-words text-xs ${result.failed ? 'text-[var(--warning-text)]' : 'text-[var(--text-secondary)]'}`}>
          {t(result.failed ? 'output.partial' : 'output.archive', { name: result.fileName, count: result.succeeded, failed: result.failed })}
          {result.renamed.length > 0 && ` · ${t('output.renamed', { names: result.renamed.join(', ') })}`}
        </p>
      )}
      {result?.type === 'video' && !result.receipt && (
        <p role="status" className="break-words text-xs text-[var(--text-secondary)]">{t('output.cutCreated', { name: result.fileName })}</p>
      )}
    </section>
  );
};

export default ActionButtons;
