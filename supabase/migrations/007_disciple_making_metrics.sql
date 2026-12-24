-- Migration: 007_disciple_making_metrics.sql
-- Adds tables, indexes, triggers, grants, and admin-only RLS policies for the
-- Disciple-Making Metrics Dashboard (Conversions, Service, Reproduction, Multiplication):
--   1. public.metrics_csv_uploads
--   2. public.annual_service_metrics
--   3. public.bless_upload_snapshots
--   4. public.bless_light_snapshot_rows
--   5. public.participant_reproducer_milestones

-- ============================================================
-- 1. public.metrics_csv_uploads
-- ============================================================

create table if not exists public.metrics_csv_uploads (
  id uuid primary key default gen_random_uuid(),
  upload_type text not null check (upload_type in ('attendance', 'service_team', 'bless_lights')),
  file_name text not null check (char_length(trim(file_name)) > 0),
  calendar_year integer not null,
  uploaded_at timestamptz not null default now(),
  raw_row_count integer not null check (raw_row_count >= 0),
  deduplicated_email_count integer not null default 0 check (deduplicated_email_count >= 0),
  is_active_for_year boolean not null default true,
  summary jsonb not null default '{}'::jsonb
);

create index if not exists idx_metrics_csv_uploads_type_year_uploaded_at
  on public.metrics_csv_uploads (upload_type, calendar_year, uploaded_at desc);

-- Ensure at most one active 'attendance' upload exists per calendar_year so its
-- raw_row_count unambiguously serves as that year's attendance denominator.
create unique index if not exists idx_metrics_csv_uploads_active_attendance_year
  on public.metrics_csv_uploads (calendar_year)
  where upload_type = 'attendance' and is_active_for_year = true;

-- ============================================================
-- 2. public.annual_service_metrics
-- ============================================================

create table if not exists public.annual_service_metrics (
  calendar_year integer primary key,
  team_row_count integer not null check (team_row_count >= 0),
  attendance_row_count integer not null check (attendance_row_count > 0),
  service_percentage numeric(6,2) not null check (service_percentage >= 0),
  source_upload_id uuid references public.metrics_csv_uploads (id) on delete set null,
  updated_at timestamptz not null default now()
);

drop trigger if exists trigger_annual_service_metrics_updated_at on public.annual_service_metrics;
create trigger trigger_annual_service_metrics_updated_at
  before update on public.annual_service_metrics
  for each row
  execute function public.set_updated_at();

-- ============================================================
-- 3. public.bless_upload_snapshots
-- ============================================================

create table if not exists public.bless_upload_snapshots (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid references public.metrics_csv_uploads (id) on delete cascade,
  file_name text not null check (char_length(trim(file_name)) > 0),
  calendar_year integer not null,
  uploaded_at timestamptz not null default now(),
  previous_snapshot_id uuid references public.bless_upload_snapshots (id) on delete set null,
  total_rows integer not null default 0 check (total_rows >= 0),
  total_prayers integer not null default 0 check (total_prayers >= 0),
  total_listen_events integer not null default 0 check (total_listen_events >= 0),
  total_eat_events integer not null default 0 check (total_eat_events >= 0),
  -- Maps from CSV column "Total Serve events", treated as peer-to-peer care / serving events
  total_share_events integer not null default 0 check (total_share_events >= 0),
  total_story_events integer not null default 0 check (total_story_events >= 0),
  total_homes_adopted integer not null default 0 check (total_homes_adopted >= 0),
  total_homes_prayed_for integer not null default 0 check (total_homes_prayed_for >= 0),
  total_believer_homes integer not null default 0 check (total_believer_homes >= 0),
  deltas_from_previous jsonb not null default '{}'::jsonb,
  previous_deltas jsonb not null default '{}'::jsonb
);

create index if not exists idx_bless_upload_snapshots_uploaded_at
  on public.bless_upload_snapshots (uploaded_at desc);

create index if not exists idx_bless_upload_snapshots_year_uploaded_at
  on public.bless_upload_snapshots (calendar_year, uploaded_at desc);

create index if not exists idx_bless_upload_snapshots_upload_id
  on public.bless_upload_snapshots (upload_id);

-- ============================================================
-- 4. public.bless_light_snapshot_rows
-- ============================================================

