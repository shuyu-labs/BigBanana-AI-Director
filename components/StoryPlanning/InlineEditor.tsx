import React from 'react';
import { Edit2, Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { STYLES } from './constants';

interface Props {
  isEditing: boolean;
  value: string;
  displayValue?: string;
  onEdit: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  italic?: boolean;
  showEditButton?: boolean;
  emptyText?: string;
}

const InlineEditor: React.FC<Props> = ({
  isEditing,
  value,
  displayValue,
  onEdit,
  onChange,
  onSave,
  onCancel,
  placeholder,
  rows = 6,
  mono = false,
  italic = false,
  showEditButton = true,
  emptyText,
}) => {
  const { t } = useTranslation(['storyPlanning', 'common']);
  const resolvedPlaceholder = placeholder || t('storyPlanning:inlineEditor.placeholder');
  const resolvedEmptyText = emptyText || t('storyPlanning:inlineEditor.empty');

  if (isEditing) {
    return (
      <div className="space-y-2">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${STYLES.editor.textarea} ${mono ? STYLES.editor.mono : ''} ${italic ? STYLES.editor.serif : ''}`}
          rows={rows}
          placeholder={resolvedPlaceholder}
          autoFocus
        />
        <div className="flex gap-2">
          <button
            onClick={onSave}
            className="px-3 py-1.5 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] text-xs font-bold rounded flex items-center gap-1 hover:bg-[var(--btn-primary-hover)] transition-colors"
          >
            <Check className="w-3 h-3" />
            {t('common:actions.save')}
          </button>
          <button
            onClick={onCancel}
            className="px-3 py-1.5 bg-[var(--bg-hover)] text-[var(--text-tertiary)] text-xs font-bold rounded flex items-center gap-1 hover:bg-[var(--border-secondary)] transition-colors"
          >
            <X className="w-3 h-3" />
            {t('common:actions.cancel')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 group">
      <p className={`flex-1 min-w-0 whitespace-pre-wrap break-words text-[11px] text-[var(--text-tertiary)] leading-relaxed ${mono ? 'font-mono' : ''} ${italic ? 'font-serif italic' : ''} ${!displayValue && !value ? 'text-[var(--text-muted)]' : ''}`}>
        {displayValue || value || resolvedEmptyText}
      </p>
      {showEditButton && (
        <button
          onClick={onEdit}
          className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-[var(--bg-hover)] rounded flex-shrink-0"
          title={t('storyPlanning:inlineEditor.editTitle')}
        >
          <Edit2 className="w-3 h-3 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" />
        </button>
      )}
    </div>
  );
};

export default InlineEditor;
