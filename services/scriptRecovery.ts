import type { WorkspaceEpisode } from '../core/types';

export type EpisodeSaveState = 'unsaved' | 'saving' | 'saved' | 'failed';
type Draft = { base: string; text: string };
const draftKey = (id: string) => `bigbanana:script-recovery:${id}`;

// Only keep pending text in this tab. Never copy media or overwrite another tab's revision.
export function rememberScript(episode: WorkspaceEpisode, base: string) {
  try {
    const key = draftKey(episode.id);
    if (episode.rawScript === base && !window.sessionStorage?.getItem(key)) return;
    window.sessionStorage.setItem(key, JSON.stringify({ base, text: episode.rawScript }));
  } catch (error) {
    console.warn('Unable to cache unsaved text for reload', error);
  }
}

export function recoveryFor(episode: WorkspaceEpisode): Draft | null {
  try {
    const value = window.sessionStorage?.getItem(draftKey(episode.id));
    if (!value) return null;
    const draft: unknown = JSON.parse(value);
    if (!draft || typeof draft !== 'object' || !('text' in draft) || !('base' in draft) ||
      typeof draft.text !== 'string' || typeof draft.base !== 'string') {
      throw new Error('Invalid recovery draft');
    }
    if (draft.text !== episode.rawScript) return { base: draft.base, text: draft.text };
    window.sessionStorage.removeItem(draftKey(episode.id));
  } catch (error) {
    console.warn('Unable to restore script recovery draft', error);
  }
  return null;
}

export function discardRecovery(episodeId: string) {
  try {
    window.sessionStorage?.removeItem(draftKey(episodeId));
  } catch (error) {
    console.warn('Unable to clear script recovery draft', error);
  }
}
