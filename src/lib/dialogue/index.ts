import type { Character, Dialogue, Word } from '../../data/schema';
import { segment, type TokenKind } from '../segment';

/** One piece of a dialogue line; only `word` tokens carry a Word. */
export interface LineToken {
  text: string;
  kind: TokenKind;
  /** The vocabulary entry for a `word` token; null for everything else. */
  word: Word | null;
}

export interface DialogueLineView {
  index: number;
  speakerId: string;
  /** Vietnamese display name of the speaker (falls back to the id). */
  speakerName: string;
  zh: string;
  pinyin: string;
  vi: string;
  tokens: LineToken[];
}

export interface DialogueView {
  id: string;
  episode: number;
  title: string;
  lines: DialogueLineView[];
}

/**
 * Prepares a dialogue for the reader: resolves speaker names and splits each
 * line into tokens, linking every vocabulary word to its Word. Proper nouns,
 * numbers, punctuation and unknown characters stay unlinked.
 * `words` should hold the words of the dialogue's level and lower.
 */
export function buildDialogueView(
  dialogue: Dialogue,
  characters: readonly Character[],
  words: readonly Word[],
): DialogueView {
  const byHanzi = new Map<string, Word>();
  for (const word of words) {
    if (!byHanzi.has(word.hanzi)) byHanzi.set(word.hanzi, word);
  }
  const names = new Map(characters.map((c) => [c.id, c.nameVi]));

  const lines = dialogue.lines.map((line, index): DialogueLineView => {
    const tokens = segment(line.zh, byHanzi.keys(), dialogue.properNouns).map(
      (token): LineToken => ({
        text: token.text,
        kind: token.kind,
        word: token.kind === 'word' ? (byHanzi.get(token.text) ?? null) : null,
      }),
    );
    return {
      index,
      speakerId: line.speaker,
      speakerName: names.get(line.speaker) ?? line.speaker,
      zh: line.zh,
      pinyin: line.pinyin,
      vi: line.vi,
      tokens,
    };
  });

  return {
    id: dialogue.id,
    episode: dialogue.episode,
    title: dialogue.title,
    lines,
  };
}
