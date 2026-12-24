/**
 * Small static server for the built app (dist), used by `npm run lighthouse`.
 * `vite preview` does not compress responses and Cloudflare Pages does, so scores measured
 * against it would be misleadingly low. This server:
 *  - sends gzip when the client accepts it (text types only),
 *  - falls back to index.html for app routes (paths without a file extension),
 *  - answers 404 for a missing file that has an extension,
 *  - refuses any path that resolves outside the dist folder.
 * Usage: tsx scripts/serve-dist.ts [distDir] [port]
 */
import { createServer, type Server } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
  '.map',
]);

/** Resolves a request path to a file inside root, or null when it escapes root. */
export function resolveInside(root: string, rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = resolve(
    root,
    '.' + (decoded.startsWith('/') ? '' : '/') + decoded,
  );
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

async function readIfFile(path: string): Promise<Buffer | null> {
  try {
    if (!(await stat(path)).isFile()) return null;
    return await readFile(path);
  } catch {
    return null;
  }
}

export function createDistServer(distDir: string): Server {
  const root = resolve(distDir);
  const gzipCache = new Map<string, Buffer>();

  return createServer((req, res) => {
    void (async () => {
      const method = req.method ?? 'GET';
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      const rawPath = (req.url ?? '/').split(/[?#]/)[0] ?? '/';
      const target = resolveInside(root, rawPath);
      if (target === null) {
        res.writeHead(403).end('Forbidden');
        return;
      }

      let file = target;
      let body = await readIfFile(file);
      if (body === null) {
        if (extname(target) !== '') {
          res.writeHead(404).end('Not found');
          return;
        }
        // App route (no extension): the single-page app handles it.
        file = join(root, 'index.html');
        body = await readIfFile(file);
        if (body === null) {
          res.writeHead(404).end('Not found');
          return;
        }
      }

      const ext = extname(file).toLowerCase();
      const headers: Record<string, string> = {
        'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        // Hashed build assets never change; everything else is revalidated.
        'Cache-Control': file.startsWith(join(root, 'assets') + sep)
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=0, must-revalidate',
      };

      if (COMPRESSIBLE.has(ext)) {
        headers['Vary'] = 'Accept-Encoding';
        const accepts = /\bgzip\b/i.test(
          String(req.headers['accept-encoding'] ?? ''),
        );
        if (accepts) {
          let zipped = gzipCache.get(file);
          if (zipped === undefined || zipped.length === 0) {
            zipped = gzipSync(body, { level: 9 });
            gzipCache.set(file, zipped);
          }
          body = zipped;
          headers['Content-Encoding'] = 'gzip';
        }
      }

      headers['Content-Length'] = String(body.length);
      res.writeHead(200, headers);
      res.end(method === 'HEAD' ? undefined : body);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}

/** Starts the server; port 0 picks a free port. Resolves with the port in use. */
export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      resolvePort(typeof address === 'object' && address ? address.port : port);
    });
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dist = process.argv[2] ?? 'dist';
  const requested = Number(process.argv[3] ?? 4174);
  const server = createDistServer(dist);
  listen(server, requested).then(
    (port) =>
      console.log(`Serving ${resolve(dist)} on http://127.0.0.1:${port}`),
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
