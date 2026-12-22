import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeSpeaker } from './FakeSpeaker';
import { NullSpeaker } from './NullSpeaker';
import type { Speaker } from './Speaker';
import { SpeakerProvider, useHasVoice, useSpeaker } from './SpeakerContext';

let seen: Speaker | null = null;

function Probe() {
  const speaker = useSpeaker();
  useEffect(() => {
    seen = speaker;
  }, [speaker]);
  const hasVoice = useHasVoice();
  return <p>{hasVoice === null ? 'checking' : String(hasVoice)}</p>;
}

describe('SpeakerContext', () => {
  it('returns a NullSpeaker outside a provider', async () => {
    render(<Probe />);
    expect(seen).toBeInstanceOf(NullSpeaker);
    expect(await screen.findByText('false')).toBeInTheDocument();
  });

  it('returns the injected speaker and goes from null to true', async () => {
    const fake = new FakeSpeaker({ hasVoice: true });
    render(
      <SpeakerProvider speaker={fake}>
        <Probe />
      </SpeakerProvider>,
    );
    expect(seen).not.toBeInstanceOf(NullSpeaker);
    void seen?.speak('你好');
    expect(fake.spoken).toEqual([{ text: '你好', rate: 'normal' }]);
    expect(screen.getByText('checking')).toBeInTheDocument();
    expect(await screen.findByText('true')).toBeInTheDocument();
  });

  it('reports false for a speaker without a voice', async () => {
    render(
      <SpeakerProvider speaker={new FakeSpeaker({ hasVoice: false })}>
        <Probe />
      </SpeakerProvider>,
    );
    expect(screen.getByText('checking')).toBeInTheDocument();
    expect(await screen.findByText('false')).toBeInTheDocument();
  });
});
