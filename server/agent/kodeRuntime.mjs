import path from 'node:path';
import kodeSdk from '@shareai-lab/kode-sdk';
import { z } from 'zod';
import { Gpt6ResponsesProvider } from './gpt6ResponsesProvider.mjs';
import { buildSystemPrompt as buildCutOSSystemPrompt } from '../cutos/agent/system-prompt.mjs';

const {
  Agent,
  AgentTemplateRegistry,
  JSONStore,
  OpenAIProvider,
  SandboxFactory,
  ToolRegistry,
  tool,
} = kodeSdk;

const KODE_STORE_DIR = path.resolve(process.cwd(), '.kode-bigbanana');
// Resume restores the saved descriptors, not the current template's tools.
class SessionStore extends JSONStore {
  async loadInfo(agentId) {
    const info = await super.loadInfo(agentId);
    const tools = info?.metadata?.tools;
    if (info?.templateId === 'bigbanana-drama-kode' && Array.isArray(tools) &&
        !tools.some(tool => tool.name === 'inspect_shots')) {
      tools.push({ source: 'registered', name: 'inspect_shots', registryId: 'inspect_shots',
        metadata: { access: 'read', mutates: false } });
    }
    return info;
  }
}
const sharedStore = new SessionStore(KODE_STORE_DIR);
const sharedSandboxFactory = new SandboxFactory();

const OPTIONAL_STRING_ARRAY = z.array(z.string()).optional();

const toFiniteTimestamp = (value) => {
  const timestamp = typeof value === 'number' ? value : Date.parse(String(value || ''));
  return Number.isFinite(timestamp) ? timestamp : undefined;
};

const dramaActionResult = (actionType, params, summary) => ({
  actionType,
  status: 'proposed', // The browser supplies the actual result in the next turn.
  params: params || {},
  summary,
});

const cutosActionResult = (action, payload, summary) => ({
  action: {
    action,
    payload,
  },
  summary,
});

const summarizeResult = (value) => {
  if (value == null) return undefined;
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value?.summary === 'string' && value.summary.trim()) return value.summary.trim();

  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 240 ? `${serialized.slice(0, 237)}...` : serialized;
  } catch {
    return String(value);
  }
};

const resolveProviderBaseUrl = (modelConfig) => {
  const apiBase = String(modelConfig?.apiBase || 'https://api.openai.com').replace(/\/+$/, '');
  // Both SDK providers append their own operation to the base path.
  const endpoint = String(modelConfig?.endpoint || '/v1/chat/completions').replace(/\/+$/, '');
  return `${apiBase}${endpoint.replace(/\/(?:chat\/completions|responses)$/, '')}`;
};

const createProvider = (modelConfig) => {
  const Provider = /^gpt-6(?:[.-]|$)/i.test(String(modelConfig?.model || '').trim())
    ? Gpt6ResponsesProvider
    : OpenAIProvider;

  return Provider === Gpt6ResponsesProvider
    ? new Provider(modelConfig.apiKey, modelConfig.model, resolveProviderBaseUrl(modelConfig))
    : new Provider(
        modelConfig.apiKey,
        modelConfig.model,
        resolveProviderBaseUrl(modelConfig),
        undefined,
        { api: 'chat' }
      );
};

// The SDK's own tool loop only prepares proposals. Never let it keep planning
// new work before the browser has actually executed and reported the first batch.
const dramaTurnProvider = (provider, signal) => {
  let requests = 0;
  return {
    toConfig: () => ({ ...provider.toConfig(), apiKey: undefined }),
    complete: provider.complete.bind(provider),
    async *stream(messages, options) {
      signal?.throwIfAborted();
      if (++requests > 2) throw new Error('Waiting for workspace results');
      const tools = requests === 1 ? options.tools : [];
      for await (const chunk of provider.stream(messages, { ...options, tools, signal })) {
        signal?.throwIfAborted();
        yield chunk;
      }
    },
  };
};

const registerToolInstances = (toolRegistry, toolInstances) => {
  const toolNames = [];

  toolInstances.forEach((instance) => {
    toolRegistry.register(instance.name, () => instance);
    toolNames.push(instance.name);
  });

  return toolNames;
};

