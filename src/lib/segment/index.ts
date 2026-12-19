export type TokenKind =
  'word' | 'properNoun' | 'punctuation' | 'number' | 'unknown';

export interface Token {
  text: string;
  kind: TokenKind;
}

const PUNCTUATION_RE = /^[\p{P}\p{S}\s]$/u;
const DIGIT_RE = /^[0-9]$/;

/**
 * Forward maximum-matching segmentation.
 * The longest match wins; on equal length a proper noun wins over a word.
 * Characters covered by nothing become single-character `unknown` tokens.
 * Joining all token texts always reproduces the input.
 */
export function segment(
  text: string,
  words: Iterable<string>,
  properNouns: Iterable<string> = [],
): Token[] {
  const wordSet = new Set<string>(words);
  const nounSet = new Set<string>(properNouns);
  wordSet.delete('');
  nounSet.delete('');

  let maxLen = 0;
  for (const entry of [...wordSet, ...nounSet]) {
    maxLen = Math.max(maxLen, Array.from(entry).length);
  }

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
