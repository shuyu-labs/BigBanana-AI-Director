import { WorkspaceEpisode, Shot, VideoDownloadFailure } from '../core/types';
import { fetchMediaWithCorsFallback } from './mediaFetchService';
import { downloadVideoBlobWithRetry, VideoDownloadError } from './videoDownloadService';
import type { OpfsVideoBackupEntry } from './workspaceRepository';

export { VideoDownloadError };

const VIDEO_DIRECTORY_NAME = 'videos';
const OPFS_VIDEO_PREFIX = 'opfs://video/';
const BASE64_DATA_URL_PATTERN = /^data:([^;,]*)(?:;[^,]*)?;base64,(.+)$/i;
const GENERIC_BINARY_MIME_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

interface PersistVideoOptions {
  projectId?: string;
  episodeId?: string;
  shotId?: string;
  downloadWithoutOpfs?: boolean;
  onDownloadFailure?: (failure: VideoDownloadFailure) => void;
}

export interface PersistedVideoReferenceResult {
  videoUrl: string;
  videoDownloadFailure?: VideoDownloadFailure;
}

interface MigrateProjectVideosOptions {
  retryFailedDownloads?: boolean;
}

interface ResolvePlaybackResult {
  src: string;
  revoke?: () => void;
}

export const normalizeVideoDownloadFailures = (
  failures?: VideoDownloadFailure[],
  legacyFailure?: VideoDownloadFailure,
): VideoDownloadFailure[] => {
  const normalized: VideoDownloadFailure[] = [];
  for (const failure of [...(failures || []), ...(legacyFailure ? [legacyFailure] : [])]) {
    const url = String(failure?.url || '').trim();
    const attempts = Number(failure?.attempts);
    if (!url || !Number.isFinite(attempts) || attempts <= 0 || normalized.some(item => item.url === url)) {
      continue;
    }
    normalized.push({ url, attempts });
  }
  return normalized;
};

export const upsertVideoDownloadFailure = (
  failures: VideoDownloadFailure[] | undefined,
  failure: VideoDownloadFailure,
): VideoDownloadFailure[] => {
  const normalized = normalizeVideoDownloadFailures(failures);
  const nextFailure = normalizeVideoDownloadFailures([failure])[0];
  if (!nextFailure) return normalized;
  return [nextFailure, ...normalized.filter(item => item.url !== nextFailure.url)];
};

export const removeVideoDownloadFailure = (
  failures: VideoDownloadFailure[] | undefined,
  url: string | undefined,
): VideoDownloadFailure[] => {
  if (!url) return normalizeVideoDownloadFailures(failures);
  return normalizeVideoDownloadFailures(failures).filter(item => item.url !== url);
};

export const getVideoDownloadFailureForUrl = (
  failures: VideoDownloadFailure[] | undefined,
  legacyFailure: VideoDownloadFailure | undefined,
  url: string | undefined,
): VideoDownloadFailure | undefined => {
  if (!url) return undefined;
  return normalizeVideoDownloadFailures(failures, legacyFailure)
    .find(failure => failure.url === url);
};

export interface OpfsVideoBackupFile extends OpfsVideoBackupEntry {
  blob: Blob;
}

const getStorageManager = (): (StorageManager & { getDirectory?: () => Promise<FileSystemDirectoryHandle> }) | null => {
  if (typeof navigator === 'undefined' || !navigator.storage) return null;
  return navigator.storage as StorageManager & { getDirectory?: () => Promise<FileSystemDirectoryHandle> };
};

const sanitizeSegment = (value?: string): string => {
  if (!value) return '';
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 24);
};

const getVideoExtension = (mimeType?: string): string => {
  const normalized = (mimeType || '').toLowerCase();
  if (normalized.includes('webm')) return 'webm';
  if (normalized.includes('quicktime')) return 'mov';
  if (normalized.includes('ogg')) return 'ogv';
  return 'mp4';
};