create table if not exists public.bless_light_snapshot_rows (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.bless_upload_snapshots (id) on delete cascade,
  light_id text,
  activity text,
  first_name text,
  last_name text,
  email text,
  email_normalized text,
  homes_adopted integer not null default 0,
  homes_prayed_for integer not null default 0,
  total_prayers integer not null default 0,
  total_listen_events integer not null default 0,
  total_eat_events integer not null default 0,
  total_share_events integer not null default 0,
  total_story_events integer not null default 0,
  believer_homes integer not null default 0,
  last_activity_raw text,
  last_activity_year integer,
  neighborhood text,
  city text,
  state text,
  zip text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bless_light_snapshot_rows_snapshot_id
  on public.bless_light_snapshot_rows (snapshot_id);

create index if not exists idx_bless_light_snapshot_rows_email_normalized
  on public.bless_light_snapshot_rows (email_normalized);

create index if not exists idx_bless_light_snapshot_rows_last_activity_year
  on public.bless_light_snapshot_rows (last_activity_year);

-- ============================================================
-- 5. public.participant_reproducer_milestones
-- ============================================================

create table if not exists public.participant_reproducer_milestones (
  id uuid primary key default gen_random_uuid(),
  person_key text not null unique,
  email_normalized text,
  first_name text,
  last_name text,
  first_reproducer_date date not null,
  first_reproducer_year integer not null,
  source_upload_id uuid references public.metrics_csv_uploads (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_participant_reproducer_milestones_year
  on public.participant_reproducer_milestones (first_reproducer_year);

create index if not exists idx_participant_reproducer_milestones_email_normalized
  on public.participant_reproducer_milestones (email_normalized);

drop trigger if exists trigger_participant_reproducer_milestones_updated_at on public.participant_reproducer_milestones;
create trigger trigger_participant_reproducer_milestones_updated_at
  before update on public.participant_reproducer_milestones
  for each row
  execute function public.set_updated_at();

-- ============================================================
-- 6. Grants and Row-Level Security (admin-only via public.is_admin())
-- ============================================================

-- metrics_csv_uploads
revoke all on table public.metrics_csv_uploads from anon;
grant select, insert, update, delete on table public.metrics_csv_uploads to authenticated;
grant all on table public.metrics_csv_uploads to service_role;
alter table public.metrics_csv_uploads enable row level security;

drop policy if exists "Admin read metrics_csv_uploads" on public.metrics_csv_uploads;
create policy "Admin read metrics_csv_uploads"
  on public.metrics_csv_uploads
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert metrics_csv_uploads" on public.metrics_csv_uploads;
create policy "Admin insert metrics_csv_uploads"
  on public.metrics_csv_uploads
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update metrics_csv_uploads" on public.metrics_csv_uploads;
create policy "Admin update metrics_csv_uploads"
  on public.metrics_csv_uploads
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete metrics_csv_uploads" on public.metrics_csv_uploads;
create policy "Admin delete metrics_csv_uploads"
  on public.metrics_csv_uploads
  for delete
  to authenticated
  using (public.is_admin());

-- annual_service_metrics
revoke all on table public.annual_service_metrics from anon;
grant select, insert, update, delete on table public.annual_service_metrics to authenticated;
grant all on table public.annual_service_metrics to service_role;
alter table public.annual_service_metrics enable row level security;

drop policy if exists "Admin read annual_service_metrics" on public.annual_service_metrics;
create policy "Admin read annual_service_metrics"
  on public.annual_service_metrics
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert annual_service_metrics" on public.annual_service_metrics;
create policy "Admin insert annual_service_metrics"
  on public.annual_service_metrics
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update annual_service_metrics" on public.annual_service_metrics;
create policy "Admin update annual_service_metrics"
  on public.annual_service_metrics
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete annual_service_metrics" on public.annual_service_metrics;
create policy "Admin delete annual_service_metrics"
  on public.annual_service_metrics
  for delete
  to authenticated
  using (public.is_admin());

-- bless_upload_snapshots
revoke all on table public.bless_upload_snapshots from anon;
grant select, insert, update, delete on table public.bless_upload_snapshots to authenticated;
grant all on table public.bless_upload_snapshots to service_role;
alter table public.bless_upload_snapshots enable row level security;

drop policy if exists "Admin read bless_upload_snapshots" on public.bless_upload_snapshots;
create policy "Admin read bless_upload_snapshots"
  on public.bless_upload_snapshots
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert bless_upload_snapshots" on public.bless_upload_snapshots;
create policy "Admin insert bless_upload_snapshots"
  on public.bless_upload_snapshots
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update bless_upload_snapshots" on public.bless_upload_snapshots;
create policy "Admin update bless_upload_snapshots"
  on public.bless_upload_snapshots
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete bless_upload_snapshots" on public.bless_upload_snapshots;
create policy "Admin delete bless_upload_snapshots"
  on public.bless_upload_snapshots
  for delete
  to authenticated
  using (public.is_admin());

-- bless_light_snapshot_rows
revoke all on table public.bless_light_snapshot_rows from anon;
grant select, insert, update, delete on table public.bless_light_snapshot_rows to authenticated;
grant all on table public.bless_light_snapshot_rows to service_role;
alter table public.bless_light_snapshot_rows enable row level security;

drop policy if exists "Admin read bless_light_snapshot_rows" on public.bless_light_snapshot_rows;
create policy "Admin read bless_light_snapshot_rows"
  on public.bless_light_snapshot_rows
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert bless_light_snapshot_rows" on public.bless_light_snapshot_rows;
create policy "Admin insert bless_light_snapshot_rows"
  on public.bless_light_snapshot_rows
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update bless_light_snapshot_rows" on public.bless_light_snapshot_rows;
create policy "Admin update bless_light_snapshot_rows"
  on public.bless_light_snapshot_rows
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete bless_light_snapshot_rows" on public.bless_light_snapshot_rows;
create policy "Admin delete bless_light_snapshot_rows"
  on public.bless_light_snapshot_rows
  for delete
  to authenticated
  using (public.is_admin());

-- participant_reproducer_milestones
revoke all on table public.participant_reproducer_milestones from anon;
grant select, insert, update, delete on table public.participant_reproducer_milestones to authenticated;
grant all on table public.participant_reproducer_milestones to service_role;
alter table public.participant_reproducer_milestones enable row level security;

drop policy if exists "Admin read participant_reproducer_milestones" on public.participant_reproducer_milestones;
create policy "Admin read participant_reproducer_milestones"
  on public.participant_reproducer_milestones
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert participant_reproducer_milestones" on public.participant_reproducer_milestones;
create policy "Admin insert participant_reproducer_milestones"
  on public.participant_reproducer_milestones
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update participant_reproducer_milestones" on public.participant_reproducer_milestones;
create policy "Admin update participant_reproducer_milestones"
  on public.participant_reproducer_milestones
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete participant_reproducer_milestones" on public.participant_reproducer_milestones;
create policy "Admin delete participant_reproducer_milestones"
  on public.participant_reproducer_milestones
  for delete
  to authenticated
  using (public.is_admin());
