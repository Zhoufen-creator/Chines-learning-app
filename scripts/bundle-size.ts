/**
 * Pure analysis of the JS the home page loads (NFR-2): starting from the scripts in
 * index.html, follow static imports through the built chunks, add their gzip sizes and
 * check the total against the budget. Dynamic imports (lazy pages, supabase-js) are left
 * out, since the home page does not load them up front. No file system access here;
 * scripts/check-bundle.ts reads dist and prints the report.
 */
import { posix } from 'node:path';

/** NFR-2: at most 300 KB (gzip) of JS for the home page, in kB as Vite reports them. */
export const BUNDLE_LIMIT_BYTES = 300_000;

/** Text that only the supabase-js packages put into a chunk. */
const SUPABASE_MARKERS: readonly RegExp[] = [/@supabase\//, /GoTrueClient/];

export interface ChunkSize {
  /** Path relative to dist, e.g. `assets/index-abc.js`. */
  file: string;
  gzipBytes: number;
  /** Whether the chunk holds code of the Supabase client library. */
  supabase: boolean;
}

export interface BundleReport {
  /** Every chunk the home page loads, each once, in the order they are reached. */
  chunks: ChunkSize[];
  totalGzipBytes: number;
  limitBytes: number;
  /** Referenced chunks that are not in the build. */
  missing: string[];
  /** Chunks of the set that hold supabase-js. */
  supabaseFiles: string[];
  ok: boolean;
}

export interface BundleInput {
  /** The built index.html. */
  html: string;
  /** JS files of the build, keyed by path relative to dist (forward slashes). */
  files: ReadonlyMap<string, string>;
  /** Gzip size in bytes of a file's code. */
  gzipSize: (code: string) => number;
  limitBytes?: number;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  ).exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

function isLocal(url: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url) && !url.startsWith('data:');
}

/**
 * The JS the HTML loads by itself: `<script src>` and `<link rel="modulepreload">`, as
 * written (inline scripts and other origins are left out).
 */
export function entryScripts(html: string): string[] {
  const found: string[] = [];
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = attribute(tag, 'src');
    if (src && isLocal(src)) found.push(src);
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attribute(tag, 'rel');
    const href = attribute(tag, 'href');
    if (rel?.toLowerCase() === 'modulepreload' && href && isLocal(href)) {
      found.push(href);
    }
  }
  return found;
}

/**
 * Relative specifiers of the static `import ... from`, `import '...'` and
 * `export ... from` statements in built code. `import('...')` is dynamic and not matched.
 */
export function staticImports(code: string): string[] {
  const quoted = String.raw`(?:"([^"]+)"|'([^']+)'|\x60([^\x60$]+)\x60)`;
  const patterns = [
    new RegExp(String.raw`\bfrom\s*${quoted}`, 'g'),
    new RegExp(String.raw`\bimport\s*${quoted}`, 'g'),
  ];
  const found: string[] = [];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      const specifier = match[1] ?? match[2] ?? match[3];
      if (specifier && /^(?:\.{1,2})?\//.test(specifier)) {
        found.push(specifier);
      }
    }
  }
  return found;
}

/** A URL from the HTML (`from` null) or a chunk, as a path relative to dist. */
export function resolveAsset(from: string | null, specifier: string): string {
  const path = specifier.replace(/[?#].*$/, '');
  const joined = path.startsWith('/')
    ? path
    : posix.join(from === null ? '' : posix.dirname(from), path);
  return posix.normalize(joined).replace(/^(?:\.\/|\/)+/, '');
}

export function isSupabaseChunk(code: string): boolean {
  return SUPABASE_MARKERS.some((marker) => marker.test(code));
}

export function analyzeBundle(input: BundleInput): BundleReport {
  const limitBytes = input.limitBytes ?? BUNDLE_LIMIT_BYTES;
  const seen = new Set<string>();
  const queue: string[] = [];
  const missing: string[] = [];
  const chunks: ChunkSize[] = [];

  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    queue.push(file);
  };
  for (const src of entryScripts(input.html)) visit(resolveAsset(null, src));

  while (queue.length > 0) {
    const file = queue.shift() as string;
    const code = input.files.get(file);
    if (code === undefined) {
      missing.push(file);
      continue;
    }
    chunks.push({
      file,
      gzipBytes: input.gzipSize(code),
      supabase: isSupabaseChunk(code),
    });
    for (const specifier of staticImports(code)) {
      visit(resolveAsset(file, specifier));
    }
  }

  const totalGzipBytes = chunks.reduce((sum, c) => sum + c.gzipBytes, 0);
  const supabaseFiles = chunks.filter((c) => c.supabase).map((c) => c.file);
  return {
    chunks,
    totalGzipBytes,
    limitBytes,
    missing,
    supabaseFiles,
    ok:
      chunks.length > 0 &&
      totalGzipBytes <= limitBytes &&
      missing.length === 0 &&
      supabaseFiles.length === 0,
  };
}

function kB(bytes: number): string {
  return `${(bytes / 1000).toFixed(2)} kB`;
}

/** A table of the chunks, the total against the limit and the reasons for a failure. */
export function formatReport(report: BundleReport): string {
  const names = report.chunks.map((c) =>
    c.supabase ? `${c.file} (supabase-js)` : c.file,
  );
  const width = Math.max('Total'.length, ...names.map((n) => n.length));
  const row = (name: string, size: string): string =>
    `${name.padEnd(width)}  ${size.padStart(12)}`;
  const lines = [
    'JS loaded by the home page (gzip):',
    row('File', 'Gzip'),
    row('-'.repeat(width), '-'.repeat(12)),
    ...report.chunks.map((c, i) => row(names[i], kB(c.gzipBytes))),
    row('-'.repeat(width), '-'.repeat(12)),
    row('Total', kB(report.totalGzipBytes)),
    `Limit: ${kB(report.limitBytes)}`,
  ];
  if (report.chunks.length === 0) {
    lines.push('FAIL: index.html loads no JS from the build.');
  }
  if (report.totalGzipBytes > report.limitBytes) {
    lines.push(
      `FAIL: ${kB(report.totalGzipBytes)} is above the limit of ${kB(report.limitBytes)}.`,
    );
  }
  for (const file of report.missing) {
    lines.push(`FAIL: ${file} is referenced but not in the build.`);
  }
  for (const file of report.supabaseFiles) {
    lines.push(
      `FAIL: ${file} holds the Supabase client library; load it with a dynamic import.`,
    );
  }
  lines.push(report.ok ? 'OK' : 'Bundle check failed.');
  return lines.join('\n');
}
