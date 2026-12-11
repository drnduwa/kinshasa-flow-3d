/** HTTP API: probes in, street traffic and routes out. */
import crypto from 'node:crypto';
import Fastify from 'fastify';
import { inKinshasa, type Fix } from './geo.ts';
import { observationsFromMatch, type Osrm } from './osrm.ts';
import { searchPlaces } from './places.ts';
import type { Box, Store } from './store.ts';
import { serveRoute, streetStates, toGeoJSON } from './traffic.ts';
import { TripBuffer } from './trips.ts';
import type { Vehicle } from '../shared/traffic.ts';

export interface AppDeps { store: Store; osrm: Osrm | null; salt: string; now?: () => number; logger?: boolean }

/** Trip IDs are random per drive on the phone; the server only keeps a hash that changes daily. */
export function tripHash(salt: string, trip: string, nowMs: number) {
  const day = new Date(nowMs + 3_600_000).toISOString().slice(0, 10);
  return crypto.createHash('sha256').update(`${salt}:${day}:${trip}`).digest('hex').slice(0, 16);
}

function parseBox(q: string | undefined): Box | null {
  const v = (q ?? '').split(',').map(Number);
  if (v.length !== 4 || v.some(n => !Number.isFinite(n))) return null;
  const [w, s, e, n] = v;
  if (e <= w || n <= s || e - w > 1 || n - s > 1) return null;
  return { w, s, e, n };
}
function parseLatLng(q: string | undefined): [number, number] | null {
  const v = (q ?? '').split(',').map(Number);
  if (v.length !== 2 || v.some(n => !Number.isFinite(n))) return null;
  return inKinshasa({ lat: v[0], lng: v[1] }) ? [v[0], v[1]] : null;
}

export function buildApp({ store, osrm, salt, now = Date.now, logger = false }: AppDeps) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024 });
  const trips = new TripBuffer(now);

  app.get('/api/health', async () => ({ ok: true, osrm: !!osrm, activeTrips: trips.size }));

  app.post<{ Body: { trip?: string; vehicle?: string; points?: Fix[]; end?: boolean } }>('/api/probes', async (req, reply) => {
    const { trip, vehicle = 'car', points = [], end = false } = req.body ?? {};
    if (typeof trip !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(trip)) return reply.code(400).send({ error: 'trip' });
    if (vehicle !== 'car' && vehicle !== 'moto') return reply.code(400).send({ error: 'vehicle' });
    if (!Array.isArray(points) || points.length > 600) return reply.code(400).send({ error: 'points' });
    const key = tripHash(salt, trip, now());
    const batch = trips.add(key, points, end);
    let saved = 0;
    if (batch.length >= 2 && osrm) {
      try {
        const obs = observationsFromMatch(await osrm.match(batch), batch);
        store.add(obs, key, vehicle as Vehicle, batch.at(-1)!.t);
        saved = obs.length;
      } catch (e) {
        req.log.warn({ err: e }, 'map matching failed');
      }
    }
    return { received: points.length, segments: saved };
  });

  app.get<{ Querystring: { bbox?: string } }>('/api/traffic', async (req, reply) => {
    const box = parseBox(req.query.bbox);
    if (!box) return reply.code(400).send({ error: 'bbox' });
    reply.header('cache-control', 'public, max-age=30');
    return toGeoJSON(streetStates(store, box, now()));
  });

  app.get<{ Querystring: { from?: string; to?: string } }>('/api/route', async (req, reply) => {
    const from = parseLatLng(req.query.from), to = parseLatLng(req.query.to);
    if (!from || !to) return reply.code(400).send({ error: 'from/to must be lat,lng in Kinshasa' });
    if (!osrm) return reply.code(503).send({ error: 'routing not configured (OSRM_URL)' });
    const res = await osrm.route(from, to);
    if (res.code !== 'Ok' || !res.routes?.length) return reply.code(404).send({ error: 'no route' });
    const routes = res.routes.map(r => serveRoute(store, r, now())).sort((a, b) => a.trafficDurationS - b.trafficDurationS);
    return { routes };
  });

  app.get<{ Querystring: { q?: string } }>('/api/places', async req => ({ places: searchPlaces(req.query.q ?? '') }));

  return app;
}
