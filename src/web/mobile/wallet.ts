/**
 * Token wallet: balance, what tokens buy, history, and buying a pack with mobile money.
 * Until OPTGateway is connected, purchases go through a test checkout in the app: no money moves.
 */
import type { Lang } from './i18n.ts';

interface Pack { id: string; name: string; tokens: number; price: number; currency: string; best?: boolean }
interface Wallet { balance: number; history: Array<{ at: number; delta: number; reason: string }>; packs: Pack[]; operators: string[];
  tokens: { welcome: number; cost: { assistant: number; route: number }; earn: { report: number } }; provider: string; live: boolean; store: string }
interface OldInfo { account: { fc: number; stars: number; pass: { type: string; until: number } | null; carried: { at: number; tokens: number } | null } | null; worth: number; carry: { move: boolean } | null }
export interface WalletDeps { lang(): Lang; auth(): Promise<Record<string, string>>; onBalance(n: number): void; toast(m: string): void; signedIn(): boolean; needSignin(): void;
  /** Inside the App Store app tokens are not sold (Apple guideline 3.1.1): members earn them with confirmed street reports. */
  noSales?: boolean }

const OPS: Record<string, [string, string]> = { mpesa: ['M-Pesa', '#e11d48'], orange: ['Orange Money', '#f97316'], airtel: ['Airtel Money', '#dc2626'], afrimoney: ['Afrimoney', '#0891b2'] };
const T: Record<Lang, Record<string, string>> = {
  fr: { title: 'Mes jetons', how: 'Comment ça marche', welcome: 'Bienvenue : {n} jetons offerts', a: 'Question à K-Flow AI', r: 'Itinéraire avec le trafic', rep: 'Signalement confirmé par un autre membre',
    buy: 'Acheter des jetons', hist: 'Historique', pay: 'Payer {p}', phone: 'Numéro mobile money', op: 'Payer avec', best: 'Le plus choisi',
    testT: 'MODE TEST · aucun argent réel', testP: 'Demande de paiement de {p} envoyée au {ph} ({op}). Sur le vrai service, vous confirmez avec votre code PIN sur votre téléphone.',
    ok: 'Approuver (test)', no: 'Refuser', paid: 'Paiement reçu : +{n} jetons 🎉', failed: 'Paiement refusé. Aucun jeton ajouté.', err: 'Le paiement n’a pas pu démarrer.',
    empty: 'Plus de jetons ! Rechargez pour continuer.', store_f: 'Solde gardé sur Firebase', fees: 'Les frais de paiement s’ajoutent et sont affichés sur la page OPTGateway avant que vous validiez.', ptestShort: 'mode test', back: 'Paiement en cours de vérification…', wait: 'Paiement pas encore confirmé. Les jetons arrivent dès qu’OPTGateway le confirme.', store_s: 'Solde gardé sur le serveur de test', provider: 'Paiements : OPTGateway', ptest: 'Paiements : mode test',
    rs: { welcome: 'Bienvenue', assistant: 'Question K-Flow AI', route: 'Itinéraire', report: 'Signalement', refund: 'Remboursé', carryover: 'Ancien compte' } as unknown as string, close: 'Fermer', emptyIos: 'Plus de jetons pour le moment. Signalez un bouchon ou un incident : chaque signalement confirmé par un autre membre vous rapporte des jetons.', earnIos: 'Gagnez des jetons en signalant le trafic : chaque signalement confirmé par un autre membre en rapporte.',
    oldT: 'Ton compte de l’ancien site', oldPass: 'Pass {t} jusqu’au {d}', oldSoon: 'Le passage de ce solde en jetons arrive bientôt.', oldGo: 'Transférer · +{n} jetons', oldMove: 'Ton solde sur l’ancien site passera à 0.', oldDone: 'Transféré le {d} : +{n} jetons', oldNone: 'Rien à transférer pour l’instant.', oldOk: 'Ancien solde transféré : +{n} jetons 🎉', sign: 'Créez un compte pour avoir vos jetons.' },
  ln: { title: 'Ba jetons na ngai', how: 'Ndenge esalaka', welcome: 'Boyei malamu : jetons {n} ya ofele', a: 'Motuna na K-Flow AI', r: 'Nzela na trafic', rep: 'Elakiseli oyo moto mosusu andimi',
    buy: 'Somba ba jetons', hist: 'Lisolo ya ba jetons', pay: 'Futa {p}', phone: 'Nimero ya mobile money', op: 'Futa na', best: 'Bato baponaka yango mingi',
    testT: 'MODE TEST · mbongo ya solo te', testP: 'Bosengi ya kofuta {p} etindami na {ph} ({op}). Na service ya solo, okondima na code PIN na telefone na yo.',
    ok: 'Ndima (test)', no: 'Boya', paid: 'Mbongo ekoti : +{n} jetons 🎉', failed: 'Kofuta eboyami. Jeton moko te.', err: 'Kofuta ebandi te.',
    empty: 'Ba jetons esili ! Bakisa mpo na kokoba.', store_f: 'Ebombami na Firebase', fees: 'Ba frais ya kofuta ebakisami mpe emonisami na page ya OPTGateway liboso ondima.', ptestShort: 'mode test', back: 'Tozali kotala kofuta…', wait: 'Kofuta endimami naino te. Ba jetons ekoya soki OPTGateway andimi.', store_s: 'Ebombami na serveur ya test', provider: 'Kofuta : OPTGateway', ptest: 'Kofuta : mode test',
    rs: { welcome: 'Boyei malamu', assistant: 'Motuna K-Flow AI', route: 'Nzela', report: 'Elakiseli', refund: 'Bazongisi', carryover: 'Compte ya kala' } as unknown as string, close: 'Kanga', emptyIos: 'Ba jetons esili sikoyo. Lakisa bouchon to likama : elakiseli nyonso oyo moto mosusu andimi epesaka yo ba jetons.', earnIos: 'Zwa ba jetons na kolakisa trafic : elakiseli nyonso oyo moto mosusu andimi epesaka yango.',
    oldT: 'Compte na yo ya site ya kala', oldPass: 'Pass {t} kino {d}', oldSoon: 'Kobongola solde oyo na ba jetons ekoya noki.', oldGo: 'Tindá · +{n} jetons', oldMove: 'Solde na site ya kala ekozala 0.', oldDone: 'Etindami le {d} : +{n} jetons', oldNone: 'Eloko te ya kotinda sikoyo.', oldOk: 'Solde ya kala ekoti : +{n} jetons 🎉', sign: 'Fungola compte mpo na kozwa ba jetons.' },
};
const fmt = (n: number, cur: string) => `${n.toLocaleString('fr-FR')} ${cur === 'CDF' ? 'FC' : cur}`;

