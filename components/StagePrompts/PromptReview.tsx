import React from 'react';
import { useTranslation } from 'react-i18next';
import { renderPromptTemplate } from '../../services/promptTemplateService';

export type PreviewVariables = Parameters<typeof renderPromptTemplate>[1];

interface Props {
  before: string;
  after: string;
  variables?: PreviewVariables;
  onApply?: (value: string) => void;
}

export default function PromptReview({ before, after, variables, onApply }: Props) {
  const { t } = useTranslation('stagePrompts');
  const preview = variables && renderPromptTemplate(after, variables);
  let start = 0;
  let suffix = 0;
  const length = Math.min(before.length, after.length);
  while (start < length && before[start] === after[start]) start++;
  while (suffix < length - start && before.at(-suffix - 1) === after.at(-suffix - 1)) suffix++;
  return (
    <>
      {before !== after && <div className="grid sm:grid-cols-2 gap-2 text-xs text-[var(--text-secondary)]">
        {[before, after].map((value, index) => (
          <div key={index} className="min-w-0 rounded-md bg-[var(--bg-base)] p-3">
            <strong>{t(index ? 'review.after' : 'review.before')}</strong>
            <p className="mt-1 break-words whitespace-pre-wrap leading-5 max-h-36 overflow-auto">
              {start > 40 ? '…' : ''}{value.slice(Math.max(0, start - 40), start)}
              <mark className={index ? 'bg-[var(--accent-bg)] text-[var(--accent-text)]' : 'bg-[var(--error-bg)] text-[var(--error-text)] line-through'}>
                {value.slice(start, value.length - suffix)}
              </mark>
              {value.slice(value.length - suffix, value.length - suffix + 40)}{suffix > 40 ? '…' : ''}
            </p>
          </div>
        ))}
      </div>}
      {preview && preview !== after && <details className="text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer text-[var(--accent-text)] leading-9">{t('review.preview')}</summary>
        <p className="max-h-52 overflow-auto whitespace-pre-wrap break-words leading-5">{preview}</p>
        {onApply && <button type="button" className="min-h-9 underline" onClick={() => onApply(preview)}>{t('review.use')}</button>}
      </details>}
    </>
  );
}
