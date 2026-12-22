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
import { expandStreetWords, findStreets, streetReport, type Geocoder } from './streets.ts';
import { checkPlace, type CheckResult } from './check.ts';
import type { OldSite } from './original.ts';
import type { Vehicle } from '../shared/traffic.ts';
import { Community, ROOMS, type Room } from './community.ts';
import { cityLoad, kinClock, levelOfRatio } from '../shared/forecast.ts';
import { identity, type Caller } from './identity.ts';
import { isRealSale, maskPhone, newPaymentId, OPERATORS, PACKS, sqliteWallet, TOKENS, type Payment, type WalletStore } from './wallet.ts';
import type { AccountRemover } from './account.ts';
import { testProvider, type PaymentProvider } from './payments.ts';
import { googleLookup, type GoogleStretch, type GoogleTraffic } from './google-traffic.ts';
import { CORRIDORS, roadFeatures, type GoogleRoads } from './google-roads.ts';
import { NEARBY_KINDS, type GoogleExtras, type NearbyKind } from './google-extras.ts';
import { Persistence, type DocStore } from './persist.ts';
import { docsMedia, parseMedia, sqliteMedia, type MediaFile } from './media.ts';
import { hourOfWeek } from './geo.ts';
import { asksState, findDestination, geminiAnswer, localAnswer, nearestPlace, placeWords, type AssistantContext } from './assistant.ts';

declare module 'fastify' { interface FastifyInstance { persistence: Persistence | null } }

export interface AppDeps { store: Store; osrm: Osrm | null; osrmFoot?: Osrm | null; salt: string; now?: () => number; logger?: boolean; demoTraffic?: boolean; webRoot?: string;
  heights?: HeightGrid | null; geocoder?: Geocoder | null; wallet?: WalletStore; payments?: PaymentProvider; geminiKey?: string; publicBaseUrl?: string; google?: GoogleTraffic | null; roads?: GoogleRoads | null; extras?: GoogleExtras | null; docs?: DocStore | null; old?: OldSite | null; accounts?: AccountRemover | null; publicConfig?: { maptilerKey?: string; googleKey?: string; firebase?: Record<string, string> | null; phoneSignIn?: boolean; dataPrefix?: string } }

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

