'use client';
import { browserClient, ensureSession } from '@/lib/db/browser';
import { removeBackground } from '@/lib/image/prepare';
import { uploadPicked, type PickedPhoto } from '@/lib/image/garmentUpload';
import { cropToContent } from '@/lib/image/crop';

const BUCKET = 'garments';

export type ClosetResponse<T = Record<string, unknown>> = {
  status: number;
  json: T & { error?: string; nextCreditAt?: string };
};

export async function postCloset<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<ClosetResponse<T>> {
  const res = await fetch('/api/closet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as ClosetResponse<T>['json'] };
}

export type UploadedPhoto = { imagePath: string; cutoutPath: string; paths: string[] };

/**
 * Uploads the photo the person chose in the garment picker to their own folder: a kept garment uploads only the
 * garment (never the original); "Use the whole photo" uploads the original and its background-removed cut-out.
 * `cutoutOnly` ("I made this") uploads only the garment's PNG. `paths` lists every object written (for cleanup).
 */
export async function uploadPhoto(photo: PickedPhoto, onStep?: (step: string) => void, opts: { cutoutOnly?: boolean } = {}): Promise<UploadedPhoto> {
  const userId = await ensureSession();
  const storage = browserClient().storage.from(BUCKET);
  const r = await uploadPicked(userId, photo.prepared, photo.pick, {
    upload: async (path, blob, contentType) => !(await storage.upload(path, blob, { contentType, upsert: false })).error,
  }, {
    cutoutOnly: opts.cutoutOnly, onStep,
    lift: async (jpeg) => { const raw = await removeBackground(jpeg); return raw ? cropToContent(raw) : null; },
  });
  return { imagePath: r.imagePath, cutoutPath: r.cutoutPath, paths: r.paths };
}

/** Best-effort cleanup of objects uploaded for a request the server refused (RLS: own folder only). */
export async function removeUploaded(paths: string[]): Promise<void> {
  if (!paths.length) return;
  try {
    await browserClient().storage.from(BUCKET).remove(paths);
  } catch (err) {
    console.warn('could not remove uploaded photo', err);
  }
}

/**
 * A piece saved as its plain photo (background removal failed at the time): cut it out now in the browser,
 * trim it to the garment, upload it and point the garment at it. Returns an object URL of the new cut-out,
 * or null when it could not be cut out (the photo stays as it is).
 */
export async function cutOutSavedPhoto(garmentId: string, photoUrl: string): Promise<string | null> {
  try {
    const userId = await ensureSession();
    const res = await fetch(photoUrl);
    if (!res.ok) return null;
    const raw = await removeBackground(await res.blob());
    if (!raw) return null;
    const cutout = await cropToContent(raw);
    const path = `${userId}/${crypto.randomUUID()}-cutout.png`;
    const storage = browserClient().storage.from(BUCKET);
    const up = await storage.upload(path, cutout, { contentType: 'image/png', upsert: false });
    if (up.error) return null;
    const r = await postCloset({ action: 'set_cutout', garmentId, cutoutPath: path });
    if (r.status !== 200) {
      await removeUploaded([path]);
      return null;
    }
    return URL.createObjectURL(cutout);
  } catch (err) {
    console.warn('could not cut out a saved photo', err);
    return null;
  }
}
