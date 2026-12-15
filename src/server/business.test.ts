import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';
import { isRealSale, LIVE_PAYMENTS_SINCE, type Payment } from './wallet.ts';

const base: Payment = { id: 'x', uid: 'u', pack: 'moke', tokens: 100, amount: 1000, currency: 'CDF', operator: 'mpesa', phone: '243•••••78',
  status: 'paid', provider: 'optgateway', createdAt: LIVE_PAYMENTS_SINCE + 1, updatedAt: 0 };

test('only paid live OPTGateway payments count as real sales', () => {
  assert.equal(isRealSale(base), true);
  assert.equal(isRealSale({ ...base, createdAt: LIVE_PAYMENTS_SINCE - 60_000 }), false, 'before live payments started');
  assert.equal(isRealSale({ ...base, live: false }), false);
  assert.equal(isRealSale({ ...base, provider: 'test' }), false);
  assert.equal(isRealSale({ ...base, status: 'pending' }), false);
});

test('the business page counts a test-checkout purchase as a test, not a sale, and shows no phone numbers', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => LIVE_PAYMENTS_SINCE + 3_600_000 });
  const tok = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Nicole', email: 'n@kin.cd', password: 'secret1' } })).json().token;
  const h = { authorization: `Bearer ${tok}` };
  const co = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'mpesa', phone: '+243 812 345 678' } })).json();
  await app.inject({ method: 'POST', url: `/api/wallet/test-pay/${co.payment.id}`, headers: h, payload: { approve: true } });
  const res = await app.inject('/api/business'), b = res.json();
  assert.equal(b.sales.count, 0); assert.equal(b.testPayments, 1); assert.equal(b.usage.members, 1);
  assert.equal(b.sales.byPack.length, 3);
  assert.ok(!/812|345|678/.test(res.body));
});
