import React, { useEffect, useId, useState } from 'react';
import { Check, CircleAlert, FileText, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface AgreementSection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
}

interface CreatorServiceAgreementModalProps {
  open: boolean;
  onConfirm: () => void;
}

const CreatorServiceAgreementModal: React.FC<CreatorServiceAgreementModalProps> = ({
  open,
  onConfirm,
}) => {
  const { t } = useTranslation(['agreement', 'common']);
  const titleId = useId();
  const descriptionId = useId();
  const [agreed, setAgreed] = useState(false);
  const agreementSections = t('agreement:sections', { returnObjects: true }) as AgreementSection[];
  // 强制同意场景：不允许 Esc 关闭，但必须锁定焦点，避免键盘用户 Tab 到背后的页面
  const dialogRef = useDialogFocus<HTMLDivElement>(open);

  useEffect(() => {
    if (!open) return;
    setAgreed(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[240] flex items-center justify-center bg-[var(--bg-base)]/62 p-4 backdrop-blur-md sm:p-6">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-[32px] border border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--text-secondary)] shadow-[0_28px_90px_var(--btn-primary-shadow)] outline-none"
      >
        <div className="border-b border-[var(--border-subtle)] bg-[linear-gradient(135deg,var(--bg-primary)_0%,var(--bg-secondary)_100%)] px-6 py-6 sm:px-8 sm:py-7">
          <div className="flex items-start gap-4">
            <div className="mt-0.5 flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)] shadow-[inset_0_1px_0_var(--glass-border)]">
              <FileText className="h-6 w-6" />
            </div>
            <div className="min-w-0">
                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 py-1 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--accent-text)]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t('agreement:badge')}
                </div>
              <h2 id={titleId} className="text-[28px] font-light tracking-tight text-[var(--text-primary)] sm:text-[32px]">
                {t('agreement:title')}
              </h2>
              <p id={descriptionId} className="mt-2 text-sm leading-6 text-[var(--text-tertiary)]">
                {t('agreement:description')}
              </p>
              <div className="mt-3 text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Creator Service Agreement
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 pt-5 sm:px-8">
          <div className="rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm leading-6 text-[var(--warning-text)]">
            <div className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-text)]" />
              <p>
                {t('agreement:warning')}
              </p>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8">
          <div className="space-y-6">
            {agreementSections.map((section) => (
              <section
                key={section.title}
                className="rounded-[24px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-5 py-4 shadow-[inset_0_1px_0_var(--glass-border)]"
              >
                <h3 className="text-base font-semibold text-[var(--text-primary)] sm:text-[17px]">{section.title}</h3>
                {section.paragraphs?.map((paragraph) => (
                  <p key={paragraph} className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
                    {paragraph}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="mt-3 space-y-2.5 text-sm leading-7 text-[var(--text-secondary)]">
                    {section.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-3">
                        <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-primary)]/96 px-6 py-5 backdrop-blur-sm sm:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(event) => setAgreed(event.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 rounded border-[var(--border-primary)] bg-[var(--bg-primary)] accent-[var(--accent)]"
              />
              <span>
                {t('agreement:checkboxTitle')}
                <span className="block text-xs text-[var(--text-muted)]">
                  {t('agreement:checkboxHint')}
                </span>
              </span>
            </label>

            <button
              type="button"
              onClick={() => { if (agreed) onConfirm(); }}
              onKeyDown={(event) => {
                // 显式处理 Enter/Space：原生 button 在部分场景不会把 Enter 转成 click
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
                  event.preventDefault();
                  if (agreed) onConfirm();
                }
              }}
              aria-disabled={!agreed}
              className={`inline-flex min-w-[220px] items-center justify-center gap-2 rounded-full border px-5 py-3 text-sm font-semibold transition-colors duration-200 ${
                agreed
                  ? 'border-transparent bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] cursor-pointer'
                  : 'border-[var(--border-primary)] bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-not-allowed'
              }`}
            >
              <Check className="h-4 w-4" />
              {t('agreement:confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreatorServiceAgreementModal;
