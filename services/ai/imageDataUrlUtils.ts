export interface ImageNormalizationOptions {
  sourceHint?: string;
  dataUrlSubject?: string;
  blobSubject?: string;
  blobToDataUrlFailure?: string;
  defaultMimeType?: string;
}

const getDataUrlSubject = (options?: ImageNormalizationOptions): string =>
  options?.dataUrlSubject || 'Image data URL';

const getBlobSubject = (options?: ImageNormalizationOptions): string =>
  options?.blobSubject || 'Image blob';

export const blobToDataUrl = (
  blob: Blob,
  errorMessage: string = 'Failed to convert blob to data URL.'
): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(errorMessage));
    reader.readAsDataURL(blob);
  });

export const inferImageMimeTypeFromUrl = (url?: string): string | null => {
  const normalized = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  if (normalized.endsWith('.png')) return 'image/png';
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.gif')) return 'image/gif';
  if (normalized.endsWith('.bmp')) return 'image/bmp';
  if (normalized.endsWith('.svg')) return 'image/svg+xml';
  if (normalized.endsWith('.avif')) return 'image/avif';
  return null;
};

export const inferImageMimeTypeFromBytes = (bytes: Uint8Array): string | null => {
  if (bytes.length >= 8) {
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (isPng) return 'image/png';
  }

  if (bytes.length >= 3) {
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (isJpeg) return 'image/jpeg';
  }

  if (bytes.length >= 12) {
    const riff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46;
    const webp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    if (riff && webp) return 'image/webp';
  }

  if (bytes.length >= 6) {
    const header = String.fromCharCode(...bytes.slice(0, 6));
    if (header === 'GIF87a' || header === 'GIF89a') return 'image/gif';
  }

  if (bytes.length >= 2) {
    const isBmp = bytes[0] === 0x42 && bytes[1] === 0x4d;
    if (isBmp) return 'image/bmp';
  }

  return null;
};

export const decodeBase64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

export const normalizeImageDataUrl = (
  dataUrl: string,
  options?: ImageNormalizationOptions
): string => {
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/i);
  if (!match) {
    throw new Error(`${getDataUrlSubject(options)} is malformed.`);
  }

  const mimeType = String(match[1] || '').trim().toLowerCase();
  if (mimeType.startsWith('image/')) {
    return dataUrl;
  }

  const bytes = decodeBase64ToBytes(match[2]);
  const inferredMimeType =
    inferImageMimeTypeFromBytes(bytes) || inferImageMimeTypeFromUrl(options?.sourceHint);
  if (!inferredMimeType) {
    throw new Error(
      `${getDataUrlSubject(options)} is not image/* (mime=${mimeType || 'unknown'}).`
    );
  }

  return `data:${inferredMimeType};base64,${match[2]}`;
};

export const normalizeRawImageToDataUrl = (
  input: string,
  options?: ImageNormalizationOptions
): string => {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    throw new Error(`${getDataUrlSubject(options)} is empty.`);
  }

  if (trimmed.startsWith('data:')) {
    return normalizeImageDataUrl(trimmed, options);
  }

  const clean = trimmed.replace(/^data:[^;]+;base64,/i, '');
  const inferredMimeType =
    inferImageMimeTypeFromBytes(decodeBase64ToBytes(clean)) ||
    inferImageMimeTypeFromUrl(options?.sourceHint) ||
    options?.defaultMimeType ||
    'image/png';

  return `data:${inferredMimeType};base64,${clean}`;
};

export const normalizeImageBlobToImageBlob = async (
  blob: Blob,
  options?: ImageNormalizationOptions
): Promise<Blob> => {
  const normalizedType = String(blob.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (normalizedType.startsWith('image/')) {
    return blob;
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const inferredMimeType =
    inferImageMimeTypeFromBytes(bytes) || inferImageMimeTypeFromUrl(options?.sourceHint);
  if (!inferredMimeType) {
    throw new Error(
      `${getBlobSubject(options)} is not a readable image blob (mime=${normalizedType || 'unknown'}).`
    );
  }

  return new Blob([bytes], { type: inferredMimeType });
};

export const normalizeImageBlobToDataUrl = async (
  blob: Blob,
  options?: ImageNormalizationOptions
): Promise<string> => {
  const normalizedBlob = await normalizeImageBlobToImageBlob(blob, options);
  return blobToDataUrl(
    normalizedBlob,
    options?.blobToDataUrlFailure || 'Failed to convert blob to data URL.'
  );
};

export const dataUrlToInlineImagePart = (
  dataUrl: string
): { inlineData: { mimeType: string; data: string } } | null => {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i);
  if (!match) return null;
  return {
    inlineData: {
      mimeType: match[1],
      data: match[2],
    },
  };
};
