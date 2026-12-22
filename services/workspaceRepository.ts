import { WorkspaceEpisode, AssetLibraryItem, SeriesProject, Series, Episode, AspectRatio, ContentBrief } from '../core/types';
import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import i18n from '../locales';
import { migrateProjectVideosToOPFS } from './videoStorageService';
import { acknowledgeTasks } from './productionTasks';
import { reconcileShotSceneIds } from './storyboardIdUtils';
import { sanitizePromptTemplateOverrides } from './promptTemplateService';
import { resolveChatModel } from './modelRegistry';
import { clearInFlightGenerationStates, hasInFlightGenerationStates } from './generationStateService';
import { resolveProjectAspectRatio, sanitizeAspectRatio } from './projectAspectRatioService';
import { createEmptyWorldview, normalizeWorldview } from './worldviewService';
import {
  DEFAULT_VIDEO_MODEL_ID,
  isLegacyVeoVideoModelId,
  normalizeVideoModelId,
} from './videoModelCapabilities';
import { getDefaultEpisodeTitle, getDefaultProjectTitle, getDefaultSeriesTitle } from './projectNaming';
import {
  assessDestructiveEpisodeChange,
  DestructiveChangeBlockedError,
  isDestructiveChangeApprovalValid,
  stripDestructiveChangeApproval,
} from './destructiveChangeGuard';
import { DB_NAME, DB_VERSION, repositoryDb, withDatabaseRetry } from './workspaceDatabase';
import { promoteEpisodeAssets } from './assetLibraryService';
import {
  copyBackupStores, readBackupStores, summarizeBackup,
  type BackupImportItem, type BackupStores, type BackupSummary,
} from './backupWorkspace';

const tc = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`common:${key}`, { defaultValue: key, ...(options || {}) });

const EXPORT_SCHEMA_VERSION = 3;

const createDefaultContentBrief = (source?: Partial<ContentBrief> | null): ContentBrief => ({
  ...(source || {}),
  version: source?.version || 1,
  updatedAt: source?.updatedAt || Date.now(),
});

export interface OpfsVideoBackupEntry {
  ref: string;
  fileName: string;
  path: string;
  mimeType?: string;
  size: number;
}

export interface OpfsVideoBackupManifest {
  schemaVersion: number;
  exportedAt: number;
  files: OpfsVideoBackupEntry[];
}

export interface IndexedDBExportPayload {
  schemaVersion: number;
  exportedAt: number;
  scope?: 'all' | 'project' | 'episode';
  dbName: string;
  dbVersion: number;
  opfsVideos?: OpfsVideoBackupManifest;
  stores: {
    projects: WorkspaceEpisode[];
    assetLibrary: AssetLibraryItem[];
    seriesProjects?: SeriesProject[];
    series?: Series[];
    episodes?: Episode[];
  };
}

export interface EpisodeSummary {
  id: string;
  projectId: string;
  seriesId: string;
  episodeNumber: number;
  title: string;
  lastModified: number;
}

const mergeByKey = <T>(
  existing: T[] | undefined,
  inferred: T[],
  getKey: (item: T) => string
): T[] => {
  const merged = new Map<string, T>();
  inferred.forEach(item => merged.set(getKey(item), item));
  (existing || []).forEach(item => merged.set(getKey(item), item));
  return Array.from(merged.values());
};

const normalizeRemovedVideoModelFields = (shot: WorkspaceEpisode['shots'][number]): WorkspaceEpisode['shots'][number] => {
  const nextShot = { ...shot } as any;
  const rawVideoModel = String(nextShot.videoModel || '').trim().toLowerCase();

  if (rawVideoModel === 'gemini-omni-flash') {
    nextShot.videoModel = DEFAULT_VIDEO_MODEL_ID;
  } else if (isLegacyVeoVideoModelId(nextShot.videoModel)) {
    nextShot.videoModel = normalizeVideoModelId(nextShot.videoModel);
  }

  delete nextShot.videoReferenceMode;
  return nextShot;
};

const needsRemovedVideoModelCleanup = (episode: Episode): boolean => episode.shots.some((shot) => {
  const rawShot = shot as any;
  return (
    String(rawShot.videoModel || '').trim().toLowerCase() === 'gemini-omni-flash' ||
    Object.prototype.hasOwnProperty.call(rawShot, 'videoReferenceMode')
  );
});

