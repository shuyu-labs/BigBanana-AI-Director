import type { Shot, WorkspaceEpisode } from '../../core/types';
import type { DubbingBatchItem } from '../../services/dubbingBatchService';
import { findSpeakerCharacter } from '../../services/voiceCastService';
import { estimateDialogueDurationSeconds, parseDialogueContent } from './utils';
import { getShotState } from './shotState';

export interface SpeakerGroup {
  key: string;
  characterId?: string;
  name?: string;
  narration: boolean;
  voice: string;
  items: DubbingBatchItem[];
  audio?: string;
  sharedDefault: boolean;
}

export const availableForDubbing = (shot: Shot) => {
  const state = getShotState(shot);
  return !state.locked && !state.busy;
};

export const localDubbingAudio = (shot: Shot, item: DubbingBatchItem) => {
  const audio = shot.dubbing;
  return audio?.status === 'completed' && audio.modelId === item.modelId && audio.voice === item.voiceId &&
    audio.audioUrl && /^(?:data:audio\/|blob:)/i.test(audio.audioUrl) ? audio.audioUrl : undefined;
};

export const groupSpeakers = (episode: WorkspaceEpisode, items: DubbingBatchItem[]) => {
  const groups = new Map<string, SpeakerGroup>();
  const byVoice = new Map<string, Set<string>>();
  for (const item of items) {
    const shot = episode.shots[item.shotIndex];
    const narration = item.mode === 'narration';
    // A fallback voice has no character ID; recover the speaker independently from the binding.
    const character = narration ? undefined : findSpeakerCharacter(episode, shot);
    const name = narration ? undefined : character?.name || shot.dialoguePlan?.speakerName?.trim()
      || parseDialogueContent(shot.dialogue)?.speakerName;
    const speaker = narration ? 'narrator'
      : `speaker:${character?.id || shot.speakerCharacterId || shot.dialoguePlan?.speakerCharacterId || name || ''}`;
    const voice = JSON.stringify([item.modelId, item.voiceId]);
    const key = JSON.stringify([speaker, voice]);
    const group: SpeakerGroup = groups.get(key) || {
      key, name, characterId: character?.id, narration, voice: item.voiceLabel, items: [], sharedDefault: false,
    };
    group.items.push(item);
    group.audio ||= localDubbingAudio(shot, item);
    groups.set(key, group);
    if (!item.text) continue;
    const speakers = byVoice.get(voice) || new Set<string>();
    speakers.add(speaker);
    byVoice.set(voice, speakers);
  }
  for (const group of groups.values()) {
    const item = group.items[0];
    const key = JSON.stringify([item.modelId, item.voiceId]);
    const usesDefault = item.voiceSource === 'episode-default' || item.voiceSource === 'model-default';
    const anonymousLines = !group.name && !group.narration && group.items.filter((row) => row.text).length > 1;
    group.sharedDefault = usesDefault && ((byVoice.get(key)?.size || 0) > 1 || anonymousLines);
  }
  return [...groups.values()];
};

export const getVoiceTiming = (
  text: string, language: string, plannedSeconds: number, measuredMs?: number | null
) => {
  const measured = !!measuredMs && measuredMs > 0;
  // Dialogue plans cap the estimate at 8 s; a preflight must also catch longer lines.
  const seconds = measured ? measuredMs / 1000 : estimateDialogueDurationSeconds(text, language, Infinity);
  return { measured, seconds, exceeds: plannedSeconds > 0 && seconds > plannedSeconds };
};
