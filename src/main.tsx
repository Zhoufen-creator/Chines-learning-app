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
 * On the first visit the content JSON is fetched before the service worker
 * controls the page, so its stale-while-revalidate cache stays empty. Once the
 * worker is in control and the browser is idle, refetch lessons.json and the
 * search index, then only the bundles of the levels lessons.json lists, one
 * after another, so lessons work offline. Errors are swallowed: this is best
 * effort and never blocks rendering.
 */
async function warmContentCache(): Promise<void> {
  try {
    await waitForController();
    await whenIdle();
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const get = (file: string): Promise<Response> =>
      fetch(`${base}content/${file}`);
    const [lessonsResult] = await Promise.allSettled([
      get('lessons.json').then(
        (response) => response.json() as Promise<unknown>,
      ),
      get('search-index.json'),
    ]);
    if (lessonsResult.status !== 'fulfilled') return;
    const levels = listedLevels(lessonsResult.value);
    for (const level of levels) {
      try {
        await get(`hsk${level}.json`);
      } catch {
        // Keep going with the next level.
      }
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
  registerSW({
    immediate: true,
    onOfflineReady() {
      void warmContentCache();
    },
  });
}
