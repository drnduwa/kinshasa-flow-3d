import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleTraffic, type GoogleTraffic } from './google-traffic.ts';
import { googleRoads, roadFeatures, windowOf, type Corridor } from './google-roads.ts';
import { memoryDocs } from './persist.ts';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';

/** A fake Google answering every trip with one slow stretch along a fixed street, counting calls. */
function fake() {
  let calls = 0;
  const f = (async () => {
    calls++;
    return new Response(JSON.stringify({ routes: [{ polyline: { encodedPolyline: '' }, travelAdvisory: {} }] }));
  }) as unknown as typeof fetch;
  return { f, count: () => calls };
}
const stub = (level = 'modere'): GoogleTraffic & { n: number } => {
  const g = { n: 0, status: () => ({ on: true, usedToday: 0, dailyMax: 30, roadsUsed: 0, roadsMax: 18 }),
    async along() { g.n++; return [{ coords: [[15.30, -4.33], [15.31, -4.33]] as Array<[number, number]>, level: level as 'modere' }]; } };
  return g;
};
const two: Corridor[] = [{ id: 'a', name: 'Road A', from: [-4.33, 15.30], to: [-4.33, 15.31] }, { id: 'b', name: 'Road B', from: [-4.34, 15.30], to: [-4.34, 15.31] }];
const KIN = (h: number) => Date.UTC(2026, 11, 16, h - 1, 10);   // h o'clock in Kinshasa (UTC+1)

test('the main roads get their own share of the daily calls; routes keep the rest', async () => {
  const { f, count } = fake();
  const g = googleTraffic({ key: 'k', dailyMax: 5, roadsMax: 3, fetch: f, cacheMs: 0 });
  for (let i = 0; i < 4; i++) await g.along([-4.3 - i / 10, 15.3], [-4.3, 15.4], KIN(9), 'roads');
  assert.equal(count(), 3, 'roads stop at their share');
  for (let i = 0; i < 4; i++) await g.along([-4.3 - i / 10, 15.2], [-4.3, 15.4], KIN(9));
  assert.equal(count(), 5, 'routes use the other 2 calls');
  assert.deepEqual(g.status(KIN(9)), { on: true, usedToday: 5, dailyMax: 5, roadsUsed: 3, roadsMax: 3 });
});

test('the main roads are sampled once per window (morning, midday, evening), and once at night if never sampled', async () => {
  assert.equal(windowOf(KIN(8)), '2026-12-16:am'); assert.equal(windowOf(KIN(12)), '2026-12-16:mid'); assert.equal(windowOf(KIN(22)), null);
  const g = stub(), roads = googleRoads({ google: g, corridors: two });
  assert.equal(await roads.tick(KIN(22)), true, 'first ever round runs even at night');
  assert.equal(g.n, 2);
  assert.equal(await roads.tick(KIN(23)), false, 'not again that night');
  assert.equal(await roads.tick(KIN(8)), true); assert.equal(await roads.tick(KIN(10)), false);
  assert.equal(await roads.tick(KIN(12)), true); assert.equal(g.n, 6);
  assert.equal(roads.snapshot()!.stretches[0].road, 'Road A');
});

test('a restart reuses the round saved in Firestore instead of calling Google again', async () => {
  const docs = memoryDocs(), g1 = stub();
  await googleRoads({ google: g1, docs, corridors: two }).tick(KIN(8));
  const g2 = stub(), again = googleRoads({ google: g2, docs, corridors: two });
  assert.equal(await again.tick(KIN(9)), false); assert.equal(g2.n, 0);
  assert.equal(again.snapshot()!.stretches.length, 2);
});

test("the map's traffic shows Google's main roads, labelled, and stops showing them after 8 hours", async () => {
  const g = stub('bouchon'), roads = googleRoads({ google: g, corridors: two });
  await roads.tick(KIN(8));
  const box = { w: 15.2, s: -4.4, e: 15.4, n: -4.3 };
  assert.equal(roadFeatures(roads.snapshot(), box, KIN(9)).length, 2);
  assert.equal(roadFeatures(roads.snapshot(), box, KIN(8) + 9 * 3_600_000).length, 0);
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => KIN(9), google: g, roads });
  const fc = (await app.inject('/api/traffic?bbox=15.2,-4.4,15.4,-4.3')).json();
  assert.equal(fc.features.length, 2);
  assert.deepEqual([fc.features[0].properties.source, fc.features[0].properties.level, fc.features[0].properties.road], ['google', 'bouchon', 'Road A']);
});

test('a round where some roads got no answer is finished on the next look, without asking the answered roads again', async () => {
  let fail = true; const asked: string[] = [];
  const g: GoogleTraffic = { status: () => ({ on: true, usedToday: 0, dailyMax: 30, roadsUsed: 0, roadsMax: 18 }),
    async along(from) { asked.push(String(from[0])); if (fail && from[0] === -4.34) return null; return [{ coords: [[15.30, from[0]], [15.31, from[0]]] as Array<[number, number]>, level: 'modere' }]; } };
  const roads = googleRoads({ google: g, corridors: two });
  assert.equal(await roads.tick(KIN(22)), true);
  assert.equal(roads.snapshot()!.partial, true); assert.equal(roads.snapshot()!.stretches.length, 1);
  fail = false; asked.length = 0;
  assert.equal(await roads.tick(KIN(23)), true, 'tried again at night because the first round was partial');
  assert.deepEqual(asked, ['-4.34'], 'only the missing road');
  assert.equal(roads.snapshot()!.partial, undefined); assert.equal(roads.snapshot()!.stretches.length, 2);
  assert.equal(await roads.tick(KIN(23) + 60_000), false);
});
