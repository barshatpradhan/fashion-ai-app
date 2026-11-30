import { NextResponse } from 'next/server';
import { serverClient } from '@/lib/db/server';
import { SCAN_ERRORS } from '@/lib/db/scans';
import { loadConcepts, supabaseConceptRepo } from '@/lib/db/concepts';

/** Read-only: the signed-in user's own Concept images, for the closet's "AI concepts" view. No AI calls. */
export async function GET() {
  try {
    const supabase = await serverClient();
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return NextResponse.json({ error: SCAN_ERRORS.unauthorized }, { status: 401 });
    const result = await loadConcepts(data.user.id, supabaseConceptRepo());
    return NextResponse.json(result.body, { status: result.status, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('closet concepts load failed', err);
    return NextResponse.json({ error: SCAN_ERRORS.serverError }, { status: 500 });
  }
}
