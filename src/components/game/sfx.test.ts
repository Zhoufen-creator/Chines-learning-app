import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '../../state/settingsStore';
import { playFeedbackSound, resetSfx } from './sfx';

function stubAudioContext() {
  const start = vi.fn();
  const create = vi.fn();
  class FakeAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    constructor() {
      create();
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { value: 0 },
        connect: vi.fn(),
        start,
        stop: vi.fn(),
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return { start, create };
}

beforeEach(() => {
  resetSfx();
  useSettingsStore.getState().setSoundEffects(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('playFeedbackSound', () => {
  it('plays nothing when sound effects are off', () => {
    const audio = stubAudioContext();
    useSettingsStore.getState().setSoundEffects(false);
    playFeedbackSound(true);
    expect(audio.create).not.toHaveBeenCalled();
    expect(audio.start).not.toHaveBeenCalled();
  });

  it('plays nothing and does not throw when AudioContext is undefined', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    expect(() => playFeedbackSound(false)).not.toThrow();
  });

  it('plays two notes through an oscillator when enabled', () => {
    const audio = stubAudioContext();
    playFeedbackSound(true);
    expect(audio.create).toHaveBeenCalledTimes(1);
    expect(audio.start).toHaveBeenCalledTimes(2);
  });
});
