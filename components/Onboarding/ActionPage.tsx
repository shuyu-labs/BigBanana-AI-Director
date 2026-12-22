import React from 'react';
import { ChevronRight, FileText, Play, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui';
import FirstUseDialog from './FirstUseDialog';
import { SAMPLE_POSTER, type QuickStartOption } from './constants';

interface Props {
  onClose: () => void;
  onQuickStart: (option: QuickStartOption) => void;
  onGuide: () => void;
  onSetup: () => void;
}

export default function ActionPage({ onClose, onQuickStart, onGuide, onSetup }: Props) {
  const { t } = useTranslation('onboarding');
  return (
    <FirstUseDialog
      title={t('action.title')}
      onClose={onClose}
      closeLabel={t('closeGuide')}
      footer={(
        <>
          <button type="button" onClick={onClose} className="min-h-10 text-[var(--text-secondary)] hover:underline">
            {t('skip')}
          </button>
          <Button
            variant="accent"
            size="lg"
            leftIcon={<Plus className="h-4 w-4" />}
            className="!h-auto min-h-11 max-w-full py-2 focus-visible:ring-2 focus-visible:ring-[var(--accent-text)]"
            onClick={() => onQuickStart('create')}
          >
            {t('action.primary')}
          </Button>
        </>
      )}
    >
      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{t('action.description')}</p>
      <div className="my-4 divide-y divide-[var(--border-primary)] border-y border-[var(--border-primary)]">
        {(['script', 'example'] as const).map((option) => (
          <button
            type="button"
            key={option}
            onClick={() => onQuickStart(option)}
            className="group flex w-full items-center gap-3 rounded-md py-4 text-left transition-colors hover:bg-[var(--bg-sunken)]"
          >
            <span className="relative grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--accent-bg)] text-[var(--accent-text)]">
              {option === 'script' ? <FileText className="h-5 w-5" aria-hidden /> : (
                <>
                  <img src={SAMPLE_POSTER} alt="" className="absolute inset-0 h-full w-full object-cover brightness-75" />
                  <Play aria-hidden className="relative h-4 w-4 fill-current text-white" />
                </>
              )}
            </span>
            <span className="flex-1">
              <span className="block text-sm font-semibold">{t(`action.${option}.title`)}</span>
              <span className="mt-1 block text-xs leading-5 text-[var(--text-tertiary)]">{t(`action.${option}.description`)}</span>
            </span>
            <ChevronRight aria-hidden className="mr-1 h-4 w-4 shrink-0 text-[var(--text-muted)] motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 text-sm text-[var(--accent-text)]">
        <button type="button" className="min-h-9 hover:underline" onClick={onGuide}>{t('action.guide')}</button>
        <button type="button" className="min-h-9 hover:underline" onClick={onSetup}>{t('action.setup')}</button>
      </div>
    </FirstUseDialog>
  );
}
