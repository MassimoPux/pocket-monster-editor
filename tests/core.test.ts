import { describe, expect, it } from 'vitest';
import { allowedSizes, blank, cut, enlargement, reframe, shrink } from '../src/fit';
import type { Pixels } from '../src/fit';
import { fromBackup, newMap, resizeMap, toBackup, toParts, uid, WALKS } from '../src/model';
import type { Project, Stamp, Tile } from '../src/model';
import { fillRect, floodFill, line, placeStamp, stepLength, topLayer, walkAt } from '../src/rules';

const PNG = 'data:image/png;base64,AA==';
const tile = (id: number, walk: Tile['walk']): Tile => ({ id, name: walk, src: PNG, layer: 0, walk, tag: '' });
const list = [tile(1, 'open'), tile(2, 'blocked'), tile(3, 'ledge'), tile(4, 'grass'), tile(5, 'water')];
const tiles = new Map(list.map((t) => [t.id, t]));
const stamp = (o: Partial<Stamp>): Stamp => ({ id: 's', name: '', tag: '', cols: 1, rows: 1, tiles: [1], layer: 2, behind: 0, patch: false, ...o });

describe('walking', () => {
  it('is decided by the topmost tile at foot level, and the overhead layer never blocks', () => {
    const m = newMap('m', 4, 4, 1);
    m.layers[2][1] = 2;
    m.layers[3][2] = 2;
    expect(walkAt(m, tiles, 1, 0)).toBe('blocked');
    expect(walkAt(m, tiles, 2, 0)).toBe('open');
    expect(walkAt(m, tiles, -1, 0)).toBe('blocked');
  });
  it('lets a painted override win', () => {
    const m = newMap('m', 2, 1, 2);
    m.walk[1] = WALKS.indexOf('open');
    expect(stepLength(m, tiles, 0, 0, 'right')).toBe(1);
  });
  it('stops at walls, water and empty squares', () => {
    const m = newMap('m', 3, 3, 1);
    m.layers[0][1] = 5;
    m.layers[0][3] = 0;
    expect(stepLength(m, tiles, 1, 1, 'up')).toBe(0);
    expect(stepLength(m, tiles, 1, 1, 'left')).toBe(0);
    expect(stepLength(m, tiles, 1, 1, 'right')).toBe(1);
  });
  it('hops down a ledge, never up or onto a blocked square', () => {
    const m = newMap('m', 1, 3, 1);
    m.layers[0][1] = 3;
    expect(stepLength(m, tiles, 0, 0, 'down')).toBe(2);
    expect(stepLength(m, tiles, 0, 2, 'up')).toBe(0);
    m.layers[0][2] = 2;
    expect(stepLength(m, tiles, 0, 0, 'down')).toBe(0);
  });
});

describe('painting', () => {
  it('keeps the edges of a patch at the edges of a box', () => {
    const m = newMap('m', 5, 4);
    fillRect(m, { stamp: stamp({ cols: 3, rows: 3, tiles: [1, 2, 3, 4, 5, 6, 7, 8, 9], patch: true }) }, 0, [4, 3], [0, 0]);
    expect([...m.layers[0]]).toEqual([1, 2, 2, 2, 3, 4, 5, 5, 5, 6, 4, 5, 5, 5, 6, 7, 8, 8, 8, 9]);
  });
  it('puts the top of a tree overhead and skips its empty corners', () => {
    const m = newMap('m', 2, 2, 1);
    placeStamp(m, stamp({ cols: 1, rows: 2, tiles: [7, 8], behind: 1 }), 2, 0, 0);
    placeStamp(m, stamp({ tiles: [0] }), 0, 1, 1);
    expect(m.layers[3][0]).toBe(7);
    expect(m.layers[2][2]).toBe(8);
    expect(m.layers[0][3]).toBe(1);
    expect(topLayer(m, 0, 0)).toBe(3);
  });
  it('fills only the connected area, and finishes when filling with the same tile', () => {
    const m = newMap('m', 3, 1, 1);
    m.layers[0][1] = 2;
    floodFill(m, { tile: 4 }, 0, 0, 0);
    floodFill(m, { tile: 4 }, 0, 0, 0);
    expect([...m.layers[0]]).toEqual([4, 2, 1]);
  });
  it('has no gaps in fast strokes', () => {
    expect(line([0, 0], [4, 2])).toHaveLength(5);
  });
  it('keeps the map in place when resized', () => {
    const m = newMap('m', 3, 2, 1);
    m.layers[0][4] = 2;
    const r = resizeMap(m, 4, 5, 1);
    expect(r.layers[0][5]).toBe(2);
    expect(r.layers[0][19]).toBe(1);
  });
});

