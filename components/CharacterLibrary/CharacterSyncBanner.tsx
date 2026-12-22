import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { EpisodeCharacterRef, Character } from '../../core/types';

interface Props {
  outdatedRefs: EpisodeCharacterRef[];
  characterLibrary: Character[];
  onSyncAll: () => void;
  onSyncOne: (characterId: string) => void;
}

const CharacterSyncBanner: React.FC<Props> = ({ outdatedRefs, characterLibrary, onSyncAll, onSyncOne }) => {
  const { t, i18n } = useTranslation('characterLibrary');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  if (outdatedRefs.length === 0) return null;

  const charNames = outdatedRefs.map(ref => {
    const c = characterLibrary.find(ch => ch.id === ref.characterId);
    return c?.name || ref.characterId;
  });
  const nameSeparator = i18n.language.startsWith('zh') ? '、' : ', ';

  return (
    <div className="mx-4 mt-4 px-4 py-3 rounded-lg bg-[var(--accent-bg)] border border-[var(--accent-border)]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--accent-text)] flex-shrink-0" />
          <div>
            <span className="text-xs font-medium text-[var(--accent-text)]">{tt('{{count}} 个角色有更新可用', { count: outdatedRefs.length })}</span>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{charNames.join(nameSeparator)}</p>
          </div>
        </div>
        <button onClick={onSyncAll} className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent-bg-hover)] hover:bg-[var(--accent-border)] text-[var(--accent-text)] text-[11px] font-bold uppercase tracking-widest rounded transition-colors">
          <RefreshCw className="w-3 h-3" />{tt('全部同步')}
        </button>
      </div>
    </div>
  );
};

export default CharacterSyncBanner;
