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

export class Store {
  db: DatabaseSync;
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
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    if (night) for (const seg of new Set(obs.map(o => o.seg))) this.refreshFreeflow(seg);
  }

  /** Free-flow speed = 85th percentile of the last 50 night speeds, once there are at least 5. */
  refreshFreeflow(seg: string) {
    const rows = this.db.prepare(`SELECT speed FROM night WHERE seg = ? ORDER BY at DESC LIMIT 50`).all(seg) as Array<{ speed: number }>;
    if (rows.length < 5) return;
    const s = rows.map(r => r.speed).sort((a, b) => a - b);
    const p85 = s[Math.min(s.length - 1, Math.floor(0.85 * (s.length - 1)))];
    this.db.prepare(`UPDATE segments SET freeflow_kmh = ? WHERE seg = ?`).run(p85, seg);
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
