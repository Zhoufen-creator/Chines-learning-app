import { backupFileName, createBackup, parseBackup } from '../../lib/backup';
import type { ImportCounts, ProgressStore } from './ProgressStore';

export interface BackupFileContent {
  /** `hoc-tieng-trung-backup-YYYY-MM-DD.json` for the local date of `now`. */
  fileName: string;
  /** JSON text, pretty-printed with two spaces. */
  text: string;
}

export type ImportBackupResult =
  | { ok: true; counts: ImportCounts }
  | {
      ok: false;
      /** A `parseBackup` reason, or `store-failed` when the merge itself failed (nothing changed). */
      reason:
        | 'not-json'
        | 'wrong-app'
        | 'newer-version'
        | 'upgrade-failed'
        | 'invalid'
        | 'store-failed';
      /** Table whose rows failed validation (reason `invalid`). */
      table?: string;
    };

/** Builds the backup file name and JSON text from everything in the store. */
export async function exportBackupFile(
  store: ProgressStore,
  now: Date,
  timeZone?: string,
): Promise<BackupFileContent> {
  const data = await store.exportAll();
  return {
    fileName: backupFileName(now, timeZone),
    text: JSON.stringify(createBackup(data, now), null, 2),
  };
}

/**
 * Parses, upgrades and merges backup text into the store. Never throws; the
 * store is not touched when the text is rejected or the merge fails.
 */
export async function importBackupText(
  store: ProgressStore,
  text: string,
): Promise<ImportBackupResult> {
  const parsed = parseBackup(text);
  if (!parsed.ok) {
    return parsed.table === undefined
      ? { ok: false, reason: parsed.reason }
      : { ok: false, reason: parsed.reason, table: parsed.table };
  }
  try {
    return { ok: true, counts: await store.importMerge(parsed.file.data) };
  } catch {
    return { ok: false, reason: 'store-failed' };
  }
}
