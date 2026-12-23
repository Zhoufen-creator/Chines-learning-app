-- Learning progress of one user, mirroring the IndexedDB records (docs/DATABASE.md section 3).
-- Device times are text on purpose: a pulled row must equal the pushed row character for character.
-- Only server_updated_at is a server time; it is the cursor for pulling changes.

create function public.set_server_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_server_updated_at() from public, anon, authenticated, service_role;

-- cards

create table public.cards (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word_id text not null,
  due text not null,
  stability double precision not null,
  difficulty double precision not null,
  scheduled_days double precision not null,
  learning_steps double precision not null,
  reps double precision not null,
  lapses double precision not null,
  state smallint not null,
  last_review text,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, word_id)
);

create index cards_user_id_server_updated_at_idx on public.cards (user_id, server_updated_at);

create trigger cards_set_server_updated_at
before insert or update on public.cards
for each row execute function public.set_server_updated_at();

alter table public.cards enable row level security;

create policy cards_select_own on public.cards
for select to authenticated
using (user_id = (select auth.uid()));

create policy cards_insert_own on public.cards
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy cards_update_own on public.cards
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- review_logs

create table public.review_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  word_id text not null,
  game text not null,
  correct boolean not null,
  rating smallint not null,
  xp double precision not null,
  at text not null,
  device_id text not null,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index review_logs_user_id_server_updated_at_idx on public.review_logs (user_id, server_updated_at);

create trigger review_logs_set_server_updated_at
before insert or update on public.review_logs
for each row execute function public.set_server_updated_at();

alter table public.review_logs enable row level security;

create policy review_logs_select_own on public.review_logs
for select to authenticated
using (user_id = (select auth.uid()));

create policy review_logs_insert_own on public.review_logs
for insert to authenticated
with check (user_id = (select auth.uid()));

-- lesson_progress

create table public.lesson_progress (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lesson_id text not null,
  completed_parts text[] not null,
  best_quiz_score double precision,
  completed_at text,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create index lesson_progress_user_id_server_updated_at_idx on public.lesson_progress (user_id, server_updated_at);

create trigger lesson_progress_set_server_updated_at
before insert or update on public.lesson_progress
for each row execute function public.set_server_updated_at();

alter table public.lesson_progress enable row level security;

create policy lesson_progress_select_own on public.lesson_progress
for select to authenticated
using (user_id = (select auth.uid()));

create policy lesson_progress_insert_own on public.lesson_progress
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy lesson_progress_update_own on public.lesson_progress
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- achievements

create table public.achievements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  unlocked_at text not null,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index achievements_user_id_server_updated_at_idx on public.achievements (user_id, server_updated_at);

create trigger achievements_set_server_updated_at
before insert or update on public.achievements
for each row execute function public.set_server_updated_at();

alter table public.achievements enable row level security;

create policy achievements_select_own on public.achievements
for select to authenticated
using (user_id = (select auth.uid()));

create policy achievements_insert_own on public.achievements
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy achievements_update_own on public.achievements
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- records

create table public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value double precision not null,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create index records_user_id_server_updated_at_idx on public.records (user_id, server_updated_at);

create trigger records_set_server_updated_at
before insert or update on public.records
for each row execute function public.set_server_updated_at();

alter table public.records enable row level security;

create policy records_select_own on public.records
for select to authenticated
using (user_id = (select auth.uid()));

create policy records_insert_own on public.records
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy records_update_own on public.records
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- word_reports

create table public.word_reports (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  word_id text not null,
  note text not null,
  at text not null,
  resolved boolean not null,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index word_reports_user_id_server_updated_at_idx on public.word_reports (user_id, server_updated_at);

create trigger word_reports_set_server_updated_at
before insert or update on public.word_reports
for each row execute function public.set_server_updated_at();

alter table public.word_reports enable row level security;

create policy word_reports_select_own on public.word_reports
for select to authenticated
using (user_id = (select auth.uid()));

create policy word_reports_insert_own on public.word_reports
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy word_reports_update_own on public.word_reports
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- settings

create table public.settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at text not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create index settings_user_id_server_updated_at_idx on public.settings (user_id, server_updated_at);

create trigger settings_set_server_updated_at
before insert or update on public.settings
for each row execute function public.set_server_updated_at();

alter table public.settings enable row level security;

create policy settings_select_own on public.settings
for select to authenticated
using (user_id = (select auth.uid()));

create policy settings_insert_own on public.settings
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy settings_update_own on public.settings
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Privileges. Supabase grants everything on new public tables by default, so start from nothing.
-- No role gets delete, and review_logs is append-only for the app.

revoke all on table
  public.cards,
  public.review_logs,
  public.lesson_progress,
  public.achievements,
  public.records,
  public.word_reports,
  public.settings
from public, anon, authenticated, service_role;

grant select, insert on table
  public.cards,
  public.review_logs,
  public.lesson_progress,
  public.achievements,
  public.records,
  public.word_reports,
  public.settings
to authenticated, service_role;

grant update on table
  public.cards,
  public.lesson_progress,
  public.achievements,
  public.records,
  public.word_reports,
  public.settings
to authenticated, service_role;
