import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import assistantImage from '../images/drama-assistant.svg';
import './dramaAgentLauncher.css';

interface Props {
  ref: React.Ref<HTMLButtonElement>;
  open: boolean;
  onOpen: () => void;
}

export default function DramaAgentLauncher({ ref, open, onOpen }: Props) {
  const { t } = useTranslation('workflow');
  const drag = useRef({ y: 0, bottom: 0, moved: false });

  return (
    <button
      ref={ref}
      type="button"
      className="drama-agent-launcher fixed z-30 touch-none select-none rounded-full bg-transparent p-0"
      hidden={open}
      aria-label={t('agent')}
      aria-haspopup="dialog"
      aria-expanded={open}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        const button = event.currentTarget;
        button.setPointerCapture(event.pointerId);
        drag.current = { y: event.clientY, bottom: window.innerHeight - button.getBoundingClientRect().bottom, moved: false };
      }}
      onPointerMove={event => {
        if (!event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const delta = drag.current.y - event.clientY;
        if (!drag.current.moved && Math.abs(delta) < 5) return;
        drag.current.moved = true;
        event.currentTarget.style.setProperty('--agent-bottom', `${drag.current.bottom + delta}px`);
      }}
      onClick={event => {
        // A pointer click also fires after a drag. Keyboard activation has no click count.
        if (!drag.current.moved || event.detail === 0) onOpen();
      }}
    >
      <picture className="pointer-events-none block h-full">
        <source media="(prefers-reduced-motion: reduce)" srcSet={`${assistantImage}#still`} />
        <img src={assistantImage} alt="" draggable={false} className="h-full w-full" />
      </picture>
      <span aria-hidden="true" className="pointer-events-none absolute right-full top-1/2 -translate-y-1/2 whitespace-nowrap rounded-2xl rounded-br-sm border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] shadow-md">
        {t('agent')}
        <span className="mt-0.5 block text-[11px] font-normal text-[var(--text-secondary)]">{t('agentHint')}</span>
      </span>
    </button>
  );
}
