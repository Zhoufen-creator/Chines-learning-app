begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

create temp table fixtures (
  tbl text primary key,
  cols text not null,
  vals text not null
) on commit drop;

insert into fixtures values
  ('cards',
   'word_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state',
   $$'k1', '2026-12-22T01:02:03.004Z', 1.5, 5.25, 3, 0, 2, 0, 2$$),
  ('review_logs',
   'id, word_id, game, correct, rating, xp, at, device_id',
   $$'k1', 'w1', 'quiz', true, 3, 10, '2026-12-22T01:02:03.004Z', 'd1'$$),
  ('lesson_progress', 'lesson_id, completed_parts', $$'k1', '{words}'$$),
  ('achievements', 'id, unlocked_at', $$'k1', '2026-12-22T01:02:03.004Z'$$),
  ('records', 'key, value', $$'k1', 42$$),
  ('word_reports', 'id, word_id, note, at, resolved', $$'k1', 'w1', 'note', '2026-12-22T01:02:03.004Z', false$$),
  ('settings', 'key, value', $$'k1', 'true'$$);

grant select on fixtures to authenticated;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'trigger-a@example.com');

select set_config(
  'request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}',
  true
);
set local role authenticated;

select results_eq(
  format(
    'insert into public.%I (%s, updated_at, server_updated_at) values (%s, %L, %L) returning server_updated_at',
    tbl, cols, vals, '2026-12-22T01:02:03.004Z', '2000-01-01T00:00:00Z'
  ),
  'select now()',
  'insert ignores the client server_updated_at in ' || tbl
)
from fixtures;

-- now() is constant inside a transaction, so age the rows with the trigger off before updating them.
reset role;

do $$
declare
  t text;
begin
  for t in select tbl from fixtures loop
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set server_updated_at = %L', t, '2001-01-01T00:00:00Z');
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end;
$$;

set local role authenticated;

select results_eq(
  format('update public.%I set updated_at = %L returning server_updated_at', tbl, '2026-12-23T00:00:00.000Z'),
  'select now()',
  'update sets server_updated_at to now() again in ' || tbl
)
from fixtures where tbl <> 'review_logs';

select results_eq(
  format('update public.%I set server_updated_at = %L returning server_updated_at', tbl, '2000-01-01T00:00:00Z'),
  'select now()',
  'update ignores the client server_updated_at in ' || tbl
)
from fixtures where tbl <> 'review_logs';

-- The app cannot update review_logs, but the trigger must still cover it.
reset role;

select results_eq(
  $$update public.review_logs set xp = 11 where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' returning server_updated_at$$,
  'select now()',
  'update sets server_updated_at to now() again in review_logs'
);

select * from finish();

rollback;
