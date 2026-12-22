import type { Speaker } from './Speaker';

/** Used when speech is unavailable: no voice, speaking is a no-op. */
export class NullSpeaker implements Speaker {
  speak(): Promise<void> {
    return Promise.resolve();
  }

  cancel(): void {
    // Nothing is ever playing.
  }

  hasChineseVoice(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
