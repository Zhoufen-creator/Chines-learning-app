import type {
  AchievementRecord,
  CardRecord,
  LessonProgressRecord,
  PersonalRecord,
  ReviewLogRecord,
  SettingRecord,
  WordReportRecord,
} from '../../data/progress/ProgressStore';

/**
 * Pure merge rules from DATABASE section 4. Used by backup import and (in M7) by sync.
 * In every per-table function `local` is the row on this device and `incoming` the row from
 * the backup or server. Rules are symmetric except for final ties, which keep `local`.
 */

/** All synced tables of one data set; used by `mergeAll`. */
export interface ProgressDataSet {
  cards: CardRecord[];
  reviewLogs: ReviewLogRecord[];
  lessonProgress: LessonProgressRecord[];
  achievements: AchievementRecord[];
  records: PersonalRecord[];
  wordReports: WordReportRecord[];
  settings: SettingRecord[];
}

export interface MergeAllResult {
  /** The full merged data set (local order first, then rows only in incoming). */
  merged: ProgressDataSet;
  /** Merged rows that differ from local, or exist only in incoming. Local-only rows are never listed. */
  changed: ProgressDataSet;
}

export function emptyProgressDataSet(): ProgressDataSet {
  return {
    cards: [],
    reviewLogs: [],
    lessonProgress: [],
    achievements: [],
    records: [],
    wordReports: [],
    settings: [],
  };
}

/** Compare two ISO timestamps; falls back to string order when one does not parse. */
function compareTime(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  return ta - tb;
}

function laterTime(a: string, b: string): string {
  return compareTime(a, b) >= 0 ? a : b;
}

function earlierTime(a: string, b: string): string {
  return compareTime(a, b) <= 0 ? a : b;
}

function earlierNullable(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return earlierTime(a, b);
}

function higherNullable(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

/** Union that keeps the order of `a` and appends the items of `b` it lacks. */
function unionStrings(a: readonly string[], b: readonly string[]): string[] {
  const seen = new Set(a);
  const result = [...a];
  for (const item of b) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

/** Structural equality for JSON-like values (what the progress rows are made of). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  )
    return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keysA = Object.keys(ra);
  if (keysA.length !== Object.keys(rb).length) return false;
  return keysA.every((key) => key in rb && deepEqual(ra[key], rb[key]));
}

/** reviewLogs are append-only: same id means same answer; if copies differ keep the later-updated one. */
export function mergeReviewLog(
  local: ReviewLogRecord,
  incoming: ReviewLogRecord,
): ReviewLogRecord {
  return compareTime(incoming.updatedAt, local.updatedAt) > 0
    ? incoming
    : local;
}

/** cards: newer `updatedAt` wins; on a tie the higher `reps`; then the later `lastReview`; then local. */
export function mergeCard(local: CardRecord, incoming: CardRecord): CardRecord {
  const byUpdated = compareTime(incoming.updatedAt, local.updatedAt);
  if (byUpdated !== 0) return byUpdated > 0 ? incoming : local;
  if (incoming.reps !== local.reps)
    return incoming.reps > local.reps ? incoming : local;
  if (incoming.lastReview !== null && local.lastReview !== null) {
    return compareTime(incoming.lastReview, local.lastReview) > 0
      ? incoming
      : local;
  }
  return local.lastReview === null && incoming.lastReview !== null
    ? incoming
    : local;
}

/** lessonProgress: per field. Parts union, higher best score, earlier non-null `completedAt`. */
export function mergeLessonProgress(
  local: LessonProgressRecord,
  incoming: LessonProgressRecord,
): LessonProgressRecord {
  return {
    lessonId: local.lessonId,
    completedParts: unionStrings(local.completedParts, incoming.completedParts),
    bestQuizScore: higherNullable(local.bestQuizScore, incoming.bestQuizScore),
    completedAt: earlierNullable(local.completedAt, incoming.completedAt),
    updatedAt: laterTime(local.updatedAt, incoming.updatedAt),
  };
}

/** achievements: the earlier `unlockedAt` wins. */
export function mergeAchievement(
  local: AchievementRecord,
  incoming: AchievementRecord,
): AchievementRecord {
  return {
    id: local.id,
    unlockedAt: earlierTime(local.unlockedAt, incoming.unlockedAt),
    updatedAt: laterTime(local.updatedAt, incoming.updatedAt),
  };
}

/** records: the better (higher) value wins. */
export function mergeRecord(
  local: PersonalRecord,
  incoming: PersonalRecord,
): PersonalRecord {
  return {
    key: local.key,
    value: Math.max(local.value, incoming.value),
    updatedAt: laterTime(local.updatedAt, incoming.updatedAt),
  };
}

/** wordReports: fields of the newer copy (local on a tie), `resolved` true if either side is. */
export function mergeWordReport(
  local: WordReportRecord,
  incoming: WordReportRecord,
): WordReportRecord {
  const base =
    compareTime(incoming.updatedAt, local.updatedAt) > 0 ? incoming : local;
  return {
    ...base,
    resolved: local.resolved || incoming.resolved,
    updatedAt: laterTime(local.updatedAt, incoming.updatedAt),
  };
}

/** settings: the newer `updatedAt` wins; on a tie keep local. */
export function mergeSetting(
  local: SettingRecord,
  incoming: SettingRecord,
): SettingRecord {
  return compareTime(incoming.updatedAt, local.updatedAt) > 0
    ? incoming
    : local;
}

interface MergedTable<T> {
  merged: T[];
  changed: T[];
}

/** Collapse repeated keys inside one list with the table rule, keeping first-seen order. */
function dedupe<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  rule: (a: T, b: T) => T,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    const key = keyOf(row);
    const existing = map.get(key);
    map.set(key, existing === undefined ? row : rule(existing, row));
  }
  return map;
}

