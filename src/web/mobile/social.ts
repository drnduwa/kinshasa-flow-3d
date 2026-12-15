/**
 * Notifications (bell on the home screen), profile pictures, and how many people are online in chat.
 */
import type { Lang } from './i18n.ts';

const T: Record<Lang, Record<string, string>> = {
  fr: { title: 'Notifications', none: 'Rien de nouveau pour l’instant.', jam: 'Bloqué en ce moment', jamB: 'Vitesse à {n} % de la normale. Touchez pour éviter.', report: 'Signalement près de', w_buy: 'Jetons achetés : +{n}', w_welcome: 'Bienvenue : {n} jetons offerts', w_report: 'Merci pour votre signalement : +{n} jetons',
    on: 'Recevoir les alertes sur ce téléphone', onDone: 'Alertes activées sur ce téléphone', onNo: 'Ce téléphone ne permet pas les alertes', onDeny: 'Alertes refusées dans le navigateur', close: 'Fermer', mark: 'Tout marquer comme lu',
    ago: 'il y a {n} min', agoh: 'il y a {n} h', online: '{n} en ligne', onlineRoom: '{n} ici', alone: 'Vous êtes en ligne', photo: 'Changer la photo', addPhoto: 'Ajouter une photo', rmPhoto: 'Retirer la photo', saved: 'Photo enregistrée', removed: 'Photo retirée', bad: 'Cette image n’a pas pu être lue.' },
  ln: { title: 'Bansango', none: 'Eloko ya sika te sikoyo.', jam: 'Ekangami sikoyo', jamB: 'Mbangu {n} % ya momesano. Finá mpo na koboya yango.', report: 'Elakiseli pene na', w_buy: 'Ba jetons osombi : +{n}', w_welcome: 'Boyei malamu : jetons {n} ya ofele', w_report: 'Melesi mpo na elakiseli : +{n} jetons',
    on: 'Zwa ba alertes na telefone oyo', onDone: 'Ba alertes efungwami na telefone oyo', onNo: 'Telefone oyo endimaka ba alertes te', onDeny: 'Ba alertes eboyami na navigateur', close: 'Kanga', mark: 'Nyonso etangami',
    ago: 'min {n} eleki', agoh: 'ngonga {n} eleki', online: 'bato {n} ba en ligne', onlineRoom: '{n} awa', alone: 'Ozali en ligne', photo: 'Bongola foto', addPhoto: 'Bakisa foto', rmPhoto: 'Longola foto', saved: 'Foto ebombami', removed: 'Foto elongwami', bad: 'Foto oyo ekoki kotangama te.' },
};
const ICO: Record<string, string> = { jam: '🚦', 'report:accident': '💥', 'report:police': '👮', 'report:works': '🚧', 'report:pothole': '🕳️', 'report:flood': '🌊', 'report:other': '⚠️', 'wallet:buy': '🪙', 'wallet:welcome': '🎁', 'wallet:report': '🪙' };
interface Item { id: string; kind: string; at: number; title: string; body?: string; lat?: number; lng?: number }

