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
 * the backup or server. Every rule is commutative, associative and idempotent, so devices
 * converge whatever the merge order: rules that pick one whole row end with a deterministic
 * tie-break (the row whose canonical JSON, keys sorted, is greater in code-unit order), and
 * `lessonProgress.completedParts` is a set stored sorted in code-unit order.
 *
 * Change detection (`changed`, `toPush`) uses an equivalence, not strict equality: part lists
 * count as sets, and numbers are compared after rounding to 15 significant digits because the
 * server returns double precision values rounded that way.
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
  /**
   * Rows the incoming side needs: merged rows not equivalent to the incoming copy, plus rows
   * that exist only in local. Applying them to incoming makes it equivalent to `merged`.
   */
  toPush: ProgressDataSet;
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

/** Later instant; when equal instants are spelled differently, the greater string (order-independent). */
function laterTime(a: string, b: string): string {
  const c = compareTime(a, b);
  if (c !== 0) return c > 0 ? a : b;
  return a >= b ? a : b;
}

/** Earlier instant; when equal instants are spelled differently, the smaller string. */
function earlierTime(a: string, b: string): string {
  const c = compareTime(a, b);
  if (c !== 0) return c < 0 ? a : b;
  return a <= b ? a : b;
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

/** Set union, sorted in code-unit order so the result does not depend on argument order. */
function unionStrings(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

/** Round to 15 significant digits, what the server's REST API returns for double precision. */
function roundNumber(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(15)) : value;
}

/**
 * Canonical JSON: object keys sorted, `undefined` properties skipped. With `loose` set it is
 * the equivalence form: numbers rounded to 15 significant digits and `completedParts` read as
 * a sorted set.
 */
function canonicalJson(value: unknown, loose = false, key = ''): string {
  if (typeof value === 'number') {
    return String(loose ? roundNumber(value) : value);
  }
  if (typeof value !== 'object' || value === null) {
    return value === undefined ? 'null' : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items =
      loose &&
      key === 'completedParts' &&
      value.every((item) => typeof item === 'string')
        ? [...new Set(value as string[])].sort()
        : value;
    return `[${items.map((item) => canonicalJson(item, loose)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of Object.keys(record).sort()) {
    if (record[k] === undefined) continue;
    parts.push(`${JSON.stringify(k)}:${canonicalJson(record[k], loose, k)}`);
  }
  return `{${parts.join(',')}}`;
}

/** Whether two rows are the same for sync purposes (see the module comment). */
function equivalent(a: unknown, b: unknown): boolean {
  return canonicalJson(a, true) === canonicalJson(b, true);
}

/** Final tie-break: the row with the greater canonical JSON; `a` when they are identical. */
function pickByCanonical<T>(a: T, b: T): T {
  return canonicalJson(b) > canonicalJson(a) ? b : a;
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

/** reviewLogs are append-only: same id means same answer; if copies differ keep the later-updated one, then the greater canonical JSON. */
export function mergeReviewLog(
  local: ReviewLogRecord,
  incoming: ReviewLogRecord,
): ReviewLogRecord {
  const byUpdated = compareTime(incoming.updatedAt, local.updatedAt);
  if (byUpdated !== 0) return byUpdated > 0 ? incoming : local;
  return pickByCanonical(local, incoming);
}

/** cards: newer `updatedAt` wins; on a tie the higher `reps`; then the later `lastReview`; then the greater canonical JSON. */
export function mergeCard(local: CardRecord, incoming: CardRecord): CardRecord {
  const byUpdated = compareTime(incoming.updatedAt, local.updatedAt);
  if (byUpdated !== 0) return byUpdated > 0 ? incoming : local;
  if (incoming.reps !== local.reps)
    return incoming.reps > local.reps ? incoming : local;
  if (incoming.lastReview !== null && local.lastReview !== null) {
    const byReview = compareTime(incoming.lastReview, local.lastReview);
    if (byReview !== 0) return byReview > 0 ? incoming : local;
  } else if (local.lastReview === null && incoming.lastReview !== null) {
    return incoming;
  } else if (local.lastReview !== null && incoming.lastReview === null) {
    return local;
  }
  return pickByCanonical(local, incoming);
}

/** lessonProgress: per field. Parts union (sorted), higher best score, earlier non-null `completedAt`. */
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

/**
 * wordReports: fields of the newer copy, `resolved` true if either side is. On a tie of
 * `updatedAt` the base is the copy with the greater canonical JSON, compared without
 * `resolved` and `updatedAt` (those two are merged separately, which keeps the rule associative).
 */
export function mergeWordReport(
  local: WordReportRecord,
  incoming: WordReportRecord,
): WordReportRecord {
  const byUpdated = compareTime(incoming.updatedAt, local.updatedAt);
  const rest = (row: WordReportRecord): string =>
    canonicalJson({ ...row, resolved: false, updatedAt: '' });
  const base =
    byUpdated !== 0
      ? byUpdated > 0
        ? incoming
        : local
      : rest(incoming) > rest(local)
        ? incoming
        : local;
  return {
    ...base,
    resolved: local.resolved || incoming.resolved,
    updatedAt: laterTime(local.updatedAt, incoming.updatedAt),
  };
}

/** settings: the newer `updatedAt` wins; on a tie the greater canonical JSON. */
export function mergeSetting(
  local: SettingRecord,
  incoming: SettingRecord,
): SettingRecord {
  const byUpdated = compareTime(incoming.updatedAt, local.updatedAt);
  if (byUpdated !== 0) return byUpdated > 0 ? incoming : local;
  return pickByCanonical(local, incoming);
}

interface MergedTable<T> {
  merged: T[];
  changed: T[];
  toPush: T[];
}

/**
 * Collapse repeated keys inside one list with the table rule, keeping first-seen key order.
 * The rules are associative and commutative, so the rows do not depend on the input order.
 */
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
  const toPush: T[] = [];
  for (const [key, localRow] of localMap) {
    const incomingRow = incomingMap.get(key);
    if (incomingRow === undefined) {
      merged.push(localRow);
      toPush.push(localRow);
      continue;
    }
    const row = rule(localRow, incomingRow);
    merged.push(row);
    if (!equivalent(row, localRow)) changed.push(row);
    if (!equivalent(row, incomingRow)) toPush.push(row);
  }
  for (const [key, incomingRow] of incomingMap) {
    if (!localMap.has(key)) {
      merged.push(incomingRow);
      changed.push(incomingRow);
    }
  }
  return { merged, changed, toPush };
}

/**
 * Merge a local data set with an incoming one. `changed` lists only rows that differ from
 * local (or are new), so callers write just those and add outbox entries for them.
 * `toPush` lists the rows the incoming side lacks or has in a different form.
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
    toPush: {
      cards: cards.toPush,
      reviewLogs: reviewLogs.toPush,
      lessonProgress: lessonProgress.toPush,
      achievements: achievements.toPush,
      records: records.toPush,
      wordReports: wordReports.toPush,
      settings: settings.toPush,
    },
  };
}
