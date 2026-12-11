/** Traffic levels shared by the server and the app. */
export type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';
export type Source = 'live' | 'usual';
export type Vehicle = 'car' | 'moto';

export const LEVELS: Record<Level, { label: string; color: string }> = {
  fluide: { label: 'Fluide', color: '#22c55e' },
  modere: { label: 'Ralenti', color: '#f59e0b' },
  bouchon: { label: 'Embouteillage', color: '#ef4444' },
  bloque: { label: 'Bloqué', color: '#b91c1c' },
};

/** Thresholds from the plan: share of the street's free-flow speed. Tuned during the pilot. */
export const THRESHOLDS = { fluide: 0.7, modere: 0.4, bouchon: 0.15 };

export function levelFor(speedKmh: number, freeflowKmh: number): Level {
  const ratio = freeflowKmh > 0 ? speedKmh / freeflowKmh : 1;
  if (ratio >= THRESHOLDS.fluide) return 'fluide';
  if (ratio >= THRESHOLDS.modere) return 'modere';
  if (ratio >= THRESHOLDS.bouchon) return 'bouchon';
  return 'bloque';
}

/** One street segment's state, as served to the app. */
export interface SegmentState {
  seg: string;
  coords: [[number, number], [number, number]]; // [lng, lat]
  speedKmh: number;
  freeflowKmh: number;
  level: Level;
  source: Source;
  trips: number;
  demo?: boolean;          // sample traffic for testing, not measured
}

/** A route as served to the app, with traffic along it. */
export interface RouteStep { type: string; modifier: string | null; name: string; distance: number; location: [number, number] }
export interface RouteSpan { fromM: number; toM: number; level: Level; source: Source }
export interface ServedRoute {
  distanceM: number;
  durationS: number;       // OSRM's own estimate
  trafficDurationS: number; // with live or usual speeds where known
  coords: Array<[number, number]>; // [lng, lat]
  steps: RouteStep[];
  spans: RouteSpan[];      // stretches with known traffic, along the route
}