function css() {
  if (document.getElementById('social-css')) return;
  const s = document.createElement('style'); s.id = 'social-css';
  s.textContent = `
.bell{position:relative;width:40px;height:40px;border-radius:12px;border:1px solid var(--line);background:var(--panel);display:grid;place-items:center;flex:none}
.bell b{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:#ef4444;color:#fff;font:800 11px/18px Inter;text-align:center}
#notif{position:absolute;inset:0;z-index:39;background:#000a;display:flex;align-items:flex-end;animation:fade .15s}
#notif .sheet{position:relative;width:100%;max-height:86%;padding-bottom:calc(var(--sab) + 16px)}
.nitem{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;padding:12px 2px;border-bottom:1px solid var(--line)}
.nitem .i{width:38px;height:38px;border-radius:12px;background:var(--panel2);display:grid;place-items:center;font-size:18px;flex:none}
.nitem.new .t::after{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:#38bdf8;margin-left:6px;vertical-align:middle}
.nitem .t{font-weight:700}.nitem .s{font-size:12.5px;color:var(--soft);margin-top:2px}
.avatar{overflow:hidden;position:relative}
.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.msgrow{display:flex;gap:8px;align-items:flex-end;max-width:88%}
.msgrow.mine{align-self:flex-end;flex-direction:row-reverse}
.msgrow .msg{max-width:100%}
.av{width:30px;height:30px;border-radius:50%;flex:none;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#fff;display:grid;place-items:center;font:800 11px Inter;position:relative;overflow:hidden}
.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.online{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#4ade80;margin-left:auto}
.online i{width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 0 #22c55e88;animation:pulse 1.6s infinite}
.rooms .chip small{font-weight:700;color:#4ade80;margin-left:4px}
.photo-btns{display:flex;gap:8px;justify-content:center;margin-top:10px}
`;
  document.head.append(s);
}

export interface SocialDeps { lang(): Lang; auth(): Promise<Record<string, string>>; toast(m: string): void; signedIn(): boolean; goTo(pos: [number, number], name: string): void }

