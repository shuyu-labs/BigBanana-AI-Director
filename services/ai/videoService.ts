/**
 * Backward-compatible facade for video generation.
 *
 * The actual implementation now lives under `services/ai/video/`,
 * where each video service has its own handler module.
 */

export { generateVideo } from './video';
