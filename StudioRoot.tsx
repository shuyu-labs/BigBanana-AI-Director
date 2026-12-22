import React, { Suspense, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { lazyView as lazy } from './lib/lazyView';
import { Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import WorkflowNav from './components/WorkflowNav';
import DramaAgentLauncher from './components/DramaAgentLauncher';
import ProjectHub from './components/ProjectHub';
import StoryPlanning from './components/StoryPlanning';
import AutoProductionModal from './components/StoryPlanning/AutoProductionModal';
import MarketingLanding from './components/MarketingLanding';
import Onboarding, { shouldShowOnboarding, resetOnboarding } from './components/Onboarding';
import { ONBOARDING_STORAGE_KEY } from './components/Onboarding/constants';
import CreatorServiceAgreementModal from './components/CreatorServiceAgreementModal';
import {
  AUTO_PRODUCTION_CANCELLED,
  AutoProductionPlan,
  ContentBrief,
  SeriesProject,
  WorkspaceEpisode,
  VisualDevelopmentController,
  ShotExecutionController,
} from './core/types';
import { Loader2, Sparkles, Monitor, X } from 'lucide-react';
import {
  saveEpisode,
  saveEpisodeStage,
  saveEpisodeAspectRatio,
  loadEpisode,
  exportSeriesProjectData,
  saveSeriesProjectAndEpisode,
  type ProjectEpisodeWriteGuard,
  EpisodeSaveConflictError,
} from './services/workspaceRepository';
import { setGlobalApiKey } from './services/aiService';
import { setLogCallback, clearLogCallback } from './services/renderLogService';
import { useAlert } from './components/GlobalAlert';
import { ProjectProvider, useProjectContext } from './contexts/ProjectContext';
import {
  useBackupTransfer,
  PROJECT_BACKUP_TRANSFER_MESSAGES,
  projectBackupFileName,
} from './hooks/useBackupTransfer';
import { checkCharacterSync, checkSceneSync, checkPropSync } from './services/characterSyncService';
import { clearInFlightGenerationStates } from './services/generationStateService';
import { resolveProjectAspectRatio } from './services/projectAspectRatioService';
import { resolveVideoModelRouting } from './services/videoModelCapabilities';
import { DestructiveChangeBlockedError } from './services/destructiveChangeGuard';
import {
  buildStoragePressureMessage,
  getStoragePressureSnapshot,
  isQuotaExceededStorageError,
} from './services/storagePressureService';
import AssetSyncBanner from './components/CharacterLibrary/AssetSyncBanner';
import logoImg from './logo.png';
import ContentBriefEditor from './components/ContentBriefEditor';
import SystemAnnouncementBanner from './components/SystemAnnouncementBanner';
import { applyDocumentSeo } from './lib/seo';
import { useTheme } from './contexts/ThemeContext';
import {
  hasAcceptedCreatorServiceAgreement,
  markCreatorServiceAgreementAccepted,
} from './services/creatorServiceAgreementService';
import { isDefaultEpisodeTitle, isPlaceholderProjectTitle } from './services/projectNaming';
import { getContentBriefDecisionPayload } from './services/contentPreflightService';
import { discardRecovery, EpisodeSaveState, recoveryFor, rememberScript } from './services/scriptRecovery';
import { readShotPosition, saveProjectPosition, saveShotPosition } from './services/workspacePosition';
import { isCurrentDelivery } from './services/deliveryReceipt';
import { authorizeProduction, ProductionApproval } from './services/productionBudget';
import { applyManualAutoProductionShotOverride, recalculateAutoProductionPlan } from './services/autoProductionService';
import {
  acknowledgeTasks, detachLocalJobs, getTasks, needsAttention, ProductionTask, subscribeTasks, trackLocalJobs,
} from './services/productionTasks';

const ProductionTray = lazy(() => import('./components/ProductionTray'));
const ProjectOverview = lazy(() => import('./components/ProjectOverview'));
const CharacterLibraryPage = lazy(() => import('./components/CharacterLibrary'));
const WorldviewEditor = lazy(() => import('./components/WorldviewEditor'));
const NewApiConsole = lazy(() => import('./components/NewApiConsole'));
const ModelConfigModal = lazy(() => import('./components/ModelConfig'));
const loadAssets = () => import('./components/VisualDevelopment');
const loadDirector = () => import('./components/ShotExecution');
const VisualDevelopment = lazy(loadAssets);
const ShotExecution = lazy(loadDirector);
const DeliveryCenter = lazy(() => import('./components/DeliveryCenter'));
const StagePrompts = lazy(() => import('./components/StagePrompts'));
const DramaAgent = lazy(() => import('./components/DramaAgent'));

function LoadingScreen() {
  const { t } = useTranslation('studio');
  return <div role="status" className="grid h-full min-h-24 place-items-center text-[var(--text-muted)]">{t('status.loading')}</div>;
}

const buildWorkspaceSeo = (t: (key: string, options?: Record<string, unknown>) => string) => ({
  title: t('seo.workspaceTitle'),
  description: t('seo.workspaceDescription'),
  robots: 'noindex, nofollow',
  canonical: 'https://director.tree456.com/workspace',
  ogTitle: t('seo.workspaceTitle'),
  ogDescription: t('seo.workspaceDescription'),
  ogUrl: 'https://director.tree456.com/workspace',
  twitterTitle: t('seo.workspaceTitle'),
  twitterDescription: t('seo.workspaceDescription'),
  twitterUrl: 'https://director.tree456.com/workspace',
} as const);

const APP_ENTRY_PATH = '/workspace';

const isWorkspacePath = (pathname: string): boolean =>
  pathname === APP_ENTRY_PATH || pathname === '/account' || pathname.startsWith('/project/');

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function MobileWarning({ onContinue }: { onContinue: () => void }) {
  const { t } = useTranslation('studio');

  return (
    <div className="h-screen bg-[var(--bg-base)] flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-6">
        <img src={logoImg} alt="Logo" className="w-20 h-20 mx-auto mb-4" />
        <h1 className="text-2xl font-bold text-[var(--text-primary)] mb-2">{t('mobileWarning.title')}</h1>
        <div className="bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-xl p-8">
          <p className="text-[var(--text-tertiary)] text-base leading-relaxed mb-4">{t('mobileWarning.description')}</p>
          <p className="text-[var(--text-muted)] text-sm">{t('mobileWarning.detail')}</p>
          <button
            type="button"
            onClick={onContinue}
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {t('mobileWarning.continueAnyway')}
          </button>
        </div>
      </div>
    </div>
  );
}

function EpisodeWorkspace() {
  const { t } = useTranslation(['studio', 'common']);
  const { episodeId } = useParams<{ episodeId: string }>();
  const navigate = useNavigate();
  const { showAlert } = useAlert();
  const { theme } = useTheme();
  const {
    project,
    currentEpisode,
    setCurrentEpisode,
    updateProject: updateSeriesProject,
    updateProjectState: updateSeriesProjectState,
    updateEpisode,
    syncAllCharactersToEpisode,
    syncAllScenesToEpisode,
    syncAllPropsToEpisode,
  } = useProjectContext();
  const [isStageGenerating, setIsStageGenerating] = useState(false);
  const [isAgentGenerating, setIsAgentGenerating] = useState(false);
  const [isStoryDraftPending, setIsStoryDraftPending] = useState(false);
  const [isAutoProductionRunning, setIsAutoProductionRunning] = useState(false);
  const [autoProductionProgress, setAutoProductionProgress] = useState<{
    current: number;
    total: number;
    title: string;
    detail?: string;
  } | null>(null);
  const isGenerating = isStageGenerating || isAgentGenerating || isAutoProductionRunning;
  const [saveStatus, setSaveStatus] = useState<EpisodeSaveState>('saved');
  const [saveConflict, setSaveConflict] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const agentLauncherRef = useRef<HTMLButtonElement>(null);
  const [agentSession, setAgentSession] = useState<AbortController | null>(null);
  useLayoutEffect(() => () => agentSession?.abort(), [agentSession, episodeId]);
  const [promptShotId, setPromptShotId] = useState<string>();
  const [showTasks, setShowTasks] = useState(false);
  const [agentPlan, setAgentPlan] = useState<AutoProductionPlan | null>(null);
  const activeBudget = useRef<ReturnType<typeof authorizeProduction> | null>(null);
  const [tasks, setTasks] = useState<ProductionTask[]>([]);
  const localJobs = useRef<ProductionTask[]>([]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showModelConfig, setShowModelConfig] = useState(false);
  const [contentBriefEditorOpen, setContentBriefEditorOpen] = useState(false);
  const [contentBriefSetupSnapshot, setContentBriefSetupSnapshot] = useState<{
    brief: ContentBrief;
    rawScript: string;
  } | null>(null);
  const saveNow = useRef<(() => void) | null>(null);
  const saveRevision = useRef(0);
  const [retryRevision, setRetryRevision] = useState(0);
  const lastPersistedEpisodeRef = useRef<WorkspaceEpisode | null>(null);
  const storageBaselineRef = useRef<WorkspaceEpisode | null>(null);
  const episodeWriteTail = useRef(Promise.resolve());
  const latestEpisodeRef = useRef<WorkspaceEpisode | null>(null);
  const leaving = useRef(false);
  const lastStorageAlertLevelRef = useRef<'warning' | 'critical' | null>(null);
  const lastStorageCheckAtRef = useRef(0);
  const isStorageCheckRunningRef = useRef(false);
  const assetsControllerRef = useRef<VisualDevelopmentController | null>(null);
  const directorControllerRef = useRef<ShotExecutionController | null>(null);
  const autoProductionCancelRef = useRef(false);
  const formatErrorMessage = useCallback(
    (error: unknown) => (error instanceof Error ? error.message : t('projectHub:defaults.unknownError')),
    [t]
  );
  const { handleExportData: handleExportCurrentProjectData } = useBackupTransfer({
    exporter: async () => {
      if (!project?.id) throw new Error(t('studio:backup.exportProjectUnavailable'));
      return exportSeriesProjectData(project.id);
    },
    exportFileName: (timestamp, extension = 'zip') => projectBackupFileName(project?.id || 'workspace', timestamp, extension),
    showAlert,
    messages: PROJECT_BACKUP_TRANSFER_MESSAGES,
  });
  const exportBackup = useRef(handleExportCurrentProjectData);
  exportBackup.current = handleExportCurrentProjectData;

  const maybeWarnStoragePressure = useCallback(
    async (reason: 'load' | 'save' | 'quota-error') => {
      const now = Date.now();
      if (reason !== 'quota-error' && now - lastStorageCheckAtRef.current < 20000) {
        return;
      }
      if (isStorageCheckRunningRef.current) {
        return;
      }

      isStorageCheckRunningRef.current = true;
      lastStorageCheckAtRef.current = now;

      try {
        const snapshot = await getStoragePressureSnapshot();
        if (!snapshot.supported) return;

        if (!snapshot.shouldRecommendBackup) {
          lastStorageAlertLevelRef.current = null;
          return;
        }

        const nextLevel = snapshot.level === 'critical' ? 'critical' : 'warning';
        if (reason !== 'quota-error' && lastStorageAlertLevelRef.current === nextLevel) {
          return;
        }

        lastStorageAlertLevelRef.current = nextLevel;

        const headline =
          reason === 'quota-error'
            ? t('studio:backup.storageQuotaHeadline')
            : nextLevel === 'critical'
              ? t('studio:backup.storageCriticalHeadline')
              : t('studio:backup.storageWarningHeadline');

        const followup =
          reason === 'quota-error'
            ? t('studio:backup.storageQuotaFollowup')
            : t('studio:backup.storageFollowup');

        showAlert(
          [
            headline,
            '',
            buildStoragePressureMessage(snapshot, {
              includePersistenceHint: true,
              includeBackupHint: true,
            }),
            '',
            followup,
          ].join('\n'),
          {
            title:
              reason === 'quota-error'
                ? t('studio:backup.storageQuotaTitle')
                : nextLevel === 'critical'
                  ? t('studio:backup.storageCriticalTitle')
                  : t('studio:backup.storageWarningTitle'),
            type: reason === 'quota-error' ? 'error' : 'warning',
            showCancel: true,
            confirmText: t('studio:backup.exportNow'),
            cancelText: t('common:actions.cancel'),
            onConfirm: () => {
              void exportBackup.current();
            },
          }
        );
      } catch (error) {
        console.warn('Storage pressure check failed.', error);
      } finally {
        isStorageCheckRunningRef.current = false;
      }
    },
    [project?.id, showAlert, t]
  );

  useLayoutEffect(() => {
    latestEpisodeRef.current = currentEpisode?.id === episodeId ? currentEpisode : null;
    return () => { latestEpisodeRef.current = null; };
  }, [currentEpisode, episodeId]);

  const queueEpisodeWrite = useCallback(<T,>(episode: WorkspaceEpisode, write: (expected: WorkspaceEpisode) => Promise<T>) => {
    const pending = episodeWriteTail.current.then(() => {
      const baseline = storageBaselineRef.current;
      if (baseline?.id !== episode.id || latestEpisodeRef.current?.id !== episode.id) {
        throw new EpisodeSaveConflictError();
      }
      return write(baseline);
    });
    episodeWriteTail.current = pending.then(() => undefined, () => undefined);
    return pending;
  }, []);

  const persistEpisodeWithStorageGuard = useCallback(
    (episode: WorkspaceEpisode, isCurrent: () => boolean = () => true) => queueEpisodeWrite(episode, async (expected) => {
      if (!isCurrent()) return;
      try {
        const saved = await saveEpisode(episode, expected);
        const latest = latestEpisodeRef.current;
        if (latest?.id === episode.id) {
          storageBaselineRef.current = saved;
          lastPersistedEpisodeRef.current = episode;
          setSaveConflict(false);
          if (latest.rawScript === episode.rawScript) discardRecovery(episode.id);
          else rememberScript(latest, episode.rawScript);
        }
        try {
          acknowledgeTasks(saved, episode);
        } catch (error) {
          console.warn('Could not acknowledge saved media', error);
          showAlert(t('studio:tasks.storage'), { type: 'warning' });
        }
        void maybeWarnStoragePressure('save');
      } catch (error) {
        if (isQuotaExceededStorageError(error)) {
          await maybeWarnStoragePressure('quota-error');
        }
        throw error;
      }
    }),
    [maybeWarnStoragePressure, queueEpisodeWrite, showAlert, t]
  );

  const persistEpisodeAndProject = useCallback(
    (projectId: string, updates: Partial<SeriesProject>, episode: WorkspaceEpisode, guard?: ProjectEpisodeWriteGuard) => queueEpisodeWrite(episode, async (expected) => {
      const saved = await saveSeriesProjectAndEpisode(projectId, updates, episode, expected, guard);
      if (latestEpisodeRef.current?.id === episode.id) storageBaselineRef.current = saved.episode;
      return saved;
    }),
    [queueEpisodeWrite]
  );

  useEffect(() => {
    if (!episodeId) return;
    setShowTasks(false);
    const refresh = () => {
      try {
        setTasks(getTasks(episodeId));
      } catch (error) {
        console.error('Could not load production tasks', error);
        showAlert(t('studio:tasks.storage'), { type: 'error' });
      }
    };
    refresh();
    const unsubscribe = subscribeTasks(refresh);
    return () => {
      unsubscribe();
      detachLocalJobs(localJobs.current);
      localJobs.current = [];
    };
  }, [episodeId]);

  useLayoutEffect(() => {
    if (currentEpisode?.id !== episodeId || !currentEpisode) return;
    try {
      localJobs.current = trackLocalJobs(currentEpisode, localJobs.current);
    } catch (error) {
      console.error('Could not record production tasks', error);
      showAlert(t('studio:tasks.storage'), { type: 'error' });
    }
  }, [episodeId, currentEpisode]);

  useEffect(() => {
    if (!episodeId) return;
    let cancelled = false;
    setAgentOpen(false);
    setAgentPlan(null);
    setAgentSession(null);
    setIsAgentGenerating(false);
    setPromptShotId(undefined);
    setSaveStatus('saved');
    setSaveConflict(false);
    loadEpisode(episodeId).then(ep => {
      if (cancelled) return;
      lastPersistedEpisodeRef.current = ep;
      storageBaselineRef.current = ep;
      const draft = recoveryFor(ep);
      if (!draft) {
        setCurrentEpisode(ep);
        return;
      }
      const recovered = { ...ep, rawScript: draft.text, scriptGenerationCheckpoint: null };
      if (draft.base === ep.rawScript) {
        setCurrentEpisode(recovered);
        showAlert(t('studio:status.recovered'), { type: 'info' });
      } else {
        setCurrentEpisode(ep);
        showAlert(t('studio:status.recoveryConflict'), {
          type: 'warning', showCancel: true, confirmText: t('studio:status.recover'),
          cancelText: t('studio:status.keepStored'),
          onConfirm: () => { if (!cancelled) setCurrentEpisode(recovered); },
          onCancel: () => discardRecovery(ep.id),
        });
      }
    }).catch((error) => {
      if (cancelled) return;
      showAlert(formatErrorMessage(error), { type: 'error' });
      navigate(APP_ENTRY_PATH);
    });
    return () => {
      cancelled = true;
      lastPersistedEpisodeRef.current = null;
      storageBaselineRef.current = null;
      setCurrentEpisode(null);
    };
  }, [episodeId]);

  useEffect(() => {
    if (currentEpisode && currentEpisode.id === episodeId) saveProjectPosition(currentEpisode);
  }, [episodeId, currentEpisode?.id, currentEpisode?.title, currentEpisode?.episodeNumber]);

  useEffect(() => {
    if (!import.meta.env.PROD || !navigator.onLine || !navigator.serviceWorker) return;
    const next = currentEpisode?.stage === 'script' ? loadAssets : currentEpisode?.stage === 'assets' ? loadDirector : undefined;
    if (!next) return;
    let cancelled = false;
    void navigator.serviceWorker.ready.then(() => {
      if (!cancelled && navigator.onLine) void next().catch(error => console.warn('Next stage preload failed', error));
    });
    return () => { cancelled = true; };
  }, [currentEpisode?.stage]);

  useEffect(() => {
    if (currentEpisode) {
      setLogCallback((log) => {
        updateEpisode(prev => ({
          ...prev,
          renderLogs: [...(prev.renderLogs || []), log]
        }));
      });
    } else {
      clearLogCallback();
    }
    return () => clearLogCallback();
  }, [currentEpisode?.id]);

  useEffect(() => {
    if (!currentEpisode?.id) return;
    void maybeWarnStoragePressure('load');
  }, [currentEpisode?.id, maybeWarnStoragePressure]);

  useLayoutEffect(() => {
    const revision = ++saveRevision.current;
    const previous = lastPersistedEpisodeRef.current;
    if (!currentEpisode || currentEpisode.id !== episodeId || currentEpisode === previous) return;
    if (previous) rememberScript(currentEpisode, previous.rawScript);
    setSaveStatus('unsaved');
    const save = async () => {
      if (revision !== saveRevision.current || !saveNow.current || leaving.current) return;
      clearTimeout(timer);
      saveNow.current = null;
      setSaveStatus('saving');
      try {
        await persistEpisodeWithStorageGuard(currentEpisode, () => revision === saveRevision.current && !leaving.current);
        if (revision === saveRevision.current && !leaving.current) setSaveStatus('saved');
      } catch (e) {
        if (revision !== saveRevision.current) return;
        console.error("Auto-save failed", e);
        saveNow.current = save;
        setSaveStatus('failed');
        if (e instanceof EpisodeSaveConflictError) {
          setSaveConflict(true);
          return;
        }
        if (e instanceof DestructiveChangeBlockedError) {
          const summaryLines = [
            e.assessment.summary.clearedScriptData ? t('studio:blockedOverwrite.lineScript') : null,
            e.assessment.summary.clearedCharacters > 0 ? t('studio:blockedOverwrite.lineCharacters', { count: e.assessment.summary.clearedCharacters }) : null,
            e.assessment.summary.clearedScenes > 0 ? t('studio:blockedOverwrite.lineScenes', { count: e.assessment.summary.clearedScenes }) : null,
            e.assessment.summary.clearedProps > 0 ? t('studio:blockedOverwrite.lineProps', { count: e.assessment.summary.clearedProps }) : null,
            e.assessment.summary.removedShots > 0 ? t('studio:blockedOverwrite.lineShots', { count: e.assessment.summary.removedShots }) : null,
            e.assessment.summary.lostKeyframes > 0 ? t('studio:blockedOverwrite.lineKeyframes', { count: e.assessment.summary.lostKeyframes }) : null,
            e.assessment.summary.lostNineGrids > 0 ? t('studio:blockedOverwrite.lineNineGrids', { count: e.assessment.summary.lostNineGrids }) : null,
            e.assessment.summary.lostVideos > 0 ? t('studio:blockedOverwrite.lineVideos', { count: e.assessment.summary.lostVideos }) : null,
            e.assessment.summary.lostDubbings > 0 ? t('studio:blockedOverwrite.lineDubbings', { count: e.assessment.summary.lostDubbings }) : null,
          ].filter(Boolean) as string[];

          lastPersistedEpisodeRef.current = e.previousEpisode;
          setCurrentEpisode(e.previousEpisode);
          setSaveStatus('saved');
          showAlert(
            [
              t('studio:blockedOverwrite.messageTop'),
              '',
              ...summaryLines,
              '',
              t('studio:blockedOverwrite.messageBottom'),
            ].join('\n'),
            {
              type: 'warning',
              title: t('studio:blockedOverwrite.title'),
              confirmText: t('common:actions.gotIt'),
            }
          );
          return;
        }
        if (!isQuotaExceededStorageError(e)) {
          showAlert(
            t('studio:error.withMessage', {
              prefix: t('studio:error.autoSaveFailedPrefix'),
              message: formatErrorMessage(e),
            }),
            { type: 'error' }
          );
        }
      }
    };
    saveNow.current = save;
    const timer = window.setTimeout(save, 450);
    return () => {
      ++saveRevision.current;
      saveNow.current = null;
      clearTimeout(timer);
    };
  }, [episodeId, currentEpisode, formatErrorMessage, persistEpisodeWithStorageGuard, showAlert, t, retryRevision]);

  useEffect(() => {
    const saveShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveNow.current?.();
      }
    };
    window.addEventListener('keydown', saveShortcut);
    return () => window.removeEventListener('keydown', saveShortcut);
  }, []);

  useEffect(() => {
    if (saveStatus === 'saved' && !isStoryDraftPending && !isGenerating) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [saveStatus, isStoryDraftPending, isGenerating]);

  useEffect(() => {
    if (!project || !currentEpisode) return;
    if (currentEpisode.episodeNumber !== 1) return;

    const projectTitle = (project.title || '').trim();
    const isProjectPlaceholder = isPlaceholderProjectTitle(projectTitle);

    if (!isProjectPlaceholder) return;

    const candidateTitle = (currentEpisode.scriptData?.title || currentEpisode.title || '').trim();
    if (!candidateTitle) return;
    if (isDefaultEpisodeTitle(candidateTitle)) return;
    if (candidateTitle === projectTitle) return;

    updateSeriesProject({ title: candidateTitle });
  }, [project, currentEpisode, updateSeriesProject]);

  useEffect(() => {
    if (!currentEpisode || currentEpisode.aspectRatio) return;
    const aspectRatio = project?.aspectRatio || resolveProjectAspectRatio(currentEpisode);
    const lastModified = Date.now();
    const nextEpisode = { ...currentEpisode, aspectRatio, lastModified };
    updateEpisode(() => nextEpisode);
    if (lastPersistedEpisodeRef.current !== currentEpisode) return;
    lastPersistedEpisodeRef.current = nextEpisode;
    setSaveStatus('saving');
    void saveEpisodeAspectRatio(nextEpisode.id, aspectRatio, lastModified).then(() => {
      if (lastPersistedEpisodeRef.current === nextEpisode && !saveNow.current) setSaveStatus('saved');
    }).catch((error) => {
      console.error('Failed to persist episode aspect ratio:', error);
      if (lastPersistedEpisodeRef.current === nextEpisode) {
        lastPersistedEpisodeRef.current = null;
        setRetryRevision(value => value + 1);
      }
    });
  }, [project?.aspectRatio, currentEpisode, persistEpisodeWithStorageGuard, updateEpisode]);

  const handleUpdateProject = useCallback((updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => {
    if (latestEpisodeRef.current?.id !== episodeId) return;
    if (typeof updates !== 'function' && updates.aspectRatio && updates.aspectRatio !== project?.aspectRatio) {
      updateSeriesProject({ aspectRatio: updates.aspectRatio });
    }
    updateEpisode(prev => {
      if (prev.id !== episodeId) return prev;
      return typeof updates === 'function' ? updates(prev) : { ...prev, ...updates };
    });
  }, [episodeId, project?.aspectRatio, updateEpisode, updateSeriesProject]);

  const handleRegisterAssetsController = useCallback((controller: VisualDevelopmentController | null) => {
    assetsControllerRef.current = controller;
  }, []);

  const handleRegisterDirectorController = useCallback((controller: ShotExecutionController | null) => {
    directorControllerRef.current = controller;
  }, []);

  const waitForController = async <T,>(
    getController: () => T | null,
    label: string,
    timeoutMs = 15000
  ): Promise<T> => {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      if (autoProductionCancelRef.current) {
        throw new Error(AUTO_PRODUCTION_CANCELLED);
      }
      const controller = getController();
      if (controller) return controller;
      await sleep(150);
    }
    throw new Error(t('studio:workspace.controllerTimeout', { label }));
  };

  const assertAutoProductionNotCancelled = () => {
    if (autoProductionCancelRef.current) {
      throw new Error(AUTO_PRODUCTION_CANCELLED);
    }
  };

  const cancelAutoProduction = () => {
    autoProductionCancelRef.current = true;
    activeBudget.current?.stop();
    setAutoProductionProgress(null);
  };

  // Hiding the assistant is not cancellation. Confirmed navigation is: the old
  // session must not dispatch the next tool or write into a reopened episode.
  const stopForNavigation = () => {
    if (isAgentGenerating) {
      agentSession?.abort();
      setAgentSession(null);
      setAgentOpen(false);
      setIsAgentGenerating(false);
    }
    setIsStageGenerating(false);
    cancelAutoProduction();
  };

  useEffect(() => () => {
    autoProductionCancelRef.current = true;
    activeBudget.current?.stop();
  }, [episodeId]);

  const handleStartAutoProduction = async (plan: AutoProductionPlan, approval: ProductionApproval) => {
    if (!currentEpisode || isAutoProductionRunning || activeBudget.current) return;
    try {
      if (getTasks(currentEpisode.id).some(needsAttention)) {
        setShowTasks(true);
        showAlert(t('studio:tasks.unresolved'), { type: 'warning' });
        return;
      }
      if (plan.episodeId !== currentEpisode.id) throw new Error(t('studio:tasks.changed'));
      plan = recalculateAutoProductionPlan(currentEpisode, plan);
      activeBudget.current = authorizeProduction(plan, approval);
    } catch (error) {
      showAlert(formatErrorMessage(error), { type: 'error' });
      return;
    }

    const shots = plan.shots.filter(shot => shot.imageCountRemaining || shot.videoCountRemaining);
    const includeAssets = plan.scope === 'episode';
    const totalSteps = (includeAssets ? 3 : 0) + shots.length;
    let completedSteps = 0;
    const shotPlanMap = new Map(shots.map((shotPlan) => [shotPlan.shotId, shotPlan]));

    autoProductionCancelRef.current = false;
    setIsAutoProductionRunning(true);
    setAutoProductionProgress({
      current: 0,
      total: totalSteps,
      title: t('studio:autoProduction.startTitle'),
      detail: t(includeAssets ? 'studio:autoProduction.startDetail' : 'studio:budget.shotsHint'),
    });

    try {
      handleUpdateProject((prev) => ({
        ...prev,
        shots: prev.shots.map((shot) => {
          const shotPlan = shotPlanMap.get(shot.id);
          if (!shotPlan || shot.interval?.videoUrl || !shotPlan.isEditable) {
            return shot;
          }

          return {
            ...shot,
            videoModel: shotPlan.modelId as any,
            videoInputMode: shotPlan.mode,
          };
        }),
      }));

      if (includeAssets) {
        handleUpdateProject({ stage: 'assets' });
        const controller = await waitForController(
          () => assetsControllerRef.current,
          t('studio:autoProduction.assetsStage')
        );
        const batches = [
          ['generatingCharacters', plan.summary.remainingCharacterImageCount, controller.generateMissingCharacters],
          ['generatingScenes', plan.summary.remainingSceneImageCount, controller.generateMissingScenes],
          ['generatingProps', plan.summary.remainingPropImageCount, controller.generateMissingProps],
        ] as const;
        for (const [label, count, generate] of batches) {
          assertAutoProductionNotCancelled();
          if (count > 0) {
            setAutoProductionProgress({
              current: completedSteps, total: totalSteps, title: t(`studio:autoProduction.${label}`),
              detail: t('studio:autoProduction.remainingImages', { count }),
            });
            const result = await generate({ shouldCancel: () => autoProductionCancelRef.current });
            assertAutoProductionNotCancelled();
            if (result.successCount !== result.total) throw new Error(t('studio:tasks.unresolved'));
          }
          completedSteps += 1;
        }
      }

      handleUpdateProject({ stage: 'director' });
      const directorController = await waitForController(
        () => directorControllerRef.current,
        t('studio:autoProduction.directorStage')
      );
      assertAutoProductionNotCancelled();

      for (let index = 0; index < shots.length; index += 1) {
        assertAutoProductionNotCancelled();
        const shotPlan = shots[index];
        const modeLabel =
          shotPlan.mode === 'storyboard-grid'
            ? t('studio:autoProduction.modeNineGrid')
            : resolveVideoModelRouting(shotPlan.modelId).supportsEndFrame
              ? t('studio:autoProduction.modeFirstLast')
              : t('studio:autoProduction.modeFirstFrame');
        setAutoProductionProgress({
          current: completedSteps,
          total: totalSteps,
          title: t('studio:autoProduction.processingShot', { label: shotPlan.shotLabel }),
          detail: t('studio:autoProduction.processingShotDetail', { mode: modeLabel, index: index + 1, total: shots.length }),
        });

        const success = await directorController.runAutoShotPlan(shotPlan, {
          aspectRatio: plan.aspectRatio,
          shouldCancel: () => autoProductionCancelRef.current,
        });
        assertAutoProductionNotCancelled();
        if (!success) {
          throw new Error(t('studio:autoProduction.failedShot', { label: shotPlan.shotLabel }));
        }

        completedSteps += 1;
      }

      setAutoProductionProgress({
        current: totalSteps,
        total: totalSteps,
        title: t('studio:autoProduction.completedTitle'),
        detail: t('studio:autoProduction.completedProgressDetail', {
          images: plan.summary.remainingImageCount,
          videos: plan.summary.remainingVideoCount,
        }),
      });

      showAlert(
        `${t('studio:autoProduction.completed')}\n\n${t('studio:autoProduction.completedDetail', {
          images: plan.summary.remainingImageCount,
          videos: plan.summary.remainingVideoCount,
        })}`,
        { type: 'success' }
      );
    } catch (error: any) {
      if (error?.message === AUTO_PRODUCTION_CANCELLED) {
        return;
      }
      console.error('Auto production failed:', error);
      showAlert(
        error?.message || t('studio:autoProduction.failed'),
        { type: 'error' }
      );
    } finally {
      activeBudget.current?.close();
      activeBudget.current = null;
      setIsAutoProductionRunning(false);
      setAutoProductionProgress(null);
    }
  };

  const setStage = (stage: WorkspaceEpisode['stage']) => {
    if (isGenerating) {
      showAlert(t('studio:navigationLock.leavePage'), {
        title: t('studio:navigationLock.title'), type: 'warning', showCancel: true, confirmText: t('studio:navigationLock.leavePageConfirm'), cancelText: t('studio:navigationLock.leavePageCancel'),
        onConfirm: () => {
          stopForNavigation();
          updateEpisode(prev => ({ ...clearInFlightGenerationStates(prev, { preserveScriptCheckpoint: true }), stage }));
        }
      });
      return;
    }
    // Browsing existing work is independent of optional Brief advice. When
    // there are no pending edits, update only the indexed stage field. A full
    // episode save here would normalize and clone all image/video data.
    if (!currentEpisode) return;
    if (lastPersistedEpisodeRef.current !== currentEpisode) {
      handleUpdateProject({ stage });
      return;
    }

    if (currentEpisode.stage === stage) return;
    const lastModified = Date.now();
    const nextEpisode = { ...currentEpisode, stage, lastModified };
    lastPersistedEpisodeRef.current = nextEpisode;
    updateEpisode(() => nextEpisode);
    setSaveStatus('saving');
    void saveEpisodeStage(nextEpisode.id, stage, lastModified).then(() => {
      if (lastPersistedEpisodeRef.current === nextEpisode && !saveNow.current) setSaveStatus('saved');
    }).catch((error) => {
      console.error('Stage-only save failed; falling back to a full episode save.', error);
      // Keep the navigation responsive, but make sure a transient storage
      // failure does not leave the stage change only in memory.
      if (lastPersistedEpisodeRef.current === nextEpisode) {
        lastPersistedEpisodeRef.current = null;
        setRetryRevision(value => value + 1);
      }
    });
  };

  const handleRequestBriefSetup = useCallback((snapshot?: { brief: ContentBrief; rawScript: string }) => {
    setContentBriefSetupSnapshot(snapshot || null);
    setContentBriefEditorOpen(true);
  }, []);

  const handleContentBriefEditorOpenChange = useCallback((open: boolean) => {
    setContentBriefEditorOpen(open);
    if (!open) setContentBriefSetupSnapshot(null);
  }, []);

  const handleSaveContentBrief = useCallback(async (nextBrief: ContentBrief) => {
    if (!currentEpisode || !project) {
      showAlert('当前项目或单集尚未加载，Brief 未保存。', { type: 'error' });
      return;
    }

    const previousBrief = currentEpisode.contentBrief || currentEpisode.scriptData?.contentBrief || {};
    const decisions = getContentBriefDecisionPayload(nextBrief);
    const changed = JSON.stringify(getContentBriefDecisionPayload(previousBrief)) !== JSON.stringify(decisions);
    const savedBrief: ContentBrief = {
      ...decisions,
      version: changed ? (previousBrief.version || 0) + 1 : (previousBrief.version || 1),
      updatedAt: Date.now(),
    };
    // Brief supplements future prompts. Saving it must not redirect the page,
    // overwrite production settings, or discard existing results/checkpoints.
    const updateEpisodeBrief = (previous: WorkspaceEpisode): WorkspaceEpisode => ({
      ...previous,
      contentBrief: savedBrief,
      scriptData: previous.scriptData
        ? { ...previous.scriptData, contentBrief: savedBrief }
        : previous.scriptData,
    });
    const projectUpdates = { contentBrief: savedBrief };
    const nextEpisode = updateEpisodeBrief(currentEpisode);
    try {
      const persisted = await persistEpisodeAndProject(project.id, projectUpdates, nextEpisode);
      updateEpisode(previous => previous.id === persisted.episode.id ? updateEpisodeBrief(previous) : previous);
      updateSeriesProjectState(persisted.project);
    } catch (error) {
      showAlert(`Brief 保存失败：${formatErrorMessage(error)}`, { type: 'error' });
      return;
    }
    handleContentBriefEditorOpenChange(false);
    showAlert('Brief 已保存，将作为后续生成的可选提示词补充。', { type: 'success' });
  }, [currentEpisode, formatErrorMessage, handleContentBriefEditorOpenChange, persistEpisodeAndProject, project, showAlert, updateEpisode, updateSeriesProjectState]);

  const saveAndNavigate = useCallback(async (destination: string, discardInFlightState = false) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      // A slow IndexedDB write must not drop edits made while the user is still here.
      let latest = latestEpisodeRef.current;
      while (latest && latest.id === episodeId) {
        if (discardInFlightState || latest !== lastPersistedEpisodeRef.current) {
          setSaveStatus('saving');
          await persistEpisodeWithStorageGuard(discardInFlightState
            ? clearInFlightGenerationStates(latest, { preserveScriptCheckpoint: true })
            : latest);
        }
        if (latest === latestEpisodeRef.current) {
          navigate(destination);
          return;
        }
        latest = latestEpisodeRef.current;
      }
    } catch (error) {
      if (latestEpisodeRef.current?.id !== episodeId) return;
      setSaveStatus('failed');
      if (error instanceof EpisodeSaveConflictError) {
        setSaveConflict(true);
        return;
      }
      if (!isQuotaExceededStorageError(error)) {
        showAlert(
          t('studio:error.withMessage', {
            prefix: t('studio:error.saveEpisodeFailedPrefix'),
            message: formatErrorMessage(error),
          }),
          { type: 'error' }
        );
      }
    } finally {
      leaving.current = false;
    }
  }, [episodeId, formatErrorMessage, navigate, persistEpisodeWithStorageGuard, showAlert, t]);

  const handleExit = useCallback((destination?: string, switching = false) => {
    if (!currentEpisode) return;
    const path = destination || `/project/${currentEpisode.projectId}`;
    if (!isGenerating) return saveAndNavigate(path);

    showAlert(t(switching ? 'studio:navigationLock.switchEpisode' : 'studio:navigationLock.exitWorkspace'), {
      title: t('studio:navigationLock.title'),
      type: 'warning',
      showCancel: true,
      confirmText: t(switching ? 'studio:navigationLock.switchEpisodeConfirm' : 'studio:navigationLock.exitWorkspaceConfirm'),
      cancelText: t('studio:navigationLock.cancel'),
      onConfirm: () => {
        stopForNavigation();
        return saveAndNavigate(path, true);
      },
    });
  }, [currentEpisode, isGenerating, isAgentGenerating, agentSession, saveAndNavigate, showAlert, t]);

  const handleSelectEpisode = useCallback((targetEpisodeId: string) => {
    if (!currentEpisode || currentEpisode.id === targetEpisodeId) return;
    void handleExit(`/project/${currentEpisode.projectId}/episode/${targetEpisodeId}`, true);
  }, [currentEpisode, handleExit]);

  const workspaceEpisode = useMemo<WorkspaceEpisode | null>(() => {
    if (!currentEpisode) return null;
    return {
      ...currentEpisode,
      aspectRatio:
        project?.aspectRatio ||
        currentEpisode.aspectRatio ||
        resolveProjectAspectRatio(currentEpisode),
    };
  }, [currentEpisode, project?.aspectRatio]);

  const stageProgress = useMemo(() => {
    if (!workspaceEpisode) return undefined;
    const scriptData = workspaceEpisode.scriptData;
    const characters = scriptData?.characters || [];
    const scenes = scriptData?.scenes || [];
    const props = scriptData?.props || [];
    const assetTotal = characters.length + scenes.length + props.length;
    const assetDone =
      characters.filter((item) => Boolean(item.referenceImage)).length +
      scenes.filter((item) => Boolean(item.referenceImage)).length +
      props.filter((item) => Boolean(item.referenceImage)).length;
    const shotTotal = workspaceEpisode.shots.length;
    const shotDone = workspaceEpisode.shots.filter((shot) => Boolean(shot.interval?.videoUrl)).length;
    return {
      scriptDone: Boolean(scriptData) && shotTotal > 0,
      assets: { done: assetDone, total: assetTotal },
      director: { done: shotDone, total: shotTotal },
      exportDone: Boolean(workspaceEpisode.deliveryReceipt) && isCurrentDelivery(workspaceEpisode),
    };
  }, [workspaceEpisode]);

  if (!workspaceEpisode || workspaceEpisode.id !== episodeId) {
    return <div className="h-screen flex items-center justify-center text-[var(--text-muted)]">{t('studio:status.loading')}</div>;
  }

  const renderStage = () => {
    switch (workspaceEpisode.stage) {
      case 'script':
        return (
          <StoryPlanning
            project={workspaceEpisode}
            saveState={isStoryDraftPending ? 'unsaved' : saveStatus}
            onSave={() => saveNow.current?.()}
            onOpenAccount={(path) => void handleExit(path)}
            seriesProject={project}
            updateProject={handleUpdateProject}
            updateSeriesProject={updateSeriesProject}
            onRequestBriefSetup={handleRequestBriefSetup}
            onShowModelConfig={() => setShowModelConfig(true)}
            onGeneratingChange={setIsStageGenerating}
            onDraftPendingChange={setIsStoryDraftPending}
            onStartAutoProduction={handleStartAutoProduction}
            isAutoProductionRunning={isAutoProductionRunning}
            isExternalGenerating={isAgentGenerating}
          />
        );
      case 'assets':
        return (
          <VisualDevelopment
            project={workspaceEpisode}
            onOpenAccount={(path) => void handleExit(path)}
            onOpenScript={() => setStage('script')}
            onOpenLibrary={() => void handleExit(`/project/${workspaceEpisode.projectId}/characters?tab=character`)}
            seriesProject={project}
            updateProject={handleUpdateProject}
            onRequestBriefSetup={handleRequestBriefSetup}
            onGeneratingChange={setIsStageGenerating}
            onRegisterController={handleRegisterAssetsController}
          />
        );
      case 'director':
        return (
          <ShotExecution
            project={workspaceEpisode}
            onOpenScript={() => setStage('script')}
            onOpenPrompts={(shotId) => {
              setPromptShotId(shotId);
              setStage('prompts');
            }}
            seriesProject={project}
            updateProject={handleUpdateProject}
            onRequestBriefSetup={handleRequestBriefSetup}
            onGeneratingChange={setIsStageGenerating}
            onRegisterController={handleRegisterDirectorController}
          />
        );
      case 'export':
        return <DeliveryCenter project={workspaceEpisode} updateProject={handleUpdateProject} />;
      case 'prompts':
        return (
          <StagePrompts
            project={workspaceEpisode}
            updateProject={handleUpdateProject}
            selectedShotId={promptShotId}
            onOpenShot={(shotId) => {
              const index = workspaceEpisode.shots.findIndex(shot => shot.id === shotId);
              if (index < 0) {
                showAlert(t('studio:workspace.missingShot'), { type: 'warning' });
                return;
              }
              const previous = readShotPosition(workspaceEpisode.id);
              saveShotPosition(workspaceEpisode.id, previous?.shotId === shotId ? previous : { shotId, index });
              setStage('director');
            }}
          />
        );
      default:
        return <div className="text-[var(--text-primary)]">{t('studio:status.unknownStage')}</div>;
    }
  };

  const displayEpisodeTitle =
    project &&
    workspaceEpisode.episodeNumber === 1 &&
    workspaceEpisode.title?.trim() === project.title?.trim()
      ? t('studio:workspace.episodeLabel', { count: workspaceEpisode.episodeNumber })
      : workspaceEpisode.title;
  const episodeLabel = project ? `${project.title} / ${displayEpisodeTitle}` : displayEpisodeTitle;
  const workspaceAmbientBackground =
    theme === 'dark'
      ? 'radial-gradient(circle at top right, rgba(190, 145, 86, 0.14), transparent 28%), radial-gradient(circle at 20% 18%, rgba(255, 255, 255, 0.04), transparent 22%)'
      : 'radial-gradient(circle at top right, rgba(195, 150, 94, 0.12), transparent 28%), radial-gradient(circle at 20% 18%, rgba(73, 55, 33, 0.04), transparent 22%)';

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-[var(--bg-secondary)] font-sans text-[var(--text-secondary)] selection:bg-[var(--accent-bg)]"
      style={{ backgroundImage: workspaceAmbientBackground }}
    >
      <WorkflowNav
        currentStage={workspaceEpisode.stage}
        setStage={(stage) => {
          if (stage === 'prompts') setPromptShotId(workspaceEpisode.stage === 'director' ? readShotPosition(workspaceEpisode.id)?.shotId : undefined);
          setStage(stage);
        }}
        onExit={() => void handleExit()}
        onOpenAccount={() => void handleExit('/account')}
        onOpenTasks={() => setShowTasks(true)}
        tasks={tasks}
        saveState={isStoryDraftPending ? 'unsaved' : saveStatus}
        onSave={() => saveNow.current?.()}
        projectName={episodeLabel}
        onShowOnboarding={() => { resetOnboarding(); setShowOnboarding(true); }}
        onShowModelConfig={() => setShowModelConfig(true)}
        isNavigationLocked={isGenerating}
        episodeInfo={project ? { projectId: project.id, projectTitle: project.title, seriesId: workspaceEpisode.seriesId, episodeId: workspaceEpisode.id, episodeTitle: displayEpisodeTitle } : undefined}
        onGoToProject={project ? () => void handleExit() : undefined}
        onSelectEpisode={project ? handleSelectEpisode : undefined}
        stageProgress={stageProgress}
      />
      <main className="relative flex flex-col ml-16 min-[1400px]:ml-60 min-w-0 h-dvh flex-1 overflow-hidden bg-[var(--bg-base)]/18">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[var(--bg-base)]/28 via-transparent to-[var(--accent)]/5" />
        <div aria-hidden className="pointer-events-none absolute left-[7%] top-16 h-64 w-64 rounded-full bg-[var(--accent)]/8 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute right-10 top-10 h-80 w-80 rounded-full border border-[var(--border-subtle)] opacity-25" />
        {project && workspaceEpisode && (() => {
          const { outdatedRefs: outdatedCharacters } = checkCharacterSync(workspaceEpisode, project);
          const { outdatedRefs: outdatedScenes } = checkSceneSync(workspaceEpisode, project);
          const { outdatedRefs: outdatedProps } = checkPropSync(workspaceEpisode, project);

          return (
            <>
              <AssetSyncBanner
                title="Characters"
                outdatedRefs={outdatedCharacters.map(ref => ({ assetId: ref.characterId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.characterLibrary.find(ch => ch.id === assetId)?.name || assetId}
                onSyncAll={syncAllCharactersToEpisode}
              />
              <AssetSyncBanner
                title="Scenes"
                outdatedRefs={outdatedScenes.map(ref => ({ assetId: ref.sceneId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.sceneLibrary.find(sc => sc.id === assetId)?.location || assetId}
                onSyncAll={syncAllScenesToEpisode}
              />
              <AssetSyncBanner
                title="Props"
                outdatedRefs={outdatedProps.map(ref => ({ assetId: ref.propId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.propLibrary.find(pr => pr.id === assetId)?.name || assetId}
                onSyncAll={syncAllPropsToEpisode}
              />
            </>
          );
        })()}
        {saveStatus === 'failed' && (
          <div role="alert" className="relative flex flex-wrap items-center gap-x-4 px-4 py-1 bg-[var(--error-bg)] text-[var(--error-text)] text-sm">
            <strong>{t(saveConflict ? 'studio:status.saveConflict' : 'studio:status.savingHint')}</strong>
            {!saveConflict && <button type="button" className="min-h-9 underline" onClick={() => saveNow.current?.()}>{t('studio:status.saveNow')}</button>}
            <button type="button" className="min-h-9 underline" onClick={async () => {
              try {
                await navigator.clipboard.writeText(workspaceEpisode.rawScript);
                showAlert(t('studio:status.copied'), { type: 'success' });
              } catch (error) {
                showAlert(formatErrorMessage(error), { type: 'error' });
              }
            }}>{t('studio:status.copy')}</button>
          </div>
        )}
        <div inert={!!autoProductionProgress} className="relative flex-1 min-h-0">
          <Suspense fallback={<LoadingScreen />}>{renderStage()}</Suspense>
        </div>
        <ContentBriefEditor
          open={contentBriefEditorOpen}
          brief={contentBriefSetupSnapshot?.brief || workspaceEpisode.contentBrief || workspaceEpisode.scriptData?.contentBrief || project?.contentBrief}
          onOpenChange={handleContentBriefEditorOpenChange}
          onSave={handleSaveContentBrief}
        />
        {autoProductionProgress && (
          <div className="relative order-first flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--accent-border)] bg-[var(--bg-elevated)] px-4 py-2">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--accent-text)]">
              <Sparkles className="h-3.5 w-3.5" />
              {t('studio:autoProduction.running')}
            </div>
            <div className="flex items-start gap-3">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {autoProductionProgress.title}
                </div>
                {autoProductionProgress.detail && (
                  <div className="mt-1 text-xs leading-5 text-[var(--text-tertiary)]">
                    {autoProductionProgress.detail}
                  </div>
                )}
              </div>
            </div>
            <div className="min-w-20 grow h-1.5 overflow-hidden rounded-full bg-[var(--bg-hover)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{
                  width: `${Math.max(
                    6,
                    (autoProductionProgress.current / Math.max(autoProductionProgress.total, 1)) * 100
                  )}%`,
                }}
              />
            </div>
            <div className="mt-2 text-[11px] font-mono text-[var(--text-muted)]">
              {autoProductionProgress.current} / {autoProductionProgress.total}
            </div>
            <button type="button" className="min-h-9 text-xs underline text-[var(--text-secondary)]" onClick={cancelAutoProduction}>
              {t('studio:tasks.stop')}
            </button>
          </div>
        )}
        {agentPlan && <AutoProductionModal isOpen plan={agentPlan} onClose={() => setAgentPlan(null)}
          onShotChange={(shotId, changes) => setAgentPlan(plan =>
            plan && applyManualAutoProductionShotOverride(workspaceEpisode, plan, shotId, changes))}
          onConfirm={(plan, approval) => { setAgentPlan(null); void handleStartAutoProduction(plan, approval); }} />}
        {showTasks && <Suspense fallback={<LoadingScreen />}>
          <ProductionTray
            tasks={tasks}
            episode={workspaceEpisode}
            onUpdate={handleUpdateProject}
            onClose={() => setShowTasks(false)}
            onOpenShot={(id, tab) => {
              const index = workspaceEpisode.shots.findIndex(shot => shot.id === id);
              setShowTasks(false);
              if (index < 0) {
                showAlert(t('studio:workspace.missingShot'), { type: 'warning' });
                return;
              }
              if (workspaceEpisode.stage === 'director' && directorControllerRef.current) {
                directorControllerRef.current.openShot(id, tab);
                return;
              }
              saveShotPosition(workspaceEpisode.id, { shotId: id, index, tab });
              setStage('director');
            }}
          />
        </Suspense>}
        <DramaAgentLauncher
          ref={agentLauncherRef}
          open={agentOpen}
          onOpen={() => {
            setAgentSession(current => current ?? new AbortController());
            setAgentOpen(true);
          }}
        />
        {agentSession && <Suspense fallback={<div className="fixed inset-0 z-[70]"><LoadingScreen /></div>}><DramaAgent
          launcherRef={agentLauncherRef}
          signal={agentSession.signal}
          open={agentOpen}
          setOpen={setAgentOpen}
          contextShotId={agentOpen ? readShotPosition(workspaceEpisode.id)?.shotId : undefined}
          project={project}
          episode={workspaceEpisode}
          updateEpisode={handleUpdateProject}
          persistEpisodeAndProject={persistEpisodeAndProject}
          updateSeriesProjectState={updateSeriesProjectState}
          onGeneratingChange={setIsAgentGenerating}
          isStageGenerating={isStageGenerating || isStoryDraftPending || isAutoProductionRunning}
          onStartAutoProduction={plan => { setAgentOpen(false); setAgentPlan(plan); }}
          onShowModelConfig={() => setShowModelConfig(true)}
          onRequestStageChange={setStage}
        /></Suspense>}
      </main>
      {showOnboarding && <Onboarding onComplete={() => setShowOnboarding(false)}
        onQuickStart={(option) => void handleExit(`${APP_ENTRY_PATH}?start=${option}`)}
        currentApiKey={localStorage.getItem('antsk_api_key') || ''} onSaveApiKey={setGlobalApiKey} />}
      {showModelConfig && <Suspense fallback={<LoadingScreen />}><ModelConfigModal isOpen onClose={() => setShowModelConfig(false)} /></Suspense>}
    </div>
  );
}

function StudioRoutes() {
  const { t } = useTranslation('studio');
  const navigate = useNavigate();
  const location = useLocation();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showCreatorAgreement, setShowCreatorAgreement] = useState(false);
  const [showModelConfig, setShowModelConfig] = useState(false);
  const [apiKey, setApiKeyState] = useState('');
  const isWorkspaceRoute = isWorkspacePath(location.pathname);
  const directStart = location.pathname === APP_ENTRY_PATH &&
    ['script', 'example', 'create'].includes(new URLSearchParams(location.search).get('start') || '');

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const gatewayKey = searchParams.get('key')?.trim();
    const resolvedKey = gatewayKey || localStorage.getItem('antsk_api_key');

    if (resolvedKey) {
      setApiKeyState(resolvedKey);
      setGlobalApiKey(resolvedKey);
    }

    if (searchParams.has('key')) {
      searchParams.delete('key');
      navigate({
        pathname: location.pathname,
        search: searchParams.toString() ? `?${searchParams.toString()}` : '',
        hash: location.hash,
      }, { replace: true });
    }
  }, [location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (!isWorkspaceRoute) {
      setShowCreatorAgreement(false);
      setShowOnboarding(false);
      setShowModelConfig(false);
      return;
    }

    const hasAcceptedAgreement = hasAcceptedCreatorServiceAgreement();
    if (!hasAcceptedAgreement) {
      setShowCreatorAgreement(true);
      return;
    }
    if (directStart) {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
      setShowOnboarding(false);
    } else if (shouldShowOnboarding()) setShowOnboarding(true);
  }, [isWorkspaceRoute, directStart]);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      if (!isWorkspaceRoute) return;
      if (event.error?.message?.includes('API Key missing') || event.error?.message?.includes('AntSK API Key')) {
        setShowModelConfig(true); event.preventDefault();
      }
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      if (!isWorkspaceRoute) return;
      if (event.reason?.message?.includes('API Key missing') || event.reason?.message?.includes('AntSK API Key')) {
        setShowModelConfig(true); event.preventDefault();
      }
    };
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => { window.removeEventListener('error', handleError); window.removeEventListener('unhandledrejection', handleRejection); };
  }, [isWorkspaceRoute]);

  useEffect(() => {
    if (location.pathname !== '/') applyDocumentSeo(buildWorkspaceSeo(t));
  }, [location.pathname, t]);

  const handleSaveApiKey = (key: string) => {
    if (key) { setApiKeyState(key); setGlobalApiKey(key); localStorage.setItem('antsk_api_key', key); }
    else { setApiKeyState(''); setGlobalApiKey(''); localStorage.removeItem('antsk_api_key'); }
  };

  const handleConfirmCreatorAgreement = () => {
    markCreatorServiceAgreementAccepted();
    setShowCreatorAgreement(false);
    if (directStart) localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    else if (shouldShowOnboarding()) setShowOnboarding(true);
  };

  return (
    <>
      <Suspense fallback={<LoadingScreen />}><Routes>
        <Route path="/" element={<MarketingLanding />} />
        <Route path={APP_ENTRY_PATH} element={
          <ProjectHub
            canStart={!showCreatorAgreement && !showOnboarding && hasAcceptedCreatorServiceAgreement()}
            announcement={
              <SystemAnnouncementBanner
                announcementId={t('announcement.id')}
                eyebrow={t('announcement.eyebrow')}
                title={t('announcement.title')}
                message={t('announcement.message')}
                actionLabel={t('announcement.actionLabel')}
                actionUrl={t('announcement.actionUrl')}
              />
            }
            onOpenProject={(proj) => {
              if (proj.projectId) navigate(`/project/${proj.projectId}`);
              else navigate(`/project/${proj.id}/episode/${proj.id}`);
            }}
            onShowOnboarding={() => { resetOnboarding(); setShowOnboarding(true); }}
            onShowModelConfig={() => setShowModelConfig(true)}
          />
        } />
        <Route path="/project/:projectId" element={
          <ProjectProvider>
            <ProjectOverview />
          </ProjectProvider>
        } />
        <Route path="/project/:projectId/characters" element={
          <ProjectProvider>
            <CharacterLibraryPage />
          </ProjectProvider>
        } />
        <Route path="/project/:projectId/worldview" element={
          <ProjectProvider>
            <WorldviewEditor />
          </ProjectProvider>
        } />
        <Route path="/project/:projectId/episode/:episodeId" element={
          <ProjectProvider loadEpisodes={false}>
            <EpisodeWorkspace />
          </ProjectProvider>
        } />
        <Route path="/account" element={<NewApiConsole />} />
      </Routes></Suspense>
      <CreatorServiceAgreementModal
        open={isWorkspaceRoute && showCreatorAgreement}
        onConfirm={handleConfirmCreatorAgreement}
      />
      {isWorkspaceRoute && showOnboarding && !showCreatorAgreement && (
        <Onboarding
          onComplete={() => setShowOnboarding(false)}
          onQuickStart={(option) => navigate(`${APP_ENTRY_PATH}?start=${option}`)}
          currentApiKey={apiKey}
          onSaveApiKey={handleSaveApiKey}
        />
      )}
      {isWorkspaceRoute && showModelConfig && <Suspense fallback={<LoadingScreen />}><ModelConfigModal isOpen onClose={() => setShowModelConfig(false)} /></Suspense>}
    </>
  );
}

