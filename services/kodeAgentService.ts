export interface KodeModelConfig {
  apiBase?: string;
  apiKey: string;
  endpoint?: string;
  model: string;
}

export interface KodeToolCallResult {
  id: string;
  name: string;
  input: Record<string, any>;
  result?: Record<string, any>;
  error?: string;
  status: "success" | "error";
  state?: string;
  durationMs?: number;
}

export interface KodeEventRecord {
  id: string;
  type: "text" | "tool:start" | "tool:end" | "tool:error" | "done";
  step?: number;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  input?: Record<string, any>;
  result?: Record<string, any>;
  outputSummary?: string;
  error?: string;
  state?: string;
  durationMs?: number;
  reason?: "completed" | "interrupted";
}

export interface KodeAgentTurnResult {
  agentId: string;
  text: string;
  toolCalls: KodeToolCallResult[];
  events: KodeEventRecord[];
}

type KodeAgentStreamChunk =
  | {
      type: "text-delta";
      delta?: string;
      text?: string;
    }
  | {
      type: "event";
      event?: KodeEventRecord;
    }
  | {
      type: "result";
      result?: KodeAgentTurnResult;
    }
  | {
      type: "error";
      error?: string;
    };

export interface KodeAgentTurnStreamHandlers {
  signal?: AbortSignal;
  onTextDelta?: (payload: { delta: string; text: string }) => void;
  onEvent?: (event: KodeEventRecord) => void;
  onResult?: (result: KodeAgentTurnResult) => void;
}

export interface KodeSessionInfo {
  agentId: string;
  templateId: string;
  messageCount: number;
  toolCallCount: number;
  createdAt?: string;
  updatedAt?: number;
}

export interface KodeSessionStats {
  storeDir: string;
  totalSessions: number;
  matchingSessions: number;
  sessions: KodeSessionInfo[];
}

export interface KodeSessionResetResult {
  storeDir: string;
  deletedAgentIds: string[];
  deletedCount: number;
  remainingCount: number;
}

const KODE_AGENT_ID_UNSAFE_PATTERN = /[^a-zA-Z0-9._-]+/g;
const BIGBANANA_CLIENT_SCOPE_KEY = "bigbanana-agent-client-scope";
const BIGBANANA_NEW_API_SESSION_KEY = "bigbanana_new_api_session";

const hashKodeAgentIdSeed = (value: string): string => {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
};

export const normalizeKodeAgentId = (
  value: string,
  fallbackPrefix = "kode-session",
): string => {
  const source = String(value || "").trim();
  if (!source) {
    return `${fallbackPrefix}-${Date.now().toString(36)}`;
  }

  const normalized = source
    .replace(KODE_AGENT_ID_UNSAFE_PATTERN, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!normalized) {
    return `${fallbackPrefix}-${hashKodeAgentIdSeed(source)}`;
  }

  return normalized === source
    ? normalized
    : `${normalized}-${hashKodeAgentIdSeed(source)}`;
};

export const getBigBananaClientScope = (): string => {
  const fallback = normalizeKodeAgentId(
    `bigbanana-client-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`,
    "bigbanana-client"
  );

  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const existing = window.localStorage.getItem(BIGBANANA_CLIENT_SCOPE_KEY);
    const baseScope = existing
      ? normalizeKodeAgentId(existing, "bigbanana-client")
      : fallback;

    if (!existing || baseScope !== existing) {
      window.localStorage.setItem(BIGBANANA_CLIENT_SCOPE_KEY, baseScope);
    }

    const rawSession = window.localStorage.getItem(BIGBANANA_NEW_API_SESSION_KEY);
    if (rawSession) {
      try {
        const parsed = JSON.parse(rawSession) as { userId?: number | string } | null;
        const userId = String(parsed?.userId ?? "").trim();
        if (userId) {
          return normalizeKodeAgentId(
            `${baseScope}-user-${userId}`,
            "bigbanana-client"
          );
        }
      } catch {
        // ignore malformed auth session payloads
      }
    }

    return baseScope;
  } catch {
    return fallback;
  }
};

