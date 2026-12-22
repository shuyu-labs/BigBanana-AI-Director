import { AspectRatio } from '../../../../core/types';
import { fitImageToSizeWithoutCropping, parseHttpError } from '../../apiCore';
import {
  ASYNC_VIDEO_CREATE_TIMEOUT_MS,
  ASYNC_VIDEO_POLL_INTERVAL_MS,
  ASYNC_VIDEO_STATUS_TIMEOUT_MS,
  ASYNC_VIDEO_TOTAL_TIMEOUT_MS,
  ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
  extractVideoUrlFromTaskPayload,
  fetchWithTimeout,
  isRetryablePollingError,
  safeJsonParse,
  sleep,
  toFriendlyVideoErrorMessage,
  tv,
} from '../shared';
import { ViduReferenceSubject, VideoProviderHandler } from '../types';
import {
  isViduQ2VideoModelId,
  isViduQ3VideoModelId,
  isViduQ4VideoModelId,
} from '../../../videoModelCapabilities';
import { buildViduVideoPayload } from './viduOpenAiBridge';

const VIDU_IMAGE_TO_VIDEO_ENDPOINT = '/ent/v2/img2video';
const VIDU_REFERENCE_TO_VIDEO_ENDPOINT = '/ent/v2/reference2video';
const VIDU_START_END_TO_VIDEO_ENDPOINT = '/ent/v2/start-end2video';
const VIDU_TASK_QUERY_ENDPOINT = '/ent/v2/tasks';
const VIDU_DEFAULT_MODEL = 'viduq3-turbo';
const VIDU_DEFAULT_RESOLUTION = '1080p';
const VIDU_MAX_INPUT_IMAGES = 7;
const VIDU_MAX_SUBJECTS = 7;
const VIDU_MAX_IMAGES_PER_SUBJECT = 3;
const VIDU_AUDIO_TYPE = 'all';
const VIDU_IMAGE_OUTPUT_QUALITY = 0.82;

const getViduVideoSize = (aspectRatio: AspectRatio): { width: number; height: number } => {
  if (aspectRatio === '9:16') {
    return { width: 1080, height: 1920 };
  }
  return { width: 1920, height: 1080 };
};

const fetchViduViaProxy = async (
  path: string,
  apiKey: string,
  method: 'GET' | 'POST',
  body: any,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> =>
  fetchWithTimeout(
    '/api/cutos/vidu',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        method,
        path,
        apiKey,
        body,
      }),
    },
    timeoutMs,
    timeoutMessage
  );

const resizeViduInputImage = async (
  image: string,
  aspectRatio: AspectRatio
): Promise<string> => {
  if (!image.startsWith('data:')) {
    return image;
  }

  const cleanBase64 = image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const { width, height } = getViduVideoSize(aspectRatio);
  const resizedBase64 = await fitImageToSizeWithoutCropping(cleanBase64, width, height);
  return await compressViduDataUrl(`data:image/png;base64,${resizedBase64}`);
};

const compressViduDataUrl = async (dataUrl: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to create canvas context for Vidu image compression.'));
          return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', VIDU_IMAGE_OUTPUT_QUALITY));
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = () => reject(new Error('Failed to decode Vidu input image.'));
    img.src = dataUrl;
  });

const extractViduVideoUrlFromTaskPayload = (payload: any): string | null => {
  const creationGroups = [
    payload?.creations,
    payload?.data?.creations,
    payload?.task?.creations,
  ];

  for (const creations of creationGroups) {
    if (!Array.isArray(creations)) continue;
    const matched = creations.find((creation) => typeof creation?.url === 'string' && creation.url.trim());
    if (matched?.url) {
      return matched.url.trim();
    }
  }

  return extractVideoUrlFromTaskPayload(payload);
};

type ViduReferenceItem = {
  image: string;
  annotation?: string;
};

type ViduSubjectItem = {
  name: string;
  images: string[];
  annotation?: string;
};

