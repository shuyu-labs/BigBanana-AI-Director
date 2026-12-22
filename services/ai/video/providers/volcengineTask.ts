import { parseHttpError } from '../../apiCore';
import {
  isDoubaoTaskReferenceVideoModelId,
  MAX_DOUBAO_SEEDANCE_REFERENCE_INPUT_IMAGES,
} from '../../../videoModelCapabilities';
import {
  ASYNC_VIDEO_CREATE_TIMEOUT_MS,
  ASYNC_VIDEO_POLL_INTERVAL_MS,
  ASYNC_VIDEO_STATUS_TIMEOUT_MS,
  ASYNC_VIDEO_TOTAL_TIMEOUT_MS,
  ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
  extractVideoUrlFromTaskPayload,
  fetchWithTimeout,
  isRetryablePollingError,
  mapVolcengineRatio,
  normalizeEndpoint,
  safeJsonParse,
  sleep,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import { ResolvedVideoGenerationRequest, VideoProviderHandler } from '../types';

const VOLCENGINE_TASK_DEFAULT_ENDPOINT = '/api/v3/contents/generations/tasks';
const VOLCENGINE_DEFAULT_MODEL = 'doubao-seedance-1-5-pro-251215';

const buildVolcengineTaskContent = (request: ResolvedVideoGenerationRequest): any[] => {
  const content: any[] = [
    {
      type: 'text',
      text: request.prompt,
    },
  ];

  const useReferenceMode = isDoubaoTaskReferenceVideoModelId(request.normalizedRequestModel);

  if (useReferenceMode) {
    const uniqueReferenceImages = Array.from(
      new Set(
        [
          request.preparedStartImage,
          request.preparedEndImage,
          ...(request.preparedReferenceImages || []),
        ].filter(Boolean) as string[]
      )
    ).slice(0, MAX_DOUBAO_SEEDANCE_REFERENCE_INPUT_IMAGES);

    uniqueReferenceImages.forEach((image) => {
      content.push({
        type: 'image_url',
        image_url: {
          url: image,
        },
        role: 'reference_image',
      });
    });

    return content;
  }

  if (request.preparedStartImage) {
    content.push({
      type: 'image_url',
      image_url: {
        url: request.preparedStartImage,
      },
    });
  }

  if (request.preparedEndImage) {
    content.push({
      type: 'image_url',
      image_url: {
        url: request.preparedEndImage,
      },
    });
  }

  return content;
};

export const volcengineTaskVideoHandler: VideoProviderHandler = {
  id: 'volcengine-task',
  generate: async (request) => {
    const taskEndpoint = normalizeEndpoint(request.resolvedEndpoint, VOLCENGINE_TASK_DEFAULT_ENDPOINT);
    const content = buildVolcengineTaskContent(request);
    const hasImageInput = content.some((item) => item?.type === 'image_url');

    const ratio = mapVolcengineRatio(request.aspectRatio, hasImageInput);
    request.beforeSubmit?.();
    const createResponse = await fetchWithTimeout(
      `${request.apiBase}${taskEndpoint}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${request.apiKey}`,
        },
        body: JSON.stringify({
          model: request.requestModel || request.resolvedVideoModelId || VOLCENGINE_DEFAULT_MODEL,
          content,
          ratio,
          duration: request.duration,
          watermark: false,
        }),
      },
      ASYNC_VIDEO_CREATE_TIMEOUT_MS,
      tv('创建 Volcengine 视频任务超时')
    );

    if (!createResponse.ok) {
      if (createResponse.status === 400) {
        throw new Error(tv('提示词或输入图片不符合要求，请调整后重试。'));
      }
      if (createResponse.status >= 500) {
        throw new Error(tv('火山引擎服务繁忙，请稍后重试。'));
      }
      throw await parseHttpError(createResponse);
    }

    const createData = await safeJsonParse(createResponse);
    const taskId =
      createData?.id ||
      createData?.task_id ||
      createData?.data?.id ||
      createData?.data?.task_id;

    if (!taskId) {
      throw new Error(tv('创建视频任务失败：未返回任务 ID'));
    }

    request.onTaskCreated?.(taskId);
    return pollVolcengineTask(request, String(taskId));
  },
  poll: (request, taskId) => pollVolcengineTask(request, taskId),
};

const pollVolcengineTask: NonNullable<VideoProviderHandler['poll']> = async (request, taskId) => {
    const taskEndpoint = normalizeEndpoint(request.resolvedEndpoint, VOLCENGINE_TASK_DEFAULT_ENDPOINT);
    const successStates = new Set(['succeeded', 'completed', 'success', 'done']);
    const failedStates = new Set(['failed', 'error', 'canceled', 'cancelled']);
    const startTime = Date.now();

    while (Date.now() - startTime < ASYNC_VIDEO_TOTAL_TIMEOUT_MS) {
      await sleep(ASYNC_VIDEO_POLL_INTERVAL_MS);

      let statusResponse: Response;
      try {
        statusResponse = await fetchWithTimeout(
          `${request.apiBase}${taskEndpoint}/${encodeURIComponent(taskId)}`,
          {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${request.apiKey}`,
            },
          },
          ASYNC_VIDEO_STATUS_TIMEOUT_MS,
          tv('Volcengine 状态查询超时')
        );
      } catch (error: any) {
        if (isRetryablePollingError(error)) {
          console.warn('Volcengine 状态查询失败，继续轮询...', error?.message || error);
          continue;
        }
        throw error;
      }

      if (!statusResponse.ok) {
        console.warn('Volcengine 任务查询失败，继续轮询...');
        continue;
      }

      const statusData = await safeJsonParse(statusResponse);
      const rawStatus = String(statusData?.status || statusData?.data?.status || '').toLowerCase();

      if (successStates.has(rawStatus)) {
        const videoUrl = extractVideoUrlFromTaskPayload(statusData);
        if (!videoUrl) {
          throw new Error(tv('任务已完成，但未返回视频地址'));
        }
        return videoUrl;
      }

      if (failedStates.has(rawStatus)) {
        request.onTaskFailed?.();
        const errorMessage =
          statusData?.error?.message ||
          statusData?.error?.code ||
          statusData?.message ||
          statusData?.msg ||
          tv('未知错误');
        throw new Error(toFriendlyVideoErrorMessage(errorMessage));
      }
    }

    throw new Error(tv('视频生成超时 ({{minutes}}分钟)', {
      minutes: ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
    }));
};
