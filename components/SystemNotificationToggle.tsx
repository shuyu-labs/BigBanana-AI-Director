import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAlert } from './GlobalAlert';
import {
  getBrowserNotificationPermission,
  isBrowserNotificationEnabled,
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
  setBrowserNotificationEnabled,
} from '../services/browserNotificationService';

interface Props {
  className?: string;
}

const SystemNotificationToggle: React.FC<Props> = ({ className = '' }) => {
  const { t } = useTranslation('common');
  const { showAlert } = useAlert();
  const [enabled, setEnabled] = useState<boolean>(() => isBrowserNotificationEnabled());
  const [permission, setPermission] = useState(() => getBrowserNotificationPermission());

  useEffect(() => {
    const syncState = () => {
      const nextPermission = getBrowserNotificationPermission();
      const nextEnabled = isBrowserNotificationEnabled();
      setPermission(nextPermission);
      setEnabled(nextPermission === 'granted' && nextEnabled);
    };

    syncState();
    window.addEventListener('focus', syncState);
    window.addEventListener('storage', syncState);
    return () => {
      window.removeEventListener('focus', syncState);
      window.removeEventListener('storage', syncState);
    };
  }, []);

  const statusText = useMemo(() => {
    if (!isBrowserNotificationSupported() || permission === 'unsupported') return t('notifications.status.unavailable');
    if (enabled && permission === 'granted') return t('notifications.status.on');
    if (permission === 'denied') return t('notifications.status.blocked');
    return t('notifications.status.off');
  }, [enabled, permission, t]);

  const buttonTitle = useMemo(() => {
    if (!isBrowserNotificationSupported() || permission === 'unsupported') {
      return t('notifications.tooltips.unsupported');
    }
    if (enabled && permission === 'granted') {
      return t('notifications.tooltips.enabled');
    }
    if (permission === 'denied') {
      return t('notifications.tooltips.blocked');
    }
    return t('notifications.tooltips.disabled');
  }, [enabled, permission, t]);

  const handleToggle = async () => {
    if (!isBrowserNotificationSupported()) {
      showAlert(t('notifications.alerts.unsupported'), { type: 'warning' });
      setPermission('unsupported');
      setEnabled(false);
      return;
    }

    if (enabled) {
      setBrowserNotificationEnabled(false);
      setEnabled(false);
      showAlert(t('notifications.alerts.disabled'), { type: 'success' });
      return;
    }

    let nextPermission = getBrowserNotificationPermission();
    if (nextPermission !== 'granted') {
      nextPermission = await requestBrowserNotificationPermission();
    }

    setPermission(nextPermission);

    if (nextPermission === 'granted') {
      setBrowserNotificationEnabled(true);
      setEnabled(true);
      showAlert(t('notifications.alerts.enabled'), { type: 'success' });
      void sendBrowserNotification({
        title: t('notifications.testNotificationTitle'),
        body: t('notifications.testNotificationBody'),
        tag: 'system-notification-enabled',
        force: true,
      });
      return;
    }

    setBrowserNotificationEnabled(false);
    setEnabled(false);

    if (nextPermission === 'denied') {
      showAlert(t('notifications.alerts.denied'), { type: 'warning' });
      return;
    }

    showAlert(t('notifications.alerts.pending'), { type: 'warning' });
  };

  const isActive = enabled && permission === 'granted';

  return (
    <div className={className}>
      <button
        type="button"
        onClick={handleToggle}
        title={buttonTitle}
        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-bold uppercase tracking-wider transition-colors ${
          isActive
            ? 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)] hover:bg-[var(--accent-bg)]/80'
            : 'border-[var(--border-primary)] bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        {isActive ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
        <span>{t('notifications.label')}</span>
        <span className="font-mono">{statusText}</span>
      </button>
    </div>
  );
};

export default SystemNotificationToggle;
