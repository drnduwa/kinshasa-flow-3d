/**
 * Welcome screen of the mobile app, after kinshasaflow.online: a short night-road intro, a living Kin street
 * (shops, taxis, 207, wewa, the Kin Flow car taking the voie bis), live numbers from the city, the runs we follow,
 * what the app gives, and Kinshasa street words. Shown before sign-up.
 */
import { getLang, type Lang } from './i18n.ts';

type Level = 'fluide' | 'modere' | 'bouchon' | 'bloque';
interface Hot { id: string; name: string; lat: number; lng: number; ratio: number; level: Level }
interface Stats { congestion: number; hour: number; hotspots: Hot[]; reports: { open: number } }
export interface WelcomeActions { signUp(): void; signIn(): void; guest(dest?: { pos: [number, number]; name: string }): void }

const COL: Record<Level, string> = { fluide: '#22c55e', modere: '#f59e0b', bouchon: '#ef4444', bloque: '#b91c1c' };

const W: Record<Lang, Record<string, string>> = {
  fr: {
    skip: 'Passer ›', replay: '▶ Revoir l’intro', i1: 'Kinshasa, {t}. Nzela ekangami.', i2: 'Et si toute la ville voyait la route ?', i3: 'Kin bouge. Toi, tu passes.',
    kicker: 'Mbote ndeko · le trafic de Kin en direct', h1a: 'Kin bouge.', h1b: 'Toi, tu passes.',
    lead: 'Kinshasa Flow te dit où ça roule et où nzela ekangami. Les Kinois signalent ce qu’ils voient, l’app te donne la voie bis, et ta commune discute en direct.',
    cta: 'Tokende ! Créer mon compte', login: 'J’ai déjà un compte · Kota', look: 'Voir le trafic sans compte ›',
    notif: 'Bouchon devant ? On te montre la voie bis.', state: 'État', est: 'estimation',
    lv_fluide: 'Ça roule', lv_modere: 'Ça avance… malembe', lv_bouchon: 'Nzela ekangami', lv_bloque: 'Ekangami makasi',
    s1: 'indice de congestion', s2: 'runs suivis', s3: 'communes', s4: 'signalements ouverts',
    runsK: 'Le grand tour', runsH: 'Les runs que Kinshasa Flow surveille', go: 'Y aller ›',
    toolsK: 'Garage · tes outils', toolsH: 'Ce que Kinshasa Flow te donne',
    t1: 'Trafic en direct', t1d: 'Chaque avenue en couleur : fluide, malembe ou nzela ekangami. Et la prévision pour dans 30 min et 1 h.',
    t2: 'Keba ! Alertes & voies bis', t2d: 'Accident, roulage, libulu, mbula : un Kinois signale, toute la ville est prévenue, et tu as le détour.',
    t3: 'Motuka, wewa, makolo', t3d: 'L’itinéraire le plus rapide avec les bouchons, en voiture, en moto ou à pied.',
    t4: 'Masolo ya commune', t4d: 'Discute avec les gens de ta commune : Gombe, Limete, Lemba, Ngaliema, Masina, Kalamu…',
    storyK: 'Lisolo · l’histoire', storyH: 'Chaque Kinois voit un bout de route',
    e1: 'Kin bouge, mais Kin bloque', e1d: '6 h 30 à Limete. Devant toi : trois 207, un fula-fula en panne et un roulage qui siffle. « Nzela ekangami… encore ! »',
    e2: 'Les yeux de la ville', e2d: 'Si on met nos yeux ensemble, on voit tout Kin. Un signalement, et la ville entière sait.',
    e3: 'Tokende, ndeko !', e3d: 'Rejoins l’équipe, dis ce que tu vois, et fais avancer ta commune. Le mokonzi ya nzela, ce sera peut-être toi.',
    lexK: 'Pale lokola mwana Kin', lexH: 'Parle comme un Kinois', lexP: 'Touche un mot pour voir ce qu’il veut dire.',
    foot: 'Simplifier la vie des Kinois, un kilomètre à la fois. Malembe, mais on arrive.',
  },
  ln: {
    skip: 'Leka ›', replay: '▶ Tala lisusu', i1: 'Kinshasa, {t}. Nzela ekangami.', i2: 'Soki engumba mobimba emoni nzela ?', i3: 'Kin bouge. Toi, tu passes.',
    kicker: 'Mbote ndeko · trafic ya Kin na mbala moko', h1a: 'Kin bouge.', h1b: 'Toi, tu passes.',
    lead: 'Kinshasa Flow eyebisaka yo esika nzela ezali polele mpe esika nzela ekangami. Bato ya Kin balakisaka oyo bamoni, app epesi yo nzela mosusu, mpe commune na yo esololaka.',
    cta: 'Tokende ! Fungola compte', login: 'Nazali na compte · Kota', look: 'Tala trafic kozanga compte ›',
    notif: 'Bouchon liboso ? Tolakisi yo nzela mosusu.', state: 'Ndenge ezali', est: 'likanisi',
    lv_fluide: 'Ezali kotambola', lv_modere: 'Ezali kokende… malembe', lv_bouchon: 'Nzela ekangami', lv_bloque: 'Ekangami makasi',
    s1: 'bouchon na engumba', s2: 'banzela tolandaka', s3: 'ba commune', s4: 'bilakiseli sikoyo',
    runsK: 'Tour monene', runsH: 'Banzela Kinshasa Flow ekengelaka', go: 'Kende ›',
    toolsK: 'Garage · bisaleli na yo', toolsH: 'Oyo Kinshasa Flow epesaka yo',
    t1: 'Trafic na mbala moko', t1d: 'Balabala nyonso na langi : polele, malembe to nzela ekangami. Mpe likanisi mpo na min 30 to ngonga 1.',
    t2: 'Keba ! Bilakiseli & nzela mosusu', t2d: 'Accident, roulage, libulu, mbula : moto moko alakisi, engumba mobimba eyebi, mpe ozwi nzela mosusu.',
    t3: 'Motuka, wewa, makolo', t3d: 'Nzela ya mbangu koleka na ba bouchon, na motuka, na wewa to na makolo.',
    t4: 'Masolo ya commune', t4d: 'Solola na bato ya commune na yo : Gombe, Limete, Lemba, Ngaliema, Masina, Kalamu…',
    storyK: 'Lisolo', storyH: 'Mwana Kin nyonso amonaka eteni ya nzela',
    e1: 'Kin bouge, kasi Kin ekangami', e1d: 'Ngonga 6 na ndambo na Limete. Liboso na yo : ba 207 misato, fula-fula ebebi mpe roulage azali kobeta fololo. « Nzela ekangami… lisusu ! »',
    e2: 'Miso ya engumba', e2d: 'Soki totii miso na biso esika moko, tomoni Kin mobimba. Elakiseli moko, engumba mobimba eyebi.',
    e3: 'Tokende, ndeko !', e3d: 'Kota na équipe, loba oyo ozali komona, mpe sunga commune na yo. Mokonzi ya nzela, ekoki kozala yo.',
    lexK: 'Pale lokola mwana Kin', lexH: 'Loba lokola mwana Kin', lexP: 'Simba liloba mpo na koyeba ndimbola na yango.',
    foot: 'Kosimplifier bomoi ya bana Kin, kilomètre moko moko. Malembe, kasi tokokoma.',
  },
};
const RUN_NOTE: Record<string, Record<Lang, string>> = {
  'limete-echangeur': { fr: 'Tout Kin passe sous la tour. Keba aux fula-fula.', ln: 'Kin mobimba elekaka na se ya tour. Keba na ba fula-fula.' },
  'lumumba-pascal': { fr: 'La grande ligne droite vers Ndjili. Des 207 partout.', ln: 'Nzela molai ya semba ko Ndjili. Ba 207 bisika nyonso.' },
  'kalamu-victoire': { fr: 'Ambiance, musique… et bouchon jusqu’à minuit.', ln: 'Ambiance, miziki… mpe bouchon kino butu.' },
  'matadi-upn': { fr: 'Les étudiants, les taxis-bus et la pente.', ln: 'Ba étudiants, ba taxi-bus mpe ngomba.' },
  'universite-pontgabu': { fr: 'Le pont, l’université, et tout le monde à 7 h.', ln: 'Pont, université, mpe bato nyonso na ngonga 7.' },
  'bypass-triangle': { fr: 'Le raccourci de Lemba… quand il roule.', ln: 'Nzela mokuse ya Lemba… soki ezali polele.' },
  'kintambo-magasin': { fr: 'Bus, piétons, marché : malembe malembe.', ln: 'Ba bisi, bato na makolo, zando : malembe malembe.' },
  'mandela-30juin': { fr: 'Large et rapide… sauf quand le cortège passe.', ln: 'Monene mpe mbangu… longola soki cortège ezali koleka.' },
  'ndjili-aeroport': { fr: 'Le run des pressés. Libulu en embuscade.', ln: 'Nzela ya bato bazali na mbangu. Keba na ba libulu.' },
};
const LEX: Array<[string, string, string]> = [
  ['Tokende !', 'On y va !', 'Tokende !'], ['Mbote', 'Bonjour', 'Mbote'], ['Ndeko', 'Frère, sœur, ami', 'Ndeko'],
  ['Wewa', 'Moto-taxi', 'Moto ya taxi'], ['Nzela ekangami', 'La route est bloquée', 'Nzela ekangami'], ['Nzela ezali polele', 'La route est libre', 'Nzela ezali polele'],
  ['Keba !', 'Attention !', 'Keba !'], ['Malembe', 'Doucement, ça avance lentement', 'Malembe'], ['Mbangu', 'Vite', 'Mbangu'],
  ['Libulu', 'Nid-de-poule, trou', 'Libulu'], ['Mbula', 'La pluie', 'Mbula'], ['Roulage', 'L’agent de la circulation', 'Roulage'],
  ['207', 'Le minibus Mercedes 207, le bus de Kin', '207'], ['Fula-fula', 'Grand bus ou camion transformé', 'Fula-fula'],
  ['Mokonzi ya nzela', 'Le chef de la route', 'Mokonzi ya nzela'],
];

