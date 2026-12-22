import { createRoot } from 'react-dom/client';
import { store } from './store';
import './style.css';
import { App } from './ui/App';
import { Guard } from './ui/Guard';

createRoot(document.getElementById('root')!).render(
  <Guard>
    <App />
  </Guard>,
);
void store.start();

// On its own website the editor also opens without a connection. Inside Claude there is nothing to do.
if (!window.claude && import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});
