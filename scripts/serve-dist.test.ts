// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDistServer, listen, resolveInside } from './serve-dist';

const INDEX = '<!doctype html><title>app</title>'.repeat(40);
const SCRIPT = 'console.log("hello");\n'.repeat(100);

let sandbox: string;
let server: Server;
let port: number;

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** Raw request, so that `..` segments reach the server without being normalised. */
function get(
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = request(
      { host: '127.0.0.1', port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          done({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', fail);
    req.end();
  });
}

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'serve-dist-'));
  const dist = join(sandbox, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), INDEX);
  writeFileSync(join(dist, 'assets', 'app-abc.js'), SCRIPT);
  writeFileSync(join(dist, 'icon.png'), Buffer.from([1, 2, 3, 4]));
  writeFileSync(join(sandbox, 'secret.txt'), 'outside dist');
  server = createDistServer(dist);
  port = await listen(server, 0);
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(sandbox, { recursive: true, force: true });
});

describe('createDistServer', () => {
  it('sends gzip when the client accepts it', async () => {
    const reply = await get('/assets/app-abc.js', {
      'Accept-Encoding': 'gzip, deflate, br',
    });
    expect(reply.status).toBe(200);
    expect(reply.headers['content-encoding']).toBe('gzip');
    expect(reply.headers['content-type']).toContain('text/javascript');
    expect(gunzipSync(reply.body).toString()).toBe(SCRIPT);
    expect(reply.body.length).toBeLessThan(SCRIPT.length);
  });

  it('sends the plain file when gzip is not accepted', async () => {
    const reply = await get('/assets/app-abc.js');
    expect(reply.headers['content-encoding']).toBeUndefined();
    expect(reply.body.toString()).toBe(SCRIPT);
  });

  it('does not compress binary files', async () => {
    const reply = await get('/icon.png', { 'Accept-Encoding': 'gzip' });
    expect(reply.headers['content-encoding']).toBeUndefined();
    expect([...reply.body]).toEqual([1, 2, 3, 4]);
  });

  it('returns index.html for an app route', async () => {
    for (const path of ['/', '/hanh-trinh/1', '/bai/h1-l01?x=1']) {
      const reply = await get(path);
      expect(reply.status).toBe(200);
      expect(reply.headers['content-type']).toContain('text/html');
      expect(reply.body.toString()).toBe(INDEX);
    }
  });

  it('returns 404 for a missing file with an extension', async () => {
    for (const path of ['/assets/missing.js', '/content/h1.json', '/a/b.png']) {
      const reply = await get(path);
      expect(reply.status).toBe(404);
      expect(reply.body.toString()).not.toContain('<title>');
    }
  });

  it('refuses paths outside dist', async () => {
    for (const path of [
      '/../secret.txt',
      '/assets/../../secret.txt',
      '/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
      '/%00',
      '/%E0%A4%A',
    ]) {
      const reply = await get(path);
      expect(reply.status, path).toBe(403);
      expect(reply.body.toString()).not.toContain('outside dist');
    }
  });

  it('only answers GET and HEAD', async () => {
    expect((await get('/', {}, 'POST')).status).toBe(405);
    const head = await get('/', {}, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.body.length).toBe(0);
  });

  it('caches hashed assets for a long time and revalidates the rest', async () => {
    const asset = await get('/assets/app-abc.js');
    expect(asset.headers['cache-control']).toContain('immutable');
    const page = await get('/');
    expect(page.headers['cache-control']).toContain('must-revalidate');
  });
});

describe('resolveInside', () => {
  const root = resolve('/srv/dist');

  it('maps a request path into the root', () => {
    expect(resolveInside(root, '/a/b.js')).toBe(resolve(root, 'a', 'b.js'));
    expect(resolveInside(root, '/')).toBe(root);
  });

  it('rejects traversal, sibling folders and NUL bytes', () => {
    expect(resolveInside(root, '/../x')).toBeNull();
    expect(resolveInside(root, '/../dist-other/x')).toBeNull();
    expect(resolveInside(root, '/a/%2e%2e/%2e%2e/x')).toBeNull();
    expect(resolveInside(root, '/a%00b')).toBeNull();
  });
});
