/**
 * Kinshasa landmarks for quick destinations and street search. Approximate positions; to be
 * checked on the ground and extended (rond-points, markets, churches, bus stops) during the pilot.
 */
export interface Place { id: string; name: string; lat: number; lng: number; keywords: string[] }

export const PLACES: Place[] = [
  { id: 'limete-echangeur', name: 'Échangeur de Limete', lat: -4.357, lng: 15.358, keywords: ['limete', 'echangeur', 'lumumba'] },
  { id: 'kintambo-magasin', name: 'Kintambo Magasin', lat: -4.327, lng: 15.274, keywords: ['kintambo', 'magasin'] },
  { id: 'matadi-upn', name: 'Route de Matadi (UPN)', lat: -4.38, lng: 15.258, keywords: ['upn', 'matadi', 'binza'] },
  { id: 'lumumba-pascal', name: 'Boulevard Lumumba (Pascal)', lat: -4.385, lng: 15.42, keywords: ['pascal', 'lumumba', 'masina'] },
  { id: 'bypass-triangle', name: 'Avenue By-Pass (Triangle)', lat: -4.41, lng: 15.315, keywords: ['bypass', 'by-pass', 'triangle', 'lemba'] },
  { id: 'mandela-30juin', name: 'Rond-point Mandela (Bd du 30 Juin)', lat: -4.312, lng: 15.298, keywords: ['mandela', '30 juin', 'gombe'] },
  { id: 'kalamu-victoire', name: 'Rond-point Victoire', lat: -4.343, lng: 15.312, keywords: ['victoire', 'kasa-vubu', 'kalamu'] },
  { id: 'universite-pontgabu', name: "Av. de l'Université (Pont Gabu)", lat: -4.355, lng: 15.318, keywords: ['gabu', 'universite'] },
  { id: 'ndjili-aeroport', name: "Aéroport de N'djili", lat: -4.386, lng: 15.444, keywords: ['aeroport', 'ndjili', "n'djili"] },
];

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function searchPlaces(q: string, limit = 8): Place[] {
  const f = fold(q.trim());
  if (!f) return PLACES.slice(0, limit);
  return PLACES.filter(p => fold(p.name).includes(f) || p.keywords.some(k => fold(k).includes(f))).slice(0, limit);
}
