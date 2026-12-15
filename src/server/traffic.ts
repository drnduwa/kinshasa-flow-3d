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

/**
 * Sample traffic for testing (DEMO_TRAFFIC=1): the first route asked for in a session gets a jam
 * between 35% and 50% of its length, slowing around it. The jam stays where it is for 30 minutes,
 * so a later route around it can come out faster, as it would in real traffic.
 */
export class DemoTraffic {
  private states = new Map<string, SegmentState & { at: number }>();
  get(seg: string, nowMs: number) {
    const s = this.states.get(seg);
    return s && nowMs - s.at < 30 * 60_000 ? s : undefined;
  }
  active(nowMs: number) { for (const s of this.states.values()) if (nowMs - s.at < 30 * 60_000) return true; return false; }
  paint(r: OsrmMatching, nowMs: number) {
    if (this.active(nowMs)) return;
    this.states.clear();
    let along = 0;
    for (const leg of r.legs) {
      const a = leg.annotation; if (!a) continue;
      const total = r.distance || 1;
      a.distance.forEach((d, k) => {
        const f = along / total;
        const level: Level = f >= 0.35 && f < 0.5 ? 'bouchon' : (f >= 0.28 && f < 0.35) || (f >= 0.5 && f < 0.58) ? 'modere' : 'fluide';
        const ff = a.duration[k] > 0 ? (d / a.duration[k]) * 3.6 : 40;
        const speed = level === 'bouchon' ? ff * 0.25 : level === 'modere' ? ff * 0.55 : ff * 0.9;
        this.states.set(`${a.nodes[k]}-${a.nodes[k + 1]}`, {
          seg: `${a.nodes[k]}-${a.nodes[k + 1]}`, coords: [[NaN, NaN], [NaN, NaN]], speedKmh: Math.round(speed), freeflowKmh: Math.round(ff),
          level, source: 'live', trips: 0, demo: true, at: nowMs,
        });
        along += d;
      });
    }
    // Geometry: walk the route coordinates alongside the annotations (same count + 1 per route).
    const coords = r.geometry.coordinates;
    let i = 0;
    for (const leg of r.legs) for (let k = 0; k < (leg.annotation?.distance.length ?? 0); k++, i++) {
      const st = this.states.get(`${leg.annotation!.nodes[k]}-${leg.annotation!.nodes[k + 1]}`);
      if (st && coords[i + 1]) st.coords = [coords[i], coords[i + 1]];
    }
  }
  inBox(box: Box, nowMs: number): SegmentState[] {
    const out: SegmentState[] = [];
    for (const s of this.states.values()) {
      if (nowMs - s.at >= 30 * 60_000 || !s.coords.flat().every(Number.isFinite)) continue;
      const [x, y] = s.coords[0];
      if (x >= box.w && x <= box.e && y >= box.s && y <= box.n) { const { at, ...st } = s; void at; out.push(st); }
    }
    return out;
  }
}

/** Live where at least 3 trips passed in the last 10 minutes, else the usual speed for this hour. */
export function streetStates(store: Store, box: Box, nowMs: number, demo?: DemoTraffic): SegmentState[] {
  const live = store.live(box, nowMs);
  const seen = new Set(live.map(r => r.seg));
  const usual = store.usual(box, nowMs).filter(r => !seen.has(r.seg));
  for (const r of usual) seen.add(r.seg);
  const sample = demo ? demo.inBox(box, nowMs).filter(s => !seen.has(s.seg)) : [];
  return [...live.map(r => toState(r, 'live')), ...usual.map(r => toState(r, 'usual')), ...sample]
    .filter(s => s.coords.flat().every(Number.isFinite));
}

export function toGeoJSON(states: SegmentState[]) {
  return {
    type: 'FeatureCollection' as const,
    features: states.map(s => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: s.coords },
      properties: { seg: s.seg, speedKmh: s.speedKmh, freeflowKmh: s.freeflowKmh, level: s.level, source: s.source, trips: s.trips, demo: !!s.demo },
    })),
  };
}

