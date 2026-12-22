import type { Shot, WorkspaceEpisode } from '../../core/types';
import { getModelById } from '../../services/modelRegistry';
import { isKlingV3VideoModelId, isVeoFast4KVideoModelId, isViduQ2VideoModelId, isViduQ3VideoModelId } from '../../services/videoModelCapabilities';
import {
  getRefImagesForShot,
  getShotEndKeyframe,
  getShotStartKeyframe,
  getShotStoryboardGridImageUrl,
  isShotStartFrameUsingWholeNineGrid,
  prepareViduVideoReferenceBundle,
  resolveShotVideoInputMode,
  resolveShotVideoStartImage,
  resolveVideoModelRouting,
  routeVideoFrameInputs,
  supportsReferenceImageVideoInputs,
  type ShotVideoInputMode,
} from './utils';

/** A mode is exclusive: never substitute a grid for a single frame, or vice versa. */
export const resolveVideoInputs = (shot: Shot, modelId: string, mode?: ShotVideoInputMode) => {
  const routing = resolveVideoModelRouting(modelId);
  const model = isVeoFast4KVideoModelId(modelId) ? modelId : routing.normalizedModelId;
  const capabilityModel = routing.family === 'unknown' ? getModelById(model)?.apiModel || model : model;
  const inputMode = mode || resolveShotVideoInputMode({ ...shot, videoModel: capabilityModel as Shot['videoModel'] });
  const grid = inputMode === 'storyboard-grid';
  const startImage = resolveShotVideoStartImage(shot, inputMode);
  const invalidSingleFrame = !grid && !!startImage && isShotStartFrameUsingWholeNineGrid(shot);
  const frames = routeVideoFrameInputs(
    capabilityModel, invalidSingleFrame ? undefined : startImage, getShotEndKeyframe(shot)?.imageUrl, inputMode
  );
  const alternative = grid ? getShotStartKeyframe(shot)?.imageUrl : getShotStoryboardGridImageUrl(shot);
  return {
    model,
    capabilityModel,
    inputMode,
    grid,
    frames,
    invalidSingleFrame,
    ignoresAlternative: Boolean(alternative && alternative !== startImage),
    usesReferences: supportsReferenceImageVideoInputs(capabilityModel),
  };
};

export type VideoInputs = ReturnType<typeof resolveVideoInputs>;

/** The inspector hands this very bundle to generateVideo, including any local composites. */
export const prepareVideoInputPlan = async (
  shot: Shot,
  scriptData: WorkspaceEpisode['scriptData'],
  inputs: VideoInputs
) => {
  const { frames, capabilityModel, grid, usesReferences } = inputs;
  const bundle = usesReferences && frames.startImage
    ? await prepareViduVideoReferenceBundle(shot, scriptData, {
        hasStartFrame: true,
        hasEndFrame: !!frames.endImage,
        isNineGridMode: grid,
        videoModel: capabilityModel,
      })
    : undefined;
  const q2 = isViduQ2VideoModelId(capabilityModel);
  const q3 = isViduQ3VideoModelId(capabilityModel);
  // Q2 sends the grouped subjects. Other reference handlers drop images already used as frames.
  const referenceImages = (q2 ? bundle?.referenceSubjects.flatMap((subject) => subject.images) : bundle?.referenceImages) || [];
  const referenceCount = q2 ? referenceImages.length
    : referenceImages.filter((url) => url !== frames.startImage && url !== frames.endImage).length;
  const ignoredReferences = !usesReferences ? getRefImagesForShot(shot, scriptData).images.length : 0;
  const pack = bundle?.referencePack;
  return {
    inputs,
    bundle,
    ignoredReferences,
    duplicateReferences: referenceImages.length - referenceCount,
    trimmedReferences: !pack ? 0 : q2 ? Math.max(0, pack.originalRequestedReferenceCount - referenceCount - 1)
      : Math.max(0, pack.requestedReferenceCount - pack.effectiveReferenceCount),
    composite: !q2 && !!pack?.compositeGroups.length,
    referenceCount,
    // Vidu Q3 interprets exactly two images as endpoints, never as two references.
    invalidQ3Pair: q3 && !frames.endImage && referenceCount === 1,
    missingKlingReference: isKlingV3VideoModelId(capabilityModel) && referenceCount === 0,
    endAsReference: q3 && !!frames.endImage && referenceCount > 0,
  };
};

export type VideoInputPlan = Awaited<ReturnType<typeof prepareVideoInputPlan>>;
