import React from 'react';
import { Loader2, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NewApiLog, NewApiLogStats, NewApiStatus, NewApiTask } from '../../services/newApiService';
import { LogView } from './types';
import { formatDateTime, formatQuotaInUsd } from './utils';
import { EmptyState, SectionCard, StatCard } from './ui';

interface LogsPanelProps {
  status: NewApiStatus | null;
  logView: LogView;
  setLogView: React.Dispatch<React.SetStateAction<LogView>>;
  logs: NewApiLog[];
  logsLoading: boolean;
  logStats: NewApiLogStats | null;
  logType: number;
  setLogType: (nextType: number) => void;
  logStart: string;
  setLogStart: React.Dispatch<React.SetStateAction<string>>;
  logEnd: string;
  setLogEnd: React.Dispatch<React.SetStateAction<string>>;
  logTokenName: string;
  setLogTokenName: React.Dispatch<React.SetStateAction<string>>;
  logModelName: string;
  setLogModelName: React.Dispatch<React.SetStateAction<string>>;
  logPage: number;
  logPageSize: number;
  logTotal: number;
  onUsageSearch: () => Promise<void>;
  onUsagePageChange: (page: number) => Promise<void>;
  tasks: NewApiTask[];
  tasksLoading: boolean;
  taskStart: string;
  setTaskStart: React.Dispatch<React.SetStateAction<string>>;
  taskEnd: string;
  setTaskEnd: React.Dispatch<React.SetStateAction<string>>;
  taskTaskId: string;
  setTaskTaskId: React.Dispatch<React.SetStateAction<string>>;
  taskStatus: string;
  setTaskStatus: React.Dispatch<React.SetStateAction<string>>;
  taskPlatform: string;
  setTaskPlatform: React.Dispatch<React.SetStateAction<string>>;
  taskPage: number;
  taskPageSize: number;
  taskTotal: number;
  onTaskSearch: () => Promise<void>;
  onTaskPageChange: (page: number) => Promise<void>;
}

const inputClassName = 'border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--border-secondary)]';
const EMPTY_TEXT = '—';

const LOG_TYPE_TOPUP = 1;
const LOG_TYPE_CONSUMPTION = 2;
const LOG_TYPE_MANAGEMENT = 3;
const LOG_TYPE_SYSTEM = 4;
const LOG_TYPE_ERROR = 5;
const LOG_TYPE_REFUND = 6;

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

const formatTaskDuration = (submitTime?: number, finishTime?: number) => {
  if (!submitTime || !finishTime || finishTime < submitTime) return EMPTY_TEXT;
  const totalSeconds = Math.max(0, Math.floor(finishTime - submitTime));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3600) return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
};

const normalizeTaskStatus = (tt: TranslateFn, value?: string) => {
  switch (String(value || '').toUpperCase()) {
    case 'NOT_START':
      return { label: tt('未开始'), className: 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-secondary)]' };
    case 'SUBMITTED':
      return { label: tt('已提交'), className: 'bg-[var(--info-bg)] text-[var(--info-text)] border border-[var(--info-border)]' };
    case 'QUEUED':
      return { label: tt('排队中'), className: 'bg-[var(--info-bg)] text-[var(--info-text)] border border-[var(--info-border)]' };
    case 'IN_PROGRESS':
      return { label: tt('进行中'), className: 'bg-[var(--warning-bg)] text-[var(--warning-text)] border border-[var(--warning-border)]' };
    case 'SUCCESS':
      return { label: tt('成功'), className: 'bg-[var(--success-bg)] text-[var(--success-text)] border border-[var(--success-border)]' };
    case 'FAILURE':
      return { label: tt('失败'), className: 'bg-[var(--error-bg)] text-[var(--error-text)] border border-[var(--error-border)]' };
    default:
      return { label: value || tt('未知'), className: 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-secondary)]' };
  }
};

