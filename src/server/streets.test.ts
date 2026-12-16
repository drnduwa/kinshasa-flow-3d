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

test('a street the name search misses is found through the map\'s place and address search', async () => {
  const asked: string[] = [];
  const geo: Geocoder = { async search(q) { asked.push(q); return []; }, async near(_lat, lng) { return lng > 15.29 ? line('Avenue Kananga', 15.29) : null; } };
  const r = await findStreets('Av kananga', geo, { places: () => [], google: async q => { asked.push(`g:${q}`); return [{ name: 'Av. Kananga, Kinshasa', lat: -4.33, lng: 15.295 }, { name: 'Nowhere', lat: -4.33, lng: 15.1 }]; } });
  assert.deepEqual(asked, ['Av kananga', 'g:Avenue kananga']);
  assert.equal(r.length, 1); assert.equal(r[0].name, 'Avenue Kananga'); assert.equal(r[0].near, 'Av. Kananga');

  const place = await findStreets('magasin', geo, { places: () => [{ name: 'Kintambo Magasin', lat: -4.33, lng: 15.3 }] });
  assert.equal(place[0].name, 'Avenue Kananga'); assert.equal(place[0].near, 'Kintambo Magasin');
});

test('enough streets by name: no extra lookups', async () => {
  let extra = 0;
  const geo: Geocoder = { async search() { return [line('A', 15.3), line('B', 15.31)]; }, async near() { extra++; return null; } };
  const r = await findStreets('kasa', geo, { places: () => [{ name: 'x', lat: -4.3, lng: 15.3 }], google: async () => { extra++; return []; } });
  assert.equal(r.length, 2); assert.equal(extra, 0);
});

test('nominatim: searches the written-out name and reads the street at a point', async () => {
  const urls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string) => {
    urls.push(String(u));
    const row = { category: 'highway', type: 'residential', name: 'Avenue Kananga', address: { suburb: 'Kintambo' }, boundingbox: ['-4.34', '-4.33', '15.29', '15.30'],
      geojson: { type: 'LineString', coordinates: [[15.29, -4.33], [15.3, -4.34]] } };
    return new Response(JSON.stringify(String(u).includes('/reverse') ? row : [row]));
  }) as typeof fetch;
  try {
    const g = nominatim('https://geo.example');
    const s = await g.search('Av kananga');
    assert.equal(s[0].commune, 'Kintambo');
    assert.match(urls[0], /q=Avenue\+kananga%2C\+Kinshasa/);
    const n = await g.near!(-4.335, 15.295);
    assert.equal(n?.name, 'Avenue Kananga');
    assert.match(urls[1], /\/reverse\?.*zoom=17/);
  } finally { globalThis.fetch = realFetch; }
});
