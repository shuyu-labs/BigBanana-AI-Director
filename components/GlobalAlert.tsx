import React, { useCallback, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, AlertCircle, CheckCircle, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';

type AlertType = 'info' | 'success' | 'error' | 'warning';

interface ToastOptions {
  title?: string;
  type?: AlertType;
  duration?: number;
}

interface AlertOptions extends ToastOptions {
  onConfirm?: () => void;
  onCancel?: () => void;
  confirmText?: string;
  cancelText?: string;
  showCancel?: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  title?: string;
  type: AlertType;
  duration: number;
}

interface AlertContextType {
  showAlert: (message: string, options?: AlertOptions) => void;
  closeAlert: () => void;
  showToast: (message: string, options?: ToastOptions) => void;
  dismissToast: (id: number) => void;
}

const AlertContext = createContext<AlertContextType | undefined>(undefined);

export const useAlert = () => {
  const context = useContext(AlertContext);
  if (!context) {
    throw new Error('useAlert must be used within an AlertProvider');
  }
  return context;
};

interface AlertState {
  isOpen: boolean;
  message: string;
  title?: string;
  type: AlertType;
  onConfirm?: () => void;
  onCancel?: () => void;
  confirmText?: string;
  cancelText?: string;
  showCancel?: boolean;
}

const MAX_TOASTS = 4;
const DEFAULT_TOAST_DURATION = 4000;
const ERROR_TOAST_DURATION = 6000;
const LONG_MESSAGE_LENGTH = 140;
const LONG_MESSAGE_LINES = 3;

/** 长文本（帮助说明等）继续走模态，短的成功/信息提示走非阻塞 Toast */
const shouldUseToast = (message: string, options?: AlertOptions): boolean => {
  const type = options?.type || 'info';
  if (type !== 'success' && type !== 'info') return false;
  if (options?.onConfirm || options?.onCancel || options?.showCancel) return false;
  if (message.length > LONG_MESSAGE_LENGTH) return false;
  if (message.split('\n').length > LONG_MESSAGE_LINES) return false;
  return true;
};

const ToastCard: React.FC<{
  item: ToastItem;
  title: string;
  closeLabel: string;
  onDismiss: (id: number) => void;
}> = ({ item, title, closeLabel, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.duration);
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    if (paused) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => onDismiss(item.id), remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(1200, remainingRef.current - (Date.now() - startedAtRef.current));
    };
  }, [paused, item.id, onDismiss]);

  const icon =
    item.type === 'success' ? (
      <CheckCircle className="h-5 w-5 shrink-0 text-[var(--success)]" aria-hidden="true" />
    ) : item.type === 'error' ? (
      <AlertCircle className="h-5 w-5 shrink-0 text-[var(--error)]" aria-hidden="true" />
    ) : item.type === 'warning' ? (
      <AlertCircle className="h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
    ) : (
      <Info className="h-5 w-5 shrink-0 text-[var(--info)]" aria-hidden="true" />
    );

  return (
    <div
      role="status"
      className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-4 py-3 shadow-xl animate-in slide-in-from-bottom-2 fade-in duration-200"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        // 只有焦点完全离开本条 Toast 才恢复计时：
        // 焦点移到兄弟 Toast 或页面其他位置时，paused 必须解除，否则提示会永久驻留。
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
      data-toast-id={item.id}
    >
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title || title}</p>
        <p className="mt-0.5 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-5 text-[var(--text-secondary)]">
          {item.message}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label={closeLabel}
        className="shrink-0 rounded-md p-1 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

