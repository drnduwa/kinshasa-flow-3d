/**
 * What drivers report from the street: accident, police checkpoint, roadworks, pothole, other.
 * Reports expire on their own, a "still there" from someone else keeps them longer, and two "gone" remove them.
 * For the token reward, a report keeps its member's account id and whether they were at the spot, and each vote
 * keeps who voted (once per person) until the report is cleared a day after it ends.
 */
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const INCIDENT_KINDS = ['accident', 'police', 'works', 'pothole', 'flood', 'other'] as const;
export type IncidentKind = typeof INCIDENT_KINDS[number];
const LIFE_MS: Record<IncidentKind, number> = {
  accident: 2 * 3_600_000, police: 90 * 60_000, works: 7 * 86_400_000, pothole: 30 * 86_400_000, flood: 6 * 3_600_000, other: 2 * 3_600_000,
};
export interface Incident { id: string; kind: IncidentKind; lat: number; lng: number; createdAt: number; expiresAt: number; confirms: number }

/** A report as kept for good, with its votes and reward outcome (see Incidents.saved / restore). */
export interface SavedIncident { id: string; kind: string; lat: number; lng: number; created: number; expires: number; confirms: number; gone: number;
  reporter: string | null; near: number; reward: number; reward_at: number | null; votes: Array<{ voter: string; still: number; near: number; at: number }> }

