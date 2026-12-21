import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryRules, ORIGINAL, originalSettings, readOld, worthOf } from './original.ts';

const sa = (project_id: string) => JSON.stringify({ project_id, client_email: 'x@y', private_key: 'k' });

test('the old site project is used only with both keys, and a key for that project', async () => {
  const logs: string[] = [];
  assert.equal(await originalSettings({}), null);
  assert.equal(await originalSettings({ FIREBASE_ORIGINAL_API_KEY: 'k' }, m => logs.push(m)), null);
  assert.equal(await originalSettings({ FIREBASE_ORIGINAL_API_KEY: 'k', FIREBASE_ORIGINAL_SERVICE_ACCOUNT: sa('kinshasa-flow') }, m => logs.push(m)), null);
  assert.equal(await originalSettings({ FIREBASE_ORIGINAL_API_KEY: 'k', FIREBASE_ORIGINAL_SERVICE_ACCOUNT: '{bad' }, m => logs.push(m)), null);
  assert.equal(logs.length, 3);
  const o = await originalSettings({ FIREBASE_ORIGINAL_API_KEY: 'k', FIREBASE_ORIGINAL_SERVICE_ACCOUNT: sa(ORIGINAL.projectId) });
  assert.equal(o?.firebase.projectId, ORIGINAL.projectId);
  assert.equal(o?.firebase.apiKey, 'k');
  assert.equal(o?.prefix, 'kf_');
  // On Cloud Run in that project: no key file, the web key read from Firebase.
  const a = await originalSettings({ FIREBASE_ORIGINAL: 'adc' }, () => {}, async () => 'fetched');
  assert.deepEqual([a?.serviceAccount, a?.firebase.apiKey], ['adc', 'fetched']);
  assert.equal(await originalSettings({ FIREBASE_ORIGINAL: 'adc' }, () => {}, async () => null), null);
});

test('old profiles: FC, stars and a pass still running; carry rules and worth', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(readOld(null, now), null);
  assert.deepEqual(readOld({ walletBalanceCDF: 550.7, currentStarsBalance: 30, hasActivePass: true, passType: 'monthly', passExpiresAt: { _seconds: now / 1000 + 86400 } }, now),
    { fc: 550, stars: 30, pass: { type: 'monthly', until: now + 86_400_000 } });
  assert.equal(readOld({ hasActivePass: true, passExpiresAt: now - 1 }, now)!.pass, null);
  assert.equal(carryRules({}), null);
  const r = carryRules({ CARRYOVER_FC_PER_TOKEN: '10', CARRYOVER_TOKENS_PER_STAR: '5' })!;
  assert.deepEqual(r, { fcPerToken: 10, tokensPerStar: 5, move: false });
  assert.equal(worthOf(r, { fc: 555, stars: 3 }), 55 + 15);
  assert.equal(worthOf(null, { fc: 550, stars: 30 }), 0);
  assert.equal(carryRules({ CARRYOVER_FC_PER_TOKEN: '100', CARRYOVER_MOVE: '1' })!.move, true);
});

test('routes: member count, a member\'s old account and one carry-over, only for signed-in Firebase members', async () => {
  const { buildApp } = await import('./app.ts');
  const { Store } = await import('./store.ts');
  let carried = 0;
  const old = {
    rules: { fcPerToken: 50, tokensPerStar: 0, move: false },
    worth: (a: { fc: number }) => Math.floor(a.fc / 50),
    async members() { return 462; },
    async account(sub: string) { return sub === 'u1' ? { fc: 550, stars: 0, pass: null, carried: carried ? { at: 1, tokens: 11, moved: false } : null } : null; },
    async carry(sub: string, uid: string, wallet: import('./wallet.ts').WalletStore, now: number) {
      if (carried) return { error: 'done' as const };
      carried++; return { tokens: 11, balance: await wallet.apply(uid, 11, 'carryover', 'carryover', now) };
    },
  };
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), old, publicConfig: {} });
  assert.deepEqual((await app.inject('/api/members')).json(), { members: 462 });
  assert.equal((await app.inject('/api/oldsite/account')).statusCode, 401);
  // A local (non-Firebase) member has no old-site account.
  const tok = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Ana', email: 'ana@kin.cd', password: 'secret1' } })).json().token as string;
  assert.ok(tok);
  const h = { authorization: `Bearer ${tok}` };
  assert.deepEqual((await app.inject({ url: '/api/oldsite/account', headers: h })).json(), { account: null });
  assert.equal((await app.inject({ method: 'POST', url: '/api/oldsite/carry', headers: h })).statusCode, 404);
  const none = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), publicConfig: {} });
  assert.equal((await none.inject('/api/members')).statusCode, 404);
});