function mergeTable<T>(
  local: readonly T[],
  incoming: readonly T[],
  keyOf: (row: T) => string,
  rule: (local: T, incoming: T) => T,
): MergedTable<T> {
  const localMap = dedupe(local, keyOf, rule);
  const incomingMap = dedupe(incoming, keyOf, rule);
  const merged: T[] = [];
  const changed: T[] = [];
  for (const [key, localRow] of localMap) {
    const incomingRow = incomingMap.get(key);
    if (incomingRow === undefined) {
      merged.push(localRow);
      continue;
    }
    const row = rule(localRow, incomingRow);
    merged.push(row);
    if (!deepEqual(row, localRow)) changed.push(row);
  }
  for (const [key, incomingRow] of incomingMap) {
    if (!localMap.has(key)) {
      merged.push(incomingRow);
      changed.push(incomingRow);
    }
  }
  return { merged, changed };
}

/**
 * Merge a local data set with an incoming one. `changed` lists only rows that differ from
 * local (or are new), so callers write just those and add outbox entries for them.
 */
export function mergeAll(
  local: Partial<ProgressDataSet>,
  incoming: Partial<ProgressDataSet>,
): MergeAllResult {
  const cards = mergeTable(
    local.cards ?? [],
    incoming.cards ?? [],
    (r) => r.wordId,
    mergeCard,
  );
  const reviewLogs = mergeTable(
    local.reviewLogs ?? [],
    incoming.reviewLogs ?? [],
    (r) => r.id,
    mergeReviewLog,
  );
  const lessonProgress = mergeTable(
    local.lessonProgress ?? [],
    incoming.lessonProgress ?? [],
    (r) => r.lessonId,
    mergeLessonProgress,
  );
  const achievements = mergeTable(
    local.achievements ?? [],
    incoming.achievements ?? [],
    (r) => r.id,
    mergeAchievement,
  );
  const records = mergeTable(
    local.records ?? [],
    incoming.records ?? [],
    (r) => r.key,
    mergeRecord,
  );
  const wordReports = mergeTable(
    local.wordReports ?? [],
    incoming.wordReports ?? [],
    (r) => r.id,
    mergeWordReport,
  );
  const settings = mergeTable(
    local.settings ?? [],
    incoming.settings ?? [],
    (r) => r.key,
    mergeSetting,
  );
  return {
    merged: {
      cards: cards.merged,
      reviewLogs: reviewLogs.merged,
      lessonProgress: lessonProgress.merged,
      achievements: achievements.merged,
      records: records.merged,
      wordReports: wordReports.merged,
      settings: settings.merged,
    },
    changed: {
      cards: cards.changed,
      reviewLogs: reviewLogs.changed,
      lessonProgress: lessonProgress.changed,
      achievements: achievements.changed,
      records: records.changed,
      wordReports: wordReports.changed,
      settings: settings.changed,
    },
  };
}
