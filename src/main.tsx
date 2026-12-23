import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App';
import { ContentProvider } from './data/content/ContentContext';
import { ProgressProvider } from './data/progress/ProgressContext';
import { SpeakerProvider } from './speech/SpeakerContext';
import { SyncProvider } from './sync/SyncContext';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <ContentProvider>
        <ProgressProvider>
          <SyncProvider>
            <SpeakerProvider>
              <App />
            </SpeakerProvider>
          </SyncProvider>
        </ProgressProvider>
      </ContentProvider>
    </BrowserRouter>
  </StrictMode>,
);

/** Every content file the app reads (see ContentRepository); missing levels just 404. */
const CONTENT_FILES = [
  'hsk1.json',
  'hsk2.json',
  'hsk3.json',
  'search-index.json',
];

/** Resolves once a service worker controls this page (clientsClaim), or after a timeout. */
function waitForController(timeoutMs = 10_000): Promise<void> {
  if (navigator.serviceWorker.controller) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      navigator.serviceWorker.removeEventListener('controllerchange', done);
      resolve();
    };
    navigator.serviceWorker.addEventListener('controllerchange', done);
    setTimeout(done, timeoutMs);
  });
}

/**
 * On the first visit the content JSON is fetched before the service worker
 * controls the page, so its stale-while-revalidate cache stays empty. Refetch
 * every content file once the worker is in control so lessons work offline.
 * Errors are swallowed: this is best effort and never blocks rendering.
 */
async function warmContentCache(): Promise<void> {
  try {
    await waitForController();
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    await Promise.allSettled(
      CONTENT_FILES.map((file) => fetch(`${base}content/${file}`)),
    );
  } catch {
    // Best effort only.
  }
}

// Register the service worker only in production builds (not dev server, not tests).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      void warmContentCache();
    },
  });
}
