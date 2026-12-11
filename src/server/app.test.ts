import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, tripHash } from './app.ts';
import { Store } from './store.ts';
import { drive, fakeOsrm } from './testkit.ts';
import { levelFor } from '../shared/traffic.ts';

const T0 = Date.UTC(2026, 11, 11, 16, 30); // 17:30 in Kinshasa
const BBOX = '15.29,-4.34,15.33,-4.32';

async function sendTrip(app: ReturnType<typeof buildApp>, id: string, kmh: number, t0: number) {
  const res = await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, vehicle: 'car', points: drive(kmh, 2, t0) } });
  assert.equal(res.statusCode, 200);
  await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, end: true, points: [] } });
  return res.json();
}

test('levels follow the plan thresholds', () => {
  assert.equal(levelFor(30, 40), 'fluide');
  assert.equal(levelFor(20, 40), 'modere');
  assert.equal(levelFor(8, 40), 'bouchon');
  assert.equal(levelFor(3, 40), 'bloque');
});

test('a street shows live traffic only after 3 different trips', async () => {
  let now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now });
  await sendTrip(app, 'trip-aaaa-0001', 10, T0 + 10 * 60_000);
  await sendTrip(app, 'trip-aaaa-0002', 10, T0 + 10 * 60_000);
  let fc = (await app.inject({ url: `/api/traffic?bbox=${BBOX}` })).json();
  assert.equal(fc.features.length, 0, 'two trips are not enough');
  await sendTrip(app, 'trip-aaaa-0003', 10, T0 + 10 * 60_000);
  fc = (await app.inject({ url: `/api/traffic?bbox=${BBOX}` })).json();
  assert.ok(fc.features.length > 0);
  const f = fc.features[0].properties;
  assert.equal(f.source, 'live');
  assert.equal(f.level, 'bouchon'); // 10 km/h on a 40 km/h street
  assert.ok(f.trips >= 3);
  now += 60 * 60_000; // an hour later the live data has expired
  fc = (await app.inject({ url: `/api/traffic?bbox=${BBOX}` })).json();
  assert.ok(fc.features.every((x: any) => x.properties.source !== 'live'));
});

test('the same hour next week shows the usual traffic', async () => {
  let now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now });
  for (const id of ['trip-bbbb-0001', 'trip-bbbb-0002', 'trip-bbbb-0003']) await sendTrip(app, id, 10, T0 + 10 * 60_000);
  now += 7 * 86_400_000;
  const fc = (await app.inject({ url: `/api/traffic?bbox=${BBOX}` })).json();
  assert.ok(fc.features.length > 0);
  assert.equal(fc.features[0].properties.source, 'usual');
});

test('routes are costed with known traffic', async () => {
  const now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now });
  for (const id of ['trip-cccc-0001', 'trip-cccc-0002', 'trip-cccc-0003']) await sendTrip(app, id, 10, T0 + 10 * 60_000);
  const res = await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' });
  assert.equal(res.statusCode, 200);
  const r = res.json().routes[0];
  assert.ok(r.trafficDurationS > r.durationS, 'the jam makes the trip longer');
  assert.ok(r.spans.some((s: any) => s.level === 'bouchon'));
});

test('bad input is refused', async () => {
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789' });
  assert.equal((await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: 'x', points: [] } })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/traffic?bbox=1,2,3' })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/route?from=48.8,2.3&to=-4.33,15.31' })).statusCode, 400);
});

test('trip hashes change every day', () => {
  assert.notEqual(tripHash('s', 'trip', T0), tripHash('s', 'trip', T0 + 86_400_000));
});

test('sample traffic for testing puts a jam on the first route and shows it on the map', async () => {
  const now = T0;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, demoTraffic: true });
  const health = (await app.inject({ url: '/api/health' })).json();
  assert.equal(health.demoTraffic, true);
  const r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.ok(r.spans.some((s: any) => s.level === 'bouchon'), 'jam on the route');
  assert.ok(r.trafficDurationS > r.durationS);
  const fc = (await app.inject({ url: `/api/traffic?bbox=${BBOX}` })).json();
  assert.ok(fc.features.some((f: any) => f.properties.demo && f.properties.level === 'bouchon'), 'jam shown on the map');
});

test('without the switch there is no sample traffic', async () => {
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => T0 });
  const r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.equal(r.spans.length, 0);
});
