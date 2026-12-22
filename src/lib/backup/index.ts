import { z } from 'zod';
import {
  BACKUP_APP,
  BACKUP_SCHEMA_VERSION,
  BackupDataSchema,
  type BackupData,
  type BackupFile,
} from '../../data/schema/backup';
import type { ProgressDataSet } from '../merge';
import { localDay, systemTimeZone } from '../rewards/xp';

/**
 * Pure backup helpers (DATABASE section 5): build a file, name it, parse and
 * validate text, and upgrade an older file one version at a time (NFR-5).
 */

/** Backup envelope whose `data` has not been validated (yet). */
export interface BackupEnvelope {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  data: unknown;
}

/** One upgrade step: turns the `data` of a `from` file into the `data` of version `to`. */
export interface BackupMigration {
  from: number;
  to: number;
  migrate: (data: unknown) => unknown;
}

/** Registered upgrade steps. Empty while `BACKUP_SCHEMA_VERSION` is 1. */
export const BACKUP_MIGRATIONS: readonly BackupMigration[] = [];

/** Compile-time guard: the backup `data` is exactly what `mergeAll` takes. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type BackupDataMatchesDataSet =
  Same<BackupData, ProgressDataSet> extends true ? true : never;

export function createBackup(data: ProgressDataSet, now: Date): BackupFile {
  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      cards: [...data.cards],
      reviewLogs: [...data.reviewLogs],
      lessonProgress: [...data.lessonProgress],
      achievements: [...data.achievements],
      records: [...data.records],
      wordReports: [...data.wordReports],
      settings: [...data.settings],
    },
  };
}

/** `hoc-tieng-trung-backup-YYYY-MM-DD.json` for the local date of `now`. */
export function backupFileName(
  now: Date,
  timeZone: string = systemTimeZone(),
): string {
  return `${BACKUP_APP}-backup-${localDay(now, timeZone)}.json`;
}

export type UpgradeResult =
  | { ok: true; file: BackupEnvelope }
  | {
      ok: false;
      reason: 'newer-version' | 'missing-migration' | 'migration-failed';
      /** Version at which the upgrade stopped. */
      version: number;
    };

/**
 * Runs `migrations` one by one from the file's version up to `currentVersion`.
 * A file already at `currentVersion` is returned unchanged. Never throws and
 * never mutates its input.
 */
export function upgradeBackup(
  file: BackupEnvelope,
  migrations: readonly BackupMigration[],
  currentVersion: number = BACKUP_SCHEMA_VERSION,
): UpgradeResult {
  let version = file.schemaVersion;
  if (version > currentVersion) {
    return { ok: false, reason: 'newer-version', version };
  }
  if (version === currentVersion) return { ok: true, file };
  let data = file.data;
  while (version < currentVersion) {
    const step = migrations.find((m) => m.from === version);
    if (!step || !(step.to > version)) {
      return { ok: false, reason: 'missing-migration', version };
    }
    try {
      data = step.migrate(data);
    } catch {
      return { ok: false, reason: 'migration-failed', version };
    }
    version = step.to;
  }
  return { ok: true, file: { ...file, schemaVersion: version, data } };
}

export type ParseBackupResult =
  | { ok: true; file: BackupFile }
  | {
      ok: false;
      reason:
        | 'not-json'
        | 'wrong-app'
        | 'newer-version'
        | 'upgrade-failed'
        | 'invalid';
      /** Table whose rows failed validation (reason `invalid`). */
      table?: string;
      /** Short technical detail, not for display. */
      detail?: string;
    };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'invalid';
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

/**
 * Parses and validates backup text. Checks `app`, then the version (so a
 * future file reports `newer-version`, not `invalid`), upgrades older files,
 * then validates every table. Never throws.
 */
export function parseBackup(
  text: string,
  currentVersion: number = BACKUP_SCHEMA_VERSION,
  migrations: readonly BackupMigration[] = BACKUP_MIGRATIONS,
): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not-json' };
  }
  if (!isObject(raw) || raw.app !== BACKUP_APP) {
    return { ok: false, reason: 'wrong-app' };
  }
  const { schemaVersion, exportedAt } = raw;
  if (
    typeof schemaVersion !== 'number' ||
    !Number.isInteger(schemaVersion) ||
    schemaVersion < 1
  ) {
    return { ok: false, reason: 'invalid', detail: 'schemaVersion' };
  }
  if (schemaVersion > currentVersion) {
    return { ok: false, reason: 'newer-version' };
  }
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
    return { ok: false, reason: 'invalid', detail: 'exportedAt' };
  }

  const upgraded = upgradeBackup(
    { app: BACKUP_APP, schemaVersion, exportedAt, data: raw.data },
    migrations,
    currentVersion,
  );
  if (!upgraded.ok) {
    return {
      ok: false,
      reason:
        upgraded.reason === 'newer-version'
          ? 'newer-version'
          : 'upgrade-failed',
      detail: `version ${upgraded.version}`,
    };
  }

  const data = upgraded.file.data;
  if (!isObject(data)) {
    return { ok: false, reason: 'invalid', detail: 'data' };
  }
  const parsed = BackupDataSchema.safeParse(data);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      reason: 'invalid',
      table: typeof first === 'string' ? first : undefined,
      detail: firstIssue(parsed.error),
    };
  }
  return {
    ok: true,
    file: {
      app: BACKUP_APP,
      schemaVersion: currentVersion,
      exportedAt,
      data: parsed.data,
    },
  };
}
