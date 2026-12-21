import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { heightAt, type HeightGrid } from './heights.ts';
import { Store } from './store.ts';

const grid: HeightGrid = { west: 15, north: -4, step: 0.001, cols: 10, rows: 10, unitM: 0.5, cells: new Uint8Array(100) };
grid.cells[5 * 10 + 5] = 40;   // 20 m building in cell row 5, col 5

test('heightAt reads the cell under the point, else the median around it', () => {
  assert.equal(heightAt(grid, 15.0055, -4.0055), 20);
  assert.equal(heightAt(grid, 15.0065, -4.0045), 20);   // empty cell next to the building
  assert.equal(heightAt(grid, 15.0015, -4.0015), 0);
  assert.equal(heightAt(grid, 14, -3), 0);               // outside the grid
});

test('/api/heights answers per point, /api/config gives only the keys set', async () => {
  const app = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), heights: grid, publicConfig: { maptilerKey: 'mt' } });
  const res = await app.inject({ method: 'POST', url: '/api/heights', payload: { pts: [[15.0055, -4.0055], [15.0015, -4.0015], 'bad'] } });
  assert.deepEqual(res.json(), { h: [20, 0, 0] });
  assert.equal((await app.inject({ method: 'POST', url: '/api/heights', payload: { pts: 'no' } })).statusCode, 400);
  assert.deepEqual((await app.inject('/api/config')).json(), { maptilerKey: 'mt', googleKey: null, heights: true, firebase: null, phoneSignIn: false, dataPrefix: '', oldSite: false, demoTraffic: false, sources: { trips: true, reports: true, google: false, googleRoads: false }, extras: false, streetView: false });
});

test('/api/config: phone sign-in only when switched on and Firebase is set up', async () => {
  const off = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), publicConfig: { phoneSignIn: true } });
  assert.equal((await off.inject('/api/config')).json().phoneSignIn, false);                     // no Firebase: no SMS
  const on = buildApp({ store: new Store(':memory:'), osrm: null, salt: 'x'.repeat(20), publicConfig: { phoneSignIn: true, firebase: { apiKey: 'k', projectId: 'p' } } });
  assert.equal((await on.inject('/api/config')).json().phoneSignIn, true);
});
