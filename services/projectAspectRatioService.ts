import { AspectRatio, WorkspaceEpisode } from '../core/types';
import { getUserAspectRatio } from './modelRegistry';

const KNOWN_ASPECT_RATIOS: AspectRatio[] = ['16:9', '9:16', '1:1'];

export const sanitizeAspectRatio = (value: unknown): AspectRatio | undefined => {
  return typeof value === 'string' && KNOWN_ASPECT_RATIOS.includes(value as AspectRatio)
    ? (value as AspectRatio)
    : undefined;
};

export const resolveProjectAspectRatio = (
  project?: { aspectRatio?: AspectRatio } | Pick<WorkspaceEpisode, 'aspectRatio'> | null
): AspectRatio => {
  return sanitizeAspectRatio(project?.aspectRatio) || getUserAspectRatio();
};

export const resolveRequestedAspectRatio = (
  project: { aspectRatio?: AspectRatio } | Pick<WorkspaceEpisode, 'aspectRatio'> | null | undefined,
  requested?: unknown
): AspectRatio => {
  return sanitizeAspectRatio(requested) || resolveProjectAspectRatio(project);
};
