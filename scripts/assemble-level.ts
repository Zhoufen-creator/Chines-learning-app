import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleLevel, isLevel } from './content/assemble';

export interface AssembleLevelResult {
  exitCode: number;
  lines: string[];
}

/** Assembles the level number in `args` (1, 2 or 3) from its lesson parts. */
export async function runAssembleLevel(
  args: readonly string[],
  contentDir: string,
): Promise<AssembleLevelResult> {
  const level = args.length === 1 ? Number(args[0]) : Number.NaN;
  if (!isLevel(level)) {
    return {
      exitCode: 1,
      lines: ['content:assemble: pass one level number: 1, 2 or 3.'],
    };
  }
  if (!existsSync(contentDir)) {
    return {
      exitCode: 1,
      lines: [`content:assemble: ${contentDir} does not exist.`],
    };
  }
  const result = await assembleLevel(contentDir, level);
  if (!result.ok) {
    return {
      exitCode: 1,
      lines: [
        ...result.errors.map((e) => `error   ${e}`),
        `content:assemble: HSK ${level} not assembled, nothing was changed (${result.errors.length} error(s)).`,
      ],
    };
  }
  return {
    exitCode: 0,
    lines: [
      ...result.files.map((f) => `wrote   ${f}`),
      `content:assemble: HSK ${level} assembled; the parts folder was removed.`,
    ],
  };
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  const { exitCode, lines } = await runAssembleLevel(
    process.argv.slice(2),
    resolve(process.cwd(), 'content'),
  );
  for (const line of lines) {
    console.log(line);
  }
  process.exit(exitCode);
}
