import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSpeaker } from './FakeSpeaker';
import { NullSpeaker } from './NullSpeaker';
import { WebSpeechSpeaker } from './WebSpeechSpeaker';

class StubUtterance {
  text: string;
  lang = '';
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function voice(lang: string, name = lang): SpeechSynthesisVoice {
  return { lang, name } as SpeechSynthesisVoice;
}

class StubSynth extends EventTarget {
  voices: SpeechSynthesisVoice[] = [];
  spoken: StubUtterance[] = [];
  cancelled = 0;
  getVoices(): SpeechSynthesisVoice[] {
    return this.voices;
  }
  speak(u: StubUtterance): void {
    this.spoken.push(u);
  }
  cancel(): void {
    this.cancelled += 1;
  }
}

function make(synth: StubSynth, timeout?: number): WebSpeechSpeaker {
  return new WebSpeechSpeaker(synth as unknown as SpeechSynthesis, timeout);
}

beforeEach(() => {
  vi.stubGlobal('SpeechSynthesisUtterance', StubUtterance);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('WebSpeechSpeaker speak', () => {
  it('uses lang zh-CN, a zh-CN voice and a slower rate for slow', () => {
    const synth = new StubSynth();
    const zh = voice('zh-CN', 'Mandarin');
    synth.voices = [voice('en-US'), zh];
    const speaker = make(synth);

    void speaker.speak('你好');
    void speaker.speak('你好', 'slow');

    const [normal, slow] = synth.spoken;
    expect(normal?.text).toBe('你好');
    expect(normal?.lang).toBe('zh-CN');
    expect(normal?.voice).toBe(zh);
    expect(slow?.lang).toBe('zh-CN');
    expect(slow?.rate).toBeLessThan(normal?.rate ?? 0);
  });

  it('accepts an underscore language tag and still speaks without a voice', () => {
    const synth = new StubSynth();
    const zh = voice('zh_CN');
    synth.voices = [zh];
    const speaker = make(synth);
    void speaker.speak('好');
    expect(synth.spoken[0]?.voice).toBe(zh);

    const bare = new StubSynth();
    void make(bare).speak('好');
    expect(bare.spoken[0]?.voice).toBeNull();
    expect(bare.spoken[0]?.lang).toBe('zh-CN');
  });

  it('resolves on end', async () => {
    const synth = new StubSynth();
    const promise = make(synth).speak('好');
    synth.spoken[0]?.onend?.();
    await expect(promise).resolves.toBeUndefined();
  });

  it('resolves on error', async () => {
    const synth = new StubSynth();
    const promise = make(synth).speak('好');
    synth.spoken[0]?.onerror?.();
    await expect(promise).resolves.toBeUndefined();
  });

  it('resolves after cancel even when no event fires', async () => {
    const synth = new StubSynth();
    const speaker = make(synth);
    const promise = speaker.speak('好');
    speaker.cancel();
    await expect(promise).resolves.toBeUndefined();
    expect(synth.cancelled).toBe(1);
  });

  it('does not reject when the browser throws', async () => {
    const synth = new StubSynth();
    synth.speak = () => {
      throw new Error('boom');
    };
    synth.cancel = () => {
      throw new Error('boom');
    };
    const speaker = make(synth);
    await expect(speaker.speak('好')).resolves.toBeUndefined();
    expect(() => {
      speaker.cancel();
    }).not.toThrow();
  });
});

describe('WebSpeechSpeaker hasChineseVoice', () => {
  it('is true at once when a zh-CN voice is listed', async () => {
    const synth = new StubSynth();
    synth.voices = [voice('zh-CN')];
    await expect(make(synth).hasChineseVoice()).resolves.toBe(true);
  });

  it('is false when no zh-CN voice appears before the timeout', async () => {
    vi.useFakeTimers();
    const synth = new StubSynth();
    synth.voices = [voice('en-US')];
    const result = make(synth, 1000).hasChineseVoice();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe(false);
  });

  it('is true when a voice arrives later via voiceschanged', async () => {
    vi.useFakeTimers();
    const synth = new StubSynth();
    const result = make(synth, 1000).hasChineseVoice();
    await vi.advanceTimersByTimeAsync(400);
    synth.voices = [voice('zh-CN')];
    synth.dispatchEvent(new Event('voiceschanged'));
    await expect(result).resolves.toBe(true);
  });

  it('ignores voiceschanged that adds no zh-CN voice', async () => {
    vi.useFakeTimers();
    const synth = new StubSynth();
    const result = make(synth, 1000).hasChineseVoice();
    synth.voices = [voice('ja-JP')];
    synth.dispatchEvent(new Event('voiceschanged'));
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe(false);
  });
});

describe('NullSpeaker', () => {
  it('has no voice and resolves speak immediately', async () => {
    const speaker = new NullSpeaker();
    await expect(speaker.hasChineseVoice()).resolves.toBe(false);
    await expect(speaker.speak()).resolves.toBeUndefined();
    expect(() => {
      speaker.cancel();
    }).not.toThrow();
  });
});

describe('FakeSpeaker', () => {
  it('records text and rate and honours the voice option', async () => {
    const speaker = new FakeSpeaker();
    await speaker.speak('你好');
    await speaker.speak('再见', 'slow');
    speaker.cancel();
    expect(speaker.spoken).toEqual([
      { text: '你好', rate: 'normal' },
      { text: '再见', rate: 'slow' },
    ]);
    expect(speaker.cancelCount).toBe(1);
    await expect(speaker.hasChineseVoice()).resolves.toBe(true);
    await expect(
      new FakeSpeaker({ hasVoice: false }).hasChineseVoice(),
    ).resolves.toBe(false);
  });
});
