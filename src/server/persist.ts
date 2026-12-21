/**
 * Keeps the traffic data for good in Cloud Firestore, so a restart of the free server loses nothing:
 * street-segment speeds summed per hour (never GPS points), segment free-flow speeds, street reports with their
 * votes and reward outcome, the app's daily counters, and recent Google traffic answers.
 *
 * The server keeps working from its SQLite copy; changes are written in batches every few minutes (and when the
 * server stops), and loaded back when it starts. Writes stay well inside Firebase's free daily allowance.
 */
import type { Store, HourRow, SegmentRow } from './store.ts';
import type { Incidents, SavedIncident } from './incidents.ts';
import type { Community } from './community.ts';
import { adminCredential } from './admin-cred.ts';

/** The few document operations needed, so tests can use a memory copy instead of Firestore. */
export interface DocStore {
  /** null deletes; with add, the numbers under `counts` are added to what is stored instead of replacing it. */
  write(ops: Array<{ col: string; id: string; data: Record<string, unknown> | null; add?: boolean }>): Promise<void>;
  since(col: string, field: string, from: number, limit: number): Promise<Array<Record<string, unknown>>>;
  before(col: string, field: string, until: number, limit: number): Promise<string[]>;
  all(col: string, limit: number): Promise<Array<Record<string, unknown>>>;
  get(col: string, id: string): Promise<Record<string, unknown> | null>;
}

export function memoryDocs(): DocStore & { data: Map<string, Map<string, Record<string, unknown>>> } {
  const data = new Map<string, Map<string, Record<string, unknown>>>();
  const c = (col: string) => { if (!data.has(col)) data.set(col, new Map()); return data.get(col)!; };
  return {
    data,
    async write(ops) {
      for (const o of ops) {
        if (!o.data) { c(o.col).delete(o.id); continue; }
        if (o.add) {
          const cur = c(o.col).get(o.id) ?? { ...o.data, counts: {} }, counts = { ...(cur.counts as Record<string, number>) };
          for (const [k, n] of Object.entries(o.data.counts as Record<string, number>)) counts[k] = (counts[k] ?? 0) + n;
          c(o.col).set(o.id, { ...cur, counts });
        } else c(o.col).set(o.id, structuredClone(o.data));
      }
    },
    async since(col, f, from, limit) { return [...c(col).values()].filter(d => Number(d[f]) >= from).slice(0, limit).map(d => structuredClone(d)); },
    async before(col, f, until, limit) { return [...c(col).entries()].filter(([, d]) => Number(d[f]) < until).slice(0, limit).map(([id]) => id); },
    async all(col, limit) { return [...c(col).values()].slice(0, limit).map(d => structuredClone(d)); },
    async get(col, id) { const d = c(col).get(id); return d ? structuredClone(d) : null; },
  };
}

export async function firestoreDocs(serviceAccountJson: string, prefix = ''): Promise<DocStore> {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ credential: await adminCredential(serviceAccountJson) });
  const db = getFirestore(app);
  /** On a shared Firebase project (the original Kinshasa Flow site), this app's data sits in its own prefixed collections. */
  const coll = (name: string) => db.collection(prefix + name);
  return {
    async write(ops) {
      for (let i = 0; i < ops.length; i += 400) {
        const b = db.batch();
        for (const o of ops.slice(i, i + 400)) {
          const ref = coll(o.col).doc(o.id);
          if (!o.data) b.delete(ref);
          else if (o.add) b.set(ref, { ...o.data, counts: Object.fromEntries(Object.entries(o.data.counts as Record<string, number>).map(([k, n]) => [k, FieldValue.increment(n)])) }, { merge: true });
          else b.set(ref, o.data);
        }
        await b.commit();
      }
    },
    async since(col, f, from, limit) { return (await coll(col).where(f, '>=', from).limit(limit).get()).docs.map(d => d.data()); },
    async before(col, f, until, limit) { return (await coll(col).where(f, '<', until).limit(limit).get()).docs.map(d => d.id); },
    async all(col, limit) { return (await coll(col).limit(limit).get()).docs.map(d => d.data()); },
    async get(col, id) { const d = await coll(col).doc(id).get(); return d.exists ? d.data()! : null; },
  };
}

