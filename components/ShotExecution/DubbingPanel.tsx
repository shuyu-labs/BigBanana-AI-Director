import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mic, Loader2, Trash2, RotateCcw } from 'lucide-react';
import { Shot, DubbingMode, DubbingVoiceSource, WorkspaceEpisode } from '../../core/types';
import { getAudioModels } from '../../services/modelRegistry';
import {
  AudioModelDefinition,
  DEFAULT_AUDIO_PARAMS,
  GPT_AUDIO_VOICE_OPTIONS,
  isGptAudioModel,
  normalizeGptAudioVoice,
} from '../../types/model';
import {
  getVoiceSourceLabelKey,
  resolveDubbingInput,
  resolveInheritedVoice,
  resolveVoiceWithSelection,
} from '../../services/voiceCastService';

interface DubbingPanelProps {
  shot: Shot;
  episode: WorkspaceEpisode;
  embedded?: boolean;
  onGenerateDubbing: (
    mode: DubbingMode,
    text: string,
    modelId?: string,
    voice?: string,
    voiceSource?: DubbingVoiceSource
  ) => void;
  onClearDubbing: () => void;
}

const resolveVoiceValue = (model: AudioModelDefinition | undefined, voice?: string): string => {
  const fallbackVoice = (voice || model?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice).trim() || DEFAULT_AUDIO_PARAMS.defaultVoice;
  return isGptAudioModel(model) ? normalizeGptAudioVoice(fallbackVoice) : fallbackVoice;
};

