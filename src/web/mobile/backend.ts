/**
 * Accounts and chat. With Firebase settings from the server (/api/config), sign-in uses Firebase Authentication
 * (e-mail and Google) and chat uses Cloud Firestore. Without them, the app's own server keeps accounts and chat,
 * so the demo works before the Firebase project exists.
 */
export interface User { id: string; name: string; email: string; phone?: string; commune: string; vehicle: string; createdAt: number }
export interface MediaRef { id: string; kind: 'image' | 'voice'; durS: number | null }
export interface ChatMessage { id: string; room: string; userId: string; name: string; text: string; createdAt: number; sample?: boolean; media?: MediaRef | null }
export interface SignUp { name: string; email: string; password: string; commune: string; vehicle: string }
export type FirebaseSettings = Record<string, string>;

export interface Backend {
  kind: 'firebase' | 'local';
  current(): Promise<User | null>;
  signUp(s: SignUp): Promise<User>;
  signIn(email: string, password: string): Promise<User>;
  google?(): Promise<User>;
  /** Sign-up and sign-in with a phone number and a code sent by SMS (Firebase only, when switched on). */
  phone?: {
    send(e164: string): Promise<void>;
    confirm(code: string, extra?: Pick<User, 'name' | 'commune' | 'vehicle'>): Promise<User>;
  };
  signOut(): Promise<void>;
  /** Deletes the member's account and the data the app keeps on them, then signs out (App Store guideline 5.1.1(v)). */
  deleteAccount(): Promise<void>;
  /** Calls back with the room's latest messages whenever they change; returns a stop function. */
  watchRoom(room: string, cb: (msgs: ChatMessage[]) => void): () => void;
  send(room: string, user: User, text: string, media?: MediaRef | null): Promise<void>;
  memberCount?(): Promise<number>;
  /** Header that tells the server who is calling (empty for a visitor). */
  auth(): Promise<Record<string, string>>;
}

export class AuthError extends Error { constructor(public code: 'email' | 'password' | 'name' | 'exists' | 'credentials' | 'phone' | 'code' | 'toomany' | 'recent' | 'other') { super(code); } }

const count = (what: string) => fetch('/api/count', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ what }) }).catch(() => {});

// ───────── Local: the app's own server ─────────
export function localBackend(): Backend {
  const key = 'kf-token';
  const auth = () => ({ authorization: `Bearer ${localStorage.getItem(key) ?? ''}` });
  async function call<T>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...auth() }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new AuthError((['email', 'password', 'name', 'exists', 'credentials'].includes(j.error) ? j.error : 'other') as AuthError['code']);
    return j as T;
  }
  return {
    kind: 'local',
    async current() { if (!localStorage.getItem(key)) return null; try { return (await call<{ member: User }>('/api/me')).member; } catch { return null; } },
    async signUp(s) { const r = await call<{ member: User; token: string }>('/api/auth/signup', s); localStorage.setItem(key, r.token); return r.member; },
    async signIn(email, password) { const r = await call<{ member: User; token: string }>('/api/auth/login', { email, password }); localStorage.setItem(key, r.token); return r.member; },
    async signOut() { await call('/api/auth/logout', {}).catch(() => {}); localStorage.removeItem(key); },
    async deleteAccount() {
      const r = await fetch('/api/me', { method: 'DELETE', headers: auth() });
      if (!r.ok) throw new AuthError('other');
      localStorage.removeItem(key);
    },
    watchRoom(room, cb) {
      let stop = false, msgs: ChatMessage[] = [];
      const tick = async () => {
        if (stop) return;
        try {
          const after = msgs.at(-1)?.createdAt ?? 0;
          const r = await fetch(`/api/chat?room=${encodeURIComponent(room)}&after=${after}`).then(x => x.json()) as { messages: ChatMessage[] };
          if (r.messages.length) { msgs = [...msgs, ...r.messages].slice(-150); cb(msgs); } else if (!after) cb(msgs);
        } catch { /* try again on the next tick */ }
        if (!stop) setTimeout(tick, 2500);
      };
      void tick();
      return () => { stop = true; };
    },
    async send(room, _user, text, media) { await call('/api/chat', { room, text, media: media ?? undefined }); },
    async auth(): Promise<Record<string, string>> { const t = localStorage.getItem(key); return t ? { authorization: `Bearer ${t}` } : {}; },
  };
}

