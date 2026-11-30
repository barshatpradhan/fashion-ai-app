import 'server-only';
/**
 * GET /api/closet/concepts: every Concept image the AI generated for this user, once each. Read-only; no AI
 * calls. Sources (0011+ schema): ai_outputs rows of kind 'concept_image' (the guides' Concepts, kept as
 * history) and closet pieces whose picture is a Concept (made-this pieces). Images live in the ai-images
 * bucket; only paths in the user's own folder are ever signed.
 */
import { adminClient } from '@/lib/db/admin';
import { byBucket } from '@/lib/db/buckets';
import { conceptSectionFor, type ConceptCard } from '@/lib/ui/concepts';

const SIGNED_URL_TTL_S = 60 * 10;

export type ConceptOutputRow = { imagePath: string; scanId: string | null; kbEntryId: string | null; createdAt: string };
export type ConceptGarmentRow = {
  imagePath: string; scanId: string | null; recipeId: string | null; name: string | null;
  category: 'clothing' | 'accessory'; tags: string[]; createdAt: string;
};
export type RecipeInfo = { title: string; result: string | null };

export interface ConceptRepo {
  listConceptOutputs(userId: string): Promise<ConceptOutputRow[]>;
  listConceptGarments(userId: string): Promise<ConceptGarmentRow[]>;
  recipes(ids: string[]): Promise<Record<string, RecipeInfo | undefined>>;
  signedUrls(paths: string[]): Promise<Record<string, string>>;
}

const owned = (userId: string, p: string) => p.startsWith(`${userId}/`) && !p.includes('..') && !p.includes('\\');
const newer = (a: string, b: string) => (a.localeCompare(b) >= 0 ? a : b);

type Draft = {
  path: string; createdAt: string; scanId: string | null; recipeId: string | null;
  category: 'clothing' | 'accessory'; name: string | null; tags: string[];
};

export async function loadConcepts(userId: string, repo: ConceptRepo): Promise<{ status: 200; body: { concepts: ConceptCard[] } }> {
  const [outputs, garments] = await Promise.all([repo.listConceptOutputs(userId), repo.listConceptGarments(userId)]);

  // One card per image path: a Concept redrawn at the same path, or shown on a made-this piece, is one image.
  const byPath = new Map<string, Draft>();
  const add = (d: Draft) => {
    if (!owned(userId, d.path)) return;
    const cur = byPath.get(d.path);
    if (!cur) { byPath.set(d.path, d); return; }
    byPath.set(d.path, {
      ...cur, createdAt: newer(cur.createdAt, d.createdAt),
      scanId: cur.scanId ?? d.scanId, recipeId: cur.recipeId ?? d.recipeId,
      category: cur.category === 'accessory' || d.category === 'accessory' ? 'accessory' : 'clothing',
      name: cur.name ?? d.name, tags: cur.tags.length ? cur.tags : d.tags,
    });
  };
  for (const o of outputs) add({ path: o.imagePath, createdAt: o.createdAt, scanId: o.scanId, recipeId: o.kbEntryId, category: 'clothing', name: null, tags: [] });
  for (const g of garments) add({ path: g.imagePath, createdAt: g.createdAt, scanId: g.scanId, recipeId: g.recipeId, category: g.category, name: g.name, tags: g.tags });
  if (!byPath.size) return { status: 200, body: { concepts: [] } };

  const drafts = [...byPath.values()];
  const recipeIds = [...new Set(drafts.map((d) => d.recipeId).filter((id): id is string => !!id))];
  const [recipes, urls] = await Promise.all([
    recipeIds.length ? repo.recipes(recipeIds) : Promise.resolve({} as Record<string, RecipeInfo | undefined>),
    repo.signedUrls(drafts.map((d) => d.path)),
  ]);

  const concepts: ConceptCard[] = [];
  for (const d of drafts) {
    const imageUrl = urls[d.path];
    if (!imageUrl) continue; // the file is gone: no broken card
    const recipe = d.recipeId ? recipes[d.recipeId] : undefined;
    const title = recipe?.title ?? d.name ?? 'Concept';
    concepts.push({
      id: d.path.split('/').pop()!.replace(/\.png$/, ''),
      imageUrl, title, createdAt: d.createdAt,
      guideHref: d.scanId && d.recipeId ? `/guide/${encodeURIComponent(d.scanId)}/${encodeURIComponent(d.recipeId)}` : null,
      // The finished piece decides the section: the recipe's result line and title, else the piece's name and tags.
      section: conceptSectionFor(d.category, [recipe?.result, recipe?.title, d.name, ...d.tags].filter(Boolean).join('. ')),
    });
  }
  concepts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { status: 200, body: { concepts } };
}

export function supabaseConceptRepo(): ConceptRepo {
  const db = adminClient();
  return {
    async listConceptOutputs(userId) {
      const { data, error } = await db.from('ai_outputs').select('image_path, scan_id, kb_entry_id, created_at')
        .eq('user_id', userId).eq('kind', 'concept_image').not('image_path', 'is', null);
      if (error) throw error;
      return (data ?? []).map((r) => ({
        imagePath: r.image_path as string, scanId: (r.scan_id as string | null) ?? null,
        kbEntryId: (r.kb_entry_id as string | null) ?? null, createdAt: r.created_at as string,
      }));
    },
    async listConceptGarments(userId) {
      const { data, error } = await db.from('garments').select('cutout_path, scan_id, recipe_id, name, category, tags, created_at')
        .eq('user_id', userId).eq('image_kind', 'concept').not('cutout_path', 'is', null);
      if (error) throw error;
      return (data ?? []).map((r) => ({
        imagePath: r.cutout_path as string, scanId: (r.scan_id as string | null) ?? null, recipeId: (r.recipe_id as string | null) ?? null,
        name: (r.name as string | null) ?? null, category: r.category as 'clothing' | 'accessory', tags: (r.tags as string[] | null) ?? [],
        createdAt: r.created_at as string,
      }));
    },
    async recipes(ids) {
      const { data, error } = await db.from('kb_items').select('id, title, recipe:kb_recipes(result)').in('id', ids);
      if (error) throw error;
      const out: Record<string, RecipeInfo> = {};
      for (const r of data ?? []) {
        const rec = (Array.isArray(r.recipe) ? r.recipe[0] : r.recipe) as { result?: string | null } | null;
        out[r.id as string] = { title: r.title as string, result: rec?.result ?? null };
      }
      return out;
    },
    async signedUrls(paths) {
      const out: Record<string, string> = {};
      for (const [bucket, group] of byBucket(paths)) {
        const { data, error } = await db.storage.from(bucket).createSignedUrls(group, SIGNED_URL_TTL_S);
        if (error) throw error;
        for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl;
      }
      return out;
    },
  };
}
