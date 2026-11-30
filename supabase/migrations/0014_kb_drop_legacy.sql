-- Run only after the app version that reads kb_items (0013) is deployed and checked: nothing may still
-- read the kb_entries view. Removes the compatibility view and the old table kept as a backup.
drop view if exists public.kb_entries;
drop table if exists public.kb_entries_legacy;

notify pgrst, 'reload schema';
