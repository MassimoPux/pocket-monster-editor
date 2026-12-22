/** The shape of a game project, and how it is written to and read from JSON. */

export const TILE = 16;
export const MAX_MAP = 128;
export const MAX_TILE_ID = 65535;

export const LAYERS = ['Ground', 'Details', 'Objects', 'Overhead'] as const;
export const OBJECTS = 2;
export const OVERHEAD = 3;

export type Dir = 'down' | 'left' | 'right' | 'up';

/** What happens when someone walks onto a tile. Map overrides store the index; 0 means "use the tile's own". */
export const WALKS = ['auto', 'open', 'blocked', 'water', 'grass', 'ledge'] as const;
export type Walk = Exclude<(typeof WALKS)[number], 'auto'>;

export const WALK_LABEL: Record<(typeof WALKS)[number], string> = {
  auto: 'As drawn',
  open: 'Walkable',
  blocked: 'Blocked',
  water: 'Water',
  grass: 'Tall grass',
  ledge: 'Ledge (jump down)',
};

export interface Tile {
  /** Permanent. Never reused, so renaming or replacing art cannot break a map. */
  id: number;
  name: string;
  src: string;
  layer: number;
  walk: Walk;
  tag: string;
  /** True when the tile only exists as a piece of a stamp. */
  part?: boolean;
}

/** A picture larger than one tile, stored as a grid of tiles. */
export interface Stamp {
  id: string;
  name: string;
  tag: string;
  cols: number;
  rows: number;
  /** Tile ids, row by row. 0 is empty. */
  tiles: number[];
  layer: number;
  /** How many rows at the top are drawn over the player. */
  behind: number;
  /** A 3 x 3 patch whose edges stay put while its middle stretches. */
  patch: boolean;
}

export interface Character {
  id: string;
  name: string;
  src: string;
  fw: number;
  fh: number;
  frames: number;
  order: Dir[];
}

export interface MonsterArt {
  id: string;
  name: string;
  src: string;
}

export interface GameMap {
  id: string;
  name: string;
  w: number;
  h: number;
  layers: Uint16Array[];
  walk: Uint8Array;
}

export interface Project {
  id: string;
  name: string;
  created: number;
  updated: number;
  nextTile: number;
  tiles: Tile[];
  stamps: Stamp[];
  characters: Character[];
  monsters: MonsterArt[];
  maps: GameMap[];
  start: { map: string; x: number; y: number };
  hero: string;
}

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function newMap(name: string, w: number, h: number, ground = 0): GameMap {
  const layers = LAYERS.map(() => new Uint16Array(w * h));
  layers[0].fill(ground);
  return { id: uid(), name, w, h, layers, walk: new Uint8Array(w * h) };
}

/** A deep copy. (structuredClone would do, but needs iOS 15.4.) */
export const cloneProject = (p: Project): Project => fromParts(toParts(p));

export function cloneMap(m: GameMap): GameMap {
  return { ...m, layers: m.layers.map((l) => l.slice()), walk: m.walk.slice() };
}

/** Changes a map's size, keeping the top-left corner where it is. New ground is filled with `ground`. */
export function resizeMap(m: GameMap, w: number, h: number, ground = 0): GameMap {
  const out = newMap(m.name, w, h, ground);
  out.id = m.id;
  for (let y = 0; y < Math.min(h, m.h); y++) {
    for (let x = 0; x < Math.min(w, m.w); x++) {
      out.layers.forEach((l, i) => (l[y * w + x] = m.layers[i][y * m.w + x]));
      out.walk[y * w + x] = m.walk[y * m.w + x];
    }
  }
  return out;
}

/* ---------- JSON ---------- */

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const packLayer = (l: Uint16Array) => {
  const b = new Uint8Array(l.length * 2);
  l.forEach((v, i) => {
    b[i * 2] = v & 255;
    b[i * 2 + 1] = v >> 8;
  });
  return toBase64(b);
};

const unpackLayer = (s: string) => {
  const b = fromBase64(s);
  return Uint16Array.from({ length: b.length >> 1 }, (_, i) => b[i * 2] | (b[i * 2 + 1] << 8));
};

type Json = Record<string, unknown>;

/**
 * Splits a project into small JSON pieces. Only the pieces that changed are uploaded when syncing,
 * and each stays below the 256 KB limit of one stored document.
 */
export function toParts(p: Project): string[] {
  const { tiles, maps, characters, monsters, ...meta } = p;
  const parts: Json[] = [{ k: 'meta', v: 1, d: { ...meta, order: maps.map((m) => m.id) } }];
  for (const m of maps) {
    parts.push({ k: 'map', d: { ...m, layers: m.layers.map(packLayer), walk: toBase64(m.walk) } });
  }
  const chunks = new Map<number, Tile[]>();
  for (const t of tiles) {
    const c = Math.floor(t.id / 100);
    chunks.set(c, [...(chunks.get(c) ?? []), t]);
  }
  for (const d of chunks.values()) parts.push({ k: 'tiles', d });
  for (const d of characters) parts.push({ k: 'character', d });
  for (const d of monsters) parts.push({ k: 'monster', d });
  return parts.map((x) => JSON.stringify(x));
}

const fail = (why: string): never => {
  throw new Error(`This file is not a usable project: ${why}.`);
};
const isPng = (s: unknown) => typeof s === 'string' && s.startsWith('data:image/png;base64,');

/** Rebuilds a project from its pieces, refusing anything incomplete. */
export function fromParts(parts: string[]): Project {
  const found = parts.map((s) => JSON.parse(s) as { k: string; d: any });
  const meta = found.find((x) => x.k === 'meta')?.d ?? fail('its details are missing');
  const all = (k: string) => found.filter((x) => x.k === k).map((x) => x.d);

  const maps: GameMap[] = all('map').map((d) => {
    const m: GameMap = { ...d, layers: d.layers.map(unpackLayer), walk: fromBase64(d.walk) };
    const size = m.w * m.h;
    const fits = size > 0 && m.w <= MAX_MAP && m.h <= MAX_MAP && m.layers.length === LAYERS.length;
    if (!fits || m.walk.length !== size || m.layers.some((l) => l.length !== size)) {
      fail(`the map "${d.name}" is damaged`);
    }
    return m;
  });
  if (!maps.length) fail('it has no maps');
  const order: string[] = meta.order ?? [];
  maps.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  const tiles = (all('tiles').flat() as Tile[]).sort((a, b) => a.id - b.id);
  const characters = all('character') as Character[];
  const monsters = all('monster') as MonsterArt[];
  if (![...tiles, ...characters, ...monsters].every((x) => isPng(x.src))) fail('a sprite is damaged');

  const { order: _, ...rest } = meta;
  const p: Project = { ...rest, tiles, characters, monsters, maps };
  if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.stamps)) {
    fail('its details are damaged');
  }
  p.nextTile = Math.max(p.nextTile || 1, ...tiles.map((t) => t.id + 1));
  if (!maps.some((m) => m.id === p.start?.map)) p.start = { map: maps[0].id, x: 0, y: 0 };
  return p;
}

const FORMAT = 'monster-editor-project';

export const toBackup = (p: Project) => JSON.stringify({ format: FORMAT, parts: toParts(p) });

export function fromBackup(text: string): Project {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    fail('it is not a backup file');
  }
  if (data?.format !== FORMAT || !Array.isArray(data.parts)) fail('it is not a backup file');
  return fromParts(data.parts);
}
