/**
 * Rain over the map when it is raining in Kinshasa now, from Open-Meteo's free forecast
 * (no account; free for non-commercial use, a paid plan is needed for a commercial app).
 * Only Kinshasa's own coordinates are sent, nothing about the person.
 */
const URL_NOW = 'https://api.open-meteo.com/v1/forecast?latitude=-4.33&longitude=15.31&current=precipitation,weather_code&timezone=Africa%2FKinshasa';
const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);

export interface RainState { raining: boolean; heavy: boolean }

export async function rainNow(api = '/api'): Promise<RainState> {
  // Google's weather through our server first (its free use allows a commercial app); Open-Meteo when it is not set up.
  try {
    const g = await fetch(`${api}/weather`).then(r => r.ok ? r.json() : null) as { weather?: { raining: boolean; heavy: boolean } | null } | null;
    if (g?.weather) return { raining: !!g.weather.raining, heavy: !!g.weather.heavy };
  } catch { /* fall back */ }
  const res = await fetch(URL_NOW);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { current } = await res.json() as { current?: { precipitation?: number; weather_code?: number } };
  const mm = current?.precipitation ?? 0, code = current?.weather_code ?? 0;
  return { raining: mm > 0.05 || RAIN_CODES.has(code), heavy: mm > 2 || code >= 65 };
}

/** Falling streaks drawn on a canvas over the map; cheap enough for phones. */
export function rainOverlay(host: HTMLElement) {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
  c.hidden = true; host.append(c);
  const g = c.getContext('2d')!;
  let drops: { x: number; y: number; l: number; v: number }[] = [], on = false, heavy = false, raf = 0;
  function size() { c.width = host.clientWidth; c.height = host.clientHeight; }
  function frame() {
    if (!on) return;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = heavy ? 'rgba(40,55,70,0.18)' : 'rgba(60,75,90,0.08)'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(210,225,240,0.55)'; g.lineWidth = 1.2; g.beginPath();
    for (const d of drops) {
      g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * 0.25, d.y + d.l);
      d.y += d.v; d.x -= d.v * 0.25;
      if (d.y > c.height) { d.y = -d.l; d.x = Math.random() * (c.width + 60); }
    }
    g.stroke();
    raf = requestAnimationFrame(frame);
  }
  return {
    set(state: RainState | null) {
      on = !!state?.raining; heavy = !!state?.heavy; c.hidden = !on; cancelAnimationFrame(raf);
      if (!on) return;
      size();
      const n = heavy ? 260 : 120;
      drops = Array.from({ length: n }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, l: 10 + Math.random() * 14, v: 9 + Math.random() * 7 }));
      frame();
    },
    get on() { return on; },
  };
}
