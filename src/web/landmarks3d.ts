/**
 * Kinshasa's important places, found in the map's own OpenStreetMap data (never typed-in positions):
 * as you drive near one, its building turns gold, a marker stands over it, its name shows in
 * Lingala and French, and a note says you are passing it.
 */
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { TrafficCar } from './car-layer.ts';
import { getLang } from './i18n.ts';

type LngLat = [number, number];
export interface Landmark { name: string; kind: Kind; pos: LngLat; tower?: boolean }
type Kind = 'stadium' | 'station' | 'market' | 'church' | 'university' | 'airport' | 'palace' | 'monument' | 'hotel' | 'tower' | 'square';

/** Names that matter to people in Kinshasa (matched loosely, accents ignored). */
const IMPORTANT: [RegExp, Kind][] = [
  [/stade des martyrs|stade tata raphael|stade/, 'stadium'],
  [/gare centrale|gare de kinshasa/, 'station'],
  [/grand marche|marche central|zando|marche de la liberte|marche gambela/, 'market'],
  [/cathedrale|notre.dame du congo/, 'church'],
  [/universite de kinshasa|unikin|universite pedagogique|upn|isp|ista/, 'university'],
  [/aeroport|n.?djili|ndolo/, 'airport'],
  [/palais du peuple|palais de la nation|palais de marbre|hotel de ville/, 'palace'],
  [/tour de l.?echangeur|echangeur de limete/, 'tower'],
  [/monument|mausolee|statue|lumumba|kabila|place de la victoire|rond.point victoire|rond.point mandela/, 'monument'],
  [/fleuve congo hotel|hotel memling|pullman|hotel du fleuve|grand hotel/, 'hotel'],
  [/boulevard du 30 juin|place|rond.point/, 'square'],
];
const KIND_LABEL: Record<Kind, { ln: string; fr: string }> = {   // LINGALA TO REVIEW
  stadium: { ln: 'Esika ya masano', fr: 'Stade' }, station: { ln: 'Esika ya engbunduka', fr: 'Gare' },
  market: { ln: 'Zando', fr: 'Marché' }, church: { ln: 'Ndako ya Nzambe', fr: 'Église' },
  university: { ln: 'Kelasi monene', fr: 'Université' }, airport: { ln: 'Libanda ya mpepo', fr: 'Aéroport' },
  palace: { ln: 'Ndako ya Leta', fr: 'Bâtiment officiel' }, tower: { ln: 'Tour monene', fr: 'Tour' },
  monument: { ln: 'Ekeko', fr: 'Monument' }, hotel: { ln: 'Hotele', fr: 'Hôtel' }, square: { ln: 'Esika monene', fr: 'Lieu connu' },
};
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
const metres = (a: LngLat, b: LngLat) => Math.hypot(rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), rad(b[1] - a[1])) * R;

export function kindLabel(k: Kind) { return KIND_LABEL[k][getLang()]; }

export function landmarks3d(map: MLMap, onMarkers: (t: TrafficCar[]) => void, onPassing: (l: Landmark) => void) {
  let found = new Map<string, Landmark>(), lastScan = 0, announced = new Set<string>();

  function scan() {
    if (!map.getSource('openmaptiles')) return;
    const c = map.getCenter(), centre: LngLat = [c.lng, c.lat];
    for (const layer of ['poi', 'aerodrome_label', 'place', 'transportation_name']) {
      let feats; try { feats = map.querySourceFeatures('openmaptiles', { sourceLayer: layer }); } catch { continue; }
      for (const f of feats) {
        const name = String(f.properties?.name ?? f.properties?.['name:latin'] ?? ''); if (!name) continue;
        const p = plain(name), hit = IMPORTANT.find(([re]) => re.test(p)); if (!hit) continue;
        if (layer === 'transportation_name' && hit[1] !== 'square') continue;
        if (layer === 'place' && hit[1] === 'square') continue;
        const g = f.geometry, pos = (g.type === 'Point' ? g.coordinates : g.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)] : null) as LngLat | null;
        if (!pos || found.has(name) || metres(centre, pos) > 3000) continue;
        // A generic word ("stade", "place") only counts for the feature's own class, to avoid every small square.
        if ((hit[0].source.endsWith('|stade/') || hit[1] === 'square') && !/stadium|pitch|sports|attraction|monument|square|tertiary|primary|secondary|trunk/.test(String(f.properties?.class ?? '') + String(f.properties?.subclass ?? ''))) continue;
        found.set(name, { name, kind: hit[1], pos, tower: hit[1] === 'tower' });
      }
    }
    const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [...found.values()].map(l => ({
      type: 'Feature', properties: { label: `${l.name}\n${kindLabel(l.kind)}` }, geometry: { type: 'Point', coordinates: l.pos } })) };
    (map.getSource('kf-lm') as GeoJSONSource | undefined)?.setData(fc);
  }

  return {
    all: () => [...found.values()],
    /** Labels follow the screen language. */
    relabel() { lastScan = 0; },
    tick(now: number, me: LngLat | null) {
      if (now - lastScan > 3000) { lastScan = now; scan(); }
      const markers: TrafficCar[] = [];
      for (const l of found.values()) {
        markers.push({ lng: l.pos[0], lat: l.pos[1], heading: (now / 40) % 360, color: 0xfacc15, accent: 0xffffff, kind: l.tower ? 'tower' : 'beacon' });
        if (me && !announced.has(l.name) && metres(me, l.pos) < 250) { announced.add(l.name); onPassing(l); }
      }
      onMarkers(markers);
    },
    /** Polygons that contain a landmark point (to colour that building gold). */
    contains(poly: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
      const rings = poly.type === 'Polygon' ? [poly.coordinates[0]] : poly.coordinates.map(p => p[0]);
      for (const l of found.values()) for (const ring of rings) if (inside(l.pos, ring as LngLat[])) return true;
      return false;
    },
  };
}

function inside(p: LngLat, ring: LngLat[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