const DubbingPanel: React.FC<DubbingPanelProps> = ({ shot, episode, embedded = false, onGenerateDubbing, onClearDubbing }) => {
  const { t } = useTranslation('shotExecution');
  const audioModels = getAudioModels().filter((m) => m.isEnabled);
  const initial = useMemo(() => resolveDubbingInput(episode, shot, { mode: shot.dubbing?.mode }), [episode, shot]);
  const [dubbingMode, setDubbingMode] = useState<DubbingMode>(initial.mode);
  const inheritedVoice = useMemo(() => resolveInheritedVoice(episode, shot, dubbingMode), [episode, shot, dubbingMode]);
  const [selectedAudioModelId, setSelectedAudioModelId] = useState<string>(initial.voice.modelId);
  const [dubbingText, setDubbingText] = useState<string>(initial.text);
  const [selectedVoice, setSelectedVoice] = useState<string>(initial.voice.voiceId);
  const [voiceFallbackHint, setVoiceFallbackHint] = useState(false);

  const isGeneratingDubbing = shot.dubbing?.status === 'generating';
  const hasDubbingAudio = !!shot.dubbing?.audioUrl;
  const resolvedDubbingModel = audioModels.find((m) => m.id === selectedAudioModelId) as AudioModelDefinition | undefined;
  const supportsPresetVoices = isGptAudioModel(resolvedDubbingModel);
  const fallbackDubbingText = useMemo(
    () => (dubbingMode === 'dialogue' ? (shot.dialogue?.trim() || shot.dialoguePlan?.text || '') : (shot.actionSummary || '')).trim(),
    [dubbingMode, shot.dialogue, shot.dialoguePlan?.text, shot.actionSummary]
  );
  const canGenerateDubbing = dubbingText.trim().length > 0 && !!selectedAudioModelId && !isGeneratingDubbing;

  const resolvedVoice = useMemo(
    () => resolveVoiceWithSelection(episode, shot, { mode: dubbingMode, modelId: selectedAudioModelId, voice: selectedVoice }),
    [episode, shot, dubbingMode, selectedAudioModelId, selectedVoice]
  );
  const isManualOverride = resolvedVoice.source === 'manual';

  useEffect(() => {
    setDubbingMode(initial.mode);
    setSelectedAudioModelId(initial.voice.modelId);
    setDubbingText(initial.text);
    setSelectedVoice(initial.voice.voiceId);
    setVoiceFallbackHint(false);
  }, [shot.id, episode.id]);

  // 继承音色变化（如修改旁白默认音色 / 绑定角色音色）时，若当前选择仍是旧继承值则自动跟随
  const inheritedKey = `${inheritedVoice.modelId}|${inheritedVoice.voiceId}`;
  const prevInheritedRef = useRef({ shotId: shot.id, episodeId: episode.id, key: inheritedKey });
  useEffect(() => {
    const prev = prevInheritedRef.current;
    prevInheritedRef.current = { shotId: shot.id, episodeId: episode.id, key: inheritedKey };
    if (prev.shotId !== shot.id || prev.episodeId !== episode.id) return;
    if (prev.key === inheritedKey) return;
    const [prevModelId, prevVoiceId] = prev.key.split('|');
    if (selectedAudioModelId === prevModelId && selectedVoice === prevVoiceId) {
      const nextModel = audioModels.find((m) => m.id === inheritedVoice.modelId) as AudioModelDefinition | undefined;
      setSelectedAudioModelId(inheritedVoice.modelId);
      setSelectedVoice(resolveVoiceValue(nextModel, inheritedVoice.voiceId));
      setVoiceFallbackHint(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inheritedKey, shot.id, episode.id]);

  const handleModelChange = (modelId: string) => {
    setSelectedAudioModelId(modelId);
    const nextModel = audioModels.find((m) => m.id === modelId) as AudioModelDefinition | undefined;
    if (modelId === inheritedVoice.modelId) {
      setSelectedVoice(resolveVoiceValue(nextModel, inheritedVoice.voiceId));
      setVoiceFallbackHint(false);
    } else {
      setSelectedVoice(resolveVoiceValue(nextModel, nextModel?.params.defaultVoice));
      setVoiceFallbackHint(true);
    }
  };

  const handleResetToInherited = () => {
    const nextModel = audioModels.find((m) => m.id === inheritedVoice.modelId) as AudioModelDefinition | undefined;
    setSelectedAudioModelId(inheritedVoice.modelId);
    setSelectedVoice(resolveVoiceValue(nextModel, inheritedVoice.voiceId));
    setVoiceFallbackHint(false);
  };

  const handleGenerateDubbing = () => {
    if (!canGenerateDubbing) return;
    onGenerateDubbing(
      dubbingMode,
      dubbingText.trim(),
      selectedAudioModelId,
      resolveVoiceValue(resolvedDubbingModel, selectedVoice),
      resolvedVoice.source
    );
  };

  return (
    <div className={embedded ? 'space-y-3' : 'mt-3 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-4 space-y-3'}>
      {!embedded && <div className="flex items-center justify-between">
        <h5 className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] flex items-center gap-2">
          <Mic className="w-3 h-3 text-[var(--accent)]" />
          {t('dubbing.sectionTitle')}
        </h5>
        {shot.dubbing?.status === 'completed' && (
          <span className="text-xs text-[var(--success-text)] font-mono">● {t('dubbing.readyStatus')}</span>
        )}
      </div>}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={dubbingMode === 'narration'}
          onClick={() => {
            setDubbingMode('narration');
            if (!shot.dubbing?.text || dubbingMode !== 'narration') {
              setDubbingText((shot.actionSummary || '').trim());
            }
          }}
          className={`px-2 py-2 rounded border text-[11px] font-bold uppercase tracking-wider transition-colors ${
            dubbingMode === 'narration'
              ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
              : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
          disabled={isGeneratingDubbing}
        >
          {t('dubbing.modes.narration')}
        </button>
        <button
          type="button"
          aria-pressed={dubbingMode === 'dialogue'}
          onClick={() => {
            setDubbingMode('dialogue');
            if (!shot.dubbing?.text || dubbingMode !== 'dialogue') {
              setDubbingText(shot.dialogue?.trim() || shot.dialoguePlan?.text?.trim() || '');
            }
          }}
          className={`px-2 py-2 rounded border text-[11px] font-bold uppercase tracking-wider transition-colors ${
            dubbingMode === 'dialogue'
              ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
              : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
          disabled={isGeneratingDubbing}
        >
          {t('dubbing.modes.dialogue')}
        </button>
      </div>

      <div className="space-y-2">
        <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest block">
          {t('dubbing.selectModel')}
        </label>
        <select
          aria-label={t('dubbing.selectModel')}
          value={selectedAudioModelId}
          onChange={(e) => handleModelChange(e.target.value)}
          className="w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2 outline-none focus:border-[var(--accent)]"
          disabled={isGeneratingDubbing}
        >
          {audioModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-[var(--text-muted)]">
          {resolvedDubbingModel
            ? t('dubbing.modelSummary', {
                voice: resolvedDubbingModel.params.defaultVoice,
                format: resolvedDubbingModel.params.outputFormat,
              })
            : t('dubbing.enableModelFirst')}
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest block">
          {supportsPresetVoices ? t('dubbing.selectVoice') : t('dubbing.voiceId')}
        </label>

        {supportsPresetVoices ? (
          <select
            aria-label={t('dubbing.selectVoice')}
            value={selectedVoice}
            onChange={(e) => { setSelectedVoice(e.target.value); setVoiceFallbackHint(false); }}
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2 outline-none focus:border-[var(--accent)]"
            disabled={isGeneratingDubbing}
          >
            {GPT_AUDIO_VOICE_OPTIONS.map((voice) => (
              <option key={voice.value} value={voice.value}>
                {voice.label} ({voice.value})
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            aria-label={t('dubbing.voiceId')}
            value={selectedVoice}
            onChange={(e) => { setSelectedVoice(e.target.value); setVoiceFallbackHint(false); }}
            placeholder={resolvedDubbingModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice}
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2 outline-none focus:border-[var(--accent)]"
            disabled={isGeneratingDubbing}
          />
        )}

        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--text-muted)]">
            {supportsPresetVoices
              ? t('dubbing.voiceSummary', { voice: selectedVoice })
              : t('dubbing.customVoiceHelp')}
          </p>
          {isManualOverride && (
            <button
              type="button"
              onClick={handleResetToInherited}
              disabled={isGeneratingDubbing}
              className="flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:text-[var(--text-primary)] disabled:opacity-40 shrink-0"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              {t('dubbing.resetToInherited')}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              isManualOverride ? 'bg-[var(--warning)]' : 'bg-[var(--success)]'
            }`}
          />
          <span>
            {resolvedVoice.source === 'character' && resolvedVoice.characterName
              ? t(getVoiceSourceLabelKey(resolvedVoice.source), { character: resolvedVoice.characterName })
              : t(getVoiceSourceLabelKey(resolvedVoice.source))}
            {isManualOverride
              ? t('dubbing.voiceSource.inheritedHint', {
                  inherited:
                    inheritedVoice.source === 'character' && inheritedVoice.characterName
                      ? t('dubbing.voiceSource.character', { character: inheritedVoice.characterName })
                      : t(getVoiceSourceLabelKey(inheritedVoice.source)),
                })
              : ''}
          </span>
        </div>
        {voiceFallbackHint && (
          <p className="text-[11px] text-[var(--warning-text)]">{t('dubbing.voiceFallbackHint')}</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
            {t('dubbing.textLabel')}
          </label>
          <button
            type="button"
            onClick={() => setDubbingText(fallbackDubbingText)}
            className="text-[11px] text-[var(--accent-text)] hover:text-[var(--text-primary)]"
            disabled={isGeneratingDubbing}
          >
            {t('dubbing.useSuggestedText')}
          </button>
        </div>
        <textarea
          aria-label={t('dubbing.textLabel')}
          value={dubbingText}
          onChange={(e) => setDubbingText(e.target.value)}
          rows={3}
          placeholder={dubbingMode === 'dialogue' ? t('dubbing.placeholders.dialogue') : t('dubbing.placeholders.narration')}
          className="w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2 outline-none focus:border-[var(--accent)] resize-y min-h-[72px]"
          disabled={isGeneratingDubbing}
        />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          data-task-action="dubbing"
          onClick={handleGenerateDubbing}
          disabled={!canGenerateDubbing || !audioModels.length}
          className="flex-1 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-on)] text-[11px] font-bold uppercase tracking-wider hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isGeneratingDubbing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {t('dubbing.generating')}
            </>
          ) : (
            <>{t(shot.dubbing?.status === 'failed' ? 'keyframe.retry' : 'dubbing.generate')}</>
          )}
        </button>
        {shot.dubbing && (
          <button
            type="button"
            onClick={onClearDubbing}
            disabled={isGeneratingDubbing}
            className="px-3 py-2 rounded-lg border border-[var(--border-secondary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
            title={t('dubbing.clearTitle')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {shot.dubbing?.error && <p className="text-[11px] text-[var(--error-text)]">{shot.dubbing.error}</p>}

      {hasDubbingAudio && (
        <div className="space-y-2">
          {shot.dubbing?.status === 'failed' && <p className="text-xs text-[var(--text-secondary)]">{t('status.previous', { task: t('status.task.dubbing') })}</p>}
          <audio src={shot.dubbing?.audioUrl} controls className="w-full" />
          <p className="text-[11px] text-[var(--text-muted)]">{t('dubbing.generatedHelp')}</p>
        </div>
      )}
    </div>
  );
};

export default DubbingPanel;
