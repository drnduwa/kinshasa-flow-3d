import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPlace } from './check.ts';
import type { SegmentState } from '../shared/traffic.ts';

const at = { name: 'Avenue des Huileries', lat: -4.32, lng: 15.30, area: 'Lingwala' };
const seg = (src: 'live' | 'usual', speed: number, dx = 0, demo = false): SegmentState => ({ seg: `s${dx}${src}`, coords: [[15.30 + dx, -4.32], [15.3008 + dx, -4.32]],
  speedKmh: speed, freeflowKmh: 40, level: 'fluide', source: src, trips: 4, demo });
const now = Date.parse('2026-12-18T16:30:00Z');

test('members driving there now decide the level, with speed and delay', () => {
  const r = checkPlace(at, { states: [seg('live', 4), seg('usual', 35)], google: [], incidents: [], cityLoad: 0.5, now });
  assert.equal(r.source, 'live'); assert.equal(r.level, 'bloque'); assert.equal(r.speedKmh, 4); assert.equal(r.ageMin, 0);
  assert.ok(r.delayMinPerKm! > 5); assert.equal(r.forecast.length, 2);
});

test('Google reading of the road comes next; segments far away and demo samples are ignored', () => {
  const r = checkPlace(at, { states: [seg('live', 5, 0.05), seg('live', 5, 0, true)], incidents: [], cityLoad: 0.5, now,
    google: [{ at: now - 20 * 60_000, stretches: [{ level: 'modere', coords: [[15.2995, -4.3201], [15.3005, -4.3201]] }] }] });
  assert.equal(r.source, 'google'); assert.equal(r.level, 'modere'); assert.equal(r.ageMin, 20); assert.ok(r.confidence >= 65);
});

test('old Google readings are not used; with nothing measured it is a labelled estimate, slowed by reports there', () => {
  const g = [{ at: now - 4 * 3_600_000, stretches: [{ level: 'fluide' as const, coords: [[15.2995, -4.32], [15.3005, -4.32]] as Array<[number, number]> }] }];
  const calm = checkPlace(at, { states: [], google: g, incidents: [], cityLoad: 0.3, now });
  assert.equal(calm.source, 'estimate'); assert.equal(calm.confidence, 30);
  const acc = checkPlace(at, { states: [], google: g, cityLoad: 0.3, now,
    incidents: [{ id: 'a', kind: 'accident', lat: -4.3201, lng: 15.3001, createdAt: now - 10 * 60_000, expiresAt: now + 3_600_000, confirms: 2 }] });
  assert.ok(acc.ratio < calm.ratio); assert.deepEqual(acc.reports, [{ kind: 'accident', minutesAgo: 10 }]);
});

import { asksState, placeWords, placeLine } from './assistant.ts';
test('the assistant spots a question about a place and finds its words', () => {
  assert.ok(asksState('Comment est le trafic sur avenue Kananga ?'));
  assert.ok(asksState('Nzela ezali boni na Victoire sikoyo ?'));
  assert.ok(!asksState('Comment aller à Limete ?'));
  assert.equal(placeWords('Comment est le trafic sur Av kananga maintenant ?'), 'Av kananga');
  assert.equal(placeWords('Ça roule au rond-point Victoire ?'), 'rond-point Victoire');
  assert.equal(placeWords('Il y a des bouchons à Kintambo Magasin ?'), 'Kintambo Magasin');
  const line = placeLine({ name: 'Avenue Kananga', area: 'Selembao', level: 'bouchon', source: 'google', ageMin: 12, confidence: 80, speedKmh: 11, delayMinPerKm: 3.9, trips: 0,
    reports: [{ kind: 'accident', minutesAgo: 8 }], forecast: [{ ahead: 10, level: 'bouchon' }, { ahead: 60, level: 'modere' }] }, 'fr');
  assert.match(line, /embouteillé, environ 11 km\/h et \+3,9 min par km, lu sur Google \(il y a 12 min\), fiabilité 80 %/);
  assert.match(line, /accident \(il y a 8 min\)/); assert.match(line, /Dans 1 h : plutôt ralenti/);
});
