import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';
import { intlPhone, optgatewayProvider, verifySignature } from './payments.ts';

const SECRET = 'whsec_test_kf';
const sign = (raw: string, tS: number) => `t=${tS},v1=${crypto.createHmac('sha256', SECRET).update(`${tS}.${raw}`).digest('hex')}`;

test('phone numbers go out in +243 format', () => {
  assert.equal(intlPhone('0812345678'), '+243812345678');
  assert.equal(intlPhone('+243 812 345 678'), '+243812345678');
  assert.equal(intlPhone('243812345678'), '+243812345678');
  assert.equal(intlPhone('812345678'), '+243812345678');
});

test('webhook signatures follow OPTGateway: HMAC-SHA256 of "t.body", refused when wrong or older than 5 minutes', () => {
  const raw = '{"type":"checkout.session.completed"}', t = 1_800_000_000;
  assert.ok(verifySignature(raw, sign(raw, t), SECRET, t * 1000));
  assert.ok(!verifySignature(raw + ' ', sign(raw, t), SECRET, t * 1000));
  assert.ok(!verifySignature(raw, sign(raw, t), SECRET, (t + 301) * 1000));
  assert.ok(!verifySignature(raw, 'garbage', SECRET, t * 1000));
});

test('a live key is refused without PAYMENTS_LIVE=1', () => {
  assert.equal(optgatewayProvider({ OPTGATEWAY_KEY: 'sk_live_x', OPTGATEWAY_WEBHOOK_SECRET: SECRET }, () => {}), null);
  assert.equal(optgatewayProvider({ OPTGATEWAY_KEY: 'sk_test_x', OPTGATEWAY_WEBHOOK_SECRET: SECRET }, () => {})?.live, false);
  assert.equal(optgatewayProvider({}, () => {}), null);
});

test('buying tokens through OPTGateway: hosted page, then webhook or return check credits once', async () => {
  const sessions = new Map<string, { id: string; url: string; status: string; amount: string; currency: string; reference: string }>();
  const sent: Array<Record<string, unknown>> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer sk_test_kf');
    if (url === 'https://pay.optgateway.com/v1/checkout/sessions' && init?.method === 'POST') {
      const b = JSON.parse(String(init.body)); sent.push(b);
      const s = { id: `cs_test_${sessions.size + 1}`, url: `https://pay.optgateway.com/pay/cs_test_${sessions.size + 1}`, status: 'open', amount: `${b.amount}.00`, currency: b.currency, reference: b.reference };
      sessions.set(s.id, s); return new Response(JSON.stringify(s), { status: 200 });
    }
    const m = url.match(/\/v1\/checkout\/sessions\/(cs_test_\d+)$/);
    if (m && sessions.has(m[1])) return new Response(JSON.stringify(sessions.get(m[1])), { status: 200 });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  try {
    let t = 1_800_000_000_000;
    const payments = optgatewayProvider({ OPTGATEWAY_KEY: 'sk_test_kf', OPTGATEWAY_WEBHOOK_SECRET: SECRET }, () => {})!;
    const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), now: () => t, payments, publicBaseUrl: 'https://kf.example' });
    const tok = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Nicole', email: 'n@kin.cd', password: 'secret1' } })).json().token;
    const h = { authorization: `Bearer ${tok}` };
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 50);

    // 1. Checkout: OPTGateway's page, with the fields its docs require.
    const co = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'mpesa', phone: '0812345678' } })).json();
    assert.match(co.checkoutUrl, /^https:\/\/pay\.optgateway\.com\/pay\/cs_test_1$/);
    assert.deepEqual({ ...sent[0], metadata: undefined }, { amount: '1000', currency: 'CDF', reference: co.payment.id, methods: ['mobile_money', 'illicocash', 'card'],
      description: 'Kinshasa Flow · 100 jetons', return_url: `https://kf.example/app.html?pay=${co.payment.id}`, cancel_url: `https://kf.example/app.html?pay=${co.payment.id}`,
      customer: { phone: '+243812345678' }, metadata: undefined, expires_in_minutes: 30 });
    // The in-app test approval is not available for a real provider.
    assert.equal((await app.inject({ method: 'POST', url: `/api/wallet/test-pay/${co.payment.id}`, headers: h, payload: { approve: true } })).statusCode, 404);

    // 2. Back in the app before paying: still pending, nothing credited.
    let back = (await app.inject({ url: `/api/wallet/payment/${co.payment.id}?session_id=cs_test_1`, headers: h })).json();
    assert.equal(back.payment.status, 'pending'); assert.equal(back.balance, 50);

    // 3. A forged webhook does nothing; the signed one credits the pack.
    const ev = (type: string) => JSON.stringify({ id: `evt_${type}`, type, data: { id: 'cs_test_1', reference: co.payment.id, amount: '1000.00', currency: 'CDF', status: 'completed' } });
    const raw = ev('checkout.session.completed');
    const hook = (body: string, sig: string) => app.inject({ method: 'POST', url: '/api/wallet/webhook/optgateway', headers: { 'content-type': 'application/json', 'optgateway-signature': sig }, payload: body });
    assert.equal((await hook(raw, 't=1,v1=' + '0'.repeat(64))).statusCode, 400);
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 50);
    assert.equal((await hook(raw, sign(raw, t / 1000))).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 150);
    // Sent again (OPTGateway retries): credited once.
    assert.equal((await hook(raw, sign(raw, t / 1000))).statusCode, 200);
    const raw2 = ev('payment.succeeded');
    assert.equal((await hook(raw2, sign(raw2, t / 1000))).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 150);

    // 4. Without a webhook, the return check asks OPTGateway and credits when the session is completed.
    const co2 = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'monene', operator: 'orange', phone: '+243 89 000 0001' } })).json();
    sessions.get('cs_test_2')!.status = 'completed';
    // A session that belongs to another payment proves nothing.
    back = (await app.inject({ url: `/api/wallet/payment/${co2.payment.id}?session_id=cs_test_1`, headers: h })).json();
    assert.equal(back.payment.status, 'pending');
    back = (await app.inject({ url: `/api/wallet/payment/${co2.payment.id}?session_id=cs_test_2`, headers: h })).json();
    assert.equal(back.payment.status, 'paid'); assert.equal(back.balance, 450);
    // The webhook arriving afterwards changes nothing.
    const raw3 = JSON.stringify({ id: 'evt_3', type: 'checkout.session.completed', data: { reference: co2.payment.id, amount: '2500.00', currency: 'CDF' } });
    await hook(raw3, sign(raw3, t / 1000));
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 450);

    // 5. A wrong amount is never credited.
    const co3 = (await app.inject({ method: 'POST', url: '/api/wallet/checkout', headers: h, payload: { pack: 'moke', operator: 'airtel', phone: '0990000001' } })).json();
    const raw4 = JSON.stringify({ id: 'evt_4', type: 'checkout.session.completed', data: { reference: co3.payment.id, amount: '10.00', currency: 'CDF' } });
    assert.equal((await hook(raw4, sign(raw4, t / 1000))).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/wallet', headers: h })).json().balance, 450);
    // An expired session marks it failed.
    const raw5 = JSON.stringify({ id: 'evt_5', type: 'checkout.session.expired', data: { reference: co3.payment.id, amount: '1000.00', currency: 'CDF' } });
    await hook(raw5, sign(raw5, t / 1000));
    assert.equal((await app.inject({ url: `/api/wallet/payment/${co3.payment.id}`, headers: h })).json().payment.status, 'failed');
    t += 0;
  } finally { globalThis.fetch = realFetch; }
});
