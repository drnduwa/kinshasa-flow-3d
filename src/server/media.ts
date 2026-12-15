/**
 * Pictures and voice notes sent in chat. Each file is small (pictures are shrunk on the phone, voice notes stop at
 * 60 seconds), so it is kept as one Firestore document when Firestore is set up (it survives restarts at no cost on
 * the free plan), otherwise in the server's SQLite file. Files are served under a random id.
 */
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DocStore } from './persist.ts';

export type MediaKind = 'image' | 'voice';
export interface MediaFile { id: string; kind: MediaKind; mime: string; data: string /* base64 */; uid: string; durS: number | null; at: number }
export interface MediaStore { save(f: MediaFile): Promise<void>; get(id: string): Promise<MediaFile | null> }

/** Largest file accepted, in bytes: a shrunk picture is about 150 KB, a 60-second voice note about 250 KB. */
export const MEDIA_MAX = { image: 450_000, voice: 700_000 } as const;
export const VOICE_MAX_S = 60;
const MIME: Record<MediaKind, RegExp> = { image: /^image\/(jpeg|png|webp)$/, voice: /^audio\/(webm|ogg|mp4|mpeg|aac|x-m4a)$/ };

/** Check a data: URL sent by the app and turn it into a file record, or say what is wrong. */
export function parseMedia(kind: unknown, dataUrl: unknown, durS: unknown, uid: string, now: number): MediaFile | { error: string } {
  if (kind !== 'image' && kind !== 'voice') return { error: 'kind' };
  const m = /^data:([a-z0-9/+.-]+)(?:;[a-z0-9=.-]+)*;base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl ?? ''));
  if (!m) return { error: 'data' };
  const mime = m[1].toLowerCase();
  if (!MIME[kind].test(mime)) return { error: 'type' };
  const bytes = Math.floor(m[2].length * 3 / 4);
  if (bytes > MEDIA_MAX[kind]) return { error: 'too_big' };
  let dur: number | null = null;
  if (kind === 'voice') {
    dur = Number(durS);
    if (!Number.isFinite(dur) || dur <= 0) return { error: 'duration' };
    if (dur > VOICE_MAX_S + 1) return { error: 'too_long' };
    dur = Math.round(dur);
  }
  return { id: crypto.randomBytes(9).toString('base64url'), kind, mime, data: m[2], uid, durS: dur, at: now };
}

export function sqliteMedia(db: DatabaseSync): MediaStore {
  db.exec('CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  return {
    async save(f) { db.prepare('INSERT INTO media (id, data) VALUES (?, ?)').run(f.id, JSON.stringify(f)); },
    async get(id) { const r = db.prepare('SELECT data FROM media WHERE id = ?').get(id) as { data: string } | undefined; return r ? JSON.parse(r.data) as MediaFile : null; },
  };
}

export function docsMedia(docs: DocStore): MediaStore {
  // A small memory cache so a picture viewed by many people costs one Firestore read.
  const cache = new Map<string, MediaFile>(); let bytes = 0;
  const keep = (f: MediaFile) => {
    cache.set(f.id, f); bytes += f.data.length;
    while (bytes > 40_000_000 && cache.size) { const [k, v] = cache.entries().next().value!; cache.delete(k); bytes -= v.data.length; }
  };
  return {
    async save(f) { await docs.write([{ col: 'chat_media', id: f.id, data: { ...f } }]); keep(f); },
    async get(id) {
      const hit = cache.get(id); if (hit) return hit;
      const d = await docs.get('chat_media', id); if (!d) return null;
      const f = d as unknown as MediaFile; keep(f); return f;
    },
  };
}
