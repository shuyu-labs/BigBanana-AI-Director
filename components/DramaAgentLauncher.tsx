import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import DramaAssistantCanvas, { type DramaAssistantHandle } from './DramaAssistantCanvas';
import type { DramaAssistantMood } from './dramaAssistantRenderer';
import './dramaAgentLauncher.css';

interface Props {
  ref: React.Ref<HTMLButtonElement>;
  open: boolean;
  onOpen: () => void;
}

const SPARKLES = [
  { cx: 14, cy: 42, r: 0.8, sx: -18, sy: -20, delay: 0 },
  { cx: 90, cy: 40, r: 0.9, sx: 20, sy: -18, delay: 0.06 },
  { cx: 52, cy: 5, r: 0.5, sx: 2, sy: -18, delay: 0.12 },
  { cx: 8, cy: 72, r: 0.6, sx: -18, sy: 8, delay: 0.04 },
  { cx: 94, cy: 74, r: 0.65, sx: 20, sy: 10, delay: 0.1 },
];

const SPARKLE_PATH = 'M0 -11Q1.7 -1.7 11 0Q1.7 1.7 0 11Q-1.7 1.7 -11 0Q-1.7 -1.7 0 -11Z';
const HEART_PATH =
  'M0 6C-1 4-8 0-8-4.5C-8-7.5-5.5-9-3.5-9C-1.8-9-0.6-8 0-6.6C0.6-8 1.8-9 3.5-9C5.5-9 8-7.5 8-4.5C8 0 1 4 0 6Z';

/** How long the mascot's happy reaction plays before the chat dialog opens. */
const REACTION_MS = 560;

export default function DramaAgentLauncher({ ref, open, onOpen }: Props) {
  const { t } = useTranslation('workflow');
  const drag = useRef({ y: 0, bottom: 0, moved: false });
  const opening = useRef(false);
  const timers = useRef<number[]>([]);
  const artRef = useRef<DramaAssistantHandle>(null);
  const [burst, setBurst] = useState(0);
  const [mood, setMood] = useState<DramaAssistantMood>('idle');

  useEffect(() => {
    if (!open) opening.current = false;
  }, [open]);

  useEffect(() => () => {
    timers.current.forEach(window.clearTimeout);
  }, []);

  const playReaction = () => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setBurst(count => count + 1);
    setMood('happy');
    artRef.current?.poke();
    timers.current.push(window.setTimeout(() => setMood('idle'), 1100));
  };

  const sparkStyle = (sx: number, sy: number, delay: number): React.CSSProperties =>
    ({ '--sx': `${sx}px`, '--sy': `${sy}px`, animationDelay: `${delay}s` }) as React.CSSProperties;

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
        if (drag.current.moved && event.detail !== 0) return;
        if (opening.current) return;
        opening.current = true;
        playReaction();
        if (event.detail === 0) {
          opening.current = false;
          onOpen();
          return;
        }
        timers.current.push(window.setTimeout(() => {
          opening.current = false;
          onOpen();
        }, REACTION_MS));
      }}
    >
      <span className="drama-agent-art">
        <DramaAssistantCanvas ref={artRef} mood={mood} />
      </span>

      {burst > 0 && (
        <svg
          key={burst}
          aria-hidden="true"
          className="drama-agent-burst pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
        >
          <g>
            {SPARKLES.map((spark, index) => (
              <g key={index} transform={`translate(${spark.cx} ${spark.cy}) scale(${spark.r})`}>
                <path
                  className="drama-agent-burst__sparkle"
                  d={SPARKLE_PATH}
                  fill={index % 2 === 0 ? 'var(--drama-spark)' : 'var(--drama-spark-2)'}
                  style={sparkStyle(spark.sx, spark.sy, spark.delay)}
                />
              </g>
            ))}
            <g transform="translate(25 18) rotate(-8)">
              <g className="drama-agent-burst__sparkle" style={sparkStyle(-8, -26, 0.03)}>
                <text className="drama-agent-burst__word" textAnchor="middle">Big</text>
              </g>
            </g>
            <g transform="translate(65 14) rotate(3)">
              <g className="drama-agent-burst__sparkle" style={sparkStyle(12, -28, 0.09)}>
                <text className="drama-agent-burst__word" textAnchor="middle">Banana</text>
              </g>
            </g>
            <g transform="translate(80 28) scale(0.75)">
              <path
                className="drama-agent-burst__sparkle drama-agent-burst__heart"
                d={HEART_PATH}
                style={sparkStyle(6, -24, 0.05)}
              />
            </g>
          </g>
        </svg>
      )}

      <span
        aria-hidden="true"
        className="drama-agent-tip pointer-events-none absolute right-full top-1/2 -translate-y-1/2 whitespace-nowrap rounded-2xl rounded-br-sm border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] shadow-md"
      >
        {t('agent')}
        <span className="mt-0.5 block text-[11px] font-normal text-[var(--text-secondary)]">{t('agentHint')}</span>
      </span>
    </button>
  );
}
