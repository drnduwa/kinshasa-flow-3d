/** Words of the mobile app, in Lingala (default) and French. The Lingala is a draft to be checked by a native speaker. */
export type Lang = 'ln' | 'fr';

const FR = {
  tagline: 'Le trafic de Kinshasa, en direct, par ses habitants',
  'auth.in': 'Se connecter', 'auth.up': "Créer un compte", 'auth.name': 'Votre nom', 'auth.email': 'E-mail', 'auth.pw': 'Mot de passe (6 caractères min.)',
  'auth.commune': 'Votre commune', 'auth.vehicle': 'Vous circulez surtout en', 'auth.go.in': 'Entrer', 'auth.go.up': 'Créer mon compte',
  'auth.google': 'Continuer avec Google', 'auth.guest': 'Visiter sans compte', 'auth.or': 'ou',
  'auth.err.email': "Cet e-mail n'est pas valide.", 'auth.err.password': 'Le mot de passe doit avoir au moins 6 caractères.',
  'auth.err.name': 'Écrivez votre nom.', 'auth.err.exists': 'Un compte existe déjà avec cet e-mail. Connectez-vous.',
  'auth.err.credentials': 'E-mail ou mot de passe incorrect.', 'auth.err.other': "Ça n'a pas marché. Réessayez.",
  'auth.secure': 'Comptes sécurisés par Firebase', 'auth.local': 'Version démo : comptes gardés sur le serveur de test',
  'v.car': 'Voiture', 'v.taxi': 'Taxi', 'v.moto': 'Moto (wewa)', 'v.bus': 'Bus / 207', 'v.foot': 'À pied',
  'tab.home': 'Accueil', 'tab.map': 'Carte', 'tab.report': 'Signaler', 'tab.chat': 'Discussion', 'tab.me': 'Moi',
  hello: 'Mbote, {name}', 'hello.guest': 'Mbote !', 'city.now': 'Kinshasa maintenant',
  'idx.title': 'Indice de congestion', 'idx.est': 'estimation', 'lvl.fluide': 'Fluide', 'lvl.modere': 'Ralenti', 'lvl.bouchon': 'Embouteillé', 'lvl.bloque': 'Bloqué',
  'idx.low': 'La ville roule bien', 'idx.mid': 'Ralentissements dans la ville', 'idx.high': 'Heure de pointe : prévoyez du temps', 'idx.max': 'Très chargé partout',
  'today.curve': 'Aujourd’hui, heure par heure', 'hot': 'Points chauds', 'hot.sub': 'Où ça bloque en ce moment', 'go.there': 'Y aller', speedpct: '{n} % de la vitesse normale',
  'quick': 'Aller vite à…', 'feed': 'Signalé près de vous', 'feed.none': 'Aucun signalement ouvert. Soyez le premier !',
  'stats.members': 'Membres', 'stats.reports': 'Signalements', 'stats.msgs': 'Messages', 'stats.routes': 'Itinéraires',
  'where': 'Où allez-vous ?', 'from.me': 'Depuis ma position', 'from.center': 'Depuis le centre (Gombe)',
  'routes': 'Itinéraires', 'fastest': 'Le plus rapide', 'min': 'min', 'delay': '+{n} min de bouchons', 'nodelay': 'Sans bouchon connu',
  'wx.rain': 'Pluie {n} %', 'wx.feels': 'ressenti {n}°', 'wx.air': 'Air', 'r.more': '{n} autre(s) itinéraire(s) et sources ⌃', 'r.src': 'Sources du trafic ⌃', 'r.less': 'Réduire ⌄', 'near.fuel': '⛽ Essence', 'near.hospital': '🏥 Hôpital', 'near.pharmacy': '💊 Pharmacie', 'near.market': '🛒 Marché', 'near.bank': '🏦 Banque', 'near.none': 'Rien trouvé ici pour le moment.', 'near.busy': 'Recherche du jour atteinte, réessayez demain.', 'photo': 'Photo de la rue', 'photo.none': 'Pas encore de photo de rue ici.', 'addr': 'Adresse', 'leg.members': 'Membres', 'leg.google': 'Google', 'leg.demo': 'Démo', 'src.title': 'D’après', 'src.live': 'trajets des membres maintenant', 'src.usual': 'trajets des membres à cette heure', 'src.google': 'Google', 'src.sample': 'exemple de démonstration',
  'src.reports': '{n} signalement(s) sur la route', 'src.none': 'Pas encore de trajets de membres ici : temps calculé aux vitesses normales',
  'mode.car': 'Voiture', 'mode.moto': 'Moto', 'mode.foot': 'À pied', 'start3d': 'Conduire en 3D', 'clear': 'Effacer',
  'legend': 'Légende', 'err.route': "Pas d'itinéraire trouvé.", 'loading': 'Chargement…', 'fc.now': 'Maintenant', 'fc.30': '+30 min', 'fc.60': '+1 h',
  'rep.title': "Qu'est-ce que vous voyez ?", 'rep.where': 'Ce sera placé à votre position, ou au centre de la carte.', 'rep.sent': 'Merci ! Signalement envoyé.', 'rep.fail': "Le signalement n'a pas pu partir.",
  'inc.accident': 'Accident', 'inc.police': 'Police / contrôle', 'inc.works': 'Travaux', 'inc.pothole': 'Gros trou', 'inc.flood': 'Inondation', 'inc.other': 'Embouteillage / autre',
  ago: 'il y a {n} min', 'agoh': 'il y a {n} h', still: 'Toujours là', gone: "N'y est plus", confirms: '{n} confirmation(s)',
  'vote.thanks': 'Merci, c’est noté.', 'rep.pending': 'Merci ! Vous recevrez +{n} 🪙 dès qu’un autre membre sur place confirme.',
  'rep.merged': 'Merci ! Déjà signalé ici : votre envoi le confirme.', 'rep.far': 'Envoyé. Les jetons sont pour les signalements faits sur place, avec la localisation.',
  'rep.limit': 'Envoyé. Limite de signalements récompensés atteinte pour aujourd’hui.',
  'chat.ph': 'Écrire un message…', 'chat.signin': 'Créez un compte pour écrire.', 'chat.sample': 'exemple', 'chat.share': 'Partager le trafic ici', 'chat.photo': 'Photo', 'chat.voice': 'Note vocale', 'chat.rec': 'Enregistrement… touchez ■ pour envoyer', 'chat.cancel': 'Annuler', 'chat.mic': 'Autorisez le micro pour enregistrer une note vocale.', 'chat.nomic': 'Ce téléphone ne peut pas enregistrer de note vocale ici.', 'chat.big': 'Fichier trop lourd.', 'chat.sending': 'Envoi…', 'chat.many': 'Trop d’envois cette heure-ci, réessayez plus tard.',
  'room.kinshasa': 'Kinshasa', 'room.gombe': 'Gombe', 'room.limete': 'Limete', 'room.lemba': 'Lemba', 'room.ngaliema': 'Ngaliema', 'room.masina': 'Masina', 'room.kalamu': 'Kalamu',
  'me.lang': 'Langue', 'me.out': 'Se déconnecter', 'me.dash': 'Tableau de bord', 'me.3d': 'Vue 3D conduite', 'me.since': 'Membre depuis {d}',
  'ai.title': 'Demande à K-Flow AI', 'ai.sub': 'Où ça bloque ? Quelle route prendre ? Parle-lui en lingala ou en français.',
  'wal.sub': 'jetons · touchez pour recharger', 'wal.buy': 'Recharger', 'wal.signin': 'Créez un compte gratuit pour continuer : 50 jetons offerts.',
  'me.guest': 'Vous visitez sans compte.', 'me.join': 'Créer un compte', 'me.mode': 'Mode', 'me.about': 'Kinshasa Flow · version démo',
  'demo.note': 'Trafic de démonstration : estimation, pas encore des mesures.', 'install': 'Ajouter à l’écran d’accueil',
};
type Key = keyof typeof FR;

