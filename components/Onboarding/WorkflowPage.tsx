import React from 'react';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { USER_MANUAL_URL } from '../../constants/links';
import { Button } from '../ui';
import FirstUseDialog from './FirstUseDialog';

export default function WorkflowPage({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const { t } = useTranslation('onboarding');
  const steps = t('workflow.steps', { returnObjects: true }) as Array<{ title: string; description: string }>;
  return (
    <FirstUseDialog
      title={t('workflow.title')}
      onClose={onClose}
      closeLabel={t('closeGuide')}
      footer={(
        <>
          <a href={USER_MANUAL_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 text-[var(--accent-text)] hover:underline">
            {t('apiKey.tutorial')} <ExternalLink className="h-4 w-4" />
          </a>
          <Button size="lg" className="!h-auto min-h-10 max-w-full py-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={onBack}>
            {t('workflow.back')}
          </Button>
        </>
      )}
    >
      <ol className="divide-y divide-[var(--border-primary)]">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4 py-3">
            <span aria-hidden className="font-mono text-sm text-[var(--accent-text)]">0{index + 1}</span>
            <div>
              <h3 className="text-sm font-semibold">{step.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </FirstUseDialog>
  );
}
