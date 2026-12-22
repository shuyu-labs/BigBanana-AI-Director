import { useEffect, useState } from 'react';
import { isOpfsVideoRef, isVideoDataUrl, resolveVideoPlaybackSrc } from '../services/videoStorageService';

export type ResolvedVideoAssetStatus = 'idle' | 'loading' | 'resolved' | 'failed';

interface ResolvedVideoAssetState {
  url?: string;
  status: ResolvedVideoAssetStatus;
}

const getInitialResolvedState = (videoUrl?: string): ResolvedVideoAssetState => {
  if (!videoUrl) {
    return { url: undefined, status: 'idle' };
  }

  if (!isOpfsVideoRef(videoUrl) && !isVideoDataUrl(videoUrl)) {
    return { url: videoUrl, status: 'resolved' };
  }

  return { url: undefined, status: 'loading' };
};

export const useResolvedVideoAsset = (videoUrl?: string): ResolvedVideoAssetState => {
  const [state, setState] = useState<ResolvedVideoAssetState>(() => getInitialResolvedState(videoUrl));

  useEffect(() => {
    let cancelled = false;
    let revoke: (() => void) | undefined;

    if (!videoUrl) {
      setState({ url: undefined, status: 'idle' });
      return () => undefined;
    }

    if (!isOpfsVideoRef(videoUrl) && !isVideoDataUrl(videoUrl)) {
      setState({ url: videoUrl, status: 'resolved' });
      return () => undefined;
    }

    // Avoid binding unsupported OPFS refs or huge data URLs directly to <video src>.
    setState({ url: undefined, status: 'loading' });

    resolveVideoPlaybackSrc(videoUrl)
      .then(result => {
        if (cancelled) {
          result.revoke?.();
          return;
        }

        revoke = result.revoke;
        setState({
          url: result.src || undefined,
          status: result.src ? 'resolved' : 'failed',
        });
      })
      .catch(error => {
        console.warn('Failed to resolve video playback source.', error);
        if (!cancelled) {
          setState({ url: undefined, status: 'failed' });
        }
      });

    return () => {
      cancelled = true;
      if (revoke) {
        revoke();
      }
    };
  }, [videoUrl]);

  return state;
};

export const useResolvedVideoUrl = (videoUrl?: string): string | undefined => {
  return useResolvedVideoAsset(videoUrl).url;
};
