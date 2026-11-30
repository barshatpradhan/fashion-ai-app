import 'server-only';
import { adminClient } from '@/lib/db/admin';
import {
  SCAN_ERRORS, DAILY_SCAN_CAP, toMatchRows, hasFullRecipeAccess, countDailyAiUse, type MatchRow,
} from '@/lib/db/scans';
import { supabaseCorrectionRepo, type StoredScan } from '@/lib/db/corrections';
import { CORRECT_ERRORS } from '@/lib/db/corrections';
import { withGuard } from '@/lib/ai/guard';
import { readCareLabel } from '@/lib/ai/vision';
import { jobModel, type Provider } from '@/lib/ai/models';
import { AiBadOutputError, AiRateLimitError, AiTimeoutError } from '@/lib/ai/errors';
import { getEnvFor } from '@/lib/env';
import { mainFibre, type CareLabel, type CompositionRow } from '@/lib/domain/careLabel';
import { confirmedForScan, effectiveMaterial, type Material } from '@/lib/domain/material';
import { matchEntries } from '@/lib/domain/matching';
import { redactMatch, type PublicMatch } from '@/lib/domain/redact';
import type { CorrectionRow } from '@/lib/domain/corrections';
import type { KbEntry } from '@/lib/domain/types';

export const CARE_LABEL_ERRORS = { notALabel: 'not_a_label' } as const;

/** Largest decoded label photo accepted (the browser sends a prepared JPEG, well under this). */
export const MAX_LABEL_BYTES = 2 * 1024 * 1024;

/** What scans.label_composition stores. */
export type StoredComposition = { composition: CompositionRow[]; text: string };

export interface CareLabelRepo {
  loadScan(scanId: string): Promise<StoredScan | null>;
  listCorrections(scanId: string): Promise<CorrectionRow[]>;
  /** Scans plus care-label reads since `since` (the shared daily cap). */
  countSince(userId: string, since: Date): Promise<number>;
  isDemo(userId: string): Promise<boolean>;
  isPremium(userId: string): Promise<boolean>;
  loadReviewedEntries(): Promise<KbEntry[]>;
  /** The reading, in ai_outputs (kind care_label). The photo itself is never stored. */
  saveReading(scanId: string, userId: string, reading: CareLabel, model: { provider: Provider; model: string }): Promise<void>;
  /**
   * label_composition always; fibre_final + fibre_source 'label' when `fibre` is not null. When it is null, an
   * earlier label fibre is cleared (the vision guess shows again) so the page never pairs it with this label.
   */
  setLabelFibre(scanId: string, fibre: string | null, composition: StoredComposition): Promise<void>;
  replaceMatches(scanId: string, rows: MatchRow[]): Promise<void>;
  outdateGuides(scanId: string): Promise<void>;
}

export type CareLabelDeps = {
  repo: CareLabelRepo;
  read: (jpeg: Uint8Array) => Promise<CareLabel>;
  now: () => Date;
  timeoutMs: number;
  guard: <T>(key: string, fn: () => Promise<T>, opts: { timeoutMs: number; demo: boolean }) => Promise<T>;
  model: { provider: Provider; model: string };
};

type Status = 200 | 400 | 404 | 422 | 429 | 503;
export type CareLabelResult =
  | { status: 200; body: { material: Material; match: PublicMatch } }
  | { status: Exclude<Status, 200>; body: { error: string } };

const fail = (status: Exclude<Status, 200>, error: string): CareLabelResult => ({ status, body: { error } });
const bad = () => fail(400, SCAN_ERRORS.badRequest);

