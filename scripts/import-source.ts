import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  SourceWordSchema,
  type Level,
  type SourceWord,
} from '../src/data/schema';
import { isPinyinConsistent, getTones, stripTones } from '../src/lib/pinyin';

/** Upstream file: ivankra/hsk30 `hsk30.csv`, saved unmodified. */
export const UPSTREAM_CSV = 'content/source/upstream/hsk30.csv';

/** The levels this script writes. */
export const LEVELS: readonly Level[] = [1, 2, 3];

/** Output file of one level, e.g. `content/source/hsk1.json`. */
export function outputFile(level: Level): string {
  return `content/source/hsk${level}.json`;
}

/** Parses RFC 4180 CSV text (quoted fields, doubled quotes, newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (src.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src.charAt(i + 1) === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const VariantSchema = z.object({
  Simplified: z.string(),
  Pinyin: z.string(),
  Example: z.string().optional(),
});

interface UpstreamRow {
  id: string;
  simplified: string;
  pinyin: string;
  pos: string;
  level: string;
  variants: string;
}

function toUpstreamRows(table: string[][]): UpstreamRow[] {
  const [header, ...body] = table;
  if (!header) throw new Error('upstream CSV is empty');
  const col = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`upstream CSV has no "${name}" column`);
    return index;
  };
  const idx = {
    id: col('ID'),
    simplified: col('Simplified'),
    pinyin: col('Pinyin'),
    pos: col('POS'),
    level: col('Level'),
    variants: col('Variants'),
  };
  return body
    .filter((cells) => cells.length > 1)
    .map((cells) => ({
      id: cells[idx.id] ?? '',
      simplified: cells[idx.simplified] ?? '',
      pinyin: cells[idx.pinyin] ?? '',
      pos: cells[idx.pos] ?? '',
      level: cells[idx.level] ?? '',
      variants: cells[idx.variants] ?? '',
    }));
}

/**
 * Toneless syllable: an initial plus vowels, or a vowel-initial syllable
 * starting with a, e or o; then an optional n / ng ending and erhua r.
 */
const SYLLABLE =
  /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxzcsrwy])[aeiouv]+|[aeo][aeiouv]*)(?:ng|n)?r?$/;

/** True when `syllable` is valid; a trailing erhua r needs `allowR` (or is "er"). */
function isSyllable(syllable: string, allowR: boolean): boolean {
  if (!SYLLABLE.test(syllable)) return false;
  return allowR || !syllable.endsWith('r') || syllable === 'er';
}

/**
 * Every split of `plain` into at most `max` valid syllables, longest syllable
 * first. A syllable that starts with a vowel may only open the string: inside
 * a word such a boundary needs an apostrophe, which the caller turns into a
 * separate string (so "nǎinai" is never read as "nǎin ai").
 */
function* splits(
  plain: string,
  from: number,
  max: number,
  allowR: boolean,
): Generator<number[]> {
  if (from === plain.length) {
    yield [];
    return;
  }
  if (max === 0) return;
  if (from > 0 && 'aeo'.includes(plain.charAt(from))) return;
  for (let end = Math.min(plain.length, from + 6); end > from; end--) {
    if (!isSyllable(plain.slice(from, end), allowR)) continue;
    for (const rest of splits(plain, end, max - 1, allowR)) {
      yield [end - from, ...rest];
    }
  }
}

/**
 * Turns upstream pinyin such as "yǒushíhou" into spaced syllables
 * ("yǒu shí hou"). The syllable count must agree with the hanzi
 * (erhua 儿 may be absorbed into the previous syllable).
 */
export function spacePinyin(hanzi: string, upstreamPinyin: string): string {
  const compact = upstreamPinyin.normalize('NFC').toLowerCase();
  // An apostrophe is an explicit syllable boundary ("nǚ'ér").
  const parts = compact
    .split(/[\s']+/)
    .filter((part) => part.length > 0)
    .map((part) => part.replace(/[^\p{L}\p{M}]/gu, ''));
  const maxSyllables = Array.from(hanzi).length;
  const allowR = hanzi.includes('儿');

  function segment(index: number): string[][] {
    const part = parts[index];
    if (part === undefined) return [[]];
    const plain = stripTones(part);
    const options: string[][] = [];
    for (const lengths of splits(plain, 0, maxSyllables, allowR)) {
      let pos = 0;
      const syllables = lengths.map((length) => {
        const syllable = part.slice(pos, pos + length);
        pos += length;
        return syllable;
      });
      options.push(syllables);
    }
    return options;
  }

  // Resolve each part independently, then check the whole word. Parts rarely
  // have more than one split, so the product stays tiny.
  let candidates: string[][] = [[]];
  for (let i = 0; i < parts.length; i++) {
    const options = segment(i);
    const next: string[][] = [];
    for (const head of candidates) {
      for (const option of options) next.push([...head, ...option]);
    }
    candidates = next.slice(0, 5000);
  }
  for (const syllables of candidates) {
    if (syllables.length === 0) continue;
    const spaced = syllables.join(' ');
    if (isPinyinConsistent(hanzi, spaced, getTones(spaced))) return spaced;
  }
  throw new Error(
    `cannot split pinyin "${upstreamPinyin}" into syllables for "${hanzi}"`,
  );
}

/**
 * Picks the clean headword and pinyin of a row. Rows with a `Variants` list
 * (e.g. "爸爸|爸", "第（第二）") use the first variant that is not merely an
 * example; other rows use the Simplified and Pinyin columns directly.
 */
function headword(row: UpstreamRow): { hanzi: string; pinyin: string } {
  if (row.variants.trim().length > 0) {
    const parsed = z.array(VariantSchema).parse(JSON.parse(row.variants));
    const first = parsed.find((v) => v.Example === undefined) ?? parsed[0];
    if (first) return { hanzi: first.Simplified, pinyin: first.Pinyin };
  }
  const hanzi = row.simplified
    .replace(/[（(].*?[）)]/gu, '')
    .replace(/\d+$/u, '')
    .split('|')[0];
  const pinyin = row.pinyin.split(/[|/]/)[0];
  return { hanzi: hanzi ?? '', pinyin: pinyin ?? '' };
}

/**
 * Converts the upstream CSV text into source words of one level: one entry
 * per upstream row of that level, in upstream order, ids `h<level>-0001` up.
 */
export function convertSourceWords(
  csvText: string,
  level: Level,
): SourceWord[] {
  const rows = toUpstreamRows(parseCsv(csvText)).filter(
    (row) => row.level === String(level),
  );
  return rows.map((row, index) => {
    const { hanzi, pinyin } = headword(row);
    const word: SourceWord = {
      id: `h${level}-${String(index + 1).padStart(4, '0')}`,
      hanzi,
      pinyin: spacePinyin(hanzi, pinyin),
      level,
    };
    if (row.pos.length > 0) word.pos = row.pos;
    return SourceWordSchema.parse(word);
  });
}

/** Serializes source words the way they are stored on disk. */
export function serializeSourceWords(words: readonly SourceWord[]): string {
  return `${JSON.stringify(words, null, 2)}\n`;
}

function main(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const input = resolve(root, UPSTREAM_CSV);
  if (!existsSync(input)) {
    console.error(`import-source: ${UPSTREAM_CSV} is missing.`);
    process.exit(1);
  }
  const csvText = readFileSync(input, 'utf8');
  for (const level of LEVELS) {
    const words = convertSourceWords(csvText, level);
    const output = resolve(root, outputFile(level));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, serializeSourceWords(words));
    console.log(
      `import-source: wrote ${words.length} HSK ${level} words to ${outputFile(level)}.`,
    );
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
