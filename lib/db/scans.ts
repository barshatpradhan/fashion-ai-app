import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { adminClient } from '@/lib/db/admin';
import { getEnvFor } from '@/lib/env';
import { analyzeImage } from '@/lib/ai/vision';
import { aiModels, jobModel, type Provider } from '@/lib/ai/models';
import { withGuard } from '@/lib/ai/guard';
import { AiRateLimitError, AiBadOutputError, AiTimeoutError } from '@/lib/ai/errors';
import { matchEntries } from '@/lib/domain/matching';
import { garmentPrompt, falSegmenter } from '@/lib/ai/garmentSegment';
import type { VisionResult } from '@/lib/ai/visionSchema';
import { hasFabricCorrection, type CorrectionRow } from '@/lib/domain/corrections';
import { confirmedForScan, effectiveMaterial, storedFibre, type Material, type MaterialScan } from '@/lib/domain/material';
import { redactMatch, type PublicMatch } from '@/lib/domain/redact';
import type { KbEntry, MatchResult } from '@/lib/domain/types';
import { PHOTO_BUCKET } from '@/lib/db/buckets';
import { VISION_EMBED, embeddedVision } from '@/lib/db/aiOutputs';
import { KB_SELECT, toKbEntry } from '@/lib/kb/entries';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SCAN_ERRORS = {
  unauthorized: 'unauthorized',
  accountRequired: 'account_required',
  badRequest: 'bad_request',
  imageNotFound: 'image_not_found',
  notAGarment: 'not_a_garment',
  photoUnclear: 'photo_unclear',
  dailyCap: 'daily_cap',
  aiBusy: 'ai_busy',
  serverError: 'server_error',
} as const;

/** Thrown by a ScanRepo when the Storage object is missing or unreadable. */
export class ImageNotFoundError extends Error {
  constructor(cause?: unknown) {
    super('image_not_found', { cause });
    this.name = 'ImageNotFoundError';
  }
}

export const DAILY_SCAN_CAP = 20;
export const FABRIC_CONFIRM_THRESHOLD = 0.7;
const BUCKET = PHOTO_BUCKET;


/** imagePath / cutoutPath are null once the user deleted the scan's images (closet delete / delete_scan). */
export type ScanRow = { id: string; vision: VisionResult; imagePath?: string | null; cutoutPath?: string | null } & Partial<MaterialScan>;
export type NewScan = {
  userId: string; imagePath: string; cutoutPath: string; imageHash: string; vision: VisionResult;
  fabricFinal: string; fabricSource: 'vision'; fibreFinal: string | null; fibreSource: 'vision' | null; provider: Provider; modelName: string; modelVersion: string;
};
export type MatchRow = { kbEntryId: string; score: number };

