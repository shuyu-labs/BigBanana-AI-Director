import { AspectRatio } from '../../../core/types';
import i18n from '../../../locales';
import { toFriendlyModerationMessage } from '../../errorMessageService';
import { fetchMediaWithCorsFallback } from '../../mediaFetchService';
import {
  normalizeImageBlobToDataUrl,
  normalizeImageDataUrl,
  normalizeRawImageToDataUrl,
} from '../imageDataUrlUtils';
import {
  isDoubaoOpenAiVideoModelId,
  isSoraCompatibleVideoModelId,
} from '../../videoModelCapabilities';

export const ASYNC_VIDEO_TOTAL_TIMEOUT_MS = 1800000;
export const ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES = Math.floor(ASYNC_VIDEO_TOTAL_TIMEOUT_MS / 60000);
export const BIGBANANA_2_5_TOTAL_TIMEOUT_MS = 3600000;
export const ASYNC_VIDEO_CREATE_TIMEOUT_MS = 900000;
export const ASYNC_VIDEO_STATUS_TIMEOUT_MS = 300000;
export const ASYNC_VIDEO_DOWNLOAD_TIMEOUT_MS = 900000;
export const ASYNC_VIDEO_POLL_INTERVAL_MS = 5000;
const videoInputImageCache = new Map<string, Promise<string>>();

export const tv = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

export const resolveAsyncVideoTotalTimeoutMs = (modelName?: string | null): number =>
  String(modelName || '').trim().toLowerCase() === 'bigbanana-2.5'
    ? BIGBANANA_2_5_TOTAL_TIMEOUT_MS
    : ASYNC_VIDEO_TOTAL_TIMEOUT_MS;

export const isSoraCompatibleVideoModel = (modelName: string): boolean =>
  isSoraCompatibleVideoModelId(modelName) || isDoubaoOpenAiVideoModelId(modelName);

export const toFriendlyVideoErrorMessage = (message: string): string =>
  toFriendlyModerationMessage(message) || message;

export const extractVideoErrorMessage = (
  errorData: unknown,
  fallbackMessage: string
): string => {
  if (!errorData || typeof errorData !== 'object') return fallbackMessage;
  const data = errorData as Record<string, unknown>;
  const error = data.error;
  const errorMessage = error && typeof error === 'object'
    ? (error as Record<string, unknown>).message
    : error;
  return [errorMessage, data.message, data.error_msg, data.msg]
    .find((value): value is string => typeof value === 'string' && !!value.trim())
    || fallbackMessage;
};

export const normalizeGatewayVideoTaskStatus = (
  value: unknown
): 'pending' | 'processing' | 'completed' | 'failed' => {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (['created', 'submitted', 'queued', 'pending'].includes(status)) return 'pending';
  if (['processing', 'running', 'in_progress'].includes(status)) return 'processing';
  if (['done', 'completed', 'succeeded', 'success'].includes(status)) return 'completed';
  if (['failed', 'failure', 'error', 'cancelled', 'canceled', 'expired'].includes(status)) return 'failed';
  throw new Error(tv('videoGateway.invalidStatus'));
};

export const mapVolcengineRatio = (
  aspectRatio: AspectRatio,
  hasImageInput: boolean
): '16:9' | '9:16' | 'adaptive' => {
  if (hasImageInput) return 'adaptive';
  return aspectRatio === '9:16' ? '9:16' : '16:9';
};

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const normalizeVideoInputImage = async (input?: string): Promise<string | undefined> => {
  const value = String(input || '').trim();
  if (!value) return undefined;

  if (value.startsWith('data:')) {
    return normalizeImageDataUrl(value, {
      sourceHint: value,
      dataUrlSubject: 'Video input image data URL',
    });
  }

  if (/^https?:\/\//i.test(value)) {
    const cached = videoInputImageCache.get(value);
    if (cached) {
      return cached;
    }

    const pending = (async () => {
      const response = await fetchMediaWithCorsFallback(value);
      if (!response.ok) {
        throw new Error(`Failed to load video input image: HTTP ${response.status}`);
      }
      return normalizeImageBlobToDataUrl(await response.blob(), {
        sourceHint: value,
        blobSubject: 'Video input image',
        blobToDataUrlFailure: 'Failed to convert video input image to data URL.',
      });
    })();

    videoInputImageCache.set(value, pending);

    try {
      return await pending;
    } catch (error) {
      videoInputImageCache.delete(value);
      throw error;
    }
  }

  return normalizeRawImageToDataUrl(value, {
    sourceHint: value,
    dataUrlSubject: 'Video input image data URL',
  });
};

export const fetchWithTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> => {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const handleExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort);
    }
  }

  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      if (externalSignal?.aborted) {
        throw new Error('Request cancelled');
      }
      throw new Error(timeoutMessage);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
};

export const isRetryablePollingError = (error: any): boolean => {
  const message = String(error?.message || '').toLowerCase();
  return (
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('瓒呮椂') ||
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('load failed') ||
    message.includes('缃戠粶')
  );
};

export const normalizeEndpoint = (endpoint?: string, fallback: string = ''): string => {
  const normalized = (endpoint || fallback).trim();
  if (!normalized) return fallback;
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
};

export const safeJsonParse = async (response: Response): Promise<any | null> => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

export const getNestedValue = (obj: any, path: string): any =>
  path.split('.').reduce((acc, key) => acc?.[key], obj);

export const extractVideoUrlFromTaskPayload = (payload: any): string | null => {
  const candidatePaths = [
    'metadata.url',
    'data.metadata.url',
    'task.metadata.url',
    'content.video_url',
    'content.videoUrl',
    'data.content.video_url',
    'data.content.videoUrl',
    'result.video_url',
    'result.videoUrl',
    'output.video_url',
    'output.videoUrl',
    'video_url',
    'videoUrl',
    'url',
  ];

  for (const path of candidatePaths) {
    const value = getNestedValue(payload, path);
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return null;
};

export const extractMp4Url = (content: string): string | null => {
  const match = String(content || '').match(/(https?:\/\/[^\s]+\.mp4)/i);
  return match ? match[1] : null;
};
