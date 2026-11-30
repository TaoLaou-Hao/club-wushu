// Notifications push (administrateur) : abonnement Web Push + stockage dans public.push_subscriptions.
import { sb } from './supabaseClient.js';
import { VAPID_PUBLIC_KEY } from './config.js';

export const pushConfigured = () => typeof VAPID_PUBLIC_KEY === 'string' && VAPID_PUBLIC_KEY.length > 20;
export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// base64url -> Uint8Array (clé applicationServerKey)
export function urlBase64ToBytes(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ArrayBuffer -> base64url (sans padding), construit octet par octet
export function bytesToBase64Url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function registration() {
  return navigator.serviceWorker.getRegistration() || null;
}

// Abonnement courant du navigateur (ou null)
export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

function sameKey(sub, vapid) {
  const cur = sub.options && sub.options.applicationServerKey;
  if (!cur) return true; // clé non exposée : on ne peut pas comparer
  return bytesToBase64Url(cur) === vapid.replace(/=+$/, '');
}

export async function enablePush() {
  if (!pushConfigured()) throw new Error('Notifications non configurées.');
  if (!pushSupported()) throw new Error('Ce navigateur ne gère pas les notifications push. Sur iPhone, installez d’abord l’appli sur l’écran d’accueil.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Autorisation refusée. Autorisez les notifications dans les réglages du navigateur.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, VAPID_PUBLIC_KEY)) {
    try { await sub.unsubscribe(); } catch { /* ignore */ }
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(VAPID_PUBLIC_KEY) });
  }
  const k = sub.getKey ? { p256dh: sub.getKey('p256dh'), auth: sub.getKey('auth') } : {};
  if (!k.p256dh || !k.auth) throw new Error('Abonnement incomplet.');
  // user_id est supposé rempli côté base (défaut auth.uid()) ; doublon d'endpoint = déjà enregistré.
  const { error } = await sb.from('push_subscriptions').insert({
    endpoint: sub.endpoint,
    p256dh: bytesToBase64Url(k.p256dh),
    auth: bytesToBase64Url(k.auth),
    user_agent: (navigator.userAgent || '').slice(0, 250),
  });
  if (error && error.code === '23505') {
    // Doublon : la RLS ne renvoie que les lignes du compte courant.
    const { data, error: selErr } = await sb.from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint).maybeSingle();
    if (selErr || !data) {
      try { await sub.unsubscribe(); } catch { /* ignore */ }
      throw new Error('Cet appareil est déjà utilisé par un autre compte administrateur');
    }
  } else if (error) { try { await sub.unsubscribe(); } catch { /* ignore */ } throw error; }
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  const { error } = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) throw error;
  await sub.unsubscribe();
}

// À la déconnexion : retire cet appareil (ligne + abonnement navigateur). Ne bloque jamais.
export async function cleanupPushOnSignOut() {
  const work = (async () => {
    const sub = await currentSubscription();
    if (!sub) return;
    await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  })();
  work.catch(() => {});
  try {
    await Promise.race([work, new Promise((r) => setTimeout(r, 3000))]);
  } catch { /* ignore */ }
}