const LN: Record<Key, string> = {
  tagline: 'Trafic ya Kinshasa, na mbala moko, na bato ya Kinshasa',
  'auth.in': 'Kota', 'auth.up': 'Komikomisa', 'auth.name': 'Kombo na yo', 'auth.email': 'E-mail', 'auth.pw': 'Mot de passe (6 caractères)',
  'auth.commune': 'Commune na yo', 'auth.vehicle': 'Otambolaka mingi na', 'auth.go.in': 'Kota', 'auth.go.up': 'Fungola compte na ngai',
  'auth.google': 'Kota na Google', 'auth.guest': 'Tala kozanga compte', 'auth.or': 'to',
  'auth.err.email': 'E-mail oyo ezali malamu te.', 'auth.err.password': 'Mot de passe esengeli kozala na ba caractères 6 to koleka.',
  'auth.err.name': 'Koma kombo na yo.', 'auth.err.exists': 'Compte ezali kala na e-mail oyo. Kota.',
  'auth.err.credentials': 'E-mail to mot de passe ezali malamu te.', 'auth.err.other': 'Esalemi te. Meka lisusu.',
  'auth.secure': 'Ba compte ebatelami na Firebase', 'auth.local': 'Version démo : ba compte ebombami na serveur ya test',
  'v.car': 'Motuka', 'v.taxi': 'Taxi', 'v.moto': 'Wewa', 'v.bus': 'Bisi / 207', 'v.foot': 'Na makolo',
  'tab.home': 'Ndako', 'tab.map': 'Carte', 'tab.report': 'Lakisa', 'tab.chat': 'Masolo', 'tab.me': 'Ngai',
  hello: 'Mbote, {name}', 'hello.guest': 'Mbote !', 'city.now': 'Kinshasa sikoyo',
  'idx.title': 'Bouchon na engumba', 'idx.est': 'likanisi', 'lvl.fluide': 'Polele', 'lvl.modere': 'Malembe', 'lvl.bouchon': 'Bouchon', 'lvl.bloque': 'Ekangami',
  'idx.low': 'Engumba ezali kotambola malamu', 'idx.mid': 'Nzela ebandi kokangama', 'idx.high': 'Ngonga ya bouchon : bima noki', 'idx.max': 'Bouchon bisika nyonso',
  'today.curve': 'Lelo, ngonga na ngonga', hot: 'Bisika ya makasi', 'hot.sub': 'Esika nzela ekangami sikoyo', 'go.there': 'Kende kuna', speedpct: 'mbangu {n} % ya momesano',
  quick: 'Kende noki na…', feed: 'Bilakiseli pembeni na yo', 'feed.none': 'Elakiseli moko te. Zala moto ya liboso !',
  'stats.members': 'Bato', 'stats.reports': 'Bilakiseli', 'stats.msgs': 'Ba message', 'stats.routes': 'Banzela',
  where: 'Ozali kokende wapi ?', 'from.me': 'Kobanda esika nazali', 'from.center': 'Kobanda na Gombe',
  routes: 'Banzela', fastest: 'Ya mbangu koleka', min: 'min', delay: '+{n} min ya bouchon', nodelay: 'Bouchon eyebani te',
  'wx.rain': 'Mbula {n} %', 'wx.feels': 'eyokani {n}°', 'wx.air': 'Mopepe', 'r.more': 'Banzela mosusu {n} na bisika euti ⌃', 'r.src': 'Bisika trafic euti ⌃', 'r.less': 'Kokitisa ⌄', 'near.fuel': '⛽ Esanse', 'near.hospital': '🏥 Lopitalo', 'near.pharmacy': '💊 Farmasi', 'near.market': '🛒 Zando', 'near.bank': '🏦 Banki', 'near.none': 'Eloko te awa sikoyo.', 'near.busy': 'Boluki ya lelo esili, meka lobi.', 'photo': 'Foto ya nzela', 'photo.none': 'Foto ya nzela ezali naino te awa.', 'addr': 'Adresi', 'leg.members': 'Bato', 'leg.google': 'Google', 'leg.demo': 'Démo', 'src.title': 'Euti na', 'src.live': 'mobembo ya bato sikoyo', 'src.usual': 'mobembo ya bato na ngonga oyo', 'src.google': 'Google', 'src.sample': 'ndakisa ya kolakisa',
  'src.reports': 'bilakiseli {n} na nzela', 'src.none': 'Mobembo ya bato ezali naino awa te : ntango etangami na mbangu ya momesano',
  'mode.car': 'Motuka', 'mode.moto': 'Wewa', 'mode.foot': 'Na makolo', start3d: 'Kumba na 3D', clear: 'Longola',
  legend: 'Ndimbola', 'err.route': 'Nzela emonani te.', loading: 'Ezali koya…', 'fc.now': 'Sikoyo', 'fc.30': '+30 min', 'fc.60': '+1 ngonga',
  'rep.title': 'Ozali komona nini ?', 'rep.where': 'Ekotiama esika ozali, to na katikati ya carte.', 'rep.sent': 'Melesi ! Elakiseli ekendeki.', 'rep.fail': 'Elakiseli ekendeki te.',
  'inc.accident': 'Accident', 'inc.police': 'Bapolisi / contrôle', 'inc.works': 'Misala na nzela', 'inc.pothole': 'Libulu monene', 'inc.flood': 'Mai etondi', 'inc.other': 'Bouchon / mosusu',
  ago: 'banda min {n}', agoh: 'banda ngonga {n}', still: 'Ezali kaka', gone: 'Ezali lisusu te', confirms: 'bandimi {n}',
  'vote.thanks': 'Melesi, tozwi yango.', 'rep.pending': 'Melesi ! Okozwa +{n} 🪙 soki moto mosusu na esika wana andimi.',
  'rep.merged': 'Melesi ! Esilaki kolakisama awa : yo ondimi yango.', 'rep.far': 'Ekendeki. Ba jeton ezali mpo na bilakiseli oyo esalemi na esika yango.',
  'rep.limit': 'Ekendeki. Lelo osilisi bilakiseli oyo ezwaka ba jeton.',
  'chat.ph': 'Koma message…', 'chat.signin': 'Fungola compte mpo na kokoma.', 'chat.sample': 'ndakisa', 'chat.share': 'Kabola trafic awa', 'chat.photo': 'Foto', 'chat.voice': 'Mongongo', 'chat.rec': 'Ezali kokanga… finá ■ mpo na kotinda', 'chat.cancel': 'Tika', 'chat.mic': 'Pesá nzela na micro mpo na kotinda mongongo.', 'chat.nomic': 'Telefone oyo ekoki te kokanga mongongo awa.', 'chat.big': 'Fichier ezali monene mingi.', 'chat.sending': 'Ezali kotinda…', 'chat.many': 'Otindi mingi na ngonga oyo, meka sima.',
  'room.kinshasa': 'Kinshasa', 'room.gombe': 'Gombe', 'room.limete': 'Limete', 'room.lemba': 'Lemba', 'room.ngaliema': 'Ngaliema', 'room.masina': 'Masina', 'room.kalamu': 'Kalamu',
  'me.lang': 'Lokota', 'me.out': 'Bima', 'me.dash': 'Tableau de bord', 'me.3d': 'Kumba na 3D', 'me.since': 'Banda {d}',
  'ai.title': 'Tuna K-Flow AI', 'ai.sub': 'Nzela ekangami wapi ? Nzela nini olanda ? Loba na ye na lingala to na français.',
  'wal.sub': 'jetons · finá mpo na kobakisa', 'wal.buy': 'Bakisa', 'wal.signin': 'Fungola compte ya ofele mpo na kokoba : jetons 50 ya ofele.',
  'me.guest': 'Ozali kotala kozanga compte.', 'me.join': 'Fungola compte', 'me.mode': 'Mode', 'me.about': 'Kinshasa Flow · version démo',
  'demo.note': 'Trafic ya démo : likanisi, ezali naino ya komeka te.', install: 'Tia yango na écran',
};

let lang: Lang = (localStorage.getItem('kf-lang') as Lang | null) ?? 'ln';
export const getLang = () => lang;
export function setLang(l: Lang) { lang = l; localStorage.setItem('kf-lang', l); document.documentElement.lang = l === 'ln' ? 'ln' : 'fr'; }
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const s = (lang === 'ln' ? LN : FR)[key] ?? FR[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
export type { Key };
