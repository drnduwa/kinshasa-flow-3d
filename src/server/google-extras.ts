/**
 * Extra Google features for Kinshasa Flow, each kept inside Google's free monthly amount by a hard daily cap
 * (free amounts from Google's price list, read 2026-12-16; caps are about 1/31 of them, a little under):
 *   Street View photos  Static Street View 10,000/month free  -> 300 photos a day (metadata checks are free)
 *   Places nearby       Nearby Search Pro 5,000/month free    -> 150 searches a day
 *   Address search      Geocoding 10,000/month free           -> 300 searches a day
 *   Weather             Weather 5,000/month free (Pro)        -> 150 a day, one shared answer every 10 minutes
 *   Air quality         Air Quality 10,000/month free         -> 40 a day, one shared answer an hour
 * Answers are cached (in memory and in Firestore when it is set up), so most requests cost nothing.
 * Off unless a server key is set. The key never leaves the server.
 */
import crypto from 'node:crypto';
import type { DocStore } from './persist.ts';

export const KIN_CENTER = { lat: -4.325, lng: 15.31 };
export const EXTRA_CAPS = { streetView: 300, streetMeta: 3000, nearby: 150, geocode: 300, weather: 150, air: 40 } as const;
type Feature = keyof typeof EXTRA_CAPS;

export const NEARBY_KINDS = {
  fuel: ['gas_station'], hospital: ['hospital'], pharmacy: ['pharmacy'], market: ['market', 'supermarket', 'grocery_store'], bank: ['bank', 'atm'],
} as const;
export type NearbyKind = keyof typeof NEARBY_KINDS;
export interface NearPlace { id: string; name: string; lat: number; lng: number; address: string | null; type: string | null }
export interface GeoHit { name: string; lat: number; lng: number
  /** For a street: Google's box around it (south-west and north-east corners, [lat, lng]). */
  route?: boolean; box?: [[number, number], [number, number]] }
export interface Weather { at: number; tempC: number | null; feelsC: number | null; text: string | null; type: string | null; icon: string | null; raining: boolean; heavy: boolean; rainChance: number | null; humidity: number | null; isDay: boolean | null }
export interface Air { at: number; aqi: number | null; category: string | null; pollutant: string | null; color: string | null }
export interface StreetPhoto { mime: string; data: Buffer; date: string | null }

const RAIN_TYPES = /RAIN|SHOWER|THUNDER|DRIZZLE|STORM/;
const HEAVY_TYPES = /HEAVY|THUNDER|STORM/;
const inKin = (lat: number, lng: number) => lat > -4.75 && lat < -4.0 && lng > 15.05 && lng < 15.75;

interface Opts { key?: string; fetch?: typeof fetch; docs?: DocStore | null; log?: (m: string) => void; caps?: Partial<Record<Feature, number>>;
  /** Off by default: Google had no Street View or air-quality data for Kinshasa when checked on 2026-12-16. */
  streetView?: boolean; airQuality?: boolean }

