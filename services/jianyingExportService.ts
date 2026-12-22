import type {
  CutOSMediaFile,
  CutOSTimelineClip,
  CutOSTimelineData,
  WorkspaceEpisode,
} from '../core/types';
import { projectToCutOSTimeline } from '../components/DeliveryCenter/CutOSEditor/projectAdapter';
import {
  dataUrlToBlob,
  isOpfsVideoRef,
  resolveVideoToBlob,
} from './videoStorageService';
import { fetchMediaWithCorsFallback } from './mediaFetchService';
import { transcodeExportBlobToMp4 } from './cutosExportService';
import {
  isMissingMediaSourceError,
  MediaSourceResolutionError,
  normalizeMediaSourceCandidates,
  resolveFirstAvailableMediaSource,
} from './jianyingMediaResolver';

/**
 * Jianying stores all timeline values as integer microseconds.
 * CutOS uses ten pixels per second, so these constants are intentionally kept
 * local to the adapter instead of leaking Jianying's units into the editor.
 */
export const JIANYING_TIMEBASE = 1_000_000;
export const CUTOS_PIXELS_PER_SECOND = 10;
export const JIANYING_API_BASE = '/api/jianying';

export const JIANYING_DRAFT_FILES = [
  'draft_info.json',
  'draft_meta_info.json',
  'draft_settings',
  'key_value.json',
] as const;

export type JianyingMediaKind = 'video' | 'audio';
export type JianyingExportMode = 'direct' | 'zip';
export type JianyingExportPhase =
  | 'collecting'
  | 'resolving-media'
  | 'transcoding-media'
  | 'encoding-media'
  | 'checking-environment'
  | 'creating-draft'
  | 'generating-zip'
  | 'downloading'
  | 'completed';

export type JianyingProgressReporter = (phase: JianyingExportPhase, progress: number) => void;

export interface JianyingDraftExportResult {
  mode: JianyingExportMode;
  draftName: string;
  draftPath?: string;
  rootPath?: string;
  mediaCount: number;
  clipCount: number;
  warnings: string[];
}

export interface JianyingDraftManifestResult {
  draftName: string;
  draftInfo: Record<string, any>;
  draftMetaInfo: Record<string, any>;
  draftSettings: string;
  keyValue: Record<string, unknown>;
  timeline: CutOSTimelineData;
  media: JianyingManifestMedia[];
  warnings: string[];
}

export interface JianyingManifestMedia {
  sourceMediaId: string;
  materialId: string;
  kind: JianyingMediaKind;
  name: string;
  fileName: string;
  relativePath: string;
  mimeType: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface JianyingManifestOptions {
  timeline?: CutOSTimelineData;
  draftName?: string;
  draftId?: string;
  now?: number;
  fps?: number;
  /** Override paths by material id. Useful for server-side imports and tests. */
  mediaPaths?: Record<string, string>;
}

interface ResolvedMedia extends JianyingManifestMedia {
  blob: Blob;
  base64?: string;
}

interface ExportBundle extends JianyingDraftManifestResult {
  resolvedMedia: ResolvedMedia[];
}

interface JianyingCapabilitiesResponse {
  available?: boolean;
  rootPath?: string;
  platform?: string;
  reason?: string;
  recommendedVersion?: string;
}

interface JianyingApiExportResponse {
  success?: boolean;
  draftName?: string;
  draftPath?: string;
  rootPath?: string;
  mediaCount?: number;
  clipCount?: number;
  warnings?: string[];
}

const DEFAULT_FPS = 30;
const DEFAULT_CANVAS = { width: 1920, height: 1080 };
const MAX_SAFE_DURATION_US = Number.MAX_SAFE_INTEGER;
const MIN_MEDIA_DURATION_SECONDS = 0.001;

const MATERIAL_ARRAY_KEYS = [
  'ai_translates',
  'audio_balances',
  'audio_effects',
  'audio_fades',
  'audio_track_indexes',
  'audios',
  'beats',
  'canvases',
  'chromas',
  'color_curves',
  'digital_humans',
  'drafts',
  'effects',
  'flowers',
  'green_screens',
  'handwrites',
  'hsl',
  'images',
  'log_color_wheels',
  'loudnesses',
  'manual_deformations',
  'masks',
  'material_animations',
  'material_colors',
  'multi_language_refs',
  'placeholders',
  'plugin_effects',
  'primary_color_wheels',
  'realtime_denoises',
  'shapes',
  'smart_crops',
  'smart_relights',
  'sound_channel_mappings',
  'speeds',
  'stickers',
  'tail_leaders',
  'text_templates',
  'texts',
  'time_marks',
  'transitions',
  'video_effects',
  'video_trackings',
  'videos',
  'vocal_beautifys',
  'vocal_separations',
] as const;

const nowMs = (): number => Date.now();

const finiteOr = (value: unknown, fallback: number): number => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const roundMicroseconds = (seconds: number): number => {
  if (!Number.isFinite(seconds) || seconds <= 0) return 1_000;
  return clamp(Math.round(seconds * JIANYING_TIMEBASE), 1_000, MAX_SAFE_DURATION_US);
};

const roundTimePointMicroseconds = (seconds: number): number => {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return clamp(Math.round(seconds * JIANYING_TIMEBASE), 0, MAX_SAFE_DURATION_US);
};

const pixelsToSeconds = (pixels: number): number =>
  Math.max(0, finiteOr(pixels, 0)) / CUTOS_PIXELS_PER_SECOND;

const pixelsToMicroseconds = (pixels: number): number => roundMicroseconds(pixelsToSeconds(pixels));

const secondsToMicroseconds = (seconds: number): number => roundMicroseconds(seconds);

const pixelsToTimePointMicroseconds = (pixels: number): number =>
  roundTimePointMicroseconds(pixelsToSeconds(pixels));

const secondsToTimePointMicroseconds = (seconds: number): number =>
  roundTimePointMicroseconds(seconds);

const sanitizeDraftName = (value: unknown, fallback = 'BigBanana_Jianying_Draft'): string => {
  const raw = String(value ?? '').trim();
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/[. ]+$/g, '')
    .replace(/^\.+$/g, '')
    .trim();
  return (cleaned || fallback).slice(0, 96);
};

const sanitizeFilePart = (value: unknown, fallback: string): string => {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
};

