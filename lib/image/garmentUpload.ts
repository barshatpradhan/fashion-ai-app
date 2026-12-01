/**
 * Upload what the person chose in the garment picker. A kept garment uploads only the garment (the white-backed
 * JPEG the scan reads and the transparent PNG), never the original photo. "Use the whole photo" is today's flow:
 * the original plus its background-removed cut-out.
 */
import type { PreparedImage } from '@/lib/image/prepare';
import type { PickResult } from '@/components/GarmentPicker';

export type ChosenPick = Exclude<PickResult, { kind: 'cancel' }>;

/** A photo ready to upload: the prepared original plus what the person chose. */
export type PickedPhoto = { prepared: PreparedImage; pick: ChosenPick };

/** Writes one object to the user's own folder; false when it could not. */
export type UploadStore = { upload(path: string, blob: Blob, contentType: string): Promise<boolean> };

export type Uploaded = {
  imagePath: string;
  cutoutPath: string;
  /** SHA-256 of the uploaded JPEG (the scan's cache key). */
  imageHash: string;
  /** Every object written, for cleanup. */
  paths: string[];
  /** What to show while the scan runs. */
  hero: Blob;
  isCutout: boolean;
};

export async function uploadPicked(
  userId: string, prepared: PreparedImage, pick: ChosenPick, store: UploadStore,
  opts: { cutoutOnly?: boolean; lift?: (jpeg: Blob) => Promise<Blob | null>; onStep?: (step: string) => void } = {},
): Promise<Uploaded> {
  const id = crypto.randomUUID();
  const jpgPath = `${userId}/${id}.jpg`;
  const pngPath = `${userId}/${id}-cutout.png`;

  if (pick.kind === 'garment') {
    opts.onStep?.('Uploading');
    if (opts.cutoutOnly) {
      if (!(await store.upload(pngPath, pick.cutout, 'image/png'))) throw new Error('image_not_found');
      return { imagePath: pngPath, cutoutPath: pngPath, imageHash: pick.hash, paths: [pngPath], hero: pick.cutout, isCutout: true };
    }
    if (!(await store.upload(jpgPath, pick.garmentJpeg, 'image/jpeg'))) throw new Error('image_not_found');
    const png = await store.upload(pngPath, pick.cutout, 'image/png');
    return {
      imagePath: jpgPath, cutoutPath: png ? pngPath : jpgPath, imageHash: pick.hash,
      paths: png ? [jpgPath, pngPath] : [jpgPath], hero: png ? pick.cutout : pick.garmentJpeg, isCutout: png,
    };
  }

  opts.onStep?.('Lifting it from the background');
  const lifted = opts.lift ? await opts.lift(prepared.jpeg) : null;
  opts.onStep?.('Uploading');
  if (!(await store.upload(jpgPath, prepared.jpeg, 'image/jpeg'))) throw new Error('image_not_found');
  const png = lifted ? await store.upload(pngPath, lifted, 'image/png') : false;
  return {
    imagePath: jpgPath, cutoutPath: png ? pngPath : jpgPath, imageHash: prepared.hash,
    paths: png ? [jpgPath, pngPath] : [jpgPath], hero: png && lifted ? lifted : prepared.jpeg, isCutout: png,
  };
}
