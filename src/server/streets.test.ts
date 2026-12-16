import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandStreetWords, findStreets, nominatim, type Geocoder, type Street } from './streets.ts';

const line = (name: string, x: number): Street => ({ name, commune: 'Kintambo', cls: 'residential',
  geometry: { type: 'LineString', coordinates: [[x, -4.33], [x + 0.01, -4.33]] }, bbox: [x, -4.33, x + 0.01, -4.33] });

test('street words are written out the way OpenStreetMap names them', () => {
  assert.equal(expandStreetWords('Av kananga'), 'Avenue kananga');
  assert.equal(expandStreetWords('av. de la Justice'), 'Avenue de la Justice');
  assert.equal(expandStreetWords('Bd du 30 juin'), 'Boulevard du 30 juin');
  assert.equal(expandStreetWords('Kasa-Vubu'), 'Kasa-Vubu');
  assert.equal(expandStreetWords('Avenue des Avions'), 'Avenue des Avions');   // whole words only
});

test('a street the name search misses comes back as the map\'s places and Google addresses', async () => {
  const asked: string[] = [];
  const down: Geocoder = { async search(q) { asked.push(q); throw new Error('geocoder 629'); } };
  const r = await findStreets('Av kananga', down, { places: () => [], google: async q => { asked.push(`g:${q}`);
    return [{ name: 'Avenue Kananga, Kinshasa', lat: -4.4008, lng: 15.2726 }, { name: 'Ave Kananga, Kinshasa', lat: -4.4008, lng: 15.2726 }, { name: 'M74J+64P, Bula, Kinshasa', lat: -4.33, lng: 15.25 }]; } });
  assert.deepEqual(asked, ['Av kananga', 'g:Avenue kananga']);
  assert.equal(r.streets.length, 0);
  assert.deepEqual(r.spots, [{ name: 'Avenue Kananga', lat: -4.4008, lng: 15.2726, kind: 'address' }]);   // same spot once

  const place = await findStreets('magasin', null, { places: () => [{ name: 'Kintambo Magasin', lat: -4.33, lng: 15.3 }] });
  assert.equal(place.spots[0].kind, 'place'); assert.equal(place.spots[0].name, 'Kintambo Magasin');
});

test('enough streets by name: no extra lookups', async () => {
  let extra = 0;
  const geo: Geocoder = { async search() { return [line('A', 15.3), line('B', 15.31)]; } };
  const r = await findStreets('kasa', geo, { places: () => [{ name: 'x', lat: -4.3, lng: 15.3 }], google: async () => { extra++; return []; } });
  assert.equal(r.streets.length, 2); assert.equal(r.spots.length, 0); assert.equal(extra, 0);
});

test('nominatim: searches the written-out name, and rests after the server turns it away', async () => {
  const urls: string[] = []; let status = 200;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string) => {
    urls.push(String(u));
    const row = { category: 'highway', type: 'residential', name: 'Avenue Kananga', address: { suburb: 'Kintambo' }, boundingbox: ['-4.34', '-4.33', '15.29', '15.30'],
      geojson: { type: 'LineString', coordinates: [[15.29, -4.33], [15.3, -4.34]] } };
    return status === 200 ? new Response(JSON.stringify([row])) : ({ ok: false, status, json: async () => ({}) } as unknown as Response);
  }) as typeof fetch;
  try {
    const g = nominatim('https://geo.example');
    const s = await g.search('Av kananga');
    assert.equal(s[0].commune, 'Kintambo');
    assert.match(urls[0], /q=Avenue\+kananga%2C\+Kinshasa/);
    status = 629;
    await assert.rejects(g.search('Kasa-Vubu'), /629/);
    await assert.rejects(g.search('Lumumba'), /resting/);
    assert.equal(urls.length, 2);                         // no third request while resting
  } finally { globalThis.fetch = realFetch; }
});
