/**
 * "Vérifier trafic": the state of traffic at one place or street, now, with where it comes from.
 * Members' trips measured in the last minutes come first, then Google's recent reading of that road, then
 * members' usual speed at this hour, and only then the city's rush-hour estimate, each named as such.
 */
import type { Level, SegmentState } from '../shared/traffic.ts';
import { forecastRatio, levelOfRatio, ratioOfLevel } from '../shared/forecast.ts';
import type { Incident } from './incidents.ts';
import type { GoogleStretch } from './google-traffic.ts';

export type CheckSource = 'live' | 'google' | 'usual' | 'estimate';
export interface CheckResult {
  name: string; lat: number; lng: number; area: string;
  level: Level; ratio: number; source: CheckSource;
  /** Minutes since the measurement (Google's reading or members' last trip); null for an estimate. */
  ageMin: number | null;
  /** 0-100: how far the level can be trusted, from the source and how much data backs it. */
  confidence: number;
  speedKmh: number | null; freeflowKmh: number | null; delayMinPerKm: number | null; trips: number;
  reports: Array<{ kind: string; minutesAgo: number }>;
  forecast: Array<{ ahead: number; level: Level }>;
}

const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
/** Metres from a point to a line, flat-earth over a city. */
export function distToLine(p: [number, number], line: Array<[number, number]>) {
  const kx = Math.cos(rad(p[1])) * R * (Math.PI / 180), ky = R * (Math.PI / 180);
  if (line.length === 1) return Math.hypot((line[0][0] - p[0]) * kx, (line[0][1] - p[1]) * ky);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - p[0]) * kx, ay = (line[i - 1][1] - p[1]) * ky, bx = (line[i][0] - p[0]) * kx, by = (line[i][1] - p[1]) * ky;
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
const lengthM = (c: Array<[number, number]>) => { let m = 0; for (let i = 1; i < c.length; i++) m += distToLine(c[i - 1], [c[i]]); return m; };
/** Typical speeds when only a level is known (Google's colours): an estimate, said as such. */
const FREE_KMH = 38;
const ORDER: Level[] = ['fluide', 'modere', 'bouchon', 'bloque'];

export function checkPlace(at: { name: string; lat: number; lng: number; area: string }, data: {
  states: SegmentState[];                       // members' live and usual segments around (demo samples are ignored)
  google: Array<{ stretches: GoogleStretch[]; at: number }>;   // Google readings that may cover the place
  incidents: Incident[]; cityLoad: number; placeFactor?: number; now: number; radiusM?: number;
}): CheckResult {
  const p: [number, number] = [at.lng, at.lat], near = data.radiusM ?? 250, now = new Date(data.now);
  const reps = data.incidents.filter(i => distToLine(p, [[i.lng, i.lat]]) < 450);
  const reports = reps.map(i => ({ kind: i.kind, minutesAgo: Math.max(0, Math.round((data.now - i.createdAt) / 60_000)) }));
  const forecastOf = (ratio: number) => [10, 60].map(ahead => ({ ahead, level: levelOfRatio(forecastRatio(ratio, now, ahead, reps)) }));
  const base = { name: at.name, lat: at.lat, lng: at.lng, area: at.area, reports };

  // Members' trips: the segments within reach, weighted by length.
  const mine = (src: 'live' | 'usual') => data.states.filter(s => !s.demo && s.source === src && distToLine(p, s.coords) < near);
  for (const src of ['live', 'usual'] as const) {
    const segs = mine(src); if (!segs.length) continue;
    let w = 0, sp = 0, ff = 0, trips = 0;
    for (const s of segs) { const l = Math.max(5, lengthM(s.coords)); w += l; sp += s.speedKmh * l; ff += s.freeflowKmh * l; trips = Math.max(trips, s.trips); }
    const speed = sp / w, free = ff / w, ratio = free > 0 ? Math.min(1, speed / free) : 1;
    // Google may have read the same road more recently; members' live trips still win.
    if (src === 'usual') { const g = googleNear(); if (g) return g; }
    return { ...base, level: levelOfRatio(ratio), ratio: round2(ratio), source: src, ageMin: src === 'live' ? 0 : null,
      confidence: Math.min(95, (src === 'live' ? 60 : 45) + trips * 5), speedKmh: Math.round(speed), freeflowKmh: Math.round(free),
      delayMinPerKm: speed > 0 && free > 0 ? Math.max(0, Math.round((60 / speed - 60 / free) * 10) / 10) : null, trips, forecast: forecastOf(ratio) };
  }
  const g = googleNear(); if (g) return g;

  // Nothing measured here yet: the city's usual curve for this hour, nudged by reports at the spot.
  const SLOW: Record<string, number> = { accident: 0.6, flood: 0.5, works: 0.8, police: 0.85, pothole: 0.92 };
  const slow = reps.reduce((r, i) => r * (SLOW[i.kind] ?? 1), 1);
  const ratio = Math.max(0.05, Math.min(0.95, (1 - data.cityLoad * (data.placeFactor ?? 1)) * slow));
  return { ...base, level: levelOfRatio(ratio), ratio: round2(ratio), source: 'estimate', ageMin: null, confidence: 30,
    speedKmh: Math.round(FREE_KMH * ratio), freeflowKmh: FREE_KMH, delayMinPerKm: Math.round((60 / (FREE_KMH * ratio) - 60 / FREE_KMH) * 10) / 10,
    trips: 0, forecast: forecastOf(ratio) };

  /** Google's reading of the road at the place, if one from the last 3 hours passes within reach. */
  function googleNear(): CheckResult | null {
    let best: { len: Record<Level, number>; at: number } | null = null;
    for (const r of data.google) {
      if (data.now - r.at > 3 * 3_600_000) continue;
      const len: Record<Level, number> = { fluide: 0, modere: 0, bouchon: 0, bloque: 0 };
      for (const s of r.stretches) if (distToLine(p, s.coords) < near) len[s.level] += Math.max(5, lengthM(s.coords));
      if (ORDER.some(l => len[l] > 0) && (!best || r.at > best.at)) best = { len, at: r.at };
    }
    if (!best) return null;
    const b = best;
    // The level that covers the most length near the place, leaning to the worse when close.
    const level = [...ORDER].reverse().reduce((x, l) => (b.len[l] > b.len[x] * 1.2 ? l : x), ORDER[0]);
    const ratio = ratioOfLevel(level), ageMin = Math.max(0, Math.round((data.now - b.at) / 60_000));
    return { ...base, level, ratio: round2(ratio), source: 'google', ageMin, confidence: ageMin <= 30 ? 80 : ageMin <= 90 ? 65 : 50,
      speedKmh: Math.round(FREE_KMH * ratio), freeflowKmh: FREE_KMH, delayMinPerKm: Math.round((60 / (FREE_KMH * ratio) - 60 / FREE_KMH) * 10) / 10,
      trips: 0, forecast: forecastOf(ratio) };
  }
}
const round2 = (x: number) => Math.round(x * 100) / 100;
