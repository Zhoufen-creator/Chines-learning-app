import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BriefError, buildBrief } from './content/brief';
import { loadContent } from './content/load';

export interface LessonBriefResult {
  exitCode: number;
  lines: string[];
}

/** Returns the brief of the one lesson named in `args`, or an error line. */
export function runLessonBrief(
  args: readonly string[],
  contentDir: string,
): LessonBriefResult {
  if (args.length !== 1) {
    return {
      exitCode: 1,
      lines: ['lesson-brief: pass exactly one lesson id, e.g. h2-l01.'],
    };
  }
  if (!existsSync(contentDir)) {
    return {
      exitCode: 1,
      lines: [`lesson-brief: ${contentDir} does not exist.`],
    };
  }
  try {
    const { content } = loadContent(contentDir);
    return { exitCode: 0, lines: buildBrief(content, args[0]) };
  } catch (e) {
    if (e instanceof BriefError) {
      return { exitCode: 1, lines: [`lesson-brief: ${e.message}.`] };
    }
    throw e;
  }
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  const { exitCode, lines } = runLessonBrief(
    process.argv.slice(2),
    resolve(process.cwd(), 'content'),
  );
  for (const line of lines) {
    console.log(line);
  }
  process.exit(exitCode);
}
