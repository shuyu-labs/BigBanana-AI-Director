/**
 * CutOS editor shell.
 */
import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Download, Loader2, ArrowLeft, Save } from 'lucide-react';
import { Button } from './ui/button';
import { ExportModal } from './export-modal';
import { MediaPanel } from './media-panel';
import { VideoPreview } from './video-preview';
import { Timeline } from './timeline';
import { InspectorPanel } from './inspector-panel';
import { EditorProvider, useEditor } from './editor-context';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from './ui/resizable';
import type { CutOSMediaFile, CutOSTimelineData } from '../../../core/types';

interface EditorShellProps {
  initialData: CutOSTimelineData;
  projectAssets?: CutOSMediaFile[];
  projectTitle?: string;
  onClose: () => void;
  onSaveTimeline?: (timeline: CutOSTimelineData) => void | Promise<void>;
}

function EditorContent({
  onClose,
  projectAssets = [],
  projectTitle,
}: {
  onClose: () => void;
  projectAssets?: CutOSMediaFile[];
  projectTitle?: string;
}) {
  const [showExportModal, setShowExportModal] = useState(false);
  const { t } = useTranslation('deliveryCenter');
  const tt = (key: string, defaultValue: string) => t(`cutosEditor.shell.${key}`, { defaultValue });
  const {
    hasUnsavedChanges,
    saveProject,
    isSaving,
    sortedVideoClips,
    currentTime,
    timelineEndTime,
    activeClip,
    splitClip,
    selectedClipId,
    removeClip,
    undo,
    redo,
    canUndo,
    canRedo,
    copyClip,
    pasteClip,
    canPaste,
    isPlaying,
    setIsPlaying,
    setCurrentTime,
    projectResolution,
  } = useEditor();

  const handleClose = useCallback(async () => {
    if (hasUnsavedChanges) {
      await saveProject();
    }
    onClose();
  }, [hasUnsavedChanges, saveProject, onClose]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;

      if ((event.ctrlKey || event.metaKey) && event.key === 'z' && !event.shiftKey) {
        event.preventDefault();
        if (canUndo) undo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === 'z' && event.shiftKey) {
        event.preventDefault();
        if (canRedo) redo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === 'c') {
        event.preventDefault();
        const clipId = selectedClipId || activeClip?.id;
        if (clipId) copyClip(clipId);
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === 'v') {
        event.preventDefault();
        if (canPaste) pasteClip();
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        const clipId = selectedClipId || activeClip?.id;
        if (clipId) {
          event.preventDefault();
          removeClip(clipId);
          return;
        }
      }

      if (event.code === 'Space') {
        event.preventDefault();
        if (!sortedVideoClips.length) return;
        if (currentTime >= timelineEndTime) setCurrentTime(0);
        setIsPlaying(!isPlaying);
        return;
      }

      if (event.code === 'KeyS' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        const canCut = activeClip && (!selectedClipId || activeClip.id === selectedClipId);
        if (canCut) splitClip(activeClip.id, currentTime);
        return;
      }

      if (event.code === 'KeyD' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        const clipId = selectedClipId || activeClip?.id;
        if (clipId) {
          copyClip(clipId);
          pasteClip();
        }
      }
    },
    [
      activeClip,
      canPaste,
      canRedo,
      canUndo,
      copyClip,
      currentTime,
      isPlaying,
      pasteClip,
      redo,
      removeClip,
      selectedClipId,
      setCurrentTime,
      setIsPlaying,
      sortedVideoClips.length,
      splitClip,
      timelineEndTime,
      undo,
    ]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const resolutionDisplay = projectResolution
    ? `${projectResolution.replace('x', '×')} · 24 fps`
    : '1920×1080 · 24 fps';

  return (
    <div className="flex h-full w-full min-h-0 flex-col overflow-hidden bg-[var(--bg-primary)]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] px-4">
        <div className="flex items-center gap-3">
          <motion.div whileHover="hover" whileTap={{ scale: 0.97 }}>
            <Button variant="ghost" size="sm" className="cursor-pointer gap-2" onClick={handleClose}>
              <motion.div
                variants={{
                  hover: { x: -3, transition: { type: 'spring', stiffness: 400, damping: 20 } },
                }}
              >
                <ArrowLeft className="h-4 w-4" />
              </motion.div>
              {tt('back', '返回')}
            </Button>
          </motion.div>
          <div className="h-4 w-px bg-[var(--border-primary)]" />
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {projectTitle || tt('defaultTitle', 'AI 剪辑')}
          </span>
          <span className="text-xs text-[var(--text-muted)]">{resolutionDisplay}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="gap-2"
            onClick={saveProject}
            disabled={isSaving || !hasUnsavedChanges}
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isSaving ? tt('saving', '保存中...') : hasUnsavedChanges ? tt('save', '保存') : tt('saved', '已保存')}
          </Button>
          <motion.div
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 17 }}
          >
            <Button size="sm" className="gap-2" onClick={() => setShowExportModal(true)}>
              <Download className="h-4 w-4" />
              {tt('export', '导出')}
            </Button>
          </motion.div>
        </div>
      </div>

      <ExportModal open={showExportModal} onOpenChange={setShowExportModal} />

      <ResizablePanelGroup direction="vertical" className="flex-1 min-h-0">
        <ResizablePanel defaultSize="65%" minSize="30%">
          <ResizablePanelGroup direction="horizontal" className="h-full">
            <ResizablePanel defaultSize="20%" minSize="15%" maxSize="40%">
              <div className="flex h-full min-w-0 flex-col overflow-hidden border-r border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                <MediaPanel projectAssets={projectAssets} />
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize="55%" minSize="30%">
              <div className="flex h-full min-w-0 flex-col overflow-hidden">
                <VideoPreview />
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize="25%" minSize="15%" maxSize="40%">
              <div className="flex h-full min-w-0 flex-col overflow-hidden border-l border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                <InspectorPanel />
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        <ResizableHandle className="bg-transparent after:bg-transparent transition-colors hover:bg-[var(--border-primary)]/50" />
        <ResizablePanel defaultSize="35%" minSize="20%" maxSize="60%">
          <div className="h-full border-t border-[var(--border-primary)] bg-[var(--bg-elevated)]">
            <Timeline />
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

export function EditorShell({ initialData, projectAssets = [], projectTitle, onClose, onSaveTimeline }: EditorShellProps) {
  return (
    <EditorProvider onSaveTimeline={onSaveTimeline}>
      <EditorContentWithData
        initialData={initialData}
        projectAssets={projectAssets}
        projectTitle={projectTitle}
        onClose={onClose}
      />
    </EditorProvider>
  );
}

function EditorContentWithData({
  initialData,
  projectAssets = [],
  projectTitle,
  onClose,
}: {
  initialData: CutOSTimelineData;
  projectAssets?: CutOSMediaFile[];
  projectTitle?: string;
  onClose: () => void;
}) {
  const { loadTimelineData } = useEditor();

  useEffect(() => {
    loadTimelineData({
      media: initialData.media.map((media) => ({
        ...media,
        objectUrl: media.objectUrl,
        storageUrl: media.storageUrl,
      })),
      clips: initialData.clips,
    });
  }, [initialData, loadTimelineData]);

  return <EditorContent onClose={onClose} projectAssets={projectAssets} projectTitle={projectTitle} />;
}
