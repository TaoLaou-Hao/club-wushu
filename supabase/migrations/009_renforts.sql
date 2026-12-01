-- 009 : renforts. Une séance garde UN intervenant principal (sessions.instructor_id, responsable,
-- seul pris en compte pour « cours à pourvoir » et les notifications) et peut avoir des renforts.
-- Un renfort doit être habilité sur le cours ; il a déjà, comme tout habilité, le droit de pointer
-- et de remplir le compte rendu (can_manage_session inchangée). Idempotent.

create table if not exists public.session_helpers (
  session_id uuid not null references public.sessions(id) on delete cascade,
  member_id  uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  primary key (session_id, member_id)
);
create index if not exists session_helpers_member_idx on public.session_helpers(member_id);

alter table public.session_helpers enable row level security;
revoke all on public.session_helpers from public, anon, authenticated;
grant select, insert, delete on public.session_helpers to authenticated;

drop policy if exists sh_select on public.session_helpers;
create policy sh_select on public.session_helpers for select to authenticated using (public.is_staff());
drop policy if exists sh_insert on public.session_helpers;
create policy sh_insert on public.session_helpers for insert to authenticated
  with check (public.can_manage_session(session_id));
drop policy if exists sh_delete on public.session_helpers;
create policy sh_delete on public.session_helpers for delete to authenticated
  using (public.can_manage_session(session_id));

-- Garde : renfort habilité sur le cours, différent du principal, fiche non anonymisée
create or replace function private.guard_session_helper()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_course uuid; v_principal uuid;
begin
  select course_id, instructor_id into v_course, v_principal from public.sessions where id = new.session_id;
  if not exists (select 1 from public.course_instructors where course_id = v_course and member_id = new.member_id) then
    raise exception 'Cette personne n''est pas habilitée à enseigner ce cours';
  end if;
  if v_principal = new.member_id then
    raise exception 'Cette personne est déjà l''intervenant principal';
  end if;
  if exists (select 1 from public.members where id = new.member_id and anonymized_at is not null) then
    raise exception 'Fiche anonymisée';
  end if;
  return new;
end $$;
drop trigger if exists guard_session_helper on public.session_helpers;
create trigger guard_session_helper before insert on public.session_helpers
  for each row execute function private.guard_session_helper();

-- Si un renfort devient principal, il quitte la liste des renforts
create or replace function private.session_principal_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.instructor_id is not null and new.instructor_id is distinct from old.instructor_id then
    delete from public.session_helpers where session_id = new.id and member_id = new.instructor_id;
  end if;
  return null;
end $$;
revoke all on function private.session_principal_cleanup() from public, anon, authenticated;
drop trigger if exists session_principal_cleanup on public.sessions;
create trigger session_principal_cleanup after update of instructor_id on public.sessions
  for each row execute function private.session_principal_cleanup();

drop trigger if exists audit on public.session_helpers;
create trigger audit after insert or update or delete on public.session_helpers
  for each row execute function private.audit_trigger('session_id','member_id');
