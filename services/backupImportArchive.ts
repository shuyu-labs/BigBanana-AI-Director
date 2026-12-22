import type JSZip from 'jszip';
import i18n from '../locales';
import { parseBackupArchive } from './backupArchiveService';
import { isOpfsVideoRef } from './videoStorageService';
import type { IndexedDBExportPayload } from './workspaceRepository';

const MEDIA_PREFIX = '__bb_media__/';
const MEDIA_KEY = /(?:image|thumbnail|poster|video|audio|media|storage|object)(?:url)?(?:history)?$/i;
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  bmp: 'image/bmp', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
};

export interface BackupMediaSummary {
  packaged: number;
  embedded: number;
  external: number;
  local: number;
  missing: number;
}

export async function inspectBackupArchive(file: File) {
  let zip: JSZip | undefined;
  let payload: IndexedDBExportPayload;
  if (file.name.toLowerCase().endsWith('.zip')) {
    // The legacy ZIP parser restores OPFS files by their original names, even before confirmation.
    const JSZip = (await import('jszip')).default;
    zip = await JSZip.loadAsync(await file.arrayBuffer());
    const manifest = zip.file('backup.json');
    if (!manifest) throw new Error(i18n.t('projectOverview:backup.invalid'));
    payload = JSON.parse(await manifest.async('text'));
  } else {
    payload = await parseBackupArchive(file);
  }

  const opfs = payload?.opfsVideos?.files || [];
  const opfsByRef = new Map(opfs.map(entry => [entry.ref, entry.path]));
  const opfsTypes = new Map(opfs.map(entry => [entry.path, entry.mimeType]));
  const packaged = new Map<string, Array<(url: string) => void>>();
  const missing = new Set<string>();
  const embedded = new Set<string>();
  const external = new Set<string>();
  const local = new Set<string>();

  const inspect = (object: unknown, parentKey = '') => {
    if (!object || typeof object !== 'object') return;
    for (const [key, value] of Object.entries(object)) {
      const field = Array.isArray(object) ? parentKey : key;
      if (typeof value !== 'string') {
        inspect(value, field);
        continue;
      }
      const path = value.startsWith(MEDIA_PREFIX)
        ? value.slice(MEDIA_PREFIX.length)
        : isOpfsVideoRef(value) && zip ? opfsByRef.get(value) : undefined;
      if (path !== undefined) {
        if (!zip?.file(path)) {
          missing.add(path);
          continue;
        }
        const targets = packaged.get(path) || [];
        targets.push(url => { (object as Record<string, unknown>)[key] = url; });
        packaged.set(path, targets);
      } else if (/^data:(?:image|audio|video)\//i.test(value)) {
        embedded.add(value);
      } else if (isOpfsVideoRef(value) || value.startsWith('blob:')) {
        local.add(value);
      } else if (MEDIA_KEY.test(field) && /^https?:\/\//i.test(value)) {
        external.add(value);
      }
    }
  };
  inspect(payload?.stores);
  const media: BackupMediaSummary = {
    packaged: packaged.size, embedded: embedded.size, external: external.size, local: local.size, missing: missing.size,
  };
  const materialize = async () => {
    if (media.missing) throw new Error(i18n.t('projectOverview:backup.missing'));
    // Only unpack files actually referenced by this backup. The repository allocates fresh OPFS names.
    for (const [path, targets] of packaged) {
      const type = opfsTypes.get(path) || MIME[path.split('.').pop()!.toLowerCase()] || 'application/octet-stream';
      const data = await zip!.file(path)!.async('base64');
      if (!data) throw new Error(i18n.t('projectOverview:backup.missing'));
      const url = `data:${type};base64,${data}`;
      targets.forEach(set => set(url));
    }
    return payload;
  };
  return { payload, media, materialize };
}
