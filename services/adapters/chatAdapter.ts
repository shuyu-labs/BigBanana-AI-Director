/**
 * 对话模型适配器
 * 处理 OpenAI 兼容的 Chat Completions API
 */

import { ChatModelDefinition, ChatOptions, ChatModelParams } from '../../types/model';
import i18n from '../../locales';
import { getApiKeyForModel, getApiBaseUrlForModel, getActiveChatModel } from '../modelRegistry';
import { DEFAULT_CHAT_VERIFY_MODEL, getChatMaxTokensParam, shouldOmitChatTemperature } from '../modelIdUtils';
import { resolveApiBaseUrlThroughProxy } from '../antskProxy';

const tc = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`common:${key}`, { defaultValue: key, ...options });

/**
 * API Key 错误类
 */
export class ApiKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiKeyError';
  }
}

/**
 * 重试操作
 */
const retryOperation = async <T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  delay: number = 1000
): Promise<T> => {
  let lastError: Error | null = null;

  for (let i = 0; i < maxRetries; i += 1) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      // 400/401/403 错误不重试
      if (
        error?.message?.includes('400') ||
        error?.message?.includes('401') ||
        error?.message?.includes('403')
      ) {
        throw error;
      }
      if (i < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delay * (i + 1)));
      }
    }
  }

  throw lastError;
};

/**
 * 清理 JSON 响应
 */
