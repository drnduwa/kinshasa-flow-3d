import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePolyline, googleLookup, googleTraffic } from './google-traffic.ts';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { drive, fakeOsrm } from './testkit.ts';

const T0 = Date.UTC(2026, 11, 11, 16, 30);

/** Encode [lng, lat] points as a Google polyline, to fake Google's answer. */
function encode(pts: Array<[number, number]>) {
  let out = '', pl = 0, pg = 0;
  const one = (v: number) => { let x = v < 0 ? ~(v << 1) : v << 1; while (x >= 0x20) { out += String.fromCharCode((0x20 | (x & 0x1f)) + 63); x >>= 5; } out += String.fromCharCode(x + 63); };
  for (const [lng, lat] of pts) { const a = Math.round(lat * 1e5), g = Math.round(lng * 1e5); one(a - pl); one(g - pg); pl = a; pg = g; }
  return out;
}

test("decodes Google's polyline example", () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('a point near a Google stretch takes its level; far away it takes none', () => {
  const look = googleLookup([{ coords: [[15.30, -4.33], [15.31, -4.33]], level: 'bouchon' }])!;
  assert.equal(look([15.305, -4.3301]), 'bouchon');   // ~11 m away
  assert.equal(look([15.305, -4.335]), null);          // ~550 m away
  assert.equal(googleLookup([]), null);
});

/** A fake Google that jams the whole street from 15.30 to 15.31 and counts calls. */
function fakeGoogle() {
  const calls: Array<{ headers: Record<string, string>; body: any }> = [];
  const f = (async (_url: string, init: RequestInit) => {
    calls.push({ headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const pts: Array<[number, number]> = Array.from({ length: 11 }, (_, k) => [15.30 + k * 0.001, -4.33]);
    return new Response(JSON.stringify({ routes: [{ polyline: { encodedPolyline: encode(pts) },
      travelAdvisory: { speedReadingIntervals: [{ startPolylinePointIndex: 0, endPolylinePointIndex: 10, speed: 'TRAFFIC_JAM' }] } }] }));
  }) as unknown as typeof fetch;
  return { f, calls };
}

test('Google is off without a key, asks for traffic on the route, caches nearby trips and keeps to its daily cap', async () => {
  assert.equal(await googleTraffic({}).along([-4.33, 15.30], [-4.33, 15.31], T0), null);
  const { f, calls } = fakeGoogle();
  const g = googleTraffic({ key: 'k', dailyMax: 2, fetch: f });
  const v = await g.along([-4.33, 15.30], [-4.33, 15.31], T0);
  assert.equal(v?.[0].level, 'bouchon');
  assert.equal(calls[0].headers['X-Goog-Api-Key'], 'k');
  assert.deepEqual(calls[0].body.extraComputations, ['TRAFFIC_ON_POLYLINE']);
  await g.along([-4.3301, 15.3001], [-4.33, 15.31], T0 + 60_000);   // same trip, within 10 minutes: no new call
  assert.equal(calls.length, 1);
  await g.along([-4.34, 15.30], [-4.33, 15.31], T0);
  assert.equal(await g.along([-4.35, 15.30], [-4.33, 15.31], T0), null, 'third new trip of the day is over the cap');
  assert.equal(calls.length, 2);
  assert.deepEqual(g.status(T0), { on: true, usedToday: 2, dailyMax: 2, roadsUsed: 0, roadsMax: 0 });
  await g.along([-4.35, 15.30], [-4.33, 15.31], T0 + 86_400_000);
  assert.equal(calls.length, 3, 'the cap starts again the next day');
});

test("routes take Google's traffic only where members' trips don't cover the street now, and say where it came from", async () => {
  const { f } = fakeGoogle();
  const now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, google: googleTraffic({ key: 'k', fetch: f }) });
  assert.equal((await app.inject({ url: '/api/config' })).json().sources.google, true);
  let r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.ok(r.sources.google > 0 && r.sources.live === 0);
  assert.ok(r.spans.every((s: any) => s.source === 'google' && s.level === 'bouchon'));
  assert.ok(r.trafficDurationS > r.durationS);

  // Three members are driving the street right now: their trips win over Google.
  for (const id of ['trip-gggg-0001', 'trip-gggg-0002', 'trip-gggg-0003']) {
    await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, vehicle: 'car', points: drive(10, 2, T0 + 10 * 60_000) } });
    await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, end: true, points: [] } });
  }
  r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.ok(r.sources.live > 0, 'members trips counted');
  assert.ok(r.spans.some((s: any) => s.source === 'live'));
});

test('without Google the app works the same and says so', async () => {
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => T0 });
  assert.equal((await app.inject({ url: '/api/config' })).json().sources.google, false);
  const r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.deepEqual(r.sources, { live: 0, usual: 0, google: 0, sample: 0, reports: 0 });
});

test('street reports along the route are counted', async () => {
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => T0 });
  const r0 = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  const [lng, lat] = r0.coords[Math.floor(r0.coords.length / 2)];
  assert.equal((await app.inject({ method: 'POST', url: '/api/incidents', payload: { kind: 'accident', lat, lng } })).statusCode < 300, true);
  const r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31' })).json().routes[0];
  assert.equal(r.sources.reports, 1);
});
