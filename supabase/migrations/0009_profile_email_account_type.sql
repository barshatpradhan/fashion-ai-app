-- Email and account type on profiles, so the table alone shows who is who.
--   email:        copied from auth.users by the triggers below (null for guests). Users cannot write it:
--                 profiles has no update policy and PATCH /api/profile accepts only display_name.
--   account_type: 'demo' (seeded by scripts/seed-demo.ts, is_demo = true), 'guest' (anonymous session,
--                 no email) or 'real' (signed-up account). Computed by Postgres, never written by hand.
alter table public.profiles add column if not exists email text;

alter table public.profiles drop column if exists account_type;
alter table public.profiles add column account_type text generated always as (
  case when is_demo then 'demo' when email is null then 'guest' else 'real' end
) stored;

-- New users: create the profile with the email (anonymous users have none).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

-- Email set or changed later (a guest signs up, or an account confirms a new address).
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Backfill existing rows.
update public.profiles p set email = u.email
from auth.users u
where u.id = p.id and p.email is distinct from u.email;

notify pgrst, 'reload schema';
