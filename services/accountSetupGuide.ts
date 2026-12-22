import { getNewApiSession } from './newApiService';

export type AccountSetupGuideKind = 'missing-api-key' | 'insufficient-quota';
export type AccountSetupTargetTab = 'overview' | 'billing' | 'tokens';

const MISSING_API_KEY_PATTERN = /api key is missing|please configure it in model settings|antsk api key/i;
const INSUFFICIENT_QUOTA_PATTERN = /insufficient(?:\s+\w+)?\s+quota|insufficient_user_quota|quota\s+not\s+enough|balance\s+not\s+enough|no\s+active\s+subscription|subscription(?:\s+\w+)?\s+(?:not\s+active|missing|not\s+configured)|额度不足|余额不足|请先充值|订阅额度不足|未配置订阅/i;

export const getAccountSetupErrorMessage = (errorOrMessage: unknown): string => {
  if (typeof errorOrMessage === 'string') {
    return errorOrMessage.trim();
  }

  if (errorOrMessage instanceof Error) {
    return String(errorOrMessage.message || '').trim();
  }

  if (errorOrMessage && typeof errorOrMessage === 'object') {
    const errorRecord = errorOrMessage as Record<string, unknown>;
    const directMessage = errorRecord.message;
    if (typeof directMessage === 'string') {
      return directMessage.trim();
    }

    const nestedError = errorRecord.error;
    if (nestedError && typeof nestedError === 'object') {
      const nestedMessage = (nestedError as Record<string, unknown>).message;
      if (typeof nestedMessage === 'string') {
        return nestedMessage.trim();
      }
    }

    try {
      return JSON.stringify(errorOrMessage).trim();
    } catch {
      return '';
    }
  }

  return String(errorOrMessage || '').trim();
};

export const isMissingApiKeyErrorMessage = (errorOrMessage?: unknown): boolean =>
  MISSING_API_KEY_PATTERN.test(getAccountSetupErrorMessage(errorOrMessage));

export const isInsufficientQuotaErrorMessage = (errorOrMessage?: unknown): boolean =>
  INSUFFICIENT_QUOTA_PATTERN.test(getAccountSetupErrorMessage(errorOrMessage));

export const getAccountSetupGuideKindForError = (
  errorOrMessage?: unknown
): AccountSetupGuideKind | null => {
  const message = getAccountSetupErrorMessage(errorOrMessage);

  if (!message) {
    return null;
  }

  if (isMissingApiKeyErrorMessage(message)) {
    return 'missing-api-key';
  }

  if (isInsufficientQuotaErrorMessage(message)) {
    return 'insufficient-quota';
  }

  return null;
};

export const getAccountSetupTargetTab = (
  guideKind: AccountSetupGuideKind
): AccountSetupTargetTab => {
  const session = getNewApiSession();
  const quota = Number(session?.user?.quota || 0);

  if (!session) return 'overview';
  if (guideKind === 'insufficient-quota') return 'billing';
  return quota > 0 ? 'tokens' : 'billing';
};