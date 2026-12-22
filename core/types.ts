export interface CharacterVariation {
  id: string;
  name: string;
  visualPrompt: string;
  promptVersions?: PromptVersion[];
  negativePrompt?: string;
  referenceImage?: string;
  referenceImageHistory?: string[];
  status?: 'pending' | 'generating' | 'completed' | 'failed';
}

export type PromptVersionSource = 'ai-generated' | 'manual-edit' | 'rollback' | 'imported' | 'system';

export interface PromptVersion {
  id: string;
  prompt: string;
  createdAt: number;
  source: PromptVersionSource;
  note?: string;
}

/** Storyboard prompt template fragments. */
export interface StoryboardPromptTemplateConfig {
  shotGeneration: string;
  shotRepair: string;
  actionSuggestion: string;
  shotSplit: string;
  /** Director-agent stages. Optional for backwards-compatible overrides. */
  storyAnalysis?: string;
  beatPlanning?: string;
  shotRendering?: string;
  directorCritic?: string;
  directorShotRepair?: string;
}

/** Keyframe prompt template fragments. */
export interface KeyframePromptTemplateConfig {
  startFrameGuide: string;
  endFrameGuide: string;
  characterConsistencyGuide: string;
  propWithImageGuide: string;
  propWithoutImageGuide: string;
  nineGridSourceMeta: string;
  optimizeBoth: string;
  optimizeSingle: string;
  enhance: string;
}

/** Nine-grid prompt template fragments. */
export interface NineGridPromptTemplateConfig {
  splitSystem: string;
  splitUser: string;
  imagePrefix: string;
  imagePanelTemplate: string;
  imageSuffix: string;
  imageNoTextConstraint: string;
  translatePrompt: string;
  rewritePrompt: string;
}

/** Video prompt template fragments. */
export interface VideoPromptTemplateConfig {
  sora2Chinese: string;
  sora2English: string;
  sora2NineGridChinese: string;
  sora2NineGridEnglish: string;
  veoStartOnly: string;
  veoStartEnd: string;
  nineGridGuardrailsChinese: string;
  nineGridGuardrailsEnglish: string;
  endFrameConstraintNote: string;
  ignoredEndFrameNote: string;
}

/** Full prompt template configuration. */
export interface PromptTemplateConfig {
  storyboard: StoryboardPromptTemplateConfig;
  keyframe: KeyframePromptTemplateConfig;
  nineGrid: NineGridPromptTemplateConfig;
  video: VideoPromptTemplateConfig;
}

/** Partial prompt template overrides persisted per episode. */
export interface PromptTemplateOverrides {
  storyboard?: Partial<StoryboardPromptTemplateConfig>;
  keyframe?: Partial<KeyframePromptTemplateConfig>;
  nineGrid?: Partial<NineGridPromptTemplateConfig>;
  video?: Partial<VideoPromptTemplateConfig>;
}

export interface QualityCheck {
  key: string;
  label: string;
  score: number; // 0-100
  weight: number; // Weight percentage in total score
  passed: boolean;
  details?: string;
}

/**
 * Optional prompt context for generation. Every field may be omitted.
 * This is persisted with the project/episode/script so the Agent's working
 * memory stays consistent with saved user preferences.
 */
export interface ContentBrief {
  audience?: string;
  audiencePainPoint?: string;
  topicPositioning?: string;
  platform?: string;
  platformGoal?: string;
  targetDuration?: string;
  aspectRatio?: AspectRatio | string;
  styleReference?: string;
  characterCountGoal?: string;
  dubbingLanguage?: string;
  rhythmGoal?: string;
  hookStrategy?: string;
  emotionGoal?: string;
  budgetTier?: 'free' | 'low' | 'medium' | 'professional' | string;
  complianceLevel?: 'standard' | 'strict' | 'manual-review' | string;
  complianceNotes?: string;
  /** Legacy approval metadata, retained for backup compatibility; never gates generation. */
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  approvedAt?: number;
  approvedBy?: 'user' | 'system' | string;
  approvedSourceFingerprint?: string;
  approvedBriefFingerprint?: string;
  version?: number;
  updatedAt?: number;
}

export interface StoryPreflightIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  suggestion?: string;
}

