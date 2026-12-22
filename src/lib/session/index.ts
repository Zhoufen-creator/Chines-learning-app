import { GAME_CODES } from './types';
import type { FlashcardQuestion, GameCode, QuestionBase } from './types';

export * from './types';

/** Seeded random source returning a float in [0, 1). */
export type Rng = () => number;

/** At most this many consecutive questions may share a game type. */
export const MAX_SAME_TYPE_RUN = 9;
export const MIN_STAGE_WORDS = 6;
export const MAX_STAGE_WORDS = 8;
export const DEFAULT_QUESTIONS_PER_WORD = 2;

/** mulberry32: small deterministic PRNG. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle returning a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/**
 * Split a lesson's words into New Words stages, order preserved.
 * Rule: k = ceil(n / 8) stages (fewest that keep every stage <= 8), then
 * spread words evenly (sizes differ by at most 1). If that would leave a stage
 * under 6 (only n = 9, 10, 11, 17 within 1-24), k is capped at floor(n / 6),
 * i.e. the small leftover merges into the other stages, so those lessons get
 * a stage of 9-11 words; that is unavoidable. Fewer than 6 words is one stage.
 */
export function splitIntoStages<T>(items: readonly T[]): T[][] {
  const n = items.length;
  if (n === 0) return [];
  const maxStages = Math.max(1, Math.floor(n / MIN_STAGE_WORDS));
  const minStages = Math.ceil(n / MAX_STAGE_WORDS);
  // minStages <= maxStages except in the unavoidable cases, where maxStages wins.
  const k = Math.max(1, Math.min(maxStages, minStages));
  const base = Math.floor(n / k);
  const extra = n % k;
  const stages: T[][] = [];
  let pos = 0;
  for (let s = 0; s < k; s++) {
    const size = base + (s < extra ? 1 : 0);
    stages.push(items.slice(pos, pos + size));
    pos += size;
  }
  return stages;
}

/** Creates one question of a given game for a word. */
export type QuestionMaker<Q extends QuestionBase> = (
  wordId: string,
  id: string,
) => Q;
export type QuestionMakers<Q extends QuestionBase> = Partial<
  Record<GameCode, QuestionMaker<Q>>
>;

export const flashcardMaker: QuestionMaker<FlashcardQuestion> = (
  wordId,
  id,
) => ({ id, game: 'flashcard', wordId });

/** Length of the longest run of consecutive questions with the same game. */
export function longestRun(questions: readonly QuestionBase[]): number {
  let best = 0;
  let run = 0;
  let prev: GameCode | null = null;
  for (const q of questions) {
    run = q.game === prev ? run + 1 : 1;
    prev = q.game;
    if (run > best) best = run;
  }
  return best;
}

/**
 * Order questions randomly while keeping runs of one game type <= maxRun.
 * Each step picks a random type among those that still allow the rest to be
 * finished within the cap; if the input makes that impossible (one type vastly
 * outnumbers the others) it falls back to the largest remaining type.
 */
function arrange<Q extends QuestionBase>(
  items: readonly Q[],
  maxRun: number,
  rng: Rng,
): Q[] {
  const buckets = new Map<GameCode, Q[]>();
  for (const q of shuffle(items, rng)) {
    const list = buckets.get(q.game);
    if (list) list.push(q);
    else buckets.set(q.game, [q]);
  }
  if (buckets.size < 2) return shuffle(items, rng);

  const out: Q[] = [];
  let last: GameCode | null = null;
  let run = 0;
  let remaining = items.length;

  const canFinish = (t: GameCode): boolean => {
    const total = remaining - 1;
    const runAfter = t === last ? run + 1 : 1;
    for (const [u, list] of buckets) {
      const c = list.length - (u === t ? 1 : 0);
      const others = total - c;
      const bound =
        u === t ? maxRun - runAfter + maxRun * others : maxRun * (others + 1);
      if (c > bound) return false;
    }
    return true;
  };

  while (remaining > 0) {
    let candidates = [...buckets.entries()]
      .filter(([k, list]) => list.length > 0 && !(k === last && run >= maxRun))
      .map(([k]) => k);
    if (candidates.length === 0) {
      candidates = [...buckets.entries()]
        .filter(([, list]) => list.length > 0)
        .map(([k]) => k);
    }
    const count = (k: GameCode): number => buckets.get(k)?.length ?? 0;
    const feasible = candidates.filter(canFinish);
    let pool = feasible;
    if (pool.length === 0) {
      const top = Math.max(...candidates.map(count));
      pool = candidates.filter((k) => count(k) === top);
    }
    const totalWeight = pool.reduce((sum, k) => sum + count(k), 0);
    let r = rng() * totalWeight;
    let pick = pool[pool.length - 1] as GameCode;
    for (const k of pool) {
      r -= count(k);
      if (r < 0) {
        pick = k;
        break;
      }
    }
    const next = buckets.get(pick)?.pop();
    if (!next) break;
    out.push(next);
    run = pick === last ? run + 1 : 1;
    last = pick;
    remaining--;
  }
  return out;
}

export interface BuildStageOptions {
  /** Questions generated per word (default 2). */
  questionsPerWord?: number;
  /** Cap on consecutive questions of one game type (default 9). */
  maxRun?: number;
}

/**
 * Build the question list of one stage from its word ids. Games available are
 * the keys of `makers`. Each word gets `questionsPerWord` questions, using
 * different games where possible and spreading games evenly over the stage.
 * With two or more games, no more than `maxRun` consecutive questions share a
 * game. Pure: the same words, makers and rng state give the same result.
 */
export function buildStage<Q extends QuestionBase>(
  wordIds: readonly string[],
  makers: QuestionMakers<Q>,
  rng: Rng,
  options: BuildStageOptions = {},
): Q[] {
  const perWord = Math.max(
    1,
    options.questionsPerWord ?? DEFAULT_QUESTIONS_PER_WORD,
  );
  const maxRun = Math.max(1, options.maxRun ?? MAX_SAME_TYPE_RUN);
  const games = shuffle(
    GAME_CODES.filter((g) => makers[g] !== undefined),
    rng,
  );
  if (games.length === 0) return [];

  const questions: Q[] = [];
  wordIds.forEach((wordId, i) => {
    for (let j = 0; j < perWord; j++) {
      const game = games[(i * perWord + j) % games.length] as GameCode;
      const make = makers[game] as QuestionMaker<Q>;
      questions.push(make(wordId, `${wordId}:${game}:${j}`));
    }
  });
  return arrange(questions, maxRun, rng);
}

/**
 * Re-queue a missed question after the remaining ones (no penalty, it just
 * comes back at the end of the stage). `recent` is the already-asked tail
 * (include the missed question itself) so the same-type cap also holds across
 * the boundary. If appending would create a run over `maxRun`, the question
 * goes at the latest position that keeps the cap; if none exists it is still
 * appended. Returns a new array.
 */
export function requeueMissed<Q extends QuestionBase>(
  remaining: readonly Q[],
  missed: Q,
  recent: readonly Q[] = [],
  maxRun: number = MAX_SAME_TYPE_RUN,
): Q[] {
  const tail = recent.slice(-(maxRun + 1));
  for (let pos = remaining.length; pos >= 0; pos--) {
    const candidate = [
      ...remaining.slice(0, pos),
      missed,
      ...remaining.slice(pos),
    ];
    if (longestRun([...tail, ...candidate]) <= maxRun) return candidate;
  }
  return [...remaining, missed];
}
