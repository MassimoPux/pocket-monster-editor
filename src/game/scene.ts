/** The game itself: draws a map with Phaser and walks the hero around it. */
import Phaser from 'phaser';
import type { Atlas } from '../images';
import { LAYERS, OVERHEAD, TILE } from '../model';
import type { Character, Dir, Project } from '../model';
import { STEP, stepLength, walkAt } from '../rules';
import type { TileLookup } from '../rules';

export interface Controls {
  /** The direction being held, if any. */
  dir?: Dir;
  run: boolean;
}

const WALK_MS = 210;
const RUN_MS = 115;
const HERO_DEPTH = OVERHEAD - 0.5;

/** Frames to play for one step. Three-frame sheets stand in the middle; others stand in the first frame. */
const cycle = (n: number) => (n === 3 ? [0, 1, 2, 1] : Array.from({ length: n }, (_, i) => i));
const idle = (n: number) => (n === 3 ? 1 : 0);

class MapScene extends Phaser.Scene {
  private cell = { x: 0, y: 0 };
  private facing: Dir = 'down';
  private moving = false;
  private stepCount = 0;
  private hero!: Phaser.GameObjects.Sprite;

  constructor(
    private project: Project,
    private atlas: Atlas,
    private tiles: TileLookup,
    private controls: Controls,
  ) {
    super('map');
  }

  create() {
    const { project: p, atlas } = this;
    const data = p.maps.find((m) => m.id === p.start.map) ?? p.maps[0];
    this.textures.addCanvas('atlas', atlas.image);
    const map = this.make.tilemap({ tileWidth: TILE, tileHeight: TILE, width: data.w, height: data.h });
    const set = map.addTilesetImage('atlas', 'atlas', TILE, TILE, 0, 0)!;
    data.layers.forEach((ids, l) => {
      const layer = map.createBlankLayer(LAYERS[l], set)!;
      layer.setDepth(l);
      ids.forEach((id, i) => {
        const slot = atlas.slot(id);
        if (slot >= 0) layer.putTileAt(slot, i % data.w, Math.floor(i / data.w), false);
      });
    });

    const who = p.characters.find((c) => c.id === p.hero) ?? p.characters[0];
    this.cell = { x: p.start.x, y: p.start.y };
    this.hero = this.add.sprite(0, 0, 'hero', this.frame(who, idle(who.frames))).setOrigin(0.5, 1).setDepth(HERO_DEPTH);
    this.place(this.cell.x, this.cell.y);

    const cam = this.cameras.main;
    cam.setRoundPixels(true);
    const frame = () => {
      const w = data.w * TILE;
      const h = data.h * TILE;
      // Maps smaller than the screen sit in the middle of it.
      const px = Math.min(0, Math.floor((w - cam.width) / 2));
      const py = Math.min(0, Math.floor((h - cam.height) / 2));
      cam.setBounds(px, py, Math.max(w, cam.width), Math.max(h, cam.height));
    };
    frame();
    this.scale.on('resize', frame);
    cam.startFollow(this.hero, true, 1, 1, 0, TILE / 2);

    this.events.on('update', () => this.tick(who));
  }

  private frame(who: Character, col: number) {
    return who.order.indexOf(this.facing) * who.frames + col;
  }

  private place(x: number, y: number) {
    this.hero.setPosition(x * TILE + TILE / 2, (y + 1) * TILE);
  }

  private tick(who: Character) {
    if (this.moving) return;
    const { dir, run } = this.controls;
    if (dir) this.facing = dir;
    const map = this.project.maps.find((m) => m.id === this.project.start.map)!;
    const steps = dir ? stepLength(map, this.tiles, this.cell.x, this.cell.y, dir) : 0;
    if (!dir || !steps) {
      this.hero.setFrame(this.frame(who, idle(who.frames)));
      return;
    }
    const from = { x: this.hero.x, y: this.hero.y };
    const [dx, dy] = STEP[dir];
    const frames = cycle(who.frames);
    const half = Math.max(1, Math.ceil(frames.length / 2));
    const offset = (this.stepCount++ % 2) * half;
    this.moving = true;
    this.cell.x += dx * steps;
    this.cell.y += dy * steps;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: (run ? RUN_MS : WALK_MS) * (steps === 2 ? 1.7 : 1),
      onUpdate: (t) => {
        const v = t.getValue() ?? 0;
        const hop = steps === 2 ? Math.round(Math.sin(v * Math.PI) * 8) : 0;
        this.hero.setPosition(
          Math.round(from.x + dx * steps * TILE * v),
          Math.round(from.y + dy * steps * TILE * v) - hop,
        );
        const beat = Math.min(half - 1, Math.floor(v * half));
        this.hero.setFrame(this.frame(who, frames[(offset + beat) % frames.length]));
      },
      onComplete: () => {
        this.place(this.cell.x, this.cell.y);
        this.moving = false;
        if (walkAt(map, this.tiles, this.cell.x, this.cell.y) === 'grass') this.rustle();
        this.tick(who);
      },
    });
  }

  /** A few blades fly up when stepping into tall grass. */
  private rustle() {
    for (const side of [-1, 0, 1]) {
      const b = this.add.rectangle(this.hero.x + side * 4, this.hero.y - 3, 1, 3, 0x33884f).setDepth(HERO_DEPTH + 0.1);
      this.tweens.add({
        targets: b,
        x: b.x + side * 4,
        y: b.y - 6,
        alpha: 0,
        duration: 260,
        onComplete: () => b.destroy(),
      });
    }
  }

  /** For tests and the debug hook. */
  where() {
    return { ...this.cell, facing: this.facing };
  }
}

/** Whole-number zoom that shows roughly 11 tiles across the shorter side. */
const zoomFor = (el: HTMLElement) => Math.max(1, Math.round(Math.min(el.clientWidth, el.clientHeight) / (TILE * 11)));

export async function startGame(el: HTMLElement, p: Project, atlas: Atlas, tiles: TileLookup, controls: Controls) {
  const size = () => {
    const zoom = zoomFor(el);
    return { zoom, width: Math.ceil(el.clientWidth / zoom), height: Math.ceil(el.clientHeight / zoom) };
  };
  const who = p.characters.find((c) => c.id === p.hero) ?? p.characters[0];
  const scene = new MapScene(p, atlas, tiles, controls);
  const boot = new Phaser.Scene('boot');
  Object.assign(boot, {
    preload() {
      boot.load.image('hero-sheet', who.src);
    },
    create() {
      const src = boot.textures.get('hero-sheet').getSourceImage() as HTMLImageElement;
      boot.textures.addSpriteSheet('hero', src, { frameWidth: who.fw, frameHeight: who.fh });
      boot.scene.start('map');
    },
  });
  const first = size();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: el,
    width: first.width,
    height: first.height,
    zoom: first.zoom,
    pixelArt: true,
    backgroundColor: '#14121c',
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false },
    scale: { mode: Phaser.Scale.NONE },
    scene: [boot, scene],
  });
  const fit = new ResizeObserver(() => {
    const s = size();
    game.scale.setZoom(s.zoom);
    game.scale.resize(s.width, s.height);
  });
  fit.observe(el);
  return {
    where: () => scene.where(),
    stop() {
      fit.disconnect();
      game.destroy(true);
    },
  };
}
