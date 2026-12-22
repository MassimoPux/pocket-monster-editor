/** Map rules shared by the painter and the game: what can be walked on, and which cells a tool changes. */
import { OBJECTS, OVERHEAD, WALKS } from './model';
import type { Dir, GameMap, Stamp, Tile, Walk } from './model';

export type TileLookup = Map<number, Tile>;
export type Cell = [x: number, y: number];

export const STEP: Record<Dir, Cell> = { down: [0, 1], left: [-1, 0], right: [1, 0], up: [0, -1] };

export const inMap = (m: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h;

/** The topmost tile at foot level decides. An override painted on the map wins over it. */
export function walkAt(m: GameMap, tiles: TileLookup, x: number, y: number): Walk {
  if (!inMap(m, x, y)) return 'blocked';
  const i = y * m.w + x;
  if (m.walk[i]) return WALKS[m.walk[i]] as Walk;
  for (let l = OBJECTS; l >= 0; l--) {
    const t = tiles.get(m.layers[l][i]);
    if (t) return t.walk;
  }
  return 'blocked';
}

const standable = (w: Walk) => w === 'open' || w === 'grass';

/** How far a step goes: 0 is blocked, 1 is a step, 2 is a hop over a ledge. */
export function stepLength(m: GameMap, tiles: TileLookup, x: number, y: number, dir: Dir): 0 | 1 | 2 {
  const [dx, dy] = STEP[dir];
  const next = walkAt(m, tiles, x + dx, y + dy);
  if (standable(next)) return 1;
  if (next === 'ledge' && dir === 'down' && standable(walkAt(m, tiles, x, y + 2))) return 2;
  return 0;
}

/** Sets one cell and reports whether anything changed. */
export function put(m: GameMap, layer: number, x: number, y: number, id: number): boolean {
  if (!inMap(m, x, y)) return false;
  const i = y * m.w + x;
  if (m.layers[layer][i] === id) return false;
  m.layers[layer][i] = id;
  return true;
}

/** What the painter is holding: one tile, or a stamp. */
export type Held = { tile: number } | { stamp: Stamp };

/** Draws a stamp with its top-left corner at (x, y). Empty cells leave the map alone. */
export function placeStamp(m: GameMap, s: Stamp, layer: number, x: number, y: number) {
  for (let r = 0; r < s.rows; r++) {
    for (let c = 0; c < s.cols; c++) {
      const id = s.tiles[r * s.cols + c];
      if (id) put(m, stampLayer(s, layer, r), x + c, y + r, id);
    }
  }
}

const stampLayer = (s: Stamp, layer: number, row: number) => (row < s.behind ? OVERHEAD : layer);

/** Which row (or column) of a 3-wide patch to use, so its edges stay at the edges. */
const slice = (i: number, size: number) => (i === 0 ? 0 : i === size - 1 ? 2 : 1);

export function fillRect(m: GameMap, held: Held, layer: number, a: Cell, b: Cell) {
  const x0 = Math.min(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const w = Math.abs(a[0] - b[0]) + 1;
  const h = Math.abs(a[1] - b[1]) + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ('tile' in held) {
        put(m, layer, x0 + x, y0 + y, held.tile);
        continue;
      }
      const s = held.stamp;
      const r = s.patch ? slice(y, h) : y % s.rows;
      const c = s.patch ? slice(x, w) : x % s.cols;
      const id = s.tiles[r * s.cols + c];
      if (id) put(m, stampLayer(s, layer, r), x0 + x, y0 + y, id);
    }
  }
}

/** Replaces the connected area of matching tiles around (x, y). */
export function floodFill(m: GameMap, held: Held, layer: number, x: number, y: number) {
  if (!inMap(m, x, y)) return;
  const cells = m.layers[layer];
  const from = cells[y * m.w + x];
  const seen = new Uint8Array(m.w * m.h);
  const area: Cell[] = [];
  const queue: Cell[] = [[x, y]];
  seen[y * m.w + x] = 1;
  while (queue.length) {
    const [cx, cy] = queue.pop()!;
    area.push([cx, cy]);
    for (const [dx, dy] of Object.values(STEP)) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inMap(m, nx, ny) || seen[ny * m.w + nx] || cells[ny * m.w + nx] !== from) continue;
      seen[ny * m.w + nx] = 1;
      queue.push([nx, ny]);
    }
  }
  for (const [cx, cy] of area) {
    if ('tile' in held) {
      put(m, layer, cx, cy, held.tile);
      continue;
    }
    // A patch fills with its middle tile; other stamps repeat like wallpaper.
    const s = held.stamp;
    const mod = (n: number, size: number) => ((n % size) + size) % size;
    const id = s.patch ? s.tiles[4] : s.tiles[mod(cy - y, s.rows) * s.cols + mod(cx - x, s.cols)];
    if (id) put(m, layer, cx, cy, id);
  }
}

/** The highest layer with something on it, or -1. */
export function topLayer(m: GameMap, x: number, y: number): number {
  if (!inMap(m, x, y)) return -1;
  for (let l = m.layers.length - 1; l >= 0; l--) if (m.layers[l][y * m.w + x]) return l;
  return -1;
}

/** Every cell on the line between two points, so fast strokes have no gaps. */
export function line([x0, y0]: Cell, [x1, y1]: Cell): Cell[] {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  if (!n) return [[x0, y0]];
  return Array.from({ length: n + 1 }, (_, i) => [
    Math.round(x0 + ((x1 - x0) * i) / n),
    Math.round(y0 + ((y1 - y0) * i) / n),
  ]);
}
