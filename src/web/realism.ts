/**
 * The city's look: sky and sun light, day and night maps, real building heights,
 * optional satellite ground (MapTiler key) and optional Google photo-real 3D city (Google key).
 */
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl';

export const DAY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
export const NIGHT_STYLE = 'https://tiles.openfreemap.org/styles/dark';

// ───────── Sun ─────────
/** Sun azimuth (deg clockwise from north) and elevation (deg) for a place and time (NOAA approximation). */
export function sunPosition(date: Date, lat: number, lng: number) {
  const rad = Math.PI / 180, day = date.getTime() / 86_400_000 + 2440587.5 - 2451545;
  const g = rad * ((357.529 + 0.98560028 * day) % 360), q = (280.459 + 0.98564736 * day) % 360;
  const L = rad * ((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360), e = rad * (23.439 - 0.00000036 * day);
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * day) % 24, ha = rad * ((gmst * 15 + lng) % 360) - ra;
  const phi = lat * rad;
  const elev = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { azimuth: (az / rad + 360) % 360, elevation: elev / rad };
}

/** Sky colours and the light that shades buildings, for the current sun. */
export function applySkyAndLight(map: MLMap, sun: { azimuth: number; elevation: number }, night: boolean) {
  const golden = !night && sun.elevation < 12;
  map.setSky(night
    ? { 'sky-color': '#0b1830', 'horizon-color': '#1d2b4a', 'fog-color': '#0d1526', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 }
    : { 'sky-color': golden ? '#f3b27a' : '#7fb8ec', 'horizon-color': golden ? '#ffd9a8' : '#dcecf8', 'fog-color': golden ? '#f4dcc2' : '#e8eef3',
        'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.9 });
  // MapLibre light position: [radial, azimuthal (deg from north), polar (deg from straight up)].
  map.setLight({ anchor: 'map', color: night ? '#8090b8' : golden ? '#ffd2a0' : '#ffffff', intensity: night ? 0.15 : 0.45,
    position: [1.3, sun.azimuth, Math.min(85, Math.max(10, 90 - Math.max(5, sun.elevation)))] });
}

// ───────── Buildings at real heights ─────────
// Kinshasa's usual walls: rendered cement, cream and ochre paint, a few pastel and white buildings.
const DAY_FACADES = ['#e6ded0', '#dcd2bf', '#d8c3a0', '#cdb08a', '#efe9de', '#d9cdb8', '#c9b79c', '#e3d3b6', '#bfc7c4', '#d4c8b0'];
const NIGHT_FACADES = ['#3b3f4a', '#42454f', '#47443f', '#3d4148', '#4a4842', '#3f3d45', '#44464a', '#4b463d', '#3a4045', '#45423d'];

export interface BuildingsHandle { refresh(force?: boolean): void; setNight(n: boolean): void; setVisible(v: boolean): void; hasHeights: boolean }

export function realBuildings(map: MLMap, api: string, hasHeights: boolean): BuildingsHandle {
  const cache = new Map<string, number>();
  let night = false, visible = true, busy = false, lastCentre: [number, number] = [0, 0], lastCount = -1;

  const facadeExpr = (): ExpressionSpecification => {
    const pal = night ? NIGHT_FACADES : DAY_FACADES;
    const m: unknown[] = ['match', ['get', 'c']]; pal.forEach((c, i) => m.push(i, c)); m.push(pal[0]);
    return m as ExpressionSpecification;
  };

  function ensureLayer() {
    if (!map.getSource('kf-buildings')) map.addSource('kf-buildings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    if (!map.getLayer('kf-buildings')) {
      const before = map.getLayer('route') ? 'route' : undefined;
      map.addLayer({ id: 'kf-buildings', type: 'fill-extrusion', source: 'kf-buildings', minzoom: 14,
        paint: { 'fill-extrusion-color': facadeExpr(), 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } }, before);
    }
  }

  /** Hide the map style's own buildings once ours are drawn. */
  function hideStyleBuildings(hide: boolean) {
    for (const l of map.getStyle().layers) {
      if (l.id === 'kf-buildings' || !('source-layer' in l) || l['source-layer'] !== 'building') continue;
      map.setLayoutProperty(l.id, 'visibility', hide ? 'none' : 'visible');
    }
  }

  async function refresh(force = false) {
    if (busy || !visible || !map.getSource('openmaptiles') || map.getZoom() < 14) return;
    const c = map.getCenter(), moved = Math.hypot(c.lng - lastCentre[0], c.lat - lastCentre[1]) * 111_000;
    const feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
    if (!force && moved < 120 && Math.abs(feats.length - lastCount) < 20) return;
    busy = true; lastCentre = [c.lng, c.lat]; lastCount = feats.length;
    try {
      const items: { key: string; centre: [number, number]; poly: GeoJSON.Polygon | GeoJSON.MultiPolygon; osmH: number }[] = [];
      for (const f of feats) {
        if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') continue;
        const ring = (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0]) as [number, number][];
        let x = 0, y = 0; for (const p of ring) { x += p[0]; y += p[1]; }
        const centre: [number, number] = [x / ring.length, y / ring.length];
        items.push({ key: `${centre[0].toFixed(5)},${centre[1].toFixed(5)}`, centre, poly: f.geometry, osmH: Number(f.properties?.render_height) || 0 });
      }
      items.sort((a, b) => Math.hypot(a.centre[0] - c.lng, a.centre[1] - c.lat) - Math.hypot(b.centre[0] - c.lng, b.centre[1] - c.lat));
      const near = items.slice(0, 6000);
      const missing = hasHeights ? near.filter(i => !cache.has(i.key)) : [];
      for (let k = 0; k < missing.length; k += 4000) {
        const batch = missing.slice(k, k + 4000);
        const res = await fetch(`${api}/heights`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pts: batch.map(i => i.centre) }) });
        if (!res.ok) break;
        const { h } = await res.json() as { h: number[] };
        batch.forEach((i, j) => cache.set(i.key, h[j] ?? 0));
      }
      const features: GeoJSON.Feature[] = near.map(i => {
        const hash = Math.abs(Math.round(i.centre[0] * 1e5) * 31 + Math.round(i.centre[1] * 1e5) * 17);
        const known = cache.get(i.key) ?? 0;
        // Google's measured height first, then OpenStreetMap's, then a typical one or two storeys.
        const h = Math.min(80, known >= 2.5 ? known : i.osmH > 3 && i.osmH !== 5 ? i.osmH : 3 + (hash % 3) * 0.6);
        return { type: 'Feature', properties: { h: Math.round(h * 10) / 10, c: hash % 10 }, geometry: i.poly };
      });
      ensureLayer();
      (map.getSource('kf-buildings') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
      hideStyleBuildings(features.length > 0);
    } catch { /* offline: keep what is drawn */ } finally { busy = false; }
  }

  return {
    hasHeights,
    refresh,
    setNight(n) { night = n; if (map.getLayer('kf-buildings')) map.setPaintProperty('kf-buildings', 'fill-extrusion-color', facadeExpr()); },
    setVisible(v) {
      visible = v;
      if (map.getLayer('kf-buildings')) map.setLayoutProperty('kf-buildings', 'visibility', v ? 'visible' : 'none');
      if (!v) hideStyleBuildings(false); else void refresh(true);
    },
  };
}

