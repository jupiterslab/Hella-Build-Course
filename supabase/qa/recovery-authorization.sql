-- CANDIDATE ONLY: apply to isolated QA database first, never automatically to hosted production.
-- Password login is the course's existing supported sign-in method.
-- Supabase validates the JWT before PostgREST evaluates auth.jwt().
-- Require password AMR, reject recovery AMR even if another factor appears, and reject anonymous sessions.
begin;
create or replace function hella_private.password_session()
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(
    auth.uid() is not null
    and auth.jwt()->'amr' @> '[{"method":"password"}]'::jsonb
    and not (auth.jwt()->'amr' @> '[{"method":"recovery"}]'::jsonb)
    and coalesce(auth.jwt()->>'is_anonymous','false') = 'false',false
  );
$$;
revoke all on function hella_private.password_session() from public, anon;
grant execute on function hella_private.password_session() to authenticated;
drop policy if exists "Password session required" on public.progress;
create policy "Password session required" on public.progress
as restrictive for all to authenticated
using ((select hella_private.password_session()))
with check ((select hella_private.password_session()));
drop policy if exists "Password session required" on public.worksheets;
create policy "Password session required" on public.worksheets
as restrictive for all to authenticated
using ((select hella_private.password_session()))
with check ((select hella_private.password_session()));
-- Existing staff functions call my_role before returning or modifying privileged information.
-- Retain role semantics and deny non-password/recovery sessions at their shared gate.
create or replace function hella_private.my_role() returns text
language sql stable security definer set search_path='' as $$
  select role from hella_private.staff
  where user_id=auth.uid() and active and hella_private.password_session();
$$;
commit;
