/** Dashboard for the city and the community: congestion index, hot spots, reports, members and activity. Refreshes every 15 s. */
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { demoColouredClasses, demoLevelExpression } from '../traffic-sim.ts';
import { LEVELS, type Level } from '../../shared/traffic.ts';
import { renderBusiness } from './business.ts';

maplibregl.setWorkerUrl(workerUrl);
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const COL: Record<Level, string> = { fluide: LEVELS.fluide.color, modere: LEVELS.modere.color, bouchon: LEVELS.bouchon.color, bloque: LEVELS.bloque.color };
const LBL: Record<Level, string> = { fluide: 'Fluide', modere: 'Ralenti', bouchon: 'Embouteillé', bloque: 'Bloqué' };
const KIND: Record<string, string> = { accident: '💥 Accident', police: '👮 Police / contrôle', works: '🚧 Travaux', pothole: '🕳️ Gros trou', flood: '🌊 Inondation', other: '🚦 Bouchon / autre' };
const VEH: Record<string, string> = { car: '🚗 Voiture', taxi: '🚕 Taxi', moto: '🏍️ Moto', bus: '🚌 Bus / 207', foot: '🚶 À pied' };
const lvlOf = (v: number): Level => v < 30 ? 'fluide' : v < 55 ? 'modere' : v < 78 ? 'bouchon' : 'bloque';

interface Inc { id: string; kind: string; lat: number; lng: number; createdAt: number }
interface Stats { congestion: number; hour: number; curve: number[]; demoTraffic: boolean; estimate?: boolean; learned?: { hours: number; full: number; trips: number };
  hotspots: Array<{ name: string; lat: number; lng: number; ratio: number; level: Level; reports: number }>;
  reports: { open: number; byKind: Record<string, number>; latest: Inc[] };
  community: { members: number; messages: number; today: Record<string, number>; week: Array<{ day: string; what: string; n: number }>; communes: Array<{ commune: string; n: number }>; vehicles: Array<{ vehicle: string; n: number }> } }

const map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/dark', center: [15.33, -4.36], zoom: 11.4, attributionControl: { compact: true } });
map.on('style.load', () => {
  for (const l of map.getStyle().layers ?? []) if (l.type === 'line' && (l as { source?: string }).source === 'openmaptiles' && /road|highway|transportation/.test(l.id)) map.setPaintProperty(l.id, 'line-opacity', 0.3);
  const filter: maplibregl.FilterSpecification = ['all', ['match', ['get', 'class'], demoColouredClasses, true, false], ['!=', ['get', 'brunnel'], 'tunnel']];
  // Sample street colours only in demonstration mode; real traffic (members' trips, Google) comes from /api/traffic.
  map.addLayer({ id: 'kf-streets', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter, layout: { 'line-cap': 'round', visibility: last?.demoTraffic ? 'visible' : 'none' },
    paint: { 'line-color': demoLevelExpression(COL), 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 13, 2.6, 16, 7] } });
  map.addSource('live', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const lw: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 10, 1.5, 13, 3.2, 16, 8];
  const lc: maplibregl.ExpressionSpecification = ['match', ['get', 'level'], 'fluide', COL.fluide, 'modere', COL.modere, 'bouchon', COL.bouchon, COL.bloque];
  // Measured traffic covers the demonstration colours: Google's main roads dashed, members' trips solid and on top.
  map.addLayer({ id: 'live-case', type: 'line', source: 'live', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#0b1622', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 13, 5.5, 16, 12] } });
  map.addLayer({ id: 'live-google', type: 'line', source: 'live', filter: ['==', ['get', 'source'], 'google'], paint: { 'line-color': lc, 'line-width': lw, 'line-dasharray': [2, 0.8] } });
  map.addLayer({ id: 'live', type: 'line', source: 'live', filter: ['!=', ['get', 'source'], 'google'], layout: { 'line-cap': 'round' }, paint: { 'line-color': lc, 'line-width': lw } });
  map.addSource('pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'hot-halo', type: 'circle', source: 'pts', filter: ['==', ['get', 't'], 'hot'],
    paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'w'], 0, 10, 1, 34], 'circle-color': ['get', 'c'], 'circle-opacity': 0.22, 'circle-blur': 0.6 } });
  map.addLayer({ id: 'hot', type: 'circle', source: 'pts', filter: ['==', ['get', 't'], 'hot'], paint: { 'circle-radius': 6, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'hot-lbl', type: 'symbol', source: 'pts', filter: ['==', ['get', 't'], 'hot'], layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#08121c', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'inc', type: 'circle', source: 'pts', filter: ['==', ['get', 't'], 'inc'], paint: { 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': '#ef4444', 'circle-stroke-width': 3 } });
  if (last) drawMap(last);
});
$('#leg').innerHTML = (Object.keys(COL) as Level[]).map(l => `<span><i style="background:${COL[l]}"></i>${LBL[l]}</span>`).join('') + '<span>⚪ signalement</span>';

let last: Stats | null = null;
function drawMap(s: Stats) {
  const src = map.getSource('pts') as GeoJSONSource | undefined; if (!src) return;
  map.setLayoutProperty('kf-streets', 'visibility', s.demoTraffic ? 'visible' : 'none');
  void fetch('/api/traffic?bbox=15.15,-4.55,15.55,-4.25').then(r => r.json()).then(fc => (map.getSource('live') as GeoJSONSource | undefined)?.setData(fc)).catch(() => {});
  src.setData({ type: 'FeatureCollection', features: [
    ...s.hotspots.map(h => ({ type: 'Feature' as const, properties: { t: 'hot', c: COL[h.level], w: 1 - h.ratio, name: h.name.replace(/\s*\(.*\)/, '') }, geometry: { type: 'Point' as const, coordinates: [h.lng, h.lat] } })),
    ...s.reports.latest.map(i => ({ type: 'Feature' as const, properties: { t: 'inc' }, geometry: { type: 'Point' as const, coordinates: [i.lng, i.lat] } })),
  ] });
}
function bars(rows: Array<[string, number]>) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return rows.length ? rows.map(([l, n]) => `<div class="barrow"><span>${l}</span><div class="bar"><i style="width:${(100 * n) / max}%"></i></div><b>${n}</b></div>`).join('') : '<div class="sub">Pas encore de données.</div>';
}

