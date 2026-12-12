/**
 * Cars showing each street's traffic level: their number and speed come only from that level
 * (measured traffic, or the demo sample when DEMO_TRAFFIC is on). Streets with no known level get none.
 * Streets come from the map's own OpenStreetMap tiles. Each street has one lane per direction,
 * cars drive on the right, keep a gap to the car ahead and queue where the street is slow,
 * and wait for a car crossing in front of them. These cars are decoration, never data.
 */
import type { ExpressionSpecification, Map as MLMap } from 'maplibre-gl';
import type { TrafficCar } from './car-layer.ts';
import type { ThingKind } from './car-model.ts';

type LngLat = [number, number];
export type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';
interface Road { pts: LngLat[]; cum: number[]; len: number; level: Level; key: string; dirs: Array<1 | -1>; chunks: Level[] }
const CHUNK_M = 50;
interface Car { road: Road; dir: 1 | -1; d: number; v: number; vmax: number; jitter: number; kind: ThingKind; len: number; accent: number; color: number; stuck: number; pos: LngLat; heading: number }

export const CAR_SCALE = 1.5;                 // every car is drawn 1.5 × real size so it reads from the chase camera
const CAR_LEN = 4.2 * CAR_SCALE, CAR_W = 1.8 * CAR_SCALE;
const LANE_OFFSET = CAR_W / 2 + 0.9;          // centre of the right-hand lane, metres from the street's centre line
const MIN_GAP = 2.5, HEADWAY_S = 1.1;
const CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const COLOURED = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
const KMH: Record<Level, number> = { fluide: 40, modere: 22, bouchon: 9, bloque: 3 };
/** Share of each lane's length taken by cars (bumper to bumper), by level. */
const FILL: Record<Level, number> = { fluide: 0.12, modere: 0.3, bouchon: 0.6, bloque: 0.8 };
const COLORS = [0xf5f5f5, 0xf5f5f5, 0x1f2937, 0x9ca3af, 0x2563eb, 0xdc2626, 0x0f766e, 0xe5e7eb, 0x7c2d12];
/** Kinshasa's traffic mix: many yellow taxis, minibuses and wewa motos among private cars. */
const MIX: { kind: ThingKind; share: number; len: number; color: () => number; accent: () => number }[] = [
  { kind: 'taxi', share: 0.35, len: 4.2, color: () => 0xfacc15, accent: () => 0x1d4ed8 },
  { kind: 'bus', share: 0.15, len: 5.4, color: () => [0xfacc15, 0xf5f5f5, 0x1d4ed8][Math.floor(Math.random() * 3)], accent: () => 0x1d4ed8 },
  { kind: 'moto', share: 0.22, len: 2.0, color: () => [0xdc2626, 0x111827, 0x2563eb, 0x9ca3af][Math.floor(Math.random() * 4)], accent: () => [0x1e3a8a, 0x166534, 0x7c2d12, 0x4b5563][Math.floor(Math.random() * 4)] },
  { kind: 'car', share: 0.28, len: 4.2, color: () => COLORS[Math.floor(Math.random() * COLORS.length)], accent: () => 0 },
];
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
const metres = (a: LngLat, b: LngLat) => Math.hypot(rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), rad(b[1] - a[1])) * R;
const bearing = (a: LngLat, b: LngLat) => ((Math.atan2((b[0] - a[0]) * Math.cos(rad(a[1])), b[1] - a[1]) * 180) / Math.PI + 360) % 360;