const COL = { hours: 'traffic_hours', segs: 'traffic_segments', reports: 'reports', counters: 'counters', google: 'google_traffic' };
const WEEK = 7 * 86_400_000;
const safeId = (s: string) => s.replace(/[/.#$[\]]/g, '_');

export interface PersistOpts { maxWritesPerDay?: number; keepWeeks?: number; log?: (m: string) => void }

export class Persistence {
  private writesDay = ''; private writes = 0; private lastPrune = 0;
  private readonly max: number; private readonly keepWeeks: number; private readonly log: (m: string) => void;
  constructor(private docs: DocStore, private parts: { store: Store; incidents: Incidents; community: Community }, o: PersistOpts = {}) {
    // Firebase's free plan allows 20,000 writes a day; leave room for the wallet, chat and sign-ups.
    this.max = o.maxWritesPerDay ?? 12_000; this.keepWeeks = o.keepWeeks ?? 8; this.log = o.log ?? (() => {});
  }

  /** Load what was saved: the last 6 weeks of hourly speeds, all segments seen, reports from the last 2 days, all counters. */
  async load(now: number) {
    const [segs, hours, reports, counters] = await Promise.all([
      this.docs.all(COL.segs, 50_000), this.docs.since(COL.hours, 'hour', now - 6 * WEEK, 50_000),
      this.docs.since(COL.reports, 'expires', now - 2 * 86_400_000, 5_000), this.docs.all(COL.counters, 5_000),
    ]);
    const h = this.parts.store.restore(segs as unknown as SegmentRow[], hours as unknown as HourRow[]);
    const r = this.parts.incidents.restore(reports as unknown as SavedIncident[]);
    this.parts.community.restoreCounters(counters as unknown as Array<{ day: string; counts: Record<string, number> }>);
    return { segments: segs.length, hours: h, reports: r, days: counters.length };
  }

  /** Write what changed since the last save. Kept for the next try if it fails or the day's write budget is spent. */
  async flush(now: number) {
    const day = new Date(now + 3_600_000).toISOString().slice(0, 10);
    if (day !== this.writesDay) { this.writesDay = day; this.writes = 0; }
    const t = this.parts.store.takeChanges(), inc = this.parts.incidents.takeChanges(), cnt = this.parts.community.takeCounters();
    const ops = [
      ...t.segments.map(s => ({ col: COL.segs, id: safeId(s.seg), data: { ...s } as Record<string, unknown> })),
      ...t.hours.map(h => ({ col: COL.hours, id: safeId(`${h.seg}_${h.hour}_${h.vehicle}`), data: { ...h } as Record<string, unknown> })),
      ...inc.map(i => ({ col: COL.reports, id: safeId(i.id), data: { ...i } as Record<string, unknown> })),
      ...cnt.map(c => ({ col: COL.counters, id: c.day, data: { ...c } as Record<string, unknown>, add: true })),
    ];
    const back = () => { this.parts.store.keepChanges(t); this.parts.incidents.keepChanges(inc); this.parts.community.keepCounters(cnt); };
    if (!ops.length) return 0;
    if (this.writes + ops.length > this.max) { back(); this.log(`Saving held back: ${this.writes} writes today, limit ${this.max}`); return 0; }
    try { await this.docs.write(ops); this.writes += ops.length; }
    catch (e) { back(); this.log(`Saving traffic data failed: ${(e as Error).message}`); return 0; }
    if (now - this.lastPrune > 6 * 3_600_000) { this.lastPrune = now; await this.prune(now).catch(e => this.log(`Pruning failed: ${(e as Error).message}`)); }
    return ops.length;
  }

  /** Keep hourly speeds for `keepWeeks` weeks, reports for 2 days after they end, Google answers for a day. */
  async prune(now: number) {
    const old = await this.docs.before(COL.hours, 'hour', now - this.keepWeeks * WEEK, 400);
    const gone = await this.docs.before(COL.reports, 'expires', now - 2 * 86_400_000, 400);
    const google = await this.docs.before(COL.google, 'at', now - 86_400_000, 400);
    const ops = [...old.map(id => ({ col: COL.hours, id, data: null })), ...gone.map(id => ({ col: COL.reports, id, data: null })),
      ...google.map(id => ({ col: COL.google, id, data: null }))];
    if (ops.length) { await this.docs.write(ops); this.writes += ops.length; }
    return ops.length;
  }
}

/** A shared cache for Google traffic answers, so a recent answer is reused instead of a new paid call, even after a restart. */
export function docCache(docs: DocStore, ttlMs = 15 * 60_000) {
  return {
    get: async <T>(key: string, now: number): Promise<T | null> => {
      const d = await docs.get(COL.google, safeId(key)).catch(() => null);
      return d && now - Number(d.at) < ttlMs ? JSON.parse(String(d.v)) as T : null;
    },
    set: async (key: string, v: unknown, now: number) => {
      await docs.write([{ col: COL.google, id: safeId(key), data: { at: now, v: JSON.stringify(v) } }]).catch(() => {});
    },
  };
}
