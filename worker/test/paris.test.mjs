import test from 'node:test';
import assert from 'node:assert/strict';
import { parisHour, parisDate, isEightAmParis, daysBetween } from '../src/paris.js';

test('heure d\'été : 06:00 UTC = 8 h Paris', () => {
  assert.equal(parisHour(new Date('2026-07-15T06:00:00Z')), 8);
  assert.ok(isEightAmParis(new Date('2026-07-15T06:00:00Z')));
  assert.ok(!isEightAmParis(new Date('2026-07-15T07:00:00Z')));
});
test('heure d\'hiver : 07:00 UTC = 8 h Paris', () => {
  assert.ok(isEightAmParis(new Date('2026-12-10T07:00:00Z')));
  assert.ok(!isEightAmParis(new Date('2026-12-10T06:00:00Z')));
});
test('changements d\'heure 2026 (29 mars, 25 octobre)', () => {
  assert.ok(isEightAmParis(new Date('2026-03-29T06:00:00Z')));   // déjà heure d'été
  assert.ok(isEightAmParis(new Date('2026-03-28T07:00:00Z')));   // veille : hiver
  assert.ok(isEightAmParis(new Date('2026-10-25T07:00:00Z')));   // déjà heure d'hiver
  assert.ok(isEightAmParis(new Date('2026-10-24T06:00:00Z')));   // veille : été
});
test('date Paris passe minuit', () => {
  assert.equal(parisDate(new Date('2026-12-10T23:30:00Z')), '2026-12-11');
  assert.equal(daysBetween('2026-12-10', '2026-12-12'), 2);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
});
