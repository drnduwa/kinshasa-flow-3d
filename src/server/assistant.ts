/**
 * K-Flow, the AI assistant. It answers questions about Kinshasa traffic in Lingala or French from the app's own
 * data: the city index, the busy spots, open reports and, when the question names a place, a route there with
 * traffic. The answer is written by Google Gemini when GEMINI_API_KEY is set, otherwise by built-in sentences.
 */
import { PLACES } from './places.ts';
import type { Level } from '../shared/traffic.ts';

export interface AssistantContext {
  lang: 'ln' | 'fr'; time: string; congestion: number; hotspots: Array<{ name: string; level: Level; ratio: number }>;
  reports: Array<{ kind: string; minutesAgo: number; near: string }>; from: string;
  route?: { to: string; minutes: number; delayMin: number; km: number; jams: number } | null; flash?: boolean;
  /** A place the question names when no route time could be worked out. */
  to?: string;
  /** "Comment est le trafic à … ?": that place's state now, measured or estimated (see check.ts). */
  place?: { name: string; area: string; level: Level; source: 'live' | 'google' | 'usual' | 'estimate'; ageMin: number | null; confidence: number;
    speedKmh: number | null; delayMinPerKm: number | null; trips: number; reports: Array<{ kind: string; minutesAgo: number }>; forecast: Array<{ ahead: number; level: Level }> } | null;
}

