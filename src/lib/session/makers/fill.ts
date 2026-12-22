import type { Dialogue, Word } from '../../../data/schema';
import { segment } from '../../segment';
import { shuffle } from '../index';
import type {
  FillLine,
  FillQuestion,
  MakerContext,
  QuestionMaker,
  Rng,
} from '../types';

const DISTRACTOR_COUNT = 3;

interface Blanked {
  readonly line: FillLine;
  readonly blank: string;
  readonly blankOffset: number;
}

/**
 * Offset of the first whole-word token equal to `hanzi` in `zh`, or -1.
 * Segmenting with the known words first means a longer known word that
 * contains `hanzi` (e.g. 大学生 vs 学生) is one token and is not blanked.
 */
function findWholeToken(
  zh: string,
  hanzi: string,
  knownHanzi: readonly string[],
  properNouns: readonly string[],
): number {
  const tokens = segment(zh, [...knownHanzi, hanzi], properNouns);
  let offset = 0;
  for (const token of tokens) {
    if (token.kind === 'word' && token.text === hanzi) return offset;
    offset += token.text.length;
  }
  return -1;
}

function blankFrom(
  lines: readonly FillLine[],
  hanzi: string,
  context: MakerContext,
  properNouns: readonly string[],
  rng: Rng,
): Blanked | null {
  const found: Blanked[] = [];
  for (const line of lines) {
    const blankOffset = findWholeToken(
      line.zh,
      hanzi,
      context.knownHanzi,
      properNouns,
    );
    if (blankOffset >= 0) found.push({ line, blank: hanzi, blankOffset });
  }
  if (found.length === 0) return null;
  return found[Math.floor(rng() * found.length)] as Blanked;
}

function dialogueLines(dialogue: Dialogue | undefined): FillLine[] {
  if (dialogue === undefined) return [];
  return dialogue.lines.map(({ zh, pinyin, vi }) => ({ zh, pinyin, vi }));
}

function pickDistractors(
  answerId: string,
  answer: Word,
  context: MakerContext,
): string[] | null {
  const answerLength = Array.from(answer.hanzi).length;
  const seenHanzi = new Set<string>([answer.hanzi]);
  const sameLength: string[] = [];
  const otherLength: string[] = [];
  for (const [candidateId, candidate] of context.words) {
    if (candidateId === answerId || seenHanzi.has(candidate.hanzi)) continue;
    seenHanzi.add(candidate.hanzi);
    (Array.from(candidate.hanzi).length === answerLength
      ? sameLength
      : otherLength
    ).push(candidateId);
  }
  if (sameLength.length + otherLength.length < DISTRACTOR_COUNT) return null;
  return [
    ...shuffle(sameLength, context.rng),
    ...shuffle(otherLength, context.rng),
  ].slice(0, DISTRACTOR_COUNT);
}

/**
 * Fill question: blanks the word where it is a whole token in a dialogue line
 * (else in the word's example sentence) and offers it with three distractors
 * of different hanzi, same character length preferred. Returns null when the
 * word appears in neither sentence source or the pool is too small.
 */
export const fillMaker: QuestionMaker<FillQuestion> = (wordId, id, context) => {
  const answer = context.words.get(wordId);
  if (answer === undefined) return null;

  const properNouns = context.dialogue?.properNouns ?? [];
  const blanked =
    blankFrom(
      dialogueLines(context.dialogue),
      answer.hanzi,
      context,
      properNouns,
      context.rng,
    ) ??
    blankFrom(
      [answer.example],
      answer.hanzi,
      context,
      properNouns,
      context.rng,
    );
  if (blanked === null) return null;

  const distractors = pickDistractors(wordId, answer, context);
  if (distractors === null) return null;

  const choiceIds = shuffle([wordId, ...distractors], context.rng);
  return {
    id,
    game: 'fill',
    wordId,
    line: blanked.line,
    blank: blanked.blank,
    blankOffset: blanked.blankOffset,
    choiceIds,
  };
};