export interface StoryPreflightReport {
  version: number;
  passed: boolean;
  /** Legacy field; new advisory reports always set this to false. */
  requiresManualApproval: boolean;
  /** Input identifiers for advice and in-flight result consistency, not approval gates. */
  sourceFingerprint?: string;
  briefFingerprint?: string;
  resonanceScore: number;
  completionDesireScore: number;
  discussionScore: number;
  productionRiskScore: number;
  complianceRiskScore: number;
  issues: StoryPreflightIssue[];
  generatedAt: number;
}

export interface ShotQualityAssessment {
  version: number; // Quality scoring schema version
  score: number; // 0-100
  grade: 'pass' | 'warning' | 'fail';
  generatedAt: number;
  checks: QualityCheck[];
  summary: string;
}
export interface CharacterTurnaroundPanel {
  index: number;
  viewAngle: string;
  shotSize: string;
  description: string;
}

export interface CharacterTurnaroundData {
  panels: CharacterTurnaroundPanel[];
  imageUrl?: string;
  prompt?: string;
  status: 'pending' | 'generating_panels' | 'panels_ready' | 'generating_image' | 'completed' | 'failed';
}

export interface CharacterThreeViewData {
  imageUrl?: string;
  prompt?: string;
  status: 'pending' | 'generating' | 'completed' | 'failed';
}

/** 角色配音音色绑定（角色资产级） */
export interface CharacterVoiceBinding {
  modelId: string;
  voiceId: string;
  label?: string;
  updatedAt?: number;
}

/** 剧集级音频默认设置 */
export interface EpisodeAudioDefaults {
  modelId?: string;
  narrationVoice?: CharacterVoiceBinding;
  language?: string;
}

export interface Character {
  id: string;
  name: string;
  aliases?: string[];
  gender: string;
  age: string;
  personality: string;
  voiceProfile?: CharacterVoiceBinding;
  visualPrompt?: string;
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  negativePrompt?: string;
  coreFeatures?: string;
  shapeReferenceImage?: string; // Optional reference image used only for shape/silhouette guidance during generation
  referenceImage?: string;
  referenceImageHistory?: string[]; // Previous reference images (most recent first)
  referenceSheetMode?: 'turnaround' | 'threeView';
  turnaround?: CharacterTurnaroundData;
  threeView?: CharacterThreeViewData;
  variations: CharacterVariation[];
  status?: 'pending' | 'generating' | 'completed' | 'failed';
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}
export interface Scene {
  id: string;
  location: string;
  time: string;
  atmosphere: string;
  visualPrompt?: string;
  promptVersions?: PromptVersion[];
  negativePrompt?: string;
  shapeReferenceImage?: string;
  referenceImage?: string;
  referenceImageHistory?: string[];
  status?: 'pending' | 'generating' | 'completed' | 'failed';
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}
export interface Prop {
  id: string;
  name: string;
  category: string;
  description: string;
  visualPrompt?: string;
  promptVersions?: PromptVersion[];
  negativePrompt?: string;
  shapeReferenceImage?: string;
  referenceImage?: string;
  referenceImageHistory?: string[];
  status?: 'pending' | 'generating' | 'completed' | 'failed';
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}

export interface WorldMapData {
  image?: string;
  prompt?: string;
  notes?: string;
}

export interface WorldRegion {
  id: string;
  name: string;
  summary: string;
  climate: string;
  terrain: string;
  culture: string;
  architecture: string;
  visualStyle: string;
  colorPalette: string;
  musicStyle: string;
  ambientSound: string;
  landmarks: string;
}

export interface WorldLocation {
  id: string;
  name: string;
  regionId?: string;
  type: string;
  summary: string;
  visualAnchor: string;
  storyFunction: string;
  bestTime: string;
  mood: string;
  musicCue: string;
}

export interface WorldFaction {
  id: string;
  name: string;
  summary: string;
  goals: string;
  ideology: string;
  powerBase: string;
  relationships: string;
  visualStyle: string;
  musicStyle: string;
}

export interface WorldRule {
  id: string;
  name: string;
  summary: string;
  scope: string;
  impact: string;
  exceptions: string;
}

export interface WorldHistoricalEvent {
  id: string;
  name: string;
  era: string;
  summary: string;
  consequences: string;
  involvedFactionIds: string[];
  relatedRegionIds: string[];
}

export interface WorldCharacterAnchor {
  id: string;
  characterName: string;
  factionId?: string;
  homeRegionId?: string;
  homeLocationId?: string;
  worldviewRole: string;
  worldviewNeed: string;
  taboo: string;
  signatureMotif: string;
}

