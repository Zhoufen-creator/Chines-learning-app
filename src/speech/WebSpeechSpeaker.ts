import {
  SPEECH_LANG,
  resolveSpeechRate,
  type Speaker,
  type SpeechRate,
} from './Speaker';

const DEFAULT_VOICE_TIMEOUT_MS = 1500;

function isChineseVoice(voice: SpeechSynthesisVoice): boolean {
  // Android reports "zh_CN"; normalise before comparing.
  return voice.lang.replace('_', '-').toLowerCase() === 'zh-cn';
}

/** Speaker backed by `window.speechSynthesis`. Only this file touches it. */
export class WebSpeechSpeaker implements Speaker {
  private readonly pending = new Set<() => void>();
  private voiceFound = false;

  constructor(
    private readonly synth: SpeechSynthesis,
    private readonly voiceTimeoutMs: number = DEFAULT_VOICE_TIMEOUT_MS,
  ) {}

  speak(
    text: string,
    rate: SpeechRate = 'normal',
    rateFactor = 1,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = (): void => {
        this.pending.delete(done);
        resolve();
      };
      // Holding `done` (and so the utterance) here also keeps the utterance
      // from being garbage collected before its end event in some browsers.
      this.pending.add(done);
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = SPEECH_LANG;
        utterance.rate = resolveSpeechRate(rate, rateFactor);
        const voice = this.synth.getVoices().find(isChineseVoice);
        if (voice) utterance.voice = voice;
        utterance.onend = done;
        utterance.onerror = done;
        this.synth.speak(utterance);
      } catch {
        done();
      }
    });
  }

  cancel(): void {
    try {
      this.synth.cancel();
    } catch {
      // Ignore: we still release waiting callers below.
    }
    // Some browsers do not fire an event for cancelled utterances.
    for (const done of [...this.pending]) done();
  }

  hasChineseVoice(): Promise<boolean> {
    if (this.voiceFound) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const check = (): boolean => {
        try {
          return this.synth.getVoices().some(isChineseVoice);
        } catch {
          return false;
        }
      };
      if (check()) {
        this.voiceFound = true;
        resolve(true);
        return;
      }
      const timer = setTimeout(() => {
        finish(false);
      }, this.voiceTimeoutMs);
      const finish = (result: boolean): void => {
        clearTimeout(timer);
        this.synth.removeEventListener('voiceschanged', onChanged);
        if (result) this.voiceFound = true;
        resolve(result);
      };
      const onChanged = (): void => {
        if (check()) finish(true);
      };
      this.synth.addEventListener('voiceschanged', onChanged);
    });
  }
}
