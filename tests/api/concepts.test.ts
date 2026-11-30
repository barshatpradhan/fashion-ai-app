import { describe, it, expect, vi } from 'vitest';
import { loadConcepts, type ConceptRepo } from '@/lib/db/concepts';

const U = 'user-1';
function repo(over: Partial<ConceptRepo> = {}): ConceptRepo {
  return {
    listConceptOutputs: vi.fn(async () => [
      { imagePath: `${U}/concept-s1-r1.png`, scanId: 's1', kbEntryId: 'r1', createdAt: '2026-11-28T10:00:00Z' },
      // The same Concept drawn again (same path): one card, newest date.
      { imagePath: `${U}/concept-s1-r1.png`, scanId: 's1', kbEntryId: 'r1', createdAt: '2026-11-29T10:00:00Z' },
      { imagePath: `${U}/concept-s2-r2.png`, scanId: 's2', kbEntryId: 'r2', createdAt: '2026-11-27T10:00:00Z' },
      // Not in the user's folder: never shown, even if a row points at it.
      { imagePath: 'someone-else/concept-s9-r9.png', scanId: 's9', kbEntryId: 'r9', createdAt: '2026-11-29T11:00:00Z' },
    ]),
    listConceptGarments: vi.fn(async () => [
      // A made-this piece shown with the same Concept as its guide: deduped with it.
      { imagePath: `${U}/concept-s1-r1.png`, scanId: 's1', recipeId: 'r1', name: 'Cropped jacket', category: 'clothing' as const, tags: ['jacket'], createdAt: '2026-11-29T12:00:00Z' },
      // A made-this accessory with its own Concept and no guide link.
      { imagePath: `${U}/concept-s3-r3.png`, scanId: null, recipeId: null, name: 'Denim tote', category: 'accessory' as const, tags: ['bag'], createdAt: '2026-11-26T10:00:00Z' },
    ]),
    recipes: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {
      r1: { title: 'Cropped denim jacket', result: 'The same denim jacket shortened to the waist.' },
      r2: { title: 'Jeans into a skirt', result: 'A straight knee-length skirt.' },
      r9: { title: 'X', result: 'X' },
    }[id]]))),
    signedUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://signed/${p}`]))),
    ...over,
  };
}

describe('loadConcepts (GET /api/closet/concepts)', () => {
  it('every Concept image the AI made for this user, once each, with title, date, section and guide link', async () => {
    const { body } = await loadConcepts(U, repo());
    expect(body.concepts.map((c) => c.title)).toEqual(['Cropped denim jacket', 'Jeans into a skirt', 'Denim tote']);
    const jacket = body.concepts[0];
    expect(jacket).toMatchObject({
      imageUrl: `https://signed/${U}/concept-s1-r1.png`, guideHref: '/guide/s1/r1', section: 'tops', createdAt: '2026-11-29T12:00:00Z',
    });
    expect(body.concepts[1]).toMatchObject({ section: 'bottoms', guideHref: '/guide/s2/r2' });
    expect(body.concepts[2]).toMatchObject({ section: 'accessories', guideHref: null });
  });

  it('never returns an image outside the user\'s own folder, and never signs one', async () => {
    const r = repo();
    const { body } = await loadConcepts(U, r);
    expect(body.concepts.some((c) => c.imageUrl.includes('someone-else'))).toBe(false);
    const signed = (r.signedUrls as ReturnType<typeof vi.fn>).mock.calls[0][0] as string[];
    expect(signed.every((p) => p.startsWith(`${U}/`))).toBe(true);
    expect(r.listConceptOutputs).toHaveBeenCalledWith(U);
    expect(r.listConceptGarments).toHaveBeenCalledWith(U);
  });

  it('drops a Concept whose image cannot be signed (deleted file) instead of showing a broken card', async () => {
    const { body } = await loadConcepts(U, repo({ signedUrls: vi.fn(async () => ({ [`${U}/concept-s2-r2.png`]: 'https://signed/ok' })) }));
    expect(body.concepts.map((c) => c.title)).toEqual(['Jeans into a skirt']);
  });

  it('an empty closet gives an empty list without signing anything', async () => {
    const r = repo({ listConceptOutputs: vi.fn(async () => []), listConceptGarments: vi.fn(async () => []) });
    expect((await loadConcepts(U, r)).body.concepts).toEqual([]);
    expect(r.signedUrls).not.toHaveBeenCalled();
  });
});
