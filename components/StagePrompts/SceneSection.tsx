import React from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin } from 'lucide-react';
import { Scene, PromptVersion } from '../../core/types';
import { EditingPrompt, STYLES } from './constants';
import CollapsibleSection from './CollapsibleSection';
import PromptEditor from './PromptEditor';

interface Props {
  scenes: Scene[];
  isExpanded: boolean;
  onToggle: () => void;
  editingPrompt: EditingPrompt;
  editingVersions: PromptVersion[];
  onStartEdit: (type: 'scene', id: string, value: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onPromptChange: (value: string) => void;
  onRollbackVersion: (versionId: string) => void;
}

const SceneSection: React.FC<Props> = ({
  scenes,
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
  if (scenes.length === 0) return null;

  return (
    <CollapsibleSection
      title={t('sections.scenes')}
      icon={<MapPin className="w-5 h-5" />}
      count={scenes.length}
      isExpanded={isExpanded}
      onToggle={onToggle}
    >
      {scenes.map(scene => (
        <div key={scene.id} className={STYLES.card.base}>
          <div className="flex items-start justify-between mb-3">
            <div>
              <h3 className="text-lg font-bold text-[var(--text-primary)] mb-1">{scene.location}</h3>
              <p className="text-sm text-[var(--text-tertiary)]">
                {scene.time} · {scene.atmosphere}
              </p>
            </div>
            <button
              onClick={() => onStartEdit('scene', scene.id, scene.visualPrompt || '')}
              className={STYLES.button.edit}
            >
              {t('common.edit')}
            </button>
          </div>

          {editingPrompt?.type === 'scene' && editingPrompt.id === scene.id ? (
            <PromptEditor
              value={editingPrompt.value}
              onChange={onPromptChange}
              onSave={onSaveEdit}
              onCancel={onCancelEdit}
              size="large"
              versions={editingVersions}
              onRollback={onRollbackVersion}
            />
          ) : (
            <p className={STYLES.display.base}>
              {scene.visualPrompt || t('common.notSetPrompt')}
            </p>
          )}
        </div>
      ))}
    </CollapsibleSection>
  );
};

export default SceneSection;
