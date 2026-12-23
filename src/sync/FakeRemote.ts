import {
  SYNCED_TABLES,
  type SyncCursor,
  type SyncedTable,
} from '../data/progress/ProgressStore';
import { emptyProgressDataSet, type ProgressDataSet } from '../lib/merge';
import type { PullPage, RecordOf, RemoteGateway } from './remote';
import { remoteKeyColumn, toRemoteRow } from './rows';

export type RemoteCall =
  | { op: 'push'; table: SyncedTable; userId: string; rows: number }
  | {
      op: 'pull';
      table: SyncedTable;
      userId: string | undefined;
      after: SyncCursor | null;
      limit: number;
    };

interface StoredRow {
  key: string;
  /** Server time in microseconds, as Postgres keeps it. */
  micros: number;
  record: RecordOf<SyncedTable>;
  valid: boolean;
}

/** Postgres text form: microseconds, trailing zeros cut, numeric offset. */
function toServerText(micros: number): string {
  const ms = Math.floor(micros / 1000);
  const digits = String(micros % 1_000_000).padStart(6, '0');
  const fraction = digits.replace(/0+$/, '');
  const seconds = new Date(ms).toISOString().slice(0, 19);
  return `${seconds}${fraction ? `.${fraction}` : ''}+00:00`;
}

function toMicros(text: string): number {
  const fraction = /\.(\d+)/.exec(text)?.[1] ?? '';
  const seconds = Date.parse(text.replace(/\.\d+/, ''));
  return seconds * 1000 + Number(fraction.padEnd(6, '0').slice(0, 6));
}

/**
 * In-memory account storage for tests, with the server's rules: an upsert replaces the whole
 * row and stamps it, review logs are insert-only, and all rows of one push share one stamp.
 */
export class FakeRemote implements RemoteGateway {
  /** Every call in order, including the ones that failed. */
  readonly calls: RemoteCall[] = [];
  /** Runs before each call takes effect; await in it to delay the call, throw to fail it. */
  onCall: ((call: RemoteCall) => void | Promise<void>) | undefined;

  private readonly rows = new Map<string, Map<string, StoredRow>>();
  private readonly failures: unknown[] = [];
  private lastMicros = 0;

  constructor(private readonly clock: () => Date = () => new Date()) {}

  /** Make the next `times` calls reject with the error. */
  failNext(error: unknown, times = 1): void {
    for (let i = 0; i < times; i += 1) this.failures.push(error);
  }

  async push<T extends SyncedTable>(
    table: T,
    rows: readonly RecordOf<T>[],
    userId: string,
  ): Promise<void> {
    const sent = structuredClone(rows);
    await this.enter({ op: 'push', table, userId, rows: rows.length });
    this.write(table, sent, userId, true);
  }

  async pullPage<T extends SyncedTable>(
    table: T,
    after: SyncCursor | null,
    limit: number,
    userId?: string,
  ): Promise<PullPage<T>> {
    await this.enter({ op: 'pull', table, userId, after, limit });
    const from = after ? toMicros(after.serverUpdatedAt) : 0;
    const page = this.stored(table, userId)
      .filter(
        (row) =>
          !after ||
          row.micros > from ||
          (row.micros === from && row.key > after.key),
      )
      .slice(0, limit);
    const last = page.at(-1);
    const valid = page.filter((row) => row.valid);
    return {
      rows: valid.map((row) => structuredClone(row.record) as RecordOf<T>),
      cursor: last
        ? { serverUpdatedAt: toServerText(last.micros), key: last.key }
        : null,
      invalid: page.length - valid.length,
      fetched: page.length,
    };
  }

  /** Store rows that will fail validation when they are pulled. */
  addInvalid<T extends SyncedTable>(
    table: T,
    rows: readonly RecordOf<T>[],
    userId: string,
  ): void {
    this.write(table, rows, userId, false);
  }

  /** Every row the account holds, in server order. */
  dataOf(userId: string): ProgressDataSet {
    const data = emptyProgressDataSet();
    const copy = <T extends SyncedTable>(table: T): void => {
      data[table] = this.stored(table, userId).map((row) =>
        structuredClone(row.record),
      ) as ProgressDataSet[T];
    };
    SYNCED_TABLES.forEach(copy);
    return data;
  }

  /** Position of the newest row of a table, as a pull reports it; null when it is empty. */
  lastCursor(table: SyncedTable, userId: string): SyncCursor | null {
    const last = this.stored(table, userId).at(-1);
    return last
      ? { serverUpdatedAt: toServerText(last.micros), key: last.key }
      : null;
  }

  private async enter(call: RemoteCall): Promise<void> {
    this.calls.push(call);
    await this.onCall?.(call);
    if (this.failures.length > 0) throw this.failures.shift();
  }

  private write<T extends SyncedTable>(
    table: T,
    rows: readonly RecordOf<T>[],
    userId: string,
    valid: boolean,
  ): void {
    this.lastMicros = Math.max(
      this.clock().getTime() * 1000,
      this.lastMicros + 1,
    );
    const target = this.tableOf(table, userId);
    for (const record of rows) {
      const key = String(
        toRemoteRow(table, record, userId)[remoteKeyColumn(table)],
      );
      if (table === 'reviewLogs' && target.has(key)) continue;
      target.set(key, { key, micros: this.lastMicros, record, valid });
    }
  }

  private tableOf(table: SyncedTable, userId: string): Map<string, StoredRow> {
    const id = JSON.stringify([userId, table]);
    const existing = this.rows.get(id);
    if (existing) return existing;
    const created = new Map<string, StoredRow>();
    this.rows.set(id, created);
    return created;
  }

  /** Rows of one account, or of nobody without a user id, in (server time, key) order. */
  private stored(table: SyncedTable, userId: string | undefined): StoredRow[] {
    if (userId === undefined) return [];
    return [...this.tableOf(table, userId).values()].sort(
      (a, b) => a.micros - b.micros || (a.key < b.key ? -1 : 1),
    );
  }
}