export function buildApp({ store, osrm, osrmFoot = null, salt, now = Date.now, logger = false, demoTraffic = false, webRoot, heights = null, publicConfig = {}, geocoder = null, wallet: walletIn, payments = testProvider, geminiKey, publicBaseUrl = '', google = null, roads = null, extras = null, docs = null, old = null, accounts = null }: AppDeps) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024 });
  const trips = new TripBuffer(now);
  const demo = demoTraffic ? new DemoTraffic() : undefined;
  const incidents = new Incidents(store.db);
  const reportsBy = new Map<string, number[]>();   // per address: times of recent reports, to stop floods
  const community = new Community(store.db, now());
  /** Keeps traffic data, reports and counters in Firestore when it is set up (see persist.ts). */
  const persistence = docs ? new Persistence(docs, { store, incidents, community }, { log: m => app.log.warn(m) }) : null;
  app.decorate('persistence', persistence);
  const media = docs ? docsMedia(docs) : sqliteMedia(store.db);
  const mediaBy = new Map<string, number[]>();   // per member: times of recent uploads
  const wallet = walletIn ?? sqliteWallet(store.db);
  const who = identity(community, publicConfig.firebase?.projectId ?? null);
  const guestUse = new Map<string, number[]>();   // per address: free uses without an account, per day
  /** A member pays `cost` tokens; a visitor without an account gets a few free uses a day. */
  async function charge(req: { headers: { authorization?: string }; ip: string }, what: 'route' | 'assistant', cost: number, guestPerDay: number):
    Promise<{ ok: true; caller: Caller | null; balance: number | null } | { ok: false; code: number; error: string; balance?: number }> {
    const caller = await who(req.headers.authorization);
    const t = now();
    if (!caller) {
      const k = `${what}:${req.ip}`, used = (guestUse.get(k) ?? []).filter(x => t - x < 86_400_000);
      if (used.length >= guestPerDay) return { ok: false, code: 401, error: 'signin' };
      guestUse.set(k, [...used, t]); return { ok: true, caller: null, balance: null };
    }
    const bal = await wallet.apply(caller.uid, -cost, what, null, t);
    if (bal === null) return { ok: false, code: 402, error: 'tokens', balance: await wallet.open(caller.uid, t) };
    community.count(`tokens:${what}`, t, cost);
    return { ok: true, caller, balance: bal };
  }
  const chatBy = new Map<string, number[]>();
  if (webRoot) void app.register(fastifyStatic, { root: webRoot });
  // The privacy policy's older address (App Store Connect links /privacy.html; the old site also had /privacy).
  app.get('/privacy', async (_req, reply) => reply.redirect('/privacy.html'));

  app.get('/api/health', async () => ({ ok: true, osrm: !!osrm, activeTrips: trips.size, demoTraffic, heights: !!heights }));

  /** Browser keys for optional map layers (satellite, Google 3D). Restrict them by website in each provider's console. */
  app.get('/api/config', async () => ({ maptilerKey: publicConfig.maptilerKey ?? null, googleKey: publicConfig.googleKey ?? null, heights: !!heights, firebase: publicConfig.firebase ?? null, phoneSignIn: !!(publicConfig.phoneSignIn && publicConfig.firebase), dataPrefix: publicConfig.dataPrefix ?? '', oldSite: !!old, demoTraffic,
    sources: { trips: true, reports: true, google: !!google?.status(now()).on, googleRoads: !!roads }, extras: !!extras?.on, streetView: !!extras?.streetViewOn }));
  /** Google's answer for a trip plus the main roads it sampled lately (free: already paid for). */
  const recentRoads = (t: number): GoogleStretch[] => { const sn = roads?.snapshot(); return sn && t - sn.at < 8 * 3_600_000 ? sn.stretches : []; };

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
    // Google's main roads first, members' trips after, so the map draws members' data on top.
    const fc = toGeoJSON(streetStates(store, box, now(), demo));
    return { ...fc, features: [...roadFeatures(roads?.snapshot() ?? null, box, now()), ...fc.features] };
  });

  app.get<{ Querystring: { from?: string; to?: string; mode?: string } }>('/api/route', async (req, reply) => {
    const from = parseLatLng(req.query.from), to = parseLatLng(req.query.to);
    const mode: Mode = req.query.mode === 'moto' || req.query.mode === 'foot' ? req.query.mode : 'car';
    if (!from || !to) return reply.code(400).send({ error: 'from/to must be lat,lng in Kinshasa' });
    if (!osrm) return reply.code(503).send({ error: 'routing not configured (OSRM_URL)' });
    const paid = await charge(req, 'route', TOKENS.cost.route, 6);
    if (!paid.ok) return reply.code(paid.code).send({ error: paid.error, balance: paid.balance });
    const refund = async () => { if (paid.caller) await wallet.apply(paid.caller.uid, TOKENS.cost.route, 'refund', null, now()); };
    // Walking uses the foot router when one is set; otherwise the road route at walking pace.
    const footRouted = mode === 'foot' && !!osrmFoot;
    let res;
    try { res = footRouted ? await osrmFoot!.route(from, to) : await osrm.route(from, to); } catch (e) { await refund(); throw e; }
    if (res.code !== 'Ok' || !res.routes?.length) { await refund(); return reply.code(404).send({ error: 'no route' }); }
    if (demo && mode !== 'foot') demo.paint(res.routes[0], now());
    community.count('route', now());
    // Google traffic, when it is set up, fills the streets members' trips don't cover right now (not for walking).
    const g = mode !== 'foot' && google ? googleLookup([...recentRoads(now()), ...(await google.along(from, to, now()) ?? [])]) : null;
    const routes = res.routes.map(r => withReports(serveRoute(store, r, now(), demo, mode, footRouted, g))).sort((a, b) => a.trafficDurationS - b.trafficDurationS);
    return { routes, mode, footRouted, balance: paid.balance, cost: paid.caller ? TOKENS.cost.route : 0 };
  });

  /** Count members' street reports within about 80 m of the route. */
  function withReports<R extends { coords: Array<[number, number]>; sources?: { reports: number } }>(r: R): R {
    if (!r.sources || !r.coords.length) return r;
    let w = 180, s = 90, e = -180, n = -90;
    for (const [x, y] of r.coords) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    const near = incidents.inBox({ w: w - 0.001, s: s - 0.001, e: e + 0.001, n: n + 0.001 }, now()).filter(i => {
      const kx = 111_320 * Math.cos(i.lat * Math.PI / 180), ky = 110_540;
      return r.coords.some(([x, y], k) => {
        const q = r.coords[k + 1] ?? [x, y];
        const ax = (x - i.lng) * kx, ay = (y - i.lat) * ky, dx = (q[0] - x) * kx, dy = (q[1] - y) * ky, L = dx * dx + dy * dy;
        const u = L > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
        return Math.hypot(ax + u * dx, ay + u * dy) < 80;
      });
    });
    r.sources.reports = near.length;
    return r;
  }

  // ───────── Street reports from drivers ─────────
  app.get<{ Querystring: { bbox?: string } }>('/api/incidents', async (req, reply) => {
    const box = parseBox(req.query.bbox); if (!box) return reply.code(400).send({ error: 'bbox=w,s,e,n' });
    return { incidents: incidents.inBox(box, now()) };
  });
  /** Who is voting or reporting: a member by account, a visitor by a daily hash of their address. */
  const voterOf = (caller: Caller | null, ip: string) => caller ? `m:${caller.uid}` : `g:${tripHash(salt, ip, now())}`;
  /** Whether the phone's own position (not the map's centre) puts the person within `m` metres of the report. */
  function atSpot(gps: unknown, lat: number, lng: number, m: number) {
    const g = gps as { lat?: number; lng?: number; acc?: number } | null | undefined;
    if (!g || !Number.isFinite(g.lat) || !Number.isFinite(g.lng)) return false;
    if (Number.isFinite(g.acc) && g.acc! > 250) return false;
    return Math.hypot((g.lng! - lng) * 111_320 * Math.cos(lat * Math.PI / 180), (g.lat! - lat) * 110_540) <= m;
  }
  /** Pay a report's reward when its rule is met (see Incidents.reward). */
  async function payReport(id: string, t: number) {
    const who = incidents.reward(id, t, TOKENS.earn.reportsPerDay);
    if (who) await wallet.apply(who.uid, TOKENS.earn.report, 'report', `report:${id}`, t);
  }
  app.post<{ Body: { kind?: string; lat?: number; lng?: number; gps?: { lat?: number; lng?: number; acc?: number } } }>('/api/incidents', async (req, reply) => {
    const { kind, lat, lng } = req.body ?? {};
    if (!INCIDENT_KINDS.includes(kind as IncidentKind) || !Number.isFinite(lat) || !Number.isFinite(lng) || !inKinshasa({ lat: lat!, lng: lng! }))
      return reply.code(400).send({ error: 'kind and a lat/lng in Kinshasa' });
    const t = now(), recent = (reportsBy.get(req.ip) ?? []).filter(x => t - x < 10 * 60_000);
    if (recent.length >= 6) return reply.code(429).send({ error: 'too many reports, try again later' });
    reportsBy.set(req.ip, [...recent, t]);
    community.count('report', t); community.count(`report:${kind}`, t);
    const caller = await who(req.headers.authorization);
    const near = atSpot(req.body?.gps, lat!, lng!, 300);
    const incident = incidents.add(kind as IncidentKind, lat!, lng!, t, { voter: voterOf(caller, req.ip), uid: caller?.uid ?? null, near });
    // Tokens come later: once another member at the spot confirms the report (see payReport).
    let reward: 'pending' | 'confirmed-other' | 'not-at-spot' | 'limit' | 'guest' = 'pending';
    if (incident.merged) { reward = 'confirmed-other'; await payReport(incident.id, t); }
    else if (!caller) reward = 'guest';
    else if (!near) { reward = 'not-at-spot'; incidents.reward(incident.id, t, TOKENS.earn.reportsPerDay); }
    else if (incidents.rewardedToday(caller.uid, t) >= TOKENS.earn.reportsPerDay) reward = 'limit';
    const balance = caller ? await wallet.open(caller.uid, t) : null;
    return { incident, earned: 0, pending: reward === 'pending' ? TOKENS.earn.report : 0, reward, balance };
  });
  app.post<{ Params: { id: string }; Body: { still?: boolean; gps?: { lat?: number; lng?: number; acc?: number } } }>('/api/incidents/:id/vote', async (req, reply) => {
    const t = now(), caller = await who(req.headers.authorization), still = req.body?.still !== false;
    const before = incidents.byId(req.params.id);
    const near = before ? atSpot(req.body?.gps, before.lat, before.lng, 500) : false;
    const r = incidents.vote(req.params.id, still, t, { voter: voterOf(caller, req.ip), near });
    await payReport(req.params.id, t);
    return r ? { incident: r } : reply.code(200).send({ incident: null });
  });

  // ───────── Street search and traffic report ─────────
  app.get<{ Querystring: { q?: string } }>('/api/streets', async (req, reply) => {
    const q = (req.query.q ?? '').trim();
    if (q.length < 3) return reply.code(400).send({ error: 'q: at least 3 letters' });
    if (!geocoder && !extras?.on) return reply.code(503).send({ error: 'street search not configured (GEOCODER_URL)' });
    return findStreets(q, geocoder, { places: searchPlaces, google: extras ? x => extras.geocode(x, now()) : undefined, log: m => app.log.warn(m) });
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

  // ───────── Members (used when Firebase is not configured) ─────────
  const bearer = (h: string | undefined) => (h ?? '').startsWith('Bearer ') ? h!.slice(7) : undefined;
  const signupsBy = new Map<string, number[]>();
  app.post<{ Body: Record<string, unknown> }>('/api/auth/signup', async (req, reply) => {
    const t = now(), recent = (signupsBy.get(req.ip) ?? []).filter(x => t - x < 3_600_000);
    if (recent.length >= 10) return reply.code(429).send({ error: 'too_many' });
    const r = community.signup(req.body ?? {}, t);
    if ('error' in r) return reply.code(r.error === 'exists' ? 409 : 400).send(r);
    signupsBy.set(req.ip, [...recent, t]);
    return r;
  });
  app.post<{ Body: { email?: string; password?: string } }>('/api/auth/login', async (req, reply) => {
    const r = community.login(req.body?.email, req.body?.password, now());
    return r ?? reply.code(401).send({ error: 'credentials' });
  });
  app.get('/api/me', async (req, reply) => {
    const m = community.me(bearer(req.headers.authorization));
    return m ? { member: m } : reply.code(401).send({ error: 'signin' });
  });
  app.post('/api/auth/logout', async req => { community.logout(bearer(req.headers.authorization)); return { ok: true }; });

  // ───────── Chat between members, by commune ─────────
  app.get<{ Querystring: { room?: string; after?: string } }>('/api/chat', async (req, reply) => {
    const room = req.query.room ?? 'kinshasa';
    if (!ROOMS.includes(room as Room)) return reply.code(400).send({ error: 'room' });
    return { room, messages: community.messages(room, Number(req.query.after) || 0) };
  });
  app.post<{ Body: { room?: string; text?: string; media?: { id?: string; kind?: string; durS?: number } } }>('/api/chat', async (req, reply) => {
    const m = community.me(bearer(req.headers.authorization));
    if (!m) return reply.code(401).send({ error: 'signin' });
    const room = req.body?.room ?? 'kinshasa', text = String(req.body?.text ?? '').trim();
    const md = req.body?.media, mediaRef = md && typeof md.id === 'string' && (md.kind === 'image' || md.kind === 'voice')
      ? { id: md.id.slice(0, 20), kind: md.kind as 'image' | 'voice', durS: Number.isFinite(md.durS) ? Math.round(md.durS!) : null } : null;
    if (!ROOMS.includes(room as Room) || !text) return reply.code(400).send({ error: 'room and text' });
    const t = now(), recent = (chatBy.get(m.id) ?? []).filter(x => t - x < 60_000);
    if (recent.length >= 12) return reply.code(429).send({ error: 'too_many' });
    chatBy.set(m.id, [...recent, t]);
    return { message: community.post(room as Room, m, text, t, mediaRef) };
  });
  // ───────── Google extras: Street View photos, places nearby, address search, weather and air (capped, cached) ─────────
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  app.get<{ Querystring: { lat?: string; lng?: string } }>('/api/streetview.jpg', async (req, reply) => {
    const lat = num(req.query.lat), lng = num(req.query.lng);
    const ph = extras && Number.isFinite(lat) && Number.isFinite(lng) ? await extras.streetView(lat, lng, now()) : null;
    if (!ph) return reply.code(404).header('cache-control', 'public, max-age=3600').send();
    return reply.header('cache-control', 'public, max-age=604800').header('x-photo-date', ph.date ?? '').type(ph.mime).send(ph.data);
  });
  app.get<{ Querystring: { lat?: string; lng?: string; kind?: string } }>('/api/nearby', async (req, reply) => {
    const lat = num(req.query.lat), lng = num(req.query.lng), kind = String(req.query.kind ?? '') as NearbyKind;
    if (!(kind in NEARBY_KINDS) || !Number.isFinite(lat) || !Number.isFinite(lng)) return reply.code(400).send({ error: 'kind, lat, lng' });
    const places = extras ? await extras.nearby(kind, lat, lng, now()) : null;
    reply.header('cache-control', 'public, max-age=600');
    return { places: places ?? [], available: places !== null };
  });
  app.get<{ Querystring: { q?: string } }>('/api/geocode', async (req, reply) => {
    const hits = extras ? await extras.geocode(String(req.query.q ?? ''), now()) : null;
    reply.header('cache-control', 'public, max-age=3600');
    return { results: hits ?? [] };
  });
  app.get('/api/weather', async (_req, reply) => {
    const t = now(), [weather, air] = extras ? await Promise.all([extras.weather(t), extras.air(t)]) : [null, null];
    reply.header('cache-control', 'public, max-age=120');
    return { weather, air, source: weather ? 'google' : null };
  });

  // ───────── Pictures and voice notes in chat (members only) ─────────
  app.post<{ Body: { kind?: string; data?: string; durS?: number } }>('/api/media', { bodyLimit: 1_200_000 }, async (req, reply) => {
    const caller = await who(req.headers.authorization);
    if (!caller) return reply.code(401).send({ error: 'signin' });
    const t = now(), recent = (mediaBy.get(caller.uid) ?? []).filter(x => t - x < 3_600_000);
    if (recent.length >= 30) return reply.code(429).send({ error: 'too_many' });
    const f = parseMedia(req.body?.kind, req.body?.data, req.body?.durS, caller.uid, t);
    if ('error' in f) return reply.code(400).send(f);
    await media.save(f);
    mediaBy.set(caller.uid, [...recent, t]);
    community.count(f.kind === 'image' ? 'chat:image' : 'chat:voice', t);
    return { media: { id: f.id, kind: f.kind, durS: f.durS } };
  });
  app.get<{ Params: { id: string } }>('/api/media/:id', async (req, reply) => {
    if (!/^[A-Za-z0-9_-]{8,20}$/.test(req.params.id)) return reply.code(404).send();
    const f: MediaFile | null = await media.get(req.params.id);
    if (!f) return reply.code(404).send();
    const buf = Buffer.from(f.data, 'base64');
    reply.header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').type(f.mime);
    // Voice notes are played by the audio player, which asks for byte ranges on some phones.
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (range && f.kind === 'voice') {
      const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
      if (start > end || start >= buf.length) return reply.code(416).header('content-range', `bytes */${buf.length}`).send();
      return reply.code(206).header('accept-ranges', 'bytes').header('content-range', `bytes ${start}-${end}/${buf.length}`).send(buf.subarray(start, end + 1));
    }
    return reply.header('accept-ranges', 'bytes').send(buf);
  });

  // ───────── Chat reports (App Store guideline 1.2) ─────────
  // A member reports a message; it is kept for Kinshasa Flow to review (Firestore "chat_reports" with Firebase, else SQLite).
  store.db.exec('CREATE TABLE IF NOT EXISTS chat_reports (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  const chatReportsBy = new Map<string, number[]>();
  app.post<{ Body: { room?: string; messageId?: string; userId?: string; name?: string; text?: string; reason?: string } }>('/api/chat/report', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    const b = req.body ?? {}, t = now(), recent = (chatReportsBy.get(c.uid) ?? []).filter(x => t - x < 3_600_000);
    if (recent.length >= 30) return reply.code(429).send({ error: 'too_many' });
    chatReportsBy.set(c.uid, [...recent, t]);
    const s = (v: unknown, n: number) => String(v ?? '').slice(0, n);
    const r = { at: t, by: c.uid, room: s(b.room, 30), messageId: s(b.messageId, 80), userId: s(b.userId, 128), name: s(b.name, 60), text: s(b.text, 500), reason: s(b.reason, 40), status: 'open' };
    const id = `${t.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    if (docs) await docs.write([{ col: 'chat_reports', id, data: r }]);
    else store.db.prepare('INSERT INTO chat_reports (id, data) VALUES (?, ?)').run(id, JSON.stringify(r));
    req.log.warn(`Chat report ${id}: message ${r.messageId} in ${r.room}`);
    return { ok: true };
  });

  /** Counts done by apps that sign in with Firebase, so the dashboard still sees their activity. */
  app.post<{ Body: { what?: string } }>('/api/count', async (req, reply) => {
    const what = req.body?.what;
    if (what !== 'signup' && what !== 'message' && what !== 'login') return reply.code(400).send({ error: 'what' });
    community.count(what, now()); return { ok: true };
  });

  // ───────── The original site's members ─────────
  /** Everyone with an account on the original project (both apps share it). */
  app.get('/api/members', async (_req, reply) => {
    const n = old ? await old.members(now()) : null;
    return n == null ? reply.code(404).send({ error: 'none' }) : { members: n };
  });
  /** What a member had on the old site, and what it is worth here. */
  app.get('/api/oldsite/account', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    if (!old || c.kind !== 'firebase') return { account: null };
    const a = await old.account(c.uid.slice(3), now());
    return { account: a, worth: a ? old.worth(a) : 0, carry: old.rules ? { move: old.rules.move } : null };
  });
  app.post('/api/oldsite/carry', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    if (!old || c.kind !== 'firebase') return reply.code(404).send({ error: 'none' });
    const r = await old.carry(c.uid.slice(3), c.uid, wallet, now());
    return 'error' in r ? reply.code(r.error === 'off' ? 403 : 409).send(r) : r;
  });

  // ───────── Token wallet ─────────
  app.get('/api/wallet', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    const t = now();
    return { balance: await wallet.open(c.uid, t), history: await wallet.history(c.uid), packs: PACKS, operators: OPERATORS, tokens: TOKENS,
      provider: payments.id, live: payments.live, store: wallet.kind };
  });
  // The page the member paid from, so they come back to the same address (the app's own address or kinshasaflow.online).
  const returnBases = new Set([publicBaseUrl, 'https://kinshasaflow.online', 'https://www.kinshasaflow.online', ...String(process.env.PUBLIC_ORIGINS ?? '').split(',')].map(x => x.trim()).filter(Boolean));
  const returnBase = (origin?: string) => (origin && returnBases.has(origin) ? origin : publicBaseUrl);
  app.post<{ Body: { pack?: string; operator?: string; phone?: string; origin?: string } }>('/api/wallet/checkout', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    const pack = PACKS.find(p => p.id === req.body?.pack), op = OPERATORS.find(o => o === req.body?.operator);
    const phone = String(req.body?.phone ?? '').replace(/[^\d+]/g, '');
    if (!pack || !op || phone.replace(/\D/g, '').length < 9) return reply.code(400).send({ error: 'pack, operator and phone' });
    const t = now();
    const p: Payment = { id: newPaymentId(), uid: c.uid, pack: pack.id, tokens: pack.tokens, amount: pack.price, currency: pack.currency, operator: op,
      phone: maskPhone(phone), status: 'pending', provider: payments.id, live: payments.live, createdAt: t, updatedAt: t };
    await wallet.savePayment(p);
    try {
      const r = await payments.start({ ...p, phone }, `${returnBase(req.body?.origin)}/app.html?pay=${p.id}`);
      return { payment: p, checkoutUrl: r.checkoutUrl, test: payments.id === 'test' };
    } catch (e) {
      await wallet.savePayment({ ...p, status: 'failed', updatedAt: now() });
      req.log.warn({ err: e }, 'payment start failed');
      return reply.code(502).send({ error: 'provider' });
    }
  });
  /** The member comes back from the payment page. With session_id, the server asks OPTGateway for the real status:
   *  the address the member came back on proves nothing by itself. */
  app.get<{ Params: { id: string }; Querystring: { session_id?: string } }>('/api/wallet/payment/:id', async (req, reply) => {
    const c = await who(req.headers.authorization); let p = await wallet.payment(req.params.id);
    if (!c || !p || p.uid !== c.uid) return reply.code(404).send({ error: 'payment' });
    const sid = String(req.query.session_id ?? '');
    if (p.status === 'pending' && p.provider === 'optgateway' && sid && payments.retrieve) {
      try {
        const s = await payments.retrieve(sid);
        if (s && s.id === p.id && s.state !== 'pending') {
          if (s.state === 'paid' && (s.amount !== p.amount || s.currency !== p.currency)) req.log.warn({ s, p }, 'payment amount mismatch');
          else p = await settle(p.id, s.state === 'paid') ?? p;
        }
      } catch (e) { req.log.warn({ err: e }, 'payment status check failed'); }
    }
    return { payment: p, balance: await wallet.open(c.uid, now()) };
  });
  async function settle(id: string, paid: boolean) {
    const p = await wallet.payment(id); if (!p || p.status !== 'pending') return p;
    const t = now(), done: Payment = { ...p, status: paid ? 'paid' : 'failed', updatedAt: t };
    if (paid) { await wallet.apply(p.uid, p.tokens, `buy:${p.pack}`, `pay:${p.id}`, t); community.count('tokens:sold', t, p.tokens); community.count('revenue:CDF', t, p.amount); }
    await wallet.savePayment(done);
    return done;
  }
  /** Test checkout only: the member approves or declines the imitation mobile-money request. No money moves. */
  app.post<{ Params: { id: string }; Body: { approve?: boolean } }>('/api/wallet/test-pay/:id', async (req, reply) => {
    const c = await who(req.headers.authorization), p = await wallet.payment(req.params.id);
    if (!c || !p || p.uid !== c.uid || p.provider !== 'test') return reply.code(404).send({ error: 'payment' });
    const done = await settle(p.id, req.body?.approve !== false);
    return { payment: done, balance: await wallet.open(c.uid, now()) };
  });
  // The provider signs the raw body, so this route reads it as text.
  void app.register(async sub => {
    sub.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    sub.post('/api/wallet/webhook/optgateway', async (req, reply) => {
      if (!payments.webhook) return reply.code(404).send({ error: 'not configured' });
      const ev = payments.webhook(String(req.body ?? ''), req.headers, now());
      if (!ev) return reply.code(400).send({ error: 'signature' });
      // Answer 2xx to every signed event, or OPTGateway sends it again for hours.
      if ('ignore' in ev || ev.state === 'pending') return { ok: true, ignored: true };
      const p = await wallet.payment(ev.id);
      if (!p || p.provider !== 'optgateway') return { ok: true, ignored: true };
      if (ev.state === 'paid' && (ev.amount !== p.amount || ev.currency !== p.currency)) { req.log.warn({ ev, p }, 'amount mismatch'); return { ok: true, ignored: true }; }
      await settle(p.id, ev.state === 'paid');
      return { ok: true };
    });
  });

  // ───────── Profile pictures ─────────
  // A small JPEG, PNG or WebP made on the phone (about 256 px), kept with the member's wallet data.
  const photoCache = new Map<string, string | null>();
  app.post<{ Body: { data?: string } }>('/api/me/photo', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    const data = String(req.body?.data ?? '');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 300_000) return reply.code(400).send({ error: 'photo' });
    await wallet.setPhoto(c.uid, data); photoCache.set(c.uid, data);
    return { ok: true, url: `/api/photo/${encodeURIComponent(c.uid)}?v=${now()}` };
  });
  app.delete('/api/me/photo', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    await wallet.setPhoto(c.uid, null); photoCache.set(c.uid, null);
    return { ok: true };
  });
  // ───────── Account deletion (App Store guideline 5.1.1(v)) ─────────
  // Removes the member's tokens, history, photo and profile, and their sign-in account. Payment records stay for the accounts.
  app.delete('/api/me', async (req, reply) => {
    const c = await who(req.headers.authorization);
    if (!c) return reply.code(401).send({ error: 'signin' });
    await wallet.forget(c.uid); photoCache.delete(c.uid);
    if (c.kind === 'local') { community.remove(c.uid.slice('local:'.length)); return { ok: true, auth: true }; }
    let auth = false;
    if (accounts) {
      try { auth = (await accounts.remove(c.uid.slice('fb:'.length))).auth; }
      catch (e) { req.log.warn(`Account deletion: ${(e as Error).message}`); }
    }
    return { ok: true, auth };
  });
  app.get<{ Params: { uid: string } }>('/api/photo/:uid', async (req, reply) => {
    const uid = req.params.uid.slice(0, 200);
    let data = photoCache.get(uid);
    if (data === undefined) { data = await wallet.photo(uid); photoCache.set(uid, data); }
    if (!data) return reply.code(404).header('cache-control', 'public, max-age=60').send({ error: 'photo' });
    const m = data.match(/^data:(image\/[a-z]+);base64,(.+)$/)!;
    return reply.header('content-type', m[1]).header('cache-control', 'public, max-age=60').send(Buffer.from(m[2], 'base64'));
  });

  // ───────── Who is online ─────────
  // Each open app says it is here every 30 s; a phone counts as online for 75 s after its last word. Real counts only.
  const here = new Map<string, { room: string; at: number }>();
  app.post<{ Body: { id?: string; room?: string } }>('/api/presence', async req => {
    const t = now(), id = String(req.body?.id ?? '').slice(0, 40), room = String(req.body?.room ?? '');
    if (/^[A-Za-z0-9_-]{8,40}$/.test(id)) here.set(id, { room: (ROOMS as readonly string[]).includes(room) ? room : '', at: t });
    const rooms: Record<string, number> = {}; let online = 0;
    for (const [k, v] of here) {
      if (t - v.at > 75_000) { here.delete(k); continue; }
      online++; if (v.room) rooms[v.room] = (rooms[v.room] ?? 0) + 1;
    }
    return { online, rooms };
  });

  // ───────── Notifications ─────────
  // Built from what the app already knows: jams now, fresh reports, and for members their token movements.
  app.get('/api/notifications', async req => {
    const t = now(), s = stats(t), c = await who(req.headers.authorization), items: Array<{ id: string; kind: string; at: number; title: string; body?: string; lat?: number; lng?: number }> = [];
    const hour = t - (t % 3_600_000);
    for (const h of s.hotspots.filter(h => h.level === 'bloque').slice(0, 3))
      items.push({ id: `jam:${h.id}:${hour}`, kind: 'jam', at: hour, title: h.name, body: `${Math.round(h.ratio * 100)}`, lat: h.lat, lng: h.lng });
    for (const i of s.reports.latest.filter(i => t - i.createdAt < 3 * 3_600_000))
      items.push({ id: `report:${i.id}`, kind: `report:${i.kind}`, at: i.createdAt, title: nearestPlace(i.lat, i.lng), lat: i.lat, lng: i.lng });
    if (c) for (const l of (await wallet.history(c.uid, 10)).filter(l => /^(buy|welcome|report)/.test(l.reason)))
      items.push({ id: `wallet:${l.at}:${l.reason}`, kind: `wallet:${l.reason.split(':')[0]}`, at: l.at, title: String(l.delta) });
    items.sort((a, b) => b.at - a.at);
    return { items: items.slice(0, 25), at: t };
  });

  // ───────── Vérifier trafic: one place or street, now ─────────
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const STOP = /^(avenue|av|ave|boulevard|bd|route|rue|rond|point|pont|place|de|du|des|la|le|les|kinshasa|trafic|traffic|na|ya)$/;
  const keyWords = (x: string) => fold(x).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.test(w));
  interface Spot { name: string; lat: number; lng: number; id?: string; box?: [[number, number], [number, number]] }
  /** What a person typed, as a place: a landmark, one of the main roads, then Google's address search. */
  async function resolvePlace(q: string, t: number): Promise<Spot | null> {
    const words = keyWords(q); if (!words.length) return null;
    const road = /\b(avenue|av|ave|boulevard|bd|route|rue|chauss)/i.test(q);
    const landmark = (): Spot | null => {
      const lm = searchPlaces(q, 1)[0] ?? PLACES.find(p => words.every(w => keyWords(`${p.name} ${p.keywords.join(' ')}`).some(k => k.startsWith(w))));
      return lm ? { name: lm.name, lat: lm.lat, lng: lm.lng, id: lm.id } : null;
    };
    const corridor = (): Spot | null => {
      const c = CORRIDORS.find(c => words.every(w => keyWords(c.name).some(k => k.startsWith(w))));
      return c ? { name: c.name, lat: (c.from[0] + c.to[0]) / 2, lng: (c.from[1] + c.to[1]) / 2, box: [c.from, c.to] } : null;
    };
    const address = async (): Promise<Spot | null> => {
      const hits = extras ? (await extras.geocode(expandStreetWords(q), t).catch(() => null)) ?? [] : [];
      const h = hits.find(x => !/^[23456789CFGHJMPQRVWX]{4,8}\+/i.test(x.name)); if (!h) return null;
      const g = h.name.replace(/,\s*Kinshasa$/i, '').replace(/^Ave\b\.?/i, 'Avenue').replace(/^Av\.\s/i, 'Avenue ').replace(/^Bd\b\.?/i, 'Boulevard');
      // Google may know the street by a newer name (Huileries is now Avenue de la Démocratie): keep the name people typed too.
      const typed = expandStreetWords(q).replace(/^\w/, c => c.toUpperCase());
      const same = words.every(w => keyWords(g).some(k => k.startsWith(w)));
      return { name: same ? g : `${typed} (${g})`, lat: h.lat, lng: h.lng, box: h.box };
    };
    // A street name looks for the main roads and Google first; a landmark's name for the landmark first.
    return road ? corridor() ?? (await address()) ?? landmark() : landmark() ?? corridor() ?? (await address());
  }
  const PLACE_FACTOR: Record<string, number> = { 'limete-echangeur': 1.35, 'lumumba-pascal': 1.25, 'kalamu-victoire': 1.2, 'matadi-upn': 1.15, 'bypass-triangle': 1.05, 'universite-pontgabu': 1.1, 'kintambo-magasin': 1.0, 'mandela-30juin': 0.85, 'ndjili-aeroport': 0.8 };
  const checked = new Map<string, { at: number; v: CheckResult }>();
  async function checkSpot(spot: Spot, t: number): Promise<CheckResult> {
    const key = `${spot.lat.toFixed(4)},${spot.lng.toFixed(4)}`, hit = checked.get(key);
    if (hit && t - hit.at < 90_000) return { ...hit.v, name: spot.name };
    const d = 0.004, box = { w: spot.lng - d, e: spot.lng + d, s: spot.lat - d, n: spot.lat + d };
    const states = streetStates(store, box, t);
    const readings: Array<{ stretches: GoogleStretch[]; at: number }> = [];
    const snap = roads?.snapshot(); if (snap) readings.push({ stretches: snap.stretches, at: snap.at });
    // No member driving there just now: one Google reading along the street (its extent when known, else about 900 m
    // across the spot), cached 15 minutes and taken from the routes' share of the daily cap.
    const liveHere = states.some(s => s.source === 'live' && Math.abs(s.coords[0][0] - spot.lng) < 0.0025 && Math.abs(s.coords[0][1] - spot.lat) < 0.0025);
    if (google && !liveHere) {
      const ends: [[number, number], [number, number]] = spot.box ?? [[spot.lat, spot.lng - 0.004], [spot.lat, spot.lng + 0.004]];
      const g = await google.along(ends[0], ends[1], t).catch(() => null);
      if (g?.length) readings.push({ stretches: g, at: t });
    }
    const v = checkPlace({ name: spot.name, lat: spot.lat, lng: spot.lng, area: nearestPlace(spot.lat, spot.lng) },
      { states, google: readings, incidents: incidents.inBox({ w: box.w - d, e: box.e + d, s: box.s - d, n: box.n + d }, t), cityLoad: stats(t).congestion / 100,
        placeFactor: spot.id ? PLACE_FACTOR[spot.id] : undefined, now: t });
    checked.set(key, { at: t, v }); if (checked.size > 500) checked.delete(checked.keys().next().value!);
    return v;
  }
  app.get<{ Querystring: { q?: string; lat?: string; lng?: string; name?: string } }>('/api/check', async (req, reply) => {
    const t = now(), lat = Number(req.query.lat), lng = Number(req.query.lng);
    let spot: Spot | null = null;
    if (Number.isFinite(lat) && Number.isFinite(lng) && inKinshasa({ lat, lng })) spot = { name: String(req.query.name ?? '').slice(0, 80) || nearestPlace(lat, lng), lat, lng };
    else {
      const q = String(req.query.q ?? '').trim().slice(0, 120);
      if (q.length < 3) return reply.code(400).send({ error: 'q' });
      spot = await resolvePlace(q, t);
    }
    if (!spot) return reply.code(404).send({ error: 'notfound' });
    reply.header('cache-control', 'no-store');
    return { check: await checkSpot(spot, t) };
  });

  // ───────── K-Flow AI assistant ─────────
  app.post<{ Body: { q?: string; lang?: string; lat?: number; lng?: number; mode?: string; flash?: boolean } }>('/api/assistant', async (req, reply) => {
    const q = String(req.body?.q ?? '').trim().slice(0, 500), flash = req.body?.flash === true;
    if (!q && !flash) return reply.code(400).send({ error: 'q' });
    const paid = await charge(req, 'assistant', TOKENS.cost.assistant, 4);
    if (!paid.ok) return reply.code(paid.code).send({ error: paid.error, balance: paid.balance });
    const lang = req.body?.lang === 'fr' ? 'fr' : 'ln', t = now(), c = kinClock(new Date(t));
    const at = Number.isFinite(req.body?.lat) && Number.isFinite(req.body?.lng) && inKinshasa({ lat: req.body!.lat!, lng: req.body!.lng! })
      ? { lat: req.body!.lat!, lng: req.body!.lng! } : { lat: -4.3125, lng: 15.3045 };
    const s = stats(t);
    const ctx: AssistantContext = {
      lang, flash, time: `${Math.floor(c.min / 60)} h ${String(c.min % 60).padStart(2, '0')}`, congestion: s.congestion,
      hotspots: s.hotspots.map(h => ({ name: h.name, level: h.level, ratio: h.ratio })),
      reports: s.reports.latest.map(i => ({ kind: i.kind, minutesAgo: Math.round((t - i.createdAt) / 60_000), near: nearestPlace(i.lat, i.lng) })),
      from: nearestPlace(at.lat, at.lng), route: null,
    };
    // "Comment est le trafic à … ?": that place's state, measured where the app can, instead of a route there.
    if (!flash && asksState(q)) {
      const words = placeWords(q), lm = findDestination(q);
      const spot = (words ? await resolvePlace(words, t) : null) ?? (lm ? { name: lm.name, lat: lm.lat, lng: lm.lng, id: PLACES.find(p => p.name === lm.name)?.id } : null);
      if (spot) {
        const k = await checkSpot(spot, t);
        ctx.place = { name: k.name, area: k.area, level: k.level, source: k.source, ageMin: k.ageMin, confidence: k.confidence, speedKmh: k.speedKmh,
          delayMinPerKm: k.delayMinPerKm, trips: k.trips, reports: k.reports, forecast: k.forecast };
        const ai = await geminiAnswer(q, ctx, geminiKey);
        community.count('assistant', t);
        return { answer: ai ?? localAnswer(q, ctx), engine: ai ? 'gemini' : 'k-flow', route: null, check: k, balance: paid.balance, cost: paid.caller ? TOKENS.cost.assistant : 0 };
      }
    }
    const dest = flash ? null : findDestination(q);
    let route: { name: string; lat: number; lng: number } | null = null;
    if (dest && osrm) try {
      const mode: Mode = req.body?.mode === 'moto' || req.body?.mode === 'foot' ? req.body.mode : 'car';
      const res = mode === 'foot' && osrmFoot ? await osrmFoot.route([at.lat, at.lng], [dest.lat, dest.lng]) : await osrm.route([at.lat, at.lng], [dest.lat, dest.lng]);
      if (res.code === 'Ok' && res.routes?.length) {
        const g = mode !== 'foot' && google ? googleLookup([...recentRoads(t), ...(await google.along([at.lat, at.lng], [dest.lat, dest.lng], t) ?? [])]) : null;
        const r = serveRoute(store, res.routes[0], t, demo, mode, mode === 'foot' && !!osrmFoot, g);
        ctx.route = { to: dest.name, minutes: Math.round(r.trafficDurationS / 60), delayMin: Math.max(0, Math.round((r.trafficDurationS - r.durationS) / 60)),
          km: Math.round(r.distanceM / 100) / 10, jams: r.spans.filter(x => x.level === 'bouchon' || x.level === 'bloque').length };
        route = dest;
      }
    } catch (e) { req.log.warn({ err: e }, 'assistant route failed'); }
    if (dest && !route) { ctx.to = dest.name; route = dest; }   // the map works the route out itself
    const ai = await geminiAnswer(q || 'flash', ctx, geminiKey);
    community.count('assistant', t);
    return { answer: ai ?? localAnswer(q, ctx), engine: ai ? 'gemini' : 'k-flow', route, balance: paid.balance, cost: paid.caller ? TOKENS.cost.assistant : 0 };
  });

  // ───────── Numbers for the dashboard ─────────
  app.get('/api/stats', async () => stats(now()));
  /** How the app makes money today: real token sales (totals only), and what members do that tokens pay for. */
  app.get('/api/business', async (_req, reply) => {
    reply.header('cache-control', 'public, max-age=30');
    const all = await wallet.paidPayments();
    const real = all.filter(isRealSale), tests = all.filter(p => !isRealSale(p));
    const byPack = PACKS.map(k => ({ pack: k.id, name: k.name, tokens: k.tokens, price: k.price, currency: k.currency,
      sold: real.filter(p => p.pack === k.id).length }));
    const c = stats(now()).community;
    const weekOf = (what: string) => c.week.filter(w => w.what === what).reduce((a, w) => a + w.n, 0);
    return {
      payments: { provider: payments.id, live: payments.live },
      sales: { count: real.length, amount: real.reduce((a, p) => a + p.amount, 0), currency: 'CDF', tokens: real.reduce((a, p) => a + p.tokens, 0),
        first: real.at(-1)?.createdAt ?? null, last: real[0]?.createdAt ?? null, byPack },
      testPayments: tests.length,
      tokens: TOKENS, packs: PACKS,
      usage: { members: c.members, routesWeek: weekOf('route'), assistantWeek: weekOf('assistant'), reportsWeek: weekOf('report') },
    };
  });
  function stats(t: number) {
    const c = kinClock(new Date(t));
    // City congestion index (0–100): the usual Kinshasa curve for this hour, nudged by open reports. An estimate until trips build up.
    const open = incidents.inBox({ w: 15.1, s: -4.6, e: 15.6, n: -4.2 }, t);
    const heavy = open.filter(i => i.kind === 'accident' || i.kind === 'flood').length;
    // The curve learns from members' trips kept over the last 6 weeks: each hour moves from Kinshasa's usual rush hours
    // towards what trips measured, fully once 30 trips back that hour of the week. Until then it stays an estimate.
    const hist = store.cityHistory(t), dayStart = t - (c.min % 1440) * 60_000;
    const hourLoad = (h: number) => {
      const base = cityLoad(h * 60 + 30, c.dow), m = hist.get(hourOfWeek(dayStart + h * 3_600_000));
      if (!m) return { v: base, w: 0 };
      const w = Math.min(1, m.trips / 30), measured = Math.max(0, Math.min(1, (1 - m.ratio) / 0.7));
      return { v: (1 - w) * base + w * measured, w };
    };
    const hours = Array.from({ length: 24 }, (_, h) => hourLoad(h)), nowH = Math.floor(c.min / 60);
    const load = Math.min(1, hours[nowH].v + Math.min(0.15, heavy * 0.03 + open.length * 0.005));
    const curve = hours.map(x => Math.round(100 * x.v));
    const learned = { hours: hours.filter(x => x.w > 0).length, full: hours.filter(x => x.w >= 1).length, trips: [...hist.values()].reduce((a, m) => a + m.trips, 0) };
    const factor: Record<string, number> = { 'limete-echangeur': 1.35, 'lumumba-pascal': 1.25, 'kalamu-victoire': 1.2, 'matadi-upn': 1.15, 'bypass-triangle': 1.05, 'universite-pontgabu': 1.1, 'kintambo-magasin': 1.0, 'mandela-30juin': 0.85, 'ndjili-aeroport': 0.8 };
    const hotspots = PLACES.map(p => {
      const near = open.filter(i => Math.abs(i.lat - p.lat) < 0.01 && Math.abs(i.lng - p.lng) < 0.01).length;
      const r = Math.max(0.05, Math.min(0.95, 1 - load * (factor[p.id] ?? 1) - near * 0.08));
      return { id: p.id, name: p.name, lat: p.lat, lng: p.lng, ratio: Math.round(r * 100) / 100, level: levelOfRatio(r), reports: near };
    }).sort((a, b) => a.ratio - b.ratio);
    const byKind: Record<string, number> = {};
    for (const i of open) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
    return { at: t, hour: Math.floor(c.min / 60), congestion: Math.round(load * 100), curve, estimate: hours[nowH].w < 1, learned, hotspots,
      reports: { open: open.length, byKind, latest: open.slice(0, 8) }, community: community.counts(t), demoTraffic, ai: !!geminiKey };
  }

  return app;
}
