import { useEffect, useRef, useState } from 'react';
import { downloadBackup, restoreBackup } from '../files';
import type { Project } from '../model';
import { mapPicture, starterProject } from '../starter';
import { store, useStore } from '../store';
import { Confirm, Dialog, Icon, SaveStatus } from './bits';

export function Home() {
  const s = useStore();
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<Project>();
  const [erasing, setErasing] = useState<Project>();
  const file = useRef<HTMLInputElement>(null);
  const list = s.list();
  return (
    <main className="home">
      <header className="masthead">
        <h1>Pocket monster editor</h1>
        <p>Paint a world on a 16 × 16 grid, then walk around in it.</p>
        <div className="actions">
          <button className="primary" onClick={() => setCreating(true)}>
            <Icon name="plus" /> New project
          </button>
          <button onClick={() => file.current!.click()}>Restore a backup</button>
          <input
            ref={file}
            id="restore-file"
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void restoreBackup(f);
            }}
          />
        </div>
      </header>
      <section className="projects">
        {list.length ? (
          <>
            <div className="projects-head">
              <h2>Your projects</h2>
              <SaveStatus />
            </div>
            <ul>
              {list.map((p) => (
                <li key={p.id}>
                  <button className="open" onClick={() => void s.open(p.id)}>
                    <Thumb project={p} />
                    <strong>{p.name}</strong>
                    <span>
                      {p.maps.length} {p.maps.length === 1 ? 'map' : 'maps'}, changed{' '}
                      {new Date(p.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </span>
                  </button>
                  <button className="flat" aria-label={`Options for ${p.name}`} onClick={() => setMenu(p)}>
                    <Icon name="more" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Welcome connecting={s.cloudStatus === 'connecting' || s.cloudStatus === 'syncing'} />
        )}
      </section>
      {creating && <NewProject onClose={() => setCreating(false)} />}
      {menu && (
        <ProjectMenu
          project={menu}
          onClose={() => setMenu(undefined)}
          onErase={() => {
            setErasing(menu);
            setMenu(undefined);
          }}
        />
      )}
      {erasing && (
        <Confirm
          title={`Delete "${erasing.name}"?`}
          text="Its maps and sprites are deleted from all your devices. This can't be undone, so download a backup first if you might want it."
          action="Delete project"
          onYes={() =>
            void store.erase(erasing.id).catch(() => store.say("It couldn't be deleted while offline. Please try again."))
          }
          onClose={() => setErasing(undefined)}
        />
      )}
    </main>
  );
}

function Welcome({ connecting }: { connecting: boolean }) {
  const [sample, setSample] = useState<Project>();
  useEffect(() => {
    void starterProject('Sample', true).then(setSample);
  }, []);
  return (
    <div className="welcome">
      {sample && <Thumb project={sample} />}
      <p>{connecting ? 'Looking for projects from your other devices…' : 'Your projects will appear here. This sample town comes with your first one.'}</p>
    </div>
  );
}

function Thumb({ project }: { project: Project }) {
  const box = useRef<HTMLSpanElement>(null);
  const stamp = project.updated;
  useEffect(() => {
    let live = true;
    void store.atlasOf(project).then((atlas) => {
      if (!live) return;
      box.current!.replaceChildren(mapPicture(project, project.start.map, (g, id, x, y) => atlas.draw(g, id, x, y)));
    });
    return () => void (live = false);
  }, [project, stamp]);
  return <span className="thumb" ref={box} />;
}

function NewProject({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('My monster game');
  const [sample, setSample] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="New project" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const p = await starterProject(name.trim() || 'My monster game', sample);
            await store.add(p);
            onClose();
            await store.open(p.id);
          } catch {
            setBusy(false);
            store.say('The placeholder sprites could not be loaded. Check your connection and try again.');
          }
        }}
      >
        <label>
          Name
          <input id="project-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <fieldset>
          <legend>First map</legend>
          <label className="check">
            <input type="radio" name="first" id="first-sample" checked={sample} onChange={() => setSample(true)} />A sample town to change
          </label>
          <label className="check">
            <input type="radio" name="first" id="first-blank" checked={!sample} onChange={() => setSample(false)} />
            An empty field of grass
          </label>
        </fieldset>
        <p className="hint">Both come with placeholder sprites. You can replace them with your own at any time.</p>
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Create project
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ProjectMenu({ project, onClose, onErase }: { project: Project; onClose: () => void; onErase: () => void }) {
  const [name, setName] = useState(project.name);
  const rename = () => {
    const next = name.trim();
    if (!next || next === project.name) return;
    project.name = next;
    store.touch(project);
  };
  const close = () => {
    rename();
    onClose();
  };
  return (
    <Dialog title="Project options" onClose={close}>
      <label>
        Name
        <input id="rename-project" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="menu">
        <button onClick={() => (rename(), void downloadBackup(project))}>Download a backup</button>
        <button
          onClick={() => {
            close();
            void store.copyOf(project, `${project.name} (copy)`);
          }}
        >
          Make a copy
        </button>
        <button className="danger" onClick={onErase}>
          Delete project
        </button>
      </div>
      <div className="actions">
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
