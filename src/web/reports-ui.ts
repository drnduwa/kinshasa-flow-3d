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
  async function searchStreets() {
    const q = ($('#stQ') as HTMLInputElement).value.trim(); if (q.length < 3) return;
    $('#stList').replaceChildren(); $('#stReport').hidden = true;
    const res = await fetch(`${api}/streets?q=${encodeURIComponent(q)}`).catch(() => null);
    if (!res || res.status === 503) { $('#stList').textContent = t('streets.off'); return; }
    const streets = res.ok ? (await res.json()).streets as Street[] : [];
    if (!streets.length) { $('#stList').textContent = t('streets.none'); return; }
    $('#stList').replaceChildren(...streets.map(s => {
      const b = document.createElement('button'); b.className = 'item';
      b.innerHTML = `<span><strong></strong><span class="meta"></span></span>`;
      b.querySelector('strong')!.textContent = s.name; b.querySelector('.meta')!.textContent = [s.near ? t('streets.near', { place: s.near }) : '', s.commune ?? 'Kinshasa'].filter(Boolean).join(' · ');
      b.onclick = () => void showStreet(s);
      const li = document.createElement('li'); li.append(b); return li;
    }));
  }
  async function showStreet(s: Street) {
    (map.getSource('kf-street') as GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: s.geometry });
    map.fitBounds([[s.bbox[0], s.bbox[1]], [s.bbox[2], s.bbox[3]]], { padding: { top: 60, bottom: 300, left: 40, right: 70 }, pitch: 0, bearing: 0, maxZoom: 17, duration: 700 });
    const res = await fetch(`${api}/street-report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: s.name, cls: s.cls, geometry: s.geometry }) }).catch(() => null);
    if (!res?.ok) return;
    const r = (await res.json()).report as { level: string | null; source: string; speedKmh: number | null; freeflowKmh: number | null; delayMinPerKm: number | null; trips: number; incidents: IncidentDto[]; forecast: { ahead: number; level: string }[] };
    $('#stName').textContent = `${s.name}${s.commune ? ` · ${s.commune}` : ''}`;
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
