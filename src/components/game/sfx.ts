import { useSettingsStore } from '../../state/settingsStore';

/** Browsers that still ship the prefixed constructor. */
type AudioContextConstructor = new () => AudioContext;

interface AudioGlobals {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

/** One note of a feedback sound. */
interface Note {
  readonly frequency: number;
  readonly start: number;
  readonly duration: number;
}

const CORRECT_NOTES: readonly Note[] = [
  { frequency: 660, start: 0, duration: 0.09 },
  { frequency: 880, start: 0.09, duration: 0.14 },
];
const INCORRECT_NOTES: readonly Note[] = [
  { frequency: 300, start: 0, duration: 0.12 },
  { frequency: 220, start: 0.12, duration: 0.18 },
];
const VOLUME = 0.12;

let shared: AudioContext | null = null;

function audioContext(): AudioContext | null {
  const globals = globalThis as unknown as AudioGlobals;
  const Ctor = globals.AudioContext ?? globals.webkitAudioContext;
  if (Ctor === undefined) return null;
  if (shared === null) shared = new Ctor();
  return shared;
}

/**
 * Plays a short rising (correct) or falling (incorrect) tone made with an
 * oscillator. Silent when sound effects are off or Web Audio is missing; never
 * throws, because a sound must not break the lesson.
 */
export function playFeedbackSound(correct: boolean): void {
  if (!useSettingsStore.getState().soundEffects) return;
  try {
    const ctx = audioContext();
    if (ctx === null) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const begin = ctx.currentTime;
    for (const note of correct ? CORRECT_NOTES : INCORRECT_NOTES) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const from = begin + note.start;
      const to = from + note.duration;
      oscillator.type = 'sine';
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(VOLUME, from);
      gain.gain.exponentialRampToValueAtTime(0.0001, to);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(from);
      oscillator.stop(to);
    }
  } catch {
    // Audio is optional.
  }
}

/** Forgets the shared AudioContext (used by tests). */
export function resetSfx(): void {
  shared = null;
}