export interface Worldview {
  name: string;
  concept: string;
  era: string;
  climate: string;
  techLevel: string;
  culturalTone: string;
  coreConflict: string;
  consistencyRules: string;
  visualIdentity: string;
  soundtrackDirection: string;
  map: WorldMapData;
  factions: WorldFaction[];
  rules: WorldRule[];
  historicalEvents: WorldHistoricalEvent[];
  characterAnchors: WorldCharacterAnchor[];
  regions: WorldRegion[];
  locations: WorldLocation[];
}

export type AssetLibraryItemType = 'character' | 'scene' | 'prop';

export interface AssetLibraryItem {
  id: string;
  type: AssetLibraryItemType;
  name: string;
  projectId?: string;
  projectName?: string;
  createdAt: number;
  updatedAt: number;
  data: Character | Scene | Prop;
}
export interface Keyframe {
  id: string;
  type: 'start' | 'end';
  visualPrompt: string;
  promptVersions?: PromptVersion[];
  imageUrl?: string;
  imageUrlHistory?: string[];
  status: 'pending' | 'generating' | 'completed' | 'failed';
}

export interface VideoInterval {
  id: string;
  startKeyframeId: string;
  endKeyframeId: string;
  duration: number;
  motionStrength: number;
  videoUrl?: string; // video data stored as base64 or persisted URL reference
  videoUrlHistory?: string[]; // Previous videos (most recent first)
  videoDownloadFailure?: VideoDownloadFailure;
  videoDownloadFailures?: VideoDownloadFailure[];
  videoPrompt?: string; // video generation prompt
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  videoPromptMode?: 'auto' | 'manual'; // auto follows shot changes, manual preserves custom prompt
  status: 'pending' | 'generating' | 'completed' | 'failed';
}

export interface VideoDownloadFailure {
  url: string;
  attempts: number;
}

/** Supported storyboard panel counts. */
export type StoryboardGridPanelCount = 4 | 6 | 9;

/** Grid layout metadata derived from panel count. */
export interface StoryboardGridLayoutMeta {
  panelCount: StoryboardGridPanelCount;
  rows: number;
  cols: number;
}
export interface NineGridPanel {
  index: number;
  shotSize: string;
  cameraAngle: string;
  description: string;
  descriptionZh?: string;
}
export type NineGridStatus = 'pending' | 'generating_panels' | 'panels_ready' | 'generating_image' | 'completed' | 'failed';

export interface NineGridLayoutSnapshot {
  imageUrlHistory?: string[];
  panels: NineGridPanel[];
  layout?: StoryboardGridLayoutMeta;
  imageUrl?: string;
  prompt?: string;
  status: NineGridStatus;
}

export interface NineGridData extends NineGridLayoutSnapshot {
  layoutVariants?: Partial<Record<StoryboardGridPanelCount, NineGridLayoutSnapshot>>;
}

export type ShotDialogueDeliveryMode = 'onscreen' | 'voiceover' | 'offscreen' | 'none';
export type ShotDialogueTimingMode = 'relative' | 'panel-anchored';
export type ShotDialoguePanelFallback = 'move_to_next_speaker_panel' | 'split_line' | 'voiceover';
export type ShotDialogueModelFallback = 'keep_native' | 'suggest_dubbing';

export interface ShotDialoguePlan {
  enabled: boolean;
  text: string;
  speakerName?: string;
  speakerCharacterId?: string;
  deliveryMode: ShotDialogueDeliveryMode;
  priority: 'normal' | 'high';
  timing: {
    mode: ShotDialogueTimingMode;
    targetPanelIndex?: number;
    startRatioWithinPanel?: number;
    endRatioWithinPanel?: number;
    allowCrossPanel?: boolean;
    openingSilenceSeconds?: number;
    estimatedDurationSeconds?: number;
  };
  rendering: {
    requireVisibleLipSync: boolean;
    preferSpeakerFocusedShot: boolean;
    preferredShotSizes?: string[];
    prioritizeVoiceOverFx: boolean;
  };
  fallback: {
    ifPanelTooShort: ShotDialoguePanelFallback;
    ifModelWeakAtSpeech: ShotDialogueModelFallback;
  };
}

