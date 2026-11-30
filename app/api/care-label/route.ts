import { NextResponse } from 'next/server';
import { serverClient } from '@/lib/db/server';
import { SCAN_ERRORS, isGuest } from '@/lib/db/scans';
import { runCareLabel, defaultCareLabelDeps } from '@/lib/db/careLabel';

/** AI call inside: allow up to 60 s on the host (the AI timeouts stay shorter). */
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const supabase = await serverClient();
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return NextResponse.json({ error: SCAN_ERRORS.unauthorized }, { status: 401 });
    // Accounts only: a guest's label is never read (no AI call).
    if (isGuest(data.user)) return NextResponse.json({ error: SCAN_ERRORS.accountRequired }, { status: 403 });

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return NextResponse.json({ error: SCAN_ERRORS.badRequest }, { status: 400 });
    }
    const result = await runCareLabel(data.user.id, input, defaultCareLabelDeps());
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('care label failed', err);
    return NextResponse.json({ error: SCAN_ERRORS.serverError }, { status: 500 });
  }
}
