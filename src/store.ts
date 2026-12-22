/** The app's state. Projects are edited in place; `touch` marks a change and schedules the saves. */
import { useSyncExternalStore } from 'react';
import { Cloud } from './cloud';
import type { CloudStatus, Db } from './cloud';
import { Atlas } from './images';
import * as local from './local';
import type { Entry } from './local';
import { cloneMap, cloneProject, uid } from './model';
import type { GameMap, Project } from './model';
import type { TileLookup } from './rules';

declare global {
  interface Window {
    claude?: { use(name: string): Promise<any> };
  }
}

interface History {
  past: GameMap[];
  future: GameMap[];
}

const UNDO_LIMIT = 60;

class Store {
  loaded = false;
  openId?: string;
  mapId = '';
  playing = false;
  localOk = true;
  cloudStatus: CloudStatus = 'connecting';
  cloudDetail?: string;
  notice?: { text: string; id: number };
  /** Rises when the open map was replaced or repainted outside the canvas. */
  mapVersion = 0;

  private entryMap = new Map<string, Entry>();
  private editCount = new Map<string, number>();
  private atlases = new Map<string, Atlas>();
  private histories = new Map<string, History>();
  private listeners = new Set<() => void>();
  private version = 0;
  private cloud?: Cloud;
  private unsaved = new Set<string>();
  private saveTimer?: ReturnType<typeof setTimeout>;
  private syncTimer?: ReturnType<typeof setTimeout>;

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  snapshot = () => this.version;
  emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  /* ---------- start-up ---------- */

