/** Traffic levels shared by the server and the app. */
export type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';
/** Where a street's state comes from: members' trips now ('live'), members' trips at this hour on past days ('usual'), or Google's traffic ('google'). */
export type Source = 'live' | 'usual' | 'google';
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
  /** Metres of the route whose state came from each source ('sample' = demonstration traffic, not measured), and street reports along it. */
  sources?: { live: number; usual: number; google: number; sample: number; reports: number };
}

// ───────── Sample street traffic for DEMO_TRAFFIC (same rule on the map, in the sample cars and in street reports) ─────────
const CLASS_W: Record<string, number> = { motorway: 3, trunk: 3, primary: 4, secondary: 2, tertiary: 1 };
const BY_INDEX: Level[] = ['fluide', 'fluide', 'fluide', 'modere', 'modere', 'bouchon', 'bloque'];
/** Demo level of a street from its OpenStreetMap class and name; 'fluide' for small streets. Not a measurement. */
export function demoLevel(props: Record<string, unknown> | null | undefined): Level {
  const cls = String(props?.class ?? ''); if (!(cls in CLASS_W)) return 'fluide';
  const name = String(props?.name ?? props?.['name:latin'] ?? 'x');
  return BY_INDEX[(name.length + CLASS_W[cls]) % 7];
}
