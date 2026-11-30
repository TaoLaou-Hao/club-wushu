// Vecteur de test de la RFC 8291, annexe A.
import test from 'node:test';
import assert from 'node:assert/strict';
import { b64uToBytes, bytesToB64u, deriveKeys, encryptPayload, importVapidKey, vapidAuthorization,
  checkEndpoint, vapidContext, sendPush, EndpointRefusedError } from '../src/webpush.js';

const V = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  ecdh: 'kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs',
  ikm: 'S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg',
  cek: 'oIhVW04MRdy2XN9CiKLxTg',
  nonce: '4h_95klXJ5E_qnoN',
};

async function fixed() {
  const pub = b64uToBytes(V.asPublic);
  const jwk = { kty: 'EC', crv: 'P-256', d: V.asPrivate, x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33)) };
  const asPrivate = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { asPrivate, asPublic: pub, salt: b64uToBytes(V.salt) };
}

test('RFC 8291 A : ECDH, IKM, CEK et nonce', async () => {
  const f = await fixed();
  const k = await deriveKeys({ uaPublic: b64uToBytes(V.uaPublic), authSecret: b64uToBytes(V.auth), ...f });
  assert.equal(bytesToB64u(k.ecdh), V.ecdh);
  assert.equal(bytesToB64u(k.ikm), V.ikm);
  assert.equal(bytesToB64u(k.cek), V.cek);
  assert.equal(bytesToB64u(k.nonce), V.nonce);
});

test('RFC 8291 A : en-tête et déchiffrement du corps', async () => {
  const body = await encryptPayload(new TextEncoder().encode(V.plaintext), V.uaPublic, V.auth, await fixed());
  assert.equal(bytesToB64u(body.slice(0, 16)), V.salt);
  assert.deepEqual([...body.slice(16, 21)], [0, 0, 16, 0, 65], 'rs=4096, idlen=65');
  assert.equal(bytesToB64u(body.slice(21, 86)), V.asPublic);
  assert.equal(body.length, 16 + 4 + 1 + 65 + V.plaintext.length + 1 + 16);
  // Déchiffrement indépendant avec le CEK/nonce du RFC.
  const key = await crypto.subtle.importKey('raw', b64uToBytes(V.cek), 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64uToBytes(V.nonce) }, key, body.slice(86)));
  assert.equal(new TextDecoder().decode(plain.slice(0, -1)), V.plaintext);
  assert.equal(plain.at(-1), 2);
});

test('aller-retour avec clés aléatoires (côté navigateur simulé)', async () => {
  const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptPayload(new TextEncoder().encode('{"a":1}'), bytesToB64u(uaPub), bytesToB64u(auth));
  const asPub = body.slice(21, 86);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  // Recalcul indépendant des clés côté récepteur (RFC 8291 §3.4).
  const hk = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const e = new TextEncoder();
  const info = new Uint8Array([...e.encode('WebPush: info\0'), ...uaPub, ...asPub]);
  const ikm = await hk(auth, ecdh, info, 32);
  const salt = body.slice(0, 16);
  const cek = await hk(salt, ikm, e.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(salt, ikm, e.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, k, body.slice(86)));
  assert.equal(new TextDecoder().decode(plain.slice(0, -1)), '{"a":1}');
});

test('VAPID : JWT ES256 vérifiable, clé privée en d brut', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = bytesToB64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const d = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
  const signKey = await importVapidKey(d, pub);
  const h = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', signKey, pub, 'mailto:a@b.fr', 1000);
  const m = h.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=(.+)$/);
  assert.ok(m); assert.equal(m[4], pub);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url'));
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: 1000 + 43200, sub: 'mailto:a@b.fr' });
  const sig = b64uToBytes(m[3]);
  assert.equal(sig.length, 64);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, sig, new TextEncoder().encode(`${m[1]}.${m[2]}`)));
});

test('liste blanche des services push', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a',
    'https://web.push.apple.com/a', 'https://api.push.apple.com/a', 'https://wns2-par02p.notify.windows.com/w/?token=a',
    'https://FCM.googleapis.com:443/fcm/send/a'])
    assert.doesNotThrow(() => checkEndpoint(ok), ok);
  const cases = {
    'http://fcm.googleapis.com/fcm/send/a': 'https requis',
    'https://u:p@fcm.googleapis.com/fcm/send/a': 'identifiants interdits',
    'https://fcm.googleapis.com:8443/fcm/send/a': 'port non standard',
    'https://evil.example/fcm.googleapis.com': 'hôte non autorisé',
    'https://fcm.googleapis.com.evil.example/a': 'hôte non autorisé',
    'https://evilpush.apple.com/a': 'hôte non autorisé',
    'https://push.apple.com/a': 'hôte non autorisé',
    'https://142.250.1.1/fcm/send/a': 'hôte non autorisé',
    'https://[::1]/a': 'hôte non autorisé',
    'pas une url': 'URL illisible',
  };
  for (const [url, reason] of Object.entries(cases)) {
    assert.throws(() => checkEndpoint(url), (e) => e instanceof EndpointRefusedError && e.reason === reason && !String(e.host).includes('/'), url);
  }
});

test('sendPush refuse un hôte non listé sans requête réseau', async () => {
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async () => { n++; return new Response(null, { status: 201 }); };
  try {
    await assert.rejects(sendPush({ endpoint: 'https://evil.example/x', p256dh: 'a', auth: 'b' }, {}, {}), EndpointRefusedError);
    assert.equal(n, 0);
  } finally { globalThis.fetch = real; }
});

test('VAPID : une signature par origine et par exécution', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const pub = bytesToB64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const v = vapidContext({ signKey: kp.privateKey, publicKey: pub, subject: 'mailto:a@b.fr' }, 1000);
  const [a1, a2, b1] = await Promise.all([v.authorization('https://fcm.googleapis.com/fcm/send/1'),
    v.authorization('https://fcm.googleapis.com/fcm/send/2'), v.authorization('https://web.push.apple.com/3')]);
  assert.equal(a1, a2);
  assert.notEqual(a1, b1);
  assert.equal(v.signatures, 2);
});
