/**
 * Adapt BigBanana project data to the CutOS editor timeline format.
 */
import type {
  WorkspaceEpisode,
  Shot,
  CutOSMediaFile,
  CutOSTimelineClip,
  CutOSTimelineData,
} from '../../../core/types';
import i18n from '../../../locales';
import { getClipPlaybackRate, getClipSourceDuration, getClipTimelineDuration } from './clip-timing';

const PIXELS_PER_SECOND = 10;
const TRACK_ORDER = ['V2', 'V1', 'A2', 'A1'];
const GENERATED_SHOT_LABEL_PATTERN = /^(镜头|Shot)\s+\d+$/i;
const GENERATED_DUBBING_LABEL_PATTERN = /^(配音|Dubbing)\s+\d+$/i;

const td = (key: string, defaultValue: string, options?: Record<string, unknown>) =>
  i18n.t(`deliveryCenter:${key}`, { defaultValue, ...options });

const getShotLabel = (index: number): string =>
  td('cutosEditor.projectAdapter.shotLabel', '镜头 {{index}}', { index: index + 1 });

const getDubbingLabel = (index: number): string =>
  td('cutosEditor.projectAdapter.dubbingLabel', '配音 {{index}}', { index: index + 1 });

const isGeneratedLabel = (value?: string): boolean => {
  const text = String(value || '').trim();
  return !!text && (GENERATED_SHOT_LABEL_PATTERN.test(text) || GENERATED_DUBBING_LABEL_PATTERN.test(text));
};

const DEFAULT_TRANSFORM: NonNullable<CutOSTimelineClip['transform']> = {
  positionX: 0,
  positionY: 0,
  scale: 100,
  opacity: 100,
};

const DEFAULT_EFFECTS: NonNullable<CutOSTimelineClip['effects']> = {
  preset: 'none',
  blur: 0,
  brightness: 100,
  contrast: 100,
  saturate: 100,
  hueRotate: 0,
  chromakey: {
    enabled: false,
    keyColor: '#00FF00',
    similarity: 0.4,
    smoothness: 0.1,
    spill: 0.3,
  },
};

function getDataUrlMimeType(value?: string): string | undefined {
  const match = value?.match(/^data:([^;,]+)[;,]/i);
  return match?.[1];
}

function getShotDurationSeconds(shot: Shot): number {
  return Math.max(0.1, shot.interval?.duration ?? 10);
}

function getDefaultMediaType(media: Pick<CutOSMediaFile, 'type' | 'objectUrl' | 'storageUrl'>): string {
  return media.type || getDataUrlMimeType(media.objectUrl) || getDataUrlMimeType(media.storageUrl) || 'video/mp4';
}

function sortClips(a: CutOSTimelineClip, b: CutOSTimelineClip): number {
  if (a.startTime !== b.startTime) {
    return a.startTime - b.startTime;
  }

  return TRACK_ORDER.indexOf(a.trackId) - TRACK_ORDER.indexOf(b.trackId);
}

function normalizeStoredMedia(media: CutOSMediaFile): CutOSMediaFile {
  return {
    ...media,
    duration: media.duration || '00:00',
    durationSeconds: Number.isFinite(media.durationSeconds) ? media.durationSeconds : 0,
    thumbnail: media.thumbnail ?? null,
    type: getDefaultMediaType(media),
    objectUrl: media.objectUrl,
    storageUrl: media.storageUrl,
    captions: media.captions || [],
  };
}

function normalizeStoredClip(clip: CutOSTimelineClip): CutOSTimelineClip {
  const playbackRate = getClipPlaybackRate(clip);
  const sourceDuration = getClipSourceDuration(clip);

  return {
    ...clip,
    duration: getClipTimelineDuration({ ...clip, playbackRate, sourceDuration }),
    sourceDuration,
    playbackRate,
    mediaOffset: clip.mediaOffset ?? 0,
    transform: {
      ...DEFAULT_TRANSFORM,
      ...(clip.transform || {}),
    },
    effects: {
      ...DEFAULT_EFFECTS,
      ...(clip.effects || {}),
      chromakey: {
        ...DEFAULT_EFFECTS.chromakey,
        ...(clip.effects?.chromakey || {}),
      },
    },
  };
}

