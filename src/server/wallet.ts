/**
 * Token wallet. New members get a welcome balance; asking the AI assistant and calculating a route with traffic
 * cost tokens; a street report earns a few once another member confirms it. When tokens run out, the member buys a pack through the payment
 * provider (OPTGateway; a built-in test checkout until the live keys and API details are set).
 *
 * Balances live in Cloud Firestore when FIREBASE_SERVICE_ACCOUNT is set (they survive restarts), otherwise in the
 * server's SQLite file (reset when a free Render instance restarts). Every change is a ledger line, and a payment
 * is credited once only, by its reference.
 */
import { adminCredential } from './admin-cred.ts';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const TOKENS = {
  welcome: Number(process.env.TOKENS_WELCOME ?? 50),
  cost: { assistant: Number(process.env.TOKENS_COST_ASSISTANT ?? 2), route: Number(process.env.TOKENS_COST_ROUTE ?? 1) },
  /** A report earns tokens once another member at the spot confirms it; at most reportsPerDay rewarded reports a day. */
  earn: { report: Number(process.env.TOKENS_EARN_REPORT ?? 2), reportsPerDay: Number(process.env.TOKENS_REPORTS_PER_DAY ?? 5) },
};
/** Packs in Congolese francs. Prices to be set by Kinshasa Flow; these are starting values. */
export const PACKS = [
  { id: 'moke', name: 'Moke', tokens: 100, price: 1000, currency: 'CDF' },
  { id: 'monene', name: 'Monene', tokens: 300, price: 2500, currency: 'CDF', best: true },
  { id: 'mokonzi', name: 'Mokonzi', tokens: 1000, price: 7000, currency: 'CDF' },
] as const;
export const OPERATORS = ['mpesa', 'orange', 'airtel', 'afrimoney'] as const;

export interface LedgerLine { at: number; delta: number; reason: string; ref: string | null }
export interface Payment { id: string; uid: string; pack: string; tokens: number; amount: number; currency: string; operator: string; phone: string;
  status: 'pending' | 'paid' | 'failed'; provider: 'test' | 'optgateway'; createdAt: number; updatedAt: number;
  /** True when real money moved (OPTGateway live keys). Older records lack it: see isRealSale. */
  live?: boolean }
/** Live OPTGateway payments started on 15 Dec 2026 at 17:54 UTC (server log); earlier OPTGateway records were tests. */
export const LIVE_PAYMENTS_SINCE = Date.UTC(2026, 11, 15, 17, 54);
export const isRealSale = (p: Payment) => p.status === 'paid' && p.provider === 'optgateway' && (p.live ?? p.createdAt >= LIVE_PAYMENTS_SINCE);

export interface WalletStore {
  kind: 'firestore' | 'sqlite';
  /** Balance, creating the wallet with the welcome tokens the first time. */
  open(uid: string, now: number): Promise<number>;
  /** Adds delta (negative to spend). Refuses to go below zero; returns the new balance or null. A ref already used is ignored. */
  apply(uid: string, delta: number, reason: string, ref: string | null, now: number): Promise<number | null>;
  history(uid: string, limit?: number): Promise<LedgerLine[]>;
  savePayment(p: Payment): Promise<void>;
  payment(id: string): Promise<Payment | null>;
  /** Paid payments, newest first, for the revenue figures (no phone numbers leave the server). */
  paidPayments(limit?: number): Promise<Payment[]>;
  /** A member's profile picture as a data: URL (small JPEG), or null. */
  photo(uid: string): Promise<string | null>;
  setPhoto(uid: string, dataUrl: string | null): Promise<void>;
  /** Deletes a member's balance, token history and photo (account deletion). Payment records are kept for the accounts. */
  forget(uid: string): Promise<void>;
}

