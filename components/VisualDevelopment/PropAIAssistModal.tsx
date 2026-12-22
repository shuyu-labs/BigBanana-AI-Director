import React, { useEffect, useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Prop } from '../../core/types';

interface PropAIAssistModalProps {
  prop: Prop;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (inputText: string) => void | Promise<void>;
}

const PropAIAssistModal: React.FC<PropAIAssistModalProps> = ({
  prop,
  isSubmitting,
  onClose,
  onSubmit,
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const [inputText, setInputText] = useState('');

  useEffect(() => {
    setInputText('');
  }, [prop.id]);

  const handleSubmit = () => {
    const next = inputText.trim();
    if (!next || isSubmitting) return;
    void onSubmit(next);
  };

  return (
    <div
      className="absolute inset-0 z-40 bg-[var(--bg-base)]/90 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-2xl shadow-2xl overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="h-16 px-6 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">{t('visualDevelopment:propAiAssist.title')}</h3>
              <p className="text-[11px] text-[var(--text-tertiary)] font-mono uppercase tracking-widest">
                Name / Type / Description / Prompt
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            disabled={isSubmitting}
            className="p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded-full transition-colors disabled:opacity-40"
            title={t('visualDevelopment:propAiAssist.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-base)]/40 p-4">
            <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)] mb-2">
              {t('visualDevelopment:propAiAssist.currentProp')}
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)]">
              {prop.name || t('visualDevelopment:propAiAssist.unnamedProp')}
            </div>
            <p className="mt-2 text-xs text-[var(--text-tertiary)] leading-relaxed">
              {t('visualDevelopment:propAiAssist.description')}
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
              {t('visualDevelopment:propAiAssist.inputLabel')}
            </label>
            <textarea
              value={inputText}
              onChange={(event) => setInputText(event.target.value)}
              placeholder={t('visualDevelopment:propAiAssist.placeholder')}
              rows={8}
              autoFocus
              className="w-full bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded-xl px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
            />
          </div>

          <div className="rounded-xl border border-dashed border-[var(--border-primary)] bg-[var(--bg-base)]/30 p-4 text-xs text-[var(--text-tertiary)] leading-relaxed">
            {t('visualDevelopment:propAiAssist.hint')}
          </div>

          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              onClick={handleSubmit}
              disabled={isSubmitting || !inputText.trim()}
              className="px-4 py-2 rounded-lg bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors font-medium inline-flex items-center gap-2 disabled:opacity-40"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {isSubmitting ? t('visualDevelopment:propAiAssist.submitting') : t('visualDevelopment:propAiAssist.submit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PropAIAssistModal;
