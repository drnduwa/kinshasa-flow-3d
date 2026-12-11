import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TripBuffer, TRIM_M, IDLE_MS } from './trips.ts';
import { metres } from './geo.ts';
import { drive } from './testkit.ts';

test('drops the first 300 m and holds back the last 300 m', () => {
  const pts = drive(36, 2, 0); // 100 m per fix
  const buf = new TripBuffer(() => 0);
  const out = buf.add('trip', pts);
  assert.ok(out.length > 2);
  assert.ok(metres(pts[0], out[0]) >= TRIM_M, 'start is trimmed');
  const tail = metres(out.at(-1)!, pts.at(-1)!);
  assert.ok(tail >= TRIM_M, `end is held back (${tail} m)`);
});

test('the held tail is thrown away when the trip ends', () => {
  const pts = drive(36, 2, 0);
  const buf = new TripBuffer(() => 0);
  const first = buf.add('trip', pts);
  const last = buf.add('trip', [], true);
  assert.deepEqual(last, []);
  assert.equal(buf.size, 0);
  assert.ok(first.length > 0);
});

test('batches connect: each new batch starts with the previous batch end', () => {
  const pts = drive(36, 3, 0);
  const buf = new TripBuffer(() => 0);
  const a = buf.add('trip', pts.slice(0, 15));
  const b = buf.add('trip', pts.slice(15));
  assert.deepEqual(b[0], a.at(-1));
});

test('rejects fixes outside Kinshasa, inaccurate fixes and jumps', () => {
  const clean = TripBuffer.clean([
    { lat: 48.85, lng: 2.35, t: 0 },
    { lat: -4.33, lng: 15.30, t: 10_000, acc: 120 },
    { lat: -4.33, lng: 15.30, t: 20_000, acc: 10 },
    { lat: -4.33, lng: 15.40, t: 30_000, acc: 10 }, // 11 km in 10 s
    { lat: -4.33, lng: 15.301, t: 40_000, acc: 10 },
  ], null);
  assert.equal(clean.length, 2);
});

test('quiet trips are forgotten', () => {
  let t = 0;
  const buf = new TripBuffer(() => t);
  buf.add('trip', drive(36, 0.2, 0));
  t = IDLE_MS + 1;
  buf.sweep();
  assert.equal(buf.size, 0);
});
