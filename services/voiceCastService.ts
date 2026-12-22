/**
 * 角色音色表与音色解析服务
 *
 * 解析优先级：单镜头手动覆盖 > 角色绑定 > 剧集旁白默认 > 音频模型默认音色
 */

import {
  Character,
  CharacterVoiceBinding,
  DubbingMode,
  DubbingVoiceSource,
  Shot,
  WorkspaceEpisode,
} from '../core/types';
import { getAudioModels, getActiveAudioModel } from './modelRegistry';
import {
  AudioModelDefinition,
  DEFAULT_AUDIO_PARAMS,
  GPT_AUDIO_VOICE_OPTIONS,
  isGptAudioModel,
  normalizeGptAudioVoice,
} from '../types/model';

export interface ResolvedVoice {
  modelId: string;
  voiceId: string;
  voiceLabel?: string;
  source: DubbingVoiceSource;
  characterId?: string;
  characterName?: string;
}

const FALLBACK_AUDIO_MODEL_ID = 'gpt-audio-1.5';

export const getEnabledAudioModels = (): AudioModelDefinition[] =>
  getAudioModels().filter((model) => model.isEnabled);

export const getDefaultAudioModelId = (): string => {
  const active = getActiveAudioModel();
  if (active && active.isEnabled) return active.id;
  return getEnabledAudioModels()[0]?.id || FALLBACK_AUDIO_MODEL_ID;
};

export const getAudioModelById = (modelId?: string): AudioModelDefinition | undefined => {
  if (!modelId) return undefined;
  return getEnabledAudioModels().find((model) => model.id === modelId);
};

export const getModelDefaultVoice = (modelId?: string): string => {
  const model = getAudioModelById(modelId);
  return (model?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice).trim() || DEFAULT_AUDIO_PARAMS.defaultVoice;
};

export const getVoiceLabel = (voiceId?: string, modelId?: string): string => {
  const normalized = (voiceId || '').trim();
  if (!normalized) return getModelDefaultVoice(modelId);
  const preset = GPT_AUDIO_VOICE_OPTIONS.find((option) => option.value === normalized);
  return preset ? preset.label : normalized;
};

export const normalizeVoiceForModel = (modelId: string | undefined, voiceId?: string): string => {
  const model = getAudioModelById(modelId);
  const fallback = (model?.params.defaultVoice || DEFAULT_AUDIO_PARAMS.defaultVoice).trim() || DEFAULT_AUDIO_PARAMS.defaultVoice;
  const raw = (voiceId || '').trim() || fallback;
  if (isGptAudioModel(model) || (modelId || '').toLowerCase().includes('gpt-audio')) {
    return normalizeGptAudioVoice(raw, fallback as any);
  }
  return raw;
};

export const createVoiceBinding = (modelId: string, voiceId: string): CharacterVoiceBinding => {
  const normalizedVoiceId = normalizeVoiceForModel(modelId, voiceId);
  return {
    modelId,
    voiceId: normalizedVoiceId,
    label: getVoiceLabel(normalizedVoiceId, modelId),
    updatedAt: Date.now(),
  };
};

/** 读取角色音色：优先角色自身绑定，其次按角色名继承剧集记录 */
export const getCharacterVoiceBinding = (
  episode: WorkspaceEpisode,
  character: Character
): CharacterVoiceBinding | undefined => {
  if (character.voiceProfile) return character.voiceProfile;
  const byName = episode.voiceCastByName?.[character.name];
  return byName || undefined;
};

export function withCharacterVoiceBinding(episode: WorkspaceEpisode, id: string, binding?: CharacterVoiceBinding): WorkspaceEpisode {
  const data = episode.scriptData;
  const target = data?.characters.find(character => String(character.id) === String(id));
  if (!data || !target) return episode;
  const cast = { ...episode.voiceCastByName };
  if (binding) cast[target.name] = binding;
  else delete cast[target.name];
  return {
    ...episode,
    scriptData: { ...data, characters: data.characters.map(item => item === target ? { ...item, voiceProfile: binding } : item) },
    voiceCastByName: Object.keys(cast).length ? cast : undefined,
  };
}

export const findSpeakerCharacter = (
  episode: WorkspaceEpisode,
  shot: Shot
): Character | undefined => {
  const characters = episode.scriptData?.characters || [];
  if (!characters.length) return undefined;
  const speakerId = shot.speakerCharacterId || shot.dialoguePlan?.speakerCharacterId;
  if (speakerId) {
    const byId = characters.find((character) => character.id === speakerId);
    if (byId) return byId;
  }
  const speakerName = (shot.dialoguePlan?.speakerName || '').trim();
  if (speakerName) {
    const byName = characters.find((character) => character.name === speakerName);
    if (byName) return byName;
  }
  return undefined;
};

