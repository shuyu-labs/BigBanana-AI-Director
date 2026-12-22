/**
 * 声音层本地事件日志（PRD 9.3 埋点最小集）
 * 无后端，事件先写入 localStorage 环形缓冲，可在交付中心渲染日志弹窗导出诊断。
 */

export type VoiceLayerEventName =
  | 'voice_binding_set'
  | 'dubbing_batch_started'
  | 'dubbing_batch_finished'
  | 'dubbing_single_generated'
  | 'subtitle_generated'
  | 'subtitle_srt_exported'
  | 'subtitle_srt_imported';

export interface VoiceLayerEvent {
  name: VoiceLayerEventName;
  payload: Record<string, unknown>;
  timestamp: number;
}

const STORAGE_KEY = 'bigbanana:voice-layer-events:v1';
const MAX_EVENTS = 200;

const readRaw = (): VoiceLayerEvent[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VoiceLayerEvent[]) : [];
  } catch {
    return [];
  }
};

export const logVoiceEvent = (name: VoiceLayerEventName, payload: Record<string, unknown> = {}): void => {
  try {
    const list = readRaw();
    list.push({ name, payload, timestamp: Date.now() });
    if (list.length > MAX_EVENTS) {
      list.splice(0, list.length - MAX_EVENTS);
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 本地日志失败不影响主流程
  }
};

export const readVoiceEvents = (): VoiceLayerEvent[] => readRaw();

export const clearVoiceEvents = (): void => {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};

export const serializeVoiceEvents = (): string => JSON.stringify(readVoiceEvents(), null, 2);

export const downloadVoiceEvents = (): void => {
  const events = readVoiceEvents();
  const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `bigbanana_voice_events_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};
