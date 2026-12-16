/**
 * Kinshasa Flow 3D — the app: map with street traffic colours, destination search,
 * game-like 3D driving view, alerts ahead, and GPS sharing with consent.
 */
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 runs its tile worker from a separate file; bundle it so the built site serves it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { carLayer } from './car-layer.ts';
import { streetLife } from './street-life.ts';
import { kindLabel, landmarks3d } from './landmarks3d.ts';
import { reportsUi } from './reports-ui.ts';
import { forecastLevel } from '../shared/forecast.ts';
import { rainNow, rainOverlay, type RainState } from './rain.ts';
import { CAR_SCALE, demoColouredClasses, demoLevelExpression, trafficSim } from './traffic-sim.ts';
import { applySkyAndLight, DAY_STYLE, NIGHT_STYLE, realBuildings, setGoogle3D, setSatellite, sunPosition, type BuildingsHandle } from './realism.ts';
import { followOnly, getConsent, setConsent, startSharing, type Vehicle } from './gps.ts';
import { LEVELS, type Level, type ServedRoute } from '../shared/traffic.ts';
import { applyStatic, fr, setLang, t, type Lang } from './i18n.ts';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const API = env.VITE_API ?? '/api';
const STYLE = env.VITE_MAP_STYLE ?? DAY_STYLE;
const NIGHT = env.VITE_MAP_STYLE_NIGHT ?? NIGHT_STYLE;
const DEMO_FACTOR = 5;
const LEVEL_KMH: Record<Level, number> = { fluide: 40, modere: 22, bouchon: 9, bloque: 3 };
// Demo speeds by mode: motos slip through slow traffic; walking ignores it.
const MODE_KMH: Record<Mode, Record<Level, number>> = {
  car: LEVEL_KMH, moto: { fluide: 42, modere: 28, bouchon: 18, bloque: 10 }, foot: { fluide: 5, modere: 5, bouchon: 5, bloque: 5 },
};
type Mode = 'car' | 'moto' | 'foot';
let mode: Mode = (localStorage.getItem('kf-mode') as Mode | null) ?? 'car';

maplibregl.setWorkerUrl(workerUrl);

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
type LngLat = [number, number];
interface Place { id: string; name: string; lat: number; lng: number }

// ───────── Map ─────────
const map: MLMap = new maplibregl.Map({
  container: 'map', style: STYLE, center: [15.31, -4.33], zoom: 12, maxPitch: 89, maxZoom: 24,
  maxBounds: [[14.9, -4.85], [16.0, -3.9]], attributionControl: { compact: true, customAttribution: ['Itinéraires © OSRM', 'Hauteurs des bâtiments © Google Open Buildings (CC BY 4.0)'] },
});
const car = carLayer(CAR_SCALE);
if (location.search.includes('debug')) (window as unknown as { kfMap: MLMap }).kfMap = map;
// Keep the credits folded so they don't cover the speed panel.
map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));

function showError(text: string) {
  const e = $('#err'); e.textContent = text; e.style.display = 'block';
  setTimeout(() => (e.style.display = 'none'), 7000);
}

let routeData: GeoJSON.Feature | GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
let altData: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
let landmarkData: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
fetch(`${API}/landmarks`).then(r => r.json()).then(({ places }: { places: Place[] }) => {
  landmarkData = { type: 'FeatureCollection', features: places.map(p => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) };
  (map.getSource('landmarks') as GeoJSONSource | undefined)?.setData(landmarkData);
}).catch(() => {});
let buildings: BuildingsHandle | null = null;
let night = false;
const KIN: [number, number] = [15.31, -4.33];

/** Our layers go on top of whichever map style is showing (day or night); runs again after each style change. */
function addOwnLayers() {
  if (map.getSource('traffic')) return;      // already on this style
  map.addSource('traffic', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const color: maplibregl.ExpressionSpecification = ['match', ['get', 'level'],
    'fluide', LEVELS.fluide.color, 'modere', LEVELS.modere.color, 'bouchon', LEVELS.bouchon.color, LEVELS.bloque.color];
  const width: maplibregl.ExpressionSpecification = ['interpolate', ['exponential', 2], ['zoom'], 11, 2.5, 15, 7, 18, 30, 20, 100];
  // Google's main roads under members' trips, as on the phone map: dashed, so members' solid lines read on top.
  map.addLayer({ id: 'traffic-google', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'google'],
    layout: { 'line-cap': 'butt' }, paint: { 'line-color': color, 'line-width': width, 'line-opacity': 0.9, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'traffic-live', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'live'],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': width } });
  map.addLayer({ id: 'traffic-usual', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'usual'],
    layout: { 'line-cap': 'butt' }, paint: { 'line-color': color, 'line-width': width, 'line-opacity': 0.7, 'line-dasharray': [1.2, 1] } });
  map.addSource('route', { type: 'geojson', data: routeData });
  map.addSource('alts', { type: 'geojson', data: altData });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#94a3b8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 18, 12], 'line-opacity': 0.8, 'line-dasharray': [1.5, 1] } }, 'traffic-live');
  map.addLayer({ id: 'alts-label', type: 'symbol', source: 'alts',
    layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true },
    paint: { 'text-color': '#0b1622', 'text-halo-color': '#facc15', 'text-halo-width': 3 } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#38bdf8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 18, 10], 'line-opacity': 0.55 } }, 'traffic-live');
  // Kinshasa's well-known junctions and places, so the city is recognisable at a glance.
  map.addSource('kf-lm', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'kf-lm', type: 'symbol', source: 'kf-lm', minzoom: 12,
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-offset': [0, -2.5], 'text-anchor': 'bottom', 'text-allow-overlap': true },
    paint: { 'text-color': '#111827', 'text-halo-color': '#facc15', 'text-halo-width': 3 } });
  map.addSource('landmarks', { type: 'geojson', data: landmarkData });
  map.addLayer({ id: 'landmarks', type: 'symbol', source: 'landmarks', minzoom: 11,
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 12, 16, 16],
      'text-offset': [0, -1.2], 'text-anchor': 'bottom', 'icon-allow-overlap': true },
    paint: { 'text-color': '#111827', 'text-halo-color': '#facc15', 'text-halo-width': 2.5 } });
  map.addLayer({ id: 'landmarks-dot', type: 'circle', source: 'landmarks', minzoom: 11,
    paint: { 'circle-radius': 6, 'circle-color': '#facc15', 'circle-stroke-color': '#111827', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } });
  if (!map.getLayer(car.id)) map.addLayer(car);
  addStreetLayers();
  applyLook();
  buildings?.setNight(night);
  void buildings?.refresh(true);
  if (sat) setSatellite(map, cfg.maptilerKey!, true);
  if (lite) applyLite();
  reports.addLayers();
  applyForecast();
  applyEyeLevelPaint();
  refreshTraffic();
}
map.on('style.load', addOwnLayers);

