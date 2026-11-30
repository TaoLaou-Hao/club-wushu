-- 007 : limite d'essais de code d'invitation portée de 5 à 10 échecs par heure et par compte.
-- Idempotent (create or replace). Les droits d'exécution de la fonction sont conservés.
-- Rappel : 80 bits d'entropie par code, donc 10 essais/heure restent sans risque pratique.

create or replace function public.redeem_invite_code(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_role text; v_member uuid; v_hash text; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Connexion requise'; end if;
  if (select role from public.profiles where id = v_uid) <> 'pending' then
    raise exception 'Votre compte a déjà un rôle';
  end if;
  if (select count(*) from private.invite_attempts
      where user_id = v_uid and not success and at > now() - interval '1 hour') >= 10 then
    raise exception 'Trop de tentatives. Réessayez dans une heure.';
  end if;
  v_hash := encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex');
  select id, role, member_id into v_id, v_role, v_member from public.invite_codes
   where code_hash = v_hash and not revoked and expires_at > now() and uses < max_uses
   for update;
  if v_id is null then
    insert into private.invite_attempts (user_id, success) values (v_uid, false);
    perform private.log('invite_failed', 'invite_codes', null);
    return 'invalid';
  end if;
  if v_member is not null then
    if exists (select 1 from public.members where profile_id = v_uid) then
      raise exception 'Votre compte est déjà lié à une fiche. Contactez un administrateur.';
    end if;
    update public.members set profile_id = v_uid
     where id = v_member and profile_id is null and anonymized_at is null;
    if not found then
      insert into private.invite_attempts (user_id, success) values (v_uid, false);
      return 'invalid';
    end if;
  end if;
  update public.invite_codes set uses = uses + 1 where id = v_id;
  update public.profiles set role = v_role where id = v_uid;
  insert into private.invite_attempts (user_id, success) values (v_uid, true);
  perform private.log('invite_redeemed', 'invite_codes', v_id::text,
                      jsonb_build_object('role', v_role, 'fiche_liee', v_member is not null));
  return 'ok';
end $$;
