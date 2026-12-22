import type {
  CutOSClipEffects,
  CutOSMediaFile,
  CutOSTimelineClip,
  CutOSTimelineData,
} from '../core/types';

export const CUTOS_PIXELS_PER_SECOND = 10;

export const getCutOSClipDurationSeconds = (clip: Pick<CutOSTimelineClip, 'duration'>): number => {
  return Math.max(0, clip.duration || 0) / CUTOS_PIXELS_PER_SECOND;
};

export const getCutOSClipStartSeconds = (clip: Pick<CutOSTimelineClip, 'startTime'>): number => {
  return Math.max(0, clip.startTime || 0) / CUTOS_PIXELS_PER_SECOND;
};

export const getCutOSTimelineDuration = (timeline?: CutOSTimelineData | null): number => {
  const clips = timeline?.clips || [];
  if (clips.length === 0) return 0;

  return clips.reduce((maxEnd, clip) => {
    const clipEnd = getCutOSClipStartSeconds(clip) + getCutOSClipDurationSeconds(clip);
    return Math.max(maxEnd, clipEnd);
  }, 0);
};

export const getCutOSMediaSource = (media?: CutOSMediaFile | null): string => {
  return media?.storageUrl || media?.objectUrl || '';
};

export const buildCutOSFilterCss = (effects?: CutOSClipEffects | null): string => {
  if (!effects) return 'none';

  const filters: string[] = [];

  switch (effects.preset) {
    case 'grayscale':
      filters.push('grayscale(100%)');
      break;
    case 'sepia':
      filters.push('sepia(100%)');
      break;
    case 'invert':
      filters.push('invert(100%)');
      break;
    case 'cyberpunk':
      filters.push('saturate(180%)', 'hue-rotate(280deg)', 'contrast(130%)', 'brightness(110%)');
      break;
    case 'noir':
      filters.push('grayscale(100%)', 'contrast(150%)', 'brightness(85%)');
      break;
    case 'vhs':
      filters.push('saturate(130%)', 'contrast(115%)', 'brightness(105%)', 'sepia(20%)');
      break;
    case 'glitch':
      filters.push('contrast(130%)', 'saturate(150%)');
      break;
    case 'ascii':
      filters.push('brightness(115%)', 'contrast(90%)', 'saturate(120%)', 'blur(0.5px)');
      break;
    default:
      break;
  }

  if (effects.blur > 0) filters.push(`blur(${effects.blur}px)`);
  if (effects.brightness !== 100) filters.push(`brightness(${effects.brightness}%)`);
  if (effects.contrast !== 100) filters.push(`contrast(${effects.contrast}%)`);
  if (effects.saturate !== 100) filters.push(`saturate(${effects.saturate}%)`);
  if (effects.hueRotate > 0) filters.push(`hue-rotate(${effects.hueRotate}deg)`);

  return filters.length > 0 ? filters.join(' ') : 'none';
};
