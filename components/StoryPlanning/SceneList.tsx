import React from 'react';
import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Scene } from '../../core/types';

interface Props {
  scenes: Scene[];
}

const SceneList: React.FC<Props> = ({ scenes }) => {
  const { t } = useTranslation('storyPlanning');

  return (
    <section>
      <h3 className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-4 flex items-center gap-2">
        <MapPin className="w-3 h-3" /> {t('sceneList.title')}
      </h3>
      <div className="space-y-1">
        {scenes.map((scene) => (
          <div key={scene.id} className="flex items-center gap-3 text-xs text-[var(--text-tertiary)] group cursor-default p-2 rounded hover:bg-[var(--nav-hover-bg)] transition-colors">
            <div className="w-1.5 h-1.5 bg-[var(--border-secondary)] rounded-full group-hover:bg-[var(--text-tertiary)] transition-colors"></div>
            <span className="truncate group-hover:text-[var(--text-secondary)]">{scene.location}</span>
          </div>
        ))}
      </div>
    </section>
  );
};

export default SceneList;
