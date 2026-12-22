export interface MediaSourceFailure {
  source: string;
  error: unknown;
}

export interface MediaSourceResolution<T> {
  value: T;
  source: string;
  failures: MediaSourceFailure[];
}

export class MediaSourceResolutionError extends Error {
  readonly failures: MediaSourceFailure[];

  constructor(failures: MediaSourceFailure[]) {
    super('No media source could be resolved.');
    this.name = 'MediaSourceResolutionError';
    this.failures = failures;
  }
}

export const normalizeMediaSourceCandidates = (
  sources: ReadonlyArray<string | null | undefined>,
): string[] => Array.from(new Set(
  sources
    .map((source) => String(source || '').trim())
    .filter(Boolean),
));

export const isMissingMediaSourceError = (error: unknown): boolean => {
  const name = String((error as { name?: unknown } | null)?.name || '');
  if (name === 'NotFoundError') return true;

  const message = error instanceof Error ? error.message : String(error || '');
  return /(?:file|directory).*(?:not found|could not be found)|找不到.*(?:文件|目录)/i.test(message);
};

const isAbortError = (error: unknown): boolean =>
  String((error as { name?: unknown } | null)?.name || '') === 'AbortError';

export async function resolveFirstAvailableMediaSource<T>(
  sources: ReadonlyArray<string | null | undefined>,
  resolver: (source: string) => Promise<T>,
): Promise<MediaSourceResolution<T>> {
  const candidates = normalizeMediaSourceCandidates(sources);
  const failures: MediaSourceFailure[] = [];

  for (const source of candidates) {
    try {
      return {
        value: await resolver(source),
        source,
        failures,
      };
    } catch (error) {
      if (isAbortError(error)) throw error;
      failures.push({ source, error });
    }
  }

  throw new MediaSourceResolutionError(failures);
}