const MOBILE_BLOCK_BREAKPOINT = 768;
const NARROW_HINT_BREAKPOINT = 1024;

function NarrowScreenHint({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation('studio');

  return (
    <div
      role="status"
      className="fixed bottom-3 right-3 z-[80] flex max-w-[calc(100vw-5rem)] items-center gap-2 rounded-full border border-[var(--border-primary)] bg-[var(--bg-surface)]/95 px-3 py-1.5 text-[11px] text-[var(--text-secondary)] shadow-sm backdrop-blur"
    >
      <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
      <span className="truncate">{t('mobileWarning.narrowHint')}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('common:actions.close')}
        className="ml-1 shrink-0 rounded-full p-1 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function StudioRoot() {
  const location = useLocation();
  const [isMobile, setIsMobile] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [isNarrowHintDismissed, setIsNarrowHintDismissed] = useState(false);
  const [isMobileBypass, setIsMobileBypass] = useState(() => {
    try {
      return sessionStorage.getItem('bigbanana_mobile_bypass') === '1';
    } catch {
      return false;
    }
  });
  const shouldShowMobileWarning = isMobile && isWorkspacePath(location.pathname) && !isMobileBypass;
  const shouldShowNarrowHint =
    (isNarrow || (isMobile && isMobileBypass)) && !isNarrowHintDismissed && location.pathname === APP_ENTRY_PATH;

  useEffect(() => {
    const check = () => {
      const isPhoneUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const width = window.innerWidth;
      setIsMobile(isPhoneUa || width < MOBILE_BLOCK_BREAKPOINT);
      const narrow = width >= MOBILE_BLOCK_BREAKPOINT && width < NARROW_HINT_BREAKPOINT;
      setIsNarrow(narrow);
      if (!narrow) setIsNarrowHintDismissed(false);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const handleContinueOnMobile = () => {
    try {
      sessionStorage.setItem('bigbanana_mobile_bypass', '1');
    } catch {
      // ignore storage failures
    }
    setIsMobileBypass(true);
  };

  if (shouldShowMobileWarning) return <MobileWarning onContinue={handleContinueOnMobile} />;
  return (
    <>
      {shouldShowNarrowHint && <NarrowScreenHint onDismiss={() => setIsNarrowHintDismissed(true)} />}
      <StudioRoutes />
    </>
  );
}

export default StudioRoot;
