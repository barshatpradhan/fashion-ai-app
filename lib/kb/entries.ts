/**
 * KbEntry from the split tables: one kb_items row plus its detail row (kb_recipes / kb_history / kb_fabrics /
 * kb_garments). Used for database reads (the app) and for CSV payloads (tests, scripts), so both give the
 * same shape.
 */
import type { KbEntry, KbKind } from '@/lib/domain/types';
import type { ItemPayload, Source } from '@/lib/kb/tables';

/** Select string for kb_items with its detail row embedded (one of the four is set). */
export const KB_SELECT =
  'id, slug, kind, title, tags, position, status, recipe:kb_recipes(*), history:kb_history(*), fabric:kb_fabrics(*), garment:kb_garments(*)';

type Detail = Record<string, unknown>;
const one = (v: unknown): Detail | null => (Array.isArray(v) ? (v[0] as Detail) ?? null : (v as Detail) ?? null);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const list = (v: unknown) => (Array.isArray(v) && v.length ? (v as string[]) : undefined);

/** Detail columns -> KbEntry fields. Only the kind's own fields are set; empty values are left out. */
function fromDetail(kind: KbKind, d: Detail | null): Partial<KbEntry> {
  if (!d) return {};
  switch (kind) {
    case 'redesign':
      return {
        difficulty: str(d.difficulty) as KbEntry['difficulty'], timeEstimate: str(d.time_estimate), tools: list(d.tools),
        steps: list(d.steps), result: str(d.result), garmentTypes: list(d.garment_types), skills: list(d.skills), editArea: str(d.edit_area),
      };
    case 'history':
      return { namedStyle: str(d.named_style), era: str(d.era), sources: (list(d.sources) as Source[] | undefined) };
    case 'fabric':
      return {
        fabric: str(d.fabric), care: str(d.care), sewingTips: str(d.sewing_tips), cuttingTips: str(d.cutting_tips),
        materialKind: d.material_kind === 'fibre' ? 'fibre' : 'fabric', made: str(d.made), recognise: str(d.recognise),
        history: str(d.history), historySources: Array.isArray(d.history_sources) ? (d.history_sources as Source[]) : undefined,
      };
    case 'garment':
      return {
        garmentType: str(d.garment_type), parts: list(d.parts), construction: str(d.construction), recognise: str(d.recognise),
        remakesWell: str(d.remakes_well), commonFabrics: list(d.common_fabrics),
        history: str(d.history), historySources: Array.isArray(d.history_sources) ? (d.history_sources as Source[]) : undefined,
      };
  }
}

const strip = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** A kb_items row selected with KB_SELECT. The id is the uuid every other table links to. */
export function toKbEntry(r: Record<string, unknown>): KbEntry {
  const kind = r.kind as KbKind;
  const detailKey = { redesign: 'recipe', history: 'history', fabric: 'fabric', garment: 'garment' }[kind];
  const d = one(r[detailKey]);
  return strip({
    id: r.id as string, kind, title: r.title as string, body: (d?.body as string | null) ?? '',
    tags: (r.tags as string[] | null) ?? [], status: r.status as KbEntry['status'], ...fromDetail(kind, d),
  });
}

/** A CSV import payload as a KbEntry (id = slug), e.g. to match against the shipped content in tests. */
export function payloadToEntry(p: ItemPayload, status: KbEntry['status']): KbEntry {
  return strip({
    id: p.slug, kind: p.kind, title: p.title, body: (p.detail.body as string | null) ?? '', tags: p.tags, status,
    ...fromDetail(p.kind, p.detail),
  });
}
