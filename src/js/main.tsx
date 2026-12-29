import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import '../css/styles.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const scheduleSW = () => {
    const start = () => {
      registerSW({ immediate: true });
    };
    const ric = (window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }).requestIdleCallback;
    if (typeof ric === 'function') {
      ric(start, { timeout: 3000 });
    } else {
      globalThis.setTimeout(start, 1500);
    }
  };
  if (document.readyState === 'complete') {
    scheduleSW();
  } else {
    window.addEventListener('load', scheduleSW, { once: true });
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary variant="page" sectionTitle="Result Studio">
      <App />
    </ErrorBoundary>
  );
}
