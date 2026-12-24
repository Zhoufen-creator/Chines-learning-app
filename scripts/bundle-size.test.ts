import { describe, expect, it } from 'vitest';
import {
  analyzeBundle,
  BUNDLE_LIMIT_BYTES,
  entryScripts,
  formatReport,
  resolveAsset,
  staticImports,
} from './bundle-size';

const HTML = `<!doctype html>
<html>
  <head>
    <script>(function () { var inline = 1; })();</script>
    <script type="module" crossorigin src="/assets/index-a1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/runtime-b2.js">
    <link rel="stylesheet" href="/assets/index-c3.css">
    <script src="https://example.com/analytics.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

/** Sizes are the code length, so the totals are easy to read. */
const lengthSize = (code: string): number => code.length;

function build(files: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(files));
}

const ENTRY =
  'import{n as e,t}from"./runtime-b2.js";import"./shared-d4.js";' +
  'export{x}from"./shared-d4.js";' +
  'const p=()=>import(`./journey-e5.js`),q=()=>import("./supabase-f6.js");' +
  'console.log(Array.from("abc"),`import \\`X\\` from \\`react-router\\``);';
const RUNTIME = 'var r=1;export{r as n,r as t};';
const SHARED = 'import{n}from"./runtime-b2.js";export const x=n;';
const JOURNEY = 'import{x}from"./shared-d4.js";export default x;';
const SUPABASE =
  'var e=Symbol.for(`@supabase/supabase-js.traceContextExtractor`);class GoTrueClient{}';

const FILES = build({
  'assets/index-a1.js': ENTRY,
  'assets/runtime-b2.js': RUNTIME,
  'assets/shared-d4.js': SHARED,
  'assets/journey-e5.js': JOURNEY,
  'assets/supabase-f6.js': SUPABASE,
  'sw.js': 'self.addEventListener("install",()=>{});',
});

describe('entryScripts', () => {
  it('lists module scripts and modulepreload links, not inline or remote scripts', () => {
    expect(entryScripts(HTML)).toEqual([
      '/assets/index-a1.js',
      '/assets/runtime-b2.js',
    ]);
  });
});

describe('staticImports', () => {
  it('finds import-from, side-effect imports and re-exports but not dynamic imports', () => {
    expect(staticImports(ENTRY).sort()).toEqual([
      './runtime-b2.js',
      './shared-d4.js',
      './shared-d4.js',
    ]);
  });
});

describe('resolveAsset', () => {
  it('resolves HTML URLs and chunk-relative specifiers to dist paths', () => {
    expect(resolveAsset(null, '/assets/index-a1.js')).toBe(
      'assets/index-a1.js',
    );
    expect(resolveAsset('assets/index-a1.js', './x.js?v=1')).toBe(
      'assets/x.js',
    );
    expect(resolveAsset('assets/sub/a.js', '../b.js')).toBe('assets/b.js');
  });
});

describe('analyzeBundle', () => {
  it('NFR-2: counts the entry and its static imports once each and leaves out dynamic imports', () => {
    const report = analyzeBundle({
      html: HTML,
      files: FILES,
      gzipSize: lengthSize,
    });
    expect(report.chunks.map((c) => c.file)).toEqual([
      'assets/index-a1.js',
      'assets/runtime-b2.js',
      'assets/shared-d4.js',
    ]);
    expect(report.totalGzipBytes).toBe(
      ENTRY.length + RUNTIME.length + SHARED.length,
    );
    expect(report.limitBytes).toBe(BUNDLE_LIMIT_BYTES);
    expect(report.supabaseFiles).toEqual([]);
    expect(report.missing).toEqual([]);
    expect(report.ok).toBe(true);
    const text = formatReport(report);
    expect(text).toContain('assets/shared-d4.js');
    expect(text).not.toContain('journey-e5');
    expect(text).toContain('Total');
    expect(text).toContain(
      `${((ENTRY.length + RUNTIME.length + SHARED.length) / 1000).toFixed(2)} kB`,
    );
    expect(text).toMatch(/OK$/);
  });

  it('NFR-2: passes at the limit and fails one byte above it', () => {
    const total = ENTRY.length + RUNTIME.length + SHARED.length;
    const at = analyzeBundle({
      html: HTML,
      files: FILES,
      gzipSize: lengthSize,
      limitBytes: total,
    });
    expect(at.ok).toBe(true);
    const above = analyzeBundle({
      html: HTML,
      files: FILES,
      gzipSize: lengthSize,
      limitBytes: total - 1,
    });
    expect(above.ok).toBe(false);
    expect(formatReport(above)).toContain('above the limit');
  });

  it('NFR-2: fails above 300 kB by default', () => {
    const report = analyzeBundle({
      html: HTML,
      files: FILES,
      gzipSize: (code) => (code === ENTRY ? BUNDLE_LIMIT_BYTES : 1),
    });
    expect(report.totalGzipBytes).toBe(BUNDLE_LIMIT_BYTES + 2);
    expect(report.ok).toBe(false);
  });

  it('NFR-2: fails when supabase-js is statically imported by the home page', () => {
    const files = build({
      'assets/index-a1.js': 'import"./supabase-f6.js";',
      'assets/runtime-b2.js': RUNTIME,
      'assets/supabase-f6.js': SUPABASE,
    });
    const report = analyzeBundle({
      html: HTML,
      files,
      gzipSize: lengthSize,
    });
    expect(report.supabaseFiles).toEqual(['assets/supabase-f6.js']);
    expect(report.totalGzipBytes).toBeLessThan(BUNDLE_LIMIT_BYTES);
    expect(report.ok).toBe(false);
    expect(formatReport(report)).toContain('Supabase client library');
  });

  it('fails when a referenced chunk is missing or the page loads no JS', () => {
    const missing = analyzeBundle({
      html: HTML,
      files: build({ 'assets/index-a1.js': RUNTIME }),
      gzipSize: lengthSize,
    });
    expect(missing.missing).toEqual(['assets/runtime-b2.js']);
    expect(missing.ok).toBe(false);
    const empty = analyzeBundle({
      html: '<html><body></body></html>',
      files: FILES,
      gzipSize: lengthSize,
    });
    expect(empty.chunks).toEqual([]);
    expect(empty.ok).toBe(false);
  });
});