/** The question asks how the traffic is somewhere (not how to get there). */
export function asksState(q: string) {
  const f = fold(q);
  return /(trafic|traffic|bouchon|embouteill|circul|roule|bloqu|fluide|situation|etat|comment (est|ca|c ?est)|ca passe|ekangami|nzela ezali|ezali boni|ezali ndenge|ndenge nini)/.test(f)
    && !/(aller|kokende|itineraire|chemin|comment aller|nzela ya kokende|meilleure route|plus rapide)/.test(f);
}
/** The place a question names, as words to look up: a street phrase, or what follows "à", "sur", "na"… */
export function placeWords(q: string): string | null {
  const s = q.replace(/[?!.]+$/g, ' ').trim();
  const road = s.match(/\b((?:avenue|av\.?|ave|boulevard|bd|route|rue|rond[- ]point|pont|place|carrefour|chauss[ée]e|echangeur|échangeur)\s+[^,?!.;]{2,60})/i);
  if (road) return road[1].replace(/\s+(maintenant|sikoyo|now|ce matin|ce soir|aujourd'hui|lelo)\b.*$/i, '').trim();
  const tail = s.match(/(?:^|\s)(?:à|au|aux|sur|vers|du côté de|na|ya)\s+([^,?!.;]{3,60})$/i);
  return tail ? tail[1].replace(/\s+(maintenant|sikoyo|now|lelo)\b.*$/i, '').trim() : null;
}
export interface Dest { name: string; lat: number; lng: number }

/** Approximate centres of Kinshasa's communes, for questions such as "comment aller à Lemba ?". */
const COMMUNES: Array<[string, number, number]> = [
  ['Gombe', -4.305, 15.305], ['Barumbu', -4.315, 15.325], ['Lingwala', -4.322, 15.298], ['Kinshasa', -4.327, 15.311], ['Kintambo', -4.33, 15.272],
  ['Kasa-Vubu', -4.338, 15.303], ['Kalamu', -4.345, 15.317], ['Bandalungwa', -4.346, 15.287], ['Ngiri-Ngiri', -4.355, 15.299], ['Limete', -4.36, 15.345],
  ['Ngaliema', -4.36, 15.25], ['Bumbu', -4.37, 15.29], ['Makala', -4.377, 15.31], ['Matete', -4.38, 15.345], ['Masina', -4.385, 15.4],
  ['Ngaba', -4.385, 15.32], ['Selembao', -4.39, 15.28], ["N'djili", -4.4, 15.375], ['Lemba', -4.4, 15.322], ['Kisenso', -4.41, 15.34],
  ['Kimbanseke', -4.43, 15.4], ['Mont-Ngafula', -4.45, 15.29], ['Nsele', -4.37, 15.5],
];
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '');

/** A destination named in the question: a landmark first, then a commune. */
export function findDestination(q: string): Dest | null {
  const f = ` ${fold(q).replace(/[^a-z0-9 -]/g, ' ')} `;
  for (const p of PLACES) if (p.keywords.some(k => f.includes(` ${fold(k)} `) || f.includes(` ${fold(k)}`))) return { name: p.name, lat: p.lat, lng: p.lng };
  for (const [n, lat, lng] of COMMUNES) if (f.includes(` ${fold(n)} `) || f.includes(` ${fold(n)}`)) return { name: n, lat, lng };
  return null;
}
export function nearestPlace(lat: number, lng: number) {
  let best = 'Gombe', d = Infinity;
  for (const [n, la, ln] of COMMUNES) { const x = Math.hypot(la - lat, ln - lng); if (x < d) { d = x; best = n; } }
  return best;
}

const SRC: Record<'ln' | 'fr', Record<string, string>> = {
  fr: { live: 'mesuré à l’instant par les trajets des membres', google: 'lu sur Google', usual: 'habituel à cette heure d’après les trajets des membres', estimate: 'estimation selon les heures de pointe, pas encore de mesure ici' },
  ln: { live: 'emekami sikoyo na mobembo ya bato', google: 'etangami na Google', usual: 'ndenge ezalaka na ngonga oyo', estimate: 'likanisi na ngonga ya bouchon, mesure naino te awa' },
};
const KIND: Record<string, string> = { accident: 'accident', flood: 'inondation', works: 'travaux', police: 'contrôle de police', pothole: 'nid-de-poule', jam: 'bouchon signalé', other: 'signalement' };
/** One precise line on a place: level, speed, delay per km, where it comes from, reports, and what comes next. */
export function placeLine(p: NonNullable<AssistantContext['place']>, lang: 'ln' | 'fr') {
  const L = LV[lang], fr = lang === 'fr', when = p.ageMin == null ? '' : p.ageMin <= 1 ? (fr ? ' (à l’instant)' : ' (sikoyo)') : (fr ? ` (il y a ${p.ageMin} min)` : ` (min ${p.ageMin} eleki)`);
  const speed = p.speedKmh != null ? (fr ? `, environ ${p.speedKmh} km/h` : `, pene na ${p.speedKmh} km/h`) : '';
  const delay = p.delayMinPerKm ? (fr ? ` et +${String(p.delayMinPerKm).replace('.', ',')} min par km` : ` mpe +${String(p.delayMinPerKm).replace('.', ',')} min na km`) : '';
  const reps = p.reports.length ? (fr ? ` Signalé tout près : ${p.reports.map(r => `${KIND[r.kind] ?? r.kind} (il y a ${r.minutesAgo} min)`).join(', ')}.` : ` Bilakiseli pene : ${p.reports.map(r => `${KIND[r.kind] ?? r.kind} (min ${r.minutesAgo})`).join(', ')}.`) : '';
  const f60 = p.forecast.find(x => x.ahead === 60);
  const next = f60 ? (fr ? ` Dans 1 h : plutôt ${L[f60.level]}.` : ` Na ngonga 1 : ekozala ${L[f60.level]}.`) : '';
  return fr
    ? `${p.name} (${p.area}) : ${L[p.level]}${speed}${delay}, ${SRC.fr[p.source]}${when}, fiabilité ${p.confidence} %.${reps}${next}`
    : `${p.name} (${p.area}) : ${L[p.level]}${speed}${delay}, ${SRC.ln[p.source]}${when}, ndenge ya kondima ${p.confidence} %.${reps}${next}`;
}

const LV: Record<'ln' | 'fr', Record<Level, string>> = {
  fr: { fluide: 'fluide', modere: 'ralenti', bouchon: 'embouteillé', bloque: 'bloqué' },
  ln: { fluide: 'polele', modere: 'malembe', bouchon: 'bouchon', bloque: 'ekangami makasi' },
};

/** The answer without a language model: short sentences from the same data. */
export function localAnswer(q: string, c: AssistantContext): string {
  const L = LV[c.lang], worst = c.hotspots.slice(0, 3), fr = c.lang === 'fr';
  const jams = worst.map(h => `${h.name.replace(/\s*\(.*\)/, '')} (${L[h.level]})`).join(', ');
  if (c.flash) return fr
    ? `Flash K-Flow de ${c.time}. Indice de congestion à Kinshasa : ${c.congestion} sur 100. Points chauds : ${jams}. ${c.reports.length ? `${c.reports.length} signalement(s) ouverts.` : 'Aucun signalement ouvert.'} Keba na nzela, ndeko !`
    : `Flash K-Flow ya ngonga ${c.time}. Bouchon na Kinshasa : ${c.congestion} na 100. Bisika ya makasi : ${jams}. ${c.reports.length ? `Bilakiseli ${c.reports.length} sikoyo.` : 'Elakiseli moko te sikoyo.'} Keba na nzela, ndeko !`;
  if (c.place) {
    const p = c.place, bad = p.level === 'bouchon' || p.level === 'bloque';
    return placeLine(p, c.lang) + (bad ? (fr ? ' Si tu peux, passe ailleurs ou attends un peu : demande-moi « aller à … » et je te trouve la voie la plus rapide.' : ' Soki okoki, leka nzela mosusu to zela moke : senga ngai « kokende … » nakoluka nzela ya mbangu.') : (fr ? ' Ça passe, bonne route !' : ' Nzela ezali polele, mobembo malamu !'));
  }
  if (c.route) {
    const r = c.route;
    return fr
      ? `Pour aller à ${r.to} depuis ${c.from} : environ ${r.minutes} min pour ${r.km} km${r.delayMin ? `, dont ${r.delayMin} min de bouchons` : ''}. ${worst[0] ? `Évite si possible ${worst[0].name.replace(/\s*\(.*\)/, '')}, ${L[worst[0].level]} en ce moment.` : ''} Je t’ouvre l’itinéraire sur la carte.`
      : `Mpo na kokende ${r.to} kobanda ${c.from} : pene na min ${r.minutes} mpo na km ${r.km}${r.delayMin ? `, na min ${r.delayMin} ya bouchon` : ''}. ${worst[0] ? `Soki okoki, keba na ${worst[0].name.replace(/\s*\(.*\)/, '')}, ${L[worst[0].level]} sikoyo.` : ''} Nafungoli nzela na carte.`;
  }
  if (c.to) return fr
    ? `Direction ${c.to} depuis ${c.from}. À ${c.time}, l’indice de congestion est de ${c.congestion} sur 100. ${worst[0] ? `Ça coince surtout à ${jams}.` : ''} Je t’ouvre l’itinéraire sur la carte avec les bouchons.`
    : `Kokende ${c.to} kobanda ${c.from}. Na ngonga ${c.time}, bouchon ezali ${c.congestion} na 100. ${worst[0] ? `Nzela ekangami mingi na ${jams}.` : ''} Nafungoli nzela na carte na ba bouchons.`;
  return fr
    ? `À ${c.time}, l’indice de congestion de Kinshasa est de ${c.congestion} sur 100 (estimation). Ça coince surtout à ${jams}. Dis-moi où tu vas, par exemple « aller à Limete », et je te donne la voie la plus rapide.`
    : `Na ngonga ${c.time}, bouchon na Kinshasa ezali ${c.congestion} na 100 (likanisi). Nzela ekangami mingi na ${jams}. Yebisa ngai esika ozali kokende, ndakisa « kokende Limete », nakopesa yo nzela ya mbangu.`;
}

/** The answer from Gemini, or null when it is not set up or fails (the caller then uses localAnswer). */
/** Which way of asking last worked, so later questions start there. */
let worked = 0;
export async function geminiAnswer(q: string, c: AssistantContext, key: string | undefined, model = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest'): Promise<string | null> {
  if (!key) return null;
  const sys = `Tu es K-Flow, l'assistant de l'application Kinshasa Flow : un chauffeur kinois qui connaît chaque rue de Kinshasa.
Réponds ${c.lang === 'ln' ? 'en lingala de Kinshasa (avec quelques mots français comme le font les Kinois)' : 'en français, avec quelques mots de lingala comme les Kinois'}.
Texte simple, sans Markdown ni astérisques. Réponse courte : 2 à 4 phrases, 70 mots au plus, ton chaleureux et direct, pour quelqu'un qui conduit.
Utilise SEULEMENT les données ci-dessous. N'invente ni accident, ni durée, ni rue. Les niveaux et l'indice sont des estimations : dis-le si on te demande.
S'il y a un itinéraire, donne le temps, le retard dû aux bouchons, et dis que l'itinéraire s'ouvre sur la carte.
S'il y a "place" (la question demande l'état du trafic à un endroit), commence par cet endroit et sois précis : son niveau (fluide, ralenti, embouteillé ou bloqué), la vitesse en km/h, le retard en minutes par km, d'où vient l'information (mesuré par les membres, Google, habituel, ou estimation) et depuis combien de minutes, la fiabilité en %, les signalements tout près, et la tendance dans 1 h. Puis un conseil court. Ne remplace pas ces chiffres par l'indice de la ville.
${c.flash ? 'Écris un flash radio de 20 secondes sur le trafic de la ville maintenant, qui finit par « Keba na nzela, ndeko ! ».' : ''}
Si la question ne concerne pas la route, les transports ou Kinshasa, réponds poliment que tu aides pour le trafic à Kinshasa.`;
  const user = `Données de l'app (JSON) :\n${JSON.stringify(c)}\n\nQuestion : ${q.slice(0, 500)}`;
  // A driver waits for the answer, so the model thinks as little as it can. Gemini 3 models take thinkingLevel
  // ("minimal" on Flash and Flash-Lite, "low" on all); an older model refuses those, so it is asked without.
  // Busy (503/429/500) or refused (400/404) answers move on to the next way; key or billing errors stop at once.
  const all: Array<{ model: string; think: string | null }> = [
    { model, think: 'minimal' }, { model, think: 'low' }, { model, think: null },
    ...(process.env.GEMINI_MODEL ? [] : [{ model: 'gemini-flash-latest', think: 'low' }, { model: 'gemini-flash-latest', think: null }]),
  ];
  const tries = [...all.slice(worked), ...all.slice(0, worked)];
  const until = Date.now() + 20_000;
  for (const [i, t] of tries.entries()) {
    const left = until - Date.now();
    if (left < 2_000) break;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(t.model)}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(Math.min(left, 10_000)),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 1024, ...(t.think ? { thinkingConfig: { thinkingLevel: t.think } } : {}) },
        }),
      });
      if (!r.ok) {
        const body = (await r.text()).slice(0, 300);
        console.warn('Gemini', t.model, t.think ?? 'default', r.status, body);
        if ([400, 404, 429, 500, 503].includes(r.status)) continue;   // refused setting, unknown model or busy: next way
        return null;                                                   // key or billing: no point asking again
      }
      const j = await r.json() as { candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>; promptFeedback?: unknown; modelVersion?: string };
      const text = j.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
      // The app shows plain text and reads it aloud: drop Markdown marks such as *bold* or # titles.
      if (text) { worked = all.indexOf(tries[i]); return text.replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1').replace(/^#+\s*/gm, '').replace(/\s*\*\s*/g, ' ').trim(); }
      console.warn('Gemini empty answer', j.modelVersion ?? t.model, j.candidates?.[0]?.finishReason ?? 'no candidate', JSON.stringify(j.promptFeedback ?? null).slice(0, 200));
    } catch (e) { console.warn('Gemini failed', t.model, (e as Error).message); }
  }
  return null;
}
