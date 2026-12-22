import { AspectRatio, ImageApiFormat, ImageModelDefinition } from '../types/model';

const DEFAULT_GEMINI_IMAGE_ENDPOINT_TEMPLATE = '/v1beta/models/{model}:generateContent';
const DEFAULT_OPENAI_IMAGE_ENDPOINT = '/v1/images/generations';
const DEFAULT_OPENAI_IMAGE_SIZE_MAP: Record<AspectRatio, string> = {
  '16:9': '1536x1024',
  '9:16': '1024x1536',
  '1:1': '1024x1024',
};

export const getRequestedImageOutputCount = (model?: ImageModelDefinition | null) => {
  const candidate = Number(model?.params?.outputImageCount);
  if (getImageApiFormat(model) !== 'openai' || !Number.isFinite(candidate) || candidate <= 0) return 1;
  return Math.max(1, Math.floor(candidate));
};

export const getImageApiFormat = (
  model?: Partial<ImageModelDefinition> | null
): ImageApiFormat => {
  const explicitFormat = model?.params?.apiFormat;
  if (explicitFormat === 'gemini' || explicitFormat === 'openai') {
    return explicitFormat;
  }

  const endpoint = (model?.endpoint || '').toLowerCase();
  if (endpoint.includes('/images/generations') || endpoint.includes('/images/edits')) {
    return 'openai';
  }

  const identity = `${model?.id || ''} ${model?.apiModel || ''} ${model?.name || ''}`.toLowerCase();
  if (identity.includes('gpt-image')) {
    return 'openai';
  }

  return 'gemini';
};

export const getDefaultImageEndpoint = (
  apiFormat: ImageApiFormat,
  apiModel: string
): string => {
  if (apiFormat === 'openai') {
    return DEFAULT_OPENAI_IMAGE_ENDPOINT;
  }

  return DEFAULT_GEMINI_IMAGE_ENDPOINT_TEMPLATE.replace('{model}', apiModel);
};

export const resolveOpenAiImageEndpoint = (
  endpoint: string | undefined,
  hasReferenceImages: boolean
): string => {
  const normalized = (endpoint || DEFAULT_OPENAI_IMAGE_ENDPOINT).trim() || DEFAULT_OPENAI_IMAGE_ENDPOINT;
  if (!hasReferenceImages) {
    return normalized;
  }

  if (normalized.includes('/images/edits')) {
    return normalized;
  }

  if (normalized.includes('/images/generations')) {
    return normalized.replace('/images/generations', '/images/edits');
  }

  return normalized;
};

export const mapAspectRatioToOpenAiImageSize = (
  aspectRatio: AspectRatio,
  model?: Partial<ImageModelDefinition> | null
): string => {
  const configuredSize = model?.params?.aspectRatioSizeMap?.[aspectRatio];
  if (typeof configuredSize === 'string' && configuredSize.trim()) {
    return configuredSize.trim();
  }

  return DEFAULT_OPENAI_IMAGE_SIZE_MAP[aspectRatio] || DEFAULT_OPENAI_IMAGE_SIZE_MAP['16:9'];
};
