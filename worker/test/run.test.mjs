import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { run, checkVapidSubject, MAX_SUBREQUESTS } from '../src/index.js';
import { bytesToB64u } from '../src/webpush.js';

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return { bind: (...a) => ({
        first: async () => (rows.has(a[0]) ? { x: 1 } : null),
        run: async () => {
          if (sql.startsWith('INSERT')) rows.set(a[0], a[1]);
          if (sql.startsWith('DELETE')) for (const [k, v] of rows) if (v < a[0]) rows.delete(k);
        },
      }) };
    },
  };
}

async function vapidEnv(extra = {}) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const pub = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('base64url');
  return { DB: fakeDb(), SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'k', VAPID_PUBLIC_KEY: pub,
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d, VAPID_SUBJECT: 'mailto:a@b.fr', ...extra };
}

// Clés d'un faux navigateur (chiffrement réel, déchiffrement côté test).
async function uaKeys() {
  const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { ua, auth, p256dh: bytesToB64u(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))), authB64: bytesToB64u(auth) };
}
async function decrypt(body, k) {
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', k.ua.publicKey));
  const asPub = body.slice(21, 86);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, k.ua.privateKey, 256));
  const hk = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const e = new TextEncoder();
  const ikm = await hk(k.auth, ecdh, new Uint8Array([...e.encode('WebPush: info\0'), ...uaPub, ...asPub]), 32);
  const salt = body.slice(0, 16);
  const cek = await hk(salt, ikm, e.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(salt, ikm, e.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, body.slice(86)));
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}

/** Remplace fetch et console le temps de fn ; `route(url, init)` -> Response. */
async function withStubs(route, fn) {
  const real = { fetch: globalThis.fetch, warn: console.warn, log: console.log };
  const calls = []; const logs = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return route(String(url), init); };
  console.warn = (...a) => logs.push(a.join(' ')); console.log = (...a) => logs.push(a.join(' '));
  try { await fn(calls, logs); } finally { Object.assign(globalThis, { fetch: real.fetch }); console.warn = real.warn; console.log = real.log; }
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const NOW = new Date('2026-11-30T07:00:00Z');   // 8 h à Paris
const DIGEST_URL = 'https://x.supabase.co/rest/v1/rpc/notify_digest';
const PURGE_URL = 'https://x.supabase.co/rest/v1/rpc/delete_expired_push_subscription';

test('fetch répond 404', async () => assert.equal((await worker.fetch()).status, 404));

test('VAPID_SUBJECT validé au démarrage', async () => {
  assert.equal(checkVapidSubject('mailto:contact@club.fr'), 'mailto:contact@club.fr');
  assert.equal(checkVapidSubject('https://club.example.fr/contact'), 'https://club.example.fr/contact');
  for (const bad of [undefined, '', 'contact@club.fr', 'mailto:', 'mailto:pasdarobase', 'http://club.fr', 'https://', 'javascript:alert(1)'])
    assert.throws(() => checkVapidSubject(bad), /VAPID_SUBJECT invalide/, String(bad));
  await assert.rejects(run({ DB: fakeDb(), SUPABASE_URL: 'https://x.supabase.co', VAPID_SUBJECT: 'contact@club.fr' }, NOW),
    /VAPID_SUBJECT invalide/);
});

test('hors 8 h Paris : rien', async () => {
  const r = await run({ DB: fakeDb(), SUPABASE_URL: 'https://x.supabase.co', VAPID_SUBJECT: 'mailto:a@b.fr' }, new Date('2026-12-10T12:00:00Z'));
  assert.ok(r.skipped);
});

test('dry-run : un envoi par jour et par palier, purge D1 à 30 jours, aucun appel de purge', async () => {
  const env = await vapidEnv({ DRY_RUN: '1' });
  env.DB.rows.set('pending:2026-01-01', '2026-01-01T07:00:00.000Z');
  const digest = { pending_count: 2, unstaffed: [{ course: 'Sanda', date: '2026-12-02', start_time: '18:00', end_time: '19:30', level: 2 }],
    subscriptions: [{ profile_id: 'p', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'x', auth: 'y' }] };
  await withStubs(() => json(digest), async (calls) => {
    assert.deepEqual(await run(env, NOW), { pending: 1, unstaffed: 1, purged: 0 });
    assert.deepEqual(await run(env, NOW), { pending: 0, unstaffed: 0, purged: 0 });
    assert.ok(calls.every((c) => c.url === DIGEST_URL));
  });
  assert.ok(env.DB.rows.has('pending:2026-11-30') && env.DB.rows.has('unstaffed:2026-12-02:18:00:Sanda:2'));
  assert.ok(!env.DB.rows.has('pending:2026-01-01'));
});

