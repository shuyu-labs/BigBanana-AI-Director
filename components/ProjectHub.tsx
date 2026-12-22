import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Loader2, Folder, AlertTriangle, X, HelpCircle, Cpu, Archive, Search, Users, MapPin, Package, Database, Settings, Sun, Moon, User, ArrowLeft, Download, Film, ArchiveRestore } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SeriesProject, AssetLibraryItem, Character, Scene, Prop, WorkspaceEpisode } from '../core/types';
import { getAllSeriesProjects, saveSeriesProject, deleteSeriesProject, getAllAssetLibraryItems, deleteAssetFromLibrary, exportIndexedDBData, loadSeriesProject, getSeriesByProject, getEpisodesByProject } from '../services/workspaceRepository';
import { useAlert } from './GlobalAlert';
import { useTheme } from '../contexts/ThemeContext';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import LanguageSwitcher from './LanguageSwitcher';
import { Button } from './ui';
import { readQuickStart } from './Onboarding/constants';
import ProjectStartDialog from './Onboarding/ProjectStartDialog';
import ProjectResume from './Onboarding/ProjectResume';
import CommercialLicensingModal from './CommercialLicensingModal';
import qrCodeImg from '../images/qrcode.jpg';
import wxQrImg from '../images/wx.jpg';
import {
  useBackupTransfer,
  type BackupTransferMessages,
  globalBackupFileName,
} from '../hooks/useBackupTransfer';
import { usePwaInstallPrompt } from '../hooks/usePwaInstallPrompt';
import { BUSINESS_CONTACT_EMAIL, CREATIVE_HOME_URL, DIRECTOR_HUB_URL } from '../constants/links';
import { applyLibraryItemToSeriesProject } from '../services/assetLibraryService';
import {
  formatStorageBytes,
  getStoragePressureSnapshot,
  requestPersistentStorage,
  type PersistentStorageRequestResult,
  type StoragePressureSnapshot,
} from '../services/storagePressureService';

interface Props {
  onOpenProject: (project: WorkspaceEpisode) => void;
  onShowOnboarding?: () => void;
  onShowModelConfig?: () => void;
  canStart?: boolean;
  announcement?: React.ReactNode;
}

interface DeletePreview {
  id: string;
  projectName: string;
  seriesCount: number;
  episodeCount: number;
  assetCount: number;
}

