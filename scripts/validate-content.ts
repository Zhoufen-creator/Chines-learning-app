import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadContent } from './content/load';
import { validateContent, type Issue } from './content/rules';

const contentDir = resolve(process.cwd(), 'content');

if (!existsSync(contentDir) || readdirSync(contentDir).length === 0) {
  console.log(
    'validate-content: content/ is missing or empty, nothing to validate.',
  );
  process.exit(0);
}

function format(issue: Issue): string {
  const id = issue.id ? ` [${issue.id}]` : '';
  return `${issue.severity.padEnd(7)} ${issue.file}${id}: ${issue.message}`;
}

const { content, issues: loadIssues } = loadContent(contentDir);
const issues = [...loadIssues, ...validateContent(content)];

for (const issue of issues) {
  const print = issue.severity === 'error' ? console.error : console.log;
  print(format(issue));
}

const errors = issues.filter((i) => i.severity === 'error').length;
const warnings = issues.filter((i) => i.severity === 'warning').length;
console.log(`validate-content: ${errors} error(s), ${warnings} warning(s).`);
process.exit(errors > 0 ? 1 : 0);
