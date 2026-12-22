import React, { Suspense, lazy, useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Film } from 'lucide-react';
import { WorkspaceEpisode } from '../../core/types';
import type { PreparedVideo } from '../../services/exportService';
import { deliveryFingerprint, hasAllShotVideos, isCurrentDelivery } from '../../services/deliveryReceipt';
import { currentCutPlan, shotPlan } from '../../services/deliveryPlan';
import { exportProjectData } from '../../services/workspaceRepository';
import { STYLES } from './constants';
import { calculateProgress, getCompletedShots, collectRenderLogs } from './utils';
import StatusPanel from './StatusPanel';
import TimelineVisualizer from './TimelineVisualizer';
import SubtitlePanel from './SubtitlePanel';
import ActionButtons, { type DeliveryTarget } from './ActionButtons';
import SecondaryOptions from './SecondaryOptions';
import VideoPlayerModal from './VideoPlayerModal';
import RenderLogsModal from './RenderLogsModal';
import { useAlert } from '../GlobalAlert';
import {
  useBackupTransfer,
  type BackupTransferMessages,
  episodeBackupFileName,
} from '../../hooks/useBackupTransfer';
import {
  AGENT_HANDOFF_EVENT,
  peekAgentHandoff,
  type AgentHandoffPayload,
} from '../../services/agentWorkspaceService';

const CutOSEditor = lazy(() => import('./CutOSEditor'));

interface Props {
  project: WorkspaceEpisode;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
}

