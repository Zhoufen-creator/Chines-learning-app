import { shuffle } from '../index';
import type { HanvietQuestion, QuestionMaker } from '../types';

const DISTRACTOR_COUNT = 3;

/**
 * Hán Việt question: only for words with a Hán Việt reading. The word plus
 * three distractors whose first meanings all differ, same HSK level
 * preferred. Returns null when the word has no reading or the pool has fewer
 * than three usable other words.
 */
export const hanvietMaker: QuestionMaker<HanvietQuestion> = (
  wordId,
  id,
  context,
) => {
  const answer = context.words.get(wordId);
  if (answer === undefined || answer.hanViet.trim() === '') return null;
  const answerMeaning = answer.meaningVi[0];
  if (answerMeaning === undefined) return null;

  const seenMeanings = new Set<string>([answerMeaning]);
  const sameLevel: string[] = [];
  const otherLevel: string[] = [];
  for (const [candidateId, candidate] of context.words) {
    if (candidateId === wordId) continue;
    const meaning = candidate.meaningVi[0];
    if (meaning === undefined || seenMeanings.has(meaning)) continue;
    seenMeanings.add(meaning);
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
  return { id, game: 'hanviet', wordId, choiceIds };
};
