import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {ProcessOverlayProvider} from './contexts/ProcessOverlayContext.tsx';
import {isMobileApp} from './utils/api.ts';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason: any = event.reason;
    const msg = String(reason?.message || reason || '').toLowerCase();
    if (
      reason?.status === 429 ||
      reason?.isRateLimited === true ||
      msg.includes('rate exceeded') ||
      msg.includes('too many requests')
    ) {
      event.preventDefault();
      console.warn('[App] Permintaan dibatasi sesaat (429), dicegah agar tidak memutus tampilan:', reason?.message || reason);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ProcessOverlayProvider>
      <App />
    </ProcessOverlayProvider>
  </ErrorBoundary>
);

const isLocalLoopbackHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '[::1]');

if (typeof window !== 'undefined' && isLocalLoopbackHost) {
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
  } catch {
    // ignore restricted storage/SW access
  }
  try {
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
  } catch {
    // ignore restricted cache access
  }
} else if (import.meta.env.PROD && typeof window !== 'undefined' && !isMobileApp()) {
  try {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        try {
          navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
        } catch {
          // ignore restricted SW access
        }
      });
    }
  } catch {
    // ignore restricted SW access
  }
}
