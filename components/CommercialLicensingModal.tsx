import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BUSINESS_CONTACT_EMAIL, BUSINESS_CONTACT_URL } from '../constants/links';

interface CommercialLicensingModalProps {
  open: boolean;
  onClose: () => void;
}

const CommercialLicensingModal: React.FC<CommercialLicensingModalProps> = ({ open, onClose }) => {
  const { t } = useTranslation(['projectHub', 'common']);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const plan1Included = t('projectHub:commercialModal.plan1Included', { returnObjects: true }) as string[];
  const plan1Excluded = t('projectHub:commercialModal.plan1Excluded', { returnObjects: true }) as string[];
  const plan1Notes = t('projectHub:commercialModal.plan1Notes', { returnObjects: true }) as string[];
  const plan2Included = t('projectHub:commercialModal.plan2Included', { returnObjects: true }) as string[];
  const plan2Excluded = t('projectHub:commercialModal.plan2Excluded', { returnObjects: true }) as string[];
  const plan2Notes = t('projectHub:commercialModal.plan2Notes', { returnObjects: true }) as string[];

  const renderList = (items: string[]) => (
    <ul className="mt-3 list-disc space-y-2 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/72 p-4 backdrop-blur-sm md:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="commercial-licensing-title"
        className="relative flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-[0_24px_64px_rgba(15,23,42,0.08)]"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 z-10 rounded-full p-2 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          title={t('common:actions.close')}
          aria-label={t('common:actions.close')}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="border-b border-[var(--border-subtle)] px-6 pb-5 pt-6 md:px-8">
          <div className="pr-12">
            <h2 id="commercial-licensing-title" className="text-2xl font-light text-[var(--text-primary)]">
              {t('projectHub:commercialModal.title')}
            </h2>
            <p className="mt-2 text-sm text-[var(--text-tertiary)]">{t('projectHub:commercialModal.description')}</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 md:px-8 md:py-6">
          <div className="space-y-8 text-sm leading-7 text-[var(--text-secondary)]">
            <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-5">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('projectHub:commercialModal.plan1Title')}</h3>
              <p>{t('projectHub:commercialModal.plan1Description')}</p>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.included')}</div>
                {renderList(plan1Included)}
              </div>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.excluded')}</div>
                {renderList(plan1Excluded)}
              </div>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.notes')}</div>
                {renderList(plan1Notes)}
              </div>
            </section>

            <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-5">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('projectHub:commercialModal.plan2Title')}</h3>
              <p>{t('projectHub:commercialModal.plan2Description')}</p>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.included')}</div>
                {renderList(plan2Included)}
              </div>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.excluded')}</div>
                {renderList(plan2Excluded)}
              </div>
              <div>
                <div className="text-xs font-medium text-[var(--text-tertiary)]">{t('projectHub:commercialModal.notes')}</div>
                {renderList(plan2Notes)}
              </div>
            </section>

            <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] p-5">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">{t('projectHub:commercialModal.contactTitle')}</h3>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-4 text-sm text-[var(--text-secondary)]">
                <div>{t('projectHub:commercialModal.contactEmail', { email: BUSINESS_CONTACT_EMAIL })}</div>
                <div>{t('projectHub:commercialModal.contactWechat')}</div>
              </div>
            </section>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] px-6 py-4 md:flex-row md:items-center md:justify-between md:px-8">
          <div className="text-xs leading-6 text-[var(--text-tertiary)]">
            {t('projectHub:commercialModal.businessEmail', { email: BUSINESS_CONTACT_EMAIL })}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a
              href={BUSINESS_CONTACT_URL}
              className="inline-flex items-center justify-center rounded-full border border-[var(--accent-text)]/30 px-4 py-2 text-sm text-[var(--text-primary)] transition-colors hover:border-[var(--accent-text)] hover:bg-[var(--bg-secondary)]"
            >
              {t('projectHub:buttons.emailConsulting')}
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-full border border-[var(--border-primary)] px-4 py-2 text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--border-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
            >
              {t('projectHub:commercialModal.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CommercialLicensingModal;
