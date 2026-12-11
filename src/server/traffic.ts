/** Street states and traffic-aware route costing. */
import { levelFor, type Level, type RouteSpan, type SegmentState, type ServedRoute, type Source } from '../shared/traffic.ts';
import type { Box, SpeedRow, Store } from './store.ts';
import type { OsrmMatching } from './osrm.ts';

const DEFAULT_FREEFLOW = 40;
const freeflowOf = (r: { freeflow_kmh: number | null; profile_kmh: number }) => r.freeflow_kmh ?? r.profile_kmh ?? DEFAULT_FREEFLOW;

function toState(r: SpeedRow, source: Source): SegmentState {
  const ff = freeflowOf(r);
  return {
    seg: r.seg,
    coords: [[r.a_lng, r.a_lat], [r.b_lng, r.b_lat]],
    speedKmh: Math.round(r.speed_kmh),
    freeflowKmh: Math.round(ff),
    level: levelFor(r.speed_kmh, ff),
    source,
    trips: r.trips,
  };
}

/** Live where at least 3 trips passed in the last 10 minutes, else the usual speed for this hour. */
export function streetStates(store: Store, box: Box, nowMs: number): SegmentState[] {
  const live = store.live(box, nowMs);
  const seen = new Set(live.map(r => r.seg));
  const usual = store.usual(box, nowMs).filter(r => !seen.has(r.seg));
  return [...live.map(r => toState(r, 'live')), ...usual.map(r => toState(r, 'usual'))]
    .filter(s => s.coords.flat().every(Number.isFinite));
}

export function toGeoJSON(states: SegmentState[]) {
  return {
    type: 'FeatureCollection' as const,
    features: states.map(s => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: s.coords },
      properties: { seg: s.seg, speedKmh: s.speedKmh, freeflowKmh: s.freeflowKmh, level: s.level, source: s.source, trips: s.trips },
    })),
  };
}

function boxOf(coords: Array<[number, number]>, pad = 0.002): Box {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of coords) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { w: w - pad, s: s - pad, e: e + pad, n: n + pad };
}

/** Cost an OSRM route with known street speeds, and list the stretches whose traffic is known. */
export function serveRoute(store: Store, r: OsrmMatching, nowMs: number): ServedRoute {
  const box = boxOf(r.geometry.coordinates);
  const known = new Map<string, { speed: number; level: Level; source: Source }>();
  for (const s of streetStates(store, box, nowMs)) known.set(s.seg, { speed: s.speedKmh, level: s.level, source: s.source });

  let along = 0, trafficS = 0;
  const spans: RouteSpan[] = [];
  for (const leg of r.legs) {
    const a = leg.annotation;
    if (!a) { trafficS += leg.duration; along += leg.distance; continue; }
    for (let k = 0; k < a.distance.length; k++) {
      const d = a.distance[k], k1 = known.get(`${a.nodes[k]}-${a.nodes[k + 1]}`);
      trafficS += k1 && k1.speed > 0 ? d / (k1.speed / 3.6) : a.duration[k];
      if (k1) {
        const lastSpan = spans.at(-1);
        if (lastSpan && lastSpan.level === k1.level && lastSpan.source === k1.source && Math.abs(lastSpan.toM - along) < 1) lastSpan.toM = along + d;
        else spans.push({ fromM: along, toM: along + d, level: k1.level, source: k1.source });
      }
      along += d;
    }
  }
  const steps = r.legs.flatMap(l => (l.steps ?? []).map(s => ({
    type: s.maneuver.type, modifier: s.maneuver.modifier ?? null, name: s.name, distance: s.distance, location: s.maneuver.location,
  })));
  return {
    distanceM: Math.round(r.distance),
    durationS: Math.round(r.duration),
    trafficDurationS: Math.round(trafficS),
    coords: r.geometry.coordinates,
    steps,
    spans: spans.map(s => ({ ...s, fromM: Math.round(s.fromM), toM: Math.round(s.toM) })),
  };
}
