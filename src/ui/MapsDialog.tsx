import { useState } from 'react';
import { clamp, cloneMap, MAX_MAP, newMap, resizeMap, uid } from '../model';
import { store, useStore } from '../store';
import { Dialog, Icon } from './bits';

const ground = () => store.project!.tiles.find((t) => t.layer === 0 && t.walk === 'open')?.id ?? 0;

export function MapsDialog({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const p = s.project!;
  const m = s.map!;
  const [form, setForm] = useState({ id: m.id, name: m.name, w: String(m.w), h: String(m.h) });
  const [sure, setSure] = useState(false);
  // Following a different map resets the fields to it.
  if (form.id !== m.id) setForm({ id: m.id, name: m.name, w: String(m.w), h: String(m.h) });
  const w = clamp(Math.round(+form.w) || m.w, 4, MAX_MAP);
  const h = clamp(Math.round(+form.h) || m.h, 4, MAX_MAP);
  const smaller = w < m.w || h < m.h;

  const apply = () => {
    const name = form.name.trim() || m.name;
    if (name !== m.name) {
      m.name = name;
      s.touch();
    }
    if (w !== m.w || h !== m.h) {
      s.record(cloneMap(m));
      s.replaceMap(resizeMap(m, w, h, ground()));
    }
  };
  const add = () => {
    apply();
    const n = newMap(`Map ${p.maps.length + 1}`, 24, 20, ground());
    p.maps.push(n);
    s.touch();
    s.show(n.id);
  };

  return (
    <Dialog
      title="Maps"
      onClose={() => {
        // Closing never crops a map by accident; only the button does.
        if (form.name.trim() && form.name.trim() !== m.name) {
          m.name = form.name.trim();
          s.touch();
        }
        onClose();
      }}
    >
      <ul className="maps">
        {p.maps.map((x) => (
          <li key={x.id}>
            <button aria-pressed={x.id === m.id} onClick={() => (setSure(false), s.show(x.id))}>
              <strong>{x.name}</strong>
              <span>
                {x.w} × {x.h}
                {p.start.map === x.id && ', player starts here'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button onClick={add}>
        <Icon name="plus" /> Add a map
      </button>
      <form
        className="map-form"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
          onClose();
        }}
      >
        <label>
          Map name
          <input id="map-name" value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <div className="pair">
          <label>
            Tiles across
            <input id="map-w" type="number" inputMode="numeric" min={4} max={MAX_MAP} value={form.w} onChange={(e) => setForm({ ...form, w: e.target.value })} />
          </label>
          <label>
            Tiles down
            <input id="map-h" type="number" inputMode="numeric" min={4} max={MAX_MAP} value={form.h} onChange={(e) => setForm({ ...form, h: e.target.value })} />
          </label>
        </div>
        <p className="hint">
          {smaller
            ? `The right and bottom edges will be cut to ${w} × ${h}. You can undo this.`
            : `Up to ${MAX_MAP} × ${MAX_MAP} tiles. New space is added on the right and bottom.`}
        </p>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              const c = { ...cloneMap(m), id: uid(), name: `${m.name} copy` };
              p.maps.push(c);
              s.touch();
              s.show(c.id);
            }}
          >
            Copy map
          </button>
          <button
            type="button"
            className="danger"
            disabled={p.maps.length < 2}
            onClick={() => {
              if (!sure) return setSure(true);
              setSure(false);
              p.maps = p.maps.filter((x) => x.id !== m.id);
              const next = p.maps[0];
              if (p.start.map === m.id) p.start = { map: next.id, x: next.w >> 1, y: next.h >> 1 };
              s.touch();
              s.show(next.id);
            }}
          >
            {sure ? 'Really delete? No undo' : 'Delete map'}
          </button>
          <button className="primary">{w !== m.w || h !== m.h ? 'Resize map' : 'Done'}</button>
        </div>
      </form>
    </Dialog>
  );
}
