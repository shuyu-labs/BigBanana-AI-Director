import {
  DEFAULT_VIDEO_PARAMS_GEMINI_OMNI,
  DEFAULT_VIDEO_PARAMS_KLING_4_5,
  DEFAULT_VIDEO_PARAMS_MUSE_2,
} from '../../../../types/model';
import {
  isGeminiOmniVideoModelId,
  isKling45VideoModelId,
  isMuseVideoModelId,
  MAX_GEMINI_OMNI_VIDEO_INPUT_IMAGES,
  MAX_MUSE_VIDEO_INPUT_IMAGES,
} from '../../../videoModelCapabilities';
import {
  ASYNC_VIDEO_CREATE_TIMEOUT_MS,
  extractVideoErrorMessage,
  fetchWithTimeout,
  normalizeGatewayVideoTaskStatus,
  safeJsonParse,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import type { ResolvedVideoGenerationRequest, VideoProviderHandler } from '../types';
import {
  buildPromptWithCompactImageAnnotations,
  dedupeReferenceItems,
  pollAndDownloadOpenAiAsyncVideo,
} from './openaiAsyncBase';

interface OmniMuseVideoPayload {
  model: string;
  prompt: string;
  duration: ResolvedVideoGenerationRequest['duration'];
  aspect_ratio: ResolvedVideoGenerationRequest['aspectRatio'];
  resolution: '720p' | '1080p';
  image_url?: string;
  reference_images?: string[];
  image_references?: string[];
}

export const buildOmniMuseVideoPayload = (
  request: ResolvedVideoGenerationRequest
): OmniMuseVideoPayload => {
  const rawModel = request.requestModel || request.resolvedVideoModelId;
  const isMuse = isMuseVideoModelId(rawModel);
  const isKling = isKling45VideoModelId(rawModel);
  const isOmni = isGeminiOmniVideoModelId(rawModel);
  if (!isMuse && !isKling && !isOmni) {
    throw new Error(tv('videoGateway.unsupportedModel', { model: rawModel }));
  }
  const model = isMuse ? 'muse-video-2' : isKling ? 'kling-4.5' : rawModel;
  const profile = isMuse
    ? DEFAULT_VIDEO_PARAMS_MUSE_2
    : isKling
      ? DEFAULT_VIDEO_PARAMS_KLING_4_5
      : DEFAULT_VIDEO_PARAMS_GEMINI_OMNI;
  if (!Number.isInteger(request.duration) || !profile.supportedDurations.includes(request.duration)) {
    throw new Error(tv('videoGateway.invalidDuration', {
      model,
      min: profile.supportedDurations[0],
      max: profile.supportedDurations[profile.supportedDurations.length - 1],
    }));
  }
  if (!profile.supportedAspectRatios.includes(request.aspectRatio)) {
    throw new Error(tv('videoGateway.invalidAspectRatio', { model, ratio: request.aspectRatio }));
  }
  if (!request.prompt.trim()) {
    throw new Error(tv('videoGateway.emptyPrompt'));
  }

  const references = dedupeReferenceItems(
    request.preparedReferenceImages.length > 0
      ? request.preparedReferenceImages.map((image, index) => ({
          image,
          annotation: request.referenceAnnotations?.[index],
        }))
      : (request.preparedReferenceSubjects || []).flatMap((subject) =>
          subject.images.map((image) => ({ image, annotation: subject.annotation || subject.name }))
        )
  );
  const payload: OmniMuseVideoPayload = {
    model,
    prompt: request.prompt,
    duration: request.duration,
    aspect_ratio: request.aspectRatio,
    resolution: isKling ? '1080p' : '720p',
  };

  if (isMuse) {
    if (request.preparedEndImage) {
      throw new Error(tv('videoGateway.museReferenceOnly'));
    }
    // Muse Video 2 只接受 reference_images 参考图数组，拒绝 image / input_reference / image_url 等单帧字段。
    // 首帧或九宫格整图作为第一张参考图，与场景/角色/道具参考图一起放入数组（含首帧最多 10 张）。
    const items = dedupeReferenceItems([
      { image: request.preparedStartImage, annotation: request.startImageAnnotation || 'Opening composition.' },
      ...references,
    ]);
    if (items.length > 0) {
      if (items.length > MAX_MUSE_VIDEO_INPUT_IMAGES) {
        throw new Error(tv('videoGateway.tooManyReferences', { count: MAX_MUSE_VIDEO_INPUT_IMAGES }));
      }
      payload.reference_images = items.map((item) => item.image);
      payload.prompt = buildPromptWithCompactImageAnnotations(
        request.prompt,
        items.map((item, index) => item.annotation || `Reference image ${index + 1}.`)
      );
    }
    return payload;
  }

  if (isKling) {
    if (request.preparedEndImage || references.length > 0) {
      throw new Error(tv('videoGateway.klingSingleFrame'));
    }
    if (request.preparedStartImage) payload.image_url = request.preparedStartImage;
    return payload;
  }

  if (request.preparedEndImage) {
    throw new Error(tv('videoGateway.omniReferenceOnly'));
  }
  const items = dedupeReferenceItems([
    { image: request.preparedStartImage, annotation: request.startImageAnnotation || 'Opening composition.' },
    ...references,
  ]);
  if (items.length > 0) {
    if (items.length > MAX_GEMINI_OMNI_VIDEO_INPUT_IMAGES) {
      throw new Error(tv('videoGateway.tooManyReferences', { count: MAX_GEMINI_OMNI_VIDEO_INPUT_IMAGES }));
    }
    payload.image_references = items.map((item) => item.image);
    payload.prompt = buildPromptWithCompactImageAnnotations(
      request.prompt,
      items.map((item, index) => item.annotation || `Reference image ${index + 1}.`)
    );
  }

  return payload;
};

export const generateOmniMuseVideo = async (
  request: ResolvedVideoGenerationRequest
): Promise<string> => {
  const payload = buildOmniMuseVideoPayload(request);
  request.beforeSubmit?.();
  const response = await fetchWithTimeout(
    `${request.apiBase}/v1/videos`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${request.apiKey}`,
      },
      body: JSON.stringify(payload),
    },
    ASYNC_VIDEO_CREATE_TIMEOUT_MS,
    tv('videoGateway.createTimeout', { model: payload.model })
  );
  const data = await safeJsonParse(response);
  if (!response.ok) {
    throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
      data,
      tv('videoGateway.createFailed', { status: response.status })
    )));
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(tv('videoGateway.invalidResponse'));
  }
  // A new/unknown provider status must not cost us the ID of an accepted job.
  const taskId = data.id || data.task_id || data.request_id;
  if (typeof taskId === 'string' && taskId.trim()) request.onTaskCreated?.(taskId.trim());
  const status = data.status === undefined ? 'pending' : normalizeGatewayVideoTaskStatus(data.status);
  if (status === 'failed') {
    request.onTaskFailed?.();
    throw new Error(toFriendlyVideoErrorMessage(extractVideoErrorMessage(
      data,
      tv('videoGateway.generationFailed')
    )));
  }
  if (typeof taskId !== 'string' || !taskId.trim()) {
    throw new Error(tv('videoGateway.missingTaskId'));
  }

  // The bridge returns an authenticated /content path, not a public video URL.
  return pollAndDownloadOpenAiAsyncVideo(request, payload.model, taskId.trim(), {
    downloadContent: true,
    completed: status === 'completed',
  });
};

export const omniMuseAsyncVideoHandler: VideoProviderHandler = {
  id: 'omni-muse-async',
  generate: generateOmniMuseVideo,
};
