/** Canvas helpers, and the atlas: one image that holds every tile of a project. */
import type { Pixels } from './fit';
import { TILE } from './model';
import type { Project, Tile } from './model';

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  // Waits for `load` instead of calling decode(), which Safari can reject for perfectly good images.
  return new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error('The image could not be read.'));
    im.src = src;
  });
}

export function toDataUrl(p: Pixels): string {
  const [c, g] = canvas(p.width, p.height);
  g.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return c.toDataURL('image/png');
}

export function pixelsOf(im: CanvasImageSource, x: number, y: number, w: number, h: number): Pixels {
  const [, g] = canvas(w, h);
  g.drawImage(im, x, y, w, h, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

const COLS = 32;

export class Atlas {
  image: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private slots = new Map<number, number>();

  constructor() {
    [this.image, this.g] = canvas(COLS * TILE, TILE);
  }

  static async of(p: Project): Promise<Atlas> {
    const a = new Atlas();
    await a.add(p.tiles);
    return a;
  }

  async add(tiles: Tile[]) {
    const fresh = tiles.filter((t) => !this.slots.has(t.id));
    const images = await Promise.all(fresh.map((t) => loadImage(t.src)));
    const rows = Math.max(1, Math.ceil((this.slots.size + fresh.length) / COLS));
    if (rows * TILE > this.image.height) {
      const [c, g] = canvas(COLS * TILE, rows * TILE);
      g.drawImage(this.image, 0, 0);
      this.image = c;
      this.g = g;
    }
    fresh.forEach((t, i) => {
      const slot = this.slots.size;
      this.slots.set(t.id, slot);
      this.g.drawImage(images[i], (slot % COLS) * TILE, Math.floor(slot / COLS) * TILE);
    });
  }

  /** The tile's position in the atlas, or -1 for an empty or deleted tile. */
  slot(id: number): number {
    return this.slots.get(id) ?? -1;
  }

  draw(g: CanvasRenderingContext2D, id: number, x: number, y: number) {
    const s = this.slot(id);
    if (s < 0) return;
    g.drawImage(this.image, (s % COLS) * TILE, Math.floor(s / COLS) * TILE, TILE, TILE, x, y, TILE, TILE);
  }
}