const cleanJsonResponse = (response: string): string => {
  if (!response) return '';
  let cleaned = response.trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch) {
    cleaned = fencedMatch[1];
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '');
    cleaned = cleaned.replace(/```\s*$/, '');
  }
  return cleaned.trim();
};

/**
 * 判断当前模型/网关是否不支持流式返回
 */
const isStreamCapabilityUnsupportedError = (error: unknown): boolean => {
  const message = String((error as any)?.message || error || '').toLowerCase();
  return (
    message.includes('response body is empty') ||
    (
      (message.includes('stream') || message.includes('sse') || message.includes('text/event-stream')) &&
      (
        message.includes('unsupported') ||
        message.includes('not support') ||
        message.includes('not supported') ||
        message.includes('not implemented') ||
        message.includes('invalid parameter') ||
        message.includes('invalid param')
      )
    )
  );
};

/**
 * 构建 HTTP 错误对象
 */
const buildHttpError = async (res: Response): Promise<Error> => {
  let errorMessage = tc('HTTP 错误: {{status}}', { status: res.status });
  try {
    const errorData = await res.json();
    errorMessage = errorData.error?.message || errorMessage;
  } catch {
    try {
      const errorText = await res.text();
      if (errorText) errorMessage = errorText;
    } catch {
      // ignore
    }
  }
  return new Error(errorMessage);
};

/**
 * 调用对话模型 API
 */
export const callChatApi = async (
  options: ChatOptions,
  model?: ChatModelDefinition
): Promise<string> => {
  // 获取当前激活的模型
  const activeModel = model || getActiveChatModel();
  if (!activeModel) {
    throw new Error(tc('没有可用的对话模型'));
  }

  // 获取 API 配置
  const apiKey = getApiKeyForModel(activeModel.id);
  if (!apiKey) {
    throw new ApiKeyError(tc('API Key 缺失，请在设置中配置 API Key'));
  }

  const apiBase = getApiBaseUrlForModel(activeModel.id);
  const endpoint = activeModel.endpoint || '/v1/chat/completions';
  const apiModel = activeModel.apiModel || activeModel.id;

  // 合并参数
  const params: ChatModelParams = {
    ...activeModel.params,
    ...options.overrideParams,
  };

  // 构建请求体
  const messages: any[] = [];
  if (options.systemPrompt) {
    messages.push({ role: 'system', content: options.systemPrompt });
  }
  messages.push({ role: 'user', content: options.prompt });

  const requestBody: any = {
    model: apiModel,
    messages,
  };
  if (!shouldOmitChatTemperature(apiModel)) {
    requestBody.temperature = params.temperature;
  }
  if (params.maxTokens !== undefined) {
    requestBody[getChatMaxTokensParam(apiModel)] = params.maxTokens;
  }
  if (params.topP !== undefined) {
    requestBody.top_p = params.topP;
  }
  if (params.frequencyPenalty !== undefined) {
    requestBody.frequency_penalty = params.frequencyPenalty;
  }
  if (params.presencePenalty !== undefined) {
    requestBody.presence_penalty = params.presencePenalty;
  }

  // JSON 格式响应
  if (options.responseFormat === 'json') {
    requestBody.response_format = { type: 'json_object' };
  }

  // 超时控制
  const timeout = options.timeout || 600000; // 默认 10 分钟
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  const executeRequest = async (body: any): Promise<Response> =>
    retryOperation(async () => {
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw await buildHttpError(res);
      }

      return res;
    });

  const finalizeResponse = (content: string): string =>
    options.responseFormat === 'json' ? cleanJsonResponse(content) : content;

  const requestNonStream = async (): Promise<string> => {
    const response = await executeRequest(requestBody);
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    return finalizeResponse(content);
  };

  const requestStream = async (): Promise<string> => {
    const response = await executeRequest({
      ...requestBody,
      stream: true,
    });

    if (!response.body) {
      throw new Error('Response body is empty; cannot process stream response.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let boundaryIndex = buffer.indexOf('\n\n');
      while (boundaryIndex !== -1) {
        const chunk = buffer.slice(0, boundaryIndex).trim();
        buffer = buffer.slice(boundaryIndex + 2);

        if (chunk) {
          const lines = chunk.split('\n');
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const dataStr = line.replace(/^data:\s*/, '');

            if (dataStr === '[DONE]') {
              return finalizeResponse(fullText);
            }

            try {
              const payload = JSON.parse(dataStr);
              const delta =
                payload?.choices?.[0]?.delta?.content ||
                payload?.choices?.[0]?.message?.content ||
                '';
              if (delta) {
                fullText += delta;
              }
            } catch {
              // 忽略格式异常的 SSE 分片
            }
          }
        }

        boundaryIndex = buffer.indexOf('\n\n');
      }
    }

    return finalizeResponse(fullText);
  };

  try {
    try {
      return await requestStream();
    } catch (error) {
      if (!isStreamCapabilityUnsupportedError(error)) {
        throw error;
      }

      // 某些兼容网关不支持 SSE，回退到非流式请求
      return await requestNonStream();
    }
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(tc('请求超时 ({{seconds}}秒)', {
        seconds: Math.round(timeout / 1000),
      }));
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * 验证 API Key
 */
export const verifyApiKey = async (apiKey: string, baseUrl?: string): Promise<{ success: boolean; message: string }> => {
  try {
    const url = resolveApiBaseUrlThroughProxy(baseUrl, baseUrl ? undefined : 'antsk');

    const requestBody: Record<string, unknown> = {
      model: DEFAULT_CHAT_VERIFY_MODEL,
      messages: [{ role: 'user', content: '仅返回1' }],
      [getChatMaxTokensParam(DEFAULT_CHAT_VERIFY_MODEL)]: 5,
    };
    if (!shouldOmitChatTemperature(DEFAULT_CHAT_VERIFY_MODEL)) {
      requestBody.temperature = 0.1;
    }

    const response = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      let errorMessage = String(i18n.t('modelConfig:global.apiKey.verifyFailedStatus', { status: response.status }));
      try {
        const errorData = await response.json();
        errorMessage = errorData.error?.message || errorMessage;
      } catch {
        // ignore
      }
      return { success: false, message: errorMessage };
    }

    const data = await response.json();
    if (data.choices?.[0]?.message?.content !== undefined) {
      return { success: true, message: String(i18n.t('modelConfig:global.apiKey.verificationSuccess')) };
    } else {
      return { success: false, message: String(i18n.t('modelConfig:global.apiKey.invalidResponse')) };
    }
  } catch (error: any) {
    return { success: false, message: error.message || String(i18n.t('modelConfig:global.apiKey.networkError')) };
  }
};
