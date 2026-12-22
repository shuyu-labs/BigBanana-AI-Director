import React, { useEffect, useState, useRef } from 'react';
import {
  FileText,
  Users,
  Clapperboard,
  Film,
  ChevronLeft,
  ListTree,
  Cpu,
  Sun,
  Moon,
  Loader2,
  FolderOpen,
  BookOpen,
  User,
  Check,
  Save,
  AlertCircle,
  ListChecks,
} from 'lucide-react';
import type { EpisodeSaveState } from '../services/scriptRecovery';
import type { ProductionTask } from '../services/productionTasks';
import { useTranslation } from 'react-i18next';
import logoImg from '../logo.png';
import LanguageSwitcher from './LanguageSwitcher';
import { useTheme } from '../contexts/ThemeContext';
import { USER_MANUAL_URL, OFFICIAL_WEBSITE_URL, CREATIVE_HOME_URL, COPYRIGHT_TEXT } from '../constants/links';
import { getEpisodeSummariesByProject, getEpisodeSummariesBySeries } from '../services/workspaceRepository';

interface WorkflowEpisodeOption {
  id: string;
  episodeNumber: number;
  label: string;
}

interface StageProgress {
  scriptDone: boolean;
  assets: { done: number; total: number };
  director: { done: number; total: number };
  exportDone: boolean;
}

interface WorkflowNavProps {
  currentStage: string;
  setStage: (stage: 'script' | 'assets' | 'director' | 'export' | 'prompts') => void;
  onExit: () => void;
  onOpenAccount: () => void;
  onOpenTasks: () => void;
  tasks: readonly ProductionTask[];
  saveState: EpisodeSaveState;
  onSave: () => void;
  projectName?: string;
  onShowOnboarding?: () => void;
  onShowModelConfig?: () => void;
  isNavigationLocked?: boolean;
  episodeInfo?: { projectId: string; projectTitle: string; seriesId?: string; episodeId: string; episodeTitle: string };
  onGoToProject?: () => void;
  onSelectEpisode?: (episodeId: string) => void;
  stageProgress?: StageProgress;
}

