/**
 * Trip buffer: privacy trimming before any processing.
 *
 * - Points within 300 m of where a trip started are dropped, so homes stay hidden.
 * - The last 300 m of path are always held back; when the trip ends or goes quiet,
 *   that tail is discarded, so the destination stays hidden too.
 * - Raw points live only in memory, never on disk. Only segment speeds are stored.
 */
import { inKinshasa, metres, type Fix } from './geo.ts';

export const TRIM_M = 300;
export const IDLE_MS = 20 * 60_000;
const MAX_KMH = 150;
const MAX_ACC_M = 50;

interface Trip {
  origin: Fix | null;
  leftOrigin: boolean;
  pending: Fix[];        // received, not yet released (the protected tail)
  lastReleased: Fix | null; // kept so the next batch connects to the previous one
  lastSeen: number;
}

export class TripBuffer {
  private trips = new Map<string, Trip>();
  constructor(private now: () => number = Date.now) {}

  /** Keep only plausible fixes: inside Kinshasa, accurate enough, in time order, no jumps. */
  static clean(points: Fix[], prev: Fix | null): Fix[] {
    const out: Fix[] = [];
    let last = prev;
    for (const p of [...points].sort((a, b) => a.t - b.t)) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !Number.isFinite(p.t)) continue;
      if (!inKinshasa(p) || (p.acc ?? 0) > MAX_ACC_M) continue;
      if (last) {
        const dt = (p.t - last.t) / 1000;
        if (dt <= 0) continue;
        if ((metres(last, p) / dt) * 3.6 > MAX_KMH) continue;
      }
      out.push(p); last = p;
    }
    return out;
  }

  /** Add fixes to a trip; returns the fixes now safe to process (with one point of overlap). */
  add(tripKey: string, points: Fix[], end = false): Fix[] {
    this.sweep();
    const trip = this.trips.get(tripKey) ?? { origin: null, leftOrigin: false, pending: [], lastReleased: null, lastSeen: 0 };
    this.trips.set(tripKey, trip);
    trip.lastSeen = this.now();
    const prev = trip.pending.at(-1) ?? trip.lastReleased ?? null;
    for (const p of TripBuffer.clean(points, prev)) {
      if (!trip.origin) trip.origin = p;
      if (!trip.leftOrigin) {
        if (metres(trip.origin, p) < TRIM_M) continue; // still near the start: drop
        trip.leftOrigin = true;
      }
      trip.pending.push(p);
    }
    if (end) { this.trips.delete(tripKey); return []; } // the tail is discarded with the trip

    // Release everything farther than TRIM_M of path from the newest point.
    const pts = trip.pending;
    let tail = 0, cut = pts.length;
    for (let i = pts.length - 1; i > 0; i--) {
      tail += metres(pts[i - 1], pts[i]);
      if (tail >= TRIM_M) { cut = i; break; }
    }
    if (cut === pts.length || cut === 0) return [];
    const released = pts.splice(0, cut);
    const batch = trip.lastReleased ? [trip.lastReleased, ...released] : released;
    trip.lastReleased = released.at(-1)!;
    return batch.length >= 2 ? batch : [];
  }

  /** Trips that went quiet are over: forget them, tail included. */
  sweep() {
    const t = this.now();
    for (const [k, trip] of this.trips) if (t - trip.lastSeen > IDLE_MS) this.trips.delete(k);
  }

  get size() { return this.trips.size; }
}
