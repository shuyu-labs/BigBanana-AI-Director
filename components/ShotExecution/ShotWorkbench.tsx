import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Edit2,
  MessageSquare,
  Sparkles,
  Loader2,
  Scissors,
  Grid3x3,
  CircleHelp,
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  Lock,
  Unlock,
  NotebookPen,
  PanelRightOpen,
  PanelRightClose,
} from 'lucide-react';
import {
  Shot,
  WorkspaceEpisode,
  AspectRatio,
  VideoDuration,
  DubbingMode,
  DubbingVoiceSource,
  NineGridData,
  StoryboardGridPanelCount,
} from '../../core/types';
import SceneContext from './SceneContext';
import KeyframeEditor from './KeyframeEditor';
import VideoGenerator from './VideoGenerator';
import DubbingPanel from './DubbingPanel';
import ShotStage from './ShotStage';
import { SHOT_TABS, taskTab, type ShotState, type ShotTab, type ShotTask } from './shotState';
import { resolveVideoInputs, type VideoInputPlan } from './videoInputPlan';
import { useResolvedVideoAsset } from '../../hooks/useResolvedVideoUrl';
import LazyImage from '../LazyImage';
import {
  describePreparedShotReferencePack,
  getRefImagesForShot,
  getNineGridLayoutVariant,
  MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
  prepareShotReferencePackForGeneration,
  type ShotReferenceEntry,
} from './utils';
import { getModelById } from '../../services/modelRegistry';
import { findSceneByIdCompat } from '../../services/storyboardIdUtils';
import {
  AI_SPLIT_SHOT_COUNT_LIMITS,
  resolveStoryboardGridLayout,
  resolveStoredStoryboardGridLayout,
} from './constants';

interface ShotWorkbenchProps {
  shot: Shot;
  state: ShotState;
  tab: ShotTab;
  onTabChange: (tab: ShotTab) => void;
  disabled: boolean;
  onSetLocked: (locked: boolean) => void;
  onOpenPrompts?: () => void;
  episode: WorkspaceEpisode;
  shotIndex: number;
  totalShots: number;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (aspectRatio: AspectRatio) => void;
  scriptData?: WorkspaceEpisode['scriptData'];
  currentVideoModelId: string;
  nextShotHasStartFrame?: boolean;
  isAIOptimizing?: boolean;
  isAIReassessing?: boolean;
  isSplittingShot?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onAIReassessQuality: () => void;
  onEditActionSummary: () => void;
  onEditDialogue: () => void;
  onGenerateAIAction: () => void;
  onSplitShot: (splitCount: number) => void;
  onAddCharacter: (charId: string) => void;
  onRemoveCharacter: (charId: string) => void;
  onVariationChange: (charId: string, varId: string) => void;
  onSceneChange: (sceneId: string) => void;
  onAddProp?: (propId: string) => void;
  onRemoveProp?: (propId: string) => void;
  onGenerateKeyframe: (type: 'start' | 'end') => void;
  onUploadKeyframe: (type: 'start' | 'end') => void;
  onDeleteEndKeyframe: () => void;
  onUseKeyframeHistory: (type: 'start' | 'end', imageUrl: string) => void;
  onEditKeyframePrompt: (type: 'start' | 'end', prompt: string) => void;
  onOptimizeKeyframeWithAI: (type: 'start' | 'end') => void;
  onOptimizeBothKeyframes: () => void;
  onCopyPreviousEndFrame: () => void;
  onCopyNextStartFrame: () => void;
  useAIEnhancement: boolean;
  onToggleAIEnhancement: () => void;
  onGenerateVideo: (
    aspectRatio: AspectRatio,
    duration: VideoDuration,
    modelId: string,
    inputPlan: VideoInputPlan
  ) => void;
  onUseVideoHistory: (videoUrl: string) => void;
  onGenerateDubbing: (
    mode: DubbingMode,
    text: string,
    modelId?: string,
    voice?: string,
    voiceSource?: DubbingVoiceSource
  ) => void;
  onClearDubbing: () => void;
  onEditVideoPrompt: () => void;
  onVideoModelChange: (modelId: string) => void;
  onImageClick: (url: string, title: string) => void;
  onVideoInputModeChange: (mode: 'keyframes' | 'storyboard-grid') => void;
  onGenerateNineGrid: (panelCount?: StoryboardGridPanelCount) => void;
  nineGrid?: NineGridData;
  onShowNineGrid: (panelCount?: StoryboardGridPanelCount) => void;
}

type SectionKey = 'quality' | 'context' | 'keyframe' | 'narrative' | 'video' | 'dubbing' | 'advanced';
const DEFAULT_SECTIONS: SectionKey[] = ['keyframe', 'video', 'dubbing'];

const clampSplitShotCount = (value: number): number => {
  if (!Number.isFinite(value)) {
    return AI_SPLIT_SHOT_COUNT_LIMITS.default;
  }

  return Math.min(
    AI_SPLIT_SHOT_COUNT_LIMITS.max,
    Math.max(AI_SPLIT_SHOT_COUNT_LIMITS.min, Math.round(value))
  );
};

