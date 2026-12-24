import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Vitest (and the dev server) must never build or register a service worker.
      disable: Boolean(process.env.VITEST),
      devOptions: { enabled: false },
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'Học tiếng Trung',
        short_name: 'Học tiếng Trung',
        description: 'Học tiếng Trung HSK 3.0 cấp 1–3 theo kiểu trò chơi',
        lang: 'vi',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#b91c1c',
        background_color: '#ffffff',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell only; /content/*.json is cached at runtime, not precached.
        globPatterns: ['**/*.{html,js,css,png,svg,ico,webmanifest}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Same-origin content JSON only; Supabase and other origins are never cached.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              url.pathname.startsWith('/content/') &&
              url.pathname.endsWith('.json'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'content-json',
              plugins: [
                {
                  // Cache only successful JSON. A missing file falls back to index.html
                  // (status 200 on static hosts), which must never enter the cache.
                  // Serialised into the worker, so it must not use outer variables.
                  cacheWillUpdate: async ({
                    response,
                  }: {
                    response: Response;
                  }) => {
                    const type = response.headers.get('content-type') ?? '';
                    return response.status === 200 &&
                      type.toLowerCase().includes('json')
                      ? response
                      : null;
                  },
                },
              ],
            },
          },
        ],
      },
    }),
  ],
});
