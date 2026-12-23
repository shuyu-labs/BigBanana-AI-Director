import { ResolvedVideoGenerationRequest, VideoHandlerId } from './types';
import { isSoraCompatibleVideoModel } from './shared';
import {
  isDoubaoOpenAiVideoModelId,
  isGeminiOmniVideoModelId,
  isKling45VideoModelId,
  isMuseVideoModelId,
  isSophnetReferenceVideoModelId,
  isDoubaoVideoModelId,
  isBachReferenceVideoModelId,
  isViduQ3VideoModelId,
  isViduQ4VideoModelId,
  isVeoFastVideoModelId,
} from '../../videoModelCapabilities';

export const resolveVideoHandlerId = (
  request: ResolvedVideoGenerationRequest
): VideoHandlerId => {
  if (
    isMuseVideoModelId(request.normalizedRequestModel) ||
    isKling45VideoModelId(request.normalizedRequestModel) ||
    isGeminiOmniVideoModelId(request.normalizedRequestModel)
  ) {
    return 'omni-muse-async';
  }

  if (isBachReferenceVideoModelId(request.normalizedRequestModel)) {
    return 'bach-openai-async';
  }

  if (isSophnetReferenceVideoModelId(request.normalizedRequestModel)) {
    return 'sophnet-openai-async';
  }

  const normalizedApiBase = (request.apiBase || '').trim().replace(/\/+$/, '').toLowerCase();
  const isOfficialViduApiBase = normalizedApiBase.includes('api.vidu.cn');
  const isViduGatewayModelFamily =
    isViduQ3VideoModelId(request.normalizedRequestModel) ||
    isViduQ4VideoModelId(request.normalizedRequestModel);
  const isAntskDoubaoOpenAiAsyncMode =
    isDoubaoOpenAiVideoModelId(request.normalizedRequestModel) &&
    request.resolvedProviderId === 'antsk' &&
    (
      request.resolvedEndpoint === '/v1/videos' ||
      request.resolvedEndpoint.endsWith('/v1/videos')
    );

  const isGatewayViduAsyncMode =
    isViduGatewayModelFamily &&
    (
      request.resolvedEndpoint === '/v1/videos' ||
      request.resolvedEndpoint.endsWith('/v1/videos') ||
      !isOfficialViduApiBase
    );

  if (isGatewayViduAsyncMode) {
    return 'vidu-antsk-async';
  }

  if (isAntskDoubaoOpenAiAsyncMode) {
    return 'doubao-openai-async';
  }

  const isDirectViduTaskMode =
    request.resolvedProviderId === 'vidu' ||
    request.resolvedEndpoint.includes('/ent/v2/');

  if (isDirectViduTaskMode) {
    return 'vidu-task';
  }

  const isVolcengineTaskMode =
    request.resolvedEndpoint.includes('/contents/generations/tasks') ||
    (isDoubaoVideoModelId(request.normalizedRequestModel) &&
      !isSoraCompatibleVideoModel(request.normalizedRequestModel));

  if (isVolcengineTaskMode) {
    return 'volcengine-task';
  }

  if (isVeoFastVideoModelId(request.normalizedRequestModel)) {
    return 'veo-async';
  }

  if (
    isSoraCompatibleVideoModel(request.normalizedRequestModel) ||
    (request.resolvedVideoModel?.params as any)?.mode === 'async'
  ) {
    return 'sora-async';
  }

  return 'chat-completions';
};
