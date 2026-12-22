import { z } from 'zod';
import type { WorkspaceEpisode } from '../core/types';

const projectPosition = z.object({
  episodeId: z.string(),
  episodeNumber: z.number(),
  title: z.string(),
});
const shotPosition = z.object({
  shotId: z.string(),
  index: z.number().int().nonnegative(),
  tab: z.string().optional(),
  scrollTop: z.number().optional(),
});
const projectKey = (id: string) => `bigbanana:last-episode:${id}`;
const shotKey = (id: string) => `bigbanana:last-shot:${id}`;

function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const item = localStorage.getItem(key);
    return item ? schema.parse(JSON.parse(item)) : null;
  } catch (error) {
    console.warn('Unable to restore workspace position', error);
    return null;
  }
}

function store(key: string, value: object) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn('Unable to remember workspace position', error);
  }
}

export const readProjectPosition = (projectId: string) => read(projectKey(projectId), projectPosition);
export const readShotPosition = (episodeId: string) => read(shotKey(episodeId), shotPosition);
export const saveShotPosition = (episodeId: string, position: z.infer<typeof shotPosition>) =>
  store(shotKey(episodeId), position);

export const saveProjectPosition = ({ id, projectId, title, episodeNumber }: WorkspaceEpisode) =>
  store(projectKey(projectId), { episodeId: id, title, episodeNumber });