test('envoi réel : liste blanche, purge sur 404/410 uniquement, tag/url, JWT par origine, journaux sans endpoint', async () => {
  const env = await vapidEnv();
  const k = await uaKeys();
  const sub = (endpoint) => ({ profile_id: 'p', endpoint, p256dh: k.p256dh, auth: k.authB64 });
  const S = {
    ok1: 'https://fcm.googleapis.com/fcm/send/SECRET-ok1',
    gone: 'https://fcm.googleapis.com/fcm/send/SECRET-gone',
    moz: 'https://updates.push.services.mozilla.com/wpush/v2/SECRET-moz',
    nf: 'https://web.push.apple.com/SECRET-nf',
    err: 'https://wns2-par02p.notify.windows.com/w/?token=SECRET-err',
    evil: 'https://evil.example.com/SECRET-evil',
    look: 'https://fcm.googleapis.com.evil.example/SECRET-look',
    cred: 'https://u:p@fcm.googleapis.com/fcm/send/SECRET-cred',
    port: 'https://fcm.googleapis.com:8443/fcm/send/SECRET-port',
  };
  const status = { ok1: 201, gone: 410, moz: 201, nf: 404, err: 500 };
  const digest = { pending_count: 1, unstaffed: [{ course: 'Taolu', date: '2026-12-01', start_time: '19:00:00', end_time: '20:30', level: 1 }],
    subscriptions: Object.values(S).map(sub) };
  const bodies = [];
  const route = (url, init) => {
    if (url === DIGEST_URL) return json(digest);
    if (url === PURGE_URL) return json(1);
    const name = Object.keys(S).find((n) => S[n] === url);
    assert.ok(name in status, `requête inattendue vers ${new URL(url).host}`);
    assert.equal(init.redirect, 'manual');
    bodies.push({ name, body: new Uint8Array(init.body), auth: init.headers.Authorization });
    return new Response(null, { status: status[name] });
  };
  await withStubs(route, async (calls, logs) => {
    assert.deepEqual(await run(env, NOW), { pending: 1, unstaffed: 1, purged: 2 });
    // Purge : exactement une fois par endpoint 404/410, jamais pour 500 / 2xx.
    const purges = calls.filter((c) => c.url === PURGE_URL).map((c) => JSON.parse(c.init.body).p_endpoint).sort();
    assert.deepEqual(purges, [S.gone, S.nf].sort());
    // Envois : 1er message à ok1, gone, moz, nf, err ; 2e message sans les expirés.
    assert.deepEqual(bodies.map((b) => b.name), ['ok1', 'gone', 'moz', 'nf', 'err', 'ok1', 'moz', 'err']);
    // Hôtes refusés : jamais contactés, journal = hôte seul.
    assert.ok(!calls.some((c) => /evil|SECRET-(cred|port)/.test(c.url)));
    for (const h of ['evil.example.com', 'fcm.googleapis.com.evil.example']) assert.ok(logs.some((l) => l.includes(`hôte non autorisé) : ${h}`)), h);
    assert.ok(logs.some((l) => l.includes('identifiants interdits')) && logs.some((l) => l.includes('port non standard')));
    assert.ok(!logs.some((l) => l.includes('SECRET')), 'aucun endpoint complet dans les journaux');
    // Un seul JWT VAPID par origine (signature ECDSA aléatoire : en-têtes identiques = cache).
    const byOrigin = new Map();
    for (const b of bodies) {
      const o = new URL(S[b.name]).origin;
      byOrigin.set(o, (byOrigin.get(o) ?? new Set()).add(b.auth));
    }
    assert.equal(byOrigin.size, 4);
    for (const set of byOrigin.values()) assert.equal(set.size, 1);
    // Contenu déchiffré : tag et lien.
    const m1 = await decrypt(bodies[0].body, k), m2 = await decrypt(bodies[5].body, k);
    assert.deepEqual([m1.tag, m1.url], ['pending', '#/admin']);
    assert.deepEqual([m2.tag, m2.url], ['unstaffed:2026-12-01:19:00:Taolu', '#/calendrier']);
  });
});

test('budget de sous-requêtes partagé entre envois et purges', async () => {
  const env = await vapidEnv();
  const k = await uaKeys();
  const digest = { pending_count: 1, unstaffed: [{ course: 'Taolu', date: '2026-12-01', start_time: '19:00', level: 1 }],
    subscriptions: Array.from({ length: 40 }, (_, i) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, p256dh: k.p256dh, auth: k.authB64 })) };
  await withStubs((url) => (url === DIGEST_URL ? json(digest) : url === PURGE_URL ? json(1) : new Response(null, { status: 410 })),
    async (calls) => {
      const r = await run(env, NOW);
      assert.equal(calls.length - 1, MAX_SUBREQUESTS);
      assert.ok(calls.length <= 50);
      const purges = calls.filter((c) => c.url === PURGE_URL).length;
      assert.equal(r.purged, purges);
      assert.ok(purges >= 22 && purges <= 23);
      assert.deepEqual([r.pending, r.unstaffed], [0, 0]);   // aucun envoi accepté : rien n'est marqué envoyé
    });
});
