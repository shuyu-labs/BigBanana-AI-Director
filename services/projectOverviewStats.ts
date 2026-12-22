import type { AssetLibraryItem, Episode, SeriesProject } from '../core/types';

type Asset = AssetLibraryItem['data'];
export type EpisodeAsset = { episode: Episode; asset: Asset };

function collectAssets(library: Asset[], episodes: Episode[], getAssets: (episode: Episode) => Asset[]) {
  const shared = new Map(library.map(item => [item.id, item]));
  const local: EpisodeAsset[] = [];
  const episodeCounts = new Map<string, number>();
  let references = 0;
  for (const episode of episodes) {
    // Local IDs are only stable inside their episode. A deleted library entry leaves a local copy.
    const localIds = new Set<string>();
    const linkedIds = new Set<string>();
    for (const asset of getAssets(episode)) {
      if (asset.libraryId && shared.has(asset.libraryId)) {
        references++;
        linkedIds.add(asset.libraryId);
      } else if (!localIds.has(asset.id)) {
        localIds.add(asset.id);
        local.push({ episode, asset });
      }
    }
    for (const id of linkedIds) episodeCounts.set(id, (episodeCounts.get(id) || 0) + 1);
  }
  return {
    shared: [...shared.values()], local, episodeCounts,
    stats: { total: shared.size + local.length, shared: shared.size, local: local.length, references },
  };
}

export function getProjectAssetCatalog(project: SeriesProject, episodes: Episode[]) {
  const ownEpisodes = episodes.filter(ep => ep.projectId === project.id);
  return {
    character: collectAssets(project.characterLibrary || [], ownEpisodes, ep => ep.scriptData?.characters || []),
    scene: collectAssets(project.sceneLibrary || [], ownEpisodes, ep => ep.scriptData?.scenes || []),
    prop: collectAssets(project.propLibrary || [], ownEpisodes, ep => ep.scriptData?.props || []),
  };
}

export function getProjectAssetStats(project: SeriesProject, episodes: Episode[]) {
  const { character, scene, prop } = getProjectAssetCatalog(project, episodes);
  return { character: character.stats, scene: scene.stats, prop: prop.stats };
}

export function getEpisodeProductionStats(episode: Episode) {
  const data = episode.scriptData;
  const assets = [...(data?.characters || []), ...(data?.scenes || []), ...(data?.props || [])];
  return {
    shots: episode.shots.length,
    videos: episode.shots.filter(shot => shot.interval?.videoUrl?.trim()).length,
    assets: assets.length,
    images: assets.filter(asset => asset.referenceImage?.trim()).length,
  };
}
