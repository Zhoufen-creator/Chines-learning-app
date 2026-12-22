import type { Speaker, SpeechRate } from './Speaker';

export interface SpokenCall {
  text: string;
  rate: SpeechRate;
  /** Only present when the call passed a factor. */
  rateFactor?: number;
}

/** Test double: records what was spoken and never touches the browser. */
export class FakeSpeaker implements Speaker {
  readonly spoken: SpokenCall[] = [];
  cancelCount = 0;
  private readonly hasVoice: boolean;

  constructor(options: { hasVoice?: boolean } = {}) {
    this.hasVoice = options.hasVoice ?? true;
  }

  speak(
    text: string,
    rate: SpeechRate = 'normal',
    rateFactor?: number,
  ): Promise<void> {
    this.spoken.push(
      rateFactor === undefined ? { text, rate } : { text, rate, rateFactor },
    );
    return Promise.resolve();
  }

  cancel(): void {
    this.cancelCount += 1;
  }

  hasChineseVoice(): Promise<boolean> {
    return Promise.resolve(this.hasVoice);
  }
}
