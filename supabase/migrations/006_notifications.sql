-- Migration 006 : notifications push (PWA) pour les administrateurs.
--  * push_subscriptions : abonnements Web Push d'un compte ADMIN (navigateur/appareil).
--    Seul un admin peut s'abonner (vérifié en base par une garde, pas seulement par RLS),
--    5 abonnements max par compte, aucune modification (on supprime puis on recrée).
--  * Un compte qui quitte le rôle admin perd immédiatement ses abonnements.
--  * notify_digest() : résumé pour l'envoi planifié (worker), exécutable UNIQUEMENT par
--    service_role. Ne contient AUCUNE donnée de membre (ni nom, ni email) : un compteur
--    de comptes en attente, des séances sans intervenant (nom du cours, date, horaire) et
--    les abonnements des admins actifs.
--  * admin_alerts() : même contenu pour le bandeau in-app (admin connecté uniquement).
--  * delete_expired_push_subscription() : le worker (service_role UNIQUEMENT) supprime un
--    abonnement que le service push a déclaré expiré (HTTP 404/410).
--  * apply_retention() : purge aussi les abonnements orphelins ou de plus de 400 jours.
-- Idempotente. À exécuter après schema.sql, 002, 003, 004 et 005.

-- 1. Table des abonnements --------------------------------------------------------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  -- Rempli par défaut avec le compte connecté (le front n'envoie pas profile_id) ;
  -- toute autre valeur est refusée par la garde et la RLS.
  profile_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  -- Endpoint du service push du navigateur (contrainte nommée, voir 1 bis)
  endpoint    text not null unique,
  -- Clés publiques du navigateur (base64url) : p256dh = 65 octets (~87 car.), auth = 16 octets (~22 car.).
  -- Obligatoires : sans elles, aucun message chiffré ne peut être envoyé.
  p256dh      text not null,
  auth        text not null,
  user_agent  text check (char_length(user_agent) <= 160),
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions alter column profile_id set default auth.uid();
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

-- 1 bis. Contraintes (reposées à chaque exécution : idempotent, y compris sur une table
--        créée par une version antérieure de cette migration) ------------------------
-- Endpoint : https, hôte DNS (lettres, chiffres, tirets, points ; dernier label alphabétique,
-- donc ni IP littérale v4/v6 ni identifiants « user:pass@ »), port absent ou 443, puis un chemin.
-- La liste blanche des fournisseurs (FCM, Mozilla, Apple, Microsoft) est appliquée par le worker.
-- Lignes existantes non conformes (clés absentes, endpoint invalide) : supprimées avant de poser
-- les contraintes ; l'admin concerné se réabonne simplement depuis l'application.
alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_check;
alter table public.push_subscriptions drop constraint if exists push_subscriptions_p256dh_check;
alter table public.push_subscriptions drop constraint if exists push_subscriptions_auth_check;
delete from public.push_subscriptions
 where p256dh is null or auth is null
    or not (char_length(endpoint) between 16 and 1024
            and endpoint ~ '^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:443)?/[^[:space:]]*$')
    or not (char_length(p256dh) between 20 and 128 and p256dh ~ '^[A-Za-z0-9_=-]+$')
    or not (char_length(auth) between 8 and 64 and auth ~ '^[A-Za-z0-9_=-]+$');
alter table public.push_subscriptions alter column p256dh set not null;
alter table public.push_subscriptions alter column auth set not null;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_check
  check (char_length(endpoint) between 16 and 1024
         and endpoint ~ '^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:443)?/[^[:space:]]*$');
alter table public.push_subscriptions add constraint push_subscriptions_p256dh_check
  check (char_length(p256dh) between 20 and 128 and p256dh ~ '^[A-Za-z0-9_=-]+$');
alter table public.push_subscriptions add constraint push_subscriptions_auth_check
  check (char_length(auth) between 8 and 64 and auth ~ '^[A-Za-z0-9_=-]+$');

-- 2. Garde à l'insertion : admin uniquement, pour soi-même, 5 abonnements max ------
-- SECURITY INVOKER volontaire : current_user doit refléter l'appelant réel
create or replace function private.guard_push_subscription()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_role text;
begin
  if current_user in ('authenticated','anon') then
    if auth.uid() is null or new.profile_id is distinct from auth.uid() then
      raise exception 'Abonnement possible uniquement pour votre propre compte';
    end if;
  end if;
  -- FOR SHARE : bloque un changement de rôle concurrent jusqu'à la fin de la transaction
  -- (sinon un abonnement pourrait être créé juste après une rétrogradation).
  select role into v_role from public.profiles where id = new.profile_id for share;
  if v_role is distinct from 'admin' then
    raise exception 'Notifications réservées aux administrateurs';
  end if;
  perform pg_advisory_xact_lock(hashtext('club_push_subscriptions'), hashtext(new.profile_id::text));
  if (select count(*) from public.push_subscriptions where profile_id = new.profile_id) >= 5 then
    raise exception 'Nombre maximal d''appareils abonnés atteint (5). Supprimez-en un d''abord.';
  end if;
  new.user_agent := nullif(left(btrim(new.user_agent), 160), '');
  new.created_at := now();
  return new;
end $$;
drop trigger if exists guard_push_subscription on public.push_subscriptions;
create trigger guard_push_subscription before insert on public.push_subscriptions
  for each row execute function private.guard_push_subscription();
revoke all on function private.guard_push_subscription() from public, anon, authenticated;

-- Aucune modification d'un abonnement (même par un rôle privilégié via l'API)
create or replace function private.guard_push_update()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'Un abonnement ne se modifie pas : supprimez-le puis recréez-le';
end $$;
drop trigger if exists guard_push_update on public.push_subscriptions;
create trigger guard_push_update before update on public.push_subscriptions
  for each row execute function private.guard_push_update();
