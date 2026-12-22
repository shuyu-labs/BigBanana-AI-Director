import type { WorkspaceEpisode } from '../core/types';
import { shotNumber } from './deliveryPlan';

export type MediaKind = 'image' | 'audio' | 'video';

export interface DeliveryAsset {
  id: string;
  shotId?: string;
  shotNumber?: string;
  kind: MediaKind;
  url: string;
  stem: string;
  renamedFrom?: string;
}

export const safeFileName = (value: string | undefined, fallback: string): string => {
  const name = (value || '').replace(/[\\/?%*:|"<>\u0000-\u001f]/g, '_').trim().slice(0, 110).replace(/[. ]+$/, '');
  if (!name) return fallback;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
};

export const collectSegmentAssets = (project: WorkspaceEpisode): DeliveryAsset[] =>
  project.shots.flatMap((shot, index) => {
    const url = shot.interval?.videoUrl?.trim();
    if (!url) return [];
    const number = shotNumber(index);
    return [{ id: shot.id, shotId: shot.id, shotNumber: number, kind: 'video', url, stem: `shot_${number}` }];
  });

/** Enumerate once for preflight, download and manifest. Reserve paths before fetching so retries are stable. */
export const collectSourceAssets = (project: WorkspaceEpisode): DeliveryAsset[] => {
  const assets: DeliveryAsset[] = [];
  const paths = new Set<string>();
  const add = (id: string, stem: string, source: string | undefined, kind: MediaKind, index?: number) => {
    let path = stem;
    let suffix = 2;
    while (paths.has(path.normalize().toLowerCase())) path = `${stem}_${suffix++}`;
    paths.add(path.normalize().toLowerCase());
    assets.push({
      id, kind, url: source?.trim() || '', stem: path,
      ...(path !== stem && { renamedFrom: stem }),
      ...(index !== undefined && { shotId: project.shots[index].id, shotNumber: shotNumber(index) }),
    });
  };
  const include = (
    id: string, path: string, url?: string, history?: string[], index?: number,
    kind: MediaKind = 'image', expected = false,
  ) => {
    if (url || expected) add(id, path, url, kind, index);
    history?.forEach((previous, n) =>
      add(id, `${path}_history_${String(n + 1).padStart(2, '0')}`, previous, kind, index));
  };

  const data = project.scriptData;
  for (const character of data?.characters || []) {
    const stem = `characters/${safeFileName(character.name, 'character')}`;
    include(character.id, `${stem}_base`, character.referenceImage, character.referenceImageHistory, undefined, 'image',
      character.status === 'completed' && !character.turnaround?.imageUrl && !character.threeView?.imageUrl);
    include(character.id, `${stem}_shape`, character.shapeReferenceImage);
    include(character.id, `${stem}_turnaround`, character.turnaround?.imageUrl);
    include(character.id, `${stem}_three_view`, character.threeView?.imageUrl);
    for (const variation of character.variations || []) {
      include(variation.id, `${stem}_${safeFileName(variation.name, 'variation')}`, variation.referenceImage, variation.referenceImageHistory,
        undefined, 'image', variation.status === 'completed');
    }
  }
  for (const scene of data?.scenes || []) {
    const stem = `scenes/${safeFileName(scene.location, 'scene')}`;
    include(scene.id, stem, scene.referenceImage, scene.referenceImageHistory, undefined, 'image', scene.status === 'completed');
    include(scene.id, `${stem}_shape`, scene.shapeReferenceImage);
  }
  for (const prop of data?.props || []) {
    const stem = `props/${safeFileName(prop.name, 'prop')}`;
    include(prop.id, stem, prop.referenceImage, prop.referenceImageHistory, undefined, 'image', prop.status === 'completed');
    include(prop.id, `${stem}_shape`, prop.shapeReferenceImage);
  }

  project.shots.forEach((shot, index) => {
    const stem = `shot_${shotNumber(index)}`;
    for (const frame of shot.keyframes || []) {
      include(frame.id, `shots/${stem}_${frame.type}_frame`, frame.imageUrl, frame.imageUrlHistory, index,
        'image', frame.status === 'completed');
    }
    const grid = shot.nineGrid;
    include(shot.id, `shots/${stem}_nine_grid`, grid?.imageUrl, grid?.imageUrlHistory, index,
      'image', grid?.status === 'completed');
    for (const [size, variant] of Object.entries(grid?.layoutVariants || {})) {
      if (!variant || (size === String(grid?.layout?.panelCount) && grid?.imageUrl && grid.imageUrl === variant.imageUrl)) continue;
      include(shot.id, `shots/${stem}_grid_${safeFileName(size, 'layout')}`, variant.imageUrl, variant.imageUrlHistory, index);
    }
    include(shot.id, `videos/${stem}`, shot.interval?.videoUrl, shot.interval?.videoUrlHistory, index,
      'video', shot.interval?.status === 'completed');
    include(shot.id, `dubbing/${stem}`, shot.dubbing?.audioUrl, undefined, index,
      'audio', shot.dubbing?.status === 'completed');
  });
  return assets;
};

/** A provider's content type can describe the request instead of the actual file. Never relabel unknown bytes. */
export const mediaExtension = async (blob: Blob, kind: MediaKind): Promise<string | undefined> => {
  const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const head = String.fromCharCode(...bytes);
  const mime = blob.type.toLowerCase().split(';')[0];
  const riff = head.startsWith('RIFF') && head.slice(8, 12);
  const brand = head.slice(4, 8) === 'ftyp' && head.slice(8, 12);
  if (kind === 'image') {
    if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
    if (head.startsWith('\xff\xd8\xff')) return 'jpg';
    if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif';
    if (head.startsWith('BM')) return 'bmp';
    if (head.startsWith('II*\0') || head.startsWith('MM\0*')) return 'tif';
    if (riff === 'WEBP') return 'webp';
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (brand === 'heic' || brand === 'heix') return 'heic';
    return undefined;
  }
  if (head.startsWith('\x1a\x45\xdf\xa3')) {
    return head.includes('matroska') ? (kind === 'video' ? 'mkv' : 'mka') : 'webm';
  }
  if (head.startsWith('OggS')) return kind === 'video' ? 'ogv' : 'ogg';
  if (brand && !['avif', 'avis', 'heic', 'heix', 'mif1'].includes(brand)) {
    if (brand === 'qt  ') return kind === 'video' ? 'mov' : undefined;
    if (kind === 'audio') return 'm4a';
    if (brand !== 'M4A ' && brand !== 'M4B ') return 'mp4';
  }
  if (kind === 'video') return riff === 'AVI ' ? 'avi' : undefined;
  if (riff === 'WAVE') return 'wav';
  if (head.startsWith('fLaC')) return 'flac';
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'aac';
  if (head.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'mp3';
  if (bytes.length && ['audio/pcm', 'audio/x-pcm'].includes(mime)) return 'pcm';
  return undefined;
};
