import React, { useEffect, useMemo, useState } from 'react';
import { Mic, Trash2, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Character, CharacterVoiceBinding, WorkspaceEpisode } from '../../core/types';
import {
  AudioModelDefinition,
  DEFAULT_AUDIO_PARAMS,
  GPT_AUDIO_VOICE_OPTIONS,
  isGptAudioModel,
} from '../../types/model';
import {
  createVoiceBinding,
  getCharacterVoiceBinding,
  getDefaultAudioModelId,
  getEnabledAudioModels,
  getVoiceLabel,
  normalizeVoiceForModel,
} from '../../services/voiceCastService';
import VoiceModalShell from '../VoiceModalShell';

interface VoiceBindingModalProps {
  character: Character;
  episode: WorkspaceEpisode;
  onSave: (binding: CharacterVoiceBinding | undefined) => void;
  onClose: () => void;
}

const VoiceBindingModal: React.FC<VoiceBindingModalProps> = ({
  character,
  episode,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const audioModels = useMemo(() => getEnabledAudioModels(), []);
  const existingBinding = useMemo(
    () => getCharacterVoiceBinding(episode, character),
    [episode, character]
  );

  const rawInitialModelId = existingBinding?.modelId || episode.audioDefaults?.modelId || getDefaultAudioModelId();
  const initialModel = audioModels.find((model) => model.id === rawInitialModelId) || audioModels[0];
  // 已绑定模型被下架/禁用时，回退到可用模型，避免保存失效模型 ID
  const initialModelId = initialModel?.id || rawInitialModelId;
  const initialVoice = normalizeVoiceForModel(
    initialModel?.id,
    existingBinding?.voiceId || initialModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice
  );

  const [modelId, setModelId] = useState(initialModelId);
  const [voiceId, setVoiceId] = useState(initialVoice);

  useEffect(() => {
    setModelId(initialModelId);
    setVoiceId(initialVoice);
  }, [character.id, initialModelId, initialVoice]);

  const resolvedModel: AudioModelDefinition | undefined = audioModels.find((model) => model.id === modelId);
  const supportsPresetVoices = isGptAudioModel(resolvedModel);

  const handleModelChange = (nextModelId: string) => {
    setModelId(nextModelId);
    const nextModel = audioModels.find((model) => model.id === nextModelId);
    const fallbackVoice = nextModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice;
    setVoiceId(normalizeVoiceForModel(nextModelId, fallbackVoice));
  };

  const canSave = !!modelId && !!voiceId.trim();

  return (
    <VoiceModalShell
      title={t('visualDevelopment:voiceBinding.title')}
      icon={<Mic className="h-4 w-4 shrink-0 text-[var(--accent)]" />}
      badge={(
        <span className="rounded bg-[var(--bg-base)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-tertiary)]">
          {character.name}
        </span>
      )}
      ariaLabel={t('visualDevelopment:voiceBinding.title')}
      onClose={onClose}
      footer={(
        <>
          <button
            type="button"
            onClick={() => onSave(undefined)}
            disabled={!existingBinding}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] px-3 py-2 text-xs font-semibold text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('visualDevelopment:voiceBinding.clear')}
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
              onClick={() => onSave(createVoiceBinding(modelId, voiceId))}
              disabled={!canSave || audioModels.length === 0}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-on)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {t('common:actions.save')}
            </button>
          </div>
        </>
      )}
    >
      <p className="text-xs leading-relaxed text-[var(--text-tertiary)]">
        {t('visualDevelopment:voiceBinding.description')}
      </p>

      {audioModels.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-tertiary)]">
          {t('visualDevelopment:voiceBinding.noAudioModel')}
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <label htmlFor="voice-binding-model" className="block text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {t('visualDevelopment:voiceBinding.selectModel')}
            </label>
            <select
              id="voice-binding-model"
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
            <label htmlFor="voice-binding-voice" className="block text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)]">
              {supportsPresetVoices
                ? t('visualDevelopment:voiceBinding.selectVoice')
                : t('visualDevelopment:voiceBinding.voiceId')}
            </label>
            {supportsPresetVoices ? (
              <select
                id="voice-binding-voice"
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
                id="voice-binding-voice"
                type="text"
                value={voiceId}
                onChange={(event) => setVoiceId(event.target.value)}
                placeholder={resolvedModel?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice}
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-text)]"
              />
            )}
            <p className="text-[11px] text-[var(--text-muted)]">
              {supportsPresetVoices
                ? t('visualDevelopment:voiceBinding.voiceSummary', {
                    voice: getVoiceLabel(voiceId, modelId),
                  })
                : t('visualDevelopment:voiceBinding.customVoiceHelp')}
            </p>
          </div>
        </>
      )}
    </VoiceModalShell>
  );
};

export default VoiceBindingModal;
