export type Tone = 0 | 1 | 2 | 3 | 4;

const TONE_MARKS: Readonly<Record<string, Tone>> = {
  '\u0304': 1, // macron
  '\u0301': 2, // acute
  '\u030c': 3, // caron
  '\u0300': 4, // grave
};

const ERHUA_CHAR = '儿';

/** Splits a space-separated pinyin string into syllables. */
export function splitSyllables(pinyin: string): string[] {
  return pinyin.split(/\s+/).filter((s) => s.length > 0);
}

/** Returns the tone (1-4) of a tone-marked syllable, or 0 when unmarked (neutral). */
export function getTone(syllable: string): Tone {
  for (const ch of syllable.normalize('NFD')) {
    const tone = TONE_MARKS[ch];
    if (tone !== undefined) return tone;
  }
  return 0;
}

/** Returns the tone of every syllable in a space-separated pinyin string. */
export function getTones(pinyin: string): Tone[] {
  return splitSyllables(pinyin).map(getTone);
}

/** Removes tone marks and writes ü as v (e.g. "nǚ ér" becomes "nv er"). */
export function stripTones(pinyin: string): string {
  return pinyin
    .normalize('NFD')
    .replace(/([uU])\u0308/g, (_m, u: string) => (u === 'u' ? 'v' : 'V'))
    .replace(/[\u0300\u0301\u0304\u030c]/g, '')
    .normalize('NFC');
}

/**
 * Checks that syllable count, tones length and hanzi character count agree.
 * A syllable ending in "r" (other than "er" itself) may absorb one following 儿 (erhua).
 */
export function isPinyinConsistent(
  hanzi: string,
  pinyin: string,
  tones: readonly number[],
): boolean {
  const syllables = splitSyllables(pinyin);
  if (syllables.length !== tones.length) return false;
  const chars = Array.from(hanzi);
  let pos = 0;
  for (const syllable of syllables) {
    if (pos >= chars.length) return false;
    pos += 1;
    const plain = stripTones(syllable).toLowerCase();
    if (plain.endsWith('r') && plain !== 'er' && chars[pos] === ERHUA_CHAR) {
      pos += 1;
    }
  }
  return pos === chars.length;
}

export interface SyllableToken {
  type: 'syllable';
  /** The syllable text exactly as written, tone mark included. */
  text: string;
  tone: Tone;
}

export interface PunctuationToken {
  type: 'punctuation';
  text: string;
}

export interface SpaceToken {
  type: 'space';
  text: string;
}

export type PinyinToken = SyllableToken | PunctuationToken | SpaceToken;

/** One base character together with its combining marks. */
const UNIT_RE = /\P{M}\p{M}*/gu;
const LATIN_UNIT_RE = /^\p{Script=Latin}/u;
const SPACE_UNIT_RE = /^\s/u;
const VOWEL_BASES = 'aeiou';
/** What may precede the next tone mark: an optional initial, then unmarked vowels. */
const VALID_SYLLABLE_START_RE =
  /^(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?[aeiou]*$/;
/** Codas tried in order when splitting two syllables glued together. */
const CODAS = ['ng', 'n'] as const;

function unitTone(unit: string): Tone {
  return getTone(unit);
}

function unitBase(unit: string): string {
  return (unit.normalize('NFD')[0] ?? '').toLowerCase();
}

function isVowelUnit(unit: string): boolean {
  return VOWEL_BASES.includes(unitBase(unit));
}

/** Finds where the syllable owning the mark at `markIndex` ends before the next mark. */
function findSplit(
  units: readonly string[],
  markIndex: number,
  nextMark: number,
): number {
  let j = markIndex + 1;
  while (j < nextMark && isVowelUnit(units[j] ?? '')) j += 1;
  for (const coda of CODAS) {
    const end = j + coda.length;
    if (end > nextMark) continue;
    const got = units.slice(j, end).map(unitBase).join('');
    if (got !== coda) continue;
    const rest = units.slice(end, nextMark).map(unitBase).join('');
    if (VALID_SYLLABLE_START_RE.test(rest)) return end;
  }
  return j;
}

/** Splits one run of Latin letters into syllables; each tone mark opens one syllable. */
function splitWord(units: readonly string[]): SyllableToken[] {
  const marks: number[] = [];
  units.forEach((unit, i) => {
    if (unitTone(unit) !== 0) marks.push(i);
  });
  const first = marks[0];
  if (first === undefined || marks.length === 1) {
    return [
      {
        type: 'syllable',
        text: units.join(''),
        tone: first === undefined ? 0 : unitTone(units[first] ?? ''),
      },
    ];
  }
  const tokens: SyllableToken[] = [];
  let start = 0;
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    const end =
      next === undefined ? units.length : findSplit(units, mark, next);
    tokens.push({
      type: 'syllable',
      text: units.slice(start, end).join(''),
      tone: unitTone(units[mark] ?? ''),
    });
    start = end;
  });
  return tokens;
}

/**
 * Splits pinyin text (one word, or a whole line with capitals and punctuation)
 * into syllable, punctuation and space tokens. Joining the token texts gives the
 * input back unchanged. A run of letters holding several tone marks, such as
 * "āyí", is split into one syllable per mark; a run with at most one mark stays
 * one syllable (a neutral-tone syllable glued to a marked one cannot be told apart).
 */
export function tokenizePinyin(text: string): PinyinToken[] {
  const units = text.match(UNIT_RE) ?? [];
  const tokens: PinyinToken[] = [];
  let i = 0;
  while (i < units.length) {
    const unit = units[i] ?? '';
    let j = i + 1;
    if (LATIN_UNIT_RE.test(unit)) {
      while (j < units.length && LATIN_UNIT_RE.test(units[j] ?? '')) j += 1;
      tokens.push(...splitWord(units.slice(i, j)));
    } else if (SPACE_UNIT_RE.test(unit)) {
      while (j < units.length && SPACE_UNIT_RE.test(units[j] ?? '')) j += 1;
      tokens.push({ type: 'space', text: units.slice(i, j).join('') });
    } else {
      while (
        j < units.length &&
        !LATIN_UNIT_RE.test(units[j] ?? '') &&
        !SPACE_UNIT_RE.test(units[j] ?? '')
      ) {
        j += 1;
      }
      tokens.push({ type: 'punctuation', text: units.slice(i, j).join('') });
    }
    i = j;
  }
  return tokens;
}