export type DubbingMode = 'narration' | 'dialogue';
export type DubbingStatus = 'pending' | 'generating' | 'completed' | 'failed';
export type DubbingOutputFormat = 'wav' | 'mp3';
export type DubbingVoiceSource = 'character' | 'episode-default' | 'model-default' | 'manual';

export interface ShotDubbing {
  mode: DubbingMode;
  text: string;
  modelId: string;
  voice?: string;
  voiceSource?: DubbingVoiceSource;
  outputFormat?: DubbingOutputFormat;
  audioUrl?: string; // base64 data url
  transcript?: string;
  status: DubbingStatus;
  error?: string;
  generatedAt?: number;
}

export type SubtitleSource = 'dubbing' | 'manual' | 'srt-import' | 'asr';
export type SubtitleTimingSource = 'dubbing' | 'estimated' | 'manual' | 'srt';

export interface SubtitleCue {
  id: string;
  shotId?: string;
  startMs: number;
  endMs: number;
  text: string;
  speakerName?: string;
  speakerCharacterId?: string;
  timingSource?: SubtitleTimingSource;
}

export interface SubtitleStyle {
  fontSize: 'sm' | 'md' | 'lg';
  position: 'bottom' | 'top';
  outline: boolean;
}

export interface SubtitleTrack {
  enabled: boolean;
  source: SubtitleSource;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  exportWithMaster?: boolean;
  /** 导出母版时把字幕烧录进画面（仅默认镜头顺序导出生效） */
  burnIn?: boolean;
  /** 配音完成后自动把对应镜头字幕标记为待更新 */
  autoSync?: boolean;
  /** 待更新的镜头 ID 列表 */
  staleShotIds?: string[];
  updatedAt: number;
}

export type ScriptGenerationMode = 'novel-to-storyboard' | 'storyboard-to-storyboard';

export interface StoryboardDraftBlock {
  id: string;
  sceneRefId: string;
  order: number;
  sourceText: string;
  actionHint?: string;
  dialogue?: string;
  cameraHint?: string;
  characterNames?: string[];
}

/** Structured narrative beat used by the storyboard director pipeline. */
export type StoryBeatPurpose =
  | 'setup'
  | 'conflict'
  | 'escalation'
  | 'reaction'
  | 'result'
  | 'hook';

export interface DialogueLine {
  id: string;
  text: string;
  speakerName: string;
  speakerCharacterId?: string;
  sceneId?: string;
  sourceText: string;
}

export interface StoryBeat {
  id: string;
  sceneId: string;
  order: number;
  purpose: StoryBeatPurpose;
  sourceText: string;
  visibleAction: string;
  characterIds: string[];
  dialogueIds: string[];
  entryState: string;
  exitState: string;
  /** Optional retention/content planning metadata. */
  hookType?: 'opening' | 'micro' | 'cliffhanger' | 'reversal' | 'question' | 'emotional' | string;
  hookStrength?: number;
  emotionTarget?: string;
  timeRange?: { start: number; end: number };
  retentionCheckpoint?: boolean;
}

export interface ShotContinuityState {
  carryIn: string;
  characterPositions: Record<string, string>;
  propStates: Record<string, string>;
  emotionalState: string;
  unresolvedGoal: string;
}

export interface DirectorQualityReport {
  version: number;
  score: number;
  dialogueCoverage: number;
  characterBindingRate: number;
  beatCoverage: number;
  duplicateShotCount: number;
  continuityRisks: string[];
  repairCount: number;
  repairHistory?: string[];
  generatedAt: number;
  summary: string;
  hookCoverage?: number;
  hookStrength?: number;
  emotionCoverage?: number;
  rhythmIssues?: string[];
  contentQualityReport?: ContentQualityReport;
}

/** Narrative/content value report, separate from technical shot readiness. */
export interface ContentQualityReport {
  version: number;
  score: number;
  grade: 'pass' | 'warning' | 'fail';
  checks: QualityCheck[];
  hookStrength: number;
  emotionCoverage: number;
  rhythmScore: number;
  platformFitScore: number;
  summary: string;
  actions: string[];
  rhythmIssues?: string[];
  generatedAt: number;
}

