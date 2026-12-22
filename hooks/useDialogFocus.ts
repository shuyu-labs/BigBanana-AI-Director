import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

const getFocusableElements = (container: HTMLElement | null): HTMLElement[] => {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
};

interface DialogFocusOptions {
  fallbackFocus?: string;
  /** 按 Esc 时触发（传入则自动监听 Esc，并在按下时阻止冒泡） */
  onEscape?: () => void;
  /** Esc 是否可用（例如提交中禁用关闭） */
  escapeEnabled?: boolean;
}

/**
 * 弹窗初始聚焦、Tab 焦点陷阱与关闭后焦点恢复。
 * 与 ProjectHub 弹窗的 activeModalRef + tabIndex=-1 做法保持一致。
 */
export const useDialogFocus = <T extends HTMLElement>(active = true, options: DialogFocusOptions = {}) => {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(options.onEscape);
  const escapeEnabledRef = useRef(options.escapeEnabled ?? true);
  const fallbackFocus = options.fallbackFocus;
  escapeRef.current = options.onEscape;
  escapeEnabledRef.current = options.escapeEnabled ?? true;

  useEffect(() => {
    if (!active) return;
    if (typeof document === 'undefined') return;
    const previouslyFocused = (document.activeElement as HTMLElement | null) || null;
    const focusTarget = () => {
      const container = ref.current;
      if (!container) return;
      container.focus({ preventScroll: true });
    };
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(focusTarget)
      : (setTimeout(focusTarget, 0) as unknown as number);
    const cancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && escapeEnabledRef.current && escapeRef.current) {
        event.preventDefault();
        // 不用 stopPropagation：捕获阶段阻断会连带屏蔽外层（如全局 Alert、父级弹窗）的 Esc 处理。
        // 同一次 keydown 若已由 useDialogFocus 处理，用标记位保证只处理一次。
        const already = (event as KeyboardEvent & { __dialogFocusHandled?: boolean }).__dialogFocusHandled;
        if (already) return;
        (event as KeyboardEvent & { __dialogFocusHandled?: boolean }).__dialogFocusHandled = true;
        escapeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const container = ref.current;
      if (!container) return;
      const focusable = getFocusableElements(container);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      // 只有一个可聚焦元素时不拦截 Tab：强行 first.focus() 会让焦点钉死在该元素上
      // （例如协议弹窗中「确认」按钮 disabled 时，仅剩勾选框，用户将无法用键盘继续）。
      if (focusable.length === 1) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (!container.contains(current)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && (current === first || current === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const canListen = typeof document.addEventListener === 'function';
    if (canListen) {
      document.addEventListener('keydown', handleKeyDown, true);
    }
    return () => {
      cancel(raf as number);
      if (canListen) {
        document.removeEventListener('keydown', handleKeyDown, true);
      }
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
      if (fallbackFocus && document.activeElement === document.body) {
        document.querySelector<HTMLElement>(fallbackFocus)?.focus({ preventScroll: true });
      }
    };
  }, [active, fallbackFocus]);

  return ref;
};
