import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleExtras } from './google-extras.ts';
import { memoryDocs } from './persist.ts';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';

const T = Date.UTC(2026, 11, 16, 10, 0);
function fakeGoogle(opts: { pano?: boolean } = {}) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    const u = String(url); calls.push(u.split('?')[0]);
    if (u.includes('/streetview/metadata')) return Response.json(opts.pano === false ? { status: 'ZERO_RESULTS' } : { status: 'OK', pano_id: 'P1', date: '2023-04' });
    if (u.includes('/maps/api/streetview')) return new Response(Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
    if (u.includes('searchNearby')) return Response.json({ places: [{ id: 'a', displayName: { text: 'Total Gombe' }, location: { latitude: -4.31, longitude: 15.30 }, shortFormattedAddress: 'Bd du 30 Juin' }] });
    if (u.includes('geocode')) return Response.json({ status: 'OK', results: [{ formatted_address: 'Av. Kasa-Vubu 12, Kalamu, Kinshasa, République démocratique du Congo', geometry: { location: { lat: -4.34, lng: 15.31 } } }] });
    if (u.includes('weather.googleapis')) return Response.json({ temperature: { degrees: 29.4 }, feelsLikeTemperature: { degrees: 33 }, weatherCondition: { type: 'LIGHT_RAIN', description: { text: 'Pluie légère' }, iconBaseUri: 'https://maps.gstatic.com/weather/v1/drizzle' }, precipitation: { probability: { percent: 70 }, qpf: { quantity: 0.4 } }, isDaytime: true });
    if (u.includes('airquality')) return Response.json({ indexes: [{ code: 'uaqi', aqi: 58, category: 'Qualité de l’air modérée', dominantPollutant: 'pm25', color: { red: 1, green: 0.8, blue: 0.2 } }] });
    return new Response('no', { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

test('each Google extra is cached, and stops at its daily cap', async () => {
  const { f, calls } = fakeGoogle();
  const g = googleExtras({ key: 'k', fetch: f, caps: { nearby: 2, geocode: 1 } });
  assert.equal((await g.nearby('fuel', -4.312, 15.301, T))![0].name, 'Total Gombe');
  await g.nearby('fuel', -4.313, 15.302, T + 1000);                    // same ~1 km square: cached
  assert.equal(calls.filter(c => c.includes('searchNearby')).length, 1);
  await g.nearby('hospital', -4.31, 15.30, T); assert.equal(await g.nearby('pharmacy', -4.31, 15.30, T), null, 'cap of 2 reached');
  assert.equal((await g.geocode('Kasa-Vubu 12', T))![0].name, 'Av. Kasa-Vubu 12, Kalamu, Kinshasa');
  assert.equal(await g.geocode('Avenue du Commerce', T), null, 'cap of 1 reached');
  assert.deepEqual(g.status(T).used, { nearby: 2, geocode: 1 });
  assert.equal(g.status(T + 86_400_000).used.nearby, 0, 'a new day starts again');
  assert.equal(await g.nearby('fuel', -1.0, 20.0, T), null, 'outside Kinshasa: nothing asked');
});

test('weather and air: one shared answer, rain read from the condition', async () => {
  const { f, calls } = fakeGoogle();
  const g = googleExtras({ key: 'k', fetch: f, airQuality: true });
  const w = (await g.weather(T))!; await g.weather(T + 5 * 60_000);
  assert.deepEqual([w.tempC, w.raining, w.heavy, w.rainChance, w.text], [29.4, true, false, 70, 'Pluie légère']);
  assert.equal(calls.filter(c => c.includes('weather')).length, 1);
  const a = (await g.air(T))!; assert.equal(a.aqi, 58); assert.equal(a.color, '#ffcc33');
});

test('Street View: checks for a photo first (free), serves it, and caches it in Firestore', async () => {
  const docs = memoryDocs(), one = fakeGoogle();
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => T, extras: googleExtras({ key: 'k', fetch: one.f, docs, streetView: true }) });
  const r = await app.inject('/api/streetview.jpg?lat=-4.31&lng=15.30');
  assert.equal(r.statusCode, 200); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.equal(r.rawPayload.length, 6);
  const two = fakeGoogle(), again = googleExtras({ key: 'k', fetch: two.f, docs, streetView: true });   // a restart
  assert.ok(await again.streetView(-4.31, 15.30, T + 1000)); assert.equal(two.calls.length, 0);
  const none = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => T, extras: googleExtras({ key: 'k', fetch: fakeGoogle({ pano: false }).f, streetView: true }) });
  assert.equal((await none.inject('/api/streetview.jpg?lat=-4.31&lng=15.30')).statusCode, 404);
  assert.deepEqual((await app.inject('/api/weather')).json().weather.raining, true);
  assert.equal((await app.inject('/api/nearby?kind=fuel&lat=-4.31&lng=15.30')).json().places.length, 1);
  assert.equal((await app.inject('/api/nearby?kind=casino&lat=-4.31&lng=15.30')).statusCode, 400);
});

test('Street View and air quality stay off unless turned on (no Kinshasa coverage when checked)', async () => {
  const { f, calls } = fakeGoogle();
  const g = googleExtras({ key: 'k', fetch: f });
  assert.equal(await g.streetView(-4.31, 15.30, T), null); assert.equal(await g.air(T), null); assert.equal(calls.length, 0);
});