const makeGuid = (): string => {
  try {
    const cryptoApi = globalThis.crypto as Crypto & { randomUUID?: () => string } | undefined;
    if (cryptoApi?.randomUUID) return cryptoApi.randomUUID().toUpperCase();
  } catch {
    // Some embedded browsers expose crypto without randomUUID.
  }

  const bytes = new Uint8Array(16);
  try {
    globalThis.crypto?.getRandomValues(bytes);
  } catch {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase();
};

const hashString = (value: string): string => {
  // FNV-1a keeps IDs stable across browser and Node without a dependency.
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const stableId = (prefix: string, value: string, index: number): string =>
  `bb_${prefix}_${String(index + 1).padStart(3, '0')}_${hashString(value)}`;

const getCanvasDimensions = (aspectRatio?: WorkspaceEpisode['aspectRatio']): { width: number; height: number } => {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    default:
      return { ...DEFAULT_CANVAS };
  }
};

const getDraftName = (project: WorkspaceEpisode, requested?: string): string => {
  if (requested) return sanitizeDraftName(requested);
  const title = sanitizeDraftName(project.title, 'Episode');
  const episodeNumber = finiteOr((project as any).episodeNumber, 0);
  return sanitizeDraftName(episodeNumber > 0 ? `${title}_EP${episodeNumber}` : title);
};

const getMimeType = (media: CutOSMediaFile, source: string, kind: JianyingMediaKind): string => {
  const fromMedia = String(media.type || '').split(';')[0].trim().toLowerCase();
  if (fromMedia) return fromMedia;
  const dataMatch = source.match(/^data:([^;,]+)/i);
  if (dataMatch?.[1]) return dataMatch[1].toLowerCase();
  return kind === 'audio' ? 'audio/mpeg' : 'video/mp4';
};

const getExtension = (mimeType: string, source: string, kind: JianyingMediaKind): string => {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.includes('quicktime')) return 'mov';
  if (mime.includes('webm')) return kind === 'audio' ? 'webm' : 'webm';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg')) return kind === 'audio' ? 'ogg' : 'ogv';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('m4a') || mime.includes('mp4')) return kind === 'audio' ? 'm4a' : 'mp4';

  const sourcePath = String(source || '').split('?')[0].split('#')[0];
  const sourceExtension = sourcePath.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (sourceExtension) {
    if (kind === 'video' && ['mp4', 'mov', 'webm', 'ogv', 'avi', 'mkv'].includes(sourceExtension)) {
      return sourceExtension;
    }
    if (kind === 'audio' && ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm'].includes(sourceExtension)) {
      return sourceExtension;
    }
  }
  return kind === 'audio' ? 'mp3' : 'mp4';
};

const getSourceKey = (mediaId: string, kind: JianyingMediaKind): string => `${kind}:${mediaId}`;

const getStoredMediaSourceCandidates = (media?: CutOSMediaFile | null): string[] =>
  normalizeMediaSourceCandidates([
    media?.storageUrl,
    media?.objectUrl,
    media?.storagePath,
  ]);

const findProjectShotForMedia = (
  project: WorkspaceEpisode,
  sourceMediaId: string,
  kind: JianyingMediaKind,
) => project.shots.find((candidate) => (
  kind === 'video'
    ? sourceMediaId === `media-${candidate.id}`
    : sourceMediaId === `media-audio-${candidate.id}`
));

const getProjectMediaSourceCandidates = (
  project: WorkspaceEpisode,
  sourceMediaId: string,
  kind: JianyingMediaKind,
): string[] => {
  const shot = findProjectShotForMedia(project, sourceMediaId, kind);
  if (!shot) return [];

  if (kind === 'audio') {
    return normalizeMediaSourceCandidates([shot.dubbing?.audioUrl]);
  }

  return normalizeMediaSourceCandidates([
    shot.interval?.videoUrl,
    ...(shot.interval?.videoUrlHistory || []),
  ]);
};

const getExportMediaSourceCandidates = (
  project: WorkspaceEpisode,
  media: CutOSMediaFile | undefined,
  sourceMediaId: string,
  kind: JianyingMediaKind,
): string[] => normalizeMediaSourceCandidates([
  ...getStoredMediaSourceCandidates(media),
  ...getProjectMediaSourceCandidates(project, sourceMediaId, kind),
]);

const isHistoricalProjectMediaSource = (
  project: WorkspaceEpisode,
  sourceMediaId: string,
  kind: JianyingMediaKind,
  source: string,
): boolean => {
  if (kind !== 'video') return false;
  const shot = findProjectShotForMedia(project, sourceMediaId, kind);
  return source !== shot?.interval?.videoUrl
    && Boolean(shot?.interval?.videoUrlHistory?.includes(source));
};

const getClipPlaybackRate = (clip: CutOSTimelineClip): number =>
  clamp(finiteOr(clip.playbackRate, 1), 0.05, 16);

const getClipSourceDurationPixels = (clip: CutOSTimelineClip): number => {
  const minimum = MIN_MEDIA_DURATION_SECONDS * CUTOS_PIXELS_PER_SECOND;
  const fallback = Math.max(minimum, finiteOr(clip.duration, minimum));
  return Math.max(minimum, finiteOr(clip.sourceDuration, fallback));
};

const getClipTargetDurationPixels = (clip: CutOSTimelineClip): number => {
  const sourceDuration = getClipSourceDurationPixels(clip);
  const rate = getClipPlaybackRate(clip);
  const fallback = sourceDuration / rate;
  return Math.max(MIN_MEDIA_DURATION_SECONDS * CUTOS_PIXELS_PER_SECOND, finiteOr(clip.duration, fallback));
};

const getClipSourceStartSeconds = (clip: CutOSTimelineClip): number =>
  pixelsToSeconds(Math.max(0, finiteOr(clip.mediaOffset, 0)));

const getClipStartSeconds = (clip: CutOSTimelineClip): number =>
  pixelsToSeconds(Math.max(0, finiteOr(clip.startTime, 0)));

const uniqueWarnings = (...warningLists: string[][]): string[] =>
  Array.from(new Set(
    warningLists
      .flat()
      .map((warning) => String(warning || '').trim())
      .filter(Boolean)
  ));

const normalizeTimelineSourceRanges = (
  timeline: CutOSTimelineData,
): { timeline: CutOSTimelineData; warnings: string[] } => {
  const mediaById = new Map(timeline.media.map((media) => [media.id, media]));
  const warnings: string[] = [];
  const clips = timeline.clips.map((clip) => {
    const media = mediaById.get(clip.mediaId);
    const knownDuration = finiteOr(media?.durationSeconds, 0);
    const requestedStart = getClipSourceStartSeconds(clip);
    const requestedDuration = pixelsToSeconds(getClipSourceDurationPixels(clip));
    let sourceStart = requestedStart;
    let sourceDuration = requestedDuration;

    if (knownDuration >= MIN_MEDIA_DURATION_SECONDS) {
      if (sourceStart >= knownDuration) sourceStart = 0;
      sourceStart = clamp(
        sourceStart,
        0,
        Math.max(0, knownDuration - MIN_MEDIA_DURATION_SECONDS),
      );
      sourceDuration = Math.min(
        requestedDuration,
        Math.max(MIN_MEDIA_DURATION_SECONDS, knownDuration - sourceStart),
      );

      if (
        Math.abs(sourceStart - requestedStart) > 0.0005
        || Math.abs(sourceDuration - requestedDuration) > 0.0005
      ) {
        warnings.push(
          `片段「${clip.label || clip.id}」的源时间范围超出素材「${media?.name || clip.mediaId}」时长，已裁剪至可用范围。`,
        );
      }
    }

    const playbackRate = getClipPlaybackRate(clip);
    return {
      ...clip,
      mediaOffset: sourceStart * CUTOS_PIXELS_PER_SECOND,
      sourceDuration: sourceDuration * CUTOS_PIXELS_PER_SECOND,
      duration: (sourceDuration / playbackRate) * CUTOS_PIXELS_PER_SECOND,
      playbackRate,
    };
  });

  return {
    timeline: { media: timeline.media, clips },
    warnings: uniqueWarnings(warnings),
  };
};

