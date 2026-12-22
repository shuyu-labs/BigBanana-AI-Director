import React from 'react';
import { useTranslation } from 'react-i18next';
import { Film } from 'lucide-react';
import { Shot, ScriptData, PromptVersion } from '../../core/types';
import { EditingPrompt, STYLES } from './constants';
import { getDefaultVideoPrompt } from './utils';
import CollapsibleSection from './CollapsibleSection';
import PromptEditor from './PromptEditor';
import type { PreviewVariables } from './PromptReview';
import StatusBadge from './StatusBadge';
import { findSceneByIdCompat, getShotDisplayKey } from '../../services/storyboardIdUtils';
import { isManualVideoPrompt } from '../../services/videoPromptSyncService';

interface Props {
  shots: Shot[];
  allShots: Shot[];
  variablesFor: (shot: Shot) => PreviewVariables;
  onOpenShot: (shotId: string) => void;
  scriptData?: ScriptData;
  isExpanded: boolean;
  onToggle: () => void;
  editingPrompt: EditingPrompt;
  editingVersions: PromptVersion[];
  onStartEdit: (type: 'keyframe' | 'video', id: string, value: string, variationId: undefined, shotId: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onPromptChange: (value: string) => void;
  onRollbackVersion: (versionId: string) => void;
}

const KeyframeSection: React.FC<Props> = ({
  shots,
  allShots,
  variablesFor,
  onOpenShot,
  scriptData,
  isExpanded,
  onToggle,
  editingPrompt,
  editingVersions,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onPromptChange,
  onRollbackVersion
}) => {
  const { t } = useTranslation('stagePrompts');
  if (shots.length === 0) return null;

  return (
    <CollapsibleSection
      title={t('sections.keyframes')}
      icon={<Film className="w-5 h-5" />}
      count={shots.length}
      isExpanded={isExpanded}
      onToggle={onToggle}
    >
      {shots.map(shot => {
        const scene = findSceneByIdCompat(scriptData?.scenes, shot.sceneId);
        const number = getShotDisplayKey(shot.id, allShots.indexOf(shot));
        return (
          <div key={shot.id} className={STYLES.card.base}>
            <div className="mb-3">
              <div className="flex items-center gap-2 mb-1">
                <span className={STYLES.badge.shotNumber}>
                  {t('keyframeSection.shot', { index: number })}
                </span>
                {scene && (
                  <span className="text-xs text-[var(--text-tertiary)]">
                    {scene.location}
                  </span>
                )}
                <button type="button" onClick={() => onOpenShot(shot.id)} className="ml-auto min-h-9 text-xs text-[var(--accent-text)] underline">{t('review.return', { number })}</button>
              </div>
              <p className="text-sm text-[var(--text-tertiary)]">{shot.actionSummary}</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                {shot.cameraMovement} · {shot.shotSize || t('keyframeSection.defaultShotSize')}
              </p>
            </div>

            <div className="space-y-3 pl-4 border-l-2 border-[var(--accent-border)]">
              {shot.keyframes.map((keyframe) => (
                <div key={keyframe.id} className={STYLES.card.nested}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className={
                        keyframe.type === 'start' 
                          ? STYLES.badge.keyframeStart 
                          : STYLES.badge.keyframeEnd
                      }>
                        {keyframe.type === 'start' ? t('keyframeSection.startFrame') : t('keyframeSection.endFrame')}
                      </span>
                      <StatusBadge status={keyframe.status || 'idle'} />
                    </div>
                    <button
                      onClick={() => onStartEdit('keyframe', keyframe.id, keyframe.visualPrompt, undefined, shot.id)}
                      className={STYLES.button.editSmall}
                    >
                      {t('common.edit')}
                    </button>
                  </div>

                  {editingPrompt?.type === 'keyframe' && 
                   editingPrompt.id === keyframe.id && 
                   editingPrompt.shotId === shot.id ? (
                    <PromptEditor
                      value={editingPrompt.value}
                      variables={variablesFor(shot)}
                      onChange={onPromptChange}
                      onSave={onSaveEdit}
                      onCancel={onCancelEdit}
                      size="small"
                      versions={editingVersions}
                      onRollback={onRollbackVersion}
                    />
                  ) : (
                    <p className={STYLES.display.small}>
                      {keyframe.visualPrompt}
                    </p>
                  )}

                  {keyframe.imageUrl && (
                    <div className="mt-2 rounded overflow-hidden border border-[var(--border-primary)]">
                      <img 
                        src={keyframe.imageUrl} 
                        alt={t('keyframeSection.keyframeAlt', {
                          type: keyframe.type === 'start' ? t('keyframeSection.startFrame') : t('keyframeSection.endFrame'),
                        })}
                        className="max-h-52 object-contain" loading="lazy"
                      />
                    </div>
                  )}
                </div>
              ))}

              {/* Video Prompt Section */}
              {shot.interval && (
                <div className="mt-3 pt-3 border-t border-[var(--border-subtle)]">
                  <div className="bg-[var(--accent-bg)] border border-[var(--accent-border)] rounded p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className={STYLES.badge.videoPrompt}>
                            {t('keyframeSection.videoPrompt')}
                        </span>
                        <StatusBadge status={shot.interval.status || 'idle'} />
                      </div>
                      <button
                        onClick={() => {
                          const defaultPrompt = isManualVideoPrompt(shot.interval)
                            ? (shot.interval!.videoPrompt || getDefaultVideoPrompt(shot))
                            : getDefaultVideoPrompt(shot);
                          onStartEdit('video', shot.interval!.id, defaultPrompt, undefined, shot.id);
                        }}
                        className={STYLES.button.editVideo}
                      >
                        {t('common.edit')}
                      </button>
                    </div>

                    {editingPrompt?.type === 'video' && editingPrompt.shotId === shot.id ? (
                      <PromptEditor
                        value={editingPrompt.value}
                        variables={variablesFor(shot)}
                        onChange={onPromptChange}
                        onSave={onSaveEdit}
                        onCancel={onCancelEdit}
                        size="video"
                        isVideo={true}
                        versions={editingVersions}
                        onRollback={onRollbackVersion}
                      />
                    ) : (
                      <div className="space-y-2">
                        <p className={STYLES.display.small}>
                          {(isManualVideoPrompt(shot.interval) ? shot.interval.videoPrompt : undefined) || (
                            <span className="text-[var(--text-tertiary)]">
                              {getDefaultVideoPrompt(shot)}
                              <span className="block mt-1 text-[var(--warning)]">
                                {t('keyframeSection.unsavedVideoPromptWarning')}
                              </span>
                            </span>
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </CollapsibleSection>
  );
};

export default KeyframeSection;
