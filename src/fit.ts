/** Checks imported art against the tile grid. Nothing here ever stretches an image. */
import { TILE } from './model';

/** The part of ImageData these functions need, so they also run in tests. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type Kind = 'tiles' | 'picture' | 'character' | 'monster';

export interface Size {
  w: number;
  h: number;
}

export const MONSTER = 64;
export const blank = (w: number, h: number): Pixels => ({
  width: w,
  height: h,
  data: new Uint8ClampedArray(w * h * 4),
});

/** Copies a rectangle of `src` to (dx, dy) on `dst`, ignoring whatever falls outside either image. */
export function copy(src: Pixels, sx: number, sy: number, w: number, h: number, dst: Pixels, dx: number, dy: number) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ax = sx + x;
      const ay = sy + y;
      const bx = dx + x;
      const by = dy + y;
      if (ax < 0 || ay < 0 || bx < 0 || by < 0) continue;
      if (ax >= src.width || ay >= src.height || bx >= dst.width || by >= dst.height) continue;
      const a = (ay * src.width + ax) * 4;
      dst.data.set(src.data.subarray(a, a + 4), (by * dst.width + bx) * 4);
    }
  }
}

const same = (p: Pixels, a: number, b: number) =>
  (p.data[a + 3] === 0 && p.data[b + 3] === 0) ||
  (p.data[a] === p.data[b] &&
    p.data[a + 1] === p.data[b + 1] &&
    p.data[a + 2] === p.data[b + 2] &&
    p.data[a + 3] === p.data[b + 3]);

/** How many times pixel art has been enlarged: 1 when every pixel matters. */
export function enlargement(p: Pixels): number {
  const flat = (n: number) => {
    for (let y = 0; y < p.height; y++) {
      for (let x = 0; x < p.width; x++) {
        const corner = ((y - (y % n)) * p.width + (x - (x % n))) * 4;
        if (!same(p, (y * p.width + x) * 4, corner)) return false;
      }
    }
    return true;
  };
  for (const n of [8, 7, 6, 5, 4, 3, 2]) {
    // A plain block of colour looks "enlarged" at any size, so require more than one block each way.
    if (p.width % n || p.height % n || p.width / n < 8 || p.height / n < 8) continue;
    if (flat(n)) return n;
  }
  return 1;
}

/** Shrinks by a whole number, keeping the middle pixel of each block so edges stay hard. */
export function shrink(p: Pixels, n: number): Pixels {
  if (n === 1) return p;
  const out = blank(Math.floor(p.width / n), Math.floor(p.height / n));
  const mid = n >> 1;
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const a = ((y * n + mid) * p.width + x * n + mid) * 4;
      out.data.set(p.data.subarray(a, a + 4), (y * out.width + x) * 4);
    }
  }
  return out;
}

/** Makes every pixel that matches the top-left corner transparent. */
export function dropBackground(p: Pixels): Pixels {
  const out: Pixels = { ...p, data: p.data.slice() };
  for (let i = 0; i < p.data.length; i += 4) if (same(p, i, 0)) out.data[i + 3] = 0;
  return out;
}

export interface SheetOptions {
  margin: number;
  spacing: number;
}

export interface FrameOptions {
  fw: number;
  fh: number;
}

const steps = (n: number, unit: number, gap = 0) => {
  const down = Math.max(1, Math.floor((n + gap) / (unit + gap)));
  const size = (k: number) => k * unit + (k - 1) * gap;
  return size(down) === n ? [n] : [size(down), size(down + 1)];
};

/** The sizes this image may become: itself when it fits, otherwise a cropped and a padded size. */
export function allowedSizes(p: Size, kind: Kind, sheet: SheetOptions, frame: FrameOptions): Size[] {
  if (kind === 'monster') return [{ w: MONSTER, h: MONSTER }];
  if (kind === 'character') return steps(p.w, frame.fw).map((w) => ({ w, h: frame.fh * 4 }));
  const gap = kind === 'tiles' ? sheet.spacing : 0;
  const edge = kind === 'tiles' ? sheet.margin * 2 : 0;
  const ws = steps(p.w - edge, TILE, gap);
  const hs = steps(p.h - edge, TILE, gap);
  return [
    { w: ws[0] + edge, h: hs[0] + edge },
    { w: ws[ws.length - 1] + edge, h: hs[hs.length - 1] + edge },
  ].filter((s, i, all) => i === 0 || s.w !== all[0].w || s.h !== all[0].h);
}

/** Crops or pads to an exact size. Sheets keep their top-left corner; pictures keep their base on the ground. */
export function reframe(p: Pixels, size: Size, kind: Kind): Pixels {
  if (p.width === size.w && p.height === size.h) return p;
  const out = blank(size.w, size.h);
  const grounded = kind === 'picture' || kind === 'monster';
  const dx = grounded ? Math.floor((size.w - p.width) / 2) : 0;
  const dy = grounded ? size.h - p.height : 0;
  copy(p, 0, 0, p.width, p.height, out, dx, dy);
  return out;
}

export const isEmpty = (p: Pixels) => {
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]) return false;
  return true;
};

/** Cuts a sheet into 16 x 16 tiles, row by row. */
export function cut(p: Pixels, { margin, spacing }: SheetOptions): { cols: number; rows: number; tiles: Pixels[] } {
  const cols = Math.floor((p.width - margin * 2 + spacing) / (TILE + spacing));
  const rows = Math.floor((p.height - margin * 2 + spacing) / (TILE + spacing));
  const tiles: Pixels[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = blank(TILE, TILE);
      copy(p, margin + c * (TILE + spacing), margin + r * (TILE + spacing), TILE, TILE, t, 0, 0);
      tiles.push(t);
    }
  }
  return { cols, rows, tiles };
}
