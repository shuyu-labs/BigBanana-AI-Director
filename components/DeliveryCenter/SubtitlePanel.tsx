import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Captions,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  SubtitleCue,
  SubtitleSource,
  SubtitleStyle,
  SubtitleTrack,
  WorkspaceEpisode,
} from '../../core/types';
import { useAlert } from '../GlobalAlert';
import { logVoiceEvent } from '../../services/voiceLayerEvents';
import { currentCutPlan, shotNumber, shotPlan } from '../../services/deliveryPlan';
import {
  assignShotIdsByTimeline,
  buildSrtFileName,
  buildSubtitleTrack,
  createCueId,
  DEFAULT_SUBTITLE_STYLE,
  downloadSrtFile,
  formatSrtTime,
  mapSubtitleCues,
  measureEpisodeDubbingDurations,
  mergeImportedCues,
  msToSecondsInput,
  parseSrt,
  secondsInputToMs,
  serializeSrt,
  getShotSubtitleText,
} from '../../services/subtitleService';

interface SubtitlePanelProps {
  project: WorkspaceEpisode;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
  defaultScope?: 'script' | 'cut';
}

const SubtitlePanel: React.FC<SubtitlePanelProps> = ({ project, updateProject, defaultScope = 'script' }) => {
  const { t } = useTranslation('deliveryCenter');
  const { showAlert } = useAlert();
  const track = project.subtitleTrack;

  const [draftCues, setDraftCues] = useState<SubtitleCue[]>(track?.cues || []);
  const [style, setStyle] = useState<SubtitleStyle>(track?.style || { ...DEFAULT_SUBTITLE_STYLE });
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [inputRev, setInputRev] = useState(0);
  const [historyDepth, setHistoryDepth] = useState(0);
  const [scope, setScope] = useState(defaultScope);
  const historyRef = useRef<SubtitleCue[][]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftCues(track?.cues || []);
    setStyle(track?.style || { ...DEFAULT_SUBTITLE_STYLE });
  }, [project.id, track?.updatedAt]);

  useEffect(() => {
    historyRef.current = [];
    setHistoryDepth(0);
  }, [project.id]);

  useEffect(() => {
    setScope(defaultScope);
  }, [defaultScope, project.id]);

  const pushHistory = (snapshot: SubtitleCue[]) => {
    historyRef.current.push(snapshot);
    if (historyRef.current.length > 20) historyRef.current.shift();
    setHistoryDepth(historyRef.current.length);
  };

  const handleUndo = () => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    setHistoryDepth(historyRef.current.length);
    setDraftCues(previous);
    // 输入框为非受控组件，递增 revision 强制按恢复后的值重新挂载
    setInputRev((rev) => rev + 1);
    saveTrack({ cues: previous });
  };

  const shotLabelById = useMemo(() => {
    const map: Record<string, string> = {};
    (project.shots || []).forEach((shot, index) => {
      map[shot.id] = `#${shotNumber(index)}`;
    });
    return map;
  }, [project.shots]);

  const sortedCues = useMemo(
    () => [...draftCues].sort((a, b) => a.startMs - b.startMs),
    [draftCues]
  );
  const cut = useMemo(() => currentCutPlan(project), [project.shots, project.cutosTimeline, project.aiEditTimeline]);
  const cutCues = useMemo(() => mapSubtitleCues(project, cut, sortedCues), [project.shots, cut, sortedCues]);
  const exportCues = scope === 'cut' ? cutCues : sortedCues;
  const cutTimes = useMemo(() => {
    const times = new Map<string, string[]>();
    cutCues.forEach(({ sourceCueId, startMs, endMs }) => {
      if (!times.has(sourceCueId)) times.set(sourceCueId, []);
      times.get(sourceCueId)!.push(`${formatSrtTime(startMs)} → ${formatSrtTime(endMs)}`);
    });
    return times;
  }, [cutCues]);

  const saveTrack = (partial: {
    cues?: SubtitleCue[];
    style?: SubtitleStyle;
    enabled?: boolean;
    source?: SubtitleSource;
    exportWithMaster?: boolean;
    burnIn?: boolean;
    autoSync?: boolean;
    staleShotIds?: string[];
  }) => {
    const next: SubtitleTrack = {
      enabled: track?.enabled ?? true,
      source: track?.source ?? 'dubbing',
      cues: partial.cues ?? draftCues,
      style: partial.style ?? style,
      exportWithMaster: track?.exportWithMaster ?? false,
      burnIn: track?.burnIn ?? false,
      autoSync: track?.autoSync ?? false,
      staleShotIds: partial.staleShotIds ?? track?.staleShotIds,
      updatedAt: Date.now(),
      ...partial,
    };
    updateProject({ subtitleTrack: next });
  };

  const handleGenerate = async () => {
    const existing = track?.cues || [];
    const editedCount = existing.filter((cue) => cue.timingSource === 'manual' || cue.timingSource === 'srt').length;

    const runGenerate = async () => {
      setIsGenerating(true);
      const startedAt = Date.now();
      try {
        const durations = await measureEpisodeDubbingDurations(project);
        const nextTrack = buildSubtitleTrack(project, durations, track);
        pushHistory(draftCues);
        setDraftCues(nextTrack.cues);
        setStyle(nextTrack.style);
        setInputRev((rev) => rev + 1);
        updateProject({ subtitleTrack: nextTrack });
        logVoiceEvent('subtitle_generated', {
          cueCount: nextTrack.cues.length,
          estimatedCount: nextTrack.cues.filter((cue) => cue.timingSource === 'estimated').length,
          durationMs: Date.now() - startedAt,
        });
        if (!nextTrack.cues.length) {
          showAlert(t('subtitle.noTextToGenerate'), { type: 'warning' });
        }
      } catch (error) {
        showAlert(t('subtitle.generateFailed', { message: error instanceof Error ? error.message : String(error) }), { type: 'error' });
      } finally {
        setIsGenerating(false);
      }
    };

    if (existing.length > 0) {
      showAlert(
        t('subtitle.regenerateConfirm', { count: existing.length, edited: editedCount }),
        {
          type: 'warning',
          showCancel: true,
          confirmText: t('subtitle.regenerateAction'),
          onConfirm: () => { void runGenerate(); },
        }
      );
      return;
    }
    await runGenerate();
  };

  const handleExportSrt = () => {
    const cues = exportCues;
    if (!cues.length) {
      showAlert(t('subtitle.exportEmpty'), { type: 'warning' });
      return;
    }
    downloadSrtFile(buildSrtFileName(project, scope), serializeSrt(cues));
    logVoiceEvent('subtitle_srt_exported', { cueCount: cues.length });
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseSrt(content);
      if (!parsed.cues.length) {
        showAlert(t('subtitle.importFailed', { skipped: parsed.skipped.length }), { type: 'error' });
        return;
      }
      const withShot = assignShotIdsByTimeline(parsed.cues, project);
      const skippedNote = parsed.skipped.length
        ? `\n${t('subtitle.importSkipped', { count: parsed.skipped.length })}`
        : '';

      const apply = (mode: 'replace' | 'append') => {
        pushHistory(track?.cues || draftCues);
        const merged = mergeImportedCues(track?.cues || [], withShot, mode);
        setDraftCues(merged);
        setInputRev((rev) => rev + 1);
        saveTrack({ cues: merged, source: 'srt-import', staleShotIds: mode === 'replace' ? [] : track?.staleShotIds });
        logVoiceEvent('subtitle_srt_imported', {
          cueCount: withShot.length,
          skippedCount: parsed.skipped.length,
          mode,
        });
        showAlert(t('subtitle.importSuccess', { count: withShot.length }) + skippedNote, { type: 'success' });
      };

      if ((track?.cues?.length || 0) > 0) {
        showAlert(t('subtitle.importStrategy', { count: withShot.length }) + skippedNote, {
          type: 'info',
          showCancel: true,
          confirmText: t('subtitle.importReplace'),
          cancelText: t('subtitle.importAppend'),
          onConfirm: () => apply('replace'),
          onCancel: () => apply('append'),
        });
      } else {
        apply('replace');
      }
    } catch (error) {
      showAlert(t('subtitle.importFailed', { skipped: 0 }), { type: 'error' });
    }
  };

  const handleTextBlur = (cueId: string, value: string) => {
    const trimmed = value.trim();
    const current = draftCues.find((cue) => cue.id === cueId);
    if (!current) return;
    if (!trimmed) {
      setInputRev((rev) => rev + 1);
      return;
    }
    const next = draftCues.map((cue) =>
      cue.id === cueId ? { ...cue, text: trimmed, timingSource: 'manual' as const } : cue
    );
    pushHistory(draftCues);
    setDraftCues(next);
    saveTrack({ cues: next });
  };

  const handleTimeBlur = (cueId: string, field: 'startMs' | 'endMs', raw: string) => {
    const ms = secondsInputToMs(raw);
    const current = draftCues.find((cue) => cue.id === cueId);
    if (!current) return;
    if (!Number.isFinite(ms)) {
      setInputRev((rev) => rev + 1);
      showAlert(t('subtitle.invalidTime'), { type: 'warning' });
      return;
    }
    const nextCue: SubtitleCue = { ...current, [field]: ms, timingSource: 'manual' };
    if (nextCue.endMs <= nextCue.startMs) {
      setInputRev((rev) => rev + 1);
      showAlert(t('subtitle.invalidRange'), { type: 'warning' });
      return;
    }
    const next = draftCues.map((cue) => (cue.id === cueId ? nextCue : cue));
    pushHistory(draftCues);
    setDraftCues(next);
    saveTrack({ cues: next });
  };

  const handleDeleteCue = (cueId: string) => {
    const next = draftCues.filter((cue) => cue.id !== cueId);
    pushHistory(draftCues);
    setDraftCues(next);
    if (selectedCueId === cueId) setSelectedCueId(null);
    saveTrack({ cues: next });
  };

  const handleAddCue = () => {
    const last = sortedCues[sortedCues.length - 1];
    const startMs = last ? last.endMs : 0;
    const newCue: SubtitleCue = {
      id: createCueId(),
      startMs,
      endMs: startMs + 2000,
      text: t('subtitle.newCueText'),
      timingSource: 'manual',
    };
    const next = [...draftCues, newCue];
    pushHistory(draftCues);
    setDraftCues(next);
    setSelectedCueId(newCue.id);
    saveTrack({ cues: next, source: 'manual' });
  };

  const handleStyleChange = (patch: Partial<SubtitleStyle>) => {
    const nextStyle = { ...style, ...patch };
    setStyle(nextStyle);
    saveTrack({ style: nextStyle });
  };

  const previewCue = draftCues.find((cue) => cue.id === selectedCueId) || sortedCues[0];

  const outdatedShots = useMemo(() => {
    const strip = (value: string) => value.replace(/[\s，。！？!?；;…、：:,.!?]/g, '');
    const staleIds = new Set(track?.staleShotIds || []);
    if (!track?.cues?.length) return staleIds;
    for (const shot of project.shots || []) {
      if ((shot.dubbing?.generatedAt || 0) > track.updatedAt) staleIds.add(shot.id);
      const shotText = strip(getShotSubtitleText(shot));
      if (!shotText) continue;
      const cueText = strip(draftCues.filter((cue) => cue.shotId === shot.id).map((cue) => cue.text).join(''));
      if (cueText !== shotText && track.source === 'dubbing') staleIds.add(shot.id);
    }
    return staleIds;
  }, [project.shots, draftCues, track]);
  const realignShots = useMemo(() => {
    const ids = new Set<string>();
    for (const original of shotPlan(project).segments) {
      const rows = sortedCues.filter((cue) => cue.shotId === original.id);
      const last = rows[rows.length - 1];
      const timingChanged = last && (last.endMs > original.endMs || rows[0].startMs < original.startMs ||
        (last.timingSource === 'estimated' && last.endMs !== original.endMs));
      const trimmed = cut.segments.some((s) => s.shotId === original.id &&
        (s.rate !== 1 || s.sourceStartMs > 0 || s.sourceEndMs !== original.sourceEndMs));
      if (timingChanged || trimmed) ids.add(original.id);
    }
    return ids;
  }, [project.shots, sortedCues, cut]);
  const previewFontClass =
    style.fontSize === 'lg' ? 'text-xl' : style.fontSize === 'sm' ? 'text-sm' : 'text-base';
  const previewPositionClass = style.position === 'top' ? 'items-start' : 'items-end';
  const previewTextShadow = style.outline ? '0 0 4px #000, 0 0 4px #000, 0 0 2px #000' : 'none';

  const enabled = track?.enabled ?? true;

  return (
    <section className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Captions className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">{t('subtitle.title')}</h3>
          <span className="text-[11px] text-[var(--text-tertiary)]">{t('subtitle.subtitle')}</span>
          {track && (
            <span className="rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-tertiary)]">
              {t(`subtitle.sources.${track.source}`)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => saveTrack({ enabled: event.target.checked })}
              className="accent-[var(--accent)]"
            />
            {t('subtitle.enableToggle')}
          </label>
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyDepth === 0 || isGenerating}
            title={t('subtitle.undo')}
            aria-label={t('subtitle.undo')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            {t('subtitle.undo')}
          </button>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={isGenerating}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-hover-bg)] disabled:opacity-50"
          >
            {isGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {t('subtitle.generate')}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3.5 w-3.5" />
            {t('subtitle.importSrt')}
          </button>
          <select
            value={scope}
            onChange={(event) => setScope(event.target.value as 'script' | 'cut')}
            aria-label={t('subtitle.scope')}
            className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--text-secondary)]"
          >
            <option value="script">{t('subtitle.scriptScope', { count: sortedCues.length })}</option>
            <option value="cut">{t('subtitle.cutScope', { count: cutCues.length })}</option>
          </select>
          <button
            type="button"
            onClick={handleExportSrt}
            disabled={!exportCues.length}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {t('subtitle.exportSrt')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".srt,text/plain"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
      </div>

      {sortedCues.length > 0 && (
        <p className="mt-3 text-xs text-[var(--text-tertiary)]">
          {t(scope === 'cut' ? 'subtitle.cutHint' : 'subtitle.scriptHint', {
            time: formatSrtTime(exportCues.reduce((end, cue) => Math.max(end, cue.endMs), 0)),
          })}
        </p>
      )}
      {outdatedShots.size > 0 && !isGenerating && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-[11px] text-[var(--warning-text)]">
          <span>{t('subtitle.outdatedHint', { count: outdatedShots.size })}</span>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            className="font-semibold underline underline-offset-2"
          >
            {t('subtitle.regenerateAction')}
          </button>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="relative flex h-28 flex-col justify-center overflow-hidden rounded-lg bg-black p-3">
            <div className={`flex h-full flex-col justify-center ${previewPositionClass === 'items-start' ? 'justify-start' : 'justify-end'} items-center`}>
              <span
                className={`max-w-full text-center font-semibold leading-snug text-white ${previewFontClass}`}
                style={{ textShadow: previewTextShadow }}
              >
                {previewCue?.text || t('subtitle.previewEmpty')}
              </span>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {t('subtitle.styleTitle')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[11px] text-[var(--text-tertiary)]">
                <span>{t('subtitle.fontSize')}</span>
                <select
                  value={style.fontSize}
                  onChange={(event) => handleStyleChange({ fontSize: event.target.value as SubtitleStyle['fontSize'] })}
                  className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-text)]"
                >
                  <option value="sm">{t('subtitle.fontSizes.sm')}</option>
                  <option value="md">{t('subtitle.fontSizes.md')}</option>
                  <option value="lg">{t('subtitle.fontSizes.lg')}</option>
                </select>
              </label>
              <label className="space-y-1 text-[11px] text-[var(--text-tertiary)]">
                <span>{t('subtitle.position')}</span>
                <select
                  value={style.position}
                  onChange={(event) => handleStyleChange({ position: event.target.value as SubtitleStyle['position'] })}
                  className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-text)]"
                >
                  <option value="bottom">{t('subtitle.positions.bottom')}</option>
                  <option value="top">{t('subtitle.positions.top')}</option>
                </select>
              </label>
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={style.outline}
                onChange={(event) => handleStyleChange({ outline: event.target.checked })}
                className="accent-[var(--accent)]"
              />
              {t('subtitle.outline')}
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={!!track?.exportWithMaster}
                onChange={(event) => saveTrack({ exportWithMaster: event.target.checked })}
                className="accent-[var(--accent)]"
              />
              {t('subtitle.exportWithMaster')}
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={!!track?.burnIn}
                onChange={(event) => saveTrack({ burnIn: event.target.checked })}
                className="accent-[var(--accent)]"
              />
              {t('subtitle.burnIn')}
            </label>
            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{t('subtitle.burnInHint')}</p>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={!!track?.autoSync}
                onChange={(event) => saveTrack({ autoSync: event.target.checked })}
                className="accent-[var(--accent)]"
              />
              {t('subtitle.autoSync')}
            </label>
            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{t('subtitle.autoSyncHint')}</p>
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
              {t('subtitle.cueCount', { count: sortedCues.length })}
            </div>
            <button
              type="button"
              onClick={handleAddCue}
              className="flex items-center gap-1 rounded border border-[var(--border-secondary)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3 w-3" />
              {t('subtitle.addCue')}
            </button>
          </div>

          {sortedCues.length === 0 ? (
            <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-base)]/40 text-center text-xs text-[var(--text-muted)]">
              <AlertCircle className="h-5 w-5 opacity-40" />
              <p>{t('subtitle.empty')}</p>
              <p className="text-[11px]">{t('subtitle.emptyHint')}</p>
            </div>
          ) : (
            <div className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
              {sortedCues.map((cue) => {
                const isSelected = cue.id === selectedCueId;
                return (
                  <div
                    key={cue.id}
                    onClick={() => setSelectedCueId(cue.id)}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      isSelected
                        ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]/50'
                        : 'border-[var(--border-primary)] bg-[var(--bg-elevated)]/50 hover:border-[var(--border-secondary)]'
                    }`}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
                      {cue.shotId && (
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono">
                          {shotLabelById[cue.shotId] || cue.shotId}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] ${
                          cue.timingSource === 'dubbing'
                            ? 'bg-[var(--success-bg)] text-[var(--success-text)]'
                            : cue.timingSource === 'estimated'
                              ? 'bg-[var(--warning-bg)] text-[var(--warning-text)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-tertiary)]'
                        }`}
                      >
                        {cue.timingSource === 'dubbing' && <CheckCircle2 className="h-2.5 w-2.5" />}
                        {t(`subtitle.timingSources.${cue.timingSource || 'manual'}`)}
                      </span>
                      {!!cue.shotId && outdatedShots.has(cue.shotId) && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--warning-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--warning-text)]">
                          {t('subtitle.staleBadge')}
                        </span>
                      )}
                      {!!cue.shotId && realignShots.has(cue.shotId) && (
                        <span className="rounded bg-[var(--warning-bg)] px-1.5 py-0.5 text-[var(--warning-text)]">
                          {t('subtitle.realign')}
                        </span>
                      )}
                      <span className="ml-auto font-mono text-[11px] text-[var(--text-muted)]">
                        {formatSrtTime(cue.startMs)} → {formatSrtTime(cue.endMs)}
                      </span>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDeleteCue(cue.id);
                        }}
                        aria-label={t('subtitle.deleteCue')}
                        className="text-[var(--text-tertiary)] transition-colors hover:text-[var(--error-text)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    {scope === 'cut' && (
                      <p className="mb-2 font-mono text-[11px] text-[var(--text-tertiary)]">
                        {cutTimes.has(cue.id)
                          ? t('subtitle.cutTiming', { times: cutTimes.get(cue.id)?.join(' · ') })
                          : t('subtitle.excluded')}
                      </p>
                    )}
                    <div className="flex items-start gap-2">
                      <input
                        key={`start-${cue.id}-${inputRev}`}
                        type="number"
                        step={0.01}
                        min={0}
                        defaultValue={msToSecondsInput(cue.startMs)}
                        onBlur={(event) => handleTimeBlur(cue.id, 'startMs', event.target.value)}
                        aria-label={t('subtitle.startTime')}
                        className="w-16 shrink-0 rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] font-mono text-[var(--text-secondary)] focus:border-[var(--accent-text)]"
                      />
                      <input
                        key={`end-${cue.id}-${inputRev}`}
                        type="number"
                        step={0.01}
                        min={0}
                        defaultValue={msToSecondsInput(cue.endMs)}
                        onBlur={(event) => handleTimeBlur(cue.id, 'endMs', event.target.value)}
                        aria-label={t('subtitle.endTime')}
                        className="w-16 shrink-0 rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] font-mono text-[var(--text-secondary)] focus:border-[var(--accent-text)]"
                      />
                      <textarea
                        key={`text-${cue.id}-${inputRev}`}
                        defaultValue={cue.text}
                        rows={1}
                        onBlur={(event) => handleTextBlur(cue.id, event.target.value)}
                        aria-label={t('subtitle.cueText')}
                        className="min-h-[30px] flex-1 resize-y rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-text)]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default SubtitlePanel;
