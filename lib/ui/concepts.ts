/** The closet's "AI concepts" view: every Concept image the AI made for this user, as cards (client-safe). */
import { slotFor } from '@/lib/domain/slots';

export type ConceptSection = 'tops' | 'bottoms' | 'accessories';
export type ConceptCard = {
  /** Stable per image (its storage path's file name). */
  id: string;
  imageUrl: string;
  /** The recipe's title, e.g. "Sashiko-mended denim jacket"; a made-this piece's name otherwise. */
  title: string;
  createdAt: string;
  /** The guide that made it, when known. */
  guideHref: string | null;
  section: ConceptSection;
};
export type ConceptGroup = { key: ConceptSection; title: string; empty: string; cards: ConceptCard[] };

const GROUPS: Omit<ConceptGroup, 'cards'>[] = [
  { key: 'tops', title: 'Tops', empty: 'No tops yet. Remake a top to see its concept here.' },
  { key: 'bottoms', title: 'Bottoms', empty: 'No bottoms yet. Remake trousers, shorts or a skirt to see its concept here.' },
  { key: 'accessories', title: 'Accessories', empty: 'No accessories yet. Make a bag, scarf or hat from a garment to see its concept here.' },
];

/** What a Concept shows is the FINISHED piece: a tote made from jeans is a bag. slotFor has no accessory words for clothing. */
const MADE_INTO_ACCESSORY = /\b(bags?|totes?|pouch|scarf|scarves|belts?|hats?|beanie|caps?|headband|scrunchie|hair tie)\b/i;

/**
 * Tops = top, outer and one-piece slots; Bottoms = bottom; Accessories = accessory and shoes.
 * `text` should describe the finished piece (the recipe's result line and title).
 */
export function conceptSectionFor(category: 'clothing' | 'accessory', text: string): ConceptSection {
  if (category === 'accessory' || MADE_INTO_ACCESSORY.test(text)) return 'accessories';
  const slot = slotFor('clothing', text);
  if (slot === 'bottom') return 'bottoms';
  if (slot === 'shoes') return 'accessories';
  return 'tops';
}

/** Always the three sections, in order (empty ones included); newest first inside each. */
export function groupConcepts(cards: ConceptCard[]): ConceptGroup[] {
  return GROUPS.map((g) => ({
    ...g,
    cards: cards.filter((c) => c.section === g.key).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }));
}
