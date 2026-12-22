import i18n from '../locales';
import { AssetLibraryItem, Character, WorkspaceEpisode, Prop, Scene, SeriesProject, Episode, EpisodeCharacterRef } from '../core/types';

const tc = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`common:${key}`, { defaultValue: key, ...options });

const generateId = (prefix: string): string => {
  const rand = Math.random().toString(36).slice(2, 12);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
};

const cloneCharacterVariation = (variation: Character['variations'][number]) => ({
  ...variation,
  id: generateId('var'),
  status: (variation.referenceImage ? 'completed' : 'pending') as 'pending' | 'generating' | 'completed' | 'failed',
});

export const createLibraryItemFromCharacter = (
  character: Character,
  project?: Pick<WorkspaceEpisode, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'character',
    name: character.name,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: {
      ...character,
      variations: (character.variations || []).map((v) => ({ ...v }))
    }
  };
};

export const createLibraryItemFromScene = (
  scene: Scene,
  project?: Pick<WorkspaceEpisode, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'scene',
    name: scene.location,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: { ...scene }
  };
};

export const cloneCharacterForProject = (character: Character): Character => {
  return {
    ...character,
    id: generateId('char'),
    variations: (character.variations || []).map(cloneCharacterVariation),
    status: character.referenceImage ? 'completed' : 'pending'
  };
};

export const cloneSceneForProject = (scene: Scene): Scene => {
  return {
    ...scene,
    id: generateId('scene'),
    status: scene.referenceImage ? 'completed' : 'pending'
  };
};

export const createLibraryItemFromProp = (
  prop: Prop,
  project?: Pick<WorkspaceEpisode, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'prop',
    name: prop.name,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: { ...prop }
  };
};

export const clonePropForProject = (prop: Prop): Prop => {
  return {
    ...prop,
    id: generateId('prop'),
    status: prop.referenceImage ? 'completed' : 'pending'
  };
};

export const applyLibraryItemToSeriesProject = (
  project: SeriesProject,
  item: AssetLibraryItem
): SeriesProject => {
  const lastModified = Date.now();

  if (item.type === 'character') {
    const character: Character = {
      ...cloneCharacterForProject(item.data as Character),
      libraryId: undefined,
      libraryVersion: undefined,
      version: 1,
    };

    return {
      ...project,
      characterLibrary: [...project.characterLibrary, character],
      lastModified,
    };
  }

  if (item.type === 'scene') {
    const scene: Scene = {
      ...cloneSceneForProject(item.data as Scene),
      libraryId: undefined,
      libraryVersion: undefined,
      version: 1,
    };

    return {
      ...project,
      sceneLibrary: [...project.sceneLibrary, scene],
      lastModified,
    };
  }

  const prop: Prop = {
    ...clonePropForProject(item.data as Prop),
    libraryId: undefined,
    libraryVersion: undefined,
    version: 1,
  };

  return {
    ...project,
    propLibrary: [...project.propLibrary, prop],
    lastModified,
  };
};

