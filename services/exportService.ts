import type { SubtitleStyle, WorkspaceEpisode } from '../core/types';
import { dataUrlToBlob, isOpfsVideoRef, resolveVideoToBlob } from './videoStorageService';
import { fetchMediaWithCorsFallback } from './mediaFetchService';
import { getAiEditFilterCss } from './aiEditService';
import { deliveryFingerprint, hasAllShotVideos } from './deliveryReceipt';
import { collectSegmentAssets, collectSourceAssets, mediaExtension, safeFileName, type DeliveryAsset } from './deliveryAssets';
import { currentCutPlan, getVideoPlan, shotNumber, type DeliveryPlan, type DeliverySegment, type VideoTarget } from './deliveryPlan';
import {
  buildSrtFileName, downloadSrtFile, mapSubtitleCues, serializeSrt, type MappedSubtitleCue,
} from './subtitleService';

export type MasterExportMode = VideoTarget | 'segments-zip';
export type MasterVideoQuality = 'economy' | 'balanced' | 'pro';
export type ExportPhase = 'reading' | 'checking' | 'encoding' | 'packaging' | 'saving' | 'done' | 'review' | 'partial';
export type ProgressReporter = (phase: ExportPhase, progress: number) => void;

export class DeliveryError extends Error {
  constructor(
    public code: 'incomplete' | 'noClips' | 'unreadable' | 'tooShort' | 'encoder' | 'audio' |
      'complex' | 'encoding' | 'format' | 'noAssets' | 'noFiles' | 'consent' | 'stale' | 'save' | 'archive',
    public clip = '',
  ) {
    super(code);
  }
}

const projectTitle = (project: WorkspaceEpisode): string =>
  safeFileName(project.scriptData?.title || project.title, 'episode');

const downloadFile = async (url: string): Promise<Blob> => {
  if (isOpfsVideoRef(url)) return resolveVideoToBlob(url);
  if (url.startsWith('data:') && url.slice(0, 128).includes(';base64,')) return dataUrlToBlob(url);
  const response = await fetchMediaWithCorsFallback(url);
  if (!response.ok) throw new DeliveryError('unreadable');
  return response.blob();
};

export const requestDownload = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } catch {
    throw new DeliveryError('save');
  } finally {
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
};

type ArchiveItem = DeliveryAsset & (
  | { status: 'success'; blob: Blob; path: string }
  | { status: 'failed'; error: 'missing' | 'read' | 'format' }
);

export interface ArchiveReview {
  mode: 'segments-zip' | 'source-assets';
  name: string;
  totalShots: number;
  missingShots: { shotId: string; shotNumber: string }[];
  items: ArchiveItem[];
}

export interface ArchiveResult {
  type: 'archive';
  fileName: string;
  succeeded: number;
  failed: number;
  renamed: string[];
}

type ArchiveAttempt = ArchiveResult | { type: 'review'; batch: ArchiveReview };

const readAsset = async (asset: DeliveryAsset): Promise<ArchiveItem> => {
  if (!asset.url) return { ...asset, status: 'failed', error: 'missing' };
  try {
    const blob = await downloadFile(asset.url);
    const extension = blob.size && await mediaExtension(blob, asset.kind);
    if (!extension) return { ...asset, status: 'failed', error: 'format' };
    return { ...asset, status: 'success', blob, path: `${asset.stem}.${extension}` };
  } catch {
    return { ...asset, status: 'failed', error: 'read' };
  }
};

export const downloadReviewedArchive = async (
  batch: ArchiveReview,
  acceptPartial: boolean,
  onProgress?: ProgressReporter,
): Promise<ArchiveResult> => {
  const successful = batch.items.filter((item) => item.status === 'success');
  const failed = batch.items.length - successful.length;
  if (!successful.length) throw new DeliveryError('noFiles');
  if (failed && !acceptPartial) throw new DeliveryError('consent');

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  for (const item of successful) zip.file(item.path, await item.blob.arrayBuffer());
  // Whitelist manifest fields: signed URLs and inline data must never be copied into it.
  zip.file('manifest.json', JSON.stringify({
    mode: batch.mode, totalShots: batch.totalShots, requested: batch.items.length,
    succeeded: successful.length, failed, missingShots: batch.missingShots,
    files: batch.items.map((item) => ({
      id: item.id, shotId: item.shotId, shotNumber: item.shotNumber, kind: item.kind,
      status: item.status, renamedFrom: item.renamedFrom,
      ...(item.status === 'success' ? { path: item.path, bytes: item.blob.size } : { stem: item.stem, error: item.error }),
    })),
  }, null, 2));
  const blob = await zip.generateAsync({ type: 'blob' }, ({ percent }) => {
    onProgress?.('packaging', 80 + Math.floor(percent * 0.18));
  });
  if (!blob.size) throw new DeliveryError('archive');
  const fileName = `${batch.name}${failed ? '_partial' : ''}.zip`;
  requestDownload(blob, fileName);
  if (failed) onProgress?.('partial', Math.floor(100 * successful.length / batch.items.length));
  else onProgress?.('done', 100);
  return {
    type: 'archive', fileName, succeeded: successful.length, failed,
    renamed: successful.filter((item) => item.renamedFrom).map((item) => item.path),
  };
};

