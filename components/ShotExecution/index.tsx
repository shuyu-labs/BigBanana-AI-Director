import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Loader2, AlertCircle, Edit2, Film, MessageSquare, Video as VideoIcon, Undo2, X } from 'lucide-react';
import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import {
  WorkspaceEpisode,
  Shot,
  AspectRatio,
  VideoDuration,
  NineGridPanel,
  StoryboardGridPanelCount,
  DubbingMode,
  DubbingVoiceSource,
  ShotDubbing,
  EpisodeAudioDefaults,
  AUTO_PRODUCTION_CANCELLED,
  AutoProductionShotPlan,
  ShotExecutionController,
  SeriesProject,
} from '../../core/types';
import { generateImage, generateVideo, generateActionSuggestion, optimizeKeyframePrompt, optimizeBothKeyframes, splitShotIntoSubShots, generateNineGridPanels, translateNineGridPanels, reviseNineGridPanelsByInstruction, generateNineGridImage, getNegativePrompt, compressPromptWithLLM, generateDubbingAudio } from '../../services/aiService';
import { 
  getRefImagesForShot, 
  getPropsInfoForShot,
  buildKeyframePrompt,
  buildKeyframePromptWithAI,
  buildVideoPrompt,
  extractBasePrompt,
  generateId,
  delay,
  convertImageToBase64,
  createKeyframe,
  finalizeMediaHistory,
  getShotStoryboardGridImageUrl,
  isKnownStoryboardGridImage,
  normalizeMediaHistory,
  pushMediaHistory,
  swapMediaHistory,
  updateKeyframeInShot,
  generateSubShotIds,
  createSubShotPreservingDialogue,
  replaceShotWithSubShots,
  buildPromptFromNineGridPanel,
  cropPanelFromNineGrid,
  describePreparedShotReferencePack,
  ensureNineGridVideoPromptGuardrails,
  isShotStartFrameUsingWholeNineGrid,
  isWholeNineGridPrompt,
  getShotVisualStyleContext,
  MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
  resolveVideoModelRouting,
  resolveShotVideoInputMode,
  prepareShotReferencePackForGeneration,
  restoreSingleStartFrameFromHistory,
  syncShotStoryboardGridStartFrame,
  activateNineGridLayoutVariant,
  getNineGridLayoutVariant,
  mergeNineGridLayoutVariant,
} from './utils';
import {
  AI_SPLIT_SHOT_COUNT_LIMITS,
  DEFAULTS,
  resolveStoryboardGridLayout,
  resolveStoredStoryboardGridLayout,
} from './constants';
import EditModal from './EditModal';
import ShotCard from './ShotCard';
import ShotToolbar from './ShotToolbar';
import ShotWorkbench from './ShotWorkbench';
import { useShotNavigation } from './useShotNavigation';
import { acceptsStartBatch, getShotState, isShotLocked, withShotLock, type ShotTask, type StartBatch } from './shotState';
import { prepareVideoInputPlan, resolveVideoInputs, type VideoInputPlan } from './videoInputPlan';
import './shotExecution.css';
import ImagePreviewModal from './ImagePreviewModal';
import { findSceneByIdCompat, getShotDisplayLabel } from '../../services/storyboardIdUtils';
import NineGridPreview from './NineGridPreview';
import { useAlert } from '../GlobalAlert';
import { getModelById, getActiveImageModel, getActiveAudioModel, getPreferredVideoModel } from '../../services/modelRegistry';
import { resolveProjectAspectRatio } from '../../services/projectAspectRatioService';
import {
  getVideoDownloadFailureForUrl,
  normalizeVideoDownloadFailures,
  removeVideoDownloadFailure,
  upsertVideoDownloadFailure,
} from '../../services/videoStorageService';
import { showVideoBackupReminder } from '../../services/videoBackupReminderService';
import { runKeyframePreflight, runVideoPreflight, formatLintIssues } from '../../services/promptLintService';
import { assessShotQuality, getProjectAverageQualityScore } from '../../services/qualityAssessmentService';
import { assessShotQualityWithLLM } from '../../services/qualityAssessmentV2Service';
import { updatePromptWithVersion } from '../../services/promptVersionService';
import {
  AccountSetupGuideKind,
  getAccountSetupGuideKindForError,
  getAccountSetupTargetTab,
} from '../../services/accountSetupGuide';
import { resolvePromptTemplateConfig } from '../../services/promptTemplateService';
import { toFriendlyModerationMessage } from '../../services/errorMessageService';
import { invalidateAutoVideoPrompt, resolveVideoPromptMode } from '../../services/videoPromptSyncService';
import {
  assessDestructiveEpisodeChange,
  createDestructiveChangeApproval,
} from '../../services/destructiveChangeGuard';
import { sendBrowserNotification } from '../../services/browserNotificationService';
import DubbingBatchModal from './DubbingBatchModal';
import VoiceDefaultsModal from './VoiceDefaultsModal';
import { resolveVoiceWithSelection, withCharacterVoiceBinding } from '../../services/voiceCastService';
import { logVoiceEvent } from '../../services/voiceLayerEvents';
import { updateShotWithSubtitleSync } from '../../services/subtitleService';
import { hasUnresolvedVideo, persistTaskVideo } from '../../services/productionTasks';

interface Props {
  project: WorkspaceEpisode;
  seriesProject?: SeriesProject | null;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
  onApiKeyError?: (error: any) => boolean;
  onRequestBriefSetup?: () => void;
  onOpenScript?: () => void;
  onOpenPrompts?: (shotId: string) => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
  onRegisterController?: (controller: ShotExecutionController | null) => void;
}

const normalizeSplitShotCount = (value: number | undefined): number => {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return AI_SPLIT_SHOT_COUNT_LIMITS.default;
  }

  return Math.min(
    AI_SPLIT_SHOT_COUNT_LIMITS.max,
    Math.max(AI_SPLIT_SHOT_COUNT_LIMITS.min, Math.round(numericValue))
  );
};

const SHOT_WORKBENCH_WIDE_QUERY = '(min-width: 1536px)';

const getShotWorkbenchPreferenceKey = (isWide: boolean) =>
  `bigbanana:shot-workbench-expanded:v2:${isWide ? 'wide' : 'compact'}`;

const readShotWorkbenchPreference = (isWide: boolean) => {
  try {
    const preference = window.localStorage.getItem(getShotWorkbenchPreferenceKey(isWide));
    if (preference !== null) return preference === 'true';

    // Keep the existing compact-layout choice while wide screens get the expanded default.
    if (!isWide) {
      const legacyPreference = window.localStorage.getItem('bigbanana:shot-workbench-expanded');
      if (legacyPreference !== null) return legacyPreference === 'true';
    }

    return isWide;
  } catch {
    return isWide;
  }
};

