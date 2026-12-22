import { createRng, shuffle } from '../index';
import type { MatchQuestion, QuestionMaker } from '../types';

const OTHER_COUNT = 4;

function firstMeaning(meanings: readonly string[]): string {
  return (meanings[0] ?? '').trim().toLowerCase();
}

/**
 * Match question: the word plus four other pool words for five pairs. All
 * hanzi and all first meanings are distinct so every pair is unambiguous;
 * same HSK level preferred. Returns null when fewer than four usable other
 * words exist.
 */
export const matchMaker: QuestionMaker<MatchQuestion> = (
  wordId,
  id,
  context,
) => {
  const answer = context.words.get(wordId);
  if (answer === undefined) return null;

  const seenHanzi = new Set<string>([answer.hanzi]);
  const seenMeaning = new Set<string>([firstMeaning(answer.meaningVi)]);
  const sameLevel: string[] = [];
  const otherLevel: string[] = [];
  for (const [candidateId, candidate] of context.words) {
    if (candidateId === wordId) continue;
    const meaning = firstMeaning(candidate.meaningVi);
    if (
      meaning === '' ||
      seenHanzi.has(candidate.hanzi) ||
      seenMeaning.has(meaning)
    ) {
      continue;
    }
    seenHanzi.add(candidate.hanzi);
    seenMeaning.add(meaning);
    (candidate.level === answer.level ? sameLevel : otherLevel).push(
      candidateId,
    );
  }
  if (sameLevel.length + otherLevel.length < OTHER_COUNT) return null;

  const others = [
    ...shuffle(sameLevel, context.rng),
    ...shuffle(otherLevel, context.rng),
  ].slice(0, OTHER_COUNT);
  const wordIds = shuffle([wordId, ...others], context.rng);
  return { id, game: 'match', wordId, wordIds };
};

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Shuffles items with a seed taken from text, so the order is stable. */
export function shuffleStable<T>(items: readonly T[], seedText: string): T[] {
  return shuffle(items, createRng(hashSeed(seedText)));
}
