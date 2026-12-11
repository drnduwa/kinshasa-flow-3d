import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observationsFromMatch } from './osrm.ts';
import { drive, fakeOsrm } from './testkit.ts';

test('speed per segment comes from distance over real time between fixes', async () => {
  const pts = drive(18, 0.5, 0);
  const obs = observationsFromMatch(await fakeOsrm.match(pts), pts);
  assert.ok(obs.length > 0);
  for (const o of obs) assert.ok(Math.abs(o.speedKmh - 18) < 1, `got ${o.speedKmh}`);
  assert.ok(obs.every(o => Number.isFinite(o.a[0]) && Number.isFinite(o.b[1])));
});

test('no match gives no observations', () => {
  assert.deepEqual(observationsFromMatch({ code: 'NoMatch' }, []), []);
});

test('impossible speeds are dropped', async () => {
  const pts = drive(18, 0.3, 0).map((p, i) => ({ ...p, t: i * 100 })); // 50 m in 0.1 s
  assert.equal(observationsFromMatch(await fakeOsrm.match(pts), pts).length, 0);
});
