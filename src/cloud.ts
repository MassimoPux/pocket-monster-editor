/**
 * Keeps projects in step between a person's devices, using the storage of the page's host.
 *
 * Each project has a head document that lists its pieces by hash. Pieces are written once and never
 * changed, and the head is written last, so another device never sees half a save.
 */
import { fromParts, toParts, uid } from './model';
import type { Project } from './model';
import type { Entry } from './local';

export interface Snap {
  id: string;
  exists: boolean;
  data(): any;
  metadata: { fromCache: boolean };
}
export interface Doc {
  get(): Promise<Snap>;
  set(d: object): Promise<void>;
  delete(): Promise<void>;
  /** A short lease that only one holder has at a time. It runs out by itself. */
  acquire(o: { holder: string; ttlMs: number }): Promise<{ acquired: boolean }>;
}
export interface Db {
  doc(path: string): Doc;
  collection(path: string): {
    onSnapshot(next: (s: { docs: Snap[]; metadata: { fromCache: boolean } }) => void, error: (e: unknown) => void): () => void;
  };
}

interface Head {
  name: string;
  rev: number;
  parts: string[];
  updated: number;
  deleted?: boolean;
}

/** What the sync needs from the app. */
export interface Host {
  entries(): Entry[];
  /** Counts edits, so changes made while uploading are not marked as synced. */
  edits(id: string): number;
  synced(id: string, rev: number, clean: boolean): Promise<void>;
  /** Replaces or adds a project that came from another device. */
  receive(p: Project, rev: number): Promise<void>;
  /** Moves this device's changes to a new project, because another device changed the same one. */
  fork(id: string, newId: string): Promise<void>;
  forget(id: string): Promise<void>;
  status(s: CloudStatus, detail?: string): void;
}

export type CloudStatus = 'connecting' | 'off' | 'syncing' | 'synced' | 'waiting';

const LIMIT = 240_000;

async function hash(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d).subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Runs `act` over items a few at a time. */
async function each<T, R>(items: T[], act: (x: T) => Promise<R>, lanes = 4): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await act(items[i]);
      }
    }),
  );
  return out;
}

export class Cloud {
  private heads = new Map<string, Head>();
  private ready = false;
  private running?: Promise<void>;
  private again = false;
  private retry?: ReturnType<typeof setTimeout>;
  private wait = 4000;
  private readonly me = uid();

  constructor(
    private db: Db,
    private user: string,
    private host: Host,
  ) {
    db.collection(this.root).onSnapshot(
      (s) => {
        if (s.metadata.fromCache) return;
        this.heads = new Map(s.docs.map((d) => [d.id, d.data() as Head]));
        this.ready = true;
        void this.sync();
      },
      () => host.status('off'),
    );
  }

  private get root() {
    return `data/users/${this.user}`;
  }
  private head(id: string) {
    return this.db.doc(`${this.root}/${id}`);
  }
  private part(id: string, h: string) {
    return this.db.doc(`${this.root}/${id}/parts/${h}`);
  }

  /** Brings every project up to date. Calls made while it runs cause one more pass afterwards. */
  sync(): Promise<void> {
    if (!this.ready) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => (this.running = undefined));
    return this.running;
  }

  private async loop() {
    clearTimeout(this.retry);
    try {
      do {
        this.again = false;
        await this.pass();
      } while (this.again);
      this.wait = 4000;
      this.host.status('synced');
    } catch (e) {
      const code = (e as { code?: string })?.code;
      const full = code === 'quota_exceeded';
      this.host.status('waiting', full ? 'Sync storage is full.' : e instanceof TooBig ? e.message : undefined);
      this.retry = setTimeout(() => void this.sync(), this.wait);
      this.wait = Math.min(this.wait * 2, 120_000);
    }
  }

  private async pass() {
    for (const [id, head] of [...this.heads]) {
      const mine = this.host.entries().find((e) => e.id === id);
      if (head.deleted) {
        if (mine?.dirty) await this.host.fork(id, uid());
        if (mine) await this.host.forget(id);
      } else if (!mine || head.rev > mine.base) {
        this.host.status('syncing');
        const project = await this.pull(id, head);
        // Look again: the project may have been edited here while it was downloading.
        if (this.host.entries().find((e) => e.id === id)?.dirty) await this.host.fork(id, uid());
        await this.host.receive(project, head.rev);
      }
    }
    for (const e of this.host.entries()) {
      if (e.dirty || !this.heads.has(e.id)) {
        this.host.status('syncing');
        await this.push(e);
      }
    }
  }

  private async pull(id: string, head: Head): Promise<Project> {
    const parts = await each(head.parts, async (h) => {
      const s = await this.part(id, h).get();
      if (!s.exists) throw new Error('A piece is missing; the project is being saved elsewhere.');
      return s.data().j as string;
    });
    return fromParts(parts);
  }

  private async push(e: Entry) {
    const edits = this.host.edits(e.id);
    const texts = toParts(e.project);
    const { name, updated } = e.project;
    const big = texts.find((t) => t.length > LIMIT);
    if (big) throw new TooBig(`One sprite in "${name}" is too large to sync.`);
    const parts = await each(texts, hash);
    const old = this.heads.get(e.id);
    const have = new Set(old?.parts);
    await each(
      texts.map((j, i) => ({ j, h: parts[i] })).filter((x) => !have.has(x.h)),
      ({ j, h }) => this.part(e.id, h).set({ j }),
    );
    // Checking the head and writing it are two steps, so only one device may be between them.
    await this.lock(e.id);
    const now = await this.head(e.id).get();
    const live = now.exists ? (now.data() as Head) : undefined;
    if ((live?.rev ?? 0) !== (old?.rev ?? 0)) {
      // Another device saved first. The next pass sorts it out.
      this.heads.set(e.id, live!);
      this.again = true;
      return;
    }
    const head: Head = { name, updated, parts, rev: (old?.rev ?? 0) + 1 };
    await this.head(e.id).set(head);
    this.heads.set(e.id, head);
    const clean = this.host.edits(e.id) === edits;
    await this.host.synced(e.id, head.rev, clean);
    const keep = new Set(parts);
    await each([...have].filter((h) => !keep.has(h)), (h) => this.part(e.id, h).delete().catch(() => {}));
  }

  private async lock(id: string) {
    const lease = await this.db.doc(`${this.root}/${id}/locks/save`).acquire({ holder: this.me, ttlMs: 5000 });
    if (!lease.acquired) throw new Error('Another device is saving this project right now.');
  }

  /** Deletes a project everywhere. A small marker stays so other devices delete theirs too. */
  async erase(id: string) {
    const old = this.heads.get(id);
    if (!old) return;
    const head: Head = { name: old.name, updated: Date.now(), parts: [], rev: old.rev + 1, deleted: true };
    await this.head(id).set(head);
    this.heads.set(id, head);
    await each(old.parts, (h) => this.part(id, h).delete().catch(() => {}));
  }
}

class TooBig extends Error {}