// ───────── Firebase: Authentication + Firestore ─────────
/** opts.prefix: on the original site's Firebase project, this app's profiles and chat live in their own "kf_" collections. */
export async function firebaseBackend(settings: FirebaseSettings, opts: { phone?: boolean; prefix?: string; oldSite?: boolean } = {}): Promise<Backend> {
  const P = opts.prefix ?? '';
  const [{ initializeApp }, A, F] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  const app = initializeApp(settings);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  await auth.authStateReady();

  const profile = async (u: import('firebase/auth').User, extra?: Partial<User>): Promise<User> => {
    // If Firestore refuses (rules not published yet), the member still gets in with the profile from sign-up.
    try { return await storedProfile(u, extra); } catch (e) {
      console.warn('Firestore profile unavailable', e);
      return { id: u.uid, name: extra?.name ?? u.displayName ?? defaultName(u), email: u.email ?? '', phone: u.phoneNumber ?? '', commune: extra?.commune ?? '', vehicle: extra?.vehicle ?? 'car',
        createdAt: Date.parse(u.metadata.creationTime ?? '') || Date.now() };
    }
  };
  /** A name for a member who gave none: the start of the e-mail, or "Membre" and the last digits of the phone. */
  const defaultName = (u: import('firebase/auth').User) => u.email ? u.email.split('@')[0] : u.phoneNumber ? `Membre ${u.phoneNumber.slice(-3)}` : 'Membre';
  const storedProfile = async (u: import('firebase/auth').User, extra?: Partial<User>): Promise<User> => {
    const ref = F.doc(db, `${P}users`, u.uid);
    const snap = await F.getDoc(ref);
    if (!snap.exists() || extra) {
      const p = { name: extra?.name ?? u.displayName ?? defaultName(u), email: u.email ?? '', phone: u.phoneNumber ?? '', commune: extra?.commune ?? '', vehicle: extra?.vehicle ?? 'car', createdAt: Date.now() };
      await F.setDoc(ref, p, { merge: true });
      if (!snap.exists()) void count('signup');
      return { id: u.uid, ...p };
    }
    const d = snap.data() as Omit<User, 'id'>;
    return { id: u.uid, ...d };
  };
  const wrap = (e: unknown): never => {
    const c = String((e as { code?: string }).code ?? '');
    throw new AuthError(c.includes('email-already') ? 'exists' : c.includes('invalid-email') ? 'email' : c.includes('weak-password') ? 'password'
      : c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') ? 'credentials' : 'other');
  };
  /** Phone numbers: an invisible reCAPTCHA check, then Firebase sends the code by SMS (billed per SMS beyond the free daily ones). */
  function phoneSignIn(): NonNullable<Backend['phone']> {
    let verifier: import('firebase/auth').RecaptchaVerifier | null = null;
    let pending: import('firebase/auth').ConfirmationResult | null = null;
    const phoneErr = (e: unknown): never => {
      const c = String((e as { code?: string }).code ?? '');
      throw new AuthError(c.includes('invalid-phone') || c.includes('missing-phone') ? 'phone' : c.includes('verification-code') || c.includes('code-expired') || c.includes('session-expired') ? 'code'
        : c.includes('too-many') || c.includes('quota') ? 'toomany' : 'other');
    };
    return {
      async send(e164) {
        try {
          if (!document.getElementById('recap')) { const d = document.createElement('div'); d.id = 'recap'; document.body.append(d); }
          verifier ??= new A.RecaptchaVerifier(auth, 'recap', { size: 'invisible' });
          pending = await A.signInWithPhoneNumber(auth, e164, verifier);
        } catch (e) { verifier?.clear(); verifier = null; document.getElementById('recap')?.remove(); return phoneErr(e); }
      },
      async confirm(code, extra) {
        if (!pending) throw new AuthError('code');
        try {
          const c = await pending.confirm(code.replace(/\D/g, ''));
          if (extra?.name?.trim()) await A.updateProfile(c.user, { displayName: extra.name.trim() });
          void count(extra ? 'signup-phone' : 'login');
          return await profile(c.user, extra ? { name: extra.name.trim(), commune: extra.commune, vehicle: extra.vehicle } : undefined);
        } catch (e) { if (e instanceof AuthError) throw e; return phoneErr(e); }
      },
    };
  }
  return {
    kind: 'firebase',
    async current() { return auth.currentUser ? profile(auth.currentUser) : null; },
    async signUp(s) {
      if (s.name.trim().length < 2) throw new AuthError('name');
      try {
        const c = await A.createUserWithEmailAndPassword(auth, s.email.trim(), s.password);
        await A.updateProfile(c.user, { displayName: s.name.trim() });
        return await profile(c.user, { name: s.name.trim(), commune: s.commune, vehicle: s.vehicle });
      } catch (e) { if (e instanceof AuthError) throw e; return wrap(e); }
    },
    async signIn(email, password) {
      try { const c = await A.signInWithEmailAndPassword(auth, email.trim(), password); void count('login'); return await profile(c.user); } catch (e) { return wrap(e); }
    },
    async google() {
      try { const c = await A.signInWithPopup(auth, new A.GoogleAuthProvider()); return await profile(c.user); } catch (e) { return wrap(e); }
    },
    phone: opts.phone ? phoneSignIn() : undefined,
    async signOut() { await A.signOut(auth); },
    async deleteAccount() {
      const u = auth.currentUser; if (!u) throw new AuthError('other');
      // The server removes the app's data (profile, tokens, photo) and, with its admin rights, the sign-in account itself.
      const r = await fetch('/api/me', { method: 'DELETE', headers: { authorization: `Bearer ${await u.getIdToken()}` } });
      if (!r.ok) throw new AuthError('other');
      const j = await r.json().catch(() => ({})) as { auth?: boolean };
      // If the server could not remove the sign-in account, the app does it (Firebase asks for a recent sign-in for that).
      if (!j.auth) {
        try { await A.deleteUser(u); } catch (e) {
          if (String((e as { code?: string }).code ?? '').includes('requires-recent-login')) { await A.signOut(auth); throw new AuthError('recent'); }
          throw new AuthError('other');
        }
      }
      await A.signOut(auth).catch(() => {});
    },
    watchRoom(room, cb) {
      // The example lines kept on the server open each room, so a new chat is not empty; members' messages come from Firestore.
      let samples: ChatMessage[] = [], live: ChatMessage[] = [];
      const emit = () => cb([...samples, ...live].sort((a, b) => a.createdAt - b.createdAt));
      fetch(`/api/chat?room=${encodeURIComponent(room)}`).then(r => r.json())
        .then((r: { messages: ChatMessage[] }) => { samples = r.messages.filter(m => m.sample); emit(); }).catch(() => {});
      const q = F.query(F.collection(db, `${P}rooms`, room, 'messages'), F.orderBy('createdAt', 'desc'), F.limit(80));
      return F.onSnapshot(q, snap => { live = snap.docs.map(d => ({ id: d.id, room, ...(d.data() as Omit<ChatMessage, 'id' | 'room'>) })).reverse(); emit(); }, () => emit());
    },
    async send(room, user, text, media) {
      await F.addDoc(F.collection(db, `${P}rooms`, room, 'messages'), { userId: user.id, name: user.name, text: text.slice(0, 500), createdAt: Date.now(), ...(media ? { media } : {}) });
      void count('message');
    },
    async memberCount() {
      // On the original project everyone with an account counts, old site and new app alike (the server reads it).
      if (opts.oldSite) { const r = await fetch('/api/members'); if (!r.ok) throw new Error('members'); return (await r.json()).members as number; }
      const s = await F.getCountFromServer(F.collection(db, `${P}users`)); return s.data().count;
    },
    async auth(): Promise<Record<string, string>> { const u = auth.currentUser; return u ? { authorization: `Bearer ${await u.getIdToken()}` } : {}; },
  };
}

export async function pickBackend(): Promise<Backend> {
  try {
    const cfg = await fetch('/api/config').then(r => r.json()) as { firebase?: FirebaseSettings | null; phoneSignIn?: boolean; dataPrefix?: string; oldSite?: boolean };
    if (cfg.firebase?.apiKey) return await firebaseBackend(cfg.firebase, { phone: !!cfg.phoneSignIn, prefix: cfg.dataPrefix ?? '', oldSite: !!cfg.oldSite });
  } catch (e) { console.warn('Firebase unavailable, using the local server', e); }
  return localBackend();
}
