import { chatCompletionsVideoHandler } from './chatCompletions';
import { omniMuseAsyncVideoHandler } from './omniMuseAsync';
import { doubaoOpenAiAsyncVideoHandler } from './doubaoOpenAiAsync';
import { bachOpenAiAsyncVideoHandler } from './bachOpenAiAsync';
import { sophnetOpenAiAsyncVideoHandler } from './sophnetOpenAiAsync';
import { soraAsyncVideoHandler } from './soraAsync';
import { veoAsyncVideoHandler } from './veoAsync';
import { viduAntskAsyncVideoHandler } from './viduAntskAsync';
import { viduTaskVideoHandler } from './viduTask';
import { volcengineTaskVideoHandler } from './volcengineTask';
import { VideoHandlerId, VideoProviderHandler } from '../types';

export const videoProviderHandlers: Record<VideoHandlerId, VideoProviderHandler> = {
  'omni-muse-async': omniMuseAsyncVideoHandler,
  'sora-async': soraAsyncVideoHandler,
  'veo-async': veoAsyncVideoHandler,
  'doubao-openai-async': doubaoOpenAiAsyncVideoHandler,
  'bach-openai-async': bachOpenAiAsyncVideoHandler,
  'sophnet-openai-async': sophnetOpenAiAsyncVideoHandler,
  'vidu-antsk-async': viduAntskAsyncVideoHandler,
  'volcengine-task': volcengineTaskVideoHandler,
  'vidu-task': viduTaskVideoHandler,
  'chat-completions': chatCompletionsVideoHandler,
};
