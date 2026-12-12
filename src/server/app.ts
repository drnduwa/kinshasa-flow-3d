/** HTTP API: probes in, street traffic and routes out. */
import crypto from 'node:crypto';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { inKinshasa, type Fix } from './geo.ts';
import { observationsFromMatch, type Osrm } from './osrm.ts';
import { PLACES, searchPlaces } from './places.ts';
import type { Box, Store } from './store.ts';
import { DemoTraffic, serveRoute, streetStates, toGeoJSON, type Mode } from './traffic.ts';
import { TripBuffer } from './trips.ts';
import { heightAt, type HeightGrid } from './heights.ts';
import { INCIDENT_KINDS, Incidents, type IncidentKind } from './incidents.ts';
import { streetReport, type Geocoder } from './streets.ts';
import type { Vehicle } from '../shared/traffic.ts';

export interface AppDeps { store: Store; osrm: Osrm | null; osrmFoot?: Osrm | null; salt: string; now?: () => number; logger?: boolean; demoTraffic?: boolean; webRoot?: string;
  heights?: HeightGrid | null; geocoder?: Geocoder | null; publicConfig?: { maptilerKey?: string; googleKey?: string } }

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

export function buildApp({ store, osrm, osrmFoot = null, salt, now = Date.now, logger = false, demoTraffic = false, webRoot, heights = null, publicConfig = {}, geocoder = null }: AppDeps) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024 });
  const trips = new TripBuffer(now);
  const demo = demoTraffic ? new DemoTraffic() : undefined;
  const incidents = new Incidents(store.db);
  const reportsBy = new Map<string, number[]>();   // per address: times of recent reports, to stop floods
  if (webRoot) void app.register(fastifyStatic, { root: webRoot });

  app.get('/api/health', async () => ({ ok: true, osrm: !!osrm, activeTrips: trips.size, demoTraffic, heights: !!heights }));

  /** Browser keys for optional map layers (satellite, Google 3D). Restrict them by website in each provider's console. */
  app.get('/api/config', async () => ({ maptilerKey: publicConfig.maptilerKey ?? null, googleKey: publicConfig.googleKey ?? null, heights: !!heights }));

  /** Heights (m) for building centres sent by the map: { pts: [[lng, lat], ...] } → { h: [...] }. */
  app.post<{ Body: { pts?: unknown } }>('/api/heights', async (req, reply) => {
    const pts = req.body?.pts;
    if (!Array.isArray(pts) || pts.length > 4000) return reply.code(400).send({ error: 'pts must be an array of up to 4000 [lng, lat]' });
    if (!heights) return { h: pts.map(() => 0) };
    return { h: pts.map(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? heightAt(heights, Number(p[0]), Number(p[1])) : 0) };
  });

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
    reply.header('cache-control', demo ? 'no-store' : 'public, max-age=30');
    return toGeoJSON(streetStates(store, box, now(), demo));
  });

  app.get<{ Querystring: { from?: string; to?: string; mode?: string } }>('/api/route', async (req, reply) => {
    const from = parseLatLng(req.query.from), to = parseLatLng(req.query.to);
    const mode: Mode = req.query.mode === 'moto' || req.query.mode === 'foot' ? req.query.mode : 'car';
    if (!from || !to) return reply.code(400).send({ error: 'from/to must be lat,lng in Kinshasa' });
    if (!osrm) return reply.code(503).send({ error: 'routing not configured (OSRM_URL)' });
    // Walking uses the foot router when one is set; otherwise the road route at walking pace.
    const footRouted = mode === 'foot' && !!osrmFoot;
    const res = footRouted ? await osrmFoot!.route(from, to) : await osrm.route(from, to);
    if (res.code !== 'Ok' || !res.routes?.length) return reply.code(404).send({ error: 'no route' });
    if (demo && mode !== 'foot') demo.paint(res.routes[0], now());
    const routes = res.routes.map(r => serveRoute(store, r, now(), demo, mode, footRouted)).sort((a, b) => a.trafficDurationS - b.trafficDurationS);
    return { routes, mode, footRouted };
  });

  // ───────── Street reports from drivers ─────────
  app.get<{ Querystring: { bbox?: string } }>('/api/incidents', async (req, reply) => {
    const box = parseBox(req.query.bbox); if (!box) return reply.code(400).send({ error: 'bbox=w,s,e,n' });
    return { incidents: incidents.inBox(box, now()) };
  });
  app.post<{ Body: { kind?: string; lat?: number; lng?: number } }>('/api/incidents', async (req, reply) => {
    const { kind, lat, lng } = req.body ?? {};
    if (!INCIDENT_KINDS.includes(kind as IncidentKind) || !Number.isFinite(lat) || !Number.isFinite(lng) || !inKinshasa({ lat: lat!, lng: lng! }))
      return reply.code(400).send({ error: 'kind and a lat/lng in Kinshasa' });
    const t = now(), recent = (reportsBy.get(req.ip) ?? []).filter(x => t - x < 10 * 60_000);
    if (recent.length >= 6) return reply.code(429).send({ error: 'too many reports, try again later' });
    reportsBy.set(req.ip, [...recent, t]);
    return { incident: incidents.add(kind as IncidentKind, lat!, lng!, t) };
  });
  app.post<{ Params: { id: string }; Body: { still?: boolean } }>('/api/incidents/:id/vote', async (req, reply) => {
    const r = incidents.vote(req.params.id, req.body?.still !== false, now());
    return r ? { incident: r } : reply.code(200).send({ incident: null });
  });

  // ───────── Street search and traffic report ─────────
  app.get<{ Querystring: { q?: string } }>('/api/streets', async (req, reply) => {
    const q = (req.query.q ?? '').trim();
    if (q.length < 3) return reply.code(400).send({ error: 'q: at least 3 letters' });
    if (!geocoder) return reply.code(503).send({ error: 'street search not configured (GEOCODER_URL)' });
    try { return { streets: await geocoder.search(q) }; }
    catch (e) { return reply.code(502).send({ error: (e as Error).message }); }
  });
  app.post<{ Body: { name?: string; cls?: string; geometry?: GeoJSON.LineString | GeoJSON.MultiLineString } }>('/api/street-report', async (req, reply) => {
    const g = req.body?.geometry;
    if (!g || (g.type !== 'LineString' && g.type !== 'MultiLineString')) return reply.code(400).send({ error: 'geometry' });
    const pts = (g.type === 'LineString' ? g.coordinates : g.coordinates.flat()) as [number, number][];
    if (!pts.length || pts.length > 5000) return reply.code(400).send({ error: 'geometry' });
    const box = { w: Math.min(...pts.map(p => p[0])) - 0.001, e: Math.max(...pts.map(p => p[0])) + 0.001, s: Math.min(...pts.map(p => p[1])) - 0.001, n: Math.max(...pts.map(p => p[1])) + 0.001 };
    const t = now();
    return { report: streetReport({ name: String(req.body?.name ?? ''), cls: String(req.body?.cls ?? ''), geometry: g }, streetStates(store, box, t, demo), incidents.inBox(box, t), demoTraffic, new Date(t)) };
  });

  app.get('/api/landmarks', async () => ({ places: PLACES.map(({ id, name, lat, lng }) => ({ id, name, lat, lng })) }));

  app.get<{ Querystring: { q?: string } }>('/api/places', async req => ({ places: searchPlaces(req.query.q ?? '') }));

  return app;
}
