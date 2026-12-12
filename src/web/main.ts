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
import { trafficSim } from './traffic-sim.ts';
import { applySkyAndLight, DAY_STYLE, NIGHT_STYLE, realBuildings, setGoogle3D, setSatellite, sunPosition, type BuildingsHandle } from './realism.ts';
import { followOnly, getConsent, setConsent, startSharing, type Vehicle } from './gps.ts';
import { LEVELS, type Level, type ServedRoute } from '../shared/traffic.ts';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const API = env.VITE_API ?? '/api';
const STYLE = env.VITE_MAP_STYLE ?? DAY_STYLE;
const NIGHT = env.VITE_MAP_STYLE_NIGHT ?? NIGHT_STYLE;
const DEMO_FACTOR = 5;
const LEVEL_KMH: Record<Level, number> = { fluide: 40, modere: 22, bouchon: 9, bloque: 3 };

maplibregl.setWorkerUrl(workerUrl);

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
type LngLat = [number, number];
interface Place { id: string; name: string; lat: number; lng: number }

// ───────── Map ─────────
const map: MLMap = new maplibregl.Map({
  container: 'map', style: STYLE, center: [15.31, -4.33], zoom: 12, maxPitch: 75,
  maxBounds: [[14.9, -4.85], [16.0, -3.9]], attributionControl: { compact: true, customAttribution: ['Itinéraires © OSRM', 'Hauteurs des bâtiments © Google Open Buildings (CC BY 4.0)'] },
});
const car = carLayer(2.2);

function showError(text: string) {
  const e = $('#err'); e.textContent = text; e.style.display = 'block';
  setTimeout(() => (e.style.display = 'none'), 7000);
}

let routeData: GeoJSON.Feature | GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
let buildings: BuildingsHandle | null = null;
let night = false, nightMode: 'auto' | 'day' | 'night' = 'auto';
const KIN: [number, number] = [15.31, -4.33];

/** Our layers go on top of whichever map style is showing (day or night); runs again after each style change. */
function addOwnLayers() {
  if (map.getSource('traffic')) return;      // already on this style
  map.addSource('traffic', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const color: maplibregl.ExpressionSpecification = ['match', ['get', 'level'],
    'fluide', LEVELS.fluide.color, 'modere', LEVELS.modere.color, 'bouchon', LEVELS.bouchon.color, LEVELS.bloque.color];
  const width: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 2, 15, 6, 18, 14];
  map.addLayer({ id: 'traffic-live', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'live'],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': width } });
  map.addLayer({ id: 'traffic-usual', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'usual'],
    layout: { 'line-cap': 'butt' }, paint: { 'line-color': color, 'line-width': width, 'line-opacity': 0.7, 'line-dasharray': [1.2, 1] } });
  map.addSource('route', { type: 'geojson', data: routeData });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#38bdf8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 18, 10], 'line-opacity': 0.55 } }, 'traffic-live');
  if (!map.getLayer(car.id)) map.addLayer(car);
  applyLook();
  buildings?.setNight(night);
  void buildings?.refresh(true);
  if (sat) setSatellite(map, cfg.maptilerKey!, true);
  if (lite) applyLite();
  refreshTraffic();
}
map.on('style.load', addOwnLayers);

/** Sky, sun light on buildings and the cars' lights follow the real sun over Kinshasa. */
function applyLook() {
  const sun = sunPosition(new Date(), KIN[1], KIN[0]);
  applySkyAndLight(map, sun, night);
  car.setDaylight(sun.azimuth, sun.elevation, night);
}
function wantNight() {
  return nightMode === 'night' || (nightMode === 'auto' && sunPosition(new Date(), KIN[1], KIN[0]).elevation < -2);
}
function updateNight() {
  const n = wantNight();
  $('#night').setAttribute('aria-pressed', String(n));
  $('#night').textContent = nightMode === 'auto' ? (n ? 'Nuit·A' : 'Jour·A') : n ? 'Nuit' : 'Jour';
  if (n === night) { if (map.isStyleLoaded()) applyLook(); return; }
  night = n;
  map.setStyle(night ? NIGHT : STYLE, { diff: false });       // our layers come back through addOwnLayers
}
setInterval(updateNight, 5 * 60_000);
queueMicrotask(updateNight);

// ───────── Moving cars, real buildings, optional satellite and Google 3D ─────────
interface Cfg { maptilerKey: string | null; googleKey: string | null; heights: boolean }
let cfg: Cfg = { maptilerKey: null, googleKey: null, heights: false };
let sat = false, google = false, carsOn = true;
const sim = trafficSim(map, cars => car.setTraffic(cars));

fetch(`${API}/config`).then(r => r.json()).then((c: Cfg) => {
  cfg = c;
  buildings = realBuildings(map, API, c.heights);
  void buildings.refresh(true);
  ($('#sat') as HTMLButtonElement).hidden = !c.maptilerKey;
  ($('#g3d') as HTMLButtonElement).hidden = !c.googleKey;
}).catch(() => { buildings = realBuildings(map, API, false); });
map.on('idle', () => void buildings?.refresh());

