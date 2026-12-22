/** Projects saved in this browser (IndexedDB). */
import type { Project } from './model';

export interface Entry {
  id: string;
  project: Project;
  /** The synced revision this copy is based on. 0 means it was never synced. */
  base: number;
  /** True when this copy has changes that are not synced yet. */
  dirty: boolean;
}

const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('monster-editor', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('Storage is blocked'));
  });

/** Some iPhone versions never answer when storage is opened, so waiting has a limit. */
const inTime = <T,>(p: Promise<T>, ms = 4000) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('Storage did not answer')), ms))]);

let db: Promise<IDBDatabase> | undefined;

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  // A failed attempt is forgotten, so the next save tries again.
  db ??= inTime(open()).catch((e) => {
    db = undefined;
    throw e;
  });
  const d = await db;
  const done = new Promise<T>((ok, no) => {
    const tx = d.transaction('projects', mode);
    const r = act(tx.objectStore('projects'));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => no(tx.error ?? r.error);
  });
  return inTime(done, 10_000);
}

export const loadAll = () => run('readonly', (s) => s.getAll() as IDBRequest<Entry[]>);
export const save = (e: Entry) => run('readwrite', (s) => s.put(e));
export const remove = (id: string) => run('readwrite', (s) => s.delete(id));
