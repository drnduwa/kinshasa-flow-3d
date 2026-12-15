import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';

test('members start with tokens, spend them on routes and the assistant, earn by reporting, and buy more in test mode', async () => {
  let t = 1_700_000_000_000;
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => t });
  const tok = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Nicole', email: 'n@kin.cd', password: 'secret1' } })).json().token;
  const h = { authorization: `Bearer ${tok}` };
  const w = async () => (await app.inject({ url: '/api/wallet', headers: h })).json();
  assert.equal((await w()).balance, 50);
  assert.equal((await app.inject('/api/wallet')).statusCode, 401);

  const ask = await app.inject({ method: 'POST', url: '/api/assistant', headers: h, payload: { q: 'Comment aller à Limete ?', lang: 'fr' } });
  const a = ask.json();
  assert.equal(a.engine, 'k-flow'); assert.equal(a.balance, 48); assert.match(a.answer, /Limete/); assert.ok(a.route);
  const r = (await app.inject({ url: '/api/route?from=-4.33,15.30&to=-4.33,15.31', headers: h })).json();
  assert.equal(r.balance, 47);
  // A report made at the spot pays only once another member there confirms it.
  const gps = { lat: -4.33, lng: 15.305, acc: 10 };
  const rep = (await app.inject({ method: 'POST', url: '/api/incidents', headers: h, payload: { kind: 'pothole', lat: -4.33, lng: 15.305, gps } })).json();
  assert.equal(rep.balance, 47); assert.equal(rep.pending, 2);
  const tok2 = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Papy', email: 'p@kin.cd', password: 'secret1' } })).json().token;
  await app.inject({ method: 'POST', url: `/api/incidents/${rep.incident.id}/vote`, headers: { authorization: `Bearer ${tok2}` }, payload: { still: true, gps } });
  assert.equal((await w()).balance, 49);

  // Visitors get a few free questions, then are asked to sign up.
  for (let i = 0; i < 4; i++) assert.equal((await app.inject({ method: 'POST', url: '/api/assistant', payload: { q: 'ça bloque où ?' } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/assistant', payload: { q: 'ça bloque où ?' } })).json().error, 'signin');

  // Buy a pack with the test checkout: nothing is credited until approved, and only once.
  assert.equal((await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'mpesa', phone: '12' } })).statusCode, 400);
  const co = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'mpesa', phone: '+243 812 345 678' } })).json();
  assert.equal(co.test, true); assert.equal(co.payment.status, 'pending'); assert.equal(co.payment.phone, '243•••••78');
  assert.equal((await w()).balance, 49);
  const paid = (await app.inject({ method: 'POST', url: `/api/wallet/test-pay/${co.payment.id}`, headers: h, payload: { approve: true } })).json();
  assert.equal(paid.payment.status, 'paid'); assert.equal(paid.balance, 149);
  await app.inject({ method: 'POST', url: `/api/wallet/test-pay/${co.payment.id}`, headers: h, payload: { approve: true } });
  assert.equal((await w()).balance, 149);

  // Out of tokens: 402.
  const co2 = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'orange', phone: '0812345678' } })).json();
  assert.equal((await app.inject({ method: 'POST', url: `/api/wallet/test-pay/${co2.payment.id}`, headers: h, payload: { approve: false } })).json().payment.status, 'failed');
  for (let i = 0; i < 74; i++) await app.inject({ method: 'POST', url: '/api/assistant', headers: h, payload: { q: 'flash' } });
  const broke = await app.inject({ method: 'POST', url: '/api/assistant', headers: h, payload: { q: 'flash' } });
  assert.equal(broke.statusCode, 402); assert.equal(broke.json().balance, 1);
});

test('profile pictures, who is online, and notifications', async () => {
  let t = 1_700_000_000_000;
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => t });
  const s = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Ama', email: 'a@kin.cd', password: 'secret1' } })).json();
  const h = { authorization: `Bearer ${s.token}` }, uid = `local:${s.member.id}`;
  // Photo: only a small image, only by its owner, and it can be removed.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  assert.equal((await app.inject({ method: 'POST', url: '/api/me/photo', payload: { data: png } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/me/photo', headers: h, payload: { data: 'javascript:alert(1)' } })).statusCode, 400);
  assert.equal((await app.inject({ url: `/api/photo/${encodeURIComponent(uid)}` })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: '/api/me/photo', headers: h, payload: { data: png } })).statusCode, 200);
  const ph = await app.inject({ url: `/api/photo/${encodeURIComponent(uid)}` });
  assert.equal(ph.statusCode, 200); assert.equal(ph.headers['content-type'], 'image/png');
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/me/photo', headers: h })).statusCode, 200);
  assert.equal((await app.inject({ url: `/api/photo/${encodeURIComponent(uid)}` })).statusCode, 404);
  // Online: each open app counts once, by room, and drops off after 75 s of silence.
  const here = (id: string, room: string) => app.inject({ method: 'POST', url: '/api/presence', payload: { id, room } }).then(r => r.json());
  await here('phoneAAAAAA', 'gombe'); await here('phoneBBBBBB', 'gombe'); await here('phoneAAAAAA', 'gombe');
  let o = await here('phoneCCCCCC', 'limete');
  assert.equal(o.online, 3); assert.equal(o.rooms.gombe, 2); assert.equal(o.rooms.limete, 1);
  t += 80_000; o = await here('phoneCCCCCC', 'limete');
  assert.equal(o.online, 1);
  // Notifications: jams now, a fresh report, and the member's welcome tokens.
  await app.inject({ method: 'POST', url: '/api/incidents', headers: h, payload: { kind: 'flood', lat: -4.33, lng: 15.305 } });
  const n = (await app.inject({ url: '/api/notifications', headers: h })).json().items as Array<{ kind: string }>;
  assert.ok(n.some(i => i.kind === 'report:flood')); assert.ok(n.some(i => i.kind === 'wallet:welcome'));
  assert.ok(!(await app.inject('/api/notifications')).json().items.some((i: { kind: string }) => i.kind.startsWith('wallet')));
});
