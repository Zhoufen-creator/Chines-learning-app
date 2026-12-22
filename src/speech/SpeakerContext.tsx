/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useSettingsStore } from '../state/settingsStore';
import { NullSpeaker } from './NullSpeaker';
import { SPEECH_RATE_FACTOR, type Speaker, type SpeechRate } from './Speaker';
import { WebSpeechSpeaker } from './WebSpeechSpeaker';

const SHARED_NULL_SPEAKER = new NullSpeaker();

const SpeakerContext = createContext<Speaker | null>(null);

function createDefaultSpeaker(): Speaker {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return new WebSpeechSpeaker(window.speechSynthesis);
  }
  return SHARED_NULL_SPEAKER;
}

interface SpeakerProviderProps {
  /** Override for tests; defaults to the browser voice or a NullSpeaker. */
  speaker?: Speaker;
  children: ReactNode;
}

/**
 * Passes the speech-rate setting as a factor on every call. The factor is read
 * when speaking, so changing the setting needs no new speaker. Factor 1 is not
 * passed at all, so the "normal" setting behaves exactly as before.
 */
function withRateSetting(inner: Speaker): Speaker {
  return {
    speak: (text: string, rate?: SpeechRate) => {
      const factor = SPEECH_RATE_FACTOR[useSettingsStore.getState().speechRate];
      return factor === 1
        ? inner.speak(text, rate)
        : inner.speak(text, rate, factor);
    },
    cancel: () => inner.cancel(),
    hasChineseVoice: () => inner.hasChineseVoice(),
  };
}

export function SpeakerProvider({ speaker, children }: SpeakerProviderProps) {
  const [fallback] = useState(() => (speaker ? null : createDefaultSpeaker()));
  const base = speaker ?? fallback;
  const value = useMemo(() => (base ? withRateSetting(base) : null), [base]);
  return (
    <SpeakerContext.Provider value={value}>{children}</SpeakerContext.Provider>
  );
}

/** Outside a provider this returns a shared NullSpeaker, so it never throws. */
export function useSpeaker(): Speaker {
  return useContext(SpeakerContext) ?? SHARED_NULL_SPEAKER;
}

/** null while checking, then whether a zh-CN voice exists. */
export function useHasVoice(): boolean | null {
  const speaker = useSpeaker();
  const [answer, setAnswer] = useState<{
    speaker: Speaker;
    hasVoice: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    speaker.hasChineseVoice().then(
      (hasVoice) => {
        if (active) setAnswer({ speaker, hasVoice });
      },
      () => {
        if (active) setAnswer({ speaker, hasVoice: false });
      },
    );
    return () => {
      active = false;
    };
  }, [speaker]);

  return answer && answer.speaker === speaker ? answer.hasVoice : null;
}
