/** Brings in custom art, and makes sure it sits on the 16 x 16 grid. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { allowedSizes, cut, dropBackground, enlargement, isEmpty, reframe, shrink } from '../fit';
import type { Kind, Pixels, Size } from '../fit';
import { canvas, loadImage, pixelsOf, toDataUrl } from '../images';
import { LAYERS, MAX_TILE_ID, TILE, uid, WALK_LABEL, WALKS } from '../model';
import type { Dir, Stamp, Tile, Walk } from '../model';
import { addStamp } from '../starter';
import { store } from '../store';
import { Dialog } from './bits';

const KINDS: { id: Kind; label: string; hint: string }[] = [
  { id: 'tiles', label: 'Tiles', hint: 'A sheet of 16 × 16 squares. Each square becomes its own tile.' },
  { id: 'picture', label: 'Building or tree', hint: 'One picture that covers several squares and is placed in one tap.' },
  { id: 'character', label: 'Walking character', hint: 'Four rows, one per direction, with the walking frames side by side.' },
  { id: 'monster', label: 'Monster', hint: 'One 64 × 64 battle picture.' },
];

const ORDERS: { label: string; dirs: Dir[] }[] = [
  { label: 'Down, left, right, up', dirs: ['down', 'left', 'right', 'up'] },
  { label: 'Down, up, left, right', dirs: ['down', 'up', 'left', 'right'] },
  { label: 'Down, right, up, left', dirs: ['down', 'right', 'up', 'left'] },
  { label: 'Up, right, down, left', dirs: ['up', 'right', 'down', 'left'] },
  { label: 'Up, left, down, right', dirs: ['up', 'left', 'down', 'right'] },
];
const FRAMES = [
  { fw: 16, fh: 32 },
  { fw: 16, fh: 16 },
  { fw: 32, fh: 32 },
];
const MAX_SIDE = 4096;

const show = (s: Size) => `${s.w} × ${s.h}`;

export function Importer({ onClose, onAdded }: { onClose: () => void; onAdded: (held?: Tile | Stamp) => void }) {
  const [raw, setRaw] = useState<Pixels>();
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('tiles');
  const [scale, setScale] = useState(1);
  const [drop, setDrop] = useState(false);
  const [margin, setMargin] = useState(0);
  const [spacing, setSpacing] = useState(0);
  const [frame, setFrame] = useState(0);
  const [order, setOrder] = useState(0);
  const [layer, setLayer] = useState(0);
  const [walk, setWalk] = useState<Walk>('open');
  const [behind, setBehind] = useState(1);
  const [patch, setPatch] = useState(false);
  const [size, setSize] = useState<Size>();
  const [busy, setBusy] = useState(false);

  const enlarged = useMemo(() => (raw ? enlargement(raw) : 1), [raw]);

  async function read(f?: File) {
    if (!f) return;
    setError('');
    const url = URL.createObjectURL(f);
    try {
      const im = await loadImage(url);
      if (im.naturalWidth > MAX_SIDE || im.naturalHeight > MAX_SIDE) {
        return setError(`That image is ${im.naturalWidth} × ${im.naturalHeight}. The largest side can be ${MAX_SIDE} pixels.`);
      }
      const p = pixelsOf(im, 0, 0, im.naturalWidth, im.naturalHeight);
      setRaw(p);
      setScale(enlargement(p));
      setName(f.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').slice(0, 40));
      setSize(undefined);
    } catch {
      setError("That file couldn't be opened as an image. PNG works best.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function become(k: Kind) {
    setKind(k);
    setSize(undefined);
    setLayer(k === 'picture' ? 2 : 0);
    setWalk(k === 'picture' ? 'blocked' : 'open');
  }

  const small = useMemo(() => {
    if (!raw) return undefined;
    const p = shrink(raw, scale);
    return drop ? dropBackground(p) : p;
  }, [raw, scale, drop]);

  const sheet = { margin, spacing };
  const sizes = small ? allowedSizes({ w: small.width, h: small.height }, kind, sheet, FRAMES[frame]) : [];
  const fits = !!small && sizes.length === 1 && sizes[0].w === small.width && sizes[0].h === small.height;
  const target = fits ? sizes[0] : sizes.find((x) => x.w === size?.w && x.h === size?.h);
  const ready = useMemo(
    () => (small && target ? reframe(small, target, kind) : undefined),
    [small, target?.w, target?.h, kind],
  );
  const pieces = useMemo(() => {
    if (!ready) return undefined;
    const c = cut(ready, kind === 'tiles' ? sheet : { margin: 0, spacing: 0 });
    return { ...c, full: c.tiles.filter((t) => !isEmpty(t)).length };
  }, [ready, kind, margin, spacing]);

  const isPatch = kind === 'picture' && pieces?.cols === 3 && pieces.rows === 3;
  const tooMany = (pieces?.full ?? 0) > 4096;
  const empty = !!ready && isEmpty(ready);

  async function add() {
    if (!ready || !pieces) return;
    setBusy(true);
    const p = store.project!;
    const label = name.trim() || 'Sprite';
    let held: Tile | Stamp | undefined;
    let said = '';
    if (kind === 'character') {
      const f = FRAMES[frame];
      p.characters.push({ id: uid(), name: label, src: toDataUrl(ready), ...f, frames: ready.width / f.fw, order: ORDERS[order].dirs });
      said = `${label} is in the library. Open "Edit library" to make them the player.`;
    } else if (kind === 'monster') {
      p.monsters.push({ id: uid(), name: label, src: toDataUrl(ready) });
      said = `${label} is in the library, ready for the monster editor.`;
    } else {
      if (p.nextTile + pieces.full > MAX_TILE_ID) {
        setBusy(false);
        return setError('This project has no room for that many more tiles.');
      }
      if (kind === 'picture') {
        const rows = isPatch && patch ? 0 : Math.min(behind, pieces.rows - 1);
        held = addStamp(p, { name: label, tag: 'My sprites', px: ready, layer, walk, behind: rows, patch: isPatch && patch });
        said = `${label} is ready to place.`;
      } else {
        const known = new Set(p.tiles.map((t) => t.src));
        let n = 0;
        let skipped = 0;
        for (const t of pieces.tiles) {
          if (isEmpty(t)) continue;
          const src = toDataUrl(t);
          if (known.has(src)) {
            skipped++;
            continue;
          }
          known.add(src);
          const tile: Tile = { id: p.nextTile++, name: `${label} ${++n}`, src, layer, walk, tag: 'My sprites' };
          p.tiles.push(tile);
          held ??= tile;
        }
        said = `${n} ${n === 1 ? 'tile' : 'tiles'} added.${skipped ? ` ${skipped} already in the library.` : ''}`;
      }
    }
    await store.atlas.add(p.tiles);
    store.touch();
    store.say(said);
    onAdded(held);
  }

  return (
    <Dialog title="Import sprites" onClose={onClose} wide>
      {!raw ? (
        <label
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void read(e.dataTransfer.files[0]);
          }}
        >
          <strong>Choose an image</strong>
          <span>or drop one here. PNG keeps pixels exact.</span>
          <input id="import-file" type="file" accept="image/png,image/gif,image/webp,image/*" onChange={(e) => void read(e.target.files?.[0])} />
        </label>
      ) : (
        <div className="import">
          <Preview pixels={ready ?? small!} kind={kind} margin={margin} spacing={spacing} frame={FRAMES[frame]} behind={kind === 'picture' && !(isPatch && patch) ? Math.min(behind, Math.max(0, (pieces?.rows ?? 1) - 1)) : 0} />
          <div className="import-form">
            <fieldset>
              <legend>What is it?</legend>
              <div className="seg wrap">
                {KINDS.map((k) => (
                  <button type="button" key={k.id} aria-pressed={kind === k.id} onClick={() => become(k.id)}>
                    {k.label}
                  </button>
                ))}
              </div>
              <p className="hint">{KINDS.find((k) => k.id === kind)!.hint}</p>
            </fieldset>

            <div className={`verdict ${ready ? 'good' : 'bad'}`} role="status">
              {ready ? (
                <strong>
                  Fits the grid: {show(target!)} pixels
                  {kind === 'tiles' && `, ${pieces!.full} ${pieces!.full === 1 ? 'tile' : 'tiles'}`}
                  {kind === 'picture' && `, ${pieces!.cols} × ${pieces!.rows} tiles`}
                  {kind === 'character' && `, ${target!.w / FRAMES[frame].fw} frames per direction`}
                </strong>
              ) : (
                <>
                  <strong>
                    {show({ w: small!.width, h: small!.height })} pixels doesn't fit. Choose how to fix it:
                  </strong>
                </>
              )}
              {!fits && (
                <div className="fixes">
                  {sizes.map((x) => (
                    <button type="button" key={show(x)} aria-pressed={x === target} onClick={() => setSize(x)}>
                      {describe(small!, x)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <label>
              Shrink first
              <select id="import-scale" value={scale} onChange={(e) => (setScale(+e.target.value), setSize(undefined))}>
                <option value={1}>No, use it as it is</option>
                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    To 1/{n} size{n === enlarged ? ' (matches this art)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {enlarged > 1 && <p className="hint">This art was enlarged {enlarged} times, so shrinking it back loses nothing.</p>}
            {scale > 1 && scale !== enlarged && <p className="hint warn">Shrinking by {scale} drops some detail. Check the preview.</p>}

            <label className="check">
              <input id="import-drop" type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} />
              Make the background colour see-through
            </label>

            {kind === 'tiles' && (
              <div className="pair">
                <label>
                  Border around sheet
                  <input id="import-margin" type="number" inputMode="numeric" min={0} max={64} value={margin} onChange={(e) => (setMargin(whole(e.target.value)), setSize(undefined))} />
                </label>
                <label>
                  Gap between tiles
                  <input id="import-spacing" type="number" inputMode="numeric" min={0} max={64} value={spacing} onChange={(e) => (setSpacing(whole(e.target.value)), setSize(undefined))} />
                </label>
              </div>
            )}
            {kind === 'character' && (
              <div className="pair">
                <label>
                  Size of one frame
                  <select id="import-frame" value={frame} onChange={(e) => (setFrame(+e.target.value), setSize(undefined))}>
                    {FRAMES.map((f, i) => (
                      <option key={i} value={i}>
                        {f.fw} × {f.fh}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rows from the top
                  <select id="import-order" value={order} onChange={(e) => setOrder(+e.target.value)}>
                    {ORDERS.map((o, i) => (
                      <option key={o.label} value={i}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {(kind === 'tiles' || kind === 'picture') && (
              <div className="pair">
                <label>
                  Walking on it
                  <select id="import-walk" value={walk} onChange={(e) => setWalk(e.target.value as Walk)}>
                    {WALKS.slice(1).map((w) => (
                      <option key={w} value={w}>
                        {WALK_LABEL[w]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Paints on
                  <select id="import-layer" value={layer} onChange={(e) => setLayer(+e.target.value)}>
                    {LAYERS.map((l, i) => (
                      <option key={l} value={i}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {isPatch && (
              <label className="check">
                <input id="import-patch" type="checkbox" checked={patch} onChange={(e) => setPatch(e.target.checked)} />
                Stretch the middle when I draw a box (good for paths and ponds)
              </label>
            )}
            {kind === 'picture' && !(isPatch && patch) && (pieces?.rows ?? 0) > 1 && (
              <label>
                Rows the player can walk behind
                <input id="import-behind" type="number" inputMode="numeric" min={0} max={(pieces?.rows ?? 1) - 1} value={behind} onChange={(e) => setBehind(whole(e.target.value))} />
              </label>
            )}
            <label>
              Name
              <input id="import-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {empty && <p className="error" role="alert">Nothing would be left of this image. Turn off the see-through background.</p>}
      {tooMany && <p className="error" role="alert">That's more than 4,096 tiles. Split the sheet into smaller images.</p>}
      <div className="actions">
        {raw && (
          <button onClick={() => setRaw(undefined)} type="button">
            Different image
          </button>
        )}
        <button className="primary" disabled={!ready || busy || empty || tooMany} onClick={() => void add()}>
          Add to library
        </button>
      </div>
    </Dialog>
  );
}

const whole = (s: string) => Math.max(0, Math.min(64, Math.round(+s) || 0));

/** Says in words what changing to this size does. */
function describe(p: Pixels, to: Size): string {
  const less = to.w < p.width || to.h < p.height;
  const more = to.w > p.width || to.h > p.height;
  const how = less && more ? 'Crop and pad' : less ? 'Crop' : 'Add empty space';
  return `${how} to ${show(to)}`;
}