/**
 * Every main street coloured by its traffic level, wide enough to read in the tilted 3D view.
 * With DEMO_TRAFFIC the levels are pale samples (badge "Trafic : mesuré + démo"); measured traffic draws on top, bright.
 */
function addStreetLayers() {
  if (!demoTraffic) { addLaneLines(map.getLayer('route') ? 'route' : undefined); return; }
  if (map.getLayer('kf-streets') || !map.getSource('openmaptiles')) return;
  const colours = { fluide: LEVELS.fluide.color, modere: LEVELS.modere.color, bouchon: LEVELS.bouchon.color, bloque: LEVELS.bloque.color };
  const filter: maplibregl.FilterSpecification = ['all', ['match', ['get', 'class'], demoColouredClasses, true, false], ['!=', ['get', 'brunnel'], 'tunnel']];
  const w = (k: number): maplibregl.ExpressionSpecification => ['interpolate', ['exponential', 2], ['zoom'], 11, 1.2 * k, 14, 3.5 * k, 17, 16 * k, 20, 110 * k];
  const before = map.getLayer('route') ? 'route' : undefined;
  map.addLayer({ id: 'kf-streets-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter,
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b1622', 'line-opacity': 0.2, 'line-width': w(1.25) } }, before);
  map.addLayer({ id: 'kf-streets', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter,
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': demoLevelExpression(colours), 'line-opacity': 0.55, 'line-width': w(1) } }, before);
  addLaneLines(before);
}
/** Up close, white edge lines and a dashed centre line, so the road reads as a road from the driver's seat. */
function addLaneLines(before?: string) {
  if (map.getLayer('kf-lanes') || !map.getSource('openmaptiles')) return;
  const filter: maplibregl.FilterSpecification = ['all', ['match', ['get', 'class'], [...demoColouredClasses, 'minor', 'service'], true, false], ['!=', ['get', 'brunnel'], 'tunnel']];
  // A line 0.15 m wide at every zoom: 2^(z-20) * 1 px at zoom 20 ≈ 0.15 m over Kinshasa.
  const m = (metres: number): maplibregl.ExpressionSpecification => ['interpolate', ['exponential', 2], ['zoom'], 16, metres * 0.42, 24, metres * 107];
  const half = (k: number): maplibregl.ExpressionSpecification => ['interpolate', ['exponential', 2], ['zoom'], 16, 3.4 * k, 20, 55 * k, 24, 880 * k];
  map.addLayer({ id: 'kf-lanes', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter, minzoom: 17,
    paint: { 'line-color': '#f1f5f9', 'line-opacity': 0.85, 'line-width': m(0.15), 'line-dasharray': [20, 26] } }, before);
  for (const side of [1, -1]) map.addLayer({ id: `kf-edge${side}`, type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter, minzoom: 17,
    paint: { 'line-color': '#e5e7eb', 'line-opacity': 0.7, 'line-width': m(0.12), 'line-offset': half(side) } }, before);
}

/** Sky, sun light on buildings and the cars' lights follow the real sun over Kinshasa. */
function applyLook() {
  const sun = sunPosition(new Date(), KIN[1], KIN[0]);
  applySkyAndLight(map, sun, night, rainLayer.on, eyeLevel);
  car.setDaylight(sun.azimuth, sun.elevation, night);
}
/** Night when the sun is below the horizon over Kinshasa now; set by the app, not by the person. */
function wantNight() { return sunPosition(new Date(), KIN[1], KIN[0]).elevation < -2; }
function updateNight() {
  const n = wantNight();
  $('#night').textContent = n ? `🌙 ${t('night')}` : `☀️ ${t('day')}`;
  if (n === night) { if (map.isStyleLoaded()) applyLook(); return; }
  night = n;
  map.setStyle(night ? NIGHT : STYLE, { diff: false });       // our layers come back through addOwnLayers
}
setInterval(updateNight, 60_000);
queueMicrotask(updateNight);

// ───────── Moving cars, real buildings, optional satellite and Google 3D ─────────
interface Cfg { maptilerKey: string | null; googleKey: string | null; heights: boolean }
let cfg: Cfg = { maptilerKey: null, googleKey: null, heights: false };
let sat = false, google = false, carsOn = false;
let heroPose: { lng: number; lat: number; heading: number; color: number } | null = null;
const sim = trafficSim(map, cars => car.setTraffic(cars), { demo: () => demoTraffic, hero: () => heroPose });
let lifeOn = true;
// Important places from the map's own data: gold building, marker, name, and a note as you pass.
const lms = landmarks3d(map, m => car.setMarkers(m), l => {
  $('#passingText').textContent = t('passing', { name: l.name, kind: kindLabel(l.kind) });
  $('#passing').hidden = false; clearTimeout(passingTimer); passingTimer = window.setTimeout(() => ($('#passing').hidden = true), 6000);
  say(`Vous passez près de ${l.name}.`);
});
let passingTimer = 0;
let eyeLevel = false;
/** From inside the vehicle the colours tint the road (the asphalt shows through) instead of covering it, and the route is a faint guide. */
function applyEyeLevelPaint() {
  const set = (id: string, prop: 'line-opacity', v: number) => { if (map.getLayer(id)) map.setPaintProperty(id, prop, v); };
  set('kf-streets', 'line-opacity', eyeLevel ? 0.3 : 0.55);
  set('kf-streets-casing', 'line-opacity', eyeLevel ? 0 : 0.2);
  set('traffic-live', 'line-opacity', eyeLevel ? 0.45 : 1);
  set('traffic-usual', 'line-opacity', eyeLevel ? 0.35 : 0.7);
  set('traffic-google', 'line-opacity', eyeLevel ? 0.4 : 0.9);
  set('route', 'line-opacity', eyeLevel ? 0.15 : 0.55);
  set('alts', 'line-opacity', eyeLevel ? 0.25 : 0.8);
}
function toast(msg: string) {
  $('#passingText').textContent = msg;
  $('#passing').hidden = false; clearTimeout(passingTimer); passingTimer = window.setTimeout(() => ($('#passing').hidden = true), 5000);
}
// ───────── Reports from people on the street, and one street's traffic ─────────
const reports = reportsUi(map, API, {
  where: () => heroPose && nav ? { pos: [heroPose.lng, heroPose.lat], me: true, movingKmh: nav.demo ? 0 : nav.speedKmh }
    : { pos: map.getCenter().toArray() as [number, number], me: false, movingKmh: 0 },
  toast, say: m => say(m),
});
// ───────── Forecast: the map's colours in 10 minutes or an hour (an estimate from usual rush hours) ─────────
let fcAhead = 0;
function applyForecast() {
  const lv = ['fluide', 'modere', 'bouchon', 'bloque'] as const;
  const to = Object.fromEntries(lv.map(l => [l, LEVELS[forecastLevel(l, new Date(), fcAhead)].color])) as Record<(typeof lv)[number], string>;
  if (map.getLayer('kf-streets')) map.setPaintProperty('kf-streets', 'line-color', demoLevelExpression(to));
  const expr: maplibregl.ExpressionSpecification = ['match', ['get', 'level'], 'fluide', to.fluide, 'modere', to.modere, 'bouchon', to.bouchon, to.bloque];
  for (const id of ['traffic-google', 'traffic-live', 'traffic-usual']) if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', expr);
  $('#fcNote').hidden = fcAhead === 0;
  for (const b of document.querySelectorAll<HTMLElement>('[data-fc]')) b.setAttribute('aria-pressed', String(Number(b.dataset.fc) === fcAhead));
}
for (const b of document.querySelectorAll<HTMLElement>('[data-fc]')) b.onclick = () => { fcAhead = Number(b.dataset.fc); applyForecast(); };
setInterval(() => { if (fcAhead) applyForecast(); }, 5 * 60_000);
const life = streetLife(map, things => car.setLife(things),
  () => landmarkData.features.map(f => (f.geometry as GeoJSON.Point).coordinates as [number, number]));

// ───────── Rain: follows the live weather in Kinshasa only (checked every 5 minutes and when the app comes back) ─────────
const rainLayer = rainOverlay($('#stage'));
let rainReal: RainState | null = null;
function applyRain() {
  rainLayer.set(rainReal);
  const r = $('#rain'); r.hidden = !rainReal?.raining; r.textContent = `🌧️ ${t('rain')}`;
  if (map.isStyleLoaded()) applyLook();
}
async function checkWeather() { try { rainReal = await rainNow(API); } catch { /* keep the last answer */ } applyRain(); }
void checkWeather(); setInterval(checkWeather, 5 * 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { void checkWeather(); updateNight(); } });
function showView() { $('#view').textContent = view === 'street' ? t('view.street') : t('view.high'); $('#view').setAttribute('aria-pressed', String(view === 'street')); }
$('#view').onclick = () => { view = view === 'street' ? 'high' : 'street'; localStorage.setItem('kf-view', view); showView(); applyFov(); };
/** A wider view from inside, like a windscreen; the usual narrow one from above. */
function applyFov() { map.setVerticalFieldOfView(nav && view === 'street' && !lite ? 62 : 36.87); }
queueMicrotask(showView);
$('#life').onclick = () => { lifeOn = !lifeOn; $('#life').setAttribute('aria-pressed', String(lifeOn)); life.setEnabled(lifeOn && !lite); };

fetch(`${API}/config`).then(r => r.json()).then((c: Cfg) => {
  cfg = c;
  buildings = realBuildings(map, API, c.heights, p => lms.contains(p));
  void buildings.refresh(true);
  ($('#sat') as HTMLButtonElement).hidden = !c.maptilerKey;
  ($('#g3d') as HTMLButtonElement).hidden = !c.googleKey;
}).catch(() => { buildings = realBuildings(map, API, false); });
map.on('idle', () => void buildings?.refresh());

$('#cars').onclick = () => {
  carsOn = !carsOn; $('#cars').setAttribute('aria-pressed', String(carsOn)); sim.setEnabled(carsOn && !lite);
};
$('#sat').onclick = () => {
  if (!cfg.maptilerKey) return;
  sat = !sat; $('#sat').setAttribute('aria-pressed', String(sat));
  setSatellite(map, cfg.maptilerKey, sat, m => { sat = false; $('#sat').setAttribute('aria-pressed', 'false'); showError(m); });
};
$('#g3d').onclick = async () => {
  if (!cfg.googleKey) return;
  google = !google; $('#g3d').setAttribute('aria-pressed', String(google));
  buildings?.setVisible(!google);
  const fail = (m: string) => {
    showError(m); google = false; $('#g3d').setAttribute('aria-pressed', 'false'); buildings?.setVisible(true);
    void setGoogle3D(map, cfg.googleKey!, false, $('#gcredits'), () => {});
  };
  try { await setGoogle3D(map, cfg.googleKey, google, $('#gcredits'), fail); }
  catch (e) { showError(`Google 3D : ${(e as Error).message}`); google = false; $('#g3d').setAttribute('aria-pressed', 'false'); buildings?.setVisible(true); }
};

let demoTraffic = false;
fetch(`${API}/health`).then(r => r.json()).then(h => {
  demoTraffic = !!h.demoTraffic;
  if (map.getSource('traffic')) { addStreetLayers(); applyForecast(); }   // our layers are already on the map
  if (h.demoTraffic) { $('#dataNote').dataset.i18n = 'demo.badge'; $('#dataNote').title = t('demo.badge.title'); applyStatic(); }
}).catch(() => {});

// ───────── Street traffic ─────────
let trafficTimer = 0;
async function refreshTraffic() {
  const b = map.getBounds();
  const w = Math.max(b.getWest(), 15.0), e = Math.min(b.getEast(), 15.9), s = Math.max(b.getSouth(), -4.75), n = Math.min(b.getNorth(), -4.0);
  if (e <= w || n <= s || e - w > 1 || n - s > 1) return;
  try {
    const res = await fetch(`${API}/traffic?bbox=${[w, s, e, n].map(v => v.toFixed(4)).join(',')}`);
    if (res.ok) (map.getSource('traffic') as GeoJSONSource | undefined)?.setData(await res.json());
  } catch { /* offline: keep the last colours */ }
}
map.on('moveend', () => { clearTimeout(trafficTimer); trafficTimer = window.setTimeout(refreshTraffic, 600); });
setInterval(refreshTraffic, 45_000);

// ───────── Destination search ─────────
let dest: Place | null = null;
const results = $('#results');
async function search(q: string) {
  try {
    const res = await fetch(`${API}/places?q=${encodeURIComponent(q)}`);
    const { places } = await res.json() as { places: Place[] };
    results.replaceChildren(...places.map(p => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.className = 'item'; b.textContent = p.name;
      b.onclick = () => { dest = p; ($('#dest') as HTMLInputElement).value = p.name; results.replaceChildren(); ($('#go') as HTMLButtonElement).disabled = false; ($('#demo') as HTMLButtonElement).disabled = false; };
      li.append(b); return li;
    }));
  } catch { showError(t('err.search')); }
}
$('#dest').addEventListener('input', e => search((e.target as HTMLInputElement).value));
$('#dest').addEventListener('focus', e => search((e.target as HTMLInputElement).value));

// ───────── Routes ─────────
async function fetchRoutes(from: LngLat, to: LngLat): Promise<ServedRoute[]> {
  const res = await fetch(`${API}/route?from=${from[1]},${from[0]}&to=${to[1]},${to[0]}&mode=${mode}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return (await res.json()).routes as ServedRoute[];
}

interface Nav {
  route: ServedRoute; cum: number[]; stepStart: number[];
  s: number; lastIdx: number; speedKmh: number; heading: number; pos: LngLat;
  demo: boolean; stopGps: (() => void) | null; announced: Set<number>; lastAlertAt: number; offRoute: number;
}
let nav: Nav | null = null;
let incCheckAt = 0;
const warned = new Set<string>();
/** Reports on the route within the next 2 km: one note and one spoken line each. */
function warnIncidentsAhead(n: Nav) {
  const c = n.route.coords, kx = 111_320 * Math.cos((c[0][1] * Math.PI) / 180), ky = 110_540;
  for (const i of reports.near()) {
    if (warned.has(i.id)) continue;
    for (let k = Math.max(1, n.lastIdx); k < c.length && n.cum[k] - n.s < 2000; k++) {
      const ax = (c[k - 1][0] - i.lng) * kx, ay = (c[k - 1][1] - i.lat) * ky, bx = (c[k][0] - i.lng) * kx, by = (c[k][1] - i.lat) * ky;
      const dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
      if (Math.hypot(ax + u * dx, ay + u * dy) < 30) {
        warned.add(i.id);
        const d = Math.max(0, n.cum[k] - n.s), dist = d < 1000 ? `${Math.round(d / 50) * 50} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`;
        toast(t('inc.ahead', { kind: reports.label(i.kind), d: dist }));
        say(fr('inc.ahead', { kind: fr(`inc.${i.kind}` as never), d: dist }));
        break;
      }
    }
  }
}

const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
function metres(a: LngLat, b: LngLat) {
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a: LngLat, b: LngLat) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
function prepare(route: ServedRoute) {
  const cum = [0];
  for (let i = 1; i < route.coords.length; i++) cum.push(cum[i - 1] + metres(route.coords[i - 1], route.coords[i]));
  const stepStart: number[] = []; let acc = 0;
  for (const st of route.steps) { stepStart.push(acc); acc += st.distance; }
  const k = acc ? cum[cum.length - 1] / acc : 1;
  return { cum, stepStart: stepStart.map(x => x * k) };
}
function pointAt(n: Nav, s: number): { pos: LngLat; heading: number } {
  const { coords } = n.route, cum = n.cum;
  let i = Math.max(1, n.lastIdx);
  while (i < cum.length - 1 && cum[i] < s) i++;
  while (i > 1 && cum[i - 1] > s) i--;
  n.lastIdx = i;
  const a = coords[i - 1], b = coords[i], t = Math.min(1, Math.max(0, (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
  return { pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: bearing(a, b) };
}
/** Project a GPS fix onto the route near the last known place. */
function project(n: Nav, p: LngLat) {
  const { coords, } = n.route; let best = { d: Infinity, s: n.s };
  const lo = Math.max(1, n.lastIdx - 5), hi = Math.min(coords.length - 1, n.lastIdx + 60);
  for (let i = lo; i <= hi; i++) {
    const a = coords[i - 1], b = coords[i], k = Math.cos(rad(a[1]));
    const ax = a[0] * k, bx = b[0] * k, px = p[0] * k, dx = bx - ax, dy = b[1] - a[1];
    const L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    const q: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d = metres(p, q);
    if (d < best.d) best = { d, s: n.cum[i - 1] + t * (n.cum[i] - n.cum[i - 1]) };
  }
  return best;
}
const spanAt = (n: Nav, s: number) => n.route.spans.find(sp => s >= sp.fromM && s < sp.toM);

/** Main street of a route (the step with the longest distance), to name it in the choice. */
function viaName(r: ServedRoute) {
  const st = [...r.steps].filter(x => x.name).sort((a, b) => b.distance - a.distance)[0];
  return st ? t('via', { name: st.name }) : t('route');
}
function drawAlternatives(routes: ServedRoute[], chosen: ServedRoute | null) {
  const best = Math.min(...routes.map(r => r.trafficDurationS));
  altData = { type: 'FeatureCollection', features: routes.filter(r => r !== chosen).map(r => ({
    type: 'Feature', properties: { label: `${Math.round(r.trafficDurationS / 60)} min${r.trafficDurationS - best >= 60 ? ` (+${Math.round((r.trafficDurationS - best) / 60)})` : ''}` },
    geometry: { type: 'LineString', coordinates: r.coords } })) };
  (map.getSource('alts') as GeoJSONSource | undefined)?.setData(altData);
}

/** Routes side by side, fastest first, with their time in traffic and the jams on each; resolves with the pick. */
function chooseRoute(routes: ServedRoute[]): Promise<ServedRoute | null> {
  const box = routes.flatMap(r => r.coords);
  map.fitBounds([[Math.min(...box.map(c => c[0])), Math.min(...box.map(c => c[1]))], [Math.max(...box.map(c => c[0])), Math.max(...box.map(c => c[1]))]],
    { padding: { top: 60, bottom: 260, left: 30, right: 70 }, pitch: 0, bearing: 0, duration: 600 });
  const best = routes[0].trafficDurationS;
  return new Promise(resolve => {
    const done = (r: ServedRoute | null) => { $('#choices').hidden = true; $('#start').hidden = !r ? false : true; resolve(r); };
    const preview = (r: ServedRoute) => { drawRoute(r); drawAlternatives(routes, r); };
    $('#choiceList').replaceChildren(...routes.map((r, i) => {
      const li = document.createElement('li'), b = document.createElement('button');
      const jams = r.spans.filter(sp => sp.level === 'bouchon' || sp.level === 'bloque').length;
      const extra = Math.round((r.trafficDurationS - best) / 60);
      b.className = 'item';
      b.innerHTML = `<span><strong>${Math.round(r.trafficDurationS / 60)} min · ${(r.distanceM / 1000).toFixed(1).replace('.', ',')} km</strong>`
        + `<span class="meta">${viaName(r)}${mode === 'foot' ? '' : jams ? ` · ${t('jams', { n: jams })}` : ` · ${t('no.jam')}`}</span></span>`
        + `<span class="pill" style="background:${i === 0 ? 'var(--g)' : 'var(--o)'}">${i === 0 ? t('fastest') : extra < 1 ? t('same.time') : `+${extra} min`}</span>`;
      b.onmouseenter = b.onfocus = () => preview(r);
      b.onclick = () => done(r);
      li.append(b); return li;
    }));
    ($('#choiceCancel') as HTMLButtonElement).onclick = () => { drawAlternatives([], null); done(null); };
    $('#start').hidden = true; $('#choices').hidden = false;
    preview(routes[0]);
  });
}

function drawRoute(route: ServedRoute) {
  routeData = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.coords } };
  (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeData);
}

// ───────── Instructions ─────────
const DIRS = ['left', 'right', 'slight left', 'slight right', 'sharp left', 'sharp right', 'uturn'] as const;
/** Turn instruction in the screen language (tr = t) or in French for the voice (tr = fr). */
function instruction(st: ServedRoute['steps'][number], tr: typeof t = t) {
  const on = st.name ? tr('on', { name: st.name }) : '';
  const dir = st.modifier && (DIRS as readonly string[]).includes(st.modifier) ? tr(st.modifier as typeof DIRS[number]) : '';
  switch (st.type) {
    case 'arrive': return tr('arrive');
    case 'depart': return tr('depart', { on });
    case 'roundabout': case 'rotary': return tr('roundabout', { on });
    case 'new name': case 'continue': return tr('continue', { on });
    default: return st.modifier === 'straight' || !dir ? tr('straight', { on }) : tr('turn', { dir, on });
  }
}
const ARROW: Record<string, string> = {
  left: 'M18 20v-7a4 4 0 0 0-4-4H5M10 4 5 9l5 5', right: 'M6 20v-7a4 4 0 0 1 4-4h9M14 4l5 5-5 5',
  straight: 'M12 20V4M6 10l6-6 6 6', arrive: 'M5 21V4h11l-2 4 2 4H5',
};
const arrowSvg = (k: string) => `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="${ARROW[k] ?? ARROW.straight}"/></svg>`;
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.max(10, Math.round(m / 50) * 50)} m`);
const fmtClock = (d: Date) => `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;

// ───────── Voice ─────────
let voiceOn = false;
function say(text: string) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* no voice */ }
}
$('#voice').onclick = () => { voiceOn = !voiceOn; $('#voice').setAttribute('aria-pressed', String(voiceOn)); if (voiceOn) say('Annonces vocales activées.'); };

// ───────── Lite mode ─────────
let lite = false;
function applyLite() {
  if (!map.isStyleLoaded()) return;
  for (const l of map.getStyle().layers) if (l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', lite ? 'none' : 'visible');
}
$('#lite').onclick = () => {
  lite = !lite; $('#lite').setAttribute('aria-pressed', String(lite));
  applyLite(); sim.setEnabled(carsOn && !lite); life.setEnabled(lifeOn && !lite);
};
if (!document.createElement('canvas').getContext('webgl2') || ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) <= 1) $('#lite').click();

// ───────── Alerts ahead (next 3 km) ─────────
let altRoute: ServedRoute | null = null;
async function checkAhead(n: Nav) {
  if (mode === 'foot') return;
  const jam = n.route.spans.find(sp => (sp.level === 'bouchon' || sp.level === 'bloque') && sp.fromM > n.s && sp.fromM - n.s < 3000);
  if (!jam || n.announced.has(jam.fromM) || Date.now() - n.lastAlertAt < 60_000) return;
  n.announced.add(jam.fromM); n.lastAlertAt = Date.now();
  const k = n.stepStart.findLastIndex(x => x <= jam.fromM), road = n.route.steps[k]?.name || 'votre route';
  const extraMin = Math.round(((jam.toM - jam.fromM) / 1000) * 60 * (1 / LEVEL_KMH[jam.level] - 1 / LEVEL_KMH.modere));
  $('#alertTitle').textContent = t('jam.title', { level: t(jam.level), d: fmtDist(jam.fromM - n.s) });
  $('#alertText').textContent = `${road}${jam.source === 'usual' ? t('usual') : ''}${extraMin > 0 ? t('extra', { min: extraMin }) : ''}.`;
  ($('#takeAlt') as HTMLButtonElement).hidden = true; altRoute = null;
  $('#alert').classList.add('show');
  say(`${LEVELS[jam.level].label} dans ${fmtDist(jam.fromM - n.s)} sur ${road}.`);
  try {
    const best = (await fetchRoutes(n.pos, [dest!.lng, dest!.lat]))[0];
    const left = n.route.trafficDurationS * (1 - n.s / n.route.distanceM);
    const gain = Math.round((left - best.trafficDurationS) / 60);
    if (gain >= 5) {
      altRoute = best; const b = $('#takeAlt') as HTMLButtonElement;
      b.hidden = false; b.textContent = t('bis', { min: gain });
      say(`Un itinéraire bis vous fait gagner ${gain} minutes.`);
    }
  } catch { /* no alternative right now */ }
}
$('#takeAlt').onclick = () => { if (nav && altRoute) { const old = nav.route; useRoute(altRoute); drawAlternatives([altRoute, old], altRoute); } $('#alert').classList.remove('show'); };
$('#dismiss').onclick = () => $('#alert').classList.remove('show');

function useRoute(route: ServedRoute) {
  if (!nav) return;
  const p = prepare(route);
  Object.assign(nav, { route, cum: p.cum, stepStart: p.stepStart, s: 0, lastIdx: 1, announced: new Set<number>() });
  drawRoute(route);
}

// ───────── Start / stop ─────────
/** A trip handed over by the phone app's "Conduire en 3D": the route chosen there, its alternatives and where it starts. */
interface Handoff { v: 1; at: number; dest: { name: string; lat: number; lng: number }; mode: Mode; from: LngLat; fromGps: boolean; route: ServedRoute; routes: ServedRoute[] }
function takeHandoff(): Handoff | null {
  let h: Handoff | null = null;
  try { h = JSON.parse(sessionStorage.getItem('kf-trip') ?? 'null'); } catch { /* none */ }
  sessionStorage.removeItem('kf-trip');                    // used once: a reload opens the 3D page as usual
  const ok = (r: ServedRoute | undefined) => !!r && Array.isArray(r.coords) && r.coords.length >= 2 && Array.isArray(r.steps) && Array.isArray(r.spans);
  if (!h || h.v !== 1 || Date.now() - h.at > 30 * 60_000 || !ok(h.route) || !Number.isFinite(h.dest?.lat) || !Number.isFinite(h.dest?.lng)) return null;
  if (!['car', 'moto', 'foot'].includes(h.mode)) h.mode = 'car';
  h.routes = (h.routes ?? []).filter(ok);
  return h;
}

async function begin(demo: boolean, handoff?: Handoff) {
  if (!dest) return;
  let from: LngLat;
  if (handoff && !demo) {
    // Real navigation on the route chosen on the phone map: it needs the phone's position, and says so if it has none.
    if (!getConsent() && mode !== 'foot') { await askConsent(); }
    tripNote(t('trip.gpswait'), false);
    try {
      const p = await new Promise<GeolocationPosition>((ok, ko) => navigator.geolocation.getCurrentPosition(ok, ko, { enableHighAccuracy: true, timeout: 15000 }));
      from = [p.coords.longitude, p.coords.latitude];
    } catch { tripNote(t('trip.nogps'), true); return; }
    tripNote('', false);
  } else if (handoff) {
    from = handoff.route.coords[0];
  } else if (demo) {
    from = dest.id === 'mandela-30juin' ? [15.358, -4.357] : [15.298, -4.312];
  } else {
    if (!getConsent() && mode !== 'foot') { await askConsent(); }
    try {
      const p = await new Promise<GeolocationPosition>((ok, ko) => navigator.geolocation.getCurrentPosition(ok, ko, { enableHighAccuracy: true, timeout: 15000 }));
      from = [p.coords.longitude, p.coords.latitude];
    } catch { showError(t('err.gps')); return; }
  }
  let routes: ServedRoute[];
  let route: ServedRoute;
  if (handoff) {
    // The route the person chose on the phone map, exactly: no new search, no second choice.
    route = handoff.route; routes = handoff.routes.length ? handoff.routes : [route];
    if (!routes.includes(route)) routes = [route, ...routes.filter(r => JSON.stringify(r.coords) !== JSON.stringify(route.coords))];
  } else {
    try { routes = await fetchRoutes(from, [dest.lng, dest.lat]); }
    catch (e) { showError(t('err.route', { msg: (e as Error).message })); return; }
    route = routes[0];
    if (routes.length > 1) {
      const pick = await chooseRoute(routes);
      if (!pick) return;
      route = pick;
    }
  }
  drawAlternatives(routes.length > 1 ? routes : [], route);
  camHeading = bearing(route.coords[0], route.coords[1] ?? route.coords[0]);
  const p = prepare(route);
  nav = { route, cum: p.cum, stepStart: p.stepStart, s: 0, lastIdx: 1, speedKmh: 0, heading: bearing(route.coords[0], route.coords[1] ?? route.coords[0]), pos: from, demo, stopGps: null, announced: new Set(), lastAlertAt: 0, offRoute: 0 };
  drawRoute(route);
  if (!demo) {
    const c = getConsent();
    const onFix = (f: { lat: number; lng: number }, spd: number | null) => onGps([f.lng, f.lat], spd);
    // Walking speeds would read as jams, so only car and moto trips are shared, as the vehicle chosen on screen.
    nav.stopGps = c?.share && mode !== 'foot' ? startSharing(API, mode as Vehicle, onFix) : followOnly(onFix);
  }
  $('#start').hidden = true; $('#tripCard').hidden = true; $('#hud').hidden = false; $('#turn').hidden = false;
  document.body.classList.add('nav');
  applyFov();
  $('#etaSub').textContent = t('to', { name: dest.name }) + (demo ? t('demo.tag') : '') + (mode === 'foot' ? ` · ${t('mode.foot')}` : mode === 'moto' ? ` · ${t('mode.moto')}` : '');
  say(`C'est parti vers ${dest.name}.`);
}
function end(arrived = false) {
  nav?.stopGps?.(); nav = null; document.body.classList.remove('nav');
  if (eyeLevel) { eyeLevel = false; applyLook(); applyEyeLevelPaint(); }
  applyFov(); car.setHeroVisible(true); $('#cockpit').className = 'cockpit';
  $('#start').hidden = false; $('#hud').hidden = true; $('#turn').hidden = true; $('#alert').classList.remove('show');
  routeData = { type: 'FeatureCollection', features: [] };
  (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeData);
  drawAlternatives([], null);
  map.easeTo({ pitch: 0, bearing: 0, zoom: 12.5, duration: 800 });
  if (arrived) say('Vous êtes arrivé.');
}
$('#go').onclick = () => void begin(false);

// ───────── Mode (car, moto, walking) and language ─────────
// "Conduire en 3D" from the phone map: the chosen route is shown ready, and nothing moves until the person
// picks real navigation (following the phone) or the preview (the trip plays by itself).
let tripHandoff: Handoff | null = null;
function tripNote(text: string, bad: boolean) {
  const n = $('#tripNote'); n.textContent = text; n.style.display = text ? 'block' : 'none';
  n.style.background = bad ? '#7f1d1d' : '#1e3a5f'; n.style.color = bad ? '#fee2e2' : '#dbeafe';
}
function showTrip(h: Handoff) {
  tripHandoff = h;
  dest = { id: 'handoff', name: h.dest.name, lat: h.dest.lat, lng: h.dest.lng };
  ($('#dest') as HTMLInputElement).value = h.dest.name;
  setMode(h.mode);
  const r = h.route, others = h.routes.filter(x => JSON.stringify(x.coords) !== JSON.stringify(r.coords));
  drawRoute(r); drawAlternatives([r, ...others], r);
  const box = r.coords;
  map.fitBounds([[Math.min(...box.map(c => c[0])), Math.min(...box.map(c => c[1]))], [Math.max(...box.map(c => c[0])), Math.max(...box.map(c => c[1]))]],
    { padding: { top: 70, bottom: 300, left: 30, right: 70 }, pitch: 0, bearing: 0, duration: 700 });
  $('#tripTitle').textContent = t('trip.title', { name: h.dest.name });
  $('#tripSum').textContent = `${Math.round(r.trafficDurationS / 60)} min · ${(r.distanceM / 1000).toFixed(1).replace('.', ',')} km`;
  $('#tripSub').textContent = t('trip.sub', { mode: t(`mode.${h.mode}` as never) });
  $('#tripGo').textContent = t('trip.go'); $('#tripPreview').textContent = t('trip.preview'); $('#tripChange').textContent = t('trip.change');
  tripNote('', false);
  $('#start').hidden = true; $('#choices').hidden = true; $('#tripCard').hidden = false;
}
$('#tripGo').onclick = () => { if (tripHandoff) void begin(false, tripHandoff); };
$('#tripPreview').onclick = () => { if (tripHandoff) void begin(true, tripHandoff); };
$('#tripChange').onclick = () => {
  tripHandoff = null; $('#tripCard').hidden = true; $('#start').hidden = false;
  drawAlternatives([], null); routeData = { type: 'FeatureCollection', features: [] }; (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeData);
  (($('#go') as HTMLButtonElement).disabled = false); (($('#demo') as HTMLButtonElement).disabled = false);
};
{
  const h = takeHandoff();
  if (h) { if (map.loaded()) showTrip(h); else map.once('load', () => setTimeout(() => showTrip(h), 300)); }
}
function setMode(m: Mode) {
  mode = m; localStorage.setItem('kf-mode', m); car.setVehicle(m);
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
}
for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.onclick = () => setMode(b.dataset.mode as Mode);
for (const b of document.querySelectorAll<HTMLElement>('[data-lang]')) b.onclick = () => { setLang(b.dataset.lang as Lang); updateNight(); applyRain(); showView(); lms.relabel(); reports.relabel(); };
setMode(mode);
setLang((localStorage.getItem('kf-lang') as Lang | null) ?? 'ln');
$('#demo').onclick = () => void begin(true);
$('#stop').onclick = () => end();

function onGps(p: LngLat, spd: number | null) {
  if (!nav || nav.demo) return;
  const pr = project(nav, p);
  nav.offRoute = pr.d > 60 ? nav.offRoute + 1 : 0;
  if (pr.d <= 60) nav.s = Math.max(nav.s, pr.s);
  if (spd != null) nav.speedKmh = spd;
  nav.pos = p;
  if (nav.offRoute >= 3 && dest) {
    nav.offRoute = 0;
    fetchRoutes(p, [dest.lng, dest.lat]).then(r => { useRoute(r[0]); say('Nouvel itinéraire.'); }).catch(() => {});
  }
}

function askConsent(): Promise<void> {
  const d = $('#consent') as HTMLDialogElement;
  return new Promise(done => {
    const close = (share: boolean) => {
      const vehicle = ((d.querySelector('input[name=veh]:checked') as HTMLInputElement)?.value ?? 'car') as Vehicle;
      setConsent({ share, vehicle, at: new Date().toISOString() }); d.close(); done();
    };
    $('#agree').onclick = () => close(true);
    $('#refuse').onclick = () => close(false);
    d.showModal();
  });
}

// ───────── Frame loop: move the car, follow it with the camera ─────────
let last = performance.now(), lastAhead = 0;
let lastBuildings = 0, camHeading = 0;
let view: 'street' | 'high' = (localStorage.getItem('kf-view') as 'street' | 'high' | null) ?? 'street';
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  sim.tick(now, dt);
  life.tick(now, dt);
  lms.tick(now, heroPose && nav ? [heroPose.lng, heroPose.lat] : null);
  if (nav && now - incCheckAt > 4000) { incCheckAt = now; warnIncidentsAhead(nav); }
  if (nav && now - lastBuildings > 2500) { lastBuildings = now; void buildings?.refresh(); }
  const n = nav;
  if (n) {
    if (n.demo) {
      const sp = spanAt(n, n.s);
      let target = sp ? MODE_KMH[mode][sp.level] : mode === 'foot' ? 5 : 35;
      // In the demo, the car waits behind the sample cars in its lane instead of driving through them.
      if (mode === 'car' && heroPose && carsOn && sim.gapAhead(heroPose) < CAR_SCALE * 4.2 + (eyeLevel ? 7 : 3)) target = 0;
      n.speedKmh += (target - n.speedKmh) * Math.min(1, dt);
      n.s += (n.speedKmh / 3.6) * DEMO_FACTOR * dt;
    }
    const total = n.cum[n.cum.length - 1];
    const at = pointAt(n, Math.min(n.s, total));
    if (n.demo) n.pos = at.pos;
    let dh = at.heading - n.heading; dh = ((dh + 540) % 360) - 180; n.heading = (n.heading + dh * Math.min(1, dt * 3) + 360) % 360;
    const pos = n.demo ? at.pos : n.pos;
    // The driver's car keeps to the right-hand lane, like the other cars.
    const side = rad(n.heading + 90), off = mode === 'foot' ? 5.5 : mode === 'moto' ? 0.2 : 2.25;   // the moto rides between the lanes
    const lanePos: LngLat = [pos[0] + (off * Math.sin(side)) / (R * Math.cos(rad(pos[1]))) * (180 / Math.PI), pos[1] + (off * Math.cos(side)) / R * (180 / Math.PI)];
    car.setPose(lanePos[0], lanePos[1], n.heading);
    heroPose = { lng: lanePos[0], lat: lanePos[1], heading: n.heading, color: 0 };
    // Inside: the camera is the driver's eyes (or the walker's), looking down the street; the vehicle isn't drawn.
    // High view: the earlier tilted view from above, vehicle shown. 2D: flat.
    const inside = view === 'street' && !lite;
    camHeading += ((((n.heading - camHeading) % 360) + 540) % 360 - 180) * Math.min(1, dt * 2.5);   // smooth turns
    if (inside) {
      const eye = mode === 'foot' ? 1.65 : mode === 'moto' ? 1.45 : 1.25;
      const back = mode === 'moto' ? 0.4 : 0.9;                     // eyes sit a little behind the vehicle's centre
      const b = rad(camHeading), at: LngLat = [lanePos[0] - (back * Math.sin(b)) / (R * Math.cos(rad(lanePos[1]))) * (180 / Math.PI), lanePos[1] - (back * Math.cos(b)) / R * (180 / Math.PI)];
      const cam = map.calculateCameraOptionsFromCameraLngLatAltRotation(at, eye, camHeading, 84);
      map.jumpTo({ ...cam, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    } else {
      map.jumpTo({
        center: pos, bearing: n.heading, pitch: lite ? 0 : 58,
        zoom: lite ? 16 : mode === 'foot' ? 19.4 : 18.7 - Math.min(0.8, n.speedKmh / 60),
        padding: { top: Math.round(map.getContainer().clientHeight * 0.35), bottom: 0, left: 0, right: 0 },
      });
    }
    car.setHeroVisible(!inside);
    if (inside !== eyeLevel) { eyeLevel = inside; applyLook(); applyEyeLevelPaint(); }
    $('#cockpit').className = inside ? `cockpit ${mode}` : 'cockpit';
    const k = n.stepStart.findIndex(x => x > n.s + 5), st = n.route.steps[k] ?? n.route.steps.at(-1);
    if (st) {
      const kind = st.type === 'arrive' ? 'arrive' : st.modifier?.includes('left') ? 'left' : st.modifier?.includes('right') ? 'right' : 'straight';
      $('#turnIcon').innerHTML = arrowSvg(kind);
      $('#turnDist').textContent = t('in', { d: fmtDist(Math.max(0, (k >= 0 ? n.stepStart[k] : total) - n.s)) });
      $('#turnText').textContent = instruction(st);
    }
    const leftS = n.route.trafficDurationS * Math.max(0, 1 - n.s / total);
    $('#eta').textContent = t('eta', { min: Math.max(1, Math.round(leftS / 60)), clock: fmtClock(new Date(Date.now() + leftS * 1000)) });
    $('#spd').textContent = String(Math.round(n.speedKmh));
    if (now - lastAhead > 1000) { lastAhead = now; void checkAhead(n); }
    if (n.s >= total - 20) end(true);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
