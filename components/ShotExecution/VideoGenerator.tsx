import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, ChevronDown, Copy, Edit2, Loader2 } from 'lucide-react';
import { Shot, AspectRatio, VideoDuration, WorkspaceEpisode } from '../../core/types';
import { VideoSettingsPanel } from '../AspectRatioSelector';
import { prepareVideoInputPlan, resolveVideoInputs, type VideoInputPlan, type VideoInputs } from './videoInputPlan';
import {
  prefersStoryboardGridForVideoModel,
  resolveMaxVideoInputImagesForModel,
  resolveVideoModelRouting,
  supportsReferenceImageVideoInputs,
} from './utils';
import {
  getDefaultVideoDuration,
  getModelById,
  getPreferredVideoModel,
  getSelectableVideoModels,
  getProviderById,
  requiresDedicatedApiKeyForModel,
  usesGlobalApiKeyOnlyForModel,
} from '../../services/modelRegistry';
import {
  DEFAULT_VIDEO_MODEL_ID,
  getExpensiveVideoModelNotice,
  isHappyWanVideoModelId,
  normalizeVideoModelId,
  isViduQ3VideoModelId,
  resolveVeoFastQuality,
} from '../../services/videoModelCapabilities';
import { VideoModelDefinition } from '../../types/model';
import { useResolvedVideoUrl } from '../../hooks/useResolvedVideoUrl';
import { useAlert } from '../GlobalAlert';
import { getVideoDownloadFailureForUrl } from '../../services/videoStorageService';
import {
  getSortedUniqueVideoDurations,
  isContinuousVideoDurationRange,
} from '../../lib/videoDurationUtils';
interface VideoGeneratorProps {
  shot: Shot;
  scriptData: WorkspaceEpisode['scriptData'];
  active: boolean;
  hasBrokenVideoReference: boolean;
  generateBlockReason?: string;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (aspectRatio: AspectRatio) => void;
  onGenerate: (
    aspectRatio: AspectRatio,
    duration: VideoDuration,
    modelId: string,
    inputPlan: VideoInputPlan
  ) => void;
  onUseHistory: (videoUrl: string) => void;
  onEditPrompt: () => void;
  onModelChange?: (modelId: string) => void;
}

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (!text) return false;

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to the legacy browser copy path below.
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);

  try {
    if (typeof document.execCommand !== 'function') return false;
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  } finally {
    document.body.removeChild(textarea);
  }
};

const formatDurationCapability = (durations: VideoDuration[]): string => {
  const sortedDurations = getSortedUniqueVideoDurations(durations);
  const min = sortedDurations[0];
  const max = sortedDurations[sortedDurations.length - 1];

  return isContinuousVideoDurationRange(sortedDurations) && min !== max
    ? `${min}-${max}`
    : sortedDurations.join(' / ');
};

const resolveShotVideoDuration = (
  shot: Shot,
  model?: VideoModelDefinition
): VideoDuration => {
  const storedDuration = Number(shot.interval?.duration);
  const supportedDurations = model?.params.supportedDurations || [];
  if (
    Number.isFinite(storedDuration) &&
    storedDuration >= 1 &&
    (storedDuration <= 16 || storedDuration === 30) &&
    (!model || supportedDurations.includes(storedDuration as VideoDuration))
  ) {
    return storedDuration as VideoDuration;
  }

  if (model && supportedDurations.includes(model.params.defaultDuration)) {
    return model.params.defaultDuration;
  }

  return getDefaultVideoDuration();
};

