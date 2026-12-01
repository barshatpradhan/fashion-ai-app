import { NextResponse } from 'next/server';
import { serverClient } from '@/lib/db/server';
import { runCutout, CUTOUT_ERRORS, MAX_CUTOUT_BYTES } from '@/lib/ai/cutout';

/** One fal call inside (capped at 11 s); the host limit leaves room for the upload either side. */
export const maxDuration = 30;

/** Body: the prepared photo as raw image/jpeg. Answer: the cut-out as image/png. */
export async function POST(request: Request) {
  try {
    const supabase = await serverClient();
    const { data } = await supabase.auth.getUser();
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > MAX_CUTOUT_BYTES) return NextResponse.json({ error: CUTOUT_ERRORS.tooLarge }, { status: 413 });
    const body = data?.user ? new Uint8Array(await request.arrayBuffer()) : new Uint8Array();
    const r = await runCutout(data?.user ?? null, body, { key: (process.env.FAL_KEY ?? '').trim() });
    if (r.png) {
      return new Response(r.png, { status: 200, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ error: r.error }, { status: r.status });
  } catch (err) {
    console.error('cutout failed', err);
    return NextResponse.json({ error: CUTOUT_ERRORS.failed }, { status: 500 });
  }
}