const dedupeViduReferenceItems = (
  items: Array<{ image?: string; annotation?: string }>
): ViduReferenceItem[] => {
  const output: ViduReferenceItem[] = [];
  const seen = new Set<string>();

  items.forEach((item) => {
    const normalized = String(item.image || '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    output.push({
      image: normalized,
      annotation: item.annotation,
    });
  });

  return output;
};

const normalizeViduSubjectName = (name: string, fallback: string): string => {
  const normalized = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || fallback;
};

const dedupeViduSubjectItems = (subjects: ViduSubjectItem[]): ViduSubjectItem[] => {
  const output: ViduSubjectItem[] = [];
  const seenNames = new Set<string>();
  let totalImages = 0;

  subjects.forEach((subject, index) => {
    if (output.length >= VIDU_MAX_SUBJECTS || totalImages >= VIDU_MAX_INPUT_IMAGES) {
      return;
    }

    const remainingImageBudget = VIDU_MAX_INPUT_IMAGES - totalImages;
    const dedupedImages: string[] = [];
    const seenImages = new Set<string>();

    (subject.images || []).forEach((image) => {
      const normalized = String(image || '').trim();
      if (
        !normalized ||
        seenImages.has(normalized) ||
        dedupedImages.length >= VIDU_MAX_IMAGES_PER_SUBJECT ||
        dedupedImages.length >= remainingImageBudget
      ) {
        return;
      }
      seenImages.add(normalized);
      dedupedImages.push(normalized);
    });

    if (dedupedImages.length === 0) {
      return;
    }

    let normalizedName = normalizeViduSubjectName(subject.name, `subject_${index + 1}`);
    if (seenNames.has(normalizedName)) {
      let suffix = 2;
      while (seenNames.has(`${normalizedName}_${suffix}`)) {
        suffix += 1;
      }
      normalizedName = `${normalizedName}_${suffix}`;
    }

    seenNames.add(normalizedName);
    totalImages += dedupedImages.length;
    output.push({
      name: normalizedName,
      images: dedupedImages,
      annotation: subject.annotation,
    });
  });

  return output;
};

const buildViduPromptWithImageAnnotations = (
  prompt: string,
  imageAnnotations: string[],
  options?: {
    supportsEndFrame?: boolean;
  }
): string => {
  if (imageAnnotations.length === 0) {
    return prompt;
  }

  if (/@(?:图片|image)\s*\d+/i.test(prompt)) {
    return prompt;
  }

  const annotationBlock = imageAnnotations
    .map((annotation, index) => `@图片${index + 1}：${annotation}`)
    .join('\n');

  const imageRoleGuide = options?.supportsEndFrame === false
    ? '请严格按图片编号理解各参考图用途：首帧负责起始构图与主体状态，场景图负责环境与光线，角色图负责人物身份与造型，道具图负责物件形态；如果某张图是合并图，请按说明区分其中多个主体，不要混淆。'
    : '请严格按图片编号理解各参考图用途：首帧负责起始构图与主体状态，尾帧负责结尾状态，场景图负责环境与光线，角色图负责人物身份与造型，道具图负责物件形态；如果某张图是合并图，请按说明区分其中多个主体，不要混淆。';

  return `${annotationBlock}

${imageRoleGuide}

${prompt}`;
};

const buildViduPromptWithSubjectAnnotations = (
  prompt: string,
  subjects: ViduSubjectItem[]
): string => {
  const annotatedSubjects = subjects.filter((subject) => subject.annotation);
  if (annotatedSubjects.length === 0) {
    return prompt;
  }

  if (/@[a-z0-9_-]+/i.test(prompt)) {
    return prompt;
  }

  const annotationBlock = annotatedSubjects
    .map((subject) => `@${subject.name}: ${subject.annotation}`)
    .join('\n');

  return `${annotationBlock}

请严格按 @主体名称 理解各主体参考图用途：@start_frame 负责起始构图与主体状态，@scene 负责环境与光线，@characters 负责角色身份与造型，@props 负责道具形态；不要混淆不同主体。

${prompt}`;
};