// ───────── Satellite ground (MapTiler) ─────────
let hiddenFills: string[] = [];
let satErrorHooked = false;
export function setSatellite(map: MLMap, key: string, on: boolean, onFail?: (m: string) => void) {
  if (on && onFail && !satErrorHooked) {
    satErrorHooked = true;
    map.on('error', e => {
      const ev = e as unknown as { sourceId?: string; error?: { status?: number } };
      if (ev.sourceId !== 'kf-sat' || !map.getLayer('kf-sat')) return;
      setSatellite(map, key, false);
      onFail(`Satellite indisponible : la clé MapTiler a été refusée${ev.error?.status ? ` (${ev.error.status})` : ''}.`);
    });
  }
  if (on) {
    if (!map.getSource('kf-sat')) map.addSource('kf-sat', { type: 'raster', url: `https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=${encodeURIComponent(key)}`, tileSize: 256 });
    const layers = map.getStyle().layers;
    const firstAbove = layers.find(l => l.type !== 'background')?.id;
    if (!map.getLayer('kf-sat')) map.addLayer({ id: 'kf-sat', type: 'raster', source: 'kf-sat', paint: { 'raster-saturation': -0.1 } }, firstAbove);
    hiddenFills = layers.filter(l => l.type === 'fill' && (!('source-layer' in l) || l['source-layer'] !== 'building')).map(l => l.id);
    for (const id of hiddenFills) map.setLayoutProperty(id, 'visibility', 'none');
  } else {
    if (map.getLayer('kf-sat')) map.removeLayer('kf-sat');
    for (const id of hiddenFills) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    hiddenFills = [];
  }
}