let videoDirectoryPromise: Promise<FileSystemDirectoryHandle> | null = null;

const getVideoDirectory = async (): Promise<FileSystemDirectoryHandle> => {
  if (videoDirectoryPromise) return videoDirectoryPromise;

  const storage = getStorageManager();
  if (!storage?.getDirectory) {
    throw new Error('OPFS is not supported in this browser.');
  }

  videoDirectoryPromise = storage
    .getDirectory()
    .then(root => root.getDirectoryHandle(VIDEO_DIRECTORY_NAME, { create: true }))
    .catch(error => {
      videoDirectoryPromise = null;
      throw error;
    });

  return videoDirectoryPromise;
};

export const supportsOPFSVideoStorage = (): boolean => {
  return !!getStorageManager()?.getDirectory;
};

export const isOpfsVideoRef = (value?: string): boolean => {
  if (!value) return false;
  return value.startsWith(OPFS_VIDEO_PREFIX);
};

const fileNameToOpfsRef = (fileName: string): string => {
  return `${OPFS_VIDEO_PREFIX}${encodeURIComponent(fileName)}`;
};

const parseBase64DataUrl = (dataUrl: string): { mimeType: string; payload: string } => {
  const match = dataUrl.match(BASE64_DATA_URL_PATTERN);
  if (!match) throw new Error('Unsupported data URL encoding.');
  return {
    mimeType: (match[1] || 'application/octet-stream').toLowerCase(),
    payload: match[2],
  };
};

