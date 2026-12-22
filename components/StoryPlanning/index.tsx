import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { EpisodeSaveState } from '../../services/scriptRecovery';
import type { ProductionApproval } from '../../services/productionBudget';
import { useTranslation } from 'react-i18next';
import {
  AutoProductionPlan,
  WorkspaceEpisode,
  ScriptData,
  ScriptGenerationCheckpoint,
  ScriptGenerationStep,
  SeriesProject,
  Shot,
  AspectRatio,
  ScriptGenerationMode,
  ContentBrief,
} from '../../core/types';
import { useAlert } from '../GlobalAlert';
import {
  checkApiKey,
  parseScriptStructure,
  enrichScriptDataVisuals,
  generateShotList,
  continueScript,
  continueScriptStream,
  rewriteScript,
  rewriteScriptStream,
  rewriteScriptSegment,
  rewriteScriptSegmentStream,
  setScriptLogCallback,
  clearScriptLogCallback,
  logScriptProgress,
  inferVisualStyleFromImage,
} from '../../services/aiService';
import { getFinalValue, validateConfig } from './utils';
import { DEFAULTS, SCRIPT_SOFT_LIMIT, SCRIPT_HARD_LIMIT } from './constants';
import ConfigPanel from './ConfigPanel';
import ScriptEditor from './ScriptEditor';
import SceneBreakdown from './SceneBreakdown';
import AutoProductionModal from './AutoProductionModal';
import AssetMatchDialog from './AssetMatchDialog';
import { findAssetMatches, applyAssetMatches, AssetMatchResult } from '../../services/assetMatchService';
import { loadSeriesProject } from '../../services/workspaceRepository';
import { resolvePromptTemplateConfig } from '../../services/promptTemplateService';
import { parseDurationToSeconds } from '../../services/durationParser';
import { getDefaultVideoDuration } from '../../services/modelRegistry';
import { invalidateAutoVideoPrompt } from '../../services/videoPromptSyncService';
import {
  AccountSetupGuideKind,
  getAccountSetupErrorMessage,
  getAccountSetupGuideKindForError,
  getAccountSetupTargetTab,
} from '../../services/accountSetupGuide';
import { resolveProjectAspectRatio } from '../../services/projectAspectRatioService';
import { isPlaceholderProjectTitle } from '../../services/projectNaming';
import { normalizeWorldview } from '../../services/worldviewService';
import { getContentBriefDecisionPayload, runStoryPreflight } from '../../services/contentPreflightService';
import {
  clearScriptEditorSelection,
  saveScriptEditorSelection,
} from '../../services/scriptEditorSelectionService';
import SystemNotificationToggle from '../SystemNotificationToggle';
import { sendBrowserNotification } from '../../services/browserNotificationService';
import {
  applyManualAutoProductionShotOverride,
  type ShotPlanChange,
  buildAutoProductionPlan,
  mergeAutoProductionPlanRecommendation,
  recommendAutoProductionPlanWithAI,
} from '../../services/autoProductionService';
import {
  filterBySceneIdCompat,
  getNextMainShotId,
  getNextSubShotId,
  getShotDisplayLabel,
  sceneIdsMatch,
  getShotGroupPrefix,
  shotBelongsToGroup,
} from '../../services/storyboardIdUtils';
import {
  assessDestructiveEpisodeChange,
  buildHighRiskOperationWarning,
  createDestructiveChangeApproval,
} from '../../services/destructiveChangeGuard';

interface Props {
  project: WorkspaceEpisode;
  seriesProject?: SeriesProject | null;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
  updateSeriesProject?: (updates: Partial<SeriesProject>) => void;
  onShowModelConfig?: () => void;
  onRequestBriefSetup?: (snapshot?: { brief: ContentBrief; rawScript: string }) => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
  onDraftPendingChange?: (isPending: boolean) => void;
  onOpenAccount?: (path: string) => void;
  saveState?: EpisodeSaveState;
  onSave?: () => void;
  onStartAutoProduction?: (plan: AutoProductionPlan, approval: ProductionApproval) => Promise<void> | void;
  isAutoProductionRunning?: boolean;
  isExternalGenerating?: boolean;
}

type TabMode = 'story' | 'script';
type AnalyzeRunStep = ScriptGenerationStep | 'done';

const DURATION_PRESET_VALUES = new Set(['30s', '60s', '120s', '300s']);
const VISUAL_STYLE_PRESET_VALUES = new Set([
  'anime',
  '2d-animation',
  '3d-animation',
  'cyberpunk',
  'oil-painting',
  'live-action',
]);

interface DurationOverflowWarning {
  targetDurationLabel: string;
  targetSeconds: number;
  sceneCount: number;
  planningUnitCount: number;
  planningBasisLabel: string;
  defaultShotDuration: number;
  recommendedShotBudget: number;
  minimumDurationSeconds: number;
}

