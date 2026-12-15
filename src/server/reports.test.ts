import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import type { Geocoder } from './streets.ts';

const street = { name: 'Avenue Kasa-Vubu', commune: 'Kasa-Vubu', cls: 'primary',
  geometry: { type: 'LineString' as const, coordinates: [[15.30, -4.33], [15.31, -4.33]] }, bbox: [15.30, -4.33, 15.31, -4.33] as [number, number, number, number] };
const geocoder: Geocoder = { async search() { return [street]; } };

test('drivers report, confirm and clear what they see; nothing about them is shown', async () => {
  let t = 1_000_000;
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), now: () => t });
  let ip = 1; const post = (body: object) => app.inject({ method: 'POST', url: '/api/incidents', payload: body, remoteAddress: `10.0.0.${ip++}` });
  assert.equal((await post({ kind: 'meteor', lat: -4.33, lng: 15.3 })).statusCode, 400);
  const a = (await post({ kind: 'pothole', lat: -4.33, lng: 15.305 })).json().incident;
  assert.deepEqual(Object.keys(a).sort(), ['confirms', 'createdAt', 'expiresAt', 'id', 'kind', 'lat', 'lng']);
  const again = (await post({ kind: 'pothole', lat: -4.3301, lng: 15.3051 })).json().incident;   // same spot: a confirmation
  assert.equal(again.id, a.id); assert.equal(again.confirms, 1);
  const list = async () => (await app.inject('/api/incidents?bbox=15.29,-4.34,15.32,-4.32')).json().incidents;
  assert.equal((await list()).length, 1);
  await app.inject({ method: 'POST', url: `/api/incidents/${a.id}/vote`, payload: { still: false }, remoteAddress: '10.0.1.1' });
  await app.inject({ method: 'POST', url: `/api/incidents/${a.id}/vote`, payload: { still: false }, remoteAddress: '10.0.1.1' });
  assert.equal((await list()).length, 1);                                   // one person counts once
  await app.inject({ method: 'POST', url: `/api/incidents/${a.id}/vote`, payload: { still: false }, remoteAddress: '10.0.1.2' });
  assert.equal((await list()).length, 0);                                   // two "gone" remove it
  const acc = (await post({ kind: 'accident', lat: -4.33, lng: 15.302 })).json().incident;
  t += 3 * 3_600_000;
  assert.ok(!(await list()).some((i: { id: string }) => i.id === acc.id));   // accidents expire after 2 h
});

test('street search and report: honest about where the level comes from', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), geocoder, demoTraffic: true });
  const found = (await app.inject('/api/streets?q=kasa')).json().streets;
  assert.equal(found[0].commune, 'Kasa-Vubu');
  await app.inject({ method: 'POST', url: '/api/incidents', payload: { kind: 'works', lat: -4.3301, lng: 15.305 } });
  const r = (await app.inject({ method: 'POST', url: '/api/street-report', payload: { name: street.name, cls: street.cls, geometry: street.geometry } })).json().report;
  assert.equal(r.source, 'demo');                          // no real drivers on it yet
  assert.equal(r.incidents.length, 1);
  const none = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), geocoder });
  const r2 = (await none.inject({ method: 'POST', url: '/api/street-report', payload: { name: street.name, cls: street.cls, geometry: street.geometry } })).json().report;
  assert.equal(r2.source, 'none'); assert.equal(r2.level, null);
});