export const createKodeSessionId = (
  prefix = "kode-session",
  scope?: string
): string => {
  const scopedPrefix = scope ? `${scope}-${prefix}` : prefix;
  return `${normalizeKodeAgentId(scopedPrefix, "kode-session")}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
};

const parseJsonResponse = async <T>(response: Response): Promise<T> => {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof data?.error === "string"
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }
  return data as T;
};

const parseErrorResponse = async (response: Response): Promise<never> => {
  const rawText = await response.text().catch(() => "");
  let payload: { error?: string } | null = null;

  if (rawText) {
    try {
      payload = JSON.parse(rawText) as { error?: string };
    } catch {
      payload = null;
    }
  }

  throw new Error(
    typeof payload?.error === "string" && payload.error
      ? payload.error
      : rawText.trim() || `Request failed with status ${response.status}`
  );
};

const streamKodeAgentTurn = async <TParams>(
  url: string,
  params: TParams,
  handlers: KodeAgentTurnStreamHandlers = {}
): Promise<KodeAgentTurnResult> => {
  const response = await fetch(url, {
    signal: handlers.signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/x-ndjson",
    },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Unable to read streamed agent response.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: KodeAgentTurnResult | null = null;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;

    const chunk = JSON.parse(line) as KodeAgentStreamChunk;
    if (chunk.type === "text-delta") {
      handlers.onTextDelta?.({
        delta: String(chunk.delta || ""),
        text: String(chunk.text || ""),
      });
      return;
    }

    if (chunk.type === "event") {
      if (chunk.event) {
        handlers.onEvent?.(chunk.event);
      }
      return;
    }

    if (chunk.type === "result") {
      if (!chunk.result) {
        throw new Error("Agent stream ended without a final result payload.");
      }
      finalResult = chunk.result;
      handlers.onResult?.(chunk.result);
      return;
    }

    if (chunk.type === "error") {
      throw new Error(String(chunk.error || "Agent stream failed"));
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });

    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      processLine(buffer.slice(0, newlineIndex));
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf("\n");
    }

    if (done) break;
  }

  if (buffer.trim()) {
    processLine(buffer);
  }

  if (!finalResult) {
    throw new Error("Agent stream ended before returning a final result.");
  }

  return finalResult;
};

export const runDramaAgentTurn = async (params: {
  agentId: string;
  systemPrompt: string;
  input: string;
  modelConfig: KodeModelConfig;
}): Promise<KodeAgentTurnResult> => {
  const response = await fetch("/api/agent/drama", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });

  return parseJsonResponse<KodeAgentTurnResult>(response);
};

export const streamDramaAgentTurn = async (
  params: {
    agentId: string;
    systemPrompt: string;
    input: string;
    modelConfig: KodeModelConfig;
  },
  handlers?: KodeAgentTurnStreamHandlers
): Promise<KodeAgentTurnResult> =>
  streamKodeAgentTurn("/api/agent/drama/stream", params, handlers);

export const runCutOSAgentTurn = async (params: {
  agentId: string;
  input: string;
  timelineState: Record<string, any>;
  modelConfig: KodeModelConfig;
}): Promise<KodeAgentTurnResult> => {
  const response = await fetch("/api/cutos/agent", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });

  return parseJsonResponse<KodeAgentTurnResult>(response);
};

export const streamCutOSAgentTurn = async (
  params: {
    agentId: string;
    input: string;
    timelineState: Record<string, any>;
    modelConfig: KodeModelConfig;
  },
  handlers?: KodeAgentTurnStreamHandlers
): Promise<KodeAgentTurnResult> =>
  streamKodeAgentTurn("/api/cutos/agent/stream", params, handlers);

export const getKodeSessionStats = async (params?: {
  prefix?: string;
}): Promise<KodeSessionStats> => {
  const query = params?.prefix
    ? `?prefix=${encodeURIComponent(params.prefix)}`
    : "";
  const response = await fetch(`/api/agent/sessions${query}`);
  return parseJsonResponse<KodeSessionStats>(response);
};

export const resetKodeSessions = async (params: {
  agentId?: string;
  prefix?: string;
  resetAll?: boolean;
}): Promise<KodeSessionResetResult> => {
  const response = await fetch("/api/agent/sessions/reset", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });

  return parseJsonResponse<KodeSessionResetResult>(response);
};
