/**
 * GPS sharing while driving: only with consent, only during navigation.
 * Points are sent every 30 s in batches; when the network is down they wait on the phone
 * (at most 2,000 points) and go with the next batch.
 */
export type Vehicle = 'car' | 'moto';
export interface Consent { share: boolean; vehicle: Vehicle; at: string }
interface Fix { lat: number; lng: number; t: number; acc: number }

const CONSENT_KEY = 'kf3d-consent', QUEUE_KEY = 'kf3d-queue';
const SEND_EVERY_MS = 30_000, MAX_QUEUE = 2000;

export function getConsent(): Consent | null {
  try { return JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null'); } catch { return null; }
}
export function setConsent(c: Consent) {
  try { localStorage.setItem(CONSENT_KEY, JSON.stringify(c)); } catch { /* private mode: asked again next time */ }
}

function loadQueue(): Array<{ trip: string; vehicle: Vehicle; points: Fix[]; end?: boolean }> {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}
function saveQueue(q: ReturnType<typeof loadQueue>) {
  let total = 0;
  const kept = q.reverse().filter(b => (total += b.points.length) <= MAX_QUEUE).reverse();
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(kept)); } catch { /* storage full: drop */ }
}

async function flush(api: string) {
  const q = loadQueue();
  while (q.length) {
    try {
      const res = await fetch(`${api}/probes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(q[0]) });
      if (!res.ok && res.status < 500) q.shift(); // refused for good: drop it
      else if (!res.ok) break;
      else q.shift();
    } catch { break; }
  }
  saveQueue(q);
}

/** Starts sharing for one drive; returns a stop function. A new random trip ID per drive. */
export function startSharing(api: string, vehicle: Vehicle, onFix?: (f: Fix, speedKmh: number | null) => void) {
  const trip = crypto.randomUUID();
  let buf: Fix[] = [];
  const watch = navigator.geolocation.watchPosition(
    p => {
      const f = { lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp || Date.now(), acc: Math.round(p.coords.accuracy) };
      buf.push(f);
      onFix?.(f, p.coords.speed != null ? p.coords.speed * 3.6 : null);
    },
    () => { /* refused or no fix: the drive continues without sharing */ },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
  const send = (end = false) => {
    const q = loadQueue();
    if (buf.length || end) q.push({ trip, vehicle, points: buf, end });
    buf = [];
    saveQueue(q);
    void flush(api);
  };
  const timer = setInterval(() => send(), SEND_EVERY_MS);
  return () => { clearInterval(timer); navigator.geolocation.clearWatch(watch); send(true); };
}

/** Follows GPS without sharing anything (consent refused). */
export function followOnly(onFix: (f: Fix, speedKmh: number | null) => void) {
  const watch = navigator.geolocation.watchPosition(
    p => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp, acc: p.coords.accuracy }, p.coords.speed != null ? p.coords.speed * 3.6 : null),
    () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
  return () => navigator.geolocation.clearWatch(watch);
}
