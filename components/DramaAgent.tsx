import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_CHAT_MODEL_ID } from "../types/model";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { flushSync } from "react-dom";
import DramaAgentChat from "./DramaAgentChat";
import {
  actionLabels, actionSignature, conversationContext, decideDramaStep,
  inspectShots, MAX_AGENT_ITERATIONS, resolveDramaShotTargets, resolvePendingApprovalIntent, toolHistoryContext,
  type AgentAction, type AgentLoopIteration, type AgentToolResult,
} from "../services/dramaAgentLoop";
import {
  AspectRatio,
  AutoProductionPlan,
  Character,
  Prop,
  Scene,
  WorkspaceEpisode,
  ScriptData,
  SeriesProject,
  Shot,
  StoryboardGridPanelCount,
  VideoDuration,
  ContentBrief,
} from "../core/types";
import { useAlert } from "./GlobalAlert";
import {
  ApiKeyError,
  compressPromptWithLLM,
  enrichScriptDataVisuals,
  generateDubbingAudio,
  generateImage,
  generateNineGridImage,
  generateNineGridPanels,
  generateShotList,
  generateVideo,
  generateVisualPrompts,
  getNegativePrompt,
  parseScriptStructure,
} from "../services/aiService";
import {
  getAccountSetupGuideKindForError,
  getAccountSetupTargetTab,
} from "../services/accountSetupGuide";
import {
  getApiBaseUrlForModel,
  getApiKeyForModel,
  getActiveChatModel,
  getActiveImageModel,
  getModelById,
} from "../services/modelRegistry";
import { buildAutoProductionPlan } from "../services/autoProductionService";
import { hasUnresolvedVideo, persistTaskVideo } from "../services/productionTasks";
import { resolveDubbingInput } from "../services/voiceCastService";
import { logVoiceEvent } from "../services/voiceLayerEvents";
import { updateShotWithSubtitleSync } from "../services/subtitleService";
import {
  applyAssetMatches,
  findAssetMatches,
} from "../services/assetMatchService";
import {
  checkCharacterSync,
  checkPropSync,
  checkSceneSync,
  syncAllCharacters,
  syncAllProps,
  syncAllScenes,
  syncCharacter,
  syncProp,
  syncScene,
} from "../services/characterSyncService";
import { resolveRequestedAspectRatio } from "../services/projectAspectRatioService";
import {
  getProjectLanguage,
  getProjectVisualStyle,
  compareIds,
  getRegionalPrefix,
} from "./VisualDevelopment/utils";
import {
  resolveStoryboardGridLayout,
  DEFAULTS,
} from "./ShotExecution/constants";
import {
  buildKeyframePrompt,
  buildKeyframePromptWithAI,
  buildVideoPrompt,
  createKeyframe,
  describePreparedShotReferencePack,
  ensureNineGridVideoPromptGuardrails,
  extractBasePrompt,
  finalizeMediaHistory,
  generateId,
  getNineGridLayoutVariant,
  getPropsInfoForShot,
  getRefImagesForShot,
  getShotStoryboardGridImageUrl,
  getShotVisualStyleContext,
  isShotStartFrameUsingWholeNineGrid,
  MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
  normalizeMediaHistory,
  prepareShotReferencePackForGeneration,
  prepareViduVideoReferenceBundle,
  pushMediaHistory,
  mergeNineGridLayoutVariant,
  resolveVideoModelRouting,
  resolveShotVideoInputMode,
  resolveShotVideoStartImage,
  restoreSingleStartFrameFromHistory,
  syncShotStoryboardGridStartFrame,
  supportsReferenceImageVideoInputs,
  routeVideoFrameInputs,
  updateKeyframeInShot,
} from "./ShotExecution/utils";
import { assessShotQuality } from "../services/qualityAssessmentService";
import { isKlingV3VideoModelId } from "../services/videoModelCapabilities";
import { updatePromptWithVersion } from "../services/promptVersionService";
import {
  removePromptTemplateOverride,
  resolvePromptTemplateConfig,
  searchPromptTemplateFields,
  setPromptTemplateOverride,
  type PromptTemplatePath,
} from "../services/promptTemplateService";
import {
  formatLintIssues,
  runKeyframePreflight,
  runVideoPreflight,
} from "../services/promptLintService";
import { findSceneByIdCompat, getShotDisplayKey } from "../services/storyboardIdUtils";
import {
  assessDestructiveEpisodeChange,
  buildHighRiskOperationWarning,
  createDestructiveChangeApproval,
} from "../services/destructiveChangeGuard";
import {
  getVideoDownloadFailureForUrl,
  normalizeVideoDownloadFailures,
  removeVideoDownloadFailure,
  upsertVideoDownloadFailure,
} from "../services/videoStorageService";
import { showVideoBackupReminder } from "../services/videoBackupReminderService";
import {
  invalidateAutoVideoPrompt,
  resolveVideoPromptMode,
} from "../services/videoPromptSyncService";
import {
  buildDramaAgentContextSummary,
  buildDramaAgentKodeSystemPrompt,
  buildDramaAgentProductCapabilitySummary,
  buildProjectCapabilityReply,
  isProjectCapabilityQuestion,
} from "./drama-agent-context";
import {
  createCutOSEditorHandoff,
  detectAgentWorkspaceRoute,
  saveAgentHandoff,
} from "../services/agentWorkspaceService";
import {
  buildDramaAgentMemorySummary,
  clearDramaAgentMessagesForScope,
  createEmptyDramaAgentMemory,
  loadDramaAgentEpisodeMessages,
  loadDramaAgentProjectMemory,
  saveDramaAgentEpisodeMessages,
  saveDramaAgentProjectMemory,
  upsertDramaAgentDecision,
  type DramaAgentBriefFieldKey,
  type DramaAgentMemory,
  type DramaAgentMessageRecord,
} from "../services/dramaAgentSessionService";
import {
  getBigBananaClientScope,
  normalizeKodeAgentId,
  resetKodeSessions as resetKodeSessionsRequest,
  streamDramaAgentTurn,
} from "../services/kodeAgentService";
import { loadScriptEditorSelection } from "../services/scriptEditorSelectionService";
import { runStoryPreflight } from "../services/contentPreflightService";
import { parseDurationToSeconds } from "../services/durationParser";
import { loadEpisode, loadSeriesProject, type ProjectEpisodeWriteGuard } from "../services/workspaceRepository";

type AgentMessage = DramaAgentMessageRecord;
class OperationDeclined extends Error {}

type AgentChangeRisk = "low" | "medium" | "high";

type AgentActionPreview = {
  actionType: string;
  label: string;
  summary: string;
  details: string[];
  risk: AgentChangeRisk;
  usesCredits?: boolean;
  script?: string;
  unavailable?: string;
};

type PendingAgentApproval = {
  id: string;
  source: WorkspaceEpisode;
  contextShotId?: string;
  targets: Shot[][];
  userText: string;
  iteration: number;
  previousProposal?: string;
  deferred: AgentAction[];
  actions: AgentAction[];
  previews: AgentActionPreview[];
  risk: AgentChangeRisk;
  loopHistory: AgentLoopIteration[];
  executedSignatures: Set<string>;
  createdAt: number;
};

type ScriptProjectChange = {
  projectId: string;
  before: Partial<SeriesProject>;
  after: Partial<SeriesProject>;
};

type AgentChangeSet = {
  id: string;
  iteration: number;
  createdAt: number;
  summary: string;
  details: string[];
  snapshot: WorkspaceEpisode;
  applied: WorkspaceEpisode;
  projectChange?: ScriptProjectChange;
  status: "open" | "reverted";
};

type AssetTarget = Character | Scene | Prop;

interface Props {
  open: boolean;
  launcherRef: React.RefObject<HTMLButtonElement | null>;
  signal: AbortSignal;
  setOpen: (value: boolean) => void;
  contextShotId?: string;
  project: SeriesProject | null;
  episode: WorkspaceEpisode;
  updateEpisode: (
    updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode),
  ) => void;
  persistEpisodeAndProject: (
    projectId: string, updates: Partial<SeriesProject>, episode: WorkspaceEpisode,
    guard?: ProjectEpisodeWriteGuard,
  ) => Promise<{ project: SeriesProject; episode: WorkspaceEpisode }>;
  updateSeriesProjectState?: (updates: Partial<SeriesProject>) => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
  isStageGenerating?: boolean;
  onStartAutoProduction?: (plan: AutoProductionPlan) => Promise<void> | void;
  onShowModelConfig?: () => void;
  onRequestStageChange?: (
    stage: "script" | "assets" | "director" | "export" | "prompts",
  ) => void;
}