const ProjectHub: React.FC<Props> = ({ onShowOnboarding, onShowModelConfig, canStart = false, announcement }) => {
  const { t, i18n } = useTranslation(['projectHub', 'common']);
  const { showAlert } = useAlert();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const start = canStart ? readQuickStart(location.search) : null;
  const [projects, setProjects] = useState<SeriesProject[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletePreview, setDeletePreview] = useState<DeletePreview | null>(null);
  const [isDeletePreviewLoading, setIsDeletePreviewLoading] = useState(false);
  const [showGroupQr, setShowGroupQr] = useState(false);
  const [showCommercialLicensingModal, setShowCommercialLicensingModal] = useState(false);
  const [libraryItems, setLibraryItems] = useState<AssetLibraryItem[]>([]);
  const [isLibraryLoading, setIsLibraryLoading] = useState(true);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'character' | 'scene' | 'prop'>('all');
  const [libraryProjectFilter, setLibraryProjectFilter] = useState('all');
  const [assetToUse, setAssetToUse] = useState<AssetLibraryItem | null>(null);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [projectQuery, setProjectQuery] = useState('');
  const [storageSnapshot, setStorageSnapshot] = useState<StoragePressureSnapshot | null>(null);
  const [isStorageStatusLoading, setIsStorageStatusLoading] = useState(false);
  const [isRequestingPersistentStorage, setIsRequestingPersistentStorage] = useState(false);
  const activeModalRef = useRef<HTMLDivElement | null>(null);
  const {
    isInstalled: isPwaInstalled,
    canInstall: canInstallPwa,
    isSecureContext: isPwaSecureContext,
    promptToInstall,
  } = usePwaInstallPrompt();

  const formatStorageSize = useCallback(
    (value: number | null | undefined) =>
      value === null || value === undefined || !Number.isFinite(value) || value < 0
        ? t('projectHub:settingsModal.storage.unknownSize')
        : formatStorageBytes(value),
    [t]
  );

  const resolveAlertErrorMessage = useCallback(
    (error: unknown) => (error instanceof Error ? error.message : t('projectHub:defaults.unknownError')),
    [t]
  );

  const settingsBackupTransferMessages: BackupTransferMessages = {
    invalidFileType: t('projectHub:settingsModal.backup.invalidFileType'),
    exportSuccess: t('projectHub:settingsModal.backup.exportSuccess'),
    exportError: (error) =>
      t('projectHub:settingsModal.backup.exportError', { message: resolveAlertErrorMessage(error) }),
    importConfirm: (projectCount, assetCount) =>
      [
        t('projectHub:settingsModal.backup.importConfirmIntro', { projectCount, assetCount }),
        '',
        t('projectHub:settingsModal.backup.importConfirmModeTitle'),
        t('projectHub:settingsModal.backup.importConfirmKeep'),
        t('projectHub:settingsModal.backup.importConfirmOverwrite'),
        '',
        t('projectHub:settingsModal.backup.importConfirmFooter'),
      ].join('\n'),
    importConfirmTitle: t('projectHub:settingsModal.backup.importConfirmTitle'),
    importConfirmConfirmText: t('projectHub:settingsModal.backup.importConfirmConfirmText'),
    importConfirmCancelText: t('projectHub:settingsModal.backup.importConfirmCancelText'),
    importSuccess: (result) =>
      t('projectHub:settingsModal.backup.importSuccess', {
        projects: result.projects,
        assets: result.assets,
      }),
    importError: (error) =>
      t('projectHub:settingsModal.backup.importError', { message: resolveAlertErrorMessage(error) }),
  };

  const buildPersistentStorageAlertMessage = useCallback(
    (result: PersistentStorageRequestResult) => {
      if (!result.supported) {
        return t('projectHub:settingsModal.storage.alertUnsupported');
      }

      if (result.reason === 'already-persistent' || result.reason === 'granted') {
        return t('projectHub:settingsModal.storage.alertGranted');
      }

      return [
        t('projectHub:settingsModal.storage.alertDeniedIntro'),
        '',
        result.secureContext
          ? t('projectHub:settingsModal.storage.alertDeniedSecureContext')
          : t('projectHub:settingsModal.storage.alertDeniedInsecureContext'),
        t('projectHub:settingsModal.storage.alertDeniedFactors'),
        t('projectHub:settingsModal.storage.alertDeniedNotError'),
        '',
        t('projectHub:settingsModal.storage.alertDeniedBackup'),
      ].join('\n');
    },
    [t]
  );

  const loadProjects = async () => {
    setIsLoading(true);
    try {
      const list = await getAllSeriesProjects();
      setProjects(list);
      if (list.length < 2) setProjectQuery('');
    } catch (e) {
      console.error("Failed to load projects", e);
    } finally {
      setIsLoading(false);
    }
  };

  const loadLibrary = async () => {
    setIsLibraryLoading(true);
    try {
      const items = await getAllAssetLibraryItems();
      setLibraryItems(items);
    } catch (e) {
      console.error('Failed to load asset library', e);
    } finally {
      setIsLibraryLoading(false);
    }
  };

  const refreshStorageStatus = useCallback(async () => {
    setIsStorageStatusLoading(true);
    try {
      const snapshot = await getStoragePressureSnapshot();
      setStorageSnapshot(snapshot);
    } catch (error) {
      console.warn('Failed to load storage pressure status.', error);
      setStorageSnapshot(null);
    } finally {
      setIsStorageStatusLoading(false);
    }
  }, []);

  const handleRequestPersistentStorage = useCallback(async () => {
    if (isRequestingPersistentStorage) return;

    setIsRequestingPersistentStorage(true);
    try {
      const result = await requestPersistentStorage();
      const persistentStorageAlertTitle = !result.supported
        ? t('projectHub:settingsModal.storage.alertUnavailableTitle')
        : result.persisted
          ? t('projectHub:settingsModal.storage.alertEnabledTitle')
          : t('projectHub:settingsModal.storage.alertDeniedTitle');

      showAlert(buildPersistentStorageAlertMessage(result), {
        type: result.persisted ? 'success' : 'warning',
        title: persistentStorageAlertTitle,
      });
    } catch (error) {
      showAlert(
        t('projectHub:settingsModal.storage.alertRequestFailed', { message: resolveAlertErrorMessage(error) }),
        { type: 'error' }
      );
    } finally {
      await refreshStorageStatus();
      setIsRequestingPersistentStorage(false);
    }
  }, [
    buildPersistentStorageAlertMessage,
    isRequestingPersistentStorage,
    refreshStorageStatus,
    resolveAlertErrorMessage,
    showAlert,
    t,
  ]);

  const handleInstallPwa = useCallback(async () => {
    const outcome = await promptToInstall();

    if (outcome === 'accepted') {
      showAlert(t('projectHub:settingsModal.pwa.alertStartedMessage'), {
        type: 'success',
        title: t('projectHub:settingsModal.pwa.alertStartedTitle'),
      });
      return;
    }

    if (outcome === 'dismissed') {
      showAlert(t('projectHub:settingsModal.pwa.alertDismissedMessage'), {
        type: 'info',
        title: t('projectHub:settingsModal.pwa.alertDismissedTitle'),
      });
      return;
    }

    showAlert(
      [
        t('projectHub:settingsModal.pwa.alertUnavailableIntro'),
        '',
        t('projectHub:settingsModal.pwa.alertUnavailableRetry'),
        t('projectHub:settingsModal.pwa.alertUnavailableDesktop'),
      ].join('\n'),
      {
        type: 'warning',
        title: t('projectHub:settingsModal.pwa.alertUnavailableTitle'),
      }
    );
  }, [promptToInstall, showAlert, t]);

  const handleShowPwaInstallHelp = useCallback(() => {
    showAlert(
      [
        t('projectHub:settingsModal.pwa.helpIntro'),
        '',
        t('projectHub:settingsModal.pwa.helpDesktop'),
        t('projectHub:settingsModal.pwa.helpAndroid'),
        t('projectHub:settingsModal.pwa.helpIos'),
        '',
        t('projectHub:settingsModal.pwa.helpOutro'),
      ].join('\n'),
      {
        type: 'info',
        title: t('projectHub:settingsModal.pwa.helpTitle'),
      }
    );
  }, [showAlert, t]);

  useEffect(() => {
    loadProjects();
    void refreshStorageStatus();
  }, [refreshStorageStatus]);

  useEffect(() => {
    if (showLibraryModal) {
      loadLibrary();
    }
  }, [showLibraryModal]);

  useEffect(() => {
    if (!location.hash) return;

    const targetId = location.hash.replace('#', '');
    const timer = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, isLoading ? 120 : 0);

    return () => window.clearTimeout(timer);
  }, [location.hash, isLoading, projects.length]);

  useEffect(() => {
    if (!showSettingsModal) return;
    void refreshStorageStatus();
  }, [showSettingsModal, refreshStorageStatus]);

  useEffect(() => {
    if (!showGroupQr && !showSettingsModal && !showLibraryModal) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showLibraryModal) {
        setShowLibraryModal(false);
      } else if (showSettingsModal) {
        setShowSettingsModal(false);
      } else if (showGroupQr) {
        setShowGroupQr(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showGroupQr, showSettingsModal, showLibraryModal]);

  useEffect(() => {
    if (!showGroupQr && !showSettingsModal && !showLibraryModal) return;
    const frame = window.requestAnimationFrame(() => {
      activeModalRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showGroupQr, showSettingsModal, showLibraryModal]);

  const closeStart = () => {
    const search = new URLSearchParams(location.search);
    search.delete('start');
    navigate({ pathname: location.pathname, search: search.toString(), hash: location.hash }, { replace: true });
  };

  const handleDeleteLibraryItem = (itemId: string) => {
    showAlert(t('projectHub:alerts.deleteAssetConfirm'), {
      type: 'warning',
      showCancel: true,
      onConfirm: async () => {
        try {
          await deleteAssetFromLibrary(itemId);
          setLibraryItems((prev) => prev.filter((item) => item.id !== itemId));
        } catch (error) {
          showAlert(t('projectHub:alerts.deleteAssetFailed', { message: error instanceof Error ? error.message : t('projectHub:defaults.unknownError') }), { type: 'error' });
        }
      }
    });
  };

  const handleDeleteLibraryAssetItem = (item: AssetLibraryItem) => {
    showAlert(
      [
        t('projectHub:alerts.deleteAssetMessage', { name: item.name }),
      ].join('\n'),
      {
        title: t('projectHub:alerts.deleteAssetTitle'),
        type: 'warning',
        showCancel: true,
        confirmText: t('common:actions.confirm'),
        cancelText: t('common:actions.cancel'),
        onConfirm: async () => {
          try {
            await deleteAssetFromLibrary(item.id);
            setLibraryItems((prev) => prev.filter((libraryItem) => libraryItem.id !== item.id));
          } catch (error) {
            showAlert(t('projectHub:alerts.deleteAssetFailed', { message: error instanceof Error ? error.message : t('projectHub:defaults.unknownError') }), { type: 'error' });
          }
        }
      }
    );
  };

  const handleDeleteProjectRequest = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (isDeletePreviewLoading && deletePreview?.id === id) return;

    const proj = projects.find((item) => item.id === id);
    if (!proj) return;

    setIsDeletePreviewLoading(true);
    const basePreview: DeletePreview = {
      id,
      projectName: proj.title || t('projectHub:defaults.untitledProject'),
      seriesCount: 0,
      episodeCount: 0,
      assetCount: getProjectAssetCount(proj),
    };
    setDeletePreview(basePreview);

    try {
      const [seriesList, episodeList] = await Promise.all([
        getSeriesByProject(id),
        getEpisodesByProject(id),
      ]);

      const resolvedPreview: DeletePreview = {
        ...basePreview,
        seriesCount: seriesList.length,
        episodeCount: episodeList.length,
      };
      setDeletePreview(resolvedPreview);

      showAlert(
        t('projectHub:alerts.deleteProjectMessage', {
          name: resolvedPreview.projectName,
          seriesCount: resolvedPreview.seriesCount,
          episodeCount: resolvedPreview.episodeCount,
          assetCount: resolvedPreview.assetCount,
        }),
        {
          title: t('projectHub:alerts.deleteProjectTitle'),
          type: 'warning',
          showCancel: true,
          confirmText: t('common:actions.confirm'),
          cancelText: t('common:actions.cancel'),
          onConfirm: async () => {
            try {
              await deleteSeriesProject(id);
              await loadProjects();
              console.log(`Project "${resolvedPreview.projectName}" deleted`);
            } catch (error) {
              showAlert(t('projectHub:alerts.deleteProjectFailed', { message: error instanceof Error ? error.message : t('projectHub:defaults.unknownError') }), { type: 'error' });
            } finally {
              setDeletePreview(null);
            }
          },
          onCancel: () => setDeletePreview(null),
        }
      );
    } catch (error) {
      console.error('Failed to load delete preview', error);
      showAlert(t('projectHub:alerts.deleteProjectPreviewFailed'), { type: 'error' });
      setDeletePreview(null);
    } finally {
      setIsDeletePreviewLoading(false);
    }
  };

  const handleUseAsset = async (projectId: string) => {
    if (!assetToUse) return;
    const item = assetToUse;

    try {
      const project = await loadSeriesProject(projectId);
      const updatedProject = applyLibraryItemToSeriesProject(project, item);
      await saveSeriesProject(updatedProject);
      setAssetToUse(null);
      setShowLibraryModal(false);
      showAlert(t('projectHub:alerts.assetImported', { assetName: item.name, projectName: project.title }), { type: 'success' });
      navigate(`/project/${projectId}/characters?tab=${item.type}`);
    } catch (error) {
      showAlert(t('projectHub:alerts.assetImportFailed', { message: error instanceof Error ? error.message : t('projectHub:defaults.unknownError') }), { type: 'error' });
    }
  };

  const formatDate = (ts: number) => {
    return new Date(ts).toLocaleDateString(i18n.language === 'en' ? 'en-US' : 'zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
  };

  const formatRelativeTime = (ts: number) => {
    const diff = Date.now() - ts;
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;

    if (diff < minute) return t('projectHub:time.justNow');
    if (diff < hour) return t('projectHub:time.minutesAgo', { count: Math.max(1, Math.floor(diff / minute)) });
    if (diff < day) return t('projectHub:time.hoursAgo', { count: Math.max(1, Math.floor(diff / hour)) });
    if (diff < 7 * day) return t('projectHub:time.daysAgo', { count: Math.max(1, Math.floor(diff / day)) });
    return t('projectHub:time.updatedOn', { date: formatDate(ts) });
  };

  const getProjectAssetCount = (project: SeriesProject) =>
    (project.characterLibrary?.length || 0) +
    (project.sceneLibrary?.length || 0) +
    (project.propLibrary?.length || 0);

  const getLibraryProjectName = (item: AssetLibraryItem): string => {
    const projectName = typeof item.projectName === 'string' ? item.projectName.trim() : '';
    return projectName || t('projectHub:libraryModal.unknownProject');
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

  const {
    importInputRef,
    isDataExporting,
    isDataImporting,
    handleExportData,
    handleImportData,
    handleImportFileChange,
  } = useBackupTransfer({
    exporter: exportIndexedDBData,
    exportFileName: globalBackupFileName,
    showAlert,
    messages: settingsBackupTransferMessages,
    onImportSuccess: async () => {
      await loadProjects();
      if (showLibraryModal) {
        await loadLibrary();
      }
    },
  });

  const storageStatusTone =
    storageSnapshot?.level === 'critical'
      ? 'border-[var(--warning)]/40 bg-[var(--warning)]/10 text-[var(--warning)]'
      : storageSnapshot?.level === 'warning'
        ? 'border-[var(--warning)]/25 bg-[var(--warning)]/8 text-[var(--warning)]'
        : 'border-[var(--border-subtle)] bg-[var(--bg-sunken)] text-[var(--text-secondary)]';
  const storageStatusLabel =
    !storageSnapshot || isStorageStatusLoading
      ? t('projectHub:settingsModal.storage.status.checking')
      : !storageSnapshot.supported
        ? t('projectHub:settingsModal.storage.status.unsupported')
        : storageSnapshot.level === 'critical'
          ? t('projectHub:settingsModal.storage.status.critical')
          : storageSnapshot.level === 'warning'
            ? t('projectHub:settingsModal.storage.status.warning')
            : t('projectHub:settingsModal.storage.status.normal');
  const storageUsageSummary =
    !storageSnapshot || isStorageStatusLoading
      ? t('projectHub:settingsModal.storage.summaryChecking')
      : !storageSnapshot.supported
        ? t('projectHub:settingsModal.storage.summaryUnsupported')
        : t('projectHub:settingsModal.storage.summaryUsage', {
            usage: formatStorageSize(storageSnapshot.usage),
            quota: formatStorageSize(storageSnapshot.quota),
            available: formatStorageSize(storageSnapshot.available),
          });
  const storagePolicySummary =
    !storageSnapshot || isStorageStatusLoading
      ? t('projectHub:settingsModal.storage.policyChecking')
      : storageSnapshot.persisted === false
        ? t('projectHub:settingsModal.storage.policyNotPersistent')
        : storageSnapshot.persisted === true
          ? t('projectHub:settingsModal.storage.policyPersistent')
          : t('projectHub:settingsModal.storage.policyUnknown');
  const shouldHighlightStorageRisk = storageSnapshot?.shouldRecommendBackup ?? false;
  const pwaStatusTone = isPwaInstalled
    ? 'border-[var(--success)]/35 bg-[var(--success)]/10 text-[var(--success)]'
    : canInstallPwa
      ? 'border-[var(--accent-text)]/35 bg-[var(--accent-text)]/10 text-[var(--accent-text)]'
      : 'border-[var(--border-subtle)] bg-[var(--bg-sunken)] text-[var(--text-secondary)]';
  const pwaStatusLabel = isPwaInstalled
    ? t('projectHub:settingsModal.pwa.status.installed')
    : canInstallPwa
      ? t('projectHub:settingsModal.pwa.status.available')
      : t('projectHub:settingsModal.pwa.status.manual');
  const pwaInstallSummary = isPwaInstalled
    ? t('projectHub:settingsModal.pwa.summaryInstalled')
    : canInstallPwa
      ? t('projectHub:settingsModal.pwa.summaryReady')
      : t('projectHub:settingsModal.pwa.summaryManual');
  const pwaInstallNote = isPwaSecureContext
    ? t('projectHub:settingsModal.pwa.noteSecure')
    : t('projectHub:settingsModal.pwa.noteInsecure');

  const query = projectQuery.trim().toLowerCase();
  const visibleProjects = query ? projects.filter((project) => [
    project.title,
    project.description || '',
    `${project.characterLibrary?.length || 0}`,
    `${project.sceneLibrary?.length || 0}`,
    `${project.propLibrary?.length || 0}`,
  ].some((value) => value.toLowerCase().includes(query))) : projects;
  const newProjectButton = (
    <Button
      data-first-use-return
      variant={projects.length ? 'secondary' : 'accent'}
      size="lg"
      onClick={() => navigate('/workspace?start=create')}
      disabled={!canStart}
      className="min-h-11 focus-visible:ring-2 focus-visible:ring-[var(--accent-text)]"
      leftIcon={<Plus className="h-4 w-4" aria-hidden />}
    >
      {t('projectHub:buttons.newProject')}
    </Button>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-base)] px-4 font-sans text-[var(--text-secondary)] selection:bg-[var(--selection-bg)] sm:px-8">
      <div className="mx-auto flex min-h-[100dvh] max-w-6xl flex-col">
        <header className="border-b border-[var(--border-primary)] py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-4">
              <Link
                to="/"
                title={t('projectHub:buttons.backHome')}
                aria-label={t('projectHub:buttons.backHome')}
                className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-lg text-sm hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">{t('projectHub:buttons.backHome')}</span>
              </Link>
              <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:border-l sm:border-[var(--border-secondary)] sm:pl-4">
                {t('projectHub:title')}
              </h1>
            </div>

            <div className="flex items-center gap-1 sm:gap-2">
              <LanguageSwitcher compact className="max-sm:hidden" />
              <button
                onClick={() => navigate('/account')}
                className="group inline-flex items-center justify-center w-10 h-10 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] transition-colors"
                title={t('projectHub:buttons.openAccount')}
                aria-label={t('projectHub:buttons.openAccount')}
              >
                <User className="w-4 h-4" />
              </button>
              {onShowOnboarding && (
                <button
                  onClick={onShowOnboarding}
                  className="group inline-flex items-center justify-center w-10 h-10 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] transition-colors"
                  title={t('projectHub:buttons.viewHelp')}
                  aria-label={t('projectHub:buttons.viewHelp')}
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setShowSettingsModal(true)}
                className="group inline-flex items-center justify-center w-10 h-10 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] transition-colors"
                title={t('projectHub:buttons.openSettings')}
                aria-label={t('projectHub:buttons.openSettings')}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                onClick={toggleTheme}
                className="group inline-flex items-center justify-center w-10 h-10 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] transition-colors"
                title={theme === 'dark' ? t('common:theme.switchToLight') : t('common:theme.switchToDark')}
                aria-label={theme === 'dark' ? t('common:theme.switchToLight') : t('common:theme.switchToDark')}
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>
        {shouldHighlightStorageRisk && (
          <button
            onClick={() => setShowSettingsModal(true)}
            className="mt-4 inline-flex items-center gap-2 self-start rounded-lg bg-[var(--warning-bg)] px-3 py-2 text-sm text-[var(--warning-text)] hover:underline"
          >
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {t('projectHub:settingsModal.storage.bannerWarning')}
          </button>
        )}
        <main id="all-projects" className="flex flex-1 scroll-mt-6 flex-col py-8">
          {isLoading ? (
            <div className="m-auto flex items-center gap-2 text-sm" role="status">
              <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden />
              {t('projectHub:allProjects.loading')}
            </div>
          ) : projects.length === 0 ? (
            <section className="m-auto flex max-w-lg flex-col items-center py-8 text-center">
              <h2 className="text-3xl font-semibold leading-tight tracking-tight text-[var(--text-primary)] sm:text-4xl">
                {t('projectHub:allProjects.emptyTitle')}
              </h2>
              <p className="mb-7 mt-3 max-w-sm text-sm leading-relaxed text-[var(--text-secondary)]">
                {t('projectHub:allProjects.emptyDescription')}
              </p>
              {newProjectButton}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6">
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => navigate('/workspace?start=example')}
                  className="inline-flex min-h-11 items-center gap-2 text-sm text-[var(--accent-text)] hover:underline"
                >
                  <Film className="h-4 w-4" aria-hidden />
                  {t('projectHub:buttons.example')}
                </button>
                <button
                  type="button"
                  onClick={handleImportData}
                  disabled={isDataImporting}
                  className="inline-flex min-h-11 items-center gap-2 text-sm hover:underline disabled:opacity-50"
                >
                  <ArchiveRestore className="h-4 w-4" aria-hidden />
                  {t('projectHub:buttons.restoreBackup')}
                </button>
              </div>
            </section>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                    {query ? t('projectHub:search.matching') : t('projectHub:search.recent')}
                  </h2>
                  {projects.length > 1 && (
                    <span aria-live="polite" className="text-sm text-[var(--text-tertiary)]">
                      {t('projectHub:allProjects.showing', { visible: visibleProjects.length, total: projects.length })}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {projects.length > 1 && (
                    <div className="relative max-w-full">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden />
                      <input
                        value={projectQuery}
                        onChange={(e) => setProjectQuery(e.target.value)}
                        placeholder={t('projectHub:search.placeholder')}
                        aria-label={t('projectHub:search.placeholder')}
                        type="search"
                        className="min-h-11 w-72 max-w-full rounded-xl border border-[var(--border-control)] bg-[var(--bg-primary)] pl-9 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] [&::-webkit-search-cancel-button]:hidden"
                      />
                      {projectQuery && (
                        <button
                          type="button"
                          onClick={() => setProjectQuery('')}
                          aria-label={t('projectHub:buttons.clearSearch')}
                          className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full hover:bg-[var(--bg-hover)]"
                        >
                          <X className="h-4 w-4" aria-hidden />
                        </button>
                      )}
                    </div>
                  )}
                  {newProjectButton}
                </div>
              </div>
              {visibleProjects.length === 0 ? (
                <section className="m-auto py-8 text-center">
                  <h3 className="text-lg font-semibold text-[var(--text-primary)]">{t('projectHub:allProjects.notFoundTitle')}</h3>
                  <button type="button" onClick={() => setProjectQuery('')} className="mt-2 min-h-11 text-sm text-[var(--accent-text)] hover:underline">
                    {t('projectHub:buttons.clearSearch')}
                  </button>
                </section>
              ) : (
                <ul className="divide-y divide-[var(--border-primary)] border-t border-[var(--border-primary)]">
                  {visibleProjects.map((project, index) => {
                    const title = project.title || t('projectHub:defaults.untitledProject');
                    const featured = index === 0 && !query;
                    return (
                      <li key={project.id} className={`flex items-start gap-3 sm:gap-6 ${featured ? 'py-7' : 'py-5'}`}>
                        <div className={`hidden shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-deep)] sm:flex ${featured ? 'aspect-video w-52 lg:w-72' : 'h-16 w-24'}`}>
                          {project.coverImage
                            ? <img src={project.coverImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                            : <Folder aria-hidden className={`text-[var(--accent-text)] ${featured ? 'h-9 w-9' : 'h-5 w-5'}`} />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className={`break-words font-semibold tracking-tight text-[var(--text-primary)] ${featured ? 'text-2xl' : 'text-lg'}`}>
                            <Link to={`/project/${project.id}`} className="hover:underline">{title}</Link>
                          </h3>
                          <div className="mt-1 flex flex-wrap gap-x-3 text-xs leading-5 text-[var(--text-tertiary)]">
                            <span title={formatDate(project.lastModified)}>{formatRelativeTime(project.lastModified)}</span>
                            {project.aspectRatio && <span>{project.aspectRatio}</span>}
                            <span>{t('projectHub:stats.assets', { count: getProjectAssetCount(project) })}</span>
                          </div>
                          {project.description?.trim() && (
                            <p className="mt-2 line-clamp-2 break-words text-sm leading-relaxed">{project.description}</p>
                          )}
                          <div className={featured ? 'mt-4' : 'mt-1'}>
                            {index < 3 ? (
                              <ProjectResume project={project} compact={!featured} />
                            ) : (
                              <Link to={`/project/${project.id}`} className="inline-flex min-h-10 items-center text-sm hover:underline">
                                {t('projectHub:buttons.overview')}
                              </Link>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(event) => handleDeleteProjectRequest(event, project.id)}
                          disabled={isDeletePreviewLoading}
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[var(--text-tertiary)] transition-colors hover:bg-[var(--error-bg)] hover:text-[var(--error-text)] disabled:opacity-50"
                          title={t('projectHub:libraryModal.delete')}
                          aria-label={t('projectHub:buttons.deleteProject', { title })}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </main>
        <footer className="flex flex-wrap justify-center gap-x-6 border-t border-[var(--border-primary)] py-4 text-xs text-[var(--text-tertiary)]">
          <button type="button" onClick={() => setShowGroupQr(true)} className="min-h-10 hover:underline">
            {t('projectHub:footerCards.groupTitle')}
          </button>
          <a href={DIRECTOR_HUB_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center hover:underline">
            {t('projectHub:footerCards.directorHubTitle')}
          </a>
          <a href={CREATIVE_HOME_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center hover:underline">
            {t('projectHub:footerCards.creativeTitle')}
          </a>
          <button
            type="button"
            onClick={() => setShowCommercialLicensingModal(true)}
            className="min-h-10 hover:underline"
            title={`${t('projectHub:footerCards.commercialTitle')} - ${BUSINESS_CONTACT_EMAIL}`}
          >
            {t('projectHub:footerCards.commercialTitle')}
          </button>
        </footer>
      </div>

      {start && <ProjectStartDialog key={start} option={start} onClose={closeStart} />}

      {/* Group QR Modal */}
      {showGroupQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/58 p-6 backdrop-blur-md" onClick={() => setShowGroupQr(false)}>
          <div
            ref={activeModalRef}
            tabIndex={-1}
            className="relative w-full max-w-3xl rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-6 md:p-8 shadow-[0_24px_64px_rgba(15,23,42,0.08)] outline-none"
            role="dialog"
            aria-modal="true"
            aria-label={t('projectHub:groupModal.title')}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowGroupQr(false)}
              className="absolute right-4 top-4 rounded-full p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title={t('common:actions.close')}
            >
              <X className="w-4 h-4" />
            </button>
            <div className="space-y-6 text-center">
              <div>
                <div className="text-2xl font-light text-[var(--text-primary)]">{t('projectHub:groupModal.title')}</div>
                <div className="mt-2 text-sm text-[var(--text-tertiary)]">{t('projectHub:groupModal.description')}</div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4">
                  <img src={qrCodeImg} alt={t('projectHub:groupModal.primaryQrAlt')} className="block h-56 w-56 object-contain" />
                </div>
                <div className="flex items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4">
                  <img src={wxQrImg} alt={t('projectHub:groupModal.backupQrAlt')} className="block h-56 w-56 object-contain" />
                </div>
              </div>
              <div className="text-xs text-[var(--text-muted)]">{t('projectHub:groupModal.expiry')}</div>
            </div>
          </div>
        </div>
      )}

      <CommercialLicensingModal
        open={showCommercialLicensingModal}
        onClose={() => setShowCommercialLicensingModal(false)}
      />

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/62 p-6 backdrop-blur-md" onClick={() => setShowSettingsModal(false)}>
          <div
            ref={activeModalRef}
            tabIndex={-1}
            className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-6 md:p-8 shadow-[0_24px_64px_rgba(15,23,42,0.08)] outline-none"
            role="dialog"
            aria-modal="true"
            aria-label={t('projectHub:settingsModal.title')}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowSettingsModal(false)}
              className="absolute right-4 top-4 rounded-full p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title={t('common:actions.close')}
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-end justify-between border-b border-[var(--border-subtle)] pb-4 mb-6">
              <div>
                <h2 className="text-2xl font-light text-[var(--text-primary)] flex items-center gap-2">
                  <Settings className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:settingsModal.title')}
                </h2>
                <p className="text-sm text-[var(--text-tertiary)] mt-2">{t('projectHub:settingsModal.description')}</p>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
              <div className="rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 md:p-5">
                <div className="flex h-full flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                      <Database className="w-4 h-4 text-[var(--accent-text)]" />
                      {t('projectHub:settingsModal.storage.title')}
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-xs ${storageStatusTone}`}>
                      {storageStatusLabel}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{storageUsageSummary}</p>
                  <p className="text-xs leading-6 text-[var(--text-tertiary)]">{storagePolicySummary}</p>
                  {storageSnapshot?.supported && storageSnapshot.usageRatio !== null && (
                    <p className="text-xs leading-6 text-[var(--text-tertiary)]">
                      {t('projectHub:settingsModal.storage.usageRatioHint', {
                        value: (storageSnapshot.usageRatio * 100).toFixed(0),
                      })}
                    </p>
                  )}
                  <p className="text-xs leading-6 text-[var(--text-tertiary)]">
                    {t('projectHub:settingsModal.storage.recommendation')}
                  </p>
                  </div>

                  <div className="flex flex-wrap gap-2 xl:max-w-[18rem] xl:justify-end">
                    <button
                      onClick={() => void refreshStorageStatus()}
                      disabled={isStorageStatusLoading}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-2 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isStorageStatusLoading
                        ? t('projectHub:settingsModal.storage.refreshChecking')
                        : t('projectHub:settingsModal.storage.refresh')}
                    </button>
                    {storageSnapshot?.persistenceSupported && (
                      <button
                        onClick={() => void handleRequestPersistentStorage()}
                        disabled={isRequestingPersistentStorage || storageSnapshot.persisted === true}
                        className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-2 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {storageSnapshot.persisted === true
                          ? t('projectHub:settingsModal.storage.persistEnabled')
                          : isRequestingPersistentStorage
                            ? t('projectHub:settingsModal.storage.persistRequesting')
                            : t('projectHub:settingsModal.storage.persistRequest')}
                      </button>
                    )}
                    <button
                      onClick={handleExportData}
                      disabled={isDataExporting}
                      className="rounded-full bg-[var(--btn-primary-bg)] px-4 py-2 text-sm text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isDataExporting
                        ? t('projectHub:settingsModal.storage.exporting')
                        : t('projectHub:settingsModal.storage.exportNow')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 md:p-5">
                <div className="flex h-full flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                      <Download className="w-4 h-4 text-[var(--accent-text)]" />
                      {t('projectHub:settingsModal.pwa.title')}
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-xs ${pwaStatusTone}`}>
                      {pwaStatusLabel}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{pwaInstallSummary}</p>
                  <p className="text-xs leading-6 text-[var(--text-tertiary)]">{pwaInstallNote}</p>
                  </div>

                  <div className="flex flex-wrap gap-2 xl:max-w-[18rem] xl:justify-end">
                    <button
                      onClick={() => void (canInstallPwa ? handleInstallPwa() : handleShowPwaInstallHelp())}
                      disabled={isPwaInstalled}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-2 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isPwaInstalled
                        ? t('projectHub:settingsModal.pwa.buttonInstalled')
                        : canInstallPwa
                          ? t('projectHub:settingsModal.pwa.buttonInstallNow')
                          : t('projectHub:settingsModal.pwa.buttonViewHelp')}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {onShowModelConfig && (
                <button
                  onClick={() => {
                    setShowSettingsModal(false);
                    onShowModelConfig();
                  }}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-medium">
                    <Cpu className="w-4 h-4 text-[var(--accent-text)]" />
                    {t('projectHub:settingsModal.modelConfigTitle')}
                  </div>
                  <div className="mt-2 text-xs leading-6 text-[var(--text-tertiary)]">{t('projectHub:settingsModal.modelConfigDescription')}</div>
                </button>
              )}

              <button
                onClick={handleExportData}
                disabled={isDataExporting}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-medium">
                  <Database className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:settingsModal.exportTitle')}
                </div>
                <div className="mt-2 text-xs leading-6 text-[var(--text-tertiary)]">{t('projectHub:settingsModal.exportDescription')}</div>
              </button>

              <button
                onClick={handleImportData}
                disabled={isDataImporting}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-medium">
                  <Database className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:settingsModal.importTitle')}
                </div>
                <div className="mt-2 text-xs leading-6 text-[var(--text-tertiary)]">{t('projectHub:settingsModal.importDescription')}</div>
              </button>

              <button
                onClick={() => {
                  setShowSettingsModal(false);
                  setShowLibraryModal(true);
                }}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-medium">
                  <Archive className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:settingsModal.assetLibraryTitle')}
                </div>
                <div className="mt-2 text-xs leading-6 text-[var(--text-tertiary)]">{t('projectHub:settingsModal.assetLibraryDescription')}</div>
              </button>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left md:col-span-2 xl:col-span-2">
                <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-medium">
                  <Settings className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:settingsModal.languageTitle')}
                </div>
                <div className="mt-2 flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
                  <div className="min-w-0 text-xs leading-6 text-[var(--text-tertiary)]">
                    {t('projectHub:settingsModal.languageDescription')}
                  </div>
                  <LanguageSwitcher compact className="w-fit shrink-0" />
                </div>
              </div>
            </div>
            {announcement}
          </div>
        </div>
      )}

      {/* Asset Library Modal */}
      {showLibraryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/62 p-6 backdrop-blur-md" onClick={() => setShowLibraryModal(false)}>
          <div
            ref={activeModalRef}
            tabIndex={-1}
            className="relative w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-[var(--bg-primary)] border border-[var(--border-subtle)] p-6 md:p-8 shadow-[0_24px_64px_rgba(15,23,42,0.08)] outline-none"
            role="dialog"
            aria-modal="true"
            aria-label={t('projectHub:libraryModal.title')}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowLibraryModal(false)}
              className="absolute right-4 top-4 rounded-full p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title={t('common:actions.close')}
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-end justify-between border-b border-[var(--border-subtle)] pb-6 mb-6">
              <div>
                <h2 className="text-2xl font-light text-[var(--text-primary)] flex items-center gap-2">
                  <Archive className="w-4 h-4 text-[var(--accent-text)]" />
                  {t('projectHub:libraryModal.title')}
                </h2>
                <p className="text-sm text-[var(--text-tertiary)] mt-2">
                  {t('projectHub:libraryModal.description')}
                </p>
              </div>
              <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-3 py-1 text-xs text-[var(--text-secondary)]">
                {t('projectHub:stats.assets', { count: libraryItems.length })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 mb-6">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder={t('projectHub:libraryModal.searchPlaceholder')}
                  className="w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sunken)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-secondary)]"
                />
              </div>
              <div className="min-w-[180px]">
                <select
                  value={libraryProjectFilter}
                  onChange={(e) => setLibraryProjectFilter(e.target.value)}
                  className="w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-secondary)]"
                >
                  <option value="all">{t('projectHub:libraryModal.allProjects')}</option>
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
                    className={`rounded-full border px-3 py-2 text-xs transition-colors ${
                      libraryFilter === type
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t(`common:itemTypes.${type}`)}
                  </button>
                ))}
              </div>
            </div>

            {isLibraryLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="w-5 h-5 text-[var(--text-muted)] animate-spin" />
              </div>
            ) : filteredLibraryItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-[var(--text-muted)] text-sm">
                {t('projectHub:libraryModal.empty')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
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
                      className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] transition-colors hover:bg-[var(--bg-sunken)]"
                    >
                      <div className="aspect-video bg-[var(--bg-elevated)]">
                        {preview ? (
                          <img src={preview} alt={item.name} className="w-full h-full object-cover" />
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
                          <div className="text-base font-medium text-[var(--text-primary)] line-clamp-1">{item.name}</div>
                          <div className="mt-1 text-xs text-[var(--text-tertiary)]">
                            {t(`common:itemTypes.${item.type}`)}
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-muted)] line-clamp-1">
                            {(item.projectName && item.projectName.trim()) || t('projectHub:libraryModal.unknownProject')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setAssetToUse(item)}
                            className="flex-1 rounded-full bg-[var(--btn-primary-bg)] py-2.5 text-sm text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                          >
                            {t('projectHub:libraryModal.useInProject')}
                          </button>
                          <button
                            onClick={() => handleDeleteLibraryAssetItem(item)}
                            className="rounded-full border border-[var(--border-subtle)] p-2 text-[var(--text-tertiary)] transition-colors hover:text-[var(--error-text)] hover:border-[var(--error-border)]"
                            title={t('projectHub:libraryModal.delete')}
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
      )}

      {/* Asset Library Project Picker */}
      {assetToUse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/62 p-6 backdrop-blur-md" onClick={() => setAssetToUse(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('projectHub:libraryModal.title', { defaultValue: '资产库' })}
            tabIndex={-1}
            className="relative w-full max-w-2xl rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-6 md:p-8 shadow-[0_24px_64px_rgba(15,23,42,0.08)] outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setAssetToUse(null)}
              className="absolute right-4 top-4 rounded-full p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title={t('common:actions.close')}
            >
              <X className="w-4 h-4" />
            </button>
            <div className="space-y-4">
              <div className="text-2xl font-light text-[var(--text-primary)]">{t('projectHub:assetPicker.title')}</div>
              <div className="text-sm text-[var(--text-tertiary)]">
                {t('projectHub:assetPicker.description', { name: assetToUse.name })}
              </div>
              {projects.length === 0 ? (
                <div className="text-[var(--text-muted)] text-sm">{t('projectHub:assetPicker.empty')}</div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {projects.map((proj) => (
                    <button
                      key={proj.id}
                      onClick={() => handleUseAsset(proj.id)}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-4 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <div className="text-base font-medium text-[var(--text-primary)] line-clamp-1">{proj.title}</div>
                      <div className="mt-1 text-xs text-[var(--text-tertiary)]">{t('projectHub:assetPicker.lastModified', { date: formatDate(proj.lastModified) })}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json,application/zip,.zip"
        className="hidden"
        onChange={handleImportFileChange}
      />
    </div>
  );
};

export default ProjectHub;
