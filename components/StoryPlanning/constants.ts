import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';

export const STYLES = {
  input:
    'w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] px-3 py-2.5 text-sm rounded-md focus:border-[var(--border-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--border-secondary)] transition-all placeholder:text-[var(--text-muted)]',
  label: 'text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest',
  select:
    'w-full bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] px-3 py-2.5 text-sm rounded-md appearance-none focus:border-[var(--border-secondary)] focus:outline-none transition-all cursor-pointer',
  button: {
    primary:
      'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] shadow-lg shadow-[var(--btn-primary-shadow)]',
    secondary:
      'bg-transparent border-[var(--border-primary)] text-[var(--text-tertiary)] hover:border-[var(--border-secondary)] hover:text-[var(--text-secondary)]',
    selected:
      'bg-[var(--accent-bg-hover)] text-[var(--text-primary)] border-[var(--accent-border)] shadow-sm ring-1 ring-[var(--accent-border)]',
    disabled: 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] cursor-not-allowed',
  },
  editor: {
    textarea:
      'w-full min-h-[96px] bg-[var(--bg-surface)] border border-[var(--border-secondary)] text-[var(--text-secondary)] px-3 py-2 text-sm rounded-md focus:border-[var(--border-primary)] focus:outline-none resize-y',
    mono: 'font-mono',
    serif: 'font-serif italic',
  },
};

export const DEFAULTS = {
  duration: '60s',
  language: '中文',
  model: DEFAULT_CHAT_MODEL_ID,
  visualStyle: '3d-animation',
};

export const SCRIPT_SOFT_LIMIT = 8000;
export const SCRIPT_HARD_LIMIT = 20000;