const makeCrop = () => ({
  upper_left_x: 0,
  upper_left_y: 0,
  upper_right_x: 1,
  upper_right_y: 0,
  lower_left_x: 0,
  lower_left_y: 1,
  lower_right_x: 1,
  lower_right_y: 1,
});

const makeVideoAlgorithm = () => ({
  algorithms: [],
  complement_frame_config: null,
  deflicker: null,
  gameplay_configs: [],
  motion_blur_config: null,
  noise_reduction: null,
  path: '',
  quality_enhance: null,
  time_range: null,
});

const makeMaterials = (): Record<string, any[]> => {
  const materials: Record<string, any[]> = {};
  MATERIAL_ARRAY_KEYS.forEach((key) => {
    materials[key] = [];
  });
  return materials;
};

const makeDraftInfoTemplate = ({
  draftId,
  draftName,
  width,
  height,
  fps,
  now,
}: {
  draftId: string;
  draftName: string;
  width: number;
  height: number;
  fps: number;
  now: number;
}): Record<string, any> => ({
  business_info: null,
  canvas_config: { height, ratio: 'original', width },
  color_space: 0,
  complement_frame_config: {
    open_close_key_complement_frame_flag: false,
    quality_enhance: false,
  },
  config: {
    adjust_max_index: 1,
    attachment_info: [],
    combination_max_index: 1,
    export_range: null,
    extract_audio_last_index: 1,
    lyrics_recognition_id: '',
    lyrics_sync: true,
    lyrics_taskinfo: [],
    maintrack_adsorb: true,
    material_save_mode: 0,
    multi_language_current: 'none',
    multi_language_list: [],
    multi_language_main: 'none',
    multi_language_mode: 'none',
    original_sound_last_index: 1,
    record_audio_last_index: 1,
    sticker_max_index: 1,
    subtitle_keywords_config: null,
    subtitle_recognition_id: '',
    subtitle_sync: true,
    subtitle_taskinfo: [],
    system_font_list: [],
    video_mute: false,
    zoom_info_params: null,
  },
  cover: null,
  create_time: now,
  duration: 0,
  extra_info: null,
  fps,
  free_render_index_mode_on: false,
  group_container: null,
  id: draftId,
  keyframe_graph_list: [],
  keyframes: {
    adjusts: [],
    audios: [],
    effects: [],
    filters: [],
    handwrites: [],
    stickers: [],
    texts: [],
    videos: [],
  },
  last_modified_platform: {
    app_id: 3704,
    app_source: 'lv',
    app_version: '5.9.0',
    os: 'windows',
  },
  materials: makeMaterials(),
  mutable_config: null,
  name: draftName,
  new_version: '110.0.0',
  platform: {
    app_id: 3704,
    app_source: 'lv',
    app_version: '5.9.0',
    os: 'windows',
  },
  relationships: [],
  render_index_track_mode_on: true,
  retouch_cover: null,
  source: 'default',
  static_cover_image_path: '',
  time_marks: null,
  tracks: [],
  update_time: now,
  version: 360000,
  video_algorithm: {
    algorithms: [],
    complement_frame_config: null,
    deflicker: null,
    quality_enhance: null,
  },
});

const makeDraftMetaTemplate = (draftId: string, draftName: string): Record<string, any> => ({
  cloud_package_completed_time: '',
  draft_cloud_capcut_purchase_info: '',
  draft_cloud_last_action_download: false,
  draft_cloud_materials: [],
  draft_cloud_purchase_info: '',
  draft_cloud_template_id: '',
  draft_cloud_tutorial_info: '',
  draft_cloud_videocut_purchase_info: '',
  draft_cover: '',
  draft_deeplink_url: '',
  draft_enterprise_info: {
    draft_enterprise_extra: '',
    draft_enterprise_id: '',
    draft_enterprise_name: '',
    enterprise_material: [],
  },
  draft_fold_path: '',
  draft_id: draftId,
  draft_is_ai_packaging_used: false,
  draft_is_ai_shorts: false,
  draft_is_ai_translate: false,
  draft_is_article_video_draft: false,
  draft_is_from_deeplink: 'false',
  draft_is_invisible: false,
  draft_materials: [
    { type: 0, value: [] },
    { type: 1, value: [] },
    { type: 2, value: [] },
    { type: 3, value: [] },
    { type: 6, value: [] },
    { type: 7, value: [] },
    { type: 8, value: [] },
  ],
  draft_materials_copied_info: [],
  draft_name: draftName,
  draft_new_version: '',
  draft_removable_storage_device: '',
  draft_root_path: '',
  draft_segment_extra_info: [],
  draft_type: '',
  tm_draft_cloud_completed: '',
  tm_draft_cloud_modified: 0,
  tm_draft_removed: 0,
  tm_duration: 0,
});

const makeDraftSettings = (now: number): string =>
  `[General]\ndraft_create_time=${now}\ndraft_last_edit_time=${now}\nreal_edit_keys=1\nreal_edit_seconds=0\n`;

const getPlatformName = (): string => {
  if (typeof navigator !== 'undefined') {
    const platform = String(navigator.platform || '').toLowerCase();
    if (platform.includes('mac')) return 'mac';
  }
  return 'windows';
};

const buildVideoMaterial = (media: JianyingManifestMedia, durationUs: number): Record<string, any> => ({
  audio_fade: null,
  category_id: '',
  category_name: 'local',
  check_flag: 63487,
  crop: makeCrop(),
  crop_ratio: 'free',
  crop_scale: 1,
  duration: durationUs,
  height: Math.max(1, Math.round(media.height || DEFAULT_CANVAS.height)),
  id: media.materialId,
  local_material_id: '',
  material_id: media.materialId,
  material_name: media.name,
  media_path: '',
  path: media.relativePath,
  type: 'video',
  video_algorithm: makeVideoAlgorithm(),
  source_platform: 0,
  width: Math.max(1, Math.round(media.width || DEFAULT_CANVAS.width)),
});

