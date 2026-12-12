import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityLoad, forecastLevel, forecastRatio, kinClock } from './forecast.ts';

// 2026-12-14 is a Monday.
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 14, h - 1, m));   // Kinshasa time

test('Kinshasa clock is UTC+1', () => { assert.deepEqual(kinClock(at(7, 30)), { min: 450, dow: 1 }); });
test('weekday evening rush is the busiest time and the night is quiet', () => {
  assert.ok(cityLoad(1065, 1) > 0.9); assert.ok(cityLoad(180, 1) < 0.1); assert.ok(cityLoad(1065, 0) < 0.5);
});
test('before the evening rush a street gets slower, and the near forecast moves less than the far one', () => {
  assert.equal(forecastLevel('fluide', at(16, 30), 10), 'fluide');
  assert.notEqual(forecastLevel('fluide', at(16, 30), 60), 'fluide');
  assert.ok(forecastRatio(0.55, at(16, 30), 60) < forecastRatio(0.55, at(16, 30), 10));
});
test('a jam at 19:30 eases by 20:30', () => {
  assert.ok(forecastRatio(0.27, at(19, 30), 60) > 0.4);
});
test('an accident still open in an hour keeps the street slower', () => {
  const inc = [{ kind: 'accident', expiresAt: at(22).getTime() }];
  assert.ok(forecastRatio(0.5, at(14), 60, inc) < forecastRatio(0.5, at(14), 60));
});
