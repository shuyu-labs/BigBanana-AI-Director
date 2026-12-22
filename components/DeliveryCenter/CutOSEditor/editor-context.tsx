/**
 * CutOS 编辑器 Context - 本地状态，无 Supabase
 */
import {
  createContext,
  useContext,
  useState,
  useCallback,
  ReactNode,
  useEffect,
  useRef,
} from 'react';
import type {
  TimelineData,
  TimelineClipData,
  MediaFileData,
  ClipTransform,
  ClipEffects,
  Caption,
} from './types';
import type { CutOSTimelineData } from '../../../core/types';
import {
  getClipPlaybackRate,
  getClipSourceDuration,
  getClipTimeOffsetSeconds,
  getClipTimelineDuration,
} from './clip-timing';
import {
  blobToDataUrl,
  persistVideoReference,
  resolveVideoPlaybackSrc,
  resolveVideoToBlob,
} from '../../../services/videoStorageService';

export const PIXELS_PER_SECOND = 10;

export interface MediaFile {
  id: string;
  file?: File;
  name: string;
  duration: string;
  durationSeconds: number;
  thumbnail: string | null;
  type: string;
  objectUrl: string;
  storagePath?: string;
  storageUrl?: string;
  isUploading?: boolean;
  captions?: Caption[];
  captionsGenerating?: boolean;
  twelveLabsStatus?: 'pending' | 'indexing' | 'ready' | 'failed';
  twelveLabsVideoId?: string;
  twelveLabsError?: string;
}

export interface TimelineClip {
  id: string;
  mediaId: string;
  trackId: string;
  startTime: number;
  duration: number;
  sourceDuration: number;
  playbackRate: number;
  mediaOffset: number;
  label: string;
  type: 'video' | 'audio';
  transform: ClipTransform;
  effects: ClipEffects;
}

export const DEFAULT_CLIP_TRANSFORM: ClipTransform = {
  positionX: 0,
  positionY: 0,
  scale: 100,
  opacity: 100,
};

