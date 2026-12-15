import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';

const T0 = Date.UTC(2026, 11, 11, 16, 30);
const SPOT = { lat: -4.3300, lng: 15.3050 };
const HERE = { lat: -4.3301, lng: 15.3051, acc: 20 };       // ~15 m away
const FAR = { lat: -4.36, lng: 15.28, acc: 20 };            // ~4 km away

async function setup() {
  let now = T0;
  const app = buildApp({ store: new Store(), osrm: fakeOsrm, salt: 'test-salt-0123456789', now: () => now });
  const tokens: string[] = [];
  for (const n of [1, 2, 3, 4]) {
    const r = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: `M${n}`, email: `m${n}@x.cd`, password: 'secret12', commune: 'Gombe', vehicle: 'car' } });
    tokens.push(r.json().token);
  }
  const h = (k: number) => ({ authorization: `Bearer ${tokens[k]}` });
  const bal = async (k: number) => (await app.inject({ url: '/api/wallet', headers: h(k) })).json().balance as number;
  const report = async (k: number, gps: object | null, at = SPOT, kind = 'accident') =>
    (await app.inject({ method: 'POST', url: '/api/incidents', headers: h(k), payload: { kind, ...at, gps } })).json();
  const vote = async (k: number | null, id: string, still: boolean, gps: object | null = HERE) =>
    (await app.inject({ method: 'POST', url: `/api/incidents/${id}/vote`, headers: k === null ? {} : h(k), payload: { still, gps } })).json();
  return { app, h, bal, report, vote, tick: (ms: number) => { now += ms; } };
}

test('a report pays nothing at once, and pays once another member at the spot confirms it', async () => {
  const s = await setup();
  const b0 = await s.bal(0);
  const r = await s.report(0, HERE);
  assert.equal(r.reward, 'pending'); assert.equal(r.pending, 2); assert.equal(await s.bal(0), b0);
  await s.vote(0, r.incident.id, true);                       // own vote: nothing
  await s.vote(null, r.incident.id, true);                    // visitor without an account: nothing
  await s.vote(1, r.incident.id, true, FAR);                  // member far away: nothing
  assert.equal(await s.bal(0), b0);
  await s.vote(2, r.incident.id, true);                       // member at the spot: paid
  assert.equal(await s.bal(0), b0 + 2);
  await s.vote(3, r.incident.id, true);                       // paid once only
  assert.equal(await s.bal(0), b0 + 2);
});

test('a report marked gone, or made away from the spot, never pays', async () => {
  const s = await setup();
  const b0 = await s.bal(0);
  const r = await s.report(0, HERE);
  await s.vote(1, r.incident.id, false);
  await s.vote(2, r.incident.id, true);
  assert.equal(await s.bal(0), b0, 'marked gone first');
  const far = await s.report(0, FAR, { lat: -4.32, lng: 15.31 }, 'police');
  assert.equal(far.reward, 'not-at-spot');
  await s.vote(2, far.incident.id, true, { lat: -4.3201, lng: 15.3101, acc: 20 });
  assert.equal(await s.bal(0), b0);
});

test('a second report of the same thing confirms the first and pays its reporter, not the second', async () => {
  const s = await setup();
  const a0 = await s.bal(0), b0 = await s.bal(1);
  await s.report(0, HERE);
  const second = await s.report(1, HERE);
  assert.equal(second.reward, 'confirmed-other');
  assert.equal(await s.bal(0), a0 + 2); assert.equal(await s.bal(1), b0);
});

test('rewarded reports stop at the daily limit', async () => {
  const s = await setup();
  const b0 = await s.bal(0);
  for (let k = 0; k < 6; k++) {
    const at = { lat: -4.33 + k * 0.01, lng: 15.30 }, gps = { ...at, acc: 15 };
    const r = await s.report(0, gps, at, 'pothole');
    if (k === 5) assert.equal(r.reward, 'limit');
    await s.vote(1, r.incident.id, true, gps);
  }
  assert.equal(await s.bal(0), b0 + 5 * 2);
});
