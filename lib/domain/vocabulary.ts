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

const FITS = ['oversized', 'slim', 'relaxed', 'cropped', 'fitted', 'wide-leg'] as const;

const DETAILS = [
  'collar', 'point-collar', 'mandarin-collar', 'long-sleeve', 'short-sleeve',
  'sleeveless', 'buttons', 'zipper', 'pockets', 'pleats', 'ruffles', 'embroidery',
] as const;

export const GENERIC_TAGS: readonly string[] = [
  ...GARMENT_TYPES, ...FIBRES, ...FABRICS, ...PATTERNS, ...FITS, ...DETAILS,
];
