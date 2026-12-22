/** Backups: one file that holds a whole project. */
import { fromBackup, toBackup, uid } from './model';
import type { Project } from './model';
import { store } from './store';

export async function downloadBackup(p: Project) {
  const filename = `${p.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project'} backup.json`;
  const data = new Blob([toBackup(p)], { type: 'application/json' });
  if (window.claude) {
    const downloads = await window.claude.use('downloads').catch(() => null);
    if (!downloads) return store.say('Downloads are not available in this view. Open the editor in a browser.');
    try {
      await downloads.save({ filename, data });
      store.say('Backup saved.');
    } catch (e) {
      if ((e as { code?: string }).code !== 'declined') store.say('The backup could not be saved. Please try again.');
    }
    return;
  }
  // iPhones offer "Save to Files", AirDrop and so on; elsewhere the file simply downloads.
  const file = new File([data], filename, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function restoreBackup(file: File) {
  try {
    const p = fromBackup(await file.text());
    // Restoring never overwrites: if the project is still here, the backup comes in beside it.
    if (store.list().some((x) => x.id === p.id)) p.name = `${p.name} (restored)`;
    p.id = uid();
    await store.atlasOf(p);
    await store.add(p);
    store.say(`"${p.name}" was restored.`);
  } catch (e) {
    store.say(e instanceof Error ? e.message : 'That file could not be read.');
  }
}