// ───────── Sample street traffic for the demo (the same rule in the map style and in the car simulation) ─────────
const CLASS_W: Record<string, number> = { motorway: 3, trunk: 3, primary: 4, secondary: 2, tertiary: 1 };
const BY_INDEX: Level[] = ['fluide', 'fluide', 'fluide', 'modere', 'modere', 'bouchon', 'bloque'];
export function demoLevel(props: Record<string, unknown> | null | undefined): Level {
  const cls = String(props?.class ?? ''); if (!(cls in CLASS_W)) return 'fluide';
  const name = String(props?.name ?? props?.['name:latin'] ?? 'x');
  return BY_INDEX[(name.length + CLASS_W[cls]) % 7];
}
/** MapLibre expression giving the same level as demoLevel() for a street feature. */
export function demoLevelExpression(colours: Record<Level, string>): ExpressionSpecification {
  const idx: ExpressionSpecification = ['%', ['+', ['length', ['to-string', ['coalesce', ['get', 'name'], ['get', 'name:latin'], 'x']]],
    ['match', ['get', 'class'], 'motorway', 3, 'trunk', 3, 'primary', 4, 'secondary', 2, 'tertiary', 1, 0]], 7];
  return ['match', idx, [0, 1, 2], colours.fluide, [3, 4], colours.modere, 5, colours.bouchon, colours.bloque];
}
export const demoColouredClasses = COLOURED;

