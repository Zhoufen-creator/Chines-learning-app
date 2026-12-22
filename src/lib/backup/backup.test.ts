import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKUP_SCHEMA_VERSION } from '../../data/schema';
import {
  BACKUP_MIGRATIONS,
  backupFileName,
  createBackup,
  parseBackup,
  upgradeBackup,
  type BackupEnvelope,
  type BackupMigration,
} from './index';
import { emptyProgressDataSet, mergeAll } from '../merge';

function fixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), 'tests/fixtures/backup', name),
    'utf8',
  );
}

function validFile(): ReturnType<typeof parseBackup> {
  return parseBackup(fixture('v1-valid.json'));
}

describe('createBackup / parseBackup round trip (FR-12)', () => {
  it('round-trips the data through JSON text', () => {
    const parsed = validFile();
    if (!parsed.ok) throw new Error('fixture should parse');
    const now = new Date('2026-05-01T12:00:00.000Z');
    const backup = createBackup(parsed.file.data, now);
    expect(backup.app).toBe('hoc-tieng-trung');
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(backup.exportedAt).toBe('2026-05-01T12:00:00.000Z');
    const again = parseBackup(JSON.stringify(backup));
    expect(again).toEqual({ ok: true, file: backup });
  });

  it('round-trips an empty data set', () => {
    const backup = createBackup(emptyProgressDataSet(), new Date(0));
    expect(parseBackup(JSON.stringify(backup))).toEqual({
      ok: true,
      file: backup,
    });
  });

  it('yields data that mergeAll accepts directly', () => {
    const parsed = validFile();
    if (!parsed.ok) throw new Error('fixture should parse');
    const { merged } = mergeAll(emptyProgressDataSet(), parsed.file.data);
    expect(merged.cards).toHaveLength(parsed.file.data.cards.length);
  });
});

describe('backupFileName', () => {
  it('uses the date in the given time zone', () => {
    // 2026-05-01 18:30 UTC is already 2026-05-02 01:30 in Ho Chi Minh City.
    const now = new Date('2026-05-01T18:30:00.000Z');
    expect(backupFileName(now, 'Asia/Ho_Chi_Minh')).toBe(
      'hoc-tieng-trung-backup-2026-05-02.json',
    );
    expect(backupFileName(now, 'UTC')).toBe(
      'hoc-tieng-trung-backup-2026-05-01.json',
    );
  });

  it('stays on the same local day just before midnight', () => {
    const now = new Date('2026-05-01T16:59:59.000Z'); // 23:59:59 in HCMC
    expect(backupFileName(now, 'Asia/Ho_Chi_Minh')).toBe(
      'hoc-tieng-trung-backup-2026-05-01.json',
    );
  });
});