revoke all on function private.guard_push_update() from public, anon, authenticated;

drop trigger if exists audit on public.push_subscriptions;
create trigger audit after insert or delete on public.push_subscriptions
  for each row execute function private.audit_trigger('id');

-- 3. Rétrogradation : un compte qui n'est plus admin perd ses abonnements -----------
-- SECURITY DEFINER volontaire (comme ci_cleanup / instructor_cleanup) : le nettoyage ne doit
-- pas dépendre des droits ni des politiques RLS de l'appelant. En SECURITY INVOKER, un rôle
-- sans BYPASSRLS ferait un DELETE silencieux de 0 ligne (échec « ouvert »). La fonction ne
-- touche que les lignes du profil modifié et n'utilise aucune entrée de l'utilisateur.
create or replace function private.push_role_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and new.role is distinct from 'admin' then
    delete from public.push_subscriptions where profile_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists push_role_cleanup on public.profiles;
create trigger push_role_cleanup after update of role on public.profiles
  for each row execute function private.push_role_cleanup();
revoke all on function private.push_role_cleanup() from public, anon, authenticated;

-- 4. RLS : chaque admin ne voit / crée / supprime que SES abonnements ; pas d'update --
alter table public.push_subscriptions enable row level security;
drop policy if exists push_select on public.push_subscriptions;
drop policy if exists push_insert on public.push_subscriptions;
drop policy if exists push_delete on public.push_subscriptions;
create policy push_select on public.push_subscriptions for select to authenticated
  using (profile_id = auth.uid() and public.is_admin());
create policy push_insert on public.push_subscriptions for insert to authenticated
  with check (profile_id = auth.uid() and public.is_admin());
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (profile_id = auth.uid() and public.is_admin());

revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;

