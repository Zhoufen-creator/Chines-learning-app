/** Speaking speed: slow is for listening practice (FR-5). */
export type SpeechRate = 'normal' | 'slow';

export interface Speaker {
  /**
   * Speak `text` in Mandarin. Resolves when speech ends, fails or is
   * cancelled. Never rejects. `rateFactor` (default 1) scales the speed from
   * the speech-rate setting.
   */
  speak(text: string, rate?: SpeechRate, rateFactor?: number): Promise<void>;
  /** Stop current and queued speech; pending `speak` promises resolve. */
  cancel(): void;
  /**
   * Whether a zh-CN voice is available. Waits briefly for the browser to
   * load its voices list before answering false.
   */
  hasChineseVoice(): Promise<boolean>;
}

/** Language tag used for every utterance. */
export const SPEECH_LANG = 'zh-CN';

/** Web Speech `rate` per speed; slow is clearly slower than normal. */
export const SPEECH_RATE_VALUE: Record<SpeechRate, number> = {
  normal: 1,
  slow: 0.6,
};

/** Multiplier on SPEECH_RATE_VALUE for the speech-rate setting (Chậm / Thường / Nhanh). */
export const SPEECH_RATE_FACTOR = {
  slow: 0.8,
  normal: 1,
  fast: 1.2,
} as const;

/** Web Speech accepts 0.1 to 10; stay well inside it. */
const MIN_RATE = 0.1;
const MAX_RATE = 2;

/** Final Web Speech rate for a speed and a setting factor, clamped to a safe range. */
export function resolveSpeechRate(rate: SpeechRate, factor = 1): number {
  const value =
    SPEECH_RATE_VALUE[rate] * (Number.isFinite(factor) ? factor : 1);
  return Math.min(MAX_RATE, Math.max(MIN_RATE, value));
}
