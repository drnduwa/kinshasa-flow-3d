/**
 * K-Flow AI: ask about the traffic in Lingala or French, by typing or by voice, and hear the answer.
 * The server answers with Google Gemini when it is set up, from the app's live data, and opens the route on the map
 * when the question names a place. Each question costs tokens for members; visitors get a few free ones.
 */
import type { Lang } from './i18n.ts';

export interface AiDeps {
  lang(): Lang; auth(): Promise<Record<string, string>>; pos(): [number, number] | null; mode(): string; signedIn(): boolean;
  onRoute(pos: [number, number], name: string): void; onBalance(n: number): void; needTokens(): void; needSignin(): void;
  /** The traffic check behind an answer about a place, opened in Vérifier trafic. */
  onCheck?(check: unknown): void;
}
const T: Record<Lang, Record<string, string>> = {
  fr: { title: 'K-Flow AI', sub: 'Ton copilote pour les routes de Kin', gem: 'Propulsé par Google Gemini · données de l’app en direct', loc: 'Assistant K-Flow · données de l’app en direct',
    ph: 'Demande à K-Flow… (ex. aller à Limete)', hello: 'Mbote ndeko ! Je suis K-Flow. Demande-moi où ça bloque, ou dis-moi où tu vas et je te donne la voie la plus rapide.',
    cost: '{n} jetons par question', free: 'Visite : quelques questions gratuites', listen: 'Je t’écoute…', route: 'Voir l’itinéraire', err: 'K-Flow n’a pas pu répondre. Réessaie.',
    flash: '▶ Flash trafic', q1: 'Ça bloque où maintenant ?', q2: 'Comment aller à l’aéroport ?', q3: 'Aller à Limete en moto', q4: 'Quand partir pour Gombe ?' },
  ln: { title: 'K-Flow AI', sub: 'Copilote na yo na banzela ya Kin', gem: 'Na nguya ya Google Gemini · ba données ya app sikoyo', loc: 'Assistant K-Flow · ba données ya app sikoyo',
    ph: 'Tuna K-Flow… (nd. kokende Limete)', hello: 'Mbote ndeko ! Nazali K-Flow. Tuna ngai esika nzela ekangami, to yebisa ngai esika ozali kokende, nakopesa yo nzela ya mbangu.',
    cost: 'Jetons {n} na motuna', free: 'Botali : mituna mwa ofele', listen: 'Nazali koyoka yo…', route: 'Tala nzela', err: 'K-Flow akoki koyanola te. Meka lisusu.',
    flash: '▶ Flash trafic', q1: 'Nzela ekangami wapi sikoyo ?', q2: 'Ndenge nini kokende aéroport ?', q3: 'Kokende Limete na wewa', q4: 'Tango nini nabima mpo na Gombe ?' },
};

