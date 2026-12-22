import type { Shot, WorkspaceEpisode } from '../core/types';
import type { KodeAgentTurnResult } from './kodeAgentService';
import type { DramaAgentMessageRecord } from './dramaAgentSessionService';

export const MAX_AGENT_ITERATIONS = 6;
const MAX_ACTIONS_PER_ITERATION = 6;

export type AgentAction = { type: string; params: Record<string, any> };
export type AgentToolResult = AgentAction & {
  success: boolean;
  summary: string;
  skipped?: boolean;
};
export type AgentLoopIteration = {
  iteration: number;
  toolResults: AgentToolResult[];
};

export const actionLabels: Record<string, string> = {
  inspect_shots: '查看镜头',
  analyze_script: '整理剧本',
  enrich_visuals: '补全视觉设定',
  generate_shots: '生成分镜',
  generate_asset_images: '生成参考图',
  generate_keyframes: '生成关键帧',
  generate_nine_grid: '生成分镜预览',
  generate_video: '生成视频',
  auto_production: '自动制作',
  sync_project_assets: '同步素材',
  generate_dubbing: '生成配音',
  match_project_assets: '复用已有素材',
  edit_script: '修改剧本',
  edit_shot: '修改镜头',
  edit_asset: '修改素材',
  edit_prompt_template: '修改提示词模板',
};

export const resolvePendingApprovalIntent = (value: string): 'approve' | 'cancel' | null => {
  // Don't turn a question ("确认执行？") or a qualified reply into consent.
  const text = value.trim().replace(/[。！!.\s]+$/u, '').replace(/\s+/gu, ' ');
  if (/^(请)?(确认执行|确认|执行计划|开始执行|执行|同意执行|同意|批准执行|按这个做|就这么做|可以执行|approve|confirm|execute|apply changes|confirm execution|run)(吧|呀|啊|一下|即可)?$/i.test(text)) return 'approve';
  if (/^(请)?(取消计划|取消|先取消|先不做|停止执行|停止|算了|放弃计划|放弃|cancel|cancel plan|abort|stop)(吧|呀|啊|一下|即可)?$/i.test(text)) return 'cancel';
  return null;
};

/** A missing or invalid selection must never turn a single-shot request into a batch. */
export function resolveDramaShotTargets(
  shots: Shot[], params: AgentAction['params'] = {}, selectedId?: string,
): Shot[] {
  const { scope, shotId, shotIndex, shotRange } = params;
  if (scope !== undefined && scope !== 'shot' && scope !== 'all') return [];
  const single = shotId !== undefined || shotIndex !== undefined;
  if (scope === 'all') return single || shotRange !== undefined ? [] : shots;
  if (shotRange !== undefined) {
    const { start, end } = shotRange || {};
    if (single || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > shots.length) return [];
    return shots.slice(start - 1, end);
  }
  if (shotIndex !== undefined) {
    if (!Number.isInteger(shotIndex) || shotIndex < 1 || shotIndex > shots.length) return [];
    const shot = shots[shotIndex - 1];
    return shotId === undefined || shotId === shot.id ? [shot] : [];
  }
  const id = single ? shotId : selectedId;
  if (typeof id !== 'string' || !id.trim()) return [];
  const matches = shots.filter(shot => shot.id === id);
  return matches.length === 1 ? matches : [];
}

// Compare resolved targets, not the model's spelling of the selector (ID vs index).
export const actionSignature = ({ type, params }: AgentAction, targets: Shot[]): string => {
  const values = { ...params };
  if (targets.length) {
    for (const key of ['scope', 'shotId', 'shotIndex', 'shotRange']) delete values[key];
  }
  return JSON.stringify([type, targets.map(shot => shot.id), values], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  );
};

type AgentStep =
  | { kind: 'incomplete' | 'repeat' | 'answer' }
  | { kind: 'inspect' | 'approve'; actions: AgentAction[] };

