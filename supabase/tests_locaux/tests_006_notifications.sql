-- TESTS LOCAUX UNIQUEMENT : NE PAS EXÉCUTER DANS SUPABASE (crée de faux comptes).
-- Ordre : tests_stub_local.sql, schema.sql, migrations 002 à 006, puis ce fichier (base neuve).
\set QUIET 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u, false); end $$;
create temp table d as select (now() at time zone 'Europe/Paris')::date as today;
grant select on d to anon, authenticated, service_role;
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-00000000000a','admin@x'),('00000000-0000-0000-0000-000000000010','admin2@x'),
 ('00000000-0000-0000-0000-00000000000b','prof@x'),('00000000-0000-0000-0000-00000000000c','mem@x'),
 ('00000000-0000-0000-0000-00000000000d','new@x');
update profiles set role='admin' where id in ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000010');
update profiles set role='teacher' where id='00000000-0000-0000-0000-00000000000b';
update profiles set role='member' where id='00000000-0000-0000-0000-00000000000c';
update profiles set full_name='Admin Secret' where id='00000000-0000-0000-0000-00000000000a';
insert into members (id,first_name,last_name,profile_id,is_instructor) values
 ('20000000-0000-0000-0000-000000000001','Léa','Martin','00000000-0000-0000-0000-00000000000c',false),
 ('20000000-0000-0000-0000-000000000002','Paul','Prof','00000000-0000-0000-0000-00000000000b',true);
insert into courses (id,name,weekday,start_time,end_time,start_date) values
 ('10000000-0000-0000-0000-000000000001','Taolu',1,'19:00','20:30',current_date-60),
 ('10000000-0000-0000-0000-000000000002','Sanda',2,'18:00','19:30',current_date-60);
insert into course_instructors values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
insert into course_members values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');
-- J+1 et J+2 sans intervenant (attendues) ; J+3 ; J+2 annulée ; J+2 avec intervenant ; J+0 en fin de journée
insert into sessions (id,course_id,date,start_time,end_time,status,instructor_id,notes) values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',(select today from d)+1,'19:00','20:30','planned',null,'NOTE INTERNE'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',(select today from d)+2,'18:00','19:30','planned',null,null),
 ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',(select today from d)+3,'19:00','20:30','planned',null,null),
 ('30000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001',(select today from d)+2,'19:00','20:30','cancelled',null,null),
 ('30000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002',(select today from d)+1,'18:00','19:30','planned',null,null),
 ('30000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001',(select today from d),'23:58','23:59','planned',null,null);
insert into course_instructors values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002');
update sessions set instructor_id='20000000-0000-0000-0000-000000000002' where id='30000000-0000-0000-0000-000000000005';

\echo '== 1. Non-admins ne peuvent pas s''abonner (ERREUR x3)'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b'); set role authenticated;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/teacher','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/member','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/pending','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
reset role;
\echo 'anon : ERREUR (permission refusée)'
select pg_temp.as_user(''); set role anon;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/anon','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
select count(*) from push_subscriptions;
reset role;
select count(*) apres_refus_0 from push_subscriptions;

