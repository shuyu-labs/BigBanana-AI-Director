import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface TurnstileOptions {
  sitekey: string;
  theme: 'auto';
  size: 'flexible';
  language: 'en' | 'zh-cn' | 'auto';
  retry: 'never';
  'response-field': false;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'timeout-callback': () => void;
  'error-callback': (code: string) => boolean;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileOptions) => string | undefined;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

const loadTurnstile = (): Promise<TurnstileApi> => {
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    let script: HTMLScriptElement | undefined;
    let settled = false;
    const timeout = window.setTimeout(() => fail(new Error('Turnstile script timed out')), 15000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      if (script) {
        script.onload = null;
        script.onerror = null;
      }
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      script?.remove();
      reject(error);
    };
    const resolveLoadedApi = () => {
      if (settled) return;
      const api = window.turnstile;
      if (!api) {
        fail(new Error('Turnstile API is unavailable'));
        return;
      }
      settled = true;
      cleanup();
      resolve(api);
    };

    if (window.turnstile) {
      resolveLoadedApi();
      return;
    }
    script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = resolveLoadedApi;
    script.onerror = () => fail(new Error('Turnstile script failed to load'));
    document.head.appendChild(script);
  }).catch((error) => {
    scriptPromise = null;
    throw error;
  });

  return scriptPromise;
};

interface TurnstileWidgetProps {
  siteKey?: string;
  resetKey: number;
  onTokenChange: (token: string) => void;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ siteKey, resetKey, onTokenChange }) => {
  const { t, i18n } = useTranslation('accountCenter');
  const language = i18n.language.startsWith('zh') ? 'zh-cn' : i18n.language.startsWith('en') ? 'en' : 'auto';
  const containerRef = useRef<HTMLDivElement>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let api: TurnstileApi | undefined;
    let widgetId: string | undefined;
    const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
    const clearToken = (message: string) => {
      if (cancelled) return;
      onTokenChangeRef.current('');
      setVerified(false);
      setError(message);
    };
    onTokenChangeRef.current('');
    setVerified(false);
    setError('');
    setLoading(true);

    if (!siteKey?.trim()) {
      setLoading(false);
      setError(tt('Turnstile 已开启但未配置 Site Key，请检查 new-api 后台设置。'));
      return;
    }

    void loadTurnstile().then((loadedApi) => {
      if (cancelled) return;
      api = loadedApi;
      const container = containerRef.current;
      if (!container) throw new Error('Turnstile container is unavailable');
      widgetId = api.render(container, {
        sitekey: siteKey.trim(),
        theme: 'auto',
        size: 'flexible',
        language,
        retry: 'never',
        'response-field': false,
        callback: (token) => {
          if (cancelled) return;
          onTokenChangeRef.current(token);
          setVerified(Boolean(token));
          setError('');
        },
        'expired-callback': () => clearToken(tt('验证已过期，请重新完成人机验证。')),
        'timeout-callback': () => clearToken(tt('验证超时，请重试。')),
        'error-callback': (code) => {
          clearToken(tt('人机验证失败（{{code}}），请检查站点域名配置或重试。', { code }));
          return true;
        },
      });
      if (widgetId === undefined) throw new Error('Turnstile widget could not be rendered');
      setLoading(false);
    }).catch((cause) => {
      if (cancelled) return;
      setLoading(false);
      clearToken(tt('安全验证加载失败：{{message}}', {
        message: cause instanceof Error ? cause.message : String(cause),
      }));
    });

    return () => {
      cancelled = true;
      if (api && widgetId !== undefined) api.remove(widgetId);
    };
  }, [siteKey, language, resetKey, retryKey, t]);

  return (
    <div className="space-y-2">
      <div ref={containerRef} />
      <div aria-live="polite" className="text-xs text-[var(--text-tertiary)]">
        {loading ? (
          <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t('正在加载安全验证...', { defaultValue: '正在加载安全验证...' })}</span>
        ) : !error && t(verified ? '人机验证已通过。' : '请先完成人机验证。', { defaultValue: verified ? '人机验证已通过。' : '请先完成人机验证。' })}
      </div>
      {error && (
        <div role="alert" className="border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-xs text-[var(--text-primary)]">
          <div>{error}</div>
          {siteKey?.trim() && (
            <button type="button" onClick={() => setRetryKey((current) => current + 1)} className="mt-2 underline underline-offset-4">
              {t('重新加载验证', { defaultValue: '重新加载验证' })}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
