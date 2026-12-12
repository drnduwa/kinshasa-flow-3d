/**
 * On-screen text in Lingala (default) and French. Spoken announcements stay in French,
 * because phones have no Lingala voice.
 *
 * LINGALA TO REVIEW: these Lingala lines are a first draft written without a fluent speaker.
 * The street words (wewa, ebebi, mbangu…) must be checked and tuned by someone from Kinshasa
 * before any public release.
 */
export type Lang = 'ln' | 'fr';

const FR = {
  'demo.badge': 'Trafic de démonstration',
  'demo.badge.title': "Couleurs d'exemple pour tester, pas des mesures",
  'live.badge': 'Trafic : mesuré et habituel',
  'where': 'Où allez-vous ?',
  'where.ph': 'Ex. Échangeur de Limete, aéroport…',
  'go': 'Démarrer',
  'demo': 'Démo (sans rouler)',
  'mode.car': 'Voiture', 'mode.moto': 'Moto', 'mode.foot': 'À pied',
  'choose': 'Choisissez votre itinéraire',
  'cancel': 'Annuler',
  'fastest': 'Le plus rapide',
  'same.time': 'Même temps',
  'via': 'par {name}', 'route': 'itinéraire',
  'jams': '{n} bouchon(s)', 'no.jam': 'sans bouchon connu',
  'fluide': 'Fluide', 'modere': 'Modéré', 'bouchon': 'Bouchon', 'bloque': 'Bloqué',
  'in': 'Dans {d}',
  'arrive': 'Arrivée', 'depart': 'Démarrez{on}', 'roundabout': 'Au rond-point, continuez{on}', 'continue': 'Continuez{on}',
  'straight': 'Continuez tout droit{on}', 'turn': 'Tournez {dir}{on}', 'on': ' sur {name}',
  'left': 'à gauche', 'right': 'à droite', 'slight left': 'légèrement à gauche', 'slight right': 'légèrement à droite',
  'sharp left': 'franchement à gauche', 'sharp right': 'franchement à droite', 'uturn': 'demi-tour',
  'eta': '{min} min · arrivée {clock}', 'to': 'vers {name}', 'demo.tag': ' · démo',
  'jam.title': '{level} dans {d}', 'usual': ' (habituel à cette heure)', 'extra': ' : environ +{min} min',
  'bis': 'Itinéraire bis (−{min} min)', 'bis.short': 'Itinéraire bis', 'ok': 'OK',
  'err.search': 'Recherche impossible : pas de connexion au serveur.',
  'err.gps': 'Position introuvable. Autorisez la localisation, ou essayez la démo.',
  'err.route': 'Itinéraire impossible : {msg}',
  'night': 'Nuit', 'day': 'Jour', 'cars': 'Autos', 'people': 'Gens', 'rain': 'Pluie',
  'foot.note': 'À pied : temps de marche, le trafic est indiqué pour information.',
  'consent.title': 'Aidez Kinshasa à rouler mieux',
  'consent.agree': "J'accepte de partager", 'consent.refuse': 'Naviguer sans partager',
};
type Key = keyof typeof FR;

// LINGALA TO REVIEW (see the note at the top).
const LN: Record<Key, string> = {
  'demo.badge': 'Trafic ya démo',
  'demo.badge.title': 'Ba couleurs ya kotesta, ezali ya solo te',
  'live.badge': 'Trafic : oyo emonani mpe ya mikolo nyonso',
  'where': 'Ozali kokende wapi ?',
  'where.ph': 'Ndakisa: Échangeur ya Limete, aéroport…',
  'go': 'Tokende !',
  'demo': 'Démo (kotambola te)',
  'mode.car': 'Motuka', 'mode.moto': 'Wewa', 'mode.foot': 'Na makolo',
  'choose': 'Pona nzela na yo',
  'cancel': 'Tika',
  'fastest': 'Ya mbangu koleka',
  'same.time': 'Ntango moko',
  'via': 'na {name}', 'route': 'nzela',
  'jams': 'bouchon {n}', 'no.jam': 'bouchon eyebani te',
  'fluide': 'Polele', 'modere': 'Malembe', 'bouchon': 'Bouchon', 'bloque': 'Ekangami',
  'in': 'Na {d}',
  'arrive': 'Okomi !', 'depart': 'Banda{on}', 'roundabout': 'Na rond-point, kende{on}', 'continue': 'Kende liboso{on}',
  'straight': 'Kende semba{on}', 'turn': 'Baluka {dir}{on}', 'on': ' na {name}',
  'left': 'na lobɔkɔ ya mwasi', 'right': 'na lobɔkɔ ya mobali', 'slight left': 'moke na lobɔkɔ ya mwasi', 'slight right': 'moke na lobɔkɔ ya mobali',
  'sharp left': 'makasi na lobɔkɔ ya mwasi', 'sharp right': 'makasi na lobɔkɔ ya mobali', 'uturn': 'zonga nsima',
  'eta': '{min} min · okokoma {clock}', 'to': 'ko {name}', 'demo.tag': ' · démo',
  'jam.title': 'Ebebi ! {level} na {d}', 'usual': ' (ndenge ezalaka na ngonga oyo)', 'extra': ' : pene na +{min} min',
  'bis': 'Nzela mosusu (−{min} min)', 'bis.short': 'Nzela mosusu', 'ok': 'Nayoki',
  'err.search': 'Koluka ekoki te : connexion ezali te.',
  'err.gps': 'Esika ozali emonani te. Pesa nzela na localisation, to meka démo.',
  'err.route': 'Nzela emonani te : {msg}',
  'night': 'Butu', 'day': 'Moi', 'cars': 'Mituka', 'people': 'Bato', 'rain': 'Mbula',
  'foot.note': 'Na makolo : ntango ya kotambola, trafic ezali kaka mpo na koyeba.',
  'consent.title': 'Salisa Kinshasa etambola malamu',
  'consent.agree': 'Nandimi kokabola', 'consent.refuse': 'Kende kozanga kokabola',
};

let lang: Lang = (localStorage.getItem('kf-lang') as Lang | null) ?? 'ln';
export const getLang = () => lang;
export function setLang(l: Lang) { lang = l; localStorage.setItem('kf-lang', l); document.documentElement.lang = l; applyStatic(); }

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const s = (lang === 'ln' ? LN : FR)[key] ?? FR[key];
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
/** French, whatever the screen language: for spoken announcements. */
export function fr(key: Key, vars: Record<string, string | number> = {}): string {
  return FR[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

/** Elements with data-i18n="key" get their text; data-i18n-ph="key" their placeholder. */
export function applyStatic() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as Key);
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh as Key);
  for (const el of document.querySelectorAll<HTMLElement>('[data-lang]')) el.setAttribute('aria-pressed', String(el.dataset.lang === lang));
}