export function trafficSim(map: MLMap, onCars: (cars: TrafficCar[]) => void, opts: { maxCars?: number; demo?: () => boolean; hero?: () => TrafficCar | null } = {}) {
  const maxCars = opts.maxCars ?? 110;
  let cars: Car[] = [], roads = new Map<string, Road>(), enabled = true, lastScan = 0, rand = 7;
  const rnd = () => ((rand = (rand * 16807) % 2147483647) / 2147483647);

  /** Level of the measured traffic nearest a point, from the app's traffic source, if any. */
  function measuredLevels() {
    const grid = new Map<string, Level>();
    const cell = (x: number) => Math.round(x * 4000);   // about 28 m
    if (map.getSource('traffic')) for (const f of map.querySourceFeatures('traffic')) {
      const lv = f.properties?.level as Level | undefined; if (!lv || f.geometry.type !== 'LineString') continue;
      const cs = f.geometry.coordinates as LngLat[];
      // Mark every ~10 m along the segment so a street point finds the colour drawn under it.
      for (let i = 1; i < cs.length; i++) {
        const n = Math.max(1, Math.ceil(metres(cs[i - 1], cs[i]) / 10));
        for (let j = 0; j <= n; j++) {
          const x = cs[i - 1][0] + ((cs[i][0] - cs[i - 1][0]) * j) / n, y = cs[i - 1][1] + ((cs[i][1] - cs[i - 1][1]) * j) / n;
          grid.set(`${cell(x)},${cell(y)}`, lv);
        }
      }
    }
    return (p: LngLat) => {
      const cx = cell(p[0]), cy = cell(p[1]);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const v = grid.get(`${cx + dx},${cy + dy}`); if (v) return v;
      }
      return undefined;
    };
  }

  function place(k: Car) {
    const r = k.road, s = k.dir === 1 ? k.d : r.len - k.d;
    let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++;
    const a = r.pts[i - 1], b = r.pts[i], t = Math.min(1, Math.max(0, (s - r.cum[i - 1]) / ((r.cum[i] - r.cum[i - 1]) || 1)));
    const h = bearing(a, b), heading = k.dir === 1 ? h : (h + 180) % 360, side = rad(heading + 90);
    const dLng = ((LANE_OFFSET * Math.sin(side)) / (R * Math.cos(rad(a[1])))) * (180 / Math.PI);
    const dLat = ((LANE_OFFSET * Math.cos(side)) / R) * (180 / Math.PI);
    k.pos = [a[0] + (b[0] - a[0]) * t + dLng, a[1] + (b[1] - a[1]) * t + dLat]; k.heading = heading;
  }

  const chunkAt = (r: Road, dir: 1 | -1, d: number) => r.chunks[Math.min(r.chunks.length - 1, Math.floor((dir === 1 ? d : r.len - d) / CHUNK_M))];
  function newCar(road: Road, dir: 1 | -1, d: number): Car {
    let x = rnd(), type = MIX[MIX.length - 1];
    for (const t of MIX) { if (x < t.share) { type = t; break; } x -= t.share; }
    const jitter = 0.8 + rnd() * 0.4, vmax = (KMH[chunkAt(road, dir, d)] * jitter) / 3.6;
    const k: Car = { road, dir, d, v: vmax * 0.7, vmax, jitter, kind: type.kind, len: type.len * CAR_SCALE, accent: type.accent(),
      color: type.color(), stuck: 0, pos: [0, 0], heading: 0 };
    place(k); return k;
  }

  function scan() {
    if (!map.getSource('openmaptiles') || map.getZoom() < 14) { roads.clear(); cars = []; return; }
    const measured = measuredLevels(), demo = opts.demo?.() ?? false, found = new Map<string, Road>();
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })) {
      if (!CLASSES.has(f.properties?.class) || f.properties?.brunnel === 'tunnel') continue;
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const line of lines) {
        const pts = line as LngLat[]; if (pts.length < 2) continue;
        const key = `${pts[0][0].toFixed(5)},${pts[0][1].toFixed(5)},${pts.at(-1)![0].toFixed(5)},${pts.at(-1)![1].toFixed(5)}`;
        if (found.has(key)) continue;
        const old = roads.get(key); if (old) { found.set(key, old); continue; }
        const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1], pts[i]));
        const len = cum[cum.length - 1]; if (len < 30) continue;
        // Level every 50 m: measured traffic where there is some, else the street's demo level.
        const base = demo ? demoLevel(f.properties) : undefined, chunks: Level[] = [];
        let known = base !== undefined;
        for (let m = CHUNK_M / 2; m < len + CHUNK_M / 2; m += CHUNK_M) {
          let i = 1; while (i < cum.length - 1 && cum[i] < m) i++;
          const t = Math.min(1, Math.max(0, (m - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
          const lv = measured([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]);
          if (lv) known = true;
          chunks.push(lv ?? base ?? 'fluide');
        }
        if (!known) continue;                   // no traffic information: no cars on this street
        const level = chunks[Math.floor(chunks.length / 2)];
        // OpenStreetMap one-way streets: 1 = along the drawn direction, -1 = against it.
        const ow = Number(f.properties?.oneway ?? 0);
        const dirs: Array<1 | -1> = ow === 1 ? [1] : ow === -1 ? [-1] : [1, -1];
        found.set(key, { pts, cum, len, level, key, dirs, chunks });
      }
    }
    roads = found;
    const c = map.getCenter(), centre: LngLat = [c.lng, c.lat];
    cars = cars.filter(k => roads.get(k.road.key) === k.road && metres(centre, k.pos) < 1200);
    // Fill the nearest streets once, with cars spaced along each lane.
    const near = [...roads.values()].map(r => ({ r, d: metres(centre, r.pts[Math.floor(r.pts.length / 2)]) })).filter(x => x.d < 900).sort((a, b) => a.d - b.d);
    for (const { r } of near) for (const dir of r.dirs) {
      if (cars.length >= maxCars) return;
      if (cars.some(k => k.road === r && k.dir === dir)) continue;
      // Each 50 m stretch gets as many cars as its own level calls for.
      for (let c = 0; c < r.chunks.length && cars.length < maxCars; c++) {
        const n = Math.round((CHUNK_M * FILL[r.chunks[c]]) / (CAR_LEN + MIN_GAP) + rnd() * 0.6);
        for (let i = 0; i < n && cars.length < maxCars; i++) {
          const s0 = c * CHUNK_M + (i + 0.5) * (CHUNK_M / Math.max(1, n));
          if (s0 < r.len) cars.push(newCar(r, dir, dir === 1 ? s0 : r.len - s0));
        }
      }
    }
  }

  function step(dt: number) {
    // Car following inside each lane: never closer than MIN_GAP, slow down to keep a time gap.
    const lanes = new Map<string, Car[]>();
    for (const k of cars) { const id = `${k.road.key}|${k.dir}`; (lanes.get(id) ?? lanes.set(id, []).get(id)!).push(k); }
    for (const lane of lanes.values()) {
      lane.sort((a, b) => b.d - a.d);
      lane.forEach((k, i) => {
        const lead = lane[i - 1];
        const gap = lead ? lead.d - k.d - (lead.len + k.len) / 2 : Infinity;
        k.vmax = (KMH[chunkAt(k.road, k.dir, k.d)] * k.jitter) / 3.6;   // speed of the stretch the car is on
        let want = Math.min(k.vmax, Math.max(0, (gap - MIN_GAP) / HEADWAY_S));
        // Cars crossing or turning just ahead (other streets): wait until the way is clear.
        if (heroAhead(k)) want = 0;
        else if (gap > CAR_LEN && blockedAhead(k)) want = k.stuck > 4 ? want : 0;
        k.stuck = want < 0.2 ? k.stuck + dt : 0;
        k.v += Math.max(-7 * dt, Math.min(2.5 * dt, want - k.v));
        k.d = Math.min(k.d + Math.max(0, k.v) * dt, lead ? Math.max(k.d, lead.d - (lead.len + k.len) / 2 - 0.5) : Infinity);
      });
    }
    cars = cars.filter(k => k.d < k.road.len);
    for (const k of cars) place(k);
  }

  function inFront(k: Car, p: LngLat, reach: number) {
    const h = rad(k.heading), fx = Math.sin(h), fy = Math.cos(h);
    const dx = rad(p[0] - k.pos[0]) * Math.cos(rad(k.pos[1])) * R, dy = rad(p[1] - k.pos[1]) * R;
    const ahead = dx * fx + dy * fy, side = Math.abs(dx * fy - dy * fx);
    return ahead > 0 && ahead < reach && side < CAR_W * 1.1;
  }
  function blockedAhead(k: Car) {
    for (const o of cars) if (o !== k && !(o.road === k.road && o.dir === k.dir) && inFront(k, o.pos, CAR_LEN + 4)) return true;
    return false;
  }
  /** Cars never drive into the driver's car: they stop behind it and stay out of its way. */
  function heroAhead(k: Car) {
    const h = opts.hero?.(); return !!h && inFront(k, [h.lng, h.lat], CAR_LEN * 2 + 4);
  }

  /** New cars enter at the start of each lane when there is room. */
  function spawn() {
    const c = map.getCenter(), centre: LngLat = [c.lng, c.lat];
    for (const r of roads.values()) {
      if (cars.length >= maxCars) return;
      if (metres(centre, r.pts[Math.floor(r.pts.length / 2)]) > 900) continue;
      for (const dir of r.dirs) {
        const lane = cars.filter(k => k.road === r && k.dir === dir);
        const want = Math.min(14, Math.round(r.chunks.reduce((a, c) => a + (CHUNK_M * FILL[c]) / (CAR_LEN + MIN_GAP), 0)));
        if (lane.length >= want || lane.some(k => k.d < CAR_LEN + MIN_GAP + 2) || rnd() > 0.15) continue;
        cars.push(newCar(r, dir, 0));
      }
    }
  }

  return {
    /** Distance (m) to the nearest sample car ahead of a pose in the same lane, or Infinity. */
    gapAhead(p: TrafficCar) {
      let best = Infinity; const h = rad(p.heading), fx = Math.sin(h), fy = Math.cos(h);
      for (const o of cars) {
        const dx = rad(o.pos[0] - p.lng) * Math.cos(rad(p.lat)) * R, dy = rad(o.pos[1] - p.lat) * R;
        const ahead = dx * fx + dy * fy, side = Math.abs(dx * fy - dy * fx);
        if (ahead > 0 && side < CAR_W && ahead < best) best = ahead;
      }
      return best;
    },
    setEnabled(on: boolean) { enabled = on; if (!on) { cars = []; onCars([]); } },
    tick(now: number, dt: number) {
      if (!enabled) return;
      if (now - lastScan > 2500) { lastScan = now; scan(); spawn(); }
      step(dt);
      onCars(cars.map(k => ({ lng: k.pos[0], lat: k.pos[1], heading: k.heading, color: k.color, kind: k.kind, accent: k.accent })));
    },
  };
}
