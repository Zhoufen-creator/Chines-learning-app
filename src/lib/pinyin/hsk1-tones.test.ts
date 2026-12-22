import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getTones, tokenizePinyin } from './index';

interface WordRow {
  id: string;
  pinyin: string;
  tones: number[];
}

const words = JSON.parse(
  readFileSync(resolve(process.cwd(), 'content/hsk1/words.json'), 'utf8'),
) as WordRow[];

describe('HSK 1 words', () => {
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
