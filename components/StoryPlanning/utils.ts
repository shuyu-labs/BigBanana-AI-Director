import i18n from '../../locales';
import { Scene } from '../../core/types';
import { parseDurationToSeconds } from '../../services/durationParser';
import { SCRIPT_HARD_LIMIT } from './constants';

export const getFinalValue = (selected: string, customInput: string): string => {
  return selected === 'custom' ? customInput : selected;
};

export const deduplicateScenes = (scenes: Scene[] = []): Scene[] => {
  const seenLocations = new Set<string>();
  return scenes.filter((scene) => {
    const normalizedLocation = scene.location.trim().toLowerCase();
    if (seenLocations.has(normalizedLocation)) {
      return false;
    }
    seenLocations.add(normalizedLocation);
    return true;
  });
};

export const getTextStats = (text: string) => {
  return {
    characters: text.length,
    lines: text.split('\n').length,
    words: text.trim() ? text.trim().split(/\s+/).length : 0,
  };
};

export const validateConfig = (config: {
  script: string;
  duration: string;
  model: string;
  visualStyle: string;
}): { valid: boolean; error: string | null } => {
  const scriptText = config.script || '';

  if (!scriptText.trim()) {
    return { valid: false, error: i18n.t('storyPlanning:validation.scriptRequired') };
  }
  if (scriptText.length > SCRIPT_HARD_LIMIT) {
    return {
      valid: false,
      error: i18n.t('storyPlanning:validation.scriptTooLong', {
        current: scriptText.length,
        limit: SCRIPT_HARD_LIMIT,
      }),
    };
  }
  if (!config.duration) {
    return { valid: false, error: i18n.t('storyPlanning:validation.durationRequired') };
  }
  if (parseDurationToSeconds(config.duration) === null) {
    return { valid: false, error: i18n.t('storyPlanning:validation.durationInvalid') };
  }
  if (!config.model) {
    return { valid: false, error: i18n.t('storyPlanning:validation.modelRequired') };
  }
  if (!config.visualStyle) {
    return { valid: false, error: i18n.t('storyPlanning:validation.styleRequired') };
  }
  return { valid: true, error: null };
};
