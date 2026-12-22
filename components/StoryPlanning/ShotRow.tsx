import React from 'react';
import { Aperture, Edit2, Check, X, UserPlus, Trash2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Shot, ScriptData } from '../../core/types';
import InlineEditor from './InlineEditor';
import { STYLES } from './constants';
import { getShotDisplayLabel } from '../../services/storyboardIdUtils';

interface Props {
  shot: Shot;
  shotNumber: number;
  scriptData?: ScriptData;
  editingShotId: string | null;
  editingShotPrompt: string;
  editingShotCharactersId: string | null;
  editingShotActionId: string | null;
  editingShotActionText: string;
  editingShotDialogueText: string;
  onEditPrompt: (shotId: string, prompt: string) => void;
  onSavePrompt: () => void;
  onCancelPrompt: () => void;
  onEditCharacters: (shotId: string) => void;
  onAddCharacter: (shotId: string, charId: string) => void;
  onRemoveCharacter: (shotId: string, charId: string) => void;
  onCloseCharactersEdit: () => void;
  onEditAction: (shotId: string, action: string, dialogue: string) => void;
  onSaveAction: () => void;
  onCancelAction: () => void;
  onAddSubShot: (shotId: string) => void;
  onDeleteShot: (shotId: string) => void;
}

const ShotRow: React.FC<Props> = ({
  shot,
  shotNumber,
  scriptData,
  editingShotId,
  editingShotPrompt,
  editingShotCharactersId,
  editingShotActionId,
  editingShotActionText,
  editingShotDialogueText,
  onEditPrompt,
  onSavePrompt,
  onCancelPrompt,
  onEditCharacters,
  onAddCharacter,
  onRemoveCharacter,
  onCloseCharactersEdit,
  onEditAction,
  onSaveAction,
  onCancelAction,
  onAddSubShot,
  onDeleteShot,
}) => {
  const { t } = useTranslation(['storyPlanning', 'common']);
  const getShotDisplayNumber = () => getShotDisplayLabel(shot.id, shotNumber - 1);

  return (
    <div className="group bg-[var(--bg-base)] hover:bg-[var(--bg-primary)] transition-colors p-8 flex gap-8">
      <div className="w-32 flex-shrink-0 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 text-xs font-mono text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-colors">
          <span>{getShotDisplayNumber()}</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onAddSubShot(shot.id)}
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all opacity-0 group-hover:opacity-100"
              title={t('storyPlanning:shotRow.addSubShot')}
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              onClick={() => onDeleteShot(shot.id)}
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--error)] hover:bg-[var(--error)]/10 transition-all opacity-0 group-hover:opacity-100"
              title={t('storyPlanning:shotRow.deleteShot')}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="px-2 py-1 bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-mono text-[var(--text-tertiary)] uppercase text-center rounded">
            {shot.shotSize || 'MED'}
          </div>
          <div className="px-2 py-1 bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-mono text-[var(--text-tertiary)] uppercase text-center rounded">
            {shot.cameraMovement}
          </div>
        </div>
      </div>

      <div className="flex-1 min-w-0 space-y-4">
        {editingShotActionId === shot.id ? (
          <div className="space-y-3 p-4 bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-lg">
            <div className="space-y-2">
              <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
                {t('storyPlanning:shotRow.actionDescription')}
              </label>
              <textarea
                value={editingShotActionText}
                onChange={(e) => onEditAction(shot.id, e.target.value, editingShotDialogueText)}
                className={STYLES.editor.textarea}
                rows={6}
                placeholder={t('storyPlanning:shotRow.actionPlaceholder')}
              />
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
                {t('storyPlanning:shotRow.dialogueOptional')}
              </label>
              <textarea
                value={editingShotDialogueText}
                onChange={(e) => onEditAction(shot.id, editingShotActionText, e.target.value)}
                className={`${STYLES.editor.textarea} ${STYLES.editor.serif}`}
                rows={4}
                placeholder={t('storyPlanning:shotRow.dialoguePlaceholder')}
              />
            </div>

            <div className="flex gap-2 pt-2 border-t border-[var(--border-primary)]">
              <button onClick={onSaveAction} className="px-3 py-1.5 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] text-xs font-bold rounded flex items-center gap-1 hover:bg-[var(--btn-primary-hover)] transition-colors">
                <Check className="w-3 h-3" />
                {t('common:actions.save')}
              </button>
              <button onClick={onCancelAction} className="px-3 py-1.5 bg-[var(--bg-hover)] text-[var(--text-tertiary)] text-xs font-bold rounded flex items-center gap-1 hover:bg-[var(--border-secondary)] transition-colors">
                <X className="w-3 h-3" />
                {t('common:actions.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <div className="relative group/action">
            <div className="flex items-start gap-2">
              <p className="text-[var(--text-secondary)] text-sm leading-7 font-medium max-w-2xl flex-1">
                {shot.actionSummary}
              </p>
              <button
                onClick={() => onEditAction(shot.id, shot.actionSummary, shot.dialogue || '')}
                className="opacity-0 group-hover/action:opacity-100 transition-opacity p-1.5 hover:bg-[var(--bg-hover)] rounded flex-shrink-0"
                title={t('storyPlanning:shotRow.editActionAndDialogue')}
              >
                <Edit2 className="w-3.5 h-3.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" />
              </button>
            </div>

            {shot.dialogue && (
              <div className="pl-6 border-l-2 border-[var(--border-primary)] group-hover:border-[var(--border-secondary)] transition-colors py-1 mt-3">
                <p className="text-[var(--text-tertiary)] font-serif italic text-sm">"{shot.dialogue}"</p>
              </div>
            )}
          </div>
        )}

        <div className="pt-2">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest">
              {t('storyPlanning:shotRow.characters')}
            </span>
            <button
              onClick={() => onEditCharacters(shot.id)}
              className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-[var(--bg-hover)] rounded"
              title={t('storyPlanning:shotRow.editCharacterList')}
            >
              <Edit2 className="w-3 h-3 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" />
            </button>
          </div>

          {editingShotCharactersId === shot.id ? (
            <div className="space-y-3 p-3 bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-lg">
              <div className="space-y-2">
                <div className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-wider">
                  {t('storyPlanning:shotRow.currentCharacters')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {shot.characters.length === 0 ? (
                    <span className="text-xs text-[var(--text-muted)] italic">{t('storyPlanning:shotRow.noCharacters')}</span>
                  ) : (
                    shot.characters.map((characterId) => {
                      const character = scriptData?.characters.find((item) => item.id === characterId);
                      return character ? (
                        <div key={characterId} className="flex items-center gap-1 text-[11px] uppercase font-bold tracking-wider text-[var(--text-secondary)] border border-[var(--border-secondary)] px-2 py-1 rounded-md bg-[var(--bg-elevated)]">
                          <span>{character.name}</span>
                          <button
                            onClick={() => onRemoveCharacter(shot.id, characterId)}
                            className="ml-1 hover:text-[var(--error-text)] transition-colors"
                            title={t('storyPlanning:shotRow.removeCharacter')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : null;
                    })
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-wider">
                  {t('storyPlanning:shotRow.addCharacters')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {scriptData?.characters
                    .filter((character) => !shot.characters.includes(character.id))
                    .map((character) => (
                      <button
                        key={character.id}
                        onClick={() => onAddCharacter(shot.id, character.id)}
                        className="flex items-center gap-1 text-[11px] uppercase font-bold tracking-wider text-[var(--text-tertiary)] border border-[var(--border-primary)] px-2 py-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors"
                        title={t('storyPlanning:shotRow.addCharacter')}
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>{character.name}</span>
                      </button>
                    ))}
                  {scriptData?.characters.filter((character) => !shot.characters.includes(character.id)).length === 0 && (
                    <span className="text-xs text-[var(--text-muted)] italic">{t('storyPlanning:shotRow.allCharactersAdded')}</span>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-primary)]">
                <button
                  onClick={onCloseCharactersEdit}
                  className="px-3 py-1.5 bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-bold rounded flex items-center gap-1 hover:bg-[var(--border-secondary)] transition-colors"
                >
                  <Check className="w-3 h-3" />
                  {t('common:actions.done')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 opacity-50 group-hover:opacity-100 transition-opacity">
              {shot.characters.length === 0 ? (
                <span className="text-[11px] text-[var(--text-muted)] italic">{t('storyPlanning:shotRow.noCharacters')}</span>
              ) : (
                shot.characters.map((characterId) => {
                  const character = scriptData?.characters.find((item) => item.id === characterId);
                  return character ? (
                    <span key={characterId} className="text-[11px] uppercase font-bold tracking-wider text-[var(--text-tertiary)] border border-[var(--border-primary)] px-2 py-0.5 rounded-full bg-[var(--bg-elevated)]">
                      {character.name}
                    </span>
                  ) : null;
                })
              )}
            </div>
          )}
        </div>

        <div className="xl:hidden pt-4 border-t border-[var(--border-subtle)]">
          <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2 flex items-center gap-2 justify-between">
            <span className="flex items-center gap-2">
              <Aperture className="w-3 h-3" /> {t('storyPlanning:shotRow.visualPrompt')}
            </span>
            {editingShotId !== shot.id && (
              <button
                onClick={() => onEditPrompt(shot.id, shot.keyframes[0]?.visualPrompt || '')}
                className="p-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] rounded transition-colors"
                title={t('storyPlanning:shotRow.editPrompt')}
              >
                <Edit2 className="w-3 h-3 text-[var(--text-tertiary)]" />
              </button>
            )}
          </div>
          <InlineEditor
            isEditing={editingShotId === shot.id}
            value={editingShotId === shot.id ? editingShotPrompt : shot.keyframes[0]?.visualPrompt || ''}
            onEdit={() => onEditPrompt(shot.id, shot.keyframes[0]?.visualPrompt || '')}
            onChange={(value) => onEditPrompt(shot.id, value)}
            onSave={onSavePrompt}
            onCancel={onCancelPrompt}
            placeholder={t('storyPlanning:shotRow.visualPromptPlaceholder')}
            rows={6}
            mono={true}
            showEditButton={false}
          />
        </div>
      </div>

      <div className="w-64 hidden xl:block pl-6 border-l border-[var(--border-subtle)]">
        <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2 flex items-center gap-2 justify-between">
          <span className="flex items-center gap-2">
            <Aperture className="w-3 h-3" /> {t('storyPlanning:shotRow.visualPrompt')}
          </span>
          {editingShotId !== shot.id && (
            <button
              onClick={() => onEditPrompt(shot.id, shot.keyframes[0]?.visualPrompt || '')}
              className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-[var(--bg-hover)] rounded"
              title={t('storyPlanning:shotRow.editPrompt')}
            >
              <Edit2 className="w-3 h-3 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" />
            </button>
          )}
        </div>
        <InlineEditor
          isEditing={editingShotId === shot.id}
          value={editingShotId === shot.id ? editingShotPrompt : shot.keyframes[0]?.visualPrompt || ''}
          onEdit={() => onEditPrompt(shot.id, shot.keyframes[0]?.visualPrompt || '')}
          onChange={(value) => onEditPrompt(shot.id, value)}
          onSave={onSavePrompt}
          onCancel={onCancelPrompt}
          placeholder={t('storyPlanning:shotRow.visualPromptPlaceholder')}
          rows={8}
          mono={true}
          showEditButton={false}
        />
      </div>
    </div>
  );
};

export default ShotRow;
