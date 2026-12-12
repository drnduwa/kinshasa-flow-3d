/**
 * Sample cars driving the real streets around the camera, for the look of a busy city.
 * Streets come from the map's own OpenStreetMap tiles. Cars go slower and bunch up where the
 * traffic layer says the street is slow. These cars are decoration, never data.
 */
import type { Map as MLMap } from 'maplibre-gl';
import type { TrafficCar } from './car-layer.ts';

type LngLat = [number, number];
interface Road { pts: LngLat[]; cum: number[]; len: number; level: Level }
interface Car { road: Road; s: number; dir: 1 | -1; kmh: number; color: number; lane: number }
type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';

const CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']);
const KMH: Record<Level, number> = { fluide: 38, modere: 20, bouchon: 8, bloque: 2 };
const DENSITY: Record<Level, number> = { fluide: 1 / 140, modere: 1 / 70, bouchon: 1 / 28, bloque: 1 / 18 }; // cars per metre
const COLORS = [0xf5f5f5, 0xf5f5f5, 0x1f2937, 0x9ca3af, 0x2563eb, 0xfacc15, 0xdc2626, 0x0f766e, 0xe5e7eb, 0x7c2d12];
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
const metres = (a: LngLat, b: LngLat) => {
  const x = rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), y = rad(b[1] - a[1]);
  return Math.hypot(x, y) * R;
};
const bearing = (a: LngLat, b: LngLat) => {
  const x = (b[0] - a[0]) * Math.cos(rad(a[1])), y = b[1] - a[1];
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
};

export function trafficSim(map: MLMap, onCars: (cars: TrafficCar[]) => void, maxCars = 120) {
  let cars: Car[] = [], roads: Road[] = [], enabled = true, lastScan = 0, rand = 1;
  const rnd = () => ((rand = (rand * 16807) % 2147483647) / 2147483647);

  /** Level of the traffic feature nearest a point, from the app's traffic source (if any). */
  function levelIndex() {
    const grid = new Map<string, Level>();
    if (!map.getSource('traffic')) return () => 'fluide' as Level;
    for (const f of map.querySourceFeatures('traffic')) {
      const lv = f.properties?.level as Level | undefined; if (!lv || f.geometry.type !== 'LineString') continue;
      for (const c of f.geometry.coordinates) grid.set(`${Math.round(c[0] * 2000)},${Math.round(c[1] * 2000)}`, lv);
    }
    return (p: LngLat) => grid.get(`${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)}`) ?? 'fluide';
  }

  function scan() {
    if (!map.getSource('openmaptiles') || map.getZoom() < 13.5) { roads = []; cars = []; return; }
    const lvl = levelIndex(), seen = new Set<string>(), out: Road[] = [];
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })) {
      if (!CLASSES.has(f.properties?.class) || f.properties?.brunnel === 'tunnel') continue;
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const line of lines) {
        const pts = line as LngLat[]; if (pts.length < 2) continue;
        const key = `${pts[0][0].toFixed(5)},${pts[0][1].toFixed(5)},${pts.length}`; if (seen.has(key)) continue; seen.add(key);
        const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1], pts[i]));
        const len = cum[cum.length - 1]; if (len < 40) continue;
        out.push({ pts, cum, len, level: lvl(pts[Math.floor(pts.length / 2)]) });
      }
    }
    roads = out;
    // Keep cars whose road still exists; top up towards the density each road's level calls for.
    const centre = map.getCenter(), c: LngLat = [centre.lng, centre.lat];
    const near = roads.map(r => ({ r, d: metres(c, r.pts[Math.floor(r.pts.length / 2)]) })).sort((a, b) => a.d - b.d).slice(0, 80);
    cars = cars.filter(k => roads.includes(k.road) && metres(c, at(k).pos) < 1500);
    for (const { r } of near) {
      const want = Math.min(12, Math.round(r.len * DENSITY[r.level]));
      const have = cars.filter(k => k.road === r).length;
      for (let i = have; i < want && cars.length < maxCars; i++) {
        cars.push({ road: r, s: rnd() * r.len, dir: rnd() < 0.5 ? 1 : -1, kmh: KMH[r.level] * (0.7 + rnd() * 0.6),
          color: COLORS[Math.floor(rnd() * COLORS.length)], lane: 0.7 + rnd() * 0.3 });
      }
    }
  }

  function at(k: Car): { pos: LngLat; heading: number } {
    const r = k.road; let i = 1;
    while (i < r.cum.length - 1 && r.cum[i] < k.s) i++;
    const a = r.pts[i - 1], b = r.pts[i], t = Math.min(1, Math.max(0, (k.s - r.cum[i - 1]) / ((r.cum[i] - r.cum[i - 1]) || 1)));
    const h = bearing(a, b), heading = k.dir === 1 ? h : (h + 180) % 360;
    // Drive on the right: shift about 2.5 m to the right of the direction of travel.
    const off = 2.5 * k.lane, side = rad(heading + 90);
    const dLng = (off * Math.sin(side)) / (R * Math.cos(rad(a[1]))) * (180 / Math.PI), dLat = (off * Math.cos(side)) / R * (180 / Math.PI);
    return { pos: [a[0] + (b[0] - a[0]) * t + dLng, a[1] + (b[1] - a[1]) * t + dLat], heading };
  }

  return {
    setEnabled(on: boolean) { enabled = on; if (!on) { cars = []; onCars([]); } },
    tick(now: number, dt: number) {
      if (!enabled) return;
      if (now - lastScan > 2500) { lastScan = now; scan(); }
      for (const k of cars) {
        k.s += (k.dir * k.kmh / 3.6) * dt;
        if (k.s > k.road.len) { k.s = k.road.len; k.dir = -1; }
        if (k.s < 0) { k.s = 0; k.dir = 1; }
      }
      onCars(cars.map(k => { const p = at(k); return { lng: p.pos[0], lat: p.pos[1], heading: p.heading, color: k.color }; }));
    },
  };
}
