/** Fixed vocabulary: scan tags and knowledge-base entry tags must line up. */
export const NAMED_STYLES = [
  'breton-stripe',
  'paisley',
  'kimono-sleeve',
  'aloha-print',
  'tartan',
  'ikat',
  'peter-pan-collar',
  // Added 2026-11-30 with sourced history rows (content/kb/history.csv); each source was opened and checked.
  'seersucker',
  'fair-isle',
  'aran',
  'toile-de-jouy',
] as const satisfies readonly string[];

/**
 * What the cloth is made OF (fibre). The care label is the reliable source; a photo gives a best guess.
 * Split from FABRICS on 2026-11-30 (docs/superpowers/specs/2026-11-30-fabric-recognition-design.md): every one of the
 * old 20 words lives in exactly one of FIBRES / FABRICS, so stored values stay valid.
 */
export const FIBRES = [
  'cotton', 'linen', 'silk', 'wool', 'cashmere', 'alpaca', 'mohair', 'hemp', 'polyester', 'polyester blend',
  'nylon', 'acrylic', 'viscose', 'rayon', 'lyocell', 'modal', 'elastane', 'leather',
] as const satisfies readonly string[];

/** How the cloth is MADE (weave, knit or finish). Names checked against Wikidata's textile list; common, ownable fabrics. */
export const FABRICS = [
  'denim', 'chiffon', 'satin', 'knit', 'velvet', 'corduroy', 'fleece', 'jersey', 'tweed',
  'chambray', 'oxford', 'poplin', 'twill', 'gabardine', 'flannel', 'canvas', 'muslin', 'voile', 'organza',
  'georgette', 'crepe', 'taffeta', 'tulle', 'lace', 'mesh', 'madras', 'terry', 'bouclé', 'cable knit',
  'rib knit', 'french terry', 'sateen', 'broadcloth', 'herringbone', 'velour', 'suede', 'chenille', 'quilted',
  'ripstop', 'jacquard', 'brocade', 'damask', 'eyelet', 'crochet', 'felt', 'scuba', 'sherpa',
] as const satisfies readonly string[];

/** Knitted fabrics: soft, stretchy and drapey alike, so recipes treat them as one family (owner's guide, 2026-12-01). */
export const KNIT_FABRICS: readonly string[] = [
  'jersey', 'knit', 'rib knit', 'cable knit', 'french terry', 'terry', 'fleece', 'scuba', 'velour', 'sherpa',
] satisfies readonly (typeof FABRICS)[number][];

/**
 * The part of a garment a recipe changes (owner, 2026-12-01: masked Concept editing redraws only that part). 'whole' is a
 * recipe that remakes the garment; 'hem', 'lower' and 'upper' are bands of the garment's outline; the rest are found by
 * name in the photo.
 */
export const EDIT_AREAS = [
  'whole', 'sleeves', 'cuffs', 'collar', 'neckline', 'hood', 'pockets', 'buttons', 'waistband', 'knees', 'elbows', 'hem',
  'lower', 'upper',
] as const;
export type EditArea = (typeof EDIT_AREAS)[number];

/** Every fibre and fabric word: what a single stored "fabric" value could hold before the split. */
export const MATERIALS: readonly string[] = [...FIBRES, ...FABRICS];

export const GARMENT_TYPES = [
  'shirt', 'button-down', 't-shirt', 'blouse', 'sweater', 'cardigan', 'hoodie',
  'tank-top', 'jacket', 'blazer', 'coat', 'vest', 'dress', 'skirt', 'pants',
  'jeans', 'shorts', 'jumpsuit', 'scarf', 'bag', 'belt', 'hat',
] as const satisfies readonly string[];

// houndstooth: a pattern tag only. It was a Named Style until 2026-11-30, when its history row was dropped
// (no second independent source could be verified).
export const PATTERNS = ['stripes', 'checks', 'plaid', 'floral', 'solid', 'polka-dot', 'graphic', 'animal-print', 'houndstooth'] as const;

/**
 * Patterns with their own sourced history row in history.csv (owner, 2026-12-01). Unlike a Named Style, a pattern is
 * a plain tag the scan reads directly, so its history shows whenever the scan carries it.
 */
export const HISTORY_PATTERNS = ['polka-dot', 'floral', 'animal-print'] as const satisfies readonly (typeof PATTERNS)[number][];

/** What a history row's named_style may be: a Named Style or one of the history patterns. */
export const HISTORY_SUBJECTS: readonly string[] = [...NAMED_STYLES, ...HISTORY_PATTERNS];

const FITS = ['oversized', 'slim', 'relaxed', 'cropped', 'fitted', 'wide-leg'] as const;

const DETAILS = [
  'collar', 'point-collar', 'mandarin-collar', 'long-sleeve', 'short-sleeve',
  'sleeveless', 'buttons', 'zipper', 'pockets', 'pleats', 'ruffles', 'embroidery',
] as const;

/**
 * Accessory words beyond the garment types (scarf, bag, belt and hat are already there), so an accessory added to the
 * closet keeps what it is as a tag: that places it on the figure and names it for the cut-out (owner, 2026-12-01).
 */
export const ACCESSORY_TAGS = [
  'shoes', 'boots', 'sneakers', 'sandals', 'heels', 'earrings', 'necklace', 'bracelet', 'ring', 'watch',
  'sunglasses', 'gloves',
] as const satisfies readonly string[];

export const GENERIC_TAGS: readonly string[] = [
  ...GARMENT_TYPES, ...FIBRES, ...FABRICS, ...PATTERNS, ...FITS, ...DETAILS, ...ACCESSORY_TAGS,
];