const buildAudioMaterial = (media: JianyingManifestMedia, durationUs: number): Record<string, any> => ({
  app_id: 0,
  category_id: '',
  category_name: 'local',
  check_flag: 3,
  copyright_limit_type: 'none',
  duration: durationUs,
  effect_id: '',
  formula_id: '',
  id: media.materialId,
  local_material_id: media.materialId,
  music_id: media.materialId,
  name: media.name,
  path: media.relativePath,
  source_platform: 0,
  type: 'extract_music',
  wave_points: [],
});

const makeKeyframeId = (clipId: string, property: string): string =>
  `bb_kf_${hashString(`${clipId}:${property}`)}`;

const makeAdjustmentKeyframe = (property: string, value: number, clipId: string): Record<string, any> => ({
  id: `bb_kfl_${hashString(`${clipId}:${property}`)}`,
  keyframe_list: [
    {
      curveType: 'Line',
      graphID: '',
      left_control: { x: 0, y: 0 },
      right_control: { x: 0, y: 0 },
      id: makeKeyframeId(clipId, property),
      time_offset: 0,
      values: [value],
    },
  ],
  material_id: '',
  property_type: property,
});

const buildCommonKeyframes = (clip: CutOSTimelineClip): Record<string, any>[] => {
  if (clip.type !== 'video' || !clip.effects) return [];
  const effects = clip.effects;
  const values = new Map<string, number>();

  const brightness = finiteOr(effects.brightness, 100);
  const contrast = finiteOr(effects.contrast, 100);
  const saturation = finiteOr(effects.saturate, 100);
  if (brightness !== 100) values.set('KFTypeBrightness', clamp((brightness - 100) / 100, -1, 1));
  if (contrast !== 100) values.set('KFTypeContrast', clamp((contrast - 100) / 100, -1, 1));
  if (saturation !== 100) values.set('KFTypeSaturation', clamp((saturation - 100) / 100, -1, 1));

  switch (effects.preset) {
    case 'grayscale':
      values.set('KFTypeSaturation', -1);
      break;
    case 'noir':
      values.set('KFTypeSaturation', -1);
      values.set('KFTypeContrast', Math.max(values.get('KFTypeContrast') || 0, 0.5));
      values.set('KFTypeBrightness', Math.min(values.get('KFTypeBrightness') || 0, -0.15));
      break;
    case 'vhs':
      values.set('KFTypeSaturation', Math.max(values.get('KFTypeSaturation') || 0, 0.3));
      values.set('KFTypeContrast', Math.max(values.get('KFTypeContrast') || 0, 0.15));
      break;
    case 'cyberpunk':
      values.set('KFTypeSaturation', Math.max(values.get('KFTypeSaturation') || 0, 0.8));
      values.set('KFTypeContrast', Math.max(values.get('KFTypeContrast') || 0, 0.3));
      values.set('KFTypeBrightness', Math.max(values.get('KFTypeBrightness') || 0, 0.1));
      break;
    default:
      break;
  }

  return Array.from(values.entries()).map(([property, value]) =>
    makeAdjustmentKeyframe(property, value, clip.id)
  );
};

const makeClipTransform = (
  clip: CutOSTimelineClip,
  canvas: { width: number; height: number },
): Record<string, any> => {
  const transform = clip.transform || {
    positionX: 0,
    positionY: 0,
    scale: 100,
    opacity: 100,
  };
  return {
    alpha: clamp(finiteOr(transform.opacity, 100) / 100, 0, 1),
    flip: { horizontal: false, vertical: false },
    rotation: 0,
    scale: {
      x: clamp(finiteOr(transform.scale, 100) / 100, 0.01, 100),
      y: clamp(finiteOr(transform.scale, 100) / 100, 0.01, 100),
    },
    // Jianying uses half-canvas units for transforms. CutOS positions are CSS
    // pixels, so divide by half the corresponding canvas dimension.
    transform: {
      x: clamp(finiteOr(transform.positionX, 0) / (canvas.width / 2), -100, 100),
      y: clamp(finiteOr(transform.positionY, 0) / (canvas.height / 2), -100, 100),
    },
  };
};

const makeSpeedId = (clip: CutOSTimelineClip): string => `bb_speed_${hashString(clip.id)}`;

const buildSegment = (
  clip: CutOSTimelineClip,
  media: JianyingManifestMedia,
  canvas: { width: number; height: number },
  renderIndex: number,
): Record<string, any> => {
  const speed = getClipPlaybackRate(clip);
  const targetStartUs = pixelsToTimePointMicroseconds(Math.max(0, finiteOr(clip.startTime, 0)));
  const targetDurationUs = pixelsToMicroseconds(getClipTargetDurationPixels(clip));
  const sourceStartUs = secondsToTimePointMicroseconds(getClipSourceStartSeconds(clip));
  const sourceDurationUs = secondsToMicroseconds(
    pixelsToSeconds(getClipSourceDurationPixels(clip))
  );
  const speedId = makeSpeedId(clip);

  const common = {
    enable_adjust: true,
    enable_color_correct_adjust: buildCommonKeyframes(clip).length > 0,
    enable_color_curves: true,
    enable_color_match_adjust: false,
    enable_color_wheels: true,
    enable_lut: true,
    enable_smart_color_adjust: false,
    last_nonzero_volume: 1,
    reverse: false,
    track_attribute: 0,
    track_render_index: renderIndex,
    visible: true,
    id: `bb_segment_${hashString(`${clip.type}:${clip.id}`)}`,
    material_id: media.materialId,
    target_timerange: {
      duration: targetDurationUs,
      start: targetStartUs,
    },
    common_keyframes: buildCommonKeyframes(clip),
    keyframe_refs: [],
    source_timerange: {
      duration: sourceDurationUs,
      start: sourceStartUs,
    },
    speed,
    volume: 1,
    extra_material_refs: [speedId],
    is_tone_modify: false,
  };

  if (clip.type === 'audio') {
    return {
      ...common,
      clip: null,
      hdr_settings: null,
    };
  }

  return {
    ...common,
    clip: makeClipTransform(clip, canvas),
    uniform_scale: { on: true, value: 1 },
    hdr_settings: { intensity: 1, mode: 1, nits: 1000 },
  };
};

const trackSortKey = (trackId: string, kind: JianyingMediaKind): [number, number, string] => {
  const match = String(trackId).match(/(\d+)$/);
  const number = match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
  return [kind === 'video' ? 0 : 1, number, String(trackId)];
};

const compareTrackGroups = (
  left: { trackId: string; kind: JianyingMediaKind },
  right: { trackId: string; kind: JianyingMediaKind },
): number => {
  const leftKey = trackSortKey(left.trackId, left.kind);
  const rightKey = trackSortKey(right.trackId, right.kind);
  for (let index = 0; index < leftKey.length; index += 1) {
    if (leftKey[index] < rightKey[index]) return -1;
    if (leftKey[index] > rightKey[index]) return 1;
  }
  return 0;
};

