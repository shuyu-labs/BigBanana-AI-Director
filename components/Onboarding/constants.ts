export const ONBOARDING_STORAGE_KEY = 'bigbanana_onboarding_completed';
export const SAMPLE_POSTER = '/showcase/dragon-girl-poster.jpg';
export const SAMPLE_VIDEO = '/showcase/dragon-girl.mp4';
export const SAMPLE_DURATION_SECONDS = 13.677;

export type QuickStartOption = 'script' | 'example' | 'create';

export function readQuickStart(search: string): QuickStartOption | null {
  const start = new URLSearchParams(search).get('start');
  return start === 'script' || start === 'example' || start === 'create' ? start : null;
}
