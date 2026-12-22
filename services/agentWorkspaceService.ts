import type { WorkspaceEpisode } from '../core/types';

export type AgentHandoffTarget = 'cutos-editor';
export type AgentHandoffSource = 'drama-agent';

export type AgentWorkspaceRoute = {
  target: AgentHandoffTarget | null;
  reason: string | null;
  matchedLabel?: string;
};

export type AgentHandoffPayload = {
  id: string;
  source: AgentHandoffSource;
  target: AgentHandoffTarget;
  message: string;
  summary: string;
  reason: string;
  createdAt: number;
  autoOpen: boolean;
  autoRun: boolean;
};

const HANDOFF_STORAGE_KEY = 'bigbanana:agent-handoff';
const HANDOFF_MAX_AGE_MS = 15 * 60 * 1000;

export const AGENT_HANDOFF_EVENT = 'bigbanana:agent-handoff';

const QUESTION_KEYWORDS = [
  'how do i',
  'what can',
  'what is',
  'why',
  'help',
  'usage',
  '怎么',
  '如何',
  '介绍一下',
  '说明一下',
  '有什么能力',
  '支持什么',
];

const EDITOR_OBJECT_KEYWORDS = [
  'timeline',
  'clip',
  'track',
  'transition',
  'morph',
  'chroma',
  'green screen',
  '时间线',
  '片段',
  '轨道',
  '音轨',
  '视频轨',
  '转场',
  '绿幕',
  '抠像',
];

const EDITOR_OPERATION_KEYWORDS = [
  'trim',
  'split',
  'delete',
  'move',
  'align',
  'cut',
  'clear track',
  'transition',
  'morph',
  'chroma',
  '裁剪',
  '分割',
  '切开',
  '删除',
  '移动',
  '对齐',
  '剪掉',
  '清空轨道',
  '转场',
  '绿幕',
  '抠像',
];

const STRONG_EDITOR_KEYWORDS = [
  'transition',
  'morph',
  'chroma',
  'green screen',
  '转场',
  '绿幕',
  '抠像',
];

const clampText = (value: string, maxChars = 120): string => {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 3)}...`;
};

const createHandoffId = (): string =>
  `handoff_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const canUseStorage = (): boolean => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const containsAnyKeyword = (value: string, keywords: string[]): boolean =>
  keywords.some((keyword) => value.includes(keyword));

const isFreshHandoff = (handoff: AgentHandoffPayload): boolean => Date.now() - handoff.createdAt < HANDOFF_MAX_AGE_MS;

const parseStoredHandoff = (raw: string | null): AgentHandoffPayload | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AgentHandoffPayload>;
    if (!parsed || parsed.target !== 'cutos-editor' || typeof parsed.message !== 'string') return null;
    return {
      id: typeof parsed.id === 'string' ? parsed.id : createHandoffId(),
      source: parsed.source === 'drama-agent' ? parsed.source : 'drama-agent',
      target: 'cutos-editor',
      message: parsed.message,
      summary: typeof parsed.summary === 'string' ? parsed.summary : clampText(parsed.message),
      reason: typeof parsed.reason === 'string' ? parsed.reason : 'Timeline editing request',
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      autoOpen: parsed.autoOpen !== false,
      autoRun: parsed.autoRun !== false,
    };
  } catch {
    return null;
  }
};

export const detectAgentWorkspaceRoute = (
  input: string,
  episode?: Pick<WorkspaceEpisode, 'stage'>
): AgentWorkspaceRoute => {
  const value = String(input || '').trim().toLowerCase();
  if (!value) return { target: null, reason: null };

  const isQuestionLike = containsAnyKeyword(value, QUESTION_KEYWORDS) || /[?？]$/.test(value);
  const hasObjectKeyword = containsAnyKeyword(value, EDITOR_OBJECT_KEYWORDS);
  const hasOperationKeyword = containsAnyKeyword(value, EDITOR_OPERATION_KEYWORDS);
  const hasStrongEditorKeyword = containsAnyKeyword(value, STRONG_EDITOR_KEYWORDS);

  // Handoffs auto-run in the editor. Even a strong keyword isn't consent to edit.
  if (isQuestionLike) {
    return { target: null, reason: null };
  }

  if (!hasStrongEditorKeyword && !(hasObjectKeyword && hasOperationKeyword)) {
    return { target: null, reason: null };
  }

  const stageHint = episode?.stage === 'export'
    ? 'already in export workspace'
    : 'better handled in the timeline editing workspace';

  return {
    target: 'cutos-editor',
    reason: `Timeline editing request, ${stageHint}`,
    matchedLabel: hasStrongEditorKeyword ? 'strong-editor-intent' : 'timeline-edit-intent',
  };
};

export const createCutOSEditorHandoff = (message: string, reason: string): AgentHandoffPayload => ({
  id: createHandoffId(),
  source: 'drama-agent',
  target: 'cutos-editor',
  message: String(message || '').trim(),
  summary: clampText(message),
  reason,
  createdAt: Date.now(),
  autoOpen: true,
  autoRun: true,
});

export const saveAgentHandoff = (handoff: AgentHandoffPayload): void => {
  if (!canUseStorage()) return;
  window.localStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(handoff));
  window.dispatchEvent(new CustomEvent<AgentHandoffPayload>(AGENT_HANDOFF_EVENT, { detail: handoff }));
};

export const peekAgentHandoff = (target?: AgentHandoffTarget): AgentHandoffPayload | null => {
  if (!canUseStorage()) return null;
  const handoff = parseStoredHandoff(window.localStorage.getItem(HANDOFF_STORAGE_KEY));
  if (!handoff) {
    window.localStorage.removeItem(HANDOFF_STORAGE_KEY);
    return null;
  }
  if (!isFreshHandoff(handoff)) {
    window.localStorage.removeItem(HANDOFF_STORAGE_KEY);
    return null;
  }
  if (target && handoff.target !== target) return null;
  return handoff;
};

export const clearAgentHandoff = (target?: AgentHandoffTarget): void => {
  if (!canUseStorage()) return;
  const handoff = parseStoredHandoff(window.localStorage.getItem(HANDOFF_STORAGE_KEY));
  if (!handoff) {
    window.localStorage.removeItem(HANDOFF_STORAGE_KEY);
    return;
  }
  if (target && handoff.target !== target) return;
  window.localStorage.removeItem(HANDOFF_STORAGE_KEY);
};

export const consumeAgentHandoff = (target?: AgentHandoffTarget): AgentHandoffPayload | null => {
  const handoff = peekAgentHandoff(target);
  if (!handoff) return null;
  clearAgentHandoff(target);
  return handoff;
};
