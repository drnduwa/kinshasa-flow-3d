import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';
import { memoryDocs } from './persist.ts';
import { parseMedia } from './media.ts';

const jpeg = 'data:image/jpeg;base64,' + Buffer.from('\xff\xd8\xff\xe0 tiny picture', 'latin1').toString('base64');
const webm = 'data:audio/webm;base64,' + Buffer.alloc(3000, 7).toString('base64');

async function member(app: ReturnType<typeof buildApp>, name = 'Nicole') {
  const tok = (await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name, email: `${name}@kin.cd`, password: 'secret1' } })).json().token;
  return { authorization: `Bearer ${tok}` };
}

test('checks the kind, type, size and length of a chat file', () => {
  assert.ok(!('error' in parseMedia('image', jpeg, null, 'u', 1)));
  assert.deepEqual(parseMedia('video', jpeg, null, 'u', 1), { error: 'kind' });
  assert.deepEqual(parseMedia('image', webm, null, 'u', 1), { error: 'type' });
  assert.deepEqual(parseMedia('image', 'data:text/html;base64,PGI+', null, 'u', 1), { error: 'type' });
  assert.deepEqual(parseMedia('voice', webm, 75, 'u', 1), { error: 'too_long' });
  assert.deepEqual(parseMedia('voice', webm, null, 'u', 1), { error: 'duration' });
  const big = 'data:image/jpeg;base64,' + Buffer.alloc(500_000).toString('base64');
  assert.deepEqual(parseMedia('image', big, null, 'u', 1), { error: 'too_big' });
});

test('only members can send pictures and voice notes, and anyone can play them back', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20) });
  const guest = await app.inject({ method: 'POST', url: '/api/media', payload: { kind: 'image', data: jpeg } });
  assert.equal(guest.statusCode, 401);
  const h = await member(app);
  const up = (await app.inject({ method: 'POST', url: '/api/media', headers: h, payload: { kind: 'voice', data: webm, durS: 12.4 } })).json();
  assert.equal(up.media.kind, 'voice'); assert.equal(up.media.durS, 12);
  const got = await app.inject(`/api/media/${up.media.id}`);
  assert.equal(got.statusCode, 200); assert.equal(got.headers['content-type'], 'audio/webm'); assert.equal(got.rawPayload.length, 3000);
  const part = await app.inject({ url: `/api/media/${up.media.id}`, headers: { range: 'bytes=0-99' } });
  assert.equal(part.statusCode, 206); assert.equal(part.rawPayload.length, 100);
  assert.equal((await app.inject('/api/media/nothing-here')).statusCode, 404);
  // A message can point to the file (local accounts).
  const sent = (await app.inject({ method: 'POST', url: '/api/chat', headers: h, payload: { room: 'gombe', text: '🎤 Note vocale (0:12)', media: up.media } })).json();
  assert.deepEqual(sent.message.media, up.media);
  const list = (await app.inject('/api/chat?room=gombe')).json().messages;
  assert.deepEqual(list.at(-1).media, up.media);
});

test('chat files are kept in Firestore when it is set up, so they survive a restart', async () => {
  const docs = memoryDocs();
  const a = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), docs });
  const h = await member(a);
  const id = (await a.inject({ method: 'POST', url: '/api/media', headers: h, payload: { kind: 'image', data: jpeg } })).json().media.id;
  const b = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), docs });   // a fresh server
  const got = await b.inject(`/api/media/${id}`);
  assert.equal(got.statusCode, 200); assert.equal(got.headers['content-type'], 'image/jpeg');
});

test('a member can send at most 30 files an hour', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20) });
  const h = await member(app);
  for (let i = 0; i < 30; i++) assert.equal((await app.inject({ method: 'POST', url: '/api/media', headers: h, payload: { kind: 'image', data: jpeg } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/media', headers: h, payload: { kind: 'image', data: jpeg } })).statusCode, 429);
});
