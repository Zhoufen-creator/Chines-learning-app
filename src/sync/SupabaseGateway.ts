import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncCursor, SyncedTable } from '../data/progress/ProgressStore';
import {
  RemoteError,
  type PullPage,
  type RecordOf,
  type RemoteErrorKind,
  type RemoteGateway,
} from './remote';
import {
  SERVER_TIME_COLUMN,
  fromRemoteRow,
  remoteKeyColumn,
  remoteTableName,
  toRemoteRow,
} from './rows';

/** Map an HTTP status (0 when the fetch itself failed) to an error kind. */
export function classifyStatus(status: number): RemoteErrorKind {
  if (status === 0 || status === 540 || status >= 500) return 'unreachable';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 400 && status < 500) return 'rejected';
  return 'unknown';
}

interface FailedResponse {
  error: { message?: string } | null;
  status: number;
}

function failure(response: FailedResponse): RemoteError {
  return new RemoteError(
    classifyStatus(response.status),
    response.error?.message ?? `Request failed with status ${response.status}`,
    response.status,
  );
}

/** Quote a value for a PostgREST logic filter so `, . : ( )` and the like stay literal. */
function quoteFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Filter for rows strictly after the cursor in (server time, key) order. */
export function keysetFilter(keyColumn: string, after: SyncCursor): string {
  const time = quoteFilterValue(after.serverUpdatedAt);
  const key = quoteFilterValue(after.key);
  return (
    `${SERVER_TIME_COLUMN}.gt.${time},` +
    `and(${SERVER_TIME_COLUMN}.eq.${time},${keyColumn}.gt.${key})`
  );
}

function cursorOf(row: unknown, keyColumn: string): SyncCursor {
  if (typeof row === 'object' && row !== null) {
    const source = row as Record<string, unknown>;
    const time = source[SERVER_TIME_COLUMN];
    const key = source[keyColumn];
    // The time stays the exact text the server sent; a Date would cut microseconds.
    if (typeof time === 'string' && typeof key === 'string') {
      return { serverUpdatedAt: time, key };
    }
  }
  throw new RemoteError('unknown', 'Pulled row has no cursor columns');
}

export class SupabaseGateway implements RemoteGateway {
  constructor(private readonly client: SupabaseClient) {}

  async push<T extends SyncedTable>(
    table: T,
    rows: readonly RecordOf<T>[],
    userId: string,
  ): Promise<void> {
    if (rows.length === 0) return;
    const keyColumn = remoteKeyColumn(table);
    const body = rows.map((record) => toRemoteRow(table, record, userId));
    const response = await this.call(() =>
      this.client.from(remoteTableName(table)).upsert(body, {
        onConflict: `user_id,${keyColumn}`,
        // Review logs are append-only: a repeated id is the same answer, not an update.
        ignoreDuplicates: table === 'reviewLogs',
      }),
    );
    if (response.error) throw failure(response);
  }

  async pullPage<T extends SyncedTable>(
    table: T,
    after: SyncCursor | null,
    limit: number,
    userId?: string,
  ): Promise<PullPage<T>> {
    const keyColumn = remoteKeyColumn(table);
    const response = await this.call(() => {
      let query = this.client.from(remoteTableName(table)).select('*');
      if (userId !== undefined) query = query.eq('user_id', userId);
      if (after) query = query.or(keysetFilter(keyColumn, after));
      return query
        .order(SERVER_TIME_COLUMN, { ascending: true })
        .order(keyColumn, { ascending: true })
        .limit(limit)
        .retry(false);
    });
    if (response.error) throw failure(response);

    const raw: unknown[] = Array.isArray(response.data) ? response.data : [];
    const rows: RecordOf<T>[] = [];
    let invalid = 0;
    for (const row of raw) {
      const mapped = fromRemoteRow(table, row);
      if (mapped.ok) rows.push(mapped.record);
      else invalid += 1;
    }
    // The cursor follows the last raw row even when it was dropped, so paging never sticks.
    const last = raw.length > 0 ? raw[raw.length - 1] : undefined;
    const cursor = raw.length > 0 ? cursorOf(last, keyColumn) : null;
    return { rows, cursor, invalid, fetched: raw.length };
  }

  /** Run a request; anything thrown instead of returned is a fetch-level failure. */
  private async call<R extends FailedResponse>(
    run: () => PromiseLike<R>,
  ): Promise<R> {
    try {
      return await run();
    } catch (error) {
      throw new RemoteError(
        'unreachable',
        error instanceof Error ? error.message : 'Request failed',
        0,
      );
    }
  }
}
