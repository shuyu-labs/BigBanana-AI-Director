import { WorkspaceEpisode } from '../core/types';
import i18n from '../locales';

const tc = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

interface GenerationStateOptions {
  includeScriptCheckpoint?: boolean;
  preserveScriptCheckpoint?: boolean;
}

const isNineGridGenerating = (status?: string): boolean =>
  status === 'generating_panels' ||
  status === 'generating_image' ||
  status === 'generating';

const isTurnaroundGenerating = (status?: string): boolean =>
  status === 'generating_panels' ||
  status === 'generating_image';

export const hasInFlightGenerationStates = (
  episode: WorkspaceEpisode,
  options: GenerationStateOptions = {}
): boolean => {
  const { includeScriptCheckpoint = true } = options;
  const scriptData = episode.scriptData;

  if (episode.isParsingScript || (includeScriptCheckpoint && episode.scriptGenerationCheckpoint)) {
    return true;
  }

  if (scriptData) {
    const hasGeneratingCharacters = scriptData.characters.some(char =>
      char.status === 'generating' ||
      char.threeView?.status === 'generating' ||
      isTurnaroundGenerating(char.turnaround?.status) ||
      (char.variations || []).some(variation => variation.status === 'generating')
    );

    if (hasGeneratingCharacters) {
      return true;
    }

    if (scriptData.scenes.some(scene => scene.status === 'generating')) {
      return true;
    }

    if (scriptData.props.some(prop => prop.status === 'generating')) {
      return true;
    }
  }

  return episode.shots.some(shot =>
    (shot.keyframes || []).some(keyframe => keyframe.status === 'generating') ||
    shot.interval?.status === 'generating' ||
    shot.dubbing?.status === 'generating' ||
    isNineGridGenerating(shot.nineGrid?.status)
  );
};

export const clearInFlightGenerationStates = (
  episode: WorkspaceEpisode,
  options: GenerationStateOptions = {}
): WorkspaceEpisode => {
  const { preserveScriptCheckpoint = false } = options;

  if (!hasInFlightGenerationStates(episode, { includeScriptCheckpoint: !preserveScriptCheckpoint })) {
    return episode;
  }

  const scriptData = episode.scriptData
    ? {
        ...episode.scriptData,
        characters: episode.scriptData.characters.map(char => ({
          ...char,
          status: char.status === 'generating' ? 'failed' : char.status,
          threeView: char.threeView?.status === 'generating'
            ? { ...char.threeView, status: 'failed' as const }
            : char.threeView,
          turnaround: char.turnaround && isTurnaroundGenerating(char.turnaround.status)
            ? { ...char.turnaround, status: 'failed' as const }
            : char.turnaround,
          variations: (char.variations || []).map(variation => ({
            ...variation,
            status: variation.status === 'generating' ? 'failed' : variation.status,
          })),
        })),
        scenes: episode.scriptData.scenes.map(scene => ({
          ...scene,
          status: scene.status === 'generating' ? 'failed' : scene.status,
        })),
        props: episode.scriptData.props.map(prop => ({
          ...prop,
          status: prop.status === 'generating' ? 'failed' : prop.status,
        })),
      }
    : null;

  return {
    ...episode,
    isParsingScript: false,
    scriptGenerationCheckpoint: preserveScriptCheckpoint
      ? (episode.scriptGenerationCheckpoint ?? null)
      : null,
    scriptData,
    shots: episode.shots.map(shot => ({
      ...shot,
      keyframes: shot.keyframes?.map(keyframe =>
        keyframe.status === 'generating'
          ? { ...keyframe, status: 'failed' as const }
          : keyframe
      ),
      interval: shot.interval?.status === 'generating'
        ? { ...shot.interval, status: 'failed' as const }
        : shot.interval,
      dubbing: shot.dubbing?.status === 'generating'
        ? {
            ...shot.dubbing,
            status: 'failed' as const,
            error: shot.dubbing.error || tc('任务中断，请重新生成'),
          }
        : shot.dubbing,
      nineGrid: shot.nineGrid && isNineGridGenerating(shot.nineGrid.status)
        ? { ...shot.nineGrid, status: 'failed' as const }
        : shot.nineGrid,
    })),
  };
};
