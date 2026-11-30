import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(__dirname, '../../supabase/migrations');

// PostgREST caches the schema: a migration that adds columns or replaces an RPC must tell it to reload, or the
// new app version's queries and rpc('save_scan', ...) fail until the cache refreshes. 0007+ all do.
describe('migrations', () => {
  it.each(readdirSync(DIR).filter((f) => f >= '0007' && f.endsWith('.sql')))('%s reloads the PostgREST schema', (file) => {
    expect(readFileSync(path.join(DIR, file), 'utf8')).toMatch(/notify pgrst, 'reload schema';\s*$/);
  });
});
