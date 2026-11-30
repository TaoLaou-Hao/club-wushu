// Génère une paire de clés VAPID (P-256). Node >= 20 (WebCrypto).
// Usage : node scripts/generate-vapid.mjs
// La clé publique va aussi dans la PWA (applicationServerKey) ; la privée reste secrète.
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
const b64u = (u) => Buffer.from(u).toString('base64url');

if (process.argv.includes('--json')) { console.log(JSON.stringify({ publicKey: b64u(raw), privateKey: jwk.d })); process.exit(0); }

console.log('VAPID_PUBLIC_KEY  (publique, à mettre dans la PWA et en secret Worker) :');
console.log(b64u(raw));
console.log('\nVAPID_PRIVATE_KEY (PRIVÉE, uniquement `wrangler secret put`, ne jamais commiter) :');
console.log(jwk.d);
