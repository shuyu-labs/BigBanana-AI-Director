import React from 'react';
import { useTranslation } from 'react-i18next';

function UnavailableView() {
  const { t } = useTranslation('studio');
  return (
    <div role="alert" className="grid min-h-36 place-content-center gap-3 bg-[var(--bg-surface)] px-5 py-6 text-sm text-[var(--text-primary)]">
      <p>{t('status.unavailableView')}</p>
      <button type="button" className="min-h-10 font-semibold text-[var(--accent-text)] underline"
        onClick={() => window.location.reload()}>{t('status.reload')}</button>
    </div>
  );
}

// A failed dynamic import must not unmount the workspace and its pending saves.
export function lazyView<P extends object>(load: () => Promise<{ default: React.ComponentType<P> }>) {
  return React.lazy(async () => {
    try {
      return await load();
    } catch (error) {
      if (!(error instanceof Error) || !/dynamically imported|importing a module|preload CSS|load failed/i.test(error.message)) {
        throw error;
      }
      console.error('Workspace view could not load', error);
      return { default: UnavailableView };
    }
  });
}