const WorkflowNav: React.FC<WorkflowNavProps> = ({
  currentStage,
  setStage,
  onExit,
  onOpenAccount,
  onOpenTasks,
  tasks,
  saveState,
  onSave,
  projectName,
  onShowOnboarding,
  onShowModelConfig,
  isNavigationLocked,
  episodeInfo,
  onGoToProject,
  onSelectEpisode,
  stageProgress,
}) => {
  const { t } = useTranslation(['common', 'workflow', 'studio']);
  const { theme, toggleTheme } = useTheme();
  const [episodeOptions, setEpisodeOptions] = useState<WorkflowEpisodeOption[]>([]);
  const [isEpisodeOptionsLoading, setIsEpisodeOptionsLoading] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const navItems = [
    { id: 'script', label: t('workflow:navItems.script'), icon: FileText },
    { id: 'assets', label: t('workflow:navItems.assets'), icon: Users },
    { id: 'director', label: t('workflow:navItems.director'), icon: Clapperboard },
    { id: 'export', label: t('workflow:navItems.export'), icon: Film },
    { id: 'prompts', label: t('workflow:navItems.prompts'), icon: ListTree },
  ] as const;
  const saveLabel = t(`studio:status.${saveState}`);
  const SaveIcon = saveState === 'saved' ? Check : saveState === 'failed' ? AlertCircle : saveState === 'saving' ? Loader2 : Save;

  const counts = { running: 0, received: 0, unknown: 0, failed: 0 };
  for (const { status } of tasks) {
    if (status !== 'saved') counts[status]++;
  }
  const taskCount = counts.running + counts.received + counts.unknown + counts.failed;
  const hasIssues = counts.unknown > 0 || counts.failed > 0;
  const TaskIcon = counts.running ? Loader2 : hasIssues ? AlertCircle : ListChecks;
  const taskDetails = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${t(`studio:tasks.${status}`)}: ${count}`)
    .join(' · ');
  const taskLabel = t('workflow:tasks');

  const canSwitchEpisodes = Boolean(episodeInfo && onSelectEpisode);

  const getStageStatus = (
    id: string
  ): { kind: 'done' | 'progress' | 'none'; done: number; total: number } => {
    if (!stageProgress) return { kind: 'none', done: 0, total: 0 };
    if (id === 'script') {
      return stageProgress.scriptDone ? { kind: 'done', done: 1, total: 1 } : { kind: 'none', done: 0, total: 0 };
    }
    if (id === 'export') {
      return stageProgress.exportDone ? { kind: 'done', done: 1, total: 1 } : { kind: 'none', done: 0, total: 0 };
    }
    if (id === 'assets' || id === 'director') {
      const { done, total } = id === 'assets' ? stageProgress.assets : stageProgress.director;
      if (total <= 0) return { kind: 'none', done: 0, total: 0 };
      if (done >= total) return { kind: 'done', done, total };
      if (done > 0) return { kind: 'progress', done, total };
    }
    return { kind: 'none', done: 0, total: 0 };
  };

  useEffect(() => {
    setEpisodeOptions([]);
  }, [episodeInfo?.projectId]);

  useEffect(() => {
    if (!episodeInfo?.projectId || !onSelectEpisode || episodeOptions.length > 0) return;

    const projectTitle = (episodeInfo.projectTitle || '').trim();
    let cancelled = false;
    setIsEpisodeOptionsLoading(true);

    const loadEpisodeSummaries = episodeInfo.seriesId
      ? getEpisodeSummariesBySeries(episodeInfo.seriesId)
      : getEpisodeSummariesByProject(episodeInfo.projectId);

    loadEpisodeSummaries
      .then((items) => {
        if (cancelled) return;

        setEpisodeOptions(items.map((episode) => {
          const rawTitle = (episode.title || '').trim();
          const label =
            episode.episodeNumber === 1 && rawTitle && projectTitle && rawTitle === projectTitle
              ? t('workflow:episodeLabel', { count: episode.episodeNumber })
              : rawTitle || t('workflow:episodeLabel', { count: episode.episodeNumber });

          return {
            id: episode.id,
            episodeNumber: episode.episodeNumber,
            label,
          };
        }));
      })
      .catch((error) => {
        console.error('Could not load episodes', error);
        if (!cancelled) {
          setEpisodeOptions([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsEpisodeOptionsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [episodeInfo?.projectId, episodeInfo?.projectTitle, episodeInfo?.seriesId, episodeOptions.length, onSelectEpisode]);

  // 当当前集变化或列表加载完成时，自动把当前集滚动到可视区域
  useEffect(() => {
    if (!scrollContainerRef.current || !episodeInfo?.episodeId) return;
    const activeEl = scrollContainerRef.current.querySelector('[data-active="true"]') as HTMLElement;
    if (activeEl) {
      // 微小延迟等待 DOM 更新
      setTimeout(() => {
        if (!scrollContainerRef.current) return;
        const container = scrollContainerRef.current;
        const scrollLeft = activeEl.offsetLeft - container.clientWidth / 2 + activeEl.clientWidth / 2;
        container.scrollTo({ left: scrollLeft, behavior: 'smooth' });
      }, 50);
    }
  }, [episodeInfo?.episodeId, episodeOptions]);

  const handleEpisodeSelect = (episodeId: string) => {
    if (!onSelectEpisode || episodeId === episodeInfo?.episodeId) return;
    onSelectEpisode(episodeId);
  };

  const handleEpisodeWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const horizontalDelta = Math.abs(event.deltaX);
    const verticalDelta = Math.abs(event.deltaY);
    const hasHorizontalOverflow = container.scrollWidth > container.clientWidth;

    if (!hasHorizontalOverflow || verticalDelta <= horizontalDelta || verticalDelta === 0) {
      return;
    }

    event.preventDefault();
    container.scrollLeft += event.deltaY;
  };

  return (
    <aside className="workflow-nav w-16 min-[1400px]:w-60 bg-[var(--bg-base)] border-r border-[var(--border-primary)] fixed left-0 top-0 flex flex-col z-50 select-none overflow-y-auto">
      <div className="workflow-nav__header px-2 min-[1400px]:px-5 pt-5 pb-4 border-b border-[var(--border-subtle)]">
        <a href="https://director.tree456.com/" target="_blank" rel="noopener noreferrer" className="workflow-nav__brand flex items-center justify-center min-[1400px]:justify-start gap-3.5 mb-5 group cursor-pointer transition-all">
          <div className="flex items-center justify-center p-1.5 bg-[var(--bg-surface)] rounded-xl shadow-sm border border-[var(--border-subtle)] group-hover:border-[var(--accent-border)] group-hover:shadow-[0_0_8px_var(--accent-shadow)] transition-all duration-300">
            <img src={logoImg} alt="Logo" className="w-6 h-6 flex-shrink-0 group-hover:scale-105 transition-transform duration-300" />
          </div>
          <div className="hidden min-[1400px]:flex flex-col justify-center">
            <h1 className="text-[15px] font-black text-[var(--text-primary)] tracking-wide group-hover:text-[var(--accent-text)] transition-colors leading-tight">BigBanana</h1>
            <p className="text-[11px] font-bold text-[var(--text-muted)] tracking-[0.2em] uppercase mt-0.5 group-hover:text-[var(--accent-muted)] transition-colors">Production Suite</p>
          </div>
        </a>
        <button
          onClick={onExit}
          className={`w-full flex items-center justify-center gap-2 px-2 lg:px-3 py-2 rounded-lg transition-all text-xs font-semibold tracking-wide border ${
            isNavigationLocked 
              ? 'text-[var(--text-muted)] bg-[var(--bg-sunken)] border-[var(--border-subtle)] opacity-50 cursor-not-allowed' 
              : 'text-[var(--text-secondary)] bg-[var(--bg-surface)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] shadow-sm'
          }`}
          aria-label={episodeInfo ? t('workflow:backToOverview') : t('workflow:backToList')}
          title={isNavigationLocked ? t('workflow:lockLeaveTitle') : t('workflow:backToOverview')}
        >
          <ChevronLeft className={`w-3.5 h-3.5 shrink-0 transition-transform ${isNavigationLocked ? '' : 'group-hover:-translate-x-1'}`} />
          <span className="hidden min-[1400px]:inline">{episodeInfo ? t('workflow:backToOverview') : t('workflow:backToList')}</span>
        </button>
        {episodeInfo && episodeOptions.length > 1 && (
          <select aria-label={t('workflow:currentEpisode')} title={episodeInfo.episodeTitle}
            className="mt-1 min-h-9 w-full rounded text-xs text-[var(--text-primary)] bg-[var(--bg-surface)] min-[1400px]:hidden"
            value={episodeInfo.episodeId} onChange={event => handleEpisodeSelect(event.target.value)}>
            {episodeOptions.map(item => <option key={item.id} value={item.id}>{item.episodeNumber} · {item.label}</option>)}
          </select>
        )}
      </div>

      <div className="workflow-nav__project hidden min-[1400px]:block px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)]/50">
        {episodeInfo ? (
          <>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('workflow:currentProject')}</span>
            </div>
            <button onClick={onGoToProject} className="w-full flex items-start gap-2 text-[13px] text-[var(--accent-text)] hover:text-[var(--accent-hover)] transition-colors mb-3 text-left group">
              <FolderOpen className="w-4 h-4 flex-shrink-0 mt-0.5 opacity-80 group-hover:opacity-100" />
              <span className="font-medium leading-snug line-clamp-2">{episodeInfo.projectTitle}</span>
            </button>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('workflow:currentEpisode')}</div>
              {episodeOptions.length > 1 && (
                <span className="text-[11px] font-bold text-[var(--text-tertiary)] bg-[var(--border-subtle)] px-1.5 py-0.5 rounded uppercase tracking-[0.18em]">{t('workflow:episodeTotal', { count: episodeOptions.length })}</span>
              )}
            </div>
            {canSwitchEpisodes ? (
              <div 
                ref={scrollContainerRef}
                className="flex items-center gap-2 overflow-x-auto pb-2"
                onWheel={handleEpisodeWheel}
                style={{ WebkitOverflowScrolling: 'touch' }}
              >
                {isEpisodeOptionsLoading ? (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm">
                    <Loader2 className="w-3 h-3 animate-spin text-[var(--text-muted)]" />
                    {t('workflow:loadingEpisodes')}
                  </div>
                ) : episodeOptions.length > 0 ? (
                  episodeOptions.map((episode) => {
                    const isCurrentEpisode = episode.id === episodeInfo.episodeId;
                    return (
                      <button
                        key={episode.id}
                        data-active={isCurrentEpisode}
                        type="button"
                        onClick={() => handleEpisodeSelect(episode.id)}
                        className={`flex-shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all duration-200 border whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${
                          isCurrentEpisode
                            ? 'bg-[var(--text-primary)] text-[var(--bg-primary)] border-[var(--text-primary)] shadow-sm'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                        title={isNavigationLocked && !isCurrentEpisode ? t('workflow:lockSwitchEpisodeTitle') : episode.label}
                      >
                        {episode.label}
                      </button>
                    );
                  })
                ) : (
                  <div className="flex-shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm whitespace-nowrap">
                    {episodeInfo.episodeTitle}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[13px] font-semibold text-[var(--text-primary)] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1.5 shadow-sm inline-block">
                {episodeInfo.episodeTitle}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('workflow:currentProject')}</span>
            </div>
            <div className="text-[13px] font-semibold text-[var(--text-primary)] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1.5 shadow-sm mt-1.5">
              {projectName || t('workflow:unnamedProject')}
            </div>
          </>
        )}
      </div>

      <div className="workflow-nav__status flex flex-col justify-between border-b border-[var(--border-subtle)] px-2 py-1 text-xs font-medium min-[1400px]:flex-row min-[1400px]:px-3">
        <button
          type="button" onClick={onSave}
          disabled={saveState === 'saved' || saveState === 'saving'}
          title={`${saveLabel} · ${t('studio:status.saveNow')} (Ctrl+S)`}
          aria-label={`${saveLabel} · ${t('studio:status.saveNow')}`}
          className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-1.5 enabled:hover:bg-[var(--bg-hover)] ${
            saveState === 'failed' ? 'text-[var(--error-text)] bg-[var(--error-bg)]' : saveState === 'saved' ? 'text-[var(--text-muted)]' : 'text-[var(--accent-text)] bg-[var(--accent-bg)]'
          }`}>
          <SaveIcon className={`size-4 shrink-0 ${saveState === 'saving' ? 'motion-safe:animate-spin' : ''}`} />
          <span role="status" className="max-[1399px]:sr-only">{saveLabel}</span>
        </button>
        <button
          type="button" onClick={onOpenTasks} aria-haspopup="dialog"
          title={taskDetails ? `${taskLabel} · ${taskDetails}` : taskLabel}
          aria-label={taskLabel} aria-description={taskDetails || undefined}
          className={`relative flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-1.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
            hasIssues ? 'text-[var(--warning-text)]' : taskCount ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
          }`}
        >
          <TaskIcon className={`size-4 shrink-0 ${counts.running ? 'motion-safe:animate-spin' : ''}`} />
          <span className="hidden min-[1400px]:inline">{taskLabel}</span>
          {taskCount > 0 && (
            <span aria-hidden="true" className={`min-w-4 rounded-full px-1 text-[11px] font-bold leading-4 tabular-nums max-[1399px]:absolute max-[1399px]:-right-1 max-[1399px]:-top-1 max-[1399px]:text-[10px] max-[1399px]:leading-[14px] ${
              hasIssues ? 'bg-orange-700 text-white dark:bg-orange-400 dark:text-stone-950' : 'bg-[var(--accent-bg)] text-[var(--accent-text)]'
            }`}>
              {taskCount > 99 ? '99+' : taskCount}
            </span>
          )}
        </button>
      </div>

      {isNavigationLocked && (
        <div className="hidden min-[1400px]:block mx-4 mt-3 rounded-xl border border-[var(--warning)]/25 bg-[var(--warning)]/8 shadow-sm">
          <div
            className="flex items-center gap-2 px-3 py-2.5"
            title={t('workflow:taskRunningDescription')}
          >
            <Loader2 className="w-3.5 h-3.5 text-[var(--warning)] motion-safe:animate-spin flex-shrink-0" />
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--warning)]">
              <span className="font-bold uppercase tracking-wider">{t('workflow:taskRunning')}</span>
              <span className="mx-1 text-[var(--warning)]/50">·</span>
              <span className="text-[var(--warning)]/80">{t('workflow:taskRunningDescription')}</span>
            </span>
          </div>
        </div>
      )}

      <nav className="workflow-nav__menu grow shrink-0 px-2 py-3 space-y-1">
        {navItems.map((item) => {
          const isActive = currentStage === item.id;
          const isLocked = isNavigationLocked && !isActive;
          const status = getStageStatus(item.id);
          const statusTitle =
            status.kind === 'done'
              ? t('workflow:stageStatus.ariaDone', { stage: item.label })
              : status.kind === 'progress'
                ? t('workflow:stageStatus.ariaProgress', { stage: item.label, done: status.done, total: status.total })
                : '';
          return (
            <button
              key={item.id}
              onClick={() => setStage(item.id)}
              aria-label={statusTitle || item.label}
              aria-current={isActive ? 'step' : undefined}
              className={`workflow-nav__item w-full flex items-center justify-center min-[1400px]:justify-between min-h-10 px-2 py-2 rounded-xl transition-colors group relative ${
                isActive ? 'bg-[var(--bg-surface)] border border-[var(--border-secondary)] shadow-sm'
                : isLocked ? 'border border-transparent text-[var(--text-muted)] opacity-50 cursor-not-allowed'
                : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--nav-hover-bg)] hover:text-[var(--text-primary)]'
              }`}
              title={isLocked ? t('workflow:lockSwitchPageTitle') : statusTitle ? `${item.label} · ${statusTitle}` : item.label}
            >
              {isActive && (
                <div className="absolute left-[-11px] top-1/2 -translate-y-1/2 w-[3px] h-5 bg-[var(--text-primary)] rounded-r-full shadow-[0_0_8px_var(--text-primary)] fade-in"></div>
              )}
              <div className="flex items-center gap-3">
                <div className={`workflow-nav__item-icon p-1.5 rounded-lg transition-colors ${isActive ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'bg-transparent text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'}`}>
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                </div>
                <span className={`workflow-nav__item-label hidden min-[1400px]:inline text-[13px] text-left ${isActive ? 'font-bold text-[var(--text-primary)]' : 'font-medium'}`}>{item.label}</span>
              </div>
              {status.kind !== 'none' && (
                <span
                  className="workflow-nav__item-status hidden min-[1400px]:inline-flex items-center gap-1 font-mono text-[11px] leading-none"
                  aria-hidden="true"
                >
                  {status.kind === 'done' ? (
                    <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                  ) : (
                    <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-1.5 py-0.5 text-[var(--text-tertiary)]">
                      {status.done}/{status.total}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="workflow-nav__footer p-2 mx-2 mb-2 bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-xl space-y-1">
        <LanguageSwitcher compact className="workflow-nav__language max-[1399px]:flex-col bg-[var(--bg-base)]" />

        <button type="button" onClick={toggleTheme} className="w-full flex items-center justify-center lg:justify-between px-2 py-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-all" title={theme === 'dark' ? t('common:theme.switchToLight') : t('common:theme.switchToDark')}>
          <div className="flex items-center gap-2">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden min-[1400px]:inline text-[13px] font-medium">{theme === 'dark' ? t('common:theme.light') : t('common:theme.dark')}</span>
          </div>
        </button>

        <a
          href={USER_MANUAL_URL}
          target="_blank"
          rel="noreferrer"
          className="w-full flex items-center justify-center lg:justify-between px-2 py-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all"
          title={t('workflow:manual')}
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4" />
            <span className="hidden min-[1400px]:inline text-[13px] font-medium">{t('workflow:manual')}</span>
          </div>
        </a>
        {onShowModelConfig && (
          <button type="button" onClick={onShowModelConfig} className="w-full flex items-center justify-center lg:justify-between px-2 py-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-all" title={t('workflow:modelConfig')}>
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4" />
              <span className="hidden min-[1400px]:inline text-[13px] font-medium">{t('workflow:modelConfig')}</span>
            </div>
          </button>
        )}
        <a
          href="/account"
          onClick={event => { event.preventDefault(); onOpenAccount(); }}
          className="w-full flex items-center justify-center lg:justify-between px-2 py-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all"
          title={t('workflow:accountCenter')}
        >
          <div className="flex items-center gap-2">
            <User className="w-4 h-4" />
            <span className="hidden min-[1400px]:inline text-[13px] font-medium">{t('workflow:accountCenter')}</span>
          </div>
        </a>
        
        <div className="workflow-nav__footer-links hidden min-[1400px]:block pt-2 pb-1 border-t border-[var(--border-subtle)] mt-1 px-1 text-center">
          <div className="flex justify-center items-center gap-1 mb-1">
            <a href={OFFICIAL_WEBSITE_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center px-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
              aria-label={t('workflow:officialWebsite')}
              title={t('workflow:officialWebsite')}
            >
              {t('workflow:officialWebsite')}
            </a>
            <span aria-hidden="true" className="text-[var(--text-muted)]/70">·</span>
            <a href={CREATIVE_HOME_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center px-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
              aria-label={t('workflow:creativeHome')}
              title={t('workflow:creativeHome')}
            >
              {t('workflow:creativeHome')}
            </a>
          </div>
          <div className="hidden text-[11px] text-[var(--text-muted)] font-mono tracking-wider opacity-60 [@media(min-height:860px)]:block">
            {COPYRIGHT_TEXT}
          </div>
        </div>
      </div>
    </aside>
  );
};

export default WorkflowNav;
