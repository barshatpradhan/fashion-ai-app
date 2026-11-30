import { NextResponse } from 'next/server';
import { serverClient } from '@/lib/db/server';
import { SCAN_ERRORS, isGuest } from '@/lib/db/scans';
import { runCorrect, supabaseCorrectionRepo } from '@/lib/db/corrections';

export async function POST(request: Request) {
  try {
    const supabase = await serverClient();
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return NextResponse.json({ error: SCAN_ERRORS.unauthorized }, { status: 401 });
    if (isGuest(data.user)) return NextResponse.json({ error: SCAN_ERRORS.accountRequired }, { status: 403 });

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return NextResponse.json({ error: SCAN_ERRORS.badRequest }, { status: 400 });
    }
    const result = await runCorrect(data.user.id, input, supabaseCorrectionRepo());
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('correct failed', err);
    return NextResponse.json({ error: SCAN_ERRORS.serverError }, { status: 500 });
  }
}
