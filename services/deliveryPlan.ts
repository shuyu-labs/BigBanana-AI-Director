import type { AiEditFilter, WorkspaceEpisode } from '../core/types';
import {
  getClipPlaybackRate,
  getClipSourceEndSeconds,
  getClipSourceStartSeconds,
  getClipTimelineDurationSeconds,
} from '../components/DeliveryCenter/CutOSEditor/clip-timing';
import { buildCutOSFilterCss, getCutOSClipStartSeconds, getCutOSMediaSource } from './cutosTimelineService';
import { getShotDurationMs } from './subtitleService';

export type VideoTarget = 'master-video' | 'current-cut';

export interface DeliverySegment {
  id: string;
  shotId?: string;
  shotNumber?: string;
  label: string;
  videoUrl: string;
  startMs: number;
  endMs: number;
  sourceStartMs: number;
  sourceEndMs: number;
  rate: number;
  filter?: string;
  aiFilter?: AiEditFilter;
}

export interface DeliveryPlan {
  source: 'script' | 'rendered' | 'cutos' | 'ai';
  segments: DeliverySegment[];
  durationMs: number;
  separateAudioCount: number;
  requiresEditor: boolean;
}

export const shotNumber = (index: number): string => String(index + 1).padStart(3, '0');

/** Script time includes unrendered shots. The initial rough cut closes those gaps. */
export const shotPlan = (project: WorkspaceEpisode, renderedOnly = false): DeliveryPlan => {
  let durationMs = 0;
  let separateAudioCount = 0;
  const segments: DeliverySegment[] = [];
  project.shots.forEach((shot, index) => {
    const videoUrl = shot.interval?.videoUrl?.trim() || '';
    if (renderedOnly && !videoUrl) return;
    const duration = getShotDurationMs(shot).durationMs;
    if (shot.dubbing?.audioUrl) separateAudioCount++;
    segments.push({
      id: shot.id, shotId: shot.id, shotNumber: shotNumber(index), label: `#${shotNumber(index)}`,
      videoUrl, startMs: durationMs, endMs: durationMs + duration,
      sourceStartMs: 0, sourceEndMs: duration, rate: 1,
    });
    durationMs += duration;
  });
  return { source: renderedOnly ? 'rendered' : 'script', segments, durationMs, separateAudioCount, requiresEditor: false };
};

export const currentCutPlan = (project: WorkspaceEpisode): DeliveryPlan => {
  const { cutosTimeline, aiEditTimeline, shots } = project;
  const numbers = new Map(shots.map((shot, index) => [shot.id, shotNumber(index)]));
  let durationMs = 0;
  let separateAudioCount = 0;
  let requiresEditor = false;
  if (cutosTimeline) {
    const media = new Map(cutosTimeline.media.map((item) => [item.id, item]));
    const segments: DeliverySegment[] = [];
    let videoEnd = 0;
    for (const clip of [...cutosTimeline.clips].sort((a, b) => a.startTime - b.startTime)) {
      const startMs = Math.round(getCutOSClipStartSeconds(clip) * 1000);
      const endMs = startMs + Math.round(getClipTimelineDurationSeconds(clip) * 1000);
      durationMs = Math.max(durationMs, endMs);
      if (clip.type === 'audio') {
        separateAudioCount++;
        continue;
      }
      const videoUrl = getCutOSMediaSource(media.get(clip.mediaId));
      const id = clip.mediaId.replace(/^media-/, '');
      const shotId = numbers.has(id) ? id : shots.find((shot) => videoUrl && shot.interval?.videoUrl === videoUrl)?.id;
      const transform = clip.transform;
      // A sequential WebM cannot faithfully represent layers, gaps or spatial compositing.
      if (Math.abs(startMs - videoEnd) > 1 || clip.effects?.chromakey?.enabled ||
        (transform && (transform.positionX || transform.positionY || transform.scale !== 100 || transform.opacity !== 100))) {
        requiresEditor = true;
      }
      segments.push({
        id: clip.id, shotId, shotNumber: shotId ? numbers.get(shotId) : undefined,
        label: clip.label, videoUrl, startMs, endMs,
        sourceStartMs: Math.round(getClipSourceStartSeconds(clip) * 1000),
        sourceEndMs: Math.round(getClipSourceEndSeconds(clip) * 1000),
        rate: getClipPlaybackRate(clip), filter: buildCutOSFilterCss(clip.effects),
      });
      videoEnd = endMs;
    }
    return { source: 'cutos', segments, durationMs, separateAudioCount, requiresEditor: requiresEditor || durationMs > videoEnd };
  }
  if (aiEditTimeline?.clips.length) {
    const segments = aiEditTimeline.clips.map((clip) => {
      const startMs = durationMs;
      durationMs += Math.round((clip.trimEnd - clip.trimStart) * 1000);
      return {
        id: clip.id, shotId: clip.shotId, shotNumber: numbers.get(clip.shotId),
        label: clip.label, videoUrl: clip.mediaUrl, startMs, endMs: durationMs,
        sourceStartMs: Math.round(clip.trimStart * 1000), sourceEndMs: Math.round(clip.trimEnd * 1000),
        rate: 1, aiFilter: clip.filter,
      };
    });
    separateAudioCount = shots.filter((shot) => shot.dubbing?.audioUrl && segments.some((s) => s.shotId === shot.id)).length;
    return { source: 'ai', segments, durationMs, separateAudioCount, requiresEditor };
  }
  return shotPlan(project, true);
};

export const getVideoPlan = (project: WorkspaceEpisode, target: VideoTarget): DeliveryPlan =>
  target === 'master-video' ? shotPlan(project) : currentCutPlan(project);
