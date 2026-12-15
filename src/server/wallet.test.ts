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
  const rep = (await app.inject({ method: 'POST', url: '/api/incidents', headers: h, payload: { kind: 'pothole', lat: -4.33, lng: 15.305 } })).json();
  assert.equal(rep.balance, 49);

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
