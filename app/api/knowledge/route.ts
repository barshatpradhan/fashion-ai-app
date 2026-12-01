import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import { serverClient } from '@/lib/db/server';
import { SCAN_ERRORS } from '@/lib/db/scans';
import { getKnowledge, isKnowledgeSubject } from '@/lib/ai/knowledge';
import { supabaseKnowledgeStore } from '@/lib/db/knowledge';
import { aiModels } from '@/lib/ai/models';

/** Web search inside (capped at 45 s); a stored word answers at once. */
export const maxDuration = 60;

/**
 * GET /api/knowledge?kind=fabric&word=jersey: the AI-written note for a vocabulary word the knowledge base has no
 * reviewed entry for (lib/ai/knowledge.ts). Signed-in users only; the word must be in the vocabulary.
 */
export async function GET(request: Request) {
  try {
    const supabase = await serverClient();
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return NextResponse.json({ error: SCAN_ERRORS.unauthorized }, { status: 401 });
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind') ?? '';
    const word = (url.searchParams.get('word') ?? '').trim().toLowerCase();
    if (!isKnowledgeSubject(kind, word)) return NextResponse.json({ error: SCAN_ERRORS.badRequest }, { status: 400 });
    const key = (process.env.OPENAI_API_KEY ?? '').trim();
    if (!key) return NextResponse.json({ error: 'knowledge_unavailable' }, { status: 503 });
    const note = await getKnowledge({ kind, word }, {
      client: () => new OpenAI({ apiKey: key }), model: aiModels().openaiGuide, store: supabaseKnowledgeStore,
    });
    if (!note) return NextResponse.json({ error: 'knowledge_unavailable' }, { status: 502 });
    return NextResponse.json({ note }, { headers: { 'Cache-Control': 'private, max-age=3600' } });
  } catch (err) {
    console.error('knowledge failed', err);
    return NextResponse.json({ error: SCAN_ERRORS.serverError }, { status: 500 });
  }
}