// Sharing is not an import: the episode keeps its local IDs (including wardrobe IDs)
// so that existing shots still point to exactly the same assets.
export function promoteEpisodeAssets(
  project: SeriesProject, episode: Episode, type: AssetLibraryItem['type'], ids: Set<string>,
): { project: SeriesProject; episode: Episode } {
  const data = episode.scriptData;
  const changed = () => new Error(i18n.t('characterLibrary:existing.changed'));
  if (!data || episode.projectId !== project.id || !ids.size) throw changed();

  function link<T extends AssetLibraryItem['data'], R>(
    library: T[], items: T[], refs: R[], getId: (ref: R) => string, createRef: (id: string) => R,
  ) {
    const shared = new Set(library.map(item => item.id));
    const added = new Map<string, T>();
    const replaced = new Set<string>();
    const linked = items.map(item => {
      if (!ids.has(item.id)) return item;
      if (item.libraryId) {
        if (shared.has(item.libraryId)) throw changed();
        replaced.add(item.libraryId);
      }
      // Episode IDs can collide across seasons, or even with an unrelated shared ID.
      if (!added.has(item.id)) {
        const id = generateId(type === 'character' ? 'char' : type);
        if (shared.has(id)) throw changed();
        shared.add(id);
        added.set(item.id, { ...item, id, libraryId: undefined, libraryVersion: undefined, version: 1 });
      }
      return { ...item, libraryId: added.get(item.id)!.id, libraryVersion: 1 };
    });
    if (added.size !== ids.size) throw changed();
    for (const item of linked) if (item.libraryId) replaced.delete(item.libraryId);
    const entries = [...added.values()];
    return {
      library: [...library, ...entries], linked,
      refs: [...refs.filter(ref => !replaced.has(getId(ref))), ...entries.map(item => createRef(item.id))],
    };
  }

  const synced = { syncedVersion: 1, syncStatus: 'synced' as const };
  if (type === 'character') {
    const result = link(project.characterLibrary || [], data.characters || [], episode.characterRefs || [],
      ref => ref.characterId, characterId => ({ ...synced, characterId }));
    return {
      project: { ...project, characterLibrary: result.library },
      episode: { ...episode, scriptData: { ...data, characters: result.linked }, characterRefs: result.refs },
    };
  }
  if (type === 'scene') {
    const result = link(project.sceneLibrary || [], data.scenes || [], episode.sceneRefs || [],
      ref => ref.sceneId, sceneId => ({ ...synced, sceneId }));
    return {
      project: { ...project, sceneLibrary: result.library },
      episode: { ...episode, scriptData: { ...data, scenes: result.linked }, sceneRefs: result.refs },
    };
  }
  const result = link(project.propLibrary || [], data.props || [], episode.propRefs || [],
    ref => ref.propId, propId => ({ ...synced, propId }));
  return {
    project: { ...project, propLibrary: result.library },
    episode: { ...episode, scriptData: { ...data, props: result.linked }, propRefs: result.refs },
  };
}

export const applyLibraryItemToProject = (project: WorkspaceEpisode, item: AssetLibraryItem): WorkspaceEpisode => {
  if (!project.scriptData) {
    throw new Error(tc('项目尚未生成角色和场景，无法导入资产。'));
  }

  const newData = { ...project.scriptData };

  if (item.type === 'character') {
    const character = cloneCharacterForProject(item.data as Character);
    newData.characters = [...newData.characters, character];
  } else if (item.type === 'scene') {
    const scene = cloneSceneForProject(item.data as Scene);
    newData.scenes = [...newData.scenes, scene];
  } else if (item.type === 'prop') {
    const prop = clonePropForProject(item.data as Prop);
    newData.props = [...(newData.props || []), prop];
  }

  return {
    ...project,
    scriptData: newData
  };
};

export const linkCharacterFromLibrary = (
  episode: Episode,
  libraryChar: Character
): Episode => {
  if (!episode.scriptData) throw new Error('Episode has no scriptData');

  const newChar: Character = {
    ...libraryChar,
    id: generateId('char'),
    libraryId: libraryChar.id,
    libraryVersion: libraryChar.version || 1,
    variations: (libraryChar.variations || []).map(v => ({ ...v })),
  };

  const newRef: EpisodeCharacterRef = {
    characterId: libraryChar.id,
    syncedVersion: libraryChar.version || 1,
    syncStatus: 'synced',
  };

  return {
    ...episode,
    scriptData: {
      ...episode.scriptData,
      characters: [...episode.scriptData.characters, newChar],
    },
    characterRefs: [...(episode.characterRefs || []), newRef],
  };
};

export const unlinkCharacterFromLibrary = (
  character: Character
): Character => {
  return {
    ...character,
    libraryId: undefined,
    libraryVersion: undefined,
  };
};
