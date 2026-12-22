/** Everything in the project's sprite library: rename, set walls, choose the hero, delete. */
import { useState } from 'react';
import { LAYERS, WALK_LABEL, WALKS } from '../model';
import type { Stamp, Tile, Walk } from '../model';
import { useStore } from '../store';
import { Confirm, Dialog, Icon, StampPicture } from './bits';

export function Library({ onClose, onImport }: { onClose: () => void; onImport: () => void }) {
  const s = useStore();
  const p = s.project!;
  const [tab, setTab] = useState<'tiles' | 'characters' | 'monsters'>('tiles');
  const [chosen, setChosen] = useState<Set<number | string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  const tiles = p.tiles.filter((t) => !t.part && chosen.has(t.id));
  const stamps = p.stamps.filter((x) => chosen.has(x.id));
  const all: (Tile | Stamp)[] = [...stamps, ...tiles];
  const flip = (id: number | string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };

  /** The tiles whose walls the chosen sprites control: a tree's trunk counts, its leaves overhead don't. */
  const footed = () => [
    ...tiles,
    ...stamps.flatMap((x) => x.tiles.slice(x.behind * x.cols).map((id) => s.tiles.get(id)).filter((t): t is Tile => !!t)),
  ];
  const shared = <T,>(xs: T[]) => (xs.length && xs.every((x) => x === xs[0]) ? String(xs[0]) : '');
  const change = (act: () => void) => {
    act();
    s.mapVersion++;
    s.touch();
  };

  const doomed = () => new Set([...tiles.map((t) => t.id), ...stamps.flatMap((x) => x.tiles).filter(Boolean)]);
  const uses = () => {
    const ids = doomed();
    return p.maps.reduce((n, m) => n + m.layers.reduce((k, l) => k + l.reduce((a, id) => a + (ids.has(id) ? 1 : 0), 0), 0), 0);
  };
  const erase = () => {
    const ids = doomed();
    for (const m of p.maps) for (const l of m.layers) l.forEach((id, i) => ids.has(id) && (l[i] = 0));
    p.tiles = p.tiles.filter((t) => !ids.has(t.id));
    p.stamps = p.stamps.filter((x) => !chosen.has(x.id));
    s.forgetHistory();
    setChosen(new Set());
    change(() => {});
  };

  return (
    <Dialog title="Sprite library" onClose={onClose} wide>
      <div className="seg" role="group" aria-label="Kind of sprite">
        {(['tiles', 'characters', 'monsters'] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {{ tiles: 'Tiles and pictures', characters: 'Characters', monsters: 'Monsters' }[t]}
          </button>
        ))}
      </div>

      {tab === 'tiles' && (
        <>
          <p className="hint">Choose one or more sprites, then change them together.</p>
          <div className="swatches library-grid">
            {p.stamps.map((x) => (
              <button key={x.id} className="swatch stamp" aria-pressed={chosen.has(x.id)} aria-label={x.name} title={x.name} onClick={() => flip(x.id)}>
                <StampPicture stamp={x} atlas={s.atlas} />
              </button>
            ))}
            {p.tiles
              .filter((t) => !t.part)
              .map((x) => (
                <button key={x.id} className="swatch" aria-pressed={chosen.has(x.id)} aria-label={x.name} title={x.name} onClick={() => flip(x.id)}>
                  <img src={x.src} alt="" />
                </button>
              ))}
          </div>
          {all.length > 0 && (
            <div className="inspector">
              <strong>{all.length === 1 ? all[0].name : `${all.length} sprites`}</strong>
              {all.length === 1 && (
                <label>
                  Name
                  <input
                    id="sprite-name"
                    value={all[0].name}
                    maxLength={40}
                    onChange={(e) => change(() => (all[0].name = e.target.value))}
                  />
                </label>
              )}
              <div className="pair">
                <label>
                  Walking on it
                  <select
                    id="sprite-walk"
                    value={shared(footed().map((t) => t.walk))}
                    onChange={(e) => change(() => footed().forEach((t) => (t.walk = e.target.value as Walk)))}
                  >
                    <option value="" disabled>
                      Mixed
                    </option>
                    {WALKS.slice(1).map((w) => (
                      <option key={w} value={w}>
                        {WALK_LABEL[w]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Paints on
                  <select
                    id="sprite-layer"
                    value={shared(all.map((x) => x.layer))}
                    onChange={(e) => change(() => all.forEach((x) => (x.layer = +e.target.value)))}
                  >
                    <option value="" disabled>
                      Mixed
                    </option>
                    {LAYERS.map((l, i) => (
                      <option key={l} value={i}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Group
                <input
                  id="sprite-tag"
                  value={shared(all.map((x) => x.tag))}
                  placeholder="Mixed"
                  maxLength={24}
                  onChange={(e) => change(() => all.forEach((x) => (x.tag = e.target.value)))}
                />
              </label>
              <div className="actions">
                <button onClick={() => setChosen(new Set())}>Clear choice</button>
                <button className="danger" onClick={() => setDeleting(true)}>
                  Delete
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'characters' && (
        <ul className="people">
          {p.characters.map((c) => (
            <li key={c.id}>
              <span className="figure" style={{ width: c.fw * 2, height: c.fh * 2 }}>
                <img
                  src={c.src}
                  alt=""
                  style={{
                    width: c.fw * c.frames * 2,
                    left: -(c.frames === 3 ? 1 : 0) * c.fw * 2,
                    top: -c.order.indexOf('down') * c.fh * 2,
                  }}
                />
              </span>
              <label>
                Name
                <input value={c.name} id={`character-${c.id}`} maxLength={40} onChange={(e) => change(() => (c.name = e.target.value))} />
              </label>
              <button aria-pressed={p.hero === c.id} onClick={() => change(() => (p.hero = c.id))}>
                {p.hero === c.id ? 'Player' : 'Use as player'}
              </button>
              <button
                className="flat"
                aria-label={`Delete ${c.name}`}
                disabled={p.characters.length < 2 || p.hero === c.id}
                onClick={() => change(() => (p.characters = p.characters.filter((x) => x !== c)))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {tab === 'monsters' && (
        <>
          <p className="hint">Monster pictures wait here for the monster editor, which comes in stage 3.</p>
          <ul className="people">
            {p.monsters.map((c) => (
              <li key={c.id}>
                <img src={c.src} alt="" width={96} height={96} />
                <label>
                  Name
                  <input value={c.name} id={`monster-${c.id}`} maxLength={40} onChange={(e) => change(() => (c.name = e.target.value))} />
                </label>
                <button className="flat" aria-label={`Delete ${c.name}`} onClick={() => change(() => (p.monsters = p.monsters.filter((x) => x !== c)))}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="actions">
        <button onClick={onImport}>
          <Icon name="plus" /> Import sprites
        </button>
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </div>
      {deleting && (
        <Confirm
          title={all.length === 1 ? `Delete "${all[0].name}"?` : `Delete ${all.length} sprites?`}
          text={uses() ? `They cover ${uses()} squares on your maps, which will become empty. This can't be undone.` : "They aren't used on any map. This can't be undone."}
          action="Delete"
          onYes={erase}
          onClose={() => setDeleting(false)}
        />
      )}
    </Dialog>
  );
}
