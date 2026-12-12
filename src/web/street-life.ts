/**
 * People, street vendors and stalls along Kinshasa's busy streets, more around markets, known
 * places and junctions. Pure decoration: they stay on the pavements and never on the road.
 */
import type { Map as MLMap } from 'maplibre-gl';
import type { TrafficCar } from './car-layer.ts';

type LngLat = [number, number];
interface Item { kind: 'walker' | 'vendor' | 'stall'; line: LngLat[]; cum: number[]; s: number; side: 1 | -1; off: number; dir: 1 | -1; speed: number; color: number; accent: number; turn: number }

const BUSY = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
const SHIRTS = [0xfacc15, 0xdc2626, 0x2563eb, 0x16a34a, 0xf97316, 0x9333ea, 0xffffff, 0x0891b2, 0xdb2777];
const PARASOLS = [0xdc2626, 0xfacc15, 0x2563eb, 0x16a34a, 0xf97316, 0xffffff];
const GOODS = [0xf59e0b, 0x65a30d, 0xdc2626, 0xfde68a, 0x7c2d12];
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
const metres = (a: LngLat, b: LngLat) => Math.hypot(rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), rad(b[1] - a[1])) * R;
const bearing = (a: LngLat, b: LngLat) => ((Math.atan2((b[0] - a[0]) * Math.cos(rad(a[1])), b[1] - a[1]) * 180) / Math.PI + 360) % 360;
/** Same random numbers for the same street every time, so stalls don't jump around between scans. */
function seeded(key: string) { let h = 2166136261; for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }

export function streetLife(map: MLMap, onThings: (t: TrafficCar[]) => void, hotspots: () => LngLat[], max = 180) {
  let items: Item[] = [], enabled = true, lastScan = 0;

  function scan() {
    if (!map.getSource('openmaptiles') || map.getZoom() < 15) { items = []; return; }
    const c = map.getCenter(), centre: LngLat = [c.lng, c.lat], hot = hotspots(), out: Item[] = [];
    const ends = new Map<string, number>();
    const lines: { pts: LngLat[]; key: string }[] = [];
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })) {
      if (!BUSY.has(f.properties?.class) || f.properties?.brunnel) continue;
      const ls = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const l of ls) {
        const pts = l as LngLat[]; if (pts.length < 2 || metres(centre, pts[Math.floor(pts.length / 2)]) > 700) continue;
        const key = `${pts[0][0].toFixed(5)},${pts[0][1].toFixed(5)}`; lines.push({ pts, key });
        for (const p of [pts[0], pts.at(-1)!]) { const k = `${p[0].toFixed(4)},${p[1].toFixed(4)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
      }
    }
    const junctions = [...ends.entries()].filter(([, n]) => n >= 3).map(([k]) => k.split(',').map(Number) as LngLat);
    const seen = new Set<string>();
    for (const { pts, key } of lines) {
      if (seen.has(key)) continue; seen.add(key);
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1], pts[i]));
      const rnd = seeded(key), len = cum.at(-1)!;
      for (let s = 10; s < len - 10; s += 22) for (const side of [1, -1] as const) {
        const at = pointAt(pts, cum, s, 0, 1);
        // Livelier near markets, known places and junctions.
        const near = (list: LngLat[], m: number) => list.some(p => metres(p, at.pos) < m);
        const boost = (near(hot, 350) ? 3 : 1) * (near(junctions, 60) ? 2 : 1);
        const x = rnd();
        const kind = x < 0.035 * boost ? 'stall' : x < 0.09 * boost ? 'vendor' : x < 0.25 * boost ? 'walker' : null;
        const color = SHIRTS[Math.floor(rnd() * SHIRTS.length)], accent = kind === 'stall' ? GOODS[Math.floor(rnd() * GOODS.length)] : PARASOLS[Math.floor(rnd() * PARASOLS.length)];
        const it: Item = { kind: kind ?? 'walker', line: pts, cum, s, side, off: 7.5 + rnd() * 2, dir: rnd() < 0.5 ? 1 : -1,
          speed: 1.0 + rnd() * 0.6, color: kind === 'stall' ? PARASOLS[Math.floor(rnd() * PARASOLS.length)] : color, accent, turn: rnd() * 360 };
        if (kind) out.push(it);
      }
    }
    out.sort((a, b) => metres(centre, pointAt(a.line, a.cum, a.s, 0, 1).pos) - metres(centre, pointAt(b.line, b.cum, b.s, 0, 1).pos));
    items = out.slice(0, max);
  }

  function pointAt(pts: LngLat[], cum: number[], s: number, off: number, side: 1 | -1) {
    let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const a = pts[i - 1], b = pts[i], t = Math.min(1, Math.max(0, (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
    const h = bearing(a, b), sd = rad(h + 90 * side);
    return { pos: [a[0] + (b[0] - a[0]) * t + ((off * Math.sin(sd)) / (R * Math.cos(rad(a[1])))) * (180 / Math.PI),
      a[1] + (b[1] - a[1]) * t + ((off * Math.cos(sd)) / R) * (180 / Math.PI)] as LngLat, heading: h };
  }

  return {
    setEnabled(on: boolean) { enabled = on; if (!on) { items = []; onThings([]); } },
    tick(now: number, dt: number) {
      if (!enabled) return;
      if (now - lastScan > 3000) { lastScan = now; scan(); }
      onThings(items.map(it => {
        if (it.kind === 'walker') {
          it.s += it.dir * it.speed * dt; const len = it.cum.at(-1)!;
          if (it.s < 2 || it.s > len - 2) { it.dir = it.dir === 1 ? -1 : 1; it.s = Math.min(len - 2, Math.max(2, it.s)); }
        }
        const p = pointAt(it.line, it.cum, it.s, it.off, it.side);
        const heading = it.kind === 'walker' ? (it.dir === 1 ? p.heading : (p.heading + 180) % 360) : (p.heading + it.turn) % 360;
        return { lng: p.pos[0], lat: p.pos[1], heading, color: it.color, accent: it.accent, kind: it.kind };
      }));
    },
  };
}
