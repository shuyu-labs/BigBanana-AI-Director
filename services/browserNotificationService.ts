const STORAGE_KEY = 'bigbanana_system_notifications_enabled';

export type BrowserNotificationPermissionState = NotificationPermission | 'unsupported';

export interface BrowserNotificationPayload {
  title: string;
  body?: string;
  tag?: string;
  force?: boolean;
  requireInteraction?: boolean;
}

const canUseWindow = (): boolean => typeof window !== 'undefined';

const canUseLocalStorage = (): boolean =>
  canUseWindow() && typeof window.localStorage !== 'undefined';

const isLocalhost = (): boolean => {
  if (!canUseWindow()) return false;
  const { hostname } = window.location;
  return hostname === 'localhost' || hostname === '127.0.0.1';
};

export const isBrowserNotificationSupported = (): boolean => {
  if (!canUseWindow() || typeof Notification === 'undefined') return false;
  return window.isSecureContext || isLocalhost();
};

export const getBrowserNotificationPermission = (): BrowserNotificationPermissionState => {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return Notification.permission;
};

export const isBrowserNotificationEnabled = (): boolean => {
  if (!canUseLocalStorage()) return false;
  return window.localStorage.getItem(STORAGE_KEY) === 'true';
};

export const setBrowserNotificationEnabled = (enabled: boolean): void => {
  if (!canUseLocalStorage()) return;
  window.localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
};

export const requestBrowserNotificationPermission = async (): Promise<BrowserNotificationPermissionState> => {
  if (!isBrowserNotificationSupported()) return 'unsupported';

  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
};

const shouldSendBrowserNotification = (force?: boolean): boolean => {
  if (force) return true;
  if (typeof document === 'undefined') return true;

  if (document.visibilityState !== 'visible') {
    return true;
  }

  if (typeof document.hasFocus === 'function') {
    return !document.hasFocus();
  }

  return false;
};

export const sendBrowserNotification = async (
  payload: BrowserNotificationPayload
): Promise<boolean> => {
  if (!isBrowserNotificationSupported()) return false;
  if (!isBrowserNotificationEnabled()) return false;
  if (Notification.permission !== 'granted') return false;
  if (!shouldSendBrowserNotification(payload.force)) return false;

  try {
    const notification = new Notification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      requireInteraction: payload.requireInteraction ?? false,
    });

    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus failures from browser policy.
      }
      notification.close();
    };

    window.setTimeout(() => notification.close(), 12000);
    return true;
  } catch (error) {
    console.warn('Failed to send browser notification:', error);
    return false;
  }
};
