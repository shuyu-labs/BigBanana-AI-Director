import { VISUAL_STYLE_PROMPTS as AI_VISUAL_STYLE_PROMPTS } from '../../services/ai/promptConstants';
import type { AspectRatio, StoryboardGridLayoutMeta, StoryboardGridPanelCount } from '../../core/types';
import {
  NINE_GRID_SPLIT_PROMPT as SHARED_NINE_GRID_SPLIT_PROMPT,
  NINE_GRID_IMAGE_PROMPT_TEMPLATE as SHARED_NINE_GRID_IMAGE_PROMPT_TEMPLATE,
} from '../../services/ai/storyboardPromptTemplates';

// UI样式常量
export const STYLES = {
  // 容器样式
  mainContainer: "flex flex-col h-full bg-[var(--bg-secondary)] relative overflow-hidden",
  toolbar: "h-16 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] px-6 flex items-center justify-between shrink-0",
  workbench: "w-[480px] bg-[var(--bg-deep)] flex flex-col h-full shadow-2xl animate-in slide-in-from-right-10 duration-300 relative z-20",
  workbenchHeader: "h-16 px-6 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-surface)] shrink-0",
  workbenchContent: "flex-1 overflow-y-auto p-6 space-y-8",
  
  // 卡片样式
  card: "group relative flex flex-col bg-[var(--bg-elevated)] border rounded-xl overflow-hidden cursor-pointer transition-all duration-200",
  cardActive: "border-[var(--accent)] ring-1 ring-[var(--accent-border)] shadow-xl scale-[0.98]",
  cardInactive: "border-[var(--border-primary)] hover:border-[var(--border-secondary)] hover:shadow-lg",
  
  // 按钮样式
  primaryButton: "px-4 py-2 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] rounded-lg text-xs font-bold uppercase tracking-wide transition-all flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)]",
  secondaryButton: "px-4 py-2 bg-[var(--bg-surface)] text-[var(--text-tertiary)] border border-[var(--border-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-primary)] rounded-lg text-xs font-bold uppercase tracking-wide transition-all flex items-center gap-2",
  iconButton: "p-2 hover:bg-[var(--bg-hover)] rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors",
  
  // 模态框样式
  modalOverlay: "fixed inset-0 z-50 bg-[var(--overlay-heavy)] backdrop-blur-sm flex items-center justify-center p-4",
  modalContainer: "bg-[var(--bg-elevated)] border border-[var(--border-secondary)] rounded-xl p-6 max-w-2xl w-full space-y-4 shadow-2xl",
  modalTextarea: "w-full h-64 bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-secondary)] rounded-lg p-4 text-sm outline-none focus:border-[var(--accent)] transition-colors resize-none",
  
  // 内容区域
  sectionHeader: "flex items-center gap-2 border-b border-[var(--border-primary)] pb-2",
  contentBox: "bg-[var(--bg-surface)] p-5 rounded-xl border border-[var(--border-primary)]",
};

// 视觉风格配置
export const VISUAL_STYLE_PROMPTS: Record<string, string> = AI_VISUAL_STYLE_PROMPTS;

// 默认配置
export const DEFAULTS = {
  videoModel: 'sora-2' as const,
  batchGenerateDelay: 3000, // 批量生成延迟（毫秒）
};

export const AI_SPLIT_SHOT_COUNT_LIMITS = {
  min: 2,
  max: 5,
  default: 3,
} as const;

// ============================================
// 九宫格分镜预览相关常量（高级功能）
// ============================================

export const STORYBOARD_GRID_LAYOUTS: Record<
  StoryboardGridPanelCount,
  StoryboardGridLayoutMeta & { label: string; shortLabel: string; positionLabels: string[] }
> = {
  4: {
    panelCount: 4,
    rows: 2,
    cols: 2,
    label: '四宫格',
    shortLabel: '4格',
    positionLabels: [
      '左上 (Top-Left)',
      '右上 (Top-Right)',
      '左下 (Bottom-Left)',
      '右下 (Bottom-Right)',
    ],
  },
  6: {
    panelCount: 6,
    rows: 2,
    cols: 3,
    label: '六宫格',
    shortLabel: '6格',
    positionLabels: [
      '左上 (Top-Left)',
      '中上 (Top-Center)',
      '右上 (Top-Right)',
      '左下 (Bottom-Left)',
      '中下 (Bottom-Center)',
      '右下 (Bottom-Right)',
    ],
  },
  9: {
    panelCount: 9,
    rows: 3,
    cols: 3,
    label: '九宫格',
    shortLabel: '9格',
    positionLabels: [
      '左上 (Top-Left)',
      '中上 (Top-Center)',
      '右上 (Top-Right)',
      '左中 (Middle-Left)',
      '正中 (Center)',
      '右中 (Middle-Right)',
      '左下 (Bottom-Left)',
      '中下 (Bottom-Center)',
      '右下 (Bottom-Right)',
    ],
  },
};

const STORYBOARD_GRID_LAYOUTS_PORTRAIT: Partial<Record<
  StoryboardGridPanelCount,
  StoryboardGridLayoutMeta & { label: string; shortLabel: string; positionLabels: string[] }
