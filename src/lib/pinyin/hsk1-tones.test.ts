import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getTones, tokenizePinyin } from './index';

interface WordRow {
  id: string;
  pinyin: string;
  tones: number[];
}

const LEVELS = [1, 2, 3] as const;

/** Every content/hsk<level>/words.json that exists; a level may not have one. */
const levels = LEVELS.flatMap((level) => {
  const file = resolve(process.cwd(), `content/hsk${level}/words.json`);
  if (!existsSync(file)) return [];
  const words = JSON.parse(readFileSync(file, 'utf8')) as WordRow[];
  return [{ level, words }];
});

describe('content words.json files', () => {
  it('includes HSK 1', () => {
    expect(levels.map((l) => l.level)).toContain(1);
  });
});

describe.each(levels)('HSK $level words', ({ words }) => {
  it('has words to check', () => {
    expect(words.length).toBeGreaterThan(0);
  });

  it('extracts the tones field from every pinyin (FR-5)', () => {
    const mismatches = words
      .filter((w) => getTones(w.pinyin).join() !== w.tones.join())
      .map((w) => `${w.id} ${w.pinyin}`);
    expect(mismatches).toEqual([]);
  });

  it('the tokenizer agrees with the tones field', () => {
    const mismatches = words
      .filter((w) => {
        const tones = tokenizePinyin(w.pinyin).flatMap((t) =>
          t.type === 'syllable' ? [t.tone] : [],
        );
        return tones.join() !== w.tones.join();
      })
      .map((w) => `${w.id} ${w.pinyin}`);
    expect(mismatches).toEqual([]);
  });
});
