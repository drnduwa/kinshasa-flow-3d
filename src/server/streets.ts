/**
 * Street search and the traffic report for one street.
 * Search uses an OpenStreetMap geocoder (Nominatim by default: light use only, one request a second,
 * results cached, and searched on submit, never while typing, as its policy asks).
 */
import { demoLevel, type Level, type SegmentState, type Source } from '../shared/traffic.ts';
import type { Incident } from './incidents.ts';
import { forecastRatio, levelOfRatio, ratioOfLevel } from '../shared/forecast.ts';

export interface Street { name: string; commune: string | null; cls: string; geometry: GeoJSON.LineString | GeoJSON.MultiLineString; bbox: [number, number, number, number] }
export interface Geocoder { search(q: string): Promise<Street[]> }

export function nominatim(baseUrl: string, userAgent = 'KinshasaFlow3D-test/0.1'): Geocoder {
  const cache = new Map<string, { at: number; v: Street[] }>();
  let last = 0;
  return {
    async search(q) {
      const key = q.trim().toLowerCase(); const hit = cache.get(key);
      if (hit && Date.now() - hit.at < 86_400_000) return hit.v;
      const wait = last + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      last = Date.now();
      const url = `${baseUrl.replace(/\/$/, '')}/search?` + new URLSearchParams({
        q: `${q}, Kinshasa`, countrycodes: 'cd', viewbox: '15.0,-4.0,15.9,-4.75', bounded: '1', format: 'jsonv2',
        polygon_geojson: '1', addressdetails: '1', limit: '10', 'accept-language': 'fr',
      });
      const res = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`geocoder ${res.status}`);
      const rows = await res.json() as Array<{ category?: string; type?: string; name?: string; display_name?: string;
        address?: Record<string, string>; geojson?: GeoJSON.Geometry; boundingbox?: string[] }>;
      const out: Street[] = [];
      for (const r of rows) {
        if (r.category !== 'highway' || !r.geojson || (r.geojson.type !== 'LineString' && r.geojson.type !== 'MultiLineString')) continue;
        const a = r.address ?? {}, bb = (r.boundingbox ?? []).map(Number);
        out.push({ name: r.name || (r.display_name ?? '').split(',')[0], commune: a.suburb ?? a.city_district ?? a.quarter ?? a.neighbourhood ?? null,
          cls: r.type ?? '', geometry: r.geojson, bbox: [bb[2], bb[0], bb[3], bb[1]] });
      }
      cache.set(key, { at: Date.now(), v: out });
      return out;
    },
  };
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
