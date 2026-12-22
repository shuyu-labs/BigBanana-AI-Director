import { SeriesProject, Series, Episode, Character, AspectRatio } from '../core/types';
import { DEFAULT_CHAT_MODEL_ID } from '../types/model';
import { getDefaultEpisodeTitle, isDefaultEpisodeTitle } from './projectNaming';
import { resolveChatModel } from './modelRegistry';
import { resolveProjectAspectRatio } from './projectAspectRatioService';
import {
  DEFAULT_VIDEO_MODEL_ID,
  isLegacyVeoVideoModelId,
  normalizeVideoModelId,
} from './videoModelCapabilities';

const generateId = (prefix: string): string => {
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
};

interface LegacyWorkspaceEpisode {
  id: string;
  title: string;
  createdAt: number;
  lastModified: number;
  stage: string;
  rawScript: string;
  scriptGenerationMode?: Episode['scriptGenerationMode'];
  targetDuration: string;
  language: string;
  visualStyle: string;
  shotGenerationModel: string;
  scriptData: {
    title: string;
    genre: string;
    logline: string;
    targetDuration?: string;
    language?: string;
    visualStyle?: string;
    shotGenerationModel?: string;
    sourceMode?: Episode['scriptGenerationMode'];
    artDirection?: any;
    characters: Character[];
    scenes: any[];
    props: any[];
    storyParagraphs: any[];
  } | null;
  shots: any[];
  isParsingScript: boolean;
  renderLogs: any[];
  aspectRatio?: AspectRatio;
}

const groupEpisodesByProjectId = (episodes: Episode[]): Map<string, Episode[]> => {
  const episodesByProjectId = new Map<string, Episode[]>();

  episodes.forEach((episode) => {
    const projectEpisodes = episodesByProjectId.get(episode.projectId);
    if (projectEpisodes) {
      projectEpisodes.push(episode);
      return;
    }

    episodesByProjectId.set(episode.projectId, [episode]);
  });

  return episodesByProjectId;
};

const findMigratedLegacyProjectId = (
  legacy: LegacyWorkspaceEpisode,
  seriesProjects: SeriesProject[],
  episodesByProjectId: Map<string, Episode[]>
): string | null => {
  const legacyTitle = (legacy.title || '').trim();
  const legacyTargetDuration = legacy.targetDuration || legacy.scriptData?.targetDuration || '60s';
  const candidateProjects = seriesProjects.filter((project) => (
    project.createdAt === legacy.createdAt &&
    (project.title || '').trim() === legacyTitle
  ));

  for (const project of candidateProjects) {
    const projectEpisodes = episodesByProjectId.get(project.id) || [];
    const exactEpisode = projectEpisodes.find((episode) => (
      episode.createdAt === legacy.createdAt &&
      episode.rawScript === legacy.rawScript &&
      episode.targetDuration === legacyTargetDuration
    ));

    if (exactEpisode) {
      return project.id;
    }

    const fallbackEpisode = projectEpisodes.find((episode) => (
      episode.createdAt === legacy.createdAt &&
      episode.episodeNumber === 1
    ));

    if (fallbackEpisode) {
      return project.id;
    }
  }

  return null;
};