function css() {
  if (document.getElementById('wallet-css')) return;
  const s = document.createElement('style'); s.id = 'wallet-css';
  s.textContent = `
#wal{position:absolute;inset:0;z-index:39;background:#000a;display:flex;align-items:flex-end;animation:fade .15s}
#wal .sheet{position:relative;width:100%;max-height:92%;padding-bottom:calc(var(--sab) + 18px)}
.wbal{display:flex;align-items:center;gap:14px;padding:16px;border-radius:20px;background:linear-gradient(135deg,#3a3410,#1a2f45);border:1px solid #6b5d12;margin:6px 0 14px}
.wbal .coin{width:56px;height:56px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fde68a,#facc15 45%,#b45309);display:grid;place-items:center;font:normal 22px Anton;color:#713f12;box-shadow:0 6px 20px #facc1544}
.wbal b{display:block;font:normal 40px/1 Anton,Archivo}.wbal span{font-size:12px;color:var(--soft)}
.wcost{display:grid;grid-template-columns:1fr auto;gap:6px 10px;font-size:13.5px;margin:0 0 14px;padding:12px 14px;border-radius:16px;background:var(--panel);border:1px solid var(--line)}
.wcost b{text-align:right}
.packs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}
.pack{position:relative;padding:14px 8px 12px;border-radius:18px;background:var(--panel);border:1px solid var(--line);text-align:center}
.pack[aria-pressed=true]{border-color:var(--yel);box-shadow:inset 0 0 0 1px var(--yel)}
.pack .tk{font:normal 28px/1 Anton;color:var(--yel)}.pack .nm{font-size:12px;color:var(--soft);margin:2px 0 6px}.pack .pr{font-weight:800}
.pack .tag{position:absolute;top:-9px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:10px;font-weight:800;background:var(--yel);color:#0b1622;border-radius:999px;padding:2px 8px}
.ops{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}
.ops button{display:flex;align-items:center;gap:8px;padding:11px;border-radius:14px;background:var(--panel);border:1px solid var(--line);font-weight:700;font-size:13.5px}
.ops button i{width:12px;height:12px;border-radius:50%}
.ops button[aria-pressed=true]{border-color:var(--yel);box-shadow:inset 0 0 0 1px var(--yel)}
.hist{display:flex;flex-direction:column;margin-top:8px}
.hist div{display:flex;justify-content:space-between;padding:8px 2px;border-bottom:1px solid var(--line);font-size:13px}
.hist .p{color:#4ade80;font-weight:700}.hist .m{color:#f87171;font-weight:700}
.testpay{padding:16px;border-radius:18px;background:#fff;color:#0b1622;margin:10px 0}
.testpay .tbar{font:800 11px Inter;letter-spacing:1px;color:#b91c1c;margin-bottom:8px}
.testpay .amt{font:normal 34px Anton;margin:4px 0}
.wchip{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;background:#3a3410;border:1px solid #6b5d12;color:#fde047;font-weight:800;font-size:13px}
`;
  document.head.append(s);
}

