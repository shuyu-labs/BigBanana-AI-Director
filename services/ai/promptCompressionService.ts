import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import { chatCompletion, getActiveChatModelName } from './apiCore';

export type PromptCompressionMode = 'image' | 'video' | 'generic';

export interface PromptCompressionOptions {
  text: string;
  maxChars: number;
  mode?: PromptCompressionMode;
  model?: string;
  timeoutMs?: number;
  maxPasses?: number;
  abortSignal?: AbortSignal;
}

export interface PromptCompressionResult {
  text: string;
  compressed: boolean;
  model: string;
  reason: 'within-limit' | 'compressed' | 'no-improvement' | 'empty-output' | 'error';
  originalLength: number;
  finalLength: number;
  passes: number;
  limitSatisfied: boolean;
}

const countChars = (input: string): number => Array.from(String(input || '')).length;

const normalizeOutput = (input: string): string =>
  String(input || '')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const STYLE_ANCHOR_KEYWORDS = [
  'style',
  'visual style',
  'art direction',
  'rendering',
  'render',
  'palette',
  'color grading',
  'color temperature',
  'lighting',
  'texture',
  'material',
  'shading',
  'line quality',
  'line weight',
  'camera',
  'lens',
  'composition',
  'mood',
  'atmosphere',
  '风格',
  '美术',
  '画风',
  '渲染',
  '配色',
  '色彩',
  '色温',
  '光线',
  '灯光',
  '材质',
  '质感',
  '镜头',
  '构图',
  '氛围',
];

const extractStyleAnchors = (text: string): string[] => {
  const normalized = String(text || '').replace(/\r/g, '');
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const anchors: string[] = [];
  const seen = new Set<string>();

  lines.forEach((line) => {
    const lower = line.toLowerCase();
    const isStyleLine = STYLE_ANCHOR_KEYWORDS.some((keyword) => lower.includes(keyword));
    if (!isStyleLine) return;

    const key = lower.replace(/\s+/g, ' ').trim();
    if (seen.has(key)) return;
    seen.add(key);
    anchors.push(line);
  });

  return anchors.slice(0, 8);
};

const buildModeSpecificRequirements = (
  mode: PromptCompressionMode,
  text: string
): string => {
  if (mode !== 'image') {
    return '';
  }

  const styleAnchors = extractStyleAnchors(text);
  const styleAnchorBlock = styleAnchors.length > 0
    ? `Style anchors to preserve:
${styleAnchors.map((line) => `- ${line}`).join('\n')}

`
    : '';

  return `Image-specific requirements:
6. Preserve the original visual style fingerprint, not just the subject matter.
7. Keep art direction cues such as medium/style, palette, lighting, shading, texture/material cues, camera/lens/composition, and mood whenever they appear.
8. If tradeoffs are required, shorten logistical/reference explanation before removing style-defining descriptors.
9. Do not flatten specific style cues into vague substitutes like only "cinematic" or only "beautiful" when the original prompt is more specific.

${styleAnchorBlock}`;
};

const buildCompressionPrompt = (
  text: string,
  maxChars: number,
  mode: PromptCompressionMode,
  options?: {
    attempt?: number;
    currentLength?: number;
  }
): string => {
  const modeHint = mode === 'image'
    ? 'image generation'
    : mode === 'video'
      ? 'video generation'
      : 'content generation';
  const retryInstruction =
    (options?.attempt || 1) > 1
      ? `Additional retry requirement:
- The previous result was still ${options?.currentLength || countChars(text)} characters.
- Compress more aggressively while preserving critical constraints.
- Prefer shorter wording, collapse repeated structure, and remove decorative phrasing.

`
      : '';
  const modeSpecificRequirements = buildModeSpecificRequirements(mode, text);

  return `Compress the following ${modeHint} prompt to <= ${maxChars} characters.

Hard requirements:
1. Preserve all critical constraints and prohibitions (especially MUST/DO NOT/FORBIDDEN rules).
2. Preserve ordering and numbering if present (for example 1-9 storyboard panel order).
3. Remove redundancy and verbose phrasing first.
4. Keep it directly actionable for a generation model.
5. Output only the compressed prompt text, no explanations.

${modeSpecificRequirements}${retryInstruction}Current length: ${countChars(text)} characters.

Prompt to compress:
${text}`;
};

export const compressPromptWithLLM = async (
  options: PromptCompressionOptions
): Promise<PromptCompressionResult> => {
  const originalText = String(options.text || '');
  const originalLength = countChars(originalText);
  const maxChars = Math.max(200, Math.floor(options.maxChars || 0));
  const mode: PromptCompressionMode = options.mode || 'generic';
  const model = options.model || getActiveChatModelName() || DEFAULT_CHAT_MODEL_ID;
  const maxPasses = Math.max(1, Math.min(4, Math.floor(options.maxPasses || 1)));

  if (originalLength <= maxChars) {
    return {
      text: originalText,
      compressed: false,
      model,
      reason: 'within-limit',
      originalLength,
      finalLength: originalLength,
      passes: 0,
      limitSatisfied: true,
    };
  }

  let currentText = originalText;
  let currentLength = originalLength;
  let bestText = originalText;
  let bestLength = originalLength;
  let completedPasses = 0;
  let lastFailureReason: 'no-improvement' | 'empty-output' | 'error' = 'no-improvement';

  for (let attempt = 1; attempt <= maxPasses; attempt += 1) {
    try {
      const compressionPrompt = buildCompressionPrompt(currentText, maxChars, mode, {
        attempt,
        currentLength,
      });
      const response = await chatCompletion(
        compressionPrompt,
        model,
        0.2,
        2048,
        undefined,
        options.timeoutMs ?? 300000,
        options.abortSignal
      );
      completedPasses = attempt;

      const candidate = normalizeOutput(response);
      if (!candidate) {
        lastFailureReason = 'empty-output';
        break;
      }

      const candidateLength = countChars(candidate);
      if (candidateLength < currentLength) {
        currentText = candidate;
        currentLength = candidateLength;
        bestText = candidate;
        bestLength = candidateLength;

        if (bestLength <= maxChars) {
          break;
        }
        continue;
      }

      lastFailureReason = 'no-improvement';
      break;
    } catch {
      options.abortSignal?.throwIfAborted();
      completedPasses = attempt;
      lastFailureReason = 'error';
      break;
    }
  }

  if (bestLength < originalLength) {
    return {
      text: bestText,
      compressed: true,
      model,
      reason: 'compressed',
      originalLength,
      finalLength: bestLength,
      passes: completedPasses,
      limitSatisfied: bestLength <= maxChars,
    };
  }

  return {
    text: originalText,
    compressed: false,
    model,
    reason: lastFailureReason,
    originalLength,
    finalLength: originalLength,
    passes: completedPasses,
    limitSatisfied: false,
  };
};
