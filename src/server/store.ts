/**
 * Traffic store. Only segment speed sums are kept: no traces, no positions, no user IDs.
 * Distinct trips are counted with a hash that changes every day, so a trip can't be followed.
 *
 * SQLite (built into Node 22) for the pilot; the plan moves this to PostgreSQL + PostGIS later.
 */
import { DatabaseSync } from 'node:sqlite';
import { bucketOf, hourOfWeek, isNight } from './geo.ts';
import type { Observation } from './osrm.ts';
import type { Vehicle } from '../shared/traffic.ts';

export interface SegmentRow {
  seg: string; a_lng: number; a_lat: number; b_lng: number; b_lat: number;
  profile_kmh: number; freeflow_kmh: number | null;
}
export interface SpeedRow extends SegmentRow { speed_kmh: number; trips: number }

/** One street segment's speeds for one hour, as kept for good (Firestore) so restarts lose nothing. */
export interface HourRow { seg: string; hour: number; vehicle: string; how: number; sum_w: number; sum_ws: number; trips: number }
const HOUR_BUCKETS = 3_600_000 / 300_000;

export class Store {
  db: DatabaseSync;
  /** Segment-hours and segments changed since the last save. */
  private dirtyHours = new Set<string>();
  private dirtySegs = new Set<string>();
  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS segments (
        seg TEXT PRIMARY KEY, a_lng REAL, a_lat REAL, b_lng REAL, b_lat REAL,
        profile_kmh REAL NOT NULL, freeflow_kmh REAL
      );
      CREATE INDEX IF NOT EXISTS segments_box ON segments (a_lng, a_lat);
      CREATE TABLE IF NOT EXISTS buckets (
        seg TEXT NOT NULL, bucket INTEGER NOT NULL, vehicle TEXT NOT NULL, how INTEGER NOT NULL,
        sum_w REAL NOT NULL, sum_ws REAL NOT NULL,
        PRIMARY KEY (seg, bucket, vehicle)
      );
      CREATE INDEX IF NOT EXISTS buckets_time ON buckets (bucket);
      CREATE TABLE IF NOT EXISTS bucket_trips (
        seg TEXT NOT NULL, bucket INTEGER NOT NULL, vehicle TEXT NOT NULL, trip TEXT NOT NULL,
        PRIMARY KEY (seg, bucket, vehicle, trip)
      );
      CREATE TABLE IF NOT EXISTS night (seg TEXT NOT NULL, speed REAL NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS night_seg ON night (seg, at);
    `);
  }

  /** Save one trip batch's observations. */
  add(obs: Observation[], tripHash: string, vehicle: Vehicle, atMs: number) {
    const bucket = bucketOf(atMs), how = hourOfWeek(atMs), night = isNight(atMs);
    const upSeg = this.db.prepare(`INSERT INTO segments (seg, a_lng, a_lat, b_lng, b_lat, profile_kmh) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(seg) DO UPDATE SET profile_kmh = excluded.profile_kmh,
        a_lng = COALESCE(segments.a_lng, excluded.a_lng), a_lat = COALESCE(segments.a_lat, excluded.a_lat),
        b_lng = COALESCE(segments.b_lng, excluded.b_lng), b_lat = COALESCE(segments.b_lat, excluded.b_lat)`);
    const upBucket = this.db.prepare(`INSERT INTO buckets (seg, bucket, vehicle, how, sum_w, sum_ws) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(seg, bucket, vehicle) DO UPDATE SET sum_w = sum_w + excluded.sum_w, sum_ws = sum_ws + excluded.sum_ws`);
    const upTrip = this.db.prepare(`INSERT OR IGNORE INTO bucket_trips (seg, bucket, vehicle, trip) VALUES (?, ?, ?, ?)`);
    const addNight = this.db.prepare(`INSERT INTO night (seg, speed, at) VALUES (?, ?, ?)`);
    this.db.exec('BEGIN');
    try {
      for (const o of obs) {
        const geo = [o.a[0], o.a[1], o.b[0], o.b[1]].map(v => (Number.isFinite(v) ? v : null));
        upSeg.run(o.seg, geo[0], geo[1], geo[2], geo[3], o.profileKmh);
        upBucket.run(o.seg, bucket, vehicle, how, o.weight, o.weight * o.speedKmh);
        upTrip.run(o.seg, bucket, vehicle, tripHash);
        if (night && vehicle === 'car') addNight.run(o.seg, o.speedKmh, atMs);
        this.dirtyHours.add(`${o.seg}|${Math.floor(atMs / 3_600_000) * 3_600_000}|${vehicle}`); this.dirtySegs.add(o.seg);
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    if (night) for (const seg of new Set(obs.map(o => o.seg))) this.refreshFreeflow(seg);
  }

  /** What changed since the last call, as whole hours per segment (sums, not GPS points), and the segments themselves. */
  takeChanges(): { hours: HourRow[]; segments: SegmentRow[] } {
    const hours: HourRow[] = [], segments: SegmentRow[] = [];
    const q = this.db.prepare(`SELECT SUM(sum_w) AS w, SUM(sum_ws) AS ws, MAX(how) AS how FROM buckets WHERE seg = ? AND vehicle = ? AND bucket BETWEEN ? AND ?`);
    const qt = this.db.prepare(`SELECT COUNT(DISTINCT trip) AS n FROM bucket_trips WHERE seg = ? AND vehicle = ? AND bucket BETWEEN ? AND ?`);
    for (const k of this.dirtyHours) {
      const [seg, h, vehicle] = k.split('|'), hour = Number(h), b0 = hour / 300_000, b1 = b0 + HOUR_BUCKETS - 1;
      const r = q.get(seg, vehicle, b0, b1) as { w: number | null; ws: number | null; how: number | null };
      if (!r.w) continue;
      hours.push({ seg, hour, vehicle, how: r.how!, sum_w: r.w, sum_ws: r.ws!, trips: (qt.get(seg, vehicle, b0, b1) as { n: number }).n });
    }
    for (const seg of this.dirtySegs) { const r = this.db.prepare('SELECT * FROM segments WHERE seg = ?').get(seg) as SegmentRow | undefined; if (r) segments.push({ ...r }); }
    this.dirtyHours.clear(); this.dirtySegs.clear();
    return { hours, segments };
  }
  /** Put saved changes back after a failed save, so they are tried again. */
  keepChanges(c: { hours: HourRow[]; segments: SegmentRow[] }) {
    for (const h of c.hours) this.dirtyHours.add(`${h.seg}|${h.hour}|${h.vehicle}`);
    for (const s of c.segments) this.dirtySegs.add(s.seg);
  }
  /** Load saved data back after a restart. An hour already present here is left as it is. */
  restore(segments: SegmentRow[], hours: HourRow[]) {
    const seg = this.db.prepare(`INSERT INTO segments (seg, a_lng, a_lat, b_lng, b_lat, profile_kmh, freeflow_kmh) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seg) DO UPDATE SET freeflow_kmh = COALESCE(segments.freeflow_kmh, excluded.freeflow_kmh)`);
    const has = this.db.prepare(`SELECT 1 FROM buckets WHERE seg = ? AND vehicle = ? AND bucket BETWEEN ? AND ? LIMIT 1`);
    const bucket = this.db.prepare(`INSERT INTO buckets (seg, bucket, vehicle, how, sum_w, sum_ws) VALUES (?, ?, ?, ?, ?, ?)`);
    const trip = this.db.prepare(`INSERT OR IGNORE INTO bucket_trips (seg, bucket, vehicle, trip) VALUES (?, ?, ?, ?)`);
    let n = 0;
    this.db.exec('BEGIN');
    try {
      for (const s of segments) seg.run(s.seg, s.a_lng, s.a_lat, s.b_lng, s.b_lat, s.profile_kmh, s.freeflow_kmh ?? null);
      for (const h of hours) {
        const b0 = h.hour / 300_000;
        if (has.get(h.seg, h.vehicle, b0, b0 + HOUR_BUCKETS - 1)) continue;
        bucket.run(h.seg, b0, h.vehicle, h.how, h.sum_w, h.sum_ws);
        // Trip hashes are not kept for good; stand-ins keep the count of distinct trips for that hour.
        for (let i = 0; i < h.trips; i++) trip.run(h.seg, b0, h.vehicle, `saved:${h.hour}:${i}`);
        n++;
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return n;
  }

  /**
   * What members' trips say about the city for each hour of the week (0 = Monday 0 h, Kinshasa time), over `weeks` weeks:
   * average share of free-flow speed (the street's usual speed where free-flow is not known yet) and how many trips back it.
   */
  cityHistory(nowMs: number, weeks = 6, vehicle = 'car'): Map<number, { ratio: number; trips: number }> {
    const from = bucketOf(nowMs - weeks * 7 * 86_400_000);
    const rows = this.db.prepare(`SELECT b.how AS how, SUM(b.sum_w * MIN(1.2, (b.sum_ws / b.sum_w) / COALESCE(s.freeflow_kmh, s.profile_kmh))) / SUM(b.sum_w) AS ratio
      FROM buckets b JOIN segments s ON s.seg = b.seg WHERE b.vehicle = ? AND b.bucket >= ? AND b.sum_w > 0 AND COALESCE(s.freeflow_kmh, s.profile_kmh) > 0
      GROUP BY b.how`).all(vehicle, from) as Array<{ how: number; ratio: number }>;
    const trips = this.db.prepare(`SELECT b.how AS how, COUNT(DISTINCT t.trip) AS n FROM bucket_trips t JOIN buckets b ON b.seg = t.seg AND b.bucket = t.bucket AND b.vehicle = t.vehicle
      WHERE t.vehicle = ? AND t.bucket >= ? GROUP BY b.how`).all(vehicle, from) as Array<{ how: number; n: number }>;
    const tn = new Map(trips.map(r => [r.how, r.n]));
    return new Map(rows.map(r => [r.how, { ratio: r.ratio, trips: tn.get(r.how) ?? 0 }]));
  }

  /** Free-flow speed = 85th percentile of the last 50 night speeds, once there are at least 5. */
  refreshFreeflow(seg: string) {
    const rows = this.db.prepare(`SELECT speed FROM night WHERE seg = ? ORDER BY at DESC LIMIT 50`).all(seg) as Array<{ speed: number }>;
    if (rows.length < 5) return;
    const s = rows.map(r => r.speed).sort((a, b) => a - b);
    const p85 = s[Math.min(s.length - 1, Math.floor(0.85 * (s.length - 1)))];
    this.db.prepare(`UPDATE segments SET freeflow_kmh = ? WHERE seg = ?`).run(p85, seg);
    this.dirtySegs.add(seg);
  }

  /** Live speeds: the last `windowBuckets` 5-minute buckets, from at least `minTrips` distinct trips. */
  live(box: Box, nowMs: number, opts: { windowBuckets?: number; minTrips?: number; vehicle?: Vehicle } = {}): SpeedRow[] {
    const { windowBuckets = 2, minTrips = 3, vehicle = 'car' } = opts;
    const from = bucketOf(nowMs) - windowBuckets + 1;
    return this.db.prepare(`
      SELECT s.*, SUM(b.sum_ws) / SUM(b.sum_w) AS speed_kmh,
        (SELECT COUNT(DISTINCT t.trip) FROM bucket_trips t WHERE t.seg = s.seg AND t.vehicle = ? AND t.bucket >= ?) AS trips
      FROM buckets b JOIN segments s ON s.seg = b.seg
      WHERE b.vehicle = ? AND b.bucket >= ? AND ${BOX_SQL}
      GROUP BY s.seg HAVING trips >= ?`)
      .all(vehicle, from, vehicle, from, ...boxArgs(box), minTrips) as unknown as SpeedRow[];
  }

  /** Usual speeds for this hour of the week over the last `weeks` weeks, from at least `minTrips` trips. */
  usual(box: Box, nowMs: number, opts: { weeks?: number; minTrips?: number; vehicle?: Vehicle } = {}): SpeedRow[] {
    const { weeks = 6, minTrips = 3, vehicle = 'car' } = opts;
    const from = bucketOf(nowMs - weeks * 7 * 86_400_000), until = bucketOf(nowMs) - 2;
    const how = hourOfWeek(nowMs);
    return this.db.prepare(`
      SELECT s.*, SUM(b.sum_ws) / SUM(b.sum_w) AS speed_kmh,
        (SELECT COUNT(DISTINCT t.trip) FROM bucket_trips t JOIN buckets b2 ON b2.seg = t.seg AND b2.bucket = t.bucket AND b2.vehicle = t.vehicle
          WHERE t.seg = s.seg AND t.vehicle = ? AND b2.how = ? AND t.bucket BETWEEN ? AND ?) AS trips
      FROM buckets b JOIN segments s ON s.seg = b.seg
      WHERE b.vehicle = ? AND b.how = ? AND b.bucket BETWEEN ? AND ? AND ${BOX_SQL}
      GROUP BY s.seg HAVING trips >= ?`)
      .all(vehicle, how, from, until, vehicle, how, from, until, ...boxArgs(box), minTrips) as unknown as SpeedRow[];
  }

  /** Free-flow and profile speeds for given segments (for route costing). */
  segments(segs: string[]): Map<string, SegmentRow> {
    const out = new Map<string, SegmentRow>();
    const q = this.db.prepare(`SELECT * FROM segments WHERE seg = ?`);
    for (const s of new Set(segs)) { const r = q.get(s) as SegmentRow | undefined; if (r) out.set(s, r); }
    return out;
  }

  /** Raw buckets older than `days` are summarised by `usual` only up to 6 weeks; drop older ones. */
  prune(nowMs: number, days = 60) {
    const cut = bucketOf(nowMs - days * 86_400_000);
    this.db.prepare(`DELETE FROM buckets WHERE bucket < ?`).run(cut);
    this.db.prepare(`DELETE FROM bucket_trips WHERE bucket < ?`).run(cut);
    this.db.prepare(`DELETE FROM night WHERE at < ?`).run(nowMs - days * 86_400_000);
  }
}

export interface Box { w: number; s: number; e: number; n: number }
const BOX_SQL = `s.a_lng IS NOT NULL AND s.a_lng BETWEEN ? AND ? AND s.a_lat BETWEEN ? AND ?`;
const boxArgs = (b: Box) => [b.w, b.e, b.s, b.n];
