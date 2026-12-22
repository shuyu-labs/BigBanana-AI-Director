export type VideoMediaFetcher = (url: string) => Promise<Response>;

interface VideoDownloadRetryOptions {
  wait?: (delayMs: number) => Promise<void>;
}

const MAX_VIDEO_DOWNLOAD_RETRIES = 2;
const VIDEO_DOWNLOAD_RETRY_DELAY_MS = 750;

const waitForRetry = (delayMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, delayMs));

export class VideoDownloadError extends Error {
  readonly sourceUrl: string;
  readonly attempts: number;

  constructor(sourceUrl: string, attempts: number, cause: unknown) {
    super(`Failed to download generated video after ${attempts} attempts.`, { cause });
    this.name = 'VideoDownloadError';
    this.sourceUrl = sourceUrl;
    this.attempts = attempts;
  }
}

export const downloadVideoBlobWithRetry = async (
  sourceUrl: string,
  fetcher: VideoMediaFetcher,
  options: VideoDownloadRetryOptions = {},
): Promise<Blob> => {
  const wait = options.wait || waitForRetry;
  const totalAttempts = MAX_VIDEO_DOWNLOAD_RETRIES + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      const response = await fetcher(sourceUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch video: HTTP ${response.status}`);
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error('Downloaded video is empty.');
      }

      return blob;
    } catch (error) {
      lastError = error;
      if (attempt < totalAttempts) {
        await wait(VIDEO_DOWNLOAD_RETRY_DELAY_MS * attempt);
      }
    }
  }

  throw new VideoDownloadError(sourceUrl, totalAttempts, lastError);
};