const buildModelDefaultVoice = (episode: WorkspaceEpisode): ResolvedVoice => {
  const modelId = episode.audioDefaults?.modelId || getDefaultAudioModelId();
  const enabledModel = getAudioModelById(modelId);
  const resolvedModelId = enabledModel ? modelId : getDefaultAudioModelId();
  const voiceId = normalizeVoiceForModel(resolvedModelId, getModelDefaultVoice(resolvedModelId));
  return {
    modelId: resolvedModelId,
    voiceId,
    voiceLabel: getVoiceLabel(voiceId, resolvedModelId),
    source: 'model-default',
  };
};

/** 解析镜头继承的音色（不含手动覆盖） */
export const resolveInheritedVoice = (
  episode: WorkspaceEpisode,
  shot: Shot,
  mode?: DubbingMode
): ResolvedVoice => {
  const character = mode === 'narration' ? undefined : findSpeakerCharacter(episode, shot);
  if (character) {
    const binding = getCharacterVoiceBinding(episode, character);
    if (binding) {
      const model = getAudioModelById(binding.modelId);
      if (model) {
        const voiceId = normalizeVoiceForModel(model.id, binding.voiceId);
        return {
          modelId: model.id,
          voiceId,
          voiceLabel: getVoiceLabel(voiceId, model.id),
          source: 'character',
          characterId: character.id,
          characterName: character.name,
        };
      }
    }
  }

  const narration = episode.audioDefaults?.narrationVoice;
  if (narration) {
    const model = getAudioModelById(narration.modelId);
    if (model) {
      const voiceId = normalizeVoiceForModel(model.id, narration.voiceId);
      return {
        modelId: model.id,
        voiceId,
        voiceLabel: getVoiceLabel(voiceId, model.id),
        source: 'episode-default',
      };
    }
  }

  return buildModelDefaultVoice(episode);
};

/** 结合面板选择解析最终音色：与继承一致则保留继承来源，否则视为手动覆盖 */
export const resolveVoiceWithSelection = (
  episode: WorkspaceEpisode,
  shot: Shot,
  selection?: { modelId?: string; voice?: string; mode?: DubbingMode }
): ResolvedVoice => {
  const inherited = resolveInheritedVoice(episode, shot, selection?.mode);
  if (!selection || (!selection.modelId && !selection.voice)) return inherited;

  const modelId = selection.modelId || inherited.modelId;
  const rawVoice = (selection.voice || '').trim() || (modelId === inherited.modelId ? inherited.voiceId : getModelDefaultVoice(modelId));
  const voiceId = normalizeVoiceForModel(modelId, rawVoice);

  if (modelId === inherited.modelId && voiceId === inherited.voiceId) {
    return inherited;
  }

  return {
    ...inherited,
    modelId,
    voiceId,
    voiceLabel: getVoiceLabel(voiceId, modelId),
    source: 'manual',
  };
};

/** Shared by the panel, batch preflight and assistant. A generated voice is not itself an override. */
export function resolveDubbingInput(
  episode: WorkspaceEpisode,
  shot: Shot,
  options: { mode?: DubbingMode; text?: string; modelId?: string; voice?: string } = {},
) {
  const dialogue = shot.dialogue?.trim() || shot.dialoguePlan?.text?.trim() || '';
  const mode: DubbingMode = options.mode === 'dialogue' || options.mode === 'narration' ? options.mode
    : shot.speakerCharacterId || shot.dialoguePlan?.speakerCharacterId || dialogue ? 'dialogue' : 'narration';
  const saved = shot.dubbing;
  const edited = options.text?.trim() || (!options.mode || mode === saved?.mode ? saved?.text?.trim() : '');
  const text = edited || (mode === 'dialogue' ? dialogue : shot.actionSummary?.trim() || '');
  const manual = saved?.voiceSource === 'manual' && getAudioModelById(saved.modelId) ? saved : undefined;
  const modelId = options.modelId?.trim() || manual?.modelId;
  const voice = options.voice?.trim() || (modelId === manual?.modelId ? manual?.voice : undefined);
  return {
    mode, text, textSource: edited ? 'dubbing' as const : mode,
    voice: resolveVoiceWithSelection(episode, shot, { mode, modelId, voice }),
  };
}

/** 生成音色来源的展示键（用于 i18n） */
export const getVoiceSourceLabelKey = (source: DubbingVoiceSource): string => {
  switch (source) {
    case 'character':
      return 'dubbing.voiceSource.character';
    case 'episode-default':
      return 'dubbing.voiceSource.episodeDefault';
    case 'manual':
      return 'dubbing.voiceSource.manual';
    default:
      return 'dubbing.voiceSource.modelDefault';
  }
};
