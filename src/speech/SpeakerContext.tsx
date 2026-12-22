/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { NullSpeaker } from './NullSpeaker';
import type { Speaker } from './Speaker';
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

export function SpeakerProvider({ speaker, children }: SpeakerProviderProps) {
  const [fallback] = useState(() => (speaker ? null : createDefaultSpeaker()));
  const value = speaker ?? fallback;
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
