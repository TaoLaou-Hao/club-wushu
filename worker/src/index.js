// club-wushu-notify : Worker déclenché par Cron Trigger, sans route HTTP publique.
//
// Contrat RPC (écrit en parallèle côté SQL) :
//   POST {SUPABASE_URL}/rest/v1/rpc/notify_digest   (corps JSON "{}")
//   en-têtes apikey + Authorization: Bearer <SUPABASE_SECRET_KEY>
//   réponse jsonb :
//   {
//     "pending_count": int,                       // comptes en attente de validation
//     "unstaffed": [{ "course": text, "date": "AAAA-MM-JJ",
//                     "start_time": "HH:MM[:SS]", "end_time": "HH:MM[:SS]", "level": text|int }],
//                                                 // séances sans enseignant ; level = palier d'alerte (clé anti-doublon)
//     "subscriptions": [{ "profile_id": uuid, "endpoint": text, "p256dh": b64url, "auth": b64url }]
//   }
// Chaque notification est envoyée à toutes les subscriptions retournées (le SQL décide des destinataires),
// sauf celles dont l'hôte n'est pas un service push autorisé (webpush.js : ALLOWED_PUSH_HOSTS).
//
//   POST {SUPABASE_URL}/rest/v1/rpc/delete_expired_push_subscription   corps {"p_endpoint": text}
//   appelée UNIQUEMENT quand le service push répond 404 ou 410 ; réponse : nombre de lignes supprimées.
//
// Lien de clic : '#/admin' (comptes à valider) ou '#/calendrier' (séances), liste blanche de web/sw.js.
// Secrets : SUPABASE_SECRET_KEY, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT (mailto: ou https:).
// Vars : SUPABASE_URL. Locale uniquement (.dev.vars) : FORCE_RUN=1 (ignore le contrôle 8 h), DRY_RUN=1 (n'envoie rien).

import { isEightAmParis, parisDate } from './paris.js';
import { pendingMessage, unstaffedMessage } from './messages.js';
import { importVapidKey, sendPush, vapidContext, checkEndpoint, EndpointRefusedError } from './webpush.js';

// Plan gratuit : 50 sous-requêtes par invocation. 1 est prise par notify_digest ; le reste
// (marge comprise) est partagé entre les envois push et les purges d'abonnements expirés.
export const MAX_SUBREQUESTS = 45;
const PURGE_DAYS = 30;

