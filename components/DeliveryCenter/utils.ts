/**
 * DeliveryCenter 工具函数
 */
import { WorkspaceEpisode, RenderLog } from '../../core/types';
import i18n from '../../locales';
import { currentCutPlan } from '../../services/deliveryPlan';
import { collectSourceAssets } from '../../services/deliveryAssets';

const td = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`deliveryCenter:${key}`, { defaultValue: key, ...options });

/**
 * 收集并排序渲染日志
 */
export const collectRenderLogs = (project: WorkspaceEpisode): RenderLog[] => {
  const logs = project.renderLogs || [];
  return logs.sort((a, b) => b.timestamp - a.timestamp);
};

/**
 * 当前可剪辑片段的预估时长，不包括尚未生成的镜头。
 */
export const calculateEstimatedDuration = (project: WorkspaceEpisode): number => currentCutPlan(project).durationMs / 1000;

/**
 * 获取完成的镜头列表
 */
export const getCompletedShots = (project: WorkspaceEpisode) => {
  return project.shots.filter(s => s.interval?.videoUrl?.trim());
};

/**
 * 计算进度百分比
 */
export const calculateProgress = (project: WorkspaceEpisode): number => {
  const totalShots = project.shots.length;
  const completedShots = getCompletedShots(project).length;
  return totalShots > 0 ? Math.floor(100 * completedShots / totalShots) : 0;
};

/**
 * 格式化时间戳
 */
export const formatTimestamp = (timestamp: number): string => {
  const locale = i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US';
  return new Date(timestamp).toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
};

/**
 * 格式化持续时间(毫秒转秒)
 */
export const formatDuration = (duration: number): string => {
  return td('logs.duration', { value: (duration / 1000).toFixed(1) });
};

/**
 * 检查是否有可下载的资源
 */
export const hasDownloadableAssets = (project: WorkspaceEpisode): boolean =>
  collectSourceAssets(project).some((asset) => !!asset.url);

/**
 * 统计日志状态
 */
export const getLogStats = (logs: RenderLog[]) => {
  return {
    total: logs.length,
    success: logs.filter(l => l.status === 'success').length,
    failed: logs.filter(l => l.status === 'failed').length
  };
};

/**
 * 获取日志类型图标
 */
export const getLogTypeIcon = (type: string): string => {
  const iconMap: Record<string, string> = {
    'character': '👤',
    'character-variation': '👤',
    'scene': '🎬',
    'prop': '🧰',
    'keyframe': '🖼️',
    'video': '🎥',
    'script-parsing': '📝'
  };
  return iconMap[type] || '📝';
};

/**
 * 获取日志状态文案
 */
export const getLogStatusLabel = (status: string): string => {
  const labelMap: Record<string, string> = {
    'success': td('logs.status.success'),
    'failed': td('logs.status.failed'),
    'pending': td('logs.status.pending')
  };

  return labelMap[status] || status;
};

/**
 * 获取日志类型文案
 */
export const getLogTypeLabel = (type: string): string => {
  const labelMap: Record<string, string> = {
    'character': td('logs.types.character'),
    'character-variation': td('logs.types.characterVariation'),
    'scene': td('logs.types.scene'),
    'prop': td('logs.types.prop'),
    'keyframe': td('logs.types.keyframe'),
    'video': td('logs.types.video'),
    'script-parsing': td('logs.types.scriptParsing')
  };

  return labelMap[type] || type;
};

/**
 * 获取状态颜色类名
 */
export const getStatusColorClass = (status: string): string => {
  const colorMap: Record<string, string> = {
    'success': 'text-[var(--success-text)] bg-[var(--success-bg)] border-[var(--success-border)]',
    'failed': 'text-[var(--error-text)] bg-[var(--error-bg)] border-[var(--error-border)]',
    'pending': 'text-[var(--warning-text)] bg-[var(--warning-bg)] border-[var(--warning-border)]'
  };
  return colorMap[status] || 'text-[var(--text-tertiary)] bg-[var(--border-secondary)]/10 border-[var(--border-secondary)]/30';
};

/**
 * 检查日志是否有详细信息
 */
export const hasLogDetails = (log: RenderLog): boolean => {
  return !!(log.prompt || log.resourceId || log.inputTokens || log.outputTokens);
};
