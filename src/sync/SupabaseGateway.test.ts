import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ReviewLogRecord } from '../data/progress/ProgressStore';
import { RemoteError, type RemoteErrorKind } from './remote';
import {
  SupabaseGateway,
  classifyStatus,
  keysetFilter,
} from './SupabaseGateway';

const T = '2026-12-20T08:00:00.000Z';
const USER = '11111111-1111-4111-8111-111111111111';
const BASE = 'http://127.0.0.1:54321';

interface Seen {
  url: URL;
  method: string;
  headers: Headers;
  body: unknown;
}

type Responder = (seen: Seen) => Response | Promise<Response>;

function setup(respond: Responder): {
  gateway: SupabaseGateway;
  seen: Seen[];
} {
  const seen: Seen[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
    );
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    const entry: Seen = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body,
    };
    seen.push(entry);
    return respond(entry);
  };
  const client = createClient(BASE, 'sb_publishable_test', {
    global: { fetch: fakeFetch },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return { gateway: new SupabaseGateway(client), seen };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const log: ReviewLogRecord = {
  id: 'log-1',
  wordId: 'hsk1-ni3',
  game: 'flashcard',
  correct: true,
  rating: 3,
  xp: 10,
  at: T,
  deviceId: 'device-1',
  updatedAt: T,
};

function remoteCard(wordId: string, serverUpdatedAt: string) {
  return {
    user_id: USER,
    word_id: wordId,
    due: T,
    stability: 1,
    difficulty: 2,
    scheduled_days: 3,
    learning_steps: 0,
    reps: 1,
    lapses: 0,
    state: 2,
    last_review: null,
    updated_at: T,
    server_updated_at: serverUpdatedAt,
  };
}

describe('SupabaseGateway.push', () => {
  it('sends review logs as one insert that ignores duplicates', async () => {
    const { gateway, seen } = setup(() => new Response(null, { status: 201 }));
    await gateway.push('reviewLogs', [log, { ...log, id: 'log-2' }], USER);

    expect(seen).toHaveLength(1);
    const [request] = seen;
    expect(request.method).toBe('POST');
    expect(request.url.pathname).toBe('/rest/v1/review_logs');
    expect(request.url.searchParams.get('on_conflict')).toBe('user_id,id');
    expect(request.headers.get('Prefer')).toContain(
      'resolution=ignore-duplicates',
    );
    expect(request.body).toEqual([
      expect.objectContaining({
        id: 'log-1',
        user_id: USER,
        device_id: 'device-1',
      }),
      expect.objectContaining({ id: 'log-2', user_id: USER }),
    ]);
  });

  it('sends the other tables as one upsert merging on user and key', async () => {
    const { gateway, seen } = setup(() => new Response(null, { status: 201 }));
    await gateway.push(
      'settings',
      [
        { key: 'theme', value: 'dark', updatedAt: T },
        { key: 'sound', value: true, updatedAt: T },
      ],
      USER,
    );
    await gateway.push(
      'cards',
      [
        {
          wordId: 'hsk1-ni3',
          due: T,
          stability: 1,
          difficulty: 2,
          scheduledDays: 3,
          learningSteps: 0,
          reps: 1,
          lapses: 0,
          state: 2,
          lastReview: null,
          updatedAt: T,
        },
      ],
      USER,
    );

    expect(seen).toHaveLength(2);
    expect(seen[0].url.pathname).toBe('/rest/v1/settings');
    expect(seen[0].url.searchParams.get('on_conflict')).toBe('user_id,key');
    expect(seen[0].headers.get('Prefer')).toContain(
      'resolution=merge-duplicates',
    );
    expect(seen[0].body).toEqual([
      { user_id: USER, key: 'theme', value: 'dark', updated_at: T },
      { user_id: USER, key: 'sound', value: true, updated_at: T },
    ]);
    expect(seen[1].url.pathname).toBe('/rest/v1/cards');
    expect(seen[1].url.searchParams.get('on_conflict')).toBe('user_id,word_id');
    expect(seen[1].headers.get('Prefer')).toContain(
      'resolution=merge-duplicates',
    );
  });

  it('sends nothing for an empty batch', async () => {
    const { gateway, seen } = setup(() => new Response(null, { status: 201 }));
    await gateway.push('cards', [], USER);
    expect(seen).toHaveLength(0);
  });
});

describe('SupabaseGateway.pullPage', () => {
  it('reads the first page ordered by server time then key, with the limit', async () => {
    const { gateway, seen } = setup(() => json([]));
    const page = await gateway.pullPage('cards', null, 200, USER);

    expect(page).toEqual({ rows: [], cursor: null, invalid: 0, fetched: 0 });
    const { url, method } = seen[0];
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/rest/v1/cards');
    expect(url.searchParams.get('order')).toBe(
      'server_updated_at.asc,word_id.asc',
    );
    expect(url.searchParams.get('limit')).toBe('200');
    expect(url.searchParams.get('user_id')).toBe(`eq.${USER}`);
    expect(url.searchParams.has('or')).toBe(false);
  });

  it('filters strictly after the cursor, quoting the time and key', async () => {
    const { gateway, seen } = setup(() => json([]));
    await gateway.pullPage(
      'settings',
      { serverUpdatedAt: '2026-12-22T10:00:00.123456+00:00', key: 'a,b.c"d' },
      50,
    );
    const filter = seen[0].url.searchParams.get('or');
    expect(filter).toBe(
      '(server_updated_at.gt."2026-12-22T10:00:00.123456+00:00",' +
        'and(server_updated_at.eq."2026-12-22T10:00:00.123456+00:00",key.gt."a,b.c\\"d"))',
    );
    expect(filter).toBe(
      `(${keysetFilter('key', {
        serverUpdatedAt: '2026-12-22T10:00:00.123456+00:00',
        key: 'a,b.c"d',
      })})`,
    );
    expect(seen[0].url.searchParams.get('limit')).toBe('50');
    expect(seen[0].url.searchParams.has('user_id')).toBe(false);
  });

  it('returns mapped rows and the last row cursor with microseconds intact', async () => {
    const first = '2026-12-22T10:00:00.123456+00:00';
    const last = '2026-12-22T10:00:00.123457+00:00';
    const { gateway } = setup(() =>
      json([remoteCard('w1', first), remoteCard('w2', last)]),
    );
    const page = await gateway.pullPage('cards', null, 2);
    expect(page.rows.map((r) => r.wordId)).toEqual(['w1', 'w2']);
    expect(page.rows[0]).not.toHaveProperty('user_id');
    expect(page.rows[0]).not.toHaveProperty('serverUpdatedAt');
    expect(page.cursor).toEqual({ serverUpdatedAt: last, key: 'w2' });
    expect(page.invalid).toBe(0);
    expect(page.fetched).toBe(2);
  });

  it('drops and counts an invalid row but keeps the valid ones', async () => {
    const { gateway } = setup(() =>
      json([
        remoteCard('w1', '2026-12-22T10:00:00+00:00'),
        { ...remoteCard('w2', '2026-12-22T10:00:01+00:00'), state: 9 },
        remoteCard('w3', '2026-12-22T10:00:02+00:00'),
      ]),
    );
    const page = await gateway.pullPage('cards', null, 10);
    expect(page.rows.map((r) => r.wordId)).toEqual(['w1', 'w3']);
    expect(page.invalid).toBe(1);
    expect(page.fetched).toBe(3);
  });

  it('moves the cursor past an invalid last row and reports the full page', async () => {
    const lastTime = '2026-12-22T10:00:05.5+00:00';
    const { gateway } = setup(() =>
      json([
        remoteCard('w1', '2026-12-22T10:00:00+00:00'),
        { ...remoteCard('w2', lastTime), due: 'garbage' },
      ]),
    );
    const page = await gateway.pullPage('cards', null, 2);
    expect(page.rows).toHaveLength(1);
    expect(page.invalid).toBe(1);
    expect(page.fetched).toBe(2);
    expect(page.cursor).toEqual({ serverUpdatedAt: lastTime, key: 'w2' });
  });
});

describe('SupabaseGateway errors', () => {
  async function kindOf(
    respond: Responder,
    action: 'push' | 'pull',
  ): Promise<RemoteErrorKind | 'none'> {
    const { gateway } = setup(respond);
    try {
      if (action === 'push') await gateway.push('reviewLogs', [log], USER);
      else await gateway.pullPage('cards', null, 10);
      return 'none';
    } catch (error) {
      expect(error).toBeInstanceOf(RemoteError);
      return (error as RemoteError).kind;
    }
  }

  const status =
    (code: number): Responder =>
    () =>
      json({ message: 'nope', code: 'X' }, code);

  it.each<[string, Responder, RemoteErrorKind]>([
    [
      'a fetch rejection',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'unreachable',
    ],
    ['500', status(500), 'unreachable'],
    ['503', status(503), 'unreachable'],
    ['540', status(540), 'unreachable'],
    ['401', status(401), 'auth'],
    ['403', status(403), 'auth'],
    ['400', status(400), 'rejected'],
    ['404', status(404), 'rejected'],
    ['409', status(409), 'rejected'],
    ['422', status(422), 'rejected'],
  ])('maps %s on push and pull to %s', async (_name, respond, kind) => {
    expect(await kindOf(respond, 'push')).toBe(kind);
    expect(await kindOf(respond, 'pull')).toBe(kind);
  });

  it('maps other statuses to unknown', async () => {
    expect(classifyStatus(302)).toBe('unknown');
    expect(classifyStatus(0)).toBe('unreachable');
  });
});
