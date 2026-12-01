/** Where each of the user's own pieces sits in the closet room (client-safe). */
import { slotFor } from '@/lib/domain/slots';
import type { ClosetGarment } from '@/lib/db/closet';

export type RoomSection = 'rail' | 'shelf' | 'shoes';
export type RoomGroup = { key: RoomSection; label: string; pieces: ClosetGarment[] };

const ORDER: RoomSection[] = ['rail', 'shelf', 'shoes'];
export const SECTION_LABEL: Record<RoomSection, string> = { rail: 'Rail', shelf: 'Shelf', shoes: 'Shoes' };

/** Tops, outerwear, one-pieces and bottoms hang on the rail; accessories sit in the cubbies; shoes on their shelf. */
export function sectionFor(g: Pick<ClosetGarment, 'category' | 'name' | 'tags'>): RoomSection {
  const slot = slotFor(g.category, [g.name, ...g.tags].join(' '));
  if (slot === 'shoes') return 'shoes';
  // Every other accessory (hat, earrings, scarf, belt, bag …) sits on the shelf.
  if (g.category === 'accessory') return 'shelf';
  return 'rail';
}

/** The room's sections that have pieces, in a fixed order; pieces keep their given order. */
export function roomSections(garments: ClosetGarment[]): RoomGroup[] {
  return ORDER
    .map((key) => ({ key, label: SECTION_LABEL[key], pieces: garments.filter((g) => sectionFor(g) === key) }))
    .filter((s) => s.pieces.length > 0);
}
