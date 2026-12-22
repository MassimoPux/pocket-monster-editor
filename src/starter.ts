/** The placeholder sprites, and the sample town built from them. */
import { cut } from './fit';
import { canvas, loadImage, pixelsOf, toDataUrl } from './images';
import { newMap, uid } from './model';
import type { Project, Stamp, Walk } from './model';
import { fillRect, placeStamp, put } from './rules';

interface StarterItem {
  kind: 'tile' | 'stamp' | 'character' | 'monster';
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  walk: Walk;
  tag: string;
  behind: number;
  patch: boolean;
  fw: number;
  fh: number;
}

/** A new project with the placeholder library and one map. */
export async function starterProject(name: string, sample: boolean): Promise<Project> {
  const base = document.baseURI;
  const [items, sheet] = await Promise.all([
    fetch(new URL('art/starter.json', base)).then((r) => r.json() as Promise<StarterItem[]>),
    fetch(new URL('art/starter.png', base))
      .then((r) => r.blob())
      .then(async (b) => {
        const url = URL.createObjectURL(b);
        const im = await loadImage(url);
        URL.revokeObjectURL(url);
        return im;
      }),
  ]);
  const now = Date.now();
  const p: Project = {
    id: uid(),
    name,
    created: now,
    updated: now,
    nextTile: 1,
    tiles: [],
    stamps: [],
    characters: [],
    monsters: [],
    maps: [],
    start: { map: '', x: 0, y: 0 },
    hero: '',
  };
  for (const it of items) {
    const px = pixelsOf(sheet, it.x, it.y, it.w, it.h);
    if (it.kind === 'tile') {
      const { layer, walk, tag } = it;
      p.tiles.push({ id: p.nextTile++, name: it.name, src: toDataUrl(px), layer, walk, tag });
    } else if (it.kind === 'stamp') {
      addStamp(p, { ...it, px });
    } else if (it.kind === 'character') {
      p.characters.push({
        id: uid(),
        name: it.name,
        src: toDataUrl(px),
        fw: it.fw,
        fh: it.fh,
        frames: it.w / it.fw,
        order: ['down', 'left', 'right', 'up'],
      });
    } else {
      p.monsters.push({ id: uid(), name: it.name, src: toDataUrl(px) });
    }
  }
  p.hero = p.characters[0].id;
  if (sample) sampleTown(p);
  else {
    p.maps.push(newMap('Map 1', 24, 20, p.tiles.find((t) => t.name === 'Grass')!.id));
    p.start = { map: p.maps[0].id, x: 12, y: 10 };
  }
  return p;
}

/** Cuts a picture into tiles and adds it as a stamp. */
export function addStamp(
  p: Project,
  o: Omit<Stamp, 'id' | 'cols' | 'rows' | 'tiles'> & { px: Parameters<typeof cut>[0]; walk: Walk },
): Stamp {
  const { cols, rows, tiles } = cut(o.px, { margin: 0, spacing: 0 });
  const ids = tiles.map((t, i) => {
    if (t.data.every((v, k) => k % 4 !== 3 || v === 0)) return 0;
    const id = p.nextTile++;
    p.tiles.push({
      id,
      name: o.name,
      src: toDataUrl(t),
      layer: o.layer,
      walk: Math.floor(i / cols) < o.behind ? 'open' : o.walk,
      tag: o.tag,
      part: true,
    });
    return id;
  });
  const { name, tag, layer, behind, patch } = o;
  const s: Stamp = { id: uid(), name, tag, cols, rows, tiles: ids, layer, behind, patch };
  p.stamps.push(s);
  return s;
}

function sampleTown(p: Project) {
  const tile = (n: string) => p.tiles.find((t) => t.name === n && !t.part)!.id;
  const stamp = (n: string) => p.stamps.find((s) => s.name === n)!;
  const m = newMap('Sample town', 30, 24, tile('Grass'));
  const at = (n: string, layer: number, cells: number[][]) => cells.forEach(([x, y]) => put(m, layer, x, y, tile(n)));
  const area = (n: string, layer: number, a: [number, number], b: [number, number]) =>
    fillRect(m, { tile: tile(n) }, layer, a, b);

  fillRect(m, { stamp: stamp('Path patch') }, 0, [2, 11], [27, 13]);
  fillRect(m, { stamp: stamp('Pond') }, 0, [20, 15], [26, 19]);
  at('Lily pad', 1, [[22, 16], [24, 18]]);
  placeStamp(m, stamp('Red house'), 2, 5, 6);
  placeStamp(m, stamp('Blue house'), 2, 17, 6);
  at('Sign', 2, [[11, 10]]);
  area('Tall grass', 1, [4, 17], [10, 20]);
  area('Fence', 2, [12, 9], [15, 9]);
  area('Ledge', 0, [12, 16], [17, 16]);
  at('Red flowers', 1, [[4, 10], [10, 10], [13, 10], [23, 10], [18, 19]]);
  at('Yellow flowers', 1, [[14, 10], [16, 10], [24, 9], [13, 19], [25, 21]]);
  at('Pebbles', 1, [[6, 12], [19, 12], [15, 18]]);
  at('Bush', 2, [[3, 10], [22, 10], [18, 15], [11, 15]]);
  at('Rock', 2, [[12, 20], [19, 20], [25, 14]]);
  const tree = stamp('Tree');
  for (let x = 0; x < 30; x += 2) {
    placeStamp(m, tree, 2, x, 0);
    placeStamp(m, tree, 2, x, 21);
  }
  for (const y of [2, 4, 6, 8, 14, 16, 18]) {
    placeStamp(m, tree, 2, 0, y);
    placeStamp(m, tree, 2, 28, y);
  }
  placeStamp(m, tree, 2, 12, 5);
  placeStamp(m, tree, 2, 25, 4);
  p.maps.push(m);
  p.start = { map: m.id, x: 14, y: 12 };
}

/** Paints a whole map at one pixel per pixel, for thumbnails. */
export function mapPicture(p: Project, mapId: string, draw: (g: CanvasRenderingContext2D, id: number, x: number, y: number) => void) {
  const m = p.maps.find((x) => x.id === mapId) ?? p.maps[0];
  const [c, g] = canvas(m.w * 16, m.h * 16);
  for (const l of m.layers) l.forEach((id, i) => id && draw(g, id, (i % m.w) * 16, Math.floor(i / m.w) * 16));
  return c;
}