-- 5. Résumé pour l'envoi planifié (service_role uniquement) ------------------------
--    unstaffed : séances prévues sans intervenant à J+1 / J+2 (heure de Paris),
--    level = nombre de jours restants (2 ou 1). Aucune donnée de membre.
create or replace function public.notify_digest()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_pending integer; v_unstaffed jsonb; v_subs jsonb;
begin
  -- Défense en profondeur (en plus des privilèges) : refuse tout appel porteur d'un compte
  if auth.uid() is not null then raise exception 'Accès refusé'; end if;
  select count(*) into v_pending from public.profiles where role = 'pending';
  select coalesce(jsonb_agg(jsonb_build_object(
           'course', c.name, 'date', s.date, 'start_time', s.start_time, 'end_time', s.end_time,
           'level', s.date - v_today)
         order by s.date, s.start_time, c.name), '[]'::jsonb)
    into v_unstaffed
    from public.sessions s join public.courses c on c.id = s.course_id
   where s.status = 'planned' and s.instructor_id is null
     and s.date between v_today + 1 and v_today + 2;
  select coalesce(jsonb_agg(jsonb_build_object(
           'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth, 'profile_id', ps.profile_id)
         order by ps.created_at), '[]'::jsonb)
    into v_subs
    from public.push_subscriptions ps
    join public.profiles p on p.id = ps.profile_id and p.role = 'admin'
   where ps.p256dh is not null and ps.auth is not null;   -- abonnements complets uniquement
  perform private.log('notify_digest', null, null, jsonb_build_object(
    'pending', v_pending, 'seances', jsonb_array_length(v_unstaffed), 'abonnements', jsonb_array_length(v_subs)));
  return jsonb_build_object('generated_at', now(), 'pending_count', v_pending,
                            'unstaffed', v_unstaffed, 'subscriptions', v_subs);
end $$;
revoke all on function public.notify_digest() from public, anon, authenticated;
grant execute on function public.notify_digest() to service_role;

-- 5 bis. Purge d'un abonnement expiré (service_role UNIQUEMENT) ----------------------
--    Appelée par le worker quand le service push répond 404/410 pour cet endpoint exact.
--    Journal : un compteur seulement (ni endpoint, ni clé). Retourne le nombre de lignes supprimées.
create or replace function public.delete_expired_push_subscription(p_endpoint text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0;
begin
  if auth.uid() is not null then raise exception 'Accès refusé'; end if;
  if p_endpoint is null or char_length(p_endpoint) not between 16 and 1024 then return 0; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  get diagnostics v_n = row_count;
  perform private.log('push_expired_purge', 'push_subscriptions', null, jsonb_build_object('supprimes', v_n));
  return v_n;
end $$;
revoke all on function public.delete_expired_push_subscription(text) from public, anon, authenticated;
grant execute on function public.delete_expired_push_subscription(text) to service_role;

-- 6. Bandeau in-app (admin connecté) : J+0 à J+2, séances du jour non terminées ------
--    Contrat du front : { pending_count, unstaffed: [{ session_id, course, date, start_time, end_time, days_left }] }
--    Lecture seule, non journalisée (appelée à chaque affichage). Aucune donnée de membre.
create or replace function public.admin_alerts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamp := now() at time zone 'Europe/Paris'; v_today date := (now() at time zone 'Europe/Paris')::date;
begin
  if not public.is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  return jsonb_build_object(
    'pending_count', (select count(*) from public.profiles where role = 'pending'),
    'unstaffed', (select coalesce(jsonb_agg(jsonb_build_object(
                    'session_id', s.id, 'course', c.name, 'date', s.date, 'start_time', s.start_time, 'end_time', s.end_time,
                    'days_left', s.date - v_today)
                  order by s.date, s.start_time, c.name), '[]'::jsonb)
                  from public.sessions s join public.courses c on c.id = s.course_id
                  where s.status = 'planned' and s.instructor_id is null
                    and s.date between v_today and v_today + 2
                    and (s.date + s.end_time) > v_now));
end $$;
revoke all on function public.admin_alerts() from public, anon;
grant execute on function public.admin_alerts() to authenticated;

-- 7. Durées de conservation : + purge des abonnements push -------------------------
--    Reprise de schema.sql (signature et clés de retour inchangées) ; ajout :
--    * abonnements push d'un compte non admin, ou de plus de 400 jours -> supprimés
create or replace function public.apply_retention(p_member_years integer default 3, p_audit_days integer default 365)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_members integer := 0; v_audit integer; v_push integer; r record;
begin
  if not public.is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  if p_member_years < 1 or p_audit_days < 90 then raise exception 'Durées trop courtes'; end if;
  for r in select id from public.members
           where anonymized_at is null
             and created_at < now() - make_interval(years => p_member_years)
             and ((not active and coalesce(left_at, updated_at::date) < current_date - make_interval(years => p_member_years))
               or not exists (select 1 from public.attendance a join public.sessions s on s.id = a.session_id
                              where a.member_id = members.id and a.present
                                and s.date >= current_date - make_interval(years => p_member_years)))
  loop
    perform public.anonymize_member(r.id);
    v_members := v_members + 1;
  end loop;
  delete from public.audit_log where at < now() - make_interval(days => p_audit_days);
  get diagnostics v_audit = row_count;
  delete from private.invite_attempts where at < now() - interval '30 days';
  delete from public.invite_codes where (expires_at < now() - interval '30 days') or (revoked and created_at < now() - interval '30 days');  -- codes révoqués : 30 jours après leur création
  delete from public.push_subscriptions ps
   where ps.created_at < now() - interval '400 days'
      or not exists (select 1 from public.profiles p where p.id = ps.profile_id and p.role = 'admin');
  get diagnostics v_push = row_count;
  perform private.log('retention', null, null, jsonb_build_object('membres_anonymises', v_members, 'logs_supprimes', v_audit,
                                                                  'abonnements_supprimes', v_push));
  return jsonb_build_object('membres_anonymises', v_members, 'logs_supprimes', v_audit, 'abonnements_supprimes', v_push);
end $$;
revoke all on function public.apply_retention(integer, integer) from public, anon;
grant execute on function public.apply_retention(integer, integer) to authenticated;

notify pgrst, 'reload schema';
