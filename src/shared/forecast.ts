/**
 * Traffic forecast for the next 10 minutes or hour.
 * There is no history from real drivers yet, so this is an estimate: Kinshasa's usual rush hours by day of the week,
 * the street's state now, and the reports people send. Once trips build up, the usual curve per street and per
 * 15-minute slot replaces the city curve below (see TESTING.md).
 */
import { THRESHOLDS, type Level } from './traffic.ts';

/** Kinshasa is on UTC+1 all year. */
export function kinClock(d: Date) {
  const k = new Date(d.getTime() + 3_600_000);
  return { min: k.getUTCHours() * 60 + k.getUTCMinutes(), dow: k.getUTCDay() };
}

const g = (m: number, mu: number, sd: number) => Math.exp(-0.5 * ((m - mu) / sd) ** 2);

/** How busy the city usually is, 0 (empty) to 1 (worst rush), by minute of the day and day of the week (0 Sunday). */
export function cityLoad(min: number, dow: number): number {
  const m = ((min % 1440) + 1440) % 1440;
  const day = m >= 360 && m <= 1290 ? 0.15 : 0.04;
  if (dow === 0) return Math.min(1, day * 0.6 + 0.35 * g(m, 630, 80) + 0.35 * g(m, 990, 110));
  if (dow === 6) return Math.min(1, day + 0.6 * g(m, 660, 140) + 0.55 * g(m, 1020, 120));
  return Math.min(1, day + 0.85 * g(m, 465, 65) + 0.45 * g(m, 750, 85) + 1.0 * g(m, 1065, 95));
}

/** Usual share of free-flow speed at that time. */
export const usualRatio = (min: number, dow: number) => 1 - 0.7 * cityLoad(min, dow);

const MID: Record<Level, number> = { fluide: 0.82, modere: 0.55, bouchon: 0.27, bloque: 0.08 };
export const ratioOfLevel = (l: Level) => MID[l];
export function levelOfRatio(r: number): Level {
  return r >= THRESHOLDS.fluide ? 'fluide' : r >= THRESHOLDS.modere ? 'modere' : r >= THRESHOLDS.bouchon ? 'bouchon' : 'bloque';
}

export interface ForecastIncident { kind: string; expiresAt: number }
const SLOWS: Record<string, number> = { accident: 0.6, flood: 0.5, works: 0.8, police: 0.85, pothole: 0.92, other: 0.95 };

/**
 * Forecast share of free-flow speed `aheadMin` minutes from `at`, starting from the street's share now.
 * Half of the street's difference from the city's usual is taken as the street's own nature and kept; the other half
 * is taken as today's and fades over about 40 minutes. Reports still open at that time slow the street.
 */
export function forecastRatio(nowRatio: number, at: Date, aheadMin: number, incidents: ForecastIncident[] = []): number {
  const c = kinClock(at), u0 = usualRatio(c.min, c.dow), u1 = usualRatio(c.min + aheadMin, (c.dow + (c.min + aheadMin >= 1440 ? 1 : 0)) % 7);
  const nowClean = incidents.reduce((r, i) => r / (SLOWS[i.kind] ?? 1), nowRatio);  // today's gap without the reports' share
  let r = u1 + (Math.min(1, nowClean) - u0) * (0.5 + 0.5 * Math.exp(-aheadMin / 40));
  const t1 = at.getTime() + aheadMin * 60_000;
  for (const i of incidents) if (i.expiresAt > t1) r *= SLOWS[i.kind] ?? 1;
  return Math.max(0.03, Math.min(1, r));
}

export function forecastLevel(now: Level, at: Date, aheadMin: number, incidents: ForecastIncident[] = []): Level {
  return aheadMin <= 0 ? now : levelOfRatio(forecastRatio(ratioOfLevel(now), at, aheadMin, incidents));
}