describe('parseBackup', () => {
  it('parses v1-valid.json with every table present', () => {
    const parsed = validFile();
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.file.schemaVersion).toBe(1);
    for (const rows of Object.values(parsed.file.data)) {
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  it('reports not-json for corrupt.json', () => {
    expect(parseBackup(fixture('corrupt.json'))).toEqual({
      ok: false,
      reason: 'not-json',
    });
  });

  it('reports wrong-app for wrong-app.json', () => {
    const result = parseBackup(fixture('wrong-app.json'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('wrong-app');
  });

  it('reports newer-version for future-version.json', () => {
    const result = parseBackup(fixture('future-version.json'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('newer-version');
  });

  it('reports the table of the broken row for invalid-row.json', () => {
    const result = parseBackup(fixture('invalid-row.json'));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid');
      expect(result.table).toBe('reviewLogs');
    }
  });

  it('checks the version before the rows', () => {
    const file = JSON.parse(fixture('invalid-row.json')) as BackupEnvelope;
    file.schemaVersion = 2;
    const result = parseBackup(JSON.stringify(file));
    expect(result.ok === false && result.reason).toBe('newer-version');
  });

  it('reports a missing table by name', () => {
    const file = JSON.parse(fixture('v1-valid.json')) as {
      data: Record<string, unknown>;
    };
    delete file.data.records;
    const result = parseBackup(JSON.stringify(file));
    expect(result).toMatchObject({
      ok: false,
      reason: 'invalid',
      table: 'records',
    });
  });

  it('never throws on odd input', () => {
    const inputs = [
      '',
      'null',
      '[]',
      '42',
      '"text"',
      '{}',
      '{"app":"hoc-tieng-trung"}',
      '{"app":"hoc-tieng-trung","schemaVersion":"1"}',
      '{"app":"hoc-tieng-trung","schemaVersion":1.5}',
      '{"app":"hoc-tieng-trung","schemaVersion":1,"exportedAt":"x","data":{}}',
      '{"app":"hoc-tieng-trung","schemaVersion":1,"exportedAt":"2026-01-01T00:00:00Z","data":null}',
      '{"app":"hoc-tieng-trung","schemaVersion":1,"exportedAt":"2026-01-01T00:00:00Z","data":[]}',
      'x'.repeat(2_000_000),
    ];
    for (const input of inputs) {
      const result = parseBackup(input);
      expect(result.ok).toBe(false);
    }
    expect(parseBackup(null as unknown as string).ok).toBe(false);
    expect(parseBackup(undefined as unknown as string).ok).toBe(false);
  });

  it('upgrades an older file before validating rows', () => {
    const v2Migrations: BackupMigration[] = [
      {
        from: 1,
        to: 2,
        migrate: (data) => ({
          ...(data as Record<string, unknown>),
          settings: [],
        }),
      },
    ];
    const result = parseBackup(fixture('v1-valid.json'), 2, v2Migrations);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.schemaVersion).toBe(2);
      expect(result.file.data.settings).toEqual([]);
    }
  });

  it('reports upgrade-failed when a step is missing', () => {
    const result = parseBackup(fixture('v1-valid.json'), 2, []);
    expect(result.ok === false && result.reason).toBe('upgrade-failed');
  });
});

describe('upgradeBackup (NFR-5)', () => {
  const file: BackupEnvelope = {
    app: 'hoc-tieng-trung',
    schemaVersion: 1,
    exportedAt: '2026-03-01T10:00:00.000Z',
    data: { steps: [] as string[] },
  };
  const addStep =
    (name: string) =>
    (data: unknown): unknown => ({
      steps: [...(data as { steps: string[] }).steps, name],
    });
  const chain: BackupMigration[] = [
    { from: 2, to: 3, migrate: addStep('v2-v3') },
    { from: 1, to: 2, migrate: addStep('v1-v2') },
  ];

  it('has an empty registry while the version is 1', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(1);
    expect(BACKUP_MIGRATIONS).toEqual([]);
  });

  it('applies the injected migrations in order up to the current version', () => {
    const before = structuredClone(file);
    const result = upgradeBackup(file, chain, 3);
    expect(result).toEqual({
      ok: true,
      file: { ...file, schemaVersion: 3, data: { steps: ['v1-v2', 'v2-v3'] } },
    });
    expect(file).toEqual(before);
  });

  it('starts from the file version', () => {
    const v2 = { ...file, schemaVersion: 2 };
    const result = upgradeBackup(v2, chain, 3);
    expect(result.ok && result.file.data).toEqual({ steps: ['v2-v3'] });
  });

  it('leaves a current-version file unchanged', () => {
    const result = upgradeBackup(file, chain, 1);
    expect(result).toEqual({ ok: true, file });
  });

  it('returns an error for a missing step instead of throwing', () => {
    const result = upgradeBackup(file, [chain[1]], 3);
    expect(result).toEqual({
      ok: false,
      reason: 'missing-migration',
      version: 2,
    });
  });

  it('returns an error when a migration throws', () => {
    const result = upgradeBackup(
      file,
      [
        {
          from: 1,
          to: 2,
          migrate: () => {
            throw new Error('boom');
          },
        },
      ],
      2,
    );
    expect(result).toEqual({
      ok: false,
      reason: 'migration-failed',
      version: 1,
    });
  });

  it('rejects a file newer than the current version', () => {
    const result = upgradeBackup({ ...file, schemaVersion: 4 }, chain, 3);
    expect(result.ok === false && result.reason).toBe('newer-version');
  });
});
