/**
 * OSRM client: map matching (GPS trace → OpenStreetMap street segments) and routing.
 * OSRM is open source and runs on our own server with the Kinshasa OpenStreetMap extract.
 * For a small test, the public OSRM demo server (router.project-osrm.org) also works; its rules ask
 * for an identifying User-Agent, no heavy use and credit to OSRM and OpenStreetMap.
 */
import type { Fix } from './geo.ts';

export interface Annotation { nodes: number[]; distance: number[]; duration: number[] }
export interface OsrmLeg { distance: number; duration: number; annotation?: Annotation; steps?: OsrmStep[] }
export interface OsrmStep { distance: number; name: string; maneuver: { type: string; modifier?: string; location: [number, number] } }
export interface OsrmMatching { distance: number; duration: number; legs: OsrmLeg[]; geometry: { coordinates: Array<[number, number]> } }
export interface OsrmTracepoint { matchings_index: number; waypoint_index: number }
export interface MatchResponse { code: string; matchings?: OsrmMatching[]; tracepoints?: Array<OsrmTracepoint | null> }
export interface RouteResponse { code: string; routes?: OsrmMatching[] }

export interface Osrm {
  match(points: Fix[]): Promise<MatchResponse>;
  route(from: [number, number], to: [number, number]): Promise<RouteResponse>;
}

export function httpOsrm(baseUrl: string, timeoutMs = 8000): Osrm {
  const base = baseUrl.replace(/\/$/, '');
  const get = async (url: string) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'KinshasaFlow3D-test/0.1' } });
    const body = await res.json() as { code?: string };
    if (!res.ok && body.code !== 'NoMatch' && body.code !== 'NoRoute') throw new Error(`OSRM ${res.status} ${body.code ?? ''}`);
    return body;
  };
  return {
    async match(points) {
      const coords = points.map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
      const ts = points.map(p => Math.round(p.t / 1000)).join(';');
      const rad = points.map(p => Math.min(50, Math.max(15, Math.round(p.acc ?? 20)))).join(';');
      return await get(`${base}/match/v1/driving/${coords}?timestamps=${ts}&radiuses=${rad}&annotations=nodes,distance,duration&overview=full&geometries=geojson&tidy=true&gaps=split`) as MatchResponse;
    },
    async route(from, to) {
      const coords = `${from[1].toFixed(6)},${from[0].toFixed(6)};${to[1].toFixed(6)},${to[0].toFixed(6)}`;
      return await get(`${base}/route/v1/driving/${coords}?alternatives=true&steps=true&overview=full&geometries=geojson&annotations=nodes,distance,duration`) as RouteResponse;
    },
  };
}

/** A measured speed on one street segment (between two OpenStreetMap nodes). */
export interface Observation {
  seg: string;            // "<nodeA>-<nodeB>", direction of travel
  speedKmh: number;       // measured over the matched leg
  weight: number;         // metres of this segment covered
  profileKmh: number;     // OSRM's default speed for this segment
  a: [number, number];    // [lng, lat]
  b: [number, number];
}

const MAX_KMH = 130;

/**
 * Turn a map-matching answer into per-segment speeds.
 * Each leg runs between two matched GPS fixes, so its real speed is its length over the time between them.
 */
export function observationsFromMatch(res: MatchResponse, points: Fix[]): Observation[] {
  if (res.code !== 'Ok' || !res.matchings || !res.tracepoints) return [];
  const out: Observation[] = [];
  res.matchings.forEach((m, mi) => {
    // Input indices of this matching's waypoints, in order
    const idx: number[] = [];
    res.tracepoints!.forEach((tp, i) => { if (tp && tp.matchings_index === mi) idx[tp.waypoint_index] = i; });
    const coords = m.geometry.coordinates;
    const total = m.legs.reduce((n, l) => n + (l.annotation?.distance.length ?? 0), 0);
    const geometryOk = coords.length === total + 1;
    let offset = 0;
    m.legs.forEach((leg, j) => {
      const ann = leg.annotation;
      const i0 = idx[j], i1 = idx[j + 1];
      const n = ann?.distance.length ?? 0;
      if (ann && i0 !== undefined && i1 !== undefined) {
        const dt = (points[i1].t - points[i0].t) / 1000;
        const speed = dt > 0 ? (leg.distance / dt) * 3.6 : NaN;
        if (Number.isFinite(speed) && speed <= MAX_KMH && leg.distance > 0) {
          for (let k = 0; k < n; k++) {
            const d = ann.distance[k], du = ann.duration[k];
            if (d < 5 || ann.nodes[k] === ann.nodes[k + 1]) continue;
            out.push({
              seg: `${ann.nodes[k]}-${ann.nodes[k + 1]}`,
              speedKmh: Math.round(speed * 10) / 10,
              weight: d,
              profileKmh: du > 0 ? Math.round((d / du) * 3.6 * 10) / 10 : 40,
              a: geometryOk ? coords[offset + k] : [NaN, NaN],
              b: geometryOk ? coords[offset + k + 1] : [NaN, NaN],
            });
          }
        }
      }
      offset += n;
    });
  });
  return out;
}
