import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import DramaAssistantArt from './DramaAssistantArt';
import {
  DramaAssistantRenderer,
  loadDramaAssistantTextures,
  type DramaAssistantMood,
} from './dramaAssistantRenderer';
import './dramaAssistantCanvas.css';

export interface DramaAssistantHandle {
  poke: () => void;
  flip: () => void;
}

interface Props {
  ref?: React.Ref<DramaAssistantHandle>;
  mood?: DramaAssistantMood;
  className?: string;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(REDUCED_MOTION_QUERY).matches
    : false;
}

/**
 * Live assistant mascot. Uses the WebGL rig (breathing, head follow, hair /
 * ahoge sway, blink, expressions, hop / flip) and falls back to the static
 * illustration when WebGL is unavailable or motion is reduced.
 */
export default function DramaAssistantCanvas({ ref, mood = 'idle', className }: Props) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<DramaAssistantRenderer | null>(null);
  const lookRef = useRef({ x: 0, y: 0 });
  const moodRef = useRef<DramaAssistantMood>(mood);
  const [mode, setMode] = useState<'loading' | 'webgl' | 'static'>('loading');
  const [reduced, setReduced] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    moodRef.current = mood;
    const renderer = rendererRef.current;
    if (renderer) {
      renderer.update({ expression: mood, look: lookRef.current, talking: false, reduced: false });
    }
  }, [mood, mode]);

  useEffect(() => {
    if (reduced) {
      setMode('static');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderer: DramaAssistantRenderer | null = null;

    const fail = () => {
      renderer?.destroy();
      renderer = null;
      rendererRef.current = null;
      if (!cancelled) setMode('static');
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      fail();
    };

    loadDramaAssistantTextures()
      .then(textures => {
        if (cancelled) return;
        try {
          renderer = new DramaAssistantRenderer(canvas, textures);
          rendererRef.current = renderer;
          renderer.setVisible(true);
          renderer.update({
            expression: moodRef.current,
            look: lookRef.current,
            talking: false,
            reduced: false,
          });
          setMode('webgl');
        } catch {
          fail();
        }
      })
      .catch(() => {
        if (!cancelled) setMode('static');
      });

    canvas.addEventListener('webglcontextlost', onContextLost);

    const intersection = typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(([entry]) => {
          renderer?.setVisible(entry?.isIntersecting ?? true);
        });
    intersection?.observe(canvas);

    return () => {
      cancelled = true;
      intersection?.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      renderer?.destroy();
      renderer = null;
      rendererRef.current = null;
    };
  }, [reduced]);

  useEffect(() => {
    if (mode !== 'webgl') return;
    let clientX = 0;
    let clientY = 0;
    let frame = 0;

    const applyLook = () => {
      frame = 0;
      const root = rootRef.current;
      const renderer = rendererRef.current;
      if (!root || !renderer) return;
      const rect = root.getBoundingClientRect();
      if (!rect.width) return;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height * 0.4;
      const x = Math.max(-1, Math.min(1, (clientX - centerX) / 260));
      const y = Math.max(-1, Math.min(1, (clientY - centerY) / 220));
      lookRef.current = { x, y };
      renderer.update({
        expression: moodRef.current,
        look: lookRef.current,
        talking: false,
        reduced: false,
      });
    };

    const onPointerMove = (event: PointerEvent) => {
      clientX = event.clientX;
      clientY = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(applyLook);
    };

    const onPointerLeave = () => {
      lookRef.current = { x: 0, y: 0 };
      const renderer = rendererRef.current;
      if (renderer) {
        renderer.update({
          expression: moodRef.current,
          look: lookRef.current,
          talking: false,
          reduced: false,
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [mode]);

  useImperativeHandle(
    ref,
    () => ({
      poke: () => rendererRef.current?.poke(),
      flip: () => rendererRef.current?.flip(),
    }),
    [],
  );

  return (
    <span
      ref={rootRef}
      className={`drama-assistant-canvas${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      {mode !== 'webgl' && <DramaAssistantArt className="drama-assistant-canvas__fallback" />}
      <canvas
        ref={canvasRef}
        className="drama-assistant-canvas__canvas"
        style={{ visibility: mode === 'webgl' ? 'visible' : 'hidden' }}
      />
    </span>
  );
}
