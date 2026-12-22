/** Small shared pieces: icons, dialogs, thumbnails, the save status. */
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Atlas } from '../images';
import { TILE } from '../model';
import type { Stamp } from '../model';
import { useStore } from '../store';

const PATHS = {
  brush: 'M4 20c3 0 5-1 5-4l9-11 2 2-11 9c0 3-2 4-5 4z',
  rect: 'M4 6h16v12H4zM8 10h8v4H8z',
  fill: 'M5 12l7-7 7 7-7 7zM12 5L9 2M20 15c2 3 2 5 0 5s-2-2 0-5z',
  erase: 'M4 15l9-9 6 6-7 7H8zM9 10l6 6M12 19h8',
  pick: 'M4 20l1-4 8-8 3 3-8 8zM12 7l5 5M15 6l2-2 3 3-2 2',
  walk: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 8l8 8M16 8l-8 8',
  start: 'M6 21V4M6 4h12l-3 4 3 4H6',
  hand: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  undo: 'M9 5L4 10l5 5M4 10h10a6 6 0 0 1 0 10h-3',
  redo: 'M15 5l5 5-5 5M20 10H10a6 6 0 0 0 0 10h3',
  play: 'M7 4l13 8-13 8z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M14 5l-7 7 7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  zoomIn: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5M8 11h6M11 8v6',
  zoomOut: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5M8 11h6',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  dim: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className={`icon icon-${name}`}>
    <path d={PATHS[name]} />
  </svg>
);

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (d.showModal) {
      d.showModal();
      return () => d.close();
    }
    // Before iOS 15.4 there are no built-in dialogs; the stylesheet turns this into one.
    d.setAttribute('open', '');
    d.classList.add('basic');
    return undefined;
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : undefined}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog">
        <header>
          <h2>{title}</h2>
          <button className="flat" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => void; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="actions">
        <button onClick={onClose}>Cancel</button>
        <button
          className="danger"
          onClick={() => {
            onClose();
            onYes();
          }}
        >
          {action}
        </button>
      </div>
    </Dialog>
  );
}

export const StampPicture = ({ stamp, atlas }: { stamp: Stamp; atlas: Atlas }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current!.getContext('2d')!;
    g.clearRect(0, 0, stamp.cols * TILE, stamp.rows * TILE);
    stamp.tiles.forEach((id, i) => atlas.draw(g, id, (i % stamp.cols) * TILE, Math.floor(i / stamp.cols) * TILE));
  }, [stamp, atlas]);
  return <canvas ref={ref} width={stamp.cols * TILE} height={stamp.rows * TILE} />;
};

/** Says where the work is saved, in words. */
export function SaveStatus() {
  const s = useStore();
  let text = 'Synced';
  let bad = false;
  if (!s.localOk) {
    text = 'Not saved: this browser is blocking storage. Download a backup.';
    bad = s.cloudStatus !== 'synced';
    if (!bad) text = 'Synced';
  } else if (s.saving) text = 'Saving…';
  else if (s.cloudStatus === 'syncing') text = 'Syncing…';
  else if (s.cloudStatus === 'waiting') {
    text = s.cloudDetail ? `Saved on this device only. ${s.cloudDetail}` : 'Saved here, waiting to sync';
    bad = !!s.cloudDetail;
  } else if (s.cloudStatus === 'off' || s.cloudStatus === 'connecting') text = 'Saved on this device';
  else if (s.project && s.entries().find((e) => e.id === s.openId)?.dirty) text = 'Saved here, syncing soon';
  return (
    <span className={`save ${bad ? 'bad' : ''}`} role="status">
      {text}
    </span>
  );
}
