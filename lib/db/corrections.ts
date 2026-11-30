import 'server-only';
import { adminClient } from '@/lib/db/admin';
import { VISION_EMBED, embeddedVision } from '@/lib/db/aiOutputs';
import {
  SCAN_ERRORS, FABRIC_CONFIRM_THRESHOLD, toMatchRows, loadReviewedKb, listCorrectionRows, hasFullRecipeAccess,
  loadIsDemo, loadIsPremium, type MatchRow,
} from '@/lib/db/scans';
import { confirmedFromCorrections, hasFabricCorrection, type CorrectionRow } from '@/lib/domain/corrections';
import { matchEntries } from '@/lib/domain/matching';
import { redactMatch, type PublicMatch } from '@/lib/domain/redact';
import { isFabric, isFibre, effectiveMaterial, confirmedForScan, type Material, type MaterialScan } from '@/lib/domain/material';
import type { CompositionRow } from '@/lib/domain/careLabel';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry, Confirmed, MatchResult } from '@/lib/domain/types';

export const CORRECT_ERRORS = { notFound: 'not_found', invalidStyle: 'invalid_style' } as const;

export { confirmedFromCorrections, type CorrectionRow };

export type StoredScan = { id: string; userId: string; vision: VisionResult } & MaterialScan;

export interface CorrectionRepo {
  loadScan(scanId: string): Promise<StoredScan | null>;
  /** Oldest first, so later rows win. */
  listCorrections(scanId: string): Promise<CorrectionRow[]>;
  insertCorrection(scanId: string, row: CorrectionRow): Promise<void>;
  setFabricFinal(scanId: string, fabric: string): Promise<void>;
  /** Sets scans.fibre_final with fibre_source 'user'. */
  setFibreFinal(scanId: string, fibre: string): Promise<void>;
  replaceMatches(scanId: string, rows: MatchRow[]): Promise<void>;
  outdateGuides(scanId: string): Promise<void>;
  loadReviewedEntries(): Promise<KbEntry[]>;
  isDemo(userId: string): Promise<boolean>;
  isPremium(userId: string): Promise<boolean>;
}

const lc = (s: string) => s.trim().toLowerCase();
const MAX_GARMENT_TYPE = 60;

export type ScanState = {
  scan: StoredScan;
  confirmed: Confirmed;
  hasFabricCorrection: boolean;
  corrections: CorrectionRow[];
};

/** Scan + effective confirmed state from all stored corrections. Null when the scan does not exist. */
export async function loadScanState(repo: CorrectionRepo, scanId: string): Promise<ScanState | null> {
  const scan = await repo.loadScan(scanId);
  if (!scan) return null;
  const corrections = await repo.listCorrections(scanId);
  return {
    scan, corrections,
    confirmed: confirmedForScan(corrections, scan),
    hasFabricCorrection: hasFabricCorrection(corrections),
  };
}

export type CorrectResult =
  | { status: 200; body: { match: PublicMatch; needsFabricConfirm: boolean; material: Material } }
  | { status: 400 | 404; body: { error: string } };

const fail = (status: 400 | 404, error: string): CorrectResult => ({ status, body: { error } });
const bad = () => fail(400, SCAN_ERRORS.badRequest);

