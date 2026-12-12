/**
 * Building heights for Kinshasa from Google Open Buildings 2.5D Temporal (2023, CC BY 4.0).
 * The grid is made once by infra/buildings/make_heights.py and shipped in data/.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export interface HeightGrid { west: number; north: number; step: number; cols: number; rows: number; unitM: number; cells: Uint8Array }

export function loadHeights(base: string): HeightGrid | null {
  if (!existsSync(base + '.json') || !existsSync(base + '.bin.gz')) return null;
  const meta = JSON.parse(readFileSync(base + '.json', 'utf8'));
  const cells = new Uint8Array(gunzipSync(readFileSync(base + '.bin.gz')));
  if (cells.length !== meta.cols * meta.rows) return null;
  return { ...meta, cells };
}

/** Tallest building height (m) within about one cell of the point; 0 when none is known. */
export function heightAt(g: HeightGrid, lng: number, lat: number): number {
  const c = Math.floor((lng - g.west) / g.step), r = Math.floor((g.north - lat) / g.step);
  let best = 0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr, cc = c + dc;
    if (rr < 0 || cc < 0 || rr >= g.rows || cc >= g.cols) continue;
    best = Math.max(best, g.cells[rr * g.cols + cc]);
  }
  return best * g.unitM;
}
