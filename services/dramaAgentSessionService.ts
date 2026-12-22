import i18n from "../locales";

export type DramaAgentToolCallStatus =
  | "pending"
  | "running"
  | "success"
  | "error"
  | "skipped";

export interface DramaAgentToolCallRecord {
  id: string;
  name: string;
  label: string;
  status: DramaAgentToolCallStatus;
  inputSummary: string;
  outputSummary?: string;
  error?: string;
}

export type DramaAgentKodeEventStatus = "info" | "success" | "error";

export interface DramaAgentKodeEventRecord {
  id: string;
  type: "text" | "tool:start" | "tool:end" | "tool:error" | "done";
  status: DramaAgentKodeEventStatus;
  label: string;
  detail?: string;
  inputSummary?: string;
  outputSummary?: string;
  error?: string;
  durationMs?: number;
  step?: number;
  toolName?: string;
}

export interface DramaAgentMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  tone?: "info" | "success" | "error";
  toolCalls?: DramaAgentToolCallRecord[];
  kodeEvents?: DramaAgentKodeEventRecord[];
  iteration?: number;
}

export type DramaAgentBriefFieldKey =
  | "targetDuration"
  | "audience"
  | "audiencePainPoint"
  | "topicPositioning"
  | "aspectRatio"
  | "styleReference"
  | "characterCountGoal"
  | "dubbingLanguage"
  | "rhythmGoal"
  | "hookStrategy"
  | "emotionGoal"
  | "complianceLevel"
  | "complianceNotes"
  | "platform"
  | "platformGoal"
  | "budgetTier";

export interface DramaAgentBrief {
  targetDuration?: string;
  audience?: string;
  audiencePainPoint?: string;
  topicPositioning?: string;
  aspectRatio?: string;
  styleReference?: string;
  characterCountGoal?: string;
  dubbingLanguage?: string;
  rhythmGoal?: string;
  hookStrategy?: string;
  emotionGoal?: string;
  complianceLevel?: string;
  complianceNotes?: string;
  platform?: string;
  platformGoal?: string;
  budgetTier?: string;
}

export interface DramaAgentBible {
  worldRules?: string;
  characterVoiceRules?: string;
  costumeRules?: string;
  sceneAnchors?: string;
  cameraLanguage?: string;
  platformGuardrails?: string;
  notes?: string;
}

export interface DramaAgentMemory {
  brief: DramaAgentBrief;
  bible: DramaAgentBible;
  pinnedDecisions: string[];
  updatedAt: number;
}

export interface DramaAgentWorkflowTemplate {
  id: string;
  label: string;
  title: string;
  description: string;
  prompt: string;
  tags: string[];
  requiresBrief?: boolean;
}

type StoredDramaAgentMessages = {
  messages: DramaAgentMessageRecord[];
  updatedAt: number;
};

const PROJECT_MEMORY_PREFIX = "bigbanana:drama-agent:project-memory:v1:";
const EPISODE_MESSAGES_PREFIX = "bigbanana:drama-agent:episode-messages:v1:";
const MAX_STORED_MESSAGES = 80;
const MAX_PINNED_DECISIONS = 12;

type DramaAgentBriefFieldDefinition = {
  key: DramaAgentBriefFieldKey;
  label: string;
  question: string;
  placeholder: string;
};

const td = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, { ns: "dramaAgent", nsSeparator: false, keySeparator: false, defaultValue: key, ...options });