const StoryPlanning: React.FC<Props> = ({
  project,
  seriesProject,
  updateProject,
  updateSeriesProject,
  onShowModelConfig,
  onRequestBriefSetup,
  onGeneratingChange,
  onDraftPendingChange,
  onOpenAccount,
  saveState,
  onSave,
  onStartAutoProduction,
  isAutoProductionRunning = false,
  isExternalGenerating = false,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const focusScript = new URLSearchParams(location.search).get('focus') === 'script';
  const { showAlert } = useAlert();
  const { t } = useTranslation(['storyPlanning', 'common']);
  const promptTemplates = useMemo(
    () => resolvePromptTemplateConfig(project.promptTemplateOverrides),
    [project.promptTemplateOverrides]
  );
  const [activeTab, setActiveTab] = useState<TabMode>(project.scriptData && !focusScript ? 'script' : 'story');
  const worldviewSeed = useMemo(
    () => {
      const normalized = normalizeWorldview(seriesProject?.worldview);
      return JSON.stringify({
        ...normalized,
        map: {
          ...normalized.map,
          image: normalized.map.image ? '__HAS_MAP_IMAGE__' : '',
        },
      });
    },
    [seriesProject?.worldview]
  );

  const getDraftValue = (selected: string, customInput: string, fallback: string): string => {
    if (selected !== 'custom') return selected;
    const trimmed = customInput.trim();
    return trimmed || fallback;
  };

  const hashRaw = (raw: string): string => {
    let hash = 5381;
    for (let i = 0; i < raw.length; i += 1) {
      hash = ((hash << 5) + hash) ^ raw.charCodeAt(i);
    }
    return `${(hash >>> 0).toString(16)}-${raw.length}`;
  };

  // Approval metadata is runtime state, rather than a production input. Do
  // not include timestamps, fingerprints or version counters in resumable
  // generation keys: every click on "continue" would otherwise create a new
  // key and make a persisted checkpoint look stale.
  const getBriefConfigPayload = (brief?: ContentBrief): ContentBrief =>
    getContentBriefDecisionPayload(brief);

  const buildAnalyzeConfigKey = (input: {
    script: string;
    generationMode: ScriptGenerationMode;
    language: string;
    targetDuration: string;
    model: string;
    visualStyle: string;
    enableQualityCheck: boolean;
    worldviewSeed?: string;
    contentBrief?: ContentBrief;
  }): string => {
    const raw = JSON.stringify({
      ...input,
      contentBrief: getBriefConfigPayload(input.contentBrief),
    });
    return `v1-${hashRaw(raw)}`;
  };

  const buildStepKey = (step: ScriptGenerationStep, payload: Record<string, unknown>): string => {
    return `${step}-${hashRaw(JSON.stringify(payload))}`;
  };

  const normalizeAssetKey = (value: string): string => {
    return String(value || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const cloneScriptData = (data: ScriptData): ScriptData => {
    if (typeof structuredClone === 'function') {
      return structuredClone(data);
    }
    return JSON.parse(JSON.stringify(data)) as ScriptData;
  };

  const formatSecondsLabel = (totalSeconds: number): string => {
    const safeSeconds = Math.max(0, Math.round(totalSeconds));
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;
    if (minutes <= 0) {
      return t('storyPlanning:page.duration.secondsOnly', { count: safeSeconds });
    }
    if (seconds === 0) {
      return t('storyPlanning:page.duration.minutesOnly', { count: minutes });
    }
    return t('storyPlanning:page.duration.minutesAndSeconds', { minutes, seconds });
  };

  const getDurationOverflowWarning = (
    scriptData: ScriptData,
    targetDuration: string
  ): DurationOverflowWarning | null => {
    const targetSeconds = parseDurationToSeconds(targetDuration);
    const sceneCount = Array.isArray(scriptData.scenes) ? scriptData.scenes.length : 0;
    if (!targetSeconds || sceneCount <= 0) return null;

    const defaultShotDuration = Math.max(1, Number(getDefaultVideoDuration()) || 8);
    const authoredShotCount =
      scriptData.sourceMode === 'storyboard-to-storyboard'
        ? (scriptData.storyboardDrafts || []).length
        : 0;
    const planningUnitCount = authoredShotCount > 0 ? authoredShotCount : sceneCount;
    const recommendedShotBudget = Math.max(1, Math.round(targetSeconds / defaultShotDuration));
    const minimumDurationSeconds = planningUnitCount * defaultShotDuration;

    if (minimumDurationSeconds <= targetSeconds) {
      return null;
    }

    return {
      targetDurationLabel: targetDuration,
      targetSeconds,
      sceneCount,
      planningUnitCount,
      planningBasisLabel:
        authoredShotCount > 0
          ? t('storyPlanning:page.duration.planningShots', { count: planningUnitCount })
          : t('storyPlanning:page.duration.planningScenes', { count: planningUnitCount }),
      defaultShotDuration,
      recommendedShotBudget,
      minimumDurationSeconds,
    };
  };

  const confirmDurationOverflow = (warning: DurationOverflowWarning): Promise<boolean> => {
    const message = [
      t('storyPlanning:page.duration.warningLine1', {
        targetDurationLabel: warning.targetDurationLabel,
        targetSeconds: warning.targetSeconds,
      }),
      t('storyPlanning:page.duration.warningLine2', {
        defaultShotDuration: warning.defaultShotDuration,
        recommendedShotBudget: warning.recommendedShotBudget,
      }),
      t('storyPlanning:page.duration.warningLine3', {
        planningBasisLabel: warning.planningBasisLabel,
        minimumDurationSeconds: warning.minimumDurationSeconds,
        formattedDuration: formatSecondsLabel(warning.minimumDurationSeconds),
      }),
      t('storyPlanning:page.duration.warningLine4')
    ].join('\n\n');

    return new Promise(resolve => {
      showAlert(message, {
        title: t('storyPlanning:page.duration.warningTitle'),
        type: 'warning',
        showCancel: true,
        confirmText: t('storyPlanning:page.duration.continueGenerate'),
        cancelText: t('storyPlanning:page.duration.adjustDuration'),
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false)
      });
    });
  };

  const dedupeByKey = <T,>(items: T[], getKey: (item: T) => string): T[] => {
    const map = new Map<string, T>();
    items.forEach(item => map.set(getKey(item), item));
    return Array.from(map.values());
  };

  const rebuildAssetRefsFromScriptData = (
    scriptData: ScriptData
  ): Pick<WorkspaceEpisode, 'characterRefs' | 'sceneRefs' | 'propRefs'> => {
    const characterRefs = dedupeByKey(
      (scriptData.characters || [])
        .filter(char => !!char.libraryId)
        .map(char => ({
          characterId: char.libraryId as string,
          syncedVersion: char.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.characterId
    );

    const sceneRefs = dedupeByKey(
      (scriptData.scenes || [])
        .filter(scene => !!scene.libraryId)
        .map(scene => ({
          sceneId: scene.libraryId as string,
          syncedVersion: scene.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.sceneId
    );

    const propRefs = dedupeByKey(
      (scriptData.props || [])
        .filter(prop => !!prop.libraryId)
        .map(prop => ({
          propId: prop.libraryId as string,
          syncedVersion: prop.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.propId
    );

    return { characterRefs, sceneRefs, propRefs };
  };

  const attachGenerationMeta = (
    source: ScriptData,
    patch: Partial<NonNullable<ScriptData['generationMeta']>>
  ): ScriptData => ({
    ...source,
    generationMeta: {
      ...(source.generationMeta || {}),
      ...patch,
      generatedAt: Date.now()
    }
  });

  const buildReuseLookup = <T extends { id: string }>(
    items: T[],
    getKey: (item: T) => string
  ): { byId: Map<string, T>; byKey: Map<string, T> } => {
    const byId = new Map<string, T>();
    const byKey = new Map<string, T>();
    for (const item of items) {
      const id = String(item.id);
      byId.set(id, item);
      const key = normalizeAssetKey(getKey(item));
      if (key && !byKey.has(key)) {
        byKey.set(key, item);
      }
    }
    return { byId, byKey };
  };

  const reuseVisualDataFromPrevious = (
    current: ScriptData,
    previous: ScriptData | null,
    reuseArtDirection: boolean
  ): ScriptData => {
    if (!previous) return current;
    const next = cloneScriptData(current);

    const previousCharacters = buildReuseLookup(previous.characters || [], (item) => item.name);
    next.characters = (next.characters || []).map((character) => {
      const direct = previousCharacters.byId.get(String(character.id));
      const byName = previousCharacters.byKey.get(normalizeAssetKey(character.name));
      const match = direct || byName;
      if (!match) return character;
      return {
        ...character,
        visualPrompt: character.visualPrompt || match.visualPrompt,
        negativePrompt: character.negativePrompt || match.negativePrompt,
        promptVersions: character.promptVersions || match.promptVersions,
        referenceImage: character.referenceImage || match.referenceImage,
        turnaround: character.turnaround || match.turnaround,
        variations: character.variations?.length ? character.variations : (match.variations || []),
        status: character.status || match.status,
        libraryId: character.libraryId || match.libraryId,
        libraryVersion: character.libraryVersion || match.libraryVersion,
        version: character.version || match.version
      };
    });

    const previousScenes = buildReuseLookup(previous.scenes || [], (item) => item.location);
    next.scenes = (next.scenes || []).map((scene) => {
      const direct = previousScenes.byId.get(String(scene.id));
      const byLocation = previousScenes.byKey.get(normalizeAssetKey(scene.location));
      const match = direct || byLocation;
      if (!match) return scene;
      return {
        ...scene,
        visualPrompt: scene.visualPrompt || match.visualPrompt,
        negativePrompt: scene.negativePrompt || match.negativePrompt,
        promptVersions: scene.promptVersions || match.promptVersions,
        referenceImage: scene.referenceImage || match.referenceImage,
        status: scene.status || match.status,
        libraryId: scene.libraryId || match.libraryId,
        libraryVersion: scene.libraryVersion || match.libraryVersion,
        version: scene.version || match.version
      };
    });

    const previousProps = buildReuseLookup(previous.props || [], (item) => item.name);
    next.props = (next.props || []).map((prop) => {
      const direct = previousProps.byId.get(String(prop.id));
      const byName = previousProps.byKey.get(normalizeAssetKey(prop.name));
      const match = direct || byName;
      if (!match) return prop;
      return {
        ...prop,
        visualPrompt: prop.visualPrompt || match.visualPrompt,
        negativePrompt: prop.negativePrompt || match.negativePrompt,
        promptVersions: prop.promptVersions || match.promptVersions,
        referenceImage: prop.referenceImage || match.referenceImage,
        status: prop.status || match.status,
        libraryId: prop.libraryId || match.libraryId,
        libraryVersion: prop.libraryVersion || match.libraryVersion,
        version: prop.version || match.version
      };
    });

    if (reuseArtDirection && !next.artDirection && previous.artDirection) {
      next.artDirection = previous.artDirection;
    }

    return next;
  };

  const hydrateScriptDataMeta = (
    source: ScriptData,
    params: {
      targetDuration: string;
      generationMode: ScriptGenerationMode;
      language: string;
      visualStyle: string;
      model: string;
      localTitle: string;
    }
  ): ScriptData => {
    const next: ScriptData = {
      ...source,
      sourceMode: params.generationMode,
      targetDuration: params.targetDuration,
      language: params.language,
      visualStyle: params.visualStyle,
      shotGenerationModel: params.model
    };
    const trimmedTitle = params.localTitle.trim();
    if (!isPlaceholderProjectTitle(trimmedTitle)) {
      next.title = trimmedTitle;
    }
    return next;
  };

  const createAnalyzeCheckpoint = (
    step: ScriptGenerationStep,
    configKey: string,
    scriptData?: ScriptData | null
  ): ScriptGenerationCheckpoint => ({
    step,
    configKey,
    scriptData: scriptData || null,
    updatedAt: Date.now()
  });

  const isAbortError = (err: unknown, signal?: AbortSignal): boolean => {
    if (signal?.aborted) return true;
    const message = String((err as any)?.message || '').toLowerCase();
    return (
      message.includes('abort') ||
      message.includes('aborted') ||
      message.includes('cancel') ||
      message.includes('canceled') ||
      message.includes('取消')
    );
  };
  
  // Configuration state
  const [localScript, setLocalScript] = useState(project.rawScript);
  const [localTitle, setLocalTitle] = useState(project.title);
  const [localScriptGenerationMode, setLocalScriptGenerationMode] = useState<ScriptGenerationMode>(
    project.scriptGenerationMode || project.scriptData?.sourceMode || 'novel-to-storyboard'
  );
  const [localDuration, setLocalDuration] = useState(project.targetDuration || DEFAULTS.duration);
  const [localLanguage, setLocalLanguage] = useState(project.language || DEFAULTS.language);
  const [localModel, setLocalModel] = useState(project.shotGenerationModel || DEFAULTS.model);
  const [localVisualStyle, setLocalVisualStyle] = useState(project.visualStyle || DEFAULTS.visualStyle);
  const [localAspectRatio, setLocalAspectRatio] = useState<AspectRatio>(() => resolveProjectAspectRatio(project));
  const [enableQualityCheck, setEnableQualityCheck] = useState(true);
  const [customDurationInput, setCustomDurationInput] = useState('');
  const [customModelInput, setCustomModelInput] = useState('');
  const [customStyleInput, setCustomStyleInput] = useState('');
  const [customStylePreviewImage, setCustomStylePreviewImage] = useState('');
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number } | null>(null);
  const [showAutoProductionModal, setShowAutoProductionModal] = useState(false);
  const [autoProductionPlanDraft, setAutoProductionPlanDraft] = useState<AutoProductionPlan | null>(null);
  const [isAutoProductionPlanLoading, setIsAutoProductionPlanLoading] = useState(false);
  const autoProductionPlanAbortRef = useRef<AbortController | null>(null);
  const buildCurrentContentBrief = (): ContentBrief => ({
    ...(project.contentBrief || project.scriptData?.contentBrief || seriesProject?.contentBrief || {}),
  });
  const commitLocalScript = (nextScript: string) => {
    setLocalScript(nextScript);
    updateProject((previous) => previous.rawScript === nextScript ? previous : {
      ...previous,
      rawScript: nextScript,
      scriptGenerationCheckpoint: null,
    });
  };
  const projectDisplayName =
    localTitle?.trim() ||
    project.title?.trim() ||
    project.scriptData?.title?.trim() ||
    t('storyPlanning:page.projectFallback');
  const baseAutoProductionPlan = useMemo(
    () => (project.scriptData && project.shots.length > 0 ? buildAutoProductionPlan(project) : null),
    [project]
  );

  const notifyScriptCompletion = (title: string, body: string, tag: string) => {
    void sendBrowserNotification({
      title,
      body: `${body} · ${projectDisplayName}`,
      tag: `stage-script-${project.id}-${tag}`,
    });
  };

  const confirmHighRiskOperation = (
    operationLabel: string,
    warningMessage: string,
    confirmText = t('storyPlanning:page.continueAction')
  ): Promise<boolean> => new Promise(resolve => {
    showAlert(warningMessage, {
      title: t('storyPlanning:page.confirmHighRiskTitle', { operation: operationLabel }),
      type: 'warning',
      showCancel: true,
      confirmText,
      cancelText: t('common:actions.cancel'),
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });

  const withDestructiveApproval = (
    patch: Partial<WorkspaceEpisode>,
    reason: string
  ): Partial<WorkspaceEpisode> => {
    const nextEpisode: WorkspaceEpisode = { ...project, ...patch };
    const assessment = assessDestructiveEpisodeChange(project, nextEpisode);
    if (!assessment.requiresConfirmation) return patch;
    return {
      ...patch,
      destructiveChangeApproval: createDestructiveChangeApproval(assessment.fingerprint, reason),
    };
  };
  
  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [isInferringVisualStyle, setIsInferringVisualStyle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setAccountSetupGuide] = useState<AccountSetupGuideKind | null>(null);
  const [processingMessage, setProcessingMessage] = useState('');
  const [processingLogs, setProcessingLogs] = useState<string[]>([]);

  // Asset match state
  const [pendingParseResult, setPendingParseResult] = useState<{
    scriptData: ScriptData;
    shots: Shot[];
    matches: AssetMatchResult;
    title: string;
  } | null>(null);

  // Editing state - unified
  const [editingCharacterId, setEditingCharacterId] = useState<string | null>(null);
  const [editingCharacterPrompt, setEditingCharacterPrompt] = useState('');
  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [editingShotPrompt, setEditingShotPrompt] = useState('');
  const [editingShotCharactersId, setEditingShotCharactersId] = useState<string | null>(null);
  const [editingShotActionId, setEditingShotActionId] = useState<string | null>(null);
  const [editingShotActionText, setEditingShotActionText] = useState('');
  const [editingShotDialogueText, setEditingShotDialogueText] = useState('');
  const [lastRewriteSnapshot, setLastRewriteSnapshot] = useState<string | null>(null);
  const analyzeAbortControllerRef = useRef<AbortController | null>(null);
  const persistedEditorStateRef = useRef({
    episodeId: project.id,
    rawScript: project.rawScript,
    title: project.title,
    generationMode: project.scriptGenerationMode || project.scriptData?.sourceMode || 'novel-to-storyboard',
    targetDuration: project.targetDuration || DEFAULTS.duration,
    language: project.language || DEFAULTS.language,
    model: project.shotGenerationModel || DEFAULTS.model,
    visualStyle: project.visualStyle || DEFAULTS.visualStyle,
    aspectRatio: resolveProjectAspectRatio(project),
  });
  const editorDraftRef = useRef({
    rawScript: localScript,
    title: localTitle,
    generationMode: localScriptGenerationMode,
    targetDuration: getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration),
    language: localLanguage,
    model: getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model),
    visualStyle: getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle),
    aspectRatio: localAspectRatio,
  });
  editorDraftRef.current = {
    rawScript: localScript,
    title: localTitle,
    generationMode: localScriptGenerationMode,
    targetDuration: getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration),
    language: localLanguage,
    model: getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model),
    visualStyle: getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle),
    aspectRatio: localAspectRatio,
  };

  useEffect(() => {
    setLocalScript(project.rawScript);
    setLocalTitle(project.title);
    setLocalScriptGenerationMode(project.scriptGenerationMode || project.scriptData?.sourceMode || 'novel-to-storyboard');
    setLocalDuration(project.targetDuration || DEFAULTS.duration);
    setLocalLanguage(project.language || DEFAULTS.language);
    setLocalModel(project.shotGenerationModel || DEFAULTS.model);
    setLocalVisualStyle(project.visualStyle || DEFAULTS.visualStyle);
    setLocalAspectRatio(resolveProjectAspectRatio(project));
    setEnableQualityCheck(true);
    setCustomStylePreviewImage('');
    setRewriteInstruction('');
    setSelectionRange(null);
    setLastRewriteSnapshot(null);
    setIsInferringVisualStyle(false);
    setAutoProductionPlanDraft(null);
    setIsAutoProductionPlanLoading(false);
    autoProductionPlanAbortRef.current?.abort();
    autoProductionPlanAbortRef.current = null;
  }, [project.id]);

  useEffect(() => {
    const previous = persistedEditorStateRef.current;
    const next = {
      episodeId: project.id,
      rawScript: project.rawScript,
      title: project.title,
      generationMode: project.scriptGenerationMode || project.scriptData?.sourceMode || 'novel-to-storyboard',
      targetDuration: project.targetDuration || DEFAULTS.duration,
      language: project.language || DEFAULTS.language,
      model: project.shotGenerationModel || DEFAULTS.model,
      visualStyle: project.visualStyle || DEFAULTS.visualStyle,
      aspectRatio: resolveProjectAspectRatio(project),
    };
    const draft = editorDraftRef.current;
    const episodeChanged = previous.episodeId !== next.episodeId;
    persistedEditorStateRef.current = next;

    if (episodeChanged || (next.rawScript !== previous.rawScript && draft.rawScript === previous.rawScript)) {
      setLocalScript(next.rawScript);
    }
    if (episodeChanged || (next.title !== previous.title && draft.title === previous.title)) {
      setLocalTitle(next.title);
    }
    if (episodeChanged || (next.generationMode !== previous.generationMode && draft.generationMode === previous.generationMode)) {
      setLocalScriptGenerationMode(next.generationMode);
    }
    if (episodeChanged || (next.language !== previous.language && draft.language === previous.language)) {
      setLocalLanguage(next.language);
    }
    if (episodeChanged || (next.model !== previous.model && draft.model === previous.model)) {
      setLocalModel(next.model);
      setCustomModelInput('');
    }
    if (episodeChanged || (next.targetDuration !== previous.targetDuration && draft.targetDuration === previous.targetDuration)) {
      if (DURATION_PRESET_VALUES.has(next.targetDuration)) {
        setLocalDuration(next.targetDuration);
        setCustomDurationInput('');
      } else {
        setLocalDuration('custom');
        setCustomDurationInput(next.targetDuration);
      }
    }
    if (episodeChanged || (next.visualStyle !== previous.visualStyle && draft.visualStyle === previous.visualStyle)) {
      if (VISUAL_STYLE_PRESET_VALUES.has(next.visualStyle)) {
        setLocalVisualStyle(next.visualStyle);
        setCustomStyleInput('');
      } else {
        setLocalVisualStyle('custom');
        setCustomStyleInput(next.visualStyle);
      }
    }
    if (episodeChanged || (next.aspectRatio !== previous.aspectRatio && draft.aspectRatio === previous.aspectRatio)) {
      setLocalAspectRatio(next.aspectRatio);
    }
  }, [
    project.id,
    project.rawScript,
    project.title,
    project.scriptGenerationMode,
    project.scriptData?.sourceMode,
    project.targetDuration,
    project.language,
    project.shotGenerationModel,
    project.visualStyle,
    project.aspectRatio,
  ]);

  useEffect(() => {
    const episodeId = String(project.id || '').trim();
    if (!episodeId) return;

    if (!selectionRange || selectionRange.end <= selectionRange.start) {
      clearScriptEditorSelection(episodeId);
      return;
    }

    const selectedText = localScript.slice(
      selectionRange.start,
      selectionRange.end,
    );
    if (!selectedText.trim()) {
      clearScriptEditorSelection(episodeId);
      return;
    }

    saveScriptEditorSelection(episodeId, {
      start: selectionRange.start,
      end: selectionRange.end,
      selectedText,
      scriptLength: localScript.length,
    });
  }, [project.id, localScript, selectionRange]);

  useEffect(() => {
    if (!showAutoProductionModal) {
      autoProductionPlanAbortRef.current?.abort();
      autoProductionPlanAbortRef.current = null;
      setIsAutoProductionPlanLoading(false);
      return;
    }

    if (!baseAutoProductionPlan) {
      setAutoProductionPlanDraft(null);
      setIsAutoProductionPlanLoading(false);
      return;
    }

    setAutoProductionPlanDraft(baseAutoProductionPlan);
  }, [showAutoProductionModal, baseAutoProductionPlan]);

  const handleRecommendPlan = () => {
    if (!baseAutoProductionPlan || isAutoProductionPlanLoading) return;
    setIsAutoProductionPlanLoading(true);

    const controller = new AbortController();
    autoProductionPlanAbortRef.current?.abort();
    autoProductionPlanAbortRef.current = controller;

    void recommendAutoProductionPlanWithAI(project, baseAutoProductionPlan, controller.signal)
      .then((recommendedPlan) => {
        if (controller.signal.aborted) return;
        setAutoProductionPlanDraft((currentPlan) => {
          if (!currentPlan) return recommendedPlan;
          return mergeAutoProductionPlanRecommendation(project, currentPlan, recommendedPlan);
        });
      })
      .catch((error: any) => {
        if (controller.signal.aborted || error?.message?.includes('Request cancelled')) return;
        console.warn('[StoryPlanning] Failed to load AI auto production recommendations:', error);
        showAlert(error?.message || t('studio:autoProduction.failed'), { type: 'error' });
      })
      .finally(() => {
        if (autoProductionPlanAbortRef.current !== controller) return;
        autoProductionPlanAbortRef.current = null;
        setIsAutoProductionPlanLoading(false);
      });

  };

  // 上报生成状态给父组件，用于导航锁定
  useEffect(() => {
    const generating = isProcessing || isContinuing || isRewriting || isInferringVisualStyle;
    onGeneratingChange?.(generating);
  }, [isProcessing, isContinuing, isRewriting, isInferringVisualStyle]);

  // 组件卸载时重置生成状态
  useEffect(() => {
    return () => {
      analyzeAbortControllerRef.current?.abort();
      autoProductionPlanAbortRef.current?.abort();
      onGeneratingChange?.(false);
      onDraftPendingChange?.(false);
    };
  }, [onDraftPendingChange, onGeneratingChange]);

  useEffect(() => {
    setScriptLogCallback((message) => {
      if (/^(剧本分析|节拍规划|镜头扩写|导演质检|定向修订)[：:]/.test(message)) setProcessingMessage(message);
      setProcessingLogs(prev => {
        const next = [...prev, message];
        return next.slice(-8);
      });
    });

    return () => clearScriptLogCallback();
  }, []);

  useEffect(() => {
    if (isExternalGenerating || isProcessing || isContinuing || isRewriting) return;

    const draftDuration = getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration);
    const draftModel = getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model);
    const draftVisualStyle = getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle);
    const persistedDuration = parseDurationToSeconds(draftDuration) !== null
      ? draftDuration
      : parseDurationToSeconds(project.targetDuration || '') !== null
        ? project.targetDuration
        : DEFAULTS.duration;
    const persistedAspectRatio = ['16:9', '9:16', '1:1'].includes(localAspectRatio)
      ? localAspectRatio
      : resolveProjectAspectRatio(project);

    const draftUpdates: Partial<WorkspaceEpisode> = {
      rawScript: localScript,
      title: localTitle,
      scriptGenerationMode: localScriptGenerationMode,
      targetDuration: persistedDuration,
      language: localLanguage,
      shotGenerationModel: draftModel,
      visualStyle: draftVisualStyle,
      aspectRatio: persistedAspectRatio,
    };

    const unchanged =
      draftUpdates.rawScript === project.rawScript &&
      draftUpdates.title === project.title &&
      draftUpdates.scriptGenerationMode === project.scriptGenerationMode &&
      draftUpdates.targetDuration === project.targetDuration &&
      draftUpdates.language === project.language &&
      draftUpdates.shotGenerationModel === project.shotGenerationModel &&
      draftUpdates.visualStyle === project.visualStyle &&
      draftUpdates.aspectRatio === project.aspectRatio;

    if (unchanged) {
      onDraftPendingChange?.(false);
      return;
    }

    onDraftPendingChange?.(true);

    const timeoutId = window.setTimeout(() => {
      updateProject(draftUpdates);
      const seriesUpdates: Partial<SeriesProject> = {};
      if (seriesProject?.targetDuration !== persistedDuration) {
        seriesUpdates.targetDuration = persistedDuration;
      }
      if (seriesProject?.visualStyle !== draftVisualStyle) {
        seriesUpdates.visualStyle = draftVisualStyle;
      }
      if (Object.keys(seriesUpdates).length > 0) {
        updateSeriesProject?.(seriesUpdates);
      }
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [
    isExternalGenerating,
    isProcessing,
    isContinuing,
    isRewriting,
    localScript,
    localTitle,
    localScriptGenerationMode,
    localDuration,
    customDurationInput,
    localLanguage,
    localModel,
    customModelInput,
    localVisualStyle,
    customStyleInput,
    localAspectRatio,
    project.rawScript,
    project.title,
    project.scriptGenerationMode,
    project.targetDuration,
    project.language,
    project.shotGenerationModel,
    project.visualStyle,
    project.aspectRatio,
    project.contentBrief,
    project.scriptData,
    seriesProject?.targetDuration,
    seriesProject?.visualStyle,
    seriesProject?.contentBrief,
    updateProject,
    updateSeriesProject,
    onDraftPendingChange
  ]);

  const fileToDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const handleInferVisualStyleByImage = async (file: File) => {
    if (isExternalGenerating || isInferringVisualStyle || isProcessing || isContinuing || isRewriting) {
      return;
    }
    const finalModel = getFinalValue(localModel, customModelInput);

    if (!finalModel) {
      setError(t('storyPlanning:page.styleInference.modelRequired'));
      return;
    }
    if (!file.type.startsWith('image/')) {
      setError(t('storyPlanning:page.styleInference.invalidImage'));
      return;
    }

    setIsInferringVisualStyle(true);
    setError(null);

    try {
      const imageDataUrl = await fileToDataUrl(file);
      setCustomStylePreviewImage(imageDataUrl);
      const result = await inferVisualStyleFromImage(
        imageDataUrl,
        finalModel,
        localLanguage
      );

      const inferredPrompt = String(result.stylePrompt || result.styleLabel || '').trim();
      if (!inferredPrompt) {
        throw new Error('empty style prompt returned');
      }
      setLocalVisualStyle('custom');
      setCustomStyleInput(inferredPrompt);

      const confidenceText = typeof result.confidence === 'number'
        ? t('storyPlanning:page.styleInference.confidence', {
            value: (result.confidence * 100).toFixed(0),
          })
        : '';
      showAlert(t('storyPlanning:page.styleInference.success', { confidence: confidenceText }), {
        type: 'success'
      });
    } catch (err: any) {
      console.error(err);
      setError(`Style inference failed: ${err?.message || 'request failed'}`);
    } finally {
      setIsInferringVisualStyle(false);
    }
  };

  const openAccountSetup = (
    guideKind: AccountSetupGuideKind,
    preferredTab?: 'overview' | 'billing' | 'tokens'
  ) => {
    const tab = preferredTab || getAccountSetupTargetTab(guideKind);
    const path = `/account?tab=${tab}&intent=setup-generation`;
    if (onOpenAccount) onOpenAccount(path);
    else navigate(path);
  };

  const showAccountSetupGuide = (guideKind: AccountSetupGuideKind, message: string) => {
    const targetTab = getAccountSetupTargetTab(guideKind);
    const confirmText =
      targetTab === 'billing'
        ? t('storyPlanning:page.account.goTopUp')
        : targetTab === 'tokens'
          ? t('storyPlanning:page.account.goCreateToken')
          : t('storyPlanning:page.account.goAccountCenter');

    setAccountSetupGuide(guideKind);
    setError(null);
    showAlert(message, {
      title: guideKind === 'insufficient-quota'
        ? t('storyPlanning:page.account.insufficientQuotaTitle')
        : t('storyPlanning:page.account.setupRequiredTitle'),
      type: 'warning',
      showCancel: true,
      confirmText,
      cancelText: t('storyPlanning:page.account.later'),
      onConfirm: () => openAccountSetup(guideKind),
      onCancel: () => setAccountSetupGuide(null),
    });
  };

  const maybeHandleAccountSetupError = (errorOrMessage?: unknown): boolean => {
    const guideKind = getAccountSetupGuideKindForError(errorOrMessage);

    if (!guideKind) return false;

    if (guideKind === 'missing-api-key') {
      showAccountSetupGuide(
        'missing-api-key',
        t('storyPlanning:page.account.missingApiKeyGuide')
      );
      return true;
    }

    showAccountSetupGuide(
      'insufficient-quota',
      t('storyPlanning:page.account.insufficientQuotaGuide')
    );
    return true;
  };

  const ensureChatActionReady = (finalModel: string): boolean => {
    try {
      checkApiKey('chat', finalModel);
      setAccountSetupGuide(null);
      return true;
    } catch (err: any) {
      const keyErrorMessage = getAccountSetupErrorMessage(err);

      if (maybeHandleAccountSetupError(keyErrorMessage)) {
        return false;
      }

      setError(keyErrorMessage || t('storyPlanning:page.account.missingModelApiKey'));
      setAccountSetupGuide(null);
      return false;
    }
  };

  const handleAnalyze = async () => {
    if (isExternalGenerating || isInferringVisualStyle || isProcessing || isContinuing || isRewriting) return;
    const finalDuration = getFinalValue(localDuration, customDurationInput);
    const finalModel = getFinalValue(localModel, customModelInput);
    const finalVisualStyle = getFinalValue(localVisualStyle, customStyleInput);
    const finalGenerationMode = localScriptGenerationMode;

    const validation = validateConfig({
      script: localScript,
      duration: finalDuration,
      model: finalModel,
      visualStyle: finalVisualStyle
    });

    if (!validation.valid) {
      setError(validation.error);
      setAccountSetupGuide(null);
      if (localScript.length > SCRIPT_HARD_LIMIT && validation.error) {
        showAlert(validation.error, { type: 'warning' });
      }
      return;
    }

    if (!ensureChatActionReady(finalModel)) {
      return;
    }

    const generationBrief = buildCurrentContentBrief();
    const contentAdvice = runStoryPreflight(localScript, generationBrief);
    updateProject({ contentBrief: generationBrief });
    updateSeriesProject?.({
      contentBrief: generationBrief,
      targetDuration: finalDuration,
      visualStyle: finalVisualStyle,
      aspectRatio: localAspectRatio,
    });

    const previousScriptData = project.scriptData || null;
    const previousShots = Array.isArray(project.shots) ? project.shots : [];

    const structureKey = buildStepKey('structure', {
      script: localScript,
      generationMode: finalGenerationMode,
      language: localLanguage,
      contentBrief: getBriefConfigPayload(generationBrief),
      worldviewSeed,
    });
    const visualsKey = buildStepKey('visuals', {
      structureKey,
      generationMode: finalGenerationMode,
      language: localLanguage,
      model: finalModel,
      visualStyle: finalVisualStyle,
      worldviewSeed,
    });
    const shotsKey = buildStepKey('shots', {
      pipelineVersion: finalGenerationMode === 'novel-to-storyboard' ? 'director-v2' : 'legacy-v1',
      storyboardTemplates: promptTemplates.storyboard,
      visualsKey,
      model: finalModel,
      targetDuration: finalDuration,
      enableQualityCheck,
      contentBrief: getBriefConfigPayload(generationBrief),
      worldviewSeed,
    });

    const analyzeConfigKey = buildAnalyzeConfigKey({
      script: localScript,
      generationMode: finalGenerationMode,
      language: localLanguage,
      targetDuration: finalDuration,
      model: finalModel,
      visualStyle: finalVisualStyle,
      enableQualityCheck,
      contentBrief: getBriefConfigPayload(generationBrief),
      worldviewSeed,
    });
    const savedCheckpoint = project.scriptGenerationCheckpoint;
    const resumeCheckpoint =
      savedCheckpoint && savedCheckpoint.configKey === analyzeConfigKey
        ? savedCheckpoint
        : null;

    let nextStep: AnalyzeRunStep = 'structure';
    let workingScriptData: ScriptData | null = resumeCheckpoint?.scriptData || previousScriptData || null;
    let shouldGenerateOnlyMissingVisuals = false;
    let reuseUnchangedScenes = !!previousScriptData && previousShots.length > 0;

    if (resumeCheckpoint?.scriptData) {
      nextStep = resumeCheckpoint.step;
      shouldGenerateOnlyMissingVisuals = resumeCheckpoint.step === 'visuals';
    } else {
      const meta = previousScriptData?.generationMeta;
      if (!previousScriptData || !meta?.structureKey) {
        nextStep = 'structure';
      } else if (meta.structureKey !== structureKey) {
        nextStep = 'structure';
      } else if (meta.visualsKey !== visualsKey) {
        nextStep = 'visuals';
      } else if (meta.shotsKey !== shotsKey || previousShots.length === 0) {
        nextStep = 'shots';
      } else {
        nextStep = 'done';
      }

      const visualsInputStable =
        !!previousScriptData &&
        previousScriptData.language === localLanguage &&
        previousScriptData.visualStyle === finalVisualStyle &&
        previousScriptData.shotGenerationModel === finalModel &&
        previousScriptData.generationMeta?.structureKey === structureKey;
      shouldGenerateOnlyMissingVisuals = nextStep === 'structure' && visualsInputStable;
    }

    // A resumed checkpoint may contain a serialized copy from an earlier
    // attempt. Refresh the formal Brief and its approval evidence before any
    // downstream stage consumes it, so visual/shot generation cannot run with
    // stale Agent memory after a harmless resume.
    if (workingScriptData) {
      workingScriptData = {
        ...workingScriptData,
        contentBrief: generationBrief,
        preflightReport: contentAdvice,
      };
    }

    if (nextStep === 'done') {
      // Keep the episode-level and ScriptData-level Brief copies synchronized
      // even when all generation stages are reused. Otherwise normalization
      // would treat a metadata refresh as a mismatch and discard the valid
      // preflight report on the next load.
      if (workingScriptData) {
        updateProject({
          contentBrief: generationBrief,
          scriptData: {
            ...workingScriptData,
            contentBrief: generationBrief,
            preflightReport: contentAdvice,
          },
        });
      }
      setError(null);
      setAccountSetupGuide(null);
      setProcessingLogs([]);
      logScriptProgress(t('storyPlanning:page.analyze.reusedLog'));
      showAlert(t('storyPlanning:page.analyze.reusedAlert'), { type: 'success' });
      setActiveTab('script');
      return;
    }

    if (!workingScriptData && nextStep !== 'structure') {
      nextStep = 'structure';
      shouldGenerateOnlyMissingVisuals = false;
    }

    if (nextStep === 'structure') {
      const warning = buildHighRiskOperationWarning(t('storyPlanning:page.analyze.reparseScript'), project);
      if (warning) {
        const confirmed = await confirmHighRiskOperation(
          t('storyPlanning:page.analyze.reparseScript'),
          warning,
          t('storyPlanning:page.analyze.continueParse')
        );
        if (!confirmed) return;
      }
    } else if (nextStep === 'shots') {
      const warning = buildHighRiskOperationWarning(t('storyPlanning:page.analyze.regenerateShots'), project);
      if (warning) {
        const confirmed = await confirmHighRiskOperation(
          t('storyPlanning:page.analyze.regenerateShots'),
          warning,
          t('storyPlanning:page.analyze.continueGenerate')
        );
        if (!confirmed) return;
      }
    }

    analyzeAbortControllerRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortControllerRef.current = controller;

    console.log('📌 用户选择的模型:', localModel);
    console.log('📌 最终使用的模型:', finalModel);
    console.log('🎨 视觉风格:', finalVisualStyle);
    logScriptProgress(t('storyPlanning:page.analyze.selectedModelLog', { model: localModel }));
    logScriptProgress(t('storyPlanning:page.analyze.finalModelLog', { model: finalModel }));
    logScriptProgress(t('storyPlanning:page.analyze.visualStyleLog', { style: finalVisualStyle }));
    if (resumeCheckpoint) {
      logScriptProgress(t('storyPlanning:page.analyze.resumeCheckpointLog', { step: resumeCheckpoint.step }));
    }

    setIsProcessing(true);
    setProcessingMessage(t('storyPlanning:page.analyze.preparing'));
    setProcessingLogs([]);
    setError(null);
    setAccountSetupGuide(null);

    try {
      updateProject({
        title: localTitle,
        rawScript: localScript,
        scriptGenerationMode: finalGenerationMode,
        targetDuration: finalDuration,
        language: localLanguage,
        visualStyle: finalVisualStyle,
        shotGenerationModel: finalModel,
        isParsingScript: true,
        scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
      });

      if (nextStep === 'structure' || !workingScriptData) {
        setProcessingMessage(t('storyPlanning:page.analyze.parsingStructure'));
        logScriptProgress(t('storyPlanning:page.analyze.parsingStructureLog'));
        const structured = await parseScriptStructure(
          localScript,
          localLanguage,
          finalModel,
          {
            abortSignal: controller.signal,
            generationMode: finalGenerationMode,
            worldview: seriesProject?.worldview,
            contentBrief: generationBrief,
            preflightReport: contentAdvice,
          }
        );
        const hydrated = hydrateScriptDataMeta(structured, {
          targetDuration: finalDuration,
          generationMode: finalGenerationMode,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        });
        const canReuseVisualData =
          !!previousScriptData &&
          previousScriptData.language === localLanguage &&
          previousScriptData.visualStyle === finalVisualStyle &&
          previousScriptData.shotGenerationModel === finalModel &&
          previousScriptData.generationMeta?.structureKey === structureKey;
        workingScriptData = reuseVisualDataFromPrevious(hydrated, previousScriptData, canReuseVisualData);
        workingScriptData = attachGenerationMeta(workingScriptData, { structureKey });
        shouldGenerateOnlyMissingVisuals = canReuseVisualData;
        nextStep = 'visuals';
        updateProject(withDestructiveApproval({
          scriptData: workingScriptData,
          isParsingScript: true,
          scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
        }, 'storyplanning-structure-refresh'));
      }

      if (workingScriptData) {
        const durationOverflowWarning = getDurationOverflowWarning(workingScriptData, finalDuration);
        if (durationOverflowWarning) {
          setProcessingMessage(t('storyPlanning:page.analyze.checkingDuration'));
          logScriptProgress(
            t('storyPlanning:page.analyze.durationRiskLog', {
              targetDurationLabel: durationOverflowWarning.targetDurationLabel,
              planningBasisLabel: durationOverflowWarning.planningBasisLabel,
              minimumDuration: formatSecondsLabel(durationOverflowWarning.minimumDurationSeconds),
            })
          );
          const shouldContinue = await confirmDurationOverflow(durationOverflowWarning);
          if (!shouldContinue) {
            logScriptProgress(t('storyPlanning:page.analyze.cancelledForDurationLog'));
            setError(t('storyPlanning:page.analyze.cancelledForDurationError'));
            updateProject({
              isParsingScript: false,
              scriptGenerationCheckpoint: null
            });
            return;
          }
          logScriptProgress(t('storyPlanning:page.analyze.confirmedContinueLog'));
        }
      }

      if (nextStep === 'visuals') {
        const visualPassMode = shouldGenerateOnlyMissingVisuals
          ? t('storyPlanning:page.analyze.incrementalVisuals')
          : t('storyPlanning:page.analyze.fullVisuals');
        setProcessingMessage(t('storyPlanning:page.analyze.generatingVisualPrompts', { mode: visualPassMode }));
        logScriptProgress(t('storyPlanning:page.analyze.generatingVisualPromptsLog', { mode: visualPassMode }));
        if (!shouldGenerateOnlyMissingVisuals) {
          reuseUnchangedScenes = false;
        }
        const enriched = await enrichScriptDataVisuals(
          workingScriptData!,
          finalModel,
          finalVisualStyle,
          localLanguage,
          {
            abortSignal: controller.signal,
            onlyMissing: shouldGenerateOnlyMissingVisuals,
            worldview: seriesProject?.worldview,
          }
        );
        const hydrated = hydrateScriptDataMeta(enriched, {
          targetDuration: finalDuration,
          generationMode: finalGenerationMode,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        });
        workingScriptData = attachGenerationMeta(hydrated, { structureKey, visualsKey });
        nextStep = 'shots';
        updateProject(withDestructiveApproval({
          scriptData: workingScriptData,
          isParsingScript: true,
          scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
        }, 'storyplanning-visual-refresh'));
      } else {
        workingScriptData = attachGenerationMeta(workingScriptData!, { structureKey, visualsKey });
      }

      setProcessingMessage(t('storyPlanning:page.analyze.generatingShots'));
      logScriptProgress(
        reuseUnchangedScenes
          ? t('storyPlanning:page.analyze.generatingShotsReuseLog')
          : t('storyPlanning:page.analyze.generatingShotsLog')
      );
      logScriptProgress(
        enableQualityCheck
          ? t('storyPlanning:page.analyze.qualityEnabledLog')
          : t('storyPlanning:page.analyze.qualityDisabledLog')
      );
      const shots = await generateShotList(workingScriptData!, finalModel, {
        abortSignal: controller.signal,
        generationMode: finalGenerationMode,
        rawScript: localScript,
        previousScriptData,
        previousShots,
        reuseUnchangedScenes,
        enableQualityCheck,
        promptTemplates,
        worldview: seriesProject?.worldview,
      });
      workingScriptData = attachGenerationMeta(
        hydrateScriptDataMeta(workingScriptData!, {
          targetDuration: finalDuration,
          generationMode: finalGenerationMode,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        }),
        { structureKey, visualsKey, shotsKey }
      );

      if (project.projectId) {
        try {
          const seriesProject = await loadSeriesProject(project.projectId);
          if (seriesProject) {
            const matches = findAssetMatches(workingScriptData!, seriesProject);
            if (matches.hasAnyMatch) {
              setPendingParseResult({
                scriptData: workingScriptData!,
                shots,
                matches,
                title: workingScriptData!.title
              });
              notifyScriptCompletion(
                t('storyPlanning:page.analyze.pendingAssetMatchTitle'),
                t('storyPlanning:page.analyze.pendingAssetMatchBody', { count: shots.length }),
                'shots-pending-asset-match'
              );
              setIsProcessing(false);
              setProcessingMessage('');
              return;
            }
          }
        } catch (e) {
          console.warn('Asset match check failed, proceeding without match:', e);
        }
      }

      const rebuiltRefs = rebuildAssetRefsFromScriptData(workingScriptData!);
      updateProject(withDestructiveApproval({
        scriptData: workingScriptData!,
        shots,
        characterRefs: rebuiltRefs.characterRefs,
        sceneRefs: rebuiltRefs.sceneRefs,
        propRefs: rebuiltRefs.propRefs,
        isParsingScript: false,
        title: workingScriptData!.title,
        scriptGenerationCheckpoint: null
      }, 'storyplanning-shot-regeneration'));

      setActiveTab('script');
      notifyScriptCompletion(
        t('storyPlanning:page.analyze.completedTitle'),
        t('storyPlanning:page.analyze.completedBody', { count: shots.length }),
        'shots-completed'
      );
    } catch (err: any) {
      console.error(err);
      if (isAbortError(err, controller.signal)) {
        setError(t('storyPlanning:page.analyze.cancelledError'));
        setAccountSetupGuide(null);
        logScriptProgress(t('storyPlanning:page.analyze.cancelledLog'));
      } else {
        const message = String(err?.message || '');
        if (!maybeHandleAccountSetupError(message)) {
          setError(`${t('storyPlanning:page.analyze.genericErrorPrefix')} ${err.message || t('storyPlanning:page.analyze.defaultAiConnectionFailure')}`);
          setAccountSetupGuide(null);
        }
      }
      updateProject({ isParsingScript: false });
    } finally {
      if (analyzeAbortControllerRef.current === controller) {
        analyzeAbortControllerRef.current = null;
      }
      setIsProcessing(false);
      setProcessingMessage('');
    }
  };

  const handleCancelAnalyze = () => {
    if (!isProcessing) return;
    analyzeAbortControllerRef.current?.abort();
    setProcessingMessage(t('storyPlanning:page.analyze.cancelling'));
    logScriptProgress(t('storyPlanning:page.analyze.cancellingLog'));
  };

  const handleAssetMatchConfirm = (finalMatches: AssetMatchResult) => {
    if (!pendingParseResult) return;
    const { scriptData, shots } = pendingParseResult;
    const result = applyAssetMatches(scriptData, shots, finalMatches);

    updateProject(withDestructiveApproval({
      scriptData: result.scriptData,
      shots: result.shots,
      characterRefs: result.characterRefs,
      sceneRefs: result.sceneRefs,
      propRefs: result.propRefs,
      isParsingScript: false,
      title: result.scriptData.title,
      scriptGenerationCheckpoint: null,
    }, 'storyplanning-asset-match'));

    setPendingParseResult(null);
    setActiveTab('script');
  };

  const handleAssetMatchCancel = () => {
    if (!pendingParseResult) return;
    const { scriptData, shots, title } = pendingParseResult;
    const rebuiltRefs = rebuildAssetRefsFromScriptData(scriptData);

    updateProject(withDestructiveApproval({
      scriptData,
      shots,
      characterRefs: rebuiltRefs.characterRefs,
      sceneRefs: rebuiltRefs.sceneRefs,
      propRefs: rebuiltRefs.propRefs,
      isParsingScript: false,
      title,
      scriptGenerationCheckpoint: null,
    }, 'storyplanning-asset-match-cancel'));

    setPendingParseResult(null);
    setActiveTab('script');
  };

  const handleContinueScript = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const finalDuration = getFinalValue(localDuration, customDurationInput);
    const baseScript = localScript;
    const separator = baseScript.trim() ? '\n\n' : '';
    const continueBudget = SCRIPT_HARD_LIMIT - baseScript.length - separator.length;
    
    if (!baseScript.trim()) {
      setError(t('storyPlanning:page.scriptActions.needBaseScript'));
      setAccountSetupGuide(null);
      return;
    }
    if (!finalModel) {
      setError(t('storyPlanning:page.scriptActions.selectModel'));
      setAccountSetupGuide(null);
      return;
    }
    if (continueBudget <= 0) {
      const message = t('storyPlanning:page.scriptActions.continueHardLimit', { limit: SCRIPT_HARD_LIMIT });
      setError(message);
      setAccountSetupGuide(null);
      showAlert(message, { type: 'warning' });
      return;
    }
    if (!ensureChatActionReady(finalModel)) {
      return;
    }

    setIsContinuing(true);
    setProcessingMessage(t('storyPlanning:page.scriptActions.continueInProgress'));
    setProcessingLogs([]);
    setError(null);
    setAccountSetupGuide(null);
    let streamed = '';
    let wasTruncated = false;
    try {
      const continuedContent = await continueScriptStream(
        baseScript,
        localLanguage,
        finalModel,
        (delta) => {
          const remaining = continueBudget - streamed.length;
          if (remaining <= 0) {
            wasTruncated = true;
            return;
          }
          const safeDelta = delta.slice(0, remaining);
          if (!safeDelta) {
            wasTruncated = true;
            return;
          }
          streamed += safeDelta;
          const newScript = `${baseScript}${separator}${streamed}`;
          commitLocalScript(newScript);
        },
        {
          maxAppendChars: continueBudget,
          maxTotalChars: SCRIPT_HARD_LIMIT,
          targetDuration: finalDuration,
          worldview: seriesProject?.worldview,
          contentBrief: buildCurrentContentBrief(),
        }
      );
      if (continuedContent) {
        const safeContent = continuedContent.slice(0, continueBudget);
        if (safeContent.length < continuedContent.length) {
          wasTruncated = true;
        }
        const newScript = `${baseScript}${separator}${safeContent}`;
        commitLocalScript(newScript);
      }
      if (wasTruncated) {
        showAlert(t('storyPlanning:page.scriptActions.continueTruncated', { limit: SCRIPT_HARD_LIMIT }), { type: 'warning' });
      }
    } catch (err: any) {
      console.error(err);
      if (maybeHandleAccountSetupError(err?.message)) {
        return;
      }
      setError(`${t('storyPlanning:page.scriptActions.continueFailedPrefix')}: ${err.message || t('storyPlanning:page.scriptActions.connectionFailed')}`);
      setAccountSetupGuide(null);
      try {
        const continuedContent = await continueScript(
          baseScript,
          localLanguage,
          finalModel,
          {
            maxAppendChars: continueBudget,
            maxTotalChars: SCRIPT_HARD_LIMIT,
            targetDuration: finalDuration,
            worldview: seriesProject?.worldview,
            contentBrief: buildCurrentContentBrief(),
          }
        );
        const safeContent = continuedContent.slice(0, continueBudget);
        if (safeContent.length < continuedContent.length) {
          showAlert(t('storyPlanning:page.scriptActions.continueTruncated', { limit: SCRIPT_HARD_LIMIT }), { type: 'warning' });
        }
        const newScript = `${baseScript}${separator}${safeContent}`;
        commitLocalScript(newScript);
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
        if (maybeHandleAccountSetupError(fallbackErr?.message)) {
          return;
        }
      }
    } finally {
      setIsContinuing(false);
      setProcessingMessage('');
    }
  };

  const handleRewriteScript = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const finalDuration = getFinalValue(localDuration, customDurationInput);
    const baseScript = localScript;
    
    if (!baseScript.trim()) {
      setError(t('storyPlanning:page.scriptActions.needScript'));
      setAccountSetupGuide(null);
      return;
    }
    if (!finalModel) {
      setError(t('storyPlanning:page.scriptActions.selectModel'));
      setAccountSetupGuide(null);
      return;
    }
    if (!ensureChatActionReady(finalModel)) {
      return;
    }

    setIsRewriting(true);
    setProcessingMessage(t('storyPlanning:page.scriptActions.rewriteInProgress'));
    setProcessingLogs([]);
    setError(null);
    setAccountSetupGuide(null);
    let streamed = '';
    let wasTruncated = false;
    try {
      const rewrittenContent = await rewriteScriptStream(
        baseScript,
        localLanguage,
        finalModel,
        (delta) => {
          streamed += delta;
          const safeStreamed = streamed.slice(0, SCRIPT_HARD_LIMIT);
          if (safeStreamed.length < streamed.length) {
            wasTruncated = true;
          }
          commitLocalScript(safeStreamed);
        },
        {
          maxOutputChars: SCRIPT_HARD_LIMIT,
          targetDuration: finalDuration,
          worldview: seriesProject?.worldview,
          contentBrief: buildCurrentContentBrief(),
        }
      );
      const finalContent = (rewrittenContent || streamed).trim().slice(0, SCRIPT_HARD_LIMIT);
      if (!finalContent) {
        throw new Error(t('storyPlanning:page.scriptActions.noRewriteContent'));
      }
      if (finalContent !== baseScript) {
        setLastRewriteSnapshot(baseScript);
      }
      commitLocalScript(finalContent);
      if (wasTruncated || rewrittenContent.length > SCRIPT_HARD_LIMIT) {
        showAlert(t('storyPlanning:page.scriptActions.rewriteTruncated', { limit: SCRIPT_HARD_LIMIT }), { type: 'warning' });
      }
    } catch (streamErr: any) {
      console.error(streamErr);
      if (maybeHandleAccountSetupError(streamErr?.message)) {
        return;
      }
      try {
        const rewrittenContent = await rewriteScript(
          baseScript,
          localLanguage,
          finalModel,
          {
            maxOutputChars: SCRIPT_HARD_LIMIT,
            targetDuration: finalDuration,
            worldview: seriesProject?.worldview,
            contentBrief: buildCurrentContentBrief(),
          }
        );
        const safeRewrittenContent = rewrittenContent.trim().slice(0, SCRIPT_HARD_LIMIT);
        if (!safeRewrittenContent.trim()) {
          throw new Error(t('storyPlanning:page.scriptActions.noRewriteContent'));
        }
        if (safeRewrittenContent !== baseScript) {
          setLastRewriteSnapshot(baseScript);
        }
        if (safeRewrittenContent.length < rewrittenContent.length) {
          showAlert(t('storyPlanning:page.scriptActions.rewriteTruncated', { limit: SCRIPT_HARD_LIMIT }), { type: 'warning' });
        }
        commitLocalScript(safeRewrittenContent);
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
        if (maybeHandleAccountSetupError(fallbackErr?.message || streamErr?.message)) {
          return;
        }
        commitLocalScript(baseScript);
        setError(
          `${t('storyPlanning:page.scriptActions.rewriteFailedRestorePrefix')}: ${
            fallbackErr.message || streamErr?.message || t('storyPlanning:page.scriptActions.connectionFailed')
          }`
        );
        setAccountSetupGuide(null);
      }
    } finally {
      setIsRewriting(false);
      setProcessingMessage('');
    }
  };

  const handleSelectionChange = (start: number, end: number) => {
    if (end <= start) {
      setSelectionRange(null);
      return;
    }
    setSelectionRange({ start, end });
  };

  const selectedText = selectionRange
    ? localScript.slice(selectionRange.start, selectionRange.end)
    : '';

  const handleRewriteSelection = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const finalDuration = getFinalValue(localDuration, customDurationInput);
    const currentSelection = selectionRange;
    const trimmedInstruction = rewriteInstruction.trim();

    if (!localScript.trim()) {
      setError(t('storyPlanning:page.scriptActions.needScript'));
      setAccountSetupGuide(null);
      return;
    }
    if (!currentSelection || currentSelection.end <= currentSelection.start) {
      setError(t('storyPlanning:page.scriptActions.selectParagraph'));
      setAccountSetupGuide(null);
      return;
    }
    if (!trimmedInstruction) {
      setError(t('storyPlanning:page.scriptActions.inputInstruction'));
      setAccountSetupGuide(null);
      return;
    }
    if (!finalModel) {
      setError(t('storyPlanning:page.scriptActions.selectModel'));
      setAccountSetupGuide(null);
      return;
    }
    if (!ensureChatActionReady(finalModel)) {
      return;
    }

    const baseScript = localScript;
    const selectedSegment = baseScript.slice(currentSelection.start, currentSelection.end);

    if (!selectedSegment.trim()) {
      setError(t('storyPlanning:page.scriptActions.emptySelection'));
      setAccountSetupGuide(null);
      return;
    }

    const prefix = baseScript.slice(0, currentSelection.start);
    const suffix = baseScript.slice(currentSelection.end);

    setIsRewriting(true);
    setProcessingMessage(t('storyPlanning:page.scriptActions.selectionRewriteInProgress'));
    setProcessingLogs([]);
    setError(null);
    setAccountSetupGuide(null);

    let streamed = '';

    try {
      const rewrittenSegment = await rewriteScriptSegmentStream(
        baseScript,
        selectedSegment,
        trimmedInstruction,
        localLanguage,
        finalModel,
        (delta) => {
          streamed += delta;
          const nextScript = prefix + streamed + suffix;
          commitLocalScript(nextScript);
        },
        {
          targetDuration: finalDuration,
          worldview: seriesProject?.worldview,
          contentBrief: buildCurrentContentBrief(),
        }
      );

      const finalSegment = rewrittenSegment || streamed;
      const nextScript = prefix + finalSegment + suffix;
      if (nextScript !== baseScript) {
        setLastRewriteSnapshot(baseScript);
      }
      commitLocalScript(nextScript);
      setSelectionRange({
        start: currentSelection.start,
        end: currentSelection.start + finalSegment.length,
      });
    } catch (err: any) {
      console.error(err);
      if (maybeHandleAccountSetupError(err?.message)) {
        return;
      }
      setError(`${t('storyPlanning:page.scriptActions.selectionRewriteFailedPrefix')}: ${err.message || t('storyPlanning:page.scriptActions.connectionFailed')}`);
      setAccountSetupGuide(null);
      try {
        const rewrittenSegment = await rewriteScriptSegment(
          baseScript,
          selectedSegment,
          trimmedInstruction,
          localLanguage,
          finalModel,
          {
            targetDuration: finalDuration,
            worldview: seriesProject?.worldview,
            contentBrief: buildCurrentContentBrief(),
          }
        );
        const nextScript = prefix + rewrittenSegment + suffix;
        if (nextScript !== baseScript) {
          setLastRewriteSnapshot(baseScript);
        }
        commitLocalScript(nextScript);
        setSelectionRange({
          start: currentSelection.start,
          end: currentSelection.start + rewrittenSegment.length,
        });
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
        if (maybeHandleAccountSetupError(fallbackErr?.message || err?.message)) {
          return;
        }
      }
    } finally {
      setIsRewriting(false);
      setProcessingMessage('');
    }
  };

  const handleUndoRewrite = () => {
    if (!lastRewriteSnapshot) return;

    commitLocalScript(lastRewriteSnapshot);
    setSelectionRange(null);
    setLastRewriteSnapshot(null);
    showAlert(t('storyPlanning:page.scriptActions.undoSuccess'), { type: 'success' });
  };

  const draftBrief = buildCurrentContentBrief();
  const draftAnalyzeConfigKey = buildAnalyzeConfigKey({
    script: localScript,
    generationMode: localScriptGenerationMode,
    language: localLanguage,
    targetDuration: getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration),
    model: getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model),
    visualStyle: getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle),
    enableQualityCheck,
    contentBrief: draftBrief,
    worldviewSeed,
  });
  const analyzeCheckpoint = project.scriptGenerationCheckpoint;
  const hasResumeCheckpoint =
    !!analyzeCheckpoint &&
    analyzeCheckpoint.configKey === draftAnalyzeConfigKey &&
    !!analyzeCheckpoint.scriptData;
  const analyzeButtonLabel =
    hasResumeCheckpoint && analyzeCheckpoint?.step !== 'structure'
      ? t('storyPlanning:page.analyze.continueButton')
      : t('storyPlanning:page.analyze.generateButton');

  const showProcessingToast = isProcessing || isContinuing || isRewriting;
  const isEditorLocked = showProcessingToast || isInferringVisualStyle || isExternalGenerating;
  const toastMessage = processingMessage || (isProcessing
    ? t('storyPlanning:page.analyze.toastGeneratingScript')
    : isContinuing
      ? t('storyPlanning:page.scriptActions.continueInProgress')
      : isRewriting
        ? t('storyPlanning:page.scriptActions.rewriteInProgress')
        : '');

  // Character editing handlers
  const handleEditCharacter = (charId: string, prompt: string) => {
    setEditingCharacterId(charId);
    setEditingCharacterPrompt(prompt);
  };

  const handleSaveCharacter = (charId: string, prompt: string) => {
    if (!project.scriptData) return;
    
    const updatedCharacters = project.scriptData.characters.map(c => 
      c.id === charId ? { ...c, visualPrompt: prompt } : c
    );
    
    updateProject({
      scriptData: {
        ...project.scriptData,
        characters: updatedCharacters
      }
    });
    
    setEditingCharacterId(null);
    setEditingCharacterPrompt('');
  };

  const handleCancelCharacterEdit = () => {
    setEditingCharacterId(null);
    setEditingCharacterPrompt('');
  };

  // Shot prompt editing handlers
  const handleEditShotPrompt = (shotId: string, prompt: string) => {
    setEditingShotId(shotId);
    setEditingShotPrompt(prompt);
  };

  const handleSaveShotPrompt = () => {
    if (!editingShotId) return;
    
    const updatedShots = project.shots.map(shot => {
      if (shot.id === editingShotId && shot.keyframes.length > 0) {
        return {
          ...shot,
          keyframes: shot.keyframes.map((kf, idx) => 
            idx === 0 ? { ...kf, visualPrompt: editingShotPrompt } : kf
          )
        };
      }
      return shot;
    });
    
    updateProject({ shots: updatedShots });
    setEditingShotId(null);
    setEditingShotPrompt('');
  };

  const handleCancelShotPrompt = () => {
    setEditingShotId(null);
    setEditingShotPrompt('');
  };

  // Shot characters editing handlers
  const handleEditShotCharacters = (shotId: string) => {
    setEditingShotCharactersId(shotId);
  };

  const handleAddCharacterToShot = (shotId: string, characterId: string) => {
    const updatedShots = project.shots.map(shot => {
      if (shot.id === shotId && !shot.characters.includes(characterId)) {
        return { ...shot, characters: [...shot.characters, characterId] };
      }
      return shot;
    });
    updateProject({ shots: updatedShots });
  };

  const handleRemoveCharacterFromShot = (shotId: string, characterId: string) => {
    const updatedShots = project.shots.map(shot => {
      if (shot.id === shotId) {
        return { ...shot, characters: shot.characters.filter(cid => cid !== characterId) };
      }
      return shot;
    });
    updateProject({ shots: updatedShots });
  };

  const handleCloseShotCharactersEdit = () => {
    setEditingShotCharactersId(null);
  };

  // Shot action editing handlers
  const handleEditShotAction = (shotId: string, action: string, dialogue: string) => {
    setEditingShotActionId(shotId);
    setEditingShotActionText(action);
    setEditingShotDialogueText(dialogue);
  };

  const handleSaveShotAction = () => {
    if (!editingShotActionId) return;
    
    const updatedShots = project.shots.map(shot => {
      if (shot.id === editingShotActionId) {
        return invalidateAutoVideoPrompt({
          ...shot,
          actionSummary: editingShotActionText,
          dialogue: editingShotDialogueText.trim() || undefined
        });
      }
      return shot;
    });
    
    updateProject({ shots: updatedShots });
    setEditingShotActionId(null);
    setEditingShotActionText('');
    setEditingShotDialogueText('');
  };

  const handleCancelShotAction = () => {
    setEditingShotActionId(null);
    setEditingShotActionText('');
    setEditingShotDialogueText('');
  };

  const getNextShotId = (shots: Shot[]) => {
    return getNextMainShotId(shots.map((shot) => shot.id));
  };

  const handleAddSubShot = (anchorShotId: string) => {
    const anchorShot = project.shots.find(s => s.id === anchorShotId);
    if (!anchorShot) return;

    const newId = getNextSubShotId(anchorShotId, project.shots.map((shot) => shot.id));
    if (!newId) return;

    const groupPrefix = getShotGroupPrefix(anchorShotId);
    const baseShot = project.shots.find((shot) => shot.id === groupPrefix) || anchorShot;
    const newShot: Shot = {
      id: newId,
      sceneId: baseShot.sceneId,
      actionSummary: t('storyPlanning:page.shotDefaults.actionSummary'),
      cameraMovement: baseShot.cameraMovement || t('storyPlanning:page.shotDefaults.cameraMovement'),
      shotSize: baseShot.shotSize || t('storyPlanning:page.shotDefaults.shotSize'),
      characters: [...(baseShot.characters || [])],
      characterVariations: baseShot.characterVariations ? { ...baseShot.characterVariations } : undefined,
      props: baseShot.props ? [...baseShot.props] : undefined,
      videoModel: baseShot.videoModel,
      keyframes: [
        {
          id: `kf-${newId}-start`,
          type: 'start',
          visualPrompt: '',
          status: 'pending'
        }
      ]
    };

    const lastIndexInGroup = project.shots.reduce((idx, shot, i) => {
      const isGroup = shotBelongsToGroup(shot.id, groupPrefix);
      return isGroup ? i : idx;
    }, -1);

    const insertAt = lastIndexInGroup >= 0 ? lastIndexInGroup + 1 : project.shots.length;
    const nextShots = [
      ...project.shots.slice(0, insertAt),
      newShot,
      ...project.shots.slice(insertAt)
    ];

    updateProject({ shots: nextShots });
    setEditingShotActionId(newId);
    setEditingShotActionText(newShot.actionSummary);
    setEditingShotDialogueText('');
  };

  const handleAddShot = (sceneId: string) => {
    if (!project.scriptData) return;

    const sceneShots = filterBySceneIdCompat(project.shots, sceneId);
    if (sceneShots.length > 0) {
      handleAddSubShot(sceneShots[sceneShots.length - 1].id);
      return;
    }

    const newId = getNextShotId(project.shots);
    const newShot: Shot = {
      id: newId,
      sceneId,
      actionSummary: t('storyPlanning:page.shotDefaults.actionSummary'),
      cameraMovement: t('storyPlanning:page.shotDefaults.cameraMovement'),
      shotSize: t('storyPlanning:page.shotDefaults.shotSize'),
      characters: [],
      keyframes: [
        {
          id: `kf-${newId}-start`,
          type: 'start',
          visualPrompt: '',
          status: 'pending'
        }
      ]
    };

    const sceneIndex = project.scriptData.scenes.findIndex(s => s.id === sceneId);
    const lastIndexInScene = project.shots.reduce((idx, shot, i) => (
      sceneIdsMatch(shot.sceneId, sceneId) ? i : idx
    ), -1);

    let insertAt = project.shots.length;
    if (lastIndexInScene >= 0) {
      insertAt = lastIndexInScene + 1;
    } else if (sceneIndex >= 0) {
      for (let i = sceneIndex + 1; i < project.scriptData.scenes.length; i += 1) {
        const nextSceneId = project.scriptData.scenes[i].id;
        const nextIndex = project.shots.findIndex(s => sceneIdsMatch(s.sceneId, nextSceneId));
        if (nextIndex >= 0) {
          insertAt = nextIndex;
          break;
        }
      }
    }

    const nextShots = [
      ...project.shots.slice(0, insertAt),
      newShot,
      ...project.shots.slice(insertAt)
    ];

    updateProject({ shots: nextShots });
    setEditingShotActionId(newId);
    setEditingShotActionText(newShot.actionSummary);
    setEditingShotDialogueText('');
  };

  const getShotDisplayName = (shot: Shot, fallbackIndex: number) => {
    return getShotDisplayLabel(shot.id, fallbackIndex);
  };

  const handleDeleteShot = (shotId: string) => {
    const shotIndex = project.shots.findIndex(s => s.id === shotId);
    const shot = shotIndex >= 0 ? project.shots[shotIndex] : null;
    if (!shot) return;

    const displayName = getShotDisplayName(shot, shotIndex);
    showAlert(t('storyPlanning:page.shotDefaults.deleteConfirm', { name: displayName }), {
      type: 'warning',
      showCancel: true,
      onConfirm: () => {
        updateProject(withDestructiveApproval({
          shots: project.shots.filter(s => s.id !== shotId)
        }, 'storyplanning-delete-shot'));
        if (editingShotId === shotId) {
          setEditingShotId(null);
          setEditingShotPrompt('');
        }
        if (editingShotCharactersId === shotId) {
          setEditingShotCharactersId(null);
        }
        if (editingShotActionId === shotId) {
          setEditingShotActionId(null);
          setEditingShotActionText('');
          setEditingShotDialogueText('');
        }
        showAlert(t('storyPlanning:page.shotDefaults.deleteSuccess', { name: displayName }), { type: 'success' });
      }
    });
  };

  const handleConfirmAutoProduction = async (planToRun: AutoProductionPlan, approval: ProductionApproval) => {
    if (!planToRun || !onStartAutoProduction || isAutoProductionRunning) return;
    autoProductionPlanAbortRef.current?.abort();
    autoProductionPlanAbortRef.current = null;
    setIsAutoProductionPlanLoading(false);
    setShowAutoProductionModal(false);
    await onStartAutoProduction(planToRun, approval);
  };

  const handleCloseAutoProductionModal = () => {
    autoProductionPlanAbortRef.current?.abort();
    autoProductionPlanAbortRef.current = null;
    setIsAutoProductionPlanLoading(false);
    setShowAutoProductionModal(false);
  };

  const handleAutoProductionShotChange = (shotId: string, updates: ShotPlanChange) => {
    setAutoProductionPlanDraft((currentPlan) => {
      if (!currentPlan) return currentPlan;
      return applyManualAutoProductionShotOverride(project, currentPlan, shotId, updates);
    });
  };

  return (
    <div className="h-full bg-[var(--bg-base)]">
      {showProcessingToast && (
        <div className="fixed right-4 top-4 z-[9999] w-full max-w-md rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/95 px-4 py-3 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-secondary)] border-t-[var(--text-primary)]" />
            <div className="text-sm text-[var(--text-primary)]">{toastMessage}</div>
          </div>
          {processingLogs.length > 0 && (
            <div className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-[var(--text-tertiary)]">
              {processingLogs.map((line, index) => (
                <div key={`${line}-${index}`} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}
          {isProcessing && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleCancelAnalyze}
                className="rounded border border-[var(--border-secondary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]"
              >
                {t('storyPlanning:page.analyze.cancelButton')}
              </button>
            </div>
          )}
        </div>
      )}
      {activeTab === 'story' ? (
        <div className="flex h-full flex-col lg:flex-row bg-[var(--bg-base)] text-[var(--text-secondary)]">
          <ConfigPanel
            title={localTitle}
            generationMode={localScriptGenerationMode}
            duration={localDuration}
            language={localLanguage}
            model={localModel}
            visualStyle={localVisualStyle}
            aspectRatio={localAspectRatio}
            customDurationInput={customDurationInput}
            customModelInput={customModelInput}
            customStyleInput={customStyleInput}
            customStylePreviewImage={customStylePreviewImage}
            isProcessing={isProcessing}
            isLocked={isEditorLocked}
            isInferringVisualStyle={isInferringVisualStyle}
            error={error}
            onShowModelConfig={onShowModelConfig}
            onTitleChange={setLocalTitle}
            onGenerationModeChange={setLocalScriptGenerationMode}
            onDurationChange={setLocalDuration}
            onLanguageChange={setLocalLanguage}
            onModelChange={setLocalModel}
            onVisualStyleChange={setLocalVisualStyle}
            onAspectRatioChange={setLocalAspectRatio}
            onCustomDurationChange={setCustomDurationInput}
            onCustomModelChange={setCustomModelInput}
            onCustomStyleChange={setCustomStyleInput}
            onInferVisualStyleByImage={handleInferVisualStyleByImage}
            enableQualityCheck={enableQualityCheck}
            onToggleQualityCheck={setEnableQualityCheck}
            onAnalyze={handleAnalyze}
            analyzeButtonLabel={analyzeButtonLabel}
            canCancelAnalyze={!!analyzeAbortControllerRef.current}
            onCancelAnalyze={handleCancelAnalyze}
            footerAddon={
              <div className="space-y-2">
                {onRequestBriefSetup && (
                  <button
                    type="button"
                    disabled={isEditorLocked}
                    onClick={() => onRequestBriefSetup({ brief: buildCurrentContentBrief(), rawScript: localScript })}
                    className="w-full rounded-lg border border-[var(--border-primary)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    {t('storyPlanning:configPanel.optionalBrief', { defaultValue: '内容 Brief（选填）' })}
                  </button>
                )}
                <SystemNotificationToggle className="w-full justify-center" />
              </div>
            }
          />
          <ScriptEditor
            script={localScript}
            generationMode={localScriptGenerationMode}
            scriptSoftLimit={SCRIPT_SOFT_LIMIT}
            scriptHardLimit={SCRIPT_HARD_LIMIT}
            onChange={commitLocalScript}
            onContinue={handleContinueScript}
            onRewrite={handleRewriteScript}
            onSelectionChange={handleSelectionChange}
            selectedText={selectedText}
            rewriteInstruction={rewriteInstruction}
            onRewriteInstructionChange={setRewriteInstruction}
            onRewriteSelection={handleRewriteSelection}
            onUndoRewrite={handleUndoRewrite}
            canUndoRewrite={!!lastRewriteSnapshot}
            isLocked={isEditorLocked}
            isContinuing={isContinuing}
            isRewriting={isRewriting}
            autoFocus={focusScript}
            saveState={saveState}
            onSave={onSave}
          />
        </div>
      ) : (
        <SceneBreakdown
          project={project}
          autoProductionPlan={baseAutoProductionPlan}
          isAutoProductionRunning={isAutoProductionRunning}
          onOpenAutoProduction={() => setShowAutoProductionModal(true)}
          editingCharacterId={editingCharacterId}
          editingCharacterPrompt={editingCharacterPrompt}
          editingShotId={editingShotId}
          editingShotPrompt={editingShotPrompt}
          editingShotCharactersId={editingShotCharactersId}
          editingShotActionId={editingShotActionId}
          editingShotActionText={editingShotActionText}
          editingShotDialogueText={editingShotDialogueText}
          onEditCharacter={handleEditCharacter}
          onSaveCharacter={handleSaveCharacter}
          onCancelCharacterEdit={handleCancelCharacterEdit}
          onEditShotPrompt={handleEditShotPrompt}
          onSaveShotPrompt={handleSaveShotPrompt}
          onCancelShotPrompt={handleCancelShotPrompt}
          onEditShotCharacters={handleEditShotCharacters}
          onAddCharacterToShot={handleAddCharacterToShot}
          onRemoveCharacterFromShot={handleRemoveCharacterFromShot}
          onCloseShotCharactersEdit={handleCloseShotCharactersEdit}
          onEditShotAction={handleEditShotAction}
          onSaveShotAction={handleSaveShotAction}
          onCancelShotAction={handleCancelShotAction}
          onAddShot={handleAddShot}
          onAddSubShot={handleAddSubShot}
          onDeleteShot={handleDeleteShot}
          onBackToStory={() => setActiveTab('story')}
        />
      )}

      {pendingParseResult && (
        <AssetMatchDialog
          matches={pendingParseResult.matches}
          onConfirm={handleAssetMatchConfirm}
          onCancel={handleAssetMatchCancel}
        />
      )}

      {showAutoProductionModal && <AutoProductionModal
        isOpen={showAutoProductionModal}
        plan={autoProductionPlanDraft || baseAutoProductionPlan}
        isPlanLoading={isAutoProductionPlanLoading}
        isStarting={isAutoProductionRunning}
        onClose={handleCloseAutoProductionModal}
        onConfirm={handleConfirmAutoProduction}
        onRecommend={handleRecommendPlan}
        onShotChange={handleAutoProductionShotChange}
      />}
    </div>
  );
};

export default StoryPlanning;
