/**
 * 批量配音服务：预检清单构建、串行执行、刷新中断恢复
 */

import i18n from '../locales';
import {
  DubbingMode,
  DubbingVoiceSource,
  ShotDubbing,
  WorkspaceEpisode,
} from '../core/types';
import { generateDubbingAudio, GenerateDubbingAudioOptions, GenerateDubbingAudioResult } from './ai/audioService';
import { resolveDubbingInput } from './voiceCastService';

export type DubbingBatchItemStatus = 'missing' | 'completed' | 'failed' | 'no-text';

export interface DubbingBatchItem {
  shotId: string;
  shotIndex: number;
  shotLabel: string;
  mode: DubbingMode;
  text: string;
  textSource: 'dubbing' | 'dialogue' | 'narration';
  characterId?: string;
  characterName?: string;
  modelId: string;
  voiceId: string;
  voiceLabel: string;
  voiceSource: DubbingVoiceSource;
  status: DubbingBatchItemStatus;
  error?: string;
}

export interface DubbingBatchRunResult {
  success: number;
  failed: number;
  paused: boolean;
  stopped: boolean;
  processedIds: string[];
}

export const getShotDisplayLabel = (index: number): string => `#${String(index + 1).padStart(2, '0')}`;

export const buildDubbingBatchItems = (episode: WorkspaceEpisode): DubbingBatchItem[] => {
  return (episode.shots || []).map((shot, index) => {
    const { mode, text, textSource, voice } = resolveDubbingInput(episode, shot);
    let status: DubbingBatchItemStatus = 'missing';
    if (!text) {
      status = 'no-text';
    } else if (shot.dubbing?.status === 'completed' && shot.dubbing?.audioUrl) {
      status = 'completed';
    } else if (shot.dubbing?.status === 'failed') {
      status = 'failed';
    }

    return {
      shotId: shot.id,
      shotIndex: index,
      shotLabel: getShotDisplayLabel(index),
      mode,
      text,
      textSource,
      characterId: voice.characterId,
      characterName: voice.characterName,
      modelId: voice.modelId,
      voiceId: voice.voiceId,
      voiceLabel: voice.voiceLabel || voice.voiceId,
      voiceSource: voice.source,
      status,
      error: shot.dubbing?.error,
    };
  });
};

/** 页面刷新后把残留的 generating 状态收敛为 failed，避免永久「生成中」 */
export const recoverInterruptedDubbing = (episode: WorkspaceEpisode): WorkspaceEpisode | null => {
  let changed = false;
  const shots = (episode.shots || []).map((shot) => {
    if (shot.dubbing?.status !== 'generating') return shot;
    changed = true;
    return {
      ...shot,
      dubbing: {
        ...shot.dubbing,
        status: 'failed' as const,
        error: i18n.t('shotExecution:dubbing.batch.interruptedError', {
          defaultValue: '页面刷新导致中断，请重试',
        }),
      },
    };
  });
  return changed ? { ...episode, shots } : null;
};

export interface RunDubbingBatchOptions {
  items: DubbingBatchItem[];
  language: string;
  shouldPause: () => boolean;
  shouldStop: () => boolean;
  onShotState: (shotId: string, dubbing: ShotDubbing) => void;
  onProgress?: (done: number, total: number) => void;
  formatError?: (error: unknown) => string;
  generate?: (options: GenerateDubbingAudioOptions) => Promise<GenerateDubbingAudioResult>;
}

export const runDubbingBatch = async (options: RunDubbingBatchOptions): Promise<DubbingBatchRunResult> => {
  const {
    items,
    language,
    shouldPause,
    shouldStop,
    onShotState,
    onProgress,
    formatError,
    generate = generateDubbingAudio,
  } = options;

  let success = 0;
  let failed = 0;
  let paused = false;
  let stopped = false;
  const processedIds: string[] = [];

  for (let index = 0; index < items.length; index += 1) {
    if (shouldStop()) {
      stopped = true;
      break;
    }
    if (shouldPause()) {
      paused = true;
      break;
    }

    const item = items[index];
    onShotState(item.shotId, {
      mode: item.mode,
      text: item.text,
      modelId: item.modelId,
      voice: item.voiceId,
      voiceSource: item.voiceSource,
      status: 'generating',
      error: undefined,
    });

    try {
      const result = await generate({
        text: item.text,
        mode: item.mode,
        model: item.modelId,
        voice: item.voiceId,
        language,
      });
      onShotState(item.shotId, {
        mode: item.mode,
        text: item.text,
        modelId: item.modelId,
        voice: result.usedVoice || item.voiceId,
        voiceSource: item.voiceSource,
        outputFormat: result.usedFormat,
        transcript: result.transcript,
        audioUrl: result.audioDataUrl,
        status: 'completed',
        error: undefined,
        generatedAt: Date.now(),
      });
      success += 1;
    } catch (error: unknown) {
      const message = formatError
        ? formatError(error)
        : error instanceof Error
          ? error.message
          : String(error);
      onShotState(item.shotId, {
        mode: item.mode,
        text: item.text,
        modelId: item.modelId,
        voice: item.voiceId,
        voiceSource: item.voiceSource,
        status: 'failed',
        error: message,
      });
      failed += 1;
    }

    processedIds.push(item.shotId);
    onProgress?.(index + 1, items.length);
  }

  return { success, failed, paused, stopped, processedIds };
};
