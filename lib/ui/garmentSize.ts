/**
 * Typical real size of a garment laid flat (adult, centimetres): length h, width w. The closet room draws every
 * piece at one shared scale (px per cm), so pieces keep realistic proportions to each other on the rail, the
 * shelf and the shoe shelf, instead of each being stretched to fill the same box. Rough averages, not a fit.
 */
export type RealSize = { w: number; h: number };

const RULES: [RegExp, RealSize][] = [
  // one-pieces and long outerwear
  [/\b(jumpsuit|overalls?|boiler ?suit)\b/i, { w: 50, h: 140 }],
  [/\b(gown|maxi)\b/i, { w: 52, h: 135 }],
  [/\b(dress)\b/i, { w: 50, h: 100 }],
  [/\b(playsuit|romper)\b/i, { w: 50, h: 85 }],
  [/\b(coat|parka|trench|overcoat)\b/i, { w: 60, h: 100 }],
  // bottoms
  [/\b(jeans|trousers?|pants|chinos|leggings|joggers)\b/i, { w: 44, h: 105 }],
  [/\b(culottes)\b/i, { w: 55, h: 75 }],
  [/\b(skirt)\b/i, { w: 48, h: 60 }],
  [/\b(shorts)\b/i, { w: 54, h: 50 }],
  // shoes (side-on, one shoe)
  [/\b(boots?)\b/i, { w: 30, h: 28 }],
  [/\b(shoes?|sneakers?|trainers?|sandals?|loafers?|heels?|flats|mules?)\b/i, { w: 30, h: 12 }],
  // accessories
  [/\b(bags?|totes?|backpack)\b/i, { w: 40, h: 36 }],
  [/\b(pouch|clutch|purse|wallet)\b/i, { w: 25, h: 15 }],
  [/\b(scarf|scarves|shawl)\b/i, { w: 30, h: 50 }],
  [/\b(hats?|beanie|caps?|beret)\b/i, { w: 30, h: 18 }],
  [/\b(belts?)\b/i, { w: 30, h: 12 }],
  [/\b(gloves?|mittens?)\b/i, { w: 12, h: 24 }],
  [/\b(ties?|bow ?tie)\b/i, { w: 10, h: 40 }],
  // outerwear and tops
  [/\b(blazer|jacket|bomber|denim jacket)\b/i, { w: 58, h: 70 }],
  [/\b(hoodie|sweatshirt|sweater|jumper|pullover|cardigan)\b/i, { w: 58, h: 68 }],
  [/\b(vest|gilet|waistcoat)\b/i, { w: 50, h: 62 }],
  [/\b(t-?shirts?|tees?)\b/i, { w: 52, h: 70 }], // before "shirt", which "t-shirt" also contains
  [/\b(shirt|button-down|blouse)\b/i, { w: 55, h: 75 }],
  [/\b(tank|camisole|cami)\b/i, { w: 44, h: 62 }],
];

const TOP: RealSize = { w: 52, h: 70 }; // a t-shirt: the default for an unnamed top
const ACCESSORY: RealSize = { w: 30, h: 25 };

export function realSize(category: 'clothing' | 'accessory', text: string): RealSize {
  for (const [re, size] of RULES) if (re.test(text)) return size;
  return category === 'accessory' ? ACCESSORY : TOP;
}
