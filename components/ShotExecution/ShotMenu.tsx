import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

interface ShotMenuProps {
  label: string;
  compact?: boolean;
  children: (close: () => void) => React.ReactNode;
}

const ShotMenu: React.FC<ShotMenuProps> = ({ label, compact, children }) => {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = () => {
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [open]);

  return (
    <div
      ref={container}
      className={compact ? 'absolute right-1 top-1' : 'shot-menu-host relative'}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center justify-center gap-1 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] ${
          compact ? 'h-8 w-8' : 'min-h-9 px-2 border border-[var(--border-secondary)]'
        }`}
      >
        <MoreHorizontal className="h-4 w-4" />
        {!compact && <span className="shot-more-label">{label}</span>}
      </button>
      {open && (
        <div
          id={panelId}
          className={`absolute right-0 top-full z-40 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-surface)] text-left text-xs text-[var(--text-secondary)] shadow-xl ${
            compact ? 'w-max p-1' : 'shot-tools-menu mt-2 space-y-3 overflow-y-auto p-4'
          }`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
};

export default ShotMenu;
