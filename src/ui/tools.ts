/** What the painter is currently holding and doing. Lives outside React so strokes stay fast. */
import type { Stamp, Tile } from '../model';
import type { Held } from '../rules';
import type { IconName } from './bits';

export type Tool = 'brush' | 'rect' | 'fill' | 'erase' | 'pick' | 'walk' | 'start' | 'hand';

export const TOOLS: { id: Tool; label: string; key: string; icon: IconName }[] = [
  { id: 'brush', label: 'Paint', key: 'b', icon: 'brush' },
  { id: 'rect', label: 'Box', key: 'r', icon: 'rect' },
  { id: 'fill', label: 'Fill', key: 'f', icon: 'fill' },
  { id: 'erase', label: 'Erase', key: 'e', icon: 'erase' },
  { id: 'pick', label: 'Pick', key: 'i', icon: 'pick' },
  { id: 'walk', label: 'Walls', key: 'w', icon: 'walk' },
  { id: 'start', label: 'Start', key: 's', icon: 'start' },
  { id: 'hand', label: 'Move', key: 'h', icon: 'hand' },
];

export interface Paint {
  tool: Tool;
  held: Held;
  layer: number;
  /** Index into WALKS; what the Walls tool paints. */
  walk: number;
  /** Erase whatever is on top, instead of only the chosen layer. */
  eraseTop: boolean;
  dim: boolean;
}

export const isHeld = (h: Held, x: Tile | Stamp) =>
  'tile' in h ? h.tile === x.id : h.stamp.id === x.id;

export const holdTile = (t: Tile): Pick<Paint, 'held' | 'layer'> => ({ held: { tile: t.id }, layer: t.layer });
export const holdStamp = (s: Stamp): Pick<Paint, 'held' | 'layer'> => ({ held: { stamp: s }, layer: s.layer });