function Preview({ pixels, kind, margin, spacing, frame, behind }: { pixels: Pixels; kind: Kind; margin: number; spacing: number; frame: Size | { fw: number; fh: number }; behind: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const zoom = Math.max(1, Math.min(8, Math.floor(320 / Math.max(pixels.width, pixels.height / 1.2))));
  useEffect(() => {
    const c = ref.current!;
    c.width = pixels.width * zoom;
    c.height = pixels.height * zoom;
    const g = c.getContext('2d')!;
    const [art, ag] = canvas(pixels.width, pixels.height);
    ag.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(art, 0, 0, c.width, c.height);
    if (behind) {
      g.fillStyle = 'rgba(70,130,255,.35)';
      g.fillRect(0, 0, c.width, behind * TILE * zoom);
    }
    const f = frame as { fw: number; fh: number };
    const [w, h] = kind === 'character' ? [f.fw, f.fh] : kind === 'monster' ? [64, 64] : [TILE, TILE];
    const [m, gap] = kind === 'tiles' ? [margin, spacing] : [0, 0];
    g.strokeStyle = 'rgba(224,49,66,.75)';
    g.lineWidth = 1;
    for (let y = m; y + h <= pixels.height - m; y += h + gap) {
      for (let x = m; x + w <= pixels.width - m; x += w + gap) {
        g.strokeRect(x * zoom + 0.5, y * zoom + 0.5, w * zoom - 1, h * zoom - 1);
      }
    }
  }, [pixels, zoom, kind, margin, spacing, frame, behind]);
  return (
    <figure className="preview">
      <div>
        <canvas ref={ref} aria-label="Preview with the grid drawn over it" />
      </div>
      <figcaption>
        {pixels.width} × {pixels.height} pixels, shown {zoom}× larger{behind ? '. Blue rows are drawn over the player.' : '.'}
      </figcaption>
    </figure>
  );
}
