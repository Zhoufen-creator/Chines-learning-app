import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBackup } from '../../lib/backup';
import { createCard } from '../../lib/srs';
import { exportBackupFile, importBackupText } from './backupService';
import { MemoryProgressStore } from './MemoryProgressStore';

function fixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), 'tests/fixtures/backup', name),
    'utf8',
  );
}

const NOW = new Date('2026-03-01T08:00:00.000Z');

describe('exportBackupFile', () => {
  it('names the file by local date and writes pretty JSON that parses back', async () => {
    const store = new MemoryProgressStore({
      clock: () => NOW,
      cards: [{ ...createCard('w1', NOW), updatedAt: NOW.toISOString() }],
    });
    const { fileName, text } = await exportBackupFile(store, NOW, 'UTC');
    expect(fileName).toBe('hoc-tieng-trung-backup-2026-03-01.json');
    expect(text).toContain('\n  "app"');
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.file.exportedAt).toBe(NOW.toISOString());
      expect(parsed.file.data.cards).toEqual(await store.getAllCards());
    }
  });
});

describe('importBackupText', () => {
  it('imports the valid fixture into an empty store and reports counts', async () => {
    const store = new MemoryProgressStore();
    const result = await importBackupText(store, fixture('v1-valid.json'));
    expect(result).toEqual({
      ok: true,
      counts: {
        cards: 3,
        reviewLogs: 3,
        lessonProgress: 2,
        achievements: 2,
        records: 1,
        wordReports: 1,
        settings: 2,
      },
    });
    expect(await store.getAllCards()).toHaveLength(3);
    expect(await store.getOutbox()).toHaveLength(14);
  });

  it('exports then imports to restore the same data in another store', async () => {
    const source = new MemoryProgressStore();
    await importBackupText(source, fixture('v1-valid.json'));
    const { text } = await exportBackupFile(source, NOW, 'UTC');
    const target = new MemoryProgressStore();
    const result = await importBackupText(target, text);
    expect(result.ok).toBe(true);
    expect(await target.exportAll()).toEqual(await source.exportAll());
  });

  it('returns the reason for corrupt.json and changes nothing', async () => {
    const store = new MemoryProgressStore();
    const result = await importBackupText(store, fixture('corrupt.json'));
    expect(result).toEqual({ ok: false, reason: 'not-json' });
    expect(await store.exportAll()).toEqual({
      cards: [],
      reviewLogs: [],
      lessonProgress: [],
      achievements: [],
      records: [],
      wordReports: [],
      settings: [],
    });
    expect(await store.getOutbox()).toEqual([]);
  });

  it.each([
    ['wrong-app.json', 'wrong-app'],
    ['future-version.json', 'newer-version'],
  ])('rejects %s with reason %s', async (name, reason) => {
    const store = new MemoryProgressStore();
    const result = await importBackupText(store, fixture(name));
    expect(result).toMatchObject({ ok: false, reason });
    expect(await store.getOutbox()).toEqual([]);
  });

  it('reports the table of an invalid row and changes nothing', async () => {
    const store = new MemoryProgressStore();
    const result = await importBackupText(store, fixture('invalid-row.json'));
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await store.getOutbox()).toEqual([]);
  });

  it('returns store-failed instead of throwing when the merge fails', async () => {
    const store = new MemoryProgressStore();
    store.importMerge = () => Promise.reject(new Error('boom'));
    const result = await importBackupText(store, fixture('v1-valid.json'));
    expect(result).toEqual({ ok: false, reason: 'store-failed' });
  });
});