// ───────── Google Photorealistic 3D Tiles (deck.gl, loaded only when switched on) ─────────
type Overlay = { setProps(p: object): void; finalize?(): void };
let overlay: Overlay | null = null;
const credits = new Map<string, number>();

let googleFail: ((m: string) => void) | null = null;
window.addEventListener('unhandledrejection', e => {
  const msg = String((e.reason as Error)?.message ?? e.reason ?? '');
  if (googleFail && msg.includes('tile.googleapis.com')) { e.preventDefault(); googleFail(msg.match(/\((\d{3})\)/)?.[1] ?? msg); }
});

/** onError is called once if Google refuses the tiles (bad key, billing off, or the API not enabled). */
export async function setGoogle3D(map: MLMap, key: string, on: boolean, creditsEl: HTMLElement, onError: (m: string) => void) {
  googleFail = on ? (code: string) => { googleFail = null; onError(`Ville 3D Google refusée par Google (${code}) : clé, facturation ou API non activée.`); } : null;
  if (!on) {
    if (overlay) { map.removeControl(overlay as never); overlay = null; }
    creditsEl.hidden = true; credits.clear();
    return;
  }
  const [{ MapboxOverlay }, { Tile3DLayer }] = await Promise.all([import('@deck.gl/mapbox'), import('@deck.gl/geo-layers')]);
  // deck.gl 9.4 reads map.transform (height, elevation), which MapLibre 6 no longer exposes: give it a stand-in.
  const m = map as unknown as { transform?: unknown };
  if (!m.transform) Object.defineProperty(map, 'transform', { configurable: true, get: () => ({ height: map.getCanvas().clientHeight, elevation: 0 }) });
  const show = () => { creditsEl.textContent = ['Google', ...[...credits.keys()].sort((a, b) => (credits.get(b) ?? 0) - (credits.get(a) ?? 0))].join(' · '); creditsEl.hidden = false; };
  const layer = new Tile3DLayer({
    id: 'google-3d',
    data: 'https://tile.googleapis.com/v1/3dtiles/root.json',
    loadOptions: { fetch: { headers: { 'X-GOOG-API-KEY': key } } },
    operation: 'terrain+draw',
    onTileLoad: (tile: { content?: { gltf?: { asset?: { copyright?: string } } } }) => {
      for (const c of (tile.content?.gltf?.asset?.copyright ?? '').split(';').map(s => s.trim()).filter(Boolean)) credits.set(c, (credits.get(c) ?? 0) + 1);
      show();
    },
    onTileError: () => onError('Ville 3D Google : tuiles refusées (clé, facturation ou zone non couverte).'),
  } as never);
  overlay = new MapboxOverlay({ interleaved: true, layers: [layer],
    onError: (e: Error) => { onError(`Ville 3D Google : ${e.message.includes('40') ? 'clé refusée ou facturation fermée' : e.message}`); return true; } } as never) as unknown as Overlay;
  map.addControl(overlay as never);
  show();
}
