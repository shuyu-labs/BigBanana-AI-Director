import { generateOpenAiAsyncVideo } from './openaiAsyncBase';
import { VideoProviderHandler } from '../types';
import { MAX_BACH_VIDEO_INPUT_IMAGES } from '../../../videoModelCapabilities';

export const bachOpenAiAsyncVideoHandler: VideoProviderHandler = {
  id: 'bach-openai-async',
  generate: (request) =>
    generateOpenAiAsyncVideo(request, {
      defaultModel: 'Bach-1.0-Pro',
      label: 'bach-openai',
      supportsEndFrame: true,
      useReferenceArray: true,
      includeAllReferenceImagesAsArray: true,
      maxReferenceImages: MAX_BACH_VIDEO_INPUT_IMAGES,
      injectImageAnnotations: true,
      imageAnnotationStyle: 'openai',
      createPayloadMode: 'form-data',
    }),
};
