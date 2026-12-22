import React, { useId } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface Props {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  onClose: () => void;
  closeLabel?: string;
  busy?: boolean;
  wide?: boolean;
}

export default function FirstUseDialog({ title, children, footer, onClose, closeLabel, busy, wide }: Props) {
  const { t } = useTranslation('common');
  const titleId = useId();
  const ref = useDialogFocus<HTMLDivElement>(true, {
    onEscape: onClose, escapeEnabled: !busy, fallbackFocus: '[data-first-use-return]:not(:disabled), .workflow-nav__item[aria-current]',
  });

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[var(--overlay-medium)] p-4 backdrop-blur-sm"
      onClick={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        className={`flex max-h-[calc(100dvh-32px)] w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} flex-col overflow-hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-xl outline-none`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-4 sm:px-7">
          <h2 id={titleId} className="text-xl font-semibold leading-tight tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel || t('actions.close')}
            className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 pt-1 sm:px-7">
          {children}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-[var(--border-primary)] bg-[var(--bg-sunken)] px-5 py-3 text-sm sm:px-7">
          {footer}
        </footer>
      </div>
    </div>
  );
}
