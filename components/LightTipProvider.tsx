import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import {
  LightTipPayload,
  registerLightTipHandler,
} from '../services/lightTipService';

interface QueuedLightTip extends LightTipPayload {
  id: number;
}

const DEFAULT_DURATION_MS = 2200;

const LightTipProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<QueuedLightTip[]>([]);
  const nextIdRef = useRef(1);

  useEffect(() => {
    const unregister = registerLightTipHandler((payload) => {
      setQueue((prev) => {
        const nextMessage = payload.message.trim();
        const last = prev[prev.length - 1];
        if (last && last.message === nextMessage) {
          return prev;
        }

        return [
          ...prev,
          {
            id: nextIdRef.current++,
            durationMs: payload.durationMs,
            message: nextMessage,
          },
        ];
      });
    });

    return unregister;
  }, []);

  const activeTip = queue[0] || null;
  const durationMs = useMemo(
    () => Math.max(1200, activeTip?.durationMs || DEFAULT_DURATION_MS),
    [activeTip]
  );

  useEffect(() => {
    if (!activeTip) return;
    const timerId = window.setTimeout(() => {
      setQueue((prev) => prev.filter((item) => item.id !== activeTip.id));
    }, durationMs);

    return () => window.clearTimeout(timerId);
  }, [activeTip, durationMs]);

  const overlay = activeTip ? (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[2147483645] -translate-x-1/2 px-4">
      <div className="flex max-w-[min(92vw,680px)] items-start gap-3 rounded-2xl border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/96 px-4 py-3 shadow-2xl backdrop-blur-md">
        <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)]">
          <Info className="h-4 w-4" />
        </div>
        <p className="text-sm leading-6 text-[var(--text-primary)]">
          {activeTip.message}
        </p>
      </div>
    </div>
  ) : null;

  return (
    <>
      {children}
      {overlay && typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay}
    </>
  );
};

export default LightTipProvider;
