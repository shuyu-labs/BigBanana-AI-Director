/**
 * Compatibility wrapper for legacy video adapter entrypoints.
 *
 * The real video-generation implementation lives in `services/ai/videoService.ts`.
 * Keep this file so `modelService.generateVideo()` and older callers of
 * `callVideoApi()` continue to work without maintaining a second request stack.
 */

import { VideoModelDefinition, VideoGenerateOptions, AspectRatio, VideoDuration } from '../../types/model';
import { getPreferredVideoModel } from '../modelRegistry';
import { generateVideo as generateVideoWithAiService } from '../ai/videoService';
import { fetchMediaWithCorsFallback } from '../mediaFetchService';
import { downloadVideoBlobWithRetry } from '../videoDownloadService';

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to convert video to data URL.'));
    reader.readAsDataURL(blob);
  });

const materializeLegacyVideoResult = async (value: string): Promise<string> => {
  if (!/^https?:\/\//i.test(value)) return value;

  try {
    const blob = await downloadVideoBlobWithRetry(value, fetchMediaWithCorsFallback);
    return await blobToDataUrl(blob);
  } catch (error) {
    console.warn('[videoAdapter] Failed to materialize video URL, keeping URL.', error);
    return value;
  }
};

/**
 * Call video generation via the shared AI video-service implementation.
 *
 * `model` is preserved for compatibility with callers that explicitly pass a
 * `VideoModelDefinition` (for example, morph-transition utilities).
 */
export const callVideoApi = async (
  options: VideoGenerateOptions,
  model?: VideoModelDefinition
): Promise<string> => {
  const activeModel = getPreferredVideoModel();
  const targetModelId = model?.id || activeModel?.id || 'sora-2';
  const aspectRatio = options.aspectRatio || model?.params.defaultAspectRatio || activeModel?.params.defaultAspectRatio || '16:9';
  const duration = options.duration || model?.params.defaultDuration || activeModel?.params.defaultDuration || 8;

  if (model && activeModel && model.id !== activeModel.id) {
    console.warn(
      `[videoAdapter] Using explicit model override "${model.id}" instead of active video model "${activeModel.id}".`
    );
  }

  const videoResult = await generateVideoWithAiService(
    options.prompt,
    options.startImage,
    options.endImage,
    targetModelId,
    aspectRatio,
    duration,
    options.referenceImages ? { referenceImages: options.referenceImages } : undefined
  );

  return materializeLegacyVideoResult(videoResult);
};

export const isAspectRatioSupported = (
  aspectRatio: AspectRatio,
  model?: VideoModelDefinition
): boolean => {
  const activeModel = model || getPreferredVideoModel();
  if (!activeModel) return false;

  return activeModel.params.supportedAspectRatios.includes(aspectRatio);
};

export const isDurationSupported = (
  duration: VideoDuration,
  model?: VideoModelDefinition
): boolean => {
  const activeModel = model || getPreferredVideoModel();
  if (!activeModel) return false;

  return activeModel.params.supportedDurations.includes(duration);
};