const EpisodeShots: React.FC<Props> = ({
  project,
  seriesProject,
  updateProject,
  onApiKeyError,
  onOpenScript,
  onOpenPrompts,
  onGeneratingChange,
  onRegisterController,
}) => {
  const { t } = useTranslation('shotExecution');
  const { showAlert } = useAlert();
  const navigate = useNavigate();
  const projectRef = useRef(project);
  const fallbackVideoModelId = getPreferredVideoModel()?.id || DEFAULTS.videoModel;
  const [queuedStarts, setQueuedStarts] = useState<Set<string>>(() => new Set());
  const navigation = useShotNavigation(project, fallbackVideoModelId, queuedStarts);
  const activeShot = navigation.active?.shot;
  const activeShotIndex = navigation.active?.index ?? -1;
  const [deleted, setDeleted] = useState<{ shot: Shot; index: number; before?: string } | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const submissions = useRef(new Set<string>());
  const batchRunning = useRef(false);
  const stageActive = useRef(true);
  const [preparing, setPreparing] = useState<string[]>([]);
  const [isWorkbenchExpanded, setIsWorkbenchExpanded] = useState(() =>
    readShotWorkbenchPreference(window.matchMedia(SHOT_WORKBENCH_WIDE_QUERY).matches)
  );
  const [batchProgress, setBatchProgress] = useState<{current: number, total: number, message: string} | null>(null);
  const [showDubbingBatch, setShowDubbingBatch] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [previewImage, setPreviewImage] = useState<{url: string, title: string} | null>(null);
  const [isAIGenerating, setIsAIGenerating] = useState(false);
  const [isAIReassessing, setIsAIReassessing] = useState(false);
  const [useAIEnhancement, setUseAIEnhancement] = useState(false); // 是否使用AI增强提示词
  const [isSplittingShot, setIsSplittingShot] = useState(false); // 是否正在拆分镜头
  const [isNineGridTranslating, setIsNineGridTranslating] = useState(false); // 是否正在翻译九宫格描述
  const [isNineGridRevising, setIsNineGridRevising] = useState(false); // 是否正在按指令改写九宫格描述
  const [showNineGrid, setShowNineGrid] = useState(false); // 是否显示九宫格预览弹窗
  const [toastMessage, setToastMessage] = useState('');
  const getGridLayoutLabel = (panelCount: StoryboardGridPanelCount | number) => t(`nineGrid.layout.${panelCount}`);
  const getFrameLabel = (type: 'start' | 'end') =>
    type === 'start' ? t('page.frameLabels.start') : t('page.frameLabels.end');

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    const isWide = window.matchMedia(SHOT_WORKBENCH_WIDE_QUERY).matches;
    try {
      window.localStorage.setItem(getShotWorkbenchPreferenceKey(isWide), String(isWorkbenchExpanded));
    } catch {
      // Layout preference is optional when browser storage is unavailable.
    }
  }, [isWorkbenchExpanded]);

  useEffect(() => {
    const wideViewportQuery = window.matchMedia(SHOT_WORKBENCH_WIDE_QUERY);
    const syncWorkbenchToViewport = (event: MediaQueryListEvent | MediaQueryList) => {
      setIsWorkbenchExpanded(readShotWorkbenchPreference(event.matches));
    };

    if (typeof wideViewportQuery.addEventListener === 'function') {
      wideViewportQuery.addEventListener('change', syncWorkbenchToViewport);
      return () => wideViewportQuery.removeEventListener('change', syncWorkbenchToViewport);
    }

    wideViewportQuery.addListener(syncWorkbenchToViewport);
    return () => wideViewportQuery.removeListener(syncWorkbenchToViewport);
  }, []);

  // 关键帧生成使用的横竖屏比例（从持久化配置读取）
  const [keyframeAspectRatio, setKeyframeAspectRatioState] = useState<AspectRatio>(() => resolveProjectAspectRatio(project));
  
  // 包装 setKeyframeAspectRatio，同时持久化到模型配置
  const setKeyframeAspectRatio = (ratio: AspectRatio) => {
    setKeyframeAspectRatioState(ratio);
    if (project.aspectRatio === ratio) return;
    updateProject({ aspectRatio: ratio });
  };
  
  // 统一的编辑状态
  const [editModal, setEditModal] = useState<{
    type: 'action' | 'dialogue' | 'keyframe' | 'video';
    value: string;
    shotId?: string;
    frameType?: 'start' | 'end';
    aiInstruction?: string;
  } | null>(null);

  useEffect(() => {
    if (!project.aspectRatio || project.aspectRatio === keyframeAspectRatio) return;
    setKeyframeAspectRatioState(project.aspectRatio);
  }, [project.id, project.aspectRatio, keyframeAspectRatio]);

  const projectQualityScore = useMemo(() => getProjectAverageQualityScore(project.shots), [project.shots]);
  const promptTemplates = useMemo(
    () => resolvePromptTemplateConfig(project.promptTemplateOverrides),
    [project.promptTemplateOverrides]
  );
  const projectDisplayName = project.title?.trim() || project.scriptData?.title?.trim() || t('page.currentProject');

  const getShotDisplayName = (shot: Shot): string => {
    const index = project.shots.findIndex((item) => item.id === shot.id);
    if (index < 0) return shot.id;
    return getShotDisplayLabel(shot.id, index);
  };

  const notifyDirectorCompletion = (title: string, body: string, tag: string) => {
    void sendBrowserNotification({
      title,
      body: `${body} · ${projectDisplayName}`,
      tag: `stage-director-${project.id}-${tag}`,
    });
  };

  const getModelDefaultDuration = (modelId?: string): number => {
    const model = getModelById(modelId || fallbackVideoModelId) as any;
    const duration = model?.params?.defaultDuration;
    return typeof duration === 'number' && Number.isFinite(duration) ? duration : 8;
  };

  const applyShotQuality = (shot: Shot, scriptData: WorkspaceEpisode['scriptData']): Shot => ({
    ...shot,
    qualityAssessment: assessShotQuality(shot, scriptData),
  });

  /**
   * 场景负面提示词里常包含“禁止人物”的约束（用于纯环境图），
   * 在角色镜头中应移除这些词条，避免与“必须出人”目标冲突。
   */
  const stripHumanExclusionTerms = (input?: string): string => {
    if (!input || typeof input !== 'string') return '';
    const humanBlockPatterns: RegExp[] = [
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
      .map(item => item.trim())
      .filter(Boolean)
      .filter(item => !humanBlockPatterns.some(pattern => pattern.test(item)))
      .join(', ');
  };

  const formatUserFriendlyError = (error: any, fallback: string): string => {
    if (!error) return fallback;

    const status = error?.status;
    const rawMessage = typeof error?.message === 'string' ? error.message : '';
    const moderationMessage = toFriendlyModerationMessage(rawMessage, {
      includeUnknownReasonCode: import.meta.env.DEV,
    });

    let normalizedMessage = moderationMessage || rawMessage;
    if (!normalizedMessage) {
      if (status === 400) {
        normalizedMessage = t('page.errors.moderationBlocked');
      } else if (status === 500 || status === 503) {
        normalizedMessage = t('page.errors.serverBusy');
      } else {
        normalizedMessage = fallback;
      }
    }

    if (!import.meta.env.DEV) {
      normalizedMessage = normalizedMessage.replace(/（接口信息：.*?）/g, '');
    }

    return normalizedMessage || fallback;
  };

  const openAccountSetup = (guideKind: AccountSetupGuideKind) => {
    navigation.persist();
    const tab = getAccountSetupTargetTab(guideKind);
    navigate(`/account?tab=${tab}&intent=setup-generation`);
  };

  const failureReason = (error: unknown) => {
    const guide = getAccountSetupGuideKindForError(error);
    if (guide) return t(guide === 'insufficient-quota' ? 'page.account.insufficientQuotaTitle' : 'page.account.setupRequiredTitle');
    const message = formatUserFriendlyError(error, t('status.unknown'));
    // Do not persist provider payloads, URLs, or authentication details in the episode.
    return /https?:\/\/|data:|[{}]|api[-_ ]?key|authorization|bearer |token|sk-[\w-]+/i.test(message)
      ? t('status.unknown') : message.slice(0, 300);
  };

  const maybeHandleAccountSetupError = (errorOrMessage: unknown): boolean => {
    const guideKind = getAccountSetupGuideKindForError(errorOrMessage);

    if (guideKind) {
      const targetTab = getAccountSetupTargetTab(guideKind);
      const confirmText =
        targetTab === 'billing'
          ? t('page.account.goBilling')
          : targetTab === 'tokens'
            ? t('page.account.goTokens')
            : t('page.account.goAccount');

      showAlert(
        guideKind === 'insufficient-quota'
          ? t('page.account.insufficientQuotaMessage')
          : t('page.account.missingApiKeyMessage'),
        {
          title: guideKind === 'insufficient-quota' ? t('page.account.insufficientQuotaTitle') : t('page.account.setupRequiredTitle'),
          type: 'warning',
          showCancel: true,
          confirmText,
          cancelText: t('page.common.later'),
          onConfirm: () => openAccountSetup(guideKind),
        }
      );
      return true;
    }

    if (onApiKeyError && onApiKeyError(errorOrMessage)) {
      return true;
    }

    return false;
  };
  
  const buildShotNegativePrompt = (shot: Shot, visualStyle: string): string => {
    const parts: string[] = [];
    const shotHasCharacters = (shot.characters?.length || 0) > 0;
    const pushPrompt = (value?: string) => {
      if (!value || typeof value !== 'string') return;
      const trimmed = value.trim();
      if (trimmed) parts.push(trimmed);
    };

    pushPrompt(getNegativePrompt(visualStyle));

    const scriptData = project.scriptData;
    if (!scriptData) {
      return parts.join(', ');
    }

    const scene = findSceneByIdCompat(scriptData.scenes, shot.sceneId);
    pushPrompt(
      shotHasCharacters
        ? stripHumanExclusionTerms(scene?.negativePrompt)
        : scene?.negativePrompt
    );

    if (shot.characters?.length) {
      shot.characters.forEach(charId => {
        const char = scriptData.characters.find(c => String(c.id) === String(charId));
        if (!char) return;
        const variationId = shot.characterVariations?.[charId];
        const variation = variationId ? char.variations?.find(v => v.id === variationId) : undefined;
        pushPrompt(variation?.negativePrompt || char.negativePrompt);
      });
    }

    if (shot.props?.length && scriptData.props) {
      shot.props.forEach(propId => {
        const prop = scriptData.props?.find(p => String(p.id) === String(propId));
        pushPrompt(prop?.negativePrompt);
      });
    }

    const deduped: string[] = [];
    const seen = new Set<string>();
    parts
      .flatMap(part => part.split(/[,;，；\n]+/))
      .map(item => item.trim())
      .filter(Boolean)
      .forEach(item => {
        const key = item.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        deduped.push(item);
      });

    return deduped.slice(0, 80).join(', ');
  };
  
  const findFirstPendingVideoShot = (shots: Shot[]): Shot | undefined =>
    shots.find((shot) => getShotState(shot, fallbackVideoModelId).needsVideo);

  const handleContinueToVideo = (shot?: Shot) => {
    if (shot) navigation.select(shot.id, 'action', true);
  };

  // loadEpisode handles interrupted work. Remounting this stage must not fail live jobs.
  /**
   * 上报生成状态给父组件，用于导航锁定
   * 检测所有可能的生成中状态：批量生成、单个关键帧、视频、九宫格、镜头拆分
   */
  useEffect(() => {
    const hasGeneratingKeyframes = project.shots.some(shot => 
      shot.keyframes?.some(kf => kf.status === 'generating')
    );
    const hasGeneratingVideo = project.shots.some(shot => 
      shot.interval?.status === 'generating'
    );
    const hasGeneratingDubbing = project.shots.some(
      shot => shot.dubbing?.status === 'generating'
    );
    const hasGeneratingNineGrid = project.shots.some(shot => 
      shot.nineGrid?.status === 'generating_panels' || shot.nineGrid?.status === 'generating_image'
    );
    
    const generating =
      !!batchProgress || preparing.length > 0 ||
      hasGeneratingKeyframes ||
      hasGeneratingVideo ||
      hasGeneratingDubbing ||
      hasGeneratingNineGrid ||
      isSplittingShot;
    onGeneratingChange?.(generating);
  }, [batchProgress, project.shots, isSplittingShot, preparing.length]);

  // 组件卸载时重置生成状态
  useEffect(() => {
    stageActive.current = true;
    return () => {
      stageActive.current = false;
      batchRunning.current = false;
      onGeneratingChange?.(false);
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timerId = setTimeout(() => setToastMessage(''), 1500);
    return () => clearTimeout(timerId);
  }, [toastMessage]);

  useEffect(() => {
    const missing = project.shots.filter(shot => !shot.qualityAssessment);
    if (!missing.length) return;

    // Yield between batches, but publish once so every batch doesn't rerender the entire grid.
    const assessed = new Map<Shot, Shot>();
    let cursor = 0;
    const processBatch = () => {
      const end = Math.min(cursor + 8, missing.length);
      while (cursor < end) {
        const shot = missing[cursor++];
        assessed.set(shot, applyShotQuality(shot, project.scriptData));
      }
      if (cursor < missing.length) {
        timerId = window.setTimeout(processBatch, 0);
        return;
      }
      updateProject(prev => {
        if (prev.id !== project.id || prev.scriptData !== project.scriptData) return prev;
        return { ...prev, shots: prev.shots.map(shot => assessed.get(shot) ?? shot) };
      });
    };

    let timerId = window.setTimeout(processBatch, 0);
    return () => window.clearTimeout(timerId);
  }, [project.id, project.shots, project.scriptData, updateProject]);

  /**
   * 更新镜头
   */
  const updateShot = (shotId: string, transform: (s: Shot) => Shot) => {
    updateProject(previous => updateShotWithSubtitleSync(previous, shotId,
      shot => applyShotQuality(transform(shot), previous.scriptData)));
  };

  const withDestructiveApproval = (
    nextEpisode: WorkspaceEpisode,
    reason: string
  ): WorkspaceEpisode => {
    const assessment = assessDestructiveEpisodeChange(projectRef.current, nextEpisode);
    if (!assessment.requiresConfirmation) return nextEpisode;
    return {
      ...nextEpisode,
      destructiveChangeApproval: createDestructiveChangeApproval(assessment.fingerprint, reason),
    };
  };

  const resolveShotVideoPrompt = (
    shot: Shot,
    selectedModel: string,
    projectLanguage: string,
    visualStyle: string,
    duration: number,
    isNineGridMode: boolean,
    routedFrames: { startImage?: string; endImage?: string }
  ): { videoPrompt: string; videoPromptMode: 'auto' | 'manual' } => {
    const videoPromptMode = resolveVideoPromptMode(shot.interval);
    let videoPrompt = videoPromptMode === 'manual' ? (shot.interval?.videoPrompt || '').trim() : '';

    if (!videoPrompt) {
      videoPrompt = buildVideoPrompt(
        shot.actionSummary,
        shot.cameraMovement,
        selectedModel,
        projectLanguage,
        visualStyle,
        isNineGridMode ? shot.nineGrid : undefined,
        duration,
        {
          hasStartFrame: !!routedFrames.startImage,
          hasEndFrame: !!routedFrames.endImage,
          dialogue: shot.dialogue,
          dialoguePlan: shot.dialoguePlan,
        },
        promptTemplates
      );
    }

    if (isNineGridMode) {
      const panelCountForGuard = shot.nineGrid?.layout?.panelCount || shot.nineGrid?.panels?.length || 9;
      videoPrompt = ensureNineGridVideoPromptGuardrails(
        videoPrompt,
        panelCountForGuard,
        projectLanguage,
        shot.dialoguePlan || shot.dialogue,
        promptTemplates
      );
    }

    return { videoPrompt, videoPromptMode };
  };

  const resolveSingleStartFramePrompt = (
    shot: Shot,
    currentPrompt: string | undefined,
    nextImageUrl?: string
  ): string => {
    if (!currentPrompt) {
      return shot.actionSummary || '';
    }

    if (!isWholeNineGridPrompt(currentPrompt)) {
      return currentPrompt;
    }

    return isKnownStoryboardGridImage(shot, nextImageUrl)
      ? currentPrompt
      : extractBasePrompt(currentPrompt, shot.actionSummary);
  };

  const handleAIReassessQuality = async () => {
    if (!activeShot) return;
    const targetShotId = activeShot.id;
    setIsAIReassessing(true);

    try {
      const assessment = await assessShotQualityWithLLM(activeShot, project.scriptData);
      updateProject((prevProject: WorkspaceEpisode) => ({
        ...prevProject,
        shots: prevProject.shots.map((shot) =>
          shot.id === targetShotId
            ? { ...shot, qualityAssessment: assessment }
            : shot
        )
      }));

      const sourceLabel = assessment.version >= 2 ? t('page.quality.sourceAi') : t('page.quality.sourceFallback');
      showAlert(t('page.quality.updated', { sourceLabel, score: assessment.score }), { type: 'success' });
    } catch (error: any) {
      if (maybeHandleAccountSetupError(error)) return;
      showAlert(t('page.quality.updateFailed', { message: formatUserFriendlyError(error, t('page.errors.retryLater')) }), { type: 'error' });
    } finally {
      setIsAIReassessing(false);
    }
  };

  const openCard = useCallback((id: string) => {
    navigation.select(id, navigation.filter === 'review' ? 'review' : undefined, true);
  }, [navigation.select, navigation.filter]);

  const handleDeleteShot = useCallback((shotId: string) => {
    const shot = project.shots.find(s => s.id === shotId);
    if (!shot || isShotLocked(shot)) return;
    const displayName = getShotDisplayName(shot);

    showAlert(t('page.delete.confirm', { displayName }), {
      type: 'warning',
      showCancel: true,
      confirmText: t('page.common.delete'),
      cancelText: t('page.common.cancel'),
      onConfirm: () => {
        const shots = projectRef.current.shots;
        const index = shots.findIndex((item) => item.id === shotId);
        const latest = shots[index];
        if (!latest || isShotLocked(latest) || getShotState(latest).busy || submissions.current.has(shotId)) return;
        setDeleted({ shot: latest, index, before: shots[index + 1]?.id });
        const visibleIndex = navigation.filtered.findIndex((item) => item.shot.id === shotId);
        const adjacent = navigation.filtered[visibleIndex + 1] || navigation.filtered[visibleIndex - 1];
        navigation.focusAfterDelete(adjacent?.shot.id);
        if (!adjacent) window.requestAnimationFrame(() => undoRef.current?.focus());
        updateProject((prevProject: WorkspaceEpisode) => withDestructiveApproval({
          ...prevProject,
          shots: prevProject.shots.filter(s => s.id !== shotId)
        }, 'shot-execution-delete-shot'));
      }
    });
  }, [project.shots, navigation.filtered, navigation.focusAfterDelete, showAlert, t, updateProject]);

  const undoDelete = () => {
    if (!deleted) return;
    updateProject((previous) => {
      if (previous.id !== project.id || previous.shots.some((shot) => shot.id === deleted.shot.id)) return previous;
      const shots = [...previous.shots];
      const before = shots.findIndex((shot) => shot.id === deleted.before);
      shots.splice(before >= 0 ? before : deleted.index, 0, deleted.shot);
      return { ...previous, shots };
    });
    navigation.showGrid(deleted.shot.id);
    navigation.dismissMoved();
    setDeleted(null);
  };

  // Reserve before prompt enhancement or reference preparation, not only once the provider is called.
  const submitOnce = async (shotId: string, submit: () => Promise<boolean>): Promise<boolean> => {
    const shot = getShotById(shotId);
    if (!shot || isShotLocked(shot) || getShotState(shot).busy || submissions.current.has(shotId)) return false;
    submissions.current.add(shotId);
    setPreparing([...submissions.current]);
    try {
      return await submit();
    } finally {
      submissions.current.delete(shotId);
      setPreparing([...submissions.current]);
    }
  };

  const submitManual = (shot: Shot, task: ShotTask, submit: () => Promise<boolean | void>) => {
    const failed = getShotState(shot).failures.some((failure) => failure.key === task);
    const run = () => {
      const live = getShotById(shot.id);
      if (!live || (failed && !getShotState(live).failures.some((failure) => failure.key === task))) return;
      void submitOnce(shot.id, async () => (await submit()) !== false).catch((error) => {
        if (!stageActive.current) return;
        if (!maybeHandleAccountSetupError(error)) {
          showAlert(formatUserFriendlyError(error, t('page.errors.retryLater')), { type: 'error' });
        }
      });
    };
    if (!failed) return run();
    showAlert(t('status.retryCost'), {
      title: `${getShotDisplayName(shot)} · ${t(`status.failure.${task}`)}`,
      type: 'warning',
      showCancel: true,
      confirmText: t('keyframe.retry'),
      onConfirm: run,
    });
  };

  /**
   * 生成关键帧
   */
  const handleGenerateKeyframe = async (
    shot: Shot,
    type: 'start' | 'end',
    options?: { notifyOnSuccess?: boolean; shouldCancel?: () => boolean; onAccountRequired?: () => void }
  ): Promise<boolean> => {
    const existingKf = shot.keyframes?.find(k => k.type === type);
    const kfId = existingKf?.id || generateId(`kf-${shot.id}-${type}`);
    const startKf = shot.keyframes?.find(k => k.type === 'start');
    
    const rawBasePrompt = existingKf?.visualPrompt 
      ? extractBasePrompt(existingKf.visualPrompt, shot.actionSummary)
      : shot.actionSummary;

    const continuityHint = type === 'end' && startKf?.visualPrompt
      ? `【连贯性约束】结束帧必须与起始帧保持同一角色身份、服装主体、场景锚点与光照逻辑，并在构图和动作结果上体现明确变化。起始帧参考：${extractBasePrompt(startKf.visualPrompt, shot.actionSummary).slice(0, 200)}`
      : '';

    const basePrompt = continuityHint && !rawBasePrompt.includes('【连贯性约束】')
      ? `${rawBasePrompt}\n\n${continuityHint}`
      : rawBasePrompt;
    
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || '3d-animation';
    const negativePrompt = buildShotNegativePrompt(shot, visualStyle);

    // 获取道具信息用于提示词注入
    const propsInfo = getPropsInfoForShot(shot, project.scriptData);
    
    // 根据开关选择是否使用AI增强
    let prompt: string;
    if (useAIEnhancement) {
      assertAutoProductionNotCancelled(options?.shouldCancel);
      try {
        prompt = await buildKeyframePromptWithAI(
          basePrompt,
          visualStyle,
          shot.cameraMovement,
          type,
          true,
          propsInfo,
          promptTemplates
        );
      } catch (error) {
        console.error('AI增强失败,使用基础提示词:', error);
        prompt = buildKeyframePrompt(
          basePrompt,
          visualStyle,
          shot.cameraMovement,
          type,
          propsInfo,
          promptTemplates
        );
      }
    } else {
      prompt = buildKeyframePrompt(
        basePrompt,
        visualStyle,
        shot.cameraMovement,
        type,
        propsInfo,
        promptTemplates
      );
    }

    const refResult = getRefImagesForShot(shot, project.scriptData);
    const preparedReferencePack = await prepareShotReferencePackForGeneration(refResult.entries, {
      continuityReferenceImage:
        type === 'end' && startKf?.imageUrl && !refResult.images.includes(startKf.imageUrl)
          ? startKf.imageUrl
          : undefined,
      maxReferenceImages: 5,
    });
    console.info(
      `[Keyframe] shot=${shot.id} frame=${type} collected ${refResult.entries.length} reference asset(s).`,
      refResult.entries.map((entry) => `${entry.type}:${entry.label}`)
    );
    const {
      boundedReferenceImages,
      continuityReferenceToUse,
      continuityReferenceAnnotation,
      referenceAnnotations,
      requestedReferenceCount,
      effectiveReferenceCount,
      maxReferenceImages,
    } = preparedReferencePack;
    if (preparedReferencePack.usedCharacterPanorama) {
      const trimNote =
        requestedReferenceCount > maxReferenceImages
          ? t('page.keyframe.referenceTrimNote', { count: effectiveReferenceCount })
          : '';
      setToastMessage(
        t('page.keyframe.characterPanoramaToast', {
          count: preparedReferencePack.stitchedCharacterCount,
          trimNote,
        })
      );
    } else if (requestedReferenceCount > maxReferenceImages) {
      const limitNote = continuityReferenceToUse ? t('page.keyframe.limitNoteWithContinuity') : '';
      setToastMessage(
        t('page.keyframe.referenceLimitToast', {
          requested: requestedReferenceCount,
          effective: effectiveReferenceCount,
          limitNote,
        })
      );
    }
    const referencePackMessage = describePreparedShotReferencePack(preparedReferencePack);
    if (referencePackMessage) {
      setToastMessage(referencePackMessage);
    }

    const activeImageModel = getActiveImageModel() as any;
    const preflightResult = runKeyframePreflight({
      prompt,
      negativePrompt,
      hasCharacters: (shot.characters?.length || 0) > 0,
      frameType: type,
      hasStartFrameImage: !!startKf?.imageUrl,
      referenceImageCount: effectiveReferenceCount,
      aspectRatio: keyframeAspectRatio,
      supportedAspectRatios: activeImageModel?.params?.supportedAspectRatios,
    });

    if (!preflightResult.canProceed) {
      showAlert(t('page.keyframe.preflightFailed', { issues: formatLintIssues(preflightResult.issues) }), { type: 'warning' });
      return false;
    }

    const nonErrorIssues = preflightResult.issues.filter((issue) => issue.severity !== 'error');
    if (nonErrorIssues.length > 0) {
      setToastMessage(t('page.keyframe.preflightNotice', { issues: formatLintIssues(nonErrorIssues) }));
    }

    const promptVersions = updatePromptWithVersion(
      existingKf?.visualPrompt,
      prompt,
      existingKf?.promptVersions,
      'ai-generated',
      `Generate ${type} keyframe`
    );
    let persistedPrompt = prompt;
    let persistedPromptVersions = promptVersions;
    const applyAutoOptimizedPrompt = (optimizedPrompt: string) => {
      const normalized = String(optimizedPrompt || '').trim();
      if (!normalized || normalized === persistedPrompt) return;
      persistedPromptVersions = updatePromptWithVersion(
        persistedPrompt,
        normalized,
        persistedPromptVersions,
        'system',
        'Safety-optimized after image moderation block'
      );
      persistedPrompt = normalized;
    };

    assertAutoProductionNotCancelled(options?.shouldCancel);
    // 立即设置生成状态，显示loading
    updateShot(shot.id, (s) => {
      const generatingKeyframe = {
        ...createKeyframe(kfId, type, prompt, undefined, 'generating'),
        promptVersions,
      };
      return updateKeyframeInShot(s, type, generatingKeyframe);
    });

    try {
      // 使用当前设置的横竖屏比例生成关键帧，传递 hasTurnaround 标记
      const url = await generateImage(
        prompt,
        boundedReferenceImages,
        keyframeAspectRatio,
        false,
        preparedReferencePack.hasTurnaround,
        negativePrompt,
        continuityReferenceToUse
          ? {
              continuityReferenceImage: continuityReferenceToUse,
              continuityReferenceAnnotation,
              referencePackType: 'shot',
              referenceAnnotations,
              onAutoOptimizedPrompt: ({ optimizedPrompt }) => applyAutoOptimizedPrompt(optimizedPrompt),
            }
          : {
              referencePackType: 'shot',
              referenceAnnotations,
              onAutoOptimizedPrompt: ({ optimizedPrompt }) => applyAutoOptimizedPrompt(optimizedPrompt),
            }
      );

      updateShot(shot.id, (s) => {
        const completedKeyframe = {
          ...createKeyframe(kfId, type, persistedPrompt, url, 'completed'),
          promptVersions: persistedPromptVersions,
        };
        return updateKeyframeInShot(s, type, completedKeyframe);
      });
      if (options?.notifyOnSuccess !== false) {
        const frameLabel = getFrameLabel(type);
        notifyDirectorCompletion(
          t('page.notifications.frameDoneTitle', { frameLabel, shotName: getShotDisplayName(shot) }),
          t('page.notifications.frameDoneBody', { frameLabel }),
          `keyframe-${shot.id}-${type}`
        );
      }
      return true;
    } catch (e: any) {
      console.error(e);
      const errorOptimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';
      if (errorOptimizedPrompt) {
        applyAutoOptimizedPrompt(errorOptimizedPrompt);
      }
      updateShot(shot.id, (s) => {
        const failedKeyframe = {
          ...createKeyframe(kfId, type, persistedPrompt, undefined, 'failed'),
          error: failureReason(e),
          promptVersions: persistedPromptVersions,
        };
        return updateKeyframeInShot(s, type, failedKeyframe);
      });

      if (persistedPrompt !== prompt) {
        setToastMessage(t('page.keyframe.promptAutoAdjusted'));
      }
      
      if (maybeHandleAccountSetupError(e)) {
        options?.onAccountRequired?.();
        return false;
      }
      showAlert(t('page.keyframe.generateFailed', { message: formatUserFriendlyError(e, t('page.errors.imageGenerationFailed')) }), { type: 'error' });
      return false;
    }
  };

  /**
   * 上传关键帧图片
   */
  const handleUploadKeyframeImage = async (shot: Shot, type: 'start' | 'end') => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    
    input.onchange = async (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      
      if (!file.type.startsWith('image/')) {
        showAlert(t('page.keyframe.selectImageFile'), { type: 'warning' });
        return;
      }
      
      try {
        const base64Url = await convertImageToBase64(file);
        const existingKf = shot.keyframes?.find(k => k.type === type);
        const kfId = existingKf?.id || generateId(`kf-${shot.id}-${type}`);
        
        updateShot(shot.id, (s) => {
          const visualPrompt =
            type === 'start'
              ? resolveSingleStartFramePrompt(s, existingKf?.visualPrompt, base64Url)
              : existingKf?.visualPrompt || shot.actionSummary;
          const uploadedKeyframe = {
            ...createKeyframe(kfId, type, visualPrompt, base64Url, 'completed'),
            promptVersions: existingKf?.promptVersions,
          };
          return updateKeyframeInShot(s, type, uploadedKeyframe);
        });
      } catch (error) {
        showAlert(t('page.keyframe.readFileFailed'), { type: 'error' });
      }
    };
    
    input.click();
  };

  /**
   * 使用关键帧历史版本
   */
  const handleUseKeyframeHistory = (shot: Shot, type: 'start' | 'end', imageUrl: string) => {
    if (!imageUrl) return;
    updateShot(shot.id, (s) => {
      const existing = s.keyframes?.find((kf) => kf.type === type);
      if (!existing) return s;
      const { nextCurrent, nextHistory } = swapMediaHistory(
        existing.imageUrl,
        existing.imageUrlHistory,
        imageUrl
      );
      const restored = {
        ...existing,
        error: undefined,
        visualPrompt:
          type === 'start'
            ? resolveSingleStartFramePrompt(s, existing.visualPrompt, nextCurrent)
            : existing.visualPrompt,
        imageUrl: nextCurrent,
        imageUrlHistory: finalizeMediaHistory(nextHistory),
        status: 'completed' as const,
      };
      return updateKeyframeInShot(s, type, restored);
    });
  };

  /**
   * 删除当前结束帧，并移入历史记录以便恢复
   */
  const handleDeleteEndKeyframe = (shot: Shot) => {
    const existingEndKeyframe = shot.keyframes?.find((kf) => kf.type === 'end');
    if (!existingEndKeyframe?.imageUrl) {
      return;
    }

    showAlert(t('page.endFrameDelete.confirm'), {
      type: 'warning',
      showCancel: true,
      confirmText: t('page.common.delete'),
      cancelText: t('page.common.cancel'),
      onConfirm: () => {
        updateProject((prevProject: WorkspaceEpisode) => {
          const nextEpisode = {
            ...prevProject,
            shots: prevProject.shots.map((candidateShot) => {
              if (candidateShot.id !== shot.id) return candidateShot;
              const currentEndKeyframe = candidateShot.keyframes?.find((kf) => kf.type === 'end');
              if (!currentEndKeyframe?.imageUrl) return candidateShot;

              const nextHistory = pushMediaHistory(
                currentEndKeyframe.imageUrlHistory,
                currentEndKeyframe.imageUrl
              );

              return applyShotQuality(
                updateKeyframeInShot(candidateShot, 'end', {
                  ...currentEndKeyframe,
                  imageUrl: undefined,
                  imageUrlHistory: finalizeMediaHistory(nextHistory),
                  status: 'pending',
                }),
                prevProject.scriptData
              );
            }),
          };
          return withDestructiveApproval(nextEpisode, 'shot-execution-delete-end-keyframe');
        });

        showAlert(t('page.endFrameDelete.success'), { type: 'success' });
      },
    });
  };

  const handleClearDubbing = (shot: Shot) => {
    if (!shot.dubbing?.audioUrl) {
      return;
    }

    showAlert(t('page.dubbing.clearConfirm'), {
      type: 'warning',
      showCancel: true,
      confirmText: t('page.dubbing.clearAction'),
      cancelText: t('page.common.cancel'),
      onConfirm: () => {
        updateProject((prevProject: WorkspaceEpisode) => {
          const nextEpisode = updateShotWithSubtitleSync(prevProject, shot.id, item => ({ ...item, dubbing: undefined }));
          return withDestructiveApproval(nextEpisode, 'shot-execution-clear-dubbing');
        });

        showAlert(t('page.dubbing.clearSuccess'), { type: 'success' });
      },
    });
  };

  /**
   * 生成视频
   * @param shot - 镜头数据
   * @param aspectRatio - 横竖屏比例
  * @param duration - 视频时长（仅异步模型有效）
   * @param modelId - 视频模型 ID
   */
  const handleGenerateVideo = async (
    shot: Shot,
    aspectRatio?: AspectRatio,
    duration: VideoDuration = 8,
    modelId?: string,
    options?: {
      videoInputMode?: 'keyframes' | 'storyboard-grid';
      inputPlan?: VideoInputPlan;
      shouldCancel?: () => boolean;
    }
  ): Promise<boolean> => {
    if (hasUnresolvedVideo(project.id, shot.id)) {
      showAlert(t('studio:tasks.unresolved'), { type: 'warning' });
      return false;
    }
    const effectiveAspectRatio = aspectRatio || keyframeAspectRatio;
    const selectedModelInput: string = modelId || shot.videoModel || fallbackVideoModelId;
    const inputs = options?.inputPlan?.inputs || resolveVideoInputs(shot, selectedModelInput, options?.videoInputMode);
    const {
      model: selectedModel, inputMode: videoInputMode, grid: isNineGridMode,
      frames: routedFrames, usesReferences: usesReferenceImages,
    } = inputs;
    const selectedModelRouting = routedFrames.routing;
    let workingShot = shot;
    const initialStoryboardGridImageUrl = getShotStoryboardGridImageUrl(workingShot);
    if (videoInputMode === 'storyboard-grid' && initialStoryboardGridImageUrl) {
      const syncedShot = syncShotStoryboardGridStartFrame(
        workingShot,
        initialStoryboardGridImageUrl,
        effectiveAspectRatio,
        {
          previousGridImageUrl: workingShot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl,
        }
      );
      if (syncedShot !== workingShot) {
        workingShot = syncedShot;
        updateShot(shot.id, () => syncedShot);
      }
    }
    const sKf = workingShot.keyframes?.find(k => k.type === 'start');
    const eKf = workingShot.keyframes?.find(k => k.type === 'end');
    if (!routedFrames.startImage && !inputs.invalidSingleFrame) {
      showAlert(videoInputMode === 'storyboard-grid' ? t('page.video.needStoryboardGrid') : t('page.video.needStartFrame'), {
        type: 'warning',
      });
      return false;
    }
    
    const projectLanguage = project.language || project.scriptData?.language || '中文';
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';

    if (inputs.invalidSingleFrame) {
      const keyframeModeLabel = usesReferenceImages
        ? t('page.videoModes.startFrameRefs')
        : selectedModelRouting.supportsEndFrame
          ? t('page.videoModes.startEnd')
          : t('page.videoModes.keyframe');
      showAlert(t('page.video.startFrameStillGrid', { keyframeModeLabel }), {
        type: 'warning',
      });
      return false;
    }
    const routedEndKeyframeId = routedFrames.endImage ? (eKf?.id || '') : '';

    if (routedFrames.ignoredEndFrame) {
      if (videoInputMode === 'storyboard-grid' && !!eKf?.imageUrl) {
        setToastMessage(t('page.video.ignoredEndFrameGrid'));
      } else {
        const modelName = selectedModelRouting.family === 'sora'
          ? 'Sora'
          : selectedModelRouting.family === 'doubao-task'
            ? 'Doubao Task'
            : selectedModel;
        setToastMessage(t('page.video.ignoredEndFrameModel', { modelName }));
      }
    }

    const resolvedVideoPrompt = resolveShotVideoPrompt(
      workingShot,
      selectedModel,
      projectLanguage,
      visualStyle,
      duration,
      isNineGridMode,
      routedFrames
    );
    const { videoPromptMode } = resolvedVideoPrompt;
    let { videoPrompt } = resolvedVideoPrompt;

    const inputPlan = options?.inputPlan || await prepareVideoInputPlan(workingShot, project.scriptData, inputs);
    if (inputPlan.invalidQ3Pair) {
      showAlert(t('video.plan.q3Pair'), { type: 'warning' });
      return false;
    }
    if (inputPlan.missingKlingReference) {
      showAlert(t('common:videoGateway.klingReferencesRequired'), { type: 'warning' });
      return false;
    }
    assertAutoProductionNotCancelled(options?.shouldCancel);
    const videoPromptLength = Array.from(videoPrompt).length;
    if (videoPromptLength > 5000) {
      const compressionResult = await compressPromptWithLLM({
        text: videoPrompt,
        maxChars: 4920,
        mode: 'video',
        timeoutMs: 300000,
      });
      if (compressionResult.compressed) {
        videoPrompt = compressionResult.text;
        setToastMessage(t('page.video.promptCompressed', {
          model: compressionResult.model,
          original: compressionResult.originalLength,
          final: compressionResult.finalLength,
        }));
      }
    }

    const selectedModelConfig = (getModelById(selectedModelInput) || getModelById(selectedModel)) as any;
    const viduReferenceBundle = inputPlan.bundle;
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
      supportsEndFrame: selectedModelRouting.supportsEndFrame,
      aspectRatio: effectiveAspectRatio,
      supportedAspectRatios: selectedModelConfig?.params?.supportedAspectRatios,
      duration,
      supportedDurations: selectedModelConfig?.params?.supportedDurations,
    });

    if (!preflightResult.canProceed) {
      showAlert(t('page.video.preflightFailed', { issues: formatLintIssues(preflightResult.issues) }), { type: 'warning' });
      return false;
    }

    const nonErrorIssues = preflightResult.issues.filter((issue) => issue.severity !== 'error');
    if (nonErrorIssues.length > 0) {
      setToastMessage(t('page.video.preflightNotice', { issues: formatLintIssues(nonErrorIssues) }));
    }
    
    assertAutoProductionNotCancelled(options?.shouldCancel);
    const intervalId = workingShot.interval?.id || generateId(`int-${shot.id}`);
    const intervalPromptVersions = updatePromptWithVersion(
      workingShot.interval?.videoPrompt,
      videoPrompt,
      workingShot.interval?.promptVersions,
      'ai-generated',
      `Generate video (${selectedModel})`
    );
    
    // 更新 shot 的 videoModel
    updateShot(shot.id, (s) => {
      const existingFailures = normalizeVideoDownloadFailures(
        s.interval?.videoDownloadFailures,
        s.interval?.videoDownloadFailure,
      );
      return {
        ...s,
        videoModel: selectedModel as any,
        interval: s.interval ? {
          ...s.interval,
          status: 'generating',
          error: undefined,
          videoPrompt,
          videoPromptMode,
          promptVersions: intervalPromptVersions,
          videoDownloadFailure: undefined,
          videoDownloadFailures: existingFailures.length > 0 ? existingFailures : undefined,
        } : {
          id: intervalId,
          startKeyframeId: sKf?.id || '',
          endKeyframeId: routedEndKeyframeId,
          duration: duration,
          motionStrength: 5,
          videoPrompt,
          videoPromptMode,
          promptVersions: intervalPromptVersions,
          status: 'generating'
        }
      };
    });
    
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
          effectiveAspectRatio,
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
          {
            episodeId: project.id,
            projectId: project.projectId,
            shotId: shot.id,
            previousVideoUrl: shot.interval?.videoUrl,
            shouldCancel: () => !stageActive.current || !!options?.shouldCancel?.(),
          }
        ),
        {
          projectId: project.projectId || project.id,
          episodeId: project.id,
          shotId: shot.id,
        }
      );

      updateShot(shot.id, (s) => {
        const previousUrl = s.interval?.videoUrl;
        const baseHistory = normalizeMediaHistory(s.interval?.videoUrlHistory);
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
                startKeyframeId: sKf?.id || '',
                endKeyframeId: routedEndKeyframeId,
                videoUrl: persistedVideoUrl,
                videoUrlHistory: finalizedHistory,
                videoDownloadFailure: currentFailure,
                videoDownloadFailures: nextFailures.length > 0 ? nextFailures : undefined,
                status: 'completed',
                videoPromptMode,
                promptVersions: intervalPromptVersions,
              }
            : {
                id: intervalId,
                startKeyframeId: sKf?.id || '',
                endKeyframeId: routedEndKeyframeId,
                duration: duration,
                motionStrength: 5,
                videoPrompt,
                videoPromptMode,
                promptVersions: intervalPromptVersions,
                videoUrl: persistedVideoUrl,
                videoUrlHistory: finalizedHistory,
                videoDownloadFailure: currentFailure,
                videoDownloadFailures: nextFailures.length > 0 ? nextFailures : undefined,
                status: 'completed',
              },
        };
      });
      if (videoDownloadFailure) {
        showAlert(t('studio:tasks.downloadFailed'), { type: 'warning' });
        return false;
      }
      showVideoBackupReminder();
      return true;
    } catch (e: any) {
      if (!stageActive.current) return false;
      console.error(e);
      const error = failureReason(e);
      updateShot(shot.id, (s) => ({
        ...s,
        interval: s.interval ? { ...s.interval, status: 'failed', error, videoPromptMode, promptVersions: intervalPromptVersions } : {
          id: intervalId,
          startKeyframeId: sKf?.id || '',
          endKeyframeId: routedEndKeyframeId,
          duration: duration,
          motionStrength: 5,
          videoPrompt,
          videoPromptMode,
          promptVersions: intervalPromptVersions,
          status: 'failed',
          error,
        }
      }));
      
      if (maybeHandleAccountSetupError(e)) return false;
      showAlert(t('page.video.generateFailed', { message: formatUserFriendlyError(e, t('page.errors.retryLater')) }), { type: 'error' });
      return false;
    }
  };

  /**
   * 使用视频历史版本
   */
  const handleUseVideoHistory = (shot: Shot, videoUrl: string) => {
    if (!videoUrl) return;
    updateShot(shot.id, (s) => {
      if (!s.interval) return s;
      const { nextCurrent, nextHistory } = swapMediaHistory(
        s.interval.videoUrl,
        s.interval.videoUrlHistory,
        videoUrl
      );
      const downloadFailures = normalizeVideoDownloadFailures(
        s.interval.videoDownloadFailures,
        s.interval.videoDownloadFailure,
      );
      return {
        ...s,
        interval: {
          ...s.interval,
          videoUrl: nextCurrent,
          error: undefined,
          videoUrlHistory: finalizeMediaHistory(nextHistory),
          videoDownloadFailure: getVideoDownloadFailureForUrl(
            downloadFailures,
            undefined,
            nextCurrent,
          ),
          videoDownloadFailures: downloadFailures.length > 0 ? downloadFailures : undefined,
          status: 'completed',
        },
      };
    });
  };

  /**
   * 生成镜头配音（旁白 / 对话）
   */
  const resolveDubbingLanguage = (): string =>
    project.contentBrief?.dubbingLanguage ||
    project.scriptData?.contentBrief?.dubbingLanguage ||
    seriesProject?.contentBrief?.dubbingLanguage ||
    project.language ||
    project.scriptData?.language ||
    '中文';

  const handleUpdateShotDubbing = (shotId: string, dubbing: ShotDubbing) => {
    updateShot(shotId, shot => ({ ...shot, dubbing: { ...shot.dubbing, ...dubbing } }));
  };

  const handleSaveVoiceDefaults = (defaults: EpisodeAudioDefaults) => {
    updateProject({ audioDefaults: defaults });
  };

  const handleGenerateDubbing = async (
    shot: Shot,
    mode: DubbingMode,
    text: string,
    modelId?: string,
    voice?: string,
    voiceSource?: DubbingVoiceSource
  ) => {
    const cleanText = (text || '').trim();
    if (!cleanText) {
      showAlert(mode === 'dialogue' ? t('page.dubbing.enterDialogue') : t('page.dubbing.enterNarration'), { type: 'warning' });
      return;
    }

    const selectedModelId = modelId || shot.dubbing?.modelId || getActiveAudioModel()?.id || 'gpt-audio-1.5';
    const resolvedVoiceSource =
      voiceSource || resolveVoiceWithSelection(projectRef.current, shot, { mode, modelId: selectedModelId, voice }).source;

    updateShot(shot.id, (s) => ({
      ...s,
      dubbing: {
        ...s.dubbing,
        mode,
        text: cleanText,
        modelId: selectedModelId,
        voice,
        voiceSource: resolvedVoiceSource,
        status: 'generating',
        error: undefined,
      },
    }));

    try {
      const result = await generateDubbingAudio({
        text: cleanText,
        mode,
        model: selectedModelId,
        voice,
        language:
          project.contentBrief?.dubbingLanguage ||
          project.scriptData?.contentBrief?.dubbingLanguage ||
          seriesProject?.contentBrief?.dubbingLanguage ||
          project.language ||
          project.scriptData?.language ||
          '中文',
      });

      updateShot(shot.id, (s) => ({
        ...s,
        dubbing: {
          ...s.dubbing,
          mode,
          text: cleanText,
          modelId: selectedModelId,
          voice: result.usedVoice,
          voiceSource: resolvedVoiceSource,
          outputFormat: result.usedFormat,
          transcript: result.transcript,
          audioUrl: result.audioDataUrl,
          status: 'completed',
          error: undefined,
          generatedAt: Date.now(),
        },
      }));

      logVoiceEvent('dubbing_single_generated', {
        shotId: shot.id,
        success: true,
        modelId: selectedModelId,
        voiceSource: resolvedVoiceSource,
        mode,
      });
      showAlert(t('page.dubbing.generateSuccess'), { type: 'success' });
    } catch (e: any) {
      console.error('配音生成失败:', e);

      updateShot(shot.id, (s) => ({
        ...s,
        dubbing: {
          ...s.dubbing,
          mode,
          text: cleanText,
          modelId: selectedModelId,
          voice,
          voiceSource: resolvedVoiceSource,
          status: 'failed',
          error: failureReason(e),
        },
      }));

      logVoiceEvent('dubbing_single_generated', {
        shotId: shot.id,
        success: false,
        modelId: selectedModelId,
        voiceSource: resolvedVoiceSource,
        mode,
      });

      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.dubbing.generateFailed', { message: formatUserFriendlyError(e, t('page.errors.retryLater')) }), { type: 'error' });
    }
  };

  /**
   * 复制上一镜头的结束帧
   */
  const handleCopyPreviousEndFrame = () => {
    if (activeShotIndex === 0 || !activeShot) return;
    
    const previousShot = project.shots[activeShotIndex - 1];
    const previousEndKf = previousShot?.keyframes?.find(k => k.type === 'end');
    
    if (!previousEndKf?.imageUrl) {
      showAlert(t('page.copyPreviousEndMissing'), { type: 'warning' });
      return;
    }
    
    const existingStartKf = activeShot.keyframes?.find(k => k.type === 'start');
    const newStartKfId = existingStartKf?.id || generateId(`kf-${activeShot.id}-start`);
    
    updateShot(activeShot.id, (s) => {
      return updateKeyframeInShot(
        s, 
        'start', 
        createKeyframe(newStartKfId, 'start', previousEndKf.visualPrompt, previousEndKf.imageUrl, 'completed')
      );
    });
  };

  /**
   * 复制下一镜头的起始帧到当前镜头的结束帧
   */
  const handleCopyNextStartFrame = () => {
    if (activeShotIndex >= project.shots.length - 1 || !activeShot) return;
    
    const nextShot = project.shots[activeShotIndex + 1];
    const nextStartKf = nextShot?.keyframes?.find(k => k.type === 'start');
    
    if (!nextStartKf?.imageUrl) {
      showAlert(t('page.copyNextStartMissing'), { type: 'warning' });
      return;
    }
    
    const existingEndKf = activeShot.keyframes?.find(k => k.type === 'end');
    const newEndKfId = existingEndKf?.id || generateId(`kf-${activeShot.id}-end`);
    
    updateShot(activeShot.id, (s) => {
      return updateKeyframeInShot(
        s, 
        'end', 
        createKeyframe(newEndKfId, 'end', nextStartKf.visualPrompt, nextStartKf.imageUrl, 'completed')
      );
    });
  };

  /**
   * 批量生成关键帧
   */
  const handleBatchGenerateImages = (batch: StartBatch) => {
    const ids = navigation.filtered.filter(({ state }) => acceptsStartBatch(state, batch)).map(({ shot }) => shot.id);
    if (!ids.length || batchProgress) return;
    showAlert(t(`page.batch.confirm.${batch}`, { count: ids.length }), {
      type: 'warning',
      showCancel: true,
      confirmText: batch === 'failed' ? t('keyframe.retry') : t('page.common.confirm'),
      cancelText: t('page.common.cancel'),
      onConfirm: () => { void executeBatchGenerate(ids, batch); },
    });
  };

  const executeBatchGenerate = async (ids: string[], batch: StartBatch) => {
    if (batchRunning.current) return;
    batchRunning.current = true;
    try {
      await runStartBatch(ids, batch);
    } finally {
      batchRunning.current = false;
      setBatchProgress(null);
      setQueuedStarts(new Set());
    }
  };

  const runStartBatch = async (ids: string[], batch: StartBatch) => {
    const shotsToProcess = projectRef.current.shots.filter((shot) =>
      ids.includes(shot.id) && acceptsStartBatch(getShotState(shot, fallbackVideoModelId), batch)
    );
    if (!shotsToProcess.length) return;
    const isRegenerate = batch !== 'missing';
    setQueuedStarts(new Set(shotsToProcess.map((shot) => shot.id)));
    setBatchProgress({ 
      current: 0, 
      total: shotsToProcess.length, 
      message: isRegenerate ? t('page.batch.progressRegenerate') : t('page.batch.progressGenerateMissing') 
    });
    let successCount = 0;
    let firstSuccessShotId: string | null = null;

    for (let i = 0; i < shotsToProcess.length; i++) {
      if (i > 0) await delay(DEFAULTS.batchGenerateDelay);
      if (!batchRunning.current) return;
      
      const shot = getShotById(shotsToProcess[i].id);
      setQueuedStarts((previous) => {
        const next = new Set(previous);
        next.delete(shotsToProcess[i].id);
        return next;
      });
      if (!shot || !acceptsStartBatch(getShotState(shot, fallbackVideoModelId), batch)) continue;
      setBatchProgress({ 
        current: i + 1, 
        total: shotsToProcess.length, 
        message: t('page.batch.progressShot', { current: i + 1, total: shotsToProcess.length }) 
      });
      
      try {
        let accountRequired = false;
        const success = await submitOnce(shot.id, () => handleGenerateKeyframe(shot, 'start', {
          notifyOnSuccess: false, shouldCancel: () => !batchRunning.current,
          onAccountRequired: () => { accountRequired = true; },
        }));
        if (accountRequired || !batchRunning.current) return;
        if (success) {
          successCount += 1;
          if (!firstSuccessShotId) {
            firstSuccessShotId = shot.id;
          }
        }
      } catch (e: any) {
        if (!batchRunning.current) return;
        console.error(`Failed to generate for shot ${shot.id}`, e);
        if (maybeHandleAccountSetupError(e)) return;
      }
    }

    if (shotsToProcess.length > 0) {
      notifyDirectorCompletion(
        t('page.notifications.batchStartFramesTitle'),
        t('page.notifications.batchStartFramesBody', { successCount, total: shotsToProcess.length }),
        'batch-start-keyframes'
      );

      if (successCount > 0) {
        const nextVideoShot =
          findFirstPendingVideoShot(projectRef.current.shots) ||
          shotsToProcess.find((shot: Shot) => shot.id === firstSuccessShotId);
        const nextShotLabel = nextVideoShot ? getShotDisplayName(nextVideoShot) : t('page.batch.nextShotFallback');

        showAlert(
          t('page.batch.completionMessage', {
            successCount,
            total: shotsToProcess.length,
            nextShotLabel,
          }),
          {
            title: t('page.batch.completionTitle'),
            type: 'success',
            showCancel: true,
            confirmText: nextVideoShot ? t('page.batch.goGenerateVideoForShot', { nextShotLabel }) : t('page.batch.goGenerateVideo'),
            cancelText: t('page.common.later'),
            onConfirm: () => handleContinueToVideo(nextVideoShot),
          }
        );
      }
    }
  };

  /**
   * 保存编辑内容
   */
  const handleSaveEdit = () => {
    if (!editModal || !activeShot) return;
    
    switch (editModal.type) {
      case 'action':
        updateShot(activeShot.id, (s) => invalidateAutoVideoPrompt({ ...s, actionSummary: editModal.value }));
        break;
      case 'dialogue':
        updateShot(activeShot.id, (s) => invalidateAutoVideoPrompt({
          ...s,
          dialogue: editModal.value.trim() || undefined
        }));
        break;
      case 'keyframe':
        updateShot(activeShot.id, (s) => ({
          ...s,
          keyframes: s.keyframes?.map((kf) => {
            if (kf.type !== editModal.frameType) return kf;
            return {
              ...kf,
              visualPrompt: editModal.value,
              promptVersions: updatePromptWithVersion(
                kf.visualPrompt,
                editModal.value,
                kf.promptVersions,
                'manual-edit',
                `Manual ${kf.type} keyframe edit`
              ),
            };
          }) || []
        }));
        break;
      case 'video':
        updateShot(activeShot.id, (s) => {
          const existingInterval = s.interval;
          return {
            ...s,
            interval: existingInterval ? {
              ...existingInterval,
              videoPrompt: editModal.value,
              videoPromptMode: 'manual',
              promptVersions: updatePromptWithVersion(
                existingInterval.videoPrompt,
                editModal.value,
                existingInterval.promptVersions,
                'manual-edit',
                'Manual video prompt edit'
              ),
            } : {
              id: generateId(`int-${s.id}`),
              startKeyframeId: s.keyframes?.find((kf) => kf.type === 'start')?.id || '',
              endKeyframeId: s.keyframes?.find((kf) => kf.type === 'end')?.id || '',
              duration: getModelDefaultDuration(s.videoModel || fallbackVideoModelId),
              motionStrength: 5,
              videoPrompt: editModal.value,
              videoPromptMode: 'manual',
              promptVersions: updatePromptWithVersion(
                undefined,
                editModal.value,
                undefined,
                'manual-edit',
                'Manual video prompt edit'
              ),
              status: 'pending',
            }
          };
        });
        break;
    }
    
    setEditModal(null);
  };

  /**
   * AI生成动作建议
   */
  const handleGenerateAIAction = async () => {
    if (!activeShot) return;
    
    const startKf = activeShot.keyframes?.find(k => k.type === 'start');
    const endKf = activeShot.keyframes?.find(k => k.type === 'end');
    
    // 检查是否有首帧和尾帧
    if (!startKf?.visualPrompt && !endKf?.visualPrompt) {
      showAlert(t('page.aiAction.needPrompts'), { type: 'warning' });
      return;
    }
    
    setIsAIGenerating(true);
    
    try {
      const startPrompt = startKf?.visualPrompt || activeShot.actionSummary || '未定义的起始场景';
      const endPrompt = endKf?.visualPrompt || activeShot.actionSummary || '未定义的结束场景';
      const cameraMovement = activeShot.cameraMovement || '平移';
      const modelDuration = getModelDefaultDuration(activeShot.videoModel || fallbackVideoModelId);
      const planningDuration = Number(project.scriptData?.planningShotDuration) || modelDuration;
      const targetDurationSeconds = Math.max(1, Number(activeShot.interval?.duration) || planningDuration);
      
      const aiInstruction =
        editModal && editModal.type === 'action'
          ? editModal.aiInstruction?.trim()
          : undefined;

      const suggestion = await generateActionSuggestion(
        startPrompt,
        endPrompt,
        cameraMovement,
        aiInstruction,
        undefined,
        targetDurationSeconds,
        promptTemplates
      );
      
      // 更新编辑框的内容
      if (editModal && editModal.type === 'action') {
        setEditModal({ ...editModal, value: suggestion });
      }
    } catch (e: any) {
      console.error('AI动作生成失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.aiAction.failed', { message: e.message }), { type: 'error' });
    } finally {
      setIsAIGenerating(false);
    }
  };

  /**
   * AI优化关键帧提示词（单个）
   */
  const handleOptimizeKeyframeWithAI = async (type: 'start' | 'end') => {
    if (!activeShot) return;
    
    const scene = project.scriptData?.scenes.find(s => String(s.id) === String(activeShot.sceneId));
    if (!scene) {
      showAlert(t('page.sceneMissing'), { type: 'warning' });
      return false;
    }
    
    setIsAIGenerating(true);
    
    try {
      // 获取角色信息
      const characterNames: string[] = [];
      if (activeShot.characters && project.scriptData?.characters) {
        activeShot.characters.forEach(charId => {
          const char = project.scriptData?.characters.find(c => String(c.id) === String(charId));
          if (char) characterNames.push(char.name);
        });
      }
      
      const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
      const actionSummary = activeShot.actionSummary || '未定义的动作';
      const cameraMovement = activeShot.cameraMovement || '平移';
      
      const optimizedPrompt = await optimizeKeyframePrompt(
        type,
        actionSummary,
        cameraMovement,
        {
          location: scene.location,
          time: scene.time,
          atmosphere: scene.atmosphere
        },
        characterNames,
        visualStyle,
        undefined,
        promptTemplates
      );
      
      // 更新关键帧的visualPrompt
      const existingKf = activeShot.keyframes?.find(k => k.type === type);
      const kfId = existingKf?.id || generateId(`kf-${activeShot.id}-${type}`);
      
      updateShot(activeShot.id, (s) => {
        return updateKeyframeInShot(
          s,
          type,
          createKeyframe(kfId, type, optimizedPrompt, existingKf?.imageUrl, existingKf?.status || 'pending')
        );
      });
      
      showAlert(t('page.optimize.singleSuccess', { frameLabel: getFrameLabel(type) }), { type: 'success' });
    } catch (e: any) {
      console.error('AI优化失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.optimize.failed', { message: e.message }), { type: 'error' });
    } finally {
      setIsAIGenerating(false);
    }
  };

  /**
   * AI一次性优化起始帧和结束帧（推荐）
   */
  const handleOptimizeBothKeyframes = async () => {
    if (!activeShot) return;
    
    const scene = project.scriptData?.scenes.find(s => String(s.id) === String(activeShot.sceneId));
      if (!scene) {
        showAlert(t('page.sceneMissing'), { type: 'warning' });
        return false;
      }
    
    setIsAIGenerating(true);
    
    try {
      // 获取角色信息
      const characterNames: string[] = [];
      if (activeShot.characters && project.scriptData?.characters) {
        activeShot.characters.forEach(charId => {
          const char = project.scriptData?.characters.find(c => String(c.id) === String(charId));
          if (char) characterNames.push(char.name);
        });
      }
      
      const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
      const actionSummary = activeShot.actionSummary || '未定义的动作';
      const cameraMovement = activeShot.cameraMovement || '平移';
      
      const result = await optimizeBothKeyframes(
        actionSummary,
        cameraMovement,
        {
          location: scene.location,
          time: scene.time,
          atmosphere: scene.atmosphere
        },
        characterNames,
        visualStyle,
        undefined,
        promptTemplates
      );
      
      // 同时更新起始帧和结束帧
      const startKf = activeShot.keyframes?.find(k => k.type === 'start');
      const endKf = activeShot.keyframes?.find(k => k.type === 'end');
      const startKfId = startKf?.id || generateId(`kf-${activeShot.id}-start`);
      const endKfId = endKf?.id || generateId(`kf-${activeShot.id}-end`);
      
      updateShot(activeShot.id, (s) => {
        let updated = updateKeyframeInShot(
          s,
          'start',
          createKeyframe(startKfId, 'start', result.startPrompt, startKf?.imageUrl, startKf?.status || 'pending')
        );
        updated = updateKeyframeInShot(
          updated,
          'end',
          createKeyframe(endKfId, 'end', result.endPrompt, endKf?.imageUrl, endKf?.status || 'pending')
        );
        return updated;
      });
      
      showAlert(t('page.optimize.bothSuccess'), { type: 'success' });
    } catch (e: any) {
      console.error('AI优化失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.optimize.failed', { message: e.message }), { type: 'error' });
    } finally {
      setIsAIGenerating(false);
    }
  };

  /**
   * AI拆分镜头
   * 将单个镜头拆分为多个细致的子镜头（按景别和视角）
   */
  const handleSplitShot = async (shot: Shot, requestedSplitCount?: number) => {
    if (!shot) return;
    const desiredSubShotCount = normalizeSplitShotCount(requestedSplitCount ?? shot.splitShotCount);
    
    // 弹出确认提示，告知用户拆分的含义
    showAlert(
      t('page.split.confirmMessage', { count: desiredSubShotCount }),
      {
        title: t('page.split.title'),
        type: 'warning',
        showCancel: true,
        confirmText: t('page.split.confirmAction'),
        cancelText: t('page.common.cancel'),
        onConfirm: () => executeSplitShot(shot, desiredSubShotCount),
      }
    );
  };

  /** 执行AI拆分镜头的实际逻辑 */
  const executeSplitShot = async (shot: Shot, requestedSplitCount?: number) => {
    const desiredSubShotCount = normalizeSplitShotCount(requestedSplitCount ?? shot.splitShotCount);
    // 1. 获取场景信息
    const scene = findSceneByIdCompat(project.scriptData?.scenes, shot.sceneId);
    if (!scene) {
      showAlert(t('page.sceneMissing'), { type: 'warning' });
      return false;
    }
    
    // 2. 获取角色名称
    const characterNames: string[] = [];
    if (shot.characters && project.scriptData?.characters) {
      shot.characters.forEach(charId => {
        const char = project.scriptData?.characters.find(c => String(c.id) === String(charId));
        if (char) characterNames.push(char.name);
      });
    }
    
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
    const shotGenerationModel = project.shotGenerationModel || DEFAULT_CHAT_MODEL_ID;
    
    // 3. 调用AI拆分
    setIsSplittingShot(true);
    
    try {
      const subShotsData = await splitShotIntoSubShots(
        shot,
        {
          location: scene.location,
          time: scene.time,
          atmosphere: scene.atmosphere
        },
        characterNames,
        visualStyle,
        shotGenerationModel,
        promptTemplates,
        { desiredSubShotCount }
      );
      
      // 4. 生成子镜头对象
      const subShotIds = generateSubShotIds(shot.id, subShotsData.subShots.length);
      const subShots = subShotsData.subShots.map((data, idx) => 
        createSubShotPreservingDialogue(shot, data, subShotIds[idx])
      );
      
      // 5. 替换原镜头
      updateProject((prevProject: WorkspaceEpisode) => withDestructiveApproval({
        ...prevProject,
        shots: replaceShotWithSubShots(prevProject.shots, shot.id, subShots)
          .map((nextShot) => applyShotQuality(nextShot, prevProject.scriptData))
      }, 'shot-execution-split-shot'));
      
      // 6. 关闭工作台，显示成功提示
      navigation.showGrid(subShotIds[0]);
      const dialogueAudit = subShotsData.dialogueAudit;
      const repairedShotNumber = typeof dialogueAudit?.repairedShotIndex === 'number'
        ? dialogueAudit.repairedShotIndex + 1
        : null;
      const splitAlertResult = (() => {
        if (dialogueAudit?.repairApplied) {
          return {
            message: t('page.split.successRepaired', { count: subShots.length, repairedIndex: repairedShotNumber || 1 }),
            type: 'warning' as const,
          };
        }
        if (dialogueAudit?.hadOriginalDialogue) {
          return {
            message: t('page.split.successWithDialogueAudit', { count: subShots.length }),
            type: 'success' as const,
          };
        }
        return {
          message: t('page.split.success', { count: subShots.length }),
          type: 'success' as const,
        };
      })();
      showAlert(splitAlertResult.message, { type: splitAlertResult.type });
      return;
    } catch (e: any) {
      console.error('镜头拆分失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.split.failed', { message: e.message }), { type: 'error' });
    } finally {
      setIsSplittingShot(false);
    }
  };

  /**
   * 九宫格分镜预览 - 第一步：生成镜头描述
   * 使用 AI 将镜头拆分为网格视角描述（4/6/9），等待用户确认/编辑后再生成图片
   */
  const handleGenerateNineGrid = async (
    shot: Shot,
    panelCount?: StoryboardGridPanelCount,
    options?: { showPreview?: boolean; notifyOnSuccess?: boolean }
  ): Promise<boolean> => {
    if (!shot) return false;
    const layout = resolveStoryboardGridLayout(
      panelCount ?? shot.nineGrid?.layout?.panelCount,
      undefined,
      keyframeAspectRatio
    );
    
    // 1. 获取场景信息
    const scene = findSceneByIdCompat(project.scriptData?.scenes, shot.sceneId);
    if (!scene) {
      showAlert(t('page.sceneMissing'), { type: 'warning' });
      return false;
    }
    
    // 2. 获取角色名称
    const characterNames: string[] = [];
    if (shot.characters && project.scriptData?.characters) {
      shot.characters.forEach(charId => {
        const char = project.scriptData?.characters.find(c => String(c.id) === String(charId));
        if (char) characterNames.push(char.name);
      });
    }
    
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
    const shotGenerationModel = project.shotGenerationModel || DEFAULT_CHAT_MODEL_ID;
    
    // 3. 显示弹窗并设置生成状态（仅生成面板描述）
    if (options?.showPreview !== false) {
      setShowNineGrid(true);
    }
    updateShot(shot.id, (s) => {
      const previousNineGrid = s.nineGrid;
      const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
      return {
        ...s,
        nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
          panels: previousLayoutSnapshot?.panels || [],
          layout: {
            panelCount: layout.panelCount,
            rows: layout.rows,
            cols: layout.cols,
          },
          imageUrl: previousLayoutSnapshot?.imageUrl,
          imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
          prompt: previousLayoutSnapshot?.prompt,
          status: 'generating_panels' as const
        })
      };
    });
    
    try {
      // 4. 调用 AI 拆分镜头为网格视角（仅文字描述，不生成图片）
      const visualContext = getShotVisualStyleContext(shot, project.scriptData, seriesProject?.worldview);
      const panels = await generateNineGridPanels(
        shot.actionSummary,
        shot.cameraMovement,
        {
          location: scene.location,
          time: scene.time,
          atmosphere: scene.atmosphere
        },
        characterNames,
        visualStyle,
        shotGenerationModel,
        layout.panelCount,
        keyframeAspectRatio,
        promptTemplates,
        visualContext
      );
      
      // 5. 更新状态为 panels_ready，等待用户确认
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
            status: 'panels_ready' as const
          })
        };
      });
      
      if (options?.notifyOnSuccess !== false) {
        showAlert(t('page.nineGrid.panelsGenerated', { count: layout.panelCount }), { type: 'success' });
        notifyDirectorCompletion(
          t('page.notifications.nineGridPanelsReadyTitle', {
            gridName: getGridLayoutLabel(layout.panelCount),
            shotName: getShotDisplayName(shot),
          }),
          t('page.notifications.nineGridPanelsReadyBody'),
          `nine-grid-panels-${shot.id}`
        );
      }
      return true;
      
    } catch (e: any) {
      console.error('网格镜头描述生成失败:', e);
      updateShot(shot.id, (s) => {
        const previousNineGrid = s.nineGrid;
        const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
        return {
          ...s,
          nineGrid: { ...mergeNineGridLayoutVariant(previousNineGrid, {
            panels: previousLayoutSnapshot?.panels || [],
            layout: previousLayoutSnapshot?.layout || {
              panelCount: layout.panelCount,
              rows: layout.rows,
              cols: layout.cols,
            },
            imageUrl: previousLayoutSnapshot?.imageUrl,
            imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
            prompt: previousLayoutSnapshot?.prompt,
            status: 'failed' as const
          }), error: failureReason(e) }
        };
      });
      
      if (maybeHandleAccountSetupError(e)) return false;
      showAlert(t('page.nineGrid.panelGenerationFailed', { message: e.message }), { type: 'error' });
      return false;
    }
  };

  /**
   * 九宫格分镜预览 - 第二步：确认并生成图片
   * 用户确认/编辑完面板描述后，调用图片生成 API 生成九宫格图片
   */
  const getShotById = (shotId: string): Shot | undefined =>
    projectRef.current.shots.find(s => s.id === shotId);

  const assertAutoProductionNotCancelled = (shouldCancel?: () => boolean) => {
    if (!stageActive.current || shouldCancel?.()) {
      throw new Error(AUTO_PRODUCTION_CANCELLED);
    }
  };

  const waitForShotState = async (
    shotId: string,
    predicate: (shot: Shot | undefined) => boolean,
    options?: { timeoutMs?: number; intervalMs?: number; shouldCancel?: () => boolean }
  ): Promise<Shot | undefined> => {
    const timeoutMs = options?.timeoutMs ?? 20000;
    const intervalMs = options?.intervalMs ?? 200;
    const startTime = Date.now();
    let latestShot = getShotById(shotId);

    while (!predicate(latestShot)) {
      assertAutoProductionNotCancelled(options?.shouldCancel);
      if (!latestShot || Date.now() - startTime >= timeoutMs) return undefined;

      await delay(intervalMs);
      latestShot = getShotById(shotId);
    }

    return latestShot;
  };

  const handleConfirmNineGridPanels = async (
    shotId: string,
    confirmedPanels: NineGridPanel[],
    options?: { notifyOnSuccess?: boolean; shouldCancel?: () => boolean }
  ): Promise<boolean> => {
    const shot = getShotById(shotId);
    if (!shot) return false;
    const layout = resolveStoryboardGridLayout(
      shot.nineGrid?.layout?.panelCount,
      confirmedPanels.length,
      keyframeAspectRatio
    );

    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
    let optimizedNineGridPrompt = '';

    // 1. 更新面板数据并设置生成图片状态
    updateShot(shotId, (s) => {
      const previousNineGrid = s.nineGrid;
      const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
      return {
        ...s,
        nineGrid: mergeNineGridLayoutVariant(previousNineGrid, {
          panels: confirmedPanels,
          layout: {
            panelCount: layout.panelCount,
            rows: layout.rows,
            cols: layout.cols,
          },
          imageUrl: previousLayoutSnapshot?.imageUrl,
          imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
          prompt: previousLayoutSnapshot?.prompt,
          status: 'generating_image' as const
        })
      };
    });

    try {
      // 2. 基于最新 shot 快照收集参考图片，避免重试时引用过期闭包数据
      const refResult = getRefImagesForShot(shot, project.scriptData);
      const dedupedRefCount = new Set(
        refResult.images.map((img) => String(img || '').trim()).filter(Boolean)
      ).size;
      if (dedupedRefCount > 5) {
        setToastMessage(t('page.nineGrid.referenceLimitToast', { count: dedupedRefCount }));
      }
      const preparedReferencePack = await prepareShotReferencePackForGeneration(refResult.entries, {
        maxReferenceImages: 5,
        reservedReferenceSlots: 1,
        alwaysCompositeTypes: MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
      });
      if (preparedReferencePack.usedCharacterPanorama) {
        const trimNote =
          preparedReferencePack.requestedReferenceCount > preparedReferencePack.maxReferenceImages
            ? t('page.nineGrid.referenceTrimNote', { count: preparedReferencePack.effectiveReferenceCount })
            : '';
        setToastMessage(
          t('page.nineGrid.characterPanoramaToast', {
            count: preparedReferencePack.stitchedCharacterCount,
            trimNote,
          })
        );
      }
      const preparedReferencePackMessage = describePreparedShotReferencePack(preparedReferencePack);
      if (preparedReferencePackMessage) {
        setToastMessage(preparedReferencePackMessage);
      }
      if (preparedReferencePack.boundedReferenceImages.length === 0) {
        console.warn(`[NineGrid] shot=${shotId} 没有可用参考图，将仅按文案生成。`);
      }

      // 3. 生成九宫格图片
      const visualContext = getShotVisualStyleContext(shot, project.scriptData, seriesProject?.worldview);
      assertAutoProductionNotCancelled(options?.shouldCancel);
      const imageUrl = await generateNineGridImage(
        confirmedPanels,
        preparedReferencePack.boundedReferenceImages,
        visualStyle,
        keyframeAspectRatio,
        {
          hasTurnaround: preparedReferencePack.hasTurnaround,
          panelCount: layout.panelCount,
          promptTemplates,
          visualContext,
          referenceAnnotations: preparedReferencePack.referenceAnnotations,
          onAutoOptimizedPrompt: (optimizedPrompt) => {
            optimizedNineGridPrompt = String(optimizedPrompt || '').trim();
          },
        }
      );

      // 4. 更新状态为完成
      updateShot(shotId, (s) => {
        const previousImageUrl = s.nineGrid?.imageUrl;
        const baseHistory = normalizeMediaHistory(s.nineGrid?.imageUrlHistory);
        const nextHistory =
          previousImageUrl && previousImageUrl !== imageUrl
            ? pushMediaHistory(baseHistory, previousImageUrl)
            : baseHistory;
        const nextShot = {
          ...s,
          nineGrid: mergeNineGridLayoutVariant(s.nineGrid, {
            panels: confirmedPanels,
            layout: {
              panelCount: layout.panelCount,
              rows: layout.rows,
              cols: layout.cols,
            },
            imageUrl,
            imageUrlHistory: finalizeMediaHistory(nextHistory),
            prompt: optimizedNineGridPrompt || `${layout.label} Storyboard - ${shot.actionSummary}`,
            status: 'completed' as const
          })
        };
        return syncShotStoryboardGridStartFrame(
          nextShot,
          imageUrl,
          keyframeAspectRatio,
          {
            previousGridImageUrl: previousImageUrl,
            force: nextShot.videoInputMode === 'storyboard-grid',
          }
        );
      });

      if (options?.notifyOnSuccess !== false) {
        showAlert(t('page.nineGrid.imageGenerated', { gridName: getGridLayoutLabel(layout.panelCount) }), { type: 'success' });
        notifyDirectorCompletion(
          t('page.notifications.nineGridImageReadyTitle', {
            gridName: getGridLayoutLabel(layout.panelCount),
            shotName: getShotDisplayName(shot),
          }),
          t('page.notifications.nineGridImageReadyBody'),
          `nine-grid-image-${shotId}`
        );
      }
      return true;

    } catch (e: any) {
      if (e?.message === AUTO_PRODUCTION_CANCELLED) {
        updateShot(shotId, (current) => ({ ...current, nineGrid: shot.nineGrid }));
        throw e;
      }
      console.error('网格分镜图片生成失败:', e);
      updateShot(shotId, (s) => {
        const previousNineGrid = s.nineGrid;
        const previousLayoutSnapshot = getNineGridLayoutVariant(previousNineGrid, layout.panelCount);
        return {
          ...s,
          nineGrid: { ...mergeNineGridLayoutVariant(previousNineGrid, {
            panels: confirmedPanels,
            layout: {
              panelCount: layout.panelCount,
              rows: layout.rows,
              cols: layout.cols,
            },
            imageUrl: previousLayoutSnapshot?.imageUrl,
            imageUrlHistory: previousLayoutSnapshot?.imageUrlHistory,
            prompt: optimizedNineGridPrompt || previousLayoutSnapshot?.prompt,
            status: 'failed' as const
          }), error: failureReason(e) }
        };
      });

      if (maybeHandleAccountSetupError(e)) return false;
      showAlert(t('page.nineGrid.imageGenerationFailed', { message: formatUserFriendlyError(e, t('page.errors.imageGenerationFailed')) }), { type: 'error' });
      return false;
    }
  };

  /**
   * 九宫格分镜预览 - 仅重新生成图片（保留已有的面板描述文案）
   * 当用户对文案满意但图片效果不好时使用
   */
  const handleRegenerateNineGridImage = async () => {
    if (!activeShot || !activeShot.nineGrid?.panels || activeShot.nineGrid.panels.length === 0) return;
    
    // 直接使用已有的面板描述重新生成图片
    await handleConfirmNineGridPanels(activeShot.id, activeShot.nineGrid.panels);
  };

  /**
   * 九宫格分镜预览 - 更新单个面板描述（用户在弹窗中编辑）
   */
  const handleUseNineGridHistory = (imageUrl: string) => {
    if (!activeShot || !imageUrl) return;

    updateShot(activeShot.id, (s) => {
      if (!s.nineGrid) return s;
      const { nextCurrent, nextHistory } = swapMediaHistory(
        s.nineGrid.imageUrl,
        s.nineGrid.imageUrlHistory,
        imageUrl
      );
      const nextShot = {
        ...s,
        nineGrid: mergeNineGridLayoutVariant(s.nineGrid, {
          ...s.nineGrid,
          imageUrl: nextCurrent,
          imageUrlHistory: finalizeMediaHistory(nextHistory),
          status: 'completed',
        }),
      };
      return syncShotStoryboardGridStartFrame(
        nextShot,
        nextCurrent,
        keyframeAspectRatio,
        {
          previousGridImageUrl: s.nineGrid.imageUrl,
          force: nextShot.videoInputMode === 'storyboard-grid',
        }
      );
    });

    showAlert(t('page.nineGrid.historyRestored'), { type: 'success' });
  };

  const handleUpdateNineGridPanel = (index: number, updatedPanel: Partial<NineGridPanel>) => {
    if (!activeShot || !activeShot.nineGrid) return;
    
    updateShot(activeShot.id, (s) => {
      if (!s.nineGrid) return s;
      const newPanels = [...s.nineGrid.panels];
      const nextPanel: NineGridPanel = { ...newPanels[index], ...updatedPanel };
      if (
        typeof updatedPanel.description === 'string' &&
        updatedPanel.description.trim() !== String(newPanels[index]?.description || '').trim() &&
        updatedPanel.descriptionZh === undefined
      ) {
        nextPanel.descriptionZh = undefined;
      }
      newPanels[index] = nextPanel;
      const nextNineGrid = {
        ...s.nineGrid,
        panels: newPanels
      };
      return {
        ...s,
        nineGrid: mergeNineGridLayoutVariant(s.nineGrid, nextNineGrid)
      };
    });
  };

  /**
   * 九宫格分镜预览 - 英文描述翻译为中文展示（不替换英文原文）
   */
  const handleTranslateNineGridPanels = async () => {
    if (!activeShot?.nineGrid?.panels?.length) return;
    const model = project.shotGenerationModel || DEFAULT_CHAT_MODEL_ID;
    setIsNineGridTranslating(true);
    try {
      const translations = await translateNineGridPanels(activeShot.nineGrid.panels, model, promptTemplates);
      const translationMap = new Map<number, string>(
        translations.map((item) => [item.index, item.descriptionZh])
      );

      updateShot(activeShot.id, (s) => {
        if (!s.nineGrid) return s;
        const nextNineGrid = {
          ...s.nineGrid,
          panels: s.nineGrid.panels.map((panel) => ({
            ...panel,
            descriptionZh: translationMap.get(panel.index) || panel.descriptionZh,
          })),
        };
        return {
          ...s,
          nineGrid: mergeNineGridLayoutVariant(s.nineGrid, nextNineGrid),
        };
      });

      showAlert(t('page.nineGrid.translationSuccess'), { type: 'success' });
    } catch (e: any) {
      console.error('九宫格翻译失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.nineGrid.translationFailed', { message: formatUserFriendlyError(e, t('page.nineGrid.translationFailedFallback')) }), { type: 'error' });
    } finally {
      setIsNineGridTranslating(false);
    }
  };

  /**
   * 九宫格分镜预览 - 按用户要求 AI 改写分镜文案
   */
  const handleReviseNineGridPanels = async (instruction: string) => {
    if (!activeShot?.nineGrid?.panels?.length) return;
    const normalizedInstruction = String(instruction || '').trim();
    if (!normalizedInstruction) {
      showAlert(t('page.nineGrid.reviseInstructionRequired'), { type: 'warning' });
      return;
    }

    const model = project.shotGenerationModel || DEFAULT_CHAT_MODEL_ID;
    const scene = project.scriptData?.scenes.find(s => String(s.id) === String(activeShot.sceneId));
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';

    setIsNineGridRevising(true);
    try {
      const revisedPanels = await reviseNineGridPanelsByInstruction(
        activeShot.nineGrid.panels,
        normalizedInstruction,
        {
          actionSummary: activeShot.actionSummary,
          cameraMovement: activeShot.cameraMovement,
          visualStyle,
          sceneInfo: scene
            ? {
                location: scene.location,
                time: scene.time,
                atmosphere: scene.atmosphere,
              }
            : undefined,
        },
        model,
        promptTemplates
      );

      updateShot(activeShot.id, (s) => {
        if (!s.nineGrid) return s;
        const nextNineGrid = {
          ...s.nineGrid,
          panels: revisedPanels.map((panel) => ({ ...panel, descriptionZh: undefined })),
          status: 'panels_ready' as const,
        };
        return {
          ...s,
          nineGrid: mergeNineGridLayoutVariant(s.nineGrid, nextNineGrid),
        };
      });

      showAlert(t('page.nineGrid.reviseSuccess'), { type: 'success' });
    } catch (e: any) {
      console.error('九宫格改写失败:', e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('page.nineGrid.reviseFailed', { message: formatUserFriendlyError(e, t('page.nineGrid.reviseFailedFallback')) }), { type: 'error' });
    } finally {
      setIsNineGridRevising(false);
    }
  };

  /**
   * 九宫格分镜预览 - 选择面板
   * 从九宫格图片中裁剪选中的面板，直接作为首帧使用（九宫格与首帧是替代关系）
   */
  const handleSelectNineGridPanel = async (panel: NineGridPanel) => {
    if (!activeShot || !activeShot.nineGrid?.imageUrl) return;
    
    const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
    
    // 1. 构建首帧提示词（保留视角信息，方便后续重新生成）
    const shotPropsInfo = getPropsInfoForShot(activeShot, project.scriptData);
    const prompt = buildPromptFromNineGridPanel(
      panel,
      activeShot.actionSummary,
      visualStyle,
      activeShot.cameraMovement,
      shotPropsInfo,
      activeShot.nineGrid?.layout,
      promptTemplates
    );
    
    const existingKf = activeShot.keyframes?.find(k => k.type === 'start');
    const kfId = existingKf?.id || generateId(`kf-${activeShot.id}-start`);
    
    try {
      // 2. 从九宫格图片中裁剪出选中的面板
      const croppedImageUrl = await cropPanelFromNineGrid(
        activeShot.nineGrid.imageUrl,
        panel.index,
        activeShot.nineGrid?.layout
      );
      
      // 3. 将裁剪后的图片直接设为首帧（九宫格与首帧是替代关系）
      updateShot(activeShot.id, (s) => {
        return updateKeyframeInShot(
          {
            ...s,
            // 选择某一格后，视频必须读取裁剪后的单独首帧，不能继续读取九宫格整图。
            videoInputMode: 'keyframes',
          },
          'start',
          createKeyframe(kfId, 'start', prompt, croppedImageUrl, 'completed')
        );
      });
      
      // 4. 关闭弹窗
      setShowNineGrid(false);
      showAlert(t('page.nineGrid.panelSelectedAsStartFrame', { shotSize: panel.shotSize, cameraAngle: panel.cameraAngle }), { type: 'success' });
    } catch (e: any) {
      console.error('裁剪九宫格面板失败:', e);
      showAlert(t('page.nineGrid.cropFailed', { message: e.message }), { type: 'error' });
    }
  };

  /**
   * 九宫格分镜预览 - 整张图直接用作首帧
   */
  const applyWholeNineGridAsFrame = (
    shotId: string,
    options?: { notifyOnSuccess?: boolean; closePreview?: boolean }
  ): boolean => {
    const shot = getShotById(shotId);
    if (!shot || !shot.nineGrid?.imageUrl) return false;

    updateShot(shot.id, (s) => syncShotStoryboardGridStartFrame(
      {
        ...s,
        // 用户明确选择整张九宫格时，切换到九宫格输入模式。
        videoInputMode: 'storyboard-grid',
      },
      shot.nineGrid!.imageUrl!,
      keyframeAspectRatio,
      { force: true }
    ));

    if (options?.closePreview !== false) {
      setShowNineGrid(false);
    }
    if (options?.notifyOnSuccess !== false) {
      showAlert(t('page.nineGrid.wholeGridAsStartFrame'), { type: 'success' });
    }
    return true;
  };

  const handleUseWholeNineGridAsFrame = () => {
    if (!activeShot) return;
    applyWholeNineGridAsFrame(activeShot.id, {
      notifyOnSuccess: true,
      closePreview: true,
    });
  };

  const handleShowNineGridPreview = (panelCount?: StoryboardGridPanelCount) => {
    if (activeShot && panelCount) {
      updateShot(activeShot.id, (shotState) => ({
        ...shotState,
        nineGrid: activateNineGridLayoutVariant(shotState.nineGrid, panelCount),
      }));
    }
    setShowNineGrid(true);
  };

  const handleVideoInputModeChange = (mode: 'keyframes' | 'storyboard-grid') => {
    if (!activeShot) return;

    updateShot(activeShot.id, (s) => {
      const modeShot = {
        ...s,
        videoInputMode: mode,
      };

      if (mode === 'keyframes') {
        return restoreSingleStartFrameFromHistory(modeShot);
      }

      return syncShotStoryboardGridStartFrame(
        modeShot,
        s.nineGrid?.imageUrl,
        keyframeAspectRatio,
        { force: true }
      );
    });
  };

  const runAutoShotPlan = async (
    shotPlan: AutoProductionShotPlan,
    options?: { aspectRatio?: AspectRatio; shouldCancel?: () => boolean }
  ): Promise<boolean> => {
    assertAutoProductionNotCancelled(options?.shouldCancel);
    const currentShot = getShotById(shotPlan.shotId);
    if (!currentShot) return false;
    if (currentShot.interval?.videoUrl) return true;
    if (batchRunning.current || hasUnresolvedVideo(project.id, shotPlan.shotId)) return false;
    return submitOnce(shotPlan.shotId, () => executeAutoShotPlan(shotPlan, options));
  };

  const executeAutoShotPlan = async (
    shotPlan: AutoProductionShotPlan,
    options?: { aspectRatio?: AspectRatio; shouldCancel?: () => boolean }
  ): Promise<boolean> => {
    navigation.select(shotPlan.shotId);
    updateShot(shotPlan.shotId, (shot) => ({
      ...shot,
      videoModel: shotPlan.modelId as any,
      videoInputMode: shotPlan.mode,
    }));

    let latestShot = await waitForShotState(shotPlan.shotId, (shot) =>
      shot?.videoModel === shotPlan.modelId && shot.videoInputMode === shotPlan.mode, {
      shouldCancel: options?.shouldCancel,
    });
    if (!latestShot) return false;
    if (latestShot.interval?.videoUrl) return true;
    const shotModelRouting = resolveVideoModelRouting(shotPlan.modelId);

    if (shotPlan.mode === 'storyboard-grid') {
      const desiredPanelCount = shotPlan.panelCount;
      const existingPanelCount =
        latestShot.nineGrid?.layout?.panelCount || latestShot.nineGrid?.panels?.length;
      const reusableGridSnapshot = desiredPanelCount
        ? getNineGridLayoutVariant(latestShot.nineGrid, desiredPanelCount)
        : undefined;
      const hasReusableGrid = Boolean(reusableGridSnapshot?.imageUrl);
      const needsStoryboardRefresh =
        !!desiredPanelCount && existingPanelCount !== desiredPanelCount && !hasReusableGrid;

      if (desiredPanelCount && existingPanelCount !== desiredPanelCount && hasReusableGrid) {
        updateShot(shotPlan.shotId, (shot) => ({
          ...shot,
          nineGrid: activateNineGridLayoutVariant(shot.nineGrid, desiredPanelCount),
        }));
        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) => {
            const currentPanelCount =
              shot?.nineGrid?.layout?.panelCount || shot?.nineGrid?.panels?.length;
            return currentPanelCount === desiredPanelCount && !!shot?.nineGrid?.imageUrl;
          },
          { timeoutMs: 5000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot?.nineGrid?.imageUrl) return false;
      }

      if (!latestShot.nineGrid?.imageUrl || needsStoryboardRefresh) {
        assertAutoProductionNotCancelled(options?.shouldCancel);
        if (!latestShot.nineGrid?.panels?.length || needsStoryboardRefresh) {
          const panelsGenerated = await handleGenerateNineGrid(latestShot, shotPlan.panelCount, {
            showPreview: false,
            notifyOnSuccess: false,
          });
          if (!panelsGenerated) return false;
        }

        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) => {
            const currentPanelCount =
              shot?.nineGrid?.layout?.panelCount || shot?.nineGrid?.panels?.length;
            return (
              !!shot?.nineGrid?.panels?.length &&
              (!desiredPanelCount || currentPanelCount === desiredPanelCount)
            );
          },
          { timeoutMs: 300000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot?.nineGrid?.panels?.length) return false;

        assertAutoProductionNotCancelled(options?.shouldCancel);
        const imageGenerated = await handleConfirmNineGridPanels(
          shotPlan.shotId,
          latestShot.nineGrid.panels,
          { notifyOnSuccess: false, shouldCancel: options?.shouldCancel }
        );
        if (!imageGenerated) return false;

        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) => {
            const currentPanelCount =
              shot?.nineGrid?.layout?.panelCount || shot?.nineGrid?.panels?.length;
            return (
              !!shot?.nineGrid?.imageUrl &&
              shot?.nineGrid?.status === 'completed' &&
              (!desiredPanelCount || currentPanelCount === desiredPanelCount)
            );
          },
          { timeoutMs: 300000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot?.nineGrid?.imageUrl) return false;
      }

      const startFrameMatchesNineGrid =
        latestShot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl ===
        latestShot.nineGrid?.imageUrl;

      if (!startFrameMatchesNineGrid) {
        assertAutoProductionNotCancelled(options?.shouldCancel);
        const applied = applyWholeNineGridAsFrame(shotPlan.shotId, {
          notifyOnSuccess: false,
          closePreview: false,
        });
        if (!applied) return false;

        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) =>
            shot?.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl ===
            shot?.nineGrid?.imageUrl,
          { timeoutMs: 5000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot) return false;
      }
    } else {
      const shouldRegenerateStartKeyframe =
        !latestShot.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl ||
        isShotStartFrameUsingWholeNineGrid(latestShot);

      if (shouldRegenerateStartKeyframe) {
        assertAutoProductionNotCancelled(options?.shouldCancel);
        const startGenerated = await handleGenerateKeyframe(latestShot, 'start', {
          notifyOnSuccess: false,
          shouldCancel: options?.shouldCancel,
        });
        if (!startGenerated) return false;

        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) =>
            !!shot?.keyframes?.find((keyframe) => keyframe.type === 'start')?.imageUrl &&
            !isShotStartFrameUsingWholeNineGrid(shot),
          { timeoutMs: 300000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot) return false;
      }

      if (
        shotModelRouting.supportsEndFrame &&
        !latestShot.keyframes?.find((keyframe) => keyframe.type === 'end')?.imageUrl
      ) {
        assertAutoProductionNotCancelled(options?.shouldCancel);
        const endGenerated = await handleGenerateKeyframe(latestShot, 'end', {
          notifyOnSuccess: false,
          shouldCancel: options?.shouldCancel,
        });
        if (!endGenerated) return false;

        latestShot = await waitForShotState(
          shotPlan.shotId,
          (shot) => !!shot?.keyframes?.find((keyframe) => keyframe.type === 'end')?.imageUrl,
          { timeoutMs: 300000, shouldCancel: options?.shouldCancel }
        );
        if (!latestShot) return false;
      }
    }

    assertAutoProductionNotCancelled(options?.shouldCancel);
    if (getShotById(shotPlan.shotId)?.interval?.videoUrl) return true;

    const videoGenerated = await handleGenerateVideo(
      latestShot,
      options?.aspectRatio || keyframeAspectRatio,
      shotPlan.duration,
      shotPlan.modelId,
      { videoInputMode: shotPlan.mode, shouldCancel: options?.shouldCancel }
    );
    if (!videoGenerated) return false;

    const completedShot = await waitForShotState(
      shotPlan.shotId,
      (shot) => !!shot?.interval?.videoUrl,
      { timeoutMs: 300000, shouldCancel: options?.shouldCancel }
    );
    return !!completedShot?.interval?.videoUrl;
  };

  useEffect(() => {
    if (!onRegisterController) return;

    onRegisterController({
      openShot: (shotId, tab) => navigation.select(shotId, tab, true),
      runAutoShotPlan,
    });

    return () => onRegisterController(null);
  }, [onRegisterController, runAutoShotPlan, navigation.select]);

  const deletionNotice = deleted && (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-3 bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)]">
      {t('page.delete.success', { displayName: getShotDisplayLabel(deleted.shot.id, deleted.index) })}
      <button
        ref={undoRef}
        type="button"
        className="inline-flex items-center gap-1 font-semibold underline underline-offset-4"
        onClick={undoDelete}
      >
        <Undo2 size={15} /> {t('page.delete.undo')}
      </button>
      <button type="button" className="p-1" aria-label={t('common:actions.close')} onClick={() => setDeleted(null)}>
        <X size={15} />
      </button>
    </div>
  );

  if (!project.shots.length) {
    return (
      <div className="shot-screen flex h-full flex-col items-center justify-center gap-4 bg-[var(--bg-secondary)] p-6 text-center text-[var(--text-secondary)]">
        {deletionNotice}
        <AlertCircle size={28} />
        <p>{t('page.emptyState')}</p>
        {onOpenScript && (
          <button type="button" onClick={onOpenScript} className="rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2 text-sm font-semibold text-[var(--btn-primary-text)]">
            {t('page.openScript')}
          </button>
        )}
      </div>
    );
  }

  const { filtered, visible, active, filter } = navigation;
  const batchMode = filter === 'failed' ? 'failed' : 'missing';
  const batchCount = filtered.filter(({ state }) => acceptsStartBatch(state, batchMode)).length;
  const nextVideo = filtered.find(({ state }) => state.needsVideo);
  const firstFailure = filtered.find(({ state }) => state.failed);
  const toolbarAction = batchCount ? {
    label: t(batchMode === 'failed' ? 'page.toolbar.retryStarts' : 'page.toolbar.batchGenerateStartFrames', { count: batchCount }),
    run: () => handleBatchGenerateImages(batchMode),
  } : active ? undefined : filter === 'failed' && firstFailure ? {
    label: t('page.toolbar.inspectFailure'),
    run: () => navigation.select(firstFailure.shot.id, undefined, true),
  } : nextVideo ? {
    label: t('page.videoGuide.cta', { shotName: getShotDisplayName(nextVideo.shot) }),
    run: () => handleContinueToVideo(nextVideo.shot),
  } : filtered.length ? {
    label: t('page.toolbar.openShot'),
    run: () => navigation.select(filtered[0].shot.id, filter === 'review' ? 'review' : undefined, true),
  } : undefined;

  const shotList = (
    <div
      ref={navigation.listRef}
      data-shot-list-scroller="true"
      onScroll={navigation.onScroll}
      className="shot-list min-w-0 overflow-y-auto"
    >
      {!filtered.length && (
        <div className="flex flex-wrap items-center justify-center gap-3 py-8 text-sm text-[var(--text-secondary)]">
          {t('page.filters.empty')}
          <button type="button" onClick={() => navigation.applyFilter('all')} className="font-semibold underline">
            {t('page.filters.reset')}
          </button>
        </div>
      )}
      <div className="shot-grid grid gap-4">
        {visible.map(({ shot, index, state }) => (
          <ShotCard
            key={shot.id}
            shot={shot}
            state={state}
            index={index}
            isActive={activeShot?.id === shot.id}
            cards={navigation.cards}
            onOpen={openCard}
            onDelete={batchProgress || preparing.includes(shot.id) ? undefined : handleDeleteShot}
          />
        ))}
      </div>
      {visible.length < filtered.length && (
        <div ref={navigation.loadMoreRef} className="py-4 text-center">
          <button type="button" onClick={navigation.loadMore} className="p-2 text-xs text-[var(--text-secondary)] underline">
            {t('page.loadedShots', { count: visible.length, total: filtered.length })}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="shot-screen relative flex h-full min-w-0 flex-col overflow-hidden bg-[var(--bg-secondary)]">
      <ShotToolbar
        navigation={navigation}
        disabled={!!batchProgress || preparing.length > 0}
        action={toolbarAction}
        aspectRatio={keyframeAspectRatio}
        onAspectRatioChange={setKeyframeAspectRatio}
        useAIEnhancement={useAIEnhancement}
        onEnhancementChange={setUseAIEnhancement}
        qualityScore={projectQualityScore}
        onBatchDubbing={() => setShowDubbingBatch(true)}
        onVoiceSettings={() => setShowVoiceSettings(true)}
        onBatchFrames={filter === 'all' && filtered.some(({ state }) => acceptsStartBatch(state, 'regenerate'))
          ? () => handleBatchGenerateImages('regenerate') : undefined}
      />
      {deletionNotice}
      {navigation.moved && active && (
        <div role="status" className="flex shrink-0 items-center gap-2 px-4 py-2 text-xs text-[var(--text-primary)]">
          {t('page.positionMoved', { number: getShotDisplayName(active.shot) })}
          <button type="button" aria-label={t('common:actions.close')} onClick={navigation.dismissMoved}><X size={16} /></button>
        </div>
      )}
      {batchProgress && (
        <div role="status" className="flex shrink-0 items-center gap-3 px-4 py-2 text-xs text-[var(--text-primary)]">
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
          {batchProgress.message}
          <progress value={batchProgress.current} max={batchProgress.total} className="h-2 flex-1 accent-[var(--accent-text)]" />
        </div>
      )}

      {toastMessage && (
        <div role="status" className="pointer-events-none absolute left-1/2 top-16 z-30 w-full max-w-md -translate-x-1/2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-elevated)] px-4 py-3 shadow-lg">
          <div className="text-xs text-[var(--text-primary)] whitespace-pre-line">{toastMessage}</div>
        </div>
      )}

      <div className="shot-layout min-h-0 flex-1" data-inspecting={!!active} data-expanded={isWorkbenchExpanded}>
        {active && activeShot && (
          <ShotWorkbench
            state={active.state}
            tab={navigation.tab}
            onTabChange={navigation.setTab}
            disabled={!!batchProgress || preparing.includes(activeShot.id)}
            onSetLocked={(locked) => updateShot(activeShot.id, (shot) => withShotLock(shot, locked))}
            onOpenPrompts={onOpenPrompts && (() => { navigation.persist(); onOpenPrompts(activeShot.id); })}
            isExpanded={isWorkbenchExpanded}
            onToggleExpand={() => setIsWorkbenchExpanded((expanded) => !expanded)}
            shot={activeShot}
            episode={project}
            shotIndex={activeShotIndex}
            totalShots={project.shots.length}
            aspectRatio={keyframeAspectRatio}
            onAspectRatioChange={setKeyframeAspectRatio}
            scriptData={project.scriptData}
            currentVideoModelId={activeShot.videoModel || fallbackVideoModelId}
            nextShotHasStartFrame={!!project.shots[activeShotIndex + 1]?.keyframes?.find(k => k.type === 'start')?.imageUrl}
            isAIOptimizing={isAIGenerating}
            isAIReassessing={isAIReassessing}
            isSplittingShot={isSplittingShot}
            onClose={() => navigation.showGrid()}
            onPrevious={navigation.previous && (() => navigation.select(navigation.previous!.shot.id, navigation.tab))}
            onNext={navigation.next && (() => navigation.select(navigation.next!.shot.id, navigation.tab))}
            onAIReassessQuality={handleAIReassessQuality}
            onEditActionSummary={() =>
              setEditModal({
                type: 'action',
                value: activeShot.actionSummary,
                aiInstruction: '',
              })
            }
            onEditDialogue={() => setEditModal({ type: 'dialogue', value: activeShot.dialogue || '' })}
            onGenerateAIAction={handleGenerateAIAction}
            onSplitShot={(splitCount) => handleSplitShot(activeShot, splitCount)}
            onAddCharacter={(charId) => updateShot(activeShot.id, s => ({ ...s, characters: [...s.characters, charId] }))}
            onRemoveCharacter={(charId) => updateShot(activeShot.id, s => ({
              ...s,
              characters: s.characters.filter(id => id !== charId),
              characterVariations: Object.fromEntries(
                Object.entries(s.characterVariations || {}).filter(([k]) => k !== charId)
              )
            }))}
            onVariationChange={(charId, varId) => updateShot(activeShot.id, s => ({
              ...s,
              characterVariations: { ...(s.characterVariations || {}), [charId]: varId }
            }))}
            onSceneChange={(sceneId) => updateShot(activeShot.id, s => ({ ...s, sceneId }))}
            onAddProp={(propId) => updateShot(activeShot.id, s => ({ ...s, props: [...(s.props || []), propId] }))}
            onRemoveProp={(propId) => updateShot(activeShot.id, s => ({ ...s, props: (s.props || []).filter(id => id !== propId) }))}
            onGenerateKeyframe={(type) => submitManual(activeShot, type, () => handleGenerateKeyframe(activeShot, type))}
            onUploadKeyframe={(type) => handleUploadKeyframeImage(activeShot, type)}
            onDeleteEndKeyframe={() => handleDeleteEndKeyframe(activeShot)}
            onUseKeyframeHistory={(type, imageUrl) => handleUseKeyframeHistory(activeShot, type, imageUrl)}
            onEditKeyframePrompt={(type, prompt) => setEditModal({ type: 'keyframe', value: prompt, frameType: type })}
            onOptimizeKeyframeWithAI={(type) => handleOptimizeKeyframeWithAI(type)}
            onOptimizeBothKeyframes={handleOptimizeBothKeyframes}
            onCopyPreviousEndFrame={handleCopyPreviousEndFrame}
            onCopyNextStartFrame={handleCopyNextStartFrame}
            useAIEnhancement={useAIEnhancement}
            onToggleAIEnhancement={() => setUseAIEnhancement(!useAIEnhancement)}
            onGenerateVideo={(aspectRatio, duration, modelId, inputPlan) =>
              submitManual(activeShot, 'video', () => handleGenerateVideo(activeShot, aspectRatio, duration, modelId, { inputPlan }))
            }
            onUseVideoHistory={(videoUrl) => handleUseVideoHistory(activeShot, videoUrl)}
            onGenerateDubbing={(mode, text, modelId, voice, voiceSource) =>
              submitManual(activeShot, 'dubbing', () => handleGenerateDubbing(activeShot, mode, text, modelId, voice, voiceSource))}
            onClearDubbing={() => handleClearDubbing(activeShot)}
            onVideoModelChange={(modelId) => {
              const model = getModelById(modelId);
              setToastMessage(t('page.videoModelChanged', { modelName: model?.name || modelId }));
              updateShot(activeShot.id, s => ({
                ...s,
                videoModel: modelId as any,
                // 没有显式选择过输入模式的老镜头，固定当前实际模式，
                // 避免仅切换模型就悄悄改变首帧/九宫格来源。
                videoInputMode:
                  s.videoInputMode ||
                  resolveShotVideoInputMode(
                    { ...s, videoModel: modelId as any },
                    fallbackVideoModelId
                  ),
              }));
            }}
            onVideoInputModeChange={handleVideoInputModeChange}
            onEditVideoPrompt={() => {
              const selectedModelInput = activeShot.videoModel || fallbackVideoModelId;
              const { frames: routedFrames, model: selectedModel, grid } = resolveVideoInputs(activeShot, selectedModelInput);
              const projectLanguage = project.language || project.scriptData?.language || '中文';
              const visualStyle = project.visualStyle || project.scriptData?.visualStyle || 'live-action';
              const promptDuration =
                Number(activeShot.interval?.duration) ||
                getModelDefaultDuration(selectedModel) ||
                Number(project.scriptData?.planningShotDuration) ||
                8;
              const isNineGridMode = grid && !!routedFrames.startImage;
              const { videoPrompt: promptValue } = resolveShotVideoPrompt(
                activeShot,
                selectedModel,
                projectLanguage,
                visualStyle,
                promptDuration,
                isNineGridMode,
                routedFrames
              );
              setEditModal({ 
                type: 'video', 
                value: promptValue
              });
            }}
            onImageClick={(url, title) => setPreviewImage({ url, title })}
            onGenerateNineGrid={(panelCount) =>
              submitManual(activeShot, 'grid', () => handleGenerateNineGrid(activeShot, panelCount))}
            nineGrid={activeShot.nineGrid}
            onShowNineGrid={handleShowNineGridPreview}
          />
        )}
        {shotList}
      </div>

      {/* Nine Grid Preview Modal */}
      {activeShot && (
        <NineGridPreview
          isOpen={showNineGrid}
          nineGrid={activeShot.nineGrid}
          onClose={() => setShowNineGrid(false)}
          onSelectPanel={handleSelectNineGridPanel}
          onUseWholeImage={handleUseWholeNineGridAsFrame}
          onUseHistory={handleUseNineGridHistory}
          onRegenerate={() =>
            submitManual(activeShot, 'grid', () => handleGenerateNineGrid(
              activeShot,
              resolveStoredStoryboardGridLayout(
                activeShot.nineGrid?.layout,
                activeShot.nineGrid?.panels?.length,
                keyframeAspectRatio
              ).panelCount
            ))
          }
          onRegenerateImage={() => submitManual(activeShot, 'grid', handleRegenerateNineGridImage)}
          onConfirmPanels={(panels) =>
            submitManual(activeShot, 'grid', () => handleConfirmNineGridPanels(activeShot.id, panels))}
          onUpdatePanel={handleUpdateNineGridPanel}
          onTranslatePanels={handleTranslateNineGridPanels}
          onRevisePanels={handleReviseNineGridPanels}
          isTranslatingPanels={isNineGridTranslating}
          isRevisingPanels={isNineGridRevising}
          aspectRatio={keyframeAspectRatio}
        />
      )}

      {/* Edit Modal */}
      <EditModal
        isOpen={!!editModal}
        onClose={() => setEditModal(null)}
        onSave={handleSaveEdit}
        title={
          editModal?.type === 'action' ? t('page.editModal.titles.action') :
          editModal?.type === 'dialogue' ? t('page.editModal.titles.dialogue') :
          editModal?.type === 'keyframe' ? t('page.editModal.titles.keyframe') :
          t('page.editModal.titles.video')
        }
        icon={
          editModal?.type === 'action' ? <Film className="w-4 h-4 text-[var(--accent-text)]" /> :
          editModal?.type === 'dialogue' ? <MessageSquare className="w-4 h-4 text-[var(--accent-text)]" /> :
          editModal?.type === 'keyframe' ? <Edit2 className="w-4 h-4 text-[var(--accent-text)]" /> :
          <VideoIcon className="w-4 h-4 text-[var(--accent-text)]" />
        }
        value={editModal?.value || ''}
        onChange={(value) => setEditModal(editModal ? { ...editModal, value } : null)}
        placeholder={
          editModal?.type === 'action' ? t('page.editModal.placeholders.action') :
          editModal?.type === 'dialogue' ? t('page.editModal.placeholders.dialogue') :
          editModal?.type === 'keyframe' ? t('page.editModal.placeholders.keyframe') :
          t('page.editModal.placeholders.video')
        }
        textareaClassName={
          editModal?.type === 'keyframe' || editModal?.type === 'video'
            ? 'font-mono'
            : editModal?.type === 'dialogue'
              ? 'font-serif italic'
              : 'font-normal'
        }
        showAIGenerate={editModal?.type === 'action'}
        onAIGenerate={handleGenerateAIAction}
        isAIGenerating={isAIGenerating}
        aiInstruction={editModal?.type === 'action' ? (editModal.aiInstruction || '') : ''}
        onAIInstructionChange={(aiInstruction) =>
          setEditModal(editModal ? { ...editModal, aiInstruction } : null)
        }
      />

      {/* Image Preview Modal */}
      <ImagePreviewModal 
        imageUrl={previewImage?.url || null}
        title={previewImage?.title}
        onClose={() => setPreviewImage(null)}
      />

      {/* Batch Dubbing Modal */}
      <DubbingBatchModal
        open={showDubbingBatch}
        project={project}
        language={resolveDubbingLanguage()}
        onClose={() => setShowDubbingBatch(false)}
        onBindVoice={(characterId, binding) => {
          updateProject(previous => withCharacterVoiceBinding(previous, characterId, binding));
          logVoiceEvent('voice_binding_set', { characterId, modelId: binding?.modelId, voiceId: binding?.voiceId, cleared: !binding });
        }}
        onUpdateShotDubbing={handleUpdateShotDubbing}
        formatError={failureReason}
      />

      {/* Voice Defaults Modal */}
      <VoiceDefaultsModal
        open={showVoiceSettings}
        project={project}
        onClose={() => setShowVoiceSettings(false)}
        onSave={handleSaveVoiceDefaults}
      />
    </div>
  );
};

const ShotExecution: React.FC<Props> = (props) => <EpisodeShots key={props.project.id} {...props} />;

export default ShotExecution;