function isPersistentMediaRef(value?: string): boolean {
  return !!value && !value.startsWith('blob:');
}

function formatDuration(durationSeconds: number): string {
  const minutes = Math.floor(durationSeconds / 60);
  const seconds = Math.floor(durationSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function shotToVideoMedia(shot: Shot, index: number): CutOSMediaFile | null {
  const videoUrl = shot.interval?.videoUrl;
  if (!videoUrl) return null;

  const durationSeconds = getShotDurationSeconds(shot);

  return {
    id: `media-${shot.id}`,
    name: getShotLabel(index),
    duration: formatDuration(durationSeconds),
    durationSeconds,
    thumbnail: shot.keyframes?.[0]?.imageUrl ?? null,
    type: 'video/mp4',
    objectUrl: videoUrl,
    storageUrl: videoUrl,
    captions: [],
  };
}

function shotToAudioMedia(shot: Shot, index: number): CutOSMediaFile | null {
  const audioUrl = shot.dubbing?.audioUrl;
  if (!audioUrl) return null;

  const durationSeconds = getShotDurationSeconds(shot);

  return {
    id: `media-audio-${shot.id}`,
    name: getDubbingLabel(index),
    duration: formatDuration(durationSeconds),
    durationSeconds,
    thumbnail: shot.keyframes?.[0]?.imageUrl ?? null,
    type: getDataUrlMimeType(audioUrl) || 'audio/mpeg',
    objectUrl: audioUrl,
    storageUrl: audioUrl,
    captions: [],
  };
}

function shotToVideoClip(shot: Shot, index: number, startTimePixels: number): CutOSTimelineClip | null {
  if (!shot.interval?.videoUrl) return null;

  const durationPixels = getShotDurationSeconds(shot) * PIXELS_PER_SECOND;

  return {
    id: `clip-${shot.id}`,
    mediaId: `media-${shot.id}`,
    trackId: 'V1',
    startTime: startTimePixels,
    duration: durationPixels,
    sourceDuration: durationPixels,
    playbackRate: 1,
    mediaOffset: 0,
    label: getShotLabel(index),
    type: 'video',
    transform: { ...DEFAULT_TRANSFORM },
    effects: { ...DEFAULT_EFFECTS },
  };
}

function shotToAudioClip(shot: Shot, index: number, startTimePixels: number): CutOSTimelineClip | null {
  if (!shot.dubbing?.audioUrl) return null;

  const durationPixels = getShotDurationSeconds(shot) * PIXELS_PER_SECOND;

  return {
    id: `clip-audio-${shot.id}`,
    mediaId: `media-audio-${shot.id}`,
    trackId: 'A1',
    startTime: startTimePixels,
    duration: durationPixels,
    sourceDuration: durationPixels,
    playbackRate: 1,
    mediaOffset: 0,
    label: getDubbingLabel(index),
    type: 'audio',
    transform: { ...DEFAULT_TRANSFORM },
    effects: { ...DEFAULT_EFFECTS },
  };
}

function collectProjectMediaFromShots(shots: Shot[], renderedOnly = false): CutOSMediaFile[] {
  const media: CutOSMediaFile[] = [];
  const mediaIds = new Set<string>();

  shots.forEach((shot, index) => {
    if (renderedOnly && !shot.interval?.videoUrl?.trim()) return;
    const candidates = [shotToVideoMedia(shot, index), shotToAudioMedia(shot, index)];
    candidates.forEach((candidate) => {
      if (!candidate || mediaIds.has(candidate.id)) return;
      media.push(candidate);
      mediaIds.add(candidate.id);
    });
  });

  return media;
}

function bootstrapTimelineFromShots(project: WorkspaceEpisode): CutOSTimelineData {
  const media = collectProjectMediaFromShots(project.shots, true);
  const clips: CutOSTimelineClip[] = [];
  let currentStartPixels = 0;

  project.shots.forEach((shot, index) => {
    if (!shot.interval?.videoUrl?.trim()) return;
    const durationPixels = getShotDurationSeconds(shot) * PIXELS_PER_SECOND;
    const videoClip = shotToVideoClip(shot, index, currentStartPixels);
    const audioClip = shotToAudioClip(shot, index, currentStartPixels);

    if (videoClip) {
      clips.push(videoClip);
    }

    if (audioClip) {
      clips.push(audioClip);
    }

    currentStartPixels += durationPixels;
  });

  return {
    media,
    clips: clips.sort(sortClips),
  };
}

function mergeStoredTimelineWithProject(project: WorkspaceEpisode, timeline: CutOSTimelineData): CutOSTimelineData {
  const normalized = normalizeCutOSTimeline(timeline);
  const bootstrapTimeline = bootstrapTimelineFromShots(project);
  const bootstrapMediaMap = new Map(bootstrapTimeline.media.map((media) => [media.id, media]));
  const bootstrapClipMap = new Map(bootstrapTimeline.clips.map((clip) => [clip.id, clip]));

  const mergedMedia = normalized.media.map((media) => {
    const bootstrapMedia = bootstrapMediaMap.get(media.id);
    if (!bootstrapMedia) return media;

    const stableStoredStorageUrl = isPersistentMediaRef(media.storageUrl) ? media.storageUrl : undefined;
    const stableStoredObjectUrl = isPersistentMediaRef(media.objectUrl) ? media.objectUrl : undefined;
    const stableBootstrapStorageUrl = isPersistentMediaRef(bootstrapMedia.storageUrl) ? bootstrapMedia.storageUrl : undefined;

    return {
      ...media,
      name: !media.name || isGeneratedLabel(media.name) ? bootstrapMedia.name : media.name,
      duration: media.duration || bootstrapMedia.duration,
      durationSeconds: media.durationSeconds > 0 ? media.durationSeconds : bootstrapMedia.durationSeconds,
      thumbnail: media.thumbnail ?? bootstrapMedia.thumbnail ?? null,
      type: media.type || bootstrapMedia.type,
      objectUrl: stableStoredObjectUrl || stableStoredStorageUrl || bootstrapMedia.objectUrl,
      storageUrl: stableStoredStorageUrl || stableBootstrapStorageUrl,
      captions: media.captions || [],
    };
  });

  const mergedMediaIds = new Set(mergedMedia.map((media) => media.id));
  bootstrapTimeline.media.forEach((media) => {
    if (!mergedMediaIds.has(media.id)) {
      mergedMedia.push(media);
      mergedMediaIds.add(media.id);
    }
  });

  normalized.clips.forEach((clip) => {
    if (!mergedMediaIds.has(clip.mediaId)) {
      const bootstrapMedia = bootstrapMediaMap.get(clip.mediaId);
      if (bootstrapMedia) {
        mergedMedia.push(bootstrapMedia);
        mergedMediaIds.add(bootstrapMedia.id);
      }
    }
  });

  const mergedClips = normalized.clips.map((clip) => {
    const bootstrapClip = bootstrapClipMap.get(clip.id);
    if (!bootstrapClip) return clip;

    return {
      ...clip,
      label: !clip.label || isGeneratedLabel(clip.label) ? bootstrapClip.label : clip.label,
    };
  });
  // Refresh the media library, but never put removed shots back into a saved cut.
  return {
    media: mergedMedia,
    clips: mergedClips.sort(sortClips),
  };
}

export function normalizeCutOSTimeline(timeline?: CutOSTimelineData | null): CutOSTimelineData {
  return {
    media: (timeline?.media || []).map(normalizeStoredMedia),
    clips: (timeline?.clips || []).map(normalizeStoredClip).sort(sortClips),
  };
}


export function projectToCutOSMediaLibrary(project: WorkspaceEpisode): CutOSMediaFile[] {
  return collectProjectMediaFromShots(project.shots);
}

export function projectToCutOSTimeline(project: WorkspaceEpisode): CutOSTimelineData {
  if (project.cutosTimeline) {
    return mergeStoredTimelineWithProject(project, project.cutosTimeline);
  }

  return bootstrapTimelineFromShots(project);
}
