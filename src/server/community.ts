/**
 * Members, chat and app counters for the mobile app when Firebase is not configured.
 * Passwords are kept only as scrypt hashes; a session is a random token whose hash is stored.
 * With Firebase set up (FIREBASE_* variables), sign-in and chat move to Firebase and this stays as the fallback.
 */
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const VEHICLES = ['car', 'moto', 'foot', 'taxi', 'bus'] as const;
export const ROOMS = ['kinshasa', 'gombe', 'limete', 'lemba', 'ngaliema', 'masina', 'kalamu'] as const;
export type Room = typeof ROOMS[number];

export interface Member { id: string; name: string; email: string; commune: string; vehicle: string; createdAt: number }
export interface MediaRef { id: string; kind: 'image' | 'voice'; durS: number | null }
export interface Message { id: string; room: string; userId: string; name: string; text: string; createdAt: number; sample: boolean; media?: MediaRef | null }

const day = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10);   // Kinshasa day (UTC+1)
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 32, { N: 16384 });
  return `s1$${salt.toString('base64')}$${h.toString('base64')}`;
}
function checkPassword(pw: string, stored: string) {
  const [v, s, h] = stored.split('$');
  if (v !== 's1' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  const got = crypto.scryptSync(pw, Buffer.from(s, 'base64'), want.length, { N: 16384 });
  return crypto.timingSafeEqual(want, got);
}

/** Sample lines shown in an empty chat, marked as examples in the app. */
const SAMPLES: Array<[Room, string, string, number]> = [
  ['kinshasa', 'Kinshasa Flow', 'Mbote! Awa bato ya Kinshasa bayebisanaka nzela. Bienvenue : partagez ici l’état des routes.', 95],
  ['kinshasa', 'Papy (taxi)', 'Échangeur ya Limete ezali kokangama makasi, bóleka na Poids Lourds.', 41],
  ['kinshasa', 'Nicole', 'Merci ! Boulevard du 30 Juin fluide vers Gombe pour le moment.', 33],
  ['kinshasa', 'Jonathan (moto)', 'Polisi azali na rond-point Victoire, bókeba.', 18],
  ['limete', 'Papy (taxi)', 'Masini ebebi na Lumumba, nzela ya kozonga ekangami.', 26],
  ['gombe', 'Grâce', 'Travaux av. de la Justice, une seule voie ouverte.', 52],
];

export class Community {
  /** Counts added since the last save, per day, so saves add to the stored totals instead of replacing them. */
  private pending = new Map<string, Record<string, number>>();
  constructor(private db: DatabaseSync, now = Date.now()) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, commune TEXT NOT NULL DEFAULT '',
        vehicle TEXT NOT NULL DEFAULT 'car', pass TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, member TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, room TEXT NOT NULL, member TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
        created INTEGER NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS messages_room ON messages (room, created);
      CREATE TABLE IF NOT EXISTS counters (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what));`);
    if (!(db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>).some(c => c.name === 'media')) db.exec('ALTER TABLE messages ADD COLUMN media TEXT');
    const has = db.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number };
    if (!has.n) {
      const ins = db.prepare('INSERT INTO messages (id, room, member, name, text, created, sample) VALUES (?, ?, ?, ?, ?, ?, 1)');
      for (const [room, name, text, minAgo] of SAMPLES) ins.run(crypto.randomUUID().slice(0, 12), room, 'sample', name, text, now - minAgo * 60_000);
    }
  }

  signup(input: { name?: unknown; email?: unknown; password?: unknown; commune?: unknown; vehicle?: unknown }, now: number):
    { member: Member; token: string } | { error: string } {
    const name = String(input.name ?? '').trim().slice(0, 40);
    const email = String(input.email ?? '').trim().toLowerCase().slice(0, 120);
    const password = String(input.password ?? '');
    const commune = String(input.commune ?? '').trim().slice(0, 40);
    const vehicle = VEHICLES.includes(input.vehicle as never) ? String(input.vehicle) : 'car';
    if (name.length < 2) return { error: 'name' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'email' };
    if (password.length < 6 || password.length > 200) return { error: 'password' };
    if (this.db.prepare('SELECT 1 FROM members WHERE email = ?').get(email)) return { error: 'exists' };
    const id = crypto.randomUUID();
    this.db.prepare('INSERT INTO members (id, name, email, commune, vehicle, pass, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, email, commune, vehicle, hashPassword(password), now);
    this.count('signup', now);
    return { member: { id, name, email, commune, vehicle, createdAt: now }, token: this.session(id, now) };
  }

  login(emailIn: unknown, password: unknown, now: number): { member: Member; token: string } | null {
    const row = this.db.prepare('SELECT * FROM members WHERE email = ?').get(String(emailIn ?? '').trim().toLowerCase()) as Row | undefined;
    if (!row || !checkPassword(String(password ?? ''), row.pass)) return null;
    this.count('login', now);
    return { member: toMember(row), token: this.session(row.id, now) };
  }
  private session(member: string, now: number) {
    const token = crypto.randomBytes(24).toString('base64url');
    this.db.prepare('INSERT INTO sessions (token, member, created) VALUES (?, ?, ?)').run(sha(token), member, now);
    return token;
  }
  me(token: string | undefined): Member | null {
    if (!token) return null;
    const row = this.db.prepare('SELECT m.* FROM sessions s JOIN members m ON m.id = s.member WHERE s.token = ?').get(sha(token)) as Row | undefined;
    return row ? toMember(row) : null;
  }
  /** Deletes a member of this server and their sign-in sessions (account deletion). */
  remove(id: string) { this.db.prepare('DELETE FROM sessions WHERE member = ?').run(id); this.db.prepare('DELETE FROM members WHERE id = ?').run(id); }
  logout(token: string | undefined) { if (token) this.db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(token)); }

  messages(room: string, after: number, limit = 60): Message[] {
    return (this.db.prepare('SELECT * FROM (SELECT * FROM messages WHERE room = ? AND created > ? ORDER BY created DESC LIMIT ?) ORDER BY created')
      .all(room, after, limit) as unknown as MsgRow[]).map(toMessage);
  }
  post(room: Room, m: Member, textIn: string, now: number, media: MediaRef | null = null): Message {
    const text = textIn.replace(/\s+/g, ' ').trim().slice(0, 500);
    const id = crypto.randomUUID().slice(0, 12);
    this.db.prepare('INSERT INTO messages (id, room, member, name, text, created, media) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, room, m.id, m.name, text, now, media ? JSON.stringify(media) : null);
    this.count('message', now);
    return { id, room, userId: m.id, name: m.name, text, createdAt: now, sample: false, media };
  }

  count(what: string, now: number, by = 1) {
    this.db.prepare('INSERT INTO counters (day, what, n) VALUES (?, ?, ?) ON CONFLICT(day, what) DO UPDATE SET n = n + excluded.n').run(day(now), what, by);
    const d = this.pending.get(day(now)) ?? {}; d[what] = (d[what] ?? 0) + by; this.pending.set(day(now), d);
  }
  counts(now: number) {
    const today = day(now);
    const rows = this.db.prepare('SELECT what, n FROM counters WHERE day = ?').all(today) as Array<{ what: string; n: number }>;
    const tdy = Object.fromEntries(rows.map(r => [r.what, r.n])) as Record<string, number>;
    const total = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n;
    const lastWeek = this.db.prepare('SELECT day, what, n FROM counters WHERE day >= ? ORDER BY day').all(day(now - 6 * 86_400_000)) as Array<{ day: string; what: string; n: number }>;
    return {
      // Members who signed up here, or through Firebase (counted by the app when it creates the profile).
      members: Math.max(total('SELECT COUNT(*) AS n FROM members'), total("SELECT COALESCE(SUM(n), 0) AS n FROM counters WHERE what = 'signup'")),
      messages: total('SELECT COUNT(*) AS n FROM messages WHERE sample = 0'),
      today: tdy,
      week: lastWeek,
      communes: this.db.prepare("SELECT commune, COUNT(*) AS n FROM members WHERE commune != '' GROUP BY commune ORDER BY n DESC LIMIT 8").all() as Array<{ commune: string; n: number }>,
      vehicles: this.db.prepare('SELECT vehicle, COUNT(*) AS n FROM members GROUP BY vehicle ORDER BY n DESC').all() as Array<{ vehicle: string; n: number }>,
    };
  }

  /** Counts added since the last call, per day; the saved totals are increased by these. */
  takeCounters(): Array<{ day: string; counts: Record<string, number> }> {
    const out = [...this.pending].map(([d, counts]) => ({ day: d, counts }));
    this.pending.clear();
    return out;
  }
  keepCounters(list: Array<{ day: string; counts: Record<string, number> }>) {
    for (const x of list) { const d = this.pending.get(x.day) ?? {}; for (const [w, n] of Object.entries(x.counts)) d[w] = (d[w] ?? 0) + n; this.pending.set(x.day, d); }
  }
  /** Load saved counters back after a restart (the larger count wins). */
  restoreCounters(list: Array<{ day: string; counts: Record<string, number> }>) {
    const up = this.db.prepare('INSERT INTO counters (day, what, n) VALUES (?, ?, ?) ON CONFLICT(day, what) DO UPDATE SET n = MAX(n, excluded.n)');
    for (const d of list) for (const [what, n] of Object.entries(d.counts)) if (Number.isFinite(n)) up.run(d.day, what, n);
  }
}


interface Row { id: string; name: string; email: string; commune: string; vehicle: string; pass: string; created: number }
interface MsgRow { id: string; room: string; member: string; name: string; text: string; created: number; sample: number; media: string | null }
const toMember = (r: Row): Member => ({ id: r.id, name: r.name, email: r.email, commune: r.commune, vehicle: r.vehicle, createdAt: r.created });
const toMessage = (r: MsgRow): Message => ({ id: r.id, room: r.room, userId: r.member, name: r.name, text: r.text, createdAt: r.created, sample: !!r.sample, media: r.media ? JSON.parse(r.media) as MediaRef : null });
