import { z } from 'zod';
import type { Shot, WorkspaceEpisode } from '../core/types';
import type { ResolvedVideoGenerationRequest } from './ai/video/types';
import { isOpfsVideoRef, persistGeneratedVideoReference, VideoDownloadError } from './videoStorageService';
import i18n from '../locales';

const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  episodeId: z.string(),
  shotId: z.string().optional(),
  target: z.string(),
  kind: z.enum(['video', 'image', 'voice', 'script', 'panels']),
  status: z.enum(['running', 'received', 'unknown', 'failed', 'saved']),
  startedAt: z.number(),
  taskId: z.string().min(1).optional(),
  model: z.string().optional(),
  duration: z.number().optional(),
  route: z.string().optional(),
  previous: z.string().optional(),
  result: z.string().optional(),
  failedSource: z.string().optional(),
  prompt: z.string().optional(),
});
export type ProductionTask = z.infer<typeof taskSchema>;
export interface VideoTaskContext {
  episodeId: string;
  projectId: string;
  shotId: string;
  previousVideoUrl?: string;
  shouldCancel?: () => boolean;
}
const active = new Set<string>();
const listeners = new Set<() => void>();
const key = (episodeId: string) => `bigbanana:tasks:${episodeId}`;
const message = (name: string) => i18n.t(`studio:tasks.${name}`);
export function subscribeTasks(fn: () => void) {
  listeners.add(fn);
  window.addEventListener('storage', fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', fn);
  };
}

