import { describe, it, expect } from 'vitest';
import { conceptPrompt, needsHighFidelity } from '@/lib/ai/conceptPrompt';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';

// The NY tee as the scan actually stored it (2026-11-24).
const nyTee: VisionResult = {
  is_garment: true, garment_type: 't-shirt', category: 'top', image_quality: 'clear',
  parts: { neckline: 'ribbed crew neck', front: "graphic text print reading 'MANHATTAN NEW YORK NYC'", sleeves: 'short sleeves', hem: 'straight hem' },
  pattern: 'graphic print',
  colors: [{ name: 'cream', hex: 'EFECE1' }, { name: 'teal green', hex: '1C6B64' }, { name: 'white', hex: 'FFFFFF' }],
  fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] },
  condition_notes: '', visible_techniques: [], tags: ['t-shirt', 'graphic', 'short-sleeve', 'cotton'], named_styles: [],
};
const tote: KbEntry = {
  id: 'r-tote', kind: 'redesign', title: 'No-sew T-shirt tote', status: 'reviewed', tags: ['t-shirt'],
  body: 'Turn a T-shirt into a washable shopping tote with knotted fringe at the bottom.',
  result: 'Not a garment any more: a flat, open-top shopping bag made from the T-shirt body. The sleeves are cut away and the neckline scooped so the shoulders form two strap handles.',
};