export const DEFAULT_CLIP_EFFECTS: ClipEffects = {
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

function normalizeTimelineClip(clip: TimelineClip | TimelineClipData): TimelineClip {
  const playbackRate = getClipPlaybackRate(clip);
  const sourceDuration = getClipSourceDuration(clip);

  return {
    id: clip.id,
    mediaId: clip.mediaId,
    trackId: clip.trackId,
    startTime: clip.startTime,
    duration: getClipTimelineDuration({ ...clip, playbackRate, sourceDuration }),
    sourceDuration,
    playbackRate,
    mediaOffset: clip.mediaOffset ?? 0,
    label: clip.label,
    type: clip.type,
    transform: clip.transform ?? DEFAULT_CLIP_TRANSFORM,
    effects: clip.effects ?? DEFAULT_CLIP_EFFECTS,
  };
}

interface EditorContextType {
  projectId: string | null;
  setProjectId: (id: string | null) => void;
  projectResolution: string | null;
  setProjectResolution: (r: string | null) => void;
  mediaFiles: MediaFile[];
  addMediaFiles: (files: MediaFile[]) => void;
  removeMediaFile: (id: string) => void;
  timelineClips: TimelineClip[];
  addClipToTimeline: (clip: TimelineClip) => void;
  updateClip: (id: string, updates: Partial<TimelineClip>) => void;
  removeClip: (id: string) => void;
  splitClip: (clipId: string, splitTime: number) => void;
  zoomLevel: number;
  setZoomLevel: (level: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomToFit: () => void;
  pixelsPerSecond: number;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  copyClip: (clipId: string) => void;
  pasteClip: () => void;
  canPaste: boolean;
  selectedClipId: string | null;
  setSelectedClipId: (id: string | null) => void;
  currentTime: number;
  setCurrentTime: (time: number) => void;
  /** 跳转到指定时间，播放时也会更新内部基准，支持播放中点击时间线跳转 */
  seekTo: (time: number) => void;
  registerSeekHandler: (cb: ((time: number) => void) | null) => void;
  /** 播放时每帧调用，用于准确计算 activeClip，避免节流导致片段边界错误 */
  setPlaybackTimeRef: (t: number) => void;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  isScrubbing: boolean;
  setIsScrubbing: (scrubbing: boolean) => void;
  getMediaForClip: (clipId: string) => MediaFile | undefined;
  previewMedia: MediaFile | null;
  activeClip: TimelineClip | null;
  backgroundClip: TimelineClip | null;
  clipTimeOffset: number;
  backgroundClipTimeOffset: number;
  timelineEndTime: number;
  sortedVideoClips: TimelineClip[];
  loadTimelineData: (data: TimelineData | null) => void;
  saveProject: () => Promise<void>;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  setProjectThumbnail: (thumbnail: string) => void;
  isEyedropperActive: boolean;
  setIsEyedropperActive: (active: boolean) => void;
  onColorSampled?: (r: number, g: number, b: number) => void;
  setColorSampledCallback: (cb: ((r: number, g: number, b: number) => void) | undefined) => void;
  generateCaptions: (mediaId: string, options?: { language?: string; prompt?: string }) => Promise<void>;
  updateMediaCaptions: (mediaId: string, captions: Caption[]) => void;
  getCaptionsForClip: (clipId: string) => Caption[];
  showCaptions: boolean;
  setShowCaptions: (show: boolean) => void;
  captionStyle: 'classic' | 'tiktok';
  setCaptionStyle: (style: 'classic' | 'tiktok') => void;
  reindexMedia: (mediaId: string) => Promise<void>;
  trackMuted: Record<string, boolean>;
  trackLocked: Record<string, boolean>;
  trackVisible: Record<string, boolean>;
  setTrackMuted: (trackId: string, muted: boolean) => void;
  setTrackLocked: (trackId: string, locked: boolean) => void;
  setTrackVisible: (trackId: string, visible: boolean) => void;
}

const EditorContext = createContext<EditorContextType | null>(null);

export function EditorProvider({
  children,
  onSaveTimeline,
}: {
  children: ReactNode;
  onSaveTimeline?: (timeline: CutOSTimelineData) => void | Promise<void>;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectResolution, setProjectResolution] = useState<string | null>('1920x1080');
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([]);
  const [timelineClips, setTimelineClips] = useState<TimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [projectThumbnail, setProjectThumbnail] = useState<string | null>(null);
  const [isEyedropperActive, setIsEyedropperActive] = useState(false);
  const [colorSampledCallback, setColorSampledCallback] = useState<
    ((r: number, g: number, b: number) => void) | undefined
  >(undefined);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<'classic' | 'tiktok'>('tiktok');
  const [zoomLevel, setZoomLevel] = useState(100);
  const pixelsPerSecond = (PIXELS_PER_SECOND * zoomLevel) / 100;
  const [trackMuted, setTrackMutedState] = useState<Record<string, boolean>>({});
  const [trackLocked, setTrackLockedState] = useState<Record<string, boolean>>({});
  const [trackVisible, setTrackVisibleState] = useState<Record<string, boolean>>({});

  const historyRef = useRef<TimelineClip[][]>([]);
  const historyIndexRef = useRef<number>(-1);
  const copiedClipRef = useRef<TimelineClip | null>(null);
  const seekHandlerRef = useRef<((time: number) => void) | null>(null);
  const playbackTimeRef = useRef(0); // 播放时每帧更新，供 activeClip 计算准确片段
  const playbackRevokersRef = useRef<Map<string, () => void>>(new Map());
  const loadRequestRef = useRef(0);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  const seekTo = useCallback((time: number) => {
    setCurrentTime(time);
    seekHandlerRef.current?.(time);
  }, []);

  const registerSeekHandler = useCallback((cb: ((time: number) => void) | null) => {
    seekHandlerRef.current = cb;
  }, []);

  const setPlaybackTimeRef = useCallback((t: number) => {
    playbackTimeRef.current = t;
  }, []);
  const [canPasteState, setCanPasteState] = useState(false);

  const clearPlaybackRevokers = useCallback((revokers?: Map<string, () => void>) => {
    const target = revokers ?? playbackRevokersRef.current;
    target.forEach((revoke) => {
      try {
        revoke();
      } catch {
        // ignore revoke errors
      }
    });
    if (!revokers || revokers === playbackRevokersRef.current) {
      playbackRevokersRef.current.clear();
    }
  }, []);

  const cleanupMediaObjectUrl = useCallback((media: Pick<MediaFile, 'id' | 'objectUrl' | 'storageUrl'>) => {
    const revoke = playbackRevokersRef.current.get(media.id);
    if (revoke) {
      try {
        revoke();
      } catch {
        // ignore revoke errors
      }
      playbackRevokersRef.current.delete(media.id);
      return;
    }

    if (media.objectUrl?.startsWith('blob:') && media.objectUrl !== media.storageUrl) {
      try {
        URL.revokeObjectURL(media.objectUrl);
      } catch {
        // ignore revoke errors
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPlaybackRevokers();
    };
  }, [clearPlaybackRevokers]);

  const updateHistoryState = useCallback(() => {
    const history = historyRef.current;
    const index = historyIndexRef.current;
    setHistoryState({
      canUndo: history.length > 0 && index > 0,
      canRedo: index < history.length - 1,
    });
  }, []);

  const saveToHistory = useCallback(() => {
    const currentState = [...timelineClips];
    const history = historyRef.current;
    const index = historyIndexRef.current;
    if (index < history.length - 1) history.splice(index + 1);
    history.push(JSON.parse(JSON.stringify(currentState)));
    historyIndexRef.current = history.length - 1;
    if (history.length > 50) {
      history.shift();
      historyIndexRef.current = history.length - 1;
    }
    updateHistoryState();
  }, [timelineClips, updateHistoryState]);

  const undo = useCallback(() => {
    const history = historyRef.current;
    const index = historyIndexRef.current;
    if (index > 0) {
      historyIndexRef.current = index - 1;
      setTimelineClips(JSON.parse(JSON.stringify(history[index - 1])));
      setHasUnsavedChanges(true);
      updateHistoryState();
    }
  }, [updateHistoryState]);

  const redo = useCallback(() => {
    const history = historyRef.current;
    const index = historyIndexRef.current;
    if (index < history.length - 1) {
      historyIndexRef.current = index + 1;
      setTimelineClips(JSON.parse(JSON.stringify(history[index + 1])));
      setHasUnsavedChanges(true);
      updateHistoryState();
    }
  }, [updateHistoryState]);

  const zoomIn = useCallback(() => setZoomLevel((p) => Math.min(500, p + 25)), []);
  const zoomOut = useCallback(() => setZoomLevel((p) => Math.max(25, p - 25)), []);
  const setTrackMuted = useCallback((trackId: string, muted: boolean) => {
    setTrackMutedState((prev) => ({ ...prev, [trackId]: muted }));
  }, []);
  const setTrackLocked = useCallback((trackId: string, locked: boolean) => {
    setTrackLockedState((prev) => ({ ...prev, [trackId]: locked }));
  }, []);
  const setTrackVisible = useCallback((trackId: string, visible: boolean) => {
    setTrackVisibleState((prev) => ({ ...prev, [trackId]: visible }));
  }, []);

  const zoomToFit = useCallback(() => {
    if (timelineClips.length === 0) {
      setZoomLevel(100);
      return;
    }
    const maxTime = Math.max(
      ...timelineClips.map((c) => (c.startTime + c.duration) / PIXELS_PER_SECOND)
    );
    const targetViewportWidth = 1000;
    const requiredZoom = Math.max(
      25,
      Math.min(500, (targetViewportWidth / (maxTime * PIXELS_PER_SECOND)) * 100)
    );
    setZoomLevel(Math.round(requiredZoom / 25) * 25);
  }, [timelineClips]);

  const copyClip = useCallback((clipId: string) => {
    const clip = timelineClips.find((c) => c.id === clipId);
    if (clip) {
      copiedClipRef.current = JSON.parse(JSON.stringify(clip));
      setCanPasteState(true);
    }
  }, [timelineClips]);

  const pasteClip = useCallback(() => {
    const copied = copiedClipRef.current;
    if (!copied) return;
    saveToHistory();
    const newClip: TimelineClip = {
      ...JSON.parse(JSON.stringify(copied)),
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      startTime: currentTime * PIXELS_PER_SECOND,
    };
    setTimelineClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
    setHasUnsavedChanges(true);
  }, [currentTime, saveToHistory]);

  useEffect(() => {
    setCanPasteState(copiedClipRef.current !== null);
  }, [timelineClips]);

  const addMediaFiles = useCallback((files: MediaFile[]) => {
    if (!files.length) return;

    setMediaFiles((prev) => {
      const mediaMap = new Map(prev.map((file) => [file.id, file]));

      files.forEach((file) => {
        const normalizedFile = { ...file, isUploading: false };
        const existingFile = mediaMap.get(file.id);

        if (!existingFile) {
          mediaMap.set(file.id, normalizedFile);
          return;
        }

        mediaMap.set(file.id, {
          ...existingFile,
          ...normalizedFile,
          file: normalizedFile.file ?? existingFile.file,
          thumbnail: normalizedFile.thumbnail ?? existingFile.thumbnail,
          objectUrl: normalizedFile.objectUrl || existingFile.objectUrl,
          storagePath: normalizedFile.storagePath ?? existingFile.storagePath,
          storageUrl: normalizedFile.storageUrl ?? existingFile.storageUrl,
          captions: normalizedFile.captions ?? existingFile.captions,
          twelveLabsStatus: normalizedFile.twelveLabsStatus ?? existingFile.twelveLabsStatus,
          twelveLabsVideoId: normalizedFile.twelveLabsVideoId ?? existingFile.twelveLabsVideoId,
          twelveLabsError: normalizedFile.twelveLabsError ?? existingFile.twelveLabsError,
        });
      });

      return Array.from(mediaMap.values());
    });
    setHasUnsavedChanges(true);
  }, []);

  const reindexMedia = useCallback(async (_mediaId: string) => {
    // 本地模式：无 TwelveLabs，跳过
  }, []);

  const removeMediaFile = useCallback(
    (id: string) => {
      saveToHistory();
      setMediaFiles((prev) => {
        const target = prev.find((file) => file.id === id);
        if (target) {
          cleanupMediaObjectUrl(target);
        }
        return prev.filter((file) => file.id !== id);
      });
      setTimelineClips((prev) => {
        if (prev.some((clip) => clip.id === selectedClipId && clip.mediaId === id)) setSelectedClipId(null);
        return prev.filter((clip) => clip.mediaId !== id);
      });
      setHasUnsavedChanges(true);
    },
    [cleanupMediaObjectUrl, saveToHistory, selectedClipId]
  );

  const addClipToTimeline = useCallback(
    (clip: TimelineClip) => {
      saveToHistory();
      const normalizedClip = normalizeTimelineClip(clip);
      setTimelineClips((prev) => [...prev, normalizedClip]);
      setSelectedClipId(normalizedClip.id);
      setHasUnsavedChanges(true);
    },
    [saveToHistory]
  );

  const updateClip = useCallback(
    (id: string, updates: Partial<TimelineClip>) => {
      saveToHistory();
      setTimelineClips((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          return normalizeTimelineClip({ ...c, ...updates });
        })
      );
      setHasUnsavedChanges(true);
    },
    [saveToHistory]
  );

  const removeClip = useCallback(
    (id: string) => {
      saveToHistory();
      setTimelineClips((prev) => prev.filter((c) => c.id !== id));
      if (selectedClipId === id) setSelectedClipId(null);
      setHasUnsavedChanges(true);
    },
    [selectedClipId, saveToHistory]
  );

  const splitClip = useCallback(
    (clipId: string, splitTime: number) => {
      const clip = timelineClips.find((c) => c.id === clipId);
      if (!clip) return;
      const splitPositionPixels = splitTime * PIXELS_PER_SECOND;
      const clipStart = clip.startTime;
      const clipEnd = clip.startTime + clip.duration;
      // 允许微小误差，避免浮点精度导致无法剪切
      const eps = 0.5;
      if (splitPositionPixels <= clipStart + eps || splitPositionPixels >= clipEnd - eps) return;
      saveToHistory();
      const firstClipDuration = splitPositionPixels - clipStart;
      const secondClipDuration = clipEnd - splitPositionPixels;
      const firstSourceDuration = firstClipDuration * clip.playbackRate;
      const secondSourceDuration = Math.max(0, clip.sourceDuration - firstSourceDuration);
      const updatedFirst: TimelineClip = normalizeTimelineClip({
        ...clip,
        duration: firstClipDuration,
        sourceDuration: firstSourceDuration,
      });
      const secondClip: TimelineClip = {
        ...clip,
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        startTime: splitPositionPixels,
        duration: secondClipDuration,
        sourceDuration: secondSourceDuration,
        mediaOffset: clip.mediaOffset + firstSourceDuration,
      };
      setTimelineClips((prev) =>
        prev
          .map((c) => (c.id === clipId ? updatedFirst : c))
          .concat(normalizeTimelineClip(secondClip))
      );
      setSelectedClipId(secondClip.id);
      setHasUnsavedChanges(true);
    },
    [timelineClips, saveToHistory]
  );

  const getMediaForClip = useCallback(
    (clipId: string) => {
      const clip = timelineClips.find((c) => c.id === clipId);
      if (!clip) return undefined;
      return mediaFiles.find((m) => m.id === clip.mediaId);
    },
    [timelineClips, mediaFiles]
  );

  const loadTimelineData = useCallback((data: TimelineData | null) => {
    if (!data) return;

    const requestId = ++loadRequestRef.current;
    const restoredClips: TimelineClip[] = data.clips.map((clip: TimelineClipData) => normalizeTimelineClip(clip));

    void (async () => {
      const nextRevokers = new Map<string, () => void>();
      const restoredMedia: MediaFile[] = await Promise.all(
        data.media.map(async (media: MediaFileData) => {
          const persistentSource = media.storageUrl || media.objectUrl || '';
          let playbackUrl = media.objectUrl ?? media.storageUrl ?? '';

          if (persistentSource) {
            try {
              const resolved = await resolveVideoPlaybackSrc(persistentSource);
              playbackUrl = resolved.src;
              if (resolved.revoke) {
                nextRevokers.set(media.id, resolved.revoke);
              }
            } catch (error) {
              console.warn('[CutOS] Failed to restore media playback source:', error);
            }
          }

          return {
            id: media.id,
            name: media.name,
            duration: media.duration,
            durationSeconds: media.durationSeconds,
            type: media.type,
            thumbnail: media.thumbnail,
            storagePath: media.storagePath,
            storageUrl: media.storageUrl,
            objectUrl: playbackUrl,
            isUploading: false,
            captions: media.captions,
            captionsGenerating: false,
            twelveLabsStatus: media.twelveLabsStatus,
            twelveLabsVideoId: media.twelveLabsVideoId,
            twelveLabsError: media.twelveLabsError,
          };
        })
      );

      if (loadRequestRef.current != requestId) {
        clearPlaybackRevokers(nextRevokers);
        return;
      }

      const firstVideoClip = [...restoredClips]
        .filter((clip) => clip.type === 'video')
        .sort((a, b) => a.startTime - b.startTime)[0] ?? null;
      const initialTime = firstVideoClip ? firstVideoClip.startTime / PIXELS_PER_SECOND : 0;

      clearPlaybackRevokers();
      playbackRevokersRef.current = nextRevokers;
      setMediaFiles(restoredMedia);
      setTimelineClips(restoredClips);
      setSelectedClipId(firstVideoClip?.id ?? null);
      setCurrentTime(initialTime);
      playbackTimeRef.current = initialTime;
      setHasUnsavedChanges(false);
    })();
  }, [clearPlaybackRevokers]);

  const saveProject = useCallback(async () => {
    setIsSaving(true);

    try {
      const serializedMedia = await Promise.all(
        mediaFiles.map(async (media) => {
          let storageUrl = media.storageUrl;
          let persistedObjectUrl = media.objectUrl.startsWith('blob:') ? undefined : media.objectUrl;

          if (!storageUrl && media.objectUrl) {
            const persisted = await persistVideoReference(media.objectUrl, {
              projectId: projectId ?? undefined,
              episodeId: projectId ?? undefined,
              shotId: media.id,
            });

            if (persisted && persisted !== media.objectUrl) {
              storageUrl = persisted;
            } else if (!media.objectUrl.startsWith('blob:')) {
              storageUrl = media.objectUrl;
            } else {
              try {
                const blob = await resolveVideoToBlob(media.objectUrl);
                persistedObjectUrl = await blobToDataUrl(blob);
              } catch (error) {
                console.warn('[CutOS] Failed to materialize blob URL for timeline persistence:', error);
              }
            }
          }

          persistedObjectUrl = storageUrl || persistedObjectUrl;

          return {
            id: media.id,
            name: media.name,
            duration: media.duration,
            durationSeconds: media.durationSeconds,
            type: media.type,
            storagePath: media.storagePath,
            storageUrl,
            objectUrl: persistedObjectUrl,
            thumbnail: media.thumbnail,
            captions: media.captions || [],
            twelveLabsStatus: media.twelveLabsStatus,
            twelveLabsVideoId: media.twelveLabsVideoId,
            twelveLabsError: media.twelveLabsError,
          };
        })
      );

      const serializedTimeline: CutOSTimelineData = {
        media: serializedMedia,
        clips: timelineClips.map((clip) => ({
          id: clip.id,
          mediaId: clip.mediaId,
          trackId: clip.trackId,
          startTime: clip.startTime,
          duration: clip.duration,
          sourceDuration: clip.sourceDuration,
          playbackRate: clip.playbackRate,
          mediaOffset: clip.mediaOffset,
          label: clip.label,
          type: clip.type,
          transform: clip.transform,
          effects: clip.effects,
        })),
      };

      if (onSaveTimeline) {
        await onSaveTimeline(serializedTimeline);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }

      setMediaFiles((prev) =>
        prev.map((media) => {
          const serialized = serializedMedia.find((item) => item.id === media.id);
          return serialized ? { ...media, storageUrl: serialized.storageUrl || media.storageUrl } : media;
        })
      );
      setHasUnsavedChanges(false);
    } finally {
      setIsSaving(false);
    }
  }, [mediaFiles, onSaveTimeline, projectId, timelineClips]);

  const generateCaptions = useCallback(async (mediaId: string, options?: { language?: string; prompt?: string; apiKey?: string }) => {
    const media = mediaFiles.find((m) => m.id === mediaId);
    if (!media?.storageUrl && !media?.objectUrl) return;
    setMediaFiles((prev) =>
      prev.map((m) => (m.id === mediaId ? { ...m, captionsGenerating: true } : m))
    );
    try {
      const url = media.storageUrl || media.objectUrl;
      const res = await fetch('/api/cutos/captions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId, storageUrl: url, language: options?.language, apiKey: options?.apiKey }),
      });
      if (res.ok) {
        const { captions } = await res.json();
        setMediaFiles((prev) =>
          prev.map((m) =>
            m.id === mediaId ? { ...m, captions, captionsGenerating: false } : m
          )
        );
        setHasUnsavedChanges(true);
      } else {
        setMediaFiles((prev) =>
          prev.map((m) => (m.id === mediaId ? { ...m, captionsGenerating: false } : m))
        );
      }
    } catch {
      setMediaFiles((prev) =>
        prev.map((m) => (m.id === mediaId ? { ...m, captionsGenerating: false } : m))
      );
    }
  }, [mediaFiles]);

  const updateMediaCaptions = useCallback((mediaId: string, captions: Caption[]) => {
    setMediaFiles((prev) =>
      prev.map((m) => (m.id === mediaId ? { ...m, captions } : m))
    );
    setHasUnsavedChanges(true);
  }, []);

  const getCaptionsForClip = useCallback(
    (clipId: string): Caption[] => {
      const clip = timelineClips.find((c) => c.id === clipId);
      if (!clip) return [];
      const media = mediaFiles.find((m) => m.id === clip.mediaId);
      if (!media?.captions) return [];
      const clipStartInMedia = clip.mediaOffset / PIXELS_PER_SECOND;
      const clipEndInMedia = clipStartInMedia + clip.sourceDuration / PIXELS_PER_SECOND;
      return media.captions.filter((c) => c.start >= clipStartInMedia && c.end <= clipEndInMedia);
    },
    [timelineClips, mediaFiles]
  );

  const sortedVideoClips = timelineClips
    .filter((c) => c.type === 'video')
    .sort((a, b) => a.startTime - b.startTime);

  const timelineEndTime = timelineClips.reduce((max, clip) => {
    const end = (clip.startTime + clip.duration) / PIXELS_PER_SECOND;
    return Math.max(max, end);
  }, 0);

  useEffect(() => {
    if (isScrubbing || !isPlaying) return;
    if (timelineEndTime > 0 && currentTime > timelineEndTime) {
      setCurrentTime(timelineEndTime);
      setIsPlaying(false);
    } else if (timelineEndTime === 0 && currentTime > 0) {
      setCurrentTime(0);
    }
  }, [timelineEndTime, currentTime, isScrubbing, isPlaying]);

  const tracks = ['V2', 'V1', 'A2', 'A1'];
  // 播放时用 playbackTimeRef 保证 activeClip 准确，避免节流导致片段边界处选错片段（无声音）
  const effectiveTime = isPlaying ? playbackTimeRef.current : currentTime;
  const playheadBasePixels = effectiveTime * PIXELS_PER_SECOND;
  const clipsAtPlayhead = sortedVideoClips.filter(
    (c) =>
      playheadBasePixels >= c.startTime &&
      playheadBasePixels < c.startTime + c.duration
  );
  // 过滤掉隐藏轨道上的片段，仅显示可见轨道的片段
  const visibleClipsAtPlayhead = clipsAtPlayhead.filter(
    (c) => trackVisible[c.trackId] !== false
  );
  const sortedClipsAtPlayhead = [...visibleClipsAtPlayhead].sort(
    (a, b) => tracks.indexOf(a.trackId) - tracks.indexOf(b.trackId)
  );
  const activeClip = sortedClipsAtPlayhead[0] ?? null;
  const backgroundClip = sortedClipsAtPlayhead[1] ?? null;

  const clipTimeOffset = activeClip
    ? getClipTimeOffsetSeconds(activeClip, playheadBasePixels)
    : 0;
  const backgroundClipTimeOffset = backgroundClip
    ? getClipTimeOffsetSeconds(backgroundClip, playheadBasePixels)
    : 0;

  const selectedClip = selectedClipId
    ? timelineClips.find((clip) => clip.id === selectedClipId) ?? null
    : null;
  const selectedVideoClip = selectedClip?.type === 'video' ? selectedClip : null;

  const previewMedia = (() => {
    if (selectedVideoClip && !isPlaying) {
      return getMediaForClip(selectedVideoClip.id) ?? null;
    }
    if (activeClip) return mediaFiles.find((m) => m.id === activeClip.mediaId) ?? null;
    return null;
  })();

  const value: EditorContextType = {
    projectId,
    setProjectId,
    projectResolution,
    setProjectResolution,
    mediaFiles,
    addMediaFiles,
    removeMediaFile,
    timelineClips,
    addClipToTimeline,
    updateClip,
    removeClip,
    splitClip,
    zoomLevel,
    setZoomLevel,
    zoomIn,
    zoomOut,
    zoomToFit,
    pixelsPerSecond,
    undo,
    redo,
    canUndo: historyState.canUndo,
    canRedo: historyState.canRedo,
    copyClip,
    pasteClip,
    canPaste: canPasteState,
    selectedClipId,
    setSelectedClipId,
    currentTime,
    setCurrentTime,
    seekTo,
    registerSeekHandler,
    setPlaybackTimeRef,
    isPlaying,
    setIsPlaying,
    isScrubbing,
    setIsScrubbing,
    getMediaForClip,
    previewMedia,
    activeClip,
    backgroundClip,
    clipTimeOffset,
    backgroundClipTimeOffset,
    timelineEndTime,
    sortedVideoClips,
    loadTimelineData,
    saveProject,
    isSaving,
    hasUnsavedChanges,
    setProjectThumbnail,
    isEyedropperActive,
    setIsEyedropperActive,
    onColorSampled: colorSampledCallback,
    setColorSampledCallback,
    generateCaptions,
    updateMediaCaptions,
    getCaptionsForClip,
    showCaptions,
    setShowCaptions,
    captionStyle,
    setCaptionStyle,
    reindexMedia,
    trackMuted,
    trackLocked,
    trackVisible,
    setTrackMuted,
    setTrackLocked,
    setTrackVisible,
  };

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
