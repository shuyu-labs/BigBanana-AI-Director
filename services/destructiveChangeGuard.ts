import { Episode } from '../core/types';

export interface DestructiveChangeApproval {
  fingerprint: string;
  approvedAt: number;
  reason?: string;
}

export interface DestructiveChangeSummary {
  clearedScriptData: boolean;
  clearedCharacters: number;
  clearedScenes: number;
  clearedProps: number;
  removedShots: number;
  lostKeyframes: number;
  lostNineGrids: number;
  lostVideos: number;
  lostDubbings: number;
}

export interface DestructiveChangeAssessment {
  requiresConfirmation: boolean;
  fingerprint: string;
  summary: DestructiveChangeSummary;
}

const APPROVAL_TTL_MS = 10 * 60 * 1000;

const countArray = <T>(value?: T[] | null): number => (Array.isArray(value) ? value.length : 0);

const summarizeEpisode = (episode: Episode) => {
  const scriptData = episode.scriptData;
  return {
    hasScriptData: !!scriptData,
    characters: countArray(scriptData?.characters),
    scenes: countArray(scriptData?.scenes),
    props: countArray(scriptData?.props),
    shots: countArray(episode.shots),
    keyframes: (episode.shots || []).reduce(
      (sum, shot) => sum + countArray(shot.keyframes?.filter((keyframe) => !!keyframe.imageUrl)),
      0
    ),
    nineGrids: (episode.shots || []).reduce((sum, shot) => sum + (shot.nineGrid?.imageUrl ? 1 : 0), 0),
    videos: (episode.shots || []).reduce((sum, shot) => sum + (shot.interval?.videoUrl ? 1 : 0), 0),
    dubbings: (episode.shots || []).reduce((sum, shot) => sum + (shot.dubbing?.audioUrl ? 1 : 0), 0),
  };
};

const countMediaLosses = (previous: Episode, next: Episode) => {
  const nextShotById = new Map((next.shots || []).map((shot) => [shot.id, shot]));
  let lostKeyframes = 0;
  let lostNineGrids = 0;
  let lostVideos = 0;
  let lostDubbings = 0;

  for (const shot of previous.shots || []) {
    const nextShot = nextShotById.get(shot.id);

    if (!nextShot) {
      lostKeyframes += shot.keyframes?.filter((keyframe) => !!keyframe.imageUrl).length || 0;
      if (shot.nineGrid?.imageUrl) lostNineGrids += 1;
      if (shot.interval?.videoUrl) lostVideos += 1;
      if (shot.dubbing?.audioUrl) lostDubbings += 1;
      continue;
    }

    for (const type of ['start', 'end'] as const) {
      const previousKeyframe = shot.keyframes?.find((keyframe) => keyframe.type === type);
      const nextKeyframe = nextShot.keyframes?.find((keyframe) => keyframe.type === type);
      if (previousKeyframe?.imageUrl && !nextKeyframe?.imageUrl) {
        lostKeyframes += 1;
      }
    }

    if (shot.nineGrid?.imageUrl && !nextShot.nineGrid?.imageUrl) {
      lostNineGrids += 1;
    }

    if (shot.interval?.videoUrl && !nextShot.interval?.videoUrl) {
      lostVideos += 1;
    }

    if (shot.dubbing?.audioUrl && !nextShot.dubbing?.audioUrl) {
      lostDubbings += 1;
    }
  }

  return { lostKeyframes, lostNineGrids, lostVideos, lostDubbings };
};

export const summarizeEpisodeRisk = (episode: Episode): string[] => {
  const summary = summarizeEpisode(episode);
  const lines: string[] = [];

  if (summary.hasScriptData) {
    lines.push(`结构化剧本：角色 ${summary.characters} / 场景 ${summary.scenes} / 道具 ${summary.props}`);
  }
  lines.push(`分镜：${summary.shots}`);
  lines.push(`关键帧图片：${summary.keyframes}`);
  lines.push(`九宫格：${summary.nineGrids}`);
  lines.push(`视频：${summary.videos}`);
  lines.push(`配音：${summary.dubbings}`);

  return lines;
};

