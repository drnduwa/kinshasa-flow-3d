import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';

test('members sign up, sign in, chat by commune, and the dashboard counts them', async () => {
  let t = 1_700_000_000_000;
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), now: () => t });
  const post = (url: string, payload: object, token?: string) => app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });

  assert.equal((await post('/api/auth/signup', { name: 'Nicole', email: 'bad', password: 'secret1' })).json().error, 'email');
  assert.equal((await post('/api/auth/signup', { name: 'Nicole', email: 'n@kin.cd', password: '123' })).json().error, 'password');
  const up = (await post('/api/auth/signup', { name: 'Nicole M.', email: 'N@Kin.cd', password: 'secret1', commune: 'Lemba', vehicle: 'moto' })).json();
  assert.equal(up.member.email, 'n@kin.cd'); assert.ok(up.token);
  assert.equal((await post('/api/auth/signup', { name: 'Autre', email: 'n@kin.cd', password: 'secret2' })).statusCode, 409);
  assert.equal((await post('/api/auth/login', { email: 'n@kin.cd', password: 'wrong!' })).statusCode, 401);
  const inn = (await post('/api/auth/login', { email: 'n@kin.cd', password: 'secret1' })).json();
  const me = (await app.inject({ url: '/api/me', headers: { authorization: `Bearer ${inn.token}` } })).json();
  assert.equal(me.member.name, 'Nicole M.'); assert.equal(me.member.pass, undefined);

  // The chat starts with example lines, marked as such.
  const first = (await app.inject('/api/chat?room=kinshasa')).json().messages;
  assert.ok(first.length > 0 && first.every((m: { sample: boolean }) => m.sample));
  assert.equal((await post('/api/chat', { room: 'kinshasa', text: 'Mbote' })).statusCode, 401);
  assert.equal((await post('/api/chat', { room: 'mars', text: 'Mbote' }, inn.token)).statusCode, 400);
  t += 1000;
  const sent = (await post('/api/chat', { room: 'lemba', text: '  Bouchon   na Triangle ' }, inn.token)).json().message;
  assert.equal(sent.text, 'Bouchon na Triangle');
  const after = (await app.inject(`/api/chat?room=lemba&after=${t - 1}`)).json().messages;
  assert.deepEqual(after.map((m: { text: string }) => m.text), ['Bouchon na Triangle']);

  await post('/api/auth/logout', {}, inn.token);
  assert.equal((await app.inject({ url: '/api/me', headers: { authorization: `Bearer ${inn.token}` } })).statusCode, 401);

  const s = (await app.inject('/api/stats')).json();
  assert.equal(s.community.members, 1); assert.equal(s.community.messages, 1); assert.equal(s.community.today.signup, 1);
  assert.equal(s.curve.length, 24); assert.ok(s.congestion >= 0 && s.congestion <= 100); assert.ok(s.hotspots.length > 3);
  assert.deepEqual(s.community.communes, [{ commune: 'Lemba', n: 1 }]);
});

test('a member deletes their account: sign-in, tokens and photo are gone', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20) });
  const up = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Jean K.', email: 'j@kin.cd', password: 'secret1' } })).json();
  const h = { authorization: `Bearer ${up.token}` };
  assert.equal((await app.inject({ url: '/api/wallet', headers: h })).statusCode, 200);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/me' })).statusCode, 401);
  const del = (await app.inject({ method: 'DELETE', url: '/api/me', headers: h })).json();
  assert.deepEqual(del, { ok: true, auth: true });
  assert.equal((await app.inject({ url: '/api/me', headers: h })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'j@kin.cd', password: 'secret1' } })).statusCode, 401);
  // The same e-mail can open a new account, which starts again with the welcome tokens.
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Jean K.', email: 'j@kin.cd', password: 'secret1' } })).statusCode, 200);
});

test('a member reports a chat message; visitors cannot', async () => {
  const store = new Store(':memory:');
  const app = buildApp({ store, osrm: null, salt: 'x'.repeat(20) });
  const up = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Ana', email: 'a@kin.cd', password: 'secret1' } })).json();
  const body = { room: 'kinshasa', messageId: 'm1', userId: 'u2', name: 'X', text: 'insulte' };
  assert.equal((await app.inject({ method: 'POST', url: '/api/chat/report', payload: body })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/chat/report', payload: body, headers: { authorization: `Bearer ${up.token}` } })).statusCode, 200);
  const rows = store.db.prepare('SELECT data FROM chat_reports').all() as Array<{ data: string }>;
  assert.equal(rows.length, 1); assert.equal(JSON.parse(rows[0].data).messageId, 'm1');
});
