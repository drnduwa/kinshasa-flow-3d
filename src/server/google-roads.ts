/**
 * Google colours Kinshasa's main roads on the map, inside the daily cap: a few corridors, sampled a few times a day.
 * Each round costs one Google call per corridor. Rounds happen once per window (morning, midday, evening, Kinshasa time),
 * plus one at start-up when nothing has been sampled yet. The last round is kept in Firestore so restarts don't repeat it.
 */
import type { Level } from '../shared/traffic.ts';
import type { GoogleTraffic, GoogleStretch } from './google-traffic.ts';
import type { DocStore } from './persist.ts';

export interface Corridor { id: string; name: string; from: [number, number]; to: [number, number] }
/** Main corridors, [lat, lng]: Bd du 30 Juin, Lumumba to the airport, Kasa-Vubu/Victoire, Université, By-Pass, Route de Matadi. */
export const CORRIDORS: Corridor[] = [
  { id: '30juin', name: 'Boulevard du 30 Juin', from: [-4.3270, 15.2740], to: [-4.3040, 15.3150] },
  { id: 'lumumba', name: 'Boulevard Lumumba', from: [-4.3570, 15.3580], to: [-4.3860, 15.4440] },
  { id: 'victoire', name: 'Av. Kasa-Vubu / Victoire', from: [-4.3120, 15.2980], to: [-4.3570, 15.3580] },
  { id: 'universite', name: "Av. de l'Université", from: [-4.3430, 15.3120], to: [-4.4100, 15.3150] },
  { id: 'bypass', name: 'Avenue By-Pass', from: [-4.3800, 15.2580], to: [-4.4100, 15.3150] },
  { id: 'matadi', name: 'Route de Matadi', from: [-4.3270, 15.2740], to: [-4.3800, 15.2580] },
];

export interface RoadStretch extends GoogleStretch { road: string }
/** partial: some roads got no answer (a timeout, say), so the round is tried again on the next look. */
export interface RoadSnapshot { at: number; slot: string; stretches: RoadStretch[]; partial?: boolean }

/** Kinshasa (UTC+1) window name for a time: morning 6-11, midday 11-16, evening 16-21; null at night. */
export function windowOf(t: number): string | null {
  const d = new Date(t + 3_600_000), h = d.getUTCHours(), day = d.toISOString().slice(0, 10);
  if (h < 6 || h >= 21) return null;
  return `${day}:${h < 11 ? 'am' : h < 16 ? 'mid' : 'pm'}`;
}

export function googleRoads({ google, docs = null, corridors = CORRIDORS, log = () => {} }:
  { google: GoogleTraffic; docs?: DocStore | null; corridors?: Corridor[]; log?: (m: string) => void }) {
  let snap: RoadSnapshot | null = null, busy = false, loaded = false;
  const load = async () => {
    if (loaded || !docs) { loaded = true; return; }
    loaded = true;
    const d = await docs.get('google_traffic', 'main_roads').catch(() => null);
    if (d && typeof d.json === 'string') { try { snap = JSON.parse(d.json) as RoadSnapshot; } catch { /* ignore */ } }
    // A round saved before rounds were marked partial counts as partial when some roads are missing from it.
    if (snap && snap.partial === undefined && new Set(snap.stretches.map(s => s.road)).size < corridors.length) snap.partial = true;
  };
  return {
    snapshot: () => snap,
    /** Sample the corridors if this window has no round yet (or nothing was ever sampled). */
    async tick(t: number): Promise<boolean> {
      if (busy) return false;
      busy = true;
      try {
        await load();
        const slot = windowOf(t) ?? (snap && !snap.partial ? null : snap?.slot ?? 'first');
        if (!slot || (snap?.slot === slot && !snap.partial)) return false;
        // Roads already measured in a partial round of this window are kept; only the missing ones are asked again.
        const kept = snap?.slot === slot && snap.partial ? snap.stretches : [];
        const todo = corridors.filter(c => !kept.some(s => s.road === c.name));
        // All roads at once, so the round fits in one request's time on servers that only run while answering.
        const got = await Promise.all(todo.map(c => google.along(c.from, c.to, t, 'roads').catch(() => null)));
        const stretches: RoadStretch[] = [...kept];
        let missing = 0;
        got.forEach((v, i) => { if (v == null) missing++; for (const s of v ?? []) stretches.push({ ...s, road: todo[i].name }); });
        if (!stretches.length) return false;
        snap = { at: t, slot, stretches, ...(missing ? { partial: true } : {}) };
        if (docs) await docs.write([{ col: 'google_traffic', id: 'main_roads', data: { at: t, json: JSON.stringify(snap) } }]).catch(() => {});
        log(`Google main roads: ${stretches.length} stretches on ${corridors.length} roads`);
        return true;
      } finally { busy = false; }
    },
  };
}
export type GoogleRoads = ReturnType<typeof googleRoads>;

/** The sampled stretches that touch a box, as map features. Older than 8 hours: nothing. */
export function roadFeatures(snap: RoadSnapshot | null, box: { w: number; s: number; e: number; n: number }, t: number) {
  if (!snap || t - snap.at > 8 * 3_600_000) return [];
  return snap.stretches
    .filter(s => s.coords.some(([x, y]) => x >= box.w && x <= box.e && y >= box.s && y <= box.n))
    .map(s => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: s.coords },
      properties: { level: s.level as Level, source: 'google', road: s.road, at: snap.at, demo: false } }));
}
