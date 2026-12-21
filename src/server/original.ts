/**
 * The original Kinshasa Flow site (www.kinshasaflow.online) keeps its members on its own Firebase project,
 * "KINFLOW ORIGINAL". When this app is given that project's keys, it signs people in there, so the old site's
 * members log in with the accounts they already have, and both apps share the same accounts.
 *
 * This app's own data then sits in collections that start with "kf_", beside the old site's and never in them.
 * Every member starts here with the welcome tokens, whatever they had on the old site (Dr's choice, 21 Dec 2026).
 * The carry-over below stays off unless CARRYOVER_* rates are set, and the app no longer shows it.
 */
import { adminCredential } from './admin-cred.ts';
import type { WalletStore } from './wallet.ts';

/** The original project's public web-app settings (identifiers, not secrets). Its web API key comes from the environment. */
export const ORIGINAL = {
  projectId: 'studio-874039458-d0447',
  authDomain: 'studio-874039458-d0447.firebaseapp.com',
  appId: '1:196367644911:web:74bd118b2cb442b1dc031a',
  messagingSenderId: '196367644911',
  storageBucket: 'studio-874039458-d0447.firebasestorage.app',
};
export const ORIGINAL_PREFIX = 'kf_';

export interface OriginalSettings { firebase: Record<string, string>; serviceAccount: string; prefix: string }

/**
 * Two ways to switch the app over to the original project:
 * - on Google Cloud Run inside that project, FIREBASE_ORIGINAL=adc: no key file; the web API key is read from Firebase
 *   with the service's own identity (or given in FIREBASE_ORIGINAL_API_KEY);
 * - anywhere else, FIREBASE_ORIGINAL_API_KEY and FIREBASE_ORIGINAL_SERVICE_ACCOUNT (a key for that project).
 * Anything else leaves the app on its own project as before.
 */
export async function originalSettings(env: Record<string, string | undefined>, log: (m: string) => void = () => {},
  fetchKey: () => Promise<string | null> = webApiKey): Promise<OriginalSettings | null> {
  let key = env.FIREBASE_ORIGINAL_API_KEY?.trim(), sa = env.FIREBASE_ORIGINAL_SERVICE_ACCOUNT?.trim();
  if (env.FIREBASE_ORIGINAL?.trim() === 'adc') {
    sa = 'adc';
    if (!key) { try { key = (await fetchKey()) ?? undefined; } catch (e) { log(`Old site accounts: could not read the web API key (${(e as Error).message}).`); } }
    if (!key) { log('Old site accounts: no web API key (set FIREBASE_ORIGINAL_API_KEY), so the app stays on its own project.'); return null; }
    return { firebase: { ...ORIGINAL, apiKey: key }, serviceAccount: sa, prefix: ORIGINAL_PREFIX };
  }
  if (!key && !sa) return null;
  if (!key || !sa) { log(`Old site accounts: ${!key ? 'FIREBASE_ORIGINAL_API_KEY' : 'FIREBASE_ORIGINAL_SERVICE_ACCOUNT'} is missing, so the app stays on its own project.`); return null; }
  let pid = '';
  try { pid = String(JSON.parse(sa).project_id ?? ''); } catch { log('Old site accounts: FIREBASE_ORIGINAL_SERVICE_ACCOUNT is not valid JSON, so the app stays on its own project.'); return null; }
  if (pid !== ORIGINAL.projectId) { log(`Old site accounts: the key is for project "${pid}", not ${ORIGINAL.projectId}, so the app stays on its own project.`); return null; }
  return { firebase: { ...ORIGINAL, apiKey: key }, serviceAccount: sa, prefix: ORIGINAL_PREFIX };
}

/** The original web app's API key, read from the Firebase Management API with the service's own Google identity. */
async function webApiKey(): Promise<string | null> {
  const { applicationDefault } = await import('firebase-admin/app');
  const { access_token } = await applicationDefault().getAccessToken();
  const r = await fetch(`https://firebase.googleapis.com/v1beta1/projects/${ORIGINAL.projectId}/webApps/${ORIGINAL.appId}/config`, { headers: { authorization: `Bearer ${access_token}` } });
  if (!r.ok) throw new Error(`Firebase answered ${r.status}`);
  const j = await r.json() as { apiKey?: string };
  return j.apiKey || null;
}

export interface OldAccount {
  fc: number; stars: number;
  pass: { type: string; until: number } | null;
  carried: { at: number; tokens: number; moved: boolean } | null;
}
export interface CarryRules { fcPerToken: number; tokensPerStar: number; move: boolean }
export interface OldSite {
  members(now: number): Promise<number | null>;
  account(sub: string, now: number): Promise<OldAccount | null>;
  /** Tokens a balance is worth under the rules (0 when no rate is set). */
  worth(a: { fc: number; stars: number }): number;
  rules: CarryRules | null;
  carry(sub: string, uid: string, wallet: WalletStore, now: number): Promise<{ tokens: number; balance: number | null } | { error: 'off' | 'none' | 'done' }>;
}

