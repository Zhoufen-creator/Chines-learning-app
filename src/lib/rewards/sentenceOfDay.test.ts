import { describe, expect, it } from 'vitest';
import {
  localDateKey,
  pickSentenceOfDay,
  type CandidateSentence,
} from './sentenceOfDay';

const sentences: CandidateSentence[] = [
  { zh: '你好。', pinyin: 'Nǐ hǎo.', vi: 'Xin chào.' },
  { zh: '谢谢。', pinyin: 'Xièxie.', vi: 'Cảm ơn.' },
  { zh: '再见。', pinyin: 'Zàijiàn.', vi: 'Tạm biệt.' },
];
const TZ = 'Asia/Ho_Chi_Minh';

describe('sentence of the day (FR-9)', () => {
  it('FR-9: returns null for no candidates', () => {
    expect(
      pickSentenceOfDay([], new Date('2026-05-01T05:00:00Z'), TZ),
    ).toBeNull();
  });

  it('FR-9: is stable within one local day', () => {
    const morning = pickSentenceOfDay(
      sentences,
      new Date('2026-05-01T00:30:00+07:00'),
      TZ,
    );
    const night = pickSentenceOfDay(
      sentences,
      new Date('2026-05-01T23:59:00+07:00'),
      TZ,
    );
    expect(morning).toBe(night);
  });

  it('FR-9: changes on the next local day', () => {
    const day1 = pickSentenceOfDay(
      sentences,
      new Date('2026-05-01T12:00:00+07:00'),
      TZ,
    );
    const day2 = pickSentenceOfDay(
      sentences,
      new Date('2026-05-02T12:00:00+07:00'),
      TZ,
    );
    expect(day2).not.toBe(day1);
  });

  it('FR-9: uses the local date of the given time zone, not UTC', () => {
    // 20:00 UTC on 1 May is already 2 May in Ho Chi Minh City.
    const instant = new Date('2026-05-01T20:00:00Z');
    expect(localDateKey(instant, TZ)).toBe('2026-05-02');
    expect(localDateKey(instant, 'UTC')).toBe('2026-05-01');
    expect(pickSentenceOfDay(sentences, instant, TZ)).toBe(
      pickSentenceOfDay(sentences, new Date('2026-05-02T08:00:00+07:00'), TZ),
    );
  });

  it('FR-9: a single candidate is always returned', () => {
    const only = sentences[0] as CandidateSentence;
    expect(
      pickSentenceOfDay([only], new Date('2026-05-01T05:00:00Z'), TZ),
    ).toBe(only);
  });
});
