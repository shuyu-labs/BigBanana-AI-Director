/**
 * Full CutOS editor entry used by DeliveryCenter.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { WorkspaceEpisode, CutOSTimelineData } from '../../../core/types';
import { projectToCutOSMediaLibrary, projectToCutOSTimeline } from './projectAdapter';
import { EditorShell } from './editor-shell';
import { STYLES } from '../constants';

interface CutOSEditorProps {
  project: WorkspaceEpisode;
  open: boolean;
  onClose: () => void;
  onSaveTimeline?: (timeline: CutOSTimelineData) => void | Promise<void>;
}

const CutOSEditor: React.FC<CutOSEditorProps> = ({ project, open, onClose, onSaveTimeline }) => {
  const { t } = useTranslation('deliveryCenter');
  const tt = (key: string, defaultValue: string) =>
    t(`cutosEditor.emptyState.${key}`, { defaultValue });

  if (!open) return null;

  const initialData = projectToCutOSTimeline(project);
  const projectAssets = projectToCutOSMediaLibrary(project);
  const hasSavedTimeline = !!project.cutosTimeline;
  const hasBootstrapContent = initialData.media.length > 0 || initialData.clips.length > 0 || projectAssets.length > 0;

  const content = !hasSavedTimeline && !hasBootstrapContent ? (
    <div role="dialog" aria-modal="true" aria-label={tt('title', 'AI 剪辑器')} className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--overlay-heavy)]">
      <div className="max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] p-6 shadow-xl">
        <h3 className="mb-2 text-lg font-semibold text-[var(--text-primary)]">{tt('title', 'AI 剪辑器')}</h3>
        <p className="mb-4 text-sm text-[var(--text-secondary)]">
          {tt('description', '还没有可编辑的视频或音频资产，请先在镜头制作中生成视频片段或配音。')}
        </p>
        <button onClick={onClose} className={STYLES.button.secondary}>
          {tt('close', '关闭')}
        </button>
      </div>
    </div>
  ) : (
    <div className="fixed inset-0 z-[60] flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-primary)]">
      <EditorShell
        initialData={initialData}
        projectAssets={projectAssets}
        projectTitle={project.title}
        onClose={onClose}
        onSaveTimeline={onSaveTimeline}
      />
    </div>
  );

  return createPortal(content, document.body);
};

export default CutOSEditor;