export const getDramaAgentBriefFields = (): DramaAgentBriefFieldDefinition[] => [
  {
    key: "targetDuration",
    label: td("目标时长"),
    question: td("先定目标时长，这次要做 30 秒预告、60 秒短片，还是更长？"),
    placeholder: td("例如：30 秒预告 / 60 秒 / 3 分钟"),
  },
  {
    key: "aspectRatio",
    label: td("画幅比例"),
    question: td("这次主交付是横屏、竖屏还是方屏？"),
    placeholder: td("例如：16:9 / 9:16 / 1:1"),
  },
  {
    key: "audience",
    label: td("目标受众"),
    question: td("这次主要打给谁看？先说受众和年龄层。"),
    placeholder: td("例如：女性向 18-24 / 泛二次元 / 儿童向"),
  },
  {
    key: "audiencePainPoint",
    label: td("用户痛点"),
    question: td("用户最想解决或获得的情绪是什么？"),
    placeholder: td("例如：想获得被理解的感觉 / 想看逆袭爽点"),
  },
  {
    key: "topicPositioning",
    label: td("题材定位"),
    question: td("用一句话说明题材和差异化定位。"),
    placeholder: td("例如：民国悬疑+女性复仇"),
  },
  {
    key: "styleReference",
    label: td("风格参考"),
    question: td("给我一句风格锚点，最好带参考作品或关键词。"),
    placeholder: td("例如：二维赛璐璐、宫崎骏质感、国漫轻喜剧"),
  },
  {
    key: "characterCountGoal",
    label: td("角色规模"),
    question: td("这次核心角色准备控制在几个人？"),
    placeholder: td("例如：2 主角 + 1 配角 / 群像 6 人"),
  },
  {
    key: "dubbingLanguage",
    label: td("配音语言"),
    question: td("成片默认用什么配音语言或字幕语言？"),
    placeholder: td("例如：中文普通话 / 日语字幕 / 暂不配音"),
  },
  {
    key: "rhythmGoal",
    label: td("节奏目标"),
    question: td("节奏上你更要快钩子、强反转，还是慢铺陈？"),
    placeholder: td("例如：3 秒起钩子、15 秒一反转、对白少一点"),
  },
  {
    key: "hookStrategy",
    label: td("钩子策略"),
    question: td("开场和结尾准备使用什么钩子？"),
    placeholder: td("例如：身份反转开场，危机悬念结尾"),
  },
  {
    key: "emotionGoal",
    label: td("情绪目标"),
    question: td("这一集希望观众留下什么情绪？"),
    placeholder: td("例如：先压抑，再爽感释放"),
  },
  {
    key: "complianceLevel",
    label: td("合规级别"),
    question: td("是否需要更严格的平台与人工审核？"),
    placeholder: td("例如：standard / strict / manual-review"),
  },
  {
    key: "complianceNotes",
    label: td("合规审查结论"),
    question: td("如涉及版权、真人肖像或敏感内容，请记录授权依据和处理结论。"),
    placeholder: td("例如：已取得肖像授权；敏感情节已按平台规则弱化"),
  },
  {
    key: "platform",
    label: td("发布平台"),
    question: td("准备发到哪里？平台决定时长、字幕和审核口径。"),
    placeholder: td("例如：抖音 / B 站 / 小红书 / 海外 Shorts"),
  },
  {
    key: "platformGoal",
    label: td("平台目标"),
    question: td("这次发布最重要的目标是什么？"),
    placeholder: td("例如：提高完播率 / 涨粉 / 引流转化"),
  },
  {
    key: "budgetTier",
    label: td("预算档位"),
    question: td("制作复杂度按什么预算档位控制？"),
    placeholder: td("例如：free / low / medium / professional"),
  },
];

export const getDramaAgentWorkflowTemplates = (): DramaAgentWorkflowTemplate[] => [
  {
    id: "teaser-30s",
    label: td("30 秒预告"),
    title: td("做一支 30 秒预告片"),
    description: td("挑出最吸引人的情节，安排开头和悬念。"),
    prompt: td("把这集改成 30 秒的预告片，开头就抓住观众，结尾留个悬念。先列出最值得拍的镜头。"),
    tags: [td("预告"), td("高钩子"), td("短时长")],
    requiresBrief: false,
  },
  {
    id: "novel-to-18-shots",
    label: td("章节拆 18 镜"),
    title: td("把小说拆成分镜"),
    description: td("把一章故事拆成约 18 个镜头。"),
    prompt: td("把这章故事拆成约 18 个镜头，保留关键对白和情节，先不生成图片。"),
    tags: [td("分镜"), td("小说改编"), td("节奏控制")],
    requiresBrief: false,
  },
  {
    id: "casting-first",
    label: td("先定妆后分镜"),
    title: td("先定主角造型"),
    description: td("先想好人物和场景的样子，再设计镜头。"),
    prompt: td("先帮我设计角色和场景的样子，再决定从哪个镜头开始拍。不要批量生成。"),
    tags: [td("角色资产"), td("一致性"), td("减少返工")],
    requiresBrief: false,
  },
  {
    id: "nine-grid-to-keyframes",
    label: td("九宫格选构图"),
    title: td("用九宫格选画面"),
    description: td("先比较不同构图，再决定怎么拍。"),
    prompt: td("帮我选出最适合用九宫格比较构图的镜头，告诉我选好画面后怎么继续。"),
    tags: [td("九宫格"), td("构图预演"), td("首帧")],
    requiresBrief: false,
  },
  {
    id: "qa-before-video",
    label: td("先 QA 再视频"),
    title: td("拍视频前检查"),
    description: td("检查缺少哪些画面，避免重复生成。"),
    prompt: td("帮我检查这集离生成视频还差什么，按优先级告诉我怎么补最省钱。先不生成视频。"),
    tags: [td("质检"), td("视频前检查"), td("省成本")],
    requiresBrief: false,
  },
];

