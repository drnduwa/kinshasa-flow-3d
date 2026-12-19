/**
 * Vérifier trafic: type a street or a place and see, right away, whether it is fluide, modéré, embouteillé
 * or bloqué, with the speed, the delay per km, where the information comes from and how old it is, a short
 * "film" of the street with its cars moving at that speed, the jam thermometer, what K-Flow says, and what
 * comes in 10 minutes and in an hour. The server does the measuring (/api/check).
 */
import type { Lang } from './i18n.ts';

type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';
export interface CheckResult {
  name: string; lat: number; lng: number; area: string; level: Level; ratio: number;
  source: 'live' | 'google' | 'usual' | 'estimate'; ageMin: number | null; confidence: number;
  speedKmh: number | null; freeflowKmh: number | null; delayMinPerKm: number | null; trips: number;
  reports: Array<{ kind: string; minutesAgo: number }>; forecast: Array<{ ahead: number; level: Level }>;
}
export interface CheckDeps {
  lang: () => Lang; colors: Record<Level, string>;
  onMap: (pos: [number, number]) => void; onRoute: (pos: [number, number], name: string) => void;
}

const TXT = {
  fr: {
    title: 'Vérifier le trafic', ph: 'Quelle avenue ou quel lieu ? (Huileries, Victoire…)', go: 'Vérifier', busy: 'Je regarde…',
    none: 'Je ne trouve pas cet endroit à Kinshasa. Essayez le nom de l’avenue ou d’un lieu connu.', err: 'Vérification impossible pour le moment. Réessayez.',
    lvl: { fluide: 'Fluide', modere: 'Modéré', bouchon: 'Embouteillé', bloque: 'Bloqué' } as Record<Level, string>,
    src: { live: 'Mesuré en direct', google: 'Lu sur Google', usual: 'Habituel à cette heure', estimate: 'Estimation' },
    srcLong: { live: 'trajets des membres en ce moment', google: 'trafic Google de cette rue', usual: 'trajets des membres à cette heure les autres jours', estimate: 'heures de pointe habituelles de Kinshasa, pas encore de mesure ici' },
    now: 'à l’instant', ago: 'il y a {n} min', conf: 'fiabilité {n} %', km: '{n} km/h', delay: '+{n} min/km', film: 'Le film de ta rue', thermo: 'Thermomètre du bouchon',
    says: 'K-Flow dit', fc: 'Prévision', fcNow: 'Maintenant', fc10: 'Dans 10 min', fc60: 'Dans 1 h', reports: 'Signalé tout près', map: 'Voir sur la carte', route: 'Y aller',
    replay: 'Rejouer', listen: 'Écouter', axes: 'Axes souvent vérifiés',
    kind: { accident: 'Accident', flood: 'Inondation', works: 'Travaux', police: 'Police', pothole: 'Nid-de-poule', jam: 'Bouchon', other: 'Autre' } as Record<string, string>,
    say: {
      fluide: 'Ça roule bien sur {n}. Profite, mais reste prudent.', modere: 'Ça avance malembe malembe sur {n}. Prévois quelques minutes de plus.',
      bouchon: 'Aïe ndeko… {n} est embouteillé. Si tu peux, prends une autre voie.', bloque: '{n} est bloqué. Évite ce passage : demande-moi un itinéraire bis.',
    } as Record<Level, string>,
  },
  ln: {
    title: 'Tala trafic', ph: 'Avenue nini to esika nini ? (Huileries, Victoire…)', go: 'Tala', busy: 'Nazali kotala…',
    none: 'Esika oyo emonani te na Kinshasa. Meka kombo ya avenue to ya esika eyebani.', err: 'Tokoki kotala te sikoyo. Meka lisusu.',
    lvl: { fluide: 'Polele', modere: 'Malembe', bouchon: 'Bouchon', bloque: 'Ekangami' } as Record<Level, string>,
    src: { live: 'Emekami sikoyo', google: 'Na Google', usual: 'Ndenge ezalaka', estimate: 'Likanisi' },
    srcLong: { live: 'mobembo ya bato sikoyo', google: 'trafic ya Google na balabala oyo', usual: 'mobembo ya bato na ngonga oyo mikolo mosusu', estimate: 'ngonga ya bouchon na Kinshasa, mesure naino te awa' },
    now: 'sikoyo', ago: 'min {n} eleki', conf: 'kondima {n} %', km: '{n} km/h', delay: '+{n} min/km', film: 'Filme ya balabala na yo', thermo: 'Thermomètre ya bouchon',
    says: 'K-Flow alobi', fc: 'Likanisi', fcNow: 'Sikoyo', fc10: 'Na min 10', fc60: 'Na ngonga 1', reports: 'Bilakiseli pene', map: 'Tala na carte', route: 'Kende kuna',
    replay: 'Banda lisusu', listen: 'Yoka', axes: 'Banzela bato batalaka mingi',
    kind: { accident: 'Accident', flood: 'Mai ebuki', works: 'Misala', police: 'Polisi', pothole: 'Libulu', jam: 'Bouchon', other: 'Mosusu' } as Record<string, string>,
    say: {
      fluide: 'Nzela ezali polele na {n}. Tambola malamu, kasi keba.', modere: 'Ezali kokende malembe malembe na {n}. Bakisa ba minute moke.',
      bouchon: 'Aïe ndeko… {n} ekangami. Soki okoki, leka nzela mosusu.', bloque: '{n} ekangami makasi. Leka te : senga ngai nzela mosusu.',
    } as Record<Level, string>,
  },
};
/** Streets people ask about most; any other street or place can be typed. */
const AXES = ['Avenue des Huileries', 'Boulevard du 30 Juin', 'Avenue Kasa-Vubu', 'Boulevard Lumumba', 'Avenue By-Pass', 'Route de Matadi', "Avenue de l'Université", 'Boulevard Triomphal'];
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function checkUi(d: CheckDeps) {
  let el: HTMLElement | null = null, stopFilm: (() => void) | null = null, last: CheckResult | null = null;
  const t = () => TXT[d.lang()];
  const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

  function open(q?: string, result?: CheckResult) {
    close();
    const x = t();
    el = document.createElement('div'); el.id = 'chk';
    el.innerHTML = `<div class="sheet"><div class="grab"></div>
      <div class="chd"><h2>🔎 ${x.title}</h2><button class="xbtn" data-x aria-label="close">✕</button></div>
      <form class="cq"><input id="chkQ" autocomplete="off" enterkeyhint="search" placeholder="${esc(x.ph)}" maxlength="80"><button class="btn pri">${x.go}</button></form>
      <div id="chkOut"><div class="small muted" style="margin:10px 2px 6px">${x.axes}</div><div class="caxes">${AXES.map(a => `<button class="chip" data-q="${esc(a)}">${esc(a.replace(/^(Avenue|Boulevard) (des |du |de l'|de la )?/, ''))}</button>`).join('')}</div></div></div>`;
    (document.getElementById('phone') ?? document.body).append(el);   // inside the phone frame, like the app's other sheets
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.querySelector<HTMLElement>('[data-x]')!.onclick = close;
    const input = el.querySelector<HTMLInputElement>('#chkQ')!;
    el.querySelector('form')!.addEventListener('submit', e => { e.preventDefault(); void run(input.value); });
    for (const b of el.querySelectorAll<HTMLElement>('[data-q]')) b.onclick = () => { input.value = b.dataset.q!; void run(b.dataset.q!); };
    if (result) { input.value = result.name; show(result); }
    else if (q) { input.value = q; void run(q); }
    else setTimeout(() => input.focus(), 80);
  }
  async function run(q: string) {
    q = q.trim(); if (q.length < 3 || !el) return;
    const out = el.querySelector('#chkOut')!; out.innerHTML = `<p class="muted" style="margin:14px 2px">${t().busy}</p>`;
    try {
      const r = await fetch(`/api/check?q=${encodeURIComponent(q)}`);
      if (r.status === 404) { out.innerHTML = `<p class="muted" style="margin:14px 2px">${t().none}</p>`; return; }
      if (!r.ok) throw new Error(String(r.status));
      show((await r.json()).check as CheckResult);
    } catch { out.innerHTML = `<p class="muted" style="margin:14px 2px">${t().err}</p>`; }
  }
  /** Look up a spot by its position (a place on the map, a report, a hot spot). */
  async function at(lat: number, lng: number, name: string) {
    open(); const out = el!.querySelector('#chkOut')!; el!.querySelector<HTMLInputElement>('#chkQ')!.value = name;
    out.innerHTML = `<p class="muted" style="margin:14px 2px">${t().busy}</p>`;
    try { const r = await fetch(`/api/check?lat=${lat}&lng=${lng}&name=${encodeURIComponent(name)}`); if (!r.ok) throw new Error(); show((await r.json()).check); }
    catch { out.innerHTML = `<p class="muted" style="margin:14px 2px">${t().err}</p>`; }
  }

  function show(c: CheckResult) {
    if (!el) return; last = c; stopFilm?.();
    const x = t(), col = d.colors[c.level];
    const age = c.ageMin == null ? '' : c.ageMin <= 1 ? x.now : fill(x.ago, { n: c.ageMin });
    const jam = Math.round((1 - Math.max(0, Math.min(1, c.ratio))) * 100);
    const comma = (n: number) => String(n).replace('.', ',');
    const fc = [{ ahead: 0, level: c.level }, ...c.forecast];
    el.querySelector('#chkOut')!.innerHTML = `
      <div class="cres">
        <div class="cname"><b>${esc(c.name)}</b><span class="small muted">${esc(c.area)}</span></div>
        <div class="cpills"><span class="lv" style="background:${col}">${x.lvl[c.level]}</span>
          ${c.speedKmh != null ? `<span class="pill">${fill(x.km, { n: c.speedKmh })}</span>` : ''}
          ${c.delayMinPerKm ? `<span class="pill">${fill(x.delay, { n: comma(c.delayMinPerKm) })}</span>` : ''}
          <span class="pill src s-${c.source}">${x.src[c.source]}${age ? ` · ${age}` : ''}</span></div>
        <div class="small muted" style="margin:2px 2px 8px">${x.srcLong[c.source]} · ${fill(x.conf, { n: c.confidence })}</div>
        <div class="film"><canvas width="680" height="230"></canvas><span class="fl">🎬 ${x.film}</span></div>
        <div class="thermo"><div class="th"><span>${x.thermo}</span><b style="color:${col}">${x.lvl[c.level]}</b></div><div class="tb"><i style="left:${jam}%"></i></div></div>
        <div class="says"><span class="kf">K</span><div><b>${x.says}</b><p>${esc(fill(x.say[c.level], { n: c.name }))}${c.reports.length ? ` ${x.reports} : ${c.reports.map(r => `${x.kind[r.kind] ?? r.kind} (${fill(x.ago, { n: r.minutesAgo })})`).join(', ')}.` : ''}</p></div></div>
        <div class="small muted" style="margin:10px 2px 6px">${x.fc}</div>
        <div class="cfc">${fc.map(f => `<span style="background:${d.colors[f.level]}">${f.ahead === 0 ? x.fcNow : f.ahead === 10 ? x.fc10 : x.fc60} · ${x.lvl[f.level]}</span>`).join('')}</div>
        <div class="cact"><button class="btn" data-a="replay">↻ ${x.replay}</button><button class="btn" data-a="listen">🔊 ${x.listen}</button>
          <button class="btn" data-a="map">🗺️ ${x.map}</button><button class="btn pri" data-a="route">🧭 ${x.route}</button></div>
      </div>`;
    const cv = el.querySelector('canvas')!;
    stopFilm = film(cv, c.level, d.colors);
    el.querySelector<HTMLElement>('[data-a=replay]')!.onclick = () => { stopFilm?.(); stopFilm = film(cv, c.level, d.colors); };
    el.querySelector<HTMLElement>('[data-a=listen]')!.onclick = () => speak(`${c.name} : ${x.lvl[c.level]}. ${fill(x.say[c.level], { n: c.name })}`);
    el.querySelector<HTMLElement>('[data-a=map]')!.onclick = () => { close(); d.onMap([c.lng, c.lat]); };
    el.querySelector<HTMLElement>('[data-a=route]')!.onclick = () => { close(); d.onRoute([c.lng, c.lat], c.name); };
  }
  function speak(text: string) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR';
    const v = speechSynthesis.getVoices().find(v => /^fr/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  function close() { stopFilm?.(); stopFilm = null; el?.remove(); el = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  return { open, at, close, last: () => last };
}

/**
 * The street as a short film: a curved road at night, its cars moving at the speed of the level
 * (fast and spaced when fluide, bumper to bumper and stopping when bloqué), drawn for 8 seconds, then kept still.
 */
function film(cv: HTMLCanvasElement, level: Level, colors: Record<Level, string>) {
  const g = cv.getContext('2d')!, W = cv.width, H = cv.height;
  const speed = { fluide: 1, modere: 0.5, bouchon: 0.2, bloque: 0.05 }[level];
  const gap = { fluide: 0.12, modere: 0.075, bouchon: 0.045, bloque: 0.035 }[level];
  const road = (u: number): [number, number] => [40 + u * (W - 80), H * 0.55 + Math.sin(u * Math.PI * 2.1 + 0.4) * H * 0.22];
  const CAR = ['#facc15', '#f8fafc', '#38bdf8', '#facc15', '#f97316', '#e2e8f0', '#22d3ee'];
  const lanes = [-1, 1].flatMap(lane => Array.from({ length: Math.floor(1 / gap) }, (_, i) => ({ lane, u: (i * gap + (lane > 0 ? gap / 2 : 0)) % 1,
    c: CAR[(i * 3 + (lane > 0 ? 1 : 0)) % CAR.length], jit: 0.7 + ((i * 37) % 10) / 20 })));
  const city = Array.from({ length: 26 }, (_, i) => ({ x: (i * 97) % W, y: (i * 53) % H, w: 18 + (i * 13) % 26, h: 12 + (i * 7) % 18, tree: i % 4 === 0 }));
  let raf = 0, t0 = performance.now(), last = t0;
  const draw = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    g.fillStyle = '#0d1b2a'; g.fillRect(0, 0, W, H);
    for (const b of city) { g.fillStyle = b.tree ? '#14532d' : '#1e2f44'; if (b.tree) { g.beginPath(); g.arc(b.x, b.y, 8, 0, 7); g.fill(); } else g.fillRect(b.x, b.y, b.w, b.h); }
    // road: dark asphalt, glow in the level's colour, dashed centre line
    const path = () => { g.beginPath(); for (let u = 0; u <= 1.001; u += 0.01) { const [px, py] = road(u); u ? g.lineTo(px, py) : g.moveTo(px, py); } };
    g.lineCap = 'round'; g.lineJoin = 'round';
    path(); g.strokeStyle = colors[level]; g.globalAlpha = 0.35; g.lineWidth = 58; g.stroke(); g.globalAlpha = 1;
    path(); g.strokeStyle = '#2a3442'; g.lineWidth = 44; g.stroke();
    path(); g.strokeStyle = '#facc15'; g.lineWidth = 2; g.setLineDash([12, 12]); g.stroke(); g.setLineDash([]);
    for (const car of lanes) {
      const wob = level === 'bloque' || level === 'bouchon' ? (Math.sin(now / 700 + car.u * 40) > 0.3 ? 1 : 0.15) : 1;
      car.u = (car.u + car.lane * speed * car.jit * wob * dt * 0.09 + 1) % 1;
      const [px, py] = road(car.u), [qx, qy] = road(Math.min(1, car.u + 0.005));
      const a = Math.atan2(qy - py, qx - px) + (car.lane < 0 ? Math.PI : 0);
      g.save(); g.translate(px + Math.sin(a) * 11 * car.lane, py - Math.cos(a) * 11 * car.lane); g.rotate(a);
      g.fillStyle = car.c; g.beginPath(); g.roundRect(-11, -6, 22, 12, 3); g.fill();
      g.fillStyle = '#0f172a'; g.fillRect(2, -4.5, 5, 9);
      g.fillStyle = '#fef9c3'; g.fillRect(9, -5, 2, 3); g.fillRect(9, 2, 2, 3);
      if (wob < 1) { g.fillStyle = '#ef4444'; g.fillRect(-12, -5, 2, 3); g.fillRect(-12, 2, 2, 3); }
      g.restore();
    }
    if (now - t0 < 8000) raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
}
