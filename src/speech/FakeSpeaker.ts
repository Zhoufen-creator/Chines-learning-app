import type { Speaker, SpeechRate } from './Speaker';

export interface SpokenCall {
  text: string;
  rate: SpeechRate;
}

/** Test double: records what was spoken and never touches the browser. */
export class FakeSpeaker implements Speaker {
  readonly spoken: SpokenCall[] = [];
  cancelCount = 0;
  private readonly hasVoice: boolean;

  constructor(options: { hasVoice?: boolean } = {}) {
    this.hasVoice = options.hasVoice ?? true;
  }

  speak(text: string, rate: SpeechRate = 'normal'): Promise<void> {
    this.spoken.push({ text, rate });
    return Promise.resolve();
  }

  cancel(): void {
    this.cancelCount += 1;
  }

  hasChineseVoice(): Promise<boolean> {
    return Promise.resolve(this.hasVoice);
  }
}
