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
 * The content JSON can be fetched before the service worker controls the page
 * (first visit, or a lesson opened directly), which leaves its runtime cache
 * empty. On every start, once the worker is in control and the browser is idle,
 * make sure lessons.json, the search index and the bundles of the levels
 * lessons.json lists are cached, fetching one after another only what is
 * missing. Errors are swallowed: this is best effort and never blocks rendering.
 */
async function warmContentCache(): Promise<void> {
  try {
    await waitForController();
    if (!navigator.serviceWorker.controller) return;
    await whenIdle();
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    // The cached response when there is one, otherwise a fetch the worker caches.
    const get = async (file: string): Promise<Response> => {
      const url = `${base}content/${file}`;
      const cached = await caches.match(url);
      return cached ?? fetch(url);
    };
    const lessons = await get('lessons.json')
      .then((response) => response.json() as Promise<unknown>)
      .catch(() => undefined);
    await get('search-index.json').catch(() => undefined);
    for (const level of listedLevels(lessons)) {
      await get(`hsk${level}.json`).catch(() => undefined);
    }
  } catch {
    // Best effort only.
  }
}

/** Resolves when the browser is idle (or soon after, where there is no idle callback). */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 5_000 });
    } else {
      setTimeout(resolve, 1_000);
    }
  });
}

/** The distinct levels (1-3, ascending) that a parsed lessons.json lists. */
function listedLevels(lessons: unknown): number[] {
  if (!Array.isArray(lessons)) return [];
  const found = new Set<number>();
  for (const lesson of lessons as unknown[]) {
    if (typeof lesson !== 'object' || lesson === null) continue;
    const level = (lesson as { level?: unknown }).level;
    if (level === 1 || level === 2 || level === 3) found.add(level);
  }
  return [...found].sort((a, b) => a - b);
}

// Register the service worker only in production builds (not dev server, not tests).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
  void warmContentCache();
}
