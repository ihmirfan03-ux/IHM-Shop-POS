-- =====================================================================
-- IHM SHOP POS - OFFLINE SYNC, IDEMPOTENCY & CONFLICT TRACKING MIGRATION
-- Safe, non-destructive migration — preserves all existing records.
-- =====================================================================

-- 1. Add idempotency & device metadata to transactional tables
alter table public.sales
  add column if not exists idempotency_key text,
  add column if not exists device_id text;

create unique index if not exists idx_sales_idempotency_key
  on public.sales(idempotency_key) where idempotency_key is not null;

alter table public.udhaar_transactions
  add column if not exists idempotency_key text,
  add column if not exists device_id text;

create unique index if not exists idx_udhaar_idempotency_key
  on public.udhaar_transactions(idempotency_key) where idempotency_key is not null;

alter table public.returns
  add column if not exists idempotency_key text,
  add column if not exists device_id text;

create unique index if not exists idx_returns_idempotency_key
  on public.returns(idempotency_key) where idempotency_key is not null;

alter table public.employee_attendance
  add column if not exists device_id text;

-- 2. Cash Drawer Sessions table (for offline & online register tracking)
create table if not exists public.cash_drawer_sessions (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid references public.shops(id) on delete set null,
  opened_by       uuid references public.profiles(id) on delete set null,
  opening_balance numeric(12,2) not null default 0,
  closing_balance numeric(12,2),
  expected_cash   numeric(12,2),
  status          text not null default 'open' check (status in ('open', 'closed')),
  device_id       text,
  note            text,
  opened_at       timestamptz not null default now(),
  closed_at       timestamptz
);

create index if not exists idx_cash_drawer_shop on public.cash_drawer_sessions(shop_id, opened_at);
alter table public.cash_drawer_sessions enable row level security;
grant select, insert, update on public.cash_drawer_sessions to authenticated;
revoke all on public.cash_drawer_sessions from anon;

drop policy if exists cash_drawer_select on public.cash_drawer_sessions;
create policy cash_drawer_select on public.cash_drawer_sessions
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists cash_drawer_write on public.cash_drawer_sessions;
create policy cash_drawer_write on public.cash_drawer_sessions
  for all using ( current_role_is_admin() or shop_id = current_shop_id() )
  with check ( current_role_is_admin() or shop_id = current_shop_id() );

-- 3. Reload PostgREST schema cache
notify pgrst, 'reload schema';