$('#night').onclick = () => {
  nightMode = nightMode === 'auto' ? (night ? 'day' : 'night') : nightMode === 'day' ? 'night' : 'auto';
  updateNight();
};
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
  catch (e) { showError(`Ville 3D Google indisponible : ${(e as Error).message}`); google = false; $('#g3d').setAttribute('aria-pressed', 'false'); buildings?.setVisible(true); }
};

fetch(`${API}/health`).then(r => r.json()).then(h => {
  if (h.demoTraffic) { $('#dataNote').textContent = 'Trafic de démonstration'; $('#dataNote').title = "Couleurs d'exemple pour tester, pas des mesures"; }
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
  } catch { showError("Recherche impossible : pas de connexion au serveur."); }
}
$('#dest').addEventListener('input', e => search((e.target as HTMLInputElement).value));
$('#dest').addEventListener('focus', e => search((e.target as HTMLInputElement).value));

// ───────── Routes ─────────
async function fetchRoutes(from: LngLat, to: LngLat): Promise<ServedRoute[]> {
  const res = await fetch(`${API}/route?from=${from[1]},${from[0]}&to=${to[1]},${to[0]}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return (await res.json()).routes as ServedRoute[];
}

interface Nav {
  route: ServedRoute; cum: number[]; stepStart: number[];
  s: number; lastIdx: number; speedKmh: number; heading: number; pos: LngLat;
  demo: boolean; stopGps: (() => void) | null; announced: Set<number>; lastAlertAt: number; offRoute: number;
}
let nav: Nav | null = null;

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

function drawRoute(route: ServedRoute) {
  routeData = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.coords } };
  (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeData);
}

// ───────── Instructions ─────────
const DIR: Record<string, string> = { left: 'à gauche', right: 'à droite', 'slight left': 'légèrement à gauche', 'slight right': 'légèrement à droite', 'sharp left': 'franchement à gauche', 'sharp right': 'franchement à droite', straight: 'tout droit', uturn: 'demi-tour' };
function instruction(st: ServedRoute['steps'][number]) {
  const on = st.name ? ` sur ${st.name}` : '', dir = st.modifier ? DIR[st.modifier] ?? '' : '';
  switch (st.type) {
    case 'arrive': return 'Arrivée';
    case 'depart': return `Démarrez${on}`;
    case 'roundabout': case 'rotary': return `Au rond-point, continuez${on}`;
    case 'new name': case 'continue': return `Continuez${on}`;
    default: return st.modifier === 'straight' ? `Continuez tout droit${on}` : `Tournez ${dir}${on}`;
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
  applyLite(); sim.setEnabled(carsOn && !lite);
};
if (!document.createElement('canvas').getContext('webgl2') || ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) <= 1) $('#lite').click();

// ───────── Alerts ahead (next 3 km) ─────────
let altRoute: ServedRoute | null = null;
async function checkAhead(n: Nav) {
  const jam = n.route.spans.find(sp => (sp.level === 'bouchon' || sp.level === 'bloque') && sp.fromM > n.s && sp.fromM - n.s < 3000);
  if (!jam || n.announced.has(jam.fromM) || Date.now() - n.lastAlertAt < 60_000) return;
  n.announced.add(jam.fromM); n.lastAlertAt = Date.now();
  const k = n.stepStart.findLastIndex(x => x <= jam.fromM), road = n.route.steps[k]?.name || 'votre route';
  const extraMin = Math.round(((jam.toM - jam.fromM) / 1000) * 60 * (1 / LEVEL_KMH[jam.level] - 1 / LEVEL_KMH.modere));
  $('#alertTitle').textContent = `${LEVELS[jam.level].label} dans ${fmtDist(jam.fromM - n.s)}`;
  $('#alertText').textContent = `${road}${jam.source === 'usual' ? ' (habituel à cette heure)' : ''}${extraMin > 0 ? ` : environ +${extraMin} min` : ''}.`;
  ($('#takeAlt') as HTMLButtonElement).hidden = true; altRoute = null;
  $('#alert').classList.add('show');
  say(`${LEVELS[jam.level].label} dans ${fmtDist(jam.fromM - n.s)} sur ${road}.`);
  try {
    const best = (await fetchRoutes(n.pos, [dest!.lng, dest!.lat]))[0];
    const left = n.route.trafficDurationS * (1 - n.s / n.route.distanceM);
    const gain = Math.round((left - best.trafficDurationS) / 60);
    if (gain >= 5) {
      altRoute = best; const b = $('#takeAlt') as HTMLButtonElement;
      b.hidden = false; b.textContent = `Itinéraire bis (−${gain} min)`;
      say(`Un itinéraire bis vous fait gagner ${gain} minutes.`);
    }
  } catch { /* no alternative right now */ }
}
$('#takeAlt').onclick = () => { if (nav && altRoute) useRoute(altRoute); $('#alert').classList.remove('show'); };
$('#dismiss').onclick = () => $('#alert').classList.remove('show');

function useRoute(route: ServedRoute) {
  if (!nav) return;
  const p = prepare(route);
  Object.assign(nav, { route, cum: p.cum, stepStart: p.stepStart, s: 0, lastIdx: 1, announced: new Set<number>() });
  drawRoute(route);
}

// ───────── Start / stop ─────────
async function begin(demo: boolean) {
  if (!dest) return;
  let from: LngLat;
  if (demo) {
    from = dest.id === 'mandela-30juin' ? [15.358, -4.357] : [15.298, -4.312];
  } else {
    if (!getConsent()) { await askConsent(); }
    try {
      const p = await new Promise<GeolocationPosition>((ok, ko) => navigator.geolocation.getCurrentPosition(ok, ko, { enableHighAccuracy: true, timeout: 15000 }));
      from = [p.coords.longitude, p.coords.latitude];
    } catch { showError("Position introuvable. Autorisez la localisation, ou essayez la démo."); return; }
  }
  let routes: ServedRoute[];
  try { routes = await fetchRoutes(from, [dest.lng, dest.lat]); }
  catch (e) { showError(`Itinéraire impossible : ${(e as Error).message}`); return; }
  const route = routes[0], p = prepare(route);
  nav = { route, cum: p.cum, stepStart: p.stepStart, s: 0, lastIdx: 1, speedKmh: 0, heading: bearing(route.coords[0], route.coords[1] ?? route.coords[0]), pos: from, demo, stopGps: null, announced: new Set(), lastAlertAt: 0, offRoute: 0 };
  drawRoute(route);
  if (!demo) {
    const c = getConsent();
    const onFix = (f: { lat: number; lng: number }, spd: number | null) => onGps([f.lng, f.lat], spd);
    nav.stopGps = c?.share ? startSharing(API, c.vehicle, onFix) : followOnly(onFix);
  }
  $('#start').hidden = true; $('#hud').hidden = false; $('#turn').hidden = false;
  $('#etaSub').textContent = `vers ${dest.name}${demo ? ' · démo' : ''}`;
  say(`C'est parti vers ${dest.name}.`);
}
function end(arrived = false) {
  nav?.stopGps?.(); nav = null;
  $('#start').hidden = false; $('#hud').hidden = true; $('#turn').hidden = true; $('#alert').classList.remove('show');
  routeData = { type: 'FeatureCollection', features: [] };
  (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeData);
  map.easeTo({ pitch: 0, bearing: 0, zoom: 12.5, duration: 800 });
  if (arrived) say('Vous êtes arrivé.');
}
$('#go').onclick = () => void begin(false);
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
let lastBuildings = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  sim.tick(now, dt);
  if (nav && now - lastBuildings > 2500) { lastBuildings = now; void buildings?.refresh(); }
  const n = nav;
  if (n) {
    if (n.demo) {
      const sp = spanAt(n, n.s), target = sp ? LEVEL_KMH[sp.level] : 35;
      n.speedKmh += (target - n.speedKmh) * Math.min(1, dt);
      n.s += (n.speedKmh / 3.6) * DEMO_FACTOR * dt;
    }
    const total = n.cum[n.cum.length - 1];
    const at = pointAt(n, Math.min(n.s, total));
    if (n.demo) n.pos = at.pos;
    let dh = at.heading - n.heading; dh = ((dh + 540) % 360) - 180; n.heading = (n.heading + dh * Math.min(1, dt * 3) + 360) % 360;
    const pos = n.demo ? at.pos : n.pos;
    car.setPose(pos[0], pos[1], n.heading);
    map.jumpTo({
      center: pos, bearing: n.heading, pitch: lite ? 0 : 64,
      zoom: lite ? 16 : 19.6 - Math.min(1, n.speedKmh / 60),
      padding: { top: Math.round(map.getContainer().clientHeight * 0.35), bottom: 0, left: 0, right: 0 },
    });
    const k = n.stepStart.findIndex(x => x > n.s + 5), st = n.route.steps[k] ?? n.route.steps.at(-1);
    if (st) {
      const kind = st.type === 'arrive' ? 'arrive' : st.modifier?.includes('left') ? 'left' : st.modifier?.includes('right') ? 'right' : 'straight';
      $('#turnIcon').innerHTML = arrowSvg(kind);
      $('#turnDist').textContent = `Dans ${fmtDist(Math.max(0, (k >= 0 ? n.stepStart[k] : total) - n.s))}`;
      $('#turnText').textContent = instruction(st);
    }
    const leftS = n.route.trafficDurationS * Math.max(0, 1 - n.s / total);
    $('#eta').textContent = `${Math.max(1, Math.round(leftS / 60))} min · arrivée ${fmtClock(new Date(Date.now() + leftS * 1000))}`;
    $('#spd').textContent = String(Math.round(n.speedKmh));
    if (now - lastAhead > 1000) { lastAhead = now; void checkAhead(n); }
    if (n.s >= total - 20) end(true);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
