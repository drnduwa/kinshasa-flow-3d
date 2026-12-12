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

/**
 * Building height (m) at the point: the grid cell under it, or, when that cell is empty (the centre
 * of an L-shaped house, a courtyard), the median of the cells around it; 0 when none is known.
 */
export function heightAt(g: HeightGrid, lng: number, lat: number): number {
  const c = Math.floor((lng - g.west) / g.step), r = Math.floor((g.north - lat) / g.step);
  if (r >= 0 && c >= 0 && r < g.rows && c < g.cols && g.cells[r * g.cols + c] > 0) return g.cells[r * g.cols + c] * g.unitM;
  const around: number[] = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr, cc = c + dc;
    if (rr < 0 || cc < 0 || rr >= g.rows || cc >= g.cols) continue;
    if (g.cells[rr * g.cols + cc] > 0) around.push(g.cells[rr * g.cols + cc]);
  }
  if (!around.length) return 0;
  around.sort((a, b) => a - b);
  return around[Math.floor(around.length / 2)] * g.unitM;
}