/** Persistence seam. Server-authored writes only; never touches profile credit columns. */
export interface ScanRepo {
  isDemo(userId: string): Promise<boolean>;
  isPremium(userId: string): Promise<boolean>;
  findByHash(userId: string, imageHash: string): Promise<ScanRow | null>;
  countSince(userId: string, since: Date): Promise<number>;
  download(path: string): Promise<Uint8Array>;
  /** Store a server-made image in the user's folder (the garment cut-out). */
  upload?(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Remove the user's own stored objects (the device cut-out a server cut-out replaced). */
  removeObjects?(paths: string[]): Promise<void>;
  insertScan(scan: NewScan): Promise<string>;
  /** Re-attach freshly uploaded images to a cached scan whose images were deleted. */
  attachImages(scanId: string, imagePath: string, cutoutPath: string): Promise<void>;
  insertMatches(scanId: string, rows: MatchRow[]): Promise<void>;
  /** Undo insertScan when the follow-up writes fail, so no half-written scan answers later cache hits. */
  deleteScan(scanId: string): Promise<void>;
  loadReviewedEntries(): Promise<KbEntry[]>;
  /** Corrections for a scan, oldest first (later rows win). */
  listCorrections(scanId: string): Promise<CorrectionRow[]>;
}

export type AnalyzeDeps = {
  repo: ScanRepo;
  analyze: (jpeg: Uint8Array) => Promise<VisionResult>;
  now: () => Date;
  timeoutMs: number;
  guard: <T>(key: string, fn: () => Promise<T>, opts: { timeoutMs: number; demo: boolean }) => Promise<T>;
  /**
   * The named garment cut out of the photo (SAM 3, lib/ai/garmentSegment.ts), or null. Optional: without it, or when
   * it finds nothing, the cut-out the client uploaded stays (owner, 2026-12-01: worn photos kept the person).
   */
  segment?: (jpeg: Uint8Array, prompt: string) => Promise<Uint8Array | null>;
};

export type AnalyzeResult =
  | {
      status: 200;
      /** `fabric` is the effective fabric: the latest user correction, else the vision guess. */
      body: {
        scanId: string; vision: VisionResult; match: PublicMatch; needsFabricConfirm: boolean; fabric: string; material: Material;
        /** The scan's cut-out: the server's garment cut-out when it made one, else the uploaded one. */
        cutoutPath?: string;
      };
    }
  | { status: 400 | 422 | 429 | 503; body: { error: string } };

const fail = (status: 400 | 422 | 429 | 503, error: string): AnalyzeResult => ({ status, body: { error } });

/** A guest is an anonymous session: they may upload a photo, but it is analysed only once they have an account. */
export const isGuest = (user: { is_anonymous?: boolean } | null | undefined) => user?.is_anonymous === true;

/**
 * Premium users see every Recipe in full; everyone else only the free one. Recipe access follows
 * is_premium ONLY: the demo account is seeded Premium and its Free/Premium switch flips is_premium, so
 * the presenter can show locked Recipes live (§6.6 rule 10). Demo exemption covers limits, not access.
 */
export async function hasFullRecipeAccess(
  repo: { isPremium(u: string): Promise<boolean> },
  userId: string,
): Promise<boolean> {
  return repo.isPremium(userId);
}

/** Score = rank position (best first) within each list; an entry keeps its best score. */
export function toMatchRows(match: MatchResult): MatchRow[] {
  const rows = new Map<string, number>();
  const add = (list: KbEntry[]) =>
    list.forEach((e, i) => rows.set(e.id, Math.max(rows.get(e.id) ?? 0, list.length - i)));
  add(match.history);
  add(match.recipes);
  add(match.fabricNotes);
  return [...rows].map(([kbEntryId, score]) => ({ kbEntryId, score }));
}

/**
 * Why a scan cannot be used, or null. An unclear photo is reported first: a blurry garment often also
 * reads as "no garment", and "retake it" is the useful advice. image_quality is absent on older rows.
 */
function rejectReason(v: VisionResult): string | null {
  if (v.image_quality && v.image_quality !== 'clear') return SCAN_ERRORS.photoUnclear;
  if (!v.is_garment) return SCAN_ERRORS.notAGarment;
  return null;
}

export async function runAnalyze(userId: string, input: unknown, deps: AnalyzeDeps): Promise<AnalyzeResult> {
  const b = input as { imagePath?: unknown; cutoutPath?: unknown; imageHash?: unknown } | null;
  if (
    !b || typeof b.imagePath !== 'string' || typeof b.cutoutPath !== 'string' ||
    typeof b.imageHash !== 'string' || !b.imageHash
  ) {
    return fail(400, SCAN_ERRORS.badRequest);
  }
  const { imagePath, cutoutPath, imageHash } = b as { imagePath: string; cutoutPath: string; imageHash: string };
  const prefix = `${userId}/`;
  const ok = (p: string) => p.startsWith(prefix) && !p.includes('..');
  if (!ok(imagePath) || !ok(cutoutPath)) return fail(400, SCAN_ERRORS.badRequest);
  const { repo } = deps;

  /** Full match (for persistence) plus the redacted response body. */
  const build = (
    vision: VisionResult, entries: KbEntry[], corrections: CorrectionRow[] = [], stored: Partial<MaterialScan> = {},
    cutout?: string,
  ) => {
    const scanMaterial: MaterialScan = {
      fabricFinal: stored.fabricFinal ?? null, fibreFinal: stored.fibreFinal ?? null,
      fibreSource: stored.fibreSource ?? null, labelComposition: stored.labelComposition ?? null,
    };
    const confirmed = confirmedForScan(corrections, scanMaterial);
    const match = matchEntries(vision, confirmed, entries);
    const needsFabricConfirm = hasFabricCorrection(corrections)
      ? false
      : vision.fabric_guess.confidence < FABRIC_CONFIRM_THRESHOLD;
    const respond = async (scanId: string): Promise<AnalyzeResult> => ({
      status: 200,
      body: {
        scanId, vision, needsFabricConfirm,
        match: redactMatch(match, await hasFullRecipeAccess(repo, userId)),
        fabric: confirmed.fabric ?? vision.fabric_guess.value,
        material: effectiveMaterial(vision, scanMaterial, confirmed),
        ...(cutout ? { cutoutPath: cutout } : {}),
      },
    });
    return { match, respond };
  };

  let jpeg: Uint8Array;
  try {
    jpeg = await repo.download(imagePath);
  } catch (err) {
    if (err instanceof ImageNotFoundError) return fail(400, SCAN_ERRORS.imageNotFound);
    throw err;
  }
  // Server-side hash of the actual bytes; the client-supplied imageHash is never trusted.
  const hash = createHash('sha256').update(jpeg).digest('hex');

  // Hash cache first: no cap check, no AI call.
  const existing = await repo.findByHash(userId, hash);
  if (existing) {
    const rejected = rejectReason(existing.vision);
    if (rejected) return fail(422, rejected);
    // The user deleted this scan's images earlier: this request's upload becomes the scan's images again.
    if (existing.imagePath === null || existing.cutoutPath === null) {
      await repo.attachImages(existing.id, imagePath, cutoutPath);
    }
    // Rebuild from the scan's corrections so a re-upload shows what the user already confirmed.
    const [entries, corrections] = await Promise.all([repo.loadReviewedEntries(), repo.listCorrections(existing.id)]);
    return build(existing.vision, entries, corrections, existing).respond(existing.id);
  }

  const demo = await repo.isDemo(userId);
  if (!demo) {
    const n = deps.now();
    const dayStart = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
    if ((await repo.countSince(userId, dayStart)) >= DAILY_SCAN_CAP) return fail(429, SCAN_ERRORS.dailyCap);
  }

  let vision: VisionResult;
  try {
    vision = await deps.guard(`scan:${hash}`, () => deps.analyze(jpeg), { timeoutMs: deps.timeoutMs, demo });
  } catch (err) {
    if (err instanceof AiRateLimitError || err instanceof AiTimeoutError || err instanceof AiBadOutputError) {
      return fail(503, SCAN_ERRORS.aiBusy);
    }
    throw err;
  }

  const newScan = (): NewScan => ({
    userId, imagePath, cutoutPath, imageHash: hash, vision,
    fabricFinal: vision.fabric_guess.value, fabricSource: 'vision',
    fibreFinal: vision.fibre_guess?.value || null, fibreSource: vision.fibre_guess?.value ? 'vision' : null,
    // Whoever answered (AI_PROFILE): prod -> openai, dev -> gemini, with the model that read the photo.
    provider: jobModel('vision').provider, modelName: jobModel('vision').model, modelVersion: aiModels().profile,
  });
  const rejected = rejectReason(vision);
  if (rejected) {
    // Persist so the attempt counts toward the daily cap and a re-upload hits the cache.
    await repo.insertScan(newScan());
    return fail(422, rejected);
  }

  // Cut the garment the scan read out of the photo by name, so a worn photo keeps the garment and not the person.
  // Any failure keeps the cut-out the client uploaded.
  let finalCutout = cutoutPath;
  if (deps.segment && repo.upload) {
    try {
      const png = await deps.segment(jpeg, garmentPrompt(vision));
      if (png) {
        const path = `${userId}/${randomUUID()}-garment.png`;
        await repo.upload(path, png, 'image/png');
        finalCutout = path;
        // The device's cut-out is no longer used; the photo itself (sent as the cut-out when there was none) stays.
        if (cutoutPath !== imagePath) {
          await repo.removeObjects?.([cutoutPath]).catch((e) => console.warn('could not remove the replaced cut-out', e));
        }
      }
    } catch (err) {
      console.warn('garment cut-out failed; keeping the uploaded one', err);
    }
  }

  const entries = await repo.loadReviewedEntries();
  const fresh = { ...newScan(), cutoutPath: finalCutout };
  const built = build(
    vision, entries, [], { fabricFinal: fresh.fabricFinal, fibreFinal: fresh.fibreFinal, fibreSource: fresh.fibreSource }, finalCutout,
  );
  const scanId = await repo.insertScan(fresh);
  const rows = toMatchRows(built.match);
  try {
    if (rows.length) await repo.insertMatches(scanId, rows);
  } catch (err) {
    // Two writes without a transaction: remove the scan so a retry analyses afresh instead of
    // hitting the hash cache of a scan that has no matches.
    await repo.deleteScan(scanId).catch((e) => console.error('could not remove half-written scan', scanId, e));
    throw err;
  }
  return built.respond(scanId);
}

/** Reviewed knowledge-base entries from the split tables (0013), in their CSV order (ties in matching). */
/** The daily cap counts scans plus care-label reads (ai_outputs kind care_label, 0015) since `since`. */
export async function countDailyAiUse(db: SupabaseClient, userId: string, since: Date): Promise<number> {
  const at = since.toISOString();
  const [scans, labels] = await Promise.all([
    db.from('scans').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', at),
    db.from('ai_outputs').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('kind', 'care_label').gte('created_at', at),
  ]);
  if (scans.error) throw scans.error;
  if (labels.error) throw labels.error;
  return (scans.count ?? 0) + (labels.count ?? 0);
}

export async function loadReviewedKb(db: SupabaseClient): Promise<KbEntry[]> {
  const { data, error } = await db.from('kb_items').select(KB_SELECT).eq('status', 'reviewed')
    .order('kind').order('position').order('slug');
  if (error) throw error;
  return (data ?? []).map((r) => toKbEntry(r as Record<string, unknown>));
}

export async function loadIsPremium(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.from('profiles').select('is_premium').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.is_premium === true;
}

export async function loadIsDemo(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.from('profiles').select('is_demo').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.is_demo === true;
}

export async function listCorrectionRows(db: SupabaseClient, scanId: string): Promise<CorrectionRow[]> {
  const { data, error } = await db.from('corrections').select('field, ai_value, user_value, created_at')
    .eq('scan_id', scanId).order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    field: r.field as CorrectionRow['field'],
    aiValue: (r.ai_value as string | null) ?? null,
    userValue: (r.user_value as string | null) ?? null,
  }));
}