const buildTracks = (
  clips: CutOSTimelineClip[],
  mediaMap: Map<string, JianyingManifestMedia>,
  canvas: { width: number; height: number },
  warnings: string[],
): Record<string, any>[] => {
  const groups = new Map<string, { trackId: string; kind: JianyingMediaKind; clips: CutOSTimelineClip[] }>();
  clips.forEach((clip) => {
    const kind = clip.type;
    const trackId = String(clip.trackId || `${kind === 'video' ? 'V' : 'A'}1`);
    const key = `${kind}:${trackId}`;
    const group = groups.get(key) || { trackId, kind, clips: [] };
    group.clips.push(clip);
    groups.set(key, group);
  });

  const sortedGroups = Array.from(groups.values()).sort(compareTrackGroups);
  const videoGroups = sortedGroups.filter((group) => group.kind === 'video');
  const tracks: Record<string, any>[] = [];

  sortedGroups.forEach((group) => {
    const renderIndex = group.kind === 'video'
      ? Math.max(0, videoGroups.findIndex((candidate) => candidate === group))
      : 0;
    const segments = [...group.clips]
      .sort((left, right) => {
        const startDiff = finiteOr(left.startTime, 0) - finiteOr(right.startTime, 0);
        return startDiff || String(left.id).localeCompare(String(right.id));
      })
      .map((clip) => {
        const media = mediaMap.get(getSourceKey(clip.mediaId, clip.type));
        if (!media) {
          throw new Error(`Timeline clip ${clip.id} references missing ${clip.type} media ${clip.mediaId}.`);
        }
        return buildSegment(clip, media, canvas, renderIndex);
      });

    for (let index = 1; index < segments.length; index += 1) {
      const previous = segments[index - 1].target_timerange;
      const current = segments[index].target_timerange;
      if (current.start < previous.start + previous.duration) {
        warnings.push(`轨道 ${group.trackId} 中存在重叠片段，已原样保留。`);
      }
    }

    tracks.push({
      attribute: 0,
      flag: 0,
      id: stableId('track', `${group.kind}:${group.trackId}`, sortedGroups.indexOf(group)),
      is_default_name: false,
      name: group.trackId,
      segments,
      type: group.kind,
    });
  });

  const firstVideoTrack = sortedGroups.find((group) => group.kind === 'video');
  if (firstVideoTrack) {
    const firstClip = [...firstVideoTrack.clips].sort((a, b) => a.startTime - b.startTime)[0];
    if (firstClip && getClipStartSeconds(firstClip) > 0.001) {
      warnings.push('主视频轨道没有从 0 秒开始，剪映可能会自动吸附到起点。');
    }
  }

  return tracks;
};

const collectManifestMedia = (
  timeline: CutOSTimelineData,
  mediaById: Map<string, CutOSMediaFile>,
  canvas: { width: number; height: number },
  mediaPaths?: Record<string, string>,
): { media: JianyingManifestMedia[]; mediaMap: Map<string, JianyingManifestMedia>; warnings: string[] } => {
  const warnings: string[] = [];
  const media: JianyingManifestMedia[] = [];
  const mediaMap = new Map<string, JianyingManifestMedia>();

  timeline.clips.forEach((clip, index) => {
    const sourceMedia = mediaById.get(clip.mediaId);
    if (!sourceMedia) {
      throw new Error(`找不到时间线片段「${clip.label || clip.id}」引用的素材。`);
    }

    const source = getStoredMediaSourceCandidates(sourceMedia)[0] || '';
    if (!source) {
      throw new Error(`素材「${sourceMedia.name || clip.mediaId}」没有可读取的地址。`);
    }

    const key = getSourceKey(clip.mediaId, clip.type);
    if (mediaMap.has(key)) return;

    const kind = clip.type;
    const mimeType = getMimeType(sourceMedia, source, kind);
    const extension = getExtension(mimeType, source, kind);
    const stem = sanitizeFilePart(sourceMedia.name, `${kind}_${index + 1}`);
    const fileName = `${kind}_${String(media.length + 1).padStart(3, '0')}_${stem}.${extension}`;
    const materialId = stableId(kind, `${clip.mediaId}:${kind}`, media.length);
    const durationSeconds = Math.max(
      0.001,
      finiteOr(sourceMedia.durationSeconds, 0),
      ...timeline.clips
        .filter((candidate) => getSourceKey(candidate.mediaId, candidate.type) === key)
        .map((candidate) => getClipSourceStartSeconds(candidate) + pixelsToSeconds(getClipSourceDurationPixels(candidate))),
    );
    const relativePath = mediaPaths?.[materialId] || `media/${fileName}`;
    const descriptor: JianyingManifestMedia = {
      sourceMediaId: clip.mediaId,
      materialId,
      kind,
      name: sourceMedia.name || `${kind} ${index + 1}`,
      fileName,
      relativePath,
      mimeType,
      durationSeconds,
      width: kind === 'video' ? canvas.width : 0,
      height: kind === 'video' ? canvas.height : 0,
    };
    media.push(descriptor);
    mediaMap.set(key, descriptor);

    if (sourceMedia.captions?.length) {
      warnings.push(`素材「${descriptor.name}」的字幕未自动创建为剪映文字轨道，请在剪映中检查字幕。`);
    }
    if (kind === 'video' && sourceMedia.type.toLowerCase().includes('webm')) {
      warnings.push(`素材「${descriptor.name}」为 WebM，剪映 5.9 对该格式的兼容性取决于系统解码器。`);
    }
  });

  return { media, mediaMap, warnings };
};

