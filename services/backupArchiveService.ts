import type { IndexedDBExportPayload, OpfsVideoBackupManifest } from './workspaceRepository';
import { fetchMediaWithCorsFallback } from './mediaFetchService';
import {
  blobToDataUrl,
  dataUrlToBlob,
  getAllOpfsVideoBackupFiles,
  isOpfsVideoRef,
  resolveVideoToBlob,
  restoreOpfsVideoBackupFiles,
  supportsOPFSVideoStorage,
} from './videoStorageService';

const BACKUP_MANIFEST_FILE = 'backup.json';
const BACKUP_MEDIA_PREFIX = '__bb_media__/';
const BACKUP_ZIP_EXTENSION = 'zip';
const OPFS_BACKUP_SCHEMA_VERSION = 1;
const MEDIA_FIELD_NAME_PATTERN = /^(referenceImage|referenceImageHistory|imageUrl|imageUrlHistory|videoUrl|videoUrlHistory|audioUrl|audioUrlHistory|thumbnail|objectUrl|storageUrl|posterUrl)$/i;

type JsonLike =
  | null
  | boolean
  | number
  | string
  | JsonLike[]
  | { [key: string]: JsonLike };

export interface SerializedBackupArchive {
  blob: Blob;
  extension: typeof BACKUP_ZIP_EXTENSION;
  mimeType: 'application/zip';
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const isDataUrl = (value: string): boolean => /^data:[^;]+;base64,/i.test(value);
const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value);
const isBlobUrl = (value: string): boolean => value.startsWith('blob:');

const looksLikeMediaFieldName = (value?: string): boolean => {
  if (!value) return false;
  return MEDIA_FIELD_NAME_PATTERN.test(value);
};

const isPortableMediaMimeType = (mimeType?: string): boolean => {
  const normalized = String(mimeType || '').toLowerCase();
  return (
    normalized.startsWith('image/')
    || normalized.startsWith('video/')
    || normalized.startsWith('audio/')
    || normalized === 'application/octet-stream'
  );
};

const sanitizeExtension = (value: string): string => value.replace(/[^a-z0-9]+/gi, '').toLowerCase();

const inferExtensionFromMimeType = (mimeType?: string): string => {
  const normalized = String(mimeType || '').toLowerCase();
  if (!normalized) return 'bin';
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('jpeg')) return 'jpg';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('gif')) return 'gif';
  if (normalized.includes('bmp')) return 'bmp';
  if (normalized.includes('svg')) return 'svg';
  if (normalized.includes('mpeg')) return 'mp3';
  if (normalized.includes('mp3')) return 'mp3';
  if (normalized.includes('wav')) return 'wav';
  if (normalized.includes('ogg')) return 'ogg';
  if (normalized.includes('webm')) return 'webm';
  if (normalized.includes('quicktime')) return 'mov';
  if (normalized.includes('mp4')) return 'mp4';

  const slashIndex = normalized.indexOf('/');
  if (slashIndex >= 0) {
    const subtype = normalized.slice(slashIndex + 1).split(';')[0];
    const cleaned = sanitizeExtension(subtype);
    if (cleaned) return cleaned;
  }
  return 'bin';
};

const inferMimeTypeFromPath = (path: string): string | undefined => {
  const extension = sanitizeExtension(path.split('.').pop() || '');
  switch (extension) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    case 'svg':
      return 'image/svg+xml';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'ogv':
      return 'video/ogg';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    default:
      return undefined;
  }
};

const withInferredMimeType = (blob: Blob, path: string): Blob => {
  const inferredMimeType = inferMimeTypeFromPath(path);
  const normalizedMimeType = String(blob.type || '').toLowerCase();
  if (!inferredMimeType || (normalizedMimeType && normalizedMimeType !== 'application/octet-stream')) {
    return blob;
  }
  return new Blob([blob], { type: inferredMimeType });
};

const loadZip = async () => {
  const JSZip = (await import('jszip')).default;
  return JSZip;
};

const toPortableMediaBlob = async (value: string, fieldName?: string): Promise<Blob | null> => {
  if (isDataUrl(value)) {
    return dataUrlToBlob(value);
  }
  if (isOpfsVideoRef(value)) {
    return resolveVideoToBlob(value);
  }
  if ((isHttpUrl(value) || isBlobUrl(value)) && looksLikeMediaFieldName(fieldName)) {
    try {
      const response = await fetchMediaWithCorsFallback(value);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blob = await response.blob();
      if (!isPortableMediaMimeType(blob.type)) {
        return null;
      }

      return blob;
    } catch (error) {
      console.warn(`Skip externalizing remote media for backup (${fieldName || 'unknown'}).`, error);
      return null;
    }
  }
  return null;
};

