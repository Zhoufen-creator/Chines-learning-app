import { shuffle } from '../index';
import type { ListenPickQuestion, QuestionMaker } from '../types';

const DISTRACTOR_COUNT = 3;

/**
 * Listen-pick question: the word plus three distractors from the context
 * pool, all with different hanzi, same HSK level preferred. Returns null when
 * the pool has fewer than three usable other words.
 */
export const listenPickMaker: QuestionMaker<ListenPickQuestion> = (
  wordId,
  id,
  context,
) => {
  const answer = context.words.get(wordId);
  if (answer === undefined) return null;

  const seenHanzi = new Set<string>([answer.hanzi]);
  const sameLevel: string[] = [];
  const otherLevel: string[] = [];
  for (const [candidateId, candidate] of context.words) {
    if (candidateId === wordId || seenHanzi.has(candidate.hanzi)) continue;
    seenHanzi.add(candidate.hanzi);
    (candidate.level === answer.level ? sameLevel : otherLevel).push(
      candidateId,
    );
  }
  if (sameLevel.length + otherLevel.length < DISTRACTOR_COUNT) return null;

  const distractors = [
    ...shuffle(sameLevel, context.rng),
    ...shuffle(otherLevel, context.rng),
  ].slice(0, DISTRACTOR_COUNT);
  const choiceIds = shuffle([wordId, ...distractors], context.rng);
  return { id, game: 'listen-pick', wordId, choiceIds };
};
