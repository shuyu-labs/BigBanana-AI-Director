import { shouldForceProxyMediaFetch } from './antskProxy';

const DEFAULT_MEDIA_PROXY_ENDPOINT = '/api/media-proxy';
const mediaProxyEnabled =
  String(import.meta.env.VITE_MEDIA_PROXY_ENABLED ?? 'true').toLowerCase() !== 'false';
const configuredProxyEndpoint = String(import.meta.env.VITE_MEDIA_PROXY_ENDPOINT ?? '').trim();
const mediaProxyEndpoint = configuredProxyEndpoint || DEFAULT_MEDIA_PROXY_ENDPOINT;

const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value);

const buildProxyUrl = (targetUrl: string): string => {
  const separator = mediaProxyEndpoint.includes('?') ? '&' : '?';
  return `${mediaProxyEndpoint}${separator}url=${encodeURIComponent(targetUrl)}`;
};

/**
 * Fetch remote media through same-origin Node proxy.
 * This avoids browser CORS failures on signed third-party URLs.
 */
export const fetchMediaWithCorsFallback = async (
  url: string,
  init?: RequestInit
): Promise<Response> => {
  if (!isHttpUrl(url) || !mediaProxyEnabled) {
    return fetch(url, init);
  }

  const proxyRequest = (): Promise<Response> =>
    fetch(buildProxyUrl(url), {
      method: init?.method || 'GET',
      headers: init?.headers,
      credentials: 'same-origin',
    });

  if (shouldForceProxyMediaFetch(url)) {
    return proxyRequest();
  }

  try {
    const directResponse = await fetch(url, init);
    if (directResponse.ok) {
      return directResponse;
    }

    const proxiedResponse = await proxyRequest();
    return proxiedResponse.ok ? proxiedResponse : directResponse;
  } catch (directError) {
    try {
      return await proxyRequest();
    } catch {
      throw directError;
    }
  }
};
