import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { Store } from './store.ts';
import { fakeOsrm } from './testkit.ts';

test('route times: moto beats car through the sample jam, walking ignores traffic', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: fakeOsrm, salt: 'x'.repeat(20), demoTraffic: true });
  const get = async (mode: string) => (await app.inject(`/api/route?from=-4.33,15.30&to=-4.33,15.31&mode=${mode}`)).json();
  const car = (await get('car')).routes[0], moto = (await get('moto')).routes[0], foot = await get('foot');
  assert.ok(car.spans.some((s: { level: string }) => s.level === 'bouchon'));
  assert.ok(moto.trafficDurationS < car.trafficDurationS);
  assert.equal(foot.mode, 'foot');
  assert.equal(foot.footRouted, false);                               // no foot router in this test: road route at walking pace
  assert.equal(foot.routes[0].durationS, Math.round(foot.routes[0].distanceM / 1.3));
  assert.ok(foot.routes[0].trafficDurationS > car.trafficDurationS * 1.5);
});
