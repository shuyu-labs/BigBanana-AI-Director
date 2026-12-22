import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CopyPlus,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Scissors,
  Sparkles,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { AiEditTimeline, WorkspaceEpisode } from '../../core/types';
import {
  applyAiEditOperations,
  buildDefaultAiEditTimeline,
  cloneAiEditTimeline,
  getAiEditClipDuration,
  getAiEditFilterOptions,
  getAiEditFilterCss,
  getAiEditTimelineDuration,
  normalizeAiEditClip,
  requestAiTimelineSuggestion,
} from '../../services/aiEditService';
import { useAlert } from '../GlobalAlert';

interface Props {
  project: WorkspaceEpisode;
  open: boolean;
  onClose: () => void;
  onSaveTimeline: (timeline: AiEditTimeline | null) => void;
}

type ChatItem = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  warnings?: string[];
};

const createMessageId = (): string =>
  `aimsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const createClipId = (): string =>
  `aiclip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const formatSeconds = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const EditorHero: React.FC<{ timeline: AiEditTimeline; hasSavedEdit: boolean }> = ({ timeline, hasSavedEdit }) => {
  const { t } = useTranslation('deliveryCenter');
  const totalDuration = getAiEditTimelineDuration(timeline);
  return (
    <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-6 py-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <h2 className="text-xl font-semibold text-[var(--text-primary)]">{t('aiEditor.hero.title')}</h2>
            <span className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
              Timeline Studio
            </span>
            {hasSavedEdit && (
              <span className="rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--success-text)]">
                {t('aiEditor.hero.savedBadge')}
              </span>
            )}
          </div>
          <p className="max-w-3xl text-sm leading-6 text-[var(--text-secondary)]">
            {t('aiEditor.hero.description')}
          </p>
        </div>
        <div className="flex gap-6 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-4 py-3 text-sm">
          <div>
            <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{t('aiEditor.hero.clipCount')}</div>
            <div className="mt-1 text-lg font-semibold text-[var(--text-primary)]">{timeline.clips.length}</div>
          </div>
          <div className="w-px bg-[var(--border-primary)]" />
          <div>
            <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{t('aiEditor.hero.totalDuration')}</div>
            <div className="mt-1 text-lg font-semibold text-[var(--text-primary)]">{t('statusPanel.approxSeconds', { value: totalDuration })}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

const AIEditor: React.FC<Props> = ({ project, open, onClose, onSaveTimeline }) => {
  const { showAlert } = useAlert();
  const { t } = useTranslation('deliveryCenter');
  const videoRef = useRef<HTMLVideoElement>(null);
  const shouldAutoplayRef = useRef(false);
  const savedTimeline = useMemo(() => project.aiEditTimeline || null, [project.aiEditTimeline]);
  const [draftTimeline, setDraftTimeline] = useState<AiEditTimeline>(() => project.aiEditTimeline || buildDefaultAiEditTimeline(project));
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [chatHistory, setChatHistory] = useState<ChatItem[]>([]);
  const [isAiWorking, setIsAiWorking] = useState(false);
  const [isSequencePlaying, setIsSequencePlaying] = useState(false);
  const [sequenceIndex, setSequenceIndex] = useState(0);
  const [playbackTime, setPlaybackTime] = useState(0);

  useEffect(() => {
    if (!open) return;
    const nextTimeline = cloneAiEditTimeline(savedTimeline || buildDefaultAiEditTimeline(project));
    setDraftTimeline(nextTimeline);
    setSelectedClipId(nextTimeline.clips[0]?.id || null);
    setIsDirty(false);
    setPrompt('');
    setChatHistory([]);
    setIsAiWorking(false);
    setIsSequencePlaying(false);
    setSequenceIndex(0);
    setPlaybackTime(0);
  }, [open, project, savedTimeline]);

  const clips = draftTimeline.clips;
  const selectedIndex = Math.max(0, clips.findIndex((clip) => clip.id === selectedClipId));
  const selectedClip = clips[selectedIndex] || null;
  const previewClip = isSequencePlaying ? clips[sequenceIndex] || null : selectedClip;
  const hasSavedEdit = !!savedTimeline?.clips?.length;
  const totalDuration = getAiEditTimelineDuration(draftTimeline);
  const filterOptions = getAiEditFilterOptions();
  const quickPromptKeys = ['slowestClip', 'openingPace', 'removeRedundant'] as const;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !previewClip) return;
    video.pause();
    video.src = previewClip.mediaUrl;
    video.load();
  }, [previewClip?.id, previewClip?.mediaUrl]);

  if (!open) return null;

  const markDirty = () => setIsDirty(true);

  const updateTimeline = (updater: (prev: AiEditTimeline) => AiEditTimeline) => {
    setDraftTimeline((prev) => ({
      ...updater(prev),
      updatedAt: Date.now(),
    }));
    markDirty();
  };

  const updateClip = (clipId: string, updater: (clip: typeof clips[number]) => typeof clips[number]) => {
    updateTimeline((prev) => ({
      ...prev,
      clips: prev.clips.map((clip) => clip.id === clipId ? normalizeAiEditClip(updater(clip)) : clip),
    }));
  };

  const moveClip = (clipId: string, direction: -1 | 1) => {
    updateTimeline((prev) => {
      const currentIndex = prev.clips.findIndex((clip) => clip.id === clipId);
      if (currentIndex < 0) return prev;
      const nextIndex = clamp(currentIndex + direction, 0, prev.clips.length - 1);
      if (nextIndex === currentIndex) return prev;
      const nextClips = [...prev.clips];
      const [moved] = nextClips.splice(currentIndex, 1);
      nextClips.splice(nextIndex, 0, moved);
      return { ...prev, clips: nextClips };
    });
  };

  const duplicateClip = (clipId: string) => {
    updateTimeline((prev) => {
      const currentIndex = prev.clips.findIndex((clip) => clip.id === clipId);
      if (currentIndex < 0) return prev;
      const target = prev.clips[currentIndex];
      const copied = {
        ...target,
        id: createClipId(),
        label: `${target.label}${t('aiEdit.duplicateSuffix')}`,
      };
      const nextClips = [...prev.clips];
      nextClips.splice(currentIndex + 1, 0, copied);
      return { ...prev, clips: nextClips };
    });
  };

  const splitClipAtHalf = (clipId: string) => {
    const target = clips.find((clip) => clip.id === clipId);
    if (!target) return;
    const half = Math.max(0.1, getAiEditClipDuration(target) / 2);
    const result = applyAiEditOperations(draftTimeline, [{ type: 'split_clip', clipId, at: half }]);
    setDraftTimeline(result.timeline);
    setSelectedClipId(result.selectedClipId || target.id);
    markDirty();
  };

  const removeClip = (clipId: string) => {
    const nextClips = clips.filter((clip) => clip.id !== clipId);
    updateTimeline((prev) => ({
      ...prev,
      clips: nextClips,
    }));
    if (selectedClipId === clipId) {
      setSelectedClipId(nextClips[0]?.id || null);
    }
  };

  const handleSave = () => {
    onSaveTimeline({
      ...draftTimeline,
      updatedAt: Date.now(),
    });
    setIsDirty(false);
    showAlert(t('aiEditor.alerts.savedMessage'), {
      type: 'success',
      title: t('aiEditor.alerts.savedTitle'),
    });
  };

  const handleResetToDefault = () => {
    const resetTimeline = buildDefaultAiEditTimeline(project);
    setDraftTimeline(resetTimeline);
    setSelectedClipId(resetTimeline.clips[0]?.id || null);
    setIsDirty(true);
  };

  const handleClearSaved = () => {
    onSaveTimeline(null);
    const resetTimeline = buildDefaultAiEditTimeline(project);
    setDraftTimeline(resetTimeline);
    setSelectedClipId(resetTimeline.clips[0]?.id || null);
    setIsDirty(false);
    showAlert(t('aiEditor.alerts.clearedMessage'), {
      type: 'success',
      title: t('aiEditor.alerts.clearedTitle'),
    });
  };

  const handleClose = () => {
    if (isDirty && !window.confirm(t('aiEditor.dialogs.unsavedConfirm'))) {
      return;
    }
    onClose();
  };

  const playCurrentClip = () => {
    if (!selectedClip) return;
    setIsSequencePlaying(false);
    shouldAutoplayRef.current = true;
    setPlaybackTime(0);
    videoRef.current?.load();
  };

  const playTimeline = () => {
    if (!clips.length) return;
    shouldAutoplayRef.current = true;
    setSequenceIndex(selectedClip ? Math.max(0, selectedIndex) : 0);
    setIsSequencePlaying(true);
    setPlaybackTime(0);
  };

  const pausePreview = () => {
    setIsSequencePlaying(false);
    shouldAutoplayRef.current = false;
    videoRef.current?.pause();
  };

  const handleLoadedMetadata = async () => {
    const video = videoRef.current;
    if (!video || !previewClip) return;
    try {
      video.currentTime = previewClip.trimStart;
      if (shouldAutoplayRef.current) {
        await video.play();
      }
    } catch (error) {
      console.warn('Preview auto play failed', error);
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !previewClip) return;
    const clipElapsed = Math.max(0, video.currentTime - previewClip.trimStart);
    const elapsedBefore = clips
      .slice(0, isSequencePlaying ? sequenceIndex : selectedIndex)
      .reduce((sum, clip) => sum + getAiEditClipDuration(clip), 0);
    setPlaybackTime(Number((elapsedBefore + clipElapsed).toFixed(1)));

    if (video.currentTime >= previewClip.trimEnd - 0.05) {
      video.pause();
      if (isSequencePlaying && sequenceIndex < clips.length - 1) {
        shouldAutoplayRef.current = true;
        setSequenceIndex((prev) => prev + 1);
      } else {
        shouldAutoplayRef.current = false;
        setIsSequencePlaying(false);
      }
    }
  };

  const handleAskAI = async () => {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) return;
    if (!clips.length) {
      showAlert(t('aiEditor.assistant.noClipsMessage'), { type: 'warning', title: t('aiEditor.assistant.noClipsTitle') });
      return;
    }

    setChatHistory((prev) => [...prev, { id: createMessageId(), role: 'user', content: trimmedPrompt }]);
    setPrompt('');
    setIsAiWorking(true);

    try {
      const suggestion = await requestAiTimelineSuggestion(draftTimeline, trimmedPrompt);
      const result = applyAiEditOperations(draftTimeline, suggestion.operations);
      setDraftTimeline(result.timeline);
      if (result.selectedClipId) {
        setSelectedClipId(result.selectedClipId);
      }
      setChatHistory((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: 'assistant',
          content: suggestion.summary,
          warnings: [...(suggestion.warnings || []), ...result.warnings],
        },
      ]);
      markDirty();
    } catch (error) {
      const message = error instanceof Error ? error.message : t('aiEditor.assistant.executionFailed');
      setChatHistory((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: 'assistant',
          content: t('aiEditor.assistant.failedMessage', { message }),
          warnings: [t('aiEditor.assistant.failureHint')],
        },
      ]);
      showAlert(message, { type: 'error', title: t('aiEditor.assistant.executionFailed') });
    } finally {
      setIsAiWorking(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t('aiEditor.title', { defaultValue: 'AI 剪辑' })} className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm">
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-primary)]">
        <div className="flex items-center justify-between border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={handleClose}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
              {t('aiEditor.header.back')}
            </button>
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">{project.scriptData?.title || project.title || t('statusPanel.untitledProject')}</div>
              <div className="text-xs text-[var(--text-muted)]">{t('aiEditor.header.exportPriorityHint')}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {hasSavedEdit && (
              <button
                onClick={handleClearSaved}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                <Trash2 className="h-4 w-4" />
                {t('aiEditor.header.clearSaved')}
              </button>
            )}
            <button
              onClick={handleResetToDefault}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-4 w-4" />
              {t('aiEditor.header.reset')}
            </button>
            <button
              onClick={handleSave}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Save className="h-4 w-4" />
              {isDirty ? t('aiEditor.header.save') : t('aiEditor.header.saved')}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-6">
            <EditorHero timeline={draftTimeline} hasSavedEdit={hasSavedEdit} />

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.5fr_1fr]">
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
                  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-5 shadow-sm">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('aiEditor.preview.title')}</h3>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{t('aiEditor.preview.description')}</p>
                      </div>
                      <div className="text-right text-xs text-[var(--text-muted)]">
                        <div>{t('aiEditor.preview.playbackPosition')}</div>
                        <div className="mt-1 font-mono text-sm text-[var(--text-primary)]">{formatSeconds(playbackTime)} / {formatSeconds(totalDuration)}</div>
                      </div>
                    </div>
                    <div className="aspect-video overflow-hidden rounded-2xl border border-[var(--border-primary)] bg-black/70">
                      {previewClip ? (
                        <video
                          ref={videoRef}
                          controls
                          className="h-full w-full"
                          style={{ filter: getAiEditFilterCss(previewClip.filter) }}
                          onLoadedMetadata={handleLoadedMetadata}
                          onTimeUpdate={handleTimeUpdate}
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-sm text-white/70">{t('aiEditor.preview.empty')}</div>
                      )}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <button
                        onClick={isSequencePlaying ? pausePreview : playCurrentClip}
                        disabled={!selectedClip}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)]"
                      >
                        {isSequencePlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        {t('aiEditor.preview.playCurrent')}
                      </button>
                      <button
                        onClick={playTimeline}
                        disabled={!clips.length}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] px-4 text-sm font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Scissors className="h-4 w-4" />
                        {t('aiEditor.preview.playTimeline')}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-5 shadow-sm">
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('aiEditor.details.title')}</h3>
                    {selectedClip ? (
                      <div className="mt-4 space-y-4">
                        <div>
                          <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">{t('aiEditor.details.selected')}</div>
                          <div className="mt-1 text-lg font-semibold text-[var(--text-primary)]">{selectedClip.label}</div>
                          <div className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{selectedClip.actionSummary}</div>
                          {selectedClip.dialogue && (
                            <div className="mt-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2 text-xs leading-5 text-[var(--text-tertiary)]">
                              {t('aiEditor.details.dialogue', { value: selectedClip.dialogue })}
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-sm">
                          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2">
                            <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{t('aiEditor.details.visibleDuration')}</div>
                            <div className="mt-1 font-semibold text-[var(--text-primary)]">{getAiEditClipDuration(selectedClip)}s</div>
                          </div>
                          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2">
                            <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{t('aiEditor.details.filter')}</div>
                            <div className="mt-1 font-semibold text-[var(--text-primary)]">
                              {filterOptions.find((item) => item.value === selectedClip.filter)?.label || t('aiEdit.filters.none')}
                            </div>
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-3 text-xs leading-6 text-[var(--text-tertiary)]">
                          {t('aiEditor.details.exportHint')}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 rounded-xl border border-dashed border-[var(--border-primary)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                        {t('aiEditor.details.empty')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-5 shadow-sm">
                  <div className="mb-4 flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('aiEditor.timelineEditor.title')}</h3>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{t('aiEditor.timelineEditor.description')}</p>
                    </div>
                  </div>

                  <div className="mb-5 flex gap-2 overflow-x-auto rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3">
                    {clips.length > 0 ? clips.map((clip) => (
                      <button
                        key={clip.id}
                        onClick={() => setSelectedClipId(clip.id)}
                        className={`min-w-[120px] rounded-xl border px-3 py-3 text-left transition-all ${selectedClipId === clip.id ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] shadow-sm' : 'border-[var(--border-primary)] bg-[var(--bg-surface)]'}`}
                        style={{ flex: Math.max(1, getAiEditClipDuration(clip)) }}
                      >
                        <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{clip.label}</div>
                        <div className="mt-2 line-clamp-2 text-xs leading-5 text-[var(--text-secondary)]">{clip.actionSummary}</div>
                        <div className="mt-3 text-[11px] font-mono text-[var(--text-primary)]">{getAiEditClipDuration(clip)}s</div>
                      </button>
                    )) : (
                      <div className="w-full py-8 text-center text-sm text-[var(--text-muted)]">{t('aiEditor.timelineEditor.empty')}</div>
                    )}
                  </div>

                  <div className="space-y-3">
                    {clips.map((clip, index) => (
                      <div
                        key={clip.id}
                        className={`rounded-2xl border p-4 transition-colors ${selectedClipId === clip.id ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]/40' : 'border-[var(--border-primary)] bg-[var(--bg-elevated)]'}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <button className="flex-1 text-left" onClick={() => setSelectedClipId(clip.id)}>
                            <div className="flex items-center gap-2">
                              <span className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">
                                #{index + 1}
                              </span>
                              <span className="text-sm font-semibold text-[var(--text-primary)]">{clip.label}</span>
                              <span className="text-xs text-[var(--text-muted)]">{getAiEditClipDuration(clip)}s</span>
                            </div>
                            <div className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{clip.actionSummary}</div>
                          </button>
                          <div className="flex flex-wrap items-center gap-2">
                            <button onClick={() => moveClip(clip.id, -1)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button onClick={() => moveClip(clip.id, 1)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                              <ArrowDown className="h-4 w-4" />
                            </button>
                            <button onClick={() => duplicateClip(clip.id)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                              <CopyPlus className="h-4 w-4" />
                            </button>
                            <button onClick={() => splitClipAtHalf(clip.id)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                              <Split className="h-4 w-4" />
                            </button>
                            <button onClick={() => removeClip(clip.id)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--error-text)]">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[120px_120px_180px]">
                          <label className="block text-xs text-[var(--text-muted)]">
                            {t('aiEditor.timelineEditor.trimStart')}
                            <input
                              type="number"
                              min={0}
                              max={clip.sourceDuration}
                              step={0.1}
                              value={clip.trimStart}
                              onChange={(event) => updateClip(clip.id, (current) => ({
                                ...current,
                                trimStart: Number(event.target.value),
                              }))}
                              className="mt-1 h-10 w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none"
                            />
                          </label>
                          <label className="block text-xs text-[var(--text-muted)]">
                            {t('aiEditor.timelineEditor.trimEnd')}
                            <input
                              type="number"
                              min={0}
                              max={clip.sourceDuration}
                              step={0.1}
                              value={clip.trimEnd}
                              onChange={(event) => updateClip(clip.id, (current) => ({
                                ...current,
                                trimEnd: Number(event.target.value),
                              }))}
                              className="mt-1 h-10 w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none"
                            />
                          </label>
                          <label className="block text-xs text-[var(--text-muted)]">
                            {t('aiEditor.timelineEditor.filter')}
                            <select
                              value={clip.filter}
                              onChange={(event) => updateClip(clip.id, (current) => ({
                                ...current,
                                filter: event.target.value as typeof current.filter,
                              }))}
                              className="mt-1 h-10 w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none"
                            >
                              {filterOptions.map((option) => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('aiEditor.assistant.title')}</h3>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{t('aiEditor.assistant.description')}</p>
                  </div>
                  <div className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] uppercase tracking-widest text-[var(--text-muted)]">
                    {t('aiEditor.assistant.badge')}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {quickPromptKeys.map((key) => {
                    const promptValue = t(`aiEditor.assistant.quickPrompts.${key}`);
                    return (
                    <button
                      key={key}
                      onClick={() => setPrompt(promptValue)}
                      className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {promptValue}
                    </button>
                    );
                  })}
                </div>

                <div className="mt-5 h-[420px] overflow-auto rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
                  {chatHistory.length > 0 ? (
                    <div className="space-y-3">
                      {chatHistory.map((message) => (
                        <div
                          key={message.id}
                          className={`rounded-2xl border px-4 py-3 ${message.role === 'user' ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]/50' : 'border-[var(--border-primary)] bg-[var(--bg-surface)]'}`}
                        >
                          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[var(--text-muted)]">
                            {message.role === 'user' ? <Sparkles className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                            {message.role === 'user' ? t('aiEditor.assistant.userRole') : t('aiEditor.assistant.assistantRole')}
                          </div>
                          <div className="text-sm leading-6 text-[var(--text-secondary)]">{message.content}</div>
                          {message.warnings && message.warnings.length > 0 && (
                            <div className="mt-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs leading-5 text-[var(--warning-text)]">
                              {message.warnings.map((warning, index) => (
                                <div key={`${message.id}_${index}`}>- {warning}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center text-center">
                      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                        <Bot className="h-6 w-6" />
                      </div>
                      <div className="text-base font-semibold text-[var(--text-primary)]">{t('aiEditor.assistant.emptyTitle')}</div>
                      <div className="mt-2 max-w-md text-sm leading-6 text-[var(--text-muted)]">
                        {t('aiEditor.assistant.emptyDescription')}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-3">
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    rows={4}
                    placeholder={t('aiEditor.assistant.placeholder')}
                    className="w-full rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-4 py-3 text-sm leading-6 text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs text-[var(--text-muted)]">
                      {t('aiEditor.assistant.footnote')}
                    </div>
                    <button
                      onClick={handleAskAI}
                      disabled={isAiWorking || !prompt.trim()}
                      className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] px-5 text-sm font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isAiWorking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      {isAiWorking ? t('aiEditor.assistant.running') : t('aiEditor.assistant.run')}
                    </button>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs leading-6 text-[var(--success-text)]">
                  <div className="mb-1 flex items-center gap-2 font-semibold">
                    <Check className="h-4 w-4" />
                    {t('aiEditor.assistant.capabilityTitle')}
                  </div>
                  {t('aiEditor.assistant.capabilityDescription')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AIEditor;