export const AlertProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('common');
  const [alertState, setAlertState] = useState<AlertState>({
    isOpen: false,
    message: '',
    type: 'info',
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const alertRef = useRef<AlertState>(alertState);
  alertRef.current = alertState;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((message: string, options?: ToastOptions) => {
    toastSeqRef.current += 1;
    const type = options?.type || 'info';
    const id = toastSeqRef.current;
    const duration =
      options?.duration ?? (type === 'error' || type === 'warning' ? ERROR_TOAST_DURATION : DEFAULT_TOAST_DURATION);
    setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), { id, message, title: options?.title, type, duration }]);
  }, []);

  const showToast = useCallback(
    (message: string, options?: ToastOptions) => {
      pushToast(message, options);
    },
    [pushToast]
  );

  const showAlert = useCallback(
    (message: string, options?: AlertOptions) => {
      if (shouldUseToast(message, options)) {
        pushToast(message, { title: options?.title, type: options?.type, duration: options?.duration });
        return;
      }
      setAlertState({
        isOpen: true,
        message,
        title: options?.title,
        type: options?.type || 'info',
        onConfirm: options?.onConfirm,
        onCancel: options?.onCancel,
        confirmText: options?.confirmText || t('actions.confirm'),
        cancelText: options?.cancelText || t('actions.cancel'),
        showCancel: options?.showCancel || false,
      });
    },
    [pushToast, t]
  );

  const closeAlert = useCallback(() => {
    const current = alertRef.current;
    if (current.onConfirm) {
      current.onConfirm();
    }
    setAlertState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const handleCancel = useCallback(() => {
    const current = alertRef.current;
    if (current.onCancel) {
      current.onCancel();
    }
    setAlertState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  // 弹窗打开：聚焦主按钮；Esc 取消/关闭；关闭后还原焦点
  useEffect(() => {
    if (!alertState.isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => confirmButtonRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (alertState.showCancel) handleCancel();
      else closeAlert();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [alertState.isOpen, alertState.showCancel, closeAlert, handleCancel]);

  const getIcon = () => {
    switch (alertState.type) {
      case 'success':
        return <CheckCircle className="h-6 w-6 text-[var(--success)]" aria-hidden="true" />;
      case 'error':
        return <AlertCircle className="h-6 w-6 text-[var(--error)]" aria-hidden="true" />;
      case 'warning':
        return <AlertCircle className="h-6 w-6 text-[var(--warning)]" aria-hidden="true" />;
      default:
        return <Info className="h-6 w-6 text-[var(--info)]" aria-hidden="true" />;
    }
  };

  const getTitle = () => {
    if (alertState.title) return alertState.title;
    switch (alertState.type) {
      case 'success':
        return t('alerts.success');
      case 'error':
        return t('alerts.error');
      case 'warning':
        return t('alerts.warning');
      default:
        return t('alerts.info');
    }
  };

  const overlay = alertState.isOpen ? (
    <div
      className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-[var(--bg-base)]/80 p-4 backdrop-blur-sm pointer-events-auto"
      onClick={alertState.showCancel ? handleCancel : closeAlert}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={getTitle()}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-sm flex-col space-y-4 overflow-hidden rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-elevated)] p-6 shadow-2xl animate-in fade-in zoom-in duration-200 pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            {getIcon()}
            <h3 className="text-lg font-semibold text-[var(--text-primary)]">{getTitle()}</h3>
          </div>
          <button
            type="button"
            onClick={alertState.showCancel ? handleCancel : closeAlert}
            aria-label={t('actions.close')}
            className="rounded-md p-1 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[min(40vh,20rem)] overflow-y-auto break-all whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
          {alertState.message}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          {alertState.showCancel && (
            <Button type="button" variant="secondary" onClick={handleCancel}>
              {alertState.cancelText}
            </Button>
          )}
          <Button type="button" variant="primary" ref={confirmButtonRef} onClick={closeAlert}>
            {alertState.confirmText}
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  const toastStack =
    toasts.length > 0 ? (
      <div
        className="pointer-events-none fixed bottom-5 right-5 z-[2147483646] flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((item) => (
          <ToastCard
            key={item.id}
            item={item}
            title={
              item.type === 'success'
                ? t('alerts.success')
                : item.type === 'error'
                  ? t('alerts.error')
                  : item.type === 'warning'
                    ? t('alerts.warning')
                    : t('alerts.info')
            }
            closeLabel={t('actions.close')}
            onDismiss={dismissToast}
          />
        ))}
      </div>
    ) : null;

  const contextValue = useMemo(
    () => ({ showAlert, closeAlert, showToast, dismissToast }),
    [showAlert, closeAlert, showToast, dismissToast]
  );

  return (
    <AlertContext.Provider value={contextValue}>
      {children}
      {typeof document !== 'undefined'
        ? createPortal(
            <>
              {overlay}
              {toastStack}
            </>,
            document.body
          )
        : (
            <>
              {overlay}
              {toastStack}
            </>
          )}
    </AlertContext.Provider>
  );
};
