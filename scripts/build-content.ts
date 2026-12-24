import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildContent,
  LESSONS_FILE,
  SEARCH_INDEX_FILE,
} from './content/bundle';
import { loadContent } from './content/load';

const contentDir = resolve(process.cwd(), 'content');
const outDir = resolve(process.cwd(), 'public', 'content');

if (!existsSync(contentDir) || readdirSync(contentDir).length === 0) {
  console.log('build-content: content/ is missing or empty, nothing to build.');
  process.exit(0);
}

const { content, issues } = loadContent(contentDir);
if (issues.length > 0) {
  for (const issue of issues) {
    console.error(`error ${issue.file}: ${issue.message}`);
  }
  console.error(`build-content: ${issues.length} load error(s), aborting.`);
  process.exit(1);
}

const { bundles, searchIndex, lessons } = buildContent(content);

mkdirSync(outDir, { recursive: true });
// Remove bundles of levels that are no longer complete.
for (const name of readdirSync(outDir)) {
  if (/^hsk\d+\.json$/.test(name) && !(name in bundles)) {
    rmSync(join(outDir, name));
  }
}
for (const [name, bundle] of Object.entries(bundles)) {
  writeFileSync(join(outDir, name), JSON.stringify(bundle));
}
writeFileSync(join(outDir, SEARCH_INDEX_FILE), JSON.stringify(searchIndex));
writeFileSync(join(outDir, LESSONS_FILE), JSON.stringify(lessons));

console.log(
  `build-content: wrote ${Object.keys(bundles).length} level bundle(s), ` +
    `${lessons.length} lessons and ${searchIndex.length} search entries to ` +
    'public/content/.',
);
