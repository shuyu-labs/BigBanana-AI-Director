import { DEFAULT_CHAT_MODEL_ID } from '../types/model';

export const DEFAULT_CHAT_VERIFY_MODEL = DEFAULT_CHAT_MODEL_ID;

export const isGpt6ChatModel = (apiModel: string): boolean =>
  /^gpt-6(?:[.-]|$)/i.test(String(apiModel || '').trim());

/** GPT-6 models only accept their API-default temperature (1). */
export const shouldOmitChatTemperature = (apiModel: string): boolean =>
  isGpt6ChatModel(apiModel);

const CHAT_MODEL_ID_ALIASES: Record<string, string> = {
  'gpt-41': DEFAULT_CHAT_MODEL_ID,
};

export const normalizeChatModelId = (modelId?: string): string | undefined => {
  if (!modelId) return modelId;

  const trimmedModelId = modelId.trim();
  return CHAT_MODEL_ID_ALIASES[trimmedModelId.toLowerCase()] || trimmedModelId;
};

export const getChatMaxTokensParam = (apiModel: string): 'max_tokens' | 'max_completion_tokens' =>
  isGpt6ChatModel(apiModel) ? 'max_completion_tokens' : 'max_tokens';