export const buildHighRiskOperationWarning = (operationLabel: string, episode: Episode): string | null => {
  const summary = summarizeEpisode(episode);
  const riskLines = summarizeEpisodeRisk(episode);
  const hasRisk =
    summary.hasScriptData ||
    summary.shots > 0 ||
    summary.keyframes > 0 ||
    summary.nineGrids > 0 ||
    summary.videos > 0 ||
    summary.dubbings > 0;
  if (!hasRisk) return null;

  return [
    `继续执行「${operationLabel}」会覆盖当前已保存的数据。`,
    '这类改动会写回本地 IndexedDB，且可能把现有内容替换为空数组或新结果。',
    '',
    ...riskLines.map((line) => `- ${line}`),
    '',
    '只有你主动确认后才会继续。',
  ].join('\n');
};

export const assessDestructiveEpisodeChange = (previous: Episode, next: Episode): DestructiveChangeAssessment => {
  const previousSummary = summarizeEpisode(previous);
  const nextSummary = summarizeEpisode(next);
  const mediaLosses = countMediaLosses(previous, next);

  const summary: DestructiveChangeSummary = {
    clearedScriptData: previousSummary.hasScriptData && !nextSummary.hasScriptData,
    clearedCharacters: previousSummary.characters > 0 && nextSummary.characters === 0 ? previousSummary.characters : 0,
    clearedScenes: previousSummary.scenes > 0 && nextSummary.scenes === 0 ? previousSummary.scenes : 0,
    clearedProps: previousSummary.props > 0 && nextSummary.props === 0 ? previousSummary.props : 0,
    removedShots: previousSummary.shots > 0 && nextSummary.shots === 0 ? previousSummary.shots : 0,
    lostKeyframes: mediaLosses.lostKeyframes,
    lostNineGrids: mediaLosses.lostNineGrids,
    lostVideos: mediaLosses.lostVideos,
    lostDubbings: mediaLosses.lostDubbings,
  };

  const requiresConfirmation =
    summary.clearedScriptData ||
    summary.clearedCharacters > 0 ||
    summary.clearedScenes > 0 ||
    summary.clearedProps > 0 ||
    summary.removedShots > 0 ||
    summary.lostKeyframes > 0 ||
    summary.lostNineGrids > 0 ||
    summary.lostVideos > 0 ||
    summary.lostDubbings > 0;

  const fingerprint = JSON.stringify({
    episodeId: previous.id,
    scriptData: {
      cleared: summary.clearedScriptData,
      characters: summary.clearedCharacters,
      scenes: summary.clearedScenes,
      props: summary.clearedProps,
    },
    shots: {
      removed: summary.removedShots,
      keyframes: summary.lostKeyframes,
      nineGrids: summary.lostNineGrids,
      videos: summary.lostVideos,
      dubbings: summary.lostDubbings,
    },
  });

  return { requiresConfirmation, fingerprint, summary };
};

export const createDestructiveChangeApproval = (fingerprint: string, reason?: string): DestructiveChangeApproval => ({
  fingerprint,
  approvedAt: Date.now(),
  reason,
});

export const isDestructiveChangeApprovalValid = (
  assessment: DestructiveChangeAssessment,
  approval?: DestructiveChangeApproval | null
): boolean => {
  if (!approval) return false;
  if (approval.fingerprint !== assessment.fingerprint) return false;
  return Date.now() - approval.approvedAt <= APPROVAL_TTL_MS;
};

export const stripDestructiveChangeApproval = <T extends { destructiveChangeApproval?: DestructiveChangeApproval | null }>(
  value: T
): Omit<T, 'destructiveChangeApproval'> => {
  const { destructiveChangeApproval: _ignored, ...rest } = value;
  return rest;
};

export class DestructiveChangeBlockedError extends Error {
  assessment: DestructiveChangeAssessment;

  previousEpisode: Episode;

  constructor(assessment: DestructiveChangeAssessment, previousEpisode: Episode) {
    super('Destructive change blocked');
    this.name = 'DestructiveChangeBlockedError';
    this.assessment = assessment;
    this.previousEpisode = previousEpisode;
  }
}