/** Shot data used by the director stage. */
export interface Shot {
  id: string;
  reviewStatus?: 'locked';
  sceneId: string;
  beatId?: string;
  purpose?: StoryBeatPurpose;
  actionSummary: string;
  dialogue?: string;
  dialogueIds?: string[];
  speakerCharacterId?: string;
  continuityIn?: string;
  continuityOut?: string;
  dialoguePlan?: ShotDialoguePlan;
  cameraMovement: string;
  shotSize?: string;
  splitShotCount?: number;
  characters: string[];
  characterVariations?: { [characterId: string]: string };
  props?: string[];
  keyframes: Keyframe[];
  interval?: VideoInterval;
  qualityAssessment?: ShotQualityAssessment;
  videoModel?: 'veo' | 'sora-2' | 'veo_3_1-fast' | 'veo_3_1-fast-4K' | 'veo_3_1_t2v_fast_landscape' | 'veo_3_1_t2v_fast_portrait' | 'veo_3_1_i2v_s_fast_fl_landscape' | 'veo_3_1_i2v_s_fast_fl_portrait' | 'doubao-seedance-1-5-pro' | 'bigbanana-2.5' | 'bigbanana-2.0-fast-cheep' | 'doubao-seedance-2-0-fast' | 'doubao-seedance-2-0-mini' | 'doubao-seedance-2-0' | 'happyhorse-1.0' | 'happyhorse-1.1' | 'doubao-seedance-1-5-pro-251215' | 'doubao-seedance-2-0-fast-260128' | 'doubao-seedance-2-0-260128';
  videoInputMode?: 'keyframes' | 'storyboard-grid';
  nineGrid?: NineGridData;
  dubbing?: ShotDubbing;
}

export type AutoProductionShotMode = 'keyframes' | 'storyboard-grid';
export type AutoProductionDecisionSource = 'rule' | 'existing' | 'ai' | 'manual';

export interface AutoProductionShotPlan {
  shotId: string;
  shotLabel: string;
  mode: AutoProductionShotMode;
  reason: string;
  panelCount?: StoryboardGridPanelCount;
  modelId: string;
  duration: VideoDuration;
  imageCountRemaining: number;
  needsPanelText?: boolean;
  videoCountRemaining: number;
  decisionSource: AutoProductionDecisionSource;
  isEditable: boolean;
}

export interface AutoProductionPlanSummary {
  characterImageCount: number;
  sceneImageCount: number;
  propImageCount: number;
  keyframeImageCount: number;
  nineGridImageCount: number;
  totalImageCount: number;
  totalVideoCount: number;
  remainingCharacterImageCount: number;
  remainingSceneImageCount: number;
  remainingPropImageCount: number;
  remainingAssetPromptCount: number;
  remainingKeyframeImageCount: number;
  remainingNineGridImageCount: number;
  remainingImageCount: number;
  remainingVideoCount: number;
  keyframeShotCount: number;
  nineGridShotCount: number;
}

export interface AutoProductionPlan {
  episodeId: string;
  scope: 'episode' | 'shots' | 'trial';
  createdAt: number;
  aspectRatio: AspectRatio;
  defaultVideoModelId: string;
  shots: AutoProductionShotPlan[];
  summary: AutoProductionPlanSummary;
}

export const AUTO_PRODUCTION_CANCELLED = 'AUTO_PRODUCTION_CANCELLED';

export interface VisualDevelopmentController {
  generateMissingCharacters: (options?: { shouldCancel?: () => boolean }) => Promise<{ total: number; successCount: number }>;
  generateMissingScenes: (options?: { shouldCancel?: () => boolean }) => Promise<{ total: number; successCount: number }>;
  generateMissingProps: (options?: { shouldCancel?: () => boolean }) => Promise<{ total: number; successCount: number }>;
}

export interface ShotExecutionController {
  openShot: (shotId: string, tab: 'picture' | 'action' | 'sound') => void;
  runAutoShotPlan: (
    shotPlan: AutoProductionShotPlan,
    options?: { aspectRatio?: AspectRatio; shouldCancel?: () => boolean }
  ) => Promise<boolean>;
}

export interface ArtDirection {
  colorPalette: {
    primary: string;
    secondary: string;
    accent: string;
    skinTones: string;
    saturation: string;
    temperature: string;
  };
  characterDesignRules: {
    proportions: string;
    eyeStyle: string;
    lineWeight: string;
    detailLevel: string;
  };
  lightingStyle: string;
  textureStyle: string;
  moodKeywords: string[];
  consistencyAnchors: string;
}

