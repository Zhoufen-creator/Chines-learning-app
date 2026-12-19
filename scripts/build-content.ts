import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const contentDir = resolve(process.cwd(), 'content');

if (!existsSync(contentDir) || readdirSync(contentDir).length === 0) {
  console.log('build-content: content/ is missing or empty, nothing to build.');
  process.exit(0);
}

// Real bundling and search index generation arrive in M1.
console.log('build-content: content build is not implemented yet.');