>> = {
  6: {
    panelCount: 6,
    rows: 3,
    cols: 2,
    label: '六宫格',
    shortLabel: '6格',
    positionLabels: [
      '左上 (Top-Left)',
      '右上 (Top-Right)',
      '左中 (Middle-Left)',
      '右中 (Middle-Right)',
      '左下 (Bottom-Left)',
      '右下 (Bottom-Right)',
    ],
  },
};

export const DEFAULT_STORYBOARD_PANEL_COUNT: StoryboardGridPanelCount = 9;

export const resolveStoryboardGridLayout = (
  panelCount?: number,
  fallbackPanelLength?: number,
  aspectRatio?: AspectRatio
) => {
  const candidate = panelCount ?? fallbackPanelLength;
  if (candidate === 4 || candidate === 6 || candidate === 9) {
    if (aspectRatio === '9:16' && STORYBOARD_GRID_LAYOUTS_PORTRAIT[candidate]) {
      return STORYBOARD_GRID_LAYOUTS_PORTRAIT[candidate]!;
    }
    return STORYBOARD_GRID_LAYOUTS[candidate];
  }
  return STORYBOARD_GRID_LAYOUTS[DEFAULT_STORYBOARD_PANEL_COUNT];
};

const isStoryboardGridPanelCount = (
  value?: number
): value is StoryboardGridPanelCount => value === 4 || value === 6 || value === 9;

const isPositiveInteger = (value?: number): value is number =>
  Number.isInteger(value) && value > 0;

const inferStoredStoryboardAspectRatio = (
  layout?: Partial<StoryboardGridLayoutMeta>,
  aspectRatio?: AspectRatio
): AspectRatio | undefined => {
  if (layout?.panelCount === 6) {
    if (layout.rows === 3 && layout.cols === 2) return '9:16';
    if (layout.rows === 2 && layout.cols === 3) return '16:9';
  }
  return aspectRatio;
};

export const resolveStoredStoryboardGridLayout = (
  layout?: Partial<StoryboardGridLayoutMeta>,
  fallbackPanelLength?: number,
  aspectRatio?: AspectRatio
) => {
  const preferredAspectRatio = inferStoredStoryboardAspectRatio(layout, aspectRatio);
  const fallbackLayout = resolveStoryboardGridLayout(
    layout?.panelCount,
    fallbackPanelLength,
    preferredAspectRatio
  );

  if (!layout) {
    return fallbackLayout;
  }

  const panelCount = isStoryboardGridPanelCount(layout.panelCount)
    ? layout.panelCount
    : fallbackLayout.panelCount;
  const rows = isPositiveInteger(layout.rows) ? layout.rows : fallbackLayout.rows;
  const cols = isPositiveInteger(layout.cols) ? layout.cols : fallbackLayout.cols;

  if (
    panelCount === fallbackLayout.panelCount
    && rows === fallbackLayout.rows
    && cols === fallbackLayout.cols
  ) {
    return fallbackLayout;
  }

  const layoutForLabels = resolveStoryboardGridLayout(
    panelCount,
    fallbackPanelLength,
    inferStoredStoryboardAspectRatio({ panelCount, rows, cols }, preferredAspectRatio)
  );

  return {
    ...layoutForLabels,
    panelCount,
    rows,
    cols,
  };
};

export const getStoryboardPositionLabel = (
  panelIndex: number,
  panelCount?: number,
  fallbackPanelLength?: number,
  aspectRatio?: AspectRatio
): string => {
  const layout = resolveStoryboardGridLayout(panelCount, fallbackPanelLength, aspectRatio);
  return layout.positionLabels[panelIndex] || `面板 ${panelIndex + 1}`;
};

export const getStoredStoryboardPositionLabel = (
  panelIndex: number,
  layout?: Partial<StoryboardGridLayoutMeta>,
  fallbackPanelLength?: number,
  aspectRatio?: AspectRatio
): string => {
  const resolvedLayout = resolveStoredStoryboardGridLayout(layout, fallbackPanelLength, aspectRatio);
  return resolvedLayout.positionLabels[panelIndex] || `面板 ${panelIndex + 1}`;
};

export const NINE_GRID = {
  // 典型景别列表
  defaultShotSizes: ['远景', '全景', '中全景', '中景', '中近景', '近景', '特写', '大特写', '极端特写'],
  // 典型机位角度列表
  defaultCameraAngles: ['俯拍', '平视', '仰拍', '侧面', '正面', '背面', '斜拍', '鸟瞰', '低角度'],
};

// 九宫格 AI 拆分提示词模板（共享，Chat 模型使用）
export const NINE_GRID_SPLIT_PROMPT = SHARED_NINE_GRID_SPLIT_PROMPT;

// 九宫格图片生成提示词模板（共享，Gemini Image 使用）
export const NINE_GRID_IMAGE_PROMPT_TEMPLATE = SHARED_NINE_GRID_IMAGE_PROMPT_TEMPLATE;
