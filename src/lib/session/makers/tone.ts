import type { Word } from '../../../data/schema';
import { splitSyllables, stripTones } from '../../pinyin';
import type { MakerContext, ToneQuestion } from '../types';

const ERHUA_CHAR = '儿';
/** Characters whose spoken tone changes with context (tone sandhi). */
const SANDHI_CHARS: ReadonlySet<string> = new Set(['一', '不']);

/**
 * Maps each syllable of a word to the index (in code points) of the single
 * character it is written with, or null when the syllable has no clean
 * one-to-one character (e.g. a syllable that absorbs an erhua 儿, or counts
 * that do not line up).
 */
export function syllableCharIndexes(
  hanzi: string,
  pinyin: string,
): (number | null)[] {
  const syllables = splitSyllables(pinyin);
  const chars = Array.from(hanzi);
  const result: (number | null)[] = [];
  let pos = 0;
  for (const syllable of syllables) {
    if (pos >= chars.length) {
      result.push(null);
      continue;
    }
    const plain = stripTones(syllable).toLowerCase();
    if (
      plain.endsWith('r') &&
      plain !== 'er' &&
      chars[pos + 1] === ERHUA_CHAR
    ) {
      result.push(null);
      pos += 2;
    } else {
      result.push(pos);
      pos += 1;
    }
  }
  if (pos !== chars.length) return result.map(() => null);
  return result;
}

/** Syllable indexes of a word that are safe to ask as a tone question. */
export function askableSyllables(word: Word): number[] {
  const charIndexes = syllableCharIndexes(word.hanzi, word.pinyin);
  if (charIndexes.length !== word.tones.length) return [];
  const chars = Array.from(word.hanzi);
  const result: number[] = [];
  for (let i = 0; i < word.tones.length; i++) {
    const charIndex = charIndexes[i];
    if (charIndex === null || charIndex === undefined) continue;
    if (SANDHI_CHARS.has(chars[charIndex] ?? '')) continue;
    // 3-3: the first syllable is spoken as tone 2, so audio would not match.
    if (word.tones[i] === 3 && word.tones[i + 1] === 3) continue;
    result.push(i);
  }
  return result;
}

/** Picks one askable syllable of the word, or null when none qualifies. */
export function makeToneQuestion(
  wordId: string,
  id: string,
  context: MakerContext,
): ToneQuestion | null {
  const word = context.words.get(wordId);
  if (!word) return null;
  const candidates = askableSyllables(word);
  if (candidates.length === 0) return null;
  const pick = Math.min(
    candidates.length - 1,
    Math.floor(context.rng() * candidates.length),
  );
  const syllableIndex = candidates[pick];
  if (syllableIndex === undefined) return null;
  return { id, game: 'tone', wordId, syllableIndex };
}