export interface NamedVisualPrompt {
  name: string;
  prompt: string;
}

export interface ShotVisualStyleContext {
  artDirection?: ArtDirection;
  worldviewAnchor?: string;
  scenePrompt?: string;
  characterPrompts?: NamedVisualPrompt[];
  propPrompts?: NamedVisualPrompt[];
}

export interface SceneContinuityPlan {
  sceneId: string;
  sceneIndex: number;
  carryOver?: string;
  transitionIn?: string;
  entryState?: string;
  coreBeat?: string;
  emotionalShift?: string;
  mustShow?: string[];
  exitState?: string;
  transitionOut?: string;
  avoidRepeats?: string[];
}

export interface ScriptData {
  title: string;
  genre: string;
  logline: string;
  sourceMode?: ScriptGenerationMode;
  targetDuration?: string;
  language?: string;
  visualStyle?: string;
  shotGenerationModel?: string;
  planningShotDuration?: number;
  artDirection?: ArtDirection;
  contentBrief?: ContentBrief;
  preflightReport?: StoryPreflightReport;
  characters: Character[];
  scenes: Scene[];
  props: Prop[];
  storyParagraphs: { id: number; text: string; sceneRefId: string }[];
  storyboardDrafts?: StoryboardDraftBlock[];
  storyBeats?: StoryBeat[];
  dialogueLines?: DialogueLine[];
  directorQualityReport?: DirectorQualityReport;
  contentQualityReport?: ContentQualityReport;
  continuityPlan?: SceneContinuityPlan[];
  generationMeta?: {
    structureKey?: string;
    visualsKey?: string;
    shotsKey?: string;
    continuityKey?: string;
    directorKey?: string;
    generatedAt?: number;
  };
}

export interface RenderLog {
  id: string;
  timestamp: number; // Unix timestamp when API was called
  type: 'character' | 'character-variation' | 'scene' | 'prop' | 'keyframe' | 'video' | 'script-parsing';
  resourceId: string; // ID of the resource being generated
  resourceName: string; // Human-readable name
  status: 'success' | 'failed';
  model: string; // Model used (e.g., 'imagen-3', 'veo_3_1_i2v_s_fast_fl_landscape', 'gpt-5.4')
  prompt?: string; // The prompt used (optional, for debugging)
  error?: string; // Error message if failed
  inputTokens?: number; // Input tokens consumed
  outputTokens?: number; // Output tokens generated
  totalTokens?: number; // Total tokens (if available from API)
  duration?: number; // Time taken in milliseconds
}

export interface SeriesProject {
  id: string;
  title: string;
  description?: string;
  coverImage?: string;
  createdAt: number;
  lastModified: number;
  visualStyle: string;
  language: string;
  targetDuration?: string;
  aspectRatio?: AspectRatio;
  artDirection?: ArtDirection;
  worldview?: Worldview;
  contentBrief?: ContentBrief;
  characterLibrary: Character[];
  sceneLibrary: Scene[];
  propLibrary: Prop[];
}

export interface Series {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  sortOrder: number;
  createdAt: number;
  lastModified: number;
}

export type AssetSyncStatus = 'synced' | 'outdated' | 'local-only';