const buildManifestFromTimeline = (
  project: WorkspaceEpisode,
  timeline: CutOSTimelineData,
  mediaDescriptors: JianyingManifestMedia[],
  mediaMap: Map<string, JianyingManifestMedia>,
  warnings: string[],
  options: JianyingManifestOptions,
): JianyingDraftManifestResult => {
  const canvas = getCanvasDimensions(project.aspectRatio);
  const draftName = getDraftName(project, options.draftName);
  const draftId = options.draftId || makeGuid();
  const now = finiteOr(options.now, nowMs());
  const fps = clamp(Math.round(finiteOr(options.fps, DEFAULT_FPS)), 1, 120);
  const draftInfo = makeDraftInfoTemplate({
    draftId,
    draftName,
    width: canvas.width,
    height: canvas.height,
    fps,
    now,
  });
  const durationUs = timeline.clips.reduce((maxEnd, clip) => {
    const end = secondsToTimePointMicroseconds(getClipStartSeconds(clip))
      + pixelsToMicroseconds(getClipTargetDurationPixels(clip));
    return Math.max(maxEnd, end);
  }, 0);

  draftInfo.duration = durationUs;
  draftInfo.name = draftName;
  draftInfo.platform.os = getPlatformName();
  draftInfo.last_modified_platform.os = getPlatformName();

  mediaDescriptors.forEach((descriptor) => {
    const duration = secondsToMicroseconds(descriptor.durationSeconds);
    if (descriptor.kind === 'video') {
      draftInfo.materials.videos.push(buildVideoMaterial(descriptor, duration));
    } else {
      draftInfo.materials.audios.push(buildAudioMaterial(descriptor, duration));
    }
    draftInfo.materials.speeds.push({
      curve_speed: null,
      id: `bb_speed_material_${hashString(descriptor.materialId)}`,
      mode: 0,
      speed: 1,
      type: 'speed',
    });
  });

  const tracks = buildTracks(timeline.clips, mediaMap, canvas, warnings);
  // Replace the per-material placeholder speeds with the exact speed entries
  // used by each segment. Duplicates are harmless but keeping this list tight
  // makes the generated draft easier to inspect and edit.
  const speedIds = new Map<string, number>();
  timeline.clips.forEach((clip) => {
    const id = makeSpeedId(clip);
    if (speedIds.has(id)) return;
    speedIds.set(id, finiteOr(clip.playbackRate, 1));
  });
  draftInfo.materials.speeds = Array.from(speedIds.entries()).map(([id, speed]) => ({
    curve_speed: null,
    id,
    mode: 0,
    speed: clamp(speed, 0.05, 16),
    type: 'speed',
  }));
  draftInfo.tracks = tracks;

  const draftMetaInfo = makeDraftMetaTemplate(draftId, draftName);
  draftMetaInfo.tm_duration = durationUs;
  draftMetaInfo.draft_materials[0].value = draftInfo.materials.videos.map((item: any) => item.id);
  draftMetaInfo.draft_materials[1].value = draftInfo.materials.audios.map((item: any) => item.id);

  return {
    draftName,
    draftInfo,
    draftMetaInfo,
    draftSettings: makeDraftSettings(now),
    keyValue: {},
    timeline,
    media: mediaDescriptors,
    warnings,
  };
};

/**
 * Build a Jianying-compatible manifest without fetching any media. This is
 * exported for diagnostics, tests, and integrations that already have local
 * file paths available.
 */
export function buildJianyingDraftManifest(
  project: WorkspaceEpisode,
  options: JianyingManifestOptions = {},
): JianyingDraftManifestResult {
  const timeline = options.timeline || projectToCutOSTimeline(project);
  const usableClips = timeline.clips.filter((clip) =>
    finiteOr(clip.duration, 0) > 0 && String(clip.mediaId || '').trim()
  );
  if (usableClips.length === 0) {
    throw new Error('没有可导出的时间线片段，请先生成视频或打开 AI 剪辑保存时间线。');
  }

  const sourceTimeline: CutOSTimelineData = {
    media: timeline.media,
    clips: usableClips,
  };
  const normalized = normalizeTimelineSourceRanges(sourceTimeline);
  const normalizedTimeline = normalized.timeline;
  const mediaById = new Map(normalizedTimeline.media.map((media) => [media.id, media]));
  const canvas = getCanvasDimensions(project.aspectRatio);
  const collected = collectManifestMedia(normalizedTimeline, mediaById, canvas, options.mediaPaths);
  return buildManifestFromTimeline(
    project,
    normalizedTimeline,
    collected.media,
    collected.mediaMap,
    uniqueWarnings(normalized.warnings, collected.warnings),
    options,
  );
}

/** Alias kept intentionally descriptive for callers that only need JSON. */
export const createJianyingDraftInfo = (
  project: WorkspaceEpisode,
  options: JianyingManifestOptions = {},
): Record<string, any> => buildJianyingDraftManifest(project, options).draftInfo;

const resolveMediaBlob = async (source: string, kind: JianyingMediaKind): Promise<Blob> => {
  if (source.startsWith('data:')) return dataUrlToBlob(source);
  if (isOpfsVideoRef(source)) return resolveVideoToBlob(source);

  const response = kind === 'video'
    ? await resolveVideoToBlob(source)
    : await (async () => {
      const fetched = await fetchMediaWithCorsFallback(source);
      if (!fetched.ok) throw new Error(`读取音频素材失败（HTTP ${fetched.status}）。`);
      return fetched.blob();
    })();
  return response;
};

const getResolutionErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error || '未知错误');

const makeUnavailableMediaError = (
  mediaName: string,
  error: MediaSourceResolutionError,
): Error => {
  const hasMissingLocalFile = error.failures.some((failure) =>
    isMissingMediaSourceError(failure.error)
  );
  if (hasMissingLocalFile) {
    return new Error(
      `无法读取素材「${mediaName}」：保存的本地素材文件已不存在，且没有可用的备用地址。请重新生成、重新导入，或在 AI 剪辑中替换该素材后再导出剪映草稿。`,
      { cause: error },
    );
  }

  const lastFailure = error.failures.at(-1);
  const detail = lastFailure ? getResolutionErrorMessage(lastFailure.error) : '地址为空';
  return new Error(
    `无法读取素材「${mediaName}」：所有已保存地址均不可用（${detail}）。请重新生成、重新导入，或在 AI 剪辑中替换该素材后再导出剪映草稿。`,
    { cause: error },
  );
};

const inferBlobMimeType = (blob: Blob, fallback: string): string => {
  const type = String(blob.type || '').split(';')[0].trim().toLowerCase();
  return type || fallback;
};

const probeVideoDimensions = async (
  blob: Blob,
  fallback: { width: number; height: number },
): Promise<{ width: number; height: number }> => {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return fallback;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    let settled = false;
    const finish = (dimensions: { width: number; height: number }) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(dimensions);
    };
    const timeout = globalThis.setTimeout(() => finish(fallback), 4_000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      globalThis.clearTimeout(timeout);
      finish({
        width: Math.max(1, video.videoWidth || fallback.width),
        height: Math.max(1, video.videoHeight || fallback.height),
      });
    };
    video.onerror = () => {
      globalThis.clearTimeout(timeout);
      finish(fallback);
    };
    video.src = objectUrl;
  });
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, Math.min(index + chunkSize, bytes.length)));
  }
  if (typeof btoa === 'function') return btoa(binary);

  // Node 20 exposes Buffer globally in most test runners, but keep the
  // reference indirect so Vite does not polyfill Buffer into the browser.
  const nodeBuffer = (globalThis as any).Buffer;
  if (nodeBuffer) return nodeBuffer.from(bytes).toString('base64');
  throw new Error('当前环境不支持 Base64 编码。');
};

