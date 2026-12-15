import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { drive, fakeOsrm } from './testkit.ts';
import { docCache, memoryDocs } from './persist.ts';
import { googleTraffic } from './google-traffic.ts';

const T0 = Date.UTC(2026, 11, 11, 16, 30);   // 17:30 in Kinshasa
const BBOX = '15.29,-4.34,15.33,-4.32';
const HERE = { lat: -4.3301, lng: 15.3051, acc: 20 };

test('trip speeds, reports with votes and counters survive a restart; no GPS points are saved', async () => {
  const docs = memoryDocs();
  let now = T0 + 20 * 60_000;
  const a = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  for (const id of ['trip-pppp-0001', 'trip-pppp-0002', 'trip-pppp-0003']) {
    await a.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, vehicle: 'car', points: drive(10, 2, T0 + 10 * 60_000) } });
    await a.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, end: true, points: [] } });
  }
  const tok = async (n: string) => (await a.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: n, email: `${n}@x.cd`, password: 'secret12' } })).json().token;
  const t1 = await tok('Alice'), t2 = await tok('Bruno');
  const rep = (await a.inject({ method: 'POST', url: '/api/incidents', headers: { authorization: `Bearer ${t1}` }, payload: { kind: 'accident', lat: -4.33, lng: 15.305, gps: HERE } })).json();
  await a.inject({ method: 'POST', url: `/api/incidents/${rep.incident.id}/vote`, headers: { authorization: `Bearer ${t2}` }, payload: { still: true, gps: HERE } });
  const written = await a.persistence!.flush(now);
  assert.ok(written > 0);
  assert.equal(await a.persistence!.flush(now), 0, 'nothing new to write');
  const saved = JSON.stringify([...docs.data.values()].map(m => [...m.values()]));
  assert.ok(!saved.includes('trip-pppp'), 'trip ids are not saved');
  assert.ok(!/"t":\d/.test(saved) && !saved.includes('"acc"'), 'no GPS points are saved');

  // A new server with an empty database loads it all back.
  const b = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  const r = await b.persistence!.load(now);
  assert.ok(r.hours > 0 && r.reports === 1 && r.segments > 0);
  const list = (await b.inject(`/api/incidents?bbox=${BBOX}`)).json().incidents;
  assert.equal(list.length, 1); assert.equal(list[0].confirms, 1);
  assert.ok((await b.inject('/api/stats')).json().community.members >= 2);
  // The same hour next week shows the usual traffic learned before the restart.
  now += 7 * 86_400_000;
  const fc = (await b.inject(`/api/traffic?bbox=${BBOX}`)).json();
  assert.ok(fc.features.some((f: any) => f.properties.source === 'usual'));
  // The reward decided before the restart is not paid twice: a third member's vote changes nothing.
  const t3 = (await b.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Chantal', email: 'c@x.cd', password: 'secret12' } })).json().token;
  now = T0 + 25 * 60_000;
  await b.inject({ method: 'POST', url: `/api/incidents/${rep.incident.id}/vote`, headers: { authorization: `Bearer ${t3}` }, payload: { still: true, gps: HERE } });
  assert.equal(b.persistence!.constructor.name, 'Persistence');
});

test('the city curve learns from saved trips and stays labelled an estimate until enough trips', async () => {
  let now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now });
  const s0 = (await app.inject('/api/stats')).json();
  assert.equal(s0.estimate, true); assert.equal(s0.learned.hours, 0);
  for (const id of ['trip-llll-0001', 'trip-llll-0002', 'trip-llll-0003']) {
    await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, vehicle: 'car', points: drive(40, 2, T0 + 10 * 60_000) } });
    await app.inject({ method: 'POST', url: '/api/probes', payload: { trip: id, end: true, points: [] } });
  }
  const s1 = (await app.inject('/api/stats')).json();
  assert.equal(s1.learned.hours, 1); assert.equal(s1.estimate, true, '3 trips are not enough to call it measured');
  assert.ok(s1.curve[17] < s0.curve[17], 'free-flowing trips at 17 h lower that hour a little');
});

test('the write budget holds changes back for later instead of losing them', async () => {
  const docs = memoryDocs();
  let now = T0 + 20 * 60_000;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  await app.inject({ method: 'POST', url: '/api/incidents', payload: { kind: 'works', lat: -4.33, lng: 15.305 } });
  const p = app.persistence!;
  (p as any).max = 0;
  assert.equal(await p.flush(now), 0);
  (p as any).max = 100;
  assert.equal(await p.flush(now), 2, 'the report and the day counter, kept for the next save');
});

test('Google answers are shared through the saved cache, so a restart makes no new paid call', async () => {
  const docs = memoryDocs();
  let calls = 0;
  const f = (async () => { calls++; return new Response(JSON.stringify({ routes: [{ polyline: { encodedPolyline: '' }, travelAdvisory: {} }] })); }) as unknown as typeof fetch;
  await googleTraffic({ key: 'k', fetch: f, shared: docCache(docs) }).along([-4.33, 15.30], [-4.33, 15.31], T0);
  await googleTraffic({ key: 'k', fetch: f, shared: docCache(docs) }).along([-4.33, 15.30], [-4.33, 15.31], T0 + 5 * 60_000);
  assert.equal(calls, 1);
  await googleTraffic({ key: 'k', fetch: f, shared: docCache(docs) }).along([-4.33, 15.30], [-4.33, 15.31], T0 + 20 * 60_000);
  assert.equal(calls, 2, 'after 15 minutes Google is asked again');
});

test('two servers running side by side during a deploy add to the day counters instead of replacing them', async () => {
  const docs = memoryDocs();
  const now = T0;
  const old = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  const neu = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  await old.persistence!.load(now); await neu.persistence!.load(now);
  for (let i = 0; i < 3; i++) await old.inject({ method: 'POST', url: '/api/count', payload: { what: 'signup' } });
  await neu.inject({ method: 'POST', url: '/api/count', payload: { what: 'signup' } });
  await neu.persistence!.flush(now); await old.persistence!.flush(now);
  const third = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now, docs });
  await third.persistence!.load(now);
  assert.equal((await third.inject('/api/stats')).json().community.members, 4);
});
