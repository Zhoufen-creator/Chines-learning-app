/**
 * npm run check:bundle (NFR-2): reads the built dist, prints the gzip size of every JS
 * chunk the home page loads and exits 1 when the total is above 300 kB or when supabase-js
 * is part of it. Run after `npm run build`. Usage: tsx scripts/check-bundle.ts [distDir]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { analyzeBundle, formatReport } from './bundle-size';

function listJs(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listJs(path));
    else if (entry.isFile() && /\.m?js$/.test(entry.name)) files.push(path);
  }
  return files;
}

function main(): number {
  const dist = resolve(process.argv[2] ?? 'dist');
  const indexPath = join(dist, 'index.html');
  if (!existsSync(indexPath)) {
    console.error(`${indexPath} not found: run npm run build first.`);
    return 1;
  }
  const files = new Map<string, string>();
  for (const path of listJs(dist)) {
    files.set(
      relative(dist, path).split(sep).join('/'),
      readFileSync(path, 'utf8'),
    );
  }
  const report = analyzeBundle({
    html: readFileSync(indexPath, 'utf8'),
    files,
    gzipSize: (code) => gzipSync(code, { level: 9 }).length,
  });
  const text = formatReport(report);
  if (report.ok) console.log(text);
  else console.error(text);
  return report.ok ? 0 : 1;
}

process.exitCode = main();
