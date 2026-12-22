import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { constants as fsConstants, promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';

const REQUIRED_DRAFT_FILES = ['draft_info.json', 'draft_meta_info.json', 'draft_settings', 'key_value.json'];
const DEFAULT_BODY_LIMIT = process.env.JIANYING_BODY_LIMIT || '2gb';
const MAX_MEDIA_COUNT = Number.parseInt(process.env.JIANYING_MAX_MEDIA_COUNT || '500', 10);
const MAX_TOTAL_MEDIA_BYTES = Number.parseInt(
  process.env.JIANYING_MAX_MEDIA_BYTES || String(2 * 1024 * 1024 * 1024),
  10,
);

const isObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));

const cloneJson = (value) => {
  if (!isObject(value)) return {};
  return JSON.parse(JSON.stringify(value));
};

export const sanitizeJianyingDraftName = (value, fallback = 'BigBanana_Jianying_Draft') => {
  const cleaned = String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .replace(/^\.+$/g, '')
    .trim();
  const name = (cleaned || fallback).slice(0, 96).replace(/[. ]+$/g, '');
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
    ? `_${name.slice(0, 95)}`
    : name;
};

const getEnvRoot = () => {
  const value = process.env.JIANYING_DRAFT_ROOT || process.env.JIANYING_PROJECTS_ROOT || '';
  return String(value).trim();
};