export function supabaseScanRepo(): ScanRepo {
  const db = adminClient();
  return {
    isDemo: (userId) => loadIsDemo(db, userId),
    isPremium: (userId) => loadIsPremium(db, userId),
    async findByHash(userId, imageHash) {
      const { data, error } = await db.from('scans')
        .select(`id, image_path, cutout_path, fabric_final, fibre_final, fibre_source, label_composition, ${VISION_EMBED}`)
        .eq('user_id', userId).eq('image_hash', imageHash).not('vision_output_id', 'is', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      const vision = embeddedVision(data);
      return data && vision
        ? {
            id: data.id as string, vision,
            imagePath: (data.image_path as string | null) ?? null, cutoutPath: (data.cutout_path as string | null) ?? null,
            fabricFinal: (data.fabric_final as string | null) ?? null, ...storedFibre(data as Record<string, unknown>),
          }
        : null;
    },
    async countSince(userId, since) {
      return countDailyAiUse(db, userId, since);
    },
    async download(path) {
      const { data, error } = await db.storage.from(BUCKET).download(path);
      if (error || !data) throw new ImageNotFoundError(error);
      return new Uint8Array(await data.arrayBuffer());
    },
    async upload(path, bytes, contentType) {
      const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
      if (error) throw error;
    },
    async removeObjects(paths) {
      const { error } = await db.storage.from(BUCKET).remove(paths);
      if (error) throw error;
    },
    async insertScan(s) {
      // One transaction: the scan row plus its AI reading in ai_outputs (see 0011_ai_outputs.sql).
      const { data, error } = await db.rpc('save_scan', {
        p_user: s.userId, p_image_path: s.imagePath, p_cutout_path: s.cutoutPath, p_image_hash: s.imageHash,
        p_vision: s.vision, p_provider: s.provider, p_model: s.modelName, p_version: s.modelVersion,
        p_fabric_final: s.fabricFinal, p_fabric_source: s.fabricSource,
        // Needs 0015_fabric_profiles.sql (apply it before deploying this version).
        p_fibre_final: s.fibreFinal, p_fibre_source: s.fibreSource,
      });
      if (error) throw error;
      return data as string;
    },
    async attachImages(scanId, imagePath, cutoutPath) {
      const { error } = await db.from('scans').update({ image_path: imagePath, cutout_path: cutoutPath })
        .eq('id', scanId).or('image_path.is.null,cutout_path.is.null');
      if (error) throw error;
    },
    async deleteScan(scanId) {
      const { error } = await db.from('scans').delete().eq('id', scanId);
      if (error) throw error;
    },
    async insertMatches(scanId, rows) {
      const { error } = await db.from('scan_matches').insert(
        rows.map((r) => ({ scan_id: scanId, kb_entry_id: r.kbEntryId, score: r.score, method: 'tag' })),
      );
      if (error) throw error;
    },
    loadReviewedEntries: () => loadReviewedKb(db),
    listCorrections: (scanId) => listCorrectionRows(db, scanId),
  };
}

export function defaultAnalyzeDeps(): AnalyzeDeps {
  return {
    repo: supabaseScanRepo(), analyze: analyzeImage, now: () => new Date(),
    timeoutMs: getEnvFor(['AI_TIMEOUT_MS']).AI_TIMEOUT_MS, guard: withGuard,
    segment: falSegmenter(),
  };
}
