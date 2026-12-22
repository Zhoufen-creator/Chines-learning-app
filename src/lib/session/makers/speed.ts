import { shuffle } from '../index';
import type { Rng } from '../types';
import type { Word } from '../../../data/schema';

/** Most choices shown per item. */
export const SPEED_CHOICE_COUNT = 4;

/** One quick item: a hanzi and its meaning choices. */
export interface SpeedItem {
  readonly word: Word;
  /** Distinct meanings (first meaning of each word), answer included. */
  readonly choices: readonly Word[];
}

function firstMeaning(word: Word): string {
  return (word.meaningVi[0] ?? '').trim().toLowerCase();
}

/**
 * Next quick item from a pool of words. The answer is never `previousId`;
 * choices (which may include the previous word) have distinct meanings and
 * hanzi, up to four. With fewer than four distinct meanings the item gets
 * fewer choices (at least two); returns null when no item with two choices
 * can be made. Always terminates: it makes one pass over shuffled words.
 */
export function nextSpeedItem(
  pool: readonly Word[],
  previousId: string | null,
  rng: Rng,
): SpeedItem | null {
  const usable = pool.filter((w) => firstMeaning(w) !== '');
  const answers = shuffle(
    usable.filter((w) => w.id !== previousId),
    rng,
  );
  for (const answer of answers) {
    const seenMeaning = new Set<string>([firstMeaning(answer)]);
    const seenHanzi = new Set<string>([answer.hanzi]);
    const distractors: Word[] = [];
    for (const candidate of shuffle(usable, rng)) {
      if (distractors.length >= SPEED_CHOICE_COUNT - 1) break;
      const meaning = firstMeaning(candidate);
      if (seenMeaning.has(meaning) || seenHanzi.has(candidate.hanzi)) continue;
      seenMeaning.add(meaning);
      seenHanzi.add(candidate.hanzi);
      distractors.push(candidate);
    }
    if (distractors.length === 0) continue;
    return { word: answer, choices: shuffle([answer, ...distractors], rng) };
  }
  return null;
}