const VideoGenerator: React.FC<VideoGeneratorProps> = ({
  shot,
  scriptData,
  active,
  hasBrokenVideoReference,
  generateBlockReason,
  aspectRatio,
  onAspectRatioChange,
  onGenerate,
  onUseHistory,
  onEditPrompt,
  onModelChange,
}) => {
  const { t, i18n } = useTranslation('shotExecution');
  const { showAlert } = useAlert();
  const videoModels = getSelectableVideoModels();
  const defaultModel = getPreferredVideoModel();
  const normalizedShotVideoModel = shot.videoModel
    ? normalizeVideoModelId(shot.videoModel)
    : undefined;
  const initialModelId = normalizedShotVideoModel || defaultModel?.id || videoModels[0]?.id || DEFAULT_VIDEO_MODEL_ID;
  const initialModel = videoModels.find((model) => model.id === initialModelId) as VideoModelDefinition | undefined;

  const [selectedModelId, setSelectedModelId] = useState<string>(
    initialModelId
  );
  const [veoFastQuality, setVeoFastQuality] = useState<'standard' | '4k'>(
    resolveVeoFastQuality(shot.videoModel)
  );
  const [duration, setDuration] = useState<VideoDuration>(() => resolveShotVideoDuration(shot, initialModel));
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [isDownloadLinkCopied, setIsDownloadLinkCopied] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const modelButtonRef = useRef<HTMLButtonElement | null>(null);
  const durationShotIdRef = useRef(shot.id);
  const copyResetTimerRef = useRef<number | null>(null);

  const configuredModel = getModelById(selectedModelId);
  const selectedModel = configuredModel?.type === 'video' && configuredModel.isEnabled ? configuredModel : undefined;
  const modelPersistedOnShot = normalizedShotVideoModel
    ? videoModels.find((model) => model.id === normalizedShotVideoModel) as VideoModelDefinition | undefined
    : undefined;
  const selectedModelSupportedDurations = selectedModel?.params.supportedDurations.join(',') || '';
  const selectedModelDefaultDuration = selectedModel?.params.defaultDuration;
  const selectedProvider = selectedModel ? getProviderById(selectedModel.providerId) : undefined;
  const requiresDedicatedApiKey = selectedModel ? requiresDedicatedApiKeyForModel(selectedModel) : false;
  const hasDedicatedApiKey = Boolean(
    (selectedModel?.apiKey && selectedModel.apiKey.trim()) ||
      (selectedProvider?.apiKey && selectedProvider.apiKey.trim())
  );
  const isMissingDedicatedApiKey = Boolean(requiresDedicatedApiKey && !hasDedicatedApiKey);
  const dedicatedProviderLabel = selectedProvider?.name || t('video.currentProvider');
  const modelType: 'sora' | 'veo' = selectedModel?.params.mode === 'async' ? 'sora' : 'veo';
  const isAspectRatioSupported = selectedModel
    ? selectedModel.params.supportedAspectRatios.includes(aspectRatio)
    : true;
  const effectiveModelId =
    selectedModelId === 'veo_3_1-fast'
      ? veoFastQuality === '4k'
        ? 'veo_3_1-fast-4K'
        : 'veo_3_1-fast'
      : selectedModelId;
  const inputs = useMemo(() => resolveVideoInputs(shot, effectiveModelId), [shot, effectiveModelId]);
  const modelRouting = inputs.frames.routing;
  const hasStartFrame = !!inputs.frames.startImage;
  const [preview, setPreview] = useState<{
    inputs: VideoInputs;
    scriptData: WorkspaceEpisode['scriptData'];
    plan?: VideoInputPlan;
  }>();
  useEffect(() => {
    if (!active || !inputs.frames.startImage) return;
    let cancelled = false;
    prepareVideoInputPlan(shot, scriptData, inputs).then((plan) => {
      if (!cancelled) setPreview({ inputs, scriptData, plan });
    }).catch(() => {
      if (!cancelled) setPreview({ inputs, scriptData });
    });
    return () => { cancelled = true; };
  }, [active, inputs, scriptData, shot]);
  const prepared = preview?.inputs === inputs && preview.scriptData === scriptData;
  const plan = prepared ? preview.plan : undefined;
  const inputLabels: string[] = [];
  const ignored: string[] = [];
  if (plan) {
    inputLabels.push(t(inputs.grid ? 'video.plan.grid' : 'video.plan.start'));
    if (inputs.frames.endImage) inputLabels.push(t(plan.endAsReference ? 'video.plan.endReference' : 'video.plan.end'));
    if (plan.referenceCount) inputLabels.push(t('video.plan.references', { count: plan.referenceCount }));
    if (inputs.ignoresAlternative) ignored.push(t(inputs.grid ? 'video.plan.alternateStart' : 'video.plan.alternateGrid'));
    if (inputs.frames.ignoredEndFrame) ignored.push(t(inputs.grid ? 'video.plan.gridEnd' : 'video.plan.modelEnd'));
    if (plan.ignoredReferences) ignored.push(t('video.plan.noReferences', { count: plan.ignoredReferences }));
    if (plan.duplicateReferences) ignored.push(t('video.plan.duplicates', { count: plan.duplicateReferences }));
    if (plan.trimmedReferences) ignored.push(t('video.plan.limit', { count: plan.trimmedReferences }));
  }
  const listSeparator = i18n.language.startsWith('zh') ? '、' : ', ';
  const routingLabel =
    modelRouting.family === 'muse'
      ? 'Muse'
      : modelRouting.family === 'kling'
        ? 'Kling'
      : modelRouting.family === 'gemini-omni'
        ? 'Gemini Omni'
      : modelRouting.family === 'bach-openai'
        ? 'Bach OpenAI'
      : modelRouting.family === 'sora'
      ? 'Sora'
      : modelRouting.family === 'doubao-task'
        ? 'Doubao Task'
        : modelRouting.family === 'doubao-openai'
          ? 'Doubao OpenAI'
        : modelRouting.family === 'sophnet'
          ? 'SophNet'
        : modelRouting.family === 'vidu'
          ? 'Vidu'
        : modelRouting.family === 'veo-fast'
          ? 'Veo Fast'
          : 'Unknown';
  const usesReferenceImages = inputs.usesReferences;
  const getModeLabel = (mode: 'async' | 'sync') => (mode === 'async' ? t('video.model.mode.async') : t('video.model.mode.sync'));

  const getModelSourceLabel = (model?: VideoModelDefinition): string => {
    if (!model) return '';

    const provider = getProviderById(model.providerId);
    if (model.isBuiltIn) {
      if (provider?.id === 'vidu') return t('video.model.source.directVidu');
      if (provider?.id === 'antsk') return t('video.model.source.builtinAntsk');
      return t('video.model.source.builtinProvider', { provider: provider?.name || model.providerId });
    }

    return t('video.model.source.customProvider', { provider: provider?.name || model.providerId || t('video.model.genericModel') });
  };
  const matchingThirdPartyModel = selectedModel
    ? videoModels.find((model) =>
        !model.isBuiltIn &&
        model.id !== selectedModel.id &&
        (
          (model.apiModel || '').trim().toLowerCase() === (selectedModel.apiModel || '').trim().toLowerCase() ||
          (model.name || '').trim().toLowerCase() === (selectedModel.name || '').trim().toLowerCase()
        )
      ) as VideoModelDefinition | undefined
    : undefined;

  const getRecommendedModeLabel = (modelId: string): string => {
    const routing = resolveVideoModelRouting(modelId);
    if (routing.family === 'gemini-omni' || routing.family === 'muse') {
      return t('video.model.recommendedMode.omni');
    }
    if (routing.family === 'kling') {
      return t('video.model.recommendedMode.gridOrStart');
    }
    if (supportsReferenceImageVideoInputs(modelId)) {
      return t('video.model.recommendedMode.startFrameRefs');
    }
    if (routing.supportsStartFrame && routing.supportsEndFrame) {
      return prefersStoryboardGridForVideoModel(modelId)
        ? t('video.model.recommendedMode.gridOrStartEnd')
        : t('video.model.recommendedMode.startOrStartEnd');
    }
    if (
      prefersStoryboardGridForVideoModel(modelId) &&
      (routing.family === 'sora' || (routing.family === 'doubao-task' && !routing.supportsEndFrame))
    ) {
      return t('video.model.recommendedMode.recommendGrid');
    }
    if (routing.family === 'doubao-openai') {
      return t('video.model.recommendedMode.startFrame');
    }
    if (routing.family === 'vidu') {
      return t('video.model.recommendedMode.startFrameRefs');
    }
    if (routing.family === 'veo-fast') {
      return t('video.model.recommendedMode.gridOrStartEnd');
    }
    return t('video.model.recommendedMode.byShot');
  };
  const maxInputImages = resolveMaxVideoInputImagesForModel(inputs.capabilityModel);
  const durationCapabilityLabel = selectedModel
    ? selectedModel.params.supportedDurations.length <= 1
      ? t('video.capabilities.durationFixed', { seconds: selectedModel.params.defaultDuration })
      : t('video.capabilities.durationSelectable', {
          durations: formatDurationCapability(selectedModel.params.supportedDurations),
        })
    : '-';
  const aspectRatioCapabilityLabel = selectedModel
    ? selectedModel.params.supportedAspectRatios.join(' / ')
    : '-';
  const isViduQ3 = isViduQ3VideoModelId(inputs.capabilityModel);
  const openingImageIsReference = modelRouting.family === 'gemini-omni' || isHappyWanVideoModelId(inputs.capabilityModel);
  const inputModeCapabilityLabel = openingImageIsReference
    ? t('video.capabilities.inputModeOmni', { count: maxInputImages })
    : isViduQ3
    ? t('video.capabilities.inputModeViduQ3', { count: maxInputImages })
    : usesReferenceImages
    ? t('video.capabilities.inputModeReference', { count: maxInputImages })
    : modelRouting.supportsEndFrame
      ? t('video.capabilities.inputModeStartOrStartEnd')
      : t('video.capabilities.inputModeSingle');
  const referenceCapabilityLabel = usesReferenceImages
    ? t('video.capabilities.referenceSupported', { count: maxInputImages })
    : t('video.capabilities.unsupported');
  const endFrameCapabilityLabel =
    isViduQ3
      ? t('video.capabilities.endFrameViduQ3')
      : modelRouting.supportsEndFrame
      ? t('video.capabilities.supported')
      : t('video.capabilities.unsupported');
  const workflowRecommendationLabel = openingImageIsReference
    ? t('video.capabilities.workflowOmni')
    : usesReferenceImages
    ? t('video.capabilities.workflowReference')
    : prefersStoryboardGridForVideoModel(inputs.capabilityModel)
      ? modelRouting.supportsEndFrame
        ? t('video.capabilities.workflowGridThenStartEnd')
        : t('video.capabilities.workflowGridThenStart')
      : modelRouting.supportsEndFrame
        ? t('video.capabilities.workflowStartEndThenStart')
        : t('video.capabilities.workflowStartOnly');
  const capabilityRows: Array<{
    key: string;
    label: string;
    value: string;
    tone?: 'default' | 'success' | 'muted';
  }> = [
    {
      key: 'input-mode',
      label: t('video.capabilities.labels.inputMode'),
      value: inputModeCapabilityLabel,
    },
    {
      key: 'end-frame',
      label: t('video.capabilities.labels.endFrame'),
      value: endFrameCapabilityLabel,
      tone: modelRouting.supportsEndFrame ? 'success' : 'muted',
    },
    {
      key: 'reference-images',
      label: t('video.capabilities.labels.referenceImages'),
      value: referenceCapabilityLabel,
      tone: usesReferenceImages ? 'success' : 'muted',
    },
    {
      key: 'duration',
      label: t('video.capabilities.labels.duration'),
      value: durationCapabilityLabel,
    },
    {
      key: 'aspect-ratio',
      label: t('video.capabilities.labels.aspectRatio'),
      value: aspectRatioCapabilityLabel,
    },
    {
      key: 'workflow',
      label: t('video.capabilities.labels.workflow'),
      value: workflowRecommendationLabel,
    },
  ];

  const isGenerating = shot.interval?.status === 'generating';
  const hasVideo = !!shot.interval?.videoUrl;
  const videoHistory = (shot.interval?.videoUrlHistory || []).filter(Boolean);
  const videoDownloadFailure = getVideoDownloadFailureForUrl(
    shot.interval?.videoDownloadFailures,
    shot.interval?.videoDownloadFailure,
    shot.interval?.videoUrl,
  );

  const VideoHistoryItem: React.FC<{ url: string }> = ({ url }) => {
    const resolvedSrc = useResolvedVideoUrl(url);
    return (
      <div className="w-28 shrink-0">
        <div className="w-full h-16 rounded overflow-hidden border border-[var(--border-primary)] bg-[var(--bg-base)] flex items-center justify-center">
          {resolvedSrc ? (
            <video
              src={resolvedSrc}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">{t('video.history.loading')}</span>
          )}
        </div>
        <button
          onClick={() => onUseHistory(url)}
          disabled={isGenerating}
          className="mt-1 w-full py-1 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded border border-[var(--border-secondary)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          {t('video.history.use')}
        </button>
      </div>
    );
  };

  useEffect(() => {
    setIsDownloadLinkCopied(false);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }

    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, [shot.id, videoDownloadFailure?.url]);

  useEffect(() => {
    if (durationShotIdRef.current !== shot.id) {
      durationShotIdRef.current = shot.id;
      setDuration(resolveShotVideoDuration(shot, modelPersistedOnShot || selectedModel));
      return;
    }

    if (selectedModel && !selectedModel.params.supportedDurations.includes(duration)) {
      setDuration(resolveShotVideoDuration(shot, selectedModel));
    }
  }, [
    shot.id,
    normalizedShotVideoModel,
    modelPersistedOnShot?.params.supportedDurations.join(','),
    modelPersistedOnShot?.params.defaultDuration,
    selectedModelId,
    selectedModelSupportedDurations,
    selectedModelDefaultDuration,
    duration,
  ]);

  useEffect(() => {
    if (!shot.videoModel) return;
    setSelectedModelId(normalizeVideoModelId(shot.videoModel));
    setVeoFastQuality(resolveVeoFastQuality(shot.videoModel));
  }, [shot.videoModel]);

  useEffect(() => {
    if (!isModelMenuOpen) return;
    const list = modelMenuRef.current;
    const option = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ||
      list?.querySelector<HTMLButtonElement>('[role="option"]');
    option?.focus();

    const handlePointerDownOutside = (event: MouseEvent) => {
      if (!modelMenuRef.current?.contains(event.target as Node)) {
        setIsModelMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, [isModelMenuOpen]);

  const handleCopyVideoDownloadLink = async () => {
    if (!videoDownloadFailure?.url) return;

    const copied = await copyTextToClipboard(videoDownloadFailure.url);
    if (!copied) {
      showAlert(t('video.downloadFailure.copyFailed'), { type: 'error' });
      return;
    }

    setIsDownloadLinkCopied(true);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      setIsDownloadLinkCopied(false);
      copyResetTimerRef.current = null;
    }, 2000);
  };

  const handleVeoFastQualityChange = (quality: 'standard' | '4k') => {
    setVeoFastQuality(quality);
    if (selectedModelId === 'veo_3_1-fast') {
      const modelId = quality === '4k' ? 'veo_3_1-fast-4K' : 'veo_3_1-fast';
      onModelChange?.(modelId);
    }
  };

  const inputBlockReason = plan?.invalidQ3Pair ? t('video.plan.q3Pair')
    : plan?.missingKlingReference ? t('common:videoGateway.klingReferencesRequired') : undefined;
  const canGenerate = !!selectedModel && hasStartFrame && !!plan && !inputBlockReason && !isMissingDedicatedApiKey && isAspectRatioSupported;
  const handleGenerate = () => {
    if (canGenerate && plan && !isGenerating) onGenerate(aspectRatio, duration, effectiveModelId, plan);
  };
  const resolvedGenerateBlockReason =
    !selectedModel ? t('video.plan.unavailable', { model: selectedModelId }) : !hasStartFrame
      ? (generateBlockReason || t('video.blockReasons.needStartFrame'))
      : isMissingDedicatedApiKey
        ? t('video.blockReasons.providerKey', { provider: dedicatedProviderLabel })
        : !isAspectRatioSupported
          ? t('video.blockReasons.unsupportedRatio', { aspectRatio, model: selectedModel?.name || t('video.currentModel') })
          : inputBlockReason || (!plan ? t(prepared ? 'video.plan.failed' : 'video.plan.preparing') : undefined);
  const generateButtonLabel = shot.interval?.status === 'failed' ? t('video.button.retry')
    : hasVideo ? t('video.button.regenerate') : t('video.button.generate');

  const commitModelSelection = (newModelId: string) => {
    setSelectedModelId(newModelId);
    setIsModelMenuOpen(false);
    const resolvedModelId =
      newModelId === 'veo_3_1-fast'
        ? veoFastQuality === '4k'
          ? 'veo_3_1-fast-4K'
          : 'veo_3_1-fast'
        : newModelId;
    onModelChange?.(resolvedModelId);
  };
  const handleModelSelect = (newModelId: string) => {
    modelButtonRef.current?.focus();
    setIsModelMenuOpen(false);
    if (newModelId === selectedModelId) {
      return;
    }

    const nextModel = videoModels.find((model) => model.id === newModelId) as VideoModelDefinition | undefined;
    const expensiveModelNotice = getExpensiveVideoModelNotice(nextModel || newModelId);

    if (expensiveModelNotice) {
      showAlert(
        t('video.expensiveModel.message', {
          model: nextModel?.name || newModelId,
          message: expensiveModelNotice.message,
        }),
        {
          title: expensiveModelNotice.title,
          type: 'warning',
          showCancel: true,
          confirmText: expensiveModelNotice.confirmText,
          cancelText: expensiveModelNotice.cancelText,
          onConfirm: () => commitModelSelection(newModelId),
        }
      );
      return;
    }

    commitModelSelection(newModelId);
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-[var(--text-secondary)]">
          <span>{t('video.model.selectLabel')}</span>
          <button type="button" onClick={onEditPrompt} className="inline-flex items-center gap-1 rounded p-1 underline underline-offset-2">
            <Edit2 size={13} />{t('video.header.editPromptTitle')}
          </button>
        </div>
        <div
          ref={modelMenuRef}
          className="relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setIsModelMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (!isModelMenuOpen || event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setIsModelMenuOpen(false);
            modelButtonRef.current?.focus();
          }}
        >
          <button
            ref={modelButtonRef}
            data-task-action="model"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={isModelMenuOpen}
            aria-label={`${t('video.model.selectAria')} · ${selectedModel?.name || selectedModelId}`}
            disabled={isGenerating}
            onClick={() => setIsModelMenuOpen((prev) => !prev)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setIsModelMenuOpen(true);
              }
            }}
            className={`w-full rounded-lg border bg-[var(--bg-base)] px-3 py-2 text-left text-sm transition-colors ${
              isModelMenuOpen
                ? 'border-[var(--accent)] shadow-[0_0_0_3px_rgba(201,160,100,0.14)]'
                : 'border-[var(--text-muted)]'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-semibold text-[var(--text-primary)]">
                  {selectedModel?.name || t('video.model.selectButton')}
                </div>
                <div className="truncate text-[11px] text-[var(--text-muted)]">
                  {selectedModel
                    ? `${getModeLabel(selectedModel.params.mode)} · ${getRecommendedModeLabel(inputs.capabilityModel)} · ${getModelSourceLabel(selectedModel)}`
                    : t('video.model.selectButton')}
                </div>
              </div>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                  isModelMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {isModelMenuOpen && (
            <div
              role="listbox"
              aria-label={t('video.model.listAria')}
              onKeyDown={(event) => {
                const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
                const index = options.indexOf(event.target as HTMLButtonElement);
                const target = event.key === 'ArrowDown' ? (index + 1) % options.length
                  : event.key === 'ArrowUp' ? (index + options.length - 1) % options.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1;
                if (!options[target]) return;
                event.preventDefault();
                options[target].focus();
              }}
              className="absolute left-0 right-0 top-[calc(100%+0.5rem)] z-30 max-h-[24rem] overflow-y-auto rounded-2xl border border-[var(--border-secondary)] bg-[color:color-mix(in_srgb,var(--bg-surface)_92%,white_8%)] p-1 shadow-[0_20px_60px_rgba(15,23,42,0.16)] backdrop-blur-xl"
            >
              {videoModels.map((model) => {
                const vm = model as VideoModelDefinition;
                const modeLabel = getModeLabel(vm.params.mode);
                const recommendationLabel = getRecommendedModeLabel(model.id);
                const sourceLabel = getModelSourceLabel(vm);
                const isSelected = model.id === selectedModelId;
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    onClick={() => handleModelSelect(model.id)}
                    className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left text-sm leading-snug transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-text)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                      {isSelected ? <Check className="h-4 w-4" /> : null}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">{model.name}</span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {modeLabel} · {recommendationLabel} · {sourceLabel}
                      </span>
                      {vm.priceHint && (
                        <span className="text-[11px] text-[var(--warning-text)]">
                            {t('video.priceHint', { hint: vm.priceHint })}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {selectedModel?.priceHint && (
          <p className="text-[11px] text-[var(--warning-text)] leading-relaxed">
            {t('video.priceHint', { hint: selectedModel.priceHint })}
          </p>
        )}
        {selectedModel?.isBuiltIn && matchingThirdPartyModel && (
          <p className="text-[11px] text-[var(--warning-text)] leading-relaxed">
            {t('video.model.matchingCustom', { id: matchingThirdPartyModel.id })}
          </p>
        )}
        {selectedModel && !selectedModel.params.supportedAspectRatios.includes(aspectRatio) && (
          <p className="text-[11px] text-[var(--warning-text)] font-mono">
            {t('video.model.unsupportedProjectRatio', { aspectRatio })}
          </p>
        )}
        {isMissingDedicatedApiKey && (
          <div className="rounded-lg border border-[var(--error-border)] bg-[var(--error-bg)] px-3 py-2">
            <p className="text-[11px] text-[var(--error-text)] font-bold">{t('video.apiKey.requiredTitle', { provider: dedicatedProviderLabel })}</p>
            <p className="text-[11px] text-[var(--error-text)]/90 mt-1">
              {t('video.apiKey.requiredDetail', { provider: dedicatedProviderLabel })}
            </p>
          </div>
        )}
        <details className="space-y-2 text-xs leading-5 text-[var(--text-secondary)]">
          <summary className="cursor-pointer font-medium">{t('video.capabilities.title')} · {routingLabel}</summary>
          <p>
            {t(usesGlobalApiKeyOnlyForModel(selectedModel) ? 'video.apiKey.global'
              : requiresDedicatedApiKey ? 'video.apiKey.dedicated' : 'video.apiKey.order', { provider: dedicatedProviderLabel })}
          </p>
          {capabilityRows.map((capability) => (
            <div key={capability.key} className="flex items-start justify-between gap-3 text-[11px]">
              <span className="pt-1 text-[var(--text-secondary)]">{capability.label}</span>
              <span
                className={`max-w-[70%] rounded border px-2 py-1 text-right leading-relaxed ${
                  capability.tone === 'success'
                    ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                    : capability.tone === 'muted'
                      ? 'border-[var(--border-primary)] bg-[var(--bg-hover)] text-[var(--text-muted)]'
                      : 'border-[var(--accent-border)] bg-[var(--accent-bg)]/40 text-[var(--text-primary)]'
                }`}
              >
                {capability.value}
              </span>
            </div>
          ))}
        </details>
        {selectedModelId === 'veo_3_1-fast' && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--text-tertiary)] uppercase">{t('video.quality.label')}</span>
            <div className="flex gap-1">
              <button
                onClick={() => handleVeoFastQualityChange('standard')}
                aria-pressed={veoFastQuality === 'standard'}
                disabled={isGenerating}
                className={`
                  px-3 py-1.5 rounded-md text-xs transition-all
                  ${
                    veoFastQuality === 'standard'
                      ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                      : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)] hover:text-[var(--text-secondary)]'
                  }
                  ${isGenerating ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                `}
              >
                {t('video.quality.standard')}
              </button>
              <button
                onClick={() => handleVeoFastQualityChange('4k')}
                aria-pressed={veoFastQuality === '4k'}
                disabled={isGenerating}
                className={`
                  px-3 py-1.5 rounded-md text-xs transition-all
                  ${
                    veoFastQuality === '4k'
                      ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                      : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)] hover:text-[var(--text-secondary)]'
                  }
                  ${isGenerating ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                `}
              >
                4K
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="min-w-0 space-y-4">
        <div className="shot-video-settings">
          <VideoSettingsPanel
            aspectRatio={aspectRatio}
            onAspectRatioChange={onAspectRatioChange}
            duration={duration}
            onDurationChange={setDuration}
            modelType={modelType}
            disabled={isGenerating}
            supportedAspectRatios={selectedModel?.params.supportedAspectRatios}
            supportedDurations={selectedModel?.params.supportedDurations}
          />
        </div>

      <div role="status" data-video-inputs className="space-y-1 rounded-lg bg-[var(--bg-secondary)] p-3 text-xs leading-5 text-[var(--text-secondary)]">
        {plan && (
          <>
            <p className="font-semibold text-[var(--text-primary)]">
              {t('video.plan.send', { inputs: inputLabels.join(listSeparator), ratio: aspectRatio, duration })}
            </p>
            {ignored.length > 0 && <p>{t('video.plan.ignored', { items: ignored.join(listSeparator) })}</p>}
            {plan.composite && <p>{t('video.plan.composites')}</p>}
          </>
        )}
        {resolvedGenerateBlockReason && <p className="font-medium text-[var(--warning-text)]">{resolvedGenerateBlockReason}</p>}
        {shot.interval?.status === 'failed' && <p>{t('status.retryCost')}</p>}
      </div>
      <button
        type="button"
        data-task-action="video"
        onClick={handleGenerate}
        disabled={!canGenerate || isGenerating}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-3 py-3 text-sm font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isGenerating ? (
          <>
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
            {t('video.button.generating', {
              aspectRatio,
              target: modelType === 'sora' ? t('video.seconds', { count: duration }) : selectedModel?.name || '',
            })}
          </>
        ) : generateButtonLabel}
      </button>
      {hasBrokenVideoReference && (
        <p className="text-xs leading-5 text-[var(--warning-text)]">{t('video.brokenReference')}</p>
      )}

      {videoDownloadFailure && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-text)]" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--warning-text)]">
                {t('video.downloadFailure.title')}
              </div>
              <div className="mt-0.5 text-[11px] leading-5 text-[var(--text-secondary)]">
                {t('video.downloadFailure.detail', { attempts: videoDownloadFailure.attempts })}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyVideoDownloadLink}
            title={t('video.downloadFailure.copyTitle')}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--warning-text)] transition-colors hover:bg-[var(--bg-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--warning)]/40"
          >
            {isDownloadLinkCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {isDownloadLinkCopied ? t('video.downloadFailure.copied') : t('video.downloadFailure.copy')}
          </button>
        </div>
      )}

      {videoHistory.length > 0 && (
        <details
          className="space-y-2 text-xs text-[var(--text-secondary)]"
          onToggle={(event) => setShowHistory(event.currentTarget.open)}
        >
          <summary className="cursor-pointer">{t('video.history.title')} · {t('video.history.versions', { count: videoHistory.length })}</summary>
          {showHistory && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {videoHistory.map((url, index) => (
              <VideoHistoryItem key={`${index}-${url.slice(0, 12)}`} url={url} />
            ))}
          </div>
          )}
        </details>
      )}
      </div>
    </div>
  );
};

export default VideoGenerator;