export const viduTaskVideoHandler: VideoProviderHandler = {
  id: 'vidu-task',
  generate: async (request) => {
    if (!request.preparedStartImage) {
      throw new Error(tv('Vidu 视频生成需要首帧图片。'));
    }

    const resolvedModelName = request.requestModel || request.resolvedVideoModelId || VIDU_DEFAULT_MODEL;
    const isQ3Model = isViduQ3VideoModelId(resolvedModelName);
    const isQ4Model = isViduQ4VideoModelId(resolvedModelName);
    const isQ2Model = isViduQ2VideoModelId(resolvedModelName);
    const shouldEnableAudio = isQ2Model || isQ3Model || isQ4Model;

    const [preparedStartImage, preparedRawEndImage, preparedReferenceImages, preparedReferenceSubjects] = await Promise.all([
      resizeViduInputImage(request.preparedStartImage, request.aspectRatio),
      request.preparedEndImage
        ? resizeViduInputImage(request.preparedEndImage, request.aspectRatio)
        : Promise.resolve(undefined),
      Promise.all(
        (request.preparedReferenceImages || []).map((image) =>
          resizeViduInputImage(image, request.aspectRatio)
        )
      ),
      Promise.all(
        (request.preparedReferenceSubjects || []).map(async (subject: ViduReferenceSubject) => ({
          ...subject,
          images: await Promise.all(
            (subject.images || []).map((image) => resizeViduInputImage(image, request.aspectRatio))
          ),
        }))
      ),
    ]);
    const preparedEndImage = isQ2Model ? undefined : preparedRawEndImage;

    const referenceItems = dedupeViduReferenceItems([
      {
        image: preparedStartImage,
        annotation: request.startImageAnnotation || '首帧参考图。',
      },
      {
        image: preparedEndImage,
        annotation: request.endImageAnnotation || '尾帧参考图。',
      },
      ...preparedReferenceImages.map((image, index) => ({
        image,
        annotation: request.referenceAnnotations?.[index],
      })),
    ]).slice(0, VIDU_MAX_INPUT_IMAGES);

    const subjectItems = isQ2Model
      ? dedupeViduSubjectItems([
          {
            name: 'start_frame',
            images: [preparedStartImage],
            annotation:
              request.startImageAnnotation ||
              '首帧主体，用于锁定起始构图、主体状态、光线和空间位置。',
          },
          ...preparedReferenceSubjects,
        ])
      : [];

    const bridgePayload = isQ3Model || isQ4Model
      ? buildViduVideoPayload({
          ...request,
          preparedStartImage,
          preparedEndImage,
          preparedReferenceImages,
          preparedReferenceSubjects,
        }, VIDU_DEFAULT_RESOLUTION)
      : undefined;
    const useReferenceMode = bridgePayload
      ? bridgePayload.images.length >= (isQ4Model ? 2 : 3)
      : isQ2Model && (subjectItems.length > 0 || referenceItems.length > 0);

    if (useReferenceMode && preparedEndImage) {
      console.warn(
        'Direct Vidu multi-reference mode detected. Routing to reference2video and treating the end frame as an additional annotated reference.'
      );
    }

    const payloadImages = bridgePayload?.images || (useReferenceMode
      ? referenceItems.map((item) => item.image)
      : preparedEndImage
        ? [preparedStartImage, preparedEndImage]
        : [preparedStartImage]);

    const prompt = bridgePayload?.prompt || (useReferenceMode
      ? (
          subjectItems.length > 0
            ? buildViduPromptWithSubjectAnnotations(request.prompt, subjectItems)
            : buildViduPromptWithImageAnnotations(
                request.prompt,
                referenceItems
                  .map((item) => item.annotation)
                  .filter(Boolean)
                  .slice(0, payloadImages.length) as string[],
                { supportsEndFrame: !isQ2Model }
              )
        )
      : request.prompt);

    request.beforeSubmit?.();
    const createResponse = await fetchViduViaProxy(
      useReferenceMode
        ? VIDU_REFERENCE_TO_VIDEO_ENDPOINT
        : preparedEndImage
          ? VIDU_START_END_TO_VIDEO_ENDPOINT
          : VIDU_IMAGE_TO_VIDEO_ENDPOINT,
      request.apiKey,
      'POST',
      {
        model: isQ3Model && useReferenceMode && resolvedModelName === 'viduq3-pro'
          ? 'viduq3'
          : resolvedModelName,
        ...(subjectItems.length > 0
          ? {
              subjects: subjectItems.map((subject) => ({
                name: subject.name,
                images: subject.images,
              })),
            }
          : {
              images: payloadImages,
            }),
        prompt,
        duration: String(request.duration),
        resolution: VIDU_DEFAULT_RESOLUTION,
        ...(useReferenceMode ? { aspect_ratio: request.aspectRatio } : {}),
        bgm: false,
        audio: shouldEnableAudio,
        ...(shouldEnableAudio
          ? {
              audio_type: VIDU_AUDIO_TYPE,
            }
          : {}),
      },
      ASYNC_VIDEO_CREATE_TIMEOUT_MS,
      tv('创建 Vidu 视频任务超时')
    );

    if (!createResponse.ok) {
      if (createResponse.status === 400) {
        throw new Error(tv('Vidu 请求参数无效，请检查提示词、首帧/尾帧图片和视频配置。'));
      }
      if (createResponse.status >= 500) {
        throw new Error(tv('Vidu 服务繁忙，请稍后重试。'));
      }
      throw await parseHttpError(createResponse);
    }

    const createData = await safeJsonParse(createResponse);
    const taskId =
      createData?.task_id ||
      createData?.id ||
      createData?.data?.task_id ||
      createData?.data?.id;

    if (!taskId) {
      throw new Error(tv('创建 Vidu 视频任务失败：未返回任务 ID'));
    }

    request.onTaskCreated?.(taskId);
    return pollViduTask(request, String(taskId));
  },
  poll: (request, taskId) => pollViduTask(request, taskId),
};

