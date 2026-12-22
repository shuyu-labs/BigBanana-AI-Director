const CUTOS_EXPORT_MP4_ENDPOINT = '/api/cutos/export/mp4';

interface TranscodeExportOptions {
  signal?: AbortSignal;
}

const parseExportError = async (response: Response): Promise<string> => {
  try {
    const payload = await response.json();
    if (payload && typeof payload.error === 'string' && payload.error.trim()) {
      return payload.error;
    }
  } catch {
    // Ignore JSON parse failure and fall back to plain text.
  }

  try {
    const text = await response.text();
    if (text.trim()) {
      return text.trim();
    }
  } catch {
    // Ignore text parse failure and fall back to HTTP status.
  }

  return `HTTP ${response.status}`;
};

export async function transcodeExportBlobToMp4(
  sourceBlob: Blob,
  options: TranscodeExportOptions = {}
): Promise<Blob> {
  const response = await fetch(CUTOS_EXPORT_MP4_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': sourceBlob.type || 'video/webm',
    },
    body: sourceBlob,
    signal: options.signal,
  });

  if (!response.ok) {
    const detail = await parseExportError(response);
    throw new Error(`MP4 transcode failed: ${detail}`);
  }

  const blob = await response.blob();
  return new Blob([blob], { type: blob.type || 'video/mp4' });
}
