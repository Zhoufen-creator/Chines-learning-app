begin;

create extension if not exists pgtap with schema extensions;

select plan(132);

-- Test data ----------------------------------------------------------------

-- One row per table: the expected definition and the parts needed to build a valid insert.
create temp table fixtures (
  tbl text primary key,
  key_col text not null,
  columns text not null,
  cols text not null,
  vals text not null
) on commit drop;

insert into fixtures values
  ('cards', 'word_id',
   'word_id text not null, due text not null, stability double precision not null, difficulty double precision not null, scheduled_days double precision not null, learning_steps double precision not null, reps double precision not null, lapses double precision not null, state smallint not null, last_review text null',
   'word_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at',
   $$'k1', '2026-12-22T01:02:03.004Z', 1.5, 5.25, 3, 0, 2, 0, 2, null, '2026-12-22T01:02:03.004Z'$$),
  ('review_logs', 'id',
   'id text not null, word_id text not null, game text not null, correct boolean not null, rating smallint not null, xp double precision not null, at text not null, device_id text not null',
   'id, word_id, game, correct, rating, xp, at, device_id, updated_at',
   $$'k1', 'w1', 'quiz', true, 3, 10, '2026-12-22T01:02:03.004Z', 'd1', '2026-12-22T01:02:03.004Z'$$),
  ('lesson_progress', 'lesson_id',
   'lesson_id text not null, completed_parts text[] not null, best_quiz_score double precision null, completed_at text null',
   'lesson_id, completed_parts, best_quiz_score, completed_at, updated_at',
   $$'k1', '{words,quiz}', null, null, '2026-12-22T01:02:03.004Z'$$),
  ('achievements', 'id',
   'id text not null, unlocked_at text not null',
   'id, unlocked_at, updated_at',
   $$'k1', '2026-12-22T01:02:03.004Z', '2026-12-22T01:02:03.004Z'$$),
  ('records', 'key',
   'key text not null, value double precision not null',
   'key, value, updated_at',
   $$'k1', 42, '2026-12-22T01:02:03.004Z'$$),
  ('word_reports', 'id',
   'id text not null, word_id text not null, note text not null, at text not null, resolved boolean not null',
   'id, word_id, note, at, resolved, updated_at',
   $$'k1', 'w1', 'note', '2026-12-22T01:02:03.004Z', false, '2026-12-22T01:02:03.004Z'$$),
  ('settings', 'key',
   'key text not null, value jsonb not null',
   'key, value, updated_at',
   $$'k1', '"dark"', '2026-12-22T01:02:03.004Z'$$);

grant select on fixtures to anon, authenticated;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'rls-a@example.com'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'rls-b@example.com');

-- User B owns one row in every table.
do $$
declare
  f record;
begin
  for f in select * from fixtures loop
    execute format(
      'insert into public.%I (user_id, %s) values (%L, %s)',
      f.tbl, f.cols, 'bbbbbbbb-0000-4000-8000-000000000002', f.vals
    );
  end loop;
end;
$$;

-- Structure ----------------------------------------------------------------

select has_table('public', tbl, tbl || ' exists') from fixtures;

select is(
  (
    select string_agg(
      a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
        || case when a.attnotnull then ' not null' else ' null' end,
      ', ' order by a.attnum
    )
    from pg_attribute a
    where a.attrelid = ('public.' || tbl)::regclass and a.attnum > 0 and not a.attisdropped
  ),
  'user_id uuid not null, ' || columns
    || ', updated_at text not null, server_updated_at timestamp with time zone not null',
  tbl || ' has the expected columns'
)
from fixtures;

select col_is_pk('public', tbl, array['user_id', key_col], tbl || ' primary key is user_id + ' || key_col)
from fixtures;

select fk_ok(
  'public', tbl, 'user_id', 'auth', 'users', 'id',
  tbl || '.user_id references auth.users'
)
from fixtures;

select ok(
  (select relrowsecurity from pg_class where oid = ('public.' || tbl)::regclass),
  tbl || ' has RLS enabled'
)
from fixtures;

select has_index(
  'public', tbl, tbl || '_user_id_server_updated_at_idx', array['user_id', 'server_updated_at'],
  tbl || ' has an index on (user_id, server_updated_at)'
)
from fixtures;

