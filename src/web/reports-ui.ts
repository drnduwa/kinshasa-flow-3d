/**
 * Street reports (accident, police, roadworks, pothole, flood, other) and the street traffic search.
 * Reporting takes two taps. While the car is moving, the driver is asked to stop or to let a passenger report.
 */
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { t } from './i18n.ts';

type LngLat = [number, number];
export const KINDS = ['accident', 'police', 'works', 'pothole', 'flood', 'other'] as const;
type Kind = typeof KINDS[number];
export interface IncidentDto { id: string; kind: Kind; lat: number; lng: number; createdAt: number; expiresAt: number; confirms: number }
const COLOR: Record<Kind, string> = { accident: '#dc2626', police: '#2563eb', works: '#f59e0b', pothole: '#7c2d12', flood: '#0891b2', other: '#6b7280' };
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const label = (k: Kind) => t(`inc.${k}` as never);

export function reportsUi(map: MLMap, api: string, opts: { where: () => { pos: LngLat; me: boolean; movingKmh: number }; toast: (m: string) => void; say: (m: string) => void }) {
  let incidents: IncidentDto[] = [], passenger = false;

  function addLayers() {
    if (map.getSource('kf-inc')) return;
    map.addSource('kf-inc', { type: 'geojson', data: geo() });
    map.addLayer({ id: 'kf-inc', type: 'circle', source: 'kf-inc', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 6, 17, 14],
      'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'viewport' } });
    map.addLayer({ id: 'kf-inc-label', type: 'symbol', source: 'kf-inc', minzoom: 13,
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-allow-overlap': true },
      paint: { 'text-color': '#ffffff', 'text-halo-color': ['get', 'color'], 'text-halo-width': 3 } });
    map.on('click', 'kf-inc', e => { const id = e.features?.[0]?.properties?.id; const i = incidents.find(x => x.id === id); if (i) showIncident(i); });
  }
  function geo(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: incidents.map(i => ({ type: 'Feature', properties: { id: i.id, color: COLOR[i.kind], label: label(i.kind) }, geometry: { type: 'Point', coordinates: [i.lng, i.lat] } })) };
  }
  async function refresh() {
    const b = map.getBounds();
    if (b.getEast() - b.getWest() > 1) return;
    try {
      const res = await fetch(`${api}/incidents?bbox=${[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(4)).join(',')}`);
      if (res.ok) { incidents = (await res.json()).incidents; (map.getSource('kf-inc') as GeoJSONSource | undefined)?.setData(geo()); }
    } catch { /* offline */ }
  }
  map.on('moveend', () => void refresh());
  setInterval(refresh, 60_000);

  // ───────── Report sheet ─────────
  function openSheet() {
    const w = opts.where();
    $('#repWhere').textContent = w.me ? t('report.where.me') : t('report.where.map');
    const moving = w.movingKmh > 10 && !passenger;
    $('#repMoving').hidden = !moving; $('#repKinds').hidden = moving;
    $('#repKinds').replaceChildren(...KINDS.map(k => {
      const b = document.createElement('button'); b.className = 'kind'; b.style.borderColor = COLOR[k];
      b.innerHTML = `<i style="background:${COLOR[k]}"></i>${label(k)}`;
      b.onclick = () => void send(k);
      return b;
    }));
    $('#reportSheet').hidden = false;
  }
  async function send(kind: Kind) {
    const w = opts.where();
    $('#reportSheet').hidden = true;
    try {
      const res = await fetch(`${api}/incidents`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, lat: w.pos[1], lng: w.pos[0] }) });
      if (!res.ok) throw new Error(String(res.status));
      opts.toast(t('report.sent', { kind: label(kind) })); void refresh();
    } catch { opts.toast(t('report.fail')); }
  }
  $('#reportBtn').onclick = openSheet;
  $('#repCancel').onclick = () => ($('#reportSheet').hidden = true);
  $('#repPassenger').onclick = () => { passenger = true; openSheet(); };

  // ───────── One report: still there / gone ─────────
  function showIncident(i: IncidentDto) {
    $('#incTitle').textContent = label(i.kind);
    $('#incAge').textContent = t('inc.ago', { min: Math.max(1, Math.round((Date.now() - i.createdAt) / 60_000)) }) + (i.confirms ? ` · +${i.confirms}` : '');
    const vote = async (still: boolean) => {
      $('#incCard').hidden = true;
      await fetch(`${api}/incidents/${i.id}/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ still }) }).catch(() => {});
      void refresh();
    };
    $('#incStill').onclick = () => void vote(true); $('#incGone').onclick = () => void vote(false);
    $('#incClose').onclick = () => ($('#incCard').hidden = true);
    $('#incCard').hidden = false;
  }

  // ───────── Street search and report ─────────
  interface Street { name: string; commune: string | null; cls: string; geometry: GeoJSON.LineString | GeoJSON.MultiLineString; bbox: [number, number, number, number]; near?: string }
  interface Spot { name: string; lat: number; lng: number; kind: 'place' | 'address' }
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  /** The words that name the street, without "avenue", "boulevard", "de la"… */
  const keyWords = (x: string) => fold(x).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^(avenue|ave|boulevard|route|rue|chaussee|place|rond|point|des|del|les|kinshasa)$/.test(w));
  function item(name: string, meta: string, go: () => void) {
    const b = document.createElement('button'); b.className = 'item';
    b.innerHTML = `<span><strong></strong><span class="meta"></span></span>`;
    b.querySelector('strong')!.textContent = name; b.querySelector('.meta')!.textContent = meta;
    b.onclick = go;
    const li = document.createElement('li'); li.append(b); return li;
  }
  async function searchStreets() {
    const q = ($('#stQ') as HTMLInputElement).value.trim(); if (q.length < 3) return;
    $('#stList').replaceChildren(); $('#stReport').hidden = true;
    $('#stList').textContent = t('streets.busy');
    const res = await fetch(`${api}/streets?q=${encodeURIComponent(q)}`).catch(() => null);
    if (res?.status === 503) { $('#stList').textContent = t('streets.off'); return; }
    const found = res?.ok ? await res.json() as { streets?: Street[]; spots?: Spot[] } : {};
    const streets = found.streets ?? [], spots = found.spots ?? [];
    if (!streets.length && !spots.length) { $('#stList').textContent = t('streets.none'); return; }
    $('#stList').replaceChildren(
      ...streets.map(s => item(s.name, s.commune ?? 'Kinshasa', () => void showStreet(s))),
      ...spots.map(p => item(p.name, p.kind === 'place' ? t('streets.place') : t('streets.addr'), () => void streetAt(p, q))));
  }
  /**
   * The street at a place or address, from the map's own street data (OpenStreetMap, in the tiles already shown):
   * the named street that matches the search near the spot, or the nearest named street, whole within 2 km.
   */
  async function streetAt(p: Spot, q: string) {
    $('#stReport').hidden = true;
    map.jumpTo({ center: [p.lng, p.lat], zoom: 16, pitch: 0, bearing: 0 });
    await new Promise<void>(r => { const done = () => { clearTimeout(tm); r(); }; const tm = setTimeout(done, 7000); map.once('idle', done); });
    const feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation_name' })
      .filter(f => f.properties?.name && (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString'));
    const linesOf = (f: GeoJSON.Feature) => (f.geometry.type === 'LineString' ? [(f.geometry as GeoJSON.LineString).coordinates] : (f.geometry as GeoJSON.MultiLineString).coordinates) as [number, number][][];
    const kx = Math.cos(p.lat * Math.PI / 180) * 111_320, ky = 110_540;
    const dist = (f: GeoJSON.Feature, at: [number, number]) => {
      let best = Infinity;
      for (const l of linesOf(f)) for (let i = 1; i < l.length; i++) {
        const ax = (l[i - 1][0] - at[0]) * kx, ay = (l[i - 1][1] - at[1]) * ky, bx = (l[i][0] - at[0]) * kx, by = (l[i][1] - at[1]) * ky;
        const dx = bx - ax, dy = by - ay, tt = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
        best = Math.min(best, Math.hypot(ax + tt * dx, ay + tt * dy));
      }
      return best;
    };
    const want = keyWords(q).concat(p.kind === 'address' ? keyWords(p.name) : []);
    const matches = (n: string) => want.length > 0 && want.every(w => keyWords(n).includes(w));
    const at: [number, number] = [p.lng, p.lat];
    const ranked = feats.map(f => ({ f, d: dist(f, at), m: matches(String(f.properties!.name)) })).sort((a, b) => a.d - b.d);
    const pick = ranked.find(x => x.m && x.d < 600) ?? ranked.find(x => x.d < 150);
    if (!pick) { $('#stList').textContent = t('streets.nomap'); return; }
    const name = String(pick.f.properties!.name);
    const parts = ranked.filter(x => x.f.properties!.name === name && x.d < 2000).flatMap(x => linesOf(x.f));
    const pts = parts.flat();
    const bbox: [number, number, number, number] = [Math.min(...pts.map(c => c[0])), Math.min(...pts.map(c => c[1])), Math.max(...pts.map(c => c[0])), Math.max(...pts.map(c => c[1]))];
    await showStreet({ name, commune: null, cls: String(pick.f.properties!.class ?? ''), geometry: { type: 'MultiLineString', coordinates: parts }, bbox,
      near: fold(p.name).includes(fold(name)) ? undefined : p.name });
  }
  async function showStreet(s: Street) {
    (map.getSource('kf-street') as GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: s.geometry });
    map.fitBounds([[s.bbox[0], s.bbox[1]], [s.bbox[2], s.bbox[3]]], { padding: { top: 60, bottom: 300, left: 40, right: 70 }, pitch: 0, bearing: 0, maxZoom: 17, duration: 700 });
    const res = await fetch(`${api}/street-report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: s.name, cls: s.cls, geometry: s.geometry }) }).catch(() => null);
    if (!res?.ok) return;
    const r = (await res.json()).report as { level: string | null; source: string; speedKmh: number | null; freeflowKmh: number | null; delayMinPerKm: number | null; trips: number; incidents: IncidentDto[]; forecast: { ahead: number; level: string }[] };
    $('#stName').textContent = `${s.name}${s.commune ? ` · ${s.commune}` : ''}${s.near ? ` · ${t('streets.near', { place: s.near })}` : ''}`;
    const lvl = $('#stLevel'); lvl.textContent = r.level ? t(r.level as never) : '—';
    lvl.style.background = r.level ? ({ fluide: '#22c55e', modere: '#f59e0b', bouchon: '#ef4444', bloque: '#b91c1c' } as Record<string, string>)[r.level] : '#475569';
    const lines = [t(`rep.${r.source}` as never)];
    if (r.speedKmh != null && r.freeflowKmh != null) lines.push(t('rep.speed', { v: r.speedKmh, f: r.freeflowKmh }));
    if (r.delayMinPerKm) lines.push(t('rep.delay', { d: String(r.delayMinPerKm).replace('.', ',') }));
    if (r.trips) lines.push(t('rep.trips', { n: r.trips }));
    lines.push(r.incidents.length ? `${t('rep.inc', { n: r.incidents.length })} : ${r.incidents.map(i => label(i.kind)).join(', ')}` : t('rep.noinc'));
    $('#stLines').replaceChildren(...lines.map(l => { const d = document.createElement('div'); d.textContent = l; return d; }));
    const bg = (l: string | null) => (l ? ({ fluide: '#16a34a', modere: '#d97706', bouchon: '#dc2626', bloque: '#991b1b' } as Record<string, string>)[l] : '#475569');
    $('#stFc').replaceChildren(...[{ ahead: 0, level: r.level }, ...r.forecast].map(f => {
      const sp = document.createElement('span'); sp.style.background = bg(f.level);
      sp.textContent = `${f.ahead ? t('fc.in', { when: f.ahead === 60 ? '1 h' : `${f.ahead} min` }) : t('fc.now')} · ${f.level ? t(f.level as never) : '—'}`;
      return sp;
    }));
    $('#stReport').hidden = false;
  }
  $('#streetsBtn').onclick = () => { $('#start').hidden = true; $('#streetSheet').hidden = false; ($('#stQ') as HTMLInputElement).focus(); };
  $('#stGo').onclick = () => void searchStreets();
  ($('#stQ') as HTMLInputElement).addEventListener('keydown', e => { if (e.key === 'Enter') void searchStreets(); });
  $('#stClose').onclick = () => { $('#streetSheet').hidden = true; $('#start').hidden = false; (map.getSource('kf-street') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] }); };

  return {
    addLayers() {
      addLayers();
      if (!map.getSource('kf-street')) {
        map.addSource('kf-street', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'kf-street', type: 'line', source: 'kf-street', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#facc15', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 17, 22], 'line-opacity': 0.45 } }, map.getLayer('traffic-live') ? 'traffic-live' : undefined);
      }
      void refresh();
    },
    relabel() { (map.getSource('kf-inc') as GeoJSONSource | undefined)?.setData(geo()); },
    /** Reports lying on the route ahead, for the jam alerts. */
    near: () => incidents,
    label,
  };
}
