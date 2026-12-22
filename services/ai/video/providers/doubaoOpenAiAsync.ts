import { generateOpenAiAsyncVideo } from './openaiAsyncBase';
import { VideoProviderHandler } from '../types';
import {
  isDoubaoOpenAiJsonReferenceVideoModelId,
  isDoubaoOpenAiReferenceVideoModelId,
  MAX_DOUBAO_SEEDANCE_START_END_INPUT_IMAGES,
  resolveMaxVideoInputImagesForModel,
} from '../../../videoModelCapabilities';

export const doubaoOpenAiAsyncVideoHandler: VideoProviderHandler = {
  id: 'doubao-openai-async',
  generate: (request) => {
    const useReferenceMode = isDoubaoOpenAiReferenceVideoModelId(request.normalizedRequestModel);
    const useJsonImagesPayload = isDoubaoOpenAiJsonReferenceVideoModelId(request.normalizedRequestModel);
    const isBigBanana25 = request.normalizedRequestModel === 'bigbanana-2.5';
    const includeAspectRatioDimensionsInJsonPayload =
      request.normalizedRequestModel === 'bigbanana-2.0-fast-cheep';
    const jsonAspectRatioSizeSeparator =
      request.normalizedRequestModel === 'bigbanana-2.0-fast-cheep' ? '*' : 'x';

    return generateOpenAiAsyncVideo(request, {
      defaultModel: useReferenceMode ? 'doubao-seedance-2-0-fast' : 'doubao-seedance-1-5-pro',
      label: 'doubao-openai',
      supportsEndFrame: !useReferenceMode,
      useReferenceArray: true,
      includeAllReferenceImagesAsArray: useReferenceMode,
      maxReferenceImages: useReferenceMode
        ? resolveMaxVideoInputImagesForModel(request.normalizedRequestModel)
        : MAX_DOUBAO_SEEDANCE_START_END_INPUT_IMAGES,
      injectImageAnnotations: useReferenceMode,
      imageAnnotationStyle: isBigBanana25 ? 'openai' : 'compact',
      createPayloadMode: useJsonImagesPayload ? 'json-images' : 'form-data',
      formDataResolution: isBigBanana25 ? '720p' : undefined,
      includeAspectRatioDimensionsInJsonPayload,
      jsonAspectRatioSizeSeparator,
    });
  },
};
