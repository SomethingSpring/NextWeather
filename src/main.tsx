import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

/** Last-resort boundary: a render crash shows a recoverable message
 *  instead of a white screen. Clearing saved site data fixes corrupt
 *  localStorage shapes from older builds. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('NextWeather render error', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>NextWeather hit a snag</h1>
          <p style={{ opacity: 0.75, marginBottom: 16 }}>
            Something went wrong displaying the forecast. Reloading usually fixes it; if it keeps
            happening, clear saved site data and reload.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ marginRight: 8, padding: '8px 14px', cursor: 'pointer' }}
          >
            Reload
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                for (const key of Object.keys(localStorage)) {
                  if (key.startsWith('nw:')) localStorage.removeItem(key);
                }
              } catch {
                // storage unavailable; reload anyway
              }
              window.location.reload();
            }}
            style={{ padding: '8px 14px', cursor: 'pointer' }}
          >
            Clear saved data and reload
          </button>
        </div>
      </main>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
