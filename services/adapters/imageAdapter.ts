/**
 * Compatibility wrapper for legacy image adapter entrypoints.
 *
 * The real image-generation implementation lives in `services/ai/visualService.ts`.
 * Keep this file so `modelService.generateImage()` continues to work without
 * maintaining a second request stack.
 */

import { ImageModelDefinition, ImageGenerateOptions, AspectRatio } from '../../types/model';
import { getActiveImageModel } from '../modelRegistry';
import { generateImage as generateImageWithVisualService } from '../ai/visualService';

/**
 * Call image generation via the shared visual-service implementation.
 *
 * `model` used to allow adapter-level overrides, but no current callers depend on
 * that path. The shared implementation always uses the active image model.
 */
export const callImageApi = async (
  options: ImageGenerateOptions,
  model?: ImageModelDefinition
): Promise<string> => {
  const activeModel = getActiveImageModel();
  if (!activeModel) {
    throw new Error('No available image model.');
  }

  if (model && model.id !== activeModel.id) {
    console.warn(
      `[imageAdapter] Ignoring explicit model override "${model.id}" and using active image model "${activeModel.id}".`
    );
  }

  const aspectRatio = options.aspectRatio || activeModel.params.defaultAspectRatio;
  return generateImageWithVisualService(
    options.prompt,
    options.referenceImages || [],
    aspectRatio
  );
};

/**
 * Check whether aspect ratio is supported by the current or provided model.
 */
export const isAspectRatioSupported = (
  aspectRatio: AspectRatio,
  model?: ImageModelDefinition
): boolean => {
  const activeModel = model || getActiveImageModel();
  if (!activeModel) return false;

  return activeModel.params.supportedAspectRatios.includes(aspectRatio);
};