const pollViduTask: NonNullable<VideoProviderHandler['poll']> = async (request, taskId) => {
    const successStates = new Set(['success', 'succeeded', 'completed', 'done']);
    const failedStates = new Set(['failed', 'error', 'canceled', 'cancelled']);
    const startTime = Date.now();

    while (Date.now() - startTime < ASYNC_VIDEO_TOTAL_TIMEOUT_MS) {
      await sleep(ASYNC_VIDEO_POLL_INTERVAL_MS);

      let statusResponse: Response;
      try {
        statusResponse = await fetchViduViaProxy(
          `${VIDU_TASK_QUERY_ENDPOINT}/${encodeURIComponent(taskId)}/creations`,
          request.apiKey,
          'GET',
          undefined,
          ASYNC_VIDEO_STATUS_TIMEOUT_MS,
          tv('Vidu 状态查询超时')
        );
      } catch (error: any) {
        if (isRetryablePollingError(error)) {
          console.warn('Vidu 状态查询失败，继续轮询...', error?.message || error);
          continue;
        }
        throw error;
      }

      if (!statusResponse.ok) {
        console.warn('Vidu 任务查询失败，继续轮询...');
        continue;
      }

      const statusData = await safeJsonParse(statusResponse);
      const rawState = String(
        statusData?.state ||
          statusData?.status ||
          statusData?.data?.state ||
          statusData?.data?.status ||
          ''
      ).toLowerCase();

      if (successStates.has(rawState)) {
        const videoUrl = extractViduVideoUrlFromTaskPayload(statusData);
        if (!videoUrl) {
          throw new Error(tv('Vidu 任务已完成，但未返回视频地址'));
        }
        return videoUrl;
      }

      if (failedStates.has(rawState)) {
        request.onTaskFailed?.();
        const errorMessage =
          statusData?.err_message ||
          statusData?.error?.message ||
          statusData?.message ||
          statusData?.msg ||
          statusData?.err_code ||
          tv('未知错误');
        throw new Error(toFriendlyVideoErrorMessage(errorMessage));
      }
    }

    throw new Error(tv('Vidu 视频生成超时 ({{minutes}}分钟)', {
      minutes: ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES,
    }));
};
