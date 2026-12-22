import { useMemo, useState } from 'react';
import type { Stamp, Tile } from '../model';
import type { Held } from '../rules';
import { useStore } from '../store';
import { Icon, StampPicture } from './bits';
import { isHeld } from './tools';

export function Palette({ held, onChoose, onImport, onLibrary }: { held: Held; onChoose: (x: Tile | Stamp) => void; onImport: () => void; onLibrary: () => void }) {
  const s = useStore();
  const p = s.project!;
  const [tag, setTag] = useState('');
  const [open, setOpen] = useState(false);
  const singles = p.tiles.filter((t) => !t.part);
  const tags = useMemo(() => [...new Set([...singles, ...p.stamps].map((x) => x.tag))], [p.tiles.length, p.stamps.length, s.mapVersion, singles.length]);
  const shown = tags.includes(tag) ? tag : '';
  const pick = <T extends Tile | Stamp>(xs: T[]) => xs.filter((x) => !shown || x.tag === shown);
  const choose = (x: Tile | Stamp) => {
    onChoose(x);
    setOpen(false);
  };
  return (
    <section className={`palette ${open ? 'open' : ''}`} aria-label="Sprite library">
      <div className="palette-head">
        <div className="tags" role="group" aria-label="Filter sprites">
          <button className="chip" aria-pressed={!shown} onClick={() => setTag('')}>
            All
          </button>
          {tags.map((t) => (
            <button key={t} className="chip" aria-pressed={shown === t} onClick={() => setTag(t)}>
              {t}
            </button>
          ))}
        </div>
        <button className="flat grow" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Show fewer sprites' : 'Show all sprites'}>
          <Icon name={open ? 'down' : 'up'} />
        </button>
      </div>
      <div className="swatches">
        {pick(p.stamps).map((x) => (
          <button key={x.id} className="swatch stamp" aria-pressed={isHeld(held, x)} title={x.name} aria-label={x.name} onClick={() => choose(x)}>
            <StampPicture stamp={x} atlas={s.atlas} />
          </button>
        ))}
        {pick(singles).map((x) => (
          <button key={x.id} className="swatch" aria-pressed={isHeld(held, x)} title={x.name} aria-label={x.name} onClick={() => choose(x)}>
            <img src={x.src} alt="" draggable={false} />
          </button>
        ))}
      </div>
      <div className="palette-foot">
        <button onClick={onImport}>
          <Icon name="plus" /> Import sprites
        </button>
        <button onClick={onLibrary}>Edit library</button>
      </div>
    </section>
  );
}