select ok(
  not has_table_privilege(role_name, 'public.' || tbl, 'delete'),
  role_name || ' has no delete privilege on ' || tbl
)
from fixtures cross join (values ('authenticated'), ('service_role')) as roles (role_name);

-- Seeded e2e accounts --------------------------------------------------------

select results_eq(
  $$
    select u.email::text, i.provider
    from auth.users u join auth.identities i on i.user_id = u.id
    where u.email like 'e2e-%@example.com' and u.email_confirmed_at is not null
    order by u.email
  $$,
  $$
    values
      ('e2e-offline-laptop@example.com', 'email'),
      ('e2e-offline-mobile@example.com', 'email'),
      ('e2e-sync-laptop@example.com', 'email'),
      ('e2e-sync-mobile@example.com', 'email')
  $$,
  'the four e2e users are seeded with a confirmed email and an identity'
);

-- Signed in as user A --------------------------------------------------------

select set_config(
  'request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}',
  true
);
set local role authenticated;

select is_empty(format('select * from public.%I', tbl), 'A sees no row of B in ' || tbl)
from fixtures;

-- user_id is omitted, so this also covers its default.
select lives_ok(
  format('insert into public.%I (%s) values (%s)', tbl, cols, vals),
  'A inserts an own row into ' || tbl
)
from fixtures;

select results_eq(
  format('select user_id from public.%I', tbl),
  $$values ('aaaaaaaa-0000-4000-8000-000000000001'::uuid)$$,
  'user_id defaults to the caller in ' || tbl
)
from fixtures;

select throws_ok(
  format(
    'insert into public.%I (user_id, %s) values (%L, %s)',
    tbl, cols, 'bbbbbbbb-0000-4000-8000-000000000002', replace(vals, '''k1''', '''k2''')
  ),
  '42501',
  format('new row violates row-level security policy for table "%s"', tbl),
  'A cannot insert a row for B into ' || tbl
)
from fixtures;

select is_empty(
  format(
    'update public.%I set updated_at = %L where user_id = %L returning 1',
    tbl, 'hacked', 'bbbbbbbb-0000-4000-8000-000000000002'
  ),
  'A updates no row of B in ' || tbl
)
from fixtures where tbl <> 'review_logs';

select throws_ok(
  format('update public.%I set user_id = %L', tbl, 'bbbbbbbb-0000-4000-8000-000000000002'),
  '42501',
  format('new row violates row-level security policy for table "%s"', tbl),
  'A cannot give an own row to B in ' || tbl
)
from fixtures where tbl <> 'review_logs';

select results_eq(
  format('update public.%I set updated_at = %L returning updated_at', tbl, '2026-12-23T00:00:00.000Z'),
  $$values ('2026-12-23T00:00:00.000Z')$$,
  'A updates the own row in ' || tbl
)
from fixtures where tbl <> 'review_logs';

select throws_ok(
  $$update public.review_logs set xp = 99$$,
  '42501',
  'permission denied for table review_logs',
  'the owner cannot update review_logs'
);

select throws_ok(
  format('delete from public.%I', tbl),
  '42501',
  'permission denied for table ' || tbl,
  'the owner cannot delete from ' || tbl
)
from fixtures;

-- Signed out -----------------------------------------------------------------

select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;

select throws_ok(
  format('select * from public.%I', tbl),
  '42501',
  'permission denied for table ' || tbl,
  'anon cannot select from ' || tbl
)
from fixtures;

select throws_ok(
  format(
    'insert into public.%I (user_id, %s) values (%L, %s)',
    tbl, cols, 'aaaaaaaa-0000-4000-8000-000000000001', replace(vals, '''k1''', '''k3''')
  ),
  '42501',
  'permission denied for table ' || tbl,
  'anon cannot insert into ' || tbl
)
from fixtures;

-- Rows of B after all attempts -------------------------------------------------

reset role;

select results_eq(
  format(
    'select updated_at from public.%I where user_id = %L',
    tbl, 'bbbbbbbb-0000-4000-8000-000000000002'
  ),
  $$values ('2026-12-22T01:02:03.004Z')$$,
  'the row of B is unchanged in ' || tbl
)
from fixtures;

select * from finish();

rollback;
