-- 008 : lier un compte à une fiche = fusion. L'adresse email du compte (auth.users) est copiée
-- dans les coordonnées chiffrées de la fiche si celles-ci n'ont pas d'email. Un email déjà saisi
-- dans la fiche n'est jamais écrasé. Idempotent.
-- À exécuter dans Supabase > SQL Editor (confirmer la boîte « opérations destructrices » si elle s'affiche).

create or replace function private.merge_account_email(p_member_id uuid, p_profile_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select u.email into v_email from auth.users u where u.id = p_profile_id;
  if v_email is null or btrim(v_email) = '' then return; end if;
  if not exists (select 1 from public.members where id = p_member_id and anonymized_at is null) then return; end if;
  insert into private.member_contacts as c (member_id, email_enc, updated_by)
  values (p_member_id, private.enc(v_email), auth.uid())
  on conflict (member_id) do update
    set email_enc = private.enc(v_email), updated_at = now(), updated_by = auth.uid()
    where c.email_enc is null;
  perform private.log('contact_account_merge', 'member_contacts', p_member_id::text);
end $$;
revoke all on function private.merge_account_email(uuid, uuid) from public, anon, authenticated;

create or replace function private.members_link_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is not null and (tg_op = 'INSERT' or old.profile_id is distinct from new.profile_id) then
    perform private.merge_account_email(new.id, new.profile_id);
  end if;
  return null;
end $$;
revoke all on function private.members_link_merge() from public, anon, authenticated;

drop trigger if exists members_link_merge on public.members;
create trigger members_link_merge after insert or update of profile_id on public.members
  for each row execute function private.members_link_merge();

-- Rattrapage : fiches déjà liées à un compte et sans email dans les coordonnées
do $$
declare r record;
begin
  for r in select m.id, m.profile_id from public.members m
            where m.profile_id is not null and m.anonymized_at is null
              and not exists (select 1 from private.member_contacts c where c.member_id = m.id and c.email_enc is not null)
  loop
    perform private.merge_account_email(r.id, r.profile_id);
  end loop;
end $$;
