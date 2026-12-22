import { AspectRatio, VideoDuration } from '../../../core/types';
import { VideoModelDefinition } from '../../../types/model';

export type VideoHandlerId =
  | 'omni-muse-async'
  | 'sora-async'
  | 'bach-openai-async'
  | 'sophnet-openai-async'
  | 'veo-async'
  | 'doubao-openai-async'
  | 'vidu-antsk-async'
  | 'volcengine-task'
  | 'vidu-task'
  | 'chat-completions';

export interface ViduReferenceSubject {
  name: string;
  images: string[];
  annotation?: string;
}

export interface ResolvedVideoGenerationRequest {
  beforeSubmit?: () => void;
  onTaskCreated?: (id: string) => void;
  onTaskFailed?: () => void;
  prompt: string;
  startImageBase64?: string;
  endImageBase64?: string;
  referenceImages?: string[];
  referenceSubjects?: ViduReferenceSubject[];
  referenceAnnotations?: string[];
  startImageAnnotation?: string;
  endImageAnnotation?: string;
  model: string;
  aspectRatio: AspectRatio;
  duration: VideoDuration;
  preparedStartImage?: string;
  preparedEndImage?: string;
  preparedReferenceImages: string[];
  preparedReferenceSubjects?: ViduReferenceSubject[];
  resolvedVideoModel?: VideoModelDefinition;
  resolvedVideoModelId: string;
  requestModel: string;
  apiKey: string;
  apiBase: string;
  resolvedEndpoint: string;
  resolvedProviderId: string;
  normalizedRequestModel: string;
}

export interface VideoProviderHandler {
  id: VideoHandlerId;
  generate: (request: ResolvedVideoGenerationRequest) => Promise<string>;
  poll?: (request: ResolvedVideoGenerationRequest, id: string) => Promise<string>;
}
