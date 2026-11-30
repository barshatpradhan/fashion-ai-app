/** POST /api/account/delete: a signed-in account deletes itself, and only itself. */
import { AI_BUCKET, PHOTO_BUCKET } from '@/lib/db/buckets';

/** The user's folder is emptied in both: their own photos and the AI images made for them. */
export const ACCOUNT_BUCKETS = [PHOTO_BUCKET, AI_BUCKET] as const;

export interface DeleteAccountRepo {
  isDemo(userId: string): Promise<boolean>;
  /** Names of the files directly under `<prefix>/` in `bucket`, one page at a time. */
  listObjects(bucket: string, prefix: string, offset: number, limit: number): Promise<string[]>;
  removeObjects(bucket: string, paths: string[]): Promise<void>;
  /** Deletes the auth user; profiles, scans, garments, outfits and activity cascade. */
  deleteUser(userId: string): Promise<void>;
}

export type DeleteAccountResult =
  | { status: 200; body: { deleted: true } }
  | { status: 400 | 403; body: { error: string } };

const PAGE = 100;

/**
 * The target is always the session user: a body that names anyone (userId, id, email) is refused rather
 * than ignored. Files go first, so a failure leaves the account in place for a retry instead of orphaning
 * photos with no owner to delete them.
 */
export async function runDeleteAccount(
  user: { id: string; is_anonymous?: boolean }, input: unknown, repo: DeleteAccountRepo,
): Promise<DeleteAccountResult> {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  if (body && Object.keys(body).some((k) => k !== 'confirm')) return { status: 403, body: { error: 'forbidden' } };
  if (!body || body.confirm !== 'DELETE') return { status: 400, body: { error: 'confirm_required' } };
  if (user.is_anonymous) return { status: 403, body: { error: 'account_required' } };
  if (await repo.isDemo(user.id)) return { status: 403, body: { error: 'demo_protected' } };

  for (const bucket of ACCOUNT_BUCKETS) {
    const paths: string[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const names = await repo.listObjects(bucket, user.id, offset, PAGE);
      paths.push(...names.map((n) => `${user.id}/${n}`));
      if (names.length < PAGE) break;
    }
    for (let i = 0; i < paths.length; i += PAGE) await repo.removeObjects(bucket, paths.slice(i, i + PAGE));
  }

  await repo.deleteUser(user.id);
  return { status: 200, body: { deleted: true } };
}
