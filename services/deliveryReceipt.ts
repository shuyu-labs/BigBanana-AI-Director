import type { WorkspaceEpisode } from '../core/types';

export const hasAllShotVideos = ({ shots }: WorkspaceEpisode): boolean =>
  shots.length > 0 && shots.every((shot) => Boolean(shot.interval?.videoUrl?.trim()));

// Hash the entire reference, including inline media, without retaining a second copy in the receipt.
const digest = (value: string): string => {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ code, 0x5bd1e995);
  }
  return `${value.length}:${left >>> 0}:${right >>> 0}`;
};

const mediaDigests = new WeakMap<object, { value: string; hash: string }>();
const mediaDigest = (owner: object, value?: string): string | undefined => {
  if (!value) return undefined;
  const cached = mediaDigests.get(owner);
  if (cached?.value === value) return cached.hash;
  const hash = digest(value);
  mediaDigests.set(owner, { value, hash });
  return hash;
};

export const deliveryFingerprint = (project: WorkspaceEpisode): string => {
  const { subtitleTrack, cutosTimeline, aiEditTimeline } = project;
  // Exclude navigation, logs, timestamps and the receipt itself: confirmation isn't an edit.
  return 'master-v1:' + digest(JSON.stringify([
    project.id, project.title, project.scriptData?.title, project.episodeNumber, project.targetDuration, project.rawScript,
    project.shots.map(({ id, interval, actionSummary, dialogue, dialoguePlan, dubbing }) => [
      id, interval?.duration, interval && mediaDigest(interval, interval.videoUrl),
      actionSummary, dialogue, dialoguePlan?.text, dubbing?.text, dubbing?.voice, dubbing && mediaDigest(dubbing, dubbing.audioUrl),
    ]),
    subtitleTrack && [
      subtitleTrack.enabled, subtitleTrack.exportWithMaster, subtitleTrack.burnIn,
      subtitleTrack.style, subtitleTrack.cues,
    ],
    cutosTimeline?.clips,
    cutosTimeline?.media.map((media) => [media.id, mediaDigest(media, media.storageUrl || media.objectUrl)]),
    aiEditTimeline?.clips.map((clip) => [
      clip.id, clip.shotId, mediaDigest(clip, clip.mediaUrl), clip.trimStart, clip.trimEnd, clip.filter,
    ]),
  ]));
};

export const isCurrentDelivery = (project: WorkspaceEpisode): boolean => {
  const receipt = project.deliveryReceipt;
  return Boolean(
    receipt && Number.isFinite(receipt.createdAt) && receipt.createdAt > 0 &&
    /_master\.webm$/i.test(receipt.fileName) && hasAllShotVideos(project) &&
    receipt.fingerprint === deliveryFingerprint(project)
  );
};
