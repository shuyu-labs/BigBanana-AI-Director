import type { AspectRatio, Character, Episode, Scene, SeriesProject } from '../../core/types';
import i18n from '../../locales';
import { getDefaultSeriesTitle } from '../../services/projectNaming';
import { blobToDataUrl } from '../../services/videoStorageService';
import { saveShotPosition } from '../../services/workspacePosition';
import {
  createNewEpisode,
  createNewSeries,
  createNewSeriesProject,
  importIndexedDBData,
  type IndexedDBExportPayload,
} from '../../services/workspaceRepository';
import { SAMPLE_DURATION_SECONDS, SAMPLE_POSTER, SAMPLE_VIDEO } from './constants';

export type FirstProjectRequest =
  | { option: 'script' | 'example' }
  | { option: 'create'; title: string; aspectRatio: AspectRatio };

async function readSampleAsset(path: string, mimeType: string) {
  const response = await fetch(path, { mode: 'same-origin' });
  const blob = await response.blob();
  if (!response.ok || !blob.size || (blob.type && blob.type !== mimeType && blob.type !== 'application/octet-stream')) {
    throw new Error(`Unavailable sample asset: ${path}`);
  }
  return blobToDataUrl(blob.slice(0, blob.size, mimeType));
}

async function populateExample(project: SeriesProject, episode: Episode) {
  const t = i18n.getFixedT(i18n.language, 'landing', 'sample');
  // Embed both files in the copy. The repository migrates the video to OPFS when supported.
  const [poster, videoUrl] = await Promise.all([
    readSampleAsset(SAMPLE_POSTER, 'image/jpeg'),
    readSampleAsset(SAMPLE_VIDEO, 'video/mp4'),
  ]);
  const character: Character = {
    id: `${episode.id}_character`,
    name: t('character'),
    gender: t('gender'),
    age: t('age'),
    personality: t('personality'),
    visualPrompt: t('characterPrompt'),
    variations: [],
    version: 1,
  };
  const scene: Scene = {
    id: `${episode.id}_scene`,
    location: t('scene'),
    time: t('time'),
    atmosphere: t('atmosphere'),
    referenceImage: poster,
    visualPrompt: t('prompt'),
    status: 'completed',
    version: 1,
  };
  project.description = t('sourceText');
  project.coverImage = poster;
  project.characterLibrary = [character];
  project.sceneLibrary = [scene];

  episode.stage = 'director';
  episode.rawScript = project.description;
  episode.scriptData = {
    title: t('title'),
    genre: t('genre'),
    logline: episode.rawScript,
    targetDuration: episode.targetDuration,
    language: episode.language,
    visualStyle: episode.visualStyle,
    characters: [{ ...character, libraryId: character.id, libraryVersion: 1 }],
    scenes: [{ ...scene, libraryId: scene.id, libraryVersion: 1 }],
    props: [],
    storyParagraphs: [{ id: 1, text: episode.rawScript, sceneRefId: scene.id }],
    storyboardDrafts: [{
      id: `${episode.id}_draft`,
      order: 1,
      sceneRefId: scene.id,
      sourceText: episode.rawScript,
      cameraHint: t('camera'),
      actionHint: t('action'),
      characterNames: [character.name],
    }],
  };
  const frameId = `${episode.id}_frame`;
  episode.shots = [{
    id: `${episode.id}_shot`,
    sceneId: scene.id,
    actionSummary: t('action'),
    cameraMovement: t('camera'),
    shotSize: t('size'),
    characters: [character.id],
    keyframes: [{ id: frameId, type: 'start', visualPrompt: t('prompt'), imageUrl: poster, status: 'completed' }],
    interval: {
      id: `${episode.id}_clip`,
      startKeyframeId: frameId,
      endKeyframeId: '',
      duration: SAMPLE_DURATION_SECONDS,
      motionStrength: 5,
      videoUrl,
      videoPrompt: t('prompt'),
      status: 'completed',
    },
  }];
}

export async function createFirstProject(request: FirstProjectRequest): Promise<Episode> {
  const isExample = request.option === 'example';
  const title = request.option === 'create' ? request.title.trim() : isExample ? i18n.t('landing:sample.copyTitle') : undefined;
  const project = createNewSeriesProject(title);
  if (request.option === 'create') project.aspectRatio = request.aspectRatio;
  if (isExample) {
    project.aspectRatio = '16:9';
    project.targetDuration = `${Math.ceil(SAMPLE_DURATION_SECONDS)}s`;
  }
  project.contentBrief = { ...project.contentBrief, aspectRatio: project.aspectRatio };
  const series = createNewSeries(project.id, getDefaultSeriesTitle(), 0);
  const episode = createNewEpisode(project.id, series.id, 1, undefined, project);
  if (isExample) {
    project.language = episode.language = i18n.language.startsWith('en') ? 'English' : '中文';
    await populateExample(project, episode);
  }

  // The repository's merge transaction commits all three fresh records or none.
  const stores: IndexedDBExportPayload['stores'] = {
    projects: [],
    assetLibrary: [],
    seriesProjects: [project],
    series: [series],
    episodes: [episode],
  };
  await importIndexedDBData({ stores }, { mode: 'merge', reviewedItems: [] });
  if (isExample) saveShotPosition(episode.id, { shotId: episode.shots[0].id, index: 0, tab: 'action' });
  return episode;
}