const binaryStringToBytes = (binary: string): Uint8Array => {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const decodeBase64ToBytes = (payload: string): Uint8Array => {
  return binaryStringToBytes(atob(payload));
};

const decodeBase64PrefixToBytes = (payload: string, byteCount: number): Uint8Array => {
  const requiredChars = Math.ceil(byteCount / 3) * 4;
  const prefix = payload.slice(0, requiredChars);
  if (!prefix) return new Uint8Array();
  const paddedPrefix = prefix.padEnd(Math.ceil(prefix.length / 4) * 4, '=');
  const bytes = decodeBase64ToBytes(paddedPrefix);
  return bytes.length > byteCount ? bytes.slice(0, byteCount) : bytes;
};

const bytesMatch = (bytes: Uint8Array, offset: number, values: number[]): boolean => {
  if (bytes.length < offset + values.length) return false;
  return values.every((value, index) => bytes[offset + index] === value);
};

const readAscii = (bytes: Uint8Array, offset: number, length: number): string => {
  if (bytes.length < offset + length) return '';
  return String.fromCharCode(...Array.from(bytes.slice(offset, offset + length)));
};

const inferMimeTypeFromBytes = (bytes: Uint8Array): string | undefined => {
  if (bytesMatch(bytes, 0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (bytesMatch(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (bytesMatch(bytes, 0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (bytesMatch(bytes, 0, [0x42, 0x4d])) return 'image/bmp';
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE') return 'audio/wav';
  if (readAscii(bytes, 0, 4) === 'OggS') return 'audio/ogg';
  if (readAscii(bytes, 0, 3) === 'ID3') return 'audio/mpeg';
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (readAscii(bytes, 4, 4) === 'ftyp') {
    return readAscii(bytes, 8, 4) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (bytesMatch(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  return undefined;
};

const normalizeDataUrlMimeType = (mimeType: string, bytes: Uint8Array): string => {
  if (!GENERIC_BINARY_MIME_TYPES.has(mimeType)) return mimeType;
  return inferMimeTypeFromBytes(bytes) || mimeType || 'application/octet-stream';
};

export const isVideoDataUrl = (value?: string): boolean => {
  if (!value) return false;
  if (!value.startsWith('data:')) return false;
  try {
    const { mimeType, payload } = parseBase64DataUrl(value);
    if (mimeType.startsWith('video/')) return true;
    if (!GENERIC_BINARY_MIME_TYPES.has(mimeType)) return false;
    const inferredMimeType = normalizeDataUrlMimeType(mimeType, decodeBase64PrefixToBytes(payload, 64));
    return inferredMimeType.startsWith('video/');
  } catch {
    return false;
  }
};

const isRemoteVideoUrl = (value?: string): boolean => {
  if (!value) return false;
  return /^https?:\/\//i.test(value);
};

const shouldMigrateStoredVideoReference = (value?: string): boolean => {
  if (!value || isOpfsVideoRef(value)) return false;
  return isVideoDataUrl(value) || isRemoteVideoUrl(value);
};

export const dataUrlToBlob = (dataUrl: string): Blob => {
  const { mimeType, payload } = parseBase64DataUrl(dataUrl);
  const bytes = decodeBase64ToBytes(payload);
  const normalizedMimeType = normalizeDataUrlMimeType(mimeType, bytes);
  return new Blob([bytes], { type: normalizedMimeType });
};

export const blobToDataUrl = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to convert blob to data URL.'));
    reader.readAsDataURL(blob);
  });
};

const createVideoFileName = (blob: Blob, options?: PersistVideoOptions): string => {
  const parts = [
    sanitizeSegment(options?.projectId),
    sanitizeSegment(options?.episodeId),
    sanitizeSegment(options?.shotId),
    Date.now().toString(36),
    Math.random().toString(36).slice(2, 8),
  ].filter(Boolean);

  const extension = getVideoExtension(blob.type);
  return `${parts.join('_') || 'video'}.${extension}`;
};

const opfsRefToFileName = (ref: string): string => {
  return decodeURIComponent(ref.slice(OPFS_VIDEO_PREFIX.length));
};

const resolveOpfsBackupFileName = (entry: Pick<OpfsVideoBackupEntry, 'fileName' | 'path' | 'ref'>): string => {
  if (entry.fileName) return entry.fileName;

  const pathSegment = entry.path ? decodeURIComponent(entry.path.split('/').pop() || '') : '';
  if (pathSegment) return pathSegment;

  return opfsRefToFileName(entry.ref);
};

const writeBlobToOpfsFile = async (fileName: string, blob: Blob): Promise<string> => {
  const directory = await getVideoDirectory();
  const fileHandle = await directory.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return fileNameToOpfsRef(fileName);
};

const blobToOpfsRef = async (blob: Blob, options?: PersistVideoOptions): Promise<string> => {
  const fileName = createVideoFileName(blob, options);
  return writeBlobToOpfsFile(fileName, blob);
};

export const getAllOpfsVideoBackupFiles = async (): Promise<OpfsVideoBackupFile[]> => {
  if (!supportsOPFSVideoStorage()) return [];

  const directory = await getVideoDirectory();
  const files: OpfsVideoBackupFile[] = [];

  const directoryEntries = (directory as FileSystemDirectoryHandle & {
    entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
  }).entries();
  for await (const [fileName, handle] of directoryEntries) {
    if (handle.kind !== 'file') continue;

    const file = await (handle as FileSystemFileHandle).getFile();
    files.push({
      ref: fileNameToOpfsRef(fileName),
      fileName,
      path: `opfs/${fileName}`,
      mimeType: file.type || undefined,
      size: file.size,
      blob: file,
    });
  }

  files.sort((left, right) => left.fileName.localeCompare(right.fileName, 'en'));
  return files;
};

export const restoreOpfsVideoBackupFiles = async (
  entries: OpfsVideoBackupEntry[],
  resolveBlob: (path: string) => Promise<Blob>
): Promise<{ restoredCount: number; skippedCount: number; restoredPaths: string[] }> => {
  if (!entries.length || !supportsOPFSVideoStorage()) {
    return { restoredCount: 0, skippedCount: entries.length, restoredPaths: [] };
  }

  let restoredCount = 0;
  let skippedCount = 0;
  const restoredPaths: string[] = [];

  for (const entry of entries) {
    try {
      const fileName = resolveOpfsBackupFileName(entry);
      if (!fileName) {
        skippedCount++;
        continue;
      }

      const blob = await resolveBlob(entry.path);
      await writeBlobToOpfsFile(fileName, blob);
      restoredCount++;
      restoredPaths.push(entry.path);
    } catch (error) {
      console.warn('Restore OPFS video from backup failed.', error);
      skippedCount++;
    }
  }

  return { restoredCount, skippedCount, restoredPaths };
};

const fetchBlobFromUrl = async (url: string): Promise<Blob> => {
  return downloadVideoBlobWithRetry(url, fetchMediaWithCorsFallback);
};

const readBlobFromOpfsRef = async (ref: string): Promise<Blob> => {
  const directory = await getVideoDirectory();
  const fileName = opfsRefToFileName(ref);
  const handle = await directory.getFileHandle(fileName, { create: false });
  const file = await handle.getFile();
  return new Blob([file], { type: file.type || 'video/mp4' });
};

export const persistVideoReference = async (
  value: string,
  options?: PersistVideoOptions
): Promise<string> => {
  if (!value || isOpfsVideoRef(value)) {
    return value;
  }

  try {
    const canStoreInOpfs = supportsOPFSVideoStorage();
    if (!canStoreInOpfs && !options?.downloadWithoutOpfs) {
      return value;
    }

    let blob: Blob;
    if (isVideoDataUrl(value)) {
      if (!canStoreInOpfs) return value;
      blob = dataUrlToBlob(value);
    } else if (/^https?:\/\//i.test(value) || value.startsWith('blob:')) {
      blob = await fetchBlobFromUrl(value);
    } else {
      return value;
    }

    if (!canStoreInOpfs) {
      const dataUrl = await blobToDataUrl(blob);
      if (value.startsWith('blob:')) {
        URL.revokeObjectURL(value);
      }
      return dataUrl;
    }

    const opfsRef = await blobToOpfsRef(blob, options);
    if (value.startsWith('blob:')) {
      URL.revokeObjectURL(value);
    }
    return opfsRef;
  } catch (error) {
    if (error instanceof VideoDownloadError && /^https?:\/\//i.test(error.sourceUrl)) {
      options?.onDownloadFailure?.({
        url: error.sourceUrl,
        attempts: error.attempts,
      });
    }
    console.warn('Persist video to OPFS failed, fallback to original value.', error);
    return value;
  }
};

export const persistGeneratedVideoReference = async (
  generateVideo: () => Promise<string>,
  options?: Omit<PersistVideoOptions, 'onDownloadFailure'>
): Promise<PersistedVideoReferenceResult> => {
  let videoDownloadFailure: PersistedVideoReferenceResult['videoDownloadFailure'];

  try {
    const videoUrl = await generateVideo();
    const persistedVideoUrl = await persistVideoReference(videoUrl, {
      ...options,
      onDownloadFailure: (failure) => {
        videoDownloadFailure = failure;
      },
    });

    return {
      videoUrl: persistedVideoUrl,
      videoDownloadFailure,
    };
  } catch (error) {
    if (error instanceof VideoDownloadError && isRemoteVideoUrl(error.sourceUrl)) {
      return {
        videoUrl: error.sourceUrl,
        videoDownloadFailure: {
          url: error.sourceUrl,
          attempts: error.attempts,
        },
      };
    }
    throw error;
  }
};

export const resolveVideoToBlob = async (value: string): Promise<Blob> => {
  if (!value) throw new Error('Video reference is empty.');
  if (isOpfsVideoRef(value)) {
    return readBlobFromOpfsRef(value);
  }
  if (value.startsWith('data:')) {
    return dataUrlToBlob(value);
  }
  return fetchBlobFromUrl(value);
};

export const resolveVideoPlaybackSrc = async (value: string): Promise<ResolvePlaybackResult> => {
  if (!value) return { src: '' };
  if (!isOpfsVideoRef(value) && !isVideoDataUrl(value)) return { src: value };

  const blob = await resolveVideoToBlob(value);
  const objectUrl = URL.createObjectURL(blob);
  return {
    src: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
};

export const migrateProjectVideosToOPFS = async (
  project: WorkspaceEpisode,
  options: MigrateProjectVideosOptions = {}
): Promise<{ project: WorkspaceEpisode; changed: boolean; migratedCount: number }> => {
  if (!project?.shots?.length || !supportsOPFSVideoStorage()) {
    return { project, changed: false, migratedCount: 0 };
  }

  let changed = false;
  let migratedCount = 0;
  const updatedShots: Shot[] = [];

  for (const shot of project.shots) {
    if (!shot.interval) {
      updatedShots.push(shot);
      continue;
    }

    let interval = shot.interval;
    let shotChanged = false;
    let shotMigrated = 0;

    const currentValue = interval.videoUrl;
    let downloadFailures = normalizeVideoDownloadFailures(
      interval.videoDownloadFailures,
      interval.videoDownloadFailure,
    );
    const currentDownloadFailure = getVideoDownloadFailureForUrl(
      downloadFailures,
      undefined,
      currentValue,
    );
    const shouldSkipFailedCurrentDownload =
      isRemoteVideoUrl(currentValue) &&
      !!currentDownloadFailure &&
      !options.retryFailedDownloads;

    const storedFailures = interval.videoDownloadFailures || [];
    if (
      storedFailures.length !== downloadFailures.length ||
      interval.videoDownloadFailure?.url !== currentDownloadFailure?.url ||
      interval.videoDownloadFailure?.attempts !== currentDownloadFailure?.attempts
    ) {
      interval = {
        ...interval,
        videoDownloadFailure: currentDownloadFailure,
        videoDownloadFailures: downloadFailures.length > 0 ? downloadFailures : undefined,
      };
      shotChanged = true;
    }

    if (shouldMigrateStoredVideoReference(currentValue) && !shouldSkipFailedCurrentDownload) {
      const persisted = await persistVideoReference(currentValue, {
        projectId: project.projectId || project.id,
        episodeId: project.id,
        shotId: shot.id,
        onDownloadFailure: (failure) => {
          downloadFailures = upsertVideoDownloadFailure(downloadFailures, failure);
          shotChanged = true;
        },
      });
      if (persisted !== currentValue) {
        downloadFailures = removeVideoDownloadFailure(downloadFailures, currentValue);
        interval = {
          ...interval,
          videoUrl: persisted,
          videoDownloadFailure: undefined,
          videoDownloadFailures: downloadFailures.length > 0 ? downloadFailures : undefined,
        };
        shotChanged = true;
        shotMigrated++;
      }
    }

    const history = interval.videoUrlHistory || [];
    if (history.length > 0) {
      const nextHistory: string[] = [];
      for (const item of history) {
        const historyDownloadFailure = getVideoDownloadFailureForUrl(
          downloadFailures,
          undefined,
          item,
        );
        const shouldSkipFailedHistoryDownload =
          isRemoteVideoUrl(item) &&
          !!historyDownloadFailure &&
          !options.retryFailedDownloads;
        if (shouldMigrateStoredVideoReference(item) && !shouldSkipFailedHistoryDownload) {
          const persisted = await persistVideoReference(item, {
            projectId: project.projectId || project.id,
            episodeId: project.id,
            shotId: shot.id,
            onDownloadFailure: (failure) => {
              downloadFailures = upsertVideoDownloadFailure(downloadFailures, failure);
              shotChanged = true;
            },
          });
          nextHistory.push(persisted);
          if (persisted !== item) {
            downloadFailures = removeVideoDownloadFailure(downloadFailures, item);
            shotChanged = true;
            shotMigrated++;
          }
        } else {
          nextHistory.push(item);
        }
      }
      if (shotChanged) {
        interval = {
          ...interval,
          videoUrlHistory: nextHistory,
          videoDownloadFailure: getVideoDownloadFailureForUrl(
            downloadFailures,
            undefined,
            interval.videoUrl,
          ),
          videoDownloadFailures: downloadFailures.length > 0 ? downloadFailures : undefined,
        };
      }
    }

    const knownVideoUrls = new Set(
      [interval.videoUrl, ...(interval.videoUrlHistory || [])]
        .filter((value): value is string => !!value),
    );
    const filteredFailures = downloadFailures.filter(failure => knownVideoUrls.has(failure.url));
    const currentFailure = getVideoDownloadFailureForUrl(
      filteredFailures,
      undefined,
      interval.videoUrl,
    );
    const currentFailures = interval.videoDownloadFailures || [];
    const failuresChanged =
      currentFailures.length !== filteredFailures.length ||
      currentFailures.some(
        (failure, index) =>
          failure.url !== filteredFailures[index]?.url ||
          failure.attempts !== filteredFailures[index]?.attempts,
      ) ||
      interval.videoDownloadFailure?.url !== currentFailure?.url ||
      interval.videoDownloadFailure?.attempts !== currentFailure?.attempts;
    if (failuresChanged) {
      interval = {
        ...interval,
        videoDownloadFailure: currentFailure,
        videoDownloadFailures: filteredFailures.length > 0 ? filteredFailures : undefined,
      };
      shotChanged = true;
    }

    if (shotChanged) {
      changed = true;
      migratedCount += shotMigrated;
      updatedShots.push({ ...shot, interval });
    } else {
      updatedShots.push(shot);
    }
  }

  if (!changed) {
    return { project, changed: false, migratedCount: 0 };
  }

  return {
    project: {
      ...project,
      shots: updatedShots,
    },
    changed: true,
    migratedCount,
  };
};

export const materializeProjectVideosForExport = async (project: WorkspaceEpisode): Promise<WorkspaceEpisode> => {
  if (!project?.shots?.length) return project;

  let changed = false;
  const updatedShots: Shot[] = [];
  const failedOpfsShots: string[] = [];

  for (const shot of project.shots) {
    if (!shot.interval) {
      updatedShots.push(shot);
      continue;
    }

    let interval = shot.interval;
    let shotChanged = false;
    let failed = false;

    const value = interval.videoUrl;
    if (value && isOpfsVideoRef(value)) {
      try {
        const blob = await resolveVideoToBlob(value);
        const dataUrl = await blobToDataUrl(blob);
        interval = { ...interval, videoUrl: dataUrl };
        shotChanged = true;
      } catch (error) {
        console.warn('Materialize OPFS video for export failed.', error);
        failedOpfsShots.push(shot.id);
        failed = true;
      }
    }

    const history = interval.videoUrlHistory || [];
    if (!failed && history.length > 0) {
      const nextHistory: string[] = [];
      for (const item of history) {
        if (item && isOpfsVideoRef(item)) {
          try {
            const blob = await resolveVideoToBlob(item);
            const dataUrl = await blobToDataUrl(blob);
            nextHistory.push(dataUrl);
            shotChanged = true;
          } catch (error) {
            console.warn('Materialize OPFS video history failed.', error);
            failedOpfsShots.push(`${shot.id}:history`);
            failed = true;
            nextHistory.push(item);
          }
        } else {
          nextHistory.push(item);
        }
      }
      if (shotChanged) {
        interval = { ...interval, videoUrlHistory: nextHistory };
      }
    }

    if (failed) {
      updatedShots.push(shot);
      continue;
    }

    if (shotChanged) {
      changed = true;
      updatedShots.push({ ...shot, interval });
    } else {
      updatedShots.push(shot);
    }
  }

  if (failedOpfsShots.length > 0) {
    throw new Error(
      `Failed to export ${failedOpfsShots.length} OPFS video(s): ${failedOpfsShots.join(', ')}`
    );
  }

  if (!changed) return project;
  return {
    ...project,
    shots: updatedShots,
  };
};