const ShotWorkbench: React.FC<ShotWorkbenchProps> = ({
  shot,
  state,
  tab,
  onTabChange,
  disabled,
  onSetLocked,
  onOpenPrompts,
  episode,
  shotIndex,
  totalShots,
  aspectRatio,
  onAspectRatioChange,
  scriptData,
  currentVideoModelId,
  nextShotHasStartFrame = false,
  isAIOptimizing = false,
  isAIReassessing = false,
  isSplittingShot = false,
  isExpanded = false,
  onToggleExpand,
  onClose,
  onPrevious,
  onNext,
  onAIReassessQuality,
  onEditActionSummary,
  onEditDialogue,
  onGenerateAIAction,
  onSplitShot,
  onAddCharacter,
  onRemoveCharacter,
  onVariationChange,
  onSceneChange,
  onAddProp,
  onRemoveProp,
  onGenerateKeyframe,
  onUploadKeyframe,
  onDeleteEndKeyframe,
  onUseKeyframeHistory,
  onEditKeyframePrompt,
  onOptimizeKeyframeWithAI,
  onOptimizeBothKeyframes,
  onCopyPreviousEndFrame,
  onCopyNextStartFrame,
  useAIEnhancement,
  onToggleAIEnhancement,
  onGenerateVideo,
  onUseVideoHistory,
  onGenerateDubbing,
  onClearDubbing,
  onEditVideoPrompt,
  onVideoModelChange,
  onImageClick,
  onVideoInputModeChange,
  onGenerateNineGrid,
  nineGrid,
  onShowNineGrid,
}) => {
  const { t, i18n } = useTranslation('shotExecution');
  const listSeparator = i18n.language.startsWith('zh') ? '、' : ', ';
  const getGridLayoutLabel = (panelCount: StoryboardGridPanelCount) => t(`workbench.grid.layouts.${panelCount}`);
  const scene = findSceneByIdCompat(scriptData?.scenes, shot.sceneId);
  const activeCharacters = scriptData?.characters.filter((c) => shot.characters.includes(c.id)) || [];
  const availableCharacters = scriptData?.characters.filter((c) => !shot.characters.includes(c.id)) || [];
  const activeProps = (scriptData?.props || []).filter((p) => (shot.props || []).includes(p.id));
  const availablePropsForShot = (scriptData?.props || []).filter((p) => !(shot.props || []).includes(p.id));

  const startKf = shot.keyframes?.find((k) => k.type === 'start');
  const endKf = shot.keyframes?.find((k) => k.type === 'end');
  const quality = shot.qualityAssessment;
  const video = useResolvedVideoAsset(shot.interval?.videoUrl);
  const [expandedCheckKey, setExpandedCheckKey] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<SectionKey[]>(DEFAULT_SECTIONS);
  const [mergedReferenceEntries, setMergedReferenceEntries] = useState<ShotReferenceEntry[]>([]);
  const [mergedReferenceNote, setMergedReferenceNote] = useState<string | null>(null);
  const [isPreparingMergedReferences, setIsPreparingMergedReferences] = useState(false);
  const splitShotCountDraftsRef = useRef<Record<string, string>>({});
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const tabId = useId();
  const tabRefs = useRef<Partial<Record<ShotTab, HTMLButtonElement>>>({});

  const isSectionOpen = (sectionKey: SectionKey) => expandedSections.includes(sectionKey);
  const openSection = (sectionKey: SectionKey) => {
    setExpandedSections((prev) => (prev.includes(sectionKey) ? prev : [...prev, sectionKey]));
  };
  const toggleSection = (sectionKey: SectionKey) => {
    setExpandedSections((prev) =>
      prev.includes(sectionKey) ? prev.filter((item) => item !== sectionKey) : [...prev, sectionKey]
    );
  };

  useEffect(() => {
    setExpandedSections(DEFAULT_SECTIONS);
    setExpandedCheckKey(null);
  }, [shot.id]);

  const inputs = resolveVideoInputs(shot, currentVideoModelId);
  const effectiveVideoInputMode = inputs.inputMode;
  const resolveStoredGridPanelCount = (): StoryboardGridPanelCount | null => {
    const fromLayout = nineGrid?.layout?.panelCount;
    if (fromLayout === 4 || fromLayout === 6 || fromLayout === 9) {
      return fromLayout;
    }

    const panelLength = nineGrid?.panels?.length;
    if (panelLength === 4 || panelLength === 6 || panelLength === 9) {
      return panelLength;
    }

    return null;
  };
  const resolveDefaultGridPanelCount = (): StoryboardGridPanelCount => {
    const intervalDuration = Number(shot.interval?.duration);
    if (Number.isFinite(intervalDuration) && intervalDuration === 8) {
      return 6;
    }

    const modelId = currentVideoModelId || shot.videoModel || 'sora-2';
    const model = getModelById(modelId) as any;
    const modelDefaultDuration = Number(model?.params?.defaultDuration);
    if (Number.isFinite(modelDefaultDuration) && modelDefaultDuration === 8) {
      return 6;
    }

    return 9;
  };
  const resolvePreferredGridPanelCount = (): StoryboardGridPanelCount =>
    resolveStoredGridPanelCount() ?? resolveDefaultGridPanelCount();
  const [selectedGridPanelCount, setSelectedGridPanelCount] = useState<StoryboardGridPanelCount>(() =>
    resolvePreferredGridPanelCount()
  );
  const selectedGridLayout = resolveStoryboardGridLayout(selectedGridPanelCount, undefined, aspectRatio);
  const existingGridLayout = resolveStoredStoryboardGridLayout(
    nineGrid?.layout,
    nineGrid?.panels?.length,
    aspectRatio
  );
  const selectedGridLayoutLabel = getGridLayoutLabel(selectedGridPanelCount);
  const existingGridLayoutLabel = getGridLayoutLabel(existingGridLayout.panelCount as StoryboardGridPanelCount);
  const hasSameGridLayout =
    !!nineGrid?.panels?.length && existingGridLayout.panelCount === selectedGridLayout.panelCount;
  const selectedGridSnapshot = getNineGridLayoutVariant(nineGrid, selectedGridPanelCount);
  const selectedGridStatus = selectedGridSnapshot?.status;
  const selectedGridImageUrl = selectedGridSnapshot?.imageUrl;
  const selectedGridHistoryCount = (selectedGridSnapshot?.imageUrlHistory || []).filter(Boolean).length;
  const hasSelectedGridLayout = !!selectedGridSnapshot?.panels?.length;
  const resolvePreferredSplitShotCount = (): number => {
    const localDraft = splitShotCountDraftsRef.current[shot.id];
    if (localDraft) {
      return clampSplitShotCount(Number(localDraft));
    }

    return clampSplitShotCount(Number(shot.splitShotCount));
  };
  const [splitShotCountInput, setSplitShotCountInput] = useState<string>(() =>
    String(resolvePreferredSplitShotCount())
  );
  const normalizedSplitShotCount = clampSplitShotCount(Number(splitShotCountInput));
  const applySplitShotCount = (rawValue: string | number) => {
    const sanitizedValue =
      typeof rawValue === 'number'
        ? String(rawValue)
        : String(rawValue).replace(/\D/g, '');
    const nextCount = clampSplitShotCount(
      sanitizedValue ? Number(sanitizedValue) : AI_SPLIT_SHOT_COUNT_LIMITS.default
    );
    splitShotCountDraftsRef.current[shot.id] = String(nextCount);
    setSplitShotCountInput(String(nextCount));
  };

  useEffect(() => {
    setSelectedGridPanelCount(resolvePreferredGridPanelCount());
  }, [shot.id, nineGrid?.layout?.panelCount, nineGrid?.panels?.length]);

  useEffect(() => {
    setSplitShotCountInput(String(resolvePreferredSplitShotCount()));
  }, [shot.id, shot.splitShotCount]);

  const showEndFrame = inputs.frames.routing.supportsEndFrame;
  const supportsReferenceImages = inputs.usesReferences;
  const keyframeModeLabel = showEndFrame
    ? t('workbench.keyframeMode.startEnd')
    : supportsReferenceImages
      ? t('workbench.keyframeMode.startFrameRefs')
      : t('workbench.keyframeMode.keyframe');
  const hasStartFrame = !!inputs.frames.startImage;
  const generateBlockReason =
    !hasStartFrame
      ? effectiveVideoInputMode === 'storyboard-grid'
        ? t('workbench.generateBlock.needGrid')
        : inputs.invalidSingleFrame
          ? t('workbench.generateBlock.recreateSingleStartFrame', { keyframeModeLabel })
          : t('workbench.generateBlock.needStartFrame')
      : undefined;
  const endFrameIsOptional = effectiveVideoInputMode === 'keyframes' && showEndFrame;
  const hasActionSummary = (shot.actionSummary || '').trim().length > 0;
  const keyframeSectionSubtitle = effectiveVideoInputMode === 'storyboard-grid'
    ? t('workbench.keyframeSubtitle.gridMode')
    : endFrameIsOptional
      ? t('workbench.keyframeSubtitle.endOptional')
      : supportsReferenceImages
        ? t('workbench.keyframeSubtitle.supportsRefs')
        : t('workbench.keyframeSubtitle.default');

  const panelPositionKey = `bigbanana:shot-panel:${episode.id}`;
  useLayoutEffect(() => {
    const panel = contentScrollRef.current;
    if (!panel) return;
    try {
      const position = JSON.parse(sessionStorage.getItem(panelPositionKey) || 'null');
      panel.scrollTop = position?.id === shot.id && position.tab === tab ? position.top : 0;
    } catch {
      panel.scrollTop = 0;
    }
  }, [shot.id, tab, panelPositionKey]);

  useEffect(() => {
    if (!scriptData || tab !== 'picture' || !expandedSections.includes('context')) {
      setMergedReferenceEntries([]);
      setMergedReferenceNote(null);
      setIsPreparingMergedReferences(false);
      return;
    }

    let cancelled = false;
    setIsPreparingMergedReferences(true);

    (async () => {
      try {
        const refResult = getRefImagesForShot(shot, scriptData);
        const preparedReferencePack = await prepareShotReferencePackForGeneration(refResult.entries, {
          maxReferenceImages: 5,
          reservedReferenceSlots: 1,
          alwaysCompositeTypes: MULTI_SUBJECT_COMPOSITE_REFERENCE_TYPES,
        });
        if (cancelled) return;

        setMergedReferenceEntries(
          preparedReferencePack.boundedEntries.filter((entry) => entry.isComposite)
        );
        setMergedReferenceNote(
          describePreparedShotReferencePack(preparedReferencePack) ||
            t('workbench.referenceMessages.directRefs')
        );
      } catch (error) {
        console.warn('[ShotWorkbench] Failed to prepare merged reference preview.', error);
        if (cancelled) return;
        setMergedReferenceEntries([]);
        setMergedReferenceNote(t('workbench.referenceMessages.mergePreviewFailed'));
      } finally {
        if (!cancelled) {
          setIsPreparingMergedReferences(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [scriptData, shot, tab, expandedSections]);

  const qualityGradeLabel = quality?.grade === 'pass'
    ? t('workbench.quality.grade.pass')
    : quality?.grade === 'warning'
      ? t('workbench.quality.grade.warning')
      : t('workbench.quality.grade.fail');
  const qualityBadgeClass =
    quality?.grade === 'pass'
      ? 'bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success-border)]'
      : quality?.grade === 'warning'
        ? 'bg-[var(--warning-bg)] text-[var(--warning-text)] border-[var(--warning-border)]'
        : 'bg-[var(--error-hover-bg)] text-[var(--error-text)] border-[var(--error-border)]';
  const qualitySourceLabel = quality
    ? (quality.version >= 2 ? t('workbench.quality.sourceLabels.v2') : t('workbench.quality.sourceLabels.v1'))
    : '';
  const isVideoCheckVisible = !!quality?.checks.some((check) => check.key === 'video-execution');

  const checkLabelMap: Record<string, string> = {
    'prompt-readiness': t('workbench.quality.checkLabels.promptReadiness'),
    'asset-binding': t('workbench.quality.checkLabels.assetBinding'),
    'reference-readiness': t('workbench.quality.checkLabels.referenceReadiness'),
    'keyframe-execution': t('workbench.quality.checkLabels.keyframeExecution'),
    'video-execution': t('workbench.quality.checkLabels.videoExecution'),
    'continuity-risk': t('workbench.quality.checkLabels.continuityRisk'),
  };

  const adviceMap: Record<string, string> = {
    'prompt-readiness': t('workbench.quality.advice.promptReadiness'),
    'asset-binding': t('workbench.quality.advice.assetBinding'),
    'reference-readiness': t('workbench.quality.advice.referenceReadiness'),
    'keyframe-execution': t('workbench.quality.advice.keyframeExecution'),
    'video-execution': t('workbench.quality.advice.videoExecution'),
    'continuity-risk': t('workbench.quality.advice.continuityRisk'),
  };

  const getCheckLabel = (checkKey: string, fallback: string) => checkLabelMap[checkKey] || fallback;

  const qualitySummary = (() => {
    if (!quality) return '';
    const failedLabels = quality.checks.filter((check) => !check.passed).map((check) => getCheckLabel(check.key, check.label));
    if (failedLabels.length === 0) return t('workbench.quality.summary.ready');
    if (quality.grade === 'fail') return t('workbench.quality.summary.fail', { items: failedLabels.join(listSeparator) });
    if (quality.grade === 'warning') return t('workbench.quality.summary.warning', { items: failedLabels.join(listSeparator) });
    return t('workbench.quality.summary.minor', { items: failedLabels.join(listSeparator) });
  })();

  const weakestCheck = quality?.checks?.length
    ? [...quality.checks].sort((a, b) => a.score - b.score)[0]
    : undefined;
  const qualityActionHint = weakestCheck ? adviceMap[weakestCheck.key] || '' : '';

  const isGridGenerating = nineGrid?.status === 'generating_panels' || nineGrid?.status === 'generating_image';
  const openOrGenerateGridStoryboard = () => {
    if (
      hasSelectedGridLayout &&
      (selectedGridStatus === 'completed' || selectedGridStatus === 'panels_ready' ||
        selectedGridStatus === 'failed' || selectedGridStatus === 'generating_image')
    ) {
      onShowNineGrid(selectedGridPanelCount);
      return;
    }
    onGenerateNineGrid(selectedGridPanelCount);
  };

  const inspectTask = (task: ShotTask | 'review' | 'narrative') => {
    if (task === 'narrative') {
      onEditActionSummary();
      return;
    }
    const needModelChange = task === 'end' && !showEndFrame;
    const needModeChange = task === 'grid' ? !inputs.grid : (task === 'start' || task === 'end') && inputs.grid;
    const target = task === 'review' ? 'review' : needModelChange ? 'action' : taskTab(task);
    onTabChange(target);
    if (task !== 'review') openSection(target === 'picture' ? 'keyframe' : target === 'sound' ? 'dubbing' : 'video');
    window.requestAnimationFrame(() => {
      const panel = contentScrollRef.current;
      const action = needModelChange ? 'model' : needModeChange ? 'switch-mode' : task;
      const button = panel?.querySelector<HTMLElement>(`[data-task-action="${action}"]:not(:disabled)`);
      if (button) {
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: 'nearest' });
      } else {
        if (panel) panel.scrollTop = 0;
        tabRefs.current[target]?.focus();
      }
    });
  };

  const showSelectedGridPreview =
    selectedGridStatus === 'completed' && !!selectedGridImageUrl && hasSelectedGridLayout;

  const videoInputModeSelector = (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-task-action={inputs.grid ? 'switch-mode' : undefined}
          aria-pressed={effectiveVideoInputMode === 'keyframes'}
          onClick={() => onVideoInputModeChange('keyframes')}
          className={`px-2 py-2 rounded border text-[11px] font-bold uppercase tracking-wider transition-colors ${
            effectiveVideoInputMode === 'keyframes'
              ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
              : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {keyframeModeLabel}
        </button>
        <button
          type="button"
          data-task-action={!inputs.grid ? 'switch-mode' : undefined}
          aria-pressed={effectiveVideoInputMode === 'storyboard-grid'}
          onClick={() => onVideoInputModeChange('storyboard-grid')}
          className={`px-2 py-2 rounded border text-[11px] font-bold uppercase tracking-wider transition-colors ${
            effectiveVideoInputMode === 'storyboard-grid'
              ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
              : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('workbench.grid.storyboardMode')}
        </button>
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">
        {t('workbench.grid.exclusiveHint')}
      </p>
    </div>
  );

  const renderSectionHeader = (
    sectionKey: SectionKey,
    title: string,
    subtitle: string,
    done?: boolean
  ) => {
    const isOpen = isSectionOpen(sectionKey);
    return (
      <button
        type="button"
        className="w-full px-4 py-3 flex items-center justify-between text-left"
        aria-expanded={isOpen}
        onClick={() => toggleSection(sectionKey)}
      >
        <div className="flex items-center gap-2 min-w-0">
          {done === undefined ? null : done ? (
            <CheckCircle2 className="w-4 h-4 text-[var(--success-text)] shrink-0" />
          ) : (
            <Circle className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-widest">{title}</p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</p>
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
        )}
      </button>
    );
  };

  return (
    <div
      className="shot-workbench flex h-full min-h-0 min-w-0 flex-col bg-[var(--bg-secondary)]"
      data-workbench-expanded={isExpanded ? 'true' : 'false'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        const target = event.target as HTMLElement;
        if (target.closest('input, select, textarea, video, [role="listbox"], [aria-expanded="true"][aria-haspopup]')) return;
        onClose();
      }}
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
        <h3 className="min-w-0 flex-1 truncate font-semibold text-[var(--text-primary)]" title={shot.actionSummary}>
          {shot.cameraMovement && <span className="mr-2">{shot.cameraMovement}</span>}
          <span className="font-normal text-[var(--text-secondary)]">{shot.actionSummary}</span>
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          {onOpenPrompts && (
            <button
              type="button"
              onClick={onOpenPrompts}
              className="inline-flex items-center gap-1 rounded-lg p-2 hover:bg-[var(--bg-hover)]"
              aria-label={t('workbench.header.prompts')}
              title={t('workbench.header.prompts')}
            >
              <NotebookPen size={16} />
              <span className="shot-prompts-label">{t('workbench.header.prompts')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            className="shot-expand rounded p-2 transition-colors hover:bg-[var(--bg-hover)]"
            title={isExpanded ? t('workbench.header.collapseTitle') : t('workbench.header.expandTitle')}
            aria-label={isExpanded ? t('workbench.header.collapseTitle') : t('workbench.header.expandTitle')}
            aria-pressed={isExpanded}
          >
            {isExpanded ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
          <button aria-label={t('workbench.header.previous')}
            onClick={onPrevious}
            aria-disabled={!onPrevious}
            className="rounded p-2 transition-colors hover:bg-[var(--bg-hover)] aria-disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button aria-label={t('workbench.header.next')}
            onClick={onNext}
            aria-disabled={!onNext}
            className="rounded p-2 transition-colors hover:bg-[var(--bg-hover)] aria-disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="shot-studio grid min-h-0 flex-1">
        <ShotStage
          key={`${shot.id}:${tab}`}
          shot={shot}
          state={state}
          tab={tab}
          logs={episode.renderLogs}
          video={video}
          onInspect={inspectTask}
          onImageClick={onImageClick}
        />
        <div className="shot-inspector flex min-h-0 min-w-0 flex-col border-l border-[var(--border-primary)] bg-[var(--bg-surface)]">
          <div role="tablist" aria-label={t('workbench.header.title')} className="grid shrink-0 grid-cols-4 border-b border-[var(--border-primary)] px-2">
            {SHOT_TABS.map((item, index) => (
              <button
                key={item}
                ref={(node) => { tabRefs.current[item] = node; }}
                type="button"
                role="tab"
                id={`${tabId}-${item}`}
                aria-selected={tab === item}
                aria-controls={`${tabId}-panel`}
                tabIndex={tab === item ? 0 : -1}
                onClick={() => onTabChange(item)}
                onKeyDown={(event) => {
                  const target = event.key === 'ArrowRight' ? (index + 1) % SHOT_TABS.length
                    : event.key === 'ArrowLeft' ? (index + SHOT_TABS.length - 1) % SHOT_TABS.length
                    : event.key === 'Home' ? 0 : event.key === 'End' ? SHOT_TABS.length - 1 : -1;
                  if (target < 0) return;
                  event.preventDefault();
                  onTabChange(SHOT_TABS[target]);
                  tabRefs.current[SHOT_TABS[target]]?.focus();
                }}
                className={`border-b-2 py-3 text-sm font-semibold transition-colors ${tab === item
                  ? 'border-[var(--accent-text)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
              >
                {t(`workbench.tabs.${item}`)}
              </button>
            ))}
          </div>
          <div
            id={`${tabId}-panel`}
            role="tabpanel"
            aria-labelledby={`${tabId}-${tab}`}
            ref={contentScrollRef}
            className="min-h-0 flex-1 overflow-y-auto"
            onScroll={(event) => {
              try {
                sessionStorage.setItem(panelPositionKey, JSON.stringify({ id: shot.id, tab, top: event.currentTarget.scrollTop }));
              } catch {
                // Session storage is optional.
              }
            }}
          >
        <section hidden={tab !== 'review'} className="space-y-2 border-b border-[var(--border-primary)] p-4">
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">{t('workbench.manual.title')}</h4>
          <p className="text-xs leading-5 text-[var(--text-secondary)]">
            {t(state.locked ? 'workbench.manual.locked' : !state.hasVideo ? 'workbench.manual.noVideo' : 'workbench.manual.check')}
          </p>
          <button
            type="button"
            data-task-action="review"
            disabled={disabled || state.busy || (!state.locked && (!state.hasVideo || video.status !== 'resolved'))}
            onClick={() => onSetLocked(!state.locked)}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-3 py-2 text-xs font-semibold text-[var(--btn-primary-text)] disabled:opacity-50"
          >
            {state.locked ? <Unlock size={15} /> : <Lock size={15} />}
            {t(state.locked ? 'workbench.manual.unlock' : 'workbench.manual.lock')}
          </button>
        </section>
        <section hidden={tab !== 'review'}>
          {renderSectionHeader('quality', t('workbench.sections.quality.title'), isVideoCheckVisible ? t('workbench.sections.quality.subtitleWithVideo') : t('workbench.sections.quality.subtitleWithoutVideo'))}
          {isSectionOpen('quality') && quality && (
            <div className="px-4 pb-4 border-t border-[var(--border-primary)] space-y-2">
              <div className="pt-3 flex items-center justify-between gap-2">
                <span className={`px-2 py-1 rounded-md text-[11px] font-mono border ${qualityBadgeClass}`}>
                  {t('workbench.quality.badge', { score: quality.score })} · {qualityGradeLabel}
                </span>
                <button
                  type="button"
                  onClick={onAIReassessQuality}
                  disabled={isAIReassessing}
                  className="px-2 py-1 rounded-md text-[11px] font-semibold border border-[var(--accent-border)] text-[var(--accent-text)] hover:bg-[var(--accent-bg)] disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1"
                  title={t('workbench.quality.reassessTitle')}
                >
                  {isAIReassessing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  {isAIReassessing ? t('workbench.quality.reassessing') : t('workbench.quality.reassess')}
                </button>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">{qualitySummary}</p>
              {qualityActionHint && (
                <p className="text-[11px] text-[var(--accent-text)] bg-[var(--accent-bg)] border border-[var(--accent-border)] rounded px-2 py-1.5">
                  {t('workbench.quality.nextSuggestion', { hint: qualityActionHint })}
                </p>
              )}
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('workbench.quality.source', {
                  source: qualitySourceLabel,
                  time: new Date(quality.generatedAt).toLocaleString(i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US'),
                })}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{t('workbench.quality.note')}</p>
              <div className="space-y-1.5">
                {quality.checks.map((check) => (
                  <div key={check.key} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`w-16 text-[11px] font-mono ${check.passed ? 'text-[var(--success-text)]' : 'text-[var(--warning-text)]'}`}>
                        {check.score}/100
                      </span>
                      <span className="flex-1 text-[11px] text-[var(--text-tertiary)] truncate" title={check.details || check.label}>
                        {getCheckLabel(check.key, check.label)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedCheckKey((prev) => (prev === check.key ? null : check.key))}
                        className="p-1 rounded border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--accent-border)]"
                        title={t('workbench.quality.viewBasis')}
                      >
                        <CircleHelp className="w-3 h-3" />
                      </button>
                    </div>
                    {expandedCheckKey === check.key && (
                      <div className="ml-16 rounded border border-[var(--border-primary)] bg-[var(--bg-base)]/60 px-2 py-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-line">
                        {check.details || t('workbench.quality.noBasis')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {isSectionOpen('quality') && !quality && (
            <div className="px-4 pb-4 border-t border-[var(--border-primary)]">
              <p className="pt-3 text-xs text-[var(--text-muted)]">{t('workbench.sections.quality.noAssessment')}</p>
            </div>
          )}
        </section>

        <fieldset hidden={tab === 'review'} disabled={disabled || state.locked || state.busy} className="flex min-w-0 flex-col">
        <section hidden={tab !== 'action'}>
          {renderSectionHeader('video', t('workbench.sections.video.title'), t('workbench.sections.video.subtitle'), state.hasVideo)}
          {isSectionOpen('video') && (
            <div className="px-4 pb-4">
              <VideoGenerator
                key={shot.id}
                shot={shot}
                scriptData={scriptData}
                active={tab === 'action'}
                hasBrokenVideoReference={video.status === 'failed'}
                generateBlockReason={generateBlockReason}
                aspectRatio={aspectRatio}
                onAspectRatioChange={onAspectRatioChange}
                onGenerate={onGenerateVideo}
                onUseHistory={onUseVideoHistory}
                onEditPrompt={onEditVideoPrompt}
                onModelChange={onVideoModelChange}
              />
            </div>
          )}
        </section>

        <section hidden={tab !== 'action'} className="border-t border-[var(--border-primary)]">
          {renderSectionHeader('narrative', t('workbench.sections.narrative.title'), t('workbench.sections.narrative.subtitle'), hasActionSummary)}
          {isSectionOpen('narrative') && (
            <div className="border-t border-[var(--border-primary)] p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-[var(--border-primary)] pb-2">
                <Film className="w-4 h-4 text-[var(--text-tertiary)]" />
                <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-widest">{t('workbench.sections.narrative.panelTitle')}</h4>
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={onGenerateAIAction}
                    disabled={isAIOptimizing}
                    className="p-1 text-[var(--accent-text)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={t('workbench.sections.narrative.generateAiActionTitle')}
                  >
                    {isAIOptimizing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={onEditActionSummary}
                    className="p-1 text-[var(--warning-text)] hover:text-[var(--text-primary)] transition-colors"
                    title={t('workbench.sections.narrative.editActionTitle')}
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                  <button
                    onClick={onEditDialogue}
                    className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                    title={t('workbench.sections.narrative.editDialogueTitle')}
                  >
                    <MessageSquare className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="space-y-3 max-h-[220px] overflow-y-auto custom-scrollbar">
                <div className="bg-[var(--bg-base)] p-4 rounded-lg border border-[var(--border-primary)]">
                  <p className="text-[var(--text-secondary)] text-sm leading-relaxed">{shot.actionSummary || t('workbench.sections.narrative.noAction')}</p>
                </div>
                <div className="bg-[var(--bg-base)] p-4 rounded-lg border border-[var(--border-primary)] flex gap-3">
                  <MessageSquare className="w-4 h-4 text-[var(--text-muted)] mt-0.5" />
                  <div className="flex-1">
                    {shot.dialogue ? (
                      <p className="text-[var(--text-tertiary)] text-xs italic leading-relaxed">"{shot.dialogue}"</p>
                    ) : (
                      <p className="text-[var(--text-muted)] text-xs leading-relaxed">{t('workbench.sections.narrative.noDialogue')}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <section hidden={tab !== 'picture'}>
          {renderSectionHeader(
            'keyframe',
            effectiveVideoInputMode === 'storyboard-grid' ? t('workbench.sections.keyframe.titleGrid') : t('workbench.sections.keyframe.titleKeyframe'),
            keyframeSectionSubtitle,
            hasStartFrame
          )}
          {isSectionOpen('keyframe') && (
            <div className="space-y-3 px-4 pb-4">
              {effectiveVideoInputMode === 'keyframes' ? (
                <>
                  {videoInputModeSelector}
                <KeyframeEditor
                  startKeyframe={startKf}
                  endKeyframe={endKf}
                  showEndFrame={showEndFrame}
                  isEndFrameOptional={endFrameIsOptional}
                  endFrameHint={
                    endFrameIsOptional
                      ? t('workbench.keyframe.optionalEndHint')
                      : undefined
                  }
                  canCopyPrevious={shotIndex > 0}
                  canCopyNext={shotIndex < totalShots - 1 && nextShotHasStartFrame}
                  isAIOptimizing={isAIOptimizing}
                  useAIEnhancement={useAIEnhancement}
                  onToggleAIEnhancement={onToggleAIEnhancement}
                  onGenerateKeyframe={onGenerateKeyframe}
                  onUploadKeyframe={onUploadKeyframe}
                  onDeleteEndKeyframe={onDeleteEndKeyframe}
                  onUseHistory={onUseKeyframeHistory}
                  onEditPrompt={onEditKeyframePrompt}
                  onOptimizeWithAI={onOptimizeKeyframeWithAI}
                  onOptimizeBothWithAI={onOptimizeBothKeyframes}
                  onCopyPrevious={onCopyPreviousEndFrame}
                  onCopyNext={onCopyNextStartFrame}
                  onImageClick={onImageClick}
                />
                </>
              ) : (
                <>
                <div className="min-w-0 space-y-3">
                  {videoInputModeSelector}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {([4, 6, 9] as const).map((count) => (
                        <button
                          key={count}
                          type="button"
                          aria-pressed={selectedGridPanelCount === count}
                          onClick={() => setSelectedGridPanelCount(count)}
                          className={`px-2 py-1.5 rounded border text-[11px] font-semibold transition-colors ${
                            selectedGridPanelCount === count
                              ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                              : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {getGridLayoutLabel(count)}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t('workbench.grid.defaultHint')}
                    </p>

                    <button
                      data-task-action="grid"
                      onClick={openOrGenerateGridStoryboard}
                      disabled={isGridGenerating}
                      className={`w-full py-2.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2 border ${
                        isGridGenerating
                          ? 'bg-[var(--bg-base)] text-[var(--text-muted)] border-[var(--border-primary)] cursor-wait'
                          : selectedGridStatus === 'completed' && hasSelectedGridLayout
                            ? 'bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success-border)]'
                            : selectedGridStatus === 'panels_ready' && hasSelectedGridLayout
                              ? 'bg-[var(--warning-bg)] text-[var(--warning-text)] border-[var(--warning-border)]'
                              : 'bg-[var(--bg-base)] text-[var(--text-tertiary)] border-[var(--border-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {nineGrid?.status === 'generating_panels' && hasSameGridLayout ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{t('workbench.grid.generatingDescriptions')}</span>
                        </>
                      ) : nineGrid?.status === 'generating_image' && hasSameGridLayout ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{t('workbench.grid.generatingImage', { gridLabel: selectedGridLayoutLabel })}</span>
                        </>
                      ) : selectedGridStatus === 'failed' && hasSelectedGridLayout ? (
                        <span>{t('status.retryOptions')}</span>
                      ) : selectedGridStatus === 'completed' && hasSelectedGridLayout ? (
                        <>
                          <Grid3x3 className="w-3.5 h-3.5" />
                          <span>{t('workbench.grid.viewGrid', { gridLabel: selectedGridLayoutLabel })}</span>
                        </>
                      ) : selectedGridStatus === 'panels_ready' && hasSelectedGridLayout ? (
                        <>
                          <Grid3x3 className="w-3.5 h-3.5" />
                          <span>{t('workbench.grid.confirmGrid', { gridLabel: selectedGridLayoutLabel })}</span>
                        </>
                      ) : (
                        <>
                          <Grid3x3 className="w-3.5 h-3.5" />
                          <span>{t('workbench.grid.generateGrid', { gridLabel: selectedGridLayoutLabel })}</span>
                        </>
                      )}
                    </button>

                    {!hasSameGridLayout && !hasSelectedGridLayout && nineGrid?.panels?.length ? (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {t('workbench.grid.currentExisting', {
                          existingGridLabel: existingGridLayoutLabel,
                          nextGridLabel: selectedGridLayoutLabel,
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>

                {showSelectedGridPreview && (
                  <div className="min-w-0 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-base)]/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        <Grid3x3 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                        <span className="truncate">{selectedGridLayoutLabel}</span>
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">{t('workbench.grid.clickView')}</span>
                    </div>
                    {selectedGridHistoryCount > 0 && (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {t('workbench.grid.historyCount', { count: selectedGridHistoryCount })}
                      </p>
                    )}
                    <button
                      type="button"
                      className={`relative flex w-full items-center justify-center bg-[var(--bg-base)] rounded-lg border border-[var(--border-primary)] overflow-hidden cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] ${
                        isExpanded ? 'max-h-[min(58vh,420px)]' : ''
                      }`}
                      onClick={() => onShowNineGrid(selectedGridPanelCount)}
                      aria-label={t('workbench.grid.previewAlt', { gridLabel: selectedGridLayoutLabel })}
                      title={t('workbench.grid.clickView')}
                    >
                      <LazyImage
                        src={selectedGridImageUrl}
                        className={`block h-auto max-w-full ${
                          isExpanded
                            ? 'max-h-[min(58vh,420px)] w-auto object-contain'
                            : 'w-full'
                        } transition-transform duration-300 group-hover:scale-[1.02]`}
                        alt={t('workbench.grid.previewAlt', { gridLabel: selectedGridLayoutLabel })}
                        eager
                      />
                      <span className="absolute inset-0 bg-[var(--bg-base)]/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                        <span className="text-[var(--text-primary)] text-xs font-mono">{t('workbench.grid.clickView')}</span>
                      </span>
                    </button>
                  </div>
                )}
                </>
              )}
            </div>
          )}
        </section>

        <section hidden={tab !== 'picture'} className="border-t border-[var(--border-primary)]">
          {renderSectionHeader('context', t('workbench.sections.context.title'), t('workbench.sections.context.subtitle'), !!scene && activeCharacters.length > 0)}
          {isSectionOpen('context') && (
            <div className="border-t border-[var(--border-primary)] p-3">
              {scriptData ? (
                <SceneContext
                  shot={shot}
                  scene={scene}
                  scenes={scriptData.scenes}
                  characters={activeCharacters}
                  availableCharacters={availableCharacters}
                  props={activeProps}
                  availableProps={availablePropsForShot}
                  onAddCharacter={onAddCharacter}
                  onRemoveCharacter={onRemoveCharacter}
                  onVariationChange={onVariationChange}
                  onSceneChange={onSceneChange}
                  onAddProp={onAddProp}
                  onRemoveProp={onRemoveProp}
                  mergedReferenceEntries={mergedReferenceEntries}
                  mergedReferenceNote={mergedReferenceNote}
                  isPreparingMergedReferences={isPreparingMergedReferences}
                  onImageClick={onImageClick}
                />
              ) : (
                <p className="text-xs text-[var(--text-muted)]">{t('workbench.sections.context.noScriptData')}</p>
              )}
            </div>
          )}
        </section>

        <section hidden={tab !== 'sound'}>
          {renderSectionHeader(
            'dubbing',
            t('workbench.sections.dubbing.title'),
            t('workbench.sections.dubbing.subtitle'),
            shot.dubbing?.status === 'completed'
          )}
          {isSectionOpen('dubbing') && (
            <div className="border-t border-[var(--border-primary)] p-3">
              <DubbingPanel
                shot={shot}
                episode={episode}
                embedded
                onGenerateDubbing={onGenerateDubbing}
                onClearDubbing={onClearDubbing}
              />
            </div>
          )}
        </section>

        <section hidden={tab !== 'action'} className="border-t border-[var(--border-primary)]">
            {renderSectionHeader('advanced', t('workbench.sections.advanced.title'), t('workbench.sections.advanced.subtitle'), undefined)}
            {isSectionOpen('advanced') && (
              <div className="border-t border-[var(--border-primary)] p-4 space-y-3">
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-base)]/70 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-primary)]">
                        {t('workbench.advanced.splitCountTitle')}
                      </div>
                      <div className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {t('workbench.advanced.splitCountHint', {
                          min: AI_SPLIT_SHOT_COUNT_LIMITS.min,
                          max: AI_SPLIT_SHOT_COUNT_LIMITS.max,
                        })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-3 py-2">
                      <span className="text-[11px] text-[var(--text-muted)]">{t('workbench.advanced.target')}</span>
                      <input
                        type="number"
                        aria-label={t('workbench.advanced.splitCountTitle')}
                        min={AI_SPLIT_SHOT_COUNT_LIMITS.min}
                        max={AI_SPLIT_SHOT_COUNT_LIMITS.max}
                        step={1}
                        value={splitShotCountInput}
                        onChange={(e) => applySplitShotCount(e.target.value)}
                        className="w-12 bg-transparent text-right text-sm font-semibold text-[var(--text-primary)] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <span className="text-[11px] text-[var(--text-muted)]">{t('workbench.advanced.countUnit')}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(
                      {
                        length:
                          AI_SPLIT_SHOT_COUNT_LIMITS.max - AI_SPLIT_SHOT_COUNT_LIMITS.min + 1,
                      },
                      (_, index) => AI_SPLIT_SHOT_COUNT_LIMITS.min + index
                    ).map((count) => {
                      const isActive = normalizedSplitShotCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => applySplitShotCount(count)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            isActive
                              ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--text-primary)]'
                              : 'border-[var(--border-secondary)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {t('workbench.advanced.shotCount', { count })}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSplitShot(normalizedSplitShotCount)}
                  disabled={isSplittingShot}
                  className="w-full py-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSplittingShot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
                  {isSplittingShot ? t('workbench.advanced.splitting') : t('workbench.advanced.splitAction', { count: normalizedSplitShotCount })}
                </button>
              </div>
            )}
        </section>
        </fieldset>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShotWorkbench;
