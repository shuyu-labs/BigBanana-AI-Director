import React from 'react';
import { useTranslation } from 'react-i18next';
import { Save, X, History } from 'lucide-react';
import { PromptVersion } from '../../core/types';
import { lintPromptText } from '../../services/promptLintService';
import { STYLES } from './constants';
import PromptReview, { PreviewVariables } from './PromptReview';

interface Props {
  value: string;
  variables?: PreviewVariables;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  placeholder?: string;
  size?: 'large' | 'small' | 'video';
  isVideo?: boolean;
  versions?: PromptVersion[];
  onRollback?: (versionId: string) => void;
}

const PromptEditor: React.FC<Props> = ({
  value,
  variables,
  onChange,
  onSave,
  onCancel,
  placeholder,
  size = 'large',
  isVideo = false,
  versions = [],
  onRollback,
}) => {
  const { t } = useTranslation('stagePrompts');
  const [baseline, setBaseline] = React.useState(value);
  const [rollback, setRollback] = React.useState<PromptVersion>();
  const textareaClass = `${STYLES.textarea.base} ${
    size === 'large' ? STYLES.textarea.large : size === 'video' ? STYLES.textarea.video : STYLES.textarea.small
  }`;
  const sourceLabels: Record<PromptVersion['source'], string> = {
    'ai-generated': t('promptEditor.sourceLabels.ai-generated'),
    'manual-edit': t('promptEditor.sourceLabels.manual-edit'),
    rollback: t('promptEditor.sourceLabels.rollback'),
    imported: t('promptEditor.sourceLabels.imported'),
    system: t('promptEditor.sourceLabels.system'),
  };
  const resolvedPlaceholder = placeholder || t('promptEditor.placeholder');

  const saveButtonClass = isVideo
    ? STYLES.button.saveVideo
    : size === 'small'
      ? STYLES.button.saveSmall
      : STYLES.button.save;

  const cancelButtonClass = size === 'small' ? STYLES.button.cancelSmall : STYLES.button.cancel;

  const lintResult = lintPromptText(value, {
    minLength: size === 'small' ? 10 : 16,
    allowEmpty: false,
  });
  const hasBlockingError = lintResult.errorCount > 0;
  const recentVersions = [...versions].slice(-6).reverse();

  return (
    <div className="space-y-3">
      {lintResult.issues.length > 0 && (
        <div className="rounded border border-[var(--warning-border)] bg-[var(--warning-bg)]/40 px-3 py-2 space-y-1">
          {lintResult.issues.map((issue) => (
            <div
              key={issue.code}
              className={`text-[11px] ${
                issue.severity === 'error'
                  ? 'text-[var(--error-text)]'
                  : issue.severity === 'warning'
                    ? 'text-[var(--warning-text)]'
                    : 'text-[var(--text-tertiary)]'
              }`}
            >
              [{t(`promptEditor.lintSeverity.${issue.severity}`, { defaultValue: issue.severity })}] {issue.message}
            </div>
          ))}
        </div>
      )}

      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={textareaClass}
        placeholder={resolvedPlaceholder}
        autoFocus
      />
      <PromptReview before={baseline} after={value} variables={variables} onApply={onChange} />
      {rollback && onRollback && <div className="space-y-2">
        <PromptReview before={value} after={rollback.prompt} />
        <button type="button" className="text-xs font-semibold text-[var(--accent-text)] underline min-h-9" onClick={() => {
          onRollback(rollback.id);
          setBaseline(rollback.prompt);
          setRollback(undefined);
        }}>{t('review.restore')}</button>
        <button type="button" className="text-xs px-3 min-h-9" onClick={() => setRollback(undefined)}>{t('common.cancel')}</button>
      </div>}

      {recentVersions.length > 0 && onRollback && (
        <div className="rounded border border-[var(--border-primary)] bg-[var(--bg-surface)] p-2 space-y-2">
          <div className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-[var(--text-tertiary)]">
            <History className="w-3 h-3" />
            {t('promptEditor.historyTitle')}
          </div>
          <div className="space-y-1 max-h-32 overflow-auto">
            {recentVersions.map((version) => (
              <div
                key={version.id}
                className="flex items-center justify-between gap-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2 py-1"
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-secondary)] font-mono">
                    {sourceLabels[version.source]} · {new Date(version.createdAt).toLocaleString()}
                  </div>
                  {version.note && (
                    <div className="text-[11px] text-[var(--text-muted)] truncate">{version.note}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setRollback(version)}
                  disabled={version.prompt === value}
                  className="text-xs px-2 min-h-9 rounded border border-[var(--accent-border)] text-[var(--accent-text)] hover:bg-[var(--accent-bg)] disabled:opacity-50"
                >
                  {t('promptEditor.rollback')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button onClick={onSave} className={saveButtonClass} disabled={hasBlockingError}>
          <Save className="w-3 h-3" />
          {t('common.save')}
        </button>
        <button onClick={onCancel} className={cancelButtonClass}>
          <X className="w-3 h-3" />
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
};

export default PromptEditor;