export const getJianyingDraftRootCandidates = (env = process.env, platform = process.platform) => {
  const explicit = String(env.JIANYING_DRAFT_ROOT || env.JIANYING_PROJECTS_ROOT || '').trim();
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));

  const home = env.USERPROFILE || env.HOME || os.homedir();
  const localAppData = env.LOCALAPPDATA || (platform === 'win32' ? path.join(home, 'AppData', 'Local') : '');

  if (platform === 'win32') {
    if (localAppData) {
      candidates.push(path.join(localAppData, 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft'));
      candidates.push(path.join(localAppData, 'Jianying', 'User Data', 'Projects', 'com.lveditor.draft'));
      candidates.push(path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'));
    }
    candidates.push(path.join(home, 'Movies', 'JianyingPro Drafts'));
  } else {
    candidates.push(path.join(home, 'Movies', 'JianyingPro Drafts'));
    candidates.push(path.join(home, 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft'));
    candidates.push(path.join(home, 'Library', 'Application Support', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft'));
  }

  return Array.from(new Set(candidates.map((candidate) => path.resolve(candidate))));
};

const isDirectory = async (candidate) => {
  try {
    return (await fs.stat(candidate)).isDirectory();
  } catch {
    return false;
  }
};

const isWritableDirectory = async (candidate) => {
  if (!(await isDirectory(candidate))) return false;
  try {
    await fs.access(candidate, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * Locate the folder in which Jianying stores draft directories. The explicit
 * environment override is intentionally returned even before it exists so a
 * local service can create a freshly configured folder on first export.
 */
export const detectJianyingDraftRoot = async () => {
  const candidates = getJianyingDraftRootCandidates();
  const explicitRoot = getEnvRoot();

  for (const candidate of candidates) {
    if (await isWritableDirectory(candidate)) {
      return {
        available: true,
        rootPath: candidate,
        canCreate: true,
        explicit: Boolean(explicitRoot && path.resolve(explicitRoot) === candidate),
        platform: process.platform,
        recommendedVersion: '5.9 or earlier',
      };
    }
  }

  if (explicitRoot) {
    const rootPath = path.resolve(explicitRoot);
    const parentExists = await isDirectory(path.dirname(rootPath));
    return {
      available: parentExists,
      rootPath,
      canCreate: parentExists,
      explicit: true,
      platform: process.platform,
      recommendedVersion: '5.9 or earlier',
      reason: parentExists
        ? 'The configured Jianying draft folder will be created on first export.'
        : 'The configured Jianying draft folder parent does not exist.',
    };
  }

  return {
    available: false,
    rootPath: candidates[0] || '',
    canCreate: false,
    explicit: false,
    platform: process.platform,
    recommendedVersion: '5.9 or earlier',
    reason: 'Jianying draft folder was not found. Start Jianying once or set JIANYING_DRAFT_ROOT.',
  };
};

const ensureJianyingDraftRoot = async () => {
  const detected = await detectJianyingDraftRoot();
  if (!detected.available || !detected.rootPath) {
    const error = new Error(detected.reason || 'Jianying draft folder is unavailable.');
    error.code = 'JIANYING_ROOT_UNAVAILABLE';
    throw error;
  }

  await fs.mkdir(detected.rootPath, { recursive: true });
  if (!(await isWritableDirectory(detected.rootPath))) {
    const error = new Error(`Jianying draft folder is not writable: ${detected.rootPath}`);
    error.code = 'JIANYING_ROOT_NOT_WRITABLE';
    throw error;
  }
  return detected;
};

const getMaterialId = (material) => String(material?.id || material?.material_id || material?.music_id || '').trim();

const getDraftMaterialIds = (draftInfo) => {
  const videos = Array.isArray(draftInfo?.materials?.videos) ? draftInfo.materials.videos : [];
  const audios = Array.isArray(draftInfo?.materials?.audios) ? draftInfo.materials.audios : [];
  return new Set([...videos, ...audios].map(getMaterialId).filter(Boolean));
};

const validateBase64 = (value) => {
  const raw = String(value || '').replace(/^data:[^,]+,/i, '').replace(/\s+/g, '');
  if (!raw || raw.length % 4 === 1 || !/^[a-z0-9+/]*={0,2}$/i.test(raw)) {
    throw new Error('Media payload is not valid base64.');
  }
  return raw;
};

const decodeMediaData = (value) => {
  const raw = validateBase64(value);
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) throw new Error('Media payload is empty.');
  return buffer;
};

const sanitizeFileStem = (value, fallback) => String(value || '')
  .trim()
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  .replace(/\s+/g, '_')
  .replace(/[. ]+$/g, '')
  .slice(0, 72) || fallback;

const inferExtension = (media) => {
  const mime = String(media?.mimeType || '').toLowerCase();
  if (mime.includes('quicktime')) return 'mov';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg')) return media?.kind === 'video' ? 'ogv' : 'ogg';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('m4a') || mime.includes('mp4')) return media?.kind === 'audio' ? 'm4a' : 'mp4';

  const sourceExtension = String(media?.fileName || '').split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  const allowed = media?.kind === 'audio'
    ? ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm']
    : ['mp4', 'mov', 'webm', 'ogv'];
  return allowed.includes(sourceExtension) ? sourceExtension : media?.kind === 'audio' ? 'mp3' : 'mp4';
};

const assertSafeChildPath = (root, child) => {
  const rootResolved = path.resolve(root);
  const childResolved = path.resolve(child);
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : `${rootResolved}${path.sep}`;
  if (childResolved !== rootResolved && !childResolved.startsWith(prefix)) {
    throw new Error('Refusing to write outside the Jianying draft root.');
  }
  return childResolved;
};

const reserveDraftDirectory = async (rootPath, baseName) => {
  for (let index = 0; index < 1000; index += 1) {
    const draftName = index === 0 ? baseName : `${baseName}_${index}`;
    const draftPath = assertSafeChildPath(rootPath, path.join(rootPath, draftName));
    try {
      // mkdir without 'recursive' reserves this name across concurrent exports.
      await fs.mkdir(draftPath);
      return { draftName, draftPath };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No available directory name for the Jianying draft.');
};

const defaultMetaInfo = (draftId, draftName) => ({
  cloud_package_completed_time: '',
  draft_cloud_capcut_purchase_info: '',
  draft_cloud_last_action_download: false,
  draft_cloud_materials: [],
  draft_cloud_purchase_info: '',
  draft_cloud_template_id: '',
  draft_cloud_tutorial_info: '',
  draft_cloud_videocut_purchase_info: '',
  draft_cover: '',
  draft_deeplink_url: '',
  draft_enterprise_info: {
    draft_enterprise_extra: '',
    draft_enterprise_id: '',
    draft_enterprise_name: '',
    enterprise_material: [],
  },
  draft_fold_path: '',
  draft_id: draftId,
  draft_is_ai_packaging_used: false,
  draft_is_ai_shorts: false,
  draft_is_ai_translate: false,
  draft_is_article_video_draft: false,
  draft_is_from_deeplink: 'false',
  draft_is_invisible: false,
  draft_materials: [
    { type: 0, value: [] },
    { type: 1, value: [] },
    { type: 2, value: [] },
    { type: 3, value: [] },
    { type: 6, value: [] },
    { type: 7, value: [] },
    { type: 8, value: [] },
  ],
  draft_materials_copied_info: [],
  draft_name: draftName,
  draft_new_version: '',
  draft_removable_storage_device: '',
  draft_root_path: '',
  draft_segment_extra_info: [],
  draft_type: '',
  tm_draft_cloud_completed: '',
  tm_draft_cloud_modified: 0,
  tm_draft_removed: 0,
  tm_duration: 0,
});

const defaultDraftSettings = () => '[General]\ndraft_create_time=0\ndraft_last_edit_time=0\nreal_edit_keys=1\nreal_edit_seconds=0\n';

const isValidTimeRange = (value) => isObject(value)
  && Number.isSafeInteger(Number(value.start))
  && Number.isSafeInteger(Number(value.duration))
  && Number(value.start) >= 0
  && Number(value.duration) > 0;

const validatePayload = (body) => {
  if (!isObject(body)) throw new Error('Export payload must be a JSON object.');
  if (!isObject(body.draftInfo)) throw new Error('Missing draftInfo.');
  if (!isObject(body.draftInfo.materials)) throw new Error('draftInfo.materials is missing.');
  if (!Array.isArray(body.draftInfo.materials.videos)) body.draftInfo.materials.videos = [];
  if (!Array.isArray(body.draftInfo.materials.audios)) body.draftInfo.materials.audios = [];
  if (!Array.isArray(body.draftInfo.tracks)) throw new Error('draftInfo.tracks must be an array.');
  if (!Array.isArray(body.media)) throw new Error('media must be an array.');
  if (body.media.length > MAX_MEDIA_COUNT) throw new Error(`Too many media files (limit ${MAX_MEDIA_COUNT}).`);

  const materialIds = getDraftMaterialIds(body.draftInfo);
  const materialKinds = new Map();
  const materialDurations = new Map();
  for (const [kind, materials] of [
    ['video', body.draftInfo.materials.videos],
    ['audio', body.draftInfo.materials.audios],
  ]) {
    materials.forEach((material) => {
      const id = getMaterialId(material);
      if (!id) throw new Error(`A ${kind} material is missing its id.`);
      if (materialKinds.has(id)) throw new Error(`Duplicate draft material id: ${id}`);
      materialKinds.set(id, kind);
      materialDurations.set(id, Number(material.duration));
    });
  }
  const seenMediaIds = new Set();
  let estimatedBytes = 0;
  body.media.forEach((media, index) => {
    if (!isObject(media)) throw new Error(`media[${index}] is invalid.`);
    const materialId = String(media.materialId || '').trim();
    if (!materialId || !materialIds.has(materialId)) {
      throw new Error(`media[${index}] references an unknown material.`);
    }
    if (seenMediaIds.has(materialId)) throw new Error(`Duplicate media material id: ${materialId}`);
    seenMediaIds.add(materialId);
    if (!['video', 'audio'].includes(media.kind)) throw new Error(`media[${index}] has an invalid kind.`);
    if (materialKinds.get(materialId) !== media.kind) {
      throw new Error(`media[${index}] kind does not match its draft material.`);
    }
    const base64 = validateBase64(media.data);
    estimatedBytes += Math.floor((base64.length * 3) / 4);
    if (estimatedBytes > MAX_TOTAL_MEDIA_BYTES) {
      throw new Error(`Media payload exceeds the ${MAX_TOTAL_MEDIA_BYTES} byte limit.`);
    }
  });

  const referencedIds = new Set();
  body.draftInfo.tracks.forEach((track, trackIndex) => {
    if (!isObject(track) || !['video', 'audio'].includes(track.type)) {
      throw new Error(`tracks[${trackIndex}] has an invalid type.`);
    }
    if (!Array.isArray(track.segments)) throw new Error(`tracks[${trackIndex}].segments must be an array.`);
    track.segments.forEach((segment, segmentIndex) => {
      const materialId = String(segment?.material_id || '').trim();
      if (!materialId || !materialIds.has(materialId)) {
        throw new Error(`tracks[${trackIndex}].segments[${segmentIndex}] references a missing material.`);
      }
      if (materialKinds.get(materialId) !== track.type) {
        throw new Error(`tracks[${trackIndex}].segments[${segmentIndex}] material type does not match its track.`);
      }
      referencedIds.add(materialId);
      const target = segment.target_timerange;
      const source = segment.source_timerange;
      if (!isValidTimeRange(target)) {
        throw new Error(`tracks[${trackIndex}].segments[${segmentIndex}] has an invalid target timerange.`);
      }
      if (!isValidTimeRange(source)) {
        throw new Error(`tracks[${trackIndex}].segments[${segmentIndex}] has an invalid source timerange.`);
      }
      const materialDuration = materialDurations.get(materialId);
      if (
        Number.isFinite(materialDuration)
        && materialDuration > 0
        && Number(source.start) + Number(source.duration) > materialDuration + 1_000
      ) {
        throw new Error(`tracks[${trackIndex}].segments[${segmentIndex}] exceeds its source material duration.`);
      }
    });
  });

  for (const id of referencedIds) {
    if (!seenMediaIds.has(id)) throw new Error(`No uploaded file for material ${id}.`);
  }
  return { estimatedBytes };
};

const rewriteMaterialPaths = (draftInfo, absolutePathByMaterialId) => {
  (draftInfo.materials.videos || []).forEach((material) => {
    const id = getMaterialId(material);
    const absolutePath = absolutePathByMaterialId.get(id);
    if (!absolutePath) return;
    material.path = absolutePath;
    material.media_path = material.media_path || '';
  });
  (draftInfo.materials.audios || []).forEach((material) => {
    const id = getMaterialId(material);
    const absolutePath = absolutePathByMaterialId.get(id);
    if (!absolutePath) return;
    material.path = absolutePath;
  });
};

const writeJson = async (filePath, value) => {
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), 'utf8');
};

const writeDraft = async (body) => {
  validatePayload(body);
  const root = await ensureJianyingDraftRoot();
  const requestedName = sanitizeJianyingDraftName(body.draftName || body.draftInfo.name);
  const draftId = String(body.draftInfo.id || randomUUID()).trim() || randomUUID();
  const warnings = Array.isArray(body.draftInfoWarnings) ? body.draftInfoWarnings.map(String) : [];
  const { draftName, draftPath } = await reserveDraftDirectory(root.rootPath, requestedName);
  const draftInfo = cloneJson(body.draftInfo);
  const draftMetaInfo = isObject(body.draftMetaInfo)
    ? cloneJson(body.draftMetaInfo)
    : defaultMetaInfo(draftId, draftName);
  const absolutePathByMaterialId = new Map();

  try {
    const mediaPath = path.join(draftPath, 'media');
    await fs.mkdir(mediaPath);
    for (let index = 0; index < body.media.length; index += 1) {
      const media = body.media[index];
      const extension = inferExtension(media);
      const stem = sanitizeFileStem(media.fileName?.replace(/\.[^.]+$/, ''), `${media.kind}_${index + 1}`);
      const fileName = `${media.kind}_${String(index + 1).padStart(3, '0')}_${stem}.${extension}`;
      const outputPath = assertSafeChildPath(mediaPath, path.join(mediaPath, fileName));
      const buffer = decodeMediaData(media.data);
      await fs.writeFile(outputPath, buffer);
      absolutePathByMaterialId.set(String(media.materialId), outputPath);
    }

    draftInfo.id = draftId;
    draftInfo.name = draftName;
    draftInfo.create_time = Number(draftInfo.create_time) || Date.now();
    draftInfo.update_time = Date.now();
    draftInfo.platform = { ...(draftInfo.platform || {}), os: process.platform === 'darwin' ? 'mac' : 'windows' };
    draftInfo.last_modified_platform = {
      ...(draftInfo.last_modified_platform || {}),
      os: process.platform === 'darwin' ? 'mac' : 'windows',
    };
    rewriteMaterialPaths(draftInfo, absolutePathByMaterialId);

    draftMetaInfo.draft_id = draftId;
    draftMetaInfo.draft_name = draftName;
    draftMetaInfo.draft_fold_path = draftPath;
    draftMetaInfo.draft_root_path = root.rootPath;
    draftMetaInfo.tm_duration = Number(draftInfo.duration) || 0;
    if (Array.isArray(draftMetaInfo.draft_materials)) {
      const videoIds = (draftInfo.materials.videos || []).map(getMaterialId).filter(Boolean);
      const audioIds = (draftInfo.materials.audios || []).map(getMaterialId).filter(Boolean);
      if (draftMetaInfo.draft_materials[0]) draftMetaInfo.draft_materials[0].value = videoIds;
      if (draftMetaInfo.draft_materials[1]) draftMetaInfo.draft_materials[1].value = audioIds;
    }

    const settings = typeof body.draftSettings === 'string' && body.draftSettings.trim()
      ? body.draftSettings
      : defaultDraftSettings();
    const keyValue = isObject(body.keyValue) ? body.keyValue : {};

    await fs.writeFile(path.join(draftPath, 'draft_settings'), settings, 'utf8');
    await writeJson(path.join(draftPath, 'key_value.json'), keyValue);

    // Publish the discovery manifests only after all media is in place.
    // Renaming small files avoids moving an entire open draft directory on Windows.
    const infoPath = path.join(draftPath, 'draft_info.json');
    const metaPath = path.join(draftPath, 'draft_meta_info.json');
    await writeJson(`${infoPath}.tmp`, draftInfo);
    await writeJson(`${metaPath}.tmp`, draftMetaInfo);
    await fs.rename(`${infoPath}.tmp`, infoPath);
    await fs.rename(`${metaPath}.tmp`, metaPath);
  } catch (error) {
    await fs.rm(draftPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      .catch(cleanupError => console.warn('[Jianying Export] Could not remove incomplete draft:', cleanupError));
    throw error;
  }

  if (draftName !== requestedName) {
    warnings.push(`A draft named ${requestedName} already existed; created ${draftName} instead.`);
  }

  const clipCount = (draftInfo.tracks || []).reduce(
    (total, track) => total + (Array.isArray(track.segments) ? track.segments.length : 0),
    0,
  );
  return {
    success: true,
    draftName,
    draftPath,
    rootPath: root.rootPath,
    mediaCount: body.media.length,
    clipCount,
    warnings,
    files: REQUIRED_DRAFT_FILES,
  };
};

export function createJianyingRouter() {
  const router = express.Router();
  router.use(express.json({ limit: DEFAULT_BODY_LIMIT }));

  router.get('/capabilities', async (_req, res) => {
    try {
      res.json(await detectJianyingDraftRoot());
    } catch (error) {
      res.status(500).json({ available: false, reason: error?.message || 'Capability check failed.' });
    }
  });

  router.post('/export', async (req, res) => {
    try {
      res.json(await writeDraft(req.body));
    } catch (error) {
      const status = error?.code === 'JIANYING_ROOT_UNAVAILABLE' || error?.code === 'JIANYING_ROOT_NOT_WRITABLE'
        ? 503
        : 400;
      console.error('[Jianying Export] Error:', error);
      res.status(status).json({ error: error?.message || 'Jianying draft export failed.' });
    }
  });

  return router;
}

export function createJianyingApp() {
  const app = express();
  app.use('/api/jianying', createJianyingRouter());
  return app;
}
