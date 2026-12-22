import { DEFAULT_VIDEO_PARAMS_SOPHNET } from '../../../../types/model';
import { isKlingV3VideoModelId, MAX_SOPHNET_VIDEO_INPUT_IMAGES } from '../../../videoModelCapabilities';
import { tv } from '../shared';
import type { VideoProviderHandler } from '../types';
import { generateOpenAiAsyncVideo } from './openaiAsyncBase';

export const sophnetOpenAiAsyncVideoHandler: VideoProviderHandler = {
  id: 'sophnet-openai-async',
  generate: async (request) => {
    const kling = isKlingV3VideoModelId(request.normalizedRequestModel);
    const model = kling ? 'Kling-V3' : 'happywan';
    const { supportedDurations, supportedAspectRatios } = DEFAULT_VIDEO_PARAMS_SOPHNET;
    if (!supportedDurations.includes(request.duration)) {
      throw new Error(tv('videoGateway.invalidDuration', {
        model, min: supportedDurations[0], max: supportedDurations.at(-1),
      }));
    }
    if (!supportedAspectRatios.includes(request.aspectRatio)) {
      throw new Error(tv('videoGateway.invalidAspectRatio', { model, ratio: request.aspectRatio }));
    }
    if (kling && !request.preparedStartImage) {
      throw new Error(tv('videoGateway.klingReferencesRequired'));
    }
    return generateOpenAiAsyncVideo(request, {
      defaultModel: model,
      label: 'sophnet-openai',
      supportsEndFrame: false,
      useReferenceArray: true,
      includeAllReferenceImagesAsArray: true,
      referenceImageRange: {
        min: kling ? 2 : 1,
        max: MAX_SOPHNET_VIDEO_INPUT_IMAGES,
        insufficientImagesKey: kling ? 'videoGateway.klingReferencesRequired' : 'videoGateway.happywanReferencesRequired',
      },
      injectImageAnnotations: true,
    });
  },
};
