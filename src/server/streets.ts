/**
 * Street search and the traffic report for one street.
 * Search uses an OpenStreetMap geocoder (Nominatim by default: light use only, one request a second,
 * results cached, and searched on submit, never while typing, as its policy asks).
 */
import { demoLevel, type Level, type SegmentState, type Source } from '../shared/traffic.ts';
import type { Incident } from './incidents.ts';
import { forecastRatio, levelOfRatio, ratioOfLevel } from '../shared/forecast.ts';

export interface Street { name: string; commune: string | null; cls: string; geometry: GeoJSON.LineString | GeoJSON.MultiLineString; bbox: [number, number, number, number]
  /** The place or address the street was found from, when the search went through a place. */
  near?: string }
export interface Geocoder {
  search(q: string): Promise<Street[]>
  /** The street at a point (reverse lookup), so a place or an address found elsewhere still gets its street. */
  near?(lat: number, lng: number): Promise<Street | null>
}

/** How people write street names in Kinshasa ("Av kananga", "Bd du 30 juin") in the form OpenStreetMap uses. */
export function expandStreetWords(q: string): string {
  const words: Array<[RegExp, string]> = [
    [/^(av|ave|avn)\.?$/i, 'Avenue'], [/^(bd|blvd|boul|bld)\.?$/i, 'Boulevard'], [/^(rte|rt)\.?$/i, 'Route'],
    [/^(rp|rd-pt|rdpt|rond-pt)\.?$/i, 'Rond-point'], [/^(ch|chée|chee|chsée)\.?$/i, 'Chaussée'], [/^(pl)\.?$/i, 'Place'],
  ];
  return q.trim().replace(/\s+/g, ' ').split(' ').map(w => words.find(([re]) => re.test(w))?.[1] ?? w).join(' ');
}

type Row = { category?: string; type?: string; name?: string; display_name?: string; address?: Record<string, string>; geojson?: GeoJSON.Geometry; boundingbox?: string[] };
function toStreet(r: Row): Street | null {
  if (r.category !== 'highway' || !r.geojson || (r.geojson.type !== 'LineString' && r.geojson.type !== 'MultiLineString')) return null;
  const a = r.address ?? {}, bb = (r.boundingbox ?? []).map(Number);
  return { name: r.name || (r.display_name ?? '').split(',')[0], commune: a.suburb ?? a.city_district ?? a.quarter ?? a.neighbourhood ?? null,
    cls: r.type ?? '', geometry: r.geojson, bbox: [bb[2], bb[0], bb[3], bb[1]] };
}

export function nominatim(baseUrl: string, userAgent = 'KinshasaFlow3D-test/0.1'): Geocoder {
  const cache = new Map<string, { at: number; v: unknown }>();
  let last = 0;
  const base = baseUrl.replace(/\/$/, '');
  /** One request a second at most, answers kept a day, as Nominatim's policy asks. */
  async function get<T>(key: string, url: string, read: (j: unknown) => T): Promise<T> {
    const hit = cache.get(key); if (hit && Date.now() - hit.at < 86_400_000) return hit.v as T;
    const wait = last + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`geocoder ${res.status}`);
    const v = read(await res.json()); cache.set(key, { at: Date.now(), v }); return v;
  }
  return {
    async search(q) {
      const s = expandStreetWords(q);
      return get(`s:${s.toLowerCase()}`, `${base}/search?` + new URLSearchParams({
        q: `${s}, Kinshasa`, countrycodes: 'cd', viewbox: '15.0,-4.0,15.9,-4.75', bounded: '1', format: 'jsonv2',
        polygon_geojson: '1', addressdetails: '1', limit: '10', 'accept-language': 'fr',
      }), j => (j as Row[]).map(toStreet).filter((x): x is Street => !!x));
    },
    async near(lat, lng) {
      return get(`r:${lat.toFixed(4)},${lng.toFixed(4)}`, `${base}/reverse?` + new URLSearchParams({
        lat: String(lat), lon: String(lng), zoom: '17', layer: 'address', format: 'jsonv2', polygon_geojson: '1', addressdetails: '1', 'accept-language': 'fr',
      }), j => toStreet(j as Row));
    },
  };
}

/**
 * Street search that finds what the map's search finds: OpenStreetMap streets by name first, then, when few
 * come back, the street at each matching landmark and Google address, so a place or street found on the map
 * always gives a street to report on.
 */