const blobToBase64 = async (blob: Blob): Promise<string> =>
  bytesToBase64(new Uint8Array(await blob.arrayBuffer()));

const buildExportBundle = async (
  project: WorkspaceEpisode,
  onProgress?: JianyingProgressReporter,
  options: JianyingManifestOptions = {},
): Promise<ExportBundle> => {
  onProgress?.('collecting', 2);
  const manifest = buildJianyingDraftManifest(project, options);
  const mediaById = new Map(manifest.timeline.media.map((media) => [media.id, media]));
  const canvas = getCanvasDimensions(project.aspectRatio);
  const resolvedMedia: ResolvedMedia[] = [];
  const resolutionWarnings: string[] = [];

  for (let index = 0; index < manifest.media.length; index += 1) {
    const descriptor = manifest.media[index];
    const sourceMedia = mediaById.get(descriptor.sourceMediaId);
    const sources = getExportMediaSourceCandidates(
      project,
      sourceMedia,
      descriptor.sourceMediaId,
      descriptor.kind,
    );
    if (sources.length === 0) throw new Error(`无法读取素材「${descriptor.name}」：地址为空。`);

    onProgress?.('resolving-media', 5 + ((index / Math.max(1, manifest.media.length)) * 48));
    let resolvedSource: string;
    let blob: Blob;
    try {
      const resolved = await resolveFirstAvailableMediaSource(sources, async (source) => {
        const candidateBlob = await resolveMediaBlob(source, descriptor.kind);
        if (!candidateBlob || candidateBlob.size <= 0) {
          throw new Error('素材文件为空。');
        }
        return candidateBlob;
      });
      blob = resolved.value;
      resolvedSource = resolved.source;
      if (resolved.failures.length > 0) {
        const usedHistoricalVersion = isHistoricalProjectMediaSource(
          project,
          descriptor.sourceMediaId,
          descriptor.kind,
          resolved.source,
        );
        resolutionWarnings.push(usedHistoricalVersion
          ? `素材「${descriptor.name}」的当前文件失效，已使用可读取的历史版本，请在剪映中确认画面。`
          : `素材「${descriptor.name}」的首选地址失效，已自动切换到备用地址。`);
      }
    } catch (error) {
      if (error instanceof MediaSourceResolutionError) {
        throw makeUnavailableMediaError(descriptor.name, error);
      }
      throw error;
    }

    let mimeType = inferBlobMimeType(blob, descriptor.mimeType);
    if (descriptor.kind === 'video' && mimeType.includes('webm')) {
      onProgress?.('transcoding-media', 5 + ((index / Math.max(1, manifest.media.length)) * 48));
      try {
        blob = await transcodeExportBlobToMp4(blob);
        mimeType = 'video/mp4';
      } catch (error) {
        resolutionWarnings.push(
          `素材「${descriptor.name}」为 WebM，自动转为 MP4 失败；将保留原格式：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    const extension = getExtension(mimeType, resolvedSource, descriptor.kind);
    const fileName = `${descriptor.kind}_${String(index + 1).padStart(3, '0')}_${sanitizeFilePart(descriptor.name, descriptor.kind)}.${extension}`;
    const updatedDescriptor: JianyingManifestMedia = {
      ...descriptor,
      fileName,
      relativePath: `media/${fileName}`,
      mimeType,
      ...(descriptor.kind === 'video'
        ? await probeVideoDimensions(blob, { width: canvas.width, height: canvas.height })
        : {}),
    };
    resolvedMedia.push({ ...updatedDescriptor, blob });
  }

  const resolvedMediaMap = new Map(
    resolvedMedia.map((media) => [getSourceKey(media.sourceMediaId, media.kind), media])
  );
  const finalManifest = buildManifestFromTimeline(
    project,
    manifest.timeline,
    resolvedMedia,
    resolvedMediaMap,
    uniqueWarnings(manifest.warnings, resolutionWarnings),
    options,
  );

  // `buildManifestFromTimeline` receives resolved descriptors, so material
  // paths and dimensions now reflect the actual downloaded files.
  return { ...finalManifest, resolvedMedia };
};

const fetchJsonWithTimeout = async (
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timeout);
  }
};

const encodeApiMedia = async (
  media: ResolvedMedia[],
  onProgress?: JianyingProgressReporter,
): Promise<Array<Record<string, unknown>>> => {
  const encoded: Array<Record<string, unknown>> = [];
  for (let index = 0; index < media.length; index += 1) {
    const item = media[index];
    onProgress?.('encoding-media', 55 + ((index / Math.max(1, media.length)) * 20));
    encoded.push({
      materialId: item.materialId,
      kind: item.kind,
      fileName: item.fileName,
      relativePath: item.relativePath,
      mimeType: item.mimeType,
      data: await blobToBase64(item.blob),
    });
  }
  return encoded;
};

const tryDirectExport = async (
  bundle: ExportBundle,
  onProgress?: JianyingProgressReporter,
  apiBase = JIANYING_API_BASE,
): Promise<JianyingDraftExportResult | null> => {
  onProgress?.('checking-environment', 78);
  let capabilityResponse: Response;
  try {
    capabilityResponse = await fetchJsonWithTimeout(`${apiBase}/capabilities`, { method: 'GET' }, 5_000);
  } catch {
    return null;
  }
  if (!capabilityResponse.ok) return null;

  let capabilities: JianyingCapabilitiesResponse;
  try {
    capabilities = await capabilityResponse.json();
  } catch {
    return null;
  }
  if (!capabilities.available) return null;

  const media = await encodeApiMedia(bundle.resolvedMedia, onProgress);
  onProgress?.('creating-draft', 80);
  const response = await fetch(`${apiBase}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      draftName: bundle.draftName,
      draftInfo: bundle.draftInfo,
      draftMetaInfo: bundle.draftMetaInfo,
      draftSettings: bundle.draftSettings,
      keyValue: bundle.keyValue,
      draftInfoWarnings: bundle.warnings,
      media,
    }),
  });

  if (!response.ok) {
    let detail = `剪映草稿服务返回 HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (body?.error) detail = String(body.error);
    } catch {
      // Keep the HTTP status when the server did not return JSON.
    }
    throw new Error(detail);
  }

  const result = (await response.json()) as JianyingApiExportResponse;
  if (result.success === false) throw new Error('剪映草稿创建失败。');
  return {
    mode: 'direct',
    draftName: result.draftName || bundle.draftName,
    draftPath: result.draftPath,
    rootPath: result.rootPath || capabilities.rootPath,
    mediaCount: result.mediaCount ?? bundle.resolvedMedia.length,
    clipCount: result.clipCount ?? bundle.timeline.clips.length,
    warnings: uniqueWarnings(bundle.warnings, result.warnings || []),
  };
};

const downloadBlob = (blob: Blob, fileName: string): void => {
  if (typeof document === 'undefined') throw new Error('当前环境不支持文件下载。');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 2_000);
};

const buildZipReadme = (bundle: ExportBundle): string => [
  'BigBanana AI Director - Jianying draft export',
  '',
  `Draft: ${bundle.draftName}`,
  `Clips: ${bundle.timeline.clips.length}`,
  `Media: ${bundle.resolvedMedia.length}`,
  '',
  'Recommended: Windows + Jianying Pro 5.9 or earlier.',
  'This archive contains a complete draft folder. Extract the archive, then',
  'copy the extracted draft folder into JianyingPro/User Data/Projects/',
  'com.lveditor.draft. Restart Jianying to refresh the draft list.',
  '',
  'The browser cannot know your local Jianying folder, so the ZIP manifest',
  'uses paths relative to the extracted draft folder. The local export API',
  'writes absolute paths automatically and is preferred when available.',
  '',
  bundle.warnings.length ? `Warnings:\n- ${bundle.warnings.join('\n- ')}` : 'Warnings: none',
].join('\n');

const getSafeArchiveMediaPath = (media: ResolvedMedia): string => {
  const candidate = String(media.relativePath || '').replace(/\\/g, '/');
  const parts = candidate.split('/');
  const isSafe = candidate.startsWith('media/')
    && !candidate.startsWith('/')
    && !/^[a-z]:/i.test(candidate)
    && parts.every((part) => part && part !== '.' && part !== '..' && !part.includes(':'));
  if (!isSafe) {
    throw new Error(`素材「${media.name}」的归档路径无效。`);
  }
  return candidate;
};

const generateAndDownloadZip = async (
  bundle: ExportBundle,
  onProgress?: JianyingProgressReporter,
): Promise<JianyingDraftExportResult> => {
  onProgress?.('generating-zip', 80);
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const root = `${bundle.draftName}/`;
  zip.file(`${root}draft_info.json`, JSON.stringify(bundle.draftInfo, null, 2));
  zip.file(`${root}draft_meta_info.json`, JSON.stringify(bundle.draftMetaInfo, null, 2));
  zip.file(`${root}draft_settings`, bundle.draftSettings);
  zip.file(`${root}key_value.json`, JSON.stringify(bundle.keyValue, null, 2));
  zip.file(`${root}README.txt`, buildZipReadme(bundle));

  bundle.resolvedMedia.forEach((media, index) => {
    onProgress?.('generating-zip', 82 + ((index / Math.max(1, bundle.resolvedMedia.length)) * 10));
    zip.file(`${root}${getSafeArchiveMediaPath(media)}`, media.blob);
  });

  const zipBlob = await zip.generateAsync(
    { type: 'blob', compression: 'STORE' },
    (metadata) => onProgress?.('generating-zip', 92 + (metadata.percent / 8)),
  );
  onProgress?.('downloading', 99);
  downloadBlob(zipBlob, `${bundle.draftName}.jianying.zip`);
  onProgress?.('completed', 100);
  return {
    mode: 'zip',
    draftName: bundle.draftName,
    mediaCount: bundle.resolvedMedia.length,
    clipCount: bundle.timeline.clips.length,
    warnings: bundle.warnings,
  };
};

/**
 * Export the current CutOS timeline as a Jianying draft. The local API is
 * attempted first; when the browser is served statically or the API cannot
 * reach a Jianying folder, a self-contained ZIP is downloaded automatically.
 */
export async function exportJianyingDraft(
  project: WorkspaceEpisode,
  onProgress?: JianyingProgressReporter,
  options: JianyingManifestOptions & { preferDirect?: boolean; apiBase?: string } = {},
): Promise<JianyingDraftExportResult> {
  const bundle = await buildExportBundle(project, onProgress, options);
  if (options.preferDirect !== false) {
    try {
      const direct = await tryDirectExport(bundle, onProgress, options.apiBase || JIANYING_API_BASE);
      if (direct) {
        onProgress?.('completed', 100);
        return direct;
      }
    } catch (error) {
      // A server that exists but cannot write the draft should not prevent a
      // portable export. The warning is carried into the success result.
      bundle.warnings.push(`本机剪映目录写入失败，已改为 ZIP：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return generateAndDownloadZip(bundle, onProgress);
}

/** Build a ZIP directly for callers that explicitly want a portable package. */
export async function downloadJianyingDraftZip(
  project: WorkspaceEpisode,
  onProgress?: JianyingProgressReporter,
  options: JianyingManifestOptions = {},
): Promise<JianyingDraftExportResult> {
  const bundle = await buildExportBundle(project, onProgress, options);
  return generateAndDownloadZip(bundle, onProgress);
}

/** Exposed for diagnostics and unit tests; no file or network side effects. */
export const validateJianyingDraftManifest = (manifest: JianyingDraftManifestResult): string[] => {
  const errors: string[] = [];
  const info = manifest.draftInfo;
  if (!info || typeof info !== 'object') errors.push('draft_info.json is not an object.');
  if (!info?.canvas_config?.width || !info?.canvas_config?.height) errors.push('canvas_config is incomplete.');
  if (!Array.isArray(info?.tracks)) errors.push('tracks must be an array.');
  const materials = [
    ...(info?.materials?.videos || []),
    ...(info?.materials?.audios || []),
  ];
  const materialIds = new Set<string>(materials.map((item: any) => String(item.id)));
  const materialDurations = new Map<string, number>(
    materials.map((item: any) => [String(item.id), Number(item.duration)]),
  );
  if (materialIds.size !== materials.length) errors.push('Material ids must be unique.');
  const isValidRange = (range: any): boolean => Boolean(
    range
    && Number.isSafeInteger(Number(range.start))
    && Number.isSafeInteger(Number(range.duration))
    && Number(range.start) >= 0
    && Number(range.duration) > 0
  );
  (info?.tracks || []).forEach((track: any) => {
    if (!['video', 'audio'].includes(track.type)) errors.push(`Unsupported track type: ${track.type}`);
    (track.segments || []).forEach((segment: any) => {
      if (!materialIds.has(String(segment.material_id))) {
        errors.push(`Missing material reference: ${segment.material_id}`);
      }
      const target = segment.target_timerange;
      const source = segment.source_timerange;
      if (!isValidRange(target)) errors.push(`Invalid target timerange in ${segment.id}.`);
      if (!isValidRange(source)) {
        errors.push(`Invalid source timerange in ${segment.id}.`);
      } else {
        const materialDuration = materialDurations.get(String(segment.material_id));
        if (
          Number.isFinite(materialDuration)
          && Number(materialDuration) > 0
          && Number(source.start) + Number(source.duration) > Number(materialDuration) + 1_000
        ) {
          errors.push(`Source timerange exceeds material duration in ${segment.id}.`);
        }
      }
    });
  });
  return errors;
};
