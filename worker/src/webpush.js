// Web Push natif WebCrypto (Workers / Node 20+), sans dépendance.
//  - Chiffrement du message : RFC 8291 (aes128gcm, RFC 8188), un seul enregistrement.
//  - Authentification de l'expéditeur : VAPID, RFC 8292 (JWT ES256).

const enc = new TextEncoder();

export function b64uToBytes(s) {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
export function bytesToB64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function concat(...arrs) {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

// HKDF (extract+expand) via WebCrypto : sel = salt, ikm = matériau, info, len en octets.
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

/**
 * Dérive CEK et nonce (RFC 8291 §3.3-3.4).
 * uaPublic : clé publique P-256 du navigateur (65 octets), authSecret : 16 octets,
 * asPrivate : CryptoKey ECDH de l'expéditeur (éphémère), asPublic : 65 octets.
 */
export async function deriveKeys({ uaPublic, authSecret, asPrivate, asPublic, salt }) {
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdh, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  return { ecdh, ikm, cek, nonce };
}

/**
 * Chiffre `payload` (Uint8Array) pour un abonnement (p256dh, auth en base64url).
 * Retourne le corps HTTP complet : en-tête aes128gcm (salt, rs, idlen, keyid) + enregistrement chiffré.
 * `fixed` ({ asPrivate, asPublic, salt }) ne sert qu'aux tests (vecteur RFC 8291) ; sinon valeurs aléatoires.
 */
export async function encryptPayload(payload, p256dh, auth, fixed) {
  const uaPublic = b64uToBytes(p256dh);
  const authSecret = b64uToBytes(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('p256dh invalide');
  if (authSecret.length !== 16) throw new Error('auth invalide');

  let asPrivate, asPublic, salt;
  if (fixed) ({ asPrivate, asPublic, salt } = fixed);
  else {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPrivate = kp.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    salt = crypto.getRandomValues(new Uint8Array(16));
  }

  const { cek, nonce } = await deriveKeys({ uaPublic, authSecret, asPrivate, asPublic, salt });
  // Enregistrement unique : données || 0x02 (délimiteur du dernier enregistrement), sans remplissage.
  const plain = concat(payload, Uint8Array.of(2));
  if (plain.length > 4096 - 16) throw new Error('payload trop long');
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, plain));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, Uint8Array.of(asPublic.length), asPublic, cipher);
}

/** Importe la clé privée VAPID : JWK (JSON) ou « d » brut en base64url (32 octets) + clé publique brute. */
export async function importVapidKey(privateStr, publicB64u) {
  const pub = b64uToBytes(publicB64u);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC_KEY invalide');
  const s = privateStr.trim();
  const jwk = s.startsWith('{')
    ? JSON.parse(s)
    : { kty: 'EC', crv: 'P-256', d: s, x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33, 65)) };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

/** En-tête Authorization VAPID (RFC 8292) pour l'origine du service push. JWT valable 12 h. */
export async function vapidAuthorization(endpoint, signKey, publicB64u, subject, nowSec = Math.floor(Date.now() / 1000)) {
  const aud = new URL(endpoint).origin;
  const part = (o) => bytesToB64u(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: nowSec + 12 * 3600, sub: subject })}`;
  // WebCrypto produit déjà la signature brute r||s attendue par JWS (ES256).
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, enc.encode(unsigned)));
  return `vapid t=${unsigned}.${bytesToB64u(sig)}, k=${publicB64u}`;
}

// Services push autorisés (hôte exact, ou sous-domaine pour les entrées commençant par « . »).
// Tout autre hôte est refusé : le worker n'envoie jamais de requête vers une URL arbitraire.
export const ALLOWED_PUSH_HOSTS = [
  'fcm.googleapis.com',                  // Chrome, Edge (Chromium), Android
  'updates.push.services.mozilla.com',   // Firefox
  '.push.services.mozilla.com',
  'web.push.apple.com',                  // Safari (macOS, iOS/iPadOS 16.4+)
  '.push.apple.com',
  '.notify.windows.com',                 // WNS (Edge historique / Windows)
];

export class EndpointRefusedError extends Error {
  constructor(reason, host) {
    super(`endpoint refusé (${reason})`);
    this.name = 'EndpointRefusedError';
    this.reason = reason;
    this.host = host;           // hôte seul (jamais le chemin, qui identifie l'abonnement)
  }
}

/**
 * Vérifie un endpoint : https, sans identifiants, port par défaut, hôte dans ALLOWED_PUSH_HOSTS.
 * Retourne l'URL analysée ; lève EndpointRefusedError (avec l'hôte seul) sinon.
 */
export function checkEndpoint(endpoint) {
  let u;
  try { u = new URL(String(endpoint)); } catch { throw new EndpointRefusedError('URL illisible', '?'); }
  const host = u.hostname.toLowerCase().slice(0, 120);
  if (u.protocol !== 'https:') throw new EndpointRefusedError('https requis', host);
  if (u.username || u.password) throw new EndpointRefusedError('identifiants interdits', host);
  if (u.port !== '') throw new EndpointRefusedError('port non standard', host);
  const ok = ALLOWED_PUSH_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) && host.length > h.length : host === h));
  if (!ok) throw new EndpointRefusedError('hôte non autorisé', host);
  return u;
}

/**
 * Prépare le contexte VAPID d'une exécution. Les en-têtes Authorization sont mis en cache par
 * origine d'endpoint : une seule signature ES256 par service push et par exécution (CPU limité
 * sur le plan gratuit). Le JWT est valable 12 h, bien plus que la durée d'une exécution.
 */
export function vapidContext({ signKey, publicKey, subject }, nowSec = Math.floor(Date.now() / 1000)) {
  const cache = new Map();
  return {
    signKey, publicKey, subject,
    authorization(endpoint) {
      const aud = new URL(endpoint).origin;
      if (!cache.has(aud)) {
        const p = vapidAuthorization(endpoint, signKey, publicKey, subject, nowSec);
        p.catch(() => cache.delete(aud));
        cache.set(aud, p);
      }
      return cache.get(aud);
    },
    get signatures() { return cache.size; },
  };
}

/**
 * Envoie une notification. Retourne le statut HTTP du service push
 * (201 = accepté ; 404/410 = abonnement expiré). Ne lève pas sur un statut HTTP d'erreur.
 * Lève EndpointRefusedError si l'endpoint n'est pas un service push autorisé (aucune requête).
 * `vapid` : contexte de vapidContext() (en-tête mis en cache par origine).
 */
export async function sendPush(sub, message, vapid) {
  const url = checkEndpoint(sub.endpoint);
  const body = await encryptPayload(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth);
  const res = await fetch(url.href, {
    method: 'POST',
    headers: {
      Authorization: await vapid.authorization(url.href),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body,
    redirect: 'manual',          // ne jamais suivre une redirection hors de la liste blanche
    signal: AbortSignal.timeout(15000),
  });
  await res.body?.cancel();
  return res.status;
}
