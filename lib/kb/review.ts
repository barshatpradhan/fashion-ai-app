/**
 * What `npm run kb:review` re-checks on the STORED row before publishing it. Import accepts drafts that
 * are still incomplete (e.g. a history row with one source); publishing needs everything.
 */
import { HISTORY_SUBJECTS, MATERIALS, GARMENT_TYPES } from '@/lib/domain/vocabulary';
import { isFabric, isFibre } from '@/lib/domain/material';
import { DIFFICULTIES, sourceSites, sourcesShapeError, tagErrors, type Source } from '@/lib/kb/tables';
import type { KbEntry } from '@/lib/domain/types';

/** A fabric or garment profile's optional history: published only with two independent sources. */
function profileHistoryProblems(e: KbEntry): string[] {
  if (!e.history) return [];
  const sources = (e.historySources ?? []) as Source[];
  const shape = sourcesShapeError(sources);
  if (shape) return [shape];
  if (sources.length < 2 || sourceSites(sources) < 2) {
    return ['profile history needs at least two independent sources (two different sites); add one or remove the history'];
  }
  return [];
}

/** Why this entry may not be marked reviewed, or null if it may. */
export function reviewBlocker(e: KbEntry | null): string | null {
  if (!e) return 'unknown slug';
  const problems = tagErrors(e.kind, e.tags);
  switch (e.kind) {
    case 'history': {
      if (!e.namedStyle || !HISTORY_SUBJECTS.includes(e.namedStyle)) {
        problems.push(`named style "${e.namedStyle ?? ''}" is not one of NAMED_STYLES or HISTORY_PATTERNS`);
      } else if (!e.tags.includes(e.namedStyle)) {
        problems.push('history row must be tagged with its Named Style');
      }
      const sources = (e.sources ?? []) as Source[];
      const shape = sourcesShapeError(sources);
      if (shape) problems.push(shape);
      else if (sources.length < 2 || sourceSites(sources) < 2) {
        problems.push('history needs at least two independent sources (two different sites); add one or drop the entry');
      }
      break;
    }
    case 'redesign':
      if (!e.steps?.length) problems.push('recipe has no steps');
      if (!e.difficulty || !(DIFFICULTIES as readonly string[]).includes(e.difficulty)) problems.push('recipe needs a difficulty');
      break;
    case 'fabric': {
      if (!e.fabric || !(MATERIALS as readonly string[]).includes(e.fabric)) {
        problems.push(`fabric "${e.fabric ?? ''}" is not one of FABRICS or FIBRES`);
      } else if ((e.materialKind === 'fabric' && !isFabric(e.fabric)) || (e.materialKind === 'fibre' && !isFibre(e.fabric))) {
        problems.push(`"${e.fabric}" is not a ${e.materialKind}`);
      }
      problems.push(...profileHistoryProblems(e));
      break;
    }
    case 'garment':
      if (!e.garmentType || !(GARMENT_TYPES as readonly string[]).includes(e.garmentType)) {
        problems.push(`garment type "${e.garmentType ?? ''}" is not in the vocabulary`);
      }
      if (!e.parts?.length || !e.construction) problems.push('garment knowledge needs its parts and construction notes');
      problems.push(...profileHistoryProblems(e));
      break;
  }
  return problems.length ? problems.join('; ') : null;
}
