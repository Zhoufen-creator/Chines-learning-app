import { segment } from '../../segment';
import { createRng, shuffle } from '../index';
import type { BuildQuestion, BuildSentence, MakerContext } from '../types';

export const MIN_BUILD_PIECES = 2;
export const MAX_BUILD_PIECES = 8;

/**
 * Splits a sentence into the pieces the learner arranges: segment tokens in
 * order, with punctuation and spaces dropped. Proper nouns stay one piece.
 */
export function buildPieces(
  zh: string,
  vocabulary: Iterable<string>,
  properNouns: Iterable<string> = [],
): string[] {
  return segment(zh, vocabulary, properNouns)
    .filter((token) => token.kind !== 'punctuation')
    .map((token) => token.text);
}

/**
 * Creates a sentence-ordering question for a word. The sentence is a dialogue
 * line containing the word, or else the word's example sentence. Returns null
 * when no candidate splits into 2 to 8 pieces.
 */
export function makeBuildQuestion(
  wordId: string,
  id: string,
  context: MakerContext,
): BuildQuestion | null {
  const word = context.words.get(wordId);
  if (!word) return null;

  const vocabulary = new Set<string>(context.knownHanzi);
  for (const w of context.words.values()) vocabulary.add(w.hanzi);
  vocabulary.add(word.hanzi);
  const properNouns = context.dialogue?.properNouns ?? [];

  const candidates: BuildSentence[] = [];
  const lines = (context.dialogue?.lines ?? []).filter((line) =>
    line.zh.includes(word.hanzi),
  );
  if (lines.length > 0) {
    const start = Math.min(
      lines.length - 1,
      Math.floor(context.rng() * lines.length),
    );
    for (let i = 0; i < lines.length; i++) {
      const line = lines[(start + i) % lines.length];
      if (line) candidates.push({ zh: line.zh, vi: line.vi });
    }
  }
  candidates.push({ zh: word.example.zh, vi: word.example.vi });

  for (const sentence of candidates) {
    const pieces = buildPieces(sentence.zh, vocabulary, properNouns);
    if (
      pieces.length >= MIN_BUILD_PIECES &&
      pieces.length <= MAX_BUILD_PIECES
    ) {
      return { id, game: 'build', wordId, sentence, pieces };
    }
  }
  return null;
}

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const SHUFFLE_ATTEMPTS = 20;

/**
 * Shuffles pieces for the bank, seeded from the question id so the order is
 * stable across re-renders. Never returns the correct order when the pieces
 * are not all identical.
 */
export function shufflePieces(
  pieces: readonly string[],
  seedText: string,
): string[] {
  const correct = pieces.join('');
  const rng = createRng(hashSeed(seedText));
  for (let attempt = 0; attempt < SHUFFLE_ATTEMPTS; attempt++) {
    const candidate = shuffle(pieces, rng);
    if (candidate.join('') !== correct) return candidate;
  }
  // Deterministic fallback: swap the first two pieces that differ.
  const out = [...pieces];
  for (let i = 0; i < out.length; i++) {
    const j = out.findIndex((piece, k) => k > i && piece !== out[i]);
    if (j !== -1) {
      const tmp = out[i] as string;
      out[i] = out[j] as string;
      out[j] = tmp;
      break;
    }
  }
  return out;
}