const readArchive = async (
  batch: Omit<ArchiveReview, 'items'>,
  assets: DeliveryAsset[],
  onProgress?: ProgressReporter,
  previous?: ArchiveItem[],
): Promise<ArchiveAttempt> => {
  if (!assets.length) throw new DeliveryError('noAssets');
  const items: ArchiveItem[] = [];
  for (const [index, asset] of assets.entries()) {
    const cached = previous?.[index];
    items.push(cached?.status === 'success' ? cached : await readAsset(asset));
    onProgress?.('reading', Math.floor(items.length / assets.length * 80));
  }
  if (items.some((item) => item.status === 'failed')) {
    onProgress?.('review', Math.floor(100 * items.filter((item) => item.status === 'success').length / items.length));
    return { type: 'review', batch: { ...batch, items } };
  }
  return downloadReviewedArchive({ ...batch, items }, false, onProgress);
};

export const retryArchive = (batch: ArchiveReview, onProgress?: ProgressReporter): Promise<ArchiveAttempt> => {
  const { items, ...info } = batch;
  return readArchive(info, items, onProgress, items);
};

export const downloadSourceAssets = (project: WorkspaceEpisode, onProgress?: ProgressReporter): Promise<ArchiveAttempt> =>
  readArchive({
    mode: 'source-assets', name: `${projectTitle(project)}_source_assets`,
    totalShots: project.shots.length, missingShots: [],
  }, collectSourceAssets(project), onProgress);

const downloadSegments = (project: WorkspaceEpisode, onProgress?: ProgressReporter): Promise<ArchiveAttempt> =>
  readArchive({
    mode: 'segments-zip', name: `${projectTitle(project)}_segments`, totalShots: project.shots.length,
    missingShots: project.shots.flatMap((shot, index) =>
      shot.interval?.videoUrl?.trim() ? [] : [{ shotId: shot.id, shotNumber: shotNumber(index) }]),
  }, collectSegmentAssets(project), onProgress);

const MASTER_QUALITY_PRESETS = {
  economy: { fps: 24, videoBitsPerSecond: 4_000_000 },
  balanced: { fps: 30, videoBitsPerSecond: 8_000_000 },
  pro: { fps: 30, videoBitsPerSecond: 14_000_000 },
};

const masterMimeType = (): string | undefined => {
  if (typeof window === 'undefined' || typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof document.createElement('canvas').captureStream !== 'function') return;
  return ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((mime) => MediaRecorder.isTypeSupported(mime));
};

const audioContextConstructor = () =>
  window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

const clipLabel = (segment: DeliverySegment): string =>
  segment.shotNumber ? `#${segment.shotNumber}` : segment.label || segment.id;

export const videoExportBlocker = (
  project: WorkspaceEpisode, target: VideoTarget, plan = getVideoPlan(project, target),
): DeliveryError | undefined => {
  if (target === 'master-video' && (!hasAllShotVideos(project) || plan.source !== 'script' ||
    plan.segments.length !== project.shots.length || plan.segments.some((s, i) => s.shotId !== project.shots[i].id))) {
    return new DeliveryError('incomplete');
  }
  if (!plan.segments.length) return new DeliveryError('noClips');
  const invalid = plan.segments.find((s) => !s.videoUrl?.trim() || !Number.isFinite(s.sourceEndMs) ||
    !Number.isFinite(s.sourceStartMs) || s.sourceStartMs < 0 || s.sourceEndMs <= s.sourceStartMs);
  if (invalid) return new DeliveryError('unreadable', clipLabel(invalid));
  if (plan.requiresEditor) return new DeliveryError('complex');
  if (!masterMimeType()) return new DeliveryError('encoder');
  if (!audioContextConstructor()) return new DeliveryError('audio');
};

const loadVideoElement = (blob: Blob, label: string): Promise<{ video: HTMLVideoElement; release: () => void }> =>
  new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(blob);
    const release = () => {
      video.pause();
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      video.onloadeddata = null;
      video.onerror = null;
      if (ok && video.videoWidth > 0 && video.videoHeight > 0 && video.duration > 0) resolve({ video, release });
      else {
        release();
        reject(new DeliveryError('unreadable', label));
      }
    };
    const timer = setTimeout(() => finish(false), 20_000);
    video.preload = 'auto';
    video.playsInline = true;
    video.onloadeddata = () => finish(true);
    video.onerror = () => finish(false);
    video.src = url;
  });