const createDeps = ({ templateId, systemPrompt, toolInstances, metadata }) => {
  const templateRegistry = new AgentTemplateRegistry();
  const toolRegistry = new ToolRegistry();
  const toolNames = registerToolInstances(toolRegistry, toolInstances);

  templateRegistry.register({
    id: templateId,
    name: templateId,
    systemPrompt,
    tools: toolNames,
    permission: { mode: 'auto' },
    runtime: {
      exposeThinking: false,
      retainThinking: false,
      metadata,
    },
  });

  return {
    deps: {
      store: sharedStore,
      templateRegistry,
      sandboxFactory: sharedSandboxFactory,
      toolRegistry,
    },
    toolNames,
  };
};

const buildDramaToolInstances = () => {
  const forceSchema = z.object({ force: z.boolean().optional() }).optional();
  const assetTypeSchema = z.enum(['character', 'scene', 'prop']);
  const assetTypesSchema = z.array(assetTypeSchema).optional();
  const shotTargetSchema = z.object({
    scope: z.enum(['all', 'shot']).optional(),
    shotId: z.string().optional(),
    shotIndex: z.number().optional(),
    shotRange: z
      .object({
        start: z.number(),
        end: z.number(),
      })
      .optional(),
  });

  const assetTargetSchema = z.object({
    assetType: assetTypeSchema,
    scope: z.enum(['all', 'ids', 'names']).optional(),
    assetId: z.string().optional(),
    assetIds: OPTIONAL_STRING_ARRAY,
    assetName: z.string().optional(),
    assetNames: OPTIONAL_STRING_ARRAY,
  });

  return [
    tool({
      name: 'inspect_shots',
      metadata: { readonly: true },
      description: 'Request a read-only look at up to six shots (1-based) including dialogue, framing and prompts. Request it alone and wait for the app to return actual data in tool_history.',
      parameters: shotTargetSchema,
      execute: async (args) => dramaActionResult('inspect_shots', args, 'Waiting for shot details from the workspace.'),
    }),
    tool({
      name: 'analyze_script',
      description: 'Analyze or re-analyze the current episode script into structured script data.',
      parameters: z.object({ force: z.boolean().optional() }),
      execute: async (args) =>
        dramaActionResult('analyze_script', args, 'Analyze the current script structure.'),
    }),
    tool({
      name: 'enrich_visuals',
      description: 'Enrich characters, scenes, and props with visual prompt details.',
      parameters: z.object({ force: z.boolean().optional() }),
      execute: async (args) =>
        dramaActionResult('enrich_visuals', args, 'Enrich the project visual descriptions.'),
    }),
    tool({
      name: 'generate_shots',
      description: 'Generate or regenerate the shot list from the current structured script.',
      parameters: z.object({ force: z.boolean().optional() }),
      execute: async (args) =>
        dramaActionResult('generate_shots', args, 'Generate the shot list for the episode.'),
    }),
    tool({
      name: 'generate_asset_images',
      description: 'Generate reference images for characters, scenes, or props.',
      parameters: assetTargetSchema,
      execute: async (args) =>
        dramaActionResult('generate_asset_images', args, `Generate ${args.assetType} reference images.`),
    }),
    tool({
      name: 'generate_keyframes',
      description: 'Generate shot keyframes for one or more shots.',
      parameters: shotTargetSchema.extend({
        frameType: z.enum(['start', 'end', 'both']).optional(),
        aspectRatio: z.string().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('generate_keyframes', args, 'Generate keyframes for the selected shots.'),
    }),
    tool({
      name: 'generate_nine_grid',
      description: 'Generate storyboard grid previews for one or more shots.',
      parameters: shotTargetSchema.extend({
        panelCount: z.union([z.literal(4), z.literal(6), z.literal(9)]).optional(),
        autoImage: z.boolean().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('generate_nine_grid', args, 'Generate storyboard grid previews.'),
    }),
    tool({
      name: 'generate_video',
      description: 'Generate final video clips for one or more shots.',
      parameters: shotTargetSchema.extend({
        aspectRatio: z.string().optional(),
        duration: z.number().optional(),
        modelId: z.string().optional(),
        inputMode: z.string().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('generate_video', args, 'Generate video clips for the selected shots.'),
    }),
    tool({
      name: 'auto_production',
      description: 'Build and execute an automatic production plan for selected shots.',
      parameters: shotTargetSchema.extend({
        recommendWithAI: z.boolean().optional(),
        onlyRemaining: z.boolean().optional(),
        aspectRatio: z.string().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('auto_production', args, 'Run the automatic production workflow.'),
    }),
    tool({
      name: 'sync_project_assets',
      description: 'Sync linked episode assets from the project asset library.',
      parameters: z.object({
        assetType: assetTypeSchema.optional(),
        assetTypes: assetTypesSchema,
        mode: z.enum(['outdated', 'all-linked']).optional(),
      }),
      execute: async (args) =>
        dramaActionResult('sync_project_assets', args, 'Sync linked project assets into the episode.'),
    }),
    tool({
      name: 'generate_dubbing',
      description: 'Generate dubbing audio for one or more shots.',
      parameters: shotTargetSchema.extend({
        mode: z.enum(['narration', 'dialogue']).optional(),
        text: z.string().optional(),
        modelId: z.string().optional(),
        voice: z.string().optional(),
        overwrite: z.boolean().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('generate_dubbing', args, 'Generate dubbing audio for the selected shots.'),
    }),
    tool({
      name: 'match_project_assets',
      description: 'Find and reuse matching assets from the project asset library.',
      parameters: z.object({
        assetType: assetTypeSchema.optional(),
        assetTypes: assetTypesSchema,
      }),
      execute: async (args) =>
        dramaActionResult('match_project_assets', args, 'Match and reuse project assets.'),
    }),
    tool({
      name: 'edit_script',
      description: 'Edit the current script metadata or raw script text.',
      parameters: z.object({
        changes: z
          .object({
            rawScript: z.string().optional(),
            title: z.string().optional(),
            genre: z.string().optional(),
            logline: z.string().optional(),
            targetDuration: z.string().optional(),
            language: z.string().optional(),
            visualStyle: z.string().optional(),
          })
          .partial()
          .passthrough(),
        reparse: z.boolean().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('edit_script', args, 'Edit the episode script or metadata.'),
    }),
    tool({
      name: 'edit_shot',
      description: 'Edit one or more shots, including dialogue, camera, prompts, and linked assets.',
      parameters: shotTargetSchema.extend({
        changes: z
          .object({
            actionSummary: z.string().optional(),
            dialogue: z.string().optional(),
            cameraMovement: z.string().optional(),
            shotSize: z.string().optional(),
            sceneId: z.string().optional(),
            sceneName: z.string().optional(),
            characterIds: OPTIONAL_STRING_ARRAY,
            characterNames: OPTIONAL_STRING_ARRAY,
            addCharacterIds: OPTIONAL_STRING_ARRAY,
            addCharacterNames: OPTIONAL_STRING_ARRAY,
            removeCharacterIds: OPTIONAL_STRING_ARRAY,
            removeCharacterNames: OPTIONAL_STRING_ARRAY,
            propIds: OPTIONAL_STRING_ARRAY,
            propNames: OPTIONAL_STRING_ARRAY,
            addPropIds: OPTIONAL_STRING_ARRAY,
            addPropNames: OPTIONAL_STRING_ARRAY,
            removePropIds: OPTIONAL_STRING_ARRAY,
            removePropNames: OPTIONAL_STRING_ARRAY,
            startPrompt: z.string().optional(),
            endPrompt: z.string().optional(),
            videoPrompt: z.string().optional(),
            videoModel: z.string().optional(),
            videoInputMode: z.enum(['keyframes', 'storyboard-grid']).optional(),
          })
          .partial()
          .passthrough(),
      }),
      execute: async (args) =>
        dramaActionResult('edit_shot', args, 'Edit the selected shot configuration.'),
    }),
    tool({
      name: 'edit_asset',
      description: 'Edit character, scene, or prop definitions and prompts.',
      parameters: assetTargetSchema.extend({
        changes: z
          .object({
            name: z.string().optional(),
            gender: z.string().optional(),
            age: z.string().optional(),
            personality: z.string().optional(),
            coreFeatures: z.string().optional(),
            location: z.string().optional(),
            time: z.string().optional(),
            atmosphere: z.string().optional(),
            category: z.string().optional(),
            description: z.string().optional(),
            visualPrompt: z.string().optional(),
            negativePrompt: z.string().optional(),
          })
          .partial()
          .passthrough(),
      }),
      execute: async (args) =>
        dramaActionResult('edit_asset', args, `Edit ${args.assetType} asset definitions.`),
    }),
    tool({
      name: 'edit_prompt_template',
      description: 'Set or clear a prompt template field override.',
      parameters: z.object({
        path: z.string().optional(),
        query: z.string().optional(),
        mode: z.enum(['set', 'clear']).optional(),
        value: z.string().optional(),
      }),
      execute: async (args) =>
        dramaActionResult('edit_prompt_template', args, 'Edit a prompt template override.'),
    }),
  ];
};

const buildCutOSToolInstances = () => [
  tool({
    name: 'splitClip',
    description: 'Split a specific clip into two parts at a timeline position.',
    parameters: z.object({
      clipId: z.string(),
      splitTimeSeconds: z.number(),
    }),
    execute: async (args) =>
      cutosActionResult('SPLIT_CLIP', args, `Split clip ${args.clipId} at ${args.splitTimeSeconds}s.`),
  }),
  tool({
    name: 'splitAtTime',
    description: 'Split clips at a timeline position and optionally constrain to a track.',
    parameters: z.object({
      timeSeconds: z.number(),
      trackId: z.string().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('SPLIT_AT_TIME', args, `Split clips at ${args.timeSeconds}s.`),
  }),
  tool({
    name: 'trimClip',
    description: 'Trim the start or end of a clip.',
    parameters: z.object({
      clipId: z.string(),
      trimStartSeconds: z.number().optional(),
      trimEndSeconds: z.number().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('TRIM_CLIP', args, `Trim clip ${args.clipId}.`),
  }),
  tool({
    name: 'setClipSpeed',
    description: 'Set the playback speed of a clip. Use 0.5 to 1.5 where 1 is normal speed.',
    parameters: z.object({
      clipId: z.string(),
      playbackRate: z.number().min(0.5).max(1.5),
    }),
    execute: async (args) =>
      cutosActionResult('SET_CLIP_SPEED', args, `Set clip ${args.clipId} speed to ${args.playbackRate}x.`),
  }),
  tool({
    name: 'deleteClip',
    description: 'Delete a specific clip from the timeline.',
    parameters: z.object({
      clipId: z.string(),
    }),
    execute: async (args) =>
      cutosActionResult('DELETE_CLIP', args, `Delete clip ${args.clipId}.`),
  }),
  tool({
    name: 'deleteAtTime',
    description: 'Delete the clip at a specific timeline position.',
    parameters: z.object({
      timeSeconds: z.number(),
      trackId: z.string().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('DELETE_AT_TIME', args, `Delete the clip at ${args.timeSeconds}s.`),
  }),
  tool({
    name: 'deleteAllClips',
    description: 'Delete all clips from the timeline or one specific track.',
    parameters: z.object({
      trackId: z.string().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('DELETE_ALL_CLIPS', args, args.trackId ? `Clear track ${args.trackId}.` : 'Clear all clips.'),
  }),
  tool({
    name: 'moveClip',
    description: 'Move a clip to a new position or track.',
    parameters: z.object({
      clipId: z.string(),
      newStartTimeSeconds: z.number().optional(),
      newTrackId: z.string().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('MOVE_CLIP', args, `Move clip ${args.clipId}.`),
  }),
  tool({
    name: 'applyEffect',
    description: 'Apply a visual effect preset to a clip.',
    parameters: z.object({
      clipId: z.string(),
      effect: z.enum(['none', 'grayscale', 'sepia', 'invert', 'cyberpunk', 'noir', 'vhs', 'glitch', 'ascii']),
    }),
    execute: async (args) =>
      cutosActionResult('APPLY_EFFECT', args, `Apply ${args.effect} to clip ${args.clipId}.`),
  }),
  tool({
    name: 'applyChromakey',
    description: 'Enable or update chromakey settings for a clip.',
    parameters: z.object({
      clipId: z.string(),
      enabled: z.boolean(),
      keyColor: z.string().optional(),
      similarity: z.number().min(0).max(1).optional(),
      smoothness: z.number().min(0).max(1).optional(),
      spill: z.number().min(0).max(1).optional(),
    }),
    execute: async (args) =>
      cutosActionResult('APPLY_CHROMAKEY', args, `Update chromakey on clip ${args.clipId}.`),
  }),
  tool({
    name: 'addMediaToTimeline',
    description: 'Add media from the media pool to the timeline.',
    parameters: z.object({
      mediaId: z.string(),
      trackId: z.string(),
      startTimeSeconds: z.number().optional(),
    }),
    execute: async (args) =>
      cutosActionResult('ADD_MEDIA_TO_TIMELINE', args, `Add media ${args.mediaId} to ${args.trackId}.`),
  }),
  tool({
    name: 'dubClip',
    description: 'Dub or translate the audio of a video clip to another language.',
    parameters: z.object({
      clipId: z.string(),
      targetLanguage: z.string(),
      replaceOriginal: z.boolean().optional(),
    }),
    execute: async (args) =>
      cutosActionResult(
        'DUB_CLIP',
        { clipId: args.clipId, targetLanguage: args.targetLanguage, replaceOriginal: args.replaceOriginal ?? true },
        `Dub clip ${args.clipId} to ${args.targetLanguage}.`
      ),
  }),
  tool({
    name: 'createMorphTransition',
    description: 'Create an AI morph transition between two clips.',
    parameters: z.object({
      fromClipId: z.string(),
      toClipId: z.string(),
      durationSeconds: z.number().min(5).max(10).default(5),
    }),
    execute: async (args) =>
      cutosActionResult('CREATE_MORPH_TRANSITION', args, 'Create a morph transition between two clips.'),
  }),
  tool({
    name: 'isolateVoice',
    description: 'Remove background noise and isolate voice from a video clip.',
    parameters: z.object({
      clipId: z.string(),
    }),
    execute: async (args) =>
      cutosActionResult('ISOLATE_VOICE', { clipId: args.clipId, replaceOriginal: true }, `Isolate voice on clip ${args.clipId}.`),
  }),
];

const collectToolCalls = async (agentId, orderedCallIds) => {
  const records = await sharedStore.loadToolCallRecords(agentId);
  const recordMap = new Map(records.map((record) => [record.id, record]));

  return orderedCallIds
    .map((callId) => recordMap.get(callId))
    .filter(Boolean)
    .map((record) => ({
      id: record.id,
      name: record.name,
      input: record.input,
      result: record.result,
      error: record.error,
      status: record.state === 'COMPLETED' ? 'success' : 'error',
      state: record.state,
      durationMs: record.durationMs,
    }));
};

const buildKodeEventBase = (entry) => ({
  id: `${entry.bookmark?.seq || entry.cursor || Date.now()}`,
  step: typeof entry.event?.step === 'number' ? entry.event.step : undefined,
});

const toStreamingKodeEvent = (entry) => {
  const event = entry.event;
  const base = buildKodeEventBase(entry);

  if (event.type === 'text_chunk_end') {
    const text = String(event.text || '').trim();
    return text
      ? {
          ...base,
          type: 'text',
          text,
        }
      : null;
  }

  if (event.type === 'tool:start' || event.type === 'tool:end' || event.type === 'tool:error') {
    return {
      ...base,
      type: event.type,
      toolCallId: event.call?.id,
      toolName: event.call?.name || '',
      input:
        event.call?.inputPreview && typeof event.call.inputPreview === 'object'
          ? event.call.inputPreview
          : {},
      error:
        event.type === 'tool:error'
          ? String(event.error || '').trim() || undefined
          : undefined,
      state: event.call?.state,
      durationMs: event.call?.durationMs,
    };
  }

  if (event.type === 'done') {
    return {
      ...base,
      type: 'done',
      reason: event.reason,
    };
  }

  return null;
};

const collectKodeEvents = (timelineEvents, toolCalls) => {
  const toolCallMap = new Map(toolCalls.map((toolCall) => [toolCall.id, toolCall]));

  return timelineEvents
    .map((entry) => {
      const streamedEvent = toStreamingKodeEvent(entry);
      if (!streamedEvent) return null;

      if (
        streamedEvent.type === 'tool:start' ||
        streamedEvent.type === 'tool:end' ||
        streamedEvent.type === 'tool:error'
      ) {
        const toolCall = toolCallMap.get(streamedEvent.toolCallId) || null;
        return {
          ...streamedEvent,
          toolName: streamedEvent.toolName || toolCall?.name || '',
          input:
            toolCall?.input && typeof toolCall.input === 'object'
              ? toolCall.input
              : streamedEvent.input || {},
          result: toolCall?.result,
          outputSummary: summarizeResult(toolCall?.result),
          error:
            streamedEvent.type === 'tool:error'
              ? String(streamedEvent.error || toolCall?.error || '').trim() || undefined
              : String(toolCall?.error || '').trim() || undefined,
          state: streamedEvent.state || toolCall?.state,
          durationMs: toolCall?.durationMs ?? streamedEvent.durationMs,
        };
      }

      return streamedEvent;
    })
    .filter(Boolean);
};

const listKodeSessionIds = async (prefix) => {
  const agentIds = await sharedStore.list(prefix);
  return agentIds.filter(Boolean).sort();
};

const loadKodeSessionSummary = async (agentId) => {
  const [info, messages, toolCalls] = await Promise.all([
    sharedStore.loadInfo(agentId),
    sharedStore.loadMessages(agentId),
    sharedStore.loadToolCallRecords(agentId),
  ]);

  const toolUpdatedAt = toolCalls.reduce((latest, toolCall) => {
    const candidates = [toolCall.updatedAt, toolCall.completedAt, toolCall.createdAt]
      .map(toFiniteTimestamp)
      .filter(Boolean);
    return Math.max(latest, ...candidates, 0);
  }, 0);

  const createdAt = toFiniteTimestamp(info?.createdAt);
  const updatedAt = Math.max(createdAt || 0, toolUpdatedAt || 0) || undefined;

  return {
    agentId,
    templateId: info?.templateId || '',
    messageCount: messages.length,
    toolCallCount: toolCalls.length,
    createdAt: info?.createdAt,
    updatedAt,
  };
};

export const getKodeSessionStats = async ({ prefix } = {}) => {
  const [allSessionIds, matchingSessionIds] = await Promise.all([listKodeSessionIds(), listKodeSessionIds(prefix)]);
  const sessions = await Promise.all(matchingSessionIds.map(loadKodeSessionSummary));

  sessions.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));

  return {
    storeDir: KODE_STORE_DIR,
    totalSessions: allSessionIds.length,
    matchingSessions: sessions.length,
    sessions,
  };
};

export const resetKodeSessions = async ({ agentId, prefix, resetAll } = {}) => {
  let sessionIds = [];

  if (agentId) {
    sessionIds = [String(agentId)];
  } else if (resetAll) {
    sessionIds = await listKodeSessionIds();
  } else if (prefix) {
    sessionIds = await listKodeSessionIds(prefix);
  } else {
    throw new Error('Missing reset target');
  }

  const uniqueSessionIds = Array.from(new Set(sessionIds.filter(Boolean)));
  await Promise.all(uniqueSessionIds.map((id) => sharedStore.delete(id)));

  const remainingSessionIds = await listKodeSessionIds();

  return {
    storeDir: KODE_STORE_DIR,
    deletedAgentIds: uniqueSessionIds,
    deletedCount: uniqueSessionIds.length,
    remainingCount: remainingSessionIds.length,
  };
};

const runAgentTurn = async ({
  agentId,
  templateId,
  systemPrompt,
  input,
  modelConfig,
  toolInstances,
  metadata,
  signal,
  onTextDelta,
  onEvent,
}) => {
  if (!agentId) {
    throw new Error('Missing agentId');
  }
  if (!systemPrompt || !String(systemPrompt).trim()) {
    throw new Error('Missing systemPrompt');
  }
  if (!input || !String(input).trim()) {
    throw new Error('Missing input');
  }
  if (!modelConfig?.apiKey || !modelConfig?.model) {
    throw new Error('Missing modelConfig.apiKey or modelConfig.model');
  }

  const model = createProvider(modelConfig);
  const provider = metadata.agentKind === 'drama' ? dramaTurnProvider(model, signal) : model;
  const { deps, toolNames } = createDeps({
    templateId,
    systemPrompt,
    toolInstances,
    metadata,
  });

  // resumeOrCreate ignores config.model on resume. Reuse this request's provider
  // so later turns keep the selected model, transport and current credentials.
  if (metadata.agentKind === 'drama') deps.modelFactory = () => provider;
  const agent = await Agent.resumeOrCreate(
    agentId,
    {
      agentId,
      templateId,
      model: provider,
      tools: toolNames,
      sandbox: {
        kind: 'local',
        workDir: process.cwd(),
        enforceBoundary: false,
      },
      metadata,
    },
    deps,
    { autoRun: false }
  );

  let text = '';
  let latestText = '';
  const orderedCallIds = [];
  const seenCallIds = new Set();
  const timelineEvents = [];

  signal?.throwIfAborted();
  const interrupt = () => { void agent.interrupt().catch(error => console.error('[Agent] Interrupt failed:', error)); };
  signal?.addEventListener('abort', interrupt, { once: true });
  try {
    for await (const envelope of agent.chatStream(String(input))) {
      signal?.throwIfAborted();
      const event = envelope.event;
      const timelineEntry = {
        cursor: envelope.cursor,
        bookmark: envelope.bookmark,
        event,
      };
      timelineEvents.push(timelineEntry);

      if (event.type === 'text_chunk') {
        text += event.delta;
        if (typeof onTextDelta === 'function') {
          await onTextDelta({
            delta: event.delta,
            text,
          });
        }
        continue;
      }

      const streamedEvent = toStreamingKodeEvent(timelineEntry);
      if (streamedEvent && typeof onEvent === 'function') {
        await onEvent(streamedEvent);
      }

      if (event.type === 'text_chunk_end') {
        latestText = event.text || latestText;
        continue;
      }

      if ((event.type === 'tool:start' || event.type === 'tool:end' || event.type === 'tool:error') && event.call?.id) {
        if (!seenCallIds.has(event.call.id)) {
          seenCallIds.add(event.call.id);
          orderedCallIds.push(event.call.id);
        }
      }
    }
  } finally {
    signal?.removeEventListener('abort', interrupt);
  }

  const toolCalls = await collectToolCalls(agentId, orderedCallIds);

  return {
    agentId,
    text: (latestText || text).trim(),
    toolCalls,
    events: collectKodeEvents(timelineEvents, toolCalls),
  };
};

export const runDramaAgentTurn = async ({ agentId, systemPrompt, input, modelConfig }) =>
  runAgentTurn({
    agentId,
    templateId: 'bigbanana-drama-kode',
    systemPrompt,
    input,
    modelConfig,
    toolInstances: buildDramaToolInstances(),
    metadata: {
      agentKind: 'drama',
    },
  });

export const streamDramaAgentTurn = async ({
  agentId,
  systemPrompt,
  input,
  modelConfig,
  signal,
  onTextDelta,
  onEvent,
}) =>
  runAgentTurn({
    agentId,
    templateId: 'bigbanana-drama-kode',
    systemPrompt,
    input,
    modelConfig,
    signal,
    toolInstances: buildDramaToolInstances(),
    metadata: {
      agentKind: 'drama',
    },
    onTextDelta,
    onEvent,
  });

export const runCutOSAgentTurn = async ({ agentId, input, timelineState, modelConfig }) =>
  runAgentTurn({
    agentId,
    templateId: 'bigbanana-cutos-kode',
    systemPrompt: buildCutOSSystemPrompt(
      timelineState || {
        clips: [],
        media: [],
        currentTimeSeconds: 0,
        selectedClipId: null,
      }
    ),
    input,
    modelConfig,
    toolInstances: buildCutOSToolInstances(),
    metadata: {
      agentKind: 'cutos',
    },
  });

export const streamCutOSAgentTurn = async ({
  agentId,
  input,
  timelineState,
  modelConfig,
  onTextDelta,
  onEvent,
}) =>
  runAgentTurn({
    agentId,
    templateId: 'bigbanana-cutos-kode',
    systemPrompt: buildCutOSSystemPrompt(
      timelineState || {
        clips: [],
        media: [],
        currentTimeSeconds: 0,
        selectedClipId: null,
      }
    ),
    input,
    modelConfig,
    toolInstances: buildCutOSToolInstances(),
    metadata: {
      agentKind: 'cutos',
    },
    onTextDelta,
    onEvent,
  });