/** SDK tools only propose actions. A partial stream must never authorize a subset. */
export function decideDramaStep(
  response: KodeAgentTurnResult,
  executed: ReadonlySet<string>,
  signature: (action: AgentAction) => string,
): AgentStep {
  const { toolCalls, events = [] } = response;
  const incomplete = { kind: 'incomplete' } as const;
  if (!Array.isArray(toolCalls) || toolCalls.length > MAX_ACTIONS_PER_ITERATION || !Array.isArray(events)) return incomplete;

  const calls = new Map<string, AgentAction>();
  for (const call of toolCalls) {
    const type = call?.result?.actionType;
    const params = call?.result?.params;
    if (!call || typeof call.id !== 'string' || !call.id.trim() || call.status !== 'success' ||
      !Object.hasOwn(actionLabels, type) || type !== call.name || !params || typeof params !== 'object' ||
      Array.isArray(params)) return incomplete;
    const action = { type, params };
    const previous = calls.get(call.id);
    if (previous && actionSignature(previous, []) !== actionSignature(action, [])) return incomplete;
    calls.set(call.id, action);
  }

  // Older result-only endpoints don't include a timeline. Where one is supplied,
  // every tool must finish in this turn; a stale success record alone isn't proof.
  if (events.length) {
    if (events.at(-1)?.type !== 'done' || events.at(-1)?.reason !== 'completed') return incomplete;
    const started = new Set<string>();
    const ended = new Set<string>();
    for (const event of events) {
      if (!event || event.reason === 'interrupted' || event.type === 'tool:error') return incomplete;
      if (event.type !== 'tool:start' && event.type !== 'tool:end') continue;
      const id = event.toolCallId;
      if (!id || !calls.has(id) || (event.toolName && calls.get(id)?.type !== event.toolName)) return incomplete;
      if (event.type === 'tool:start') {
        if (started.has(id)) return incomplete;
        started.add(id);
      } else {
        if (!started.has(id) || ended.has(id)) return incomplete;
        ended.add(id);
      }
    }
    if (ended.size !== calls.size) return incomplete;
  }
  if (!calls.size) return { kind: typeof response.text === 'string' && response.text.trim() ? 'answer' : 'incomplete' };

  const unique = new Map<string, AgentAction>();
  for (const action of calls.values()) {
    const key = signature(action);
    if (!executed.has(key)) unique.set(key, action);
  }
  const actions = [...unique.values()];
  if (!actions.length) return { kind: 'repeat' };
  // A proposal made before inspection cannot rely on its results. Re-plan after reading.
  const reads = actions.filter(action => action.type === 'inspect_shots');
  return reads.length ? { kind: 'inspect', actions: reads } : { kind: 'approve', actions };
}

/** Only send bounded text, never the episode object, media URLs or image data. */
export function inspectShots(episode: WorkspaceEpisode, shots: Shot[]): string {
  if (!shots.length) return '未找到指定镜头，请确认编号。';
  const clip = (value?: string) => value?.slice(0, 240);
  return JSON.stringify({
    total: shots.length,
    shots: shots.slice(0, 6).map(shot => ({
      shotIndex: episode.shots.indexOf(shot) + 1,
      shotId: shot.id,
      scene: episode.scriptData?.scenes.find(scene => scene.id === shot.sceneId)?.location,
      action: clip(shot.actionSummary), dialogue: clip(shot.dialogue),
      shotSize: shot.shotSize, cameraMovement: shot.cameraMovement,
      frames: shot.keyframes?.slice(0, 2).map(frame => ({
        type: frame.type, ready: Boolean(frame.imageUrl), prompt: clip(frame.visualPrompt),
      })),
      videoPrompt: clip(shot.interval?.videoPrompt), videoReady: Boolean(shot.interval?.videoUrl),
      audioReady: Boolean(shot.dubbing?.audioUrl),
    })),
  });
}

// Keep the last actual outcomes in context across turns, not UI status or SDK traces.
export function conversationContext(messages: DramaAgentMessageRecord[]): string {
  return messages.slice(-20).map(message => {
    const result = message.toolCalls?.map(call =>
      `${call.name} (${call.status}): ${call.outputSummary || call.error || ''}`,
    ).join('; ');
    return `${message.role}: ${(result || message.content).slice(0, 1600)}`;
  }).join('\n');
}

export function toolHistoryContext(history: AgentLoopIteration[]): string {
  return history.map(({ iteration, toolResults }) => [
    `Step ${iteration}:`,
    ...toolResults.map(({ type, params, success, skipped, summary }) =>
      `${type} (${skipped ? 'skipped' : success ? 'success' : 'error'}) ${JSON.stringify(params).slice(0, 360)}: ${summary.slice(0, 6000)}`,
    ),
  ].join('\n')).join('\n').slice(-16000);
}
