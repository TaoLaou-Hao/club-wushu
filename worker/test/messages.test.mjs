import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pendingMessage, unstaffedMessage, unstaffedTag, TAG_MAX } from '../src/messages.js';

// Liste blanche des ancres de clic, lue dans le service worker de la PWA (web/sw.js).
const swAllowed = new RegExp(readFileSync(new URL('../../web/sw.js', import.meta.url), 'utf8')
  .match(/const ALLOWED_HASH = \/(.+)\/;/)[1]);

test('messages sans donnée personnelle', () => {
  assert.equal(pendingMessage(2).body, '2 comptes à valider');
  assert.equal(pendingMessage(1).body, '1 compte à valider');
  const m = unstaffedMessage({ course: 'Sanda adultes', date: '2026-12-02', start_time: '18:00:00' }, '2026-11-30');
  assert.equal(m.body, 'Cours sans enseignant dans 2 jours : Sanda adultes mer. 18:00');
  assert.deepEqual(Object.keys(m).sort(), ['body', 'tag', 'title', 'url']);
});

test('liens de clic dans la liste blanche du service worker', () => {
  assert.equal(pendingMessage(3).url, '#/admin');
  assert.equal(unstaffedMessage({ course: 'Taolu', date: '2026-12-01', start_time: '19:00' }, '2026-11-30').url, '#/calendrier');
  assert.ok(swAllowed.test(pendingMessage(3).url));
  assert.ok(swAllowed.test(unstaffedMessage({ course: 'T', date: '2026-12-01', start_time: '19:00' }, '2026-11-30').url));
});

test('tags distincts par message, bornés à 60 caractères', () => {
  assert.equal(pendingMessage(2).tag, 'pending');
  const a = unstaffedMessage({ course: 'Sanda', date: '2026-12-02', start_time: '18:00:00' }, '2026-11-30');
  const b = unstaffedMessage({ course: 'Taolu', date: '2026-12-02', start_time: '18:00:00' }, '2026-11-30');
  const c = unstaffedMessage({ course: 'Sanda', date: '2026-12-02', start_time: '19:30:00' }, '2026-11-30');
  assert.equal(a.tag, 'unstaffed:2026-12-02:18:00:Sanda');
  assert.equal(new Set([a.tag, b.tag, c.tag, 'pending']).size, 4);
  const long = unstaffedTag({ course: 'Sanda compétition adultes confirmés et vétérans 🥋🥋🥋', date: '2026-12-02', start_time: '18:00' });
  assert.ok(long.length <= TAG_MAX && long.startsWith('unstaffed:2026-12-02:18:00:Sanda'));
  assert.ok(!/[\uD800-\uDBFF]$/.test(long), 'pas de demi-caractère');
});