export interface EpisodeCharacterRef {
  characterId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

export interface EpisodeSceneRef {
  sceneId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

export interface EpisodePropRef {
  propId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

export type ScriptGenerationStep = 'structure' | 'visuals' | 'shots';

export interface ScriptGenerationCheckpoint {
  // Next step to execute in the analyze pipeline.
  step: ScriptGenerationStep;
  // Hash of script/config inputs so stale checkpoints can be invalidated.
  configKey: string;
  // Latest successful intermediate result for resume.
  scriptData?: ScriptData | null;
  updatedAt: number;
}

export type AiEditFilter = 'none' | 'cinematic' | 'blackwhite' | 'warm' | 'cool' | 'dramatic';

export interface AiEditClip {
  id: string;
  shotId: string;
  mediaUrl: string;
  label: string;
  actionSummary: string;
  dialogue?: string;
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
  filter: AiEditFilter;
}

export interface AiEditTimeline {
  version: 1;
  updatedAt: number;
  clips: AiEditClip[];
}

export interface CutOSClipTransform {
  positionX: number;
  positionY: number;
  scale: number;
  opacity: number;
}

export type CutOSEffectPreset =
  | 'none'
  | 'grayscale'
  | 'sepia'
  | 'invert'
  | 'glitch'
  | 'vhs'
  | 'ascii'
  | 'cyberpunk'
  | 'noir';

export interface CutOSClipEffects {
  preset: CutOSEffectPreset;
  blur: number;
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
  chromakey?: {
    enabled: boolean;
    keyColor: string;
    similarity: number;
    smoothness: number;
    spill: number;
  };
}

export interface CutOSCaption {
  word: string;
  start: number;
  end: number;
}

export interface CutOSTimelineClip {
  id: string;
  mediaId: string;
  trackId: string;
  startTime: number;
  duration: number;
  sourceDuration?: number;
  playbackRate?: number;
  mediaOffset?: number;
  label: string;
  type: 'video' | 'audio';
  transform?: CutOSClipTransform;
  effects?: CutOSClipEffects;
}

export interface CutOSMediaFile {
  id: string;
  name: string;
  duration: string;
  durationSeconds: number;
  type: string;
  storagePath?: string;
  storageUrl?: string;
  objectUrl?: string;
  thumbnail: string | null;
  captions?: CutOSCaption[];
  twelveLabsStatus?: 'pending' | 'indexing' | 'ready' | 'failed';
  twelveLabsVideoId?: string;
  twelveLabsError?: string;
}

export interface CutOSTimelineData {
  clips: CutOSTimelineClip[];
  media: CutOSMediaFile[];
}

export interface Episode {
  id: string;
  projectId: string;
  seriesId: string;
  episodeNumber: number;
  title: string;
  createdAt: number;
  lastModified: number;
  /** Local revision of the full record, independent of navigation updates. */
  storageRevision?: string;
  stage: 'script' | 'assets' | 'director' | 'export' | 'prompts';
  rawScript: string;
  scriptGenerationMode: ScriptGenerationMode;
  targetDuration: string;
  language: string;
  visualStyle: string;
  contentBrief?: ContentBrief;
  aspectRatio?: AspectRatio;
  shotGenerationModel: string;
  scriptData: ScriptData | null;
  shots: Shot[];
  isParsingScript: boolean;
  renderLogs: RenderLog[];
  characterRefs: EpisodeCharacterRef[];
  sceneRefs: EpisodeSceneRef[];
  propRefs: EpisodePropRef[];
  promptTemplateOverrides?: PromptTemplateOverrides;
  audioDefaults?: EpisodeAudioDefaults;
  /** 角色名 → 音色绑定，用于剧本重新生成后按角色名继承音色 */
  voiceCastByName?: Record<string, CharacterVoiceBinding>;
  subtitleTrack?: SubtitleTrack;
  deliveryReceipt?: { fingerprint: string; createdAt: number; fileName: string; confirmedAt?: number };
  scriptGenerationCheckpoint?: ScriptGenerationCheckpoint | null;
  aiEditTimeline?: AiEditTimeline | null;
  cutosTimeline?: CutOSTimelineData | null;
  destructiveChangeApproval?: {
    fingerprint: string;
    approvedAt: number;
    reason?: string;
  } | null;
}

export type WorkspaceEpisode = Episode;

/** Supported output aspect ratios. */
export type AspectRatio = '16:9' | '9:16' | '1:1';

/** Supported video durations in seconds. */
export type VideoDuration =
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
  | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20
  | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30
  | 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40
  | 41 | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 | 50
  | 51 | 52 | 53 | 54 | 55 | 56 | 57 | 58 | 59 | 60;

/** Provider configuration for chat, image, and video models. */
export interface ModelProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  isDefault?: boolean;
  isBuiltIn?: boolean;
}

export interface ChatModelConfig {
  providerId: string;
  modelName: string;
  endpoint?: string;
}

export interface ImageModelConfig {
  providerId: string;
  modelName: string;
  endpoint?: string;
}

export interface VideoModelConfig {
  providerId: string;
  type: 'sora' | 'veo';
  modelName: string;
  endpoint?: string;
}

export interface ModelConfig {
  chatModel: ChatModelConfig;
  imageModel: ImageModelConfig;
  videoModel: VideoModelConfig;
}

export interface ModelManagerState {
  providers: ModelProvider[];
  currentConfig: ModelConfig;
  defaultAspectRatio: AspectRatio;
  defaultVideoDuration: VideoDuration;
}