const noisy = (w: number, h: number): Pixels => {
  const p = blank(w, h);
  for (let i = 0; i < w * h; i++) p.data.set([(i * 37) % 251, (i * 91) % 241, i % 13, 255], i * 4);
  return p;
};
const enlarge = (p: Pixels, n: number): Pixels => {
  const out = blank(p.width * n, p.height * n);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const a = (Math.floor(y / n) * p.width + Math.floor(x / n)) * 4;
      out.data.set(p.data.subarray(a, a + 4), (y * out.width + x) * 4);
    }
  return out;
};

describe('fitting art to the grid', () => {
  const none = { margin: 0, spacing: 0 };
  const f = { fw: 16, fh: 32 };
  it('accepts exact sizes and offers a crop and a pad otherwise', () => {
    expect(allowedSizes({ w: 48, h: 32 }, 'tiles', none, f)).toEqual([{ w: 48, h: 32 }]);
    expect(allowedSizes({ w: 50, h: 32 }, 'tiles', none, f)).toEqual([{ w: 48, h: 32 }, { w: 64, h: 32 }]);
    expect(allowedSizes({ w: 10, h: 10 }, 'picture', none, f)[0]).toEqual({ w: 16, h: 16 });
    expect(allowedSizes({ w: 50, h: 100 }, 'character', none, f)).toEqual([{ w: 48, h: 128 }, { w: 64, h: 128 }]);
    expect(allowedSizes({ w: 80, h: 60 }, 'monster', none, f)).toEqual([{ w: 64, h: 64 }]);
  });
  it('understands borders and gaps', () => {
    expect(allowedSizes({ w: 1 + 16 + 2 + 16 + 1, h: 18 }, 'tiles', { margin: 1, spacing: 2 }, f)).toHaveLength(1);
    expect(cut(noisy(36, 18), { margin: 1, spacing: 2 }).cols).toBe(2);
  });
  it('spots enlarged pixel art and restores it exactly', () => {
    const p = noisy(16, 32);
    expect(enlargement(p)).toBe(1);
    expect(enlargement(enlarge(p, 3))).toBe(3);
    expect(shrink(enlarge(p, 3), 3).data).toEqual(p.data);
  });
  it('keeps the base of a picture on the ground when padding', () => {
    const p = noisy(16, 10);
    const r = reframe(p, { w: 16, h: 16 }, 'picture');
    expect(r.data.slice(6 * 16 * 4)).toEqual(p.data);
    expect(r.data[3]).toBe(0);
  });
});

describe('saving', () => {
  const m = newMap('Home', 128, 128, 60000);
  m.walk[9] = 3;
  const p: Project = { id: uid(), name: 'Tést', created: 1, updated: 2, nextTile: 6, tiles: list, stamps: [], characters: [], monsters: [], maps: [m, newMap('B', 4, 4)], start: { map: m.id, x: 1, y: 2 }, hero: '' };
  it('brings back exactly what was saved', () => {
    expect(fromBackup(toBackup(p))).toEqual(p);
  });
  it('keeps the largest map within the size of one stored piece', () => {
    expect(Math.max(...toParts(p).map((s) => s.length))).toBeLessThan(240_000);
  });
  it('refuses other files and damaged maps', () => {
    expect(() => fromBackup('hello')).toThrow('not a backup');
    expect(() => fromBackup('{}')).toThrow('not a backup');
    const bad = JSON.parse(toBackup(p));
    bad.parts = bad.parts.map((s: string) => s.replace('"w":128', '"w":127'));
    expect(() => fromBackup(JSON.stringify(bad))).toThrow('damaged');
  });
});
