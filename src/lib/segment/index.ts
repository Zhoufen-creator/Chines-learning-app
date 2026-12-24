export type TokenKind =
  'word' | 'properNoun' | 'punctuation' | 'number' | 'unknown';

export interface Token {
  text: string;
  kind: TokenKind;
}

const PUNCTUATION_RE = /^[\p{P}\p{S}\s]$/u;
const DIGIT_RE = /^[0-9]$/;

/** A segmenter prepared once for a word list; reuse it for many sentences. */
export interface Segmenter {
  /**
   * Segments `text`. `extraProperNouns` are added for this call only, for
   * example the proper nouns declared by one dialogue.
   */
  segment(text: string, extraProperNouns?: Iterable<string>): Token[];
}

function longest(entries: Iterable<string>): number {
  let max = 0;
  for (const entry of entries) max = Math.max(max, Array.from(entry).length);
  return max;
}

/**
 * Prepares forward maximum-matching segmentation for a word list.
 * The longest match wins; on equal length a proper noun wins over a word.
 * Characters covered by nothing become single-character `unknown` tokens.
 * Joining all token texts always reproduces the input.
 */
export function createSegmenter(
  words: Iterable<string>,
  properNouns: Iterable<string> = [],
): Segmenter {
  const wordSet = new Set<string>(words);
  const baseNouns = new Set<string>(properNouns);
  wordSet.delete('');
  baseNouns.delete('');
  const baseMax = Math.max(longest(wordSet), longest(baseNouns));

  return {
    segment(text, extraProperNouns = []) {
      let nounSet = baseNouns;
      let maxLen = baseMax;
      const extra = new Set<string>(extraProperNouns);
      extra.delete('');
      if (extra.size > 0) {
        nounSet = new Set<string>([...baseNouns, ...extra]);
        maxLen = Math.max(baseMax, longest(extra));
      }
      return run(text, wordSet, nounSet, maxLen);
    },
  };
}

/** Forward maximum-matching segmentation; see `createSegmenter`. */
export function segment(
  text: string,
  words: Iterable<string>,
  properNouns: Iterable<string> = [],
): Token[] {
  return createSegmenter(words, properNouns).segment(text);
}

function run(
  text: string,
  wordSet: ReadonlySet<string>,
  nounSet: ReadonlySet<string>,
  maxLen: number,
): Token[] {
  const chars = Array.from(text);
  const tokens: Token[] = [];
  let i = 0;

  while (i < chars.length) {
    let matched = false;
    for (let len = Math.min(maxLen, chars.length - i); len >= 1; len--) {
      const candidate = chars.slice(i, i + len).join('');
      if (nounSet.has(candidate)) {
        tokens.push({ text: candidate, kind: 'properNoun' });
        i += len;
        matched = true;
        break;
      }
      if (wordSet.has(candidate)) {
        tokens.push({ text: candidate, kind: 'word' });
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    const ch = chars[i];
    if (DIGIT_RE.test(ch)) {
      let j = i + 1;
      while (j < chars.length && DIGIT_RE.test(chars[j])) j++;
      tokens.push({ text: chars.slice(i, j).join(''), kind: 'number' });
      i = j;
    } else if (PUNCTUATION_RE.test(ch)) {
      tokens.push({ text: ch, kind: 'punctuation' });
      i++;
    } else {
      tokens.push({ text: ch, kind: 'unknown' });
      i++;
    }
  }

  return tokens;
}
