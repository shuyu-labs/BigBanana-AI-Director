import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, RotateCcw, Pencil } from 'lucide-react';
import type {
  PromptTemplateConfig,
  PromptTemplateOverrides,
} from '../../core/types';
import {
  getDefaultPromptTemplateValue,
  getPromptTemplateCategoryLabel,
  getPromptTemplateValueByPath,
  hasPromptTemplateOverride,
  PROMPT_TEMPLATE_FIELD_DEFINITIONS,
  PromptTemplateCategory,
  PromptTemplatePath,
  removePromptTemplateOverride,
  sanitizePromptTemplateOverrides,
  setPromptTemplateOverride,
} from '../../services/promptTemplateService';
import CollapsibleSection from './CollapsibleSection';
import PromptReview, { PreviewVariables } from './PromptReview';
import { useAlert } from '../GlobalAlert';

interface Props {
  variables: PreviewVariables;
  shotCount: number;
  templateConfig: PromptTemplateConfig;
  templateOverrides?: PromptTemplateOverrides;
  visiblePaths: Set<PromptTemplatePath>;
  isExpanded: boolean;
  onToggle: () => void;
  onUpdateOverrides: (overrides?: PromptTemplateOverrides) => void;
}

const CATEGORY_ORDER: PromptTemplateCategory[] = ['storyboard', 'keyframe', 'nineGrid', 'video'];

const TemplateSection: React.FC<Props> = ({
  variables,
  shotCount,
  templateConfig,
  templateOverrides,
  visiblePaths,
  isExpanded,
  onToggle,
  onUpdateOverrides,
}) => {
  const { t } = useTranslation('stagePrompts');
  const { showAlert } = useAlert();
  const scope = t('review.templateScope', { count: shotCount });
  const confirm = (action: () => void) => showAlert(scope, {
    type: 'warning', showCancel: true, onConfirm: action, confirmText: t('review.confirm'),
  });
  const [editingPath, setEditingPath] = useState<PromptTemplatePath | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const filteredFields = useMemo(
    () => PROMPT_TEMPLATE_FIELD_DEFINITIONS.filter((field) => visiblePaths.has(field.path)),
    [visiblePaths]
  );

  const groupedFields = useMemo(
    () =>
      CATEGORY_ORDER.map((category) => ({
        category,
        items: filteredFields.filter((field) => field.category === category),
      })).filter((group) => group.items.length > 0),
    [filteredFields]
  );

  const hasAnyOverride = !!sanitizePromptTemplateOverrides(templateOverrides);

  const handleStartEdit = (path: PromptTemplatePath) => {
    setEditingPath(path);
    setDraftValue(getPromptTemplateValueByPath(templateConfig, path));
  };

  const handleSaveEdit = () => {
    if (!editingPath) return;
    const defaultValue = getDefaultPromptTemplateValue(editingPath);
    const nextOverrides = draftValue === defaultValue
      ? removePromptTemplateOverride(templateOverrides, editingPath)
      : setPromptTemplateOverride(templateOverrides, editingPath, draftValue);
    onUpdateOverrides(nextOverrides);
    setEditingPath(null);
    setDraftValue('');
  };

  const handleCancelEdit = () => {
    setEditingPath(null);
    setDraftValue('');
  };

  const handleRestoreOne = (path: PromptTemplatePath) => {
    onUpdateOverrides(removePromptTemplateOverride(templateOverrides, path));
    if (editingPath === path) {
      handleCancelEdit();
    }
  };

  const handleRestoreAll = () => {
    onUpdateOverrides(undefined);
    handleCancelEdit();
  };

  return (
    <CollapsibleSection
      title={t('sections.templates')}
      icon={<SlidersHorizontal className="w-5 h-5" />}
      count={filteredFields.length}
      isExpanded={isExpanded}
      onToggle={onToggle}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2">
        <p className="min-w-0 text-xs leading-relaxed text-[var(--text-tertiary)]">
          {scope}
        </p>
        <button
          type="button"
          onClick={() => confirm(handleRestoreAll)}
          disabled={!hasAnyOverride}
          title={t('templateSection.restoreAllHint', { defaultValue: '把本区全部自定义项还原为内置默认值' })}
          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded border border-[var(--warning-border)] px-2.5 text-xs text-[var(--warning-text)] transition-colors hover:bg-[var(--warning-bg)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          {t('templateSection.restoreAllDefaults')}
        </button>
      </div>

      {groupedFields.length === 0 && (
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-4 py-6 text-sm text-[var(--text-tertiary)] text-center">
          {t('templateSection.noMatches')}
        </div>
      )}

      {groupedFields.map((group) => (
        <div key={group.category} className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {t(`templateCategories.${group.category}`, {
              defaultValue: getPromptTemplateCategoryLabel(group.category),
            })}
          </div>

          {group.items.map((field) => {
            const currentValue = getPromptTemplateValueByPath(templateConfig, field.path);
            const isOverridden = hasPromptTemplateOverride(templateOverrides, field.path);
            const isEditing = editingPath === field.path;
            const fieldKey = field.path.replace(/\./g, '_');

            return (
              <div
                key={field.path}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                        {t(`templateFields.${fieldKey}.title`, { defaultValue: field.title })}
                      </h4>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-[11px] leading-4 ${
                          isOverridden
                            ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                            : 'border-[var(--border-primary)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                        }`}
                      >
                          {isOverridden ? t('templateSection.custom') : t('templateSection.default')}
                      </span>
                    </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-tertiary)]">
                        {t(`templateFields.${fieldKey}.description`, { defaultValue: field.description })}
                      </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(field.path)}
                      className="inline-flex min-h-8 items-center gap-1 rounded border border-[var(--accent-border)] px-2.5 text-xs text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-bg)]"
                    >
                      <Pencil className="w-3 h-3" aria-hidden="true" />
                      {t('common.edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => confirm(() => handleRestoreOne(field.path))}
                      disabled={!isOverridden}
                      title={t('templateSection.restoreOneHint', { defaultValue: '仅恢复本条为内置默认值' })}
                      className="inline-flex min-h-8 items-center rounded border border-[var(--warning-border)] px-2.5 text-xs text-[var(--warning-text)] transition-colors hover:bg-[var(--warning-bg)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {t('templateSection.restoreOne', { defaultValue: '恢复本条' })}
                    </button>
                  </div>
                </div>

                {field.placeholders.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {field.placeholders.map((placeholder) => (
                      <span
                        key={placeholder}
                        className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-base)] border border-[var(--border-primary)] text-[var(--text-muted)]"
                      >
                        {'{'}{placeholder}{'}'}
                      </span>
                    ))}
                  </div>
                )}

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      value={draftValue}
                      onChange={(e) => setDraftValue(e.target.value)}
                      className="w-full min-h-[180px] bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-primary)] rounded-md p-2 text-xs font-mono focus:outline-none focus:border-[var(--accent)]"
                    />
                    <PromptReview before={currentValue} after={draftValue} variables={variables} />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => confirm(handleSaveEdit)}
                        className="text-xs px-3 py-1.5 rounded bg-[var(--accent)] text-[var(--accent-on)] hover:bg-[var(--accent-hover)]"
                      >
                        {t('common.save')}
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelEdit}
                        className="text-xs px-3 py-1.5 rounded border border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--border-secondary)]"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <pre className="max-h-44 overflow-auto whitespace-pre-wrap text-xs font-mono text-[var(--text-tertiary)] bg-[var(--bg-base)] border border-[var(--border-primary)] rounded-md p-2">
                    {currentValue}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </CollapsibleSection>
  );
};

export default TemplateSection;