const buildMigratedLegacyProjectData = (legacy: LegacyWorkspaceEpisode): {
  seriesProject: SeriesProject;
  series: Series;
  episode: Episode;
} => {
  const now = Date.now();
  const projectId = generateId('sproj');
  const seriesId = generateId('series');
  const episodeId = generateId('ep');
  const scriptData = legacy.scriptData
    ? {
        ...legacy.scriptData,
        props: legacy.scriptData.props || [],
      }
    : null;
  const scriptGenerationMode = legacy.scriptGenerationMode || scriptData?.sourceMode || 'novel-to-storyboard';
  const shotGenerationModel = resolveChatModel(
    legacy.shotGenerationModel || scriptData?.shotGenerationModel || DEFAULT_CHAT_MODEL_ID
  ).id;
  const targetDuration = legacy.targetDuration || scriptData?.targetDuration || '60s';
  const language = legacy.language || scriptData?.language || '中文';
  const visualStyle = legacy.visualStyle || scriptData?.visualStyle || '3d-animation';
  const shots = (legacy.shots || []).map((shot: any) => {
    const normalizedShot = { ...shot };
    const rawVideoModel = String(normalizedShot.videoModel || '').trim().toLowerCase();

    if (rawVideoModel === 'gemini-omni-flash') {
      normalizedShot.videoModel = DEFAULT_VIDEO_MODEL_ID;
    } else if (isLegacyVeoVideoModelId(normalizedShot.videoModel)) {
      normalizedShot.videoModel = normalizeVideoModelId(normalizedShot.videoModel);
    }

    delete normalizedShot.videoReferenceMode;
    return normalizedShot;
  });
  const renderLogs = legacy.renderLogs || [];
  const characters = scriptData?.characters || [];
  const scenes = scriptData?.scenes || [];
  const props = scriptData?.props || [];

  const libraryChars: Character[] = characters.map(c => ({ ...c, version: 1 }));
  const episodeChars: Character[] = characters.map(c => ({ ...c, libraryId: c.id, libraryVersion: 1 }));
  const libraryScenes = scenes.map(s => ({ ...s, version: 1 }));
  const episodeScenes = scenes.map(s => ({ ...s, libraryId: s.id, libraryVersion: 1 }));
  const libraryProps = props.map(p => ({ ...p, version: 1 }));
  const episodeProps = props.map(p => ({ ...p, libraryId: p.id, libraryVersion: 1 }));
  const characterRefs = characters.map(c => ({
    characterId: c.id,
    syncedVersion: 1,
    syncStatus: 'synced' as const,
  }));
  const sceneRefs = scenes.map(s => ({
    sceneId: s.id,
    syncedVersion: 1,
    syncStatus: 'synced' as const,
  }));
  const propRefs = props.map(p => ({
    propId: p.id,
    syncedVersion: 1,
    syncStatus: 'synced' as const,
  }));

  const seriesProject: SeriesProject = {
    id: projectId,
    title: legacy.title,
    createdAt: legacy.createdAt,
    lastModified: legacy.lastModified,
    visualStyle,
    language,
    targetDuration,
    aspectRatio: legacy.aspectRatio || resolveProjectAspectRatio(null),
    artDirection: scriptData?.artDirection,
    characterLibrary: libraryChars,
    sceneLibrary: libraryScenes,
    propLibrary: libraryProps,
  };

  const series: Series = {
    id: seriesId,
    projectId,
    title: '第一季',
    sortOrder: 0,
    createdAt: now,
    lastModified: now,
  };

  const episode: Episode = {
    id: episodeId,
    projectId,
    seriesId,
    episodeNumber: 1,
    title: getDefaultEpisodeTitle(1),
    createdAt: legacy.createdAt,
    lastModified: legacy.lastModified,
    stage: (legacy.stage as Episode['stage']) || 'script',
    rawScript: legacy.rawScript,
    scriptGenerationMode,
    targetDuration,
    language,
    visualStyle,
    aspectRatio: legacy.aspectRatio || seriesProject.aspectRatio,
    shotGenerationModel,
    scriptData: scriptData
      ? {
          ...scriptData,
          ...(scriptData.shotGenerationModel !== undefined
            ? { shotGenerationModel: resolveChatModel(scriptData.shotGenerationModel || DEFAULT_CHAT_MODEL_ID).id }
            : {}),
          sourceMode: scriptGenerationMode,
          characters: episodeChars,
          scenes: episodeScenes,
          props: episodeProps,
          storyboardDrafts: Array.isArray((scriptData as any).storyboardDrafts)
            ? (scriptData as any).storyboardDrafts
            : [],
        }
      : null,
    shots,
    isParsingScript: false,
    renderLogs,
    characterRefs,
    sceneRefs,
    propRefs,
    scriptGenerationCheckpoint: null,
  };

  return { seriesProject, series, episode };
};