// Chat and preferences are a cache, not a reason for the workspace to fail to
// mount (a blocked localStorage getter itself can throw in private browsing).
const readCache = <T extends object>(key: string): Partial<T> => {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};

const writeCache = (key: string, value: object | null): boolean => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

const trimText = (value: unknown): string | undefined => {
  const text = String(value || "").trim();
  return text || undefined;
};

const normalizeMessageRecord = (
  message: DramaAgentMessageRecord,
): DramaAgentMessageRecord => ({
  id: String(message.id || ""),
  role: message.role === "user" ? "user" : "assistant",
  content: String(message.content || ""),
  tone:
    message.tone === "success" ||
    message.tone === "error" ||
    message.tone === "info"
      ? message.tone
      : undefined,
  iteration: Number.isFinite(message.iteration)
    ? Number(message.iteration)
    : undefined,
  toolCalls: Array.isArray(message.toolCalls)
    ? message.toolCalls
        .filter(call => call && typeof call === "object")
        .map((toolCall): DramaAgentToolCallRecord => ({
          id: String(toolCall.id || ""),
          name: String(toolCall.name || ""),
          label: String(toolCall.label || ""),
          status:
            toolCall.status === "running" ||
            toolCall.status === "success" ||
            toolCall.status === "error" ||
            toolCall.status === "skipped"
              ? toolCall.status
              : "pending",
          inputSummary: String(toolCall.inputSummary || ""),
          outputSummary: trimText(toolCall.outputSummary),
          error: trimText(toolCall.error),
        }))
        .filter((toolCall) => toolCall.id && toolCall.name)
    : undefined,
  kodeEvents: Array.isArray(message.kodeEvents)
    ? message.kodeEvents
        .filter(event => event && typeof event === "object")
        .map((event): DramaAgentKodeEventRecord => ({
          id: String(event.id || ""),
          type:
            event.type === "tool:start" ||
            event.type === "tool:end" ||
            event.type === "tool:error" ||
            event.type === "done"
              ? event.type
              : "text",
          status:
            event.status === "success" ||
            event.status === "error" ||
            event.status === "info"
              ? event.status
              : "info",
          label: String(event.label || ""),
          detail: trimText(event.detail),
          inputSummary: trimText(event.inputSummary),
          outputSummary: trimText(event.outputSummary),
          error: trimText(event.error),
          durationMs: Number.isFinite(event.durationMs)
            ? Number(event.durationMs)
            : undefined,
          step: Number.isFinite(event.step) ? Number(event.step) : undefined,
          toolName: trimText(event.toolName),
        }))
        .filter((event) => event.id && event.label)
    : undefined,
});

const normalizeMessages = (
  messages: DramaAgentMessageRecord[],
): DramaAgentMessageRecord[] =>
  (Array.isArray(messages) ? messages : [])
    .filter(message => message && (message.role === "user" || message.role === "assistant"))
    .map(normalizeMessageRecord)
    .filter(
      (message) =>
        message.id &&
        (message.content || message.toolCalls?.length || message.kodeEvents?.length),
    )
    .slice(-MAX_STORED_MESSAGES);