export interface PreparedVideo {
  target: VideoTarget;
  fingerprint: string;
  plan: DeliveryPlan;
  blobs: Blob[];
}

export const prepareMasterVideo = async (
  project: WorkspaceEpisode,
  target: VideoTarget = 'master-video',
  onProgress?: ProgressReporter,
): Promise<PreparedVideo> => {
  const plan = getVideoPlan(project, target);
  const blocker = videoExportBlocker(project, target, plan);
  if (blocker) throw blocker;
  const fingerprint = deliveryFingerprint(project);
  const blobs: Blob[] = [];
  for (const segment of plan.segments) {
    const label = clipLabel(segment);
    try {
      const blob = await downloadFile(segment.videoUrl);
      if (!blob.size || !await mediaExtension(blob, 'video')) throw new DeliveryError('unreadable', label);
      const loaded = await loadVideoElement(blob, label);
      const durationMs = loaded.video.duration * 1000;
      loaded.release();
      if (durationMs + 100 < segment.sourceEndMs) throw new DeliveryError('tooShort', label);
      blobs.push(blob);
    } catch (error) {
      if (error instanceof DeliveryError && error.clip) throw error;
      throw new DeliveryError('unreadable', label);
    }
    onProgress?.('checking', Math.floor(blobs.length / plan.segments.length * 99));
  }
  return { target, fingerprint, plan, blobs };
};

