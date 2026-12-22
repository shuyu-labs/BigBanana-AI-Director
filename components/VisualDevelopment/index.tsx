import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Users, Sparkles, RefreshCw, Loader2, MapPin, Archive, X, Search, Trash2, Package, Link2 } from 'lucide-react';
import { AUTO_PRODUCTION_CANCELLED, WorkspaceEpisode, CharacterVariation, Character, CharacterVoiceBinding, Scene, Prop, AspectRatio, AssetLibraryItem, CharacterTurnaroundPanel, VisualDevelopmentController } from '../../core/types';
import { generateImage, generateVisualPrompts, generateCharacterTurnaroundPanels, generateCharacterTurnaroundImage, generateCharacterThreeViewImage, extractPropFieldsFromText } from '../../services/aiService';
import {
  AccountSetupGuideKind,
  getAccountSetupErrorMessage,
  getAccountSetupGuideKindForError,
  getAccountSetupTargetTab,
} from '../../services/accountSetupGuide';
import { 
  getRegionalPrefix, 
  handleImageUpload, 
  getProjectLanguage, 
  getProjectVisualStyle,
  delay,
  generateId,
  compareIds 
} from './utils';
import { DEFAULTS, STYLES } from './constants';
import { hasInFlightGenerationStates } from '../../services/generationStateService';
import ImagePreviewModal from './ImagePreviewModal';
import CharacterCard from './CharacterCard';
import SceneCard from './SceneCard';
import PropCard from './PropCard';
import PropAIAssistModal from './PropAIAssistModal';
import WardrobeModal from './WardrobeModal';
import TurnaroundModal from './TurnaroundModal';
import VoiceBindingModal from './VoiceBindingModal';
import { getCharacterVoiceBinding, getVoiceLabel, withCharacterVoiceBinding } from '../../services/voiceCastService';
import { logVoiceEvent } from '../../services/voiceLayerEvents';
import { useAlert } from '../GlobalAlert';
import { getAllAssetLibraryItems, saveAssetToLibrary, deleteAssetFromLibrary, loadSeriesProject, saveSeriesProject } from '../../services/workspaceRepository';
import { applyLibraryItemToProject, applyLibraryItemToSeriesProject, createLibraryItemFromCharacter, createLibraryItemFromScene, createLibraryItemFromProp, cloneCharacterForProject } from '../../services/assetLibraryService';
import { AspectRatioSelector } from '../AspectRatioSelector';
import { resolveProjectAspectRatio } from '../../services/projectAspectRatioService';
import { updatePromptWithVersion } from '../../services/promptVersionService';
import CharacterLibraryPickerModal from './CharacterLibraryPicker';
import ProjectAssetPicker from './ProjectAssetPicker';
import { SeriesProject } from '../../core/types';
import SystemNotificationToggle from '../SystemNotificationToggle';
import { sendBrowserNotification } from '../../services/browserNotificationService';
import AssetGallery, { AssetFilter, AssetFilters } from './AssetGallery';
import LazyImage from '../LazyImage';
import {
  assessDestructiveEpisodeChange,
  createDestructiveChangeApproval,
} from '../../services/destructiveChangeGuard';

interface Props {
  project: WorkspaceEpisode;
  onOpenScript: () => void;
  onOpenLibrary: () => void;
  onOpenAccount: (path: string) => void;
  seriesProject?: SeriesProject | null;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
  onApiKeyError?: (error: any) => boolean;
  onRequestBriefSetup?: () => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
  onRegisterController?: (controller: VisualDevelopmentController | null) => void;
}

type ReferenceSheetMode = 'turnaround' | 'threeView';

