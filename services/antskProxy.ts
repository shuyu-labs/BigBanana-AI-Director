const DEFAULT_ANTSK_UPSTREAM_ENDPOINT =
  String(import.meta.env.VITE_NEW_API_ENDPOINT ?? 'https://api.antsk.cn').trim() ||
  'https://api.antsk.cn';
const DEFAULT_ANTSK_PROXY_ENDPOINT =
  String(import.meta.env.VITE_ANTSK_API_PROXY_ENDPOINT ?? '/api/antsk-proxy').trim() ||
  '/api/antsk-proxy';

const normalizeBaseUrl = (value: string): string => String(value || '').trim().replace(/\/+$/, '');

const getBrowserOrigin = (): string | null => {
  if (typeof window === 'undefined') return null;

  const origin = String(window.location?.origin || '').trim();
  if (!origin || origin === 'null') return null;
  return normalizeBaseUrl(origin);
};

const tryParseUrl = (value: string): URL | null => {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) return null;

  try {
    return new URL(normalized);
  } catch {
    if (!normalized.startsWith('/')) {
      return null;
    }

    const origin = getBrowserOrigin();
    if (!origin) return null;

    try {
      return new URL(normalized, `${origin}/`);
    } catch {
      return null;
    }
  }
};

const getAntskGatewayHosts = (): string[] => {
  const configuredHost = tryParseUrl(DEFAULT_ANTSK_UPSTREAM_ENDPOINT)?.hostname?.toLowerCase();
  return Array.from(new Set(['api.antsk.cn', configuredHost].filter(Boolean) as string[]));
};

export const isAntskGatewayUrl = (value?: string | null): boolean => {
  const hostname = tryParseUrl(String(value || ''))?.hostname?.toLowerCase();
  return !!hostname && getAntskGatewayHosts().includes(hostname);
};

export const getAntskProxyBaseUrl = (): string => {
  const normalizedProxyBase = normalizeBaseUrl(DEFAULT_ANTSK_PROXY_ENDPOINT) || '/api/antsk-proxy';
  if (/^https?:\/\//i.test(normalizedProxyBase)) {
    return normalizedProxyBase;
  }

  const proxyPath = normalizedProxyBase.startsWith('/')
    ? normalizedProxyBase
    : `/${normalizedProxyBase}`;
  const origin = getBrowserOrigin();
  return origin ? `${origin}${proxyPath}` : proxyPath;
};

export const resolveApiBaseUrlThroughProxy = (
  baseUrl?: string,
  providerId?: string,
): string => {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl || DEFAULT_ANTSK_UPSTREAM_ENDPOINT);
  if (providerId === 'antsk' || isAntskGatewayUrl(normalizedBaseUrl)) {
    return getAntskProxyBaseUrl();
  }

  return normalizedBaseUrl;
};

export const shouldForceProxyMediaFetch = (url?: string | null): boolean =>
  isAntskGatewayUrl(url);
