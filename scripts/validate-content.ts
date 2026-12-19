import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const contentDir = resolve(process.cwd(), 'content');

if (!existsSync(contentDir) || readdirSync(contentDir).length === 0) {
  console.log(
    'validate-content: content/ is missing or empty, nothing to validate.',
  );
  process.exit(0);
}

// Real validation rules arrive in M1.
console.log(
  'validate-content: content validation rules are not implemented yet.',
);
