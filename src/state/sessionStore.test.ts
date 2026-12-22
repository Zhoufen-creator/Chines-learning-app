import { beforeEach, describe, expect, it } from 'vitest';
import type { Question } from '../lib/session';
import { useSessionStore } from './sessionStore';

const flash: Question = { id: 'a:flashcard:0', game: 'flashcard', wordId: 'a' };
const pick: Question = {
  id: 'b:listen-pick:0',
  game: 'listen-pick',
  wordId: 'b',
  choiceIds: ['a', 'b', 'c', 'd'],
};
const tone: Question = {
  id: 'c:tone:0',
  game: 'tone',
  wordId: 'c',
  syllableIndex: 0,
};

beforeEach(() => useSessionStore.getState().reset());

describe('sessionStore', () => {
  it('queues any question variant and re-queues a wrong answer at the end', () => {
    const store = useSessionStore.getState();
    store.startStage('s', [flash, pick, tone], 3);
    expect(useSessionStore.getState().queue).toEqual([flash, pick, tone]);

    useSessionStore.getState().completeAnswer('s', false);
    const after = useSessionStore.getState();
    expect(after.queue).toEqual([pick, tone, flash]);
    expect(after.missedWordIds).toEqual(['a']);
    expect(after.finished).toBe(false);

    useSessionStore.getState().completeAnswer('s', true);
    useSessionStore.getState().completeAnswer('s', true);
    useSessionStore.getState().completeAnswer('s', true);
    const done = useSessionStore.getState();
    expect(done.queue).toEqual([]);
    expect(done.finished).toBe(true);
  });

  it('counts consecutive correct answers and resets after a wrong one', () => {
    useSessionStore.getState().startStage('s', [flash, pick, tone], 3);
    expect(useSessionStore.getState().combo).toBe(0);
    useSessionStore.getState().completeAnswer('s', true);
    useSessionStore.getState().completeAnswer('s', true);
    expect(useSessionStore.getState().combo).toBe(2);
    useSessionStore.getState().completeAnswer('s', false);
    expect(useSessionStore.getState().combo).toBe(0);
    useSessionStore.getState().completeAnswer('s', true);
    expect(useSessionStore.getState().combo).toBe(1);
  });

  it('starts every stage with a zero combo', () => {
    useSessionStore.getState().startStage('s', [flash, pick], 2);
    useSessionStore.getState().completeAnswer('s', true);
    useSessionStore.getState().startStage('t', [flash], 1);
    expect(useSessionStore.getState().combo).toBe(0);
  });
});