async function refresh() {
  let s: Stats;
  try { s = await fetch('/api/stats').then(r => r.json()); } catch { return; }
  last = s;
  const lv = lvlOf(s.congestion), td = s.community.today ?? {};
  $('#kIdx').textContent = `${s.congestion}/100`; $('#kIdx').style.color = COL[lv]; $('#kIdxD').textContent = LBL[lv] + ' · estimation';
  $('#kMem').textContent = String(s.community.members); $('#kMemD').textContent = `+${td.signup ?? 0} aujourd’hui`;
  $('#kRep').textContent = String(s.reports.open); $('#kRepD').textContent = `+${td.report ?? 0} aujourd’hui`;
  $('#kMsg').textContent = String(Math.max(s.community.messages, td.message ?? 0)); $('#kMsgD').textContent = `+${td.message ?? 0} aujourd’hui`;
  $('#kRt').textContent = String(td.route ?? 0);
  let peak = s.hour; for (let h = s.hour; h < 24; h++) if (s.curve[h] > s.curve[peak]) peak = h;
  $('#kPeak').textContent = `${peak}h`; $('#kPeakD').textContent = `indice prévu ${s.curve[peak]}/100`;
  // Curve: Kinshasa's usual rush hours, moving towards what members' trips measured as they build up.
  $('#curveNote').textContent = s.estimate === false ? `mesurée · ${s.learned?.trips ?? 0} trajets` : s.learned?.hours ? `estimation · apprend de ${s.learned.trips} trajets` : 'estimation';
  const W = 520, H = 170, pts = s.curve.map((y, i) => [12 + i * ((W - 24) / 23), H - 22 - (y / 100) * (H - 40)]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  $('#curve').innerHTML = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef4444" stop-opacity=".5"/><stop offset="1" stop-color="#22c55e" stop-opacity="0"/></linearGradient></defs>
    ${[25, 50, 75].map(v => `<line x1="12" x2="${W - 12}" y1="${H - 22 - (v / 100) * (H - 40)}" y2="${H - 22 - (v / 100) * (H - 40)}" stroke="#1f3650"/>`).join('')}
    <path d="${path}L${pts[23][0]},${H - 22}L12,${H - 22}Z" fill="url(#g)"/><path d="${path}" fill="none" stroke="#facc15" stroke-width="2.5"/>
    <line x1="${pts[s.hour][0]}" x2="${pts[s.hour][0]}" y1="6" y2="${H - 22}" stroke="#f1f5f9" stroke-dasharray="4 4" stroke-opacity=".6"/>
    <circle cx="${pts[s.hour][0]}" cy="${pts[s.hour][1]}" r="6" fill="#facc15" stroke="#08121c" stroke-width="2"/>
    ${Array.from({ length: 8 }, (_, k) => k * 3).map(h => `<text x="${pts[h][0] - 6}" y="${H - 4}" fill="#6b8199" font-size="11" font-family="Inter">${h}h</text>`).join('')}`;
  $('#hot').innerHTML = s.hotspots.map(h => `<tr><td><span class="dot" style="background:${COL[h.level]}"></span>${esc(h.name)}</td><td style="color:${COL[h.level]};font-weight:700">${LBL[h.level]}</td>
    <td style="text-align:right;color:#9fb2c6">${Math.round(h.ratio * 100)}% de la vitesse libre</td></tr>`).join('');
  $('#kinds').innerHTML = bars(Object.entries(s.reports.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => [KIND[k] ?? k, n]));
  $('#communes').innerHTML = bars(s.community.communes.map(c => [esc(c.commune), c.n]));
  $('#vehicles').innerHTML = bars(s.community.vehicles.map(v => [VEH[v.vehicle] ?? v.vehicle, v.n]));
  // Week: sign-ups, reports, messages per day
  const days = Array.from({ length: 7 }, (_, k) => new Date(Date.now() + 3_600_000 - (6 - k) * 86_400_000).toISOString().slice(0, 10));
  const series: Array<[string, string, string]> = [['signup', 'Inscriptions', '#facc15'], ['report', 'Signalements', '#ef4444'], ['message', 'Messages', '#38bdf8'], ['route', 'Itinéraires', '#22c55e']];
  const val = (d: string, w: string) => s.community.week.find(x => x.day === d && x.what === w)?.n ?? 0;
  const max = Math.max(1, ...days.flatMap(d => series.map(([w]) => val(d, w))));
  const bw = 400 / 7;
  $('#week').innerHTML = days.map((d, k) => series.map(([w, , c], j) => {
    const h = (val(d, w) / max) * 128; return `<rect x="${k * bw + 6 + j * 11}" y="${140 - h}" width="9" height="${Math.max(1, h)}" rx="2" fill="${c}"/>`;
  }).join('') + `<text x="${k * bw + 8}" y="156" fill="#6b8199" font-size="10" font-family="Inter">${d.slice(8)}/${d.slice(5, 7)}</text>`).join('');
  $('#weekLeg').innerHTML = series.map(([, l, c]) => `<span style="margin-right:12px"><span class="dot" style="background:${c}"></span>${l}</span>`).join('');
  $('#mode').textContent = s.demoTraffic ? 'Trafic mesuré + démonstration' : 'Trafic mesuré';
  $('#note').textContent = 'L’indice de congestion et les points chauds sont des estimations tirées des heures de pointe habituelles de Kinshasa et des signalements, en attendant les mesures GPS des membres. '
    + 'Traits pleins : trajets des membres. Pointillés : grands axes mesurés par Google quelques fois par jour. '
    + (s.demoTraffic ? 'Les rues fines et pâles sont un trafic de démonstration, là où rien n’est encore mesuré. ' : 'Les autres rues n’ont pas encore de mesure. ') + 'Membres, signalements, messages et itinéraires sont les vrais chiffres de l’app.';
  drawMap(s);
}
const tick = () => { $('#clock').textContent = 'Kinshasa ' + new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Kinshasa' }).format(new Date()); };
tick(); setInterval(tick, 1000);
void refresh(); setInterval(refresh, 15_000);
void renderBusiness($('#business')); setInterval(() => void renderBusiness($('#business')), 60_000);
