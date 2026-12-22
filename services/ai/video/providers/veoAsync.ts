import { generateOpenAiAsyncVideo } from './openaiAsyncBase';
import { VideoProviderHandler } from '../types';

export const veoAsyncVideoHandler: VideoProviderHandler = {
  id: 'veo-async',
  generate: (request) =>
    generateOpenAiAsyncVideo(request, {
      defaultModel: 'veo_3_1-fast',
      label: 'veo',
      supportsEndFrame: true,
      useReferenceArray: true,
    }),
};
