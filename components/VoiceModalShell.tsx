import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface VoiceModalShellProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  icon?: React.ReactNode;
  ariaLabel: string;
  onClose: () => void;
  closeDisabled?: boolean;
  maxWidthClassName?: string;
  bodyClassName?: string;
  footer: React.ReactNode;
  children: React.ReactNode;
}

/**
 * 声音层弹窗公共外壳：统一遮罩/入场动画、头部、body/footer 内边距、Esc 关闭、
 * 初始聚焦与关闭后焦点恢复（与系统既有弹窗规范保持一致）。
 */
const VoiceModalShell: React.FC<VoiceModalShellProps> = ({
  title,
  subtitle,
  badge,
  icon,
  ariaLabel,
  onClose,
  closeDisabled = false,
  maxWidthClassName = 'max-w-lg',
  bodyClassName = 'space-y-4',
  footer,
  children,
}) => {
  const { t } = useTranslation('common');
  const dialogRef = useDialogFocus<HTMLDivElement>(true);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabled) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeDisabled, onClose]);

  const handleBackdropClick = () => {
    if (closeDisabled) return;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--bg-base)]/80 p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={`flex max-h-[90vh] w-full ${maxWidthClassName} flex-col overflow-hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-surface)] shadow-2xl outline-none`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] px-6">
          <div className="flex min-w-0 items-center gap-2">
            {icon}
            <h3 className="shrink-0 text-lg font-bold text-[var(--text-primary)]">{title}</h3>
            {subtitle && <span className="truncate text-xs text-[var(--text-tertiary)]">{subtitle}</span>}
            {badge}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={t('actions.close')}
            className="-mr-1 shrink-0 rounded-full p-2 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`overflow-y-auto p-6 ${bodyClassName}`}>{children}</div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-primary)] bg-[var(--bg-elevated)] px-6 py-3">
          {footer}
        </div>
      </div>
    </div>
  );
};

export default VoiceModalShell;
