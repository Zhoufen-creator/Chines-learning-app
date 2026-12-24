import type { Character, Dialogue, Word } from '../../data/schema';
import { stripTones, tokenizePinyin } from '../pinyin';
import { createSegmenter, type TokenKind } from '../segment';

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

const HAN_RE = /^\p{Script=Han}$/u;
const SKIPPED_RE = /^[\p{P}\p{S}\s]$/u;
const ERHUA_CHAR = '儿';

/** Pinyin syllable text in a form that compares equal across case and Unicode forms. */
function normalizeSyllable(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

function lineSyllables(pinyin: string): string[] {
  return tokenizePinyin(pinyin).flatMap((t) =>
    t.type === 'syllable' ? [normalizeSyllable(t.text)] : [],
  );
}

/** The syllables of a line and which syllable each Chinese character belongs to. */
interface LineAlignment {
  syllables: readonly string[];
  /** Per character of the line: syllable index, or null for punctuation. */
  charSyllable: readonly (number | null)[];
}

/**
 * Aligns the characters of a line with the syllables of its pinyin. Every Han
 * character takes one syllable; an erhua 儿 after a syllable ending in "r"
 * shares that syllable. Returns null when the counts do not agree or the line
 * holds a character that is neither Han nor punctuation.
 */
function alignLine(zh: string, pinyin: string): LineAlignment | null {
  const syllables = lineSyllables(pinyin);
  const chars = Array.from(zh);
  const charSyllable: (number | null)[] = [];
  let next = 0;
  let previous: number | null = null;
  for (const ch of chars) {
    if (SKIPPED_RE.test(ch)) {
      charSyllable.push(null);
      previous = null;
      continue;
    }
    if (!HAN_RE.test(ch)) return null;
    if (ch === ERHUA_CHAR && previous !== null) {
      const plain = stripTones(syllables[previous] ?? '');
      if (plain.endsWith('r') && plain !== 'er') {
        charSyllable.push(previous);
        previous = null;
        continue;
      }
    }
    if (next >= syllables.length) return null;
    charSyllable.push(next);
    previous = next;
    next += 1;
  }
  return next === syllables.length ? { syllables, charSyllable } : null;
}

/** The reading of characters [start, end) of the line, or null when unaligned. */
function readingAt(
  alignment: LineAlignment,
  start: number,
  end: number,
): string | null {
  const indices = new Set<number>();
  for (let i = start; i < end; i++) {
    const syllable = alignment.charSyllable[i];
    if (syllable !== null && syllable !== undefined) indices.add(syllable);
  }
  if (indices.size === 0) return null;
  return [...indices]
    .sort((a, b) => a - b)
    .map((i) => alignment.syllables[i] ?? '')
    .join('');
}

function wordReading(word: Word): string {
  return lineSyllables(word.pinyin).join('');
}

/**
 * Prepares a dialogue for the reader: resolves speaker names and splits each
 * line into tokens, linking every vocabulary word to its Word. Proper nouns,
 * numbers, punctuation and unknown characters stay unlinked.
 * When several words share the same hanzi (homographs such as 长 cháng and
 * zhǎng), the one whose pinyin matches that place in the line is linked; if the
 * line cannot be aligned or nothing matches, the first word with that hanzi is.
 * `words` should hold the words of the dialogue's level and lower.
 */
export function buildDialogueView(
  dialogue: Dialogue,
  characters: readonly Character[],
  words: readonly Word[],
): DialogueView {
  const byHanzi = new Map<string, Word[]>();
  for (const word of words) {
    const group = byHanzi.get(word.hanzi);
    if (group) group.push(word);
    else byHanzi.set(word.hanzi, [word]);
  }
  const segmenter = createSegmenter(byHanzi.keys(), dialogue.properNouns);
  const names = new Map(characters.map((c) => [c.id, c.nameVi]));

  const lines = dialogue.lines.map((line, index): DialogueLineView => {
    let alignment: LineAlignment | null | undefined;
    let offset = 0;
    const tokens = segmenter.segment(line.zh).map((token): LineToken => {
      const start = offset;
      offset += Array.from(token.text).length;
      let word: Word | null = null;
      if (token.kind === 'word') {
        const candidates = byHanzi.get(token.text) ?? [];
        word = candidates[0] ?? null;
        if (candidates.length > 1) {
          alignment ??= alignLine(line.zh, line.pinyin);
          const reading = alignment
            ? readingAt(alignment, start, offset)
            : null;
          if (reading !== null) {
            word = candidates.find((c) => wordReading(c) === reading) ?? word;
          }
        }
      }
      return { text: token.text, kind: token.kind, word };
    });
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