const DeliveryCenter: React.FC<Props> = ({ project, updateProject }) => {
  const { showAlert } = useAlert();
  const { t } = useTranslation('deliveryCenter');
  const completedShots = getCompletedShots(project);
  const progress = calculateProgress(project);
  const script = useMemo(() => shotPlan(project), [project.shots]);
  const rough = useMemo(() => shotPlan(project, true), [project.shots]);
  const cut = useMemo(() => currentCutPlan(project), [project.shots, project.cutosTimeline, project.aiEditTimeline]);
  const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : t('alerts.unknownError');
  const backupMessages = useMemo<BackupTransferMessages>(() => ({
    invalidFileType: t('backup.invalidFileType'),
    exportSuccess: t('backup.exportSuccess'),
    exportError: (error) => t('backup.exportError', { message: getErrorMessage(error) }),
    importConfirm: (projectCount, assetCount) => t('backup.importConfirm', { projectCount, assetCount }),
    importConfirmTitle: t('backup.importConfirmTitle'),
    importConfirmConfirmText: t('backup.importConfirmConfirmText'),
    importConfirmCancelText: t('backup.importConfirmCancelText'),
    importSuccess: (result) => t('backup.importSuccess', result),
    importError: (error) => t('backup.importError', { message: getErrorMessage(error) }),
  }), [t]);

  const [target, setTarget] = useState<DeliveryTarget>('master-video');
  const [checked, setChecked] = useState<PreparedVideo>();
  const prepared = checked?.target === target && checked.fingerprint === deliveryFingerprint(project) ? checked : undefined;
  const selectedPlan = target === 'master-video' ? script
    : target === 'current-cut' || (target === 'jianying' && project.cutosTimeline) ? cut : rough;
  const currentReceipt = isCurrentDelivery(project);
  const status = currentReceipt ? (project.deliveryReceipt?.confirmedAt ? 'confirmed' : 'generated')
    : prepared?.target === 'master-video' ? 'ready' : hasAllShotVideos(project) ? 'available' : 'inProgress';

  useEffect(() => {
    if (checked && !prepared) setChecked(undefined);
  }, [checked, prepared]);

  // Render Logs Modal state
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showAiEditor, setShowAiEditor] = useState(false);

  // Video Preview Player state
  const [showVideoPlayer, setShowVideoPlayer] = useState(false);
  const [currentShotIndex, setCurrentShotIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const maybeOpenPendingHandoff = () => {
      const pendingHandoff = peekAgentHandoff('cutos-editor');
      if (pendingHandoff?.autoOpen) {
        setShowAiEditor(true);
      }
    };

    maybeOpenPendingHandoff();

    const handleAgentHandoff = (event: Event) => {
      const detail = (event as CustomEvent<AgentHandoffPayload>).detail;
      if (detail?.target === 'cutos-editor' && detail.autoOpen !== false) {
        setShowAiEditor(true);
      }
    };

    window.addEventListener(AGENT_HANDOFF_EVENT, handleAgentHandoff as EventListener);
    return () => window.removeEventListener(AGENT_HANDOFF_EVENT, handleAgentHandoff as EventListener);
  }, []);

  // Auto-play when shot changes
  useEffect(() => {
    const video = videoRef.current;
    if (video && showVideoPlayer) {
      video.currentTime = 0;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setIsPlaying(true))
          .catch(err => {
            console.warn('Auto-play failed:', err);
            setIsPlaying(false);
          });
      }
    }
  }, [currentShotIndex, showVideoPlayer]);

  // Video player handlers
  const handlePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const handlePrevShot = () => {
    if (currentShotIndex > 0) {
      setCurrentShotIndex(prev => prev - 1);
    }
  };

  const handleNextShot = () => {
    if (currentShotIndex < completedShots.length - 1) {
      setCurrentShotIndex(prev => prev + 1);
    }
  };

  const openVideoPlayer = () => {
    if (completedShots.length > 0) {
      setCurrentShotIndex(0);
      setShowVideoPlayer(true);
      setIsPlaying(true);
    }
  };

  const closeVideoPlayer = () => {
    setShowVideoPlayer(false);
    setIsPlaying(false);
    if (videoRef.current) {
      videoRef.current.pause();
    }
  };

  const handleSaveCutOSTimeline = (timeline: WorkspaceEpisode['cutosTimeline']) => {
    updateProject((prev) => ({
      ...prev,
      cutosTimeline: timeline,
      lastModified: Date.now(),
    }));
  };

  const confirmDelivery = () => {
    const confirmedAt = Date.now();
    updateProject((prev) => {
      if (!isCurrentDelivery(prev) || !prev.deliveryReceipt ||
        prev.deliveryReceipt.createdAt !== project.deliveryReceipt?.createdAt) return prev;
      return { ...prev, deliveryReceipt: { ...prev.deliveryReceipt, confirmedAt } };
    });
  };

  const {
    importInputRef,
    isDataExporting,
    isDataImporting,
    handleExportData,
    handleImportData,
    handleImportFileChange,
  } = useBackupTransfer({
    exporter: () => exportProjectData(project),
    exportFileName: (timestamp) => episodeBackupFileName(project.id, timestamp),
    showAlert,
    messages: backupMessages,
  });

  return (
    <div className={STYLES.container}>
      {/* Header */}
      <div className={STYLES.header.container}>
        <div className="flex items-center gap-4">
          <h2 className={STYLES.header.title}>
            <Film className="w-5 h-5 text-[var(--accent)]" />
            {t('page.title')}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className={STYLES.header.status}>
            {t('page.statusLabel', { status: t(`page.${status}`) })}
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-6xl mx-auto space-y-5">
          <StatusPanel
            project={project}
            progress={progress}
            script={script}
            rough={rough}
            cut={cut}
            currentReceipt={currentReceipt}
            onConfirm={confirmDelivery}
          />
          <ActionButtons
            key={project.id}
            project={project}
            target={target}
            plan={selectedPlan}
            prepared={prepared}
            onPrepare={setChecked}
            onTargetChange={setTarget}
            onGenerated={(deliveryReceipt) => updateProject((prev) =>
              prev.id === project.id ? { ...prev, deliveryReceipt } : prev)}
            onPreview={openVideoPlayer}
            onOpenAiEdit={() => setShowAiEditor(true)}
          />
          {target !== 'source-assets' && (
            <TimelineVisualizer project={project} plan={selectedPlan} showSubtitles={target === 'master-video' || target === 'current-cut'} />
          )}
          <SubtitlePanel
            project={project}
            updateProject={updateProject}
            defaultScope={target === 'current-cut' ? 'cut' : 'script'}
          />

          {/* Secondary Options */}
          <SecondaryOptions
            onShowLogs={() => setShowLogsModal(true)}
            onExportData={handleExportData}
            onImportData={handleImportData}
            isDataExporting={isDataExporting}
            isDataImporting={isDataImporting}
          />

        </div>
      </div>

      {/* Video Preview Player Modal */}
      {showVideoPlayer && completedShots.length > 0 && (
        <VideoPlayerModal
          completedShots={completedShots}
          currentShotIndex={currentShotIndex}
          isPlaying={isPlaying}
          project={project}
          onClose={closeVideoPlayer}
          onPlayPause={handlePlayPause}
          onPrevShot={handlePrevShot}
          onNextShot={handleNextShot}
          onShotChange={setCurrentShotIndex}
          videoRef={videoRef}
        />
      )}

      {/* Render Logs Modal */}
      {showLogsModal && (
        <RenderLogsModal
          logs={collectRenderLogs(project)}
          expandedLogId={expandedLogId}
          onClose={() => setShowLogsModal(false)}
          onToggleExpand={(logId) => setExpandedLogId(expandedLogId === logId ? null : logId)}
        />
      )}

      <Suspense fallback={null}>
        <CutOSEditor
          project={project}
          open={showAiEditor}
          onClose={() => setShowAiEditor(false)}
          onSaveTimeline={handleSaveCutOSTimeline}
        />
      </Suspense>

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

export default DeliveryCenter;
