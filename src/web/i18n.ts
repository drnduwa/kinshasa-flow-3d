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
  'demo.badge': 'Trafic : mesuré + démo',
  'demo.badge.title': "Couleurs vives : Google et membres. Couleurs pâles : exemples de démonstration là où rien n'est encore mesuré",
  'live.badge': 'Trafic : mesuré et habituel', 'back.app': 'Retour',
  'where': 'Où allez-vous ?',
  'where.ph': 'Ex. Échangeur de Limete, aéroport…',
  'go': 'Démarrer',
  'demo': 'Démo (sans rouler)',
  'mode.car': 'Voiture', 'mode.moto': 'Moto', 'mode.foot': 'À pied',
  'choose': 'Choisissez votre itinéraire',
  'cancel': 'Annuler',
  'trip.title': 'Votre trajet vers {name}', 'trip.sub': 'Itinéraire choisi sur la carte · {mode}', 'trip.go': 'Démarrer la navigation', 'trip.preview': 'Aperçu du trajet',
  'trip.change': 'Changer', 'trip.gpswait': 'Recherche de votre position…',
  'trip.nogps': "Position introuvable : autorisez la localisation pour ce site dans le navigateur, puis touchez « Démarrer la navigation ». Vous pouvez aussi regarder l'aperçu du trajet.",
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
  'night': 'Nuit', 'day': 'Jour', 'cars': 'Autos', 'people': 'Gens', 'rain': 'Pluie', 'view.street': 'Dedans', 'view.high': 'Haut', 'passing': 'Vous passez près de : {name} ({kind})',
  'foot.note': 'À pied : temps de marche, le trafic est indiqué pour information.',
  'report': 'Signaler', 'report.title': "Qu'est-ce que vous voyez ?", 'report.where.me': 'À votre position', 'report.where.map': 'Au centre de la carte (déplacez la carte pour viser)',
  'report.moving': 'Arrêtez-vous, ou laissez un passager signaler.', 'report.passenger': 'Je suis passager', 'report.sent': 'Merci ! Signalé : {kind}.', 'report.fail': "Le signalement n'a pas pu partir.",
  'inc.accident': 'Accident', 'inc.police': 'Police / contrôle', 'inc.works': 'Travaux', 'inc.pothole': 'Gros trou', 'inc.flood': 'Inondation', 'inc.other': 'Autre',
  'inc.still': 'Toujours là', 'inc.gone': 'Plus là', 'inc.ago': 'il y a {min} min', 'inc.ahead': '{kind} dans {d}',
  'streets': 'Trafic d\'une rue', 'streets.ph': 'Nom de l\'avenue, ex. Kasa-Vubu', 'streets.go': 'Chercher', 'streets.none': 'Aucune rue trouvée à Kinshasa.',
  'streets.off': 'Recherche de rues pas encore activée sur ce serveur.', 'streets.near': 'près de {place}', 'streets.place': 'Lieu connu · trouver sa rue', 'streets.addr': 'Adresse (Google) · trouver sa rue', 'streets.busy': 'Recherche…', 'streets.nomap': 'Pas de rue nommée sur la carte à cet endroit.',
  'rep.live': 'Mesuré par des conducteurs ces 10 dernières minutes', 'rep.usual': 'Habituel à cette heure (6 dernières semaines)',
  'rep.demo': 'Trafic de démonstration : pas encore de conducteurs sur cette rue', 'rep.none': 'Pas encore de données sur cette rue',
  'rep.speed': 'Vitesse {v} km/h (libre : {f} km/h)', 'rep.delay': 'Retard : {d} min par km', 'rep.trips': '{n} trajets',
  'rep.noinc': 'Aucun signalement en ce moment', 'rep.inc': '{n} signalement(s)', 'close': 'Fermer',
  'fc.now': 'Maintenant', 'fc.in': 'Dans {when}',
  'fc.note': "Prévision estimée d'après les heures de pointe habituelles de Kinshasa et les signalements. Ce n'est pas une mesure.",
  'consent.title': 'Aidez Kinshasa à rouler mieux',
  'consent.agree': "J'accepte de partager", 'consent.refuse': 'Naviguer sans partager',
};
type Key = keyof typeof FR;