  async start() {
    try {
      for (const e of await local.loadAll()) this.entryMap.set(e.id, e);
    } catch {
      this.localOk = false;
    }
    navigator.storage?.persist?.().catch(() => {});
    const last = recall();
    if (last && this.entryMap.has(last.id)) await this.open(last.id, last.map);
    this.loaded = true;
    this.emit();
    addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') return;
      void this.flush().then(() => this.cloud?.sync());
    });
    addEventListener('pagehide', () => void this.flush());
    await this.connect();
  }

  private async connect() {
    try {
      const claude = window.claude;
      const [db, user] = claude ? await Promise.all([claude.use('db'), claude.use('user')]) : [];
      const id: string | null = user ? await user.id() : null;
      if (db && id) {
        this.cloud = new Cloud(db as Db, id, this);
        return;
      }
    } catch {
      /* Falls through to saving on this device only. */
    }
    this.status('off');
  }

  /* ---------- reading ---------- */

  list(): Project[] {
    return [...this.entryMap.values()].map((e) => e.project).sort((a, b) => b.updated - a.updated);
  }
  get project(): Project | undefined {
    return this.openId ? this.entryMap.get(this.openId)?.project : undefined;
  }
  get map(): GameMap | undefined {
    return this.project?.maps.find((m) => m.id === this.mapId) ?? this.project?.maps[0];
  }
  get atlas(): Atlas {
    return this.atlases.get(this.openId!)!;
  }
  private lookupFor?: { tiles: unknown; size: number; map: TileLookup };
  get tiles(): TileLookup {
    const t = this.project!.tiles;
    if (this.lookupFor?.tiles !== t || this.lookupFor.size !== t.length) {
      this.lookupFor = { tiles: t, size: t.length, map: new Map(t.map((x) => [x.id, x])) };
    }
    return this.lookupFor.map;
  }
  async atlasOf(p: Project): Promise<Atlas> {
    let a = this.atlases.get(p.id);
    if (!a) this.atlases.set(p.id, (a = await Atlas.of(p)));
    return a;
  }

  /* ---------- changing ---------- */

  async open(id: string, map?: string) {
    const p = this.entryMap.get(id)!.project;
    await this.atlasOf(p);
    this.openId = id;
    this.show(p.maps.find((m) => m.id === map)?.id ?? p.start.map);
  }
  close() {
    this.openId = undefined;
    this.playing = false;
    remember();
    this.emit();
    void this.flush();
  }
  show(map: string) {
    this.mapId = map;
    this.mapVersion++;
    remember(this.openId, map);
    this.emit();
  }

  touch(p = this.project!) {
    p.updated = Date.now();
    const e = this.entryMap.get(p.id)!;
    e.dirty = true;
    this.editCount.set(p.id, this.edits(p.id) + 1);
    this.unsaved.add(p.id);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 500);
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.cloud?.sync(), 3000);
    this.emit();
  }

  async add(p: Project) {
    this.entryMap.set(p.id, { id: p.id, project: p, base: 0, dirty: true });
    this.touch(p);
    await this.flush();
  }

  async copyOf(p: Project, name: string) {
    await this.add({ ...cloneProject(p), id: uid(), name, created: Date.now() });
  }

  async erase(id: string) {
    await this.cloud?.erase(id);
    await this.forget(id);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    const ids = [...this.unsaved];
    this.unsaved.clear();
    try {
      for (const id of ids) {
        const e = this.entryMap.get(id);
        if (e) await local.save(e);
      }
      if (ids.length) this.localOk = true;
    } catch {
      this.localOk = false;
      ids.forEach((id) => this.unsaved.add(id));
    }
    this.emit();
  }
  get saving() {
    return this.unsaved.size > 0;
  }

  say(text: string) {
    const id = Date.now();
    this.notice = { text, id };
    this.emit();
    setTimeout(() => {
      if (this.notice?.id !== id) return;
      this.notice = undefined;
      this.emit();
    }, 4500);
  }

  /* ---------- undo ---------- */

  private history(id: string): History {
    let h = this.histories.get(id);
    if (!h) this.histories.set(id, (h = { past: [], future: [] }));
    return h;
  }
  /** Call with a copy of the map from before a change. */
  record(before: GameMap) {
    const h = this.history(before.id);
    h.past.push(before);
    if (h.past.length > UNDO_LIMIT) h.past.shift();
    h.future = [];
  }
  canUndo() {
    return !!this.map && this.history(this.map.id).past.length > 0;
  }
  canRedo() {
    return !!this.map && this.history(this.map.id).future.length > 0;
  }
  undo() {
    if (this.map) this.travel(this.history(this.map.id).past, this.history(this.map.id).future);
  }
  redo() {
    if (this.map) this.travel(this.history(this.map.id).future, this.history(this.map.id).past);
  }
  private travel(from: GameMap[], to: GameMap[]) {
    const m = from.pop();
    if (!m) return;
    to.push(cloneMap(this.map!));
    this.replaceMap({ ...m, name: this.map!.name });
  }
  replaceMap(m: GameMap) {
    const p = this.project!;
    p.maps[p.maps.findIndex((x) => x.id === m.id)] = m;
    if (p.start.map === m.id) {
      p.start.x = Math.min(p.start.x, m.w - 1);
      p.start.y = Math.min(p.start.y, m.h - 1);
    }
    this.mapVersion++;
    this.touch();
  }
  /** Drops undo steps that could bring back deleted tiles. */
  forgetHistory() {
    this.histories.clear();
  }

  /* ---------- sync (see Host in cloud.ts) ---------- */

  entries = () => [...this.entryMap.values()];
  edits = (id: string) => this.editCount.get(id) ?? 0;
  status = (s: CloudStatus, detail?: string) => {
    this.cloudStatus = s;
    this.cloudDetail = detail;
    this.emit();
  };
  synced = async (id: string, rev: number, clean: boolean) => {
    const e = this.entryMap.get(id);
    if (!e) return;
    e.base = rev;
    if (clean) e.dirty = false;
    this.unsaved.add(id);
    await this.flush();
  };
  receive = async (project: Project, rev: number) => {
    const known = this.entryMap.has(project.id);
    const atlas = await Atlas.of(project);
    this.atlases.set(project.id, atlas);
    this.entryMap.set(project.id, { id: project.id, project, base: rev, dirty: false });
    this.histories.clear();
    if (this.openId === project.id) {
      if (!project.maps.some((m) => m.id === this.mapId)) this.mapId = project.maps[0].id;
      this.mapVersion++;
      if (known) this.say('Updated with changes from your other device.');
    }
    this.unsaved.add(project.id);
    await this.flush();
  };
  fork = async (id: string, newId: string) => {
    const e = this.entryMap.get(id)!;
    const copy = cloneProject(e.project);
    copy.id = newId;
    copy.name = `${copy.name} (copy from this device)`;
    this.entryMap.set(newId, { id: newId, project: copy, base: 0, dirty: true });
    this.atlases.set(newId, this.atlases.get(id) ?? (await Atlas.of(copy)));
    if (this.openId === id) {
      this.openId = newId;
      remember(newId, this.mapId);
    }
    this.unsaved.add(newId);
    await this.flush();
    this.say('Changed on two devices at once, so both versions were kept.');
  };
  forget = async (id: string) => {
    this.entryMap.delete(id);
    this.unsaved.delete(id);
    this.atlases.delete(id);
    if (this.openId === id) this.close();
    await local.remove(id).catch(() => {});
    this.emit();
  };
}

const KEY = 'monster-editor-open';
function remember(id?: string, map?: string) {
  try {
    if (id) localStorage.setItem(KEY, JSON.stringify({ id, map }));
    else localStorage.removeItem(KEY);
  } catch {
    /* Only a convenience. */
  }
}
function recall(): { id: string; map: string } | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export const store = new Store();

/** Re-renders the component whenever anything in the store changes. */
export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.snapshot);
  return store;
}