function boxOf(coords: Array<[number, number]>, pad = 0.002): Box {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of coords) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { w: w - pad, s: s - pad, e: e + pad, n: n + pad };
}

/** Cost an OSRM route with known street speeds, and list the stretches whose traffic is known. */
export type Mode = 'car' | 'moto' | 'foot';
/** Motos in Kinshasa slip through slow traffic: the slowest speed (km/h) we assume for them on each level. */
const MOTO_MIN_KMH: Record<Level, number> = { fluide: 0, modere: 25, bouchon: 18, bloque: 10 };
const WALK_MS = 1.3;

/**
 * Time and traffic along one OSRM route for a car, a moto or someone walking.
 * Walking time ignores traffic (the route comes from a foot router when one is set); the colours stay for information.
 */
/** Google traffic levels as a share of the street's free-flow speed (the middle of each band in THRESHOLDS). */
const GOOGLE_RATIO: Record<Level, number> = { fluide: 1, modere: 0.55, bouchon: 0.27, bloque: 0.1 };

export function serveRoute(store: Store, r: OsrmMatching, nowMs: number, demo?: DemoTraffic, mode: Mode = 'car', footRouted = false,
  google?: ((p: [number, number]) => Level | null) | null): ServedRoute {
  const box = boxOf(r.geometry.coordinates);
  const known = new Map<string, { speed: number; level: Level; source: Source; demo?: boolean }>();
  for (const s of streetStates(store, box, nowMs)) known.set(s.seg, { speed: s.speedKmh, level: s.level, source: s.source });
  if (demo) for (const leg of r.legs) leg.annotation?.nodes.forEach((n, k, all) => {
    const key = `${n}-${all[k + 1]}`, d = demo.get(key, nowMs);
    if (d && !known.has(key)) known.set(key, { speed: d.speedKmh, level: d.level, source: d.source, demo: true });
  });

  let along = 0, trafficS = 0, gi = 0;
  const spans: RouteSpan[] = [];
  const by = { live: 0, usual: 0, google: 0, sample: 0 };
  const pts = r.geometry.coordinates;
  for (const leg of r.legs) {
    const a = leg.annotation;
    if (!a) { trafficS += mode === 'foot' && !footRouted ? leg.distance / WALK_MS : leg.duration; along += leg.distance; continue; }
    for (let k = 0; k < a.distance.length; k++, gi++) {
      const d = a.distance[k];
      let k1 = known.get(`${a.nodes[k]}-${a.nodes[k + 1]}`);
      // Members' trips right now come first; Google fills what they don't cover now, ahead of past days' speeds.
      if (google && (!k1 || k1.source === 'usual' || k1.demo) && pts[gi + 1]) {
        const p = pts[gi], q = pts[gi + 1], lv = google([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        const free = a.duration[k] > 0 ? d / a.duration[k] * 3.6 : 0;
        if (lv && free > 0) k1 = { speed: free * GOOGLE_RATIO[lv], level: lv, source: 'google' };
      }
      if (mode === 'foot') trafficS += footRouted ? a.duration[k] : d / WALK_MS;
      else if (mode === 'moto') trafficS += k1 && k1.speed > 0 ? d / (Math.max(k1.speed, MOTO_MIN_KMH[k1.level]) / 3.6) : a.duration[k] * 0.9;
      else trafficS += k1 && k1.speed > 0 ? d / (k1.speed / 3.6) : a.duration[k];
      if (k1) {
        by[k1.demo ? 'sample' : k1.source] += d;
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
    durationS: Math.round(mode === 'foot' && !footRouted ? r.distance / WALK_MS : r.duration),
    trafficDurationS: Math.round(trafficS),
    coords: r.geometry.coordinates,
    steps,
    spans: spans.map(s => ({ ...s, fromM: Math.round(s.fromM), toM: Math.round(s.toM) })),
    sources: { live: Math.round(by.live), usual: Math.round(by.usual), google: Math.round(by.google), sample: Math.round(by.sample), reports: 0 },
  };
}