function css() {
  if (document.getElementById('ai-css')) return;
  const s = document.createElement('style'); s.id = 'ai-css';
  s.textContent = `
#ai{position:absolute;inset:0;z-index:38;display:flex;flex-direction:column;background:radial-gradient(120% 50% at 50% 0%,#14304d,#0b1622 60%);animation:fade .2s}
#ai .hd{display:flex;align-items:center;gap:10px;padding:calc(var(--sat) + 12px) 14px 12px;border-bottom:1px solid var(--line)}
#ai .orb{width:44px;height:44px;border-radius:50%;flex:none;background:conic-gradient(from 0deg,#38bdf8,#a78bfa,#facc15,#38bdf8);display:grid;place-items:center;animation:spin 6s linear infinite;box-shadow:0 0 24px #38bdf855}
#ai .orb i{width:36px;height:36px;border-radius:50%;background:#0b1622;display:grid;place-items:center;font:normal 13px Anton,Archivo;color:#facc15;animation:spin 6s linear infinite reverse}
@keyframes spin{to{transform:rotate(360deg)}}
#ai .orb.think{animation-duration:1.2s}#ai .orb.think i{animation-duration:1.2s}
#ai h2{font-size:18px}#ai .hd small{display:block;font-size:11.5px;color:var(--soft)}
#ai .x{margin-left:auto;width:40px;height:40px;border-radius:12px;border:1px solid var(--line);display:grid;place-items:center;font-size:20px}
#ai .spk{width:40px;height:40px;border-radius:12px;border:1px solid var(--line);display:grid;place-items:center;font-size:17px}
#ai .spk[aria-pressed=true]{background:#facc15;color:#0b1622;border-color:#facc15}
#ai .log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
#ai .b{max-width:86%;padding:11px 13px;border-radius:18px;line-height:1.45;animation:up .2s}
#ai .b.me{align-self:flex-end;background:#3a3410;border:1px solid #6b5d12;border-radius:18px 18px 6px 18px}
#ai .b.bot{align-self:flex-start;background:var(--panel);border:1px solid var(--line);border-radius:18px 18px 18px 6px}
#ai .b.bot .meta{display:flex;gap:8px;align-items:center;margin-top:8px;font-size:11px;color:var(--mute)}
#ai .b.bot .go{display:inline-flex;margin-top:10px;padding:8px 12px;border-radius:12px;background:var(--yel);color:#0b1622;font-weight:700}
#ai .dots span{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--soft);margin-right:4px;animation:dot 1s infinite}
#ai .dots span:nth-child(2){animation-delay:.15s}#ai .dots span:nth-child(3){animation-delay:.3s}
@keyframes dot{50%{opacity:.25;transform:translateY(-3px)}}
#ai .sug{display:flex;gap:8px;overflow-x:auto;padding:0 14px 10px;scrollbar-width:none}#ai .sug::-webkit-scrollbar{display:none}
#ai .sug button{flex:none;padding:9px 12px;border-radius:999px;background:var(--panel2);border:1px solid var(--line);font-size:13px;font-weight:600}
#ai form{display:flex;gap:8px;padding:10px 12px calc(var(--sab) + 12px);border-top:1px solid var(--line);background:var(--bg)}
#ai form input{flex:1;height:48px;border-radius:999px;border:1px solid var(--line);background:var(--panel);padding:0 16px;outline:none}
#ai form button{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;flex:none}
#ai .mic{background:var(--panel2);border:1px solid var(--line)}#ai .mic.on{background:#ef4444;border-color:#ef4444;animation:pulse 1s infinite}
#ai .snd{background:var(--yel);color:#0b1622}
#ai .cost{text-align:center;font-size:11.5px;color:var(--mute);padding:0 0 6px}
.aicard{display:flex;align-items:center;gap:12px;padding:14px;margin-top:12px;border-radius:18px;background:linear-gradient(135deg,#14304d,#2a1f4a);border:1px solid #33416a;width:100%;text-align:left}
.aicard .orb2{width:42px;height:42px;border-radius:50%;flex:none;background:conic-gradient(#38bdf8,#a78bfa,#facc15,#38bdf8);display:grid;place-items:center;animation:spin 6s linear infinite}
.aicard .orb2 i{animation:spin 6s linear infinite reverse;width:34px;height:34px;border-radius:50%;background:#14304d;display:grid;place-items:center;font:normal 12px Anton;color:#facc15;font-style:normal}
.aicard b{display:block;font-size:15px}.aicard span{font-size:12.5px;color:var(--soft)}
.aifab{position:absolute;right:12px;z-index:5;width:52px;height:52px;border-radius:50%;background:conic-gradient(#38bdf8,#a78bfa,#facc15,#38bdf8);display:grid;place-items:center;box-shadow:0 8px 24px #0008}
.aifab i{width:44px;height:44px;border-radius:50%;background:#0b1622;display:grid;place-items:center;font:normal 13px Anton;color:#facc15;font-style:normal}
`;
  document.head.append(s);
}

