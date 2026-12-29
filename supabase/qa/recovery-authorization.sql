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

-- Enforce the learner's module sequence at the database boundary too.
-- The SECURITY DEFINER helper reads only this user's prerequisite rows and
-- avoids recursive RLS evaluation while the progress policy is checked.
create or replace function hella_private.can_complete_module(p_user_id uuid,p_module_id text)
returns boolean language sql stable security definer set search_path='' as $fn$
  select coalesce(p_user_id=auth.uid() and case p_module_id
    when 'module-00' then true
    when 'module-01' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
    when 'module-02' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
    when 'module-03' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-02' and p.completed)
    when 'module-04' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-02' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-03' and p.completed)
    when 'module-05' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-02' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-03' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-04' and p.completed)
    when 'module-06' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-02' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-03' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-04' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-05' and p.completed)
    when 'module-bonus' then exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-00' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-01' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-02' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-03' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-04' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-05' and p.completed)
      and exists(select 1 from public.progress p where p.user_id=p_user_id and p.module_id='module-06' and p.completed)
    else false end,false);
$fn$;
revoke all on function hella_private.can_complete_module(uuid,text) from public, anon;
grant execute on function hella_private.can_complete_module(uuid,text) to authenticated;
drop policy if exists "Course progression prerequisites" on public.progress;
create policy "Course progression prerequisites" on public.progress
as restrictive for insert to authenticated
with check (user_id=auth.uid() and (completed is distinct from true or hella_private.can_complete_module(user_id,module_id)));
drop policy if exists "Course progression prerequisites on update" on public.progress;
create policy "Course progression prerequisites on update" on public.progress
as restrictive for update to authenticated
using (user_id=auth.uid())
with check (user_id=auth.uid() and (completed is distinct from true or hella_private.can_complete_module(user_id,module_id)));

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