const normalizePlatform = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw) return EMPTY_TEXT;

  const platformMap: Record<string, string> = {
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    google: 'Google',
    gemini: 'Gemini',
    minimax: 'MiniMax',
    kling: 'Kling',
    runway: 'Runway',
    luma: 'Luma',
    pika: 'Pika',
    sora: 'Sora',
    suno: 'Suno',
    stability: 'Stability',
    jimeng: '即梦',
    haiper: 'Haiper',
  };

  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, '');
  return platformMap[normalized] ?? raw;
};

const normalizeTaskAction = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw) return EMPTY_TEXT;

  const actionMap: Record<string, string> = {
    imagetovideo: '图生视频',
    img2video: '图生视频',
    texttovideo: '文生视频',
    txt2video: '文生视频',
    t2v: '文生视频',
    texttoimage: '文生图',
    txt2img: '文生图',
    t2i: '文生图',
    imagetoimage: '图生图',
    img2img: '图生图',
    i2i: '图生图',
    music: '音乐生成',
    tts: '语音合成',
    speech: '语音合成',
    transcription: '语音转写',
    stt: '语音转写',
  };

  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, '');
  return actionMap[normalized] ?? raw.replace(/[_-]+/g, ' ');
};

const parseProgressValue = (value?: string) => {
  if (!value) return null;
  const raw = String(value).trim();
  const normalized = raw.endsWith('%') ? raw.slice(0, -1) : raw;
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric)) return null;
  if (numeric <= 1 && raw.includes('.')) {
    return Math.max(0, Math.min(100, Math.round(numeric * 100)));
  }
  return Math.max(0, Math.min(100, Math.round(numeric)));
};

const formatDurationSeconds = (value?: number) => {
  if (value === undefined || value === null) return EMPTY_TEXT;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return EMPTY_TEXT;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
};

const parseLogOther = (value?: string) => {
  if (!value) return null;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
};

const getLogTypeMeta = (tt: TranslateFn, type: number) => {
  switch (type) {
    case LOG_TYPE_TOPUP:
      return { label: tt('充值'), className: 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30' };
    case LOG_TYPE_CONSUMPTION:
      return { label: tt('消费'), className: 'bg-[var(--success-bg)] text-[var(--success-text)] border border-[var(--success-border)]' };
    case LOG_TYPE_MANAGEMENT:
      return { label: tt('管理'), className: 'bg-[var(--warning-bg)] text-[var(--warning-text)] border border-[var(--warning-border)]' };
    case LOG_TYPE_SYSTEM:
      return { label: tt('系统'), className: 'bg-violet-500/10 text-violet-300 border border-violet-500/30' };
    case LOG_TYPE_ERROR:
      return { label: tt('错误'), className: 'bg-[var(--error-bg)] text-[var(--error-text)] border border-[var(--error-border)]' };
    case LOG_TYPE_REFUND:
      return { label: tt('退款'), className: 'bg-[var(--info-bg)] text-[var(--info-text)] border border-[var(--info-border)]' };
    default:
      return { label: tt('未知'), className: 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-secondary)]' };
  }
};

const getLogSummary = (tt: TranslateFn, log: NewApiLog) => {
  const other = parseLogOther(log.other);
  const summary: string[] = [];

  if (log.type === LOG_TYPE_REFUND) {
    summary.push(tt('异步任务退款'));
  }

  if (log.channel_name) {
    summary.push(tt('渠道：{{value}}', { value: log.channel_name }));
  } else if (log.channel) {
    summary.push(tt('渠道：{{value}}', { value: log.channel }));
  }

  if (log.group) {
    summary.push(tt('分组：{{value}}', { value: log.group }));
  }

  if (log.request_id) {
    summary.push(tt('Request ID：{{value}}', { value: log.request_id }));
  }

  if (typeof other?.billing_source === 'string') {
    const billingSource = String(other.billing_source);
    if (billingSource === 'subscription') {
      summary.push(tt('由订阅抵扣'));
    }
  }

  if (typeof other?.task_id === 'string') {
    summary.push(tt('任务：{{value}}', { value: String(other.task_id) }));
  }

  return summary;
};

