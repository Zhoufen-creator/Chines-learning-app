import type { ProgressDataSet } from '../lib/merge';
import type { SyncCursor, SyncedTable } from '../data/progress/ProgressStore';

/** Why a remote call failed; the sync engine decides retry and UI from this. */
export type RemoteErrorKind =
  /** No network, timeout, 5xx or 540: try again later. */
  | 'unreachable'
  /** 401 or 403: the session is missing, expired or not allowed. */
  | 'auth'
  /** Other 4xx: the server refused this request; retrying it unchanged will not help. */
  | 'rejected'
  | 'unknown';

export class RemoteError extends Error {
  readonly kind: RemoteErrorKind;
  /** HTTP status when there was a response; 0 or undefined for a failed fetch. */
  readonly status: number | undefined;

  constructor(kind: RemoteErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'RemoteError';
    this.kind = kind;
    this.status = status;
  }
}

/** Record type of one synced table. */
export type RecordOf<T extends SyncedTable> = ProgressDataSet[T][number];

export interface PullPage<T extends SyncedTable> {
  /** Valid rows of this page, mapped to device records, in server order. */
  rows: RecordOf<T>[];
  /**
   * Position of the last raw row of the page, valid or not, so paging always moves on.
   * Null when the page was empty.
   */
  cursor: SyncCursor | null;
  /** Rows of this page that failed validation and were dropped. */
  invalid: number;
  /**
   * Number of raw rows the server returned (valid plus invalid). A page is the last one
   * when `fetched < limit`; `rows.length` alone cannot tell, because invalid rows are dropped.
   */
  fetched: number;
}

/** Remote end of the sync: the only thing the SyncEngine knows about Supabase. */
export interface RemoteGateway {
  /**
   * Send rows in one request, as the given user. Rows are merged on `(user_id, key)`;
   * `reviewLogs` are insert-only and duplicates are ignored. Resolves when accepted.
   */
  push<T extends SyncedTable>(
    table: T,
    rows: readonly RecordOf<T>[],
    userId: string,
  ): Promise<void>;

  /**
   * Read the next page of rows changed strictly after `after` (null reads from the start),
   * ordered by server time then key. `userId` narrows the query to one account; row-level
   * security already limits rows to the signed-in user, so it is optional.
   */
  pullPage<T extends SyncedTable>(
    table: T,
    after: SyncCursor | null,
    limit: number,
    userId?: string,
  ): Promise<PullPage<T>>;
}