export function social(d: SocialDeps) {
  css();
  const t = () => T[d.lang()];
  const seenKey = 'kf-notif-seen';
  let items: Item[] = [], timer = 0;
  const ago = (ms: number) => { const m = Math.max(1, Math.round((Date.now() - ms) / 60_000)); return m < 60 ? t().ago.replace('{n}', String(m)) : t().agoh.replace('{n}', String(Math.round(m / 60))); };
  const seen = () => new Set<string>(JSON.parse(localStorage.getItem(seenKey) ?? '[]'));
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

  function line(i: Item) {
    const x = t();
    if (i.kind === 'jam') return { t: `${x.jam} · ${i.title}`, s: x.jamB.replace('{n}', i.body ?? '') };
    if (i.kind.startsWith('report:')) return { t: `${x.report} ${i.title}`, s: '' };
    const k = i.kind.split(':')[1];
    return { t: (x[`w_${k}`] ?? '{n}').replace('{n}', i.title.replace(/^\+/, '')), s: '' };
  }
  function badge() {
    const s = seen(), n = items.filter(i => !s.has(i.id)).length, b = document.querySelector('#bell b');
    if (b) { b.textContent = n > 9 ? '9+' : String(n); (b as HTMLElement).hidden = !n; }
  }
  async function load(alertNew = false) {
    try {
      const r = await fetch('/api/notifications', { headers: await d.auth() });
      const before = new Set(items.map(i => i.id));
      items = (await r.json()).items as Item[];
      if (alertNew && before.size && 'Notification' in window && Notification.permission === 'granted') {
        const s = seen();
        for (const i of items.filter(i => !before.has(i.id) && !s.has(i.id) && !i.kind.startsWith('wallet')).slice(0, 2)) {
          const l = line(i), reg = await navigator.serviceWorker?.getRegistration();
          const opt = { body: l.s || undefined, icon: '/icon-192.png', tag: i.id };
          if (reg) void reg.showNotification(l.t, opt); else new Notification(l.t, opt);
        }
      }
      badge();
    } catch { /* offline: keep the last list */ }
  }
  function start() { void load(); clearInterval(timer); timer = window.setInterval(() => void load(true), 60_000); }
  function open() {
    const x = t(), s = seen();
    document.getElementById('notif')?.remove();
    const el = document.createElement('div'); el.id = 'notif';
    const can = 'Notification' in window;
    el.innerHTML = `<div class="sheet"><div class="grab"></div>
      <div style="display:flex;align-items:center;justify-content:space-between"><h2 style="font-size:20px">🔔 ${x.title}</h2><button class="chip" data-x>${x.close}</button></div>
      <div>${items.map((i, k) => { const l = line(i); return `<button class="nitem${s.has(i.id) ? '' : ' new'}" data-k="${k}"><span class="i">${ICO[i.kind] ?? '🔔'}</span><span style="flex:1"><div class="t">${esc(l.t)}</div><div class="s">${l.s ? esc(l.s) + ' · ' : ''}${ago(i.at)}</div></span></button>`; }).join('') || `<p class="muted" style="padding:18px 0;text-align:center">${x.none}</p>`}</div>
      <button class="btn block" data-on style="margin-top:14px">${!can ? x.onNo : Notification.permission === 'granted' ? '✅ ' + x.onDone : '🔔 ' + x.on}</button>
    </div>`;
    el.addEventListener('click', e => { if (e.target === el) close(); });
    document.getElementById('phone')!.append(el);
    const close = () => { el.remove(); localStorage.setItem(seenKey, JSON.stringify([...new Set([...seen(), ...items.map(i => i.id)])].slice(-200))); badge(); };
    el.querySelector<HTMLElement>('[data-x]')!.onclick = close;
    for (const b of el.querySelectorAll<HTMLElement>('[data-k]')) b.onclick = () => { const i = items[Number(b.dataset.k)]; close(); if (i.lat != null && i.lng != null) d.goTo([i.lng, i.lat], i.title); };
    el.querySelector<HTMLElement>('[data-on]')!.onclick = async () => {
      if (!can || Notification.permission === 'granted') return;
      const p = await Notification.requestPermission();
      d.toast(p === 'granted' ? x.onDone : x.onDeny); open();
    };
  }

  // ── Profile picture ──
  async function pickPhoto(): Promise<string | null> {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    const file = await new Promise<File | null>(res => { inp.onchange = () => res(inp.files?.[0] ?? null); inp.click(); });
    if (!file) return null;
    try {
      const bmp = await createImageBitmap(file);
      const side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 256;
      c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
      return c.toDataURL('image/jpeg', 0.82);
    } catch { d.toast(t().bad); return null; }
  }
  async function changePhoto(): Promise<boolean> {
    const data = await pickPhoto(); if (!data) return false;
    const r = await fetch('/api/me/photo', { method: 'POST', headers: { 'content-type': 'application/json', ...(await d.auth()) }, body: JSON.stringify({ data }) });
    d.toast(r.ok ? t().saved : t().bad); if (r.ok) bump(); return r.ok;
  }
  async function removePhoto() {
    const r = await fetch('/api/me/photo', { method: 'DELETE', headers: await d.auth() });
    if (r.ok) { d.toast(t().removed); bump(); }
  }
  let ver = Date.now();
  const bump = () => { ver = Date.now(); };
  /** An avatar with the member's initials, covered by their photo when they have one. */
  const avatar = (uid: string | null, initials: string, cls = 'av') =>
    `<span class="${cls}">${esc(initials)}${uid ? `<img alt="" loading="lazy" src="/api/photo/${encodeURIComponent(uid)}?v=${ver}" onerror="this.remove()">` : ''}</span>`;

  // ── Who is online ──
  const me = sessionStorage.getItem('kf-here') ?? Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  sessionStorage.setItem('kf-here', me);
  let room = '', last: { online: number; rooms: Record<string, number> } = { online: 0, rooms: {} }, onUpdate: ((o: typeof last) => void) | null = null;
  async function ping() {
    if (document.hidden) return;
    try { last = await fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: me, room }) }).then(r => r.json()); onUpdate?.(last); } catch { /* next time */ }
  }
  setInterval(() => void ping(), 30_000); void ping();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void ping(); });
  const onlineText = (n: number) => n <= 1 ? t().alone : t().online.replace('{n}', String(n));

  return { start, open, load, changePhoto, removePhoto, avatar, inRoom(r: string) { room = r; void ping(); }, watchOnline(cb: (o: typeof last) => void) { onUpdate = cb; cb(last); }, onlineText,
    roomText: (n: number) => t().onlineRoom.replace('{n}', String(n)), photoLabels: () => ({ change: t().photo, add: t().addPhoto, rm: t().rmPhoto }) };
}