export function walletUi(d: WalletDeps) {
  css();
  let el: HTMLElement | null = null, w: Wallet | null = null, old: OldInfo | null = null, pack = 'monene', op = 'mpesa';
  const t = () => T[d.lang()];
  async function load() {
    const r = await fetch('/api/wallet', { headers: await d.auth() });
    if (!r.ok) return null;
    w = await r.json(); d.onBalance(w!.balance);
    // Old-site balances are not carried over (Dr's choice, 21 Dec 2026): every member starts with the welcome tokens.
    // To show them again, fetch /api/oldsite/account into `old` here.
    return w;
  }
  function close() { el?.remove(); el = null; }
  async function open(buy = false, msg?: string) {
    if (!d.signedIn()) { d.needSignin(); return; }
    close();
    el = document.createElement('div'); el.id = 'wal';
    el.innerHTML = `<div class="sheet"><div class="grab"></div><p class="muted">…</p></div>`;
    el.addEventListener('click', e => { if (e.target === el) close(); });
    document.getElementById('phone')!.append(el);
    if (!(await load())) { el.querySelector('.sheet')!.innerHTML = `<div class="grab"></div><p>${t().err}</p>`; return; }
    render(buy, msg);
  }
  function render(buy: boolean, msg?: string) {
    if (!el || !w) return;
    const x = t(), rs = x.rs as unknown as Record<string, string>, p = w.packs.find(k => k.id === pack) ?? w.packs[0];
    el.querySelector('.sheet')!.innerHTML = `<div class="grab"></div>
      <div style="display:flex;align-items:center;justify-content:space-between"><h2 style="font-size:20px">${x.title}</h2><button class="chip" data-x>${x.close}</button></div>
      ${msg ? `<p class="err" style="margin-top:10px">${msg}</p>` : ''}
      <div class="wbal"><div class="coin">K</div><div><b>${w.balance}</b><span>jetons · ${w.store === 'firestore' ? x.store_f : x.store_s}</span></div></div>
      ${buy ? '' : oldCard()}
      ${buy ? '' : `<div class="wcost"><span>🎁 ${x.welcome.replace('{n}', String(w.tokens.welcome))}</span><b></b>
        <span>✨ ${x.a}</span><b>−${w.tokens.cost.assistant}</b><span>🧭 ${x.r}</span><b>−${w.tokens.cost.route}</b><span>⚠️ ${x.rep}</span><b style="color:#4ade80">+${w.tokens.earn.report}</b></div>`}
      ${d.noSales ? `<p class="small muted" style="margin:4px 0 10px">⚠️ ${x.earnIos}</p>` : buyBlock(x, p)}
      ${buy ? '' : `<h3 style="font-size:16px;margin:16px 0 4px">${x.hist}</h3><div class="hist">${w.history.map(h => `<div><span>${rs[h.reason.split(':')[0]] ?? h.reason} · ${new Date(h.at).toLocaleDateString('fr-FR')}</span><span class="${h.delta >= 0 ? 'p' : 'm'}">${h.delta >= 0 ? '+' : ''}${h.delta}</span></div>`).join('')}</div>`}`;
    const s = el.querySelector('.sheet')!;
    s.querySelector<HTMLElement>('[data-x]')!.onclick = close;
    for (const b of s.querySelectorAll<HTMLElement>('[data-p]')) b.onclick = () => { pack = b.dataset.p!; render(buy); };
    for (const b of s.querySelectorAll<HTMLElement>('[data-o]')) b.onclick = () => { op = b.dataset.o!; localStorage.setItem('kf-momo', (s.querySelector('#wPhone') as HTMLInputElement).value); render(buy); };
    const go = s.querySelector<HTMLElement>('[data-carry]'); if (go) go.onclick = () => void carry();
    const pay = s.querySelector<HTMLElement>('[data-pay]');
    if (pay) pay.onclick = () => void checkout((s.querySelector('#wPhone') as HTMLInputElement).value);
  }
  /** Packs, mobile-money operator, number and pay button (left out inside the App Store app). */
  function buyBlock(x: Record<string, string>, p: Pack) {
    if (!w) return '';
    return `      <h3 style="font-size:16px;margin:4px 0 10px">${x.buy}</h3>
      <div class="packs">${w.packs.map(k => `<button class="pack" data-p="${k.id}" aria-pressed="${k.id === pack}">${k.best ? `<span class="tag">${x.best}</span>` : ''}<div class="tk">${k.tokens}</div><div class="nm">${k.name}</div><div class="pr">${fmt(k.price, k.currency)}</div></button>`).join('')}</div>
      <div class="small muted" style="margin:0 0 6px">${x.op}</div>
      <div class="ops">${w.operators.map(o => `<button data-o="${o}" aria-pressed="${o === op}"><i style="background:${OPS[o]?.[1]}"></i>${OPS[o]?.[0] ?? o}</button>`).join('')}</div>
      <label class="field"><span>${x.phone}</span><input id="wPhone" type="tel" inputmode="tel" placeholder="+243 8x xxx xxxx" value="${localStorage.getItem('kf-momo') ?? ''}"></label>
      <button class="btn pri block" data-pay>${x.pay.replace('{p}', fmt(p.price, p.currency))}</button>
      ${w.provider === 'optgateway' ? `<p class="small muted" style="text-align:center;margin:8px 0 0">${x.fees}</p>` : ''}
      <p class="small muted" style="text-align:center;margin:8px 0 0">${w.provider === 'test' ? '🧪 ' + x.ptest : w.live ? '🔒 ' + x.provider : '🧪 ' + x.provider + ' · ' + x.ptestShort}</p>`;
  }
  function oldCard() {
    const a = old?.account; if (!a || (!a.fc && !a.stars && !a.pass && !a.carried)) return '';
    const x = t(), day = (ms: number) => new Date(ms).toLocaleDateString('fr-FR');
    const line = [a.fc ? fmt(a.fc, 'CDF') : '', a.stars ? `${a.stars} ⭐` : '', a.pass ? x.oldPass.replace('{t}', a.pass.type === 'monthly' ? 'mensuel' : a.pass.type === 'weekly' ? 'hebdo' : a.pass.type).replace('{d}', day(a.pass.until)) : ''].filter(Boolean).join(' · ');
    const act = a.carried ? `<p class="small" style="color:#4ade80;margin:6px 0 0">✓ ${x.oldDone.replace('{d}', day(a.carried.at)).replace('{n}', String(a.carried.tokens))}</p>`
      : !old!.carry ? `<p class="small muted" style="margin:6px 0 0">${x.oldSoon}</p>`
      : old!.worth > 0 ? `<button class="btn pri block" data-carry style="margin-top:8px">${x.oldGo.replace('{n}', String(old!.worth))}</button>${old!.carry.move ? `<p class="small muted" style="margin:6px 0 0">${x.oldMove}</p>` : ''}`
      : `<p class="small muted" style="margin:6px 0 0">${x.oldNone}</p>`;
    return `<div class="wold" style="margin:12px 0;padding:12px 14px;border-radius:14px;background:#13243a;border:1px solid #23405f"><b style="font-size:14px">🔁 ${x.oldT}</b>${line ? `<div class="small" style="margin-top:4px">${line}</div>` : ''}${act}</div>`;
  }
  async function carry() {
    const r = await fetch('/api/oldsite/carry', { method: 'POST', headers: await d.auth() });
    const j = await r.json().catch(() => ({})) as { tokens?: number };
    if (r.ok && j.tokens) d.toast(t().oldOk.replace('{n}', String(j.tokens)));
    await load(); render(false);
  }
  async function checkout(phone: string) {
    if (d.noSales) return;
    const x = t(); localStorage.setItem('kf-momo', phone);
    const r = await fetch('/api/wallet/checkout', { method: 'POST', headers: { 'content-type': 'application/json', ...(await d.auth()) }, body: JSON.stringify({ pack, operator: op, phone, origin: location.origin }) });
    if (!r.ok) { d.toast(r.status === 400 ? x.phone + ' ?' : x.err); return; }
    const j = await r.json() as { payment: { id: string; amount: number; currency: string; phone: string; tokens: number }; checkoutUrl: string | null; test: boolean };
    if (j.checkoutUrl) { location.href = j.checkoutUrl; return; }   // OPTGateway's own payment page
    const s = el!.querySelector('.sheet')!, p = j.payment;
    s.innerHTML = `<div class="grab"></div><div class="testpay"><div class="tbar">${x.testT}</div><div style="font-weight:700">${OPS[op]?.[0]}</div>
      <div class="amt">${fmt(p.amount, p.currency)}</div><p style="margin:0 0 14px;color:#334155">${x.testP.replace('{p}', fmt(p.amount, p.currency)).replace('{ph}', p.phone).replace('{op}', OPS[op]?.[0] ?? op)}</p>
      <div style="display:flex;gap:8px"><button class="btn block" style="background:#e2e8f0;color:#0b1622;border:0" data-no>${x.no}</button><button class="btn pri block" data-ok>${x.ok}</button></div></div>
      <p class="small muted" style="text-align:center">Réf. ${p.id}</p>`;
    const settle = async (approve: boolean) => {
      const q = await fetch(`/api/wallet/test-pay/${p.id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(await d.auth()) }, body: JSON.stringify({ approve }) });
      const k = await q.json(); d.onBalance(k.balance);
      d.toast(k.payment?.status === 'paid' ? x.paid.replace('{n}', String(p.tokens)) : x.failed);
      await load(); render(false);
    };
    s.querySelector<HTMLElement>('[data-ok]')!.onclick = () => void settle(true);
    s.querySelector<HTMLElement>('[data-no]')!.onclick = () => void settle(false);
  }
  /** Back from OPTGateway's payment page: ask the server, which checks with OPTGateway, a few times. */
  async function returned(id: string, sessionId: string) {
    const x = t(); d.toast(x.back);
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`/api/wallet/payment/${encodeURIComponent(id)}?session_id=${encodeURIComponent(sessionId)}`, { headers: await d.auth() });
      if (!r.ok) break;
      const j = await r.json() as { payment: { status: string; tokens: number }; balance: number };
      d.onBalance(j.balance);
      if (j.payment.status === 'paid') { d.toast(x.paid.replace('{n}', String(j.payment.tokens))); return; }
      if (j.payment.status === 'failed') { d.toast(x.failed); return; }
      await new Promise(res => setTimeout(res, 3000));
    }
    d.toast(x.wait);
  }
  return { open, load, close, returned, empty: () => open(!d.noSales, d.noSales ? t().emptyIos : t().empty) };
}
