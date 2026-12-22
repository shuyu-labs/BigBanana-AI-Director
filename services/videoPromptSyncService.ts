import { Shot, VideoInterval } from '../core/types';

export type VideoPromptMode = 'auto' | 'manual';

const USER_CONTROLLED_SOURCES = new Set(['manual-edit', 'rollback']);

export const resolveVideoPromptMode = (
  interval?: Pick<VideoInterval, 'videoPromptMode' | 'promptVersions'>
): VideoPromptMode => {
  if (interval?.videoPromptMode === 'manual' || interval?.videoPromptMode === 'auto') {
    return interval.videoPromptMode;
  }

  const lastVersion = interval?.promptVersions?.[interval.promptVersions.length - 1];
  if (lastVersion && USER_CONTROLLED_SOURCES.has(lastVersion.source)) {
    return 'manual';
  }

  return 'auto';
};

export const isManualVideoPrompt = (
  interval?: Pick<VideoInterval, 'videoPromptMode' | 'promptVersions'>
): boolean => resolveVideoPromptMode(interval) === 'manual';

export const invalidateAutoVideoPrompt = (shot: Shot): Shot => {
  if (!shot.interval || isManualVideoPrompt(shot.interval)) {
    return shot;
  }

  if (!shot.interval.videoPrompt && shot.interval.videoPromptMode === 'auto') {
    return shot;
  }

  return {
    ...shot,
    interval: {
      ...shot.interval,
      videoPrompt: undefined,
      videoPromptMode: 'auto',
    },
  };
};