export function googleExtras({ key, fetch: f = fetch, docs = null, log = () => {}, caps = {}, streetView: svOn = false, airQuality: airOn = false }: Opts) {
  const max = { ...EXTRA_CAPS, ...caps };
  let day = '';
  const used: Record<string, number> = {};
  const kinDay = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10);
  /** Takes one call from today's allowance for a feature; false once the cap is reached. */
  const roll = (t: number) => { if (kinDay(t) !== day) { day = kinDay(t); for (const k of Object.keys(used)) used[k] = 0; } };
  const take = (what: Feature, t: number) => {
    roll(t);
    if ((used[what] ?? 0) >= max[what]) return false;
    used[what] = (used[what] ?? 0) + 1; return true;
  };
  const mem = new Map<string, { at: number; v: unknown }>();
  const id = (k: string) => crypto.createHash('sha1').update(k).digest('hex').slice(0, 32);
  async function cached<T>(k: string, ttl: number, t: number, make: () => Promise<T | null>): Promise<T | null> {
    const m = mem.get(k);
    if (m && t - m.at < ttl) return m.v as T;
    if (docs) {
      const d = await docs.get('google_extras', id(k)).catch(() => null);
      if (d && t - Number(d.at) < ttl) { const v = JSON.parse(String(d.v)) as T; mem.set(k, { at: Number(d.at), v }); return v; }
    }
    const v = await make().catch(e => { log(`Google extra (${k.split(':')[0]}): ${(e as Error).message}`); return null; });
    if (v !== null) {
      mem.set(k, { at: t, v }); if (mem.size > 3000) mem.delete(mem.keys().next().value!);
      if (docs) void docs.write([{ col: 'google_extras', id: id(k), data: { at: t, kind: k.split(':')[0], v: JSON.stringify(v) } }]).catch(() => {});
    }
    return v;
  }
  const json = async (url: string, init?: RequestInit) => {
    const r = await f(url, { ...init, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).replace(/\s+/g, ' ').slice(0, 200)}`);
    return r.json() as Promise<any>;
  };

  return {
    on: !!key, streetViewOn: !!key && svOn, airOn: !!key && airOn,
    status(t: number) { roll(t); return { on: !!key, used: { ...used }, caps: max }; },

    /** A Street View photo near a point in Kinshasa, or null where Google has none (checked first, for free). */
    async streetView(lat: number, lng: number, t: number): Promise<StreetPhoto | null> {
      if (!key || !svOn || !inKin(lat, lng)) return null;
      const meta = await cached<{ pano: string | null; date: string | null }>(`svmeta2:${lat.toFixed(4)},${lng.toFixed(4)}`, 30 * 86_400_000, t, async () => {
        if (!take('streetMeta', t)) return null;
        const j = await json(`https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat},${lng}&radius=250&key=${key}`);
        return { pano: j.status === 'OK' ? String(j.pano_id) : null, date: j.date ?? null };
      });
      if (!meta?.pano) return null;
      const img = await cached<{ mime: string; b64: string }>(`svimg:${meta.pano}`, 60 * 86_400_000, t, async () => {
        if (!take('streetView', t)) return null;
        const r = await f(`https://maps.googleapis.com/maps/api/streetview?size=640x360&pano=${encodeURIComponent(meta.pano!)}&fov=90&pitch=0&key=${key}`, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return { mime: r.headers.get('content-type') ?? 'image/jpeg', b64: Buffer.from(await r.arrayBuffer()).toString('base64') };
      });
      return img ? { mime: img.mime, data: Buffer.from(img.b64, 'base64'), date: meta.date } : null;
    },

    /** Places of one kind within 2.5 km, nearest first. Shared per ~1 km square for a week. */
    async nearby(kind: NearbyKind, lat: number, lng: number, t: number): Promise<NearPlace[] | null> {
      if (!key || !inKin(lat, lng) || !NEARBY_KINDS[kind]) return null;
      const cLat = Math.round(lat * 100) / 100, cLng = Math.round(lng * 100) / 100;
      return cached<NearPlace[]>(`near:${kind}:${cLat},${cLng}`, 7 * 86_400_000, t, async () => {
        if (!take('nearby', t)) return null;
        const j = await json('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.shortFormattedAddress,places.primaryType' },
          body: JSON.stringify({ includedTypes: NEARBY_KINDS[kind], maxResultCount: 12, rankPreference: 'DISTANCE', languageCode: 'fr',
            locationRestriction: { circle: { center: { latitude: cLat, longitude: cLng }, radius: 2500 } } }),
        });
        return (j.places ?? []).map((p: any) => ({ id: String(p.id), name: String(p.displayName?.text ?? ''), lat: p.location?.latitude, lng: p.location?.longitude,
          address: p.shortFormattedAddress ?? null, type: p.primaryType ?? null })).filter((p: NearPlace) => p.name && Number.isFinite(p.lat));
      });
    },

    /** Addresses and places in Kinshasa matching typed words. */
    async geocode(q: string, t: number): Promise<GeoHit[] | null> {
      const s = q.trim().replace(/\s+/g, ' ').slice(0, 120);
      if (!key || s.length < 3) return null;
      return cached<GeoHit[]>(`geo2:${s.toLowerCase()}`, 30 * 86_400_000, t, async () => {
        if (!take('geocode', t)) return null;
        const j = await json(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(s + ', Kinshasa')}&components=country:CD&bounds=-4.75,15.05|-4.0,15.75&language=fr&key=${key}`);
        if (j.status !== 'OK' && j.status !== 'ZERO_RESULTS') throw new Error(String(j.status));
        return (j.results ?? []).map((r: any) => {
          const v = r.geometry?.viewport, route = Array.isArray(r.types) && r.types.includes('route');
          return { name: String(r.formatted_address ?? '').replace(/, (République démocratique du Congo|RD Congo|DR Congo|Democratic Republic of the Congo)$/i, ''),
            lat: r.geometry?.location?.lat, lng: r.geometry?.location?.lng,
            ...(route && v?.southwest && v?.northeast ? { route, box: [[v.southwest.lat, v.southwest.lng], [v.northeast.lat, v.northeast.lng]] } : {}) };
        })
          .filter((h: GeoHit) => Number.isFinite(h.lat) && inKin(h.lat, h.lng) && !/^Kinshasa,?/i.test(h.name)).slice(0, 5);
      });
    },

    /** Kinshasa's weather now, one shared answer every 10 minutes. */
    async weather(t: number): Promise<Weather | null> {
      if (!key) return null;
      return cached<Weather>('wx:now', 10 * 60_000, t, async () => {
        if (!take('weather', t)) return null;
        const j = await json(`https://weather.googleapis.com/v1/currentConditions:lookup?key=${key}&location.latitude=${KIN_CENTER.lat}&location.longitude=${KIN_CENTER.lng}&languageCode=fr&unitsSystem=METRIC`);
        const type = j.weatherCondition?.type ?? null, mm = Number(j.precipitation?.qpf?.quantity ?? 0);
        return { at: t, tempC: j.temperature?.degrees ?? null, feelsC: j.feelsLikeTemperature?.degrees ?? null, text: j.weatherCondition?.description?.text ?? null, type,
          icon: j.weatherCondition?.iconBaseUri ?? null, raining: RAIN_TYPES.test(type ?? ''), heavy: HEAVY_TYPES.test(type ?? '') || (RAIN_TYPES.test(type ?? '') && mm > 2),
          rainChance: j.precipitation?.probability?.percent ?? null, humidity: j.relativeHumidity ?? null, isDay: j.isDaytime ?? null };
      });
    },

    /** Kinshasa's air quality now, one shared answer an hour. */
    async air(t: number): Promise<Air | null> {
      if (!key || !airOn) return null;
      return cached<Air>('air:now', 60 * 60_000, t, async () => {
        if (!take('air', t)) return null;
        const j = await json(`https://airquality.googleapis.com/v1/currentConditions:lookup?key=${key}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ location: { latitude: KIN_CENTER.lat, longitude: KIN_CENTER.lng }, universalAqi: true, languageCode: 'fr' }),
        }).catch(e => { if (/HTTP 400/.test(String(e))) { log(`Google extra (air): ${(e as Error).message}`); return { indexes: [] }; } throw e; });
        const ix = (j.indexes ?? [])[0];
        if (!ix) return { at: t, aqi: null, category: null, pollutant: null, color: null };
        const c = ix.color ?? {}, hex = (v: number | undefined) => Math.round((v ?? 0) * 255).toString(16).padStart(2, '0');
        return { at: t, aqi: ix.aqi ?? null, category: ix.category ?? null, pollutant: ix.dominantPollutant ?? null, color: `#${hex(c.red)}${hex(c.green)}${hex(c.blue)}` };
      });
    },
  };
}
export type GoogleExtras = ReturnType<typeof googleExtras>;
