/** The painting surface: one finger or the mouse paints, two fingers move and zoom. */
import { useEffect, useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';
import { canvas } from '../images';
import { clamp, cloneMap, LAYERS, TILE } from '../model';
import type { GameMap } from '../model';
import { fillRect, floodFill, inMap, line, placeStamp, put, topLayer, walkAt } from '../rules';
import type { Cell } from '../rules';
import { store, useStore } from '../store';
import { holdTile } from './tools';
import type { Paint } from './tools';

export interface MapView {
  zoom(by: 1 | -1): void;
}

const ZOOMS = [0.5, 1, 2, 3, 4, 6, 8];
const TINT: Record<string, string> = {
  open: 'rgba(60,200,110,.38)',
  blocked: 'rgba(230,50,60,.5)',
  water: 'rgba(40,110,235,.5)',
  grass: 'rgba(20,130,60,.6)',
  ledge: 'rgba(250,170,30,.6)',
};

interface Stroke {
  before: GameMap;
  from: Cell;
  last: Cell;
  /** Cells the eraser already cleared, so one stroke removes one layer. */
  done: Set<number>;
  changed: boolean;
  start: { map: string; x: number; y: number };
}

export function MapCanvas({ paint, setPaint, ref }: { paint: Paint; setPaint: (p: Partial<Paint>) => void; ref: Ref<MapView> }) {
  const s = useStore();
  const el = useRef<HTMLCanvasElement>(null);
  const live = useRef(paint);
  live.current = paint;
  const api = useRef<ReturnType<typeof surface>>(null);

  useEffect(() => {
    api.current = surface(el.current!, live, setPaint);
    return () => {
      api.current!.stop();
      api.current = null;
    };
    // setPaint is stable: it comes from a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => api.current?.load(), [s.mapVersion]);
  useEffect(() => api.current?.draw(), [paint]);
  useImperativeHandle(ref, () => ({ zoom: (by) => api.current?.step(by) }), []);

  return <canvas ref={el} className={`map tool-${paint.tool}`} aria-label="Map. Paint with a mouse or finger; use two fingers to move and zoom." />;
}

function surface(el: HTMLCanvasElement, live: { current: Paint }, setPaint: (p: Partial<Paint>) => void) {
  const g = el.getContext('2d')!;
  const view = { x: 0, y: 0, z: 2 };
  const pointers = new Map<number, { x: number; y: number }>();
  let layers: [HTMLCanvasElement, CanvasRenderingContext2D][] = [];
  let drawn: Uint16Array[] = [];
  let shownMap = '';
  let stroke: Stroke | undefined;
  let hover: Cell | undefined;
  let pan: { x: number; y: number } | undefined;
  let pinch: { gap: number; z: number } | undefined;
  let space = false;
  let queued = 0;

  const size = () => ({ w: el.clientWidth, h: el.clientHeight });

  /* ---------- drawing ---------- */

  /** Brings the layer images up to date, redrawing only the cells that changed. */
  function paintLayers(all = false) {
    const m = store.map!;
    if (all || layers[0]?.[0].width !== m.w * TILE || layers[0][0].height !== m.h * TILE) {
      layers = LAYERS.map(() => canvas(m.w * TILE, m.h * TILE));
      drawn = LAYERS.map(() => new Uint16Array(m.w * m.h));
    }
    layers.forEach(([, lg], l) => {
      m.layers[l].forEach((id, i) => {
        if (drawn[l][i] === id) return;
        drawn[l][i] = id;
        const x = (i % m.w) * TILE;
        const y = Math.floor(i / m.w) * TILE;
        lg.clearRect(x, y, TILE, TILE);
        store.atlas.draw(lg, id, x, y);
      });
    });
  }

  function load() {
    const m = store.map;
    if (!m) return;
    const isNew = shownMap !== m.id;
    shownMap = m.id;
    // The map was replaced (undo, or another device), so a half-finished stroke no longer applies.
    stroke = undefined;
    paintLayers(true);
    if (isNew) center();
    draw();
  }

  /** Opens a map at a comfortable zoom, looking at the start point if it is on this map. */
  function center() {
    const m = store.map!;
    const { w, h } = size();
    const p = store.project!.start;
    view.z = 2;
    const cx = p.map === m.id ? p.x + 0.5 : m.w / 2;
    const cy = p.map === m.id ? p.y + 0.5 : m.h / 2;
    view.x = cx * TILE - w / view.z / 2;
    view.y = cy * TILE - h / view.z / 2;
    keepInView();
  }

  function keepInView() {
    const m = store.map!;
    const { w, h } = size();
    const axis = (v: number, screen: number, map: number) => {
      const seen = screen / view.z;
      const room = Math.min(48, seen / 3);
      return seen >= map + room * 2 ? (map - seen) / 2 : clamp(v, -room, map + room - seen);
    };
    view.x = axis(view.x, w, m.w * TILE);
    view.y = axis(view.y, h, m.h * TILE);
  }

  const draw = () => {
    if (!queued) queued = requestAnimationFrame(render);
  };

  function render() {
    queued = 0;
    const m = store.map;
    if (!m || !layers.length) return;
    const { w, h } = size();
    const dpr = devicePixelRatio || 1;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const p = live.current;
    const k = view.z * dpr;
    // Rounding the origin keeps every pixel of art the same size on screen.
    const ox = Math.round(-view.x * k);
    const oy = Math.round(-view.y * k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, el.width, el.height);
    g.imageSmoothingEnabled = false;
    g.setTransform(k, 0, 0, k, ox, oy);
    const style = getComputedStyle(el);
    g.fillStyle = style.getPropertyValue('--void');
    g.fillRect(0, 0, m.w * TILE, m.h * TILE);
    const dimming = p.dim && p.tool !== 'walk';
    layers.forEach(([c], l) => {
      g.globalAlpha = dimming && l !== p.layer ? 0.3 : 1;
      g.drawImage(c, 0, 0);
    });
    g.globalAlpha = 1;

    const px = 1 / view.z;
    const x0 = clamp(Math.floor(view.x / TILE), 0, m.w);
    const y0 = clamp(Math.floor(view.y / TILE), 0, m.h);
    const x1 = clamp(Math.ceil((view.x + w / view.z) / TILE), 0, m.w);
    const y1 = clamp(Math.ceil((view.y + h / view.z) / TILE), 0, m.h);

    if (p.tool === 'walk') {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          g.fillStyle = TINT[walkAt(m, store.tiles, x, y)];
          g.fillRect(x * TILE, y * TILE, TILE, TILE);
          if (m.walk[y * m.w + x]) {
            // A corner mark shows where the map overrides the tile.
            g.fillStyle = '#fff';
            g.beginPath();
            g.moveTo(x * TILE, y * TILE);
            g.lineTo(x * TILE + 5, y * TILE);
            g.lineTo(x * TILE, y * TILE + 5);
            g.fill();
          }
        }
      }
    }
    if (view.z >= 1) {
      g.strokeStyle = 'rgba(20,16,32,.16)';
      g.lineWidth = px;
      g.beginPath();
      for (let x = x0; x <= x1; x++) {
        g.moveTo(x * TILE, y0 * TILE);
        g.lineTo(x * TILE, y1 * TILE);
      }
      for (let y = y0; y <= y1; y++) {
        g.moveTo(x0 * TILE, y * TILE);
        g.lineTo(x1 * TILE, y * TILE);
      }
      g.stroke();
    }

    const st = store.project!.start;
    if (st.map === m.id) flag(st.x * TILE, st.y * TILE, px);

    const box = cursor();
    if (box) {
      const [bx, by, bw, bh] = box.map((n) => n * TILE);
      g.lineWidth = 4 * px;
      g.strokeStyle = 'rgba(20,16,32,.85)';
      g.strokeRect(bx, by, bw, bh);
      g.lineWidth = 2 * px;
      g.strokeStyle = '#fff';
      g.strokeRect(bx, by, bw, bh);
    }
  }

  function flag(x: number, y: number, px: number) {
    g.fillStyle = 'rgba(224,49,66,.28)';
    g.fillRect(x, y, TILE, TILE);
    g.lineWidth = 2 * px;
    g.strokeStyle = '#e03142';
    g.strokeRect(x, y, TILE, TILE);
    g.fillStyle = '#2b2438';
    g.fillRect(x + 4, y + 2, 1.5, 12);
    g.fillStyle = '#e03142';
    g.fillRect(x + 5.5, y + 2, 7, 5);
  }

  /** The outline that shows what the next tap will change. */
  function cursor(): [number, number, number, number] | undefined {
    const p = live.current;
    if (stroke && p.tool === 'rect') {
      const [a, b] = [stroke.from, stroke.last];
      return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1];
    }
    if (!hover || p.tool === 'hand' || pan) return;
    if (p.tool === 'brush' && 'stamp' in p.held) {
      const [x, y] = anchor(hover);
      return [x, y, p.held.stamp.cols, p.held.stamp.rows];
    }
    return [hover[0], hover[1], 1, 1];
  }

  /** Stamps hang from the pointer: their base is under it, so trees grow where you tap. */
  function anchor([x, y]: Cell): Cell {
    const { held } = live.current;
    if ('tile' in held) return [x, y];
    return [x - Math.floor((held.stamp.cols - 1) / 2), y - held.stamp.rows + 1];
  }

  /* ---------- painting ---------- */

  const cellAt = (x: number, y: number): Cell => {
    const r = el.getBoundingClientRect();
    return [Math.floor(((x - r.left) / view.z + view.x) / TILE), Math.floor(((y - r.top) / view.z + view.y) / TILE)];
  };

  function begin(c: Cell) {
    const m = store.map!;
    const p = live.current;
    if (p.tool === 'pick') return pickUp(c);
    stroke = { before: cloneMap(m), from: c, last: c, done: new Set(), changed: false, start: { ...store.project!.start } };
    apply(c);
  }

  function pickUp([x, y]: Cell) {
    const m = store.map!;
    const l = topLayer(m, x, y);
    const t = l < 0 ? undefined : store.tiles.get(m.layers[l][y * m.w + x]);
    if (t) setPaint({ ...holdTile(t), layer: l, tool: 'brush' });
  }

  function apply(c: Cell) {
    if (!stroke) return;
    const m = store.map!;
    const p = live.current;
    const path = line(stroke.last, c);
    stroke.last = c;
    switch (p.tool) {
      case 'brush':
        if ('tile' in p.held) for (const [x, y] of path) put(m, p.layer, x, y, p.held.tile);
        else {
          // While dragging, copies line up side by side instead of overlapping.
          const { cols, rows } = p.held.stamp;
          for (const [x, y] of path) {
            if ((x - stroke.from[0]) % cols || (y - stroke.from[1]) % rows) continue;
            placeStamp(m, p.held.stamp, p.layer, ...anchor([x, y]));
          }
        }
        break;
      case 'rect':
        restore(stroke.before);
        fillRect(m, p.held, p.layer, stroke.from, c);
        break;
      case 'fill':
        if (c === stroke.from) floodFill(m, p.held, p.layer, ...c);
        break;
      case 'erase':
        for (const [x, y] of path) {
          const i = y * m.w + x;
          if (!inMap(m, x, y) || stroke.done.has(i)) continue;
          stroke.done.add(i);
          const l = p.eraseTop ? topLayer(m, x, y) : p.layer;
          if (l >= 0) put(m, l, x, y, 0);
        }
        break;
      case 'walk':
        for (const [x, y] of path) if (inMap(m, x, y)) m.walk[y * m.w + x] = p.walk;
        break;
      case 'start':
        if (inMap(m, ...c)) store.project!.start = { map: m.id, x: c[0], y: c[1] };
        break;
    }
    paintLayers();
    draw();
  }

  function restore(from: GameMap) {
    const m = store.map!;
    from.layers.forEach((l, i) => m.layers[i].set(l));
    m.walk.set(from.walk);
  }

  function finish() {
    if (!stroke) return;
    const { before, start } = stroke;
    stroke = undefined;
    const m = store.map!;
    const st = store.project!.start;
    const differs =
      before.layers.some((l, i) => l.some((v, k) => v !== m.layers[i][k])) || before.walk.some((v, k) => v !== m.walk[k]);
    if (differs) store.record(before);
    if (differs || start.map !== st.map || start.x !== st.x || start.y !== st.y) store.touch();
    draw();
  }

  /** Takes back a stroke that turned out to be the start of a two-finger gesture. */
  function cancel() {
    if (!stroke) return;
    restore(stroke.before);
    store.project!.start = stroke.start;
    stroke = undefined;
    paintLayers();
    draw();
  }

  /* ---------- moving around ---------- */

  function zoomTo(z: number, x: number, y: number) {
    const r = el.getBoundingClientRect();
    const sx = x - r.left;
    const sy = y - r.top;
    view.x += sx / view.z - sx / z;
    view.y += sy / view.z - sy / z;
    view.z = z;
    keepInView();
    draw();
  }

  function step(by: 1 | -1, x?: number, y?: number) {
    const r = el.getBoundingClientRect();
    const i = clamp(ZOOMS.indexOf(view.z) + by, 0, ZOOMS.length - 1);
    zoomTo(ZOOMS[i], x ?? r.left + r.width / 2, y ?? r.top + r.height / 2);
  }

  const middle = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  function slide(x: number, y: number) {
    view.x -= (x - pan!.x) / view.z;
    view.y -= (y - pan!.y) / view.z;
    pan = { x, y };
    keepInView();
    draw();
  }

  /* ---------- events ---------- */

  const on = new AbortController();
  const listen = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, passive = true) =>
    el.addEventListener(k, f, { signal: on.signal, passive });

  listen('pointerdown', (e) => {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* The pointer is already gone. */
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      cancel();
      hover = undefined;
      const m = middle();
      pan = { x: m.x, y: m.y };
      pinch = { gap: m.gap, z: view.z };
      return;
    }
    if (pointers.size > 2) return;
    if (e.button === 1 || space || live.current.tool === 'hand') {
      pan = { x: e.clientX, y: e.clientY };
      return;
    }
    const c = cellAt(e.clientX, e.clientY);
    hover = c;
    if (e.button === 2) pickUp(c);
    else begin(c);
  });
  listen('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const m = middle();
      slide(m.x, m.y);
      const want = pinch.z * (m.gap / Math.max(1, pinch.gap));
      const z = ZOOMS.reduce((a, b) => (Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a));
      if (z !== view.z) zoomTo(z, m.x, m.y);
      return;
    }
    if (pan && pointers.size) return slide(e.clientX, e.clientY);
    const c = cellAt(e.clientX, e.clientY);
    if (hover && c[0] === hover[0] && c[1] === hover[1]) return;
    hover = c;
    if (stroke) apply(c);
    draw();
  });
  const lift = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size) {
      // One finger of a pinch is still down: it keeps moving the map, and must not start painting.
      pan = { ...[...pointers.values()][0] };
      pinch = undefined;
      return;
    }
    pan = pinch = undefined;
    if (e.type === 'pointercancel') cancel();
    else finish();
    if (e.pointerType !== 'mouse') hover = undefined;
    draw();
  };
  listen('pointerup', lift);
  listen('pointercancel', lift);
  listen('pointerleave', () => {
    if (stroke) return;
    hover = undefined;
    draw();
  });
  listen('contextmenu', (e) => e.preventDefault(), false);
  let turned = 0;
  listen(
    'wheel',
    (e) => {
      e.preventDefault();
      if (stroke) return;
      if (e.shiftKey) {
        pan = { x: e.deltaY || e.deltaX, y: 0 };
        slide(0, 0);
        pan = undefined;
        return;
      }
      turned += e.deltaY;
      if (Math.abs(turned) < 40) return;
      step(turned < 0 ? 1 : -1, e.clientX, e.clientY);
      turned = 0;
    },
    false,
  );
  const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input,select,textarea,dialog,button');
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || typing(e)) return;
    e.preventDefault();
    space = true;
  }, { signal: on.signal });
  addEventListener('keyup', (e) => e.code === 'Space' && (space = false), { signal: on.signal });

  let sized = false;
  const watch = new ResizeObserver(() => {
    if (!store.map) return;
    if (!sized) center();
    sized = true;
    keepInView();
    draw();
  });
  watch.observe(el);
  load();

  return {
    load,
    draw,
    step,
    stop() {
      on.abort();
      watch.disconnect();
      cancelAnimationFrame(queued);
    },
  };
}