const createMessageId = (): string =>
  `agent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const createApprovalId = (): string =>
  `approval_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const createChangeSetId = (): string =>
  `changeset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const SCRIPT_CONTEXT_HEAD_CHARS = 4800;
const SCRIPT_CONTEXT_TAIL_CHARS = 1200;
const MAX_CHANGESETS = 6;

const fieldLabels: Record<string, string> = {
  title: '片名', rawScript: '剧本正文', genre: '题材', logline: '故事梗概', targetDuration: '目标时长',
  language: '语言', visualStyle: '视觉风格', actionSummary: '画面动作', dialogue: '对白', cameraMovement: '运镜',
  shotSize: '景别', sceneId: '场景', sceneName: '场景', scene: '场景', characters: '角色', props: '道具',
  startPrompt: '首帧提示词', endPrompt: '尾帧提示词', videoPrompt: '视频提示词', videoModel: '视频模型',
  videoInputMode: '视频生成方式', name: '名称', gender: '性别', age: '年龄', personality: '性格',
  coreFeatures: '外形特征', location: '地点', time: '时间', atmosphere: '氛围', category: '类型',
  description: '描述', visualPrompt: '视觉提示词', negativePrompt: '需要避免的画面',
};

type AssetType = "character" | "scene" | "prop";

type DramaAgentTranslate = (
  key: string,
  options?: Record<string, unknown>,
) => string;

const getAssetTypeLabels = (
  td: DramaAgentTranslate,
): Record<AssetType, string> => ({
  character: td("角色"),
  scene: td("场景"),
  prop: td("道具"),
});

const normalizeKey = (value: string): string =>
  String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "")
    .trim();

const cloneScriptData = (data: ScriptData): ScriptData => {
  if (typeof structuredClone === "function") {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data)) as ScriptData;
};

const sameProductionInputs = (a: WorkspaceEpisode, b: WorkspaceEpisode) =>
  a.id === b.id && a.rawScript === b.rawScript && a.scriptData === b.scriptData &&
  a.promptTemplateOverrides === b.promptTemplateOverrides && a.contentBrief === b.contentBrief &&
  a.aspectRatio === b.aspectRatio && a.language === b.language && a.visualStyle === b.visualStyle &&
  a.targetDuration === b.targetDuration && a.shotGenerationModel === b.shotGenerationModel &&
  a.scriptGenerationMode === b.scriptGenerationMode;

const scriptFields = ['title', 'genre', 'logline', 'language', 'visualStyle', 'targetDuration', 'rawScript'] as const;
type ScriptEdits = Partial<Record<typeof scriptFields[number], string>>;
const readScriptEdits = (params?: AgentAction['params']): ScriptEdits => {
  const edits: ScriptEdits = {};
  for (const key of scriptFields) {
    const value = params?.changes?.[key];
    if (typeof value === 'string' && value.trim()) edits[key] = value.trim();
  }
  return edits;
};

const isUndoableField = (key: keyof WorkspaceEpisode) =>
  !["stage", "lastModified", "storageRevision", "destructiveChangeApproval", "renderLogs"].includes(key);

// Only revert values written by this change set, never a later edit or the user's location.
const revertAgentChanges = (
  current: WorkspaceEpisode, { snapshot, applied }: Pick<AgentChangeSet, "snapshot" | "applied">,
) => {
  if (!applied || applied.id !== current.id || snapshot.id !== current.id) return null;
  const restored = { ...current };
  const keys = Object.keys({ ...snapshot, ...applied }) as (keyof WorkspaceEpisode)[];
  for (const key of keys) {
    if (!isUndoableField(key) || snapshot[key] === applied[key]) continue;
    if (key === "shots" && applied.shots !== current.shots) {
      if (snapshot.shots.length !== applied.shots.length || snapshot.shots.some((shot, i) => shot.id !== applied.shots[i].id)) {
        return null;
      }
      const shots = [...current.shots];
      for (const [index, shot] of applied.shots.entries()) {
        if (shot === snapshot.shots[index]) continue;
        const position = shots.indexOf(shot);
        if (position < 0) return null;
        shots[position] = snapshot.shots[index];
      }
      restored.shots = shots;
    } else if (current[key] === applied[key]) {
      Object.assign(restored, { [key]: snapshot[key] });
    } else {
      return null;
    }
  }
  return restored;
};

const MAX_ASSET_HISTORY = 6;
const pushAssetHistory = (
  current: string | undefined,
  history: string[] | undefined,
  next: string,
): string[] => {
  const cleaned = (history || [])
    .filter(Boolean)
    .filter((item) => item !== next);
  const nextHistory =
    current && current !== next ? [current, ...cleaned] : cleaned;
  return nextHistory.slice(0, MAX_ASSET_HISTORY);
};

const DramaAgent: React.FC<Props> = ({
  open,
  launcherRef,
  signal,
  setOpen,
  contextShotId,
  project,
  episode,
  updateEpisode,
  persistEpisodeAndProject,
  updateSeriesProjectState,
  onGeneratingChange,
  isStageGenerating = false,
  onStartAutoProduction,
  onShowModelConfig,
  onRequestStageChange,
}) => {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation("dramaAgent");
  const td = (key: string, options?: Record<string, unknown>) =>
    t(key, { nsSeparator: false, keySeparator: false, defaultValue: key, ...options });
  const assetTypeLabels = getAssetTypeLabels(td);
  const { showAlert } = useAlert();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [draftReply, setDraftReply] = useState("");
  const [activity, setActivity] = useState("");
  const [stopping, setStopping] = useState(false);
  const activeRun = useRef<AbortController | null>(null);
  const [projectMemory, setProjectMemory] = useState<DramaAgentMemory>(() =>
    createEmptyDramaAgentMemory(),
  );
  const [loadedEpisodeKey, setLoadedEpisodeKey] = useState("");
  const [memoryLoaded, setMemoryLoaded] = useState(false);
  const [pendingApproval, setPendingApproval] =
    useState<PendingAgentApproval | null>(null);
  const [changeSets, setChangeSets] = useState<AgentChangeSet[]>([]);
  const [isResettingKodeSessions, setIsResettingKodeSessions] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [clientScope] = useState(() => getBigBananaClientScope());
  const [toastMessage, setToastMessage] = useState("");

  const episodeRef = useRef(episode);
  const projectRef = useRef(project);
  const stageGeneratingRef = useRef(isStageGenerating);
  const analyzeRunIdRef = useRef(0);
  const briefPersistenceRevisionRef = useRef(0);
  const messagesRef = useRef<AgentMessage[]>([]);
  const memoryRef = useRef<DramaAgentMemory>(createEmptyDramaAgentMemory());
  const projectMemoryKey = useMemo(
    () => {
      const scope = project?.id || episode.projectId || episode.seriesId || "";
      return scope ? `${clientScope}:${scope}` : "";
    },
    [clientScope, episode.projectId, episode.seriesId, project?.id],
  );

  const episodeMessageKey = useMemo(() => {
    const scope =
      project?.id || episode.projectId || episode.seriesId || "episode";
    const scopedKey = episode.id ? `${scope}:${episode.id}` : scope;
    return `${clientScope}:${scopedKey}`;
  }, [clientScope, episode.id, episode.projectId, episode.seriesId, project?.id]);

  const dramaAgentId = useMemo(
    () =>
      normalizeKodeAgentId(
        `${clientScope}-drama-${episodeMessageKey || "default"}`,
        "drama-default",
      ),
    [clientScope, episodeMessageKey],
  );

  useLayoutEffect(() => {
    episodeRef.current = episode;
  }, [episode]);

  useLayoutEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    stageGeneratingRef.current = isStageGenerating;
  }, [isStageGenerating]);

  useEffect(() => {
    memoryRef.current = projectMemory;
  }, [projectMemory]);

  useEffect(() => {
    setMemoryLoaded(false);
    const storedMemory = projectMemoryKey
      ? loadDramaAgentProjectMemory(projectMemoryKey)
      : createEmptyDramaAgentMemory();
    const formalBrief = episode.contentBrief || episode.scriptData?.contentBrief || project?.contentBrief;
    const formalBriefKeys: Array<keyof ContentBrief> = [
      'audience', 'audiencePainPoint', 'topicPositioning', 'platform',
      'platformGoal', 'budgetTier', 'targetDuration', 'aspectRatio',
      'styleReference', 'characterCountGoal', 'dubbingLanguage', 'rhythmGoal',
      'hookStrategy', 'emotionGoal', 'complianceLevel', 'complianceNotes',
    ];
    const nextMemory: DramaAgentMemory = formalBrief
      ? {
          ...storedMemory,
          brief: {
            ...storedMemory.brief,
            ...Object.fromEntries(
              formalBriefKeys.map((key) => [key, formalBrief[key]]),
            ),
          },
        }
      : storedMemory;
    memoryRef.current = nextMemory;
    setProjectMemory(nextMemory);
    setMemoryLoaded(true);
  }, [episode.contentBrief, episode.scriptData?.contentBrief, project?.contentBrief, projectMemoryKey]);

  useEffect(() => {
    if (!memoryLoaded || !projectMemoryKey) return;
    if (!saveDramaAgentProjectMemory(projectMemoryKey, projectMemory)) {
      setToastMessage(td("浏览器没能保存助手记录，刷新后可能丢失。"));
    }
  }, [memoryLoaded, projectMemory, projectMemoryKey]);

  useEffect(() => {
    briefPersistenceRevisionRef.current += 1;
    const storedMessages = episodeMessageKey
      ? loadDramaAgentEpisodeMessages(episodeMessageKey)
      : [];
    messagesRef.current = storedMessages;
    setMessages(storedMessages);
    setPendingApproval(null);
    setChangeSets([]);
    setActivity("");
    setDraftReply("");
    onGeneratingChange?.(false);
    setLoadedEpisodeKey(episodeMessageKey);
  }, [episodeMessageKey]);

  useEffect(() => {
    if (!episodeMessageKey || loadedEpisodeKey !== episodeMessageKey) return;
    // A refresh may restore the conversation, but never a stale permission to write.
    const stored = pendingApproval ? [...messages, {
      id: pendingApproval.id, role: "assistant" as const,
      content: td("上次的方案还没执行。说“继续”，我会重新检查。"),
    }] : messages;
    if (!saveDramaAgentEpisodeMessages(episodeMessageKey, stored)) {
      setToastMessage(td("浏览器没能保存助手记录，刷新后可能丢失。"));
    }
  }, [episodeMessageKey, messages, loadedEpisodeKey, pendingApproval]);

  useEffect(() => {
    if (!toastMessage) return;
    const timerId = setTimeout(() => setToastMessage(""), 1500);
    return () => clearTimeout(timerId);
  }, [toastMessage]);

  const promptTemplates = useMemo(
    () => resolvePromptTemplateConfig(episode.promptTemplateOverrides),
    [episode.promptTemplateOverrides],
  );

  const updateEpisodeSafe = (
    updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode),
    projectUpdates?: Partial<SeriesProject>,
  ) => {
    if (signal.aborted) return;
    // A dependent action and the next prompt must see the committed project, not
    // a queued state update. Agent writes occur outside the render lifecycle.
    flushSync(() => {
      if (projectUpdates) updateSeriesProjectState?.(projectUpdates);
      updateEpisode((prev) => {
        if (!prev || signal.aborted || prev.id !== episode.id) return prev;
        return typeof updates === "function" ? updates(prev) : { ...prev, ...updates };
      });
    });
  };

  const replacementWarning = (ep: WorkspaceEpisode, script: boolean) => {
    const shots = ep.shots.length;
    const media = ep.shots.reduce((count, shot) => count + (shot.keyframes?.filter(frame => frame.imageUrl).length || 0)
      + Number(!!shot.nineGrid?.imageUrl) + Number(!!shot.interval?.videoUrl) + Number(!!shot.dubbing?.audioUrl), 0);
    return [
      script && td("角色、场景和道具会按新剧本重新整理。"),
      shots && td(script ? "会清空当前的 {{count}} 个镜头。" : "会替换现有的 {{count}} 个镜头。", { count: shots }),
      media && td("镜头中的 {{count}} 份图片、视频或配音可能丢失，请先备份。", { count: media }),
      !script && !shots && td("将根据当前剧本生成第一版分镜。"),
    ].filter(Boolean).join("\n");
  };

  const confirmHighRiskOperation = async (ep: WorkspaceEpisode, script: boolean) => {
    const label = td(script ? "重新整理剧本" : "重新生成分镜");
    if (!buildHighRiskOperationWarning(label, ep)) return;
    const confirmed = await new Promise<boolean>(resolve => {
      showAlert(replacementWarning(ep, script), {
        title: label,
        type: "warning",
        showCancel: true,
        confirmText: td(script ? "继续解析" : "继续生成"),
        cancelText: td("取消"),
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    signal.throwIfAborted();
    if (!confirmed || activeRun.current?.signal.aborted) {
      throw new OperationDeclined(td(script ? "已取消重新解析。" : "已取消重新生成分镜。"));
    }
    if (ep !== episodeRef.current) throw new Error(t("studio:tasks.changed"));
  };

  const withDestructiveApproval = (
    previous: WorkspaceEpisode,
    next: WorkspaceEpisode,
    reason: string,
  ): WorkspaceEpisode => {
    const assessment = assessDestructiveEpisodeChange(previous, next);
    if (!assessment.requiresConfirmation) return next;
    return {
      ...next,
      destructiveChangeApproval: createDestructiveChangeApproval(
        assessment.fingerprint,
        reason,
      ),
    };
  };

  // Media requests already submitted can finish. If preparation or a retry is
  // stopped, unwind just its transient "generating" marker, not earlier results.
  const beginMediaStep = (runSignal: AbortSignal, start: () => void) => {
    runSignal.throwIfAborted();
    const snapshot = episodeRef.current;
    start();
    const applied = episodeRef.current;
    return () => {
      signal.throwIfAborted();
      if (!runSignal.aborted) return;
      const restored = revertAgentChanges(episodeRef.current, { snapshot, applied });
      if (restored) updateEpisodeSafe(() => restored);
      runSignal.throwIfAborted();
    };
  };

  const applyShotQuality = (
    shot: Shot,
    scriptData: WorkspaceEpisode["scriptData"],
  ): Shot => ({
    ...shot,
    qualityAssessment: assessShotQuality(shot, scriptData),
  });

  const updateShot = (shotId: string, transform: (shot: Shot) => Shot) => {
    updateEpisodeSafe(previous => updateShotWithSubtitleSync(previous, shotId,
      shot => applyShotQuality(transform(shot), previous.scriptData)));
  };

  const updateAsset = (
    type: "character" | "scene" | "prop",
    assetId: string,
    transform: (asset: any) => any,
  ) => {
    updateEpisodeSafe((prev) => {
      if (!prev.scriptData) return prev;
      const nextData = cloneScriptData(prev.scriptData);
      if (type === "character") {
        nextData.characters = nextData.characters.map((item) =>
          compareIds(item.id, assetId) ? transform(item) : item,
        );
      } else if (type === "scene") {
        nextData.scenes = nextData.scenes.map((item) =>
          compareIds(item.id, assetId) ? transform(item) : item,
        );
      } else {
        nextData.props = (nextData.props || []).map((item) =>
          compareIds(item.id, assetId) ? transform(item) : item,
        );
      }
      return { ...prev, scriptData: nextData };
    });
  };

  const buildContextSummary = (): string => {
    const ep = episodeRef.current;
    const index = ep.shots.findIndex(shot => shot.id === contextShotId);
    return [buildDramaAgentContextSummary(projectRef.current, ep),
      index >= 0 && `Selected shot: ${getShotDisplayKey(contextShotId, index)} (id: ${contextShotId}, shotIndex: ${index + 1}). Scope edits to this shot unless explicitly requested otherwise.`,
    ].filter(Boolean).join("\n");
  };

  const buildCurrentScriptContext = (): string => {
    const ep = episodeRef.current;
    const rawScript = String(ep.rawScript || "").trim();
    const selectionSnapshot = loadScriptEditorSelection(ep.id);
    const selectedText = String(selectionSnapshot?.selectedText || "").trim();
    const selectionPreview =
      selectedText.length > 1200
        ? `${selectedText.slice(0, 1200)}...`
        : selectedText;
    if (!rawScript) {
      if (selectionPreview) {
        return [
          "当前单集还没有保存完整剧本文本，但编辑器里存在一段当前选中的剧本片段。",
          "如果用户正在讨论这段内容，可直接基于这段片段继续。",
          "<selected_script_segment>",
          selectionPreview,
          "</selected_script_segment>",
        ].join("\n");
      }
      return "当前单集还没有保存剧本文本。只有在 rawScript 为空时，才需要用户重新提供剧本。";
    }

    const lineCount = rawScript.split(/\r?\n/).length;
    const totalChars = rawScript.length;
    const shouldTruncate =
      totalChars >
      SCRIPT_CONTEXT_HEAD_CHARS + SCRIPT_CONTEXT_TAIL_CHARS + 120;
    const truncatedChars = shouldTruncate
      ? totalChars - SCRIPT_CONTEXT_HEAD_CHARS - SCRIPT_CONTEXT_TAIL_CHARS
      : 0;
    const scriptExcerpt = shouldTruncate
      ? [
          rawScript.slice(0, SCRIPT_CONTEXT_HEAD_CHARS),
          `...[中间省略 ${truncatedChars} 字，前端执行工具时仍可访问完整剧本文本]...`,
          rawScript.slice(-SCRIPT_CONTEXT_TAIL_CHARS),
        ].join("\n\n")
      : rawScript;

    return [
      "当前单集的剧本文本已经保存在应用状态中。",
      "只要本段不为空，就不要再让用户重复粘贴剧本；如需继续生产，可直接基于当前 rawScript 规划或调用工具。",
      `剧本规模：${totalChars} 字符 / ${lineCount} 行`,
      ep.scriptData?.title
        ? `剧本标题：${ep.scriptData.title}`
        : ep.title
          ? `当前标题：${ep.title}`
          : null,
      ep.scriptData?.logline
        ? `故事梗概：${ep.scriptData.logline}`
        : null,
      selectionPreview
        ? `编辑器当前选中了 ${selectedText.length} 字，可优先参考这段片段。`
        : null,
      shouldTruncate
        ? "下面提供剧本文本的头尾摘录，避免上下文过长；本地工具执行时仍会使用完整 rawScript。"
        : "下面是当前单集保存的完整剧本文本。",
      "<script_text>",
      scriptExcerpt,
      "</script_text>",
      selectionPreview ? "<selected_script_segment>" : null,
      selectionPreview || null,
      selectionPreview ? "</selected_script_segment>" : null,
    ]
      .filter((line): line is string => !!line)
      .join("\n");
  };

  const updateProjectMemoryState = (
    transform: (prev: DramaAgentMemory) => DramaAgentMemory,
  ): DramaAgentMemory => {
    const previousMemory = memoryRef.current;
    const transformed = transform(previousMemory);
    const next = {
      ...transformed,
      updatedAt: Date.now(),
    };
    memoryRef.current = next;
    setProjectMemory(next);
    // Persist the Brief on the episode as the production source of truth.
    // localStorage remains a session cache for conversation/bible data only.
    if (previousMemory.brief === next.brief) return next;
    const previousBrief = episodeRef.current.contentBrief || episodeRef.current.scriptData?.contentBrief || projectRef.current?.contentBrief || {};
    const nextBrief = {
      ...previousBrief,
      ...next.brief,
    };
    const briefDecisionKeys: Array<keyof ContentBrief> = [
      'audience', 'audiencePainPoint', 'topicPositioning', 'platform',
      'platformGoal', 'targetDuration', 'aspectRatio', 'styleReference',
      'characterCountGoal', 'dubbingLanguage', 'rhythmGoal', 'hookStrategy',
      'emotionGoal', 'budgetTier', 'complianceLevel', 'complianceNotes',
    ];
    const briefChanged = briefDecisionKeys.some((key) =>
      String(previousBrief[key] ?? '') !== String(nextBrief[key] ?? '')
    );
    if (!briefChanged) return next;
    const formalBrief: ContentBrief = {
      ...nextBrief,
      version: (previousBrief.version || 0) + 1,
      updatedAt: Date.now(),
    };
    const currentEpisode = episodeRef.current;
    analyzeRunIdRef.current += 1;
    const nextEpisode: WorkspaceEpisode = {
      ...currentEpisode,
      contentBrief: formalBrief,
      scriptData: currentEpisode.scriptData
        ? { ...currentEpisode.scriptData, contentBrief: formalBrief }
        : currentEpisode.scriptData,
    };
    const projectUpdates: Partial<SeriesProject> = { contentBrief: formalBrief };
    const currentSeriesProject = projectRef.current;
    if (currentSeriesProject) {
      const persistenceRevision = briefPersistenceRevisionRef.current + 1;
      briefPersistenceRevisionRef.current = persistenceRevision;
      void persistEpisodeAndProject(
        currentSeriesProject.id,
        projectUpdates,
        nextEpisode,
      ).then(({ project: persistedProject, episode: persistedEpisode }) => {
        if (
          briefPersistenceRevisionRef.current !== persistenceRevision ||
          episodeRef.current.id !== persistedEpisode.id ||
          projectRef.current?.id !== persistedProject.id
        ) return;
        updateEpisodeSafe((latestEpisode) => ({
          ...latestEpisode,
          contentBrief: persistedEpisode.contentBrief,
          scriptData: latestEpisode.scriptData
            ? {
                ...latestEpisode.scriptData,
                contentBrief: persistedEpisode.scriptData?.contentBrief,
              }
            : latestEpisode.scriptData,
        }));
        updateSeriesProjectState?.({
          contentBrief: persistedProject.contentBrief,
        });
      }).catch(async (error) => {
        console.error('Failed to persist Agent Brief atomically:', error);
        if (
          briefPersistenceRevisionRef.current === persistenceRevision &&
          episodeRef.current.id === nextEpisode.id &&
          projectRef.current?.id === currentSeriesProject.id
        ) {
          try {
            const [persistedEpisode, persistedProject] = await Promise.all([
              loadEpisode(nextEpisode.id),
              loadSeriesProject(currentSeriesProject.id),
            ]);
            if (
              briefPersistenceRevisionRef.current === persistenceRevision &&
              episodeRef.current.id === nextEpisode.id &&
              projectRef.current?.id === currentSeriesProject.id
            ) {
              if (persistedEpisode) {
                updateEpisodeSafe((latestEpisode) => ({
                  ...latestEpisode,



                  contentBrief: persistedEpisode.contentBrief,
                  scriptData: latestEpisode.scriptData
                    ? {
                        ...latestEpisode.scriptData,
                        contentBrief: persistedEpisode.scriptData?.contentBrief,
                      }
                    : latestEpisode.scriptData,
                }));
              }
              if (persistedProject) {
                updateSeriesProjectState?.({
                  contentBrief: persistedProject.contentBrief,

                });
              }
              const persistedBrief = persistedEpisode?.contentBrief || persistedProject?.contentBrief;
              const restoredMemory: DramaAgentMemory = {
                ...memoryRef.current,
                brief: {
                  ...memoryRef.current.brief,
                  ...Object.fromEntries(briefDecisionKeys.map((key) => [key, persistedBrief?.[key]])),
                },
                updatedAt: Date.now(),
              };
              memoryRef.current = restoredMemory;
              setProjectMemory(restoredMemory);
            }
          } catch (reloadError) {
            console.error('Failed to reload persisted Brief after save failure:', reloadError);
          }
        }
        showAlert('Agent Brief 保存失败，请重试。', { type: 'error' });
      });
      return next;
    }
    memoryRef.current = previousMemory;
    setProjectMemory(previousMemory);
    showAlert('Agent Brief 保存失败：项目尚未加载。', { type: 'error' });
    return previousMemory;
  };
  const getProductionContentContext = (ep: WorkspaceEpisode) => {
    const brief = ep.contentBrief || ep.scriptData?.contentBrief || project?.contentBrief;
    return { brief, preflightReport: runStoryPreflight(ep.rawScript || '', brief) };
  };

  const getActionLabel = (type: string) => td(actionLabels[type] || type);
  const fieldNames = (fields: string[]) => fields.map(key => {
    const label = fieldLabels[key] || (/character/i.test(key) ? "角色" : /prop/i.test(key) ? "道具" : key);
    return td(label);
  }).join(i18n.language.startsWith("en") ? ", " : "、");

  const buildAgentInput = (
    userText: string,
    iterations: AgentLoopIteration[],
    previousProposal?: string,
  ): string => {
    const recent = messagesRef.current;
    const last = recent.at(-1);
    const prior = last?.role === "user" && last.content === userText ? recent.slice(0, -1) : recent;
    return [
      "<product_capabilities>", buildDramaAgentProductCapabilitySummary(), "</product_capabilities>",
      "<project_context>", buildContextSummary(), "</project_context>",
      "<current_script_text>", buildCurrentScriptContext(), "</current_script_text>",
      "<project_memory>", buildDramaAgentMemorySummary(memoryRef.current), "</project_memory>",
      "<conversation>", conversationContext(prior) || "None", "</conversation>",
      previousProposal && `<superseded_proposal>旧方案未执行，按最新要求重新考虑，不可视作授权：${previousProposal}</superseded_proposal>`,
      "<tool_history>", toolHistoryContext(iterations) || "None", "</tool_history>",
      iterations.length && "依据上面的真实结果继续，目标已达成就简短总结，不要重复申请。",
      `User: ${userText}`,
    ].filter(Boolean).join("\n");
  };

  const buildDramaAgentModelConfig = () => {
    const activeModel = getActiveChatModel();
    if (!activeModel) {
      throw new ApiKeyError("Chat model is not configured.");
    }

    const apiKey = getApiKeyForModel(activeModel.id);
    if (!apiKey) {
      throw new ApiKeyError("API key is missing.");
    }

    return {
      apiBase: getApiBaseUrlForModel(activeModel.id),
      apiKey,
      endpoint: activeModel.endpoint || "/v1/chat/completions",
      model: activeModel.apiModel || activeModel.id,
    };
  };

  const appendMessage = (message: AgentMessage) => {
    if (signal.aborted) return;
    messagesRef.current = [...messagesRef.current, message];
    setMessages(messagesRef.current);
  };

  const reply = (content: string, tone: AgentMessage["tone"] = "info") =>
    appendMessage({ id: createMessageId(), role: "assistant", content, tone });

  const resetConversation = async (all: boolean) => {
    if (activeRun.current || restoring || isResettingKodeSessions) return false;
    setIsResettingKodeSessions(true);
    try {
      await resetKodeSessionsRequest(all ? { prefix: `${clientScope}-drama-` } : { agentId: dramaAgentId });
      if (all) clearDramaAgentMessagesForScope(clientScope);
      else if (!saveDramaAgentEpisodeMessages(episodeMessageKey, [])) throw new Error(td("清理失败"));
      if (signal.aborted) return false;
      messagesRef.current = [];
      setMessages([]);
      setPendingApproval(null);
      setChangeSets([]);
      return true;
    } catch (error) {
      showAlert(handleApiError(error), { type: "error", title: td("清理失败") });
      return false;
    } finally {
      setIsResettingKodeSessions(false);
    }
  };

  const handleApiError = (error: any): string => {
    if (error instanceof ApiKeyError) {
      onShowModelConfig?.();
      return td("请先在模型配置中设置可用的对话模型和密钥。");
    }
    const message =
      typeof error?.message === "string" ? error.message : "Request failed";
    return message;
  };

  const maybeHandleAccountSetupError = (error: any): boolean => {
    const guideKind = getAccountSetupGuideKindForError(error);
    if (!guideKind) {
      return false;
    }

    const targetTab = getAccountSetupTargetTab(guideKind);
    const confirmText =
      targetTab === "billing"
        ? td("去充值")
        : targetTab === "tokens"
          ? td("去创建令牌")
          : td("去账户中心");

    showAlert(
      guideKind === "insufficient-quota"
        ? td("当前账户余额不足或未配置可用订阅，继续生成会失败。请先前往账户中心充值或开通订阅，到账后再返回继续生成。")
        : td("当前项目还没有可用的 API Key。请先去账户中心充值，创建令牌并设为项目 Key，然后再回来生成。"),
      {
        title:
          guideKind === "insufficient-quota"
            ? td("当前额度不足")
            : td("生成前需要先完成账户准备"),
        type: "warning",
        showCancel: true,
        confirmText,
        cancelText: td("稍后"),
        onConfirm: () =>
          navigate(`/account?tab=${targetTab}&intent=setup-generation`),
      },
    );

    return true;
  };

  const resolveShotTargets = (params?: AgentAction["params"]) =>
    resolveDramaShotTargets(episodeRef.current.shots, params, contextShotId);

  const approvalTargets = ({ type, params }: AgentAction): Shot[] => {
    if (["inspect_shots", "edit_shot", "generate_keyframes", "generate_nine_grid", "generate_video", "auto_production", "generate_dubbing"].includes(type)) {
      return resolveShotTargets(params);
    }
    return [];
  };

  const ensureStringArray = (value: unknown): string[] => {
    if (Array.isArray(value)) {
      return value.map((item) => String(item || "").trim()).filter(Boolean);
    }
    if (typeof value === "string" && value.trim()) {
      return [value.trim()];
    }
    return [];
  };

  const resolveAssetTargets = (params?: AgentAction["params"]): AssetTarget[] => {
    const data = episodeRef.current.scriptData;
    if (!data || !params) return [];
    const assets: AssetTarget[] = params.assetType === "character" ? data.characters
      : params.assetType === "scene" ? data.scenes : params.assetType === "prop" ? data.props || [] : [];
    const ids = ensureStringArray(params.assetIds ?? params.assetId);
    const names = ensureStringArray(params.assetNames ?? params.assetName).map(normalizeKey);
    if (params.scope === "all") return ids.length || names.length ? [] : assets;
    if (ids.length) {
      const matches = assets.filter(item => ids.includes(String(item.id)));
      return matches.length === new Set(ids).size ? matches : [];
    }
    // A short name can be a substring of several characters' names. Never
    // expand one name into multiple edits or billable images.
    const label = (asset: AssetTarget) => normalizeKey("location" in asset ? asset.location : asset.name);
    const matches = new Set<AssetTarget>();
    for (const name of names) {
      if (!name) return [];
      const exact = assets.filter(asset => label(asset) === name);
      const candidates = exact.length ? exact : assets.filter(asset => label(asset).includes(name));
      if (candidates.length !== 1) return [];
      matches.add(candidates[0]);
    }
    return assets.filter(asset => matches.has(asset));
  };

  const bindAssetTargets = (action: AgentAction): AgentAction => {
    if (action.type !== "edit_asset" && action.type !== "generate_asset_images") return action;
    const { assetId, assetName, assetNames, ...params } = action.params;
    const assetIds = resolveAssetTargets(action.params).map(asset => asset.id);
    return { ...action, params: { ...params, scope: "ids", assetIds } };
  };

  const normalizeAssetType = (value: unknown): AssetType | null => {
    if (value === "character" || value === "scene" || value === "prop") {
      return value;
    }
    return null;
  };

  const resolveRequestedAssetTypes = (
    params: Record<string, any> | undefined,
  ): AssetType[] => {
    const rawValues = [
      ...ensureStringArray(params?.assetTypes),
      ...ensureStringArray(params?.assetType),
    ];
    const types = rawValues
      .map(normalizeAssetType)
      .filter((value): value is AssetType => !!value);
    return types.length > 0 ? Array.from(new Set(types)) : ["character", "scene", "prop"];
  };

  const dedupeByKey = <T,>(
    items: T[],
    getKey: (item: T) => string,
  ): T[] => {
    const map = new Map<string, T>();
    items.forEach((item) => map.set(getKey(item), item));
    return Array.from(map.values());
  };

  const mergeRefLists = <T,>(
    current: T[],
    incoming: T[],
    getKey: (item: T) => string,
  ): T[] => dedupeByKey([...current, ...incoming], getKey);

  const resolveSceneIdByName = (sceneName: unknown): string | undefined => {
    const targetName = normalizeKey(String(sceneName || ""));
    const scenes = episodeRef.current.scriptData?.scenes || [];
    if (!targetName) return undefined;
    return scenes.find((scene) =>
      normalizeKey(scene.location).includes(targetName),
    )?.id;
  };

  const resolveCharacterIds = (
    characterIds: unknown,
    characterNames: unknown,
  ): string[] | undefined => {
    const explicitIds = ensureStringArray(characterIds);
    if (explicitIds.length > 0) return explicitIds;

    const names = ensureStringArray(characterNames).map(normalizeKey);
    if (names.length === 0) return undefined;

    const characters = episodeRef.current.scriptData?.characters || [];
    const resolved = characters
      .filter((character) =>
        names.some(
          (name) => name && normalizeKey(character.name).includes(name),
        ),
      )
      .map((character) => character.id);
    return resolved.length > 0 ? resolved : undefined;
  };

  const resolvePropIds = (
    propIds: unknown,
    propNames: unknown,
  ): string[] | undefined => {
    const explicitIds = ensureStringArray(propIds);
    if (explicitIds.length > 0) return explicitIds;

    const names = ensureStringArray(propNames).map(normalizeKey);
    if (names.length === 0) return undefined;

    const props = episodeRef.current.scriptData?.props || [];
    const resolved = props
      .filter((prop) =>
        names.some((name) => name && normalizeKey(prop.name).includes(name)),
      )
      .map((prop) => prop.id);
    return resolved.length > 0 ? resolved : undefined;
  };

  const resolvePromptTemplatePath = (
    path: unknown,
    query: unknown,
  ): { path: PromptTemplatePath; title: string } => {
    const config = resolvePromptTemplateConfig(
      episodeRef.current.promptTemplateOverrides,
    );
    const allFields = searchPromptTemplateFields(config, "");
    const rawPath = String(path || "").trim();
    if (rawPath) {
      const exact = allFields.find((field) => field.path === rawPath);
      if (!exact) {
        throw new Error(`未找到模板字段：${rawPath}`);
      }
      return { path: exact.path, title: exact.title };
    }

    const rawQuery = String(query || "").trim();
    if (!rawQuery) {
      throw new Error("请提供模板字段 path 或 query");
    }

    const exactMatch = allFields.find(
      (field) =>
        field.title === rawQuery ||
        field.path === rawQuery ||
        normalizeKey(field.title) === normalizeKey(rawQuery),
    );
    if (exactMatch) {
      return { path: exactMatch.path, title: exactMatch.title };
    }

    const matches = searchPromptTemplateFields(config, rawQuery);
    if (matches.length === 0) {
      throw new Error(`未找到匹配的模板字段：${rawQuery}`);
    }
    if (matches.length > 1) {
      throw new Error(
        `模板字段不够明确，请改说更具体一点。可选：${matches
          .slice(0, 5)
          .map((item) => item.title)
          .join("、")}`,
      );
    }
    return { path: matches[0].path, title: matches[0].title };
  };

  const formatPreviewValue = (value: unknown, maxChars = 56): string => {
    if (value === null || value === undefined) return td("未设置");
    if (Array.isArray(value)) {
      const joined = value
        .map((item) => String(item || "").trim())
        .filter(Boolean)
        .join("、");
      if (!joined) return td("未设置");
      return joined.length > maxChars
        ? `${joined.slice(0, maxChars - 3)}...`
        : joined;
    }
    const text = typeof value === "object" ? JSON.stringify(value) : String(value).trim();
    if (!text) return td("未设置");
    return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
  };

  const getShotLabel = (shot: Shot): string => {
    const index = episodeRef.current.shots.findIndex(
      (item) => item.id === shot.id,
    );
    return index >= 0 ? td("镜头 {{number}}", { number: getShotDisplayKey(shot.id, index) }) : shot.id;
  };

  const mergeRisk = (risks: AgentChangeRisk[]): AgentChangeRisk => {
    if (risks.some((risk) => risk === "high")) return "high";
    if (risks.some((risk) => risk === "medium")) return "medium";
    return "low";
  };

  const buildScriptChangePreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const ep = episodeRef.current;
    const changes = readScriptEdits(params);
    const changedFields = Object.keys(changes);
    const details: string[] = [];
    const pushDiff = (
      label: string,
      beforeValue: unknown,
      afterValue: unknown,
    ) => {
      if (
        afterValue === undefined ||
        afterValue === null ||
        String(afterValue).trim() === ""
      )
        return;
      details.push(
        `${td(label)}: ${formatPreviewValue(beforeValue)} → ${formatPreviewValue(afterValue)}`,
      );
    };

    pushDiff("片名", ep.scriptData?.title || ep.title, changes.title);
    pushDiff("题材", ep.scriptData?.genre, changes.genre);
    pushDiff("故事梗概", ep.scriptData?.logline, changes.logline);
    pushDiff(
      "目标时长",
      ep.scriptData?.targetDuration || ep.targetDuration,
      changes.targetDuration,
    );
    pushDiff("语言", ep.scriptData?.language || ep.language, changes.language);
    pushDiff(
      "视觉风格",
      ep.scriptData?.visualStyle || ep.visualStyle,
      changes.visualStyle,
    );
    const script = typeof changes.rawScript === "string" ? changes.rawScript.trim() : "";
    const shouldReparse = params?.reparse === true || !!script;
    if (shouldReparse) {
      details.unshift(ep.scriptData || ep.shots.length
        ? replacementWarning(ep, true)
        : td("保存后，我会从故事里整理出角色和场景。"));
    }
    return {
      actionType: "edit_script",
      label: getActionLabel("edit_script"),
      summary: td("修改{{fields}}", { fields: fieldNames(changedFields) }),
      details, script,
      risk: shouldReparse && (ep.scriptData || ep.shots.length) ? "high" : "medium",
      usesCredits: shouldReparse,
      unavailable: !changedFields.length ? td("请告诉我要修改哪个部分。")
        : shouldReparse && !script && !ep.rawScript?.trim() ? td("还没有保存剧本。你想从哪个故事开始？")
        : !shouldReparse && !ep.scriptData && (changes.genre || changes.logline)
          ? td("需要先整理剧本。你想用这集的正文，还是刚才聊的故事？") : undefined,
    };
  };

  const buildShotChangePreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const targets = resolveShotTargets(params);
    const changes =
      params?.changes && typeof params.changes === "object"
        ? params.changes
        : {};
    const touchedFields = Object.keys(changes);
    const details: string[] = [];

    if (targets.length === 1) {
      const shot = targets[0];
      const before: Record<string, unknown> = {
        actionSummary: shot.actionSummary, dialogue: shot.dialogue, cameraMovement: shot.cameraMovement,
        shotSize: shot.shotSize, videoPrompt: shot.interval?.videoPrompt, videoModel: shot.videoModel,
        videoInputMode: shot.videoInputMode, startPrompt: shot.keyframes?.find(item => item.type === "start")?.visualPrompt,
        endPrompt: shot.keyframes?.find(item => item.type === "end")?.visualPrompt,
      };
      for (const field of touchedFields) {
        const value = formatPreviewValue(changes[field], 120);
        const diff = Object.hasOwn(before, field) ? `${formatPreviewValue(before[field])} → ${value}` : value;
        details.push(`${fieldNames([field])}: ${diff}`);
      }
    } else if (targets.length > 1) {
      details.push(targets.map(getShotLabel).join("、"));
      touchedFields.forEach(field => details.push(`${fieldNames([field])}: ${formatPreviewValue(changes[field], 120)}`));
    } else {
      details.push("当前预览未能定位镜头，执行时可能报未匹配错误");
    }

    const risk: AgentChangeRisk =
      targets.length >= 5 ||
      touchedFields.some((field) =>
        [
          "sceneId",
          "sceneName",
          "characterIds",
          "characterNames",
          "propIds",
          "propNames",
        ].includes(field),
      )
        ? "high"
        : targets.length > 1 ||
            touchedFields.length > 3 ||
            touchedFields.includes("videoPrompt")
          ? "medium"
          : "low";

    return {
      actionType: "edit_shot",
      unavailable: !touchedFields.length ? td("请告诉我要修改哪个部分。") : undefined,
      label: getActionLabel("edit_shot"),
      summary: td("修改{{target}}的{{fields}}", {
        target: targets.length === 1 ? getShotLabel(targets[0]) : td("{{count}} 个镜头", { count: targets.length }),
        fields: fieldNames(touchedFields) || td("内容"),
      }),
      details,
      risk,
    };
  };

  const buildAssetChangePreview = (
    actionType: "edit_asset" | "generate_asset_images",
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const assetType = params?.assetType as AssetType;
    const targets = resolveAssetTargets(params);
    if (!targets.length) {
      const message = td("没找到对应的角色、场景或道具。能告诉我名字吗？");
      return { actionType, label: getActionLabel(actionType), summary: message, unavailable: message, details: [], risk: "low" };
    }
    const targetNames = targets
      .map((item: any) => item.name || item.location || item.id)
      .filter(Boolean);
    const details: string[] = [
      td("目标{{type}} {{count}} 个{{suffix}}", {
        type: assetTypeLabels[assetType] || td("资产"),
        count: targets.length,
        suffix:
          targetNames.length > 0
            ? td("：{{names}}{{more}}", {
                names: targetNames.join("、"),
                more: "",
              })
            : "",
      }),
    ];

    if (actionType === "edit_asset") {
      const changes =
        params?.changes && typeof params.changes === "object"
          ? params.changes
          : {};
      const touchedFields = Object.keys(changes);
      details.push(
        td("修改字段：{{fields}}", {
          fields: fieldNames(touchedFields) || td("未设置"),
        }),
      );
      if (targets.length === 1) {
        const target: any = targets[0];
        const primaryLabel = assetType === "scene" ? "location" : "name";
        if (typeof changes[primaryLabel] === "string") {
          details.push(
            td(
              primaryLabel === "location"
                ? "名称/地点: {{before}} -> {{after}}"
                : "名称: {{before}} -> {{after}}",
              {
                before: formatPreviewValue(target[primaryLabel]),
                after: formatPreviewValue(changes[primaryLabel]),
              },
            ),
          );
        }
        if (typeof changes.visualPrompt === "string") {
          details.push(
            td("视觉提示词: {{before}} -> {{after}}", {
              before: formatPreviewValue(target.visualPrompt, 40),
              after: formatPreviewValue(changes.visualPrompt, 40),
            }),
          );
        }
      }
      return {
        actionType,
        label: getActionLabel(actionType),
        summary: td("修改 {{count}} 个{{type}}", {
          count: targets.length || 0,
          type: assetTypeLabels[assetType] || td("资产"),
        }),
        details,
        unavailable: touchedFields.length ? undefined : td("请告诉我要修改哪个部分。"),
        risk:
          targets.length >= 5 || Object.keys(changes).length > 4
            ? "medium"
            : "low",
      };
    }

    details.push(td("生成的图片会保存到对应的素材中。"));
    return {
      actionType,
      label: getActionLabel(actionType),
      summary: td("批量生成 {{count}} 个{{type}}参考图", {
        count: targets.length || 0,
        type: assetTypeLabels[assetType] || td("资产"),
      }),
      details,
      risk: targets.length >= 6 ? "high" : "medium",
    };
  };

  const buildAutoProductionBasePlan = (
    params: Record<string, any> | undefined,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }
    if ((ep.shots || []).length === 0) {
      throw new Error("当前还没有可执行自动生产的镜头。");
    }

    const scopedShots = resolveShotTargets(params);
    if (scopedShots.length === 0) {
      throw new Error("没有匹配到可执行自动生产的镜头。");
    }

    const aspectRatio = resolveRequestedAspectRatio(ep, params?.aspectRatio);
    const source = { ...ep, aspectRatio };
    const scope = params?.scope === "all" ? "episode" : "shots";
    let plan = buildAutoProductionPlan(source, scope, new Set(scopedShots.map(shot => shot.id)));

    if (params?.onlyRemaining) {
      const remainingShotIds = new Set(
        plan.shots
          .filter(
            (shotPlan) =>
              shotPlan.imageCountRemaining > 0 || shotPlan.videoCountRemaining > 0,
          )
          .map((shotPlan) => shotPlan.shotId),
      );
      if (remainingShotIds.size === 0) {
        throw new Error("当前范围内没有待补齐的镜头内容。");
      }
      plan = buildAutoProductionPlan(source, scope, remainingShotIds);
    }

    return { plan };
  };

  const buildAutoProductionPreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    try {
      const { plan } = buildAutoProductionBasePlan(params);
      const shotLabels = plan.shots.map((shot) => shot.shotLabel);
      const details = [
        td("镜头 {{number}}", { number: shotLabels.join("、").replace(/SHOT /g, "") }),
        `待补图片 ${plan.summary.remainingImageCount} 张，待补视频 ${plan.summary.remainingVideoCount} 条`,
        `默认比例：${plan.aspectRatio}`,
      ];
      if (params?.onlyRemaining) {
        details.push("仅处理当前范围内仍未完成的镜头");
      }
      details.push(td("下一步先核对预算，不会直接开始生成。"));
      return {
        actionType: "auto_production",
        label: getActionLabel("auto_production"),
        summary: td("自动制作 {{count}} 个镜头", { count: plan.shots.length }),
        unavailable: !plan.summary.remainingImageCount && !plan.summary.remainingVideoCount
          ? td("暂时没有需要生成的镜头。") : undefined,
        details,
        risk: "high",
      };
    } catch (error: any) {
      return {
        actionType: "auto_production",
        label: getActionLabel("auto_production"),
        summary: "自动生产计划无法建立",
        unavailable: error?.message || td("暂时没有需要生成的镜头。"),
        details: [error?.message || "当前范围内缺少可执行内容"],
        risk: "medium",
      };
    }
  };

  const buildSyncProjectAssetsPreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const ep = episodeRef.current;
    const currentProject = projectRef.current;
    const assetTypes = resolveRequestedAssetTypes(params);
    const mode = params?.mode === "all-linked" ? "all-linked" : "outdated";

    if (!currentProject || !ep.scriptData) {
      return {
        actionType: "sync_project_assets",
        label: getActionLabel("sync_project_assets"),
        summary: "无法同步项目资产",
        unavailable: td("当前没有需要同步的素材。"),
        details: ["当前缺少项目资产库或结构化剧本数据"],
        risk: "low",
      };
    }

    const details: string[] = [
      `同步模式：${mode === "all-linked" ? "全部已关联资产" : "仅同步过期资产"}`,
    ];
    let totalTargets = 0;

    if (assetTypes.includes("character")) {
      const syncState = checkCharacterSync(ep, currentProject);
      const linkedCount = (ep.scriptData.characters || []).filter(
        (item) => !!item.libraryId,
      ).length;
      const count = mode === "all-linked" ? linkedCount : syncState.outdatedRefs.length;
      totalTargets += count;
      details.push(
        `角色：${count} 个待同步${syncState.missingInLibrary.length > 0 ? `，${syncState.missingInLibrary.length} 个库内已缺失` : ""}`,
      );
    }
    if (assetTypes.includes("scene")) {
      const syncState = checkSceneSync(ep, currentProject);
      const linkedCount = (ep.scriptData.scenes || []).filter(
        (item) => !!item.libraryId,
      ).length;
      const count = mode === "all-linked" ? linkedCount : syncState.outdatedRefs.length;
      totalTargets += count;
      details.push(
        `场景：${count} 个待同步${syncState.missingInLibrary.length > 0 ? `，${syncState.missingInLibrary.length} 个库内已缺失` : ""}`,
      );
    }
    if (assetTypes.includes("prop")) {
      const syncState = checkPropSync(ep, currentProject);
      const linkedCount = (ep.scriptData.props || []).filter(
        (item) => !!item.libraryId,
      ).length;
      const count = mode === "all-linked" ? linkedCount : syncState.outdatedRefs.length;
      totalTargets += count;
      details.push(
        `道具：${count} 个待同步${syncState.missingInLibrary.length > 0 ? `，${syncState.missingInLibrary.length} 个库内已缺失` : ""}`,
      );
    }

    return {
      actionType: "sync_project_assets",
      label: getActionLabel("sync_project_assets"),
      summary: `同步 ${totalTargets} 个已关联项目资产`,
      unavailable: totalTargets ? undefined : td("当前没有需要同步的素材。"),
      details,
      risk: totalTargets >= 8 ? "medium" : "low",
    };
  };

  const buildGenerateDubbingPreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const targets = resolveShotTargets(params);
    const requestedText = String(params?.text || "").trim();
    const planned = targets.map(shot => resolveDubbingInput(episodeRef.current, shot, params));
    const dialogues = planned.filter(item => item.mode === 'dialogue').length;
    const completedCount = targets.filter(
      (shot) => shot.dubbing?.status === "completed" && !!shot.dubbing?.audioUrl,
    ).length;
    const details = [
      targets.map(getShotLabel).join("、"),
      ...(completedCount ? [td(params?.overwrite ? "将覆盖 {{count}} 段已有配音。" : "将跳过 {{count}} 段已有配音。", { count: completedCount })] : []),
      `对白 ${dialogues} 个，旁白 ${planned.length - dialogues} 个`,
      ...planned.map(({ voice }, index) => `${getShotLabel(targets[index])} · ${voice.modelId} · ${voice.voiceLabel || voice.voiceId}`),
    ];
    if (requestedText) {
      details.push(`固定配音文本：${formatPreviewValue(requestedText, 52)}`);
    }
    if (params?.modelId) {
      details.push(`指定模型：${formatPreviewValue(params.modelId)}`);
    }
    if (params?.voice) {
      details.push(`指定音色：${formatPreviewValue(params.voice)}`);
    }
    return {
      actionType: "generate_dubbing",
      label: getActionLabel("generate_dubbing"),
      summary: `为 ${targets.length || 0} 个镜头生成配音`,
      details,
      risk: targets.length >= 8 ? "high" : "medium",
    };
  };

  const buildMatchProjectAssetsPreview = (
    params: Record<string, any> | undefined,
  ): AgentActionPreview => {
    const ep = episodeRef.current;
    const currentProject = projectRef.current;
    const assetTypes = resolveRequestedAssetTypes(params);

    if (!currentProject || !ep.scriptData) {
      return {
        actionType: "match_project_assets",
        label: getActionLabel("match_project_assets"),
        summary: "无法匹配项目资产",
        unavailable: td("当前未发现可复用的项目资产匹配"),
        details: ["当前缺少项目资产库或结构化剧本数据"],
        risk: "low",
      };
    }

    const matches = findAssetMatches(ep.scriptData, currentProject);
    const candidateCounts = {
      character: matches.characters.filter(item => item.reuse && item.libraryAsset).length,
      scene: matches.scenes.filter(item => item.reuse && item.libraryAsset).length,
      prop: matches.props.filter(item => item.reuse && item.libraryAsset).length,
    };
    const selectedTotal = assetTypes.reduce(
      (sum, assetType) => sum + candidateCounts[assetType],
      0,
    );

    return {
      actionType: "match_project_assets",
      label: getActionLabel("match_project_assets"),
      summary:
        selectedTotal > 0
          ? td("预计复用 {{count}} 个项目资产", { count: selectedTotal })
          : td("当前未发现可复用的项目资产匹配"),
      details: assetTypes.map(
        (assetType) =>
          td("{{type}}：{{count}} 个候选匹配", {
            type: assetTypeLabels[assetType],
            count: candidateCounts[assetType],
          }),
      ),
      unavailable: selectedTotal ? undefined : td("当前未发现可复用的项目资产匹配"),
      risk: selectedTotal >= 6 ? "medium" : "low",
    };
  };

  const buildActionPreview = (action: AgentAction): AgentActionPreview => {
    const ep = episodeRef.current;

    if (action.type === "edit_script") {
      return buildScriptChangePreview(action.params);
    }
    if (action.type === "edit_shot") {
      return buildShotChangePreview(action.params);
    }
    if (
      action.type === "edit_asset" ||
      action.type === "generate_asset_images"
    ) {
      return buildAssetChangePreview(action.type, action.params);
    }
    if (action.type === "analyze_script") {
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: td(ep.scriptData ? "重新整理剧本中的角色、场景和道具" : "从剧本中整理出角色、场景和道具"),
        details: ep.shots.length ? [replacementWarning(ep, true)] : [],
        unavailable: !ep.rawScript?.trim() ? td("还没有保存剧本。你想从哪个故事开始？") : undefined,
        risk: ep.scriptData || ep.shots.length > 0 ? "high" : "medium",
      };
    }
    if (action.type === "enrich_visuals") {
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: td("补全角色、场景和道具的外观描述"),
        details: [td("这一步只写描述，不生成图片。")],
        risk: "medium",
      };
    }
    if (action.type === "generate_shots") {
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: td(ep.shots.length ? "重新生成分镜" : "把剧本拆成分镜"),
        details: [
          `${td("目标时长")}: ${formatPreviewValue(action.params?.targetDuration || ep.targetDuration || ep.scriptData?.targetDuration)}`,
          ...(ep.shots.length ? [replacementWarning(ep, false)] : []),
        ],
        risk: ep.shots.length > 0 ? "high" : "medium",
      };
    }
    if (action.type === "generate_keyframes") {
      const targets = resolveShotTargets(action.params);
      const frameType = String(action.params?.frameType || "start");
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: `为 ${targets.length || 0} 个镜头生成${frameType === "both" ? "首尾帧" : frameType === "end" ? "尾帧" : "首帧"}`,
        details: [targets.map(getShotLabel).join("、")],
        risk: targets.length >= 6 ? "high" : "medium",
      };
    }
    if (action.type === "generate_nine_grid") {
      const targets = resolveShotTargets(action.params);
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: `为 ${targets.length || 0} 个镜头生成九宫格预演`,
        details: [
          targets.map(getShotLabel).join("、"),
          `面板数：${formatPreviewValue(action.params?.panelCount || "自动")}`,
          action.params?.autoImage === false
            ? "仅生成分镜面板，不直接出图"
            : "会继续输出九宫格图片",
        ],
        risk:
          targets.length >= 6 || action.params?.autoImage !== false
            ? "high"
            : "medium",
      };
    }
    if (action.type === "generate_video") {
      const targets = resolveShotTargets(action.params);
      const details = targets.map(shot => {
        const { duration, selectedModel } = videoSettings(shot, action.params);
        return `${getShotLabel(shot)} · ${duration}s · ${selectedModel}`;
      });
      return {
        actionType: action.type,
        label: getActionLabel(action.type),
        summary: td("生成 {{count}} 段视频", { count: targets.length }),
        details,
        risk: "high",
        unavailable: targets.some(shot => hasUnresolvedVideo(ep.id, shot.id)) ? t("studio:tasks.unresolved") : undefined,
      };
    }
    if (action.type === "auto_production") {
      return buildAutoProductionPreview(action.params);
    }
    if (action.type === "sync_project_assets") {
      return buildSyncProjectAssetsPreview(action.params);
    }
    if (action.type === "generate_dubbing") {
      return buildGenerateDubbingPreview(action.params);
    }
    if (action.type === "match_project_assets") {
      return buildMatchProjectAssetsPreview(action.params);
    }
    if (action.type === "edit_prompt_template") {
      const mode =
        String(action.params?.mode || "set").trim() === "clear"
          ? "clear"
          : "set";
      try {
        const resolvedField = resolvePromptTemplatePath(
          action.params?.path,
          action.params?.query,
        );
        return {
          actionType: action.type,
          label: getActionLabel(action.type),
          summary: `${mode === "clear" ? "清除" : "修改"}模板字段：${resolvedField.title}`,
          details: [
            t("stagePrompts:review.templateScope", { count: ep.shots.length }),
            mode === "clear"
              ? "会恢复该字段到默认模板值，影响后续生成"
              : `新值预览：${formatPreviewValue(action.params?.value, 48)}`,
          ],
          risk: "high",
        };
      } catch (error: any) {
        return {
          actionType: action.type,
          label: getActionLabel(action.type),
          summary: `${mode === "clear" ? "清除" : "修改"}提示词模板字段`,
          details: [],
          unavailable: error?.message || td("请告诉我要修改哪个模板。"),
          risk: "high",
        };
      }
    }

    return {
      actionType: action.type,
      label: getActionLabel(action.type),
      summary: `执行动作：${action.type}`,
      details: [],
      risk: "medium",
    };
  };

  const stripHumanExclusionTerms = (input?: string): string => {
    if (!input || typeof input !== "string") return "";
    const patterns: RegExp[] = [
      /\bperson\b/i,
      /\bpeople\b/i,
      /\bhuman\b/i,
      /\bman\b/i,
      /\bwoman\b/i,
      /\bchild\b/i,
      /\bfigure\b/i,
      /\bsilhouette\b/i,
      /\bcrowd\b/i,
      /\bpedestrian\b/i,
      /\bcharacter\b/i,
    ];
    return input
      .split(/[,;，；\n]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item) => !patterns.some((pattern) => pattern.test(item)))
      .join(", ");
  };

  const buildShotNegativePrompt = (
    shot: Shot,
    scriptData: WorkspaceEpisode["scriptData"],
    visualStyle: string,
  ): string => {
    const parts: string[] = [];
    const pushPrompt = (value?: string) => {
      if (!value || typeof value !== "string") return;
      const trimmed = value.trim();
      if (trimmed) parts.push(trimmed);
    };

    pushPrompt(getNegativePrompt(visualStyle));
    if (!scriptData) return parts.join(", ");

    const scene = findSceneByIdCompat(scriptData.scenes, shot.sceneId);
    const hasCharacters = (shot.characters?.length || 0) > 0;
    pushPrompt(
      hasCharacters
        ? stripHumanExclusionTerms(scene?.negativePrompt)
        : scene?.negativePrompt,
    );

    if (shot.characters?.length) {
      shot.characters.forEach((charId) => {
        const char = scriptData.characters.find(
          (c) => String(c.id) === String(charId),
        );
        if (!char) return;
        const variationId = shot.characterVariations?.[charId];
        const variation = variationId
          ? char.variations?.find((v) => v.id === variationId)
          : undefined;
        pushPrompt(variation?.negativePrompt || char.negativePrompt);
      });
    }

    if (shot.props?.length && scriptData.props) {
      shot.props.forEach((propId) => {
        const prop = scriptData.props?.find(
          (p) => String(p.id) === String(propId),
        );
        pushPrompt(prop?.negativePrompt);
      });
    }

    const deduped: string[] = [];
    const seen = new Set<string>();
    parts
      .flatMap((part) => part.split(/[,;，；\n]+/))
      .map((item) => item.trim())
      .filter(Boolean)
      .forEach((item) => {
        const key = item.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        deduped.push(item);
      });
    return deduped.slice(0, 80).join(", ");
  };

  // Persist production settings and the episode together. Record only the settings
  // this action actually wrote; undo must not restore a whole, stale project.
  const commitScript = async (
    next: WorkspaceEpisode, settings: Partial<SeriesProject>, runSignal: AbortSignal,
  ): Promise<ScriptProjectChange | undefined> => {
    runSignal.throwIfAborted();
    const current = projectRef.current;
    if (!current || current.id !== next.projectId) throw new Error(t("studio:tasks.changed"));
    const keys = (Object.keys(settings) as (keyof SeriesProject)[])
      .filter(key => JSON.stringify(current[key]) !== JSON.stringify(settings[key]));
    const pick = (source: Partial<SeriesProject>) => Object.fromEntries(keys.map(key => [key, source[key]]));
    const before = pick(current);
    const saved = await persistEpisodeAndProject(current.id, pick(settings), next, { expectedSettings: before, signal: runSignal });
    // Once committed, finish reflecting the transaction even if Stop was pressed in flight.
    signal.throwIfAborted();
    if (episodeRef.current.id !== next.id || projectRef.current?.id !== current.id) throw new Error(t("studio:tasks.changed"));
    const after = pick(saved.project);
    updateEpisodeSafe(() => saved.episode, keys.length ? after : undefined);
    return keys.length ? { projectId: current.id, before, after } : undefined;
  };

  const handleAnalyzeScript = async (runSignal: AbortSignal, edits: ScriptEdits = {}) => {
    const ep = episodeRef.current;
    const scriptText = edits.rawScript || ep.rawScript?.trim();
    if (!scriptText) throw new Error(td("还没有保存剧本。你想从哪个故事开始？"));
    const language = edits.language || ep.language || ep.scriptData?.language || "中文";
    const visualStyle = edits.visualStyle || ep.visualStyle || ep.scriptData?.visualStyle || "3d-animation";
    const targetDuration = edits.targetDuration || ep.targetDuration || ep.scriptData?.targetDuration || "60s";
    const model = ep.shotGenerationModel || ep.scriptData?.shotGenerationModel || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;
    const generationMode = ep.scriptGenerationMode || ep.scriptData?.sourceMode || "novel-to-storyboard";
    const aspectRatio = resolveRequestedAspectRatio(ep, ep.aspectRatio);
    const contentBrief: ContentBrief = { ...(ep.contentBrief || ep.scriptData?.contentBrief || projectRef.current?.contentBrief) };
    const preflightReport = runStoryPreflight(scriptText, contentBrief);
    const analyzeRunId = ++analyzeRunIdRef.current;
    await confirmHighRiskOperation(ep, true);
    runSignal.throwIfAborted();

    // Keep the draft private until parsing succeeds. Publishing it earlier lets
    // autosave pair a new script with the previous characters, shots and media.
    const structured = await parseScriptStructure(scriptText, language, model, {
      abortSignal: runSignal, generationMode, contentBrief, preflightReport,
    });
    runSignal.throwIfAborted();
    if (!structured.scenes?.length) throw new Error(td("没能从剧本中整理出场景，原来的内容没有改动。"));
    const latest = episodeRef.current;
    if (analyzeRunIdRef.current !== analyzeRunId || !sameProductionInputs(ep, latest) ||
      latest.shots !== ep.shots || latest.title !== ep.title) throw new Error(t("studio:tasks.changed"));

    const scriptData: ScriptData = {
      ...structured,
      ...(edits.title ? { title: edits.title } : {}),
      ...(edits.genre ? { genre: edits.genre } : {}),
      ...(edits.logline ? { logline: edits.logline } : {}),
      sourceMode: generationMode, language, visualStyle, targetDuration, shotGenerationModel: model,
      contentBrief, preflightReport,
    };
    const next = withDestructiveApproval(latest, {
      ...latest,
      ...(edits.rawScript && edits.rawScript !== latest.rawScript ? { stage: "script" as const } : {}),
      title: edits.title || latest.title, rawScript: scriptText, scriptGenerationMode: generationMode,
      language, visualStyle, targetDuration, aspectRatio, shotGenerationModel: model, contentBrief,
      scriptData, shots: [], isParsingScript: false, scriptGenerationCheckpoint: null,
      characterRefs: [], sceneRefs: [], propRefs: [],
    }, "drama-agent-analyze-script");
    const projectChange = await commitScript(next, {
      contentBrief, targetDuration, aspectRatio, visualStyle, ...(edits.language ? { language } : {}),
    }, runSignal);
    return {
      success: true, projectChange,
      summary: `已解析剧本：角色 ${scriptData.characters.length}，场景 ${scriptData.scenes.length}，道具 ${scriptData.props.length}。`,
    };
  };

  const handleEnrichVisuals = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }
    const language = String(
      params?.language || ep.scriptData.language || ep.language || "中文",
    );
    const visualStyle = String(
      params?.visualStyle ||
        ep.scriptData.visualStyle ||
        ep.visualStyle ||
        "3d-animation",
    );
    const model = String(
      params?.model ||
        ep.shotGenerationModel ||
        ep.scriptData.shotGenerationModel ||
        getActiveChatModel()?.id ||
        DEFAULT_CHAT_MODEL_ID,
    );
    const onlyMissing =
      params?.onlyMissing !== undefined ? !!params.onlyMissing : true;

    const enriched = await enrichScriptDataVisuals(
      ep.scriptData,
      model,
      visualStyle,
      language,
      {
        onlyMissing,
        abortSignal: runSignal,
      },
    );
    runSignal.throwIfAborted();
    if (!sameProductionInputs(ep, episodeRef.current)) throw new Error(t("studio:tasks.changed"));
    updateEpisodeSafe({ scriptData: enriched });
    return `已补全视觉提示词与美术方向（仅缺失：${onlyMissing ? "是" : "否"}）。`;
  };

  const handleGenerateShots = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }
    const model = String(
      params?.model ||
        ep.shotGenerationModel ||
        ep.scriptData.shotGenerationModel ||
        getActiveChatModel()?.id ||
        DEFAULT_CHAT_MODEL_ID,
    );
    const targetDuration = String(
      params?.targetDuration ||
        ep.targetDuration ||
        ep.scriptData.targetDuration ||
        "60s",
    );
    const language = String(
      params?.language || ep.scriptData.language || ep.language || "中文",
    );
    const visualStyle = String(
      params?.visualStyle ||
        ep.scriptData.visualStyle ||
        ep.visualStyle ||
        "3d-animation",
    );
    const generationMode =
      params?.scriptGenerationMode ||
      ep.scriptGenerationMode ||
      ep.scriptData.sourceMode ||
      "novel-to-storyboard";

    const { brief, preflightReport } = getProductionContentContext(ep);

    await confirmHighRiskOperation(ep, false);

    const nextScriptData: ScriptData = {
      ...ep.scriptData,
      sourceMode: generationMode,
      targetDuration,
      language,
      visualStyle,
      shotGenerationModel: model,
      contentBrief: brief,
      preflightReport,
    };

    runSignal.throwIfAborted();
    const shots = await generateShotList(nextScriptData, model, {
      abortSignal: runSignal,
      generationMode,
      enableQualityCheck: params?.enableQualityCheck !== false,
      reuseUnchangedScenes: !!params?.reuseUnchangedScenes,
      rawScript: ep.rawScript,
      previousScriptData: ep.scriptData,
      previousShots: ep.shots,
      promptTemplates,
    });

    runSignal.throwIfAborted();
    if (!shots.length) throw new Error(td("这次没有生成分镜，原来的内容没有改动。"));
    if (!sameProductionInputs(ep, episodeRef.current) || ep.shots !== episodeRef.current.shots) {
      throw new Error(t("studio:tasks.changed"));
    }
    updateEpisodeSafe((prev) =>
      withDestructiveApproval(
        prev,
        {
          ...prev,
          scriptGenerationMode: generationMode,
          scriptData: nextScriptData,
          shots,
          scriptGenerationCheckpoint: null,
        },
        "drama-agent-generate-shots",
      ),
    );
    return `已生成分镜 ${shots.length} 条。`;
  };

  const handleEditScript = async (params: AgentAction["params"], runSignal: AbortSignal) => {
    const ep = episodeRef.current;
    const edits = readScriptEdits(params);
    if (!Object.keys(edits).length) throw new Error(td("请告诉我要修改哪个部分。"));
    if (params.changes.rawScript !== undefined && !edits.rawScript) throw new Error("rawScript 不能为空。");
    if (params.changes.targetDuration !== undefined && (!edits.targetDuration || parseDurationToSeconds(edits.targetDuration) === null)) {
      throw new Error("目标时长格式无效，请填写如 60s、90 秒或 2 分钟。");
    }
    const summary = `已修改剧本字段：${fieldNames(Object.keys(edits))}。`;
    if (params.reparse === true || edits.rawScript) {
      const result = await handleAnalyzeScript(runSignal, edits);
      return { ...result, summary: summary + result.summary };
    }
    if (!ep.scriptData && (edits.genre || edits.logline)) {
      throw new Error(td("需要先整理剧本。你想用这集的正文，还是刚才聊的故事？"));
    }
    const settings = {
      ...(edits.language ? { language: edits.language } : {}),
      ...(edits.visualStyle ? { visualStyle: edits.visualStyle } : {}),
      ...(edits.targetDuration ? { targetDuration: edits.targetDuration } : {}),
    };
    const productionChanged = (Object.keys(settings) as (keyof typeof settings)[]).some(key => settings[key] !== ep[key]);
    const next: WorkspaceEpisode = {
      ...ep, ...settings, title: edits.title || ep.title,
      ...(productionChanged ? { stage: "script" as const, scriptGenerationCheckpoint: null, isParsingScript: false } : {}),
      scriptData: ep.scriptData ? {
        ...ep.scriptData, ...edits, ...(productionChanged ? { preflightReport: undefined } : {}),
      } : ep.scriptData,
    };
    if (productionChanged) {
      const projectChange = await commitScript(next, settings, runSignal);
      return { success: true, summary, projectChange };
    }
    updateEpisodeSafe(() => next);
    return summary;
  };

  const handleEditShot = async (params: Record<string, any> | undefined) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }

    const targets = resolveShotTargets(params);
    if (targets.length === 0) {
      throw new Error("没有匹配到要修改的镜头。");
    }

    const changes =
      params?.changes && typeof params.changes === "object"
        ? params.changes
        : {};
    if (Object.keys(changes).length === 0) {
      throw new Error("请提供要修改的镜头字段。");
    }

    const resolvedSceneId =
      typeof changes.sceneId === "string" && changes.sceneId.trim()
        ? changes.sceneId.trim()
        : resolveSceneIdByName(changes.sceneName);
    if (changes.sceneName && !resolvedSceneId) {
      throw new Error(`未找到场景：${changes.sceneName}`);
    }

    const replaceCharacterIds =
      changes.characterIds !== undefined || changes.characterNames !== undefined
        ? resolveCharacterIds(changes.characterIds, changes.characterNames)
        : undefined;
    if (
      (changes.characterIds !== undefined ||
        changes.characterNames !== undefined) &&
      !replaceCharacterIds
    ) {
      throw new Error("未找到要替换的角色。");
    }
    const addCharacterIds =
      changes.addCharacterIds !== undefined ||
      changes.addCharacterNames !== undefined
        ? resolveCharacterIds(
            changes.addCharacterIds,
            changes.addCharacterNames,
          )
        : undefined;
    if (
      (changes.addCharacterIds !== undefined ||
        changes.addCharacterNames !== undefined) &&
      !addCharacterIds
    ) {
      throw new Error("未找到要新增到镜头的角色。");
    }
    const removeCharacterIds =
      changes.removeCharacterIds !== undefined ||
      changes.removeCharacterNames !== undefined
        ? resolveCharacterIds(
            changes.removeCharacterIds,
            changes.removeCharacterNames,
          )
        : undefined;
    if (
      (changes.removeCharacterIds !== undefined ||
        changes.removeCharacterNames !== undefined) &&
      !removeCharacterIds
    ) {
      throw new Error("未找到要从镜头移除的角色。");
    }

    const replacePropIds =
      changes.propIds !== undefined || changes.propNames !== undefined
        ? resolvePropIds(changes.propIds, changes.propNames)
        : undefined;
    if (
      (changes.propIds !== undefined || changes.propNames !== undefined) &&
      !replacePropIds
    ) {
      throw new Error("未找到要替换的道具。");
    }
    const addPropIds =
      changes.addPropIds !== undefined || changes.addPropNames !== undefined
        ? resolvePropIds(changes.addPropIds, changes.addPropNames)
        : undefined;
    if (
      (changes.addPropIds !== undefined ||
        changes.addPropNames !== undefined) &&
      !addPropIds
    ) {
      throw new Error("未找到要新增到镜头的道具。");
    }
    const removePropIds =
      changes.removePropIds !== undefined ||
      changes.removePropNames !== undefined
        ? resolvePropIds(changes.removePropIds, changes.removePropNames)
        : undefined;
    if (
      (changes.removePropIds !== undefined ||
        changes.removePropNames !== undefined) &&
      !removePropIds
    ) {
      throw new Error("未找到要从镜头移除的道具。");
    }

    const touchFields = [
      typeof changes.actionSummary === "string" ? "actionSummary" : null,
      typeof changes.dialogue === "string" ? "dialogue" : null,
      typeof changes.cameraMovement === "string" ? "cameraMovement" : null,
      typeof changes.shotSize === "string" ? "shotSize" : null,
      resolvedSceneId ? "scene" : null,
      replaceCharacterIds || addCharacterIds || removeCharacterIds
        ? "characters"
        : null,
      replacePropIds || addPropIds || removePropIds ? "props" : null,
      typeof changes.startPrompt === "string" ? "startPrompt" : null,
      typeof changes.endPrompt === "string" ? "endPrompt" : null,
      typeof changes.videoPrompt === "string" ? "videoPrompt" : null,
      typeof changes.videoModel === "string" ? "videoModel" : null,
      typeof changes.videoInputMode === "string" ? "videoInputMode" : null,
    ].filter(Boolean);

    if (!touchFields.length) throw new Error(td("请告诉我要修改哪个部分。"));
    targets.forEach((target) => {
      updateShot(target.id, (shot) => {
        let next: Shot = { ...shot };

        if (
          typeof changes.actionSummary === "string" &&
          changes.actionSummary.trim()
        ) {
          next.actionSummary = changes.actionSummary.trim();
        }
        if (typeof changes.dialogue === "string") {
          next.dialogue = changes.dialogue.trim() || undefined;
        }
        if (
          typeof changes.cameraMovement === "string" &&
          changes.cameraMovement.trim()
        ) {
          next.cameraMovement = changes.cameraMovement.trim();
        }
        if (typeof changes.shotSize === "string") {
          next.shotSize = changes.shotSize.trim() || undefined;
        }
        if (resolvedSceneId) {
          next.sceneId = resolvedSceneId;
        }

        if (replaceCharacterIds || addCharacterIds || removeCharacterIds) {
          const baseIds = replaceCharacterIds
            ? [...replaceCharacterIds]
            : [...(next.characters || [])];
          const merged = Array.from(
            new Set([...(baseIds || []), ...(addCharacterIds || [])]),
          ).filter((id) => !(removeCharacterIds || []).includes(id));
          next.characters = merged;
          if (next.characterVariations) {
            next.characterVariations = Object.fromEntries(
              Object.entries(next.characterVariations).filter(([characterId]) =>
                merged.includes(characterId),
              ),
            );
          }
        }

        if (replacePropIds || addPropIds || removePropIds) {
          const baseIds = replacePropIds
            ? [...replacePropIds]
            : [...(next.props || [])];
          next.props = Array.from(
            new Set([...(baseIds || []), ...(addPropIds || [])]),
          ).filter((id) => !(removePropIds || []).includes(id));
        }

        const applyKeyframePrompt = (
          type: "start" | "end",
          promptText: string,
        ) => {
          const trimmedPrompt = promptText.trim();
          if (!trimmedPrompt) return;
          const existing = next.keyframes?.find((item) => item.type === type);
          const promptVersions = updatePromptWithVersion(
            existing?.visualPrompt,
            trimmedPrompt,
            existing?.promptVersions,
            "manual-edit",
            `Agent edit ${type} keyframe prompt`,
          );
          next = updateKeyframeInShot(next, type, {
            ...(existing ||
              createKeyframe(
                generateId(`kf-${next.id}-${type}`),
                type,
                trimmedPrompt,
              )),
            visualPrompt: trimmedPrompt,
            promptVersions,
          });
        };

        if (typeof changes.startPrompt === "string") {
          applyKeyframePrompt("start", changes.startPrompt);
        }
        if (typeof changes.endPrompt === "string") {
          applyKeyframePrompt("end", changes.endPrompt);
        }

        if (
          typeof changes.videoPrompt === "string" &&
          changes.videoPrompt.trim()
        ) {
          const trimmedPrompt = changes.videoPrompt.trim();
          const promptVersions = updatePromptWithVersion(
            next.interval?.videoPrompt,
            trimmedPrompt,
            next.interval?.promptVersions,
            "manual-edit",
            "Agent edit video prompt",
          );
          next.interval = next.interval
            ? {
                ...next.interval,
                videoPrompt: trimmedPrompt,
                videoPromptMode: "manual",
                promptVersions,
              }
            : {
                id: generateId(`int-${next.id}`),
                startKeyframeId:
                  next.keyframes.find((item) => item.type === "start")?.id ||
                  "",
                endKeyframeId:
                  next.keyframes.find((item) => item.type === "end")?.id || "",
                duration: 5,
                motionStrength: 5,
                videoPrompt: trimmedPrompt,
                videoPromptMode: "manual",
                promptVersions,
                status: "pending",
              };
        }

        if (
          typeof changes.videoModel === "string" &&
          changes.videoModel.trim()
        ) {
          next.videoModel = changes.videoModel.trim() as Shot["videoModel"];
        }
        if (
          changes.videoInputMode === "keyframes" ||
          changes.videoInputMode === "storyboard-grid"
        ) {
          next.videoInputMode = changes.videoInputMode;
          const shotAspectRatio = resolveRequestedAspectRatio(ep, undefined);
          next = changes.videoInputMode === "storyboard-grid"
            ? syncShotStoryboardGridStartFrame(
                next,
                next.nineGrid?.imageUrl,
                shotAspectRatio,
                { force: true }
              )
            : restoreSingleStartFrameFromHistory(next);
        }

        if (
          typeof changes.actionSummary === "string" ||
          typeof changes.dialogue === "string" ||
          typeof changes.cameraMovement === "string"
        ) {
          next = invalidateAutoVideoPrompt(next);
        }

        return next;
      });
    });

    return `已修改镜头 ${targets.length} 个：${fieldNames(touchFields)}。`;
  };

  const handleEditAsset = async (params: Record<string, any> | undefined) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }

    const assetType = String(params?.assetType || "").trim();
    if (!["character", "scene", "prop"].includes(assetType)) {
      throw new Error("assetType 必须是 character / scene / prop。");
    }

    const changes =
      params?.changes && typeof params.changes === "object"
        ? params.changes
        : {};
    if (Object.keys(changes).length === 0) {
      throw new Error("请提供要修改的资产字段。");
    }

    const targets = resolveAssetTargets(params);
    if (targets.length === 0) {
      throw new Error("没有匹配到要修改的资产。");
    }

    const touched = [
      typeof changes.name === "string" ? "name" : null,
      typeof changes.gender === "string" ? "gender" : null,
      typeof changes.age === "string" ? "age" : null,
      typeof changes.personality === "string" ? "personality" : null,
      typeof changes.coreFeatures === "string" ? "coreFeatures" : null,
      typeof changes.location === "string" ? "location" : null,
      typeof changes.time === "string" ? "time" : null,
      typeof changes.atmosphere === "string" ? "atmosphere" : null,
      typeof changes.category === "string" ? "category" : null,
      typeof changes.description === "string" ? "description" : null,
      typeof changes.visualPrompt === "string" ? "visualPrompt" : null,
      typeof changes.negativePrompt === "string" ? "negativePrompt" : null,
    ].filter(Boolean);

    if (!touched.length) throw new Error(td("请告诉我要修改哪个部分。"));
    targets.forEach((asset: any) => {
      updateAsset(
        assetType as "character" | "scene" | "prop",
        asset.id,
        (item: any) => {
          const next = { ...item };

          if (assetType === "character") {
            if (typeof changes.name === "string" && changes.name.trim())
              next.name = changes.name.trim();
            if (typeof changes.gender === "string")
              next.gender = changes.gender.trim();
            if (typeof changes.age === "string") next.age = changes.age.trim();
            if (typeof changes.personality === "string")
              next.personality = changes.personality.trim();
            if (typeof changes.coreFeatures === "string")
              next.coreFeatures = changes.coreFeatures.trim();
          }
          if (assetType === "scene") {
            if (typeof changes.location === "string" && changes.location.trim())
              next.location = changes.location.trim();
            if (typeof changes.time === "string")
              next.time = changes.time.trim();
            if (typeof changes.atmosphere === "string")
              next.atmosphere = changes.atmosphere.trim();
          }
          if (assetType === "prop") {
            if (typeof changes.name === "string" && changes.name.trim())
              next.name = changes.name.trim();
            if (typeof changes.category === "string")
              next.category = changes.category.trim();
            if (typeof changes.description === "string")
              next.description = changes.description.trim();
          }

          if (typeof changes.visualPrompt === "string") {
            const trimmed = changes.visualPrompt.trim();
            next.visualPrompt = trimmed || undefined;
            next.promptVersions = updatePromptWithVersion(
              item.visualPrompt,
              trimmed,
              item.promptVersions,
              "manual-edit",
              "Agent edit asset prompt",
            );
          }
          if (typeof changes.negativePrompt === "string") {
            next.negativePrompt = changes.negativePrompt.trim() || undefined;
          }

          return next;
        },
      );
    });

    return `已修改 ${targets.length} 个${assetType === "character" ? "角色" : assetType === "scene" ? "场景" : "道具"}：${fieldNames(touched)}。`;
  };

  const handleEditPromptTemplate = async (
    params: Record<string, any> | undefined,
  ) => {
    const resolvedField = resolvePromptTemplatePath(
      params?.path,
      params?.query,
    );
    const mode =
      String(params?.mode || "set").trim() === "clear" ? "clear" : "set";

    if (mode === "clear") {
      updateEpisodeSafe((prev) => ({
        ...prev,
        promptTemplateOverrides: removePromptTemplateOverride(
          prev.promptTemplateOverrides,
          resolvedField.path,
        ),
      }));
      return `已清除模板字段：${resolvedField.title}。`;
    }

    const value = String(params?.value || "").trim();
    if (!value) {
      throw new Error("模板内容不能为空。");
    }

    updateEpisodeSafe((prev) => ({
      ...prev,
      promptTemplateOverrides: setPromptTemplateOverride(
        prev.promptTemplateOverrides,
        resolvedField.path,
        value,
      ),
    }));
    return `已更新模板字段：${resolvedField.title}。`;
  };

  const handleGenerateAssetImages = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }
    const assetType = String(params?.assetType || "").trim();
    if (!["character", "scene", "prop"].includes(assetType)) {
      throw new Error("资产类型必须是 character / scene / prop。");
    }
    const language = getProjectLanguage(ep.language, ep.scriptData.language);
    const visualStyle = getProjectVisualStyle(
      ep.visualStyle,
      ep.scriptData.visualStyle,
    );
    const genre = ep.scriptData.genre || "通用";
    const model =
      ep.shotGenerationModel ||
      ep.scriptData.shotGenerationModel ||
      getActiveChatModel()?.id ||
      DEFAULT_CHAT_MODEL_ID;
    const aspectRatio = resolveRequestedAspectRatio(ep, params?.aspectRatio);
    const shapeReferenceStyleInstruction = `\n\nREFERENCE RULES: Use provided reference image ONLY for shape/silhouette/proportions/composition anchors. Do NOT copy the reference image's color grading, texture treatment, lighting style, or rendering medium.\nSTYLE LOCK: Final output MUST match the current project visual style (${visualStyle}).`;

    const targets = resolveAssetTargets(params);
    if (targets.length === 0) {
      throw new Error("未匹配到需要生成的资产。");
    }

    let successCount = 0;
    let failedCount = 0;
    let hasShownError = false;
    for (const asset of targets) {
      if (runSignal.aborted) break;
      const checkStopped = beginMediaStep(runSignal, () => updateAsset(assetType as any, asset.id, item => ({
        ...item, status: "generating",
      })));

      try {
        let visualPrompt = String((asset as any).visualPrompt || "").trim();
        let negativePrompt = String((asset as any).negativePrompt || "").trim();
        if (!visualPrompt) {
          const prompts = await generateVisualPrompts(
            assetType as any,
            asset as any,
            genre,
            model,
            visualStyle,
            language,
            ep.scriptData.artDirection,
            undefined,
            runSignal,
          );
          runSignal.throwIfAborted();
          visualPrompt = prompts.visualPrompt;
          negativePrompt = prompts.negativePrompt;
        }

        const regionalPrefix =
          assetType === "character" || assetType === "scene"
            ? getRegionalPrefix(language, assetType)
            : "";
        let enhancedPrompt = `${regionalPrefix}${visualPrompt}`;
        const referenceImages: string[] = [];
        let hasTurnaround = false;
        let hasThreeView = false;
        let shapeReferenceImage: string | undefined;

        if (assetType === "character") {
          shapeReferenceImage = (asset as any).shapeReferenceImage;
          if (shapeReferenceImage) {
            referenceImages.push(shapeReferenceImage);
          } else {
            const currentReferenceImage = (asset as any).referenceImage;
            if (currentReferenceImage) {
              referenceImages.push(currentReferenceImage);
              hasTurnaround =
                (asset as any).turnaround?.status === "completed" &&
                (asset as any).turnaround?.imageUrl === currentReferenceImage;
              hasThreeView =
                (asset as any).threeView?.status === "completed" &&
                (asset as any).threeView?.imageUrl === currentReferenceImage;
            }
          }
        } else if (assetType === "scene" || assetType === "prop") {
          shapeReferenceImage = (asset as any).shapeReferenceImage;
          if (shapeReferenceImage) {
            referenceImages.push(shapeReferenceImage);
          }
        }

        if (assetType === "scene") {
          enhancedPrompt +=
            ". IMPORTANT: This is a pure environment/background scene with absolutely NO people, NO human figures, NO characters, NO silhouettes, NO crowds - empty scene only.";
        }

        if (assetType === "prop") {
          enhancedPrompt +=
            ". IMPORTANT: This is a standalone prop/item shot with absolutely NO people, NO human figures, NO characters - object only on clean/simple background.";
        }

        if (shapeReferenceImage) {
          enhancedPrompt += shapeReferenceStyleInstruction;
        }

        if (
          assetType === "character" &&
          referenceImages.length > 0 &&
          !shapeReferenceImage
        ) {
          enhancedPrompt +=
            "\n\nIMPORTANT IDENTITY LOCK: Use the provided references as the same character identity anchor. Keep face, hairstyle, body proportions, outfit materials, and signature accessories consistent. Do NOT redesign this character.";
          if (hasTurnaround) {
            enhancedPrompt +=
              " If a 3x3 turnaround sheet is included, prioritize the panel that matches the camera angle and preserve angle-specific details.";
          }
          if (hasThreeView) {
            enhancedPrompt +=
              " If a three-view sheet is included, use its front, side, back, and portrait views to preserve silhouette, outfit structure, and identity.";
          }
        }

        const referenceImagesForGeneration = shapeReferenceImage
          ? [shapeReferenceImage]
          : assetType === "character"
            ? referenceImages
            : [];
        let optimizedPrompt = "";
        runSignal.throwIfAborted();
        const imageUrl = await generateImage(
          enhancedPrompt,
          referenceImagesForGeneration,
          aspectRatio,
          false,
          assetType === "character" && !shapeReferenceImage && hasTurnaround,
          negativePrompt,
          {
            abortSignal: runSignal,
            ...(shapeReferenceImage
              ? { referencePackType: "shape" as const }
              : assetType === "character"
                ? { referencePackType: "character" as const }
                : assetType === "scene"
                  ? { referencePackType: "scene" as const }
                  : { referencePackType: "prop" as const }),
            onAutoOptimizedPrompt: ({ optimizedPrompt: nextPrompt }) => {
              optimizedPrompt = String(nextPrompt || "").trim();
            },
          },
        );

        updateAsset(assetType as any, asset.id, (item: any) => {
          const nextHistory = pushAssetHistory(
            item.referenceImage,
            item.referenceImageHistory,
            imageUrl,
          );
          const finalPrompt = optimizedPrompt || visualPrompt;
          return {
            ...item,
            visualPrompt: finalPrompt, negativePrompt,
            promptVersions: finalPrompt === item.visualPrompt ? item.promptVersions : updatePromptWithVersion(
              item.visualPrompt, finalPrompt, item.promptVersions,
              optimizedPrompt ? "system" : "ai-generated",
              optimizedPrompt ? "Safety-optimized after image moderation block" : "Auto-generated asset prompt",
            ),
            referenceImage: imageUrl,
            referenceImageHistory: nextHistory,
            status: "completed",
          };
        });
        successCount += 1;
      } catch (error: any) {
        checkStopped();
        const optimizedPrompt =
          typeof error?.optimizedPrompt === "string" ? error.optimizedPrompt.trim() : "";
        updateAsset(assetType as any, asset.id, (item: any) => ({
          ...item,
          visualPrompt: optimizedPrompt || item.visualPrompt,
          promptVersions:
            optimizedPrompt && optimizedPrompt !== item.visualPrompt
              ? updatePromptWithVersion(
                  item.visualPrompt,
                  optimizedPrompt,
                  item.promptVersions,
                  "system",
                  "Safety-optimized after image moderation block",
                )
              : item.promptVersions,
          status: "failed",
        }));
        failedCount += 1;
        const handledAccountSetup = maybeHandleAccountSetupError(error);
        if (!hasShownError && !handledAccountSetup) {
          const message = handleApiError(error);
          showAlert(td("资产生成失败：{{message}}", { message }), {
            type: "error",
            title: td("资产生成失败"),
          });
          hasShownError = true;
        }
        if (handledAccountSetup) {
          hasShownError = true;
        }
        if (handledAccountSetup || error instanceof ApiKeyError) {
          break;
        }
      }
    }

    return {
      success: failedCount === 0 && !runSignal.aborted,
      summary: td("已生成{{type}}图 {{successCount}}/{{totalCount}}。{{failedSuffix}}", {
        type: assetTypeLabels[assetType] || td("资产"),
        successCount,
        totalCount: targets.length,
        failedSuffix:
          failedCount > 0 ? td("失败 {{count}} 个。", { count: failedCount }) : "",
      }),
    };
  };

  const handleGenerateKeyframes = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error(td("当前还没有结构化剧本数据。"));
    }
    const targets = resolveShotTargets(params);
    if (targets.length === 0) {
      throw new Error(td("没有匹配到目标镜头。"));
    }
    const frameType = (params?.frameType || "start") as
      | "start"
      | "end"
      | "both";
    const aspectRatio = resolveRequestedAspectRatio(ep, params?.aspectRatio);
    const useAIEnhancement = !!params?.useAIEnhancement;

    const runKeyframe = async (
      shot: Shot,
      type: "start" | "end",
    ): Promise<boolean> => {
      runSignal.throwIfAborted();
      const existingKf = shot.keyframes?.find((k) => k.type === type);
      const kfId = existingKf?.id || generateId(`kf-${shot.id}-${type}`);
      const startKf = shot.keyframes?.find((k) => k.type === "start");
      const rawBasePrompt = existingKf?.visualPrompt
        ? extractBasePrompt(existingKf.visualPrompt, shot.actionSummary)
        : shot.actionSummary;
      const continuityHint =
        type === "end" && startKf?.visualPrompt
          ? `【连贯性约束】结束帧必须与起始帧保持同一角色身份、服装主体、场景重点与光照逻辑，并在构图和动作结果上体现明确变化。起始帧参考：${extractBasePrompt(startKf.visualPrompt, shot.actionSummary).slice(0, 200)}`
          : "";
      const basePrompt =
        continuityHint && !rawBasePrompt.includes("【连贯性约束】")
          ? `${rawBasePrompt}\n\n${continuityHint}`
          : rawBasePrompt;
      const visualStyle =
        ep.visualStyle || ep.scriptData?.visualStyle || "3d-animation";
      const negativePrompt = buildShotNegativePrompt(
        shot,
        ep.scriptData,
        visualStyle,
      );
      const propsInfo = getPropsInfoForShot(shot, ep.scriptData);

      let prompt = "";
      if (useAIEnhancement) {
        try {
          prompt = await buildKeyframePromptWithAI(
            basePrompt,
            visualStyle,
            shot.cameraMovement,
            type,
            true,
            propsInfo,
            promptTemplates,
            runSignal,
          );
        } catch {
          runSignal.throwIfAborted();
          prompt = buildKeyframePrompt(
            basePrompt,
            visualStyle,
            shot.cameraMovement,
            type,
            propsInfo,
            promptTemplates,
          );
        }
      } else {
        prompt = buildKeyframePrompt(
          basePrompt,
          visualStyle,
          shot.cameraMovement,
          type,
          propsInfo,
          promptTemplates,
        );
      }

      const refResult = getRefImagesForShot(shot, ep.scriptData);
      const preparedReferencePack = await prepareShotReferencePackForGeneration(refResult.entries, {
        continuityReferenceImage:
          type === "end" &&
          startKf?.imageUrl &&
          !refResult.images.includes(startKf.imageUrl)
            ? startKf.imageUrl
            : undefined,
        maxReferenceImages: 5,
      });
      runSignal.throwIfAborted();
      console.info(
        `[Keyframe] shot=${shot.id} frame=${type} collected ${refResult.entries.length} reference asset(s).`,
        refResult.entries.map((entry) => `${entry.type}:${entry.label}`),
      );
      const {
        boundedReferenceImages,
        continuityReferenceToUse,
        continuityReferenceAnnotation,
        referenceAnnotations,
        effectiveReferenceCount,
      } = preparedReferencePack;

      const activeImageModel = getActiveImageModel() as any;
      const preflightResult = runKeyframePreflight({
        prompt,
        negativePrompt,
        hasCharacters: (shot.characters?.length || 0) > 0,
        frameType: type,
        hasStartFrameImage: !!startKf?.imageUrl,
        referenceImageCount: effectiveReferenceCount,
        aspectRatio,
        supportedAspectRatios: activeImageModel?.params?.supportedAspectRatios,
      });
      if (!preflightResult.canProceed) {
        showAlert(
          td("关键帧预检未通过:\n{{issues}}", {
            issues: formatLintIssues(preflightResult.issues),
          }),
          {
            type: "warning",
            title: td("关键帧预检"),
          },
        );
        return false;
      }

      const promptVersions = updatePromptWithVersion(
        existingKf?.visualPrompt,
        prompt,
        existingKf?.promptVersions,
        "ai-generated",
        `Generate ${type} keyframe`,
      );
      let persistedPrompt = prompt;
      let persistedPromptVersions = promptVersions;
      const applyAutoOptimizedPrompt = (optimizedPrompt: string) => {
        const normalized = String(optimizedPrompt || "").trim();
        if (!normalized || normalized === persistedPrompt) return;
        persistedPromptVersions = updatePromptWithVersion(
          persistedPrompt,
          normalized,
          persistedPromptVersions,
          "system",
          "Safety-optimized after image moderation block",
        );
        persistedPrompt = normalized;
      };

      const checkStopped = beginMediaStep(runSignal, () => updateShot(shot.id, (s) => {
        const generatingKeyframe = {
          ...createKeyframe(kfId, type, prompt, undefined, "generating"),
          promptVersions,
        };
        return updateKeyframeInShot(s, type, generatingKeyframe);
      }));

      try {
        const url = await generateImage(
          prompt,
          boundedReferenceImages,
          aspectRatio,
          false,
          preparedReferencePack.hasTurnaround,
          negativePrompt,
          {
            abortSignal: runSignal,
            ...(continuityReferenceToUse ? { continuityReferenceImage: continuityReferenceToUse, continuityReferenceAnnotation } : {}),
            referencePackType: "shot", referenceAnnotations,
            onAutoOptimizedPrompt: ({ optimizedPrompt }) => applyAutoOptimizedPrompt(optimizedPrompt),
          },
        );

        updateShot(shot.id, (s) => {
          const completedKeyframe = {
            ...createKeyframe(kfId, type, persistedPrompt, url, "completed"),
            promptVersions: persistedPromptVersions,
          };
          return updateKeyframeInShot(s, type, completedKeyframe);
        });
        return true;
      } catch (error: any) {
        checkStopped();
        const errorOptimizedPrompt =
          typeof error?.optimizedPrompt === "string" ? error.optimizedPrompt.trim() : "";
        if (errorOptimizedPrompt) {
          applyAutoOptimizedPrompt(errorOptimizedPrompt);
        }
        updateShot(shot.id, (s) => {
          const failedKeyframe = {
            ...createKeyframe(kfId, type, persistedPrompt, undefined, "failed"),
            promptVersions: persistedPromptVersions,
          };
          return updateKeyframeInShot(s, type, failedKeyframe);
        });
        if (!maybeHandleAccountSetupError(error)) {
          const message = handleApiError(error);
          showAlert(td("关键帧生成失败：{{message}}", { message }), {
            type: "error",
            title: td("关键帧生成失败"),
          });
        }
        return false;
      }
    };

    let success = 0;
    let failed = 0;
    for (const shot of targets) {
      if (runSignal.aborted) break;
      if (frameType === "both") {
        const startOk = await runKeyframe(shot, "start");
        if (runSignal.aborted) break;
        // Use the actual, newly generated first frame for continuity. A failed
        // first frame must not trigger a second billable request.
        const updated = episodeRef.current.shots.find(item => item.id === shot.id);
        if (startOk && updated && await runKeyframe(updated, "end")) success += 1;
        else failed += 1;
      } else {
        const ok = await runKeyframe(shot, frameType);
        if (ok) success += 1;
        else failed += 1;
      }
    }
    return {
      success: failed === 0 && !runSignal.aborted,
      summary: td("已生成关键帧：{{successCount}}/{{totalCount}} 个镜头。{{failedSuffix}}", {
        successCount: success,
        totalCount: targets.length,
        failedSuffix:
          failed > 0 ? td("失败 {{count}} 个。", { count: failed }) : "",
      }),
    };
  };

  const handleGenerateNineGrid = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error(td("当前还没有结构化剧本数据。"));
    }
    const targets = resolveShotTargets(params);
    if (targets.length === 0) {
      throw new Error(td("没有匹配到目标镜头。"));
    }
    const panelCount = params?.panelCount as
      | StoryboardGridPanelCount
      | undefined;
    const autoImage = params?.autoImage !== false;
    const aspectRatio = resolveRequestedAspectRatio(ep, params?.aspectRatio);
    const visualStyle =
      ep.visualStyle || ep.scriptData.visualStyle || "live-action";
    const model =
      ep.shotGenerationModel || ep.scriptData.shotGenerationModel || DEFAULT_CHAT_MODEL_ID;

    let success = 0;
    let failed = 0;
    for (const shot of targets) {
      if (runSignal.aborted) break;
      const layout = resolveStoryboardGridLayout(
        panelCount ?? shot.nineGrid?.layout?.panelCount,
        undefined,
        aspectRatio,
      );
      const scene = findSceneByIdCompat(ep.scriptData.scenes, shot.sceneId);
      if (!scene) {
        showAlert(td("镜头 {{shotId}} 找不到场景信息。", { shotId: shot.id }), {
          type: "error",
          title: td("九宫格生成失败"),
        });
        failed += 1;
        continue;
      }
      const characterNames: string[] = [];
      if (shot.characters && ep.scriptData.characters) {
        shot.characters.forEach((charId) => {
          const char = ep.scriptData?.characters.find(
            (c) => String(c.id) === String(charId),
          );
          if (char) characterNames.push(char.name);
        });
      }

      const checkStopped = beginMediaStep(runSignal, () => updateShot(shot.id, (s) => {
        const previousNineGrid = s.nineGrid;
        const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
        return {
          ...s,
          nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
            panels: [],
            layout: {
              panelCount: layout.panelCount,
              rows: layout.rows,
              cols: layout.cols,
            },
            imageUrl: previousLayoutSnapshot?.imageUrl,
            imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
            prompt: previousLayoutSnapshot?.prompt,
            status: "generating_panels",
          }),
        };
      }));

      let panels: any[] = [];
      try {
        const visualContext = getShotVisualStyleContext(shot, ep.scriptData);
        panels = await generateNineGridPanels(
          shot.actionSummary,
          shot.cameraMovement,
          {
            location: scene.location,
            time: scene.time,
            atmosphere: scene.atmosphere,
          },
          characterNames,
          visualStyle,
          model,
          layout.panelCount,
          aspectRatio,
          promptTemplates,
          visualContext,
          runSignal,
        );
        runSignal.throwIfAborted();

        updateShot(shot.id, (s) => {
          const previousNineGrid = s.nineGrid;
          const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
          return {
            ...s,
            nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
              panels,
              layout: {
                panelCount: layout.panelCount,
                rows: layout.rows,
                cols: layout.cols,
              },
              imageUrl: previousLayoutSnapshot?.imageUrl,
              imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
              prompt: previousLayoutSnapshot?.prompt,
              status: "panels_ready",
            }),
          };
        });
      } catch (error: any) {
        checkStopped();
        updateShot(shot.id, (s) => {
          const previousNineGrid = s.nineGrid;
          const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
          return {
            ...s,
            nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
              panels: previousLayoutSnapshot?.panels || [],
              layout: previousLayoutSnapshot?.layout || {
                panelCount: layout.panelCount,
                rows: layout.rows,
                cols: layout.cols,
              },
              imageUrl: previousLayoutSnapshot?.imageUrl,
              imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
              prompt: previousLayoutSnapshot?.prompt,
              status: "failed",
            }),
          };
        });
        const handledAccountSetup = maybeHandleAccountSetupError(error);
        if (!handledAccountSetup) {
          const message = handleApiError(error);
          showAlert(td("九宫格面板生成失败：{{message}}", { message }), {
            type: "error",
            title: td("九宫格生成失败"),
          });
        }
        failed += 1;
        if (handledAccountSetup || error instanceof ApiKeyError) {
          break;
        }
        continue;
      }

      if (!autoImage) {
        success += 1;
        continue;
      }

      const checkImageStopped = beginMediaStep(runSignal, () => updateShot(shot.id, (s) => {
        const previousNineGrid = s.nineGrid;
        const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
        return {
          ...s,
          nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
            panels,
            layout: {
              panelCount: layout.panelCount,
              rows: layout.rows,
              cols: layout.cols,
            },
            imageUrl: previousLayoutSnapshot?.imageUrl,
            imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
            prompt: previousLayoutSnapshot?.prompt,
            status: "generating_image",
          }),
        };
      }));

      let optimizedNineGridPrompt = "";
      try {
        const refResult = getRefImagesForShot(shot, ep.scriptData);
        const preparedReferencePack = await prepareShotReferencePackForGeneration(refResult.entries, {
          maxReferenceImages: 5,
          reservedReferenceSlots: 1,
          alwaysCompositeTypes: MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
        });
        const visualContext = getShotVisualStyleContext(shot, ep.scriptData);
        runSignal.throwIfAborted();
        const imageUrl = await generateNineGridImage(
          panels,
          preparedReferencePack.boundedReferenceImages,
          visualStyle,
          aspectRatio,
          {
            abortSignal: runSignal,
            hasTurnaround: preparedReferencePack.hasTurnaround,
            panelCount: layout.panelCount,
            promptTemplates,
            visualContext,
            referenceAnnotations: preparedReferencePack.referenceAnnotations,
            onAutoOptimizedPrompt: (optimizedPrompt) => {
              optimizedNineGridPrompt = String(optimizedPrompt || "").trim();
            },
          },
        );
        updateShot(shot.id, (s) => {
          const previousImageUrl = s.nineGrid?.imageUrl;
          const baseHistory = normalizeMediaHistory(
            s.nineGrid?.imageUrlHistory,
          );
          const nextHistory =
            previousImageUrl && previousImageUrl !== imageUrl
              ? pushMediaHistory(baseHistory, previousImageUrl)
              : baseHistory;
          return {
            ...s,
            nineGrid: mergeNineGridLayoutVariant(s.nineGrid, {
              panels,
              layout: {
                panelCount: layout.panelCount,
                rows: layout.rows,
                cols: layout.cols,
              },
              imageUrl,
              imageUrlHistory: finalizeMediaHistory(nextHistory),
              prompt: optimizedNineGridPrompt || `${layout.label} Storyboard - ${shot.actionSummary}`,
              status: "completed",
            }),
          };
        });
        success += 1;
      } catch (error: any) {
        checkImageStopped();
        updateShot(shot.id, (s) => {
          const previousNineGrid = s.nineGrid;
          const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
          return {
            ...s,
            nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
              panels,
              layout: {
                panelCount: layout.panelCount,
                rows: layout.rows,
                cols: layout.cols,
              },
              imageUrl: previousLayoutSnapshot?.imageUrl,
              imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
              prompt: optimizedNineGridPrompt || previousLayoutSnapshot?.prompt,
              status: "failed",
            }),
          };
        });
        const handledAccountSetup = maybeHandleAccountSetupError(error);
        if (!handledAccountSetup) {
          const message = handleApiError(error);
          showAlert(td("九宫格图片生成失败：{{message}}", { message }), {
            type: "error",
            title: td("九宫格生成失败"),
          });
        }
        failed += 1;
        if (handledAccountSetup || error instanceof ApiKeyError) {
          break;
        }
      }
    }

    return {
      success: failed === 0 && !runSignal.aborted,
      summary: td("已生成九宫格：{{successCount}}/{{totalCount}} 个镜头。{{failedSuffix}}", {
        successCount: success,
        totalCount: targets.length,
        failedSuffix:
          failed > 0 ? td("失败 {{count}} 个。", { count: failed }) : "",
      }),
    };
  };

  const getModelDefaultDuration = (modelId?: string): number => {
    const model = getModelById(modelId || DEFAULTS.videoModel) as any;
    const duration = model?.params?.defaultDuration;
    return typeof duration === "number" && Number.isFinite(duration)
      ? duration
      : 8;
  };

  const videoSettings = (shot: Shot, params?: Record<string, any>) => {
    const requestedDuration = params?.duration as VideoDuration | undefined;
    const modelId = String(params?.modelId || "");
    const selectedModelInput =
      modelId || shot.videoModel || DEFAULTS.videoModel;
    const routing = resolveVideoModelRouting(selectedModelInput);
    const selectedModel = routing.normalizedModelId;
    const capabilityModel = routing.family === 'unknown'
      ? getModelById(selectedModel)?.apiModel || selectedModel
      : selectedModel;
    const videoInputMode =
      (params?.inputMode as "keyframes" | "storyboard-grid" | undefined) ||
      resolveShotVideoInputMode(
        { ...shot, videoModel: capabilityModel as Shot["videoModel"] },
        DEFAULTS.videoModel
      );
    const storedDuration = Number(shot.interval?.duration);
    const selectedModelConfig = (getModelById(selectedModelInput) ||
      getModelById(selectedModel)) as any;
    const supportedDurations = selectedModelConfig?.params?.supportedDurations as
      | VideoDuration[]
      | undefined;
    const requestedDurationValue = Number(requestedDuration);
    const duration = ([requestedDurationValue, storedDuration]
      .find((candidate) =>
        Number.isFinite(candidate) &&
        candidate > 0 &&
        (!supportedDurations?.length || supportedDurations.includes(candidate as VideoDuration))
      ) as VideoDuration | undefined) ||
      (getModelDefaultDuration(selectedModelInput) as VideoDuration);
    return { selectedModel, selectedModelConfig, capabilityModel, videoInputMode, duration };
  };

  const handleGenerateVideo = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    if (!ep.scriptData) {
      throw new Error(td("当前还没有结构化剧本数据。"));
    }
    const targets = resolveShotTargets(params);
    if (targets.length === 0) {
      throw new Error(td("没有匹配到目标镜头。"));
    }
    const aspectRatio = resolveRequestedAspectRatio(ep, params?.aspectRatio);

    let success = 0;
    let failed = 0;
    for (const shot of targets) {
      if (runSignal.aborted) break;
      // Guard before prompt compression or mutating the old task's recovery inputs.
      if (hasUnresolvedVideo(ep.id, shot.id)) throw new Error(t('studio:tasks.unresolved'));
      const { selectedModel, selectedModelConfig, capabilityModel, videoInputMode, duration } = videoSettings(shot, params);
      let workingShot: Shot = { ...shot, videoInputMode };
      if (videoInputMode === "storyboard-grid") {
        workingShot = syncShotStoryboardGridStartFrame(
          workingShot,
          workingShot.nineGrid?.imageUrl,
          aspectRatio,
          {
            previousGridImageUrl: workingShot.keyframes?.find((k) => k.type === "start")?.imageUrl,
            force: true,
          }
        );
      } else {
        workingShot = restoreSingleStartFrameFromHistory(workingShot);
      }

      const sKf = workingShot.keyframes?.find((k) => k.type === "start");
      const eKf = workingShot.keyframes?.find((k) => k.type === "end");
      const storyboardGridImageUrl = getShotStoryboardGridImageUrl(workingShot);
      const resolvedStartImage = resolveShotVideoStartImage(
        workingShot,
        videoInputMode,
      );
      if (!resolvedStartImage) {
        showAlert(
          videoInputMode === "storyboard-grid"
            ? td("镜头 {{shotId}} 缺少网格分镜，请先生成网格分镜。", { shotId: shot.id })
            : td("镜头 {{shotId}} 缺少首帧，请先生成首帧。", { shotId: shot.id }),
          {
            type: "warning",
            title: td("视频生成失败"),
          },
        );
        failed += 1;
        continue;
      }

      if (videoInputMode === "keyframes" && isShotStartFrameUsingWholeNineGrid(workingShot)) {
        showAlert(
          td("镜头 {{shotId}} 当前仍是九宫格整图，无法按单独首帧生成，请先恢复或生成单独首帧。", {
            shotId: shot.id,
          }),
          { type: "warning", title: td("视频生成失败") },
        );
        failed += 1;
        continue;
      }

      const isNineGridMode =
        videoInputMode === "storyboard-grid" &&
        !!storyboardGridImageUrl;

      const routedFrames = routeVideoFrameInputs(
        capabilityModel,
        resolvedStartImage,
        eKf?.imageUrl,
        videoInputMode,
      );
      const routedEndKeyframeId = routedFrames.endImage ? eKf?.id || "" : "";
      const projectLanguage = ep.language || ep.scriptData?.language || "中文";
      const visualStyle =
        ep.visualStyle || ep.scriptData?.visualStyle || "live-action";

      const videoPromptMode = resolveVideoPromptMode(workingShot.interval);
      let videoPrompt =
        videoPromptMode === "manual"
          ? (workingShot.interval?.videoPrompt || "").trim()
          : "";
      if (!videoPrompt) {
        videoPrompt = buildVideoPrompt(
          workingShot.actionSummary,
          workingShot.cameraMovement,
          selectedModel,
          projectLanguage,
          visualStyle,
          isNineGridMode ? workingShot.nineGrid : undefined,
          duration,
          {
            hasStartFrame: !!routedFrames.startImage,
            hasEndFrame: !!routedFrames.endImage,
            dialogue: workingShot.dialogue,
            dialoguePlan: workingShot.dialoguePlan,
          },
          promptTemplates,
        );
      }
      if (isNineGridMode) {
        const panelCountForGuard =
          workingShot.nineGrid?.layout?.panelCount ||
          workingShot.nineGrid?.panels?.length ||
          9;
        videoPrompt = ensureNineGridVideoPromptGuardrails(
          videoPrompt,
          panelCountForGuard,
          projectLanguage,
          shot.dialoguePlan || shot.dialogue,
          promptTemplates,
        );
      }

      const viduReferenceBundle =
        supportsReferenceImageVideoInputs(capabilityModel)
          ? await prepareViduVideoReferenceBundle(workingShot, ep.scriptData, {
              hasStartFrame: !!routedFrames.startImage,
              hasEndFrame: !!routedFrames.endImage,
              isNineGridMode,
              videoModel: capabilityModel,
            })
          : undefined;
      runSignal.throwIfAborted();
      if (isKlingV3VideoModelId(capabilityModel) && !viduReferenceBundle?.referenceImages.some(
        (image) => image !== routedFrames.startImage
      )) {
        showAlert(t('common:videoGateway.klingReferencesRequired'), {
          type: 'warning',
          title: td("视频生成失败"),
        });
        failed += 1;
        continue;
      }

      const videoPromptLength = Array.from(videoPrompt).length;
      if (videoPromptLength > 5000) {
        const compressionResult = await compressPromptWithLLM({
          text: videoPrompt,
          maxChars: 4920,
          mode: "video",
          timeoutMs: 300000,
          abortSignal: runSignal,
        });
        runSignal.throwIfAborted();
        if (compressionResult.compressed) {
          videoPrompt = compressionResult.text;
        }
      }

      const viduReferenceMessage = viduReferenceBundle
        ? describePreparedShotReferencePack(viduReferenceBundle.referencePack)
        : null;
      if (viduReferenceMessage) {
        setToastMessage(viduReferenceMessage);
      }
      const preflightResult = runVideoPreflight({
        prompt: videoPrompt,
        hasStartFrame: !!routedFrames.startImage,
        hasEndFrame: !!routedFrames.endImage,
        modelId: selectedModel,
        supportsEndFrame: routedFrames.routing.supportsEndFrame,
        aspectRatio,
        supportedAspectRatios:
          selectedModelConfig?.params?.supportedAspectRatios,
        duration,
        supportedDurations: selectedModelConfig?.params?.supportedDurations,
      });
      if (!preflightResult.canProceed) {
        showAlert(
          `视频预检未通过:\n${formatLintIssues(preflightResult.issues)}`,
          {
            type: "warning",
            title: "视频预检",
          },
        );
        failed += 1;
        continue;
      }

      runSignal.throwIfAborted();
      if (hasUnresolvedVideo(ep.id, shot.id)) throw new Error(t('studio:tasks.unresolved'));
      const intervalId = workingShot.interval?.id || generateId(`int-${shot.id}`);
      const intervalPromptVersions = updatePromptWithVersion(
        workingShot.interval?.videoPrompt,
        videoPrompt,
        shot.interval?.promptVersions,
        "ai-generated",
        `Generate video (${selectedModel})`,
      );

      const checkStopped = beginMediaStep(runSignal, () => updateShot(shot.id, () => {
        const s = workingShot;
        const existingFailures = normalizeVideoDownloadFailures(
          s.interval?.videoDownloadFailures,
          s.interval?.videoDownloadFailure,
        );
        return {
          ...s,
          videoModel: selectedModel as any,
          videoInputMode,
          interval: s.interval
            ? {
                ...s.interval,
                status: "generating",
                videoPrompt,
                videoPromptMode,
                promptVersions: intervalPromptVersions,
                videoDownloadFailure: undefined,
                videoDownloadFailures: existingFailures.length > 0 ? existingFailures : undefined,
              }
            : {
                id: intervalId,
                startKeyframeId: sKf?.id || "",
                endKeyframeId: routedEndKeyframeId,
                duration,
                motionStrength: 5,
                videoPrompt,
                videoPromptMode,
                promptVersions: intervalPromptVersions,
                status: "generating",
              },
        };
      }));

      try {
        const {
          videoUrl: persistedVideoUrl,
          videoDownloadFailure,
        } = await persistTaskVideo(
          () => generateVideo(
            videoPrompt,
            routedFrames.startImage,
            routedFrames.endImage,
            selectedModel,
            aspectRatio,
            duration,
            viduReferenceBundle
              ? {
                  referenceImages: viduReferenceBundle.referenceImages,
                  referenceSubjects: viduReferenceBundle.referenceSubjects,
                  referenceAnnotations: viduReferenceBundle.referenceAnnotations,
                  startImageAnnotation: viduReferenceBundle.startImageAnnotation,
                  endImageAnnotation: viduReferenceBundle.endImageAnnotation,
                }
              : undefined,
            { episodeId: ep.id, projectId: ep.projectId, shotId: shot.id, previousVideoUrl: shot.interval?.videoUrl,
              shouldCancel: () => runSignal.aborted },
          ),
          {
            projectId: ep.projectId || ep.id,
            episodeId: ep.id,
            shotId: shot.id,
          },
        );

        updateShot(shot.id, (s) => {
          const previousUrl = s.interval?.videoUrl;
          const baseHistory = normalizeMediaHistory(
            s.interval?.videoUrlHistory,
          );
          const nextHistory =
            previousUrl && previousUrl !== persistedVideoUrl
              ? pushMediaHistory(baseHistory, previousUrl)
              : baseHistory;
          const finalizedHistory = finalizeMediaHistory(nextHistory);
          let nextFailures = normalizeVideoDownloadFailures(
            s.interval?.videoDownloadFailures,
            s.interval?.videoDownloadFailure,
          );
          if (videoDownloadFailure) {
            nextFailures = upsertVideoDownloadFailure(nextFailures, videoDownloadFailure);
          } else {
            nextFailures = removeVideoDownloadFailure(nextFailures, persistedVideoUrl);
          }
          const currentFailure = getVideoDownloadFailureForUrl(
            nextFailures,
            undefined,
            persistedVideoUrl,
          );
          return {
            ...s,
            interval: s.interval
              ? {
                  ...s.interval,
                  duration,
                  videoUrl: persistedVideoUrl,
                  videoUrlHistory: finalizedHistory,
                  videoDownloadFailure: currentFailure,
                  videoDownloadFailures: nextFailures.length > 0 ? nextFailures : undefined,
                  status: "completed",
                  videoPromptMode,
                  promptVersions: intervalPromptVersions,
                }
              : {
                  id: intervalId,
                  startKeyframeId: sKf?.id || "",
                  endKeyframeId: routedEndKeyframeId,
                  duration,
                  motionStrength: 5,
                  videoPrompt,
                  videoPromptMode,
                  promptVersions: intervalPromptVersions,
                  videoUrl: persistedVideoUrl,
                  videoUrlHistory: finalizedHistory,
                  videoDownloadFailure: currentFailure,
                  videoDownloadFailures: nextFailures.length > 0 ? nextFailures : undefined,
                  status: "completed",
                },
          };
        });

        if (runSignal.aborted) break;
        if (videoDownloadFailure) {
          showAlert(t("studio:tasks.downloadFailed"), { type: "warning" });
          failed += 1;
          break;
        }
        showVideoBackupReminder();
        success += 1;
      } catch (error: any) {
        signal.throwIfAborted();
        // An already submitted video needs its prompt and task receipt for recovery.
        if (runSignal.aborted && !hasUnresolvedVideo(ep.id, shot.id)) checkStopped();
        updateShot(shot.id, (s) => ({
          ...s,
          interval: s.interval
            ? {
                ...s.interval,
                status: "failed",
                videoPromptMode,
                promptVersions: intervalPromptVersions,
              }
            : {
                id: intervalId,
                startKeyframeId: sKf?.id || "",
                endKeyframeId: routedEndKeyframeId,
                duration,
                motionStrength: 5,
                videoPrompt,
                videoPromptMode,
                promptVersions: intervalPromptVersions,
                status: "failed",
              },
        }));
        if (runSignal.aborted) break;
        const handledAccountSetup = maybeHandleAccountSetupError(error);
        if (!handledAccountSetup) {
          const message = handleApiError(error);
          showAlert(td("视频生成失败：{{message}}", { message }), {
            type: "error",
            title: td("视频生成失败"),
          });
        }
        failed += 1;
        if (handledAccountSetup || error instanceof ApiKeyError) {
          break;
        }
      }
    }
    return {
      success: failed === 0 && !runSignal.aborted,
      summary: td("已生成视频：{{successCount}}/{{totalCount}} 个镜头。{{failedSuffix}}", {
        successCount: success,
        totalCount: targets.length,
        failedSuffix:
          failed > 0 ? td("失败 {{count}} 个。", { count: failed }) : "",
      }),
    };
  };

  const handleAutoProduction = async (
    params: Record<string, any> | undefined,
  ) => {
    if (!onStartAutoProduction) {
      throw new Error("当前页面未接入自动生产执行器。");
    }

    const { plan: basePlan } = buildAutoProductionBasePlan(params);
    if (
      basePlan.summary.remainingImageCount <= 0 &&
      basePlan.summary.remainingVideoCount <= 0
    ) {
      return "当前范围内没有待补齐的图片或视频，已跳过自动生产。";
    }

    await onStartAutoProduction(basePlan);
    return t("studio:budget.awaiting");
  };

  const handleSyncProjectAssets = async (
    params: Record<string, any> | undefined,
  ) => {
    const ep = episodeRef.current;
    const currentProject = projectRef.current;
    if (!currentProject) {
      throw new Error(td("当前没有可用的项目资产库。"));
    }
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }

    const assetTypes = resolveRequestedAssetTypes(params);
    const mode = params?.mode === "all-linked" ? "all-linked" : "outdated";
    let nextEpisode = ep;
    const summaryParts: string[] = [];
    const missingParts: string[] = [];

    if (assetTypes.includes("character")) {
      const syncState = checkCharacterSync(nextEpisode, currentProject);
      let updatedCount = 0;
      if (mode === "all-linked") {
        const linkedIds = dedupeByKey(
          (nextEpisode.scriptData.characters || [])
            .map((item) => item.libraryId)
            .filter(Boolean)
            .map((item) => String(item)),
          (item) => item,
        );
        linkedIds.forEach((libraryId) => {
          if (
            currentProject.characterLibrary.some((item) => compareIds(item.id, libraryId))
          ) {
            nextEpisode = syncCharacter(nextEpisode, currentProject, libraryId);
            updatedCount += 1;
          }
        });
      } else {
        updatedCount = syncState.outdatedRefs.length;
        nextEpisode = syncAllCharacters(nextEpisode, currentProject);
      }
      summaryParts.push(`角色 ${updatedCount}`);
      if (syncState.missingInLibrary.length > 0) {
        missingParts.push(`角色缺库 ${syncState.missingInLibrary.length}`);
      }
    }

    if (assetTypes.includes("scene")) {
      const syncState = checkSceneSync(nextEpisode, currentProject);
      let updatedCount = 0;
      if (mode === "all-linked") {
        const linkedIds = dedupeByKey(
          (nextEpisode.scriptData.scenes || [])
            .map((item) => item.libraryId)
            .filter(Boolean)
            .map((item) => String(item)),
          (item) => item,
        );
        linkedIds.forEach((libraryId) => {
          if (currentProject.sceneLibrary.some((item) => compareIds(item.id, libraryId))) {
            nextEpisode = syncScene(nextEpisode, currentProject, libraryId);
            updatedCount += 1;
          }
        });
      } else {
        updatedCount = syncState.outdatedRefs.length;
        nextEpisode = syncAllScenes(nextEpisode, currentProject);
      }
      summaryParts.push(`场景 ${updatedCount}`);
      if (syncState.missingInLibrary.length > 0) {
        missingParts.push(`场景缺库 ${syncState.missingInLibrary.length}`);
      }
    }

    if (assetTypes.includes("prop")) {
      const syncState = checkPropSync(nextEpisode, currentProject);
      let updatedCount = 0;
      if (mode === "all-linked") {
        const linkedIds = dedupeByKey(
          (nextEpisode.scriptData.props || [])
            .map((item) => item.libraryId)
            .filter(Boolean)
            .map((item) => String(item)),
          (item) => item,
        );
        linkedIds.forEach((libraryId) => {
          if (currentProject.propLibrary.some((item) => compareIds(item.id, libraryId))) {
            nextEpisode = syncProp(nextEpisode, currentProject, libraryId);
            updatedCount += 1;
          }
        });
      } else {
        updatedCount = syncState.outdatedRefs.length;
        nextEpisode = syncAllProps(nextEpisode, currentProject);
      }
      summaryParts.push(`道具 ${updatedCount}`);
      if (syncState.missingInLibrary.length > 0) {
        missingParts.push(`道具缺库 ${syncState.missingInLibrary.length}`);
      }
    }

    updateEpisodeSafe(() => nextEpisode);
    return [
      `已同步项目资产：${summaryParts.join("，")}。`,
      missingParts.length > 0 ? `未同步项：${missingParts.join("，")}。` : null,
    ]
      .filter((item): item is string => !!item)
      .join(" ");
  };

  const handleGenerateDubbing = async (
    params: Record<string, any> | undefined,
    runSignal: AbortSignal,
  ) => {
    const ep = episodeRef.current;
    const targets = resolveShotTargets(params);
    if (targets.length === 0) {
      throw new Error(td("没有匹配到需要生成配音的镜头。"));
    }

    const overwrite = params?.overwrite === true;
    const language =
      ep.contentBrief?.dubbingLanguage ||
      ep.scriptData?.contentBrief?.dubbingLanguage ||
      projectRef.current?.contentBrief?.dubbingLanguage ||
      projectRef.current?.language ||
      ep.language ||
      ep.scriptData?.language ||
      "中文";

    let success = 0;
    let failed = 0;
    let skippedCompleted = 0;
    let skippedMissingText = 0;
    let hasShownError = false;

    for (const shot of targets) {
      if (runSignal.aborted) break;
      if (
        !overwrite &&
        shot.dubbing?.status === "completed" &&
        !!shot.dubbing?.audioUrl
      ) {
        skippedCompleted += 1;
        continue;
      }

      const { mode, text: dubbingText, voice: resolved } = resolveDubbingInput(ep, shot, params);

      if (!dubbingText) {
        skippedMissingText += 1;
        continue;
      }

      const { modelId, voiceId: voice, source: voiceSource } = resolved;
      const selection = { mode, text: dubbingText, modelId, voice, voiceSource };

      const checkStopped = beginMediaStep(runSignal, () => updateShot(shot.id, (currentShot) => ({
        ...currentShot,
        dubbing: {
          ...currentShot.dubbing,
          ...selection,
          error: undefined,
          status: "generating",
        },
      })));

      try {
        const result = await generateDubbingAudio({
          abortSignal: runSignal,
          text: dubbingText,
          mode,
          model: modelId,
          voice,
          language,
        });
        signal.throwIfAborted();

        updateShot(shot.id, (currentShot) => ({
          ...currentShot,
          dubbing: {
            ...selection,
            voice: result.usedVoice || voice,
            outputFormat: result.usedFormat,
            transcript: result.transcript,
            audioUrl: result.audioDataUrl,
            status: "completed",
            generatedAt: Date.now(),
          },
        }));
        logVoiceEvent('dubbing_single_generated', { shotId: shot.id, success: true, modelId, voiceSource, mode });
        success += 1;
      } catch (error: any) {
        checkStopped();
        updateShot(shot.id, (currentShot) => ({
          ...currentShot,
          dubbing: {
            ...currentShot.dubbing,
            ...selection,
            status: "failed",
            error: handleApiError(error),
          },
        }));
        logVoiceEvent('dubbing_single_generated', { shotId: shot.id, success: false, modelId, voiceSource, mode });
        failed += 1;
        const handledAccountSetup = maybeHandleAccountSetupError(error);
        if (!hasShownError && !handledAccountSetup) {
          showAlert(td("配音生成失败：{{message}}", { message: handleApiError(error) }), {
            type: "error",
            title: td("配音生成失败"),
          });
          hasShownError = true;
        }
        if (handledAccountSetup) {
          hasShownError = true;
        }
        if (handledAccountSetup || error instanceof ApiKeyError) {
          break;
        }
      }
    }

    if (success === 0 && failed === 0 && skippedMissingText === targets.length) {
      throw new Error(
        params?.mode === "dialogue"
          ? td("目标镜头缺少可用对白文本，请先补对白或显式传入 text。")
          : td("目标镜头缺少可用旁白文本，请显式传入 text，或先给镜头补充可读文本。"),
      );
    }

    const summary = [
      td("已生成配音：{{successCount}}/{{totalCount}} 个镜头。", {
        successCount: success,
        totalCount: targets.length,
      }),
      failed > 0 ? td("失败 {{count}} 个。", { count: failed }) : null,
      skippedCompleted > 0 ? td("跳过已完成 {{count}} 个。", { count: skippedCompleted }) : null,
      skippedMissingText > 0 ? td("跳过缺少文本 {{count}} 个。", { count: skippedMissingText }) : null,
    ]
      .filter((item): item is string => !!item)
      .join(" ");
    return { success: failed === 0 && skippedMissingText === 0 && !runSignal.aborted, summary };
  };

  const handleMatchProjectAssets = async (
    params: Record<string, any> | undefined,
  ) => {
    const ep = episodeRef.current;
    const currentProject = projectRef.current;
    if (!currentProject) {
      throw new Error(td("当前没有可用的项目资产库。"));
    }
    if (!ep.scriptData) {
      throw new Error("当前还没有结构化剧本数据。");
    }

    const assetTypes = resolveRequestedAssetTypes(params);
    const matches = findAssetMatches(ep.scriptData, currentProject);
    const filteredMatches = {
      characters: assetTypes.includes("character")
        ? matches.characters
        : matches.characters.map((item) => ({ ...item, reuse: false })),
      scenes: assetTypes.includes("scene")
        ? matches.scenes
        : matches.scenes.map((item) => ({ ...item, reuse: false })),
      props: assetTypes.includes("prop")
        ? matches.props
        : matches.props.map((item) => ({ ...item, reuse: false })),
      hasAnyMatch: matches.hasAnyMatch,
    };

    const reuseCharacterCount = filteredMatches.characters.filter(
      (item) => item.reuse && !!item.libraryAsset,
    ).length;
    const reuseSceneCount = filteredMatches.scenes.filter(
      (item) => item.reuse && !!item.libraryAsset,
    ).length;
    const reusePropCount = filteredMatches.props.filter(
      (item) => item.reuse && !!item.libraryAsset,
    ).length;

    if (reuseCharacterCount + reuseSceneCount + reusePropCount === 0) {
      return { success: false, summary: td("当前未发现可复用的项目资产匹配") };
    }

    const result = applyAssetMatches(ep.scriptData, ep.shots, filteredMatches);

    updateEpisodeSafe((prev) => ({
      ...prev,
      scriptData: result.scriptData,
      shots: result.shots,
      characterRefs: mergeRefLists(
        prev.characterRefs || [],
        result.characterRefs,
        (item) => item.characterId,
      ),
      sceneRefs: mergeRefLists(
        prev.sceneRefs || [],
        result.sceneRefs,
        (item) => item.sceneId,
      ),
      propRefs: mergeRefLists(
        prev.propRefs || [],
        result.propRefs,
        (item) => item.propId,
      ),
    }));

    return `已复用项目资产：角色 ${reuseCharacterCount} 个，场景 ${reuseSceneCount} 个，道具 ${reusePropCount} 个。`;
  };

  const executeAction = async (action: AgentAction, runSignal: AbortSignal): Promise<
    string | { success: boolean; summary: string; projectChange?: ScriptProjectChange }
  > => {
    if (stageGeneratingRef.current) {
      throw new Error("当前工作台任务正在运行，请完成后再执行 Agent 操作。");
    }
    const type = String(action?.type || "").trim();
    if (type === "analyze_script") return handleAnalyzeScript(runSignal);
    if (type === "edit_script") return handleEditScript(action.params, runSignal);
    if (type === "enrich_visuals") return handleEnrichVisuals(action.params, runSignal);
    if (type === "generate_shots") return handleGenerateShots(action.params, runSignal);
    if (type === "edit_shot") return handleEditShot(action.params);
    if (type === "edit_asset") return handleEditAsset(action.params);
    if (type === "generate_asset_images")
      return handleGenerateAssetImages(action.params, runSignal);
    if (type === "generate_keyframes")
      return handleGenerateKeyframes(action.params, runSignal);
    if (type === "generate_nine_grid")
      return handleGenerateNineGrid(action.params, runSignal);
    if (type === "generate_video") return handleGenerateVideo(action.params, runSignal);
    if (type === "auto_production") return handleAutoProduction(action.params);
    if (type === "sync_project_assets")
      return handleSyncProjectAssets(action.params);
    if (type === "generate_dubbing")
      return handleGenerateDubbing(action.params, runSignal);
    if (type === "match_project_assets")
      return handleMatchProjectAssets(action.params);
    if (type === "edit_prompt_template")
      return handleEditPromptTemplate(action.params);
    throw new Error(`Unsupported action: ${type}`);
  };

  const missingPrerequisite = (action: AgentAction) => {
    const ep = episodeRef.current;
    if (!ep.scriptData && ["generate_shots", "enrich_visuals", "generate_asset_images"].includes(action.type)) {
      return {
        summary: "还未整理剧本。先从已有剧本提取角色和场景；若只有对话草稿，先提议保存它。",
        question: td("需要先整理剧本。你想用这集的正文，还是刚才聊的故事？"),
      };
    }
    if (action.type !== "generate_video") return null;
    const targets = resolveShotTargets(action.params);
    if (targets.some(shot => hasUnresolvedVideo(ep.id, shot.id))) return null;
    const missing = targets.flatMap(shot => {
      const { videoInputMode } = videoSettings(shot, action.params);
      const grid = videoInputMode === "storyboard-grid";
      const source = grid ? shot : restoreSingleStartFrameFromHistory(shot);
      if (resolveShotVideoStartImage(source, videoInputMode) && (grid || !isShotStartFrameUsingWholeNineGrid(source))) return [];
      // With no explicit input mode the model preference is a hint, not a
      // requirement: the generated start image determines the mode on the next turn.
      return [{ shotId: shot.id, needs: grid ? "generate_nine_grid" : "generate_keyframes",
        fixedMode: Boolean(action.params.inputMode || shot.videoInputMode) }];
    });
    if (!missing.length) return null;
    return {
      frames: missing,
      summary: `视频缺少起始画面。请先提议补齐缺少的图片，不扩大原有范围，等用户确认、生成成功后再做视频：${JSON.stringify(missing)}`,
      question: td("还有 {{count}} 个镜头缺少起始画面。要先补上吗？", { count: missing.length }),
    };
  };

  const signatureFor = (action: AgentAction) => actionSignature(bindAssetTargets(action), approvalTargets(action));

  const runAgentLoop = async (
    userText: string,
    runSignal: AbortSignal,
    history: AgentLoopIteration[] = [],
    executed = new Set<string>(),
    previousProposal?: string,
  ) => {
    let requiredFrames: { shotId: string; needs: string; fixedMode: boolean }[] | undefined;
    for (let iteration = history.length + 1; iteration <= MAX_AGENT_ITERATIONS; iteration++) {
      runSignal.throwIfAborted();
      setActivity(history.length ? td("正在查看结果…") : td("正在想…"));
      let planningTools = false;
      const requested = episodeRef.current;
      const response = await streamDramaAgentTurn({
        agentId: dramaAgentId,
        systemPrompt: buildDramaAgentKodeSystemPrompt(),
        input: buildAgentInput(userText, history, previousProposal),
        modelConfig: buildDramaAgentModelConfig(),
      }, {
        signal: runSignal,
        onTextDelta: ({ text }) => {
          if (!runSignal.aborted && !planningTools) setDraftReply(text);
        },
        onEvent: event => {
          if (runSignal.aborted || event.type !== "tool:start") return;
          planningTools = true;
          setDraftReply("");
          setActivity(event.toolName === "inspect_shots" ? td("正在查看分镜…") : td("正在整理方案…"));
        },
      });
      runSignal.throwIfAborted();
      setDraftReply("");
      const step = decideDramaStep(response, executed, signatureFor);
      if (step.kind === "incomplete") {
        reply(td("这次没收到完整的回复，已暂停。可以换个说法再试一次。"), "error");
        return;
      }
      if (step.kind === "repeat") {
        reply(td("这一步已经做过了，我没有重复执行。想换个做法，可以直接告诉我。"));
        return;
      }
      if (step.kind === "answer") {
        reply(response.text.trim());
        return;
      }
      if (!sameProductionInputs(requested, episodeRef.current) || requested.shots !== episodeRef.current.shots) {
        reply(t("studio:tasks.changed"), "error");
        return;
      }
      if (step.kind === "inspect") {
        const toolResults = step.actions.map(action => {
          const targets = approvalTargets(action);
          executed.add(signatureFor(action));
          return { ...action, success: targets.length > 0, summary: inspectShots(episodeRef.current, targets) };
        });
        history = [...history, { iteration, toolResults }];
        continue;
      }
      if (step.kind === "approve") {
        // A later operation can depend on freshly generated shots or assets. Never
        // pre-authorize it against the old episode, or combine a budget handoff.
        const first = step.actions[0];
        const missing = missingPrerequisite(first);
        if (missing) {
          // Let the planner propose the prerequisite instead of presenting a
          // button that is known to fail. A repeat asks the user, never retries.
          const previous = history.at(-1)?.toolResults;
          if (previous?.some(result => result.skipped && result.type === first.type)) {
            reply(missing.question);
            return;
          }
          requiredFrames = missing.frames;
          const result = { ...first, success: false, skipped: true, summary: missing.summary };
          history = [...history, { iteration, toolResults: [result] }];
          continue;
        }
        const actions: AgentAction[] = [];
        for (const action of step.actions) {
          // Re-evaluate dependent media against actual results (including any
          // changes to the input image, text, voice, model or duration).
          if (action.type !== first.type) break;
          const targets = approvalTargets(action);
          if (!targets.length && ["edit_shot", "generate_keyframes", "generate_nine_grid", "generate_video", "generate_dubbing", "auto_production"].includes(action.type)) {
            if (actions.length) break;
            reply(td("没找到要处理的镜头。你想改第几个镜头？"));
            return;
          }
          const frames = requiredFrames;
          if (frames && ["generate_keyframes", "generate_nine_grid"].includes(action.type)) {
            const outsideScope = targets.some(shot => !frames.some(frame =>
              frame.shotId === shot.id && (!frame.fixedMode || frame.needs === action.type)));
            if (outsideScope || (action.type === "generate_keyframes" && (action.params.frameType || "start") !== "start")) {
              reply(td("补图范围和原来的镜头不一致，我没有执行。请告诉我要补哪几个镜头。"));
              return;
            }
          }
          // Bind implicit selections and name matches before any edit can change them.
          if (targets.length === 1 && action.params.scope !== "all" && !action.params.shotRange) {
            actions.push({ ...action, params: { ...action.params, shotId: targets[0].id } });
          } else {
            actions.push(bindAssetTargets(action));
          }
          if (!["edit_shot", "edit_asset", "edit_prompt_template"].includes(first.type)) break;
        }
        const previews = actions.map(buildActionPreview);
        const blocked = previews.find(item => item.unavailable);
        if (blocked?.unavailable) {
          reply(blocked.unavailable);
          return;
        }
        setPendingApproval({
          id: createApprovalId(), source: episodeRef.current, contextShotId, iteration, userText, previousProposal,
          deferred: step.actions.slice(actions.length),
          targets: actions.map(approvalTargets), actions, previews, risk: mergeRisk(previews.map(item => item.risk)),
          loopHistory: history, executedSignatures: executed, createdAt: Date.now(),
        });
        if (response.text?.trim()) reply(response.text.trim());
        return;
      }
    }
    reply(td("我先停在这里，已完成的内容会保留。想接着做就说“继续”。"));
  };

  const executeApprovedPlan = async (plan: PendingAgentApproval, runSignal: AbortSignal) => {
    const snapshot = episodeRef.current;
    const source = plan.source;
    const staleInputs = !sameProductionInputs(source, snapshot) || source.title !== snapshot.title ||
      (plan.contextShotId !== contextShotId && plan.targets.some(shots => shots.length));
    if (staleInputs || plan.actions.some((action, index) => {
      if (["analyze_script", "generate_shots", "edit_script"].includes(action.type) && source.shots !== snapshot.shots) return true;
      const current = approvalTargets(action);
      const reviewed = plan.targets[index];
      return current.length !== reviewed.length || current.some((shot, i) => shot !== reviewed[i]) ||
        JSON.stringify(plan.previews[index]) !== JSON.stringify(buildActionPreview(action));
    })) {
      reply(t("studio:tasks.changed"), "error");
      return;
    }

    // A read may be necessary again after writes, even for the same shot.
    const executed = new Set(plan.executedSignatures);
    for (const { toolResults } of plan.loopHistory) {
      for (const result of toolResults) {
        if (result.type === "inspect_shots") executed.delete(signatureFor(result));
      }
    }
    const results: AgentToolResult[] = [];
    let projectChange: ScriptProjectChange | undefined;
    for (const [index, action] of plan.actions.entries()) {
      if (runSignal.aborted || results.some(result => !result.success)) break;
      const key = actionSignature(action, plan.targets[index]);
      if (executed.has(key)) break;
      setActivity(td("正在{{action}}…", { action: getActionLabel(action.type) }));
      try {
        const outcome = await executeAction(action, runSignal);
        signal.throwIfAborted();
        const result = typeof outcome === "string" ? { summary: outcome, success: true } : outcome;
        projectChange = result.projectChange;
        results.push({ ...action, summary: result.summary, success: result.success });
        executed.add(key);
      } catch (error) {
        signal.throwIfAborted();
        if (runSignal.aborted) {
          results.push({ ...action, success: false, skipped: true, summary: td("已停止，完成的内容会保留。") });
          break;
        }
        results.push({ ...action, success: false, skipped: error instanceof OperationDeclined, summary: handleApiError(error) });
        if (!(error instanceof OperationDeclined)) maybeHandleAccountSetupError(error);
      }
    }
    if (!results.length) return;

    const completed = plan.previews.filter((preview, index) =>
      preview.actionType !== "auto_production" && results[index]?.success,
    );
    const applied = episodeRef.current;
    const changedContent = (Object.keys(applied) as (keyof WorkspaceEpisode)[]).some(key =>
      isUndoableField(key) && applied[key] !== snapshot[key]);
    const partialMedia = ["generate_asset_images", "generate_keyframes", "generate_nine_grid", "generate_video", "generate_dubbing"].includes(results[0].type);
    if ((changedContent || projectChange) && (completed.length || partialMedia)) {
      const changed = partialMedia ? plan.previews : completed;
      const change: AgentChangeSet = {
        id: createChangeSetId(), iteration: plan.iteration, createdAt: Date.now(),
        summary: changed.map(item => item.label).join("、"),
        details: changed.flatMap(item => [item.summary, ...item.details]),
        snapshot, applied, projectChange, status: "open",
      };
      setChangeSets(items => [change, ...items].slice(0, MAX_CHANGESETS));
    }
    if (completed.length) {
      updateProjectMemoryState(prev => upsertDramaAgentDecision(prev,
        `已确认执行：${completed.map(item => item.summary).join("、").slice(0, 140)}`));
    }

    // Stop has a single acknowledgement in handleSend. Keep completed work undoable,
    // but never turn an abort into a failure, a success message or another loop turn.
    if (runSignal.aborted) return;
    const failed = results.find(result => !result.success);
    const handoff = results.find(result => result.type === "auto_production");
    const summary = failed?.summary || handoff?.summary || (results.length === 1
      ? td("已{{action}}", { action: results[0].type === "edit_shot" ? plan.previews[0].summary : getActionLabel(results[0].type) })
      : td("已完成 {{count}} 项修改", { count: results.length }));
    const messageId = createMessageId();
    appendMessage({
      id: messageId, role: "assistant", content: summary,
      tone: failed?.skipped || handoff ? "info" : failed ? "error" : "success",
      toolCalls: results.map((result, index) => ({
        id: `${messageId}_${index}`, name: result.type, label: getActionLabel(result.type),
        status: result.skipped ? "skipped" : result.success ? "success" : "error", inputSummary: plan.previews[index].summary,
        outputSummary: result.success && result.type === "edit_shot"
          ? plan.previews[index].details.join("；") : result.summary,
      })),
    });
    // Never auto-retry a failed or partially completed generation, or continue
    // past the separate production budget dialog as if media already existed.
    if (failed || handoff) return;
    runSignal.throwIfAborted();
    await runAgentLoop(plan.userText, runSignal, [
      ...plan.loopHistory, {
        iteration: plan.iteration,
        toolResults: [...results, ...plan.deferred.map(action => ({
          ...action, success: false, skipped: true, summary: "尚未执行，请根据最新结果判断是否仍需提议。",
        }))],
      },
    ], executed, plan.previousProposal);
  };

  const handleSend = async (value: string, button?: 'approve' | 'cancel') => {
    const userText = value.trim();
    if (signal.aborted || activeRun.current || restoring || isResettingKodeSessions || (!userText && !button)) return;
    const plan = pendingApproval;
    if (button && !plan) return;
    const intent = plan && (button || resolvePendingApprovalIntent(userText));
    if (intent !== 'cancel' && stageGeneratingRef.current) return;
    if (userText) appendMessage({ id: createMessageId(), role: "user", content: userText });
    if (plan) setPendingApproval(null);
    if (intent === 'cancel') {
      reply(td("已取消这份方案，没有执行。"));
      return;
    }
    if (!plan && isProjectCapabilityQuestion(userText)) {
      reply(buildProjectCapabilityReply(projectRef.current, episodeRef.current));
      return;
    }
    if (!plan) {
      const route = detectAgentWorkspaceRoute(userText, episodeRef.current);
      if (route.target === 'cutos-editor' && route.reason) {
        saveAgentHandoff(createCutOSEditorHandoff(userText, route.reason));
        if (episodeRef.current.stage !== 'export') onRequestStageChange?.('export');
        reply(td("这一步交给剪辑助手了，你可以在“剪辑交付”里继续。"));
        return;
      }
    }

    const controller = new AbortController();
    activeRun.current = controller;
    const stop = () => controller.abort();
    signal.addEventListener("abort", stop, { once: true });
    const runSignal = controller.signal;
    onGeneratingChange?.(true);
    try {
      if (intent === 'approve' && plan) {
        await executeApprovedPlan(plan, runSignal);
      } else {
        // Free text replaces the pending proposal. Keep confirmed outcomes, never
        // reuse consent, and let the user change scope without first cancelling.
        const superseded = plan && JSON.stringify({
          request: plan.userText, proposed: plan.actions, deferred: plan.deferred,
        }).slice(0, 3200);
        await runAgentLoop(userText, runSignal, plan?.loopHistory, plan?.executedSignatures, superseded);
      }
    } catch (error) {
      if (!runSignal.aborted) {
        const message = handleApiError(error);
        reply(td("这一步没完成：{{message}}", { message }), "error");
        maybeHandleAccountSetupError(error);
      }
    } finally {
      signal.removeEventListener("abort", stop);
      activeRun.current = null;
      if (!signal.aborted) {
        if (controller.signal.aborted) reply(td("已停止，完成的内容会保留。"));
        setActivity("");
        setDraftReply("");
        setStopping(false);
        onGeneratingChange?.(false);
      }
    }
  };

  const handleRollbackChangeSet = async (changeSetId: string) => {
    if (signal.aborted || restoring || isResettingKodeSessions || activeRun.current || pendingApproval || stageGeneratingRef.current) return;
    const latestOpenChangeSet = changeSets.find(
      (item) => item.status === "open",
    );
    if (!latestOpenChangeSet || latestOpenChangeSet.id !== changeSetId) {
      showAlert(td("请先撤销较新的修改"), { type: "warning" });
      return;
    }

    const current = episodeRef.current;
    const restored = revertAgentChanges(current, latestOpenChangeSet);
    const change = latestOpenChangeSet.projectChange;
    const project = projectRef.current;
    if (!restored || (change && (project?.id !== change.projectId ||
      (Object.keys(change.after) as (keyof SeriesProject)[]).some(key =>
        JSON.stringify(project[key]) !== JSON.stringify(change.after[key]))))) {
      showAlert(t("studio:tasks.rollbackConflict"), { type: "warning" });
      return;
    }
    const next = withDestructiveApproval(current, restored, "drama-agent-undo");
    if (change) {
      setRestoring(true);
      onGeneratingChange?.(true);
      try {
        const saved = await persistEpisodeAndProject(change.projectId, change.before, next, {
          expectedSettings: change.after, signal,
        });
        if (signal.aborted || episodeRef.current.id !== saved.episode.id) return;
        // Keep the original field identities for a second undo, but not an old
        // storage revision or a consumed destructive-change approval.
        updateEpisodeSafe(() => ({
          ...restored, storageRevision: saved.episode.storageRevision,
          lastModified: saved.episode.lastModified, destructiveChangeApproval: undefined,
        }), change.before);
      } catch {
        if (!signal.aborted) showAlert(t("studio:tasks.rollbackConflict"), { type: "warning" });
        return;
      } finally {
        if (!signal.aborted) {
          setRestoring(false);
          onGeneratingChange?.(false);
        }
      }
    } else {
      updateEpisodeSafe(() => next);
    }
    updateProjectMemoryState(prev => upsertDramaAgentDecision(prev, `已撤销：${latestOpenChangeSet.summary}，以当前项目为准。`));
    setChangeSets((prev) =>
      prev.map((item) =>
        item.id === changeSetId ? { ...item, status: "reverted" } : item,
      ),
    );
    appendMessage({
      id: createMessageId(),
      role: "assistant",
      tone: "success",
      content: td("已撤销：{{summary}}", { summary: latestOpenChangeSet.summary }),
    });
  };

  const handleMemoryBriefChange = (
    fieldKey: DramaAgentBriefFieldKey,
    value: string,
  ) => {
    if (stageGeneratingRef.current) return;
    updateProjectMemoryState((prev) => ({
      ...prev,
      brief: {
        ...prev.brief,
        [fieldKey]: value || undefined,
      },
    }));
  };

  const handleMemoryBibleChange = (
    fieldKey: keyof DramaAgentMemory["bible"],
    value: string,
  ) => {
    updateProjectMemoryState((prev) => ({
      ...prev,
      bible: {
        ...prev.bible,
        [fieldKey]: value || undefined,
      },
    }));
  };

  return (
    <DramaAgentChat
      key={episodeMessageKey}
      open={open}
      setOpen={setOpen}
      launcherRef={launcherRef}
      episode={episode}
      contextShotId={contextShotId}
      messages={messages}
      draftReply={draftReply}
      activity={activity}
      stopping={stopping}
      toast={toastMessage}
      stageBusy={isStageGenerating}
      resetting={isResettingKodeSessions || restoring}
      pending={pendingApproval}
      memory={projectMemory}
      changes={changeSets}
      onSend={handleSend}
      onStop={() => {
        setStopping(true);
        activeRun.current?.abort();
      }}
      onReset={resetConversation}
      onRollback={handleRollbackChangeSet}
      onBriefChange={handleMemoryBriefChange}
      onBibleChange={handleMemoryBibleChange}
    />
  );
};

export default DramaAgent;