const getLogAmountLabel = (tt: TranslateFn, logType: number, usesUsageStats: boolean) => {
  if (usesUsageStats) return tt('消耗额度');
  if (logType === LOG_TYPE_REFUND) return tt('当前页退款');
  if (logType === LOG_TYPE_TOPUP) return tt('当前页充值');
  return tt('当前页花费');
};

const getUsageStatHint = (tt: TranslateFn, logType: number, usesUsageStats: boolean) => {
  if (usesUsageStats) return tt('当前筛选条件下的累计消费金额。');
  if (logType === LOG_TYPE_REFUND) return tt('当前页退款日志合计。new-api 统计接口仅返回消费额度，不提供退款总额统计。');
  if (logType === LOG_TYPE_TOPUP) return tt('当前页充值日志合计。new-api 统计接口不提供充值总额统计。');
  return tt('当前页日志额度合计。new-api 统计接口仅返回消费额度。');
};

const TaskProgress: React.FC<{ status?: string; progress?: string }> = ({ status, progress }) => {
  const percent = parseProgressValue(progress);
  if (percent === null) {
    return <span className="text-sm text-[var(--text-secondary)]">{progress || EMPTY_TEXT}</span>;
  }

  const barClassName = String(status || '').toUpperCase() === 'FAILURE' ? 'bg-[var(--error)]' : 'bg-[var(--success)]';

  return (
    <div className="flex min-w-[160px] items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-hover)]">
        <div className={`h-full rounded-full ${barClassName}`} style={{ width: `${percent}%` }} />
      </div>
      <span className="whitespace-nowrap text-xs font-medium text-[var(--text-secondary)]">{percent}%</span>
    </div>
  );
};

