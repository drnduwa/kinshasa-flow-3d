/** Test helpers: a fake OSRM and synthetic drives along a straight street. */
import type { Fix } from './geo.ts';
import type { MatchResponse, Osrm, RouteResponse } from './osrm.ts';
import { metres } from './geo.ts';

const LAT = -4.33, LNG0 = 15.30;
const nodeAt = (lng: number) => Math.floor((lng - LNG0) / 0.0005);

/** A drive east along one street at `kmh`, a fix every 10 s, starting at `t0`. */
export function drive(kmh: number, km: number, t0: number): Fix[] {
  const stepM = (kmh / 3.6) * 10, n = Math.floor((km * 1000) / stepM);
  const dLng = stepM / 111_000;
  return Array.from({ length: n + 1 }, (_, i) => ({ lat: LAT, lng: LNG0 + i * dLng, t: t0 + i * 10_000, acc: 10 }));
}

/** Matches every fix onto the street; each leg gets the segment of the node grid it starts in. */
export const fakeOsrm: Osrm = {
  async match(points): Promise<MatchResponse> {
    const legs = points.slice(1).map((p, i) => {
      const a = points[i], d = metres(a, p), n0 = nodeAt(a.lng);
      return { distance: d, duration: d / 11.1, annotation: { nodes: [n0, n0 + 1], distance: [d], duration: [d / 11.1] } };
    });
    return {
      code: 'Ok',
      matchings: [{ distance: 0, duration: 0, legs, geometry: { coordinates: points.map(p => [p.lng, p.lat] as [number, number]) } }],
      tracepoints: points.map((_, i) => ({ matchings_index: 0, waypoint_index: i })),
    };
  },
  async route(from, to): Promise<RouteResponse> {
    const pts = drive(40, 1.2, 0);
    const res = await fakeOsrm.match(pts);
    const m = res.matchings![0];
    m.legs[0].steps = [{ distance: 1200, name: 'Boulevard Test', maneuver: { type: 'depart', location: [from[1], from[0]] } }];
    m.distance = 1200; m.duration = 108;
    return { code: 'Ok', routes: [m] };
  },
};
