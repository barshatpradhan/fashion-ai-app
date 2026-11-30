-- Scan output is for accounts only. A guest (anonymous session) may upload a photo; /api/analyze runs nothing
-- for them. As a backstop, guests also cannot read what
-- the scan found, its matches, corrections or guides until they sign up. Sign-up converts the guest in
-- place, so the same rows become readable at once. /api/analyze, /api/guide, /api/correct and /api/render
-- apply the same rule on the server; these policies close the direct-API route around them.
create or replace function public.is_account()
returns boolean
language sql
stable
as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false $$;

drop policy if exists scans_select_own on public.scans;
create policy scans_select_own on public.scans
  for select to authenticated using (user_id = auth.uid() and public.is_account());

drop policy if exists corrections_select_own on public.corrections;
create policy corrections_select_own on public.corrections
  for select to authenticated
  using (public.is_account() and exists (select 1 from public.scans s where s.id = corrections.scan_id and s.user_id = auth.uid()));

drop policy if exists scan_matches_select_own on public.scan_matches;
create policy scan_matches_select_own on public.scan_matches
  for select to authenticated
  using (public.is_account() and exists (select 1 from public.scans s where s.id = scan_matches.scan_id and s.user_id = auth.uid()));

drop policy if exists guides_select_own on public.guides;
create policy guides_select_own on public.guides
  for select to authenticated
  using (public.is_account() and exists (select 1 from public.scans s where s.id = guides.scan_id and s.user_id = auth.uid()));

notify pgrst, 'reload schema';
