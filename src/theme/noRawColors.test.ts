import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard for the dark theme: UI sources use only the semantic colours of src/index.css
 * (bg-surface, text-ink, ...). A raw Tailwind palette class or a dark: variant would not follow
 * the theme, so it fails here.
 */
const ROOT = process.cwd();
const SCANNED = ['src/components', 'src/pages', 'src/games'];

const PALETTE = [
  'slate',
  'gray',
  'zinc',
  'neutral',
  'stone',
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
  'mauve',
  'olive',
  'mist',
  'taupe',
].join('|');

const UTILITIES = [
  'bg',
  'text',
  'border(?:-[xytrblse])?',
  'divide',
  'outline',
  'ring(?:-offset)?',
  'inset-ring',
  'shadow',
  'inset-shadow',
  'drop-shadow',
  'text-shadow',
  'accent',
  'caret',
  'fill',
  'stroke',
  'decoration',
  'placeholder',
  'from',
  'via',
  'to',
].join('|');

/** A utility with a palette colour (red-700, slate-50/40) or plain white or black, after any variants. */
const RAW_COLOR = new RegExp(
  `(?<![\\w-])(?:[\\w-]+:)*(?:${UTILITIES})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:\\/\\d+)?(?![\\w-])`,
  'g',
);
/** A dark: variant, alone or after other variants (dark:bg-x, md:dark:text-x, file:dark:...). */
const DARK_VARIANT = /(?<![\w-])(?:[\w-]+:)*dark:[\w[-][^\s'"`]*/g;

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
      files.push(path);
  }
  return files;
}

function findRaw(source: string): string[] {
  return [
    ...(source.match(RAW_COLOR) ?? []),
    ...(source.match(DARK_VARIANT) ?? []),
  ];
}

describe('theme colour guard', () => {
  it('detects raw palette classes and dark: variants', () => {
    expect(
      findRaw(
        `className="bg-red-700 text-white hover:bg-slate-100 dark:bg-slate-800 border-amber-300/40 peer-checked:text-red-700 file:dark:bg-x accent-red-600 bg-black/50"`,
      ),
    ).toEqual([
      'bg-red-700',
      'text-white',
      'hover:bg-slate-100',
      'dark:bg-slate-800',
      'border-amber-300/40',
      'peer-checked:text-red-700',
      'accent-red-600',
      'bg-black/50',
      'dark:bg-slate-800',
      'file:dark:bg-x',
    ]);
  });

  it('accepts the semantic colours and plain words', () => {
    expect(
      findRaw(
        `className="bg-surface text-ink border-line-strong text-danger-ink/60 bg-[rgb(0_0_0/0.5)] accent-accent-ink" theme === 'dark' ? { dark: true } : null; const red = 1;`,
      ),
    ).toEqual([]);
  });

  it('no component, page or game source uses a raw palette colour class or a dark: variant', () => {
    const offenders: string[] = [];
    for (const dir of SCANNED) {
      for (const file of sourceFiles(resolve(ROOT, dir))) {
        const found = findRaw(readFileSync(file, 'utf8'));
        if (found.length > 0)
          offenders.push(
            `${relative(ROOT, file).replaceAll('\\', '/')}: ${[...new Set(found)].join(' ')}`,
          );
      }
    }
    expect(offenders).toEqual([]);
  });
});