export const LogsPanel: React.FC<LogsPanelProps> = ({
  status,
  logView,
  setLogView,
  logs,
  logsLoading,
  logStats,
  logType,
  setLogType,
  logStart,
  setLogStart,
  logEnd,
  setLogEnd,
  logTokenName,
  setLogTokenName,
  logModelName,
  setLogModelName,
  logPage,
  logPageSize,
  logTotal,
  onUsageSearch,
  onUsagePageChange,
  tasks,
  tasksLoading,
  taskStart,
  setTaskStart,
  taskEnd,
  setTaskEnd,
  taskTaskId,
  setTaskTaskId,
  taskStatus,
  setTaskStatus,
  taskPlatform,
  setTaskPlatform,
  taskPage,
  taskPageSize,
  taskTotal,
  onTaskSearch,
  onTaskPageChange,
}) => {
  const { t } = useTranslation('accountCenter');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const usageTotalPages = Math.max(1, Math.ceil(logTotal / logPageSize));
  const taskTotalPages = Math.max(1, Math.ceil(taskTotal / taskPageSize));
  const usesUsageStats = logType === LOG_TYPE_CONSUMPTION;
  const visibleQuotaTotal = logs.reduce((total, log) => total + (Number(log.quota) || 0), 0);

  const taskSummary = tasks.reduce(
    (summary, task) => {
      const taskState = String(task.status || '').toUpperCase();
      if (taskState === 'SUCCESS') summary.success += 1;
      if (taskState === 'FAILURE') summary.failure += 1;
      if (['SUBMITTED', 'QUEUED', 'IN_PROGRESS'].includes(taskState)) summary.running += 1;
      return summary;
    },
    { success: 0, running: 0, failure: 0 },
  );

  return (
    <div className="space-y-6">
      <SectionCard
        title={logView === 'usage' ? tt('使用日志') : tt('任务日志')}
        description={logView === 'usage'
          ? tt('按时间、令牌和模型筛选后，快速确认消费来源与错误分布。')
          : tt('查看异步任务的提交时间、执行进度、状态和结果链接。')}
        action={(
          <button
            onClick={logView === 'usage' ? () => void onUsageSearch() : () => void onTaskSearch()}
            disabled={logView === 'usage' ? logsLoading : tasksLoading}
            className="flex items-center gap-2 px-4 py-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors text-xs font-bold uppercase tracking-widest disabled:opacity-60"
          >
            {(logView === 'usage' ? logsLoading : tasksLoading) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {logView === 'usage' ? tt('查询使用日志') : tt('查询任务日志')}
          </button>
        )}
      >
        <div className="space-y-5">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLogView('usage')}
              className={`px-4 py-2 text-[11px] font-bold uppercase tracking-widest border transition-colors ${logView === 'usage' ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]' : 'bg-transparent text-[var(--text-tertiary)] border-[var(--border-primary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)]'}`}
            >
              {tt('使用日志')}
            </button>
            <button
              type="button"
              onClick={() => setLogView('tasks')}
              className={`px-4 py-2 text-[11px] font-bold uppercase tracking-widest border transition-colors ${logView === 'tasks' ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]' : 'bg-transparent text-[var(--text-tertiary)] border-[var(--border-primary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)]'}`}
            >
              {tt('任务日志')}
            </button>
          </div>

          {logView === 'usage' ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <select
                value={logType}
                onChange={(event) => setLogType(Number(event.target.value))}
                className={inputClassName}
              >
                <option value={LOG_TYPE_CONSUMPTION}>{tt('消费日志')}</option>
                <option value={LOG_TYPE_TOPUP}>{tt('充值日志')}</option>
                <option value={LOG_TYPE_MANAGEMENT}>{tt('管理日志')}</option>
                <option value={LOG_TYPE_SYSTEM}>{tt('系统日志')}</option>
                <option value={LOG_TYPE_ERROR}>{tt('错误日志')}</option>
                <option value={LOG_TYPE_REFUND}>{tt('退款日志')}</option>
              </select>
              <input
                type="datetime-local"
                value={logStart}
                onChange={(event) => setLogStart(event.target.value)}
                className={inputClassName}
              />
              <input
                type="datetime-local"
                value={logEnd}
                onChange={(event) => setLogEnd(event.target.value)}
                className={inputClassName}
              />
              <input
                value={logTokenName}
                onChange={(event) => setLogTokenName(event.target.value)}
                placeholder={tt('按令牌名称筛选')}
                className={inputClassName}
              />
              <input
                value={logModelName}
                onChange={(event) => setLogModelName(event.target.value)}
                placeholder={tt('按模型名称筛选')}
                className={inputClassName}
              />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <input
                type="datetime-local"
                value={taskStart}
                onChange={(event) => setTaskStart(event.target.value)}
                className={inputClassName}
              />
              <input
                type="datetime-local"
                value={taskEnd}
                onChange={(event) => setTaskEnd(event.target.value)}
                className={inputClassName}
              />
              <input
                value={taskTaskId}
                onChange={(event) => setTaskTaskId(event.target.value)}
                placeholder={tt('按任务 ID 筛选')}
                className={inputClassName}
              />
              <input
                value={taskPlatform}
                onChange={(event) => setTaskPlatform(event.target.value)}
                placeholder={tt('按平台筛选，例如 openai')}
                className={inputClassName}
              />
              <select
                value={taskStatus}
                onChange={(event) => setTaskStatus(event.target.value)}
                className={inputClassName}
              >
                <option value="">{tt('全部状态')}</option>
                <option value="NOT_START">{tt('未开始')}</option>
                <option value="SUBMITTED">{tt('已提交')}</option>
                <option value="QUEUED">{tt('排队中')}</option>
                <option value="IN_PROGRESS">{tt('进行中')}</option>
                <option value="SUCCESS">{tt('成功')}</option>
                <option value="FAILURE">{tt('失败')}</option>
              </select>
            </div>
          )}
        </div>
      </SectionCard>

      {logView === 'usage' ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <StatCard label={getLogAmountLabel(tt, logType, usesUsageStats)} value={formatQuotaInUsd(usesUsageStats ? logStats?.quota : visibleQuotaTotal, status, 6)} hint={getUsageStatHint(tt, logType, usesUsageStats)} />
            <StatCard label="RPM" value={usesUsageStats ? (logStats?.rpm ?? 0) : EMPTY_TEXT} hint={usesUsageStats ? tt('每分钟请求速率。') : tt('仅消费日志提供请求速率统计。')} />
            <StatCard label="TPM" value={usesUsageStats ? (logStats?.tpm ?? 0) : EMPTY_TEXT} hint={usesUsageStats ? tt('每分钟 Token 消耗量。') : tt('仅消费日志提供 Token 统计。')} />
          </div>

          <SectionCard title={tt('日志明细')} description={tt('保留类型、来源、额度和详情摘要，便于快速确认消费、错误和退款来源。')}>
            {logsLoading ? (
              <div className="flex min-h-[240px] items-center justify-center text-[var(--text-tertiary)]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : logs.length === 0 ? (
              <EmptyState title={tt('暂无日志')} description={tt('可以先调整时间范围、令牌名称或模型名称，再重新查询。')} />
            ) : (
              <div className="max-h-[70vh] overflow-auto border border-[var(--border-primary)]">
                <table className="min-w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-secondary)]">
                    <tr>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('时间')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('类型')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('令牌 / 用户')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('模型')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('额度 / 用时')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('详情')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => {
                      const typeMeta = getLogTypeMeta(tt, log.type);
                      const summaryLines = getLogSummary(tt, log);
                      const modelLabel = log.model_name || (log.type === LOG_TYPE_REFUND ? tt('异步任务') : EMPTY_TEXT);
                      const primaryIdentity = log.token_name || log.username || EMPTY_TEXT;
                      const secondaryIdentity = log.token_name && log.username ? log.username : '';
                      const hasTokenUsage = [LOG_TYPE_CONSUMPTION, LOG_TYPE_ERROR, LOG_TYPE_REFUND].includes(log.type);
                      const quotaLabel = formatQuotaInUsd(log.quota, status, 6);
                      const usageText = hasTokenUsage
                        ? `${log.prompt_tokens ?? 0} / ${log.completion_tokens ?? 0}`
                        : formatDurationSeconds(log.use_time);

                      return (
                        <tr key={log.id} className="border-t border-[var(--border-primary)] align-top">
                          <td className="whitespace-nowrap px-4 py-3">{formatDateTime(log.created_at)}</td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider ${typeMeta.className}`}>
                              {typeMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="max-w-[220px] truncate font-medium text-[var(--text-primary)]" title={primaryIdentity}>{primaryIdentity}</div>
                            {secondaryIdentity ? (
                              <div className="mt-1 max-w-[220px] truncate text-xs text-[var(--text-tertiary)]" title={secondaryIdentity}>{secondaryIdentity}</div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <div className="max-w-[220px] truncate" title={modelLabel}>{modelLabel}</div>
                            {log.ip ? (
                              <div className="mt-1 max-w-[220px] truncate text-xs text-[var(--text-tertiary)]" title={log.ip}>{log.ip}</div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <div className="whitespace-nowrap">{quotaLabel}</div>
                            <div className="mt-1 text-xs text-[var(--text-tertiary)]">
                              {hasTokenUsage ? tt('输入 / 输出：{{value}}', { value: usageText }) : tt('用时：{{value}}', { value: usageText })}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="max-w-[320px] space-y-1">
                              {summaryLines.map((line, index) => (
                                <div key={`${log.id}-summary-${index}`} className="truncate text-xs text-[var(--text-secondary)]" title={line}>{line}</div>
                              ))}
                              {log.content ? (
                                <div className="truncate text-xs text-[var(--text-tertiary)]" title={log.content}>{log.content}</div>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {logTotal > logPageSize && (
              <div className="mt-5 flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-widest">
                <span>{tt('第 {{page}} / {{totalPages}} 页，共 {{total}} 条', { page: logPage, totalPages: usageTotalPages, total: logTotal })}</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => void onUsagePageChange(Math.max(1, logPage - 1))}
                    disabled={logPage <= 1}
                    className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40"
                  >
                    {tt('上一页')}
                  </button>
                  <button
                    onClick={() => void onUsagePageChange(Math.min(usageTotalPages, logPage + 1))}
                    disabled={logPage >= usageTotalPages}
                    className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40"
                  >
                    {tt('下一页')}
                  </button>
                </div>
              </div>
            )}
          </SectionCard>
        </>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <StatCard label={tt('任务总数')} value={taskTotal} hint={tt('当前筛选条件下的任务总量。')} />
            <StatCard label={tt('本页成功')} value={taskSummary.success} hint={tt('当前列表中已成功完成的任务。')} />
            <StatCard label={tt('本页进行中')} value={taskSummary.running} hint={tt('当前列表中处于排队或执行中的任务。')} />
            <StatCard label={tt('本页失败')} value={taskSummary.failure} hint={tt('当前列表中执行失败的任务。')} />
          </div>

          <SectionCard title={tt('任务明细')} description={tt('支持查看异步任务的状态、进度、耗时和结果链接。')}>
            {tasksLoading ? (
              <div className="flex min-h-[240px] items-center justify-center text-[var(--text-tertiary)]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : tasks.length === 0 ? (
              <EmptyState title={tt('暂无任务')} description={tt('可以先调整时间范围、任务 ID、平台或状态，再重新查询。')} />
            ) : (
              <div className="max-h-[70vh] overflow-auto border border-[var(--border-primary)]">
                <table className="min-w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-secondary)]">
                    <tr>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('提交时间')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('完成时间')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('耗时')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('任务 ID')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('任务状态')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('进度')}</th>
                      <th className="px-4 py-3 text-left text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('详情')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((task) => {
                      const statusMeta = normalizeTaskStatus(tt, task.status);
                      const resultUrl = typeof task.result_url === 'string' && /^https?:\/\//.test(task.result_url) ? task.result_url : '';
                      const taskId = task.task_id || EMPTY_TEXT;

                      return (
                        <tr key={task.id} className="border-t border-[var(--border-primary)] align-top">
                          <td className="whitespace-nowrap px-4 py-3">{formatDateTime(task.submit_time)}</td>
                          <td className="whitespace-nowrap px-4 py-3">{formatDateTime(task.finish_time)}</td>
                          <td className="whitespace-nowrap px-4 py-3">{formatTaskDuration(task.submit_time, task.finish_time)}</td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                            <div className="max-w-[320px] truncate whitespace-nowrap" title={taskId}>{taskId}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider ${statusMeta.className}`}>
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <TaskProgress status={task.status} progress={task.progress} />
                          </td>
                          <td className="px-4 py-3">
                            {resultUrl ? (
                              <a
                                href={resultUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-bold text-[var(--accent-text)] hover:opacity-80"
                              >
                                {tt('查看结果')}
                              </a>
                            ) : task.fail_reason ? (
                              <span className="block max-w-[240px] truncate text-[var(--error-text)]" title={task.fail_reason}>
                                {task.fail_reason}
                              </span>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">{EMPTY_TEXT}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {taskTotal > taskPageSize && (
              <div className="mt-5 flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-widest">
                <span>{tt('第 {{page}} / {{totalPages}} 页，共 {{total}} 条', { page: taskPage, totalPages: taskTotalPages, total: taskTotal })}</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => void onTaskPageChange(Math.max(1, taskPage - 1))}
                    disabled={taskPage <= 1}
                    className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40"
                  >
                    {tt('上一页')}
                  </button>
                  <button
                    onClick={() => void onTaskPageChange(Math.min(taskTotalPages, taskPage + 1))}
                    disabled={taskPage >= taskTotalPages}
                    className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40"
                  >
                    {tt('下一页')}
                  </button>
                </div>
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
};