const PIN = `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 0C5.4 0 0 5.2 0 11.7 0 20.5 12 32 12 32s12-11.5 12-20.3C24 5.2 18.6 0 12 0z" fill="#248eeb"/><circle cx="12" cy="11.5" r="4.6" fill="#fff"/></svg>`;
export const WORDMARK = `<span class="wm"><img class="wmi" src="/logo-64.png" alt=""><span><b>KINSHASA</b><i>FL<span class="wmo">${PIN}</span>W</i></span></span>`;

function css() {
  if (document.getElementById('welcome-css')) return;
  const s = document.createElement('style'); s.id = 'welcome-css';
  s.textContent = `
#welcome{position:absolute;inset:0;z-index:45;overflow-y:auto;overflow-x:hidden;background:#0a1019;color:#f5f1e8}
.wm{display:inline-flex;align-items:center;gap:8px}.wm>svg{width:20px;height:27px}.wm .wmi{width:32px;height:32px;border-radius:22%;flex:none}
.wm b{display:block;font:800 9.5px/1 Inter;letter-spacing:3.2px;color:#cbd5e1}
.wm i{display:flex;align-items:center;font:normal 22px/1 Anton,Archivo,sans-serif;letter-spacing:1px;color:#248eeb}
.wm .wmo svg{width:13px;height:18px;margin:0 1px;transform:translateY(1px)}
.wtop{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:10px;padding:calc(var(--sat) + 10px) 16px 10px;background:rgba(10,16,25,.88);backdrop-filter:blur(10px);border-bottom:1px solid #1b2636}
.wtop .sp{flex:1}.wtop .lg{display:flex;gap:4px}
.wtop .lg button{font:700 11px Inter;padding:6px 9px;border-radius:8px;color:#94a3b8;border:1px solid #243246}
.wtop .lg button[aria-pressed=true]{background:#facc15;color:#0a1019;border-color:#facc15}
.scene{position:relative;height:300px;overflow:hidden;background:#1b1035}
.scene svg.st{position:absolute;inset:0;width:100%;height:100%}
.scene .chip{white-space:normal;min-height:0;position:absolute;z-index:2;background:rgba(10,16,25,.86);border:1px solid #2a3a52;border-radius:12px;padding:6px 10px;backdrop-filter:blur(6px);box-shadow:0 6px 20px #0007}
.scene .live{left:10px;top:10px;display:flex;gap:10px;align-items:center}
.scene .live small{display:block;font:700 9px Inter;letter-spacing:1px;color:#94a3b8;text-transform:uppercase}
.scene .live b{font:normal 22px/1 Anton,Archivo;color:#38bdf8}
.scene .live em{font-style:normal;font-weight:700;font-size:13px}
.scene .notif{right:10px;top:62px;max-width:205px;display:flex;gap:8px;align-items:flex-start;animation:notif 9s ease-in-out infinite}
.scene .notif svg{width:14px;height:19px;flex:none;margin-top:2px}
.scene .notif small{display:block;font:700 9px Inter;letter-spacing:1px;color:#7dd3fc}
.scene .notif span{font-weight:600;font-size:12.5px;line-height:1.3}
@keyframes notif{0%,8%{opacity:0;transform:translateY(-8px)}14%,70%{opacity:1;transform:none}78%,100%{opacity:0;transform:translateY(-8px)}}
.scene .replay{position:absolute;right:10px;bottom:10px;z-index:2;font:600 11px Inter;color:#cbd5e1;background:rgba(10,16,25,.7);border:1px solid #2a3a52;border-radius:999px;padding:5px 10px}
.whero{padding:22px 18px 8px;background:linear-gradient(#0a1019,#0d1522)}
.kick{display:inline-flex;align-items:center;gap:6px;font:800 10.5px Inter;letter-spacing:1.2px;text-transform:uppercase;color:#facc15;border:1px solid #4a3f12;background:#1d1a0c;border-radius:999px;padding:6px 11px}
.whero h1{font:normal 60px/.92 Anton,Archivo,sans-serif;letter-spacing:.5px;text-transform:uppercase;margin:16px 0 14px}
.whero h1 span{display:block;color:#facc15}
.whero p.ld{color:#b8c4d3;font-size:15.5px;margin:0 0 18px}
.wbtn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:56px;border-radius:16px;font:800 16px Inter;margin-bottom:10px}
.wbtn.y{background:#facc15;color:#0a1019;box-shadow:0 10px 30px #facc1533}
.wbtn.o{border:1px solid #2a3a52;background:#111a27;color:#f5f1e8}
.wlink{display:block;width:100%;text-align:center;color:#7dd3fc;font-weight:700;font-size:14px;padding:8px}
.wstats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:18px 0 4px}
.wstats div{background:#111a27;border:1px solid #1f2c3e;border-radius:14px;padding:10px 4px;text-align:center}
.wstats b{display:block;font:normal 24px/1.05 Anton,Archivo;color:#f5f1e8}
.wstats span{font-size:10.5px;color:#8ea0b5;line-height:1.2;display:block}
.wsec{padding:26px 18px 6px}
.wsec .k{font:800 11px Inter;letter-spacing:1.5px;text-transform:uppercase;color:#facc15;margin:0 0 4px}
.wsec h2{font:normal 30px/1.02 Anton,Archivo;text-transform:uppercase;letter-spacing:.3px;margin:0 0 14px}
.runs{display:flex;flex-direction:column;gap:8px}
.run{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:center;padding:12px;border-radius:16px;background:#111a27;border:1px solid #1f2c3e;text-align:left;width:100%}
.run .n{font:normal 22px Anton;color:#3b4b62}
.run b{display:flex;align-items:center;gap:7px;font-size:15px}
.run small{display:block;color:#8ea0b5;font-size:12.5px;line-height:1.3;margin-top:2px}
.run .lv{font-size:11.5px;font-weight:700;white-space:nowrap;text-align:right}
.run .lv i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}
.tools{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.tool{background:#111a27;border:1px solid #1f2c3e;border-radius:18px;padding:14px}
.tool .ic{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;font-size:21px;margin-bottom:10px}
.tool h3{font:800 14.5px/1.2 Inter;margin:0 0 5px}
.tool p{margin:0;color:#8ea0b5;font-size:12.5px;line-height:1.4}
.eps{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px;scrollbar-width:none}.eps::-webkit-scrollbar{display:none}
.ep{flex:none;width:78%;scroll-snap-align:start;background:linear-gradient(160deg,#1c1530,#111a27);border:1px solid #2a2346;border-radius:18px;padding:16px}
.ep .no{font:normal 34px Anton;color:#facc15;opacity:.85}
.ep h3{font:normal 21px/1.1 Anton;text-transform:uppercase;margin:6px 0 8px;letter-spacing:.3px}
.ep p{margin:0;color:#b8c4d3;font-size:13.5px}
.lex{display:flex;flex-wrap:wrap;gap:8px}
.lex button{padding:9px 13px;border-radius:999px;background:#111a27;border:1px solid #2a3a52;font-weight:700;font-size:13.5px;transition:all .2s}
.lex button[aria-pressed=true]{background:#facc15;color:#0a1019;border-color:#facc15}
.lexout{min-height:44px;margin-top:12px;padding:12px 14px;border-radius:14px;background:#0f1a12;border:1px solid #1d3a24;color:#bbf7d0;font-weight:600;font-size:14px}
.wfoot{padding:26px 18px calc(var(--sab) + 30px);color:#6b7c92;font-size:12.5px;text-align:center}
.wfoot .wm{justify-content:center;margin-bottom:10px}
.wbar{position:sticky;bottom:0;z-index:5;padding:10px 16px calc(var(--sab) + 10px);background:linear-gradient(transparent,#0a1019 30%);transition:transform .3s,opacity .3s}
.wbar.off{transform:translateY(110%);opacity:0;pointer-events:none}
.wbar .wbtn{margin:0}
#intro{position:absolute;inset:0;z-index:60;background:#03060c;overflow:hidden;transition:opacity .6s}
#intro canvas{position:absolute;inset:0;width:100%;height:100%}
#intro .txt{position:absolute;left:0;right:0;top:16%;text-align:center;padding:0 24px}
#intro .txt p{margin:0 0 10px;font:600 17px/1.35 Inter;color:#e2e8f0;opacity:0;transform:translateY(8px);transition:all .8s}
#intro .txt p.on{opacity:1;transform:none}
#intro .txt .big{font:normal 40px/1 Anton,Archivo;text-transform:uppercase;color:#f5f1e8;margin-top:18px}
#intro .txt .big span{display:block;color:#facc15}
#intro .lg{display:flex;justify-content:center;opacity:0;transition:opacity .8s;transform:scale(1.4);margin-top:20px}
#intro .lg.on{opacity:1}
#intro .skip{position:absolute;right:14px;bottom:calc(var(--sab) + 18px);font:700 12px Inter;letter-spacing:1px;text-transform:uppercase;color:#e2e8f0;border:1px solid #475569;border-radius:999px;padding:8px 14px;background:rgba(3,6,12,.6)}
.sc-car{animation:drive linear infinite}
@keyframes drive{from{transform:translateX(-140px)}to{transform:translateX(560px)}}
@keyframes jam{0%{transform:translateX(0)}30%{transform:translateX(26px)}55%{transform:translateX(26px)}80%{transform:translateX(52px)}100%{transform:translateX(52px)}}
.sc-jam{animation:jam 7s ease-in-out infinite alternate}
@keyframes bob{50%{transform:translateY(-1.2px)}}
.sc-ped{animation:bob .5s ease-in-out infinite}
@keyframes walk{from{transform:translateX(0)}to{transform:translateX(70px)}}
.sc-walk{animation:walk 14s linear infinite alternate}
@keyframes beacon{50%{opacity:.15}}
.sc-beacon{animation:beacon .6s steps(1) infinite}
@keyframes twinkle{50%{opacity:.3}}
.sc-win{animation:twinkle 3s ease-in-out infinite}
@keyframes bubble{0%,40%{opacity:0}48%,80%{opacity:1}88%,100%{opacity:0}}
.sc-bubble{animation:bubble 9s infinite}
@media (prefers-reduced-motion:reduce){.sc-car,.sc-jam,.sc-ped,.sc-walk,.sc-beacon,.sc-win,.scene .notif{animation:none}}
`;
  document.head.append(s);
}