export const createEmptyDramaAgentMemory = (): DramaAgentMemory => ({
  brief: {},
  bible: {},
  pinnedDecisions: [],
  updatedAt: Date.now(),
});

export const loadDramaAgentProjectMemory = (
  projectKey: string,
): DramaAgentMemory => {
  if (!projectKey) return createEmptyDramaAgentMemory();
  const raw = readCache<DramaAgentMemory>(`${PROJECT_MEMORY_PREFIX}${projectKey}`);
  return {
    brief: {
      targetDuration: trimText(raw.brief?.targetDuration),
      audience: trimText(raw.brief?.audience),
      audiencePainPoint: trimText(raw.brief?.audiencePainPoint),
      topicPositioning: trimText(raw.brief?.topicPositioning),
      aspectRatio: trimText(raw.brief?.aspectRatio),
      styleReference: trimText(raw.brief?.styleReference),
      characterCountGoal: trimText(raw.brief?.characterCountGoal),
      dubbingLanguage: trimText(raw.brief?.dubbingLanguage),
      rhythmGoal: trimText(raw.brief?.rhythmGoal),
      hookStrategy: trimText(raw.brief?.hookStrategy),
      emotionGoal: trimText(raw.brief?.emotionGoal),
      complianceLevel: trimText(raw.brief?.complianceLevel),
      complianceNotes: trimText(raw.brief?.complianceNotes),
      platform: trimText(raw.brief?.platform),
      platformGoal: trimText(raw.brief?.platformGoal),
      budgetTier: trimText(raw.brief?.budgetTier),
    },
    bible: {
      worldRules: trimText(raw.bible?.worldRules),
      characterVoiceRules: trimText(raw.bible?.characterVoiceRules),
      costumeRules: trimText(raw.bible?.costumeRules),
      sceneAnchors: trimText(raw.bible?.sceneAnchors),
      cameraLanguage: trimText(raw.bible?.cameraLanguage),
      platformGuardrails: trimText(raw.bible?.platformGuardrails),
      notes: trimText(raw.bible?.notes),
    },
    pinnedDecisions: Array.isArray(raw.pinnedDecisions)
      ? raw.pinnedDecisions
          .map((item) => String(item || "").trim())
          .filter(Boolean)
          .slice(0, MAX_PINNED_DECISIONS)
      : [],
    updatedAt: Number.isFinite(raw.updatedAt)
      ? Number(raw.updatedAt)
      : Date.now(),
  };
};

export const saveDramaAgentProjectMemory = (
  projectKey: string,
  memory: DramaAgentMemory,
): boolean => !!projectKey && writeCache(`${PROJECT_MEMORY_PREFIX}${projectKey}`, {
  ...memory, updatedAt: Date.now(),
});

export const loadDramaAgentEpisodeMessages = (
  episodeKey: string,
): DramaAgentMessageRecord[] => {
  if (!episodeKey) return [];
  const raw = readCache<StoredDramaAgentMessages>(`${EPISODE_MESSAGES_PREFIX}${episodeKey}`);
  // Older versions saved the welcome screen as if it were a real reply.
  const messages = normalizeMessages(raw.messages || []);
  if (messages[0]?.role === 'assistant' && messages[0].content.startsWith('我是你的漫剧制作 Agent。我既能解释整个项目的全局能力')) {
    messages.shift();
  }
  return messages;
};

export const clearDramaAgentMessagesForScope = (clientScope: string): void => {
  if (typeof window === "undefined" || !clientScope) return;
  const prefix = `${EPISODE_MESSAGES_PREFIX}${clientScope}:`;
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i);
    if (key?.startsWith(prefix)) window.localStorage.removeItem(key);
  }
};

export const saveDramaAgentEpisodeMessages = (
  episodeKey: string,
  messages: DramaAgentMessageRecord[],
): boolean => {
  if (!episodeKey) return false;
  const normalized = normalizeMessages(messages);
  return writeCache(`${EPISODE_MESSAGES_PREFIX}${episodeKey}`, normalized.length ? {
    messages: normalized, updatedAt: Date.now(),
  } : null);
};

