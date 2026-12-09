-- Migration: 006_multi_recipient_chair_contacts.sql
-- Converts public.chair_contacts from a single-row-per-chair table to a
-- multi-recipient table so multiple leaders can be configured per chair (1-4).

-- ============================================================
-- 1. Replace chair primary key with id uuid primary key
-- ============================================================

alter table public.chair_contacts
  add column if not exists id uuid not null default gen_random_uuid();

alter table public.chair_contacts
  alter column chair set not null;

do $$
declare
  pk_name text;
  pk_cols text[];
begin
  select c.conname, array_agg(a.attname::text order by k.ord)
  into pk_name, pk_cols
  from pg_constraint c
  join unnest(c.conkey) with ordinality as k(attnum, ord) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  where c.conrelid = 'public.chair_contacts'::regclass
    and c.contype = 'p'
  group by c.conname;

  if pk_cols is distinct from array['id'] then
    if pk_name is not null then
      execute format('alter table public.chair_contacts drop constraint %I', pk_name);
    end if;
    alter table public.chair_contacts add primary key (id);
  end if;
end $$;

-- Non-unique index for per-chair lookups
create index if not exists idx_chair_contacts_chair
  on public.chair_contacts (chair);

-- ============================================================
-- 2. Preserve updated_at trigger
-- ============================================================

drop trigger if exists trigger_chair_contacts_updated_at on public.chair_contacts;
create trigger trigger_chair_contacts_updated_at
  before update on public.chair_contacts
  for each row
  execute function public.set_updated_at();

-- ============================================================
-- 3. Grants and Row-Level Security (admin-only, including DELETE)
-- ============================================================

revoke all on table public.chair_contacts from anon;
grant select, insert, update, delete on table public.chair_contacts to authenticated;
grant all on table public.chair_contacts to service_role;

alter table public.chair_contacts enable row level security;

drop policy if exists "Admin read chair contacts" on public.chair_contacts;
create policy "Admin read chair contacts"
  on public.chair_contacts
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin insert chair contacts" on public.chair_contacts;
create policy "Admin insert chair contacts"
  on public.chair_contacts
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admin update chair contacts" on public.chair_contacts;
create policy "Admin update chair contacts"
  on public.chair_contacts
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin delete chair contacts" on public.chair_contacts;
create policy "Admin delete chair contacts"
  on public.chair_contacts
  for delete
  to authenticated
  using (public.is_admin());
