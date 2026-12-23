import { AspectRatio, AUTO_PRODUCTION_CANCELLED, VideoDuration } from '../../../core/types';
import {
  checkApiKey,
  getApiBase,
  resolveModel,
  resolveRequestModel,
} from '../apiCore';
import { videoProviderHandlers } from './providers';
import { resolveVideoHandlerId } from './router';
import { normalizeVideoInputImage } from './shared';
import { ResolvedVideoGenerationRequest, ViduReferenceSubject } from './types';
import { isGeminiOmniVideoModelId, isKling45VideoModelId, isMuseVideoModelId } from '../../videoModelCapabilities';
import { beginVideoTask, getTasks, ProductionTask, routeSignature, trackVideoTask, VideoTaskContext } from '../../productionTasks';
import { pollAndDownloadOpenAiAsyncVideo } from './providers/openaiAsyncBase';
import i18n from '../../../locales';
import { reserveProductionRequest } from '../../productionBudget';

const DEFAULT_VIDEO_MODEL = 'sora-2';

interface VideoGenerationOptions {
  referenceImages?: string[];
  referenceSubjects?: ViduReferenceSubject[];
  referenceAnnotations?: string[];
  startImageAnnotation?: string;
  endImageAnnotation?: string;
}

const resolveVideoGenerationRequest = async (
  prompt: string,
  startImageBase64?: string,
  endImageBase64?: string,
  model: string = DEFAULT_VIDEO_MODEL,
  aspectRatio: AspectRatio = '16:9',
  duration?: VideoDuration,
  options?: VideoGenerationOptions
): Promise<ResolvedVideoGenerationRequest> => {
  const resolvedModel = resolveModel('video', model);
  const resolvedVideoModel = resolvedModel?.type === 'video' ? resolvedModel : undefined;
  const resolvedVideoModelId = resolvedVideoModel?.id || model;
  const requestModel = resolveRequestModel('video', model) || '';
  const apiKey = checkApiKey('video', model);
  const apiBase = getApiBase('video', model);
  const resolvedEndpoint = resolvedVideoModel?.endpoint || '';
  const resolvedProviderId = resolvedVideoModel?.providerId || '';
  const normalizedRequestModel = (requestModel || resolvedVideoModelId || '').toLowerCase();
  const resolvedDuration = duration ?? (
    isMuseVideoModelId(normalizedRequestModel) ||
    isKling45VideoModelId(normalizedRequestModel) ||
    isGeminiOmniVideoModelId(normalizedRequestModel)
      ? resolvedVideoModel?.params.defaultDuration ?? 5
      : 8
  );
  const [preparedStartImage, preparedEndImage, preparedReferenceImages, preparedReferenceSubjects] = await Promise.all([
    normalizeVideoInputImage(startImageBase64),
    normalizeVideoInputImage(endImageBase64),
    Promise.all((options?.referenceImages || []).map((image) => normalizeVideoInputImage(image))),
    Promise.all(
      (options?.referenceSubjects || []).map(async (subject) => ({
        ...subject,
        images: (
          await Promise.all((subject.images || []).map((image) => normalizeVideoInputImage(image)))
        ).filter(Boolean) as string[],
      }))
    ),
  ]);

  return {
    prompt,
    startImageBase64,
    endImageBase64,
    referenceImages: options?.referenceImages || [],
    referenceSubjects: options?.referenceSubjects || [],
    referenceAnnotations: options?.referenceAnnotations || [],
    startImageAnnotation: options?.startImageAnnotation,
    endImageAnnotation: options?.endImageAnnotation,
    model,
    aspectRatio,
    duration: resolvedDuration,
    preparedStartImage,
    preparedEndImage,
    preparedReferenceImages: preparedReferenceImages.filter(Boolean) as string[],
    preparedReferenceSubjects: preparedReferenceSubjects.filter((subject) => subject.images.length > 0),
    resolvedVideoModel,
    resolvedVideoModelId,
    requestModel,
    apiKey,
    apiBase,
    resolvedEndpoint,
    resolvedProviderId,
    normalizedRequestModel,
  };
};

export const generateVideo = async (
  prompt: string,
  startImageBase64?: string,
  endImageBase64?: string,
  model: string = DEFAULT_VIDEO_MODEL,
  aspectRatio: AspectRatio = '16:9',
  duration?: VideoDuration,
  options?: VideoGenerationOptions,
  context?: VideoTaskContext
): Promise<string> => {
  const request = await resolveVideoGenerationRequest(
    prompt,
    startImageBase64,
    endImageBase64,
    model,
    aspectRatio,
    duration,
    options
  );
  const handlerId = resolveVideoHandlerId(request);
  const handler = videoProviderHandlers[handlerId];

  if (!handler) {
    throw new Error(`No video handler registered for ${handlerId}`);
  }

  const reserve = () => reserveProductionRequest({
    kind: 'video', model: request.resolvedVideoModelId, duration: request.duration,
    episodeId: context?.episodeId, shotId: context?.shotId,
  });
  if (!context) {
    request.beforeSubmit = reserve;
    return handler.generate(request);
  }
  return trackVideoTask(() => {
    // Reference preparation can outlive the originating stage or agent session.
    if (context.shouldCancel?.()) throw new Error(AUTO_PRODUCTION_CANCELLED);
    reserve();
    return beginVideoTask(context, request);
  }, request, () => handler.generate(request));
};

export const reconcileVideo = async (task: ProductionTask): Promise<string> => {
  const { taskId, model } = task;
  if (!taskId || !model) throw new Error(i18n.t('studio:tasks.changed'));
  const request = await resolveVideoGenerationRequest('', undefined, undefined, model);
  const current = getTasks(task.episodeId).find(item => item.id === task.id);
  if (current?.taskId !== taskId || !['unknown', 'received'].includes(current.status)) {
    throw new Error(i18n.t('studio:tasks.changed'));
  }
  const handlerId = resolveVideoHandlerId(request);
  if (handlerId === 'chat-completions' || routeSignature(request) !== task.route) {
    throw new Error(i18n.t('studio:tasks.routeChanged'));
  }
  const { poll } = videoProviderHandlers[handlerId];
  return trackVideoTask(task, request, () => poll
    ? poll(request, taskId)
    : pollAndDownloadOpenAiAsyncVideo(request, request.requestModel, taskId, { downloadContent: handlerId === 'omni-muse-async' }));
};
