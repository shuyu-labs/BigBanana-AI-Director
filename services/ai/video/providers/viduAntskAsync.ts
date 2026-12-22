import { generateViduOpenAiBridgeVideo } from './viduOpenAiBridge';
import { VideoProviderHandler } from '../types';

export const viduAntskAsyncVideoHandler: VideoProviderHandler = {
  id: 'vidu-antsk-async',
  generate: generateViduOpenAiBridgeVideo,
};
