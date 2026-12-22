import { useCallback, useEffect, useMemo, useState } from 'react';

const isRunningStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)').matches;
  const iosStandalone = typeof navigator !== 'undefined' && 'standalone' in navigator
    ? Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    : false;
  return Boolean(standaloneMedia || iosStandalone);
};

export type PwaInstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface PwaInstallPromptState {
  isInstalled: boolean;
  canInstall: boolean;
  isSecureContext: boolean;
  promptToInstall: () => Promise<PwaInstallOutcome>;
}

export const usePwaInstallPrompt = (): PwaInstallPromptState => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const updateInstalledState = () => {
      setIsInstalled(isRunningStandalone());
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    updateInstalledState();
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt as EventListener);
    window.addEventListener('appinstalled', handleAppInstalled);

    const displayModeMedia = window.matchMedia?.('(display-mode: standalone)');
    displayModeMedia?.addEventListener?.('change', updateInstalledState);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt as EventListener);
      window.removeEventListener('appinstalled', handleAppInstalled);
      displayModeMedia?.removeEventListener?.('change', updateInstalledState);
    };
  }, []);

  const promptToInstall = useCallback(async (): Promise<PwaInstallOutcome> => {
    if (!deferredPrompt) return 'unavailable';

    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice.catch(() => null);
    setDeferredPrompt(null);

    if (choice?.outcome === 'accepted') {
      setIsInstalled(true);
      return 'accepted';
    }

    return 'dismissed';
  }, [deferredPrompt]);

  return useMemo(
    () => ({
      isInstalled,
      canInstall: Boolean(deferredPrompt) && !isInstalled,
      isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
      promptToInstall,
    }),
    [deferredPrompt, isInstalled, promptToInstall]
  );
};