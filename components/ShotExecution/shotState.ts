import type { Shot, WorkspaceEpisode } from '../../core/types';
import { resolveVideoInputs } from './videoInputPlan';
import { getShotEndKeyframe, getShotStartKeyframe } from './utils';

export const SHOT_TABS = ['picture', 'action', 'sound', 'review'] as const;
export type ShotTab = typeof SHOT_TABS[number];
export const SHOT_FILTERS = ['all', 'failed', 'missing', 'review'] as const;
export type ShotFilter = typeof SHOT_FILTERS[number];
export type ShotTask = 'start' | 'end' | 'grid' | 'video' | 'dubbing';

export const isShotLocked = (shot: Shot) => shot.reviewStatus === 'locked';
export const withShotLock = (shot: Shot, locked: boolean): Shot => ({
  ...shot, reviewStatus: locked ? 'locked' : undefined,
});

export const taskTab = (task: ShotTask): ShotTab =>
  task === 'video' ? 'action' : task === 'dubbing' ? 'sound' : 'picture';

export const getShotState = (shot: Shot, fallbackModelId = 'sora-2', queued = false) => {
  const start = getShotStartKeyframe(shot);
  const end = getShotEndKeyframe(shot);
  const inputs = resolveVideoInputs(shot, shot.videoModel || fallbackModelId);
  const tasks: { key: ShotTask; status?: string; asset?: string }[] = [
    { key: 'start', status: start?.status, asset: start?.imageUrl },
    { key: 'grid', status: shot.nineGrid?.status, asset: shot.nineGrid?.imageUrl },
    { key: 'end', status: end?.status, asset: end?.imageUrl },
    { key: 'video', status: shot.interval?.status, asset: shot.interval?.videoUrl },
    { key: 'dubbing', status: shot.dubbing?.status, asset: shot.dubbing?.audioUrl },
  ];
  const failures = tasks.filter((task) => task.status === 'failed');
  const running = tasks.find((task) => task.status?.startsWith('generating'))?.key;
  const waiting = queued ? 'start' : tasks.find((task) => task.status === 'queued')?.key;
  const locked = isShotLocked(shot);
  const hasInput = !!inputs.frames.startImage;
  const hasVideo = !!shot.interval?.videoUrl;
  const busy = !!(running || waiting);
  const failed = failures.length > 0;
  const tab: ShotTab = locked ? 'review'
    : failed ? taskTab(failures[0].key)
    : running ? taskTab(running)
    : hasVideo || hasInput ? 'action' : 'picture';
  return {
    locked, hasInput, hasVideo, busy, failed, failures, running, waiting, tab,
    grid: inputs.grid,
    canRetryStart: !locked && !busy && start?.status === 'failed' && shot.videoInputMode !== 'storyboard-grid',
    canBatchStart: !locked && !busy && (!inputs.grid || (!shot.videoInputMode && !shot.nineGrid && !start?.imageUrl)),
    needsVideo: hasInput && !hasVideo && !busy && !locked && !failed,
  };
};

export type ShotState = ReturnType<typeof getShotState>;

export type StartBatch = 'missing' | 'failed' | 'regenerate';

export const acceptsStartBatch = (state: ShotState, batch: StartBatch): boolean => {
  if (batch === 'failed') return state.canRetryStart;
  if (!state.canBatchStart) return false;
  return batch === 'regenerate' ? state.hasInput : !state.hasInput && !state.hasVideo && !state.failed;
};

export const matchesShotFilter = (state: ShotState, filter: ShotFilter): boolean => {
  switch (filter) {
    case 'failed': return state.failed;
    case 'missing': return !state.hasInput;
    case 'review': return state.hasVideo && !state.locked && !state.busy && !state.failed;
    default: return true;
  }
};

export const getFailureReason = (shot: Shot, task: ShotTask, logs: WorkspaceEpisode['renderLogs']) => {
  const target = task === 'start' ? getShotStartKeyframe(shot)
    : task === 'end' ? getShotEndKeyframe(shot)
    : task === 'video' ? shot.interval
    : task === 'grid' ? shot.nineGrid : shot.dubbing;
  const error = (target as { error?: string } | undefined)?.error;
  if (error) return error;
  if (task === 'grid' || task === 'dubbing') return undefined;
  const type = task === 'video' ? 'video' : 'keyframe';
  const targetId = target && 'id' in target ? target.id : undefined;
  return logs?.filter((log) => log.type === type && log.status === 'failed' && log.error &&
    ((targetId && log.resourceId === targetId) || (type === 'video' && log.resourceId === shot.id))
  ).sort((a, b) => b.timestamp - a.timestamp)[0]?.error;
};

export const resolveShotIndex = (shots: Shot[], shotId?: string, fallbackIndex = 0) => {
  const current = shots.findIndex((shot) => shot.id === shotId);
  if (current >= 0) return current;
  return Math.min(shots.length - 1, Math.max(0, Math.trunc(fallbackIndex) || 0));
};
