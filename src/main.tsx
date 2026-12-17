import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    (window as any).__NESSOUL_MOUNTED__ = true;
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  } catch (err) {
    (window as any).__NESSOUL_MOUNTED__ = false;
    const msg = err instanceof Error ? err.message : String(err);
    if (typeof (window as any).__NESSOUL_BOOT_ERROR__ === 'function') {
      (window as any).__NESSOUL_BOOT_ERROR__(msg);
    }
    throw err;
  }
}
