import { useStore } from '../store';
import { Editor } from './Editor';
import { Home } from './Home';

export function App() {
  const s = useStore();
  if (!s.loaded) return <p className="boot">Opening the editor…</p>;
  return (
    <>
      {s.project ? <Editor key={s.openId} /> : <Home />}
      {s.notice && (
        <div className="notice" role="status">
          {s.notice.text}
        </div>
      )}
    </>
  );
}
