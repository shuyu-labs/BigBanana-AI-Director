import { fitImageToSizeWithoutCropping, getSoraVideoSize } from '../../apiCore';
import {
  ASYNC_VIDEO_CREATE_TIMEOUT_MS,
  ASYNC_VIDEO_DOWNLOAD_TIMEOUT_MS,
  ASYNC_VIDEO_POLL_INTERVAL_MS,
  ASYNC_VIDEO_STATUS_TIMEOUT_MS,
  extractVideoErrorMessage,
  extractVideoUrlFromTaskPayload,
  fetchWithTimeout,
  isRetryablePollingError,
  normalizeGatewayVideoTaskStatus,
  resolveAsyncVideoTotalTimeoutMs,
  safeJsonParse,
  sleep,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import { ResolvedVideoGenerationRequest } from '../types';
import { VideoDownloadError } from '../../../videoDownloadService';

type OpenAiAsyncProviderOptions = {
  defaultModel: string;
  label: string;
  supportsEndFrame: boolean;
  useReferenceArray: boolean;
  includeAllReferenceImagesAsArray?: boolean;
  maxReferenceImages?: number;
  referenceImageRange?: { min: number; max: number; insufficientImagesKey: string };
  injectImageAnnotations?: boolean;
  imageAnnotationStyle?: 'compact' | 'openai';
  createPayloadMode?: 'form-data' | 'json-images';
  formDataResolution?: string;
  includeAspectRatioDimensionsInJsonPayload?: boolean;
  jsonAspectRatioSizeSeparator?: 'x' | '*';
};

type ReferenceItem = {
  image: string;
  annotation?: string;
  kind?: 'start' | 'end' | 'reference';
};

export const dedupeReferenceItems = (
  items: Array<{ image?: string; annotation?: string; kind?: ReferenceItem['kind'] }>
): ReferenceItem[] => {
  const output: ReferenceItem[] = [];
  const seen = new Set<string>();

  items.forEach((item) => {
    const normalized = String(item.image || '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    output.push({
      image: normalized,
      annotation: item.annotation,
      kind: item.kind,
    });
  });

  return output;
};

const buildPromptWithImageAnnotations = (prompt: string, imageAnnotations: string[]): string => {
  const normalizedAnnotations = imageAnnotations
    .map((annotation) => String(annotation || '').trim())
    .filter(Boolean);

  if (normalizedAnnotations.length === 0) {
    return prompt;
  }

  if (/@(?:图片|图|image)\s*\d+/i.test(prompt)) {
    return prompt;
  }

  const annotationBlock = normalizedAnnotations
    .map((annotation, index) => `@Image${index + 1}：${annotation}`)
    .join('\n');

  return `${annotationBlock}

请严格按照 @Image 编号理解参考图作用。若提供首帧，则默认 @Image1 为首帧/起始构图，后续图片为场景、角色、道具等参考图。请保持各参考图对应的主体、物件、空间关系和身份边界清晰，不要混淆。

${prompt}`;
};

export const buildPromptWithCompactImageAnnotations = (
  prompt: string,
  imageAnnotations: string[],
  style: 'compact' | 'vidu' = 'compact'
): string => {
  const normalizedAnnotations = imageAnnotations
    .map((annotation) => String(annotation || '').trim())
    .filter(Boolean);

  if (normalizedAnnotations.length === 0) {
    return prompt;
  }

  if (style === 'compact' && /@(?:(?:图片|image)\s*)?\d+/i.test(prompt)) {
    return prompt;
  }

  const annotationBlock = normalizedAnnotations
    .map((annotation, index) => `${style === 'vidu' ? `[@${index + 1}]` : `@${index + 1}`}：${annotation}`)
    .join('\n');

  if (style === 'vidu') {
    return `${annotationBlock}

请严格按 [@编号] 理解场景、角色、道具和构图参考图，不要混淆主体身份。多参考图模式中的起始/结尾画面仅为内容参考，不是强制首尾帧。
${prompt}`;
  }

  return `${annotationBlock}

请严格按照 @编号 理解参考图作用。若提供首帧，则默认 @1 为首帧/起始构图，后续图片为场景、角色、道具等参考图。请保持各参考图对应的主体、物件、空间关系和身份边界清晰，不要混淆。
${prompt}`;
};