export const buildDramaAgentMemorySummary = (
  memory: DramaAgentMemory,
): string => {
  const lines: string[] = [];
  const briefLines = getDramaAgentBriefFields().map((field) => {
    const value = memory.brief[field.key];
    return value ? `${field.label}: ${value}` : null;
  }).filter((line): line is string => !!line);

  if (briefLines.length > 0) {
    lines.push(td("制作 Brief:"));
    lines.push(...briefLines.map((line) => `- ${line}`));
  } else {
    lines.push(td("制作 Brief: 未填写（可选，按当前剧本和制作配置继续）。"));
  }

  const bibleEntries: Array<[string, string | undefined]> = [
    [td("世界观规则"), memory.bible.worldRules],
    [td("角色说话方式"), memory.bible.characterVoiceRules],
    [td("服装禁忌"), memory.bible.costumeRules],
    [td("场景视觉锚点"), memory.bible.sceneAnchors],
    [td("镜头语言"), memory.bible.cameraLanguage],
    [td("平台审核红线"), memory.bible.platformGuardrails],
    [td("补充备注"), memory.bible.notes],
  ].filter((entry): entry is [string, string] => !!entry[1]);

  if (bibleEntries.length > 0) {
    lines.push(td("漫剧圣经:"));
    bibleEntries.forEach(([label, value]) => {
      lines.push(`- ${label}: ${value}`);
    });
  } else {
    lines.push(td("漫剧圣经: 暂未填写。"));
  }

  if (memory.pinnedDecisions.length > 0) {
    lines.push(td("已确认决策:"));
    memory.pinnedDecisions.forEach((item) => {
      lines.push(`- ${item}`);
    });
  }

  return lines.join("\n");
};

export const getSuggestedBriefFieldsForIntent = (
  intent: string,
): DramaAgentBriefFieldKey[] => {
  const value = String(intent || "").toLowerCase();
  const fields: DramaAgentBriefFieldKey[] = [
    "targetDuration",
    "aspectRatio",
    "audience",
    "topicPositioning",
    "platform",
    "styleReference",
    "rhythmGoal",
    "hookStrategy",
  ];

  if (
    /(角色|cast|character|分镜|镜头|script|storyboard|scene|shot|人物)/i.test(
      value,
    )
  ) {
    fields.push("characterCountGoal");
  }

  if (
    /(视频|video|配音|旁白|audio|voice|导出|预告|成片|平台|发布)/i.test(value)
  ) {
    fields.push("dubbingLanguage", "platformGoal");
  }

  if (/(视频|video|分镜|镜头|storyboard|shot|资产|图片|image)/i.test(value)) {
    fields.push("budgetTier");
  }

  return Array.from(new Set(fields));
};

export const getNextUnfilledBriefField = (
  memory: DramaAgentMemory,
  intent: string,
): DramaAgentBriefFieldKey | null => {
  const suggestedFields = getSuggestedBriefFieldsForIntent(intent);
  for (const field of suggestedFields) {
    if (
      field === "topicPositioning" &&
      (trimText(memory.brief.topicPositioning) ||
        trimText(memory.brief.audiencePainPoint))
    ) {
      continue;
    }
    if (!trimText(memory.brief[field])) {
      return field;
    }
  }
  return null;
};

export const countUnfilledBriefFields = (
  memory: DramaAgentMemory,
  intent: string,
): number =>
  getSuggestedBriefFieldsForIntent(intent).filter(
    (field) =>
      field === "topicPositioning"
        ? !trimText(memory.brief.topicPositioning) &&
          !trimText(memory.brief.audiencePainPoint)
        : !trimText(memory.brief[field]),
  ).length;

export const upsertDramaAgentDecision = (
  memory: DramaAgentMemory,
  note: string,
): DramaAgentMemory => {
  const trimmed = String(note || "").trim();
  if (!trimmed) return memory;
  const nextDecisions = [
    trimmed,
    ...memory.pinnedDecisions.filter((item) => item !== trimmed),
  ].slice(0, MAX_PINNED_DECISIONS);
  return {
    ...memory,
    pinnedDecisions: nextDecisions,
    updatedAt: Date.now(),
  };
};
