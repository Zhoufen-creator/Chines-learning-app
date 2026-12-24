import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ContentProvider } from '../../data/content/ContentContext';
import type { ContentRepository } from '../../data/content/ContentRepository';
import { MemoryProgressStore } from '../../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../../data/progress/ProgressContext';
import type {
  CardRecord,
  LessonProgressRecord,
} from '../../data/progress/ProgressStore';
import type { Lesson } from '../../data/schema';
import { SRS_STATE, createCard } from '../../lib/srs';
import { useRewardsCheck } from './useRewardsCheck';

const AT = '2026-01-01T00:00:00Z';

function makeLesson(id: string, level: 1 | 2 | 3): Lesson {
  return {
    id,
    level,
    order: 1,
    title: id,
    topic: id,
    mapStop: id,
    wordIds: [],
    dialogueId: `${id}-d`,
    grammarNotes: [],
  };
}

function makeContent(lessons: Lesson[]): ContentRepository {
  return {
    getLevel: vi.fn(async () => null),
    getLessons: async (level) => lessons.filter((l) => l.level === level),
    getLesson: async () => null,
    getWords: async () => [],
    getDialogue: async () => null,
    getCharacters: async () => [],
    getSearchIndex: async () => [],
  };
}

function lessonDone(lessonId: string): LessonProgressRecord {
  return {
    lessonId,
    completedParts: [],
    bestQuizScore: null,
    completedAt: AT,
    updatedAt: AT,
  };
}

function masteredCards(count: number): CardRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    ...createCard(`h1-${i}`, new Date(AT)),
    state: SRS_STATE.Review,
    updatedAt: AT,
  }));
}

function setup(store: MemoryProgressStore, lessons: Lesson[]) {
  const content = makeContent(lessons);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ContentProvider repository={content}>
      <ProgressProvider store={store}>{children}</ProgressProvider>
    </ContentProvider>
  );
  const check = renderHook(() => useRewardsCheck(), { wrapper }).result.current;
  return Object.assign(check, { content });
}

describe('useRewardsCheck', () => {
  it('unlocks first-lesson once and not again on a second check', async () => {
    const store = new MemoryProgressStore({
      lessonProgress: [lessonDone('h1-l01')],
    });
    const check = setup(store, [
      makeLesson('h1-l01', 1),
      makeLesson('h1-l02', 1),
    ]);

    expect(await check()).toEqual(['first-lesson']);
    expect(await check()).toEqual([]);
    expect((await store.getAchievements()).map((a) => a.id)).toEqual([
      'first-lesson',
    ]);
  });

  it('unlocks a leg badge when every lesson of the level is completed', async () => {
    const store = new MemoryProgressStore({
      lessonProgress: [lessonDone('h1-l01')],
    });
    const check = setup(store, [makeLesson('h1-l01', 1)]);
    expect(await check()).toEqual(['first-lesson', 'leg-1']);
  });

  it('unlocks words-100 when 100 words are mastered', async () => {
    const store = new MemoryProgressStore({ cards: masteredCards(100) });
    const check = setup(store, []);
    expect(await check()).toEqual(['words-100']);
    expect(await check()).toEqual([]);
  });

  it('NFR-2: it reads lessons and never loads a level bundle', async () => {
    const store = new MemoryProgressStore({
      lessonProgress: [lessonDone('h1-l01')],
    });
    const check = setup(store, [makeLesson('h1-l01', 1)]);
    await check();
    expect(check.content.getLevel).not.toHaveBeenCalled();
  });

  it('unlocks nothing for a new learner', async () => {
    const check = setup(new MemoryProgressStore(), []);
    expect(await check()).toEqual([]);
  });

  it('returns [] instead of throwing when the store fails', async () => {
    class BrokenStore extends MemoryProgressStore {
      override async getReviewLogs(): Promise<never> {
        throw new Error('db down');
      }
    }
    const check = setup(new BrokenStore(), []);
    expect(await check()).toEqual([]);
  });
});
