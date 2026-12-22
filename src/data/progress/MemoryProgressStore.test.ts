import { describe, expect, it } from 'vitest';
import { createCard } from '../../lib/srs';
import { MemoryProgressStore } from './MemoryProgressStore';
import { runProgressStoreContract } from './progressStoreContract';

runProgressStoreContract('MemoryProgressStore', (options) => {
  return new MemoryProgressStore(options);
});

describe('MemoryProgressStore', () => {
  it('returns copies so callers cannot change stored rows', async () => {
    const now = new Date('2026-03-01T08:00:00.000Z');
    const store = new MemoryProgressStore({ clock: () => now });
    const { card } = await store.saveReview(createCard('w1', now), {
      game: 'flashcard',
      correct: true,
      rating: 3,
      xp: 1,
    });
    card.reps = 99;
    expect((await store.getCard('w1'))?.reps).toBe(0);
  });

  it('seeds rows without adding outbox entries', async () => {
    const now = new Date('2026-03-01T08:00:00.000Z');
    const seeded = {
      ...createCard('w1', now),
      updatedAt: now.toISOString(),
    };
    const store = new MemoryProgressStore({ cards: [seeded] });
    expect(await store.getCard('w1')).toEqual(seeded);
    expect(await store.getOutbox()).toEqual([]);
  });
});