export class Incidents {
  /** Reports changed since the last save. */
  private changed = new Set<string>();
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS incidents (id TEXT PRIMARY KEY, kind TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, confirms INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS incidents_place ON incidents (lng, lat);
      CREATE TABLE IF NOT EXISTS incident_votes (incident TEXT NOT NULL, voter TEXT NOT NULL, still INTEGER NOT NULL, near INTEGER NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (incident, voter));`);
    const cols = (db.prepare('PRAGMA table_info(incidents)').all() as Array<{ name: string }>).map(c => c.name);
    // reward: 0 waiting for a confirmation, 1 paid, -1 not paid (marked gone, reporter not at the spot, or over the daily limit)
    if (!cols.includes('reporter')) db.exec('ALTER TABLE incidents ADD COLUMN reporter TEXT; ALTER TABLE incidents ADD COLUMN near INTEGER NOT NULL DEFAULT 0;'
      + ' ALTER TABLE incidents ADD COLUMN reward INTEGER NOT NULL DEFAULT 0; ALTER TABLE incidents ADD COLUMN reward_at INTEGER;');
  }
  /**
   * A new report. `by` is who sent it ('m:<account>' for a member, 'g:<hash>' for a visitor) and whether they were at the spot.
   * The same kind reported within 40 m and still active counts as a "still there" vote on that report, not a new pin.
   */
  add(kind: IncidentKind, lat: number, lng: number, now: number, by?: { voter: string; uid: string | null; near: boolean }): Incident & { merged?: boolean } {
    const near = this.inBox({ w: lng - 0.0004, s: lat - 0.0004, e: lng + 0.0004, n: lat + 0.0004 }, now).find(i => i.kind === kind);
    if (near) return { ...(this.vote(near.id, true, now, by ? { voter: by.voter, near: by.near } : undefined) ?? near), merged: true };
    const id = crypto.randomUUID().slice(0, 12);
    this.db.prepare('INSERT INTO incidents (id, kind, lat, lng, created, expires, reporter, near) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, kind, lat, lng, now, now + LIFE_MS[kind], by?.uid ?? null, by?.near ? 1 : 0);
    if (by) this.db.prepare('INSERT OR IGNORE INTO incident_votes (incident, voter, still, near, at) VALUES (?, ?, 1, ?, ?)').run(id, by.voter, by.near ? 1 : 0, now);
    this.changed.add(id);
    return { id, kind, lat, lng, createdAt: now, expiresAt: now + LIFE_MS[kind], confirms: 0 };
  }
  /** "Still there" or "gone". Each person counts once per report; the reporter's own vote does not count. */
  vote(id: string, still: boolean, now: number, by?: { voter: string; near: boolean }): Incident | null {
    const row = this.db.prepare('SELECT * FROM incidents WHERE id = ? AND expires > ?').get(id, now) as unknown as Row | undefined;
    if (!row) return null;
    if (by) {
      const done = this.db.prepare('INSERT OR IGNORE INTO incident_votes (incident, voter, still, near, at) VALUES (?, ?, ?, ?, ?)').run(id, by.voter, still ? 1 : 0, by.near ? 1 : 0, now);
      if (!done.changes) return toIncident(row);   // already voted, or it is their own report
    }
    this.changed.add(id);
    if (still) this.db.prepare('UPDATE incidents SET confirms = confirms + 1, expires = MAX(expires, ?) WHERE id = ?').run(now + LIFE_MS[row.kind as IncidentKind] / 2, id);
    else this.db.prepare('UPDATE incidents SET gone = gone + 1, expires = CASE WHEN gone + 1 >= 2 THEN ? ELSE expires END WHERE id = ?').run(now, id);
    const after = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as unknown as Row;
    return after.expires > now ? toIncident(after) : null;
  }
  byId(id: string): Incident | null {
    const r = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as unknown as Row | undefined;
    return r ? toIncident(r) : null;
  }
  inBox(b: { w: number; s: number; e: number; n: number }, now: number): Incident[] {
    return (this.db.prepare('SELECT * FROM incidents WHERE lng BETWEEN ? AND ? AND lat BETWEEN ? AND ? AND expires > ? ORDER BY created DESC LIMIT 500')
      .all(b.w, b.e, b.s, b.n, now) as unknown as Row[]).map(toIncident);
  }
  prune(now: number) {
    this.db.prepare('DELETE FROM incident_votes WHERE incident IN (SELECT id FROM incidents WHERE expires < ?)').run(now - 86_400_000);
    this.db.prepare('DELETE FROM incidents WHERE expires < ?').run(now - 86_400_000);
  }

  /**
   * Decide a report's token reward. Paid once another member at the spot confirms it is still there; never paid
   * if someone marked it gone first, if the reporter was not at the spot, or past `perDay` rewarded reports a day.
   * Returns the member to pay, or null.
   */
  reward(id: string, now: number, perDay: number): { uid: string } | null {
    const row = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as unknown as Row | undefined;
    if (!row || row.reward !== 0 || !row.reporter) return null;
    const me = `m:${row.reporter}`;
    const v = this.db.prepare(`SELECT SUM(CASE WHEN still = 0 THEN 1 ELSE 0 END) AS gone,
      SUM(CASE WHEN still = 1 AND near = 1 AND voter LIKE 'm:%' THEN 1 ELSE 0 END) AS ok FROM incident_votes WHERE incident = ? AND voter <> ?`).get(id, me) as { gone: number | null; ok: number | null };
    const set = (r: number) => { this.db.prepare('UPDATE incidents SET reward = ?, reward_at = ? WHERE id = ?').run(r, now, id); this.changed.add(id); };
    if (!row.near || (v.gone ?? 0) > 0) { set(-1); return null; }
    if ((v.ok ?? 0) < 1) return null;
    const dayStart = Date.parse(new Date(now + 3_600_000).toISOString().slice(0, 10)) - 3_600_000;   // Kinshasa day
    const paidToday = (this.db.prepare('SELECT COUNT(*) AS n FROM incidents WHERE reporter = ? AND reward = 1 AND reward_at >= ?').get(row.reporter, dayStart) as { n: number }).n;
    if (paidToday >= perDay) { set(-1); return null; }
    set(1);
    return { uid: row.reporter };
  }
  /** Reports changed since the last call, with their votes, to keep for good. */
  takeChanges(): SavedIncident[] {
    const out: SavedIncident[] = [];
    for (const id of this.changed) {
      const r = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as unknown as Omit<SavedIncident, 'votes'> | undefined;
      if (!r) continue;
      const votes = this.db.prepare('SELECT voter, still, near, at FROM incident_votes WHERE incident = ?').all(id) as unknown as SavedIncident['votes'];
      out.push({ ...r, votes });
    }
    this.changed.clear();
    return out;
  }
  keepChanges(list: SavedIncident[]) { for (const i of list) this.changed.add(i.id); }
  /** Load saved reports back after a restart; ones already here are left as they are. */
  restore(list: SavedIncident[]) {
    const ins = this.db.prepare(`INSERT OR IGNORE INTO incidents (id, kind, lat, lng, created, expires, confirms, gone, reporter, near, reward, reward_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const vote = this.db.prepare('INSERT OR IGNORE INTO incident_votes (incident, voter, still, near, at) VALUES (?, ?, ?, ?, ?)');
    let n = 0;
    for (const i of list) {
      if (ins.run(i.id, i.kind, i.lat, i.lng, i.created, i.expires, i.confirms, i.gone ?? 0, i.reporter ?? null, i.near ?? 0, i.reward ?? 0, i.reward_at ?? null).changes) n++;
      for (const v of i.votes ?? []) vote.run(i.id, v.voter, v.still, v.near, v.at);
    }
    return n;
  }

  /** A member's rewarded reports today, to say how many are left. */
  rewardedToday(uid: string, now: number): number {
    const dayStart = Date.parse(new Date(now + 3_600_000).toISOString().slice(0, 10)) - 3_600_000;
    return (this.db.prepare('SELECT COUNT(*) AS n FROM incidents WHERE reporter = ? AND reward = 1 AND reward_at >= ?').get(uid, dayStart) as { n: number }).n;
  }
}

interface Row { id: string; kind: string; lat: number; lng: number; created: number; expires: number; confirms: number; reporter: string | null; near: number; reward: number }
const toIncident = (r: Row): Incident => ({ id: r.id, kind: r.kind as IncidentKind, lat: r.lat, lng: r.lng, createdAt: r.created, expiresAt: r.expires, confirms: r.confirms });
