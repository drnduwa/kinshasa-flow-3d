/**
 * Google traffic: one optional extra source beside members' trips and street reports.
 * Off unless GOOGLE_TRAFFIC_KEY is set. It only fills streets that members' trips don't cover right now,
 * and a daily cap keeps it inside Google's free monthly allowance (Compute Routes Enterprise: 1,000 a month).
 */
import type { Level } from '../shared/traffic.ts';

/** One stretch of Google's route with its traffic, as [lng, lat] points. */
export interface GoogleStretch { coords: Array<[number, number]>; level: Level }
export interface GoogleTraffic {
  /** Traffic along Google's own route from `from` to `to` ([lat, lng]); null when off, capped or failed. */
  along(from: [number, number], to: [number, number], nowMs: number, pool?: Pool): Promise<GoogleStretch[] | null>;
  status(nowMs: number): { on: boolean; usedToday: number; dailyMax: number; roadsUsed: number; roadsMax: number };
}
/** Which share of the daily calls a request uses: members' routes, or the main roads coloured on the map. */
export type Pool = 'routes' | 'roads';

const LEVEL: Record<string, Level> = { NORMAL: 'fluide', SLOW: 'modere', TRAFFIC_JAM: 'bouchon' };

/** Google's encoded polyline to [lng, lat] points. */
export function decodePolyline(s: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let i = 0, lat = 0, lng = 0;
  while (i < s.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = s.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < s.length);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lng += d;
    }
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}

/** A cache shared across restarts (Firestore), checked before Google is called. */
export interface SharedCache { get<T>(key: string, now: number): Promise<T | null>; set(key: string, v: unknown, now: number): Promise<void> }
interface Opts { key?: string; dailyMax?: number; roadsMax?: number; fetch?: typeof fetch; timeoutMs?: number; cacheMs?: number; log?: (m: string) => void; shared?: SharedCache | null }

export function googleTraffic({ key, dailyMax = 30, roadsMax = 0, fetch: f = fetch, timeoutMs = 4000, cacheMs = 15 * 60_000, log = () => {}, shared = null }: Opts): GoogleTraffic {
  const cache = new Map<string, { at: number; v: GoogleStretch[] }>();
  let day = '', used = 0, roads = 0;
  const today = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10);   // Kinshasa day
  const roll = (t: number) => { if (today(t) !== day) { day = today(t); used = 0; roads = 0; } };
  roadsMax = Math.max(0, Math.min(roadsMax, dailyMax));
  return {
    status(t) { roll(t); return { on: !!key, usedToday: used, dailyMax, roadsUsed: roads, roadsMax }; },
    async along(from, to, t, pool = 'routes') {
      if (!key) return null;
      // Trips that start and end within about 300 m share one answer for 15 minutes, also across restarts.
      const ck = [...from, ...to].map(n => n.toFixed(3)).join(',');
      const hit = cache.get(ck);
      if (hit && t - hit.at < cacheMs) return hit.v;
      const kept = shared ? await shared.get<GoogleStretch[]>(ck, t).catch(() => null) : null;
      if (kept) { cache.set(ck, { at: t, v: kept }); return kept; }
      roll(t);
      // Members' routes may use what the main roads don't reserve; the main roads use only their share.
      if (used >= dailyMax) return null;
      if (pool === 'roads' ? roads >= roadsMax : used - roads >= dailyMax - roadsMax) return null;
      used++; if (pool === 'roads') roads++;
      try {
        const res = await f('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'content-type': 'application/json', 'X-Goog-Api-Key': key,
            'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.travelAdvisory.speedReadingIntervals',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: from[0], longitude: from[1] } } },
            destination: { location: { latLng: { latitude: to[0], longitude: to[1] } } },
            travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', polylineQuality: 'HIGH_QUALITY',
            extraComputations: ['TRAFFIC_ON_POLYLINE'],
          }),
        });
        if (!res.ok) { log(`Google traffic: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`); return null; }
        const j = await res.json() as { routes?: Array<{ polyline?: { encodedPolyline?: string }; travelAdvisory?: { speedReadingIntervals?: Array<{ startPolylinePointIndex?: number; endPolylinePointIndex?: number; speed?: string }> } }> };
        const r = j.routes?.[0], pts = r?.polyline?.encodedPolyline ? decodePolyline(r.polyline.encodedPolyline) : [];
        const v: GoogleStretch[] = [];
        for (const s of r?.travelAdvisory?.speedReadingIntervals ?? []) {
          const level = LEVEL[s.speed ?? ''], a = s.startPolylinePointIndex ?? 0, b = s.endPolylinePointIndex ?? 0;
          if (level && b > a) v.push({ coords: pts.slice(a, b + 1), level });
        }
        cache.set(ck, { at: t, v });
        if (shared) void shared.set(ck, v, t);
        if (cache.size > 500) cache.delete(cache.keys().next().value!);
        return v;
      } catch (e) { log(`Google traffic: ${(e as Error).message}`); return null; }
    },
  };
}

/** Index Google's stretches so each street piece of our route can find the one it lies on (within ~25 m). */
export function googleLookup(stretches: GoogleStretch[] | null | undefined) {
  const segs: Array<{ a: [number, number]; b: [number, number]; level: Level }> = [];
  for (const s of stretches ?? []) for (let k = 0; k + 1 < s.coords.length; k++) segs.push({ a: s.coords[k], b: s.coords[k + 1], level: s.level });
  if (!segs.length) return null;
  return (p: [number, number]): Level | null => {
    const kx = 111_320 * Math.cos(p[1] * Math.PI / 180), ky = 110_540;
    let best = Infinity, lv: Level | null = null;
    for (const s of segs) {
      const ax = (s.a[0] - p[0]) * kx, ay = (s.a[1] - p[1]) * ky, bx = (s.b[0] - p[0]) * kx, by = (s.b[1] - p[1]) * ky;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const u = L > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
      const d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d < best) { best = d; lv = s.level; }
    }
    return best <= 25 ? lv : null;
  };
}
