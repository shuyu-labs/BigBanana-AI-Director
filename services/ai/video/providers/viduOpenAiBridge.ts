import {
  ASYNC_VIDEO_CREATE_TIMEOUT_MS,
  extractVideoErrorMessage,
  extractVideoUrlFromTaskPayload,
  fetchWithTimeout,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import { ResolvedVideoGenerationRequest } from '../types';
import {
  buildPromptWithCompactImageAnnotations,
  dedupeReferenceItems,
  pollAndDownloadOpenAiAsyncVideo,
} from './openaiAsyncBase';
import {
  isViduQ4VideoModelId,
  resolveMaxVideoInputImagesForModel,
} from '../../../videoModelCapabilities';

export const buildViduVideoPayload = (
  request: ResolvedVideoGenerationRequest,
  resolution: string = '720p'
) => {
  const model = request.requestModel || request.resolvedVideoModelId || 'viduq3-turbo';
  const isQ4 = isViduQ4VideoModelId(model);
  const minDuration = isQ4 ? 3 : 1;
  if (!Number.isInteger(request.duration) || request.duration < minDuration || request.duration > 16) {
    throw new Error(tv('Vidu 时长必须为 {{min}}-16 秒的整数。', { min: minDuration }));
  }
  if (request.preparedEndImage && (!request.preparedStartImage || isQ4)) {
    throw new Error(tv('Vidu Q3 首尾帧需要首帧；Q4 不支持尾帧，请改用参考图。'));
  }

  const frameItems = [
    ...(request.preparedStartImage ? [{
      image: request.preparedStartImage,
      annotation: request.startImageAnnotation || '起始构图参考图。',
    }] : []),
    ...(request.preparedEndImage ? [{
      image: request.preparedEndImage,
      annotation: request.endImageAnnotation || '结尾画面参考图。',
    }] : []),
  ];
  const frameImages = new Set(frameItems.map((item) => item.image));
  const referenceItems = dedupeReferenceItems(
    request.preparedReferenceImages.length > 0
      ? request.preparedReferenceImages.map((image, index) => ({
          image,
          annotation: request.referenceAnnotations?.[index] || `参考图 ${index + 1}。`,
        }))
      : (request.preparedReferenceSubjects || []).flatMap((subject) =>
          subject.images.map((image) => ({
            image,
            annotation: subject.annotation || subject.name,
          }))
        )
  ).filter((item) => !frameImages.has(item.image));
  const items = [...frameItems, ...referenceItems];
  const maxImages = resolveMaxVideoInputImagesForModel(model);
  if (items.length > maxImages) {
    throw new Error(tv('Vidu 输入图片不能超过 {{count}} 张。', { count: maxImages }));
  }
  if (isQ4 && items.length === 0) {
    throw new Error(tv('Vidu Q4 至少需要一张参考图。'));
  }
  if (!isQ4 && items.length === 2 && !request.preparedEndImage) {
    throw new Error(tv('Vidu Q3 两张图会作为首尾帧；多参考图需要至少三张图，请补充场景、角色或道具参考图。'));
  }

  const useReferenceMode = items.length >= (isQ4 ? 2 : 3);
  const prompt = useReferenceMode
    ? buildPromptWithCompactImageAnnotations(
        request.prompt,
        items.map((item, index) => item.annotation || `参考图 ${index + 1}。`),
        'vidu'
      )
    : request.prompt;
  if (!prompt.trim() || prompt.length > 20000) {
    throw new Error(tv('Vidu 提示词不能为空，且不能超过 20000 个字符。'));
  }

  return {
    model,
    prompt,
    seconds: String(request.duration),
    resolution,
    audio: true,
    aspect_ratio: request.aspectRatio,
    images: items.map((item) => item.image),
  };
};

export const generateViduOpenAiBridgeVideo = async (
  request: ResolvedVideoGenerationRequest
): Promise<string> => {
  const payload = buildViduVideoPayload(request);
  const body = JSON.stringify(payload);
  if (new TextEncoder().encode(body).byteLength > 20 * 1024 * 1024) {
    throw new Error(tv('Vidu 请求体超过 20 MB，请压缩参考图后重试。'));
  }

  request.beforeSubmit?.();
  const createResponse = await fetchWithTimeout(
    `${request.apiBase}/v1/videos`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${request.apiKey}`,
      },
      body,
    },
    ASYNC_VIDEO_CREATE_TIMEOUT_MS,
    `Creating ${payload.model} video task timed out`
  );

  if (!createResponse.ok) {
    let errorMessage = `Failed to create video task: HTTP ${createResponse.status}`;
    const errorText = await createResponse.text();
    try {
      const errorData = errorText ? JSON.parse(errorText) : null;
      errorMessage = extractVideoErrorMessage(errorData, errorMessage);
    } catch {
      if (errorText) {
        errorMessage = errorText;
      }
    }

    throw new Error(toFriendlyVideoErrorMessage(errorMessage));
  }

  const createData = await createResponse.json();
  const taskId = createData.id || createData.task_id;
  if (taskId) request.onTaskCreated?.(taskId);
  if (createData.status === 'failed') {
    request.onTaskFailed?.();
    throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
      createData,
      tv('Vidu 视频生成失败。')
    )));
  }
  if (createData.status === 'completed') {
    const videoUrl = extractVideoUrlFromTaskPayload(createData);
    if (videoUrl) return videoUrl;
  }
  if (!taskId) {
    throw new Error('Failed to create video task: missing task ID.');
  }

  return pollAndDownloadOpenAiAsyncVideo(request, payload.model, taskId);
};