/** Base64 JPEG -> bytes, or null when it is not base64, not a JPEG, empty or too large. */
function decodeJpeg(image: unknown): Uint8Array | null {
  if (typeof image !== 'string' || !image || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return null;
  if (Math.floor((image.length * 3) / 4) > MAX_LABEL_BYTES + 3) return null;
  const bytes = new Uint8Array(Buffer.from(image, 'base64'));
  if (bytes.length < 3 || bytes.length > MAX_LABEL_BYTES) return null;
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}

/**
 * Read a garment's care label for its fibre (spec §5.3). Guests are refused by the route. Shares the daily cap
 * with scans. A reading that is not a label is kept (so it counts toward the cap) but changes nothing.
 */
export async function runCareLabel(userId: string, input: unknown, deps: CareLabelDeps): Promise<CareLabelResult> {
  const b = input as { scanId?: unknown; image?: unknown } | null;
  if (!b || typeof b !== 'object' || typeof b.scanId !== 'string' || !b.scanId) return bad();
  const jpeg = decodeJpeg(b.image);
  if (!jpeg) return bad();
  const { repo } = deps;

  const scan = await repo.loadScan(b.scanId);
  if (!scan || scan.userId !== userId) return fail(404, CORRECT_ERRORS.notFound);
  if (!scan.vision.is_garment) return bad();

  const demo = await repo.isDemo(userId);
  if (!demo) {
    const n = deps.now();
    const dayStart = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
    if ((await repo.countSince(userId, dayStart)) >= DAILY_SCAN_CAP) return fail(429, SCAN_ERRORS.dailyCap);
  }

  let reading: CareLabel;
  try {
    reading = await deps.guard(`label:${scan.id}`, () => deps.read(jpeg), { timeoutMs: deps.timeoutMs, demo });
  } catch (err) {
    if (err instanceof AiRateLimitError || err instanceof AiTimeoutError || err instanceof AiBadOutputError) {
      return fail(503, SCAN_ERRORS.aiBusy);
    }
    throw err;
  }
  await repo.saveReading(scan.id, userId, reading, deps.model);
  if (!reading.isLabel || !reading.composition.length) return fail(422, CARE_LABEL_ERRORS.notALabel);

  const fibre = mainFibre(reading);
  const stored: StoredComposition = { composition: reading.composition, text: reading.text };
  await repo.setLabelFibre(scan.id, fibre, stored);
  const clearsLabelFibre = !fibre && scan.fibreSource === 'label';
  const after: StoredScan = {
    ...scan, labelComposition: reading.composition,
    ...(fibre ? { fibreFinal: fibre, fibreSource: 'label' as const } : {}),
    ...(clearsLabelFibre ? { fibreFinal: null, fibreSource: null } : {}),
  };

  const [corrections, entries] = await Promise.all([repo.listCorrections(scan.id), repo.loadReviewedEntries()]);
  const confirmed = confirmedForScan(corrections, after);
  const match = matchEntries(scan.vision, confirmed, entries);
  if ((fibre && fibre !== scan.fibreFinal) || clearsLabelFibre) {
    await repo.replaceMatches(scan.id, toMatchRows(match));
    await repo.outdateGuides(scan.id);
  }
  return {
    status: 200,
    body: {
      material: effectiveMaterial(scan.vision, after, confirmed),
      match: redactMatch(match, await hasFullRecipeAccess(repo, userId)),
    },
  };
}

export function supabaseCareLabelRepo(): CareLabelRepo {
  const db = adminClient();
  const scans = supabaseCorrectionRepo();
  return {
    loadScan: scans.loadScan,
    listCorrections: scans.listCorrections,
    isDemo: scans.isDemo,
    isPremium: scans.isPremium,
    loadReviewedEntries: scans.loadReviewedEntries,
    replaceMatches: scans.replaceMatches,
    outdateGuides: scans.outdateGuides,
    countSince: (userId, since) => countDailyAiUse(db, userId, since),
    async saveReading(scanId, userId, reading, model) {
      const { error } = await db.from('ai_outputs').insert({
        user_id: userId, scan_id: scanId, kind: 'care_label', provider: model.provider, model: model.model,
        output: reading,
      });
      if (error) throw error;
    },
    async setLabelFibre(scanId, fibre, composition) {
      const update = fibre
        ? { label_composition: composition, fibre_final: fibre, fibre_source: 'label' }
        : { label_composition: composition };
      const { error } = await db.from('scans').update(update).eq('id', scanId);
      if (error) throw error;
      if (!fibre) {
        const cleared = await db.from('scans').update({ fibre_final: null, fibre_source: null })
          .eq('id', scanId).eq('fibre_source', 'label');
        if (cleared.error) throw cleared.error;
      }
    },
  };
}

export function defaultCareLabelDeps(): CareLabelDeps {
  return {
    repo: supabaseCareLabelRepo(), read: readCareLabel, now: () => new Date(),
    timeoutMs: getEnvFor(['AI_TIMEOUT_MS']).AI_TIMEOUT_MS, guard: withGuard, model: jobModel('label'),
  };
}
