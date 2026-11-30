# club-wushu-notify

Worker Cloudflare (cron uniquement, aucune route HTTP : `fetch` répond 404) qui envoie chaque jour à 8 h (Paris) un digest Web Push : comptes à valider et cours sans enseignant. Dédié à ce projet : Worker `club-wushu-notify`, base D1 `club-wushu-notify-db`. Aucune dépendance d'exécution (WebCrypto natif, RFC 8291 + RFC 8292). Le contrat de la RPC `notify_digest` est documenté en tête de `src/index.js`.

Les notifications ne contiennent que des compteurs et des intitulés de cours, jamais de nom de membre.

## Mise en place (wrangler >= 3, Node >= 20)

```bash
cd worker
npx wrangler login

# 1. Base D1 anti-doublon : reporter database_id dans wrangler.toml
npx wrangler d1 create club-wushu-notify-db
npx wrangler d1 migrations apply club-wushu-notify-db --remote

# 2. Clés VAPID (affiche la publique et la privée)
node scripts/generate-vapid.mjs

# 3. Variables et secrets
#    SUPABASE_URL : section [vars] de wrangler.toml (non secrète)
npx wrangler secret put SUPABASE_SECRET_KEY   # clé secrète Supabase (sb_secret_...)
npx wrangler secret put VAPID_PRIVATE_KEY     # base64url (d) ou JWK JSON
npx wrangler secret put VAPID_PUBLIC_KEY      # base64url, 65 octets (la même va dans la PWA)
npx wrangler secret put VAPID_SUBJECT         # mailto:contact@exemple.fr

# 4. Déploiement
npx wrangler deploy
```

Les crons `0 6 * * *` et `0 7 * * *` (UTC) tournent tous les deux ; seul celui qui tombe à 8 h Paris agit (heure d'été et d'hiver).

## Test manuel

```bash
cp /dev/null .dev.vars   # puis y mettre les valeurs ci-dessous (fichier ignoré par git)
# SUPABASE_SECRET_KEY=...  VAPID_PRIVATE_KEY=...  VAPID_PUBLIC_KEY=...  VAPID_SUBJECT=mailto:...
# FORCE_RUN=1   ignore le contrôle des 8 h (local uniquement, ne jamais créer ce secret en production)
# DRY_RUN=1     n'envoie aucun push, journalise seulement
npx wrangler dev --test-scheduled --local
curl "http://localhost:8787/__scheduled?cron=0+6+*+*+*"
```

Tests unitaires (heure Paris, vecteur RFC 8291, VAPID et cache par origine, anti-doublon, liste blanche des services push, purge sur 404/410, budget de sous-requêtes, tags et liens) : `npm test`.

## Anti-doublon

Table D1 `notif_sent` : `pending:<date>` (un rappel par jour), `unstaffed:<date>:<HH:MM>:<cours>:<level>` (une alerte par séance et par palier, `level` = jours restants) ; une clé n'est écrite que si au moins un push a été accepté ; purge au-delà de 30 jours.

## Contenu des notifications

| Message | `tag` (remplace la notification précédente du même sujet) | Lien de clic |
|---|---|---|
| Comptes à valider | `pending` | `#/admin` |
| Cours sans enseignant | `unstaffed:<date>:<HH:MM>:<cours>` (tronqué à 60 caractères) | `#/calendrier` |

Les liens doivent rester dans la liste blanche de `web/sw.js` (`ALLOWED_HASH`), sinon le service worker ouvre `#/calendrier`.

## Services push autorisés

Le worker n'envoie qu'en https, sans identifiants, sur le port par défaut, et seulement vers : `fcm.googleapis.com`, `updates.push.services.mozilla.com` (et `*.push.services.mozilla.com`), `web.push.apple.com` et `*.push.apple.com`, `*.notify.windows.com` (liste `ALLOWED_PUSH_HOSTS` dans `src/webpush.js`). Les redirections ne sont pas suivies. Un autre hôte est refusé sans requête et journalisé (`endpoint refusé (hôte non autorisé) : <hôte>`, hôte seul). La base impose de son côté https, un nom d'hôte DNS (pas d'IP littérale ni de `user:pass@`), le port 443 ou aucun, et les clés `p256dh`/`auth` obligatoires.

Une seule signature VAPID (JWT ES256) est calculée par origine de service push et par exécution.

## Journaux

Un endpoint expiré (HTTP 404/410, et uniquement ces deux statuts) est supprimé en base via la RPC `delete_expired_push_subscription` (exécutable par `service_role` seul) et signalé par `endpoint expiré (410), abonnement supprimé (1) : <hôte>#<empreinte>`. Il n'est plus utilisé jusqu'à la fin de l'exécution. Chaque appel de purge compte dans le budget de 45 sous-requêtes (partagé avec les envois) ; si le budget est épuisé, la purge est reportée au lendemain. En base, `audit_log` reçoit l'action `push_expired_purge` avec un simple compteur (`{"supprimes": 1}`), sans endpoint ni clé. Les endpoints complets, clés et secrets ne sont jamais journalisés. Suivi : `npx wrangler tail`.

Au démarrage, `VAPID_SUBJECT` est vérifié (`mailto:adresse@domaine` ou `https://...`) ; sinon l'exécution échoue avec `VAPID_SUBJECT invalide ou absent`.

## Tester la purge des abonnements expirés

1. Vérification SQL seule (éditeur SQL Supabase, qui s'exécute sans compte connecté) : repérer un abonnement de test (`select id, left(endpoint, 40), created_at from push_subscriptions;`), puis `select public.delete_expired_push_subscription(endpoint) from push_subscriptions where id = '<id>';` renvoie `1` ; rejouée avec le même endpoint, la fonction renvoie `0` ; `select details from audit_log where action = 'push_expired_purge' order by at desc limit 2;` affiche `{"supprimes": 1}` puis `{"supprimes": 0}`, sans endpoint. Depuis l'application (rôle `authenticated`), l'appel est refusé.
2. De bout en bout : s'abonner depuis un navigateur de test (compte admin), puis révoquer l'abonnement côté navigateur sans passer par l'application (paramètres du site : bloquer les notifications, ou effacer les données du site). La ligne reste en base mais le service push répondra 404/410.
3. Lancer le worker en local avec `FORCE_RUN=1` et **sans** `DRY_RUN` (en dry-run, rien n'est envoyé ni purgé), en s'assurant qu'il y a quelque chose à notifier (un compte en attente, par exemple). Le journal doit afficher `endpoint expiré (404|410), abonnement supprimé (1) : <hôte>#<empreinte>` et le résumé `1 abonnement(s) expiré(s) supprimé(s)`.
4. Contrôler en base que la ligne a disparu et qu'une entrée `push_expired_purge` (`{"supprimes": 1}`) figure dans `audit_log`. Un nouvel abonnement depuis ce navigateur fonctionne ensuite normalement (limite de 5 appareils non atteinte).

## Rotation de la clé secrète Supabase

1. Créer la nouvelle clé secrète dans Supabase (Settings, API keys).
2. `npx wrangler secret put SUPABASE_SECRET_KEY` (prise en compte immédiate, sans redéploiement).
3. Lancer un test manuel, puis révoquer l'ancienne clé.

Rotation VAPID : changer la clé invalide tous les abonnements existants (les utilisateurs doivent se réabonner) ; à éviter hors compromission.