// ───────── The street scene ─────────
function rnd(seed: number) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
function vehicle(kind: 'taxi' | 'bus' | 'car' | 'kin' | 'moto' | 'truck', color = '#c0392b') {
  const wheel = (x: number) => `<circle cx="${x}" cy="0" r="5" fill="#111"/><circle cx="${x}" cy="0" r="2.2" fill="#9ca3af"/>`;
  if (kind === 'moto') return `<g transform="translate(0,-2)">${wheel(4)}${wheel(24)}<path d="M4 -4 L14 -8 L24 -4" stroke="#dc2626" stroke-width="3" fill="none"/>
    <circle cx="13" cy="-17" r="3.2" fill="#3b2314"/><rect x="10" y="-14" width="6" height="7" rx="2" fill="#f97316"/><circle cx="19" cy="-15" r="2.8" fill="#3b2314"/><rect x="17" y="-12" width="5" height="6" rx="2" fill="#7c3aed"/></g>`;
  if (kind === 'bus') return `<g transform="translate(0,-6)"><rect x="0" y="-26" width="84" height="26" rx="5" fill="#facc15"/><rect x="0" y="-9" width="84" height="5" fill="#1d4ed8"/>
    ${[6, 20, 34, 48, 62].map(x => `<rect x="${x}" y="-22" width="11" height="9" rx="2" fill="#1e293b"/><circle cx="${x + 5.5}" cy="-16" r="2.4" fill="#6b3b1f"/>`).join('')}
    <rect x="74" y="-22" width="8" height="18" rx="1" fill="#0f172a"/><text x="38" y="-1.5" font-size="4.6" font-family="Anton,Archivo" fill="#fff" text-anchor="middle">NZAMBE AZALI · 207</text>
    <rect x="10" y="-31" width="30" height="5" rx="1" fill="#475569"/><rect x="46" y="-30" width="16" height="4" rx="1" fill="#2563eb"/>${wheel(16)}${wheel(68)}</g>`;
  if (kind === 'truck') return `<g transform="translate(0,-6)"><rect x="0" y="-22" width="22" height="22" rx="3" fill="#dc2626"/><rect x="3" y="-19" width="12" height="8" fill="#bae6fd"/>
    <rect x="22" y="-16" width="46" height="16" fill="#92400e"/>${Array.from({ length: 9 }, (_, i) => `<circle cx="${26 + i * 5}" cy="-19" r="2.6" fill="${['#3b2314', '#5b3a1e', '#2a1a0e'][i % 3]}"/>`).join('')}
    <text x="45" y="-5" font-size="4.6" font-family="Anton" fill="#fde68a" text-anchor="middle">FULA-FULA</text>${wheel(10)}${wheel(56)}</g>`;
  const body = kind === 'taxi' ? '#facc15' : kind === 'kin' ? '#248eeb' : color;
  return `<g transform="translate(0,-5)"><path d="M2 -6 Q2 -14 10 -15 L18 -24 Q20 -26 24 -26 L44 -26 Q48 -26 50 -23 L56 -15 Q64 -14 64 -7 L64 -2 L2 -2 Z" fill="${body}"/>
    <path d="M20 -23 L26 -23 L26 -16 L14 -16 Z M29 -23 L44 -23 L49 -16 L29 -16 Z" fill="#cfe8f7" opacity=".9"/>
    ${kind === 'taxi' ? '<rect x="2" y="-10" width="62" height="3.5" fill="#1d4ed8"/><rect x="27" y="-30" width="12" height="4" rx="1" fill="#fde047"/><text x="33" y="-27" font-size="3.2" font-family="Inter" font-weight="800" fill="#111" text-anchor="middle">TAXI</text>' : ''}
    ${kind === 'kin' ? '<text x="33" y="-5" font-size="5" font-family="Anton" fill="#fff" text-anchor="middle">KIN FLOW</text><circle class="sc-beacon" cx="34" cy="-29" r="3.2" fill="#38bdf8"/><circle cx="34" cy="-29" r="7" fill="#38bdf8" opacity=".25"/>' : ''}
    <rect x="60" y="-10" width="4" height="3" rx="1" fill="#fef9c3"/><rect x="2" y="-10" width="3" height="3" rx="1" fill="#ef4444"/>${wheel(14)}${wheel(52)}</g>`;
}
function person(x: number, y: number, top: string, skin = '#4a2c17', carry = false) {
  return `<g transform="translate(${x},${y})"><g class="sc-ped" style="animation-delay:${(x % 7) / 10}s">${carry ? `<ellipse cx="0" cy="-27" rx="6" ry="2.5" fill="#f97316"/><circle cx="-2" cy="-29" r="1.8" fill="#22c55e"/><circle cx="2" cy="-29.5" r="1.8" fill="#ef4444"/>` : ''}
    <circle cx="0" cy="-22" r="3.4" fill="${skin}"/><rect x="-3.6" y="-18.5" width="7.2" height="10" rx="2.5" fill="${top}"/><rect x="-3" y="-9" width="2.4" height="9" fill="#1f2937"/><rect x="0.6" y="-9" width="2.4" height="9" fill="#1f2937"/></g></g>`;
}
function palm(x: number, y: number, s = 1, col = '#1b1535') {
  return `<g transform="translate(${x},${y}) scale(${s})" fill="${col}"><path d="M-1.5 0 Q0 -22 1.5 -40 L3 -40 Q2 -22 1.5 0Z"/>
    <path d="M2 -40 Q-14 -46 -24 -36 Q-12 -42 2 -38Z M2 -40 Q18 -48 28 -38 Q14 -43 2 -38Z M2 -40 Q-6 -54 -18 -52 Q-6 -50 2 -39Z M2 -40 Q10 -56 22 -52 Q10 -50 2 -39Z"/></g>`;
}
function streetScene() {
  const r = rnd(7), Wd = 420;
  const stars = Array.from({ length: 40 }, () => `<circle cx="${(r() * Wd).toFixed(0)}" cy="${(r() * 70).toFixed(0)}" r="${(r() * 0.9 + 0.3).toFixed(1)}" fill="#fff" opacity="${(r() * 0.7 + 0.2).toFixed(2)}"/>`).join('');
  // Far skyline with lit windows, and the Limete tower.
  let x = -10, far = '';
  while (x < Wd) {
    const w = 22 + r() * 30, h = 40 + r() * 55, y = 150 - h;
    far += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#2a2148"/>`;
    for (let wy = y + 6; wy < 140; wy += 9) for (let wx = x + 4; wx < x + w - 5; wx += 8) if (r() < 0.32) far += `<rect class="sc-win" style="animation-delay:${(r() * 3).toFixed(1)}s" x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="3.5" height="4" fill="#fcd34d" opacity=".85"/>`;
    x += w + 3;
  }
  const tower = `<g fill="#1f1838"><path d="M312 150 L318 44 L322 44 L328 150Z"/><rect x="313" y="70" width="14" height="6" rx="2"/><rect x="316.5" y="20" width="7" height="26" rx="2"/><circle cx="320" cy="18" r="2" fill="#ef4444" class="sc-beacon"/></g>`;
  // Shop row.
  const shops: Array<[number, number, string, string, string, string]> = [
    [-4, 58, '#e8358f', 'SALON CHEZ PAPY', '#fff7ed', '#111'], [54, 62, '#2563eb', 'NGANDA BOLINGO', '#fde047', '#1e3a8a'], [116, 44, '#f8fafc', 'PHARMACIE', '#16a34a', '#fff'],
    [160, 70, '#f97316', 'MOBILE MONEY', '#fde047', '#111'], [230, 64, '#15803d', 'ALIMENTATION', '#fff', '#14532d'], [294, 66, '#64748b', 'QUINCAILLERIE', '#facc15', '#111'], [360, 64, '#db2777', 'PAGNES MAMAN ROSE', '#fff', '#831843'],
  ];
  const shopSvg = shops.map(([sx, w, c, sign, sb, st], i) => {
    const h = 52 + (i % 3) * 10, y = 196 - h;
    return `<g><rect x="${sx}" y="${y}" width="${w}" height="${h}" fill="${c}"/><rect x="${sx}" y="${y}" width="${w}" height="${h}" fill="url(#shade)"/>
      <rect x="${sx + 4}" y="${y + 8}" width="${w - 8}" height="11" rx="1.5" fill="${sb}"/><text x="${sx + w / 2}" y="${y + 16.5}" font-size="${Math.min(7, (w - 10) / (sign.length * 0.62)).toFixed(1)}" font-family="Anton,Archivo" fill="${st}" text-anchor="middle">${sign}</text>
      <rect x="${sx + 6}" y="${y + 26}" width="${w * 0.38}" height="${h - 30}" fill="#1e293b" opacity=".8"/><rect x="${sx + w * 0.55}" y="${y + 26}" width="${w * 0.35}" height="${h * 0.35}" fill="#fde68a" opacity=".75"/></g>`;
  }).join('');
  const umbrella = `<g transform="translate(214,176)"><path d="M-14 0 Q0 -12 14 0Z" fill="#ef4444"/><path d="M-14 0 Q-7 -7 0 0 Q7 -7 14 0" fill="#fff" opacity=".5"/><rect x="-.6" y="0" width="1.2" height="16" fill="#334155"/></g>`;
  const lamps = [40, 150, 270, 390].map(lx => `<g><rect x="${lx}" y="120" width="2" height="78" fill="#334155"/><path d="M${lx + 1} 121 q8 -4 14 0" stroke="#334155" stroke-width="2" fill="none"/><ellipse cx="${lx + 15}" cy="123" rx="4" ry="1.6" fill="#fef3c7"/><path d="M${lx + 11} 124 L${lx - 2} 196 L${lx + 32} 196 L${lx + 19} 124Z" fill="#fef3c7" opacity=".07"/></g>`).join('');
  const people = person(30, 198, '#a855f7') + person(98, 198, '#0ea5e9', '#3b2314', true) + `<g class="sc-walk">${person(180, 198, '#f43f5e')}</g>` + person(250, 198, '#eab308', '#5b3a1e', true) + person(336, 198, '#10b981');
  // Road: jam lane above (stop and go), free lane below where the Kin Flow car passes.
  const jam = `<g class="sc-jam"><g transform="translate(-40,226)">${vehicle('taxi')}</g><g transform="translate(36,226)">${vehicle('bus')}</g><g transform="translate(130,226)">${vehicle('car', '#7c2d12')}</g>
    <g transform="translate(206,226)">${vehicle('truck')}</g><g transform="translate(284,226)">${vehicle('taxi')}</g><g transform="translate(360,226)">${vehicle('car', '#475569')}</g>
    <g class="sc-bubble"><rect x="300" y="190" width="70" height="14" rx="7" fill="#fff"/><path d="M318 203 l4 5 l2 -5z" fill="#fff"/><text x="335" y="199.5" font-size="6" font-family="Inter" font-weight="700" fill="#111" text-anchor="middle">Nzela ekangami !</text></g></g>`;
  const free = `<g class="sc-car" style="animation-duration:7s"><g transform="translate(0,262)">${vehicle('kin')}</g><path d="M66 252 L140 248 L140 258 L66 258Z" fill="#fef9c3" opacity=".12"/></g>
    <g class="sc-car" style="animation-duration:4.5s;animation-delay:-2s"><g transform="translate(0,264)">${vehicle('moto')}</g></g>
    <g class="sc-car" style="animation-duration:9s;animation-delay:-5s"><g transform="translate(0,262)">${vehicle('car', '#16a34a')}</g></g>`;
  return `<svg class="st" viewBox="0 0 ${Wd} 280" preserveAspectRatio="xMidYMax slice" aria-label="Une avenue de Kinshasa au coucher du soleil, avec ses boutiques, taxis, 207 et motos">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140c2c"/><stop offset=".45" stop-color="#4c1d5c"/><stop offset=".75" stop-color="#c2410c"/><stop offset="1" stop-color="#f59e0b"/></linearGradient>
  <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
  <linearGradient id="road" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2f3a"/><stop offset="1" stop-color="#14171e"/></linearGradient>
  <radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fde68a"/><stop offset=".4" stop-color="#fb923c" stop-opacity=".6"/><stop offset="1" stop-color="#fb923c" stop-opacity="0"/></radialGradient></defs>
  <rect width="${Wd}" height="160" fill="url(#sky)"/>${stars}<circle cx="250" cy="148" r="60" fill="url(#sun)"/>
  ${palm(20, 150, 1.1)}${palm(200, 152, 0.9)}${palm(392, 150, 1.2)}${far}${tower}${palm(100, 156, 1.2, '#150f29')}${palm(345, 156, 1, '#150f29')}
  ${shopSvg}${umbrella}${lamps}
  <rect y="196" width="${Wd}" height="8" fill="#a8a29e"/>${Array.from({ length: 30 }, (_, i) => `<rect x="${i * 14}" y="204" width="7" height="3" fill="${i % 2 ? '#fff' : '#dc2626'}"/>`).join('')}
  <rect y="207" width="${Wd}" height="73" fill="url(#road)"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 28 + 4}" y="236" width="16" height="2.4" rx="1" fill="#eab308"/>`).join('')}
  <rect y="207" width="${Wd}" height="27" fill="#ef4444" opacity=".08"/><rect y="240" width="${Wd}" height="40" fill="#22c55e" opacity=".05"/>
  ${people}${jam}${free}
  <ellipse cx="150" cy="276" rx="12" ry="3" fill="#0b0d12"/></svg>`;
}

// ───────── Night-road intro ─────────
function intro(t: Record<string, string>, done: () => void) {
  const el = document.createElement('div'); el.id = 'intro';
  const now = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kinshasa' }).format(new Date()).replace(':', ' h ');
  el.innerHTML = `<canvas></canvas><div class="txt"><p>${t.i1.replace('{t}', now)}</p><p>${t.i2}</p><div class="lg">${WORDMARK}</div><p class="big">Kin bouge.<span>Toi, tu passes.</span></p></div><button class="skip">${t.skip}</button>`;
  document.getElementById('phone')!.append(el);
  const cv = el.querySelector('canvas')!, ctx = cv.getContext('2d')!;
  let alive = true, t0 = performance.now();
  const lights = Array.from({ length: 70 }, (_, i) => ({ z: Math.random(), lane: i % 2 ? (Math.random() < 0.5 ? -0.55 : -0.2) : (Math.random() < 0.5 ? 0.25 : 0.6), red: i % 2 === 1 }));
  const r = rnd(3); const sky = Array.from({ length: 26 }, () => ({ x: r(), w: 0.04 + r() * 0.07, h: 0.06 + r() * 0.12 }));
  function frame(now: number) {
    if (!alive) return;
    const w = cv.width = cv.clientWidth * devicePixelRatio, h = cv.height = cv.clientHeight * devicePixelRatio, hz = h * 0.5, cx = w / 2;
    const g = ctx.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, '#03060c'); g.addColorStop(0.7, '#160d2a'); g.addColorStop(1, '#7c2d12');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hz);
    ctx.fillStyle = '#0f1424'; for (const b of sky) ctx.fillRect(b.x * w, hz - b.h * h, b.w * w, b.h * h);
    ctx.fillRect(cx * 1.42, hz - h * 0.3, w * 0.012, h * 0.3);
    const gr = ctx.createLinearGradient(0, hz, 0, h); gr.addColorStop(0, '#3b1d3a'); gr.addColorStop(1, '#050608'); ctx.fillStyle = gr; ctx.fillRect(0, hz, w, h - hz);
    ctx.fillStyle = '#0b0d12'; ctx.beginPath(); ctx.moveTo(cx - w * 0.02, hz); ctx.lineTo(cx + w * 0.02, hz); ctx.lineTo(w * 1.1, h); ctx.lineTo(-w * 0.1, h); ctx.fill();
    ctx.strokeStyle = '#ca8a04'; ctx.lineWidth = 2 * devicePixelRatio; ctx.beginPath(); ctx.moveTo(cx, hz); ctx.lineTo(cx, h); ctx.stroke();
    const dt = 0.0022;
    for (const l of lights) {
      l.z = l.red ? l.z - dt * 0.35 : l.z + dt * 0.9;    // red tail lights crawl away, white headlights come fast
      if (l.z < 0.02) l.z = 1; if (l.z > 1) l.z = 0.02;
      const p = l.z * l.z, y = hz + (h - hz) * p, x = cx + l.lane * w * 0.6 * p, s = 1.5 + 9 * p;
      ctx.shadowBlur = 14 * p * devicePixelRatio + 4; ctx.shadowColor = l.red ? '#ef4444' : '#fef3c7'; ctx.fillStyle = l.red ? '#f87171' : '#fffbeb';
      for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(x + d * s * 1.6, y, s * devicePixelRatio * 0.5, 0, 7); ctx.fill(); }
    }
    ctx.shadowBlur = 0;
    const el2 = (now - t0) / 1000, ps = el.querySelectorAll('p');
    ps[0].classList.toggle('on', el2 > 0.4); ps[1].classList.toggle('on', el2 > 2);
    el.querySelector('.lg')!.classList.toggle('on', el2 > 3.6); ps[2].classList.toggle('on', el2 > 4.2);
    if (el2 > 7.2) finish(); else requestAnimationFrame(frame);
  }
  function finish() { if (!alive) return; alive = false; localStorage.setItem('kf-intro', '1'); el.style.opacity = '0'; setTimeout(() => { el.remove(); done(); }, 600); }
  el.querySelector<HTMLButtonElement>('.skip')!.onclick = finish;
  requestAnimationFrame(frame);
}

// ───────── The page ─────────
export function showWelcome(root: HTMLElement, act: WelcomeActions, onLang: (l: Lang) => void) {
  css();
  const lang = getLang(), t = W[lang];
  root.innerHTML = `
  <div class="wtop">${WORDMARK}<span class="sp"></span><div class="lg"><button data-wl="ln" aria-pressed="${lang === 'ln'}">LN</button><button data-wl="fr" aria-pressed="${lang === 'fr'}">FR</button></div></div>
  <div class="scene">${streetScene()}
    <div class="chip live"><div><small id="wRun">Bd du 30 Juin</small><b id="wPct">–</b></div><div><small>${t.state} · ${t.est}</small><em id="wState">–</em></div></div>
    <div class="chip notif">${PIN}<div><small>KINSHASA FLOW</small><span>${t.notif}</span></div></div>
    <button class="replay">${t.replay}</button></div>
  <div class="whero"><span class="kick">⚡ ${t.kicker}</span><h1>${t.h1a}<span>${t.h1b}</span></h1><p class="ld">${t.lead}</p>
    <button class="wbtn y" data-w="up">${t.cta} →</button><button class="wbtn o" data-w="in">${t.login}</button><button class="wlink" data-w="guest">${t.look}</button>
    <div class="wstats"><div><b id="wIdx">–</b><span>${t.s1}</span></div><div><b id="wRuns">9</b><span>${t.s2}</span></div><div><b>24</b><span>${t.s3}</span></div><div><b id="wRep">–</b><span>${t.s4}</span></div></div></div>
  <section class="wsec"><p class="k">${t.storyK}</p><h2>${t.storyH}</h2><div class="eps">
    ${[['01', t.e1, t.e1d], ['02', t.e2, t.e2d], ['03', t.e3, t.e3d]].map(([n, h, p]) => `<article class="ep"><div class="no">${n}</div><h3>${h}</h3><p>${p}</p></article>`).join('')}</div></section>
  <section class="wsec"><p class="k">${t.runsK}</p><h2>${t.runsH}</h2><div class="runs" id="wRunsList"></div></section>
  <section class="wsec"><p class="k">${t.toolsK}</p><h2>${t.toolsH}</h2><div class="tools">
    ${[['🗺️', '#1e3a5f', t.t1, t.t1d], ['⚠️', '#5b1414', t.t2, t.t2d], ['🏍️', '#3a3410', t.t3, t.t3d], ['💬', '#14532d', t.t4, t.t4d]].map(([i, c, h, p]) => `<div class="tool"><div class="ic" style="background:${c}">${i}</div><h3>${h}</h3><p>${p}</p></div>`).join('')}</div></section>
  <section class="wsec"><p class="k">${t.lexK}</p><h2>${t.lexH}</h2><p style="color:#8ea0b5;margin:-6px 0 12px;font-size:13.5px">${t.lexP}</p>
    <div class="lex">${LEX.map(([w], i) => `<button data-lx="${i}">${w}</button>`).join('')}</div><div class="lexout" id="wLex">“Tokende !” · On y va !</div></section>
  <footer class="wfoot">${WORDMARK}<p>${t.foot}</p><p>© 2026 Swazi Appli Lab sarl</p></footer>
  <div class="wbar"><button class="wbtn y" data-w="up">${t.cta} →</button></div>`;
  for (const b of root.querySelectorAll<HTMLElement>('[data-w]')) b.onclick = () => (b.dataset.w === 'up' ? act.signUp() : b.dataset.w === 'in' ? act.signIn() : act.guest());
  for (const b of root.querySelectorAll<HTMLElement>('[data-wl]')) b.onclick = () => { onLang(b.dataset.wl as Lang); showWelcome(root, act, onLang); };
  for (const b of root.querySelectorAll<HTMLElement>('[data-lx]')) b.onclick = () => {
    const [w, fr] = LEX[Number(b.dataset.lx)];
    for (const o of root.querySelectorAll('[data-lx]')) o.setAttribute('aria-pressed', String(o === b));
    root.querySelector('#wLex')!.textContent = `“${w}” · ${fr}`;
  };
  // The bottom button shows only once the hero's own button has scrolled away.
  const bar = root.querySelector('.wbar')!, heroBtn = root.querySelector('.whero .wbtn.y')!;
  bar.classList.add('off');
  new IntersectionObserver(([e]) => bar.classList.toggle('off', e.isIntersecting || e.boundingClientRect.top > 0), { root }).observe(heroBtn);
  root.querySelector<HTMLButtonElement>('.replay')!.onclick = () => intro(t, () => {});
  // Live numbers from the city.
  fetch('/api/stats').then(r => r.json()).then((s: Stats) => {
    const levelOf = (v: number): Level => v < 30 ? 'fluide' : v < 55 ? 'modere' : v < 78 ? 'bouchon' : 'bloque';
    const idx = root.querySelector('#wIdx') as HTMLElement; idx.textContent = String(s.congestion); idx.style.color = COL[levelOf(s.congestion)];
    root.querySelector('#wRep')!.textContent = String(s.reports.open);
    root.querySelector('#wRuns')!.textContent = String(s.hotspots.length);
    const head = s.hotspots.find(h => h.id === 'mandela-30juin') ?? s.hotspots[0];
    if (head) {
      root.querySelector('#wRun')!.textContent = head.name.replace(/\s*\(.*\)/, '').replace('Rond-point Mandela', 'Bd du 30 Juin');
      const p = root.querySelector('#wPct') as HTMLElement; p.innerHTML = `${Math.round(head.ratio * 100)}<span style="font:600 10px Inter;color:#94a3b8"> %</span>`; p.style.color = COL[head.level];
      root.querySelector('#wState')!.textContent = t[`lv_${head.level}`];
    }
    const list = root.querySelector('#wRunsList')!;
    list.innerHTML = s.hotspots.slice().sort((a, b) => a.ratio - b.ratio).map((h, i) => `<button class="run" data-run="${i}"><span class="n">${String(i + 1).padStart(2, '0')}</span>
      <span><b>${h.name.replace(/\s*\(.*\)/, '')}</b><small>${RUN_NOTE[h.id]?.[lang] ?? ''}</small></span>
      <span class="lv" style="color:${COL[h.level]}"><i style="background:${COL[h.level]}"></i>${t[`lv_${h.level}`]}<br><small style="color:#7dd3fc">${t.go}</small></span></button>`).join('');
    const sorted = s.hotspots.slice().sort((a, b) => a.ratio - b.ratio);
    for (const b of list.querySelectorAll<HTMLElement>('[data-run]')) b.onclick = () => { const h = sorted[Number(b.dataset.run)]; act.guest({ pos: [h.lng, h.lat], name: h.name }); };
  }).catch(() => {});
  root.hidden = false;
  if (!localStorage.getItem('kf-intro')) intro(t, () => {});
}