\echo '== 2. Admin : abonnement sans profile_id (default auth.uid())'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
insert into push_subscriptions (endpoint,p256dh,auth,user_agent) values ('https://push.example/a1','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl','  Firefox  ');
select profile_id = auth.uid() own, user_agent from push_subscriptions;
\echo 'admin abonne un autre compte : ERREUR'
insert into push_subscriptions (profile_id,endpoint,p256dh,auth) values ('00000000-0000-0000-0000-000000000010','https://push.example/forge','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
\echo 'endpoint http / avec espace / clé invalide : ERREUR x3'
insert into push_subscriptions (endpoint,p256dh,auth) values ('http://push.example/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/a 2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/a2','<script>alert(1)</script>xxxxxxx','abcdefghijkl');
\echo 'endpoint avec identifiants / IPv4 / IPv6 / port 8443 / sans chemin / hôte sans point : ERREUR x6'
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://user:pass@push.example/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://203.0.113.7/push/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://[2001:db8::1]/push/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example:8443/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example.com','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://localhost/push/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
\echo 'p256dh absent / auth absent : ERREUR x2 (NOT NULL)'
insert into push_subscriptions (endpoint,auth) values ('https://push.example/a2','abcdefghijkl');
insert into push_subscriptions (endpoint,p256dh) values ('https://push.example/a2','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
\echo 'doublon d''endpoint : ERREUR 23505'
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/a1','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
\echo 'modification : ERREUR (permission refusée)'
update push_subscriptions set endpoint='https://evil.example/x';
\echo 'jusqu''à 5 abonnements, le 6e : ERREUR'
insert into push_subscriptions (endpoint,p256dh,auth) select 'https://push.example/a'||g,'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl' from generate_series(2,5) g;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/a6','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
select count(*) admin_a_5 from push_subscriptions;
reset role;
\echo 'modification même par le propriétaire de la table : ERREUR'
update push_subscriptions set user_agent='x';

\echo '== 3. Admin 2 ne voit que les siens'
select pg_temp.as_user('00000000-0000-0000-0000-000000000010'); set role authenticated;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/b1','BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB','abcdefghijkl'),('https://push.example/b2','BCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC','abcdefghijkl');
select count(*) vus_2, bool_and(profile_id = auth.uid()) tous_les_siens from push_subscriptions;
\echo 'suppression d''un abonnement d''un autre admin : 0 ligne'
delete from push_subscriptions where endpoint = 'https://push.example/a1';
\echo 'désabonnement de son endpoint : 1 ligne'
delete from push_subscriptions where endpoint = 'https://push.example/b2';
reset role;
select count(*) total_6 from push_subscriptions;

\echo '== 4. notify_digest : anon / authenticated / service_role avec compte : ERREUR x3'
select pg_temp.as_user(''); set role anon;
select notify_digest();
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
select notify_digest();
reset role;
set role service_role;
select notify_digest();
reset role;

\echo '== 5. notify_digest par service_role'
select pg_temp.as_user(''); set role service_role;
create temp table dig as select notify_digest() j;
reset role;
select j->>'pending_count' pending_1,
       (select string_agg((x->>'level') || ':' || (x->>'course') || ':' || ((x->>'date')::date - today), ',' order by x->>'date') from jsonb_array_elements(j->'unstaffed') x) unstaffed_attendu_1Taolu_2Sanda,
       jsonb_array_length(j->'subscriptions') abonnements_6,
       (select string_agg(distinct k, ',') from jsonb_array_elements(j->'unstaffed') x, jsonb_object_keys(x) k) cles_seance,
       (select string_agg(distinct k, ',') from jsonb_array_elements(j->'subscriptions') x, jsonb_object_keys(x) k) cles_abonnement
from dig, d;
\echo 'J+3 / annulée / avec intervenant / J+0 absentes ; aucune donnée de membre (tout f)'
select j::text like '%30000000%' ids_seance, j::text ~ 'Léa|Martin|Paul|Prof|Admin Secret|@x|NOTE INTERNE|20000000' donnees_membre,
       j::text like '%full_name%' or j::text like '%email%' cles_perso
from dig;
select count(*) journal_notify_digest_1, bool_and(actor is null) sans_acteur, max(details::text) details from audit_log where action='notify_digest';

\echo '== 6. admin_alerts'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
select a->>'pending_count' pending_1,
       (select string_agg((x->>'days_left') || ':' || (x->>'course'), ',' order by x->>'date', x->>'course') from jsonb_array_elements(a->'unstaffed') x) attendu_0Taolu_1Taolu_2Sanda,
       (select string_agg(distinct k, ',') from jsonb_array_elements(a->'unstaffed') x, jsonb_object_keys(x) k) cles,
       a::text ~ 'Léa|Martin|Paul|Admin Secret|NOTE INTERNE' donnees_membre
from (select admin_alerts() a) z;
\echo 'admin_alerts par enseignant / membre / anon : ERREUR x3'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select admin_alerts();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select admin_alerts();
reset role;
select pg_temp.as_user(''); set role anon;
select admin_alerts();
reset role;

\echo '== 7. Rétrogradation : les abonnements de l''admin 2 disparaissent'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
select set_user_role('00000000-0000-0000-0000-000000000010','teacher');
reset role;
select (select count(*) from push_subscriptions where profile_id='00000000-0000-0000-0000-000000000010') admin2_0,
       (select count(*) from push_subscriptions) total_5;
\echo 'l''ex-admin ne peut plus s''abonner : ERREUR'
select pg_temp.as_user('00000000-0000-0000-0000-000000000010'); set role authenticated;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/b3','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
reset role;
\echo 'rétrogradation directe en SQL (propriétaire) : nettoyage aussi'
insert into auth.users (id,email) values ('00000000-0000-0000-0000-000000000011','admin3@x');
update profiles set role='admin' where id='00000000-0000-0000-0000-000000000011';
select pg_temp.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
insert into push_subscriptions (endpoint,p256dh,auth) values ('https://push.example/c1','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
reset role;
update profiles set role='pending' where id='00000000-0000-0000-0000-000000000011';
select count(*) admin3_0 from push_subscriptions where profile_id='00000000-0000-0000-0000-000000000011';

\echo '== 8. apply_retention : purge > 400 jours et orphelins'
set session_replication_role = replica;   -- simule des lignes héritées (gardes désactivées)
update push_subscriptions set created_at = now() - interval '401 days' where endpoint='https://push.example/a5';
insert into push_subscriptions (profile_id,endpoint,p256dh,auth) values ('00000000-0000-0000-0000-00000000000b','https://push.example/orphan','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
set session_replication_role = origin;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
select apply_retention(3,365) r;
select count(*) restants_4 from push_subscriptions;
reset role;
\echo 'apply_retention par enseignant : ERREUR'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b'); set role authenticated;
select apply_retention(3,365);
reset role;
\echo '== 10. delete_expired_push_subscription'
\echo 'anon / authenticated (admin) : permission refusée ; service_role avec compte : Accès refusé (ERREUR x3)'
select pg_temp.as_user(''); set role anon;
select delete_expired_push_subscription('https://push.example/a1');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a'); set role authenticated;
select delete_expired_push_subscription('https://push.example/a1');
reset role;
set role service_role;
select delete_expired_push_subscription('https://push.example/a1');
reset role;
select count(*) toujours_4 from push_subscriptions;
\echo 'service_role sans compte : endpoint exact 1, rejeu 0, préfixe 0, inconnu 0, null 0'
select pg_temp.as_user(''); set role service_role;
select delete_expired_push_subscription('https://push.example/a1') un_1,
       delete_expired_push_subscription('https://push.example/a1') rejeu_0,
       delete_expired_push_subscription('https://push.example/a') prefixe_0,
       delete_expired_push_subscription('https://push.example/inconnu') inconnu_0,
       delete_expired_push_subscription(null) null_0;
reset role;
select count(*) restants_3 from push_subscriptions;
select count(*) journal_purge_4, string_agg(details::text, ' ' order by id) compteurs_1_0_0_0, bool_and(actor is null) sans_acteur,
       bool_and(record_id is null) sans_record
from audit_log where action = 'push_expired_purge';
\echo 'aucun endpoint ni clé dans le journal (0)'
select count(*) fuites_0 from audit_log
 where coalesce(details::text,'') ~ 'push\.example|BAAAA|abcdefghijkl' or coalesce(record_id,'') ~ 'push|BAAAA';

\echo '== 11. Migration d''une table héritée (contraintes absentes) puis rejeu de la 006'
alter table push_subscriptions drop constraint push_subscriptions_endpoint_check;
alter table push_subscriptions drop constraint push_subscriptions_p256dh_check;
alter table push_subscriptions drop constraint push_subscriptions_auth_check;
alter table push_subscriptions alter column p256dh drop not null;
alter table push_subscriptions alter column auth drop not null;
set session_replication_role = replica;
insert into push_subscriptions (profile_id,endpoint,p256dh,auth) values
 ('00000000-0000-0000-0000-00000000000a','https://push.example/sans-cles',null,null),
 ('00000000-0000-0000-0000-00000000000a','https://push.example/sans-auth','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',null),
 ('00000000-0000-0000-0000-00000000000a','https://u:p@push.example/ident','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl'),
 ('00000000-0000-0000-0000-00000000000a','https://198.51.100.2/ip','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl'),
 ('00000000-0000-0000-0000-00000000000a','https://push.example:8080/port','BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','abcdefghijkl');
set session_replication_role = origin;
\echo 'notify_digest ignore les 2 abonnements incomplets : 6 (3 valides + 3 complets à endpoint non conforme)'
select pg_temp.as_user(''); set role service_role;
select jsonb_array_length(notify_digest()->'subscriptions') complets_seulement_6;
reset role;
\set QUIET 1
\ir ../migrations/006_notifications.sql
select count(*) restants_3 from push_subscriptions;
select string_agg(attname || '=' || attnotnull, ',' order by attname) not_null_t
  from pg_attribute where attrelid = 'public.push_subscriptions'::regclass and attname in ('p256dh','auth');
select string_agg(conname, ',' order by conname) contraintes
  from pg_constraint where conrelid = 'public.push_subscriptions'::regclass and contype = 'c';
\echo 'rejeu à l''identique : aucun changement'
\ir ../migrations/006_notifications.sql
select count(*) restants_3 from push_subscriptions;

\echo '== 9. Privilèges'
select has_function_privilege('anon','public.notify_digest()','execute') anon_f,
       has_function_privilege('authenticated','public.notify_digest()','execute') auth_f,
       has_function_privilege('service_role','public.notify_digest()','execute') service_t,
       has_function_privilege('anon','public.admin_alerts()','execute') anon_alerts_f,
       has_table_privilege('anon','public.push_subscriptions','select') anon_sel_f,
       has_table_privilege('authenticated','public.push_subscriptions','update') auth_upd_f,
       has_function_privilege('anon','public.delete_expired_push_subscription(text)','execute') anon_purge_f,
       has_function_privilege('authenticated','public.delete_expired_push_subscription(text)','execute') auth_purge_f,
       has_function_privilege('service_role','public.delete_expired_push_subscription(text)','execute') service_purge_t;