// ───────── SQLite ─────────
export function sqliteWallet(db: DatabaseSync): WalletStore {
  db.exec(`CREATE TABLE IF NOT EXISTS wallets (uid TEXT PRIMARY KEY, balance INTEGER NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT, at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ledger_ref ON ledger (uid, ref) WHERE ref IS NOT NULL;
    CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS photos (uid TEXT PRIMARY KEY, data TEXT NOT NULL);`);
  const s = {
    kind: 'sqlite' as const,
    async open(uid: string, now: number) {
      const row = db.prepare('SELECT balance FROM wallets WHERE uid = ?').get(uid) as { balance: number } | undefined;
      if (row) return row.balance;
      db.prepare('INSERT INTO wallets (uid, balance, created) VALUES (?, ?, ?)').run(uid, TOKENS.welcome, now);
      db.prepare('INSERT INTO ledger (uid, delta, reason, ref, at) VALUES (?, ?, ?, ?, ?)').run(uid, TOKENS.welcome, 'welcome', 'welcome', now);
      return TOKENS.welcome;
    },
    async apply(uid: string, delta: number, reason: string, ref: string | null, now: number) {
      const bal = await s.open(uid, now);
      if (ref && db.prepare('SELECT 1 FROM ledger WHERE uid = ? AND ref = ?').get(uid, ref)) return bal;
      if (bal + delta < 0) return null;
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE wallets SET balance = balance + ? WHERE uid = ?').run(delta, uid);
        db.prepare('INSERT INTO ledger (uid, delta, reason, ref, at) VALUES (?, ?, ?, ?, ?)').run(uid, delta, reason, ref, now);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return bal + delta;
    },
    async history(uid: string, limit = 20) {
      return (db.prepare('SELECT at, delta, reason, ref FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT ?').all(uid, limit) as unknown as LedgerLine[]);
    },
    async savePayment(p: Payment) { db.prepare('INSERT INTO payments (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(p.id, JSON.stringify(p)); },
    async payment(id: string) { const r = db.prepare('SELECT data FROM payments WHERE id = ?').get(id) as { data: string } | undefined; return r ? JSON.parse(r.data) as Payment : null; },
    async paidPayments(limit = 2000) {
      return (db.prepare('SELECT data FROM payments').all() as Array<{ data: string }>).map(r => JSON.parse(r.data) as Payment)
        .filter(p => p.status === 'paid').sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
    },
    async photo(uid: string) { const r = db.prepare('SELECT data FROM photos WHERE uid = ?').get(uid) as { data: string } | undefined; return r?.data ?? null; },
    async setPhoto(uid: string, data: string | null) {
      if (data) db.prepare('INSERT INTO photos (uid, data) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET data = excluded.data').run(uid, data);
      else db.prepare('DELETE FROM photos WHERE uid = ?').run(uid);
    },
    async forget(uid: string) {
      for (const t of ['wallets', 'ledger', 'photos']) db.prepare(`DELETE FROM ${t} WHERE uid = ?`).run(uid);
    },
  };
  return s;
}

// ───────── Firestore (firebase-admin) ─────────
export async function firestoreWallet(serviceAccountJson: string, prefix = ''): Promise<WalletStore> {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const app = getApps().find(a => a.name === 'wallet') ?? initializeApp({ credential: await adminCredential(serviceAccountJson) }, 'wallet');
  const db = getFirestore(app);
  const coll = (name: string) => db.collection(prefix + name);
  const wallet = (uid: string) => coll('wallets').doc(uid);
  const s: WalletStore = {
    kind: 'firestore',
    async open(uid, now) {
      return db.runTransaction(async tx => {
        const w = await tx.get(wallet(uid));
        if (w.exists) return Number(w.data()!.balance);
        tx.set(wallet(uid), { balance: TOKENS.welcome, createdAt: now });
        tx.set(wallet(uid).collection('ledger').doc('welcome'), { at: now, delta: TOKENS.welcome, reason: 'welcome', ref: 'welcome' });
        return TOKENS.welcome;
      });
    },
    async apply(uid, delta, reason, ref, now) {
      await s.open(uid, now);
      return db.runTransaction(async tx => {
        const w = await tx.get(wallet(uid)), bal = Number(w.data()?.balance ?? 0);
        const line = ref ? wallet(uid).collection('ledger').doc(ref.replace(/\//g, '_')) : wallet(uid).collection('ledger').doc();
        if (ref && (await tx.get(line)).exists) return bal;
        if (bal + delta < 0) return null;
        tx.update(wallet(uid), { balance: FieldValue.increment(delta) });
        tx.set(line, { at: now, delta, reason, ref });
        return bal + delta;
      });
    },
    async history(uid, limit = 20) {
      const q = await wallet(uid).collection('ledger').orderBy('at', 'desc').limit(limit).get();
      return q.docs.map(d => d.data() as LedgerLine);
    },
    async savePayment(p) { await coll('payments').doc(p.id).set(p); },
    async payment(id) { const d = await coll('payments').doc(id).get(); return d.exists ? d.data() as Payment : null; },
    async paidPayments(limit = 2000) {
      const q = await coll('payments').where('status', '==', 'paid').limit(limit).get();
      return q.docs.map(d => d.data() as Payment).sort((a, b) => b.createdAt - a.createdAt);
    },
    async photo(uid) { const d = await coll('photos').doc(uid).get(); return d.exists ? String(d.data()?.data ?? '') || null : null; },
    async setPhoto(uid, data) { const ref = coll('photos').doc(uid); if (data) await ref.set({ data, at: Date.now() }); else await ref.delete(); },
    async forget(uid) { await db.recursiveDelete(wallet(uid)); await coll('photos').doc(uid).delete(); },
  };
  return s;
}

export const newPaymentId = () => `KF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
export const maskPhone = (p: string) => p.replace(/\D/g, '').replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2');
