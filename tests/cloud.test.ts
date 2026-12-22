import { beforeEach, describe, expect, it } from 'vitest';
import { Cloud } from '../src/cloud';
import type { Db, Host, Snap } from '../src/cloud';
import type { Entry } from '../src/local';
import { newMap } from '../src/model';
import type { Project } from '../src/model';

/** A tiny in-memory stand-in for the host's document store. */
class FakeDb implements Db {
  docs = new Map<string, any>();
  subs: { path: string; next: (s: any) => void }[] = [];
  writes: string[] = [];
  offline = false;
  private snap = (path: string): Snap => {
    const d = this.docs.get(path);
    return { id: path.split('/').pop()!, exists: !!d, data: () => structuredClone(d), metadata: { fromCache: false } };
  };
  private tell() {
    for (const s of this.subs) {
      const depth = s.path.split('/').length + 1;
      const docs = [...this.docs.keys()].filter((k) => k.startsWith(`${s.path}/`) && k.split('/').length === depth).map(this.snap);
      queueMicrotask(() => s.next({ docs, metadata: { fromCache: false } }));
    }
  }
  private check() {
    if (this.offline) throw { code: 'unavailable' };
  }
  leases = new Map<string, string>();
  doc = (path: string) => ({
    acquire: async ({ holder }: { holder: string }) => {
      this.check();
      const held = this.leases.get(path);
      if (held && held !== holder) return { acquired: false };
      this.leases.set(path, holder);
      setTimeout(() => this.leases.delete(path), 5);
      return { acquired: true };
    },
    get: async () => (this.check(), this.snap(path)),
    set: async (d: object) => {
      this.check();
      this.writes.push(path);
      this.docs.set(path, structuredClone(d));
      this.tell();
    },
    delete: async () => {
      this.check();
      this.docs.delete(path);
      this.tell();
    },
  });
  collection = (path: string) => ({
    onSnapshot: (next: (s: any) => void) => {
      this.subs.push({ path, next });
      this.tell();
      return () => {};
    },
  });
}

class Device implements Host {
  map = new Map<string, Entry>();
  count = new Map<string, number>();
  last = '';
  cloud: Cloud;
  constructor(db: Db) {
    this.cloud = new Cloud(db, 'me', this);
  }
  entries = () => [...this.map.values()];
  edits = (id: string) => this.count.get(id) ?? 0;
  synced = async (id: string, rev: number, clean: boolean) => {
    const e = this.map.get(id)!;
    e.base = rev;
    if (clean) e.dirty = false;
  };
  receive = async (project: Project, base: number) => void this.map.set(project.id, { id: project.id, project, base, dirty: false });
  fork = async (id: string, newId: string) => {
    const project = { ...structuredClone(this.map.get(id)!.project), id: newId };
    this.map.set(newId, { id: newId, project, base: 0, dirty: true });
  };
  forget = async (id: string) => void this.map.delete(id);
  status = (s: string) => void (this.last = s);
  edit(id: string, name: string) {
    const e = this.map.get(id)!;
    e.project.name = name;
    e.dirty = true;
    this.count.set(id, this.edits(id) + 1);
  }
  names = () => this.entries().map((e) => e.project.name).sort();
}

const settle = () => new Promise((r) => setTimeout(r, 30));
const project = (): Project => ({ id: 'p1', name: 'One', created: 0, updated: 0, nextTile: 1, tiles: [], stamps: [], characters: [], monsters: [], maps: [newMap('A', 8, 8), newMap('B', 8, 8)], start: { map: '', x: 0, y: 0 }, hero: '' });

describe('syncing two devices', () => {
  let db: FakeDb, phone: Device, computer: Device;
  beforeEach(async () => {
    db = new FakeDb();
    phone = new Device(db);
    computer = new Device(db);
    computer.map.set('p1', { id: 'p1', project: project(), base: 0, dirty: true });
    await settle();
    await computer.cloud.sync();
    await settle();
  });

  it('copies a project across and settles', () => {
    expect(phone.names()).toEqual(['One']);
    expect(phone.map.get('p1')!.project.maps).toHaveLength(2);
    expect([phone.last, computer.last]).toEqual(['synced', 'synced']);
    expect(computer.map.get('p1')!.dirty).toBe(false);
  });

  it('uploads only what changed and tidies up old pieces', async () => {
    const before = [...db.docs.keys()].length;
    db.writes = [];
    phone.map.get('p1')!.project.maps[0].layers[0][3] = 9;
    phone.edit('p1', 'One');
    await phone.cloud.sync();
    await settle();
    expect(db.writes).toHaveLength(2 + (phone.map.get('p1')!.project.start.map ? 1 : 0));
    expect([...db.docs.keys()]).toHaveLength(before);
    expect(computer.map.get('p1')!.project.maps[0].layers[0][3]).toBe(9);
  });

  it('keeps both versions when both devices changed the same project', async () => {
    db.offline = true;
    phone.edit('p1', 'Phone version');
    computer.edit('p1', 'Computer version');
    db.offline = false;
    await computer.cloud.sync();
    await settle();
    await phone.cloud.sync();
    await settle();
    await computer.cloud.sync();
    await settle();
    expect(phone.names()).toEqual(['Computer version', 'Phone version']);
    expect(computer.names()).toEqual(['Computer version', 'Phone version']);
  });

  it('keeps changes made during an upload marked as unsynced, then sends them', async () => {
    phone.edit('p1', 'First');
    const going = phone.cloud.sync();
    phone.edit('p1', 'Second');
    await going;
    await settle();
    expect(computer.names()).toEqual(['Second']);
    expect(phone.map.get('p1')!.dirty).toBe(false);
  });

  it('says so while offline', async () => {
    db.offline = true;
    phone.edit('p1', 'Later');
    await phone.cloud.sync();
    expect(phone.last).toBe('waiting');
    expect(phone.map.get('p1')!.dirty).toBe(true);
  });

  it('deletes everywhere, but not work another device has not synced', async () => {
    db.offline = true;
    phone.edit('p1', 'Unsynced');
    db.offline = false;
    await computer.cloud.erase('p1');
    await computer.forget('p1');
    await settle();
    expect(phone.names()).toEqual(['Unsynced']);
    expect(phone.map.has('p1')).toBe(false);
  });
});
