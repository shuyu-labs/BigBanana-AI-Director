import React, { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { verifyApiKey } from '../../services/aiService';
import { USER_MANUAL_URL } from '../../constants/links';
import { Button } from '../ui';
import FirstUseDialog from './FirstUseDialog';

interface Props {
  currentApiKey: string;
  onSaveApiKey?: (key: string) => void;
  onBack: () => void;
  onClose: () => void;
  onExample: () => void;
  onOpenAccountCenter: () => void;
}

export default function ApiKeyPage({ currentApiKey, onSaveApiKey, onBack, onClose, onExample, onOpenAccountCenter }: Props) {
  const { t } = useTranslation('onboarding');
  const [inputKey, setInputKey] = useState(currentApiKey);
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const mounted = useRef(false);
  const formId = useId();

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (verifying) return;
    const key = inputKey.trim();
    if (!key) {
      setError(t('apiKey.emptyError'));
      return;
    }
    setError('');
    setVerifying(true);
    try {
      const result = await verifyApiKey(key);
      if (!mounted.current) return;
      if (!result.success) {
        setError(result.message || t('apiKey.verifyFailed'));
        return;
      }
      onSaveApiKey?.(key);
      onBack();
    } catch {
      if (mounted.current) setError(t('apiKey.verifyFailed'));
    } finally {
      if (mounted.current) setVerifying(false);
    }
  };

  return (
    <FirstUseDialog
      title={t('apiKey.title')}
      closeLabel={t('closeGuide')}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="min-h-10 text-[var(--text-secondary)] hover:underline" onClick={onBack}>
            {t('apiKey.skip')}
          </button>
          <button type="button" className="min-h-10 font-medium text-[var(--accent-text)] hover:underline" onClick={onExample}>
            {t('apiKey.example')}
          </button>
          <Button type="submit" size="lg" form={formId} loading={verifying} className="!h-auto min-h-10 max-w-full py-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
            {verifying ? t('apiKey.verifying') : t('apiKey.verifyAndContinue')}
          </Button>
        </>
      )}
    >
      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{t('apiKey.description')}</p>
      <button type="button" className="mt-2 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--accent-text)] hover:underline" onClick={onOpenAccountCenter}>
        {t('apiKey.openAccount')} <ExternalLink className="h-4 w-4" aria-hidden />
      </button>
      <form id={formId} onSubmit={verify} className="mt-3 border-t border-[var(--border-primary)] pt-4">
        <label className="block text-sm font-medium">
          {t('apiKey.existingKey')}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={inputKey}
            disabled={verifying}
            onChange={(event) => { setInputKey(event.target.value); setError(''); }}
            placeholder={t('apiKey.inputPlaceholder')}
            aria-invalid={!!error}
            aria-describedby={error ? `${formId}-error` : undefined}
            className="mt-2 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-primary)] px-3 py-3 text-base focus:border-[var(--accent-text)]"
          />
        </label>
        {error && <p id={`${formId}-error`} role="alert" className="mt-2 break-words text-sm text-[var(--error-text)]">{error}</p>}
      </form>
      <div className="mt-2 flex flex-wrap gap-x-5 text-sm text-[var(--text-secondary)]">
        <a href="https://api.antsk.cn" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 hover:underline">
          {t('apiKey.site')} <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
        <a href={USER_MANUAL_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 hover:underline">
          {t('apiKey.tutorial')} <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </div>
    </FirstUseDialog>
  );
}