const VisualDevelopment: React.FC<Props> = ({
  project,
  onOpenScript,
  onOpenLibrary,
  onOpenAccount,
  seriesProject,
  updateProject,
  onApiKeyError,
  onRequestBriefSetup,
  onGeneratingChange,
  onRegisterController,
}) => {
  const { showAlert } = useAlert();
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const projectRef = useRef(project);
  const stageActive = useRef(true);
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('all');
  const [selection, setSelection] = useState<{ kind: 'character' | 'scene' | 'prop'; id?: string }>();
  const [batchProgress, setBatchProgress] = useState<{current: number, total: number} | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [libraryItems, setLibraryItems] = useState<AssetLibraryItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'character' | 'scene' | 'prop'>('all');
  const [libraryProjectFilter, setLibraryProjectFilter] = useState('all');
  const [replaceTargetCharId, setReplaceTargetCharId] = useState<string | null>(null);
  const [turnaroundDialog, setTurnaroundDialog] = useState<{ charId: string; mode: ReferenceSheetMode } | null>(null);
  const [voiceBindingCharId, setVoiceBindingCharId] = useState<string | null>(null);
  const [showCharLibraryPicker, setShowCharLibraryPicker] = useState(false);
  const [showSceneLibraryPicker, setShowSceneLibraryPicker] = useState(false);
  const [showPropLibraryPicker, setShowPropLibraryPicker] = useState(false);
  const [pickerProject, setPickerProject] = useState<SeriesProject | null>(null);
  const [propAiAssistTargetId, setPropAiAssistTargetId] = useState<string | null>(null);
  const [isPropAiAssistLoading, setIsPropAiAssistLoading] = useState(false);

  const getAssetTypeLabel = (type: 'character' | 'scene' | 'prop') => {
    return t(`common:itemTypes.${type}`);
  };

  const getLibraryFilterLabel = (type: 'all' | 'character' | 'scene' | 'prop') => {
    return t(`common:itemTypes.${type}`);
  };

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const withDestructiveApproval = (
    previous: WorkspaceEpisode,
    next: WorkspaceEpisode,
    reason: string
  ): WorkspaceEpisode => {
    const assessment = assessDestructiveEpisodeChange(previous, next);
    if (!assessment.requiresConfirmation) return next;
    return {
      ...next,
      destructiveChangeApproval: createDestructiveChangeApproval(assessment.fingerprint, reason),
    };
  };

  const loadPickerProject = async (): Promise<SeriesProject | null> => {
    if (!project.projectId) return null;
    try {
      const sp = await loadSeriesProject(project.projectId);
      setPickerProject(sp);
      return sp;
    } catch { return null; }
  };

  const upsertEpisodeRef = <TRef,>(
    refs: TRef[] | undefined,
    key: string,
    getKey: (ref: TRef) => string,
    nextRef: TRef
  ): TRef[] => {
    const currentRefs = refs || [];
    const hasRef = currentRefs.some(ref => getKey(ref) === key);
    if (!hasRef) return [...currentRefs, nextRef];
    return currentRefs.map(ref => (getKey(ref) === key ? nextRef : ref));
  };

  const upsertCharacterRef = (characterId: string, syncedVersion: number) =>
    upsertEpisodeRef(
      project.characterRefs,
      characterId,
      ref => ref.characterId,
      { characterId, syncedVersion, syncStatus: 'synced' as const }
    );

  const upsertSceneRef = (sceneId: string, syncedVersion: number) =>
    upsertEpisodeRef(
      project.sceneRefs,
      sceneId,
      ref => ref.sceneId,
      { sceneId, syncedVersion, syncStatus: 'synced' as const }
    );

  const upsertPropRef = (propId: string, syncedVersion: number) =>
    upsertEpisodeRef(
      project.propRefs,
      propId,
      ref => ref.propId,
      { propId, syncedVersion, syncStatus: 'synced' as const }
    );

  const appendLinkedLibraryAsset = <
    TAsset extends { id: string; version?: number },
    TField extends 'characters' | 'scenes' | 'props',
    TRefField extends 'characterRefs' | 'sceneRefs' | 'propRefs'
  >(params: {
    asset: TAsset;
    idPrefix: 'char' | 'scene' | 'prop';
    field: TField;
    refField: TRefField;
    upsertRef: (assetId: string, syncedVersion: number) => WorkspaceEpisode[TRefField];
    onDone: () => void;
  }) => {
    if (!project.scriptData) return;

    const { asset, idPrefix, field, refField, upsertRef, onDone } = params;
    const linkedAsset = {
      ...asset,
      id: generateId(idPrefix),
      libraryId: asset.id,
      libraryVersion: asset.version || 1,
    };
    const nextRefs = upsertRef(asset.id, asset.version || 1);

    updateProject(prev => {
      const currentScriptData = prev.scriptData!;
      const currentItems = ((currentScriptData as any)[field] || []) as any[];
      return {
        ...prev,
        scriptData: invalidateShotGenerationMeta({
          ...currentScriptData,
          [field]: [...currentItems, linkedAsset],
        }),
        [refField]: nextRefs,
      };
    });

    onDone();
  };

  const cloneScriptData = <T extends WorkspaceEpisode['scriptData']>(scriptData: T): T => {
    if (!scriptData) return scriptData;

    // Script data can contain many large data URLs. Clone the mutable record
    // graph while reusing primitive strings, which are immutable and costly to
    // serialize repeatedly when an asset card changes status or prompt.
    const cloneValue = (value: any): any => {
      if (Array.isArray(value)) return value.map(cloneValue);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, nestedValue]) => [key, cloneValue(nestedValue)])
        );
      }
      return value;
    };

    return cloneValue(scriptData) as T;
  };

  type ScriptAssetFields = {
    characters: Character;
    scenes: Scene;
    props: Prop;
  };

  const updateScriptAsset = <K extends keyof ScriptAssetFields>(
    previous: WorkspaceEpisode,
    field: K,
    assetId: string,
    update: (asset: ScriptAssetFields[K]) => ScriptAssetFields[K]
  ): WorkspaceEpisode => {
    const scriptData = previous.scriptData;
    if (!scriptData) return previous;

    // Older or partially generated script data can omit the optional props
    // array. Treat it as empty so an update for a missing asset is a no-op,
    // matching the previous guarded behavior instead of throwing.
    const assets = ((scriptData[field] || []) as ScriptAssetFields[K][]);
    const index = assets.findIndex((asset) => compareIds(asset.id, assetId));
    if (index < 0) return previous;

    const nextAsset = update(assets[index]);
    if (nextAsset === assets[index]) return previous;

    const nextAssets = assets.slice();
    nextAssets[index] = nextAsset;
    return {
      ...previous,
      scriptData: {
        ...scriptData,
        [field]: nextAssets,
      } as NonNullable<WorkspaceEpisode['scriptData']>,
    };
  };

  const invalidateShotGenerationMeta = <T extends WorkspaceEpisode['scriptData']>(scriptData: T): T => {
    if (!scriptData) return scriptData;
    return {
      ...scriptData,
      generationMeta: {
        ...(scriptData.generationMeta || {}),
        shotsKey: undefined,
        generatedAt: Date.now()
      }
    } as T;
  };

  const resolveSelectedReferenceSheetMode = (
    character?: Character,
    targetImage?: string
  ): ReferenceSheetMode | undefined => {
    if (!character) return undefined;

    const effectiveImage = targetImage || character.referenceImage;
    if (!effectiveImage) return undefined;

    if (character.turnaround?.status === 'completed' && character.turnaround.imageUrl === effectiveImage) {
      return 'turnaround';
    }
    if (character.threeView?.status === 'completed' && character.threeView.imageUrl === effectiveImage) {
      return 'threeView';
    }
    return undefined;
  };

  const syncCharacterReferenceImage = (character: Character, nextImage: string) => {
    const { nextCurrent, nextHistory } = swapReferenceImageWithHistory(
      character.referenceImage,
      character.referenceImageHistory,
      nextImage
    );
    character.referenceImage = nextCurrent;
    character.referenceImageHistory = finalizeReferenceHistory(nextHistory);
    character.referenceSheetMode = resolveSelectedReferenceSheetMode(character, nextCurrent);
    character.status = 'completed';
  };

  const setCharacterReferenceSheetMode = (charId: string, mode: ReferenceSheetMode) => {
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      if (!c) return prev;

      const targetImage = mode === 'turnaround' ? c.turnaround?.imageUrl : c.threeView?.imageUrl;
      if (targetImage) {
        syncCharacterReferenceImage(c, targetImage);
      } else {
        c.referenceSheetMode = mode;
      }
      return { ...prev, scriptData: newData };
    });
  };

  useEffect(() => {
    const handler = () => {
      loadPickerProject().then(sp => { if (sp) setShowCharLibraryPicker(true); });
    };
    window.addEventListener('openCharacterLibraryPicker', handler);
    return () => window.removeEventListener('openCharacterLibraryPicker', handler);
  }, [project.projectId]);

  // 横竖屏选择状态（从持久化配置读取）
  const [aspectRatio, setAspectRatioState] = useState<AspectRatio>(() => resolveProjectAspectRatio(project));
  
  // 包装 setAspectRatio，同时持久化到模型配置
  const setAspectRatio = (ratio: AspectRatio) => {
    setAspectRatioState(ratio);
    if (project.aspectRatio === ratio) return;
    updateProject({ aspectRatio: ratio });
  };
  

  // 获取项目配置
  useEffect(() => {
    if (!project.aspectRatio || project.aspectRatio === aspectRatio) return;
    setAspectRatioState(project.aspectRatio);
  }, [project.id, project.aspectRatio, aspectRatio]);

  const language = getProjectLanguage(project.language, project.scriptData?.language);
  const visualStyle = getProjectVisualStyle(project.visualStyle, project.scriptData?.visualStyle);
  const genre = project.scriptData?.genre || DEFAULTS.genre;
  const shotPromptModel = project.shotGenerationModel || project.scriptData?.shotGenerationModel || DEFAULTS.modelVersion;
  const projectDisplayName =
    project.title?.trim() ||
    project.scriptData?.title?.trim() ||
    t('visualDevelopment:page.projectFallback');

  const notifyAssetCompletion = (
    kind: 'character' | 'scene' | 'prop' | 'variation' | 'turnaround-panels' | 'turnaround-image' | 'three-view',
    title: string,
    body: string,
    tag: string
  ) => {
    void sendBrowserNotification({
      title,
      body: `${body} · ${projectDisplayName}`,
      tag: `stage-assets-${project.id}-${tag}`,
    });
  };

  const notifyBatchCompletion = (
    kind: 'character' | 'scene' | 'prop',
    successCount: number,
    totalCount: number
  ) => {
    const label = getAssetTypeLabel(kind);
    notifyAssetCompletion(
      kind,
      t('visualDevelopment:page.notifications.batchCompletedTitle', { type: label }),
      t('visualDevelopment:page.notifications.batchCompletedBody', {
        successCount,
        totalCount,
        type: label,
      }),
      `batch-${kind}`
    );
  };

  const openAccountSetup = (guideKind: AccountSetupGuideKind) => {
    const tab = getAccountSetupTargetTab(guideKind);
    onOpenAccount(`/account?tab=${tab}&intent=setup-generation`);
  };

  const maybeHandleAccountSetupError = (errorOrMessage: unknown): boolean => {
    const guideKind = getAccountSetupGuideKindForError(errorOrMessage);

    if (guideKind) {
      const targetTab = getAccountSetupTargetTab(guideKind);
      const confirmText =
        targetTab === 'billing'
          ? t('visualDevelopment:page.account.goTopUp')
          : targetTab === 'tokens'
            ? t('visualDevelopment:page.account.goCreateToken')
            : t('visualDevelopment:page.account.goAccountCenter');

      showAlert(
        guideKind === 'insufficient-quota'
          ? t('visualDevelopment:page.account.insufficientQuotaGuide')
          : t('visualDevelopment:page.account.missingApiKeyGuide'),
        {
          title: guideKind === 'insufficient-quota'
            ? t('visualDevelopment:page.account.insufficientQuotaTitle')
            : t('visualDevelopment:page.account.setupRequiredTitle'),
          type: 'warning',
          showCancel: true,
          confirmText,
          cancelText: t('visualDevelopment:page.account.later'),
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

  /**
   * 组件加载时，检测并重置卡住的生成状态
   * 解决关闭页面后重新打开时，状态仍为"generating"导致无法重新生成的问题
   */
  useEffect(() => {
    if (!project.scriptData) return;

    const hasStuckCharacters = project.scriptData.characters.some(char => {
      // 检查角色本身是否卡住
      const isCharStuck = char.status === 'generating' && !char.referenceImage;
      // 检查角色变体是否卡住
      const hasStuckVariations = char.variations?.some(v => v.status === 'generating' && !v.referenceImage);
      return isCharStuck || hasStuckVariations;
    });

    const hasStuckScenes = project.scriptData.scenes.some(scene => 
      scene.status === 'generating' && !scene.referenceImage
    );

    const hasStuckProps = (project.scriptData.props || []).some(prop =>
      prop.status === 'generating' && !prop.referenceImage
    );

    if (hasStuckCharacters || hasStuckScenes || hasStuckProps) {
      console.log('🔧 检测到卡住的生成状态，正在重置...');
      const newData = cloneScriptData(project.scriptData);
      
      // 重置角色状态
      newData.characters = newData.characters.map(char => ({
        ...char,
        status: char.status === 'generating' ? 'failed' as const : char.status,
        variations: char.variations?.map(v => ({
          ...v,
          status: v.status === 'generating' ? 'failed' as const : v.status
        }))
      }));
      
      // 重置场景状态
      newData.scenes = newData.scenes.map(scene => ({
        ...scene,
        status: scene.status === 'generating' ? 'failed' as const : scene.status
      }));

      // 重置道具状态
      if (newData.props) {
        newData.props = newData.props.map(prop => ({
          ...prop,
          status: prop.status === 'generating' ? 'failed' as const : prop.status
        }));
      }
      
      updateProject({ scriptData: newData });
    }
  }, []); // 进入资产页时执行一次，清理离开页面后遗留的 generating 状态

  useEffect(() => {
    onGeneratingChange?.(!!batchProgress || hasInFlightGenerationStates(project, { includeScriptCheckpoint: false }));
  }, [batchProgress, project, onGeneratingChange]);

  // 组件卸载时重置生成状态
  useEffect(() => {
    stageActive.current = true;
    return () => {
      stageActive.current = false;
      onGeneratingChange?.(false);
    };
  }, []);

  const refreshLibrary = async () => {
    try {
      const items = await getAllAssetLibraryItems();
      setLibraryItems(items);
    } catch (e) {
      console.error('Failed to load asset library', e);
    } finally {
      setLibraryLoading(false);
    }
  };

  const openLibrary = (filter: 'all' | 'character' | 'scene' | 'prop', targetCharId: string | null = null) => {
    setLibraryFilter(filter);
    setReplaceTargetCharId(targetCharId);
    setLibraryLoading(true);
    setShowLibraryModal(true);
    void refreshLibrary();
  };

  const setShapeReferenceImage = (
    scriptData: NonNullable<WorkspaceEpisode['scriptData']>,
    type: 'character' | 'scene' | 'prop',
    id: string,
    image?: string
  ): boolean => {
    if (type === 'character') {
      const target = scriptData.characters.find(c => compareIds(c.id, id));
      if (!target) return false;
      target.shapeReferenceImage = image;
      return true;
    }
    if (type === 'scene') {
      const target = scriptData.scenes.find(s => compareIds(s.id, id));
      if (!target) return false;
      target.shapeReferenceImage = image;
      return true;
    }
    const target = (scriptData.props || []).find(p => compareIds(p.id, id));
    if (!target) return false;
    target.shapeReferenceImage = image;
    return true;
  };

  const MAX_REFERENCE_HISTORY = 6;

  const normalizeReferenceHistory = (history?: string[]): string[] =>
    (history || []).filter(Boolean);

  const pushReferenceHistory = (history: string[] | undefined, image?: string): string[] => {
    if (!image) return history || [];
    const next = [image, ...normalizeReferenceHistory(history).filter(item => item !== image)];
    return next.slice(0, MAX_REFERENCE_HISTORY);
  };

  const finalizeReferenceHistory = (history: string[]): string[] | undefined =>
    history.length > 0 ? history : undefined;

  const swapReferenceImageWithHistory = (
    current: string | undefined,
    history: string[] | undefined,
    nextImage: string
  ): { nextCurrent: string; nextHistory: string[] } => {
    const cleaned = normalizeReferenceHistory(history).filter(item => item !== nextImage);
    const nextHistory = current && current !== nextImage
      ? [current, ...cleaned.filter(item => item !== current)]
      : cleaned;
    return {
      nextCurrent: nextImage,
      nextHistory: nextHistory.slice(0, MAX_REFERENCE_HISTORY)
    };
  };

  const shapeReferenceStyleInstruction = `\n\nREFERENCE RULES: Use provided reference image ONLY for shape/silhouette/proportions/composition anchors. Do NOT copy the reference image's color grading, texture treatment, lighting style, or rendering medium.\nSTYLE LOCK: Final output MUST match the current project visual style (${visualStyle}).`;

  /**
   * 生成资源（角色或场景）
   */
  const handleGenerateAsset = async (
    type: 'character' | 'scene',
    id: string,
    options?: { notifyOnSuccess?: boolean; notifyOnError?: boolean }
  ): Promise<boolean> => {
    const scriptSnapshot = project.scriptData;
    if (!scriptSnapshot) return false;

    // 设置生成状态
    updateProject(prev => {
      if (!prev.scriptData) return prev;
      const field = type === 'character' ? 'characters' : 'scenes';
      return updateScriptAsset(prev, field, id, (asset) =>
        asset.status === 'generating' ? asset : { ...asset, status: 'generating' }
      );
    });

    try {
      let prompt = "";
      let negativePrompt = "";
      let characterReferenceImages: string[] = [];
      let characterHasTurnaroundReference = false;
      let characterHasThreeViewReference = false;
      let shapeReferenceImage: string | undefined;

      if (type === 'character') {
        const char = scriptSnapshot.characters.find(c => compareIds(c.id, id));
        if (char) {
          shapeReferenceImage = char.shapeReferenceImage;
          if (shapeReferenceImage) {
            characterReferenceImages.push(shapeReferenceImage);
          } else if (char.referenceImage) {
            characterReferenceImages.push(char.referenceImage);
            const selectedReferenceSheetMode = resolveSelectedReferenceSheetMode(char, char.referenceImage);
            characterHasTurnaroundReference = selectedReferenceSheetMode === 'turnaround';
            characterHasThreeViewReference = selectedReferenceSheetMode === 'threeView';
          }

          if (char.visualPrompt) {
            prompt = char.visualPrompt;
            negativePrompt = char.negativePrompt || '';
          } else {
            const prompts = await generateVisualPrompts('character', char, genre, shotPromptModel, visualStyle, language, undefined, seriesProject?.worldview);
            prompt = prompts.visualPrompt;
            negativePrompt = prompts.negativePrompt;

            // 保存生成的提示词
            updateProject(prev => {
              if (!prev.scriptData) return prev;
              return updateScriptAsset(prev, 'characters', id, (character) => ({
                ...character,
                promptVersions: updatePromptWithVersion(
                  character.visualPrompt,
                  prompts.visualPrompt,
                  character.promptVersions,
                  'ai-generated',
                  'Auto-generated character prompt'
                ),
                visualPrompt: prompts.visualPrompt,
                negativePrompt: prompts.negativePrompt,
              }));
            });
          }
        }
      } else {
        const scene = scriptSnapshot.scenes.find(s => compareIds(s.id, id));
        if (scene) {
          shapeReferenceImage = scene.shapeReferenceImage;
          if (scene.visualPrompt) {
            prompt = scene.visualPrompt;
            negativePrompt = scene.negativePrompt || '';
          } else {
            const prompts = await generateVisualPrompts('scene', scene, genre, shotPromptModel, visualStyle, language, undefined, seriesProject?.worldview);
            prompt = prompts.visualPrompt;
            negativePrompt = prompts.negativePrompt;

            // 保存生成的提示词
            updateProject(prev => {
              if (!prev.scriptData) return prev;
              return updateScriptAsset(prev, 'scenes', id, (scene) => ({
                ...scene,
                promptVersions: updatePromptWithVersion(
                  scene.visualPrompt,
                  prompts.visualPrompt,
                  scene.promptVersions,
                  'ai-generated',
                  'Auto-generated scene prompt'
                ),
                visualPrompt: prompts.visualPrompt,
                negativePrompt: prompts.negativePrompt,
              }));
            });
          }
        }
      }

      // 娣诲姞鍦板煙鐗瑰緛鍓嶇紑
      const regionalPrefix = getRegionalPrefix(language, type);
      let enhancedPrompt = regionalPrefix + prompt;

      // Scene image: enforce environment-only composition to avoid accidental people.
      if (type === 'scene') {
        enhancedPrompt += '. IMPORTANT: This is a pure environment/background scene with absolutely NO people, NO human figures, NO characters, NO silhouettes, NO crowds - empty scene only.';
      }

      if (shapeReferenceImage) {
        enhancedPrompt += shapeReferenceStyleInstruction;
      }

      // 生成图片（使用选择的横竖屏比例）
      if (type === 'character' && characterReferenceImages.length > 0 && !shapeReferenceImage) {
        enhancedPrompt += '\n\nIMPORTANT IDENTITY LOCK: Use the provided references as the same character identity anchor. Keep face, hairstyle, body proportions, outfit materials, and signature accessories consistent. Do NOT redesign this character.';
        if (characterHasTurnaroundReference) {
          enhancedPrompt += ' If a 3x3 turnaround sheet is included, prioritize the panel that matches the camera angle and preserve angle-specific details.';
        }
        if (characterHasThreeViewReference) {
          enhancedPrompt += ' If a three-view sheet is included, use its front, side, back, and portrait views to preserve silhouette, outfit structure, and identity.';
        }
      }

      const referenceImagesForGeneration = shapeReferenceImage
        ? [shapeReferenceImage]
        : type === 'character'
          ? characterReferenceImages
          : [];
      if (!stageActive.current) return false;
      let optimizedPrompt = '';
      const imageUrl = await generateImage(
        enhancedPrompt,
        referenceImagesForGeneration,
        aspectRatio,
        false,
        type === 'character' && !shapeReferenceImage ? characterHasTurnaroundReference : false,
        negativePrompt,
        {
          ...(shapeReferenceImage
            ? { referencePackType: 'shape' as const }
            : type === 'character'
              ? { referencePackType: 'character' as const }
              : { referencePackType: 'scene' as const }),
          onAutoOptimizedPrompt: ({ optimizedPrompt: nextPrompt }) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      // 更新状态
      updateProject(prev => {
        if (!prev.scriptData) return prev;
        if (type === 'character') {
          return updateScriptAsset(prev, 'characters', id, (character) => {
            const nextCharacter = { ...character };
            if (optimizedPrompt && optimizedPrompt !== nextCharacter.visualPrompt) {
              nextCharacter.promptVersions = updatePromptWithVersion(
                nextCharacter.visualPrompt,
                optimizedPrompt,
                nextCharacter.promptVersions,
                'system',
                'Safety-optimized after image moderation block'
              );
              nextCharacter.visualPrompt = optimizedPrompt;
            }
            syncCharacterReferenceImage(nextCharacter, imageUrl);
            return nextCharacter;
          });
        }

        return updateScriptAsset(prev, 'scenes', id, (scene) => {
          const nextScene = { ...scene };
          if (optimizedPrompt && optimizedPrompt !== nextScene.visualPrompt) {
            nextScene.promptVersions = updatePromptWithVersion(
              nextScene.visualPrompt,
              optimizedPrompt,
              nextScene.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            nextScene.visualPrompt = optimizedPrompt;
          }
          if (nextScene.referenceImage && nextScene.referenceImage !== imageUrl) {
            nextScene.referenceImageHistory = finalizeReferenceHistory(
              pushReferenceHistory(nextScene.referenceImageHistory, nextScene.referenceImage)
            );
          }
          nextScene.referenceImage = imageUrl;
          nextScene.status = 'completed';
          return nextScene;
        });
      });

      const shouldNotify = options?.notifyOnSuccess !== false;
      if (shouldNotify) {
        if (type === 'character') {
          const char = scriptSnapshot.characters.find(c => compareIds(c.id, id));
          notifyAssetCompletion(
            'character',
            t('visualDevelopment:page.notifications.assetCompletedTitle', {
              type: getAssetTypeLabel('character'),
              name: char?.name || t('visualDevelopment:page.defaults.unnamedCharacter'),
            }),
            t('visualDevelopment:page.notifications.characterImageCompleted'),
            `character-${id}`
          );
        } else {
          const scene = scriptSnapshot.scenes.find(s => compareIds(s.id, id));
          notifyAssetCompletion(
            'scene',
            t('visualDevelopment:page.notifications.assetCompletedTitle', {
              type: getAssetTypeLabel('scene'),
              name: scene?.location || t('visualDevelopment:page.defaults.unnamedScene'),
            }),
            t('visualDevelopment:page.notifications.sceneImageCompleted'),
            `scene-${id}`
          );
        }
      }

      return true;

    } catch (e: any) {
      console.error(e);
      const optimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';
      // 设置失败状态
      updateProject(prev => {
        if (!prev.scriptData) return prev;
        if (type === 'character') {
          return updateScriptAsset(prev, 'characters', id, (character) => {
            const nextCharacter = { ...character, status: 'failed' as const };
            if (optimizedPrompt && optimizedPrompt !== nextCharacter.visualPrompt) {
              nextCharacter.promptVersions = updatePromptWithVersion(
                nextCharacter.visualPrompt,
                optimizedPrompt,
                nextCharacter.promptVersions,
                'system',
                'Safety-optimized after image moderation block'
              );
              nextCharacter.visualPrompt = optimizedPrompt;
            }
            return nextCharacter;
          });
        }

        return updateScriptAsset(prev, 'scenes', id, (scene) => {
          const nextScene = { ...scene, status: 'failed' as const };
          if (optimizedPrompt && optimizedPrompt !== nextScene.visualPrompt) {
            nextScene.promptVersions = updatePromptWithVersion(
              nextScene.visualPrompt,
              optimizedPrompt,
              nextScene.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            nextScene.visualPrompt = optimizedPrompt;
          }
          return nextScene;
        });
      });
      if (maybeHandleAccountSetupError(e)) {
        return false;
      }

      if (options?.notifyOnError !== false) {
        showAlert(
          getAccountSetupErrorMessage(e) ||
            t('visualDevelopment:page.alerts.assetGenerateFailed', {
              type: getAssetTypeLabel(type),
            }),
          { type: 'error' }
        );
      }

      return false;
    }
  };
  const handleBatchGenerate = async (type: 'character' | 'scene') => {
    const items = type === 'character' 
      ? project.scriptData?.characters 
      : project.scriptData?.scenes;
    
    if (!items) return;

    const itemsToGen = items.filter(i => !i.referenceImage);
    const isRegenerate = itemsToGen.length === 0;

    if (isRegenerate) {
      showAlert(t('visualDevelopment:page.alerts.confirmRegenerateAll', { type: getAssetTypeLabel(type) }), {
        type: 'warning',
        showCancel: true,
        onConfirm: async () => {
          await executeBatchGenerate(items, type);
        }
      });
      return;
    }

    await executeBatchGenerate(itemsToGen, type);
  };

  const executeBatchGenerate = async (targetItems: any[], type: 'character' | 'scene') => {
    setBatchProgress({ current: 0, total: targetItems.length });
    let successCount = 0;

    for (let i = 0; i < targetItems.length; i++) {
      if (i > 0) await delay(DEFAULTS.batchGenerateDelay);
      if (!stageActive.current) return;

      const success = await handleGenerateAsset(type, targetItems[i].id, {
        notifyOnSuccess: false,
        notifyOnError: false,
      });
      if (!stageActive.current) return;
      if (success) {
        successCount += 1;
      }
      setBatchProgress({ current: i + 1, total: targetItems.length });
    }

    setBatchProgress(null);
    if (targetItems.length > 0) {
      notifyBatchCompletion(type, successCount, targetItems.length);
    }
  };

  /**
   * 上传角色图片
   */
  const handleUploadCharacterImage = async (charId: string, file: File) => {
    try {
      const base64 = await handleImageUpload(file);

      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const char = newData.characters.find(c => compareIds(c.id, charId));
        if (char) {
          syncCharacterReferenceImage(char, base64);
        }
        return { ...prev, scriptData: newData };
      });
    } catch (e: any) {
      showAlert(e.message, { type: 'error' });
    }
  };

  /**
   * 上传场景图片
   */
  const handleUploadSceneImage = async (sceneId: string, file: File) => {
    try {
      const base64 = await handleImageUpload(file);

      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const scene = newData.scenes.find(s => compareIds(s.id, sceneId));
        if (scene) {
          if (scene.referenceImage && scene.referenceImage !== base64) {
            scene.referenceImageHistory = finalizeReferenceHistory(
              pushReferenceHistory(scene.referenceImageHistory, scene.referenceImage)
            );
          }
          scene.referenceImage = base64;
          scene.status = 'completed';
        }
        return { ...prev, scriptData: newData };
      });
    } catch (e: any) {
      showAlert(e.message, { type: 'error' });
    }
  };

  const handleUseCharacterHistory = (charId: string, imageUrl: string) => {
    if (!imageUrl) return;
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const char = newData.characters.find(c => compareIds(c.id, charId));
      if (!char || char.referenceImage === imageUrl) return prev;
      syncCharacterReferenceImage(char, imageUrl);
      return { ...prev, scriptData: newData };
    });
  };

  const handleUseSceneHistory = (sceneId: string, imageUrl: string) => {
    if (!imageUrl) return;
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const scene = newData.scenes.find(s => compareIds(s.id, sceneId));
      if (!scene || scene.referenceImage === imageUrl) return prev;
      const { nextCurrent, nextHistory } = swapReferenceImageWithHistory(
        scene.referenceImage,
        scene.referenceImageHistory,
        imageUrl
      );
      scene.referenceImage = nextCurrent;
      scene.referenceImageHistory = finalizeReferenceHistory(nextHistory);
      scene.status = 'completed';
      return { ...prev, scriptData: newData };
    });
  };

  const handleUsePropHistory = (propId: string, imageUrl: string) => {
    if (!imageUrl) return;
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const prop = (newData.props || []).find(p => compareIds(p.id, propId));
      if (!prop || prop.referenceImage === imageUrl) return prev;
      const { nextCurrent, nextHistory } = swapReferenceImageWithHistory(
        prop.referenceImage,
        prop.referenceImageHistory,
        imageUrl
      );
      prop.referenceImage = nextCurrent;
      prop.referenceImageHistory = finalizeReferenceHistory(nextHistory);
      prop.status = 'completed';
      return { ...prev, scriptData: newData };
    });
  };

  const handleUploadShapeReferenceImage = async (
    type: 'character' | 'scene' | 'prop',
    id: string,
    file: File
  ) => {
    try {
      const base64 = await handleImageUpload(file);
      updateProject(prev => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        setShapeReferenceImage(newData, type, id, base64);
        return { ...prev, scriptData: newData };
      });
      const typeLabel = getAssetTypeLabel(type);
      showAlert(t('visualDevelopment:page.alerts.shapeReferenceSet', { type: typeLabel }), { type: 'success' });
    } catch (e: any) {
      showAlert(e.message, { type: 'error' });
    }
  };

  const handleClearShapeReferenceImage = (
    type: 'character' | 'scene' | 'prop',
    id: string
  ) => {
    updateProject(prev => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const updated = setShapeReferenceImage(newData, type, id, undefined);
      if (!updated) return prev;
      return { ...prev, scriptData: newData };
    });
  };

  const handleAddCharacterToLibrary = (char: Character) => {
    const saveItem = async () => {
      try {
        const item = createLibraryItemFromCharacter(char, project);
        await saveAssetToLibrary(item);
        showAlert(t('visualDevelopment:page.alerts.addedToLibrary', { name: char.name }), { type: 'success' });
        refreshLibrary();
      } catch (e: any) {
        showAlert(e?.message || t('visualDevelopment:page.alerts.addToLibraryFailed'), { type: 'error' });
      }
    };

    if (!char.referenceImage) {
      showAlert(t('visualDevelopment:page.alerts.addCharacterWithoutReference'), {
        type: 'warning',
        showCancel: true,
        onConfirm: saveItem
      });
      return;
    }

    void saveItem();
  };

  const handleAddSceneToLibrary = (scene: Scene) => {
    const saveItem = async () => {
      try {
        const item = createLibraryItemFromScene(scene, project);
        await saveAssetToLibrary(item);
        showAlert(t('visualDevelopment:page.alerts.addedToLibrary', { name: scene.location }), { type: 'success' });
        refreshLibrary();
      } catch (e: any) {
        showAlert(e?.message || t('visualDevelopment:page.alerts.addToLibraryFailed'), { type: 'error' });
      }
    };

    if (!scene.referenceImage) {
      showAlert(t('visualDevelopment:page.alerts.addSceneWithoutReference'), {
        type: 'warning',
        showCancel: true,
        onConfirm: saveItem
      });
      return;
    }

    void saveItem();
  };

  const handleImportFromLibrary = async (item: AssetLibraryItem) => {
    try {
      if (project.projectId) {
        const seriesProject = await loadSeriesProject(project.projectId);
        const updatedSeriesProject = applyLibraryItemToSeriesProject(seriesProject, item);
        const importedAsset = item.type === 'character'
          ? updatedSeriesProject.characterLibrary.at(-1)
          : item.type === 'scene'
            ? updatedSeriesProject.sceneLibrary.at(-1)
            : updatedSeriesProject.propLibrary.at(-1);

        if (!importedAsset) {
          throw new Error(t('visualDevelopment:page.alerts.importFailed'));
        }

        await saveSeriesProject(updatedSeriesProject);

        if (item.type === 'character') {
          appendLinkedLibraryAsset({
            asset: importedAsset,
            idPrefix: 'char',
            field: 'characters',
            refField: 'characterRefs',
            upsertRef: upsertCharacterRef,
            onDone: () => undefined,
          });
        } else if (item.type === 'scene') {
          appendLinkedLibraryAsset({
            asset: importedAsset,
            idPrefix: 'scene',
            field: 'scenes',
            refField: 'sceneRefs',
            upsertRef: upsertSceneRef,
            onDone: () => undefined,
          });
        } else {
          appendLinkedLibraryAsset({
            asset: importedAsset,
            idPrefix: 'prop',
            field: 'props',
            refField: 'propRefs',
            upsertRef: upsertPropRef,
            onDone: () => undefined,
          });
        }

        showAlert(t('visualDevelopment:page.alerts.imported', { name: item.name }), { type: 'success' });
        return;
      }

      const updated = applyLibraryItemToProject(project, item);
      updateProject(() => ({
        ...updated,
        scriptData: invalidateShotGenerationMeta(updated.scriptData)
      }));
      showAlert(t('visualDevelopment:page.alerts.imported', { name: item.name }), { type: 'success' });
    } catch (e: any) {
      showAlert(e?.message || t('visualDevelopment:page.alerts.importFailed'), { type: 'error' });
    }
  };

  const handleReplaceCharacterFromLibrary = (item: AssetLibraryItem, targetId: string) => {
    if (item.type !== 'character') {
      showAlert(t('visualDevelopment:page.alerts.selectCharacterAsset'), { type: 'warning' });
      return;
    }
    if (!project.scriptData) return;

    const newData = cloneScriptData(project.scriptData);
    const index = newData.characters.findIndex((c) => compareIds(c.id, targetId));
    if (index === -1) return;

    const cloned = cloneCharacterForProject(item.data as Character);
    const previous = newData.characters[index];

    newData.characters[index] = {
      ...cloned,
      id: previous.id
    };

    const nextShots = project.shots.map((shot) => {
      if (!shot.characterVariations || !shot.characterVariations[targetId]) return shot;
      const { [targetId]: _removed, ...rest } = shot.characterVariations;
      return {
        ...shot,
        characterVariations: Object.keys(rest).length > 0 ? rest : undefined
      };
    });

    let nextRefs = project.characterRefs || [];
    if (previous.libraryId) {
      const hasOtherLinked = newData.characters.some(c => c.libraryId === previous.libraryId);
      if (!hasOtherLinked) {
        nextRefs = nextRefs.filter(ref => ref.characterId !== previous.libraryId);
      }
    }

    updateProject({
      scriptData: invalidateShotGenerationMeta(newData),
      shots: nextShots,
      characterRefs: nextRefs
    });
    showAlert(
      t('visualDevelopment:page.alerts.replacedCharacter', {
        previous: previous.name,
        next: cloned.name,
      }),
      { type: 'success' }
    );
    setShowLibraryModal(false);
    setReplaceTargetCharId(null);
  };

  const handleDeleteLibraryItem = async (itemId: string) => {
    try {
      await deleteAssetFromLibrary(itemId);
      setLibraryItems((prev) => prev.filter((item) => item.id !== itemId));
    } catch (e: any) {
      showAlert(e?.message || t('visualDevelopment:page.alerts.deleteAssetFailed'), { type: 'error' });
    }
  };

  /**
   * 保存角色提示词
   */
  const handleSaveCharacterPrompt = (charId: string, newPrompt: string) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const char = newData.characters.find(c => compareIds(c.id, charId));
    if (char) {
      char.promptVersions = updatePromptWithVersion(
        char.visualPrompt,
        newPrompt,
        char.promptVersions,
        'manual-edit'
      );
      char.visualPrompt = newPrompt;
      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    }
  };

  /**
   * 更新角色基本信息
   */
  const handleUpdateCharacterInfo = (charId: string, updates: { name?: string; gender?: string; age?: string; personality?: string }) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const char = newData.characters.find(c => compareIds(c.id, charId));
    if (char) {
      const previousName = char.name;
      if (updates.name !== undefined) char.name = updates.name;
      if (updates.gender !== undefined) char.gender = updates.gender;
      if (updates.age !== undefined) char.age = updates.age;
      if (updates.personality !== undefined) char.personality = updates.personality;
      // 角色改名时同步迁移按名称索引的音色绑定，避免剧本重建后丢失继承
      let nextVoiceCast = project.voiceCastByName;
      if (updates.name !== undefined && updates.name !== previousName) {
        const cast = { ...(project.voiceCastByName || {}) };
        const binding = char.voiceProfile || cast[previousName];
        delete cast[previousName];
        if (binding && updates.name.trim()) cast[updates.name] = binding;
        nextVoiceCast = Object.keys(cast).length ? cast : undefined;
      }
      updateProject({
        scriptData: invalidateShotGenerationMeta(newData),
        ...(nextVoiceCast !== project.voiceCastByName ? { voiceCastByName: nextVoiceCast } : {}),
      });
    }
  };

  /**
   * 保存角色配音音色绑定，并同步角色名索引以便剧本重新生成后继承
   */
  const handleSaveCharacterVoice = (charId: string, binding: CharacterVoiceBinding | undefined) => {
    updateProject(previous => withCharacterVoiceBinding(previous, charId, binding));
    logVoiceEvent('voice_binding_set', {
      characterId: charId,
      modelId: binding?.modelId,
      voiceId: binding?.voiceId,
      cleared: !binding,
    });
    setVoiceBindingCharId(null);
  };

  /**
   * 保存场景提示词
   */
  const handleSaveScenePrompt = (sceneId: string, newPrompt: string) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const scene = newData.scenes.find(s => compareIds(s.id, sceneId));
    if (scene) {
      scene.promptVersions = updatePromptWithVersion(
        scene.visualPrompt,
        newPrompt,
        scene.promptVersions,
        'manual-edit'
      );
      scene.visualPrompt = newPrompt;
      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    }
  };

  /**
   * 更新场景基本信息
   */
  const handleUpdateSceneInfo = (sceneId: string, updates: { location?: string; time?: string; atmosphere?: string }) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const scene = newData.scenes.find(s => compareIds(s.id, sceneId));
    if (scene) {
      if (updates.location !== undefined) scene.location = updates.location;
      if (updates.time !== undefined) scene.time = updates.time;
      if (updates.atmosphere !== undefined) scene.atmosphere = updates.atmosphere;
      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    }
  };

  /**
   * 新建角色
   */
  const handleAddCharacter = () => {
    if (!project.scriptData) return;
    
    const newChar: Character = {
      id: generateId('char'),
      name: t('visualDevelopment:page.defaults.newCharacterName'),
      gender: t('visualDevelopment:page.defaults.unset'),
      age: t('visualDevelopment:page.defaults.unset'),
      personality: t('visualDevelopment:page.defaults.toBeAdded'),
      visualPrompt: '',
      variations: [],
      status: 'pending'
    };

    const newData = cloneScriptData(project.scriptData);
    newData.characters.push(newChar);
    setSelection({ kind: 'character', id: newChar.id });
    setAssetFilter('all');
    updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    showAlert(t('visualDevelopment:page.alerts.newCharacterCreated'), { type: 'success' });
  };

  /**
   * 删除角色
   */
  const handleDeleteCharacter = (charId: string) => {
    if (!project.scriptData) return;
    const char = project.scriptData.characters.find(c => compareIds(c.id, charId));
    if (!char) return;

    showAlert(
      t('visualDevelopment:page.alerts.deleteCharacterConfirm', { name: char.name }),
      {
        type: 'warning',
        title: t('visualDevelopment:page.alerts.deleteCharacterTitle'),
        showCancel: true,
        confirmText: t('common:actions.delete'),
        cancelText: t('common:actions.cancel'),
        onConfirm: () => {
          updateProject((prev) => {
            if (!prev.scriptData) return prev;

            const newData = cloneScriptData(prev.scriptData);
            newData.characters = newData.characters.filter(c => !compareIds(c.id, charId));
            const nextShots = prev.shots.map(shot => {
              const nextCharacters = shot.characters.filter(cid => !compareIds(cid, charId));
              if (!shot.characterVariations) {
                if (nextCharacters.length === shot.characters.length) return shot;
                return { ...shot, characters: nextCharacters };
              }

              const nextVariations: Record<string, string> = {};
              Object.entries(shot.characterVariations as Record<string, string>).forEach(([key, value]) => {
                if (!compareIds(key, charId)) nextVariations[key] = value;
              });

              const hasVariationChanged = Object.keys(nextVariations).length !== Object.keys(shot.characterVariations).length;
              const hasCharacterChanged = nextCharacters.length !== shot.characters.length;
              if (!hasVariationChanged && !hasCharacterChanged) return shot;

              return {
                ...shot,
                characters: nextCharacters,
                characterVariations: Object.keys(nextVariations).length > 0 ? nextVariations : undefined,
              };
            });

            let nextRefs = prev.characterRefs || [];
            if (char.libraryId) {
              const hasOtherLinkedCharacter = newData.characters.some(c => c.libraryId === char.libraryId);
              if (!hasOtherLinkedCharacter) {
                nextRefs = nextRefs.filter(ref => ref.characterId !== char.libraryId);
              }
            }

            return withDestructiveApproval(
              prev,
              {
                ...prev,
                scriptData: invalidateShotGenerationMeta(newData),
                shots: nextShots,
                characterRefs: nextRefs,
              },
              'visual-development-delete-character'
            );
          });
          showAlert(t('visualDevelopment:page.alerts.characterDeleted', { name: char.name }), { type: 'success' });
        }
      }
    );
  };

  /**
   * 新建场景
   */
  const handleAddScene = () => {
    if (!project.scriptData) return;
    
    const newScene: Scene = {
      id: generateId('scene'),
      location: t('visualDevelopment:page.defaults.newSceneName'),
      time: t('visualDevelopment:page.defaults.unset'),
      atmosphere: t('visualDevelopment:page.defaults.toBeAdded'),
      visualPrompt: '',
      status: 'pending'
    };

    const newData = cloneScriptData(project.scriptData);
    newData.scenes.push(newScene);
    setSelection({ kind: 'scene', id: newScene.id });
    setAssetFilter('all');
    updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    showAlert(t('visualDevelopment:page.alerts.newSceneCreated'), { type: 'success' });
  };

  /**
   * 删除场景
   */
  const handleDeleteScene = (sceneId: string) => {
    if (!project.scriptData) return;
    const scene = project.scriptData.scenes.find(s => compareIds(s.id, sceneId));
    if (!scene) return;

    const linkedShotCount = project.shots.filter(shot => compareIds(shot.sceneId, sceneId)).length;

    showAlert(
      linkedShotCount > 0
        ? t('visualDevelopment:page.alerts.deleteSceneLinkedConfirm', {
            name: scene.location,
            count: linkedShotCount,
          })
        : t('visualDevelopment:page.alerts.deleteSceneConfirm', { name: scene.location }),
      {
        type: 'warning',
        title: t('visualDevelopment:page.alerts.deleteSceneTitle'),
        showCancel: true,
        confirmText: t('common:actions.delete'),
        cancelText: t('common:actions.cancel'),
        onConfirm: () => {
          updateProject((prev) => {
            if (!prev.scriptData) return prev;

            const newData = cloneScriptData(prev.scriptData);
            newData.scenes = newData.scenes.filter(s => !compareIds(s.id, sceneId));
            const nextShots = prev.shots.map((shot) => {
              if (!compareIds(shot.sceneId, sceneId)) return shot;
              return {
                ...shot,
                sceneId: '',
              };
            });
            let nextRefs = prev.sceneRefs || [];
            if (scene.libraryId) {
              const hasOtherLinkedScene = newData.scenes.some(s => s.libraryId === scene.libraryId);
              if (!hasOtherLinkedScene) {
                nextRefs = nextRefs.filter(ref => ref.sceneId !== scene.libraryId);
              }
            }

            return withDestructiveApproval(
              prev,
              {
                ...prev,
                scriptData: invalidateShotGenerationMeta(newData),
                shots: nextShots,
                sceneRefs: nextRefs,
              },
              'visual-development-delete-scene'
            );
          });
          showAlert(
            linkedShotCount > 0
              ? t('visualDevelopment:page.alerts.sceneDeletedUnlinked', {
                  name: scene.location,
                  count: linkedShotCount,
                })
              : t('visualDevelopment:page.alerts.sceneDeleted', { name: scene.location }),
            { type: 'success' }
          );
        }
      }
    );
  };

  const handleUseVariationHistory = (charId: string, varId: string, imageUrl: string) => {
    if (!imageUrl) return;
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const char = newData.characters.find(c => compareIds(c.id, charId));
      const variation = char?.variations?.find(v => compareIds(v.id, varId));
      if (!variation || variation.referenceImage === imageUrl) return prev;
      const { nextCurrent, nextHistory } = swapReferenceImageWithHistory(
        variation.referenceImage,
        variation.referenceImageHistory,
        imageUrl
      );
      variation.referenceImage = nextCurrent;
      variation.referenceImageHistory = finalizeReferenceHistory(nextHistory);
      variation.status = 'completed';
      return { ...prev, scriptData: newData };
    });
  };

  // ============================
  // 道具相关处理函数
  // ============================

  /**
   * 新建道具
   */
  const handleAddProp = () => {
    if (!project.scriptData) return;
    
    const newProp: Prop = {
      id: generateId('prop'),
      name: t('visualDevelopment:page.defaults.newPropName'),
      category: t('visualDevelopment:page.defaults.otherCategory'),
      description: '',
      visualPrompt: '',
      status: 'pending'
    };

    const newData = cloneScriptData(project.scriptData);
    if (!newData.props) newData.props = [];
    newData.props.push(newProp);
    setSelection({ kind: 'prop', id: newProp.id });
    setAssetFilter('all');
    updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    showAlert(t('visualDevelopment:page.alerts.newPropCreated'), { type: 'success' });
  };

  /**
   * 删除道具
   */
  const handleDeleteProp = (propId: string) => {
    if (!project.scriptData) return;
    const prop = (project.scriptData.props || []).find(p => compareIds(p.id, propId));
    if (!prop) return;

    showAlert(
      t('visualDevelopment:page.alerts.deletePropConfirm', { name: prop.name }),
      {
        type: 'warning',
        title: t('visualDevelopment:page.alerts.deletePropTitle'),
        showCancel: true,
        confirmText: t('common:actions.delete'),
        cancelText: t('common:actions.cancel'),
        onConfirm: () => {
          updateProject((prev) => {
            if (!prev.scriptData) return prev;

            const newData = cloneScriptData(prev.scriptData);
            newData.props = (newData.props || []).filter(p => !compareIds(p.id, propId));
            const nextShots = prev.shots.map(shot => {
              if (!shot.props || !shot.props.some(id => compareIds(id, propId))) return shot;
              return { ...shot, props: shot.props.filter(id => !compareIds(id, propId)) };
            });

            let nextRefs = prev.propRefs || [];
            if (prop.libraryId) {
              const hasOtherLinkedProp = (newData.props || []).some(p => p.libraryId === prop.libraryId);
              if (!hasOtherLinkedProp) {
                nextRefs = nextRefs.filter(ref => ref.propId !== prop.libraryId);
              }
            }

            return withDestructiveApproval(
              prev,
              {
                ...prev,
                scriptData: invalidateShotGenerationMeta(newData),
                shots: nextShots,
                propRefs: nextRefs,
              },
              'visual-development-delete-prop'
            );
          });
          showAlert(t('visualDevelopment:page.alerts.propDeleted', { name: prop.name }), { type: 'success' });
        }
      }
    );
  };

  /**
   * 生成道具图片
   */
  const handleGeneratePropAsset = async (
    propId: string,
    options?: { notifyOnSuccess?: boolean; notifyOnError?: boolean }
  ): Promise<boolean> => {
    const scriptSnapshot = project.scriptData;
    if (!scriptSnapshot) return false;

    // 设置生成状态
    updateProject(prev => {
      if (!prev.scriptData) return prev;
      return updateScriptAsset(prev, 'props', propId, (prop) =>
        prop.status === 'generating' ? prop : { ...prop, status: 'generating' }
      );
    });

    try {
      const prop = scriptSnapshot.props?.find(p => compareIds(p.id, propId));
      if (!prop) return false;

      let prompt = '';
      const shapeReferenceImage = prop.shapeReferenceImage;
      let negativePrompt = prop.negativePrompt || '';
      if (prop.visualPrompt) {
        prompt = prop.visualPrompt;
      } else {
        const prompts = await generateVisualPrompts(
          'prop',
          prop,
          genre,
          shotPromptModel,
          visualStyle,
          language,
          scriptSnapshot.artDirection,
          seriesProject?.worldview
        );
        prompt = prompts.visualPrompt;
        negativePrompt = prompts.negativePrompt || negativePrompt;

        // 保存 AI 生成的道具提示词和负面词，保证与角色/场景一致走统一链路
        updateProject(prev => {
          if (!prev.scriptData) return prev;
          return updateScriptAsset(prev, 'props', propId, (currentProp) => ({
            ...currentProp,
            promptVersions: updatePromptWithVersion(
              currentProp.visualPrompt,
              prompts.visualPrompt,
              currentProp.promptVersions,
              'ai-generated',
              'Auto-generated prop prompt'
            ),
            visualPrompt: prompts.visualPrompt,
            negativePrompt: prompts.negativePrompt,
          }));
        });
      }

      // Prop image: enforce object-only shot without human figures.
      if (!stageActive.current) return false;
      prompt += '. IMPORTANT: This is a standalone prop/item shot with absolutely NO people, NO human figures, NO characters - object only on clean/simple background.';
      if (shapeReferenceImage) {
        prompt += shapeReferenceStyleInstruction;
      }

      let optimizedPrompt = '';
      const imageUrl = await generateImage(
        prompt,
        shapeReferenceImage ? [shapeReferenceImage] : [],
        aspectRatio,
        false,
        false,
        negativePrompt,
        {
          ...(shapeReferenceImage
            ? { referencePackType: 'shape' as const }
            : { referencePackType: 'prop' as const }),
          onAutoOptimizedPrompt: ({ optimizedPrompt: nextPrompt }) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      // 更新状态
      updateProject(prev => {
        if (!prev.scriptData) return prev;
        return updateScriptAsset(prev, 'props', propId, (currentProp) => {
          const updated = { ...currentProp };
          if (optimizedPrompt && optimizedPrompt !== updated.visualPrompt) {
            updated.promptVersions = updatePromptWithVersion(
              updated.visualPrompt,
              optimizedPrompt,
              updated.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            updated.visualPrompt = optimizedPrompt;
          }
          if (updated.referenceImage && updated.referenceImage !== imageUrl) {
            updated.referenceImageHistory = finalizeReferenceHistory(
              pushReferenceHistory(updated.referenceImageHistory, updated.referenceImage)
            );
          }
          updated.referenceImage = imageUrl;
          updated.status = 'completed';
          if (!updated.visualPrompt) {
            updated.promptVersions = updatePromptWithVersion(
              updated.visualPrompt,
              prompt,
              updated.promptVersions,
              'ai-generated',
              'Auto-generated prop prompt'
            );
            updated.visualPrompt = prompt;
          }
          if (!updated.negativePrompt && negativePrompt) {
            updated.negativePrompt = negativePrompt;
          }
          return updated;
        });
      });
      if (options?.notifyOnSuccess !== false) {
        notifyAssetCompletion(
          'prop',
          t('visualDevelopment:page.notifications.assetCompletedTitle', {
            type: getAssetTypeLabel('prop'),
            name: prop.name || t('visualDevelopment:page.defaults.unnamedProp'),
          }),
          t('visualDevelopment:page.notifications.propImageCompleted'),
          `prop-${propId}`
        );
      }
      return true;
    } catch (e: any) {
      console.error(e);
      const optimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';
      updateProject(prev => {
        if (!prev.scriptData) return prev;
        return updateScriptAsset(prev, 'props', propId, (currentProp) => {
          const errProp = { ...currentProp, status: 'failed' as const };
          if (optimizedPrompt && optimizedPrompt !== errProp.visualPrompt) {
            errProp.promptVersions = updatePromptWithVersion(
              errProp.visualPrompt,
              optimizedPrompt,
              errProp.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            errProp.visualPrompt = optimizedPrompt;
          }
          return errProp;
        });
      });
      if (maybeHandleAccountSetupError(e)) return false;
      if (options?.notifyOnError !== false) {
        showAlert(
          getAccountSetupErrorMessage(e) ||
            t('visualDevelopment:page.alerts.assetGenerateFailed', { type: getAssetTypeLabel('prop') }),
          { type: 'error' }
        );
      }
      return false;
    }
  };
  const handleUploadPropImage = async (propId: string, file: File) => {
    try {
      const base64 = await handleImageUpload(file);
      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const prop = (newData.props || []).find(p => compareIds(p.id, propId));
        if (prop) {
          if (prop.referenceImage && prop.referenceImage !== base64) {
            prop.referenceImageHistory = finalizeReferenceHistory(
              pushReferenceHistory(prop.referenceImageHistory, prop.referenceImage)
            );
          }
          prop.referenceImage = base64;
          prop.status = 'completed';
        }
        return { ...prev, scriptData: newData };
      });
    } catch (e: any) {
      showAlert(e.message, { type: 'error' });
    }
  };

  /**
   * 保存道具提示词
   */
  const handleSavePropPrompt = (propId: string, newPrompt: string) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const prop = (newData.props || []).find(p => compareIds(p.id, propId));
    if (prop) {
      prop.promptVersions = updatePromptWithVersion(
        prop.visualPrompt,
        newPrompt,
        prop.promptVersions,
        'manual-edit'
      );
      prop.visualPrompt = newPrompt;
      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    }
  };

  /**
   * 更新道具基本信息
   */
  const handleUpdatePropInfo = (propId: string, updates: { name?: string; category?: string; description?: string }) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const prop = (newData.props || []).find(p => compareIds(p.id, propId));
    if (prop) {
      if (updates.name !== undefined) prop.name = updates.name;
      if (updates.category !== undefined) prop.category = updates.category;
      if (updates.description !== undefined) prop.description = updates.description;
      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
    }
  };

  /**
   * 加入资产库（道具）
   */
  const handleOpenPropAiAssist = (propId: string) => {
    setPropAiAssistTargetId(propId);
  };

  const handleClosePropAiAssist = () => {
    if (isPropAiAssistLoading) return;
    setPropAiAssistTargetId(null);
  };

  const handleSubmitPropAiAssist = async (inputText: string) => {
    const scriptSnapshot = project.scriptData;
    const targetPropId = propAiAssistTargetId;
    if (!scriptSnapshot || !targetPropId) return;

    const targetProp = (scriptSnapshot.props || []).find(item => compareIds(item.id, targetPropId));
    if (!targetProp) {
      showAlert(t('visualDevelopment:page.alerts.propNotFoundForAi'), { type: 'error' });
      return;
    }

    setIsPropAiAssistLoading(true);
    try {
      const extracted = await extractPropFieldsFromText(inputText, {
        currentProp: {
          name: targetProp.name,
          category: targetProp.category,
          description: targetProp.description,
          visualPrompt: targetProp.visualPrompt,
        },
        genre,
        model: shotPromptModel,
        visualStyle,
        language,
        artDirection: scriptSnapshot.artDirection,
      });

      const newData = cloneScriptData(scriptSnapshot);
      const nextProp = (newData.props || []).find(item => compareIds(item.id, targetPropId));
      if (!nextProp) {
        throw new Error(t('visualDevelopment:page.alerts.propNotFoundForUpdate'));
      }

      const updatedFields: string[] = [];
      const nextName = extracted.name || nextProp.name;
      const nextCategory = extracted.category || nextProp.category;
      const nextDescription = extracted.description || nextProp.description;
      const nextPrompt = extracted.visualPrompt || nextProp.visualPrompt || '';

      if (nextName && nextName !== nextProp.name) {
        nextProp.name = nextName;
        updatedFields.push(t('visualDevelopment:page.propFields.name'));
      }
      if (nextCategory !== undefined && nextCategory !== nextProp.category) {
        nextProp.category = nextCategory;
        updatedFields.push(t('visualDevelopment:page.propFields.category'));
      }
      if (nextDescription !== undefined && nextDescription !== nextProp.description) {
        nextProp.description = nextDescription;
        updatedFields.push(t('visualDevelopment:page.propFields.description'));
      }
      if (nextPrompt && nextPrompt !== (nextProp.visualPrompt || '')) {
        nextProp.promptVersions = updatePromptWithVersion(
          nextProp.visualPrompt,
          nextPrompt,
          nextProp.promptVersions,
          'ai-generated',
          'Extracted from freeform prop brief'
        );
        nextProp.visualPrompt = nextPrompt;
        updatedFields.push(t('visualDevelopment:page.propFields.prompt'));
      }

      if (updatedFields.length === 0) {
        showAlert(t('visualDevelopment:page.alerts.noPropFieldsExtracted'), { type: 'warning' });
        return;
      }

      updateProject({ scriptData: invalidateShotGenerationMeta(newData) });
      setPropAiAssistTargetId(null);
      showAlert(t('visualDevelopment:page.alerts.propFieldsUpdated', { fields: updatedFields.join(' / ') }), {
        type: 'success'
      });
    } catch (e: any) {
      console.error(e);
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(e?.message || t('visualDevelopment:page.alerts.propExtractFailed'), { type: 'error' });
    } finally {
      setIsPropAiAssistLoading(false);
    }
  };

  const handleAddPropToLibrary = (prop: Prop) => {
    const saveItem = async () => {
      try {
        const item = createLibraryItemFromProp(prop, project);
        await saveAssetToLibrary(item);
        showAlert(t('visualDevelopment:page.alerts.addedToLibrary', { name: prop.name }), { type: 'success' });
        refreshLibrary();
      } catch (e: any) {
        showAlert(e?.message || t('visualDevelopment:page.alerts.addToLibraryFailed'), { type: 'error' });
      }
    };

    if (!prop.referenceImage) {
      showAlert(t('visualDevelopment:page.alerts.addPropWithoutReference'), {
        type: 'warning',
        showCancel: true,
        onConfirm: saveItem
      });
      return;
    }

    void saveItem();
  };

  /**
   * 批量生成道具
   */
  const handleBatchGenerateProps = async () => {
    const items = project.scriptData?.props || [];
    if (!items.length) return;

    const itemsToGen = items.filter(p => !p.referenceImage);
    const isRegenerate = itemsToGen.length === 0;

    if (isRegenerate) {
      showAlert(t('visualDevelopment:page.alerts.confirmRegenerateAll', { type: getAssetTypeLabel('prop') }), {
        type: 'warning',
        showCancel: true,
        onConfirm: async () => {
          await executeBatchGenerateProps(items);
        }
      });
      return;
    }

    await executeBatchGenerateProps(itemsToGen);
  };

  const executeBatchGenerateProps = async (targetItems: Prop[]) => {
    setBatchProgress({ current: 0, total: targetItems.length });
    let successCount = 0;

    for (let i = 0; i < targetItems.length; i++) {
      if (i > 0) await delay(DEFAULTS.batchGenerateDelay);
      if (!stageActive.current) return;
      const success = await handleGeneratePropAsset(targetItems[i].id, {
        notifyOnSuccess: false,
        notifyOnError: false,
      });
      if (!stageActive.current) return;
      if (success) {
        successCount += 1;
      }
      setBatchProgress({ current: i + 1, total: targetItems.length });
    }

    setBatchProgress(null);
    if (targetItems.length > 0) {
      notifyBatchCompletion('prop', successCount, targetItems.length);
    }
  };

  /**
   * 添加角色变体
   */
  const handleAddVariation = (charId: string, name: string, prompt: string) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const char = newData.characters.find(c => compareIds(c.id, charId));
    if (!char) return;

    const newVar: CharacterVariation = {
      id: generateId('var'),
      name: name || "New Outfit",
      visualPrompt: prompt || char.visualPrompt || "",
      referenceImage: undefined
    };

    if (!char.variations) char.variations = [];
    char.variations.push(newVar);
    
    updateProject({ scriptData: newData });
  };

  /**
   * 删除角色变体
   */
  const handleDeleteVariation = (charId: string, varId: string) => {
    if (!project.scriptData) return;
    const newData = cloneScriptData(project.scriptData);
    const char = newData.characters.find(c => compareIds(c.id, charId));
    if (!char) return;
    
    char.variations = char.variations?.filter(v => !compareIds(v.id, varId));
    updateProject({ scriptData: newData });
  };

  /**
   * 生成角色变体
   */
  const handleGenerateVariation = async (charId: string, varId: string) => {
    const char = project.scriptData?.characters.find(c => compareIds(c.id, charId));
    const variation = char?.variations?.find(v => compareIds(v.id, varId));
    if (!char || !variation) return;

    // 设置生成状态
    if (project.scriptData) {
      const newData = cloneScriptData(project.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      const v = c?.variations?.find(v => compareIds(v.id, varId));
      if (v) v.status = 'generating';
      updateProject({ scriptData: newData });
    }
    try {
      const refImages = char.referenceImage ? [char.referenceImage] : [];
      const regionalPrefix = getRegionalPrefix(language, 'character');
      // 构建变体专用提示词：强调服装变化
      const enhancedPrompt = `${regionalPrefix}Character "${char.name}" wearing NEW OUTFIT: ${variation.visualPrompt}. This is a costume/outfit change - the character's face and identity must remain identical to the reference, but they should be wearing the described new outfit.`;
      const negativePrompt = variation.negativePrompt || char.negativePrompt || '';
      
      // 使用选择的横竖屏比例，启用变体模式
      let optimizedPrompt = '';
      const imageUrl = await generateImage(
        enhancedPrompt,
        refImages,
        aspectRatio,
        true,
        false,
        negativePrompt,
        {
          referencePackType: 'character',
          onAutoOptimizedPrompt: ({ optimizedPrompt: nextPrompt }) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      const newData = cloneScriptData(project.scriptData!);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      const v = c?.variations?.find(v => compareIds(v.id, varId));
        if (v) {
          if (optimizedPrompt && optimizedPrompt !== v.visualPrompt) {
            v.promptVersions = updatePromptWithVersion(
              v.visualPrompt,
              optimizedPrompt,
              v.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            v.visualPrompt = optimizedPrompt;
          }
            syncCharacterReferenceImage(c, imageUrl);
        }

      updateProject({ scriptData: newData });
      notifyAssetCompletion(
        'variation',
        t('visualDevelopment:page.notifications.variationCompletedTitle', {
          character: char.name,
          variation: variation.name,
        }),
        t('visualDevelopment:page.notifications.variationCompletedBody'),
        `variation-${charId}-${varId}`
      );
    } catch (e: any) {
      console.error(e);
      const optimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';
      // 设置失败状态
      if (project.scriptData) {
        const newData = cloneScriptData(project.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        const v = c?.variations?.find(v => compareIds(v.id, varId));
        if (v) {
          if (optimizedPrompt && optimizedPrompt !== v.visualPrompt) {
            v.promptVersions = updatePromptWithVersion(
              v.visualPrompt,
              optimizedPrompt,
              v.promptVersions,
              'system',
              'Safety-optimized after image moderation block'
            );
            v.visualPrompt = optimizedPrompt;
          }
          v.status = 'failed';
        }
        updateProject({ scriptData: newData });
      }
      if (maybeHandleAccountSetupError(e)) {
        return;
      }
      showAlert(t('visualDevelopment:page.alerts.variationGenerationFailed'), { type: 'error' });
    }
  };

  /**
   * 上传角色变体图片
   */
  const handleUploadVariationImage = async (charId: string, varId: string, file: File) => {
    try {
      const base64 = await handleImageUpload(file);

      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const char = newData.characters.find(c => compareIds(c.id, charId));
        const variation = char?.variations?.find(v => compareIds(v.id, varId));
        if (variation) {
          if (variation.referenceImage && variation.referenceImage !== base64) {
            variation.referenceImageHistory = finalizeReferenceHistory(
              pushReferenceHistory(variation.referenceImageHistory, variation.referenceImage)
            );
          }
          variation.referenceImage = base64;
          variation.status = 'completed';
        }
        return { ...prev, scriptData: newData };
      });
    } catch (e: any) {
      showAlert(e.message, { type: 'error' });
    }
  };

  // ============================
  // 角色九宫格造型相关处理函数
  // ============================

  /**
   * 生成角色九宫格造型的视角描述（Step 1）
   */
  const handleGenerateTurnaroundPanels = async (charId: string) => {
    const char = project.scriptData?.characters.find(c => compareIds(c.id, charId));
    if (!char) return;

    // 设置状态为 generating_panels
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      if (c) {
        c.referenceSheetMode = 'turnaround';
        c.turnaround = {
          ...(c.turnaround || {}),
          panels: [],
          status: 'generating_panels',
        };
      }
      return { ...prev, scriptData: newData };
    });

    try {
      const panels = await generateCharacterTurnaroundPanels(
        char,
        visualStyle,
        project.scriptData?.artDirection,
        language,
        shotPromptModel
      );

      // 更新状态为 panels_ready
      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c) {
          c.turnaround = {
            ...(c.turnaround || {}),
            panels,
            status: 'panels_ready',
          };
        }
        return { ...prev, scriptData: newData };
      });
      notifyAssetCompletion(
        'turnaround-panels',
        t('visualDevelopment:page.notifications.turnaroundPanelsReadyTitle', { name: char.name }),
        t('visualDevelopment:page.notifications.turnaroundPanelsReadyBody'),
        `turnaround-panels-${charId}`
      );
    } catch (e: any) {
      console.error('九宫格视角描述生成失败:', e);
      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c && c.turnaround) {
          c.turnaround.status = 'failed';
        }
        return { ...prev, scriptData: newData };
      });
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('visualDevelopment:page.alerts.turnaroundPanelsFailed'), { type: 'error' });
    }
  };

  /**
   * 确认视角描述并生成九宫格图片（Step 2）
   */
  const handleConfirmTurnaroundPanels = async (charId: string, panels: CharacterTurnaroundPanel[]) => {
    const char = project.scriptData?.characters.find(c => compareIds(c.id, charId));
    if (!char) return;

    // 设置状态为 generating_image
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      if (c && c.turnaround) {
        c.referenceSheetMode = 'turnaround';
        c.turnaround.status = 'generating_image';
        c.turnaround.panels = panels;
      }
      return { ...prev, scriptData: newData };
    });

    try {
      let optimizedPrompt = '';
      const imageUrl = await generateCharacterTurnaroundImage(
        char,
        panels,
        visualStyle,
        char.referenceImage,
        project.scriptData?.artDirection,
        aspectRatio,
        {
          onAutoOptimizedPrompt: (nextPrompt) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      // 更新状态为 completed
      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c && c.turnaround) {
          if (optimizedPrompt) {
            c.turnaround.prompt = optimizedPrompt;
          }
          c.turnaround.imageUrl = imageUrl;
          c.turnaround.status = 'completed';
          syncCharacterReferenceImage(c, imageUrl);
        }
        return { ...prev, scriptData: newData };
      });
      notifyAssetCompletion(
        'turnaround-image',
        t('visualDevelopment:page.notifications.turnaroundImageReadyTitle', { name: char.name }),
        t('visualDevelopment:page.notifications.turnaroundImageReadyBody'),
        `turnaround-image-${charId}`
      );
    } catch (e: any) {
      console.error('九宫格造型图片生成失败:', e);
      const optimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';
      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c && c.turnaround) {
          if (optimizedPrompt) {
            c.turnaround.prompt = optimizedPrompt;
          }
          c.turnaround.status = 'failed';
        }
        return { ...prev, scriptData: newData };
      });
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('visualDevelopment:page.alerts.turnaroundImageFailed'), { type: 'error' });
    }
  };

  /**
   * 更新九宫格造型的单个面板
   */
  const handleUpdateTurnaroundPanel = (charId: string, index: number, updates: Partial<CharacterTurnaroundPanel>) => {
    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      if (c && c.turnaround && c.turnaround.panels[index]) {
        c.turnaround.panels[index] = { ...c.turnaround.panels[index], ...updates };
      }
      return { ...prev, scriptData: newData };
    });
  };

  /**
   * 重新生成九宫格造型（文案+图片全部重来）
   */
  const handleRegenerateTurnaround = (charId: string) => {
    handleGenerateTurnaroundPanels(charId);
  };

  /**
   * 仅重新生成九宫格造型图片（保留已有的视角描述文案）
   * 当用户对文案满意但图片效果不好时使用
   */
  const handleRegenerateTurnaroundImage = (charId: string) => {
    const char = project.scriptData?.characters.find(c => compareIds(c.id, charId));
    if (!char || !char.turnaround?.panels || char.turnaround.panels.length !== 9) return;
    
    // 直接使用已有的面板描述重新生成图片
    handleConfirmTurnaroundPanels(charId, char.turnaround.panels);
  };

  /**
   * 生成角色三视图参考图
   */
  const handleGenerateCharacterThreeView = async (charId: string) => {
    const char = project.scriptData?.characters.find(c => compareIds(c.id, charId));
    if (!char) return;

    updateProject((prev) => {
      if (!prev.scriptData) return prev;
      const newData = cloneScriptData(prev.scriptData);
      const c = newData.characters.find(c => compareIds(c.id, charId));
      if (c) {
        c.referenceSheetMode = 'threeView';
        c.threeView = {
          ...(c.threeView || {}),
          status: 'generating',
        };
      }
      return { ...prev, scriptData: newData };
    });

    try {
      let optimizedPrompt = '';
      const imageUrl = await generateCharacterThreeViewImage(
        char,
        visualStyle,
        char.referenceImage,
        project.scriptData?.artDirection,
        aspectRatio,
        {
          onAutoOptimizedPrompt: (nextPrompt) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c) {
          c.threeView = {
            ...(c.threeView || {}),
            ...(optimizedPrompt ? { prompt: optimizedPrompt } : {}),
            imageUrl,
            status: 'completed',
          };
          syncCharacterReferenceImage(c, imageUrl);
        }
        return { ...prev, scriptData: newData };
      });
      notifyAssetCompletion(
        'three-view',
        t('visualDevelopment:page.notifications.threeViewReadyTitle', { name: char.name }),
        t('visualDevelopment:page.notifications.threeViewReadyBody'),
        `three-view-${charId}`
      );
    } catch (e: any) {
      console.error('角色三视图生成失败:', e);
      const optimizedPrompt =
        typeof e?.optimizedPrompt === 'string' && e.optimizedPrompt.trim()
          ? e.optimizedPrompt.trim()
          : '';

      updateProject((prev) => {
        if (!prev.scriptData) return prev;
        const newData = cloneScriptData(prev.scriptData);
        const c = newData.characters.find(c => compareIds(c.id, charId));
        if (c) {
          c.threeView = {
            ...(c.threeView || {}),
            ...(optimizedPrompt ? { prompt: optimizedPrompt } : {}),
            status: 'failed',
          };
        }
        return { ...prev, scriptData: newData };
      });
      if (maybeHandleAccountSetupError(e)) return;
      showAlert(t('visualDevelopment:page.alerts.threeViewImageFailed'), { type: 'error' });
    }
  };

  const handleRegenerateCharacterThreeView = (charId: string) => {
    handleGenerateCharacterThreeView(charId);
  };

  const sectionPerformanceStyle = {
    contentVisibility: 'auto',
    containIntrinsicSize: '900px',
  } as React.CSSProperties;
  const getLibraryProjectName = (item: AssetLibraryItem): string => {
    const projectName = typeof item.projectName === 'string' ? item.projectName.trim() : '';
    return projectName || t('visualDevelopment:page.library.unknownProject');
  };

  const projectNameOptions = Array.from<string>(
    new Set<string>(
      libraryItems.map((item) => getLibraryProjectName(item))
    )
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const filteredLibraryItems = libraryItems.filter((item) => {
    if (libraryFilter !== 'all' && item.type !== libraryFilter) return false;
    if (libraryProjectFilter !== 'all') {
      const projectName = getLibraryProjectName(item);
      if (projectName !== libraryProjectFilter) return false;
    }
    if (!libraryQuery.trim()) return true;
    const query = libraryQuery.trim().toLowerCase();
    return item.name.toLowerCase().includes(query);
  });

  const runControllerBatch = async (
    items: Array<{ id: string }>,
    generator: (id: string) => Promise<boolean>,
    options?: { shouldCancel?: () => boolean }
  ): Promise<{ total: number; successCount: number }> => {
    setBatchProgress({ current: 0, total: items.length });
    let successCount = 0;

    for (let i = 0; i < items.length; i += 1) {
      if (options?.shouldCancel?.()) {
        setBatchProgress(null);
        throw new Error(AUTO_PRODUCTION_CANCELLED);
      }
      if (i > 0) await delay(DEFAULTS.batchGenerateDelay);
      if (options?.shouldCancel?.()) {
        setBatchProgress(null);
        throw new Error(AUTO_PRODUCTION_CANCELLED);
      }
      const success = await generator(items[i].id);
      if (options?.shouldCancel?.()) {
        setBatchProgress(null);
        throw new Error(AUTO_PRODUCTION_CANCELLED);
      }
      if (success) {
        successCount += 1;
      } else {
        break;
      }
      setBatchProgress({ current: i + 1, total: items.length });
    }

    setBatchProgress(null);
    return { total: items.length, successCount };
  };

  useEffect(() => {
    if (!onRegisterController) return;

    onRegisterController({
      generateMissingCharacters: async (options) => {
        const items = (projectRef.current.scriptData?.characters || []).filter((character) => !character.referenceImage);
        return runControllerBatch(
          items,
          (id) => handleGenerateAsset('character', id, { notifyOnSuccess: false, notifyOnError: false }),
          options
        );
      },
      generateMissingScenes: async (options) => {
        const items = (projectRef.current.scriptData?.scenes || []).filter((scene) => !scene.referenceImage);
        return runControllerBatch(
          items,
          (id) => handleGenerateAsset('scene', id, { notifyOnSuccess: false, notifyOnError: false }),
          options
        );
      },
      generateMissingProps: async (options) => {
        const items = (projectRef.current.scriptData?.props || []).filter((prop) => !prop.referenceImage);
        return runControllerBatch(
          items,
          (id) => handleGeneratePropAsset(id, { notifyOnSuccess: false, notifyOnError: false }),
          options
        );
      },
    });

    return () => onRegisterController(null);
  }, [onRegisterController, projectRef, handleGenerateAsset, handleGeneratePropAsset]);

  if (!project.scriptData) {
    return (
      <div className="h-full flex flex-col gap-5 items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-secondary)] p-5">
        <p>{t('visualDevelopment:page.emptyState')}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button className={STYLES.primaryButton} onClick={onOpenScript}>{t('gallery.write')}</button>
          <button className={STYLES.secondaryButton} onClick={onOpenLibrary}>{t('gallery.projectLibrary')}</button>
        </div>
      </div>
    );
  }

  const allCharactersReady = project.scriptData.characters.every(c => c.referenceImage);
  const allScenesReady = project.scriptData.scenes.every(s => s.referenceImage);
  const allPropsReady = (project.scriptData.props || []).length > 0 && (project.scriptData.props || []).every(p => p.referenceImage);
  const selectedChar = selectedCharId
    ? project.scriptData.characters.find(c => compareIds(c.id, selectedCharId))
    : undefined;
  const sectionHeading = 'flex flex-wrap gap-3 items-center justify-between mb-4 border-b border-[var(--border-primary)] pb-3 [&_button]:min-h-9 [&_button]:whitespace-nowrap';

  return (
    <div className={STYLES.mainContainer}>
      
      {/* Image Preview Modal */}
      <ImagePreviewModal 
        imageUrl={previewImage} 
        onClose={() => setPreviewImage(null)} 
      />

      {/* Global Progress Overlay */}
      {batchProgress && (
        <div className="absolute inset-0 z-50 bg-[var(--bg-base)]/80 flex flex-col items-center justify-center backdrop-blur-md animate-in fade-in">
          <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
          <h3 className="text-xl font-bold text-[var(--text-primary)] mb-2">
            {t('visualDevelopment:page.batchGenerating')}
          </h3>
          <div className="w-64 h-1.5 bg-[var(--bg-hover)] rounded-full overflow-hidden mb-2">
            <div 
              className="h-full bg-[var(--accent)] transition-all duration-300" 
              style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%` }}
            />
          </div>
          <p className="text-[var(--text-tertiary)] font-mono text-xs">
            {t('visualDevelopment:page.batchProgress', {
              current: batchProgress.current,
              total: batchProgress.total,
            })}
          </p>
        </div>
      )}

      {/* Wardrobe Modal */}
      {selectedChar && (
        <WardrobeModal
          character={selectedChar}
          onClose={() => setSelectedCharId(null)}
          onAddVariation={handleAddVariation}
          onDeleteVariation={handleDeleteVariation}
          onGenerateVariation={handleGenerateVariation}
          onUploadVariation={handleUploadVariationImage}
          onUseVariationHistory={handleUseVariationHistory}
          onImageClick={setPreviewImage}
        />
      )}

      {/* Voice Binding Modal */}
      {voiceBindingCharId && (() => {
        const voiceChar = project.scriptData?.characters.find(c => compareIds(c.id, voiceBindingCharId));
        return voiceChar ? (
          <VoiceBindingModal
            character={voiceChar}
            episode={project}
            onSave={(binding) => handleSaveCharacterVoice(voiceChar.id, binding)}
            onClose={() => setVoiceBindingCharId(null)}
          />
        ) : null;
      })()}

      {/* Turnaround Modal */}
      {turnaroundDialog && (() => {
        const turnaroundChar = project.scriptData?.characters.find(c => compareIds(c.id, turnaroundDialog.charId));
        return turnaroundChar ? (
          <TurnaroundModal
            character={turnaroundChar}
            initialMode={turnaroundDialog.mode}
            onSelectMode={setCharacterReferenceSheetMode}
            onClose={() => setTurnaroundDialog(null)}
            onGeneratePanels={handleGenerateTurnaroundPanels}
            onConfirmPanels={handleConfirmTurnaroundPanels}
            onUpdatePanel={handleUpdateTurnaroundPanel}
            onRegenerate={handleRegenerateTurnaround}
            onRegenerateImage={handleRegenerateTurnaroundImage}
            onGenerateThreeView={handleGenerateCharacterThreeView}
            onRegenerateThreeView={handleRegenerateCharacterThreeView}
            onImageClick={setPreviewImage}
          />
        ) : null;
      })()}

      {propAiAssistTargetId && (() => {
        const activeProp = (project.scriptData?.props || []).find(item => compareIds(item.id, propAiAssistTargetId));
        return activeProp ? (
          <PropAIAssistModal
            prop={activeProp}
            isSubmitting={isPropAiAssistLoading}
            onClose={handleClosePropAiAssist}
            onSubmit={handleSubmitPropAiAssist}
          />
        ) : null;
      })()}

      {/* Asset Library Modal */}
      {showLibraryModal && (
        <div className={STYLES.modalOverlay} onClick={() => {
          setShowLibraryModal(false);
          setReplaceTargetCharId(null);
        }}>
          <div role="dialog" aria-modal="true" aria-label="Asset Library" tabIndex={-1} className={`${STYLES.modalContainer} outline-none`} onClick={(e) => e.stopPropagation()}>
            <div className={STYLES.modalHeader}>
              <div className="flex items-center gap-3">
                <Archive className="w-4 h-4 text-[var(--accent-text)]" />
                <div>
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    {t('visualDevelopment:page.library.title')}
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)] font-mono uppercase tracking-widest">
                    {libraryItems.length} assets
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowLibraryModal(false);
                  setReplaceTargetCharId(null);
                }}
                className="p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded"
                title={t('common:actions.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={STYLES.modalBody}>
              <div className="flex flex-wrap items-center gap-3 mb-6">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder={t('visualDevelopment:page.library.searchPlaceholder')}
                    className="w-full pl-9 pr-3 py-2 bg-[var(--bg-deep)] border border-[var(--border-primary)] rounded text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-secondary)]"
                  />
                </div>
                <div className="min-w-[180px]">
                  <select
                    value={libraryProjectFilter}
                    onChange={(e) => setLibraryProjectFilter(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--bg-deep)] border border-[var(--border-primary)] rounded text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-secondary)]"
                  >
                    <option value="all">{t('visualDevelopment:page.library.allProjects')}</option>
                    {projectNameOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  {(['all', 'character', 'scene', 'prop'] as const).map((type) => (
                    <button
                      key={type}
                      onClick={() => setLibraryFilter(type)}
                      className={`px-3 py-2 text-[11px] font-bold uppercase tracking-widest border rounded ${
                        libraryFilter === type
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                          : 'bg-transparent text-[var(--text-tertiary)] border-[var(--border-primary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)]'
                      }`}
                    >
                      {getLibraryFilterLabel(type)}
                    </button>
                  ))}
                </div>
              </div>

              {libraryLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 text-[var(--text-tertiary)] animate-spin" />
                </div>
              ) : filteredLibraryItems.length === 0 ? (
                <div className="border border-dashed border-[var(--border-primary)] rounded-xl p-10 text-center text-[var(--text-muted)] text-sm">
                  {t('visualDevelopment:page.library.empty')}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredLibraryItems.map((item) => {
                    const preview =
                      item.type === 'character'
                        ? (item.data as Character).referenceImage
                        : item.type === 'scene'
                        ? (item.data as Scene).referenceImage
                        : (item.data as Prop).referenceImage;
                    return (
                      <div
                        key={item.id}
                        className="bg-[var(--bg-deep)] border border-[var(--border-primary)] rounded-xl overflow-hidden hover:border-[var(--border-secondary)] transition-colors"
                      >
                        <div className="aspect-video bg-[var(--bg-elevated)] relative">
                          {preview ? (
                            <LazyImage src={preview} alt={item.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                              {item.type === 'character' ? (
                                <Users className="w-8 h-8 opacity-30" />
                              ) : item.type === 'scene' ? (
                                <MapPin className="w-8 h-8 opacity-30" />
                              ) : (
                                <Package className="w-8 h-8 opacity-30" />
                              )}
                            </div>
                          )}
                        </div>
                        <div className="p-4 space-y-3">
                          <div>
                            <div className="text-sm text-[var(--text-primary)] font-bold line-clamp-1">{item.name}</div>
                            <div className="text-[11px] text-[var(--text-tertiary)] font-mono uppercase tracking-widest mt-1">
                              {getAssetTypeLabel(item.type)}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] font-mono mt-1 line-clamp-1">
                              {(item.projectName && item.projectName.trim()) || t('visualDevelopment:page.library.unknownProject')}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() =>
                                replaceTargetCharId
                                  ? handleReplaceCharacterFromLibrary(item, replaceTargetCharId)
                                  : handleImportFromLibrary(item)
                              }
                              className="flex-1 py-2 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors"
                            >
                              {replaceTargetCharId
                                ? t('visualDevelopment:page.library.replaceCurrentCharacter')
                                : t('visualDevelopment:page.library.importToCurrentProject')}
                            </button>
                            <button
                              onClick={() =>
                                showAlert(t('visualDevelopment:page.library.deleteConfirm'), {
                                  type: 'warning',
                                  showCancel: true,
                                  onConfirm: () => handleDeleteLibraryItem(item.id)
                                })
                              }
                              className="p-2 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--error-text)] hover:border-[var(--error-border)] rounded transition-colors"
                              title={t('common:actions.delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className={STYLES.header}>
        <div className="flex items-center gap-4">
          <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-3">
            <Users className="w-5 h-5 text-[var(--accent)]" />
            {t('visualDevelopment:page.title')}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SystemNotificationToggle />
          <button
            onClick={() => openLibrary('all')}
            disabled={!!batchProgress}
            className={STYLES.secondaryButton}
          >
            <Archive className="w-4 h-4" />
            {t('visualDevelopment:page.library.title')}
          </button>
          {/* 横竖屏选择 */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--text-tertiary)] uppercase">{t('common:aspectRatio.title')}</span>
            <AspectRatioSelector
              value={aspectRatio}
              onChange={setAspectRatio}
              allowSquare={false}
              disabled={!!batchProgress}
            />
          </div>
        </div>
      </div>

      <div className={STYLES.content}>
        <AssetFilters value={assetFilter} onChange={filter => { setAssetFilter(filter); setSelection(undefined); }} />
        {/* Characters Section */}
        <section style={sectionPerformanceStyle}>
          <div className={sectionHeading}>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-widest flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-[var(--accent)] rounded-full" />
                {t('visualDevelopment:page.sections.characters.title')} · {project.scriptData.characters.length}
              </h3>
              <p className="text-xs text-[var(--text-tertiary)] mt-1 pl-3.5">
                {t('visualDevelopment:page.sections.characters.subtitle')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button 
                onClick={handleAddCharacter}
                disabled={!!batchProgress}
                className="px-3 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Users className="w-3 h-3" />
                {t('visualDevelopment:page.sections.characters.create')}
              </button>
              {project.projectId && (
                <button
                  onClick={() => {
                    void loadPickerProject().then(sp => { if (sp) setShowCharLibraryPicker(true); });
                  }}
                  disabled={!!batchProgress}
                  className={STYLES.secondaryButton}
                >
                  <Link2 className="w-3 h-3" />
                  {t('visualDevelopment:page.sections.characters.addFromProject')}
                </button>
              )}
              <button 
                onClick={() => openLibrary('character')}
                disabled={!!batchProgress}
                className={STYLES.secondaryButton}
              >
                <Archive className="w-3 h-3" />
                {t('visualDevelopment:page.sections.selectFromLibrary')}
              </button>
              <button 
                onClick={() => handleBatchGenerate('character')}
                disabled={!!batchProgress}
                className={allCharactersReady ? STYLES.secondaryButton : STYLES.primaryButton}
              >
                {allCharactersReady ? <RefreshCw className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                {allCharactersReady
                  ? t('visualDevelopment:page.sections.characters.regenerateAll')
                  : t('visualDevelopment:page.sections.characters.generateAll')}
              </button>
            </div>
          </div>

          <AssetGallery
            items={project.scriptData.characters}
            filter={assetFilter}
            selectedId={selection?.kind === 'character' ? selection.id : undefined}
            onSelect={id => setSelection({ kind: 'character', id })}
            onRestore={handleUseCharacterHistory}
            renderItem={(char) => (
              <CharacterCard
                character={char}
                isGenerating={char.status === 'generating'}
                shapeReferenceImage={char.shapeReferenceImage}
                onGenerate={() => handleGenerateAsset('character', char.id)}
                onUpload={(file) => handleUploadCharacterImage(char.id, file)}
                onUploadShapeReference={(file) => handleUploadShapeReferenceImage('character', char.id, file)}
                onClearShapeReference={() => handleClearShapeReferenceImage('character', char.id)}
                onPromptSave={(newPrompt) => handleSaveCharacterPrompt(char.id, newPrompt)}
                onOpenWardrobe={() => setSelectedCharId(char.id)}
                onOpenVoiceBinding={() => setVoiceBindingCharId(char.id)}
                voiceLabel={(() => {
                  const binding = getCharacterVoiceBinding(project, char);
                  return binding ? getVoiceLabel(binding.voiceId, binding.modelId) : undefined;
                })()}
                onOpenTurnaround={(mode) => {
                  setCharacterReferenceSheetMode(char.id, mode);
                  setTurnaroundDialog({ charId: char.id, mode });
                }}
                onImageClick={setPreviewImage}
                onUseHistory={(imageUrl) => handleUseCharacterHistory(char.id, imageUrl)}
                onDelete={() => handleDeleteCharacter(char.id)}
                onUpdateInfo={(updates) => handleUpdateCharacterInfo(char.id, updates)}
                onAddToLibrary={() => handleAddCharacterToLibrary(char)}
                onReplaceFromLibrary={() => openLibrary('character', char.id)}
              />
            )}
          />
        </section>

        {/* Scenes Section */}
        <section style={sectionPerformanceStyle}>
          <div className={sectionHeading}>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-widest flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-[var(--success)] rounded-full" />
                {t('visualDevelopment:page.sections.scenes.title')} · {project.scriptData.scenes.length}
              </h3>
              <p className="text-xs text-[var(--text-tertiary)] mt-1 pl-3.5">
                {t('visualDevelopment:page.sections.scenes.subtitle')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button 
                onClick={handleAddScene}
                disabled={!!batchProgress}
                className="px-3 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <MapPin className="w-3 h-3" />
                {t('visualDevelopment:page.sections.scenes.create')}
              </button>
              {project.projectId && (
                <button
                  onClick={() => { loadPickerProject().then(sp => { if (sp) setShowSceneLibraryPicker(true); }); }}
                  disabled={!!batchProgress}
                  className={STYLES.secondaryButton}
                >
                  <Link2 className="w-3 h-3" />
                  {t('visualDevelopment:page.sections.scenes.addFromProject')}
                </button>
              )}
              <button 
                onClick={() => openLibrary('scene')}
                disabled={!!batchProgress}
                className={STYLES.secondaryButton}
              >
                <Archive className="w-3 h-3" />
                {t('visualDevelopment:page.sections.selectFromLibrary')}
              </button>
              <button 
                onClick={() => handleBatchGenerate('scene')}
                disabled={!!batchProgress}
                className={allScenesReady ? STYLES.secondaryButton : STYLES.primaryButton}
              >
                {allScenesReady ? <RefreshCw className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                {allScenesReady
                  ? t('visualDevelopment:page.sections.scenes.regenerateAll')
                  : t('visualDevelopment:page.sections.scenes.generateAll')}
              </button>
            </div>
          </div>

          <AssetGallery
            items={project.scriptData.scenes}
            filter={assetFilter}
            selectedId={selection?.kind === 'scene' ? selection.id : undefined}
            onSelect={id => setSelection({ kind: 'scene', id })}
            onRestore={handleUseSceneHistory}
            renderItem={(scene) => (
              <SceneCard
                scene={scene}
                isGenerating={scene.status === 'generating'}
                shapeReferenceImage={scene.shapeReferenceImage}
                onGenerate={() => handleGenerateAsset('scene', scene.id)}
                onUpload={(file) => handleUploadSceneImage(scene.id, file)}
                onUploadShapeReference={(file) => handleUploadShapeReferenceImage('scene', scene.id, file)}
                onClearShapeReference={() => handleClearShapeReferenceImage('scene', scene.id)}
                onPromptSave={(newPrompt) => handleSaveScenePrompt(scene.id, newPrompt)}
                onImageClick={setPreviewImage}
                onUseHistory={(imageUrl) => handleUseSceneHistory(scene.id, imageUrl)}
                onDelete={() => handleDeleteScene(scene.id)}
                onUpdateInfo={(updates) => handleUpdateSceneInfo(scene.id, updates)}
                onAddToLibrary={() => handleAddSceneToLibrary(scene)}
              />
            )}
          />
        </section>

        {/* Props Section */}
        <section style={sectionPerformanceStyle}>
          <div className={sectionHeading}>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-widest flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-[var(--accent)] rounded-full" />
                {t('visualDevelopment:page.sections.props.title')} · {project.scriptData.props?.length || 0}
              </h3>
              <p className="text-xs text-[var(--text-tertiary)] mt-1 pl-3.5">
                {t('visualDevelopment:page.sections.props.subtitle')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button 
                onClick={handleAddProp}
                disabled={!!batchProgress}
                className="px-3 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Package className="w-3 h-3" />
                {t('visualDevelopment:page.sections.props.create')}
              </button>
              {project.projectId && (
                <button
                  onClick={() => { loadPickerProject().then(sp => { if (sp) setShowPropLibraryPicker(true); }); }}
                  disabled={!!batchProgress}
                  className={STYLES.secondaryButton}
                >
                  <Link2 className="w-3 h-3" />
                  {t('visualDevelopment:page.sections.props.addFromProject')}
                </button>
              )}
              <button 
                onClick={() => openLibrary('prop')}
                disabled={!!batchProgress}
                className={STYLES.secondaryButton}
              >
                <Archive className="w-3 h-3" />
                {t('visualDevelopment:page.sections.selectFromLibrary')}
              </button>
              {(project.scriptData.props || []).length > 0 && (
                <button 
                  onClick={handleBatchGenerateProps}
                  disabled={!!batchProgress}
                  className={allPropsReady ? STYLES.secondaryButton : STYLES.primaryButton}
                >
                  {allPropsReady ? <RefreshCw className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                  {allPropsReady
                    ? t('visualDevelopment:page.sections.props.regenerateAll')
                    : t('visualDevelopment:page.sections.props.generateAll')}
                </button>
              )}
            </div>
          </div>

          {(project.scriptData.props || []).length === 0 ? (
            <div className="border border-dashed border-[var(--border-primary)] rounded-xl p-10 text-center text-[var(--text-muted)] text-sm">
              {t('visualDevelopment:page.sections.props.empty')}
            </div>
          ) : (
            <AssetGallery
              items={project.scriptData.props || []}
              filter={assetFilter}
              selectedId={selection?.kind === 'prop' ? selection.id : undefined}
              onSelect={id => setSelection({ kind: 'prop', id })}
              onRestore={handleUsePropHistory}
              renderItem={(prop) => (
                <PropCard
                  prop={prop}
                  isGenerating={prop.status === 'generating'}
                  shapeReferenceImage={prop.shapeReferenceImage}
                  onGenerate={() => handleGeneratePropAsset(prop.id)}
                  onUpload={(file) => handleUploadPropImage(prop.id, file)}
                  onUploadShapeReference={(file) => handleUploadShapeReferenceImage('prop', prop.id, file)}
                  onClearShapeReference={() => handleClearShapeReferenceImage('prop', prop.id)}
                  onPromptSave={(newPrompt) => handleSavePropPrompt(prop.id, newPrompt)}
                  onImageClick={setPreviewImage}
                  onUseHistory={(imageUrl) => handleUsePropHistory(prop.id, imageUrl)}
                  onDelete={() => handleDeleteProp(prop.id)}
                  onUpdateInfo={(updates) => handleUpdatePropInfo(prop.id, updates)}
                  onAddToLibrary={() => handleAddPropToLibrary(prop)}
                  onAiAssist={() => handleOpenPropAiAssist(prop.id)}
                  isAiExtracting={isPropAiAssistLoading && !!propAiAssistTargetId && compareIds(prop.id, propAiAssistTargetId)}
                />
              )}
            />
          )}
        </section>
      </div>

      {/* Character Library Picker */}
      {showCharLibraryPicker && (
        <CharacterLibraryPickerModal
          isOpen={showCharLibraryPicker}
          onClose={() => setShowCharLibraryPicker(false)}
          project={pickerProject}
          existingCharacterIds={(project.scriptData?.characters || []).filter(c => c.libraryId).map(c => c.libraryId!)}
          onSelect={(libChar) => {
            appendLinkedLibraryAsset({
              asset: {
                ...libChar,
                variations: libChar.variations?.map(v => ({ ...v })) || [],
              },
              idPrefix: 'char',
              field: 'characters',
              refField: 'characterRefs',
              upsertRef: upsertCharacterRef,
              onDone: () => setShowCharLibraryPicker(false),
            });
          }}
        />
      )}

      {/* Scene Library Picker */}
      {showSceneLibraryPicker && (
        <ProjectAssetPicker
          isOpen={showSceneLibraryPicker}
          onClose={() => setShowSceneLibraryPicker(false)}
          project={pickerProject}
          assetType="scene"
          existingIds={(project.scriptData?.scenes || []).filter(s => !!s.libraryId).map(s => s.libraryId!)}
          onSelectScene={(libScene) => {
            appendLinkedLibraryAsset({
              asset: libScene,
              idPrefix: 'scene',
              field: 'scenes',
              refField: 'sceneRefs',
              upsertRef: upsertSceneRef,
              onDone: () => setShowSceneLibraryPicker(false),
            });
          }}
        />
      )}

      {/* Prop Library Picker */}
      {showPropLibraryPicker && (
        <ProjectAssetPicker
          isOpen={showPropLibraryPicker}
          onClose={() => setShowPropLibraryPicker(false)}
          project={pickerProject}
          assetType="prop"
          existingIds={(project.scriptData?.props || []).filter(p => !!p.libraryId).map(p => p.libraryId!)}
          onSelectProp={(libProp) => {
            appendLinkedLibraryAsset({
              asset: libProp,
              idPrefix: 'prop',
              field: 'props',
              refField: 'propRefs',
              upsertRef: upsertPropRef,
              onDone: () => setShowPropLibraryPicker(false),
            });
          }}
        />
      )}
    </div>
  );
};

export default React.memo(VisualDevelopment);
