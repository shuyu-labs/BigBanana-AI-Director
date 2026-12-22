import { generateOpenAiAsyncVideo } from './openaiAsyncBase';
import { VideoProviderHandler } from '../types';

export const soraAsyncVideoHandler: VideoProviderHandler = {
  id: 'sora-async',
  generate: (request) =>
    generateOpenAiAsyncVideo(request, {
      defaultModel: 'sora-2',
      label: 'sora',
      supportsEndFrame: false,
      useReferenceArray: false,
    }),
};