const externalizeMediaInValue = async (
  value: unknown,
  addMediaFile: (blob: Blob) => Promise<string>,
  fieldName?: string,
  resolveExistingMediaPath?: (value: string) => string | undefined
): Promise<JsonLike | undefined> => {
  if (typeof value === 'string') {
    const existingMediaPath = resolveExistingMediaPath?.(value);
    if (existingMediaPath) {
      return `${BACKUP_MEDIA_PREFIX}${existingMediaPath}`;
    }

    const blob = await toPortableMediaBlob(value, fieldName);
    if (!blob) {
      return value;
    }
    const mediaPath = await addMediaFile(blob);
    return `${BACKUP_MEDIA_PREFIX}${mediaPath}`;
  }

  if (Array.isArray(value)) {
    const items = await Promise.all(
      value.map((item) => externalizeMediaInValue(item, addMediaFile, fieldName, resolveExistingMediaPath))
    );
    return items.map((item) => item === undefined ? null : item) as JsonLike[];
  }

  if (isPlainObject(value)) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [
        key,
        await externalizeMediaInValue(item, addMediaFile, key, resolveExistingMediaPath),
      ] as const)
    );
    return Object.fromEntries(entries.filter(([, item]) => item !== undefined)) as {
      [key: string]: JsonLike;
    };
  }

  if (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'number'
  ) {
    return value as JsonLike;
  }

  return value === undefined ? undefined : String(value);
};

export const serializeBackupArchive = async (payload: unknown): Promise<SerializedBackupArchive> => {
  const JSZip = await loadZip();
  const zip = new JSZip();
  let mediaIndex = 0;
  const exportedAt = Date.now();
  let opfsVideos: OpfsVideoBackupManifest | undefined;

  const addMediaFile = async (blob: Blob): Promise<string> => {
    mediaIndex += 1;
    const extension = inferExtensionFromMimeType(blob.type);
    const mediaPath = `media/${String(mediaIndex).padStart(6, '0')}.${extension}`;
    zip.file(mediaPath, blob);
    return mediaPath;
  };

  const opfsFiles = await getAllOpfsVideoBackupFiles();
  const opfsMediaPathByRef = new Map<string, string>();
  for (const file of opfsFiles) {
    zip.file(file.path, file.blob);
    opfsMediaPathByRef.set(file.ref, file.path);
  }

  if (isPlainObject(payload) && opfsFiles.length > 0) {
    opfsVideos = {
      schemaVersion: OPFS_BACKUP_SCHEMA_VERSION,
      exportedAt,
      files: opfsFiles.map(({ blob, ...meta }) => meta),
    };
  }

  const externalizedPayload = await externalizeMediaInValue(
    payload,
    addMediaFile,
    undefined,
    (value) => opfsMediaPathByRef.get(value)
  );
  const manifestPayload = isPlainObject(externalizedPayload) && opfsVideos
    ? {
        ...externalizedPayload,
        opfsVideos,
      }
    : externalizedPayload;
  zip.file(BACKUP_MANIFEST_FILE, JSON.stringify(manifestPayload, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    blob,
    extension: BACKUP_ZIP_EXTENSION,
    mimeType: 'application/zip',
  };
};

const restoreExternalizedMediaInValue = async (
  value: unknown,
  resolveMediaFile: (path: string) => Promise<string>
): Promise<unknown> => {
  if (typeof value === 'string' && value.startsWith(BACKUP_MEDIA_PREFIX)) {
    return resolveMediaFile(value.slice(BACKUP_MEDIA_PREFIX.length));
  }

  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => restoreExternalizedMediaInValue(item, resolveMediaFile)));
  }

  if (isPlainObject(value)) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [key, await restoreExternalizedMediaInValue(item, resolveMediaFile)] as const)
    );
    return Object.fromEntries(entries);
  }

  return value;
};

export const parseBackupArchive = async (file: File): Promise<IndexedDBExportPayload> => {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.json')) {
    return JSON.parse(await file.text()) as IndexedDBExportPayload;
  }

  if (!lowerName.endsWith('.zip')) {
    throw new Error('Unsupported backup file type.');
  }

  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const manifestFile = zip.file(BACKUP_MANIFEST_FILE);
  if (!manifestFile) {
    throw new Error('Backup archive is missing backup.json.');
  }

  const manifest = JSON.parse(await manifestFile.async('text')) as IndexedDBExportPayload;
  const shouldRestoreOpfsRefs = supportsOPFSVideoStorage();

  const readZipBlob = async (path: string): Promise<Blob> => {
    const mediaFile = zip.file(path);
    if (!mediaFile) {
      throw new Error(`Backup archive is missing media file: ${path}`);
    }

    return withInferredMimeType(await mediaFile.async('blob'), path);
  };

  const restoredOpfsPaths = new Set<string>();
  if (shouldRestoreOpfsRefs && manifest.opfsVideos?.files?.length) {
    const restoreResult = await restoreOpfsVideoBackupFiles(manifest.opfsVideos.files, readZipBlob);
    restoreResult.restoredPaths.forEach((path) => restoredOpfsPaths.add(path));
  }

  const opfsPathToRef = new Map<string, string>();
  if (shouldRestoreOpfsRefs) {
    (manifest.opfsVideos?.files || []).forEach((file) => {
      if (file.path && file.ref && restoredOpfsPaths.has(file.path)) {
        opfsPathToRef.set(file.path, file.ref);
      }
    });
  }

  const dataUrlCache = new Map<string, Promise<string>>();
  const resolveMediaFile = async (path: string): Promise<string> => {
    const opfsRef = opfsPathToRef.get(path);
    if (opfsRef) {
      return opfsRef;
    }

    const cached = dataUrlCache.get(path);
    if (cached) return cached;

    const pending = (async () => {
      const blob = await readZipBlob(path);
      return blobToDataUrl(blob);
    })();

    dataUrlCache.set(path, pending);
    return pending;
  };

  const restored = await restoreExternalizedMediaInValue(manifest, resolveMediaFile);
  return restored as IndexedDBExportPayload;
};