// Comparison only. Never store request bodies, API keys, media, or signed URLs.
function signature(text = ''): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${h >>> 0}`;
}

export function routeSignature(request: ResolvedVideoGenerationRequest) {
  return signature(JSON.stringify([request.resolvedProviderId, request.requestModel, request.apiBase, request.resolvedEndpoint]));
}

function read(episodeId: string): ProductionTask[] {
  const raw = localStorage.getItem(key(episodeId));
  if (!raw) return [];
  return z.array(taskSchema).parse(JSON.parse(raw)).filter(item => item.episodeId === episodeId);
}

export function getTasks(episodeId: string): ProductionTask[] {
  return read(episodeId).map(job => job.status === 'running' && !active.has(job.id)
    ? { ...job, status: 'unknown' }
    : job);
}

function persist(episodeId: string, jobs: ProductionTask[]) {
  let completed = 0;
  const kept = jobs.filter(job => job.status !== 'saved' || ++completed <= 20);
  localStorage.setItem(key(episodeId), JSON.stringify(kept));
  listeners.forEach(fn => fn());
}

export function forgetTask(job: ProductionTask) {
  if (active.has(job.id)) throw new Error(message('busy'));
  persist(job.episodeId, read(job.episodeId).filter(other => other.id !== job.id));
}

export const needsAttention = (job: ProductionTask) =>
  job.status === 'running' || job.status === 'unknown' || job.status === 'received';

export const hasUnresolvedVideo = (episodeId: string, shotId: string, jobs = read(episodeId)) =>
  jobs.some(job => job.kind === 'video' && job.shotId === shotId && needsAttention(job));

export function beginVideoTask(context: VideoTaskContext, request: ResolvedVideoGenerationRequest) {
  const { episodeId, projectId, shotId, previousVideoUrl } = context;
  const jobs = read(episodeId);
  if (hasUnresolvedVideo(episodeId, shotId, jobs)) {
    throw new Error(message('unresolved'));
  }
  const job: ProductionTask = {
    id: crypto.randomUUID(), projectId, episodeId, shotId, target: shotId, kind: 'video',
    startedAt: Date.now(), status: 'running', model: request.model, duration: request.duration,
    route: routeSignature(request), prompt: signature(request.prompt), previous: signature(previousVideoUrl),
  };
  persist(episodeId, [job, ...jobs]);
  return job;
}

export async function trackVideoTask(
  source: ProductionTask | (() => ProductionTask), request: ResolvedVideoGenerationRequest, run: () => Promise<string>
): Promise<string> {
  let job: ProductionTask | undefined;
  let failed = false;
  const change = (patch: Partial<ProductionTask>) => {
    if (!job) throw new Error(message('changed'));
    const { id, episodeId } = job;
    const jobs = read(episodeId);
    if (!jobs.some(item => item.id === id)) throw new Error(message('changed'));
    persist(episodeId, jobs.map(item => item.id === id ? { ...item, ...patch } : item));
  };
  const start = (task: ProductionTask) => {
    if (active.has(task.id)) throw new Error(message('busy'));
    job = task;
    active.add(task.id);
    change({ status: 'running' });
  };
  try {
    // Local validation can still fail while building a provider-specific payload.
    if (typeof source === 'function') request.beforeSubmit = () => start(source());
    else start(source);
    request.onTaskCreated = id => change({ taskId: String(id) });
    request.onTaskFailed = () => { failed = true; };
    const result = await run();
    change({ status: 'received', result: signature(result) });
    return result;
  } catch (error) {
    if (job) {
      // A failed /content download may leave its URL on the shot for manual recovery.
      change(error instanceof VideoDownloadError
        ? { status: 'unknown', result: signature(error.sourceUrl), failedSource: job.failedSource ?? signature(error.sourceUrl) }
        : { status: failed ? 'failed' : 'unknown' });
    }
    throw error;
  } finally {
    if (job) active.delete(job.id);
  }
}

// OPFS replaces the provider result with a local reference before the episode is saved.
export async function persistTaskVideo(generate: () => Promise<string>, context: VideoTaskContext) {
  let original = '';
  const result = await persistGeneratedVideoReference(async () => {
    original = await generate();
    return original;
  }, { ...context, downloadWithoutOpfs: true });
  if (original && (original !== result.videoUrl || result.videoDownloadFailure)) {
    const jobs = read(context.episodeId);
    const job = jobs.find(item => item.kind === 'video' && item.shotId === context.shotId &&
      item.projectId === context.projectId && item.status === 'received' && item.result === signature(original));
    if (!job) throw new Error(message('changed'));
    job.result = signature(result.videoUrl);
    if (result.videoDownloadFailure) {
      job.status = 'unknown';
      job.failedSource ??= job.result;
    }
    persist(context.episodeId, jobs);
  }
  return result;
}

export function canRestoreVideo(shot: Shot, job: ProductionTask) {
  const interval = shot.interval;
  const current = signature(interval?.videoUrl);
  return job.kind === 'video' && shot.id === job.shotId && shot.reviewStatus !== 'locked' && interval?.status !== 'generating' &&
    (current === job.previous || (!!interval?.videoDownloadFailure && current === (job.failedSource ?? job.result))) &&
    (!interval || signature(interval.videoPrompt) === job.prompt) &&
    (!shot.videoModel || shot.videoModel === job.model);
}

type LocalState = Pick<ProductionTask, 'kind' | 'target' | 'shotId'> & {
  running: boolean;
  value?: string;
};

function localStates(ep: WorkspaceEpisode, watched: ProductionTask[]) {
  const states = new Map<string, LocalState>();
  const targets = new Set(watched.map(item => item.target));
  const add = (kind: ProductionTask['kind'], target: string, status?: string, value?: string, shotId?: string) => {
    const running = status === 'generating' || status === 'generating_image';
    if (!running && !targets.has(target)) return;
    states.set(target, { kind, target, shotId, running, value: running || status === 'completed' ? value : undefined });
  };
  const panels = (target: string, status?: string, items?: unknown[], shotId?: string) => {
    if (status !== 'generating_panels' && !targets.has(target)) return;
    const ready = status === 'panels_ready' || status === 'generating_image' || status === 'completed';
    add('panels', target, status === 'generating_panels' ? 'generating' : ready ? 'completed' : undefined,
      items?.length ? JSON.stringify(items) : undefined, shotId);
  };
  const data = ep.scriptData;
  if (ep.isParsingScript || targets.has(ep.id)) {
    const meta = data?.generationMeta;
    const complete = !ep.scriptGenerationCheckpoint && (!meta || meta.shotsKey);
    const script = data && ep.shots.length ? JSON.stringify([
      meta?.shotsKey, meta?.generatedAt, ep.shots.map(shot => [shot.id, shot.actionSummary, shot.dialogue]),
    ]) : undefined;
    add('script', ep.id, ep.isParsingScript ? 'generating' : complete ? 'completed' : undefined, script);
  }
  if (data) {
    for (const group of ['characters', 'scenes', 'props'] as const) {
      for (const item of data[group] || []) {
        add('image', `${group}:${item.id}`, item.status, item.referenceImage);
      }
    }
    for (const char of data.characters) {
      panels(`turnaround-panels:${char.id}`, char.turnaround?.status, char.turnaround?.panels);
      add('image', `turnaround:${char.id}`, char.turnaround?.status, char.turnaround?.imageUrl);
      add('image', `three-view:${char.id}`, char.threeView?.status, char.threeView?.imageUrl);
      for (const variation of char.variations || []) {
        add('image', `variation:${char.id}:${variation.id}`, variation.status, variation.referenceImage);
      }
    }
  }
  for (const shot of ep.shots) {
    const shotId = shot.id;
    add('voice', `voice:${shotId}`, shot.dubbing?.status, shot.dubbing?.audioUrl, shotId);
    panels(`grid-panels:${shotId}`, shot.nineGrid?.status, shot.nineGrid?.panels, shotId);
    add('image', `grid:${shotId}`, shot.nineGrid?.status, shot.nineGrid?.imageUrl, shotId);
    for (const frame of shot.keyframes || []) {
      add('image', `frame:${shotId}:${frame.id}`, frame.status, frame.imageUrl, shotId);
    }
  }
  return states;
}

export function trackLocalJobs(ep: WorkspaceEpisode, previous: ProductionTask[]): ProductionTask[] {
  const states = localStates(ep, previous);
  const next: ProductionTask[] = [];
  for (const { kind, target, shotId, running, value } of states.values()) {
    if (!running) continue;
    next.push(previous.find(item => item.episodeId === ep.id && item.target === target) || {
      kind, target, shotId, id: crypto.randomUUID(), projectId: ep.projectId, episodeId: ep.id,
      startedAt: Date.now(), status: 'running', previous: signature(value),
    });
  }
  const started = next.filter(item => !previous.includes(item));
  const ended = previous.filter(item => !next.includes(item));
  if (started.length || ended.length) {
    started.forEach(item => active.add(item.id));
    ended.forEach(item => active.delete(item.id));
    const jobs = read(ep.id).map(item => {
      if (!ended.some(other => other.id === item.id)) return item;
      const value = states.get(item.target)?.value;
      const result = value && signature(value);
      return result && result !== item.previous
        ? { ...item, status: 'received' as const, result }
        : { ...item, status: 'unknown' as const };
    });
    persist(ep.id, [...started, ...jobs]);
  }
  return next;
}

export function detachLocalJobs(jobs: ProductionTask[]) {
  jobs.forEach(job => active.delete(job.id));
}

// A provider response is not a saved result. Acknowledge only after the episode write succeeds.
export function acknowledgeTasks(ep: WorkspaceEpisode, beforeMigration?: WorkspaceEpisode) {
  const jobs = read(ep.id);
  const pending = jobs.filter(job => job.projectId === ep.projectId && job.result &&
    (job.status === 'received' || (beforeMigration && job.kind === 'video' && job.status === 'unknown')));
  if (!pending.length) return;
  const states = localStates(ep, pending);
  const saved = jobs.map(job => {
    if (!pending.includes(job)) return job;
    let value: string | undefined;
    if (job.kind === 'video') {
      const interval = ep.shots.find(item => item.id === job.shotId)?.interval;
      if (interval?.status !== 'completed' || interval.videoDownloadFailure || !interval.videoUrl) return job;
      value = interval.videoUrl;
      // Reopening can retry a failed download. Only link the OPFS file to the exact
      // original source on that shot, after the migrated episode was committed.
      if (beforeMigration?.id === ep.id && beforeMigration.projectId === ep.projectId && isOpfsVideoRef(value)) {
        const previous = beforeMigration.shots.find(item => item.id === job.shotId)?.interval;
        if (previous?.videoUrl && previous.videoUrl !== value &&
            signature(previous.videoUrl) === (job.failedSource ?? job.result) &&
            (job.status === 'received' || previous.videoDownloadFailure?.url === previous.videoUrl)) {
          return { ...job, status: 'saved' as const, result: signature(value) };
        }
      }
    } else {
      const state = states.get(job.target);
      if (!state?.running) value = state?.value;
    }
    return job.status === 'received' && value && signature(value) === job.result ? { ...job, status: 'saved' as const } : job;
  });
  if (saved.some((job, index) => job !== jobs[index])) persist(ep.id, saved);
}
