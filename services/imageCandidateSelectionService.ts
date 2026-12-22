import { AspectRatio, ImageResultSelectionMode } from '../types/model';

export interface ImageCandidatePickerRequest {
  images: string[];
  prompt: string;
  modelId?: string;
  modelName?: string;
  aspectRatio?: AspectRatio;
  selectionMode?: ImageResultSelectionMode;
}

type ImageCandidatePicker = (request: ImageCandidatePickerRequest) => Promise<string>;

let registeredImageCandidatePicker: ImageCandidatePicker | null = null;

const normalizeImages = (images: string[]): string[] =>
  Array.from(
    new Set(
      (images || [])
        .map((image) => String(image || '').trim())
        .filter(Boolean)
    )
  );

export const registerImageCandidatePicker = (
  picker: ImageCandidatePicker
): (() => void) => {
  registeredImageCandidatePicker = picker;

  return () => {
    if (registeredImageCandidatePicker === picker) {
      registeredImageCandidatePicker = null;
    }
  };
};

export const pickGeneratedImageCandidate = async (
  request: ImageCandidatePickerRequest
): Promise<string> => {
  const images = normalizeImages(request.images);
  if (images.length === 0) {
    throw new Error('No generated image candidates available.');
  }

  if (
    images.length === 1 ||
    request.selectionMode !== 'pick-one' ||
    !registeredImageCandidatePicker
  ) {
    return images[0];
  }

  try {
    const selectedImage = await registeredImageCandidatePicker({
      ...request,
      images,
    });

    return images.includes(selectedImage) ? selectedImage : images[0];
  } catch (error) {
    console.warn(
      '[ImageCandidatePicker] Picker failed, falling back to the first candidate.',
      error
    );
    return images[0];
  }
};