const drawSubtitleOnCanvas = (
  ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, text: string, style: SubtitleStyle,
): void => {
  const fontSize = Math.round(canvas.height * (style.fontSize === 'lg' ? 0.062 : style.fontSize === 'sm' ? 0.04 : 0.05));
  if (fontSize <= 0) return;
  ctx.save();
  ctx.font = `600 ${fontSize}px "Inter", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines: string[] = [];
  let current = '';
  for (const char of Array.from(text.replace(/\s+/g, ' ').trim())) {
    const next = current + char;
    if (current && ctx.measureText(next).width > canvas.width * 0.86) {
      lines.push(current);
      current = char;
    } else current = next;
  }
  if (current) lines.push(current);
  const limitedLines = lines.slice(0, 3);
  const lineHeight = Math.round(fontSize * 1.28);
  const baseY = style.position === 'top' ? canvas.height * 0.08 : canvas.height * 0.92 - limitedLines.length * lineHeight;
  limitedLines.forEach((line, index) => {
    const y = baseY + index * lineHeight + lineHeight / 2;
    if (style.outline !== false) {
      ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.12));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(line, canvas.width / 2, y);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, canvas.width / 2, y);
  });
  ctx.restore();
};

const renderSegment = async (
  video: HTMLVideoElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D,
  segment: DeliverySegment, cues: MappedSubtitleCue[], style?: SubtitleStyle,
): Promise<void> => {
  const error = new DeliveryError('unreadable', clipLabel(segment));
  const filter = segment.aiFilter ? getAiEditFilterCss(segment.aiFilter) : segment.filter || 'none';
  video.playbackRate = segment.rate;
  if (segment.sourceStartMs > 0) video.currentTime = segment.sourceStartMs / 1000;
  await video.play();
  return new Promise<void>((resolve, reject) => {
    let raf = 0;
    let drawn = false;
    const finish = (success: boolean) => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      video.onended = null;
      video.onerror = null;
      video.pause();
      if (success && drawn) resolve();
      else reject(error);
    };
    const timer = setTimeout(() => finish(false), segment.endMs - segment.startMs + 15_000);
    const drawFrame = () => {
      const time = video.currentTime * 1000;
      try {
        if (video.readyState >= 2 && !video.seeking) {
          ctx.save();
          ctx.filter = filter;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          ctx.restore();
          drawn = true;
          const outputMs = segment.startMs + (time - segment.sourceStartMs) / segment.rate;
          const cue = cues.find((row) => outputMs >= row.startMs && outputMs < row.endMs);
          if (style && cue) drawSubtitleOnCanvas(ctx, canvas, cue.text, style);
        }
      } catch {
        finish(false);
        return;
      }
      if (time >= segment.sourceEndMs - 20) finish(true);
      else raf = requestAnimationFrame(drawFrame);
    };
    video.onended = () => finish(video.currentTime * 1000 + 100 >= segment.sourceEndMs);
    video.onerror = () => finish(false);
    drawFrame();
  });
};

const stitchVideoBlobsToMaster = async (
  prepared: PreparedVideo, quality: MasterVideoQuality, cues: MappedSubtitleCue[],
  style?: SubtitleStyle, onProgress?: ProgressReporter,
): Promise<Blob> => {
  const mimeType = masterMimeType();
  if (!mimeType) throw new DeliveryError('encoder');
  const AudioCtor = audioContextConstructor();
  if (!AudioCtor) throw new DeliveryError('audio');
  const { fps, videoBitsPerSecond } = MASTER_QUALITY_PRESETS[quality];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new DeliveryError('encoder');
  const chunks: Blob[] = [];
  const { segments } = prepared.plan;
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let audio: AudioContext | undefined;
  let failed = false;
  let stopping = false;
  let stopped: Promise<void> | undefined;
  try {
    audio = new AudioCtor();
    if (audio.state === 'suspended') await audio.resume();
    const destination = audio.createMediaStreamDestination();
    const [audioTrack] = destination.stream.getAudioTracks();
    if (!audioTrack || audio.state !== 'running') throw new DeliveryError('audio');
    for (const [i, segment] of segments.entries()) {
      onProgress?.('encoding', Math.floor(i / segments.length * 95));
      const { video, release } = await loadVideoElement(prepared.blobs[i], clipLabel(segment));
      let source: MediaElementAudioSourceNode | undefined;
      try {
        source = audio.createMediaElementSource(video);
        source.connect(destination);
        if (!recorder) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          stream = canvas.captureStream(fps);
          if (!stream.getVideoTracks().length) throw new DeliveryError('encoder');
          stream.addTrack(audioTrack);
          recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
          recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
          stopped = new Promise<void>((resolve) => {
            recorder!.onerror = () => { failed = true; resolve(); };
            recorder!.onstop = () => { if (!stopping) failed = true; resolve(); };
          });
          recorder.start(1000);
        } else recorder.resume();
        await renderSegment(video, canvas, ctx, segment, cues.filter((cue) => cue.segmentId === segment.id), style);
        if (failed || recorder.state === 'inactive') throw new DeliveryError('encoding');
        if (i + 1 < segments.length) recorder.pause();
      } finally {
        source?.disconnect();
        release();
      }
    }
    if (!recorder) throw new DeliveryError('noClips');
    stopping = true;
    recorder.stop();
    await stopped;
    if (failed || !chunks.length) throw new DeliveryError('encoding');
    return new Blob(chunks, { type: mimeType });
  } catch (error) {
    if (error instanceof DeliveryError) throw error;
    throw new DeliveryError('encoding');
  } finally {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    await audio?.close().catch(() => undefined);
  }
};

export interface MasterExportOptions {
  mode?: MasterExportMode;
  quality?: MasterVideoQuality;
  prepared?: PreparedVideo;
}

export interface VideoResult {
  type: 'video';
  fileName: string;
  receipt?: WorkspaceEpisode['deliveryReceipt'];
}

export async function downloadMasterVideo(
  project: WorkspaceEpisode,
  onProgress?: ProgressReporter,
  options: MasterExportOptions = {},
): Promise<VideoResult | ArchiveAttempt> {
  const mode = options.mode || 'master-video';
  if (mode === 'segments-zip') return downloadSegments(project, onProgress);
  const prepared = options.prepared || await prepareMasterVideo(project, mode, onProgress);
  const blocker = videoExportBlocker(project, mode, prepared.plan);
  if (blocker) throw blocker;
  if (prepared.target !== mode || prepared.fingerprint !== deliveryFingerprint(project) ||
    prepared.blobs.length !== prepared.plan.segments.length) throw new DeliveryError('stale');

  const track = project.subtitleTrack;
  const cues = track?.enabled ? mapSubtitleCues(project, prepared.plan) : [];
  const blob = await stitchVideoBlobsToMaster(
    prepared, options.quality || 'balanced', cues, track?.burnIn ? track.style : undefined, onProgress,
  );
  onProgress?.('saving', 97);
  if (await mediaExtension(blob, 'video') !== 'webm') throw new DeliveryError('format');
  const fileName = `${projectTitle(project)}_${mode === 'master-video' ? 'master' : 'cut'}.webm`;
  const output = await loadVideoElement(blob, fileName);
  output.release();
  requestDownload(blob, fileName);
  if (track?.exportWithMaster && cues.length) {
    try {
      downloadSrtFile(buildSrtFileName(project, mode === 'master-video' ? 'script' : 'cut'), serializeSrt(cues));
    } catch {
      throw new DeliveryError('save');
    }
  }
  onProgress?.('done', 100);
  return {
    type: 'video', fileName,
    receipt: mode === 'master-video' ? { fingerprint: prepared.fingerprint, createdAt: Date.now(), fileName } : undefined,
  };
}

export const estimateTotalDuration = (project: WorkspaceEpisode): number => currentCutPlan(project).durationMs / 1000;