export function aiPanel(d: AiDeps) {
  css();
  let el: HTMLElement | null = null, speak = localStorage.getItem('kf-ai-voice') !== '0', engine: 'gemini' | 'k-flow' = 'k-flow';
  const t = () => T[d.lang()];
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  fetch('/api/stats').then(r => r.json()).then(s => { engine = s.ai ? 'gemini' : 'k-flow'; if (el) el.querySelector('.hd small')!.textContent = engine === 'gemini' ? t().gem : t().loc; }).catch(() => {});

  function say(text: string) {
    if (!speak || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[«»"]/g, ''));
    u.lang = 'fr-FR'; u.rate = 1.03;
    const v = speechSynthesis.getVoices().find(x => /fr(-|_)(CD|FR|BE|CA)/i.test(x.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  function bubble(html: string, who: 'me' | 'bot') {
    const b = document.createElement('div'); b.className = `b ${who}`; b.innerHTML = html;
    const log = el!.querySelector('.log')!; log.append(b); log.scrollTop = log.scrollHeight; return b;
  }
  async function ask(q: string, flash = false) {
    if (!el) open();
    if (!flash) bubble(esc(q), 'me');
    const wait = bubble('<span class="dots"><span></span><span></span><span></span></span>', 'bot');
    el!.querySelector('.orb')!.classList.add('think');
    try {
      const p = d.pos();
      const r = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json', ...(await d.auth()) },
        body: JSON.stringify({ q, flash, lang: d.lang(), mode: d.mode(), ...(p ? { lng: p[0], lat: p[1] } : {}) }) });
      const j = await r.json();
      if (r.status === 402) { wait.remove(); d.needTokens(); return; }
      if (r.status === 401) { wait.remove(); d.needSignin(); return; }
      if (!r.ok) throw new Error();
      if (typeof j.balance === 'number') d.onBalance(j.balance);
      const lvCol: Record<string, string> = { fluide: '#22c55e', modere: '#f59e0b', bouchon: '#ef4444', bloque: '#b91c1c' };
      const chk = j.check && d.onCheck ? `<br><span class="aichk"><i style="background:${lvCol[j.check.level] ?? '#94a3b8'}"></i>${esc(j.check.name)}</span> <button class="go" data-chk>${d.lang() === 'fr' ? '🔎 Détail et film de la rue' : '🔎 Tala mingi'}</button>` : '';
      wait.innerHTML = `${esc(j.answer)}${chk}${j.route ? `<br><button class="go" data-go>🧭 ${t().route}</button>` : ''}
        <div class="meta">${j.engine === 'gemini' ? '✨ Gemini' : '⚡ K-Flow'}${j.cost ? ` · −${j.cost} 🪙` : ''}</div>`;
      if (j.route) wait.querySelector<HTMLElement>('[data-go]')!.onclick = () => { close(); d.onRoute([j.route.lng, j.route.lat], j.route.name); };
      if (chk) wait.querySelector<HTMLElement>('[data-chk]')!.onclick = () => { close(); d.onCheck!(j.check); };
      say(j.answer);
    } catch { wait.textContent = t().err; }
    finally { el?.querySelector('.orb')?.classList.remove('think'); }
  }
  function open(prefill?: string) {
    if (!el) {
      el = document.createElement('div'); el.id = 'ai';
      const x = t();
      el.innerHTML = `<div class="hd"><div class="orb"><i>K</i></div><div><h2>${x.title}</h2><small>${engine === 'gemini' ? x.gem : x.loc}</small></div>
        <button class="spk" aria-pressed="${speak}" title="voix">🔊</button><button class="x" aria-label="fermer">×</button></div>
        <div class="log"></div><div class="sug">${[x.q1, x.q2, x.q3, x.q4].map(q => `<button>${q}</button>`).join('')}<button data-flash>${x.flash}</button></div>
        <div class="cost">${d.signedIn() ? x.cost.replace('{n}', '2') : x.free}</div>
        <form><button type="button" class="mic" aria-label="micro">🎙️</button><input placeholder="${x.ph}" maxlength="500" enterkeyhint="send"><button class="snd" aria-label="envoyer">➤</button></form>`;
      document.getElementById('phone')!.append(el);
      bubble(esc(x.hello), 'bot');
      el.querySelector<HTMLElement>('.x')!.onclick = close;
      el.querySelector<HTMLElement>('.spk')!.onclick = e => { speak = !speak; localStorage.setItem('kf-ai-voice', speak ? '1' : '0'); (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(speak)); if (!speak) speechSynthesis?.cancel(); };
      for (const b of el.querySelectorAll<HTMLElement>('.sug button')) b.onclick = () => b.dataset.flash !== undefined ? void ask('', true) : void ask(b.textContent!);
      const inp = el.querySelector('input')!;
      el.querySelector('form')!.addEventListener('submit', e => { e.preventDefault(); const q = inp.value.trim(); if (q) { inp.value = ''; void ask(q); } });
      // Voice input where the phone's browser offers it (Chrome on Android, Safari on iPhone).
      const SR = (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition
        ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
      const mic = el.querySelector<HTMLElement>('.mic')!;
      if (!SR) mic.hidden = true;
      else mic.onclick = () => {
        const rec = new SR(); rec.lang = 'fr-FR'; rec.interimResults = false;
        mic.classList.add('on'); inp.placeholder = t().listen;
        rec.onresult = ev => { const q = ev.results[0][0].transcript; void ask(q); };
        rec.onend = () => { mic.classList.remove('on'); inp.placeholder = t().ph; };
        rec.start();
      };
    }
    el.hidden = false;
    if (prefill) void ask(prefill);
  }
  function close() { if (el) { el.remove(); el = null; } speechSynthesis?.cancel(); }
  return { open, flash: () => { open(); void ask('', true); }, close };
}
interface SpeechRec { lang: string; interimResults: boolean; start(): void; onresult: (e: { results: Array<Array<{ transcript: string }>> }) => void; onend: () => void }
