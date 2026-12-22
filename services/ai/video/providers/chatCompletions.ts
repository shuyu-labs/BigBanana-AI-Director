import { retryOperation } from '../../apiCore';
import { shouldOmitChatTemperature } from '../../../modelIdUtils';
import {
  ASYNC_VIDEO_TOTAL_TIMEOUT_MS,
  ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
  extractVideoErrorMessage,
  extractMp4Url,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import { VideoProviderHandler } from '../types';

export const chatCompletionsVideoHandler: VideoProviderHandler = {
  id: 'chat-completions',
  generate: async (request) => {
    const actualModel = request.requestModel || request.resolvedVideoModelId || 'sora-2';
    const messages: any[] = [
      { role: 'user', content: request.prompt },
    ];

    if (request.preparedStartImage) {
      messages[0].content = [
        { type: 'text', text: request.prompt },
        {
          type: 'image_url',
          image_url: { url: request.preparedStartImage },
        },
      ];
    }

    if (request.preparedEndImage && Array.isArray(messages[0].content)) {
      messages[0].content.push({
        type: 'image_url',
        image_url: { url: request.preparedEndImage },
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ASYNC_VIDEO_TOTAL_TIMEOUT_MS);

    try {
      const response = await retryOperation(async () => {
        const requestBody: Record<string, unknown> = {
          model: actualModel,
          messages,
          stream: false,
        };
        if (!shouldOmitChatTemperature(actualModel)) {
          requestBody.temperature = 0.7;
        }

        request.beforeSubmit?.();
        const res = await fetch(`${request.apiBase}/v1/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${request.apiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        if (!res.ok) {
          if (res.status === 400) {
            throw new Error(tv('提示词可能包含不安全或违规内容，未能处理。请修改后重试。'));
          }
          if (res.status === 500) {
            throw new Error(tv('当前请求较多，暂时未能处理成功，请稍后重试。'));
          }

          let errorMessage = `HTTP error: ${res.status}`;
          try {
            const errorData = await res.json();
            errorMessage = extractVideoErrorMessage(errorData, errorMessage);
          } catch {
            const errorText = await res.text();
            if (errorText) {
              errorMessage = errorText;
            }
          }
          throw new Error(toFriendlyVideoErrorMessage(errorMessage));
        }

        return res;
      }, 1);

      clearTimeout(timeoutId);

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || '';
      const videoUrl = extractMp4Url(content);

      if (!videoUrl) {
        throw new Error(tv('视频生成失败：未返回视频地址。'));
      }

      return videoUrl;
    } catch (error: any) {
      clearTimeout(timeoutId);
      if (error?.name === 'AbortError') {
        throw new Error(tv('视频生成超时 ({{minutes}}分钟)', {
          minutes: ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
        }));
      }
      throw error;
    }
  },
};
