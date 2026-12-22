import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface Props {
  announcementId: string;
  eyebrow?: string;
  title: string;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
}

const STORAGE_PREFIX = 'bigbanana_system_announcement_seen_';

const canUseLocalStorage = (): boolean =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const getStorageKey = (announcementId: string): string =>
  `${STORAGE_PREFIX}${announcementId}`;

const hasSeenAnnouncement = (announcementId: string): boolean => {
  if (!canUseLocalStorage()) return false;
  return window.localStorage.getItem(getStorageKey(announcementId)) === 'true';
};

const markAnnouncementSeen = (announcementId: string): void => {
  if (!canUseLocalStorage()) return;
  window.localStorage.setItem(getStorageKey(announcementId), 'true');
};

const SystemAnnouncementBanner: React.FC<Props> = ({
  announcementId,
  eyebrow,
  title,
  message,
  actionLabel,
  actionUrl,
}) => {
  const { t } = useTranslation('common');
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(!hasSeenAnnouncement(announcementId));
  }, [announcementId]);

  const handleDismiss = () => {
    markAnnouncementSeen(announcementId);
    setVisible(false);
  };

  const handleAction = () => {
    if (actionUrl && typeof window !== 'undefined') {
      markAnnouncementSeen(announcementId);
      setVisible(false);
      window.open(actionUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    handleDismiss();
  };

  if (!visible || typeof document === 'undefined') return null;

  return (
      <section
        role="region"
        aria-label={title || 'announcement'}
        className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-bg)]"
      >
        <div className="relative flex items-start gap-2.5 p-3">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            {eyebrow && (
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-text)]">
                {eyebrow}
              </div>
            )}
            <h3 className="text-[13px] font-semibold leading-5 text-[var(--text-primary)]">
              {title}
            </h3>
            <p className="mt-1 hidden line-clamp-2 text-xs leading-5 text-[var(--text-secondary)] lg:block">
              {message}
            </p>
            {actionLabel && actionUrl && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  handleAction();
                }}
                className="mt-2 inline-flex min-h-8 items-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 text-xs font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-bg)]/80"
              >
                {actionLabel}
              </button>
            )}
          </div>

          <div className="flex flex-shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handleDismiss();
              }}
              aria-label={t('actions.close')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-primary)] bg-[var(--bg-base)]/70 text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
  );
};

export default SystemAnnouncementBanner;
