/** Small geometry helpers and Kinshasa constants. */

export interface Fix { lat: number; lng: number; t: number; acc?: number }

/** Kinshasa and its outskirts: [south, west, north, east]. */
export const KINSHASA = { s: -4.75, w: 15.0, n: -4.0, e: 15.9 };

export const inKinshasa = (p: { lat: number; lng: number }) =>
  p.lat >= KINSHASA.s && p.lat <= KINSHASA.n && p.lng >= KINSHASA.w && p.lng <= KINSHASA.e;

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Distance in metres between two points. */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Kinshasa local time is UTC+1 all year. Hour of the week, Monday 00:00 = 0, Sunday 23:00 = 167. */
export function hourOfWeek(ms: number) {
  const local = ms + 3_600_000;
  const hours = Math.floor(local / 3_600_000);
  const day = (Math.floor(local / 86_400_000) + 3) % 7; // 1 Jan 1970 was a Thursday
  return day * 24 + (hours % 24);
}

/** Night hours (22:00 to 05:00 Kinshasa time): roads are close to empty, so speeds show free flow. */
export function isNight(ms: number) {
  const h = hourOfWeek(ms) % 24;
  return h >= 22 || h < 5;
}

export const BUCKET_MS = 5 * 60_000;
export const bucketOf = (ms: number) => Math.floor(ms / BUCKET_MS);
