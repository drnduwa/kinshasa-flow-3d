/**
 * What drivers report from the street: accident, police checkpoint, roadworks, pothole, other.
 * Only the kind, the place and the time are kept; nothing about who reported. Reports expire on their
 * own, a "still there" from someone else keeps them longer, and two "gone" remove them.
 */
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const INCIDENT_KINDS = ['accident', 'police', 'works', 'pothole', 'flood', 'other'] as const;
export type IncidentKind = typeof INCIDENT_KINDS[number];
const LIFE_MS: Record<IncidentKind, number> = {
  accident: 2 * 3_600_000, police: 90 * 60_000, works: 7 * 86_400_000, pothole: 30 * 86_400_000, flood: 6 * 3_600_000, other: 2 * 3_600_000,
};
export interface Incident { id: string; kind: IncidentKind; lat: number; lng: number; createdAt: number; expiresAt: number; confirms: number }

export class Incidents {
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS incidents (id TEXT PRIMARY KEY, kind TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, confirms INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS incidents_place ON incidents (lng, lat);`);
  }
  add(kind: IncidentKind, lat: number, lng: number, now: number): Incident {
    // The same kind reported within 40 m and still active counts as a confirmation, not a new pin.
    const near = this.inBox({ w: lng - 0.0004, s: lat - 0.0004, e: lng + 0.0004, n: lat + 0.0004 }, now).find(i => i.kind === kind);
    if (near) return this.vote(near.id, true, now) ?? near;
    const id = crypto.randomUUID().slice(0, 12);
    this.db.prepare('INSERT INTO incidents (id, kind, lat, lng, created, expires) VALUES (?, ?, ?, ?, ?, ?)').run(id, kind, lat, lng, now, now + LIFE_MS[kind]);
    return { id, kind, lat, lng, createdAt: now, expiresAt: now + LIFE_MS[kind], confirms: 0 };
  }
  vote(id: string, still: boolean, now: number): Incident | null {
    const row = this.db.prepare('SELECT * FROM incidents WHERE id = ? AND expires > ?').get(id, now) as unknown as Row | undefined;
    if (!row) return null;
    if (still) this.db.prepare('UPDATE incidents SET confirms = confirms + 1, expires = MAX(expires, ?) WHERE id = ?').run(now + LIFE_MS[row.kind as IncidentKind] / 2, id);
    else this.db.prepare('UPDATE incidents SET gone = gone + 1, expires = CASE WHEN gone + 1 >= 2 THEN ? ELSE expires END WHERE id = ?').run(now, id);
    const after = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as unknown as Row;
    return after.expires > now ? toIncident(after) : null;
  }
  inBox(b: { w: number; s: number; e: number; n: number }, now: number): Incident[] {
    return (this.db.prepare('SELECT * FROM incidents WHERE lng BETWEEN ? AND ? AND lat BETWEEN ? AND ? AND expires > ? ORDER BY created DESC LIMIT 500')
      .all(b.w, b.e, b.s, b.n, now) as unknown as Row[]).map(toIncident);
  }
  prune(now: number) { this.db.prepare('DELETE FROM incidents WHERE expires < ?').run(now - 86_400_000); }
}

interface Row { id: string; kind: string; lat: number; lng: number; created: number; expires: number; confirms: number }
const toIncident = (r: Row): Incident => ({ id: r.id, kind: r.kind as IncidentKind, lat: r.lat, lng: r.lng, createdAt: r.created, expiresAt: r.expires, confirms: r.confirms });
