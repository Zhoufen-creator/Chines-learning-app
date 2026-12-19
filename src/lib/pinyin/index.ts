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
