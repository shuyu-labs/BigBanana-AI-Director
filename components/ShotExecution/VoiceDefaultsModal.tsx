import React, { useEffect, useMemo, useState } from 'react';
import { Mic, Trash2, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EpisodeAudioDefaults, WorkspaceEpisode } from '../../core/types';
import {
  AudioModelDefinition,
  DEFAULT_AUDIO_PARAMS,
  GPT_AUDIO_VOICE_OPTIONS,
  isGptAudioModel,
} from '../../types/model';
import {
  createVoiceBinding,
  getDefaultAudioModelId,
  getEnabledAudioModels,
  getVoiceLabel,
  normalizeVoiceForModel,
} from '../../services/voiceCastService';
import VoiceModalShell from '../VoiceModalShell';

interface VoiceDefaultsModalProps {
  open: boolean;
  project: WorkspaceEpisode;
  onClose: () => void;
  onSave: (defaults: EpisodeAudioDefaults) => void;
}

const VoiceDefaultsModal: React.FC<VoiceDefaultsModalProps> = ({ open, project, onClose, onSave }) => {
  const { t } = useTranslation(['shotExecution', 'common']);
  const audioModels = useMemo(() => getEnabledAudioModels(), []);
  const currentDefaults = project.audioDefaults;

  const rawInitialModelId = currentDefaults?.modelId || currentDefaults?.narrationVoice?.modelId || getDefaultAudioModelId();
  const initialModel = audioModels.find((model) => model.id === rawInitialModelId) || audioModels[0];
  // 已配置模型被下架/禁用时回退到可用模型，避免把失效模型 ID 写回剧集设置
  const initialModelId = initialModel?.id || rawInitialModelId;
  const initialVoiceId = normalizeVoiceForModel(
    initialModel?.id,
    currentDefaults?.narrationVoice?.voiceId || initialModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice
  );

  const [modelId, setModelId] = useState(initialModelId);
  const [voiceId, setVoiceId] = useState(initialVoiceId);

  useEffect(() => {
    if (!open) return;
    setModelId(initialModelId);
    setVoiceId(initialVoiceId);
  }, [open, initialModelId, initialVoiceId]);

  if (!open) return null;

  const resolvedModel: AudioModelDefinition | undefined = audioModels.find((model) => model.id === modelId);
  const supportsPresetVoices = isGptAudioModel(resolvedModel);

  const handleModelChange = (nextModelId: string) => {
    setModelId(nextModelId);
    const nextModel = audioModels.find((model) => model.id === nextModelId);
    setVoiceId(normalizeVoiceForModel(nextModelId, nextModel?.params.defaultVoice));
  };

  const handleSave = () => {
    const narrationVoice = createVoiceBinding(modelId, voiceId);
    onSave({ ...(currentDefaults || {}), modelId, narrationVoice });
    onClose();
  };

  const handleClearNarration = () => {
    const next: EpisodeAudioDefaults = { ...(currentDefaults || {}), modelId };
    delete next.narrationVoice;
    onSave(next);
    onClose();
  };

  return (
    <VoiceModalShell
      title={t('voiceSettings.title')}
      icon={<Mic className="h-4 w-4 shrink-0 text-[var(--accent)]" />}
      ariaLabel={t('voiceSettings.title')}
      onClose={onClose}
      footer={(
        <>
          <button
            type="button"
            onClick={handleClearNarration}
            disabled={!currentDefaults?.narrationVoice}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] px-3 py-2 text-xs font-semibold text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('voiceSettings.clearNarration')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={audioModels.length === 0}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-on)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {t('common:actions.save')}
            </button>
          </div>
        </>
      )}
    >
      <p className="text-xs leading-relaxed text-[var(--text-tertiary)]">{t('voiceSettings.description')}</p>

      {audioModels.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-tertiary)]">
          {t('dubbing.enableModelFirst')}
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <label htmlFor="voice-defaults-model" className="block text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {t('voiceSettings.defaultModel')}
            </label>
            <select
              id="voice-defaults-model"
              value={modelId}
              onChange={(event) => handleModelChange(event.target.value)}
              className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-text)]"
            >
              {audioModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="voice-defaults-voice" className="block text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {supportsPresetVoices ? t('voiceSettings.narrationVoice') : t('dubbing.voiceId')}
            </label>
            {supportsPresetVoices ? (
              <select
                id="voice-defaults-voice"
                value={voiceId}
                onChange={(event) => setVoiceId(event.target.value)}
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-text)]"
              >
                {GPT_AUDIO_VOICE_OPTIONS.map((voice) => (
                  <option key={voice.value} value={voice.value}>
                    {voice.label} ({voice.value})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="voice-defaults-voice"
                type="text"
                value={voiceId}
                onChange={(event) => setVoiceId(event.target.value)}
                placeholder={resolvedModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice}
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-text)]"
              />
            )}
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('voiceSettings.narrationVoiceHint', { voice: getVoiceLabel(voiceId, modelId) })}
            </p>
          </div>
        </>
      )}
    </VoiceModalShell>
  );
};

export default VoiceDefaultsModal;