const normalizeEpisode = (ep: Episode): Episode => {
  const shotGenerationModel = resolveChatModel(
    ep.shotGenerationModel || ep.scriptData?.shotGenerationModel || DEFAULT_CHAT_MODEL_ID
  ).id;
  const scriptGenerationMode = ep.scriptGenerationMode || ep.scriptData?.sourceMode || 'novel-to-storyboard';
  // The episode-level Brief is the formal production source of truth. When
  // older data contains both copies, prefer it and mirror it into ScriptData
  // instead of allowing stale agent/script memory to win silently.
  const formalContentBrief = ep.contentBrief || ep.scriptData?.contentBrief;
  const normalizedContentBrief = createDefaultContentBrief(formalContentBrief);
  const scriptData = ep.scriptData
    ? {
        ...ep.scriptData,
        ...(ep.scriptData.shotGenerationModel !== undefined
          ? { shotGenerationModel: resolveChatModel(ep.scriptData.shotGenerationModel || DEFAULT_CHAT_MODEL_ID).id }
          : {}),
        contentBrief: normalizedContentBrief,
        sourceMode: ep.scriptData.sourceMode || scriptGenerationMode,
        props: ep.scriptData.props || [],
        storyboardDrafts: Array.isArray(ep.scriptData.storyboardDrafts) ? ep.scriptData.storyboardDrafts : [],
        continuityPlan: Array.isArray(ep.scriptData.continuityPlan) ? ep.scriptData.continuityPlan : undefined,
      }
    : null;

  const inferredCharacterRefs = (scriptData?.characters || [])
    .filter(c => !!c.libraryId)
    .map(c => ({
      characterId: c.libraryId!,
      syncedVersion: c.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  const inferredSceneRefs = (scriptData?.scenes || [])
    .filter(s => !!s.libraryId)
    .map(s => ({
      sceneId: s.libraryId!,
      syncedVersion: s.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  const inferredPropRefs = (scriptData?.props || [])
    .filter(p => !!p.libraryId)
    .map(p => ({
      propId: p.libraryId!,
      syncedVersion: p.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  return {
    ...ep,
    shotGenerationModel,
    contentBrief: normalizedContentBrief,
    scriptGenerationMode,
    scriptData,
    shots: reconcileShotSceneIds(ep.shots || [], scriptData?.scenes || []).map(normalizeRemovedVideoModelFields),
    renderLogs: ep.renderLogs || [],
    characterRefs: mergeByKey(ep.characterRefs, inferredCharacterRefs, r => r.characterId),
    sceneRefs: mergeByKey(ep.sceneRefs, inferredSceneRefs, r => r.sceneId),
    propRefs: mergeByKey(ep.propRefs, inferredPropRefs, r => r.propId),
    promptTemplateOverrides: sanitizePromptTemplateOverrides(ep.promptTemplateOverrides),
    scriptGenerationCheckpoint: ep.scriptGenerationCheckpoint || null,
    aiEditTimeline: ep.aiEditTimeline || null,
    cutosTimeline: ep.cutosTimeline || null,
  };
};

const normalizeSeriesProject = (sp: SeriesProject): SeriesProject => ({
  ...sp,
  characterLibrary: sp.characterLibrary || [],
  sceneLibrary: sp.sceneLibrary || [],
  propLibrary: sp.propLibrary || [],
  contentBrief: createDefaultContentBrief(sp.contentBrief),
  targetDuration: sp.targetDuration || '60s',
  aspectRatio: sanitizeAspectRatio(sp.aspectRatio),
  worldview: normalizeWorldview(sp.worldview),
});

const normalizeAndPersistEpisodeVideos = async (ep: Episode): Promise<Episode> => {
  const normalized = normalizeEpisode(ep);
  try {
    const { project } = await migrateProjectVideosToOPFS(normalized);
    return project as Episode;
  } catch (error) {
    console.warn('Normalize episode video storage failed, use original episode data.', error);
    return normalized;
  }
};

const toEpisodeSummary = (episode: Episode): EpisodeSummary => ({
  id: episode.id,
  projectId: episode.projectId,
  seriesId: episode.seriesId,
  episodeNumber: episode.episodeNumber,
  title: episode.title,
  lastModified: episode.lastModified,
});

const getStoredEpisodeById = (id: string): Promise<Episode | undefined> =>
  withDatabaseRetry(() => repositoryDb.episodes.get(id));

const assertEpisodeSaveAllowed = (previousEpisode: Episode | undefined, nextEpisode: Episode): void => {
  if (!previousEpisode) return;

  const assessment = assessDestructiveEpisodeChange(normalizeEpisode(previousEpisode), nextEpisode);
  if (assessment.requiresConfirmation && !isDestructiveChangeApprovalValid(assessment, nextEpisode.destructiveChangeApproval)) {
    throw new DestructiveChangeBlockedError(assessment, previousEpisode);
  }
};

export class EpisodeSaveConflictError extends Error {
  constructor() {
    super(i18n.t('studio:status.saveConflict'));
    this.name = 'EpisodeSaveConflictError';
  }
}

const assertEpisodeRevision = (stored: Episode | undefined, expected?: Episode): void => {
  if (expected && (
    !stored || stored.id !== expected.id || stored.storageRevision !== expected.storageRevision ||
    stored.rawScript !== expected.rawScript
  )) {
    throw new EpisodeSaveConflictError();
  }
};

const newEpisodeRevision = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const withNewEpisodeRevision = (episode: Episode): Episode => ({
  ...episode,
  storageRevision: newEpisodeRevision(),
  lastModified: Date.now(),
});

const episodePersistenceQueues = new Map<string, Promise<void>>();

const enqueueEpisodePersistence = async <T>(
  episodeId: string | string[],
  operation: () => Promise<T>,
): Promise<T> => {
  // Reserve every source queue together so a batch cannot overtake an in-flight episode save.
  const ids = Array.isArray(episodeId) ? episodeId : [episodeId];
  const previous = ids.map(id => episodePersistenceQueues.get(id));
  const queued = Promise.all(previous).then(operation);
  const tail = queued.then(
    () => undefined,
    () => undefined,
  );
  for (const id of ids) episodePersistenceQueues.set(id, tail);

  try {
    return await queued;
  } finally {
    for (const id of ids) {
      if (episodePersistenceQueues.get(id) === tail) episodePersistenceQueues.delete(id);
    }
  }
};

// =============================================
// SeriesProject CRUD
// =============================================

export const saveSeriesProject = async (sp: SeriesProject): Promise<void> => {
  await withDatabaseRetry(async () => {
    await repositoryDb.seriesProjects.put(normalizeSeriesProject({ ...sp, lastModified: Date.now() }));
  });
};

export const loadSeriesProject = async (id: string): Promise<SeriesProject> => {
  const item = await withDatabaseRetry(() => repositoryDb.seriesProjects.get(id));
  if (item) return normalizeSeriesProject(item);
  throw new Error('SeriesProject not found');
};

export const appendToProjectLibrary = (
  projectId: string,
  append: (latest: SeriesProject) => Partial<SeriesProject>,
): Promise<SeriesProject> => withDatabaseRetry(() =>
  repositoryDb.transaction('rw', repositoryDb.seriesProjects, async () => {
    const stored = await repositoryDb.seriesProjects.get(projectId);
    if (!stored) throw new Error('SeriesProject not found');
    const latest = normalizeSeriesProject(stored);
    const next = { ...latest, ...append(latest), id: projectId, lastModified: Date.now() };
    await repositoryDb.seriesProjects.put(next);
    return next;
  })
);

export interface EpisodeAssetSource { episodeId: string; assetId: string }

/** Read the latest sources and commit the shared entries and their episode links together. */
export async function shareEpisodeAssets(
  projectId: string, type: AssetLibraryItem['type'], sources: EpisodeAssetSource[],
): Promise<{ project: SeriesProject; episodes: Episode[] }> {
  const grouped = new Map<string, Set<string>>();
  for (const { episodeId, assetId } of sources) {
    const ids = grouped.get(episodeId) || new Set<string>();
    ids.add(assetId);
    grouped.set(episodeId, ids);
  }
  const persist = () => repositoryDb.transaction('rw', repositoryDb.seriesProjects, repositoryDb.episodes, async () => {
    const stored = await repositoryDb.seriesProjects.get(projectId);
    if (!stored || !grouped.size) throw new Error(i18n.t('characterLibrary:existing.changed'));
    let project = normalizeSeriesProject({ ...stored, lastModified: Date.now() });
    const episodes: Episode[] = [];
    for (const [episodeId, ids] of grouped) {
      const current = await repositoryDb.episodes.get(episodeId);
      if (!current) throw new Error(i18n.t('characterLibrary:existing.changed'));
      const next = promoteEpisodeAssets(project, current, type, ids);
      assertEpisodeSaveAllowed(current, next.episode);
      project = next.project;
      episodes.push(withNewEpisodeRevision(next.episode));
    }
    await repositoryDb.seriesProjects.put(project);
    await repositoryDb.episodes.bulkPut(episodes);
    return { project, episodes };
  });
  return enqueueEpisodePersistence([...grouped.keys()], () => withDatabaseRetry(persist));
}

export const getAllSeriesProjects = async (): Promise<SeriesProject[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.seriesProjects.toArray());
  return items.map(normalizeSeriesProject).sort((a, b) => b.lastModified - a.lastModified);
};

export const deleteSeriesProject = async (id: string): Promise<void> => {
  const seriesList = await getSeriesByProject(id);
  const episodes = await getEpisodesByProject(id);

  await withDatabaseRetry(async () => {
    await repositoryDb.transaction('rw', repositoryDb.seriesProjects, repositoryDb.series, repositoryDb.episodes, async () => {
      await repositoryDb.seriesProjects.delete(id);
      if (seriesList.length > 0) {
        await repositoryDb.series.bulkDelete(seriesList.map(item => item.id));
      }
      if (episodes.length > 0) {
        await repositoryDb.episodes.bulkDelete(episodes.map(item => item.id));
      }
    });
  });
};

export const createNewSeriesProject = (title?: string): SeriesProject => {
  const finalTitle = title?.trim() || getDefaultProjectTitle();

  return {
    id: 'sproj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    title: finalTitle,
    createdAt: Date.now(),
    lastModified: Date.now(),
    visualStyle: '3d-animation',
    targetDuration: '60s',
    language: '中文',
    aspectRatio: resolveProjectAspectRatio(null),
    worldview: createEmptyWorldview(),
    contentBrief: createDefaultContentBrief(),
    characterLibrary: [],
    sceneLibrary: [],
    propLibrary: [],
  };
};

// =============================================
// Series CRUD
// =============================================

export const saveSeries = async (s: Series): Promise<void> => {
  await withDatabaseRetry(async () => {
    await repositoryDb.series.put({ ...s, lastModified: Date.now() });
  });
};

export const getSeriesByProject = async (projectId: string): Promise<Series[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.series.where('projectId').equals(projectId).toArray());
  items.sort((a, b) => a.sortOrder - b.sortOrder);
  return items;
};

export const deleteSeries = async (id: string): Promise<void> => {
  const eps = await getEpisodesBySeries(id);

  await withDatabaseRetry(async () => {
    await repositoryDb.transaction('rw', repositoryDb.series, repositoryDb.episodes, async () => {
      await repositoryDb.series.delete(id);
      if (eps.length > 0) {
        await repositoryDb.episodes.bulkDelete(eps.map(item => item.id));
      }
    });
  });
};

export const createNewSeries = (projectId: string, title: string, sortOrder: number): Series => {
  return {
    id: 'series_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    projectId,
    title,
    sortOrder,
    createdAt: Date.now(),
    lastModified: Date.now(),
  };
};

// =============================================
// Episode CRUD
// =============================================

export const saveEpisode = (ep: Episode, expected?: Episode): Promise<Episode> =>
  enqueueEpisodePersistence(ep.id, async () => {
    const candidate = normalizeEpisode(ep);
    const initial = await getStoredEpisodeById(ep.id);
    assertEpisodeRevision(initial, expected);
    assertEpisodeSaveAllowed(initial, candidate);
    const prepared = await normalizeAndPersistEpisodeVideos(stripDestructiveChangeApproval(candidate) as Episode);
    return withDatabaseRetry(() => repositoryDb.transaction('rw', repositoryDb.episodes, async () => {
      const current = await repositoryDb.episodes.get(ep.id);
      // Check again inside the write transaction after preparing media outside it.
      assertEpisodeRevision(current, expected ?? initial);
      if (!initial && current) throw new EpisodeSaveConflictError();
      assertEpisodeSaveAllowed(current, candidate);
      const saved = withNewEpisodeRevision(prepared);
      await repositoryDb.episodes.put(saved);
      return saved;
    }));
  });

/** Apply a library sync to the latest episode inside the write transaction. */
export const syncEpisodeAssets = (
  episodeId: string,
  sync: (episode: Episode) => Episode,
): Promise<Episode | undefined> =>
  enqueueEpisodePersistence(episodeId, () => withDatabaseRetry(() =>
    repositoryDb.transaction('rw', repositoryDb.episodes, async () => {
      const current = await repositoryDb.episodes.get(episodeId);
      if (!current) return;
      const next = sync(current);
      if (next === current) return current;
      assertEpisodeSaveAllowed(current, next);
      const saved = withNewEpisodeRevision(next);
      await repositoryDb.episodes.put(saved);
      return saved;
    })
  ));

/**
 * Persist a navigation-only change without normalizing or serializing the
 * entire episode. Episodes can contain large data URLs and OPFS metadata, so
 * rewriting the full record just to remember the current stage can block the
 * main thread during ordinary navigation.
 */
export const saveEpisodeStage = async (
  episodeId: string,
  stage: Episode['stage'],
  lastModified = Date.now(),
): Promise<void> => {
  await enqueueEpisodePersistence(episodeId, () => withDatabaseRetry(async () => {
    await repositoryDb.episodes.update(episodeId, { stage, lastModified });
  }));
};

/** Persist an episode-level display setting without rewriting its media payload. */
export const saveEpisodeAspectRatio = async (
  episodeId: string,
  aspectRatio: Episode['aspectRatio'],
  lastModified = Date.now(),
): Promise<void> => {
  await enqueueEpisodePersistence(episodeId, () => withDatabaseRetry(async () => {
    await repositoryDb.episodes.update(episodeId, { aspectRatio, lastModified });
  }));
};

const normalizeStoredEpisode = async (episode: Episode): Promise<Episode> => {
  const normalized = normalizeEpisode(episode);
  const modelChanged =
    episode.shotGenerationModel !== normalized.shotGenerationModel ||
    episode.scriptData?.shotGenerationModel !== normalized.scriptData?.shotGenerationModel;
  if (modelChanged) {
    await enqueueEpisodePersistence(episode.id, () => withDatabaseRetry(() =>
      repositoryDb.transaction('rw', repositoryDb.episodes, async () => {
        const current = await repositoryDb.episodes.get(episode.id);
        if (!current) return;
        const currentNormalized = normalizeEpisode(current);
        await repositoryDb.episodes.update(current.id, {
          shotGenerationModel: currentNormalized.shotGenerationModel,
          ...(current.scriptData && currentNormalized.scriptData
            ? { 'scriptData.shotGenerationModel': currentNormalized.scriptData.shotGenerationModel }
            : {}),
        });
      })
    ));
  }
  return normalized;
};

export interface ProjectEpisodeWriteGuard {
  expectedSettings?: Partial<SeriesProject>;
  signal?: AbortSignal;
}

export const saveSeriesProjectAndEpisode = async (
  projectId: string,
  projectUpdates: Partial<SeriesProject>,
  episode: Episode,
  expected: Episode,
  guard?: ProjectEpisodeWriteGuard,
): Promise<{ project: SeriesProject; episode: Episode }> =>
  enqueueEpisodePersistence(episode.id, async () => {
    guard?.signal?.throwIfAborted();
    const lastModified = Date.now();
    const episodeToPersist = {
      ...normalizeEpisode({ ...episode, lastModified }),
      lastModified,
    };

    const persistedEpisode = await withDatabaseRetry(async () =>
      repositoryDb.transaction(
        'rw',
        repositoryDb.seriesProjects,
        repositoryDb.episodes,
        async () => {
          const storedProject = await repositoryDb.seriesProjects.get(projectId);
          if (!storedProject) throw new Error('SeriesProject not found');
          // Other episodes can update project defaults without changing this
          // episode's revision. Compare only the settings being restored/written.
          if (guard?.expectedSettings) {
            const current = normalizeSeriesProject(storedProject);
            for (const key of Object.keys(guard.expectedSettings) as (keyof SeriesProject)[]) {
              if (JSON.stringify(current[key]) !== JSON.stringify(guard.expectedSettings[key])) {
                throw new EpisodeSaveConflictError();
              }
            }
          }
          const projectToPersist = normalizeSeriesProject({
            ...storedProject,
            ...projectUpdates,
            id: storedProject.id,
            lastModified,
          });
          const previousEpisode = await repositoryDb.episodes.get(episodeToPersist.id);
          guard?.signal?.throwIfAborted();
          assertEpisodeRevision(previousEpisode, expected);
          assertEpisodeSaveAllowed(previousEpisode, episodeToPersist);
          const cleanedEpisode = withNewEpisodeRevision(stripDestructiveChangeApproval(episodeToPersist) as Episode);
          await repositoryDb.seriesProjects.put(projectToPersist);
          await repositoryDb.episodes.put(cleanedEpisode);
          return { project: projectToPersist, episode: cleanedEpisode };
        },
      ),
    );

    return persistedEpisode;
  });

export const loadEpisode = async (id: string): Promise<Episode> => {
  const storedEpisode = await getStoredEpisodeById(id);
  if (!storedEpisode) throw new Error('Episode not found');

  const needsModelCleanup = needsRemovedVideoModelCleanup(storedEpisode);
  const normalized = await normalizeStoredEpisode(storedEpisode);
  // A tab can close between the IndexedDB commit and the local task receipt.
  // A broken task store must not prevent opening the user's episode.
  const acknowledgeStored = (saved: Episode, beforeMigration?: Episode) => {
    try {
      acknowledgeTasks(saved, beforeMigration);
    } catch (error) {
      console.warn('Could not reconcile stored production tasks.', error);
    }
  };
  acknowledgeStored(normalized);
  const finalizeEpisode = async (episode: Episode, needsSave: boolean): Promise<Episode> => {
    const hasInFlight = hasInFlightGenerationStates(episode, { includeScriptCheckpoint: false });
    const finalized = hasInFlight
      ? clearInFlightGenerationStates(episode, { preserveScriptCheckpoint: true })
      : episode;

    if (needsSave || hasInFlight) {
      try {
        const saved = await saveEpisode(finalized, storedEpisode);
        acknowledgeStored(saved, normalized);
        return saved;
      } catch (error) {
        if (error instanceof EpisodeSaveConflictError) {
          const latest = await getStoredEpisodeById(id);
          if (!latest) throw new Error('Episode not found');
          return normalizeEpisode(latest);
        }
        console.warn('Persist normalized episode state failed.', error);
      }
    }

    return finalized;
  };

  try {
    const { project: migrated, changed } = await migrateProjectVideosToOPFS(normalized, {
      retryFailedDownloads: true,
    });
    return await finalizeEpisode(migrated as Episode, changed || needsModelCleanup);
  } catch (error) {
    console.warn('Episode OPFS migration failed, fallback to original episode data.', error);
    return finalizeEpisode(normalized, needsModelCleanup);
  }
};

export const getEpisodesByProject = async (projectId: string): Promise<Episode[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.episodes.where('projectId').equals(projectId).toArray());
  const normalized = await Promise.all(items.map(normalizeStoredEpisode));
  return normalized.sort((a, b) => a.episodeNumber - b.episodeNumber);
};

export const getEpisodeSummariesByProject = async (projectId: string): Promise<EpisodeSummary[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.episodes.where('projectId').equals(projectId).toArray());
  return items.map(toEpisodeSummary).sort((a, b) => a.episodeNumber - b.episodeNumber || b.lastModified - a.lastModified);
};

export const getEpisodeSummariesBySeries = async (seriesId: string): Promise<EpisodeSummary[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.episodes.where('seriesId').equals(seriesId).toArray());
  return items.map(toEpisodeSummary).sort((a, b) => a.episodeNumber - b.episodeNumber || b.lastModified - a.lastModified);
};

export const getEpisodesBySeries = async (seriesId: string): Promise<Episode[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.episodes.where('seriesId').equals(seriesId).toArray());
  const normalized = await Promise.all(items.map(normalizeStoredEpisode));
  return normalized.sort((a, b) => a.episodeNumber - b.episodeNumber);
};

export const deleteEpisode = async (id: string): Promise<void> => {
  await withDatabaseRetry(async () => {
    await repositoryDb.episodes.delete(id);
  });
};

export const createNewEpisode = (
  projectId: string,
  seriesId: string,
  episodeNumber: number,
  title?: string,
  defaults?: { aspectRatio?: AspectRatio; targetDuration?: string; visualStyle?: string; contentBrief?: ContentBrief }
): Episode => {
  const inheritedTargetDuration = String(
    defaults?.contentBrief?.targetDuration || defaults?.targetDuration || '60s'
  ).trim() || '60s';
  const inheritedAspectRatio = sanitizeAspectRatio(
    defaults?.contentBrief?.aspectRatio || defaults?.aspectRatio
  );
  const inheritedVisualStyle = String(
    defaults?.contentBrief?.styleReference || defaults?.visualStyle || '3d-animation'
  ).trim() || '3d-animation';
  const inheritedBrief: ContentBrief = {
    ...(defaults?.contentBrief || {}),
    targetDuration: inheritedTargetDuration,
    aspectRatio: inheritedAspectRatio,
    styleReference: inheritedVisualStyle,
    approvalStatus: 'pending',
    approvedAt: undefined,
    approvedBy: undefined,
    approvedSourceFingerprint: undefined,
    approvedBriefFingerprint: undefined,
    version: defaults?.contentBrief?.version || 1,
    updatedAt: Date.now(),
  };
  return {
    id: 'ep_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    projectId,
    seriesId,
    episodeNumber,
    title: title || getDefaultEpisodeTitle(episodeNumber),
    createdAt: Date.now(),
    lastModified: Date.now(),
    stage: 'script',
    rawScript: '',
    scriptGenerationMode: 'novel-to-storyboard',
    targetDuration: inheritedTargetDuration,
    language: '中文',
    visualStyle: inheritedVisualStyle,
    aspectRatio: inheritedAspectRatio,
    contentBrief: createDefaultContentBrief(inheritedBrief),
    shotGenerationModel: DEFAULT_CHAT_MODEL_ID,
    scriptData: null,
    shots: [],
    isParsingScript: false,
    renderLogs: [],
    characterRefs: [],
    sceneRefs: [],
    propRefs: [],
    promptTemplateOverrides: undefined,
    scriptGenerationCheckpoint: null,
    aiEditTimeline: null,
    cutosTimeline: null,
  };
};


// =============================================
// Asset Library Operations (unchanged)
// =============================================

export const saveAssetToLibrary = async (item: AssetLibraryItem): Promise<void> => {
  await withDatabaseRetry(async () => {
    await repositoryDb.assetLibrary.put(item);
  });
};

export const getAllAssetLibraryItems = async (): Promise<AssetLibraryItem[]> => {
  const items = await withDatabaseRetry(() => repositoryDb.assetLibrary.toArray());
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
};

export const deleteAssetFromLibrary = async (id: string): Promise<void> => {
  await withDatabaseRetry(async () => {
    await repositoryDb.assetLibrary.delete(id);
  });
};

// =============================================
// Export / Import
// =============================================

export const exportIndexedDBData = async (): Promise<IndexedDBExportPayload> => {
  return withDatabaseRetry(() => repositoryDb.transaction(
    'r',
    repositoryDb.assetLibrary,
    repositoryDb.seriesProjects,
    repositoryDb.series,
    repositoryDb.episodes,
    async () => {
      const [assetLibrary, seriesProjects, series, episodes] = await Promise.all([
        repositoryDb.assetLibrary.toArray(),
        repositoryDb.seriesProjects.toArray(),
        repositoryDb.series.toArray(),
        repositoryDb.episodes.toArray(),
      ]);

      return {
        schemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt: Date.now(),
        scope: 'all' as const,
        dbName: DB_NAME,
        dbVersion: DB_VERSION,
        stores: {
          projects: [],
          assetLibrary,
          seriesProjects: seriesProjects.map(normalizeSeriesProject),
          series,
          episodes: episodes.map(normalizeEpisode),
        },
      };
    }
  ));
};

export const exportProjectData = async (project: WorkspaceEpisode): Promise<IndexedDBExportPayload> => {
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: Date.now(),
    scope: 'episode',
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    stores: {
      projects: [project],
      assetLibrary: [],
    },
  };
};

export const exportSeriesProjectData = async (projectId: string): Promise<IndexedDBExportPayload> => {
  return withDatabaseRetry(() => repositoryDb.transaction(
    'r',
    repositoryDb.seriesProjects,
    repositoryDb.series,
    repositoryDb.episodes,
    async () => {
      const [seriesProject, series, episodes] = await Promise.all([
        repositoryDb.seriesProjects.get(projectId),
        repositoryDb.series.where('projectId').equals(projectId).toArray(),
        repositoryDb.episodes.where('projectId').equals(projectId).toArray(),
      ]);

      if (!seriesProject) {
        throw new Error('Project not found');
      }

      return {
        schemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt: Date.now(),
        scope: 'project' as const,
        dbName: DB_NAME,
        dbVersion: DB_VERSION,
        stores: {
          projects: [],
          assetLibrary: [],
          seriesProjects: [normalizeSeriesProject(seriesProject)],
          series,
          episodes: episodes.map(normalizeEpisode),
        },
      };
    }
  ));
};

const backupTables = [repositoryDb.seriesProjects, repositoryDb.series, repositoryDb.episodes, repositoryDb.assetLibrary];

const listBackupChanges = async (stores: BackupStores): Promise<BackupImportItem[]> => {
  const inspect = async (store: keyof BackupStores): Promise<BackupImportItem[]> => {
    const incoming = stores[store];
    if (!incoming.length) return [];
    const saved = await repositoryDb[store].bulkGet(incoming.map(row => row.id));
    return incoming.map((row, index) => {
      const current = saved[index];
      return {
        store,
        id: row.id,
        title: 'name' in row ? row.name : row.title,
        existing: current ? {
          title: 'name' in current ? current.name : current.title,
          modified: 'updatedAt' in current ? current.updatedAt : current.lastModified,
        } : undefined,
      };
    });
  };
  return (await Promise.all([inspect('seriesProjects'), inspect('series'), inspect('episodes'), inspect('assetLibrary')])).flat();
};

export const previewIndexedDBImport = async (payload: unknown) => {
  const stores = readBackupStores(payload);
  const items = await withDatabaseRetry(() => repositoryDb.transaction('r', backupTables, () => listBackupChanges(stores)));
  return { summary: summarizeBackup(stores), items };
};

export const importIndexedDBData = async (
  payload: unknown,
  options?: { mode?: 'merge' | 'replace' | 'copy'; reviewedItems?: BackupImportItem[] }
): Promise<BackupSummary> => {
  const mode = options?.mode || 'merge';
  const incoming = readBackupStores(payload);
  const stores = mode === 'copy' ? copyBackupStores(incoming) : incoming;
  const projects = stores.seriesProjects.map(normalizeSeriesProject);
  const episodes = await Promise.all(stores.episodes.map(normalizeAndPersistEpisodeVideos));

  return withDatabaseRetry(() => repositoryDb.transaction('rw', backupTables, async () => {
    if (mode === 'merge' && options?.reviewedItems) {
      // A different tab may have edited a project or created a conflicting ID during the preview.
      const conflicts = (items: BackupImportItem[]) => JSON.stringify(items.filter(item => item.existing));
      if (conflicts(await listBackupChanges(stores)) !== conflicts(options.reviewedItems)) {
        throw new Error(i18n.t('projectOverview:backup.changed'));
      }
    }
    if (mode === 'replace') {
      for (const table of backupTables) await table.clear();
    }
    const write = mode === 'copy' ? 'bulkAdd' : 'bulkPut';
    if (projects.length) await repositoryDb.seriesProjects[write](projects);
    if (stores.series.length) await repositoryDb.series[write](stores.series);
    if (episodes.length) await repositoryDb.episodes[write](episodes.map(episode => ({
      ...episode,
      // A restored backup must invalidate the revision held by open editors.
      storageRevision: newEpisodeRevision(),
    })));
    if (stores.assetLibrary.length) await repositoryDb.assetLibrary[write](stores.assetLibrary);
    return summarizeBackup(stores);
  }));
};

// =============================================
// Utilities
// =============================================

export const convertImageToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error(tc('只支持图片文件'))); return; }
    if (file.size > 10 * 1024 * 1024) { reject(new Error(tc('图片大小不能超过 10MB'))); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(tc('图片读取失败')));
    reader.readAsDataURL(file);
  });
};
