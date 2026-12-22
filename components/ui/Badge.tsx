import React from 'react';

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: 'border-[var(--border-primary)] bg-[var(--bg-sunken)] text-[var(--text-tertiary)]',
  accent: 'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)]',
  success: 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]',
  warning: 'border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]',
  danger: 'border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--error-text)]',
  info: 'border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-text)]',
};

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}

/** 状态徽标：语义色 + 文本双重编码，不依赖颜色单独传意 */
export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', className = '', children }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 ${TONE_CLASS[tone]} ${className}`}
  >
    {children}
  </span>
);

export default Badge;
