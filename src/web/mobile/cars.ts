/**
 * Little cars moving along the coloured streets of the phone map, at the speed of each street's level:
 * quick and spaced when fluide, packed and crawling when bloqué. Drawn when zoomed in enough to read a street,
 * from the streets on screen (members' and Google's traffic, and the demonstration colours when they are on).
 */
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { demoLevel, type Level } from '../../shared/traffic.ts';

const COLORS = { y: '#facc15', w: '#f1f5f9', b: '#38bdf8', o: '#fb923c' } as const;
const KEYS = Object.keys(COLORS) as Array<keyof typeof COLORS>;
/** Metres a car covers per real second on screen (sped up so the motion reads), and cars per 100 m. */
const SPEED: Record<Level, number> = { fluide: 70, modere: 38, bouchon: 14, bloque: 3 };
const DENSITY: Record<Level, number> = { fluide: 0.35, modere: 0.7, bouchon: 1.2, bloque: 1.6 };
const MIN_ZOOM = 13;

interface Path { pts: Array<[number, number]>; cum: number[]; len: number; level: Level }
interface Car { p: Path; s: number; dir: 1 | -1; v: number; img: string }

/** A top-down car pointing north, drawn once per colour. */
function carImage(color: string): ImageData {
  const W = 20, H = 36, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(3, 4, 16, 31, 5); g.fill();
  g.fillStyle = color; g.beginPath(); g.roundRect(2, 1, 16, 32, 5); g.fill();
  g.fillStyle = '#0f1b2a'; g.beginPath(); g.roundRect(4, 8, 12, 7, 2); g.fill(); g.beginPath(); g.roundRect(4, 22, 12, 5, 2); g.fill();
  g.fillStyle = '#fef9c3'; g.fillRect(4, 1, 3, 2); g.fillRect(13, 1, 3, 2);
  g.fillStyle = '#ef4444'; g.fillRect(4, 31, 3, 2); g.fillRect(13, 31, 3, 2);
  return g.getImageData(0, 0, W, H);
}

export function mapCars(map: MLMap, opts: { layers: () => string[] }) {
  let cars: Car[] = [], raf = 0, last = 0, on = true;
  const kx = () => Math.cos((map.getCenter().lat * Math.PI) / 180) * 111_320, KY = 110_540;

  function addLayers() {
    for (const k of KEYS) if (!map.hasImage(`kf-car-${k}`)) map.addImage(`kf-car-${k}`, carImage(COLORS[k]), { pixelRatio: 2 });
    if (!map.getSource('kf-cars')) map.addSource('kf-cars', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    if (!map.getLayer('kf-cars')) map.addLayer({ id: 'kf-cars', type: 'symbol', source: 'kf-cars', minzoom: MIN_ZOOM,
      layout: { 'icon-image': ['get', 'img'], 'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, 0.5, 15, 0.75, 17, 1.1, 19, 1.6] } },
    map.getLayer('alts') ? 'alts' : undefined);
  }

  /** The coloured streets on screen, as paths with their level, and cars spread along them. */
  function rebuild() {
    if (!map.getLayer('kf-cars') || map.getZoom() < MIN_ZOOM) { cars = []; return; }
    const layers = opts.layers().filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    if (!layers.length) { cars = []; return; }
    const fx = kx(), seen = new Set<string>(), paths: Path[] = [];
    for (const f of map.queryRenderedFeatures({ layers })) {
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      const props = f.properties ?? {};
      const level: Level = (['fluide', 'modere', 'bouchon', 'bloque'] as const).includes(props.level) ? props.level : demoLevel(props);
      for (const l of lines as Array<Array<[number, number]>>) {
        if (l.length < 2) continue;
        const key = `${l[0][0].toFixed(5)},${l[0][1].toFixed(5)},${l.length}`; if (seen.has(key)) continue; seen.add(key);
        const cum = [0]; for (let i = 1; i < l.length; i++) cum.push(cum[i - 1] + Math.hypot((l[i][0] - l[i - 1][0]) * fx, (l[i][1] - l[i - 1][1]) * KY));
        const len = cum[cum.length - 1]; if (len < 60) continue;
        paths.push({ pts: l, cum, len, level });
      }
    }
    paths.sort((a, b) => b.len - a.len);
    const next: Car[] = [];
    let i = 0;
    for (const p of paths.slice(0, 80)) {
      const n = Math.max(1, Math.min(14, Math.round((p.len / 100) * DENSITY[p.level])));
      for (let k = 0; k < n && next.length < 240; k++, i++) {
        const dir: 1 | -1 = k % 2 ? -1 : 1;
        next.push({ p, s: (p.len * (k + 0.5)) / n, dir, v: SPEED[p.level] * (0.75 + ((i * 37) % 10) / 20), img: `kf-car-${KEYS[(i * 7) % KEYS.length]}` });
      }
    }
    cars = next;
  }

  function at(p: Path, s: number): { pos: [number, number]; b: number } {
    let j = 1; while (j < p.cum.length - 1 && p.cum[j] < s) j++;
    const a = p.pts[j - 1], b = p.pts[j], f = (s - p.cum[j - 1]) / ((p.cum[j] - p.cum[j - 1]) || 1);
    const fx = kx(), bearing = (Math.atan2((b[0] - a[0]) * fx, (b[1] - a[1]) * KY) * 180) / Math.PI;
    return { pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], b: bearing };
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (!on || document.hidden || now - last < 60) return;          // about 16 updates a second is enough to read as motion
    const dt = Math.min(0.2, (now - (last || now)) / 1000); last = now;
    const src = map.getSource('kf-cars') as GeoJSONSource | undefined; if (!src) return;
    if (!cars.length || map.getZoom() < MIN_ZOOM) { src.setData({ type: 'FeatureCollection', features: [] }); return; }
    const feats: GeoJSON.Feature[] = [];
    for (const c of cars) {
      // Jammed streets stop and start, like a real bouchon.
      const go = c.p.level === 'bouchon' || c.p.level === 'bloque' ? (Math.sin(now / 900 + c.s / 9) > 0.1 ? 1 : 0.1) : 1;
      c.s += c.dir * c.v * go * dt;
      if (c.s > c.p.len) c.s -= c.p.len; if (c.s < 0) c.s += c.p.len;
      const { pos, b } = at(c.p, c.s);
      // Keep to the right-hand side of the street: a small offset to the right of the way the car is going.
      const off = 0.000035, br = ((b + (c.dir < 0 ? 180 : 0)) * Math.PI) / 180;
      feats.push({ type: 'Feature', properties: { img: c.img, b: b + (c.dir < 0 ? 180 : 0) },
        geometry: { type: 'Point', coordinates: [pos[0] + Math.cos(br) * off, pos[1] - Math.sin(br) * off] } });
    }
    src.setData({ type: 'FeatureCollection', features: feats });
  }

  let timer = 0;
  const later = () => { clearTimeout(timer); timer = window.setTimeout(rebuild, 400); };
  map.on('moveend', later); map.on('idle', () => { if (!cars.length) later(); });
  raf = requestAnimationFrame(frame);
  return {
    addLayers() { addLayers(); later(); },
    refresh: later,
    setOn(v: boolean) { on = v; if (!v) (map.getSource('kf-cars') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] }); },
    stop() { cancelAnimationFrame(raf); clearTimeout(timer); },
  };
}
