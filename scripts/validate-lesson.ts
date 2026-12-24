import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLessons } from './content/lessonCheck';
import type { Issue } from './content/rules';

export interface ValidateLessonResult {
  exitCode: number;
  lines: string[];
}

function format(issue: Issue): string {
  const id = issue.id ? ` [${issue.id}]` : '';
  return `${issue.severity.padEnd(7)} ${issue.file}${id}: ${issue.message}`;
}

/**
 * Checks the lessons named in `args` (ids like h2-l01) and returns the lines to
 * print: warnings first, then errors, then a one-line total.
 * The exit code is 1 when any error was found, 0 otherwise.
 */
export async function runValidateLesson(
  args: readonly string[],
  contentDir: string,
): Promise<ValidateLessonResult> {
  if (args.length === 0) {
    return {
      exitCode: 1,
      lines: ['validate-lesson: pass at least one lesson id, e.g. h2-l01.'],
    };
  }
  if (!existsSync(contentDir)) {
    return {
      exitCode: 1,
      lines: [`validate-lesson: ${contentDir} does not exist.`],
    };
  }
  const issues = await checkLessons(contentDir, args);
  const warnings = issues.filter((i) => i.severity === 'warning');
  const errors = issues.filter((i) => i.severity === 'error');
  return {
    exitCode: errors.length > 0 ? 1 : 0,
    lines: [
      ...warnings.map(format),
      ...errors.map(format),
      `validate-lesson: ${errors.length} error(s), ${warnings.length} warning(s).`,
    ],
  };
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  const { exitCode, lines } = await runValidateLesson(
    process.argv.slice(2),
    resolve(process.cwd(), 'content'),
  );
  for (const line of lines) {
    console.log(line);
  }
  process.exit(exitCode);
}
