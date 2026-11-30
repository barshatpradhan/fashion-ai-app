/**
 * Scan scenarios for the matching snapshot (tests/kb/matchingSnapshot.test.ts). The expected results in
 * matching-before.json were recorded from the single-table KB (content/kb/entries.csv, 33 rows) BEFORE the
 * split, so the split must give the same answers for those rows.
 */
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { Confirmed } from '@/lib/domain/types';

const scan = (
  garment_type: string, fabric: string, tags: string[], category: VisionResult['category'] = 'top',
  named_styles: VisionResult['named_styles'] = [],
): VisionResult => ({
  is_garment: true, garment_type, category, parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: fabric, confidence: 0.9, alternatives: [] },
  condition_notes: '', visible_techniques: [], tags, named_styles,
});
const none: Confirmed = { namedStyles: [] };

export const SCENARIOS: { name: string; v: VisionResult; c: Confirmed }[] = [
  { name: 'denim jacket', v: scan('jacket', 'denim', ['pockets', 'buttons', 'long-sleeve'], 'outerwear'), c: none },
  { name: 'button shirt', v: scan('shirt', 'cotton', ['button-down', 'collar', 'long-sleeve']), c: none },
  { name: 'striped oversized shirt', v: scan('shirt', 'cotton', ['stripes', 'oversized']), c: none },
  { name: 'tee', v: scan('t-shirt', 'cotton', ['short-sleeve', 'jersey']), c: none },
  { name: 'graphic tee', v: scan('t-shirt', 'jersey', ['graphic', 'short-sleeve']), c: none },
  { name: 'knit sweater', v: scan('sweater', 'wool', ['knit', 'long-sleeve']), c: none },
  { name: 'cardigan', v: scan('cardigan', 'wool', ['buttons', 'knit']), c: none },
  { name: 'trousers', v: scan('pants', 'cotton', ['relaxed', 'pockets'], 'bottom'), c: none },
  { name: 'jeans', v: scan('jeans', 'denim', ['pockets', 'slim'], 'bottom'), c: none },
  { name: 'polyester blouse', v: scan('blouse', 'polyester', ['ruffles']), c: none },
  { name: 'silk dress (no recipes yet)', v: scan('dress', 'silk', ['sleeveless'], 'dress'), c: none },
  { name: 'unknown type, fabric only', v: scan('kaftan', 'linen', []), c: none },
  { name: 'accessory gets nothing', v: scan('bag', 'leather', ['bag'], 'accessory'), c: none },
  { name: 'breton at 0.9 (history shown)', v: scan('top', 'cotton', ['stripes', 'long-sleeve'], 'top', [{ style: 'breton-stripe', confidence: 0.9 }]), c: none },
  { name: 'breton at 0.8 (history shown)', v: scan('top', 'cotton', ['stripes'], 'top', [{ style: 'breton-stripe', confidence: 0.8 }]), c: none },
  { name: 'tartan at 0.79 (asked)', v: scan('skirt', 'wool', ['plaid'], 'bottom', [{ style: 'tartan', confidence: 0.79 }]), c: none },
  { name: 'tartan at 0.5 (asked)', v: scan('skirt', 'wool', ['plaid'], 'bottom', [{ style: 'tartan', confidence: 0.5 }]), c: none },
  { name: 'tartan at 0.49 (ignored)', v: scan('skirt', 'wool', ['plaid'], 'bottom', [{ style: 'tartan', confidence: 0.49 }]), c: none },
  { name: 'tartan at 0.6 confirmed', v: scan('skirt', 'wool', ['plaid'], 'bottom', [{ style: 'tartan', confidence: 0.6 }]), c: { namedStyles: ['tartan'] } },
  { name: 'paisley at 0.95 rejected', v: scan('shirt', 'cotton', ['floral'], 'top', [{ style: 'paisley', confidence: 0.95 }]), c: { namedStyles: [], rejectedStyles: ['paisley'] } },
  { name: 'two styles', v: scan('shirt', 'silk', [], 'top', [{ style: 'paisley', confidence: 0.85 }, { style: 'ikat', confidence: 0.6 }]), c: none },
  { name: 'corrected fabric and type', v: scan('shirt', 'cotton', ['long-sleeve']), c: { namedStyles: [], fabric: 'denim', garmentType: 'jacket' } },
  { name: 'houndstooth blazer', v: scan('blazer', 'wool', ['buttons'], 'outerwear', [{ style: 'houndstooth' as VisionResult['named_styles'][number]['style'], confidence: 0.88 }] /* a Named Style when recorded; a pattern tag since 2026-11-30 */), c: none },
  { name: 'peter pan collar blouse', v: scan('blouse', 'cotton', ['collar'], 'top', [{ style: 'peter-pan-collar', confidence: 0.82 }]), c: none },
  { name: 'kimono sleeve jacket', v: scan('jacket', 'silk', [], 'outerwear', [{ style: 'kimono-sleeve', confidence: 0.7 }]), c: none },
];

/** The ids of the 33 rows that existed before the split (their matching must not change). */
export const ORIGINAL_SLUGS = [
  'history-breton-stripe', 'history-paisley', 'history-kimono-sleeve', 'history-aloha-print', 'history-tartan',
  'history-ikat', 'history-houndstooth', 'history-peter-pan-collar',
  'fabric-cotton', 'fabric-denim', 'fabric-wool', 'fabric-knit', 'fabric-polyester',
  'redesign-denim-jacket-sashiko', 'redesign-denim-jacket-cropped', 'redesign-denim-jacket-vest', 'redesign-denim-back-panel',
  'redesign-shirt-knotted-hem', 'redesign-shirt-band-collar', 'redesign-shirt-cropped-boxy', 'redesign-shirt-short-sleeve',
  'redesign-tee-tote', 'redesign-tee-cropped', 'redesign-tee-tank', 'redesign-tee-applique',
  'redesign-sweater-darn', 'redesign-sweater-cardigan', 'redesign-sweater-cropped', 'redesign-sweater-felted-tote',
  'redesign-trousers-shorts', 'redesign-jeans-knee-patch', 'redesign-trousers-taper', 'redesign-jeans-skirt',
];
