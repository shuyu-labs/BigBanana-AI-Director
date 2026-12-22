import type { AssetLibraryItem, Episode, Series, SeriesProject } from '../core/types';
import i18n from '../locales';
import { getDefaultEpisodeTitle, getDefaultSeriesTitle } from './projectNaming';
import { resolveProjectAspectRatio } from './projectAspectRatioService';
import type { IndexedDBExportPayload } from './workspaceRepository';

export interface BackupStores {
  seriesProjects: SeriesProject[];
  series: Series[];
  episodes: Episode[];
  assetLibrary: AssetLibraryItem[];
}

export interface BackupImportItem {
  store: keyof BackupStores;
  id: string;
  title: string;
  existing?: { title: string; modified: number };
}

const newId = (prefix: string) =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`}`;

const invalidBackup = () => new Error(i18n.t('projectOverview:backup.invalid'));

export function readBackupStores(payload: unknown): BackupStores {
  const input = (payload as IndexedDBExportPayload)?.stores;
  const names = ['projects', 'seriesProjects', 'series', 'episodes', 'assetLibrary'] as const;
  if (!input || !names.some(key => Array.isArray(input[key]))) throw invalidBackup();
  for (const key of names) {
    const rows = input[key];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw invalidBackup();
    const ids = new Set<string>();
    for (const row of rows) {
      if (typeof row?.id !== 'string' || !row.id.trim() || ids.has(row.id)) throw invalidBackup();
      ids.add(row.id);
    }
  }

  const stores: BackupStores = {
    seriesProjects: [...(input.seriesProjects || [])],
    series: [...(input.series || [])],
    episodes: [...(input.episodes || [])],
    assetLibrary: input.assetLibrary || [],
  };
  // Episode-only and v2 backups store a flat episode. Restore it under a new project and season.
  if (!stores.episodes.length) {
    for (const source of input.projects || []) {
      const projectId = newId('sproj');
      const seriesId = newId('series');
      const now = Date.now();
      const characters = source.scriptData?.characters || [];
      const scenes = source.scriptData?.scenes || [];
      const props = source.scriptData?.props || [];
      const contentBrief = source.contentBrief || source.scriptData?.contentBrief;
      const settings = {
        createdAt: source.createdAt || now,
        lastModified: source.lastModified || now,
        visualStyle: source.visualStyle || '3d-animation',
        language: source.language || '中文',
        targetDuration: source.targetDuration || '60s',
        aspectRatio: source.aspectRatio || resolveProjectAspectRatio(null),
        contentBrief,
      };
      stores.seriesProjects.push({
        ...settings,
        id: projectId,
        title: source.title,
        artDirection: source.scriptData?.artDirection,
        characterLibrary: characters.map(item => ({ ...item, version: 1 })),
        sceneLibrary: scenes.map(item => ({ ...item, version: 1 })),
        propLibrary: props.map(item => ({ ...item, version: 1 })),
      });
      stores.series.push({
        id: seriesId, projectId, title: getDefaultSeriesTitle(), sortOrder: 0, createdAt: now, lastModified: now,
      });
      stores.episodes.push({
        ...source,
        ...settings,
        id: newId('ep'),
        projectId,
        seriesId,
        episodeNumber: 1,
        title: getDefaultEpisodeTitle(1),
        stage: source.stage || 'script',
        rawScript: source.rawScript || '',
        scriptData: source.scriptData ? {
          ...source.scriptData,
          characters: characters.map(item => ({ ...item, libraryId: item.id, libraryVersion: 1 })),
          scenes: scenes.map(item => ({ ...item, libraryId: item.id, libraryVersion: 1 })),
          props: props.map(item => ({ ...item, libraryId: item.id, libraryVersion: 1 })),
        } : null,
        isParsingScript: false,
        characterRefs: [],
        sceneRefs: [],
        propRefs: [],
        deliveryReceipt: undefined,
        destructiveChangeApproval: undefined,
        scriptGenerationCheckpoint: null,
      });
    }
  }
  return stores;
}

export function summarizeBackup(stores: BackupStores) {
  const count = (key: 'characterLibrary' | 'sceneLibrary' | 'propLibrary') =>
    stores.seriesProjects.reduce((sum, project) => sum + (project[key]?.length || 0), 0);
  const characters = count('characterLibrary');
  const scenes = count('sceneLibrary');
  const props = count('propLibrary');
  return {
    projects: stores.seriesProjects.length,
    series: stores.series.length,
    episodes: stores.episodes.length,
    projectAssets: characters + scenes + props,
    characters, scenes, props,
    assets: stores.assetLibrary.length,
  };
}

export type BackupSummary = ReturnType<typeof summarizeBackup>;

export function copyBackupStores(stores: BackupStores): BackupStores {
  const projectIds = new Map(stores.seriesProjects.map(row => [row.id, newId('sproj')]));
  const seriesIds = new Map(stores.series.map(row => [row.id, newId('series')]));
  const episodeIds = new Map(stores.episodes.map(row => [row.id, newId('ep')]));
  const seriesParents = new Map(stores.series.map(row => [row.id, row.projectId]));
  const copyTitle = (title: string) => i18n.t('projectOverview:backup.copyTitle', { title });
  if (stores.series.some(row => !projectIds.has(row.projectId)) ||
      stores.episodes.some(row => !projectIds.has(row.projectId) || seriesParents.get(row.seriesId) !== row.projectId)) {
    throw new Error(i18n.t('projectOverview:backup.incomplete'));
  }
  // Asset and shot IDs inside a project are scoped to it. Keep those IDs and their references intact.
  return {
    seriesProjects: stores.seriesProjects.map(row => ({
      ...row, id: projectIds.get(row.id)!, title: copyTitle(row.title), lastModified: Date.now(),
    })),
    series: stores.series.map(row => ({
      ...row, id: seriesIds.get(row.id)!, projectId: projectIds.get(row.projectId)!,
    })),
    episodes: stores.episodes.map(row => ({
      ...row, id: episodeIds.get(row.id)!, projectId: projectIds.get(row.projectId)!, seriesId: seriesIds.get(row.seriesId)!,
      deliveryReceipt: undefined, destructiveChangeApproval: undefined,
    })),
    assetLibrary: stores.assetLibrary.map(row => ({
      ...row, id: newId('asset'), name: copyTitle(row.name),
      projectId: row.projectId && (episodeIds.get(row.projectId) || projectIds.get(row.projectId)),
      projectName: row.projectName && row.projectId && projectIds.has(row.projectId) ? copyTitle(row.projectName) : row.projectName,
    })),
  };
}