const resizeReferenceImageToPngDataUrl = async (
  image: string,
  targetWidth: number,
  targetHeight: number
): Promise<string> => {
  const cleanBase64 = image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const resizedBase64 = await fitImageToSizeWithoutCropping(
    cleanBase64,
    targetWidth,
    targetHeight
  );
  return `data:image/png;base64,${resizedBase64}`;
};

const getAspectRatioDimensions = (
  aspectRatio: ResolvedVideoGenerationRequest['aspectRatio']
): { width: number; height: number } | null => {
  const [width, height] = String(aspectRatio || '')
    .split(':')
    .map((value) => Number.parseInt(value, 10));

  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    return null;
  }

  return { width, height };
};



export const pollAndDownloadOpenAiAsyncVideo = async (
  request: ResolvedVideoGenerationRequest,
  resolvedModelName: string,
  taskId: string,
  options: { downloadContent?: boolean; completed?: boolean } = {}
): Promise<string> => {
  const downloadContent = options.downloadContent === true;
  const retryableClientStatuses = downloadContent ? [408, 409, 425, 429] : [408, 429];
  let videoId: string | null = downloadContent && options.completed ? taskId : null;
  let videoUrlFromStatus: string | null = null;
  const startTime = Date.now();
  const totalTimeoutMs = resolveAsyncVideoTotalTimeoutMs(resolvedModelName);
  const totalTimeoutMinutes = Math.ceil(totalTimeoutMs / 60000);

  while (!videoId && Date.now() - startTime < totalTimeoutMs) {
    await sleep(ASYNC_VIDEO_POLL_INTERVAL_MS);

    let statusResponse: Response;
    try {
      statusResponse = await fetchWithTimeout(
        `${request.apiBase}/v1/videos/${encodeURIComponent(taskId)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${request.apiKey}`,
          },
        },
        ASYNC_VIDEO_STATUS_TIMEOUT_MS,
        `${resolvedModelName} status query timed out`
      );
    } catch (error: any) {
      if (isRetryablePollingError(error)) {
        console.warn(`${resolvedModelName} status polling failed, retrying...`, error?.message || error);
        continue;
      }
      throw error;
    }

    const statusData = await safeJsonParse(statusResponse);

    if (!statusResponse.ok) {
      if (statusResponse.status >= 400 && statusResponse.status < 500 &&
          !retryableClientStatuses.includes(statusResponse.status)) {
        throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
          statusData,
          `${resolvedModelName} task query failed: HTTP ${statusResponse.status}`
        )));
      }
      console.warn(`${resolvedModelName} task query failed, retrying...`);
      continue;
    }

    if (downloadContent && (!statusData || typeof statusData !== 'object' || Array.isArray(statusData))) {
      throw new Error(tv('videoGateway.invalidStatusResponse'));
    }
    const status = downloadContent
      ? normalizeGatewayVideoTaskStatus(statusData.status)
      : String(statusData?.status || '').toLowerCase();

    if (status === 'completed' || status === 'succeeded') {
      videoUrlFromStatus = extractVideoUrlFromTaskPayload(statusData);
      if (downloadContent) {
        videoId = taskId;
      } else if (statusData.id && String(statusData.id).startsWith('video_')) {
        videoId = statusData.id;
      } else {
        videoId = statusData.output_video || statusData.video_id || statusData.outputs?.[0]?.id || statusData.id;
      }
      if (!videoId && Array.isArray(statusData.outputs) && statusData.outputs.length > 0) {
        videoId = statusData.outputs[0];
      }
      break;
    }

    if (status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled') {
      request.onTaskFailed?.();
      if (downloadContent) {
        throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
          statusData,
          tv('videoGateway.generationFailed')
        )));
      }
      const errorMessage =
        statusData?.error?.message ||
        statusData?.error?.code ||
        statusData?.message ||
        tv('未知错误');
      throw new Error(toFriendlyVideoErrorMessage(errorMessage));
    }
  }

  if (!videoId && !videoUrlFromStatus) {
    throw new Error(tv('视频生成超时 ({{minutes}}分钟) 或未返回视频 ID', {
      minutes: totalTimeoutMinutes,
    }));
  }

  if (videoUrlFromStatus && !downloadContent) {
    return videoUrlFromStatus;
  }

  const maxDownloadAttempts = 3;
  const downloadTimeoutMs = ASYNC_VIDEO_DOWNLOAD_TIMEOUT_MS;
  const downloadUrl = `${request.apiBase}/v1/videos/${encodeURIComponent(videoId || taskId)}/content`;

  for (let attempt = 1; attempt <= maxDownloadAttempts; attempt += 1) {
    const downloadController = new AbortController();
    const timeoutId = setTimeout(() => downloadController.abort(), downloadTimeoutMs);

    try {
      const downloadResponse = await fetch(downloadUrl, {
        method: 'GET',
        headers: {
          Accept: '*/*',
          Authorization: `Bearer ${request.apiKey}`,
        },
        signal: downloadController.signal,
      });

      if (!downloadResponse.ok) {
        if (downloadContent) {
          throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
            await safeJsonParse(downloadResponse),
            tv('下载视频失败: HTTP {{status}}', { status: downloadResponse.status })
          )));
        }
        throw new Error(tv('下载视频失败: HTTP {{status}}', { status: downloadResponse.status }));
      }

      const contentType = (downloadResponse.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (contentType.startsWith('video/') || (downloadContent && contentType === 'application/octet-stream')) {
        const videoBlob = await downloadResponse.blob();
        if (videoBlob.size === 0) {
          throw new Error(tv('下载视频失败：返回的视频文件为空'));
        }
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error(tv('视频转 base64 失败')));
          reader.readAsDataURL(videoBlob);
        });
      }

      if (downloadContent) {
        throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
          await safeJsonParse(downloadResponse),
          tv('videoGateway.invalidContent')
        )));
      }
      const downloadData = await downloadResponse.json();
      const videoUrl = downloadData.url || downloadData.video_url || downloadData.download_url;
      if (!videoUrl) {
        throw new Error(tv('未获取到视频下载地址'));
      }
      return videoUrl;
    } catch (error: any) {
      if (attempt === maxDownloadAttempts) {
        const finalError = error?.name === 'AbortError'
          ? new Error(tv('下载视频超时 (15分钟)'))
          : error;
        throw new VideoDownloadError(downloadUrl, attempt, finalError);
      }

      await sleep(5000 * attempt);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error(tv('下载视频失败：已达到最大重试次数'));
};

