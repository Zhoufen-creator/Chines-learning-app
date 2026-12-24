begin;

create extension if not exists pgtap with schema extensions;

-- NFR-6: every table in the public schema is protected, whatever tables exist now or later.
-- The tables come from the catalog, not from a list, so a new table cannot be forgotten.
-- A failing check lists the tables at fault in its diagnostics.

select plan(4);

create temp table public_tables on commit drop as
select c.oid as table_oid, c.relname::text as table_name, c.relrowsecurity as rls_on
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p');

select cmp_ok(
  (select count(*) from public_tables),
  '>=',
  7::bigint,
  'the catalog shows the progress tables in the public schema'
);

select is_empty(
  $$ select table_name from public_tables where not rls_on order by table_name $$,
  'every table in public has row level security on'
);

select is_empty(
  $$
    select t.table_name
    from public_tables t
    where not exists (select 1 from pg_policy p where p.polrelid = t.table_oid)
    order by t.table_name
  $$,
  'every table in public has at least one policy'
);

-- Table privileges, column privileges and the privileges that anon gets through PUBLIC all count.
select is_empty(
  $$
    select t.table_name
    from public_tables t
    where has_table_privilege(
            'anon', t.table_oid,
            'select, insert, update, delete, truncate, references, trigger'
          )
       or has_any_column_privilege('anon', t.table_oid, 'select, insert, update, references')
    order by t.table_name
  $$,
  'anon has no privilege on any table in public'
);

select * from finish();

rollback;