describe('conceptPrompt', () => {
  const p = conceptPrompt(nyTee, tote, { withPhoto: true });

  it('describes the finished piece from the recipe result line, not the process blurb', () => {
    expect(p).toContain('a flat, open-top shopping bag');
    expect(p).toContain('two strap handles');
  });

  it('names the garment\'s own colours with their hex codes', () => {
    expect(p).toMatch(/cream \(#EFECE1\)/);
    expect(p).toMatch(/teal green \(#1C6B64\)/);
  });

  it('quotes the print the scan read, and says to keep it exactly', () => {
    expect(p).toContain("MANHATTAN NEW YORK NYC");
    expect(p).toMatch(/keep .*print.* exactly/i);
    expect(p).toMatch(/do not (move|redraw|invent)/i);
  });

  it('with the photo: edits this garment; without it: describes it', () => {
    expect(p).toMatch(/the garment in the photo/i);
    const textOnly = conceptPrompt(nyTee, tote, { withPhoto: false });
    expect(textOnly).not.toMatch(/in the photo/i);
    expect(textOnly).toMatch(/cotton t-shirt/i);
  });

  it('asks for a plain product shot: off-white background, no people, no added text', () => {
    expect(p).toMatch(/off-white background/i);
    expect(p).toMatch(/no people/i);
    expect(p).toMatch(/no added text/i);
  });

  it('falls back to the title and blurb when a recipe has no result line', () => {
    const q = conceptPrompt(nyTee, { ...tote, result: undefined }, { withPhoto: true });
    expect(q).toContain('No-sew T-shirt tote');
    expect(q).toContain('washable shopping tote');
  });

  it('a plain garment gets no print instructions it does not need', () => {
    const plain = { ...nyTee, parts: { sleeves: 'long sleeves' }, pattern: 'solid', tags: ['sweater', 'wool'] };
    expect(conceptPrompt(plain, tote, { withPhoto: true })).not.toContain('MANHATTAN');
  });

  it('never mentions shopping links or prices', () => {
    expect(p).not.toMatch(/\$|price|buy|store/i);
  });
});

describe('needsHighFidelity (pay for detail only when there is detail to keep)', () => {
  it('a printed, lettered or patterned garment: yes', () => {
    expect(needsHighFidelity(nyTee)).toBe(true);
    expect(needsHighFidelity({ ...nyTee, parts: {}, pattern: 'stripes', tags: ['stripes'] })).toBe(true);
    expect(needsHighFidelity({ ...nyTee, parts: {}, pattern: 'solid', tags: [], named_styles: [{ style: 'paisley', confidence: 0.9 }] })).toBe(true);
  });
  it('a plain, solid garment: no', () => {
    expect(needsHighFidelity({ ...nyTee, parts: { sleeves: 'long sleeves' }, pattern: 'solid', tags: ['sweater', 'wool'] })).toBe(false);
  });
});

// Owner's guide (2026-12-01): a jersey jumpsuit's Concept came back as a stiff denim-look vest. A remake is made
// only from the garment's own cloth, so the brief names what it started as, keeps the fabric's drape, and forbids
// anything bigger, longer or fuller than the original.
describe('conceptPrompt: a remake uses only the garment\'s own fabric', () => {
  const jumpsuit: VisionResult = {
    ...nyTee, garment_type: 'jumpsuit', parts: { neckline: 'halter neck' }, pattern: 'solid',
    colors: [{ name: 'burgundy', hex: '5A0F1E' }], fabric_guess: { value: 'jersey', confidence: 0.8, alternatives: [] },
    tags: ['jumpsuit', 'jersey', 'sleeveless'],
  };
  const crop: KbEntry = {
    id: 'r-crop', kind: 'redesign', title: 'Jumpsuit to top and trousers', status: 'reviewed', tags: ['jumpsuit'],
    body: 'Cut at the waist.', result: 'Two pieces: a halter top and wide trousers, each with a new waist hem.',
  };
  const p = conceptPrompt(jumpsuit, crop, { withPhoto: true });

  it('names what the piece started as', () => {
    expect(p).toMatch(/from this jersey jumpsuit/i);
  });

  // Owner, 2026-12-01: "most of the part should be [the same fabric], not all of the part".
  it('keeps the piece mostly its own fabric: small additions only, never bigger, longer or fuller', () => {
    expect(p).toMatch(/mostly the fabric already in this jumpsuit/i);
    expect(p).toMatch(/small (patch|additions?)/i);
    expect(p).toMatch(/never longer, wider, fuller or bigger/i);
    expect(p).not.toMatch(/only the fabric already/i);
  });

  it('keeps how the fabric hangs, so a soft knit is not turned stiff and structured', () => {
    expect(p).toMatch(/keep how the jersey hangs and drapes/i);
    expect(p).toMatch(/no stiff structure/i);
  });

  it('a woven fabric is told to keep its own body rather than told it stretches', () => {
    const denim = conceptPrompt({ ...jumpsuit, fabric_guess: { value: 'denim', confidence: 0.8, alternatives: [] } }, crop, { withPhoto: false });
    expect(denim).toMatch(/keep how the denim hangs and drapes/i);
    expect(denim).not.toMatch(/stretch/i);
  });
});

// Owner's screenshots (2026-12-01): jeans came back from the Concept as a denim jacket. A small redesign tells the
// image model the piece stays the same kind of garment; a recipe that makes something else (a tote) says so itself.
describe('conceptPrompt: the garment stays what it is', () => {
  const jeans: VisionResult = { ...nyTee, garment_type: 'jeans', parts: {}, pattern: 'solid', colors: [{ name: 'light blue', hex: '8FA9C4' }],
    fabric_guess: { value: 'denim', confidence: 0.9, alternatives: [] }, tags: ['jeans', 'denim'] };
  const knee: KbEntry = { id: 'r-knee', kind: 'redesign', title: 'Inside knee patch for jeans', status: 'reviewed', tags: ['jeans'],
    garmentTypes: ['jeans', 'pants'], body: 'Patch a hole.', result: 'The same jeans, unchanged in shape, with a patch behind the knee.' };

  it('a small redesign stays jeans, never a jacket or any other garment', () => {
    const p = conceptPrompt(jeans, knee, { withPhoto: true });
    expect(p).toMatch(/still a pair of jeans|still jeans/i);
    expect(p).toMatch(/do not turn it into (a different|another) (kind of )?garment/i);
  });

  it('a recipe that makes something else (a tote) is not told to stay a T-shirt', () => {
    const p = conceptPrompt(nyTee, { ...tote, garmentTypes: ['t-shirt'] }, { withPhoto: true });
    expect(p).not.toMatch(/do not turn it into/i);
  });
});

// Masked editing (owner, 2026-12-01): the brief says only the masked part changes.
describe('conceptPrompt: masked', () => {
  const crop: KbEntry = { id: 'r-short', kind: 'redesign', title: 'Short sleeves', status: 'reviewed', tags: ['t-shirt'],
    garmentTypes: ['t-shirt'], editArea: 'sleeves', body: 'b', result: 'The same tee with the sleeves cut short and hemmed.' };
  it('names the part to change and keeps everything else exactly as it is', () => {
    const p = conceptPrompt(nyTee, crop, { withPhoto: true, masked: 'sleeves' });
    expect(p).toMatch(/only the masked area/i);
    expect(p).toMatch(/sleeves/);
    expect(p).toMatch(/everything outside the masked area stays exactly as it is/i);
  });
});
