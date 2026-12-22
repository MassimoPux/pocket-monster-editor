import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBackup } from '../files';
import { LAYERS, WALK_LABEL, WALKS } from '../model';
import type { Stamp, Tile } from '../model';
import { store, useStore } from '../store';
import { Dialog, Icon, SaveStatus } from './bits';
import { Importer } from './Importer';
import { Library } from './Library';
import { MapCanvas } from './MapCanvas';
import type { MapView } from './MapCanvas';
import { MapsDialog } from './MapsDialog';
import { Palette } from './Palette';
import { Play } from './Play';
import { holdStamp, holdTile, TOOLS } from './tools';
import type { Paint } from './tools';

type Panel = 'maps' | 'library' | 'import' | 'menu';

export function Editor() {
  const s = useStore();
  const p = s.project!;
  const [paint, set] = useState<Paint>(() => ({
    tool: 'brush',
    ...(p.tiles[0] ? holdTile(p.tiles[0]) : { held: { tile: 0 }, layer: 0 }),
    walk: 2,
    eraseTop: true,
    dim: false,
  }));
  const setPaint = useCallback((x: Partial<Paint>) => set((was) => ({ ...was, ...x })), []);
  const [panel, setPanel] = useState<Panel>();
  const view = useRef<MapView>(null);

  // A held tile can disappear: deleted in the library, or by another device.
  useEffect(() => {
    const { held } = paint;
    const gone = 'tile' in held ? !s.tiles.has(held.tile) : !p.stamps.some((x) => x.id === held.stamp.id);
    if (gone && p.tiles[0]) setPaint(holdTile(p.tiles[0]));
  });

  const busy = !!panel || s.playing;
  useEffect(() => {
    if (busy) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,select,textarea')) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') (e.preventDefault(), e.shiftKey ? store.redo() : store.undo());
        if (k === 'y') (e.preventDefault(), store.redo());
        return;
      }
      if (e.altKey) return;
      const tool = TOOLS.find((t) => t.key === k);
      if (tool) setPaint({ tool: tool.id });
      else if (k >= '1' && k <= '4') setPaint({ layer: +k - 1 });
      else if (k === '+' || k === '=') view.current?.zoom(1);
      else if (k === '-') view.current?.zoom(-1);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [busy, setPaint]);

  const choose = (x: Tile | Stamp) => {
    const keep = ['brush', 'rect', 'fill'].includes(paint.tool);
    setPaint({ ...('tiles' in x ? holdStamp(x) : holdTile(x)), tool: keep ? paint.tool : 'brush' });
  };

  return (
    <div className="editor">
      <header className="bar">
        <button className="flat" onClick={() => s.close()} aria-label="All projects">
          <Icon name="back" />
        </button>
        <button className="where" onClick={() => setPanel('maps')} aria-label={`Map: ${s.map!.name}. Change map`}>
          <strong>{s.map!.name}</strong>
          <Icon name="down" />
        </button>
        <SaveStatus />
        <button className="flat" onClick={() => s.undo()} disabled={!s.canUndo()} aria-label="Undo">
          <Icon name="undo" />
        </button>
        <button className="flat" onClick={() => s.redo()} disabled={!s.canRedo()} aria-label="Redo">
          <Icon name="redo" />
        </button>
        <button className="flat" onClick={() => setPanel('menu')} aria-label="More">
          <Icon name="more" />
        </button>
        <button
          className="play"
          onClick={() => {
            s.playing = true;
            s.emit();
          }}
        >
          <Icon name="play" /> Play
        </button>
      </header>

      <nav className="tools" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            aria-pressed={paint.tool === t.id}
            title={`${t.label} (${t.key.toUpperCase()})`}
            onClick={() => setPaint({ tool: t.id })}
          >
            <Icon name={t.icon} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      <div className="stage">
        <MapCanvas ref={view} paint={paint} setPaint={setPaint} />
        <div className="save-pill">
          <SaveStatus />
        </div>
        <div className="zoom">
          <button onClick={() => view.current?.zoom(1)} aria-label="Zoom in">
            <Icon name="zoomIn" />
          </button>
          <button onClick={() => view.current?.zoom(-1)} aria-label="Zoom out">
            <Icon name="zoomOut" />
          </button>
        </div>
      </div>

      <Options paint={paint} setPaint={setPaint} />
      <Palette held={paint.held} onChoose={choose} onImport={() => setPanel('import')} onLibrary={() => setPanel('library')} />

      {panel === 'maps' && <MapsDialog onClose={() => setPanel(undefined)} />}
      {panel === 'library' && <Library onClose={() => setPanel(undefined)} onImport={() => setPanel('import')} />}
      {panel === 'import' && (
        <Importer
          onClose={() => setPanel(undefined)}
          onAdded={(x) => {
            setPanel(undefined);
            if (x) choose(x);
          }}
        />
      )}
      {panel === 'menu' && (
        <Dialog title={p.name} onClose={() => setPanel(undefined)}>
          <div className="menu">
            <button onClick={() => setPanel('import')}>Import sprites</button>
            <button onClick={() => setPanel('library')}>Sprite library and hero</button>
            <button onClick={() => setPanel('maps')}>Maps and sizes</button>
            <button onClick={() => void downloadBackup(p)}>Download a backup</button>
          </div>
          <p className="hint">
            On a phone, use two fingers to move and zoom. With a mouse, scroll to zoom, hold Space and drag to move, and
            right-click to pick up a tile.
          </p>
        </Dialog>
      )}
      {s.playing && <Play />}
    </div>
  );
}

/** The row of choices that belong to the current tool. */
function Options({ paint, setPaint }: { paint: Paint; setPaint: (p: Partial<Paint>) => void }) {
  const { tool } = paint;
  const layers = ['brush', 'rect', 'fill'].includes(tool) || (tool === 'erase' && !paint.eraseTop);
  return (
    <div className="options">
      {tool === 'erase' && (
        <div className="seg" role="group" aria-label="What to erase">
          <button aria-pressed={paint.eraseTop} onClick={() => setPaint({ eraseTop: true })}>
            Top piece
          </button>
          <button aria-pressed={!paint.eraseTop} onClick={() => setPaint({ eraseTop: false })}>
            One layer
          </button>
        </div>
      )}
      {layers && (
        <div className="seg" role="group" aria-label="Layer">
          {LAYERS.map((l, i) => (
            <button key={l} aria-pressed={paint.layer === i} onClick={() => setPaint({ layer: i })}>
              {l}
            </button>
          ))}
        </div>
      )}
      {layers && (
        <button className="chip" aria-pressed={paint.dim} onClick={() => setPaint({ dim: !paint.dim })}>
          Fade other layers
        </button>
      )}
      {tool === 'walk' && (
        <div className="seg" role="group" aria-label="What to paint">
          {WALKS.map((w, i) => (
            <button key={w} className={`walk-${w}`} aria-pressed={paint.walk === i} onClick={() => setPaint({ walk: i })}>
              {WALK_LABEL[w]}
            </button>
          ))}
        </div>
      )}
      {tool === 'pick' && <p>Tap the map to pick up the tile that's there.</p>}
      {tool === 'start' && <p>Tap where the player starts.</p>}
      {tool === 'hand' && <p>Drag to move the map.</p>}
    </div>
  );
}
