import React from 'react';
import { Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Character } from '../../core/types';
import InlineEditor from './InlineEditor';

interface Props {
  characters: Character[];
  editingCharacterId: string | null;
  editingPrompt: string;
  onEdit: (charId: string, prompt: string) => void;
  onSave: (charId: string, prompt: string) => void;
  onCancel: () => void;
}

const CharacterList: React.FC<Props> = ({
  characters,
  editingCharacterId,
  editingPrompt,
  onEdit,
  onSave,
  onCancel,
}) => {
  const { t } = useTranslation('storyPlanning');

  return (
    <section>
      <h3 className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-4 flex items-center gap-2">
        <Users className="w-3 h-3" /> {t('characterList.title')}
      </h3>
      <div className="space-y-3">
        {characters.map((character) => (
          <div key={character.id} className="group cursor-default p-3 rounded-lg hover:bg-[var(--nav-hover-bg)] transition-colors border border-transparent hover:border-[var(--border-primary)]">
            <div className="flex justify-between items-start mb-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm text-[var(--text-secondary)] font-medium group-hover:text-[var(--text-primary)]">{character.name}</span>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono">{character.gender}</span>
                </div>
                <InlineEditor
                  isEditing={editingCharacterId === character.id}
                  value={editingCharacterId === character.id ? editingPrompt : character.visualPrompt || ''}
                  displayValue={character.visualPrompt}
                  onEdit={() => onEdit(character.id, character.visualPrompt || '')}
                  onChange={(value) => onEdit(character.id, value)}
                  onSave={() => onSave(character.id, editingPrompt)}
                  onCancel={onCancel}
                  placeholder={t('characterList.promptPlaceholder')}
                  rows={6}
                  mono={true}
                  emptyText={t('characterList.emptyPrompt')}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

export default CharacterList;
