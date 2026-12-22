import type { AutoProductionPlan, AutoProductionShotPlan } from '../core/types';
import { getActiveImageModel, getVideoModels } from './modelRegistry';
import { normalizeVideoModelId, resolveVideoModelRouting } from './videoModelCapabilities';
import { getRequestedImageOutputCount } from './imageModelUtils';
import i18n from '../locales';

export interface BudgetInput {
  limit: string;
  image: string;
  video: string;
  text: string;
}

export interface ProductionApproval {
  input: BudgetInput;
  quoteId: string;
  trial: boolean;
}

// Keep arithmetic in millionths of a dollar. An absent or non-numeric rate is not a free request.
const unit = 1_000_000;
function price(value: string): number | null {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value.trim())) return null;
  const amount = Math.round(Number(value) * unit);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}
export const formatPrice = (amount: number) => `$${(amount / unit).toFixed(6).replace(/0{1,4}$/, '')}`;

function rate(hint?: string) {
  const match = hint?.trim().match(/^(\d+(?:\.\d+)?)\s*\$\s*\/\s*(秒|次|张)(?=\s|，|,|$)/);
  return match ? { amount: price(match[1]), perSecond: match[2] === '秒' } : null;
}

export function trialPlan(plan: AutoProductionPlan, shot: AutoProductionShotPlan): AutoProductionPlan {
  const grid = shot.mode === 'storyboard-grid';
  const images = shot.imageCountRemaining;
  const required = grid || !resolveVideoModelRouting(shot.modelId).supportsEndFrame ? 1 : 2;
  return { ...plan, scope: 'trial', shots: [shot], summary: {
    characterImageCount: 0, sceneImageCount: 0, propImageCount: 0,
    keyframeImageCount: grid ? 0 : required, nineGridImageCount: grid ? required : 0,
    totalImageCount: required, totalVideoCount: 1,
    remainingCharacterImageCount: 0, remainingSceneImageCount: 0, remainingPropImageCount: 0,
    remainingAssetPromptCount: 0,
    remainingKeyframeImageCount: grid ? 0 : images, remainingNineGridImageCount: grid ? images : 0,
    remainingImageCount: images, remainingVideoCount: shot.videoCountRemaining,
    keyframeShotCount: grid ? 0 : 1, nineGridShotCount: grid ? 1 : 0,
  } };
}

export function quoteProduction(plan: AutoProductionPlan, input: BudgetInput) {
  const image = getActiveImageModel();
  const outputCount = getRequestedImageOutputCount(image);
  const imageCount = plan.summary.remainingImageCount * outputCount;
  const imageRate = rate(image?.priceHint)?.amount;
  const imagePrice = imageRate ?? price(input.image);
  const models = new Map(getVideoModels().map(model => [model.id, model]));
  const videos = plan.shots.filter(shot => shot.videoCountRemaining > 0).map(shot => {
    const modelId = normalizeVideoModelId(shot.modelId);
    const model = models.get(modelId);
    const tariff = rate(model?.priceHint);
    const amount = tariff?.amount ? tariff.amount * (tariff.perSecond ? shot.duration : 1) : null;
    return {
      shotId: shot.shotId, modelId, duration: shot.duration, mode: shot.mode, panelCount: shot.panelCount,
      images: shot.imageCountRemaining, needsPanelText: shot.needsPanelText,
      compatible: !!model?.isEnabled && model.params.supportedDurations.includes(shot.duration) &&
        model.params.supportedAspectRatios.includes(plan.aspectRatio),
      amount: amount ?? price(input.video), manual: !amount,
    };
  });
  const textPrice = price(input.text);
  const textCount = plan.summary.remainingAssetPromptCount + videos.filter(video => video.needsPanelText).length;
  const unknownVideos = videos.filter(video => video.manual).map(video => video.modelId);
  const unknownImages = !imageRate && imageCount > 0;
  const compatible = videos.every(video => video.compatible);
  const complete = (!imageCount || !!imagePrice) && (!textCount || !!textPrice) && videos.every(video => !!video.amount);
  const known = videos.reduce((sum, video) => sum + (video.amount ?? 0),
    (imagePrice ?? 0) * imageCount + (textPrice ?? 0) * textCount);
  const limit = price(input.limit);
  const valid = compatible && complete && Number.isSafeInteger(known) && !!limit && known <= limit &&
    (!input.text || !!textPrice) && (videos.length > 0 || imageCount > 0);
  const quoteId = JSON.stringify([plan.episodeId, plan.scope, plan.aspectRatio, image?.id, imagePrice, imageCount,
    videos, limit, textPrice, textCount]);
  return { episodeId: plan.episodeId, imageId: image?.id, imageCount, imagePrice, textCount, textPrice, videos,
    unknownVideos, unknownImages, known, compatible, complete, limit, valid, quoteId };
}

type Quote = ReturnType<typeof quoteProduction>;
let active: { quote: Quote; spent: number; stopped: boolean; remainingImages: number; videos: Quote['videos'] } | undefined;
const budgetError = () => new Error(i18n.t('studio:budget.blocked'));

export function authorizeProduction(plan: AutoProductionPlan, approval: ProductionApproval) {
  const quote = quoteProduction(plan, approval.input);
  if (active || !quote.valid || quote.quoteId !== approval.quoteId ||
      approval.trial !== (plan.scope === 'trial') || (approval.trial && plan.shots.length !== 1)) {
    throw budgetError();
  }
  const batch = { quote, spent: 0, stopped: false, remainingImages: quote.imageCount, videos: [...quote.videos] };
  active = batch;
  return {
    stop: () => { batch.stopped = true; },
    close: () => { if (active === batch) active = undefined; },
  };
}

export const inProductionBatch = () => !!active;

// The workspace admits one automatic batch at a time. Reserve before a billable call, never for GET/polling.
export function reserveProductionRequest(request:
  | { kind: 'text' }
  | { kind: 'image'; model?: string; count: number }
  | { kind: 'video'; model: string; duration: number; episodeId?: string; shotId?: string }
) {
  if (!active) return;
  const { quote } = active;
  let amount: number | null = null;
  if (request.kind === 'text') amount = quote.textPrice;
  if (request.kind === 'image' && request.model === quote.imageId &&
      request.count > 0 && request.count <= active.remainingImages && quote.imagePrice) {
    amount = request.count * quote.imagePrice;
    active.remainingImages -= request.count;
  }
  if (request.kind === 'video' && request.episodeId === quote.episodeId) {
    const index = active.videos.findIndex(video => video.shotId === request.shotId &&
      video.modelId === normalizeVideoModelId(request.model) && video.duration === request.duration);
    if (index !== -1) amount = active.videos.splice(index, 1)[0].amount;
  }
  if (!amount || active.stopped || !quote.limit || active.spent + amount > quote.limit) {
    active.stopped = true;
    throw budgetError();
  }
  active.spent += amount;
}
