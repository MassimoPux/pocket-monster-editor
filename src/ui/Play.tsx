import { useEffect, useRef, useState } from 'react';
import type { startGame } from '../game/scene';
import type { Dir } from '../model';
import { store } from '../store';
import { Icon } from './bits';

const KEYS: Record<string, Dir> = {
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyW: 'up',
};

export function Play() {
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const controls = useRef<{ dir?: Dir; run: boolean }>({ run: false });
  const [run, setRun] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const stop = () => {
    store.playing = false;
    store.emit();
  };

  useEffect(() => {
    let game: Awaited<ReturnType<typeof startGame>> | undefined;
    let over = false;
    root.current!.focus();
    void (async () => {
      try {
        // The game engine is large, so it loads the first time you press Play.
        const { startGame } = await import('../game/scene');
        if (over) return;
        game = await startGame(box.current!, store.project!, store.atlas, store.tiles, controls.current);
        Object.assign(window, { __game: game });
        setState('ready');
      } catch (e) {
        console.error(e);
        if (!over) setState('failed');
      }
    })();

    const held: Dir[] = [];
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return stop();
      if (e.key === 'Shift') controls.current.run = true;
      const d = KEYS[e.code];
      if (!d) return;
      e.preventDefault();
      if (!held.includes(d)) held.push(d);
      controls.current.dir = held[held.length - 1];
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') controls.current.run = false;
      const d = KEYS[e.code];
      if (!d) return;
      held.splice(0, held.length, ...held.filter((x) => x !== d));
      controls.current.dir = held[held.length - 1];
    };
    const letGo = () => {
      held.length = 0;
      controls.current.dir = undefined;
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', letGo);
    return () => {
      over = true;
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', letGo);
      game?.stop();
    };
  }, []);

  return (
    <div className="playing" ref={root} tabIndex={-1} role="dialog" aria-label="Playing your game">
      <div className="screen" ref={box} />
      {state !== 'ready' && (
        <p className="play-note" role="status">
          {state === 'loading' ? 'Starting the game…' : "The game couldn't start. Go back and press Play again."}
        </p>
      )}
      <button className="stop" onClick={stop}>
        <Icon name="close" /> Back to editor
      </button>
      <Pad onDir={(d) => (controls.current.dir = d)} />
      <button
        className="run"
        aria-pressed={run}
        onClick={() => {
          controls.current.run = !run;
          setRun(!run);
        }}
      >
        Run
      </button>
      <p className="keys">Arrow keys or WASD to walk, Shift to run, Esc to stop</p>
    </div>
  );
}

/** A thumb pad: slide between directions without lifting. */
function Pad({ onDir }: { onDir: (d?: Dir) => void }) {
  const [now, setNow] = useState<Dir>();
  const aim = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2;
    const y = e.clientY - r.top - r.height / 2;
    if (Math.hypot(x, y) < 12) return;
    const d: Dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
    setNow(d);
    onDir(d);
  };
  const end = () => {
    setNow(undefined);
    onDir(undefined);
  };
  return (
    <div
      className="pad"
      aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        aim(e);
      }}
      onPointerMove={(e) => e.buttons && aim(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      {(['up', 'left', 'right', 'down'] as const).map((d) => (
        <span key={d} className={`${d} ${now === d ? 'on' : ''}`}>
          <Icon name={d} />
        </span>
      ))}
    </div>
  );
}
