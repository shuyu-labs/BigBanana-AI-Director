/**
 * 字幕轨服务：本地切分、时间轴计算、SRT 解析与序列化
 */

import { SubtitleCue, SubtitleStyle, SubtitleTrack, WorkspaceEpisode } from '../core/types';
import type { DeliveryPlan } from './deliveryPlan';

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontSize: 'md',
  position: 'bottom',
  outline: true,
};

export const MAX_CHARS_PER_LINE = 18;
export const MAX_CHARS_PER_CUE = 36;
export const MIN_CUE_DURATION_MS = 800;

const CJK_REGEX = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

export const createCueId = (): string =>
  `cue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const isCjkText = (text: string): boolean => CJK_REGEX.test(text);

/** 超长片段硬切：中文按字符切，拉丁文本尽量在空格处断行 */
const hardWrap = (text: string, maxChars: number): string[] => {
  const pieces: string[] = [];
  let rest = text.trim();
  while (rest.length > maxChars) {
    let cut = maxChars;
    if (!isCjkText(rest)) {
      const spaceIndex = rest.lastIndexOf(' ', maxChars);
      if (spaceIndex > Math.floor(maxChars * 0.5)) cut = spaceIndex;
    }
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces.filter(Boolean);
};

/** 按句末标点切句：支持中文句号与英文句号（点号后需空白，避免切开小数/版本号） */
const splitSentences = (text: string): string[] => {
  const parts = text
    .split(/(?<=[。！？!?；;…])\s*|(?<=\.)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : [text];
};

/** 把一段台词切分为适合字幕展示的片段 */
export const splitTextForSubtitles = (text: string): string[] => {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const sentences = splitSentences(normalized);

  const cues: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= MAX_CHARS_PER_CUE) {
      cues.push(sentence);
      continue;
    }

    const clauses = sentence
      .match(/[^，,、：:]+[，,、：:]*/g)
      ?.map((part) => part.trim())
      .filter(Boolean) || [sentence];

    let buffer = '';
    for (const clause of clauses) {
      if ((buffer + clause).length <= MAX_CHARS_PER_CUE) {
        buffer += clause;
        continue;
      }
      if (buffer.trim()) cues.push(buffer.trim());
      buffer = '';
      if (clause.length > MAX_CHARS_PER_CUE) {
        cues.push(...hardWrap(clause, MAX_CHARS_PER_CUE));
      } else {
        buffer = clause;
      }
    }
    if (buffer.trim()) cues.push(buffer.trim());
  }

  return cues.filter(Boolean);
};

export const getShotSubtitleText = (shot: WorkspaceEpisode['shots'][number]): string => {
  return shot.dubbing?.text?.trim() || shot.dialogue?.trim() || shot.dialoguePlan?.text?.trim() || shot.actionSummary?.trim() || '';
};

export const getShotDurationMs = (
  shot: WorkspaceEpisode['shots'][number],
  audioDurationMs?: number
): { durationMs: number; fromAudio: boolean } => {
  if (typeof audioDurationMs === 'number' && Number.isFinite(audioDurationMs) && audioDurationMs > 0) {
    return { durationMs: Math.round(audioDurationMs), fromAudio: true };
  }
  const intervalSeconds = Number(shot.interval?.duration);
  const durationMs = Number.isFinite(intervalSeconds) && intervalSeconds > 0
    ? Math.round(intervalSeconds * 1000)
    : 10_000;
  return { durationMs, fromAudio: false };
};

/** 读取音频 data url 的实际时长（毫秒），失败返回 null */
export const measureAudioDurationMs = (audioUrl?: string): Promise<number | null> => {
  if (!audioUrl || typeof Audio === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const audio = new Audio();
      audio.preload = 'metadata';
      const timer = window.setTimeout(() => finish(null), 6000);
      audio.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const duration = audio.duration;
        finish(Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : null);
      };
      audio.onerror = () => {
        window.clearTimeout(timer);
        finish(null);
      };
      audio.src = audioUrl;
    } catch {
      finish(null);
    }
  });
};

/** 批量测量一集内所有配音音频的时长 */
export const measureEpisodeDubbingDurations = async (
  episode: WorkspaceEpisode
): Promise<Record<string, number>> => {
  const entries = await Promise.all(
    (episode.shots || []).map(async (shot) => {
      const duration = await measureAudioDurationMs(shot.dubbing?.audioUrl);
      return [shot.id, duration] as const;
    })
  );
  const durations: Record<string, number> = {};
  entries.forEach(([shotId, duration]) => {
    if (typeof duration === 'number' && duration > 0) durations[shotId] = duration;
  });
  return durations;
};

/** 基于镜头顺序与台词生成字幕 cue */
export const buildSubtitleCues = (
  episode: WorkspaceEpisode,
  audioDurationsMs: Record<string, number> = {}
): SubtitleCue[] => {
  const cues: SubtitleCue[] = [];
  let timelineMs = 0;

  for (const shot of episode.shots || []) {
    const { durationMs, fromAudio } = getShotDurationMs(shot, audioDurationsMs[shot.id]);
    const shotStart = timelineMs;
    const shotEnd = shotStart + durationMs;
    timelineMs = shotEnd;

    const rawText = getShotSubtitleText(shot);
    if (!rawText) continue;

    const pieces = splitTextForSubtitles(rawText);
    if (!pieces.length) continue;

    const weights = pieces.map((piece) => Math.max(1, piece.length));
    const totalWeight = weights.reduce((sum, value) => sum + value, 0);
    const pushCue = (piece: string, start: number, end: number) => {
      cues.push({
        id: createCueId(),
        shotId: shot.id,
        startMs: start,
        endMs: end,
        text: piece,
        speakerName: shot.dialoguePlan?.speakerName,
        speakerCharacterId: shot.speakerCharacterId || shot.dialoguePlan?.speakerCharacterId,
        timingSource: fromAudio ? 'dubbing' : 'estimated',
      });
    };

    const pieceCount = pieces.length;
    if (durationMs >= pieceCount * MIN_CUE_DURATION_MS) {
      // 时长充足：每条保底 MIN_CUE_DURATION_MS，剩余时长按字数权重分配
      const extra = durationMs - pieceCount * MIN_CUE_DURATION_MS;
      let remainingExtra = extra;
      let cursor = shotStart;
      for (let index = 0; index < pieceCount; index += 1) {
        const isLast = index === pieceCount - 1;
        const share = isLast ? remainingExtra : Math.round((extra * weights[index]) / totalWeight);
        remainingExtra -= share;
        const end = isLast ? shotEnd : Math.min(shotEnd, cursor + MIN_CUE_DURATION_MS + share);
        if (end <= cursor) continue;
        pushCue(pieces[index], cursor, end);
        cursor = end;
      }
    } else {
      // 时长不足：按字数权重比例压缩，保留全部片段（不因最短时长丢句）
      let accumulated = 0;
      let cursor = shotStart;
      for (let index = 0; index < pieceCount; index += 1) {
        accumulated += weights[index];
        const isLast = index === pieceCount - 1;
        let end = isLast ? shotEnd : Math.round(shotStart + (durationMs * accumulated) / totalWeight);
        if (end <= cursor) end = Math.min(shotEnd, cursor + 1);
        if (end <= cursor) continue;
        pushCue(pieces[index], cursor, end);
        cursor = end;
      }
    }
  }

  return cues;
};

export const buildSubtitleTrack = (
  episode: WorkspaceEpisode,
  audioDurationsMs: Record<string, number> = {},
  previous?: SubtitleTrack
): SubtitleTrack => ({
  enabled: true,
  source: 'dubbing',
  cues: buildSubtitleCues(episode, audioDurationsMs),
  style: previous?.style || { ...DEFAULT_SUBTITLE_STYLE },
  exportWithMaster: previous?.exportWithMaster ?? false,
  burnIn: previous?.burnIn ?? false,
  autoSync: previous?.autoSync ?? false,
  updatedAt: Date.now(),
});

/** 配音完成或文本更新后，若开启自动同步则把对应镜头标记为待更新 */
export const markSubtitleStaleForShot = (
  episode: WorkspaceEpisode,
  shotId: string
): WorkspaceEpisode | null => {
  const track = episode.subtitleTrack;
  if (!track || !track.autoSync || !track.cues?.length) return null;
  if (track.staleShotIds?.includes(shotId)) return null;
  const hasShotCue = track.cues.some((cue) => cue.shotId === shotId);
  if (!hasShotCue) return null;
  return {
    ...episode,
    subtitleTrack: {
      ...track,
      staleShotIds: [...(track.staleShotIds || []), shotId],
      updatedAt: Date.now(),
    },
  };
};

/** Use the same effective text and recording for stale detection as for caption generation. */
export const updateShotWithSubtitleSync = (
  episode: WorkspaceEpisode,
  shotId: string,
  transform: (shot: WorkspaceEpisode['shots'][number]) => WorkspaceEpisode['shots'][number],
): WorkspaceEpisode => {
  const index = episode.shots.findIndex(shot => shot.id === shotId);
  if (index < 0) return episode;
  const previous = episode.shots[index];
  const shot = transform(previous);
  if (shot === previous) return episode;
  const shots = episode.shots.slice();
  shots[index] = shot;
  const next = { ...episode, shots };
  if (getShotSubtitleText(previous) !== getShotSubtitleText(shot) ||
      previous.dubbing?.audioUrl !== shot.dubbing?.audioUrl ||
      (shot.dubbing?.status === 'completed' && previous.dubbing?.status !== 'completed')) {
    return markSubtitleStaleForShot(next, shotId) || next;
  }
  return next;
};

/** 查找指定时间点正在显示的字幕 cue */
export const findActiveCueAt = (cues: SubtitleCue[], ms: number): SubtitleCue | undefined => {
  return cues.find((cue) => ms >= cue.startMs && ms < cue.endMs);
};

export interface MappedSubtitleCue extends SubtitleCue {
  sourceCueId: string;
  segmentId: string;
}

/** Intersect the original cue with each use of a shot, then map its trim and speed onto output time. */
export const mapSubtitleCues = (
  episode: WorkspaceEpisode,
  plan: DeliveryPlan,
  cues = episode.subtitleTrack?.cues || [],
): MappedSubtitleCue[] => {
  const mapped: MappedSubtitleCue[] = [];
  const byShot = new Map<string, SubtitleCue[]>();
  const unassigned: SubtitleCue[] = [];
  for (const cue of cues) {
    if (!cue.shotId) unassigned.push(cue);
    else {
      if (!byShot.has(cue.shotId)) byShot.set(cue.shotId, []);
      byShot.get(cue.shotId)!.push(cue);
    }
  }

  // Generated dubbing cues use measured audio lengths. Imported/manual cues can have leading silence.
  const starts = new Map<string, number>();
  let cursor = 0;
  for (const shot of episode.shots) {
    const rows = byShot.get(shot.id) || [];
    starts.set(shot.id, cursor);
    const measuredEnd = rows.reduce((end, cue) => cue.timingSource === 'dubbing' ? Math.max(end, cue.endMs) : end, 0);
    cursor = measuredEnd > cursor ? measuredEnd : cursor + getShotDurationMs(shot).durationMs;
  }
  for (const segment of plan.segments) {
    if (!segment.shotId) continue;
    const base = starts.get(segment.shotId);
    if (base == null) continue;
    const sourceStart = base + segment.sourceStartMs;
    const sourceEnd = base + segment.sourceEndMs;
    for (const cue of [...(byShot.get(segment.shotId) || []), ...unassigned]) {
      const start = Math.max(cue.startMs, sourceStart);
      const end = Math.min(cue.endMs, sourceEnd);
      if (end <= start) continue;
      const startMs = segment.startMs + Math.round((start - sourceStart) / segment.rate);
      const endMs = Math.min(segment.endMs, segment.startMs + Math.round((end - sourceStart) / segment.rate));
      if (endMs <= startMs) continue;
      mapped.push({
        ...cue, id: `${segment.id}:${cue.id}`, shotId: segment.shotId,
        sourceCueId: cue.id, segmentId: segment.id, startMs, endMs,
      });
    }
  }
  return mapped.sort((a, b) => a.startMs - b.startMs);
};

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

export const formatSrtTime = (ms: number): string => {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
};

export const serializeSrt = (cues: SubtitleCue[]): string => {
  return cues
    .map((cue, index) => `${index + 1}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${cue.text}\n`)
    .join('\n');
};

export interface SrtParseResult {
  cues: Array<Omit<SubtitleCue, 'id'>>;
  skipped: Array<{ block: number; reason: string }>;
}

const SRT_TIME_REGEX = /(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})/;

const parseSrtTimestamp = (h: string, m: string, s: string, ms: string): number => {
  return (
    Number(h) * 3_600_000 +
    Number(m) * 60_000 +
    Number(s) * 1000 +
    Number(ms.padEnd(3, '0').slice(0, 3))
  );
};

export const parseSrt = (content: string): SrtParseResult => {
  const normalized = (content || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  const cues: SrtParseResult['cues'] = [];
  const skipped: SrtParseResult['skipped'] = [];

  blocks.forEach((block, index) => {
    const lines = block.split('\n').map((line) => line.trimEnd());
    const timeIndex = lines.findIndex((line) => SRT_TIME_REGEX.test(line));
    if (timeIndex < 0) {
      skipped.push({ block: index + 1, reason: 'invalidTime' });
      return;
    }
    const match = lines[timeIndex].match(SRT_TIME_REGEX);
    if (!match) {
      skipped.push({ block: index + 1, reason: 'invalidTime' });
      return;
    }
    const startMs = parseSrtTimestamp(match[1], match[2], match[3], match[4]);
    const endMs = parseSrtTimestamp(match[5], match[6], match[7], match[8]);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      skipped.push({ block: index + 1, reason: 'invalidRange' });
      return;
    }
    const textLines = lines.slice(timeIndex + 1).filter((line) => line.length > 0);
    const text = textLines.join('\n').trim();
    if (!text) {
      skipped.push({ block: index + 1, reason: 'emptyText' });
      return;
    }
    cues.push({
      startMs,
      endMs,
      text,
      timingSource: 'srt',
    });
  });

  return { cues, skipped };
};

/** 按时间重叠把字幕 cue 匹配到镜头 */
export const assignShotIdsByTimeline = (
  cues: Array<Omit<SubtitleCue, 'id'>>,
  episode: WorkspaceEpisode,
  audioDurationsMs: Record<string, number> = {}
): SubtitleCue[] => {
  const ranges: Array<{ shotId: string; startMs: number; endMs: number }> = [];
  let cursor = 0;
  for (const shot of episode.shots || []) {
    const { durationMs } = getShotDurationMs(shot, audioDurationsMs[shot.id]);
    ranges.push({ shotId: shot.id, startMs: cursor, endMs: cursor + durationMs });
    cursor += durationMs;
  }

  return cues.map((cue) => {
    let bestShotId: string | undefined;
    let bestOverlap = 0;
    ranges.forEach((range) => {
      const overlap = Math.min(cue.endMs, range.endMs) - Math.max(cue.startMs, range.startMs);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestShotId = range.shotId;
      }
    });
    return { ...cue, id: createCueId(), shotId: bestShotId };
  });
};

export const mergeImportedCues = (
  existing: SubtitleCue[],
  imported: SubtitleCue[],
  mode: 'replace' | 'append'
): SubtitleCue[] => {
  if (mode === 'replace') return imported;
  return [...existing, ...imported].sort((a, b) => a.startMs - b.startMs);
};

export const buildSrtFileName = (episode: WorkspaceEpisode, scope: 'script' | 'cut' = 'script'): string => {
  const rawTitle = episode.scriptData?.title || episode.title || 'episode';
  const safeTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '_').trim() || 'episode';
  return `${safeTitle}_EP${String(episode.episodeNumber || 1).padStart(2, '0')}${scope === 'cut' ? '_cut' : ''}.srt`;
};

export const downloadSrtFile = (fileName: string, content: string): void => {
  const blob = new Blob([content], { type: 'application/x-subrip;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};

export const msToSecondsInput = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(2);

export const secondsInputToMs = (value: string): number => {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : NaN;
};