export async function findStreets(q: string, geocoder: Geocoder, more: {
  places?: (q: string) => Array<{ name: string; lat: number; lng: number }>;
  google?: (q: string) => Promise<Array<{ name: string; lat: number; lng: number }> | null>;
}): Promise<Street[]> {
  const out = await geocoder.search(q);
  if (out.length >= 2 || !geocoder.near) return out;
  const spots = [...(more.places?.(q) ?? []).slice(0, 2)];
  if (spots.length + out.length < 2) spots.push(...((await more.google?.(expandStreetWords(q)).catch(() => null)) ?? []).slice(0, 3));
  const seen = new Set(out.map(s => `${s.name}|${s.bbox.join(',')}`));
  for (const p of spots) {
    const st = await geocoder.near(p.lat, p.lng).catch(() => null);
    if (!st) continue;
    const key = `${st.name}|${st.bbox.join(',')}`; if (seen.has(key)) continue; seen.add(key);
    const place = p.name.split(',')[0].trim();
    out.push(place && place.toLowerCase() !== st.name.toLowerCase() ? { ...st, near: place } : st);
  }
  return out;
}

const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
/** Distance (m) from a point to a polyline, flat-earth over a city. */
function distToLine(p: [number, number], line: number[][]) {
  const kx = Math.cos(rad(p[1])) * R * (Math.PI / 180), ky = R * (Math.PI / 180);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - p[0]) * kx, ay = (line[i - 1][1] - p[1]) * ky, bx = (line[i][0] - p[0]) * kx, by = (line[i][1] - p[1]) * ky;
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export interface StreetReport {
  name: string; level: Level | null; source: Source | 'demo' | 'none';
  speedKmh: number | null; freeflowKmh: number | null; delayMinPerKm: number | null;
  stretches: Record<Level, number>; trips: number; incidents: Incident[];
  /** Estimate, not a measurement: usual rush hours, the street now and open reports. */
  forecast: { ahead: number; level: Level }[];
}

const ORDER: Level[] = ['fluide', 'modere', 'bouchon', 'bloque'];

/** Traffic on the segments that lie along the street (within 25 m), and reports within 40 m. */
export function streetReport(street: Pick<Street, 'name' | 'cls' | 'geometry'>, states: SegmentState[], incidents: Incident[], demo: boolean, at = new Date()): StreetReport {
  const fc = (ratio: number | null) => ratio == null ? [] : [10, 60].map(ahead => ({ ahead, level: levelOfRatio(forecastRatio(ratio, at, ahead, near)) }));
  const lines = street.geometry.type === 'LineString' ? [street.geometry.coordinates] : street.geometry.coordinates;
  const on = (p: [number, number], m: number) => lines.some(l => distToLine(p, l) < m);
  const segs = states.filter(s => on(s.coords[0], 25) && on(s.coords[1], 25));
  const near = incidents.filter(i => on([i.lng, i.lat], 40));
  const stretches: Record<Level, number> = { fluide: 0, modere: 0, bouchon: 0, bloque: 0 };
  const real = segs.filter(s => !s.demo);
  const use = real.length ? real : segs;
  if (!use.length) {
    const lv = demo ? demoLevel({ class: street.cls, name: street.name }) : null;
    return { name: street.name, level: lv, source: lv ? 'demo' : 'none', speedKmh: null, freeflowKmh: null, delayMinPerKm: null, stretches, trips: 0, incidents: near, forecast: fc(lv ? ratioOfLevel(lv) : null) };
  }
  let w = 0, sp = 0, ff = 0, trips = 0;
  for (const s of use) {
    const len = Math.hypot((s.coords[1][0] - s.coords[0][0]) * Math.cos(rad(s.coords[0][1])), s.coords[1][1] - s.coords[0][1]) * (Math.PI / 180) * R;
    stretches[s.level] += len; w += len; sp += s.speedKmh * len; ff += s.freeflowKmh * len; trips = Math.max(trips, s.trips);
  }
  const speed = sp / w, free = ff / w;
  // The level that covers the most length, leaning to the worse when close.
  const level = [...ORDER].reverse().reduce((best, l) => (stretches[l] > stretches[best] * 1.2 ? l : best), ORDER[0]);
  const source: StreetReport['source'] = real.length ? (real.some(s => s.source === 'live') ? 'live' : 'usual') : 'demo';
  return { name: street.name, level, source, speedKmh: Math.round(speed), freeflowKmh: Math.round(free),
    delayMinPerKm: speed > 0 && free > 0 ? Math.max(0, Math.round((60 / speed - 60 / free) * 10) / 10) : null, stretches, trips, incidents: near, forecast: fc(free > 0 ? speed / free : ratioOfLevel(level)) };
}