// Identifiant court non réversible d'un endpoint, pour les logs (jamais l'endpoint complet).
async function logId(endpoint) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  let host = '?';
  try { host = new URL(endpoint).host; } catch { /* endpoint illisible */ }
  return `${host}#${[...h.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** VAPID_SUBJECT doit être « mailto:adresse » ou une URL https (RFC 8292 §2.1). */
export function checkVapidSubject(subject) {
  const s = typeof subject === 'string' ? subject.trim() : '';
  if (/^mailto:[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(s)) return s;
  if (/^https:\/\/\S+$/.test(s)) {
    try { if (new URL(s).protocol === 'https:') return s; } catch { /* invalide */ }
  }
  throw new Error('VAPID_SUBJECT invalide ou absent : attendu "mailto:contact@domaine.fr" ou "https://..." ' +
    '(npx wrangler secret put VAPID_SUBJECT)');
}

const rpc = (env, name, body) => fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
  method: 'POST',
  headers: {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(15000),
});

async function fetchDigest(env) {
  const res = await rpc(env, 'notify_digest', {});
  if (!res.ok) throw new Error(`notify_digest HTTP ${res.status}`);
  const d = await res.json();
  return {
    pending_count: Number(d?.pending_count) || 0,
    unstaffed: Array.isArray(d?.unstaffed) ? d.unstaffed : [],
    subscriptions: Array.isArray(d?.subscriptions) ? d.subscriptions : [],
  };
}

const alreadySent = async (env, cle) =>
  (await env.DB.prepare('SELECT 1 AS x FROM notif_sent WHERE cle = ?').bind(cle).first()) !== null;
const markSent = (env, cle, now) =>
  env.DB.prepare('INSERT OR REPLACE INTO notif_sent (cle, sent_at) VALUES (?, ?)').bind(cle, now.toISOString()).run();

/** Supprime en base un abonnement déclaré expiré (404/410). Consomme 1 sous-requête. */
async function purgeExpired(env, sub, id, status, ctx) {
  if (ctx.budget.left <= 0) { console.warn(`endpoint expiré (${status}), purge reportée (limite de sous-requêtes) : ${id}`); return; }
  ctx.budget.left--;
  try {
    const res = await rpc(env, 'delete_expired_push_subscription', { p_endpoint: sub.endpoint });
    if (res.ok) {
      const n = Number(await res.json()) || 0;
      ctx.purged += n;
      console.warn(`endpoint expiré (${status}), abonnement supprimé (${n}) : ${id}`);
    } else {
      await res.body?.cancel();
      console.warn(`endpoint expiré (${status}), échec de la purge HTTP ${res.status} : ${id}`);
    }
  } catch (e) {
    console.warn(`endpoint expiré (${status}), erreur de purge ${id} : ${e?.name ?? 'Error'}`);
  }
}

/** Envoie `message` à toutes les subscriptions ; retourne le nombre d'envois acceptés. */
async function broadcast(env, vapid, subs, message, ctx) {
  let ok = 0;
  for (const sub of subs) {
    if (ctx.dead.has(sub.endpoint)) continue;   // expiré ou refusé plus tôt dans cette exécution
    try { checkEndpoint(sub.endpoint); } catch (e) {
      // Hôte hors liste blanche, identifiants, port...: aucune requête, journal = hôte seul.
      ctx.dead.add(sub.endpoint);
      console.warn(`${e.message} : ${e instanceof EndpointRefusedError ? e.host : '?'}`);
      continue;
    }
    const id = await logId(sub.endpoint);
    if (env.DRY_RUN === '1') { console.log(`[dry-run] ${id}`); ok++; continue; }
    if (ctx.budget.left <= 0) { console.warn('limite de sous-requêtes atteinte, envois restants ignorés'); break; }
    let status;
    try {
      ctx.budget.left--;
      status = await sendPush(sub, message, vapid);   // revérifie l'endpoint (défense en profondeur)
    } catch (e) {
      console.warn(`erreur push ${id} : ${e?.name ?? 'Error'}`);
      continue;
    }
    if (status >= 200 && status < 300) ok++;
    else if (status === 404 || status === 410) {
      ctx.dead.add(sub.endpoint);
      await purgeExpired(env, sub, id, status, ctx);
    } else console.warn(`échec push HTTP ${status} : ${id}`);
  }
  return ok;
}

export async function run(env, now = new Date()) {
  const subject = checkVapidSubject(env.VAPID_SUBJECT);   // configuration vérifiée à chaque déclenchement
  if (env.FORCE_RUN !== '1' && !isEightAmParis(now)) return { skipped: 'pas 8 h à Paris' };

  const digest = await fetchDigest(env);
  const today = parisDate(now);
  const result = { pending: 0, unstaffed: 0, purged: 0 };

  if (digest.subscriptions.length) {
    const vapid = vapidContext({
      signKey: await importVapidKey(env.VAPID_PRIVATE_KEY, env.VAPID_PUBLIC_KEY),
      publicKey: env.VAPID_PUBLIC_KEY,
      subject,
    }, Math.floor(now.getTime() / 1000));
    const ctx = { budget: { left: MAX_SUBREQUESTS }, dead: new Set(), purged: 0 };

    // Un rappel par jour tant qu'il reste des comptes à valider.
    const kPending = `pending:${today}`;
    if (digest.pending_count > 0 && !(await alreadySent(env, kPending))) {
      if ((await broadcast(env, vapid, digest.subscriptions, pendingMessage(digest.pending_count), ctx)) > 0) {
        await markSent(env, kPending, now);
        result.pending = 1;
      }
    }
    // Une alerte par (séance, palier).
    for (const s of digest.unstaffed) {
      const k = `unstaffed:${s.date}:${String(s.start_time).slice(0,5)}:${s.course}:${s.level}`;
      if (await alreadySent(env, k)) continue;
      if ((await broadcast(env, vapid, digest.subscriptions, unstaffedMessage(s, today), ctx)) > 0) {
        await markSent(env, k, now);
        result.unstaffed++;
      }
    }
    result.purged = ctx.purged;
  }

  const cutoff = new Date(now.getTime() - PURGE_DAYS * 86400000).toISOString();
  await env.DB.prepare('DELETE FROM notif_sent WHERE sent_at < ?').bind(cutoff).run();

  console.log(`digest : ${digest.pending_count} en attente, ${digest.unstaffed.length} sans enseignant, ` +
    `${digest.subscriptions.length} abonnements ; envoyés : ${result.pending} rappel, ${result.unstaffed} alertes ; ${result.purged} abonnement(s) expiré(s) supprimé(s)`);
  return result;
}

export default {
  // Aucune route publique.
  async fetch() { return new Response('Not found', { status: 404 }); },
  async scheduled(_event, env, ctx) { ctx.waitUntil(run(env).catch((e) => { console.error(`échec : ${e?.message ?? e}`); throw e; })); },
};