// LINGALA TO REVIEW (see the note at the top).
const LN: Record<Key, string> = {
  'demo.badge': 'Trafic : ya solo + démo',
  'demo.badge.title': 'Ba couleurs makasi: Google na bato. Ba couleurs pâles: ndakisa ya démo esika eza naino na mesure te',
  'live.badge': 'Trafic : oyo emonani mpe ya mikolo nyonso', 'back.app': 'Zonga',
  'where': 'Ozali kokende wapi ?',
  'where.ph': 'Ndakisa: Échangeur ya Limete, aéroport…',
  'go': 'Tokende !',
  'demo': 'Démo (kotambola te)',
  'mode.car': 'Motuka', 'mode.moto': 'Wewa', 'mode.foot': 'Na makolo',
  'choose': 'Pona nzela na yo',
  'cancel': 'Tika',
  'trip.title': 'Mobembo na yo kino {name}', 'trip.sub': 'Nzela oponi na carte · {mode}', 'trip.go': 'Banda kotambola', 'trip.preview': 'Tala nzela liboso',
  'trip.change': 'Kobongola', 'trip.gpswait': 'Tozali koluka esika ozali…',
  'trip.nogps': 'Esika ozali emonani te: pesa nzela na localisation na navigateur, sima finá « Banda kotambola ». Okoki mpe kotala nzela liboso.',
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
  'night': 'Butu', 'day': 'Moi', 'cars': 'Mituka', 'people': 'Bato', 'rain': 'Mbula', 'view.street': 'Na kati', 'view.high': 'Likolo', 'passing': 'Ozali koleka pembeni ya {name} ({kind})',
  'foot.note': 'Na makolo : ntango ya kotambola, trafic ezali kaka mpo na koyeba.',
  'report': 'Lakisa', 'report.title': 'Ozali komona nini ?', 'report.where.me': 'Esika ozali', 'report.where.map': 'Na katikati ya carte (tambwisa carte mpo na kopona)',
  'report.moving': 'Telema liboso, to tika passager alakisa.', 'report.passenger': 'Nazali passager', 'report.sent': 'Melesi ! Olakisi : {kind}.', 'report.fail': 'Elakiseli ekendeki te.',
  'inc.accident': 'Accident', 'inc.police': 'Bapolisi / contrôle', 'inc.works': 'Misala na nzela', 'inc.pothole': 'Libulu monene', 'inc.flood': 'Mai etondi', 'inc.other': 'Eloko mosusu',
  'inc.still': 'Ezali kaka', 'inc.gone': 'Esili', 'inc.ago': 'banda min {min}', 'inc.ahead': '{kind} na {d}',
  'streets': 'Trafic ya balabala', 'streets.ph': 'Kombo ya avenue, nd. Kasa-Vubu', 'streets.go': 'Luka', 'streets.none': 'Balabala emonani te na Kinshasa.',
  'streets.off': 'Koluka balabala ebandi naino te na serveur oyo.', 'streets.near': 'pembeni ya {place}', 'streets.place': 'Esika eyebani · luka balabala na yango', 'streets.addr': 'Adresi (Google) · luka balabala na yango', 'streets.busy': 'Bozali koluka…', 'streets.nomap': 'Balabala na kombo ezali te na carte awa.',
  'rep.live': 'Bashoferi bamoni yango na miniti 10 oyo eleki', 'rep.usual': 'Ndenge ezalaka na ngonga oyo (pɔsɔ 6 eleki)',
  'rep.demo': 'Trafic ya démo : bashoferi naino te na balabala oyo', 'rep.none': 'Ba données naino te na balabala oyo',
  'rep.speed': 'Mbangu {v} km/h (soki polele : {f} km/h)', 'rep.delay': 'Retard : {d} min na km', 'rep.trips': 'mobembo {n}',
  'rep.noinc': 'Elakiseli moko te sikoyo', 'rep.inc': 'Elakiseli {n}', 'close': 'Kanga',
  'fc.now': 'Sikoyo', 'fc.in': 'Na {when}',
  'fc.note': 'Likanisi kolandana na ngonga ya mbulamatari ebele ya momesano na Kinshasa mpe bilakiseli. Ezali komeka te.',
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
