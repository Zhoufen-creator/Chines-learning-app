import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyProgressDataSet } from '../../lib/merge';
import { MemoryProgressStore } from './MemoryProgressStore';
import { ProgressProvider, useProgress } from './ProgressContext';
import type { ProgressStore } from './ProgressStore';

afterEach(cleanup);

/** Renders the provider without a `store` prop, so the fallback store is used. */
function openFallback(open: () => ProgressStore): ProgressStore {
  let found: ProgressStore | undefined;
  function Probe() {
    const store = useProgress();
    return <button ref={() => void (found = store)} />;
  }
  render(
    <ProgressProvider open={open}>
      <Probe />
    </ProgressProvider>,
  );
  if (!found) throw new Error('The provider gave no store');
  return found;
}

const CURSOR = { serverUpdatedAt: '2026-04-01T00:00:00.000Z', key: 'theme' };

async function exerciseSyncMethods(store: ProgressStore): Promise<void> {
  const listener = vi.fn();
  const unsubscribe = store.subscribeWrites(listener);
  const theme = await store.putSetting('theme', 'dark');
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();

  const batch = await store.getOutboxBatch(10);
  expect(batch.rows).toEqual({ ...emptyProgressDataSet(), settings: [theme] });
  await store.ackOutbox(batch.ids);
  expect(await store.getOutbox()).toEqual([]);

  const counts = await store.applyRemote(
    {
      ...emptyProgressDataSet(),
      records: [{ key: 'speed60', value: 9, updatedAt: theme.updatedAt }],
    },
    { pushLocalOnly: true },
  );
  expect(counts.records).toBe(1);
  expect(await store.getOutbox()).toMatchObject([
    { table: 'settings', key: 'theme' },
  ]);

  const meta = { userId: 'user-1', cursors: { settings: CURSOR } };
  await store.putSyncMeta(meta);
  expect(await store.getSyncMeta()).toEqual(meta);

  await store.clearLocalData();
  expect(await store.exportAll()).toEqual(emptyProgressDataSet());
  expect(await store.getSyncMeta()).toEqual({ userId: null, cursors: {} });
  expect(listener).toHaveBeenCalledTimes(1);
}

describe('FallbackProgressStore sync methods', () => {
  it('forwards every method to the primary store', async () => {
    const primary = new MemoryProgressStore();
    const spies = (
      [
        'applyRemote',
        'getOutboxBatch',
        'ackOutbox',
        'getSyncMeta',
        'putSyncMeta',
        'clearLocalData',
        'subscribeWrites',
      ] as const
    ).map((method) => vi.spyOn(primary, method));

    await exerciseSyncMethods(openFallback(() => primary));
    for (const spy of spies) expect(spy).toHaveBeenCalled();
  });

  it('forwards every method to the memory store when the primary cannot open', async () => {
    await exerciseSyncMethods(
      openFallback(() => {
        throw new Error('no IndexedDB');
      }),
    );
  });

  it('never attaches a listener that was removed before the store opened', async () => {
    const primary = new MemoryProgressStore();
    const store = openFallback(() => primary);
    const listener = vi.fn();
    store.subscribeWrites(listener)();
    await store.putSetting('theme', 'dark');
    await primary.putSetting('theme', 'light');
    expect(listener).not.toHaveBeenCalled();
  });
});
