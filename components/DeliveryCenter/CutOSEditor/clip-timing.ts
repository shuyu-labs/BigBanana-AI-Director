const BASE_PIXELS_PER_SECOND = 10

export const MIN_PLAYBACK_RATE = 0.5
export const MAX_PLAYBACK_RATE = 1.5
export const PLAYBACK_RATE_STEP = 0.05
export const MIN_TIMELINE_DURATION_PIXELS = BASE_PIXELS_PER_SECOND * 0.1

type ClipTimingShape = {
  duration: number
  sourceDuration?: number
  playbackRate?: number
  mediaOffset?: number
  startTime: number
}

export function clampPlaybackRate(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, value))
}

export function getClipPlaybackRate<T extends Pick<ClipTimingShape, "playbackRate">>(clip: T): number {
  return clampPlaybackRate(clip.playbackRate ?? 1)
}

export function getClipSourceDuration<T extends Pick<ClipTimingShape, "duration" | "sourceDuration">>(clip: T): number {
  const fallback = Number.isFinite(clip.duration) ? clip.duration : MIN_TIMELINE_DURATION_PIXELS
  const sourceDuration = clip.sourceDuration ?? fallback
  return Math.max(MIN_TIMELINE_DURATION_PIXELS, sourceDuration)
}

export function getClipTimelineDuration<T extends Pick<ClipTimingShape, "duration" | "sourceDuration" | "playbackRate">>(
  clip: T
): number {
  const playbackRate = getClipPlaybackRate(clip)
  return Math.max(MIN_TIMELINE_DURATION_PIXELS, getClipSourceDuration(clip) / playbackRate)
}

export function getClipSourceStartSeconds<T extends Pick<ClipTimingShape, "mediaOffset">>(clip: T): number {
  return (clip.mediaOffset ?? 0) / BASE_PIXELS_PER_SECOND
}

export function getClipSourceDurationSeconds<
  T extends Pick<ClipTimingShape, "duration" | "sourceDuration">
>(clip: T): number {
  return getClipSourceDuration(clip) / BASE_PIXELS_PER_SECOND
}

export function getClipTimelineDurationSeconds<
  T extends Pick<ClipTimingShape, "duration" | "sourceDuration" | "playbackRate">
>(clip: T): number {
  return getClipTimelineDuration(clip) / BASE_PIXELS_PER_SECOND
}

export function getClipSourceEndSeconds<
  T extends Pick<ClipTimingShape, "duration" | "sourceDuration" | "mediaOffset">
>(clip: T): number {
  return getClipSourceStartSeconds(clip) + getClipSourceDurationSeconds(clip)
}

export function getClipTimeOffsetSeconds<
  T extends Pick<ClipTimingShape, "startTime" | "duration" | "sourceDuration" | "playbackRate" | "mediaOffset">
>(clip: T, playheadBasePixels: number): number {
  const elapsedTimelinePixels = playheadBasePixels - clip.startTime
  if (elapsedTimelinePixels <= 0) {
    return getClipSourceStartSeconds(clip)
  }
  return getClipSourceStartSeconds(clip) + (elapsedTimelinePixels * getClipPlaybackRate(clip)) / BASE_PIXELS_PER_SECOND
}

export function getClipMediaTimeAtTimelineSeconds<
  T extends Pick<ClipTimingShape, "startTime" | "duration" | "sourceDuration" | "playbackRate" | "mediaOffset">
>(clip: T, timelineTimeSeconds: number): number {
  return getClipTimeOffsetSeconds(clip, timelineTimeSeconds * BASE_PIXELS_PER_SECOND)
}

export function formatPlaybackRate(rate: number): string {
  const normalized = clampPlaybackRate(rate)
  const value = normalized.toFixed(2).replace(/\.?0+$/, "")
  return `${value}x`
}
