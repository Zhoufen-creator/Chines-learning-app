import type { Page } from '@playwright/test';

export interface RecordedUtterance {
  text: string;
  rate: number;
  lang: string;
}

type SpeechWindow = Window & {
  __spokenUtterances?: RecordedUtterance[];
  __speechCancelCount?: number;
};

/**
 * Runs inside the page before any app script. Replaces speechSynthesis and
 * SpeechSynthesisUtterance with fakes that record each utterance on
 * `window.__spokenUtterances` and fire `end` asynchronously.
 */
function installFakeSpeech(withZhVoice: boolean): void {
  const w = window as SpeechWindow;
  w.__spokenUtterances = [];
  w.__speechCancelCount = 0;

  class FakeUtterance {
    text: string;
    lang = '';
    rate = 1;
    pitch = 1;
    volume = 1;
    voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(text = '') {
      this.text = text;
    }
  }

  const voices = [
    { lang: 'en-US', name: 'Fake English', default: true, localService: true },
    ...(withZhVoice
      ? [
          {
            lang: 'zh-CN',
            name: 'Fake Mandarin',
            default: false,
            localService: true,
          },
        ]
      : []),
  ];

  class FakeSynth extends EventTarget {
    speaking = false;
    pending = false;
    paused = false;
    getVoices(): unknown[] {
      return voices;
    }
    speak(utterance: FakeUtterance): void {
      w.__spokenUtterances?.push({
        text: utterance.text,
        rate: utterance.rate,
        lang: utterance.lang,
      });
      setTimeout(() => {
        utterance.onend?.();
      }, 0);
    }
    cancel(): void {
      w.__speechCancelCount = (w.__speechCancelCount ?? 0) + 1;
    }
    pause(): void {}
    resume(): void {}
  }

  Object.defineProperty(window, 'SpeechSynthesisUtterance', {
    value: FakeUtterance,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'speechSynthesis', {
    value: new FakeSynth(),
    configurable: true,
  });
}

/** Browser has a zh-CN voice; utterances are recorded and end at once. */
export async function installSpeechWithVoice(page: Page): Promise<void> {
  await page.addInitScript(installFakeSpeech, true);
}

/** Browser has voices but none for zh-CN (FR-15 fallback path). */
export async function installSpeechWithoutVoice(page: Page): Promise<void> {
  await page.addInitScript(installFakeSpeech, false);
}

/** Utterances the app has spoken so far, in order. */
export async function getSpokenUtterances(
  page: Page,
): Promise<RecordedUtterance[]> {
  return page.evaluate(() => (window as SpeechWindow).__spokenUtterances ?? []);
}
