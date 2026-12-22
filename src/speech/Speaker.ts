/** Speaking speed: slow is for listening practice (FR-5). */
export type SpeechRate = 'normal' | 'slow';

export interface Speaker {
  /**
   * Speak `text` in Mandarin. Resolves when speech ends, fails or is
   * cancelled. Never rejects.
   */
  speak(text: string, rate?: SpeechRate): Promise<void>;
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