/** Carry-over rules from the environment: CARRYOVER_FC_PER_TOKEN (FC for 1 token), CARRYOVER_TOKENS_PER_STAR, CARRYOVER_MOVE=1. */
export function carryRules(env: Record<string, string | undefined>): CarryRules | null {
  const fc = Number(env.CARRYOVER_FC_PER_TOKEN), st = Number(env.CARRYOVER_TOKENS_PER_STAR);
  const fcPerToken = Number.isFinite(fc) && fc > 0 ? fc : 0, tokensPerStar = Number.isFinite(st) && st > 0 ? st : 0;
  if (!fcPerToken && !tokensPerStar) return null;
  return { fcPerToken, tokensPerStar, move: env.CARRYOVER_MOVE === '1' };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const ms = (v: unknown): number => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return Date.parse(v) || 0;
  const t = v as { toMillis?: () => number; _seconds?: number; seconds?: number };
  return t.toMillis?.() ?? ((t._seconds ?? t.seconds ?? 0) * 1000);
};

/** Reads an old-site profile into what this app shows. */
export function readOld(d: Record<string, unknown> | null, now: number): Omit<OldAccount, 'carried'> | null {
  if (!d) return null;
  const until = ms(d.passExpiresAt);
  return { fc: Math.max(0, Math.floor(num(d.walletBalanceCDF))), stars: Math.max(0, Math.floor(num(d.currentStarsBalance))),
    pass: d.hasActivePass === true && until > now ? { type: String(d.passType ?? ''), until } : null };
}

export function worthOf(rules: CarryRules | null, a: { fc: number; stars: number }) {
  if (!rules) return 0;
  return (rules.fcPerToken ? Math.floor(a.fc / rules.fcPerToken) : 0) + Math.floor(a.stars * rules.tokensPerStar);
}

export async function oldSite(serviceAccountJson: string, rules: CarryRules | null, prefix = ORIGINAL_PREFIX): Promise<OldSite> {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps().find(a => a.name === 'original') ?? initializeApp({ credential: await adminCredential(serviceAccountJson) }, 'original');
  const db = getFirestore(app), auth = getAuth(app);
  const done = (sub: string) => db.collection(`${prefix}carryover`).doc(sub);
  let count: { n: number; at: number } | null = null;

  return {
    rules,
    worth: a => worthOf(rules, a),
    async members(now) {
      if (count && now - count.at < 10 * 60_000) return count.n;
      try {
        let n = 0, page: string | undefined;
        do { const r = await auth.listUsers(1000, page); n += r.users.filter(u => u.providerData.length > 0).length; page = r.pageToken; } while (page && n < 1_000_000);
        count = { n, at: now }; return n;
      } catch { return count?.n ?? null; }
    },
    async account(sub, now) {
      const [p, c] = await Promise.all([db.collection('users').doc(sub).get(), done(sub).get()]);
      const a = readOld(p.exists ? p.data()! : null, now);
      if (!a) return null;
      const cd = c.exists ? c.data()! : null;
      return { ...a, carried: cd ? { at: num(cd.at), tokens: num(cd.tokens), moved: cd.moved === true } : null };
    },
    async carry(sub, uid, wallet, now) {
      if (!rules) return { error: 'off' } as const;
      // One carry-over per member: the record is written in the same transaction that reads (and, when moving, empties) the old balance.
      const res = await db.runTransaction(async (tx): Promise<{ tokens: number; again: boolean } | { error: 'none' }> => {
        const [p, c] = await Promise.all([tx.get(db.collection('users').doc(sub)), tx.get(done(sub))]);
        // Already carried: re-applying the same ledger line is a no-op, and repairs a credit that failed after the record.
        if (c.exists) return { tokens: num(c.data()!.tokens), again: true };
        const a = readOld(p.exists ? p.data()! : null, now);
        const tokens = a ? worthOf(rules, a) : 0;
        if (!a || tokens <= 0) return { error: 'none' };
        tx.set(done(sub), { at: now, fc: a.fc, stars: a.stars, tokens, moved: rules.move, uid });
        if (rules.move) {
          tx.update(p.ref, { walletBalanceCDF: 0, currentStarsBalance: 0, totalStarsUsed: FieldValue.increment(a.stars) });
          tx.set(p.ref.collection('wallet_transactions').doc(`kf-carryover-${now}`), {
            userId: sub, type: 'transfer_out', amount: -a.fc, stars: -a.stars, currency: 'CDF',
            description: `Transféré vers la nouvelle app Kinshasa Flow (${tokens} jetons)`, createdAt: FieldValue.serverTimestamp(),
          });
        }
        return { tokens, again: false };
      });
      if ('error' in res) return res;
      const balance = await wallet.apply(uid, res.tokens, 'carryover', 'carryover', now);
      return res.again ? { error: 'done' as const } : { tokens: res.tokens, balance };
    },
  };
}
