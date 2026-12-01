export type Garment = {
  id: string;
  category: 'clothing' | 'accessory';
  status: 'active' | 'transformed';
  isUpcycled: boolean;
  tags: string[];
  name: string;
  cutoutPath: string;
  imageKind: 'photo' | 'concept';
};

export type StyleProfile = {
  styles: string[];
  avoidColors: string[];
  occasions: string[];
  climate: string;
};

/** Used until onboarding exists (Tier 3). */
export const DEFAULT_STYLE_PROFILE: StyleProfile = {
  styles: [],
  avoidColors: [],
  occasions: ['everyday'],
  climate: 'temperate',
};

export type KbKind = 'history' | 'redesign' | 'fabric' | 'garment';

/**
 * One knowledge-base entry, whichever table it lives in (kb_items plus its kb_recipes / kb_history /
 * kb_fabrics / kb_garments row). Only the fields of its own kind are set.
 */
export type KbEntry = {
  id: string;
  kind: KbKind;
  title: string;
  body: string;
  tags: string[];
  status: 'draft' | 'reviewed';
  // redesign (kb_recipes)
  difficulty?: 'beginner' | 'intermediate' | 'advanced';
  timeEstimate?: string;
  tools?: string[];
  steps?: string[];
  /** What the finished piece looks like. Briefs the Concept image; never shown as a claim. */
  result?: string;
  garmentTypes?: string[];
  /** The part this recipe changes (masked Concept editing); absent means the whole garment. */
  editArea?: string;
  skills?: string[];
  // history (kb_history)
  namedStyle?: string;
  era?: string;
  sources?: { citation: string; url: string; accessed: string }[];
  // fabric (kb_fabrics)
  fabric?: string;
  care?: string;
  sewingTips?: string;
  cuttingTips?: string;
  /** Profile (kb_fabrics, 0015): fabric or fibre, how it is made, sourced history; `recognise` is shared with garments. */
  materialKind?: 'fabric' | 'fibre';
  made?: string;
  history?: string;
  historySources?: { citation: string; url: string; accessed: string }[];
  // garment (kb_garments)
  garmentType?: string;
  parts?: string[];
  construction?: string;
  recognise?: string;
  remakesWell?: string;
  commonFabrics?: string[];
};

/** User-confirmed values from Corrections. */
export type Confirmed = {
  fabric?: string;
  /** The latest user or care-label fibre. */
  fibre?: string;
  garmentType?: string;
  namedStyles: string[];
  /** Styles the user said "no" to: never produce history, never asked again. */
  rejectedStyles?: string[];
};

export type MatchResult = {
  history: KbEntry[];
  recipes: KbEntry[];
  fabricNotes: KbEntry[];
  /** "About this garment": the reviewed garment-knowledge entry for the scanned type, if there is one. */
  garmentNote: KbEntry | null;
  freeRecipeId: string | null;
  styleQuestions: { style: string; confidence: number }[];
};

/** An outfit the Wardrobe OS styled from pieces the user owns. */
export type Look = { name: string; reason: string; garmentIds: string[] };