export async function runCorrect(userId: string, input: unknown, repo: CorrectionRepo): Promise<CorrectResult> {
  const b = input as { scanId?: unknown; field?: unknown; value?: unknown; accept?: unknown } | null;
  if (!b || typeof b !== 'object' || typeof b.scanId !== 'string' || !b.scanId || typeof b.value !== 'string') return bad();
  if (b.field !== 'fabric' && b.field !== 'fibre' && b.field !== 'garment_type' && b.field !== 'named_style') return bad();
  const field = b.field;
  const value = lc(b.value);
  if (!value) return bad();
  if (field === 'fabric' && !isFabric(value)) return bad();
  if (field === 'fibre' && !isFibre(value)) return bad();
  if (field === 'named_style' && typeof b.accept !== 'boolean') return bad();
  // Garment type is free text from the Result screen's edit control: keep it short.
  if (field === 'garment_type' && value.length > MAX_GARMENT_TYPE) return bad();

  const state = await loadScanState(repo, b.scanId);
  if (!state || state.scan.userId !== userId) return fail(404, CORRECT_ERRORS.notFound);
  const { scan, confirmed } = state;
  if (!scan.vision.is_garment) return bad();

  const entries = await repo.loadReviewedEntries();
  let row: CorrectionRow;
  if (field === 'named_style') {
    // Only a style the user is currently being asked about may be answered.
    const open = matchEntries(scan.vision, confirmed, entries).styleQuestions;
    if (!open.some((q) => lc(q.style) === value)) return fail(400, CORRECT_ERRORS.invalidStyle);
    row = { field, aiValue: value, userValue: b.accept === true ? 'yes' : 'no' };
  } else if (field === 'fabric') {
    row = { field, aiValue: confirmed.fabric ?? scan.fabricFinal ?? scan.vision.fabric_guess.value, userValue: value };
  } else if (field === 'fibre') {
    row = { field, aiValue: effectiveMaterial(scan.vision, scan, confirmed).fibre, userValue: value };
  } else {
    row = { field, aiValue: confirmed.garmentType ?? scan.vision.garment_type, userValue: value };
  }

  await repo.insertCorrection(scan.id, row);
  if (field === 'fabric') await repo.setFabricFinal(scan.id, value);
  if (field === 'fibre') await repo.setFibreFinal(scan.id, value);

  const scanAfter: StoredScan = field === 'fabric' ? { ...scan, fabricFinal: value }
    : field === 'fibre' ? { ...scan, fibreFinal: value, fibreSource: 'user' } : scan;
  const after = confirmedForScan([...state.corrections, row], scanAfter);
  const match = matchEntries(scan.vision, after, entries);
  await repo.replaceMatches(scan.id, toMatchRows(match));
  await repo.outdateGuides(scan.id);

  const needsFabricConfirm = state.hasFabricCorrection || field === 'fabric'
    ? false
    : scan.vision.fabric_guess.confidence < FABRIC_CONFIRM_THRESHOLD;
  return {
    status: 200,
    body: {
      match: redactMatch(match, await hasFullRecipeAccess(repo, userId)), needsFabricConfirm,
      material: effectiveMaterial(scan.vision, scanAfter, after),
    },
  };
}

/** The fibre columns of a scans row (0015); label_composition is stored as { composition, text }. */
export function storedFibre(row: Record<string, unknown>): Pick<MaterialScan, 'fibreFinal' | 'fibreSource' | 'labelComposition'> {
  const src = row.fibre_source;
  const label = row.label_composition as { composition?: unknown } | null | undefined;
  return {
    fibreFinal: typeof row.fibre_final === 'string' ? row.fibre_final : null,
    fibreSource: src === 'vision' || src === 'label' || src === 'user' ? src : null,
    labelComposition: Array.isArray(label?.composition) ? (label.composition as CompositionRow[]) : null,
  };
}

export function supabaseCorrectionRepo(): CorrectionRepo {
  const db = adminClient();
  return {
    async loadScan(scanId) {
      const { data, error } = await db.from('scans')
        .select(`id, user_id, fabric_final, fibre_final, fibre_source, label_composition, ${VISION_EMBED}`)
        .eq('id', scanId).maybeSingle();
      if (error) {
        if (error.code === '22P02') return null; // malformed uuid
        throw error;
      }
      const vision = embeddedVision(data);
      if (!data || !vision) return null;
      return {
        id: data.id as string, userId: data.user_id as string,
        vision, fabricFinal: (data.fabric_final as string | null) ?? null,
        ...storedFibre(data as Record<string, unknown>),
      };
    },
    listCorrections: (scanId) => listCorrectionRows(db, scanId),
    isDemo: (userId) => loadIsDemo(db, userId),
    isPremium: (userId) => loadIsPremium(db, userId),
    async insertCorrection(scanId, row) {
      const { error } = await db.from('corrections').insert({
        scan_id: scanId, field: row.field, ai_value: row.aiValue, user_value: row.userValue,
      });
      if (error) throw error;
    },
    async setFabricFinal(scanId, fabric) {
      const { error } = await db.from('scans').update({ fabric_final: fabric, fabric_source: 'user' }).eq('id', scanId);
      if (error) throw error;
    },
    async setFibreFinal(scanId, fibre) {
      const { error } = await db.from('scans').update({ fibre_final: fibre, fibre_source: 'user' }).eq('id', scanId);
      if (error) throw error;
    },
    async replaceMatches(scanId, rows) {
      const del = await db.from('scan_matches').delete().eq('scan_id', scanId);
      if (del.error) throw del.error;
      if (!rows.length) return;
      const { error } = await db.from('scan_matches').insert(
        rows.map((r) => ({ scan_id: scanId, kb_entry_id: r.kbEntryId, score: r.score, method: 'tag' })),
      );
      if (error) throw error;
    },
    async outdateGuides(scanId) {
      // The guide text and Concept stay in ai_outputs as history; the guide just stops pointing at the image.
      const { error } = await db.from('guides').update({ outdated: true, image_output_id: null })
        .eq('scan_id', scanId);
      if (error) throw error;
    },
    loadReviewedEntries: () => loadReviewedKb(db),
  };
}