export const generateOpenAiAsyncVideo = async (
  request: ResolvedVideoGenerationRequest,
  options: OpenAiAsyncProviderOptions
): Promise<string> => {
  const resolvedModelName = request.requestModel || request.resolvedVideoModelId || options.defaultModel;
  const endImage = options.supportsEndFrame ? request.preparedEndImage : undefined;
  if (!options.supportsEndFrame && request.preparedEndImage) {
    console.warn(`Capability routing: ${resolvedModelName} does not accept an end frame. End frame will be ignored.`);
  }
  let referenceItems = dedupeReferenceItems(
    options.includeAllReferenceImagesAsArray
      ? [
          {
            image: request.preparedStartImage,
            annotation: request.startImageAnnotation || '首帧参考图。',
            kind: 'start',
          },
          {
            image: endImage,
            annotation: request.endImageAnnotation || '尾帧参考图。',
            kind: 'end',
          },
          ...request.preparedReferenceImages.map((image, index) => ({
            image,
            annotation: request.referenceAnnotations?.[index],
            kind: 'reference' as const,
          })),
        ]
      : [
          {
            image: request.preparedStartImage,
            annotation: request.startImageAnnotation || '首帧参考图。',
            kind: 'start',
          },
          {
            image: endImage,
            annotation: request.endImageAnnotation || '尾帧参考图。',
            kind: 'end',
          },
        ]
  );

  const range = options.referenceImageRange;
  if (range && referenceItems.length < range.min) {
    throw new Error(tv(range.insufficientImagesKey));
  }
  if (range && referenceItems.length > range.max) {
    throw new Error(tv('videoGateway.tooManyReferenceImages', { model: resolvedModelName, max: range.max }));
  }
  if (typeof options.maxReferenceImages === 'number' && options.maxReferenceImages > 0) {
    referenceItems = referenceItems.slice(0, options.maxReferenceImages);
  }

  const videoSize = getSoraVideoSize(request.aspectRatio);
  const [videoWidth, videoHeight] = videoSize.split('x').map(Number);
  const finalPrompt = options.injectImageAnnotations
    ? (options.imageAnnotationStyle === 'openai'
      ? buildPromptWithImageAnnotations
      : buildPromptWithCompactImageAnnotations)(
        request.prompt,
        referenceItems.flatMap((item) => {
          const annotation = item.annotation?.trim() || (range ? tv('videoGateway.referenceImage') : '');
          return annotation ? [annotation] : [];
        })
      )
    : request.prompt;
  let createRequestInit: RequestInit;

  if (options.createPayloadMode === 'json-images') {
    const images: string[] = [];
    for (const referenceItem of referenceItems) {
      images.push(
        await resizeReferenceImageToPngDataUrl(referenceItem.image, videoWidth, videoHeight)
      );
    }

    const jsonPayload: {
      model: string;
      prompt: string;
      images: string[];
      size: string;
      seconds: string;
      width?: number;
      height?: number;
    } = {
      model: resolvedModelName,
      prompt: finalPrompt,
      images,
      size: String(request.aspectRatio).replace(':', options.jsonAspectRatioSizeSeparator || 'x'),
      seconds: String(request.duration),
    };

    if (options.includeAspectRatioDimensionsInJsonPayload) {
      const aspectRatioDimensions = getAspectRatioDimensions(request.aspectRatio);
      if (aspectRatioDimensions) {
        jsonPayload.width = aspectRatioDimensions.width;
        jsonPayload.height = aspectRatioDimensions.height;
      }
    }

    createRequestInit = {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${request.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(jsonPayload),
    };
  } else {
    const formData = new FormData();
    formData.append('model', resolvedModelName);
    formData.append('prompt', finalPrompt);
    formData.append('seconds', String(request.duration));
    formData.append('size', videoSize);
    if (options.formDataResolution) {
      formData.append('resolution', options.formDataResolution);
    }

    const appendReference = async (base64: string, filename: string, fieldName: string) => {
      const resizedImageDataUrl = await resizeReferenceImageToPngDataUrl(
        base64,
        videoWidth,
        videoHeight
      );
      const resizedBase64 = resizedImageDataUrl.replace(/^data:image\/png;base64,/, '');
      const byteCharacters = atob(resizedBase64);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i += 1) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: 'image/png' });
      formData.append(fieldName, blob, filename);
    };

    if (options.useReferenceArray && referenceItems.length >= 2) {
      for (let index = 0; index < referenceItems.length; index += 1) {
        await appendReference(referenceItems[index].image, `reference-${index + 1}.png`, 'input_reference[]');
      }
    } else if (referenceItems.length >= 1) {
      await appendReference(referenceItems[0].image, 'reference.png', 'input_reference');
    }

    createRequestInit = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${request.apiKey}`,
      },
      body: formData,
    };
  }

  request.beforeSubmit?.();
  const createResponse = await fetchWithTimeout(
    `${request.apiBase}/v1/videos`,
    createRequestInit,
    ASYNC_VIDEO_CREATE_TIMEOUT_MS,
    `Creating ${resolvedModelName} video task timed out`
  );

  if (!createResponse.ok) {
    let errorMessage = createResponse.status === 400
      ? tv('提示词可能包含不安全或违规内容，未能处理。请修改后重试。')
      : createResponse.status === 500
        ? tv('当前请求较多，暂时未能处理成功，请稍后重试。')
        : `Failed to create video task: HTTP ${createResponse.status}`;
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
  if (!taskId) {
    throw new Error(tv('创建视频任务失败：未返回任务 ID'));
  }
  request.onTaskCreated?.(taskId);
  return pollAndDownloadOpenAiAsyncVideo(request, resolvedModelName, taskId);
};