export async function runV2ToV3Migration(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains('projects')) return;
  if (!db.objectStoreNames.contains('seriesProjects')) return;
  if (!db.objectStoreNames.contains('series')) return;
  if (!db.objectStoreNames.contains('episodes')) return;

  const { legacyProjects, seriesProjects, episodes } = await new Promise<{
    legacyProjects: LegacyWorkspaceEpisode[];
    seriesProjects: SeriesProject[];
    episodes: Episode[];
  }>((resolve, reject) => {
    const tx = db.transaction(['projects', 'seriesProjects', 'episodes'], 'readonly');
    const legacyReq = tx.objectStore('projects').getAll();
    const seriesProjectsReq = tx.objectStore('seriesProjects').getAll();
    const episodesReq = tx.objectStore('episodes').getAll();

    tx.oncomplete = () => {
      resolve({
        legacyProjects: (legacyReq.result || []) as LegacyWorkspaceEpisode[],
        seriesProjects: (seriesProjectsReq.result || []) as SeriesProject[],
        episodes: (episodesReq.result || []) as Episode[],
      });
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  if (legacyProjects.length === 0) return;

  console.log(`Migrating ${legacyProjects.length} legacy projects to v3...`);

  const knownSeriesProjects = [...seriesProjects];
  const episodesByProjectId = groupEpisodesByProjectId(episodes);
  let migratedCount = 0;
  let cleanedCount = 0;

  const tx = db.transaction(['projects', 'seriesProjects', 'series', 'episodes'], 'readwrite');
  const legacyStore = tx.objectStore('projects');
  const spStore = tx.objectStore('seriesProjects');
  const seriesStore = tx.objectStore('series');
  const epStore = tx.objectStore('episodes');

  for (const legacy of legacyProjects) {
    try {
      const existingProjectId = findMigratedLegacyProjectId(legacy, knownSeriesProjects, episodesByProjectId);
      if (existingProjectId) {
        legacyStore.delete(legacy.id);
        cleanedCount++;
        continue;
      }

      const { seriesProject, series, episode } = buildMigratedLegacyProjectData(legacy);
      spStore.put(seriesProject);
      seriesStore.put(series);
      epStore.put(episode);
      legacyStore.delete(legacy.id);

      knownSeriesProjects.push(seriesProject);
      const projectEpisodes = episodesByProjectId.get(seriesProject.id);
      if (projectEpisodes) {
        projectEpisodes.push(episode);
      } else {
        episodesByProjectId.set(seriesProject.id, [episode]);
      }

      migratedCount++;
    } catch (error) {
      console.error(`Failed to migrate project "${legacy.title}":`, error);
    }
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      console.log(`Migration complete: ${migratedCount} projects migrated, ${cleanedCount} legacy records cleaned.`);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function runEpisodeTitleFixMigration(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains('seriesProjects')) return;
  if (!db.objectStoreNames.contains('episodes')) return;

  const projects = await new Promise<SeriesProject[]>((resolve, reject) => {
    const tx = db.transaction('seriesProjects', 'readonly');
    const req = tx.objectStore('seriesProjects').getAll();
    req.onsuccess = () => resolve((req.result || []) as SeriesProject[]);
    req.onerror = () => reject(req.error);
  });

  if (projects.length === 0) return;

  const projectTitleMap = new Map<string, string>(
    projects.map(p => [p.id, (p.title || '').trim()])
  );

  const episodes = await new Promise<Episode[]>((resolve, reject) => {
    const tx = db.transaction('episodes', 'readonly');
    const req = tx.objectStore('episodes').getAll();
    req.onsuccess = () => resolve((req.result || []) as Episode[]);
    req.onerror = () => reject(req.error);
  });

  if (episodes.length === 0) return;

  const updates = episodes
    .filter(ep => (ep.episodeNumber || 0) === 1)
    .filter(ep => {
      const epTitle = (ep.title || '').trim();
      if (!epTitle) return true;
      if (isDefaultEpisodeTitle(epTitle)) return false;

      const projectTitle = projectTitleMap.get(ep.projectId) || '';
      return !!projectTitle && epTitle === projectTitle;
    })
    .map(ep => ({
      ...ep,
      title: getDefaultEpisodeTitle(
        ep.episodeNumber || 1,
        ep.language || projectTitleMap.get(ep.projectId) || ep.title,
      ),
    }));

  if (updates.length === 0) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('episodes', 'readwrite');
    const store = tx.objectStore('episodes');
    updates.forEach(ep => store.put(ep));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  console.log(`Episode title fix migration applied: ${updates.length} episode(s) updated.`);
}
